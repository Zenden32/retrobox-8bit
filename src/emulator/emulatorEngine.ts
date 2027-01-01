import { Controller, NES } from 'jsnes';
import { AudioEngine } from './audioEngine';
import { installCustomMappers } from './customMappers';
import { DEFAULT_GRAPHICS_MODEL, type GraphicsModelConfig } from './graphicsModel';
import { WebglVideoRenderer, type WebglVideoMode } from './webglVideo';

export type ControllerId = 1 | 2;
export type ButtonKey = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11;

export type ConsoleRegion = 'dendy' | 'nes_ntsc' | 'famicom' | 'nes_pal';
export type VideoFilter = 'sharp' | 'hd_smooth' | 'dmg_green' | 'crt' | 'dendy_warm';
export type AspectMode = 'auto' | '4:3' | '8:7' | 'stretch';

export interface RegionProfile {
  id: ConsoleRegion;
  label: string;
  shortLabel: string;
  fps: number;
  description: string;
}

export const REGION_PROFILES: Record<ConsoleRegion, RegionProfile> = {
  dendy: {
    id: 'dendy',
    label: 'Денди (СНГ · 50 Гц)',
    shortLabel: 'Денди 50 Гц',
    fps: 50,
    description: 'Классический тайминг приставок Денди: 50 кадр/с и аутентичный темп музыки картриджей СНГ.',
  },
  nes_ntsc: {
    id: 'nes_ntsc',
    label: 'Nintendo NES (США · 60 Гц)',
    shortLabel: 'NES 60 Гц',
    fps: 60.0988,
    description: 'Оригинальная скорость NTSC 60 Гц для американских версий игр Nintendo.',
  },
  famicom: {
    id: 'famicom',
    label: 'Nintendo Famicom (Япония · 60 Гц)',
    shortLabel: 'Famicom 60 Гц',
    fps: 60.0988,
    description: 'Японская 8-битная система Famicom с тёплой цветовой передачей и 60 Гц.',
  },
  nes_pal: {
    id: 'nes_pal',
    label: 'Nintendo NES (Европа · PAL 50 Гц)',
    shortLabel: 'PAL 50 Гц',
    fps: 50.007,
    description: 'Европейский стандарт PAL 50 Гц для официальных европейских релизов.',
  },
};

export interface EmulatorCallbacks {
  onFps?: (fps: number) => void;
  onError?: (message: string) => void;
  onBatteryWrite?: () => void;
}

export class EmulatorEngine {
  public readonly nes: NES;
  private readonly audio: AudioEngine;
  private canvas: HTMLCanvasElement | null = null;
  private webgl: WebglVideoRenderer | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private imageData: ImageData | null = null;
  private imageData32: Uint32Array | null = null;
  private screenshotCanvas: HTMLCanvasElement | null = null;
  private screenshotCtx: CanvasRenderingContext2D | null = null;
  private screenshotImageData: ImageData | null = null;
  private frameBuffer32 = new Uint32Array(256 * 240);
  private readonly frameBytes = new Uint8Array(
    this.frameBuffer32.buffer,
    this.frameBuffer32.byteOffset,
    this.frameBuffer32.byteLength
  );

  private rafId: number | null = null;
  private running = false;
  private paused = false;
  private romLoaded = false;
  private region: ConsoleRegion = 'dendy';
  private speedMultiplier = 1;
  private videoFilter: VideoFilter = 'sharp';
  private graphicsModel: GraphicsModelConfig = { ...DEFAULT_GRAPHICS_MODEL };
  private inBatchTick = false;
  private pendingBlit = false;

  private lastTickTime = 0;
  private accumulatorMs = 0;
  private fpsFrames = 0;
  private lastFpsStamp = 0;
  private batteryDirty = false;
  private batteryFlushTimer: number | null = null;
  private callbacks: EmulatorCallbacks;

  private baseHoldA: Record<ControllerId, boolean> = { 1: false, 2: false };
  private baseHoldB: Record<ControllerId, boolean> = { 1: false, 2: false };
  private turboHoldA: Record<ControllerId, boolean> = { 1: false, 2: false };
  private turboHoldB: Record<ControllerId, boolean> = { 1: false, 2: false };
  private turboPhaseA: Record<ControllerId, number> = { 1: 0, 2: 0 };
  private turboPhaseB: Record<ControllerId, number> = { 1: 0, 2: 0 };

