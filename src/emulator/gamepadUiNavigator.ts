import { useEffect, useRef } from 'react';
import type { NesActionId } from './gamepadEngine';

export interface GamepadUiNavigatorOptions {
  /** True when the user is actively on the gameplay screen (`activeTab === 'play'`). */
  isPlaying: boolean;
  /** True when an in-game overlay / modal / pause menu is open above the game. */
  isOverlayOpen: boolean;
  /** True when the user is actively remapping a button inside GamepadPanel. */
  suspended?: boolean;
  /** Called when pressing Select+Start or Guide/Home during active gameplay. */
  onOpenPauseMenu: () => void;
  /** Called when pressing B (Circle) with no modal/overlay open. */
  onBack: () => void;
  /** Called when pressing LB / RB (L1 / R1) to switch top-level tabs. */
  onCycleTab: (direction: -1 | 1) => void;
  /** Resolves pressed NES actions for a pad using the user's bindings/presets (covers non-standard pads). */
  getPressedActions?: (gamepad: Gamepad) => Set<NesActionId> | null;
}

const FOCUSABLE_SELECTOR = [
  'button:not([disabled]):not([aria-hidden="true"]):not([tabindex="-1"])',
  'a[href]:not([aria-hidden="true"]):not([tabindex="-1"])',
  'input:not([disabled]):not([type="hidden"]):not([tabindex="-1"])',
  'select:not([disabled]):not([tabindex="-1"])',
  'textarea:not([disabled]):not([tabindex="-1"])',
  '[role="option"]:not([aria-disabled="true"])',
  '[role="tab"]:not([aria-disabled="true"])',
  '[data-gp-focusable="true"]:not([aria-disabled="true"])',
  '[data-gp-card="true"]',
].join(',');

const STICK_DEADZONE = 0.55;
const INITIAL_REPEAT_DELAY_MS = 380;
const REPEAT_INTERVAL_MS = 170;
const EXIT_COMBO_HOLD_MS = 140;

type NavDir = 'up' | 'down' | 'left' | 'right';

function isElementVisible(el: HTMLElement): boolean {
  if (!el.isConnected) return false;
  if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') return false;
  const style = getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 4 && rect.height > 4;
}

function getActiveScopeRoot(): HTMLElement {
  // Prefer the topmost visible modal/dialog overlay so D-pad stays trapped inside it
  const modals = Array.from(
    document.querySelectorAll<HTMLElement>('[data-modal-root="true"], [role="dialog"][aria-modal="true"]')
  );
  for (let i = modals.length - 1; i >= 0; i--) {
    if (isElementVisible(modals[i])) return modals[i];
  }
  return document.body;
}

function getFocusableElements(root: HTMLElement): HTMLElement[] {
  const nodes = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return nodes.filter((el) => {
    if (!isElementVisible(el)) return false;
    // Skip elements inside a hidden ancestor container
    if (el.closest('[aria-hidden="true"]')) return false;
    // A game card is one single focus stop: its inner buttons are reached via
    // primary (A), favorite (X) and details (Y) instead of stepping through them.
    const card = el.closest<HTMLElement>('[data-gp-card="true"]');
    if (card && card !== el) return false;
    return true;
  });
}

function selectionLabel(el: HTMLElement): string {
  const raw =
    el.getAttribute('aria-label') ||
    el.querySelector('h3')?.textContent ||
    el.textContent ||
    '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, 42);
}

function preferDefaultCandidate(candidates: HTMLElement[]): HTMLElement {
  const explicit = candidates.find((c) => c.getAttribute('data-gp-default') === 'true');
  if (explicit) return explicit;
  const cards = candidates.filter((c) => c.matches('[data-gp-card="true"]'));
  if (cards.length >= 4) return cards[0];
  return candidates.find((c) => c.getAttribute('aria-selected') === 'true') || candidates[0];
}

