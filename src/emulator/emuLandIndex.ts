import { emuLandFetchTextProxy, toEmuLandProxyUrl } from './emuLandCatalog';
import {
  parseBrowseFcontainers,
  parseEmuLandTotalPages,
  PLATFORM_TO_EMULAND,
} from '../../server/emuLandParser';
import type { InternetGameEntry, ServerPlatformId } from '../../server/parsers';

const DB_NAME = 'retrobox_emuland_index';
const STORE_NAME = 'indexes';
const INDEX_TTL_MS = 12 * 60 * 60 * 1000;
const CRAWL_CONCURRENCY = 3;

export const EMULAND_SECTIONS = [
  'top',
  'best',
  '0-9',
  ...'abcdefghijklmnopqrstuvwxyz'.split(''),
  'misc',
  'homebrew',
];

export const EMULAND_PLATFORMS = ['nes', 'md', 'snes', 'gb', 'gbc', 'gba', 'sms'];

export interface EmuLandIndexEntry extends InternetGameEntry {
  sections: string[];
}

export interface EmuLandIndexProgress {
  pagesDone: number;
  pagesTotal: number;
  entries: number;
  section: string;
}

const memoryIndexes = new Map<string, { fetchedAt: number; entries: EmuLandIndexEntry[] }>();

function openIndexDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'platform' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readCachedIndex(
  platform: string
): Promise<{ fetchedAt: number; entries: EmuLandIndexEntry[] } | null> {
  try {
    const db = await openIndexDb();
    const row = await new Promise<{ fetchedAt: number; entries: EmuLandIndexEntry[] } | null>(
      (resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(platform);
        req.onsuccess = () => resolve((req.result as { fetchedAt: number; entries: EmuLandIndexEntry[] }) || null);
        req.onerror = () => resolve(null);
      }
    );
    db.close();
    if (!row || !Array.isArray(row.entries) || !row.fetchedAt) return null;
    return row;
  } catch {
    return null;
  }
}

async function writeCachedIndex(
  platform: string,
  entries: EmuLandIndexEntry[],
  fetchedAt: number
): Promise<void> {
  try {
    const db = await openIndexDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({ platform, fetchedAt, entries });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
    db.close();
  } catch {
    // IndexedDB is best-effort cache
  }
}

async function crawlPlatform(
  platform: string,
  onProgress?: (p: EmuLandIndexProgress) => void
): Promise<EmuLandIndexEntry[]> {
  const route = PLATFORM_TO_EMULAND[platform] || PLATFORM_TO_EMULAND.nes;
  const basePath = route.basePath;
  const plat: ServerPlatformId = route.platform;
  const byPath = new Map<string, EmuLandIndexEntry>();
  let pagesDone = 0;
  let pagesTotal = 0;

  const report = (section: string) => {
    onProgress?.({
      pagesDone,
      pagesTotal,
      entries: byPath.size,
      section,
    });
  };

  const addHtml = (html: string, section: string) => {
    for (const e of parseBrowseFcontainers(html, plat)) {
      if (!e.emulandPath) continue;
      const existing = byPath.get(e.emulandPath);
      if (existing) {
        if (!existing.sections.includes(section)) existing.sections.push(section);
        continue;
      }
      byPath.set(e.emulandPath, { ...e, sections: [section] });
    }
  };

  for (const section of EMULAND_SECTIONS) {
    let firstHtml = '';
    try {
      firstHtml = await emuLandFetchTextProxy(`${basePath}/roms/${section}`);
    } catch {
      continue;
    }
    const totalPages = Math.max(1, parseEmuLandTotalPages(firstHtml));
    pagesTotal += totalPages;
    addHtml(firstHtml, section);
    pagesDone++;
    report(section);

    const remaining: number[] = [];
    for (let p = 2; p <= totalPages; p++) remaining.push(p);
    let cursor = 0;
    const worker = async () => {
      while (cursor < remaining.length) {
        const pageNum = remaining[cursor++];
        try {
          const html = await emuLandFetchTextProxy(`${basePath}/roms/${section}/${pageNum}`);
          addHtml(html, section);
        } catch {
          // Skip failed page
        }
        pagesDone++;
        report(section);
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(CRAWL_CONCURRENCY, remaining.length) }, worker)
    );
  }

  return Array.from(byPath.values());
}

export async function getEmuLandIndexClient(
  platform: string,
  options?: {
    force?: boolean;
    onProgress?: (p: EmuLandIndexProgress) => void;
  }
): Promise<{ entries: EmuLandIndexEntry[]; fetchedAt: number }> {
  const key = EMULAND_PLATFORMS.includes(platform) ? platform : 'nes';
  const force = Boolean(options?.force);

  if (!force) {
    const mem = memoryIndexes.get(key);
    if (mem && Date.now() - mem.fetchedAt < INDEX_TTL_MS) {
      return mem;
    }
    const cached = await readCachedIndex(key);
    if (cached && Date.now() - cached.fetchedAt < INDEX_TTL_MS) {
      memoryIndexes.set(key, cached);
      return cached;
    }
  }

  const entries = await crawlPlatform(key, options?.onProgress);
  const fetchedAt = Date.now();
  memoryIndexes.set(key, { fetchedAt, entries });
  void writeCachedIndex(key, entries, fetchedAt);
  return { entries, fetchedAt };
}

export function filterEmuLandIndexEntries(
  entries: EmuLandIndexEntry[],
  options: { q?: string; section?: string }
): EmuLandIndexEntry[] {
  const q = (options.q || '').trim().toLowerCase();
  const section = (options.section || 'top').toLowerCase();

  if (q) {
    const list = entries.filter((e) => {
      const hay = `${e.title} ${e.genre} ${e.developer}`.toLowerCase();
      return hay.includes(q);
    });
    return [...list].sort((a, b) => {
      const aStart = a.title.toLowerCase().startsWith(q) ? 0 : 1;
      const bStart = b.title.toLowerCase().startsWith(q) ? 0 : 1;
      if (aStart !== bStart) return aStart - bStart;
      return a.title.localeCompare(b.title, 'ru', { sensitivity: 'base' });
    });
  }

  if (section === 'all') {
    return [...entries].sort((a, b) => a.title.localeCompare(b.title, 'ru', { sensitivity: 'base' }));
  }
  return entries.filter((e) => e.sections.includes(section));
}

export function mapEmuLandIndexEntryToItem(entry: EmuLandIndexEntry): {
  id: string;
  source: 'emuland';
  sourceLabel: string;
  platform: InternetGameEntry['platform'];
  platformLabel: string;
  title: string;
  description: string;
  developer: string;
  year: string;
  genre: string;
  players: string;
  coverUrl: string | null;
  screenshots: string[];
  romUrl: null;
  romFileName: string | null;
  emulandPath?: string;
  archiveSearchHint: string;
  pageUrl?: string;
} {
  return {
    id: entry.id,
    source: 'emuland',
    sourceLabel: 'Emu-Land.net',
    platform: entry.platform,
    platformLabel: entry.platformLabel,
    title: entry.title,
    description: entry.description,
    developer: entry.developer,
    year: entry.year,
    genre: entry.genre,
    players: entry.players,
    coverUrl: toEmuLandProxyUrl(entry.coverUrl),
    screenshots: (entry.screenshots || [])
      .map((s) => toEmuLandProxyUrl(s))
      .filter((s): s is string => Boolean(s)),
    romUrl: null,
    romFileName: entry.romFileName,
    emulandPath: entry.emulandPath,
    archiveSearchHint: entry.archiveSearchHint || entry.title,
    pageUrl: entry.pageUrl,
  };
}