  constructor(callbacks: EmulatorCallbacks = {}) {
    this.callbacks = callbacks;
    this.audio = new AudioEngine(() => {
      if (this.running && !this.paused && this.romLoaded) {
        try {
          this.inBatchTick = true;
          this.stepTurboControllers();
          this.nes.frame();
        } catch {
          // Ignore underrun catchup error
        } finally {
          this.inBatchTick = false;
          this.audio.flush();
          if (this.pendingBlit) {
            this.pendingBlit = false;
            this.blitCurrentBuffer();
          }
        }
      }
    });

    this.nes = new NES({
      onFrame: (buffer: Uint32Array) => {
        this.renderBuffer(buffer);
      },
      onAudioSample: (left: number, right: number) => {
        this.audio.writeSample(left, right);
      },
      onBatteryRamWrite: () => {
        this.batteryDirty = true;
        if (this.batteryFlushTimer === null) {
          this.batteryFlushTimer = window.setTimeout(() => {
            this.batteryFlushTimer = null;
            if (this.batteryDirty) {
              this.batteryDirty = false;
              this.callbacks.onBatteryWrite?.();
            }
          }, 800);
        }
      },
      sampleRate: this.audio.getSampleRate(),
    });
    installCustomMappers(this.nes);
  }

  attachCanvas(canvas: HTMLCanvasElement | null): void {
    if (this.canvas === canvas && (this.webgl || this.ctx)) {
      this.webgl?.syncViewportSize();
      this.blitCurrentBuffer();
      return;
    }

    this.webgl?.destroy();
    this.webgl = null;
    this.ctx = null;
    this.imageData = null;
    this.imageData32 = null;
    this.canvas = canvas;

    if (!canvas) {
      return;
    }

    const renderer = new WebglVideoRenderer(canvas, 256, 240);
    if (renderer.init()) {
      renderer.setMode(this.videoFilter as WebglVideoMode);
      renderer.setGraphicsModel(this.graphicsModel);
      this.webgl = renderer;
      this.blitCurrentBuffer();
      return;
    }

    // Fallback: ultra-fast 2D canvas with pre-cached Uint32Array view
    canvas.width = 256;
    canvas.height = 240;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (ctx) {
      ctx.imageSmoothingEnabled = false;
      this.ctx = ctx;
      this.imageData = ctx.createImageData(256, 240);
      this.imageData32 = new Uint32Array(this.imageData.data.buffer);
      this.blitCurrentBuffer();
    }
  }

  refreshViewport(): void {
    if (this.webgl) {
      this.webgl.syncViewportSize();
      this.blitCurrentBuffer();
    } else if (this.ctx) {
      this.blitCurrentBuffer();
    }
  }

  setVideoFilter(filter: VideoFilter): void {
    if (this.videoFilter === filter) return;
    this.videoFilter = filter;
    if (this.webgl) {
      this.webgl.setMode(filter as WebglVideoMode);
    }
    this.blitCurrentBuffer();
  }

  setGraphicsModel(config: GraphicsModelConfig): void {
    this.graphicsModel = { ...config };
    this.webgl?.setGraphicsModel(this.graphicsModel);
    this.blitCurrentBuffer();
  }

  setWarmPalette(warm: boolean): void {
    this.setVideoFilter(warm ? 'dendy_warm' : 'sharp');
  }

  setDmgGreenPalette(enabled: boolean): void {
    this.setVideoFilter(enabled ? 'dmg_green' : 'sharp');
  }

  private renderBuffer(buffer: Uint32Array): void {
    this.frameBuffer32.set(buffer);
    if (this.inBatchTick) {
      this.pendingBlit = true;
      return;
    }
    this.blitCurrentBuffer();
  }

