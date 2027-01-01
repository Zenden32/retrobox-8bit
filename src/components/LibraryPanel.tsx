import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Router } from 'lucide-react';
import {
  analyzeReleaseTags,
  buildMetaFilterPayload,
  deduplicateCatalogItems,
  getItemMetaKey,
  lookupGameMeta,
  matchesCandidateMetaKeys,
  resolveCachedRomMatch,
  scoreCatalogCandidate,
  sortCatalogEntries,
  type CatalogSortMode,
  type CatalogVariantRef,
} from '../emulator/catalogIdentity';
import type { RomCatalogItem } from '../emulator/homebrewRoms';
import {
  collectFilesFromDirectoryHandle,
  downloadAndParseClientNetworkRom,
  indexBrowserFileList,
  type BrowserIndexedGame,
} from '../emulator/networkShareClient';
import {
  ensureRouterLibraryLoaded,
  enrichRouterGamesShared,
  getRouterLibrarySnapshot,
  patchRouterGamesAndBroadcast,
  reloadRouterLibraryFromDb,
  subscribeRouterLibrary,
} from '../emulator/routerLibraryStore';
import { enrichGameMetaClient } from '../emulator/clientMetaEnricher';
import { isWeakCatalogDescription } from '../emulator/retroCatalogDb';
import { isBackendAvailable, sanitizeCoverUrlForRuntime } from '../emulator/runtimeMode';
import {
  browserGamesToExportEntries,
  downloadGamelistWithMediaZip,
  downloadGamelistXml,
} from '../emulator/gamelistExporter';
import { PLATFORMS, type ConsolePlatformId } from '../emulator/platforms';
import {
  base64ToUint8,
  downloadRomAsNes,
  downloadRomAsZip,
  loadRomFromBytes,
  loadRomFromFile,
  parseUniversalRomBytes,
  type ParsedNesRom,
} from '../emulator/romParser';
import type {
  CapturedScreenshot,
  GameUserMeta,
  StoredNetworkGame,
  UserCollection,
} from '../emulator/storage';
import { matchScreenshotsForGame } from '../emulator/customPoster';
import { CatalogToolbar } from './CatalogToolbar';
import {
  GameDetailModal,
  type GameDetailData,
  type RomVariantOption,
} from './GameDetailModal';
import { LaunchProgressOverlay, type LaunchPipelineState } from './LaunchProgressBar';
import { NetworkSharePanel } from './NetworkSharePanel';
import { PaginationBar } from './PaginationBar';
import { PWAInstallButton } from './PWAControls';
import { UnifiedGameCard } from './UnifiedGameCard';
import { PAGE_STACK_CLASS } from './PageLayout';
import { mergeScreenshotLists } from '../../server/imageDedupe';


