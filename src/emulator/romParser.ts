import { strToU8, unzipSync, zipSync } from 'fflate';
import { extractRomFrom7zClient } from './client7z';
import { JSNES_SUPPORTED_MAPPERS } from './customMappers';
import {
  ALL_SUPPORTED_ROM_EXTENSIONS,
  detectPlatformFromFileName,
  normalizeAndroidCopySuffix,
  PLATFORMS,
  type ConsolePlatformId,
  type RetroArchCoreName,
} from './platforms';
import { isBackendAvailable } from './runtimeMode';

export interface ParsedNesRom {
  id: string;
  platform: ConsolePlatformId;
  platformLabel: string;
  preferredCore: 'jsnes' | RetroArchCoreName;
  title: string;
  fileName: string;
  romBinary: string;
  prgSizeKb: number;
  chrSizeKb: number;
  mapperId: number;
  mapperName: string;
  mirroring: string;
  hasBattery: boolean;
  sizeLabel: string;
  crc32: string;
  headerTitle?: string;
  region?: string;
  serialCode?: string;
  releaseYearHint?: string;
  isSmdInterleaved?: boolean;
  extractedDescription?: string;
  extractedCoverDataUrl?: string;
}

const MAPPER_NAMES: Record<number, string> = {
  0: 'NROM (Маппер 0)',
  1: 'MMC1 / SxROM (Маппер 1)',
  2: 'UxROM (Маппер 2)',
  3: 'CNROM (Маппер 3)',
  4: 'MMC3 / TxROM (Маппер 4)',
  5: 'MMC5 (Маппер 5)',
  7: 'AxROM (Маппер 7)',
  9: 'MMC2 (Маппер 9)',
  10: 'MMC4 (Маппер 10)',
  11: 'Color Dreams (Маппер 11)',
  15: 'Многоигровка 100-in-1 (Маппер 15)',
  16: 'Bandai FCG (Маппер 16)',
  18: 'Jaleco SS 88006 (Маппер 18)',
  19: 'Namco 163 (Маппер 19)',
  21: 'Konami VRC4a/c (Маппер 21)',
  22: 'Konami VRC2a (Маппер 22)',
  23: 'Konami VRC2b/4e (Маппер 23)',
  24: 'Konami VRC6a (Маппер 24)',
  25: 'Konami VRC4b/d (Маппер 25)',
  26: 'Konami VRC6b (Маппер 26)',
  28: 'Action 53 (Маппер 28)',
  30: 'UNROM 512 (Маппер 30)',
  33: 'Taito TC0190 (Маппер 33)',
  34: 'BNROM / NINA-001 (Маппер 34)',
  48: 'Taito TC0690 (Маппер 48)',
  64: 'Tengen RAMBO-1 (Маппер 64)',
  66: 'GxROM (Маппер 66)',
  68: 'Sunsoft-4 (Маппер 68)',
  69: 'Sunsoft FME-7 (Маппер 69)',
  71: 'Camerica / Codemasters (Маппер 71)',
  79: 'NINA-03 / 06 (Маппер 79)',
  85: 'Konami VRC7 (Маппер 85)',
  90: 'J.Y. Company (Маппер 90)',
  118: 'TxSROM (Маппер 118)',
  119: 'TQROM (Маппер 119)',
  163: 'Nanjing (Маппер 163)',
  206: 'Namco 108 / DxROM (Маппер 206)',
  209: 'J.Y. Company (Маппер 209)',
  218: 'Magic Floor (Маппер 218)',
  228: 'Active Enterprises (Маппер 228)',
};

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): string {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

function computeRomHash(bytes: Uint8Array): string {
  return `rom-${computeCrc32(bytes)}-${bytes.length}`;
}

export function uint8ToBinaryString(bytes: Uint8Array): string {
  const chunks: string[] = [];
  const chunkSize = 0x2000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    chunks.push(String.fromCharCode(...sub));
  }
  return chunks.join('');
}

export function binaryStringToUint8(binary: string): Uint8Array {
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i) & 0xff;
  }
  return bytes;
}

export function base64ToUint8(base64: string): Uint8Array {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function cleanRomTitle(fileName: string): string {
  const norm = normalizeAndroidCopySuffix(fileName);
  return (
    norm
      .replace(/\.(nes|zip|7z|unf|fc|fds|md|bin|gen|smd|sms|gg|sfc|smc|fig|swc|gb|gbc|gba)$/i, '')
      .replace(/\s*\[[^\]]*\]/g, '')
      .replace(/\s*\((U|E|J|W|USA|Europe|Japan|World|Rus|RU|Famicom|Dendy|Rev\s*\d+|!)\)/gi, '')
      .replace(/_/g, ' ')
      .trim() || norm
  );
}

