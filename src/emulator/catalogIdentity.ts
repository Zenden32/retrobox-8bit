import type { ConsolePlatformId } from './platforms';

export type AnyPlatformId = ConsolePlatformId | 'other';

export type CatalogSortMode =
  | 'default'
  | 'title_asc'
  | 'title_desc'
  | 'recent'
  | 'cached_first'
  | 'size_desc';

export interface CatalogSortOption {
  id: CatalogSortMode;
  label: string;
}

export const CATALOG_SORT_OPTIONS: CatalogSortOption[] = [
  { id: 'default', label: 'По релевантности' },
  { id: 'title_asc', label: 'По названию (А–Я)' },
  { id: 'title_desc', label: 'По названию (Я–А)' },
  { id: 'recent', label: 'Недавно запущенные' },
  { id: 'cached_first', label: 'Сначала в кэше / с обложкой' },
  { id: 'size_desc', label: 'Сначала крупнее (КБ)' },
];

export interface PlatformFilterOption {
  id: string;
  label: string;
  shortLabel: string;
  badge: string;
}

export const UNIFIED_PLATFORM_FILTERS: PlatformFilterOption[] = [
  { id: 'all', label: 'Все приставки', shortLabel: 'Все', badge: 'Все' },
  { id: 'nes', label: 'Денди / NES', shortLabel: 'Денди / NES', badge: 'NES' },
  { id: 'md', label: 'Sega Mega Drive', shortLabel: 'Sega MD', badge: 'SEGA' },
  { id: 'snes', label: 'Super Nintendo', shortLabel: 'SNES', badge: 'SNES' },
  { id: 'gb', label: 'Game Boy', shortLabel: 'Game Boy', badge: 'GB' },
  { id: 'gbc', label: 'Game Boy Color', shortLabel: 'GB Color', badge: 'GBC' },
  { id: 'gba', label: 'Game Boy Advance', shortLabel: 'GBA', badge: 'GBA' },
  { id: 'sms', label: 'Sega SMS / GG', shortLabel: 'Sega SMS', badge: 'SMS' },
];

export const UNIFIED_PLATFORM_SELECT_OPTIONS: Array<{ id: string; label: string }> = [
  { id: 'auto', label: 'Автоопределение' },
  ...UNIFIED_PLATFORM_FILTERS.filter((p) => p.id !== 'all').map((p) => ({
    id: p.id,
    label: p.label,
  })),
];

export const UNIFIED_PLATFORM_LABELS: Record<AnyPlatformId, string> = {
  nes: 'NES / Денди',
  md: 'Sega Mega Drive',
  sms: 'Sega SMS / GG',
  snes: 'Super Nintendo',
  gb: 'Game Boy',
  gbc: 'Game Boy Color',
  gba: 'Game Boy Advance',
  other: 'Ретро-система',
};

const ROM_AND_ARCHIVE_EXT_RE =
  /\.(nes|zip|7z|unf|fc|fds|md|bin|gen|smd|sms|gg|sfc|smc|fig|swc|gb|gbc|gba)$/i;

// Known region / language / dump / revision / copy bracketed tokens to strip during canonical normalization
const KNOWN_PAREN_TAG_RE =
  /\(\s*(?:usa|u|europe|eur|e|japan|jap|jp|j|world|w|ue|ju|je|wu|we|asia|as|australia|aus|au|brazil|br|canada|ca|china|chs|cht|cn|france|fr|f|germany|de|g|greece|gr|holland|nl|italy|it|i|korea|kor|kr|k|netherlands|russia|rus|ru|spain|es|s|sweden|sw|taiwan|tw|uk|en|multi\d*|en,[^)]+|rev\s*[a-z0-9.]*|v\d+(?:\.\d+)*|prg\d*|beta(?:\s*\d+)?|proto(?:\s*\d+)?|sample(?:\s*\d+)?|demo(?:\s*\d+)?|kiosk|alt(?:\s*\d+)?|unl|pirate|pd|fds(?:\s+conversion)?|virtual\s+console|switch\s+online|classic\s+mini|np|pc10|vs|arcade\s+archives|19\d\d|20\d\d|\d{1,2})(?:\s*,\s*(?:usa|europe|japan|world|en|fr|de|es|it|ru|rev\s*[a-z0-9.]*|\d+))*\s*\)\s*/gi;

