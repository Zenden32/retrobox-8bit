import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Gamepad2,
  Home,
  Library,
  Loader2,
  Rewind,
  Settings,
  ShoppingBag,
  SlidersHorizontal,
  Star,
} from 'lucide-react';
import {
  EmulatorEngine,
  REGION_PROFILES,
  type VideoFilter,
} from './emulator/emulatorEngine';
import type { GraphicsModelConfig } from './emulator/graphicsModel';
import {
  InputManager,
  type DetectedGamepadInfo,
  type NesActionId,
} from './emulator/gamepadEngine';
import { useGamepadUiNavigation } from './emulator/gamepadUiNavigator';
import { downloadAndParseClientNetworkRom } from './emulator/networkShareClient';
import type { RomCatalogItem } from './emulator/homebrewRoms';
import { PLATFORMS, type ConsolePlatformId, type RetroArchCoreName } from './emulator/platforms';
import { RetroArchEngine } from './emulator/retroArchEngine';
import {
  isWeakCatalogDescription,
  resolveCatalogBaseline,
  translateGenreToRussian,
} from './emulator/retroCatalogDb';
import { enrichGameMetaClient, probePosterArtClient } from './emulator/clientMetaEnricher';
import { isBackendAvailable } from './emulator/runtimeMode';
import { exportProfileJson, importProfileJson } from './emulator/profileSyncStore';
import {
  applyPlaySession,
  applySetCustomCover,
  applyToggleFavorite,
  applyToggleGameCollection,
  removeCollectionFromUserMeta,
} from './emulator/userMetaModel';
import { appUrl } from './emulator/appBase';
import { RewindRingBuffer } from './emulator/rewindBuffer';
import {
  base64ToUint8,
  binaryStringToUint8,
  loadRomFromFile,
  parseUniversalRomBytes,
  type ParsedNesRom,
} from './emulator/romParser';
import {
  buildRomSourceKeys,
  getCanonicalGameKey,
  getCanonicalMetaKey,
  lookupGameMeta,
} from './emulator/catalogIdentity';
import {
  clearAllAppData,
  clearAllUserRoms,
  deleteCapturedScreenshot,
  deleteSaveState,
  deleteUserCollection,
  deleteUserRom,
  getAllGameUserMeta,
  getAllScreenshots,
  getAllUserRoms,
  getCheatsForRom,
  getSaveStatesForRom,
  getScreenshotsForRom,
  getUserCollections,
  loadBatterySram,
  putGameUserMeta,
  putSaveState,
  putUserCollection,
  saveBatterySram,
  saveCapturedScreenshot,
  saveCheatsForRom,
  upsertUserRom,
  type CapturedScreenshot,
  type GameUserMeta,
  type SaveStateSlot,
  type StoredNetworkGame,
  type UserCollection,
} from './emulator/storage';
import type { MainTab, NavItemDef } from './components/AppHeader';
import { ConsoleViewport } from './components/ConsoleViewport';
import type { GameMetaSeedInfo } from './components/library/libraryTypes';
import {
  DragDropOverlay,
  GamepadHint,
  MobileBottomNav,
  ToastNotification,
} from './components/AppOverlays';
import { OfflineIndicator } from './components/PWAControls';
import { PS5ControlCenter } from './components/PS5ControlCenter';
import { PageHeader, PAGE_SHELL_CLASS, PAGE_STACK_CLASS } from './components/PageLayout';
import { PS5HomeScreen } from './components/PS5HomeScreen';
import { PS5TopBar } from './components/PS5TopBar';
import type { CheatEntry } from './components/SaveAndCheatsPanel';
import {
  loadSavedPrefs,
  resolveVirtualSkinForPlatform,
  savePrefs,
  type EmulatorPreferences,
} from './emulator/preferences';
import { VirtualController } from './components/VirtualController';

const DatabasePanel = lazy(() =>
  import('./components/DatabasePanel').then((m) => ({ default: m.DatabasePanel }))
);
const GamepadPanel = lazy(() =>
  import('./components/GamepadPanel').then((m) => ({ default: m.GamepadPanel }))
);
const LibraryPanel = lazy(() =>
  import('./components/LibraryPanel').then((m) => ({ default: m.LibraryPanel }))
);
const SettingsPanel = lazy(() =>
  import('./components/SettingsPanel').then((m) => ({ default: m.SettingsPanel }))
);

const PanelFallback = () => (
  <div className="flex-1 flex items-center justify-center gap-2.5 py-16 text-sm text-white/65" role="status">
    <Loader2 className="w-5 h-5 animate-spin text-white" />
    <span>Загрузка раздела…</span>
  </div>
);

