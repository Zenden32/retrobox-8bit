import { Controller } from 'jsnes';
import type { ButtonKey, ControllerId } from './emulatorEngine';
import type { ConsolePlatformId } from './platforms';

export type NesActionId =
  | 'UP'
  | 'DOWN'
  | 'LEFT'
  | 'RIGHT'
  | 'SELECT'
  | 'START'
  | 'B'
  | 'A'
  | 'TURBO_B'
  | 'TURBO_A'
  | 'L'
  | 'R';

export type GamepadPresetId =
  | 'xbox'
  | 'playstation'
  | 'nintendo'
  | 'sega'
  | 'dendy'
  | 'custom';

export type GamepadPresetChoice = Exclude<GamepadPresetId, 'custom'>;
export type ControllerFamily =
  | 'dendy'
  | 'sega'
  | 'nintendo'
  | 'playstation'
  | 'xbox'
  | 'mobile_bt'
  | 'generic';
export type ConnectionTransport = 'bluetooth' | 'usb' | 'unknown';

export interface NesActionMeta {
  id: NesActionId;
  buttonKey: ButtonKey;
  label: string;
  shortLabel: string;
}

export const NES_ACTIONS: NesActionMeta[] = [
  { id: 'UP', buttonKey: Controller.BUTTON_UP, label: 'Вверх', shortLabel: '▲' },
  { id: 'DOWN', buttonKey: Controller.BUTTON_DOWN, label: 'Вниз', shortLabel: '▼' },
  { id: 'LEFT', buttonKey: Controller.BUTTON_LEFT, label: 'Влево', shortLabel: '◀' },
  { id: 'RIGHT', buttonKey: Controller.BUTTON_RIGHT, label: 'Вправо', shortLabel: '▶' },
  { id: 'SELECT', buttonKey: Controller.BUTTON_SELECT, label: 'Select', shortLabel: 'SEL' },
  { id: 'START', buttonKey: Controller.BUTTON_START, label: 'Start', shortLabel: 'START' },
  { id: 'B', buttonKey: Controller.BUTTON_B, label: 'Кнопка B', shortLabel: 'B' },
  { id: 'A', buttonKey: Controller.BUTTON_A, label: 'Кнопка A', shortLabel: 'A' },
  { id: 'TURBO_B', buttonKey: Controller.BUTTON_TURBO_B, label: 'Турбо B', shortLabel: 'TB' },
  { id: 'TURBO_A', buttonKey: Controller.BUTTON_TURBO_A, label: 'Турбо A', shortLabel: 'TA' },
  { id: 'L', buttonKey: 10, label: 'Боковая L', shortLabel: 'L' },
  { id: 'R', buttonKey: 11, label: 'Боковая R', shortLabel: 'R' },
];

const DPAD_ACTIONS: NesActionMeta[] = NES_ACTIONS.slice(0, 4);

export function getPlatformActions(platform: ConsolePlatformId = 'nes'): NesActionMeta[] {
  switch (platform) {
    case 'md':
      return [
        ...DPAD_ACTIONS,
        { id: 'SELECT', buttonKey: Controller.BUTTON_SELECT, label: 'Mode', shortLabel: 'MODE' },
        { id: 'START', buttonKey: Controller.BUTTON_START, label: 'Start', shortLabel: 'START' },
        { id: 'TURBO_A', buttonKey: Controller.BUTTON_TURBO_A, label: 'Кнопка A (Sega)', shortLabel: 'A' },
        { id: 'B', buttonKey: Controller.BUTTON_B, label: 'Кнопка B (Sega)', shortLabel: 'B' },
        { id: 'A', buttonKey: Controller.BUTTON_A, label: 'Кнопка C (Sega)', shortLabel: 'C' },
        { id: 'L', buttonKey: 10, label: 'Кнопка X (6-кн.)', shortLabel: 'X' },
        { id: 'TURBO_B', buttonKey: Controller.BUTTON_TURBO_B, label: 'Кнопка Y (6-кн.)', shortLabel: 'Y' },
        { id: 'R', buttonKey: 11, label: 'Кнопка Z (6-кн.)', shortLabel: 'Z' },
      ];
    case 'snes':
      return [
        ...DPAD_ACTIONS,
        { id: 'SELECT', buttonKey: Controller.BUTTON_SELECT, label: 'Select', shortLabel: 'SEL' },
        { id: 'START', buttonKey: Controller.BUTTON_START, label: 'Start', shortLabel: 'START' },
        { id: 'B', buttonKey: Controller.BUTTON_B, label: 'Кнопка B (низ)', shortLabel: 'B' },
        { id: 'A', buttonKey: Controller.BUTTON_A, label: 'Кнопка A (право)', shortLabel: 'A' },
        { id: 'TURBO_A', buttonKey: Controller.BUTTON_TURBO_A, label: 'Кнопка Y (лево)', shortLabel: 'Y' },
        { id: 'TURBO_B', buttonKey: Controller.BUTTON_TURBO_B, label: 'Кнопка X (верх)', shortLabel: 'X' },
        { id: 'L', buttonKey: 10, label: 'Боковая L', shortLabel: 'L' },
        { id: 'R', buttonKey: 11, label: 'Боковая R', shortLabel: 'R' },
      ];
    case 'gba':
      return [
        ...DPAD_ACTIONS,
        { id: 'SELECT', buttonKey: Controller.BUTTON_SELECT, label: 'Select', shortLabel: 'SEL' },
        { id: 'START', buttonKey: Controller.BUTTON_START, label: 'Start', shortLabel: 'START' },
        { id: 'B', buttonKey: Controller.BUTTON_B, label: 'Кнопка B', shortLabel: 'B' },
        { id: 'A', buttonKey: Controller.BUTTON_A, label: 'Кнопка A', shortLabel: 'A' },
        { id: 'L', buttonKey: 10, label: 'Боковая L', shortLabel: 'L' },
        { id: 'R', buttonKey: 11, label: 'Боковая R', shortLabel: 'R' },
      ];
    case 'gb':
    case 'gbc':
      return [
        ...DPAD_ACTIONS,
        { id: 'SELECT', buttonKey: Controller.BUTTON_SELECT, label: 'Select', shortLabel: 'SEL' },
        { id: 'START', buttonKey: Controller.BUTTON_START, label: 'Start', shortLabel: 'START' },
        { id: 'B', buttonKey: Controller.BUTTON_B, label: 'Кнопка B', shortLabel: 'B' },
        { id: 'A', buttonKey: Controller.BUTTON_A, label: 'Кнопка A', shortLabel: 'A' },
      ];
    case 'sms':
      return [
        ...DPAD_ACTIONS,
        { id: 'START', buttonKey: Controller.BUTTON_START, label: 'Pause / Start', shortLabel: 'PAUSE' },
        { id: 'B', buttonKey: Controller.BUTTON_B, label: 'Кнопка 1 (B)', shortLabel: '1' },
        { id: 'A', buttonKey: Controller.BUTTON_A, label: 'Кнопка 2 (A)', shortLabel: '2' },
      ];
    case 'nes':
    default:
      return [
        ...DPAD_ACTIONS,
        { id: 'SELECT', buttonKey: Controller.BUTTON_SELECT, label: 'Select', shortLabel: 'SEL' },
        { id: 'START', buttonKey: Controller.BUTTON_START, label: 'Start', shortLabel: 'START' },
        { id: 'B', buttonKey: Controller.BUTTON_B, label: 'Кнопка B', shortLabel: 'B' },
        { id: 'A', buttonKey: Controller.BUTTON_A, label: 'Кнопка A', shortLabel: 'A' },
        { id: 'TURBO_B', buttonKey: Controller.BUTTON_TURBO_B, label: 'Турбо B', shortLabel: 'TB' },
        { id: 'TURBO_A', buttonKey: Controller.BUTTON_TURBO_A, label: 'Турбо A', shortLabel: 'TA' },
      ];
  }
}

