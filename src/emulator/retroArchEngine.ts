import { unzipSync } from 'fflate';
import { Nostalgist } from 'nostalgist';
import type { ButtonKey, ControllerId, VideoFilter } from './emulatorEngine';
import type { ConsolePlatformId, RetroArchCoreName } from './platforms';
import { isHtmlOrTextRomBytes } from './romParser';
import { appUrl } from './appBase';

export interface RetroArchLaunchParams {
  canvas: HTMLCanvasElement;
  core: RetroArchCoreName;
  platform?: ConsolePlatformId;
  filter?: VideoFilter;
  nativeResOnly?: boolean;
  fileName: string;
  romBytes: Uint8Array;
  sramBytes?: Uint8Array | null;
  muted?: boolean;
  speedMultiplier?: number;
  cheats?: Array<{ code: string; label: string; enabled: boolean }>;
}

export function getNativeResolution(platform?: ConsolePlatformId): { width: number; height: number } {
  switch (platform) {
    case 'md':
      return { width: 320, height: 224 };
    case 'sms':
      return { width: 256, height: 192 };
    case 'snes':
      return { width: 256, height: 224 };
    case 'gb':
    case 'gbc':
      return { width: 160, height: 144 };
    case 'gba':
      return { width: 240, height: 160 };
    case 'nes':
    default:
      return { width: 256, height: 240 };
  }
}

function getTargetFramebufferSize(
  filter: VideoFilter | undefined,
  platform?: ConsolePlatformId,
  forceNative = false
): { width: number; height: number } {
  const base = getNativeResolution(platform);
  if (forceNative || filter === 'hd_smooth') {
    return base;
  }
  const scale = platform === 'gb' || platform === 'gbc' ? 4 : 3;
  return {
    width: base.width * scale,
    height: base.height * scale,
  };
}

const preservedCanvasContexts = new WeakSet<HTMLCanvasElement>();

function ensureCanvasPreservesDrawingBuffer(canvas: HTMLCanvasElement): void {
  if (preservedCanvasContexts.has(canvas)) return;
  preservedCanvasContexts.add(canvas);
  const origGetContext = canvas.getContext.bind(canvas);
  canvas.getContext = ((contextId: string, options?: Record<string, unknown>) => {
    if (contextId === 'webgl' || contextId === 'webgl2' || contextId === 'experimental-webgl') {
      return origGetContext(contextId, { ...(options || {}), preserveDrawingBuffer: true });
    }
    return origGetContext(contextId, options);
  }) as typeof canvas.getContext;
}

const VALID_PLATFORM_EXTS: Record<ConsolePlatformId, string[]> = {
  nes: ['.nes', '.unf', '.fds'],
  md: ['.md', '.bin', '.gen', '.smd'],
  sms: ['.sms', '.gg'],
  snes: ['.sfc', '.smc', '.fig', '.swc'],
  gb: ['.gb'],
  gbc: ['.gbc'],
  gba: ['.gba'],
};

const DEFAULT_PLATFORM_EXT: Record<ConsolePlatformId, string> = {
  nes: '.nes',
  md: '.md',
  sms: '.sms',
  snes: '.sfc',
  gb: '.gb',
  gbc: '.gbc',
  gba: '.gba',
};

export function normalizeRetroRomFileName(
  rawFileName: string,
  platform?: ConsolePlatformId
): string {
  const plat: ConsolePlatformId = platform || 'nes';
  const base = (rawFileName || 'cartridge').split(/[\\/]/).pop() || 'cartridge';
  const dotIdx = base.lastIndexOf('.');
  const rawExt = dotIdx > 0 ? base.slice(dotIdx).toLowerCase() : '';
  const stemRaw = dotIdx > 0 ? base.slice(0, dotIdx) : base;

  const allowed = VALID_PLATFORM_EXTS[plat] || ['.nes'];
  const validExt = allowed.includes(rawExt) ? rawExt : DEFAULT_PLATFORM_EXT[plat];

  const asciiStem = stemRaw
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);

  return `${asciiStem || `game_${plat}`}${validExt}`;
}

