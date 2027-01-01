export type ConsolePlatformId =
  | 'nes'
  | 'md'
  | 'sms'
  | 'snes'
  | 'gb'
  | 'gbc'
  | 'gba';

export type RetroArchCoreName =
  | 'fceumm'
  | 'genesis_plus_gx'
  | 'snes9x'
  | 'gambatte'
  | 'mgba';

export interface PlatformMeta {
  id: ConsolePlatformId;
  label: string;
  shortLabel: string;
  badge: string;
  extensions: string[];
  retroCore: RetroArchCoreName;
  aspect: '4:3' | '8:7' | '3:2' | '10:9';
  recommendedSkin: 'nintendo' | 'dendy' | 'sega';
}

export const PLATFORMS: Record<ConsolePlatformId, PlatformMeta> = {
  nes: {
    id: 'nes',
    label: 'NES / Денди / Famicom',
    shortLabel: 'NES / Денди',
    badge: 'NES',
    extensions: ['.nes', '.unf', '.fds', '.fc'],
    retroCore: 'fceumm',
    aspect: '4:3',
    recommendedSkin: 'dendy',
  },
  md: {
    id: 'md',
    label: 'Sega Mega Drive / Genesis',
    shortLabel: 'Sega Mega Drive',
    badge: 'SEGA',
    extensions: ['.md', '.bin', '.gen', '.smd'],
    retroCore: 'genesis_plus_gx',
    aspect: '4:3',
    recommendedSkin: 'sega',
  },
  sms: {
    id: 'sms',
    label: 'Sega Master System / Game Gear',
    shortLabel: 'Sega SMS / GG',
    badge: 'SMS',
    extensions: ['.sms', '.gg'],
    retroCore: 'genesis_plus_gx',
    aspect: '4:3',
    recommendedSkin: 'sega',
  },
  snes: {
    id: 'snes',
    label: 'Super Nintendo (SNES)',
    shortLabel: 'Super Nintendo',
    badge: 'SNES',
    extensions: ['.sfc', '.smc', '.fig', '.swc'],
    retroCore: 'snes9x',
    aspect: '4:3',
    recommendedSkin: 'nintendo',
  },
  gb: {
    id: 'gb',
    label: 'Game Boy',
    shortLabel: 'Game Boy',
    badge: 'GB',
    extensions: ['.gb'],
    retroCore: 'gambatte',
    aspect: '10:9',
    recommendedSkin: 'nintendo',
  },
  gbc: {
    id: 'gbc',
    label: 'Game Boy Color',
    shortLabel: 'Game Boy Color',
    badge: 'GBC',
    extensions: ['.gbc'],
    retroCore: 'gambatte',
    aspect: '10:9',
    recommendedSkin: 'nintendo',
  },
  gba: {
    id: 'gba',
    label: 'Game Boy Advance',
    shortLabel: 'GBA',
    badge: 'GBA',
    extensions: ['.gba'],
    retroCore: 'mgba',
    aspect: '3:2',
    recommendedSkin: 'nintendo',
  },
};

export const ALL_SUPPORTED_ROM_EXTENSIONS = [
  '.nes',
  '.unf',
  '.fds',
  '.fc',
  '.md',
  '.bin',
  '.gen',
  '.smd',
  '.sms',
  '.gg',
  '.sfc',
  '.smc',
  '.fig',
  '.swc',
  '.gb',
  '.gbc',
  '.gba',
];

export function normalizeAndroidCopySuffix(fileName: string): string {
  // Handle Android / browser download duplicates like "Super Mario.nes (1)" or "game.nes.bin"
  return fileName
    .trim()
    .replace(/\s+\(\d+\)$/i, '')
    .replace(/\s+\[\d+\]$/i, '');
}

export function detectPlatformFromFileName(fileName: string): ConsolePlatformId | null {
  const normalized = normalizeAndroidCopySuffix(fileName).toLowerCase();
  for (const meta of Object.values(PLATFORMS)) {
    if (meta.extensions.some((ext) => normalized.endsWith(ext))) {
      return meta.id;
    }
  }
  return null;
}

export function isSupportedRomFileName(fileName: string): boolean {
  return detectPlatformFromFileName(fileName) !== null;
}
