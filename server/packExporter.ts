import fs from 'fs/promises';
import path from 'path';
import { unzipSync } from 'fflate';
import {
  extractRomFrom7zBuffer,
  is7zBytes,
  pickBestRomEntryKey,
} from './archive7z.ts';
import {
  browseEmuLandCatalog,
  fetchEmuLandGameDetails,
  getEmuLandFetchHeaders,
  resolveEmuLandDownloadUrl,
} from './emuLand.ts';
import {
  computeCrc32,
  isSafePublicUrl,
  resolveArchiveRomFile,
  searchArchiveOrgUniversal,
  searchIndexedDirectRoms,
  SERVER_PLATFORM_LABELS,
  type InternetGameEntry,
  type ServerPlatformId,
} from './parsers.ts';

export type PackExportMode = 'top_best' | 'full';

export interface PackExportOptions {
  outputDir: string;
  platforms: ServerPlatformId[];
  mode: PackExportMode;
  maxPagesPerSection?: number;
  maxGamesPerPlatform?: number;
  downloadRoms?: boolean;
  downloadImages?: boolean;
  maxScreenshots?: number;
  preferRussian?: boolean;
  concurrency?: number;
  onProgress?: (status: PackExportStatus) => void;
}

export interface ExportedCatalogGame {
  id: string;
  platform: ServerPlatformId;
  platformLabel: string;
  title: string;
  description: string;
  developer: string;
  year: string;
  genre: string;
  players: string;
  coverUrl: string | null;
  screenshots: string[];
  romUrl: string | null;
  romFileName: string | null;
  sizeKb?: number;
  crc32?: string;
  popRank?: number;
  bestRank?: number;
  emulandPath?: string;
  source?: string;
}

export interface ExportedCatalogManifest {
  format: 'retrobox-catalog-v1';
  createdAt: string;
  updatedAt: string;
  platforms: ServerPlatformId[];
  totalGames: number;
  games: ExportedCatalogGame[];
}

export interface PackExportStatus {
  running: boolean;
  phase: 'idle' | 'scanning' | 'downloading' | 'saving' | 'done' | 'stopped' | 'error';
  outputDir: string;
  done: number;
  total: number;
  downloadedRoms: number;
  downloadedImages: number;
  skipped: number;
  failed: number;
  currentPlatform: string;
  currentTitle: string;
  recentErrors: string[];
  errorMessage: string | null;
  startedAt: number | null;
  finishedAt: number | null;
}

const VALID_PLATFORMS: ServerPlatformId[] = ['nes', 'md', 'snes', 'gb', 'gbc', 'gba', 'sms'];
const ROM_EXT_RE = /\.(nes|unf|fds|md|gen|bin|smd|sfc|smc|gb|gbc|gba|sms|gg)$/i;

const DEFAULT_EXT_BY_PLATFORM: Record<ServerPlatformId, string> = {
  nes: '.nes',
  md: '.md',
  snes: '.sfc',
  gb: '.gb',
  gbc: '.gbc',
  gba: '.gba',
  sms: '.sms',
  other: '.bin',
};

let activeStatus: PackExportStatus = {
  running: false,
  phase: 'idle',
  outputDir: '',
  done: 0,
  total: 0,
  downloadedRoms: 0,
  downloadedImages: 0,
  skipped: 0,
  failed: 0,
  currentPlatform: '',
  currentTitle: '',
  recentErrors: [],
  errorMessage: null,
  startedAt: null,
  finishedAt: null,
};

let activeAbortController: AbortController | null = null;
let activeJobPromise: Promise<PackExportStatus> | null = null;

export function getPackExportStatus(): PackExportStatus {
  return { ...activeStatus, recentErrors: [...activeStatus.recentErrors] };
}

export function stopPackExport(): boolean {
  if (!activeStatus.running || !activeAbortController) return false;
  activeAbortController.abort();
  return true;
}

function pushError(msg: string): void {
  activeStatus.recentErrors.push(msg.slice(0, 180));
  if (activeStatus.recentErrors.length > 15) {
    activeStatus.recentErrors.splice(0, activeStatus.recentErrors.length - 15);
  }
}

