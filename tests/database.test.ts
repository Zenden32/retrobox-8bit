import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildUnifiedStaticCatalogItems,
  detectClientPlatformFromText,
  enrichParsedEntry,
  expandClientQuery,
  finalizeStaticEntries,
  isGenericDescription,
  matchEntriesWithRouterDisksAndCache,
  parseDatTextClient,
  rankNonCuratedEntry,
  resolveArchiveOrgRomUrlClient,
  resolveClientMaybeRelativeUrl,
  safeJson,
  searchClientArchiveOrg,
  stripLeadingArticle,
  matchesCatalogSection,
} from '../src/components/database/databaseModel.ts';
import type { InternetGameItem } from '../src/components/database/databaseTypes.ts';
import type { RomCatalogItem } from '../src/emulator/homebrewRoms.ts';
import type { StoredNetworkGame } from '../src/emulator/storage.ts';

function makeEntry(over: Partial<InternetGameItem> = {}): InternetGameItem {
  return {
    id: 'e1',
    source: 'archive',
    sourceLabel: 'Archive.org',
    platform: 'nes',
    platformLabel: 'NES / Денди',
    title: 'Contra',
    description: 'Классический экшен с двухствольным героем и сложными боссами.',
    developer: 'Konami',
    year: '1988',
    genre: 'Action',
    players: '1–2 игрока',
    coverUrl: 'https://img.example/contra.png',
    romUrl: null,
    romFileName: 'Contra (USA).nes',
    ...over,
  };
}

function makeRom(over: Partial<RomCatalogItem> = {}): RomCatalogItem {
  return {
    id: 'r1',
    platform: 'nes',
    title: 'Contra',
    subtitle: 'Contra (USA).nes',
    description: 'Классический экшен с двухствольным героем и сложными боссами.',
    coverImage: 'https://img.example/contra.png',
    screenshots: [],
    genre: 'Action',
    players: '1–2 игрока',
    mapperName: 'UNROM',
    sizeLabel: '128 КБ',
    romBinary: '',
    addedAt: 1,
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
    description: 'Классический экшен с двухствольным героем и сложными боссами.',
    developer: 'Konami',
    year: '1988',
    genre: 'Action',
    players: '1–2 игрока',
    metaStatus: 'basic',
    clientSide: true,
    ...over,
  };
}

test('stripLeadingArticle убирает артикли и кавычки', () => {
  assert.equal(stripLeadingArticle('The Legend of Zelda'), 'Legend of Zelda');
  assert.equal(stripLeadingArticle('«Contra'), 'Contra');
  assert.equal(stripLeadingArticle('A Boy and His Blob'), 'Boy and His Blob');
  assert.equal(stripLeadingArticle('  Anno 1602'), 'Anno 1602');
});

test('matchesCatalogSection распределяет игры по буквам, цифрам и кириллице', () => {
  assert.equal(matchesCatalogSection('Contra', 'c'), true);
  assert.equal(matchesCatalogSection('The Legend of Zelda', 'l'), true);
  assert.equal(matchesCatalogSection('Contra', 'm'), false);
  assert.equal(matchesCatalogSection('1942', '0-9'), true);
  assert.equal(matchesCatalogSection('Черепашки-ниндзя', 'ru'), true);
  assert.equal(matchesCatalogSection('Contra', 'all'), true);
  assert.equal(matchesCatalogSection('Contra', 'top'), true);
});

test('isGenericDescription отличает шаблонные описания от настоящих', () => {
  assert.equal(isGenericDescription(''), true);
  assert.equal(isGenericDescription('Короткое описание'), true);
  assert.equal(
    isGenericDescription('Игра доступна для автоматической загрузки ROM и прямого запуска в 1 клик.'),
    true
  );
  assert.equal(
    isGenericDescription(
      'Легендарный платформер о Марио, который спасает принцессу Пич от Боузера и его армии грибов.'
    ),
    false
  );
});

test('expandClientQuery переводит русские запросы в английские', () => {
  assert.equal(expandClientQuery('Марио'), 'mario');
  assert.equal(expandClientQuery('Танчики'), 'battle city');
  assert.equal(expandClientQuery('Соник'), 'sonic');
  assert.equal(expandClientQuery('Contra'), 'Contra');
});

