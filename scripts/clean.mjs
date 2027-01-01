import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const targets = ['dist', 'dev-dist', 'coverage', 'server.js'];

let removed = 0;
for (const rel of targets) {
  const full = path.join(root, rel);
  if (fs.existsSync(full)) {
    fs.rmSync(full, { recursive: true, force: true });
    console.log(`[clean] удалено: ${rel}`);
    removed++;
  }
}
if (removed === 0) console.log('[clean] нечего удалять');