function sanitizeFileStem(raw: string, fallback = 'game'): string {
  const cleaned = raw
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\.+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const safe = cleaned
    .replace(/[^a-zA-Z0-9а-яА-ЯёЁ._()[\] -]+/g, '_')
    .replace(/^[.\s_-]+|[.\s_-]+$/g, '')
    .slice(0, 88);
  return safe || fallback;
}

function sanitizeSlug(raw: string, fallback = 'game'): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9а-яё]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return slug || fallback;
}

function isInsideDir(targetPath: string, rootDir: string): boolean {
  const rel = path.relative(path.resolve(rootDir), path.resolve(targetPath));
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatReleaseDateXml(year?: string): string | null {
  if (!year) return null;
  const m = year.match(/\b(19\d{2}|20\d{2})\b/);
  return m ? `${m[1]}0101T000000` : null;
}

function buildGamelistXml(games: ExportedCatalogGame[]): string {
  const lines: string[] = ['<?xml version="1.0" encoding="UTF-8"?>', '<gameList>'];
  for (const g of games) {
    if (!g.romUrl && !g.romFileName) continue;
    lines.push('  <game>');
    lines.push(`    <path>${escapeXml(g.romUrl || `./roms/${g.platform}/${g.romFileName}`)}</path>`);
    lines.push(`    <name>${escapeXml(g.title)}</name>`);
    if (g.description) lines.push(`    <desc>${escapeXml(g.description)}</desc>`);
    if (g.coverUrl) lines.push(`    <image>${escapeXml(g.coverUrl)}</image>`);
    if (g.screenshots.length > 1) {
      lines.push(`    <thumbnail>${escapeXml(g.screenshots[1])}</thumbnail>`);
    }
    const relDate = formatReleaseDateXml(g.year);
    if (relDate) lines.push(`    <releasedate>${relDate}</releasedate>`);
    if (g.developer) {
      lines.push(`    <developer>${escapeXml(g.developer)}</developer>`);
      lines.push(`    <publisher>${escapeXml(g.developer)}</publisher>`);
    }
    if (g.genre) lines.push(`    <genre>${escapeXml(g.genre)}</genre>`);
    if (g.players) lines.push(`    <players>${escapeXml(g.players)}</players>`);
    lines.push('  </game>');
  }
  lines.push('</gameList>', '');
  return lines.join('\n');
}

function isHtmlPayload(bytes: Uint8Array): boolean {
  if (bytes.length < 16) return false;
  const head = Buffer.from(bytes.subarray(0, 128)).toString('utf8').trimStart().toLowerCase();
  return head.startsWith('<!doctype html') || head.startsWith('<html') || head.startsWith('<script');
}

function extFromContentType(ct: string, fallbackUrl: string): string {
  const low = ct.toLowerCase();
  if (low.includes('jpeg') || low.includes('jpg')) return '.jpg';
  if (low.includes('webp')) return '.webp';
  if (low.includes('png')) return '.png';
  if (low.includes('gif')) return '.gif';
  const m = fallbackUrl.toLowerCase().match(/\.(png|jpe?g|webp|gif)(?:\?|$)/);
  if (m) return m[1] === 'jpeg' ? '.jpg' : `.${m[1]}`;
  return '.jpg';
}

async function fetchPublicWithRedirects(
  rawUrl: string,
  headers: Record<string, string>,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<{ res: Response; finalUrl: URL }> {
  let current = isSafePublicUrl(rawUrl);
  if (!current) throw new Error('Недопустимый URL источника.');
  for (let hop = 0; hop < 5; hop++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const onAbort = () => ctrl.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const res = await fetch(current.toString(), {
        headers,
        redirect: 'manual',
        signal: ctrl.signal,
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) throw new Error(`Редирект HTTP ${res.status} без Location.`);
        const nextUrl = isSafePublicUrl(new URL(loc, current).toString());
        if (!nextUrl) throw new Error('Недопустимый URL перенаправления.');
        current = nextUrl;
        continue;
      }
      return { res, finalUrl: current };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }
  throw new Error('Слишком много перенаправлений.');
}

async function downloadImageToFile(
  imageUrl: string,
  destDir: string,
  baseName: string,
  signal?: AbortSignal
): Promise<string | null> {
  try {
    const headers: Record<string, string> = {
      ...getEmuLandFetchHeaders(),
      Accept: 'image/avif,image/webp,image/png,image/jpeg,*/*',
    };
    const { res } = await fetchPublicWithRedirects(imageUrl, headers, 12000, signal);
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (!ct.toLowerCase().startsWith('image/')) return null;
    const maxImgBytes = 5 * 1024 * 1024;
    const len = Number(res.headers.get('content-length') || 0);
    if (len > maxImgBytes) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength < 256 || buf.byteLength > maxImgBytes) return null;
    const ext = extFromContentType(ct, imageUrl);
    const fileName = `${baseName}${ext}`;
    const fullPath = path.join(destDir, fileName);
    if (!isInsideDir(fullPath, destDir)) return null;
    await fs.writeFile(fullPath, buf);
    return `./images/${fileName}`;
  } catch {
    return null;
  }
}

async function downloadAndUnpackRom(
  rawUrl: string,
  platform: ServerPlatformId,
  title: string,
  signal?: AbortSignal
): Promise<{ bytes: Uint8Array; fileName: string }> {
  let targetUrl = rawUrl;
  if (/^https?:\/\/(?:www\.)?emu-land\.net\/.*act=get(?:mfl|file)/i.test(rawUrl)) {
    targetUrl = await resolveEmuLandDownloadUrl(rawUrl);
  }
  const { res, finalUrl } = await fetchPublicWithRedirects(
    targetUrl,
    getEmuLandFetchHeaders(),
    28000,
    signal
  );
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml')) {
    throw new Error('Получен HTML вместо ROM');
  }
  const maxBytes = 32 * 1024 * 1024;
  const len = Number(res.headers.get('content-length') || 0);
  if (len > maxBytes) {
    throw new Error('ROM превышает 32 МБ');
  }
  const rawBytes = new Uint8Array(await res.arrayBuffer());
  if (rawBytes.byteLength < 1024 || rawBytes.byteLength > maxBytes) {
    throw new Error('Некорректный размер ROM');
  }

  let urlName = 'game' + DEFAULT_EXT_BY_PLATFORM[platform];
  try {
    urlName = decodeURIComponent(finalUrl.pathname.split('/').pop() || urlName);
  } catch {
    // Keep fallback
  }

  if (urlName.toLowerCase().endsWith('.7z') || is7zBytes(rawBytes)) {
    const unpacked = await extractRomFrom7zBuffer(rawBytes, urlName);
    if (isHtmlPayload(unpacked.romBytes) || !ROM_EXT_RE.test(unpacked.fileName)) {
      throw new Error('Архив .7z не содержит поддерживаемый ROM');
    }
    return { bytes: unpacked.romBytes, fileName: unpacked.fileName };
  }

  const isZip =
    urlName.toLowerCase().endsWith('.zip') ||
    (rawBytes.length >= 4 && rawBytes[0] === 0x50 && rawBytes[1] === 0x4b);
  if (isZip) {
    const entries = unzipSync(rawBytes);
    const bestKey = pickBestRomEntryKey(Object.keys(entries));
    if (!bestKey) throw new Error('В ZIP-архиве нет ROM');
    const romBytes = entries[bestKey];
    const unpackedName = bestKey.split('/').pop() || `${sanitizeFileStem(title)}${DEFAULT_EXT_BY_PLATFORM[platform]}`;
    if (isHtmlPayload(romBytes) || !ROM_EXT_RE.test(unpackedName)) {
      throw new Error('ROM внутри ZIP повреждён');
    }
    return { bytes: romBytes, fileName: unpackedName };
  }

  if (isHtmlPayload(rawBytes)) {
    throw new Error('Ответ является HTML-страницей');
  }
  const safeName = ROM_EXT_RE.test(urlName)
    ? urlName
    : `${sanitizeFileStem(title)}${DEFAULT_EXT_BY_PLATFORM[platform]}`;
  return { bytes: rawBytes, fileName: safeName };
}