const KNOWN_SQUARE_TAG_RE =
  /\[(?:!|b\d*|h[^\]]*|o\d*|p\d*|t\d+|T[\+\-][^\]]*|f\d*|a\d*|x|c|M|S|R|PC10|VS|\d+)\]/gi;

export function stripCopyAndExtension(raw: string): string {
  return raw
    .trim()
    .replace(/\s+\(\d+\)$/i, '')
    .replace(/\s+\[\d+\]$/i, '')
    .replace(/\s*[-–—]\s*(?:copy|копия)(?:\s*\(\d+\))?$/i, '')
    .replace(ROM_AND_ARCHIVE_EXT_RE, '')
    .replace(/\s+\(\d+\)$/i, '')
    .replace(/\s+\[\d+\]$/i, '')
    .trim();
}

export function normalizeCanonicalTitle(rawTitleOrFileName: string): string {
  if (!rawTitleOrFileName) return '';
  let text = stripCopyAndExtension(rawTitleOrFileName).replace(/_/g, ' ');

  // Remove known region/dump/translation tags cleanly while keeping meaningful subtitles
  text = text.replace(KNOWN_SQUARE_TAG_RE, ' ');
  text = text.replace(KNOWN_PAREN_TAG_RE, ' ');
  // Strip any leftover generic GoodTools single/dual-letter region markers like (U), (E), (J), (RU), (W)
  text = text.replace(/\s*\((?:[A-Z]{1,3}|[A-Z]{1,2}\d|Rev\s*\w+|Unl)\)/g, ' ');
  text = text.replace(/\[[^\]]*\]/g, ' ');

  // Move trailing ", The / A / An" (e.g., "Legend of Zelda, The" or "Simpsons, The - ...")
  text = text.trim().replace(/\b([^,()]+),\s*(The|A|An)(?=\s*(?:$|[-–—:]))/gi, '$2 $1');

  text = text
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  if (!text) {
    return stripCopyAndExtension(rawTitleOrFileName)
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }
  return text;
}

export function getCanonicalGameKey(platform: string | undefined, titleOrFileName: string): string {
  const plat = (platform || 'nes').trim().toLowerCase() || 'nes';
  const norm = normalizeCanonicalTitle(titleOrFileName);
  return `${plat}:${norm || 'untitled'}`;
}

export function getCanonicalMetaKey(platform: string | undefined, titleOrFileName: string): string {
  return `can:${getCanonicalGameKey(platform, titleOrFileName)}`;
}

export interface ReleaseTagInfo {
  isRussian: boolean;
  isVerified: boolean;
  isHackOrBad: boolean;
  regionLabel: string;
  regionScore: number;
  extScore: number;
  shortBadge: string;
}

