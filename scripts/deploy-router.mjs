import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROUTER, fetchText, scpUpload, sleep, ssh } from './router-lib.mjs';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const skipBuild = process.argv.includes('--no-build');

function log(message) {
  console.log(`[deploy] ${message}`);
}

function fail(message) {
  console.error(`[deploy] ОШИБКА: ${message}`);
  process.exit(1);
}

function walkFiles(baseDir, relDir = '') {
  const out = [];
  const abs = relDir ? path.join(baseDir, relDir) : baseDir;
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      out.push(...walkFiles(baseDir, rel));
    } else if (entry.isFile()) {
      out.push(rel);
    }
  }
  return out;
}

function parseRemoteSizes(listing) {
  const sizes = new Map();
  let currentDir = '';
  for (const rawLine of listing.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line) continue;
    if (line.endsWith(':')) {
      const header = line.slice(0, -1);
      if (header === ROUTER.siteRoot) {
        currentDir = '';
      } else if (header.startsWith(`${ROUTER.siteRoot}/`)) {
        currentDir = header.slice(ROUTER.siteRoot.length + 1);
      } else {
        currentDir = header.replace(/^\.\//, '').replace(/^\.$/, '');
      }
      continue;
    }
    if (!line.startsWith('-')) continue;
    const parts = line.trim().split(/\s+/);
    const size = Number(parts[4]);
    const name = parts.slice(8).join(' ');
    if (!Number.isFinite(size) || !name) continue;
    const rel = currentDir ? `${currentDir}/${name}` : name;
    sizes.set(rel, size);
  }
  return sizes;
}

function remoteSizes() {
  const listing = ssh(`ls -lnR ${ROUTER.siteRoot}`);
  return parseRemoteSizes(listing);
}

if (!skipBuild) {
  log('сборка проекта (npm run build)…');
  execFileSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit', shell: true });
}

const indexFile = path.join(dist, 'index.html');
if (!fs.existsSync(indexFile)) fail('нет dist/index.html — соберите проект.');
const html = fs.readFileSync(indexFile, 'utf8');
const bundleRel = (html.match(/assets\/index-[A-Za-z0-9_-]+\.js/) || [])[0];
const styleRel = (html.match(/assets\/index-[A-Za-z0-9_-]+\.css/) || [])[0];
if (!bundleRel) fail('в dist/index.html не найден assets/index-*.js');

const versionFile = path.join(dist, 'version.json');
const versionInfo = fs.existsSync(versionFile) ? JSON.parse(fs.readFileSync(versionFile, 'utf8')) : null;
log(`сборка ${versionInfo?.version || '?'} от ${versionInfo?.stamp || '?'}, бандл ${bundleRel}`);

// 1. Роутер на связи и /opt доступен для записи
let mountLine = '';
try {
  mountLine = ssh("mount | grep ' /opt ' || true").trim();
} catch (err) {
  fail(`нет SSH-доступа к роутеру ${ROUTER.host}:${ROUTER.port} (${String(err?.stderr || err?.message || err).trim()})`);
}
log(`/opt: ${mountLine || 'не смонтирован'}`);
if (!mountLine.includes('(rw,')) {
  fail('/opt смонтирован не в rw — флешка роутера только для чтения. Перемонтируйте/замените флешку и повторите.');
}
ssh('touch /opt/.wtest && rm -f /opt/.wtest');

// 2. Полный список файлов локальной сборки и сравнение с роутером по размеру
const localFiles = walkFiles(dist);
const remote = remoteSizes();
const alwaysUpload = new Set(['index.html', 'sw.js', 'version.json', 'manifest.webmanifest']);

const toUpload = [];
for (const rel of localFiles) {
  const localSize = fs.statSync(path.join(dist, rel)).size;
  const remoteSize = remote.get(rel);
  if (alwaysUpload.has(rel) || remoteSize !== localSize) {
    toUpload.push(rel);
  }
}
log(`файлов в сборке: ${localFiles.length}, к загрузке: ${toUpload.length}`);
if (toUpload.length > 0) log(`к загрузке: ${toUpload.join(', ')}`);

