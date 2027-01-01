import assert from 'node:assert/strict';
import test from 'node:test';
import {
  detectPlatformFromFileName,
  isSupportedRomFileName,
  normalizeAndroidCopySuffix,
} from '../src/emulator/platforms.ts';
import {
  analyzeReleaseTags,
  deduplicateCatalogItems,
  getCanonicalGameKey,
  normalizeCanonicalTitle,
} from '../src/emulator/catalogIdentity.ts';
import {
  computeCrc32,
  detectServerPlatform,
  isSafePublicUrl,
  parseDatCatalog,
  parseGamelistXml,
} from '../server/parsers.ts';
import { createTtlCache } from '../server/ttlCache.ts';
import {
  detectPlatformFromMagicBytes,
  isHtmlOrTextRomBytes,
  parseNesBytes,
} from '../src/emulator/romParser.ts';
import { is7zBytes, pickBestRomEntryKey } from '../server/archive7z.ts';
import { translateGenreToRussian } from '../src/emulator/retroCatalogDb.ts';
import { buildPackGameFromParts } from '../src/emulator/networkShareClient.ts';
import {
  applyGraphicsPreset,
  DEFAULT_GRAPHICS_MODEL,
  GRAPHICS_MODEL_PRESETS,
} from '../src/emulator/graphicsModel.ts';
import { RewindRingBuffer } from '../src/emulator/rewindBuffer.ts';
import {
  buildCoverFallbackChain,
  sanitizeCoverUrlForRuntime,
} from '../src/emulator/runtimeMode.ts';
import { isForbiddenLocalFolderPath } from '../server/localLibrary.ts';

test('platforms: определение платформы по расширению', () => {
  assert.equal(detectPlatformFromFileName('Super Mario Bros.nes'), 'nes');
  assert.equal(detectPlatformFromFileName('Sonic the Hedgehog.md'), 'md');
  assert.equal(detectPlatformFromFileName('Chrono Trigger.sfc'), 'snes');
  assert.equal(detectPlatformFromFileName('Pokemon FireRed.gba'), 'gba');
  assert.equal(detectPlatformFromFileName('Tetris.gb'), 'gb');
  assert.equal(detectPlatformFromFileName('Zelda.gbc'), 'gbc');
  assert.equal(detectPlatformFromFileName('Alex Kidd.sms'), 'sms');
  assert.equal(detectPlatformFromFileName('readme.txt'), null);
  assert.equal(isSupportedRomFileName('game.zip'), false);
  assert.equal(normalizeAndroidCopySuffix('Contra.nes (1)'), 'Contra.nes');
});

test('catalogIdentity: нормализация названий и дедупликация', () => {
  assert.equal(normalizeCanonicalTitle('Super Mario Bros. (World) [!].nes'), 'super mario bros');
  assert.equal(normalizeCanonicalTitle('Legend of Zelda, The (USA).nes'), 'the legend of zelda');
  assert.equal(getCanonicalGameKey('NES', 'Contra (USA).nes'), 'nes:contra');

  const tags = analyzeReleaseTags('Contra (USA) [T+Rus_Cyberedition].nes');
  assert.equal(tags.isRussian, true);
  assert.equal(tags.isHackOrBad, false);

  const dedup = deduplicateCatalogItems([
    { id: 'a', title: 'Contra (USA)', platform: 'nes', fileName: 'Contra (USA).nes' },
    { id: 'b', title: 'Contra (Europe)', platform: 'nes', fileName: 'Contra (Europe).nes' },
    { id: 'c', title: 'Battletoads', platform: 'nes', fileName: 'Battletoads.nes' },
  ]);
  assert.equal(dedup.rawTotal, 3);
  assert.equal(dedup.uniqueTotal, 2);
  assert.equal(dedup.items.length, 2);
});

