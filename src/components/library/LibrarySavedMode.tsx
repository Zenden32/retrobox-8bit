import React from 'react';
import { Clock, HardDrive, Loader2, Sparkles, Trash2 } from 'lucide-react';
import {
  getItemMetaKey,
  lookupGameMeta,
  type CatalogSortMode,
} from '../../emulator/catalogIdentity';
import type { RomCatalogItem } from '../../emulator/homebrewRoms';
import { PLATFORMS, type ConsolePlatformId } from '../../emulator/platforms';
import { downloadRomAsNes, downloadRomAsZip } from '../../emulator/romParser';
import type { GameUserMeta, UserCollection } from '../../emulator/storage';
import { CatalogToolbar } from '../CatalogToolbar';
import { PaginationBar } from '../PaginationBar';
import { UnifiedGameCard } from '../UnifiedGameCard';
import { formatShortPlayedAt, type CatalogPageResult } from './libraryModel';
import type {
  CacheStats,
  GameMetaSeedInfo,
  LibraryDetailTarget,
} from './libraryTypes';

export interface LibrarySavedModeProps {
  roms: RomCatalogItem[];
  activeRomId: string | null;
  userMeta: Record<string, GameUserMeta>;
  collections: UserCollection[];
  listFilter: string;
  savedQuery: string;
  setSavedQuery: (value: string) => void;
  savedPlatform: string;
  setSavedPlatform: (value: string) => void;
  savedPage: number;
  setSavedPage: (value: number) => void;
  savedGenre: string;
  setSavedGenre: (value: string) => void;
  savedSort: CatalogSortMode;
  setSavedSort: (value: CatalogSortMode) => void;
  savedHideDuplicates: boolean;
  setSavedHideDuplicates: (value: boolean) => void;
  savedCatalogResult: CatalogPageResult<RomCatalogItem>;
  savedGenreList: Array<{ name: string; count: number }>;
  recentSavedRoms: Array<{ rom: RomCatalogItem; meta: GameUserMeta | undefined }>;
  cacheStats: CacheStats | null;
  clearingCache: boolean;
  onClearCache: () => void;
  batchEnriching: boolean;
  setBatchEnriching: (value: boolean) => void;
  onBatchEnrichSavedRoms?: (romIds: string[]) => Promise<number>;
  onEnrichSavedRom?: (romId: string) => Promise<void>;
  handleEnrichSavedOne: (romId: string) => Promise<void>;
  enrichingGameId: string | null;
  collectionMenuKey: string | null;
  setCollectionMenuKey: (value: string | null) => void;
  onSelectRom: (rom: RomCatalogItem) => void;
  onToggleFavorite: (gameKey: string, info: GameMetaSeedInfo) => void;
  onToggleGameCollection: (gameKey: string, collectionId: string, info: GameMetaSeedInfo) => void;
  onDeleteRom: (romId: string) => void;
  setDetailTarget: React.Dispatch<React.SetStateAction<LibraryDetailTarget>>;
  savedListTopRef: React.RefObject<HTMLDivElement | null>;
}

