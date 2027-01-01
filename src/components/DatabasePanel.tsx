import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  FileCode2,
  FolderDown,
  HardDrive,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  analyzeReleaseTags,
  deduplicateCatalogItems,
  getCanonicalGameKey,
  getItemMetaKey,
  lookupGameMeta,
  resolveCachedRomMatch,
  sortCatalogEntries,
  type CatalogSortMode,
  type CatalogVariantRef,
} from '../emulator/catalogIdentity';
import type { RomCatalogItem } from '../emulator/homebrewRoms';
import {
  downloadAndParseClientNetworkRom,
} from '../emulator/networkShareClient';
import {
  ensureRouterLibraryLoaded,
  enrichRouterGamesShared,
  getRouterLibrarySnapshot,
  patchRouterGamesAndBroadcast,
  subscribeRouterLibrary,
} from '../emulator/routerLibraryStore';
import { PLATFORMS, type ConsolePlatformId } from '../emulator/platforms';
import {
  isWeakCatalogDescription,
  resolveCatalogBaseline,
  RETRO_CATALOG_DB,
} from '../emulator/retroCatalogDb';
import {
  enrichGameMetaClient,
  getLibretroBoxartUrl,
} from '../emulator/clientMetaEnricher';
import {
  isBackendAvailable,
  isServerOnlyApiUrl,
  normalizePreferredCoverUrl,
  sanitizeCoverUrlForRuntime,
} from '../emulator/runtimeMode';
import {
  base64ToUint8,
  loadRomFromBytes,
  type ParsedNesRom,
} from '../emulator/romParser';
import type {
  CapturedScreenshot,
  GameUserMeta,
  StoredNetworkGame,
  UserCollection,
} from '../emulator/storage';
import { matchScreenshotsForGame } from '../emulator/customPoster';
import {
  downloadEmuLandRomClient,
  fetchEmuLandDetailClient,
} from '../emulator/emuLandCatalog';
import {
  filterEmuLandIndexEntries,
  getEmuLandIndexClient,
  mapEmuLandIndexEntryToItem,
  type EmuLandIndexProgress,
} from '../emulator/emuLandIndex';
import { normalizeEmuLandSearchQuery } from '../../server/emuLandParser';
import { CatalogToolbar } from './CatalogToolbar';
import {
  GameDetailModal,
  type GameDetailData,
  type RomVariantOption,
} from './GameDetailModal';
import { LaunchProgressOverlay, type LaunchPipelineState } from './LaunchProgressBar';
import { PaginationBar } from './PaginationBar';
import { UnifiedGameCard } from './UnifiedGameCard';
import { PAGE_SUBTITLE_CLASS, PAGE_TITLE_CLASS, SECTION_TITLE_CLASS } from './PageLayout';


import {
  PACK_PLATFORM_OPTIONS,
  PACK_WINDOWS_COMMAND,
  QUICK_QUERIES,
  PAGE_SIZE,
  CATALOG_SECTIONS,
  PARSER_SECTIONS,
  type DatabasePanelProps,
  type DbMode,
  type InternetGameItem,
  type MetaSeedInfo,
  type PackExportStatusUi,
} from './database/databaseTypes';
import {
  stripLeadingArticle,
  matchesCatalogSection,
  isGenericDescription,
  safeJson,
  expandClientQuery,
  detectClientPlatformFromText,
  fetchWithTimeout,
  searchClientArchiveOrg,
  resolveArchiveOrgRomUrlClient,
  buildUnifiedStaticCatalogItems,
  matchEntriesWithRouterDisksAndCache,
  rankNonCuratedEntry,
  finalizeStaticEntries,
  resolveClientMaybeRelativeUrl,
  enrichParsedEntry,
  parseDatTextClient,
} from './database/databaseModel';
import { DatabaseGameCard } from './database/DatabaseGameCard';

