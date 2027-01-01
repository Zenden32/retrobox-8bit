import path from 'path';
import {
  startPackExport,
  stopPackExport,
  waitForPackExport,
  type PackExportMode,
} from '../server/packExporter.ts';
import type { ServerPlatformId } from '../server/parsers.ts';

function readArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  return undefined;
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

const VALID_PLATFORMS: ServerPlatformId[] = ['nes', 'md', 'snes', 'gb', 'gbc', 'gba', 'sms'];

const outDir = path.resolve(readArg('--out') || path.join(process.cwd(), 'retrobox-pack'));
const rawPlats = (readArg('--platforms') || 'nes,md,snes,gb,gbc,gba,sms')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter((s): s is ServerPlatformId => VALID_PLATFORMS.includes(s as ServerPlatformId));
const mode: PackExportMode = readArg('--mode') === 'full' ? 'full' : 'top_best';
const maxPages = Number(readArg('--max-pages') ?? (mode === 'full' ? 0 : 2));
const maxGames = Number(readArg('--max-games') ?? 0);
const maxShots = Number(readArg('--shots') ?? 2);
const downloadRoms = !hasFlag('--no-roms');
const downloadImages = !hasFlag('--no-images');
const preferRussian = !hasFlag('--no-rus');
const concurrency = Math.max(1, Math.min(3, Number(readArg('--concurrency') ?? 2)));

if (rawPlats.length === 0) {
  console.error('Не указаны корректные платформы. Доступны:', VALID_PLATFORMS.join(', '));
  process.exit(1);
}

console.log('=== RetroBox 8-Bit: Выгрузка офлайн-пака ===');
console.log(`Папка сохранения : ${outDir}`);
console.log(`Платформы        : ${rawPlats.join(', ')}`);
console.log(`Режим            : ${mode === 'full' ? 'Весь каталог (0-9, A-Z)' : 'Популярные + Лучшие'}`);
console.log(`Лимит страниц    : ${maxPages === 0 ? 'все' : maxPages}`);
console.log(`Лимит на платформу: ${maxGames === 0 ? 'без лимита' : maxGames}`);
console.log(`ROM-файлы        : ${downloadRoms ? 'да' : 'нет'} | Обложки/скриншоты: ${downloadImages ? 'да' : 'нет'} | Русские версии: ${preferRussian ? 'приоритет' : 'нет'}`);
console.log('Подсказка: можно остановить в любой момент через Ctrl+C — всё уже скачанное сохранится.\n');

let lastLogAt = 0;

process.on('SIGINT', () => {
  console.log('\n[STOP] Остановка по Ctrl+C, сохраняем retrobox-catalog.json и gamelist.xml...');
  stopPackExport();
});

startPackExport({
  outputDir: outDir,
  platforms: rawPlats,
  mode,
  maxPagesPerSection: maxPages,
  maxGamesPerPlatform: maxGames,
  downloadRoms,
  downloadImages,
  maxScreenshots: maxShots,
  preferRussian,
  concurrency,
  onProgress: (st) => {
    const now = Date.now();
    if (st.running && now - lastLogAt < 700) return;
    lastLogAt = now;
    if (st.phase === 'scanning') {
      process.stdout.write(`\r[СКАН] Найдено: ${st.total} | ${st.currentTitle.padEnd(48).slice(0, 48)}`);
    } else if (st.phase === 'downloading') {
      const pct = st.total > 0 ? Math.floor((st.done / st.total) * 100) : 0;
      process.stdout.write(
        `\r[${String(pct).padStart(3)}%] ${st.done}/${st.total} | ROM:${st.downloadedRoms} IMG:${st.downloadedImages} SKIP:${st.skipped} ERR:${st.failed} | ${st.currentTitle.padEnd(30).slice(0, 30)}`
      );
    }
  },
});

const finalStatus = await waitForPackExport();
console.log('\n');
if (finalStatus.phase === 'error') {
  console.error(`[ОШИБКА] ${finalStatus.errorMessage || 'Неизвестная ошибка'}`);
  process.exit(1);
}
console.log(`[ГОТОВО] ${finalStatus.currentTitle}`);
console.log(`ROM скачано: ${finalStatus.downloadedRoms} | Картинок: ${finalStatus.downloadedImages} | Пропущено (уже были): ${finalStatus.skipped} | Ошибок: ${finalStatus.failed}`);
if (finalStatus.recentErrors.length > 0) {
  console.log('\nПоследние пропущенные/ошибочные позиции:');
  for (const e of finalStatus.recentErrors.slice(-8)) {
    console.log(`  - ${e}`);
  }
}
console.log(`\nТеперь скопируйте папку "${outDir}" на USB-диск роутера (в /roms/) и подключите её в RetroBox!`);