test('parsers: CRC32, безопасные URL и платформы', () => {
  const crc = computeCrc32(new TextEncoder().encode('123456789'));
  assert.equal(crc, 'CBF43926');

  assert.equal(isSafePublicUrl('https://example.com/rom.nes')?.hostname, 'example.com');
  assert.equal(isSafePublicUrl('http://127.0.0.1:3000/api'), null);
  assert.equal(isSafePublicUrl('http://192.168.1.1/rom.nes'), null);
  assert.equal(isSafePublicUrl('http://localhost/rom.nes'), null);
  assert.equal(isSafePublicUrl('file:///C:/rom.nes'), null);

  assert.equal(detectServerPlatform('roms/snes/Chrono Trigger.sfc'), 'snes');
  assert.equal(detectServerPlatform('roms/gba/Pokemon.gba'), 'gba');
  assert.equal(detectServerPlatform('roms/nes/Contra.nes'), 'nes');
});

test('parsers: gamelist.xml и DAT', () => {
  const xml = `<?xml version="1.0"?>
  <gameList>
    <game>
      <path>./roms/nes/Contra (USA).nes</path>
      <name>Contra</name>
      <desc>Классический экшен.</desc>
      <image>./images/contra.png</image>
      <developer>Konami</developer>
      <releasedate>19880101T000000</releasedate>
      <genre>Action</genre>
    </game>
  </gameList>`;
  const entries = parseGamelistXml(xml, 'https://example.com/pack/', 'custom_url', 'Pack', 'nes');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].title, 'Contra');
  assert.equal(entries[0].platform, 'nes');
  assert.equal(entries[0].year, '1988');
  assert.equal(entries[0].romUrl, 'https://example.com/pack/roms/nes/Contra%20(USA).nes');
  assert.equal(entries[0].coverUrl, 'https://example.com/pack/images/contra.png');

  const dat = `<datafile>
    <header><name>Nintendo NES</name></header>
    <game name="Contra (USA)">
      <description>Contra (USA)</description>
      <rom name="Contra (USA).nes" size="131072" crc="a1b2c3d4"/>
    </game>
  </datafile>`;
  const datEntries = parseDatCatalog(dat);
  assert.equal(datEntries.length, 1);
  assert.equal(datEntries[0].platform, 'nes');
  assert.equal(datEntries[0].crc32, 'A1B2C3D4');
  assert.equal(datEntries[0].sizeLabel, '128 КБ');
});

test('romParser: магические байты и разбор iNES', () => {
  const header = new Uint8Array(16 + 16 * 1024);
  header.set([0x4e, 0x45, 0x53, 0x1a, 1, 0, 0x01, 0x00], 0);
  assert.equal(detectPlatformFromMagicBytes(header), 'nes');
  assert.equal(isHtmlOrTextRomBytes(header), false);
  assert.equal(isHtmlOrTextRomBytes(new TextEncoder().encode('<!DOCTYPE html><html><body>404</body></html>')), true);

  const parsed = parseNesBytes(header, 'Contra (USA).nes');
  assert.equal(parsed.platform, 'nes');
  assert.equal(parsed.mapperId, 0);
  assert.equal(parsed.prgSizeKb, 16);
  assert.equal(parsed.preferredCore, 'jsnes');
  assert.equal(parsed.hasBattery, false);

  const gba = new Uint8Array(192);
  gba.set([0x24, 0xff, 0xae, 0x51, 0x69, 0x9a], 4);
  gba[3] = 0xea;
  assert.equal(detectPlatformFromMagicBytes(gba), 'gba');
});

