import React, { useEffect, useState } from 'react';
import { Usb, Bluetooth, Gamepad2, Keyboard, RotateCcw, Vibrate } from 'lucide-react';
import {
  formatBindingTargetRu,
  formatKeyCodeRu,
  formatPlatformActionShort,
  getPlatformActions,
  type BindingTarget,
  type DetectedGamepadInfo,
  type GamepadPresetChoice,
  type InputManager,
  type KeyboardBindingMap,
  type NesActionId,
} from '../emulator/gamepadEngine';
import { PLATFORMS, type ConsolePlatformId } from '../emulator/platforms';
import { PageHeader, PAGE_STACK_CLASS, SECTION_TITLE_CLASS } from './PageLayout';

interface GamepadPanelProps {
  activePlatform?: ConsolePlatformId;
  gamepads: DetectedGamepadInfo[];
  p1Pressed: Set<NesActionId>;
  p2Pressed: Set<NesActionId>;
  inputManager: InputManager;
  keyboardBindings: KeyboardBindingMap;
  onKeyboardChanged: () => void;
  onNotify: (msg: string) => void;
}

const PRESETS: Array<{ id: GamepadPresetChoice; label: string; desc: string }> = [
  { id: 'playstation', label: 'PlayStation', desc: '✕/○/□/△, L1/R1, Share/Options' },
  { id: 'xbox', label: 'Xbox', desc: 'A/B/X/Y, LB/RB, View/Menu' },
  { id: 'nintendo', label: 'Nintendo', desc: 'Switch Pro / SNES / NES' },
  { id: 'sega', label: 'Sega 6 кн.', desc: 'A/B/C/X/Y/Z + Mode/Start' },
  { id: 'dendy', label: 'Денди', desc: 'B / A + Турбо B / Турбо A' },
];

const PLATFORM_TABS: Array<{ id: ConsolePlatformId; label: string }> = [
  { id: 'nes', label: 'Dendy' },
  { id: 'md', label: 'Sega MD' },
  { id: 'snes', label: 'SNES' },
  { id: 'gba', label: 'GBA' },
  { id: 'gb', label: 'GB / GBC' },
  { id: 'sms', label: 'SMS' },
];

interface BlueprintKeyProps {
  label: string;
  sub?: string;
  active: boolean;
  onClick?: () => void;
  size?: 'sm' | 'md' | 'pill';
}

const BlueprintKey: React.FC<BlueprintKeyProps> = ({
  label,
  sub,
  active,
  onClick,
  size = 'md',
}) => {
  const shape =
    size === 'pill'
      ? 'h-6 min-w-[44px] px-2.5 rounded-full text-[9px] tracking-[0.12em]'
      : size === 'sm'
        ? 'w-9 h-9 rounded-full text-[11px]'
        : 'w-10 h-10 sm:w-11 sm:h-11 rounded-full text-xs';
  return (
    <button
      type="button"
      onClick={onClick}
      className={`border font-bold flex flex-col items-center justify-center transition-transform duration-75 cursor-pointer select-none ${shape} ${
        active
          ? 'bg-white border-white text-[#070B16] scale-95 shadow-[0_0_20px_rgba(59,130,246,0.7),0_0_8px_rgba(255,255,255,0.6)]'
          : 'bg-white/[0.08] border-white/[0.16] text-white/85 hover:bg-white/[0.14]'
      }`}
    >
      <span className="leading-none">{label}</span>
      {sub && <span className="text-[8px] font-mono opacity-60 leading-none mt-0.5">{sub}</span>}
    </button>
  );
};

