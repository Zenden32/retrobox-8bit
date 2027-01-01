import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBrowserCatalogResult,
  buildClientUnifiedPool,
  buildRecentSavedRoms,
  buildSavedCatalogResult,
  buildSavedGenreList,
  estimateRomSizeKb,
  formatShortPlayedAt,
  getRomMetaKey,
  normalizeServerUnifiedItem,
  safeJson,
  toRomVariantOption,
} from '../src/components/library/libraryModel.ts';
import type { CatalogVariantRef } from '../src/emulator/catalogIdentity.ts';
import type { RomCatalogItem } from '../src/emulator/homebrewRoms.ts';
import type { BrowserIndexedGame } from '../src/emulator/networkShareClient.ts';
import type { GameUserMeta, StoredNetworkGame } from '../src/emulator/storage.ts';

function makeRom(over: Partial<RomCatalogItem> = {}): RomCatalogItem {
  return {
    id: 'r1',
    platform: 'nes',
    title: 'Contra',
    subtitle: 'Contra (USA).nes',
    description: 'Классический экшен с двухствольным героем.',
    coverImage: 'https://img.example/contra.png',
    screenshots: ['https://img.example/contra-1.png'],
    genre: 'Action',
    players: '1–2 игрока',
    mapperName: 'UNROM',
    sizeLabel: '128 КБ',
    romBinary: '',
    addedAt: 1,
    ...over,
  };
}

function makeBrowserGame(over: Partial<BrowserIndexedGame> = {}): BrowserIndexedGame {
  const file = new File([new Uint8Array(2048)], 'Contra (USA).nes');
  return {
    id: 'b1',
    fileName: 'Contra (USA).nes',
    relativePath: 'nes/Contra (USA).nes',
    subfolder: 'nes',
    title: 'Contra',
    canonicalKey: '',
    platform: 'nes',
    platformLabel: 'NES / Денди',
    sizeKb: 2,
    file,
    ...over,
  };
}

function makeNetGame(over: Partial<StoredNetworkGame> = {}): StoredNetworkGame {
  return {
    id: 'n1',
    shareId: 'share-1',
    fileUrl: 'http://192.168.1.1:8089/roms/roms/nes/Contra (USA).nes',
    relativePath: 'roms/nes/Contra (USA).nes',
    subfolder: 'nes',
    fileName: 'Contra (USA).nes',
    title: 'Contra',
    searchTitle: 'contra',
    canonicalKey: '',
    platform: 'nes',
    platformLabel: 'NES / Денди',
    sizeKb: 128,
    ext: 'nes',
    coverUrl: 'https://img.example/net-contra.png',
    screenshots: [],
    description: 'Сетевая версия',
    developer: 'Konami',
    year: '1988',
    genre: 'Action',
    players: '1–2 игрока',
    metaStatus: 'basic',
    clientSide: true,
    ...over,
  };
}

function makeMeta(over: Partial<GameUserMeta> = {}): GameUserMeta {
  return {
    gameKey: 'nes:contra',
    isFavorite: false,
    collectionIds: [],
    lastPlayedAt: 0,
    playCount: 0,
    ...over,
  };
}

test('estimateRomSizeKb: размер из байтов, из подписи и запасное значение', () => {
  assert.equal(estimateRomSizeKb({ romBinary: 'x'.repeat(2048), sizeLabel: '' }), 2);
  assert.equal(estimateRomSizeKb({ romBinary: '', sizeLabel: '128 КБ' }), 128);
  assert.equal(estimateRomSizeKb({ romBinary: '', sizeLabel: '1,5 МБ' }), 2);
  assert.equal(estimateRomSizeKb({ romBinary: '', sizeLabel: '' }), 64);
});

test('formatShortPlayedAt возвращает непустую строку для валидной метки времени', () => {
  const formatted = formatShortPlayedAt(Date.UTC(2026, 11, 31, 12, 30));
  assert.equal(typeof formatted, 'string');
  assert.ok(formatted.length > 0);
});

test('getRomMetaKey возвращает стабильный ключ для игры', () => {
  const rom = makeRom();
  const key = getRomMetaKey(rom);
  assert.equal(typeof key, 'string');
  assert.ok(key.length > 0);
  assert.equal(key, getRomMetaKey(rom));
});