const ACTION_TO_RETROPAD: Record<ButtonKey, string> = {
  0: 'a', // NES A / Sega C / SNES A / GBA A
  1: 'b', // NES B / Sega B / SNES B / GBA B
  2: 'select', // NES Select / Sega Mode / SNES Select / GBA Select
  3: 'start', // NES Start / Sega Start / SNES Start / GBA Start
  4: 'up',
  5: 'down',
  6: 'left',
  7: 'right',
  8: 'y', // SNES Y / Sega A  (BUTTON_TURBO_A = 8)
  9: 'x', // SNES X / Sega Y  (BUTTON_TURBO_B = 9)
  10: 'l', // SNES L / GBA L / Sega X
  11: 'r', // SNES R / GBA R / Sega Z
};

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => resolve('');
    reader.readAsDataURL(blob);
  });
}

function blobToBase64(blob: Blob): Promise<string> {
  return blobToDataUrl(blob).then((url) => {
    const idx = url.indexOf(',');
    return idx >= 0 ? url.slice(idx + 1) : '';
  });
}

function base64ToBlob(base64: string): Blob {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'application/octet-stream' });
}

function isValidCoreBytes(bytes: Uint8Array, kind: 'js' | 'wasm'): boolean {
  if (!bytes || bytes.length < 512) return false;
  if (kind === 'wasm') {
    return bytes[0] === 0x00 && bytes[1] === 0x61 && bytes[2] === 0x73 && bytes[3] === 0x6d;
  }
  const head = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, Math.min(256, bytes.length)))
    .replace(/^\uFEFF/, '')
    .trimStart()
    .toLowerCase();
  return !head.startsWith('<');
}

const coreZipInFlight = new Map<string, Promise<{ js: Uint8Array; wasm: Uint8Array }>>();

async function downloadAndUnpackCoreZip(
  coreStr: string,
  origin: string
): Promise<{ js: Uint8Array; wasm: Uint8Array }> {
  let pending = coreZipInFlight.get(coreStr);
  if (!pending) {
    pending = (async () => {
      const mirrors = [
        `https://cdn.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@v1.22.2/retroarch/${encodeURIComponent(coreStr)}_libretro.zip`,
        `https://fastly.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@v1.22.2/retroarch/${encodeURIComponent(coreStr)}_libretro.zip`,
        `https://gcore.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@v1.22.2/retroarch/${encodeURIComponent(coreStr)}_libretro.zip`,
      ];

      let zipBytes: Uint8Array | null = null;
      let lastErr = '';
      for (const mirrorUrl of mirrors) {
        try {
          const res = await fetch(mirrorUrl);
          if (!res.ok) {
            lastErr = `HTTP ${res.status}`;
            continue;
          }
          const arr = new Uint8Array(await res.arrayBuffer());
          if (arr.length > 10000) {
            zipBytes = arr;
            break;
          }
        } catch (err) {
          lastErr = err instanceof Error ? err.message : String(err);
        }
      }

      if (!zipBytes) {
        throw new Error(
          `Не удалось загрузить ядро ${coreStr} (${lastErr || 'проверьте интернет или откройте игру после кэширования'}).`
        );
      }

      const entries = unzipSync(zipBytes);
      const jsKey = Object.keys(entries).find((k) => k.endsWith('.js'));
      const wasmKey = Object.keys(entries).find((k) => k.endsWith('.wasm'));
      if (!jsKey || !wasmKey) {
        throw new Error(`В архиве ядра ${coreStr} отсутствуют .js/.wasm файлы.`);
      }

      const jsBytes = entries[jsKey];
      const wasmBytes = entries[wasmKey];

      if (typeof caches !== 'undefined' && origin) {
        try {
          const coreCache = await caches.open('retrobox-wasm-cores-v1');
          const jsUrl = `${origin}/api/cores/${encodeURIComponent(coreStr)}/${encodeURIComponent(coreStr)}_libretro.js`;
          const wasmUrl = `${origin}/api/cores/${encodeURIComponent(coreStr)}/${encodeURIComponent(coreStr)}_libretro.wasm`;
          await Promise.all([
            coreCache.put(
              jsUrl,
              new Response(jsBytes.buffer.slice(jsBytes.byteOffset, jsBytes.byteOffset + jsBytes.byteLength) as ArrayBuffer, {
                status: 200,
                headers: { 'Content-Type': 'application/javascript; charset=utf-8' },
              })
            ),
            coreCache.put(
              wasmUrl,
              new Response(wasmBytes.buffer.slice(wasmBytes.byteOffset, wasmBytes.byteOffset + wasmBytes.byteLength) as ArrayBuffer, {
                status: 200,
                headers: { 'Content-Type': 'application/wasm' },
              })
            ),
          ]);
        } catch {
          // Ignore cache write errors if quota is tight
        }
      }

      return { js: jsBytes, wasm: wasmBytes };
    })().finally(() => {
      coreZipInFlight.delete(coreStr);
    });
    coreZipInFlight.set(coreStr, pending);
  }
  return pending;
}