import {
  type CacheStats,
  type GameMetaSeedInfo,
  type LibraryDetailTarget,
  type LibraryMode,
  type LibraryPanelProps,
  type LocalFolderGameDto,
  type RegisteredFolderDto,
  type ScanProgressDto,
  type UnifiedDisplayItem,
  type UnifiedSourceFilter,
} from './library/libraryTypes';
import {
  buildBrowserCatalogResult,
  buildClientUnifiedPool,
  buildRecentSavedRoms,
  buildSavedCatalogResult,
  buildSavedGenreList,
  estimateRomSizeKb,
  formatShortPlayedAt,
  getRomMetaKey,
  normalizeServerUnifiedItem,
  safeJson,
  toRomVariantOption,
} from './library/libraryModel';
import { LibraryHeader } from './library/LibraryHeader';
import { LibraryAllMode } from './library/LibraryAllMode';
import { LibraryFoldersMode } from './library/LibraryFoldersMode';
import { LibrarySavedMode } from './library/LibrarySavedMode';
import { LibrarySourcesMode } from './library/LibrarySourcesMode';
export const LibraryPanel: React.FC<LibraryPanelProps> = ({
  roms,
  activeRomId,
  userMeta,
  collections,
  onSelectRom,
  onInstallAndPlayLocal,
  onEnrichSavedRom,
  onBatchEnrichSavedRoms,
  onDeleteRom,
  onClearBrowserCache,
  onToggleFavorite,
  onToggleGameCollection,
  onCreateCollection,
  onDeleteCollection,
  onNotify,
  embedded = false,
  allScreenshots = [],
  onSetCustomCover,
  onDeleteScreenshot,
}) => {
  const [libraryMode, setLibraryMode] = useState<LibraryMode>('all');

  // Shared Library Organization Filters (All / Favorites / Recent / Collections)
  const [listFilter, setListFilter] = useState<string>('all');
  const [creatingCollection, setCreatingCollection] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [collectionMenuKey, setCollectionMenuKey] = useState<string | null>(null);

  // Unified ('all') tab state
  const [allSourceFilter, setAllSourceFilter] = useState<UnifiedSourceFilter>('all');
  const [allPlatform, setAllPlatform] = useState('all');
  const [allGenre, setAllGenre] = useState('all');
  const [allQueryInput, setAllQueryInput] = useState('');
  const [allQueryDebounced, setAllQueryDebounced] = useState('');
  const [allSort, setAllSort] = useState<CatalogSortMode>('default');
  const [allHideDuplicates, setAllHideDuplicates] = useState(true);
  const [allOnlyWithArt, setAllOnlyWithArt] = useState(false);
  const [allPage, setAllPage] = useState(1);
  const [allLoading, setAllLoading] = useState(false);
  const [allGames, setAllGames] = useState<UnifiedDisplayItem[]>([]);
  const [allTotal, setAllTotal] = useState(0);
  const [allRawTotal, setAllRawTotal] = useState<number | undefined>(undefined);
  const [allTotalPages, setAllTotalPages] = useState(1);
  const [allGenres, setAllGenres] = useState<Array<{ name: string; count: number }>>([]);
  const [allPlatformCounts, setAllPlatformCounts] = useState<Record<string, number>>({});
  const [routerSnap, setRouterSnap] = useState(() => getRouterLibrarySnapshot());
  const clientNetGames = routerSnap.games;
  const clientNetShareLabels = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of routerSnap.shares) map.set(s.id, s.label);
    return map;
  }, [routerSnap.shares]);
  const [selectedClientShare, setSelectedClientShare] = useState<{ id: string; label: string } | null>(null);
  const [serverNetGamesCount, setServerNetGamesCount] = useState(0);
  const [hasNodeBackend, setHasNodeBackend] = useState(false);

  useEffect(() => {
    return subscribeRouterLibrary((next) => {
      setRouterSnap(next);
    });
  }, []);

  // Saved / Cached ROMs state
  const [savedQuery, setSavedQuery] = useState('');
  const [savedPlatform, setSavedPlatform] = useState('all');
  const [savedGenre, setSavedGenre] = useState('all');
  const [savedSort, setSavedSort] = useState<CatalogSortMode>('recent');
  const [savedHideDuplicates, setSavedHideDuplicates] = useState(true);
  const [savedPage, setSavedPage] = useState(1);
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);
  const [clearingCache, setClearingCache] = useState(false);

  // Local PC Folders state
  const [folders, setFolders] = useState<RegisteredFolderDto[]>([]);
  const [foldersLoaded, setFoldersLoaded] = useState(false);
  const [networkChecked, setNetworkChecked] = useState(false);
  const [scanStatus, setScanStatus] = useState<ScanProgressDto | null>(null);
  const [newFolderPath, setNewFolderPath] = useState('');
  const [newFolderPlatform, setNewFolderPlatform] = useState('auto');
  const [addingFolder, setAddingFolder] = useState(false);
  const [pickingFolder, setPickingFolder] = useState(false);

  // Paginated local folder games state
  const [selectedFolderId, setSelectedFolderId] = useState('all');
  const [localPlatform, setLocalPlatform] = useState('all');
  const [selectedSubfolder, setSelectedSubfolder] = useState('all');
  const [localGenre, setLocalGenre] = useState('all');
  const [localQueryInput, setLocalQueryInput] = useState('');
  const [localQueryDebounced, setLocalQueryDebounced] = useState('');
  const [localSort, setLocalSort] = useState<CatalogSortMode>('default');
  const [localHideDuplicates, setLocalHideDuplicates] = useState(true);
  const [onlyWithArt, setOnlyWithArt] = useState(false);
  const [page, setPage] = useState(1);
  const [localLoading, setLocalLoading] = useState(false);
  const [localGames, setLocalGames] = useState<LocalFolderGameDto[]>([]);
  const [localTotal, setLocalTotal] = useState(0);
  const [localRawTotal, setLocalRawTotal] = useState<number | undefined>(undefined);
  const [totalPages, setTotalPages] = useState(1);
  const [subfolders, setSubfolders] = useState<Array<{ name: string; count: number }>>([]);
  const [localGenres, setLocalGenres] = useState<Array<{ name: string; count: number }>>([]);
  const [platformCounts, setPlatformCounts] = useState<Record<string, number>>({});

  // Browser SMB/USB Folder state
  const [browserFolderLabel, setBrowserFolderLabel] = useState('');
  const [browserGames, setBrowserGames] = useState<BrowserIndexedGame[]>([]);
  const [browserQuery, setBrowserQuery] = useState('');
  const [browserPlatform, setBrowserPlatform] = useState('all');
  const [browserSort, setBrowserSort] = useState<CatalogSortMode>('default');
  const [browserHideDuplicates, setBrowserHideDuplicates] = useState(true);
  const [browserPage, setBrowserPage] = useState(1);

  // Enrichment, Launch & Detail Modal state
  const [batchEnriching, setBatchEnriching] = useState(false);
  const [browserEnrichProgress, setBrowserEnrichProgress] = useState<string | null>(null);
  const autoEnrichProgress = routerSnap.enrichProgress || browserEnrichProgress;
  const [enrichingGameId, setEnrichingGameId] = useState<string | null>(null);
  const [browserScrapeState, setBrowserScrapeState] = useState<{
    mode: 'scrape' | 'zip';
    done: number;
    total: number;
    foundCount: number;
    currentTitle: string;
  } | null>(null);
  const [launchingGameId, setLaunchingGameId] = useState<string | null>(null);
  const [launchState, setLaunchState] = useState<LaunchPipelineState | null>(null);
  const [detailTarget, setDetailTarget] = useState<LibraryDetailTarget>(null);

  const browserDirInputRef = useRef<HTMLInputElement | null>(null);
  const browserExportAbortRef = useRef<AbortController | null>(null);
  const allListTopRef = useRef<HTMLDivElement | null>(null);
  const localListTopRef = useRef<HTMLDivElement | null>(null);
  const savedListTopRef = useRef<HTMLDivElement | null>(null);
  const prevScanningRef = useRef(false);
  const autoTriedEnrichRef = useRef<Set<string>>(new Set());
  const autoEnrichSeqRef = useRef(0);
  const allGamesRef = useRef<UnifiedDisplayItem[]>([]);
  allGamesRef.current = allGames;
  const browserGamesRef = useRef<BrowserIndexedGame[]>([]);

  useEffect(() => {
    const prev = browserGamesRef.current;
    browserGamesRef.current = browserGames;
    for (const g of prev) {
      if (g.coverObjectUrl && !browserGames.some((n) => n.coverObjectUrl === g.coverObjectUrl)) {
        URL.revokeObjectURL(g.coverObjectUrl);
      }
    }
  }, [browserGames]);

  useEffect(() => {
    return () => {
      for (const g of browserGamesRef.current) {
        if (g.coverObjectUrl) URL.revokeObjectURL(g.coverObjectUrl);
      }
    };
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      setLocalQueryDebounced(localQueryInput.trim());
      setPage(1);
    }, 220);
    return () => clearTimeout(t);
  }, [localQueryInput]);

  useEffect(() => {
    const t = setTimeout(() => {
      setAllQueryDebounced(allQueryInput.trim());
      setAllPage(1);
    }, 220);
    return () => clearTimeout(t);
  }, [allQueryInput]);

  useEffect(() => {
    setPage(1);
    setAllPage(1);
    setSavedPage(1);
    setBrowserPage(1);
  }, [listFilter]);

  useEffect(() => {
    if (!collectionMenuKey) return;
    const onDocClick = () => setCollectionMenuKey(null);
    window.addEventListener('click', onDocClick);
    return () => window.removeEventListener('click', onDocClick);
  }, [collectionMenuKey]);

  const metaPayload = useMemo(
    () => buildMetaFilterPayload(userMeta, listFilter),
    [listFilter, userMeta]
  );

  const filterLookupKeys = useMemo(
    () =>
      new Set<string>([
        ...metaPayload.ids,
        ...metaPayload.canonicalKeys,
        ...metaPayload.canonicalKeys.map((k) => `can:${k}`),
      ]),
    [metaPayload]
  );

  const loadFoldersAndStatus = useCallback(async () => {
    try {
      if (!navigator.onLine || !(await isBackendAvailable())) return;
      const res = await fetch('/api/local-folders/list');
      if (!res.ok) return;
      const data = await safeJson<{
        folders?: RegisteredFolderDto[];
        status?: ScanProgressDto;
      }>(res);
      if (!data) return;
      setFolders(data.folders || []);
      setScanStatus(data.status || null);
    } catch {
      // Ignore offline / static hosting
    } finally {
      setFoldersLoaded(true);
    }
  }, []);

  const refreshClientNetwork = useCallback(async () => {
    const snap = getRouterLibrarySnapshot().loaded
      ? await reloadRouterLibraryFromDb()
      : await ensureRouterLibraryLoaded();
    const clientSum = snap.shares.reduce((acc, s) => acc + (s.totalGames || 0), 0);

    let serverSum = 0;
    if (navigator.onLine && (await isBackendAvailable())) {
      try {
        const res = await fetch('/api/network-shares/list');
        if (res.ok) {
          const data = await safeJson<{ shares?: Array<{ totalGames?: number }> }>(res);
          if (data) {
            serverSum = (data.shares || []).reduce((acc, s) => acc + (s.totalGames || 0), 0);
          }
        }
      } catch {
        // Ignore
      }
    }
    setServerNetGamesCount(serverSum + clientSum);
    setNetworkChecked(true);
  }, []);

  const refreshCacheStats = useCallback(async () => {
    try {
      if (!navigator.onLine || !(await isBackendAvailable())) return;
      const res = await fetch('/api/cache/stats');
      if (res.ok) {
        const data = await safeJson<CacheStats>(res);
        if (data) setCacheStats(data);
      }
    } catch {
      // Ignore offline / static hosting
    }
  }, []);

  useEffect(() => {
    void loadFoldersAndStatus();
    void refreshClientNetwork();
    void refreshCacheStats();
    void isBackendAvailable().then((up) => setHasNodeBackend(up));
  }, [loadFoldersAndStatus, refreshCacheStats, refreshClientNetwork]);

  // Keep user on unified "Все игры" view (it already shows offline cache when disconnected)

  // Build client-side unified candidates (Cache + Browser Folder + Client WebDAV Shares)
  const clientUnifiedPool = useMemo<UnifiedDisplayItem[]>(
    () =>
      buildClientUnifiedPool({
        allSourceFilter,
        browserFolderLabel,
        browserGames,
        clientNetGames,
        clientNetShareLabels,
        roms,
        selectedClientShare,
      }),
    [
      allSourceFilter,
      browserFolderLabel,
      browserGames,
      clientNetGames,
      clientNetShareLabels,
      roms,
      selectedClientShare,
    ]
  );

  const toUnifiedVariant = useCallback((it: UnifiedDisplayItem): CatalogVariantRef => {
    const tags = analyzeReleaseTags(it.fileName, it.title);
    return {
      id: it.id,
      label: it.fileName,
      sizeLabel: it.sizeLabel,
      group: it.sourceLabel,
      isRussian: tags.isRussian,
      isCached: it.isCached,
      fileName: it.fileName,
      crc32: it.crc32,
      sourceType: it.sourceOrigin,
      sourceId: it.sourceId,
      romUrl: it.fileUrl,
    };
  }, []);

  const loadUnifiedLibrary = useCallback(async () => {
    if (listFilter !== 'all' && filterLookupKeys.size === 0) {
      setAllGames([]);
      setAllTotal(0);
      setAllRawTotal(0);
      setAllTotalPages(1);
      return;
    }

    setAllLoading(true);
    try {
      const effectiveSort: CatalogSortMode =
        listFilter === 'recent' && allSort === 'default' ? 'recent' : allSort;
      const qLower = allQueryDebounced.toLowerCase();

      // 1. Filter client pool (Cache + Browser Folder + Client WebDAV)
      const clientGenreMap = new Map<string, number>();
      const clientFilteredPrePlatform = clientUnifiedPool.filter((it) => {
        const gClean = (it.genre || '').trim();
        if (gClean && gClean !== 'Ретро-картридж') {
          clientGenreMap.set(gClean, (clientGenreMap.get(gClean) || 0) + 1);
        }
        if (listFilter !== 'all' && !matchesCandidateMetaKeys(it, filterLookupKeys)) {
          return false;
        }
        if (allGenre !== 'all' && !gClean.toLowerCase().includes(allGenre.toLowerCase())) {
          return false;
        }
        if (allOnlyWithArt && !it.coverUrl) return false;
        if (qLower) {
          const hay = `${it.title} ${it.fileName} ${it.description} ${gClean} ${it.sourceLabel}`.toLowerCase();
          if (!hay.includes(qLower)) return false;
        }
        return true;
      });

      // 2. Query server unified / source endpoint when appropriate & online
      const shouldQueryServer =
        navigator.onLine &&
        hasNodeBackend &&
        allSourceFilter !== 'cache' &&
        allSourceFilter !== 'browser' &&
        (folders.length > 0 || serverNetGamesCount > clientNetGames.length);

      let serverRawTotal = 0;
      let serverTotal = 0;
      let serverTotalPages = 1;
      let serverItems: UnifiedDisplayItem[] = [];
      let serverPlatformCounts: Record<string, number> = {};
      let serverGenres: Array<{ name: string; count: number }> = [];

      if (shouldQueryServer) {
        const endpoint =
          allSourceFilter === 'local'
            ? '/api/local-folders/games'
            : allSourceFilter === 'network'
              ? '/api/network-shares/games'
              : '/api/library/unified';

        const folderLabelMap = new Map(folders.map((f) => [f.id, f.label]));
        try {
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              platform: allPlatform,
              genre: allGenre,
              ids: metaPayload.ids,
              canonicalKeys: metaPayload.canonicalKeys,
              recentMap: metaPayload.recentMap,
              q: allQueryDebounced,
              onlyWithArt: allOnlyWithArt,
              sort: effectiveSort,
              dedupe: allHideDuplicates,
              page: allPage,
              pageSize: 36,
            }),
          });
          if (res.ok) {
            const data = await safeJson<{
              total?: number;
              rawTotal?: number;
              totalPages?: number;
              items?: Array<
                LocalFolderGameDto & {
                  sourceOrigin?: 'local' | 'network';
                  sourceId?: string;
                  sourceLabel?: string;
                  shareId?: string;
                  fileUrl?: string;
                }
              >;
              genres?: Array<{ name: string; count: number }>;
              platformCounts?: Record<string, number>;
            }>(res);
            if (data && Array.isArray(data.items)) {
              serverTotal = data.total || 0;
              serverRawTotal = data.rawTotal ?? serverTotal;
              serverTotalPages = data.totalPages || 1;
              serverGenres = data.genres || [];
              serverPlatformCounts = data.platformCounts || {};
              serverItems = data.items.map((raw) => {
                const origin: 'local' | 'network' =
                  allSourceFilter === 'local'
                    ? 'local'
                    : allSourceFilter === 'network'
                      ? 'network'
                      : raw.sourceOrigin || (raw.shareId ? 'network' : 'local');
                const sourceId = raw.sourceId || raw.folderId || raw.shareId || '';
                const sourceLabel =
                  raw.sourceLabel ||
                  (origin === 'local'
                    ? folderLabelMap.get(sourceId) || 'Папка'
                    : 'Сеть');
                return normalizeServerUnifiedItem(
                  {
                    ...raw,
                    sourceOrigin: origin,
                    sourceId,
                    sourceLabel,
                  },
                  roms
                );
              });
            }
          }
        } catch {
          // Offline / static hosting fallback
        }
      }

      // Case A: Server returned large/authoritative results and we also have client items
      if (serverItems.length > 0) {
        // Merge matching client items into current server items so variants & cache badges never duplicate
        const clientByCanKey = new Map<string, UnifiedDisplayItem[]>();
        for (const ci of clientFilteredPrePlatform) {
          if (allPlatform !== 'all' && ci.platform !== allPlatform) continue;
          const bucket = clientByCanKey.get(ci.canonicalKey) || [];
          bucket.push(ci);
          clientByCanKey.set(ci.canonicalKey, bucket);
        }

        const matchedCanKeys = new Set<string>();
        const enrichedServerItems = serverItems.map((si) => {
          const matchingClients = allHideDuplicates ? clientByCanKey.get(si.canonicalKey) : undefined;
          if (!matchingClients || matchingClients.length === 0) return si;
          matchedCanKeys.add(si.canonicalKey);

          const existingVariants = si.variants || [toUnifiedVariant(si)];
          const mergedVariants: CatalogVariantRef[] = [...existingVariants];
          for (const mc of matchingClients) {
            const mv = toUnifiedVariant(mc);
            if (!mergedVariants.some((ev) => ev.id === mv.id && ev.sourceType === mv.sourceType)) {
              mergedVariants.unshift(mv);
            }
          }
          const cacheMatch = matchingClients.find((c) => c.cachedRom)?.cachedRom || si.cachedRom;
          return {
            ...si,
            isCached: Boolean(si.isCached || cacheMatch),
            cachedRom: cacheMatch,
            coverUrl: si.coverUrl || cacheMatch?.coverImage || matchingClients[0]?.coverUrl || null,
            variants: mergedVariants,
            duplicateCount: mergedVariants.length,
          };
        });

        // On page 1, surface extra client-origin items (e.g., Homebrew / Emu-Land cache / Browser folder / Client WebDAV)
        // that aren't redundant copies of server local/net items
        let combinedPageItems = enrichedServerItems;
        if (allPage === 1 && allSourceFilter !== 'local') {
          const extraClientCandidates = clientFilteredPrePlatform.filter((ci) => {
            if (matchedCanKeys.has(ci.canonicalKey)) return false;
            if (
              ci.sourceOrigin === 'cache' &&
              (ci.sourceKey?.startsWith('local:') || ci.sourceKey?.startsWith('net:'))
            ) {
              // Originated from local folder or server net share already represented in server index
              return false;
            }
            return true;
          });

          const dedupedExtras = deduplicateCatalogItems(extraClientCandidates, {
            enabled: allHideDuplicates,
            preferRussian: true,
            getScore: (item) =>
              scoreCatalogCandidate({
                title: item.title,
                fileName: item.fileName,
                genre: item.genre,
                description: item.description,
                hasCover: Boolean(item.coverUrl),
                isCached: item.isCached,
                sourcePriority: item.sourceOrigin === 'cache' ? 120 : 40,
                preferRussian: true,
              }),
            toVariant: toUnifiedVariant,
          });

          const platExtras =
            allPlatform === 'all'
              ? dedupedExtras.items
              : dedupedExtras.items.filter((x) => x.platform === allPlatform);

          if (platExtras.length > 0 && serverTotal <= 120) {
            const fullMerged = deduplicateCatalogItems([...platExtras, ...enrichedServerItems], {
              enabled: allHideDuplicates,
              preferRussian: true,
              getScore: (item) =>
                scoreCatalogCandidate({
                  title: item.title,
                  fileName: item.fileName,
                  genre: item.genre,
                  description: item.description,
                  hasCover: Boolean(item.coverUrl),
                  isCached: item.isCached,
                  sourcePriority: item.sourceOrigin === 'cache' ? 120 : 40,
                  preferRussian: true,
                }),
              toVariant: (it) =>
                it.variants && it.variants.length > 0 ? it.variants[0] : toUnifiedVariant(it),
            });
            combinedPageItems = sortCatalogEntries(fullMerged.items, effectiveSort, {
              getLastPlayed: (it) => lookupGameMeta(userMeta, it)?.lastPlayedAt || 0,
              getIsCached: (it) => it.isCached || Boolean(it.coverUrl),
              hasQuery: Boolean(qLower),
            });
          } else if (platExtras.length > 0) {
            combinedPageItems = [...platExtras.slice(0, 12), ...enrichedServerItems];
          }
        }

        // Merge client genres + server genres cleanly
        const mergedGenreMap = new Map<string, number>();
        for (const sg of serverGenres) mergedGenreMap.set(sg.name, sg.count);
        for (const [gn, cnt] of clientGenreMap.entries()) {
          mergedGenreMap.set(gn, Math.max(mergedGenreMap.get(gn) || 0, cnt));
        }

        const mergedPlatCounts = { ...serverPlatformCounts };
        for (const ci of clientFilteredPrePlatform) {
          if (
            ci.sourceOrigin !== 'cache' ||
            (!ci.sourceKey?.startsWith('local:') && !ci.sourceKey?.startsWith('net:'))
          ) {
            mergedPlatCounts[ci.platform] = Math.max(mergedPlatCounts[ci.platform] || 0, 1);
          }
        }

        setAllGames(combinedPageItems);
        setAllTotal(serverTotal);
        setAllRawTotal(serverRawTotal);
        setAllTotalPages(serverTotalPages);
        setAllGenres(
          Array.from(mergedGenreMap.entries())
            .map(([name, count]) => ({ name, count }))
            .sort((a, b) => b.count - a.count)
            .slice(0, 30)
        );
        setAllPlatformCounts(mergedPlatCounts);
        return;
      }

      // Case B: Client-only mode (Cache + Browser Folder + Client WebDAV shares, or server empty)
      const dedupedClient = deduplicateCatalogItems(clientFilteredPrePlatform, {
        enabled: allHideDuplicates,
        preferRussian: true,
        getScore: (item) =>
          scoreCatalogCandidate({
            title: item.title,
            fileName: item.fileName,
            genre: item.genre,
            description: item.description,
            hasCover: Boolean(item.coverUrl),
            hasDirectRom: true,
            isCached: item.isCached,
            sourcePriority:
              item.sourceOrigin === 'cache'
                ? 200
                : item.sourceOrigin === 'browser'
                  ? 50
                  : 20,
            preferRussian: true,
          }),
        toVariant: toUnifiedVariant,
        mergeRichFields: (primary, cand) => {
          const { screenshots: mergedShots, usedEmuLand } = mergeScreenshotLists(
            primary.screenshots,
            cand.screenshots,
            5
          );
          const baseCover = primary.coverUrl || cand.coverUrl || mergedShots[0] || null;
          return {
            ...primary,
            isCached: primary.isCached || cand.isCached,
            cachedRom: primary.cachedRom || cand.cachedRom,
            coverUrl: usedEmuLand ? mergedShots[0] || baseCover : baseCover,
            screenshots: mergedShots,
            description:
              primary.description.length < cand.description.length
                ? cand.description
                : primary.description,
          };
        },
      });

      const nextPlatCounts: Record<string, number> = {};
      for (const it of dedupedClient.items) {
        nextPlatCounts[it.platform] = (nextPlatCounts[it.platform] || 0) + 1;
      }

      const platMatched =
        allPlatform === 'all'
          ? dedupedClient.items
          : dedupedClient.items.filter((it) => it.platform === allPlatform);

      const rawPlatTotal =
        allPlatform === 'all'
          ? clientFilteredPrePlatform.length
          : clientFilteredPrePlatform.filter((it) => it.platform === allPlatform).length;

      const sortedClient = sortCatalogEntries(platMatched, effectiveSort, {
        getLastPlayed: (it) => lookupGameMeta(userMeta, it)?.lastPlayedAt || 0,
        getIsCached: (it) => it.isCached || Boolean(it.coverUrl),
        hasQuery: Boolean(qLower),
      });

      const pageSize = 36;
      const calcTotalPages = Math.max(1, Math.ceil(sortedClient.length / pageSize));
      const safePage = Math.min(allPage, calcTotalPages);
      const start = (safePage - 1) * pageSize;

      setAllGames(sortedClient.slice(start, start + pageSize));
      setAllTotal(sortedClient.length);
      setAllRawTotal(rawPlatTotal);
      setAllTotalPages(calcTotalPages);
      setAllGenres(
        Array.from(clientGenreMap.entries())
          .map(([name, count]) => ({ name, count }))
          .sort((a, b) => b.count - a.count)
      );
      setAllPlatformCounts(nextPlatCounts);
    } finally {
      setAllLoading(false);
    }
  }, [
    allGenre,
    allHideDuplicates,
    allOnlyWithArt,
    allPage,
    allPlatform,
    allQueryDebounced,
    allSort,
    allSourceFilter,
    clientNetGames.length,
    clientUnifiedPool,
    filterLookupKeys,
    folders,
    hasNodeBackend,
    listFilter,
    metaPayload,
    roms,
    serverNetGamesCount,
    toUnifiedVariant,
    userMeta,
  ]);

  const loadLocalGames = useCallback(async () => {
    if (listFilter !== 'all' && metaPayload.ids.length === 0 && metaPayload.canonicalKeys.length === 0) {
      setLocalGames([]);
      setLocalTotal(0);
      setLocalRawTotal(0);
      setTotalPages(1);
      return;
    }

    setLocalLoading(true);
    try {
      if (!navigator.onLine || !(await isBackendAvailable())) return;
      const effectiveSort: CatalogSortMode =
        listFilter === 'recent' && localSort === 'default' ? 'recent' : localSort;

      const res = await fetch('/api/local-folders/games', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          folderId: selectedFolderId,
          platform: localPlatform,
          subfolder: selectedSubfolder,
          genre: localGenre,
          ids: metaPayload.ids,
          canonicalKeys: metaPayload.canonicalKeys,
          recentMap: metaPayload.recentMap,
          q: localQueryDebounced,
          onlyWithArt,
          sort: effectiveSort,
          dedupe: localHideDuplicates,
          page,
          pageSize: 36,
        }),
      });
      if (!res.ok) return;
      const data = await safeJson<{
        total: number;
        rawTotal?: number;
        page: number;
        totalPages: number;
        items: LocalFolderGameDto[];
        subfolders: Array<{ name: string; count: number }>;
        genres?: Array<{ name: string; count: number }>;
        platformCounts: Record<string, number>;
      }>(res);
      if (!data) return;
      setLocalGames(data.items || []);
      setLocalTotal(data.total || 0);
      setLocalRawTotal(data.rawTotal);
      setTotalPages(data.totalPages || 1);
      setSubfolders(data.subfolders || []);
      setLocalGenres(data.genres || []);
      setPlatformCounts(data.platformCounts || {});
    } catch {
      // Ignore
    } finally {
      setLocalLoading(false);
    }
  }, [
    listFilter,
    localGenre,
    localHideDuplicates,
    localPlatform,
    localQueryDebounced,
    localSort,
    metaPayload,
    onlyWithArt,
    page,
    selectedFolderId,
    selectedSubfolder,
  ]);

  useEffect(() => {
    if (libraryMode === 'all') {
      void loadUnifiedLibrary();
    } else if (libraryMode === 'folders' || libraryMode === 'sources') {
      void loadLocalGames();
      void refreshCacheStats();
    } else if (libraryMode === 'network' || libraryMode === 'saved') {
      void refreshCacheStats();
    }
  }, [libraryMode, loadLocalGames, loadUnifiedLibrary, refreshCacheStats]);

  const allVisibleIdsKey = useMemo(() => allGames.map((g) => g.id).join('|'), [allGames]);

  // Automatically fetch real covers & Wikipedia descriptions via the single shared coordinator
  useEffect(() => {
    if (
      libraryMode !== 'all' ||
      allLoading ||
      batchEnriching ||
      !navigator.onLine ||
      !allVisibleIdsKey
    ) {
      return;
    }

    // 1) Router USB network games go through the single shared store coordinator (zero duplicates across tabs)
    const netIds = new Set(
      allGamesRef.current
        .filter((g) => g.sourceOrigin === 'network' && g.id.startsWith('cnetg-'))
        .map((g) => g.id)
    );
    if (netIds.size > 0) {
      const netTargets = getRouterLibrarySnapshot().games.filter((g) => netIds.has(g.id));
      if (netTargets.length > 0) {
        void enrichRouterGamesShared(netTargets, { concurrency: 5 });
      }
    }

    // 2) Local browser-picked folder files (in-memory only, not in routerLibraryStore)
    const browserTargets = allGamesRef.current.filter((g) => {
      if (autoTriedEnrichRef.current.has(g.id)) return false;
      if (g.sourceOrigin !== 'browser') return false;
      const hasCover = Boolean(sanitizeCoverUrlForRuntime(g.coverUrl));
      const hasDesc = Boolean(g.description && !isWeakCatalogDescription(g.description));
      return !hasCover || !hasDesc;
    });
    if (browserTargets.length === 0) return;

    let cancelled = false;
    const seq = ++autoEnrichSeqRef.current;
    for (const t of browserTargets) autoTriedEnrichRef.current.add(t.id);

    void (async () => {
      let done = 0;
      let cursor = 0;
      setBrowserEnrichProgress(`${done}/${browserTargets.length}`);
      const worker = async () => {
        while (cursor < browserTargets.length && !cancelled && seq === autoEnrichSeqRef.current) {
          const target = browserTargets[cursor++];
          try {
            const enriched = await enrichGameMetaClient({
              platform: target.platform,
              fileName: target.fileName,
              title: target.title,
              sizeLabel: target.sizeLabel,
              onlineArt: true,
            });
            if (cancelled || seq !== autoEnrichSeqRef.current) return;
            const nextCover = enriched.coverUrl || sanitizeCoverUrlForRuntime(target.coverUrl, false) || null;
            const nextDesc =
              enriched.description && !isWeakCatalogDescription(enriched.description)
                ? enriched.description
                : target.description;
            if (enriched.coverUrl || nextDesc) {
              setAllGames((prev) =>
                prev.map((g) =>
                  g.id === target.id
                    ? {
                        ...g,
                        coverUrl: nextCover,
                        description: nextDesc,
                        screenshots:
                          enriched.screenshots.length > 0
                            ? enriched.screenshots
                            : nextCover
                              ? [nextCover]
                              : [],
                        developer: enriched.developer || g.developer,
                        year: enriched.year || g.year,
                        genre: enriched.genre || g.genre,
                        players: enriched.players || g.players,
                      }
                    : g
                )
              );
            }
          } catch {
            // Skip single failure
          } finally {
            done++;
            if (!cancelled && seq === autoEnrichSeqRef.current) {
              setBrowserEnrichProgress(`${done}/${browserTargets.length}`);
            }
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, browserTargets.length) }, () => worker()));
    })().finally(() => {
      if (seq === autoEnrichSeqRef.current) setBrowserEnrichProgress(null);
    });

    return () => {
      cancelled = true;
    };
  }, [allLoading, allVisibleIdsKey, batchEnriching, libraryMode]);

  // Keep visible library cards synced when shared store enriches covers/descriptions from any tab
  useEffect(() => {
    if (routerSnap.games.length === 0) return;
    const byId = new Map(routerSnap.games.map((g) => [g.id, g]));
    setAllGames((prev) => {
      if (prev.length === 0) return prev;
      let changed = false;
      const next = prev.map((g) => {
        if (g.sourceOrigin !== 'network') return g;
        const fresh = byId.get(g.id);
        if (!fresh) return g;
        if (
          fresh.coverUrl === g.coverUrl &&
          fresh.description === g.description &&
          fresh.metaStatus === g.metaStatus
        ) {
          return g;
        }
        changed = true;
        return {
          ...g,
          coverUrl: fresh.coverUrl,
          screenshots: fresh.screenshots,
          description: fresh.description,
          developer: fresh.developer,
          year: fresh.year,
          genre: fresh.genre,
          players: fresh.players,
          metaStatus: fresh.metaStatus,
        };
      });
      return changed ? next : prev;
    });
  }, [routerSnap.games]);

  // Poll scan/enrichment progress when active
  useEffect(() => {
    const active = Boolean(scanStatus?.scanning || scanStatus?.enrichingBatch);
    if (prevScanningRef.current && !active) {
      void loadFoldersAndStatus();
      void loadLocalGames();
      if (libraryMode === 'all') void loadUnifiedLibrary();
    }
    prevScanningRef.current = active;

    if (!active) return;
    const timer = setInterval(() => {
      void loadFoldersAndStatus();
    }, 900);
    return () => clearInterval(timer);
  }, [
    libraryMode,
    loadFoldersAndStatus,
    loadLocalGames,
    loadUnifiedLibrary,
    scanStatus?.enrichingBatch,
    scanStatus?.scanning,
  ]);

  const handleBrowseWinFolder = async () => {
    setPickingFolder(true);
    try {
      const res = await fetch('/api/local-folders/pick', { method: 'POST' });
      const data = await safeJson<{
        supported: boolean;
        path: string | null;
        cancelled?: boolean;
      }>(res);
      if (!data) {
        await handleOpenBrowserDirectory();
        return;
      }
      if (!data.supported) {
        await handleOpenBrowserDirectory();
        return;
      }
      if (data.path) {
        setNewFolderPath(data.path);
      }
    } catch {
      await handleOpenBrowserDirectory();
    } finally {
      setPickingFolder(false);
    }
  };

  const handleAddFolder = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = newFolderPath.trim();
    if (!trimmed) {
      await handleOpenBrowserDirectory();
      return;
    }
    setAddingFolder(true);
    try {
      const res = await fetch('/api/local-folders/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: trimmed,
          defaultPlatform: newFolderPlatform,
        }),
      });
      const data = await safeJson<{
        folder?: RegisteredFolderDto;
        status?: ScanProgressDto;
        error?: string;
      }>(res);
      if (!data) {
        onNotify(
          'На роутере без Node-сервера пути ПК недоступны — открываю выбор папки через браузер. Для USB-дисков роутера используйте вкладку «Сетевые диски».'
        );
        await handleOpenBrowserDirectory();
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Не удалось подключить папку');
      setNewFolderPath('');
      if (data.folder) {
        setSelectedFolderId(data.folder.id);
      }
      setScanStatus(
        data.status || {
          scanning: true,
          folderId: data.folder?.id || null,
          folderLabel: data.folder?.label || trimmed,
          scannedDirs: 0,
          foundGames: 0,
          matchedLocalArt: 0,
          enrichingBatch: false,
          enrichDone: 0,
          enrichTotal: 0,
          lastError: null,
        }
      );
      await loadFoldersAndStatus();
      onNotify(`Папка «${data.folder?.label || trimmed}» добавлена, идёт сканирование игр...`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка добавления папки', true);
    } finally {
      setAddingFolder(false);
    }
  };

  const handleRescanFolder = async (folderId: string) => {
    try {
      const res = await fetch('/api/local-folders/rescan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderId }),
      });
      const data = res.ok ? await safeJson<{ status?: ScanProgressDto }>(res) : null;
      if (!data) throw new Error('Не удалось запустить пересканирование');
      if (data.status) setScanStatus(data.status);
      await loadFoldersAndStatus();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка пересканирования', true);
    }
  };

  const handleRemoveFolder = async (folderId: string) => {
    try {
      await fetch(`/api/local-folders/${encodeURIComponent(folderId)}`, { method: 'DELETE' });
      if (selectedFolderId === folderId) setSelectedFolderId('all');
      await loadFoldersAndStatus();
      await loadLocalGames();
      if (libraryMode === 'all') await loadUnifiedLibrary();
      onNotify('Папка отключена от библиотеки');
    } catch {
      onNotify('Не удалось удалить папку', true);
    }
  };

  const handleEnrichOne = async (gameId: string) => {
    setEnrichingGameId(gameId);
    try {
      const res = await fetch('/api/local-folders/enrich', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gameId }),
      });
      const data = await safeJson<{ game?: LocalFolderGameDto; error?: string }>(res);
      if (!data || !res.ok || !data.game) {
        throw new Error(data?.error || 'Не удалось обновить метаданные');
      }
      setLocalGames((prev) => prev.map((g) => (g.id === gameId ? { ...g, ...data.game! } : g)));
      setAllGames((prev) =>
        prev.map((g) =>
          g.id === gameId
            ? {
                ...g,
                coverUrl: data.game!.coverUrl,
                screenshots: data.game!.screenshots,
                description: data.game!.description,
                developer: data.game!.developer,
                year: data.game!.year,
                genre: data.game!.genre,
                metaStatus: data.game!.metaStatus,
              }
            : g
        )
      );
      setDetailTarget((prev) => {
        if (!prev) return prev;
        if (prev.kind === 'local' && prev.item.id === gameId) {
          return { kind: 'local', item: { ...prev.item, ...data.game! } };
        }
        if (prev.kind === 'unified' && prev.item.id === gameId) {
          return {
            kind: 'unified',
            item: {
              ...prev.item,
              coverUrl: data.game!.coverUrl,
              screenshots: data.game!.screenshots,
              description: data.game!.description,
              developer: data.game!.developer,
              year: data.game!.year,
              genre: data.game!.genre,
              metaStatus: data.game!.metaStatus,
            },
          };
        }
        return prev;
      });
      onNotify(`Загружены описание и скриншоты для «${data.game.title}»`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка загрузки описания', true);
    } finally {
      setEnrichingGameId(null);
    }
  };

  const handleEnrichSavedOne = async (romId: string) => {
    if (!onEnrichSavedRom) return;
    setEnrichingGameId(romId);
    try {
      await onEnrichSavedRom(romId);
    } finally {
      setEnrichingGameId(null);
    }
  };

  const handleEnrichBrowserOne = async (bg: BrowserIndexedGame) => {
    setEnrichingGameId(bg.id);
    try {
      let enriched: {
        description?: string;
        developer?: string;
        year?: string;
        genre?: string;
        players?: string;
        coverUrl?: string | null;
        screenshots?: string[];
        error?: string;
      } | null = null;

      if (navigator.onLine) {
        try {
          const qs = new URLSearchParams({
            platform: bg.platform,
            fileName: bg.fileName,
            title: bg.title,
          });
          const res = await fetch(`/api/internet/enrich-meta?${qs.toString()}`);
          const data = await safeJson<NonNullable<typeof enriched>>(res);
          if (res.ok && data) {
            enriched = data;
          }
        } catch {
          // Fallback to autonomous client enricher
        }
      }

      if (!enriched) {
        enriched = await enrichGameMetaClient({
          platform: bg.platform,
          fileName: bg.fileName,
          title: bg.title,
          sizeLabel: `${bg.sizeKb} КБ`,
          onlineArt: navigator.onLine,
        });
      }

      const nextPatch: Partial<BrowserIndexedGame> = {
        remoteCoverUrl: enriched.coverUrl || bg.remoteCoverUrl || null,
        screenshots:
          enriched.screenshots && enriched.screenshots.length > 0
            ? enriched.screenshots
            : bg.screenshots,
        description: enriched.description || bg.description,
        developer: enriched.developer || bg.developer,
        year: enriched.year || bg.year,
        genre: enriched.genre || bg.genre,
        players: enriched.players || bg.players,
        metaStatus: 'enriched',
      };
      setBrowserGames((prev) => prev.map((g) => (g.id === bg.id ? { ...g, ...nextPatch } : g)));
      setDetailTarget((prev) =>
        prev && prev.kind === 'browser' && prev.item.id === bg.id
          ? { kind: 'browser', item: { ...prev.item, ...nextPatch } }
          : prev
      );
      onNotify(`Обновлены обложка и описание для «${bg.title}»`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка подбора метаданных', true);
    } finally {
      setEnrichingGameId(null);
    }
  };

  const handleScrapeAllBrowserGames = async () => {
    const snapshot = browserGamesRef.current;
    if (snapshot.length === 0 || browserScrapeState) return;
    const targets = snapshot.filter((g) => !g.coverObjectUrl && !g.remoteCoverUrl);
    const workList = targets.length > 0 ? targets : snapshot;
    const abortCtrl = new AbortController();
    browserExportAbortRef.current = abortCtrl;
    let done = 0;
    let foundCount = 0;
    let cursor = 0;
    const concurrency = 4;

    setBrowserScrapeState({
      mode: 'scrape',
      done: 0,
      total: workList.length,
      foundCount: 0,
      currentTitle: workList[0]?.title || '',
    });

    const patchMap = new Map<string, Partial<BrowserIndexedGame>>();
    const flushPatches = () => {
      if (patchMap.size === 0) return;
      const copy = new Map(patchMap);
      patchMap.clear();
      setBrowserGames((prev) =>
        prev.map((g) => (copy.has(g.id) ? { ...g, ...copy.get(g.id)! } : g))
      );
    };

    try {
      const worker = async () => {
        while (cursor < workList.length && !abortCtrl.signal.aborted) {
          const bg = workList[cursor++];
          try {
            let enriched: {
              description?: string;
              developer?: string;
              year?: string;
              genre?: string;
              players?: string;
              coverUrl?: string | null;
              screenshots?: string[];
            } | null = null;
            if (navigator.onLine) {
              try {
                const qs = new URLSearchParams({
                  platform: bg.platform,
                  fileName: bg.fileName,
                  title: bg.title,
                });
                const res = await fetch(`/api/internet/enrich-meta?${qs.toString()}`, {
                  signal: abortCtrl.signal,
                });
                const data = await safeJson<NonNullable<typeof enriched>>(res);
                if (res.ok && data) enriched = data;
              } catch {
                // Fallback to client-side enricher
              }
            }
            if (!enriched) {
              enriched = await enrichGameMetaClient({
                platform: bg.platform,
                fileName: bg.fileName,
                title: bg.title,
                sizeLabel: `${bg.sizeKb} КБ`,
                onlineArt: navigator.onLine,
              });
            }
            if (enriched.coverUrl) foundCount++;
            patchMap.set(bg.id, {
              remoteCoverUrl: enriched.coverUrl || bg.remoteCoverUrl || null,
              screenshots:
                enriched.screenshots && enriched.screenshots.length > 0
                  ? enriched.screenshots
                  : bg.screenshots,
              description: enriched.description || bg.description,
              developer: enriched.developer || bg.developer,
              year: enriched.year || bg.year,
              genre: enriched.genre || bg.genre,
              players: enriched.players || bg.players,
              metaStatus: 'enriched',
            });
          } catch {
            // Skip failed entry
          }
          done++;
          if (done % 4 === 0 || done === workList.length) {
            flushPatches();
          }
          setBrowserScrapeState({
            mode: 'scrape',
            done,
            total: workList.length,
            foundCount,
            currentTitle: bg.title,
          });
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(concurrency, workList.length) }, () => worker())
      );
      flushPatches();
      onNotify(
        abortCtrl.signal.aborted
          ? `Подбор остановлен: обработано ${done} из ${workList.length}, найдено обложек: ${foundCount}`
          : `Готово! Обработано ${done} игр, найдено обложек и скринов: ${foundCount}`
      );
    } finally {
      browserExportAbortRef.current = null;
      setBrowserScrapeState(null);
    }
  };

  const handleDownloadBrowserGamelistXml = () => {
    const entries = browserGamesToExportEntries(browserGamesRef.current);
    if (entries.length === 0) return;
    downloadGamelistXml(entries, browserFolderLabel);
    onNotify(`Скачан gamelist.xml (${entries.length} игр)`);
  };

  const handleDownloadBrowserGamelistZip = async () => {
    const snapshot = browserGamesRef.current;
    if (snapshot.length === 0 || browserScrapeState) return;
    const abortCtrl = new AbortController();
    browserExportAbortRef.current = abortCtrl;
    setBrowserScrapeState({
      mode: 'zip',
      done: 0,
      total: snapshot.length,
      foundCount: 0,
      currentTitle: 'Подготовка картинок...',
    });
    try {
      const entries = browserGamesToExportEntries(snapshot);
      const res = await downloadGamelistWithMediaZip(entries, {
        folderLabel: browserFolderLabel,
        signal: abortCtrl.signal,
        onProgress: (p) => {
          setBrowserScrapeState({
            mode: 'zip',
            done: p.done,
            total: p.total,
            foundCount: p.downloadedImages,
            currentTitle: p.currentTitle,
          });
        },
      });
      onNotify(
        `ZIP готов: gamelist.xml (${res.totalGames} игр) + скачано картинок: ${res.downloadedImages}`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка сборки ZIP-архива', true);
    } finally {
      browserExportAbortRef.current = null;
      setBrowserScrapeState(null);
    }
  };

  const handleEnrichNetworkOne = async (gameId: string) => {
    if (!navigator.onLine) {
      onNotify('Подбор обложек и описаний доступен при подключении к интернету.', true);
      return;
    }
    setEnrichingGameId(gameId);
    try {
      const targetNet =
        allGames.find((g) => g.id === gameId) ||
        clientNetGames.find((g) => g.id === gameId);
      const useClient =
        gameId.startsWith('cnetg-') || !(await isBackendAvailable());

      if (useClient) {
        if (!targetNet) {
          throw new Error('Игра не найдена в списке');
        }
        const enriched = await enrichGameMetaClient({
          platform: targetNet.platform,
          fileName: targetNet.fileName,
          title: targetNet.title,
          sizeLabel: `${targetNet.sizeKb} КБ`,
          onlineArt: true,
        });
        const nextCover =
          enriched.coverUrl || sanitizeCoverUrlForRuntime(targetNet.coverUrl) || null;
        const nextShots =
          enriched.screenshots && enriched.screenshots.length > 0
            ? enriched.screenshots
            : nextCover
              ? [nextCover]
              : [];
        const nextDesc =
          enriched.description && !isWeakCatalogDescription(enriched.description)
            ? enriched.description
            : targetNet.description;
        const nextStatus: 'basic' | 'enriched' =
          nextCover && !isWeakCatalogDescription(nextDesc) ? 'enriched' : 'basic';
        const patch = {
          coverUrl: nextCover,
          screenshots: nextShots,
          description: nextDesc,
          developer: enriched.developer || targetNet.developer,
          year: enriched.year || targetNet.year,
          genre: enriched.genre || targetNet.genre,
          players: enriched.players || targetNet.players,
          metaStatus: nextStatus,
        };
        setAllGames((prev) =>
          prev.map((g) => (g.id === gameId ? { ...g, ...patch } : g))
        );
        setDetailTarget((prev) =>
          prev && prev.kind === 'unified' && prev.item.id === gameId
            ? { kind: 'unified', item: { ...prev.item, ...patch } }
            : prev
        );
        await patchRouterGamesAndBroadcast([{ id: gameId, ...patch }]);
        onNotify(
          nextCover
            ? `Постер и описание обновлены: «${targetNet.title}»`
            : `Описание обновлено для «${targetNet.title}», постер не найден`
        );
        return;
      }

      const res = await fetch('/api/network-shares/enrich', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gameId }),
      });
      const data = await safeJson<{ game?: LocalFolderGameDto; error?: string }>(res);
      if (!data || !res.ok || !data.game) {
        throw new Error(data?.error || 'Не удалось обновить метаданные');
      }
      setAllGames((prev) =>
        prev.map((g) =>
          g.id === gameId
            ? {
                ...g,
                coverUrl: data.game!.coverUrl,
                screenshots: data.game!.screenshots,
                description: data.game!.description,
                developer: data.game!.developer,
                year: data.game!.year,
                genre: data.game!.genre,
                players: data.game!.players,
                metaStatus: data.game!.metaStatus,
              }
            : g
        )
      );
      setDetailTarget((prev) =>
        prev && prev.kind === 'unified' && prev.item.id === gameId
          ? {
              kind: 'unified',
              item: {
                ...prev.item,
                coverUrl: data.game!.coverUrl,
                screenshots: data.game!.screenshots,
                description: data.game!.description,
                developer: data.game!.developer,
                year: data.game!.year,
                genre: data.game!.genre,
                players: data.game!.players,
                metaStatus: data.game!.metaStatus,
              },
            }
          : prev
      );
      onNotify(`Загружены описание и скриншоты для «${data.game.title}»`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка обновления метаданных', true);
    } finally {
      setEnrichingGameId(null);
    }
  };

  const handleEnrichVisiblePage = async () => {
    if (localGames.length === 0) return;
    setBatchEnriching(true);
    try {
      const targets = localGames
        .filter((g) => g.metaStatus !== 'enriched' || g.screenshots.length === 0)
        .slice(0, 36)
        .map((g) => g.id);
      const ids = targets.length > 0 ? targets : localGames.slice(0, 24).map((g) => g.id);
      const res = await fetch('/api/local-folders/enrich-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gameIds: ids }),
      });
      const data = await safeJson<{ updatedCount?: number; items?: LocalFolderGameDto[] }>(res);
      if (data?.items && data.items.length > 0) {
        const byId = new Map(data.items.map((g) => [g.id, g]));
        setLocalGames((prev) => prev.map((g) => (byId.has(g.id) ? { ...g, ...byId.get(g.id)! } : g)));
      }
      onNotify(`Обновлено обложек и описаний: ${data?.updatedCount || 0}`);
    } catch {
      onNotify('Не удалось обновить описания для страницы', true);
    } finally {
      setBatchEnriching(false);
    }
  };

  const handleEnrichAllVisiblePage = async () => {
    if (allGames.length === 0) return;
    if (!navigator.onLine) {
      onNotify('Подбор обложек и описаний доступен при подключении к сети.', true);
      return;
    }
    setBatchEnriching(true);
    try {
      const backendUp = await isBackendAvailable();
      const needsEnrich = (g: UnifiedDisplayItem) =>
        !sanitizeCoverUrlForRuntime(g.coverUrl, backendUp) ||
        isWeakCatalogDescription(g.description) ||
        g.metaStatus !== 'enriched';

      const localIds = backendUp
        ? allGames
            .filter((g) => g.sourceOrigin === 'local' && needsEnrich(g))
            .slice(0, 24)
            .map((g) => g.id)
        : [];
      const serverNetIds = backendUp
        ? allGames
            .filter(
              (g) =>
                g.sourceOrigin === 'network' &&
                !g.id.startsWith('cnetg-') &&
                needsEnrich(g)
            )
            .slice(0, 24)
            .map((g) => g.id)
        : [];
      const clientNetTargets = allGames
        .filter(
          (g) =>
            g.sourceOrigin === 'network' &&
            (g.id.startsWith('cnetg-') || !backendUp) &&
            needsEnrich(g)
        )
        .slice(0, 36);
      const browserTargets = allGames
        .filter((g) => g.sourceOrigin === 'browser' && g.browserGame && needsEnrich(g))
        .slice(0, 36);
      const cacheIds = allGames
        .filter((g) => g.sourceOrigin === 'cache' && needsEnrich(g))
        .slice(0, 24)
        .map((g) => g.id);

      let totalUpdated = 0;
      const tasks: Array<Promise<void>> = [];

      if (localIds.length > 0) {
        tasks.push(
          fetch('/api/local-folders/enrich-batch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ gameIds: localIds }),
          })
            .then((r) => safeJson<{ updatedCount?: number; items?: LocalFolderGameDto[] }>(r))
            .then((data) => {
              if (!data) return;
              totalUpdated += data.updatedCount || 0;
              if (data.items && data.items.length > 0) {
                const byId = new Map(data.items.map((x) => [x.id, x]));
                setAllGames((prev) =>
                  prev.map((g) => {
                    const hit = byId.get(g.id);
                    return hit
                      ? {
                          ...g,
                          coverUrl: hit.coverUrl,
                          screenshots: hit.screenshots,
                          description: hit.description,
                          developer: hit.developer,
                          year: hit.year,
                          genre: hit.genre,
                          players: hit.players,
                          metaStatus: hit.metaStatus,
                        }
                      : g;
                  })
                );
              }
            })
            .catch(() => {})
        );
      }

      if (serverNetIds.length > 0) {
        tasks.push(
          fetch('/api/network-shares/enrich-batch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ gameIds: serverNetIds }),
          })
            .then((r) => safeJson<{ updatedCount?: number; items?: LocalFolderGameDto[] }>(r))
            .then((data) => {
              if (!data) return;
              totalUpdated += data.updatedCount || 0;
              if (data.items && data.items.length > 0) {
                const byId = new Map(data.items.map((x) => [x.id, x]));
                setAllGames((prev) =>
                  prev.map((g) => {
                    const hit = byId.get(g.id);
                    return hit
                      ? {
                          ...g,
                          coverUrl: hit.coverUrl,
                          screenshots: hit.screenshots,
                          description: hit.description,
                          developer: hit.developer,
                          year: hit.year,
                          genre: hit.genre,
                          players: hit.players,
                          metaStatus: hit.metaStatus,
                        }
                      : g;
                  })
                );
              }
            })
            .catch(() => {})
        );
      }

      if (clientNetTargets.length > 0) {
        const clientIds = new Set(clientNetTargets.map((g) => g.id));
        const storeTargets = getRouterLibrarySnapshot().games.filter((g) => clientIds.has(g.id));
        if (storeTargets.length > 0) {
          tasks.push(
            enrichRouterGamesShared(storeTargets, { force: true, concurrency: 4 }).then((n) => {
              totalUpdated += n;
            })
          );
        }
      }

      if (browserTargets.length > 0) {
        tasks.push(
          (async () => {
            let cursor = 0;
            const worker = async () => {
              while (cursor < browserTargets.length) {
                const target = browserTargets[cursor++];
                const bg = target.browserGame!;
                try {
                  const enriched = await enrichGameMetaClient({
                    platform: bg.platform,
                    fileName: bg.fileName,
                    title: bg.title,
                    sizeLabel: `${bg.sizeKb} КБ`,
                    onlineArt: true,
                  });
                  const nextCover = enriched.coverUrl || bg.remoteCoverUrl || null;
                  const nextDesc =
                    enriched.description && !isWeakCatalogDescription(enriched.description)
                      ? enriched.description
                      : bg.description;
                  const nextStatus: 'basic' | 'enriched' =
                    nextCover && nextDesc && !isWeakCatalogDescription(nextDesc)
                      ? 'enriched'
                      : 'basic';
                  if (enriched.coverUrl) totalUpdated++;
                  setBrowserGames((prev) =>
                    prev.map((g) =>
                      g.id === bg.id
                        ? {
                            ...g,
                            remoteCoverUrl: nextCover,
                            screenshots:
                              enriched.screenshots.length > 0
                                ? enriched.screenshots
                                : g.screenshots,
                            description: nextDesc,
                            developer: enriched.developer || g.developer,
                            year: enriched.year || g.year,
                            genre: enriched.genre || g.genre,
                            players: enriched.players || g.players,
                            metaStatus: nextStatus,
                          }
                        : g
                    )
                  );
                } catch {
                  // Continue
                }
              }
            };
            await Promise.all(
              Array.from({ length: Math.min(4, browserTargets.length) }, () => worker())
            );
          })()
        );
      }

      if (cacheIds.length > 0 && onBatchEnrichSavedRoms) {
        tasks.push(
          onBatchEnrichSavedRoms(cacheIds)
            .then((n) => {
              totalUpdated += n;
            })
            .catch(() => {})
        );
      }

      await Promise.all(tasks);
      if (tasks.length === 0) {
        onNotify('У всех игр на этой странице уже загружены обложки и описания');
      } else {
        onNotify(`Обновлено обложек и описаний: ${totalUpdated}`);
      }
    } finally {
      setBatchEnriching(false);
    }
  };

  const handleLaunchLocalFolderGame = async (
    item: LocalFolderGameDto,
    variant?: RomVariantOption
  ) => {
    const targetId = variant?.id || item.id;
    const targetFileName = variant?.fileName || variant?.label || item.fileName;

    setLaunchingGameId(item.id);
    setDetailTarget(null);
    try {
      if (!variant) {
        const cachedMatch = resolveCachedRomMatch(roms, {
          id: targetId,
          sourceKey: `local:${targetId}`,
          crc32: item.crc32,
          platform: item.platform,
          title: item.title,
          fileName: targetFileName,
          canonicalKey: item.canonicalKey,
        });
        if (cachedMatch) {
          setLaunchState({
            title: item.title,
            platformLabel: item.platformLabel,
            stage: 'caching',
            fromCache: true,
            statusDetail: 'Найдено в локальном кэше — запуск игры...',
          });
          await new Promise((r) => setTimeout(r, 80));
          onSelectRom(cachedMatch);
          return;
        }
      }

      setLaunchState({
        title: item.title,
        platformLabel: item.platformLabel,
        stage: 'downloading',
        fromCache: true,
        statusDetail: `Чтение и распаковка файла ${targetFileName}...`,
      });

      const res = await fetch(`/api/local-folders/rom?id=${encodeURIComponent(targetId)}`);
      const data = await safeJson<{
        game?: LocalFolderGameDto;
        fileName?: string;
        base64?: string;
        embeddedDescription?: string;
        embeddedCoverDataUrl?: string;
        error?: string;
      }>(res);
      if (!data || !res.ok || !data.base64) {
        throw new Error(data?.error || 'Не удалось прочитать файл игры');
      }

      const bytes = base64ToUint8(data.base64);
      const parsed = parseUniversalRomBytes(
        bytes,
        data.fileName || targetFileName,
        item.platform
      );

      let workingItem = data.game || item;
      if (workingItem.metaStatus !== 'enriched' || workingItem.screenshots.length === 0) {
        setLaunchState({
          title: workingItem.title,
          platformLabel: parsed.platformLabel,
          stage: 'enriching',
          fromCache: true,
          bytesLoadedKb: Math.max(1, Math.round(bytes.length / 1024)),
          statusDetail: 'Подбор описания и скриншотов...',
        });
        try {
          const eRes = await fetch('/api/local-folders/enrich', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ gameId: targetId }),
            signal: AbortSignal.timeout(5500),
          });
          if (eRes.ok) {
            const eData = await safeJson<{ game?: LocalFolderGameDto }>(eRes);
            if (eData?.game) {
              workingItem = eData.game;
              setLocalGames((prev) => prev.map((g) => (g.id === item.id ? { ...g, ...workingItem } : g)));
            }
          }
        } catch {
          // Offline / timeout fallback: launch anyway
        }
      }

      setLaunchState({
        title: workingItem.title,
        platformLabel: parsed.platformLabel,
        stage: 'caching',
        fromCache: true,
        bytesLoadedKb: Math.max(1, Math.round(bytes.length / 1024)),
        statusDetail: 'Сохранение карточки в кэш и запуск приставки...',
      });

      await onInstallAndPlayLocal(parsed, {
        title: workingItem.title,
        description: data.embeddedDescription || workingItem.description,
        coverImage: workingItem.coverUrl || data.embeddedCoverDataUrl || undefined,
        screenshots: workingItem.screenshots,
        sourceKey: `local:${workingItem.id}`,
        year: workingItem.year,
        developer: workingItem.developer,
        genre: workingItem.genre,
      });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка запуска игры из папки', true);
    } finally {
      setLaunchState(null);
      setLaunchingGameId(null);
    }
  };

  const applyBrowserIndexedFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      const { games, rootLabel } = await indexBrowserFileList(files);
      if (games.length === 0) {
        onNotify('В выбранной папке не найдено поддерживаемых ROM-файлов.', true);
        return;
      }
      setBrowserGames(games);
      setBrowserFolderLabel(rootLabel);
      setBrowserQuery('');
      setBrowserPlatform('all');
      setBrowserPage(1);
      setLibraryMode('folders');
      onNotify(`Папка «${rootLabel}» открыта: найдено ${games.length} игр`);
    },
    [onNotify]
  );

  const handleOpenBrowserDirectory = async () => {
    const winWithPicker = window as Window & {
      showDirectoryPicker?: (opts?: { mode?: 'read' }) => Promise<FileSystemDirectoryHandle>;
    };
    if (typeof winWithPicker.showDirectoryPicker === 'function') {
      try {
        const dirHandle = await winWithPicker.showDirectoryPicker({ mode: 'read' });
        const files = await collectFilesFromDirectoryHandle(dirHandle);
        await applyBrowserIndexedFiles(files);
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
      }
    }
    browserDirInputRef.current?.click();
  };

  const handleBrowserDirectoryPicked = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    await applyBrowserIndexedFiles(Array.from(files));
  };

  const handleLaunchBrowserGame = async (item: BrowserIndexedGame) => {
    setLaunchingGameId(item.id);
    setDetailTarget(null);
    try {
      const cachedMatch = resolveCachedRomMatch(roms, {
        id: item.id,
        sourceKey: `browser:${item.relativePath}:${item.file.size}`,
        platform: item.platform,
        title: item.title,
        fileName: item.fileName,
        canonicalKey: item.canonicalKey,
      });
      if (cachedMatch) {
        onSelectRom(cachedMatch);
        return;
      }

      setLaunchState({
        title: item.title,
        platformLabel: item.platformLabel,
        stage: 'downloading',
        fromCache: true,
        statusDetail: `Чтение и распаковка файла ${item.fileName}...`,
      });
      const parsed = await loadRomFromFile(item.file);
      setLaunchState({
        title: parsed.title || item.title,
        platformLabel: parsed.platformLabel,
        stage: 'caching',
        fromCache: true,
        bytesLoadedKb: item.sizeKb,
        statusDetail: 'Сохранение в офлайн-кэш и запуск игры...',
      });
      await onInstallAndPlayLocal(parsed, {
        title: parsed.title || item.title,
        description: parsed.extractedDescription || `Локальный/сетевой файл: ${item.relativePath}`,
        coverImage: parsed.extractedCoverDataUrl || item.coverObjectUrl,
        sourceKey: `browser:${item.relativePath}:${item.file.size}`,
      });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка чтения ROM', true);
    } finally {
      setLaunchState(null);
      setLaunchingGameId(null);
    }
  };

  const handleLaunchUnifiedItem = async (
    item: UnifiedDisplayItem,
    variant?: RomVariantOption
  ) => {
    const sourceType = variant?.sourceType;
    if (sourceType === 'cache') {
      const found = roms.find((r) => r.id === variant?.id) || item.cachedRom;
      if (found) {
        setDetailTarget(null);
        onSelectRom(found);
        return;
      }
    }

    if (sourceType === 'browser') {
      const bg = browserGames.find((g) => g.id === variant?.id) || item.browserGame;
      if (bg) {
        await handleLaunchBrowserGame(bg);
        return;
      }
    }

    if (!variant && item.cachedRom) {
      setDetailTarget(null);
      onSelectRom(item.cachedRom);
      return;
    }

    if (sourceType === 'local' || (!sourceType && item.sourceOrigin === 'local')) {
      const targetId = variant?.id || item.id;
      const syntheticLocal: LocalFolderGameDto = {
        id: targetId,
        folderId: variant?.sourceId || item.sourceId || '',
        filePath: item.filePath || '',
        relativePath: item.relativePath || '',
        subfolder: item.subfolder || '',
        fileName: variant?.fileName || variant?.label || item.fileName,
        title: item.title,
        searchTitle: item.title,
        platform: item.platform,
        platformLabel: item.platformLabel,
        sizeKb: item.sizeKb,
        ext: '',
        coverUrl: item.coverUrl,
        screenshots: item.screenshots,
        description: item.description,
        developer: item.developer,
        year: item.year,
        genre: item.genre,
        players: item.players,
        crc32: variant?.crc32 || item.crc32,
        metaStatus: item.metaStatus || 'basic',
        canonicalKey: item.canonicalKey,
      };
      await handleLaunchLocalFolderGame(syntheticLocal, variant);
      return;
    }

    if (sourceType === 'network' || (!sourceType && item.sourceOrigin === 'network')) {
      const targetId = variant?.id || item.id;
      const targetFileName = variant?.fileName || variant?.label || item.fileName;
      setLaunchingGameId(item.id);
      setDetailTarget(null);
      try {
        if (!navigator.onLine) {
          throw new Error('Нет подключения к сети. Эта игра ещё не была сохранена в офлайн-кэш.');
        }
        setLaunchState({
          title: item.title,
          platformLabel: item.platformLabel,
          stage: 'downloading',
          fromCache: false,
          statusDetail: `Загрузка с сетевого диска: ${targetFileName}...`,
        });

        let parsed: ParsedNesRom;
        let coverImg = item.coverUrl || undefined;
        let desc = item.description;

        const matchingClientNet =
          clientNetGames.find((g) => g.id === targetId) || item.clientNetGame;

        if (matchingClientNet || targetId.startsWith('cnetg-')) {
          const clientTarget: StoredNetworkGame = matchingClientNet || {
            id: targetId,
            shareId: variant?.sourceId || item.sourceId || '',
            fileUrl: variant?.romUrl || item.fileUrl || '',
            relativePath: item.relativePath || '',
            subfolder: item.subfolder || '',
            fileName: targetFileName,
            title: item.title,
            searchTitle: item.title,
            canonicalKey: item.canonicalKey,
            platform: item.platform,
            platformLabel: item.platformLabel,
            sizeKb: item.sizeKb,
            ext: '',
            coverUrl: item.coverUrl,
            screenshots: item.screenshots,
            description: item.description,
            developer: item.developer,
            year: item.year,
            genre: item.genre,
            players: item.players,
            metaStatus: item.metaStatus || 'basic',
            clientSide: true,
          };
          parsed = await downloadAndParseClientNetworkRom(clientTarget);
        } else {
          const res = await fetch(`/api/network-shares/rom?id=${encodeURIComponent(targetId)}`);
          const data = await safeJson<{
            game?: LocalFolderGameDto;
            fileName?: string;
            base64?: string;
            embeddedDescription?: string;
            embeddedCoverDataUrl?: string;
            error?: string;
          }>(res);
          if (!res.ok || !data?.base64) {
            throw new Error(data?.error || 'Не удалось скачать ROM с сетевого диска');
          }
          const bytes = base64ToUint8(data.base64);
          parsed = await loadRomFromBytes(bytes, data.fileName || targetFileName, item.platform);
          coverImg = data.game?.coverUrl || data.embeddedCoverDataUrl || coverImg;
          desc = parsed.extractedDescription || data.embeddedDescription || data.game?.description || desc;
        }

        await onInstallAndPlayLocal(parsed, {
          title: item.title,
          description: desc,
          coverImage: coverImg,
          screenshots: item.screenshots,
          sourceKey: `net:${targetId}`,
          year: item.year,
          developer: item.developer,
          genre: item.genre,
        });
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Ошибка запуска сетевой игры', true);
      } finally {
        setLaunchState(null);
        setLaunchingGameId(null);
      }
      return;
    }

    if (item.browserGame) {
      await handleLaunchBrowserGame(item.browserGame);
    }
  };

  const handleClearCache = async () => {
    setClearingCache(true);
    try {
      if (navigator.onLine && (await isBackendAvailable())) {
        try {
          await fetch('/api/cache/clear', { method: 'POST' });
        } catch {
          // Ignore if static web hosting or offline
        }
      }
      await onClearBrowserCache();
      await refreshCacheStats();
      onNotify('Кэш игр и скриншотов очищен');
    } catch {
      onNotify('Не удалось очистить кэш', true);
    } finally {
      setClearingCache(false);
    }
  };

  const handleSubmitNewCollection = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newCollectionName.trim();
    if (!clean) return;
    onCreateCollection(clean);
    setNewCollectionName('');
    setCreatingCollection(false);
  };

  const favoritesCount = useMemo(
    () => Object.values(userMeta).filter((m) => m.isFavorite).length,
    [userMeta]
  );

  const recentCount = useMemo(
    () => Object.values(userMeta).filter((m) => m.lastPlayedAt > 0).length,
    [userMeta]
  );

  const libraryIndexing = Boolean(routerSnap.loading) || (!routerSnap.loaded && allLoading);
  const showInitialSpinner = allLoading && allGames.length === 0;

  // Saved / Cached library processing (canonical metadata, deduplication, platform counts, sorting, pagination)
  const savedGenreList = useMemo(() => buildSavedGenreList(roms), [roms]);

  const recentSavedRoms = useMemo(() => buildRecentSavedRoms(roms, userMeta), [roms, userMeta]);

  const savedCatalogResult = useMemo(
    () =>
      buildSavedCatalogResult({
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
      }),
    [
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
    ]
  );

  // Browser folder catalog processing (dedup, platform counts, sorting, pagination)
  const browserCatalogResult = useMemo(
    () =>
      buildBrowserCatalogResult({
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
      }),
    [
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
    ]
  );

  const totalFolderGames = useMemo(
    () => folders.reduce((acc, f) => acc + f.totalGames, 0),
    [folders]
  );

  // Build GameDetailModal payload cleanly from active target
  const detailData: GameDetailData | null = useMemo(() => {
    if (!detailTarget) return null;
    const targetMeta = lookupGameMeta(userMeta, detailTarget.item);
    const posterOverride = targetMeta?.customCoverUrl || null;

    if (detailTarget.kind === 'unified') {
      const it = detailTarget.item;
      return {
        id: it.id,
        title: it.title,
        platformLabel: it.platformLabel,
        genre: it.genre,
        year: it.year,
        developer: it.developer,
        players: it.players,
        sizeLabel: it.sizeLabel,
        mapperInfo: it.mapperInfo || it.platformLabel,
        crc32: it.crc32,
        description: it.description,
        coverUrl: posterOverride || it.coverUrl,
        screenshots: it.screenshots,
        filePath: it.filePath,
        subfolder: it.subfolder,
        isCached: it.isCached,
        metaStatus: it.metaStatus,
        variants: (it.variants || []).map((v) => toRomVariantOption(v, roms)),
      };
    }

    if (detailTarget.kind === 'local') {
      const it = detailTarget.item;
      const cachedMatch = resolveCachedRomMatch(roms, {
        id: it.id,
        sourceKey: `local:${it.id}`,
        crc32: it.crc32,
        platform: it.platform,
        title: it.title,
        fileName: it.fileName,
        canonicalKey: it.canonicalKey,
      });
      return {
        id: it.id,
        title: it.title,
        platformLabel: it.platformLabel,
        genre: it.genre,
        year: it.year,
        developer: it.developer,
        players: it.players,
        sizeLabel: `${it.sizeKb} КБ`,
        mapperInfo: it.mapperInfo || it.platformLabel,
        crc32: it.crc32,
        description: it.description,
        coverUrl: posterOverride || it.coverUrl,
        screenshots: it.screenshots,
        filePath: it.filePath,
        subfolder: it.subfolder,
        isCached: Boolean(cachedMatch),
        metaStatus: it.metaStatus,
        variants: (it.variants || []).map((v) => toRomVariantOption(v, roms)),
      };
    }

    if (detailTarget.kind === 'browser') {
      const it = detailTarget.item;
      const cachedMatch = resolveCachedRomMatch(roms, {
        id: it.id,
        sourceKey: `browser:${it.relativePath}:${it.file.size}`,
        platform: it.platform,
        title: it.title,
        fileName: it.fileName,
        canonicalKey: it.canonicalKey,
      });
      const resolvedCover = it.remoteCoverUrl || it.coverObjectUrl || cachedMatch?.coverImage || null;
      const resolvedShots =
        it.screenshots && it.screenshots.length > 0
          ? it.screenshots
          : cachedMatch?.screenshots && cachedMatch.screenshots.length > 0
            ? cachedMatch.screenshots
            : resolvedCover
              ? [resolvedCover]
              : [];
      return {
        id: it.id,
        title: it.title,
        platformLabel: it.platformLabel,
        genre: it.genre || it.platformLabel,
        year: it.year || 'Устройство',
        developer: it.developer || browserFolderLabel || 'Браузерная папка',
        players: it.players || '1–2 игрока',
        sizeLabel: `${it.sizeKb} КБ`,
        mapperInfo: it.platformLabel,
        description: it.description || `Файл из выбранной папки устройства: ${it.relativePath}.`,
        coverUrl: posterOverride || resolvedCover,
        screenshots: resolvedShots,
        filePath: it.relativePath,
        subfolder: it.subfolder,
        isCached: Boolean(cachedMatch),
        metaStatus: it.metaStatus,
        variants: (it.variants || []).map((v) => toRomVariantOption(v, roms)),
      };
    }

    const it = detailTarget.item;
    return {
      id: it.id,
      title: it.title,
      platformLabel: it.platform ? PLATFORMS[it.platform].shortLabel : 'NES / Денди',
      genre: it.genre,
      year: it.year,
      developer: it.developer,
      players: it.players,
      sizeLabel: it.sizeLabel,
      mapperInfo: it.mapperName,
      crc32: it.crc32,
      description: it.description || it.subtitle,
      coverUrl: posterOverride || it.coverImage || null,
      screenshots: it.screenshots || [],
      isCached: true,
      metaStatus: it.metaStatus,
      variants: (it.variants || []).map((v) => toRomVariantOption(v, roms)),
    };
  }, [browserFolderLabel, detailTarget, roms, userMeta]);

  const detailMetaKey = detailTarget ? getItemMetaKey(detailTarget.item) : '';
  const detailMeta = detailTarget ? lookupGameMeta(userMeta, detailTarget.item) : undefined;
  const detailSeedInfo: GameMetaSeedInfo = detailTarget
    ? {
        title: detailTarget.item.title,
        platform: detailTarget.item.platform,
        genre: detailTarget.item.genre,
        coverUrl: detailData?.coverUrl || undefined,
      }
    : {};
  const detailCapturedShots = useMemo(
    () =>
      matchScreenshotsForGame(allScreenshots, {
        gameKey: detailMetaKey,
        romId:
          detailTarget?.kind === 'saved'
            ? detailTarget.item.id
            : detailTarget?.kind === 'unified'
              ? detailTarget.item.cachedRom?.id
              : undefined,
        title: detailTarget?.item.title,
        platform: detailTarget?.item.platform,
      }),
    [allScreenshots, detailMetaKey, detailTarget]
  );

  const detailCachedRom: RomCatalogItem | undefined = useMemo(() => {
    if (!detailTarget) return undefined;
    if (detailTarget.kind === 'saved') return detailTarget.item;
    if (detailTarget.kind === 'unified') return detailTarget.item.cachedRom;
    if (detailTarget.kind === 'local') {
      return resolveCachedRomMatch(roms, {
        id: detailTarget.item.id,
        sourceKey: `local:${detailTarget.item.id}`,
        crc32: detailTarget.item.crc32,
        platform: detailTarget.item.platform,
        title: detailTarget.item.title,
        fileName: detailTarget.item.fileName,
        canonicalKey: detailTarget.item.canonicalKey,
      });
    }
    return resolveCachedRomMatch(roms, {
      id: detailTarget.item.id,
      sourceKey: `browser:${detailTarget.item.relativePath}:${detailTarget.item.file.size}`,
      platform: detailTarget.item.platform,
      title: detailTarget.item.title,
      fileName: detailTarget.item.fileName,
      canonicalKey: detailTarget.item.canonicalKey,
    });
  }, [detailTarget, roms]);

  const detailCanEnrich =
    detailTarget?.kind === 'local' ||
    detailTarget?.kind === 'browser' ||
    (detailTarget?.kind === 'saved' && Boolean(onEnrichSavedRom)) ||
    (detailTarget?.kind === 'unified' &&
      (detailTarget.item.sourceOrigin === 'local' ||
        detailTarget.item.sourceOrigin === 'browser' ||
        (detailTarget.item.sourceOrigin === 'cache' && Boolean(onEnrichSavedRom)) ||
        (detailTarget.item.sourceOrigin === 'network' &&
          !detailTarget.item.id.startsWith('cnetg-'))));

  return (
    <div className="space-y-4">
      <LaunchProgressOverlay state={launchState} />
      <GameDetailModal
        game={detailData}
        enriching={Boolean(detailTarget && enrichingGameId === detailTarget.item.id)}
        launching={Boolean(detailTarget && launchingGameId === detailTarget.item.id)}
        onClose={() => setDetailTarget(null)}
        customPosterUrl={detailMeta?.customCoverUrl || null}
        capturedScreenshots={detailCapturedShots}
        onSetPoster={
          onSetCustomCover && detailTarget
            ? (url) => onSetCustomCover(detailMetaKey, detailSeedInfo, url)
            : undefined
        }
        onDeleteScreenshot={onDeleteScreenshot}
        onLaunch={(selectedVariant) => {
          if (!detailTarget) return;
          if (detailTarget.kind === 'unified') {
            void handleLaunchUnifiedItem(detailTarget.item, selectedVariant);
          } else if (detailTarget.kind === 'local') {
            void handleLaunchLocalFolderGame(detailTarget.item, selectedVariant);
          } else if (detailTarget.kind === 'browser') {
            const pickedBg =
              (selectedVariant?.id &&
                browserGames.find((g) => g.id === selectedVariant.id)) ||
              detailTarget.item;
            void handleLaunchBrowserGame(pickedBg);
          } else {
            const pickedRom =
              (selectedVariant?.id && roms.find((r) => r.id === selectedVariant.id)) ||
              detailTarget.item;
            onSelectRom(pickedRom);
            setDetailTarget(null);
          }
        }}
        onEnrich={
          detailCanEnrich && detailTarget
            ? () => {
                if (detailTarget.kind === 'saved') {
                  void handleEnrichSavedOne(detailTarget.item.id);
                } else if (detailTarget.kind === 'browser') {
                  void handleEnrichBrowserOne(detailTarget.item);
                } else if (detailTarget.kind === 'unified') {
                  if (detailTarget.item.sourceOrigin === 'network') {
                    void handleEnrichNetworkOne(detailTarget.item.id);
                  } else if (detailTarget.item.sourceOrigin === 'cache') {
                    void handleEnrichSavedOne(detailTarget.item.id);
                  } else if (
                    detailTarget.item.sourceOrigin === 'browser' &&
                    detailTarget.item.browserGame
                  ) {
                    void handleEnrichBrowserOne(detailTarget.item.browserGame);
                  } else {
                    void handleEnrichOne(detailTarget.item.id);
                  }
                } else {
                  void handleEnrichOne(detailTarget.item.id);
                }
              }
            : undefined
        }
        onDownloadRom={
          detailCachedRom
            ? (selectedVariant) => {
                const target =
                  (selectedVariant?.sourceType === 'cache' &&
                    selectedVariant.id &&
                    roms.find((r) => r.id === selectedVariant.id)) ||
                  detailCachedRom;
                downloadRomAsNes(target.title, target.romBinary, target.subtitle);
              }
            : undefined
        }
        onDownloadZip={
          detailCachedRom
            ? (selectedVariant) => {
                const target =
                  (selectedVariant?.sourceType === 'cache' &&
                    selectedVariant.id &&
                    roms.find((r) => r.id === selectedVariant.id)) ||
                  detailCachedRom;
                downloadRomAsZip(target.title, target.romBinary, {
                  fileName: target.subtitle,
                  platformLabel: target.platform
                    ? PLATFORMS[target.platform].shortLabel
                    : 'NES / Денди',
                  description: target.description || target.subtitle,
                  mapperName: target.mapperName,
                  year: target.year,
                  developer: target.developer,
                });
              }
            : undefined
        }
      />

      {/* Hidden browser webkitdirectory input fallback */}
      <input
        ref={browserDirInputRef}
        type="file"
        className="hidden"
        {...({ webkitdirectory: '', directory: '', multiple: true } as Record<string, unknown>)}
        onChange={(e) => {
          void handleBrowserDirectoryPicked(e.target.files);
          e.target.value = '';
        }}
      />

      <div className={`${PAGE_STACK_CLASS} min-w-0`}>
        <LibraryHeader
          embedded={embedded}
          libraryMode={libraryMode}
          setLibraryMode={setLibraryMode}
          refreshClientNetwork={refreshClientNetwork}
          allTotal={allTotal}
          libraryIndexing={libraryIndexing}
          listFilter={listFilter}
          setListFilter={setListFilter}
          favoritesCount={favoritesCount}
          recentCount={recentCount}
          collections={collections}
          userMeta={userMeta}
          onDeleteCollection={onDeleteCollection}
          creatingCollection={creatingCollection}
          setCreatingCollection={setCreatingCollection}
          newCollectionName={newCollectionName}
          setNewCollectionName={setNewCollectionName}
          handleSubmitNewCollection={handleSubmitNewCollection}
        />

        {/* MODE 0: UNIFIED CROSS-SOURCE LIBRARY ('all') */}
        {libraryMode === 'all' && (
          <LibraryAllMode
            allQueryInput={allQueryInput}
            setAllQueryInput={setAllQueryInput}
            allQueryDebounced={allQueryDebounced}
            allPlatform={allPlatform}
            setAllPlatform={setAllPlatform}
            allPlatformCounts={allPlatformCounts}
            allRawTotal={allRawTotal}
            allSourceFilter={allSourceFilter}
            setAllSourceFilter={setAllSourceFilter}
            serverNetGamesCount={serverNetGamesCount}
            romsCount={roms.length}
            totalFolderGames={totalFolderGames}
            hasNodeBackend={hasNodeBackend}
            browserGamesCount={browserGames.length}
            allGenre={allGenre}
            setAllGenre={setAllGenre}
            allGenres={allGenres}
            allSort={allSort}
            setAllSort={setAllSort}
            allHideDuplicates={allHideDuplicates}
            setAllHideDuplicates={setAllHideDuplicates}
            allOnlyWithArt={allOnlyWithArt}
            setAllOnlyWithArt={setAllOnlyWithArt}
            allPage={allPage}
            setAllPage={setAllPage}
            allTotalPages={allTotalPages}
            allTotal={allTotal}
            allLoading={allLoading}
            allGames={allGames}
            libraryIndexing={libraryIndexing}
            showInitialSpinner={showInitialSpinner}
            listFilter={listFilter}
            selectedClientShare={selectedClientShare}
            setSelectedClientShare={setSelectedClientShare}
            batchEnriching={batchEnriching}
            autoEnrichProgress={autoEnrichProgress}
            handleEnrichAllVisiblePage={handleEnrichAllVisiblePage}
            launchingGameId={launchingGameId}
            enrichingGameId={enrichingGameId}
            activeRomId={activeRomId}
            userMeta={userMeta}
            collections={collections}
            collectionMenuKey={collectionMenuKey}
            setCollectionMenuKey={setCollectionMenuKey}
            onToggleFavorite={onToggleFavorite}
            onToggleGameCollection={onToggleGameCollection}
            onDeleteRom={onDeleteRom}
            onEnrichSavedRom={onEnrichSavedRom}
            handleLaunchUnifiedItem={handleLaunchUnifiedItem}
            handleEnrichOne={handleEnrichOne}
            handleEnrichNetworkOne={handleEnrichNetworkOne}
            handleEnrichSavedOne={handleEnrichSavedOne}
            handleEnrichBrowserOne={handleEnrichBrowserOne}
            setDetailTarget={setDetailTarget}
            allListTopRef={allListTopRef}
          />
        )}

        {/* MODE 1: LOCAL PC FOLDERS & BROWSER FOLDERS */}
        {(libraryMode === 'folders' || libraryMode === 'sources') && (
          <LibraryFoldersMode
            libraryMode={libraryMode}
            folders={folders}
            scanStatus={scanStatus}
            newFolderPath={newFolderPath}
            setNewFolderPath={setNewFolderPath}
            newFolderPlatform={newFolderPlatform}
            setNewFolderPlatform={setNewFolderPlatform}
            addingFolder={addingFolder}
            pickingFolder={pickingFolder}
            handleAddFolder={handleAddFolder}
            handleBrowseWinFolder={handleBrowseWinFolder}
            handleOpenBrowserDirectory={handleOpenBrowserDirectory}
            handleRescanFolder={handleRescanFolder}
            handleRemoveFolder={handleRemoveFolder}
            selectedFolderId={selectedFolderId}
            setSelectedFolderId={setSelectedFolderId}
            selectedSubfolder={selectedSubfolder}
            setSelectedSubfolder={setSelectedSubfolder}
            page={page}
            setPage={setPage}
            totalPages={totalPages}
            localQueryInput={localQueryInput}
            setLocalQueryInput={setLocalQueryInput}
            localPlatform={localPlatform}
            setLocalPlatform={setLocalPlatform}
            localGenre={localGenre}
            setLocalGenre={setLocalGenre}
            localSort={localSort}
            setLocalSort={setLocalSort}
            localHideDuplicates={localHideDuplicates}
            setLocalHideDuplicates={setLocalHideDuplicates}
            onlyWithArt={onlyWithArt}
            setOnlyWithArt={setOnlyWithArt}
            platformCounts={platformCounts}
            localRawTotal={localRawTotal}
            subfolders={subfolders}
            localGenres={localGenres}
            localGames={localGames}
            localLoading={localLoading}
            localTotal={localTotal}
            localListTopRef={localListTopRef}
            totalFolderGames={totalFolderGames}
            browserGames={browserGames}
            setBrowserGames={setBrowserGames}
            browserFolderLabel={browserFolderLabel}
            browserCatalogResult={browserCatalogResult}
            browserScrapeState={browserScrapeState}
            browserExportAbortRef={browserExportAbortRef}
            browserQuery={browserQuery}
            setBrowserQuery={setBrowserQuery}
            browserPlatform={browserPlatform}
            setBrowserPlatform={setBrowserPlatform}
            setBrowserPage={setBrowserPage}
            browserSort={browserSort}
            setBrowserSort={setBrowserSort}
            browserHideDuplicates={browserHideDuplicates}
            setBrowserHideDuplicates={setBrowserHideDuplicates}
            handleScrapeAllBrowserGames={handleScrapeAllBrowserGames}
            handleDownloadBrowserGamelistXml={handleDownloadBrowserGamelistXml}
            handleDownloadBrowserGamelistZip={handleDownloadBrowserGamelistZip}
            handleEnrichBrowserOne={handleEnrichBrowserOne}
            handleLaunchBrowserGame={handleLaunchBrowserGame}
            handleEnrichOne={handleEnrichOne}
            handleEnrichVisiblePage={handleEnrichVisiblePage}
            handleLaunchLocalFolderGame={handleLaunchLocalFolderGame}
            batchEnriching={batchEnriching}
            launchingGameId={launchingGameId}
            enrichingGameId={enrichingGameId}
            activeRomId={activeRomId}
            roms={roms}
            userMeta={userMeta}
            collections={collections}
            collectionMenuKey={collectionMenuKey}
            setCollectionMenuKey={setCollectionMenuKey}
            onToggleFavorite={onToggleFavorite}
            onToggleGameCollection={onToggleGameCollection}
            setDetailTarget={setDetailTarget}
          />
        )}

        {/* MODE 2: UNIFIED SOURCES MANAGER (Router USB / WebDAV / Browser Folder / Offline Cache) */}
        {(libraryMode === 'network' || libraryMode === 'sources') && (
          <LibrarySourcesMode
            libraryMode={libraryMode}
            roms={roms}
            userMeta={userMeta}
            collections={collections}
            listFilter={listFilter}
            onToggleFavorite={onToggleFavorite}
            onToggleGameCollection={onToggleGameCollection}
            onSelectRom={onSelectRom}
            onInstallAndPlayLocal={onInstallAndPlayLocal}
            onOpenBrowserFolder={() => void handleOpenBrowserDirectory()}
            onOpenShareGames={(shareId, shareLabel) => {
              setSelectedClientShare({ id: shareId, label: shareLabel });
              setAllSourceFilter('network');
              setAllPage(1);
              setLibraryMode('all');
              void refreshClientNetwork();
            }}
            onConnectLocalMount={async (localPath) => {
              try {
                const res = await fetch('/api/local-folders/add', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ path: localPath, defaultPlatform: 'auto' }),
                });
                const data = await safeJson<{
                  folder?: RegisteredFolderDto;
                  status?: ScanProgressDto;
                  error?: string;
                }>(res);
                if (!data) {
                  await handleOpenBrowserDirectory();
                  return;
                }
                if (!res.ok) throw new Error(data.error || 'Не удалось подключить диск');
                if (data.folder) setSelectedFolderId(data.folder.id);
                if (data.status) setScanStatus(data.status);
                await loadFoldersAndStatus();
                setLibraryMode('folders');
                onNotify(
                  `Примонтированный диск «${data.folder?.label || localPath}» подключён, идёт сканирование...`
                );
              } catch (err) {
                onNotify(err instanceof Error ? err.message : 'Ошибка подключения диска', true);
              }
            }}
            onNotify={onNotify}
            onTotalGamesChange={(total) => {
              setServerNetGamesCount(total);
              void refreshClientNetwork();
            }}
            cacheStats={cacheStats}
            clearingCache={clearingCache}
            onShowCacheInAllGames={() => {
              setSelectedClientShare(null);
              setAllSourceFilter('cache');
              setAllPage(1);
              setLibraryMode('all');
            }}
            onClearCache={() => void handleClearCache()}
          />
        )}

        {/* MODE 3: SAVED / CACHED IN BROWSER & DISK */}
        {libraryMode === 'saved' && (
          <LibrarySavedMode
            roms={roms}
            activeRomId={activeRomId}
            userMeta={userMeta}
            collections={collections}
            listFilter={listFilter}
            savedQuery={savedQuery}
            setSavedQuery={setSavedQuery}
            savedPlatform={savedPlatform}
            setSavedPlatform={setSavedPlatform}
            savedPage={savedPage}
            setSavedPage={setSavedPage}
            savedGenre={savedGenre}
            setSavedGenre={setSavedGenre}
            savedSort={savedSort}
            setSavedSort={setSavedSort}
            savedHideDuplicates={savedHideDuplicates}
            setSavedHideDuplicates={setSavedHideDuplicates}
            savedCatalogResult={savedCatalogResult}
            savedGenreList={savedGenreList}
            recentSavedRoms={recentSavedRoms}
            cacheStats={cacheStats}
            clearingCache={clearingCache}
            onClearCache={() => void handleClearCache()}
            batchEnriching={batchEnriching}
            setBatchEnriching={setBatchEnriching}
            onBatchEnrichSavedRoms={onBatchEnrichSavedRoms}
            onEnrichSavedRom={onEnrichSavedRom}
            handleEnrichSavedOne={handleEnrichSavedOne}
            enrichingGameId={enrichingGameId}
            collectionMenuKey={collectionMenuKey}
            setCollectionMenuKey={setCollectionMenuKey}
            onSelectRom={onSelectRom}
            onToggleFavorite={onToggleFavorite}
            onToggleGameCollection={onToggleGameCollection}
            onDeleteRom={onDeleteRom}
            setDetailTarget={setDetailTarget}
            savedListTopRef={savedListTopRef}
          />
        )}
      </div>
    </div>
  );
};
