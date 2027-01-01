import {
  SERVER_PLATFORM_LABELS,
  type InternetGameEntry,
  type ServerPlatformId,
} from '../../server/parsers';
import {
  detectPlatformFromEmuLandPath,
  EMU_ORIGIN,
  normalizeEmuLandSearchQuery,
  normalizeEmuLandUrl,
  parseBrowseFcontainers,
  parseEmuLandDetailHtml,
  parseEmuLandSearchHtml,
  parseEmuLandTotalPages,
  parseMflVariants,
  PLATFORM_TO_EMULAND,
  type EmuLandDetailResult,
  type EmuLandVariant,
} from '../../server/emuLandParser';

export const EMU_PROXY_PREFIX = '/emu-proxy';
export const EMU_SS_PROXY_PREFIX = '/emu-ss-proxy';
export const EMU_DL_PROXY_PREFIX = '/emu-dl-proxy';

const ALL_PLATFORM_TARGETS: Array<{ basePath: string; plat: ServerPlatformId }> = [
  { basePath: '/consoles/dendy', plat: 'nes' },
  { basePath: '/consoles/genesis', plat: 'md' },
  { basePath: '/consoles/snes', plat: 'snes' },
  { basePath: '/portable/gba', plat: 'gba' },
  { basePath: '/portable/gb', plat: 'gb' },
];

function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const padded = new Uint8Array((((bytes.length + 9 + 63) >> 6) << 6));
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLen / 0x100000000));
  view.setUint32(padded.length - 4, bitLen >>> 0);

  const k = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + k[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }

  return Array.from(h)
    .map((x) => x.toString(16).padStart(8, '0'))
    .join('');
}

