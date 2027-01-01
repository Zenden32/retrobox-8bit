import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Cpu,
  Database,
  FolderOpen,
  Gamepad2,
  Loader2,
  LogOut,
  Play,
  RotateCcw,
} from 'lucide-react';
import type { AspectMode, VideoFilter } from '../emulator/emulatorEngine';
import { GraphicsEnhancementCore } from '../emulator/graphicsCore';
import {
  DEFAULT_GRAPHICS_MODEL,
  type GraphicsModelConfig,
} from '../emulator/graphicsModel';
import { PLATFORMS, type ConsolePlatformId } from '../emulator/platforms';
import { getNativeResolution } from '../emulator/retroArchEngine';

interface ConsoleViewportProps {
  hasRom: boolean;
  activeBackend: 'jsnes' | 'retroarch';
  retroSessionKey: number;
  retroLoading: boolean;
  engineError?: string | null;
  canSwitchToFceumm?: boolean;
  paused: boolean;
  platform?: ConsolePlatformId;
  filter: VideoFilter;
  graphicsModel?: GraphicsModelConfig;
  aspect: AspectMode;
  overscanCrop: boolean;
  compactBezel?: boolean;
  isFullscreen?: boolean;
  visible?: boolean;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  retroCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  onZapperPointer: (e: React.PointerEvent<HTMLCanvasElement>, down: boolean) => void;
  onResumeAudio: () => void;
  onTogglePause: () => void;
  onExitToMenu?: () => void;
  onOpenCatalog: () => void;
  onOpenFilePicker: () => void;
  onRetryLaunch?: () => void;
  onSwitchToUniversalCore?: () => void;
  onViewportResized?: () => void;
}

function resolveFitClass(aspect: AspectMode, platform?: ConsolePlatformId): string {
  if (aspect === 'stretch') return 'screen-fit-stretch';
  if (aspect === '8:7') return 'screen-fit-8-7';
  if (aspect === 'auto') {
    if (platform === 'gba') return 'screen-fit-3-2';
    if (platform === 'gb' || platform === 'gbc') return 'screen-fit-10-9';
  }
  return 'screen-fit-4-3';
}

function resolveAspectRatio(aspect: AspectMode, platform?: ConsolePlatformId): number | null {
  if (aspect === 'stretch') return null;
  if (aspect === '8:7') return 8 / 7;
  if (aspect === 'auto') {
    if (platform === 'gba') return 3 / 2;
    if (platform === 'gb' || platform === 'gbc') return 10 / 9;
  }
  return 4 / 3;
}

