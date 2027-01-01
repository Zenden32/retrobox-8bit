import React from 'react';
import { Gamepad2, X } from 'lucide-react';
import type { DetectedGamepadInfo } from '../emulator/gamepadEngine';
import type { CapturedScreenshot, SaveStateSlot } from '../emulator/storage';
import { SaveAndCheatsPanel, type CheatEntry } from './SaveAndCheatsPanel';

interface ConsoleInspectorContentProps {
  hasRom?: boolean;
  gamepads: DetectedGamepadInfo[];
  slots: SaveStateSlot[];
  cheats: CheatEntry[];
  cheatsSupported?: boolean;
  cheatHint?: string;
  screenshots?: CapturedScreenshot[];
  onOpenGamepadsTab: () => void;
  onSaveSlot: (slotIndex: number) => void;
  onLoadSlot: (slotIndex: number) => void;
  onDeleteSlot: (slotIndex: number) => void;
  onAddCheat: (code: string, label: string) => void;
  onToggleCheat: (id: string) => void;
  onDeleteCheat: (id: string) => void;
  onCaptureScreenshot?: () => void;
  onDeleteScreenshot?: (id: string) => void;
}

export const ConsoleInspectorContent: React.FC<ConsoleInspectorContentProps> = ({
  hasRom = true,
  gamepads,
  slots,
  cheats,
  cheatsSupported = true,
  cheatHint,
  screenshots,
  onOpenGamepadsTab,
  onSaveSlot,
  onLoadSlot,
  onDeleteSlot,
  onAddCheat,
  onToggleCheat,
  onDeleteCheat,
  onCaptureScreenshot,
  onDeleteScreenshot,
}) => {
  return (
    <div className="space-y-5 divide-y divide-[#2B323D]">
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Gamepad2 className="w-4 h-4 text-[#60A5FA]" />
            <h2 className="text-sm font-semibold text-[#F0F3F7]">
              Контроллеры
            </h2>
          </div>
          <button
            type="button"
            onClick={onOpenGamepadsTab}
            className="text-xs font-medium text-[#60A5FA] hover:underline whitespace-nowrap cursor-pointer"
          >
            Настроить
          </button>
        </div>

        {gamepads.length === 0 ? (
          <p className="text-xs text-[#9BA6B5] leading-relaxed">
            Геймпады не подключены · Клавиатура: стрелки, Z/X, Enter.
          </p>
        ) : (
          <div className="space-y-1.5">
            {gamepads.map((gp) => (
              <div
                key={`${gp.index}-${gp.id}`}
                className="rounded-lg bg-[#1C222B] border border-[#2B323D] px-3 py-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F0F3F7] truncate">
                    {gp.displayName}
                  </span>
                  <span className="text-[11px] font-mono text-[#10B981] shrink-0">
                    {gp.assignedPlayer === 0 ? 'Выкл.' : `Игрок ${gp.assignedPlayer}`}
                  </span>
                </div>
                <div className="text-[11px] text-[#9BA6B5] mt-0.5">
                  {gp.transportLabel} · {gp.familyLabel}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="pt-5">
        <SaveAndCheatsPanel
          hasRom={hasRom}
          slots={slots}
          cheats={cheats}
          cheatsSupported={cheatsSupported}
          cheatHint={cheatHint}
          screenshots={screenshots}
          onSaveSlot={onSaveSlot}
          onLoadSlot={onLoadSlot}
          onDeleteSlot={onDeleteSlot}
          onAddCheat={onAddCheat}
          onToggleCheat={onToggleCheat}
          onDeleteCheat={onDeleteCheat}
          onCaptureScreenshot={onCaptureScreenshot}
          onDeleteScreenshot={onDeleteScreenshot}
        />
      </div>
    </div>
  );
};

interface MobileInspectorDrawerProps extends ConsoleInspectorContentProps {
  open: boolean;
  onClose: () => void;
}

export const MobileInspectorDrawer: React.FC<MobileInspectorDrawerProps> = ({
  open,
  onClose,
  ...rest
}) => {
  if (!open) return null;

  return (
    <div
      className="lg:hidden fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[85dvh] bg-[#161B22] rounded-t-2xl sm:rounded-2xl border-t sm:border border-[#2B323D] shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 px-4 py-3 border-b border-[#2B323D] flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-[#F0F3F7]">
            Слоты и контроллеры
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть панель"
            className="gb-icon-sm bg-[#1C222B] hover:bg-[#252D38] border-[#2B323D] text-[#D7DFEA]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <ConsoleInspectorContent
            {...rest}
            onOpenGamepadsTab={() => {
              onClose();
              rest.onOpenGamepadsTab();
            }}
          />
        </div>
      </div>
    </div>
  );
};
