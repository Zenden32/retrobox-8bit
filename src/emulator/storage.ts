import {
  buildRomSourceKeys,
  getCanonicalGameKey,
  getCanonicalMetaKey,
} from './catalogIdentity';
import type { ConsolePlatformId, RetroArchCoreName } from './platforms';
import { isWeakCatalogDescription } from './retroCatalogDb';
import { isValidCachedRomBinary } from './romParser';

export interface StoredRomRecord {
  id: string;
  platform?: ConsolePlatformId;
  preferredCore?: 'jsnes' | RetroArchCoreName;
  title: string;
  fileName: string;
  romBinary: string;
  mapperName: string;
  mirroring: string;
  hasBattery: boolean;
  sizeLabel: string;
  description?: string;
  coverImage?: string;
  screenshots?: string[];
  sourceKey?: string;
  sourceKeys?: string[];
  canonicalKey?: string;
  year?: string;
  developer?: string;
  crc32?: string;
  genre?: string;
  players?: string;
  metaStatus?: 'basic' | 'enriched';
  addedAt: number;
}

export interface SaveStateSlot {
  key: string; // `${romId}:slot:${slotIndex}`
  romId: string;
  slotIndex: number; // 1..5
  updatedAt: number;
  screenshotDataUrl: string;
  consoleRegion: string;
  stateJson: unknown;
}

export interface BatterySramRecord {
  romId: string;
  data: number[];
  updatedAt: number;
}

export interface CapturedScreenshot {
  id: string;
  romId: string;
  gameKey?: string;
  title: string;
  platform: ConsolePlatformId;
  createdAt: number;
  dataUrl: string;
}

export interface SavedCheatRecord {
  id: string;
  code: string;
  label: string;
  enabled: boolean;
}

export interface StoredRomCheats {
  romId: string;
  cheats: SavedCheatRecord[];
  updatedAt: number;
}

export interface UserCollection {
  id: string;
  name: string;
  createdAt: number;
}

export interface GameUserMeta {
  gameKey: string;
  isFavorite: boolean;
  collectionIds: string[];
  lastPlayedAt: number;
  playCount: number;
  title?: string;
  platform?: ConsolePlatformId;
  genre?: string;
  coverUrl?: string;
  customCoverUrl?: string;
  aliases?: string[];
}

export interface StoredNetworkShare {
  id: string;
  baseUrl: string;
  label: string;
  kind: 'webdav' | 'http';
  defaultPlatform: ConsolePlatformId | 'auto';
  hasAuth: boolean;
  addedAt: number;
  lastScanAt: number;
  totalGames: number;
  matchedArtCount: number;
  scanning: boolean;
  error?: string;
  clientSide: true;
}

export interface StoredNetworkGame {
  id: string;
  shareId: string;
  fileUrl: string;
  relativePath: string;
  subfolder: string;
  fileName: string;
  title: string;
  searchTitle: string;
  canonicalKey?: string;
  platform: ConsolePlatformId;
  platformLabel: string;
  sizeKb: number;
  ext: string;
  coverUrl: string | null;
  screenshots: string[];
  description: string;
  developer: string;
  year: string;
  genre: string;
  players: string;
  crc32?: string;
  popRank?: number;
  bestRank?: number;
  metaStatus: 'basic' | 'enriched';
  clientSide: true;
}

