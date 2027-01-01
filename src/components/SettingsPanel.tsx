import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  Gamepad2,
  Info,
  Loader2,
  Monitor,
  Palette,
  SlidersHorizontal,
  Trash2,
  Upload,
  Volume2,
  WifiOff,
} from 'lucide-react';
import {
  REGION_PROFILES,
  type AspectMode,
  type ConsoleRegion,
  type VideoFilter,
} from '../emulator/emulatorEngine';
import { GraphicsEnhancementCore } from '../emulator/graphicsCore';
import {
  applyGraphicsPreset,
  DEFAULT_GRAPHICS_MODEL,
  GRAPHICS_MODEL_PRESETS,
  type GraphicsMaskMode,
  type GraphicsModelConfig,
  type GraphicsUpscaleAlgo,
} from '../emulator/graphicsModel';
import type { VirtualPadSkin } from './VirtualController';
import { PWAInstallButton, useOnlineStatus, usePWAInstall } from './PWAControls';
import { PAGE_STACK_CLASS, SECTION_HINT_CLASS, SECTION_TITLE_CLASS } from './PageLayout';
import { APP_VERSION, BUILD_STAMP, formatBuildStamp } from '../buildInfo';
import {
  applyGraphicsQualityTier,
  applyScreenStyle,
  detectGraphicsQualityTier,
  detectScreenStyle,
  GRAPHICS_QUALITY_TIERS,
  SCREEN_STYLE_PRESETS,
  type EmulatorPreferences,
  type GraphicsQualityTier,
  type ScreenStylePreset,
} from '../emulator/preferences';


interface SettingsPanelProps {
  prefs: EmulatorPreferences;
  onChange: (patch: Partial<EmulatorPreferences>) => void;
  onClearAllData?: () => Promise<void> | void;
  onExportProfile?: () => Promise<void> | void;
  onImportProfile?: (
    file: File
  ) => Promise<{ ok: boolean; error?: string; message?: string }> | void;
}

const PREVIEW_W = 96;
const PREVIEW_H = 72;

function buildRetroPreviewFrame(): Uint8Array {
  const buf = new Uint8Array(PREVIEW_W * PREVIEW_H * 4);
  const setPx = (x: number, y: number, r: number, g: number, b: number) => {
    if (x < 0 || x >= PREVIEW_W || y < 0 || y >= PREVIEW_H) return;
    const i = (y * PREVIEW_W + x) * 4;
    buf[i] = r;
    buf[i + 1] = g;
    buf[i + 2] = b;
    buf[i + 3] = 255;
  };

  for (let y = 0; y < PREVIEW_H; y++) {
    for (let x = 0; x < PREVIEW_W; x++) {
      let r = 24;
      let g = 36;
      let b = 88;
      if (y >= 12 && y < 26) {
        const checker = (x + y) % 2 === 0;
        r = checker ? 24 : 58;
        g = checker ? 36 : 82;
        b = checker ? 88 : 148;
      } else if (y >= 26 && y < 44) {
        const checker = (x + y) % 2 === 0;
        r = checker ? 58 : 112;
        g = checker ? 82 : 126;
        b = checker ? 148 : 186;
      } else if (y >= 44 && y < 52) {
        r = 112;
        g = 126;
        b = 186;
      } else if (y >= 52) {
        r = y < 56 ? 44 : 74;
        g = y < 56 ? 132 : 58;
        b = y < 56 ? 68 : 48;
      }

      const peakA = 52 - Math.max(0, 26 - Math.abs(x - 28));
      const peakB = 52 - Math.max(0, 18 - Math.floor(Math.abs(x - 62) * 0.65));
      const hillY = Math.min(peakA, peakB);
      if (y >= hillY && y < 52) {
        const isLit = x < 28 || (x > 46 && x < 62);
        const shadeChecker = y > hillY + 8 && (x + y) % 2 === 0;
        if (isLit) {
          r = shadeChecker ? 64 : 88;
          g = shadeChecker ? 78 : 108;
          b = shadeChecker ? 116 : 150;
        } else {
          r = 42;
          g = 50;
          b = 82;
        }
      }

      setPx(x, y, r, g, b);
    }
  }

  for (let t = 0; t < 20; t++) {
    const sx = 52 + t;
    const sy = 40 - t;
    setPx(sx, sy, 238, 246, 255);
    setPx(sx + 1, sy, 152, 206, 248);
    setPx(sx, sy + 1, 92, 134, 196);
  }
  for (let h = -3; h <= 3; h++) {
    setPx(52 + h, 40 + h, 214, 168, 56);
    setPx(51 + h, 40 + h, 148, 98, 28);
  }

  const cx = 74;
  const cy = 16;
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const dist = Math.abs(dx) + Math.abs(dy);
      if (dist <= 2) {
        setPx(cx + dx, cy + dy, 255, 250, 190);
      } else if (dist <= 4 && (dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy))) {
        setPx(cx + dx, cy + dy, 255, 196, 68);
      }
    }
  }

  const glyphs = [
    [1, 0, 1],
    [1, 0, 1],
    [1, 1, 1],
    [1, 0, 1],
    [1, 0, 1],
  ];
  const glyphD = [
    [1, 1, 0],
    [1, 0, 1],
    [1, 0, 1],
    [1, 0, 1],
    [1, 1, 0],
  ];
  for (let gy = 0; gy < 7; gy++) {
    for (let gx = 0; gx < 11; gx++) {
      setPx(4 + gx, 4 + gy, 18, 20, 32);
    }
  }
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 3; col++) {
      if (glyphs[row][col]) setPx(5 + col, 5 + row, 178, 232, 64);
      if (glyphD[row][col]) setPx(10 + col, 5 + row, 178, 232, 64);
    }
  }

  return buf;
}

