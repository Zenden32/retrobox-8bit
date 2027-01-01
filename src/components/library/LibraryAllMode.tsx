import React from 'react';
import { Loader2, Sparkles, X } from 'lucide-react';
import {
  getItemMetaKey,
  lookupGameMeta,
  type CatalogSortMode,
} from '../../emulator/catalogIdentity';
import type { BrowserIndexedGame } from '../../emulator/networkShareClient';
import { downloadRomAsNes, downloadRomAsZip } from '../../emulator/romParser';
import type { GameUserMeta, UserCollection } from '../../emulator/storage';
import { CatalogToolbar } from '../CatalogToolbar';
import type { RomVariantOption } from '../GameDetailModal';
import { PaginationBar } from '../PaginationBar';
import { UnifiedGameCard } from '../UnifiedGameCard';
import type {
  GameMetaSeedInfo,
  LibraryDetailTarget,
  UnifiedDisplayItem,
  UnifiedSourceFilter,
} from './libraryTypes';

export interface LibraryAllModeProps {
  allQueryInput: string;
  setAllQueryInput: (value: string) => void;
  allQueryDebounced: string;
  allPlatform: string;
  setAllPlatform: (value: string) => void;
  allPlatformCounts: Record<string, number>;
  allRawTotal: number | undefined;
  allSourceFilter: UnifiedSourceFilter;
  setAllSourceFilter: (value: UnifiedSourceFilter) => void;
  serverNetGamesCount: number;
  romsCount: number;
  totalFolderGames: number;
  hasNodeBackend: boolean;
  browserGamesCount: number;
  allGenre: string;
  setAllGenre: (value: string) => void;
  allGenres: Array<{ name: string; count: number }>;
  allSort: CatalogSortMode;
  setAllSort: (value: CatalogSortMode) => void;
  allHideDuplicates: boolean;
  setAllHideDuplicates: (value: boolean) => void;
  allOnlyWithArt: boolean;
  setAllOnlyWithArt: (value: boolean) => void;
  allPage: number;
  setAllPage: (value: number) => void;
  allTotalPages: number;
  allTotal: number;
  allLoading: boolean;
  allGames: UnifiedDisplayItem[];
  libraryIndexing: boolean;
  showInitialSpinner: boolean;
  listFilter: string;
  selectedClientShare: { id: string; label: string } | null;
  setSelectedClientShare: (value: { id: string; label: string } | null) => void;
  batchEnriching: boolean;
  autoEnrichProgress: string | null;
  handleEnrichAllVisiblePage: () => Promise<void>;
  launchingGameId: string | null;
  enrichingGameId: string | null;
  activeRomId: string | null;
  userMeta: Record<string, GameUserMeta>;
  collections: UserCollection[];
  collectionMenuKey: string | null;
  setCollectionMenuKey: (value: string | null) => void;
  onToggleFavorite: (gameKey: string, info: GameMetaSeedInfo) => void;
  onToggleGameCollection: (
    gameKey: string,
    collectionId: string,
    info: GameMetaSeedInfo
  ) => void;
  onDeleteRom: (romId: string) => void;
  onEnrichSavedRom?: (romId: string) => Promise<void>;
  handleLaunchUnifiedItem: (
    item: UnifiedDisplayItem,
    variant?: RomVariantOption
  ) => Promise<void>;
  handleEnrichOne: (gameId: string) => Promise<void>;
  handleEnrichNetworkOne: (gameId: string) => Promise<void>;
  handleEnrichSavedOne: (romId: string) => Promise<void>;
  handleEnrichBrowserOne: (bg: BrowserIndexedGame) => Promise<void>;
  setDetailTarget: React.Dispatch<React.SetStateAction<LibraryDetailTarget>>;
  allListTopRef: React.RefObject<HTMLDivElement | null>;
}

