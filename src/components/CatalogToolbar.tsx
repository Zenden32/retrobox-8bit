import React, { useState } from 'react';
import { Loader2, Search, SlidersHorizontal, X } from 'lucide-react';
import {
  CATALOG_SORT_OPTIONS,
  UNIFIED_PLATFORM_FILTERS,
  type CatalogSortMode,
} from '../emulator/catalogIdentity';
import { PS5Select } from './PS5Select';

interface CatalogToolbarProps {
  searchValue: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder?: string;
  onSearchSubmit?: () => void;
  searchButtonLabel?: string;
  searching?: boolean;
  platform: string;
  onPlatformChange: (platId: string) => void;
  hideAllPlatform?: boolean;
  platformCounts?: Record<string, number>;
  totalUnfilteredCount?: number;
  rawTotalCount?: number;
  subfolder?: string;
  subfolders?: Array<{ name: string; count: number }>;
  onSubfolderChange?: (val: string) => void;
  genre?: string;
  genres?: Array<{ name: string; count: number }>;
  onGenreChange?: (val: string) => void;
  sourceFilter?: string;
  sources?: Array<{ id: string; label: string; count?: number }>;
  onSourceFilterChange?: (val: string) => void;
  sortMode: CatalogSortMode;
  onSortChange: (mode: CatalogSortMode) => void;
  hideDuplicates: boolean;
  onHideDuplicatesChange: (hide: boolean) => void;
  onlyWithArt?: boolean;
  onOnlyWithArtChange?: (val: boolean) => void;
  preferRussian?: boolean;
  onPreferRussianChange?: (val: boolean) => void;
  subRowLeft?: React.ReactNode;
  extraActions?: React.ReactNode;
}

