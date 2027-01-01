import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPlaySession,
  applySetCustomCover,
  applyToggleFavorite,
  applyToggleGameCollection,
  buildUserMetaEntry,
  removeCollectionFromUserMeta,
  resolveCanonicalMetaTarget,
} from '../src/emulator/userMetaModel.ts';
import type { RomCatalogItem } from '../src/emulator/homebrewRoms.ts';
import type { GameUserMeta } from '../src/emulator/storage.ts';

function makeRom(over: Partial<RomCatalogItem> = {}): RomCatalogItem {
  return {
    id: 'rom-1',
    platform: 'nes',
    title: 'Contra',
    subtitle: 'Contra (USA).nes',
    description: 'Описание',
    coverImage: 'https://img.example/contra.png',
    genre: 'Action',
    players: '1–2',
    mapperName: 'NROM',
    sizeLabel: '128 КБ',
    romBinary: 'AA==',
    addedAt: 1000,
    ...over,
  };
}

test('userMetaModel: resolveCanonicalMetaTarget канонизирует ключ и сохраняет алиас', () => {
  assert.deepEqual(resolveCanonicalMetaTarget('can:nes:contra'), {
    targetKey: 'can:nes:contra',
  });
  const resolved = resolveCanonicalMetaTarget('rom-1', { title: 'Contra', platform: 'nes' });
  assert.equal(resolved.targetKey, 'can:nes:contra');
  assert.equal(resolved.alias, 'rom-1');
  assert.deepEqual(resolveCanonicalMetaTarget('rom-1'), { targetKey: 'rom-1' });
});

test('userMetaModel: applyPlaySession создаёт и обновляет запись с алиасами', () => {
  const rom = makeRom({ sourceKey: 'cache:rom-1', sourceKeys: ['cache:rom-1', 'local:rom-1'] });
  const first = applyPlaySession({}, rom, 5000);
  assert.equal(first.nextItem.gameKey, 'can:nes:contra');
  assert.equal(first.nextItem.playCount, 1);
  assert.equal(first.nextItem.lastPlayedAt, 5000);
  assert.equal(first.nextItem.isFavorite, false);
  assert.equal(first.nextItem.coverUrl, 'https://img.example/contra.png');
  assert.ok(first.nextItem.aliases?.includes('rom-1'));
  assert.ok(first.nextItem.aliases?.includes('cache:rom-1'));
  assert.deepEqual(first.nextMap['can:nes:contra'], first.nextItem);

  const withPrefs: Record<string, GameUserMeta> = {
    'can:nes:contra': {
      ...first.nextItem,
      isFavorite: true,
      collectionIds: ['col-1'],
      customCoverUrl: 'data:image/png;base64,AAAA',
    },
  };
  const second = applyPlaySession(withPrefs, rom, 9000);
  assert.equal(second.nextItem.playCount, 2);
  assert.equal(second.nextItem.lastPlayedAt, 9000);
  assert.equal(second.nextItem.isFavorite, true);
  assert.deepEqual(second.nextItem.collectionIds, ['col-1']);
  assert.equal(second.nextItem.customCoverUrl, 'data:image/png;base64,AAAA');
});

test('userMetaModel: applyToggleFavorite переключает избранное и переносит старый ключ', () => {
  const legacy: GameUserMeta = {
    gameKey: 'legacy-key',
    isFavorite: false,
    collectionIds: ['col-1'],
    lastPlayedAt: 10,
    playCount: 3,
    title: 'Contra',
    platform: 'nes',
    aliases: ['old-alias', 'rom-1'],
  };
  const prev: Record<string, GameUserMeta> = { 'legacy-key': legacy };
  const added = applyToggleFavorite(prev, 'rom-1', {
    title: 'Contra',
    platform: 'nes',
    genre: 'Action',
  });
  assert.equal(added.isFavorite, true);
  assert.equal(added.nextItem.gameKey, 'can:nes:contra');
  assert.deepEqual(added.nextItem.collectionIds, ['col-1']);
  assert.equal(added.nextItem.playCount, 3);
  assert.ok(added.nextItem.aliases?.includes('old-alias'));
  assert.ok(added.nextItem.aliases?.includes('legacy-key'));
  assert.equal(added.nextMap['legacy-key'], undefined);
  assert.equal(added.nextMap['can:nes:contra'], added.nextItem);

  const removed = applyToggleFavorite(added.nextMap, 'can:nes:contra', {});
  assert.equal(removed.isFavorite, false);
  assert.equal(removed.nextItem.isFavorite, false);
  assert.equal(removed.nextMap['can:nes:contra'].isFavorite, false);
});

