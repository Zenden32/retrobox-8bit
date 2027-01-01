import { dedupeImageUrls, mergeScreenshotLists } from './imageDedupe';
import crypto from 'crypto';
import fs from 'fs/promises';
import { existsSync, createReadStream } from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { unzipSync } from 'fflate';
import {
  computeCrc32,
  detectServerPlatform,
  isSafePublicUrl,
  searchArchiveOrgUniversal,
  searchEmuRussiaCatalog,
  SERVER_PLATFORM_LABELS,
  stripHtmlTags,
  type ServerPlatformId,
} from './parsers.ts';
import {
  fetchEmuLandGameDetails,
  getEmuLandFetchHeaders,
  searchEmuLandGames,
} from './emuLand.ts';
import {
  extractRomFrom7zBuffer,
  is7zBytes,
  pickBestRomEntryKey,
} from './archive7z.ts';
import {
  analyzeReleaseTags,
  deduplicateCatalogItems,
  getCanonicalGameKey,
  scoreCatalogCandidate,
  sortCatalogEntries,
  type CatalogSortMode,
  type CatalogVariantRef,
} from '../src/emulator/catalogIdentity.ts';
import {
  isWeakCatalogDescription,
  lookupBuiltinCatalogInfo,
  resolveCatalogBaseline,
  translateGenreToRussian,
} from '../src/emulator/retroCatalogDb.ts';

const execFileAsync = promisify(execFile);

const SUPPORTED_ROM_EXTS = new Set([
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
  '.zip',
  '.7z',
]);

const UNPACKED_ROM_EXTS = new Set([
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
]);

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']);

const CACHE_ROOT = path.resolve(process.cwd(), '.retrobox-cache');
const THUMBS_DIR = path.join(CACHE_ROOT, 'thumbs');
const ROMS_CACHE_DIR = path.join(CACHE_ROOT, 'roms');
const FOLDERS_JSON = path.join(CACHE_ROOT, 'folders.json');
const GAMES_JSON = path.join(CACHE_ROOT, 'games-index.json');
const ROM_CACHE_JSON = path.join(CACHE_ROOT, 'rom-cache.json');

export interface RegisteredFolder {
  id: string;
  path: string;
  label: string;
  defaultPlatform: ServerPlatformId | 'auto';
  addedAt: number;
  lastScanAt: number;
  totalGames: number;
  matchedArtCount: number;
  scanning: boolean;
  error?: string;
}

export interface LocalIndexedGame {
  id: string;
  folderId: string;
  filePath: string;
  relativePath: string;
  subfolder: string;
  fileName: string;
  title: string;
  searchTitle: string;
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
  mapperInfo?: string;
  crc32?: string;
  metaStatus: 'basic' | 'enriched';
  enrichedAt?: number;
}

export interface ScanProgressState {
  scanning: boolean;
  folderId: string | null;
  folderLabel: string;
  scannedDirs: number;
  foundGames: number;
  matchedLocalArt: number;
  enrichingBatch: boolean;
  enrichDone: number;
  enrichTotal: number;
  lastError: string | null;
}

export interface CachedOnlineRomMeta {
  cacheKey: string;
  diskFile: string;
  fileName: string;
  title: string;
  platform: ServerPlatformId;
  platformLabel: string;
  mapperId: number;
  prgSizeKb: number;
  chrSizeKb: number;
  mirroring: string;
  hasBattery: boolean;
  crc32: string;
  sizeKb: number;
  description?: string;
  coverUrl?: string | null;
  screenshots?: string[];
  cachedAt: number;
}

const LIBRETRO_SYSTEM_MAP: Partial<Record<ServerPlatformId, string>> = {
  nes: 'Nintendo - Nintendo Entertainment System',
  md: 'Sega - Mega Drive - Genesis',
  sms: 'Sega - Master System - Mark III',
  snes: 'Nintendo - Super Nintendo Entertainment System',
  gb: 'Nintendo - Game Boy',
  gbc: 'Nintendo - Game Boy Color',
  gba: 'Nintendo - Game Boy Advance',
};

let initialized = false;
let folders: RegisteredFolder[] = [];
let gamesList: LocalIndexedGame[] = [];
const gamesById = new Map<string, LocalIndexedGame>();
let romCacheMap = new Map<string, CachedOnlineRomMeta>();
let persistTimer: NodeJS.Timeout | null = null;
let romCachePersistTimer: NodeJS.Timeout | null = null;

const scanStatus: ScanProgressState = {
  scanning: false,
  folderId: null,
  folderLabel: '',
  scannedDirs: 0,
  foundGames: 0,
  matchedLocalArt: 0,
  enrichingBatch: false,
  enrichDone: 0,
  enrichTotal: 0,
  lastError: null,
};

function sha1(text: string): string {
  return crypto.createHash('sha1').update(text).digest('hex');
}

