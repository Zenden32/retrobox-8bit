import crypto from 'crypto';
import dns from 'dns/promises';
import fs from 'fs/promises';
import net from 'net';
import os from 'os';
import path from 'path';
import { unzipSync } from 'fflate';
import {
  computeCrc32,
  decodeHtmlEntities,
  detectServerPlatform,
  SERVER_PLATFORM_LABELS,
  stripHtmlTags,
  type ServerPlatformId,
} from './parsers.ts';
import {
  cleanNoIntroDisplayTitle,
  enrichGameMetadataByTitle,
  IMAGE_EXTS,
  isHtmlPayloadBytes,
} from './localLibrary.ts';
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
  resolveCatalogBaseline,
  translateGenreToRussian,
} from '../src/emulator/retroCatalogDb.ts';

const CACHE_ROOT = path.resolve(process.cwd(), '.retrobox-cache');
const SHARES_JSON = path.join(CACHE_ROOT, 'network-shares.json');
const SHARE_GAMES_JSON = path.join(CACHE_ROOT, 'network-games.json');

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

export interface RegisteredNetworkShare {
  id: string;
  baseUrl: string;
  label: string;
  kind: 'webdav' | 'http';
  defaultPlatform: ServerPlatformId | 'auto';
  hasAuth: boolean;
  addedAt: number;
  lastScanAt: number;
  totalGames: number;
  matchedArtCount: number;
  scanning: boolean;
  error?: string;
}

export interface NetworkIndexedGame {
  id: string;
  shareId: string;
  fileUrl: string;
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
  crc32?: string;
  metaStatus: 'basic' | 'enriched';
  enrichedAt?: number;
}

export interface NetworkScanStatus {
  scanning: boolean;
  shareId: string | null;
  shareLabel: string;
  scannedDirs: number;
  foundGames: number;
  matchedArt: number;
  lastError: string | null;
}

interface ShareCredentials {
  username: string;
  password: string;
}

let initialized = false;
let shares: RegisteredNetworkShare[] = [];
let networkGames: NetworkIndexedGame[] = [];
const networkGamesById = new Map<string, NetworkIndexedGame>();
// Security: credentials stay strictly in server RAM; never persisted to JSON on disk
const shareCredentials = new Map<string, ShareCredentials>();
let persistTimer: NodeJS.Timeout | null = null;

const scanStatus: NetworkScanStatus = {
  scanning: false,
  shareId: null,
  shareLabel: '',
  scannedDirs: 0,
  foundGames: 0,
  matchedArt: 0,
  lastError: null,
};

function sha1(text: string): string {
  return crypto.createHash('sha1').update(text).digest('hex');
}

function isBlockedMetadataOrLoopbackHost(hostRaw: string): boolean {
  const host = hostRaw.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.startsWith('127.') ||
    host.startsWith('169.254.') ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  return false;
}