test('userMetaModel: applyToggleGameCollection добавляет и убирает коллекцию', () => {
  const added = applyToggleGameCollection({}, 'rom-1', 'col-1', {
    title: 'Contra',
    platform: 'nes',
  });
  assert.equal(added.added, true);
  assert.deepEqual(added.nextItem.collectionIds, ['col-1']);

  const addedSecond = applyToggleGameCollection(added.nextMap, 'can:nes:contra', 'col-2', {
    title: 'Contra',
    platform: 'nes',
  });
  assert.equal(addedSecond.added, true);
  assert.deepEqual(addedSecond.nextItem.collectionIds, ['col-1', 'col-2']);

  const removed = applyToggleGameCollection(addedSecond.nextMap, 'can:nes:contra', 'col-1', {
    title: 'Contra',
    platform: 'nes',
  });
  assert.equal(removed.added, false);
  assert.deepEqual(removed.nextItem.collectionIds, ['col-2']);
});

test('userMetaModel: applySetCustomCover назначает и сбрасывает постер', () => {
  const set = applySetCustomCover({}, 'rom-1', { title: 'Contra', platform: 'nes' }, 'data:image/png;base64,AAAA');
  assert.equal(set.nextItem.customCoverUrl, 'data:image/png;base64,AAAA');

  const kept = applyToggleFavorite(set.nextMap, 'can:nes:contra', {
    title: 'Contra',
    platform: 'nes',
  });
  assert.equal(kept.nextItem.customCoverUrl, 'data:image/png;base64,AAAA');

  const cleared = applySetCustomCover(kept.nextMap, 'can:nes:contra', { title: 'Contra', platform: 'nes' }, null);
  assert.equal(cleared.nextItem.customCoverUrl, undefined);
  assert.equal(cleared.nextItem.isFavorite, true);
});

test('userMetaModel: removeCollectionFromUserMeta чистит коллекцию во всех записях', () => {
  const meta: Record<string, GameUserMeta> = {
    'can:nes:contra': {
      gameKey: 'can:nes:contra',
      isFavorite: true,
      collectionIds: ['col-1', 'col-2'],
      lastPlayedAt: 1,
      playCount: 1,
    },
    'can:nes:mario': {
      gameKey: 'can:nes:mario',
      isFavorite: false,
      collectionIds: ['col-2'],
      lastPlayedAt: 2,
      playCount: 2,
    },
  };
  const { nextMap, updated } = removeCollectionFromUserMeta(meta, 'col-2');
  assert.equal(updated.length, 2);
  assert.deepEqual(nextMap['can:nes:contra'].collectionIds, ['col-1']);
  assert.deepEqual(nextMap['can:nes:mario'].collectionIds, []);
  assert.equal(nextMap['can:nes:contra'].isFavorite, true);
});

test('userMetaModel: buildUserMetaEntry сохраняет существующие поля и дополняет данными', () => {
  const existing: GameUserMeta = {
    gameKey: 'can:nes:contra',
    isFavorite: true,
    collectionIds: ['col-1'],
    lastPlayedAt: 5,
    playCount: 2,
    title: 'Contra',
    platform: 'nes',
    genre: 'Action',
    coverUrl: 'https://img.example/old.png',
  };
  const next = buildUserMetaEntry(existing, 'can:nes:contra', undefined, {
    title: 'Contra',
    platform: 'nes',
    coverUrl: 'https://img.example/new.png',
  });
  assert.equal(next.isFavorite, true);
  assert.deepEqual(next.collectionIds, ['col-1']);
  assert.equal(next.lastPlayedAt, 5);
  assert.equal(next.playCount, 2);
  assert.equal(next.coverUrl, 'https://img.example/new.png');
  assert.equal(next.aliases, undefined);
});
