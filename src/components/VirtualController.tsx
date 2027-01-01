import React, { useCallback, useEffect, useRef } from 'react';
import type { NesActionId } from '../emulator/gamepadEngine';

export type VirtualPadSkin = 'dendy' | 'sega' | 'nintendo' | 'snes' | 'gba' | 'sms';
export type VirtualPadMode =
  | 'full'
  | 'left-wing'
  | 'right-wing'
  | 'overlay-left'
  | 'overlay-right';

interface VirtualControllerProps {
  skin: VirtualPadSkin;
  pressedActions: Set<NesActionId>;
  hapticEnabled: boolean;
  compact?: boolean;
  mode?: VirtualPadMode;
  darkSurface?: boolean;
  overlayOpacity?: number;
  onActionChange: (action: NesActionId, pressed: boolean) => void;
  onInteraction?: () => void;
}

const DPAD_DIRS: NesActionId[] = ['UP', 'DOWN', 'LEFT', 'RIGHT'];
const ACTION_BUTTONS: NesActionId[] = ['A', 'B', 'TURBO_A', 'TURBO_B', 'L', 'R'];

export const VirtualController: React.FC<VirtualControllerProps> = ({
  skin,
  pressedActions,
  hapticEnabled,
  compact = false,
  mode = 'full',
  overlayOpacity = 0.72,
  onActionChange,
  onInteraction,
}) => {
  const dpadRef = useRef<HTMLDivElement | null>(null);
  const actionPadRef = useRef<HTMLDivElement | null>(null);
  const activeDpadPointers = useRef<Map<number, Set<NesActionId>>>(new Map());
  const activeActionPointers = useRef<Map<number, NesActionId | null>>(new Map());
  const activeSingleBtnPointers = useRef<Map<number, NesActionId>>(new Map());
  const prevDpadDirs = useRef<Set<NesActionId>>(new Set());
  const prevActionBtns = useRef<Set<NesActionId>>(new Set());

  const vibratePulse = useCallback(() => {
    if (hapticEnabled && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(10);
      } catch {
        // Ignore on unsupported devices
      }
    }
  }, [hapticEnabled]);

  const syncDpadState = useCallback(() => {
    const union = new Set<NesActionId>();
    for (const dirs of activeDpadPointers.current.values()) {
      for (const d of dirs) union.add(d);
    }

    let newlyPressed = false;
    for (const dir of DPAD_DIRS) {
      const was = prevDpadDirs.current.has(dir);
      const now = union.has(dir);
      if (!was && now) {
        onActionChange(dir, true);
        newlyPressed = true;
      } else if (was && !now) {
        onActionChange(dir, false);
      }
    }
    if (newlyPressed) vibratePulse();
    prevDpadDirs.current = union;
  }, [onActionChange, vibratePulse]);

  const syncActionPadState = useCallback(() => {
    const union = new Set<NesActionId>();
    for (const act of activeActionPointers.current.values()) {
      if (act) union.add(act);
    }
    for (const act of activeSingleBtnPointers.current.values()) {
      union.add(act);
    }

    let newlyPressed = false;
    for (const act of ACTION_BUTTONS) {
      const was = prevActionBtns.current.has(act);
      const now = union.has(act);
      if (!was && now) {
        onActionChange(act, true);
        newlyPressed = true;
      } else if (was && !now) {
        onActionChange(act, false);
      }
    }
    if (newlyPressed) vibratePulse();
    prevActionBtns.current = union;
  }, [onActionChange, vibratePulse]);

  const computeDirsFromPointer = (clientX: number, clientY: number): Set<NesActionId> => {
    const el = dpadRef.current;
    const dirs = new Set<NesActionId>();
    if (!el) return dirs;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const deadzone = rect.width * 0.12;
    if (Math.hypot(dx, dy) < deadzone) return dirs;

    const angle = Math.atan2(dy, dx) * (180 / Math.PI);
    if (angle > -67.5 && angle < 67.5) dirs.add('RIGHT');
    if (angle > 22.5 && angle < 157.5) dirs.add('DOWN');
    if (angle > 112.5 || angle < -112.5) dirs.add('LEFT');
    if (angle > -157.5 && angle < -22.5) dirs.add('UP');
    return dirs;
  };

  // Multi-touch hit-testing across face buttons so sliding a thumb smoothly transitions between A/B/X/Y/C/Z
  const computeActionFromPointer = (clientX: number, clientY: number): NesActionId | null => {
    const container = actionPadRef.current;
    if (!container) return null;
    const buttons = container.querySelectorAll<HTMLElement>('[data-action]');
    let bestAction: NesActionId | null = null;
    let bestDist = Infinity;

    for (const btn of buttons) {
      const action = btn.dataset.action as NesActionId | undefined;
      if (!action) continue;
      const r = btn.getBoundingClientRect();
      const pad = 10;
      if (
        clientX >= r.left - pad &&
        clientX <= r.right + pad &&
        clientY >= r.top - pad &&
        clientY <= r.bottom + pad
      ) {
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const dist = Math.hypot(clientX - cx, clientY - cy);
        if (dist < bestDist) {
          bestDist = dist;
          bestAction = action;
        }
      }
    }
    return bestAction;
  };

  const handleDpadPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    onInteraction?.();
    e.currentTarget.setPointerCapture(e.pointerId);
    activeDpadPointers.current.set(e.pointerId, computeDirsFromPointer(e.clientX, e.clientY));
    syncDpadState();
  };

  const handleDpadPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activeDpadPointers.current.has(e.pointerId)) return;
    e.preventDefault();
    activeDpadPointers.current.set(e.pointerId, computeDirsFromPointer(e.clientX, e.clientY));
    syncDpadState();
  };

  const handleDpadPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activeDpadPointers.current.has(e.pointerId)) return;
    e.preventDefault();
    activeDpadPointers.current.delete(e.pointerId);
    syncDpadState();
  };

  const handleActionPadPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    onInteraction?.();
    e.currentTarget.setPointerCapture(e.pointerId);
    activeActionPointers.current.set(e.pointerId, computeActionFromPointer(e.clientX, e.clientY));
    syncActionPadState();
  };

  const handleActionPadPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activeActionPointers.current.has(e.pointerId)) return;
    e.preventDefault();
    const next = computeActionFromPointer(e.clientX, e.clientY);
    if (activeActionPointers.current.get(e.pointerId) !== next) {
      activeActionPointers.current.set(e.pointerId, next);
      syncActionPadState();
    }
  };

  const handleActionPadPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activeActionPointers.current.has(e.pointerId)) return;
    e.preventDefault();
    activeActionPointers.current.delete(e.pointerId);
    syncActionPadState();
  };

  const handleSingleBtnDown = (action: NesActionId) => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    onInteraction?.();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (action === 'SELECT' || action === 'START') {
      onActionChange(action, true);
      vibratePulse();
      activeSingleBtnPointers.current.set(e.pointerId, action);
      return;
    }
    activeSingleBtnPointers.current.set(e.pointerId, action);
    syncActionPadState();
  };

  const handleSingleBtnUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const action = activeSingleBtnPointers.current.get(e.pointerId);
    if (!action) return;
    e.preventDefault();
    activeSingleBtnPointers.current.delete(e.pointerId);
    if (action === 'SELECT' || action === 'START') {
      let stillHeld = false;
      for (const held of activeSingleBtnPointers.current.values()) {
        if (held === action) {
          stillHeld = true;
          break;
        }
      }
      if (!stillHeld) onActionChange(action, false);
      return;
    }
    syncActionPadState();
  };

  useEffect(() => {
    const singleMap = activeSingleBtnPointers.current;
    const actionMap = activeActionPointers.current;
    const dpadMap = activeDpadPointers.current;
    return () => {
      for (const act of singleMap.values()) onActionChange(act, false);
      singleMap.clear();
      actionMap.clear();
      dpadMap.clear();
      for (const act of prevActionBtns.current) onActionChange(act, false);
      prevActionBtns.current.clear();
      for (const d of prevDpadDirs.current) onActionChange(d, false);
      prevDpadDirs.current.clear();
    };
  }, [onActionChange]);

  const hasShoulders = skin === 'snes' || skin === 'gba';
  const hasSelect = skin !== 'sms';
  const selectLabel = skin === 'sega' ? 'MODE' : 'SELECT';
  const startLabel = skin === 'sms' ? 'PAUSE' : 'START';
  const isOverlay = mode === 'overlay-left' || mode === 'overlay-right';

  const dpadSize = isOverlay
    ? skin === 'snes'
      ? 'w-[114px] h-[114px] min-[680px]:w-[128px] min-[680px]:h-[128px]'
      : 'w-[120px] h-[120px] min-[680px]:w-[132px] min-[680px]:h-[132px]'
    : compact
      ? skin === 'snes'
        ? 'w-[84px] h-[84px] min-[380px]:w-[96px] min-[380px]:h-[96px] sm:w-[106px] sm:h-[106px]'
        : 'w-[88px] h-[88px] min-[380px]:w-[100px] min-[380px]:h-[100px] sm:w-[114px] sm:h-[114px]'
      : 'w-[100px] h-[100px] min-[380px]:w-[112px] min-[380px]:h-[112px] sm:w-[128px] sm:h-[128px]';

  const actionBtnSize = isOverlay
    ? 'w-12 h-12 min-[680px]:w-[54px] min-[680px]:h-[54px] text-sm'
    : compact
      ? 'w-9 h-9 min-[380px]:w-11 min-[380px]:h-11 sm:w-12 sm:h-12 text-xs sm:text-sm'
      : 'w-10 h-10 min-[380px]:w-12 min-[380px]:h-12 sm:w-[54px] sm:h-[54px] text-xs sm:text-sm';

  // PS5 DualSense Frosted Glass visual tokens
  const glassWellClass = isOverlay
    ? 'bg-[#090E1C]/50 backdrop-blur-xl border border-white/[0.16] shadow-[0_8px_28px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.12)]'
    : 'bg-[#0E1322]/75 backdrop-blur-xl border border-white/[0.12] shadow-[0_10px_30px_rgba(0,0,0,0.42),inset_0_1px_0_rgba(255,255,255,0.1)]';

  const renderGlyphFace = (
    action: NesActionId,
    caption: string,
    opts?: {
      variant?: 'primary' | 'secondary' | 'turbo';
      sizeClass?: string;
    }
  ) => {
    const active = pressedActions.has(action);
    const variant = opts?.variant ?? 'primary';
    const sizeCls = opts?.sizeClass ?? actionBtnSize;

    const idleStyle =
      variant === 'turbo'
        ? 'bg-white/[0.06] text-white/75 border-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
        : variant === 'secondary'
          ? 'bg-[#161F38]/80 text-white/90 border-white/[0.18] shadow-[0_4px_12px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.14)]'
          : 'bg-white/[0.14] text-white border-white/[0.28] shadow-[0_4px_14px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.22)]';

    const activeStyle =
      'bg-white text-[#070B16] border-white scale-[0.93] shadow-[0_0_22px_rgba(59,130,246,0.65),0_0_8px_rgba(255,255,255,0.5)]';

    return (
      <div
        data-action={action}
        role="button"
        aria-label={caption}
        className={`relative select-none touch-none rounded-full border font-sans font-bold tracking-tight flex items-center justify-center transition-transform duration-75 ${sizeCls} ${
          active ? activeStyle : idleStyle
        }`}
      >
        <span className="leading-none pointer-events-none">{caption}</span>
      </div>
    );
  };

  const renderShoulderButton = (action: 'L' | 'R', side: 'left' | 'right') => {
    const active = pressedActions.has(action);
    const shapeCls =
      side === 'left'
        ? 'rounded-tl-2xl rounded-tr-lg rounded-bl-lg rounded-br-xl'
        : 'rounded-tr-2xl rounded-tl-lg rounded-br-lg rounded-bl-xl';

    const colorCls = active
      ? 'bg-white text-[#070B16] border-white scale-[0.96] shadow-[0_0_18px_rgba(59,130,246,0.6)]'
      : isOverlay
        ? 'bg-[#090E1C]/55 backdrop-blur-xl text-white/95 border-white/[0.2] shadow-[0_4px_14px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.16)]'
        : 'bg-[#12192E]/85 backdrop-blur-xl text-white/90 border-white/[0.16] shadow-[0_4px_12px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.14)]';

    const sizeCls = isOverlay
      ? 'h-11 min-w-[84px] px-4'
      : 'h-8 sm:h-9 min-w-[74px] sm:min-w-[96px] px-3';

    return (
      <button
        type="button"
        onPointerDown={handleSingleBtnDown(action)}
        onPointerUp={handleSingleBtnUp}
        onPointerCancel={handleSingleBtnUp}
        aria-label={`Боковая кнопка ${action}`}
        className={`select-none touch-none border font-sans text-xs font-bold tracking-[0.14em] flex items-center justify-center transition-transform duration-75 cursor-pointer ${sizeCls} ${shapeCls} ${colorCls}`}
      >
        {action === 'L' ? 'L1' : 'R1'}
        <span className="ml-1 text-[9px] font-mono opacity-60">{action}</span>
      </button>
    );
  };

  const dpadArmIdleCls =
    'bg-white/[0.09] border-white/[0.16] text-white/75';
  const dpadArmActiveCls =
    'bg-white border-white text-[#070B16] shadow-[0_0_18px_rgba(59,130,246,0.65)]';

  const renderDpad = () => (
    <div
      ref={dpadRef}
      onPointerDown={handleDpadPointerDown}
      onPointerMove={handleDpadPointerMove}
      onPointerUp={handleDpadPointerUp}
      onPointerCancel={handleDpadPointerUp}
      role="group"
      aria-label="Крестовина"
      className={`relative ${dpadSize} rounded-full ${glassWellClass} flex items-center justify-center touch-none select-none cursor-pointer shrink-0`}
    >
      <div className="relative w-[78%] h-[78%]">
        <div
          className={`absolute top-0 left-1/3 w-1/3 h-1/3 rounded-t-lg border-x border-t transition-colors flex items-center justify-center text-[10px] ${
            pressedActions.has('UP') ? dpadArmActiveCls : dpadArmIdleCls
          }`}
        >
          ▲
        </div>
        <div
          className={`absolute bottom-0 left-1/3 w-1/3 h-1/3 rounded-b-lg border-x border-b transition-colors flex items-center justify-center text-[10px] ${
            pressedActions.has('DOWN') ? dpadArmActiveCls : dpadArmIdleCls
          }`}
        >
          ▼
        </div>
        <div
          className={`absolute top-1/3 left-0 w-1/3 h-1/3 rounded-l-lg border-y border-l transition-colors flex items-center justify-center text-[10px] ${
            pressedActions.has('LEFT') ? dpadArmActiveCls : dpadArmIdleCls
          }`}
        >
          ◀
        </div>
        <div
          className={`absolute top-1/3 right-0 w-1/3 h-1/3 rounded-r-lg border-y border-r transition-colors flex items-center justify-center text-[10px] ${
            pressedActions.has('RIGHT') ? dpadArmActiveCls : dpadArmIdleCls
          }`}
        >
          ▶
        </div>
        <div className="absolute top-1/3 left-1/3 w-1/3 h-1/3 bg-white/[0.06] flex items-center justify-center">
          <div className="w-[54%] h-[54%] rounded-full bg-[#070B16]/70 border border-white/[0.12]" />
        </div>
      </div>
    </div>
  );

  const renderSystemButton = (action: 'SELECT' | 'START', caption: string) => {
    const active = pressedActions.has(action);
    return (
      <div className="flex flex-col items-center gap-1 shrink-0">
        <button
          type="button"
          onPointerDown={handleSingleBtnDown(action)}
          onPointerUp={handleSingleBtnUp}
          onPointerCancel={handleSingleBtnUp}
          aria-label={caption}
          className={`touch-none select-none flex items-center justify-center cursor-pointer ${
            isOverlay ? 'min-h-[44px] min-w-[54px] px-1' : 'min-h-[38px] min-w-[46px] px-1'
          }`}
        >
          <span
            className={`block rounded-full border transition-transform duration-75 ${
              isOverlay ? 'w-11 h-3.5' : 'w-9 sm:w-10 h-3'
            } ${
              active
                ? 'bg-white border-white scale-95 shadow-[0_0_16px_rgba(59,130,246,0.65)]'
                : 'bg-white/[0.14] border-white/[0.24] backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]'
            }`}
          />
        </button>
        <span className="font-mono text-[9px] font-semibold tracking-[0.14em] leading-none text-white/75 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
          {caption}
        </span>
      </div>
    );
  };

  const renderActionPad = () => {
    const padHandlers = {
      ref: actionPadRef,
      onPointerDown: handleActionPadPointerDown,
      onPointerMove: handleActionPadPointerMove,
      onPointerUp: handleActionPadPointerUp,
      onPointerCancel: handleActionPadPointerUp,
    };

    // SEGA MEGA DRIVE 6-BUTTON ARC (X/Y/Z upper, A/B/C lower)
    if (skin === 'sega') {
      const segaSize = isOverlay
        ? 'w-11 h-11 min-[680px]:w-12 min-[680px]:h-12 text-xs'
        : compact
          ? 'w-8 h-8 min-[380px]:w-9 min-[380px]:h-9 sm:w-10 sm:h-10 text-[10px] sm:text-xs'
          : 'w-9 h-9 min-[380px]:w-10 min-[380px]:h-10 sm:w-11 sm:h-11 text-xs';
      return (
        <div
          {...padHandlers}
          role="group"
          aria-label="Кнопки Sega 6"
          className={`rounded-3xl ${glassWellClass} px-2.5 sm:px-3 py-2 flex flex-col gap-2 touch-none select-none cursor-pointer shrink-0`}
        >
          <div className="flex items-center gap-2 -translate-x-1">
            {renderGlyphFace('L', 'X', { variant: 'secondary', sizeClass: segaSize })}
            {renderGlyphFace('TURBO_B', 'Y', { variant: 'secondary', sizeClass: segaSize })}
            {renderGlyphFace('R', 'Z', { variant: 'secondary', sizeClass: segaSize })}
          </div>
          <div className="flex items-center gap-2">
            {renderGlyphFace('TURBO_A', 'A', { variant: 'primary', sizeClass: segaSize })}
            {renderGlyphFace('B', 'B', { variant: 'primary', sizeClass: segaSize })}
            {renderGlyphFace('A', 'C', { variant: 'primary', sizeClass: segaSize })}
          </div>
        </div>
      );
    }

    // SNES 4-BUTTON DIAMOND (X top, Y left, A right, B bottom) — thumb-roll friendly!
    if (skin === 'snes') {
      const boxSize = isOverlay
        ? 'w-[128px] h-[128px] min-[680px]:w-[140px] min-[680px]:h-[140px]'
        : compact
          ? 'w-[92px] h-[92px] min-[380px]:w-[104px] min-[380px]:h-[104px] sm:w-[116px] sm:h-[116px]'
          : 'w-[104px] h-[104px] min-[380px]:w-[118px] min-[380px]:h-[118px] sm:w-[132px] sm:h-[132px]';
      const capSize = isOverlay
        ? 'w-11 h-11 min-[680px]:w-12 min-[680px]:h-12 text-xs'
        : compact
          ? 'w-7 h-7 min-[380px]:w-8 min-[380px]:h-8 sm:w-9 sm:h-9 text-[10px] sm:text-xs'
          : 'w-8 h-8 min-[380px]:w-9 min-[380px]:h-9 sm:w-10 sm:h-10 text-xs';

      return (
        <div
          {...padHandlers}
          role="group"
          aria-label="Кнопки SNES"
          className={`relative ${boxSize} rounded-full ${glassWellClass} touch-none select-none cursor-pointer shrink-0`}
        >
          <div className="absolute top-1.5 left-1/2 -translate-x-1/2">
            {renderGlyphFace('TURBO_B', 'X', { variant: 'secondary', sizeClass: capSize })}
          </div>
          <div className="absolute top-1/2 left-1.5 -translate-y-1/2">
            {renderGlyphFace('TURBO_A', 'Y', { variant: 'secondary', sizeClass: capSize })}
          </div>
          <div className="absolute top-1/2 right-1.5 -translate-y-1/2">
            {renderGlyphFace('A', 'A', { variant: 'primary', sizeClass: capSize })}
          </div>
          <div className="absolute bottom-1.5 left-1/2 -translate-x-1/2">
            {renderGlyphFace('B', 'B', { variant: 'primary', sizeClass: capSize })}
          </div>
        </div>
      );
    }

    // DENDY / NES 4-BUTTON (Turbo row TB/TA + Primary row B/A)
    if (skin === 'dendy') {
      const capSize = isOverlay
        ? 'w-11 h-11 min-[680px]:w-12 min-[680px]:h-12 text-xs'
        : compact
          ? 'w-8 h-8 min-[380px]:w-9 min-[380px]:h-9 sm:w-10 sm:h-10 text-[10px] sm:text-xs'
          : 'w-9 h-9 min-[380px]:w-10 min-[380px]:h-10 sm:w-11 sm:h-11 text-xs';

      return (
        <div
          {...padHandlers}
          role="group"
          aria-label="Кнопки Денди"
          className={`rounded-3xl ${glassWellClass} px-2.5 sm:px-3 py-2 flex flex-col items-center gap-2 touch-none select-none cursor-pointer shrink-0`}
        >
          <div className="flex items-center gap-2.5">
            {renderGlyphFace('TURBO_B', 'TB', { variant: 'turbo', sizeClass: capSize })}
            {renderGlyphFace('TURBO_A', 'TA', { variant: 'turbo', sizeClass: capSize })}
          </div>
          <div className="flex items-center gap-2.5">
            {renderGlyphFace('B', 'B', { variant: 'primary', sizeClass: capSize })}
            {renderGlyphFace('A', 'A', { variant: 'primary', sizeClass: capSize })}
          </div>
        </div>
      );
    }

    // SMS / GG (2 buttons labeled 1 / 2 matching Master System hardware)
    if (skin === 'sms') {
      return (
        <div
          {...padHandlers}
          role="group"
          aria-label="Кнопки Master System"
          className={`rounded-full ${glassWellClass} px-3 sm:px-4 py-2 sm:py-2.5 flex items-center gap-3 -rotate-[14deg] touch-none select-none cursor-pointer shrink-0`}
        >
          <div className="rotate-[14deg]">
            {renderGlyphFace('B', '1', { variant: 'primary' })}
          </div>
          <div className="rotate-[14deg]">
            {renderGlyphFace('A', '2', { variant: 'primary' })}
          </div>
        </div>
      );
    }

    // GBA / GB / GBC (Clean angled B + A glass pill; GBA also shows L/R shoulders above!)
    return (
      <div
        {...padHandlers}
        role="group"
        aria-label={skin === 'gba' ? 'Кнопки GBA' : 'Кнопки Game Boy'}
        className={`rounded-full ${glassWellClass} px-3 sm:px-4 py-2 sm:py-2.5 flex items-center gap-3 -rotate-[16deg] touch-none select-none cursor-pointer shrink-0`}
      >
        <div className="rotate-[16deg]">
          {renderGlyphFace('B', 'B', { variant: 'primary' })}
        </div>
        <div className="rotate-[16deg]">
          {renderGlyphFace('A', 'A', { variant: 'primary' })}
        </div>
      </div>
    );
  };

  if (mode === 'overlay-left') {
    return (
      <div
        className="flex flex-col items-start justify-end gap-2.5 select-none touch-none transition-opacity"
        style={{ opacity: overlayOpacity, WebkitTouchCallout: 'none' }}
      >
        {hasShoulders && renderShoulderButton('L', 'left')}
        <div className="flex items-end gap-2">
          {renderDpad()}
          {hasSelect && <div className="pb-1">{renderSystemButton('SELECT', selectLabel)}</div>}
        </div>
      </div>
    );
  }

  if (mode === 'overlay-right') {
    return (
      <div
        className="flex flex-col items-end justify-end gap-2.5 select-none touch-none transition-opacity"
        style={{ opacity: overlayOpacity, WebkitTouchCallout: 'none' }}
      >
        {hasShoulders && renderShoulderButton('R', 'right')}
        <div className="flex items-end gap-2">
          <div className="pb-1">{renderSystemButton('START', startLabel)}</div>
          {renderActionPad()}
        </div>
      </div>
    );
  }

  if (mode === 'left-wing') {
    return (
      <div
        className="w-full max-w-full min-w-0 flex flex-col items-center justify-center gap-2 select-none touch-none px-0.5"
        style={{ WebkitTouchCallout: 'none' }}
      >
        {hasShoulders && renderShoulderButton('L', 'left')}
        {renderDpad()}
        {hasSelect && renderSystemButton('SELECT', selectLabel)}
      </div>
    );
  }

  if (mode === 'right-wing') {
    return (
      <div
        className="w-full max-w-full min-w-0 flex flex-col items-center justify-center gap-2 select-none touch-none px-0.5"
        style={{ WebkitTouchCallout: 'none' }}
      >
        {hasShoulders && renderShoulderButton('R', 'right')}
        {renderActionPad()}
        {renderSystemButton('START', startLabel)}
      </div>
    );
  }

  return (
    <div
      className={`w-full max-w-full min-w-0 overflow-hidden select-none touch-none ${
        compact ? 'px-1.5 py-1' : 'px-2 sm:px-4 py-2'
      }`}
      style={{ WebkitTouchCallout: 'none' }}
    >
      <div className="w-full max-w-[680px] mx-auto space-y-2 min-w-0">
        {hasShoulders && (
          <div className="flex items-center justify-between gap-2 px-1">
            {renderShoulderButton('L', 'left')}
            <span className="text-[10px] font-mono tracking-[0.16em] uppercase text-white/40 select-none">
              {skin === 'gba' ? 'Game Boy Advance' : 'Super Nintendo'}
            </span>
            {renderShoulderButton('R', 'right')}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 sm:gap-4 min-w-0">
          {renderDpad()}

          <div className="flex flex-col items-center justify-center self-center shrink-0">
            <div className="flex items-center gap-2 sm:gap-4">
              {hasSelect && renderSystemButton('SELECT', selectLabel)}
              {renderSystemButton('START', startLabel)}
            </div>
          </div>

          <div className="flex flex-col items-end justify-center shrink-0">
            {renderActionPad()}
          </div>
        </div>
      </div>
    </div>
  );
};
