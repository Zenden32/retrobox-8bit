import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FolderDown,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { CatalogVariantRef } from '../emulator/catalogIdentity';
import { isWeakCatalogDescription } from '../emulator/retroCatalogDb';
import { imageFileToPosterDataUrl } from '../emulator/customPoster';
import type { CapturedScreenshot } from '../emulator/storage';
import { UnifiedCoverArt } from './UnifiedCoverArt';
import { ModalPortal } from './PageLayout';
import { dedupeImageUrls } from '../../server/imageDedupe';
import { PS5Select } from './PS5Select';

export interface RomVariantOption {
  fid?: string;
  id?: string;
  label: string;
  sizeLabel: string;
  group: string;
  mflUrl?: string;
  isRussian: boolean;
  isCached?: boolean;
  fileName?: string;
  crc32?: string;
  sourceType?: CatalogVariantRef['sourceType'];
  sourceId?: string;
  romUrl?: string | null;
  emulandPath?: string;
  archiveIdentifier?: string;
}

export interface GameDetailData {
  id: string;
  title: string;
  platformLabel: string;
  genre?: string;
  year?: string;
  developer?: string;
  players?: string;
  sizeLabel?: string;
  mapperInfo?: string;
  crc32?: string;
  description: string;
  coverUrl?: string | null;
  screenshots?: string[];
  filePath?: string;
  subfolder?: string;
  isCached?: boolean;
  metaStatus?: 'basic' | 'enriched';
  variants?: RomVariantOption[];
}

interface GameDetailModalProps {
  game: GameDetailData | null;
  enriching?: boolean;
  launching?: boolean;
  onClose: () => void;
  onLaunch: (selectedVariant?: RomVariantOption) => void;
  onEnrich?: () => void;
  onDownloadRom?: (selectedVariant?: RomVariantOption) => void;
  onDownloadZip?: (selectedVariant?: RomVariantOption) => void;
  customPosterUrl?: string | null;
  capturedScreenshots?: CapturedScreenshot[];
  onSetPoster?: (url: string | null) => void;
  onDeleteScreenshot?: (id: string) => void;
}

function getVariantKey(v: RomVariantOption, idx: number): string {
  return v.fid || v.id || v.mflUrl || v.romUrl || v.emulandPath || v.archiveIdentifier || `${v.label}-${idx}`;
}

