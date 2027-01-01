import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { PS5Select } from './PS5Select';

interface PaginationBarProps {
  currentPage: number;
  totalPages: number;
  disabled?: boolean;
  compact?: boolean;
  summaryText?: string;
  onPageChange: (nextPage: number) => void;
}

function buildPageList(
  current: number,
  total: number,
  maxVisible: number
): Array<number | 'ellipsis'> {
  if (total <= maxVisible) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const siblingCount = maxVisible <= 5 ? 0 : 1;
  const start = Math.max(2, current - siblingCount);
  const end = Math.min(total - 1, current + siblingCount);
  if (start > 2) pages.push('ellipsis');
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

export const PaginationBar: React.FC<PaginationBarProps> = ({
  currentPage,
  totalPages,
  disabled = false,
  compact = false,
  summaryText,
  onPageChange,
}) => {
  if (totalPages <= 1) return null;

  const desktopPages = buildPageList(currentPage, totalPages, 7);
  const mobilePages = buildPageList(currentPage, totalPages, 5);

  if (compact) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 py-2.5 border-y border-white/[0.08] text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono text-white/85 tabular-nums whitespace-nowrap">
            Стр. {currentPage} / {totalPages}
          </span>
          {summaryText && (
            <span className="hidden sm:inline font-mono text-[11px] text-white/50 truncate tabular-nums">
              · {summaryText}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={disabled || currentPage <= 1}
            onClick={() => onPageChange(Math.max(1, currentPage - 1))}
            aria-label="Предыдущая страница"
            className="ps5-btn-glass h-9 px-3.5 text-xs"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Назад</span>
          </button>

          {totalPages > 2 && (
            <PS5Select
              ariaLabel="Выбрать страницу"
              size="md"
              disabled={disabled}
              value={String(currentPage)}
              onChange={(val) => onPageChange(Number(val))}
              options={Array.from({ length: totalPages }, (_, i) => ({
                value: String(i + 1),
                label: `${i + 1}`,
              }))}
              align="right"
              className="min-w-[74px] font-mono tabular-nums"
            />
          )}

          <button
            type="button"
            disabled={disabled || currentPage >= totalPages}
            onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
            aria-label="Следующая страница"
            className="ps5-btn-glass h-9 px-3.5 text-xs"
          >
            <span>Вперёд</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-white/[0.08] text-xs">
      <div className="flex items-center justify-between sm:justify-start gap-2 min-w-0">
        <span className="font-mono text-white/55 tabular-nums truncate">
          {summaryText ? `${summaryText} · ` : ''}
          Страница {currentPage} из {totalPages}
        </span>

        {totalPages > 2 && (
          <PS5Select
            ariaLabel="Перейти к странице"
            size="md"
            disabled={disabled}
            value={String(currentPage)}
            onChange={(val) => onPageChange(Number(val))}
            options={Array.from({ length: totalPages }, (_, i) => ({
              value: String(i + 1),
              label: `Стр. ${i + 1}`,
            }))}
            align="right"
            className="sm:hidden min-w-[98px] font-mono tabular-nums"
          />
        )}
      </div>

      {/* Mobile */}
      <div className="flex sm:hidden items-center justify-between gap-1 w-full">
        <button
          type="button"
          disabled={disabled || currentPage <= 1}
          onClick={() => onPageChange(Math.max(1, currentPage - 1))}
          className="ps5-btn-glass h-10 px-3.5 text-xs"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Назад</span>
        </button>

        <div className="flex items-center justify-center gap-1 min-w-0">
          {mobilePages.map((entry, idx) =>
            entry === 'ellipsis' ? (
              <span key={`me-${idx}`} className="px-1 text-white/40 select-none">
                …
              </span>
            ) : (
              <button
                key={entry}
                type="button"
                disabled={disabled}
                onClick={() => onPageChange(entry)}
                className={`min-w-9 h-9 px-2 rounded-full font-mono font-semibold tabular-nums inline-flex items-center justify-center transition-colors cursor-pointer ${
                  entry === currentPage
                    ? 'bg-white text-[#070A12]'
                    : 'bg-white/[0.06] hover:bg-white/[0.14] text-white/75'
                }`}
              >
                {entry}
              </button>
            )
          )}
        </div>

        <button
          type="button"
          disabled={disabled || currentPage >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
          className="ps5-btn-glass h-10 px-3.5 text-xs"
        >
          <span>Вперёд</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Desktop */}
      <div className="hidden sm:flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={disabled || currentPage <= 1}
          onClick={() => onPageChange(Math.max(1, currentPage - 1))}
          className="ps5-btn-glass h-9 px-3.5 text-xs"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>Назад</span>
        </button>

        {desktopPages.map((entry, idx) =>
          entry === 'ellipsis' ? (
            <span key={`de-${idx}`} className="px-1.5 text-white/40 select-none">
              …
            </span>
          ) : (
            <button
              key={entry}
              type="button"
              disabled={disabled}
              onClick={() => onPageChange(entry)}
              className={`min-w-9 h-9 px-2 rounded-full font-mono font-semibold tabular-nums inline-flex items-center justify-center transition-colors cursor-pointer ${
                entry === currentPage
                  ? 'bg-white text-[#070A12]'
                  : 'bg-white/[0.06] hover:bg-white/[0.14] text-white/75'
              }`}
            >
              {entry}
            </button>
          )
        )}

        <button
          type="button"
          disabled={disabled || currentPage >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
          className="ps5-btn-glass h-9 px-3.5 text-xs"
        >
          <span>Вперёд</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