export const CatalogToolbar: React.FC<CatalogToolbarProps> = ({
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Поиск игры...',
  onSearchSubmit,
  searchButtonLabel = 'Найти',
  searching = false,
  platform,
  onPlatformChange,
  hideAllPlatform = false,
  platformCounts,
  totalUnfilteredCount,
  rawTotalCount,
  subfolder,
  subfolders,
  onSubfolderChange,
  genre,
  genres,
  onGenreChange,
  sourceFilter,
  sources,
  onSourceFilterChange,
  sortMode,
  onSortChange,
  hideDuplicates,
  onHideDuplicatesChange,
  onlyWithArt,
  onOnlyWithArtChange,
  preferRussian,
  onPreferRussianChange,
  subRowLeft,
  extraActions,
}) => {
  const [filtersOpen, setFiltersOpen] = useState(false);

  const countsTotal = platformCounts
    ? Object.values(platformCounts).reduce((acc, n) => acc + n, 0)
    : undefined;
  const allChipCount =
    totalUnfilteredCount !== undefined ? totalUnfilteredCount : countsTotal;

  const visiblePlatformFilters = UNIFIED_PLATFORM_FILTERS.filter((pf) => {
    if (pf.id === 'all') return !hideAllPlatform;
    if (!platformCounts) return true;
    return (platformCounts[pf.id] || 0) > 0 || platform === pf.id;
  });

  const activeExtraCount =
    (sourceFilter && sourceFilter !== 'all' ? 1 : 0) +
    (subfolder && subfolder !== 'all' ? 1 : 0) +
    (genre && genre !== 'all' ? 1 : 0) +
    (onlyWithArt ? 1 : 0) +
    (preferRussian ? 1 : 0);

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && onSearchSubmit) {
      e.preventDefault();
      onSearchSubmit();
    }
  };

  return (
    <div className="space-y-4 min-w-0">
      {/* Row 1: PS5 Floating Search Capsule + Minimal Sort / Filters */}
      <div className="flex flex-col md:flex-row gap-2.5 min-w-0">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-white/50 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder={searchPlaceholder}
            className="gb-input-lg w-full min-w-0 pl-11 pr-9"
          />
          {searchValue && (
            <button
              type="button"
              aria-label="Очистить поиск"
              onClick={() => {
                onSearchChange('');
                if (onSearchSubmit) setTimeout(onSearchSubmit, 0);
              }}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full text-white/50 hover:text-white cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onSearchSubmit && (
            <button
              type="button"
              disabled={searching}
              onClick={onSearchSubmit}
              className="h-11 px-6 rounded-full bg-white text-[#070A12] hover:bg-white/90 text-xs sm:text-sm font-bold inline-flex items-center gap-2 shrink-0 cursor-pointer disabled:opacity-45"
            >
              {searching ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <Search className="w-4 h-4 shrink-0" />
              )}
              <span>{searchButtonLabel}</span>
            </button>
          )}

          <PS5Select
            ariaLabel="Сортировка"
            value={sortMode}
            onChange={(val) => onSortChange(val as CatalogSortMode)}
            options={CATALOG_SORT_OPTIONS.map((opt) => ({
              value: opt.id,
              label: opt.label,
            }))}
            align="right"
            className="flex-1 md:flex-initial min-w-[168px]"
          />

          <button
            type="button"
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((prev) => !prev)}
            className={`h-11 px-4 rounded-full text-xs sm:text-sm font-semibold inline-flex items-center gap-2 shrink-0 transition-colors cursor-pointer ${
              filtersOpen || activeExtraCount > 0
                ? 'bg-white text-[#070A12]'
                : 'bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.12] text-white'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4 shrink-0" />
            <span>Фильтры</span>
            {activeExtraCount > 0 && (
              <span className="font-mono text-[11px] tabular-nums opacity-80">
                ({activeExtraCount})
              </span>
            )}
          </button>

          {extraActions}
        </div>
      </div>

      {/* Collapsible Glass Filters */}
      {filtersOpen && (
        <div className="rounded-3xl ps5-glass p-4 sm:p-5 flex flex-wrap items-center gap-4 text-xs ps5-slide-up">
          {onSourceFilterChange && sources && sources.length > 0 && (
            <div className="flex flex-col gap-1.5 min-w-[170px] flex-1 sm:flex-initial">
              <span className="text-[11px] text-white/60 pl-1">Источник</span>
              <PS5Select
                ariaLabel="Источник игр"
                size="md"
                value={sourceFilter || 'all'}
                onChange={onSourceFilterChange}
                options={sources.map((src) => ({
                  value: src.id,
                  label: `${src.label}${src.count !== undefined ? ` (${src.count})` : ''}`,
                }))}
                className="w-full"
              />
            </div>
          )}

          {onSubfolderChange && subfolders && subfolders.length > 0 && (
            <div className="flex flex-col gap-1.5 min-w-[170px] flex-1 sm:flex-initial">
              <span className="text-[11px] text-white/60 pl-1">Подпапка</span>
              <PS5Select
                ariaLabel="Подпапка"
                size="md"
                value={subfolder || 'all'}
                onChange={onSubfolderChange}
                options={[
                  { value: 'all', label: `Все папки (${subfolders.length})` },
                  ...subfolders.map((sf) => ({
                    value: sf.name,
                    label: `${sf.name} (${sf.count})`,
                  })),
                ]}
                className="w-full"
              />
            </div>
          )}

          {onGenreChange && genres && genres.length > 1 && (
            <div className="flex flex-col gap-1.5 min-w-[170px] flex-1 sm:flex-initial">
              <span className="text-[11px] text-white/60 pl-1">Жанр</span>
              <PS5Select
                ariaLabel="Жанр"
                size="md"
                value={genre || 'all'}
                onChange={onGenreChange}
                options={[
                  { value: 'all', label: `Все жанры (${genres.length})` },
                  ...genres.map((gr) => ({
                    value: gr.name,
                    label: `${gr.name} (${gr.count})`,
                  })),
                ]}
                className="w-full"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pt-1 sm:pt-5">
            {onOnlyWithArtChange && (
              <label className="inline-flex items-center gap-2.5 text-white/85 hover:text-white cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(onlyWithArt)}
                  onChange={(e) => onOnlyWithArtChange(e.target.checked)}
                  className="ps5-toggle"
                />
                <span>Только с обложкой</span>
              </label>
            )}

            <label className="inline-flex items-center gap-2.5 text-white/85 hover:text-white cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hideDuplicates}
                onChange={(e) => onHideDuplicatesChange(e.target.checked)}
                className="ps5-toggle"
              />
              <span>Скрывать дубликаты</span>
              {hideDuplicates &&
                rawTotalCount !== undefined &&
                allChipCount !== undefined &&
                rawTotalCount > allChipCount && (
                  <span className="font-mono text-[11px] text-white/50 tabular-nums">
                    ({allChipCount}/{rawTotalCount})
                  </span>
                )}
            </label>

            {onPreferRussianChange && (
              <label className="inline-flex items-center gap-2.5 text-white/85 hover:text-white cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(preferRussian)}
                  onChange={(e) => onPreferRussianChange(e.target.checked)}
                  className="ps5-toggle"
                />
                <span>Предпочитать русский перевод</span>
              </label>
            )}
          </div>
        </div>
      )}

      {/* Optional Quick Suggestions */}
      {subRowLeft && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-white/60 min-w-0">
          {subRowLeft}
        </div>
      )}

      {/* Row 2: PS5 White Pill Platform Switcher */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {visiblePlatformFilters.map((pf) => {
          const count =
            pf.id === 'all'
              ? allChipCount
              : platformCounts
                ? platformCounts[pf.id] || 0
                : undefined;
          const active = platform === pf.id;
          return (
            <button
              key={pf.id}
              type="button"
              onClick={() => onPlatformChange(pf.id)}
              className={`h-9 px-4 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums ${
                active
                  ? 'bg-white text-[#070A12]'
                  : 'bg-white/[0.06] hover:bg-white/[0.14] text-white/75 hover:text-white'
              }`}
            >
              <span>{pf.id === 'all' ? 'Все' : pf.shortLabel}</span>
              {count !== undefined && (
                <span
                  className={`ml-1.5 font-mono text-[11px] ${
                    active ? 'text-[#070A12]/60' : 'text-white/45'
                  }`}
                >
                  {count.toLocaleString('ru-RU')}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
