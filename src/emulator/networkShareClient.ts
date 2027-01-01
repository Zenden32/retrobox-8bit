import { dedupeImageUrls } from '../../server/imageDedupe';
import { getCanonicalGameKey, normalizeCanonicalTitle, stripCopyAndExtension } from './catalogIdentity';
import {
  getLibretroBoxartUrl,
  parseGamelistXmlClient,
  type ParsedGamelistEntry,
} from './clientMetaEnricher';
import { ALL_SUPPORTED_ROM_EXTENSIONS, detectPlatformFromFileName, normalizeAndroidCopySuffix, PLATFORMS, type ConsolePlatformId } from './platforms';
import { isWeakCatalogDescription, resolveCatalogBaseline } from './retroCatalogDb';
import { normalizePreferredCoverUrl } from './runtimeMode';
import { appUrl } from './appBase';

export interface BrowserIndexedGame {
  id: string;
  fileName: string;
  relativePath: string;
  subfolder: string;
  title: string;
  canonicalKey: string;
  platform: ConsolePlatformId;
  platformLabel: string;
  sizeKb: number;
  file: File;
  coverObjectUrl?: string;
  remoteCoverUrl?: string | null;
  screenshots?: string[];
  genre?: string;
  year?: string;
  developer?: string;
  players?: string;
  description?: string;
  metaStatus?: 'basic' | 'enriched';
}

const ARCHIVE_AND_ROM_RE = /\.(nes|unf|fds|fc|md|bin|gen|smd|sms|gg|sfc|smc|fig|swc|gb|gbc|gba|zip|7z)$/i;
const IMG_RE = /\.(png|jpe?g|webp|gif)$/i;
const GAMELIST_XML_RE = /(?:^|\/)gamelist\.xml$/i;