// 3. Заливка дельты во временную папку на роутере (RAM), с сохранением структуры каталогов
ssh('rm -rf /tmp/rb-deploy /tmp/rb-prev && mkdir -p /tmp/rb-deploy /tmp/rb-prev');
const byDir = new Map();
for (const rel of toUpload) {
  const dir = path.posix.dirname(rel);
  const key = dir === '.' ? '' : dir;
  if (!byDir.has(key)) byDir.set(key, []);
  byDir.get(key).push(path.posix.basename(rel));
}
for (const [dir, names] of byDir.entries()) {
  const remoteDir = dir ? `/tmp/rb-deploy/${dir}` : '/tmp/rb-deploy';
  ssh(`mkdir -p ${remoteDir}`);
  const localNames = names.map((name) => (dir ? `${dir}/${name}` : name));
  scpUpload(localNames, `${remoteDir}/`, dist);
}

// 4. Установка: сначала остальные файлы, index.html — последним и атомарно (mv)
const installDirs = [...new Set(toUpload.map((rel) => path.posix.dirname(rel)).filter((d) => d !== '.'))];
const nonIndex = toUpload.filter((rel) => rel !== 'index.html');
const installScript = [
  'set -e',
  `cp ${ROUTER.siteRoot}/index.html /tmp/rb-prev/index.html`,
  `cp ${ROUTER.siteRoot}/sw.js /tmp/rb-prev/sw.js 2>/dev/null || true`,
  `cp ${ROUTER.siteRoot}/version.json /tmp/rb-prev/version.json 2>/dev/null || true`,
  `cp ${ROUTER.siteRoot}/manifest.webmanifest /tmp/rb-prev/manifest.webmanifest 2>/dev/null || true`,
  ...installDirs.map((d) => `mkdir -p ${ROUTER.siteRoot}/${d}`),
  ...nonIndex.map((rel) => `cp /tmp/rb-deploy/${rel} ${ROUTER.siteRoot}/${rel}`),
  'sync',
  `cp /tmp/rb-deploy/index.html ${ROUTER.siteRoot}/index.html.tmp`,
  `mv ${ROUTER.siteRoot}/index.html.tmp ${ROUTER.siteRoot}/index.html`,
  'sync',
  'echo INSTALLED',
].join(' && ');
const installOut = ssh(installScript);
if (!installOut.includes('INSTALLED')) fail(`установка не подтверждена: ${installOut}`);
log('файлы установлены на флешку роутера');

// 5. Проверка 1: на роутере лежат все файлы сборки с правильными размерами
let allFilesMatch = true;
try {
  const after = remoteSizes();
  for (const rel of localFiles) {
    const localSize = fs.statSync(path.join(dist, rel)).size;
    if (after.get(rel) !== localSize) {
      allFilesMatch = false;
      log(`не совпадает на роутере: ${rel} (локально ${localSize}, на роутере ${after.get(rel) ?? 'нет'})`);
    }
  }
} catch (err) {
  allFilesMatch = false;
  log(`не удалось перечитать файлы роутера: ${String(err?.message || err)}`);
}

// 6. Проверка 2: роутер и публичный сайт отдают новый бандл и новые чанки/страницы
const bundleName = bundleRel.split('/').pop();
const base = ROUTER.localUrl.replace(/\/$/, '');
const pageChecks = [ROUTER.localUrl, ROUTER.publicUrl].filter(Boolean);
const probePaths = [
  '',
  bundleRel,
  ...(styleRel ? [styleRel] : []),
  ...toUpload.filter((rel) => rel.startsWith('assets/') && /\.(js|css)$/.test(rel) && rel !== bundleRel && rel !== styleRel),
  'help.html',
  'help/help-01.jpg',
  'manifest.webmanifest',
  'sw.js',
  'version.json',
];
let verified = allFilesMatch;
if (verified) {
  for (let attempt = 1; attempt <= 6 && verified; attempt += 1) {
    verified = true;
    for (const url of pageChecks) {
      const page = await fetchText(url);
      if (!page.ok || !page.text.includes(bundleName)) {
        verified = false;
        log(`попытка ${attempt}: ${url} ещё не отдаёт ${bundleName} (status ${page.status})`);
        break;
      }
    }
    if (!verified) {
      await sleep(2000);
      continue;
    }
    for (const rel of probePaths) {
      if (!rel) continue;
      const res = await fetchText(`${base}/${rel}`);
      if (!res.ok || res.text.length === 0) {
        verified = false;
        log(`попытка ${attempt}: ${base}/${rel} недоступен (status ${res.status})`);
        break;
      }
    }
    if (!verified) await sleep(2000);
  }
}

