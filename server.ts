import 'dotenv/config';
import express from 'express';
import { existsSync } from 'fs';
import fs from 'fs/promises';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { unzipSync, zipSync, strToU8 } from 'fflate';
import {
  computeCrc32,
  detectServerPlatform,
  isSafePublicUrl,
  parseDatCatalog,
  parseGamelistXml,
  parseUrlSmart,
  resolveArchiveRomFile,
  searchArchiveOrgUniversal,
  searchEmuRussiaCatalog,
  searchIndexedDirectRoms,
  SERVER_PLATFORM_LABELS,
  type InternetGameEntry,
  type ServerPlatformId,
} from './server/parsers.ts';
import {
  browseEmuLandCatalog,
  fetchEmuLandGameDetails,
  getEmuLandFetchHeaders,
  resolveEmuLandDownloadUrl,
  searchEmuLandGames,
} from './server/emuLand.ts';
import { normalizeEmuLandSearchQuery } from './server/emuLandParser.ts';
import { createTtlCache } from './server/ttlCache.ts';
import {
  EMULAND_PLATFORMS,
  ensureEmuLandIndex,
  filterEmuLandIndexEntries,
  getEmuLandIndexStatus,
} from './server/emuLandIndex.ts';
import {
  extractRomFrom7zBuffer,
  is7zBytes,
  pickBestRomEntryKey,
} from './server/archive7z.ts';
import {
  getPackExportStatus,
  startPackExport,
  stopPackExport,
  type PackExportMode,
} from './server/packExporter.ts';
import {
  addOrScanLocalFolder,
  buildRomCacheKey,
  clearOnlineDiskCache,
  deleteCachedOnlineRom,
  enrichGameMetadataByTitle,
  enrichLocalGame,
  enrichLocalGamesBatch,
  getAllLocalIndexedGames,
  getCachedOnlineRom,
  getCacheStats,
  getLocalFoldersById,
  getRegisteredFolders,
  getSafeThumbPath,
  getScanStatus,
  getThumbStream,
  hasCachedOnlineRom,
  IMAGE_EXTS,
  initLocalLibrary,
  isForbiddenLocalFolderPath,
  isHtmlPayloadBytes,
  isPathInRegisteredFolders,
  listCachedOnlineRoms,
  pickLocalFolderWin32,
  putCachedOnlineRom,
  queryLocalGames,
  readLocalGameRom,
  removeLocalFolder,
  rescanLocalFolder,
} from './server/localLibrary.ts';
import {
  addOrScanNetworkShare,
  discoverNetworkShares,
  enrichNetworkGame,
  enrichNetworkGamesBatch,
  fetchNetworkShareImage,
  getAllNetworkIndexedGames,
  getNetworkScanStatus,
  getNetworkSharesById,
  getRegisteredNetworkShares,
  initNetworkShares,
  queryNetworkGames,
  readNetworkGameRom,
  removeNetworkShare,
  rescanNetworkShare,
  testNetworkShareConnection,
} from './server/networkShare.ts';
import {
  analyzeReleaseTags,
  deduplicateCatalogItems,
  getCanonicalGameKey,
  scoreCatalogCandidate,
  sortCatalogEntries,
  type CatalogSortMode,
  type CatalogVariantRef,
} from './src/emulator/catalogIdentity.ts';
import {
  isWeakCatalogDescription,
  resolveCatalogBaseline,
} from './src/emulator/retroCatalogDb.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

function toProxiedImageUrl(url: string | null): string | null {
  if (!url) return null;
  if (url.startsWith('/')) return url;
  return `/api/proxy/image?url=${encodeURIComponent(url)}`;
}

function computeEntryCacheKey(e: InternetGameEntry): string {
  if (e.emulandPath) return buildRomCacheKey(`el:${e.emulandPath}`);
  if (e.romUrl) return buildRomCacheKey(`url:${e.romUrl}`);
  if (e.archiveIdentifier) return buildRomCacheKey(`arc:${e.archiveIdentifier}`);
  const cleanTitle = (e.archiveSearchHint || e.title)
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^\wа-яА-ЯёЁ\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const plat = e.platform !== 'other' ? e.platform : 'all';
  return buildRomCacheKey(`ql:${plat}:${cleanTitle}`);
}

function withProxiedCovers(entries: InternetGameEntry[]): Array<InternetGameEntry & { cacheKey: string; isCached: boolean }> {
  return entries.map((e) => {
    const cacheKey = computeEntryCacheKey(e);
    return {
      ...e,
      coverUrl: toProxiedImageUrl(e.coverUrl),
      screenshots: (e.screenshots || []).map((s) => toProxiedImageUrl(s) || s).filter(Boolean),
      cacheKey,
      isCached: hasCachedOnlineRom(cacheKey),
    };
  });
}

