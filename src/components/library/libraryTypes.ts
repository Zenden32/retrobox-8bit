import type { CatalogVariantRef } from '../../emulator/catalogIdentity';
import type { ConsolePlatformId } from '../../emulator/platforms';
import type { RomCatalogItem } from '../../emulator/homebrewRoms';
import type { BrowserIndexedGame } from '../../emulator/networkShareClient';
import type { ParsedNesRom } from '../../emulator/romParser';
import type {
  CapturedScreenshot,
  GameUserMeta,
  StoredNetworkGame,
  UserCollection,
} from '../../emulator/storage';

export interface RegisteredFolderDto {
  id: string;
  path: string;
  label: string;
  defaultPlatform: ConsolePlatformId | 'auto';
  addedAt: number;
  lastScanAt: number;
  totalGames: number;
  matchedArtCount: number;
  scanning: boolean;
  error?: string;
}

export interface LocalFolderGameDto {
  id: string;
  folderId: string;
  filePath: string;
  relativePath: string;
  subfolder: string;
  fileName: string;
  title: string;
  searchTitle: string;
  platform: ConsolePlatformId;
  platformLabel: string;
  sizeKb: number;
  ext: string;
  coverUrl: string | null;
  screenshots: string[];
  description: string;
  developer: string;
  year: string;
  genre: string;
  players: string;
  mapperInfo?: string;
  crc32?: string;
  metaStatus: 'basic' | 'enriched';
  canonicalKey?: string;
  variants?: CatalogVariantRef[];
  duplicateCount?: number;
}

export interface ScanProgressDto {
  scanning: boolean;
  folderId: string | null;
  folderLabel: string;
  scannedDirs: number;
  foundGames: number;
  matchedLocalArt: number;
  enrichingBatch: boolean;
  enrichDone: number;
  enrichTotal: number;
  lastError: string | null;
}

export interface CacheStats {
  cachedRomsCount: number;
  cachedRomsMb: number;
  cachedThumbsCount: number;
}

export interface GameMetaSeedInfo {
  title?: string;
  platform?: ConsolePlatformId;
  genre?: string;
  coverUrl?: string;
}

export interface LibraryPanelProps {
  roms: RomCatalogItem[];
  activeRomId: string | null;
  userMeta: Record<string, GameUserMeta>;
  collections: UserCollection[];
  onSelectRom: (rom: RomCatalogItem) => void;
  onInstallAndPlayLocal: (
    parsed: ParsedNesRom,
    meta: {
      title: string;
      description: string;
      coverImage?: string;
      screenshots?: string[];
      sourceKey?: string;
      year?: string;
      developer?: string;
      genre?: string;
    }
  ) => Promise<void>;
  onEnrichSavedRom?: (romId: string) => Promise<void>;
  onBatchEnrichSavedRoms?: (romIds: string[]) => Promise<number>;
  onDeleteRom: (romId: string) => void;
  onClearBrowserCache: () => Promise<void>;
  onToggleFavorite: (gameKey: string, info: GameMetaSeedInfo) => void;
  onToggleGameCollection: (gameKey: string, collectionId: string, info: GameMetaSeedInfo) => void;
  onCreateCollection: (name: string) => void;
  onDeleteCollection: (id: string) => void;
  onNotify: (msg: string, isError?: boolean) => void;
  embedded?: boolean;
  allScreenshots?: CapturedScreenshot[];
  onSetCustomCover?: (gameKey: string, info: GameMetaSeedInfo, coverUrl: string | null) => void;
  onDeleteScreenshot?: (id: string) => void;
}

export type LibraryMode = 'all' | 'sources' | 'folders' | 'network' | 'saved';
export type UnifiedSourceFilter = 'all' | 'cache' | 'local' | 'network' | 'browser';

export interface UnifiedDisplayItem {
  id: string;
  sourceOrigin: 'cache' | 'local' | 'network' | 'browser';
  sourceId?: string;
  sourceLabel: string;
  fileName: string;
  relativePath?: string;
  subfolder?: string;
  title: string;
  platform: ConsolePlatformId;
  platformLabel: string;
  sizeKb: number;
  sizeLabel: string;
  coverUrl: string | null;
  screenshots: string[];
  description: string;
  developer: string;
  year: string;
  genre: string;
  players: string;
  mapperInfo?: string;
  crc32?: string;
  metaStatus?: 'basic' | 'enriched';
  filePath?: string;
  fileUrl?: string;
  sourceKey?: string;
  sourceKeys?: string[];
  canonicalKey: string;
  isCached: boolean;
  cachedRom?: RomCatalogItem;
  browserGame?: BrowserIndexedGame;
  clientNetGame?: StoredNetworkGame;
  variants?: CatalogVariantRef[];
  duplicateCount?: number;
}

export type LibraryDetailTarget =
  | { kind: 'unified'; item: UnifiedDisplayItem }
  | { kind: 'local'; item: LocalFolderGameDto }
  | { kind: 'browser'; item: BrowserIndexedGame & { variants?: CatalogVariantRef[]; duplicateCount?: number } }
  | { kind: 'saved'; item: RomCatalogItem & { variants?: CatalogVariantRef[]; duplicateCount?: number } }
  | null;
