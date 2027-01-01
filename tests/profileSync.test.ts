import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PROFILE_SYNC_VERSION,
  buildProfileSnapshot,
  mergeProfileSnapshots,
  parseProfileSnapshot,
  serializeProfileSnapshot,
} from '../src/emulator/profileSync.ts';
import { DEFAULT_PREFS } from '../src/emulator/preferences.ts';
import type {
  BatterySramRecord,
  CapturedScreenshot,
  GameUserMeta,
  SaveStateSlot,
  StoredRomCheats,
  UserCollection,
} from '../src/emulator/storage.ts';

function makeMeta(over: Partial<GameUserMeta> = {}): GameUserMeta {
  return {
    gameKey: 'can:nes:contra',
    isFavorite: false,
    collectionIds: [],
    lastPlayedAt: 100,
    playCount: 1,
    title: 'Contra',
    platform: 'nes',
    genre: 'Action',
    coverUrl: 'https://img.example/contra.png',
    ...over,
  };
}

test('profileSync: сборка, сериализация и разбор снапшота (round-trip)', () => {
  const collections: UserCollection[] = [{ id: 'c1', name: 'Кооп', createdAt: 10 }];
  const screenshots: CapturedScreenshot[] = [
    {
      id: 's1',
      romId: 'r1',
      gameKey: 'can:nes:contra',
      title: 'Contra',
      platform: 'nes',
      createdAt: 50,
      dataUrl: 'data:image/png;base64,AAAA',
    },
  ];
  const saveStates: SaveStateSlot[] = [
    {
      key: 'r1:slot:1',
      romId: 'r1',
      slotIndex: 1,
      updatedAt: 70,
      screenshotDataUrl: 'data:image/png;base64,BBBB',
      consoleRegion: 'dendy',
      stateJson: { level: 2 },
    },
  ];
  const sram: BatterySramRecord[] = [{ romId: 'r1', data: [1, 2, 3], updatedAt: 80 }];
  const cheats: StoredRomCheats[] = [
    {
      romId: 'r1',
      cheats: [{ id: 'ch1', code: '00FF:01', label: 'Бессмертие', enabled: true }],
      updatedAt: 90,
    },
  ];
  const snapshot = buildProfileSnapshot({
    exportedAt: 123456,
    deviceId: 'pc-1',
    prefs: { ...DEFAULT_PREFS, volume: 0.4 },
    userMeta: { 'can:nes:contra': makeMeta({ isFavorite: true, collectionIds: ['c1'] }) },
    collections,
    screenshots,
    saveStates,
    sram,
    cheats,
  });
  assert.equal(snapshot.version, PROFILE_SYNC_VERSION);
  assert.equal(snapshot.exportedAt, 123456);
  assert.equal(snapshot.deviceId, 'pc-1');

  const parsed = parseProfileSnapshot(serializeProfileSnapshot(snapshot));
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.snapshot, snapshot);
});

test('profileSync: parseProfileSnapshot отклоняет повреждённые данные', () => {
  const notJson = parseProfileSnapshot('{oops');
  assert.equal(notJson.ok, false);
  if (!notJson.ok) assert.ok(notJson.error.length > 0);

  const array = parseProfileSnapshot('[]');
  assert.equal(array.ok, false);

  const future = parseProfileSnapshot(JSON.stringify({ version: PROFILE_SYNC_VERSION + 1 }));
  assert.equal(future.ok, false);
  if (!future.ok) assert.ok(future.error.includes('более новой'));

  const badMeta = parseProfileSnapshot(JSON.stringify({ version: 1, userMeta: [] }));
  assert.equal(badMeta.ok, false);

  const badCollections = parseProfileSnapshot(JSON.stringify({ version: 1, collections: 'nope' }));
  assert.equal(badCollections.ok, false);

  const badShots = parseProfileSnapshot(JSON.stringify({ version: 1, screenshots: {} }));
  assert.equal(badShots.ok, false);

  const badStates = parseProfileSnapshot(JSON.stringify({ version: 1, saveStates: {} }));
  assert.equal(badStates.ok, false);

  const badSram = parseProfileSnapshot(JSON.stringify({ version: 1, sram: {} }));
  assert.equal(badSram.ok, false);

  const badCheats = parseProfileSnapshot(JSON.stringify({ version: 1, cheats: {} }));
  assert.equal(badCheats.ok, false);

  const minimal = parseProfileSnapshot('{}');
  assert.equal(minimal.ok, true);
  if (!minimal.ok) return;
  assert.equal(minimal.snapshot.version, PROFILE_SYNC_VERSION);
  assert.deepEqual(minimal.snapshot.userMeta, {});
  assert.deepEqual(minimal.snapshot.collections, []);
  assert.deepEqual(minimal.snapshot.screenshots, []);
  assert.deepEqual(minimal.snapshot.saveStates, []);
  assert.deepEqual(minimal.snapshot.sram, []);
  assert.deepEqual(minimal.snapshot.cheats, []);
});

