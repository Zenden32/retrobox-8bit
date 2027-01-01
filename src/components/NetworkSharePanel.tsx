import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Folder,
  FolderOpen,
  Globe,
  HardDrive,
  Loader2,
  Plus,
  Radar,
  RefreshCw,
  Router,
  Sparkles,
  Trash2,
  Wifi,
} from 'lucide-react';
import { PS5Select } from './PS5Select';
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
  UNIFIED_PLATFORM_SELECT_OPTIONS,
  type CatalogSortMode,
  type CatalogVariantRef,
} from '../emulator/catalogIdentity';
import type { RomCatalogItem } from '../emulator/homebrewRoms';
import {
  browseClientNetworkDirectory,
  connectAndScanClientNetworkShare,
  discoverClientNetworkShares,
  downloadAndParseClientNetworkRom,
  removeClientNetworkShare,
  scanExistingClientNetworkShare,
  testClientNetworkShare,
  type ClientDirectoryListing,
  type DiscoveredClientShare,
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
import type { ConsolePlatformId } from '../emulator/platforms';
import {
  base64ToUint8,
  loadRomFromBytes,
  type ParsedNesRom,
} from '../emulator/romParser';
import type {
  GameUserMeta,
  StoredNetworkGame,
  StoredNetworkShare,
  UserCollection,
} from '../emulator/storage';
import { CatalogToolbar } from './CatalogToolbar';
import {
  GameDetailModal,
  type GameDetailData,
  type RomVariantOption,
} from './GameDetailModal';
import { LaunchProgressOverlay, type LaunchPipelineState } from './LaunchProgressBar';
import { PaginationBar } from './PaginationBar';
import { UnifiedGameCard } from './UnifiedGameCard';

export interface NetworkShareDto {
  id: string;
  baseUrl: string;
  label: string;
  kind: 'webdav' | 'http';
  defaultPlatform: ConsolePlatformId | 'auto';
  hasAuth: boolean;
  addedAt: number;
  lastScanAt: number;
  totalGames: number;
  matchedArtCount: number;
  scanning: boolean;
  error?: string;
  clientSide?: boolean;
}

export interface NetworkGameDto {
  id: string;
  shareId: string;
  fileUrl: string;
  relativePath: string;
  subfolder: string;
  fileName: string;
  title: string;
  searchTitle: string;
  platform: ConsolePlatformId;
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
  clientSide?: boolean;
  canonicalKey?: string;
  variants?: CatalogVariantRef[];
  duplicateCount?: number;
}

interface NetworkScanStatusDto {
  scanning: boolean;
  shareId: string | null;
  shareLabel: string;
  scannedDirs: number;
  foundGames: number;
  matchedArt: number;
  lastError: string | null;
}

interface ShareMetaSeedInfo {
  title?: string;
  platform?: ConsolePlatformId;
  genre?: string;
  coverUrl?: string;
}

interface NetworkSharePanelProps {
  roms: RomCatalogItem[];
  userMeta?: Record<string, GameUserMeta>;
  collections?: UserCollection[];
  listFilter?: string;
  onToggleFavorite?: (gameKey: string, info: ShareMetaSeedInfo) => void;
  onToggleGameCollection?: (gameKey: string, collectionId: string, info: ShareMetaSeedInfo) => void;
  onSelectRom: (rom: RomCatalogItem) => void;
  onInstallAndPlayLocal: (
    parsed: ParsedNesRom,
    meta: {
      title: string;
      description: string;
      coverImage?: string;
      screenshots?: string[];
      sourceKey?: string;
      year?: string;
      developer?: string;
      genre?: string;
    }
  ) => Promise<void>;
  onOpenBrowserFolder: () => void;
  onConnectLocalMount?: (localPath: string) => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
  onTotalGamesChange?: (total: number) => void;
  managerOnly?: boolean;
  onOpenShareGames?: (shareId: string, shareLabel: string) => void;
}


async function safeJson<T>(res: Response): Promise<T | null> {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('application/json')) return null;
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export const NetworkSharePanel: React.FC<NetworkSharePanelProps> = ({
  roms,
  userMeta = {},
  collections = [],
  listFilter = 'all',
  onToggleFavorite,
  onToggleGameCollection,
  onSelectRom,
  onInstallAndPlayLocal,
  onOpenBrowserFolder,
  onConnectLocalMount,
  onNotify,
  onTotalGamesChange,
  managerOnly = false,
  onOpenShareGames,
}) => {
  const [shares, setShares] = useState<NetworkShareDto[]>([]);
  const [scanStatus, setScanStatus] = useState<NetworkScanStatusDto | null>(null);
  const [shareUrl, setShareUrl] = useState('');
  const [shareLabel, setShareLabel] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [defaultPlatform, setDefaultPlatform] = useState('auto');
  const [testing, setTesting] = useState(false);
  const [testOkMsg, setTestOkMsg] = useState<string | null>(null);
  const [lanWarning, setLanWarning] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [discoverySubnet, setDiscoverySubnet] = useState('');
  const [discoveredShares, setDiscoveredShares] = useState<DiscoveredClientShare[]>([]);
  const [discoveryNote, setDiscoveryNote] = useState<string | null>(null);
  const [discoveryChecked, setDiscoveryChecked] = useState(false);
  const [sharesReady, setSharesReady] = useState(false);
  const [showManualForm, setShowManualForm] = useState(false);
  const [showDiscovery, setShowDiscovery] = useState(false);

  const [browserRootUrl, setBrowserRootUrl] = useState<string | null>(null);
  const [browserListing, setBrowserListing] = useState<ClientDirectoryListing | null>(null);
  const [browserLoading, setBrowserLoading] = useState(false);
  const [browserError, setBrowserError] = useState<string | null>(null);

  const [selectedShareId, setSelectedShareId] = useState('all');
  const [platformFilter, setPlatformFilter] = useState('all');
  const [subfolderFilter, setSubfolderFilter] = useState('all');
  const [genreFilter, setGenreFilter] = useState('all');
  const [onlyWithArt, setOnlyWithArt] = useState(false);
  const [sortMode, setSortMode] = useState<CatalogSortMode>('default');
  const [hideDuplicates, setHideDuplicates] = useState(true);
  const [searchInput, setSearchInput] = useState('');
  const [searchDebounced, setSearchDebounced] = useState('');
  const [page, setPage] = useState(1);
  const [loadingGames, setLoadingGames] = useState(false);
  const [games, setGames] = useState<NetworkGameDto[]>([]);
  const [totalGames, setTotalGames] = useState(0);
  const [rawTotalGames, setRawTotalGames] = useState<number | undefined>(undefined);
  const [totalPages, setTotalPages] = useState(1);
  const [subfolders, setSubfolders] = useState<Array<{ name: string; count: number }>>([]);
  const [genres, setGenres] = useState<Array<{ name: string; count: number }>>([]);
  const [platformCounts, setPlatformCounts] = useState<Record<string, number>>({});

  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [enrichingId, setEnrichingId] = useState<string | null>(null);
  const [batchEnriching, setBatchEnriching] = useState(false);
  const [routerSnap, setRouterSnap] = useState(() => getRouterLibrarySnapshot());
  const batchEnrichProgress = routerSnap.enrichProgress;
  const [detailGame, setDetailGame] = useState<NetworkGameDto | null>(null);
  const [launchState, setLaunchState] = useState<LaunchPipelineState | null>(null);
  const [collectionMenuId, setCollectionMenuId] = useState<string | null>(null);

  const prevScanningRef = useRef(false);
  const autoDiscoveredRef = useRef(false);
  const gamesRef = useRef<NetworkGameDto[]>([]);
  gamesRef.current = games;

  useEffect(() => {
    return subscribeRouterLibrary((next) => {
      setRouterSnap(next);
    });
  }, []);
  const sharesRef = useRef<NetworkShareDto[]>([]);
  sharesRef.current = shares;
  const onTotalGamesChangeRef = useRef(onTotalGamesChange);
  onTotalGamesChangeRef.current = onTotalGamesChange;
  const browserListingRef = useRef<ClientDirectoryListing | null>(null);
  browserListingRef.current = browserListing;
  const browserRootUrlRef = useRef<string | null>(null);
  browserRootUrlRef.current = browserRootUrl;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;
  const usernameInputRef = useRef<HTMLInputElement | null>(null);
  const listTopRef = useRef<HTMLDivElement | null>(null);
  const browseTopRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearchDebounced(searchInput.trim());
      setPage(1);
    }, 220);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [listFilter]);

  useEffect(() => {
    if (!collectionMenuId) return;
    const onDocClick = () => setCollectionMenuId(null);
    window.addEventListener('click', onDocClick);
    return () => window.removeEventListener('click', onDocClick);
  }, [collectionMenuId]);

  const loadShares = useCallback(async () => {
    const snap = getRouterLibrarySnapshot().loaded
      ? getRouterLibrarySnapshot()
      : await ensureRouterLibraryLoaded({ allowAutoDiscover: false });
    const clientShares: StoredNetworkShare[] = snap.shares;

    let serverShares: NetworkShareDto[] = [];
    let serverStatus: NetworkScanStatusDto | null = null;
    if (navigator.onLine && (await isBackendAvailable())) {
      try {
        const res = await fetch('/api/network-shares/list');
        if (res.ok) {
          const data = await safeJson<{
            shares?: NetworkShareDto[];
            status?: NetworkScanStatusDto;
          }>(res);
          if (data) {
            serverShares = data.shares || [];
            serverStatus = data.status || null;
          }
        }
      } catch {
        // Offline or static web host
      }
    }

    const byId = new Map<string, NetworkShareDto>();
    for (const s of serverShares) byId.set(s.id, s);
    for (const cs of clientShares) byId.set(cs.id, cs);
    const merged = Array.from(byId.values());
    setShares(merged);
    setSharesReady(true);
    if (serverStatus) {
      setScanStatus(serverStatus);
    }
    const sum = merged.reduce((acc, s) => acc + (s.totalGames || 0), 0);
    onTotalGamesChangeRef.current?.(sum);
  }, []);

  const sharesSignature = shares
    .map((s) => `${s.id}:${s.totalGames}:${s.lastScanAt}:${s.scanning ? 1 : 0}`)
    .join('|');
  const loadGamesDepsKey = `${sharesSignature}::${roms.length}`;

  const loadGames = useCallback(async () => {
    const filterPayload = buildMetaFilterPayload(userMeta, listFilter);
    const hasActiveListFilter = listFilter !== 'all';
    if (
      hasActiveListFilter &&
      filterPayload.ids.length === 0 &&
      filterPayload.canonicalKeys.length === 0
    ) {
      setGames([]);
      setTotalGames(0);
      setRawTotalGames(0);
      setTotalPages(1);
      setPlatformCounts({});
      return;
    }

    setLoadingGames(true);
    try {
      const snap = getRouterLibrarySnapshot().loaded
        ? getRouterLibrarySnapshot()
        : await ensureRouterLibraryLoaded({ allowAutoDiscover: false });
      const clientGames: StoredNetworkGame[] = snap.games;

      const effectiveSort: CatalogSortMode =
        listFilter === 'recent' && sortMode === 'default' ? 'recent' : sortMode;

      let serverItems: NetworkGameDto[] = [];
      let serverTotal = 0;
      let serverRawTotal: number | undefined;
      let serverTotalPages = 1;
      let serverSubfolders: Array<{ name: string; count: number }> = [];
      let serverGenres: Array<{ name: string; count: number }> = [];
      let serverPlatformCounts: Record<string, number> = {};
      let serverResponded = false;

      const isMixingClientAndServer =
        selectedShareId === 'all' && clientGames.length > 0;

      const backendUp = navigator.onLine && !selectedShareId.startsWith('cnet-')
        ? await isBackendAvailable()
        : false;
      if (backendUp) {
        try {
          const res = await fetch('/api/network-shares/games', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              shareId: selectedShareId,
              platform: platformFilter,
              subfolder: subfolderFilter,
              genre: genreFilter,
              onlyWithArt,
              q: searchDebounced,
              sort: effectiveSort,
              dedupe: hideDuplicates,
              ...(hasActiveListFilter
                ? {
                    ids: filterPayload.ids,
                    canonicalKeys: filterPayload.canonicalKeys,
                  }
                : {}),
              recentMap: filterPayload.recentMap,
              page: isMixingClientAndServer ? 1 : page,
              pageSize: isMixingClientAndServer ? 120 : 36,
            }),
          });
          if (res.ok) {
            const data = await safeJson<{
              total: number;
              rawTotal?: number;
              totalPages: number;
              items: NetworkGameDto[];
              subfolders: Array<{ name: string; count: number }>;
              genres?: Array<{ name: string; count: number }>;
              platformCounts: Record<string, number>;
            }>(res);
            if (data) {
              serverResponded = true;
              serverItems = data.items || [];
              serverTotal = data.total || 0;
              serverRawTotal = data.rawTotal;
              serverTotalPages = data.totalPages || 1;
              serverSubfolders = data.subfolders || [];
              serverGenres = data.genres || [];
              serverPlatformCounts = data.platformCounts || {};
            }
          }
        } catch {
          // Offline or static web host
        }
      }

      const clientOnly =
        !serverResponded ||
        selectedShareId.startsWith('cnet-') ||
        isMixingClientAndServer;

      if (clientOnly) {
        const shareFilteredClient =
          selectedShareId === 'all'
            ? clientGames
            : selectedShareId.startsWith('cnet-')
              ? clientGames.filter((g) => g.shareId === selectedShareId)
              : [];

        const combinedRaw: NetworkGameDto[] = [
          ...serverItems,
          ...shareFilteredClient,
        ];

        const metaLookupSet = new Set([
          ...filterPayload.ids,
          ...filterPayload.canonicalKeys,
          ...filterPayload.canonicalKeys.map((k) => `can:${k}`),
        ]);

        const q = searchDebounced.toLowerCase();
        const sfMap = new Map<string, number>();
        const gMap = new Map<string, number>();
        const prePlatform = combinedRaw.filter((g) => {
          if (g.subfolder) sfMap.set(g.subfolder, (sfMap.get(g.subfolder) || 0) + 1);
          if (g.genre && g.genre !== 'Ретро-картридж') {
            gMap.set(g.genre, (gMap.get(g.genre) || 0) + 1);
          }
          if (hasActiveListFilter && !matchesCandidateMetaKeys(g, metaLookupSet)) {
            return false;
          }
          if (subfolderFilter !== 'all' && g.subfolder !== subfolderFilter) return false;
          if (genreFilter !== 'all' && !g.genre.toLowerCase().includes(genreFilter.toLowerCase())) {
            return false;
          }
          if (onlyWithArt && !g.coverUrl) return false;
          if (
            q &&
            !g.title.toLowerCase().includes(q) &&
            !g.fileName.toLowerCase().includes(q) &&
            !g.subfolder.toLowerCase().includes(q)
          ) {
            return false;
          }
          return true;
        });

        const shareLabelMap = new Map(sharesRef.current.map((s) => [s.id, s.label]));
        const deduped = deduplicateCatalogItems(prePlatform, {
          enabled: hideDuplicates,
          preferRussian: true,
          getScore: (g) =>
            scoreCatalogCandidate({
              title: g.title,
              fileName: g.fileName,
              genre: g.genre,
              description: g.description,
              hasCover: Boolean(g.coverUrl),
              hasDirectRom: true,
              isCached: Boolean(resolveCachedRomMatch(roms, g)),
              preferRussian: true,
            }),
          toVariant: (g): CatalogVariantRef => ({
            id: g.id,
            label: g.fileName,
            sizeLabel: `${g.sizeKb} КБ`,
            group: `Сеть · ${shareLabelMap.get(g.shareId) || 'Сетевой диск'}`,
            isRussian: analyzeReleaseTags(g.fileName, g.title).isRussian,
            fileName: g.fileName,
            crc32: g.crc32,
            sourceType: 'network',
            sourceId: g.shareId,
            romUrl: g.fileUrl,
          }),
        });

        const nextPlatformCounts: Record<string, number> = {};
        for (const item of deduped.items) {
          nextPlatformCounts[item.platform] = (nextPlatformCounts[item.platform] || 0) + 1;
        }

        const rawPlatTotal =
          platformFilter === 'all'
            ? prePlatform.length
            : prePlatform.filter((g) => g.platform === platformFilter).length;

        let filtered =
          platformFilter === 'all'
            ? deduped.items
            : deduped.items.filter((g) => g.platform === platformFilter);

        filtered = sortCatalogEntries(filtered, effectiveSort, {
          getLastPlayed: (g) => lookupGameMeta(userMeta, g)?.lastPlayedAt || 0,
          getIsCached: (g) => Boolean(resolveCachedRomMatch(roms, g) || g.coverUrl),
          hasQuery: Boolean(q),
        });

        const pageSize = 36;
        const calcPages = Math.max(1, Math.ceil(filtered.length / pageSize));
        const safePage = Math.min(page, calcPages);
        const start = (safePage - 1) * pageSize;

        setGames(filtered.slice(start, start + pageSize));
        setTotalGames(filtered.length);
        setRawTotalGames(rawPlatTotal);
        setTotalPages(calcPages);
        setSubfolders(
          serverSubfolders.length > 0
            ? serverSubfolders
            : Array.from(sfMap.entries())
                .map(([name, count]) => ({ name, count }))
                .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
        );
        setGenres(
          serverGenres.length > 0
            ? serverGenres
            : Array.from(gMap.entries())
                .map(([name, count]) => ({ name, count }))
                .sort((a, b) => b.count - a.count)
        );
        setPlatformCounts(nextPlatformCounts);
        return;
      }

      setGames(serverItems);
      setTotalGames(serverTotal);
      setRawTotalGames(serverRawTotal);
      setTotalPages(serverTotalPages);
      setSubfolders(serverSubfolders);
      setGenres(serverGenres);
      setPlatformCounts(serverPlatformCounts);
    } finally {
      setLoadingGames(false);
    }
  }, [
    genreFilter,
    hideDuplicates,
    listFilter,
    loadGamesDepsKey,
    onlyWithArt,
    page,
    platformFilter,
    roms,
    searchDebounced,
    selectedShareId,
    sortMode,
    subfolderFilter,
    userMeta,
  ]);

  useEffect(() => {
    void loadShares();
  }, [loadShares]);

  useEffect(() => {
    void loadGames();
  }, [loadGames]);

  const visibleGameIdsKey = useMemo(() => games.map((g) => g.id).join('|'), [games]);

  // Automatically load real covers & descriptions via the single shared coordinator
  useEffect(() => {
    if (managerOnly || !navigator.onLine || loadingGames || batchEnriching || !visibleGameIdsKey) return;
    const clientIds = new Set(gamesRef.current.filter((g) => g.id.startsWith('cnetg-')).map((g) => g.id));
    if (clientIds.size === 0) return;
    const targets = getRouterLibrarySnapshot().games.filter((g) => clientIds.has(g.id));
    if (targets.length > 0) {
      void enrichRouterGamesShared(targets, { concurrency: 5 });
    }
  }, [batchEnriching, loadingGames, managerOnly, visibleGameIdsKey]);

  // Keep visible list synced when shared store enriches covers/descriptions
  useEffect(() => {
    if (managerOnly || routerSnap.games.length === 0) return;
    const byId = new Map(routerSnap.games.map((g) => [g.id, g]));
    setGames((prev) => {
      if (prev.length === 0) return prev;
      let changed = false;
      const next = prev.map((g) => {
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
  }, [managerOnly, routerSnap.games]);

  useEffect(() => {
    const active = Boolean(scanStatus?.scanning);
    if (prevScanningRef.current && !active) {
      void loadShares();
      void loadGames();
    }
    prevScanningRef.current = active;
    if (!active) return;
    const t = setInterval(() => {
      void loadShares();
    }, 900);
    return () => clearInterval(t);
  }, [loadGames, loadShares, scanStatus?.scanning]);

  const handleTest = async () => {
    if (!shareUrl.trim()) {
      onNotify(
        'Введите адрес сетевого диска (например, http://192.168.1.1/webdav, http://nas:5005 или HTTPS WebDAV)',
        true
      );
      return;
    }
    setTesting(true);
    setTestOkMsg(null);
    setLanWarning(null);
    try {
      let tryClientFallback = false;
      let serverLanMessage: string | null = null;

      if (navigator.onLine && (await isBackendAvailable())) {
        try {
          const res = await fetch('/api/network-shares/test', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: shareUrl.trim(),
              username: username.trim() || undefined,
              password: password || undefined,
            }),
          });
          const data = await safeJson<{
            ok?: boolean;
            resolvedUrl?: string;
            kind?: string;
            sampleCount?: number;
            error?: string;
            lanUnreachable?: boolean;
          }>(res);

          if (data) {
            if (res.ok) {
              if (data.resolvedUrl) setShareUrl(data.resolvedUrl);
              setTestOkMsg(
                `Подключено через сервер (${data.kind === 'webdav' ? 'WebDAV' : 'HTTP'}), элементов в корне: ${data.sampleCount ?? 0}`
              );
              onNotify('Соединение с сетевым диском успешно проверено');
              return;
            }
            if (data.lanUnreachable) {
              serverLanMessage = data.error || null;
              tryClientFallback = true;
            } else {
              throw new Error(data.error || 'Не удалось подключиться');
            }
          } else {
            tryClientFallback = true;
          }
        } catch (err) {
          if (err instanceof TypeError) {
            tryClientFallback = true;
          } else {
            throw err;
          }
        }
      } else {
        tryClientFallback = true;
      }

      if (tryClientFallback) {
        try {
          const clientRes = await testClientNetworkShare({
            url: shareUrl.trim(),
            username: username.trim() || undefined,
            password: password || undefined,
          });
          setShareUrl(clientRes.resolvedUrl);
          setTestOkMsg(
            `Прямое подключение из браузера (${clientRes.kind === 'webdav' ? 'WebDAV' : 'HTTP'}), элементов в корне: ${clientRes.sampleCount}`
          );
          onNotify('Сетевой диск доступен напрямую из браузера');
        } catch (clientErr) {
          const finalMsg =
            serverLanMessage ||
            (clientErr instanceof Error ? clientErr.message : 'Не удалось подключиться к диску');
          setLanWarning(finalMsg);
          throw new Error(finalMsg);
        }
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка проверки соединения', true);
    } finally {
      setTesting(false);
    }
  };

  const connectShareByParams = async (target: {
    url: string;
    label?: string;
    user?: string;
    pass?: string;
  }) => {
    const trimmedUrl = target.url.trim();
    if (!trimmedUrl) {
      onNotify('Укажите URL или сетевой путь к диску (WebDAV, NAS, роутер или HTTP)', true);
      return;
    }
    const resolvedLabel = (target.label ?? shareLabel).trim() || undefined;
    const resolvedUser = (target.user ?? username).trim() || undefined;
    const resolvedPass = target.pass ?? (password || undefined);

    setAdding(true);
    setLanWarning(null);
    try {
      const backendUp = navigator.onLine ? await isBackendAvailable() : false;
      let useClientEngine = !backendUp;
      let serverLanMessage: string | null = null;

      if (backendUp) {
        try {
          const res = await fetch('/api/network-shares/add', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: trimmedUrl,
              label: resolvedLabel,
              username: resolvedUser,
              password: resolvedPass,
              defaultPlatform,
            }),
          });
          const data = await safeJson<{
            share?: NetworkShareDto;
            status?: NetworkScanStatusDto;
            error?: string;
            lanUnreachable?: boolean;
          }>(res);

          if (data) {
            if (res.ok) {
              setTestOkMsg(null);
              setPassword('');
              if (data.share) setSelectedShareId(data.share.id);
              if (data.status) setScanStatus(data.status);
              await loadShares();
              setDiscoveredShares((prev) =>
                prev.map((d) => (d.url === trimmedUrl ? { ...d, alreadyConnected: true } : d))
              );
              onNotify(`Сетевой диск «${data.share?.label || trimmedUrl}» подключён, идёт сканирование...`);
              return;
            }
            if (data.lanUnreachable) {
              serverLanMessage = data.error || null;
              useClientEngine = true;
            } else {
              throw new Error(data.error || 'Не удалось подключить диск');
            }
          } else {
            useClientEngine = true;
          }
        } catch (err) {
          if (err instanceof TypeError) {
            useClientEngine = true;
          } else {
            throw err;
          }
        }
      }

      if (useClientEngine) {
        try {
          const result = await connectAndScanClientNetworkShare({
            url: trimmedUrl,
            label: resolvedLabel,
            username: resolvedUser,
            password: resolvedPass,
            defaultPlatform: defaultPlatform as ConsolePlatformId | 'auto',
            onProgress: (info) => {
              setScanStatus({
                scanning: true,
                shareId: null,
                shareLabel: resolvedLabel || trimmedUrl,
                scannedDirs: info.scannedDirs,
                foundGames: info.foundGames,
                matchedArt: info.matchedArt,
                lastError: null,
              });
            },
          });
          setScanStatus(null);
          setTestOkMsg(null);
          setPassword('');
          setSelectedShareId(result.share.id);
          await reloadRouterLibraryFromDb();
          await loadShares();
          await loadGames();
          setDiscoveredShares((prev) =>
            prev.map((d) => (d.url === trimmedUrl ? { ...d, alreadyConnected: true } : d))
          );
          onNotify(
            `Сетевой диск «${result.share.label}» проиндексирован (${result.games.length} игр)`
          );
        } catch (clientErr) {
          setScanStatus(null);
          const msg =
            serverLanMessage ||
            (clientErr instanceof Error ? clientErr.message : 'Не удалось подключить диск');
          setLanWarning(msg);
          throw new Error(msg);
        }
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка добавления сетевого диска', true);
    } finally {
      setAdding(false);
    }
  };

  const handleAddShare = async (e: React.FormEvent) => {
    e.preventDefault();
    await connectShareByParams({ url: shareUrl });
  };

  const openDirectoryBrowser = useCallback(
    async (targetUrl: string, rootUrl?: string) => {
      setBrowserLoading(true);
      setBrowserError(null);
      if (rootUrl) {
        setBrowserRootUrl(rootUrl);
      } else if (!browserRootUrlRef.current) {
        setBrowserRootUrl(targetUrl);
      }
      try {
        const listing = await browseClientNetworkDirectory({
          url: targetUrl,
          username: username.trim() || undefined,
          password: password || undefined,
        });
        setBrowserListing(listing);
      } catch (err) {
        setBrowserError(
          err instanceof Error ? err.message : 'Не удалось открыть список папок по этому адресу'
        );
      } finally {
        setBrowserLoading(false);
      }
    },
    [password, username]
  );

  const handleDiscoverShares = useCallback(
    async (silent = false) => {
      setDiscovering(true);
      setDiscoveryNote(null);
      setDiscoveryChecked(false);
      try {
        const merged = new Map<string, DiscoveredClientShare>();
        let hasPrivateLan = false;
        let scannedSubnets: string[] = [];
        let serverResponded = false;
        let autoOpenedBrowser = Boolean(browserListingRef.current);

        const pushDiscoveredItem = (item: DiscoveredClientShare) => {
          const key = item.url.toLowerCase();
          if (merged.has(key)) return;
          merged.set(key, item);
          setDiscoveredShares(Array.from(merged.values()));
          if (!autoOpenedBrowser && item.kind !== 'local-mount' && !item.requiresAuth) {
            autoOpenedBrowser = true;
            void openDirectoryBrowser(item.url, item.url);
          }
        };

        if (navigator.onLine && (await isBackendAvailable())) {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 2500);
          try {
            const res = await fetch('/api/network-shares/discover', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ subnet: discoverySubnet.trim() || undefined }),
              signal: ctrl.signal,
            });
            if (res.ok) {
              const data = await safeJson<{
                items?: DiscoveredClientShare[];
                scannedSubnets?: string[];
                hasPrivateLan?: boolean;
              }>(res);
              if (data) {
                serverResponded = true;
                hasPrivateLan = Boolean(data.hasPrivateLan);
                scannedSubnets = data.scannedSubnets || [];
                for (const item of data.items || []) {
                  pushDiscoveredItem(item);
                }
              }
            }
          } catch {
            // Fallback to direct client discovery
          } finally {
            clearTimeout(timer);
          }
        }

        const needClientFallback = !serverResponded || !hasPrivateLan || merged.size === 0;
        let mixedContentBlocked = false;
        if (needClientFallback) {
          const clientRes = await discoverClientNetworkShares({
            subnet: discoverySubnet.trim() || undefined,
            connectedUrls: sharesRef.current.map((s) => s.baseUrl),
            onItem: pushDiscoveredItem,
          });
          mixedContentBlocked = clientRes.mixedContentBlocked;
          for (const item of clientRes.items) {
            pushDiscoveredItem(item);
          }
        }

        const list = Array.from(merged.values());
        setDiscoveredShares(list);
        setDiscoveryChecked(true);

        if (list.length > 0) {
          if (!silent) {
            onNotifyRef.current(`Найдено сетевых ресурсов: ${list.length}`);
          }
        } else if (mixedContentBlocked) {
          setDiscoveryNote(
            'На этой HTTPS-странице папка /roms/ пуста или недоступна, а браузер блокирует HTTP-сканирование локальной сети 192.168.x.x. Проверьте USB-диски в настройках роутера, откройте по HTTP (http://192.168.1.1:8089) или выберите папку кнопкой «Папка SMB / USB на ПК».'
          );
        } else if (hasPrivateLan) {
          const rangeHint =
            scannedSubnets.length > 0 ? scannedSubnets.map((s) => `${s}.*`).join(', ') : 'домашней сети';
          setDiscoveryNote(
            `В ${rangeHint} открытые сетевые каталоги не найдены. Если папка на роутере/NAS требует адрес или пароль — откройте «Ввести адрес вручную».`
          );
        } else {
          setDiscoveryNote(
            'Сетевые серверы не обнаружены автоматически. Можно указать адрес сервера вручную или открыть примонтированную папку Windows/Android.'
          );
        }
      } catch {
        if (!silent) {
          onNotifyRef.current('Не удалось выполнить поиск сетевых ресурсов', true);
        }
      } finally {
        setDiscovering(false);
      }
    },
    [discoverySubnet, openDirectoryBrowser]
  );


  const handleRescan = async (share: NetworkShareDto) => {
    try {
      if (share.clientSide || share.id.startsWith('cnet-') || !navigator.onLine) {
        const creds =
          username.trim() || password ? { username: username.trim(), password } : undefined;
        setScanStatus({
          scanning: true,
          shareId: share.id,
          shareLabel: share.label,
          scannedDirs: 0,
          foundGames: 0,
          matchedArt: 0,
          lastError: null,
        });
        const list = await scanExistingClientNetworkShare(
          { ...share, clientSide: true },
          creds,
          (info) => {
            setScanStatus({
              scanning: true,
              shareId: share.id,
              shareLabel: share.label,
              scannedDirs: info.scannedDirs,
              foundGames: info.foundGames,
              matchedArt: info.matchedArt,
              lastError: null,
            });
          }
        );
        setScanStatus(null);
        await reloadRouterLibraryFromDb();
        await loadShares();
        await loadGames();
        onNotify(`Диск «${share.label}» обновлён: ${list.length} игр`);
        return;
      }

      const res = await fetch('/api/network-shares/rescan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shareId: share.id,
          username: username.trim() || undefined,
          password: password || undefined,
        }),
      });
      if (!res.ok) throw new Error('Не удалось запустить обновление');
      const data = await safeJson<{ status?: NetworkScanStatusDto }>(res);
      if (data?.status) setScanStatus(data.status);
      await loadShares();
    } catch (err) {
      setScanStatus(null);
      onNotify(err instanceof Error ? err.message : 'Ошибка сканирования', true);
    }
  };

  const handleRemove = async (share: NetworkShareDto) => {
    try {
      if (share.clientSide || share.id.startsWith('cnet-')) {
        await removeClientNetworkShare(share.id);
      } else {
        await fetch(`/api/network-shares/${encodeURIComponent(share.id)}`, { method: 'DELETE' });
      }
      if (selectedShareId === share.id) setSelectedShareId('all');
      await reloadRouterLibraryFromDb();
      await loadShares();
      await loadGames();
      onNotify('Сетевой диск отключён');
    } catch {
      onNotify('Не удалось отключить диск', true);
    }
  };

  const handleEnrich = async (gameId: string) => {
    if (!navigator.onLine) {
      onNotify('Подбор обложек и описаний доступен при подключении к интернету.', true);
      return;
    }
    setEnrichingId(gameId);
    try {
      const target = games.find((g) => g.id === gameId);
      const useClient = gameId.startsWith('cnetg-') || !(await isBackendAvailable());

      if (useClient) {
        if (!target) throw new Error('Игра не найдена');
        const enriched = await enrichGameMetaClient({
          platform: target.platform,
          fileName: target.fileName,
          title: target.title,
          sizeLabel: `${target.sizeKb} КБ`,
          onlineArt: true,
        });
        const nextCover =
          enriched.coverUrl || sanitizeCoverUrlForRuntime(target.coverUrl) || null;
        const nextShots =
          enriched.screenshots.length > 0
            ? enriched.screenshots
            : nextCover
              ? [nextCover]
              : [];
        const nextDesc =
          enriched.description && !isWeakCatalogDescription(enriched.description)
            ? enriched.description
            : target.description;
        const nextStatus: 'basic' | 'enriched' =
          nextCover && !isWeakCatalogDescription(nextDesc) ? 'enriched' : 'basic';
        const patch = {
          coverUrl: nextCover,
          screenshots: nextShots,
          description: nextDesc,
          developer: enriched.developer || target.developer,
          year: enriched.year || target.year,
          genre: enriched.genre || target.genre,
          players: enriched.players || target.players,
          metaStatus: nextStatus,
        };
        setGames((prev) => prev.map((g) => (g.id === gameId ? { ...g, ...patch } : g)));
        setDetailGame((prev) => (prev && prev.id === gameId ? { ...prev, ...patch } : prev));
        await patchRouterGamesAndBroadcast([{ id: gameId, ...patch }]);
        onNotify(
          nextCover
            ? `Постер и описание обновлены: «${target.title}»`
            : `Описание обновлено для «${target.title}», постер не найден`
        );
        return;
      }

      const res = await fetch('/api/network-shares/enrich', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gameId }),
      });
      const data = await safeJson<{ game?: NetworkGameDto; error?: string }>(res);
      if (!res.ok || !data?.game) throw new Error(data?.error || 'Ошибка обновления описания');
      setGames((prev) =>
        prev.map((g) => (g.id === gameId ? { ...g, ...data.game! } : g))
      );
      setDetailGame((prev) => (prev && prev.id === gameId ? { ...prev, ...data.game! } : prev));
      onNotify(`Загружены описание и скриншоты для «${data.game.title}»`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка обновления метаданных', true);
    } finally {
      setEnrichingId(null);
    }
  };

  const handleEnrichVisiblePage = async () => {
    if (games.length === 0) return;
    if (!navigator.onLine) {
      onNotify('Подбор обложек и описаний доступен при подключении к сети.', true);
      return;
    }
    setBatchEnriching(true);
    try {
      const backendUp = await isBackendAvailable();
      const needsEnrich = (g: NetworkGameDto) =>
        !sanitizeCoverUrlForRuntime(g.coverUrl, backendUp) ||
        isWeakCatalogDescription(g.description) ||
        g.metaStatus !== 'enriched';

      const clientTargets = games
        .filter((g) => (g.id.startsWith('cnetg-') || g.clientSide || !backendUp) && needsEnrich(g))
        .slice(0, 36);
      const serverIds = backendUp
        ? games
            .filter((g) => !g.id.startsWith('cnetg-') && !g.clientSide && needsEnrich(g))
            .slice(0, 36)
            .map((g) => g.id)
        : [];

      const effectiveClientTargets =
        clientTargets.length === 0 && serverIds.length === 0
          ? games.filter((g) => g.id.startsWith('cnetg-') || g.clientSide || !backendUp).slice(0, 24)
          : clientTargets;

      let updatedCount = 0;

      if (serverIds.length > 0) {
        const res = await fetch('/api/network-shares/enrich-batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ gameIds: serverIds }),
        });
        const data = await safeJson<{ updatedCount?: number; items?: NetworkGameDto[] }>(res);
        if (data?.items && data.items.length > 0) {
          const byId = new Map(data.items.map((g) => [g.id, g]));
          setGames((prev) => prev.map((g) => (byId.has(g.id) ? { ...g, ...byId.get(g.id)! } : g)));
          updatedCount += data.updatedCount || 0;
        }
      }

      if (effectiveClientTargets.length > 0) {
        const clientIds = new Set(effectiveClientTargets.map((g) => g.id));
        const storeTargets = getRouterLibrarySnapshot().games.filter((g) => clientIds.has(g.id));
        if (storeTargets.length > 0) {
          updatedCount += await enrichRouterGamesShared(storeTargets, { force: true, concurrency: 4 });
        }
      }

      onNotify(`Обновлено обложек и описаний: ${updatedCount}`);
    } catch {
      onNotify('Не удалось обновить метаданные сетевой страницы', true);
    } finally {
      setBatchEnriching(false);
    }
  };

  const handleLaunchNetworkGame = async (
    baseItem: NetworkGameDto,
    variant?: RomVariantOption
  ) => {
    const target: NetworkGameDto = variant
      ? {
          ...baseItem,
          id: variant.id || baseItem.id,
          shareId: variant.sourceId || baseItem.shareId,
          fileName: variant.fileName || variant.label || baseItem.fileName,
          fileUrl: variant.romUrl || baseItem.fileUrl,
        }
      : baseItem;

    setLaunchingId(baseItem.id);
    setDetailGame(null);
    try {
      if (!variant) {
        const cachedMatch = resolveCachedRomMatch(roms, {
          id: target.id,
          sourceKey: `net:${target.id}`,
          crc32: target.crc32,
          platform: target.platform,
          title: target.title,
          fileName: target.fileName,
          canonicalKey: target.canonicalKey,
        });
        if (cachedMatch) {
          setLaunchState({
            title: target.title,
            platformLabel: target.platformLabel,
            stage: 'caching',
            fromCache: true,
            statusDetail: 'Найдено в офлайн-кэше — запуск игры...',
          });
          await new Promise((r) => setTimeout(r, 80));
          onSelectRom(cachedMatch);
          return;
        }
      }

      if (!navigator.onLine) {
        throw new Error('Нет подключения к сети. Эта игра ещё не была сохранена в офлайн-кэш.');
      }

      setLaunchState({
        title: target.title,
        platformLabel: target.platformLabel,
        stage: 'downloading',
        fromCache: false,
        statusDetail: `Загрузка и распаковка с сетевого диска: ${target.fileName}...`,
      });

      let parsed: ParsedNesRom;
      let working = target;
      let extraDesc: string | undefined;
      let extraCover: string | undefined;

      if (target.clientSide || target.shareId.startsWith('cnet-') || target.id.startsWith('cnetg-')) {
        parsed = await downloadAndParseClientNetworkRom({
          ...target,
          clientSide: true,
        });
      } else {
        const res = await fetch(`/api/network-shares/rom?id=${encodeURIComponent(target.id)}`);
        const data = await safeJson<{
          game?: NetworkGameDto;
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
        parsed = await loadRomFromBytes(bytes, data.fileName || target.fileName, target.platform);
        working = data.game || target;
        extraDesc = data.embeddedDescription;
        extraCover = data.embeddedCoverDataUrl;
      }

      setLaunchState({
        title: working.title,
        platformLabel: parsed.platformLabel,
        stage: 'caching',
        fromCache: false,
        bytesLoadedKb: Math.max(1, Math.round(parsed.romBinary.length / 1024)),
        statusDetail: 'Сохранение в офлайн-кэш и запуск игры...',
      });

      await onInstallAndPlayLocal(parsed, {
        title: working.title,
        description: parsed.extractedDescription || extraDesc || working.description,
        coverImage:
          working.coverUrl || parsed.extractedCoverDataUrl || extraCover || undefined,
        screenshots: working.screenshots,
        sourceKey: `net:${working.id}`,
        year: working.year,
        developer: working.developer,
        genre: working.genre,
      });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка запуска игры с сетевого диска', true);
    } finally {
      setLaunchState(null);
      setLaunchingId(null);
    }
  };

  const detailData: GameDetailData | null = detailGame
    ? {
        id: detailGame.id,
        title: detailGame.title,
        platformLabel: detailGame.platformLabel,
        genre: detailGame.genre,
        year: detailGame.year,
        developer: detailGame.developer,
        players: detailGame.players,
        sizeLabel: `${detailGame.sizeKb} КБ`,
        mapperInfo: detailGame.platformLabel,
        crc32: detailGame.crc32,
        description: detailGame.description,
        coverUrl: detailGame.coverUrl,
        screenshots: detailGame.screenshots,
        filePath: detailGame.fileUrl,
        subfolder: detailGame.subfolder,
        metaStatus: detailGame.metaStatus,
        isCached: Boolean(
          resolveCachedRomMatch(roms, {
            id: detailGame.id,
            sourceKey: `net:${detailGame.id}`,
            crc32: detailGame.crc32,
            platform: detailGame.platform,
            title: detailGame.title,
            fileName: detailGame.fileName,
            canonicalKey: detailGame.canonicalKey,
          })
        ),
        variants: detailGame.variants?.map((v) => ({ ...v, fid: v.id })),
      }
    : null;

  return (
    <div className="space-y-4 min-w-0">
      <LaunchProgressOverlay state={launchState} />
      <GameDetailModal
        game={detailData}
        enriching={Boolean(detailGame && enrichingId === detailGame.id)}
        launching={Boolean(detailGame && launchingId === detailGame.id)}
        onClose={() => setDetailGame(null)}
        onLaunch={(variant) => {
          if (detailGame) void handleLaunchNetworkGame(detailGame, variant);
        }}
        onEnrich={detailGame ? () => void handleEnrich(detailGame.id) : undefined}
      />

      {/* Compact Connected Disks Header + Collapsible Discovery Explorer */}
      {shares.length > 0 && (
        <div className="space-y-2 pb-4 border-b border-white/[0.09]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-display font-bold text-white">
              Подключённые диски ({shares.length})
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowManualForm((v) => !v)}
                className="gb-ctrl-sm bg-white/[0.045] backdrop-blur-xl hover:bg-white/[0.08] border-white/[0.09] text-white/85"
              >
                {showManualForm ? (
                  <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{showManualForm ? 'Скрыть' : 'Добавить диск'}</span>
              </button>
            </div>
          </div>

          <div className="rounded-3xl ps5-glass divide-y divide-white/[0.08] overflow-hidden">
            {shares.map((sh) => (
              <div
                key={sh.id}
                className={`px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors ${
                  !managerOnly && selectedShareId === sh.id ? 'bg-white/[0.12]' : 'hover:bg-white/[0.07]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (managerOnly && onOpenShareGames) {
                      onOpenShareGames(sh.id, sh.label);
                    } else {
                      setSelectedShareId(selectedShareId === sh.id ? 'all' : sh.id);
                      setSubfolderFilter('all');
                      setPage(1);
                    }
                  }}
                  className="min-w-0 text-left flex-1 cursor-pointer"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <HardDrive className="w-4 h-4 text-white/85 shrink-0" />
                    <span className="text-xs sm:text-sm font-semibold text-white truncate">
                      {sh.label}
                    </span>
                    <span className="font-mono text-[11px] text-white/55 tabular-nums">
                      {sh.totalGames.toLocaleString('ru-RU')} игр
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-white/40 truncate pl-6 mt-0.5">
                    {sh.baseUrl}
                  </div>
                  {sh.error && <div className="text-[11px] text-[#FDA4AF] mt-0.5 pl-6">{sh.error}</div>}
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  {managerOnly && onOpenShareGames && (
                    <button
                      type="button"
                      onClick={() => onOpenShareGames(sh.id, sh.label)}
                      className="gb-ctrl-sm bg-white hover:bg-white/90 border-white text-[#070A12] font-bold"
                    >
                      <span>Открыть</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleRescan(sh)}
                    className="gb-ctrl-sm bg-white/[0.045] backdrop-blur-xl hover:bg-white/[0.08] border-white/[0.09] text-white/85"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${sh.scanning ? 'animate-spin' : ''}`} />
                    <span>Обновить</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRemove(sh)}
                    aria-label={`Отключить ${sh.label}`}
                    className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-white/60 hover:text-[#FDA4AF] hover:bg-[#2A141A] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Windows-Explorer-Style Network Discovery & Folder Browser (expanded when empty or toggled) */}
      {(shares.length === 0 || showManualForm || browserListing || browserLoading || browserError) && (
      <div className="space-y-3 pb-4 border-b border-white/[0.09]">
        {/* Windows-Explorer-Style Folder Browser inside Selected Server */}
        {(browserListing || browserLoading || browserError) && (
          <div
            ref={browseTopRef}
            className="rounded-3xl ps5-glass overflow-hidden"
          >
            <div className="px-3.5 py-2.5 bg-white/[0.04] backdrop-blur-xl border-b border-white/[0.09] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-x-auto no-scrollbar">
                <Globe className="w-3.5 h-3.5 text-white/85 shrink-0" />
                {(() => {
                  const curUrl = browserListing?.currentUrl || browserRootUrl || '';
                  let crumbs: Array<{ label: string; url: string }> = [];
                  try {
                    const u = new URL(curUrl);
                    const rootUrlObj = browserRootUrl ? new URL(browserRootUrl) : null;
                    const rootPath = rootUrlObj ? rootUrlObj.pathname.replace(/\/+$/, '') : '';
                    const curPath = u.pathname.replace(/\/+$/, '');
                    const rel =
                      rootPath && curPath.startsWith(rootPath)
                        ? curPath.slice(rootPath.length).split('/').filter(Boolean)
                        : curPath.split('/').filter(Boolean);
                    const baseLabel = rootUrlObj
                      ? decodeURIComponent(rootPath.split('/').filter(Boolean).pop() || u.hostname)
                      : u.hostname;
                    crumbs.push({
                      label: baseLabel,
                      url: rootUrlObj ? rootUrlObj.toString() : `${u.origin}/`,
                    });
                    let accPath = rootUrlObj ? rootUrlObj.pathname.replace(/\/+$/, '') : '';
                    for (const seg of rel) {
                      accPath += `/${seg}`;
                      const cu = new URL(u.toString());
                      cu.pathname = `${accPath}/`;
                      let decoded = seg;
                      try {
                        decoded = decodeURIComponent(seg);
                      } catch {
                        // Keep raw
                      }
                      crumbs.push({ label: decoded, url: cu.toString() });
                    }
                  } catch {
                    crumbs = [{ label: curUrl, url: curUrl }];
                  }

                  return crumbs.map((c, idx) => (
                    <React.Fragment key={c.url}>
                      {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-white/45 shrink-0" />}
                      <button
                        type="button"
                        onClick={() => void openDirectoryBrowser(c.url)}
                        className={`text-xs font-mono truncate max-w-[180px] px-1.5 py-0.5 rounded cursor-pointer ${
                          idx === crumbs.length - 1
                            ? 'font-semibold text-white bg-white/[0.08]'
                            : 'text-white/85 hover:underline'
                        }`}
                      >
                        {c.label}
                      </button>
                    </React.Fragment>
                  ));
                })()}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {browserListing &&
                  browserRootUrl &&
                  browserListing.currentUrl !== browserRootUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          const u = new URL(browserListing.currentUrl);
                          const parts = u.pathname.replace(/\/+$/, '').split('/').filter(Boolean);
                          parts.pop();
                          u.pathname = parts.length > 0 ? `/${parts.join('/')}/` : '/';
                          void openDirectoryBrowser(u.toString());
                        } catch {
                          void openDirectoryBrowser(browserRootUrl);
                        }
                      }}
                      className="gb-ctrl-sm bg-white/[0.08] hover:bg-white/[0.15] border-white/[0.09] text-white/85"
                    >
                      <ArrowUp className="w-3.5 h-3.5 shrink-0" />
                      <span>Наверх</span>
                    </button>
                  )}
                {browserListing && (
                  <button
                    type="button"
                    disabled={adding}
                    onClick={() => {
                      const pathParts = new URL(browserListing.currentUrl).pathname
                        .replace(/\/+$/, '')
                        .split('/')
                        .filter(Boolean);
                      const last = pathParts.pop() || 'Сетевая папка';
                      let label = last;
                      try {
                        label = decodeURIComponent(last);
                      } catch {
                        // Keep raw
                      }
                      void connectShareByParams({
                        url: browserListing.currentUrl,
                        label,
                      });
                    }}
                    className="gb-ctrl-sm bg-white hover:bg-white/90 border-white text-[#070A12] font-bold"
                  >
                    {adding ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <Plus className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>Подключить папку</span>
                  </button>
                )}
              </div>
            </div>

            {browserLoading ? (
              <div className="px-4 py-4 flex items-center gap-2 text-xs text-white/60">
                <Loader2 className="w-4 h-4 animate-spin text-white/85" />
                <span>Открытие содержимого папки...</span>
              </div>
            ) : browserError ? (
              <div className="px-4 py-3 text-xs text-[#FDA4AF] bg-[#2A141A]">{browserError}</div>
            ) : browserListing ? (
              <div className="divide-y divide-white/[0.08] max-h-72 overflow-y-auto">
                {browserListing.romFiles.length > 0 && (
                  <div className="px-3.5 py-2 bg-[#10B981]/10 text-xs text-[#6EE7B7] font-medium flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Найдено ROM-файлов: {browserListing.romFiles.length} (
                      {browserListing.romFiles
                        .slice(0, 3)
                        .map((f) => f.name)
                        .join(', ')}
                      {browserListing.romFiles.length > 3 ? '…' : ''})
                    </span>
                  </div>
                )}

                {browserListing.folders.length === 0 ? (
                  <div className="px-3.5 py-3 text-xs text-white/60">
                    Подпапок нет. Нажмите «Подключить папку», чтобы добавить игры отсюда.
                  </div>
                ) : (
                  browserListing.folders.map((folder) => {
                    const alreadyAdded = shares.some(
                      (s) => s.baseUrl.toLowerCase() === folder.url.toLowerCase()
                    );
                    return (
                      <div
                        key={folder.url}
                        className="px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-white/[0.08]"
                      >
                        <button
                          type="button"
                          onClick={() => void openDirectoryBrowser(folder.url)}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <Folder className="w-4 h-4 text-white/85 shrink-0" />
                          <span className="text-xs sm:text-sm font-medium text-white truncate">
                            {folder.name}
                          </span>
                          <ChevronRight className="w-3.5 h-3.5 text-white/45 shrink-0" />
                        </button>

                        {alreadyAdded ? (
                          <span className="text-[11px] font-medium text-[#34D399] shrink-0">
                            Подключена
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={adding}
                            onClick={() =>
                              void connectShareByParams({
                                url: folder.url,
                                label: folder.name,
                              })
                            }
                            className="gb-ctrl-sm bg-white hover:bg-white/90 border-white text-[#070A12] font-bold shrink-0"
                          >
                            Подключить
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            ) : null}
          </div>
        )}

        {/* Collapsible Manual Connection Form */}
        {(shares.length === 0 || showManualForm) && (
          <form
            onSubmit={(e) => void handleAddShare(e)}
            className="pt-3 border-t border-white/[0.09] space-y-2.5"
          >
            <span className="text-xs font-medium text-white/85">
              Подключение по адресу вручную (WebDAV / HTTP / NAS / Роутер)
            </span>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
              <input
                type="text"
                value={shareUrl}
                onChange={(e) => setShareUrl(e.target.value)}
                placeholder="URL или путь: /roms/, https://nas/webdav, http://192.168.1.1:8089/roms/"
                className="gb-input-lg md:col-span-6 font-mono"
              />
              <input
                type="text"
                value={shareLabel}
                onChange={(e) => setShareLabel(e.target.value)}
                placeholder="Название (напр. Игры на USB)"
                className="gb-input-lg md:col-span-3"
              />
              <PS5Select
                ariaLabel="Платформа по умолчанию"
                value={defaultPlatform}
                onChange={setDefaultPlatform}
                options={UNIFIED_PLATFORM_SELECT_OPTIONS.map((p) => ({
                  value: p.id,
                  label: p.label,
                }))}
                className="w-full md:col-span-3"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
              <input
                ref={usernameInputRef}
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Логин (если с паролем)"
                className="gb-input-md sm:col-span-3"
              />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Пароль (только в RAM)"
                className="gb-input-md sm:col-span-3"
              />
              <div className="sm:col-span-6 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={testing}
                  onClick={() => void handleTest()}
                  className="gb-ctrl-md bg-white/[0.045] backdrop-blur-xl hover:bg-white/[0.08] border-white/[0.09] text-white/85"
                >
                  {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                  <span>Проверить</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (shareUrl.trim()) {
                      void openDirectoryBrowser(shareUrl.trim(), shareUrl.trim());
                    }
                  }}
                  className="gb-ctrl-md bg-white/[0.08] hover:bg-white/[0.15] border-white/[0.09] text-white"
                >
                  <FolderOpen className="w-3.5 h-3.5 shrink-0 text-white/85" />
                  <span>Обзор</span>
                </button>
                <button
                  type="submit"
                  disabled={adding}
                  className="gb-ctrl-md bg-white hover:bg-white/90 border-white text-[#070A12] font-bold"
                >
                  {adding ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : <Plus className="w-3.5 h-3.5 shrink-0" />}
                  <span>Подключить</span>
                </button>
              </div>
            </div>
          </form>
        )}

        {testOkMsg && (
          <div className="rounded-lg px-3.5 py-2 bg-[#10B981]/12 border border-[#10B981]/35 text-xs font-mono text-[#6EE7B7]">
            {testOkMsg}
          </div>
        )}

        {lanWarning && (
          <div className="rounded-lg px-3.5 py-2.5 bg-[#2A141A] border border-[#F43F5E]/45 text-xs text-[#FDA4AF] leading-relaxed">
            {lanWarning}
          </div>
        )}
      </div>
      )}

      {scanStatus?.scanning && (
        <div className="rounded-2xl ps5-glass px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-white">
          <div className="flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin shrink-0 text-white/85" />
            <span>
              Сканирование «{scanStatus.shareLabel}»: папок {scanStatus.scannedDirs} · игр {scanStatus.foundGames}
            </span>
          </div>
          <span>Обложек: {scanStatus.matchedArt}</span>
        </div>
      )}

      {!managerOnly && (
      <>
      {shares.length > 0 && (
        <div ref={listTopRef} className="space-y-3">
          <CatalogToolbar
            searchValue={searchInput}
            onSearchChange={setSearchInput}
            searchPlaceholder="Поиск игр на сетевом диске..."
            platform={platformFilter}
            onPlatformChange={(nextPlat) => {
              setPlatformFilter(nextPlat);
              setPage(1);
            }}
            platformCounts={platformCounts}
            rawTotalCount={rawTotalGames}
            subfolder={subfolderFilter}
            subfolders={subfolders}
            onSubfolderChange={(nextSf) => {
              setSubfolderFilter(nextSf);
              setPage(1);
            }}
            genre={genreFilter}
            genres={genres}
            onGenreChange={(nextG) => {
              setGenreFilter(nextG);
              setPage(1);
            }}
            sortMode={sortMode}
            onSortChange={(nextSort) => {
              setSortMode(nextSort);
              setPage(1);
            }}
            hideDuplicates={hideDuplicates}
            onHideDuplicatesChange={(nextHide) => {
              setHideDuplicates(nextHide);
              setPage(1);
            }}
            onlyWithArt={onlyWithArt}
            onOnlyWithArtChange={(nextArt) => {
              setOnlyWithArt(nextArt);
              setPage(1);
            }}
            extraActions={
              <button
                type="button"
                disabled={batchEnriching || games.length === 0}
                onClick={() => void handleEnrichVisiblePage()}
                className="gb-ctrl-lg bg-white/[0.045] backdrop-blur-xl hover:bg-white/[0.08] border-white/[0.09] text-white/85 max-w-full"
              >
                {batchEnriching ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0 text-white/85" />
                ) : (
                  <Sparkles className="w-4 h-4 shrink-0 text-white/85" />
                )}
                <span className="truncate">
                  {batchEnriching
                    ? 'Подбор...'
                    : batchEnrichProgress
                      ? `Обложки ${batchEnrichProgress}`
                      : 'Обложки'}
                </span>
              </button>
            }
          />
        </div>
      )}

      {!sharesReady ? (
        <div className="rounded-3xl ps5-glass py-10 flex flex-col items-center justify-center gap-2.5 text-xs text-white/65">
          <Loader2 className="w-5 h-5 animate-spin text-white" />
          <span>Проверка подключённых дисков...</span>
        </div>
      ) : shares.length === 0 ? (
        <div className="rounded-3xl ps5-glass py-10 px-6 text-center space-y-1.5">
          <p className="text-sm font-display font-semibold text-white">
            Папки с играми ещё не выбраны
          </p>
          <p className="text-xs text-white/60 max-w-xl mx-auto leading-relaxed">
            Откройте нужную папку на найденном сервере выше и нажмите «Подключить папку» (или выберите папку с устройства).
          </p>
        </div>
      ) : loadingGames && games.length === 0 ? (
        <div className="rounded-3xl ps5-glass py-10 flex flex-col items-center justify-center gap-2.5 text-xs text-white/65">
          <Loader2 className="w-5 h-5 animate-spin text-white" />
          <span>Загрузка сетевого каталога...</span>
        </div>
      ) : games.length === 0 ? (
        <div className="rounded-3xl ps5-glass py-8 px-6 text-center text-xs text-white/65">
          На сетевом диске по текущим фильтрам игры не найдены.
        </div>
      ) : (
        <div className="space-y-4">
          <PaginationBar
            compact
            currentPage={page}
            totalPages={totalPages}
            summaryText={`Показано ${games.length} из ${totalGames}`}
            onPageChange={(next) => {
              setPage(next);
              listTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 items-stretch">
            {games.map((item) => {
              const isLaunching = launchingId === item.id;
              const isEnriching = enrichingId === item.id;
              const isCachedLocally = Boolean(
                resolveCachedRomMatch(roms, {
                  id: item.id,
                  sourceKey: `net:${item.id}`,
                  crc32: item.crc32,
                  platform: item.platform,
                  title: item.title,
                  fileName: item.fileName,
                  canonicalKey: item.canonicalKey,
                })
              );
              const meta = lookupGameMeta(userMeta, item);
              const metaKey = getItemMetaKey(item);
              const seedInfo: ShareMetaSeedInfo = {
                title: item.title,
                platform: item.platform,
                genre: item.genre,
                coverUrl: item.coverUrl || undefined,
              };

              const metaParts = [item.year, item.genre];
              if (item.screenshots.length > 0) metaParts.push(`${item.screenshots.length} скрин.`);
              if (meta && meta.playCount > 0) metaParts.push(`Запусков: ${meta.playCount}`);

              return (
                <UnifiedGameCard
                  key={item.id}
                  title={item.title}
                  platformLabel={item.platformLabel}
                  coverPlatform={item.platform}
                  sourceLabel={item.subfolder || undefined}
                  headerRight={`${item.sizeKb} КБ`}
                  variantCount={item.duplicateCount}
                  isCached={isCachedLocally}
                  coverUrl={meta?.customCoverUrl || item.coverUrl}
                  coverSubtitle={item.fileName}
                  metaLine={metaParts.filter(Boolean).join(' · ')}
                  description={item.description}
                  isFavorite={Boolean(meta?.isFavorite)}
                  onToggleFavorite={
                    onToggleFavorite ? () => onToggleFavorite(metaKey, seedInfo) : undefined
                  }
                  collections={collections}
                  selectedCollectionIds={meta?.collectionIds || []}
                  onToggleCollection={
                    onToggleGameCollection
                      ? (colId) => onToggleGameCollection(metaKey, colId, seedInfo)
                      : undefined
                  }
                  collectionMenuOpen={collectionMenuId === item.id}
                  onToggleCollectionMenu={(e) => {
                    e.stopPropagation();
                    setCollectionMenuId(collectionMenuId === item.id ? null : item.id);
                  }}
                  launching={isLaunching}
                  onPrimaryAction={() => void handleLaunchNetworkGame(item)}
                  onOpenDetails={() => setDetailGame(item)}
                  enriching={isEnriching}
                  onEnrich={() => void handleEnrich(item.id)}
                />
              );
            })}
          </div>

          <PaginationBar
            currentPage={page}
            totalPages={totalPages}
            summaryText={`Показано ${games.length} из ${totalGames}`}
            onPageChange={(next) => {
              setPage(next);
              listTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          />
        </div>
      )}
      </>
      )}
    </div>
  );
};