test('normalizeServerUnifiedItem: подписи источника, варианты и связь с кэшем', () => {
  const raw = {
    id: 'loc-1',
    sourceOrigin: 'local' as const,
    sourceId: 'folder-1',
    sourceLabel: 'D:\\Roms',
    relativePath: 'nes/Contra (USA).nes',
    subfolder: 'nes',
    fileName: 'Contra (USA).nes',
    title: 'Contra',
    platform: 'nes' as const,
    platformLabel: 'NES / Денди',
    sizeKb: 128,
    coverUrl: null,
    screenshots: [],
    description: '',
    developer: '',
    year: '',
    genre: '',
    players: '',
    metaStatus: 'basic' as const,
    filePath: 'D:\\Roms\\nes\\Contra (USA).nes',
  };
  const withoutCache = normalizeServerUnifiedItem(raw, []);
  assert.equal(withoutCache.sourceLabel, 'Папка на ПК · D:\\Roms');
  assert.equal(withoutCache.sizeLabel, '128 КБ');
  assert.equal(withoutCache.isCached, false);
  assert.equal(withoutCache.variants?.length, 1);
  assert.equal(withoutCache.sourceKey, 'local:loc-1');

  const cached = makeRom({ id: 'r-cache', coverImage: 'https://img.example/cached.png' });
  const withCache = normalizeServerUnifiedItem(raw, [cached]);
  assert.equal(withCache.isCached, true);
  assert.equal(withCache.cachedRom?.id, 'r-cache');
  assert.equal(withCache.coverUrl, 'https://img.example/cached.png');

  const net = normalizeServerUnifiedItem(
    { ...raw, id: 'net-1', sourceOrigin: 'network', sourceLabel: 'USB-диск роутера' },
    []
  );
  assert.equal(net.sourceLabel, 'Диск · USB-диск роутера');
  assert.equal(net.sourceKey, 'net:net-1');
});

test('toRomVariantOption переносит поля и помечает наличие в кэше', () => {
  const cached = makeRom({ id: 'cache-1', crc32: 'ABCD1234' });
  const baseVariant: CatalogVariantRef = {
    id: 'cache-1',
    label: 'Contra (USA).nes',
    sizeLabel: '128 КБ',
    group: 'Кэш',
    isRussian: false,
    sourceType: 'cache',
    crc32: 'ABCD1234',
  };
  const cacheOption = toRomVariantOption(baseVariant, [cached]);
  assert.equal(cacheOption.id, 'cache-1');
  assert.equal(cacheOption.isCached, true);
  assert.equal(cacheOption.group, 'Кэш');

  const remoteVariant: CatalogVariantRef = {
    id: 'emu-1',
    label: 'Contra (RUS).nes',
    sizeLabel: '128 КБ',
    group: 'Emu-Land',
    isRussian: true,
    sourceType: 'emuland',
    crc32: 'ABCD1234',
    emulandPath: '/nes/contra',
  };
  const remoteOption = toRomVariantOption(remoteVariant, [cached]);
  assert.equal(remoteOption.isCached, true);
  assert.equal(remoteOption.isRussian, true);
  assert.equal(remoteOption.emulandPath, '/nes/contra');
});

test('buildSavedGenreList считает жанры и сортирует по убыванию', () => {
  const list = buildSavedGenreList([
    makeRom({ id: '1', genre: 'Action' }),
    makeRom({ id: '2', genre: 'Action' }),
    makeRom({ id: '3', genre: 'RPG' }),
    makeRom({ id: '4', genre: '' }),
  ]);
  assert.deepEqual(list, [
    { name: 'Action', count: 2 },
    { name: 'RPG', count: 1 },
  ]);
});