async function fileExistsNonEmpty(filePath: string): Promise<boolean> {
  try {
    const st = await fs.stat(filePath);
    return st.isFile() && st.size > 0;
  } catch {
    return false;
  }
}

async function writePackManifests(
  outputDir: string,
  platforms: ServerPlatformId[],
  gamesMap: Map<string, ExportedCatalogGame>,
  createdAt: string
): Promise<void> {
  const games = Array.from(gamesMap.values()).sort((a, b) => {
    const ap = a.popRank ?? 999999;
    const bp = b.popRank ?? 999999;
    if (ap !== bp) return ap - bp;
    return a.title.localeCompare(b.title, 'en');
  });
  const actualPlatforms = Array.from(new Set(games.map((g) => g.platform))).sort(
    (a, b) => VALID_PLATFORMS.indexOf(a) - VALID_PLATFORMS.indexOf(b)
  );
  const manifest: ExportedCatalogManifest = {
    format: 'retrobox-catalog-v1',
    createdAt,
    updatedAt: new Date().toISOString(),
    platforms: actualPlatforms.length > 0 ? actualPlatforms : platforms,
    totalGames: games.length,
    games,
  };
  const catalogPath = path.join(outputDir, 'retrobox-catalog.json');
  const gamelistPath = path.join(outputDir, 'gamelist.xml');
  const readmePath = path.join(outputDir, 'КАК_ПОДКЛЮЧИТЬ.txt');
  const tmpCatalog = `${catalogPath}.tmp`;
  const tmpGamelist = `${gamelistPath}.tmp`;

  await fs.writeFile(tmpCatalog, JSON.stringify(manifest, null, 2), 'utf8');
  await fs.rename(tmpCatalog, catalogPath);

  await fs.writeFile(tmpGamelist, buildGamelistXml(games), 'utf8');
  await fs.rename(tmpGamelist, gamelistPath);

  await fs.writeFile(
    readmePath,
    [
      'RetroBox 8-Bit — готовый офлайн-каталог (ROM + обложки + скриншоты + описания)',
      '',
      '1. Скопируйте всю эту папку на USB-диск роутера внутрь /roms/ (например, /roms/Archiv/RetroBoxPack/).',
      '2. В приложении RetroBox откройте «Библиотека → Диски и папки» и подключите эту папку (или нажмите «Обновить»).',
      '3. В разделе «Каталог» все картинки, описания и рейтинги «Популярные / Лучшие» подгрузятся локально с USB без интернета.',
      '',
    ].join('\n'),
    'utf8'
  );
}

