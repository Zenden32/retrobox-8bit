import React from 'react';
import { Clock, HardDrive, Layers, Plus, Star, X } from 'lucide-react';
import { PWAInstallButton } from '../PWAControls';
import { PAGE_SUBTITLE_CLASS, PAGE_TITLE_CLASS } from '../PageLayout';
import type { GameUserMeta, UserCollection } from '../../emulator/storage';
import type { LibraryMode } from './libraryTypes';

export interface LibraryHeaderProps {
  embedded?: boolean;
  libraryMode: LibraryMode;
  setLibraryMode: (mode: LibraryMode) => void;
  refreshClientNetwork: () => void | Promise<void>;
  allTotal: number;
  libraryIndexing: boolean;
  listFilter: string;
  setListFilter: (value: string) => void;
  favoritesCount: number;
  recentCount: number;
  collections: UserCollection[];
  userMeta: Record<string, GameUserMeta>;
  onDeleteCollection: (id: string) => void;
  creatingCollection: boolean;
  setCreatingCollection: (value: boolean) => void;
  newCollectionName: string;
  setNewCollectionName: (value: string) => void;
  handleSubmitNewCollection: (e: React.FormEvent) => void;
}

export const LibraryHeader: React.FC<LibraryHeaderProps> = ({
  embedded,
  libraryMode,
  setLibraryMode,
  refreshClientNetwork,
  allTotal,
  libraryIndexing,
  listFilter,
  setListFilter,
  favoritesCount,
  recentCount,
  collections,
  userMeta,
  onDeleteCollection,
  creatingCollection,
  setCreatingCollection,
  newCollectionName,
  setNewCollectionName,
  handleSubmitNewCollection,
}) => {
  return (
    <>
    {/* Header & Pill Switcher */}
    <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
      {!embedded && (
        <div className="min-w-0 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className={PAGE_TITLE_CLASS}>
              Мои игры
            </h1>
            <p className={PAGE_SUBTITLE_CLASS}>
              Кэш браузера, папки на ПК и USB-диск роутера в одном списке.
            </p>
          </div>
          <div className="lg:hidden">
            <PWAInstallButton compact />
          </div>
        </div>
      )}

      <div className="inline-flex items-center p-1 rounded-full ps5-glass overflow-x-auto no-scrollbar max-w-full shrink-0">
        <button
          type="button"
          onClick={() => {
            setLibraryMode('all');
            void refreshClientNetwork();
          }}
          className={`h-9 px-4 rounded-full text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums ${
            libraryMode === 'all'
              ? 'bg-white text-[#070A12]'
              : 'text-white/70 hover:text-white'
          }`}
        >
          <Layers className="w-4 h-4 shrink-0" />
          <span>Все игры</span>
          {(allTotal > 0 || libraryIndexing) && (
            <span className={`font-mono text-[11px] ${libraryMode === 'all' ? 'text-[#070A12]/60' : 'text-white/45'}`}>
              {libraryIndexing ? '…' : allTotal.toLocaleString('ru-RU')}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setLibraryMode('sources')}
          className={`h-9 px-4 rounded-full text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            libraryMode === 'sources' || libraryMode === 'folders' || libraryMode === 'network'
              ? 'bg-white text-[#070A12]'
              : 'text-white/70 hover:text-white'
          }`}
        >
          <HardDrive className="w-4 h-4 shrink-0" />
          <span>Источники</span>
        </button>
      </div>
    </div>

    {/* Shared Library Filter Bar: All / Favorites / Recent / Collections */}
    {libraryMode !== 'network' && libraryMode !== 'sources' && (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={() => setListFilter('all')}
        className={`gb-ctrl-sm ${
          listFilter === 'all'
            ? 'bg-white/[0.14] border-white/50 text-white'
            : 'bg-white/[0.045] backdrop-blur-xl hover:bg-white/[0.08] border-white/[0.09] text-white/60 hover:text-white'
        }`}
      >
        Все
      </button>

      <button
        type="button"
        onClick={() => setListFilter('favorites')}
        className={`gb-ctrl-sm tabular-nums ${
          listFilter === 'favorites'
            ? 'bg-[#FBBF24]/15 border-[#FBBF24]/50 text-[#FDE68A]'
            : 'bg-white/[0.045] backdrop-blur-xl hover:bg-white/[0.08] border-white/[0.09] text-white/60 hover:text-white'
        }`}
      >
        <Star
          className={`w-3.5 h-3.5 shrink-0 ${
            listFilter === 'favorites' ? 'fill-[#FBBF24] text-[#FBBF24]' : ''
          }`}
        />
        <span>Избранное</span>
        <span className="font-mono text-[11px] opacity-80">{libraryIndexing ? '…' : favoritesCount}</span>
      </button>

      <button
        type="button"
        onClick={() => setListFilter('recent')}
        className={`gb-ctrl-sm tabular-nums ${
          listFilter === 'recent'
            ? 'bg-white/[0.14] border-white/50 text-white'
            : 'bg-white/[0.045] backdrop-blur-xl hover:bg-white/[0.08] border-white/[0.09] text-white/60 hover:text-white'
        }`}
      >
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>Недавние</span>
        <span className="font-mono text-[11px] opacity-80">{libraryIndexing ? '…' : recentCount}</span>
      </button>

      {collections.map((col) => {
        const key = `col:${col.id}`;
        const active = listFilter === key;
        const colCount = Object.values(userMeta).filter((m) =>
          m.collectionIds.includes(col.id)
        ).length;
        return (
          <div key={col.id} className="inline-flex items-center">
            <button
              type="button"
              onClick={() => setListFilter(key)}
              className={`gb-ctrl-sm tabular-nums ${
                active
                  ? 'bg-[#10B981]/15 border-[#10B981]/50 text-[#6EE7B7] rounded-r-none'
                  : 'bg-white/[0.045] backdrop-blur-xl hover:bg-white/[0.08] border-white/[0.09] text-white/60 hover:text-white'
              }`}
            >
              <span>
                {col.name}
                <span className="ml-1.5 font-mono text-[11px] opacity-80">{colCount}</span>
              </span>
            </button>
            {active && (
              <button
                type="button"
                onClick={() => {
                  setListFilter('all');
                  onDeleteCollection(col.id);
                }}
                title={`Удалить коллекцию «${col.name}»`}
                aria-label={`Удалить коллекцию ${col.name}`}
                className="gb-icon-sm rounded-l-none bg-[#10B981]/15 hover:bg-[#2A141A] border-l-0 border-[#10B981]/50 hover:border-[#F43F5E]/50 text-[#6EE7B7] hover:text-[#FDA4AF]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        );
      })}

      {creatingCollection ? (
        <form onSubmit={handleSubmitNewCollection} className="inline-flex items-center gap-1">
          <input
            type="text"
            autoFocus
            value={newCollectionName}
            onChange={(e) => setNewCollectionName(e.target.value)}
            placeholder="Название..."
            maxLength={28}
            className="gb-input-sm w-32 border-white"
          />
          <button
            type="submit"
            className="gb-ctrl-sm bg-white hover:bg-white/90 border-white text-[#070A12] font-bold"
          >
            ОК
          </button>
          <button
            type="button"
            onClick={() => {
              setCreatingCollection(false);
              setNewCollectionName('');
            }}
            aria-label="Отменить"
            className="gb-icon-sm bg-white/[0.045] backdrop-blur-xl hover:bg-white/[0.08] border-white/[0.09] text-white/60"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setCreatingCollection(true)}
          className="gb-ctrl-sm border-dashed border-white/[0.18] bg-transparent hover:bg-white/[0.045] backdrop-blur-xl text-white/60 hover:text-white"
        >
          <Plus className="w-3.5 h-3.5 shrink-0" />
          <span>Коллекция</span>
        </button>
      )}
    </div>
    )}

    </>
  );
};
