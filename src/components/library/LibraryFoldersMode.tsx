import React from 'react';
import {
  Download,
  FileCode2,
  FolderOpen,
  FolderPlus,
  Loader2,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import {
  getItemMetaKey,
  lookupGameMeta,
  resolveCachedRomMatch,
  UNIFIED_PLATFORM_SELECT_OPTIONS,
  type CatalogSortMode,
} from '../../emulator/catalogIdentity';
import type { RomCatalogItem } from '../../emulator/homebrewRoms';
import type { BrowserIndexedGame } from '../../emulator/networkShareClient';
import type { GameUserMeta, UserCollection } from '../../emulator/storage';
import { CatalogToolbar } from '../CatalogToolbar';
import type { RomVariantOption } from '../GameDetailModal';
import { SECTION_TITLE_CLASS } from '../PageLayout';
import { PaginationBar } from '../PaginationBar';
import { PS5Select } from '../PS5Select';
import { UnifiedGameCard } from '../UnifiedGameCard';
import { buildBrowserCatalogResult } from './libraryModel';
import type {
  GameMetaSeedInfo,
  LibraryDetailTarget,
  LibraryMode,
  LocalFolderGameDto,
  RegisteredFolderDto,
  ScanProgressDto,
} from './libraryTypes';

export interface LibraryFoldersModeProps {
  libraryMode: LibraryMode;
  folders: RegisteredFolderDto[];
  scanStatus: ScanProgressDto | null;
  newFolderPath: string;
  setNewFolderPath: (value: string) => void;
  newFolderPlatform: string;
  setNewFolderPlatform: (value: string) => void;
  addingFolder: boolean;
  pickingFolder: boolean;
  handleAddFolder: (e?: React.FormEvent) => Promise<void>;
  handleBrowseWinFolder: () => Promise<void>;
  handleOpenBrowserDirectory: () => Promise<void>;
  handleRescanFolder: (folderId: string) => Promise<void>;
  handleRemoveFolder: (folderId: string) => Promise<void>;
  selectedFolderId: string;
  setSelectedFolderId: (value: string) => void;
  selectedSubfolder: string;
  setSelectedSubfolder: (value: string) => void;
  page: number;
  setPage: (value: number) => void;
  totalPages: number;
  localQueryInput: string;
  setLocalQueryInput: (value: string) => void;
  localPlatform: string;
  setLocalPlatform: (value: string) => void;
  localGenre: string;
  setLocalGenre: (value: string) => void;
  localSort: CatalogSortMode;
  setLocalSort: (value: CatalogSortMode) => void;
  localHideDuplicates: boolean;
  setLocalHideDuplicates: (value: boolean) => void;
  onlyWithArt: boolean;
  setOnlyWithArt: (value: boolean) => void;
  platformCounts: Record<string, number>;
  localRawTotal: number | undefined;
  subfolders: Array<{ name: string; count: number }>;
  localGenres: Array<{ name: string; count: number }>;
  localGames: LocalFolderGameDto[];
  localLoading: boolean;
  localTotal: number;
  localListTopRef: React.RefObject<HTMLDivElement | null>;
  totalFolderGames: number;
  browserGames: BrowserIndexedGame[];
  setBrowserGames: React.Dispatch<React.SetStateAction<BrowserIndexedGame[]>>;
  browserFolderLabel: string;
  browserCatalogResult: ReturnType<typeof buildBrowserCatalogResult>;
  browserScrapeState: {
    mode: 'scrape' | 'zip';
    done: number;
    total: number;
    foundCount: number;
    currentTitle: string;
  } | null;
  browserExportAbortRef: React.RefObject<AbortController | null>;
  browserQuery: string;
  setBrowserQuery: (value: string) => void;
  browserPlatform: string;
  setBrowserPlatform: (value: string) => void;
  setBrowserPage: (value: number) => void;
  browserSort: CatalogSortMode;
  setBrowserSort: (value: CatalogSortMode) => void;
  browserHideDuplicates: boolean;
  setBrowserHideDuplicates: (value: boolean) => void;
  handleScrapeAllBrowserGames: () => Promise<void>;
  handleDownloadBrowserGamelistXml: () => void;
  handleDownloadBrowserGamelistZip: () => Promise<void>;
  handleEnrichBrowserOne: (bg: BrowserIndexedGame) => Promise<void>;
  handleLaunchBrowserGame: (bg: BrowserIndexedGame) => Promise<void>;
  handleEnrichOne: (gameId: string) => Promise<void>;
  handleEnrichVisiblePage: () => Promise<void>;
  handleLaunchLocalFolderGame: (
    item: LocalFolderGameDto,
    variant?: RomVariantOption
  ) => Promise<void>;
  batchEnriching: boolean;
  launchingGameId: string | null;
  enrichingGameId: string | null;
  activeRomId: string | null;
  roms: RomCatalogItem[];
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
  setDetailTarget: React.Dispatch<React.SetStateAction<LibraryDetailTarget>>;
}

export const LibraryFoldersMode: React.FC<LibraryFoldersModeProps> = ({
  libraryMode,
  folders,
  scanStatus,
  newFolderPath,
  setNewFolderPath,
  newFolderPlatform,
  setNewFolderPlatform,
  addingFolder,
  pickingFolder,
  handleAddFolder,
  handleBrowseWinFolder,
  handleOpenBrowserDirectory,
  handleRescanFolder,
  handleRemoveFolder,
  selectedFolderId,
  setSelectedFolderId,
  selectedSubfolder,
  setSelectedSubfolder,
  page,
  setPage,
  totalPages,
  localQueryInput,
  setLocalQueryInput,
  localPlatform,
  setLocalPlatform,
  localGenre,
  setLocalGenre,
  localSort,
  setLocalSort,
  localHideDuplicates,
  setLocalHideDuplicates,
  onlyWithArt,
  setOnlyWithArt,
  platformCounts,
  localRawTotal,
  subfolders,
  localGenres,
  localGames,
  localLoading,
  localTotal,
  localListTopRef,
  totalFolderGames,
  browserGames,
  setBrowserGames,
  browserFolderLabel,
  browserCatalogResult,
  browserScrapeState,
  browserExportAbortRef,
  browserQuery,
  setBrowserQuery,
  browserPlatform,
  setBrowserPlatform,
  setBrowserPage,
  browserSort,
  setBrowserSort,
  browserHideDuplicates,
  setBrowserHideDuplicates,
  handleScrapeAllBrowserGames,
  handleDownloadBrowserGamelistXml,
  handleDownloadBrowserGamelistZip,
  handleEnrichBrowserOne,
  handleLaunchBrowserGame,
  handleEnrichOne,
  handleEnrichVisiblePage,
  handleLaunchLocalFolderGame,
  batchEnriching,
  launchingGameId,
  enrichingGameId,
  activeRomId,
  roms,
  userMeta,
  collections,
  collectionMenuKey,
  setCollectionMenuKey,
  onToggleFavorite,
  onToggleGameCollection,
  setDetailTarget,
}) => {
  return (
    <div className="rounded-3xl ps5-glass p-5 sm:p-6 space-y-4 min-w-0">
      {libraryMode === 'sources' && (
        <div className="flex flex-wrap items-center gap-2">
          <FolderOpen className="w-4 h-4 text-white/80 shrink-0" />
          <h2 className={SECTION_TITLE_CLASS}>Папки на компьютере</h2>
          <span className="text-xs sm:text-sm text-white/60">
            Игры из папок на этом ПК — читаются локальным сервером.
          </span>
        </div>
      )}
      {/* Add Local Folder Form */}
      <form
        onSubmit={(e) => void handleAddFolder(e)}
        className="space-y-2.5 min-w-0"
      >
        <div className="flex flex-col lg:flex-row gap-2 min-w-0">
          <div className="flex-1 min-w-0 flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={newFolderPath}
              onChange={(e) => setNewFolderPath(e.target.value)}
              placeholder="Путь к папке на ПК (напр. D:\Games\Dendy)"
              className="gb-input-lg flex-1 min-w-0 w-full font-mono"
            />
            <button
              type="button"
              disabled={pickingFolder}
              onClick={() => void handleBrowseWinFolder()}
              className="gb-ctrl-lg bg-white/[0.045] backdrop-blur-xl hover:bg-white/[0.08] border-white/[0.09] text-white/85"
            >
              {pickingFolder ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FolderOpen className="w-4 h-4 text-white/85" />
              )}
              <span>Обзор...</span>
            </button>
          </div>

          <PS5Select
            ariaLabel="Платформа по умолчанию"
            value={newFolderPlatform}
            onChange={setNewFolderPlatform}
            options={UNIFIED_PLATFORM_SELECT_OPTIONS.map((p) => ({
              value: p.id,
              label: p.label,
            }))}
            className="w-full lg:w-auto lg:min-w-[190px]"
          />

          <button
            type="submit"
            disabled={addingFolder}
            className="gb-ctrl-lg bg-white hover:bg-white/90 border-white text-[#070A12] font-bold"
          >
            {addingFolder ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FolderPlus className="w-4 h-4" />
            )}
            <span>Добавить папку</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-white/60">
          <span>
            Поддерживаются подпапки, .zip / .7z, gamelist.xml и локальные обложки.
          </span>
          <button
            type="button"
            onClick={() => void handleOpenBrowserDirectory()}
            className="font-medium text-white/85 hover:text-white hover:underline cursor-pointer"
          >
            Открыть папку с устройства через браузер
          </button>
        </div>
      </form>

      {/* Browser-indexed SMB / USB / Device Folder Catalog */}
      {browserGames.length > 0 && libraryMode !== 'sources' && (
        <div className="space-y-4 pb-4 border-b border-white/[0.09] min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <FolderOpen className="w-4 h-4 text-white/85 shrink-0" />
              <span className="text-sm font-display font-bold text-white truncate">
                «{browserFolderLabel}»
              </span>
              <span className="font-mono text-xs text-white/60 tabular-nums">
                ({browserCatalogResult.total})
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {browserScrapeState ? (
                <button
                  type="button"
                  onClick={() => browserExportAbortRef.current?.abort()}
                  className="gb-ctrl-sm bg-[#E11D48] hover:bg-[#BE123C] border-[#E11D48] text-white"
                >
                  <Square className="w-3 h-3 shrink-0" />
                  <span>Остановить</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void handleScrapeAllBrowserGames()}
                    className="gb-ctrl-sm bg-white hover:bg-white/90 border-white text-[#070A12] font-bold"
                    title="Подобрать обложки, скриншоты и описания для всей папки"
                  >
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span>Подобрать обложки</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadBrowserGamelistXml}
                    className="gb-ctrl-sm bg-white/[0.045] backdrop-blur-xl hover:bg-white/[0.08] border-white/[0.09] text-white/85"
                    title="Скачать готовый gamelist.xml для папки с ROM"
                  >
                    <FileCode2 className="w-3.5 h-3.5 shrink-0" />
                    <span>gamelist.xml</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownloadBrowserGamelistZip()}
                    className="gb-ctrl-sm bg-[#10B981]/20 hover:bg-[#10B981]/30 border-[#10B981]/45 text-[#6EE7B7]"
                    title="Скачать ZIP-архив: gamelist.xml + все обложки и скриншоты"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" />
                    <span>ZIP</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  browserExportAbortRef.current?.abort();
                  setBrowserGames([]);
                }}
                className="gb-ctrl-sm bg-white/[0.045] backdrop-blur-xl hover:bg-[#2A141A] border-white/[0.09] hover:border-[#F43F5E]/45 text-white/60 hover:text-[#FDA4AF]"
              >
                Закрыть
              </button>
            </div>
          </div>

          {browserScrapeState && (
            <div className="rounded-2xl ps5-glass px-4 py-3 text-xs font-mono space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-white">
                <span className="truncate">
                  {browserScrapeState.mode === 'scrape'
                    ? `Подбор обложек: ${browserScrapeState.done}/${browserScrapeState.total} · найдено: ${browserScrapeState.foundCount}`
                    : `Сборка ZIP: ${browserScrapeState.done}/${browserScrapeState.total} · картинок: ${browserScrapeState.foundCount}`}
                </span>
                <span className="truncate max-w-[260px] text-white/60">
                  {browserScrapeState.currentTitle}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-white/[0.03] overflow-hidden">
                <div
                  className="h-full bg-white transition-all duration-150"
                  style={{
                    width: `${
                      browserScrapeState.total > 0
                        ? Math.min(100, Math.round((browserScrapeState.done / browserScrapeState.total) * 100))
                        : 100
                    }%`,
                  }}
                />
              </div>
            </div>
          )}

          <CatalogToolbar
            searchValue={browserQuery}
            onSearchChange={(val) => {
              setBrowserQuery(val);
              setBrowserPage(1);
            }}
            searchPlaceholder="Поиск в открытой папке..."
            platform={browserPlatform}
            onPlatformChange={(p) => {
              setBrowserPlatform(p);
              setBrowserPage(1);
            }}
            platformCounts={browserCatalogResult.platformCounts}
            rawTotalCount={browserCatalogResult.rawTotal}
            sortMode={browserSort}
            onSortChange={(m) => {
              setBrowserSort(m);
              setBrowserPage(1);
            }}
            hideDuplicates={browserHideDuplicates}
            onHideDuplicatesChange={(hide) => {
              setBrowserHideDuplicates(hide);
              setBrowserPage(1);
            }}
          />

          <PaginationBar
            compact
            currentPage={browserCatalogResult.safePage}
            totalPages={browserCatalogResult.totalPages}
            summaryText={`Показано ${browserCatalogResult.items.length} из ${browserCatalogResult.total}`}
            onPageChange={(next) => setBrowserPage(next)}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 items-stretch">
            {browserCatalogResult.items.map((bg) => {
              const cachedMatch = resolveCachedRomMatch(roms, {
                id: bg.id,
                sourceKey: `browser:${bg.relativePath}:${bg.file.size}`,
                platform: bg.platform,
                title: bg.title,
                fileName: bg.fileName,
                canonicalKey: bg.canonicalKey,
              });
              const metaKey = getItemMetaKey(bg);
              const meta = lookupGameMeta(userMeta, bg);
              const isFav = Boolean(meta?.isFavorite);
              const itemCols = meta?.collectionIds || [];
              const seedInfo: GameMetaSeedInfo = {
                title: bg.title,
                platform: bg.platform,
                genre: bg.platformLabel,
                coverUrl: bg.coverObjectUrl,
              };

              return (
                <UnifiedGameCard
                  key={bg.id}
                  title={bg.title}
                  platformLabel={bg.platformLabel}
                  coverPlatform={bg.platform}
                  sourceLabel={bg.subfolder || browserFolderLabel}
                  headerRight={`${bg.sizeKb} КБ`}
                  variantCount={bg.duplicateCount}
                  isCached={Boolean(cachedMatch)}
                  isActive={Boolean(cachedMatch && cachedMatch.id === activeRomId)}
                  coverUrl={
                    meta?.customCoverUrl ||
                    bg.remoteCoverUrl ||
                    bg.coverObjectUrl ||
                    cachedMatch?.coverImage
                  }
                  coverSubtitle={bg.fileName}
                  metaLine={[
                    bg.year || bg.platformLabel,
                    bg.genre || '',
                    `${bg.sizeKb} КБ`,
                    bg.subfolder || '',
                    meta && meta.playCount > 0 ? `Запусков: ${meta.playCount}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  description={bg.description || `Файл: ${bg.relativePath}`}
                  isFavorite={isFav}
                  onToggleFavorite={() => onToggleFavorite(metaKey, seedInfo)}
                  collections={collections}
                  selectedCollectionIds={itemCols}
                  onToggleCollection={(colId) =>
                    onToggleGameCollection(metaKey, colId, seedInfo)
                  }
                  collectionMenuOpen={collectionMenuKey === `browser:${bg.id}`}
                  onToggleCollectionMenu={(e) => {
                    e.stopPropagation();
                    setCollectionMenuKey(
                      collectionMenuKey === `browser:${bg.id}` ? null : `browser:${bg.id}`
                    );
                  }}
                  launching={launchingGameId === bg.id}
                  onPrimaryAction={() => void handleLaunchBrowserGame(bg)}
                  onOpenDetails={() => setDetailTarget({ kind: 'browser', item: bg })}
                  enriching={enrichingGameId === bg.id}
                  onEnrich={() => void handleEnrichBrowserOne(bg)}
                />
              );
            })}
          </div>
        </div>
      )}

      {/* Live Background Scan Banner */}
      {scanStatus?.scanning && (
        <div className="rounded-2xl ps5-glass px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-white">
          <div className="flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin shrink-0 text-white/85" />
            <span>
              Сканирование «{scanStatus.folderLabel}»: папок {scanStatus.scannedDirs} · игр{' '}
              {scanStatus.foundGames.toLocaleString('ru-RU')}
            </span>
          </div>
          <span className="tabular-nums">Обложек: {scanStatus.matchedLocalArt}</span>
        </div>
      )}

      {/* Registered Folders Strip */}
      {folders.length > 0 && (
        <div className="divide-y divide-white/[0.08] border-b border-white/[0.09]">
          {folders.map((fld) => (
            <div
              key={fld.id}
              className={`py-2.5 px-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors ${
                selectedFolderId === fld.id ? 'bg-white/[0.12]' : 'hover:bg-white/[0.07]'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setSelectedFolderId(selectedFolderId === fld.id ? 'all' : fld.id);
                  setSelectedSubfolder('all');
                  setPage(1);
                }}
                className="min-w-0 text-left flex-1 cursor-pointer"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs sm:text-sm font-semibold text-white truncate">
                    {fld.label}
                  </span>
                  <span className="font-mono text-[11px] text-white/60 tabular-nums">
                    {fld.totalGames.toLocaleString('ru-RU')} игр · {fld.matchedArtCount} скрин.
                  </span>
                </div>
                <div className="text-[11px] font-mono text-white/45 truncate">{fld.path}</div>
                {fld.error && (
                  <div className="text-[11px] text-[#FDA4AF] mt-0.5">
                    {fld.error}
                  </div>
                )}
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleRescanFolder(fld.id)}
                  title="Пересканировать папку"
                  className="gb-ctrl-sm bg-white/[0.045] backdrop-blur-xl hover:bg-white/[0.08] border-white/[0.09] text-white/85"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${fld.scanning ? 'animate-spin' : ''}`} />
                  <span>Обновить</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleRemoveFolder(fld.id)}
                  title="Отключить папку"
                  aria-label={`Отключить ${fld.label}`}
                  className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-white/60 hover:text-[#FDA4AF] hover:bg-[#2A141A] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Search & Filters for Indexed Folder Games */}
      {folders.length > 0 && libraryMode !== 'sources' && (
        <div ref={localListTopRef} className="space-y-3 min-w-0">
          <CatalogToolbar
            searchValue={localQueryInput}
            onSearchChange={setLocalQueryInput}
            searchPlaceholder={`Поиск среди ${totalFolderGames.toLocaleString('ru-RU')} игр в папках...`}
            platform={localPlatform}
            onPlatformChange={(p) => {
              setLocalPlatform(p);
              setPage(1);
            }}
            platformCounts={platformCounts}
            rawTotalCount={localRawTotal}
            subfolder={selectedSubfolder}
            subfolders={subfolders}
            onSubfolderChange={(sf) => {
              setSelectedSubfolder(sf);
              setPage(1);
            }}
            genre={localGenre}
            genres={localGenres}
            onGenreChange={(gr) => {
              setLocalGenre(gr);
              setPage(1);
            }}
            sortMode={localSort}
            onSortChange={(m) => {
              setLocalSort(m);
              setPage(1);
            }}
            hideDuplicates={localHideDuplicates}
            onHideDuplicatesChange={(hide) => {
              setLocalHideDuplicates(hide);
              setPage(1);
            }}
            onlyWithArt={onlyWithArt}
            onOnlyWithArtChange={(val) => {
              setOnlyWithArt(val);
              setPage(1);
            }}
            extraActions={
              <button
                type="button"
                disabled={batchEnriching || localGames.length === 0}
                onClick={() => void handleEnrichVisiblePage()}
                className="gb-ctrl-lg bg-white/[0.045] backdrop-blur-xl hover:bg-white/[0.08] border-white/[0.09] text-white/85 max-w-full"
              >
                {batchEnriching ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0 text-white/85" />
                ) : (
                  <Sparkles className="w-4 h-4 shrink-0 text-white/85" />
                )}
                <span className="truncate">
                  {batchEnriching && scanStatus?.enrichingBatch
                    ? `${scanStatus.enrichDone}/${scanStatus.enrichTotal}...`
                    : 'Обложки'}
                </span>
              </button>
            }
          />
        </div>
      )}

      {/* Paginated Local Folder Games Grid */}
      {libraryMode === 'sources' ? null : folders.length === 0 && browserGames.length === 0 ? (
        <div className="rounded-3xl ps5-glass py-10 px-6 text-center space-y-2">
          <p className="text-sm font-display font-semibold text-white">
            Папки с играми ещё не подключены
          </p>
          <p className="text-xs text-white/60 max-w-xl mx-auto leading-relaxed">
            Укажите путь к папке на ПК, нажмите «Обзор...» или откройте папку с устройства через браузер. Для NAS, WebDAV и USB-диска роутера смотрите раздел «USB-диск и сетевые диски» ниже.
          </p>
        </div>
      ) : folders.length === 0 ? null : localLoading ? (
        <div className="rounded-3xl ps5-glass py-10 flex flex-col items-center justify-center gap-2.5 text-xs text-white/65">
          <Loader2 className="w-5 h-5 animate-spin text-white" />
          <span>Загрузка списка игр...</span>
        </div>
      ) : localGames.length === 0 ? (
        <div className="rounded-3xl ps5-glass py-8 px-6 text-center text-xs text-white/65">
          По текущим фильтрам игры не найдены.
        </div>
      ) : (
        <div className="space-y-4">
          <PaginationBar
            compact
            currentPage={page}
            totalPages={totalPages}
            summaryText={`Показано ${localGames.length} из ${localTotal.toLocaleString('ru-RU')}`}
            onPageChange={(next) => {
              setPage(next);
              localListTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 items-stretch">
            {localGames.map((item) => {
              const cachedMatch = resolveCachedRomMatch(roms, {
                id: item.id,
                sourceKey: `local:${item.id}`,
                crc32: item.crc32,
                platform: item.platform,
                title: item.title,
                fileName: item.fileName,
                canonicalKey: item.canonicalKey,
              });
              const metaKey = getItemMetaKey(item);
              const meta = lookupGameMeta(userMeta, item);
              const isFav = Boolean(meta?.isFavorite);
              const itemCols = meta?.collectionIds || [];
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
                  key={item.id}
                  title={item.title}
                  platformLabel={item.platformLabel}
                  coverPlatform={item.platform}
                  sourceLabel={item.subfolder || undefined}
                  headerRight={`${item.sizeKb} КБ`}
                  variantCount={item.duplicateCount}
                  isCached={Boolean(cachedMatch)}
                  isActive={Boolean(cachedMatch && cachedMatch.id === activeRomId)}
                  coverUrl={meta?.customCoverUrl || item.coverUrl || cachedMatch?.coverImage}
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
                  collectionMenuOpen={collectionMenuKey === `local:${item.id}`}
                  onToggleCollectionMenu={(e) => {
                    e.stopPropagation();
                    setCollectionMenuKey(
                      collectionMenuKey === `local:${item.id}` ? null : `local:${item.id}`
                    );
                  }}
                  launching={launchingGameId === item.id}
                  onPrimaryAction={() => void handleLaunchLocalFolderGame(item)}
                  onOpenDetails={() => setDetailTarget({ kind: 'local', item })}
                  enriching={enrichingGameId === item.id}
                  onEnrich={() => void handleEnrichOne(item.id)}
                />
              );
            })}
          </div>

          <PaginationBar
            currentPage={page}
            totalPages={totalPages}
            summaryText={`Показано ${localGames.length} из ${localTotal.toLocaleString('ru-RU')}`}
            onPageChange={(next) => {
              setPage(next);
              localListTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          />
        </div>
      )}
    </div>
  );
};