test('romParser: магические байты для нестандартных дампов', () => {
  const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

  const mdSwapped = new Uint8Array(0x200);
  mdSwapped.set(ascii('ESAGG NESESI    '), 0x100);
  assert.equal(detectPlatformFromMagicBytes(mdSwapped), 'md');

  const mdSegaChannel = new Uint8Array(0x200);
  mdSegaChannel.set(ascii('(C)T194 1995.APL'), 0x110);
  assert.equal(detectPlatformFromMagicBytes(mdSegaChannel), 'md');

  const mdVectors = new Uint8Array(0x200);
  mdVectors.set([0x00, 0xff, 0xff, 0xfe, 0x00, 0x00, 0x02, 0x00], 0);
  assert.equal(detectPlatformFromMagicBytes(mdVectors), 'md');

  const smsCopierHeader = new Uint8Array(0x9000);
  smsCopierHeader.set(ascii('TMR SEGA'), 0x81f0);
  assert.equal(detectPlatformFromMagicBytes(smsCopierHeader), 'sms');

  const smsHeaderless = new Uint8Array(0x8000);
  smsHeaderless.set([0xf3, 0xed, 0x56, 0x31, 0xf0, 0xdf, 0x21, 0x00], 0);
  assert.equal(detectPlatformFromMagicBytes(smsHeaderless), 'sms');

  const gbSachen = new Uint8Array(0x150);
  gbSachen.set(ascii('ATV'), 0x134);
  gbSachen[0x143] = 0xc0;
  gbSachen[0x147] = 0x97;
  gbSachen[0x148] = 0x03;
  let gbSum = 0;
  for (let i = 0x134; i <= 0x14c; i++) gbSum = (gbSum - gbSachen[i] - 1) & 0xff;
  gbSachen[0x14d] = gbSum;
  assert.equal(detectPlatformFromMagicBytes(gbSachen), 'gbc');

  const gbaHeaderOnly = new Uint8Array(0xc0);
  gbaHeaderOnly.set(ascii('TYRIAN2000'), 0xa0);
  gbaHeaderOnly[0xb2] = 0x96;
  let gbaSum = 0;
  for (let i = 0xa0; i <= 0xbc; i++) gbaSum = (gbaSum + gbaHeaderOnly[i]) & 0xff;
  gbaHeaderOnly[0xbd] = (-(gbaSum + 0x19)) & 0xff;
  assert.equal(detectPlatformFromMagicBytes(gbaHeaderOnly), 'gba');

  const snesStructural = new Uint8Array(0x8000);
  snesStructural.set(ascii('CORNBUSTER BE'), 0x7fc0);
  snesStructural[0x7fd5] = 0x20;
  snesStructural[0x7fd7] = 0x0b;
  snesStructural[0x7ffc] = 0x00;
  snesStructural[0x7ffd] = 0x80;
  assert.equal(detectPlatformFromMagicBytes(snesStructural), 'snes');

  const snesBootCode = new Uint8Array(0x8000);
  snesBootCode.set([0x18, 0xfb, 0xc2, 0x10, 0xc2, 0x20, 0xa9, 0x00], 0);
  snesBootCode[0x7ffc] = 0x00;
  snesBootCode[0x7ffd] = 0x80;
  assert.equal(detectPlatformFromMagicBytes(snesBootCode), 'snes');

  const smsNotSnes = new Uint8Array(0x8000);
  smsNotSnes.set([0xf3, 0xed, 0x56, 0x21, 0xc0, 0xfc, 0x36, 0x00], 0);
  for (let i = 0x7fc0; i < 0x8000; i++) smsNotSnes[i] = i % 4 < 2 ? 0x55 : 0xaa;
  assert.equal(detectPlatformFromMagicBytes(smsNotSnes), 'sms');

  const gbBraveSaga = new Uint8Array(0x200);
  gbBraveSaga.set([0xce, 0xed, 0x66, 0x66, 0xcc, 0x0d], 0x104);
  gbBraveSaga.set(ascii('BRAVESAGAGBB'), 0x134);
  gbBraveSaga[0x143] = 0x80;
  assert.equal(detectPlatformFromMagicBytes(gbBraveSaga), 'gbc');
});

test('archive7z: сигнатура и выбор ROM внутри архива', () => {
  assert.equal(is7zBytes(new Uint8Array([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])), true);
  assert.equal(is7zBytes(new Uint8Array([0x50, 0x4b, 0x03, 0x04])), false);

  const best = pickBestRomEntryKey([
    '__MACOSX/._Contra.nes',
    'Contra (USA) [b1].nes',
    'Contra (USA) [!].nes',
    'readme.txt',
  ]);
  assert.equal(best, 'Contra (USA) [!].nes');
  assert.equal(pickBestRomEntryKey(['readme.txt', 'cover.png']), null);
});

