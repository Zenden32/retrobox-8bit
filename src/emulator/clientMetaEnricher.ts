import type { ConsolePlatformId } from './platforms';
import { isWeakCatalogDescription, resolveCatalogBaseline } from './retroCatalogDb';
import { isServerOnlyApiUrl, normalizePreferredCoverUrl } from './runtimeMode';

export const LIBRETRO_SYSTEM_DIRS: Partial<Record<ConsolePlatformId, string>> = {
  nes: 'Nintendo - Nintendo Entertainment System',
  md: 'Sega - Mega Drive - Genesis',
  snes: 'Nintendo - Super Nintendo Entertainment System',
  gb: 'Nintendo - Game Boy',
  gbc: 'Nintendo - Game Boy Color',
  gba: 'Nintendo - Game Boy Advance',
  sms: 'Sega - Master System - Mark III',
};

export const LIBRETRO_GITHUB_REPOS: Partial<Record<ConsolePlatformId, string>> = {
  nes: 'Nintendo_-_Nintendo_Entertainment_System',
  md: 'Sega_-_Mega_Drive_-_Genesis',
  snes: 'Nintendo_-_Super_Nintendo_Entertainment_System',
  gb: 'Nintendo_-_Game_Boy',
  gbc: 'Nintendo_-_Game_Boy_Color',
  gba: 'Nintendo_-_Game_Boy_Advance',
  sms: 'Sega_-_Master_System_-_Mark III',
};

// Fix space typo in SMS repo constant safely
LIBRETRO_GITHUB_REPOS.sms = 'Sega_-_Master_System_-_Mark_III';

export interface ClientEnrichedMeta {
  description: string;
  developer: string;
  year: string;
  genre: string;
  players: string;
  coverUrl: string | null;
  screenshots: string[];
  matchedBuiltin: boolean;
}

export interface ParsedGamelistEntry {
  relPath: string;
  fileName: string;
  title?: string;
  description?: string;
  developer?: string;
  year?: string;
  genre?: string;
  players?: string;
  imageRelPath?: string;
  thumbnailRelPath?: string;
  marqueeRelPath?: string;
  imageUrl?: string;
  thumbnailUrl?: string;
}

function sanitizeLibretroName(name: string): string {
  return name.replace(/[&*/:`<>?\\|"]/g, '_').trim();
}

export function buildLibretroMirrorUrls(
  platform: ConsolePlatformId | 'other',
  folder: 'Named_Boxarts' | 'Named_Snaps' | 'Named_Titles',
  candidateName: string
): string[] {
  if (!candidateName || platform === 'other') return [];
  const repo = LIBRETRO_GITHUB_REPOS[platform];
  if (!repo) return [];
  const encodedName = encodeURIComponent(sanitizeLibretroName(candidateName));
  return [
    `https://cdn.jsdelivr.net/gh/libretro-thumbnails/${repo}@master/${folder}/${encodedName}.png`,
    `https://raw.githubusercontent.com/libretro-thumbnails/${repo}/master/${folder}/${encodedName}.png`,
    `https://fastly.jsdelivr.net/gh/libretro-thumbnails/${repo}@master/${folder}/${encodedName}.png`,
    `https://gcore.jsdelivr.net/gh/libretro-thumbnails/${repo}@master/${folder}/${encodedName}.png`,
  ];
}

export function buildLibretroImageUrl(
  platform: ConsolePlatformId | 'other',
  folder: 'Named_Boxarts' | 'Named_Snaps' | 'Named_Titles',
  candidateName: string
): string | null {
  const mirrors = buildLibretroMirrorUrls(platform, folder, candidateName);
  return mirrors[0] || null;
}

export function getLibretroBoxartUrl(
  platform: ConsolePlatformId | 'other',
  libretroName?: string
): string | null {
  if (!libretroName) return null;
  return buildLibretroImageUrl(platform, 'Named_Boxarts', libretroName);
}

function probeImageLoads(url: string, timeoutMs = 2600): Promise<boolean> {
  if (typeof Image === 'undefined') return Promise.resolve(false);
  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve(ok);
    };
    const timer = setTimeout(() => done(false), timeoutMs);
    img.onload = () => done(img.naturalWidth > 0);
    img.onerror = () => done(false);
    img.referrerPolicy = 'no-referrer';
    img.src = url;
  });
}