test('detectClientPlatformFromText определяет платформу по имени и расширению', () => {
  assert.equal(detectClientPlatformFromText('Contra (USA).nes'), 'nes');
  assert.equal(detectClientPlatformFromText('Sonic The Hedgehog.md'), 'md');
  assert.equal(detectClientPlatformFromText('Super Mario World.sfc'), 'snes');
  assert.equal(detectClientPlatformFromText('Pokemon Crystal.gbc'), 'gbc');
  assert.equal(detectClientPlatformFromText('Metroid Zero Mission.gba'), 'gba');
  assert.equal(detectClientPlatformFromText('Some file without hints', 'md'), 'md');
});

test('resolveClientMaybeRelativeUrl разрешает относительные пути и отбрасывает серверные прокси', () => {
  assert.equal(resolveClientMaybeRelativeUrl(undefined, ''), null);
  assert.equal(resolveClientMaybeRelativeUrl('https://example.com/pack/', '/api/cache/thumb/abc'), null);
  assert.equal(
    resolveClientMaybeRelativeUrl('https://example.com/pack/', 'images/contra.png'),
    'https://example.com/pack/images/contra.png'
  );
  assert.equal(
    resolveClientMaybeRelativeUrl(undefined, 'https://cdn.example.com/contra.png'),
    'https://cdn.example.com/contra.png'
  );
});

test('enrichParsedEntry заполняет canonicalKey, обложку и описание из базы', () => {
  const enriched = enrichParsedEntry(
    makeEntry({ description: 'Запись DAT-каталога: Contra.nes', coverUrl: null })
  );
  assert.ok(enriched.canonicalKey && enriched.canonicalKey.length > 0);
  assert.ok(enriched.coverUrl && enriched.coverUrl.length > 0);
  assert.ok((enriched.description || '').length > 0);
});

test('parseDatTextClient читает JSON-список и формат пака RetroBox', () => {
  const jsonList = parseDatTextClient(
    JSON.stringify([
      { title: 'Contra', romUrl: 'roms/contra.nes', coverUrl: 'images/contra.png' },
      { title: 'Sonic', romUrl: 'roms/sonic.md' },
    ]),
    'https://example.com/pack/'
  );
  assert.equal(jsonList.length, 2);
  assert.equal(jsonList[0].title, 'Contra');
  assert.equal(jsonList[0].platform, 'nes');
  assert.equal(jsonList[0].romUrl, 'https://example.com/pack/roms/contra.nes');
  assert.equal(jsonList[0].coverUrl, 'https://example.com/pack/images/contra.png');
  assert.equal(jsonList[1].platform, 'md');
  assert.equal(jsonList[0].sourceLabel, 'JSON-файл');

  const pack = parseDatTextClient(
    JSON.stringify({
      format: 'retrobox-catalog-v1',
      games: [{ title: 'Super Mario Bros.', romUrl: 'roms/smb.nes', platform: 'nes', sizeKb: 40 }],
    }),
    'https://example.com/pack/'
  );
  assert.equal(pack.length, 1);
  assert.equal(pack[0].sourceLabel, 'Пак RetroBox');
  assert.equal(pack[0].sizeLabel, '40 КБ');
  assert.equal(parseDatTextClient('   ').length, 0);
});

test('rankNonCuratedEntry выше у игры с обложкой, кэшем и русским переводом', () => {
  const rich = makeEntry({ isCached: true, title: 'Contra (RUS)', romFileName: 'Contra (RUS) [T+Rus].nes' });
  const bare = makeEntry({
    title: 'Unknown Game',
    coverUrl: null,
    description: '',
    romFileName: 'unknown.nes',
    isCached: false,
  });
  assert.ok(rankNonCuratedEntry(rich) > rankNonCuratedEntry(bare));
});

test('matchEntriesWithRouterDisksAndCache сопоставляет записи с USB-диском и кэшем', () => {
  const entries = [makeEntry({ id: 'a1', romFileName: 'Contra (USA).nes' })];
  const netGames = [makeNetGame()];
  const matched = matchEntriesWithRouterDisksAndCache(entries, netGames, []);
  assert.equal(matched.usbMatched, 1);
  assert.equal(matched.entries[0].sourceLabel, 'USB-диск роутера');
  assert.equal(matched.entries[0].romUrl, netGames[0].fileUrl);
  assert.equal(matched.entries[0].clientNetworkGame?.id, 'n1');

  const byCrc = matchEntriesWithRouterDisksAndCache(
    [makeEntry({ id: 'a2', romFileName: 'Other.nes', crc32: 'ABCD1234' })],
    [],
    [makeRom({ id: 'cached-1', crc32: 'ABCD1234' })]
  );
  assert.equal(byCrc.usbMatched, 0);
  assert.equal(byCrc.entries[0].isCached, true);
  assert.equal(byCrc.entries[0].sourceLabel, 'В кэше');
});

