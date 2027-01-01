import React, { useEffect, useState } from 'react';
import {
  FolderOpen,
  Gamepad2,
  Library,
  Search,
  Settings,
} from 'lucide-react';
import type { MainTab } from './AppHeader';

interface PS5TopBarProps {
  activeTab: MainTab;
  gamepadCount: number;
  hasActiveGame: boolean;
  myGamesActive?: boolean;
  onSelectTab: (tab: MainTab) => void;
  onOpenMyGames?: () => void;
  onOpenRomPicker: () => void;
  onResumeGame?: () => void;
  transparent?: boolean;
}

function formatClock(now: Date): string {
  const h = String(now.getHours()).padStart(2, '0');
  const m = String(now.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export const PS5TopBar: React.FC<PS5TopBarProps> = ({
  activeTab,
  gamepadCount,
  hasActiveGame,
  myGamesActive = false,
  onSelectTab,
  onOpenMyGames,
  onOpenRomPicker,
  onResumeGame,
  transparent = false,
}) => {
  const [clock, setClock] = useState<string>(() => formatClock(new Date()));

  useEffect(() => {
    const tick = () => setClock(formatClock(new Date()));
    tick();
    const id = window.setInterval(tick, 15000);
    return () => clearInterval(id);
  }, []);

  const isHome = activeTab === 'home';
  const isStore = activeTab === 'database';

  return (
    <header
      className={`relative shrink-0 z-30 h-16 px-4 sm:px-8 lg:px-12 transition-colors duration-200 ${
        transparent
          ? 'bg-gradient-to-b from-[#06080F]/65 via-[#06080F]/20 to-transparent'
          : 'bg-[#06080F]/65 backdrop-blur-2xl border-b border-white/[0.06]'
      }`}
    >
      <div className="w-full h-full flex items-center justify-between gap-4">
      {/* Left: Authentic PS5 Dual Spaces ("Игры" | "Каталог") */}
      <nav className="flex items-center gap-6 sm:gap-9 min-w-0" aria-label="Главные разделы">
        <button
          type="button"
          onClick={() => onSelectTab('home')}
          className={`text-lg sm:text-[22px] tracking-tight whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white rounded-sm ${
            isHome
              ? 'font-bold text-white'
              : 'font-medium text-white/48 hover:text-white/85'
          }`}
        >
          Игры
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('database')}
          className={`text-lg sm:text-[22px] tracking-tight whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white rounded-sm ${
            isStore
              ? 'font-bold text-white'
              : 'font-medium text-white/48 hover:text-white/85'
          }`}
        >
          Каталог
        </button>

        {hasActiveGame && onResumeGame && activeTab !== 'play' && (
          <button
            type="button"
            onClick={onResumeGame}
            className="hidden sm:inline-flex items-center gap-2 text-xs font-semibold text-white/75 hover:text-white bg-white/[0.08] hover:bg-white/[0.15] px-3.5 py-1.5 rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            В игру
          </button>
        )}
      </nav>

      {/* Right: Authentic PS5 Minimal Icon Cluster + Clock */}
      <div className="flex items-center gap-1 sm:gap-2 shrink-0">
        <button
          type="button"
          onClick={() => onSelectTab('database')}
          title="Поиск в каталоге"
          aria-label="Поиск в каталоге"
          className="w-10 h-10 rounded-full inline-flex items-center justify-center text-white/75 hover:text-white hover:bg-white/[0.12] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
        >
          <Search className="w-[19px] h-[19px]" />
        </button>

        <button
          type="button"
          onClick={onOpenRomPicker}
          title="Открыть файл ROM"
          aria-label="Открыть файл ROM"
          className="w-10 h-10 rounded-full inline-flex items-center justify-center text-white/75 hover:text-white hover:bg-white/[0.12] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
        >
          <FolderOpen className="w-[19px] h-[19px]" />
        </button>

        <button
          type="button"
          onClick={() => (onOpenMyGames ? onOpenMyGames() : onSelectTab('database'))}
          title="Мои игры: кэш, папки ПК, USB-диск"
          aria-label="Мои игры"
          className={`w-10 h-10 rounded-full inline-flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-white ${
            myGamesActive
              ? 'bg-white text-[#070A12]'
              : 'text-white/75 hover:text-white hover:bg-white/[0.12]'
          }`}
        >
          <Library className="w-[19px] h-[19px]" />
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('gamepads')}
          title={gamepadCount > 0 ? `Геймпады (${gamepadCount})` : 'Управление и геймпады'}
          aria-label="Управление и геймпады"
          className={`relative w-10 h-10 rounded-full inline-flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-white ${
            activeTab === 'gamepads'
              ? 'bg-white text-[#070A12]'
              : 'text-white/75 hover:text-white hover:bg-white/[0.12]'
          }`}
        >
          <Gamepad2 className="w-[19px] h-[19px]" />
          {gamepadCount > 0 && activeTab !== 'gamepads' && (
            <span
              aria-hidden="true"
              className="absolute top-2 right-2 w-1.5 h-1.5 rounded-full bg-[#34D399]"
            />
          )}
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('settings')}
          title="Настройки"
          aria-label="Настройки"
          className={`w-10 h-10 rounded-full inline-flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-white ${
            activeTab === 'settings'
              ? 'bg-white text-[#070A12]'
              : 'text-white/75 hover:text-white hover:bg-white/[0.12]'
          }`}
        >
          <Settings className="w-[19px] h-[19px]" />
        </button>

        <span
          aria-label="Текущее время"
          className="hidden sm:inline-block pl-3 text-[15px] font-medium text-white/90 tabular-nums select-none whitespace-nowrap"
        >
          {clock}
        </span>
      </div>
      </div>
    </header>
  );
};
