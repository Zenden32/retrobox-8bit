import { strToU8, zipSync } from 'fflate';
import type { BrowserIndexedGame } from './networkShareClient';

export interface GamelistExportEntry {
  relPath: string;
  fileName: string;
  title: string;
  description?: string;
  developer?: string;
  year?: string;
  genre?: string;
  players?: string;
  coverUrl?: string | null;
  thumbnailUrl?: string | null;
}

export interface GamelistExportProgress {
  phase: 'images' | 'zipping';
  done: number;
  total: number;
  downloadedImages: number;
  currentTitle: string;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeRelativeRomPath(rawPath: string): string {
  const norm = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = norm.split('/').filter(Boolean);
  // Strip top-level picked folder name so paths stay relative to the ROM root
  const rel = parts.length > 1 ? parts.slice(1).join('/') : norm;
  return rel.startsWith('./') ? rel : `./${rel}`;
}

function toSafeImageStem(fileName: string, idx: number): string {
  const noExt = fileName.replace(/\.[a-z0-9]+$/i, '');
  const safe = noExt
    .replace(/[^a-zA-Z0-9а-яА-ЯёЁ._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return safe || `game_${idx + 1}`;
}

function formatReleaseDateXml(year?: string): string | null {
  if (!year) return null;
  const m = year.match(/\b(19\d{2}|20\d{2})\b/);
  return m ? `${m[1]}0101T000000` : null;
}

export function browserGamesToExportEntries(games: BrowserIndexedGame[]): GamelistExportEntry[] {
  return games.map((g) => {
    const cover = g.remoteCoverUrl || g.coverObjectUrl || g.screenshots?.[0] || null;
    const secondShot =
      g.screenshots && g.screenshots.length > 1 && g.screenshots[1] !== cover
        ? g.screenshots[1]
        : null;
    return {
      relPath: normalizeRelativeRomPath(g.relativePath || g.fileName),
      fileName: g.fileName,
      title: g.title,
      description: g.description,
      developer: g.developer,
      year: g.year,
      genre: g.genre,
      players: g.players,
      coverUrl: cover,
      thumbnailUrl: secondShot,
    };
  });
}

export function buildGamelistXmlString(entries: GamelistExportEntry[]): string {
  const lines: string[] = ['<?xml version="1.0" encoding="UTF-8"?>', '<gameList>'];

  for (const e of entries) {
    lines.push('  <game>');
    lines.push(`    <path>${escapeXml(e.relPath)}</path>`);
    lines.push(`    <name>${escapeXml(e.title)}</name>`);
    if (e.description && e.description.trim()) {
      lines.push(`    <desc>${escapeXml(e.description.trim())}</desc>`);
    }
    if (e.coverUrl && e.coverUrl.trim()) {
      lines.push(`    <image>${escapeXml(e.coverUrl.trim())}</image>`);
    }
    if (e.thumbnailUrl && e.thumbnailUrl.trim()) {
      lines.push(`    <thumbnail>${escapeXml(e.thumbnailUrl.trim())}</thumbnail>`);
    }
    const relDate = formatReleaseDateXml(e.year);
    if (relDate) {
      lines.push(`    <releasedate>${relDate}</releasedate>`);
    }
    if (e.developer && e.developer.trim()) {
      lines.push(`    <developer>${escapeXml(e.developer.trim())}</developer>`);
      lines.push(`    <publisher>${escapeXml(e.developer.trim())}</publisher>`);
    }
    if (e.genre && e.genre.trim()) {
      lines.push(`    <genre>${escapeXml(e.genre.trim())}</genre>`);
    }
    if (e.players && e.players.trim()) {
      lines.push(`    <players>${escapeXml(e.players.trim())}</players>`);
    }
    lines.push('  </game>');
  }

  lines.push('</gameList>', '');
  return lines.join('\n');
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadGamelistXml(entries: GamelistExportEntry[], folderLabel?: string): void {
  const sanitizeExportUrl = (u?: string | null): string | null => {
    if (!u) return null;
    const t = u.trim();
    if (!t || t.startsWith('blob:') || /^\/api\//i.test(t)) return null;
    return t;
  };
  const cleanEntries = entries.map((e) => ({
    ...e,
    coverUrl: sanitizeExportUrl(e.coverUrl),
    thumbnailUrl: sanitizeExportUrl(e.thumbnailUrl),
  }));
  const xml = buildGamelistXmlString(cleanEntries);
  const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' });
  const prefix = folderLabel
    ? `${folderLabel.replace(/[^a-zA-Z0-9а-яА-ЯёЁ._-]+/g, '_').slice(0, 32)}_`
    : '';
  triggerBlobDownload(blob, `${prefix}gamelist.xml`);
}

function extFromContentType(ct: string, fallbackUrl: string): string {
  const low = ct.toLowerCase();
  if (low.includes('jpeg') || low.includes('jpg')) return '.jpg';
  if (low.includes('webp')) return '.webp';
  if (low.includes('png')) return '.png';
  const m = fallbackUrl.toLowerCase().match(/\.(png|jpe?g|webp)(?:\?|$)/);
  if (m) return m[1] === 'jpeg' ? '.jpg' : `.${m[1]}`;
  return '.png';
}

async function fetchImageBytesSafe(
  url: string,
  signal?: AbortSignal
): Promise<{ bytes: Uint8Array; ext: string } | null> {
  const tryFetch = async (target: string): Promise<{ bytes: Uint8Array; ext: string } | null> => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    const onParentAbort = () => ctrl.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });
    try {
      const res = await fetch(target, { signal: ctrl.signal });
      if (!res.ok) return null;
      const ct = res.headers.get('content-type') || '';
      if (!ct.toLowerCase().startsWith('image/') && !target.startsWith('blob:')) return null;
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.byteLength < 256 || buf.byteLength > 4 * 1024 * 1024) return null;
      return { bytes: buf, ext: extFromContentType(ct, url) };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onParentAbort);
    }
  };

