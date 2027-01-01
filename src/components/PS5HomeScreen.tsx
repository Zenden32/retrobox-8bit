import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  FolderOpen,
  Gamepad2,
  HardDrive,
  LayoutGrid,
  Loader2,
  Play,
  Settings,
  ShoppingBag,
  Star,
} from 'lucide-react';
import type { RomCatalogItem } from '../emulator/homebrewRoms';
import { PLATFORMS, type ConsolePlatformId } from '../emulator/platforms';
import { getCanonicalGameKey, lookupGameMeta } from '../emulator/catalogIdentity';
import { getLibretroBoxartUrl } from '../emulator/clientMetaEnricher';
import { isWeakCatalogDescription, RETRO_CATALOG_DB } from '../emulator/retroCatalogDb';
import {
  ensureRouterLibraryLoaded,
  getRouterLibrarySnapshot,
  subscribeRouterLibrary,
} from '../emulator/routerLibraryStore';
import {
  normalizePreferredCoverUrl,
  sanitizeCoverUrlForRuntime,
} from '../emulator/runtimeMode';
import type { CapturedScreenshot, GameUserMeta, StoredNetworkGame } from '../emulator/storage';
import { matchScreenshotsForGame } from '../emulator/customPoster';
import { UnifiedCoverArt } from './UnifiedCoverArt';
import heroAmbient from '../assets/images/ps5_hero_ambient_1798025507291.jpg';
import { PageHeader, PAGE_STACK_CLASS, SECTION_TITLE_CLASS } from './PageLayout';

interface PS5HomeScreenProps {
  roms: RomCatalogItem[];
  activeRomId: string | null;
  userMeta: Record<string, GameUserMeta>;
  gamepadCount: number;
  onPlayRom: (rom: RomCatalogItem) => void;
  onPlayNetworkGame?: (game: StoredNetworkGame) => Promise<void>;
  onLaunchCatalogGame?: (req: {
    title: string;
    platform: ConsolePlatformId;
    archiveSearchHint?: string;
  }) => Promise<void> | void;
  onResumeActive: () => void;
  onOpenStore: () => void;
  onOpenLibrary: () => void;
  onOpenGamepads?: () => void;
  onOpenSettings?: () => void;
  onOpenFilePicker: () => void;
  onToggleFavorite: (rom: RomCatalogItem) => void;
  onEnrichRom: (romId: string, silent?: boolean) => Promise<void>;
  allScreenshots?: CapturedScreenshot[];
}

interface PopularShelfCard {
  id: string;
  title: string;
  platform: ConsolePlatformId;
  platformLabel: string;
  year?: string;
  genre?: string;
  coverUrl: string | null;
  sourceLabel: string;
  popRank?: number;
  cachedRom?: RomCatalogItem;
  networkGame?: StoredNetworkGame;
  description?: string;
}

interface HoveredGameInfo {
  id: string;
  title: string;
  platform: ConsolePlatformId;
  platformLabel: string;
  genre?: string;
  year?: string;
  coverUrl: string | null;
  description: string;
  gameKey?: string;
}

interface FavoriteShelfCard {
  id: string;
  title: string;
  platform: ConsolePlatformId;
  platformLabel: string;
  genre?: string;
  year?: string;
  coverUrl: string | null;
  description: string;
  rom?: RomCatalogItem;
  networkGame?: StoredNetworkGame;
  catalogLaunch?: { title: string; platform: ConsolePlatformId; archiveSearchHint?: string };
}


