import crypto from 'crypto';
import {
  decodeHtmlEntities,
  SERVER_PLATFORM_LABELS,
  stripHtmlTags,
  type InternetGameEntry,
  type ServerPlatformId,
} from './parsers.ts';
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
} from './emuLandParser.ts';

export { detectPlatformFromEmuLandPath, normalizeEmuLandUrl };
export type { EmuLandDetailResult, EmuLandVariant };

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

let anubisCookie = '';
let anubisUpdatedAt = 0;
let anubisInFlight: Promise<string> | null = null;

const detailCache = new Map<string, { fetchedAt: number; detail: EmuLandDetailResult }>();

function extractCookies(res: Response): string {
  const headersObj = res.headers as unknown as { getSetCookie?: () => string[] };
  if (typeof headersObj.getSetCookie === 'function') {
    const arr = headersObj.getSetCookie();
    if (arr && arr.length > 0) {
      return arr.map((c) => c.split(';')[0]).filter(Boolean).join('; ');
    }
  }
  const raw = res.headers.get('set-cookie');
  if (!raw) return '';
  return raw
    .split(/,(?=[^;]+?=)/)
    .map((c) => c.split(';')[0].trim())
    .filter(Boolean)
    .join('; ');
}

function mergeCookies(prev: string, next: string): string {
  const map = new Map<string, string>();
  for (const part of `${prev}; ${next}`.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      map.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim());
    }
  }
  return [...map.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

async function solveAnubisIfNeeded(
  initialHtml: string,
  initialRes: Response,
  targetUrl: string
): Promise<string> {
  const match = initialHtml.match(/<script id=["']anubis_challenge["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!match) return anubisCookie;

  if (anubisInFlight) {
    return anubisInFlight;
  }

  anubisInFlight = (async () => {
    const preCookie = extractCookies(initialRes);
    const parsed = JSON.parse(match[1]) as {
      rules?: { difficulty?: number };
      challenge?: { id?: string; randomData?: string };
    };
    const diff = parsed.rules?.difficulty || 4;
    const randomData = parsed.challenge?.randomData || '';
    const challengeId = parsed.challenge?.id || '';
    if (!randomData || !challengeId) {
      throw new Error('Не удалось прочитать challenge Anubis на emu-land.net');
    }

    const prefix = '0'.repeat(diff);
    const t0 = Date.now();
    let nonce = 0;
    let hash = '';
    while (nonce < 2_000_000) {
      hash = crypto.createHash('sha256').update(randomData + nonce).digest('hex');
      if (hash.startsWith(prefix)) break;
      nonce++;
    }
    const elapsed = Math.max(15, Date.now() - t0);
    const targetPath = new URL(targetUrl).pathname || '/';
    const passUrl =
      `${EMU_ORIGIN}/.within.website/x/cmd/anubis/api/pass-challenge` +
      `?id=${encodeURIComponent(challengeId)}` +
      `&response=${encodeURIComponent(hash)}` +
      `&nonce=${nonce}` +
      `&elapsedTime=${elapsed}` +
      `&redir=${encodeURIComponent(targetPath)}`;

    const pr = await fetch(passUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
      headers: {
        'User-Agent': USER_AGENT,
        ...(preCookie ? { Cookie: preCookie } : {}),
      },
    });
    const nextCookie = extractCookies(pr);
    anubisCookie = mergeCookies(preCookie, nextCookie);
    anubisUpdatedAt = Date.now();
    return anubisCookie;
  })();

  try {
    return await anubisInFlight;
  } finally {
    anubisInFlight = null;
  }
}

export async function emuLandFetchText(
  pathOrUrl: string,
  extraHeaders: Record<string, string> = {}
): Promise<string> {
  const url = pathOrUrl.startsWith('http')
    ? pathOrUrl
    : `${EMU_ORIGIN}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;

  const cookieAgeOk = anubisCookie && Date.now() - anubisUpdatedAt < 24 * 60 * 60 * 1000;
  let cookieToUse = cookieAgeOk ? anubisCookie : '';

  const res = await fetch(url, {
    signal: AbortSignal.timeout(12000),
    headers: {
      'User-Agent': USER_AGENT,
      Referer: `${EMU_ORIGIN}/`,
      ...(cookieToUse ? { Cookie: cookieToUse } : {}),
      ...extraHeaders,
    },
  });

  const text = await res.text();
  if (text.includes('anubis_challenge')) {
    cookieToUse = await solveAnubisIfNeeded(text, res, url);
    const retry = await fetch(url, {
      signal: AbortSignal.timeout(12000),
      headers: {
        'User-Agent': USER_AGENT,
        Referer: `${EMU_ORIGIN}/`,
        ...(cookieToUse ? { Cookie: cookieToUse } : {}),
        ...extraHeaders,
      },
    });
    if (!retry.ok) {
      throw new Error(`Emu-Land вернул ошибку HTTP ${retry.status}`);
    }
    return await retry.text();
  }

  if (!res.ok) {
    throw new Error(`Emu-Land вернул ошибку HTTP ${res.status}`);
  }
  return text;
}

const browseCatalogCache = new Map<
  string,
  { fetchedAt: number; entries: InternetGameEntry[]; page: number; totalPages: number }
>();

export async function browseEmuLandCatalog(params: {
  platform?: string;
  section?: string;
  page?: number;
}): Promise<{ entries: InternetGameEntry[]; page: number; totalPages: number }> {
  const platKey = !params.platform || params.platform === 'all' ? 'all' : params.platform.toLowerCase();
  const rawSec = (params.section || 'top').toLowerCase();
  const section = /^(top|best|0-9|misc|homebrew|[a-z])$/.test(rawSec) ? rawSec : 'top';
  const page = Math.max(1, Number(params.page || 1));

  const cacheKey = `${platKey}:${section}:${page}`;
  const cached = browseCatalogCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 20 * 60 * 1000) {
    return { entries: cached.entries, page: cached.page, totalPages: cached.totalPages };
  }

  const pageSuffix = page > 1 ? `/${page}` : '';

  if (platKey === 'all') {
    const targets: Array<{ basePath: string; plat: ServerPlatformId }> = [
      { basePath: '/consoles/dendy', plat: 'nes' },
      { basePath: '/consoles/genesis', plat: 'md' },
      { basePath: '/consoles/snes', plat: 'snes' },
      { basePath: '/portable/gba', plat: 'gba' },
      { basePath: '/portable/gb', plat: 'gb' },
    ];
    const settled = await Promise.allSettled(
      targets.map(async (t) => {
        const html = await emuLandFetchText(`${t.basePath}/roms/${section}${pageSuffix}`);
        return {
          items: parseBrowseFcontainers(html, t.plat).slice(0, 6),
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
    const safePage = Math.min(page, totalPages);
    browseCatalogCache.set(cacheKey, {
      fetchedAt: Date.now(),
      entries: interleaved,
      page: safePage,
      totalPages,
    });
    return { entries: interleaved, page: safePage, totalPages };
  }

  const route = PLATFORM_TO_EMULAND[platKey] || PLATFORM_TO_EMULAND.nes;
  const html = await emuLandFetchText(`${route.basePath}/roms/${section}${pageSuffix}`);
  const entries = parseBrowseFcontainers(html, route.platform);
  const totalPages = parseEmuLandTotalPages(html);
  const safePage = Math.min(page, totalPages);

  browseCatalogCache.set(cacheKey, {
    fetchedAt: Date.now(),
    entries,
    page: safePage,
    totalPages,
  });
  return { entries, page: safePage, totalPages };
}

export async function browseEmuLandPopular(platform: string): Promise<InternetGameEntry[]> {
  const res = await browseEmuLandCatalog({ platform, section: 'top', page: 1 });
  return res.entries;
}

export async function searchEmuLandGames(params: {
  q?: string;
  platform?: string;
}): Promise<InternetGameEntry[]> {
  const rawQ = (params.q || '').trim();
  const plat = (params.platform || 'all').trim().toLowerCase();

  if (!rawQ) {
    return browseEmuLandPopular(plat);
  }

  const q = normalizeEmuLandSearchQuery(rawQ);
  const route = plat !== 'all' ? PLATFORM_TO_EMULAND[plat] : undefined;
  const searchUrl = route
    ? `/search_games?q=${encodeURIComponent(q)}&id=${route.id}`
    : `/search_games?q=${encodeURIComponent(q)}`;

  const html = await emuLandFetchText(searchUrl);
  return parseEmuLandSearchHtml(html, plat);
}

export async function fetchEmuLandGameDetails(
  detailPathOrUrl: string,
  preferRussian = false
): Promise<EmuLandDetailResult> {
  const normalizedPath = detailPathOrUrl.startsWith('http')
    ? new URL(detailPathOrUrl).pathname
    : detailPathOrUrl.startsWith('/')
      ? detailPathOrUrl
      : `/${detailPathOrUrl}`;

  const cacheKey = `${normalizedPath}:${preferRussian ? 'ru' : 'std'}`;
  const cached = detailCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 30 * 60 * 1000) {
    return cached.detail;
  }

  const html = await emuLandFetchText(normalizedPath);
  const parsed = parseEmuLandDetailHtml(html, normalizedPath, preferRussian);

  let variants: EmuLandVariant[] = [];
  if (parsed.mflPath) {
    const mflHtml = await emuLandFetchText(parsed.mflPath, {
      'X-Requested-With': 'XMLHttpRequest',
      Referer: `${EMU_ORIGIN}${normalizedPath}`,
    });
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

  const detail: EmuLandDetailResult = {
    title: parsed.title,
    platform: parsed.platform,
    platformLabel: SERVER_PLATFORM_LABELS[parsed.platform],
    genre: parsed.info.genre,
    players: parsed.info.players,
    developer: parsed.info.developer,
    year: parsed.info.year,
    description: parsed.description,
    coverUrl: parsed.screenshots[0] || null,
    screenshots: parsed.screenshots,
    pageUrl: `${EMU_ORIGIN}${normalizedPath}`,
    variants: variants.slice(0, 24),
    defaultVariant: variants[0] || null,
  };

  detailCache.set(cacheKey, { fetchedAt: Date.now(), detail });
  return detail;
}

export async function resolveEmuLandDownloadUrl(mflOrFileUrl: string): Promise<string> {
  const url = mflOrFileUrl.startsWith('http')
    ? mflOrFileUrl
    : `${EMU_ORIGIN}${mflOrFileUrl.startsWith('/') ? '' : '/'}${mflOrFileUrl}`;

  if (/act=getmfl/i.test(url) && !/[?&]fid=\d+/i.test(url)) {
    throw new Error('Ссылка Emu-Land ведёт на список версий (act=getmfl), а не на файл ROM.');
  }

  if (!anubisCookie) {
    await emuLandFetchText('/');
  }

  const doRequest = async () =>
    fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(12000),
      headers: {
        'User-Agent': USER_AGENT,
        Referer: `${EMU_ORIGIN}/`,
        ...(anubisCookie ? { Cookie: anubisCookie } : {}),
      },
    });

  let res = await doRequest();
  if (res.status === 200) {
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html')) {
      const html = await res.text();
      if (html.includes('anubis_challenge')) {
        await solveAnubisIfNeeded(html, res, url);
        res = await doRequest();
      } else {
        throw new Error('Emu-Land вернул HTML-страницу вместо архива ROM.');
      }
    }
  }

  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get('location');
    if (loc) {
      if (loc.startsWith('//')) return `https:${loc}`;
      if (loc.startsWith('/')) return `${EMU_ORIGIN}${loc}`;
      return loc;
    }
  }

  return url;
}

export function getEmuLandFetchHeaders(): Record<string, string> {
  return {
    'User-Agent': USER_AGENT,
    Referer: `${EMU_ORIGIN}/`,
    ...(anubisCookie ? { Cookie: anubisCookie } : {}),
  };
}

void decodeHtmlEntities;
void stripHtmlTags;