test('buildRecentSavedRoms отбирает недавние игры и сортирует по времени запуска', () => {
  const old = makeRom({ id: 'old', title: 'Old Game' });
  const fresh = makeRom({ id: 'fresh', title: 'Fresh Game' });
  const never = makeRom({ id: 'never', title: 'Never Game' });
  const userMeta: Record<string, GameUserMeta> = {
    [getRomMetaKey(old)]: makeMeta({ lastPlayedAt: 100 }),
    [getRomMetaKey(fresh)]: makeMeta({ lastPlayedAt: 500 }),
    [getRomMetaKey(never)]: makeMeta({ lastPlayedAt: 0 }),
  };
  const recent = buildRecentSavedRoms([old, fresh, never], userMeta);
  assert.deepEqual(recent.map((x) => x.rom.id), ['fresh', 'old']);
});

test('buildClientUnifiedPool собирает кэш, папку устройства и сетевые игры с фильтрами', () => {
  const rom = makeRom();
  const bg = makeBrowserGame({ canonicalKey: 'can-contra' });
  const net = makeNetGame({ canonicalKey: 'can-contra' });
  const shareLabels = new Map<string, string>([['share-1', 'USB-диск роутера']]);

  const all = buildClientUnifiedPool({
    allSourceFilter: 'all',
    browserFolderLabel: 'Папка игр',
    browserGames: [bg],
    clientNetGames: [net],
    clientNetShareLabels: shareLabels,
    roms: [rom],
    selectedClientShare: null,
  });
  assert.equal(all.length, 3);
  assert.deepEqual(all.map((x) => x.sourceOrigin), ['cache', 'browser', 'network']);
  assert.equal(all[1].sourceLabel, 'Папка на устройстве · Папка игр');
  assert.equal(all[2].sourceLabel, 'USB-диск роутера');

  const onlyCache = buildClientUnifiedPool({
    allSourceFilter: 'cache',
    browserFolderLabel: '',
    browserGames: [bg],
    clientNetGames: [net],
    clientNetShareLabels: shareLabels,
    roms: [rom],
    selectedClientShare: null,
  });
  assert.equal(onlyCache.length, 1);
  assert.equal(onlyCache[0].sourceOrigin, 'cache');

  const otherShare = buildClientUnifiedPool({
    allSourceFilter: 'network',
    browserFolderLabel: '',
    browserGames: [],
    clientNetGames: [net],
    clientNetShareLabels: shareLabels,
    roms: [],
    selectedClientShare: { id: 'another-share', label: 'Другой диск' },
  });
  assert.equal(otherShare.length, 0);
});

test('buildSavedCatalogResult фильтрует по поиску, платформе и убирает дубликаты', () => {
  const contraUsa = makeRom({ id: 'c1', title: 'Contra', subtitle: 'Contra (USA).nes', platform: 'nes' });
  const contraRus = makeRom({ id: 'c2', title: 'Contra', subtitle: 'Contra (RUS).nes', platform: 'nes' });
  const sonic = makeRom({ id: 's1', title: 'Sonic', subtitle: 'Sonic (USA).md', platform: 'md', genre: 'Platform' });

  const deduped = buildSavedCatalogResult({
    activeRomId: 'c1',
    filterLookupKeys: new Set(),
    listFilter: 'all',
    roms: [contraUsa, contraRus, sonic],
    savedGenre: 'all',
    savedHideDuplicates: true,
    savedPage: 1,
    savedPlatform: 'all',
    savedQuery: '',
    savedSort: 'default',
    userMeta: {},
  });
  assert.equal(deduped.total, 2);
  assert.equal(deduped.items.find((x) => x.title === 'Contra')?.duplicateCount, 2);
  assert.equal(deduped.platformCounts.nes, 1);
  assert.equal(deduped.platformCounts.md, 1);

  const allVersions = buildSavedCatalogResult({
    activeRomId: null,
    filterLookupKeys: new Set(),
    listFilter: 'all',
    roms: [contraUsa, contraRus, sonic],
    savedGenre: 'all',
    savedHideDuplicates: false,
    savedPage: 1,
    savedPlatform: 'all',
    savedQuery: '',
    savedSort: 'default',
    userMeta: {},
  });
  assert.equal(allVersions.total, 3);

  const search = buildSavedCatalogResult({
    activeRomId: null,
    filterLookupKeys: new Set(),
    listFilter: 'all',
    roms: [contraUsa, contraRus, sonic],
    savedGenre: 'all',
    savedHideDuplicates: true,
    savedPage: 1,
    savedPlatform: 'all',
    savedQuery: 'sonic',
    savedSort: 'default',
    userMeta: {},
  });
  assert.equal(search.total, 1);
  assert.equal(search.items[0].title, 'Sonic');

  const onlyMd = buildSavedCatalogResult({
    activeRomId: null,
    filterLookupKeys: new Set(),
    listFilter: 'all',
    roms: [contraUsa, sonic],
    savedGenre: 'all',
    savedHideDuplicates: true,
    savedPage: 1,
    savedPlatform: 'md',
    savedQuery: '',
    savedSort: 'default',
    userMeta: {},
  });
  assert.equal(onlyMd.total, 1);
  assert.equal(onlyMd.rawTotal, 1);
});

