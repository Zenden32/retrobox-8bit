import React from 'react';
import {
  Download,
  FolderDown,
  Info,
  ListPlus,
  Loader2,
  Play,
  RefreshCw,
  Star,
  Trash2,
} from 'lucide-react';
import type { ConsolePlatformId } from '../emulator/platforms';
import type { UserCollection } from '../emulator/storage';
import { UnifiedCoverArt } from './UnifiedCoverArt';

interface UnifiedGameCardProps {
  title: string;
  platformLabel: string;
  coverPlatform?: ConsolePlatformId | 'other';
  sourceLabel?: string;
  headerRight?: string;
  variantCount?: number;
  isActive?: boolean;
  isCached?: boolean;
  coverUrl?: string | null;
  coverSubtitle: string;
  metaLine: string;
  description: string;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  collections?: UserCollection[];
  selectedCollectionIds?: string[];
  onToggleCollection?: (collectionId: string) => void;
  collectionMenuOpen?: boolean;
  onToggleCollectionMenu?: (e: React.MouseEvent) => void;
  launching?: boolean;
  primaryLabel?: string;
  onPrimaryAction: () => void;
  onOpenDetails: () => void;
  enriching?: boolean;
  onEnrich?: () => void;
  onDownloadRom?: () => void;
  onDownloadZip?: () => void;
  onDelete?: () => void;
}