async function probeFirstWorkingMirror(
  urls: string[],
  timeoutMs = 2200
): Promise<string | null> {
  if (urls.length === 0) return null;
  return new Promise((resolve) => {
    let remaining = urls.length;
    let resolved = false;
    for (const url of urls) {
      void probeImageLoads(url, timeoutMs).then((ok) => {
        if (resolved) return;
        if (ok) {
          resolved = true;
          resolve(url);
          return;
        }
        remaining--;
        if (remaining === 0) resolve(null);
      });
    }
  });
}

export function normalizeRomTitleVariants(rawTitle: string): string[] {
  const base = rawTitle
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[_.]+/g, ' ')
    .replace(/\s*[-–—]\s*(rus|russian|eng|usa|eur|jpn|pal|ntsc|rev\s*\w*|v\d+[.\d]*|beta|demo|hack|unl|pc10|vs).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  const variants: string[] = [];
  const push = (v: string) => {
    const clean = v.replace(/\s+/g, ' ').trim();
    if (clean && !variants.includes(clean)) variants.push(clean);
  };

  push(base);

  // Add Title Case variant (Libretro uses Title Case like "Sonic The Hedgehog")
  const titleCased = base.replace(/\b([a-z])/g, (m) => m.toUpperCase());
  push(titleCased);

  // Convert trailing ", The" / ", A" / ", An" to leading article and vice versa
  const articleMatch = base.match(/^(.+),\s*(The|A|An)$/i);
  if (articleMatch) {
    const moved = `${articleMatch[2]} ${articleMatch[1]}`;
    push(moved);
    push(moved.replace(/\b([a-z])/g, (m) => m.toUpperCase()));
  } else {
    const leadingMatch = base.match(/^(The|A|An)\s+(.+)$/i);
    if (leadingMatch) {
      const moved = `${leadingMatch[2]}, ${leadingMatch[1]}`;
      push(moved);
      push(moved.replace(/\b([a-z])/g, (m) => m.toUpperCase()));
    }
  }

  // Handle "Title - Subtitle" (try colon/hyphen/base variants)
  if (base.includes(' - ')) {
    push(base.split(' - ')[0]);
  }

  // Handle "&" vs "and"
  if (base.includes('&')) push(base.replace(/&/g, 'and'));
  if (/\band\b/i.test(base)) push(base.replace(/\band\b/gi, '&'));

  // Handle common Roman <-> Arabic numeral suffixes
  const romanMap: Array<[RegExp, string]> = [
    [/\bII\b$/, '2'],
    [/\bIII\b$/, '3'],
    [/\bIV\b$/, '4'],
    [/\bV\b$/, '5'],
    [/\b2$/, 'II'],
    [/\b3$/, 'III'],
    [/\b4$/, 'IV'],
  ];
  for (const [rx, rep] of romanMap) {
    if (rx.test(base)) push(base.replace(rx, rep));
  }

  return variants;
}

const WIKI_PLATFORM_HINT: Partial<Record<ConsolePlatformId, string>> = {
  nes: 'NES video game',
  md: 'Sega Genesis video game',
  snes: 'SNES video game',
  gb: 'Game Boy video game',
  gbc: 'Game Boy Color video game',
  gba: 'Game Boy Advance video game',
  sms: 'Master System video game',
};

async function fetchJsonWithTimeout(url: string, timeoutMs = 3000): Promise<unknown> {
  if (typeof fetch === 'undefined') return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('json')) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function cleanWikiExtract(raw?: string): string | undefined {
  if (!raw) return undefined;
  const text = raw.replace(/\s+/g, ' ').trim();
  if (text.length < 40) return undefined;
  return text.length > 420 ? `${text.slice(0, 417).replace(/\s+\S*$/, '')}…` : text;
}

const wikiInfoCache = new Map<string, { coverUrl: string | null; description?: string }>();