export function formatPlatformActionShort(
  actionId: NesActionId,
  platform: ConsolePlatformId = 'nes'
): string {
  const list = getPlatformActions(platform);
  const found = list.find((a) => a.id === actionId);
  if (found) return found.shortLabel;
  return NES_ACTIONS.find((a) => a.id === actionId)?.shortLabel || actionId;
}

export type BindingTarget =
  | { kind: 'button'; index: number }
  | {
      kind: 'axis';
      index: number;
      direction: -1 | 1;
      requireZeroRest?: boolean;
      requireTriggerRest?: boolean;
    }
  | { kind: 'hat'; axisIndex: number; dir: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' };

export type ActionBindingMap = Record<NesActionId, BindingTarget[]>;

export interface GamepadProfileConfig {
  preset: GamepadPresetId;
  basePreset: GamepadPresetChoice;
  bindings: ActionBindingMap;
}

interface StoredGamepadProfile {
  basePreset: GamepadPresetChoice;
  platformOverrides?: Partial<Record<ConsolePlatformId, Partial<ActionBindingMap>>>;
}

export interface DetectedGamepadInfo {
  index: number;
  id: string;
  displayName: string;
  family: ControllerFamily;
  familyLabel: string;
  transport: ConnectionTransport;
  transportLabel: string;
  mappingType: 'standard' | 'nonstandard';
  buttonCount: number;
  axisCount: number;
  assignedPlayer: 0 | 1 | 2; // 0 = unassigned, 1 = P1, 2 = P2
  activeRawButtons: number[];
  activeRawAxes: string[];
  activeNesActions: NesActionId[];
  supportsRumble: boolean;
}

export interface KeyboardBindingMap {
  p1: Record<NesActionId, string>;
  p2: Record<NesActionId, string>;
}

export const DEFAULT_KEYBOARD_BINDINGS: KeyboardBindingMap = {
  p1: {
    UP: 'ArrowUp',
    DOWN: 'ArrowDown',
    LEFT: 'ArrowLeft',
    RIGHT: 'ArrowRight',
    SELECT: 'ShiftRight',
    START: 'Enter',
    B: 'KeyZ',
    A: 'KeyX',
    TURBO_B: 'KeyS',
    TURBO_A: 'KeyA',
    L: 'KeyQ',
    R: 'KeyW',
  },
  p2: {
    UP: 'KeyI',
    DOWN: 'KeyK',
    LEFT: 'KeyJ',
    RIGHT: 'KeyL',
    SELECT: 'KeyU',
    START: 'KeyO',
    B: 'KeyN',
    A: 'KeyM',
    TURBO_B: 'Period',
    TURBO_A: 'Comma',
    L: 'KeyE',
    R: 'KeyR',
  },
};

export function formatKeyCodeRu(code: string): string {
  const map: Record<string, string> = {
    ArrowUp: '↑ Стрелка вверх',
    ArrowDown: '↓ Стрелка вниз',
    ArrowLeft: '← Стрелка влево',
    ArrowRight: '→ Стрелка вправо',
    Enter: 'Enter',
    ShiftLeft: 'Левый Shift',
    ShiftRight: 'Правый Shift',
    Space: 'Пробел',
    ControlLeft: 'Левый Ctrl',
    ControlRight: 'Правый Ctrl',
    AltLeft: 'Левый Alt',
    Comma: ', (Б)',
    Period: '. (Ю)',
    Slash: '/',
    Semicolon: ';',
    Quote: "'",
    Backslash: '\\',
    Tab: 'Tab',
  };
  if (map[code]) return map[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return code;
}

const XBOX_BUTTON_LABELS: Record<number, string> = {
  0: 'Кн. A',
  1: 'Кн. B',
  2: 'Кн. X',
  3: 'Кн. Y',
  4: 'LB',
  5: 'RB',
  6: 'LT',
  7: 'RT',
  8: 'View',
  9: 'Menu',
  10: 'LS',
  11: 'RS',
  12: 'Крест ▲',
  13: 'Крест ▼',
  14: 'Крест ◀',
  15: 'Крест ▶',
  16: 'Xbox',
};

const PS_BUTTON_LABELS: Record<number, string> = {
  0: '✕ Крест',
  1: '○ Круг',
  2: '□ Квадрат',
  3: '△ Треуг.',
  4: 'L1',
  5: 'R1',
  6: 'L2',
  7: 'R2',
  8: 'Share',
  9: 'Options',
  10: 'L3',
  11: 'R3',
  12: 'Крест ▲',
  13: 'Крест ▼',
  14: 'Крест ◀',
  15: 'Крест ▶',
  16: 'PS',
};

const NINTENDO_BUTTON_LABELS: Record<number, string> = {
  0: 'Кн. B',
  1: 'Кн. A',
  2: 'Кн. Y',
  3: 'Кн. X',
  4: 'L',
  5: 'R',
  6: 'ZL',
  7: 'ZR',
  8: '− Select',
  9: '+ Start',
  10: 'L3',
  11: 'R3',
  12: 'Крест ▲',
  13: 'Крест ▼',
  14: 'Крест ◀',
  15: 'Крест ▶',
};

export function formatBindingTargetRu(
  target: BindingTarget,
  preset: GamepadPresetId = 'dendy'
): string {
  if (target.kind === 'button') {
    if (preset === 'xbox' && XBOX_BUTTON_LABELS[target.index]) {
      return XBOX_BUTTON_LABELS[target.index];
    }
    if (preset === 'playstation' && PS_BUTTON_LABELS[target.index]) {
      return PS_BUTTON_LABELS[target.index];
    }
    if (preset === 'nintendo' && NINTENDO_BUTTON_LABELS[target.index]) {
      return NINTENDO_BUTTON_LABELS[target.index];
    }
    if (target.index === 12) return 'Крест ▲';
    if (target.index === 13) return 'Крест ▼';
    if (target.index === 14) return 'Крест ◀';
    if (target.index === 15) return 'Крест ▶';
    return `Кн. ${target.index}`;
  }
  if (target.kind === 'axis') {
    if (target.index === 0) return target.direction < 0 ? 'Стик ◀' : 'Стик ▶';
    if (target.index === 1) return target.direction < 0 ? 'Стик ▲' : 'Стик ▼';
    return `Ось ${target.index} (${target.direction < 0 ? '−' : '+'})`;
  }
  const dirNames = { UP: '▲', DOWN: '▼', LEFT: '◀', RIGHT: '▶' };
  return `POV ${dirNames[target.dir]}`;
}

export function detectControllerDetails(gamepad: Gamepad): {
  displayName: string;
  family: ControllerFamily;
  familyLabel: string;
  transport: ConnectionTransport;
  transportLabel: string;
  recommendedPreset: GamepadPresetChoice;
} {
  const raw = gamepad.id || 'Геймпад';
  const low = raw.toLowerCase();

  // Transport detection (Bluetooth vs USB)
  const isBtKeyword =
    low.includes('bluetooth') ||
    low.includes('wireless') ||
    low.includes('ble') ||
    low.includes('bt ') ||
    low.includes('bt-') ||
    low.includes('ipega') ||
    low.includes('mocute') ||
    low.includes('8bitdo') ||
    low.includes('dualsense') ||
    low.includes('dualshock') ||
    low.includes('joy-con') ||
    low.includes('pro controller');

  const isUsbKeyword =
    low.includes('usb') ||
    low.includes('wired') ||
    low.includes('xinput') ||
    low.includes('xbox 360') ||
    low.includes('retro-bit') ||
    low.includes('generic usb');

  let transport: ConnectionTransport = 'unknown';
  let transportLabel = 'USB / Беспроводной';
  if (isBtKeyword && !low.includes('usb')) {
    transport = 'bluetooth';
    transportLabel = 'Bluetooth';
  } else if (isUsbKeyword) {
    transport = 'usb';
    transportLabel = 'USB';
  }

  // Family detection & hardware-matched default preset
  let family: ControllerFamily = 'generic';
  let familyLabel = 'Универсальный геймпад';
  let recommendedPreset: GamepadPresetChoice = 'xbox';

  const isNintendoKeyword =
    /\b(?:s?nes|famicom|nes)\b/.test(low) ||
    low.includes('super nintendo') ||
    low.includes('nintendo') ||
    low.includes('switch') ||
    low.includes('joy-con') ||
    low.includes('pro controller') ||
    low.includes('057e');

  const isSegaKeyword =
    low.includes('sega') ||
    low.includes('genesis') ||
    low.includes('mega drive') ||
    low.includes('megadrive') ||
    low.includes('saturn') ||
    /\bm30\b/.test(low) ||
    low.includes('0ca3') ||
    (low.includes('retro-bit') && !isNintendoKeyword);

  if (isSegaKeyword) {
    family = 'sega';
    familyLabel = 'Сега (Mega Drive / Genesis)';
    recommendedPreset = 'sega';
  } else if (low.includes('dendy') || low.includes('денди') || low.includes('simbas')) {
    family = 'dendy';
    familyLabel = 'Денди (8-бит)';
    recommendedPreset = 'dendy';
  } else if (isNintendoKeyword) {
    family = 'nintendo';
    familyLabel = 'Нинтендо (NES / SNES / Switch)';
    recommendedPreset = 'nintendo';
  } else if (
    low.includes('dualshock') ||
    low.includes('dualsense') ||
    low.includes('playstation') ||
    low.includes('sony') ||
    low.includes('054c') ||
    low.includes('0810') ||
    low.includes('twin usb')
  ) {
    family = 'playstation';
    familyLabel = 'PlayStation (DualShock / DualSense)';
    recommendedPreset = 'playstation';
  } else if (
    low.includes('xbox') ||
    low.includes('xinput') ||
    low.includes('microsoft') ||
    low.includes('045e')
  ) {
    family = 'xbox';
    familyLabel = 'Xbox (USB / Bluetooth)';
    recommendedPreset = 'xbox';
  } else if (
    low.includes('ipega') ||
    low.includes('gamesir') ||
    low.includes('mocute') ||
    low.includes('backbone') ||
    low.includes('kishi') ||
    low.includes('8bitdo')
  ) {
    family = 'mobile_bt';
    familyLabel = 'Мобильный Bluetooth-геймпад';
    recommendedPreset = 'xbox';
  }

  const displayName =
    raw
      .replace(/\s*\(STANDARD GAMEPAD.*?\)/i, '')
      .replace(/\s*\(Vendor:.*?\)/i, '')
      .trim() || familyLabel;

  return {
    displayName,
    family,
    familyLabel,
    transport,
    transportLabel,
    recommendedPreset,
  };
}

function buildDpadCommon(isStandardMapping: boolean): Pick<
  ActionBindingMap,
  'UP' | 'DOWN' | 'LEFT' | 'RIGHT'
> {
  const extraUp: BindingTarget[] = isStandardMapping
    ? []
    : [{ kind: 'axis', index: 7, direction: -1, requireZeroRest: true }];
  const extraDown: BindingTarget[] = isStandardMapping
    ? []
    : [{ kind: 'axis', index: 7, direction: 1, requireZeroRest: true }];
  const extraLeft: BindingTarget[] = isStandardMapping
    ? []
    : [{ kind: 'axis', index: 6, direction: -1, requireZeroRest: true }];
  const extraRight: BindingTarget[] = isStandardMapping
    ? []
    : [{ kind: 'axis', index: 6, direction: 1, requireZeroRest: true }];

  return {
    UP: [
      { kind: 'button', index: 12 },
      { kind: 'axis', index: 1, direction: -1 },
      { kind: 'hat', axisIndex: 9, dir: 'UP' },
      ...extraUp,
    ],
    DOWN: [
      { kind: 'button', index: 13 },
      { kind: 'axis', index: 1, direction: 1 },
      { kind: 'hat', axisIndex: 9, dir: 'DOWN' },
      ...extraDown,
    ],
    LEFT: [
      { kind: 'button', index: 14 },
      { kind: 'axis', index: 0, direction: -1 },
      { kind: 'hat', axisIndex: 9, dir: 'LEFT' },
      ...extraLeft,
    ],
    RIGHT: [
      { kind: 'button', index: 15 },
      { kind: 'axis', index: 0, direction: 1 },
      { kind: 'hat', axisIndex: 9, dir: 'RIGHT' },
      ...extraRight,
    ],
  };
}

export function buildPresetBindings(
  preset: GamepadPresetChoice,
  isStandardMapping: boolean,
  platform: ConsolePlatformId = 'nes'
): ActionBindingMap {
  const dpadCommon = buildDpadCommon(isStandardMapping);

  // Trigger fallbacks for non-standard Android/Linux XInput/DualShock controllers
  // where LT/RT report on analog axes 2/5 (resting at -1.0) instead of buttons 6/7.
  const leftShoulder: BindingTarget[] = isStandardMapping
    ? [{ kind: 'button', index: 4 }, { kind: 'button', index: 6 }]
    : [
        { kind: 'button', index: 4 },
        { kind: 'button', index: 6 },
        { kind: 'axis', index: 2, direction: 1, requireTriggerRest: true },
        { kind: 'axis', index: 4, direction: 1, requireTriggerRest: true },
      ];
  const rightShoulder: BindingTarget[] = isStandardMapping
    ? [{ kind: 'button', index: 5 }, { kind: 'button', index: 7 }]
    : [
        { kind: 'button', index: 5 },
        { kind: 'button', index: 7 },
        { kind: 'axis', index: 5, direction: 1, requireTriggerRest: true },
      ];

  // Classic DirectInput Sega 6-button USB adapter (!isStandardMapping)
  if (preset === 'sega' && !isStandardMapping) {
    if (platform === 'md') {
      return {
        ...dpadCommon,
        SELECT: [{ kind: 'button', index: 8 }],
        START: [{ kind: 'button', index: 9 }],
        TURBO_A: [{ kind: 'button', index: 0 }], // Sega A
        B: [{ kind: 'button', index: 1 }], // Sega B
        A: [{ kind: 'button', index: 2 }], // Sega C
        L: [{ kind: 'button', index: 3 }, { kind: 'button', index: 6 }], // Sega X
        TURBO_B: [{ kind: 'button', index: 4 }], // Sega Y
        R: [{ kind: 'button', index: 5 }, { kind: 'button', index: 7 }], // Sega Z
      };
    }
    return {
      ...dpadCommon,
      SELECT: [{ kind: 'button', index: 8 }],
      START: [{ kind: 'button', index: 9 }],
      B: [{ kind: 'button', index: 1 }],
      A: [{ kind: 'button', index: 2 }],
      TURBO_A: [{ kind: 'button', index: 0 }],
      TURBO_B: [{ kind: 'button', index: 4 }],
      L: [{ kind: 'button', index: 3 }, { kind: 'button', index: 6 }],
      R: [{ kind: 'button', index: 5 }, { kind: 'button', index: 7 }],
    };
  }

  // Platform-authentic bindings for standard/modern controllers (Xbox, PlayStation, Nintendo, Sega Standard, Dendy)
  const selectTargets: BindingTarget[] =
    preset === 'sega' && platform === 'md'
      ? [{ kind: 'button', index: 8 }, { kind: 'button', index: 10 }]
      : [{ kind: 'button', index: 8 }];

  const startTargets: BindingTarget[] =
    platform === 'sms'
      ? [{ kind: 'button', index: 9 }, { kind: 'button', index: 8 }]
      : [{ kind: 'button', index: 9 }];

  switch (platform) {
    case 'md':
      // Sega Mega Drive 6-button:
      // Bottom arc X(2)->A(0)->B(1) acts as Sega A -> B -> C;
      // Top/shoulders LB(4)/LT(6)->X, Y(3)->Y, RB(5)/RT(7)->Z
      return {
        ...dpadCommon,
        SELECT: selectTargets,
        START: startTargets,
        TURBO_A: [{ kind: 'button', index: 2 }], // Sega A (RetroPad Y)
        B: [{ kind: 'button', index: 0 }], // Sega B (RetroPad B)
        A: [{ kind: 'button', index: 1 }], // Sega C (RetroPad A)
        L: leftShoulder, // Sega X (RetroPad L)
        TURBO_B: [{ kind: 'button', index: 3 }], // Sega Y (RetroPad X)
        R: rightShoulder, // Sega Z (RetroPad R)
      };

    case 'snes':
      // Super Nintendo diamond: Bottom=B(0), Right=A(1), Left=Y(2), Top=X(3), LB/LT=L, RB/RT=R
      return {
        ...dpadCommon,
        SELECT: selectTargets,
        START: startTargets,
        B: [{ kind: 'button', index: 0 }], // SNES B
        A: [{ kind: 'button', index: 1 }], // SNES A
        TURBO_A: [{ kind: 'button', index: 2 }], // SNES Y (RetroPad Y)
        TURBO_B: [{ kind: 'button', index: 3 }], // SNES X (RetroPad X)
        L: leftShoulder,
        R: rightShoulder,
      };

    case 'gba':
      // GBA only has B, A, L, R: mirror X/Y onto B/A so all 4 face buttons feel natural on Xbox/PS
      return {
        ...dpadCommon,
        SELECT: selectTargets,
        START: startTargets,
        B: [{ kind: 'button', index: 0 }, { kind: 'button', index: 2 }],
        A: [{ kind: 'button', index: 1 }, { kind: 'button', index: 3 }],
        TURBO_B: [],
        TURBO_A: [],
        L: leftShoulder,
        R: rightShoulder,
      };

    case 'gb':
    case 'gbc':
    case 'sms':
      // 2-button handhelds/SMS: both (A+B) and (X+Y) work cleanly as (B+A / 1+2)
      return {
        ...dpadCommon,
        SELECT: selectTargets,
        START: startTargets,
        B: [{ kind: 'button', index: 0 }, { kind: 'button', index: 2 }],
        A: [{ kind: 'button', index: 1 }, { kind: 'button', index: 3 }],
        TURBO_B: [],
        TURBO_A: [],
        L: [],
        R: [],
      };

    case 'nes':
    default:
      // NES / Dendy: B=bottom(0), A=right(1), Turbo B=left(2)+LB/L1(4), Turbo A=top(3)+RB/R1(5)
      if (preset === 'dendy' || preset === 'nintendo') {
        return {
          ...dpadCommon,
          SELECT: selectTargets,
          START: startTargets,
          B: [{ kind: 'button', index: 0 }],
          A: [{ kind: 'button', index: 1 }],
          TURBO_B: [{ kind: 'button', index: 2 }, { kind: 'button', index: 4 }],
          TURBO_A: [{ kind: 'button', index: 3 }, { kind: 'button', index: 5 }],
          L: [{ kind: 'button', index: 6 }],
          R: [{ kind: 'button', index: 7 }],
        };
      }
      return {
        ...dpadCommon,
        SELECT: selectTargets,
        START: startTargets,
        B: [{ kind: 'button', index: 0 }],
        A: [{ kind: 'button', index: 1 }],
        TURBO_B: [{ kind: 'button', index: 2 }, ...leftShoulder.slice(0, 1)],
        TURBO_A: [{ kind: 'button', index: 3 }, ...rightShoulder.slice(0, 1)],
        L: [{ kind: 'button', index: 6 }],
        R: [{ kind: 'button', index: 7 }],
      };
  }
}

// DirectInput POV Hat Switch decoder (axis 9 on Windows/Android/Linux USB & BT pads)
function decodePovHat(val: number): {
  UP: boolean;
  DOWN: boolean;
  LEFT: boolean;
  RIGHT: boolean;
} {
  const out = { UP: false, DOWN: false, LEFT: false, RIGHT: false };
  if (!Number.isFinite(val) || val > 1.15 || val < -1.15) return out;
  if (val <= -0.65 || val >= 0.85) out.UP = true;
  if (val >= -0.8 && val <= -0.05) out.RIGHT = true;
  if (val >= -0.25 && val <= 0.55) out.DOWN = true;
  if (val >= 0.35 && val <= 1.1) out.LEFT = true;
  return out;
}

const STORAGE_KEY_PROFILES_V2 = 'retrobox_gamepad_profiles_v2';
const STORAGE_KEY_PROFILES_V1 = 'retrobox_gamepad_profiles_v1';
const STORAGE_KEY_ASSIGNMENTS = 'retrobox_gamepad_assignments_v1';
const STORAGE_KEY_KEYBOARD = 'retrobox_keyboard_bindings_v1';

export class InputManager {
  private onPress: (player: ControllerId, button: ButtonKey) => void;
  private onRelease: (player: ControllerId, button: ButtonKey) => void;
  private onSnapshot?: (snapshot: {
    gamepads: DetectedGamepadInfo[];
    p1Pressed: Set<NesActionId>;
    p2Pressed: Set<NesActionId>;
  }) => void;

  private activePlatform: ConsolePlatformId = 'nes';
  private profiles: Record<string, StoredGamepadProfile> = {};
  private playerAssignments: Record<string, 0 | 1 | 2> = {};
  private keyboardBindings: KeyboardBindingMap = structuredClone(DEFAULT_KEYBOARD_BINDINGS);

  private axisBaselines = new Map<string, number[]>();
  private activeSources = new Map<string, Set<string>>();
  private deadzone = 0.45;
  private rafId: number | null = null;
  private pollTimerId: number | null = null;
  private listenCallback: ((target: BindingTarget, gamepadId: string) => void) | null = null;
  private listenBaselineSnapshot = new Map<string, { buttons: boolean[]; axes: number[] }>();
  private lastUiNotify = 0;

  private p1Pressed = new Set<NesActionId>();
  private p2Pressed = new Set<NesActionId>();

  constructor(opts: {
    onPress: (player: ControllerId, button: ButtonKey) => void;
    onRelease: (player: ControllerId, button: ButtonKey) => void;
    onSnapshot?: (snapshot: {
      gamepads: DetectedGamepadInfo[];
      p1Pressed: Set<NesActionId>;
      p2Pressed: Set<NesActionId>;
    }) => void;
  }) {
    this.onPress = opts.onPress;
    this.onRelease = opts.onRelease;
    this.onSnapshot = opts.onSnapshot;
    this.loadSavedSettings();
  }

  private loadSavedSettings(): void {
    try {
      const p2 = localStorage.getItem(STORAGE_KEY_PROFILES_V2);
      if (p2) {
        const parsed = JSON.parse(p2) as Record<string, StoredGamepadProfile>;
        for (const [id, prof] of Object.entries(parsed)) {
          if (prof && prof.basePreset) {
            this.profiles[id] = {
              basePreset: prof.basePreset,
              platformOverrides: prof.platformOverrides || {},
            };
          }
        }
      } else {
        // Migrate explicit custom v1 profiles (preserving custom binds, upgrading generic auto-dendy)
        const p1 = localStorage.getItem(STORAGE_KEY_PROFILES_V1);
        if (p1) {
          const parsedV1 = JSON.parse(p1) as Record<
            string,
            { preset?: string; bindings?: ActionBindingMap }
          >;
          for (const [id, oldProf] of Object.entries(parsedV1)) {
            if (!oldProf) continue;
            if (oldProf.preset === 'custom' && oldProf.bindings) {
              this.profiles[id] = {
                basePreset: 'xbox',
                platformOverrides: { nes: oldProf.bindings },
              };
            } else if (oldProf.preset === 'sega' || oldProf.preset === 'nintendo') {
              this.profiles[id] = { basePreset: oldProf.preset, platformOverrides: {} };
            }
          }
        }
      }

      const a = localStorage.getItem(STORAGE_KEY_ASSIGNMENTS);
      if (a) this.playerAssignments = JSON.parse(a);

      const k = localStorage.getItem(STORAGE_KEY_KEYBOARD);
      if (k) {
        const parsed = JSON.parse(k);
        const p2Kb = { ...DEFAULT_KEYBOARD_BINDINGS.p2, ...(parsed.p2 || {}) };
        // Migrate broken Digit1/Digit2 defaults in Nostalgist to KeyE/KeyR
        if (p2Kb.L === 'Digit1') p2Kb.L = 'KeyE';
        if (p2Kb.R === 'Digit2') p2Kb.R = 'KeyR';
        this.keyboardBindings = {
          p1: { ...DEFAULT_KEYBOARD_BINDINGS.p1, ...(parsed.p1 || {}) },
          p2: p2Kb,
        };
      }
    } catch {
      // Ignore corrupt storage
    }
  }

  private saveProfiles(): void {
    try {
      localStorage.setItem(STORAGE_KEY_PROFILES_V2, JSON.stringify(this.profiles));
      localStorage.setItem(STORAGE_KEY_ASSIGNMENTS, JSON.stringify(this.playerAssignments));
    } catch {
      // Ignore
    }
  }

  getPlatform(): ConsolePlatformId {
    return this.activePlatform;
  }

  setPlatform(platform?: ConsolePlatformId): void {
    const next: ConsolePlatformId = platform || 'nes';
    if (this.activePlatform === next) return;
    this.releaseSourcesWithPrefix('gp:');
    this.activePlatform = next;
    this.pollNow(true);
  }

  getKeyboardBindings(): KeyboardBindingMap {
    return this.keyboardBindings;
  }

  setKeyboardBinding(player: 1 | 2, action: NesActionId, code: string): void {
    const key = player === 1 ? 'p1' : 'p2';
    this.keyboardBindings[key][action] = code;
    try {
      localStorage.setItem(STORAGE_KEY_KEYBOARD, JSON.stringify(this.keyboardBindings));
    } catch {
      // Ignore
    }
  }

  resetKeyboardBindings(): void {
    this.keyboardBindings = structuredClone(DEFAULT_KEYBOARD_BINDINGS);
    try {
      localStorage.setItem(STORAGE_KEY_KEYBOARD, JSON.stringify(this.keyboardBindings));
    } catch {
      // Ignore
    }
  }

  getProfileForGamepad(
    gamepad: Gamepad,
    platform: ConsolePlatformId = this.activePlatform
  ): GamepadProfileConfig {
    let stored = this.profiles[gamepad.id];
    if (!stored) {
      const details = detectControllerDetails(gamepad);
      stored = {
        basePreset: details.recommendedPreset,
        platformOverrides: {},
      };
      this.profiles[gamepad.id] = stored;
      this.saveProfiles();
    }

    const isStd = gamepad.mapping === 'standard';
    const baseBindings = buildPresetBindings(stored.basePreset, isStd, platform);
    const platOverrides = stored.platformOverrides?.[platform];
    const hasOverrides = Boolean(platOverrides && Object.keys(platOverrides).length > 0);

    return {
      preset: hasOverrides ? 'custom' : stored.basePreset,
      basePreset: stored.basePreset,
      bindings: { ...baseBindings, ...(platOverrides || {}) },
    };
  }

  applyPresetToGamepad(
    gamepadId: string,
    preset: GamepadPresetChoice,
    _isStandard: boolean
  ): void {
    this.releaseSourcesWithPrefix(`gp:${gamepadId}:`);
    this.profiles[gamepadId] = {
      basePreset: preset,
      platformOverrides: {},
    };
    this.saveProfiles();
    this.pollNow(true);
  }

  resetGamepadProfile(gamepad: Gamepad): GamepadPresetChoice {
    this.releaseSourcesWithPrefix(`gp:${gamepad.id}:`);
    const details = detectControllerDetails(gamepad);
    this.profiles[gamepad.id] = {
      basePreset: details.recommendedPreset,
      platformOverrides: {},
    };
    this.saveProfiles();
    this.pollNow(true);
    return details.recommendedPreset;
  }

  setCustomBinding(
    gamepadId: string,
    action: NesActionId,
    target: BindingTarget,
    platform: ConsolePlatformId = this.activePlatform
  ): void {
    const existing = this.profiles[gamepadId] || {
      basePreset: 'xbox',
      platformOverrides: {},
    };
    const overrides = { ...(existing.platformOverrides || {}) };
    const platMap = { ...(overrides[platform] || {}) };
    platMap[action] = [target];
    overrides[platform] = platMap;

    this.profiles[gamepadId] = {
      basePreset: existing.basePreset,
      platformOverrides: overrides,
    };
    this.saveProfiles();
    this.pollNow(true);
  }

  getAssignedPlayer(gamepad: Gamepad, allActive: Gamepad[]): 0 | 1 | 2 {
    if (this.playerAssignments[gamepad.id] !== undefined) {
      return this.playerAssignments[gamepad.id];
    }
    const activeIds = allActive.map((g) => g.id);
    const pos = activeIds.indexOf(gamepad.id);
    return pos === 0 ? 1 : pos === 1 ? 2 : 0;
  }

  setPlayerAssignment(gamepadId: string, player: 0 | 1 | 2): void {
    this.releaseSourcesWithPrefix(`gp:${gamepadId}:`);
    this.playerAssignments[gamepadId] = player;
    this.saveProfiles();
    this.pollNow(true);
  }

  startListeningForBind(cb: (target: BindingTarget, gamepadId: string) => void): void {
    this.listenBaselineSnapshot.clear();
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp) continue;
      this.listenBaselineSnapshot.set(gp.id, {
        buttons: gp.buttons.map((b) => Boolean(b && (b.pressed || b.value > 0.35))),
        axes: gp.axes.slice(),
      });
    }
    this.listenCallback = cb;
  }

  cancelListeningForBind(): void {
    this.listenCallback = null;
    this.listenBaselineSnapshot.clear();
  }

  setVirtualButton(player: ControllerId, action: NesActionId, pressed: boolean): void {
    this.setSourceState(player, action, `touch:${player}:${action}`, pressed);
  }

  handleKeyboardEvent = (e: KeyboardEvent, isDown: boolean): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const validActions = getPlatformActions(this.activePlatform);
    let handled = false;
    for (const action of validActions) {
      if (this.keyboardBindings.p1[action.id] === e.code) {
        this.setSourceState(1, action.id, `kb:1:${e.code}`, isDown);
        handled = true;
      }
      if (this.keyboardBindings.p2[action.id] === e.code) {
        this.setSourceState(2, action.id, `kb:2:${e.code}`, isDown);
        handled = true;
      }
    }

    if (
      handled &&
      (e.code.startsWith('Arrow') || e.code === 'Space' || e.code === 'Enter')
    ) {
      e.preventDefault();
    }
  };

  private setSourceState(
    player: ControllerId,
    action: NesActionId,
    sourceId: string,
    pressed: boolean
  ): void {
    const key = `${player}:${action}`;
    let set = this.activeSources.get(key);
    if (!set) {
      set = new Set();
      this.activeSources.set(key, set);
    }
    const wasActive = set.size > 0;
    if (pressed) {
      set.add(sourceId);
    } else {
      set.delete(sourceId);
    }
    const isNowActive = set.size > 0;

    if (!wasActive && isNowActive) {
      const meta = NES_ACTIONS.find((a) => a.id === action)!;
      this.onPress(player, meta.buttonKey);
      if (player === 1) this.p1Pressed.add(action);
      else this.p2Pressed.add(action);
    } else if (wasActive && !isNowActive) {
      const meta = NES_ACTIONS.find((a) => a.id === action)!;
      this.onRelease(player, meta.buttonKey);
      if (player === 1) this.p1Pressed.delete(action);
      else this.p2Pressed.delete(action);
    }
  }

  public releaseAll(): void {
    for (const [key, set] of this.activeSources.entries()) {
      const had = set.size > 0;
      set.clear();
      if (had) {
        const [pStr, action] = key.split(':') as ['1' | '2', NesActionId];
        const player = pStr === '1' ? 1 : 2;
        const meta = NES_ACTIONS.find((a) => a.id === action);
        if (meta) {
          this.onRelease(player, meta.buttonKey);
          if (player === 1) this.p1Pressed.delete(action);
          else this.p2Pressed.delete(action);
        }
      }
    }
    this.p1Pressed.clear();
    this.p2Pressed.clear();
    this.onSnapshot?.({
      gamepads: [],
      p1Pressed: new Set(),
      p2Pressed: new Set(),
    });
  }

  private releaseSourcesWithPrefix(prefix: string): void {
    for (const [key, set] of this.activeSources.entries()) {
      const had = set.size > 0;
      for (const s of Array.from(set)) {
        if (s.startsWith(prefix)) {
          set.delete(s);
        }
      }
      if (had && set.size === 0) {
        const [pStr, action] = key.split(':') as ['1' | '2', NesActionId];
        const player = pStr === '1' ? 1 : 2;
        const meta = NES_ACTIONS.find((a) => a.id === action);
        if (meta) {
          this.onRelease(player, meta.buttonKey);
          if (player === 1) this.p1Pressed.delete(action);
          else this.p2Pressed.delete(action);
        }
      }
    }
  }

  private evaluateTarget(gamepad: Gamepad, target: BindingTarget): boolean {
    if (target.kind === 'button') {
      const b = gamepad.buttons[target.index];
      return Boolean(b && (b.pressed || b.value > 0.25));
    }
    if (target.kind === 'axis') {
      const val = gamepad.axes[target.index];
      if (val === undefined) return false;
      const baselines = this.axisBaselines.get(gamepad.id);
      const base = baselines?.[target.index] ?? 0;
      if (target.requireZeroRest && Math.abs(base) > 0.35) {
        return false;
      }
      if (target.requireTriggerRest && base > -0.7) {
        return false;
      }
      // Analog trigger resting near -1 or +1 (e.g., Bluetooth L2/R2 or XInput split axis)
      if (Math.abs(base) > 0.7) {
        return base < 0
          ? val > base + 0.45 && target.direction === 1
          : val < base - 0.45 && target.direction === -1;
      }
      return target.direction < 0 ? val <= -this.deadzone : val >= this.deadzone;
    }
    if (target.kind === 'hat') {
      const val = gamepad.axes[target.axisIndex];
      if (val === undefined) return false;
      const hat = decodePovHat(val);
      return hat[target.dir];
    }
    return false;
  }

  public getPressedActions(
    gamepad: Gamepad,
    platform: ConsolePlatformId = this.activePlatform
  ): Set<NesActionId> {
    const profile = this.getProfileForGamepad(gamepad, platform);
    const pressed = new Set<NesActionId>();
    for (const action of NES_ACTIONS) {
      const targets = profile.bindings[action.id] || [];
      if (targets.some((t) => this.evaluateTarget(gamepad, t))) {
        pressed.add(action.id);
      }
    }
    return pressed;
  }

  public triggerRumble(gamepadIndex: number): void {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads[gamepadIndex];
    if (!gp) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const actuator = (gp as any).vibrationActuator;
    if (actuator?.playEffect) {
      actuator
        .playEffect('dual-rumble', {
          startDelay: 0,
          duration: 140,
          weakMagnitude: 0.4,
          strongMagnitude: 0.55,
        })
        .catch(() => {});
    }
  }

  public pollNow(forceUi = false): void {
    const rawList = navigator.getGamepads ? navigator.getGamepads() : [];
    const activePads: Gamepad[] = [];
    for (let i = 0; i < rawList.length; i++) {
      const gp = rawList[i];
      if (gp && gp.connected) activePads.push(gp);
    }

    // Release sources ONLY for actually disconnected gamepads (note: gp.id itself often contains ':')
    const connectedIdSet = new Set(activePads.map((g) => g.id));
    for (const [, set] of this.activeSources.entries()) {
      for (const src of Array.from(set)) {
        if (src.startsWith('gp:')) {
          const lastColon = src.lastIndexOf(':');
          const gpId = lastColon > 3 ? src.slice(3, lastColon) : src.slice(3);
          if (!connectedIdSet.has(gpId)) {
            this.releaseSourcesWithPrefix(`gp:${gpId}:`);
          }
        }
      }
    }

    // Capture physical press when user is remapping a button/axis/trigger
    if (this.listenCallback) {
      for (const gp of activePads) {
        const snap = this.listenBaselineSnapshot.get(gp.id);
        for (let bi = 0; bi < gp.buttons.length; bi++) {
          const b = gp.buttons[bi];
          const pressed = Boolean(b && (b.pressed || b.value > 0.35));
          const wasPressed = snap?.buttons[bi] ?? false;
          if (pressed && !wasPressed) {
            const cb = this.listenCallback;
            this.cancelListeningForBind();
            cb({ kind: 'button', index: bi }, gp.id);
            return;
          }
        }
        const restAxes = this.axisBaselines.get(gp.id);
        for (let ai = 0; ai < gp.axes.length; ai++) {
          const v = gp.axes[ai];
          const prevV = snap?.axes[ai] ?? 0;
          const restV = restAxes?.[ai] ?? prevV;
          if (ai === 9 || restV > 1.15) {
            const hat = decodePovHat(v);
            const prevHat = decodePovHat(prevV);
            const dirs: Array<'UP' | 'DOWN' | 'LEFT' | 'RIGHT'> = ['UP', 'DOWN', 'LEFT', 'RIGHT'];
            for (const d of dirs) {
              if (hat[d] && !prevHat[d]) {
                const cb = this.listenCallback;
                this.cancelListeningForBind();
                cb({ kind: 'hat', axisIndex: ai, dir: d }, gp.id);
                return;
              }
            }
          } else {
            const delta = Math.abs(v - prevV);
            const isTriggerRest = Math.abs(restV) > 0.7;
            if (delta > 0.55 && (isTriggerRest || Math.abs(v) > 0.6)) {
              const direction: -1 | 1 = isTriggerRest ? (restV < 0 ? 1 : -1) : v < 0 ? -1 : 1;
              const cb = this.listenCallback;
              this.cancelListeningForBind();
              cb({ kind: 'axis', index: ai, direction }, gp.id);
              return;
            }
          }
        }
      }
    }

    const detectedInfos: DetectedGamepadInfo[] = [];

    for (const gp of activePads) {
      let trackedBase = this.axisBaselines.get(gp.id);
      if (!trackedBase || trackedBase.length !== gp.axes.length) {
        trackedBase = gp.axes.slice();
        this.axisBaselines.set(gp.id, trackedBase);
      } else {
        for (let ai = 0; ai < gp.axes.length; ai++) {
          const v = gp.axes[ai];
          const b = trackedBase[ai];
          if (ai <= 1) {
            // Left analog stick always rests near 0; recover if controller woke up tilted
            if (Math.abs(b) > 0.25 && Math.abs(v) < 0.25) {
              trackedBase[ai] = v;
            }
          } else if (ai >= 4 && v > 1.15) {
            // Windows DirectInput idle POV hat (~3.2857) recovered after waking held
            trackedBase[ai] = v;
          } else if (Math.abs(v) < 0.15 && Math.abs(b) > 0.25 && b <= 1.15) {
            trackedBase[ai] = v;
          } else if (v <= -0.85 && b > -0.7) {
            // Trigger axis rested at -1 after waking mid-pull
            trackedBase[ai] = v;
          }
        }
      }
      const details = detectControllerDetails(gp);
      const profile = this.getProfileForGamepad(gp, this.activePlatform);
      const assignedPlayer = this.getAssignedPlayer(gp, activePads);

      const activeNesActions: NesActionId[] = [];
      for (const action of NES_ACTIONS) {
        const targets = profile.bindings[action.id] || [];
        const isHeld = targets.some((t) => this.evaluateTarget(gp, t));
        if (isHeld) activeNesActions.push(action.id);
        if (assignedPlayer === 1 || assignedPlayer === 2) {
          this.setSourceState(assignedPlayer, action.id, `gp:${gp.id}:${action.id}`, isHeld);
        }
      }

      const activeRawButtons: number[] = [];
      gp.buttons.forEach((b, idx) => {
        if (b.pressed || b.value > 0.25) activeRawButtons.push(idx);
      });
      const activeRawAxes: string[] = [];
      const baselines = this.axisBaselines.get(gp.id);
      gp.axes.forEach((v, idx) => {
        const base = baselines?.[idx] ?? 0;
        if (idx === 9 || base > 1.15) {
          const hat = decodePovHat(v);
          if (hat.UP || hat.DOWN || hat.LEFT || hat.RIGHT) {
            activeRawAxes.push(
              `POV:${hat.UP ? '▲' : ''}${hat.DOWN ? '▼' : ''}${hat.LEFT ? '◀' : ''}${hat.RIGHT ? '▶' : ''}`
            );
          }
        } else if (Math.abs(base) > 0.7) {
          if (Math.abs(v - base) > 0.45) {
            activeRawAxes.push(`T${idx}`);
          }
        } else if (Math.abs(v - base) > this.deadzone && Math.abs(v) > this.deadzone) {
          activeRawAxes.push(`A${idx}:${v > 0 ? '+' : '−'}`);
        }
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const supportsRumble = Boolean((gp as any).vibrationActuator);

      detectedInfos.push({
        index: gp.index,
        id: gp.id,
        displayName: details.displayName,
        family: details.family,
        familyLabel: details.familyLabel,
        transport: details.transport,
        transportLabel: details.transportLabel,
        mappingType: gp.mapping === 'standard' ? 'standard' : 'nonstandard',
        buttonCount: gp.buttons.length,
        axisCount: gp.axes.length,
        assignedPlayer,
        activeRawButtons,
        activeRawAxes,
        activeNesActions,
        supportsRumble,
      });
    }

    const now = performance.now();
    if (forceUi || now - this.lastUiNotify > 45) {
      this.lastUiNotify = now;
      this.onSnapshot?.({
        gamepads: detectedInfos,
        p1Pressed: new Set(this.p1Pressed),
        p2Pressed: new Set(this.p2Pressed),
      });
    }
  }

  private handleKeyDown = (e: KeyboardEvent) => this.handleKeyboardEvent(e, true);
  private handleKeyUp = (e: KeyboardEvent) => this.handleKeyboardEvent(e, false);
  private handleGamepadChange = () => this.pollNow(true);
  private handleWindowBlur = () => this.releaseAll();

  start(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    window.addEventListener('gamepadconnected', this.handleGamepadChange);
    window.addEventListener('gamepaddisconnected', this.handleGamepadChange);
    window.addEventListener('focus', this.handleGamepadChange);
    document.addEventListener('visibilitychange', this.handleGamepadChange);
    window.addEventListener('pointerdown', this.handleGamepadChange);
    window.addEventListener('keydown', this.handleGamepadChange);

    const loop = () => {
      this.pollNow(false);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
    this.pollTimerId = window.setInterval(() => this.pollNow(false), 400);
  }

  destroy(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('gamepadconnected', this.handleGamepadChange);
    window.removeEventListener('gamepaddisconnected', this.handleGamepadChange);
    window.removeEventListener('focus', this.handleGamepadChange);
    document.removeEventListener('visibilitychange', this.handleGamepadChange);
    window.removeEventListener('pointerdown', this.handleGamepadChange);
    window.removeEventListener('keydown', this.handleGamepadChange);
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.pollTimerId !== null) {
      window.clearInterval(this.pollTimerId);
      this.pollTimerId = null;
    }
  }
}