  // Direct fetch (works for blob: object URLs, same-origin router URLs, and CORS-enabled CDNs)
  const direct = await tryFetch(url);
  if (direct) return direct;

  // Fallback through server image proxy if available (when running Node backend)
  if (/^https?:\/\//i.test(url)) {
    const proxied = await tryFetch(`/api/proxy/image?url=${encodeURIComponent(url)}`);
    if (proxied) return proxied;
  }

  return null;
}

export async function downloadGamelistWithMediaZip(
  entries: GamelistExportEntry[],
  options: {
    folderLabel?: string;
    signal?: AbortSignal;
    onProgress?: (p: GamelistExportProgress) => void;
  } = {}
): Promise<{ downloadedImages: number; totalGames: number }> {
  const zipEntries: Record<string, Uint8Array> = {};
  const finalEntries: GamelistExportEntry[] = entries.map((e) => ({ ...e }));

  const tasks = entries
    .map((entry, idx) => ({ entry, idx }))
    .filter(({ entry }) => Boolean(entry.coverUrl || entry.thumbnailUrl));

  let done = 0;
  let downloadedImages = 0;
  const total = tasks.length;
  let cursor = 0;
  const concurrency = 6;

  const worker = async () => {
    while (cursor < tasks.length) {
      if (options.signal?.aborted) break;
      const myIdx = cursor++;
      const { entry, idx } = tasks[myIdx];
      const stem = toSafeImageStem(entry.fileName, idx);

      if (entry.coverUrl) {
        const img = await fetchImageBytesSafe(entry.coverUrl, options.signal);
        if (img) {
          const zipPath = `images/${stem}-image${img.ext}`;
          zipEntries[zipPath] = img.bytes;
          finalEntries[idx].coverUrl = `./${zipPath}`;
          downloadedImages++;
        } else if (entry.coverUrl.startsWith('blob:')) {
          finalEntries[idx].coverUrl = null;
        }
      }

      if (entry.thumbnailUrl && entry.thumbnailUrl !== entry.coverUrl) {
        const thumb = await fetchImageBytesSafe(entry.thumbnailUrl, options.signal);
        if (thumb) {
          const zipPath = `images/${stem}-thumb${thumb.ext}`;
          zipEntries[zipPath] = thumb.bytes;
          finalEntries[idx].thumbnailUrl = `./${zipPath}`;
          downloadedImages++;
        } else if (entry.thumbnailUrl.startsWith('blob:')) {
          finalEntries[idx].thumbnailUrl = null;
        }
      }

      done++;
      options.onProgress?.({
        phase: 'images',
        done,
        total,
        downloadedImages,
        currentTitle: entry.title,
      });
    }
  };

  if (total > 0) {
    await Promise.all(Array.from({ length: Math.min(concurrency, total) }, () => worker()));
  }

  options.onProgress?.({
    phase: 'zipping',
    done: total,
    total,
    downloadedImages,
    currentTitle: 'Упаковка архива ZIP...',
  });

  const xml = buildGamelistXmlString(finalEntries);
  zipEntries['gamelist.xml'] = strToU8(xml);
  zipEntries['КАК_ИСПОЛЬЗОВАТЬ.txt'] = strToU8(
    [
      'РетроБокс 8-Бит — готовый пакет метаданных (gamelist.xml + обложки)',
      '',
      '1. Распакуйте содержимое этого архива (gamelist.xml и папку images/) прямо в вашу папку с ROM-файлами на USB-диске роутера или ПК.',
      '2. Откройте эту папку в РетроБоксе («Каталог → Мои игры → Источники» → «Обзор...» или «Каталог игр» → «URL / DAT»).',
      '3. Все обложки, скриншоты и описания подгрузятся мгновенно и будут работать даже без интернета.',
      '',
    ].join('\n')
  );

  const zipped = zipSync(zipEntries, { level: 1 });
  const blob = new Blob([zipped], { type: 'application/zip' });
  const safeName = (options.folderLabel || 'retrobox')
    .replace(/[^a-zA-Z0-9а-яА-ЯёЁ._-]+/g, '_')
    .slice(0, 40);
  triggerBlobDownload(blob, `${safeName}_gamelist_media.zip`);

  return { downloadedImages, totalGames: entries.length };
}
