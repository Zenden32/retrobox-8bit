export type GraphicsUpscaleAlgo = 'none' | 'sharp_bilinear' | 'xbr_edge' | 'scale_fx_hd' | 'vector_edge';
export type GraphicsMaskMode = 'none' | 'aperture' | 'lcd_grid';
export type GraphicsModelPreset =
  | 'off'
  | 'pixel_crisp'
  | 'hd_neural_edges'
  | 'sega_dedither'
  | 'vector_edge_hd'
  | 'crt_trinitron'
  | 'handheld_lcd'
  | 'custom';

export interface GraphicsModelConfig {
  enabled: boolean;
  preset: GraphicsModelPreset;
  upscaleAlgo: GraphicsUpscaleAlgo;
  deDither: boolean;
  edgeSharpness: number; // 0..1
  colorBoost: number; // 0..1
  bloomIntensity: number; // 0..1
  scanlines: number; // 0..1
  crtMask: GraphicsMaskMode;
}

export const DEFAULT_GRAPHICS_MODEL: GraphicsModelConfig = {
  enabled: false,
  preset: 'off',
  upscaleAlgo: 'xbr_edge',
  deDither: false,
  edgeSharpness: 0.45,
  colorBoost: 0.25,
  bloomIntensity: 0.12,
  scanlines: 0,
  crtMask: 'none',
};

export interface GraphicsPresetInfo {
  id: Exclude<GraphicsModelPreset, 'off' | 'custom'>;
  label: string;
  tag: string;
  description: string;
  config: Omit<GraphicsModelConfig, 'enabled' | 'preset'>;
}

export const GRAPHICS_MODEL_PRESETS: GraphicsPresetInfo[] = [
  {
    id: 'pixel_crisp',
    label: 'Чёткие пиксели (Sharp Core)',
    tag: 'Оригинал HD',
    description: 'Субпиксельное выравнивание без мерцания, аккуратная резкость и чистый цвет без искажения формы пикселей.',
    config: {
      upscaleAlgo: 'sharp_bilinear',
      deDither: false,
      edgeSharpness: 0.48,
      colorBoost: 0.24,
      bloomIntensity: 0.06,
      scanlines: 0,
      crtMask: 'none',
    },
  },
  {
    id: 'hd_neural_edges',
    label: 'HD Контуры (xBR-Edge 5×5)',
    tag: 'Сглаживание',
    description: 'Многонаправленная реконструкция диагоналей 5×5: убирает «лесенки» спрайтов и фонов, сохраняя 1px шрифты.',
    config: {
      upscaleAlgo: 'xbr_edge',
      deDither: false,
      edgeSharpness: 0.68,
      colorBoost: 0.45,
      bloomIntensity: 0.26,
      scanlines: 0,
      crtMask: 'none',
    },
  },
  {
    id: 'sega_dedither',
    label: '16-Бит Ремастер (De-Dither)',
    tag: 'Sega / SNES',
    description: 'Распознаёт шахматный дизеринг и объединяет его в плавные переходы со сглаженными краями и мягким свечением.',
    config: {
      upscaleAlgo: 'scale_fx_hd',
      deDither: true,
      edgeSharpness: 0.78,
      colorBoost: 0.68,
      bloomIntensity: 0.48,
      scanlines: 0,
      crtMask: 'none',
    },
  },
  {
    id: 'vector_edge_hd',
    label: 'Векторный контур (VectorEdge 4×)',
    tag: 'Новый алгоритм',
    description: 'Реконструирует диагональные границы по структурному тензору с субпиксельным сглаживанием, сохраняя 1px шрифты, тонкие линии и дизеринг.',
    config: {
      upscaleAlgo: 'vector_edge',
      deDither: true,
      edgeSharpness: 0.42,
      colorBoost: 0.38,
      bloomIntensity: 0.2,
      scanlines: 0,
      crtMask: 'none',
    },
  },
  {
    id: 'crt_trinitron',
    label: 'Кинескоп Trinitron Pro',
    tag: 'ЭЛТ + Bloom',
    description: 'Апертурная решётка, мягкое свечение ярких спрайтов и точные строки развёртки 240p без муара.',
    config: {
      upscaleAlgo: 'sharp_bilinear',
      deDither: true,
      edgeSharpness: 0.25,
      colorBoost: 0.3,
      bloomIntensity: 0.36,
      scanlines: 0.58,
      crtMask: 'aperture',
    },
  },
  {
    id: 'handheld_lcd',
    label: 'Портативный IPS / LCD',
    tag: 'GBA / GBC',
    description: 'Чёткая пиксельная сетка матрицы портативных консолей с глубоким контрастом и защитой от блёклости.',
    config: {
      upscaleAlgo: 'sharp_bilinear',
      deDither: false,
      edgeSharpness: 0.3,
      colorBoost: 0.26,
      bloomIntensity: 0.08,
      scanlines: 0,
      crtMask: 'lcd_grid',
    },
  },
];

export function applyGraphicsPreset(preset: GraphicsModelPreset): GraphicsModelConfig {
  if (preset === 'off') {
    return { ...DEFAULT_GRAPHICS_MODEL, enabled: false, preset: 'off' };
  }
  const found = GRAPHICS_MODEL_PRESETS.find((p) => p.id === preset);
  if (!found) {
    return { ...DEFAULT_GRAPHICS_MODEL, enabled: true, preset: 'custom' };
  }
  return {
    enabled: true,
    preset: found.id,
    ...found.config,
  };
}