export const DatabasePanel: React.FC<DatabasePanelProps> = ({
  cachedRoms,
  userMeta = {},
  collections = [],
  onToggleFavorite,
  onToggleGameCollection,
  onPlayCachedRom,
  onInstallAndPlayRemote,
  onNotify,
  hideTitle = false,
  allScreenshots = [],
  onSetCustomCover,
  onDeleteScreenshot,
  launchRequest,
}) => {
  const [mode, setMode] = useState<DbMode>('search');

  const [query, setQuery] = useState('');
  const [platform, setPlatform] = useState('nes');
  const [rusOnly, setRusOnly] = useState(false);
  const [section, setSection] = useState('top');
  const [sortMode, setSortMode] = useState<CatalogSortMode>('default');
  const [indexProgress, setIndexProgress] = useState<EmuLandIndexProgress | null>(null);
  const [hideDuplicates, setHideDuplicates] = useState(true);
  const [page, setPage] = useState(1);
  const [serverTotalPages, setServerTotalPages] = useState(1);
  const [serverPaged, setServerPaged] = useState(true);
  const [rawTotal, setRawTotal] = useState<number | undefined>(undefined);
  const [results, setResults] = useState<InternetGameItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [offlineFallbackMode, setOfflineFallbackMode] = useState(false);
  const [staticHostMode, setStaticHostMode] = useState(false);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [routerSnap, setRouterSnap] = useState(() => getRouterLibrarySnapshot());
  const [hasLoadedInitial, setHasLoadedInitial] = useState(false);
  const routerUsbCount = routerSnap.games.length;
  const autoEnrichProgress = routerSnap.enrichProgress;

  const [parserUrl, setParserUrl] = useState('');
  const [parserKind, setParserKind] = useState<string | null>(null);
  const [parserEntries, setParserEntries] = useState<InternetGameItem[]>([]);
  const [parserPlatform, setParserPlatform] = useState('all');
  const [parserSection, setParserSection] = useState('all');
  const [parserQuery, setParserQuery] = useState('');
  const [parserPage, setParserPage] = useState(1);
  const [parserLoading, setParserLoading] = useState(false);
  const [parserError, setParserError] = useState<string | null>(null);
  const [parserEnriching, setParserEnriching] = useState(false);
  const [parserEnrichProgress, setParserEnrichProgress] = useState<string | null>(null);
  const [parserUsbMatchedCount, setParserUsbMatchedCount] = useState(0);

  // Full offline pack exporter state (Node backend mode + Windows script fallback on static router)
  const [backendAvailable, setBackendAvailable] = useState<boolean | null>(null);
  const [packOutDir, setPackOutDir] = useState('');
  const [packPlatforms, setPackPlatforms] = useState<ConsolePlatformId[]>(['nes', 'md', 'snes']);
  const [packMode, setPackMode] = useState<'top_best' | 'full'>('top_best');
  const [packMaxPages, setPackMaxPages] = useState(2);
  const [packDownloadRoms, setPackDownloadRoms] = useState(true);
  const [packDownloadImages, setPackDownloadImages] = useState(true);
  const [packPreferRussian, setPackPreferRussian] = useState(true);
  const [packStatus, setPackStatus] = useState<PackExportStatusUi | null>(null);
  const [packBusy, setPackBusy] = useState(false);
  const [packError, setPackError] = useState<string | null>(null);
  const [copiedPackCmd, setCopiedPackCmd] = useState(false);

  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [collectionMenuId, setCollectionMenuId] = useState<string | null>(null);
  const [launchState, setLaunchState] = useState<LaunchPipelineState | null>(null);
  const [detailTarget, setDetailTarget] = useState<{
    item: InternetGameItem;
    extraScreenshots: string[];
    variants: RomVariantOption[];
    enrichedDesc?: string;
    enriching: boolean;
  } | null>(null);

  const datFileInputRef = useRef<HTMLInputElement | null>(null);
  const catalogTopRef = useRef<HTMLDivElement | null>(null);
  const searchSeqRef = useRef(0);
  const handledLaunchNonceRef = useRef(0);
  const pendingLaunchRef = useRef<{
    nonce: number;
    title: string;
    platform: ConsolePlatformId;
    archiveSearchHint?: string;
  } | null>(null);
  const visibleResultsRef = useRef<InternetGameItem[]>([]);
  const lastSearchArgsRef = useRef<{
    q: string;
    plat: string;
    rus: boolean;
    sec: string;
    sort: CatalogSortMode;
    dedupe: boolean;
  }>({
    q: '',
    plat: 'all',
    rus: false,
    sec: 'top',
    sort: 'default',
    dedupe: true,
  });

  useEffect(() => {
    return subscribeRouterLibrary((next) => {
      setRouterSnap(next);
    });
  }, []);

  useEffect(() => {
    if (!collectionMenuId) return;
    const close = () => setCollectionMenuId(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [collectionMenuId]);

  useEffect(() => {
    if (mode !== 'import') return;
    let cancelled = false;
    void (async () => {
      const up = await isBackendAvailable();
      if (cancelled) return;
      setBackendAvailable(up);
      if (up) {
        try {
          const res = await fetch('/api/export/pack/status');
          if (res.ok && !cancelled) {
            setPackStatus((await res.json()) as PackExportStatusUi);
          }
        } catch {
          // Ignore transient status fetch error
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mode]);

  useEffect(() => {
    if (mode !== 'import' || backendAvailable !== true || !packStatus?.running) return;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch('/api/export/pack/status');
        if (!res.ok || cancelled) return;
        const next = (await res.json()) as PackExportStatusUi;
        if (!cancelled) {
          setPackStatus(next);
          if (!next.running) {
            if (next.phase === 'done') {
              onNotify(`Пак готов: ROM — ${next.downloadedRoms}, картинок — ${next.downloadedImages}`);
            } else if (next.phase === 'stopped') {
              onNotify('Выгрузка остановлена. Прогресс сохранён.');
            } else if (next.phase === 'error' && next.errorMessage) {
              onNotify(next.errorMessage, true);
            }
          }
        }
      } catch {
        // Ignore poll blip
      }
    }, 1500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [backendAvailable, mode, onNotify, packStatus?.running]);

  const togglePackPlatform = useCallback((id: ConsolePlatformId) => {
    setPackPlatforms((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]
    );
  }, []);

  const handleStartPackExport = useCallback(async () => {
    if (packPlatforms.length === 0) {
      setPackError('Выберите хотя бы одну консоль.');
      return;
    }
    setPackBusy(true);
    setPackError(null);
    try {
      const res = await fetch('/api/export/pack/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          outputDir: packOutDir.trim() || undefined,
          platforms: packPlatforms,
          mode: packMode,
          maxPagesPerSection: packMode === 'full' ? Math.max(0, packMaxPages) : Math.max(1, packMaxPages),
          downloadRoms: packDownloadRoms,
          downloadImages: packDownloadImages,
          preferRussian: packPreferRussian,
          concurrency: 2,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        started?: boolean;
        status?: PackExportStatusUi;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      if (data.status) setPackStatus(data.status);
      onNotify(
        data.started
          ? 'Выгрузка полного пака запущена. Можно свернуть окно — прогресс сохраняется автоматически.'
          : 'Выгрузка уже выполняется.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не удалось запустить выгрузку пака';
      setPackError(msg);
      onNotify(msg, true);
    } finally {
      setPackBusy(false);
    }
  }, [
    onNotify,
    packDownloadImages,
    packDownloadRoms,
    packMaxPages,
    packMode,
    packOutDir,
    packPlatforms,
    packPreferRussian,
  ]);

  const handleStopPackExport = useCallback(async () => {
    setPackBusy(true);
    try {
      const res = await fetch('/api/export/pack/stop', { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as { status?: PackExportStatusUi };
      if (data.status) setPackStatus(data.status);
      onNotify('Останавливаю выгрузку и сохраняю уже скачанные игры...');
    } catch {
      onNotify('Не удалось отправить команду остановки.', true);
    } finally {
      setPackBusy(false);
    }
  }, [onNotify]);

  const handleCopyPackCommand = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(PACK_WINDOWS_COMMAND);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = PACK_WINDOWS_COMMAND;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiedPackCmd(true);
    onNotify('Команда скопирована.');
    window.setTimeout(() => setCopiedPackCmd(false), 2000);
  }, [onNotify]);

  const findCachedBrowserRom = useCallback(
    (item: InternetGameItem): RomCatalogItem | undefined =>
      resolveCachedRomMatch(cachedRoms, {
        id: item.id,
        cacheKey: item.cacheKey,
        crc32: item.crc32,
        platform: item.platform === 'other' ? undefined : item.platform,
        title: item.title,
        fileName: item.romFileName,
        canonicalKey: item.canonicalKey,
      }),
    [cachedRoms]
  );

  const runUnifiedSearch = useCallback(
    async (
      qText: string,
      platId: string,
      onlyRus: boolean,
      sec = 'top',
      targetPage = 1,
      nextSort: CatalogSortMode = sortMode,
      nextDedupe: boolean = hideDuplicates
    ) => {
      const reqSeq = ++searchSeqRef.current;
      setSearching(true);
      setSearchError(null);
      setOfflineFallbackMode(false);
      setArchiveLoading(false);

      const loadEmuLandCatalog = async (isOnline: boolean, targetPage = 1) => {
        lastSearchArgsRef.current = {
          q: qText,
          plat: platId,
          rus: onlyRus,
          sec,
          sort: nextSort,
          dedupe: nextDedupe,
        };

        if (!isOnline) {
          setResults([]);
          setRawTotal(0);
          setServerPaged(true);
          setServerTotalPages(1);
          setPage(1);
          return;
        }

        setArchiveLoading(true);
        setIndexProgress({ pagesDone: 0, pagesTotal: 0, entries: 0, section: '' });
        try {
          const idx = await getEmuLandIndexClient(platId === 'all' ? 'nes' : platId, {
            onProgress: (p) => {
              if (searchSeqRef.current === reqSeq) setIndexProgress(p);
            },
          });
          if (searchSeqRef.current !== reqSeq) return;
          const qNorm = qText.trim() ? normalizeEmuLandSearchQuery(qText) || qText : '';
          const filteredIdx = filterEmuLandIndexEntries(idx.entries, {
            q: qNorm,
            section: sec,
          });
          const pageSize = 48;
          const total = filteredIdx.length;
          const totalPages = Math.max(1, Math.ceil(total / pageSize));
          const safePage = Math.min(targetPage, totalPages);
          const pageItems = filteredIdx
            .slice((safePage - 1) * pageSize, safePage * pageSize)
            .map(mapEmuLandIndexEntryToItem) as InternetGameItem[];
          const finalList = finalizeStaticEntries(
            pageItems,
            qText,
            sec,
            nextDedupe,
            nextSort,
            userMeta,
            cachedRoms
          );
          setResults(finalList);
          setRawTotal(total);
          setServerPaged(true);
          setServerTotalPages(totalPages);
          setPage(safePage);
        } catch {
          if (searchSeqRef.current === reqSeq) {
            setResults([]);
            setRawTotal(0);
            setServerPaged(true);
            setServerTotalPages(1);
            setPage(1);
          }
        } finally {
          if (searchSeqRef.current === reqSeq) {
            setArchiveLoading(false);
            setIndexProgress(null);
          }
        }
      };

      try {
        if (!navigator.onLine) {
          setStaticHostMode(false);
          setOfflineFallbackMode(true);
          await loadEmuLandCatalog(false, targetPage);
          return;
        }

        const backendUp = await isBackendAvailable();
        if (!backendUp) {
          setStaticHostMode(true);
          setOfflineFallbackMode(false);
          await loadEmuLandCatalog(true, targetPage);
          return;
        }

        const params = new URLSearchParams({
          q: qText.trim(),
          platform: platId,
          rus: onlyRus ? '1' : '0',
          section: sec,
          page: String(targetPage),
          dedupe: nextDedupe ? '1' : '0',
          sort: nextSort,
        });
        type SearchResponse = {
          entries?: InternetGameItem[];
          rawTotal?: number;
          page?: number;
          totalPages?: number;
          serverPaged?: boolean;
          indexing?: boolean;
          indexStatus?: Record<
            string,
            { ready: boolean; building: boolean; count: number; pagesDone: number; pagesTotal: number }
          >;
          error?: string;
        };
        const fetchSearch = async () => {
          const r = await fetchWithTimeout(`/api/internet/search?${params.toString()}`, {}, 9000);
          const d = await safeJson<SearchResponse>(r);
          return { r, d };
        };
        let { r: res, d: data } = await fetchSearch();
        if (searchSeqRef.current !== reqSeq) return;
        if (!data) {
          setStaticHostMode(true);
          setOfflineFallbackMode(false);
          await loadEmuLandCatalog(true, targetPage);
          return;
        }
        if (data.indexing) {
          setIndexProgress({ pagesDone: 0, pagesTotal: 0, entries: 0, section: '' });
          for (let attempt = 0; attempt < 240; attempt++) {
            if (searchSeqRef.current !== reqSeq) return;
            const statuses = Object.values(data?.indexStatus || {});
            const pagesDone = statuses.reduce((acc, st) => acc + (st.pagesDone || 0), 0);
            const pagesTotal = statuses.reduce((acc, st) => acc + (st.pagesTotal || 0), 0);
            const entriesCount = statuses.reduce((acc, st) => acc + (st.count || 0), 0);
            setIndexProgress({ pagesDone, pagesTotal, entries: entriesCount, section: '' });
            if (statuses.length > 0 && statuses.every((st) => st.ready)) break;
            await new Promise((resolve) => setTimeout(resolve, 1500));
            if (searchSeqRef.current !== reqSeq) return;
            const stRes = await fetch(
              `/api/internet/emuland-index/status?platform=${encodeURIComponent(platId)}`
            ).catch(() => null);
            const stData = stRes
              ? await safeJson<{ status?: Record<string, { ready: boolean; building: boolean; count: number; pagesDone: number; pagesTotal: number }> }>(stRes)
              : null;
            if (stData?.status) {
              data = { ...(data || {}), indexStatus: stData.status };
            }
          }
          setIndexProgress(null);
          if (searchSeqRef.current !== reqSeq) return;
          const retry = await fetchSearch();
          res = retry.r;
          data = retry.d;
          if (searchSeqRef.current !== reqSeq) return;
          if (!data) throw new Error('Не удалось загрузить каталог Emu-Land');
        }
        if (!res.ok) throw new Error(data.error || 'Не удалось выполнить поиск игр');
        setStaticHostMode(false);
        setOfflineFallbackMode(false);
        setResults(data.entries || []);
        setRawTotal(data.rawTotal);
        setServerPaged(Boolean(data.serverPaged));
        setServerTotalPages(Math.max(1, data.totalPages || 1));
        setPage(data.serverPaged ? Math.max(1, data.page || targetPage) : 1);
      } catch (err) {
        if (searchSeqRef.current !== reqSeq) return;
        await loadEmuLandCatalog(navigator.onLine, targetPage);
        if (!navigator.onLine) {
          setOfflineFallbackMode(true);
          setStaticHostMode(false);
        } else {
          setSearchError(
            err instanceof Error ? err.message : 'Ошибка поиска по каталогу игр'
          );
        }
      } finally {
        if (searchSeqRef.current === reqSeq) {
          setSearching(false);
          setHasLoadedInitial(true);
        }
      }
    },
    [cachedRoms, hideDuplicates, sortMode, userMeta]
  );

  useEffect(() => {
    if (!hasLoadedInitial && !searching) {
      void runUnifiedSearch('', 'nes', false, 'top', 1);
    }
  }, [hasLoadedInitial, runUnifiedSearch, searching]);

  const sortedResults = useMemo(() => {
    if (sortMode === 'default') return results;
    return sortCatalogEntries(results, sortMode, {
      getLastPlayed: (item) => lookupGameMeta(userMeta, item)?.lastPlayedAt || 0,
      getIsCached: (item) => Boolean(item.isCached || findCachedBrowserRom(item)),
      hasQuery: Boolean(query.trim()),
    });
  }, [findCachedBrowserRom, query, results, sortMode, userMeta]);

  const handleOpenDetails = async (item: InternetGameItem) => {
    const applyItemPatch = (patch: Partial<InternetGameItem>) => {
      const apply = (arr: InternetGameItem[]) =>
        arr.map((entry) => (entry.id === item.id ? { ...entry, ...patch } : entry));
      setResults(apply);
      setParserEntries(apply);
    };
    const initialVariants: RomVariantOption[] = (item.variants || []).map((v) => ({
      ...v,
      fid: v.id,
    }));
    const needsEmuLandDetail = Boolean(item.emulandPath) && !staticHostMode;
    const needsEnrich = needsEmuLandDetail || isGenericDescription(item.description) || !item.coverUrl;

    setDetailTarget({
      item,
      extraScreenshots: item.screenshots || [],
      variants: initialVariants,
      enriching: needsEnrich && navigator.onLine,
    });

    if (!needsEnrich) return;

    const backendUp = await isBackendAvailable();
    if (!backendUp || !navigator.onLine) {
      const plat = item.platform !== 'other' ? item.platform : 'nes';
      if (item.emulandPath && navigator.onLine) {
        try {
          const detail = await fetchEmuLandDetailClient(item.emulandPath, rusOnly);
          setDetailTarget((prev) => {
            if (!prev || prev.item.id !== item.id) return prev;
            const elVariants: RomVariantOption[] = (detail.variants || []).map((v) => ({
              ...v,
              sourceType: 'emuland',
              emulandPath: item.emulandPath,
            }));
            return {
              ...prev,
              enriching: false,
              enrichedDesc: detail.description || prev.item.description,
              extraScreenshots:
                detail.screenshots && detail.screenshots.length > 0
                  ? detail.screenshots
                  : prev.extraScreenshots,
              variants: [...elVariants, ...initialVariants],
              item: {
                ...prev.item,
                coverUrl: detail.coverUrl || prev.item.coverUrl,
                developer: detail.developer || prev.item.developer,
                year: detail.year || prev.item.year,
                genre: detail.genre || prev.item.genre,
                players: detail.players || prev.item.players,
              },
            };
          });
          applyItemPatch({
            ...(detail.coverUrl ? { coverUrl: detail.coverUrl } : {}),
            ...(detail.description ? { description: detail.description } : {}),
            ...(detail.developer ? { developer: detail.developer } : {}),
            ...(detail.year ? { year: detail.year } : {}),
            ...(detail.genre ? { genre: detail.genre } : {}),
            ...(detail.players ? { players: detail.players } : {}),
            ...(detail.screenshots && detail.screenshots.length > 0
              ? { screenshots: detail.screenshots }
              : {}),
          });
          return;
        } catch {
          // Fall through to generic enrichment below
        }
      }
      const baseline = resolveCatalogBaseline({
        platform: plat,
        fileName: item.romFileName || undefined,
        title: item.title,
      });
      const fallbackLibCover = normalizePreferredCoverUrl(
        getLibretroBoxartUrl(plat, baseline.libretroName)
      );
      setDetailTarget((prev) => {
        if (!prev || prev.item.id !== item.id) return prev;
        return {
          ...prev,
          enriching: navigator.onLine,
          enrichedDesc: isGenericDescription(prev.item.description)
            ? baseline.description
            : prev.item.description,
          item: {
            ...prev.item,
            coverUrl: prev.item.coverUrl || fallbackLibCover,
            developer: prev.item.developer || baseline.developer,
            year: prev.item.year || baseline.year,
            genre: prev.item.genre || baseline.genre,
            players: prev.item.players || baseline.players,
          },
        };
      });
      if (navigator.onLine) {
        try {
          const enriched = await enrichGameMetaClient({
            platform: plat,
            fileName: item.romFileName || `${item.title}.nes`,
            title: item.title,
          });
          const nextCover = enriched.coverUrl || fallbackLibCover || item.coverUrl;
          const nextDesc =
            enriched.description && isGenericDescription(item.description)
              ? enriched.description
              : undefined;
          setDetailTarget((prev) => {
            if (!prev || prev.item.id !== item.id) return prev;
            const mergedShots = Array.from(
              new Set(
                [...(prev.extraScreenshots || []), ...(enriched.screenshots || [])].filter(Boolean)
              )
            );
            return {
              ...prev,
              enriching: false,
              enrichedDesc: nextDesc || prev.enrichedDesc,
              extraScreenshots: mergedShots,
              item: {
                ...prev.item,
                coverUrl: nextCover || prev.item.coverUrl,
                developer: enriched.developer || prev.item.developer,
                year: enriched.year || prev.item.year,
                genre: enriched.genre || prev.item.genre,
                players: enriched.players || prev.item.players,
              },
            };
          });
          const applyPatch = (arr: InternetGameItem[]) =>
            arr.map((entry) =>
              entry.id === item.id
                ? {
                    ...entry,
                    coverUrl: nextCover || entry.coverUrl,
                    description: nextDesc || entry.description,
                    developer: enriched.developer || entry.developer,
                    year: enriched.year || entry.year,
                    genre: enriched.genre || entry.genre,
                    players: enriched.players || entry.players,
                  }
                : entry
            );
          setResults(applyPatch);
          setParserEntries(applyPatch);
          if (item.clientNetworkGame) {
            const finalDesc = nextDesc || item.description;
            void patchRouterGamesAndBroadcast([
              {
                id: item.clientNetworkGame.id,
                coverUrl: nextCover || item.clientNetworkGame.coverUrl,
                description: finalDesc,
                developer: enriched.developer || item.clientNetworkGame.developer,
                year: enriched.year || item.clientNetworkGame.year,
                genre: enriched.genre || item.clientNetworkGame.genre,
                players: enriched.players || item.clientNetworkGame.players,
                metaStatus:
                  nextCover && !isWeakCatalogDescription(finalDesc) ? 'enriched' : 'basic',
              },
            ]);
          }
        } catch {
          setDetailTarget((prev) =>
            prev && prev.item.id === item.id ? { ...prev, enriching: false } : prev
          );
        }
      }
      return;
    }

    try {
      if (item.emulandPath) {
        const params = new URLSearchParams({
          path: item.emulandPath,
          rus: rusOnly ? '1' : '0',
        });
        const res = await fetch(`/api/internet/emuland-detail?${params.toString()}`);
        const detail = res.ok
          ? await safeJson<{
              description?: string;
              developer?: string;
              year?: string;
              genre?: string;
              players?: string;
              coverUrl?: string | null;
              screenshots?: string[];
              variants?: RomVariantOption[];
            }>(res)
          : null;
        if (!detail) throw new Error('emuland detail failed');
        setDetailTarget((prev) => {
          if (!prev || prev.item.id !== item.id) return prev;
          const elVariants: RomVariantOption[] = (detail.variants || []).map((v) => ({
            ...v,
            sourceType: 'emuland',
            emulandPath: item.emulandPath,
          }));
          const otherVariants = initialVariants.filter((v) => v.sourceType !== 'emuland');
          return {
            ...prev,
            enriching: false,
            enrichedDesc: detail.description || prev.item.description,
            extraScreenshots: detail.screenshots || prev.extraScreenshots,
            variants: [...elVariants, ...otherVariants],
            item: {
              ...prev.item,
              coverUrl: detail.coverUrl || prev.item.coverUrl,
              developer: detail.developer || prev.item.developer,
              year: detail.year || prev.item.year,
              genre: detail.genre || prev.item.genre,
              players: detail.players || prev.item.players,
            },
          };
        });
        applyItemPatch({
          ...(detail.coverUrl ? { coverUrl: detail.coverUrl } : {}),
          ...(detail.description ? { description: detail.description } : {}),
          ...(detail.developer ? { developer: detail.developer } : {}),
          ...(detail.year ? { year: detail.year } : {}),
          ...(detail.genre ? { genre: detail.genre } : {}),
          ...(detail.players ? { players: detail.players } : {}),
          ...(detail.screenshots && detail.screenshots.length > 0
            ? { screenshots: detail.screenshots }
            : {}),
        });
        return;
      }

      const params = new URLSearchParams({
        title: item.archiveSearchHint || item.title,
        platform: item.platform !== 'other' ? item.platform : 'nes',
        fileName: item.romFileName || `${item.title}.nes`,
      });
      const res = await fetch(`/api/internet/enrich-meta?${params.toString()}`);
      const data = res.ok
        ? await safeJson<{
            description?: string;
            developer?: string;
            year?: string;
            genre?: string;
            players?: string;
            coverUrl?: string | null;
            screenshots?: string[];
          }>(res)
        : null;
      if (!data) throw new Error('enrich failed');
      setDetailTarget((prev) => {
        if (!prev || prev.item.id !== item.id) return prev;
        return {
          ...prev,
          enriching: false,
          enrichedDesc: data.description || prev.item.description,
          extraScreenshots: data.screenshots || prev.extraScreenshots,
          item: {
            ...prev.item,
            coverUrl: prev.item.coverUrl || data.coverUrl || null,
            developer: data.developer || prev.item.developer,
            year: data.year || prev.item.year,
            genre: data.genre || prev.item.genre,
            players: data.players || prev.item.players,
          },
        };
      });
      applyItemPatch({
        ...(!item.coverUrl && data.coverUrl ? { coverUrl: data.coverUrl } : {}),
        ...(data.description ? { description: data.description } : {}),
        ...(data.developer ? { developer: data.developer } : {}),
        ...(data.year ? { year: data.year } : {}),
        ...(data.genre ? { genre: data.genre } : {}),
        ...(data.players ? { players: data.players } : {}),
        ...(data.screenshots && data.screenshots.length > 0
          ? { screenshots: data.screenshots }
          : {}),
      });
    } catch {
      setDetailTarget((prev) => (prev ? { ...prev, enriching: false } : prev));
    }
  };

  const handleLaunchGame = async (
    item: InternetGameItem,
    selectedVariant?: RomVariantOption
  ) => {
    setBusyItemId(item.id);
    setDetailTarget(null);

    try {
      setLaunchState({
        title: item.title,
        platformLabel: item.platformLabel,
        stage: 'checking_cache',
        fromCache: false,
        statusDetail: 'Проверка кэша браузера и локального диска...',
      });

      const isExplicitDifferentVariant = Boolean(
        selectedVariant && (selectedVariant.mflUrl || selectedVariant.sourceType !== 'emuland')
      );

      if (!isExplicitDifferentVariant) {
        const browserCached = findCachedBrowserRom(item);
        if (browserCached) {
          setLaunchState({
            title: item.title,
            platformLabel: item.platformLabel,
            stage: 'caching',
            fromCache: true,
            statusDetail: 'Игра найдена в кэше — мгновенный запуск...',
          });
          await new Promise((r) => setTimeout(r, 120));
          onPlayCachedRom(browserCached);
          onNotify(`Запущено из кэша: «${browserCached.title}»`);
          return;
        }
      }

      if (!isExplicitDifferentVariant && item.clientNetworkGame) {
        setLaunchState({
          title: item.title,
          platformLabel: item.platformLabel,
          stage: 'downloading',
          fromCache: false,
          statusDetail: `Загрузка с сетевого диска роутера: ${item.clientNetworkGame.fileName}...`,
        });
        const parsed = await downloadAndParseClientNetworkRom(item.clientNetworkGame);
        const sizeKb = Math.max(1, Math.round(parsed.romBinary.length / 1024));
        setLaunchState({
          title: item.title,
          platformLabel: parsed.platformLabel,
          stage: 'caching',
          fromCache: false,
          bytesLoadedKb: sizeKb,
          statusDetail: 'Сохранение в кэш и запуск приставки...',
        });
        await onInstallAndPlayRemote(parsed, {
          title: item.title,
          description: parsed.extractedDescription || item.description,
          coverImage: item.coverUrl || parsed.extractedCoverDataUrl,
          screenshots: item.screenshots,
          sourceKey: item.cacheKey,
          year: item.year,
          developer: item.developer,
        });
        return;
      }

      setLaunchState({
        title: item.title,
        platformLabel: item.platformLabel,
        stage: 'downloading',
        fromCache: Boolean(item.isCached && !selectedVariant),
        statusDetail:
          item.isCached && !selectedVariant
            ? 'Чтение образа из локального дискового кэша...'
            : selectedVariant
              ? `Скачивание версии «${selectedVariant.label}»...`
              : 'Скачивание и распаковка картриджа...',
      });

      let parsed: ParsedNesRom | null = null;
      let fromCache = false;
      let cacheKeyOut: string | undefined;
      let enrichedMeta:
        | {
            description?: string;
            coverUrl?: string | null;
            screenshots?: string[];
            developer?: string;
            year?: string;
          }
        | undefined;

      const backendUp = await isBackendAvailable();
      if (backendUp) {
        let endpointUrl = '';
        if (selectedVariant?.mflUrl) {
          const params = new URLSearchParams({
            url: selectedVariant.mflUrl,
            title: item.title,
          });
          if (selectedVariant.emulandPath || item.emulandPath) {
            params.set('emulandPath', selectedVariant.emulandPath || item.emulandPath || '');
          }
          endpointUrl = `/api/proxy/rom?${params.toString()}`;
        } else if (
          selectedVariant?.romUrl ||
          selectedVariant?.emulandPath ||
          selectedVariant?.archiveIdentifier
        ) {
          const params = new URLSearchParams({ title: item.title });
          if (selectedVariant.romUrl) params.set('url', selectedVariant.romUrl);
          if (selectedVariant.emulandPath) params.set('emulandPath', selectedVariant.emulandPath);
          if (selectedVariant.archiveIdentifier) params.set('archiveId', selectedVariant.archiveIdentifier);
          if (rusOnly) params.set('rus', '1');
          endpointUrl = `/api/proxy/rom?${params.toString()}`;
        } else if (item.emulandPath || item.romUrl || item.archiveIdentifier) {
          const params = new URLSearchParams();
          if (item.romUrl) params.set('url', item.romUrl);
          if (item.emulandPath) params.set('emulandPath', item.emulandPath);
          if (item.archiveIdentifier) params.set('archiveId', item.archiveIdentifier);
          if (rusOnly) params.set('rus', '1');
          params.set('title', item.title);
          endpointUrl = `/api/proxy/rom?${params.toString()}`;
        } else {
          const params = new URLSearchParams({
            title: item.archiveSearchHint || item.title,
            platform: item.platform !== 'other' ? item.platform : 'all',
          });
          endpointUrl = `/api/internet/quick-launch?${params.toString()}`;
        }

        const res = await fetch(endpointUrl);
        const data = await safeJson<{
          fileName?: string;
          base64?: string;
          fromCache?: boolean;
          cacheKey?: string;
          enrichedMeta?: {
            description?: string;
            coverUrl?: string | null;
            screenshots?: string[];
            developer?: string;
            year?: string;
          };
          error?: string;
        }>(res);
        if (data) {
          if (!res.ok || !data.base64) {
            throw new Error(data.error || 'Не удалось загрузить и запустить игру');
          }
          const bytes = base64ToUint8(data.base64);
          const hintPlat = item.platform !== 'other' ? item.platform : undefined;
          parsed = await loadRomFromBytes(
            bytes,
            data.fileName || item.romFileName || `${item.title}.nes`,
            hintPlat
          );
          fromCache = Boolean(data.fromCache);
          cacheKeyOut = data.cacheKey;
          enrichedMeta = data.enrichedMeta;
        }
      }

      if (!parsed) {
        // Static router/site mode: 1) USB disk match, 2) Emu-Land download through nginx proxy, 3) direct URL
        let arcId = selectedVariant?.archiveIdentifier || item.archiveIdentifier;
        let directUrl = selectedVariant?.romUrl || item.romUrl;
        let directFileName = item.romFileName || `${item.title}.nes`;

        if (!directUrl && !arcId) {
          const netGames = getRouterLibrarySnapshot().games;
          const targetPlat = item.platform !== 'other' ? item.platform : 'nes';
          const targetFileLow = (item.romFileName || '').toLowerCase();
          const targetKey = item.canonicalKey || getCanonicalGameKey(targetPlat, item.title);
          const usbHit = netGames.find(
            (g) =>
              (targetFileLow && g.fileName.toLowerCase() === targetFileLow) ||
              (targetKey &&
                (g.canonicalKey === targetKey ||
                  getCanonicalGameKey(g.platform, g.title) === targetKey))
          );
          if (usbHit) {
            setLaunchState({
              title: item.title,
              platformLabel: usbHit.platformLabel || item.platformLabel,
              stage: 'downloading',
              fromCache: false,
              statusDetail: `Найдена на USB-диске роутера: ${usbHit.fileName}...`,
            });
            parsed = await downloadAndParseClientNetworkRom(usbHit);
          }
        }

        const emuLandPath = selectedVariant?.emulandPath || item.emulandPath;
        if (!parsed && !directUrl && !arcId && emuLandPath) {
          setLaunchState({
            title: item.title,
            platformLabel: item.platformLabel,
            stage: 'downloading',
            fromCache: false,
            statusDetail: 'Загрузка игры с Emu-Land.net...',
          });
          let mflUrl = selectedVariant?.mflUrl || '';
          let fileName = item.romFileName || `${item.title}.zip`;
          if (!mflUrl) {
            const detail = await fetchEmuLandDetailClient(emuLandPath, rusOnly);
            mflUrl = detail.defaultVariant?.mflUrl || '';
            if (detail.defaultVariant?.label) fileName = detail.defaultVariant.label;
          }
          if (!mflUrl) {
            throw new Error('На Emu-Land.net не найдено файлов для этой игры.');
          }
          const downloaded = await downloadEmuLandRomClient(mflUrl, fileName);
          const hintPlat = item.platform !== 'other' ? item.platform : undefined;
          parsed = await loadRomFromBytes(downloaded.bytes, downloaded.fileName, hintPlat);
        }

        if (!parsed && !directUrl && arcId) {
          setLaunchState({
            title: item.title,
            platformLabel: item.platformLabel,
            stage: 'downloading',
            fromCache: false,
            statusDetail: 'Получение файла игры из Archive.org...',
          });
          const resolved = await resolveArchiveOrgRomUrlClient(arcId);
          directUrl = resolved.romUrl;
          directFileName = resolved.fileName;
        }

        if (!parsed && !directUrl) {
          throw new Error(
            'Не удалось скачать игру: проверьте интернет или откройте файл ROM вручную в «Каталог → Мои игры».'
          );
        }

        if (!parsed && directUrl) {
          try {
            const dlRes = await fetchWithTimeout(directUrl, {}, 25000);
            if (!dlRes.ok) {
              throw new Error(`Источник вернул HTTP ${dlRes.status}`);
            }
            const bytes = new Uint8Array(await dlRes.arrayBuffer());
            const hintPlat = item.platform !== 'other' ? item.platform : undefined;
            parsed = await loadRomFromBytes(bytes, directFileName, hintPlat);
          } catch (dlErr) {
            const detailMsg = dlErr instanceof Error ? dlErr.message : '';
            if (/HTTP \d+/.test(detailMsg)) throw dlErr;
            throw new Error(
              'Браузер заблокировал прямое скачивание (CORS). Подключите папку с играми с USB-диска роутера или откройте ROM вручную в «Каталог → Мои игры».'
            );
          }
        }
      }

      if (!parsed) {
        throw new Error('Не удалось загрузить образ игры.');
      }

      const sizeKb = Math.max(1, Math.round(parsed.romBinary.length / 1024));
      let finalDesc = enrichedMeta?.description || item.description;
      let finalCover = enrichedMeta?.coverUrl || item.coverUrl || undefined;
      let finalShots: string[] =
        enrichedMeta?.screenshots && enrichedMeta.screenshots.length > 0
          ? enrichedMeta.screenshots
          : item.screenshots && item.screenshots.length > 0
            ? item.screenshots
            : finalCover
              ? [finalCover]
              : [];
      let finalYear = enrichedMeta?.year || item.year;
      let finalDev = enrichedMeta?.developer || item.developer;

      if (!staticHostMode && (isGenericDescription(finalDesc) || !finalCover)) {
        setLaunchState({
          title: item.title,
          platformLabel: parsed.platformLabel,
          stage: 'enriching',
          fromCache,
          bytesLoadedKb: sizeKb,
          statusDetail: 'Загрузка описания и скриншотов...',
        });
        try {
          const enrichParams = new URLSearchParams({
            title: item.archiveSearchHint || parsed.title || item.title,
            platform: parsed.platform,
            fileName: parsed.fileName,
          });
          const eRes = await fetchWithTimeout(
            `/api/internet/enrich-meta?${enrichParams.toString()}`,
            {},
            5500
          );
          const eData = eRes.ok
            ? await safeJson<{
                description?: string;
                developer?: string;
                year?: string;
                coverUrl?: string | null;
                screenshots?: string[];
              }>(eRes)
            : null;
          if (eData) {
            if (eData.description) finalDesc = eData.description;
            if (!finalCover && eData.coverUrl) finalCover = eData.coverUrl;
            if (eData.screenshots && eData.screenshots.length > 0) {
              finalShots = [...new Set([...(finalCover ? [finalCover] : []), ...eData.screenshots])];
            }
            if (eData.year) finalYear = eData.year;
            if (eData.developer) finalDev = eData.developer;
          }
        } catch {
          // Proceed cleanly
        }
      }

      setLaunchState({
        title: item.title,
        platformLabel: parsed.platformLabel,
        stage: 'caching',
        fromCache,
        bytesLoadedKb: sizeKb,
        statusDetail: 'Сохранение в «Мои игры» и запуск приставки...',
      });

      await onInstallAndPlayRemote(parsed, {
        title: item.title,
        description: finalDesc,
        coverImage: finalCover || parsed.extractedCoverDataUrl,
        screenshots: finalShots,
        sourceKey: cacheKeyOut || item.cacheKey,
        year: finalYear,
        developer: finalDev,
      });

      setResults((prev) =>
        prev.map((entry) =>
          entry.id === item.id
            ? { ...entry, isCached: true, coverUrl: finalCover || entry.coverUrl, description: finalDesc }
            : entry
        )
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка запуска игры';
      onNotify(msg, true);
    } finally {
      setLaunchState(null);
      setBusyItemId(null);
    }
  };

  useEffect(() => {
    if (!launchRequest) return;
    if (handledLaunchNonceRef.current === launchRequest.nonce) return;
    handledLaunchNonceRef.current = launchRequest.nonce;
    pendingLaunchRef.current = launchRequest;
    setQuery(launchRequest.title);
    setPlatform(launchRequest.platform);
    setSection('top');
    setPage(1);
    void runUnifiedSearch(launchRequest.title, launchRequest.platform, false, 'top', 1);
  }, [launchRequest, runUnifiedSearch]);

  useEffect(() => {
    const pending = pendingLaunchRef.current;
    if (!pending || searching || !hasLoadedInitial) return;
    pendingLaunchRef.current = null;
    const wantedKey = getCanonicalGameKey(pending.platform, pending.title);
    const match = results.find((it) => {
      const plat = it.platform !== 'other' ? it.platform : pending.platform;
      if (plat !== pending.platform) return false;
      if (it.canonicalKey && it.canonicalKey === wantedKey) return true;
      return getCanonicalGameKey(plat, it.title) === wantedKey;
    });
    if (match) {
      void handleLaunchGame(match);
      return;
    }
    void handleLaunchGame({
      id: `home-${wantedKey}`,
      source: 'dat',
      sourceLabel: 'Каталог',
      platform: pending.platform,
      platformLabel: PLATFORMS[pending.platform]?.shortLabel || 'Ретро',
      title: pending.title,
      description: '',
      developer: '',
      year: '',
      genre: '',
      players: '1',
      coverUrl: null,
      romUrl: null,
      romFileName: null,
      archiveSearchHint: pending.archiveSearchHint || pending.title,
      canonicalKey: wantedKey,
    });
  }, [hasLoadedInitial, results, searching]);

  const enrichParserBatch = useCallback(
    async (itemsToEnrich: InternetGameItem[]) => {
      if (itemsToEnrich.length === 0 || !navigator.onLine) return;
      setParserEnriching(true);
      let done = 0;
      let updated = 0;
      const patchMap = new Map<string, Partial<InternetGameItem>>();
      const queue = [...itemsToEnrich];
      const concurrency = 4;

      const worker = async () => {
        while (queue.length > 0) {
          const it = queue.shift();
          if (!it) return;
          try {
            const plat = it.platform !== 'other' ? it.platform : 'nes';
            const meta = await enrichGameMetaClient({
              platform: plat,
              fileName: it.romFileName || `${it.title}.nes`,
              title: it.title,
            });
            const patch: Partial<InternetGameItem> = {};
            if (meta.coverUrl) patch.coverUrl = meta.coverUrl;
            if (meta.screenshots && meta.screenshots.length > 0) {
              patch.screenshots = meta.screenshots;
            }
            if (meta.description && isGenericDescription(it.description)) {
              patch.description = meta.description;
            }
            if (meta.developer && (!it.developer || it.developer === 'Неизвестно')) {
              patch.developer = meta.developer;
            }
            if (meta.year && (!it.year || it.year === '—')) patch.year = meta.year;
            if (meta.genre && (!it.genre || it.genre === 'Ретро')) patch.genre = meta.genre;
            if (meta.players) patch.players = meta.players;
            if (Object.keys(patch).length > 0) {
              patchMap.set(it.id, patch);
              updated += 1;
            }
          } catch {
            // Skip single failure
          } finally {
            done += 1;
            setParserEnrichProgress(`${done} / ${itemsToEnrich.length}`);
          }
        }
      };

      await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));

      if (patchMap.size > 0) {
        setParserEntries((prev) =>
          prev.map((entry) => {
            const p = patchMap.get(entry.id);
            return p ? { ...entry, ...p } : entry;
          })
        );
      }
      setParserEnriching(false);
      setParserEnrichProgress(null);
      if (updated > 0) {
        onNotify(`Обновлены обложки и описания: ${updated} игр`);
      } else {
        onNotify('Новых обложек для этой страницы не найдено');
      }
    },
    [onNotify]
  );

  const finalizeParsedEntries = useCallback(
    async (rawEntries: InternetGameItem[], label: string) => {
      const snap = getRouterLibrarySnapshot().loaded
        ? getRouterLibrarySnapshot()
        : await ensureRouterLibraryLoaded();
      const netGames = snap.games;
      const { entries: linked, usbMatched } = matchEntriesWithRouterDisksAndCache(
        rawEntries,
        netGames,
        cachedRoms
      );
      setParserKind(label);
      setParserEntries(linked);
      setParserUsbMatchedCount(usbMatched);
      setParserSection('all');
      setParserPage(1);
      onNotify(
        usbMatched > 0
          ? `Загружено игр: ${linked.length} · найдено на USB роутера: ${usbMatched}`
          : `Загружено игр: ${linked.length}`
      );
      // Automatically enrich the first visible cards so covers & descriptions appear immediately
      if (navigator.onLine) {
        const firstNeed = linked
          .slice(0, PAGE_SIZE)
          .filter((it) => !it.coverUrl || isGenericDescription(it.description));
        if (firstNeed.length > 0) {
          void enrichParserBatch(firstNeed);
        }
      }
    },
    [cachedRoms, enrichParserBatch, onNotify]
  );

  const handleRunUrlParser = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const targetUrl = parserUrl.trim();
    if (!targetUrl) {
      setParserError('Вставьте ссылку на страницу или файл списка, либо нажмите «Открыть файл».');
      return;
    }
    setParserLoading(true);
    setParserError(null);
    try {
      const backendUp = await isBackendAvailable();
      if (backendUp) {
        const res = await fetch('/api/parser/url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: targetUrl }),
        });
        const data = await safeJson<{
          kind?: string;
          entries?: InternetGameItem[];
          error?: string;
        }>(res);
        if (data) {
          if (!res.ok) throw new Error(data.error || 'Не удалось разобрать ссылку');
          await finalizeParsedEntries(data.entries || [], data.kind || 'Распознано');
          return;
        }
      }

      // Autonomous browser fetch fallback (works for router /roms/gamelist.xml, CORS-enabled XML/JSON/DAT/HTML)
      try {
        const directRes = await fetchWithTimeout(targetUrl, {}, 9000);
        if (!directRes.ok) {
          throw new Error(`Сервер по ссылке вернул HTTP ${directRes.status}`);
        }
        const text = await directRes.text();
        const parsed = parseDatTextClient(text, targetUrl);
        if (parsed.length === 0) {
          throw new Error('По этой ссылке не найдены записи игр, gamelist.xml или ссылки на ROM.');
        }
        const kindLabel =
          text.trimStart().startsWith('<gameList') || text.includes('<gameList')
            ? 'XML Gamelist'
            : text.trimStart().startsWith('{') || text.trimStart().startsWith('[')
              ? 'JSON-каталог'
              : 'Список по ссылке';
        await finalizeParsedEntries(parsed, kindLabel);
      } catch (directErr) {
        const msg = directErr instanceof Error ? directErr.message : '';
        if (/HTTP \d+|не найдены записи/i.test(msg)) {
          throw directErr;
        }
        throw new Error(
          'Внешний сайт заблокировал прямой запрос из браузера (CORS). Используйте локальный файл gamelist.xml / DAT / JSON или ссылку с вашего роутера (например /roms/...).'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка чтения ссылки';
      setParserError(msg);
      onNotify(msg, true);
    } finally {
      setParserLoading(false);
    }
  };

  const handleUploadDatFile = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    setParserLoading(true);
    setParserError(null);
    try {
      const text = await file.text();
      let entries: InternetGameItem[] | null = null;
      const backendUp = await isBackendAvailable();
      if (backendUp && navigator.onLine) {
        try {
          const res = await fetch('/api/parser/dat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ content: text }),
          });
          const data = await safeJson<{ entries?: InternetGameItem[]; error?: string }>(res);
          if (res.ok && data?.entries) {
            entries = data.entries;
          }
        } catch {
          // Fall back to client-side parser
        }
      }
      if (!entries) {
        entries = parseDatTextClient(text);
      }
      await finalizeParsedEntries(entries, `Файл ${file.name}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка чтения DAT-файла';
      setParserError(msg);
      onNotify(msg, true);
    } finally {
      setParserLoading(false);
    }
  };

  const processedParser = useMemo(() => {
    const q = parserQuery.trim().toLowerCase();
    const filtered = parserEntries.filter((it) => {
      if (parserPlatform !== 'all' && it.platform !== parserPlatform) return false;
      if (!q && !matchesCatalogSection(it.title, parserSection)) return false;
      if (!q) return true;
      return `${it.title} ${it.genre} ${it.description} ${it.romFileName || ''}`
        .toLowerCase()
        .includes(q);
    });
    const deduped = deduplicateCatalogItems(filtered, {
      enabled: hideDuplicates,
      preferRussian: true,
    });
    const sorted = sortCatalogEntries(deduped.items, sortMode, {
      getLastPlayed: (it) => lookupGameMeta(userMeta, it)?.lastPlayedAt || 0,
      getIsCached: (it) => Boolean(it.isCached || findCachedBrowserRom(it)),
      hasQuery: Boolean(q),
    });
    return { items: sorted, rawTotal: filtered.length };
  }, [
    findCachedBrowserRom,
    hideDuplicates,
    parserEntries,
    parserPlatform,
    parserQuery,
    parserSection,
    sortMode,
    userMeta,
  ]);

  const renderRemoteCard = (item: InternetGameItem) => {
    const cachedLocally = Boolean(item.isCached || findCachedBrowserRom(item));
    return (
      <DatabaseGameCard
        key={item.id}
        item={item}
        isBusy={busyItemId === item.id}
        cachedLocally={cachedLocally}
        userMeta={userMeta}
        collections={collections}
        collectionMenuOpen={collectionMenuId === item.id}
        onToggleFavorite={onToggleFavorite}
        onToggleGameCollection={onToggleGameCollection}
        onToggleCollectionMenu={(e) => {
          e.stopPropagation();
          setCollectionMenuId(collectionMenuId === item.id ? null : item.id);
        }}
        onPrimaryAction={() => void handleLaunchGame(item)}
        onOpenDetails={() => void handleOpenDetails(item)}
      />
    );
  };

  const detailMeta = detailTarget ? lookupGameMeta(userMeta, detailTarget.item) : undefined;
  const detailMetaKey = detailTarget ? getItemMetaKey(detailTarget.item) : '';
  const detailSeedInfo: MetaSeedInfo = detailTarget
    ? {
        title: detailTarget.item.title,
        platform: detailTarget.item.platform === 'other' ? 'nes' : detailTarget.item.platform,
        genre: detailTarget.item.genre,
        coverUrl: detailTarget.item.coverUrl || undefined,
      }
    : {};
  const detailCapturedShots = matchScreenshotsForGame(allScreenshots, {
    gameKey: detailMetaKey,
    romId: detailTarget ? findCachedBrowserRom(detailTarget.item)?.id : undefined,
    title: detailTarget?.item.title,
    platform: detailTarget?.item.platform,
  });

  const detailGameData: GameDetailData | null = detailTarget
    ? {
        id: detailTarget.item.id,
        title: detailTarget.item.title,
        platformLabel: detailTarget.item.platformLabel,
        genre: detailTarget.item.genre,
        year: detailTarget.item.year,
        developer: detailTarget.item.developer,
        players: detailTarget.item.players,
        sizeLabel: detailTarget.item.sizeLabel,
        crc32: detailTarget.item.crc32,
        description: detailTarget.enrichedDesc || detailTarget.item.description,
        coverUrl: detailMeta?.customCoverUrl || detailTarget.item.coverUrl,
        screenshots: detailTarget.extraScreenshots,
        isCached: Boolean(
          detailTarget.item.isCached || findCachedBrowserRom(detailTarget.item)
        ),
        variants: detailTarget.variants,
      }
    : null;

  const effectiveTotalPages = serverPaged
    ? serverTotalPages
    : Math.max(1, Math.ceil(sortedResults.length / PAGE_SIZE));
  const effectivePage = Math.min(page, effectiveTotalPages);
  const visibleResults = serverPaged
    ? sortedResults
    : sortedResults.slice((effectivePage - 1) * PAGE_SIZE, effectivePage * PAGE_SIZE);
  visibleResultsRef.current = visibleResults;
  const visiblePageIdsKey = visibleResults.map((it) => it.id).join('|');

  useEffect(() => {
    if (!staticHostMode || !navigator.onLine || searching || mode !== 'search' || !visiblePageIdsKey) {
      return;
    }
    const netTargets = visibleResultsRef.current
      .map((item) => item.clientNetworkGame)
      .filter((g): g is StoredNetworkGame => Boolean(g));
    if (netTargets.length > 0) {
      void enrichRouterGamesShared(netTargets, { concurrency: 5 });
    }
  }, [mode, searching, staticHostMode, visiblePageIdsKey]);

  const parserTotalPages = Math.max(1, Math.ceil(processedParser.items.length / PAGE_SIZE));
  const effectiveParserPage = Math.min(parserPage, parserTotalPages);
  const visibleParserEntries = processedParser.items.slice(
    (effectiveParserPage - 1) * PAGE_SIZE,
    effectiveParserPage * PAGE_SIZE
  );

  const handlePageChange = (nextPage: number) => {
    if (serverPaged) {
      void runUnifiedSearch(query, platform, rusOnly, section, nextPage);
    } else {
      setPage(nextPage);
    }
    catalogTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div ref={catalogTopRef} className="space-y-4">
      <LaunchProgressOverlay state={launchState} />
      <GameDetailModal
        game={detailGameData}
        enriching={detailTarget?.enriching}
        launching={Boolean(busyItemId && detailTarget?.item.id === busyItemId)}
        onClose={() => setDetailTarget(null)}
        customPosterUrl={detailMeta?.customCoverUrl || null}
        capturedScreenshots={detailCapturedShots}
        onSetPoster={
          onSetCustomCover && detailTarget
            ? (url) => onSetCustomCover(detailMetaKey, detailSeedInfo, url)
            : undefined
        }
        onDeleteScreenshot={onDeleteScreenshot}
        onLaunch={(variant) => {
          if (detailTarget) void handleLaunchGame(detailTarget.item, variant);
        }}
      />

      <input
        ref={datFileInputRef}
        type="file"
        accept=".dat,.xml,.json,.txt"
        className="hidden"
        onChange={(e) => {
          void handleUploadDatFile(e.target.files);
          e.target.value = '';
        }}
      />

      <section className="space-y-6 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          {!hideTitle && (
            <div className="min-w-0">
              <h1 className={PAGE_TITLE_CLASS}>
                Каталог игр
              </h1>
              <p className={PAGE_SUBTITLE_CLASS}>
                Каталог Emu-Land.net: обложки, описания, скриншоты и версии игр. Запуск — с USB-диска роутера, из кэша или напрямую с Emu-Land.
              </p>
            </div>
          )}

          <div className="inline-flex items-center p-1 rounded-full ps5-glass shrink-0 self-start sm:self-end">
            <button
              type="button"
              onClick={() => setMode('search')}
              className={`h-9 px-4 rounded-full text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors cursor-pointer ${
                mode === 'search'
                  ? 'bg-white text-[#070A12]'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              <Search className="w-4 h-4 shrink-0" />
              <span>Поиск игр</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('import')}
              className={`h-9 px-4 rounded-full text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors cursor-pointer ${
                mode === 'import'
                  ? 'bg-white text-[#070A12]'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              <FileCode2 className="w-4 h-4 shrink-0" />
              <span>Свой список</span>
            </button>
          </div>
        </div>

        {/* PRIMARY MODE: UNIFIED SEARCH CATALOG */}
        {mode === 'search' && (
          <div className="space-y-4 min-w-0">
            <CatalogToolbar
              searchValue={query}
              onSearchChange={setQuery}
              searchPlaceholder="Поиск игры (например: Mario, Contra, Sonic)..."
              onSearchSubmit={() => void runUnifiedSearch(query, platform, rusOnly, section, 1)}
              searching={searching}
              platform={platform}
              hideAllPlatform
              onPlatformChange={(nextPlat) => {
                setPlatform(nextPlat);
                void runUnifiedSearch(query, nextPlat, rusOnly, section, 1);
              }}
              rawTotalCount={rawTotal}
              totalUnfilteredCount={sortedResults.length}
              sortMode={sortMode}
              onSortChange={(nextSort) => {
                setSortMode(nextSort);
                setPage(1);
              }}
              hideDuplicates={hideDuplicates}
              onHideDuplicatesChange={(nextHide) => {
                setHideDuplicates(nextHide);
                void runUnifiedSearch(query, platform, rusOnly, section, 1, sortMode, nextHide);
              }}
              subRowLeft={
                <>
                  <span className="text-white/45">Часто ищут:</span>
                  {QUICK_QUERIES.map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => {
                        setQuery(sample);
                        void runUnifiedSearch(sample, platform, rusOnly, section, 1);
                      }}
                      className="px-2.5 py-1.5 rounded-full font-medium text-white hover:bg-white/[0.12] cursor-pointer"
                    >
                      {sample}
                    </button>
                  ))}
                </>
              }
            />

            {/* A–Z, 0–9, А–Я & Top / Best Catalog Index */}
            {!query.trim() && !rusOnly && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap pb-1 max-w-full">
                {CATALOG_SECTIONS.map((sec) => (
                  <button
                    key={sec.id}
                    type="button"
                    disabled={searching}
                    onClick={() => {
                      setSection(sec.id);
                      void runUnifiedSearch('', platform, rusOnly, sec.id, 1);
                    }}
                    className={`min-w-9 h-8 px-3 rounded-full text-[11px] font-mono font-semibold border inline-flex items-center justify-center leading-none whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-45 ${
                      section === sec.id
                        ? 'bg-white border-white text-[#070A12] font-bold shadow-[0_4px_14px_rgba(255,255,255,0.16)]'
                        : 'bg-white/[0.06] backdrop-blur-xl border-white/[0.10] text-white/65 hover:text-white hover:bg-white/[0.13]'
                    }`}
                  >
                    {sec.label}
                  </button>
                ))}
              </div>
            )}

            {indexProgress ? (
              <div className="rounded-3xl ps5-glass py-14 flex flex-col items-center justify-center gap-3 text-sm text-white/75 px-6 text-center">
                <Loader2 className="w-7 h-7 animate-spin text-white" />
                <span>Загрузка каталога Emu-Land.net…</span>
                <span className="font-mono text-xs text-white/55 tabular-nums">
                  {indexProgress.pagesTotal > 0
                    ? `Страниц: ${indexProgress.pagesDone} / ${indexProgress.pagesTotal} · игр найдено: ${indexProgress.entries.toLocaleString('ru-RU')}`
                    : 'Определяю разделы каталога…'}
                </span>
              </div>
            ) : searching ? (
              <div className="rounded-3xl ps5-glass py-14 flex flex-col items-center justify-center gap-3 text-sm text-white/65">
                <Loader2 className="w-7 h-7 animate-spin text-white" />
                <span>Загрузка каталога...</span>
              </div>
            ) : searchError ? (
              <div className="rounded-3xl bg-[#2A141A]/85 backdrop-blur-xl border border-[#F43F5E]/40 p-5 text-xs sm:text-sm text-[#FECDD3] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <span className="min-w-0 break-words">{searchError}</span>
                <button
                  type="button"
                  onClick={() => void runUnifiedSearch(query, platform, rusOnly, section, effectivePage)}
                  className="ps5-btn-primary h-10 px-5 text-xs shrink-0 self-start sm:self-auto"
                >
                  Повторить
                </button>
              </div>
            ) : sortedResults.length === 0 ? (
              <div className="rounded-3xl ps5-glass py-12 text-center text-sm text-white/65 px-6 leading-relaxed">
                {staticHostMode
                  ? 'В кэше и на сетевых дисках пока нет игр по этому фильтру. Подключите диски в «Каталог → Мои игры → Источники» или введите запрос для поиска в каталоге Эму-России.'
                  : offlineFallbackMode
                    ? 'Локальный офлайн-кэш по этому фильтру пока пуст. Откройте файл ROM или папку в «Каталог → Мои игры → Источники».'
                    : 'Игры не найдены. Попробуйте латинское название или другой раздел каталога.'}
              </div>
            ) : (
              <div className="space-y-4">
                <PaginationBar
                  compact
                  currentPage={effectivePage}
                  totalPages={effectiveTotalPages}
                  disabled={searching}
                  summaryText={`Игр: ${sortedResults.length}`}
                  onPageChange={handlePageChange}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 items-stretch">
                  {visibleResults.map(renderRemoteCard)}
                </div>

                <PaginationBar
                  currentPage={effectivePage}
                  totalPages={effectiveTotalPages}
                  disabled={searching}
                  onPageChange={handlePageChange}
                />
              </div>
            )}
          </div>
        )}

        {/* SECONDARY MODE: OFFLINE PACK EXPORTER + CUSTOM LIST IMPORTER */}
        {mode === 'import' && (
          <div className="space-y-6 min-w-0">
            <div className="rounded-3xl ps5-glass p-5 sm:p-6 space-y-5">
              <div className="space-y-1">
                <h2 className={SECTION_TITLE_CLASS}>
                  Загрузка своего списка игр
                </h2>
                <p className="text-xs sm:text-sm text-white/65 leading-relaxed max-w-2xl">
                  Этот раздел нужен, если у вас уже есть ссылка на сайт со сборником игр или готовый файл списка (<span className="font-mono text-white/85">retrobox-catalog.json</span>, <span className="font-mono text-white/85">gamelist.xml</span>, DAT, TXT).
                </p>
              </div>

              <form onSubmit={(e) => void handleRunUrlParser(e)} className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="url"
                  value={parserUrl}
                  onChange={(e) => setParserUrl(e.target.value)}
                  placeholder="Вставьте ссылку на страницу с играми или файл списка"
                  className="gb-input-lg flex-1 min-w-0 w-full"
                />
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                  <button
                    type="submit"
                    disabled={parserLoading}
                    className="ps5-btn-primary h-11 px-6 flex-1 sm:flex-initial text-xs sm:text-sm"
                  >
                    {parserLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileCode2 className="w-4 h-4" />}
                    <span>Загрузить по ссылке</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => datFileInputRef.current?.click()}
                    className="ps5-btn-glass h-11 px-5 flex-1 sm:flex-initial text-xs sm:text-sm"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Открыть файл</span>
                  </button>
                </div>
              </form>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div className="rounded-2xl bg-white/[0.04] p-3.5 space-y-1">
                  <div className="text-xs font-bold text-white">1. Ссылка</div>
                  <div className="text-[11px] text-white/60 leading-snug">
                    Вставьте адрес страницы с играми или каталога — приложение попробует прочитать список автоматически.
                  </div>
                </div>
                <div className="rounded-2xl bg-white/[0.04] p-3.5 space-y-1">
                  <div className="text-xs font-bold text-white">2. Файл списка</div>
                  <div className="text-[11px] text-white/60 leading-snug">
                    Поддерживаются файлы списков XML (gamelist.xml), DAT, JSON и TXT с компьютера или телефона.
                  </div>
                </div>
                <div className="rounded-2xl bg-white/[0.04] p-3.5 space-y-1">
                  <div className="text-xs font-bold text-white">3. Готовый каталог</div>
                  <div className="text-[11px] text-white/60 leading-snug">
                    Найденные игры появятся ниже с фильтрами, поиском и запуском в одно нажатие.
                  </div>
                </div>
              </div>
            </div>

            {parserError && (
              <div className="rounded-2xl bg-[#2A141A]/90 border border-[#F43F5E]/40 p-4 text-xs sm:text-sm text-[#FDA4AF] break-words">
                {parserError}
              </div>
            )}

            {parserEntries.length > 0 && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-white/60 tabular-nums">
                  <span>
                    {parserKind} · Показано {processedParser.items.length} из {parserEntries.length}
                    {parserEntries.filter((e) => Boolean(e.coverUrl)).length > 0
                      ? ` · с обложками: ${parserEntries.filter((e) => Boolean(e.coverUrl)).length}`
                      : ''}
                    {parserUsbMatchedCount > 0
                      ? ` · на USB роутера: ${parserUsbMatchedCount}`
                      : ''}
                  </span>
                  {parserEnriching && parserEnrichProgress && (
                    <span className="text-sky-300 inline-flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Загрузка обложек: {parserEnrichProgress}
                    </span>
                  )}
                </div>

                <CatalogToolbar
                  searchValue={parserQuery}
                  onSearchChange={(val) => {
                    setParserQuery(val);
                    setParserPage(1);
                  }}
                  searchPlaceholder="Поиск по загруженному списку..."
                  platform={parserPlatform}
                  onPlatformChange={(p) => {
                    setParserPlatform(p);
                    setParserPage(1);
                  }}
                  rawTotalCount={processedParser.rawTotal}
                  totalUnfilteredCount={processedParser.items.length}
                  sortMode={sortMode}
                  onSortChange={setSortMode}
                  hideDuplicates={hideDuplicates}
                  onHideDuplicatesChange={setHideDuplicates}
                  extraActions={
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={parserEnriching || visibleParserEntries.length === 0}
                        onClick={() => void enrichParserBatch(visibleParserEntries)}
                        className="gb-ctrl-sm bg-sky-500/20 hover:bg-sky-500/30 border-sky-400/35 text-sky-200 disabled:opacity-45"
                      >
                        {parserEnriching ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        <span>Подобрать обложки</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setParserEntries([]);
                          setParserKind(null);
                          setParserUsbMatchedCount(0);
                          setParserQuery('');
                          setParserSection('all');
                          setParserPage(1);
                        }}
                        className="gb-ctrl-sm bg-white/[0.06] hover:bg-white/[0.14] border-white/[0.10] text-white/80"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Очистить</span>
                      </button>
                    </div>
                  }
                />

                {!parserQuery.trim() && (
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap pb-1 max-w-full">
                    {PARSER_SECTIONS.map((sec) => (
                      <button
                        key={sec.id}
                        type="button"
                        onClick={() => {
                          setParserSection(sec.id);
                          setParserPage(1);
                        }}
                        className={`min-w-8 h-7 px-2.5 rounded-full text-[11px] font-mono font-semibold border inline-flex items-center justify-center leading-none whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          parserSection === sec.id
                            ? 'bg-white border-white text-[#070A12] font-bold'
                            : 'bg-white/[0.06] border-white/[0.10] text-white/65 hover:text-white hover:bg-white/[0.13]'
                        }`}
                      >
                        {sec.label}
                      </button>
                    ))}
                  </div>
                )}

                <PaginationBar
                  compact
                  currentPage={effectiveParserPage}
                  totalPages={parserTotalPages}
                  onPageChange={(next) => {
                    setParserPage(next);
                    catalogTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 items-stretch">
                  {visibleParserEntries.map(renderRemoteCard)}
                </div>
                <PaginationBar
                  currentPage={effectiveParserPage}
                  totalPages={parserTotalPages}
                  onPageChange={(next) => {
                    setParserPage(next);
                    catalogTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                />
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