interface GraphicsPreviewBoxProps {
  model: GraphicsModelConfig;
  legacyFilter: VideoFilter;
  qualityLabel?: string;
}

const GraphicsPreviewBox: React.FC<GraphicsPreviewBoxProps> = ({
  model,
  legacyFilter,
  qualityLabel,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const coreRef = useRef<GraphicsEnhancementCore | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const sampleFrame = useMemo(() => buildRetroPreviewFrame(), []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const core = new GraphicsEnhancementCore(canvas, PREVIEW_W, PREVIEW_H);
    if (!core.init()) return;
    coreRef.current = core;
    core.renderRgbaBytes(sampleFrame, PREVIEW_W, PREVIEW_H);
    return () => {
      core.destroy();
      if (coreRef.current === core) {
        coreRef.current = null;
      }
    };
  }, [sampleFrame]);

  useEffect(() => {
    const core = coreRef.current;
    if (!core) return;
    if (showOriginal) {
      core.setLegacyMode('sharp');
      core.setGraphicsModel({ ...DEFAULT_GRAPHICS_MODEL, enabled: false, preset: 'off' });
    } else {
      core.setLegacyMode(legacyFilter);
      core.setGraphicsModel(model);
    }
    core.renderRgbaBytes(sampleFrame, PREVIEW_W, PREVIEW_H);
  }, [legacyFilter, model, sampleFrame, showOriginal]);

  return (
    <div className="rounded-3xl ps5-glass p-4 sm:p-5 flex flex-col sm:flex-row items-center gap-5">
      <div className="w-full sm:w-[290px] aspect-[4/3] rounded-2xl overflow-hidden ring-1 ring-white/[0.12] bg-black shrink-0 shadow-[0_12px_32px_rgba(0,0,0,0.5)]">
        <canvas
          ref={canvasRef}
          width={384}
          height={288}
          className="w-full h-full block"
          aria-label="Пример выбранного качества графики"
        />
      </div>

      <div className="flex-1 min-w-0 space-y-3 text-left w-full">
        <div className="space-y-1">
          <div className="text-xs font-semibold text-white/55">
            Предпросмотр в реальном времени
          </div>
          <div className={`text-base sm:text-lg font-bold ${showOriginal ? 'text-white/75' : 'text-white'}`}>
            {showOriginal
              ? 'Оригинал без обработки'
              : qualityLabel
                ? `Выбрано: ${qualityLabel}`
                : 'Выбранный режим'}
          </div>
        </div>
        <p className="text-xs sm:text-sm text-white/62 leading-relaxed">
          Нажмите кнопку ниже и сравните, как меняются чёткость контуров, плавность неба, яркость свечения и цвет.
        </p>
        <button
          type="button"
          onPointerDown={() => setShowOriginal(true)}
          onPointerUp={() => setShowOriginal(false)}
          onPointerLeave={() => setShowOriginal(false)}
          onClick={() => setShowOriginal((v) => !v)}
          className={`h-10 px-5 rounded-full text-xs font-semibold select-none touch-none transition-colors cursor-pointer ${
            showOriginal
              ? 'bg-white text-[#070A12] font-bold'
              : 'bg-white/[0.10] hover:bg-white/[0.18] border border-white/[0.14] text-white'
          }`}
        >
          {showOriginal ? 'Показать выбранное качество' : 'Сравнить с оригиналом'}
        </button>
      </div>
    </div>
  );
};



