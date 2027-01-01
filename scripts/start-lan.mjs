import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const port = Number(process.env.PORT) || 3000;
const extraArgs = process.argv.slice(2);

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const info of list || []) {
      if (info.family === 'IPv4' && !info.internal) out.push(info.address);
    }
  }
  return out;
}

const addrs = lanAddresses();
console.log(`[lan] Запуск RetroBox с доступом из локальной сети (HOST=0.0.0.0, порт ${port})`);
console.log(`[lan] На этом ПК:  http://localhost:${port}/`);
for (const ip of addrs) {
  console.log(`[lan] С телефона/ТВ/другого ПК: http://${ip}:${port}/`);
}
console.log('[lan] Остановить сервер: Ctrl+C');

const child = spawn('npx', ['tsx', 'server.ts', ...extraArgs], {
  cwd: root,
  env: { ...process.env, HOST: '0.0.0.0', PORT: String(port) },
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