function readAsciiRange(bytes: Uint8Array, start: number, len: number): string {
  if (bytes.length < start + len) return '';
  let out = '';
  for (let i = 0; i < len; i++) {
    const ch = bytes[start + i];
    if (ch >= 0x20 && ch <= 0x7e) {
      out += String.fromCharCode(ch);
    } else if (ch === 0) {
      break;
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

function isZipJunkEntry(entryPath: string): boolean {
  const base = entryPath.split('/').pop() || '';
  return (
    entryPath.startsWith('__MACOSX/') ||
    entryPath.includes('/__MACOSX/') ||
    base.startsWith('._') ||
    !base
  );
}

function hasInesAt(bytes: Uint8Array, offset: number): boolean {
  return (
    bytes.length >= offset + 16 &&
    bytes[offset] === 0x4e &&
    bytes[offset + 1] === 0x45 &&
    bytes[offset + 2] === 0x53 &&
    bytes[offset + 3] === 0x1a
  );
}

function hasUnifHeader(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 16 &&
    bytes[0] === 0x55 &&
    bytes[1] === 0x4e &&
    bytes[2] === 0x49 &&
    bytes[3] === 0x46
  );
}

const SNES_VALID_MAP_MODES = new Set([0x20, 0x21, 0x22, 0x23, 0x25, 0x30, 0x31, 0x32, 0x33, 0x35]);

function readU32BE(bytes: Uint8Array, offset: number): number {
  if (bytes.length < offset + 4) return 0;
  return (
    ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>>
    0
  );
}

function swapBytePairs(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i += 2) {
    out[i] = bytes[i + 1] ?? 0;
    if (i + 1 < bytes.length) out[i + 1] = bytes[i];
  }
  return out;
}

function findAsciiInRange(bytes: Uint8Array, start: number, end: number, needle: string): boolean {
  const limit = Math.min(end, bytes.length - needle.length + 1);
  for (let i = start; i < limit; i++) {
    let ok = true;
    for (let j = 0; j < needle.length; j++) {
      if (bytes[i + j] !== needle.charCodeAt(j)) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

function containsByteSeq(bytes: Uint8Array, offset: number, seq: number[]): boolean {
  if (offset < 0 || offset + seq.length > bytes.length) return false;
  for (let j = 0; j < seq.length; j++) {
    if (bytes[offset + j] !== seq[j]) return false;
  }
  return true;
}

function containsByteSeqInWindow(bytes: Uint8Array, offset: number, len: number, seq: number[]): boolean {
  const end = Math.min(offset + len, bytes.length) - seq.length;
  for (let i = offset; i <= end; i++) {
    if (containsByteSeq(bytes, i, seq)) return true;
  }
  return false;
}

function isSnesBootCode(bytes: Uint8Array, offset: number): boolean {
  if (offset < 0 || offset + 32 > bytes.length) return false;
  const win = bytes.subarray(offset, offset + 32);
  if (containsByteSeqInWindow(win, 0, 32, [0x18, 0xfb])) return true;
  if (
    containsByteSeqInWindow(win, 0, 32, [0x9c, 0x00, 0x42]) ||
    containsByteSeqInWindow(win, 0, 32, [0x9c, 0x0b, 0x42]) ||
    containsByteSeqInWindow(win, 0, 32, [0x9c, 0x0c, 0x42]) ||
    containsByteSeqInWindow(win, 0, 32, [0x9c, 0x02, 0x42]) ||
    containsByteSeqInWindow(win, 0, 32, [0x9c, 0x03, 0x42])
  ) {
    return true;
  }
  if (
    (win[0] === 0xc2 || win[0] === 0xe2) &&
    (win[1] === 0x30 || win[1] === 0x20 || win[1] === 0x10)
  ) {
    return true;
  }
  if (win[0] === 0x78 && (win[1] === 0x18 || win[1] === 0xd8)) return true;
  for (let i = 0; i <= 4; i++) {
    if (win[i] === 0x64) {
      for (let j = i + 2; j + 2 < 24; j++) {
        if ((win[j] === 0xad || win[j] === 0x8d || win[j] === 0x9c) && win[j + 2] <= 0x1f) {
          return true;
        }
      }
    }
  }
  return false;
}

function hasSnesChecksumAt(bytes: Uint8Array, headerOffset: number): boolean {
  if (bytes.length < headerOffset + 32) return false;
  const comp = bytes[headerOffset + 28] | (bytes[headerOffset + 29] << 8);
  const sum = bytes[headerOffset + 30] | (bytes[headerOffset + 31] << 8);
  if ((comp ^ sum) !== 0xffff || (comp === 0 && sum === 0)) return false;
  const mapMode = bytes[headerOffset + 21];
  const romSize = bytes[headerOffset + 23];
  const resetVec = bytes[headerOffset + 0x3c] | (bytes[headerOffset + 0x3d] << 8);
  if (SNES_VALID_MAP_MODES.has(mapMode)) return true;
  if (romSize >= 0x05 && romSize <= 0x0d && resetVec >= 0x8000 && resetVec <= 0xffff) return true;
  if (resetVec >= 0x8000 && resetVec <= 0xffff) {
    let printable = 0;
    for (let i = 0; i < 21; i++) {
      const c = bytes[headerOffset + i];
      if (c >= 0x20 && c <= 0x7e) printable++;
    }
    if (printable >= 4) return true;
  }
  return false;
}

function hasSnesStructuralHeaderAt(bytes: Uint8Array, headerOffset: number): boolean {
  if (bytes.length < headerOffset + 32) return false;
  const mapMode = bytes[headerOffset + 21];
  const romSize = bytes[headerOffset + 23];
  const resetVec = bytes[headerOffset + 0x3c] | (bytes[headerOffset + 0x3d] << 8);
  if (!SNES_VALID_MAP_MODES.has(mapMode)) return false;
  if (romSize < 0x05 || romSize > 0x0d) return false;
  if (resetVec < 0x8000 || resetVec > 0xffff) return false;
  let printable = 0;
  for (let i = 0; i < 21; i++) {
    const c = bytes[headerOffset + i];
    if (c >= 0x20 && c <= 0x7e) printable++;
  }
  return printable >= 8;
}

function hasGbaHeaderChecksum(bytes: Uint8Array): boolean {
  if (bytes.length < 0xc0 || bytes[0xb2] !== 0x96) return false;
  let sum = 0;
  for (let i = 0xa0; i <= 0xbc; i++) sum = (sum + bytes[i]) & 0xff;
  const complement = (-(sum + 0x19)) & 0xff;
  return complement === bytes[0xbd];
}

function hasGbHeaderChecksum(bytes: Uint8Array): 'gb' | 'gbc' | null {
  if (bytes.length < 0x150) return null;
  let sum = 0;
  for (let i = 0x134; i <= 0x14c; i++) sum = (sum - bytes[i] - 1) & 0xff;
  if (sum !== bytes[0x14d]) return null;
  const cartType = bytes[0x147];
  const romSize = bytes[0x148];
  const cgbFlag = bytes[0x143] ?? 0;
  if (romSize > 0x08) return null;
  if (cgbFlag !== 0x00 && cgbFlag !== 0x80 && cgbFlag !== 0xc0) return null;
  if (romSize < 0x01 && cgbFlag !== 0x80 && cgbFlag !== 0xc0) return null;
  const knownType =
    cartType <= 0x03 ||
    (cartType >= 0x05 && cartType <= 0x06) ||
    (cartType >= 0x08 && cartType <= 0x09) ||
    (cartType >= 0x0b && cartType <= 0x0d) ||
    (cartType >= 0x0f && cartType <= 0x13) ||
    (cartType >= 0x19 && cartType <= 0x1e) ||
    cartType === 0x20 ||
    cartType === 0x22 ||
    cartType >= 0xfc ||
    cartType === 0x97 ||
    cartType === 0x99;
  if (!knownType) return null;
  let printable = 0;
  for (let i = 0x134; i < 0x144; i++) {
    const c = bytes[i];
    if (c >= 0x20 && c <= 0x7e) printable++;
  }
  if (printable < 2) return null;
  return cgbFlag === 0x80 || cgbFlag === 0xc0 ? 'gbc' : 'gb';
}

function looksLikeSmsZ80(bytes: Uint8Array): boolean {
  const b0 = bytes[0];
  const b1 = bytes[1];
  const b2 = bytes[2];
  if (b0 === 0xf3) {
    if (
      b1 === 0xed ||
      b1 === 0x31 ||
      b1 === 0xc3 ||
      b1 === 0x18 ||
      b1 === 0x21 ||
      b1 === 0x3e ||
      b1 === 0xaf ||
      b1 === 0x01 ||
      b1 === 0x11 ||
      b1 === 0xcd ||
      b1 === 0xc9 ||
      b1 === 0x00 ||
      b1 === 0xdb ||
      b1 === 0xd3 ||
      b1 === 0x32 ||
      b1 === 0x3a ||
      b1 === 0x0e ||
      b1 === 0x06 ||
      b1 === 0x16 ||
      b1 === 0x1e ||
      b1 === 0x26 ||
      b1 === 0x2e ||
      b1 === 0x36 ||
      b1 === 0x7e ||
      b1 === 0x77 ||
      (b1 >= 0x78 && b1 <= 0x7b) ||
      (b1 >= 0x80 && b1 <= 0xbf) ||
      b1 === 0xf3 ||
      b1 === 0x08 ||
      b1 === 0xd9 ||
      b1 === 0x76 ||
      b1 === 0xe5 ||
      b1 === 0xc5 ||
      b1 === 0xd5 ||
      b1 === 0xf5
    ) {
      return true;
    }
  }
  if (b0 === 0xed && b1 === 0x56) return true;
  if (b0 === 0x31) {
    const sp = b1 | (b2 << 8);
    if ((sp >= 0xc000 && sp <= 0xdfff) || (sp >= 0xfff0 && sp <= 0xffff)) return true;
  }
  if (b0 === 0xc3) {
    const target = b1 | (b2 << 8);
    if (target < 0x8000) return true;
  }
  if (b0 === 0x18 && b1 < 0x80) return true;
  return false;
}

export function detectPlatformFromMagicBytes(bytes: Uint8Array): ConsolePlatformId | null {
  if (!bytes || bytes.length < 16) return null;

  if (hasInesAt(bytes, 0) || hasInesAt(bytes, 512) || hasUnifHeader(bytes)) {
    return 'nes';
  }
  if (
    (bytes[0] === 0x46 && bytes[1] === 0x44 && bytes[2] === 0x53 && bytes[3] === 0x1a) ||
    readAsciiRange(bytes, 1, 14).includes('NINTENDO-HVC')
  ) {
    return 'nes';
  }

  // Sega Mega Drive / Genesis header at 0x100 (also word-swapped dumps and Sega Channel copyright)
  const mdHead = bytes.subarray(0, Math.min(bytes.length, 0x200));
  const mdSwapped = swapBytePairs(mdHead);
  if (
    findAsciiInRange(mdHead, 0x100, 0x110, 'SEGA') ||
    findAsciiInRange(mdSwapped, 0x100, 0x110, 'SEGA')
  ) {
    return 'md';
  }
  const mdCopyright = readAsciiRange(mdHead, 0x110, 16);
  const mdCopyrightSwapped = readAsciiRange(mdSwapped, 0x110, 16);
  if (/^\(C\)(SEGA|T-?\d)/i.test(mdCopyright) || /^\(C\)(SEGA|T-?\d)/i.test(mdCopyrightSwapped)) {
    return 'md';
  }
  const ssp = readU32BE(bytes, 0);
  const pc = readU32BE(bytes, 4);
  const sspSwapped = readU32BE(mdSwapped, 0);
  const pcSwapped = readU32BE(mdSwapped, 4);
  const isMdVector = (s: number, p: number) =>
    ((s >= 0x00ff0000 && s <= 0x01000000) || s === 0) && p >= 0x200 && p <= 0x1000;
  if (isMdVector(ssp, pc) || isMdVector(sspSwapped, pcSwapped)) {
    return 'md';
  }
  if (ssp === 0 && pc >= 0x200 && pc + 16 <= bytes.length) {
    const code = bytes.subarray(pc, pc + 16);
    if (
      containsByteSeqInWindow(code, 0, 16, [0x46, 0xfc, 0x27, 0x00]) ||
      containsByteSeqInWindow(code, 0, 16, [0x4a, 0xb9, 0x00, 0xa1, 0x00, 0x08]) ||
      containsByteSeqInWindow(code, 0, 16, [0x41, 0xf9]) ||
      containsByteSeqInWindow(code, 0, 16, [0x43, 0xf9]) ||
      containsByteSeqInWindow(code, 0, 16, [0x45, 0xf9]) ||
      containsByteSeqInWindow(code, 0, 16, [0x47, 0xf9]) ||
      containsByteSeqInWindow(code, 0, 16, [0x20, 0x7c]) ||
      containsByteSeqInWindow(code, 0, 16, [0x4e, 0xb9]) ||
      containsByteSeqInWindow(code, 0, 16, [0x4e, 0xf9]) ||
      containsByteSeqInWindow(code, 0, 16, [0x4e, 0x56]) ||
      containsByteSeqInWindow(code, 0, 16, [0x48, 0xe7]) ||
      containsByteSeqInWindow(code, 0, 16, [0x2f, 0x00])
    ) {
      return 'md';
    }
  }

  // Sega Master System / Game Gear ("TMR SEGA" at 0x7FF0 / 0x3FF0 / 0x1FF0, with optional 512B copier header)
  for (const offset of [0x7ff0, 0x3ff0, 0x1ff0, 0x81f0, 0x41f0, 0x21f0]) {
    if (readAsciiRange(bytes, offset, 8) === 'TMR SEGA') {
      return 'sms';
    }
  }

  // GBA Nintendo Logo bytes at 0x0004 + ARM branch
  if (
    bytes.length >= 192 &&
    bytes[0x03] === 0xea &&
    bytes[0x04] === 0x24 &&
    bytes[0x05] === 0xff &&
    bytes[0x06] === 0xae &&
    bytes[0x07] === 0x51 &&
    bytes[0x08] === 0x69 &&
    bytes[0x09] === 0x9a
  ) {
    return 'gba';
  }
  if (hasGbaHeaderChecksum(bytes)) {
    return 'gba';
  }

  // Game Boy / Game Boy Color Nintendo Logo at 0x0104
  if (
    bytes.length >= 0x150 &&
    bytes[0x104] === 0xce &&
    bytes[0x105] === 0xed &&
    bytes[0x106] === 0x66 &&
    bytes[0x107] === 0x66 &&
    bytes[0x108] === 0xcc &&
    bytes[0x109] === 0x0d
  ) {
    const cgbFlag = bytes[0x0143] ?? 0;
    return cgbFlag === 0x80 || cgbFlag === 0xc0 ? 'gbc' : 'gb';
  }
  const gbHeaderPlatform = hasGbHeaderChecksum(bytes);
  if (gbHeaderPlatform) {
    return gbHeaderPlatform;
  }

  // SNES Sufami Turbo cartridges
  if (readAsciiRange(bytes, 0, 14) === 'BANDAI SFC-ADX') {
    return 'snes';
  }

  // SNES LoROM / HiROM header checksums (with or without 512B copier header)
  const snesShift = bytes.length % 1024 === 512 ? 512 : 0;
  if (
    hasSnesChecksumAt(bytes, 0x7fc0 + snesShift) ||
    hasSnesChecksumAt(bytes, 0xffc0 + snesShift)
  ) {
    return 'snes';
  }
  if (
    hasSnesStructuralHeaderAt(bytes, 0x7fc0 + snesShift) ||
    hasSnesStructuralHeaderAt(bytes, 0xffc0 + snesShift)
  ) {
    return 'snes';
  }
  for (const headerOffset of [0x7fc0 + snesShift, 0xffc0 + snesShift]) {
    if (bytes.length < headerOffset + 32) continue;
    const resetVec = bytes[headerOffset + 0x3c] | (bytes[headerOffset + 0x3d] << 8);
    if (resetVec < 0x8000) continue;
    if (isSnesBootCode(bytes, resetVec - 0x8000) || isSnesBootCode(bytes, resetVec)) {
      return 'snes';
    }
  }
  if (isSnesBootCode(bytes, 0)) {
    return 'snes';
  }

  // Headerless SMS / GG dumps: Z80 reset vectors and boot sequences
  if (looksLikeSmsZ80(bytes)) {
    return 'sms';
  }

  return null;
}

function ensurePlatformExtension(rawFileName: string, platform: ConsolePlatformId): string {
  const normalized = normalizeAndroidCopySuffix(rawFileName);
  if (detectPlatformFromFileName(normalized)) return normalized;
  const fallbackExt = PLATFORMS[platform]?.extensions[0] || '.nes';
  return `${normalized || 'game'}${fallbackExt}`;
}

export function parseNesBytes(rawBytes: Uint8Array, rawFileName: string): ParsedNesRom {
  if (rawBytes.length < 16) {
    throw new Error('Файл слишком мал для образа картриджа NES (.nes).');
  }

  const fileName = ensurePlatformExtension(rawFileName, 'nes');

  // Handle UNIF (.unf) rare ROM container directly via FCEUmm
  if (hasUnifHeader(rawBytes)) {
    const totalKb = Math.max(1, Math.round(rawBytes.length / 1024));
    return {
      id: computeRomHash(rawBytes),
      platform: 'nes',
      platformLabel: PLATFORMS.nes.shortLabel,
      preferredCore: 'fceumm',
      title: cleanRomTitle(fileName),
      fileName,
      romBinary: uint8ToBinaryString(rawBytes),
      prgSizeKb: totalKb,
      chrSizeKb: 0,
      mapperId: -1,
      mapperName: 'UNIF (Универсальный формат NES)',
      mirroring: 'UNIF',
      hasBattery: true,
      sizeLabel: `${totalKb} КБ`,
      crc32: computeCrc32(rawBytes),
    };
  }

  // Strip 512-byte copier header automatically if iNES starts at offset 512
  const bytes =
    !hasInesAt(rawBytes, 0) && hasInesAt(rawBytes, 512) ? rawBytes.subarray(512) : rawBytes;

  if (!hasInesAt(bytes, 0)) {
    throw new Error(
      `Файл «${rawFileName}» не имеет заголовка iNES (NES\\x1A) или UNIF. Загрузите корректный образ NES.`
    );
  }

  const flags6 = bytes[6];
  const flags7 = bytes[7];
  const isNes20 = (flags7 & 0x0c) === 0x08;
  const headerTail = readAsciiRange(bytes, 7, 9);
  const hasDirtyHeader =
    !isNes20 &&
    (headerTail.includes('DiskDude') || bytes.slice(12, 16).some((b) => b !== 0));

  let mapperId = ((flags7 & 0xf0) | (flags6 >> 4)) & 0xff;
  if (isNes20) {
    mapperId |= (bytes[8] & 0x0f) << 8;
  } else if (hasDirtyHeader) {
    mapperId = flags6 >> 4;
  }

  const prgBanks = isNes20 ? bytes[4] | ((bytes[9] & 0x0f) << 8) : bytes[4];
  const chrBanks = isNes20 ? bytes[5] | ((bytes[9] & 0xf0) << 4) : bytes[5];
  const hasBattery = (flags6 & 0x02) !== 0;
  const fourScreen = (flags6 & 0x08) !== 0;
  const vertical = (flags6 & 0x01) !== 0;

  const mirroring = fourScreen
    ? '4 экрана'
    : vertical
      ? 'Вертикальное'
      : 'Горизонтальное';

  const prgSizeKb = prgBanks * 16;
  const chrSizeKb = chrBanks * 8;
  const totalKb = Math.max(1, Math.round(bytes.length / 1024));

  // Route NES 2.0 (extended mappers/submappers), dirty-header ROMs, or unsupported jsnes mappers directly to universal FCEUmm core
  const preferredCore =
    !hasDirtyHeader && !isNes20 && JSNES_SUPPORTED_MAPPERS.has(mapperId) ? 'jsnes' : 'fceumm';

  const mapperLabelBase = MAPPER_NAMES[mapperId] ?? `Маппер ${mapperId}`;
  const mapperName = isNes20
    ? `${mapperLabelBase} · NES 2.0`
    : hasDirtyHeader
      ? `${mapperLabelBase} · FCEUmm CRC`
      : mapperLabelBase;

  return {
    id: computeRomHash(bytes),
    platform: 'nes',
    platformLabel: PLATFORMS.nes.shortLabel,
    preferredCore,
    title: cleanRomTitle(fileName),
    fileName,
    romBinary: uint8ToBinaryString(bytes),
    prgSizeKb,
    chrSizeKb,
    mapperId,
    mapperName,
    mirroring,
    hasBattery,
    sizeLabel: `${totalKb} КБ`,
    crc32: computeCrc32(bytes),
  };
}

export function isHtmlOrTextRomBytes(bytes: Uint8Array): boolean {
  if (!bytes || bytes.length < 16) return true;
  const sampleLen = Math.min(bytes.length, 512);
  let text = '';
  for (let i = 0; i < sampleLen; i++) {
    const b = bytes[i];
    if (b === 0) return false;
    text += String.fromCharCode(b);
  }
  const trimmed = text.replace(/^\uFEFF/, '').trimStart().toLowerCase();
  return (
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<head') ||
    trimmed.startsWith('<body') ||
    trimmed.startsWith('<script') ||
    trimmed.startsWith('<div') ||
    trimmed.startsWith('<?xml')
  );
}

export function isValidCachedRomBinary(fileName: string, romBinary: string): boolean {
  if (!fileName || !romBinary || romBinary.length < 128) return false;
  const head = romBinary.slice(0, 256).replace(/^\uFEFF/, '').trimStart().toLowerCase();
  if (
    head.startsWith('<!doctype') ||
    head.startsWith('<html') ||
    head.startsWith('<head') ||
    head.startsWith('<body') ||
    head.startsWith('<script') ||
    head.startsWith('<div') ||
    head.startsWith('<?xml')
  ) {
    return false;
  }

  const normalizedName = normalizeAndroidCopySuffix(fileName).toLowerCase();
  const hasRomExt = ALL_SUPPORTED_ROM_EXTENSIONS.some((ext) => normalizedName.endsWith(ext));
  if (hasRomExt) return true;

  // Fallback magic-byte check on first 64KB if file was renamed without extension
  const headBytes = binaryStringToUint8(romBinary.slice(0, Math.min(romBinary.length, 66048)));
  return detectPlatformFromMagicBytes(headBytes) !== null;
}

export function parseUniversalRomBytes(
  bytes: Uint8Array,
  rawFileName: string,
  platformHint?: ConsolePlatformId
): ParsedNesRom {
  if (isHtmlOrTextRomBytes(bytes)) {
    throw new Error(
      `Файл «${rawFileName}» не является корректным образом ROM (получена HTML-страница или повреждённые данные).`
    );
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x7f &&
    bytes[1] === 0x45 &&
    bytes[2] === 0x4c &&
    bytes[3] === 0x46
  ) {
    throw new Error(
      `Файл «${rawFileName}» — ELF-бинарник, а не образ ROM. Найдите ROM-дамп игры в формате .gba.`
    );
  }

  const normalizedName = normalizeAndroidCopySuffix(rawFileName);
  const lower = normalizedName.toLowerCase();
  const detectedFromName = detectPlatformFromFileName(normalizedName);
  const detectedFromMagic = detectPlatformFromMagicBytes(bytes);

  const platform = detectedFromName || detectedFromMagic || platformHint;
  if (!platform) {
    throw new Error(
      `Файл «${rawFileName}» не распознан как поддерживаемый ROM (.nes, .md, .bin, .sfc, .smc, .gb, .gbc, .gba, .sms, .gg, .zip, .7z).`
    );
  }

  const fileName = ensurePlatformExtension(normalizedName, platform);
  const lowerFinal = fileName.toLowerCase();

  if (
    platform === 'nes' &&
    !lowerFinal.endsWith('.fds') &&
    (hasInesAt(bytes, 0) || hasInesAt(bytes, 512) || hasUnifHeader(bytes))
  ) {
    return parseNesBytes(bytes, fileName);
  }

  const totalKb = Math.max(1, Math.round(bytes.length / 1024));
  const meta = PLATFORMS[platform];
  let title = cleanRomTitle(fileName);
  let mapperName = meta.shortLabel;
  let finalPlatform: ConsolePlatformId = platform;
  let hasBattery = true;
  let mirroring = meta.badge;
  let headerTitle: string | undefined;
  let region: string | undefined;
  let serialCode: string | undefined;
  let releaseYearHint: string | undefined;
  let isSmdInterleaved = false;

  const isCrypticTitle = /^(?:rom|game|sega|md|snes|sfc|smc|unnamed)[-_.\s]*\d*$/i.test(title.trim());

  if (platform === 'nes' && lowerFinal.endsWith('.fds')) {
    mapperName = 'Famicom Disk System';
  } else if (platform === 'md') {
    const looksSmd =
      lower.endsWith('.smd') &&
      bytes.length > 512 &&
      bytes.length % 16384 === 512 &&
      bytes[8] === 0xaa &&
      bytes[9] === 0xbb;
    isSmdInterleaved = looksSmd;

    const sysTag = !looksSmd ? readAsciiRange(bytes, 0x100, 16) : '';
    const hasMdHeader = sysTag.toUpperCase().includes('SEGA');

    if (hasMdHeader) {
      const copyrightStr = readAsciiRange(bytes, 0x110, 16);
      const yearMatch = copyrightStr.match(/\b(198\d|199\d|200\d|201\d|202\d)\b/);
      if (yearMatch) releaseYearHint = yearMatch[1];

      const domTitle = readAsciiRange(bytes, 0x120, 48);
      const overseasTitle = readAsciiRange(bytes, 0x150, 48);
      const pickedHeaderTitle = (overseasTitle.length >= 2 ? overseasTitle : domTitle)
        .replace(/\s+/g, ' ')
        .trim();
      if (pickedHeaderTitle.length >= 2 && /[a-zA-Z0-9]/.test(pickedHeaderTitle)) {
        headerTitle = pickedHeaderTitle;
        if (isCrypticTitle) {
          title = pickedHeaderTitle;
        }
      }

      const rawSerial = readAsciiRange(bytes, 0x180, 14).replace(/\s+/g, ' ').trim();
      if (rawSerial.length >= 4 && /[A-Z0-9-]/.test(rawSerial)) {
        serialCode = rawSerial;
      }

      const regionCode = readAsciiRange(bytes, 0x1f0, 16).toUpperCase();
      const regionLabels: string[] = [];
      if (regionCode.includes('J')) regionLabels.push('Япония');
      if (regionCode.includes('U')) regionLabels.push('США');
      if (regionCode.includes('E')) regionLabels.push('Европа');
      if (regionLabels.length > 0) {
        region = regionLabels.join(' / ');
        mirroring = regionLabels.join('/');
      }
    }

    mapperName = looksSmd
      ? 'Sega Mega Drive (SMD)'
      : sysTag.toUpperCase().includes('MEGA') || sysTag.toUpperCase().includes('GENESIS')
        ? 'Sega 16-Бит (M68K)'
        : 'Sega Mega Drive';
  } else if (platform === 'sms') {
    mapperName = lower.endsWith('.gg') ? 'Sega Game Gear' : 'Sega Master System';
  } else if (platform === 'snes') {
    const hasCopierHeader = bytes.length % 1024 === 512;
    const shift = hasCopierHeader ? 512 : 0;
    const loOffset = 0x7fc0 + shift;
    const hiOffset = 0xffc0 + shift;
    let snesHeaderOffset = -1;
    let snesMappingLabel = 'LoROM/HiROM';

    if (hasSnesChecksumAt(bytes, hiOffset)) {
      snesHeaderOffset = hiOffset;
      snesMappingLabel = 'HiROM';
    } else if (hasSnesChecksumAt(bytes, loOffset)) {
      snesHeaderOffset = loOffset;
      snesMappingLabel = 'LoROM';
    } else if (bytes.length >= hiOffset + 32) {
      const loCandidate = readAsciiRange(bytes, loOffset, 21);
      const hiCandidate = readAsciiRange(bytes, hiOffset, 21);
      if (hiCandidate.length >= 4 && /[A-Z0-9]/.test(hiCandidate)) {
        snesHeaderOffset = hiOffset;
        snesMappingLabel = 'HiROM';
      } else if (loCandidate.length >= 4 && /[A-Z0-9]/.test(loCandidate)) {
        snesHeaderOffset = loOffset;
        snesMappingLabel = 'LoROM';
      }
    }

    let chipLabel = '';
    if (snesHeaderOffset >= 0 && bytes.length >= snesHeaderOffset + 32) {
      const rawSnesTitle = readAsciiRange(bytes, snesHeaderOffset, 21).replace(/\s+/g, ' ').trim();
      if (rawSnesTitle.length >= 3 && /[a-zA-Z0-9]/.test(rawSnesTitle)) {
        headerTitle = rawSnesTitle;
        if (isCrypticTitle) {
          title = rawSnesTitle;
        }
      }

      const mapMode = bytes[snesHeaderOffset + 0x15] ?? 0;
      if ((mapMode & 0x05) === 0x05) snesMappingLabel = 'ExHiROM';
      else if ((mapMode & 0x01) !== 0) snesMappingLabel = 'HiROM';
      else snesMappingLabel = 'LoROM';

      const romType = bytes[snesHeaderOffset + 0x16] ?? 0;
      const hiNib = romType & 0xf0;
      const loNib = romType & 0x0f;
      if (hiNib === 0x10) chipLabel = ' · Super FX';
      else if (hiNib === 0x30) chipLabel = ' · SA-1';
      else if (hiNib === 0x20) chipLabel = ' · OBC1';
      else if (hiNib === 0x40) chipLabel = ' · S-DD1';
      else if (hiNib === 0xf0) chipLabel = ' · CX4/Spec';
      else if (loNib >= 0x03 && loNib <= 0x05) chipLabel = ' · DSP';
      hasBattery = [0x02, 0x05, 0x06, 0x09, 0x15, 0x1a, 0x25, 0x35, 0x45, 0xf6].includes(romType);

      const country = bytes[snesHeaderOffset + 0x19] ?? 0xff;
      const snesRegions: Record<number, string> = {
        0: 'Япония (NTSC-J)',
        1: 'США (NTSC)',
        2: 'Европа (PAL)',
        3: 'Швеция (PAL)',
        4: 'Финляндия (PAL)',
        5: 'Дания (PAL)',
        6: 'Франция (PAL)',
        7: 'Нидерланды (PAL)',
        8: 'Испания (PAL)',
        9: 'Германия (PAL)',
        10: 'Италия (PAL)',
        11: 'Китай (PAL)',
        13: 'Корея (NTSC)',
      };
      if (snesRegions[country]) {
        region = snesRegions[country];
        mirroring = country <= 1 || country === 13 ? 'NTSC' : 'PAL';
      }
    }

    mapperName = `SNES ${snesMappingLabel}${chipLabel}${hasCopierHeader ? ' (+512B)' : ''}`;
  } else if (platform === 'gb' || platform === 'gbc') {
    const cgbFlag = bytes[0x0143] ?? 0;
    if (cgbFlag === 0x80 || cgbFlag === 0xc0) {
      finalPlatform = 'gbc';
    }
    mapperName = finalPlatform === 'gbc' ? 'Game Boy Color' : 'Game Boy DMG';
  } else if (platform === 'gba') {
    mapperName = 'Game Boy Advance (32-Бит)';
  }

  return {
    id: computeRomHash(bytes),
    platform: finalPlatform,
    platformLabel: PLATFORMS[finalPlatform].shortLabel,
    preferredCore: PLATFORMS[finalPlatform].retroCore,
    title,
    fileName,
    romBinary: uint8ToBinaryString(bytes),
    prgSizeKb: totalKb,
    chrSizeKb: 0,
    mapperId: -1,
    mapperName,
    mirroring,
    hasBattery,
    sizeLabel: `${totalKb} КБ`,
    crc32: computeCrc32(bytes),
    headerTitle,
    region,
    serialCode,
    releaseYearHint,
    isSmdInterleaved,
  };
}

function scoreClientRomEntry(name: string): number {
  const base = (name.split('/').pop() || name).toLowerCase();
  let score = 0;
  if (/\[t[\+\-]rus|\(rus\)|\brus\b/i.test(base)) score += 120;
  if (/\[!\]/.test(base)) score += 80;
  if (/\((world|w|usa, europe|ue|usa|u|europe|e|en)\)/i.test(base)) score += 60;
  if (/\[b\d*\]/.test(base)) score -= 200;
  if (/\[o\d*\]/.test(base)) score -= 120;
  if (/\[h\d*[a-z]?\]|hack/i.test(base)) score -= 90;
  if (/\((beta|proto|sample|demo|unl)\)/i.test(base)) score -= 50;
  return score;
}

export async function loadRomFromBytes(
  bytes: Uint8Array,
  fileName: string,
  platformHint?: ConsolePlatformId
): Promise<ParsedNesRom> {
  const normalizedName = normalizeAndroidCopySuffix(fileName);
  const lower = normalizedName.toLowerCase();

  const is7zHeader =
    bytes.length >= 6 &&
    bytes[0] === 0x37 &&
    bytes[1] === 0x7a &&
    bytes[2] === 0xbc &&
    bytes[3] === 0xaf &&
    bytes[4] === 0x27 &&
    bytes[5] === 0x1c;

  if (lower.endsWith('.7z') || is7zHeader) {
    // 1. Offline-first client-side 7z-wasm extraction (works completely without server/internet)
    try {
      const localUnpacked = await extractRomFrom7zClient(bytes, fileName);
      const parsed = parseUniversalRomBytes(localUnpacked.romBytes, localUnpacked.fileName, platformHint);
      if (localUnpacked.embeddedDescription) parsed.extractedDescription = localUnpacked.embeddedDescription;
      if (localUnpacked.embeddedCoverDataUrl) parsed.extractedCoverDataUrl = localUnpacked.embeddedCoverDataUrl;
      return parsed;
    } catch (clientErr) {
      // 2. Fallback to server /api/rom/unpack only when Node.js backend is actually running
      if (
        (typeof navigator !== 'undefined' && !navigator.onLine) ||
        !(await isBackendAvailable())
      ) {
        throw clientErr instanceof Error
          ? clientErr
          : new Error(`Не удалось распаковать .7z архив «${fileName}» в браузере.`);
      }
      const res = await fetch('/api/rom/unpack', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-File-Name': encodeURIComponent(fileName),
        },
        body: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
      });
      const rawText = await res.text();
      let data: {
        fileName?: string;
        base64?: string;
        embeddedDescription?: string;
        embeddedCoverDataUrl?: string;
        error?: string;
      } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        throw new Error(`Ошибка распаковки .7z архива «${fileName}» (HTTP ${res.status}).`);
      }
      if (!res.ok || !data.base64 || !data.fileName) {
        throw new Error(data.error || `Не удалось распаковать .7z архив «${fileName}».`);
      }
      const unpackedBytes = base64ToUint8(data.base64);
      const parsed = parseUniversalRomBytes(unpackedBytes, data.fileName, platformHint);
      if (data.embeddedDescription) parsed.extractedDescription = data.embeddedDescription;
      if (data.embeddedCoverDataUrl) parsed.extractedCoverDataUrl = data.embeddedCoverDataUrl;
      return parsed;
    }
  }

  const isZipHeader =
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07);

  if (lower.endsWith('.zip') || isZipHeader) {
    if (bytes.length >= 4 && bytes[0] === 0x52 && bytes[1] === 0x61 && bytes[2] === 0x72) {
      throw new Error('Этот файл является архивом RAR, а не .zip. Перепакуйте в .zip или .7z.');
    }

    let entries: Record<string, Uint8Array>;
    try {
      entries = unzipSync(bytes);
    } catch {
      throw new Error(`Не удалось распаковать ZIP-архив «${fileName}». Возможно, он повреждён или зашифрован паролем.`);
    }

    const names = Object.keys(entries).filter((n) => !isZipJunkEntry(n));
    const romCandidates = names.filter((n) =>
      ALL_SUPPORTED_ROM_EXTENSIONS.some((ext) => normalizeAndroidCopySuffix(n).toLowerCase().endsWith(ext))
    );
    if (romCandidates.length === 0) {
      throw new Error(
        'Внутри ZIP-архива не найден образ игры (.nes, .unf, .fds, .md, .bin, .gen, .sfc, .smc, .gb, .gbc, .gba, .sms).'
      );
    }
    romCandidates.sort((a, b) => scoreClientRomEntry(b) - scoreClientRomEntry(a));
    const romName = romCandidates[0];

    const cleanName = romName.split('/').pop() || normalizedName.replace(/\.zip$/i, '.nes');
    const parsed = parseUniversalRomBytes(entries[romName], cleanName, platformHint);

    const txtName = names.find(
      (n) => n !== romName && (/\.(txt|nfo)$/i.test(n) || /readme\.md$/i.test(n))
    );
    if (txtName) {
      try {
        const text = new TextDecoder('utf-8').decode(entries[txtName]).trim();
        if (text) parsed.extractedDescription = text.slice(0, 600);
      } catch {
        // Ignore decode failure
      }
    }

    const imgName = names.find((n) => /\.(png|jpe?g|webp)$/i.test(n));
    if (imgName) {
      const ext = imgName.split('.').pop()?.toLowerCase() || 'png';
      const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png';
      const imgBytes = entries[imgName];
      if (imgBytes.length <= 2 * 1024 * 1024) {
        parsed.extractedCoverDataUrl = `data:${mime};base64,${btoa(uint8ToBinaryString(imgBytes))}`;
      }
    }

    return parsed;
  }

  return parseUniversalRomBytes(bytes, normalizedName, platformHint);
}

export async function loadRomFromFile(file: File, platformHint?: ConsolePlatformId): Promise<ParsedNesRom> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  return loadRomFromBytes(bytes, file.name, platformHint);
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function extractExtension(fileName?: string): string {
  if (!fileName) return '.nes';
  const m = fileName.match(/\.(nes|unf|fds|md|bin|gen|smd|sms|gg|sfc|smc|gb|gbc|gba)$/i);
  return m ? `.${m[1].toLowerCase()}` : '.nes';
}

export function downloadRomAsNes(title: string, romBinary: string, fileName?: string): void {
  const bytes = binaryStringToUint8(romBinary);
  const ext = extractExtension(fileName);
  const safeName = title.replace(/[^a-zA-Z0-9а-яА-ЯёЁ._ -]/g, '').trim().replace(/\s+/g, '_') || 'game';
  triggerBlobDownload(new Blob([bytes.buffer as ArrayBuffer], { type: 'application/octet-stream' }), `${safeName}${ext}`);
}

export function downloadRomAsZip(
  title: string,
  romBinary: string,
  meta: {
    fileName?: string;
    platformLabel?: string;
    description?: string;
    mapperName?: string;
    year?: string;
    developer?: string;
  }
): void {
  const bytes = binaryStringToUint8(romBinary);
  const ext = extractExtension(meta.fileName);
  const safeName = title.replace(/[^a-zA-Z0-9а-яА-ЯёЁ._ -]/g, '').trim().replace(/\s+/g, '_') || 'game';
  const crc = computeCrc32(bytes);
  const readme = [
    `Название: ${title}`,
    meta.platformLabel ? `Платформа: ${meta.platformLabel}` : '',
    meta.developer ? `Разработчик: ${meta.developer}` : '',
    meta.year ? `Год: ${meta.year}` : '',
    meta.mapperName ? `Система / Маппер: ${meta.mapperName}` : '',
    `CRC32: ${crc}`,
    `Размер: ${Math.max(1, Math.round(bytes.length / 1024))} КБ`,
    '',
    meta.description ? `Описание:\n${meta.description}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const zipped = zipSync({
    [`${safeName}${ext}`]: bytes,
    'ОПИСАНИЕ.txt': strToU8(readme),
  });
  triggerBlobDownload(new Blob([zipped.buffer as ArrayBuffer], { type: 'application/zip' }), `${safeName}.zip`);
}
