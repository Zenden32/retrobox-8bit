import React from 'react';
import { Check, HardDrive, Loader2 } from 'lucide-react';
import { ModalPortal } from './PageLayout';

export type LaunchStageId =
  | 'checking_cache'
  | 'downloading'
  | 'enriching'
  | 'caching'
  | 'booting';

export interface LaunchPipelineState {
  title: string;
  platformLabel: string;
  stage: LaunchStageId;
  fromCache: boolean;
  bytesLoadedKb?: number;
  statusDetail: string;
}

const STAGES: Array<{ id: LaunchStageId; label: string }> = [
  { id: 'checking_cache', label: 'Проверка локального кэша' },
  { id: 'downloading', label: 'Загрузка файла картриджа' },
  { id: 'enriching', label: 'Загрузка описания и скриншотов' },
  { id: 'caching', label: 'Кэширование и запуск приставки' },
];

export const LaunchProgressOverlay: React.FC<{
  state: LaunchPipelineState | null;
}> = ({ state }) => {
  if (!state) return null;

  const activeIdx = STAGES.findIndex((s) => s.id === state.stage);
  const currentIdx = activeIdx >= 0 ? activeIdx : STAGES.length - 1;

  return (
    <ModalPortal>
      <div
        role="status"
        aria-live="polite"
        className="fixed inset-0 m-0 z-50 bg-[#04060D]/80 backdrop-blur-xl flex items-center justify-center p-4 ps5-fade-in"
      >
      <div className="rounded-3xl ps5-glass-strong shadow-2xl max-w-md w-full p-6 space-y-5 ps5-slide-up">
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-white/[0.08]">
          <div className="min-w-0">
            <h3 className="font-display text-base font-bold text-white truncate">
              {state.title}
            </h3>
            <p className="text-xs text-white/60 mt-0.5">
              {state.platformLabel}
              {state.fromCache ? ' · Из локального кэша' : ''}
            </p>
          </div>
          <Loader2 className="w-5 h-5 animate-spin text-white shrink-0 mt-0.5" />
        </div>

        <div className="space-y-3">
          {STAGES.map((step, idx) => {
            const done = idx < currentIdx;
            const active = idx === currentIdx;
            const skipDownload = state.fromCache && step.id === 'downloading';
            return (
              <div
                key={step.id}
                className={`flex items-center gap-3 text-xs ${
                  active
                    ? 'font-semibold text-white'
                    : done || skipDownload
                      ? 'text-[#34D399]'
                      : 'text-white/40'
                }`}
              >
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                    done || skipDownload
                      ? 'bg-[#34D399]/20 text-[#34D399]'
                      : active
                        ? 'bg-white text-[#070A12]'
                        : 'bg-white/[0.06] text-white/45'
                  }`}
                >
                  {done || skipDownload ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : active ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <span className="font-mono text-[10px] tabular-nums">{idx + 1}</span>
                  )}
                </div>
                <span className="flex-1 truncate">
                  {skipDownload ? 'Взято из локального кэша' : step.label}
                </span>
                {active && state.bytesLoadedKb !== undefined && step.id === 'downloading' && (
                  <span className="font-mono text-[11px] tabular-nums text-white/80">
                    {state.bytesLoadedKb} КБ
                  </span>
                )}
              </div>
            );
          })}
        </div>

        <div className="rounded-2xl bg-white/[0.05] px-4 py-2.5 text-xs font-mono text-white/65 flex items-center gap-2">
          <HardDrive className="w-3.5 h-3.5 shrink-0 text-white/75" />
          <span className="truncate">{state.statusDetail}</span>
        </div>
      </div>
      </div>
    </ModalPortal>
  );
};