function readAsciiServer(bytes: Uint8Array, start: number, len: number): string {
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

function hasSnesChecksumServer(bytes: Uint8Array, offset: number): boolean {
  if (bytes.length < offset + 32) return false;
  const comp = bytes[offset + 28] | (bytes[offset + 29] << 8);
  const sum = bytes[offset + 30] | (bytes[offset + 31] << 8);
  return (comp ^ sum) === 0xffff && (comp !== 0 || sum !== 0);
}

function inspectRomBytes(bytes: Uint8Array, fileName: string): {
  platform: ServerPlatformId;
  platformLabel: string;
  mapperId: number;
  prgSizeKb: number;
  chrSizeKb: number;
  mirroring: string;
  hasBattery: boolean;
  crc32: string;
  headerTitle?: string;
  region?: string;
  serialCode?: string;
  releaseYearHint?: string;
  mapperName?: string;
} {
  const crc32 = computeCrc32(bytes);
  const isUnif =
    bytes.length >= 16 &&
    bytes[0] === 0x55 &&
    bytes[1] === 0x4e &&
    bytes[2] === 0x49 &&
    bytes[3] === 0x46;
  if (isUnif) {
    const kb = Math.max(1, Math.round(bytes.length / 1024));
    return {
      platform: 'nes',
      platformLabel: SERVER_PLATFORM_LABELS.nes,
      mapperId: -1,
      prgSizeKb: kb,
      chrSizeKb: 0,
      mirroring: 'UNIF',
      hasBattery: true,
      crc32,
      mapperName: 'UNIF (Универсальный формат NES)',
    };
  }

  const isInes =
    bytes.length >= 16 &&
    bytes[0] === 0x4e &&
    bytes[1] === 0x45 &&
    bytes[2] === 0x53 &&
    bytes[3] === 0x1a;

  if (isInes && /\.nes$/i.test(fileName)) {
    const prgBanks = bytes[4];
    const chrBanks = bytes[5];
    const flags6 = bytes[6];
    const flags7 = bytes[7];
    const isNes20 = (flags7 & 0x0c) === 0x08;
    let mapperId = ((flags7 & 0xf0) | (flags6 >> 4)) & 0xff;
    if (isNes20) {
      mapperId |= (bytes[8] & 0x0f) << 8;
    }
    const hasBattery = (flags6 & 0x02) !== 0;
    const fourScreen = (flags6 & 0x08) !== 0;
    const vertical = (flags6 & 0x01) !== 0;
    return {
      platform: 'nes',
      platformLabel: SERVER_PLATFORM_LABELS.nes,
      mapperId,
      prgSizeKb: prgBanks * 16,
      chrSizeKb: chrBanks * 8,
      mirroring: fourScreen ? '4 экрана' : vertical ? 'Вертикальное' : 'Горизонтальное',
      hasBattery,
      crc32,
    };
  }

  const platform = detectServerPlatform(fileName, isInes ? 'nes' : 'other');
  const kb = Math.max(1, Math.round(bytes.length / 1024));
  let headerTitle: string | undefined;
  let region: string | undefined;
  let serialCode: string | undefined;
  let releaseYearHint: string | undefined;
  let mapperName: string | undefined;
  let mirroring = SERVER_PLATFORM_LABELS[platform];

  if (platform === 'md') {
    const looksSmd =
      /\.smd$/i.test(fileName) &&
      bytes.length > 512 &&
      bytes.length % 16384 === 512 &&
      bytes[8] === 0xaa &&
      bytes[9] === 0xbb;
    const sysTag = !looksSmd ? readAsciiServer(bytes, 0x100, 16) : '';
    if (sysTag.toUpperCase().includes('SEGA')) {
      const copyrightStr = readAsciiServer(bytes, 0x110, 16);
      const ym = copyrightStr.match(/\b(198\d|199\d|200\d|201\d|202\d)\b/);
      if (ym) releaseYearHint = ym[1];
      const dom = readAsciiServer(bytes, 0x120, 48);
      const ovs = readAsciiServer(bytes, 0x150, 48);
      const picked = (ovs.length >= 2 ? ovs : dom).trim();
      if (picked.length >= 2 && /[a-zA-Z0-9]/.test(picked)) headerTitle = picked;
      const rawSerial = readAsciiServer(bytes, 0x180, 14);
      if (rawSerial.length >= 4) serialCode = rawSerial;
      const reg = readAsciiServer(bytes, 0x1f0, 16).toUpperCase();
      const regs: string[] = [];
      if (reg.includes('J')) regs.push('Япония');
      if (reg.includes('U')) regs.push('США');
      if (reg.includes('E')) regs.push('Европа');
      if (regs.length > 0) {
        region = regs.join(' / ');
        mirroring = regs.join('/');
      }
      mapperName = 'Sega 16-Бит (M68K)';
    } else if (looksSmd) {
      mapperName = 'Sega Mega Drive (SMD)';
    }
  } else if (platform === 'snes') {
    const hasCopier = bytes.length % 1024 === 512;
    const shift = hasCopier ? 512 : 0;
    const loOff = 0x7fc0 + shift;
    const hiOff = 0xffc0 + shift;
    const off = hasSnesChecksumServer(bytes, hiOff)
      ? hiOff
      : hasSnesChecksumServer(bytes, loOff)
        ? loOff
        : bytes.length >= hiOff + 32
          ? loOff
          : -1;
    if (off >= 0 && bytes.length >= off + 32) {
      const rawTitle = readAsciiServer(bytes, off, 21);
      if (rawTitle.length >= 3 && /[a-zA-Z0-9]/.test(rawTitle)) headerTitle = rawTitle;
      const mapMode = bytes[off + 0x15] ?? 0;
      const mapping = (mapMode & 0x05) === 0x05 ? 'ExHiROM' : (mapMode & 0x01) !== 0 ? 'HiROM' : 'LoROM';
      const country = bytes[off + 0x19] ?? 0xff;
      const snesRegions: Record<number, string> = {
        0: 'Япония (NTSC-J)',
        1: 'США (NTSC)',
        2: 'Европа (PAL)',
      };
      if (snesRegions[country]) {
        region = snesRegions[country];
        mirroring = country <= 1 ? 'NTSC' : 'PAL';
      }
      mapperName = `SNES ${mapping}${hasCopier ? ' (+512B)' : ''}`;
    }
  }

  return {
    platform,
    platformLabel: SERVER_PLATFORM_LABELS[platform],
    mapperId: -1,
    prgSizeKb: kb,
    chrSizeKb: 0,
    mirroring,
    hasBattery: true,
    crc32,
    headerTitle,
    region,
    serialCode,
    releaseYearHint,
    mapperName,
  };
}

const SUPPORTED_ROM_EXTS = [
  '.nes',
  '.unf',
  '.fds',
  '.fc',
  '.md',
  '.bin',
  '.gen',
  '.smd',
  '.sms',
  '.gg',
  '.sfc',
  '.smc',
  '.fig',
  '.swc',
  '.gb',
  '.gbc',
  '.gba',
];

async function safeFetchPublic(
  rawUrl: string,
  timeoutMs: number,
  userAgent: string,
  extraHeaders: Record<string, string> = {}
): Promise<{ res: Response; finalUrl: URL }> {
  let current = isSafePublicUrl(rawUrl);
  if (!current) {
    throw new Error('Некорректный или небезопасный URL для загрузки.');
  }

  for (let hop = 0; hop < 5; hop++) {
    const isEmuLand = /(?:^|\.)emu-land\.net$/i.test(current.hostname);
    const mergedHeaders: Record<string, string> = {
      'User-Agent': userAgent,
      ...(isEmuLand ? getEmuLandFetchHeaders() : {}),
      ...extraHeaders,
    };

    const res = await fetch(current.toString(), {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: mergedHeaders,
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        throw new Error(`Источник вернул пустой редирект (HTTP ${res.status}).`);
      }
      const nextUrl = new URL(location, current).toString();
      const safeNext = isSafePublicUrl(nextUrl);
      if (!safeNext) {
        throw new Error('Редирект ведёт на недопустимый или локальный адрес.');
      }
      current = safeNext;
      continue;
    }

    return { res, finalUrl: current };
  }

  throw new Error('Слишком много перенаправлений при загрузке файла.');
}

function hasSupportedUnpackedRomExt(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return SUPPORTED_ROM_EXTS.some((ext) => lower.endsWith(ext));
}

function isBareEmuLandMflListUrl(rawUrl: string): boolean {
  return /emu-land\.net\/.*act=getmfl/i.test(rawUrl) && !/[?&]fid=\d+/i.test(rawUrl);
}

async function fetchRemoteRomBytes(rawUrl: string): Promise<{
  romBytes: Uint8Array;
  fileName: string;
}> {
  if (isBareEmuLandMflListUrl(rawUrl)) {
    throw new Error('Указана ссылка на страницу вариантов Emu-Land (act=getmfl) без файла.');
  }

  let targetUrl = rawUrl;
  if (/^https?:\/\/(?:www\.)?emu-land\.net\/.*act=get(?:mfl|file)/i.test(rawUrl)) {
    targetUrl = await resolveEmuLandDownloadUrl(rawUrl);
  }

  const { res, finalUrl } = await safeFetchPublic(
    targetUrl,
    25000,
    'RetroBox8Bit-RomFetcher/2.0'
  );
  if (!res.ok) {
    throw new Error(`Источник вернул ошибку HTTP ${res.status} при скачивании ROM.`);
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html') || contentType.includes('application/xhtml')) {
    throw new Error('Источник вернул HTML-страницу вместо образа картриджа.');
  }

  const maxBytes = 32 * 1024 * 1024;
  const contentLength = Number(res.headers.get('content-length') || 0);
  if (contentLength > maxBytes) {
    throw new Error('Файл превышает допустимый размер 32 МБ.');
  }

  const arrBuf = await res.arrayBuffer();
  if (arrBuf.byteLength > maxBytes) {
    throw new Error('Файл превышает допустимый размер 32 МБ.');
  }

  const rawBytes = new Uint8Array(arrBuf);
  const urlName = decodeURIComponent(finalUrl.pathname.split('/').pop() || 'game.nes');

  if (urlName.toLowerCase().endsWith('.7z') || is7zBytes(rawBytes)) {
    const unpacked = await extractRomFrom7zBuffer(rawBytes, urlName);
    if (isHtmlPayloadBytes(unpacked.romBytes) || !hasSupportedUnpackedRomExt(unpacked.fileName)) {
      throw new Error(`Файл «${unpacked.fileName}» внутри .7z не является корректным ROM.`);
    }
    return {
      romBytes: unpacked.romBytes,
      fileName: unpacked.fileName,
    };
  }

  const isZip =
    urlName.toLowerCase().endsWith('.zip') ||
    (rawBytes.length >= 4 && rawBytes[0] === 0x50 && rawBytes[1] === 0x4b);

  if (isZip) {
    let entries: Record<string, Uint8Array>;
    try {
      entries = unzipSync(rawBytes);
    } catch {
      throw new Error('Не удалось распаковать удалённый ZIP-архив.');
    }
    const romEntryName = pickBestRomEntryKey(Object.keys(entries));
    if (!romEntryName) {
      throw new Error(
        'В скачанном ZIP-архиве не найден поддерживаемый ROM (.nes, .unf, .fds, .md, .bin, .sfc, .smc, .gb, .gbc, .gba, .sms).'
      );
    }
    const romBytes = entries[romEntryName];
    const unpackedName = romEntryName.split('/').pop() || urlName.replace(/\.zip$/i, '.nes');
    if (isHtmlPayloadBytes(romBytes) || !hasSupportedUnpackedRomExt(unpackedName)) {
      throw new Error(`Файл «${unpackedName}» внутри ZIP-архива повреждён.`);
    }
    return {
      romBytes,
      fileName: unpackedName,
    };
  }

  if (isHtmlPayloadBytes(rawBytes) || !hasSupportedUnpackedRomExt(urlName)) {
    throw new Error(`Полученный файл «${urlName}» не является корректным образом ROM.`);
  }

  return {
    romBytes: rawBytes,
    fileName: urlName,
  };
}

async function startServer() {
  await Promise.all([initLocalLibrary(), initNetworkShares()]);
  const app = express();
  app.use(express.json({ limit: '6mb' }));
  app.use('/api', (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }
    const origin = req.headers.origin;
    if (origin) {
      try {
        if (new URL(origin).host !== req.headers.host) {
          res.status(403).json({ error: 'Запрос с другого origin заблокирован.' });
          return;
        }
      } catch {
        res.status(403).json({ error: 'Некорректный заголовок Origin.' });
        return;
      }
    }
    next();
  });

  // 0. Unified 1-Step Search & Paginated Emu-Land Catalog (with canonical deduplication & sorting)
  app.get('/api/internet/search', async (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const platform = String(req.query.platform || 'all').trim().toLowerCase();
      const rusOnly = String(req.query.rus || '0') === '1';
      const section = String(req.query.section || 'top').trim().toLowerCase();
      const page = Math.max(1, Number(req.query.page || 1));
      const dedupe = String(req.query.dedupe || '1') !== '0';
      const sortMode = (String(req.query.sort || 'default').trim() || 'default') as CatalogSortMode;

      const buildSearchVariant = (
        e: InternetGameEntry & { cacheKey: string; isCached: boolean }
      ): CatalogVariantRef => {
        const tags = analyzeReleaseTags(`${e.title} ${e.archiveSearchHint || ''}`, e.genre);
        const isRus = tags.isRussian || /рус|rus|эму-россия/i.test(`${e.description} ${e.developer}`);
        return {
          id: e.networkGameId || e.emulandPath || e.romUrl || e.archiveIdentifier || e.id,
          label: e.title,
          sizeLabel: e.sizeLabel || 'ROM',
          group:
            e.source === 'emuland'
              ? 'Emu-Land'
              : e.source === 'archive'
                ? 'Archive.org'
                : e.sourceLabel || 'Прямой ROM',
          isRussian: isRus,
          isCached: e.isCached,
          sourceType: e.source === 'emuland' ? 'emuland' : e.source === 'archive' ? 'archive' : 'dat',
          romUrl: e.romUrl,
          emulandPath: e.emulandPath,
          archiveIdentifier: e.archiveIdentifier,
        };
      };

      const mergeInternetRich = <
        T extends InternetGameEntry & { cacheKey: string; isCached: boolean },
      >(
        primary: T,
        cand: T
      ): T => {
        const mergedShots = [...new Set([...(primary.screenshots || []), ...(cand.screenshots || [])])].slice(0, 6);
        const primaryWeakDesc = !primary.description || primary.description.length < 70 || /Эму-Россия\.|Archive\.org/i.test(primary.description);
        const candBetterDesc = cand.description && cand.description.length > (primary.description?.length || 0);
        return {
          ...primary,
          coverUrl: primary.coverUrl || cand.coverUrl || mergedShots[0] || null,
          screenshots: mergedShots,
          description: primaryWeakDesc && candBetterDesc ? cand.description : primary.description,
          developer: primary.developer === 'Классика' && cand.developer ? cand.developer : primary.developer,
          year: primary.year === 'Классика' && cand.year ? cand.year : primary.year,
          emulandPath: primary.emulandPath || cand.emulandPath,
          romUrl: primary.romUrl || cand.romUrl,
          archiveIdentifier: primary.archiveIdentifier || cand.archiveIdentifier,
          networkGameId: primary.networkGameId || cand.networkGameId,
          isCached: primary.isCached || cand.isCached,
        };
      };

      const scoreInternetEntry = (
        e: InternetGameEntry & { cacheKey: string; isCached: boolean }
      ) =>
        scoreCatalogCandidate({
          title: e.title,
          fileName: e.archiveSearchHint || e.title,
          genre: e.genre,
          description: e.description,
          hasCover: Boolean(e.coverUrl),
          hasDirectRom: Boolean(e.romUrl || e.emulandPath || e.networkGameId),
          isCached: e.isCached,
          sourcePriority:
            e.source === 'emuland'
              ? 100
              : e.source === 'dat' && e.networkGameId
                ? 90
                : 30,
          preferRussian: rusOnly || true,
        });

      const sectionMatches = (title: string, sec: string) => {
        if (!sec || sec === 'all' || sec === 'top' || sec === 'best') return true;
        const normalized = title.replace(/^[\s"'«»()[\]-]+/, '').replace(/^(?:the|a|an)\s+/i, '').trim();
        const raw = title.trim();
        if (sec === '0-9') return /^[0-9]/.test(raw) || /^[0-9]/.test(normalized);
        if (sec === 'ru') return /^[а-яё]/i.test(raw) || /^[а-яё]/i.test(normalized);
        if (/^[a-z]$/.test(sec)) return (normalized[0] || raw[0] || '').toLowerCase() === sec || raw[0]?.toLowerCase() === sec;
        return true;
      };

      const targetPlatforms = platform === 'all' ? EMULAND_PLATFORMS : [platform];
      const states = await Promise.all(targetPlatforms.map((p) => ensureEmuLandIndex(p)));
      if (!states.every((st) => st.ready)) {
        res.json({
          indexing: true,
          indexStatus: getEmuLandIndexStatus(targetPlatforms),
          total: 0,
          rawTotal: 0,
          page: 1,
          totalPages: 1,
          serverPaged: true,
          entries: [],
        });
        return;
      }

      const combined = states.flatMap((st) => st.entries);
      const searchQuery = q ? normalizeEmuLandSearchQuery(q) || q : '';
      const filtered = filterEmuLandIndexEntries(combined, { q: searchQuery, section });
      const pageSize = 48;
      const total = filtered.length;
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const safePage = Math.min(page, totalPages);
      const pageEntries = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

      const proxiedAll = withProxiedCovers(pageEntries);
      const deduped = deduplicateCatalogItems(proxiedAll, {
        enabled: dedupe,
        preferRussian: rusOnly || true,
        getScore: scoreInternetEntry,
        toVariant: buildSearchVariant,
        mergeRichFields: mergeInternetRich,
      });

      const finalEntries =
        sortMode !== 'default'
          ? sortCatalogEntries(deduped.items, sortMode, { hasQuery: Boolean(q) })
          : deduped.items;

      res.json({
        total,
        rawTotal: total,
        page: safePage,
        totalPages,
        serverPaged: true,
        entries: finalEntries,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Ошибка поиска игр';
      res.status(502).json({ error: message });
    }
  });

  // 0a-0. Emu-Land full catalog index progress (per platform)
  app.get('/api/internet/emuland-index/status', (req, res) => {
    const platform = String(req.query.platform || 'all').trim().toLowerCase();
    const platforms = platform === 'all' ? EMULAND_PLATFORMS : [platform];
    res.json({ status: getEmuLandIndexStatus(platforms) });
  });

  // 0a. Full Emu-Land game details, screenshots, and downloadable ROM file list
  const emuLandDetailCache = createTtlCache<
    string,
    Awaited<ReturnType<typeof fetchEmuLandGameDetails>>
  >({ ttlMs: 30 * 60 * 1000, maxEntries: 400 });

  app.get('/api/internet/emuland-detail', async (req, res) => {
    try {
      const pathParam = String(req.query.path || '').trim();
      const preferRus = String(req.query.rus || '0') === '1';
      if (!pathParam) {
        res.status(400).json({ error: 'Не указан путь игры на Emu-Land.' });
        return;
      }
      const cacheKey = `${preferRus ? 'rus' : 'std'}:${pathParam}`;
      let detail = emuLandDetailCache.get(cacheKey);
      if (!detail) {
        detail = await fetchEmuLandGameDetails(pathParam, preferRus);
        emuLandDetailCache.set(cacheKey, detail);
      }
      res.json({
        ...detail,
        coverUrl: toProxiedImageUrl(detail.coverUrl),
        screenshots: detail.screenshots.map((s) => toProxiedImageUrl(s) || s),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не удалось загрузить страницу игры Emu-Land';
      res.status(502).json({ error: msg });
    }
  });

  // 0b. One-click auto-resolve & download ROM by game title + platform (with server disk cache)
  app.get('/api/internet/quick-launch', async (req, res) => {
    try {
      const rawTitle = String(req.query.title || '').trim();
      const platform = String(req.query.platform || 'all').trim().toLowerCase();
      if (!rawTitle) {
        res.status(400).json({ error: 'Не указано название игры.' });
        return;
      }

      const cleanTitle = rawTitle
        .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
        .replace(/[^\wа-яА-ЯёЁ\s-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      const diskCacheKey = buildRomCacheKey(`ql:${platform}:${cleanTitle}`);
      const cached = await getCachedOnlineRom(diskCacheKey);
      if (cached) {
        res.json({
          fileName: cached.meta.fileName,
          base64: Buffer.from(cached.romBytes).toString('base64'),
          sizeLabel: `${cached.meta.sizeKb} КБ`,
          fromCache: true,
          cacheKey: diskCacheKey,
          platform: cached.meta.platform,
          platformLabel: cached.meta.platformLabel,
          mapperId: cached.meta.mapperId,
          prgSizeKb: cached.meta.prgSizeKb,
          chrSizeKb: cached.meta.chrSizeKb,
          mirroring: cached.meta.mirroring,
          hasBattery: cached.meta.hasBattery,
          crc32: cached.meta.crc32,
        });
        return;
      }

      const shareHits = queryNetworkGames({
        q: cleanTitle,
        platform,
        pageSize: 10,
        dedupe: false,
      }).items;
      const wantedKey = getCanonicalGameKey(platform !== 'all' ? platform : 'nes', cleanTitle);
      const bestHit =
        shareHits.find((g) => getCanonicalGameKey(g.platform, g.title) === wantedKey) ||
        shareHits.find((g) => g.title.toLowerCase() === cleanTitle.toLowerCase()) ||
        shareHits[0];
      if (!bestHit) {
        res.status(404).json({
          error: `Игра «${rawTitle}» не найдена на подключённых дисках. Подключите USB-диск роутера или папку с играми в «Каталог → Мои игры → Источники».`,
        });
        return;
      }

      const loaded = await readNetworkGameRom(bestHit.id);
      const info = inspectRomBytes(loaded.romBytes, loaded.fileName);
      await putCachedOnlineRom(diskCacheKey, loaded.romBytes, {
        fileName: loaded.fileName,
        title: cleanTitle,
        ...info,
      }).catch(() => {});

      res.json({
        fileName: loaded.fileName,
        base64: Buffer.from(loaded.romBytes).toString('base64'),
        sizeLabel: `${Math.max(1, Math.round(loaded.romBytes.length / 1024))} КБ`,
        fromCache: false,
        cacheKey: diskCacheKey,
        ...info,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Ошибка быстрого запуска ROM';
      res.status(404).json({ error: message });
    }
  });

  // 0c. Enrich game description + cached screenshots on demand
  app.get('/api/internet/enrich-meta', async (req, res) => {
    try {
      const title = String(req.query.title || '').trim();
      const platformRaw = String(req.query.platform || 'nes').trim().toLowerCase() as ServerPlatformId;
      const fileName = String(req.query.fileName || `${title}.nes`).trim();
      const headerTitle = String(req.query.headerTitle || '').trim() || undefined;
      const crc32 = String(req.query.crc32 || '').trim() || undefined;
      const mapperName = String(req.query.mapperName || '').trim() || undefined;
      const sizeKbRaw = Number(req.query.sizeKb || 0);
      if (!title && !headerTitle) {
        res.status(400).json({ error: 'Не указано название игры.' });
        return;
      }
      const enriched = await enrichGameMetadataByTitle({
        platform: SERVER_PLATFORM_LABELS[platformRaw] ? platformRaw : 'nes',
        fileName,
        searchTitle: title || headerTitle || fileName,
        headerTitle,
        crc32,
        mapperName,
        sizeKb: sizeKbRaw > 0 ? sizeKbRaw : undefined,
      });
      res.json(enriched);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Ошибка подбора описания';
      res.status(502).json({ error: message });
    }
  });

  // 1. Emu-Russia secondary endpoint (kept for direct parser compatibility)
  app.get('/api/internet/emurussia', async (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const consoleId = String(req.query.console || 'nes').trim();
      const letter = String(req.query.letter || 'a').trim();
      const entries = await searchEmuRussiaCatalog({ q, consoleId, letter });
      res.json({
        total: entries.length,
        entries: withProxiedCovers(entries),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Ошибка загрузки базы Эму-Россия';
      res.status(502).json({ error: message });
    }
  });

  // 3. Live Internet Archive (Archive.org) Multi-System & Russian Translation Search
  app.get('/api/internet/archive', async (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const platform = String(req.query.platform || 'all').trim();
      const rusOnly = String(req.query.rus ?? '1') === '1';
      const entries = await searchArchiveOrgUniversal({ q, platform, rusOnly });
      res.json({
        total: entries.length,
        entries: withProxiedCovers(entries),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Ошибка поиска Archive.org';
      res.status(502).json({ error: message });
    }
  });

  // 4. Resolve exact ROM/.zip download link for an Archive.org item
  app.get('/api/internet/archive-resolve/:identifier', async (req, res) => {
    try {
      const resolved = await resolveArchiveRomFile(req.params.identifier);
      res.json({
        ...resolved,
        coverUrl: toProxiedImageUrl(resolved.coverUrl),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Не удалось найти ROM-файл';
      res.status(404).json({ error: message });
    }
  });

  // 5. Universal URL Parser (HTML/OpenGraph, Emu-Russia, XML Gamelist, DAT, JSON)
  app.post('/api/parser/url', async (req, res) => {
    try {
      const url = String(req.body?.url || '').trim();
      if (!url) {
        res.status(400).json({ error: 'Передайте URL для парсинга.' });
        return;
      }
      const result = await parseUrlSmart(url);
      res.json({
        kind: result.kind,
        total: result.entries.length,
        entries: withProxiedCovers(result.entries),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Не удалось разобрать URL';
      res.status(400).json({ error: message });
    }
  });

  // 6. Direct DAT / XML / Text Database Parser
  app.post('/api/parser/dat', (req, res) => {
    try {
      const content = String(req.body?.content || '');
      if (!content.trim()) {
        res.status(400).json({ error: 'Файл базы данных пуст.' });
        return;
      }
      const entries = parseDatCatalog(content);
      res.json({
        total: entries.length,
        entries,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Ошибка парсинга DAT/XML';
      res.status(400).json({ error: message });
    }
  });

  // 7. Universal CORS-free ROM Fetcher & Inspector with local disk caching (supports Emu-Land, Archive.org, Direct URLs)
  app.get('/api/proxy/rom', async (req, res) => {
    try {
      const rawUrl = String(req.query.url || '').trim();
      const archiveId = String(req.query.archiveId || '').trim();
      const emulandPath = String(req.query.emulandPath || '').trim();
      const preferRus = String(req.query.rus || '0') === '1';
      const downloadFlag = String(req.query.download || '') === '1';
      const titleParam = String(req.query.title || '').trim();

      const effectiveRawUrl =
        rawUrl && !isBareEmuLandMflListUrl(rawUrl) ? rawUrl : '';

      const cacheIdentity = effectiveRawUrl
        ? `url:${effectiveRawUrl}`
        : emulandPath
          ? `el:${emulandPath}:${preferRus ? 'ru' : 'std'}`
          : `arc:${archiveId}`;
      const cacheKey = buildRomCacheKey(cacheIdentity);

      let romBytes: Uint8Array | null = null;
      let fileName = '';
      let info: ReturnType<typeof inspectRomBytes> | null = null;
      let fromCache = false;
      let enrichedMeta: {
        description?: string;
        coverUrl?: string | null;
        screenshots?: string[];
        developer?: string;
        year?: string;
      } | null = null;

      if (!downloadFlag && (effectiveRawUrl || archiveId || emulandPath)) {
        const cached = await getCachedOnlineRom(cacheKey);
        if (cached) {
          romBytes = cached.romBytes;
          fileName = cached.meta.fileName;
          fromCache = true;
          info = {
            platform: cached.meta.platform,
            platformLabel: cached.meta.platformLabel,
            mapperId: cached.meta.mapperId,
            prgSizeKb: cached.meta.prgSizeKb,
            chrSizeKb: cached.meta.chrSizeKb,
            mirroring: cached.meta.mirroring,
            hasBattery: cached.meta.hasBattery,
            crc32: cached.meta.crc32,
          };
          if (cached.meta.description || cached.meta.coverUrl || cached.meta.screenshots?.length) {
            enrichedMeta = {
              description: cached.meta.description,
              coverUrl: cached.meta.coverUrl,
              screenshots: cached.meta.screenshots,
            };
          }
        }
      }

      if (!romBytes) {
        const candidateUrls: string[] = [];
        if (effectiveRawUrl) {
          candidateUrls.push(effectiveRawUrl);
        }

        if (emulandPath) {
          const detail = await fetchEmuLandGameDetails(emulandPath, preferRus);
          enrichedMeta = {
            description: detail.description,
            coverUrl: toProxiedImageUrl(detail.coverUrl),
            screenshots: detail.screenshots.map((s) => toProxiedImageUrl(s) || s),
            developer: detail.developer,
            year: detail.year,
          };
          if (!effectiveRawUrl) {
            for (const v of detail.variants.slice(0, 3)) {
              if (v.mflUrl && !candidateUrls.includes(v.mflUrl)) {
                candidateUrls.push(v.mflUrl);
              }
            }
          }

          let fetchedFromPrimary = false;
          let lastErr: unknown = null;
          for (const cand of candidateUrls) {
            try {
              const fetched = await fetchRemoteRomBytes(cand);
              romBytes = fetched.romBytes;
              fileName = fetched.fileName;
              fetchedFromPrimary = true;
              break;
            } catch (e) {
              lastErr = e;
            }
          }

          // Fallback to Indexed Packs / Archive.org if Emu-Land page has no files or download failed
          if (!fetchedFromPrimary && detail.title && !effectiveRawUrl) {
            const cleanFallbackTitle = detail.title
              .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
              .replace(/\s+/g, ' ')
              .trim();
            const directHits = await searchIndexedDirectRoms({
              q: cleanFallbackTitle,
              platform: detail.platform,
              rusOnly: preferRus,
            }).catch(() => [] as InternetGameEntry[]);
            for (const c of directHits.slice(0, 3)) {
              if (!c.romUrl) continue;
              try {
                const fetched = await fetchRemoteRomBytes(c.romUrl);
                romBytes = fetched.romBytes;
                fileName = fetched.fileName;
                fetchedFromPrimary = true;
                break;
              } catch (e) {
                lastErr = e;
              }
            }

            if (!fetchedFromPrimary) {
              const arcHits = await searchArchiveOrgUniversal({
                q: cleanFallbackTitle,
                platform: detail.platform,
                rusOnly: false,
              }).catch(() => [] as InternetGameEntry[]);
              for (const hit of arcHits.slice(0, 4)) {
                if (!hit.archiveIdentifier) continue;
                try {
                  const resolved = await resolveArchiveRomFile(hit.archiveIdentifier);
                  const fetched = await fetchRemoteRomBytes(resolved.romUrl);
                  romBytes = fetched.romBytes;
                  fileName = fetched.fileName;
                  fetchedFromPrimary = true;
                  break;
                } catch (e) {
                  lastErr = e;
                }
              }
            }
          }

          if (!fetchedFromPrimary && lastErr) {
            throw lastErr;
          }
        }

        if (!romBytes) {
          let targetUrl = effectiveRawUrl;
          if (!targetUrl && archiveId) {
            const resolved = await resolveArchiveRomFile(archiveId);
            targetUrl = resolved.romUrl;
          }
          if (!targetUrl) {
            res.status(400).json({ error: 'Не удалось найти прямую ссылку на ROM-файл.' });
            return;
          }
          const fetched = await fetchRemoteRomBytes(targetUrl);
          romBytes = fetched.romBytes;
          fileName = fetched.fileName;
        }

        info = inspectRomBytes(romBytes, fileName);
        if (info.platform === 'other') {
          res.status(400).json({ error: `Файл «${fileName}» не распознан как картридж поддерживаемой приставки.` });
          return;
        }

        const baseline = resolveCatalogBaseline({
          platform: info.platform,
          fileName,
          title: titleParam || fileName,
          headerTitle: info.headerTitle,
          region: info.region,
          serialCode: info.serialCode,
          releaseYearHint: info.releaseYearHint,
          mapperName: info.mapperName,
          sizeLabel: `${Math.max(1, Math.round(romBytes.length / 1024))} КБ`,
          crc32: info.crc32,
        });

        await putCachedOnlineRom(cacheKey, romBytes, {
          fileName,
          title: titleParam || baseline.canonicalTitle || fileName,
          description:
            enrichedMeta?.description && !isWeakCatalogDescription(enrichedMeta.description)
              ? enrichedMeta.description
              : baseline.description,
          coverUrl: enrichedMeta?.coverUrl,
          screenshots: enrichedMeta?.screenshots,
          ...info,
        }).catch(() => {});
      }

      if (!info) {
        info = inspectRomBytes(romBytes, fileName);
      }

      if (downloadFlag) {
        const format = String(req.query.format || 'rom').toLowerCase();
        const extMatch = fileName.match(/\.(nes|unf|fds|md|bin|gen|smd|sms|gg|sfc|smc|gb|gbc|gba)$/i);
        const ext = extMatch ? `.${extMatch[1].toLowerCase()}` : '.nes';
        const safeBase = fileName
          .replace(/[^a-zA-Z0-9а-яА-ЯёЁ._-]/g, '_')
          .replace(/\.(nes|unf|fds|md|bin|gen|smd|sms|gg|sfc|smc|gb|gbc|gba)$/i, '');

        if (format === 'zip') {
          const title = titleParam || safeBase;
          const desc = String(req.query.desc || '');
          const readme = [
            `Игра: ${title}`,
            `Платформа: ${info.platformLabel}`,
            `Файл: ${fileName}`,
            `CRC32: ${info.crc32}`,
            info.mapperId >= 0 ? `Маппер: ${info.mapperId}` : `Система: ${info.platformLabel}`,
            `Размер: ${Math.max(1, Math.round(romBytes.length / 1024))} КБ`,
            '',
            desc ? `Описание:\n${desc}\n` : '',
            'Загружено через РетроБокс.',
          ].join('\n');

          const zipped = zipSync({
            [fileName]: romBytes,
            'ОПИСАНИЕ.txt': strToU8(readme),
          });
          res.setHeader('Content-Type', 'application/zip');
          res.setHeader(
            'Content-Disposition',
            `attachment; filename*=UTF-8''${encodeURIComponent(`${safeBase}.zip`)}`
          );
          res.send(Buffer.from(zipped));
          return;
        }

        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename*=UTF-8''${encodeURIComponent(`${safeBase}${ext}`)}`
        );
        res.send(Buffer.from(romBytes));
        return;
      }

      res.json({
        fileName,
        base64: Buffer.from(romBytes).toString('base64'),
        sizeLabel: `${Math.max(1, Math.round(romBytes.length / 1024))} КБ`,
        fromCache,
        cacheKey,
        ...(enrichedMeta ? { enrichedMeta } : {}),
        ...info,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Ошибка загрузки ROM';
      res.status(400).json({ error: message });
    }
  });

  // 8. Safe Image Proxy for external box art / screenshots
  app.get('/api/proxy/image', async (req, res) => {
    try {
      const rawUrl = String(req.query.url || '').trim();
      const { res: upstream } = await safeFetchPublic(
        rawUrl,
        7000,
        'RetroBox8Bit-CoverProxy/2.0'
      );
      if (!upstream.ok) {
        res.status(404).end();
        return;
      }
      const ct = (upstream.headers.get('content-type') || '').toLowerCase();
      if (!ct.startsWith('image/')) {
        res.status(415).end();
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.byteLength > 3 * 1024 * 1024) {
        res.status(413).end();
        return;
      }
      res.setHeader('Content-Type', ct);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buf);
    } catch {
      res.status(404).end();
    }
  });

  // 9. Local PC Folders Library API (handles 13,000+ ROM nested trees cleanly)
  app.get('/api/local-folders/list', (_req, res) => {
    res.json({
      folders: getRegisteredFolders(),
      status: getScanStatus(),
    });
  });

  app.get('/api/local-folders/status', (_req, res) => {
    res.json({
      folders: getRegisteredFolders(),
      status: getScanStatus(),
    });
  });

  app.post('/api/local-folders/pick', async (_req, res) => {
    const picked = await pickLocalFolderWin32();
    res.json(picked);
  });

  app.post('/api/local-folders/add', async (req, res) => {
    try {
      const folderPath = String(req.body?.path || '').trim();
      const defaultPlatform = String(req.body?.defaultPlatform || 'auto') as ServerPlatformId | 'auto';
      const folder = await addOrScanLocalFolder(folderPath, defaultPlatform);
      res.json({ folder, status: getScanStatus() });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не удалось добавить папку';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/local-folders/rescan', async (req, res) => {
    try {
      const folderId = String(req.body?.folderId || '').trim();
      const folder = await rescanLocalFolder(folderId);
      res.json({ folder, status: getScanStatus() });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не удалось пересканировать папку';
      res.status(400).json({ error: msg });
    }
  });

  app.delete('/api/local-folders/:folderId', async (req, res) => {
    try {
      await removeLocalFolder(req.params.folderId);
      res.json({ ok: true, folders: getRegisteredFolders() });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка удаления папки';
      res.status(400).json({ error: msg });
    }
  });

  const parseGameQueryPayload = (req: express.Request) => {
    const src = req.method === 'POST' ? req.body || {} : req.query;
    const rawIds = src.ids;
    const ids = Array.isArray(rawIds)
      ? rawIds.map(String).filter(Boolean)
      : typeof rawIds === 'string' && rawIds.trim()
        ? rawIds.split(',').map((s) => s.trim()).filter(Boolean)
        : undefined;
    const rawCanKeys = src.canonicalKeys;
    const canonicalKeys = Array.isArray(rawCanKeys)
      ? rawCanKeys.map(String).filter(Boolean)
      : typeof rawCanKeys === 'string' && rawCanKeys.trim()
        ? rawCanKeys.split(',').map((s) => s.trim()).filter(Boolean)
        : undefined;
    const recentMap =
      src.recentMap && typeof src.recentMap === 'object' && !Array.isArray(src.recentMap)
        ? (src.recentMap as Record<string, number>)
        : undefined;
    const dedupeVal = src.dedupe;
    const dedupe = dedupeVal !== false && dedupeVal !== '0' && dedupeVal !== 'false';
    const onlyWithArt = src.onlyWithArt === true || src.onlyWithArt === '1' || src.onlyWithArt === 'true';

    return {
      folderId: String(src.folderId || 'all'),
      shareId: String(src.shareId || 'all'),
      platform: String(src.platform || 'all'),
      subfolder: String(src.subfolder || 'all'),
      genre: String(src.genre || 'all'),
      ids,
      canonicalKeys,
      recentMap,
      q: String(src.q || ''),
      onlyWithArt,
      sort: (String(src.sort || 'default').trim() || 'default') as CatalogSortMode,
      dedupe,
      page: Number(src.page || 1),
      pageSize: Number(src.pageSize || 48),
    };
  };

  app.get('/api/local-folders/games', (req, res) => {
    res.json(queryLocalGames(parseGameQueryPayload(req)));
  });

  app.post('/api/local-folders/games', (req, res) => {
    res.json(queryLocalGames(parseGameQueryPayload(req)));
  });

  app.post('/api/local-folders/enrich', async (req, res) => {
    try {
      const gameId = String(req.body?.gameId || '').trim();
      const game = await enrichLocalGame(gameId);
      res.json({ game });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не удалось загрузить описание и скриншоты';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/local-folders/enrich-batch', async (req, res) => {
    try {
      const ids = Array.isArray(req.body?.gameIds) ? req.body.gameIds.map(String) : [];
      const updated = await enrichLocalGamesBatch(ids);
      res.json({ updatedCount: updated.length, items: updated });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка пакетного обновления метаданных';
      res.status(400).json({ error: msg });
    }
  });

  app.get('/api/local-folders/rom', async (req, res) => {
    try {
      const gameId = String(req.query.id || '').trim();
      if (!gameId) {
        res.status(400).json({ error: 'Не указан ID игры.' });
        return;
      }
      const loaded = await readLocalGameRom(gameId);
      const info = inspectRomBytes(loaded.romBytes, loaded.fileName);
      res.json({
        game: loaded.game,
        fileName: loaded.fileName,
        base64: Buffer.from(loaded.romBytes).toString('base64'),
        sizeLabel: `${Math.max(1, Math.round(loaded.romBytes.length / 1024))} КБ`,
        embeddedDescription: loaded.embeddedDescription,
        embeddedCoverDataUrl: loaded.embeddedCoverDataUrl,
        ...info,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка чтения локального ROM-файла';
      res.status(400).json({ error: msg });
    }
  });

  app.get('/api/local-folders/image', (req, res) => {
    const rawPath = String(req.query.path || '').trim();
    if (!rawPath) {
      res.status(404).end();
      return;
    }
    const resolved = path.resolve(rawPath);
    const ext = path.extname(resolved).toLowerCase();
    if (!IMAGE_EXTS.has(ext) || !isPathInRegisteredFolders(resolved)) {
      res.status(403).end();
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(resolved, (err) => {
      if (err && !res.headersSent) res.status(404).end();
    });
  });

  // 10. Disk Cache Endpoints (Thumbnails & Online ROM Cache Stats/Clear)
  app.get('/api/cache/thumb/:fileName', (req, res) => {
    const safePath = getSafeThumbPath(req.params.fileName);
    if (!safePath) {
      res.status(404).end();
      return;
    }
    const ext = path.extname(safePath).toLowerCase();
    const ct = ext === '.jpg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
    res.setHeader('Content-Type', ct);
    res.setHeader('Cache-Control', 'public, max-age=604800');
    getThumbStream(safePath).pipe(res);
  });

  app.get('/api/cache/stats', async (_req, res) => {
    const stats = await getCacheStats();
    res.json(stats);
  });

  app.get('/api/cache/list', async (_req, res) => {
    const items = await listCachedOnlineRoms();
    res.json({
      items: items.map((item) => {
        const baseline = resolveCatalogBaseline({
          platform: item.platform,
          fileName: item.fileName,
          title: item.title,
          sizeLabel: `${item.sizeKb} КБ`,
          crc32: item.crc32,
        });
        return {
          cacheKey: item.cacheKey,
          fileName: item.fileName,
          title: item.title,
          platform: item.platform,
          platformLabel: item.platformLabel,
          mapperId: item.mapperId,
          prgSizeKb: item.prgSizeKb,
          chrSizeKb: item.chrSizeKb,
          mirroring: item.mirroring,
          hasBattery: item.hasBattery,
          crc32: item.crc32,
          sizeKb: item.sizeKb,
          genre: baseline.genre,
          year: baseline.year,
          developer: baseline.developer,
          players: baseline.players,
          description:
            item.description && !isWeakCatalogDescription(item.description)
              ? item.description
              : baseline.description,
          coverUrl: item.coverUrl ? toProxiedImageUrl(item.coverUrl) : null,
          screenshots: (item.screenshots || []).map((s) => toProxiedImageUrl(s) || s).filter(Boolean),
          cachedAt: item.cachedAt,
        };
      }),
    });
  });

  app.get('/api/cache/rom/:cacheKey', async (req, res) => {
    try {
      const cleanKey = String(req.params.cacheKey || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const cached = cleanKey ? await getCachedOnlineRom(cleanKey) : null;
      if (!cached) {
        res.status(404).json({ error: 'Игра не найдена в кэше сервера.' });
        return;
      }
      res.json({
        meta: cached.meta,
        fileName: cached.meta.fileName,
        base64: Buffer.from(cached.romBytes).toString('base64'),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка чтения кэша ROM';
      res.status(500).json({ error: msg });
    }
  });

  app.delete('/api/cache/rom/:cacheKey', async (req, res) => {
    try {
      const cleanKey = String(req.params.cacheKey || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const deleted = cleanKey ? await deleteCachedOnlineRom(cleanKey) : false;
      const stats = await getCacheStats();
      res.json({ ok: true, deleted, stats });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка удаления из кэша';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/cache/clear', async (_req, res) => {
    await clearOnlineDiskCache();
    const stats = await getCacheStats();
    res.json({ ok: true, stats });
  });

  // 10A. Full Offline Pack Exporter (ROMs + local covers/screenshots + Russian descriptions + gamelist.xml + retrobox-catalog.json)
  app.get('/api/export/pack/status', (_req, res) => {
    res.json(getPackExportStatus());
  });

  app.post('/api/export/pack/start', (req, res) => {
    try {
      const body = (req.body || {}) as {
        outputDir?: string;
        platforms?: string[];
        mode?: PackExportMode;
        maxPagesPerSection?: number;
        maxGamesPerPlatform?: number;
        downloadRoms?: boolean;
        downloadImages?: boolean;
        maxScreenshots?: number;
        preferRussian?: boolean;
        concurrency?: number;
      };
      const allowedPlatforms = new Set<ServerPlatformId>(['nes', 'md', 'snes', 'gb', 'gbc', 'gba', 'sms']);
      const platforms = (Array.isArray(body.platforms) ? body.platforms : ['nes', 'md', 'snes'])
        .map((p) => String(p).toLowerCase() as ServerPlatformId)
        .filter((p) => allowedPlatforms.has(p));
      if (platforms.length === 0) {
        res.status(400).json({ error: 'Выберите хотя бы одну платформу.' });
        return;
      }
      const mode: PackExportMode = body.mode === 'full' ? 'full' : 'top_best';
      const defaultDir = path.join(process.cwd(), 'retrobox-pack');
      const outputDir =
        typeof body.outputDir === 'string' && body.outputDir.trim()
          ? body.outputDir.trim()
          : defaultDir;
      if (isForbiddenLocalFolderPath(outputDir)) {
        res.status(400).json({
          error: 'Нельзя экспортировать пак в корневую или системную папку — укажите отдельную папку.',
        });
        return;
      }

      const result = startPackExport({
        outputDir,
        platforms,
        mode,
        maxPagesPerSection: Math.max(0, Math.min(200, Number(body.maxPagesPerSection ?? (mode === 'full' ? 0 : 2)))),
        maxGamesPerPlatform: Math.max(0, Math.min(5000, Number(body.maxGamesPerPlatform ?? 0))),
        downloadRoms: body.downloadRoms !== false,
        downloadImages: body.downloadImages !== false,
        maxScreenshots: Math.max(1, Math.min(4, Number(body.maxScreenshots ?? 2))),
        preferRussian: body.preferRussian !== false,
        concurrency: Math.max(1, Math.min(3, Number(body.concurrency ?? 2))),
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не удалось запустить выгрузку пака';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/export/pack/stop', (_req, res) => {
    const stopped = stopPackExport();
    res.json({ ok: true, stopped, status: getPackExportStatus() });
  });

  // 10B. Network Shares / Router USB Disk (Keenetic KN-1810 WebDAV, HTTP Autoindex, KeenDNS)
  app.get('/api/network-shares/list', (_req, res) => {
    res.json({
      shares: getRegisteredNetworkShares(),
      status: getNetworkScanStatus(),
    });
  });

  app.post('/api/network-shares/discover', async (req, res) => {
    try {
      const subnet = typeof req.body?.subnet === 'string' ? req.body.subnet.trim() : undefined;
      const result = await discoverNetworkShares({ subnet });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка автопоиска сетевых ресурсов';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/network-shares/test', async (req, res) => {
    try {
      const result = await testNetworkShareConnection({
        url: String(req.body?.url || ''),
        username: req.body?.username ? String(req.body.username) : undefined,
        password: req.body?.password ? String(req.body.password) : undefined,
      });
      res.json(result);
    } catch (err) {
      const e = err as Error & { lanUnreachable?: boolean };
      res.status(400).json({
        error: e.message || 'Ошибка подключения к сетевому диску',
        lanUnreachable: Boolean(e.lanUnreachable),
      });
    }
  });

  app.post('/api/network-shares/add', async (req, res) => {
    try {
      const share = await addOrScanNetworkShare({
        url: String(req.body?.url || ''),
        label: req.body?.label ? String(req.body.label) : undefined,
        username: req.body?.username ? String(req.body.username) : undefined,
        password: req.body?.password ? String(req.body.password) : undefined,
        defaultPlatform: String(req.body?.defaultPlatform || 'auto') as ServerPlatformId | 'auto',
      });
      res.json({ share, status: getNetworkScanStatus() });
    } catch (err) {
      const e = err as Error & { lanUnreachable?: boolean };
      res.status(400).json({
        error: e.message || 'Не удалось подключить сетевой диск',
        lanUnreachable: Boolean(e.lanUnreachable),
      });
    }
  });

  app.post('/api/network-shares/rescan', async (req, res) => {
    try {
      const shareId = String(req.body?.shareId || '').trim();
      const share = await rescanNetworkShare(shareId, {
        username: req.body?.username ? String(req.body.username) : undefined,
        password: req.body?.password ? String(req.body.password) : undefined,
      });
      res.json({ share, status: getNetworkScanStatus() });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не удалось пересканировать сетевой диск';
      res.status(400).json({ error: msg });
    }
  });

  app.delete('/api/network-shares/:shareId', async (req, res) => {
    try {
      await removeNetworkShare(req.params.shareId);
      res.json({ ok: true, shares: getRegisteredNetworkShares() });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка удаления сетевого диска';
      res.status(400).json({ error: msg });
    }
  });

  app.get('/api/network-shares/games', (req, res) => {
    res.json(queryNetworkGames(parseGameQueryPayload(req)));
  });

  app.post('/api/network-shares/games', (req, res) => {
    res.json(queryNetworkGames(parseGameQueryPayload(req)));
  });

  // 10C. Unified Library Query (merges Local Folders + Network Shares with cross-source deduplication)
  app.post('/api/library/unified', (req, res) => {
    const payload = parseGameQueryPayload(req);
    const platformFilter = payload.platform.toLowerCase();
    const genreFilter = payload.genre.toLowerCase();
    const qLower = payload.q.trim().toLowerCase();
    const idSet = payload.ids && payload.ids.length > 0 ? new Set(payload.ids) : null;
    const canonicalKeySet =
      payload.canonicalKeys && payload.canonicalKeys.length > 0
        ? new Set(payload.canonicalKeys.map((k) => k.replace(/^can:/, '')))
        : null;
    const recentMap = payload.recentMap || {};
    const pageSize = Math.max(12, Math.min(120, payload.pageSize || 48));
    const page = Math.max(1, payload.page || 1);

    const folderMap = getLocalFoldersById();
    const shareMap = getNetworkSharesById();

    type UnifiedServerItem = {
      id: string;
      sourceOrigin: 'local' | 'network';
      sourceId: string;
      sourceLabel: string;
      relativePath: string;
      subfolder: string;
      fileName: string;
      title: string;
      platform: ServerPlatformId;
      platformLabel: string;
      sizeKb: number;
      ext: string;
      coverUrl: string | null;
      screenshots: string[];
      description: string;
      developer: string;
      year: string;
      genre: string;
      players: string;
      crc32?: string;
      metaStatus: 'basic' | 'enriched';
      filePath?: string;
      fileUrl?: string;
    };

    const allCombined: UnifiedServerItem[] = [
      ...getAllLocalIndexedGames().map((g) => ({
        id: g.id,
        sourceOrigin: 'local' as const,
        sourceId: g.folderId,
        sourceLabel: folderMap.get(g.folderId)?.label || 'Папка',
        relativePath: g.relativePath,
        subfolder: g.subfolder,
        fileName: g.fileName,
        title: g.title,
        platform: g.platform,
        platformLabel: g.platformLabel,
        sizeKb: g.sizeKb,
        ext: g.ext,
        coverUrl: g.coverUrl,
        screenshots: g.screenshots,
        description: g.description,
        developer: g.developer,
        year: g.year,
        genre: g.genre,
        players: g.players,
        crc32: g.crc32,
        metaStatus: g.metaStatus,
        filePath: g.filePath,
      })),
      ...getAllNetworkIndexedGames().map((g) => ({
        id: g.id,
        sourceOrigin: 'network' as const,
        sourceId: g.shareId,
        sourceLabel: shareMap.get(g.shareId)?.label || 'Сеть',
        relativePath: g.relativePath,
        subfolder: g.subfolder,
        fileName: g.fileName,
        title: g.title,
        platform: g.platform,
        platformLabel: g.platformLabel,
        sizeKb: g.sizeKb,
        ext: g.ext,
        coverUrl: g.coverUrl,
        screenshots: g.screenshots,
        description: g.description,
        developer: g.developer,
        year: g.year,
        genre: g.genre,
        players: g.players,
        crc32: g.crc32,
        metaStatus: g.metaStatus,
        fileUrl: g.fileUrl,
      })),
    ];

    const genreMap = new Map<string, number>();
    const prePlatform: UnifiedServerItem[] = [];

    for (const item of allCombined) {
      const cleanGenre = (item.genre || '').trim();
      if (cleanGenre && cleanGenre !== 'Ретро-картридж') {
        genreMap.set(cleanGenre, (genreMap.get(cleanGenre) || 0) + 1);
      }

      if (idSet || canonicalKeySet) {
        const canKey = getCanonicalGameKey(item.platform, item.title || item.fileName);
        if (!idSet?.has(item.id) && !canonicalKeySet?.has(canKey)) continue;
      }

      if (genreFilter && genreFilter !== 'all' && !cleanGenre.toLowerCase().includes(genreFilter)) {
        continue;
      }
      if (payload.onlyWithArt && !item.coverUrl) continue;
      if (qLower) {
        const hay = `${item.title} ${item.fileName} ${item.relativePath} ${item.description} ${cleanGenre} ${item.sourceLabel}`.toLowerCase();
        if (!hay.includes(qLower)) continue;
      }
      prePlatform.push(item);
    }

    const deduped = deduplicateCatalogItems(prePlatform, {
      enabled: payload.dedupe,
      preferRussian: true,
      getScore: (item) =>
        scoreCatalogCandidate({
          title: item.title,
          fileName: item.fileName,
          genre: item.genre,
          description: item.description,
          hasCover: Boolean(item.coverUrl),
          hasDirectRom: true,
          isCached: item.metaStatus === 'enriched',
          sourcePriority: (item.sourceOrigin === 'local' ? 40 : 15) + (item.metaStatus === 'enriched' ? 35 : 0),
          preferRussian: true,
        }),
      toVariant: (item): CatalogVariantRef => {
        const tags = analyzeReleaseTags(item.fileName, item.title);
        return {
          id: item.id,
          label: item.fileName,
          sizeLabel: `${item.sizeKb} КБ`,
          group: `${item.sourceOrigin === 'local' ? 'Папка' : 'Сеть'} · ${item.sourceLabel}`,
          isRussian: tags.isRussian,
          fileName: item.fileName,
          crc32: item.crc32,
          sourceType: item.sourceOrigin,
          sourceId: item.sourceId,
          romUrl: item.fileUrl,
        };
      },
      mergeRichFields: (primary, cand) => {
        const mergedShots = [...new Set([...(primary.screenshots || []), ...(cand.screenshots || [])])].slice(0, 5);
        const isPrimaryPlaceholder = /Локальный картридж|Сетевой картридж|Нажмите «Обновить инфо|Нажмите «Запуск»/i.test(
          primary.description
        );
        const isCandRich =
          cand.metaStatus === 'enriched' ||
          (!/Локальный картридж|Сетевой картридж|Нажмите «Обновить инфо|Нажмите «Запуск»/i.test(cand.description) &&
            cand.description.length > primary.description.length);
        return {
          ...primary,
          coverUrl: primary.coverUrl || cand.coverUrl || mergedShots[0] || null,
          screenshots: mergedShots,
          description: isPrimaryPlaceholder && isCandRich ? cand.description : primary.description,
          crc32: primary.crc32 || cand.crc32,
          metaStatus: primary.metaStatus === 'enriched' || cand.metaStatus === 'enriched' ? ('enriched' as const) : ('basic' as const),
        };
      },
    });

    const platformCounts: Record<string, number> = {};
    for (const item of deduped.items) {
      platformCounts[item.platform] = (platformCounts[item.platform] || 0) + 1;
    }

    const rawTotal =
      platformFilter === 'all'
        ? prePlatform.length
        : prePlatform.filter((g) => g.platform === platformFilter).length;

    let matched =
      platformFilter === 'all'
        ? deduped.items
        : deduped.items.filter((g) => g.platform === platformFilter);

    if (payload.sort === 'default') {
      matched = [...matched].sort((a, b) => {
        if (!qLower) {
          const artDiff = Number(Boolean(b.coverUrl)) - Number(Boolean(a.coverUrl));
          if (artDiff !== 0) return artDiff;
        }
        return a.title.localeCompare(b.title, 'ru', { sensitivity: 'base' });
      });
    } else {
      matched = sortCatalogEntries(matched, payload.sort, {
        getLastPlayed: (g) =>
          recentMap[g.id] ||
          recentMap[g.canonicalKey] ||
          recentMap[`can:${g.canonicalKey}`] ||
          0,
        getIsCached: (g) => Boolean(g.coverUrl || g.metaStatus === 'enriched'),
        hasQuery: Boolean(qLower),
      });
    }

    const total = matched.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;

    res.json({
      total,
      rawTotal,
      page: safePage,
      pageSize,
      totalPages,
      items: matched.slice(start, start + pageSize),
      genres: [...genreMap.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ru'))
        .slice(0, 30),
      platformCounts,
    });
  });

  app.post('/api/network-shares/enrich', async (req, res) => {
    try {
      const gameId = String(req.body?.gameId || '').trim();
      const game = await enrichNetworkGame(gameId);
      res.json({ game });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка обновления метаданных сетевой игры';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/network-shares/enrich-batch', async (req, res) => {
    try {
      const ids = Array.isArray(req.body?.gameIds) ? req.body.gameIds.map(String) : [];
      const updated = await enrichNetworkGamesBatch(ids);
      res.json({ updatedCount: updated.length, items: updated });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка пакетного обновления метаданных сети';
      res.status(400).json({ error: msg });
    }
  });

  app.get('/api/network-shares/rom', async (req, res) => {
    try {
      const gameId = String(req.query.id || '').trim();
      if (!gameId) {
        res.status(400).json({ error: 'Не указан ID сетевой игры.' });
        return;
      }
      const loaded = await readNetworkGameRom(gameId);
      const info = inspectRomBytes(loaded.romBytes, loaded.fileName);
      res.json({
        game: loaded.game,
        fileName: loaded.fileName,
        base64: Buffer.from(loaded.romBytes).toString('base64'),
        sizeLabel: `${Math.max(1, Math.round(loaded.romBytes.length / 1024))} КБ`,
        embeddedDescription: loaded.embeddedDescription,
        embeddedCoverDataUrl: loaded.embeddedCoverDataUrl,
        ...info,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка чтения ROM с сетевого диска';
      res.status(400).json({ error: msg });
    }
  });

  app.get('/api/network-shares/image', async (req, res) => {
    const shareId = String(req.query.shareId || '').trim();
    const url = String(req.query.url || '').trim();
    if (!shareId || !url) {
      res.status(404).end();
      return;
    }
    const img = await fetchNetworkShareImage(shareId, url);
    if (!img) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', img.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(img.data);
  });

  // 11. Client .7z / .zip archive unpacker (used when user opens .7z via file picker or drag-and-drop)
  app.post(
    '/api/rom/unpack',
    express.raw({ type: 'application/octet-stream', limit: '48mb' }),
    async (req, res) => {
      try {
        const rawHeader = String(req.headers['x-file-name'] || 'archive.7z');
        let originalName = 'archive.7z';
        try {
          originalName = decodeURIComponent(rawHeader);
        } catch {
          originalName = rawHeader;
        }

        const buf = Buffer.isBuffer(req.body) ? new Uint8Array(req.body) : null;
        if (!buf || buf.length < 6) {
          res.status(400).json({ error: 'Передан пустой архив.' });
          return;
        }

        if (originalName.toLowerCase().endsWith('.7z') || is7zBytes(buf)) {
          const unpacked = await extractRomFrom7zBuffer(buf, originalName);
          res.json({
            fileName: unpacked.fileName,
            base64: Buffer.from(unpacked.romBytes).toString('base64'),
            embeddedDescription: unpacked.embeddedDescription,
            embeddedCoverDataUrl: unpacked.embeddedCoverDataUrl,
          });
          return;
        }

        const entries = unzipSync(buf);
        const romKey = pickBestRomEntryKey(Object.keys(entries));
        if (!romKey) {
          res.status(400).json({ error: `Внутри архива «${originalName}» не найден образ ROM.` });
          return;
        }
        res.json({
          fileName: path.basename(romKey),
          base64: Buffer.from(entries[romKey]).toString('base64'),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Ошибка распаковки архива';
        res.status(400).json({ error: msg });
      }
    }
  );

  // 12. Same-origin RetroArch Libretro JS/WASM core endpoint with local disk caching & multi-mirror fallback
  const ALLOWED_CORES = new Set([
    'fceumm',
    'genesis_plus_gx',
    'snes9x',
    'gambatte',
    'mgba',
  ]);
  const CORE_CACHE_DIR = path.resolve(__dirname, 'data', 'cores');
  const coreDownloadInFlight = new Map<string, Promise<void>>();

  async function ensureCoreCached(core: string): Promise<{ jsPath: string; wasmPath: string }> {
    await fs.mkdir(CORE_CACHE_DIR, { recursive: true });
    const jsPath = path.join(CORE_CACHE_DIR, `${core}_libretro.js`);
    const wasmPath = path.join(CORE_CACHE_DIR, `${core}_libretro.wasm`);

    const hasBoth = async () => {
      try {
        const [jsStat, wasmStat] = await Promise.all([fs.stat(jsPath), fs.stat(wasmPath)]);
        return jsStat.size > 1024 && wasmStat.size > 1024;
      } catch {
        return false;
      }
    };

    if (await hasBoth()) {
      return { jsPath, wasmPath };
    }

    let pending = coreDownloadInFlight.get(core);
    if (!pending) {
      pending = (async () => {
        if (await hasBoth()) return;
        const mirrors = [
          `https://cdn.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@v1.22.2/retroarch/${core}_libretro.zip`,
          `https://fastly.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@v1.22.2/retroarch/${core}_libretro.zip`,
          `https://gcore.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@v1.22.2/retroarch/${core}_libretro.zip`,
          `https://raw.githubusercontent.com/arianrhodsandlot/retroarch-emscripten-build/v1.22.2/retroarch/${core}_libretro.zip`,
        ];

        let zipBytes: Uint8Array | null = null;
        let lastErr = '';
        for (const mirrorUrl of mirrors) {
          try {
            const upstream = await fetch(mirrorUrl, {
              signal: AbortSignal.timeout(25000),
              headers: { 'User-Agent': 'RetroBox8Bit-CoreFetcher/1.0' },
            });
            if (!upstream.ok) {
              lastErr = `HTTP ${upstream.status}`;
              continue;
            }
            const arr = new Uint8Array(await upstream.arrayBuffer());
            if (arr.length > 10000) {
              zipBytes = arr;
              break;
            }
          } catch (e) {
            lastErr = e instanceof Error ? e.message : String(e);
          }
        }

        if (!zipBytes) {
          throw new Error(`Не удалось загрузить ядро ${core} (${lastErr || 'сеть недоступна'}).`);
        }

        const entries = unzipSync(zipBytes);
        const jsKey = Object.keys(entries).find((k) => k.endsWith('.js'));
        const wasmKey = Object.keys(entries).find((k) => k.endsWith('.wasm'));
        if (!jsKey || !wasmKey) {
          throw new Error(`В архиве ядра ${core} отсутствуют .js или .wasm файлы.`);
        }

        await Promise.all([
          fs.writeFile(jsPath, entries[jsKey]),
          fs.writeFile(wasmPath, entries[wasmKey]),
        ]);
      })().finally(() => {
        coreDownloadInFlight.delete(core);
      });
      coreDownloadInFlight.set(core, pending);
    }

    await pending;
    return { jsPath, wasmPath };
  }

  app.get('/api/cores/:core/:fileName', async (req, res) => {
    try {
      const core = String(req.params.core || '').trim();
      const fileName = String(req.params.fileName || '').trim().toLowerCase();
      if (!ALLOWED_CORES.has(core)) {
        res.status(404).json({ error: 'Неподдерживаемое ядро эмулятора.' });
        return;
      }

      const wantJs = fileName === 'js' || fileName === `${core}_libretro.js`;
      const wantWasm = fileName === 'wasm' || fileName === `${core}_libretro.wasm`;
      if (!wantJs && !wantWasm) {
        res.status(404).end();
        return;
      }

      const { jsPath, wasmPath } = await ensureCoreCached(core);
      const targetPath = wantJs ? jsPath : wasmPath;
      const content = await fs.readFile(targetPath);

      res.setHeader(
        'Content-Type',
        wantJs ? 'application/javascript; charset=utf-8' : 'application/wasm'
      );
      res.setHeader('Cache-Control', 'public, max-age=604800');
      res.send(content);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка загрузки ядра эмулятора';
      res.status(502).json({ error: msg });
    }
  });

  app.get('/api/version', async (_req, res) => {
    try {
      const versionFile = path.resolve(__dirname, 'dist', 'version.json');
      const raw = await fs.readFile(versionFile, 'utf8');
      res.setHeader('Cache-Control', 'no-store');
      res.json(JSON.parse(raw));
    } catch {
      res.status(404).json({ error: 'Версия сборки не найдена' });
    }
  });

  const httpServer = http.createServer(app);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  // Serve the local offline pack (ROMs, covers, catalog) at /roms/ so the app
  // discovers it automatically on a PC just like on the router or a static host.
  const localPackDir = path.resolve(__dirname, 'retrobox-pack');
  const hasLocalPack =
    existsSync(path.join(localPackDir, 'retrobox-catalog.json')) ||
    existsSync(path.join(localPackDir, 'gamelist.xml'));
  if (hasLocalPack) {
    app.use(
      '/roms',
      express.static(localPackDir, {
        index: false,
        maxAge: '1h',
        fallthrough: true,
      })
    );
    app.use('/roms', (_req, res) => {
      res.status(404).end();
    });
  }

  const distDir = path.resolve(__dirname, 'dist');
  const forceDev = process.argv.includes('--dev') || process.env.NODE_ENV === 'development';
  const forceProd = process.env.NODE_ENV === 'production';
  const hasDist = existsSync(path.join(distDir, 'index.html'));
  const useProd = hasDist && (forceProd || !forceDev);
  if (forceProd && !hasDist) {
    console.warn('[RetroBox] NODE_ENV=production, но dist/index.html не найден — запускаю dev-режим. Выполните npm run build.');
  }

  if (!useProd) {
    if (process.env.ENABLE_HMR !== 'true') {
      process.env.DISABLE_HMR = 'true';
    }
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: hmrDisabled ? false : { server: httpServer },
        hmr: !hmrDisabled,
        watch: hmrDisabled
          ? null
          : {
              ignored: ['**/data/**', '**/dist/**', '**/public/assets/**', '**/.git/**'],
            },
      },
      appType: 'spa',
    });

    if (hmrDisabled) {
      const noWsViteClientJs = `
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if (typeof document !== 'undefined') {
  document.querySelectorAll('style[data-vite-dev-id]').forEach((el) => {
    sheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = void 0; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const parsed = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (parsed.search ? '&' + parsed.search.slice(1) : '') + (parsed.hash || '');
}
export class ErrorOverlay {}
`;
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(noWsViteClientJs);
      });
    }

    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, HOST, () => {
    const shownHost = HOST === '0.0.0.0' ? 'localhost' : HOST;
    console.log(
      `RetroBox server listening on http://${shownHost}:${PORT} (${useProd ? 'production' : 'development'})`
    );
  });
}

void startServer();
