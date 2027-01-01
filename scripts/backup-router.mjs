import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROUTER, scpDownloadDir, ssh } from './router-lib.mjs';

const root = path.resolve(import.meta.dirname, '..');
const backupDir = path.join(root, 'backups', 'router');
const keepCount = 7;

function log(message) {
  console.log(`[backup] ${message}`);
}

function dirSize(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    total += entry.isDirectory() ? dirSize(full) : fs.statSync(full).size;
  }
  return total;
}

const stamp = new Date()
  .toISOString()
  .replace(/[-:]/g, '')
  .replace(/\..+/, '')
  .replace('T', '-');
const localTar = path.join(backupDir, `retrobox-router-${stamp}.tgz`);
const staging = path.join(backupDir, `.staging-${stamp}`);

fs.mkdirSync(backupDir, { recursive: true });
fs.rmSync(staging, { recursive: true, force: true });
fs.mkdirSync(staging, { recursive: true });

try {
  // BusyBox tar на роутере не умеет создавать архивы, поэтому копируем файлы
  // по scp во временную папку на ПК и упаковываем уже локально.
  log('скачиваю сайт и конфиги nginx с роутера…');
  scpDownloadDir(`${ROUTER.siteRoot}`, staging);
  scpDownloadDir(`${ROUTER.nginxDir}/retrobox.d`, staging);
  scpDownloadDir(`${ROUTER.nginxDir}/retrobox-nginx.conf`, staging);

  const wwwDir = path.join(staging, 'retrobox');
  if (!fs.existsSync(path.join(wwwDir, 'index.html'))) {
    throw new Error('на роутере не найден сайт /opt/var/www/retrobox/index.html');
  }
  log(`скачано ${(dirSize(staging) / 1024 / 1024).toFixed(1)} МБ`);

  // GNU tar принимает «C:\...» за удалённый хост, поэтому пакуем из папки
  // с относительными именами и переносим готовый архив на место.
  const tmpTarName = `.tmp-backup-${stamp}.tgz`;
  execFileSync('tar', ['-czf', path.join('..', tmpTarName), '.'], { cwd: staging, stdio: ['ignore', 'pipe', 'pipe'] });
  fs.renameSync(path.join(backupDir, tmpTarName), localTar);
  const size = fs.statSync(localTar).size;
  log(`сохранено: ${localTar} (${(size / 1024 / 1024).toFixed(1)} МБ)`);
} finally {
  fs.rmSync(staging, { recursive: true, force: true });
}

const all = fs
  .readdirSync(backupDir)
  .filter((name) => /^retrobox-router-.*\.tgz$/.test(name))
  .sort()
  .reverse();
for (const old of all.slice(keepCount)) {
  fs.rmSync(path.join(backupDir, old), { force: true });
  log(`удалён старый бэкап: ${old}`);
}
log(`в папке ${path.relative(root, backupDir)} хранится ${Math.min(all.length, keepCount)} последних копий`);