function normalizePathKey(p: string): string {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function isPathInsideDir(targetPath: string, rootDir: string): boolean {
  const resolvedTarget = path.resolve(targetPath);
  const resolvedRoot = path.resolve(rootDir);
  if (process.platform === 'win32') {
    const tLow = resolvedTarget.toLowerCase();
    const rLow = resolvedRoot.toLowerCase();
    if (tLow === rLow) return true;
    const prefix = rLow.endsWith(path.sep) ? rLow : rLow + path.sep;
    return tLow.startsWith(prefix);
  }
  const rel = path.relative(resolvedRoot, resolvedTarget);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function isPathInRegisteredFolders(targetPath: string): boolean {
  return folders.some((f) => isPathInsideDir(targetPath, f.path));
}

const FORBIDDEN_WINDOWS_PATHS = new Set([
  'c:\\windows',
  'c:\\program files',
  'c:\\program files (x86)',
  'c:\\programdata',
  'c:\\users',
  'c:\\system volume information',
  'c:\\$recycle.bin',
]);

const FORBIDDEN_POSIX_PATHS = new Set([
  '/etc',
  '/usr',
  '/bin',
  '/sbin',
  '/lib',
  '/boot',
  '/dev',
  '/proc',
  '/sys',
  '/var',
  '/root',
  '/home',
  '/users',
]);

export function isForbiddenLocalFolderPath(rawPath: string): boolean {
  const trimmed = String(rawPath || '').trim().replace(/^["']|["']$/g, '');
  if (!trimmed) return true;
  const resolved = path.resolve(trimmed);
  if (resolved === path.parse(resolved).root) return true;
  const winNormalized = trimmed.replace(/\//g, '\\').toLowerCase().replace(/\\+$/, '');
  if (/^[a-z]:$/.test(winNormalized)) return true;
  if (FORBIDDEN_WINDOWS_PATHS.has(winNormalized)) return true;
  const posixNormalized = resolved.replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '');
  if (FORBIDDEN_POSIX_PATHS.has(posixNormalized)) return true;
  if (trimmed.startsWith('/')) {
    const rawPosix = trimmed.replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '');
    if (rawPosix === '' || FORBIDDEN_POSIX_PATHS.has(rawPosix)) return true;
  }
  return false;
}

async function ensureCacheDirs(): Promise<void> {
  await fs.mkdir(CACHE_ROOT, { recursive: true });
  await fs.mkdir(THUMBS_DIR, { recursive: true });
  await fs.mkdir(ROMS_CACHE_DIR, { recursive: true });
}

export async function initLocalLibrary(): Promise<void> {
  if (initialized) return;
  initialized = true;
  await ensureCacheDirs();

  try {
    const rawFolders = await fs.readFile(FOLDERS_JSON, 'utf-8');
    const parsed = JSON.parse(rawFolders);
    if (Array.isArray(parsed)) {
      folders = parsed.map((f) => ({ ...f, scanning: false }));
    }
  } catch {
    folders = [];
  }

  // Auto-register a mounted ROM directory (Docker / VPS: /roms, or custom ROM_DIR)
  const autoRomDir = (process.env.ROM_DIR || '/roms').trim();
  if (autoRomDir && existsSync(autoRomDir)) {
    try {
      const stat = await fs.stat(autoRomDir);
      if (stat.isDirectory()) {
        const key = normalizePathKey(path.resolve(autoRomDir));
        if (!folders.some((f) => normalizePathKey(f.path) === key)) {
          await addOrScanLocalFolder(autoRomDir, 'auto');
        }
      }
    } catch {
      // Ignore auto-registration errors
    }
  }

  try {
    const rawGames = await fs.readFile(GAMES_JSON, 'utf-8');
    const parsed = JSON.parse(rawGames);
    if (Array.isArray(parsed)) {
      gamesList = parsed;
      gamesById.clear();
      for (const g of gamesList) {
        gamesById.set(g.id, g);
      }
    }
  } catch {
    gamesList = [];
  }

  try {
    const rawRomCache = await fs.readFile(ROM_CACHE_JSON, 'utf-8');
    const parsed = JSON.parse(rawRomCache);
    if (Array.isArray(parsed)) {
      romCacheMap = new Map();
      let dirty = false;
      for (const item of parsed as CachedOnlineRomMeta[]) {
        const diskPath = path.join(ROMS_CACHE_DIR, path.basename(item.diskFile || ''));
        if (!isValidCachedRomMeta(item) || !existsSync(diskPath)) {
          dirty = true;
          if (item.diskFile && existsSync(diskPath)) {
            await fs.unlink(diskPath).catch(() => {});
          }
          continue;
        }
        try {
          const headBuf = await fs.readFile(diskPath);
          if (isHtmlPayloadBytes(new Uint8Array(headBuf))) {
            dirty = true;
            await fs.unlink(diskPath).catch(() => {});
            continue;
          }
        } catch {
          dirty = true;
          continue;
        }
        romCacheMap.set(item.cacheKey, item);
      }
      if (dirty) {
        await fs.writeFile(ROM_CACHE_JSON, JSON.stringify([...romCacheMap.values()], null, 2), 'utf-8').catch(() => {});
      }
    }
  } catch {
    romCacheMap = new Map();
  }
}

function schedulePersistLibrary(): void {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void persistLibraryNow();
  }, 500);
}

async function persistLibraryNow(): Promise<void> {
  await ensureCacheDirs();
  await fs.writeFile(FOLDERS_JSON, JSON.stringify(folders, null, 2), 'utf-8');
  await fs.writeFile(GAMES_JSON, JSON.stringify(gamesList), 'utf-8');
}

function schedulePersistRomCache(): void {
  if (romCachePersistTimer) clearTimeout(romCachePersistTimer);
  romCachePersistTimer = setTimeout(() => {
    romCachePersistTimer = null;
    void (async () => {
      await ensureCacheDirs();
      await fs.writeFile(ROM_CACHE_JSON, JSON.stringify([...romCacheMap.values()], null, 2), 'utf-8');
    })();
  }, 300);
}

export function cleanNoIntroDisplayTitle(fileName: string): { displayTitle: string; searchTitle: string } {
  const withoutExt = fileName
    .replace(/\.(nes|zip|7z|unf|fc|fds|md|bin|gen|smd|sms|gg|sfc|smc|fig|swc|gb|gbc|gba)$/i, '')
    .replace(/_/g, ' ')
    .trim();

  // Keep Russian translation badge cleanly if present, strip dump flags for display
  const isRus = /\[T[\+\-]Rus|\(Rus\)|\bRus\b|рус/i.test(withoutExt);
  let search = withoutExt
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s*,\s*(The|A|An)\b/i, (_m, art: string) => ` ${art}`)
    .replace(/\s+/g, ' ')
    .trim();

  // Move trailing " The" if we just moved ", The"
  const articleMove = withoutExt
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .trim()
    .match(/^(.+?),\s*(The|A|An)$/i);
  if (articleMove) {
    search = `${articleMove[2]} ${articleMove[1]}`.replace(/\s+/g, ' ').trim();
  }

  let display = search || withoutExt;
  if (isRus && !/\(RU\)/i.test(display)) {
    display = `${display} (RU)`;
  }

  return {
    displayTitle: display || fileName,
    searchTitle: search || display || fileName,
  };
}

function normalizeMatchKey(name: string): string {
  return name
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[^a-zA-Z0-9а-яА-ЯёЁ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function normalizeExactStem(name: string): string {
  return name
    .replace(/\.[a-z0-9]+$/i, '')
    .trim()
    .toLowerCase();
}

function toLocalImageUrl(absImagePath: string): string {
  return `/api/local-folders/image?path=${encodeURIComponent(absImagePath)}`;
}

function scoreImageRole(imgPath: string): number {
  const low = imgPath.toLowerCase();
  if (/box|cover|front|cart/i.test(low)) return 0;
  if (/title/i.test(low)) return 1;
  if (/snap|screen|shot|ingame/i.test(low)) return 2;
  return 3;
}

function parseSimpleGamelistXml(xmlText: string, xmlDir: string): Map<string, {
  name?: string;
  desc?: string;
  image?: string;
  developer?: string;
  year?: string;
  genre?: string;
  players?: string;
}> {
  const map = new Map<string, {
    name?: string;
    desc?: string;
    image?: string;
    developer?: string;
    year?: string;
    genre?: string;
    players?: string;
  }>();
  const extract = (block: string, tag: string) => {
    const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
    if (!m) return '';
    return stripHtmlTags(m[1].replace(/<!\[CDATA\[([\s\\S]*?)\]\]>/g, '$1'));
  };

  for (const match of xmlText.matchAll(/<game\b[^>]*>([\s\S]*?)<\/game>/gi)) {
    const block = match[1];
    const relPath = extract(block, 'path');
    if (!relPath) continue;
    const romFile = path.basename(relPath.replace(/\\/g, '/'));
    const key = romFile.toLowerCase();
    const rawImg = extract(block, 'image') || extract(block, 'thumbnail');
    const resolvedImg = rawImg ? path.resolve(xmlDir, rawImg.replace(/\\/g, path.sep)) : undefined;
    const rawDate = extract(block, 'releasedate');
    const yearMatch = rawDate.match(/^(\d{4})/);
    map.set(key, {
      name: extract(block, 'name') || undefined,
      desc: extract(block, 'desc') || undefined,
      image: resolvedImg,
      developer: extract(block, 'developer') || extract(block, 'publisher') || undefined,
      year: yearMatch?.[1] || undefined,
      genre: extract(block, 'genre') || undefined,
      players: extract(block, 'players') || undefined,
    });
  }
  return map;
}

export function getRegisteredFolders(): RegisteredFolder[] {
  return folders;
}

export function getAllLocalIndexedGames(): LocalIndexedGame[] {
  return gamesList;
}

export function getLocalFoldersById(): Map<string, RegisteredFolder> {
  return new Map(folders.map((f) => [f.id, f]));
}

export function getScanStatus(): ScanProgressState {
  return { ...scanStatus };
}

export async function pickLocalFolderWin32(): Promise<{
  supported: boolean;
  path: string | null;
  cancelled?: boolean;
}> {
  if (process.platform !== 'win32') {
    return { supported: false, path: null };
  }
  const psScript = [
    'Add-Type -AssemblyName System.Windows.Forms',
    '$dlg = New-Object System.Windows.Forms.FolderBrowserDialog',
    '$dlg.Description = "Select folder with retro games (ROM / ZIP / 7Z)"',
    '$dlg.ShowNewFolderButton = $false',
    '$res = $dlg.ShowDialog()',
    'if ($res -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dlg.SelectedPath }',
  ].join('; ');

  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-STA', '-WindowStyle', 'Hidden', '-Command', psScript],
      { timeout: 120000 }
    );
    const chosen = stdout.trim();
    if (!chosen) return { supported: true, path: null, cancelled: true };
    return { supported: true, path: chosen };
  } catch {
    return { supported: true, path: null, cancelled: true };
  }
}

export async function addOrScanLocalFolder(
  rawPath: string,
  defaultPlatform: ServerPlatformId | 'auto' = 'auto'
): Promise<RegisteredFolder> {
  await initLocalLibrary();
  const cleanPath = path.resolve(rawPath.trim().replace(/^["']|["']$/g, ''));
  if (!cleanPath) {
    throw new Error('Укажите путь к папке с играми.');
  }
  if (isForbiddenLocalFolderPath(cleanPath)) {
    throw new Error('Нельзя добавить корневую или системную папку — выберите папку с играми.');
  }

  let stat;
  try {
    stat = await fs.stat(cleanPath);
  } catch {
    throw new Error(`Папка не найдена: ${cleanPath}`);
  }
  if (!stat.isDirectory()) {
    throw new Error(`Указанный путь не является папкой: ${cleanPath}`);
  }

  const key = normalizePathKey(cleanPath);
  let folder = folders.find((f) => normalizePathKey(f.path) === key);
  if (!folder) {
    folder = {
      id: `fld-${sha1(key).slice(0, 10)}`,
      path: cleanPath,
      label: path.basename(cleanPath) || cleanPath,
      defaultPlatform,
      addedAt: Date.now(),
      lastScanAt: 0,
      totalGames: 0,
      matchedArtCount: 0,
      scanning: true,
    };
    folders = [folder, ...folders];
  } else {
    folder.defaultPlatform = defaultPlatform;
    folder.scanning = true;
    folder.error = undefined;
  }

  await persistLibraryNow();
  void runFolderScanJob(folder.id);
  return folder;
}

export async function rescanLocalFolder(folderId: string): Promise<RegisteredFolder> {
  await initLocalLibrary();
  const folder = folders.find((f) => f.id === folderId);
  if (!folder) {
    throw new Error('Папка не найдена в списке.');
  }
  folder.scanning = true;
  folder.error = undefined;
  await persistLibraryNow();
  void runFolderScanJob(folder.id);
  return folder;
}

export async function removeLocalFolder(folderId: string): Promise<void> {
  await initLocalLibrary();
  folders = folders.filter((f) => f.id !== folderId);
  gamesList = gamesList.filter((g) => g.folderId !== folderId);
  gamesById.clear();
  for (const g of gamesList) {
    gamesById.set(g.id, g);
  }
  await persistLibraryNow();
}

async function runFolderScanJob(folderId: string): Promise<void> {
  const folder = folders.find((f) => f.id === folderId);
  if (!folder) return;

  scanStatus.scanning = true;
  scanStatus.folderId = folder.id;
  scanStatus.folderLabel = folder.label;
  scanStatus.scannedDirs = 0;
  scanStatus.foundGames = 0;
  scanStatus.matchedLocalArt = 0;
  scanStatus.lastError = null;

  try {
    const romFiles: Array<{
      absPath: string;
      relPath: string;
      subfolder: string;
      fileName: string;
      ext: string;
      sizeKb: number;
    }> = [];
    const exactImageMap = new Map<string, string[]>();
    const normImageMap = new Map<string, string[]>();
    const gamelistMeta = new Map<string, ReturnType<typeof parseSimpleGamelistXml> extends Map<string, infer V> ? V : never>();

    const dirQueue: string[] = [folder.path];
    let dirCounter = 0;

    while (dirQueue.length > 0) {
      const currentDir = dirQueue.shift()!;
      scanStatus.scannedDirs++;
      dirCounter++;
      if (dirCounter % 80 === 0) {
        await new Promise<void>((resolve) => setImmediate(resolve));
      }

      let entries;
      try {
        entries = await fs.readdir(currentDir, { withFileTypes: true });
      } catch {
        continue;
      }

      for (const ent of entries) {
        if (ent.name.startsWith('.')) continue;
        const full = path.join(currentDir, ent.name);
        if (ent.isDirectory()) {
          dirQueue.push(full);
          continue;
        }
        if (!ent.isFile()) continue;

        const lowerName = ent.name.toLowerCase();
        const ext = path.extname(lowerName);

        if (lowerName === 'gamelist.xml') {
          try {
            const xml = await fs.readFile(full, 'utf-8');
            const parsedMap = parseSimpleGamelistXml(xml, currentDir);
            for (const [k, v] of parsedMap.entries()) {
              gamelistMeta.set(k, v);
            }
          } catch {
            // Ignore malformed gamelist.xml
          }
          continue;
        }

        if (IMAGE_EXTS.has(ext)) {
          const exact = normalizeExactStem(ent.name);
          const norm = normalizeMatchKey(ent.name);
          if (exact) {
            const arr = exactImageMap.get(exact) || [];
            if (arr.length < 4) arr.push(full);
            exactImageMap.set(exact, arr);
          }
          if (norm) {
            const arr = normImageMap.get(norm) || [];
            if (arr.length < 4) arr.push(full);
            normImageMap.set(norm, arr);
          }
          continue;
        }

        if (SUPPORTED_ROM_EXTS.has(ext)) {
          let sizeKb = 32;
          try {
            const st = await fs.stat(full);
            sizeKb = Math.max(1, Math.round(st.size / 1024));
          } catch {
            // Keep estimate
          }
          const relPath = path.relative(folder.path, full);
          const relDir = path.dirname(relPath);
          const subfolder = relDir === '.' ? '' : relDir;
          romFiles.push({
            absPath: full,
            relPath,
            subfolder,
            fileName: ent.name,
            ext,
            sizeKb,
          });
          scanStatus.foundGames = romFiles.length;
        }
      }
    }

    // Preserve previously enriched metadata for unchanged file paths
    const prevByPath = new Map<string, LocalIndexedGame>();
    for (const old of gamesList) {
      if (old.folderId === folder.id) {
        prevByPath.set(normalizePathKey(old.filePath), old);
      }
    }

    const scannedGames: LocalIndexedGame[] = [];
    let matchedArtCount = 0;

    for (let i = 0; i < romFiles.length; i++) {
      if (i % 600 === 0) {
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
      const rf = romFiles[i];
      const pathKey = normalizePathKey(rf.absPath);
      const prev = prevByPath.get(pathKey);

      const folderDefault: ServerPlatformId =
        folder.defaultPlatform && folder.defaultPlatform !== 'auto'
          ? folder.defaultPlatform
          : detectServerPlatform(folder.path, 'nes');

      // Note: .bin files in a Dendy/NES folder or Mega Drive folder should respect folder path hints
      let plat: ServerPlatformId = detectServerPlatform(`${rf.fileName} ${rf.relPath}`, folderDefault);
      if (rf.ext === '.zip' || rf.ext === '.7z') {
        plat = detectServerPlatform(`${rf.fileName} ${rf.relPath} ${folder.path}`, folderDefault);
      }

      const { displayTitle, searchTitle } = cleanNoIntroDisplayTitle(rf.fileName);
      const gl = gamelistMeta.get(rf.fileName.toLowerCase());

      // Match local images
      const stem = normalizeExactStem(rf.fileName);
      const norm = normalizeMatchKey(rf.fileName);
      const candidatesRaw = [
        ...(gl?.image && existsSync(gl.image) ? [gl.image] : []),
        ...(exactImageMap.get(stem) || []),
        ...(normImageMap.get(norm) || []),
      ];
      const uniquePaths: string[] = [];
      const seenImg = new Set<string>();
      for (const p of candidatesRaw) {
        const k = normalizePathKey(p);
        if (!seenImg.has(k)) {
          seenImg.add(k);
          uniquePaths.push(p);
        }
      }
      uniquePaths.sort((a, b) => scoreImageRole(a) - scoreImageRole(b));
      const localUrls = uniquePaths.slice(0, 3).map(toLocalImageUrl);

      const mergedScreenshots = prev && prev.screenshots.length > 0
        ? mergeScreenshotLists(prev.screenshots, localUrls, 4).screenshots
        : dedupeImageUrls(localUrls).slice(0, 4);
      const mergedCover = prev?.coverUrl || localUrls[0] || null;
      if (mergedCover) matchedArtCount++;

      const baseline = resolveCatalogBaseline({
        platform: plat,
        fileName: rf.fileName,
        title: gl?.name || displayTitle,
        sizeLabel: `${rf.sizeKb} КБ`,
        crc32: prev?.crc32,
      });

      const richExisting = prev && prev.metaStatus === 'enriched';
      const hasRichGamelistDesc = Boolean(gl?.desc && !isWeakCatalogDescription(gl.desc));
      const resolvedGenre = gl?.genre
        ? translateGenreToRussian(gl.genre, plat)
        : baseline.genre;
      const resolvedYear =
        gl?.year && gl.year !== 'Архив' && gl.year !== 'Классика'
          ? gl.year
          : baseline.year;
      const resolvedDeveloper =
        gl?.developer && gl.developer !== 'Локальная коллекция'
          ? gl.developer
          : baseline.developer;
      const resolvedDescription = hasRichGamelistDesc
        ? gl!.desc!
        : baseline.description;

      scannedGames.push({
        id: prev?.id || `loc-${sha1(pathKey).slice(0, 14)}`,
        folderId: folder.id,
        filePath: rf.absPath,
        relativePath: rf.relPath,
        subfolder: rf.subfolder,
        fileName: rf.fileName,
        title: richExisting ? prev.title : gl?.name || displayTitle,
        searchTitle: baseline.matchedBuiltin ? baseline.canonicalTitle : searchTitle,
        platform: plat,
        platformLabel: SERVER_PLATFORM_LABELS[plat],
        sizeKb: rf.sizeKb,
        ext: rf.ext,
        coverUrl: mergedCover,
        screenshots: mergedScreenshots,
        description:
          richExisting && !isWeakCatalogDescription(prev.description)
            ? prev.description
            : resolvedDescription,
        developer: richExisting ? prev.developer : resolvedDeveloper,
        year: richExisting ? prev.year : resolvedYear,
        genre: richExisting ? translateGenreToRussian(prev.genre, plat) : resolvedGenre,
        players: richExisting ? prev.players : gl?.players || baseline.players,
        mapperInfo: prev?.mapperInfo,
        crc32: prev?.crc32,
        metaStatus: prev?.metaStatus || ((hasRichGamelistDesc && mergedCover) ? 'enriched' : 'basic'),
        enrichedAt: prev?.enrichedAt,
      });
    }

    scanStatus.matchedLocalArt = matchedArtCount;
    gamesList = [...gamesList.filter((g) => g.folderId !== folder.id), ...scannedGames];
    gamesById.clear();
    for (const g of gamesList) {
      gamesById.set(g.id, g);
    }

    folder.totalGames = scannedGames.length;
    folder.matchedArtCount = matchedArtCount;
    folder.lastScanAt = Date.now();
    folder.scanning = false;
    folder.error = undefined;

    await persistLibraryNow();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Ошибка сканирования папки';
    folder.scanning = false;
    folder.error = msg;
    scanStatus.lastError = msg;
    await persistLibraryNow();
  } finally {
    scanStatus.scanning = false;
  }
}

export type LocalGameResultItem = LocalIndexedGame & {
  canonicalKey: string;
  variants?: CatalogVariantRef[];
  duplicateCount?: number;
};

export function queryLocalGames(params: {
  folderId?: string;
  platform?: string;
  subfolder?: string;
  genre?: string;
  ids?: string[];
  canonicalKeys?: string[];
  recentMap?: Record<string, number>;
  q?: string;
  onlyWithArt?: boolean;
  sort?: CatalogSortMode;
  dedupe?: boolean;
  page?: number;
  pageSize?: number;
}): {
  total: number;
  rawTotal: number;
  page: number;
  pageSize: number;
  totalPages: number;
  items: LocalGameResultItem[];
  subfolders: Array<{ name: string; count: number }>;
  genres: Array<{ name: string; count: number }>;
  platformCounts: Record<string, number>;
} {
  const folderId = (params.folderId || '').trim();
  const platform = (params.platform || 'all').trim().toLowerCase();
  const subfolder = (params.subfolder || '').trim();
  const genre = (params.genre || 'all').trim().toLowerCase();
  const idSet = params.ids && params.ids.length > 0 ? new Set(params.ids) : null;
  const canonicalKeySet =
    params.canonicalKeys && params.canonicalKeys.length > 0
      ? new Set(params.canonicalKeys.map((k) => k.replace(/^can:/, '')))
      : null;
  const recentMap = params.recentMap || {};
  const qLower = (params.q || '').trim().toLowerCase();
  const onlyWithArt = Boolean(params.onlyWithArt);
  const sortMode: CatalogSortMode = params.sort || 'default';
  const dedupe = params.dedupe !== false;
  const pageSize = Math.max(12, Math.min(120, Number(params.pageSize || 48)));
  const page = Math.max(1, Number(params.page || 1));

  const subfolderMap = new Map<string, number>();
  const genreMap = new Map<string, number>();
  const prePlatform: LocalIndexedGame[] = [];

  for (const g of gamesList) {
    if (folderId && folderId !== 'all' && g.folderId !== folderId) continue;

    if (g.subfolder) {
      const topSub = g.subfolder.split(path.sep)[0] || g.subfolder;
      subfolderMap.set(topSub, (subfolderMap.get(topSub) || 0) + 1);
    }
    const cleanGenre = (g.genre || '').trim();
    if (cleanGenre && cleanGenre !== 'Ретро-картридж') {
      genreMap.set(cleanGenre, (genreMap.get(cleanGenre) || 0) + 1);
    }

    if (idSet || canonicalKeySet) {
      const canKey = getCanonicalGameKey(g.platform, g.title || g.fileName);
      const hitId = Boolean(idSet?.has(g.id));
      const hitCan = Boolean(canonicalKeySet?.has(canKey));
      if (!hitId && !hitCan) continue;
    }

    if (subfolder && subfolder !== 'all') {
      const topSub = g.subfolder.split(path.sep)[0] || g.subfolder;
      if (topSub !== subfolder && g.subfolder !== subfolder) continue;
    }
    if (genre && genre !== 'all') {
      if (!cleanGenre.toLowerCase().includes(genre)) continue;
    }
    if (onlyWithArt && !g.coverUrl) continue;
    if (qLower) {
      const hay = `${g.title} ${g.fileName} ${g.relativePath} ${g.description} ${cleanGenre}`.toLowerCase();
      if (!hay.includes(qLower)) continue;
    }
    prePlatform.push(g);
  }

  const folderLabelMap = new Map(folders.map((f) => [f.id, f.label]));
  const deduped = deduplicateCatalogItems(prePlatform, {
    enabled: dedupe,
    preferRussian: true,
    getScore: (g) =>
      scoreCatalogCandidate({
        title: g.title,
        fileName: g.fileName,
        genre: g.genre,
        description: g.description,
        hasCover: Boolean(g.coverUrl),
        hasDirectRom: true,
        isCached: g.metaStatus === 'enriched',
        sourcePriority: g.metaStatus === 'enriched' ? 35 : 0,
        preferRussian: true,
      }),
    toVariant: (g): CatalogVariantRef => {
      const tags = analyzeReleaseTags(g.fileName, g.title);
      return {
        id: g.id,
        label: g.fileName,
        sizeLabel: `${g.sizeKb} КБ`,
        group: `Папка · ${folderLabelMap.get(g.folderId) || 'Локальная'}`,
        isRussian: tags.isRussian,
        fileName: g.fileName,
        crc32: g.crc32,
        sourceType: 'local',
        sourceId: g.folderId,
      };
    },
    mergeRichFields: (primary, cand) => {
      const { screenshots: mergedShots, usedEmuLand } = mergeScreenshotLists(
        primary.screenshots || [],
        cand.screenshots || [],
        5
      );
      const baseCover = primary.coverUrl || cand.coverUrl || mergedShots[0] || null;
      const isPrimaryPlaceholder = /Нажмите «Обновить инфо|Локальный картридж/i.test(primary.description);
      const isCandRich = cand.metaStatus === 'enriched' || (!/Нажмите «Обновить инфо|Локальный картридж/i.test(cand.description) && cand.description.length > primary.description.length);
      return {
        ...primary,
        coverUrl: usedEmuLand ? mergedShots[0] || baseCover : baseCover,
        screenshots: mergedShots,
        description: isPrimaryPlaceholder && isCandRich ? cand.description : primary.description,
        developer:
          primary.developer === 'Локальная коллекция' && cand.developer !== 'Локальная коллекция'
            ? cand.developer
            : primary.developer,
        year: primary.year === 'Архив' && cand.year !== 'Архив' ? cand.year : primary.year,
        genre:
          primary.genre === primary.platformLabel && cand.genre !== cand.platformLabel
            ? cand.genre
            : primary.genre,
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
    platform === 'all'
      ? prePlatform.length
      : prePlatform.filter((g) => g.platform === platform).length;

  let matched =
    platform === 'all'
      ? deduped.items
      : deduped.items.filter((g) => g.platform === platform);

  if (sortMode === 'default') {
    matched = [...matched].sort((a, b) => {
      if (!qLower) {
        const artDiff = Number(Boolean(b.coverUrl)) - Number(Boolean(a.coverUrl));
        if (artDiff !== 0) return artDiff;
      }
      return a.title.localeCompare(b.title, 'ru', { sensitivity: 'base' });
    });
  } else {
    matched = sortCatalogEntries(matched, sortMode, {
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
  const items = matched.slice(start, start + pageSize);

  const subfolders = [...subfolderMap.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ru'))
    .slice(0, 60);

  const genres = [...genreMap.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ru'))
    .slice(0, 30);

  return {
    total,
    rawTotal,
    page: safePage,
    pageSize,
    totalPages,
    items,
    subfolders,
    genres,
    platformCounts,
  };
}

export async function readLocalGameRom(gameId: string): Promise<{
  game: LocalIndexedGame;
  fileName: string;
  romBytes: Uint8Array;
  embeddedDescription?: string;
  embeddedCoverDataUrl?: string;
}> {
  await initLocalLibrary();
  const game = gamesById.get(gameId);
  if (!game) {
    throw new Error('Игра не найдена в индексе локальных папок.');
  }
  const folder = folders.find((f) => f.id === game.folderId);
  if (!folder || !isPathInsideDir(game.filePath, folder.path)) {
    throw new Error('Доступ к файлу запрещён или папка была удалена.');
  }

  const rawBuf = await fs.readFile(game.filePath);
  const rawBytes = new Uint8Array(rawBuf);

  if (game.ext === '.7z' || is7zBytes(rawBytes)) {
    const unpacked = await extractRomFrom7zBuffer(rawBytes, game.fileName);
    game.crc32 = computeCrc32(unpacked.romBytes);
    if (unpacked.embeddedDescription && game.metaStatus !== 'enriched') {
      game.description = unpacked.embeddedDescription;
    }
    schedulePersistLibrary();

    return {
      game,
      fileName: unpacked.fileName,
      romBytes: unpacked.romBytes,
      embeddedDescription: unpacked.embeddedDescription,
      embeddedCoverDataUrl: unpacked.embeddedCoverDataUrl,
    };
  }

  if (game.ext === '.zip' || (rawBytes.length >= 2 && rawBytes[0] === 0x50 && rawBytes[1] === 0x4b)) {
    const entries = unzipSync(rawBytes);
    const keys = Object.keys(entries).filter((k) => {
      const base = k.split('/').pop() || '';
      return Boolean(base) && !k.includes('__MACOSX/') && !base.startsWith('._');
    });
    const romKey = pickBestRomEntryKey(keys);
    if (!romKey) {
      throw new Error(`Внутри архива «${game.fileName}» не найден поддерживаемый ROM-файл.`);
    }

    let embeddedDescription: string | undefined;
    const txtKey = keys.find((k) => /\.(txt|nfo)$/i.test(k));
    if (txtKey) {
      try {
        embeddedDescription = new TextDecoder('utf-8').decode(entries[txtKey]).trim().slice(0, 800);
      } catch {
        // Ignore
      }
    }

    let embeddedCoverDataUrl: string | undefined;
    const imgKey = keys.find((k) => /\.(png|jpe?g|webp)$/i.test(k));
    if (imgKey && entries[imgKey].length <= 2 * 1024 * 1024) {
      const imgExt = path.extname(imgKey).slice(1).toLowerCase() || 'png';
      const mime = imgExt === 'jpg' || imgExt === 'jpeg' ? 'image/jpeg' : `image/${imgExt}`;
      embeddedCoverDataUrl = `data:${mime};base64,${Buffer.from(entries[imgKey]).toString('base64')}`;
    }

    const romBytes = entries[romKey];
    game.crc32 = computeCrc32(romBytes);
    if (embeddedDescription && game.metaStatus !== 'enriched') {
      game.description = embeddedDescription;
    }
    schedulePersistLibrary();

    return {
      game,
      fileName: path.basename(romKey),
      romBytes,
      embeddedDescription,
      embeddedCoverDataUrl,
    };
  }

  game.crc32 = computeCrc32(rawBytes);
  schedulePersistLibrary();

  return {
    game,
    fileName: game.fileName,
    romBytes: rawBytes,
  };
}

async function downloadAndCacheThumb(remoteUrl: string): Promise<string | null> {
  const safe = isSafePublicUrl(remoteUrl);
  if (!safe) return null;
  await ensureCacheDirs();
  const key = sha1(safe.toString()).slice(0, 24);

  for (const ext of ['.png', '.jpg', '.webp']) {
    const existing = path.join(THUMBS_DIR, `${key}${ext}`);
    if (existsSync(existing)) {
      return `/api/cache/thumb/${key}${ext}`;
    }
  }

  try {
    const isEmuLandHost = /(?:^|\.)emu-land\.net$/i.test(safe.hostname);
    const res = await fetch(safe.toString(), {
      signal: AbortSignal.timeout(7000),
      headers: isEmuLandHost
        ? getEmuLandFetchHeaders()
        : { 'User-Agent': 'RetroBox8Bit-ThumbCache/2.0' },
    });
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.startsWith('image/')) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength < 600 || buf.byteLength > 3 * 1024 * 1024) return null;
    const ext = ct.includes('jpeg') || ct.includes('jpg') ? '.jpg' : ct.includes('webp') ? '.webp' : '.png';
    const fileName = `${key}${ext}`;
    await fs.writeFile(path.join(THUMBS_DIR, fileName), buf);
    return `/api/cache/thumb/${fileName}`;
  } catch {
    return null;
  }
}

function sanitizeLibretroName(name: string): string {
  return name.replace(/[&*/:`<>?\\|"]/g, '_').trim();
}

async function fetchLibretroScreenshots(
  platform: ServerPlatformId,
  rawFileName: string,
  cleanTitle: string,
  extraLibretroNames: string[] = []
): Promise<{ boxartUrl: string | null; screenshots: string[] }> {
  const sysDir = LIBRETRO_SYSTEM_MAP[platform];
  if (!sysDir) return { boxartUrl: null, screenshots: [] };

  const exactStem = rawFileName.replace(/\.[a-z0-9]+$/i, '').trim();
  const candidateNames = [
    ...extraLibretroNames,
    exactStem,
    `${cleanTitle} (USA)`,
    `${cleanTitle} (World)`,
    `${cleanTitle} (Europe)`,
    `${cleanTitle} (Japan)`,
    `${cleanTitle} (USA, Europe)`,
    cleanTitle,
  ].filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx);

  const encodedSys = encodeURIComponent(sysDir);

  // 1. Prioritize Named_Boxarts as official cartridge/box cover art
  for (const name of candidateNames.slice(0, 7)) {
    const encodedName = encodeURIComponent(sanitizeLibretroName(name));
    const boxUrl = `https://thumbnails.libretro.com/${encodedSys}/Named_Boxarts/${encodedName}.png`;
    const cachedBox = await downloadAndCacheThumb(boxUrl);
    if (cachedBox) {
      const snapUrl = `https://thumbnails.libretro.com/${encodedSys}/Named_Snaps/${encodedName}.png`;
      const titleUrl = `https://thumbnails.libretro.com/${encodedSys}/Named_Titles/${encodedName}.png`;
      const [cachedSnap, cachedTitle] = await Promise.all([
        downloadAndCacheThumb(snapUrl),
        downloadAndCacheThumb(titleUrl),
      ]);
      const shots = [cachedBox];
      if (cachedSnap) shots.push(cachedSnap);
      if (cachedTitle) shots.push(cachedTitle);
      return { boxartUrl: cachedBox, screenshots: shots };
    }
  }

  // 2. Fallback to Named_Snaps / Named_Titles if boxart doesn't exist
  for (const name of candidateNames.slice(0, 5)) {
    const encodedName = encodeURIComponent(sanitizeLibretroName(name));
    const snapUrl = `https://thumbnails.libretro.com/${encodedSys}/Named_Snaps/${encodedName}.png`;
    const cachedSnap = await downloadAndCacheThumb(snapUrl);
    if (cachedSnap) {
      const titleUrl = `https://thumbnails.libretro.com/${encodedSys}/Named_Titles/${encodedName}.png`;
      const cachedTitle = await downloadAndCacheThumb(titleUrl);
      const shots = [cachedSnap];
      if (cachedTitle) shots.push(cachedTitle);
      return { boxartUrl: cachedSnap, screenshots: shots };
    }
  }

  return { boxartUrl: null, screenshots: [] };
}

export async function enrichGameMetadataByTitle(params: {
  platform: ServerPlatformId;
  fileName: string;
  searchTitle: string;
  headerTitle?: string;
  sizeKb?: number;
  mapperName?: string;
  crc32?: string;
}): Promise<{
  title?: string;
  canonicalTitle?: string;
  description?: string;
  developer?: string;
  year?: string;
  genre?: string;
  players?: string;
  coverUrl: string | null;
  screenshots: string[];
}> {
  const rawCleanTitle = params.searchTitle.replace(/\(RU\)/gi, '').trim() || params.searchTitle;
  const builtin = lookupBuiltinCatalogInfo({
    platform: params.platform,
    fileName: params.fileName,
    title: rawCleanTitle,
    headerTitle: params.headerTitle,
  });
  const baseline = resolveCatalogBaseline({
    platform: params.platform,
    fileName: params.fileName,
    title: rawCleanTitle,
    headerTitle: params.headerTitle,
    mapperName: params.mapperName,
    sizeLabel: params.sizeKb ? `${params.sizeKb} КБ` : undefined,
    crc32: params.crc32,
  });

  const cleanTitle = builtin?.title || rawCleanTitle;
  const extraLibretroNames = builtin
    ? [builtin.libretroName, `${builtin.title} (USA)`, `${builtin.title} (World)`, `${builtin.title} (Europe)`]
    : params.headerTitle && params.headerTitle.length >= 3
      ? [`${params.headerTitle} (USA)`, `${params.headerTitle} (Japan)`]
      : [];

  const [emuLandHits, libretroResult] = await Promise.all([
    searchEmuLandGames({ q: cleanTitle, platform: params.platform }).catch(() => []),
    fetchLibretroScreenshots(params.platform, params.fileName, cleanTitle, extraLibretroNames).catch(() => ({
      boxartUrl: null,
      screenshots: [] as string[],
    })),
  ]);

  let description = '';
  let developer = '';
  let year = '';
  let genre = '';
  let players = '';
  const emuLandShots: string[] = [];

  // 1. Primary metadata source: Emu-Land.net (single internet source for the catalog)
  const elBest = emuLandHits[0];
  if (elBest?.emulandPath) {
    try {
      const detail = await fetchEmuLandGameDetails(elBest.emulandPath);
      if (detail.description && !isWeakCatalogDescription(detail.description)) {
        description = detail.description;
      }
      if (detail.developer && detail.developer !== 'Emu-Land') developer = detail.developer;
      if (detail.year && detail.year !== 'Классика') year = detail.year;
      if (detail.genre) genre = detail.genre;
      if (detail.players) players = detail.players;
      for (const shotUrl of detail.screenshots.slice(0, 4)) {
        const cached = await downloadAndCacheThumb(shotUrl);
        if (cached && !emuLandShots.includes(cached)) {
          emuLandShots.push(cached);
        }
      }
    } catch {
      // Fall back gracefully
    }
  }

  // 2. Build merged cover + screenshots prioritizing Libretro boxart as coverUrl
  const screenshots: string[] = dedupeImageUrls([
    ...(libretroResult.boxartUrl ? [libretroResult.boxartUrl] : []),
    ...emuLandShots,
    ...libretroResult.screenshots,
  ]).slice(0, 5);

  // 5. Guarantee clean Russian catalog values via builtin/baseline catalog
  const finalDescription =
    description && !isWeakCatalogDescription(description)
      ? description
      : baseline.description;
  const finalDeveloper = developer || baseline.developer;
  const finalYear = year || baseline.year;
  const normalizedScrapedGenre =
    genre && !/^(ретро|retro|other|разное)$/i.test(genre.trim()) ? genre.trim() : '';
  const finalGenre = translateGenreToRussian(
    builtin?.genre || normalizedScrapedGenre || baseline.genre,
    params.platform
  );
  const finalPlayers = builtin?.players || players || baseline.players;

  return {
    title: builtin?.title,
    canonicalTitle: baseline.canonicalTitle,
    description: finalDescription,
    developer: finalDeveloper,
    year: finalYear,
    genre: finalGenre,
    players: finalPlayers,
    coverUrl: libretroResult.boxartUrl || screenshots[0] || null,
    screenshots: screenshots.slice(0, 5),
  };
}

export async function enrichLocalGame(gameId: string): Promise<LocalIndexedGame> {
  await initLocalLibrary();
  const game = gamesById.get(gameId);
  if (!game) {
    throw new Error('Игра не найдена.');
  }

  const enriched = await enrichGameMetadataByTitle({
    platform: game.platform,
    fileName: game.fileName,
    searchTitle: game.searchTitle,
    sizeKb: game.sizeKb,
    crc32: game.crc32,
  });

  const mergedScreenshots = [
    ...new Set([...enriched.screenshots, ...game.screenshots]),
  ].slice(0, 5);

  if (enriched.description && !isWeakCatalogDescription(enriched.description)) {
    game.description = enriched.description;
  }
  if (enriched.developer) game.developer = enriched.developer;
  if (enriched.year) game.year = enriched.year;
  if (enriched.genre) game.genre = translateGenreToRussian(enriched.genre, game.platform);
  if (enriched.players) game.players = enriched.players;
  if (!game.coverUrl) {
    game.coverUrl = enriched.coverUrl || mergedScreenshots[0] || null;
  } else if (enriched.coverUrl && game.coverUrl.startsWith('/api/cache/thumb/')) {
    game.coverUrl = enriched.coverUrl;
  }
  game.screenshots = mergedScreenshots;
  game.metaStatus = 'enriched';
  game.enrichedAt = Date.now();
  schedulePersistLibrary();
  return game;
}

export async function enrichLocalGamesBatch(gameIds: string[]): Promise<LocalIndexedGame[]> {
  await initLocalLibrary();
  const targets = gameIds.slice(0, 40).filter((id) => gamesById.has(id));
  scanStatus.enrichingBatch = true;
  scanStatus.enrichDone = 0;
  scanStatus.enrichTotal = targets.length;
  const updated: LocalIndexedGame[] = [];

  try {
    const concurrency = 3;
    let cursor = 0;
    const worker = async () => {
      while (cursor < targets.length) {
        const idx = cursor++;
        const id = targets[idx];
        try {
          const g = await enrichLocalGame(id);
          updated.push(g);
        } catch {
          // Skip transient enrichment failures
        } finally {
          scanStatus.enrichDone++;
        }
      }
    };
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
  } finally {
    scanStatus.enrichingBatch = false;
  }

  return updated;
}

// --- Server-Side ROM Download Disk Cache ---

export function isHtmlPayloadBytes(bytes: Uint8Array): boolean {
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

function isValidCachedRomMeta(meta: Partial<CachedOnlineRomMeta>): boolean {
  if (!meta.fileName || !meta.platform || meta.platform === 'other') return false;
  const ext = path.extname(meta.fileName).toLowerCase();
  return UNPACKED_ROM_EXTS.has(ext);
}

export function buildRomCacheKey(input: string): string {
  return sha1(input.trim().toLowerCase()).slice(0, 24);
}

export function hasCachedOnlineRom(cacheKey: string): boolean {
  const meta = romCacheMap.get(cacheKey);
  return Boolean(meta && isValidCachedRomMeta(meta));
}

export async function getCachedOnlineRom(cacheKey: string): Promise<{
  meta: CachedOnlineRomMeta;
  romBytes: Uint8Array;
} | null> {
  await initLocalLibrary();
  const meta = romCacheMap.get(cacheKey);
  if (!meta) return null;
  const fullPath = path.join(ROMS_CACHE_DIR, path.basename(meta.diskFile));
  if (!isValidCachedRomMeta(meta) || !existsSync(fullPath)) {
    romCacheMap.delete(cacheKey);
    await fs.unlink(fullPath).catch(() => {});
    schedulePersistRomCache();
    return null;
  }
  const buf = await fs.readFile(fullPath);
  const romBytes = new Uint8Array(buf);
  if (isHtmlPayloadBytes(romBytes)) {
    romCacheMap.delete(cacheKey);
    await fs.unlink(fullPath).catch(() => {});
    schedulePersistRomCache();
    return null;
  }
  return { meta, romBytes };
}

export async function putCachedOnlineRom(
  cacheKey: string,
  romBytes: Uint8Array,
  info: Omit<CachedOnlineRomMeta, 'cacheKey' | 'diskFile' | 'sizeKb' | 'cachedAt'>
): Promise<CachedOnlineRomMeta> {
  await initLocalLibrary();
  if (!isValidCachedRomMeta(info) || isHtmlPayloadBytes(romBytes)) {
    throw new Error('Некорректный файл ROM — запись в кэш отклонена.');
  }
  await ensureCacheDirs();
  const diskFile = `${cacheKey.replace(/[^a-zA-Z0-9_-]/g, '')}.rom`;
  await fs.writeFile(path.join(ROMS_CACHE_DIR, diskFile), romBytes);
  const record: CachedOnlineRomMeta = {
    ...info,
    cacheKey,
    diskFile,
    sizeKb: Math.max(1, Math.round(romBytes.length / 1024)),
    cachedAt: Date.now(),
  };
  romCacheMap.set(cacheKey, record);
  schedulePersistRomCache();
  return record;
}

export async function listCachedOnlineRoms(): Promise<CachedOnlineRomMeta[]> {
  await initLocalLibrary();
  return [...romCacheMap.values()].sort((a, b) => b.cachedAt - a.cachedAt);
}

export async function deleteCachedOnlineRom(cacheKey: string): Promise<boolean> {
  await initLocalLibrary();
  const cleanKey = cacheKey.trim().replace(/^server-cache:/, '');
  const meta = romCacheMap.get(cleanKey) || romCacheMap.get(cacheKey);
  if (!meta) return false;
  const diskPath = path.join(ROMS_CACHE_DIR, path.basename(meta.diskFile || ''));
  await fs.unlink(diskPath).catch(() => {});
  romCacheMap.delete(meta.cacheKey);
  await ensureCacheDirs();
  await fs
    .writeFile(ROM_CACHE_JSON, JSON.stringify([...romCacheMap.values()], null, 2), 'utf-8')
    .catch(() => {});
  return true;
}

export async function getCacheStats(): Promise<{
  cachedRomsCount: number;
  cachedRomsMb: number;
  cachedThumbsCount: number;
  localFoldersCount: number;
  localGamesCount: number;
  cachedRomKeys: string[];
}> {
  await initLocalLibrary();
  let totalRomBytes = 0;
  for (const rec of romCacheMap.values()) {
    totalRomBytes += rec.sizeKb * 1024;
  }
  let thumbCount = 0;
  try {
    const files = await fs.readdir(THUMBS_DIR);
    thumbCount = files.length;
  } catch {
    thumbCount = 0;
  }
  return {
    cachedRomsCount: romCacheMap.size,
    cachedRomsMb: Number((totalRomBytes / (1024 * 1024)).toFixed(2)),
    cachedThumbsCount: thumbCount,
    localFoldersCount: folders.length,
    localGamesCount: gamesList.length,
    cachedRomKeys: [...romCacheMap.keys()],
  };
}

export async function clearOnlineDiskCache(): Promise<void> {
  await initLocalLibrary();
  romCacheMap.clear();
  try {
    const romFiles = await fs.readdir(ROMS_CACHE_DIR);
    await Promise.all(romFiles.map((f) => fs.unlink(path.join(ROMS_CACHE_DIR, f)).catch(() => {})));
  } catch {
    // Ignore
  }
  try {
    const thumbFiles = await fs.readdir(THUMBS_DIR);
    await Promise.all(thumbFiles.map((f) => fs.unlink(path.join(THUMBS_DIR, f)).catch(() => {})));
  } catch {
    // Ignore
  }
  await fs.writeFile(ROM_CACHE_JSON, '[]', 'utf-8');
}

export function getSafeThumbPath(fileName: string): string | null {
  const clean = path.basename(fileName);
  if (!/^[a-zA-Z0-9._-]+$/.test(clean)) return null;
  const full = path.join(THUMBS_DIR, clean);
  return existsSync(full) ? full : null;
}

export function getThumbStream(fullPath: string) {
  return createReadStream(fullPath);
}

export { IMAGE_EXTS };
