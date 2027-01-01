import { execFile } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';
import type { SevenZipModuleFactory } from '7z-wasm';

const execFileAsync = promisify(execFile);

const UNPACKED_ROM_EXTS = new Set([
  '.nes',
  '.unf',
  '.fds',
  '.md',
  '.bin',
  '.gen',
  '.smd',
  '.sms',
  '.gg',
  '.sfc',
  '.smc',
  '.gb',
  '.gbc',
  '.gba',
]);

let cachedWasmBinary: ArrayBuffer | null = null;
let cachedSevenZipFactory: SevenZipModuleFactory | null | undefined;

async function loadSevenZipFactory(): Promise<SevenZipModuleFactory | null> {
  if (cachedSevenZipFactory !== undefined) return cachedSevenZipFactory;
  try {
    const mod = await import('7z-wasm');
    cachedSevenZipFactory = (mod.default || mod) as SevenZipModuleFactory;
  } catch {
    cachedSevenZipFactory = null;
  }
  return cachedSevenZipFactory;
}

async function getSevenZipWasmBinary(): Promise<ArrayBuffer | undefined> {
  if (cachedWasmBinary) return cachedWasmBinary;
  const selfDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), 'node_modules/7z-wasm/7zz.wasm'),
    path.resolve(selfDir, '../node_modules/7z-wasm/7zz.wasm'),
  ];
  for (const p of candidates) {
    try {
      const buf = await fs.readFile(p);
      cachedWasmBinary = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      return cachedWasmBinary;
    } catch {
      // Try next candidate
    }
  }
  return undefined;
}

export function is7zBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 6 &&
    bytes[0] === 0x37 &&
    bytes[1] === 0x7a &&
    bytes[2] === 0xbc &&
    bytes[3] === 0xaf &&
    bytes[4] === 0x27 &&
    bytes[5] === 0x1c
  );
}