test('buildSavedCatalogResult учитывает избранное и пагинацию по 24 игры', () => {
  const roms = Array.from({ length: 30 }, (_, i) =>
    makeRom({ id: `g${i}`, title: `Game ${String(i).padStart(2, '0')}`, subtitle: `game-${i}.nes` })
  );
  const fav = roms[0];
  const filtered = buildSavedCatalogResult({
    activeRomId: null,
    filterLookupKeys: new Set([fav.id]),
    listFilter: 'favorites',
    roms,
    savedGenre: 'all',
    savedHideDuplicates: true,
    savedPage: 1,
    savedPlatform: 'all',
    savedQuery: '',
    savedSort: 'title_asc',
    userMeta: {},
  });
  assert.equal(filtered.total, 1);
  assert.equal(filtered.items[0].id, fav.id);

  const page2 = buildSavedCatalogResult({
    activeRomId: null,
    filterLookupKeys: new Set(),
    listFilter: 'all',
    roms,
    savedGenre: 'all',
    savedHideDuplicates: true,
    savedPage: 2,
    savedPlatform: 'all',
    savedQuery: '',
    savedSort: 'title_asc',
    userMeta: {},
  });
  assert.equal(page2.total, 30);
  assert.equal(page2.totalPages, 2);
  assert.equal(page2.items.length, 6);
});

test('buildBrowserCatalogResult ищет по папке и платформе и считает страницы', () => {
  const games = [
    makeBrowserGame({ id: 'b1', title: 'Contra', fileName: 'Contra (USA).nes', subfolder: 'nes' }),
    makeBrowserGame({
      id: 'b2',
      title: 'Sonic',
      fileName: 'Sonic.md',
      subfolder: 'md',
      platform: 'md',
      platformLabel: 'Sega MD',
    }),
  ];
  const result = buildBrowserCatalogResult({
    browserFolderLabel: 'Флешка',
    browserGames: games,
    browserHideDuplicates: true,
    browserPage: 1,
    browserPlatform: 'all',
    browserQuery: 'md',
    browserSort: 'default',
    filterLookupKeys: new Set(),
    listFilter: 'all',
    roms: [],
    userMeta: {},
  });
  assert.equal(result.total, 1);
  assert.equal(result.items[0].title, 'Sonic');
  assert.equal(result.platformCounts.md, 1);

  const onlyNes = buildBrowserCatalogResult({
    browserFolderLabel: 'Флешка',
    browserGames: games,
    browserHideDuplicates: true,
    browserPage: 5,
    browserPlatform: 'nes',
    browserQuery: '',
    browserSort: 'title_asc',
    filterLookupKeys: new Set(),
    listFilter: 'all',
    roms: [],
    userMeta: {},
  });
  assert.equal(onlyNes.total, 1);
  assert.equal(onlyNes.safePage, 1);
  assert.equal(onlyNes.rawTotal, 1);
});

test('safeJson возвращает null для не-JSON и битого JSON', async () => {
  const ok = await safeJson<{ a: number }>(
    new Response(JSON.stringify({ a: 1 }), { headers: { 'Content-Type': 'application/json' } })
  );
  assert.deepEqual(ok, { a: 1 });

  const html = await safeJson(new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }));
  assert.equal(html, null);

  const broken = await safeJson(
    new Response('{oops', { headers: { 'Content-Type': 'application/json' } })
  );
  assert.equal(broken, null);
});
