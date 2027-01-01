import React, { useState } from 'react';
import {
  Bookmark,
  Camera,
  FolderDown,
  Gamepad2,
  Home,
  Layers,
  LogOut,
  Maximize2,
  Minimize2,
  Monitor,
  Pause,
  Play,
  Rewind,
  RotateCcw,
  ShieldAlert,
  Star,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AspectMode } from '../emulator/emulatorEngine';
import type { DetectedGamepadInfo } from '../emulator/gamepadEngine';
import type { CapturedScreenshot, SaveStateSlot } from '../emulator/storage';
import { SaveAndCheatsPanel, type CheatEntry } from './SaveAndCheatsPanel';
import {
  applyGraphicsQualityTier,
  applyScreenStyle,
  detectGraphicsQualityTier,
  detectScreenStyle,
  GRAPHICS_QUALITY_TIERS,
  SCREEN_STYLE_PRESETS,
  type EmulatorPreferences,
} from '../emulator/preferences';

type DockDrawer = 'none' | 'saves' | 'display' | 'cheats' | 'shots';

interface PS5ControlCenterProps {
  open: boolean;
  onClose: () => void;
  title: string;
  systemLabel: string;
  fpsLabel: string;
  hasRom: boolean;
  isFavorite: boolean;
  onToggleFavorite: () => void;
  paused: boolean;
  rewinding: boolean;
  rewindReady: boolean;
  rewindSpanSec: number;
  prefs: EmulatorPreferences;
  touchShown: boolean;
  isFullscreen: boolean;
  gamepads: DetectedGamepadInfo[];
  slots: SaveStateSlot[];
  cheats: CheatEntry[];
  cheatHint: string;
  screenshots: CapturedScreenshot[];
  onGoHome: () => void;
  onOpenGamepads: () => void;
  onOpenSettings: () => void;
  onTogglePause: () => void;
  onReset: () => void;
  onRewindStart: () => void;
  onRewindStop: () => void;
  onUpdatePrefs: (patch: Partial<EmulatorPreferences>) => void;
  onSaveSlot: (idx: number) => void;
  onLoadSlot: (idx: number) => void;
  onDeleteSlot: (idx: number) => void;
  onAddCheat: (code: string, label: string) => void;
  onToggleCheat: (id: string) => void;
  onDeleteCheat: (id: string) => void;
  onCaptureScreenshot: () => void;
  onDeleteScreenshot: (id: string) => void;
  onSetPosterFromScreenshot?: (shot: CapturedScreenshot) => void;
  onToggleTouchPad: () => void;
  onToggleFullscreen: () => void;
}

const ASPECT_OPTIONS: Array<{ id: AspectMode; label: string }> = [
  { id: 'auto', label: 'Авто' },
  { id: '4:3', label: 'Классика 4:3' },
  { id: 'stretch', label: 'Во весь экран' },
];