test('finalizeStaticEntries ищет по началу названия и сортирует по алфавиту', () => {
  const entries = [
    makeEntry({ id: 'z', title: 'The Legend of Zelda' }),
    makeEntry({ id: 'c', title: 'Contra' }),
    makeEntry({ id: 'm', title: 'Mario Bros.' }),
  ];
  const byQuery = finalizeStaticEntries(entries, 'zelda', 'all', true, 'default', {}, []);
  assert.equal(byQuery[0].id, 'z');

  const byTitle = finalizeStaticEntries(entries, '', 'all', true, 'title_asc', {}, []);
  assert.deepEqual(byTitle.map((x) => x.id), ['c', 'm', 'z']);

  const deduped = finalizeStaticEntries(
    [
      makeEntry({ id: 'd1', title: 'Contra', romFileName: 'Contra (USA).nes' }),
      makeEntry({ id: 'd2', title: 'Contra', romFileName: 'Contra (RUS).nes' }),
    ],
    '',
    'all',
    true,
    'default',
    {},
    []
  );
  assert.equal(deduped.length, 1);
});

test('buildUnifiedStaticCatalogItems включает кэш и сетевые игры в общий каталог', () => {
  const cached = makeRom({ title: 'Zzz Unique Homebrew', subtitle: 'zzz-unique.nes' });
  const netGame = makeNetGame({
    id: 'n2',
    title: 'Yyy Unique Net Game',
    fileName: 'yyy-unique.md',
    platform: 'md',
    platformLabel: 'Sega MD',
    relativePath: 'roms/md/yyy-unique.md',
  });
  const all = buildUnifiedStaticCatalogItems([cached], [netGame], '', 'all', false, 'all');
  assert.ok(all.some((x) => x.id === 'offline-cached-r1'));
  assert.ok(all.some((x) => x.id === 'static-net-n2'));
  assert.ok(all.some((x) => x.clientNetworkGame?.id === 'n2'));

  const search = buildUnifiedStaticCatalogItems([cached], [netGame], 'zzz unique', 'all', false, 'all');
  assert.ok(search.some((x) => x.id === 'offline-cached-r1'));
  assert.ok(!search.some((x) => x.id === 'static-net-n2'));

  const curatedMatch = buildUnifiedStaticCatalogItems([makeRom()], [], 'contra', 'all', false, 'all');
  assert.ok(curatedMatch.some((x) => x.title === 'Contra' && x.isCached));
});

test('searchClientArchiveOrg разбирает ответ Archive.org и строит карточки', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        response: {
          docs: [
            {
              identifier: 'contra-nes-archive',
              title: 'Contra (NES)',
              description: '<b>Run and gun</b> classic for Dendy',
              creator: 'Konami',
              year: '1988',
              subject: ['nes', 'dendy'],
              item_size: 131072,
            },
          ],
        },
      }),
      { headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;
  try {
    const items = await searchClientArchiveOrg({ q: 'Contra', platform: 'nes', rusOnly: false });
    assert.equal(items.length, 1);
    assert.equal(items[0].id, 'client-arc-contra-nes-archive');
    assert.equal(items[0].source, 'archive');
    assert.equal(items[0].platform, 'nes');
    assert.equal(items[0].archiveIdentifier, 'contra-nes-archive');
    assert.equal(items[0].sizeLabel, '128 КБ');
    assert.equal(items[0].pageUrl, 'https://archive.org/details/contra-nes-archive');
    assert.ok(items[0].coverUrl);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('resolveArchiveOrgRomUrlClient выбирает ROM-файл из метаданных', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        result: [
          { name: 'Contra (USA).nes', size: 131072 },
          { name: 'Cover.jpg', size: 2000 },
          { name: '__MACOSX/._Contra.nes', size: 100 },
        ],
      }),
      { headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;
  try {
    const resolved = await resolveArchiveOrgRomUrlClient('contra-nes-archive');
    assert.equal(resolved.fileName, 'Contra (USA).nes');
    assert.ok(resolved.romUrl.startsWith('https://archive.org/download/contra-nes-archive/'));
    assert.ok(resolved.romUrl.endsWith('Contra%20(USA).nes'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('safeJson в databaseModel повторяет поведение библиотечного', async () => {
  const data = await safeJson<{ ok: boolean }>(
    new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json; charset=utf-8' } })
  );
  assert.deepEqual(data, { ok: true });
  assert.equal(await safeJson(new Response('text', { headers: { 'Content-Type': 'text/plain' } })), null);
});