const SETTINGS_NAV: Array<{ id: string; label: string }> = [
  { id: 'settings-quality', label: 'Качество' },
  { id: 'settings-screen', label: 'Экран' },
  { id: 'settings-sound', label: 'Звук' },
  { id: 'settings-touch', label: 'Кнопки' },
  { id: 'settings-offline', label: 'Офлайн' },
  { id: 'settings-data', label: 'Данные' },
  { id: 'settings-advanced', label: 'Расширенные' },
  { id: 'settings-about', label: 'О приложении' },
];

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  prefs,
  onChange,
  onClearAllData,
  onExportProfile,
  onImportProfile,
}) => {
  const panelRef = React.useRef<HTMLDivElement | null>(null);
  const spyLockRef = React.useRef(0);
  const [activeSection, setActiveSection] = useState('settings-quality');
  const gfx = prefs.graphicsModel ?? DEFAULT_GRAPHICS_MODEL;
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [profileBusy, setProfileBusy] = useState<'export' | 'import' | null>(null);
  const [profileStatus, setProfileStatus] = useState<{ text: string; isError?: boolean } | null>(null);
  const profileInputRef = useRef<HTMLInputElement | null>(null);
  const [servedBuild, setServedBuild] = useState<{ version?: string; stamp?: string; bundle?: string } | null>(null);

  useEffect(() => {
    const root = panelRef.current?.closest('main');
    if (!root) return;
    const onScroll = () => {
      if (Date.now() < spyLockRef.current) return;
      const rootTop = root.getBoundingClientRect().top;
      const threshold = Math.max(120, root.clientHeight * 0.35);
      let current = SETTINGS_NAV[0].id;
      for (const item of SETTINGS_NAV) {
        const el = document.getElementById(item.id);
        if (!el) continue;
        if (el.getBoundingClientRect().top - rootTop <= threshold) current = item.id;
      }
      setActiveSection(current);
    };
    root.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => root.removeEventListener('scroll', onScroll);
  }, [showAdvanced]);

  const jumpToSection = (id: string) => {
    const el = document.getElementById(id);
    const root = panelRef.current?.closest('main') as HTMLElement | null;
    if (!el || !root) return;
    setActiveSection(id);
    spyLockRef.current = Date.now() + 800;
    const offset = el.getBoundingClientRect().top - root.getBoundingClientRect().top;
    root.scrollTo({ top: Math.max(0, root.scrollTop + offset - 64), behavior: 'smooth' });
  };

  useEffect(() => {
    let cancelled = false;
    fetch('/api/version', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && typeof data === 'object') setServedBuild(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const handleClearAll = async () => {
    if (!onClearAllData || clearingAll) return;
    setClearingAll(true);
    try {
      await onClearAllData();
    } finally {
      setClearingAll(false);
    }
  };

  const handleExportProfile = async () => {
    if (!onExportProfile || profileBusy) return;
    setProfileBusy('export');
    setProfileStatus(null);
    try {
      await onExportProfile();
      setProfileStatus({ text: 'Файл профиля сохранён' });
    } catch (err) {
      setProfileStatus({
        text: err instanceof Error ? err.message : 'Не удалось сохранить профиль',
        isError: true,
      });
    } finally {
      setProfileBusy(null);
    }
  };

  const handleProfileFilePicked = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file || !onImportProfile || profileBusy) return;
    setProfileBusy('import');
    setProfileStatus(null);
    try {
      const result = await onImportProfile(file);
      if (result && !result.ok) {
        setProfileStatus({ text: result.error || 'Не удалось импортировать профиль', isError: true });
      } else if (result?.message) {
        setProfileStatus({ text: result.message });
      } else {
        setProfileStatus({ text: 'Профиль импортирован' });
      }
    } catch (err) {
      setProfileStatus({
        text: err instanceof Error ? err.message : 'Не удалось импортировать профиль',
        isError: true,
      });
    } finally {
      setProfileBusy(null);
    }
  };

  const activeQuality = detectGraphicsQualityTier(prefs);
  const activeStyle = detectScreenStyle(prefs);

  const updateGfx = (patch: Partial<GraphicsModelConfig>, markCustom = true) => {
    const next: GraphicsModelConfig = {
      ...gfx,
      ...patch,
      enabled: true,
      preset: markCustom ? 'custom' : (patch.preset ?? gfx.preset),
    };
    onChange({ graphicsModel: next });
  };

  const handleToggleGfxMaster = (enabled: boolean) => {
    if (!enabled) {
      onChange({
        graphicsModel: {
          ...gfx,
          enabled: false,
        },
      });
      return;
    }
    if (gfx.preset === 'off') {
      onChange({
        graphicsModel: applyGraphicsPreset('vector_edge_hd'),
      });
    } else {
      onChange({
        graphicsModel: {
          ...gfx,
          enabled: true,
        },
      });
    }
  };

  return (
    <div ref={panelRef} className={PAGE_STACK_CLASS}>
      <div className="sticky top-0 z-20 -mx-1 px-1 py-2 bg-[#06080F]/95 backdrop-blur-xl">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar" role="tablist" aria-label="Разделы настроек">
          {SETTINGS_NAV.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={activeSection === item.id}
              onClick={() => jumpToSection(item.id)}
              className={`h-9 px-3.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${activeSection === item.id ? 'bg-white text-[#070A12] border-white' : 'bg-white/[0.06] border-white/[0.12] text-white/75 hover:text-white hover:bg-white/[0.12]'}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Simple 1-click Graphics Quality */}
      <section id="settings-quality" className="scroll-mt-16 rounded-3xl ps5-glass p-4 sm:p-6 space-y-5">
        <div>
          <h2 className={`${SECTION_TITLE_CLASS} flex items-center gap-2`}>
            <Monitor className="w-4 h-4 sm:w-5 sm:h-5 text-white/60 shrink-0" />
            Качество графики
          </h2>
          <p className={`${SECTION_HINT_CLASS} mt-1`}>
            Выберите желаемое качество — работает мгновенно для всех приставок: Dendy, Sega, SNES, Game Boy и GBA.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
          {GRAPHICS_QUALITY_TIERS.map((tier) => {
            const active = activeQuality === tier.id;
            return (
              <button
                key={tier.id}
                type="button"
                onClick={() => onChange(applyGraphicsQualityTier(tier.id))}
                className={`h-full flex flex-col justify-start rounded-2xl border p-4 text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-white text-[#070A12] border-white shadow-[0_10px_28px_rgba(255,255,255,0.14)]'
                    : 'bg-white/[0.045] backdrop-blur-xl border-white/[0.10] hover:border-white/[0.28] text-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="text-sm sm:text-base font-bold">{tier.label}</span>
                  {tier.badge && (
                    <span
                      className={`text-[11px] font-semibold ${
                        active ? 'text-[#2563EB]' : 'text-[#60A5FA]'
                      }`}
                    >
                      {tier.badge}
                    </span>
                  )}
                </div>
                <p
                  className={`text-xs mt-1.5 leading-relaxed ${
                    active ? 'text-[#070A12]/72' : 'text-white/62'
                  }`}
                >
                  {tier.description}
                </p>
              </button>
            );
          })}
        </div>

        {/* Live Before/After visual preview right under quality tiers */}
        <GraphicsPreviewBox
          model={gfx}
          legacyFilter={prefs.filter}
          qualityLabel={GRAPHICS_QUALITY_TIERS.find((t) => t.id === activeQuality)?.label}
        />
      </section>

      {/* Simple Screen Style & Picture Size */}
      <section id="settings-screen" className="scroll-mt-16 rounded-3xl ps5-glass p-4 sm:p-6 space-y-5">
        <div>
          <h3 className={`${SECTION_TITLE_CLASS} flex items-center gap-2`}>
            <Palette className="w-4 h-4 sm:w-5 sm:h-5 text-white/60 shrink-0" />
            Внешний вид экрана
          </h3>
          <p className={`${SECTION_HINT_CLASS} mt-1`}>
            Выберите, как должна выглядеть игра на вашем экране.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-stretch">
          {SCREEN_STYLE_PRESETS.map((style) => {
            const active = activeStyle === style.id;
            return (
              <button
                key={style.id}
                type="button"
                onClick={() => onChange(applyScreenStyle(style.id))}
                className={`h-full flex flex-col justify-start rounded-2xl border p-3.5 text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-white/[0.16] border-white/65 text-white'
                    : 'bg-white/[0.04] border-white/[0.09] hover:border-white/[0.25] text-white/85'
                }`}
              >
                <div className="text-xs sm:text-sm font-bold">{style.label}</div>
                <div className="text-[11px] text-white/60 mt-1 leading-snug">
                  {style.description}
                </div>
              </button>
            );
          })}
        </div>

        <div className="space-y-2">
          <label className="text-xs font-medium text-white/65 block">
            Размер картинки
          </label>
          <div className="gb-seg-md w-full sm:w-auto">
            {(
              [
                { id: 'auto', label: 'Авто' },
                { id: '4:3', label: 'Классика 4:3' },
                { id: 'stretch', label: 'Во весь экран' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChange({ aspect: opt.id })}
                className={`gb-seg-md-btn flex-1 sm:flex-initial ${
                  prefs.aspect === opt.id
                    ? 'bg-white text-[#070A12] font-bold'
                    : 'text-white/65 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Audio & Game Speed */}
      <section id="settings-sound" className="scroll-mt-16 rounded-3xl ps5-glass p-4 sm:p-6 space-y-5">
        <h3 className={`${SECTION_TITLE_CLASS} flex items-center gap-2`}>
          <Volume2 className="w-4 h-4 sm:w-5 sm:h-5 text-white/60 shrink-0" />
          Звук и скорость
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 items-start">
          <div className="space-y-2 min-w-0">
            <div className="flex items-center justify-between text-xs">
              <span className="text-white/65">Громкость</span>
              <span className="font-mono tabular-nums text-white font-semibold">
                {prefs.muted ? 'Выкл.' : `${Math.round(prefs.volume * 100)}%`}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={prefs.muted ? 0 : Math.round(prefs.volume * 100)}
              onChange={(e) => {
                const val = Number(e.target.value);
                onChange({ volume: val / 100, muted: val === 0 });
              }}
              className="w-full accent-white cursor-pointer"
            />
          </div>

          <div className="space-y-2 min-w-0">
            <label className="text-xs font-medium text-white/65 block">
              Скорость игры
            </label>
            <div className="gb-seg-md w-full">
              {(
                [
                  { spd: 1, label: 'Обычная' },
                  { spd: 1.5, label: 'Быстрее' },
                  { spd: 2, label: 'Очень быстро' },
                ] as const
              ).map(({ spd, label }) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => onChange({ speedMultiplier: spd })}
                  className={`gb-seg-md-btn flex-1 ${
                    prefs.speedMultiplier === spd
                      ? 'bg-white text-[#070A12] font-bold'
                      : 'text-white/65 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <label className="flex items-center justify-between gap-4 pt-1 cursor-pointer">
          <div className="min-w-0">
            <div className="text-sm font-medium text-white">
              Мягкий звук
            </div>
            <div className="text-xs text-white/60">
              Убирает резкий писк старых игр — приятнее играть в наушниках.
            </div>
          </div>
          <input
            type="checkbox"
            checked={prefs.warmTvAudio}
            onChange={(e) => onChange({ warmTvAudio: e.target.checked })}
            className="ps5-toggle"
          />
        </label>
      </section>

      {/* Simple On-Screen Controls */}
      <section id="settings-touch" className="scroll-mt-16 rounded-3xl ps5-glass p-4 sm:p-6 space-y-5">
        <h3 className={`${SECTION_TITLE_CLASS} flex items-center gap-2`}>
          <Gamepad2 className="w-4 h-4 sm:w-5 sm:h-5 text-white/60 shrink-0" />
          Кнопки на экране
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
          <div className="space-y-2 min-w-0">
            <label className="text-xs font-medium text-white/65 block">
              Когда показывать
            </label>
            <div className="gb-seg-md w-full">
              {(
                [
                  { id: 'auto', label: 'Авто' },
                  { id: 'always', label: 'Всегда' },
                  { id: 'hidden', label: 'Скрыть' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChange({ touchVisibility: opt.id })}
                  className={`gb-seg-md-btn flex-1 ${
                    prefs.touchVisibility === opt.id
                      ? 'bg-white text-[#070A12] font-bold'
                      : 'text-white/65 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 min-w-0">
            <label className="text-xs font-medium text-white/65 block">
              Расположение на телефоне
            </label>
            <div className="gb-seg-md w-full">
              {(
                [
                  { id: 'auto', label: 'Авто' },
                  { id: 'overlay', label: 'Поверх игры' },
                  { id: 'side', label: 'По бокам' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChange({ touchLayout: opt.id })}
                  className={`gb-seg-md-btn flex-1 ${
                    prefs.touchLayout === opt.id
                      ? 'bg-white text-[#070A12] font-bold'
                      : 'text-white/65 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <label className="flex items-center justify-between gap-4 pt-1 cursor-pointer">
          <div>
            <div className="text-sm font-medium text-white">
              Лёгкая вибрация при нажатии
            </div>
            <div className="text-xs text-white/60">
              Кнопки на экране телефона ощущаются как настоящий геймпад.
            </div>
          </div>
          <input
            type="checkbox"
            checked={prefs.hapticFeedback}
            onChange={(e) => onChange({ hapticFeedback: e.target.checked })}
            className="ps5-toggle"
          />
        </label>
      </section>

      {/* PWA Installation & Offline Mode */}
      <section id="settings-offline" className="scroll-mt-16 rounded-3xl ps5-glass p-4 sm:p-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4">
          <div className="min-w-0 flex-1">
            <h3 className={`${SECTION_TITLE_CLASS} flex items-center gap-2`}>
              <WifiOff className="w-4 h-4 sm:w-5 sm:h-5 text-white/60 shrink-0" />
              Игра без интернета
            </h3>
            <p className={`${SECTION_HINT_CLASS} mt-1 leading-relaxed`}>
              Установите приложение на экран — сохранённые игры и прогресс будут работать даже в дороге без сети.
            </p>
          </div>
          <PWAInstallSectionStatus />
        </div>
      </section>

      {/* Data Reset */}
      <section id="settings-data" className="scroll-mt-16 rounded-3xl ps5-glass p-4 sm:p-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4">
          <div className="min-w-0 flex-1">
            <h3 className={`${SECTION_TITLE_CLASS} flex items-center gap-2`}>
              <Trash2 className="w-4 h-4 sm:w-5 sm:h-5 text-white/60 shrink-0" />
              Данные и сброс
            </h3>
            <p className={`${SECTION_HINT_CLASS} mt-1 leading-relaxed`}>
              Удалит сохранения, скриншоты, избранное, постеры, настройки, кэш игр и обложек, затем перезагрузит страницу. Папки и диски в «Источниках» останутся.
            </p>
          </div>
          {onClearAllData && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {confirmClearAll ? (
                <>
                  <button
                    type="button"
                    disabled={clearingAll}
                    onClick={() => void handleClearAll()}
                    className="gb-ctrl-md bg-[#E11D48] hover:bg-[#BE123C] border-[#E11D48] text-white font-bold"
                  >
                    {clearingAll ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                    <span>{clearingAll ? 'Очистка…' : 'Да, очистить всё'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={clearingAll}
                    onClick={() => setConfirmClearAll(false)}
                    className="gb-ctrl-md bg-white/[0.045] backdrop-blur-xl hover:bg-white/[0.08] border-white/[0.09] text-white/85"
                  >
                    <span>Отмена</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="gb-ctrl-md bg-[#E11D48]/15 hover:bg-[#E11D48]/25 border-[#E11D48]/45 text-[#FDA4AF] font-bold"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Очистить всё</span>
                </button>
              )}
            </div>
          )}
        </div>

        {(onExportProfile || onImportProfile) && (
          <div className="pt-3 border-t border-white/[0.08] flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4">
            <div className="min-w-0 flex-1">
              <h3 className={`${SECTION_TITLE_CLASS} flex items-center gap-2`}>
                <Download className="w-4 h-4 sm:w-5 sm:h-5 text-white/60 shrink-0" />
                Профиль и перенос между устройствами
              </h3>
              <p className={`${SECTION_HINT_CLASS} mt-1 leading-relaxed`}>
                Избранное, коллекции, постеры, сохранения, скриншоты, читы и настройки в одном JSON-файле. При импорте данные объединяются с текущими.
              </p>
              {profileStatus && (
                <p
                  role="status"
                  className={`mt-2 text-xs font-medium ${
                    profileStatus.isError ? 'text-[#FDA4AF]' : 'text-[#6EE7B7]'
                  }`}
                >
                  {profileStatus.text}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onExportProfile && (
                <button
                  type="button"
                  disabled={profileBusy !== null}
                  onClick={() => void handleExportProfile()}
                  className="gb-ctrl-md bg-white/[0.045] backdrop-blur-xl hover:bg-white/[0.08] border-white/[0.09] text-white/85"
                >
                  {profileBusy === 'export' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  <span>Скачать профиль</span>
                </button>
              )}
              {onImportProfile && (
                <>
                  <input
                    ref={profileInputRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => {
                      void handleProfileFilePicked(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={profileBusy !== null}
                    onClick={() => profileInputRef.current?.click()}
                    className="gb-ctrl-md bg-white/[0.045] backdrop-blur-xl hover:bg-white/[0.08] border-white/[0.09] text-white/85"
                  >
                    {profileBusy === 'import' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4" />
                    )}
                    <span>Загрузить профиль</span>
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Collapsible Advanced Section for Power Users */}
      <section id="settings-advanced" className="scroll-mt-16 space-y-4">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="w-full flex items-center justify-between gap-4 rounded-3xl ps5-glass hover:border-white/25 px-5 py-4 text-left transition-colors cursor-pointer"
        >
          <div>
            <div className="text-sm font-semibold text-white flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-white/60 shrink-0" />
              Расширенные настройки (для знатоков)
            </div>
            <div className="text-xs text-white/55 mt-0.5">
              Регион приставки 50/60 Гц, тонкая настройка фильтров, скин кнопок и предпросмотр
            </div>
          </div>
          <ChevronDown
            className={`w-5 h-5 text-white/65 shrink-0 transition-transform duration-200 ${
              showAdvanced ? 'rotate-180' : ''
            }`}
          />
        </button>

        {showAdvanced && (
          <div className="rounded-3xl ps5-glass p-5 sm:p-6 space-y-8">
            {/* Console Timing & Region */}
            <div className="space-y-3">
              <div>
                <h4 className="text-sm font-bold text-white">
                  Регион приставки и частота (50 / 60 Гц)
                </h4>
                <p className="text-xs text-white/55 mt-0.5">
                  Определяет скорость музыки и физики для старых 8-битных игр.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-stretch">
                {(Object.values(REGION_PROFILES) as Array<
                  (typeof REGION_PROFILES)[ConsoleRegion]
                >).map((prof) => {
                  const active = prefs.region === prof.id;
                  return (
                    <button
                      key={prof.id}
                      type="button"
                      onClick={() => onChange({ region: prof.id })}
                      className={`h-full flex flex-col justify-start rounded-2xl border p-4 text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-white border-white text-[#070B16] shadow-[0_10px_28px_rgba(255,255,255,0.14)]'
                          : 'ps5-glass border-white/[0.09] hover:border-white/25 text-white'
                      }`}
                    >
                      <div className="text-xs sm:text-sm font-bold">{prof.label}</div>
                      <div
                        className={`text-xs mt-1 leading-relaxed ${
                          active ? 'text-[#070B16]/72' : 'text-white/60'
                        }`}
                      >
                        {prof.description}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Extra Aspect & Overscan */}
            <div className="space-y-3">
              <label className="text-xs font-medium text-white/60 block">
                Точные пропорции кадра
              </label>
              <div className="gb-seg-md w-full sm:w-auto">
                {(
                  [
                    { id: 'auto', label: 'Родной' },
                    { id: '4:3', label: '4:3' },
                    { id: '8:7', label: '8:7' },
                    { id: 'stretch', label: 'Растянуть' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChange({ aspect: opt.id })}
                    className={`gb-seg-md-btn flex-1 ${
                      prefs.aspect === opt.id
                        ? 'bg-white text-[#070A12] font-bold'
                        : 'text-white/60 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <label className="flex items-center justify-between gap-4 pt-2 cursor-pointer">
                <div>
                  <div className="text-sm font-medium text-white">
                    Обрезка краёв экрана (Overscan)
                  </div>
                  <div className="text-xs text-white/60">
                    Скрывает крайние 8 пикселей с артефактами прокрутки.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.overscanCrop}
                  onChange={(e) => onChange({ overscanCrop: e.target.checked })}
                  className="ps5-toggle"
                />
              </label>
            </div>

            {/* Multi-Pass GPU Controls */}
            <div className="space-y-4">
              <label className="flex items-center justify-between gap-4 cursor-pointer">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white">
                    Тонкая настройка обработки изображения (GPU)
                  </div>
                  <div className="text-xs text-white/55 mt-0.5">
                    Ручной выбор алгоритмов сглаживания, свечения и полос сканирования.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={gfx.enabled && gfx.preset !== 'off'}
                  onChange={(e) => handleToggleGfxMaster(e.target.checked)}
                  className="ps5-toggle"
                />
              </label>

              {gfx.enabled && gfx.preset !== 'off' && (
                <div className="space-y-4 pt-1">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 items-stretch">
                    {GRAPHICS_MODEL_PRESETS.map((preset) => {
                      const active = gfx.preset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            onChange({ graphicsModel: applyGraphicsPreset(preset.id) })
                          }
                          className={`h-full flex flex-col justify-start rounded-2xl border p-3.5 text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-white border-white text-[#070B16] shadow-[0_8px_24px_rgba(255,255,255,0.14)]'
                              : 'ps5-glass border-white/[0.09] hover:border-white/25 text-white'
                          }`}
                        >
                          <div className="w-full flex items-center justify-between gap-2">
                            <span className="text-xs font-bold truncate">{preset.label}</span>
                            <span
                              className={`text-[10px] font-mono shrink-0 ${
                                active ? 'text-[#2563EB] font-bold' : 'text-white/65'
                              }`}
                            >
                              {preset.tag}
                            </span>
                          </div>
                          <span
                            className={`block mt-1.5 text-[11px] leading-snug line-clamp-2 ${
                              active ? 'text-[#070B16]/70' : 'text-white/55'
                            }`}
                          >
                            {preset.description}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                    <div className="space-y-2 min-w-0">
                      <label className="text-xs font-medium text-white/60 block">
                        Алгоритм сглаживания краёв
                      </label>
                      <div className="gb-seg-md w-full">
                        {(
                          [
                            { id: 'none', label: 'Выкл.' },
                            { id: 'sharp_bilinear', label: 'Sharp' },
                            { id: 'xbr_edge', label: 'xBR 5×5' },
                            { id: 'scale_fx_hd', label: 'ScaleFX' },
                            { id: 'vector_edge', label: 'VectorEdge' },
                          ] as Array<{ id: GraphicsUpscaleAlgo; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => updateGfx({ upscaleAlgo: opt.id })}
                            className={`gb-seg-md-btn flex-1 ${
                              gfx.upscaleAlgo === opt.id
                                ? 'bg-white text-[#070A12] font-bold'
                                : 'text-white/60 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2 min-w-0">
                      <label className="text-xs font-medium text-white/60 block">
                        Сетка экрана
                      </label>
                      <div className="gb-seg-md w-full">
                        {(
                          [
                            { id: 'none', label: 'Нет' },
                            { id: 'aperture', label: 'Кинескоп' },
                            { id: 'lcd_grid', label: 'ЖК' },
                          ] as Array<{ id: GraphicsMaskMode; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => updateGfx({ crtMask: opt.id })}
                            className={`gb-seg-md-btn flex-1 ${
                              gfx.crtMask === opt.id
                                ? 'bg-white text-[#070A12] font-bold'
                                : 'text-white/60 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <label className="flex items-center justify-between gap-4 cursor-pointer">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-white">
                        Сглаживание шахматной полупрозрачности (De-Dither)
                      </div>
                      <div className="text-xs text-white/60">
                        Убирает полосы на водопадах и тенях в играх Sega MD и SNES.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={gfx.deDither}
                      onChange={(e) => updateGfx({ deDither: e.target.checked })}
                      className="ps5-toggle"
                    />
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-white/60">Резкость</span>
                        <span className="font-mono tabular-nums text-white">
                          {Math.round(gfx.edgeSharpness * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(gfx.edgeSharpness * 100)}
                        onChange={(e) => updateGfx({ edgeSharpness: Number(e.target.value) / 100 })}
                        className="w-full accent-white cursor-pointer"
                      />
                    </div>

                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-white/60">Сочность цветов</span>
                        <span className="font-mono tabular-nums text-white">
                          {Math.round(gfx.colorBoost * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(gfx.colorBoost * 100)}
                        onChange={(e) => updateGfx({ colorBoost: Number(e.target.value) / 100 })}
                        className="w-full accent-white cursor-pointer"
                      />
                    </div>

                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-white/60">Свечение (Bloom)</span>
                        <span className="font-mono tabular-nums text-white">
                          {Math.round(gfx.bloomIntensity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(gfx.bloomIntensity * 100)}
                        onChange={(e) => updateGfx({ bloomIntensity: Number(e.target.value) / 100 })}
                        className="w-full accent-white cursor-pointer"
                      />
                    </div>

                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-white/60">Полосы старого ТВ</span>
                        <span className="font-mono tabular-nums text-white">
                          {Math.round(gfx.scanlines * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(gfx.scanlines * 100)}
                        onChange={(e) => updateGfx({ scanlines: Number(e.target.value) / 100 })}
                        className="w-full accent-white cursor-pointer"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Virtual Pad Skin & Opacity */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
              <div className="space-y-2 min-w-0">
                <label className="text-xs font-medium text-white/60 block">
                  Вид кнопок (по умолчанию выбирается сам под игру)
                </label>
                <div className="gb-seg-md w-full overflow-x-auto no-scrollbar">
                  {(
                    [
                      { id: 'dendy', label: 'Денди' },
                      { id: 'sega', label: 'Sega 6' },
                      { id: 'snes', label: 'SNES' },
                      { id: 'gba', label: 'GBA' },
                      { id: 'nintendo', label: 'GB' },
                      { id: 'sms', label: 'SMS' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChange({ virtualSkin: opt.id })}
                      className={`gb-seg-md-btn flex-1 ${
                        prefs.virtualSkin === opt.id
                          ? 'bg-white text-[#070A12] font-bold'
                          : 'text-white/60 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 min-w-0">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-white/60">Прозрачность кнопок</span>
                  <span className="font-mono tabular-nums text-white">
                    {Math.round((prefs.overlayOpacity ?? 0.68) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={25}
                  max={95}
                  value={Math.round((prefs.overlayOpacity ?? 0.68) * 100)}
                  onChange={(e) => onChange({ overlayOpacity: Number(e.target.value) / 100 })}
                  className="w-full accent-white cursor-pointer"
                />
              </div>
            </div>
          </div>
        )}
      </section>

      <section id="settings-about" className="scroll-mt-16 rounded-3xl ps5-glass p-4 sm:p-6 space-y-1.5">
        <h2 className={`${SECTION_TITLE_CLASS} flex items-center gap-2`}>
          <Info className="w-4 h-4 sm:w-5 sm:h-5 text-white/60 shrink-0" />
          О приложении
        </h2>
        <div className="text-xs text-white/70 leading-relaxed">
          РетроБокс 8-Бит · версия {APP_VERSION} · сборка {formatBuildStamp(BUILD_STAMP)}
        </div>
        <div className="text-[11px] text-white/50 leading-relaxed break-words">
          {servedBuild?.bundle
            ? `Сервер отдаёт: ${servedBuild.bundle.replace('assets/', '')}${servedBuild.stamp ? ` · ${formatBuildStamp(servedBuild.stamp)}` : ''}`
            : 'Статический режим (роутер/сайт): версия определяется по сборке выше.'}
        </div>
      </section>
    </div>
  );
};

const PWAInstallSectionStatus: React.FC = () => {
  const { isInstalled, isInstallable, isIOS, isInIframe, offlineReady } = usePWAInstall();
  const isOnline = useOnlineStatus();

  return (
    <div className="flex flex-col items-start gap-2 shrink-0 max-w-full">
      <div className="flex flex-wrap items-center gap-2.5">
        <span
          className={`text-xs font-mono font-semibold ${
            !isOnline
              ? 'text-[#F59E0B]'
              : offlineReady
                ? 'text-[#34D399]'
                : 'text-white/60'
          }`}
        >
          {!isOnline
            ? 'Офлайн-режим'
            : offlineReady
              ? isInstalled
                ? 'Установлено · Офлайн готов'
                : 'Офлайн-кэш готов'
              : 'Подготовка офлайн-кэша…'}
        </span>
        <PWAInstallButton />
      </div>
      {!isInstalled && isInIframe && (
        <span className="text-[11px] text-white/60 leading-snug max-w-md">
          В окне предпросмотра браузер блокирует установку PWA. Откройте ссылку в отдельной вкладке браузера — там появится кнопка установки.
        </span>
      )}
      {!isInstalled && !isInIframe && !isInstallable && !isIOS && (
        <span className="text-[11px] text-white/60">
          Откройте меню браузера → «Установить приложение».
        </span>
      )}
    </div>
  );
};
