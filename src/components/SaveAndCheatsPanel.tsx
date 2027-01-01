import React, { useState } from 'react';
import { Bookmark, Camera, Download, Image as ImageIcon, Plus, Trash2, Upload, X } from 'lucide-react';
import type { CapturedScreenshot, SaveStateSlot } from '../emulator/storage';

export interface CheatEntry {
  id: string;
  code: string;
  label: string;
  enabled: boolean;
}

interface SaveAndCheatsPanelProps {
  hasRom?: boolean;
  slots: SaveStateSlot[];
  cheats: CheatEntry[];
  cheatsSupported?: boolean;
  cheatHint?: string;
  screenshots?: CapturedScreenshot[];
  onSaveSlot: (slotIndex: number) => void;
  onLoadSlot: (slotIndex: number) => void;
  onDeleteSlot: (slotIndex: number) => void;
  onAddCheat: (code: string, label: string) => void;
  onToggleCheat: (id: string) => void;
  onDeleteCheat: (id: string) => void;
  onCaptureScreenshot?: () => void;
  onDeleteScreenshot?: (id: string) => void;
  onSetPoster?: (shot: CapturedScreenshot) => void;
}

export const SaveAndCheatsPanel: React.FC<SaveAndCheatsPanelProps> = ({
  hasRom = true,
  slots,
  cheats,
  cheatsSupported = true,
  cheatHint = 'Game Genie, Action Replay или AAAA:VV',
  screenshots = [],
  onSaveSlot,
  onLoadSlot,
  onDeleteSlot,
  onAddCheat,
  onToggleCheat,
  onDeleteCheat,
  onCaptureScreenshot,
  onDeleteScreenshot,
  onSetPoster,
}) => {
  const [cheatCode, setCheatCode] = useState('');
  const [cheatLabel, setCheatLabel] = useState('');
  const [previewShot, setPreviewShot] = useState<CapturedScreenshot | null>(null);

  const slotMap = new Map<number, SaveStateSlot>();
  for (const s of slots) slotMap.set(s.slotIndex, s);

  const handleCheatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasRom || !cheatsSupported || !cheatCode.trim()) return;
    onAddCheat(cheatCode.trim().toUpperCase(), cheatLabel.trim() || 'Чит-код');
    setCheatCode('');
    setCheatLabel('');
  };

  const downloadShot = (shot: CapturedScreenshot) => {
    const a = document.createElement('a');
    a.href = shot.dataUrl;
    a.download = `${shot.title.replace(/\s+/g, '_')}_${shot.createdAt}.png`;
    a.click();
  };

  return (
    <div className="divide-y divide-white/[0.08]">
      {previewShot && (
        <div
          className="fixed inset-0 z-50 bg-[#03050A]/80 backdrop-blur-xl flex items-center justify-center p-4"
          onClick={() => setPreviewShot(null)}
        >
          <div
            className="w-full max-w-2xl rounded-3xl ps5-glass-strong shadow-2xl p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-display font-bold text-white truncate">
                  {previewShot.title}
                </div>
                <div className="text-xs text-white/55 tabular-nums">
                  {new Date(previewShot.createdAt).toLocaleString('ru-RU')}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {onSetPoster && (
                  <button
                    type="button"
                    onClick={() => {
                      onSetPoster(previewShot);
                      setPreviewShot(null);
                    }}
                    className="ps5-btn-glass h-9 px-4 text-xs"
                    title="Сделать этот скриншот постером игры"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>Назначить постером</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => downloadShot(previewShot)}
                  className="ps5-btn-primary h-9 px-4 text-xs"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Скачать PNG</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewShot(null)}
                  aria-label="Закрыть просмотр"
                  className="ps5-icon-circle w-9 h-9"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="rounded-2xl bg-black overflow-hidden flex items-center justify-center">
              <img
                src={previewShot.dataUrl}
                alt={previewShot.title}
                className="w-full max-h-[68dvh] object-contain pixelated-canvas"
              />
            </div>
          </div>
        </div>
      )}

      {/* 5 Save State Slots */}
      <section className="py-4 first:pt-0 space-y-3">
        <div className="flex items-center gap-2">
          <Bookmark className="w-4 h-4 text-white/75" />
          <h3 className="text-sm font-display font-bold text-white">Сохранения</h3>
          <span className="font-mono text-[11px] text-white/45">F5 / F8</span>
        </div>

        {!hasRom ? (
          <p className="text-xs text-white/55">
            Выберите игру, чтобы использовать слоты быстрого сохранения.
          </p>
        ) : (
          <div className="space-y-2">
            {[1, 2, 3, 4, 5].map((idx) => {
              const slot = slotMap.get(idx);
              return (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-2.5 rounded-2xl bg-white/[0.05] hover:bg-white/[0.08] p-2.5 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {slot?.screenshotDataUrl ? (
                      <img
                        src={slot.screenshotDataUrl}
                        alt={`Слот ${idx}`}
                        className="w-12 h-10 rounded-xl object-cover pixelated-canvas shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-10 rounded-xl bg-white/[0.06] flex items-center justify-center text-[11px] font-mono text-white/45 shrink-0">
                        #{idx}
                      </div>
                    )}

                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white">Слот {idx}</div>
                      <div className="text-[11px] text-white/55 truncate tabular-nums">
                        {slot
                          ? `${new Date(slot.updatedAt).toLocaleTimeString('ru-RU', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })} · ${slot.consoleRegion}`
                          : 'Пусто'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onSaveSlot(idx)}
                      title="Сохранить в этот слот"
                      className="ps5-btn-glass h-8 px-3 text-xs"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Сохр.</span>
                    </button>
                    {slot && (
                      <>
                        <button
                          type="button"
                          onClick={() => onLoadSlot(idx)}
                          title="Загрузить слот"
                          className="h-8 px-3.5 rounded-full bg-white text-[#070A12] hover:bg-white/90 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Загр.</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteSlot(idx)}
                          title="Очистить слот"
                          aria-label={`Очистить слот ${idx}`}
                          className="w-8 h-8 rounded-full inline-flex items-center justify-center text-white/55 hover:text-[#FDA4AF] hover:bg-[#4C0519]/50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Universal Cheats */}
      {hasRom && cheatsSupported && (
        <section className="py-4 space-y-3">
          <div>
            <h3 className="text-sm font-display font-bold text-white">Чит-коды</h3>
            <p className="text-xs text-white/55 mt-0.5">{cheatHint}</p>
          </div>

          <form onSubmit={handleCheatSubmit} className="flex flex-col sm:flex-row gap-2 min-w-0">
            <input
              type="text"
              value={cheatCode}
              onChange={(e) => setCheatCode(e.target.value)}
              placeholder="SXIOPO"
              className="gb-input-md w-full sm:w-28 min-w-0 font-mono uppercase"
            />
            <input
              type="text"
              value={cheatLabel}
              onChange={(e) => setCheatLabel(e.target.value)}
              placeholder="Описание"
              className="gb-input-md flex-1 w-full min-w-0"
            />
            <button
              type="submit"
              className="h-9 px-4 rounded-full bg-white text-[#070A12] hover:bg-white/90 text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>ОК</span>
            </button>
          </form>

          {cheats.length > 0 && (
            <div className="space-y-1.5">
              {cheats.map((ch) => (
                <div
                  key={ch.id}
                  className="flex items-center justify-between gap-2 rounded-2xl bg-white/[0.05] px-3.5 py-2.5"
                >
                  <label className="flex items-center gap-2.5 min-w-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ch.enabled}
                      onChange={() => onToggleCheat(ch.id)}
                      className="ps5-toggle"
                    />
                    <span className="text-xs font-mono font-semibold text-white shrink-0">
                      {ch.code}
                    </span>
                    <span className="text-xs text-white/75 truncate">{ch.label}</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => onDeleteCheat(ch.id)}
                    className="p-1 text-white/50 hover:text-[#FDA4AF] cursor-pointer"
                    aria-label="Удалить код"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Screenshots Album */}
      {hasRom && (
        <section className="py-4 last:pb-0 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Camera className="w-4 h-4 text-white/75" />
              <h3 className="text-sm font-display font-bold text-white">
                Скриншоты ({screenshots.length})
              </h3>
            </div>
            {onCaptureScreenshot && (
              <button
                type="button"
                onClick={onCaptureScreenshot}
                className="ps5-btn-glass h-8 px-3.5 text-xs"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Снять</span>
              </button>
            )}
          </div>

          {screenshots.length === 0 ? (
            <p className="text-xs text-white/55">
              Снимки экрана появятся здесь для просмотра и скачивания.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {screenshots.slice(0, 8).map((shot) => (
                <div
                  key={shot.id}
                  className="group relative rounded-2xl bg-white/[0.05] overflow-hidden ring-1 ring-white/[0.08]"
                >
                  <button
                    type="button"
                    onClick={() => setPreviewShot(shot)}
                    className="block w-full aspect-[4/3] bg-black overflow-hidden cursor-pointer"
                    title="Увеличить скриншот"
                  >
                    <img
                      src={shot.dataUrl}
                      alt={shot.title}
                      className="w-full h-full object-cover pixelated-canvas"
                    />
                  </button>
                  <div className="flex items-center justify-between gap-1 px-2.5 py-1.5 text-[10px] font-mono text-white/60 tabular-nums">
                    <span className="truncate">
                      {new Date(shot.createdAt).toLocaleTimeString('ru-RU', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {onSetPoster && (
                        <button
                          type="button"
                          onClick={() => onSetPoster(shot)}
                          title="Назначить постером игры"
                          className="p-0.5 text-white/60 hover:text-[#FBBF24] cursor-pointer"
                        >
                          <ImageIcon className="w-3 h-3" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => downloadShot(shot)}
                        title="Скачать PNG"
                        className="p-0.5 text-white/60 hover:text-white cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                      </button>
                      {onDeleteScreenshot && (
                        <button
                          type="button"
                          onClick={() => onDeleteScreenshot(shot.id)}
                          title="Удалить скриншот"
                          className="p-0.5 text-white/60 hover:text-[#FDA4AF] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