interface DiscoveredCandidate {
  entry: InternetGameEntry;
  platform: ServerPlatformId;
  popRank?: number;
  bestRank?: number;
}

async function runPackExportInternal(
  opts: PackExportOptions,
  signal: AbortSignal
): Promise<PackExportStatus> {
  const outputDir = path.resolve(opts.outputDir || path.join(process.cwd(), 'retrobox-pack'));
  const imagesDir = path.join(outputDir, 'images');
  const romsRootDir = path.join(outputDir, 'roms');
  const platforms = (opts.platforms || []).filter((p): p is ServerPlatformId =>
    VALID_PLATFORMS.includes(p)
  );
  if (platforms.length === 0) {
    throw new Error('Выберите хотя бы одну платформу для выгрузки.');
  }

  const downloadRoms = opts.downloadRoms !== false;
  const downloadImages = opts.downloadImages !== false;
  const maxScreenshots = Math.max(1, Math.min(4, opts.maxScreenshots ?? 2));
  const preferRussian = opts.preferRussian !== false;
  const maxPagesPerSection = Math.max(0, Number(opts.maxPagesPerSection ?? (opts.mode === 'full' ? 0 : 3)));
  const maxGamesPerPlatform = Math.max(0, Number(opts.maxGamesPerPlatform ?? 0));
  const concurrency = Math.max(1, Math.min(3, opts.concurrency ?? 2));

  await fs.mkdir(outputDir, { recursive: true });
  if (downloadImages) await fs.mkdir(imagesDir, { recursive: true });
  if (downloadRoms) await fs.mkdir(romsRootDir, { recursive: true });

  // Load existing manifest for resume support
  const gamesMap = new Map<string, ExportedCatalogGame>();
  let createdAt = new Date().toISOString();
  const catalogPath = path.join(outputDir, 'retrobox-catalog.json');
  try {
    const raw = await fs.readFile(catalogPath, 'utf8');
    const parsed = JSON.parse(raw) as ExportedCatalogManifest;
    if (parsed && Array.isArray(parsed.games)) {
      createdAt = parsed.createdAt || createdAt;
      for (const g of parsed.games) {
        const key = g.emulandPath || g.id;
        if (key) gamesMap.set(key, g);
      }
    }
  } catch {
    // Fresh export folder
  }

  const emit = () => opts.onProgress?.(getPackExportStatus());

  activeStatus = {
    running: true,
    phase: 'scanning',
    outputDir,
    done: 0,
    total: 0,
    downloadedRoms: 0,
    downloadedImages: 0,
    skipped: 0,
    failed: 0,
    currentPlatform: '',
    currentTitle: 'Сбор списка игр с Emu-Land...',
    recentErrors: [],
    errorMessage: null,
    startedAt: Date.now(),
    finishedAt: null,
  };
  emit();

  // Phase 1: Scan Emu-Land catalog pages for selected platforms & sections
  const candidateMap = new Map<string, DiscoveredCandidate>();
  const sections =
    opts.mode === 'full'
      ? ['top', 'best', '0-9', ...'abcdefghijklmnopqrstuvwxyz'.split('')]
      : ['top', 'best'];

  for (const plat of platforms) {
    if (signal.aborted) break;
    activeStatus.currentPlatform = SERVER_PLATFORM_LABELS[plat] || plat.toUpperCase();
    let platCount = 0;
    let popCounter = 1;
    let bestCounter = 1;
    const seenForPlat = new Set<string>();

    for (const sec of sections) {
      if (signal.aborted) break;
      if (maxGamesPerPlatform > 0 && platCount >= maxGamesPerPlatform && sec !== 'best') {
        continue;
      }
      let page = 1;
      let totalPages = 1;
      while (page <= totalPages && !signal.aborted) {
        if (maxPagesPerSection > 0 && page > maxPagesPerSection) break;
        activeStatus.currentTitle = `${SERVER_PLATFORM_LABELS[plat]} · раздел ${sec.toUpperCase()} · стр. ${page}/${totalPages}`;
        emit();
        try {
          const res = await browseEmuLandCatalog({ platform: plat, section: sec, page });
          totalPages = res.totalPages || 1;
          for (const entry of res.entries) {
            const key = entry.emulandPath || `${plat}:${entry.id}`;
            if (!key) continue;
            const existing = candidateMap.get(key);
            if (existing) {
              if (sec === 'top' && existing.popRank === undefined) existing.popRank = popCounter++;
              if (sec === 'best' && existing.bestRank === undefined) existing.bestRank = bestCounter++;
              continue;
            }
            if (maxGamesPerPlatform > 0 && platCount >= maxGamesPerPlatform) {
              continue;
            }
            if (!seenForPlat.has(key)) {
              seenForPlat.add(key);
              platCount++;
            }
            candidateMap.set(key, {
              entry,
              platform: plat,
              popRank: sec === 'top' ? popCounter++ : undefined,
              bestRank: sec === 'best' ? bestCounter++ : undefined,
            });
          }
          activeStatus.total = candidateMap.size;
          emit();
        } catch (err) {
          pushError(
            `Каталог ${plat}/${sec} стр.${page}: ${err instanceof Error ? err.message : 'ошибка'}`
          );
          break;
        }
        page++;
      }
    }
  }

  const candidates = Array.from(candidateMap.values());
  activeStatus.total = candidates.length;
  activeStatus.phase = 'downloading';
  emit();

  // Phase 2: Fetch full game details, local covers/screenshots, and ROM files
  let cursor = 0;
  let flushCounter = 0;

  const processCandidate = async (cand: DiscoveredCandidate) => {
    const key = cand.entry.emulandPath || `${cand.platform}:${cand.entry.id}`;
    const platDir = path.join(romsRootDir, cand.platform);
    if (downloadRoms) await fs.mkdir(platDir, { recursive: true });

    const existing = gamesMap.get(key);
    const hasLocalRom =
      !downloadRoms ||
      Boolean(
        existing?.romUrl &&
          existing.romUrl.startsWith('./') &&
          (await fileExistsNonEmpty(path.join(outputDir, existing.romUrl.slice(2))))
      );
    const hasLocalCover =
      !downloadImages ||
      Boolean(
        existing?.coverUrl &&
          existing.coverUrl.startsWith('./') &&
          (await fileExistsNonEmpty(path.join(outputDir, existing.coverUrl.slice(2))))
      );

    if (existing && hasLocalRom && hasLocalCover) {
      // Update ranks even when skipping download
      if (cand.popRank !== undefined && existing.popRank === undefined) existing.popRank = cand.popRank;
      if (cand.bestRank !== undefined && existing.bestRank === undefined) existing.bestRank = cand.bestRank;
      activeStatus.skipped++;
      return;
    }

    activeStatus.currentPlatform = SERVER_PLATFORM_LABELS[cand.platform] || cand.platform.toUpperCase();
    activeStatus.currentTitle = cand.entry.title;
    emit();

    const slug = `${cand.platform}_${sanitizeSlug(cand.entry.title)}`;

    let detail: Awaited<ReturnType<typeof fetchEmuLandGameDetails>> | null = null;
    if (cand.entry.emulandPath) {
      try {
        detail = await fetchEmuLandGameDetails(cand.entry.emulandPath, preferRussian);
      } catch (err) {
        pushError(`Инфо «${cand.entry.title}»: ${err instanceof Error ? err.message : 'ошибка'}`);
      }
    }

    const title = detail?.title || cand.entry.title;
    const description =
      detail?.description ||
      cand.entry.description ||
      '';
    const developer = detail?.developer || cand.entry.developer || '';
    const year = detail?.year || cand.entry.year || '';
    const genre = detail?.genre || cand.entry.genre || SERVER_PLATFORM_LABELS[cand.platform];
    const players = detail?.players || cand.entry.players || '1–2 игрока';

    // Download cover & screenshots locally
    const localShots: string[] = [];
    let localCover: string | null = existing?.coverUrl?.startsWith('./') ? existing.coverUrl : null;
    if (downloadImages) {
      const remoteShots = Array.from(
        new Set(
          [
            ...(detail?.screenshots || []),
            detail?.coverUrl || '',
            cand.entry.coverUrl || '',
          ].filter((u) => /^https?:\/\//i.test(u))
        )
      ).slice(0, maxScreenshots);

      for (let i = 0; i < remoteShots.length; i++) {
        if (signal.aborted) break;
        const suffix = i === 0 ? '-cover' : `-shot${i}`;
        const savedRel = await downloadImageToFile(remoteShots[i], imagesDir, `${slug}${suffix}`, signal);
        if (savedRel) {
          localShots.push(savedRel);
          if (i === 0) localCover = savedRel;
          activeStatus.downloadedImages++;
        }
      }
      if (!localCover && localShots[0]) localCover = localShots[0];
    } else if (existing?.screenshots) {
      localShots.push(...existing.screenshots);
    }

    // Download & unpack ROM
    let romRel: string | null = existing?.romUrl?.startsWith('./') ? existing.romUrl : null;
    let romFileName: string | null = existing?.romFileName || null;
    let sizeKb: number | undefined = existing?.sizeKb;
    let crc32: string | undefined = existing?.crc32;

    if (downloadRoms && !hasLocalRom) {
      const tryUrls: string[] = [];
      for (const v of (detail?.variants || []).slice(0, 3)) {
        if (v.mflUrl && !tryUrls.includes(v.mflUrl)) tryUrls.push(v.mflUrl);
      }
      if (cand.entry.romUrl && !tryUrls.includes(cand.entry.romUrl)) {
        tryUrls.push(cand.entry.romUrl);
      }

      let downloaded: { bytes: Uint8Array; fileName: string } | null = null;
      for (const url of tryUrls) {
        if (signal.aborted) break;
        try {
          downloaded = await downloadAndUnpackRom(url, cand.platform, title, signal);
          break;
        } catch {
          // Try next variant
        }
      }

      // Fallback 1: Direct Russian indexed ROM packs
      if (!downloaded && !signal.aborted) {
        const cleanTitle = title.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
        const directHits = await searchIndexedDirectRoms({
          q: cleanTitle,
          platform: cand.platform,
          rusOnly: preferRussian,
        }).catch(() => [] as InternetGameEntry[]);
        for (const hit of directHits.slice(0, 2)) {
          if (!hit.romUrl || signal.aborted) continue;
          try {
            downloaded = await downloadAndUnpackRom(hit.romUrl, cand.platform, title, signal);
            break;
          } catch {
            // Try next
          }
        }
      }

      // Fallback 2: Archive.org
      if (!downloaded && !signal.aborted) {
        const cleanTitle = title.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
        const arcHits = await searchArchiveOrgUniversal({
          q: cleanTitle,
          platform: cand.platform,
          rusOnly: false,
        }).catch(() => [] as InternetGameEntry[]);
        for (const hit of arcHits.slice(0, 2)) {
          if (!hit.archiveIdentifier || signal.aborted) continue;
          try {
            const resolved = await resolveArchiveRomFile(hit.archiveIdentifier);
            downloaded = await downloadAndUnpackRom(resolved.romUrl, cand.platform, title, signal);
            break;
          } catch {
            // Try next
          }
        }
      }

      if (downloaded) {
        const ext = (downloaded.fileName.match(/\.[a-z0-9]+$/i)?.[0] || DEFAULT_EXT_BY_PLATFORM[cand.platform]).toLowerCase();
        const stem = sanitizeFileStem(downloaded.fileName.replace(/\.[a-z0-9]+$/i, ''), sanitizeFileStem(title));
        const safeFileName = `${stem}${ext}`;
        const destPath = path.join(platDir, safeFileName);
        if (isInsideDir(destPath, platDir)) {
          await fs.writeFile(destPath, downloaded.bytes);
          romRel = `./roms/${cand.platform}/${safeFileName}`;
          romFileName = safeFileName;
          sizeKb = Math.max(1, Math.round(downloaded.bytes.byteLength / 1024));
          crc32 = computeCrc32(downloaded.bytes);
          activeStatus.downloadedRoms++;
        }
      } else if (!signal.aborted) {
        activeStatus.failed++;
        pushError(`ROM не найден: «${title}» (${cand.platform})`);
      }
    }

    gamesMap.set(key, {
      id: `pack-${slug}`,
      platform: cand.platform,
      platformLabel: SERVER_PLATFORM_LABELS[cand.platform] || cand.platform.toUpperCase(),
      title,
      description,
      developer,
      year,
      genre,
      players,
      coverUrl: localCover,
      screenshots: localShots.length > 0 ? localShots : localCover ? [localCover] : [],
      romUrl: romRel,
      romFileName,
      sizeKb,
      crc32,
      popRank: cand.popRank ?? existing?.popRank,
      bestRank: cand.bestRank ?? existing?.bestRank,
      emulandPath: cand.entry.emulandPath,
      source: 'emuland-pack',
    });

    flushCounter++;
    if (flushCounter >= 5) {
      flushCounter = 0;
      await writePackManifests(outputDir, platforms, gamesMap, createdAt);
    }
  };

  const worker = async () => {
    while (cursor < candidates.length && !signal.aborted) {
      const idx = cursor++;
      const cand = candidates[idx];
      try {
        await processCandidate(cand);
      } catch (err) {
        activeStatus.failed++;
        pushError(`«${cand.entry.title}»: ${err instanceof Error ? err.message : 'ошибка'}`);
      } finally {
        activeStatus.done++;
        emit();
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, candidates.length)) }, () => worker()));

  activeStatus.phase = 'saving';
  activeStatus.currentTitle = 'Сохранение retrobox-catalog.json и gamelist.xml...';
  emit();

  await writePackManifests(outputDir, platforms, gamesMap, createdAt);

  activeStatus.running = false;
  activeStatus.phase = signal.aborted ? 'stopped' : 'done';
  activeStatus.currentTitle = signal.aborted
    ? `Остановлено. Сохранено игр: ${gamesMap.size}`
    : `Готово! Сохранено игр: ${gamesMap.size}`;
  activeStatus.finishedAt = Date.now();
  emit();
  return getPackExportStatus();
}

export function startPackExport(opts: PackExportOptions): { started: boolean; status: PackExportStatus } {
  if (activeStatus.running) {
    return { started: false, status: getPackExportStatus() };
  }
  const ctrl = new AbortController();
  activeAbortController = ctrl;
  activeJobPromise = runPackExportInternal(opts, ctrl.signal).catch((err) => {
    activeStatus.running = false;
    activeStatus.phase = 'error';
    activeStatus.errorMessage = err instanceof Error ? err.message : 'Ошибка выгрузки пака';
    activeStatus.finishedAt = Date.now();
    opts.onProgress?.(getPackExportStatus());
    return getPackExportStatus();
  }).finally(() => {
    activeAbortController = null;
    activeJobPromise = null;
  });
  return { started: true, status: getPackExportStatus() };
}

export async function waitForPackExport(): Promise<PackExportStatus> {
  if (activeJobPromise) return activeJobPromise;
  return getPackExportStatus();
}
