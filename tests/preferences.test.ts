import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_PREFS,
  PREFS_STORAGE_KEY,
  loadSavedPrefs,
  normalizeSavedPrefs,
  resolveVirtualSkinForPlatform,
  savePrefs,
} from '../src/emulator/preferences.ts';
import { DEFAULT_GRAPHICS_MODEL } from '../src/emulator/graphicsModel.ts';

function makeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    dump: () => data,
  };
}

test('preferences: значения по умолчанию без сохранённых настроек', () => {
  assert.deepEqual(loadSavedPrefs(makeStorage()), DEFAULT_PREFS);
  assert.deepEqual(loadSavedPrefs(null), DEFAULT_PREFS);
  assert.deepEqual(loadSavedPrefs(), DEFAULT_PREFS);
});

test('preferences: битый JSON, null и массив дают настройки по умолчанию', () => {
  assert.deepEqual(loadSavedPrefs(makeStorage({ [PREFS_STORAGE_KEY]: '{broken' })), DEFAULT_PREFS);
  assert.deepEqual(loadSavedPrefs(makeStorage({ [PREFS_STORAGE_KEY]: 'null' })), DEFAULT_PREFS);
  assert.deepEqual(loadSavedPrefs(makeStorage({ [PREFS_STORAGE_KEY]: '[]' })), DEFAULT_PREFS);
  assert.deepEqual(normalizeSavedPrefs('строка'), DEFAULT_PREFS);
});

test('preferences: частичное сохранение дополняется и нормализуется', () => {
  const saved = loadSavedPrefs(
    makeStorage({
      [PREFS_STORAGE_KEY]: JSON.stringify({
        region: 'nes_pal',
        muted: true,
        volume: 0.4,
        touchLayout: 'side',
        overlayOpacity: 2,
        graphicsModel: { preset: 'crt_trinitron', enabled: true, scanlines: 0.3 },
      }),
    })
  );
  assert.equal(saved.region, 'nes_pal');
  assert.equal(saved.muted, true);
  assert.equal(saved.volume, 0.4);
  assert.equal(saved.filter, DEFAULT_PREFS.filter);
  assert.equal(saved.touchLayout, 'side');
  assert.equal(saved.overlayOpacity, 0.95);
  assert.deepEqual(saved.graphicsModel, {
    ...DEFAULT_GRAPHICS_MODEL,
    preset: 'crt_trinitron',
    enabled: true,
    scanlines: 0.3,
  });

  const clamped = normalizeSavedPrefs({
    touchLayout: 'unknown',
    overlayOpacity: 0.05,
    graphicsModel: null,
  });
  assert.equal(clamped.touchLayout, DEFAULT_PREFS.touchLayout);
  assert.equal(clamped.overlayOpacity, 0.25);
  assert.deepEqual(clamped.graphicsModel, DEFAULT_GRAPHICS_MODEL);
});

test('preferences: savePrefs сохраняет настройки и читается обратно', () => {
  const storage = makeStorage();
  const custom = {
    ...DEFAULT_PREFS,
    region: 'nes_ntsc' as const,
    volume: 0.3,
    graphicsModel: { ...DEFAULT_GRAPHICS_MODEL, enabled: true, preset: 'pixel_crisp' as const },
  };
  savePrefs(custom, storage);
  const raw = storage.dump().get(PREFS_STORAGE_KEY);
  assert.ok(raw);
  assert.deepEqual(JSON.parse(raw), custom);
  assert.deepEqual(loadSavedPrefs(storage), custom);
});

test('preferences: ошибки localStorage не ломают загрузку и сохранение', () => {
  const failingGet = {
    getItem: () => {
      throw new Error('storage disabled');
    },
  };
  const failingSet = {
    setItem: () => {
      throw new Error('quota exceeded');
    },
  };
  assert.deepEqual(loadSavedPrefs(failingGet), DEFAULT_PREFS);
  assert.doesNotThrow(() => savePrefs(DEFAULT_PREFS, failingSet));
});

test('preferences: resolveVirtualSkinForPlatform подбирает скин под платформу', () => {
  assert.equal(resolveVirtualSkinForPlatform('md'), 'sega');
  assert.equal(resolveVirtualSkinForPlatform('sms'), 'sms');
  assert.equal(resolveVirtualSkinForPlatform('snes'), 'snes');
  assert.equal(resolveVirtualSkinForPlatform('gba'), 'gba');
  assert.equal(resolveVirtualSkinForPlatform('gb'), 'nintendo');
  assert.equal(resolveVirtualSkinForPlatform('gbc'), 'nintendo');
  assert.equal(resolveVirtualSkinForPlatform('nes'), 'dendy');
  assert.equal(resolveVirtualSkinForPlatform(undefined), 'dendy');
});
