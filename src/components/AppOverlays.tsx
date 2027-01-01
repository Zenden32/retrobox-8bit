import React from 'react';
import { FolderOpen } from 'lucide-react';
import type { MainTab, NavItemDef } from './AppHeader';

export const MobileBottomNav: React.FC<{
  navItems: NavItemDef[];
  activeTab: MainTab;
  onSelectTab: (tab: MainTab) => void;
}> = ({ navItems, activeTab, onSelectTab }) => (
  <nav
    aria-label="Мобильная навигация"
    className="md:hidden shrink-0 z-30 w-full max-w-full overflow-hidden bg-[#06080F]/85 backdrop-blur-2xl border-t border-white/[0.08] pb-[env(safe-area-inset-bottom)]"
  >
    <div className="w-full min-w-0 grid grid-cols-4 min-h-[56px]">
      {navItems.map((item) => {
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectTab(item.id)}
            className={`min-w-0 w-full px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
              active ? 'text-white' : 'text-white/45'
            }`}
          >
            {item.icon}
            <span className="truncate max-w-full leading-tight">
              {item.mobileLabel ?? item.label}
            </span>
          </button>
        );
      })}
    </div>
  </nav>
);

export const GamepadHint: React.FC<{ gpSelection: string }> = ({ gpSelection }) => (
  <div
    aria-hidden="true"
    className="fixed bottom-3 left-1/2 -translate-x-1/2 z-30 hidden md:flex items-center gap-3 px-4 py-2 rounded-full bg-[#06080F]/88 backdrop-blur-xl border border-white/[0.16] text-[11px] font-medium text-white/85 pointer-events-none shadow-2xl whitespace-nowrap"
  >
    {gpSelection && (
      <>
        <span className="inline-flex items-center gap-1.5 max-w-[280px]">
          <span className="px-1.5 py-0.5 rounded-md bg-white text-[#070A12] font-mono text-[10px] font-bold shrink-0">▸</span>
          <span className="truncate text-white font-semibold">{gpSelection}</span>
        </span>
        <span className="text-white/25">·</span>
      </>
    )}
    <span className="inline-flex items-center gap-1.5">
      <span className="px-1.5 py-0.5 rounded-md bg-white/[0.14] border border-white/20 font-mono text-[10px] text-white">✥</span>
      выбор
    </span>
    <span className="text-white/25">·</span>
    <span className="inline-flex items-center gap-1.5">
      <span className="px-1.5 py-0.5 rounded-md bg-white/[0.14] border border-white/20 font-mono text-[10px] text-white">A</span>
      открыть
    </span>
    <span className="text-white/25">·</span>
    <span className="inline-flex items-center gap-1.5">
      <span className="px-1.5 py-0.5 rounded-md bg-white/[0.14] border border-white/20 font-mono text-[10px] text-white">B</span>
      назад
    </span>
    <span className="text-white/25">·</span>
    <span className="inline-flex items-center gap-1.5">
      <span className="px-1.5 py-0.5 rounded-md bg-white/[0.14] border border-white/20 font-mono text-[10px] text-white">LB/RB</span>
      вкладки
    </span>
    <span className="text-white/25">·</span>
    <span className="inline-flex items-center gap-1.5">
      <span className="px-1.5 py-0.5 rounded-md bg-white/[0.14] border border-white/20 font-mono text-[10px] text-white">X</span>
      в избранное
    </span>
    <span className="text-white/25">·</span>
    <span className="inline-flex items-center gap-1.5">
      <span className="px-1.5 py-0.5 rounded-md bg-white/[0.14] border border-white/20 font-mono text-[10px] text-white">Y</span>
      подробнее
    </span>
  </div>
);

export const DragDropOverlay: React.FC = () => (
  <div className="fixed inset-0 z-50 bg-[#04060D]/80 backdrop-blur-xl flex items-center justify-center p-6 pointer-events-none">
    <div className="rounded-3xl ps5-glass-strong border-2 border-dashed border-white/60 px-10 py-12 text-center max-w-md space-y-3 shadow-2xl">
      <FolderOpen className="w-12 h-12 text-white mx-auto" />
      <p className="text-lg font-bold text-white">Отпустите файл для запуска</p>
      <p className="text-xs sm:text-sm text-white/65 leading-relaxed">
        Поддерживаются NES, Sega MD, SNES, Game Boy (.gb, .gbc, .gba), SMS и архивы .zip / .7z.
      </p>
    </div>
  </div>
);

export const ToastNotification: React.FC<{
  toast: { text: string; isError?: boolean } | null;
}> = ({ toast }) => {
  if (!toast) return null;
  return (
    <div
      role="status"
      className={`fixed z-50 left-1/2 -translate-x-1/2 bottom-16 md:bottom-8 px-6 py-3 rounded-full backdrop-blur-2xl border text-xs sm:text-sm font-semibold shadow-2xl max-w-[92vw] text-center ps5-slide-up ${
        toast.isError
          ? 'bg-[#3B0D18]/85 border-[#FB7185]/45 text-[#FECDD3]'
          : 'bg-[#0C1224]/88 border-white/[0.18] text-white'
      }`}
    >
      {toast.text}
    </div>
  );
};