test('profileSync: parseProfileSnapshot нормализует записи и отбрасывает неполные', () => {
  const parsed = parseProfileSnapshot({
    version: 1,
    userMeta: {
      'legacy-key': {
        isFavorite: 1,
        collectionIds: ['c1', 'c1', 42],
        lastPlayedAt: 'bad',
        playCount: 3,
        aliases: ['a1', 'a1', ''],
      },
      broken: null,
    },
    collections: [
      { id: 'c1', name: 'Кооп', createdAt: 10 },
      { id: 'c2', name: '', createdAt: 20 },
      { name: 'без id' },
    ],
    screenshots: [
      { id: 's1', romId: 'r1', title: 'T', platform: 'nes', createdAt: 1, dataUrl: 'data:x' },
      { id: 's2', romId: 'r1', dataUrl: '' },
    ],
    saveStates: [
      { romId: 'r1', slotIndex: 2, updatedAt: 5, stateJson: { a: 1 } },
      { romId: 'r1', slotIndex: 'x' },
    ],
    sram: [
      { romId: 'r1', data: [1, 'bad', 2], updatedAt: 5 },
      { romId: '', data: [1] },
    ],
    cheats: [
      { romId: 'r1', updatedAt: 5, cheats: [{ code: '00FF:01', label: 'X', enabled: true }, { code: '' }] },
      { romId: 'r2', cheats: 'bad' },
    ],
  });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const snap = parsed.snapshot;
  assert.equal(snap.userMeta['legacy-key'].gameKey, 'legacy-key');
  assert.equal(snap.userMeta['legacy-key'].isFavorite, true);
  assert.deepEqual(snap.userMeta['legacy-key'].collectionIds, ['c1']);
  assert.equal(snap.userMeta['legacy-key'].lastPlayedAt, 0);
  assert.deepEqual(snap.userMeta['legacy-key'].aliases, ['a1']);
  assert.equal(snap.userMeta.broken, undefined);
  assert.deepEqual(
    snap.collections.map((c) => c.id),
    ['c1', 'c2']
  );
  assert.equal(snap.collections[1].name, 'c2');
  assert.deepEqual(
    snap.screenshots.map((s) => s.id),
    ['s1']
  );
  assert.equal(snap.saveStates.length, 1);
  assert.equal(snap.saveStates[0].key, 'r1:slot:2');
  assert.deepEqual(snap.sram[0].data, [1, 2]);
  assert.equal(snap.cheats.length, 2);
  assert.equal(snap.cheats[0].cheats.length, 1);
  assert.equal(snap.cheats[1].cheats.length, 0);
});

