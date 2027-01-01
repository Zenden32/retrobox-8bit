import fs from 'fs/promises';
import path from 'path';
import { emuLandFetchText } from './emuLand.ts';
import {
  parseBrowseFcontainers,
  parseEmuLandTotalPages,
  PLATFORM_TO_EMULAND,
} from './emuLandParser.ts';
import type { InternetGameEntry, ServerPlatformId } from './parsers.ts';

const INDEX_DIR = path.join(process.cwd(), '.retrobox-cache', 'emuland-index');
const INDEX_TTL_MS = 12 * 60 * 60 * 1000;
const CRAWL_CONCURRENCY = 4;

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

export interface EmuLandIndexState {
  platform: string;
  ready: boolean;
  building: boolean;
  fetchedAt: number;
  entries: EmuLandIndexEntry[];
  pagesDone: number;
  pagesTotal: number;
  currentSection: string;
}

const states = new Map<string, EmuLandIndexState>();
const builds = new Map<string, Promise<void>>();

function emptyState(platform: string): EmuLandIndexState {
  return {
    platform,
    ready: false,
    building: false,
    fetchedAt: 0,
    entries: [],
    pagesDone: 0,
    pagesTotal: 0,
    currentSection: '',
  };
}

function getState(platform: string): EmuLandIndexState {
  let st = states.get(platform);
  if (!st) {
    st = emptyState(platform);
    states.set(platform, st);
  }
  return st;
}

function indexPath(platform: string): string {
  return path.join(INDEX_DIR, `${platform}.json`);
}

async function readDiskIndex(
  platform: string
): Promise<{ fetchedAt: number; entries: EmuLandIndexEntry[] } | null> {
  try {
    const raw = await fs.readFile(indexPath(platform), 'utf-8');
    const data = JSON.parse(raw) as { fetchedAt?: number; entries?: EmuLandIndexEntry[] };
    if (!data || !Array.isArray(data.entries) || !data.fetchedAt) return null;
    return { fetchedAt: data.fetchedAt, entries: data.entries };
  } catch {
    return null;
  }
}

async function writeDiskIndex(
  platform: string,
  entries: EmuLandIndexEntry[],
  fetchedAt: number
): Promise<void> {
  try {
    await fs.mkdir(INDEX_DIR, { recursive: true });
    await fs.writeFile(
      indexPath(platform),
      JSON.stringify({ fetchedAt, entries }),
      'utf-8'
    );
  } catch {
    // Disk cache is best-effort
  }
}

async function crawlPlatform(platform: string, st: EmuLandIndexState): Promise<void> {
  const route = PLATFORM_TO_EMULAND[platform] || PLATFORM_TO_EMULAND.nes;
  const basePath = route.basePath;
  const plat: ServerPlatformId = route.platform;
  const byPath = new Map<string, EmuLandIndexEntry>();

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
    st.entries = Array.from(byPath.values());
  };

  for (const section of EMULAND_SECTIONS) {
    st.currentSection = section;
    let firstHtml = '';
    try {
      firstHtml = await emuLandFetchText(`${basePath}/roms/${section}`);
    } catch {
      continue;
    }
    const totalPages = Math.max(1, parseEmuLandTotalPages(firstHtml));
    st.pagesTotal += totalPages;
    addHtml(firstHtml, section);
    st.pagesDone++;

    const remaining: number[] = [];
    for (let p = 2; p <= totalPages; p++) remaining.push(p);
    let cursor = 0;
    const worker = async () => {
      while (cursor < remaining.length) {
        const pageNum = remaining[cursor++];
        try {
          const html = await emuLandFetchText(`${basePath}/roms/${section}/${pageNum}`);
          addHtml(html, section);
        } catch {
          // Skip failed page
        }
        st.pagesDone++;
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(CRAWL_CONCURRENCY, remaining.length) }, worker)
    );
  }

  st.entries = Array.from(byPath.values());
  st.fetchedAt = Date.now();
  st.ready = true;
}

export async function ensureEmuLandIndex(
  platform: string,
  options?: { force?: boolean }
): Promise<EmuLandIndexState> {
  const key = EMULAND_PLATFORMS.includes(platform) ? platform : 'nes';
  const st = getState(key);
  const force = Boolean(options?.force);

  if (!force && st.ready && Date.now() - st.fetchedAt < INDEX_TTL_MS) {
    return st;
  }

  if (!force && !st.ready) {
    const disk = await readDiskIndex(key);
    if (disk && Date.now() - disk.fetchedAt < INDEX_TTL_MS) {
      st.entries = disk.entries;
      st.fetchedAt = disk.fetchedAt;
      st.ready = true;
      return st;
    }
    if (disk && disk.entries.length > st.entries.length) {
      st.entries = disk.entries;
    }
  }

  if (!builds.has(key)) {
    st.building = true;
    st.pagesDone = 0;
    st.pagesTotal = 0;
    const promise = crawlPlatform(key, st)
      .catch(() => {
        // Keep whatever was collected
        if (st.entries.length > 0) {
          st.fetchedAt = Date.now();
          st.ready = true;
        }
      })
      .finally(() => {
        st.building = false;
        builds.delete(key);
        void writeDiskIndex(key, st.entries, st.fetchedAt || Date.now());
      });
    builds.set(key, promise);
  }

  return st;
}

export async function waitForEmuLandIndex(
  platform: string,
  timeoutMs = 60000
): Promise<EmuLandIndexState> {
  const key = EMULAND_PLATFORMS.includes(platform) ? platform : 'nes';
  const st = await ensureEmuLandIndex(key);
  const pending = builds.get(key);
  if (pending) {
    await Promise.race([
      pending,
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  }
  return getState(key);
}

export function getEmuLandIndexStatus(platforms: string[]): Record<
  string,
  { ready: boolean; building: boolean; count: number; pagesDone: number; pagesTotal: number; currentSection: string; fetchedAt: number }
> {
  const out: Record<
    string,
    { ready: boolean; building: boolean; count: number; pagesDone: number; pagesTotal: number; currentSection: string; fetchedAt: number }
  > = {};
  for (const p of platforms) {
    const key = EMULAND_PLATFORMS.includes(p) ? p : 'nes';
    const st = getState(key);
    out[key] = {
      ready: st.ready,
      building: st.building,
      count: st.entries.length,
      pagesDone: st.pagesDone,
      pagesTotal: st.pagesTotal,
      currentSection: st.currentSection,
      fetchedAt: st.fetchedAt,
    };
  }
  return out;
}

export function filterEmuLandIndexEntries(
  entries: EmuLandIndexEntry[],
  options: { q?: string; section?: string }
): EmuLandIndexEntry[] {
  const q = (options.q || '').trim().toLowerCase();
  const section = (options.section || 'top').toLowerCase();

  let list = entries;
  if (q) {
    list = entries.filter((e) => {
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
  if (section === 'top' || section === 'best') {
    return entries.filter((e) => e.sections.includes(section));
  }
  return entries.filter((e) => e.sections.includes(section));
}