export function analyzeReleaseTags(fileNameOrTitle: string, extraHint = ''): ReleaseTagInfo {
  const hay = `${fileNameOrTitle} ${extraHint}`;
  const isRussian = /\[T[\+\-]Rus|\(Rus\)|\(RU\)|\bRus\b|русск|перевод/i.test(hay);
  const isVerified = /\[\!\]/.test(hay);
  const isHackOrBad =
    /\[b\d*\]|\[h\d*\]|\[h[A-Z0-9]|\[o\d*\]|\[t\d+\]|\[p\d*\]|\((?:hack|pirate|beta|proto|sample|demo|unl)\)|bad\s*dump|\bhack\b/i.test(
      hay
    ) && !/\[T[\+\-]Rus/i.test(fileNameOrTitle);

  let regionLabel = '';
  let regionScore = 20;
  if (/\((?:world|usa,\s*europe|ue|w)\)/i.test(hay)) {
    regionLabel = 'World';
    regionScore = 95;
  } else if (/\((?:usa|u)\)/i.test(hay)) {
    regionLabel = 'USA';
    regionScore = 90;
  } else if (/\((?:europe|eur|e)\)/i.test(hay)) {
    regionLabel = 'Europe';
    regionScore = 75;
  } else if (/\((?:japan|jap|jp|j)\)/i.test(hay)) {
    regionLabel = 'Japan';
    regionScore = 50;
  } else if (isRussian) {
    regionLabel = 'RU';
    regionScore = 88;
  }

  const lower = fileNameOrTitle.toLowerCase();
  let extScore = 0;
  if (/\.(nes|md|gen|sfc|smc|gba|gbc|gb|sms|gg)$/i.test(lower)) extScore = 8;
  else if (/\.zip$/i.test(lower)) extScore = 5;
  else if (/\.7z$/i.test(lower)) extScore = 2;

  const parts: string[] = [];
  if (isRussian) parts.push('RU');
  else if (regionLabel) parts.push(regionLabel);
  if (isVerified) parts.push('[!]');
  if (isHackOrBad) parts.push('Hack/Alt');

  return {
    isRussian,
    isVerified,
    isHackOrBad,
    regionLabel,
    regionScore,
    extScore,
    shortBadge: parts.join(' '),
  };
}

export function scoreCatalogCandidate(params: {
  title: string;
  fileName?: string | null;
  genre?: string;
  description?: string;
  hasCover?: boolean;
  hasDirectRom?: boolean;
  isCached?: boolean;
  sourcePriority?: number;
  preferRussian?: boolean;
}): number {
  const tags = analyzeReleaseTags(`${params.title} ${params.fileName || ''}`, params.genre || '');
  let score = params.sourcePriority ?? 0;
  if (params.isCached) score += 500;
  if (params.hasDirectRom) score += 100;
  if (params.hasCover) score += 70;
  if (params.description && params.description.length > 90 && !/Нажмите «Запуск»/i.test(params.description)) {
    score += 45;
  }
  if (tags.isRussian) {
    score += params.preferRussian !== false ? 150 : 25;
  }
  if (tags.isVerified) score += 40;
  score += tags.regionScore;
  score += tags.extScore;
  if (tags.isHackOrBad) score -= 180;
  return score;
}

export interface CatalogVariantRef {
  id: string;
  label: string;
  sizeLabel: string;
  group: string;
  isRussian: boolean;
  isCached?: boolean;
  fileName?: string;
  crc32?: string;
  sourceType: 'local' | 'network' | 'browser' | 'cache' | 'emuland' | 'emurussia' | 'archive' | 'custom_url' | 'dat';
  sourceId?: string;
  mflUrl?: string;
  romUrl?: string | null;
  emulandPath?: string;
  archiveIdentifier?: string;
}

export interface DeduplicateResult<T> {
  items: Array<T & { variants?: CatalogVariantRef[]; duplicateCount?: number; canonicalKey: string }>;
  rawTotal: number;
  uniqueTotal: number;
}

export function deduplicateCatalogItems<
  T extends {
    id: string;
    title: string;
    platform?: string;
    fileName?: string | null;
    romFileName?: string | null;
    crc32?: string;
    sizeKb?: number;
    sizeLabel?: string;
    genre?: string;
    description?: string;
    coverUrl?: string | null;
    coverImage?: string | null;
    coverObjectUrl?: string | null;
    screenshots?: string[];
    isCached?: boolean;
  },
>(
  items: T[],
  options: {
    enabled?: boolean;
    preferRussian?: boolean;
    getScore?: (item: T) => number;
    toVariant?: (item: T) => CatalogVariantRef;
    mergeRichFields?: (primary: T, candidate: T) => T;
  } = {}
): DeduplicateResult<T> {
  const enabled = options.enabled !== false;
  const rawTotal = items.length;

  if (!enabled) {
    return {
      rawTotal,
      uniqueTotal: items.length,
      items: items.map((item) => ({
        ...item,
        canonicalKey: getCanonicalGameKey(item.platform, item.title || item.fileName || item.romFileName || item.id),
      })),
    };
  }

  const groups = new Map<string, T[]>();
  const crcToGroupKey = new Map<string, string>();

  for (const item of items) {
    const plat = (item.platform || 'nes').toLowerCase();
    const rawName = item.title || item.fileName || item.romFileName || item.id;
    const canKey = getCanonicalGameKey(plat, rawName);
    const crcKey = item.crc32 ? `${plat}:crc:${item.crc32.toUpperCase()}` : '';

    let targetKey = canKey;
    if (crcKey && crcToGroupKey.has(crcKey)) {
      targetKey = crcToGroupKey.get(crcKey)!;
    } else if (crcKey) {
      crcToGroupKey.set(crcKey, canKey);
    }

    const bucket = groups.get(targetKey);
    if (bucket) {
      bucket.push(item);
    } else {
      groups.set(targetKey, [item]);
    }
  }

  const defaultScore = (item: T) =>
    scoreCatalogCandidate({
      title: item.title,
      fileName: item.fileName || item.romFileName,
      genre: item.genre,
      description: item.description,
      hasCover: Boolean(item.coverUrl || item.coverImage || item.coverObjectUrl),
      isCached: item.isCached,
      preferRussian: options.preferRussian,
    });

  const scoreFn = options.getScore || defaultScore;
  const out: Array<T & { variants?: CatalogVariantRef[]; duplicateCount?: number; canonicalKey: string }> = [];

  for (const [canonicalKey, bucket] of groups.entries()) {
    const ranked = [...bucket].sort((a, b) => scoreFn(b) - scoreFn(a));
    let primary = ranked[0];

    if (options.mergeRichFields) {
      for (let i = 1; i < ranked.length; i++) {
        primary = options.mergeRichFields(primary, ranked[i]);
      }
    }

    const variants: CatalogVariantRef[] | undefined =
      ranked.length > 1 && options.toVariant
        ? ranked.map((candidate) => options.toVariant!(candidate))
        : undefined;

    out.push({
      ...primary,
      canonicalKey,
      ...(variants ? { variants, duplicateCount: ranked.length } : {}),
    });
  }

  return {
    items: out,
    rawTotal,
    uniqueTotal: out.length,
  };
}

export function sortCatalogEntries<
  T extends {
    title: string;
    sizeKb?: number;
    sizeLabel?: string;
    coverUrl?: string | null;
    coverImage?: string | null;
    coverObjectUrl?: string | null;
    isCached?: boolean;
  },
>(
  items: T[],
  sortMode: CatalogSortMode,
  options: {
    getLastPlayed?: (item: T) => number;
    getIsCached?: (item: T) => boolean;
    hasQuery?: boolean;
  } = {}
): T[] {
  if (sortMode === 'default') {
    return items;
  }

  const copy = [...items];
  const parseSizeKb = (it: T): number => {
    if (typeof it.sizeKb === 'number' && Number.isFinite(it.sizeKb)) return it.sizeKb;
    if (it.sizeLabel) {
      const m = it.sizeLabel.match(/(\d+(?:[.,]\d+)?)/);
      if (m) return Number(m[1].replace(',', '.')) || 0;
    }
    return 0;
  };
  const isCached = (it: T) => (options.getIsCached ? options.getIsCached(it) : Boolean(it.isCached));
  const hasArt = (it: T) => Boolean(it.coverUrl || it.coverImage || it.coverObjectUrl);

  copy.sort((a, b) => {
    switch (sortMode) {
      case 'title_asc':
        return a.title.localeCompare(b.title, 'ru', { sensitivity: 'base' });
      case 'title_desc':
        return b.title.localeCompare(a.title, 'ru', { sensitivity: 'base' });
      case 'recent': {
        const diff = (options.getLastPlayed?.(b) || 0) - (options.getLastPlayed?.(a) || 0);
        if (diff !== 0) return diff;
        return a.title.localeCompare(b.title, 'ru', { sensitivity: 'base' });
      }
      case 'size_desc': {
        const diff = parseSizeKb(b) - parseSizeKb(a);
        if (diff !== 0) return diff;
        return a.title.localeCompare(b.title, 'ru', { sensitivity: 'base' });
      }
      case 'cached_first': {
        const cacheDiff = Number(isCached(b)) - Number(isCached(a));
        if (cacheDiff !== 0) return cacheDiff;
        const artDiff = Number(hasArt(b)) - Number(hasArt(a));
        if (artDiff !== 0) return artDiff;
        return a.title.localeCompare(b.title, 'ru', { sensitivity: 'base' });
      }
      default:
        return 0;
    }
  });

  return copy;
}

export function buildRomSourceKeys(
  primaryKey?: string | null,
  existingKeys?: string[] | null,
  extraKeys?: Array<string | null | undefined>
): string[] {
  const set = new Set<string>();
  const add = (val?: string | null) => {
    const clean = (val || '').trim();
    if (clean) set.add(clean);
  };
  if (Array.isArray(existingKeys)) {
    for (const k of existingKeys) add(k);
  }
  add(primaryKey);
  if (Array.isArray(extraKeys)) {
    for (const k of extraKeys) add(k);
  }
  return Array.from(set);
}

export function matchesCandidateMetaKeys(
  candidate: {
    canonicalKey?: string;
    platform?: string;
    title?: string;
    fileName?: string | null;
    id?: string;
    sourceKey?: string;
    sourceKeys?: string[];
  },
  lookupKeys: Set<string>
): boolean {
  if (candidate.canonicalKey && lookupKeys.has(candidate.canonicalKey)) return true;
  if (candidate.title) {
    const canKey = getCanonicalMetaKey(candidate.platform, candidate.title);
    if (lookupKeys.has(canKey)) return true;
  }
  if (candidate.fileName) {
    const fileCan = getCanonicalMetaKey(candidate.platform, candidate.fileName);
    if (lookupKeys.has(fileCan)) return true;
  }
  if (candidate.id && lookupKeys.has(candidate.id)) return true;
  if (candidate.sourceKey) {
    if (lookupKeys.has(candidate.sourceKey)) return true;
    const stripped = candidate.sourceKey.replace(/^(?:local|net|browser|server-cache):/, '');
    if (lookupKeys.has(stripped)) return true;
  }
  if (Array.isArray(candidate.sourceKeys)) {
    for (const sk of candidate.sourceKeys) {
      if (lookupKeys.has(sk)) return true;
      const stripped = sk.replace(/^(?:local|net|browser|server-cache):/, '');
      if (lookupKeys.has(stripped)) return true;
    }
  }
  return false;
}

export interface MinimalMetaRecord {
  gameKey: string;
  isFavorite: boolean;
  collectionIds: string[];
  lastPlayedAt: number;
  playCount: number;
  title?: string;
  platform?: ConsolePlatformId;
  genre?: string;
  coverUrl?: string;
  customCoverUrl?: string;
  aliases?: string[];
}

export interface MetaMatchTarget {
  id?: string;
  canonicalKey?: string;
  platform?: string;
  title?: string;
  fileName?: string | null;
  romFileName?: string | null;
  sourceKey?: string;
  sourceKeys?: string[];
  cacheKey?: string;
}

export function getItemMetaKey(item: MetaMatchTarget): string {
  if (item.canonicalKey) {
    return item.canonicalKey.startsWith('can:') ? item.canonicalKey : `can:${item.canonicalKey}`;
  }
  const rawTitle = item.title || item.fileName || item.romFileName;
  if (rawTitle) {
    return getCanonicalMetaKey(item.platform, rawTitle);
  }
  if (item.sourceKey) {
    return item.sourceKey.replace(/^(?:local|net|browser|server-cache):/, '');
  }
  return item.id || 'unknown';
}

export function lookupGameMeta<T extends MinimalMetaRecord>(
  userMeta: Record<string, T>,
  item: MetaMatchTarget
): T | undefined {
  const candidates: string[] = [];
  const rawTitle = item.title || item.fileName || item.romFileName;
  if (item.canonicalKey) {
    candidates.push(item.canonicalKey.startsWith('can:') ? item.canonicalKey : `can:${item.canonicalKey}`);
  }
  if (rawTitle) {
    candidates.push(getCanonicalMetaKey(item.platform, rawTitle));
  }
  if (item.id) candidates.push(item.id);
  if (item.cacheKey) {
    candidates.push(item.cacheKey, `server-cache:${item.cacheKey}`);
  }
  if (item.sourceKey) {
    candidates.push(item.sourceKey, item.sourceKey.replace(/^(?:local|net|browser|server-cache):/, ''));
  }
  if (Array.isArray(item.sourceKeys)) {
    for (const sk of item.sourceKeys) {
      candidates.push(sk, sk.replace(/^(?:local|net|browser|server-cache):/, ''));
    }
  }

  for (const key of candidates) {
    if (key && userMeta[key]) return userMeta[key];
  }

  const candidateSet = new Set(candidates.filter(Boolean));
  for (const meta of Object.values(userMeta)) {
    if (meta.aliases?.some((a) => candidateSet.has(a))) {
      return meta;
    }
  }
  return undefined;
}

export function buildMetaFilterPayload<T extends MinimalMetaRecord>(
  userMeta: Record<string, T>,
  listFilter: string
): {
  ids: string[];
  canonicalKeys: string[];
  recentMap: Record<string, number>;
} {
  const allMeta = Object.values(userMeta);
  const recentMap: Record<string, number> = {};
  for (const m of allMeta) {
    if (m.lastPlayedAt > 0) {
      recentMap[m.gameKey] = Math.max(recentMap[m.gameKey] || 0, m.lastPlayedAt);
      if (m.gameKey.startsWith('can:')) {
        const bare = m.gameKey.slice(4);
        recentMap[bare] = Math.max(recentMap[bare] || 0, m.lastPlayedAt);
      }
      if (m.aliases) {
        for (const a of m.aliases) {
          recentMap[a] = Math.max(recentMap[a] || 0, m.lastPlayedAt);
        }
      }
    }
  }

  let matched: T[] = [];
  if (listFilter === 'favorites') {
    matched = allMeta.filter((m) => m.isFavorite);
  } else if (listFilter === 'recent') {
    matched = allMeta
      .filter((m) => m.lastPlayedAt > 0)
      .sort((a, b) => b.lastPlayedAt - a.lastPlayedAt);
  } else if (listFilter.startsWith('col:')) {
    const colId = listFilter.slice(4);
    matched = allMeta.filter((m) => m.collectionIds.includes(colId));
  } else {
    return { ids: [], canonicalKeys: [], recentMap };
  }

  const ids = new Set<string>();
  const canonicalKeys = new Set<string>();
  for (const m of matched) {
    if (m.gameKey.startsWith('can:')) {
      canonicalKeys.add(m.gameKey.slice(4));
    } else {
      ids.add(m.gameKey);
      if (m.title) {
        canonicalKeys.add(getCanonicalGameKey(m.platform, m.title));
      }
    }
    if (m.aliases) {
      for (const a of m.aliases) {
        if (a.startsWith('can:')) {
          canonicalKeys.add(a.slice(4));
        } else {
          ids.add(a.replace(/^(?:local|net|browser|server-cache):/, ''));
        }
      }
    }
  }

  return {
    ids: Array.from(ids),
    canonicalKeys: Array.from(canonicalKeys),
    recentMap,
  };
}

export function resolveCachedRomMatch<
  R extends {
    id: string;
    platform?: string;
    title: string;
    subtitle?: string;
    crc32?: string;
    sourceKey?: string;
    sourceKeys?: string[];
    canonicalKey?: string;
  },
>(
  cachedRoms: R[],
  candidate: {
    id?: string;
    cacheKey?: string;
    sourceKey?: string;
    sourceKeys?: string[];
    crc32?: string;
    platform?: string;
    title?: string;
    fileName?: string | null;
    canonicalKey?: string;
  }
): R | undefined {
  const probeKeys = new Set<string>();
  if (candidate.cacheKey) {
    probeKeys.add(candidate.cacheKey);
    probeKeys.add(`server-cache:${candidate.cacheKey}`);
  }
  if (candidate.sourceKey) probeKeys.add(candidate.sourceKey);
  if (candidate.sourceKeys) {
    for (const sk of candidate.sourceKeys) probeKeys.add(sk);
  }
  if (candidate.id) {
    probeKeys.add(candidate.id);
    probeKeys.add(`local:${candidate.id}`);
    probeKeys.add(`net:${candidate.id}`);
  }

  for (const rom of cachedRoms) {
    if (candidate.crc32 && rom.crc32 && rom.crc32.toUpperCase() === candidate.crc32.toUpperCase()) {
      return rom;
    }
    if (rom.sourceKey && probeKeys.has(rom.sourceKey)) return rom;
    if (rom.sourceKeys?.some((k) => probeKeys.has(k))) return rom;
  }

  const targetCanKey =
    candidate.canonicalKey ||
    (candidate.title || candidate.fileName
      ? getCanonicalGameKey(candidate.platform, candidate.title || candidate.fileName || '')
      : '');
  if (!targetCanKey) return undefined;

  return cachedRoms.find((rom) => {
    const romCan = rom.canonicalKey || getCanonicalGameKey(rom.platform, rom.title || rom.subtitle || '');
    return romCan === targetCanKey;
  });
}