test('profileSync: mergeProfileSnapshots объединяет метаданные, коллекции и медиа', () => {
  const local = buildProfileSnapshot({
    exportedAt: 100,
    deviceId: 'pc',
    prefs: { ...DEFAULT_PREFS, volume: 0.3 },
    userMeta: {
      'can:nes:contra': makeMeta({
        isFavorite: true,
        collectionIds: ['c1'],
        playCount: 3,
        lastPlayedAt: 100,
        customCoverUrl: 'data:local-poster',
        aliases: ['old-a'],
      }),
    },
    collections: [
      { id: 'c1', name: 'Кооп', createdAt: 10 },
      { id: 'c2', name: 'Моё', createdAt: 20 },
    ],
    screenshots: [
      { id: 's1', romId: 'r1', title: 'A', platform: 'nes', createdAt: 10, dataUrl: 'data:local' },
    ],
    saveStates: [
      {
        key: 'r1:slot:1',
        romId: 'r1',
        slotIndex: 1,
        updatedAt: 10,
        screenshotDataUrl: '',
        consoleRegion: 'dendy',
        stateJson: { level: 1 },
      },
    ],
    sram: [{ romId: 'r1', data: [1], updatedAt: 10 }],
    cheats: [{ romId: 'r1', cheats: [], updatedAt: 10 }],
  });

  const remote = buildProfileSnapshot({
    exportedAt: 200,
    deviceId: 'tv',
    prefs: { ...DEFAULT_PREFS, volume: 0.9 },
    userMeta: {
      'can:nes:contra': makeMeta({
        isFavorite: false,
        collectionIds: ['c3'],
        playCount: 5,
        lastPlayedAt: 200,
        coverUrl: 'https://img.example/new.png',
        aliases: ['new-a'],
      }),
      'can:nes:mario': makeMeta({
        gameKey: 'can:nes:mario',
        title: 'Mario',
        isFavorite: true,
      }),
    },
    collections: [
      { id: 'c1', name: 'Другое имя', createdAt: 5 },
      { id: 'c3', name: 'Новая', createdAt: 30 },
    ],
    screenshots: [
      { id: 's1', romId: 'r1', title: 'A', platform: 'nes', createdAt: 20, dataUrl: 'data:remote' },
      { id: 's2', romId: 'r2', title: 'B', platform: 'nes', createdAt: 30, dataUrl: 'data:s2' },
    ],
    saveStates: [
      {
        key: 'r1:slot:1',
        romId: 'r1',
        slotIndex: 1,
        updatedAt: 50,
        screenshotDataUrl: '',
        consoleRegion: 'dendy',
        stateJson: { level: 5 },
      },
    ],
    sram: [{ romId: 'r1', data: [9], updatedAt: 50 }],
    cheats: [{ romId: 'r1', cheats: [], updatedAt: 50 }],
  });

  const { snapshot, stats } = mergeProfileSnapshots(local, remote);
  assert.equal(stats.metaAdded, 1);
  assert.equal(stats.metaUpdated, 1);
  assert.equal(stats.collectionsAdded, 1);
  assert.equal(stats.screenshotsAdded, 1);
  assert.equal(stats.saveStatesUpdated, 1);
  assert.equal(stats.sramUpdated, 1);
  assert.equal(stats.cheatsUpdated, 1);

  const contra = snapshot.userMeta['can:nes:contra'];
  assert.equal(contra.isFavorite, true);
  assert.equal(contra.playCount, 5);
  assert.equal(contra.lastPlayedAt, 200);
  assert.deepEqual(contra.collectionIds, ['c1', 'c3']);
  assert.equal(contra.customCoverUrl, 'data:local-poster');
  assert.equal(contra.coverUrl, 'https://img.example/new.png');
  assert.deepEqual(contra.aliases, ['old-a', 'new-a']);
  assert.equal(snapshot.userMeta['can:nes:mario'].isFavorite, true);

  assert.deepEqual(
    snapshot.collections.map((c) => c.id),
    ['c1', 'c2', 'c3']
  );
  assert.equal(snapshot.collections[0].name, 'Кооп');

  assert.equal(snapshot.screenshots[0].id, 's2');
  assert.equal(snapshot.screenshots.find((s) => s.id === 's1')?.dataUrl, 'data:local');
  assert.deepEqual(snapshot.saveStates[0].stateJson, { level: 5 });
  assert.deepEqual(snapshot.sram[0].data, [9]);
  assert.equal(snapshot.cheats[0].updatedAt, 50);
  assert.equal(snapshot.prefs?.volume, 0.3);
  assert.equal(snapshot.exportedAt, 200);
});

test('profileSync: слияние идемпотентно и перенимает prefs при их отсутствии локально', () => {
  const base = buildProfileSnapshot({
    exportedAt: 10,
    userMeta: {
      'can:nes:contra': makeMeta({ isFavorite: true, collectionIds: ['c1'], aliases: ['a'] }),
    },
    collections: [{ id: 'c1', name: 'Кооп', createdAt: 10 }],
  });
  const same = mergeProfileSnapshots(base, base);
  assert.deepEqual(same.snapshot.userMeta, base.userMeta);
  assert.deepEqual(same.snapshot.collections, base.collections);
  assert.equal(same.stats.metaAdded, 0);
  assert.equal(same.stats.metaUpdated, 1);

  const noPrefs = buildProfileSnapshot({ userMeta: {}, collections: [] });
  const withRemotePrefs = mergeProfileSnapshots(noPrefs, {
    ...base,
    prefs: { ...DEFAULT_PREFS, volume: 0.55 },
  });
  assert.equal(withRemotePrefs.snapshot.prefs?.volume, 0.55);
});