function formatRelativePlayTime(ts?: number): string {
  if (!ts || ts <= 0) return 'Не запускалась';
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return 'Только что';
  if (diffMin < 60) return `${diffMin} мин. назад`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} ч. назад`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Вчера';
  if (diffDays < 30) return `${diffDays} дн. назад`;
  return new Date(ts).toLocaleDateString('ru-RU');
}


const ShelfSlider: React.FC<{ ariaLabel: string; children: React.ReactNode }> = ({
  ariaLabel,
  children,
}) => {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const update = () => {
      setCanLeft(el.scrollLeft > 4);
      setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    ro?.observe(el);
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const maxScroll = el.scrollWidth - el.clientWidth;
      if (maxScroll <= 4) return;
      const delta = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
      const next = el.scrollLeft + delta;
      if ((delta < 0 && el.scrollLeft <= 0) || (delta > 0 && el.scrollLeft >= maxScroll - 1)) {
        return;
      }
      e.preventDefault();
      el.scrollLeft = Math.max(0, Math.min(maxScroll, next));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('scroll', update);
      el.removeEventListener('wheel', onWheel);
      ro?.disconnect();
    };
  }, [children]);

  const scrollByPage = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(260, Math.round(el.clientWidth * 0.85)), behavior: 'smooth' });
  };

  return (
    <div className="relative">
      <div
        ref={scrollerRef}
        aria-label={ariaLabel}
        className="flex items-stretch gap-3.5 overflow-x-auto no-scrollbar snap-x snap-proximity pb-2 -mx-1 px-1"
      >
        {children}
      </div>
      {canLeft && (
        <button
          type="button"
          aria-label="Прокрутить влево"
          onClick={() => scrollByPage(-1)}
          className="absolute left-0 top-1/2 -translate-y-1/2 -translate-x-1/2 z-10 w-9 h-9 rounded-full bg-[#0B0F1A]/92 border border-white/15 text-white inline-flex items-center justify-center shadow-xl hover:bg-white hover:text-[#070A12] transition-colors cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
      )}
      {canRight && (
        <button
          type="button"
          aria-label="Прокрутить вправо"
          onClick={() => scrollByPage(1)}
          className="absolute right-0 top-1/2 -translate-y-1/2 translate-x-1/2 z-10 w-9 h-9 rounded-full bg-[#0B0F1A]/92 border border-white/15 text-white inline-flex items-center justify-center shadow-xl hover:bg-white hover:text-[#070A12] transition-colors cursor-pointer"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};

export const PS5HomeScreen: React.FC<PS5HomeScreenProps> = ({
  roms,
  activeRomId,
  userMeta,
  gamepadCount,
  onPlayRom,
  onPlayNetworkGame,
  onLaunchCatalogGame,
  onResumeActive,
  onOpenStore,
  onOpenLibrary,
  onOpenGamepads,
  onOpenSettings,
  onOpenFilePicker,
  onToggleFavorite,
  onEnrichRom,
  allScreenshots = [],
}) => {
  const [routerSnap, setRouterSnap] = useState(() => getRouterLibrarySnapshot());
  const [launchingNetId, setLaunchingNetId] = useState<string | null>(null);
  const [hoveredGame, setHoveredGame] = useState<HoveredGameInfo | null>(null);
  const hoveredShots = useMemo(
    () =>
      matchScreenshotsForGame(allScreenshots, {
        gameKey: hoveredGame?.gameKey,
        title: hoveredGame?.title,
        platform: hoveredGame?.platform,
      }),
    [allScreenshots, hoveredGame]
  );

  const hoverFromRom = (rom: RomCatalogItem, meta?: GameUserMeta): HoveredGameInfo => {
    const plat = rom.platform || 'nes';
    return {
      id: `hover-rom-${rom.id}`,
      title: rom.title,
      platform: plat,
      platformLabel: PLATFORMS[plat]?.shortLabel || 'Ретро',
      genre: rom.genre,
      year: rom.year,
      coverUrl:
        normalizePreferredCoverUrl(
          sanitizeCoverUrlForRuntime(meta?.customCoverUrl || rom.coverImage || rom.screenshots?.[0])
        ) || null,
      description: rom.description || '',
      gameKey: getCanonicalGameKey(plat, rom.title || rom.subtitle),
    };
  };

  const hoverFromCard = (card: PopularShelfCard): HoveredGameInfo => ({
    id: `hover-card-${card.id}`,
    title: card.title,
    platform: card.platform,
    platformLabel: card.platformLabel,
    genre: card.genre,
    year: card.year,
    coverUrl: card.coverUrl,
    description: card.description || '',
    gameKey: getCanonicalGameKey(card.platform, card.title),
  });

  useEffect(() => {
    const unsub = subscribeRouterLibrary((next) => setRouterSnap(next));
    void ensureRouterLibraryLoaded();
    return unsub;
  }, []);

  const sortedRoms = useMemo(() => {
    return [...roms].sort((a, b) => {
      if (a.id === activeRomId && b.id !== activeRomId) return -1;
      if (b.id === activeRomId && a.id !== activeRomId) return 1;
      const ma = lookupGameMeta(userMeta, a);
      const mb = lookupGameMeta(userMeta, b);
      const la = ma?.lastPlayedAt || 0;
      const lb = mb?.lastPlayedAt || 0;
      if (la !== lb) return lb - la;
      const fa = ma?.isFavorite ? 1 : 0;
      const fb = mb?.isFavorite ? 1 : 0;
      if (fa !== fb) return fb - fa;
      return (b.addedAt || 0) - (a.addedAt || 0);
    });
  }, [activeRomId, roms, userMeta]);

  const recentRoms = useMemo(() => {
    return roms
      .map((rom) => ({ rom, meta: lookupGameMeta(userMeta, rom) }))
      .filter((x) => (x.meta?.lastPlayedAt || 0) > 0)
      .sort((a, b) => (b.meta?.lastPlayedAt || 0) - (a.meta?.lastPlayedAt || 0))
      .slice(0, 12);
  }, [roms, userMeta]);

  const favoriteRoms = useMemo(() => {
    return roms
      .map((rom) => ({ rom, meta: lookupGameMeta(userMeta, rom) }))
      .filter((x) => Boolean(x.meta?.isFavorite))
      .sort((a, b) => (b.meta?.lastPlayedAt || 0) - (a.meta?.lastPlayedAt || 0));
  }, [roms, userMeta]);

  const favoriteCards: FavoriteShelfCard[] = useMemo(() => {
    const out: FavoriteShelfCard[] = [];
    const seen = new Set<string>();
    const push = (card: FavoriteShelfCard) => {
      const key = getCanonicalGameKey(card.platform, card.title);
      if (seen.has(key)) return;
      seen.add(key);
      out.push(card);
    };
    for (const { rom, meta } of favoriteRoms) {
      const plat = rom.platform || 'nes';
      push({
        id: `fav-rom-${rom.id}`,
        title: rom.title,
        platform: plat,
        platformLabel: PLATFORMS[plat]?.shortLabel || 'Ретро',
        genre: rom.genre,
        year: rom.year,
        coverUrl:
          normalizePreferredCoverUrl(
            sanitizeCoverUrlForRuntime(meta?.customCoverUrl || rom.coverImage || rom.screenshots?.[0])
          ) || null,
        description: rom.description || '',
        rom,
      });
    }
    for (const meta of Object.values(userMeta)) {
      if (!meta?.isFavorite) continue;
      const rawKey = meta.gameKey || '';
      const keyBody = rawKey.startsWith('can:') ? rawKey.slice(4) : rawKey;
      const platFromKey = keyBody.includes(':') ? keyBody.split(':')[0] : '';
      const plat = (meta.platform || platFromKey || 'nes') as ConsolePlatformId;
      if (!PLATFORMS[plat]) continue;
      const title = meta.title?.trim() || keyBody.split(':').slice(1).join(':') || 'Игра';
      const ck = getCanonicalGameKey(plat, title);
      if (seen.has(ck)) continue;
      const cached = roms.find(
        (r) => (r.canonicalKey || getCanonicalGameKey(r.platform || 'nes', r.title || r.subtitle)) === ck
      );
      const netHit = routerSnap.games.find(
        (g) => (g.canonicalKey || getCanonicalGameKey(g.platform, g.fileName || g.title)) === ck
      );
      const curated = RETRO_CATALOG_DB.find((e) => getCanonicalGameKey(e.platform, e.title) === ck);
      const cover =
        normalizePreferredCoverUrl(sanitizeCoverUrlForRuntime(meta.customCoverUrl)) ||
        normalizePreferredCoverUrl(sanitizeCoverUrlForRuntime(meta.coverUrl)) ||
        normalizePreferredCoverUrl(sanitizeCoverUrlForRuntime(netHit?.coverUrl)) ||
        normalizePreferredCoverUrl(sanitizeCoverUrlForRuntime(cached?.coverImage)) ||
        (curated
          ? normalizePreferredCoverUrl(getLibretroBoxartUrl(curated.platform, curated.libretroName))
          : null);
      push({
        id: `fav-meta-${rawKey}`,
        title,
        platform: plat,
        platformLabel: PLATFORMS[plat]?.shortLabel || 'Ретро',
        genre: meta.genre || curated?.genre,
        year: curated?.year,
        coverUrl: cover || null,
        description:
          cached?.description ||
          (netHit?.description && !isWeakCatalogDescription(netHit.description)
            ? netHit.description
            : '') ||
          curated?.description ||
          '',
        rom: cached,
        networkGame: netHit,
        catalogLaunch:
          cached || netHit ? undefined : { title, platform: plat, archiveSearchHint: title },
      });
    }
    return out;
  }, [favoriteRoms, roms, routerSnap.games, userMeta]);

  // Unified «Популярные» shelf: exported pack popRank -> matched curated classics (cache/USB) -> top curated
  const popularCards: PopularShelfCard[] = useMemo(() => {
    const cacheByCanonical = new Map<string, RomCatalogItem>();
    for (const r of roms) {
      const ck = r.canonicalKey || getCanonicalGameKey(r.platform || 'nes', r.title || r.subtitle);
      if (ck && !cacheByCanonical.has(ck)) cacheByCanonical.set(ck, r);
    }
    const netByCanonical = new Map<string, StoredNetworkGame>();
    for (const g of routerSnap.games) {
      const ck = g.canonicalKey || getCanonicalGameKey(g.platform, g.fileName || g.title);
      if (!ck) continue;
      const existing = netByCanonical.get(ck);
      if (!existing) {
        netByCanonical.set(ck, g);
      } else if (
        (g.popRank !== undefined && existing.popRank === undefined) ||
        (g.coverUrl && !existing.coverUrl)
      ) {
        netByCanonical.set(ck, g);
      }
    }

    const out: PopularShelfCard[] = [];
    const seenKeys = new Set<string>();

    // 1. Exported pack games with explicit Emu-Land popRank first
    const rankedPackGames = routerSnap.games
      .filter((g) => g.popRank !== undefined)
      .sort((a, b) => (a.popRank ?? 99999) - (b.popRank ?? 99999))
      .slice(0, 20);

    for (const g of rankedPackGames) {
      const ck = g.canonicalKey || getCanonicalGameKey(g.platform, g.fileName || g.title);
      if (ck && seenKeys.has(ck)) continue;
      if (ck) seenKeys.add(ck);
      const cachedRom = ck ? cacheByCanonical.get(ck) : undefined;
      const cardMeta = lookupGameMeta(userMeta, {
        title: g.title,
        platform: g.platform,
        canonicalKey: ck,
      });
      const safeCover =
        normalizePreferredCoverUrl(sanitizeCoverUrlForRuntime(cardMeta?.customCoverUrl)) ||
        normalizePreferredCoverUrl(sanitizeCoverUrlForRuntime(g.coverUrl)) ||
        normalizePreferredCoverUrl(sanitizeCoverUrlForRuntime(cachedRom?.coverImage)) ||
        null;
      out.push({
        id: `pop-net-${g.id}`,
        title: g.title,
        platform: g.platform,
        platformLabel: PLATFORMS[g.platform]?.shortLabel || g.platformLabel || 'Ретро',
        year: g.year && g.year !== 'Классика' && g.year !== 'ROM' ? g.year : undefined,
        genre: g.genre || undefined,
        coverUrl: safeCover,
        sourceLabel: cachedRom ? 'В кэше' : 'USB-диск',
        popRank: g.popRank,
        cachedRom,
        networkGame: g,
        description:
          g.description && !isWeakCatalogDescription(g.description)
            ? g.description
            : cachedRom?.description || '',
      });
    }

    // 2. Fill remaining slots with curated classics (preferring ones owned on USB/cache)
    if (out.length < 14) {
      const candidates = RETRO_CATALOG_DB.map((entry, idx) => {
        const ck = getCanonicalGameKey(entry.platform, entry.title);
        const cachedRom = ck ? cacheByCanonical.get(ck) : undefined;
        let netHit = ck ? netByCanonical.get(ck) : undefined;
        if (!netHit) {
          for (const alias of entry.aliases || []) {
            const ak = getCanonicalGameKey(entry.platform, alias);
            const found = ak ? netByCanonical.get(ak) : undefined;
            if (found) {
              netHit = found;
              break;
            }
          }
        }
        return { entry, idx, ck, cachedRom, netHit };
      }).sort((a, b) => {
        const aOwned = a.cachedRom || a.netHit ? 1 : 0;
        const bOwned = b.cachedRom || b.netHit ? 1 : 0;
        if (aOwned !== bOwned) return bOwned - aOwned;
        return a.idx - b.idx;
      });

      for (const item of candidates) {
        if (out.length >= 14) break;
        if (item.ck && seenKeys.has(item.ck)) continue;
        if (item.ck) seenKeys.add(item.ck);
        const entryMeta = lookupGameMeta(userMeta, {
          title: item.entry.title,
          platform: item.entry.platform,
          canonicalKey: item.ck,
        });
        const cover =
          normalizePreferredCoverUrl(sanitizeCoverUrlForRuntime(entryMeta?.customCoverUrl)) ||
          normalizePreferredCoverUrl(sanitizeCoverUrlForRuntime(item.netHit?.coverUrl)) ||
          normalizePreferredCoverUrl(sanitizeCoverUrlForRuntime(item.cachedRom?.coverImage)) ||
          normalizePreferredCoverUrl(getLibretroBoxartUrl(item.entry.platform, item.entry.libretroName));
        out.push({
          id: `pop-cur-${item.entry.platform}-${item.idx}`,
          title: item.entry.title,
          platform: item.entry.platform,
          platformLabel: PLATFORMS[item.entry.platform]?.shortLabel || 'Ретро',
          year: item.entry.year,
          genre: item.entry.genre,
          coverUrl: cover,
          sourceLabel: item.cachedRom ? 'В кэше' : item.netHit ? 'USB-диск' : 'Каталог',
          cachedRom: item.cachedRom,
          networkGame: item.netHit,
          description:
            item.netHit?.description && !isWeakCatalogDescription(item.netHit.description)
              ? item.netHit.description
              : item.cachedRom?.description && !isWeakCatalogDescription(item.cachedRom.description)
                ? item.cachedRom.description
                : item.entry.description || '',
        });
      }
    }

    return out;
  }, [roms, routerSnap.games, userMeta]);

  const handleFavoriteClick = async (card: FavoriteShelfCard) => {
    if (card.rom) {
      if (card.rom.id === activeRomId) onResumeActive();
      else onPlayRom(card.rom);
      return;
    }
    if (card.networkGame && onPlayNetworkGame) {
      setLaunchingNetId(card.networkGame.id);
      try {
        await onPlayNetworkGame(card.networkGame);
      } finally {
        setLaunchingNetId(null);
      }
      return;
    }
    if (card.catalogLaunch && onLaunchCatalogGame) {
      setLaunchingNetId(card.id);
      try {
        await onLaunchCatalogGame(card.catalogLaunch);
      } finally {
        setLaunchingNetId(null);
      }
      return;
    }
    onOpenStore();
  };

  const hoverFromFavorite = (card: FavoriteShelfCard): HoveredGameInfo => ({
    id: `hover-${card.id}`,
    title: card.title,
    platform: card.platform,
    platformLabel: card.platformLabel,
    genre: card.genre,
    year: card.year,
    coverUrl: card.coverUrl,
    description: card.description,
    gameKey: getCanonicalGameKey(card.platform, card.title),
  });

  const handlePopularClick = async (card: PopularShelfCard) => {
    if (card.cachedRom) {
      if (card.cachedRom.id === activeRomId) onResumeActive();
      else onPlayRom(card.cachedRom);
      return;
    }
    if (card.networkGame && onPlayNetworkGame) {
      setLaunchingNetId(card.networkGame.id);
      try {
        await onPlayNetworkGame(card.networkGame);
      } finally {
        setLaunchingNetId(null);
      }
      return;
    }
    if (onLaunchCatalogGame) {
      setLaunchingNetId(card.id);
      try {
        await onLaunchCatalogGame({
          title: card.title,
          platform: card.platform,
          archiveSearchHint: card.title,
        });
      } finally {
        setLaunchingNetId(null);
      }
      return;
    }
    onOpenStore();
  };


  const quickNavItems = [
    {
      id: 'nav-store',
      title: 'Каталог игр',
      subtitle: 'Популярные, лучшие, поиск',
      icon: ShoppingBag,
      onClick: onOpenStore,
    },
    {
      id: 'nav-library',
      title: 'Мои игры',
      subtitle: `Кэш: ${roms.length} · USB: ${routerSnap.games.length}`,
      icon: LayoutGrid,
      onClick: onOpenLibrary,
    },
    {
      id: 'nav-gamepads',
      title: 'Геймпады',
      subtitle: gamepadCount > 0 ? `Подключено: ${gamepadCount}` : 'Настройка кнопок',
      icon: Gamepad2,
      onClick: onOpenGamepads || onOpenLibrary,
    },
    {
      id: 'nav-settings',
      title: 'Настройки',
      subtitle: 'Экран, звук, офлайн',
      icon: Settings,
      onClick: onOpenSettings || onOpenLibrary,
    },
    {
      id: 'nav-open',
      title: 'Открыть ROM',
      subtitle: 'NES, Sega, SNES, ZIP, 7Z',
      icon: FolderOpen,
      onClick: onOpenFilePicker,
    },
  ];

  return (
    <div className="relative w-full min-h-full select-none ps5-page-enter">
      {/* Full-Bleed PS5 Ambient Artwork Backdrop */}
      <div className="fixed inset-0 z-0 overflow-hidden pointer-events-none">
        <div className="absolute inset-0 ps5-ambient" />
        <img
          src={heroAmbient}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover scale-110 blur-[36px] opacity-45"
        />
        <div className="absolute right-0 top-0 bottom-0 w-full md:w-[88%] overflow-hidden opacity-95">
          <img
            src={heroAmbient}
            alt=""
            aria-hidden="true"
            className="w-full h-full object-cover object-right"
            style={{
              maskImage: 'linear-gradient(to left, rgba(0,0,0,1) 42%, rgba(0,0,0,0.45) 75%, transparent 100%)',
              WebkitMaskImage: 'linear-gradient(to left, rgba(0,0,0,1) 42%, rgba(0,0,0,0.45) 75%, transparent 100%)',
            }}
          />
        </div>
        {hoveredGame?.coverUrl && (
          <div key={hoveredGame.id} className="absolute inset-0 ps5-fade-in">
            <img
              src={hoveredGame.coverUrl}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 w-full h-full object-cover scale-110 blur-[42px] opacity-55"
            />
            <div className="absolute right-0 top-0 bottom-0 w-full md:w-[82%] overflow-hidden opacity-90">
              <img
                src={hoveredGame.coverUrl}
                alt=""
                aria-hidden="true"
                className="w-full h-full object-cover object-center scale-105"
                style={{
                  maskImage: 'linear-gradient(to left, rgba(0,0,0,1) 38%, rgba(0,0,0,0.5) 72%, transparent 100%)',
                  WebkitMaskImage: 'linear-gradient(to left, rgba(0,0,0,1) 38%, rgba(0,0,0,0.5) 72%, transparent 100%)',
                }}
              />
            </div>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-[#06080F]/94 via-[#06080F]/55 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#06080F] via-[#06080F]/25 to-[#06080F]/35" />
      </div>

      {/* Hovered game description panel */}
      {hoveredGame && (
        <div
          aria-live="polite"
          className="fixed left-4 sm:left-8 lg:left-12 bottom-6 z-20 max-w-[560px] rounded-2xl ps5-glass-strong p-4 sm:p-5 space-y-1.5 pointer-events-none ps5-fade-in"
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-white/55">
            {hoveredGame.platformLabel}
            {hoveredGame.genre ? ` · ${hoveredGame.genre}` : ''}
            {hoveredGame.year ? ` · ${hoveredGame.year}` : ''}
          </div>
          <div className="text-lg sm:text-xl font-bold text-white leading-tight">
            {hoveredGame.title}
          </div>
          <p className="text-xs sm:text-sm text-white/75 leading-relaxed line-clamp-3">
            {hoveredGame.description ||
              'Классика ретро-игр — нажмите на карточку, чтобы запустить картридж.'}
          </p>
          {hoveredShots.length > 0 && (
            <div className="flex items-center gap-1.5 pt-1">
              {hoveredShots.slice(0, 4).map((shot) => (
                <div
                  key={shot.id}
                  className="w-16 aspect-[4/3] rounded-lg overflow-hidden ring-1 ring-white/20 bg-black/50"
                >
                  <img
                    src={shot.dataUrl}
                    alt=""
                    aria-hidden="true"
                    className="w-full h-full object-cover"
                  />
                </div>
              ))}
              {hoveredShots.length > 4 && (
                <span className="text-[10px] font-mono text-white/55 tabular-nums">
                  +{hoveredShots.length - 4}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* STRUCTURED HOME SHELVES */}
      <div
        className={`relative z-10 w-full px-4 sm:px-8 lg:px-12 pt-6 sm:pt-10 pb-6 sm:pb-10 ${PAGE_STACK_CLASS}`}
        onMouseLeave={() => setHoveredGame(null)}
      >
        <PageHeader
          title="Игры"
          subtitle="Твоя приставка: недавние игры, избранное, популярные игры и быстрый доступ к разделам."
        />

        {/* 1. Recent Games Shelf */}
        <section aria-label="Недавние игры" className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className={`${SECTION_TITLE_CLASS} inline-flex items-center gap-2`}>
              <Clock className="w-4 h-4 text-sky-300" />
              <span>Недавние игры</span>
              {recentRoms.length > 0 && (
                <span className="text-xs font-mono text-white/45 font-normal tabular-nums">
                  {recentRoms.length}
                </span>
              )}
            </h2>
            <button
              type="button"
              onClick={onOpenLibrary}
              className="text-xs font-semibold text-white/65 hover:text-white inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <span>Все мои игры</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {recentRoms.length > 0 ? (
            <ShelfSlider ariaLabel="Недавние игры">
              {recentRoms.map(({ rom, meta }) => (
                <button
                  key={`recent-${rom.id}`}
                  type="button"
                  data-gp-card="true"
                  onMouseEnter={() => setHoveredGame(hoverFromRom(rom, meta))}
                  onFocus={() => setHoveredGame(hoverFromRom(rom, meta))}
                  onClick={() => (rom.id === activeRomId ? onResumeActive() : onPlayRom(rom))}
                  className="group snap-start shrink-0 w-[156px] sm:w-[170px] rounded-2xl ps5-glass hover:bg-white/[0.12] overflow-hidden text-left transition-all cursor-pointer"
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-black/40">
                    <UnifiedCoverArt
                      src={meta?.customCoverUrl || rom.coverImage || rom.screenshots?.[0]}
                      title={rom.title}
                      subtitle={rom.subtitle}
                      platform={rom.platform}
                      className="gp-card-art w-full h-full object-cover"
                    />
                    {rom.id === activeRomId && (
                      <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-white text-[#070A12] text-[10px] font-bold">
                        Сейчас
                      </span>
                    )}
                    {meta?.isFavorite && (
                      <Star className="absolute top-2 right-2 w-4 h-4 text-[#FBBF24] fill-[#FBBF24] drop-shadow" />
                    )}
                  </div>
                  <div className="p-2.5 space-y-0.5">
                    <div className="text-xs font-bold text-white truncate">{rom.title}</div>
                    <div className="text-[11px] text-white/55 truncate">
                      {PLATFORMS[rom.platform || 'nes'].shortLabel} · {formatRelativePlayTime(meta?.lastPlayedAt)}
                    </div>
                  </div>
                </button>
              ))}
            </ShelfSlider>
          ) : (
            <button
              type="button"
              onClick={onOpenLibrary}
              className="w-full sm:w-auto rounded-2xl ps5-glass hover:bg-white/[0.11] px-5 py-3.5 text-left inline-flex items-center gap-3 text-xs sm:text-sm text-white/70 hover:text-white transition-colors cursor-pointer"
            >
              <Clock className="w-4 h-4 text-sky-300/80 shrink-0" />
              <span>Запустите любую игру — она появится здесь</span>
              <ChevronRight className="w-4 h-4 shrink-0 opacity-60" />
            </button>
          )}
        </section>

        {/* 2. Favorites Shelf */}
        <section aria-label="Избранное" className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className={`${SECTION_TITLE_CLASS} inline-flex items-center gap-2`}>
              <Star className="w-4 h-4 text-[#FBBF24] fill-[#FBBF24]" />
              <span>Избранное</span>
              {favoriteCards.length > 0 && (
                <span className="text-xs font-mono text-white/45 font-normal tabular-nums">
                  {favoriteCards.length}
                </span>
              )}
            </h2>
            {favoriteCards.length > 0 && (
              <button
                type="button"
                onClick={onOpenLibrary}
                className="text-xs font-semibold text-white/65 hover:text-white inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <span>Открыть</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {favoriteCards.length > 0 ? (
            <ShelfSlider ariaLabel="Избранное">
              {favoriteCards.map((card) => {
                const isLoading = Boolean(
                  (card.networkGame && launchingNetId === card.networkGame.id) ||
                    launchingNetId === card.id
                );
                return (
                  <button
                    key={card.id}
                    type="button"
                    data-gp-card="true"
                    disabled={isLoading}
                    onMouseEnter={() => setHoveredGame(hoverFromFavorite(card))}
                    onFocus={() => setHoveredGame(hoverFromFavorite(card))}
                    onClick={() => void handleFavoriteClick(card)}
                    className="group snap-start shrink-0 w-[156px] sm:w-[170px] rounded-2xl ps5-glass hover:bg-white/[0.12] overflow-hidden text-left transition-all cursor-pointer disabled:opacity-60"
                  >
                    <div className="relative aspect-[4/3] w-full overflow-hidden bg-black/40">
                      <UnifiedCoverArt
                        src={card.coverUrl}
                        title={card.title}
                        subtitle={card.genre || card.platformLabel}
                        platform={card.platform}
                        className="gp-card-art w-full h-full object-cover"
                      />
                      {isLoading && (
                        <div className="absolute inset-0 bg-black/55 flex items-center justify-center">
                          <Loader2 className="w-5 h-5 text-white animate-spin" />
                        </div>
                      )}
                      <Star className="absolute top-2 right-2 w-4 h-4 text-[#FBBF24] fill-[#FBBF24] drop-shadow" />
                    </div>
                    <div className="p-2.5 space-y-0.5">
                      <div className="text-xs font-bold text-white truncate">{card.title}</div>
                      <div className="text-[11px] text-white/55 truncate">
                        {card.platformLabel}
                        {card.year ? ` · ${card.year}` : ''}
                      </div>
                    </div>
                  </button>
                );
              })}
            </ShelfSlider>
          ) : (
            <button
              type="button"
              onClick={onOpenStore}
              className="w-full sm:w-auto rounded-2xl ps5-glass hover:bg-white/[0.11] px-5 py-3.5 text-left inline-flex items-center gap-3 text-xs sm:text-sm text-white/70 hover:text-white transition-colors cursor-pointer"
            >
              <Star className="w-4 h-4 text-[#FBBF24]/80 shrink-0" />
              <span>Отметьте звёздочкой любимые игры — они появятся здесь</span>
              <ChevronRight className="w-4 h-4 shrink-0 opacity-60" />
            </button>
          )}
        </section>

        {/* 3. Popular Games Shelf */}
        {popularCards.length > 0 && (
          <section aria-label="Популярные игры" className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className={`${SECTION_TITLE_CLASS} inline-flex items-center gap-2`}>
                <Flame className="w-4 h-4 text-orange-400" />
                <span>Популярные</span>
              </h2>
              <button
                type="button"
                onClick={onOpenStore}
                className="text-xs font-semibold text-white/65 hover:text-white inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <span>Весь каталог</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <ShelfSlider ariaLabel="Популярные игры">
              {popularCards.map((card) => {
                const isLoading = Boolean(
                  (card.networkGame && launchingNetId === card.networkGame.id) ||
                    launchingNetId === card.id
                );
                return (
                  <button
                    key={card.id}
                    type="button"
                    data-gp-card="true"
                    disabled={isLoading}
                    onMouseEnter={() => setHoveredGame(hoverFromCard(card))}
                    onFocus={() => setHoveredGame(hoverFromCard(card))}
                    onClick={() => void handlePopularClick(card)}
                    className="group snap-start shrink-0 w-[156px] sm:w-[170px] rounded-2xl ps5-glass hover:bg-white/[0.12] overflow-hidden text-left transition-all cursor-pointer disabled:opacity-60"
                  >
                    <div className="relative aspect-[4/3] w-full overflow-hidden bg-black/40">
                      <UnifiedCoverArt
                        src={card.coverUrl}
                        title={card.title}
                        subtitle={card.genre || card.platformLabel}
                        platform={card.platform}
                        className="gp-card-art w-full h-full object-cover"
                      />
                      {isLoading && (
                        <div className="absolute inset-0 bg-black/55 flex items-center justify-center">
                          <Loader2 className="w-5 h-5 text-white animate-spin" />
                        </div>
                      )}
                      {card.popRank !== undefined && (
                        <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-black/70 text-[10px] font-mono font-bold text-white/90">
                          #{card.popRank + 1}
                        </span>
                      )}
                    </div>
                    <div className="p-2.5 space-y-0.5">
                      <div className="text-xs font-bold text-white truncate">{card.title}</div>
                      <div className="text-[11px] text-white/55 truncate">
                        {card.platformLabel} · {card.sourceLabel}
                      </div>
                    </div>
                  </button>
                );
              })}
            </ShelfSlider>
          </section>
        )}

        {/* 4. Clear Quick Navigation Grid */}
        <section aria-label="Быстрая навигация" className="space-y-3">
          <h2 className={SECTION_TITLE_CLASS}>Разделы РетроБокс</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {quickNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  className="rounded-2xl ps5-glass hover:bg-white/[0.12] p-4 text-left flex flex-col justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="w-9 h-9 rounded-full bg-white/[0.10] text-white inline-flex items-center justify-center">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-sm font-bold text-white truncate">{item.title}</div>
                    <div className="text-[11px] text-white/55 truncate">{item.subtitle}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {gamepadCount > 0 && <div className="h-10" aria-hidden="true" />}
      </div>

    </div>
  );
};
