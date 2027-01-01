import React from 'react';
import { FolderOpen } from 'lucide-react';

export type MainTab = 'home' | 'play' | 'database' | 'library' | 'gamepads' | 'settings';

export interface NavItemDef {
  id: MainTab;
  label: string;
  mobileLabel?: string;
  icon: React.ReactNode;
}

interface AppHeaderProps {
  activeTab: MainTab;
  navItems: NavItemDef[];
  onSelectTab: (tab: MainTab) => void;
  onOpenRomPicker: () => void;
}

export const AppHeader: React.FC<AppHeaderProps> = ({
  activeTab,
  navItems,
  onSelectTab,
  onOpenRomPicker,
}) => {
  return (
    <header className="shrink-0 z-30 h-16 px-5 sm:px-8 bg-[#06080F]/70 backdrop-blur-xl flex items-center justify-between gap-8">
      <button
        type="button"
        onClick={() => onSelectTab('home')}
        className="font-brand text-sm sm:text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer hover:opacity-85 transition-opacity"
      >
        РетроБокс
      </button>

      <nav className="hidden md:flex items-center gap-7" aria-label="Основная навигация">
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                active ? 'text-white' : 'text-white/55 hover:text-white/90'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      <button
        type="button"
        onClick={onOpenRomPicker}
        className="ps5-btn-glass h-9 px-4 text-xs"
      >
        <FolderOpen className="w-3.5 h-3.5 shrink-0" />
        <span>Открыть ROM</span>
      </button>
    </header>
  );
};