function pickDirectionalCandidate(
  current: HTMLElement,
  candidates: HTMLElement[],
  dir: NavDir
): HTMLElement | null {
  const cur = current.getBoundingClientRect();
  const cx = cur.left + cur.width / 2;
  const cy = cur.top + cur.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const el of candidates) {
    if (el === current) continue;
    const r = el.getBoundingClientRect();
    const tx = r.left + r.width / 2;
    const ty = r.top + r.height / 2;
    const dx = tx - cx;
    const dy = ty - cy;

    let primary = 0;
    let secondary = 0;
    let overlapsOrtho = false;

    if (dir === 'right') {
      if (dx <= 6) continue;
      primary = dx;
      secondary = Math.abs(dy);
      overlapsOrtho = r.bottom > cur.top + 4 && r.top < cur.bottom - 4;
    } else if (dir === 'left') {
      if (dx >= -6) continue;
      primary = -dx;
      secondary = Math.abs(dy);
      overlapsOrtho = r.bottom > cur.top + 4 && r.top < cur.bottom - 4;
    } else if (dir === 'down') {
      if (dy <= 6) continue;
      primary = dy;
      secondary = Math.abs(dx);
      overlapsOrtho = r.right > cur.left + 4 && r.left < cur.right - 4;
    } else {
      if (dy >= -6) continue;
      primary = -dy;
      secondary = Math.abs(dx);
      overlapsOrtho = r.right > cur.left + 4 && r.left < cur.right - 4;
    }

    // Strongly favor elements aligned on the same row/column so shelves feel crisp like PS5
    const orthoPenalty = overlapsOrtho ? 0.35 : 2.15;
    const score = primary + secondary * orthoPenalty;

    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  return best;
}

function readDirections(gp: Gamepad): Record<NavDir, boolean> {
  const ax = (i: number) => (Number.isFinite(gp.axes[i]) ? gp.axes[i] : 0);
  const up = Boolean(gp.buttons[12]?.pressed || ax(1) < -STICK_DEADZONE || ax(7) < -0.5);
  const down = Boolean(gp.buttons[13]?.pressed || ax(1) > STICK_DEADZONE || ax(7) > 0.5);
  const left = Boolean(gp.buttons[14]?.pressed || ax(0) < -STICK_DEADZONE || ax(6) < -0.5);
  const right = Boolean(gp.buttons[15]?.pressed || ax(0) > STICK_DEADZONE || ax(6) > 0.5);
  return { up, down, left, right };
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

const KEY_DIRECTIONS: Record<string, NavDir> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Up: 'up',
  Down: 'down',
  Left: 'left',
  Right: 'right',
};

function setGamepadFocusClass(active: boolean): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('gp-nav-active', active);
}

/**
 * Global gamepad UI navigator & in-game pause/exit combo detector.
 * Runs cleanly alongside InputManager:
 * - In gameplay (no overlay): listens for Select+Start (hold ~140ms) or Guide/Home button (16).
 * - In menus & overlays: D-pad / Left Stick moves focus spatially, A activates, B backs/closes,
 *   LB/RB switches top-level tabs, X toggles favorite when focused on/inside a game card.
 */
