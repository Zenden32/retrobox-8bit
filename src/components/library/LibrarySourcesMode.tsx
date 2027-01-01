import React from 'react';
import { FolderOpen, HardDrive, Loader2, Trash2 } from 'lucide-react';
import type { RomCatalogItem } from '../../emulator/homebrewRoms';
import type { GameUserMeta, UserCollection } from '../../emulator/storage';
import { NetworkSharePanel } from '../NetworkSharePanel';
import { SECTION_TITLE_CLASS } from '../PageLayout';
import type { CacheStats, GameMetaSeedInfo, LibraryMode, LibraryPanelProps } from './libraryTypes';

export interface LibrarySourcesModeProps {
  libraryMode: LibraryMode;
  roms: RomCatalogItem[];
  userMeta: Record<string, GameUserMeta>;
  collections: UserCollection[];
  listFilter: string;
  onToggleFavorite: (gameKey: string, info: GameMetaSeedInfo) => void;
  onToggleGameCollection: (gameKey: string, collectionId: string, info: GameMetaSeedInfo) => void;
  onSelectRom: (rom: RomCatalogItem) => void;
  onInstallAndPlayLocal: LibraryPanelProps['onInstallAndPlayLocal'];
  onOpenBrowserFolder: () => void;
  onOpenShareGames: (shareId: string, shareLabel: string) => void;
  onConnectLocalMount: (localPath: string) => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
  onTotalGamesChange: (total: number) => void;
  cacheStats: CacheStats | null;
  clearingCache: boolean;
  onShowCacheInAllGames: () => void;
  onClearCache: () => void;
}

export const LibrarySourcesMode: React.FC<LibrarySourcesModeProps> = ({
  libraryMode,
  roms,
  userMeta,
  collections,
  listFilter,
  onToggleFavorite,
  onToggleGameCollection,
  onSelectRom,
  onInstallAndPlayLocal,
  onOpenBrowserFolder,
  onOpenShareGames,
  onConnectLocalMount,
  onNotify,
  onTotalGamesChange,
  cacheStats,
  clearingCache,
  onShowCacheInAllGames,
  onClearCache,
}) => {
  return (
    <div className="rounded-3xl ps5-glass p-5 sm:p-6 space-y-4 min-w-0">
      {libraryMode === 'sources' && (
        <div className="flex flex-wrap items-center gap-2">
          <HardDrive className="w-4 h-4 text-white/80 shrink-0" />
          <h2 className={SECTION_TITLE_CLASS}>USB-диск и сетевые диски</h2>
          <span className="text-xs sm:text-sm text-white/60">
            Игры с USB-флешки роутера или сетевого хранилища (WebDAV/SMB).
          </span>
        </div>
      )}
      <NetworkSharePanel
        managerOnly
        roms={roms}
        userMeta={userMeta}
        collections={collections}
        listFilter={listFilter}
        onToggleFavorite={onToggleFavorite}
        onToggleGameCollection={onToggleGameCollection}
        onSelectRom={onSelectRom}
        onInstallAndPlayLocal={onInstallAndPlayLocal}
        onOpenBrowserFolder={onOpenBrowserFolder}
        onOpenShareGames={onOpenShareGames}
        onConnectLocalMount={onConnectLocalMount}
        onNotify={onNotify}
        onTotalGamesChange={onTotalGamesChange}
      />

      {/* Compact Offline Cache Management Bar */}
      <div className="rounded-2xl ps5-glass px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-2 text-white/65 tabular-nums">
          <FolderOpen className="w-4 h-4 text-white/80 shrink-0" />
          <span className="font-semibold text-white">Офлайн-кэш браузера:</span>
          <span>{Math.max(cacheStats?.cachedRomsCount || 0, roms.length)} игр</span>
          {cacheStats && cacheStats.cachedRomsMb > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>{cacheStats.cachedRomsMb} МБ</span>
            </>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {roms.length > 0 && (
            <button
              type="button"
              onClick={onShowCacheInAllGames}
              className="gb-ctrl-sm bg-white/[0.08] hover:bg-white/[0.15] border-white/[0.09] text-white"
            >
              Показать в «Все игры»
            </button>
          )}
          <button
            type="button"
            disabled={clearingCache}
            onClick={onClearCache}
            className="gb-ctrl-sm bg-white/[0.045] backdrop-blur-xl hover:bg-[#2A141A] border-white/[0.09] hover:border-[#F43F5E]/45 text-white/65 hover:text-[#FDA4AF]"
          >
            {clearingCache ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Trash2 className="w-3.5 h-3.5" />
            )}
            <span>Очистить кэш</span>
          </button>
        </div>
      </div>
    </div>
  );
};