if (!verified) {
  log('откат служебных файлов на предыдущую версию…');
  try {
    ssh(
      [
        'cp /tmp/rb-prev/index.html ' + ROUTER.siteRoot + '/index.html',
        'cp /tmp/rb-prev/sw.js ' + ROUTER.siteRoot + '/sw.js 2>/dev/null || true',
        'cp /tmp/rb-prev/version.json ' + ROUTER.siteRoot + '/version.json 2>/dev/null || true',
        'cp /tmp/rb-prev/manifest.webmanifest ' + ROUTER.siteRoot + '/manifest.webmanifest 2>/dev/null || true',
        'sync',
      ].join(' && ')
    );
  } catch {
    // ignore
  }
  ssh('rm -rf /tmp/rb-deploy /tmp/rb-prev || true');
  fail('новая сборка не подтвердилась на роутере/сайте — служебные файлы возвращены на предыдущую версию.');
}

ssh('rm -rf /tmp/rb-deploy /tmp/rb-prev || true');

// 7. Очистка устаревших хешированных файлов прошлых сборок (только assets/ и старые workbox в корне)
const keepOld = process.argv.includes('--keep-old');
if (!keepOld) {
  try {
    const localAssetSet = new Set(localFiles.filter((rel) => rel.startsWith('assets/')).map((rel) => rel.slice('assets/'.length)));
    const localRootSet = new Set(localFiles.filter((rel) => !rel.includes('/')));
    const staleAssetsPattern =
      /^(?:index-[A-Za-z0-9_-]+\.(?:js|css)|[A-Za-z]+-[A-Za-z0-9_-]+\.(?:js|css)|__vite-browser-external-[A-Za-z0-9_-]+\.js|workbox-window\.prod\.es5-[A-Za-z0-9_-]+\.js)$/;
    const remoteAssets = ssh(`ls -1 ${ROUTER.siteRoot}/assets 2>/dev/null || true`)
      .split(/\s+/)
      .filter(Boolean);
    const remoteRoot = ssh(`ls -1 ${ROUTER.siteRoot} 2>/dev/null || true`)
      .split(/\s+/)
      .filter(Boolean);
    const staleAssets = remoteAssets.filter((name) => !localAssetSet.has(name) && staleAssetsPattern.test(name));
    const staleWorkbox = remoteRoot.filter(
      (name) => /^workbox-[A-Za-z0-9_-]+\.js$/.test(name) && !localRootSet.has(name)
    );
    const staleAll = [
      ...staleAssets.map((name) => `${ROUTER.siteRoot}/assets/${name}`),
      ...staleWorkbox.map((name) => `${ROUTER.siteRoot}/${name}`),
    ];
    if (staleAll.length > 0) {
      ssh(`rm -f ${staleAll.join(' ')} && sync`);
      log(`очищено устаревших файлов: ${staleAll.length} (${[...staleAssets, ...staleWorkbox].join(', ')})`);
    } else {
      log('устаревших файлов прошлых сборок нет');
    }
  } catch (err) {
    log(`очистку старых файлов пропустил: ${String(err?.message || err)}`);
  }
}

log(`готово: ${pageChecks.join(' и ')} отдают ${bundleName} (${versionInfo?.stamp || ''}), проверено файлов: ${localFiles.length}`);