export function useGamepadUiNavigation(options: GamepadUiNavigatorOptions): void {
  const optsRef = useRef(options);
  optsRef.current = options;

  useEffect(() => {
    let rafId = 0;
    let prevButtons: Record<number, boolean[]> = {};
    let comboStartTs: number | null = null;
    let comboFired = false;
    let heldDir: NavDir | null = null;
    let nextRepeatAt = 0;
    let lastScopeRoot: HTMLElement | null = null;
    let lastFocusedEl: HTMLElement | null = null;
    let hadPads = false;
    let prevActions: Record<number, Set<NesActionId>> = {};
    let lastKeyMoveTs = 0;

    const clearGpMode = () => {
      setGamepadFocusClass(false);
      if (lastFocusedEl) {
        lastFocusedEl.removeAttribute('data-gp-focused');
        lastFocusedEl = null;
        window.dispatchEvent(new CustomEvent('retrobox:gp-selection', { detail: { label: '' } }));
      }
    };

    window.addEventListener('pointerdown', clearGpMode, { passive: true });
    window.addEventListener('mousemove', clearGpMode, { passive: true });

    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.isTrusted || e.altKey || e.ctrlKey || e.metaKey) return;
      const { isPlaying, isOverlayOpen, suspended } = optsRef.current;
      if (suspended) return;
      if (isPlaying && !isOverlayOpen) return;
      if (isEditableTarget(e.target)) return;

      const dir = KEY_DIRECTIONS[e.key];
      if (dir) {
        e.preventDefault();
        setGamepadFocusClass(true);
        const now = performance.now();
        if (now - lastKeyMoveTs < 160) return;
        lastKeyMoveTs = now;
        moveDirection(dir);
        return;
      }
      if (e.key === 'Enter') {
        const active = document.activeElement as HTMLElement | null;
        const nativeClickable =
          active &&
          (active.tagName === 'BUTTON' ||
            active.tagName === 'A' ||
            active.tagName === 'INPUT' ||
            active.tagName === 'SUMMARY');
        if (!nativeClickable) {
          e.preventDefault();
          activateFocused();
        }
        return;
      }
      if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'GoBack' || e.key === 'BrowserBack') {
        if (isPlaying) return;
        e.preventDefault();
        setGamepadFocusClass(true);
        triggerBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    const onExternalFocus = () => {
      const { isPlaying, isOverlayOpen } = optsRef.current;
      if (isPlaying && !isOverlayOpen) return;
      setGamepadFocusClass(true);
      const scope = getActiveScopeRoot();
      const candidates = getFocusableElements(scope);
      if (candidates.length === 0) return;
      focusElement(preferDefaultCandidate(candidates));
    };
    window.addEventListener('retrobox:gp-focus', onExternalFocus);

    const focusElement = (el: HTMLElement) => {
      setGamepadFocusClass(true);
      if (lastFocusedEl && lastFocusedEl !== el) {
        lastFocusedEl.removeAttribute('data-gp-focused');
      }
      lastFocusedEl = el;
      el.setAttribute('data-gp-focused', 'true');
      try {
        el.focus({ preventScroll: true });
      } catch {
        el.focus();
      }
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      window.dispatchEvent(
        new CustomEvent('retrobox:gp-selection', { detail: { label: selectionLabel(el) } })
      );
    };

    const ensureValidFocus = (scope: HTMLElement, candidates: HTMLElement[]): HTMLElement | null => {
      if (candidates.length === 0) return null;
      const active = document.activeElement as HTMLElement | null;
      if (active && scope.contains(active) && candidates.includes(active)) {
        return active;
      }
      if (lastFocusedEl && scope.contains(lastFocusedEl) && candidates.includes(lastFocusedEl)) {
        focusElement(lastFocusedEl);
        return lastFocusedEl;
      }
      const preferred = preferDefaultCandidate(candidates);
      focusElement(preferred);
      return preferred;
    };

    const moveDirection = (dir: NavDir) => {
      const scope = getActiveScopeRoot();
      const candidates = getFocusableElements(scope);
      if (candidates.length === 0) return;

      const active = document.activeElement as HTMLElement | null;
      const hasFocus = Boolean(active && scope.contains(active) && candidates.includes(active));
      if (!hasFocus) {
        ensureValidFocus(scope, candidates);
        return;
      }

      const target = pickDirectionalCandidate(active as HTMLElement, candidates, dir);
      if (target) {
        focusElement(target);
      }
    };

    const activateFocused = () => {
      const scope = getActiveScopeRoot();
      const candidates = getFocusableElements(scope);
      const current = ensureValidFocus(scope, candidates);
      if (!current) return;

      if (current.tagName === 'INPUT') {
        const input = current as HTMLInputElement;
        if (input.type === 'checkbox' || input.type === 'radio') {
          input.click();
        } else {
          input.focus();
        }
        return;
      }
      if (current.matches('[data-gp-card="true"]')) {
        const primary = current.querySelector<HTMLElement>(
          '[data-gp-primary="true"]:not([disabled])'
        );
        if (primary) {
          primary.click();
          return;
        }
      }
      current.click();
    };

    const triggerBack = () => {
      // Check if an open modal/overlay handles Escape
      const hasModal = Boolean(
        document.querySelector('[data-modal-root="true"], [role="dialog"][aria-modal="true"]')
      );
      if (hasModal || optsRef.current.isOverlayOpen) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return;
      }
      optsRef.current.onBack();
    };

    const triggerCardDetails = () => {
      const active = document.activeElement as HTMLElement | null;
      const card = active?.closest<HTMLElement>('[data-gp-card="true"]');
      if (!card) return;
      const details = card.querySelector<HTMLElement>('[data-gp-action="details"]');
      if (details) details.click();
    };

    const triggerQuickFavorite = () => {
      const active = document.activeElement as HTMLElement | null;
      if (!active) return;
      const direct = active.closest('[data-gp-card="true"]')?.querySelector<HTMLElement>('[data-gp-action="favorite"]');
      if (direct) {
        direct.click();
        return;
      }
      const inHero = document.querySelector<HTMLElement>('[data-gp-action="favorite"]');
      if (inHero && isElementVisible(inHero)) {
        inHero.click();
      }
    };

    const tick = (now: number) => {
      const rawPads = navigator.getGamepads ? navigator.getGamepads() : [];
      const pads: Gamepad[] = [];
      for (let i = 0; i < rawPads.length; i++) {
        const gp = rawPads[i];
        if (gp && gp.connected) pads.push(gp);
      }

      const isRemapping = document.documentElement.classList.contains('gp-remapping');
      if (pads.length > 0 && !hadPads) {
        hadPads = true;
        const { isPlaying, isOverlayOpen } = optsRef.current;
        if ((!isPlaying || isOverlayOpen) && document.activeElement === document.body) {
          setGamepadFocusClass(true);
          const scope = getActiveScopeRoot();
          ensureValidFocus(scope, getFocusableElements(scope));
        }
      } else if (pads.length === 0) {
        hadPads = false;
      }
      if (pads.length > 0 && !optsRef.current.suspended && !isRemapping) {
        const { isPlaying, isOverlayOpen } = optsRef.current;

        // 1. In-game pause/exit combo: Select + Start, L3 + R3 OR Guide/Home button (16)
        if (isPlaying && !isOverlayOpen) {
          let wantPause = false;
          for (const gp of pads) {
            const prev = prevButtons[gp.index] || [];
            const guidePressed = Boolean(gp.buttons[16]?.pressed);
            const guideJustPressed = guidePressed && !prev[16];
            let act: Set<NesActionId> | null = null;
            try {
              act = optsRef.current.getPressedActions?.(gp) ?? null;
            } catch {
              act = null;
            }
            const comboHeld = Boolean(
              (gp.buttons[8]?.pressed && gp.buttons[9]?.pressed) ||
                (gp.buttons[10]?.pressed && gp.buttons[11]?.pressed) ||
                (act?.has('SELECT') && act?.has('START'))
            );
            if (guideJustPressed) {
              wantPause = true;
              break;
            }
            if (comboHeld) {
              if (comboStartTs === null) {
                comboStartTs = now;
              } else if (!comboFired && now - comboStartTs >= EXIT_COMBO_HOLD_MS) {
                comboFired = true;
                wantPause = true;
                break;
              }
            }
          }
          const anyComboHeld = pads.some((gp) => {
            if (
              (gp.buttons[8]?.pressed && gp.buttons[9]?.pressed) ||
              (gp.buttons[10]?.pressed && gp.buttons[11]?.pressed)
            ) {
              return true;
            }
            try {
              const act = optsRef.current.getPressedActions?.(gp);
              return Boolean(act?.has('SELECT') && act?.has('START'));
            } catch {
              return false;
            }
          });
          if (!anyComboHeld) {
            comboStartTs = null;
            comboFired = false;
          }
          if (wantPause) {
            setGamepadFocusClass(true);
            optsRef.current.onOpenPauseMenu();
          }
        } else {
          // 2. Full UI / overlay navigation
          comboStartTs = null;
          comboFired = false;

          // Auto-focus first item when a new modal/overlay opens while gamepad mode is active
          const scope = getActiveScopeRoot();
          if (scope !== lastScopeRoot) {
            lastScopeRoot = scope;
            if (document.documentElement.classList.contains('gp-nav-active')) {
              const candidates = getFocusableElements(scope);
              if (candidates.length > 0) {
                focusElement(preferDefaultCandidate(candidates));
              }
            }
          }

          // Use first connected gamepad for crisp single-owner UI focus
          const gp = pads[0];
          const prev = prevButtons[gp.index] || [];
          const justPressed = (idx: number) => Boolean(gp.buttons[idx]?.pressed && !prev[idx]);
          let actions: Set<NesActionId> | null = null;
          try {
            actions = optsRef.current.getPressedActions?.(gp) ?? null;
          } catch {
            actions = null;
          }
          const prevAct = prevActions[gp.index] || new Set<NesActionId>();
          const justAct = (id: NesActionId) => Boolean(actions && actions.has(id) && !prevAct.has(id));

          // Directions with initial delay + smooth repeat
          const dirs = actions
            ? {
                up: actions.has('UP'),
                down: actions.has('DOWN'),
                left: actions.has('LEFT'),
                right: actions.has('RIGHT'),
              }
            : readDirections(gp);
          const activeDir: NavDir | null = dirs.up
            ? 'up'
            : dirs.down
              ? 'down'
              : dirs.left
                ? 'left'
                : dirs.right
                  ? 'right'
                  : null;

          if (activeDir) {
            if (activeDir !== heldDir) {
              heldDir = activeDir;
              nextRepeatAt = now + INITIAL_REPEAT_DELAY_MS;
              moveDirection(activeDir);
            } else if (now >= nextRepeatAt) {
              nextRepeatAt = now + REPEAT_INTERVAL_MS;
              moveDirection(activeDir);
            }
          } else {
            heldDir = null;
          }

          if (justAct('A') || justPressed(0)) {
            activateFocused();
          } else if (justAct('B') || justAct('SELECT') || justPressed(1) || justPressed(8)) {
            triggerBack();
          } else if (justPressed(2)) {
            triggerQuickFavorite();
          } else if (justPressed(3)) {
            triggerCardDetails();
          } else if ((justAct('L') || justPressed(4)) && !isOverlayOpen && !isPlaying) {
            setGamepadFocusClass(true);
            optsRef.current.onCycleTab(-1);
          } else if ((justAct('R') || justPressed(5)) && !isOverlayOpen && !isPlaying) {
            setGamepadFocusClass(true);
            optsRef.current.onCycleTab(1);
          } else if ((justAct('START') || justPressed(9)) && isOverlayOpen) {
            // Pressing Start again inside pause overlay resumes game
            triggerBack();
          }
        }

        // Save button states for edge detection
        const nextPrev: Record<number, boolean[]> = {};
        const nextActions: Record<number, Set<NesActionId>> = {};
        for (const gp of pads) {
          nextPrev[gp.index] = gp.buttons.map((b) => Boolean(b?.pressed));
          try {
            const act = optsRef.current.getPressedActions?.(gp);
            if (act) nextActions[gp.index] = act;
          } catch {
            // ignore
          }
        }
        prevButtons = nextPrev;
        prevActions = nextActions;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('pointerdown', clearGpMode);
      window.removeEventListener('mousemove', clearGpMode);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('retrobox:gp-focus', onExternalFocus);
      if (lastFocusedEl) lastFocusedEl.removeAttribute('data-gp-focused');
      setGamepadFocusClass(false);
    };
  }, []);
}