export const LibraryAllMode: React.FC<LibraryAllModeProps> = ({
  allQueryInput,
  setAllQueryInput,
  allQueryDebounced,
  allPlatform,
  setAllPlatform,
  allPlatformCounts,
  allRawTotal,
  allSourceFilter,
  setAllSourceFilter,
  serverNetGamesCount,
  romsCount,
  totalFolderGames,
  hasNodeBackend,
  browserGamesCount,
  allGenre,
  setAllGenre,
  allGenres,
  allSort,
  setAllSort,
  allHideDuplicates,
  setAllHideDuplicates,
  allOnlyWithArt,
  setAllOnlyWithArt,
  allPage,
  setAllPage,
  allTotalPages,
  allTotal,
  allLoading,
  allGames,
  libraryIndexing,
  showInitialSpinner,
  listFilter,
  selectedClientShare,
  setSelectedClientShare,
  batchEnriching,
  autoEnrichProgress,
  handleEnrichAllVisiblePage,
  launchingGameId,
  enrichingGameId,
  activeRomId,
  userMeta,
  collections,
  collectionMenuKey,
  setCollectionMenuKey,
  onToggleFavorite,
  onToggleGameCollection,
  onDeleteRom,
  onEnrichSavedRom,
  handleLaunchUnifiedItem,
  handleEnrichOne,
  handleEnrichNetworkOne,
  handleEnrichSavedOne,
  handleEnrichBrowserOne,
  setDetailTarget,
  allListTopRef,
}) => {
  return (
    <div ref={allListTopRef} className="space-y-4 min-w-0">
      <CatalogToolbar
        searchValue={allQueryInput}
        onSearchChange={setAllQueryInput}
        searchPlaceholder="Поиск по играм..."
        platform={allPlatform}
        onPlatformChange={(p) => {
          setAllPlatform(p);
          setAllPage(1);
        }}
        platformCounts={allPlatformCounts}
        rawTotalCount={allRawTotal}
        sourceFilter={allSourceFilter}
        sources={[
          { id: 'all', label: 'Все источники' },
          { id: 'network', label: 'USB-диск роутера', count: serverNetGamesCount },
          { id: 'cache', label: 'Кэш браузера', count: romsCount },
          ...(totalFolderGames > 0 || hasNodeBackend
            ? [{ id: 'local', label: 'Папки на ПК', count: totalFolderGames }]
            : []),
          ...(browserGamesCount > 0
            ? [{ id: 'browser', label: 'Папка на устройстве', count: browserGamesCount }]
            : []),
        ]}
        onSourceFilterChange={(val) => {
          setAllSourceFilter(val as UnifiedSourceFilter);
          setAllPage(1);
        }}
        genre={allGenre}
        genres={allGenres}
        onGenreChange={(g) => {
          setAllGenre(g);
          setAllPage(1);
        }}
        sortMode={allSort}
        onSortChange={(m) => {
          setAllSort(m);
          setAllPage(1);
        }}
        hideDuplicates={allHideDuplicates}
        onHideDuplicatesChange={(hide) => {
          setAllHideDuplicates(hide);
          setAllPage(1);
        }}
        onlyWithArt={allOnlyWithArt}
        onOnlyWithArtChange={(val) => {
          setAllOnlyWithArt(val);
          setAllPage(1);
        }}
        extraActions={
          <button
            type="button"
            disabled={batchEnriching || allGames.length === 0}
            onClick={() => void handleEnrichAllVisiblePage()}
            className="gb-ctrl-lg bg-white/[0.045] backdrop-blur-xl hover:bg-white/[0.08] border-white/[0.09] text-white/85 max-w-full"
          >
            {batchEnriching || autoEnrichProgress ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0 text-white/85" />
            ) : (
              <Sparkles className="w-4 h-4 shrink-0 text-white/85" />
            )}
            <span className="truncate">
              {batchEnriching
                ? 'Подбор...'
                : autoEnrichProgress
                  ? `Инфо ${autoEnrichProgress}`
                  : 'Обложки'}
            </span>
          </button>
        }
      />

      {selectedClientShare && (
        <div className="flex items-center gap-2 text-xs text-white/75">
          <span>Диск: <strong className="text-white">{selectedClientShare.label}</strong></span>
          <button
            type="button"
            onClick={() => {
              setSelectedClientShare(null);
              setAllPage(1);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-white/80 cursor-pointer"
          >
            <X className="w-3 h-3" />
            <span>Показать все диски</span>
          </button>
        </div>
      )}

      {showInitialSpinner ? (
        <div className="rounded-3xl ps5-glass py-12 flex flex-col items-center justify-center gap-2.5 text-sm text-white/65">
          <Loader2 className="w-6 h-6 animate-spin text-white" />
          <span>Загрузка библиотеки...</span>
        </div>
      ) : allGames.length === 0 ? (
        <div className="rounded-3xl ps5-glass py-10 px-6 text-center space-y-2">
          <p className="text-sm font-display font-semibold text-white">
            {listFilter === 'all' && !allQueryDebounced
              ? 'Здесь пока пусто'
              : 'По текущим фильтрам игры не найдены'}
          </p>
          <p className="text-xs text-white/60 max-w-xl mx-auto leading-relaxed">
            Запустите игру из «Интернет-каталога» или добавьте папку в «Источниках» — она появится здесь автоматически.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {(allLoading || libraryIndexing) && (
            <div className="flex items-center gap-2 text-xs text-white/65 px-1" role="status">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>
                {allLoading
                  ? 'Обновление списка…'
                  : 'Индексируем источники — уже доступные игры можно открывать'}
              </span>
            </div>
          )}
          <PaginationBar
            compact
            currentPage={allPage}
            totalPages={allTotalPages}
            summaryText={`Показано ${allGames.length} из ${allTotal.toLocaleString('ru-RU')}`}
            onPageChange={(next) => {
              setAllPage(next);
              allListTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 items-stretch">
            {allGames.map((item) => {
              const metaKey = getItemMetaKey(item);
              const meta = lookupGameMeta(userMeta, item);
              const isFav = Boolean(meta?.isFavorite);
              const itemCols = meta?.collectionIds || [];
              const isActive = Boolean(item.cachedRom && item.cachedRom.id === activeRomId);
              const isLaunching = launchingGameId === item.id;
              const isEnriching = enrichingGameId === item.id;
              const seedInfo: GameMetaSeedInfo = {
                title: item.title,
                platform: item.platform,
                genre: item.genre,
                coverUrl: item.coverUrl || undefined,
              };
              const metaParts = [
                item.year,
                item.genre,
                item.screenshots.length > 0 ? `${item.screenshots.length} скрин.` : '',
                meta && meta.playCount > 0 ? `Запусков: ${meta.playCount}` : '',
              ].filter(Boolean);

              return (
                <UnifiedGameCard
                  key={`${item.sourceOrigin}-${item.id}`}
                  title={item.title}
                  platformLabel={item.platformLabel}
                  coverPlatform={item.platform}
                  sourceLabel={item.sourceLabel}
                  headerRight={item.sizeLabel}
                  variantCount={item.duplicateCount}
                  isActive={isActive}
                  isCached={item.isCached}
                  coverUrl={meta?.customCoverUrl || item.coverUrl}
                  coverSubtitle={item.fileName}
                  metaLine={metaParts.join(' · ')}
                  description={item.description}
                  isFavorite={isFav}
                  onToggleFavorite={() => onToggleFavorite(metaKey, seedInfo)}
                  collections={collections}
                  selectedCollectionIds={itemCols}
                  onToggleCollection={(colId) =>
                    onToggleGameCollection(metaKey, colId, seedInfo)
                  }
                  collectionMenuOpen={collectionMenuKey === `all:${item.id}`}
                  onToggleCollectionMenu={(e) => {
                    e.stopPropagation();
                    setCollectionMenuKey(
                      collectionMenuKey === `all:${item.id}` ? null : `all:${item.id}`
                    );
                  }}
                  launching={isLaunching}
                  onPrimaryAction={() => void handleLaunchUnifiedItem(item)}
                  onOpenDetails={() => setDetailTarget({ kind: 'unified', item })}
                  enriching={isEnriching}
                  onEnrich={
                    item.sourceOrigin === 'local'
                      ? () => void handleEnrichOne(item.id)
                      : item.sourceOrigin === 'network'
                        ? () => void handleEnrichNetworkOne(item.id)
                        : item.sourceOrigin === 'cache' && onEnrichSavedRom
                          ? () => void handleEnrichSavedOne(item.id)
                          : item.sourceOrigin === 'browser' && item.browserGame
                            ? () => void handleEnrichBrowserOne(item.browserGame!)
                            : undefined
                  }
                  onDownloadRom={
                    item.cachedRom
                      ? () =>
                          downloadRomAsNes(
                            item.cachedRom!.title,
                            item.cachedRom!.romBinary,
                            item.cachedRom!.subtitle
                          )
                      : undefined
                  }
                  onDownloadZip={
                    item.cachedRom
                      ? () =>
                          downloadRomAsZip(
                            item.cachedRom!.title,
                            item.cachedRom!.romBinary,
                            {
                              fileName: item.cachedRom!.subtitle,
                              platformLabel: item.platformLabel,
                              description:
                                item.cachedRom!.description || item.cachedRom!.subtitle,
                              mapperName: item.cachedRom!.mapperName,
                              year: item.cachedRom!.year,
                              developer: item.cachedRom!.developer,
                            }
                          )
                      : undefined
                  }
                  onDelete={
                    item.sourceOrigin === 'cache' && item.cachedRom
                      ? () => onDeleteRom(item.cachedRom!.id)
                      : undefined
                  }
                />
              );
            })}
          </div>

          <PaginationBar
            currentPage={allPage}
            totalPages={allTotalPages}
            summaryText={`Показано ${allGames.length} из ${allTotal.toLocaleString('ru-RU')}`}
            onPageChange={(next) => {
              setAllPage(next);
              allListTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          />
        </div>
      )}
    </div>
  );
};