async function solveAnubisThroughProxy(html: string, upstreamPath: string): Promise<boolean> {
  const match = html.match(/<script id=["']anubis_challenge["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!match) return false;
  let parsed: {
    rules?: { difficulty?: number };
    challenge?: { id?: string; randomData?: string };
  } | null = null;
  try {
    parsed = JSON.parse(match[1].trim());
  } catch {
    return false;
  }
  if (!parsed?.challenge?.randomData || !parsed.challenge.id) return false;

  const diff = parsed.rules?.difficulty || 4;
  const prefix = '0'.repeat(diff);
  const randomData = parsed.challenge.randomData;
  const t0 = Date.now();
  let nonce = 0;
  let hash = '';
  while (nonce < 2_000_000) {
    hash = sha256Hex(randomData + nonce);
    if (hash.startsWith(prefix)) break;
    nonce++;
  }
  const elapsed = Math.max(15, Date.now() - t0);
  const passUrl =
    `${EMU_PROXY_PREFIX}/.within.website/x/cmd/anubis/api/pass-challenge` +
    `?id=${encodeURIComponent(parsed.challenge.id)}` +
    `&response=${encodeURIComponent(hash)}` +
    `&nonce=${nonce}` +
    `&elapsedTime=${elapsed}` +
    `&redir=${encodeURIComponent(upstreamPath)}`;
  try {
    await fetch(passUrl, { redirect: 'follow', credentials: 'same-origin', signal: AbortSignal.timeout(10000) });
    return true;
  } catch {
    return false;
  }
}

export async function emuLandFetchTextProxy(pathOrUrl: string, timeoutMs = 15000): Promise<string> {
  const path = pathOrUrl.startsWith(EMU_PROXY_PREFIX)
    ? pathOrUrl
    : `${EMU_PROXY_PREFIX}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
  const res = await fetch(path, { credentials: 'same-origin', signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) {
    throw new Error(`Emu-Land вернул ошибку HTTP ${res.status}`);
  }
  const text = await res.text();
  if (!text.includes('anubis_challenge')) return text;
  const upstreamPath = path.slice(EMU_PROXY_PREFIX.length) || '/';
  const solved = await solveAnubisThroughProxy(text, upstreamPath);
  if (!solved) return text;
  const retry = await fetch(path, { credentials: 'same-origin', signal: AbortSignal.timeout(timeoutMs) });
  if (!retry.ok) {
    throw new Error(`Emu-Land вернул ошибку HTTP ${retry.status}`);
  }
  return await retry.text();
}

export function toEmuLandProxyUrl(raw: string | null | undefined): string | null {
  const norm = normalizeEmuLandUrl(raw);
  if (!norm) return null;
  try {
    const u = new URL(norm);
    if (/(^|\.)ss\.emu-land\.net$/i.test(u.hostname)) {
      return `${EMU_SS_PROXY_PREFIX}${u.pathname}${u.search}`;
    }
    if (/(^|\.)dl\.emu-land\.net$/i.test(u.hostname)) {
      return `${EMU_DL_PROXY_PREFIX}${u.pathname}${u.search}`;
    }
    if (/(^|\.)emu-land\.net$/i.test(u.hostname)) {
      return `${EMU_PROXY_PREFIX}${u.pathname}${u.search}`;
    }
    return norm;
  } catch {
    return norm;
  }
}

function mapEntryToProxy(entry: InternetGameEntry): InternetGameEntry {
  return {
    ...entry,
    coverUrl: toEmuLandProxyUrl(entry.coverUrl),
    screenshots: (entry.screenshots || []).map((s) => toEmuLandProxyUrl(s) || s),
  };
}

export async function browseEmuLandCatalogClient(params: {
  platform?: string;
  section?: string;
  page?: number;
}): Promise<{ entries: InternetGameEntry[]; page: number; totalPages: number }> {
  const platKey = !params.platform || params.platform === 'all' ? 'all' : params.platform.toLowerCase();
  const rawSec = (params.section || 'top').toLowerCase();
  const section = /^(top|best|0-9|misc|homebrew|[a-z])$/.test(rawSec) ? rawSec : 'top';
  const page = Math.max(1, Number(params.page || 1));
  const pageSuffix = page > 1 ? `/${page}` : '';

  if (platKey === 'all') {
    const settled = await Promise.allSettled(
      ALL_PLATFORM_TARGETS.map(async (t) => {
        const html = await emuLandFetchTextProxy(`${t.basePath}/roms/${section}${pageSuffix}`);
        return {
          items: parseBrowseFcontainers(html, t.plat).slice(0, 6).map(mapEntryToProxy),
          totalPages: parseEmuLandTotalPages(html),
        };
      })
    );
    const fulfilled = settled
      .filter(
        (r): r is PromiseFulfilledResult<{ items: InternetGameEntry[]; totalPages: number }> =>
          r.status === 'fulfilled'
      )
      .map((r) => r.value);
    const interleaved: InternetGameEntry[] = [];
    const lists = fulfilled.map((f) => f.items);
    const maxLen = Math.max(0, ...lists.map((l) => l.length));
    for (let idx = 0; idx < maxLen; idx++) {
      for (const list of lists) {
        if (list[idx]) interleaved.push(list[idx]);
      }
    }
    const totalPages = Math.max(1, ...fulfilled.map((f) => f.totalPages));
    return { entries: interleaved, page: Math.min(page, totalPages), totalPages };
  }

  const route = PLATFORM_TO_EMULAND[platKey] || PLATFORM_TO_EMULAND.nes;
  const html = await emuLandFetchTextProxy(`${route.basePath}/roms/${section}${pageSuffix}`);
  const entries = parseBrowseFcontainers(html, route.platform).map(mapEntryToProxy);
  const totalPages = parseEmuLandTotalPages(html);
  return { entries, page: Math.min(page, totalPages), totalPages };
}

export async function searchEmuLandGamesClient(params: {
  q?: string;
  platform?: string;
}): Promise<InternetGameEntry[]> {
  const rawQ = (params.q || '').trim();
  const plat = (params.platform || 'all').trim().toLowerCase();
  if (!rawQ) {
    const res = await browseEmuLandCatalogClient({ platform: plat, section: 'top', page: 1 });
    return res.entries;
  }
  const q = normalizeEmuLandSearchQuery(rawQ);
  const route = plat !== 'all' ? PLATFORM_TO_EMULAND[plat] : undefined;
  const searchPath = route
    ? `/search_games?q=${encodeURIComponent(q)}&id=${route.id}`
    : `/search_games?q=${encodeURIComponent(q)}`;
  const html = await emuLandFetchTextProxy(searchPath);
  return parseEmuLandSearchHtml(html, plat).map(mapEntryToProxy);
}

export async function fetchEmuLandDetailClient(
  detailPathOrUrl: string,
  preferRussian = false
): Promise<EmuLandDetailResult> {
  const normalizedPath = detailPathOrUrl.startsWith('http')
    ? new URL(detailPathOrUrl).pathname
    : detailPathOrUrl.startsWith('/')
      ? detailPathOrUrl
      : `/${detailPathOrUrl}`;

  const html = await emuLandFetchTextProxy(normalizedPath);
  const parsed = parseEmuLandDetailHtml(html, normalizedPath, preferRussian);

  let variants: EmuLandVariant[] = [];
  if (parsed.mflPath) {
    const mflHtml = await emuLandFetchTextProxy(parsed.mflPath);
    variants = parseMflVariants(mflHtml, preferRussian);
  } else if (parsed.directHref) {
    const href = parsed.directHref;
    variants = [
      {
        fid: 'direct',
        label: `${parsed.title}.zip`,
        sizeLabel: 'ZIP',
        group: 'Основные',
        mflUrl: href.startsWith('http') ? href : `${EMU_ORIGIN}${href}`,
        isRussian: false,
      },
    ];
  }

  const screenshots = parsed.screenshots
    .map((s) => toEmuLandProxyUrl(s))
    .filter((s): s is string => Boolean(s));

  return {
    title: parsed.title,
    platform: parsed.platform,
    platformLabel: SERVER_PLATFORM_LABELS[parsed.platform],
    genre: parsed.info.genre,
    players: parsed.info.players,
    developer: parsed.info.developer,
    year: parsed.info.year,
    description: parsed.description,
    coverUrl: screenshots[0] || null,
    screenshots,
    pageUrl: `${EMU_ORIGIN}${normalizedPath}`,
    variants: variants
      .slice(0, 24)
      .map((v) => ({ ...v, mflUrl: toEmuLandProxyUrl(v.mflUrl) || v.mflUrl })),
    defaultVariant: null,
  };
}

export async function downloadEmuLandRomClient(
  mflUrl: string,
  fileName: string
): Promise<{ bytes: Uint8Array; fileName: string }> {
  const proxyUrl = mflUrl.startsWith('/') ? mflUrl : toEmuLandProxyUrl(mflUrl) || mflUrl;
  const res = await fetch(proxyUrl, { redirect: 'follow', credentials: 'same-origin', signal: AbortSignal.timeout(90000) });
  if (!res.ok) {
    throw new Error(`Emu-Land вернул ошибку HTTP ${res.status}`);
  }
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/html')) {
    const html = await res.text();
    if (html.includes('anubis_challenge')) {
      const upstreamPath = proxyUrl.startsWith(EMU_PROXY_PREFIX)
        ? proxyUrl.slice(EMU_PROXY_PREFIX.length)
        : '/';
      const solved = await solveAnubisThroughProxy(html, upstreamPath);
      if (solved) {
        const retry = await fetch(proxyUrl, { redirect: 'follow', credentials: 'same-origin', signal: AbortSignal.timeout(90000) });
        if (retry.ok) {
          const retryCt = (retry.headers.get('content-type') || '').toLowerCase();
          if (!retryCt.includes('text/html')) {
            const buf = new Uint8Array(await retry.arrayBuffer());
            return { bytes: buf, fileName };
          }
        }
      }
    }
    throw new Error('Emu-Land вернул страницу вместо архива ROM. Попробуйте ещё раз.');
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  return { bytes, fileName };
}

export { detectPlatformFromEmuLandPath };