  private blitCurrentBuffer(): void {
    if (this.webgl) {
      this.webgl.renderFrame(this.frameBytes);
      return;
    }
    if (!this.ctx || !this.imageData || !this.imageData32) return;
    const data32 = this.imageData32;
    const src = this.frameBuffer32;

    if (this.videoFilter === 'dmg_green') {
      for (let i = 0; i < 61440; i++) {
        const px = src[i];
        const r = px & 0xff;
        const g = (px >> 8) & 0xff;
        const b = (px >> 16) & 0xff;
        const lum = (r * 77 + g * 150 + b * 29) >> 8;
        if (lum < 56) {
          data32[i] = 0xff0f380f;
        } else if (lum < 120) {
          data32[i] = 0xff306230;
        } else if (lum < 188) {
          data32[i] = 0xff0fac8b;
        } else {
          data32[i] = 0xff0fbc9b;
        }
      }
    } else if (this.videoFilter === 'dendy_warm') {
      for (let i = 0; i < 61440; i++) {
        const px = src[i];
        const r = Math.min(255, ((px & 0xff) * 1.06) | 0);
        const g = Math.min(255, (((px >> 8) & 0xff) * 1.01) | 0);
        const b = (((px >> 16) & 0xff) * 0.92) | 0;
        data32[i] = 0xff000000 | (b << 16) | (g << 8) | r;
      }
    } else {
      for (let i = 0; i < 61440; i++) {
        data32[i] = 0xff000000 | src[i];
      }
    }
    this.ctx.putImageData(this.imageData, 0, 0);
  }

  private formatNesError(err: unknown): string {
    const raw = err instanceof Error ? err.message : String(err ?? 'Неизвестная ошибка эмулятора');
    const mapperMatch = raw.match(/Unsupported mapper:\s*(\d+)/i);
    if (mapperMatch) {
      return `Маппер ${mapperMatch[1]} не поддерживается встроенным ядром 8-Бит — переключите картридж на универсальное ядро RetroArch.`;
    }
    return raw;
  }

  loadRom(romBinary: string): void {
    this.stopLoop();
    this.audio.clearBuffer();
    this.clearInputState();
    this.romLoaded = false;
    try {
      this.nes.loadROM(romBinary);
      this.romLoaded = true;
      this.paused = false;
      this.applyTiming();
      this.startLoop();
    } catch (err) {
      this.romLoaded = false;
      this.paused = true;
      // Clear partial rom assignment left by jsnes before reset() throws
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (this.nes as any).rom = null;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (this.nes as any).mmap = null;
      throw new Error(this.formatNesError(err));
    }
  }

  setRegion(region: ConsoleRegion): void {
    this.region = region;
    this.applyTiming();
  }

  setSpeedMultiplier(mult: number): void {
    this.speedMultiplier = mult;
    this.applyTiming();
  }

  private applyTiming(): void {
    const baseFps = REGION_PROFILES[this.region].fps;
    this.nes.setFramerate(baseFps * this.speedMultiplier);
  }

  async resumeAudio(): Promise<void> {
    await this.audio.resume();
  }

  setVolume(vol: number): void {
    this.audio.setVolume(vol);
  }

  setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
  }

  setWarmTvAudio(enabled: boolean): void {
    this.audio.setWarmTvFilter(enabled);
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.audio.clearBuffer();
    } else {
      this.lastTickTime = performance.now();
      this.accumulatorMs = 0;
      void this.audio.resume();
    }
  }

  isPaused(): boolean {
    return this.paused;
  }

  private clearInputState(): void {
    for (const p of [1, 2] as const) {
      this.baseHoldA[p] = false;
      this.baseHoldB[p] = false;
      this.turboHoldA[p] = false;
      this.turboHoldB[p] = false;
      this.turboPhaseA[p] = 0;
      this.turboPhaseB[p] = 0;
      for (let b = 0; b <= 7; b++) {
        this.nes.buttonUp(p, b as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7);
      }
    }
  }

  private stepTurboControllers(): void {
    for (const p of [1, 2] as const) {
      if (this.turboHoldA[p]) {
        const on = (this.turboPhaseA[p] & 2) === 0 || this.baseHoldA[p];
        if (on) {
          this.nes.buttonDown(p, Controller.BUTTON_A);
        } else {
          this.nes.buttonUp(p, Controller.BUTTON_A);
        }
        this.turboPhaseA[p] = (this.turboPhaseA[p] + 1) & 3;
      }
      if (this.turboHoldB[p]) {
        const on = (this.turboPhaseB[p] & 2) === 0 || this.baseHoldB[p];
        if (on) {
          this.nes.buttonDown(p, Controller.BUTTON_B);
        } else {
          this.nes.buttonUp(p, Controller.BUTTON_B);
        }
        this.turboPhaseB[p] = (this.turboPhaseB[p] + 1) & 3;
      }
    }
  }

  resetConsole(): void {
    if (!this.romLoaded) return;
    this.audio.clearBuffer();
    this.clearInputState();
    try {
      this.nes.reset();
      this.paused = false;
      this.applyTiming();
    } catch (err) {
      this.paused = true;
      this.romLoaded = false;
      this.callbacks.onError?.(this.formatNesError(err));
    }
  }

  buttonDown(player: ControllerId, button: ButtonKey): void {
    if (!this.romLoaded || this.paused || button > 9) return;
    if (button === 8) {
      this.turboHoldA[player] = true;
      this.turboPhaseA[player] = 0;
      this.nes.buttonDown(player, Controller.BUTTON_A);
      return;
    }
    if (button === 9) {
      this.turboHoldB[player] = true;
      this.turboPhaseB[player] = 0;
      this.nes.buttonDown(player, Controller.BUTTON_B);
      return;
    }
    if (button === Controller.BUTTON_A) this.baseHoldA[player] = true;
    if (button === Controller.BUTTON_B) this.baseHoldB[player] = true;
    this.nes.buttonDown(player, button as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7);
  }

  buttonUp(player: ControllerId, button: ButtonKey): void {
    if (!this.romLoaded || button > 9) return;
    if (button === 8) {
      this.turboHoldA[player] = false;
      this.turboPhaseA[player] = 0;
      if (this.baseHoldA[player]) {
        this.nes.buttonDown(player, Controller.BUTTON_A);
      } else {
        this.nes.buttonUp(player, Controller.BUTTON_A);
      }
      return;
    }
    if (button === 9) {
      this.turboHoldB[player] = false;
      this.turboPhaseB[player] = 0;
      if (this.baseHoldB[player]) {
        this.nes.buttonDown(player, Controller.BUTTON_B);
      } else {
        this.nes.buttonUp(player, Controller.BUTTON_B);
      }
      return;
    }
    if (button === Controller.BUTTON_A) {
      this.baseHoldA[player] = false;
      if (this.turboHoldA[player]) return;
    }
    if (button === Controller.BUTTON_B) {
      this.baseHoldB[player] = false;
      if (this.turboHoldB[player]) return;
    }
    this.nes.buttonUp(player, button as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7);
  }

  zapperClick(xNorm: number, yNorm: number, down: boolean): void {
    if (!this.romLoaded) return;
    const x = Math.max(0, Math.min(255, Math.round(xNorm * 255)));
    const y = Math.max(0, Math.min(239, Math.round(yNorm * 239)));
    this.nes.zapperMove(x, y);
    if (down) {
      this.nes.zapperFireDown();
    } else {
      this.nes.zapperFireUp();
    }
  }

  captureScreenshotDataUrl(): string {
    if (!this.romLoaded) return '';
    if (!this.screenshotCanvas) {
      const sc = document.createElement('canvas');
      sc.width = 256;
      sc.height = 240;
      this.screenshotCanvas = sc;
      this.screenshotCtx = sc.getContext('2d');
      this.screenshotImageData = this.screenshotCtx?.createImageData(256, 240) ?? null;
    }
    if (!this.screenshotCanvas || !this.screenshotCtx || !this.screenshotImageData) {
      return '';
    }
    const out32 = new Uint32Array(this.screenshotImageData.data.buffer);
    for (let i = 0; i < 61440; i++) {
      out32[i] = 0xff000000 | this.frameBuffer32[i];
    }
    this.screenshotCtx.putImageData(this.screenshotImageData, 0, 0);
    return this.screenshotCanvas.toDataURL('image/png');
  }

  exportSaveState(): unknown {
    if (!this.romLoaded) return null;
    return this.nes.toJSON();
  }

  importSaveState(stateJson: unknown): void {
    if (!this.romLoaded) return;
    this.audio.clearBuffer();
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      this.nes.fromJSON(stateJson as any);
      this.applyTiming();
    } catch (err) {
      throw new Error(this.formatNesError(err));
    }
  }

  exportRewindSnapshot(): { state: unknown; frame: Uint32Array } | null {
    if (!this.romLoaded) return null;
    return {
      state: this.nes.toJSON(),
      frame: this.frameBuffer32.slice(),
    };
  }

  importRewindSnapshot(snapshot: { state: unknown; frame: Uint32Array }): void {
    if (!this.romLoaded) return;
    this.audio.clearBuffer();
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      this.nes.fromJSON(snapshot.state as any);
      this.applyTiming();
      this.frameBuffer32.set(snapshot.frame);
      this.blitCurrentBuffer();
    } catch {
      // Ignore corrupt transient rewind frame
    }
  }

  exportBatteryRam(): number[] | null {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mmap = (this.nes as any).mmap;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cpu = (this.nes as any).cpu;
    if (!mmap || !cpu?.mem) return null;
    const ram = new Array<number>(0x2000);
    for (let i = 0; i < 0x2000; i++) {
      ram[i] = cpu.mem[0x6000 + i] ?? 0;
    }
    return ram;
  }

  importBatteryRam(ram: number[]): void {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cpu = (this.nes as any).cpu;
    if (!cpu?.mem || ram.length < 0x2000) return;
    for (let i = 0; i < 0x2000; i++) {
      cpu.mem[0x6000 + i] = ram[i] & 0xff;
    }
  }

  setGameGenieCodes(codes: Array<{ code: string; enabled: boolean }>): void {
    this.nes.gameGenie.removeAllCodes();
    for (const item of codes) {
      if (item.enabled && item.code.trim()) {
        try {
          this.nes.gameGenie.addCode(item.code.trim());
        } catch {
          // Ignore invalid code
        }
      }
    }
    this.nes.gameGenie.setEnabled(true);
  }

  isValidGameGenieCode(code: string): boolean {
    const clean = code.trim().toUpperCase();
    if (!clean) return false;
    if (/^[APZLGITYEOXUKSVN]{6}$/.test(clean) || /^[APZLGITYEOXUKSVN]{8}$/.test(clean)) {
      return true;
    }
    if (/^[0-9A-F]{4}:[0-9A-F]{2}(\?[0-9A-F]{2})?$/.test(clean)) {
      return true;
    }
    return false;
  }

  private startLoop(): void {
    if (this.running) return;
    this.running = true;
    this.lastTickTime = performance.now();
    this.lastFpsStamp = this.lastTickTime;
    this.fpsFrames = 0;
    this.accumulatorMs = 0;
    void this.audio.start();

    const tick = (now: number) => {
      if (!this.running) return;
      this.rafId = requestAnimationFrame(tick);

      if (this.paused || !this.romLoaded) {
        this.lastTickTime = now;
        return;
      }

      const dt = Math.min(80, Math.max(0, now - this.lastTickTime));
      this.lastTickTime = now;
      this.accumulatorMs += dt;

      const targetFps = REGION_PROFILES[this.region].fps * this.speedMultiplier;
      const frameStepMs = 1000 / targetFps;

      let steps = 0;
      this.inBatchTick = true;
      this.pendingBlit = false;
      try {
        while (this.accumulatorMs >= frameStepMs && steps < 4) {
          try {
            this.stepTurboControllers();
            this.nes.frame();
            this.audio.flush();
            this.fpsFrames++;
          } catch (err) {
            this.paused = true;
            const msg = err instanceof Error ? err.message : 'Сбой выполнения картриджа';
            this.callbacks.onError?.(`Эмулятор остановлен: ${msg}`);
            break;
          }
          this.accumulatorMs -= frameStepMs;
          steps++;
        }
      } finally {
        this.inBatchTick = false;
      }

      if (this.pendingBlit) {
        this.pendingBlit = false;
        this.blitCurrentBuffer();
      }

      if (now - this.lastFpsStamp >= 1000) {
        const elapsedSec = (now - this.lastFpsStamp) / 1000;
        this.callbacks.onFps?.(Math.round(this.fpsFrames / elapsedSec));
        this.fpsFrames = 0;
        this.lastFpsStamp = now;
      }
    };

    this.rafId = requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  destroy(): void {
    this.stopLoop();
    if (this.batteryFlushTimer !== null) {
      clearTimeout(this.batteryFlushTimer);
      this.batteryFlushTimer = null;
    }
    this.webgl?.destroy();
    this.webgl = null;
    this.screenshotCanvas = null;
    this.screenshotCtx = null;
    this.screenshotImageData = null;
    this.audio.destroy();
  }
}

export { Controller };