export function isLanOrRouterHost(hostRaw: string): boolean {
  const host = hostRaw.toLowerCase().replace(/^\[|\]$/g, '');
  return (
    host.startsWith('192.168.') ||
    host.startsWith('10.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    host.endsWith('.local') ||
    host.endsWith('.lan') ||
    !host.includes('.')
  );
}

export function normalizeShareUrlInput(rawInput: string): URL | null {
  let text = rawInput.trim().replace(/^["']|["']$/g, '');
  if (!text) return null;

  // Support Windows/macOS UNC pasted like \\192.168.1.10\ROMs or smb://192.168.1.10/ROMs -> HTTP/WebDAV probe
  if (text.startsWith('\\\\') || text.startsWith('//') || /^smb:\/\//i.test(text)) {
    const cleaned = text.replace(/^smb:\/\//i, '').replace(/^[\\/]+/, '').replace(/\\/g, '/');
    const [host, ...rest] = cleaned.split('/').filter(Boolean);
    if (!host) return null;
    const subPath = rest.map(encodeURIComponent).join('/');
    text = `http://${host}/${subPath}`;
  } else if (/^davs:\/\//i.test(text)) {
    text = text.replace(/^davs:\/\//i, 'https://');
  } else if (/^dav:\/\//i.test(text)) {
    text = text.replace(/^dav:\/\//i, 'http://');
  }

  if (!/^https?:\/\//i.test(text)) {
    const isHttpsDynamic =
      /\.(keenetic\.(link|pro|name|io)|synology\.me|myqnapcloud\.com|quickconnect\.to)\b/i.test(text);
    text = `${isHttpsDynamic ? 'https' : 'http'}://${text}`;
  }

  try {
    const u = new URL(text);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (isBlockedMetadataOrLoopbackHost(u.hostname)) return null;
    if (!u.pathname.endsWith('/')) {
      u.pathname = `${u.pathname}/`;
    }
    return u;
  } catch {
    return null;
  }
}

function buildAuthHeader(creds?: ShareCredentials): Record<string, string> {
  if (!creds || (!creds.username && !creds.password)) return {};
  const token = Buffer.from(`${creds.username}:${creds.password}`, 'utf-8').toString('base64');
  return { Authorization: `Basic ${token}` };
}

function buildProbeUrls(rawUrl: string): URL[] {
  const rawTrimmed = rawUrl.trim();
  const base = normalizeShareUrlInput(rawTrimmed);
  if (!base) return [];
  const candidates: URL[] = [];
  const wasSmbOrUnc =
    /^smb:\/\//i.test(rawTrimmed) || rawTrimmed.startsWith('\\\\') || rawTrimmed.startsWith('//');
  const noSlash = base.pathname.replace(/\/+$/, '');
  const isBareHost = noSlash === '' || noSlash === '/';

  // If user pasted UNC/smb://host/share, test /webdav/share and /dav/share alongside /share
  if (wasSmbOrUnc && !isBareHost) {
    for (const prefix of ['/webdav', '/dav']) {
      try {
        const u = new URL(base.toString());
        u.pathname = `${prefix}${base.pathname}`;
        candidates.push(u);
      } catch {
        // Ignore
      }
    }
    candidates.push(base);
  } else if (isBareHost) {
    // Universal bare-host probing: root / first, then common WebDAV paths (/webdav/, /dav/) & Synology HTTP port 5005
    candidates.push(base);
    for (const p of ['/webdav/', '/dav/']) {
      try {
        const wd = new URL(base.toString());
        wd.pathname = p;
        candidates.push(wd);
      } catch {
        // Ignore
      }
    }
    if (!base.port && base.protocol === 'http:' && isLanOrRouterHost(base.hostname)) {
      for (const altPort of ['5005', '81']) {
        try {
          const p = new URL(base.toString());
          p.port = altPort;
          p.pathname = '/';
          candidates.push(p);
        } catch {
          // Ignore
        }
      }
    }
  } else {
    candidates.push(base);
  }

  const unique: URL[] = [];
  const seen = new Set<string>();
  for (const u of candidates) {
    const s = u.toString();
    if (!seen.has(s)) {
      seen.add(s);
      unique.push(u);
    }
  }
  return unique;
}

export async function initNetworkShares(): Promise<void> {
  if (initialized) return;
  initialized = true;
  await fs.mkdir(CACHE_ROOT, { recursive: true });

  try {
    const raw = await fs.readFile(SHARES_JSON, 'utf-8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      shares = parsed.map((s) => ({ ...s, scanning: false }));
    }
  } catch {
    shares = [];
  }

  try {
    const rawGames = await fs.readFile(SHARE_GAMES_JSON, 'utf-8');
    const parsed = JSON.parse(rawGames);
    if (Array.isArray(parsed)) {
      networkGames = parsed;
      networkGamesById.clear();
      for (const g of networkGames) {
        networkGamesById.set(g.id, g);
      }
    }
  } catch {
    networkGames = [];
  }
}

async function persistNow(): Promise<void> {
  await fs.mkdir(CACHE_ROOT, { recursive: true });
  await fs.writeFile(SHARES_JSON, JSON.stringify(shares, null, 2), 'utf-8');
  await fs.writeFile(SHARE_GAMES_JSON, JSON.stringify(networkGames), 'utf-8');
}

function schedulePersist(): void {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void persistNow();
  }, 400);
}

interface RemoteDirEntry {
  url: string;
  name: string;
  isDir: boolean;
  sizeKb: number;
}

function parseWebDavPropfindXml(xmlText: string, dirUrl: URL): RemoteDirEntry[] {
  const entries: RemoteDirEntry[] = [];
  const dirHrefNorm = decodeURIComponent(dirUrl.pathname).replace(/\/+$/, '') || '/';

  // Match <D:response>, <d:response>, <lp1:response>, or <response>
  const responseRegex = /<(?:[a-zA-Z0-9_-]+:)?response\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?response>/gi;
  for (const match of xmlText.matchAll(responseRegex)) {
    const block = match[1];
    const hrefMatch = block.match(/<(?:[a-zA-Z0-9_-]+:)?href[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?href>/i);
    if (!hrefMatch) continue;
    const rawHref = decodeHtmlEntities(hrefMatch[1].trim());
    if (!rawHref) continue;

    let resolved: URL;
    try {
      resolved = new URL(rawHref, dirUrl);
    } catch {
      continue;
    }
    if (resolved.hostname.toLowerCase() !== dirUrl.hostname.toLowerCase()) continue;

    const pathNorm = decodeURIComponent(resolved.pathname).replace(/\/+$/, '') || '/';
    if (pathNorm === dirHrefNorm) continue; // Skip current directory itself

    const isCollection = /<(?:[a-zA-Z0-9_-]+:)?collection\s*\/?>/i.test(block);
    const isDir = isCollection || resolved.pathname.endsWith('/');

    let displayName = pathNorm.split('/').filter(Boolean).pop() || '';
    if (!displayName) continue;
    try {
      displayName = decodeURIComponent(displayName);
    } catch {
      // Keep raw
    }

    let sizeKb = 32;
    const sizeMatch = block.match(/<(?:[a-zA-Z0-9_-]+:)?getcontentlength[^>]*>(\d+)<\/(?:[a-zA-Z0-9_-]+:)?getcontentlength>/i);
    if (sizeMatch) {
      sizeKb = Math.max(1, Math.round(Number(sizeMatch[1]) / 1024));
    }

    const finalUrl = resolved.toString();
    entries.push({
      url: isDir && !finalUrl.endsWith('/') ? `${finalUrl}/` : finalUrl,
      name: displayName,
      isDir,
      sizeKb,
    });
  }

  return entries;
}

function parseHtmlSizeKb(tailText: string): number {
  const cleaned = tailText
    .replace(/\b\d{1,2}-[A-Za-z]{3}-\d{4}\b/g, ' ')
    .replace(/\b\d{1,2}\s+[A-Za-z]{3}\s+\d{4}\b/g, ' ')
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, ' ')
    .trim();
  const human = cleaned.match(/(\d+(?:[.,]\d+)?)\s*(k|kb|kib|кб|m|mb|mib|мб|g|gb|gib|гб)\b/i);
  if (human) {
    const val = parseFloat(human[1].replace(',', '.'));
    const unit = human[2].toLowerCase();
    if (Number.isFinite(val)) {
      if (unit.startsWith('g') || unit.startsWith('г')) return Math.max(1, Math.round(val * 1024 * 1024));
      if (unit.startsWith('m') || unit.startsWith('м')) return Math.max(1, Math.round(val * 1024));
      return Math.max(1, Math.round(val));
    }
  }
  const rawBytes = cleaned.match(/\b(\d{4,10})\b/);
  if (rawBytes) {
    return Math.max(1, Math.round(Number(rawBytes[1]) / 1024));
  }
  return 32;
}

function parseHtmlAutoIndex(htmlText: string, dirUrl: URL): RemoteDirEntry[] {
  const entries: RemoteDirEntry[] = [];
  const seen = new Set<string>();
  const dirPath = dirUrl.pathname.endsWith('/') ? dirUrl.pathname : `${dirUrl.pathname}/`;

  for (const match of htmlText.matchAll(/<a\b[^>]*href=(["'])([^"']+)\1[^>]*>([\s\S]*?)<\/a>/gi)) {
    const hrefRaw = decodeHtmlEntities(match[2].trim());
    const labelRaw = stripHtmlTags(match[3]);
    if (!hrefRaw || hrefRaw.startsWith('#') || hrefRaw.startsWith('?') || hrefRaw.startsWith('mailto:')) {
      continue;
    }
    if (hrefRaw === '../' || hrefRaw === '..' || /^parent directory$/i.test(labelRaw)) {
      continue;
    }

    let resolved: URL;
    try {
      resolved = new URL(hrefRaw, dirUrl);
    } catch {
      continue;
    }
    if (resolved.hostname.toLowerCase() !== dirUrl.hostname.toLowerCase()) continue;
    if (!resolved.pathname.startsWith(dirPath) || resolved.pathname === dirPath) continue;

    const cleanHref = resolved.toString();
    if (seen.has(cleanHref)) continue;
    seen.add(cleanHref);

    const isDir = resolved.pathname.endsWith('/');
    const seg = resolved.pathname.replace(/\/+$/, '').split('/').pop() || '';
    if (!seg) continue;
    let name = seg;
    try {
      name = decodeURIComponent(seg);
    } catch {
      // Keep raw
    }
    if (name.startsWith('.')) continue;

    const afterAnchorIdx = (match.index ?? 0) + match[0].length;
    const rawTail = htmlText.slice(afterAnchorIdx, afterAnchorIdx + 160);
    const rowTail = (rawTail.split(/\r?\n/)[0] || rawTail).split(/<a\b/i)[0];
    const tailSlice = stripHtmlTags(rowTail);
    const sizeKb = isDir ? 0 : parseHtmlSizeKb(tailSlice);

    entries.push({
      url: cleanHref,
      name,
      isDir,
      sizeKb,
    });
  }

  return entries;
}

async function listRemoteDir(
  dirUrl: URL,
  preferredKind: 'webdav' | 'http' | 'auto',
  creds?: ShareCredentials
): Promise<{ kind: 'webdav' | 'http'; entries: RemoteDirEntry[] }> {
  const headersBase: Record<string, string> = {
    'User-Agent': 'RetroBox8Bit-NetworkShare/1.0',
    ...buildAuthHeader(creds),
  };

  if (preferredKind === 'webdav' || preferredKind === 'auto') {
    let propfindAuthError: Error | null = null;
    try {
      const res = await fetch(dirUrl.toString(), {
        method: 'PROPFIND',
        signal: AbortSignal.timeout(9000),
        headers: {
          ...headersBase,
          Depth: '1',
          'Content-Type': 'application/xml; charset=utf-8',
        },
        body: '<?xml version="1.0" encoding="utf-8"?><D:propfind xmlns:D="DAV:"><D:prop><D:resourcetype/><D:getcontentlength/></D:prop></D:propfind>',
      });

      if (res.status === 401 || res.status === 403) {
        propfindAuthError = new Error(
          'Сервер запросил логин и пароль (HTTP 401/403). Укажите учётные данные сетевого диска с правами чтения.'
        );
      } else if (
        res.status === 207 ||
        (res.ok && (res.headers.get('content-type') || '').toLowerCase().includes('xml'))
      ) {
        const xml = await res.text();
        return {
          kind: 'webdav',
          entries: parseWebDavPropfindXml(xml, dirUrl),
        };
      }
    } catch {
      // Plain HTTP servers (Nginx, Python http.server, Apache without DAV) may drop or reject PROPFIND; fall back to GET
    }
    if (propfindAuthError) {
      throw propfindAuthError;
    }
  }

  const res = await fetch(dirUrl.toString(), {
    method: 'GET',
    signal: AbortSignal.timeout(9000),
    headers: headersBase,
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error('Требуется авторизация на сервере (HTTP 401/403). Введите логин и пароль сетевого диска.');
  }
  if (!res.ok) {
    throw new Error(`Сетевой сервер вернул HTTP ${res.status}`);
  }

  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const body = await res.text();
  if (ct.includes('xml') || body.includes('<D:multistatus') || body.includes('<multistatus')) {
    return {
      kind: 'webdav',
      entries: parseWebDavPropfindXml(body, dirUrl),
    };
  }
  return {
    kind: 'http',
    entries: parseHtmlAutoIndex(body, dirUrl),
  };
}

function formatConnectionFailure(err: unknown, url: URL): Error & { lanUnreachable?: boolean } {
  const msg = err instanceof Error ? err.message : String(err);
  const isLan = isLanOrRouterHost(url.hostname);
  const isConnErr =
    /ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|timeout|aborted|fetch failed/i.test(msg);

  if (isLan && isConnErr) {
    const out = new Error(
      `Удалённый веб-сервер не имеет доступа к локальному адресу ${url.hostname}. Укажите внешний WebDAV/DDNS URL вашего NAS/роутера (Synology, Nextcloud, KeenDNS и др.) или нажмите «Открыть папку с устройства» для примонтированной SMB/WebDAV/USB-папки.`
    ) as Error & { lanUnreachable?: boolean };
    out.lanUnreachable = true;
    return out;
  }

  return new Error(msg || `Не удалось подключиться к ${url.toString()}`);
}

export async function testNetworkShareConnection(params: {
  url: string;
  username?: string;
  password?: string;
}): Promise<{
  ok: true;
  resolvedUrl: string;
  kind: 'webdav' | 'http';
  sampleCount: number;
}> {
  const probes = buildProbeUrls(params.url);
  if (probes.length === 0) {
    throw new Error('Укажите корректный WebDAV / HTTP / NAS адрес (например, https://cloud.example.com/remote.php/dav/files/user/ROMs или http://192.168.1.10:5005/ROMs).');
  }

  const creds =
    params.username || params.password
      ? { username: (params.username || '').trim(), password: params.password || '' }
      : undefined;

  let lastErr: Error & { lanUnreachable?: boolean } = new Error('Не удалось подключиться к сетевому диску.');
  for (const probe of probes) {
    try {
      const listed = await listRemoteDir(probe, 'auto', creds);
      if (listed.entries.length > 0 || probe === probes[probes.length - 1]) {
        return {
          ok: true,
          resolvedUrl: probe.toString(),
          kind: listed.kind,
          sampleCount: listed.entries.length,
        };
      }
    } catch (err) {
      lastErr = formatConnectionFailure(err, probe);
      if (/авториз|логин\/пароль|401|403/i.test(lastErr.message)) {
        throw lastErr;
      }
    }
  }
  throw lastErr;
}

export function getRegisteredNetworkShares(): RegisteredNetworkShare[] {
  return shares;
}

export function getAllNetworkIndexedGames(): NetworkIndexedGame[] {
  return networkGames;
}

export function getNetworkSharesById(): Map<string, RegisteredNetworkShare> {
  return new Map(shares.map((s) => [s.id, s]));
}

export function getNetworkScanStatus(): NetworkScanStatus {
  return { ...scanStatus };
}

export async function addOrScanNetworkShare(params: {
  url: string;
  label?: string;
  username?: string;
  password?: string;
  defaultPlatform?: ServerPlatformId | 'auto';
}): Promise<RegisteredNetworkShare> {
  await initNetworkShares();
  const probed = await testNetworkShareConnection({
    url: params.url,
    username: params.username,
    password: params.password,
  });

  const cleanUrl = probed.resolvedUrl;
  const parsed = new URL(cleanUrl);
  const pathSeg = parsed.pathname.replace(/\/+$/, '').split('/').filter(Boolean).pop();
  const fallbackLabel = pathSeg ? `${parsed.hostname} (${decodeURIComponent(pathSeg)})` : parsed.hostname;
  const shareId = `net-${sha1(cleanUrl.toLowerCase()).slice(0, 10)}`;

  const hasAuth = Boolean((params.username || '').trim() || params.password);
  if (hasAuth) {
    shareCredentials.set(shareId, {
      username: (params.username || '').trim(),
      password: params.password || '',
    });
  }

  let existing = shares.find((s) => s.id === shareId);
  if (!existing) {
    existing = {
      id: shareId,
      baseUrl: cleanUrl,
      label: (params.label || '').trim() || fallbackLabel,
      kind: probed.kind,
      defaultPlatform: params.defaultPlatform || 'auto',
      hasAuth,
      addedAt: Date.now(),
      lastScanAt: 0,
      totalGames: 0,
      matchedArtCount: 0,
      scanning: true,
    };
    shares = [existing, ...shares];
  } else {
    existing.label = (params.label || '').trim() || existing.label;
    existing.kind = probed.kind;
    existing.defaultPlatform = params.defaultPlatform || existing.defaultPlatform;
    if (hasAuth) existing.hasAuth = true;
    existing.scanning = true;
    existing.error = undefined;
  }

  await persistNow();
  void runNetworkShareScanJob(shareId);
  return existing;
}

export async function rescanNetworkShare(
  shareId: string,
  creds?: { username?: string; password?: string }
): Promise<RegisteredNetworkShare> {
  await initNetworkShares();
  const share = shares.find((s) => s.id === shareId);
  if (!share) {
    throw new Error('Сетевой диск не найден.');
  }
  if (creds && (creds.username || creds.password)) {
    shareCredentials.set(shareId, {
      username: (creds.username || '').trim(),
      password: creds.password || '',
    });
    share.hasAuth = true;
  }
  share.scanning = true;
  share.error = undefined;
  await persistNow();
  void runNetworkShareScanJob(shareId);
  return share;
}

export async function removeNetworkShare(shareId: string): Promise<void> {
  await initNetworkShares();
  shares = shares.filter((s) => s.id !== shareId);
  shareCredentials.delete(shareId);
  networkGames = networkGames.filter((g) => g.shareId !== shareId);
  networkGamesById.clear();
  for (const g of networkGames) {
    networkGamesById.set(g.id, g);
  }
  await persistNow();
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
  return name.replace(/\.[a-z0-9]+$/i, '').trim().toLowerCase();
}

function toProxiedShareImage(shareId: string, rawUrl: string): string {
  return `/api/network-shares/image?shareId=${encodeURIComponent(shareId)}&url=${encodeURIComponent(rawUrl)}`;
}

async function runNetworkShareScanJob(shareId: string): Promise<void> {
  const share = shares.find((s) => s.id === shareId);
  if (!share) return;

  scanStatus.scanning = true;
  scanStatus.shareId = share.id;
  scanStatus.shareLabel = share.label;
  scanStatus.scannedDirs = 0;
  scanStatus.foundGames = 0;
  scanStatus.matchedArt = 0;
  scanStatus.lastError = null;

  try {
    const creds = shareCredentials.get(share.id);
    const rootUrl = new URL(share.baseUrl);
    const dirQueue: URL[] = [rootUrl];
    const visitedDirs = new Set<string>();

    const romEntries: Array<{
      url: string;
      relPath: string;
      subfolder: string;
      fileName: string;
      ext: string;
      sizeKb: number;
    }> = [];
    const exactImageMap = new Map<string, string[]>();
    const normImageMap = new Map<string, string[]>();
    const gamelistMeta = new Map<
      string,
      {
        name?: string;
        desc?: string;
        imageUrl?: string;
        developer?: string;
        year?: string;
        genre?: string;
        players?: string;
      }
    >();

    while (dirQueue.length > 0 && scanStatus.scannedDirs < 800) {
      const cur = dirQueue.shift()!;
      const curStr = cur.toString();
      if (visitedDirs.has(curStr)) continue;
      visitedDirs.add(curStr);
      scanStatus.scannedDirs++;

      let listed: { kind: 'webdav' | 'http'; entries: RemoteDirEntry[] };
      try {
        listed = await listRemoteDir(cur, share.kind, creds);
      } catch (err) {
        if (visitedDirs.size === 1) {
          throw err;
        }
        continue;
      }

      for (const ent of listed.entries) {
        if (ent.name.startsWith('.')) continue;
        if (ent.isDir) {
          dirQueue.push(new URL(ent.url));
          continue;
        }

        const lowerName = ent.name.toLowerCase();
        const ext = path.extname(lowerName);

        if (lowerName === 'gamelist.xml') {
          try {
            const xmlRes = await fetch(ent.url, {
              signal: AbortSignal.timeout(8000),
              headers: {
                'User-Agent': 'RetroBox8Bit-NetworkShare/1.0',
                ...buildAuthHeader(creds),
              },
            });
            if (xmlRes.ok) {
              const xmlText = await xmlRes.text();
              for (const match of xmlText.matchAll(/<game\b[^>]*>([\s\S]*?)<\/game>/gi)) {
                const block = match[1];
                const extract = (tag: string) => {
                  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
                  if (!m) return '';
                  return stripHtmlTags(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'));
                };
                const relPath = extract('path');
                if (!relPath) continue;
                const romKey = path.basename(relPath.replace(/\\/g, '/')).toLowerCase();
                const rawImg = extract('image') || extract('thumbnail');
                let imageUrl: string | undefined;
                if (rawImg) {
                  try {
                    imageUrl = new URL(rawImg.replace(/\\/g, '/'), cur).toString();
                  } catch {
                    // Ignore malformed relative path
                  }
                }
                const yearMatch = extract('releasedate').match(/^(\d{4})/);
                gamelistMeta.set(romKey, {
                  name: extract('name') || undefined,
                  desc: extract('desc') || undefined,
                  imageUrl,
                  developer: extract('developer') || extract('publisher') || undefined,
                  year: yearMatch?.[1] || undefined,
                  genre: extract('genre') || undefined,
                  players: extract('players') || undefined,
                });
              }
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
            if (arr.length < 3) arr.push(ent.url);
            exactImageMap.set(exact, arr);
          }
          if (norm) {
            const arr = normImageMap.get(norm) || [];
            if (arr.length < 3) arr.push(ent.url);
            normImageMap.set(norm, arr);
          }
          continue;
        }

        if (SUPPORTED_ROM_EXTS.has(ext)) {
          let relPath = ent.name;
          try {
            const entUrl = new URL(ent.url);
            if (entUrl.pathname.startsWith(rootUrl.pathname)) {
              relPath = decodeURIComponent(entUrl.pathname.slice(rootUrl.pathname.length));
            }
          } catch {
            // Keep fileName
          }
          const relParts = relPath.split('/').filter(Boolean);
          const subfolder = relParts.length > 1 ? relParts.slice(0, -1).join('/') : '';
          romEntries.push({
            url: ent.url,
            relPath,
            subfolder,
            fileName: ent.name,
            ext,
            sizeKb: ent.sizeKb,
          });
          scanStatus.foundGames = romEntries.length;
        }
      }
    }

    const prevByUrl = new Map<string, NetworkIndexedGame>();
    for (const old of networkGames) {
      if (old.shareId === share.id) {
        prevByUrl.set(old.fileUrl, old);
      }
    }

    const indexed: NetworkIndexedGame[] = [];
    let matchedArtCount = 0;

    for (const rf of romEntries) {
      const prev = prevByUrl.get(rf.url);
      const folderDefault: ServerPlatformId =
        share.defaultPlatform && share.defaultPlatform !== 'auto'
          ? share.defaultPlatform
          : detectServerPlatform(share.baseUrl, 'nes');
      const plat = detectServerPlatform(`${rf.fileName} ${rf.relPath} ${share.baseUrl}`, folderDefault);
      const { displayTitle, searchTitle } = cleanNoIntroDisplayTitle(rf.fileName);
      const gl = gamelistMeta.get(rf.fileName.toLowerCase());

      const stem = normalizeExactStem(rf.fileName);
      const norm = normalizeMatchKey(rf.fileName);
      const rawImgs = [
        ...(gl?.imageUrl ? [gl.imageUrl] : []),
        ...(exactImageMap.get(stem) || []),
        ...(normImageMap.get(norm) || []),
      ];
      const uniqueImgUrls = [...new Set(rawImgs)].slice(0, 3);
      const proxiedImgs = uniqueImgUrls.map((u) => toProxiedShareImage(share.id, u));

      const mergedShots =
        prev && prev.screenshots.length > 0
          ? [...new Set([...prev.screenshots, ...proxiedImgs])].slice(0, 4)
          : proxiedImgs;
      const mergedCover = prev?.coverUrl || proxiedImgs[0] || null;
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
        gl?.year && gl.year !== 'Сетевой диск' && gl.year !== 'Классика'
          ? gl.year
          : baseline.year;
      const resolvedDeveloper =
        gl?.developer && gl.developer !== share.label
          ? gl.developer
          : baseline.developer;
      const resolvedDescription = hasRichGamelistDesc
        ? gl!.desc!
        : baseline.description;

      indexed.push({
        id: prev?.id || `netg-${sha1(rf.url).slice(0, 14)}`,
        shareId: share.id,
        fileUrl: rf.url,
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
        screenshots: mergedShots,
        description:
          richExisting && !isWeakCatalogDescription(prev.description)
            ? prev.description
            : resolvedDescription,
        developer: richExisting ? prev.developer : resolvedDeveloper,
        year: richExisting ? prev.year : resolvedYear,
        genre: richExisting ? translateGenreToRussian(prev.genre, plat) : resolvedGenre,
        players: richExisting ? prev.players : gl?.players || baseline.players,
        crc32: prev?.crc32,
        metaStatus: prev?.metaStatus || ((hasRichGamelistDesc && mergedCover) ? 'enriched' : 'basic'),
        enrichedAt: prev?.enrichedAt,
      });
    }

    scanStatus.matchedArt = matchedArtCount;
    networkGames = [...networkGames.filter((g) => g.shareId !== share.id), ...indexed];
    networkGamesById.clear();
    for (const g of networkGames) {
      networkGamesById.set(g.id, g);
    }

    share.totalGames = indexed.length;
    share.matchedArtCount = matchedArtCount;
    share.lastScanAt = Date.now();
    share.scanning = false;
    share.error = undefined;

    await persistNow();
  } catch (err) {
    const formatted = formatConnectionFailure(err, new URL(share.baseUrl));
    share.scanning = false;
    share.error = formatted.message;
    scanStatus.lastError = formatted.message;
    await persistNow();
  } finally {
    scanStatus.scanning = false;
  }
}

export type NetworkGameResultItem = NetworkIndexedGame & {
  canonicalKey: string;
  variants?: CatalogVariantRef[];
  duplicateCount?: number;
};

export function queryNetworkGames(params: {
  shareId?: string;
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
  items: NetworkGameResultItem[];
  subfolders: Array<{ name: string; count: number }>;
  genres: Array<{ name: string; count: number }>;
  platformCounts: Record<string, number>;
} {
  const shareId = (params.shareId || '').trim();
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
  const pageSize = Math.max(12, Math.min(120, Number(params.pageSize || 36)));
  const page = Math.max(1, Number(params.page || 1));

  const subfolderMap = new Map<string, number>();
  const genreMap = new Map<string, number>();
  const prePlatform: NetworkIndexedGame[] = [];

  for (const g of networkGames) {
    if (shareId && shareId !== 'all' && g.shareId !== shareId) continue;

    if (g.subfolder) {
      const top = g.subfolder.split('/')[0] || g.subfolder;
      subfolderMap.set(top, (subfolderMap.get(top) || 0) + 1);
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
      const top = g.subfolder.split('/')[0] || g.subfolder;
      if (top !== subfolder && g.subfolder !== subfolder) continue;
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

  const shareLabelMap = new Map(shares.map((s) => [s.id, s.label]));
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
        group: `Сеть · ${shareLabelMap.get(g.shareId) || 'Сетевой диск'}`,
        isRussian: tags.isRussian,
        fileName: g.fileName,
        crc32: g.crc32,
        sourceType: 'network',
        sourceId: g.shareId,
        romUrl: g.fileUrl,
      };
    },
    mergeRichFields: (primary, cand) => {
      const mergedShots = [...new Set([...(primary.screenshots || []), ...(cand.screenshots || [])])].slice(0, 5);
      const isPrimaryPlaceholder = /Сетевой картридж|Нажмите «Запуск»/i.test(primary.description);
      const isCandRich =
        cand.metaStatus === 'enriched' ||
        (!/Сетевой картридж|Нажмите «Запуск»/i.test(cand.description) &&
          cand.description.length > primary.description.length);
      return {
        ...primary,
        coverUrl: primary.coverUrl || cand.coverUrl || mergedShots[0] || null,
        screenshots: mergedShots,
        description: isPrimaryPlaceholder && isCandRich ? cand.description : primary.description,
        developer: primary.developer || cand.developer,
        year: primary.year === 'Сетевой диск' && cand.year !== 'Сетевой диск' ? cand.year : primary.year,
        genre: primary.genre === primary.platformLabel && cand.genre !== cand.platformLabel ? cand.genre : primary.genre,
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

  return {
    total,
    rawTotal,
    page: safePage,
    pageSize,
    totalPages,
    items: matched.slice(start, start + pageSize),
    subfolders: [...subfolderMap.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ru'))
      .slice(0, 60),
    genres: [...genreMap.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ru'))
      .slice(0, 30),
    platformCounts,
  };
}

export async function readNetworkGameRom(gameId: string): Promise<{
  game: NetworkIndexedGame;
  fileName: string;
  romBytes: Uint8Array;
  embeddedDescription?: string;
  embeddedCoverDataUrl?: string;
}> {
  await initNetworkShares();
  const game = networkGamesById.get(gameId);
  if (!game) {
    throw new Error('Игра не найдена в списке сетевого диска.');
  }
  const share = shares.find((s) => s.id === game.shareId);
  if (!share) {
    throw new Error('Сетевой диск отключён.');
  }
  const shareBase = new URL(share.baseUrl);
  const fileUrl = new URL(game.fileUrl);
  if (
    fileUrl.origin !== shareBase.origin ||
    !fileUrl.pathname.startsWith(shareBase.pathname)
  ) {
    throw new Error('Адрес файла выходит за пределы подключённого сетевого диска.');
  }

  const creds = shareCredentials.get(share.id);
  const res = await fetch(fileUrl.toString(), {
    signal: AbortSignal.timeout(25000),
    headers: {
      'User-Agent': 'RetroBox8Bit-NetworkShare/1.0',
      ...buildAuthHeader(creds),
    },
  });
  if (res.status === 401 || res.status === 403) {
    throw new Error('Сессия авторизации сетевого диска устарела — нажмите «Обновить» на диске и введите пароль заново.');
  }
  if (!res.ok) {
    throw new Error(`Сетевой сервер вернул HTTP ${res.status} при скачивании ROM.`);
  }
  const contentLength = Number(res.headers.get('content-length') || 0);
  if (contentLength > 48 * 1024 * 1024) {
    throw new Error('Размер файла превышает 48 МБ.');
  }

  const rawBytes = new Uint8Array(await res.arrayBuffer());
  if (rawBytes.length > 48 * 1024 * 1024) {
    throw new Error('Размер файла превышает 48 МБ.');
  }
  if (isHtmlPayloadBytes(rawBytes)) {
    throw new Error('Вместо ROM-файла сетевой сервер вернул HTML-страницу (проверьте права доступа или путь WebDAV).');
  }

  if (game.ext === '.7z' || is7zBytes(rawBytes)) {
    const unpacked = await extractRomFrom7zBuffer(rawBytes, game.fileName);
    game.crc32 = computeCrc32(unpacked.romBytes);
    if (unpacked.embeddedDescription && game.metaStatus !== 'enriched') {
      game.description = unpacked.embeddedDescription;
    }
    schedulePersist();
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
    const romBytes = entries[romKey];
    game.crc32 = computeCrc32(romBytes);
    schedulePersist();
    return {
      game,
      fileName: path.basename(romKey),
      romBytes,
    };
  }

  game.crc32 = computeCrc32(rawBytes);
  schedulePersist();
  return {
    game,
    fileName: game.fileName,
    romBytes: rawBytes,
  };
}

export async function enrichNetworkGame(gameId: string): Promise<NetworkIndexedGame> {
  await initNetworkShares();
  const game = networkGamesById.get(gameId);
  if (!game) throw new Error('Игра не найдена.');
  const enriched = await enrichGameMetadataByTitle({
    platform: game.platform,
    fileName: game.fileName,
    searchTitle: game.searchTitle,
    sizeKb: game.sizeKb,
    crc32: game.crc32,
  });
  const mergedShots = [...new Set([...enriched.screenshots, ...game.screenshots])].slice(0, 5);
  if (enriched.description && !isWeakCatalogDescription(enriched.description)) {
    game.description = enriched.description;
  }
  if (enriched.developer) game.developer = enriched.developer;
  if (enriched.year) game.year = enriched.year;
  if (enriched.genre) game.genre = translateGenreToRussian(enriched.genre, game.platform);
  if (enriched.players) game.players = enriched.players;
  if (!game.coverUrl) {
    game.coverUrl = enriched.coverUrl || mergedShots[0] || null;
  } else if (enriched.coverUrl && game.coverUrl.startsWith('/api/cache/thumb/')) {
    game.coverUrl = enriched.coverUrl;
  }
  game.screenshots = mergedShots;
  game.metaStatus = 'enriched';
  game.enrichedAt = Date.now();
  schedulePersist();
  return game;
}

export async function enrichNetworkGamesBatch(gameIds: string[]): Promise<NetworkIndexedGame[]> {
  await initNetworkShares();
  const targets = gameIds.slice(0, 40).filter((id) => networkGamesById.has(id));
  const updated: NetworkIndexedGame[] = [];
  const concurrency = 3;
  let cursor = 0;

  const worker = async () => {
    while (cursor < targets.length) {
      const idx = cursor++;
      const id = targets[idx];
      try {
        const g = await enrichNetworkGame(id);
        updated.push(g);
      } catch {
        // Skip transient enrichment failures
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return updated;
}

export async function fetchNetworkShareImage(
  shareId: string,
  rawUrl: string
): Promise<{ contentType: string; data: Buffer } | null> {
  await initNetworkShares();
  const share = shares.find((s) => s.id === shareId);
  if (!share) return null;
  let shareBase: URL;
  let target: URL;
  try {
    shareBase = new URL(share.baseUrl);
    target = new URL(rawUrl);
  } catch {
    return null;
  }
  if (target.origin !== shareBase.origin || !target.pathname.startsWith(shareBase.pathname)) {
    return null;
  }
  const ext = path.extname(target.pathname).toLowerCase();
  if (!IMAGE_EXTS.has(ext)) return null;

  const creds = shareCredentials.get(share.id);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(target.toString(), {
        signal: AbortSignal.timeout(9000),
        headers: {
          'User-Agent': 'RetroBox8Bit-NetworkShare/1.0',
          ...buildAuthHeader(creds),
        },
      });
      if (!res.ok) {
        if (attempt === 0 && res.status >= 500) continue;
        return null;
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!ct.startsWith('image/')) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength > 3 * 1024 * 1024) return null;
      return { contentType: ct, data: buf };
    } catch {
      if (attempt === 0) continue;
      return null;
    }
  }
  return null;
}

export interface DiscoveredNetworkShare {
  id: string;
  url: string;
  label: string;
  host: string;
  port: number;
  kind: 'webdav' | 'http' | 'local-mount';
  vendorHint: string;
  requiresAuth: boolean;
  sampleCount: number;
  alreadyConnected: boolean;
  source: 'lan-scan' | 'hostname-probe' | 'os-mount';
  localPath?: string;
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function getLocalPrivateSubnets(): string[] {
  const ifaces = os.networkInterfaces();
  const prefixes = new Set<string>();
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal && isPrivateIpv4(info.address)) {
        const octets = info.address.split('.');
        prefixes.add(`${octets[0]}.${octets[1]}.${octets[2]}`);
      }
    }
  }
  return Array.from(prefixes).slice(0, 2);
}

function probeTcpPort(host: string, port: number, timeoutMs = 280): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    try {
      socket.connect(port, host);
    } catch {
      finish(false);
    }
  });
}

function detectVendorHint(headers: Headers, body: string, pathStr: string, port: number): string {
  const srv = (headers.get('server') || '').toLowerCase();
  const realm = (headers.get('www-authenticate') || '').toLowerCase();
  const text = `${srv} ${realm} ${body.slice(0, 1200)}`.toLowerCase();
  if (text.includes('keenetic') || text.includes('ndm')) return 'Keenetic / Роутер';
  if (text.includes('synology') || port === 5005 || port === 5006) return 'Synology NAS';
  if (text.includes('qnap')) return 'QNAP NAS';
  if (text.includes('nextcloud')) return 'Nextcloud';
  if (text.includes('owncloud')) return 'ownCloud';
  if (text.includes('truenas') || text.includes('freenas')) return 'TrueNAS';
  if (text.includes('openwrt') || text.includes('luci')) return 'OpenWrt';
  if (pathStr.includes('webdav') || pathStr.includes('dav')) return 'WebDAV-сервер';
  if (srv.includes('nginx')) return 'Nginx HTTP';
  if (srv.includes('apache')) return 'Apache HTTP / DAV';
  if (srv.includes('python') || srv.includes('simplehttp')) return 'HTTP-сервер';
  return 'Сетевой ресурс';
}

async function probeEndpointForShare(
  candidateUrl: string,
  host: string,
  port: number,
  source: 'lan-scan' | 'hostname-probe',
  connectedSet: Set<string>
): Promise<DiscoveredNetworkShare | null> {
  let u: URL;
  try {
    u = new URL(candidateUrl);
  } catch {
    return null;
  }

  try {
    const propRes = await fetch(u.toString(), {
      method: 'PROPFIND',
      signal: AbortSignal.timeout(1400),
      headers: {
        'User-Agent': 'RetroBox8Bit-Discovery/1.0',
        Depth: '1',
        'Content-Type': 'application/xml; charset=utf-8',
      },
      body: '<?xml version="1.0" encoding="utf-8"?><D:propfind xmlns:D="DAV:"><D:prop><D:resourcetype/></D:prop></D:propfind>',
    });

    if (propRes.status === 401 || propRes.status === 403) {
      const vendor = detectVendorHint(propRes.headers, '', u.pathname, port);
      return {
        id: `disc-${sha1(u.toString()).slice(0, 10)}`,
        url: u.toString(),
        label: `${vendor} (${host})`,
        host,
        port,
        kind: 'webdav',
        vendorHint: `${vendor} · нужен пароль`,
        requiresAuth: true,
        sampleCount: 0,
        alreadyConnected: connectedSet.has(u.toString().toLowerCase()),
        source,
      };
    }

    if (propRes.status === 207) {
      const xml = await propRes.text();
      const entries = parseWebDavPropfindXml(xml, u);
      const vendor = detectVendorHint(propRes.headers, xml, u.pathname, port);
      return {
        id: `disc-${sha1(u.toString()).slice(0, 10)}`,
        url: u.toString(),
        label: `${vendor} (${host})`,
        host,
        port,
        kind: 'webdav',
        vendorHint: vendor,
        requiresAuth: false,
        sampleCount: entries.length,
        alreadyConnected: connectedSet.has(u.toString().toLowerCase()),
        source,
      };
    }
  } catch {
    // Fall through to GET autoindex check
  }

  try {
    const getRes = await fetch(u.toString(), {
      method: 'GET',
      signal: AbortSignal.timeout(1400),
      headers: { 'User-Agent': 'RetroBox8Bit-Discovery/1.0' },
    });
    if (getRes.status === 401 || getRes.status === 403) {
      const vendor = detectVendorHint(getRes.headers, '', u.pathname, port);
      return {
        id: `disc-${sha1(u.toString()).slice(0, 10)}`,
        url: u.toString(),
        label: `${vendor} (${host})`,
        host,
        port,
        kind: u.pathname.includes('dav') || port === 5005 ? 'webdav' : 'http',
        vendorHint: `${vendor} · нужен пароль`,
        requiresAuth: true,
        sampleCount: 0,
        alreadyConnected: connectedSet.has(u.toString().toLowerCase()),
        source,
      };
    }
    if (!getRes.ok) return null;

    const ct = (getRes.headers.get('content-type') || '').toLowerCase();
    const body = await getRes.text();
    if (ct.includes('xml') || body.includes('<D:multistatus') || body.includes('<multistatus')) {
      const entries = parseWebDavPropfindXml(body, u);
      const vendor = detectVendorHint(getRes.headers, body, u.pathname, port);
      return {
        id: `disc-${sha1(u.toString()).slice(0, 10)}`,
        url: u.toString(),
        label: `${vendor} (${host})`,
        host,
        port,
        kind: 'webdav',
        vendorHint: vendor,
        requiresAuth: false,
        sampleCount: entries.length,
        alreadyConnected: connectedSet.has(u.toString().toLowerCase()),
        source,
      };
    }

    const entries = parseHtmlAutoIndex(body, u);
    const hasExplicitListingTitle =
      /<title>\s*Index of\b|<h1>\s*Index of\b|Parent Directory|Directory listing/i.test(body);
    const hasRomEntries = entries.some(
      (e) => !e.isDir && SUPPORTED_ROM_EXTS.has(path.extname(e.name).toLowerCase())
    );
    const looksLikeListing =
      hasRomEntries || (hasExplicitListingTitle && entries.length >= 1);
    if (!looksLikeListing) return null;

    const vendor = detectVendorHint(getRes.headers, body, u.pathname, port);
    return {
      id: `disc-${sha1(u.toString()).slice(0, 10)}`,
      url: u.toString(),
      label: `${vendor} (${host})`,
      host,
      port,
      kind: 'http',
      vendorHint: vendor,
      requiresAuth: false,
      sampleCount: entries.length,
      alreadyConnected: connectedSet.has(u.toString().toLowerCase()),
      source,
    };
  } catch {
    return null;
  }
}

async function discoverOsMountedShares(): Promise<DiscoveredNetworkShare[]> {
  const results: DiscoveredNetworkShare[] = [];
  const candidateRoots: string[] = [];

  if (process.platform === 'win32') {
    for (const letter of 'DEFGHIJKLMNOPQRSTUVWXYZ'.split('')) {
      candidateRoots.push(`${letter}:\\`);
    }
  } else {
    for (const parent of ['/mnt', '/media', '/Volumes']) {
      try {
        const list = await fs.readdir(parent, { withFileTypes: true });
        for (const ent of list) {
          if (ent.isDirectory() && !ent.name.startsWith('.')) {
            candidateRoots.push(path.join(parent, ent.name));
          }
        }
      } catch {
        // Ignore absent mount parent
      }
    }
  }

  for (const dir of candidateRoots) {
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      const visible = entries.filter((e) => !e.name.startsWith('.'));
      if (visible.length === 0) continue;
      const romHints = visible.filter((e) => {
        if (e.isDirectory()) {
          return /rom|game|игр|nes|dendy|sega|snes|gba|gb|денди|сега/i.test(e.name);
        }
        return SUPPORTED_ROM_EXTS.has(path.extname(e.name).toLowerCase());
      });
      if (romHints.length > 0) {
        results.push({
          id: `mount-${sha1(dir).slice(0, 10)}`,
          url: dir,
          label: `Диск ${path.basename(dir) || dir}`,
          host: os.hostname(),
          port: 0,
          kind: 'local-mount',
          vendorHint: 'Примонтированный том / SMB / USB',
          requiresAuth: false,
          sampleCount: visible.length,
          alreadyConnected: false,
          source: 'os-mount',
          localPath: dir,
        });
      }
    } catch {
      // Ignore unreadable mount
    }
  }
  return results;
}

export async function discoverNetworkShares(options?: {
  subnet?: string;
}): Promise<{
  items: DiscoveredNetworkShare[];
  scannedSubnets: string[];
  hasPrivateLan: boolean;
}> {
  await initNetworkShares();
  const connectedSet = new Set(shares.map((s) => s.baseUrl.toLowerCase()));
  const detectedSubnets = getLocalPrivateSubnets();
  const customInput = (options?.subnet || '').trim();
  const customMatch = customInput.match(/^(\d{1,3}\.\d{1,3}\.\d{1,3})(?:\.\d{1,3})?$/);

  const subnetsToScan = new Set<string>(detectedSubnets);
  const hasValidPrivateCustomSubnet = Boolean(
    customMatch && isPrivateIpv4(`${customMatch[1]}.1`)
  );
  if (customMatch && hasValidPrivateCustomSubnet) {
    subnetsToScan.add(customMatch[1]);
  }
  const scannedSubnets = Array.from(subnetsToScan).slice(0, 2);
  const hasPrivateLan = detectedSubnets.length > 0;

  const discovered = new Map<string, DiscoveredNetworkShare>();

  // 1. OS-mounted SMB/USB drives
  const osMounts = await discoverOsMountedShares();
  for (const m of osMounts) {
    discovered.set(m.url.toLowerCase(), m);
  }

  // 2. Active private subnet TCP sweep + WebDAV/HTTP verification
  const openTargets: Array<{ host: string; port: number; source: 'lan-scan' | 'hostname-probe' }> = [];
  for (const prefix of scannedSubnets) {
    const tasks: Array<{ ip: string; port: number }> = [];
    const priorityOctets = new Set([1, 2, 10, 20, 50, 100, 150, 200, 254]);
    for (let octet = 1; octet <= 254; octet++) {
      const ip = `${prefix}.${octet}`;
      const ports = priorityOctets.has(octet) ? [80, 81, 5005, 5006, 8080] : [80, 5005, 8080];
      for (const port of ports) {
        tasks.push({ ip, port });
      }
    }

    const batchSize = 64;
    for (let i = 0; i < tasks.length; i += batchSize) {
      const chunk = tasks.slice(i, i + batchSize);
      const resList = await Promise.all(
        chunk.map(async (t) => ({
          ...t,
          open: await probeTcpPort(t.ip, t.port, 240),
        }))
      );
      for (const r of resList) {
        if (r.open) {
          openTargets.push({ host: r.ip, port: r.port, source: 'lan-scan' });
        }
      }
    }
  }

  // 3. Common LAN router/NAS hostnames (only if local private LAN exists and hostname resolves to RFC1918 LAN IP)
  if (hasPrivateLan || hasValidPrivateCustomSubnet) {
    const hostnames = [
      'keenetic.net',
      'mykeenetic.net',
      'router.asus.com',
      'synology.local',
      'diskstation.local',
      'qnap.local',
      'truenas.local',
      'openwrt.lan',
      'nextcloud.local',
    ];
    await Promise.all(
      hostnames.map(async (h) => {
        try {
          const resolved = await dns.lookup(h);
          if (!isPrivateIpv4(resolved.address)) return;
        } catch {
          return;
        }
        if (await probeTcpPort(h, 80, 320)) {
          openTargets.push({ host: h, port: 80, source: 'hostname-probe' });
        }
        if (await probeTcpPort(h, 5005, 320)) {
          openTargets.push({ host: h, port: 5005, source: 'hostname-probe' });
        }
      })
    );
  }

  // 4. Probe WebDAV/HTTP paths on responsive sockets
  const probeUrls: Array<{ url: string; host: string; port: number; source: 'lan-scan' | 'hostname-probe' }> = [];
  for (const target of openTargets.slice(0, 32)) {
    const proto = target.port === 443 || target.port === 5006 ? 'https' : 'http';
    const portSuffix = target.port === 80 || target.port === 443 ? '' : `:${target.port}`;
    const paths = target.port === 5005 || target.port === 5006 ? ['/'] : ['/webdav/', '/dav/', '/'];
    for (const p of paths) {
      probeUrls.push({
        url: `${proto}://${target.host}${portSuffix}${p}`,
        host: target.host,
        port: target.port,
        source: target.source,
      });
    }
  }

  for (let i = 0; i < probeUrls.length; i += 8) {
    const res = await Promise.all(
      probeUrls.slice(i, i + 8).map((c) =>
        probeEndpointForShare(c.url, c.host, c.port, c.source, connectedSet)
      )
    );
    for (const item of res) {
      if (item && !discovered.has(item.url.toLowerCase())) {
        discovered.set(item.url.toLowerCase(), item);
      }
    }
  }

  return {
    items: Array.from(discovered.values()),
    scannedSubnets,
    hasPrivateLan,
  };
}