test('retroCatalogDb: перевод жанров', () => {
  assert.equal(translateGenreToRussian('Platformer'), 'Платформер');
  assert.equal(translateGenreToRussian('Action'), 'Экшен');
  assert.equal(translateGenreToRussian('Racing'), 'Гонки');
  assert.equal(translateGenreToRussian('Аркада'), 'Аркада');
  assert.equal(translateGenreToRussian('', 'nes'), 'NES / Денди');
});

test('networkShareClient: сборка игры из манифеста офлайн-пака', () => {
  const rootUrl = new URL('https://example.com/roms/');
  const game = buildPackGameFromParts({
    rootUrl,
    shareId: 'cnet-test',
    romRel: './roms/nes/Contra (USA).nes',
    title: 'Contra',
    description: 'Классический экшен для NES.',
    developer: 'Konami',
    year: '1988',
    genre: 'Action',
    players: '1–2 игрока',
    coverRel: './images/nes_contra-cover.png',
    screenshotRels: ['./images/nes_contra-shot1.png'],
    sizeKb: 128,
    crc32: 'A1B2C3D4',
    platformHint: 'nes',
  });
  assert.ok(game);
  assert.equal(game.platform, 'nes');
  assert.equal(game.fileName, 'Contra (USA).nes');
  assert.equal(game.fileUrl, 'https://example.com/roms/roms/nes/Contra%20(USA).nes');
  assert.equal(game.coverUrl, 'https://example.com/roms/images/nes_contra-cover.png');
  assert.equal(game.screenshots.length, 2);
  assert.equal(game.metaStatus, 'enriched');
  assert.equal(game.clientSide, true);
  assert.equal(game.crc32, 'A1B2C3D4');
  assert.equal(game.relativePath, 'roms/nes/Contra (USA).nes');

  assert.equal(buildPackGameFromParts({ rootUrl, shareId: 'x', romRel: 'readme.txt' }), null);

  const gbc = buildPackGameFromParts({
    rootUrl,
    shareId: 'x',
    romRel: './roms/gb/Pokemon Crystal (USA).gbc',
    title: 'Pokemon Crystal',
    platformHint: 'gb',
  });
  assert.ok(gbc);
  assert.equal(gbc.platform, 'gbc');
});

test('graphicsModel: пресет VectorEdge 4× и переключение алгоритмов', () => {
  const preset = GRAPHICS_MODEL_PRESETS.find((p) => p.id === 'vector_edge_hd');
  assert.ok(preset);
  assert.equal(preset.config.upscaleAlgo, 'vector_edge');
  assert.equal(preset.config.deDither, true);

  const cfg = applyGraphicsPreset('vector_edge_hd');
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.preset, 'vector_edge_hd');
  assert.equal(cfg.upscaleAlgo, 'vector_edge');
  assert.equal(cfg.deDither, true);

  const off = applyGraphicsPreset('off');
  assert.equal(off.enabled, false);
  assert.equal(off.preset, 'off');
  assert.equal(off.upscaleAlgo, DEFAULT_GRAPHICS_MODEL.upscaleAlgo);

  const custom = applyGraphicsPreset('custom');
  assert.equal(custom.enabled, true);
  assert.equal(custom.preset, 'custom');
});

test('ttlCache: хранит значения до истечения TTL и вытесняет старые записи', () => {
  let now = 1000;
  const cache = createTtlCache<string, number>({ ttlMs: 500, maxEntries: 2, now: () => now });

  cache.set('a', 1);
  cache.set('b', 2);
  assert.equal(cache.get('a'), 1);
  assert.equal(cache.size, 2);

  cache.set('c', 3);
  assert.equal(cache.size, 2);
  assert.equal(cache.get('a'), undefined);
  assert.equal(cache.get('b'), 2);
  assert.equal(cache.get('c'), 3);

  now += 501;
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.size, 1);

  cache.delete('c');
  assert.equal(cache.size, 0);
  cache.set('d', 4);
  cache.clear();
  assert.equal(cache.size, 0);
});

