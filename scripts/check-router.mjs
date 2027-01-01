import fs from 'node:fs';
import path from 'node:path';
import { ROUTER, fetchText } from './router-lib.mjs';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const checks = [];
let failed = 0;

function check(name, ok, detail = '') {
  checks.push({ name, ok, detail });
  if (!ok) failed++;
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
}

const versionFile = path.join(dist, 'version.json');
const indexFile = path.join(dist, 'index.html');
const hasDist = fs.existsSync(versionFile) && fs.existsSync(indexFile);

if (!hasDist) {
  console.error('[verify-router] нет собранного dist/ — выполните npm run build.');
  process.exit(1);
}

const versionInfo = JSON.parse(fs.readFileSync(versionFile, 'utf8'));
const html = fs.readFileSync(indexFile, 'utf8');
const bundleRel = (html.match(/assets\/index-[A-Za-z0-9_-]+\.js/) || [])[0];
const bundleName = bundleRel ? bundleRel.split('/').pop() : '';
const base = ROUTER.localUrl.replace(/\/$/, '');

console.log(`[verify-router] локальная сборка: ${versionInfo.stamp || '?'}, бандл ${bundleName || '?'}`);
console.log(`[verify-router] роутер: ${ROUTER.localUrl}${ROUTER.publicUrl ? `, сайт: ${ROUTER.publicUrl}` : ' (ROUTER_PUBLIC_URL не задан — публичный адрес не проверяю)'}`);

const page = await fetchText(ROUTER.localUrl, 15000);
check('роутер отдаёт index.html', page.ok && page.text.includes(bundleName), `HTTP ${page.status}`);

const remoteVersion = await fetchText(`${base}/version.json`, 15000);
let remoteStamp = '';
try {
  remoteStamp = JSON.parse(remoteVersion.text).stamp || '';
} catch {
  // ignore
}
check('версия на роутере совпадает с локальной', remoteVersion.ok && remoteStamp === versionInfo.stamp, remoteStamp || `HTTP ${remoteVersion.status}`);

for (const rel of [bundleRel, 'manifest.webmanifest', 'sw.js', 'help.html', 'help/help-01.jpg'].filter(Boolean)) {
  const res = await fetchText(`${base}/${rel}`, 20000);
  check(`роутер отдаёт ${rel}`, res.ok && res.text.length > 0, `HTTP ${res.status}, ${res.text.length} байт`);
}

const pack = await fetchText(`${base}/roms/retrobox-catalog.json`, 30000);
let packCount = 0;
try {
  const parsed = JSON.parse(pack.text);
  packCount = Array.isArray(parsed.games) ? parsed.games.length : 0;
} catch {
  packCount = 0;
}
check('офлайн-пак /roms/retrobox-catalog.json доступен', pack.ok && packCount > 0, packCount ? `игр: ${packCount}` : `HTTP ${pack.status}`);

if (ROUTER.publicUrl) {
  const pubBase = ROUTER.publicUrl.replace(/\/$/, '');
  const pubPage = await fetchText(ROUTER.publicUrl, 20000);
  check('публичный сайт отдаёт новый index.html', pubPage.ok && pubPage.text.includes(bundleName), `HTTP ${pubPage.status}`);
  if (bundleRel) {
    const pubBundle = await fetchText(`${pubBase}/${bundleRel}`, 20000);
    check('публичный сайт отдаёт новый бандл', pubBundle.ok && pubBundle.text.length > 0, `HTTP ${pubBundle.status}`);
  }
}

console.log(`\n[verify-router] пройдено ${checks.length - failed} из ${checks.length}`);
process.exit(failed === 0 ? 0 : 1);