async function resolveCoreAsset(
  coreStr: string,
  kind: 'js' | 'wasm',
  origin: string,
  signal?: AbortSignal
): Promise<Blob> {
  const mime = kind === 'js' ? 'application/javascript; charset=utf-8' : 'application/wasm';
  const sameOriginUrl = `${origin}/api/cores/${encodeURIComponent(coreStr)}/${encodeURIComponent(coreStr)}_libretro.${kind}`;

  // 1. Check browser CacheStorage first (works instantaneously offline & on static hosts once cached)
  if (typeof caches !== 'undefined') {
    try {
      const coreCache = await caches.open('retrobox-wasm-cores-v1');
      const cached = await coreCache.match(sameOriginUrl);
      if (cached) {
        const bytes = new Uint8Array(await cached.arrayBuffer());
        if (isValidCoreBytes(bytes, kind)) {
          return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
            type: mime,
          });
        }
        await coreCache.delete(sameOriginUrl).catch(() => {});
      }
    } catch {
      // Ignore cache read error
    }
  }

  // 2. Try same-origin backend /api/cores (also auto-cached by SW if online)
  try {
    const res = await fetch(sameOriginUrl, { signal, credentials: 'same-origin' });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.ok && !ct.includes('text/html')) {
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (isValidCoreBytes(bytes, kind)) {
        return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
          type: mime,
        });
      }
    }
  } catch (err) {
    if (signal?.aborted) throw err;
  }

  // 2b. Static hosting (Keenetic router / website / GitHub Pages): bundled cores under <base>cores/<core>/<core>_libretro.<kind>
  const staticUrl = `${origin}${appUrl(`cores/${encodeURIComponent(coreStr)}/${encodeURIComponent(coreStr)}_libretro.${kind}`)}`;
  try {
    const res = await fetch(staticUrl, { signal, credentials: 'same-origin' });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.ok && !ct.includes('text/html')) {
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (isValidCoreBytes(bytes, kind)) {
        if (typeof caches !== 'undefined') {
          try {
            const coreCache = await caches.open('retrobox-wasm-cores-v1');
            await coreCache.put(
              sameOriginUrl,
              new Response(bytes.slice(), { status: 200, headers: { 'Content-Type': mime } })
            );
          } catch {
            // Ignore cache write errors if quota is tight
          }
        }
        return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
          type: mime,
        });
      }
    }
  } catch (err) {
    if (signal?.aborted) throw err;
  }

  // 3. Autonomous static-web fallback: unpack core .zip directly in browser & persist to CacheStorage
  const unpacked = await downloadAndUnpackCoreZip(coreStr, origin);
  const bytes = kind === 'js' ? unpacked.js : unpacked.wasm;
  return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: mime,
  });
}

let wakeLockShimApplied = false;