export function scoreRomCandidateName(filePath: string): number {
  const base = (filePath.split('/').pop() || filePath).toLowerCase();
  const ext = path.extname(base);
  if (!UNPACKED_ROM_EXTS.has(ext)) return -10000;

  let score = 0;

  // Prefer verified / Russian / standard English regions in GoodTools & No-Intro merged archives
  if (/\[t[\+\-]rus|\(rus\)|\brus\b/i.test(base)) score += 120;
  if (/\[!\]/.test(base)) score += 80;
  if (/\((world|w|usa, europe|ue|usa|u|europe|e|en)\)/i.test(base)) score += 60;
  if (/\((rev\s*[a-z0-9]+|v\d)/i.test(base)) score += 15;

  // Slightly prefer modern clean formats (.md / .gen over interleaved .smd, .nes over .unf)
  if (ext === '.md' || ext === '.gen' || ext === '.nes' || ext === '.sfc' || ext === '.gba') {
    score += 10;
  }

  // Penalize bad dumps, hacks, overdumps, trainered, betas, pirates unless no clean dump exists
  if (/\[b\d*\]/.test(base)) score -= 200;
  if (/\[o\d*\]/.test(base)) score -= 120;
  if (/\[h\d*[a-z]?\]|hack/i.test(base)) score -= 90;
  if (/\[t\d+\]|\[f\d*\]|\[p\d*\]/i.test(base)) score -= 60;
  if (/\((beta|proto|sample|demo|unl)\)/i.test(base)) score -= 50;
  if (/\[a\d+\]/.test(base)) score -= 25;

  // Prefer shorter cleaner filename on ties
  score -= Math.min(40, Math.floor(base.length / 4));
  return score;
}

export function pickBestRomEntryKey(keys: string[]): string | null {
  const romCandidates = keys.filter((k) => {
    const base = k.split('/').pop() || '';
    if (!base || k.includes('__MACOSX/') || base.startsWith('._')) return false;
    return UNPACKED_ROM_EXTS.has(path.extname(base).toLowerCase());
  });
  if (romCandidates.length === 0) return null;

  romCandidates.sort((a, b) => scoreRomCandidateName(b) - scoreRomCandidateName(a));
  return romCandidates[0];
}

export interface UnpackedArchiveRom {
  romBytes: Uint8Array;
  fileName: string;
  embeddedDescription?: string;
  embeddedCoverDataUrl?: string;
}

async function extractWithSystemCliFallback(
  archiveBytes: Uint8Array,
  originalFileName: string
): Promise<UnpackedArchiveRom | null> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'retrobox-7z-'));
  const arcFile = path.join(tmpDir, 'archive.7z');
  const outDir = path.join(tmpDir, 'out');

  try {
    await fs.mkdir(outDir, { recursive: true });
    await fs.writeFile(arcFile, archiveBytes);

    const cliCandidates: Array<{ cmd: string; args: string[] }> = [
      { cmd: '7z', args: ['x', '-y', `-o${outDir}`, arcFile] },
      { cmd: '7za', args: ['x', '-y', `-o${outDir}`, arcFile] },
      { cmd: 'C:\\Program Files\\7-Zip\\7z.exe', args: ['x', '-y', `-o${outDir}`, arcFile] },
      { cmd: 'C:\\Program Files (x86)\\7-Zip\\7z.exe', args: ['x', '-y', `-o${outDir}`, arcFile] },
      { cmd: 'tar', args: ['-xf', arcFile, '-C', outDir] },
    ];

    let extracted = false;
    for (const c of cliCandidates) {
      try {
        await execFileAsync(c.cmd, c.args, { timeout: 20000 });
        extracted = true;
        break;
      } catch {
        // Try next binary
      }
    }
    if (!extracted) return null;

    const relFiles: string[] = [];
    const walkDisk = async (dir: string, prefix = '') => {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const ent of entries) {
        const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          await walkDisk(full, rel);
        } else if (ent.isFile()) {
          relFiles.push(rel);
        }
      }
    };
    await walkDisk(outDir);

    const bestRel = pickBestRomEntryKey(relFiles);
    if (!bestRel) {
      throw new Error(
        `Внутри 7z-архива «${originalFileName}» не найден поддерживаемый образ ROM.`
      );
    }
    const romBytes = new Uint8Array(await fs.readFile(path.join(outDir, ...bestRel.split('/'))));

    let embeddedDescription: string | undefined;
    const txtRel = relFiles.find((n) => /\.(txt|nfo)$/i.test(n) || /readme\.md$/i.test(n));
    if (txtRel) {
      try {
        const text = (await fs.readFile(path.join(outDir, ...txtRel.split('/')), 'utf-8')).trim();
        if (text) embeddedDescription = text.slice(0, 800);
      } catch {
        // Ignore
      }
    }

    return {
      romBytes,
      fileName: path.basename(bestRel),
      embeddedDescription,
    };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function extractRomFrom7zBuffer(
  archiveBytes: Uint8Array,
  originalFileName: string
): Promise<UnpackedArchiveRom> {
  const SevenZip = await loadSevenZipFactory();
  if (!SevenZip) {
    const cliResult = await extractWithSystemCliFallback(archiveBytes, originalFileName);
    if (cliResult) return cliResult;
    throw new Error(
      'Модуль 7z-wasm не установлен. Выполните «npm install» (или заново запустите RetroBox-Win11.bat).'
    );
  }

  const wasmBinary = await getSevenZipWasmBinary();
  const stderrLines: string[] = [];

  const sevenZip = await SevenZip({
    ...(wasmBinary ? { wasmBinary } : {}),
    print: () => {},
    printErr: (line: string) => {
      if (line) stderrLines.push(line);
    },
  });

  const archivePath = '/archive_input.7z';
  const outRoot = '/extract_out';
  sevenZip.FS.mkdir(outRoot);
  sevenZip.FS.writeFile(archivePath, archiveBytes);

  try {
    sevenZip.callMain(['x', '-y', `-o${outRoot}`, archivePath]);
  } catch (err) {
    const detail = stderrLines.slice(-2).join(' ').trim();
    throw new Error(
      `Не удалось распаковать архив «${originalFileName}»${detail ? `: ${detail}` : err instanceof Error ? `: ${err.message}` : ''}`
    );
  }

  const collectedFiles: string[] = [];
  const walkMemFs = (dir: string) => {
    let items: string[];
    try {
      items = sevenZip.FS.readdir(dir);
    } catch {
      return;
    }
    for (const name of items) {
      if (name === '.' || name === '..') continue;
      const full = dir === '/' ? `/${name}` : `${dir}/${name}`;
      let stat;
      try {
        stat = sevenZip.FS.stat(full);
      } catch {
        continue;
      }
      if (sevenZip.FS.isDir(stat.mode)) {
        walkMemFs(full);
      } else if (sevenZip.FS.isFile(stat.mode)) {
        collectedFiles.push(full);
      }
    }
  };
  walkMemFs(outRoot);

  const relNames = collectedFiles.map((f) => f.slice(outRoot.length + 1));
  const bestRel = pickBestRomEntryKey(relNames);
  if (!bestRel) {
    throw new Error(
      `Внутри 7z-архива «${originalFileName}» не найден поддерживаемый образ ROM (.md, .bin, .gen, .smd, .nes, .sfc, .gb, .gba, .sms).`
    );
  }

  const bestAbs = `${outRoot}/${bestRel}`;
  const romBytes = new Uint8Array(sevenZip.FS.readFile(bestAbs));

  let embeddedDescription: string | undefined;
  const txtRel = relNames.find((n) => /\.(txt|nfo)$/i.test(n) || /readme\.md$/i.test(n));
  if (txtRel) {
    try {
      const txtBytes = sevenZip.FS.readFile(`${outRoot}/${txtRel}`);
      const text = new TextDecoder('utf-8').decode(txtBytes).trim();
      if (text) embeddedDescription = text.slice(0, 800);
    } catch {
      // Ignore text decode errors
    }
  }

  let embeddedCoverDataUrl: string | undefined;
  const imgRel = relNames.find((n) => /\.(png|jpe?g|webp)$/i.test(n));
  if (imgRel) {
    try {
      const imgBytes = sevenZip.FS.readFile(`${outRoot}/${imgRel}`);
      if (imgBytes.length > 0 && imgBytes.length <= 2 * 1024 * 1024) {
        const ext = path.extname(imgRel).slice(1).toLowerCase() || 'png';
        const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext}`;
        embeddedCoverDataUrl = `data:${mime};base64,${Buffer.from(imgBytes).toString('base64')}`;
      }
    } catch {
      // Ignore cover extraction errors
    }
  }

  return {
    romBytes,
    fileName: path.basename(bestRel),
    embeddedDescription,
    embeddedCoverDataUrl,
  };
}
