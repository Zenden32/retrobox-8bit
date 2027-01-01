import { PLATFORMS, type ConsolePlatformId } from '../../emulator/platforms';
import {
  analyzeReleaseTags,
  deduplicateCatalogItems,
  getCanonicalGameKey,
  lookupGameMeta,
  resolveCachedRomMatch,
  sortCatalogEntries,
  type CatalogSortMode,
} from '../../emulator/catalogIdentity';
import type { RomCatalogItem } from '../../emulator/homebrewRoms';
import type { GameUserMeta, StoredNetworkGame } from '../../emulator/storage';
import {
  isWeakCatalogDescription,
  resolveCatalogBaseline,
  RETRO_CATALOG_DB,
} from '../../emulator/retroCatalogDb';
import { getLibretroBoxartUrl } from '../../emulator/clientMetaEnricher';
import {
  isServerOnlyApiUrl,
  normalizePreferredCoverUrl,
  sanitizeCoverUrlForRuntime,
} from '../../emulator/runtimeMode';
import type { InternetGameItem } from './databaseTypes';

export function stripLeadingArticle(title: string): string {
  return title
    .replace(/^[\s"'«»()[\]-]+/, '')
    .replace(/^(?:the|a|an)\s+/i, '')
    .trim();
}

export function matchesCatalogSection(title: string, sec: string): boolean {
  if (!sec || sec === 'all' || sec === 'top' || sec === 'best') return true;
  const normalized = stripLeadingArticle(title);
  const raw = title.trim();
  const firstChar = (normalized[0] || raw[0] || '').toLowerCase();
  if (!firstChar) return false;
  if (sec === '0-9') {
    return /^[0-9]/.test(raw) || /^[0-9]/.test(normalized);
  }
  if (sec === 'ru') {
    return /^[а-яё]/i.test(raw) || /^[а-яё]/i.test(normalized);
  }
  if (/^[a-z]$/.test(sec)) {
    return firstChar === sec || raw[0]?.toLowerCase() === sec;
  }
  return true;
}

export function isGenericDescription(desc: string): boolean {
  if (!desc || isWeakCatalogDescription(desc)) return true;
  const d = desc.toLowerCase();
  return (
    desc.length < 75 ||
    d.includes('автоматической загрузки rom') ||
    d.includes('прямой запуск в 1 клик') ||
    d.includes('готов к запуску') ||
    d.includes('описания для этой игры ещё нет') ||
    d.includes('запись базы данных') ||
    d.includes('запись dat-каталога') ||
    d.includes('запись импортирована из json-каталога')
  );
}

export async function safeJson<T>(res: Response): Promise<T | null> {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('application/json')) return null;
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

// Libretro cover URLs are provided by clientMetaEnricher (live jsDelivr/GitHub CDN mirrors)

export const CLIENT_RU_QUERY_ALIASES: Array<[RegExp, string]> = [
  [/марио/gi, 'mario'],
  [/контра/gi, 'contra'],
  [/соник/gi, 'sonic'],
  [/танчики/gi, 'battle city'],
  [/аладдин/gi, 'aladdin'],
  [/черепашки/gi, 'turtles'],
  [/чип\s*и\s*дейл/gi, 'chip'],
  [/утиные\s*истории/gi, 'ducktales'],
  [/черный\s*плащ|чёрный\s*плащ/gi, 'darkwing'],
  [/боевые\s*жабы/gi, 'battletoads'],
  [/король\s*лев/gi, 'lion king'],
  [/тетрис/gi, 'tetris'],
  [/бомбермен/gi, 'bomberman'],
  [/принц\s*персии/gi, 'prince of persia'],
  [/червяк\s*джим/gi, 'earthworm jim'],
  [/мортал\s*комбат/gi, 'mortal kombat'],
];

export function expandClientQuery(raw: string): string {
  let out = raw.trim();
  for (const [re, en] of CLIENT_RU_QUERY_ALIASES) {
    out = out.replace(re, en);
  }
  return out;
}

export function detectClientPlatformFromText(
  text: string,
  fallback: ConsolePlatformId = 'nes'
): ConsolePlatformId {
  const s = text.toLowerCase();
  if (/\.nes\b|\.unf\b|\.fds\b|\bnes\b|dendy|famicom/.test(s)) return 'nes';
  if (/\.md\b|\.bin\b|\.gen\b|\.smd\b|mega\s*drive|megadrive|genesis/.test(s)) return 'md';
  if (/\.sms\b|\.gg\b|master\s*system|game\s*gear/.test(s)) return 'sms';
  if (/\.sfc\b|\.smc\b|\bsnes\b|super\s*nintendo|super\s*famicom/.test(s)) return 'snes';
  if (/\.gba\b|\bgba\b|game\s*boy\s*advance/.test(s)) return 'gba';
  if (/\.gbc\b|\bgbc\b|game\s*boy\s*color/.test(s)) return 'gbc';
  if (/\.gb\b|game\s*boy|gameboy/.test(s)) return 'gb';
  return fallback;
}

export function fetchWithTimeout(input: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  return fetch(input, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

export async function searchClientArchiveOrg(params: {
  q: string;
  platform: string;
  rusOnly: boolean;
  section?: string;
}): Promise<InternetGameItem[]> {
  const cleanQ = expandClientQuery(params.q).replace(/["()[\]]/g, ' ').trim();
  const plat = params.platform || 'all';
  const sec = (params.section || 'top').toLowerCase();

  let platFilter =
    '(nes OR dendy OR famicom OR genesis OR "mega drive" OR snes OR "super nintendo" OR "game boy" OR gba OR "master system")';
  if (plat === 'nes') platFilter = '(subject:nes OR subject:famicom OR title:nes OR title:dendy OR title:famicom)';
  else if (plat === 'md') platFilter = '(subject:genesis OR subject:"mega drive" OR title:genesis OR title:"mega drive")';
  else if (plat === 'snes') platFilter = '(subject:snes OR subject:"super nintendo" OR title:snes OR title:"super nintendo")';
  else if (plat === 'gb' || plat === 'gbc') platFilter = '(subject:"game boy" OR title:"game boy" OR title:gbc)';
  else if (plat === 'gba') platFilter = '(subject:"game boy advance" OR title:gba OR title:"game boy advance")';
  else if (plat === 'sms') platFilter = '(subject:"master system" OR subject:"game gear" OR title:"master system")';

  const rusFilter = params.rusOnly ? ' AND (russian OR rus OR "T+Rus" OR dendy)' : '';
  let textFilter = '';
  if (cleanQ) {
    textFilter = ` AND title:(${cleanQ})`;
  } else if (/^[a-z]$/.test(sec)) {
    textFilter = ` AND title:${sec}*`;
  } else if (sec === '0-9') {
    textFilter = ' AND title:(0* OR 1* OR 2* OR 3* OR 4* OR 5* OR 6* OR 7* OR 8* OR 9*)';
  }
  const sizeFilter = ' AND item_size:[1024 TO 25000000]';
  const noiseFilter =
    ' AND NOT (dreamcast OR saturn OR playstation OR ps1 OR ps2 OR ps3 OR xbox OR wii OR dos OR soundtrack OR ost OR manual OR magazine OR scans OR torrent OR arcade OR mame OR bios OR retroarch OR emulator OR winampskin OR "rom collection" OR collection OR crossover OR "paint composer")';
  const qExpr = `mediatype:software AND ${platFilter}${rusFilter}${textFilter}${sizeFilter}${noiseFilter}`;

  const url = new URL('https://archive.org/advancedsearch.php');
  url.searchParams.set('q', qExpr);
  url.searchParams.append('fl[]', 'identifier');
  url.searchParams.append('fl[]', 'title');
  url.searchParams.append('fl[]', 'description');
  url.searchParams.append('fl[]', 'creator');
  url.searchParams.append('fl[]', 'year');
  url.searchParams.append('fl[]', 'subject');
  url.searchParams.append('fl[]', 'item_size');
  url.searchParams.append('sort[]', sec === 'best' ? 'avg_rating desc' : 'downloads desc');
  url.searchParams.set('rows', '30');
  url.searchParams.set('output', 'json');

  const res = await fetchWithTimeout(url.toString(), {}, 4500);
  if (!res.ok) return [];
  const data = (await res.json()) as {
    response?: {
      docs?: Array<{
        identifier: string;
        title?: string;
        description?: string | string[];
        creator?: string | string[];
        subject?: string | string[];
        year?: string | number;
        item_size?: number;
      }>;
    };
  };
  const docs = data.response?.docs || [];
  return docs.map((doc) => {
    const descRaw = Array.isArray(doc.description)
      ? doc.description.join(' ')
      : doc.description || '';
    const subjRaw = Array.isArray(doc.subject) ? doc.subject.join(' ') : doc.subject || '';
    const creatorRaw = Array.isArray(doc.creator)
      ? doc.creator[0] || 'Archive.org'
      : doc.creator || 'Сообщество Archive.org';
    const fallbackPlat: ConsolePlatformId =
      plat !== 'all' && plat in PLATFORMS ? (plat as ConsolePlatformId) : 'nes';
    const detectedPlat = detectClientPlatformFromText(
      `${doc.title || ''} ${doc.identifier} ${subjRaw} ${descRaw}`,
      fallbackPlat
    );
    const sizeKb = doc.item_size ? Math.max(1, Math.round(doc.item_size / 1024)) : 0;
    const strippedDesc = descRaw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const baseline = resolveCatalogBaseline({
      platform: detectedPlat,
      title: String(doc.title || doc.identifier),
    });
    const libCover = normalizePreferredCoverUrl(
      getLibretroBoxartUrl(detectedPlat, baseline.libretroName)
    );

    return {
      id: `client-arc-${doc.identifier}`,
      source: 'archive' as const,
      sourceLabel: params.rusOnly ? 'Archive.org (RU)' : 'Archive.org',
      platform: detectedPlat,
      platformLabel: PLATFORMS[detectedPlat].shortLabel,
      archiveIdentifier: doc.identifier,
      title: String(doc.title || doc.identifier),
      description: baseline.matchedBuiltin
        ? baseline.description
        : strippedDesc.slice(0, 320) ||
          `Образ для ${PLATFORMS[detectedPlat].shortLabel} из каталога Archive.org.`,
      developer: String(creatorRaw),
      year: doc.year ? String(doc.year) : 'Архив',
      genre: params.rusOnly ? 'Русский перевод / ROM' : baseline.genre || 'Internet Archive',
      players: baseline.players || '1–2 игрока',
      coverUrl: libCover || `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
      romUrl: null,
      romFileName: null,
      sizeLabel: sizeKb > 0 ? `${sizeKb} КБ` : undefined,
      pageUrl: `https://archive.org/details/${encodeURIComponent(doc.identifier)}`,
    };
  });
}

export async function resolveArchiveOrgRomUrlClient(identifier: string): Promise<{
  romUrl: string;
  fileName: string;
}> {
  const res = await fetchWithTimeout(
    `https://archive.org/metadata/${encodeURIComponent(identifier)}/files`,
    {},
    6500
  );
  if (!res.ok) {
    throw new Error(`Archive.org вернул HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    result?: Array<{ name: string; size?: string | number }>;
  };
  const files = (data.result || []).filter((f) => {
    const base = f.name.split('/').pop() || '';
    if (!base || f.name.includes('__MACOSX/') || base.startsWith('._')) return false;
    return /\.(nes|unf|fds|md|gen|bin|smd|sfc|smc|gb|gbc|gba|sms|gg|zip|7z)$/i.test(f.name);
  });
  if (files.length === 0) {
    throw new Error('В этом архиве Archive.org не найден поддерживаемый ROM-файл.');
  }
  files.sort((a, b) => {
    const scoreExt = (n: string) => {
      if (/\.(nes|md|gen|bin|sfc|smc|gb|gbc|gba|sms|gg)$/i.test(n)) return 3;
      if (/\.zip$/i.test(n)) return 2;
      return 1;
    };
    return scoreExt(b.name) - scoreExt(a.name);
  });
  const chosen = files[0];
  const encodedPath = chosen.name
    .split('/')
    .map((p) => encodeURIComponent(p))
    .join('/');
  return {
    romUrl: `https://archive.org/download/${encodeURIComponent(identifier)}/${encodedPath}`,
    fileName: chosen.name.split('/').pop() || chosen.name,
  };
}

export function buildUnifiedStaticCatalogItems(
  cachedRoms: RomCatalogItem[],
  networkGames: StoredNetworkGame[],
  query: string,
  platformId: string,
  onlyRus: boolean,
  sec: string
): InternetGameItem[] {
  const q = query.trim().toLowerCase();
  const expandedQ = expandClientQuery(query).toLowerCase();

  const matchesText = (textBlob: string) => {
    if (!q) return true;
    const low = textBlob.toLowerCase();
    return low.includes(q) || (expandedQ !== q && low.includes(expandedQ));
  };

  // Index USB network games and cached browser ROMs once for O(1) matching
  const netByCanonical = new Map<string, StoredNetworkGame[]>();
  const cacheByCanonical = new Map<string, RomCatalogItem>();

  for (const g of networkGames) {
    const ck = g.canonicalKey || getCanonicalGameKey(g.platform, g.fileName || g.title);
    if (ck) {
      const bucket = netByCanonical.get(ck);
      if (bucket) bucket.push(g);
      else netByCanonical.set(ck, [g]);
    }
  }
  for (const r of cachedRoms) {
    const plat = r.platform || 'nes';
    const ck = r.canonicalKey || getCanonicalGameKey(plat, r.title || r.subtitle);
    if (ck && !cacheByCanonical.has(ck)) cacheByCanonical.set(ck, r);
  }

  const pickBestNetHit = (candidates: StoredNetworkGame[] | undefined): StoredNetworkGame | undefined => {
    if (!candidates || candidates.length === 0) return undefined;
    if (candidates.length === 1) return candidates[0];
    let best = candidates[0];
    let bestScore = -9999;
    for (const c of candidates) {
      const tags = analyzeReleaseTags(`${c.title} ${c.fileName}`);
      const sc =
        (tags.isRussian ? 180 : 0) +
        (tags.isVerified ? 50 : 0) +
        tags.regionScore +
        tags.extScore +
        (c.coverUrl ? 40 : 0) +
        (c.description && !isWeakCatalogDescription(c.description) ? 30 : 0) -
        (tags.isHackOrBad ? 220 : 0);
      if (sc > bestScore) {
        bestScore = sc;
        best = c;
      }
    }
    return best;
  };

  const matchedNetIds = new Set<string>();
  const matchedNetKeys = new Set<string>();
  const matchedCacheIds = new Set<string>();
  const platformCounters = new Map<string, number>();

  const curatedEntries: InternetGameItem[] = [];
  for (let idx = 0; idx < RETRO_CATALOG_DB.length; idx++) {
    const entry = RETRO_CATALOG_DB[idx];
    const plat = entry.platform;
    const platRank = platformCounters.get(plat) ?? 0;
    platformCounters.set(plat, platRank + 1);

    const candidateKeys = new Set<string>();
    const mainKey = getCanonicalGameKey(plat, entry.title);
    if (mainKey) candidateKeys.add(mainKey);
    if (entry.libretroName) {
      const lk = getCanonicalGameKey(plat, entry.libretroName);
      if (lk) candidateKeys.add(lk);
    }
    for (const alias of entry.aliases || []) {
      const ak = getCanonicalGameKey(plat, alias);
      if (ak) candidateKeys.add(ak);
    }

    const netCandidates: StoredNetworkGame[] = [];
    for (const ck of candidateKeys) {
      const list = netByCanonical.get(ck);
      if (list) netCandidates.push(...list);
    }
    const netHit = pickBestNetHit(netCandidates);
    let cacheHit: RomCatalogItem | undefined;
    for (const ck of candidateKeys) {
      const c = cacheByCanonical.get(ck);
      if (c) {
        cacheHit = c;
        break;
      }
    }

    if (netHit) {
      for (const nc of netCandidates) {
        matchedNetIds.add(nc.id);
      }
      for (const ck of candidateKeys) matchedNetKeys.add(ck);
    }
    if (cacheHit) {
      matchedCacheIds.add(cacheHit.id);
      for (const ck of candidateKeys) matchedNetKeys.add(ck);
    }

    if (platformId !== 'all' && plat !== platformId) continue;

    const hay = `${entry.title} ${entry.genre} ${entry.developer} ${entry.description} ${(entry.aliases || []).join(' ')} ${netHit?.fileName || ''} ${cacheHit?.subtitle || ''}`;
    if (onlyRus) {
      const hasRus = /(rus|рус|dendy|денди|t\+rus)/i.test(
        `${netHit?.fileName || ''} ${netHit?.title || ''} ${cacheHit?.subtitle || ''} ${cacheHit?.title || ''}`
      );
      if (!hasRus) continue;
    }
    if (q) {
      if (!matchesText(hay)) continue;
    } else if (!matchesCatalogSection(entry.title, sec)) {
      continue;
    }

    const netCover = netHit ? normalizePreferredCoverUrl(sanitizeCoverUrlForRuntime(netHit.coverUrl)) : null;
    const cacheCover = cacheHit ? normalizePreferredCoverUrl(sanitizeCoverUrlForRuntime(cacheHit.coverImage)) : null;
    const libCover = normalizePreferredCoverUrl(getLibretroBoxartUrl(plat, entry.libretroName));
    const cover = netCover || cacheCover || libCover;
    const sourceLabel = cacheHit
      ? netHit
        ? 'В кэше · USB'
        : 'Локальный кэш'
      : netHit
        ? 'USB-диск'
        : 'Классика · Archive.org';

    const netShots =
      netHit?.screenshots && netHit.screenshots.length > 0
        ? netHit.screenshots
            .map((u) => normalizePreferredCoverUrl(sanitizeCoverUrlForRuntime(u)))
            .filter((u): u is string => Boolean(u))
        : [];
    const mergedDesc =
      netHit?.description && !isWeakCatalogDescription(netHit.description)
        ? netHit.description
        : entry.description;

    curatedEntries.push({
      id: `builtin-${plat}-${idx}-${mainKey}`,
      source: netHit ? 'custom_url' : cacheHit ? 'dat' : 'archive',
      sourceLabel,
      platform: plat,
      platformLabel: PLATFORMS[plat]?.shortLabel || 'Ретро',
      title: entry.title,
      description: mergedDesc,
      developer:
        netHit?.developer && netHit.developer !== netHit.platformLabel
          ? netHit.developer
          : entry.developer,
      year:
        netHit?.year && netHit.year !== 'Классика' && netHit.year !== 'ROM'
          ? netHit.year
          : entry.year,
      genre: netHit?.genre || entry.genre,
      players: netHit?.players || entry.players,
      coverUrl: cover,
      screenshots: netShots.length > 0 ? netShots : cover ? [cover] : [],
      romUrl: netHit?.fileUrl || null,
      romFileName:
        netHit?.fileName ||
        cacheHit?.subtitle ||
        `${entry.title}.${plat === 'md' ? 'md' : plat === 'snes' ? 'sfc' : 'nes'}`,
      sizeLabel:
        cacheHit?.sizeLabel || (netHit && netHit.sizeKb > 0 ? `${netHit.sizeKb} КБ` : undefined),
      archiveSearchHint: entry.title,
      cacheKey: cacheHit?.sourceKey || cacheHit?.id || (netHit ? `net:${netHit.id}` : undefined),
      crc32: cacheHit?.crc32 || netHit?.crc32,
      isCached: Boolean(cacheHit),
      canonicalKey: mainKey,
      clientNetworkGame: netHit,
      builtinRank: idx,
      platformRank: platRank,
      popRank: netHit?.popRank,
      bestRank: netHit?.bestRank,
    });
  }

  // Remaining unmatched cached browser ROMs
  const extraCached: InternetGameItem[] = [];
  for (const r of cachedRoms) {
    if (matchedCacheIds.has(r.id)) continue;
    const plat = r.platform || 'nes';
    const ck = r.canonicalKey || getCanonicalGameKey(plat, r.title || r.subtitle);
    if (ck && matchedNetKeys.has(ck)) continue;
    if (platformId !== 'all' && plat !== platformId) continue;
    const hay = `${r.title} ${r.subtitle} ${r.genre} ${r.description}`;
    if (onlyRus && !/(rus|рус|dendy|денди|t\+rus)/i.test(hay)) continue;
    if (q) {
      if (!matchesText(hay)) continue;
    } else if (!matchesCatalogSection(r.title, sec)) {
      continue;
    }
    const baseline = resolveCatalogBaseline({ platform: plat, fileName: r.subtitle, title: r.title });
    const safeCover =
      normalizePreferredCoverUrl(sanitizeCoverUrlForRuntime(r.coverImage)) ||
      normalizePreferredCoverUrl(getLibretroBoxartUrl(plat, baseline.libretroName));
    extraCached.push({
      id: `offline-cached-${r.id}`,
      source: 'dat',
      sourceLabel: 'Локальный кэш',
      platform: plat,
      platformLabel: PLATFORMS[plat]?.shortLabel || 'NES / Денди',
      title: r.title,
      description:
        r.description && !isWeakCatalogDescription(r.description)
          ? r.description
          : baseline.description || '',
      developer: r.developer || baseline.developer || '',
      year: r.year || baseline.year || '',
      genre: r.genre || baseline.genre || PLATFORMS[plat]?.shortLabel || '',
      players: r.players || baseline.players || '1–2 игрока',
      coverUrl: safeCover,
      screenshots: (r.screenshots || [])
        .map((u) => normalizePreferredCoverUrl(sanitizeCoverUrlForRuntime(u)))
        .filter((u): u is string => Boolean(u)),
      romUrl: null,
      romFileName: r.subtitle || `${r.title}.nes`,
      crc32: r.crc32,
      sizeLabel: r.sizeLabel,
      cacheKey: r.sourceKey || r.id,
      canonicalKey: ck,
      isCached: true,
    });
  }

  // Remaining unmatched USB disk games
  const extraNet: InternetGameItem[] = [];
  for (const g of networkGames) {
    if (matchedNetIds.has(g.id)) continue;
    const ck = g.canonicalKey || getCanonicalGameKey(g.platform, g.fileName || g.title);
    if (ck && matchedNetKeys.has(ck)) continue;
    if (platformId !== 'all' && g.platform !== platformId) continue;
    const hay = `${g.title} ${g.fileName} ${g.genre} ${g.description} ${g.subfolder}`;
    if (onlyRus && !/(rus|рус|dendy|денди|t\+rus)/i.test(hay)) continue;
    if (q) {
      if (!matchesText(hay)) continue;
    } else if (!matchesCatalogSection(g.title, sec)) {
      continue;
    }
    const baseline = resolveCatalogBaseline({
      platform: g.platform,
      fileName: g.fileName,
      title: g.title,
    });
    const safeCover =
      normalizePreferredCoverUrl(sanitizeCoverUrlForRuntime(g.coverUrl)) ||
      normalizePreferredCoverUrl(getLibretroBoxartUrl(g.platform, baseline.libretroName));
    extraNet.push({
      id: `static-net-${g.id}`,
      source: 'custom_url',
      sourceLabel: 'USB-диск',
      platform: g.platform,
      platformLabel: g.platformLabel || PLATFORMS[g.platform]?.shortLabel || 'Ретро',
      title: g.title,
      description:
        g.description && !isWeakCatalogDescription(g.description)
          ? g.description
          : baseline.description || '',
      developer: g.developer && g.developer !== g.platformLabel ? g.developer : baseline.developer || '',
      year: g.year && g.year !== 'Классика' && g.year !== 'ROM' ? g.year : baseline.year || '',
      genre: g.genre || baseline.genre || g.platformLabel || '',
      players: g.players || baseline.players || '1–2 игрока',
      coverUrl: safeCover,
      screenshots: (g.screenshots || [])
        .map((u) => normalizePreferredCoverUrl(sanitizeCoverUrlForRuntime(u)))
        .filter((u): u is string => Boolean(u)),
      romUrl: g.fileUrl,
      romFileName: g.fileName,
      crc32: g.crc32,
      sizeLabel: g.sizeKb > 0 ? `${g.sizeKb} КБ` : undefined,
      cacheKey: `net:${g.id}`,
      canonicalKey: ck,
      clientNetworkGame: g,
      popRank: g.popRank,
      bestRank: g.bestRank,
    });
  }

  return [...curatedEntries, ...extraCached, ...extraNet];
}

export function matchEntriesWithRouterDisksAndCache(
  entries: InternetGameItem[],
  networkGames: StoredNetworkGame[],
  cachedRoms: RomCatalogItem[]
): { entries: InternetGameItem[]; usbMatched: number } {
  const byFileName = new Map<string, StoredNetworkGame>();
  const byCanonical = new Map<string, StoredNetworkGame>();
  const byRelPath = new Map<string, StoredNetworkGame>();

  for (const g of networkGames) {
    byFileName.set(g.fileName.toLowerCase(), g);
    const ck = g.canonicalKey || getCanonicalGameKey(g.platform, g.title);
    if (ck && !byCanonical.has(ck)) byCanonical.set(ck, g);
    if (g.relativePath) {
      byRelPath.set(g.relativePath.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase(), g);
    }
  }

  let usbMatched = 0;
  const matched = entries.map((entry) => {
    const plat = entry.platform !== 'other' ? entry.platform : 'nes';
    const fileLow = (entry.romFileName || '').toLowerCase();
    const rawRel = (entry.romUrl || '').replace(/^\.\//, '').toLowerCase();
    const ck = entry.canonicalKey || getCanonicalGameKey(plat, entry.romFileName || entry.title);

    const netHit =
      entry.clientNetworkGame ||
      (rawRel ? byRelPath.get(rawRel) : undefined) ||
      (fileLow ? byFileName.get(fileLow) : undefined) ||
      (ck ? byCanonical.get(ck) : undefined);

    const cachedHit = resolveCachedRomMatch(cachedRoms, {
      id: entry.id,
      cacheKey: entry.cacheKey,
      crc32: entry.crc32,
      platform: plat,
      title: entry.title,
      fileName: entry.romFileName,
      canonicalKey: ck,
    });

    if (netHit) usbMatched += 1;
    const netCover = netHit ? normalizePreferredCoverUrl(sanitizeCoverUrlForRuntime(netHit.coverUrl)) : null;
    const ownCover = normalizePreferredCoverUrl(sanitizeCoverUrlForRuntime(entry.coverUrl));
    const coverUrl = ownCover || netCover || cachedHit?.coverImage || null;

    return {
      ...entry,
      canonicalKey: ck,
      coverUrl,
      description:
        netHit?.description &&
        !isWeakCatalogDescription(netHit.description) &&
        isWeakCatalogDescription(entry.description)
          ? netHit.description
          : entry.description,
      crc32: entry.crc32 || netHit?.crc32,
      popRank: entry.popRank ?? netHit?.popRank,
      bestRank: entry.bestRank ?? netHit?.bestRank,
      isCached: Boolean(entry.isCached || cachedHit),
      clientNetworkGame: netHit,
      romUrl: entry.romUrl || netHit?.fileUrl || null,
      sourceLabel: netHit ? 'USB-диск роутера' : cachedHit ? 'В кэше' : entry.sourceLabel,
      sizeLabel:
        entry.sizeLabel || (netHit && netHit.sizeKb > 0 ? `${netHit.sizeKb} КБ` : undefined),
    };
  });

  return { entries: matched, usbMatched };
}

export function rankNonCuratedEntry(it: InternetGameItem): number {
  const tags = analyzeReleaseTags(`${it.title} ${it.romFileName || ''}`, it.genre || '');
  const hasRealDesc = Boolean(it.description && !isWeakCatalogDescription(it.description));
  return (
    (it.isCached ? 500 : 0) +
    (tags.isRussian ? 95 : 0) +
    (it.coverUrl ? 85 : 0) +
    (hasRealDesc ? 60 : 0) +
    (tags.isVerified ? 45 : 0) +
    tags.regionScore +
    tags.extScore -
    (tags.isHackOrBad ? 240 : 0)
  );
}

export function finalizeStaticEntries(
  entries: InternetGameItem[],
  query: string,
  sec: string,
  hideDuplicates: boolean,
  sortMode: CatalogSortMode,
  userMeta: Record<string, GameUserMeta>,
  cachedRoms: RomCatalogItem[]
): InternetGameItem[] {
  const deduped = deduplicateCatalogItems(entries, {
    enabled: hideDuplicates,
    preferRussian: true,
  });

  if (sortMode !== 'default') {
    return sortCatalogEntries(deduped.items, sortMode, {
      getLastPlayed: (it) => lookupGameMeta(userMeta, it)?.lastPlayedAt || 0,
      getIsCached: (it) =>
        Boolean(
          it.isCached ||
            resolveCachedRomMatch(cachedRoms, {
              id: it.id,
              cacheKey: it.cacheKey,
              crc32: it.crc32,
              platform: it.platform === 'other' ? undefined : it.platform,
              title: it.title,
              fileName: it.romFileName,
              canonicalKey: it.canonicalKey,
            })
        ),
      hasQuery: Boolean(query.trim()),
    });
  }

  const list = [...deduped.items];
  const hasQ = Boolean(query.trim());

  if (hasQ) {
    const qLow = query.trim().toLowerCase();
    return list.sort((a, b) => {
      const aStarts = stripLeadingArticle(a.title).toLowerCase().startsWith(qLow) ? 1 : 0;
      const bStarts = stripLeadingArticle(b.title).toLowerCase().startsWith(qLow) ? 1 : 0;
      if (aStarts !== bStarts) return bStarts - aStarts;
      const aCur = a.builtinRank !== undefined ? 1 : 0;
      const bCur = b.builtinRank !== undefined ? 1 : 0;
      if (aCur !== bCur) return bCur - aCur;
      const aOwned = a.clientNetworkGame || a.isCached ? 1 : 0;
      const bOwned = b.clientNetworkGame || b.isCached ? 1 : 0;
      if (aOwned !== bOwned) return bOwned - aOwned;
      return rankNonCuratedEntry(b) - rankNonCuratedEntry(a);
    });
  }

  if (sec === 'top') {
    // «Популярные»: exact Emu-Land popRank from exported pack first, then owned classics, remaining classics, scored USB ROMs
    return list.sort((a, b) => {
      const aHasRank = a.popRank !== undefined;
      const bHasRank = b.popRank !== undefined;
      if (aHasRank !== bHasRank) return aHasRank ? -1 : 1;
      if (aHasRank && bHasRank && a.popRank !== b.popRank) {
        return (a.popRank ?? 999999) - (b.popRank ?? 999999);
      }

      const aTier = a.builtinRank !== undefined ? (a.clientNetworkGame || a.isCached ? 3 : 2) : 1;
      const bTier = b.builtinRank !== undefined ? (b.clientNetworkGame || b.isCached ? 3 : 2) : 1;
      if (aTier !== bTier) return bTier - aTier;
      if (aTier >= 2) {
        return (a.builtinRank ?? 9999) - (b.builtinRank ?? 9999);
      }
      const scoreDiff = rankNonCuratedEntry(b) - rankNonCuratedEntry(a);
      if (scoreDiff !== 0) return scoreDiff;
      return stripLeadingArticle(a.title).localeCompare(stripLeadingArticle(b.title), 'en');
    });
  }

  if (sec === 'best') {
    // «Лучшие»: favorites/played first, then exact Emu-Land bestRank from exported pack,
    // then cross-platform curated showcase (NES / Sega MD / SNES interleaved), then scored USB ROMs
    return list.sort((a, b) => {
      const aMeta = lookupGameMeta(userMeta, a);
      const bMeta = lookupGameMeta(userMeta, b);
      const aFav = (aMeta?.isFavorite ? 2 : 0) + (aMeta?.playCount ? 1 : 0);
      const bFav = (bMeta?.isFavorite ? 2 : 0) + (bMeta?.playCount ? 1 : 0);
      if (aFav !== bFav) return bFav - aFav;

      const aHasRank = a.bestRank !== undefined;
      const bHasRank = b.bestRank !== undefined;
      if (aHasRank !== bHasRank) return aHasRank ? -1 : 1;
      if (aHasRank && bHasRank && a.bestRank !== b.bestRank) {
        return (a.bestRank ?? 999999) - (b.bestRank ?? 999999);
      }

      const aCur = a.builtinRank !== undefined ? 1 : 0;
      const bCur = b.builtinRank !== undefined ? 1 : 0;
      if (aCur !== bCur) return bCur - aCur;

      if (aCur === 1) {
        // Interleave platforms using per-platform rank so NES, MD & SNES classics all appear on page 1
        const aPlatRank = a.platformRank ?? 999;
        const bPlatRank = b.platformRank ?? 999;
        if (aPlatRank !== bPlatRank) return aPlatRank - bPlatRank;
        const aRich = (a.coverUrl ? 1 : 0) + (a.clientNetworkGame || a.isCached ? 1 : 0);
        const bRich = (b.coverUrl ? 1 : 0) + (b.clientNetworkGame || b.isCached ? 1 : 0);
        if (aRich !== bRich) return bRich - aRich;
        return a.platform.localeCompare(b.platform, 'en');
      }

      const aRich =
        (a.coverUrl ? 120 : 0) +
        (a.description && !isWeakCatalogDescription(a.description) ? 100 : 0) +
        rankNonCuratedEntry(a);
      const bRich =
        (b.coverUrl ? 120 : 0) +
        (b.description && !isWeakCatalogDescription(b.description) ? 100 : 0) +
        rankNonCuratedEntry(b);
      if (aRich !== bRich) return bRich - aRich;
      return stripLeadingArticle(a.title).localeCompare(stripLeadingArticle(b.title), 'en');
    });
  }

  // Alphabetical index sections (0-9, A–Z, А–Я)
  const locale = sec === 'ru' ? 'ru' : 'en';
  return list.sort((a, b) => {
    const aKey = stripLeadingArticle(a.title);
    const bKey = stripLeadingArticle(b.title);
    const cmp = aKey.localeCompare(bKey, locale, { sensitivity: 'base', numeric: true });
    if (cmp !== 0) return cmp;
    return rankNonCuratedEntry(b) - rankNonCuratedEntry(a);
  });
}

export function resolveClientMaybeRelativeUrl(
  baseUrl: string | undefined,
  raw: string | null | undefined
): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  // Drop server-only thumbnail proxy routes that break on static Keenetic Nginx hosting
  if (isServerOnlyApiUrl(trimmed)) return null;
  if (/^https?:\/\//i.test(trimmed)) {
    return normalizePreferredCoverUrl(trimmed);
  }
  if (!baseUrl) return null;
  try {
    const resolved = new URL(trimmed, baseUrl).toString();
    if (isServerOnlyApiUrl(resolved)) return null;
    return normalizePreferredCoverUrl(resolved);
  } catch {
    return null;
  }
}

export function enrichParsedEntry(entry: InternetGameItem): InternetGameItem {
  const plat = entry.platform !== 'other' ? entry.platform : 'nes';
  const baseline = resolveCatalogBaseline({
    platform: plat,
    fileName: entry.romFileName || undefined,
    title: entry.title,
  });
  const libCover = normalizePreferredCoverUrl(getLibretroBoxartUrl(plat, baseline.libretroName));
  const cleanOwnCover = normalizePreferredCoverUrl(sanitizeCoverUrlForRuntime(entry.coverUrl));
  const finalCover = cleanOwnCover || libCover;
  const finalShots =
    entry.screenshots && entry.screenshots.length > 0
      ? entry.screenshots
          .map((u) => normalizePreferredCoverUrl(sanitizeCoverUrlForRuntime(u)))
          .filter((u): u is string => Boolean(u))
      : finalCover
        ? [finalCover]
        : [];
  const genericDesc = isGenericDescription(entry.description || '');
  return {
    ...entry,
    canonicalKey: getCanonicalGameKey(plat, entry.romFileName || entry.title),
    coverUrl: finalCover,
    screenshots: finalShots.length > 0 ? finalShots : finalCover ? [finalCover] : [],
    description:
      genericDesc && baseline.matchedBuiltin
        ? baseline.description
        : !isWeakCatalogDescription(entry.description)
          ? entry.description
          : baseline.description,
    developer:
      !entry.developer || entry.developer === 'Неизвестно'
        ? baseline.developer
        : entry.developer,
    year: !entry.year || entry.year === '—' ? baseline.year : entry.year,
    genre: !entry.genre || entry.genre === 'Ретро' ? baseline.genre : entry.genre,
    players: entry.players || baseline.players,
  };
}

export function parseDatTextClient(content: string, baseUrl?: string): InternetGameItem[] {
  const trimmed = content.trim();
  const entries: InternetGameItem[] = [];
  if (!trimmed) return entries;

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const isPack =
        Boolean(parsed) &&
        !Array.isArray(parsed) &&
        (parsed as { format?: string }).format === 'retrobox-catalog-v1';
      const arr = Array.isArray(parsed)
        ? parsed
        : (parsed as { games?: unknown[]; entries?: unknown[]; items?: unknown[] }).games ||
          (parsed as { entries?: unknown[]; items?: unknown[] }).entries ||
          (parsed as { items?: unknown[] }).items ||
          [];
      arr.forEach((raw, idx) => {
        const obj = raw as Record<string, unknown>;
        const title = String(obj.title || obj.name || '').trim();
        if (!title) return;
        const rawRom = String(obj.romUrl || obj.rom || obj.url || '');
        const romUrl = resolveClientMaybeRelativeUrl(baseUrl, rawRom);
        const rawFileName =
          typeof obj.romFileName === 'string' && obj.romFileName.trim()
            ? obj.romFileName.trim()
            : rawRom.split('/').pop()?.split('?')[0] || `${title}.nes`;
        const explicitPlat =
          typeof obj.platform === 'string' ? obj.platform.toLowerCase() : '';
        const plat: ConsolePlatformId =
          explicitPlat && explicitPlat in PLATFORMS
            ? (explicitPlat as ConsolePlatformId)
            : detectClientPlatformFromText(`${rawFileName} ${rawRom} ${baseUrl || ''}`, 'nes');
        const coverUrl = resolveClientMaybeRelativeUrl(
          baseUrl,
          typeof obj.coverUrl === 'string'
            ? obj.coverUrl
            : typeof obj.image === 'string'
              ? obj.image
              : null
        );
        const screenshots = Array.isArray(obj.screenshots)
          ? obj.screenshots
              .map((s) => (typeof s === 'string' ? resolveClientMaybeRelativeUrl(baseUrl, s) : null))
              .filter((u): u is string => Boolean(u))
          : [];
        const sizeKbNum =
          typeof obj.sizeKb === 'number' && Number.isFinite(obj.sizeKb) && obj.sizeKb > 0
            ? Math.round(obj.sizeKb)
            : 0;
        const popRank =
          typeof obj.popRank === 'number' && Number.isFinite(obj.popRank)
            ? obj.popRank
            : undefined;
        const bestRank =
          typeof obj.bestRank === 'number' && Number.isFinite(obj.bestRank)
            ? obj.bestRank
            : undefined;

        entries.push(
          enrichParsedEntry({
            id: `cdat-json-${idx}`,
            source: 'dat',
            sourceLabel: isPack ? 'Пак RetroBox' : 'JSON-файл',
            platform: plat,
            platformLabel: PLATFORMS[plat].shortLabel,
            title,
            description: String(obj.description || obj.desc || 'Запись импортирована из JSON-каталога.'),
            developer: String(obj.developer || 'Неизвестно'),
            year: String(obj.year || '—'),
            genre: String(obj.genre || 'Ретро'),
            players: String(obj.players || '1–2 игрока'),
            coverUrl,
            screenshots: screenshots.length > 0 ? screenshots : coverUrl ? [coverUrl] : [],
            romUrl,
            romFileName: rawFileName,
            crc32: typeof obj.crc32 === 'string' && obj.crc32.trim() ? obj.crc32.trim() : undefined,
            sizeLabel: sizeKbNum > 0 ? `${sizeKbNum} КБ` : undefined,
            popRank,
            bestRank,
          })
        );
      });
      return entries;
    } catch {
      // Fall through to XML/DAT
    }
  }

  if (trimmed.startsWith('<')) {
    try {
      const doc = new DOMParser().parseFromString(trimmed, 'application/xml');
      const games = Array.from(doc.querySelectorAll('game'));
      games.forEach((g, idx) => {
        const nameAttr = g.getAttribute('name') || '';
        const rawPath = (g.querySelector('path')?.textContent || '').trim();
        const title = (g.querySelector('name')?.textContent || nameAttr || '').trim();
        if (!title) return;
        const romEl = g.querySelector('rom');
        const romName = romEl?.getAttribute('name') || rawPath.split('/').pop() || `${title}.nes`;
        const romUrl = resolveClientMaybeRelativeUrl(baseUrl, rawPath);
        const rawCover = (
          g.querySelector('image')?.textContent ||
          g.querySelector('thumbnail')?.textContent ||
          g.querySelector('marquee')?.textContent ||
          ''
        ).trim();
        const rawThumb = (g.querySelector('thumbnail')?.textContent || '').trim();
        const coverUrl = resolveClientMaybeRelativeUrl(baseUrl, rawCover);
        const thumbUrl = resolveClientMaybeRelativeUrl(baseUrl, rawThumb);
        const screenshots = [coverUrl, thumbUrl && thumbUrl !== coverUrl ? thumbUrl : null].filter(
          (u): u is string => Boolean(u)
        );
        const rawYear = (
          g.querySelector('releasedate')?.textContent ||
          g.querySelector('year')?.textContent ||
          ''
        ).trim();
        const yearMatch = rawYear.match(/^(\d{4})/);
        const plat = detectClientPlatformFromText(`${romName} ${rawPath} ${baseUrl || ''}`, 'nes');
        entries.push(
          enrichParsedEntry({
            id: `cdat-xml-${idx}`,
            source: 'dat',
            sourceLabel: trimmed.includes('<gameList') ? 'XML Gamelist' : 'DAT/XML',
            platform: plat,
            platformLabel: PLATFORMS[plat].shortLabel,
            title,
            description:
              (g.querySelector('desc')?.textContent || g.querySelector('description')?.textContent || '').trim() ||
              `Запись базы данных: ${romName}`,
            developer: (
              g.querySelector('developer')?.textContent ||
              g.querySelector('publisher')?.textContent ||
              'Неизвестно'
            ).trim(),
            year: yearMatch ? yearMatch[1] : rawYear || '—',
            genre: (g.querySelector('genre')?.textContent || 'Ретро').trim(),
            players: (g.querySelector('players')?.textContent || '1–2 игрока').trim(),
            coverUrl,
            screenshots,
            romUrl,
            romFileName: romName,
            crc32: romEl?.getAttribute('crc') || undefined,
          })
        );
      });
      if (entries.length > 0) return entries;
    } catch {
      // Ignore XML error
    }
  }

  // Try parsing HTML page with ROM links (when fetched autonomously)
  if (/<a\b[^>]+href=/i.test(trimmed) && baseUrl) {
    try {
      const doc = new DOMParser().parseFromString(trimmed, 'text/html');
      const seen = new Set<string>();
      const romExtRe = /\.(nes|unf|fds|md|bin|gen|smd|sms|gg|sfc|smc|gb|gbc|gba|zip|7z)(?:\?|$)/i;
      let htmlIdx = 0;
      for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
        const href = (a.getAttribute('href') || '').trim();
        if (!romExtRe.test(href)) continue;
        const abs = resolveClientMaybeRelativeUrl(baseUrl, href);
        if (!abs || seen.has(abs)) continue;
        seen.add(abs);
        const fileName = abs.split('/').pop()?.split('?')[0] || `rom-${htmlIdx}.nes`;
        let decodedName = fileName;
        try {
          decodedName = decodeURIComponent(fileName);
        } catch {
          // Keep raw
        }
        const label = (a.textContent || '').trim();
        const title = (
          label && label.length > 2 && !label.startsWith('http') ? label : decodedName
        )
          .replace(/\.(nes|zip|7z|md|bin|gen|sfc|smc|gb|gbc|gba|sms|gg)$/i, '')
          .replace(/_/g, ' ')
          .trim();
        const plat = detectClientPlatformFromText(`${decodedName} ${baseUrl}`, 'nes');
        entries.push(
          enrichParsedEntry({
            id: `chtml-${htmlIdx++}`,
            source: 'custom_url',
            sourceLabel: 'HTML-каталог',
            platform: plat,
            platformLabel: PLATFORMS[plat].shortLabel,
            title: title || decodedName,
            description: `Найден ROM-файл на странице: ${decodedName}`,
            developer: new URL(baseUrl).hostname,
            year: 'Web',
            genre: 'Ретро',
            players: '1–2 игрока',
            coverUrl: null,
            romUrl: abs,
            romFileName: decodedName,
            pageUrl: baseUrl,
          })
        );
        if (entries.length >= 150) break;
      }
      if (entries.length > 0) return entries;
    } catch {
      // Ignore HTML parse error
    }
  }

  const gameRe = /game\s*\(([\s\S]*?)\n\s*\)/gi;
  let m: RegExpExecArray | null;
  let idx = 0;
  while ((m = gameRe.exec(trimmed)) !== null && idx < 1500) {
    const block = m[1];
    const nameMatch = /\bname\s+"([^"]+)"/i.exec(block);
    const title = nameMatch?.[1]?.trim();
    if (!title) continue;
    const romMatch = /\brom\s*\(\s*name\s+"([^"]+)"/i.exec(block);
    const romFileName = romMatch?.[1] || `${title}.nes`;
    const plat = detectClientPlatformFromText(`${romFileName} ${baseUrl || ''}`, 'nes');
    entries.push(
      enrichParsedEntry({
        id: `cdat-cmp-${idx++}`,
        source: 'dat',
        sourceLabel: 'ClrMamePro',
        platform: plat,
        platformLabel: PLATFORMS[plat].shortLabel,
        title,
        description: `Запись DAT-каталога: ${romFileName}`,
        developer: 'Неизвестно',
        year: '—',
        genre: 'Ретро',
        players: '1–2 игрока',
        coverUrl: null,
        romUrl: null,
        romFileName,
      })
    );
  }

  return entries;
}