export function installSafeWakeLockShim(): void {
  if (wakeLockShimApplied || typeof navigator === 'undefined') return;
  wakeLockShimApplied = true;
  try {
    const wl = (navigator as Navigator & {
      wakeLock?: {
        request?: (type?: string) => Promise<unknown>;
      };
    }).wakeLock;
    if (!wl || typeof wl.request !== 'function') return;

    const origRequest = wl.request.bind(wl);
    const noopSentinel = {
      released: false,
      type: 'screen',
      onrelease: null,
      release: async () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    };

    const safeRequest = async (type = 'screen') => {
      try {
        return await origRequest(type);
      } catch {
        return noopSentinel;
      }
    };

    try {
      Object.defineProperty(wl, 'request', {
        value: safeRequest,
        configurable: true,
        writable: true,
      });
    } catch {
      const proto = Object.getPrototypeOf(wl) as { request?: unknown } | null;
      if (proto) {
        Object.defineProperty(proto, 'request', {
          value: safeRequest,
          configurable: true,
          writable: true,
        });
      }
    }
  } catch {
    // Ignore if environment forbids modifying WakeLock
  }
}

export class RetroArchEngine {
  private instance: Nostalgist | null = null;
  private abortController: AbortController | null = null;
  private paused = false;
  private muted = false;
  private fastForward = false;
  private launching = false;
  private launchSeq = 0;
  private activePlatform: ConsolePlatformId | undefined;
  private activeCanvasSize: { width: number; height: number } | null = null;
  private baseHoldA: Record<ControllerId, boolean> = { 1: false, 2: false };
  private baseHoldB: Record<ControllerId, boolean> = { 1: false, 2: false };
  private turboTimers = new Map<string, { timer: number; on: boolean; retroBtn: 'a' | 'b'; player: ControllerId }>();