export const ConsoleViewport: React.FC<ConsoleViewportProps> = ({
  hasRom,
  activeBackend,
  retroSessionKey,
  retroLoading,
  engineError,
  canSwitchToFceumm,
  paused,
  platform,
  filter,
  graphicsModel = DEFAULT_GRAPHICS_MODEL,
  aspect,
  overscanCrop,
  compactBezel = false,
  isFullscreen = false,
  visible = true,
  canvasRef,
  retroCanvasRef,
  onZapperPointer,
  onResumeAudio,
  onTogglePause,
  onExitToMenu,
  onOpenCatalog,
  onOpenFilePicker,
  onRetryLaunch,
  onSwitchToUniversalCore,
  onViewportResized,
}) => {
  const fitClass = resolveFitClass(aspect, platform);
  const nativeRes = getNativeResolution(platform);
  const slotBoxRef = useRef<HTMLDivElement | null>(null);
  const retroEnhancedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const retroGpuCoreRef = useRef<GraphicsEnhancementCore | null>(null);
  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [gpuCoreReady, setGpuCoreReady] = useState(false);
  const wantRetroGpuCore =
    activeBackend === 'retroarch' &&
    hasRom &&
    !retroLoading &&
    !engineError;
  const showRetroGpuCanvas = wantRetroGpuCore && gpuCoreReady;

  // Initialize & tear down 2-pass WebGL2 GPU Graphics Core for RetroArch (stays mounted across quality changes for instant zero-flicker switching)
  useEffect(() => {
    if (!wantRetroGpuCore) {
      retroGpuCoreRef.current?.destroy();
      retroGpuCoreRef.current = null;
      setGpuCoreReady(false);
      return;
    }
    const dst = retroEnhancedCanvasRef.current;
    if (!dst) {
      setGpuCoreReady(false);
      return;
    }
    const core = new GraphicsEnhancementCore(dst, nativeRes.width, nativeRes.height);
    if (!core.init()) {
      setGpuCoreReady(false);
      return;
    }
    retroGpuCoreRef.current = core;
    setGpuCoreReady(true);
    return () => {
      core.destroy();
      if (retroGpuCoreRef.current === core) {
        retroGpuCoreRef.current = null;
      }
      setGpuCoreReady(false);
    };
  }, [nativeRes.height, nativeRes.width, wantRetroGpuCore]);

  // Sync live settings changes to RetroArch GPU Core
  useEffect(() => {
    const core = retroGpuCoreRef.current;
    if (!wantRetroGpuCore || !core) return;
    core.setLegacyMode(filter);
    core.setGraphicsModel(graphicsModel);
    if (retroCanvasRef.current && retroCanvasRef.current.width > 0 && retroCanvasRef.current.height > 0) {
      core.syncViewportSize();
      core.renderFromCanvas(retroCanvasRef.current, nativeRes.width, nativeRes.height);
    }
  }, [filter, graphicsModel, nativeRes.height, nativeRes.width, retroCanvasRef, wantRetroGpuCore]);

  // Pump RetroArch frames into the GPU Core at 60fps when running, and repaint immediately when returning from Settings while paused
  useEffect(() => {
    if (!wantRetroGpuCore || !visible) return;
    let rafId = 0;
    const renderOnce = () => {
      const core = retroGpuCoreRef.current;
      const src = retroCanvasRef.current;
      if (core && src && src.width > 0 && src.height > 0) {
        core.syncViewportSize();
        core.renderFromCanvas(src, nativeRes.width, nativeRes.height);
      }
    };
    const pump = () => {
      renderOnce();
      if (!paused) {
        rafId = requestAnimationFrame(pump);
      }
    };
    renderOnce();
    rafId = requestAnimationFrame(pump);
    return () => cancelAnimationFrame(rafId);
  }, [nativeRes.height, nativeRes.width, paused, retroCanvasRef, visible, wantRetroGpuCore]);

  useEffect(() => {
    const el = slotBoxRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const nextW = Math.floor(rect.width);
      const nextH = Math.floor(rect.height);
      setBoxSize((prev) => (prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH }));
      onViewportResized?.();
    };
    measure();
    const raf = requestAnimationFrame(measure);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    window.addEventListener('resize', measure);
    document.addEventListener('fullscreenchange', measure);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', measure);
      document.removeEventListener('fullscreenchange', measure);
    };
  }, [isFullscreen, onViewportResized, visible]);

  const ratio = resolveAspectRatio(aspect, platform);
  const fittedStyle: React.CSSProperties = (() => {
    if (boxSize.w <= 0 || boxSize.h <= 0) {
      return { maxWidth: '100%', maxHeight: '100%' };
    }
    if (!ratio) {
      return { width: `${boxSize.w}px`, height: `${boxSize.h}px`, maxWidth: '100%', maxHeight: '100%' };
    }
    const w = Math.max(1, Math.floor(Math.min(boxSize.w, boxSize.h * ratio)));
    const h = Math.max(1, Math.floor(Math.min(boxSize.h, boxSize.w / ratio)));
    return { width: `${w}px`, height: `${h}px`, maxWidth: '100%', maxHeight: '100%' };
  })();

  const retroFilterStyle: React.CSSProperties | undefined =
    activeBackend === 'retroarch'
      ? filter === 'dmg_green'
        ? { filter: 'grayscale(1) sepia(1) hue-rotate(42deg) saturate(2.8) brightness(0.95) contrast(1.12)' }
        : filter === 'dendy_warm'
          ? { filter: 'saturate(1.12) contrast(1.04) sepia(0.12)' }
          : filter === 'hd_smooth'
            ? { filter: 'contrast(1.06) saturate(1.08)' }
            : filter === 'crt'
              ? { filter: 'contrast(1.08) saturate(1.1) brightness(1.05)' }
              : undefined
      : undefined;

  const scanCssVars = {
    '--scan-cols': String(nativeRes.width),
    '--scan-rows': String(nativeRes.height),
  } as React.CSSProperties;

  return (
    <div
      onClick={onResumeAudio}
      className={
        isFullscreen
          ? 'flex-1 min-h-0 min-w-0 w-full max-w-full h-full max-h-full flex flex-col overflow-hidden bg-black'
          : compactBezel
            ? 'flex-1 min-h-0 min-w-0 w-full max-w-full h-full max-h-full bg-[#03050A] rounded-2xl p-1 sm:p-1.5 flex flex-col overflow-hidden'
            : 'flex-1 min-h-0 min-w-0 w-full max-w-full h-full max-h-full bg-[#03050A] rounded-3xl p-1.5 sm:p-2.5 flex flex-col overflow-hidden shadow-[0_24px_80px_rgba(0,0,0,0.75)]'
      }
    >
      <div className="flex-1 min-h-0 min-w-0 w-full h-full max-h-full flex items-center justify-center gap-2 sm:gap-3 overflow-hidden">
        {/* Relative flex-1 anchor with absolute inset-0 slot + ResizeObserver explicit pixel sizing */}
        <div ref={slotBoxRef} className="relative flex-1 min-h-0 min-w-0 w-full h-full max-h-full overflow-hidden">
          <div className="screen-fit-slot">
            <div
              style={fittedStyle}
              className={`relative max-w-full max-h-full overflow-hidden ${
                isFullscreen ? 'rounded-none' : 'rounded-xl'
              } ${filter === 'dmg_green' ? 'bg-[#9BBC0F]' : 'bg-black'} ${boxSize.w <= 0 || boxSize.h <= 0 ? fitClass : ''}`}
            >
              {activeBackend === 'jsnes' ? (
                <canvas
                  ref={canvasRef}
                  onPointerDown={hasRom ? (e) => onZapperPointer(e, true) : undefined}
                  onPointerUp={hasRom ? (e) => onZapperPointer(e, false) : undefined}
                  className={`retro-canvas-fit w-full h-full max-w-full max-h-full object-contain block transition-transform ${
                    hasRom ? 'cursor-crosshair' : 'opacity-0'
                  } ${overscanCrop ? 'scale-[1.06]' : ''}`}
                />
              ) : (
                <>
                  <canvas
                    key={`retro-${retroSessionKey}`}
                    ref={retroCanvasRef}
                    style={showRetroGpuCanvas ? undefined : retroFilterStyle}
                    className={`retro-canvas-fit w-full h-full max-w-full max-h-full object-contain block transition-transform ${
                      !hasRom || showRetroGpuCanvas ? 'opacity-0 pointer-events-none' : ''
                    } ${filter === 'sharp' ? 'pixelated-canvas' : 'smooth-canvas'} ${
                      overscanCrop ? 'scale-[1.06]' : ''
                    }`}
                  />
                  {wantRetroGpuCore && (
                    <canvas
                      ref={retroEnhancedCanvasRef}
                      className={`absolute inset-0 w-full h-full block pointer-events-none transition-transform ${
                        showRetroGpuCanvas ? '' : 'opacity-0'
                      } ${overscanCrop ? 'scale-[1.06]' : ''}`}
                    />
                  )}
                </>
              )}

              {/* Empty Slot State */}
              {!hasRom && (
                <div className="absolute inset-0 ps5-ambient flex flex-col items-center justify-center gap-4 p-6 text-center overflow-y-auto">
                  <div className="w-16 h-16 rounded-full bg-white/[0.08] backdrop-blur-xl flex items-center justify-center text-white shrink-0">
                    <Gamepad2 className="w-8 h-8" />
                  </div>
                  <div className="space-y-1.5 max-w-sm">
                    <h2 className="text-lg sm:text-xl font-bold text-white">
                      Выберите игру
                    </h2>
                    <p className="text-xs sm:text-sm text-white/65 leading-relaxed">
                      Откройте игру из «Каталога» или выберите файл ROM (.nes, .md, .sfc, .gb, .gba, .zip).
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenCatalog();
                      }}
                      className="ps5-btn-primary h-11 px-6 text-xs sm:text-sm"
                    >
                      <Database className="w-4 h-4" />
                      <span>Каталог</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenFilePicker();
                      }}
                      className="ps5-btn-glass h-11 px-5 text-xs sm:text-sm"
                    >
                      <FolderOpen className="w-4 h-4" />
                      <span>Файл ROM</span>
                    </button>
                  </div>
                </div>
              )}

              {hasRom && retroLoading && activeBackend === 'retroarch' && !engineError && (
                <div className="absolute inset-0 bg-[#06080F]/90 backdrop-blur-lg flex flex-col items-center justify-center gap-3 p-4 text-center">
                  <Loader2 className="w-8 h-8 animate-spin text-white" />
                  <span className="text-sm font-bold text-white">
                    Запуск эмулятора...
                  </span>
                  <span className="font-mono text-xs text-white/55">
                    {platform ? PLATFORMS[platform].shortLabel : 'RetroArch WASM'}
                  </span>
                </div>
              )}

              {hasRom && activeBackend === 'retroarch' && !showRetroGpuCanvas && filter === 'dmg_green' && (
                <div
                  style={scanCssVars}
                  className="pointer-events-none absolute inset-0 gb-lcd-matrix"
                />
              )}

              {hasRom && activeBackend === 'retroarch' && !showRetroGpuCanvas && filter === 'crt' && (
                <div
                  style={scanCssVars}
                  className="pointer-events-none absolute inset-0 crt-scanlines"
                />
              )}

              {hasRom && engineError && (
                <div className="absolute inset-0 bg-[#06080F]/95 backdrop-blur-xl flex flex-col items-center justify-center gap-4 p-6 text-center">
                  <AlertTriangle className="w-8 h-8 text-[#FBBF24]" />
                  <div className="space-y-1 max-w-[92%]">
                    <div className="text-base font-bold text-white">
                      Не удалось запустить игру
                    </div>
                    <p className="font-mono text-xs text-white/60 line-clamp-3">
                      {engineError}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    {canSwitchToFceumm && onSwitchToUniversalCore && (
                      <button
                        type="button"
                        onClick={onSwitchToUniversalCore}
                        className="ps5-btn-glass h-10 px-5 text-xs"
                      >
                        <Cpu className="w-4 h-4" />
                        <span>Другое ядро</span>
                      </button>
                    )}
                    {onRetryLaunch && (
                      <button
                        type="button"
                        onClick={onRetryLaunch}
                        className="ps5-btn-primary h-10 px-6 text-xs"
                      >
                        <RotateCcw className="w-4 h-4" />
                        <span>Повторить</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {hasRom && paused && !retroLoading && !engineError && (
                <div className="absolute inset-0 bg-[#06080F]/75 backdrop-blur-md flex flex-col items-center justify-center gap-4 p-4">
                  <span className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                    Пауза
                  </span>
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      data-gp-default="true"
                      onClick={onTogglePause}
                      className="ps5-btn-primary h-11 px-8"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>Продолжить</span>
                    </button>
                    {onExitToMenu && (
                      <button
                        type="button"
                        onClick={onExitToMenu}
                        className="ps5-btn-glass h-11 px-6"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>В меню РетроБокс</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
