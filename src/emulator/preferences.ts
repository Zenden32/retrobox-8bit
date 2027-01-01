import type { AspectMode, ConsoleRegion, VideoFilter } from './emulatorEngine';
import {
  DEFAULT_GRAPHICS_MODEL,
  applyGraphicsPreset,
  type GraphicsModelConfig,
} from './graphicsModel';
import type { VirtualPadSkin } from '../components/VirtualController';
import type { ConsolePlatformId } from './platforms';

export type TouchPadVisibility = 'auto' | 'always' | 'hidden';
export type TouchPadLayoutMode = 'auto' | 'overlay' | 'side';

export interface EmulatorPreferences {
  region: ConsoleRegion;
  aspect: AspectMode;
  filter: VideoFilter;
  overscanCrop: boolean;
  volume: number;
  muted: boolean;
  warmTvAudio: boolean;
  virtualSkin: VirtualPadSkin;
  touchVisibility: TouchPadVisibility;
  touchLayout: TouchPadLayoutMode;
  overlayOpacity: number;
  hapticFeedback: boolean;
  speedMultiplier: number;
  graphicsModel: GraphicsModelConfig;
}

export const PREFS_STORAGE_KEY = 'retrobox_gb_prefs_v2';

export const DEFAULT_PREFS: EmulatorPreferences = {
  region: 'dendy',
  aspect: 'auto',
  filter: 'sharp',
  overscanCrop: false,
  volume: 0.75,
  muted: false,
  warmTvAudio: true,
  virtualSkin: 'dendy',
  touchVisibility: 'always',
  touchLayout: 'auto',
  overlayOpacity: 0.68,
  hapticFeedback: true,
  speedMultiplier: 1,
  graphicsModel: { ...DEFAULT_GRAPHICS_MODEL },
};

export function resolveVirtualSkinForPlatform(
  platform?: ConsolePlatformId | null
): VirtualPadSkin {
  switch (platform) {
    case 'md':
      return 'sega';
    case 'sms':
      return 'sms';
    case 'snes':
      return 'snes';
    case 'gba':
      return 'gba';
    case 'gb':
    case 'gbc':
      return 'nintendo';
    default:
      return 'dendy';
  }
}

export function normalizeSavedPrefs(raw: unknown): EmulatorPreferences {
  const parsed =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Partial<EmulatorPreferences>)
      : {};
  return {
    ...DEFAULT_PREFS,
    ...parsed,
    touchLayout:
      parsed.touchLayout === 'overlay' || parsed.touchLayout === 'side' || parsed.touchLayout === 'auto'
        ? parsed.touchLayout
        : DEFAULT_PREFS.touchLayout,
    overlayOpacity:
      typeof parsed.overlayOpacity === 'number' && Number.isFinite(parsed.overlayOpacity)
        ? Math.min(0.95, Math.max(0.25, parsed.overlayOpacity))
        : DEFAULT_PREFS.overlayOpacity,
    graphicsModel: {
      ...DEFAULT_GRAPHICS_MODEL,
      ...(parsed.graphicsModel ?? {}),
    },
  };
}

export function loadSavedPrefs(
  storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null
): EmulatorPreferences {
  try {
    const raw = storage?.getItem(PREFS_STORAGE_KEY);
    if (!raw) return normalizeSavedPrefs(null);
    return normalizeSavedPrefs(JSON.parse(raw));
  } catch {
    return normalizeSavedPrefs(null);
  }
}

export function savePrefs(
  prefs: EmulatorPreferences,
  storage: Pick<Storage, 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null
): void {
  try {
    storage?.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

export type GraphicsQualityTier = 'standard' | 'good' | 'great' | 'ultra';
export type ScreenStylePreset = 'modern' | 'crisp' | 'retro_tv' | 'handheld';

export const GRAPHICS_QUALITY_TIERS: Array<{
  id: GraphicsQualityTier;
  label: string;
  badge?: string;
  description: string;
}> = [
  {
    id: 'standard',
    label: 'Стандартное',
    description: 'Оригинальная картинка без обработки — работает мгновенно даже на слабых устройствах.',
  },
  {
    id: 'good',
    label: 'Хорошее',
    description: 'Ровные пиксели без мерцания и мягкая, приятная для глаз цветопередача.',
  },
  {
    id: 'great',
    label: 'Отличное',
    badge: 'Рекомендуется',
    description: 'Сглаживает «лесенки» на персонажах и фонах, сохраняя чёткий текст.',
  },
  {
    id: 'ultra',
    label: 'Превосходное',
    description: 'VectorEdge 4×: диагонали без «лесенок» на субпиксельном уровне, чистое де-дизеринг, насыщенность и мягкое свечение.',
  },
];

export function applyGraphicsQualityTier(tier: GraphicsQualityTier): Partial<EmulatorPreferences> {
  switch (tier) {
    case 'standard':
      return {
        filter: 'sharp',
        graphicsModel: applyGraphicsPreset('off'),
      };
    case 'good':
      return {
        filter: 'dendy_warm',
        graphicsModel: applyGraphicsPreset('pixel_crisp'),
      };
    case 'great':
      return {
        filter: 'hd_smooth',
        graphicsModel: applyGraphicsPreset('hd_neural_edges'),
      };
    case 'ultra':
      return {
        filter: 'hd_smooth',
        graphicsModel: applyGraphicsPreset('vector_edge_hd'),
      };
  }
}

export function detectGraphicsQualityTier(prefs: EmulatorPreferences): GraphicsQualityTier {
  const gfx = prefs.graphicsModel;
  if (!gfx?.enabled || gfx.preset === 'off') return 'standard';
  if (gfx.preset === 'pixel_crisp') return 'good';
  if (gfx.preset === 'sega_dedither' || gfx.preset === 'vector_edge_hd' || gfx.preset === 'crt_trinitron') return 'ultra';
  return 'great';
}

export const SCREEN_STYLE_PRESETS: Array<{
  id: ScreenStylePreset;
  label: string;
  description: string;
}> = [
  {
    id: 'modern',
    label: 'Современный ТВ',
    description: 'Чистая картинка на весь экран.',
  },
  {
    id: 'crisp',
    label: 'Чёткие пиксели',
    description: 'Классическая строгость без размытия.',
  },
  {
    id: 'retro_tv',
    label: 'Старый телевизор',
    description: 'Тёплое свечение и лёгкие полосы кинескопа.',
  },
  {
    id: 'handheld',
    label: 'Портативный экран',
    description: 'Атмосфера карманной приставки.',
  },
];

export function applyScreenStyle(style: ScreenStylePreset): Partial<EmulatorPreferences> {
  switch (style) {
    case 'modern':
      return {
        filter: 'hd_smooth',
        graphicsModel: applyGraphicsPreset('hd_neural_edges'),
      };
    case 'crisp':
      return {
        filter: 'sharp',
        graphicsModel: applyGraphicsPreset('pixel_crisp'),
      };
    case 'retro_tv':
      return {
        filter: 'crt',
        graphicsModel: applyGraphicsPreset('crt_trinitron'),
      };
    case 'handheld':
      return {
        filter: 'dmg_green',
        graphicsModel: applyGraphicsPreset('handheld_lcd'),
      };
  }
}

export function detectScreenStyle(prefs: EmulatorPreferences): ScreenStylePreset {
  if (prefs.filter === 'crt' || prefs.graphicsModel?.preset === 'crt_trinitron') return 'retro_tv';
  if (prefs.filter === 'dmg_green' || prefs.graphicsModel?.preset === 'handheld_lcd') return 'handheld';
  if (prefs.filter === 'sharp') return 'crisp';
  return 'modern';
}