  async launch(params: RetroArchLaunchParams): Promise<void> {
    if (isHtmlOrTextRomBytes(params.romBytes)) {
      throw new Error(
        `Файл «${params.fileName}» не является образом картриджа (получены повреждённые данные или HTML).`
      );
    }

    installSafeWakeLockShim();
    const mySeq = ++this.launchSeq;
    this.abortController?.abort();
    const controller = new AbortController();
    this.abortController = controller;

    this.launching = true;
    this.activePlatform = params.platform || (params.core === 'fceumm' ? 'nes' : undefined);
    await this.exit(false);

    ensureCanvasPreservesDrawingBuffer(params.canvas);

    const romBlob = new Blob([params.romBytes.buffer as ArrayBuffer], {
      type: 'application/octet-stream',
    });

    const initialSize = getTargetFramebufferSize(
      params.filter,
      params.platform,
      Boolean(params.nativeResOnly)
    );
    this.activeCanvasSize = initialSize;
    const safeFileName = normalizeRetroRomFileName(params.fileName, params.platform);
    const origin =
      typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
    let detectedContentFailure = '';

    try {
      const sramBlob =
        params.sramBytes && params.sramBytes.length > 0
          ? new Blob([params.sramBytes.buffer as ArrayBuffer], { type: 'application/octet-stream' })
          : undefined;

      const instance = await Nostalgist.launch({
        element: params.canvas,
        core: params.core,
        signal: controller.signal,
        size: initialSize,
        style: {
          width: '100%',
          height: '100%',
          maxWidth: '100%',
          maxHeight: '100%',
          display: 'block',
        },
        rom: {
          fileName: safeFileName,
          fileContent: romBlob,
        },
        sram: sramBlob,
        cheats: params.cheats?.map((c) => ({
          code: c.code,
          description: c.label,
          enabled: c.enabled,
        })),
        onLog: ({ message }) => {
          if (
            !detectedContentFailure &&
            /Failed to load content|Failed to open libretro core|Could not load game/i.test(message)
          ) {
            detectedContentFailure = message.trim();
          }
        },
        resolveCoreJs: (coreName) => {
          const coreStr = typeof coreName === 'string' ? coreName : String(params.core);
          return resolveCoreAsset(coreStr, 'js', origin, controller.signal);
        },
        resolveCoreWasm: (coreName) => {
          const coreStr = typeof coreName === 'string' ? coreName : String(params.core);
          return resolveCoreAsset(coreStr, 'wasm', origin, controller.signal);
        },
        retroarchConfig: {
          input_joypad_driver: 'null',
          input_max_users: 2,
          input_libretro_device_p1: params.platform === 'md' ? 513 : 1,
          input_libretro_device_p2: params.platform === 'md' ? 513 : 1,
          input_autodetect_enable: false,
          suspend_screensaver_enable: false,
          video_driver: 'gl',
          video_vsync: true,
          video_max_swapchain_images: 2,
          video_smooth: false,
          video_force_aspect: false,
          video_aspect_ratio_auto: false,
          video_scale_integer: false,
          video_font_enable: false,
          rgui_show_start_screen: false,
          quit_press_twice: false,
          config_save_on_exit: false,
          input_player1_up: 'up',
          input_player1_down: 'down',
          input_player1_left: 'left',
          input_player1_right: 'right',
          input_player1_a: 'x',
          input_player1_b: 'z',
          input_player1_y: 'a',
          input_player1_x: 's',
          input_player1_l: 'q',
          input_player1_r: 'w',
          input_player1_start: 'enter',
          input_player1_select: 'rshift',
          input_player2_up: 'i',
          input_player2_down: 'k',
          input_player2_left: 'j',
          input_player2_right: 'l',
          input_player2_a: 'm',
          input_player2_b: 'n',
          input_player2_y: 'comma',
          input_player2_x: 'period',
          input_player2_l: 'e',
          input_player2_r: 'r',
          input_player2_start: 'o',
          input_player2_select: 'u',
          input_pause_toggle: 'nul',
          input_reset: 'nul',
          input_toggle_fast_forward: 'nul',
          input_menu_toggle: 'nul',
          input_menu_toggle_gamepad_combo: 0,
          input_quit_gamepad_combo: 0,
          all_users_control_menu: false,
          input_desktop_menu_toggle: 'nul',
          input_exit_emulator: 'nul',
          input_screenshot: 'nul',
          input_save_state: 'nul',
          input_load_state: 'nul',
          audio_mute_enable: Boolean(params.muted),
          fastforward_ratio: params.speedMultiplier && params.speedMultiplier > 1 ? params.speedMultiplier : 2.0,
        },
      });

      if (detectedContentFailure) {
        try {
          instance.exit({ removeCanvas: false });
        } catch {
          // Ignore failed core exit cleanup
        }
        throw new Error(`Ядро ${params.core} не смогло загрузить образ картриджа.`);
      }

      if (mySeq !== this.launchSeq || controller.signal.aborted || !params.canvas.isConnected) {
        try {
          instance.exit({ removeCanvas: false });
        } catch {
          // Ignore stale instance cleanup
        }
        return;
      }

      this.instance = instance;
      this.paused = false;
      this.muted = Boolean(params.muted);
      this.fastForward = Boolean(params.speedMultiplier && params.speedMultiplier > 1);
      this.resumeAudio();
      if (this.fastForward) {
        try {
          instance.sendCommand('FAST_FORWARD');
        } catch {
          // Ignore if command unavailable immediately
        }
      }
    } finally {
      if (mySeq === this.launchSeq) {
        this.launching = false;
      }
    }
  }

  resumeAudio(): void {
    if (!this.instance) return;
    try {
      const mod = this.instance.getEmscriptenModule() as {
        SDL2?: { audioContext?: AudioContext };
      };
      if (mod?.SDL2?.audioContext && mod.SDL2.audioContext.state === 'suspended') {
        void mod.SDL2.audioContext.resume();
      }
    } catch {
      // Ignore if SDL2 context not initialized yet
    }
    try {
      const al = this.instance.getEmscriptenAL() as {
        currentCtx?: { audioCtx?: AudioContext };
      } | null;
      if (al?.currentCtx?.audioCtx && al.currentCtx.audioCtx.state === 'suspended') {
        void al.currentCtx.audioCtx.resume();
      }
    } catch {
      // Ignore
    }
  }

  syncVideoMode(filter: VideoFilter, platform?: ConsolePlatformId, forceNative = false): void {
    if (platform) {
      this.activePlatform = platform;
    }
    if (!this.instance || this.launching) return;
    const size = getTargetFramebufferSize(filter, this.activePlatform, forceNative);
    if (
      this.activeCanvasSize &&
      this.activeCanvasSize.width === size.width &&
      this.activeCanvasSize.height === size.height
    ) {
      return;
    }
    this.activeCanvasSize = size;
    try {
      this.instance.resize(size);
      const el = this.instance.getCanvas();
      if (el) {
        el.style.width = '100%';
        el.style.height = '100%';
        el.style.maxWidth = '100%';
        el.style.maxHeight = '100%';
      }
    } catch {
      // Ignore resize error if core shutting down
    }
  }