export default function App() {
  const [activeTab, setActiveTab] = useState<MainTab>('home');
  const [catalogSegment, setCatalogSegment] = useState<'my' | 'internet'>('internet');
  const [catalogLaunchRequest, setCatalogLaunchRequest] = useState<{
    nonce: number;
    title: string;
    platform: ConsolePlatformId;
    archiveSearchHint?: string;
  } | null>(null);
  const [prefs, setPrefs] = useState<EmulatorPreferences>(loadSavedPrefs);
  const [roms, setRoms] = useState<RomCatalogItem[]>([]);
  const [activeRom, setActiveRom] = useState<RomCatalogItem | null>(null);
  const [paused, setPaused] = useState(false);
  const [fps, setFps] = useState(0);
  const [saveSlots, setSaveSlots] = useState<SaveStateSlot[]>([]);
  const [cheats, setCheats] = useState<CheatEntry[]>([]);
  const [screenshots, setScreenshots] = useState<CapturedScreenshot[]>([]);
  const [allScreenshots, setAllScreenshots] = useState<CapturedScreenshot[]>([]);
  const [userMeta, setUserMeta] = useState<Record<string, GameUserMeta>>({});
  const [collections, setCollections] = useState<UserCollection[]>([]);
  const [rewinding, setRewinding] = useState(false);
  const [rewindCount, setRewindCount] = useState(0);
  const [rewindSpanSec, setRewindSpanSec] = useState(0);
  const [gamepads, setGamepads] = useState<DetectedGamepadInfo[]>([]);
  const [gpSelection, setGpSelection] = useState('');

  useEffect(() => {
    const onSelection = (e: Event) => {
      const label = (e as CustomEvent<{ label?: string }>).detail?.label || '';
      setGpSelection(label);
    };
    window.addEventListener('retrobox:gp-selection', onSelection);
    return () => window.removeEventListener('retrobox:gp-selection', onSelection);
  }, []);
  const [p1Pressed, setP1Pressed] = useState<Set<NesActionId>>(() => new Set());
  const [p2Pressed, setP2Pressed] = useState<Set<NesActionId>>(() => new Set());
  const [kbVersion, setKbVersion] = useState(0);
  const [toast, setToast] = useState<{ text: string; isError?: boolean } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [theaterFullscreen, setTheaterFullscreen] = useState(false);
  const [fullscreenTouchOverride, setFullscreenTouchOverride] = useState<boolean | null>(null);
  const [fsHudVisible, setFsHudVisible] = useState(true);
  const [isTouchViewport, setIsTouchViewport] = useState(false);
  const [isCompactVertical, setIsCompactVertical] = useState(false);
  const [isHandheldLandscape, setIsHandheldLandscape] = useState(false);
  const [isPortrait, setIsPortrait] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [activeBackend, setActiveBackend] = useState<'jsnes' | 'retroarch'>('jsnes');
  const [retroSessionKey, setRetroSessionKey] = useState(0);
  const [retroLaunchRequest, setRetroLaunchRequest] = useState<{
    core: RetroArchCoreName;
    rom: RomCatalogItem;
  } | null>(null);
  const [retroLoading, setRetroLoading] = useState(false);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const retroCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const engineRef = useRef<EmulatorEngine | null>(null);
  const retroEngineRef = useRef<RetroArchEngine | null>(null);
  const activeBackendRef = useRef<'jsnes' | 'retroarch'>('jsnes');
  const inputRef = useRef<InputManager | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const fsHudTimerRef = useRef<number | null>(null);
  const fsHudHoveredRef = useRef(false);
  const prefsFilterRef = useRef<VideoFilter>(prefs.filter);
  const prefsGraphicsModelRef = useRef<GraphicsModelConfig>(prefs.graphicsModel);
  const prefsMutedRef = useRef<boolean>(prefs.muted);
  const prefsSpeedRef = useRef<number>(prefs.speedMultiplier);
  const activeRomRef = useRef<RomCatalogItem | null>(activeRom);
  const prevGamepadCountRef = useRef<number>(0);
  const pausedByTabSwitchRef = useRef(false);
  const rewindBufferRef = useRef<RewindRingBuffer>(new RewindRingBuffer(60));
  const rewindTimerRef = useRef<number | null>(null);
  const rewindingRef = useRef(false);
  const wasPausedBeforeRewindRef = useRef(false);
  const cheatsRef = useRef<CheatEntry[]>([]);

  const activeTabRef = useRef(activeTab);
  const mobileDrawerOpenRef = useRef(mobileDrawerOpen);

  activeRomRef.current = activeRom;
  activeBackendRef.current = activeBackend;
  activeTabRef.current = activeTab;
  mobileDrawerOpenRef.current = mobileDrawerOpen;
  prefsFilterRef.current = prefs.filter;
  prefsGraphicsModelRef.current = prefs.graphicsModel;
  prefsMutedRef.current = prefs.muted;
  prefsSpeedRef.current = prefs.speedMultiplier;
  cheatsRef.current = cheats;
  const effectiveFullscreen = isFullscreen || theaterFullscreen;

  const applySkinForPlatform = useCallback((platform?: RomCatalogItem['platform']) => {
    const nextSkin = resolveVirtualSkinForPlatform(platform);
    setPrefs((p) => (p.virtualSkin === nextSkin ? p : { ...p, virtualSkin: nextSkin }));
  }, []);

  const resumeActiveAudio = useCallback(() => {
    void engineRef.current?.resumeAudio();
    retroEngineRef.current?.resumeAudio();
  }, []);

  const notify = useCallback((text: string, isError = false) => {
    setToast({ text, isError });
    if (toastTimerRef.current !== null) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3400);
  }, []);

  // Detect viewport dimensions for portrait, landscape handheld, and compact laptop screens
  useEffect(() => {
    const checkViewport = () => {
      const coarse = window.matchMedia('(pointer: coarse)').matches;
      const smallWidth = window.innerWidth < 900;
      const portrait = window.innerHeight >= window.innerWidth;
      const landscapePhone =
        window.innerWidth > window.innerHeight &&
        window.innerHeight <= 560 &&
        (coarse || window.innerWidth < 1024);
      setIsTouchViewport(coarse || smallWidth);
      setIsHandheldLandscape(landscapePhone);
      setIsPortrait(portrait);
      setIsCompactVertical(window.innerHeight < 780);
    };
    checkViewport();
    window.addEventListener('resize', checkViewport);
    window.addEventListener('orientationchange', checkViewport);
    return () => {
      window.removeEventListener('resize', checkViewport);
      window.removeEventListener('orientationchange', checkViewport);
    };
  }, []);

  // Initialize EmulatorEngine & InputManager once
  useEffect(() => {
    const engine = new EmulatorEngine({
      onFps: (val) => setFps(val),
      onError: (msg) => {
        const current = activeRomRef.current;
        if (
          activeBackendRef.current === 'jsnes' &&
          current &&
          (!current.platform || current.platform === 'nes')
        ) {
          engine.setPaused(true);
          setEngineError(null);
          setActiveBackend('retroarch');
          setRetroLoading(true);
          setPaused(false);
          setRetroSessionKey((k) => k + 1);
          setRetroLaunchRequest({ core: 'fceumm', rom: current });
          notify(`Переключение «${current.title}» на универсальное ядро FCEUmm...`);
          return;
        }
        setPaused(true);
        setEngineError(msg);
        notify(msg, true);
      },
      onBatteryWrite: () => {
        const current = activeRomRef.current;
        const ram = engine.exportBatteryRam();
        if (ram && current) {
          void saveBatterySram(current.id, ram);
        }
      },
    });
    engineRef.current = engine;

    const retroEngine = new RetroArchEngine();
    retroEngineRef.current = retroEngine;

    const input = new InputManager({
      onPress: (player, btn) => {
        if (activeTabRef.current !== 'play' || mobileDrawerOpenRef.current) return;
        if (activeBackendRef.current === 'retroarch') {
          retroEngine.resumeAudio();
          retroEngine.buttonDown(player, btn);
        } else {
          void engine.resumeAudio();
          engine.buttonDown(player, btn);
        }
      },
      onRelease: (player, btn) => {
        if (activeBackendRef.current === 'retroarch') {
          retroEngine.buttonUp(player, btn);
        } else {
          engine.buttonUp(player, btn);
        }
      },
      onSnapshot: (snap) => {
        setGamepads(snap.gamepads);
        setP1Pressed(snap.p1Pressed);
        setP2Pressed(snap.p2Pressed);
        if (snap.gamepads.length > prevGamepadCountRef.current) {
          const newest = snap.gamepads[snap.gamepads.length - 1];
          notify(`Подключён геймпад: ${newest.displayName} (${newest.transportLabel})`);
        }
        prevGamepadCountRef.current = snap.gamepads.length;
      },
    });
    inputRef.current = input;
    input.start();

    if (canvasRef.current) {
      engine.attachCanvas(canvasRef.current);
    }

    return () => {
      input.destroy();
      void retroEngine.exit();
      engine.destroy();
    };
  }, [notify]);

  // Re-attach jsnes canvas whenever backend switches to jsnes, and auto-pause/resume across tab navigation
  useEffect(() => {
    if (activeTab === 'play' && activeBackend === 'jsnes' && canvasRef.current && engineRef.current) {
      engineRef.current.attachCanvas(canvasRef.current);
    }
  }, [activeBackend, activeTab]);

  useEffect(() => {
    if (!activeRom) {
      pausedByTabSwitchRef.current = false;
      return;
    }
    if (activeTab !== 'play') {
      retroEngineRef.current?.releaseAllInputs();
      inputRef.current?.releaseAll();
      if (activeBackend === 'retroarch') {
        const retro = retroEngineRef.current;
        if (retro && retro.isActive() && !retro.isPaused()) {
          retro.setPaused(true);
          pausedByTabSwitchRef.current = true;
          setPaused(true);
        }
      } else {
        const engine = engineRef.current;
        if (engine && !engine.isPaused()) {
          engine.setPaused(true);
          pausedByTabSwitchRef.current = true;
          setPaused(true);
        }
      }
      return;
    }

    if (mobileDrawerOpen) return;

    const retro = retroEngineRef.current;
    const engine = engineRef.current;
    const enginePausedNow =
      activeBackend === 'retroarch'
        ? Boolean(retro && retro.isActive() && retro.isPaused())
        : Boolean(engine && engine.isPaused());
    if (pausedByTabSwitchRef.current || enginePausedNow) {
      pausedByTabSwitchRef.current = false;
      if (activeBackend === 'retroarch') {
        if (retro && retro.isActive()) {
          retro.setPaused(false);
          setPaused(false);
        }
      } else if (engine) {
        engine.setPaused(false);
        setPaused(false);
      }
    }
  }, [activeBackend, activeRom, activeTab, mobileDrawerOpen]);

  // Load user ROMs, normalized user metadata (favorites/history), and collections from IndexedDB on startup
  useEffect(() => {
    let mounted = true;
    void (async () => {
      const userRoms = await getAllUserRoms();
      if (!mounted) return;
      const mapped: RomCatalogItem[] = userRoms.map((r) => {
        const baseline = resolveCatalogBaseline({
          platform: r.platform,
          fileName: r.fileName,
          title: r.title,
          mapperName: r.mapperName,
          sizeLabel: r.sizeLabel,
          crc32: r.crc32,
        });
        const resolvedGenre = r.genre
          ? translateGenreToRussian(r.genre, r.platform)
          : baseline.genre;
        const resolvedDescription = !isWeakCatalogDescription(r.description)
          ? r.description
          : baseline.description;
        return {
          id: r.id,
          platform: r.platform,
          preferredCore: r.preferredCore,
          title: r.title,
          subtitle: r.fileName,
          genre: resolvedGenre,
          players: r.players || baseline.players,
          mapperName: r.mapperName,
          sizeLabel: r.sizeLabel,
          romBinary: r.romBinary,
          addedAt: r.addedAt,
          description: resolvedDescription,
          coverImage: r.coverImage,
          screenshots: r.screenshots,
          sourceKey: r.sourceKey,
          sourceKeys: buildRomSourceKeys(r.sourceKey, r.sourceKeys),
          canonicalKey: r.canonicalKey || getCanonicalGameKey(r.platform, r.title || r.fileName),
          year: r.year || baseline.year,
          developer: r.developer || baseline.developer,
          crc32: r.crc32,
          metaStatus: r.metaStatus,
        };
      });
      const [loadedMeta, loadedCollections] = await Promise.all([
        getAllGameUserMeta(mapped),
        getUserCollections(),
      ]);
      if (!mounted) return;
      setUserMeta(loadedMeta);
      setCollections(loadedCollections);
      setRoms(mapped);
      if (mapped.length > 0) {
        const first = mapped[0];
        setActiveRom(first);
        applySkinForPlatform(first.platform);
      }

      // Sync ROMs cached on server (.retrobox-cache) into IndexedDB only when Node.js backend is active
      if (typeof navigator !== 'undefined' && navigator.onLine && (await isBackendAvailable())) {
        try {
          const listRes = await fetch('/api/cache/list');
          if (!listRes.ok || !mounted) return;
          if (!(listRes.headers.get('content-type') || '').toLowerCase().includes('application/json')) return;
          const listData = (await listRes.json()) as {
            items?: Array<{
              cacheKey: string;
              fileName: string;
              title: string;
              platform?: string;
              crc32?: string;
              genre?: string;
              year?: string;
              developer?: string;
              players?: string;
              description?: string;
              coverUrl?: string | null;
              screenshots?: string[];
            }>;
          };
          const serverItems = listData.items || [];
          const knownKeys = new Set<string>();
          for (const r of mapped) {
            for (const sk of buildRomSourceKeys(r.sourceKey, r.sourceKeys)) knownKeys.add(sk);
          }
          const knownCrcs = new Set(mapped.map((r) => r.crc32?.toUpperCase()).filter(Boolean));

          for (const entry of serverItems.slice(0, 100)) {
            if (!mounted) break;
            const sKey = `server-cache:${entry.cacheKey}`;
            if (
              knownKeys.has(entry.cacheKey) ||
              knownKeys.has(sKey) ||
              (entry.crc32 && knownCrcs.has(entry.crc32.toUpperCase()))
            ) {
              continue;
            }
            const romRes = await fetch(`/api/cache/rom/${encodeURIComponent(entry.cacheKey)}`);
            if (!romRes.ok || !mounted) continue;
            if (!(romRes.headers.get('content-type') || '').toLowerCase().includes('application/json')) continue;
            const romData = (await romRes.json()) as { fileName?: string; base64?: string };
            if (!romData.base64) continue;
            const parsed = parseUniversalRomBytes(
              base64ToUint8(romData.base64),
              romData.fileName || entry.fileName,
              entry.platform && entry.platform !== 'other' ? (entry.platform as RomCatalogItem['platform']) : undefined
            );
            const baseline = resolveCatalogBaseline({
              platform: parsed.platform,
              fileName: parsed.fileName,
              title: entry.title || parsed.title,
              headerTitle: parsed.headerTitle,
              region: parsed.region,
              serialCode: parsed.serialCode,
              releaseYearHint: parsed.releaseYearHint,
              mapperName: parsed.mapperName,
              sizeLabel: parsed.sizeLabel,
              crc32: parsed.crc32,
            });
            const mergedSourceKeys = buildRomSourceKeys(entry.cacheKey, [sKey]);
            const canKey = getCanonicalGameKey(parsed.platform, entry.title || parsed.title || parsed.fileName);
            const finalDesc = !isWeakCatalogDescription(entry.description)
              ? entry.description
              : !isWeakCatalogDescription(parsed.extractedDescription)
                ? parsed.extractedDescription
                : baseline.description;
            const finalGenre = translateGenreToRussian(entry.genre || baseline.genre, parsed.platform);

            const savedRecord = await upsertUserRom({
              id: parsed.id,
              platform: parsed.platform,
              preferredCore: parsed.preferredCore,
              title: entry.title || parsed.title,
              fileName: parsed.fileName,
              romBinary: parsed.romBinary,
              mapperName: parsed.mapperName,
              mirroring: parsed.mirroring,
              hasBattery: parsed.hasBattery,
              sizeLabel: parsed.sizeLabel,
              description: finalDesc,
              coverImage: entry.coverUrl || parsed.extractedCoverDataUrl || undefined,
              screenshots: entry.screenshots,
              sourceKey: entry.cacheKey,
              sourceKeys: mergedSourceKeys,
              canonicalKey: canKey,
              year: entry.year || baseline.year,
              developer: entry.developer || baseline.developer,
              players: entry.players || baseline.players,
              crc32: parsed.crc32,
              genre: finalGenre,
              metaStatus: entry.coverUrl ? 'enriched' : 'basic',
              addedAt: Date.now(),
            }).catch(() => null);

            const item: RomCatalogItem = {
              id: savedRecord?.id || parsed.id,
              platform: savedRecord?.platform || parsed.platform,
              preferredCore: savedRecord?.preferredCore || parsed.preferredCore,
              title: savedRecord?.title || entry.title || parsed.title,
              subtitle: savedRecord?.fileName || parsed.fileName,
              genre: savedRecord?.genre || finalGenre,
              players: savedRecord?.players || entry.players || baseline.players,
              mapperName: savedRecord?.mapperName || parsed.mapperName,
              sizeLabel: savedRecord?.sizeLabel || parsed.sizeLabel,
              romBinary: savedRecord?.romBinary || parsed.romBinary,
              addedAt: savedRecord?.addedAt || Date.now(),
              description: savedRecord?.description || finalDesc,
              coverImage: savedRecord?.coverImage || entry.coverUrl || undefined,
              screenshots: savedRecord?.screenshots || entry.screenshots,
              sourceKey: savedRecord?.sourceKey || entry.cacheKey,
              sourceKeys: savedRecord?.sourceKeys || mergedSourceKeys,
              canonicalKey: savedRecord?.canonicalKey || canKey,
              year: savedRecord?.year || entry.year || baseline.year,
              developer: savedRecord?.developer || entry.developer || baseline.developer,
              crc32: savedRecord?.crc32 || parsed.crc32,
              metaStatus: savedRecord?.metaStatus || (entry.coverUrl ? 'enriched' : 'basic'),
            };

            mapped.push(item);
            for (const sk of item.sourceKeys || []) knownKeys.add(sk);
            if (item.crc32) knownCrcs.add(item.crc32.toUpperCase());
            if (!mounted) break;
            setRoms((prev) => {
              const filtered = prev.filter((r) => r.id !== item.id && r.canonicalKey !== item.canonicalKey);
              return [...filtered, item];
            });
            if (!activeRomRef.current) {
              setActiveRom(item);
              applySkinForPlatform(item.platform);
            }
          }
        } catch {
          // Offline or server unavailable
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, [applySkinForPlatform]);

  // Global automatic WebAudio / RetroArch SDL2 audio unlock on first user interaction anywhere
  useEffect(() => {
    const unlock = () => resumeActiveAudio();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [resumeActiveAudio]);

  // Auto-flush SRAM (both RetroArch cores & jsnes) periodically and before page unload
  useEffect(() => {
    if (!activeRom) return;
    const flushSram = () => {
      const current = activeRomRef.current;
      if (!current) return;
      if (activeBackendRef.current === 'retroarch') {
        const retro = retroEngineRef.current;
        if (retro && retro.isActive()) {
          void retro.exportSramBytes().then((bytes) => {
            if (bytes) void saveBatterySram(current.id, bytes);
          });
        }
      } else {
        const ram = engineRef.current?.exportBatteryRam();
        if (ram) {
          void saveBatterySram(current.id, ram);
        }
      }
    };
    const timer = window.setInterval(flushSram, 20000);
    const onHide = () => {
      if (document.visibilityState === 'hidden') flushSram();
    };
    window.addEventListener('pagehide', flushSram);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      flushSram();
      clearInterval(timer);
      window.removeEventListener('pagehide', flushSram);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [activeRom]);

  // Boot activeRom whenever it changes (routes seamlessly between jsnes and RetroArch WASM)
  useEffect(() => {
    const engine = engineRef.current;
    const retro = retroEngineRef.current;
    if (!engine || !retro) return;

    if (rewindTimerRef.current !== null) {
      clearInterval(rewindTimerRef.current);
      rewindTimerRef.current = null;
    }
    rewindingRef.current = false;
    setRewinding(false);
    rewindBufferRef.current.clear();
    setRewindCount(0);
    setRewindSpanSec(0);

    if (!activeRom) {
      engine.setPaused(true);
      void retro.exit();
      setRetroLaunchRequest(null);
      setRetroLoading(false);
      setActiveBackend('jsnes');
      setEngineError(null);
      setPaused(false);
      setFps(0);
      setSaveSlots([]);
      setCheats([]);
      setScreenshots([]);
      return;
    }
    let cancelled = false;

    const preferredCore = activeRom.preferredCore;
    const shouldUseRetro = Boolean(preferredCore && preferredCore !== 'jsnes');
    setEngineError(null);

    if (shouldUseRetro && preferredCore && preferredCore !== 'jsnes') {
      engine.setPaused(true);
      setActiveBackend('retroarch');
      setRetroLoading(true);
      setPaused(false);
      setCheats([]);
      setScreenshots([]);
      setRetroSessionKey((k) => k + 1);
      setRetroLaunchRequest({ core: preferredCore, rom: activeRom });
      void Promise.all([
        getSaveStatesForRom(activeRom.id),
        getCheatsForRom(activeRom.id),
        getScreenshotsForRom(activeRom.id),
      ]).then(([slots, romCheats, romShots]) => {
        if (cancelled) return;
        setSaveSlots(slots);
        setCheats(romCheats);
        setScreenshots(romShots);
        if (retro.isActive() && romCheats.length > 0) {
          retro.setCheats(romCheats);
        }
      });
      return () => {
        cancelled = true;
      };
    }

    // Standard NES/Dendy ROM via instant jsnes (including Mapper 30)
    void retro.exit();
    setRetroLaunchRequest(null);
    setRetroLoading(false);
    setActiveBackend('jsnes');

    try {
      engine.loadRom(activeRom.romBinary);
      setPaused(false);
      setCheats([]);
      setScreenshots([]);
      engine.setGameGenieCodes([]);
      void (async () => {
        const [slots, sram, romCheats, romShots] = await Promise.all([
          getSaveStatesForRom(activeRom.id),
          loadBatterySram(activeRom.id),
          getCheatsForRom(activeRom.id),
          getScreenshotsForRom(activeRom.id),
        ]);
        if (cancelled) return;
        setSaveSlots(slots);
        setCheats(romCheats);
        setScreenshots(romShots);
        if (romCheats.length > 0) {
          engine.setGameGenieCodes(romCheats);
        }
        if (sram) {
          engine.importBatteryRam(sram);
        }
      })();
    } catch {
      // Automatic fallback to universal RetroArch fceumm core for exotic NES mappers
      engine.setPaused(true);
      setActiveBackend('retroarch');
      setRetroLoading(true);
      setPaused(false);
      setRetroSessionKey((k) => k + 1);
      setRetroLaunchRequest({ core: 'fceumm', rom: activeRom });
      void Promise.all([
        getSaveStatesForRom(activeRom.id),
        getCheatsForRom(activeRom.id),
        getScreenshotsForRom(activeRom.id),
      ]).then(([slots, romCheats, romShots]) => {
        if (cancelled) return;
        setSaveSlots(slots);
        setCheats(romCheats);
        setScreenshots(romShots);
        if (retro.isActive() && romCheats.length > 0) {
          retro.setCheats(romCheats);
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [activeRom, reloadNonce]);

  // Mount & boot RetroArch WASM core once fresh canvas element is rendered
  useEffect(() => {
    const retro = retroEngineRef.current;
    const canvas = retroCanvasRef.current;
    if (!retro || !retroLaunchRequest || activeBackend !== 'retroarch' || !canvas) return;
    if (activeTab !== 'play') return;

    let cancelled = false;
    setRetroLoading(true);

    const bytes = binaryStringToUint8(retroLaunchRequest.rom.romBinary);
    const fileName =
      retroLaunchRequest.rom.subtitle ||
      retroLaunchRequest.rom.title;

    void loadBatterySram(retroLaunchRequest.rom.id)
      .then((savedSram) => {
        if (cancelled) return;
        return retro.launch({
          canvas,
          core: retroLaunchRequest.core,
          platform: retroLaunchRequest.rom.platform,
          filter: prefsFilterRef.current,
          nativeResOnly: true,
          fileName,
          romBytes: bytes,
          sramBytes: savedSram ? new Uint8Array(savedSram) : undefined,
          muted: prefsMutedRef.current,
          speedMultiplier: prefsSpeedRef.current,
          cheats: cheatsRef.current,
        });
      })
      .then(() => {
        if (cancelled) return;
        setRetroLoading(false);
        setEngineError(null);
        setPaused(false);
        setRetroLaunchRequest(null);
        retro.resumeAudio();
        if (cheatsRef.current.length > 0) {
          retro.setCheats(cheatsRef.current);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setRetroLoading(false);

        // Automatic offline fallback to bundled jsnes if RetroArch fceumm fails on a NES cartridge
        const isNesCart =
          !retroLaunchRequest.rom.platform || retroLaunchRequest.rom.platform === 'nes';
        if (isNesCart && engineRef.current) {
          try {
            setRetroLaunchRequest(null);
            setActiveBackend('jsnes');
            engineRef.current.loadRom(retroLaunchRequest.rom.romBinary);
            engineRef.current.setPaused(false);
            setEngineError(null);
            setPaused(false);
            notify(`«${retroLaunchRequest.rom.title}» запущен на встроенном офлайн-ядре Dendy`);
            return;
          } catch {
            // Fall through to error screen if mapper truly unsupported by jsnes
          }
        }

        setPaused(true);
        setRetroLaunchRequest(null);
        const msg = err instanceof Error ? err.message : 'Ошибка запуска универсального ядра';
        setEngineError(msg);
        if (/HTML|повреждён|не является образом/i.test(msg)) {
          const badId = retroLaunchRequest.rom.id;
          void deleteUserRom(badId).catch(() => {});
          setRoms((prev) => prev.filter((r) => r.id !== badId));
        }
        notify(`Не удалось запустить ядро ${retroLaunchRequest.core}: ${msg}`, true);
      });

    return () => {
      cancelled = true;
    };
  }, [activeBackend, activeTab, notify, retroLaunchRequest, retroSessionKey]);

  // Sync preferences with active engine & localStorage
  useEffect(() => {
    savePrefs(prefs);
    const engine = engineRef.current;
    if (engine) {
      engine.setRegion(prefs.region);
      engine.setSpeedMultiplier(prefs.speedMultiplier);
      engine.setVolume(prefs.volume);
      engine.setMuted(prefs.muted);
      engine.setWarmTvAudio(prefs.warmTvAudio);
      engine.setVideoFilter(prefs.filter);
      engine.setGraphicsModel(prefs.graphicsModel);
    }
    const retro = retroEngineRef.current;
    if (retro && retro.isActive()) {
      retro.setMuted(prefs.muted);
      retro.setSpeedMultiplier(prefs.speedMultiplier);
      retro.syncVideoMode(prefs.filter, activeRom?.platform, true);
    }
  }, [activeRom?.platform, prefs]);

  // Release held inputs whenever Control Center opens so characters don't keep running
  useEffect(() => {
    if (mobileDrawerOpen) {
      retroEngineRef.current?.releaseAllInputs();
      inputRef.current?.releaseAll();
    }
  }, [mobileDrawerOpen]);

  // Sync active console platform with InputManager so physical gamepad profiles adapt automatically
  useEffect(() => {
    inputRef.current?.setPlatform(activeRom?.platform ?? 'nes');
  }, [activeRom?.platform]);

  const updatePrefs = useCallback((patch: Partial<EmulatorPreferences>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleTogglePause = useCallback(() => {
    if (activeBackend === 'retroarch') {
      const retro = retroEngineRef.current;
      if (!retro || !retro.isActive()) return;
      const next = !retro.isPaused();
      retro.setPaused(next);
      setPaused(next);
      return;
    }
    const engine = engineRef.current;
    if (!engine) return;
    const next = !engine.isPaused();
    engine.setPaused(next);
    setPaused(next);
  }, [activeBackend]);

  const handleCloseControlCenter = useCallback(() => {
    setMobileDrawerOpen(false);
    if (activeBackend === 'retroarch') {
      const retro = retroEngineRef.current;
      if (retro && retro.isActive() && retro.isPaused()) {
        retro.setPaused(false);
        setPaused(false);
      }
    } else {
      const engine = engineRef.current;
      if (engine && engine.isPaused()) {
        engine.setPaused(false);
        setPaused(false);
      }
    }
  }, [activeBackend]);

  const stopRewind = useCallback(() => {
    if (rewindTimerRef.current !== null) {
      clearInterval(rewindTimerRef.current);
      rewindTimerRef.current = null;
    }
    if (!rewindingRef.current) return;
    rewindingRef.current = false;
    setRewinding(false);

    if (!wasPausedBeforeRewindRef.current) {
      if (activeBackendRef.current === 'retroarch') {
        retroEngineRef.current?.setPaused(false);
      } else {
        engineRef.current?.setPaused(false);
      }
      setPaused(false);
    }
  }, []);

  const startRewind = useCallback(() => {
    if (rewindingRef.current || !activeRomRef.current || retroLoading) return;
    const buf = rewindBufferRef.current;
    if (buf.length === 0) return;

    wasPausedBeforeRewindRef.current = paused;
    rewindingRef.current = true;
    setRewinding(true);

    if (activeBackendRef.current === 'retroarch') {
      retroEngineRef.current?.setPaused(true);
    } else {
      engineRef.current?.setPaused(true);
    }
    setPaused(true);

    const stepBack = () => {
      const snap = buf.pop();
      setRewindCount(buf.length);
      setRewindSpanSec(buf.getSpanSeconds());
      if (!snap) {
        stopRewind();
        return;
      }
      if (snap.kind === 'jsnes') {
        engineRef.current?.importRewindSnapshot(snap);
      } else {
        void retroEngineRef.current?.importRewindState(snap.blob);
      }
    };

    stepBack();
    rewindTimerRef.current = window.setInterval(stepBack, 140);
  }, [paused, retroLoading, stopRewind]);

  // Continuous background snapshot capture for Time Rewind
  useEffect(() => {
    if (!activeRom || activeTab !== 'play' || paused || rewinding || retroLoading || engineError) {
      return;
    }
    const intervalMs = activeBackend === 'jsnes' ? 550 : 800;
    let inFlight = false;

    const timer = window.setInterval(() => {
      if (rewindingRef.current || inFlight) return;
      const buf = rewindBufferRef.current;
      if (activeBackend === 'jsnes') {
        const snap = engineRef.current?.exportRewindSnapshot();
        if (snap) {
          buf.push({ kind: 'jsnes', capturedAt: Date.now(), ...snap });
          setRewindCount(buf.length);
          setRewindSpanSec(buf.getSpanSeconds());
        }
      } else {
        const retro = retroEngineRef.current;
        if (!retro || !retro.isActive()) return;
        inFlight = true;
        void retro
          .exportRewindState()
          .then((blob) => {
            if (blob && !rewindingRef.current) {
              buf.push({ kind: 'retroarch', capturedAt: Date.now(), blob });
              setRewindCount(buf.length);
              setRewindSpanSec(buf.getSpanSeconds());
            }
          })
          .finally(() => {
            inFlight = false;
          });
      }
    }, intervalMs);

    return () => clearInterval(timer);
  }, [activeBackend, activeRom, activeTab, engineError, paused, retroLoading, rewinding]);

  const handleReset = useCallback(() => {
    stopRewind();
    rewindBufferRef.current.clear();
    setRewindCount(0);
    setRewindSpanSec(0);
    if (activeBackend === 'retroarch') {
      const retro = retroEngineRef.current;
      if (!retro || !retro.isActive()) return;
      retro.resetConsole();
      setPaused(false);
      notify('Приставка перезагружена');
      return;
    }
    const engine = engineRef.current;
    if (!engine) return;
    void engine.resumeAudio();
    engine.resetConsole();
    setPaused(false);
    notify('Приставка перезагружена');
  }, [activeBackend, notify, stopRewind]);

  const handleSaveSlot = useCallback(
    async (slotIndex: number) => {
      if (!activeRom) return;
      if (activeBackend === 'retroarch') {
        const retro = retroEngineRef.current;
        if (!retro || !retro.isActive()) return;
        try {
          const saved = await retro.exportSaveState();
          if (!saved) return;
          const slot: SaveStateSlot = {
            key: `${activeRom.id}:slot:${slotIndex}`,
            romId: activeRom.id,
            slotIndex,
            updatedAt: Date.now(),
            screenshotDataUrl: saved.screenshotDataUrl,
            consoleRegion: activeRom.platform ? PLATFORMS[activeRom.platform].badge : 'RetroArch',
            stateJson: { retroarchBase64: saved.base64 },
          };
          await putSaveState(slot);
          const updated = await getSaveStatesForRom(activeRom.id);
          setSaveSlots(updated);
          notify(`Игра сохранена в слот ${slotIndex}`);
        } catch {
          notify('Это ядро пока не поддерживает сохранение состояния', true);
        }
        return;
      }

      const engine = engineRef.current;
      if (!engine) return;
      const stateJson = engine.exportSaveState();
      if (!stateJson) return;
      const slot: SaveStateSlot = {
        key: `${activeRom.id}:slot:${slotIndex}`,
        romId: activeRom.id,
        slotIndex,
        updatedAt: Date.now(),
        screenshotDataUrl: engine.captureScreenshotDataUrl(),
        consoleRegion: REGION_PROFILES[prefs.region].shortLabel,
        stateJson,
      };
      await putSaveState(slot);
      const updated = await getSaveStatesForRom(activeRom.id);
      setSaveSlots(updated);
      notify(`Игра сохранена в слот ${slotIndex}`);
    },
    [activeBackend, activeRom, notify, prefs.region]
  );

  const handleLoadSlot = useCallback(
    async (slotIndex: number) => {
      const target = saveSlots.find((s) => s.slotIndex === slotIndex);
      if (!target) {
        notify(`Слот ${slotIndex} пуст`, true);
        return;
      }
      if (activeBackend === 'retroarch') {
        const retro = retroEngineRef.current;
        if (!retro || !retro.isActive()) return;
        try {
          await retro.importSaveState(target.stateJson);
          setPaused(false);
          notify(`Загружено сохранение из слота ${slotIndex}`);
        } catch {
          notify('Не удалось загрузить сохранение', true);
        }
        return;
      }

      const engine = engineRef.current;
      if (!engine) return;
      try {
        await engine.resumeAudio();
        engine.importSaveState(target.stateJson);
        engine.setPaused(false);
        setPaused(false);
        notify(`Загружено сохранение из слота ${slotIndex}`);
      } catch {
        notify('Не удалось загрузить сохранение', true);
      }
    },
    [activeBackend, notify, saveSlots]
  );

  const handleDeleteSlot = useCallback(
    async (slotIndex: number) => {
      if (!activeRom) return;
      await deleteSaveState(activeRom.id, slotIndex);
      const updated = await getSaveStatesForRom(activeRom.id);
      setSaveSlots(updated);
      notify(`Слот ${slotIndex} очищен`);
    },
    [activeRom, notify]
  );

  // Hotkeys: F5 (Quick Save), F8 (Quick Load), Backspace (Hold-to-Rewind)
  useEffect(() => {
    const isEditable = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F5') {
        e.preventDefault();
        void handleSaveSlot(1);
      } else if (e.key === 'F8') {
        e.preventDefault();
        void handleLoadSlot(1);
      } else if (e.key === 'Backspace' && activeTab === 'play' && !isEditable(e.target)) {
        e.preventDefault();
        if (!e.repeat) {
          startRewind();
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Backspace') {
        stopRewind();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', stopRewind);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', stopRewind);
    };
  }, [activeTab, handleLoadSlot, handleSaveSlot, startRewind, stopRewind]);

  const recordPlaySession = useCallback(
    (rom: RomCatalogItem) => {
      setUserMeta((prev) => {
        const { nextMap, nextItem } = applyPlaySession(prev, rom);
        void putGameUserMeta(nextItem).catch(() => {});
        return nextMap;
      });
    },
    []
  );

  const handleToggleFavorite = useCallback(
    (rawGameKey: string, info: GameMetaSeedInfo) => {
      setUserMeta((prev) => {
        const result = applyToggleFavorite(prev, rawGameKey, info);
        void putGameUserMeta(result.nextItem).catch(() => {});
        notify(result.isFavorite ? 'Добавлено в избранное' : 'Убрано из избранного');
        return result.nextMap;
      });
    },
    [notify]
  );

  const activeRomIsFavorite = useMemo(
    () => (activeRom ? Boolean(lookupGameMeta(userMeta, activeRom)?.isFavorite) : false),
    [activeRom, userMeta]
  );

  const handleToggleActiveRomFavorite = useCallback(() => {
    if (!activeRom) return;
    handleToggleFavorite(getCanonicalMetaKey(activeRom.platform, activeRom.title || activeRom.subtitle), {
      title: activeRom.title,
      platform: activeRom.platform,
      genre: activeRom.genre,
      coverUrl: activeRom.coverImage,
    });
  }, [activeRom, handleToggleFavorite]);

  const handleToggleGameCollection = useCallback(
    (rawGameKey: string, collectionId: string, info: GameMetaSeedInfo) => {
      setUserMeta((prev) => {
        const result = applyToggleGameCollection(prev, rawGameKey, collectionId, info);
        void putGameUserMeta(result.nextItem).catch(() => {});
        return result.nextMap;
      });
    },
    []
  );

  const handleCreateCollection = useCallback(
    (name: string) => {
      const clean = name.trim();
      if (!clean) return;
      const col: UserCollection = {
        id: `col-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: clean,
        createdAt: Date.now(),
      };
      setCollections((prev) => [...prev, col]);
      void putUserCollection(col).catch(() => {});
      notify(`Коллекция «${clean}» создана`);
    },
    [notify]
  );

  const handleDeleteCollection = useCallback(
    (id: string) => {
      setCollections((prev) => prev.filter((c) => c.id !== id));
      void deleteUserCollection(id).catch(() => {});
      setUserMeta((prev) => {
        const { nextMap, updated } = removeCollectionFromUserMeta(prev, id);
        for (const item of updated) void putGameUserMeta(item).catch(() => {});
        return nextMap;
      });
      notify('Коллекция удалена');
    },
    [notify]
  );

  const enrichRomInBackground = useCallback(
    async (item: RomCatalogItem, headerTitle?: string): Promise<RomCatalogItem | null> => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
      const plat = item.platform || 'nes';
      try {
        const qs = new URLSearchParams({
          platform: plat,
          fileName: item.subtitle || `${item.title}.${plat}`,
          title: item.title,
          ...(headerTitle ? { headerTitle } : {}),
          ...(item.crc32 ? { crc32: item.crc32 } : {}),
          ...(item.mapperName ? { mapperName: item.mapperName } : {}),
        });
        type EnrichedMetaResult = {
          title?: string;
          canonicalTitle?: string;
          description?: string;
          developer?: string;
          year?: string;
          genre?: string;
          players?: string;
          coverUrl?: string | null;
          screenshots?: string[];
        };
        let serverMeta: EnrichedMetaResult | null = null;
        if (await isBackendAvailable()) {
          try {
            const res = await fetch(`/api/internet/enrich-meta?${qs.toString()}`, {
              signal: AbortSignal.timeout(6000),
            });
            if (res.ok && (res.headers.get('content-type') || '').toLowerCase().includes('application/json')) {
              serverMeta = (await res.json()) as EnrichedMetaResult;
            }
          } catch {
            // Static hosting (Keenetic) or offline backend: fall back to client-side poster enrichment
          }
        }
        let enriched: EnrichedMetaResult;
        if (serverMeta) {
          enriched = serverMeta;
          if (!enriched.coverUrl && navigator.onLine) {
            const probed = await probePosterArtClient({
              platform: plat,
              fileName: item.subtitle || `${item.title}.${plat}`,
              title: enriched.canonicalTitle || enriched.title || item.title,
            });
            if (probed.coverUrl) {
              enriched = {
                ...enriched,
                coverUrl: probed.coverUrl,
                screenshots: [...new Set([...(probed.screenshots || []), ...(enriched.screenshots || [])])],
                description:
                  enriched.description && !isWeakCatalogDescription(enriched.description)
                    ? enriched.description
                    : probed.description || enriched.description,
              };
            }
          }
        } else {
          enriched = await enrichGameMetaClient({
            platform: plat,
            fileName: item.subtitle || `${item.title}.${plat}`,
            title: item.title,
            headerTitle,
            crc32: item.crc32,
            sizeLabel: item.sizeLabel,
            onlineArt: navigator.onLine,
          });
        }

        const mergedShots = [
          ...new Set([...(enriched.screenshots || []), ...(item.screenshots || [])]),
        ].slice(0, 5);
        const nextCover = enriched.coverUrl || item.coverImage || mergedShots[0];
        const nextDesc =
          enriched.description && !isWeakCatalogDescription(enriched.description)
            ? enriched.description
            : item.description;
        const nextGenre = translateGenreToRussian(enriched.genre || item.genre, plat);
        const nextYear = enriched.year || item.year;
        const nextDeveloper = enriched.developer || item.developer;
        const nextPlayers = enriched.players || item.players || '1–2 игрока';
        const hasRealCover = Boolean(nextCover);
        const hasRealDesc = Boolean(nextDesc && !isWeakCatalogDescription(nextDesc));

        const updated: RomCatalogItem = {
          ...item,
          coverImage: nextCover,
          screenshots: mergedShots.length > 0 ? mergedShots : undefined,
          description: nextDesc,
          genre: nextGenre,
          year: nextYear,
          developer: nextDeveloper,
          players: nextPlayers,
          metaStatus: hasRealCover && hasRealDesc ? 'enriched' : 'basic',
        };

        await upsertUserRom({
          id: updated.id,
          platform: updated.platform,
          preferredCore: updated.preferredCore,
          title: updated.title,
          fileName: updated.subtitle,
          romBinary: updated.romBinary,
          mapperName: updated.mapperName,
          mirroring: plat.toUpperCase(),
          hasBattery: true,
          sizeLabel: updated.sizeLabel,
          description: updated.description,
          coverImage: updated.coverImage,
          screenshots: updated.screenshots,
          sourceKey: updated.sourceKey,
          sourceKeys: updated.sourceKeys,
          canonicalKey: updated.canonicalKey,
          year: updated.year,
          developer: updated.developer,
          genre: updated.genre,
          players: updated.players,
          crc32: updated.crc32,
          metaStatus: 'enriched',
          addedAt: updated.addedAt,
        }).catch(() => {});

        setRoms((prev) => prev.map((r) => (r.id === updated.id ? { ...r, ...updated } : r)));
        setActiveRom((prev) => (prev && prev.id === updated.id ? { ...prev, ...updated } : prev));
        return updated;
      } catch {
        return null;
      }
    },
    []
  );

  const handleEnrichSavedRom = useCallback(
    async (romId: string, silent = false) => {
      const target = roms.find((r) => r.id === romId);
      if (!target) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (!silent) {
          notify('Подбор обложек из сети доступен при подключении к интернету.', true);
        }
        return;
      }
      const updated = await enrichRomInBackground(target);
      if (!silent) {
        if (updated?.coverImage) {
          notify(`Обновлены обложка и описание для «${updated.title}»`);
        } else if (updated) {
          notify(`Описание обновлено для «${updated.title}», но постер не найден`);
        } else {
          notify(`Не удалось загрузить обложку из сети для «${target.title}»`, true);
        }
      }
    },
    [enrichRomInBackground, notify, roms]
  );

  const handleBatchEnrichSavedRoms = useCallback(
    async (romIds: string[]): Promise<number> => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        notify('Пакетный подбор обложек доступен при подключении к сети.', true);
        return 0;
      }
      const targets = romIds
        .map((id) => roms.find((r) => r.id === id))
        .filter((r): r is RomCatalogItem => Boolean(r))
        .slice(0, 24);
      let updatedCount = 0;
      let cursor = 0;
      const worker = async () => {
        while (cursor < targets.length) {
          const idx = cursor++;
          const res = await enrichRomInBackground(targets[idx]);
          if (res) updatedCount++;
        }
      };
      await Promise.all(Array.from({ length: 3 }, () => worker()));
      notify(`Каталогизировано игр в кэше: ${updatedCount}`);
      return updatedCount;
    },
    [enrichRomInBackground, notify, roms]
  );

  // Handle ROM file loading (NES, Sega MD/SMS, SNES, GB/GBC/GBA, ZIP, 7Z)
  const handleFilesSelected = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) return;
      const fileList = Array.from(files);
      const uploadedItems: RomCatalogItem[] = [];
      const headerHints = new Map<string, string>();
      let firstError: string | null = null;
      let quotaWarned = false;

      for (const file of fileList) {
        try {
          const parsed = await loadRomFromFile(file);
          const canKey = getCanonicalGameKey(parsed.platform, parsed.title || parsed.fileName);
          const baseline = resolveCatalogBaseline({
            platform: parsed.platform,
            fileName: parsed.fileName,
            title: parsed.title,
            headerTitle: parsed.headerTitle,
            region: parsed.region,
            serialCode: parsed.serialCode,
            releaseYearHint: parsed.releaseYearHint,
            mapperName: parsed.mapperName,
            sizeLabel: parsed.sizeLabel,
            crc32: parsed.crc32,
          });
          const resolvedDescription =
            parsed.extractedDescription && !isWeakCatalogDescription(parsed.extractedDescription)
              ? parsed.extractedDescription
              : baseline.description;

          let mergedRecord: Awaited<ReturnType<typeof upsertUserRom>> | null = null;
          try {
            mergedRecord = await upsertUserRom({
              id: parsed.id,
              platform: parsed.platform,
              preferredCore: parsed.preferredCore,
              title: parsed.title,
              fileName: parsed.fileName,
              romBinary: parsed.romBinary,
              mapperName: parsed.mapperName,
              mirroring: parsed.mirroring,
              hasBattery: parsed.hasBattery,
              sizeLabel: parsed.sizeLabel,
              addedAt: Date.now(),
              description: resolvedDescription,
              coverImage: parsed.extractedCoverDataUrl,
              crc32: parsed.crc32,
              genre: baseline.genre,
              year: baseline.year,
              developer: baseline.developer,
              players: baseline.players,
              metaStatus: 'basic',
              canonicalKey: canKey,
            });
          } catch {
            quotaWarned = true;
          }
          const item: RomCatalogItem = {
            id: mergedRecord?.id || parsed.id,
            platform: mergedRecord?.platform || parsed.platform,
            preferredCore: mergedRecord?.preferredCore || parsed.preferredCore,
            title: mergedRecord?.title || parsed.title,
            subtitle: mergedRecord?.fileName || parsed.fileName,
            genre: mergedRecord?.genre || baseline.genre,
            players: mergedRecord?.players || baseline.players,
            mapperName: mergedRecord?.mapperName || parsed.mapperName,
            sizeLabel: mergedRecord?.sizeLabel || parsed.sizeLabel,
            romBinary: parsed.romBinary,
            addedAt: mergedRecord?.addedAt || Date.now(),
            description: mergedRecord?.description || resolvedDescription,
            coverImage: mergedRecord?.coverImage || parsed.extractedCoverDataUrl,
            screenshots: mergedRecord?.screenshots,
            sourceKey: mergedRecord?.sourceKey,
            sourceKeys: mergedRecord?.sourceKeys,
            canonicalKey: mergedRecord?.canonicalKey || canKey,
            year: mergedRecord?.year || baseline.year,
            developer: mergedRecord?.developer || baseline.developer,
            crc32: parsed.crc32,
            metaStatus: mergedRecord?.metaStatus || 'basic',
          };
          uploadedItems.push(item);
          if (parsed.headerTitle) headerHints.set(item.id, parsed.headerTitle);
        } catch (err) {
          if (!firstError) {
            firstError = err instanceof Error ? err.message : 'Ошибка чтения файла ROM';
          }
        }
      }

      if (uploadedItems.length === 0) {
        if (firstError) notify(firstError, true);
        return;
      }

      setRoms((prev) => {
        const uploadedIds = new Set(uploadedItems.map((u) => u.id));
        const uploadedCans = new Set(uploadedItems.map((u) => u.canonicalKey));
        const filtered = prev.filter(
          (r) => !uploadedIds.has(r.id) && !uploadedCans.has(r.canonicalKey)
        );
        return [...uploadedItems, ...filtered];
      });

      const first = uploadedItems[0];
      recordPlaySession(first);
      applySkinForPlatform(first.platform);
      setActiveRom(first);
      setActiveTab('play');
      resumeActiveAudio();

      if (quotaWarned) {
        notify('Игра запущена (локальное кэширование части файлов пропущено из-за лимита памяти браузера)');
      } else if (uploadedItems.length > 1) {
        notify(`Каталогизировано ROM: ${uploadedItems.length}. Запущен «${first.title}»`);
      } else {
        notify(`Запущен картридж «${first.title}» (${PLATFORMS[first.platform || 'nes'].shortLabel})`);
      }

      // Enrich uploaded ROMs with boxart & detailed Russian info in background
      for (const upItem of uploadedItems.slice(0, 12)) {
        void enrichRomInBackground(upItem, headerHints.get(upItem.id));
      }
    },
    [applySkinForPlatform, enrichRomInBackground, notify, recordPlaySession, resumeActiveAudio]
  );

  const handleInstallAndPlayRemote = useCallback(
    async (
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
    ) => {
      const displayTitle = meta.title.trim() || parsed.title;
      const baseline = resolveCatalogBaseline({
        platform: parsed.platform,
        fileName: parsed.fileName,
        title: displayTitle,
        headerTitle: parsed.headerTitle,
        region: parsed.region,
        serialCode: parsed.serialCode,
        releaseYearHint: parsed.releaseYearHint,
        mapperName: parsed.mapperName,
        sizeLabel: parsed.sizeLabel,
        crc32: parsed.crc32,
      });
      const resolvedGenre = translateGenreToRussian(meta.genre?.trim() || baseline.genre, parsed.platform);
      const resolvedDescription = !isWeakCatalogDescription(meta.description)
        ? meta.description
        : !isWeakCatalogDescription(parsed.extractedDescription)
          ? parsed.extractedDescription
          : baseline.description;
      const canKey = getCanonicalGameKey(parsed.platform, displayTitle || parsed.fileName);
      const extraKeys =
        meta.sourceKey && !meta.sourceKey.includes(':')
          ? [`server-cache:${meta.sourceKey}`]
          : undefined;
      const initialKeys = buildRomSourceKeys(meta.sourceKey, undefined, extraKeys);

      let mergedRecord: Awaited<ReturnType<typeof upsertUserRom>> | null = null;
      try {
        mergedRecord = await upsertUserRom({
          id: parsed.id,
          platform: parsed.platform,
          preferredCore: parsed.preferredCore,
          title: displayTitle,
          fileName: parsed.fileName,
          romBinary: parsed.romBinary,
          mapperName: parsed.mapperName,
          mirroring: parsed.mirroring,
          hasBattery: parsed.hasBattery,
          sizeLabel: parsed.sizeLabel,
          addedAt: Date.now(),
          description: resolvedDescription,
          coverImage: meta.coverImage || parsed.extractedCoverDataUrl,
          screenshots: meta.screenshots,
          sourceKey: meta.sourceKey,
          sourceKeys: initialKeys,
          canonicalKey: canKey,
          year: meta.year || baseline.year,
          developer: meta.developer || baseline.developer,
          players: baseline.players,
          crc32: parsed.crc32,
          genre: resolvedGenre,
          metaStatus: meta.coverImage ? 'enriched' : 'basic',
        });
      } catch {
        // Quota exceeded on very large GBA/SNES ROM — still launch immediately in memory
      }

      const item: RomCatalogItem = {
        id: mergedRecord?.id || parsed.id,
        platform: mergedRecord?.platform || parsed.platform,
        preferredCore: mergedRecord?.preferredCore || parsed.preferredCore,
        title: mergedRecord?.title || displayTitle,
        subtitle: mergedRecord?.fileName || parsed.fileName,
        genre: mergedRecord?.genre || resolvedGenre,
        players: mergedRecord?.players || baseline.players,
        mapperName: mergedRecord?.mapperName || parsed.mapperName,
        sizeLabel: mergedRecord?.sizeLabel || parsed.sizeLabel,
        romBinary: parsed.romBinary,
        addedAt: mergedRecord?.addedAt || Date.now(),
        description: mergedRecord?.description || resolvedDescription,
        coverImage: mergedRecord?.coverImage || meta.coverImage || parsed.extractedCoverDataUrl,
        screenshots: mergedRecord?.screenshots || meta.screenshots,
        sourceKey: mergedRecord?.sourceKey || meta.sourceKey,
        sourceKeys: mergedRecord?.sourceKeys || initialKeys,
        canonicalKey: mergedRecord?.canonicalKey || canKey,
        year: mergedRecord?.year || meta.year || baseline.year,
        developer: mergedRecord?.developer || meta.developer || baseline.developer,
        crc32: parsed.crc32,
        metaStatus: mergedRecord?.metaStatus || (meta.coverImage ? 'enriched' : 'basic'),
      };
      setRoms((prev) => {
        const withoutDup = prev.filter((r) => r.id !== item.id && r.canonicalKey !== item.canonicalKey);
        return [item, ...withoutDup];
      });
      recordPlaySession(item);
      applySkinForPlatform(parsed.platform);
      setActiveRom(item);
      setActiveTab('play');
      resumeActiveAudio();
      notify(`Загружен и запущен «${displayTitle}» (${parsed.platformLabel})`);
      if (!item.coverImage) {
        void enrichRomInBackground(item, parsed.headerTitle);
      }
    },
    [applySkinForPlatform, enrichRomInBackground, notify, recordPlaySession, resumeActiveAudio]
  );

  const handleClearBrowserCache = useCallback(async () => {
    await clearAllUserRoms();
    setRoms([]);
    setActiveRom(null);
    engineRef.current?.setPaused(true);
    void retroEngineRef.current?.exit();
    notify('Кэш игр в браузере очищен');
  }, [notify]);

  const handleClearAllData = useCallback(async () => {
    engineRef.current?.setPaused(true);
    void retroEngineRef.current?.exit();
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine && (await isBackendAvailable())) {
        await fetch('/api/cache/clear', { method: 'POST' }).catch(() => {});
      }
    } catch {
      // Серверный кэш недоступен
    }
    await clearAllAppData();
    notify('Все данные очищены, перезагрузка…');
    window.setTimeout(() => window.location.reload(), 500);
  }, [notify]);

  const handleExportProfile = useCallback(async () => {
    const { json, fileName } = await exportProfileJson(prefs);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('Профиль сохранён в файл');
  }, [notify, prefs]);

  const handleImportProfile = useCallback(
    async (file: File): Promise<{ ok: boolean; error?: string; message?: string }> => {
      try {
        const text = await file.text();
        const outcome = await importProfileJson(text);
        if (!outcome.ok) {
          notify(outcome.error, true);
          return { ok: false, error: outcome.error };
        }
        const { result } = outcome;
        setUserMeta(result.userMeta);
        setCollections(result.collections);
        setAllScreenshots(result.screenshots);
        const active = activeRomRef.current;
        if (active) {
          const activeKey = getCanonicalMetaKey(active.platform, active.title || active.subtitle);
          setScreenshots(
            result.screenshots.filter((shot) => shot.romId === active.id || shot.gameKey === activeKey)
          );
          const [slots, activeCheats] = await Promise.all([
            getSaveStatesForRom(active.id),
            getCheatsForRom(active.id),
          ]);
          setSaveSlots(slots);
          setCheats(activeCheats);
        } else {
          setScreenshots([]);
        }
        if (result.prefs) setPrefs(result.prefs);
        const parts = [
          result.stats.metaAdded > 0 ? `новых игр: ${result.stats.metaAdded}` : '',
          result.stats.metaUpdated > 0 ? `обновлено: ${result.stats.metaUpdated}` : '',
          result.stats.collectionsAdded > 0 ? `коллекций: ${result.stats.collectionsAdded}` : '',
          result.stats.screenshotsAdded > 0 ? `скриншотов: ${result.stats.screenshotsAdded}` : '',
          result.stats.saveStatesUpdated > 0 ? `сохранений: ${result.stats.saveStatesUpdated}` : '',
        ].filter(Boolean);
        const message =
          parts.length > 0
            ? `Профиль импортирован (${parts.join(', ')})`
            : 'Профиль импортирован, изменений нет';
        notify(message);
        return { ok: true, message };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Не удалось импортировать профиль';
        notify(message, true);
        return { ok: false, error: message };
      }
    },
    [notify]
  );

  const handleDeleteRom = useCallback(
    async (romId: string) => {
      const target = roms.find((r) => r.id === romId);
      await deleteUserRom(romId);
      if (target && typeof navigator !== 'undefined' && navigator.onLine && (await isBackendAvailable())) {
        const cacheCandidates = buildRomSourceKeys(target.sourceKey, target.sourceKeys)
          .map((k) => (k.startsWith('server-cache:') ? k.slice('server-cache:'.length) : k))
          .filter((k) => /^[a-f0-9]{16,32}$/i.test(k));
        for (const ck of new Set(cacheCandidates)) {
          void fetch(`/api/cache/rom/${encodeURIComponent(ck)}`, { method: 'DELETE' }).catch(() => {});
        }
      }
      const deletingActive = activeRomRef.current?.id === romId;
      setRoms((prev) => {
        const next = prev.filter((r) => r.id !== romId);
        if (deletingActive) {
          setActiveRom(next[0] ?? null);
        }
        return next;
      });
      notify('Картридж удалён из кэша');
    },
    [notify, roms]
  );

  const handleScreenshot = useCallback(async () => {
    if (!activeRom) return;
    let url = '';
    if (activeBackend === 'retroarch') {
      url = (await retroEngineRef.current?.captureScreenshotDataUrl()) || '';
    } else {
      url = engineRef.current?.captureScreenshotDataUrl() || '';
    }
    if (!url) {
      notify('Не удалось сделать скриншот', true);
      return;
    }
    const shot: CapturedScreenshot = {
      id: `shot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      romId: activeRom.id,
      gameKey: getCanonicalMetaKey(activeRom.platform, activeRom.title || activeRom.subtitle),
      title: activeRom.title,
      platform: activeRom.platform || 'nes',
      createdAt: Date.now(),
      dataUrl: url,
    };
    try {
      await saveCapturedScreenshot(shot);
      setScreenshots((prev) => [shot, ...prev]);
      setAllScreenshots((prev) => [shot, ...prev]);
      notify('Скриншот добавлен в галерею и описание игры');
    } catch {
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activeRom.title.replace(/\s+/g, '_')}.png`;
      a.click();
      notify('Скриншот сохранён как файл');
    }
  }, [activeBackend, activeRom, notify]);

  const handleDeleteScreenshot = useCallback(
    async (id: string) => {
      await deleteCapturedScreenshot(id);
      setScreenshots((prev) => prev.filter((s) => s.id !== id));
      setAllScreenshots((prev) => prev.filter((s) => s.id !== id));
      notify('Скриншот удалён');
    },
    [notify]
  );

  const handleSetCustomCover = useCallback(
    (rawGameKey: string, info: GameMetaSeedInfo, coverUrl: string | null) => {
      setUserMeta((prev) => {
        const result = applySetCustomCover(prev, rawGameKey, info, coverUrl);
        void putGameUserMeta(result.nextItem).catch(() => {});
        notify(coverUrl ? 'Постер назначен' : 'Постер сброшен');
        return result.nextMap;
      });
    },
    [notify]
  );

  const handleSetPosterFromScreenshot = useCallback(
    (shot: CapturedScreenshot) => {
      if (!activeRom) return;
      const plat = activeRom.platform || 'nes';
      handleSetCustomCover(
        getCanonicalMetaKey(plat, activeRom.title || activeRom.subtitle),
        {
          title: activeRom.title,
          platform: plat,
          genre: activeRom.genre,
          coverUrl: activeRom.coverImage,
        },
        shot.dataUrl
      );
    },
    [activeRom, handleSetCustomCover]
  );

  useEffect(() => {
    void getAllScreenshots()
      .then((list) => setAllScreenshots(list))
      .catch(() => {});
  }, []);

  const wakeFullscreenHud = useCallback(() => {
    setFsHudVisible(true);
    if (fsHudTimerRef.current !== null) {
      clearTimeout(fsHudTimerRef.current);
      fsHudTimerRef.current = null;
    }
    if (!fsHudHoveredRef.current) {
      fsHudTimerRef.current = window.setTimeout(() => {
        if (!fsHudHoveredRef.current) {
          setFsHudVisible(false);
        }
      }, 2400);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'play' && activeRom) {
      wakeFullscreenHud();
    }
  }, [activeTab, activeRom, wakeFullscreenHud]);

  const unlockScreenOrientation = useCallback(() => {
    try {
      const orientation = screen.orientation as ScreenOrientation & { unlock?: () => void };
      orientation?.unlock?.();
    } catch {
      // Ignore on unsupported browsers
    }
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    const el = stageRef.current;
    if (!el) return;
    if (effectiveFullscreen) {
      setTheaterFullscreen(false);
      unlockScreenOrientation();
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen();
        } catch {
          // Ignore
        }
      }
      return;
    }
    try {
      await el.requestFullscreen();
      wakeFullscreenHud();
    } catch {
      // Fallback to edge-to-edge theater fullscreen if native fullscreen API is restricted by iframe
      setTheaterFullscreen(true);
      wakeFullscreenHud();
    }
  }, [effectiveFullscreen, unlockScreenOrientation, wakeFullscreenHud]);

  const handleEnterLandscapeOverlay = useCallback(async () => {
    const el = stageRef.current;
    if (!el) return;
    setFullscreenTouchOverride(true);
    if (prefs.touchLayout === 'side') {
      updatePrefs({ touchLayout: 'auto' });
    }
    if (!effectiveFullscreen) {
      try {
        await el.requestFullscreen();
      } catch {
        setTheaterFullscreen(true);
      }
    }
    try {
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (mode: string) => Promise<void>;
      };
      await orientation?.lock?.('landscape');
    } catch {
      // Some mobile browsers only lock orientation on installed PWA / native fullscreen
    }
    wakeFullscreenHud();
  }, [effectiveFullscreen, prefs.touchLayout, updatePrefs, wakeFullscreenHud]);

  const handleViewportResized = useCallback(() => {
    engineRef.current?.refreshViewport();
    if (activeBackendRef.current === 'retroarch' && retroEngineRef.current?.isActive()) {
      const useGpuCore =
        prefsGraphicsModelRef.current.enabled &&
        prefsGraphicsModelRef.current.preset !== 'off';
      retroEngineRef.current.syncVideoMode(
        prefsFilterRef.current,
        activeRomRef.current?.platform,
        useGpuCore
      );
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      const nativeFs = Boolean(document.fullscreenElement);
      setIsFullscreen(nativeFs);
      if (!nativeFs) {
        setFullscreenTouchOverride(null);
        unlockScreenOrientation();
      } else {
        wakeFullscreenHud();
      }
      requestAnimationFrame(() => {
        handleViewportResized();
        setTimeout(handleViewportResized, 60);
      });
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key === 'Enter' && activeTab === 'play') {
        e.preventDefault();
        void handleToggleFullscreen();
      } else if (e.key === 'Escape' && activeTab === 'play') {
        if (mobileDrawerOpen) {
          setMobileDrawerOpen(false);
          if (paused) handleTogglePause();
        } else if (paused) {
          handleTogglePause();
        } else if (theaterFullscreen) {
          setTheaterFullscreen(false);
          setFullscreenTouchOverride(null);
          unlockScreenOrientation();
        } else {
          if (!paused) handleTogglePause();
          setMobileDrawerOpen(true);
        }
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    activeTab,
    handleToggleFullscreen,
    handleTogglePause,
    handleViewportResized,
    mobileDrawerOpen,
    paused,
    theaterFullscreen,
    unlockScreenOrientation,
    wakeFullscreenHud,
  ]);

  useEffect(() => {
    if (!effectiveFullscreen) {
      setFullscreenTouchOverride(null);
      if (fsHudTimerRef.current !== null) {
        clearTimeout(fsHudTimerRef.current);
        fsHudTimerRef.current = null;
      }
    }
    const id = requestAnimationFrame(() => handleViewportResized());
    return () => cancelAnimationFrame(id);
  }, [effectiveFullscreen, handleViewportResized]);

  const handleAddCheat = useCallback(
    (code: string, label: string) => {
      if (!activeRom) return;
      if (activeBackend === 'jsnes') {
        const engine = engineRef.current;
        if (!engine) return;
        if (!engine.isValidGameGenieCode(code)) {
          notify('Некорректный формат кода Game Genie (нужно 6/8 букв или AAAA:VV)', true);
          return;
        }
        const next: CheatEntry[] = [
          ...cheats,
          { id: `${Date.now()}-${Math.random()}`, code, label, enabled: true },
        ];
        setCheats(next);
        engine.setGameGenieCodes(next);
        void saveCheatsForRom(activeRom.id, next);
        notify(`Код ${code} активирован`);
        return;
      }

      const clean = code.trim().toUpperCase();
      if (clean.length < 4) {
        notify('Введите корректный чит-код (Game Genie, Action Replay или AAAA:VV)', true);
        return;
      }
      const next: CheatEntry[] = [
        ...cheats,
        { id: `${Date.now()}-${Math.random()}`, code: clean, label, enabled: true },
      ];
      setCheats(next);
      retroEngineRef.current?.setCheats(next);
      void saveCheatsForRom(activeRom.id, next);
      notify(`Код ${clean} активирован`);
    },
    [activeBackend, activeRom, cheats, notify]
  );

  const handleToggleCheat = useCallback(
    (id: string) => {
      const next = cheats.map((c) => (c.id === id ? { ...c, enabled: !c.enabled } : c));
      setCheats(next);
      if (activeBackend === 'jsnes') {
        engineRef.current?.setGameGenieCodes(next);
      } else {
        retroEngineRef.current?.setCheats(next);
      }
      if (activeRom) {
        void saveCheatsForRom(activeRom.id, next);
      }
    },
    [activeBackend, activeRom, cheats]
  );

  const handleDeleteCheat = useCallback(
    (id: string) => {
      const next = cheats.filter((c) => c.id !== id);
      setCheats(next);
      if (activeBackend === 'jsnes') {
        engineRef.current?.setGameGenieCodes(next);
      } else {
        retroEngineRef.current?.setCheats(next);
      }
      if (activeRom) {
        void saveCheatsForRom(activeRom.id, next);
      }
    },
    [activeBackend, activeRom, cheats]
  );

  const cheatHint = useMemo(() => {
    switch (activeRom?.platform) {
      case 'md':
      case 'sms':
        return 'Game Genie (XXXX-XXXX) или Pro Action Replay (XXXXXX:YY)';
      case 'snes':
        return 'Game Genie (XXXX-XXXX) или Pro Action Replay (XXXXXXYY)';
      case 'gb':
      case 'gbc':
      case 'gba':
        return 'Game Genie, GameShark или CodeBreaker';
      default:
        return 'Game Genie (6/8 букв) или адрес AAAA:VV';
    }
  }, [activeRom?.platform]);

  const handleVirtualAction = useCallback((action: NesActionId, pressed: boolean) => {
    inputRef.current?.setVirtualButton(1, action, pressed);
  }, []);

  const handleZapperPointer = (e: React.PointerEvent<HTMLCanvasElement>, down: boolean) => {
    const canvas = canvasRef.current;
    const engine = engineRef.current;
    if (!canvas || !engine) return;
    void engine.resumeAudio();
    const rect = canvas.getBoundingClientRect();
    const xNorm = (e.clientX - rect.left) / rect.width;
    const yNorm = (e.clientY - rect.top) / rect.height;
    engine.zapperClick(xNorm, yNorm, down);
  };

  const showTouchController = useMemo(() => {
    if (prefs.touchVisibility === 'always') return true;
    if (prefs.touchVisibility === 'hidden') return false;
    return isTouchViewport;
  }, [isTouchViewport, prefs.touchVisibility]);

  const handleToggleTouchPad = useCallback(() => {
    updatePrefs({
      touchVisibility: showTouchController ? 'hidden' : 'always',
    });
  }, [showTouchController, updatePrefs]);

  const systemShortLabel = useMemo(() => {
    if (!activeRom) return 'Нет картриджа';
    if (activeRom.platform && activeRom.platform !== 'nes') {
      return PLATFORMS[activeRom.platform].shortLabel;
    }
    return REGION_PROFILES[prefs.region].shortLabel;
  }, [activeRom, prefs.region]);

  const navItems: NavItemDef[] = useMemo(
    () => [
      { id: 'home', label: 'Игры', mobileLabel: 'Игры', icon: <Home className="w-4 h-4 shrink-0" /> },
      { id: 'database', label: 'Каталог', mobileLabel: 'Каталог', icon: <ShoppingBag className="w-4 h-4 shrink-0" /> },
      { id: 'gamepads', label: 'Пады', mobileLabel: 'Пады', icon: <Gamepad2 className="w-4 h-4 shrink-0" /> },
      { id: 'settings', label: 'Опции', mobileLabel: 'Опции', icon: <Settings className="w-4 h-4 shrink-0" /> },
    ],
    []
  );

  const isPlayTab = activeTab === 'play';
  const isHomeTab = activeTab === 'home';
  const showTopBar = !isPlayTab && !effectiveFullscreen;
  const showMobileBottomNav = !isPlayTab && !effectiveFullscreen;
  const showFullscreenWings =
    fullscreenTouchOverride !== null ? fullscreenTouchOverride : isTouchViewport;
  const hasLandscapeControls =
    (effectiveFullscreen && showFullscreenWings && !isPortrait) ||
    (!effectiveFullscreen && isHandheldLandscape && showTouchController);
  const wantsOverlayLayout =
    prefs.touchLayout === 'overlay' ||
    (prefs.touchLayout === 'auto' && (isHandheldLandscape || effectiveFullscreen || isPlayTab));
  const useOverlayLandscape = hasLandscapeControls && wantsOverlayLayout;
  const showSideWings = hasLandscapeControls && !wantsOverlayLayout;
  const fullBleedLandscape = true;
  const showBottomDeck =
    !effectiveFullscreen && !isHandheldLandscape && isPortrait && showTouchController;

  useEffect(() => {
    if (isPlayTab) {
      wakeFullscreenHud();
    }
  }, [isPlayTab, wakeFullscreenHud]);

  const triggerUniversalNesFallback = useCallback(() => {
    if (!activeRom) return;
    const engine = engineRef.current;
    engine?.setPaused(true);
    setEngineError(null);
    setActiveBackend('retroarch');
    setRetroLoading(true);
    setPaused(false);
    setRetroSessionKey((k) => k + 1);
    setRetroLaunchRequest({ core: 'fceumm', rom: activeRom });
  }, [activeRom]);

  const handleExitToMenu = useCallback(() => {
    setMobileDrawerOpen(false);
    setTheaterFullscreen(false);
    setFullscreenTouchOverride(null);
    unlockScreenOrientation();
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    retroEngineRef.current?.releaseAllInputs();
    inputRef.current?.releaseAll();
    setActiveTab('home');
  }, [unlockScreenOrientation]);

  const handlePlayNetworkGameFromHome = useCallback(
    async (game: StoredNetworkGame) => {
      try {
        notify(`Загружаю «${game.title}» с USB-диска...`);
        const parsed = await downloadAndParseClientNetworkRom(game);
        await handleInstallAndPlayRemote(parsed, {
          title: game.title,
          description: game.description || '',
          coverImage: game.coverUrl || undefined,
          screenshots: game.screenshots,
          sourceKey: `net:${game.id}`,
          year: game.year,
          developer: game.developer,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Не удалось загрузить игру с USB-диска';
        notify(msg, true);
      }
    },
    [handleInstallAndPlayRemote, notify]
  );

  const handleLaunchCatalogGameFromHome = useCallback(
    (req: { title: string; platform: ConsolePlatformId; archiveSearchHint?: string }) => {
      setCatalogLaunchRequest({
        nonce: Date.now(),
        title: req.title,
        platform: req.platform,
        archiveSearchHint: req.archiveSearchHint,
      });
      setCatalogSegment('internet');
      setActiveTab('database');
    },
    []
  );

  const topNavOrder = useMemo<MainTab[]>(
    () => ['home', 'database', 'gamepads', 'settings'],
    []
  );

  const handleCycleTab = useCallback(
    (direction: -1 | 1) => {
      setActiveTab((cur) => {
        const idx = topNavOrder.indexOf(cur);
        const start = idx === -1 ? 0 : idx;
        return topNavOrder[(start + direction + topNavOrder.length) % topNavOrder.length];
      });
    },
    [topNavOrder]
  );

  const handleGamepadBack = useCallback(() => {
    if (activeTab === 'play') {
      setMobileDrawerOpen(true);
      return;
    }
    if (activeTab !== 'home') {
      setActiveTab('home');
    }
  }, [activeTab]);

  const handleGamepadOpenPauseMenu = useCallback(() => {
    wakeFullscreenHud();
    if (!paused) {
      handleTogglePause();
    }
    setMobileDrawerOpen(true);
  }, [handleTogglePause, paused, wakeFullscreenHud]);

  useGamepadUiNavigation({
    isPlaying: activeTab === 'play',
    isOverlayOpen: mobileDrawerOpen || paused,
    onOpenPauseMenu: handleGamepadOpenPauseMenu,
    onBack: handleGamepadBack,
    onCycleTab: handleCycleTab,
    getPressedActions: (gp) => inputRef.current?.getPressedActions(gp) ?? null,
  });

  useEffect(() => {
    if (activeTab === 'play' || gamepads.length === 0) return;
    const id = window.setTimeout(() => {
      window.dispatchEvent(new Event('retrobox:gp-focus'));
    }, 80);
    return () => window.clearTimeout(id);
  }, [activeTab, gamepads.length]);

  const viewportNode = (compactBezel = false) => (
    <ConsoleViewport
      hasRom={Boolean(activeRom)}
      activeBackend={activeBackend}
      retroSessionKey={retroSessionKey}
      retroLoading={retroLoading}
      engineError={engineError}
      canSwitchToFceumm={Boolean(
        activeRom && activeBackend === 'jsnes' && (!activeRom.platform || activeRom.platform === 'nes')
      )}
      paused={paused}
      platform={activeRom?.platform}
      filter={prefs.filter}
      graphicsModel={prefs.graphicsModel}
      aspect={prefs.aspect}
      overscanCrop={prefs.overscanCrop}
      compactBezel={compactBezel}
      isFullscreen={fullBleedLandscape}
      visible={isPlayTab}
      canvasRef={canvasRef}
      retroCanvasRef={retroCanvasRef}
      onZapperPointer={handleZapperPointer}
      onResumeAudio={resumeActiveAudio}
      onTogglePause={handleTogglePause}
      onExitToMenu={handleExitToMenu}
      onOpenCatalog={() => {
        setCatalogSegment('internet');
        setActiveTab('database');
      }}
      onOpenFilePicker={() => fileInputRef.current?.click()}
      onRetryLaunch={() => {
        setEngineError(null);
        setReloadNonce((n) => n + 1);
      }}
      onSwitchToUniversalCore={triggerUniversalNesFallback}
      onViewportResized={handleViewportResized}
    />
  );

  const fpsText = activeRom
    ? paused
      ? 'Пауза'
      : `${fps || REGION_PROFILES[prefs.region].fps | 0} FPS`
    : 'Готово';

  return (
    <div
      className={`relative h-[100dvh] w-full max-w-[100vw] flex flex-col overflow-hidden text-white overscroll-none ${
        isPlayTab ? 'bg-[#03050A]' : 'ps5-ambient'
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        void handleFilesSelected(e.dataTransfer.files);
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".nes,.zip,.7z,.unf,.fds,.fc,.md,.bin,.gen,.smd,.sms,.gg,.sfc,.smc,.fig,.swc,.gb,.gbc,.gba,application/zip,application/x-7z-compressed,application/octet-stream"
        className="hidden"
        onChange={(e) => {
          void handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Minimal Authentic PS5 System Top Bar */}
      {showTopBar && (
        <PS5TopBar
          activeTab={activeTab}
          gamepadCount={gamepads.length}
          hasActiveGame={Boolean(activeRom)}
          myGamesActive={activeTab === 'database' && catalogSegment === 'my'}
          onSelectTab={setActiveTab}
          onOpenMyGames={() => {
            setCatalogSegment('my');
            setActiveTab('database');
          }}
          onOpenRomPicker={() => fileInputRef.current?.click()}
          onResumeGame={() => {
            setActiveTab('play');
            resumeActiveAudio();
          }}
          transparent={isHomeTab}
        />
      )}

      <OfflineIndicator />

      {/* Main Workspace */}
      <main
        className={
          isPlayTab
            ? 'flex-1 min-h-0 min-w-0 w-full max-w-full overflow-hidden flex flex-col'
            : 'flex-1 min-h-0 min-w-0 w-full max-w-full overflow-y-auto overflow-x-hidden'
        }
      >
        {/* PS5 Spatial Home Screen */}
        {isHomeTab && (
          <PS5HomeScreen
            roms={roms}
            activeRomId={activeRom?.id ?? null}
            userMeta={userMeta}
            gamepadCount={gamepads.length}
            onPlayRom={(rom) => {
              recordPlaySession(rom);
              applySkinForPlatform(rom.platform);
              setActiveRom(rom);
              setActiveTab('play');
              resumeActiveAudio();
            }}
            onPlayNetworkGame={handlePlayNetworkGameFromHome}
            onLaunchCatalogGame={handleLaunchCatalogGameFromHome}
            onResumeActive={() => {
              setActiveTab('play');
              resumeActiveAudio();
            }}
            onOpenStore={() => {
              setCatalogSegment('internet');
              setActiveTab('database');
            }}
            onOpenLibrary={() => {
              setCatalogSegment('my');
              setActiveTab('database');
            }}
            onOpenGamepads={() => setActiveTab('gamepads')}
            onOpenSettings={() => setActiveTab('settings')}
            onOpenFilePicker={() => fileInputRef.current?.click()}
            allScreenshots={allScreenshots}
            onToggleFavorite={(rom) => {
              const canKey = getCanonicalMetaKey(rom.platform, rom.title || rom.subtitle);
              handleToggleFavorite(canKey, {
                title: rom.title,
                platform: rom.platform,
                genre: rom.genre,
                coverUrl: rom.coverImage,
              });
            }}
            onEnrichRom={handleEnrichSavedRom}
          />
        )}

        {/* Full-Bleed Gameplay Stage (Persistent React path so canvas never drops) */}
        <div
          ref={stageRef}
          onMouseMove={isPlayTab ? wakeFullscreenHud : undefined}
          onPointerDown={isPlayTab ? wakeFullscreenHud : undefined}
          className={
            !isPlayTab
              ? 'hidden'
              : effectiveFullscreen
                ? 'fixed inset-0 z-50 bg-black text-white flex flex-col overflow-hidden'
                : 'relative flex-1 min-h-0 min-w-0 w-full h-full flex flex-col overflow-hidden bg-[#03050A]'
          }
        >
          {/* Floating Minimal PS5 Control Center Trigger */}
          <div
            className={`absolute top-3 inset-x-4 z-30 flex items-center justify-between gap-3 pointer-events-none transition-opacity duration-300 ${
              fsHudVisible || paused || mobileDrawerOpen
                ? 'opacity-100'
                : 'opacity-0 hover:opacity-100 focus-within:opacity-100'
            }`}
          >
            <button
              type="button"
              onClick={handleExitToMenu}
              className="pointer-events-auto h-9 px-3.5 rounded-full bg-[#06080F]/70 hover:bg-[#06080F]/90 backdrop-blur-xl border border-white/[0.16] text-xs font-semibold text-white/95 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Home className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Меню РетроБокс</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!activeRom}
                onClick={handleToggleActiveRomFavorite}
                aria-pressed={activeRomIsFavorite}
                aria-label={activeRomIsFavorite ? 'Убрать из избранного' : 'Добавить в избранное'}
                title={activeRomIsFavorite ? 'Убрать из избранного' : 'Добавить в избранное'}
                className={`pointer-events-auto h-9 px-3.5 rounded-full backdrop-blur-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-default ${
                  activeRomIsFavorite
                    ? 'bg-[#FBBF24] border-[#FBBF24] text-[#070A12] hover:bg-[#FCD34D]'
                    : 'bg-[#06080F]/70 border-white/[0.16] text-white hover:bg-white hover:text-[#070A12]'
                }`}
              >
                <Star className={`w-3.5 h-3.5 ${activeRomIsFavorite ? 'fill-current' : ''}`} />
                <span className="hidden sm:inline">
                  {activeRomIsFavorite ? 'В избранном' : 'В избранное'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleGamepadOpenPauseMenu}
                className="pointer-events-auto h-9 px-4 rounded-full bg-[#06080F]/70 hover:bg-white hover:text-[#070A12] backdrop-blur-xl border border-white/[0.16] text-xs font-semibold text-white inline-flex items-center gap-2 transition-colors cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Пауза и меню</span>
                {gamepads.length > 0 && (
                  <span className="hidden md:inline text-[10px] font-mono opacity-65">
                    Sel+Start
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Stage Row: Optional Side Wings + Persistent Viewport + Translucent Overlay */}
          <div className="relative flex-1 min-h-0 min-w-0 w-full h-full flex items-stretch justify-between overflow-hidden">
            {rewinding && (
              <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 z-40 px-4 py-1.5 rounded-full bg-white text-[#070A12] font-mono text-xs font-bold shadow-xl flex items-center gap-1.5 tabular-nums">
                <Rewind className="w-3.5 h-3.5" />
                <span>Откат · {rewindSpanSec.toFixed(1)} с</span>
              </div>
            )}

            {showSideWings ? (
              <div className="w-[100px] min-[380px]:w-[110px] min-[680px]:w-[132px] lg:w-[152px] shrink-0 flex items-center justify-center bg-[#05070E] px-0.5 overflow-hidden">
                <VirtualController
                  mode="left-wing"
                  darkSurface
                  compact
                  skin={prefs.virtualSkin}
                  pressedActions={p1Pressed}
                  hapticEnabled={prefs.hapticFeedback}
                  onActionChange={handleVirtualAction}
                  onInteraction={resumeActiveAudio}
                />
              </div>
            ) : null}

            {viewportNode(true)}

            {showSideWings ? (
              <div className="w-[100px] min-[380px]:w-[110px] min-[680px]:w-[132px] lg:w-[152px] shrink-0 flex items-center justify-center bg-[#05070E] px-0.5 overflow-hidden">
                <VirtualController
                  mode="right-wing"
                  darkSurface
                  compact
                  skin={prefs.virtualSkin}
                  pressedActions={p1Pressed}
                  hapticEnabled={prefs.hapticFeedback}
                  onActionChange={handleVirtualAction}
                  onInteraction={resumeActiveAudio}
                />
              </div>
            ) : null}

            {useOverlayLandscape ? (
              <div className="pointer-events-none absolute inset-0 z-20 flex items-end justify-between pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-14">
                <div className="pointer-events-auto">
                  <VirtualController
                    mode="overlay-left"
                    overlayOpacity={prefs.overlayOpacity}
                    skin={prefs.virtualSkin}
                    pressedActions={p1Pressed}
                    hapticEnabled={prefs.hapticFeedback}
                    onActionChange={handleVirtualAction}
                    onInteraction={resumeActiveAudio}
                  />
                </div>
                <div className="pointer-events-auto">
                  <VirtualController
                    mode="overlay-right"
                    overlayOpacity={prefs.overlayOpacity}
                    skin={prefs.virtualSkin}
                    pressedActions={p1Pressed}
                    hapticEnabled={prefs.hapticFeedback}
                    onActionChange={handleVirtualAction}
                    onInteraction={resumeActiveAudio}
                  />
                </div>
              </div>
            ) : null}
          </div>

          {/* Portrait Mobile Bottom Touch Deck */}
          {showBottomDeck ? (
            <div className="w-full max-w-full min-w-0 shrink-0 overflow-hidden pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] bg-[#05070E] border-t border-white/[0.08]">
              <VirtualController
                mode="full"
                darkSurface
                compact
                skin={prefs.virtualSkin}
                pressedActions={p1Pressed}
                hapticEnabled={prefs.hapticFeedback}
                onActionChange={handleVirtualAction}
                onInteraction={resumeActiveAudio}
              />
            </div>
          ) : null}
        </div>

        {/* Unified Catalog: My Games (cache / PC folders / USB) + Internet Catalog */}
        {activeTab === 'database' && (
          <div className={`${PAGE_SHELL_CLASS} ${PAGE_STACK_CLASS}`}>
            <PageHeader
              title="Каталог"
              subtitle={
                catalogSegment === 'my'
                  ? 'Игры, которые уже есть: кэш браузера, папки и USB-диск роутера.'
                  : 'Каталог Emu-Land.net: обложки, описания и поиск.'
              }
              actions={
                <div className="inline-flex items-center p-1 rounded-full ps5-glass shrink-0">
                  <button
                    type="button"
                    onClick={() => setCatalogSegment('my')}
                    className={`h-9 px-4 rounded-full text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors cursor-pointer ${
                      catalogSegment === 'my'
                        ? 'bg-white text-[#070A12]'
                        : 'text-white/70 hover:text-white'
                    }`}
                  >
                    <Library className="w-4 h-4 shrink-0" />
                    <span>Мои игры</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCatalogSegment('internet')}
                    className={`h-9 px-4 rounded-full text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-colors cursor-pointer ${
                      catalogSegment === 'internet'
                        ? 'bg-white text-[#070A12]'
                        : 'text-white/70 hover:text-white'
                    }`}
                  >
                    <ShoppingBag className="w-4 h-4 shrink-0" />
                    <span>Интернет-каталог</span>
                  </button>
                </div>
              }
            />

            <Suspense fallback={<PanelFallback />}>
            {catalogSegment === 'my' ? (
              <LibraryPanel
                embedded
                roms={roms}
                activeRomId={activeRom?.id ?? null}
                userMeta={userMeta}
                collections={collections}
                onSelectRom={(rom) => {
                  recordPlaySession(rom);
                  applySkinForPlatform(rom.platform);
                  setActiveRom(rom);
                  setActiveTab('play');
                  resumeActiveAudio();
                }}
                onInstallAndPlayLocal={handleInstallAndPlayRemote}
                onEnrichSavedRom={handleEnrichSavedRom}
                onBatchEnrichSavedRoms={handleBatchEnrichSavedRoms}
                onDeleteRom={(id) => void handleDeleteRom(id)}
                onClearBrowserCache={handleClearBrowserCache}
                onToggleFavorite={handleToggleFavorite}
                onToggleGameCollection={handleToggleGameCollection}
                onCreateCollection={handleCreateCollection}
                onDeleteCollection={handleDeleteCollection}
                onNotify={notify}
                allScreenshots={allScreenshots}
                onSetCustomCover={handleSetCustomCover}
                onDeleteScreenshot={handleDeleteScreenshot}
              />
            ) : (
              <DatabasePanel
                hideTitle
                cachedRoms={roms}
                userMeta={userMeta}
                collections={collections}
                onToggleFavorite={handleToggleFavorite}
                onToggleGameCollection={handleToggleGameCollection}
                onPlayCachedRom={(rom) => {
                  recordPlaySession(rom);
                  applySkinForPlatform(rom.platform);
                  setActiveRom(rom);
                  setActiveTab('play');
                  resumeActiveAudio();
                }}
                onInstallAndPlayRemote={handleInstallAndPlayRemote}
                onNotify={notify}
                launchRequest={catalogLaunchRequest}
                allScreenshots={allScreenshots}
                onSetCustomCover={handleSetCustomCover}
                onDeleteScreenshot={handleDeleteScreenshot}
              />
            )}
            </Suspense>
          </div>
        )}

        {/* PS5 System Settings: Controllers */}
        {activeTab === 'gamepads' && inputRef.current && (
          <div className={PAGE_SHELL_CLASS}>
            <Suspense fallback={<PanelFallback />}>
            <GamepadPanel
              key={kbVersion}
              activePlatform={activeRom?.platform ?? 'nes'}
              gamepads={gamepads}
              p1Pressed={p1Pressed}
              p2Pressed={p2Pressed}
              inputManager={inputRef.current}
              keyboardBindings={inputRef.current.getKeyboardBindings()}
              onKeyboardChanged={() => setKbVersion((v) => v + 1)}
              onNotify={(msg) => notify(msg)}
            />
            </Suspense>
          </div>
        )}

        {/* PS5 System Settings: Video, Audio & System */}
        {activeTab === 'settings' && (
          <div className={PAGE_SHELL_CLASS}>
            <div className={PAGE_STACK_CLASS}>
              <PageHeader
                title="Настройки"
                subtitle="Изображение, звук, кнопки на экране и игра без интернета."
                actions={
                  <a
                    href={appUrl('help.html')}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="gb-ctrl-md bg-white/[0.06] hover:bg-white/[0.12] border-white/[0.14] text-white shrink-0"
                  >
                    <BookOpen className="w-4 h-4 shrink-0" />
                    <span>Справка</span>
                  </a>
                }
              />
              <Suspense fallback={<PanelFallback />}>
                <SettingsPanel
                  prefs={prefs}
                  onChange={updatePrefs}
                  onClearAllData={handleClearAllData}
                  onExportProfile={handleExportProfile}
                  onImportProfile={handleImportProfile}
                />
              </Suspense>
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (hidden on Home and full-bleed gameplay) */}
      {showMobileBottomNav && !isHomeTab && (
        <MobileBottomNav navItems={navItems} activeTab={activeTab} onSelectTab={setActiveTab} />
      )}

      {/* Persistent gamepad navigation hint (visible while a controller is connected) */}
      {gamepads.length > 0 && activeTab !== 'play' && !effectiveFullscreen && (
        <GamepadHint gpSelection={gpSelection} />
      )}

      {/* Authentic PS5 Bottom Control Center Overlay */}
      <PS5ControlCenter
        open={mobileDrawerOpen}
        onClose={handleCloseControlCenter}
        title={activeRom ? activeRom.title : 'Нет активной игры'}
        systemLabel={systemShortLabel}
        fpsLabel={fpsText}
        hasRom={Boolean(activeRom)}
        isFavorite={activeRomIsFavorite}
        onToggleFavorite={handleToggleActiveRomFavorite}
        paused={paused}
        rewinding={rewinding}
        rewindReady={rewindCount > 0}
        rewindSpanSec={rewindSpanSec}
        prefs={prefs}
        touchShown={showTouchController}
        isFullscreen={effectiveFullscreen}
        gamepads={gamepads}
        slots={saveSlots}
        cheats={cheats}
        cheatHint={cheatHint}
        screenshots={screenshots}
        onGoHome={handleExitToMenu}
        onOpenGamepads={() => setActiveTab('gamepads')}
        onOpenSettings={() => setActiveTab('settings')}
        onTogglePause={handleTogglePause}
        onReset={handleReset}
        onRewindStart={startRewind}
        onRewindStop={stopRewind}
        onUpdatePrefs={updatePrefs}
        onSaveSlot={(idx) => void handleSaveSlot(idx)}
        onLoadSlot={(idx) => void handleLoadSlot(idx)}
        onDeleteSlot={(idx) => void handleDeleteSlot(idx)}
        onAddCheat={handleAddCheat}
        onToggleCheat={handleToggleCheat}
        onDeleteCheat={handleDeleteCheat}
        onCaptureScreenshot={() => void handleScreenshot()}
        onDeleteScreenshot={(id) => void handleDeleteScreenshot(id)}
        onSetPosterFromScreenshot={handleSetPosterFromScreenshot}
        onToggleTouchPad={handleToggleTouchPad}
        onToggleFullscreen={() => void handleToggleFullscreen()}
      />

      {/* Drag & Drop ROM Overlay */}
      {isDragging && <DragDropOverlay />}

      {/* PS5 Toast Notification */}
      <ToastNotification toast={toast} />
    </div>
  );
}