test('rewindBuffer: хранит окно кадров, отдаёт последние и считает span', () => {
  const buf = new RewindRingBuffer(3);
  const snap = (t: number): { kind: 'jsnes'; capturedAt: number; state: unknown; frame: Uint32Array } => ({
    kind: 'jsnes',
    capturedAt: t,
    state: { t },
    frame: new Uint32Array(0),
  });

  buf.push(snap(0));
  assert.equal(buf.length, 1);
  assert.equal(buf.getSpanSeconds(), 0);

  buf.push(snap(1000));
  buf.push(snap(2000));
  buf.push(snap(3000));
  assert.equal(buf.length, 3);
  assert.equal(buf.getSpanSeconds(), 2);

  const popped = buf.pop();
  assert.equal(popped?.capturedAt, 3000);
  assert.equal(buf.length, 2);

  buf.clear();
  assert.equal(buf.length, 0);
  assert.equal(buf.pop(), undefined);
});

test('runtimeMode: цепочка запасных обложек и фильтр серверных URL', () => {
  const chain = buildCoverFallbackChain(
    'https://thumbnails.libretro.com/Nintendo%20-%20Nintendo%20Entertainment%20System/Named_Boxarts/Contra%20(USA).png'
  );
  assert.ok(chain.length >= 4);
  assert.ok(chain[0].startsWith('https://cdn.jsdelivr.net/gh/libretro-thumbnails/'));
  assert.ok(chain.some((u) => u.startsWith('https://fastly.jsdelivr.net/gh/libretro-thumbnails/')));
  assert.ok(chain.some((u) => u.startsWith('https://gcore.jsdelivr.net/gh/libretro-thumbnails/')));
  assert.ok(chain.some((u) => u.includes('raw.githubusercontent.com')));
  assert.equal(chain[chain.length - 1].startsWith('https://thumbnails.libretro.com/'), true);
  assert.equal(new Set(chain).size, chain.length);
  assert.equal(buildCoverFallbackChain('  ').length, 0);
  const jsdChain = buildCoverFallbackChain(
    'https://cdn.jsdelivr.net/gh/libretro-thumbnails/Nintendo_-_Nintendo_Entertainment_System@master/Named_Boxarts/Contra%20(USA).png'
  );
  assert.ok(jsdChain[0].startsWith('https://cdn.jsdelivr.net/gh/libretro-thumbnails/'));

  assert.equal(sanitizeCoverUrlForRuntime('/api/network-shares/image?x=1', false), null);
  assert.equal(
    sanitizeCoverUrlForRuntime('/api/network-shares/image?x=1', true),
    '/api/network-shares/image?x=1'
  );
  assert.equal(sanitizeCoverUrlForRuntime('https://example.com/cover.png', false), 'https://example.com/cover.png');
});

test('localLibrary: запрет корневых и системных папок', () => {
  assert.equal(isForbiddenLocalFolderPath(''), true);
  assert.equal(isForbiddenLocalFolderPath('/'), true);
  assert.equal(isForbiddenLocalFolderPath('C:\\'), true);
  assert.equal(isForbiddenLocalFolderPath('C:/Windows'), true);
  assert.equal(isForbiddenLocalFolderPath('C:\\Program Files\\'), true);
  assert.equal(isForbiddenLocalFolderPath('C:\\Users'), true);
  assert.equal(isForbiddenLocalFolderPath('/etc'), true);
  assert.equal(isForbiddenLocalFolderPath('/etc/'), true);

  assert.equal(isForbiddenLocalFolderPath('D:\\Games\\Dendy'), false);
  assert.equal(isForbiddenLocalFolderPath('C:\\Users\\Ivan\\Roms'), false);
  assert.equal(isForbiddenLocalFolderPath('/home/user/roms'), false);
});