  isActive(): boolean {
    return this.instance !== null;
  }

  isLaunching(): boolean {
    return this.launching;
  }

  isPaused(): boolean {
    return this.paused;
  }

  private clearAllTurbo(): void {
    for (const entry of this.turboTimers.values()) {
      clearInterval(entry.timer);
      if (this.instance) {
        const baseHeld = entry.retroBtn === 'a' ? this.baseHoldA[entry.player] : this.baseHoldB[entry.player];
        if (!baseHeld) {
          this.instance.pressUp({ button: entry.retroBtn, player: entry.player });
        }
      }
    }
    this.turboTimers.clear();
    this.baseHoldA[1] = false;
    this.baseHoldA[2] = false;
    this.baseHoldB[1] = false;
    this.baseHoldB[2] = false;
  }

  releaseAllInputs(): void {
    this.clearAllTurbo();
    if (!this.instance) return;
    const allButtons: string[] = ['a', 'b', 'x', 'y', 'l', 'r', 'up', 'down', 'left', 'right', 'start', 'select'];
    for (const player of [1, 2] as const) {
      for (const button of allButtons) {
        try {
          this.instance.pressUp({ button, player });
        } catch {
          // Ignore if core not ready
        }
      }
    }
  }

  setPaused(paused: boolean): void {
    if (!this.instance) return;
    if (paused && !this.paused) {
      this.releaseAllInputs();
      this.instance.pause();
      this.paused = true;
    } else if (!paused && this.paused) {
      this.instance.resume();
      this.paused = false;
    }
  }

  resetConsole(): void {
    if (!this.instance) return;
    this.clearAllTurbo();
    this.instance.restart();
    this.paused = false;
  }

  setMuted(muted: boolean): void {
    if (!this.instance) return;
    if (this.muted !== muted) {
      this.muted = muted;
      try {
        this.instance.sendCommand('MUTE');
      } catch {
        // Ignore if unsupported
      }
    }
  }

  setSpeedMultiplier(mult: number): void {
    if (!this.instance) return;
    const wantFf = mult > 1.1;
    if (wantFf !== this.fastForward) {
      this.fastForward = wantFf;
      try {
        this.instance.sendCommand('FAST_FORWARD');
      } catch {
        // Ignore
      }
    }
  }

  buttonDown(player: ControllerId, button: ButtonKey): void {
    if (!this.instance || this.paused) return;
    if (this.activePlatform === 'nes' && (button === 8 || button === 9)) {
      const retroBtn: 'a' | 'b' = button === 8 ? 'a' : 'b';
      const key = `${player}:${retroBtn}`;
      const existing = this.turboTimers.get(key);
      if (existing) return;
      this.instance.pressDown({ button: retroBtn, player });
      const entry = {
        timer: 0,
        on: true,
        retroBtn,
        player,
      };
      entry.timer = window.setInterval(() => {
        if (!this.instance || this.paused) return;
        const baseHeld = retroBtn === 'a' ? this.baseHoldA[player] : this.baseHoldB[player];
        entry.on = !entry.on;
        if (entry.on || baseHeld) {
          this.instance.pressDown({ button: retroBtn, player });
        } else {
          this.instance.pressUp({ button: retroBtn, player });
        }
      }, 38);
      this.turboTimers.set(key, entry);
      return;
    }

    if (button === 0) this.baseHoldA[player] = true;
    if (button === 1) this.baseHoldB[player] = true;
    const retroBtn = ACTION_TO_RETROPAD[button];
    if (retroBtn) {
      this.instance.pressDown({ button: retroBtn, player });
    }
  }