const DB_NAME = 'retrobox_nes_db';
const DB_VERSION = 3;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('roms')) {
        db.createObjectStore('roms', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('savestates')) {
        const st = db.createObjectStore('savestates', { keyPath: 'key' });
        st.createIndex('romId', 'romId', { unique: false });
      }
      if (!db.objectStoreNames.contains('sram')) {
        db.createObjectStore('sram', { keyPath: 'romId' });
      }
      if (!db.objectStoreNames.contains('screenshots')) {
        const sc = db.createObjectStore('screenshots', { keyPath: 'id' });
        sc.createIndex('romId', 'romId', { unique: false });
      }
      if (!db.objectStoreNames.contains('cheats')) {
        db.createObjectStore('cheats', { keyPath: 'romId' });
      }
      if (!db.objectStoreNames.contains('userMeta')) {
        db.createObjectStore('userMeta', { keyPath: 'gameKey' });
      }
      if (!db.objectStoreNames.contains('collections')) {
        db.createObjectStore('collections', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('networkShares')) {
        db.createObjectStore('networkShares', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('networkGames')) {
        const ng = db.createObjectStore('networkGames', { keyPath: 'id' });
        ng.createIndex('shareId', 'shareId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllUserRoms(): Promise<StoredRomRecord[]> {
  try {
    const db = await openDb();
    const items = await new Promise<StoredRomRecord[]>((resolve, reject) => {
      const tx = db.transaction('roms', 'readonly');
      const req = tx.objectStore('roms').getAll();
      req.onsuccess = () => {
        resolve((req.result as StoredRomRecord[]) || []);
      };
      req.onerror = () => reject(req.error);
    });
    const badIds: string[] = [];
    const valid = items.filter((r) => {
      const ok = isValidCachedRomBinary(r.fileName, r.romBinary);
      if (!ok) badIds.push(r.id);
      return ok;
    });
    if (badIds.length > 0) {
      const tx = db.transaction('roms', 'readwrite');
      const store = tx.objectStore('roms');
      for (const id of badIds) {
        store.delete(id);
      }
    }
    valid.sort((a, b) => b.addedAt - a.addedAt);
    return valid;
  } catch {
    return [];
  }
}

async function putRomRecord(db: IDBDatabase, record: StoredRomRecord): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('roms', 'readwrite');
    tx.objectStore('roms').put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function patchNetworkGamesClient(
  patches: Array<{ id: string } & Partial<StoredNetworkGame>>
): Promise<void> {
  if (patches.length === 0) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('networkGames', 'readwrite');
      const store = tx.objectStore('networkGames');
      for (const patch of patches) {
        const req = store.get(patch.id);
        req.onsuccess = () => {
          const existing = req.result as StoredNetworkGame | undefined;
          if (existing) {
            store.put({ ...existing, ...patch });
          }
        };
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage errors
  }
}


function isWeakDescription(desc?: string): boolean {
  return isWeakCatalogDescription(desc);
}

export async function saveUserRom(record: StoredRomRecord): Promise<void> {
  const db = await openDb();
  try {
    await putRomRecord(db, record);
  } catch (err) {
    // Retry without bulky optional screenshots/data-URL covers if quota is tight
    const compact: StoredRomRecord = {
      ...record,
      screenshots: undefined,
      coverImage:
        record.coverImage && record.coverImage.length <= 65536 ? record.coverImage : undefined,
    };
    try {
      await putRomRecord(db, compact);
    } catch {
      throw err;
    }
  }
}

export async function upsertUserRom(record: StoredRomRecord): Promise<StoredRomRecord> {
  const existingAll = await getAllUserRoms();
  const incomingSourceKeys = buildRomSourceKeys(record.sourceKey, record.sourceKeys);
  const incomingCanKey =
    record.canonicalKey || getCanonicalGameKey(record.platform, record.title || record.fileName);

  const existing = existingAll.find((r) => {
    if (r.id === record.id) return true;
    if (record.crc32 && r.crc32 && r.crc32.toUpperCase() === record.crc32.toUpperCase()) return true;
    const rKeys = new Set(buildRomSourceKeys(r.sourceKey, r.sourceKeys));
    if (incomingSourceKeys.some((k) => rKeys.has(k))) return true;
    const rCan = r.canonicalKey || getCanonicalGameKey(r.platform, r.title || r.fileName);
    return Boolean(incomingCanKey && rCan === incomingCanKey);
  });

  const mergedSourceKeys = buildRomSourceKeys(
    record.sourceKey || existing?.sourceKey,
    existing?.sourceKeys,
    [existing?.sourceKey, ...incomingSourceKeys]
  );

  const mergedScreenshots = [
    ...new Set([...(record.screenshots || []), ...(existing?.screenshots || [])]),
  ].slice(0, 5);

  const merged: StoredRomRecord = {
    ...(existing || {}),
    ...record,
    id: record.id,
    canonicalKey: incomingCanKey,
    sourceKey: record.sourceKey || existing?.sourceKey || mergedSourceKeys[0],
    sourceKeys: mergedSourceKeys,
    title:
      record.title && !/^game\.|^rom\./i.test(record.title)
        ? record.title
        : existing?.title || record.title,
    description: !isWeakDescription(record.description)
      ? record.description
      : !isWeakDescription(existing?.description)
        ? existing?.description
        : record.description || existing?.description,
    coverImage: record.coverImage || existing?.coverImage,
    screenshots: mergedScreenshots.length > 0 ? mergedScreenshots : undefined,
    year: record.year || existing?.year,
    developer: record.developer || existing?.developer,
    genre: record.genre || existing?.genre,
    players: record.players || existing?.players,
    metaStatus:
      record.metaStatus === 'enriched' || existing?.metaStatus === 'enriched'
        ? 'enriched'
        : record.metaStatus || existing?.metaStatus,
    addedAt: record.addedAt || existing?.addedAt || Date.now(),
  };

  if (existing && existing.id !== merged.id) {
    await deleteUserRom(existing.id).catch(() => {});
  }
  await saveUserRom(merged);
  return merged;
}

export async function deleteUserRom(romId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('roms', 'readwrite');
    tx.objectStore('roms').delete(romId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllUserRoms(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('roms', 'readwrite');
    tx.objectStore('roms').clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

const APP_STORAGE_PREFIX = 'retrobox';

export async function clearAllAppData(): Promise<void> {
  try {
    const db = await openDb();
    const storeNames = Array.from(db.objectStoreNames);
    if (storeNames.length > 0) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(storeNames, 'readwrite');
        for (const name of storeNames) {
          tx.objectStore(name).clear();
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      });
    }
    db.close();
  } catch {
    // IndexedDB недоступна
  }

  for (const kind of ['localStorage', 'sessionStorage'] as const) {
    try {
      const store = kind === 'localStorage' ? window.localStorage : window.sessionStorage;
      const keys: string[] = [];
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i);
        if (key && key.startsWith(APP_STORAGE_PREFIX)) keys.push(key);
      }
      for (const key of keys) {
        store.removeItem(key);
      }
    } catch {
      // Хранилище недоступно
    }
  }

  try {
    if (typeof caches !== 'undefined') {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith(APP_STORAGE_PREFIX))
          .map((name) => caches.delete(name))
      );
    }
  } catch {
    // CacheStorage недоступна
  }
}

export async function getSaveStatesForRom(romId: string): Promise<SaveStateSlot[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('savestates', 'readonly');
      const idx = tx.objectStore('savestates').index('romId');
      const req = idx.getAll(romId);
      req.onsuccess = () => {
        const list = (req.result as SaveStateSlot[]) || [];
        list.sort((a, b) => a.slotIndex - b.slotIndex);
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function getAllSaveStates(): Promise<SaveStateSlot[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('savestates', 'readonly');
      const req = tx.objectStore('savestates').getAll();
      req.onsuccess = () => {
        const list = (req.result as SaveStateSlot[]) || [];
        list.sort((a, b) =>
          a.romId === b.romId ? a.slotIndex - b.slotIndex : a.romId.localeCompare(b.romId)
        );
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function putSaveState(slot: SaveStateSlot): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('savestates', 'readwrite');
    tx.objectStore('savestates').put(slot);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteSaveState(romId: string, slotIndex: number): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('savestates', 'readwrite');
    tx.objectStore('savestates').delete(`${romId}:slot:${slotIndex}`);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadBatterySram(romId: string): Promise<number[] | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('sram', 'readonly');
      const req = tx.objectStore('sram').get(romId);
      req.onsuccess = () => {
        const rec = req.result as BatterySramRecord | undefined;
        resolve(rec?.data ?? null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveBatterySram(romId: string, data: number[]): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('sram', 'readwrite');
      tx.objectStore('sram').put({ romId, data, updatedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage quota errors
  }
}

export async function getAllBatterySram(): Promise<BatterySramRecord[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('sram', 'readonly');
      const req = tx.objectStore('sram').getAll();
      req.onsuccess = () => {
        const list = (req.result as BatterySramRecord[]) || [];
        list.sort((a, b) => a.romId.localeCompare(b.romId));
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function putBatterySramRecord(record: BatterySramRecord): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('sram', 'readwrite');
    tx.objectStore('sram').put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// --- Screenshots Gallery ---

export async function getScreenshotsForRom(romId: string): Promise<CapturedScreenshot[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('screenshots', 'readonly');
      const idx = tx.objectStore('screenshots').index('romId');
      const req = idx.getAll(romId);
      req.onsuccess = () => {
        const list = (req.result as CapturedScreenshot[]) || [];
        list.sort((a, b) => b.createdAt - a.createdAt);
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function getAllScreenshots(): Promise<CapturedScreenshot[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('screenshots', 'readonly');
      const req = tx.objectStore('screenshots').getAll();
      req.onsuccess = () => {
        const list = (req.result as CapturedScreenshot[]) || [];
        list.sort((a, b) => b.createdAt - a.createdAt);
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveCapturedScreenshot(item: CapturedScreenshot): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('screenshots', 'readwrite');
    tx.objectStore('screenshots').put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteCapturedScreenshot(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('screenshots', 'readwrite');
    tx.objectStore('screenshots').delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// --- Persistent Per-ROM Cheats ---

export async function getCheatsForRom(romId: string): Promise<SavedCheatRecord[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('cheats', 'readonly');
      const req = tx.objectStore('cheats').get(romId);
      req.onsuccess = () => {
        const rec = req.result as StoredRomCheats | undefined;
        resolve(rec?.cheats ?? []);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveCheatsForRom(romId: string, cheats: SavedCheatRecord[]): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('cheats', 'readwrite');
      tx.objectStore('cheats').put({ romId, cheats, updatedAt: Date.now() } satisfies StoredRomCheats);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage quota errors
  }
}

export async function getAllRomCheats(): Promise<StoredRomCheats[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('cheats', 'readonly');
      const req = tx.objectStore('cheats').getAll();
      req.onsuccess = () => {
        const list = (req.result as StoredRomCheats[]) || [];
        list.sort((a, b) => a.romId.localeCompare(b.romId));
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function putRomCheats(record: StoredRomCheats): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('cheats', 'readwrite');
    tx.objectStore('cheats').put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// --- Library Favorites, Collections & Play History ---

function mergeUserMetaRecords(a: GameUserMeta, b: GameUserMeta, targetKey: string): GameUserMeta {
  const aliasSet = new Set<string>([
    ...(a.aliases || []),
    ...(b.aliases || []),
    a.gameKey,
    b.gameKey,
  ]);
  aliasSet.delete(targetKey);

  return {
    gameKey: targetKey,
    isFavorite: a.isFavorite || b.isFavorite,
    collectionIds: Array.from(new Set([...(a.collectionIds || []), ...(b.collectionIds || [])])),
    lastPlayedAt: Math.max(a.lastPlayedAt || 0, b.lastPlayedAt || 0),
    playCount: Math.max(a.playCount || 0, b.playCount || 0),
    title: b.title || a.title,
    platform: b.platform || a.platform,
    genre: b.genre || a.genre,
    coverUrl: b.coverUrl || a.coverUrl,
    customCoverUrl: b.customCoverUrl || a.customCoverUrl,
    aliases: aliasSet.size > 0 ? Array.from(aliasSet) : undefined,
  };
}

export async function getAllGameUserMeta(
  seedRoms: Array<{ id: string; title: string; platform?: ConsolePlatformId; sourceKey?: string; sourceKeys?: string[] }> = []
): Promise<Record<string, GameUserMeta>> {
  try {
    const db = await openDb();
    const list = await new Promise<GameUserMeta[]>((resolve, reject) => {
      const tx = db.transaction('userMeta', 'readonly');
      const req = tx.objectStore('userMeta').getAll();
      req.onsuccess = () => resolve((req.result as GameUserMeta[]) || []);
      req.onerror = () => reject(req.error);
    });

    const romByAlias = new Map<string, (typeof seedRoms)[number]>();
    for (const r of seedRoms) {
      romByAlias.set(r.id, r);
      if (r.sourceKey) {
        romByAlias.set(r.sourceKey, r);
        romByAlias.set(r.sourceKey.replace(/^(?:local|net|browser|server-cache):/, ''), r);
      }
      if (r.sourceKeys) {
        for (const sk of r.sourceKeys) {
          romByAlias.set(sk, r);
          romByAlias.set(sk.replace(/^(?:local|net|browser|server-cache):/, ''), r);
        }
      }
    }

    const map: Record<string, GameUserMeta> = {};
    const toPut: GameUserMeta[] = [];
    const toDelete: string[] = [];

    for (const item of list) {
      let targetKey = item.gameKey;
      let resolvedTitle = item.title;
      let resolvedPlatform = item.platform;

      if (!targetKey.startsWith('can:')) {
        if (!resolvedTitle) {
          const matchedRom = romByAlias.get(item.gameKey);
          if (matchedRom) {
            resolvedTitle = matchedRom.title;
            resolvedPlatform = resolvedPlatform || matchedRom.platform;
          }
        }
        if (resolvedTitle) {
          targetKey = getCanonicalMetaKey(resolvedPlatform, resolvedTitle);
        }
      }

      const normalizedItem: GameUserMeta = {
        ...item,
        gameKey: targetKey,
        title: resolvedTitle,
        platform: resolvedPlatform,
        aliases:
          targetKey !== item.gameKey
            ? Array.from(new Set([...(item.aliases || []), item.gameKey]))
            : item.aliases,
      };

      const existing = map[targetKey];
      if (existing) {
        const merged = mergeUserMetaRecords(existing, normalizedItem, targetKey);
        map[targetKey] = merged;
        toPut.push(merged);
      } else {
        map[targetKey] = normalizedItem;
        if (targetKey !== item.gameKey) {
          toPut.push(normalizedItem);
        }
      }
      if (targetKey !== item.gameKey) {
        toDelete.push(item.gameKey);
      }
    }

    if (toPut.length > 0 || toDelete.length > 0) {
      const tx = db.transaction('userMeta', 'readwrite');
      const store = tx.objectStore('userMeta');
      for (const d of toDelete) store.delete(d);
      for (const p of toPut) store.put(p);
    }

    return map;
  } catch {
    return {};
  }
}

export async function putGameUserMeta(meta: GameUserMeta): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('userMeta', 'readwrite');
    tx.objectStore('userMeta').put(meta);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteGameUserMetaKey(gameKey: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('userMeta', 'readwrite');
    tx.objectStore('userMeta').delete(gameKey);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getUserCollections(): Promise<UserCollection[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('collections', 'readonly');
      const req = tx.objectStore('collections').getAll();
      req.onsuccess = () => {
        const list = (req.result as UserCollection[]) || [];
        list.sort((a, b) => a.createdAt - b.createdAt);
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function putUserCollection(col: UserCollection): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('collections', 'readwrite');
    tx.objectStore('collections').put(col);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteUserCollection(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('collections', 'readwrite');
    tx.objectStore('collections').delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// --- Client-Side Universal Network Shares & Games ---

export async function getAllNetworkSharesClient(): Promise<StoredNetworkShare[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('networkShares', 'readonly');
      const req = tx.objectStore('networkShares').getAll();
      req.onsuccess = () => {
        const list = (req.result as StoredNetworkShare[]) || [];
        list.sort((a, b) => b.addedAt - a.addedAt);
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function putNetworkShareClient(share: StoredNetworkShare): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('networkShares', 'readwrite');
    tx.objectStore('networkShares').put(share);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteNetworkShareClient(shareId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['networkShares', 'networkGames'], 'readwrite');
    tx.objectStore('networkShares').delete(shareId);
    const gamesStore = tx.objectStore('networkGames');
    const idx = gamesStore.index('shareId');
    const req = idx.getAllKeys(shareId);
    req.onsuccess = () => {
      const keys = req.result || [];
      for (const k of keys) {
        gamesStore.delete(k);
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAllNetworkGamesClient(): Promise<StoredNetworkGame[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('networkGames', 'readonly');
      const req = tx.objectStore('networkGames').getAll();
      req.onsuccess = () => resolve((req.result as StoredNetworkGame[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function replaceNetworkGamesForShareClient(
  shareId: string,
  games: StoredNetworkGame[]
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('networkGames', 'readwrite');
    const store = tx.objectStore('networkGames');
    const idx = store.index('shareId');
    const req = idx.getAllKeys(shareId);
    req.onsuccess = () => {
      const oldKeys = req.result || [];
      for (const k of oldKeys) {
        store.delete(k);
      }
      for (const g of games) {
        store.put(g);
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
