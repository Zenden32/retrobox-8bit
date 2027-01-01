import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

export const ROUTER = {
  host: process.env.ROUTER_HOST || '192.168.1.1',
  port: String(process.env.ROUTER_PORT || '222'),
  user: process.env.ROUTER_USER || 'root',
  localUrl: process.env.ROUTER_LOCAL_URL || 'http://192.168.1.1:8089/',
  publicUrl: process.env.ROUTER_PUBLIC_URL || '',
  siteRoot: '/opt/var/www/retrobox',
  nginxDir: '/opt/etc/nginx',
};

export function routerEnv() {
  const env = { ...process.env };
  if (!process.env.ROUTER_ASKPASS) {
    const askpass = path.join(os.homedir(), '.retrobox', 'askpass.sh');
    if (fs.existsSync(askpass)) {
      env.SSH_ASKPASS = askpass;
      env.SSH_ASKPASS_REQUIRE = 'force';
      env.DISPLAY = env.DISPLAY || ':0';
    }
  }
  return env;
}

export function ssh(command) {
  return execFileSync(
    'ssh',
    [
      '-o',
      'StrictHostKeyChecking=no',
      '-o',
      'ConnectTimeout=12',
      '-p',
      ROUTER.port,
      `${ROUTER.user}@${ROUTER.host}`,
      command,
    ],
    { env: routerEnv(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  );
}

export function scpUpload(localPaths, remoteDir, cwd) {
  // Запускаем из рабочей папки с относительными путями: MSYS scp на Windows
  // не переваривает кириллицу в абсолютных путях вроде C:\Users\...\ретробокс-8-бит.
  execFileSync(
    'scp',
    ['-O', '-P', ROUTER.port, '-o', 'StrictHostKeyChecking=no', ...localPaths, `${ROUTER.user}@${ROUTER.host}:${remoteDir}`],
    { env: routerEnv(), cwd, stdio: ['ignore', 'pipe', 'pipe'] }
  );
}

export function scpDownload(remotePath, localPath) {
  execFileSync(
    'scp',
    ['-O', '-P', ROUTER.port, '-o', 'StrictHostKeyChecking=no', `${ROUTER.user}@${ROUTER.host}:${remotePath}`, localPath],
    { env: routerEnv(), stdio: ['ignore', 'pipe', 'pipe'] }
  );
}

export function scpDownloadDir(remotePath, localDir) {
  execFileSync(
    'scp',
    ['-O', '-r', '-P', ROUTER.port, '-o', 'StrictHostKeyChecking=no', `${ROUTER.user}@${ROUTER.host}:${remotePath}`, localDir],
    { env: routerEnv(), stdio: ['ignore', 'pipe', 'pipe'] }
  );
}

export async function fetchText(url, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'Cache-Control': 'no-cache' },
    });
    return { ok: res.ok, status: res.status, text: await res.text() };
  } catch (err) {
    return { ok: false, status: 0, text: '', error: String(err?.message || err) };
  } finally {
    clearTimeout(timer);
  }
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