async function fetchWikipediaInfoClient(params: {
  platform: ConsolePlatformId | 'other';
  title: string;
}): Promise<{ coverUrl: string | null; description?: string }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { coverUrl: null };
  }
  const cleanTitle = normalizeRomTitleVariants(params.title)[0];
  if (!cleanTitle || cleanTitle.length < 2) return { coverUrl: null };

  const cacheKey = `${params.platform}:${cleanTitle.toLowerCase()}`;
  const cached = wikiInfoCache.get(cacheKey);
  if (cached) return cached;

  const hint =
    params.platform !== 'other' ? WIKI_PLATFORM_HINT[params.platform] || 'video game' : 'video game';
  const looksLikeGameRe =
    /video game|platformer|arcade|nintendo|sega|genesis|mega drive|game boy|famicom|shooter|action game|role-playing|puzzle|beat 'em up|nes\b|snes\b|видеоигр|компьютерн\S* игр|платформер|приставк|аркад|шутер|экшн|квест|головолом/;
  const normKey = cleanTitle.toLowerCase().split(' ').find((w) => w.length >= 2) || cleanTitle.toLowerCase();

  let bestCover: string | null = null;
  let bestDescRu: string | undefined;
  let bestDescEn: string | undefined;

  const queries: Array<{ lang: 'ru' | 'en'; q: string; direct?: boolean }> = [
    { lang: 'ru', q: `${cleanTitle} игра` },
    { lang: 'en', q: cleanTitle, direct: true },
    { lang: 'en', q: `${cleanTitle} ${hint}` },
  ];

  // Query RU + EN direct in parallel for speed
  await Promise.all(
    queries.map(async ({ lang, q, direct }) => {
      if (direct) {
        const directUrl = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
          q.replace(/ /g, '_')
        )}`;
        const res = (await fetchJsonWithTimeout(directUrl, 3200)) as {
          type?: string;
          extract?: string;
          thumbnail?: { source?: string };
          originalimage?: { source?: string };
        } | null;
        if (!res || res.type === 'disambiguation') return;
        const extractLower = (res.extract || '').toLowerCase();
        if (!looksLikeGameRe.test(extractLower)) return;
        const img = res.thumbnail?.source || res.originalimage?.source || null;
        if (img && !/\.svg($|\?)/i.test(img) && !bestCover) bestCover = img;
        const clean = cleanWikiExtract(res.extract);
        if (clean) {
          if (lang === 'ru' && !bestDescRu) bestDescRu = clean;
          if (lang === 'en' && !bestDescEn) bestDescEn = clean;
        }
        return;
      }

      const apiUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
        q
      )}&gsrlimit=3&prop=pageimages|extracts&piprop=thumbnail&pithumbsize=640&exintro=1&explaintext=1&exsentences=3&format=json&origin=*`;
      const data = (await fetchJsonWithTimeout(apiUrl, 3200)) as {
        query?: {
          pages?: Record<
            string,
            {
              title?: string;
              extract?: string;
              thumbnail?: { source?: string };
            }
          >;
        };
      } | null;

      const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
      for (const page of pages) {
        const text = `${page.title || ''} ${page.extract || ''}`.toLowerCase();
        if (!text.includes(normKey) || !looksLikeGameRe.test(text)) continue;
        const img = page.thumbnail?.source || null;
        if (img && !/\.svg($|\?)/i.test(img) && !bestCover) {
          bestCover = img;
        }
        const clean = cleanWikiExtract(page.extract);
        if (clean) {
          if (lang === 'ru' && !bestDescRu) bestDescRu = clean;
          if (lang === 'en' && !bestDescEn) bestDescEn = clean;
        }
        if (bestDescRu && bestCover) break;
      }
    })
  );

  const result = {
    coverUrl: bestCover,
    description: bestDescRu || bestDescEn,
  };
  wikiInfoCache.set(cacheKey, result);
  return result;
}