export const LibrarySavedMode: React.FC<LibrarySavedModeProps> = ({
  roms,
  activeRomId,
  userMeta,
  collections,
  listFilter,
  savedQuery,
  setSavedQuery,
  savedPlatform,
  setSavedPlatform,
  savedPage,
  setSavedPage,
  savedGenre,
  setSavedGenre,
  savedSort,
  setSavedSort,
  savedHideDuplicates,
  setSavedHideDuplicates,
  savedCatalogResult,
  savedGenreList,
  recentSavedRoms,
  cacheStats,
  clearingCache,
  onClearCache,
  batchEnriching,
  setBatchEnriching,
  onBatchEnrichSavedRoms,
  onEnrichSavedRom,
  handleEnrichSavedOne,
  enrichingGameId,
  collectionMenuKey,
  setCollectionMenuKey,
  onSelectRom,
  onToggleFavorite,
  onToggleGameCollection,
  onDeleteRom,
  setDetailTarget,
  savedListTopRef,
}) => {
  return (
    <div ref={savedListTopRef} className="space-y-4 min-w-0">
      {/* Cache Summary & Clear */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.09] text-xs">
        <div className="flex flex-wrap items-center gap-x-2 text-white/60 tabular-nums">
          <HardDrive className="w-3.5 h-3.5 text-white/85 shrink-0" />
          <span className="font-medium text-white">Офлайн-кэш:</span>
          <span>{Math.max(cacheStats?.cachedRomsCount || 0, roms.length)} игр</span>
          {cacheStats && (
            <>
              <span aria-hidden="true">·</span>
              <span>{cacheStats.cachedRomsMb} МБ ROM</span>
              <span aria-hidden="true">·</span>
              <span>{cacheStats.cachedThumbsCount} скриншотов</span>
            </>
          )}
        </div>
        <button
          type="button"
          disabled={clearingCache}
          onClick={() => void onClearCache()}
          className="gb-ctrl-sm bg-white/[0.045] backdrop-blur-xl hover:bg-[#2A141A] border-white/[0.09] hover:border-[#F43F5E]/45 text-white/60 hover:text-[#FDA4AF]"
        >
          {clearingCache ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Trash2 className="w-3.5 h-3.5" />
          )}
          <span>Очистить кэш</span>
        </button>
      </div>

      {/* Quick-Resume Recent Games Strip */}
      {listFilter === 'all' && !savedQuery && recentSavedRoms.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-white/60">
            <Clock className="w-3.5 h-3.5 text-white/85" />
            <span>Недавние игры</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {recentSavedRoms.map(({ rom, meta }) => (
              <button
                key={`recent-${rom.id}`}
                type="button"
                onClick={() => onSelectRom(rom)}
                className="text-left rounded-2xl ps5-glass hover:border-white/30 p-3 flex items-center gap-3 transition-colors cursor-pointer"
              >
                <div className="w-11 h-9 rounded-md bg-[#05070D] border border-white/[0.09] overflow-hidden shrink-0 flex items-center justify-center text-[10px] font-mono font-semibold text-white/85">
                  {rom.coverImage ? (
                    <img
                      src={rom.coverImage}
                      alt={rom.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                  ) : rom.platform ? (
                    PLATFORMS[rom.platform].badge
                  ) : (
                    'NES'
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-white truncate">
                    {rom.title}
                  </div>
                  <div className="text-[11px] text-white/60 truncate tabular-nums">
                    {meta ? formatShortPlayedAt(meta.lastPlayedAt) : ''}
                    {meta && meta.playCount > 1 ? ` · ×${meta.playCount}` : ''}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      <CatalogToolbar
        searchValue={savedQuery}
        onSearchChange={(val) => {
          setSavedQuery(val);
          setSavedPage(1);
        }}
        searchPlaceholder="Поиск в кэше по названию, файлу или мапперу..."
        platform={savedPlatform}
        onPlatformChange={(p) => {
          setSavedPlatform(p);
          setSavedPage(1);
        }}
        platformCounts={savedCatalogResult.platformCounts}
        rawTotalCount={savedCatalogResult.rawTotal}
        genre={savedGenre}
        genres={savedGenreList}
        onGenreChange={(g) => {
          setSavedGenre(g);
          setSavedPage(1);
        }}
        sortMode={savedSort}
        onSortChange={(m) => {
          setSavedSort(m);
          setSavedPage(1);
        }}
        hideDuplicates={savedHideDuplicates}
        onHideDuplicatesChange={(hide) => {
          setSavedHideDuplicates(hide);
          setSavedPage(1);
        }}
        extraActions={
          onBatchEnrichSavedRoms ? (
            <button
              type="button"
              disabled={batchEnriching || savedCatalogResult.items.length === 0}
              onClick={async () => {
                setBatchEnriching(true);
                try {
                  const targets = savedCatalogResult.items
                    .filter((r) => !r.coverImage || r.metaStatus !== 'enriched')
                    .map((r) => r.id);
                  const ids =
                    targets.length > 0
                      ? targets
                      : savedCatalogResult.items.map((r) => r.id);
                  await onBatchEnrichSavedRoms(ids);
                } finally {
                  setBatchEnriching(false);
                }
              }}
              className="gb-ctrl-lg bg-white/[0.045] backdrop-blur-xl hover:bg-white/[0.08] border-white/[0.09] text-white/85 max-w-full"
            >
              {batchEnriching ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0 text-white/85" />
              ) : (
                <Sparkles className="w-4 h-4 shrink-0 text-white/85" />
              )}
              <span className="truncate">
                {batchEnriching ? 'Подбор...' : 'Обложки'}
              </span>
            </button>
          ) : undefined
        }
      />

      {savedCatalogResult.items.length === 0 ? (
        <div className="rounded-3xl ps5-glass py-10 px-6 text-center space-y-1.5">
          <p className="text-sm font-display font-semibold text-white">
            {roms.length === 0 ? 'Офлайн-кэш пока пуст' : 'По выбранным фильтрам игр нет'}
          </p>
          <p className="text-xs text-white/60 max-w-lg mx-auto leading-relaxed">
            Запустите любую игру из каталога, папки или сетевого диска — она сохранится для игры без интернета.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <PaginationBar
            compact
            currentPage={savedCatalogResult.safePage}
            totalPages={savedCatalogResult.totalPages}
            summaryText={`Показано ${savedCatalogResult.items.length} из ${savedCatalogResult.total}`}
            onPageChange={(next) => {
              setSavedPage(next);
              savedListTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 items-stretch">
            {savedCatalogResult.items.map((rom) => {
              const isActive = rom.id === activeRomId;
              const platId = (rom.platform || 'nes') as ConsolePlatformId;
              const platLabel = PLATFORMS[platId]?.shortLabel || 'NES / Денди';
              const metaKey = getItemMetaKey(rom);
              const meta = lookupGameMeta(userMeta, rom);
              const isFav = Boolean(meta?.isFavorite);
              const itemCols = meta?.collectionIds || [];
              const seedInfo: GameMetaSeedInfo = {
                title: rom.title,
                platform: rom.platform,
                genre: rom.genre,
                coverUrl: rom.coverImage,
              };
              const metaParts = [
                rom.year,
                rom.genre,
                rom.mapperName,
                meta && meta.lastPlayedAt > 0
                  ? formatShortPlayedAt(meta.lastPlayedAt)
                  : '',
              ].filter(Boolean);

              return (
                <UnifiedGameCard
                  key={rom.id}
                  title={rom.title}
                  platformLabel={platLabel}
                  coverPlatform={platId}
                  headerRight={rom.sizeLabel}
                  variantCount={rom.duplicateCount}
                  isActive={isActive}
                  isCached
                  coverUrl={meta?.customCoverUrl || rom.coverImage}
                  coverSubtitle={rom.subtitle}
                  metaLine={metaParts.join(' · ')}
                  description={rom.description || rom.subtitle}
                  isFavorite={isFav}
                  onToggleFavorite={() => onToggleFavorite(metaKey, seedInfo)}
                  collections={collections}
                  selectedCollectionIds={itemCols}
                  onToggleCollection={(colId) =>
                    onToggleGameCollection(metaKey, colId, seedInfo)
                  }
                  collectionMenuOpen={collectionMenuKey === `saved:${rom.id}`}
                  onToggleCollectionMenu={(e) => {
                    e.stopPropagation();
                    setCollectionMenuKey(
                      collectionMenuKey === `saved:${rom.id}` ? null : `saved:${rom.id}`
                    );
                  }}
                  primaryLabel="Играть"
                  onPrimaryAction={() => onSelectRom(rom)}
                  onOpenDetails={() => setDetailTarget({ kind: 'saved', item: rom })}
                  enriching={enrichingGameId === rom.id}
                  onEnrich={
                    onEnrichSavedRom ? () => void handleEnrichSavedOne(rom.id) : undefined
                  }
                  onDownloadRom={() =>
                    downloadRomAsNes(rom.title, rom.romBinary, rom.subtitle)
                  }
                  onDownloadZip={() =>
                    downloadRomAsZip(rom.title, rom.romBinary, {
                      fileName: rom.subtitle,
                      platformLabel: platLabel,
                      description: rom.description || rom.subtitle,
                      mapperName: rom.mapperName,
                      year: rom.year,
                      developer: rom.developer,
                    })
                  }
                  onDelete={() => onDeleteRom(rom.id)}
                />
              );
            })}
          </div>

          <PaginationBar
            currentPage={savedCatalogResult.safePage}
            totalPages={savedCatalogResult.totalPages}
            summaryText={`Показано ${savedCatalogResult.items.length} из ${savedCatalogResult.total}`}
            onPageChange={(next) => {
              setSavedPage(next);
              savedListTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          />
        </div>
      )}
    </div>
  );
};
