import type { CatalogVariantRef } from '../../emulator/catalogIdentity';
import type { ConsolePlatformId } from '../../emulator/platforms';
import type { RomCatalogItem } from '../../emulator/homebrewRoms';
import type { ParsedNesRom } from '../../emulator/romParser';
import type {
  CapturedScreenshot,
  GameUserMeta,
  StoredNetworkGame,
  UserCollection,
} from '../../emulator/storage';

export interface InternetGameItem {
  id: string;
  source: 'emuland' | 'emurussia' | 'archive' | 'custom_url' | 'dat';
  sourceLabel: string;
  platform: ConsolePlatformId | 'other';
  platformLabel: string;
  title: string;
  description: string;
  developer: string;
  year: string;
  genre: string;
  players: string;
  coverUrl: string | null;
  screenshots?: string[];
  romUrl: string | null;
  romFileName: string | null;
  emulandPath?: string;
  archiveIdentifier?: string;
  archiveSearchHint?: string;
  networkGameId?: string;
  crc32?: string;
  sizeLabel?: string;
  pageUrl?: string;
  cacheKey?: string;
  isCached?: boolean;
  canonicalKey?: string;
  variants?: CatalogVariantRef[];
  duplicateCount?: number;
  clientNetworkGame?: StoredNetworkGame;
  builtinRank?: number;
  platformRank?: number;
  popRank?: number;
  bestRank?: number;
}

export interface PackExportStatusUi {
  running: boolean;
  phase: 'idle' | 'scanning' | 'downloading' | 'saving' | 'done' | 'stopped' | 'error';
  outputDir: string;
  done: number;
  total: number;
  downloadedRoms: number;
  downloadedImages: number;
  skipped: number;
  failed: number;
  currentPlatform: string;
  currentTitle: string;
  recentErrors: string[];
  errorMessage: string | null;
  startedAt: number | null;
  finishedAt: number | null;
}

export const PACK_PLATFORM_OPTIONS: Array<{ id: ConsolePlatformId; label: string }> = [
  { id: 'nes', label: 'NES / Денди' },
  { id: 'md', label: 'Sega MD' },
  { id: 'snes', label: 'SNES' },
  { id: 'gb', label: 'GB' },
  { id: 'gbc', label: 'GBC' },
  { id: 'gba', label: 'GBA' },
  { id: 'sms', label: 'SMS' },
];

export const PACK_WINDOWS_COMMAND = '.\\export-full-pack.ps1';

export interface MetaSeedInfo {
  title?: string;
  platform?: ConsolePlatformId;
  genre?: string;
  coverUrl?: string;
}

export interface DatabasePanelProps {
  cachedRoms: RomCatalogItem[];
  userMeta?: Record<string, GameUserMeta>;
  collections?: UserCollection[];
  onToggleFavorite?: (gameKey: string, info: MetaSeedInfo) => void;
  onToggleGameCollection?: (gameKey: string, collectionId: string, info: MetaSeedInfo) => void;
  onPlayCachedRom: (rom: RomCatalogItem) => void;
  onInstallAndPlayRemote: (
    parsed: ParsedNesRom,
    meta: {
      title: string;
      description: string;
      coverImage?: string;
      screenshots?: string[];
      sourceKey?: string;
      year?: string;
      developer?: string;
    }
  ) => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
  hideTitle?: boolean;
  allScreenshots?: CapturedScreenshot[];
  onSetCustomCover?: (gameKey: string, info: MetaSeedInfo, coverUrl: string | null) => void;
  onDeleteScreenshot?: (id: string) => void;
  launchRequest?: {
    nonce: number;
    title: string;
    platform: ConsolePlatformId;
    archiveSearchHint?: string;
  } | null;
}

export type DbMode = 'search' | 'import';

export const QUICK_QUERIES = ['Mario', 'Contra', 'Sonic', 'Battle City', 'Chip', 'Aladdin', 'Tetris'];
export const PAGE_SIZE = 18;
export const CATALOG_SECTIONS: Array<{ id: string; label: string }> = [
  { id: 'top', label: 'Популярные' },
  { id: 'best', label: 'Лучшие' },
  { id: 'all', label: 'Все игры' },
  { id: '0-9', label: '0–9' },
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((ch) => ({
    id: ch.toLowerCase(),
    label: ch,
  })),
  { id: 'misc', label: 'Прочее' },
  { id: 'homebrew', label: 'Homebrew' },
];

export const PARSER_SECTIONS: Array<{ id: string; label: string }> = [
  { id: 'all', label: 'Все' },
  { id: '0-9', label: '0–9' },
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((ch) => ({
    id: ch.toLowerCase(),
    label: ch,
  })),
  { id: 'ru', label: 'А–Я' },
];