export async function probeLibretroArtClient(params: {
  platform: ConsolePlatformId | 'other';
  fileName?: string;
  title: string;
  libretroName?: string;
}): Promise<{ coverUrl: string | null; screenshots: string[] }> {
  if (params.platform === 'other' || !LIBRETRO_SYSTEM_DIRS[params.platform]) {
    return { coverUrl: null, screenshots: [] };
  }
  const exactStem = (params.fileName || '').replace(/\.[a-z0-9]+$/i, '').trim();
  const titleVariants = normalizeRomTitleVariants(params.title);
  const stemVariants = exactStem ? normalizeRomTitleVariants(exactStem) : [];
  const allClean = [...new Set([...titleVariants, ...stemVariants])];

  const regionSuffixes =
    params.platform === 'md'
      ? ['(USA, Europe)', '(USA)', '(World)', '(Europe)', '(Japan)']
      : ['(USA)', '(World)', '(Europe)', '(Japan)', '(USA, Europe)'];
  const candidates: string[] = [];
  const push = (v: string) => {
    const clean = v.trim();
    if (clean && !candidates.includes(clean)) candidates.push(clean);
  };

  if (params.libretroName) push(params.libretroName);
  // Interleave top regions across cleaned variants (so GoodGen/No-Intro names match even if variant 0 differs in casing/article)
  for (const suf of regionSuffixes) {
    for (const variant of allClean.slice(0, 3)) {
      push(`${variant} ${suf}`);
    }
  }
  if (exactStem && !/\[[!bho]|goodgen/i.test(exactStem)) {
    push(exactStem);
  }
  for (const variant of allClean.slice(0, 2)) {
    push(variant);
  }

  // Probe top boxart candidates in parallel across jsDelivr + GitHub Raw
  const boxUrls = candidates.slice(0, 10).flatMap((name) =>
    buildLibretroMirrorUrls(params.platform, 'Named_Boxarts', name).slice(0, 2)
  );
  const hitBox = await probeFirstWorkingMirror(boxUrls, 2400);
  if (hitBox) {
    const originPrefix = hitBox.replace(/\/Named_Boxarts\/.*$/, '');
    const filePart = hitBox.split('/Named_Boxarts/')[1];
    const snapUrl = `${originPrefix}/Named_Snaps/${filePart}`;
    const titleUrl = `${originPrefix}/Named_Titles/${filePart}`;
    const [hasSnap, hasTitle] = await Promise.all([
      probeImageLoads(snapUrl, 2000),
      probeImageLoads(titleUrl, 2000),
    ]);
    const screenshots = [hitBox];
    if (hasSnap) screenshots.push(snapUrl);
    if (hasTitle) screenshots.push(titleUrl);
    return { coverUrl: hitBox, screenshots };
  }

  // Fallback: parallel probe for gameplay snapshots & title screens
  const fallbackUrls = candidates.slice(0, 4).flatMap((name) => [
    ...buildLibretroMirrorUrls(params.platform, 'Named_Snaps', name).slice(0, 1),
    ...buildLibretroMirrorUrls(params.platform, 'Named_Titles', name).slice(0, 1),
  ]);
  const hitAlt = await probeFirstWorkingMirror(fallbackUrls, 2200);
  if (hitAlt) {
    return { coverUrl: hitAlt, screenshots: [hitAlt] };
  }

  return { coverUrl: null, screenshots: [] };
}

export async function probePosterArtClient(params: {
  platform: ConsolePlatformId | 'other';
  fileName?: string;
  title: string;
  libretroName?: string;
}): Promise<{ coverUrl: string | null; screenshots: string[]; description?: string }> {
  const libretro = await probeLibretroArtClient(params);
  if (libretro.coverUrl) {
    return libretro;
  }
  const wiki = await fetchWikipediaInfoClient({
    platform: params.platform,
    title: params.libretroName || params.title || params.fileName || '',
  });
  if (wiki.coverUrl || wiki.description) {
    return {
      coverUrl: wiki.coverUrl,
      screenshots: wiki.coverUrl ? [wiki.coverUrl] : [],
      description: wiki.description,
    };
  }
  return { coverUrl: null, screenshots: [] };
}

export async function enrichGameMetaClient(params: {
  platform: ConsolePlatformId | 'other';
  fileName?: string;
  title: string;
  headerTitle?: string;
  crc32?: string;
  sizeLabel?: string;
  onlineArt?: boolean;
}): Promise<ClientEnrichedMeta> {
  const baseline = resolveCatalogBaseline({
    platform: params.platform === 'other' ? 'nes' : params.platform,
    fileName: params.fileName,
    title: params.title,
    headerTitle: params.headerTitle,
    crc32: params.crc32,
    sizeLabel: params.sizeLabel,
  });

  let coverUrl: string | null = null;
  let screenshots: string[] = [];
  let wikiDesc: string | undefined;

  const needRealDesc = !baseline.matchedBuiltin || isWeakCatalogDescription(baseline.description);

  if (params.onlineArt !== false && typeof navigator !== 'undefined' && navigator.onLine) {
    const queryTitle = baseline.matchedBuiltin ? baseline.canonicalTitle : params.title;
    const [libretro, wiki] = await Promise.all([
      probeLibretroArtClient({
        platform: params.platform,
        fileName: params.fileName,
        title: queryTitle,
        libretroName: baseline.libretroName,
      }),
      needRealDesc
        ? fetchWikipediaInfoClient({
            platform: params.platform,
            title: baseline.libretroName || queryTitle || params.fileName || '',
          })
        : Promise.resolve({ coverUrl: null, description: undefined }),
    ]);

    coverUrl = libretro.coverUrl || wiki.coverUrl || null;
    screenshots =
      libretro.screenshots.length > 0
        ? libretro.screenshots
        : coverUrl
          ? [coverUrl]
          : [];
    wikiDesc = wiki.description;
  }

  const finalDesc =
    wikiDesc && needRealDesc
      ? wikiDesc
      : isWeakCatalogDescription(baseline.description)
        ? ''
        : baseline.description;

  return {
    description: finalDesc,
    developer: baseline.developer,
    year: baseline.year,
    genre: baseline.genre,
    players: baseline.players,
    coverUrl,
    screenshots,
    matchedBuiltin: baseline.matchedBuiltin,
  };
}

function normalizeXmlRelPath(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
}

function formatGamelistYear(rawDate: string): string | undefined {
  const m = rawDate.trim().match(/^(\d{4})/);
  return m ? m[1] : undefined;
}

export function parseGamelistXmlClient(xmlText: string): ParsedGamelistEntry[] {
  const trimmed = xmlText.trim();
  if (!trimmed || (!trimmed.includes('<game') && !trimmed.includes('<gameList'))) {
    return [];
  }
  try {
    const doc = new DOMParser().parseFromString(trimmed, 'application/xml');
    const gameNodes = Array.from(doc.querySelectorAll('game'));
    const entries: ParsedGamelistEntry[] = [];

    for (const g of gameNodes) {
      const rawPath = (g.querySelector('path')?.textContent || '').trim();
      const relPath = normalizeXmlRelPath(rawPath);
      const fileName = relPath.split('/').pop() || rawPath;
      const title = (g.querySelector('name')?.textContent || '').trim() || undefined;
      if (!relPath && !title) continue;

      const desc = (
        g.querySelector('desc')?.textContent ||
        g.querySelector('description')?.textContent ||
        ''
      )
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      const dev =
        (g.querySelector('developer')?.textContent || '').trim() ||
        (g.querySelector('publisher')?.textContent || '').trim() ||
        undefined;
      const year = formatGamelistYear(
        g.querySelector('releasedate')?.textContent ||
          g.querySelector('year')?.textContent ||
          ''
      );
      const genre = (g.querySelector('genre')?.textContent || '').trim() || undefined;
      const players = (g.querySelector('players')?.textContent || '').trim() || undefined;

      const imageRaw = (g.querySelector('image')?.textContent || '').trim();
      const thumbRaw = (g.querySelector('thumbnail')?.textContent || '').trim();
      const marqueeRaw = (g.querySelector('marquee')?.textContent || '').trim();

      const isHttp = (v: string) => /^https?:\/\//i.test(v);
      const isDeadApi = (v: string) => isServerOnlyApiUrl(v);

      const imageUrl = isHttp(imageRaw) ? normalizePreferredCoverUrl(imageRaw) || undefined : undefined;
      const thumbnailUrl = isHttp(thumbRaw) ? normalizePreferredCoverUrl(thumbRaw) || undefined : undefined;

      entries.push({
        relPath,
        fileName,
        title,
        description: desc && !isWeakCatalogDescription(desc) ? desc : undefined,
        developer: dev,
        year,
        genre,
        players,
        imageRelPath: imageRaw && !isHttp(imageRaw) && !isDeadApi(imageRaw) ? normalizeXmlRelPath(imageRaw) : undefined,
        thumbnailRelPath: thumbRaw && !isHttp(thumbRaw) && !isDeadApi(thumbRaw) ? normalizeXmlRelPath(thumbRaw) : undefined,
        marqueeRelPath: marqueeRaw && !isHttp(marqueeRaw) && !isDeadApi(marqueeRaw) ? normalizeXmlRelPath(marqueeRaw) : undefined,
        imageUrl,
        thumbnailUrl,
      });
    }
    return entries;
  } catch {
    return [];
  }
}