export const GameDetailModal: React.FC<GameDetailModalProps> = ({
  game,
  enriching = false,
  launching = false,
  onClose,
  onLaunch,
  onEnrich,
  onDownloadRom,
  onDownloadZip,
  customPosterUrl = null,
  capturedScreenshots = [],
  onSetPoster,
  onDeleteScreenshot,
}) => {
  const [selectedImgIdx, setSelectedImgIdx] = useState(0);
  const [selectedVarKey, setSelectedVarKey] = useState<string>('');
  const [brokenUrls, setBrokenUrls] = useState<Record<string, boolean>>({});
  const [posterPickerOpen, setPosterPickerOpen] = useState(false);
  const [posterBusy, setPosterBusy] = useState(false);
  const [posterError, setPosterError] = useState<string | null>(null);
  const posterFileRef = React.useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setSelectedImgIdx(0);
    setBrokenUrls({});
    setPosterPickerOpen(false);
    setPosterError(null);
    setSelectedVarKey(game?.variants?.[0] ? getVariantKey(game.variants[0], 0) : '');
  }, [game?.id, game?.variants, customPosterUrl]);

  useEffect(() => {
    if (!game) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game, onClose]);

  if (!game) return null;

  const posterUrl = (customPosterUrl || '').trim() || null;
  const coverImage = posterUrl || game.coverUrl || null;
  const allImages = dedupeImageUrls([
    ...(coverImage ? [coverImage] : []),
    ...(game.screenshots || []),
    ...capturedScreenshots.map((s) => s.dataUrl),
  ]).filter((url) => !brokenUrls[url]);
  const posterCandidates = dedupeImageUrls(
    [
      ...capturedScreenshots.map((s) => s.dataUrl),
      ...(game.screenshots || []),
      ...(game.coverUrl ? [game.coverUrl] : []),
    ]
  ).map((url, idx) => ({
    url,
    label: capturedScreenshots.find((s) => s.dataUrl === url)
      ? `Мой скриншот · ${new Date(capturedScreenshots.find((s) => s.dataUrl === url)!.createdAt).toLocaleDateString('ru-RU')}`
      : game.screenshots?.includes(url)
        ? `Скриншот игры №${(game.screenshots || []).indexOf(url) + 1}`
        : 'Исходная обложка',
  }));

  const handlePosterFilePicked = async (files: FileList | null) => {
    const file = files && files[0];
    if (!file || !onSetPoster) return;
    setPosterBusy(true);
    setPosterError(null);
    try {
      const dataUrl = await imageFileToPosterDataUrl(file);
      onSetPoster(dataUrl);
      setPosterPickerOpen(false);
    } catch (err) {
      setPosterError(err instanceof Error ? err.message : 'Не удалось загрузить изображение');
    } finally {
      setPosterBusy(false);
    }
  };

  const activeImage = allImages[selectedImgIdx] || allImages[0] || null;
  const variants = game.variants || [];
  const activeVariant =
    variants.find((v, idx) => getVariantKey(v, idx) === selectedVarKey) || variants[0];
  const hasMultiSourceVariants = variants.some((v) => v.sourceType && v.sourceType !== 'emuland');

  return (
    <ModalPortal>
      <div
        data-modal-root="true"
        role="dialog"
        aria-modal="true"
        aria-label={game.title}
        className="fixed inset-0 m-0 z-50 bg-[#03050A]/75 backdrop-blur-lg flex items-center justify-center p-3 sm:p-6 ps5-fade-in"
        onClick={onClose}
      >
      <div
        onClick={(e) => e.stopPropagation()}
        className="rounded-3xl ps5-glass-strong shadow-2xl max-w-3xl w-full max-h-[90dvh] flex flex-col overflow-hidden ps5-slide-up"
      >
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-white truncate">
              {game.title}
            </h2>
            <div className="flex flex-wrap items-center gap-x-2 text-xs text-white/60 mt-0.5 tabular-nums">
              <span className="text-white/85 font-medium">{game.platformLabel}</span>
              {game.year && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{game.year}</span>
                </>
              )}
              {game.developer && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="break-words">{game.developer}</span>
                </>
              )}
              {(activeVariant?.isCached || game.isCached) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#34D399] font-semibold">В кэше</span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть карточку игры"
            className="ps5-icon-circle w-9 h-9"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-[300px_minmax(0,1fr)] gap-6 items-start min-w-0">
            <div className="space-y-3 min-w-0">
              <div className="aspect-[4/3] rounded-2xl bg-black/50 ring-1 ring-white/[0.10] overflow-hidden flex items-center justify-center">
                {activeImage ? (
                  <img
                    src={activeImage}
                    alt={`Обложка ${game.title}`}
                    referrerPolicy="no-referrer"
                    onError={() => setBrokenUrls((p) => ({ ...p, [activeImage]: true }))}
                    className="w-full h-full object-contain bg-black/40"
                  />
                ) : (
                  <UnifiedCoverArt
                    src={null}
                    title={game.title}
                    subtitle={game.platformLabel}
                  />
                )}
              </div>

              {allImages.length > 1 && (
                <div className="flex items-center gap-2.5 overflow-x-auto p-1.5 -mx-1.5 no-scrollbar">
                  {allImages.map((imgUrl, idx) => (
                    <button
                      key={imgUrl}
                      type="button"
                      onClick={() => setSelectedImgIdx(idx)}
                      className={`w-[72px] h-[54px] rounded-xl overflow-hidden shrink-0 cursor-pointer bg-black/50 transition-all duration-150 ${
                        idx === selectedImgIdx
                          ? 'ring-2 ring-white ring-offset-2 ring-offset-[#0B1020] opacity-100'
                          : 'ring-1 ring-white/15 opacity-60 hover:opacity-100'
                      }`}
                    >
                      <img
                        src={imgUrl}
                        alt={`Кадр ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                    </button>
                  ))}
                </div>
              )}

              {onSetPoster && (
                <div className="space-y-2 min-w-0">
                  <input
                    ref={posterFileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      void handlePosterFilePicked(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPosterPickerOpen((v) => !v)}
                      className="ps5-btn-glass h-9 px-3 text-xs flex-1 min-w-0"
                      aria-expanded={posterPickerOpen}
                    >
                      <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {posterUrl ? 'Сменить постер' : 'Назначить постер'}
                      </span>
                    </button>
                    {posterUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          onSetPoster(null);
                          setPosterPickerOpen(false);
                        }}
                        title="Вернуть исходную обложку"
                        className="ps5-btn-glass h-9 px-3 text-xs shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                        <span>Сбросить</span>
                      </button>
                    )}
                  </div>

                  {posterPickerOpen && (
                    <div className="rounded-2xl bg-white/[0.04] ring-1 ring-white/[0.08] p-3 space-y-3 min-w-0">
                      <div className="text-[11px] font-semibold text-white">
                        Выберите картинку для постера
                      </div>
                      {posterCandidates.length > 0 ? (
                        <div className="grid grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-0.5">
                          {posterCandidates.map((cand) => {
                            const isActive = cand.url === posterUrl || cand.url === coverImage;
                            return (
                              <button
                                key={cand.url.slice(0, 120)}
                                type="button"
                                onClick={() => {
                                  onSetPoster(cand.url);
                                  setPosterPickerOpen(false);
                                }}
                                title={cand.label}
                                className={`relative aspect-[4/3] rounded-lg overflow-hidden bg-black/50 cursor-pointer transition-all ${
                                  isActive
                                    ? 'ring-2 ring-white'
                                    : 'ring-1 ring-white/15 hover:ring-white/60'
                                }`}
                              >
                                <img
                                  src={cand.url}
                                  alt={cand.label}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-[11px] text-white/55">
                          Скриншотов пока нет — сделайте снимок в игре или загрузите файл.
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={posterBusy}
                          onClick={() => posterFileRef.current?.click()}
                          className="ps5-btn-glass h-9 px-3 text-xs"
                        >
                          {posterBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          ) : (
                            <Upload className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>Загрузить файл</span>
                        </button>
                        <span className="text-[10px] text-white/45">
                          PNG, JPG или WebP с компьютера
                        </span>
                      </div>
                      {posterError && (
                        <p className="text-[11px] text-[#FDA4AF]">{posterError}</p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {capturedScreenshots.length > 0 && (
                <div className="space-y-2 min-w-0">
                  <h3 className="text-xs font-semibold text-white">
                    Мои скриншоты ({capturedScreenshots.length})
                  </h3>
                  <div className="grid grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-0.5">
                    {capturedScreenshots.map((shot) => {
                      const imgIdx = allImages.indexOf(shot.dataUrl);
                      const isPoster = posterUrl === shot.dataUrl;
                      return (
                        <div
                          key={shot.id}
                          className={`relative aspect-[4/3] rounded-lg overflow-hidden bg-black/50 ring-1 ${
                            isPoster ? 'ring-2 ring-[#FBBF24]' : 'ring-white/15'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              if (imgIdx >= 0) setSelectedImgIdx(imgIdx);
                            }}
                            title="Открыть скриншот"
                            className="block w-full h-full cursor-pointer"
                          >
                            <img
                              src={shot.dataUrl}
                              alt={shot.title}
                              className="w-full h-full object-cover"
                            />
                          </button>
                          {onSetPoster && (
                            <button
                              type="button"
                              onClick={() => onSetPoster(shot.dataUrl)}
                              title={isPoster ? 'Этот скриншот — постер' : 'Сделать постером'}
                              className={`absolute left-1 bottom-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold cursor-pointer ${
                                isPoster
                                  ? 'bg-[#FBBF24] text-[#070A12]'
                                  : 'bg-[#06080F]/80 text-white/85 hover:bg-white hover:text-[#070A12]'
                              }`}
                            >
                              {isPoster ? 'Постер' : 'На постер'}
                            </button>
                          )}
                          {onDeleteScreenshot && (
                            <button
                              type="button"
                              onClick={() => onDeleteScreenshot(shot.id)}
                              title="Удалить скриншот"
                              className="absolute right-1 top-1 w-6 h-6 rounded-full bg-[#06080F]/80 text-white/75 hover:text-[#FDA4AF] inline-flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {onEnrich && (
                <button
                  type="button"
                  disabled={enriching}
                  onClick={onEnrich}
                  className="ps5-btn-glass w-full h-10 text-xs"
                >
                  {enriching ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {enriching
                      ? 'Загрузка...'
                      : game.metaStatus === 'enriched'
                        ? 'Обновить обложку и описание'
                        : 'Подобрать описание и скрины'}
                  </span>
                </button>
              )}
            </div>

            <div className="space-y-4 min-w-0">
              <div className="grid grid-cols-2 gap-x-4 gap-y-3 pb-4 border-b border-white/[0.08] text-xs min-w-0">
                <div>
                  <span className="text-white/45 block text-[11px]">Жанр</span>
                  <span className="font-semibold text-white">{game.genre || game.platformLabel}</span>
                </div>
                <div>
                  <span className="text-white/45 block text-[11px]">Игроки</span>
                  <span className="font-semibold text-white">{game.players || '1–2 игрока'}</span>
                </div>
                <div>
                  <span className="text-white/45 block text-[11px]">Система / Маппер</span>
                  <span className="font-semibold text-white">{game.mapperInfo || game.platformLabel}</span>
                </div>
                <div>
                  <span className="text-white/45 block text-[11px]">Размер · CRC32</span>
                  <span className="font-mono font-semibold text-white tabular-nums">
                    {activeVariant?.sizeLabel || game.sizeLabel || 'ROM'}
                    {(activeVariant?.crc32 || game.crc32) ? ` · ${activeVariant?.crc32 || game.crc32}` : ''}
                  </span>
                </div>
              </div>

              {variants.length > 0 && (
                <div className="space-y-1.5">
                  <label htmlFor="variant-select" className="text-xs font-semibold text-white block">
                    {hasMultiSourceVariants
                      ? `Версии и источники (${variants.length})`
                      : `Версия образа (${variants.length})`}
                  </label>
                  <PS5Select
                    id="variant-select"
                    ariaLabel="Версия образа"
                    value={selectedVarKey}
                    onChange={setSelectedVarKey}
                    options={variants.map((v, idx) => ({
                      value: getVariantKey(v, idx),
                      label: `${v.isCached ? '[В кэше] ' : ''}${v.isRussian ? '[RU] ' : ''}${v.label}`,
                      hint: `${v.sizeLabel} · ${v.group}`,
                    }))}
                    className="w-full"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold text-white">Описание</h3>
                {enriching ? (
                  <div className="flex items-center gap-2 text-xs text-white/60 py-1">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Загрузка описания...</span>
                  </div>
                ) : game.description && !isWeakCatalogDescription(game.description) ? (
                  <p className="text-sm text-white/75 leading-relaxed whitespace-pre-line">
                    {game.description}
                  </p>
                ) : (
                  <p className="text-xs text-white/45 italic">
                    Описание для этой игры пока не загружено.
                  </p>
                )}
              </div>

              {game.filePath && (
                <div className="pt-3 border-t border-white/[0.08] flex items-start gap-2 text-[11px] font-mono text-white/55 break-all">
                  <HardDrive className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                  <span>{game.filePath}</span>
                </div>
              )}

              {(activeVariant?.isCached || game.isCached) && (
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#34D399]">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Сохранена в локальном кэше для мгновенного запуска.</span>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="px-6 py-4 bg-white/[0.03] border-t border-white/[0.08] flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            {onDownloadRom && (
              <button
                type="button"
                onClick={() => onDownloadRom(activeVariant)}
                className="ps5-btn-glass h-10 text-xs flex-1 sm:flex-initial"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>Скачать ROM</span>
              </button>
            )}
            {onDownloadZip && (
              <button
                type="button"
                onClick={() => onDownloadZip(activeVariant)}
                className="ps5-btn-glass h-10 text-xs flex-1 sm:flex-initial"
              >
                <FolderDown className="w-4 h-4 shrink-0" />
                <span>Скачать ZIP</span>
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={launching}
            onClick={() => onLaunch(activeVariant)}
            className="ps5-btn-primary h-11 px-7 w-full sm:w-auto sm:ml-auto"
          >
            {launching ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <Play className="w-4 h-4 shrink-0 fill-current" />
            )}
            <span>{launching ? 'Подготовка...' : 'Играть'}</span>
          </button>
        </div>
      </div>
      </div>
    </ModalPortal>
  );
};