export const PS5ControlCenter: React.FC<PS5ControlCenterProps> = ({
  open,
  onClose,
  title,
  systemLabel,
  fpsLabel,
  hasRom,
  isFavorite,
  onToggleFavorite,
  paused,
  rewinding,
  rewindReady,
  rewindSpanSec,
  prefs,
  touchShown,
  isFullscreen,
  gamepads,
  slots,
  cheats,
  cheatHint,
  screenshots,
  onGoHome,
  onOpenGamepads,
  onOpenSettings,
  onTogglePause,
  onReset,
  onRewindStart,
  onRewindStop,
  onUpdatePrefs,
  onSaveSlot,
  onLoadSlot,
  onDeleteSlot,
  onAddCheat,
  onToggleCheat,
  onDeleteCheat,
  onCaptureScreenshot,
  onDeleteScreenshot,
  onSetPosterFromScreenshot,
  onToggleTouchPad,
  onToggleFullscreen,
}) => {
  const [drawer, setDrawer] = useState<DockDrawer>('none');

  if (!open) return null;

  const toggleDrawer = (next: DockDrawer) => {
    setDrawer((prev) => (prev === next ? 'none' : next));
  };

  return (
    <div
      data-modal-root="true"
      role="dialog"
      aria-modal="true"
      aria-label="Меню паузы"
      className="fixed inset-0 z-40 flex flex-col justify-end bg-[#04060D]/55 backdrop-blur-md ps5-fade-in"
      onClick={onClose}
    >
      {/* Top status bar inside Control Center */}
      <div
        className="w-full max-w-[1200px] mx-auto px-4 sm:px-8 pt-6 mb-auto flex items-center justify-between gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <div className="text-xs font-medium text-white/60 tabular-nums">
            {systemLabel} · {fpsLabel}
            {gamepads.length > 0 ? ` · Геймпад ×${gamepads.length}` : ''}
          </div>
          <div className="text-lg sm:text-2xl font-bold text-white truncate">
            {title}
          </div>
          {gamepads.length > 0 && (
            <div className="text-[11px] text-white/55 mt-1">
              Крестовина — выбор · A — открыть · B / Start — продолжить
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть центр управления"
          className="ps5-icon-circle w-10 h-10"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Expandable Glass Detail Panel above the Control Center cards */}
      {drawer !== 'none' && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-[960px] mx-auto px-4 sm:px-8 mb-3 ps5-slide-up"
        >
          <div className="rounded-3xl ps5-glass-strong p-5 max-h-[48vh] overflow-y-auto">
            {drawer === 'display' ? (
              <div className="space-y-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-white">Экран и звук</h3>
                  <button
                    type="button"
                    onClick={() => setDrawer('none')}
                    className="text-xs text-white/60 hover:text-white cursor-pointer"
                  >
                    Скрыть
                  </button>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-medium text-white/60">Качество графики</div>
                  <div className="flex flex-wrap gap-2">
                    {GRAPHICS_QUALITY_TIERS.map((tier) => {
                      const active = detectGraphicsQualityTier(prefs) === tier.id;
                      return (
                        <button
                          key={tier.id}
                          type="button"
                          onClick={() => onUpdatePrefs(applyGraphicsQualityTier(tier.id))}
                          className={`h-9 px-4 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                            active
                              ? 'bg-white text-[#070A12]'
                              : 'bg-white/[0.08] text-white/80 hover:bg-white/[0.16]'
                          }`}
                        >
                          {tier.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-medium text-white/60">Стиль экрана</div>
                  <div className="flex flex-wrap gap-2">
                    {SCREEN_STYLE_PRESETS.map((style) => {
                      const active = detectScreenStyle(prefs) === style.id;
                      return (
                        <button
                          key={style.id}
                          type="button"
                          onClick={() => onUpdatePrefs(applyScreenStyle(style.id))}
                          className={`h-9 px-4 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                            active
                              ? 'bg-white text-[#070A12]'
                              : 'bg-white/[0.08] text-white/80 hover:bg-white/[0.16]'
                          }`}
                        >
                          {style.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-medium text-white/60">Размер картинки</div>
                  <div className="flex flex-wrap gap-2">
                    {ASPECT_OPTIONS.map((ar) => (
                      <button
                        key={ar.id}
                        type="button"
                        onClick={() => onUpdatePrefs({ aspect: ar.id })}
                        className={`h-9 px-4 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                          prefs.aspect === ar.id
                            ? 'bg-white text-[#070A12]'
                            : 'bg-white/[0.08] text-white/80 hover:bg-white/[0.16]'
                        }`}
                      >
                        {ar.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <label className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-white/70">
                      <span>Громкость</span>
                      <span className="tabular-nums font-semibold text-white">
                        {prefs.muted ? 'Без звука' : `${Math.round(prefs.volume * 100)}%`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={prefs.muted ? 0 : prefs.volume}
                      onChange={(e) =>
                        onUpdatePrefs({
                          volume: Number(e.target.value),
                          muted: Number(e.target.value) === 0,
                        })
                      }
                      className="w-full accent-white cursor-pointer"
                    />
                  </label>

                  <div className="flex items-center justify-between gap-3 rounded-2xl bg-white/[0.05] px-4 py-3">
                    <span className="text-xs text-white/80">Кнопки на телефоне</span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdatePrefs({
                          touchLayout: prefs.touchLayout === 'side' ? 'overlay' : 'side',
                        })
                      }
                      className="h-8 px-3.5 rounded-full bg-white/[0.12] hover:bg-white/[0.20] text-xs font-semibold text-white cursor-pointer"
                    >
                      {prefs.touchLayout === 'side' ? 'По бокам' : 'Поверх игры'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <SaveAndCheatsPanel
                hasRom={hasRom}
                slots={slots}
                cheats={cheats}
                cheatsSupported={hasRom}
                cheatHint={cheatHint}
                screenshots={screenshots}
                onSaveSlot={onSaveSlot}
                onLoadSlot={onLoadSlot}
                onDeleteSlot={onDeleteSlot}
                onAddCheat={onAddCheat}
                onToggleCheat={onToggleCheat}
                onDeleteCheat={onDeleteCheat}
                onCaptureScreenshot={onCaptureScreenshot}
                onDeleteScreenshot={onDeleteScreenshot}
                onSetPoster={onSetPosterFromScreenshot}
              />
            )}
          </div>
        </div>
      )}

      {/* PS5 Bottom Control Center Cards + Icon Dock */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[1200px] mx-auto px-4 sm:px-8 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 ps5-slide-up"
      >
        {/* Glass Card Row (wraps so every card stays visible on any screen) */}
        <div className="flex flex-wrap items-stretch gap-3 pb-1">
          <button
            type="button"
            data-gp-default="true"
            onClick={() => {
              if (paused) onTogglePause();
              onClose();
            }}
            className="min-w-[175px] flex-1 rounded-3xl ps5-glass hover:bg-white/[0.14] p-4 text-left flex flex-col justify-between gap-3 transition-colors cursor-pointer"
          >
            <div className="w-9 h-9 rounded-full bg-white text-[#070A12] inline-flex items-center justify-center">
              <Play className="w-4 h-4 fill-current" />
            </div>
            <div>
              <div className="text-sm font-bold text-white">
                Продолжить игру
              </div>
              <div className="text-xs text-white/55 truncate mt-0.5">{fpsLabel}</div>
            </div>
          </button>

          <button
            type="button"
            disabled={!hasRom}
            onClick={onToggleFavorite}
            aria-pressed={isFavorite}
            className={`min-w-[160px] flex-1 rounded-3xl p-4 text-left flex flex-col justify-between gap-3 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-default ${
              isFavorite
                ? 'bg-[#3A2E10]/85 hover:bg-[#4A3A14]/90 border border-[#FBBF24]/45'
                : 'ps5-glass hover:bg-white/[0.14]'
            }`}
          >
            <div
              className={`w-9 h-9 rounded-full inline-flex items-center justify-center ${
                isFavorite ? 'bg-[#FBBF24] text-[#070A12]' : 'bg-white/[0.10] text-white'
              }`}
            >
              <Star className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
            </div>
            <div>
              <div className="text-sm font-bold text-white">
                {isFavorite ? 'В избранном' : 'В избранное'}
              </div>
              <div
                className={`text-xs truncate mt-0.5 ${
                  isFavorite ? 'text-[#FCD34D]/85' : 'text-white/55'
                }`}
              >
                {isFavorite ? 'Нажмите, чтобы убрать' : 'Добавить игру в избранное'}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onGoHome();
            }}
            className="min-w-[175px] flex-1 rounded-3xl bg-[#2A1520]/80 hover:bg-[#3A1B2B]/90 border border-[#FB7185]/30 p-4 text-left flex flex-col justify-between gap-3 transition-colors cursor-pointer"
          >
            <div className="w-9 h-9 rounded-full bg-[#FB7185]/20 text-[#FDA4AF] inline-flex items-center justify-center">
              <LogOut className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-white">
                Выйти в меню
              </div>
              <div className="text-xs text-[#FDA4AF]/80 truncate mt-0.5">
                Главный экран РетроБокс
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              onTogglePause();
            }}
            className="min-w-[155px] flex-1 rounded-3xl ps5-glass hover:bg-white/[0.14] p-4 text-left flex flex-col justify-between gap-3 transition-colors cursor-pointer"
          >
            {paused ? <Play className="w-5 h-5 text-white" /> : <Pause className="w-5 h-5 text-white" />}
            <div>
              <div className="text-sm font-bold text-white">
                {paused ? 'Снять паузу' : 'Пауза'}
              </div>
              <div className="text-xs text-white/55 truncate mt-0.5">
                {paused ? 'На паузе' : 'Идёт игра'}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => toggleDrawer('saves')}
            className={`min-w-[180px] flex-1 rounded-3xl p-4 text-left flex flex-col justify-between gap-3 transition-colors cursor-pointer ${
              drawer === 'saves'
                ? 'bg-white text-[#070A12]'
                : 'ps5-glass hover:bg-white/[0.14] text-white'
            }`}
          >
            <Bookmark className="w-5 h-5" />
            <div>
              <div className="text-sm font-bold">Сохранения</div>
              <div
                className={`text-xs mt-0.5 tabular-nums ${
                  drawer === 'saves' ? 'text-[#070A12]/65' : 'text-white/55'
                }`}
              >
                Слотов занято: {slots.length} из 5
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => toggleDrawer('display')}
            className={`min-w-[180px] flex-1 rounded-3xl p-4 text-left flex flex-col justify-between gap-3 transition-colors cursor-pointer ${
              drawer === 'display'
                ? 'bg-white text-[#070A12]'
                : 'ps5-glass hover:bg-white/[0.14] text-white'
            }`}
          >
            <Monitor className="w-5 h-5" />
            <div>
              <div className="text-sm font-bold">Экран и звук</div>
              <div
                className={`text-xs mt-0.5 ${
                  drawer === 'display' ? 'text-[#070A12]/65' : 'text-white/55'
                }`}
              >
                Качество, размер, громкость
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => toggleDrawer('cheats')}
            className={`min-w-[180px] flex-1 rounded-3xl p-4 text-left flex flex-col justify-between gap-3 transition-colors cursor-pointer ${
              drawer === 'cheats'
                ? 'bg-white text-[#070A12]'
                : 'ps5-glass hover:bg-white/[0.14] text-white'
            }`}
          >
            <ShieldAlert className="w-5 h-5" />
            <div>
              <div className="text-sm font-bold">Читы и кадры</div>
              <div
                className={`text-xs mt-0.5 tabular-nums ${
                  drawer === 'cheats' ? 'text-[#070A12]/65' : 'text-white/55'
                }`}
              >
                Кодов: {cheats.length} · Снимков: {screenshots.length}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenGamepads();
            }}
            className="min-w-[180px] flex-1 rounded-3xl ps5-glass hover:bg-white/[0.14] p-4 text-left flex flex-col justify-between gap-3 transition-colors cursor-pointer"
          >
            <Gamepad2 className="w-5 h-5 text-white" />
            <div>
              <div className="text-sm font-bold text-white">Геймпады</div>
              <div className="text-xs text-white/55 mt-0.5 tabular-nums">
                {gamepads.length > 0 ? `Подключено: ${gamepads.length}` : 'Настроить управление'}
              </div>
            </div>
          </button>
        </div>

        {/* Authentic PS5 Bottom Circular Icon Bar */}
        <div className="flex items-center justify-center gap-2 sm:gap-3 flex-wrap pt-1">
          <button
            type="button"
            onClick={() => {
              onClose();
              onGoHome();
            }}
            title="На главный экран"
            className="ps5-icon-circle w-12 h-12"
          >
            <Home className="w-5 h-5" />
          </button>

          <button
            type="button"
            disabled={!hasRom}
            onClick={onToggleFavorite}
            aria-pressed={isFavorite}
            title={isFavorite ? 'Убрать из избранного' : 'Добавить в избранное'}
            className={`ps5-icon-circle w-12 h-12 ${
              isFavorite ? 'bg-[#FBBF24] text-[#070A12]' : ''
            }`}
          >
            <Star className={`w-5 h-5 ${isFavorite ? 'fill-current' : ''}`} />
          </button>

          <button
            type="button"
            disabled={!hasRom}
            onClick={() => {
              onSaveSlot(1);
              onClose();
            }}
            title="Быстрое сохранение в слот 1 (F5)"
            className="ps5-icon-circle w-12 h-12"
          >
            <Bookmark className="w-5 h-5" />
          </button>

          <button
            type="button"
            disabled={!hasRom}
            onClick={() => {
              onLoadSlot(1);
              onClose();
            }}
            title="Загрузить слот 1 (F8)"
            className="ps5-icon-circle w-12 h-12"
          >
            <FolderDown className="w-5 h-5" />
          </button>

          <button
            type="button"
            disabled={!hasRom || !rewindReady}
            onPointerDown={(e) => {
              e.preventDefault();
              onRewindStart();
            }}
            onPointerUp={onRewindStop}
            onPointerLeave={onRewindStop}
            onPointerCancel={onRewindStop}
            title={rewindReady ? `Удерживайте для отката (${rewindSpanSec.toFixed(1)} с)` : 'Откат пока не накоплен'}
            className={`ps5-icon-circle w-12 h-12 select-none touch-none ${
              rewinding ? 'bg-white text-[#070A12]' : ''
            }`}
          >
            <Rewind className="w-5 h-5" />
          </button>

          <button
            type="button"
            disabled={!hasRom}
            onClick={() => {
              onReset();
              onClose();
            }}
            title="Перезагрузить приставку"
            className="ps5-icon-circle w-12 h-12"
          >
            <RotateCcw className="w-5 h-5" />
          </button>

          <button
            type="button"
            disabled={!hasRom}
            onClick={() => {
              onCaptureScreenshot();
              onClose();
            }}
            title="Сделать скриншот"
            className="ps5-icon-circle w-12 h-12"
          >
            <Camera className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => onUpdatePrefs({ muted: !prefs.muted })}
            title={prefs.muted ? 'Включить звук' : 'Выключить звук'}
            className={`ps5-icon-circle w-12 h-12 ${
              prefs.muted ? 'text-[#FB7185]' : ''
            }`}
          >
            {prefs.muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={onToggleTouchPad}
            title={touchShown ? 'Скрыть экранный геймпад' : 'Показать экранный геймпад'}
            className={`ps5-icon-circle w-12 h-12 ${
              touchShown ? 'bg-white text-[#070A12]' : ''
            }`}
          >
            <Layers className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              onToggleFullscreen();
              onClose();
            }}
            title={isFullscreen ? 'Выйти из полного экрана' : 'Во весь экран'}
            className="ps5-icon-circle w-12 h-12"
          >
            {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenSettings();
            }}
            title="Системные настройки"
            className="ps5-btn-glass h-12 px-5 text-xs"
          >
            Настройки
          </button>
        </div>
      </div>
    </div>
  );
};
