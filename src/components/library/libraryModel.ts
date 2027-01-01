import {
  analyzeReleaseTags,
  deduplicateCatalogItems,
  getCanonicalGameKey,
  getItemMetaKey,
  lookupGameMeta,
  matchesCandidateMetaKeys,
  resolveCachedRomMatch,
  scoreCatalogCandidate,
  sortCatalogEntries,
  type CatalogSortMode,
  type CatalogVariantRef,
  type MetaMatchTarget,
} from '../../emulator/catalogIdentity';
import type { RomCatalogItem } from '../../emulator/homebrewRoms';
import type { BrowserIndexedGame } from '../../emulator/networkShareClient';
import type { StoredNetworkGame } from '../../emulator/storage';
import { isWeakCatalogDescription } from '../../emulator/retroCatalogDb';
import { PLATFORMS, type ConsolePlatformId } from '../../emulator/platforms';
import type { GameUserMeta } from '../../emulator/storage';
import type { RomVariantOption } from '../GameDetailModal';
import type {
  UnifiedDisplayItem,
  UnifiedSourceFilter,
} from './libraryTypes';

export function getRomMetaKey(rom: MetaMatchTarget): string {
  return getItemMetaKey(rom);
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

export function formatShortPlayedAt(ts: number): string {
  try {
    return new Date(ts).toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function estimateRomSizeKb(rom: Pick<RomCatalogItem, 'romBinary' | 'sizeLabel'>): number {
  if (rom.romBinary && rom.romBinary.length > 0) {
    return Math.max(1, Math.round(rom.romBinary.length / 1024));
  }
  const m = rom.sizeLabel?.match(/(\d+(?:[.,]\d+)?)/);
  return m ? Math.max(1, Math.round(Number(m[1].replace(',', '.')) || 0)) : 64;
}

export function toRomVariantOption(
  v: CatalogVariantRef,
  cachedRoms: RomCatalogItem[]
): RomVariantOption {
  const cachedMatch =
    v.sourceType === 'cache'
      ? cachedRoms.find((r) => r.id === v.id)
      : resolveCachedRomMatch(cachedRoms, {
          id: v.id,
          crc32: v.crc32,
          fileName: v.fileName || v.label,
        });
  return {
    id: v.id,
    label: v.label,
    sizeLabel: v.sizeLabel,
    group: v.group,
    isRussian: v.isRussian,
    isCached: Boolean(v.isCached || cachedMatch),
    fileName: v.fileName,
    crc32: v.crc32,
    sourceType: v.sourceType,
    sourceId: v.sourceId,
    mflUrl: v.mflUrl,
    romUrl: v.romUrl,
    emulandPath: v.emulandPath,
    archiveIdentifier: v.archiveIdentifier,
  };
}

export function normalizeServerUnifiedItem(
  raw: {
    id: string;
    sourceOrigin: 'local' | 'network';
    sourceId: string;
    sourceLabel: string;
    relativePath: string;
    subfolder: string;
    fileName: string;
    title: string;
    platform: ConsolePlatformId;
    platformLabel: string;
    sizeKb: number;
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
    canonicalKey?: string;
    variants?: CatalogVariantRef[];
    duplicateCount?: number;
  },
  cachedRoms: RomCatalogItem[]
): UnifiedDisplayItem {
  const canKey = raw.canonicalKey || getCanonicalGameKey(raw.platform, raw.title || raw.fileName);
  const cachedMatch = resolveCachedRomMatch(cachedRoms, {
    id: raw.id,
    sourceKey: `${raw.sourceOrigin === 'local' ? 'local' : 'net'}:${raw.id}`,
    crc32: raw.crc32,
    platform: raw.platform,
    title: raw.title,
    fileName: raw.fileName,
    canonicalKey: canKey,
  });

  const baseVariant: CatalogVariantRef = {
    id: raw.id,
    label: raw.fileName,
    sizeLabel: `${raw.sizeKb} КБ`,
    group: `${raw.sourceOrigin === 'local' ? 'Папка' : 'Сеть'} · ${raw.sourceLabel}`,
    isRussian: analyzeReleaseTags(raw.fileName, raw.title).isRussian,
    isCached: Boolean(cachedMatch),
    fileName: raw.fileName,
    crc32: raw.crc32,
    sourceType: raw.sourceOrigin,
    sourceId: raw.sourceId,
    romUrl: raw.fileUrl,
  };

  return {
    id: raw.id,
    sourceOrigin: raw.sourceOrigin,
    sourceId: raw.sourceId,
    sourceLabel: raw.sourceOrigin === 'local' ? `Папка на ПК · ${raw.sourceLabel}` : `Диск · ${raw.sourceLabel}`,
    fileName: raw.fileName,
    relativePath: raw.relativePath,
    subfolder: raw.subfolder,
    title: raw.title,
    platform: raw.platform,
    platformLabel: raw.platformLabel,
    sizeKb: raw.sizeKb,
    sizeLabel: `${raw.sizeKb} КБ`,
    coverUrl: raw.coverUrl || cachedMatch?.coverImage || null,
    screenshots:
      raw.screenshots && raw.screenshots.length > 0
        ? raw.screenshots
        : cachedMatch?.screenshots || [],
    description: raw.description,
    developer: raw.developer,
    year: raw.year,
    genre: raw.genre,
    players: raw.players,
    mapperInfo: raw.platformLabel,
    crc32: raw.crc32,
    metaStatus: raw.metaStatus,
    filePath: raw.filePath || raw.fileUrl,
    fileUrl: raw.fileUrl,
    sourceKey: `${raw.sourceOrigin === 'local' ? 'local' : 'net'}:${raw.id}`,
    canonicalKey: canKey,
    isCached: Boolean(cachedMatch),
    cachedRom: cachedMatch,
    variants: raw.variants && raw.variants.length > 0 ? raw.variants : [baseVariant],
    duplicateCount: raw.duplicateCount,
  };
}

export type DeduplicatedItem<T> = T & {
  variants?: CatalogVariantRef[];
  duplicateCount?: number;
  canonicalKey: string;
};

export interface CatalogPageResult<T> {
  items: Array<DeduplicatedItem<T>>;
  total: number;
  rawTotal: number;
  totalPages: number;
  safePage: number;
  platformCounts: Record<string, number>;
}

export function buildSavedGenreList(roms: RomCatalogItem[]): Array<{ name: string; count: number }> {
  const map = new Map<string, number>();
  for (const r of roms) {
    const g = (r.genre || '').trim();
    if (g) map.set(g, (map.get(g) || 0) + 1);
  }
  return Array.from(map.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);
}

export function buildRecentSavedRoms(
  roms: RomCatalogItem[],
  userMeta: Record<string, GameUserMeta>
): Array<{ rom: RomCatalogItem; meta: GameUserMeta | undefined }> {
  return roms
    .map((rom) => ({ rom, meta: lookupGameMeta(userMeta, rom) }))
    .filter((x) => Boolean(x.meta && x.meta.lastPlayedAt > 0))
    .sort((a, b) => (b.meta?.lastPlayedAt || 0) - (a.meta?.lastPlayedAt || 0))
    .slice(0, 4);
}

export interface ClientUnifiedPoolParams {
  allSourceFilter: UnifiedSourceFilter;
  browserFolderLabel: string;
  browserGames: BrowserIndexedGame[];
  clientNetGames: StoredNetworkGame[];
  clientNetShareLabels: Map<string, string>;
  roms: RomCatalogItem[];
  selectedClientShare: { id: string; label: string } | null;
}

export function buildClientUnifiedPool(params: ClientUnifiedPoolParams): UnifiedDisplayItem[] {
  const {
    allSourceFilter,
    browserFolderLabel,
    browserGames,
    clientNetGames,
    clientNetShareLabels,
    roms,
    selectedClientShare,
  } = params;
  const items: UnifiedDisplayItem[] = [];

  if (allSourceFilter === 'all' || allSourceFilter === 'cache') {
    for (const rom of roms) {
      const plat = (rom.platform || 'nes') as ConsolePlatformId;
      const canKey = rom.canonicalKey || getCanonicalGameKey(plat, rom.title || rom.subtitle);
      const sizeKb = estimateRomSizeKb(rom);
      items.push({
        id: rom.id,
        sourceOrigin: 'cache',
        sourceLabel: 'В кэше браузера',
        fileName: rom.subtitle || `${rom.title}.${plat}`,
        title: rom.title,
        platform: plat,
        platformLabel: PLATFORMS[plat]?.shortLabel || 'NES / Денди',
        sizeKb,
        sizeLabel: rom.sizeLabel || `${sizeKb} КБ`,
        coverUrl: rom.coverImage || null,
        screenshots: rom.screenshots || [],
        description:
          rom.description && !isWeakCatalogDescription(rom.description) ? rom.description : '',
        developer: rom.developer || '',
        year: rom.year || '',
        genre: rom.genre || PLATFORMS[plat]?.shortLabel || 'NES / Денди',
        players: rom.players || '1–2 игрока',
        mapperInfo: rom.mapperName,
        crc32: rom.crc32,
        metaStatus: rom.screenshots && rom.screenshots.length > 0 ? 'enriched' : 'basic',
        sourceKey: rom.sourceKey,
        sourceKeys: rom.sourceKeys,
        canonicalKey: canKey,
        isCached: true,
        cachedRom: rom,
      });
    }
  }

  if (allSourceFilter === 'all' || allSourceFilter === 'browser') {
    for (const bg of browserGames) {
      const canKey = bg.canonicalKey || getCanonicalGameKey(bg.platform, bg.fileName || bg.title);
      const browserCover = bg.remoteCoverUrl || bg.coverObjectUrl || null;
      const browserShots =
        bg.screenshots && bg.screenshots.length > 0
          ? bg.screenshots
          : bg.coverObjectUrl
            ? [bg.coverObjectUrl]
            : [];
      const cachedMatch = resolveCachedRomMatch(roms, {
        id: bg.id,
        sourceKey: `browser:${bg.relativePath}:${bg.file.size}`,
        platform: bg.platform,
        title: bg.title,
        fileName: bg.fileName,
        canonicalKey: canKey,
      });
      items.push({
        id: bg.id,
        sourceOrigin: 'browser',
        sourceLabel: `Папка на устройстве · ${browserFolderLabel || 'Устройство'}`,
        fileName: bg.fileName,
        relativePath: bg.relativePath,
        subfolder: bg.subfolder,
        title: bg.title,
        platform: bg.platform,
        platformLabel: bg.platformLabel,
        sizeKb: bg.sizeKb,
        sizeLabel: `${bg.sizeKb} КБ`,
        coverUrl: browserCover,
        screenshots: browserShots,
        description:
          bg.description && !isWeakCatalogDescription(bg.description) ? bg.description : '',
        developer: bg.developer || '',
        year: bg.year || '',
        genre: bg.genre || bg.platformLabel,
        players: bg.players || '1–2 игрока',
        mapperInfo: bg.platformLabel,
        metaStatus: bg.metaStatus || 'basic',
        filePath: bg.relativePath,
        sourceKey: `browser:${bg.relativePath}:${bg.file.size}`,
        canonicalKey: canKey,
        isCached: Boolean(cachedMatch),
        cachedRom: cachedMatch,
        browserGame: bg,
      });
    }
  }

  if (allSourceFilter === 'all' || allSourceFilter === 'network') {
    for (const ng of clientNetGames) {
      if (selectedClientShare && ng.shareId !== selectedClientShare.id) continue;
      const shareLabel = clientNetShareLabels.get(ng.shareId) || 'USB-диск';
      const canKey = ng.canonicalKey || getCanonicalGameKey(ng.platform, ng.fileName || ng.title);
      const cachedMatch = resolveCachedRomMatch(roms, {
        id: ng.id,
        sourceKey: `net:${ng.id}`,
        crc32: ng.crc32,
        platform: ng.platform,
        title: ng.title,
        fileName: ng.fileName,
        canonicalKey: canKey,
      });
      items.push({
        id: ng.id,
        sourceOrigin: 'network',
        sourceId: ng.shareId,
        sourceLabel: shareLabel,
        fileName: ng.fileName,
        relativePath: ng.relativePath,
        subfolder: ng.subfolder,
        title: ng.title,
        platform: ng.platform,
        platformLabel: ng.platformLabel,
        sizeKb: ng.sizeKb,
        sizeLabel: `${ng.sizeKb} КБ`,
        coverUrl: ng.coverUrl || cachedMatch?.coverImage || null,
        screenshots:
          ng.screenshots && ng.screenshots.length > 0
            ? ng.screenshots
            : cachedMatch?.screenshots || [],
        description:
          ng.description && !isWeakCatalogDescription(ng.description) ? ng.description : '',
        developer: ng.developer && ng.developer !== ng.platformLabel ? ng.developer : '',
        year: ng.year && ng.year !== 'Классика' && ng.year !== 'Сетевой диск' ? ng.year : '',
        genre: ng.genre || ng.platformLabel,
        players: ng.players || '1–2 игрока',
        mapperInfo: ng.platformLabel,
        crc32: ng.crc32,
        metaStatus: ng.metaStatus,
        filePath: ng.fileUrl,
        fileUrl: ng.fileUrl,
        sourceKey: `net:${ng.id}`,
        canonicalKey: canKey,
        isCached: Boolean(cachedMatch),
        cachedRom: cachedMatch,
        clientNetGame: ng,
      });
    }
  }

  return items;
}

export interface SavedCatalogParams {
  activeRomId: string | null;
  filterLookupKeys: Set<string>;
  listFilter: string;
  roms: RomCatalogItem[];
  savedGenre: string;
  savedHideDuplicates: boolean;
  savedPage: number;
  savedPlatform: string;
  savedQuery: string;
  savedSort: CatalogSortMode;
  userMeta: Record<string, GameUserMeta>;
}

export function buildSavedCatalogResult(params: SavedCatalogParams): CatalogPageResult<RomCatalogItem> {
  const {
    activeRomId,
    filterLookupKeys,
    listFilter,
    roms,
    savedGenre,
    savedHideDuplicates,
    savedPage,
    savedPlatform,
    savedQuery,
    savedSort,
    userMeta,
  } = params;
  const q = savedQuery.trim().toLowerCase();
  const prePlatform = roms.filter((item) => {
    if (listFilter !== 'all' && !matchesCandidateMetaKeys(item, filterLookupKeys)) {
      return false;
    }
    if (savedGenre !== 'all' && item.genre !== savedGenre) return false;
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q) ||
      item.subtitle.toLowerCase().includes(q) ||
      item.mapperName.toLowerCase().includes(q) ||
      item.genre.toLowerCase().includes(q)
    );
  });

  const deduped = deduplicateCatalogItems(prePlatform, {
    enabled: savedHideDuplicates,
    preferRussian: true,
    getScore: (item) =>
      scoreCatalogCandidate({
        title: item.title,
        fileName: item.subtitle,
        genre: item.genre,
        description: item.description,
        hasCover: Boolean(item.coverImage),
        hasDirectRom: true,
        isCached: true,
        sourcePriority: item.id === activeRomId ? 1000 : 100,
        preferRussian: true,
      }),
    toVariant: (item): CatalogVariantRef => {
      const tags = analyzeReleaseTags(item.subtitle || item.title, item.genre);
      return {
        id: item.id,
        label: item.subtitle || item.title,
        sizeLabel: item.sizeLabel || `${estimateRomSizeKb(item)} КБ`,
        group: 'Кэш',
        isRussian: tags.isRussian,
        isCached: true,
        fileName: item.subtitle,
        crc32: item.crc32,
        sourceType: 'cache',
      };
    },
    mergeRichFields: (primary, cand) => {
      const mergedShots = [...new Set([...(primary.screenshots || []), ...(cand.screenshots || [])])].slice(0, 5);
      return {
        ...primary,
        coverImage: primary.coverImage || cand.coverImage || mergedShots[0],
        screenshots: mergedShots,
        description:
          (cand.description || '').length > (primary.description || '').length
            ? cand.description
            : primary.description,
      };
    },
  });

  const platCounts: Record<string, number> = {};
  for (const item of deduped.items) {
    const p = item.platform || 'nes';
    platCounts[p] = (platCounts[p] || 0) + 1;
  }

  const rawPlatTotal =
    savedPlatform === 'all'
      ? prePlatform.length
      : prePlatform.filter((r) => (r.platform || 'nes') === savedPlatform).length;

  const platFiltered =
    savedPlatform === 'all'
      ? deduped.items
      : deduped.items.filter((r) => (r.platform || 'nes') === savedPlatform);

  const effectiveSort: CatalogSortMode =
    listFilter === 'recent' && savedSort === 'default' ? 'recent' : savedSort;

  const sorted = sortCatalogEntries(
    platFiltered.map((r) => ({ ...r, sizeKb: estimateRomSizeKb(r) })),
    effectiveSort,
    {
      getLastPlayed: (r) => lookupGameMeta(userMeta, r)?.lastPlayedAt || 0,
      getIsCached: () => true,
      hasQuery: Boolean(q),
    }
  );

  const pageSize = 24;
  const calcPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(savedPage, calcPages);
  const start = (safePage - 1) * pageSize;

  return {
    items: sorted.slice(start, start + pageSize),
    total: sorted.length,
    rawTotal: rawPlatTotal,
    totalPages: calcPages,
    safePage,
    platformCounts: platCounts,
  };
}

export interface BrowserCatalogParams {
  browserFolderLabel: string;
  browserGames: BrowserIndexedGame[];
  browserHideDuplicates: boolean;
  browserPage: number;
  browserPlatform: string;
  browserQuery: string;
  browserSort: CatalogSortMode;
  filterLookupKeys: Set<string>;
  listFilter: string;
  roms: RomCatalogItem[];
  userMeta: Record<string, GameUserMeta>;
}

export function buildBrowserCatalogResult(params: BrowserCatalogParams): CatalogPageResult<BrowserIndexedGame> {
  const {
    browserFolderLabel,
    browserGames,
    browserHideDuplicates,
    browserPage,
    browserPlatform,
    browserQuery,
    browserSort,
    filterLookupKeys,
    listFilter,
    roms,
    userMeta,
  } = params;
  const q = browserQuery.trim().toLowerCase();
  const prePlatform = browserGames.filter((g) => {
    if (listFilter !== 'all' && !matchesCandidateMetaKeys(g, filterLookupKeys)) {
      return false;
    }
    if (!q) return true;
    return (
      g.title.toLowerCase().includes(q) ||
      g.fileName.toLowerCase().includes(q) ||
      g.subfolder.toLowerCase().includes(q) ||
      g.platformLabel.toLowerCase().includes(q)
    );
  });

  const deduped = deduplicateCatalogItems(prePlatform, {
    enabled: browserHideDuplicates,
    preferRussian: true,
    getScore: (g) =>
      scoreCatalogCandidate({
        title: g.title,
        fileName: g.fileName,
        hasCover: Boolean(g.coverObjectUrl),
        hasDirectRom: true,
        isCached: Boolean(
          resolveCachedRomMatch(roms, {
            id: g.id,
            sourceKey: `browser:${g.relativePath}:${g.file.size}`,
            platform: g.platform,
            title: g.title,
            fileName: g.fileName,
            canonicalKey: g.canonicalKey,
          })
        ),
        preferRussian: true,
      }),
    toVariant: (g): CatalogVariantRef => ({
      id: g.id,
      label: g.fileName,
      sizeLabel: `${g.sizeKb} КБ`,
      group: `Папка · ${browserFolderLabel || 'Устройство'}`,
      isRussian: analyzeReleaseTags(g.fileName, g.title).isRussian,
      fileName: g.fileName,
      sourceType: 'browser',
    }),
  });

  const platCounts: Record<string, number> = {};
  for (const item of deduped.items) {
    platCounts[item.platform] = (platCounts[item.platform] || 0) + 1;
  }

  const rawPlatTotal =
    browserPlatform === 'all'
      ? prePlatform.length
      : prePlatform.filter((g) => g.platform === browserPlatform).length;

  const platFiltered =
    browserPlatform === 'all'
      ? deduped.items
      : deduped.items.filter((g) => g.platform === browserPlatform);

  const effectiveSort: CatalogSortMode =
    listFilter === 'recent' && browserSort === 'default' ? 'recent' : browserSort;

  const sorted = sortCatalogEntries(platFiltered, effectiveSort, {
    getLastPlayed: (g) => lookupGameMeta(userMeta, g)?.lastPlayedAt || 0,
    getIsCached: (g) => Boolean(g.coverObjectUrl),
    hasQuery: Boolean(q),
  });

  const pageSize = 24;
  const calcPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(browserPage, calcPages);
  const start = (safePage - 1) * pageSize;

  return {
    items: sorted.slice(start, start + pageSize),
    total: sorted.length,
    rawTotal: rawPlatTotal,
    totalPages: calcPages,
    safePage,
    platformCounts: platCounts,
  };
}