export const GamepadPanel: React.FC<GamepadPanelProps> = ({
  activePlatform = 'nes',
  gamepads,
  p1Pressed,
  p2Pressed,
  inputManager,
  keyboardBindings,
  onKeyboardChanged,
  onNotify,
}) => {
  const [selectedPadId, setSelectedPadId] = useState<string | null>(null);
  const [viewPlatform, setViewPlatform] = useState<ConsolePlatformId>(activePlatform);
  const [listeningAction, setListeningAction] = useState<NesActionId | null>(null);
  const [listeningKey, setListeningKey] = useState<{ player: 1 | 2; action: NesActionId } | null>(null);
  const [kbPlayerTab, setKbPlayerTab] = useState<1 | 2>(1);
  const [padProbe, setPadProbe] = useState<{ api: boolean; secure: boolean; count: number }>(() => ({
    api: typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function',
    secure: typeof window !== 'undefined' ? window.isSecureContext : true,
    count: 0,
  }));

  useEffect(() => {
    const probe = () => {
      const api = typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function';
      let count = 0;
      if (api) {
        try {
          const raw = navigator.getGamepads();
          for (let i = 0; i < raw.length; i++) {
            if (raw[i]) count++;
          }
        } catch {
          count = 0;
        }
      }
      const secure = typeof window !== 'undefined' ? window.isSecureContext : true;
      setPadProbe((prev) => (prev.api === api && prev.secure === secure && prev.count === count ? prev : { api, secure, count }));
    };
    probe();
    const id = window.setInterval(probe, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setViewPlatform(activePlatform);
  }, [activePlatform]);

  useEffect(() => {
    const root = document.documentElement;
    if (listeningAction) root.classList.add('gp-remapping');
    else root.classList.remove('gp-remapping');
    return () => root.classList.remove('gp-remapping');
  }, [listeningAction]);

  const activePad =
    gamepads.find((g) => g.id === selectedPadId) || gamepads[0] || null;

  const activeRawPad = activePad
    ? (() => {
        const rawPads = navigator.getGamepads ? navigator.getGamepads() : [];
        for (const gp of rawPads) {
          if (gp && gp.id === activePad.id) return gp;
        }
        return null;
      })()
    : null;

  const activePadProfile = activeRawPad
    ? inputManager.getProfileForGamepad(activeRawPad, viewPlatform)
    : null;

  const platformActions = getPlatformActions(viewPlatform);
  const livePressed = kbPlayerTab === 2 ? p2Pressed : p1Pressed;

  const handleStartRemap = (action: NesActionId) => {
    if (!activePad || !activePadProfile) return;
    setListeningAction(action);
    inputManager.startListeningForBind((target: BindingTarget, padId: string) => {
      inputManager.setCustomBinding(padId, action, target, viewPlatform);
      setListeningAction(null);
      onNotify(`Кнопка назначена: ${formatBindingTargetRu(target, activePadProfile.basePreset)}`);
    });
  };

  const handleCancelRemap = () => {
    inputManager.cancelListeningForBind();
    setListeningAction(null);
  };

  const handleStartKeyRemap = (player: 1 | 2, action: NesActionId) => {
    setListeningKey({ player, action });
    const handler = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      window.removeEventListener('keydown', handler, true);
      if (e.code === 'Escape') {
        setListeningKey(null);
        return;
      }
      inputManager.setKeyboardBinding(player, action, e.code);
      setListeningKey(null);
      onKeyboardChanged();
      onNotify(`Клавиша обновлена: ${formatKeyCodeRu(e.code)}`);
    };
    window.addEventListener('keydown', handler, true);
  };

  const renderPlatformSwitcher = () => (
    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 max-w-full">
      {PLATFORM_TABS.map((pt) => {
        const selected = viewPlatform === pt.id;
        const isRunning = activePlatform === pt.id;
        return (
          <button
            key={pt.id}
            type="button"
            onClick={() => {
              handleCancelRemap();
              setViewPlatform(pt.id);
            }}
            className={`h-9 px-4 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
              selected
                ? 'bg-white border-white text-[#070B16] font-bold shadow-[0_4px_16px_rgba(255,255,255,0.18)]'
                : 'bg-white/[0.06] backdrop-blur-xl border-white/[0.1] text-white/70 hover:text-white hover:bg-white/[0.12]'
            }`}
          >
            {pt.label}
            {isRunning ? ' · текущая' : ''}
          </button>
        );
      })}
    </div>
  );

  // Interactive PS5 DualSense frosted blueprint reflecting the chosen console's real buttons
  const renderControllerStudio = () => {
    const showShoulders = viewPlatform === 'snes' || viewPlatform === 'gba';
    const hasSelect = viewPlatform !== 'sms';
    const isPressed = (act: NesActionId) => livePressed.has(act);
    const remapTarget = (act: NesActionId) =>
      activePad && activePadProfile ? () => handleStartRemap(act) : () => handleStartKeyRemap(kbPlayerTab, act);

    return (
      <div className="rounded-3xl ps5-glass p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <h2 className={SECTION_TITLE_CLASS}>
              Схема контроллера · {PLATFORMS[viewPlatform].shortLabel}
            </h2>
            <p className="text-xs text-white/60">
              Нажмите любую кнопку на геймпаде или клавиатуре для проверки отклика — или кликните по кнопке на схеме.
            </p>
          </div>
          {activePad && activePad.supportsRumble && (
            <button
              type="button"
              onClick={() => inputManager.triggerRumble(activePad.index)}
              className="ps5-btn-glass h-9 px-4 text-xs shrink-0"
            >
              <Vibrate className="w-3.5 h-3.5" />
              <span>Тест вибрации</span>
            </button>
          )}
        </div>

        {/* Sculpted DualSense Frosted Deck */}
        <div className="rounded-3xl bg-gradient-to-b from-[#0E1528]/90 to-[#070B16]/90 border border-white/[0.1] px-4 sm:px-8 py-6 sm:py-8 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
          {showShoulders && (
            <div className="max-w-[560px] mx-auto flex items-center justify-between mb-5">
              <BlueprintKey
                label="L"
                active={isPressed('L')}
                onClick={remapTarget('L')}
                size="pill"
              />
              <span className="h-[2px] flex-1 mx-6 rounded-full bg-gradient-to-r from-transparent via-[#3B82F6]/45 to-transparent" />
              <BlueprintKey
                label="R"
                active={isPressed('R')}
                onClick={remapTarget('R')}
                size="pill"
              />
            </div>
          )}

          <div className="max-w-[560px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-6">
            {/* D-Pad Cross */}
            <div className="relative w-[118px] h-[118px] rounded-full bg-white/[0.04] border border-white/[0.1] flex items-center justify-center shrink-0">
              <div className="relative w-[86px] h-[86px]">
                <button
                  type="button"
                  onClick={remapTarget('UP')}
                  className={`absolute top-0 left-1/3 w-1/3 h-1/3 rounded-t-lg border text-[10px] flex items-center justify-center cursor-pointer transition-colors ${
                    isPressed('UP')
                      ? 'bg-white border-white text-[#070B16] shadow-[0_0_16px_rgba(59,130,246,0.7)]'
                      : 'bg-white/[0.08] border-white/[0.14] text-white/75'
                  }`}
                >
                  ▲
                </button>
                <button
                  type="button"
                  onClick={remapTarget('DOWN')}
                  className={`absolute bottom-0 left-1/3 w-1/3 h-1/3 rounded-b-lg border text-[10px] flex items-center justify-center cursor-pointer transition-colors ${
                    isPressed('DOWN')
                      ? 'bg-white border-white text-[#070B16] shadow-[0_0_16px_rgba(59,130,246,0.7)]'
                      : 'bg-white/[0.08] border-white/[0.14] text-white/75'
                  }`}
                >
                  ▼
                </button>
                <button
                  type="button"
                  onClick={remapTarget('LEFT')}
                  className={`absolute top-1/3 left-0 w-1/3 h-1/3 rounded-l-lg border text-[10px] flex items-center justify-center cursor-pointer transition-colors ${
                    isPressed('LEFT')
                      ? 'bg-white border-white text-[#070B16] shadow-[0_0_16px_rgba(59,130,246,0.7)]'
                      : 'bg-white/[0.08] border-white/[0.14] text-white/75'
                  }`}
                >
                  ◀
                </button>
                <button
                  type="button"
                  onClick={remapTarget('RIGHT')}
                  className={`absolute top-1/3 right-0 w-1/3 h-1/3 rounded-r-lg border text-[10px] flex items-center justify-center cursor-pointer transition-colors ${
                    isPressed('RIGHT')
                      ? 'bg-white border-white text-[#070B16] shadow-[0_0_16px_rgba(59,130,246,0.7)]'
                      : 'bg-white/[0.08] border-white/[0.14] text-white/75'
                  }`}
                >
                  ▶
                </button>
                <div className="absolute top-1/3 left-1/3 w-1/3 h-1/3 bg-white/[0.04]" />
              </div>
            </div>

            {/* Center Touchpad Accent + System Buttons */}
            <div className="flex flex-col items-center gap-3 shrink-0">
              <div className="w-28 h-12 rounded-2xl bg-white/[0.03] border border-white/[0.1] shadow-[inset_0_0_16px_rgba(59,130,246,0.12)] flex items-center justify-center">
                <span className="font-mono text-[10px] tracking-[0.2em] uppercase text-white/40">
                  {PLATFORMS[viewPlatform].badge}
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                {hasSelect && (
                  <BlueprintKey
                    label={viewPlatform === 'md' ? 'MODE' : 'SELECT'}
                    active={isPressed('SELECT')}
                    onClick={remapTarget('SELECT')}
                    size="pill"
                  />
                )}
                <BlueprintKey
                  label={viewPlatform === 'sms' ? 'PAUSE' : 'START'}
                  active={isPressed('START')}
                  onClick={remapTarget('START')}
                  size="pill"
                />
              </div>
            </div>

            {/* Platform-Specific Action Cluster */}
            <div className="shrink-0 flex items-center justify-center min-w-[136px]">
              {viewPlatform === 'md' ? (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2 -translate-x-1.5">
                    <BlueprintKey label="X" active={isPressed('L')} onClick={remapTarget('L')} size="sm" />
                    <BlueprintKey label="Y" active={isPressed('TURBO_B')} onClick={remapTarget('TURBO_B')} size="sm" />
                    <BlueprintKey label="Z" active={isPressed('R')} onClick={remapTarget('R')} size="sm" />
                  </div>
                  <div className="flex items-center gap-2">
                    <BlueprintKey label="A" active={isPressed('TURBO_A')} onClick={remapTarget('TURBO_A')} size="sm" />
                    <BlueprintKey label="B" active={isPressed('B')} onClick={remapTarget('B')} size="sm" />
                    <BlueprintKey label="C" active={isPressed('A')} onClick={remapTarget('A')} size="sm" />
                  </div>
                </div>
              ) : viewPlatform === 'snes' ? (
                <div className="relative w-[124px] h-[124px] rounded-full bg-white/[0.04] border border-white/[0.1]">
                  <div className="absolute top-1 left-1/2 -translate-x-1/2">
                    <BlueprintKey label="X" active={isPressed('TURBO_B')} onClick={remapTarget('TURBO_B')} size="sm" />
                  </div>
                  <div className="absolute top-1/2 left-1 -translate-y-1/2">
                    <BlueprintKey label="Y" active={isPressed('TURBO_A')} onClick={remapTarget('TURBO_A')} size="sm" />
                  </div>
                  <div className="absolute top-1/2 right-1 -translate-y-1/2">
                    <BlueprintKey label="A" active={isPressed('A')} onClick={remapTarget('A')} size="sm" />
                  </div>
                  <div className="absolute bottom-1 left-1/2 -translate-x-1/2">
                    <BlueprintKey label="B" active={isPressed('B')} onClick={remapTarget('B')} size="sm" />
                  </div>
                </div>
              ) : viewPlatform === 'nes' ? (
                <div className="flex flex-col items-center gap-2">
                  <div className="flex items-center gap-2.5">
                    <BlueprintKey label="TB" sub="турбо" active={isPressed('TURBO_B')} onClick={remapTarget('TURBO_B')} size="sm" />
                    <BlueprintKey label="TA" sub="турбо" active={isPressed('TURBO_A')} onClick={remapTarget('TURBO_A')} size="sm" />
                  </div>
                  <div className="flex items-center gap-2.5">
                    <BlueprintKey label="B" active={isPressed('B')} onClick={remapTarget('B')} />
                    <BlueprintKey label="A" active={isPressed('A')} onClick={remapTarget('A')} />
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-3 -rotate-[12deg]">
                  <div className="rotate-[12deg]">
                    <BlueprintKey
                      label={viewPlatform === 'sms' ? '1' : 'B'}
                      active={isPressed('B')}
                      onClick={remapTarget('B')}
                    />
                  </div>
                  <div className="rotate-[12deg]">
                    <BlueprintKey
                      label={viewPlatform === 'sms' ? '2' : 'A'}
                      active={isPressed('A')}
                      onClick={remapTarget('A')}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Subtle live readout bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-white/60 px-1">
          <span>
            Активный игрок:{' '}
            <span className="text-white font-semibold">Игрок {kbPlayerTab}</span>
          </span>
          <span className="font-mono tabular-nums">
            {livePressed.size > 0
              ? `Нажато: ${Array.from(livePressed)
                  .map((a) => formatPlatformActionShort(a, viewPlatform))
                  .join(' · ')}`
              : 'Нажмите любую кнопку для проверки'}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className={PAGE_STACK_CLASS}>
      {/* Header */}
      <section className="space-y-6">
        <PageHeader
          title="Управление"
          subtitle="Геймпады определяются сами — выберите консоль, чтобы проверить или поменять кнопки."
          actions={
            <div className="text-xs sm:text-sm text-white/65 shrink-0">
              <span>{PLATFORMS[activePlatform].shortLabel}</span>
              <span className="mx-2 text-white/30" aria-hidden="true">·</span>
              <span className="text-white font-semibold">
                {gamepads.length > 0 ? `Геймпадов: ${gamepads.length}` : 'Клавиатура'}
              </span>
            </div>
          }
        />

        {renderPlatformSwitcher()}
        {renderControllerStudio()}

        {/* Connected Gamepads */}
        {gamepads.length === 0 ? (
          <div className="rounded-3xl ps5-glass py-10 px-6 text-center space-y-3">
            <div className="w-14 h-14 rounded-full bg-white/[0.08] border border-white/[0.12] flex items-center justify-center mx-auto">
              <Gamepad2 className="w-7 h-7 text-white/85" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <p className="text-base font-bold text-white">
                Геймпад пока не подключён
              </p>
              <p className="text-xs sm:text-sm text-white/60 leading-relaxed">
                Подключите джойстик по USB или Bluetooth и нажмите любую кнопку на нём — он сразу появится здесь.
              </p>
              <p className="text-[11px] text-white/45 leading-relaxed">
                {padProbe.api
                  ? padProbe.count > 0
                    ? `Браузер уже видит геймпадов: ${padProbe.count} — нажмите на нём любую кнопку`
                    : 'Браузер пока не видит ни одного геймпада'
                  : 'Этот браузер не поддерживает Gamepad API'}
              </p>
              {!padProbe.secure && (
                <p className="text-[11px] text-amber-200/70 leading-relaxed">
                  Страница открыта по HTTP: часть браузеров (например, Firefox) не отдаёт геймпады без HTTPS — откройте сайт по HTTPS (например, через KeenDNS) или с localhost
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3">
              {gamepads.map((pad) => {
                const isSelected = activePad?.id === pad.id;
                return (
                  <div
                    key={`${pad.index}-${pad.id}`}
                    onClick={() => setSelectedPadId(pad.id)}
                    className={`rounded-3xl p-4 sm:p-5 transition-colors cursor-pointer ${
                      isSelected
                        ? 'ps5-glass-strong ring-2 ring-white/80'
                        : 'ps5-glass hover:border-white/25'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="text-sm sm:text-base font-bold text-white truncate">
                          {pad.displayName}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-white/60">
                          <span className="inline-flex items-center gap-1">
                            {pad.transport === 'bluetooth' ? (
                              <Bluetooth className="w-3.5 h-3.5 text-white/85" />
                            ) : (
                              <Usb className="w-3.5 h-3.5 text-white/60" />
                            )}
                            {pad.transportLabel}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{pad.familyLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {pad.buttonCount} кн. / {pad.axisCount} ос.
                          </span>
                        </div>
                      </div>

                      <div
                        className="flex flex-wrap items-center gap-2 max-w-full"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="gb-seg-md max-w-full">
                          {([1, 2, 0] as const).map((port) => (
                            <button
                              key={port}
                              type="button"
                              onClick={() => inputManager.setPlayerAssignment(pad.id, port)}
                              className={`gb-seg-md-btn ${
                                pad.assignedPlayer === port
                                  ? 'bg-white text-[#070B16] font-bold'
                                  : 'text-white/60 hover:text-white'
                              }`}
                            >
                              {port === 0 ? 'Выкл.' : `Игрок ${port}`}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 pt-3 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                      <div className="text-white/60">
                        Сигнал:{' '}
                        {pad.activeRawButtons.length === 0 && pad.activeRawAxes.length === 0 ? (
                          <span className="text-white/40">ожидание</span>
                        ) : (
                          <span className="text-white font-semibold">
                            {[
                              ...pad.activeRawButtons.map((b) => `B${b}`),
                              ...pad.activeRawAxes,
                            ].join(' ')}
                          </span>
                        )}
                      </div>
                      <div className="text-white/60">
                        {PLATFORMS[activePlatform].badge}:{' '}
                        {pad.activeNesActions.length === 0 ? (
                          <span className="text-white/40">—</span>
                        ) : (
                          <span className="text-white font-semibold">
                            {pad.activeNesActions
                              .map((act) => formatPlatformActionShort(act, activePlatform))
                              .join(', ')}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {activePad && activeRawPad && activePadProfile && (
              <div className="rounded-3xl ps5-glass p-5 sm:p-6 space-y-5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-bold text-white truncate">
                      Тип геймпада: {activePad.displayName}
                      {activePadProfile.preset === 'custom' && (
                        <span className="ml-2 text-xs font-normal text-white/60">
                          · Своя раскладка
                        </span>
                      )}
                    </h3>
                    <p className="text-xs text-white/60 mt-0.5">
                      Кнопки автоматически подстраиваются под выбранную приставку.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 max-w-full">
                    <div className="gb-seg-md max-w-full">
                      {PRESETS.map((pr) => (
                        <button
                          key={pr.id}
                          type="button"
                          title={pr.desc}
                          onClick={() => {
                            inputManager.applyPresetToGamepad(
                              activePad.id,
                              pr.id,
                              activePad.mappingType === 'standard'
                            );
                            onNotify(`Применён профиль «${pr.label}»`);
                          }}
                          className={`gb-seg-md-btn ${
                            activePadProfile.basePreset === pr.id
                              ? 'bg-white text-[#070B16] font-bold'
                              : 'text-white/60 hover:text-white'
                          }`}
                        >
                          {pr.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const rest = inputManager.resetGamepadProfile(activeRawPad);
                        const label = PRESETS.find((p) => p.id === rest)?.label || rest;
                        onNotify(`Профиль сброшен на «${label}»`);
                      }}
                      title="Сбросить профиль по автоопределению"
                      className="gb-icon-md bg-white/[0.06] hover:bg-white/[0.12] border-white/[0.1] text-white/65 hover:text-white"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {listeningAction && (
                  <div className="flex items-center justify-between gap-3 rounded-2xl bg-white/[0.12] border border-white/40 px-4 py-3 text-xs text-white">
                    <span>
                      Нажмите любую кнопку, триггер или стик для «
                      {platformActions.find((a) => a.id === listeningAction)?.label}» (
                      {PLATFORMS[viewPlatform].shortLabel})…
                    </span>
                    <button
                      type="button"
                      onClick={handleCancelRemap}
                      className="ps5-btn-primary h-8 px-4 text-xs shrink-0"
                    >
                      Отмена
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {platformActions.map((act) => {
                    const targets = activePadProfile.bindings[act.id] || [];
                    const isListening = listeningAction === act.id;
                    const isPressed =
                      viewPlatform === activePlatform &&
                      (activePad.assignedPlayer === 1
                        ? p1Pressed.has(act.id)
                        : activePad.assignedPlayer === 2
                          ? p2Pressed.has(act.id)
                          : false);

                    return (
                      <button
                        key={act.id}
                        type="button"
                        onClick={() =>
                          isListening ? handleCancelRemap() : handleStartRemap(act.id)
                        }
                        className={`min-w-0 min-h-11 flex items-center justify-between gap-2 rounded-2xl border px-4 py-2.5 text-left transition-colors cursor-pointer ${
                          isListening
                            ? 'bg-white/[0.16] border-white text-white'
                            : isPressed
                              ? 'bg-white border-white text-[#070B16] shadow-[0_0_20px_rgba(59,130,246,0.5)]'
                              : 'bg-white/[0.04] border-white/[0.1] hover:border-white/30 text-white'
                        }`}
                      >
                        <span className="text-xs font-semibold truncate">{act.label}</span>
                        <span
                          className={`text-xs font-mono truncate max-w-[140px] shrink-0 ${
                            isPressed ? 'text-[#070B16]/80 font-bold' : 'text-white/55'
                          }`}
                        >
                          {isListening
                            ? 'Ожидание…'
                            : targets.length > 0
                              ? targets
                                  .map((t) => formatBindingTargetRu(t, activePadProfile.basePreset))
                                  .slice(0, 2)
                                  .join(' / ')
                              : 'Не задано'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Keyboard Controls */}
      <section className="rounded-3xl ps5-glass p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-white/[0.08] flex items-center justify-center shrink-0">
              <Keyboard className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h3 className={SECTION_TITLE_CLASS}>
                Клавиатура · {PLATFORMS[viewPlatform].shortLabel}
              </h3>
              <p className="text-xs text-white/60">
                Нажмите на нужную строку и задайте клавишу.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 max-w-full">
            <div className="gb-seg-md max-w-full">
              <button
                type="button"
                onClick={() => setKbPlayerTab(1)}
                className={`gb-seg-md-btn ${
                  kbPlayerTab === 1
                    ? 'bg-white text-[#070B16] font-bold'
                    : 'text-white/60 hover:text-white'
                }`}
              >
                Игрок 1
              </button>
              <button
                type="button"
                onClick={() => setKbPlayerTab(2)}
                className={`gb-seg-md-btn ${
                  kbPlayerTab === 2
                    ? 'bg-white text-[#070B16] font-bold'
                    : 'text-white/60 hover:text-white'
                }`}
              >
                Игрок 2
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                inputManager.resetKeyboardBindings();
                onKeyboardChanged();
                onNotify('Клавиатура сброшена по умолчанию');
              }}
              title="Сбросить клавиши"
              className="gb-icon-md bg-white/[0.06] hover:bg-white/[0.12] border-white/[0.1] text-white/65 hover:text-white"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {platformActions.map((act) => {
            const map = kbPlayerTab === 1 ? keyboardBindings.p1 : keyboardBindings.p2;
            const code = map[act.id];
            const isListening =
              listeningKey?.player === kbPlayerTab && listeningKey?.action === act.id;
            const isPressed =
              kbPlayerTab === 1 ? p1Pressed.has(act.id) : p2Pressed.has(act.id);

            return (
              <button
                key={act.id}
                type="button"
                onClick={() => handleStartKeyRemap(kbPlayerTab, act.id)}
                className={`min-w-0 min-h-11 flex items-center justify-between gap-2 rounded-2xl border px-4 py-2.5 text-left transition-colors cursor-pointer ${
                  isListening
                    ? 'bg-white/[0.16] border-white text-white'
                    : isPressed
                      ? 'bg-white border-white text-[#070B16] shadow-[0_0_20px_rgba(59,130,246,0.5)]'
                      : 'bg-white/[0.04] border-white/[0.1] hover:border-white/30 text-white'
                }`}
              >
                <span className="text-xs font-semibold truncate">{act.label}</span>
                <span
                  className={`text-xs font-mono truncate max-w-[140px] shrink-0 ${
                    isPressed ? 'text-[#070B16]/80 font-bold' : 'text-white/55'
                  }`}
                >
                  {isListening ? 'Нажмите…' : formatKeyCodeRu(code)}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
