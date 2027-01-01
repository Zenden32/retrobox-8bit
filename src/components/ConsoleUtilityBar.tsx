import React from 'react';
import {
  Bookmark,
  Camera,
  Gamepad2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Rewind,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { EmulatorPreferences } from '../emulator/preferences';

interface ConsoleUtilityBarProps {
  hasRom: boolean;
  paused: boolean;
  rewinding?: boolean;
  rewindReady?: boolean;
  prefs: EmulatorPreferences;
  touchShown: boolean;
  isFullscreen: boolean;
  compact?: boolean;
  onTogglePause: () => void;
  onReset: () => void;
  onRewindStart?: () => void;
  onRewindStop?: () => void;
  onUpdatePrefs: (patch: Partial<EmulatorPreferences>) => void;
  onSaveQuick: () => void;
  onLoadQuick: () => void;
  onScreenshot: () => void;
  onToggleFullscreen: () => void;
  onEnterLandscapeOverlay?: () => void;
  onToggleTouchPad: () => void;
  onOpenMobileDrawer?: () => void;
}

export const ConsoleUtilityBar: React.FC<ConsoleUtilityBarProps> = ({
  hasRom,
  paused,
  rewinding = false,
  rewindReady = false,
  prefs,
  touchShown,
  isFullscreen,
  compact = false,
  onTogglePause,
  onReset,
  onRewindStart,
  onRewindStop,
  onUpdatePrefs,
  onSaveQuick,
  onLoadQuick,
  onScreenshot,
  onToggleFullscreen,
  onEnterLandscapeOverlay,
  onToggleTouchPad,
  onOpenMobileDrawer,
}) => {
  const btnBase = compact ? 'gb-ctrl-xs' : 'gb-ctrl-sm';
  const adaptiveIconBtn = compact
    ? 'gb-ctrl-xs w-7 sm:w-auto px-0 sm:px-2.5'
    : 'gb-ctrl-sm w-8 sm:w-auto px-0 sm:px-2.5';
  const iconOnlyBtn = compact ? 'gb-ctrl-xs w-7 px-0' : 'gb-icon-sm';
  const ghostBtn = 'bg-[#1C222B] hover:bg-[#252D38] border-[#2B323D] text-[#D7DFEA]';

  return (
    <div className="w-full min-w-0 max-w-full shrink-0 flex flex-wrap items-center justify-between gap-1.5 py-0.5">
      <div className="flex items-center gap-1 sm:gap-1.5 min-w-0">
        <button
          type="button"
          disabled={!hasRom}
          onClick={onTogglePause}
          aria-label={paused ? 'Продолжить' : 'Пауза'}
          title={paused ? 'Продолжить' : 'Пауза'}
          className={`${adaptiveIconBtn} bg-[#2563EB] hover:bg-[#1D4ED8] text-white`}
        >
          {paused ? <Play className="w-3.5 h-3.5 shrink-0" /> : <Pause className="w-3.5 h-3.5 shrink-0" />}
          <span className="hidden sm:inline">{paused ? 'Пуск' : 'Пауза'}</span>
        </button>

        {onRewindStart && onRewindStop && (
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
            title="Удерживайте для перемотки назад (Backspace)"
            aria-label="Перемотать время назад"
            className={`${compact ? 'gb-ctrl-xs w-7 md:w-auto px-0 md:px-2.5' : 'gb-ctrl-sm w-8 md:w-auto px-0 md:px-2.5'} select-none touch-none ${
              rewinding ? 'bg-[#2563EB] text-white' : ghostBtn
            }`}
          >
            <Rewind className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden md:inline">Откат</span>
          </button>
        )}

        <button
          type="button"
          disabled={!hasRom}
          onClick={onReset}
          title="Перезагрузить игру"
          aria-label="Перезагрузить игру"
          className={`${compact ? 'gb-ctrl-xs w-7 lg:w-auto px-0 lg:px-2.5' : 'gb-ctrl-sm w-8 lg:w-auto px-0 lg:px-2.5'} ${ghostBtn}`}
        >
          <RotateCcw className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden lg:inline">Сброс</span>
        </button>

        <button
          type="button"
          onClick={() => onUpdatePrefs({ muted: !prefs.muted })}
          title={prefs.muted ? 'Включить звук' : 'Выключить звук'}
          aria-label={prefs.muted ? 'Включить звук' : 'Выключить звук'}
          className={`${iconOnlyBtn} ${ghostBtn}`}
        >
          {prefs.muted ? (
            <VolumeX className="w-3.5 h-3.5 text-[#F43F5E]" />
          ) : (
            <Volume2 className="w-3.5 h-3.5 text-[#10B981]" />
          )}
        </button>

        <input
          type="range"
          min={0}
          max={100}
          aria-label="Громкость"
          value={prefs.muted ? 0 : Math.round(prefs.volume * 100)}
          onChange={(e) =>
            onUpdatePrefs({ volume: Number(e.target.value) / 100, muted: false })
          }
          className="hidden xl:block w-16 accent-[#3B82F6] cursor-pointer"
        />
      </div>

      <div className="flex items-center gap-1 sm:gap-1.5 min-w-0">
        <button
          type="button"
          disabled={!hasRom}
          onClick={onSaveQuick}
          title="Быстро сохранить в слот 1 (F5)"
          aria-label="Сохранить в слот 1"
          className={`${compact ? 'gb-ctrl-xs w-7 min-[380px]:w-auto px-0 min-[380px]:px-2.5' : 'gb-ctrl-sm w-8 min-[380px]:w-auto px-0 min-[380px]:px-2.5'} ${ghostBtn}`}
        >
          <Bookmark className="w-3.5 h-3.5 text-[#60A5FA] shrink-0" />
          <span className="hidden min-[380px]:inline">Сохр.</span>
        </button>

        <button
          type="button"
          disabled={!hasRom}
          onClick={onLoadQuick}
          title="Загрузить слот 1 (F8)"
          aria-label="Загрузить слот 1"
          className={`${compact ? 'gb-ctrl-xs w-7 min-[380px]:w-auto px-0 min-[380px]:px-2.5' : 'gb-ctrl-sm w-8 min-[380px]:w-auto px-0 min-[380px]:px-2.5'} ${ghostBtn}`}
        >
          <Upload className="w-3.5 h-3.5 min-[380px]:hidden shrink-0" />
          <span className="hidden min-[380px]:inline">Загр.</span>
        </button>

        <button
          type="button"
          onClick={onToggleTouchPad}
          title={touchShown ? 'Скрыть экранные кнопки' : 'Показать экранные кнопки'}
          aria-label={touchShown ? 'Скрыть экранные кнопки' : 'Показать экранные кнопки'}
          className={`${adaptiveIconBtn} ${
            touchShown
              ? 'bg-[#2563EB]/20 border-[#3B82F6]/60 text-[#60A5FA]'
              : ghostBtn
          }`}
        >
          <Gamepad2 className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Пад</span>
        </button>

        {onOpenMobileDrawer && (
          <button
            type="button"
            onClick={onOpenMobileDrawer}
            title="Слоты, читы и скриншоты"
            aria-label="Слоты, читы и скриншоты"
            className={`lg:hidden ${adaptiveIconBtn} ${ghostBtn}`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#60A5FA] shrink-0" />
            <span className="hidden sm:inline">Слоты</span>
          </button>
        )}

        <button
          type="button"
          disabled={!hasRom}
          onClick={onScreenshot}
          title="Сделать скриншот"
          aria-label="Сделать скриншот"
          className={`${iconOnlyBtn} ${ghostBtn}`}
        >
          <Camera className="w-3.5 h-3.5" />
        </button>

        {onEnterLandscapeOverlay && !isFullscreen && (
          <button
            type="button"
            onClick={onEnterLandscapeOverlay}
            title="Горизонтальный полноэкранный режим"
            aria-label="Горизонтальный режим игры"
            className={`lg:hidden ${compact ? 'gb-ctrl-xs w-7 min-[380px]:w-auto px-0 min-[380px]:px-2' : `${btnBase} w-8 min-[380px]:w-auto px-0 min-[380px]:px-2.5`} bg-[#2563EB] hover:bg-[#1D4ED8] text-white`}
          >
            <Smartphone className="w-3.5 h-3.5 rotate-90 shrink-0" />
            <span className="hidden min-[380px]:inline">Гориз.</span>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleFullscreen}
          title={isFullscreen ? 'Выйти из полного экрана' : 'Во весь экран'}
          aria-label={isFullscreen ? 'Выйти из полного экрана' : 'Во весь экран'}
          className={`${iconOnlyBtn} ${ghostBtn}`}
        >
          {isFullscreen ? (
            <Minimize2 className="w-3.5 h-3.5" />
          ) : (
            <Maximize2 className="w-3.5 h-3.5" />
          )}
        </button>
      </div>
    </div>
  );
};