  buttonUp(player: ControllerId, button: ButtonKey): void {
    if (!this.instance) return;
    if (this.activePlatform === 'nes' && (button === 8 || button === 9)) {
      const retroBtn: 'a' | 'b' = button === 8 ? 'a' : 'b';
      const key = `${player}:${retroBtn}`;
      const existing = this.turboTimers.get(key);
      if (existing) {
        clearInterval(existing.timer);
        this.turboTimers.delete(key);
      }
      const baseHeld = retroBtn === 'a' ? this.baseHoldA[player] : this.baseHoldB[player];
      if (baseHeld) {
        this.instance.pressDown({ button: retroBtn, player });
      } else {
        this.instance.pressUp({ button: retroBtn, player });
      }
      return;
    }

    if (button === 0) {
      this.baseHoldA[player] = false;
      if (this.turboTimers.has(`${player}:a`)) return;
    }
    if (button === 1) {
      this.baseHoldB[player] = false;
      if (this.turboTimers.has(`${player}:b`)) return;
    }
    const retroBtn = ACTION_TO_RETROPAD[button];
    if (retroBtn) {
      this.instance.pressUp({ button: retroBtn, player });
    }
  }

  async captureScreenshotDataUrl(): Promise<string> {
    if (!this.instance) return '';
    const wasPaused = this.paused;
    try {
      if (wasPaused) {
        this.instance.resume();
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
      const blob = await Promise.race([
        this.instance.screenshot(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('screenshot timeout')), 4000)
        ),
      ]);
      return await blobToDataUrl(blob);
    } catch {
      return '';
    } finally {
      if (wasPaused && this.instance) {
        this.instance.pause();
      }
    }
  }

  setCheats(cheats: Array<{ code: string; label: string; enabled: boolean }>): boolean {
    if (!this.instance) return false;
    try {
      return this.instance.setCheats(
        cheats.map((c) => ({
          code: c.code,
          description: c.label,
          enabled: c.enabled,
        }))
      );
    } catch {
      return false;
    }
  }

  async exportRewindState(): Promise<Blob | null> {
    if (!this.instance || this.launching || this.paused) return null;
    try {
      const res = await this.instance.saveState();
      return res.state;
    } catch {
      return null;
    }
  }

  async importRewindState(blob: Blob): Promise<void> {
    if (!this.instance || this.launching) return;
    await this.instance.loadState(blob);
  }

  async exportSaveState(): Promise<{ base64: string; screenshotDataUrl: string } | null> {
    if (!this.instance) return null;
    const res = await this.instance.saveState();
    const [base64, screenshotDataUrl] = await Promise.all([
      blobToBase64(res.state),
      res.thumbnail ? blobToDataUrl(res.thumbnail) : this.captureScreenshotDataUrl(),
    ]);
    return { base64, screenshotDataUrl };
  }

  async exportSramBytes(): Promise<number[] | null> {
    if (!this.instance || this.launching) return null;
    try {
      const blob = await this.instance.saveSRAM();
      if (!blob || blob.size === 0) return null;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      // Ignore all-zero empty SRAM buffers
      let nonZero = false;
      for (let i = 0; i < bytes.length; i++) {
        if (bytes[i] !== 0) {
          nonZero = true;
          break;
        }
      }
      if (!nonZero) return null;
      return Array.from(bytes);
    } catch {
      return null;
    }
  }

  async importSaveState(statePayload: unknown): Promise<void> {
    if (!this.instance) return;
    if (
      statePayload &&
      typeof statePayload === 'object' &&
      'retroarchBase64' in statePayload &&
      typeof (statePayload as { retroarchBase64: unknown }).retroarchBase64 === 'string'
    ) {
      const blob = base64ToBlob((statePayload as { retroarchBase64: string }).retroarchBase64);
      await this.instance.loadState(blob);
      this.paused = false;
      return;
    }
    throw new Error('Формат сохранения не совместим с универсальным ядром RetroArch.');
  }

  async exit(abortPending = true): Promise<void> {
    if (abortPending && this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    this.clearAllTurbo();
    this.activeCanvasSize = null;
    if (!this.instance) return;
    const prev = this.instance;
    this.instance = null;
    this.paused = false;
    this.fastForward = false;
    try {
      prev.exit({ removeCanvas: false });
    } catch {
      // Ignore cleanup errors
    }
  }
}