export const UnifiedGameCard: React.FC<UnifiedGameCardProps> = ({
  title,
  platformLabel,
  coverPlatform,
  sourceLabel,
  headerRight,
  variantCount,
  isActive = false,
  isCached = false,
  coverUrl,
  coverSubtitle,
  metaLine,
  isFavorite = false,
  onToggleFavorite,
  collections = [],
  selectedCollectionIds = [],
  onToggleCollection,
  collectionMenuOpen = false,
  onToggleCollectionMenu,
  launching = false,
  primaryLabel,
  onPrimaryAction,
  onOpenDetails,
  enriching = false,
  onEnrich,
  onDownloadRom,
  onDownloadZip,
  onDelete,
}) => {
  const statusParts: string[] = [platformLabel];
  if (sourceLabel) statusParts.push(sourceLabel);
  if (variantCount && variantCount > 1) statusParts.push(`×${variantCount}`);
  if (isActive) {
    statusParts.push('Запущена');
  } else if (isCached) {
    statusParts.push('В кэше');
  }
  if (headerRight) statusParts.push(headerRight);

  const ctaText = primaryLabel || (isCached ? 'Играть' : 'Запуск');

  const lastPressRef = React.useRef(0);
  const press = (action?: () => void): React.ButtonHTMLAttributes<HTMLButtonElement> => {
    if (!action) return {};
    return {
      onClick: () => {
        if (Date.now() - lastPressRef.current < 450) return;
        action();
      },
      onPointerDown: (e) => {
        if (
          e.pointerType !== 'mouse' ||
          e.button !== 0 ||
          e.ctrlKey ||
          e.metaKey ||
          e.shiftKey ||
          e.altKey
        ) {
          return;
        }
        lastPressRef.current = Date.now();
        action();
      },
    };
  };

  return (
    <article
      data-gp-card="true"
      tabIndex={-1}
      className="group relative flex flex-col gap-2.5 min-w-0 rounded-2xl outline-none"
    >
      {/* Authentic PS5 Borderless Rounded Artwork Tile */}
      <div
        className={`relative aspect-[4/3] w-full rounded-2xl overflow-hidden bg-white/[0.04] transition-all duration-200 ${
          isActive
            ? 'ps5-focus-ring'
            : 'ring-1 ring-white/[0.08] group-hover:shadow-[0_14px_38px_rgba(0,0,0,0.55)]'
        }`}
      >
        <button
          type="button"
          {...press(onOpenDetails)}
          className="w-full h-full block cursor-pointer text-left focus:outline-none"
          aria-label={`Подробнее о ${title}`}
        >
          <UnifiedCoverArt
            src={coverUrl}
            title={title}
            subtitle={coverSubtitle}
            platform={coverPlatform}
            className="gp-card-art relative z-10 w-full h-full object-contain p-1 drop-shadow-[0_6px_18px_rgba(0,0,0,0.65)]"
          />
        </button>

        {/* Subtle bottom gradient scrim revealing quick actions on hover (always accessible on touch) */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#06080F]/92 via-[#06080F]/45 to-transparent opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity duration-200 z-10" />

        {/* Favorite Star */}
        {onToggleFavorite && (
          <button
            type="button"
            data-gp-action="favorite"
            {...press(onToggleFavorite)}
            title={isFavorite ? 'Убрать из избранного' : 'В избранное'}
            aria-label={isFavorite ? 'Убрать из избранного' : 'В избранное'}
            className={`gp-card-star absolute top-2.5 right-2.5 z-20 w-8 h-8 rounded-full bg-[#06080F]/65 backdrop-blur-md inline-flex items-center justify-center transition-all cursor-pointer ${
              isFavorite
                ? 'opacity-100 text-[#FBBF24]'
                : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 text-white/80 hover:text-[#FBBF24]'
            }`}
          >
            <Star className={`w-4 h-4 ${isFavorite ? 'fill-[#FBBF24]' : ''}`} />
          </button>
        )}

        {/* Floating Bottom Action Strip */}
        <div className="gp-card-strip absolute inset-x-2.5 bottom-2.5 z-20 flex items-center gap-1.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity duration-200">
          <button
            type="button"
            data-gp-primary="true"
            disabled={launching}
            {...press(onPrimaryAction)}
            className="h-8 px-4 rounded-full bg-white text-[#070A12] hover:bg-white/90 text-xs font-bold inline-flex items-center gap-1.5 shadow-lg cursor-pointer disabled:opacity-50"
          >
            {launching ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <Play className="w-3 h-3 shrink-0 fill-current" />
            )}
            <span>{ctaText}</span>
          </button>

          <div className="ml-auto flex items-center gap-1">
            {onToggleCollection && onToggleCollectionMenu && (
              <button
                type="button"
                {...press(() =>
                  onToggleCollectionMenu({ stopPropagation: () => {} } as React.MouseEvent)
                )}
                title="Добавить в коллекцию"
                aria-label={`Коллекции для ${title}`}
                className={`w-8 h-8 rounded-full bg-[#06080F]/70 backdrop-blur-md inline-flex items-center justify-center transition-colors cursor-pointer ${
                  selectedCollectionIds.length > 0
                    ? 'text-white bg-white/25'
                    : 'text-white/80 hover:text-white hover:bg-white/20'
                }`}
              >
                <ListPlus className="w-3.5 h-3.5" />
              </button>
            )}

            {onEnrich && (
              <button
                type="button"
                disabled={enriching}
                {...press(onEnrich)}
                title="Подобрать обложку и описание"
                aria-label={`Обновить ${title}`}
                className="w-8 h-8 rounded-full bg-[#06080F]/70 backdrop-blur-md text-white/80 hover:text-white hover:bg-white/20 inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-45"
              >
                {enriching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
              </button>
            )}

            <button
              type="button"
              data-gp-action="details"
              {...press(onOpenDetails)}
              title="Описание, скриншоты и версии ROM"
              aria-label={`Подробнее ${title}`}
              className="w-8 h-8 rounded-full bg-[#06080F]/70 backdrop-blur-md text-white/80 hover:text-white hover:bg-white/20 inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              <Info className="w-3.5 h-3.5" />
            </button>

            {onDownloadRom && (
              <button
                type="button"
                {...press(onDownloadRom)}
                title="Скачать файл ROM"
                aria-label={`Скачать ${title}`}
                className="hidden sm:inline-flex w-8 h-8 rounded-full bg-[#06080F]/70 backdrop-blur-md text-white/80 hover:text-white hover:bg-white/20 items-center justify-center transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            )}

            {onDownloadZip && (
              <button
                type="button"
                {...press(onDownloadZip)}
                title="Скачать .zip (ROM + описание)"
                aria-label={`Скачать ${title} (.zip)`}
                className="hidden md:inline-flex w-8 h-8 rounded-full bg-[#06080F]/70 backdrop-blur-md text-white/80 hover:text-white hover:bg-white/20 items-center justify-center transition-colors cursor-pointer"
              >
                <FolderDown className="w-3.5 h-3.5" />
              </button>
            )}

            {onDelete && (
              <button
                type="button"
                {...press(onDelete)}
                title="Удалить из кэша"
                aria-label={`Удалить ${title}`}
                className="w-8 h-8 rounded-full bg-[#06080F]/70 backdrop-blur-md text-white/75 hover:text-[#FDA4AF] hover:bg-[#4C0519]/80 inline-flex items-center justify-center transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Collection Picker Popover */}
        {collectionMenuOpen && onToggleCollection && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute right-2.5 bottom-12 z-30 w-52 rounded-2xl ps5-glass-strong shadow-2xl p-2 space-y-1 ps5-pop-in"
          >
            <div className="px-2.5 py-1 text-[11px] font-bold text-white">
              Коллекции
            </div>
            {collections.length === 0 ? (
              <div className="px-2.5 py-1 text-[11px] text-white/60">
                Создайте коллекцию вверху раздела.
              </div>
            ) : (
              collections.map((col) => {
                const checked = selectedCollectionIds.includes(col.id);
                return (
                  <label
                    key={col.id}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl hover:bg-white/[0.08] text-xs text-white cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onToggleCollection(col.id)}
                      className="ps5-toggle scale-75 origin-left -mr-2"
                    />
                    <span className="truncate">{col.name}</span>
                  </label>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Minimal Unboxed Caption Beneath Artwork (Authentic PS5 Store / Library Tile) */}
      <button
        type="button"
        {...press(onOpenDetails)}
        className="text-left min-w-0 px-0.5 space-y-0.5 cursor-pointer group/text"
      >
        <h3 className="text-sm font-bold text-white truncate">
          {title}
        </h3>
        <div className="text-xs text-white/55 truncate tabular-nums">
          {statusParts.join(' · ')}
          {metaLine ? ` · ${metaLine}` : ''}
        </div>
      </button>
    </article>
  );
};