function detectPlatformFromPath(relPath: string, fallback: ConsolePlatformId = 'nes'): ConsolePlatformId {
  const s = normalizeAndroidCopySuffix(relPath).toLowerCase();
  if (/\.nes\b|\.unf\b|\.fds\b|\.fc\b|\/nes\/|dendy|денди|famicom/.test(s)) return 'nes';
  if (/\.md\b|\.bin\b|\.gen\b|\.smd\b|mega\s*drive|genesis|goodgen|genmerge|сега|sega/.test(s)) return 'md';
  if (/\.sms\b|\.gg\b|master\s*system|game\s*gear/.test(s)) return 'sms';
  if (/\.sfc\b|\.smc\b|\.fig\b|\.swc\b|snes|super\s*nintendo|super\s*famicom/.test(s)) return 'snes';
  if (/\.gba\b|game\s*boy\s*advance|\/gba\//.test(s)) return 'gba';
  if (/\.gbc\b|game\s*boy\s*color|\/gbc\//.test(s)) return 'gbc';
  if (/\.gb\b|game\s*boy|\/gb\//.test(s)) return 'gb';
  return fallback;
}

function cleanDisplayTitle(fileName: string): string {
  const norm = stripCopyAndExtension(normalizeAndroidCopySuffix(fileName));
  return (
    norm
      .replace(/\([^)]*\)/g, ' ')
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/_/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || norm || fileName
  );
}

function stemKey(fileName: string): string {
  return normalizeCanonicalTitle(normalizeAndroidCopySuffix(fileName));
}

function normRelLower(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').toLowerCase();
}

function joinDirAndRel(dir: string, rel: string): string {
  const cleanRel = rel.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  return dir ? `${dir}/${cleanRel}` : cleanRel;
}

export async function indexBrowserFileList(files: File[]): Promise<{
  games: BrowserIndexedGame[];
  rootLabel: string;
}> {
  const imageByStem = new Map<string, File>();
  const imageByRelPath = new Map<string, File>();
  const gamelistFiles: Array<{ file: File; relPath: string }> = [];
  const romFiles: Array<{ file: File; relPath: string }> = [];
  let rootLabel = 'Выбранная папка';

  for (const f of files) {
    const rel = f.webkitRelativePath || f.name;
    if (f.webkitRelativePath) {
      const firstSeg = f.webkitRelativePath.split('/')[0];
      if (firstSeg) rootLabel = firstSeg;
    }
    const cleanName = normalizeAndroidCopySuffix(f.name);
    if (GAMELIST_XML_RE.test(rel)) {
      gamelistFiles.push({ file: f, relPath: rel });
      continue;
    }
    if (IMG_RE.test(cleanName)) {
      imageByRelPath.set(normRelLower(rel), f);
      const k = stemKey(cleanName);
      if (k && !imageByStem.has(k)) {
        imageByStem.set(k, f);
      }
      continue;
    }
    if (
      ARCHIVE_AND_ROM_RE.test(cleanName) ||
      ALL_SUPPORTED_ROM_EXTENSIONS.some((ext) => cleanName.toLowerCase().endsWith(ext))
    ) {
      romFiles.push({ file: f, relPath: rel });
    }
  }

  // Parse any gamelist.xml files found in the folder tree
  const xmlMetaByRelPath = new Map<string, { entry: ParsedGamelistEntry; xmlDir: string }>();
  const xmlMetaByFileName = new Map<string, { entry: ParsedGamelistEntry; xmlDir: string }>();
  const xmlMetaByStem = new Map<string, { entry: ParsedGamelistEntry; xmlDir: string }>();
  for (const gf of gamelistFiles) {
    try {
      const text = await gf.file.text();
      const parsed = parseGamelistXmlClient(text);
      const normXml = gf.relPath.replace(/\\/g, '/');
      const slashIdx = normXml.lastIndexOf('/');
      const xmlDir = slashIdx >= 0 ? normXml.slice(0, slashIdx) : '';
      for (const entry of parsed) {
        if (entry.relPath) {
          xmlMetaByRelPath.set(normRelLower(joinDirAndRel(xmlDir, entry.relPath)), { entry, xmlDir });
        }
        if (entry.fileName) {
          xmlMetaByFileName.set(entry.fileName.toLowerCase(), { entry, xmlDir });
          const sk = stemKey(entry.fileName);
          if (sk && !xmlMetaByStem.has(sk)) {
            xmlMetaByStem.set(sk, { entry, xmlDir });
          }
        }
      }
    } catch {
      // Skip unreadable gamelist.xml
    }
  }

  const games: BrowserIndexedGame[] = romFiles.map(({ file, relPath }, idx) => {
    const parts = relPath.split('/').filter(Boolean);
    const subfolder = parts.length > 2 ? parts.slice(1, -1).join('/') : '';
    const platform = detectPlatformFromPath(relPath, 'nes');
    const xmlHit =
      xmlMetaByRelPath.get(normRelLower(relPath)) ||
      xmlMetaByFileName.get(file.name.toLowerCase()) ||
      xmlMetaByStem.get(stemKey(file.name));

    const resolveXmlImage = (rel?: string): File | undefined => {
      if (!rel || !xmlHit) return undefined;
      return imageByRelPath.get(normRelLower(joinDirAndRel(xmlHit.xmlDir, rel)));
    };

    const xmlCoverFile =
      resolveXmlImage(xmlHit?.entry.imageRelPath) ||
      resolveXmlImage(xmlHit?.entry.thumbnailRelPath) ||
      resolveXmlImage(xmlHit?.entry.marqueeRelPath);
    const xmlExtraShotFile =
      xmlCoverFile && xmlHit?.entry.thumbnailRelPath
        ? resolveXmlImage(xmlHit.entry.thumbnailRelPath)
        : undefined;
    const coverFile = xmlCoverFile || imageByStem.get(stemKey(file.name));

    const title = xmlHit?.entry.title || cleanDisplayTitle(file.name);
    const sizeKb = Math.max(1, Math.round(file.size / 1024));
    const baseline = resolveCatalogBaseline({
      platform,
      fileName: file.name,
      title,
      sizeLabel: `${sizeKb} КБ`,
    });
    const coverObjectUrl = coverFile ? URL.createObjectURL(coverFile) : undefined;
    const extraShotUrl =
      xmlExtraShotFile && xmlExtraShotFile !== coverFile
        ? URL.createObjectURL(xmlExtraShotFile)
        : undefined;
    const remoteXmlCover = xmlHit?.entry.imageUrl || xmlHit?.entry.thumbnailUrl || null;
    const remoteCoverUrl = !coverObjectUrl
      ? remoteXmlCover || getLibretroBoxartUrl(platform, baseline.libretroName)
      : null;

    const screenshots: string[] = dedupeImageUrls([
      coverObjectUrl,
      extraShotUrl,
      !coverObjectUrl ? remoteCoverUrl : null,
      xmlHit?.entry.thumbnailUrl,
    ]);

    const xmlDesc = xmlHit?.entry.description;
    const finalDesc =
      xmlDesc && !isWeakCatalogDescription(xmlDesc) ? xmlDesc : baseline.description;
    const hasRealCover = Boolean(coverObjectUrl || remoteCoverUrl);
    const hasRealDesc = Boolean(finalDesc && !isWeakCatalogDescription(finalDesc));
    const hasRichMeta = hasRealCover && hasRealDesc;
    return {
      id: `bdir-${idx}-${file.size}-${file.lastModified}`,
      fileName: file.name,
      relativePath: relPath,
      subfolder,
      title,
      canonicalKey: getCanonicalGameKey(platform, file.name || title),
      platform,
      platformLabel: PLATFORMS[platform].shortLabel,
      sizeKb,
      file,
      coverObjectUrl,
      remoteCoverUrl,
      screenshots,
      genre: xmlHit?.entry.genre || baseline.genre,
      year: xmlHit?.entry.year || baseline.year,
      developer: xmlHit?.entry.developer || baseline.developer,
      players: xmlHit?.entry.players || baseline.players,
      description: finalDesc,
      metaStatus: hasRichMeta ? 'enriched' : 'basic',
    };
  });

  games.sort((a, b) => a.title.localeCompare(b.title, 'ru'));
  return { games, rootLabel };
}

export async function collectFilesFromDirectoryHandle(
  dirHandle: FileSystemDirectoryHandle,
  prefix = '',
  maxFiles = 15000
): Promise<File[]> {
  const collected: File[] = [];
  const dirAny = dirHandle as FileSystemDirectoryHandle & {
    values: () => AsyncIterable<FileSystemHandle>;
  };

  const walk = async (handle: FileSystemDirectoryHandle, relPrefix: string) => {
    if (collected.length >= maxFiles) return;
    const iter = (handle as FileSystemDirectoryHandle & {
      values: () => AsyncIterable<FileSystemHandle>;
    }).values();
    for await (const entry of iter) {
      if (collected.length >= maxFiles) break;
      if (entry.name.startsWith('.')) continue;
      const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.kind === 'directory') {
        await walk(entry as FileSystemDirectoryHandle, relPath);
      } else if (entry.kind === 'file') {
        const cleanName = normalizeAndroidCopySuffix(entry.name);
        if (
          ARCHIVE_AND_ROM_RE.test(cleanName) ||
          IMG_RE.test(cleanName) ||
          /^gamelist\.xml$/i.test(cleanName)
        ) {
          try {
            const file = await (entry as FileSystemFileHandle).getFile();
            Object.defineProperty(file, 'webkitRelativePath', {
              value: relPath,
              configurable: true,
            });
            collected.push(file);
          } catch {
            // Skip unreadable file
          }
        }
      }
    }
  };

  void dirAny;
  await walk(dirHandle, prefix || dirHandle.name);
  return collected;
}

// --- Client-Side Universal WebDAV / HTTP Network Drive Engine (for static web hosting & direct LAN) ---

import { isHtmlOrTextRomBytes, loadRomFromBytes, type ParsedNesRom } from './romParser';
import {
  deleteNetworkShareClient,
  getAllNetworkGamesClient,
  getAllNetworkSharesClient,
  patchNetworkGamesClient,
  putNetworkShareClient,
  replaceNetworkGamesForShareClient,
  type StoredNetworkGame,
  type StoredNetworkShare,
} from './storage';

export { patchNetworkGamesClient };

const clientShareCreds = new Map<string, { username: string; password: string }>();

function hashStringShort(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function isBlockedClientHost(hostRaw: string): boolean {
  const host = hostRaw.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  return (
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
  );
}

export function normalizeClientShareUrl(rawInput: string): URL | null {
  let text = rawInput.trim().replace(/^["']|["']$/g, '');
  if (!text) return null;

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

  if (text.startsWith('/') && !text.startsWith('//') && typeof window !== 'undefined') {
    text = `${window.location.origin}${text}`;
  }

  if (!/^https?:\/\//i.test(text)) {
    const isHttpsDynamic =
      /\.(keenetic\.(link|pro|name|io)|synology\.me|myqnapcloud\.com|quickconnect\.to)\b/i.test(text);
    text = `${isHttpsDynamic ? 'https' : 'http'}://${text}`;
  }

  try {
    const u = new URL(text);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (isBlockedClientHost(u.hostname)) return null;
    if (!u.pathname.endsWith('/')) {
      u.pathname = `${u.pathname}/`;
    }
    return u;
  } catch {
    return null;
  }
}

function buildClientProbeUrls(rawUrl: string): URL[] {
  const rawTrimmed = rawUrl.trim();
  const base = normalizeClientShareUrl(rawTrimmed);
  if (!base) return [];
  const candidates: URL[] = [base];
  const noSlash = base.pathname.replace(/\/+$/, '');
  if (noSlash === '' || noSlash === '/') {
    for (const p of ['/webdav/', '/dav/']) {
      try {
        const wd = new URL(base.toString());
        wd.pathname = p;
        candidates.push(wd);
      } catch {
        // Ignore
      }
    }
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

function buildBasicAuthHeaders(creds?: { username: string; password: string }): Record<string, string> {
  if (!creds || (!creds.username && !creds.password)) return {};
  const bytes = new TextEncoder().encode(`${creds.username}:${creds.password}`);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return { Authorization: `Basic ${btoa(bin)}` };
}

interface ClientDirEntry {
  url: string;
  name: string;
  isDir: boolean;
  sizeKb: number;
}

function parseClientPropfindXml(xmlText: string, dirUrl: URL): ClientDirEntry[] {
  const entries: ClientDirEntry[] = [];
  const dirHrefNorm = decodeURIComponent(dirUrl.pathname).replace(/\/+$/, '') || '/';
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const responses = Array.from(doc.getElementsByTagName('*')).filter(
    (el) => el.localName === 'response'
  );

  for (const resp of responses) {
    const hrefEl = Array.from(resp.getElementsByTagName('*')).find((el) => el.localName === 'href');
    const rawHref = hrefEl?.textContent?.trim();
    if (!rawHref) continue;

    let resolved: URL;
    try {
      resolved = new URL(rawHref, dirUrl);
    } catch {
      continue;
    }
    if (resolved.hostname.toLowerCase() !== dirUrl.hostname.toLowerCase()) continue;

    const pathNorm = decodeURIComponent(resolved.pathname).replace(/\/+$/, '') || '/';
    if (pathNorm === dirHrefNorm) continue;

    const hasCollection = Array.from(resp.getElementsByTagName('*')).some(
      (el) => el.localName === 'collection'
    );
    const isDir = hasCollection || resolved.pathname.endsWith('/');
    const seg = pathNorm.split('/').filter(Boolean).pop() || '';
    if (!seg) continue;

    const sizeEl = Array.from(resp.getElementsByTagName('*')).find(
      (el) => el.localName === 'getcontentlength'
    );
    const sizeBytes = Number(sizeEl?.textContent?.trim() || 0);
    const sizeKb = sizeBytes > 0 ? Math.max(1, Math.round(sizeBytes / 1024)) : 32;
    const finalUrl = resolved.toString();

    entries.push({
      url: isDir && !finalUrl.endsWith('/') ? `${finalUrl}/` : finalUrl,
      name: seg,
      isDir,
      sizeKb,
    });
  }
  return entries;
}

function parseClientHtmlAutoIndex(htmlText: string, dirUrl: URL): ClientDirEntry[] {
  const entries: ClientDirEntry[] = [];
  const seen = new Set<string>();
  const dirPath = dirUrl.pathname.endsWith('/') ? dirUrl.pathname : `${dirUrl.pathname}/`;
  const doc = new DOMParser().parseFromString(htmlText, 'text/html');

  for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
    const hrefRaw = (a.getAttribute('href') || '').trim();
    const label = (a.textContent || '').trim();
    if (!hrefRaw || hrefRaw.startsWith('#') || hrefRaw.startsWith('?') || hrefRaw.startsWith('mailto:')) {
      continue;
    }
    if (hrefRaw === '../' || hrefRaw === '..' || /^parent directory$/i.test(label)) continue;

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

    let sizeKb = 0;
    if (!isDir) {
      const trailing = (a.nextSibling?.textContent || '').trim();
      const sizeMatch = trailing.match(/(\d+(?:\.\d+)?)\s*([KMG]?)\s*$/i);
      if (sizeMatch) {
        const num = Number(sizeMatch[1]) || 0;
        const unit = (sizeMatch[2] || '').toUpperCase();
        if (unit === 'G') sizeKb = Math.round(num * 1024 * 1024);
        else if (unit === 'M') sizeKb = Math.round(num * 1024);
        else if (unit === 'K') sizeKb = Math.round(num);
        else sizeKb = Math.max(1, Math.round(num / 1024));
      } else {
        sizeKb = 32;
      }
    }

    entries.push({
      url: cleanHref,
      name,
      isDir,
      sizeKb,
    });
  }
  return entries;
}

function withTimeoutFetch(
  input: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  return fetch(input, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

async function listClientRemoteDir(
  dirUrl: URL,
  preferredKind: 'webdav' | 'http' | 'auto',
  creds?: { username: string; password: string },
  timeoutMs = 8000,
  isProbe = false
): Promise<{ kind: 'webdav' | 'http'; entries: ClientDirEntry[] }> {
  const authHeaders = buildBasicAuthHeaders(creds);
  const romsPath = appUrl('roms');
  const isRouterRomsPath = dirUrl.pathname === romsPath || dirUrl.pathname.startsWith(`${romsPath}/`);

  if (!isRouterRomsPath && (preferredKind === 'webdav' || preferredKind === 'auto')) {
    let authErr: Error | null = null;
    let networkOrAbortErr = false;
    try {
      const res = await withTimeoutFetch(
        dirUrl.toString(),
        {
          method: 'PROPFIND',
          headers: {
            ...authHeaders,
            Depth: '1',
            'Content-Type': 'application/xml; charset=utf-8',
          },
          body: '<?xml version="1.0" encoding="utf-8"?><D:propfind xmlns:D="DAV:"><D:prop><D:resourcetype/><D:getcontentlength/></D:prop></D:propfind>',
        },
        timeoutMs
      );
      if (res.status === 401 || res.status === 403) {
        authErr = new Error('Сервер запросил логин и пароль (HTTP 401/403).');
      } else if (
        res.status === 207 ||
        (res.ok && (res.headers.get('content-type') || '').toLowerCase().includes('xml'))
      ) {
        const xml = await res.text();
        return { kind: 'webdav', entries: parseClientPropfindXml(xml, dirUrl) };
      }
    } catch {
      networkOrAbortErr = true;
    }
    if (authErr) throw authErr;
    // During discovery probes, don't spend a second timeout on GET if host didn't even accept TCP/CORS
    if (isProbe && networkOrAbortErr) {
      throw new Error('Узел недоступен');
    }
  }

  const res = await withTimeoutFetch(
    dirUrl.toString(),
    {
      method: 'GET',
      headers: authHeaders,
    },
    timeoutMs
  );
  if (res.status === 401 || res.status === 403) {
    throw new Error('Требуется авторизация на сервере (HTTP 401/403).');
  }
  if (!res.ok) {
    throw new Error(`Сетевой сервер вернул HTTP ${res.status}`);
  }
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const body = await res.text();
  if (ct.includes('xml') || body.includes('<D:multistatus') || body.includes('<multistatus')) {
    return { kind: 'webdav', entries: parseClientPropfindXml(body, dirUrl) };
  }
  return { kind: 'http', entries: parseClientHtmlAutoIndex(body, dirUrl) };
}

export async function testClientNetworkShare(params: {
  url: string;
  username?: string;
  password?: string;
}): Promise<{
  ok: true;
  resolvedUrl: string;
  kind: 'webdav' | 'http';
  sampleCount: number;
}> {
  const probes = buildClientProbeUrls(params.url);
  if (probes.length === 0) {
    throw new Error('Укажите корректный HTTP/WebDAV URL сетевого диска.');
  }
  const creds =
    params.username || params.password
      ? { username: (params.username || '').trim(), password: params.password || '' }
      : undefined;

  let lastErr: Error = new Error('Браузер не смог подключиться к сетевому адресу.');
  for (const probe of probes) {
    try {
      const listed = await listClientRemoteDir(probe, 'auto', creds);
      return {
        ok: true,
        resolvedUrl: probe.toString(),
        kind: listed.kind,
        sampleCount: listed.entries.length,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/401|403|авториз|логин/i.test(msg)) {
        throw err instanceof Error ? err : new Error(msg);
      }
      const isMixedContent =
        typeof window !== 'undefined' &&
        window.location.protocol === 'https:' &&
        probe.protocol === 'http:';
      if (isMixedContent) {
        lastErr = new Error(
          `Страница открыта по HTTPS, поэтому браузер блокирует прямой запрос к незашифрованному HTTP-адресу ${probe.hostname}. Укажите HTTPS-адрес вашего WebDAV/NAS или откройте примонтированную SMB/WebDAV папку кнопкой «Открыть папку с устройства».`
        );
      } else {
        lastErr = new Error(
          `Прямое подключение из браузера к ${probe.hostname} заблокировано политикой CORS сервера или адрес недоступен. Разрешите CORS (Access-Control-Allow-Origin) на WebDAV/NAS или нажмите «Открыть папку с устройства» для примонтированного SMB/WebDAV/USB-диска.`
        );
      }
    }
  }
  throw lastErr;
}

export async function connectAndScanClientNetworkShare(params: {
  url: string;
  label?: string;
  username?: string;
  password?: string;
  defaultPlatform?: ConsolePlatformId | 'auto';
  onProgress?: (info: { scannedDirs: number; foundGames: number; matchedArt: number }) => void;
}): Promise<{ share: StoredNetworkShare; games: StoredNetworkGame[] }> {
  const probed = await testClientNetworkShare({
    url: params.url,
    username: params.username,
    password: params.password,
  });

  const cleanUrl = probed.resolvedUrl;
  const parsedUrl = new URL(cleanUrl);
  const pathSeg = parsedUrl.pathname.replace(/\/+$/, '').split('/').filter(Boolean).pop();
  const fallbackLabel = pathSeg ? `${parsedUrl.hostname} (${decodeURIComponent(pathSeg)})` : parsedUrl.hostname;
  const shareId = `cnet-${hashStringShort(cleanUrl.toLowerCase())}`;
  const hasAuth = Boolean((params.username || '').trim() || params.password);
  const creds = hasAuth
    ? { username: (params.username || '').trim(), password: params.password || '' }
    : undefined;
  if (creds) clientShareCreds.set(shareId, creds);

  const share: StoredNetworkShare = {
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
    clientSide: true,
  };
  await putNetworkShareClient(share);

  const games = await scanExistingClientNetworkShare(share, creds, params.onProgress);
  return { share: { ...share, scanning: false, totalGames: games.length, lastScanAt: Date.now() }, games };
}

export async function scanExistingClientNetworkShare(
  share: StoredNetworkShare,
  explicitCreds?: { username: string; password: string },
  onProgress?: (info: { scannedDirs: number; foundGames: number; matchedArt: number }) => void
): Promise<StoredNetworkGame[]> {
  const creds = explicitCreds || clientShareCreds.get(share.id);
  if (explicitCreds) clientShareCreds.set(share.id, explicitCreds);

  const rootUrl = new URL(share.baseUrl);
  const queue: URL[] = [rootUrl];
  const visited = new Set<string>();
  const romEntries: Array<{
    url: string;
    relPath: string;
    subfolder: string;
    fileName: string;
    ext: string;
    sizeKb: number;
  }> = [];
  const imageByStem = new Map<string, string>();
  const imageByRelPath = new Map<string, string>();
  const gamelistUrls: Array<{ url: string; dirUrl: string; dirRel: string }> = [];
  const catalogJsonUrls: Array<{ url: string; dirUrl: string; dirRel: string }> = [];
  let scannedDirs = 0;

  while (queue.length > 0 && scannedDirs < 800) {
    const cur = queue.shift()!;
    const key = cur.toString();
    if (visited.has(key)) continue;
    visited.add(key);
    scannedDirs++;

    let listed: { kind: 'webdav' | 'http'; entries: ClientDirEntry[] };
    try {
      listed = await listClientRemoteDir(cur, share.kind, creds);
    } catch {
      continue;
    }

    for (const ent of listed.entries) {
      if (ent.name.startsWith('.')) continue;
      if (ent.isDir) {
        queue.push(new URL(ent.url));
        continue;
      }
      const cleanName = normalizeAndroidCopySuffix(ent.name);
      if (/^retrobox-catalog\.json$/i.test(cleanName)) {
        let dirRel = '';
        try {
          const eu = new URL(cur.toString());
          if (eu.pathname.startsWith(rootUrl.pathname)) {
            dirRel = decodeURIComponent(eu.pathname.slice(rootUrl.pathname.length)).replace(/\/+$/, '');
          }
        } catch {
          // Ignore
        }
        catalogJsonUrls.push({ url: ent.url, dirUrl: cur.toString(), dirRel });
        continue;
      }
      if (GAMELIST_XML_RE.test(cleanName)) {
        let dirRel = '';
        try {
          const eu = new URL(cur.toString());
          if (eu.pathname.startsWith(rootUrl.pathname)) {
            dirRel = decodeURIComponent(eu.pathname.slice(rootUrl.pathname.length)).replace(/\/+$/, '');
          }
        } catch {
          // Ignore
        }
        gamelistUrls.push({ url: ent.url, dirUrl: cur.toString(), dirRel });
        continue;
      }
      if (IMG_RE.test(cleanName)) {
        let imgRel = ent.name;
        try {
          const eu = new URL(ent.url);
          if (eu.pathname.startsWith(rootUrl.pathname)) {
            imgRel = decodeURIComponent(eu.pathname.slice(rootUrl.pathname.length));
          }
        } catch {
          // Keep fileName
        }
        imageByRelPath.set(normRelLower(imgRel), ent.url);
        const k = stemKey(cleanName);
        if (k && !imageByStem.has(k)) {
          imageByStem.set(k, ent.url);
        }
        continue;
      }
      if (ARCHIVE_AND_ROM_RE.test(cleanName)) {
        let relPath = ent.name;
        try {
          const eu = new URL(ent.url);
          if (eu.pathname.startsWith(rootUrl.pathname)) {
            relPath = decodeURIComponent(eu.pathname.slice(rootUrl.pathname.length));
          }
        } catch {
          // Keep fileName
        }
        const parts = relPath.split('/').filter(Boolean);
        const subfolder = parts.length > 1 ? parts.slice(0, -1).join('/') : '';
        const dotIdx = cleanName.lastIndexOf('.');
        const ext = dotIdx >= 0 ? cleanName.slice(dotIdx).toLowerCase() : '';
        romEntries.push({
          url: ent.url,
          relPath,
          subfolder,
          fileName: ent.name,
          ext,
          sizeKb: ent.sizeKb,
        });
      }
    }
    onProgress?.({ scannedDirs, foundGames: romEntries.length, matchedArt: imageByStem.size });
  }

  // Parse any gamelist.xml files found on the router USB disk / WebDAV share
  const xmlMetaByRelPath = new Map<string, { entry: ParsedGamelistEntry; dirUrl: string; dirRel: string }>();
  const xmlMetaByFileName = new Map<string, { entry: ParsedGamelistEntry; dirUrl: string; dirRel: string }>();
  const xmlMetaByStem = new Map<string, { entry: ParsedGamelistEntry; dirUrl: string; dirRel: string }>();

  for (const gl of gamelistUrls.slice(0, 40)) {
    try {
      const res = await withTimeoutFetch(gl.url, { headers: buildBasicAuthHeaders(creds) }, 12000);
      if (!res.ok) continue;
      const xmlText = await res.text();
      const parsed = parseGamelistXmlClient(xmlText);
      for (const entry of parsed) {
        const rec = { entry, dirUrl: gl.dirUrl, dirRel: gl.dirRel };
        if (entry.relPath) {
          xmlMetaByRelPath.set(normRelLower(joinDirAndRel(gl.dirRel, entry.relPath)), rec);
        }
        if (entry.fileName) {
          xmlMetaByFileName.set(entry.fileName.toLowerCase(), rec);
          const sk = stemKey(entry.fileName);
          if (sk && !xmlMetaByStem.has(sk)) {
            xmlMetaByStem.set(sk, rec);
          }
        }
      }
    } catch {
      // Skip unreadable gamelist.xml
    }
  }

  // Parse any retrobox-catalog.json packs found on the USB drive (highest-fidelity offline pack format)
  interface PackJsonGame {
    title?: string;
    description?: string;
    developer?: string;
    year?: string;
    genre?: string;
    players?: string;
    coverUrl?: string | null;
    screenshots?: string[];
    romUrl?: string | null;
    romFileName?: string | null;
    crc32?: string;
    popRank?: number;
    bestRank?: number;
  }
  const packMetaByRelPath = new Map<string, { entry: PackJsonGame; dirRel: string }>();
  const packMetaByFileName = new Map<string, { entry: PackJsonGame; dirRel: string }>();

  for (const cat of catalogJsonUrls.slice(0, 20)) {
    try {
      const res = await withTimeoutFetch(cat.url, { headers: buildBasicAuthHeaders(creds) }, 15000);
      if (!res.ok) continue;
      const data = (await res.json()) as { format?: string; games?: PackJsonGame[] };
      if (!data || !Array.isArray(data.games)) continue;
      for (const entry of data.games) {
        const rec = { entry, dirRel: cat.dirRel };
        if (entry.romUrl) {
          packMetaByRelPath.set(normRelLower(joinDirAndRel(cat.dirRel, entry.romUrl)), rec);
        }
        if (entry.romFileName) {
          packMetaByFileName.set(entry.romFileName.toLowerCase(), rec);
        }
      }
    } catch {
      // Skip unreadable catalog json
    }
  }

  let matchedArtCount = 0;
  const folderFallback: ConsolePlatformId =
    share.defaultPlatform !== 'auto' ? share.defaultPlatform : detectPlatformFromPath(share.baseUrl, 'nes');

  const games: StoredNetworkGame[] = romEntries.map((rf) => {
    const plat = detectPlatformFromPath(`${rf.fileName} ${rf.relPath} ${share.baseUrl}`, folderFallback);
    const packHit =
      packMetaByRelPath.get(normRelLower(rf.relPath)) ||
      packMetaByFileName.get(rf.fileName.toLowerCase());
    const xmlHit =
      xmlMetaByRelPath.get(normRelLower(rf.relPath)) ||
      xmlMetaByFileName.get(rf.fileName.toLowerCase()) ||
      xmlMetaByStem.get(stemKey(rf.fileName));

    // Only resolve XML/pack image references that actually exist on disk (no fabricated 404 URLs)
    const resolveExistingLocalImage = (rel: string | null | undefined, dirRel: string): string | null => {
      if (!rel) return null;
      const joined = normRelLower(joinDirAndRel(dirRel, rel));
      const matchedLocal = imageByRelPath.get(joined);
      if (matchedLocal) return matchedLocal;
      const baseName = rel.split('/').pop() || '';
      if (baseName) {
        const byBase = imageByStem.get(stemKey(baseName));
        if (byBase) return byBase;
      }
      return null;
    };

    const resolveExistingXmlImageUrl = (rel?: string): string | null =>
      xmlHit ? resolveExistingLocalImage(rel, xmlHit.dirRel) : null;

    const displayTitle = packHit?.entry.title || xmlHit?.entry.title || cleanDisplayTitle(rf.fileName);
    const baseline = resolveCatalogBaseline({
      platform: plat,
      fileName: rf.fileName,
      title: displayTitle,
      sizeLabel: `${rf.sizeKb} КБ`,
    });

    const packShots: string[] = [];
    if (packHit && !share.hasAuth) {
      const candidates = [
        packHit.entry.coverUrl,
        ...(Array.isArray(packHit.entry.screenshots) ? packHit.entry.screenshots : []),
      ];
      for (const rel of candidates) {
        const resolved = resolveExistingLocalImage(rel, packHit.dirRel);
        if (resolved && !packShots.includes(resolved)) packShots.push(resolved);
      }
    }

    const xmlHttpCover = normalizePreferredCoverUrl(
      xmlHit?.entry.imageUrl || xmlHit?.entry.thumbnailUrl
    );
    const localImgCover =
      packShots[0] ||
      (!share.hasAuth
        ? resolveExistingXmlImageUrl(xmlHit?.entry.imageRelPath) ||
          resolveExistingXmlImageUrl(xmlHit?.entry.thumbnailRelPath) ||
          resolveExistingXmlImageUrl(xmlHit?.entry.marqueeRelPath) ||
          imageByStem.get(stemKey(rf.fileName)) ||
          imageByStem.get(stemKey(displayTitle)) ||
          null
        : null);
    const builtinLibCover = getLibretroBoxartUrl(plat, baseline.libretroName);
    const coverUrl = localImgCover || xmlHttpCover || builtinLibCover || null;
    if (localImgCover || xmlHttpCover || builtinLibCover) matchedArtCount++;

    const extraThumb =
      normalizePreferredCoverUrl(xmlHit?.entry.thumbnailUrl) ||
      (!share.hasAuth ? resolveExistingXmlImageUrl(xmlHit?.entry.thumbnailRelPath) : null);
    const screenshots: string[] = dedupeImageUrls([coverUrl, ...packShots, extraThumb]);

    const packDesc = packHit?.entry.description;
    const xmlDesc = xmlHit?.entry.description;
    const finalDesc =
      packDesc && !isWeakCatalogDescription(packDesc)
        ? packDesc
        : xmlDesc && !isWeakCatalogDescription(xmlDesc)
          ? xmlDesc
          : baseline.description;
    const hasVerifiedCover = Boolean(localImgCover || xmlHttpCover || (baseline.matchedBuiltin && builtinLibCover));
    const hasRealDesc = Boolean(finalDesc && !isWeakCatalogDescription(finalDesc));

    return {
      id: `cnetg-${hashStringShort(rf.url)}`,
      shareId: share.id,
      fileUrl: rf.url,
      relativePath: rf.relPath,
      subfolder: rf.subfolder,
      fileName: rf.fileName,
      title: displayTitle,
      searchTitle: baseline.matchedBuiltin ? baseline.canonicalTitle : displayTitle,
      canonicalKey: getCanonicalGameKey(plat, rf.fileName || displayTitle),
      platform: plat,
      platformLabel: PLATFORMS[plat].shortLabel,
      sizeKb: rf.sizeKb,
      ext: rf.ext,
      coverUrl,
      screenshots,
      description: finalDesc,
      developer: packHit?.entry.developer || xmlHit?.entry.developer || baseline.developer,
      year: packHit?.entry.year || xmlHit?.entry.year || baseline.year,
      genre: packHit?.entry.genre || xmlHit?.entry.genre || baseline.genre,
      players: packHit?.entry.players || xmlHit?.entry.players || baseline.players,
      crc32: packHit?.entry.crc32,
      popRank: packHit?.entry.popRank,
      bestRank: packHit?.entry.bestRank,
      metaStatus: hasVerifiedCover && hasRealDesc ? 'enriched' : 'basic',
      clientSide: true,
    };
  });

  await replaceNetworkGamesForShareClient(share.id, games);
  await putNetworkShareClient({
    ...share,
    totalGames: games.length,
    matchedArtCount,
    lastScanAt: Date.now(),
    scanning: false,
    error: undefined,
  });

  return games;
}

export async function downloadAndParseClientNetworkRom(
  game: StoredNetworkGame
): Promise<ParsedNesRom> {
  const creds = clientShareCreds.get(game.shareId);
  const res = await withTimeoutFetch(
    game.fileUrl,
    {
      headers: buildBasicAuthHeaders(creds),
    },
    25000
  );
  if (res.status === 401 || res.status === 403) {
    throw new Error('Требуется авторизация на сетевом диске — нажмите «Обновить» на диске и введите логин/пароль.');
  }
  if (!res.ok) {
    throw new Error(`Сетевой сервер вернул HTTP ${res.status} при загрузке ROM.`);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > 48 * 1024 * 1024) {
    throw new Error('Размер файла превышает 48 МБ.');
  }
  if (isHtmlOrTextRomBytes(bytes)) {
    throw new Error('Вместо ROM-файла сервер вернул HTML-страницу.');
  }
  return loadRomFromBytes(bytes, game.fileName, game.platform);
}

export async function listAllClientNetworkShares(): Promise<StoredNetworkShare[]> {
  return getAllNetworkSharesClient();
}

export async function listAllClientNetworkGames(): Promise<StoredNetworkGame[]> {
  return getAllNetworkGamesClient();
}

export async function removeClientNetworkShare(shareId: string): Promise<void> {
  clientShareCreds.delete(shareId);
  await deleteNetworkShareClient(shareId);
}

export interface ClientBrowseFolder {
  name: string;
  url: string;
}

export interface ClientBrowseRomFile {
  name: string;
  url: string;
  sizeKb: number;
}

export interface ClientDirectoryListing {
  currentUrl: string;
  kind: 'webdav' | 'http';
  folders: ClientBrowseFolder[];
  romFiles: ClientBrowseRomFile[];
  otherFilesCount: number;
}

export async function browseClientNetworkDirectory(params: {
  url: string;
  username?: string;
  password?: string;
}): Promise<ClientDirectoryListing> {
  const normalized = normalizeClientShareUrl(params.url);
  if (!normalized) {
    throw new Error('Укажите корректный адрес папки или сервера.');
  }
  const creds =
    params.username || params.password
      ? { username: (params.username || '').trim(), password: params.password || '' }
      : undefined;

  const listed = await listClientRemoteDir(normalized, 'auto', creds);
  const folders: ClientBrowseFolder[] = [];
  const romFiles: ClientBrowseRomFile[] = [];
  let otherFilesCount = 0;

  for (const ent of listed.entries) {
    if (ent.name.startsWith('.')) continue;
    if (ent.isDir) {
      folders.push({ name: ent.name, url: ent.url });
    } else if (ARCHIVE_AND_ROM_RE.test(normalizeAndroidCopySuffix(ent.name))) {
      romFiles.push({ name: ent.name, url: ent.url, sizeKb: ent.sizeKb });
    } else {
      otherFilesCount++;
    }
  }

  folders.sort((a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true }));
  romFiles.sort((a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true }));

  return {
    currentUrl: normalized.toString(),
    kind: listed.kind,
    folders,
    romFiles,
    otherFilesCount,
  };
}

export interface DiscoveredClientShare {
  id: string;
  url: string;
  label: string;
  host: string;
  port: number;
  kind: 'webdav' | 'http' | 'local-mount';
  vendorHint: string;
  requiresAuth: boolean;
  sampleCount: number;
  folderNames?: string[];
  alreadyConnected: boolean;
  source: 'lan-scan' | 'hostname-probe' | 'os-mount';
  localPath?: string;
}

export async function discoverClientNetworkShares(options?: {
  subnet?: string;
  connectedUrls?: string[];
  onItem?: (item: DiscoveredClientShare) => void;
}): Promise<{
  items: DiscoveredClientShare[];
  mixedContentBlocked: boolean;
  probedTargets: number;
}> {
  const isHttpsPage =
    typeof window !== 'undefined' && window.location.protocol === 'https:';
  const connectedSet = new Set((options?.connectedUrls || []).map((u) => u.toLowerCase()));
  const items: DiscoveredClientShare[] = [];
  const seenUrls = new Set<string>();

  type ProbeCandidate = {
    url: string;
    label: string;
    host: string;
    port: number;
    source: 'lan-scan' | 'hostname-probe';
  };

  const probeOne = async (cand: ProbeCandidate, timeoutMs: number) => {
    try {
      const listed = await listClientRemoteDir(new URL(cand.url), 'auto', undefined, timeoutMs, true);
      if (cand.url.endsWith('/roms/') && listed.entries.length === 0) return;
      if (seenUrls.has(cand.url)) return;
      seenUrls.add(cand.url);
      const folderNames = listed.entries
        .filter((e) => e.isDir && !e.name.startsWith('.'))
        .map((e) => e.name)
        .slice(0, 12);
      const item: DiscoveredClientShare = {
        id: `disc-${hashStringShort(cand.url)}`,
        url: cand.url,
        label: cand.label,
        host: cand.host,
        port: cand.port,
        kind: listed.kind,
        vendorHint: cand.url.endsWith('/roms/')
          ? 'USB-диски на роутере (/roms/)'
          : listed.kind === 'webdav'
            ? 'WebDAV-сервер'
            : 'HTTP-каталог',
        requiresAuth: false,
        sampleCount: listed.entries.length,
        folderNames,
        alreadyConnected: connectedSet.has(cand.url.toLowerCase()),
        source: cand.source,
      };
      items.push(item);
      options?.onItem?.(item);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/401|403|авториз/i.test(msg)) {
        if (seenUrls.has(cand.url)) return;
        seenUrls.add(cand.url);
        const item: DiscoveredClientShare = {
          id: `disc-${hashStringShort(cand.url)}`,
          url: cand.url,
          label: cand.label,
          host: cand.host,
          port: cand.port,
          kind: 'webdav',
          vendorHint: 'Защищённый WebDAV / NAS',
          requiresAuth: true,
          sampleCount: 0,
          alreadyConnected: connectedSet.has(cand.url.toLowerCase()),
          source: cand.source,
        };
        items.push(item);
        options?.onItem?.(item);
      }
    }
  };

  let probedTargets = 0;

  // Phase 1: Instant probe for same-origin router /roms/ (~20ms)
  if (typeof window !== 'undefined' && window.location.origin) {
    const loc = window.location;
    const samePort = Number(loc.port || (loc.protocol === 'https:' ? 443 : 80));
    probedTargets++;
    await probeOne(
      {
        url: `${loc.origin}${appUrl('roms/')}`,
        label: `USB-диски роутера (${loc.hostname})`,
        host: loc.hostname,
        port: samePort,
        source: 'hostname-probe',
      },
      2000
    );
  }

  // Phase 2: Fast parallel LAN scan (capped to current subnet unless explicit subnet entered, max ~1.2s)
  const rawSubnet = (options?.subnet || '').trim();
  const subnetMatch = rawSubnet.match(/^(\d{1,3}\.\d{1,3}\.\d{1,3})/);
  const locHostSubnet =
    typeof window !== 'undefined'
      ? window.location.hostname.match(/^(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/)?.[1]
      : undefined;

  const secondaryCandidates: ProbeCandidate[] = [];
  if (!isHttpsPage) {
    const targetPrefix =
      subnetMatch?.[1] ||
      (locHostSubnet && !locHostSubnet.startsWith('127.') && !locHostSubnet.startsWith('169.254.')
        ? locHostSubnet
        : '192.168.1');

    if (!targetPrefix.startsWith('127.') && !targetPrefix.startsWith('169.254.') && !targetPrefix.startsWith('0.')) {
      for (const lastOctet of [1, 10]) {
        const ip = `${targetPrefix}.${lastOctet}`;
        secondaryCandidates.push(
          { url: `http://${ip}/webdav/`, label: `WebDAV (${ip})`, host: ip, port: 80, source: 'lan-scan' },
          { url: `http://${ip}:5005/`, label: `NAS WebDAV (${ip}:5005)`, host: ip, port: 5005, source: 'lan-scan' }
        );
      }
      secondaryCandidates.push({
        url: `http://${targetPrefix}.10:8080/`,
        label: `HTTP-каталог (${targetPrefix}.10:8080)`,
        host: `${targetPrefix}.10`,
        port: 8080,
        source: 'lan-scan',
      });
    }
    secondaryCandidates.push(
      { url: 'http://keenetic.net/webdav/', label: 'WebDAV (keenetic.net)', host: 'keenetic.net', port: 80, source: 'hostname-probe' },
      { url: 'http://synology.local/webdav/', label: 'WebDAV (synology.local)', host: 'synology.local', port: 80, source: 'hostname-probe' }
    );
  } else if (rawSubnet && !/^\d+\.\d+\.\d+/.test(rawSubnet)) {
    const normalized = normalizeClientShareUrl(rawSubnet);
    if (normalized && normalized.protocol === 'https:') {
      secondaryCandidates.push({
        url: normalized.toString(),
        label: normalized.hostname,
        host: normalized.hostname,
        port: Number(normalized.port || 443),
        source: 'hostname-probe',
      });
    }
  }

  if (secondaryCandidates.length > 0) {
    probedTargets += secondaryCandidates.length;
    await Promise.race([
      Promise.all(secondaryCandidates.map((c) => probeOne(c, 1100))),
      new Promise<void>((resolve) => setTimeout(resolve, 1600)),
    ]);
  }

  return {
    items,
    mixedContentBlocked: isHttpsPage,
    probedTargets,
  };
}

interface StaticPackCatalogGame {
  platform?: string;
  title?: string;
  description?: string;
  developer?: string;
  year?: string;
  genre?: string;
  players?: string;
  coverUrl?: string | null;
  screenshots?: string[];
  romUrl?: string | null;
  romFileName?: string | null;
  sizeKb?: number;
  crc32?: string;
  popRank?: number;
  bestRank?: number;
}

function resolvePackImageUrl(rootUrl: URL, raw: string | null | undefined): string | null {
  const clean = (raw || '').trim();
  if (!clean) return null;
  if (/^https?:\/\//i.test(clean)) return normalizePreferredCoverUrl(clean);
  try {
    return new URL(clean.replace(/^\.\//, ''), rootUrl).toString();
  } catch {
    return null;
  }
}

export function buildPackGameFromParts(params: {
  rootUrl: URL;
  shareId: string;
  romRel: string;
  title?: string;
  description?: string;
  developer?: string;
  year?: string;
  genre?: string;
  players?: string;
  coverRel?: string | null;
  screenshotRels?: string[];
  sizeKb?: number;
  crc32?: string;
  popRank?: number;
  bestRank?: number;
  platformHint?: string;
}): StoredNetworkGame | null {
  const { rootUrl, shareId } = params;
  const romRel = params.romRel.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  if (!romRel) return null;
  const fileName = romRel.split('/').pop() || romRel;
  if (!ARCHIVE_AND_ROM_RE.test(fileName)) return null;

  let fileUrl: string;
  try {
    fileUrl = new URL(romRel, rootUrl).toString();
  } catch {
    return null;
  }

  const hint =
    params.platformHint && params.platformHint in PLATFORMS
      ? (params.platformHint as ConsolePlatformId)
      : undefined;
  let plat = hint || detectPlatformFromPath(`${fileName} ${romRel} ${rootUrl.pathname}`, 'nes');
  const extPlatform = detectPlatformFromFileName(fileName);
  if (plat === 'gb' && extPlatform === 'gbc') {
    plat = 'gbc';
  }
  const displayTitle = params.title?.trim() || cleanDisplayTitle(fileName);
  const baseline = resolveCatalogBaseline({
    platform: plat,
    fileName,
    title: displayTitle,
    sizeLabel: params.sizeKb ? `${params.sizeKb} КБ` : undefined,
  });

  const coverUrl = resolvePackImageUrl(rootUrl, params.coverRel);
  const screenshots: string[] = dedupeImageUrls([
    coverUrl,
    ...(params.screenshotRels || []).map((rel) => resolvePackImageUrl(rootUrl, rel)),
  ]);

  const finalDesc =
    params.description && !isWeakCatalogDescription(params.description)
      ? params.description
      : baseline.description;
  const hasRealDesc = Boolean(finalDesc && !isWeakCatalogDescription(finalDesc));
  const parts = romRel.split('/').filter(Boolean);
  const subfolder = parts.length > 1 ? parts.slice(0, -1).join('/') : '';
  const dotIdx = fileName.lastIndexOf('.');
  const ext = dotIdx >= 0 ? fileName.slice(dotIdx).toLowerCase() : '';

  return {
    id: `cnetg-${hashStringShort(fileUrl)}`,
    shareId,
    fileUrl,
    relativePath: romRel,
    subfolder,
    fileName,
    title: displayTitle,
    searchTitle: baseline.matchedBuiltin ? baseline.canonicalTitle : displayTitle,
    canonicalKey: getCanonicalGameKey(plat, fileName || displayTitle),
    platform: plat,
    platformLabel: PLATFORMS[plat].shortLabel,
    sizeKb: params.sizeKb || 0,
    ext,
    coverUrl,
    screenshots,
    description: finalDesc,
    developer: params.developer || baseline.developer,
    year: params.year || baseline.year,
    genre: params.genre || baseline.genre,
    players: params.players || baseline.players,
    crc32: params.crc32,
    popRank: params.popRank,
    bestRank: params.bestRank,
    metaStatus: coverUrl && hasRealDesc ? 'enriched' : 'basic',
    clientSide: true,
  };
}

/**
 * Static hosting without directory listing (GitHub Pages, Netlify, nginx without autoindex):
 * indexes the offline pack directly from /roms/retrobox-catalog.json or /roms/gamelist.xml.
 */
async function indexStaticPackFromManifest(
  rootUrl: URL
): Promise<{ share: StoredNetworkShare; games: StoredNetworkGame[] } | null> {
  const shareId = `cnet-${hashStringShort(rootUrl.toString().toLowerCase())}`;
  const games: StoredNetworkGame[] = [];

  try {
    const catalogUrl = new URL('retrobox-catalog.json', rootUrl).toString();
    const res = await withTimeoutFetch(catalogUrl, {}, 20000);
    if (res.ok) {
      const data = (await res.json()) as { games?: StaticPackCatalogGame[] };
      if (data && Array.isArray(data.games)) {
        for (const g of data.games) {
          const romRel = (g.romUrl || g.romFileName || '').trim();
          if (!romRel) continue;
          const game = buildPackGameFromParts({
            rootUrl,
            shareId,
            romRel,
            title: g.title,
            description: g.description,
            developer: g.developer,
            year: g.year,
            genre: g.genre,
            players: g.players,
            coverRel: g.coverUrl,
            screenshotRels: Array.isArray(g.screenshots) ? g.screenshots : [],
            sizeKb: g.sizeKb,
            crc32: g.crc32,
            popRank: g.popRank,
            bestRank: g.bestRank,
            platformHint: g.platform,
          });
          if (game) games.push(game);
        }
      }
    }
  } catch {
    // Ignore missing or invalid catalog json
  }

  if (games.length === 0) {
    try {
      const xmlUrl = new URL('gamelist.xml', rootUrl).toString();
      const res = await withTimeoutFetch(xmlUrl, {}, 15000);
      if (res.ok) {
        const xmlText = await res.text();
        for (const entry of parseGamelistXmlClient(xmlText)) {
          if (!entry.relPath) continue;
          const game = buildPackGameFromParts({
            rootUrl,
            shareId,
            romRel: entry.relPath,
            title: entry.title,
            description: entry.description,
            developer: entry.developer,
            year: entry.year,
            genre: entry.genre,
            players: entry.players,
            coverRel: entry.imageRelPath || entry.imageUrl,
            screenshotRels: [entry.thumbnailRelPath || entry.thumbnailUrl].filter(
              (v): v is string => Boolean(v)
            ),
          });
          if (game) games.push(game);
        }
      }
    } catch {
      // Ignore missing or invalid gamelist
    }
  }

  if (games.length === 0) return null;

  const matchedArtCount = games.filter((g) => Boolean(g.coverUrl)).length;
  const share: StoredNetworkShare = {
    id: shareId,
    baseUrl: rootUrl.toString(),
    label: `Офлайн-пак (${rootUrl.hostname})`,
    kind: 'http',
    defaultPlatform: 'auto',
    hasAuth: false,
    addedAt: Date.now(),
    lastScanAt: Date.now(),
    totalGames: games.length,
    matchedArtCount,
    scanning: false,
    clientSide: true,
  };
  await putNetworkShareClient(share);
  await replaceNetworkGamesForShareClient(share.id, games);
  return { share, games };
}

let routerAutoScanPromise: Promise<StoredNetworkGame[]> | null = null;

/**
 * On static Keenetic router hosting, automatically detects and indexes same-origin /roms/
 * when no network share is stored yet (or when forced via refresh button).
 */
export async function autoConnectRouterRomsIfNeeded(forceRescan = false): Promise<StoredNetworkGame[]> {
  if (typeof window === 'undefined' || !window.location?.origin) return [];
  if (routerAutoScanPromise) return routerAutoScanPromise;

  routerAutoScanPromise = (async () => {
    try {
      const existingShares = await listAllClientNetworkShares().catch(() => []);
      const existingGames = await listAllClientNetworkGames().catch(() => []);
      const routerUrl = `${window.location.origin}${appUrl('roms/')}`;
      const routerShare = existingShares.find(
        (s) => s.baseUrl.toLowerCase() === routerUrl.toLowerCase()
      );

      if (routerShare && !forceRescan && existingGames.length > 0) {
        return existingGames;
      }
      if (!forceRescan && existingGames.length > 0) {
        return existingGames;
      }

      const rootUrl = new URL(routerUrl);
      // Fast path: offline pack manifest right at /roms/ (static hosting or router alias to the pack)
      const directManifest = await indexStaticPackFromManifest(rootUrl).catch(() => null);
      if (directManifest && directManifest.games.length > 0) {
        return directManifest.games;
      }

      const listed = await listClientRemoteDir(rootUrl, 'http', undefined, 2500, true).catch(
        () => null
      );
      if (!listed || listed.entries.length === 0) {
        return existingGames;
      }

      // Pack may live in a subfolder of the USB disk (e.g. /roms/Archiv/roms/retrobox-pack/)
      const topDirs = listed.entries
        .filter((e) => e.isDir && !e.name.startsWith('.'))
        .slice(0, 8);
      for (const dir of topDirs) {
        const dirUrl = dir.url.endsWith('/') ? dir.url : `${dir.url}/`;
        for (const suffix of ['retrobox-pack/', 'RetroBoxPack/', 'roms/retrobox-pack/', 'roms/']) {
          const candidate = new URL(suffix, dirUrl);
          const found = await indexStaticPackFromManifest(candidate).catch(() => null);
          if (found && found.games.length > 0) {
            return found.games;
          }
        }
      }

      if (routerShare) {
        return await scanExistingClientNetworkShare(routerShare);
      }
      const { games } = await connectAndScanClientNetworkShare({
        label: `USB-диски роутера (${window.location.hostname})`,
        url: routerUrl,
        defaultPlatform: 'auto',
      });
      return games;
    } catch {
      return [];
    } finally {
      routerAutoScanPromise = null;
    }
  })();

  return routerAutoScanPromise;
}
