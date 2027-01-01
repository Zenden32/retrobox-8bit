import { normalizeSavedPrefs, type EmulatorPreferences } from './preferences';
import type {
  BatterySramRecord,
  CapturedScreenshot,
  GameUserMeta,
  SaveStateSlot,
  StoredRomCheats,
  UserCollection,
} from './storage';

export const PROFILE_SYNC_VERSION = 1;

export interface ProfileSnapshot {
  version: number;
  exportedAt: number;
  deviceId?: string;
  prefs?: EmulatorPreferences;
  userMeta: Record<string, GameUserMeta>;
  collections: UserCollection[];
  screenshots: CapturedScreenshot[];
  saveStates: SaveStateSlot[];
  sram: BatterySramRecord[];
  cheats: StoredRomCheats[];
}

export interface ProfileSnapshotInput {
  exportedAt?: number;
  deviceId?: string;
  prefs?: EmulatorPreferences;
  userMeta: Record<string, GameUserMeta>;
  collections: UserCollection[];
  screenshots?: CapturedScreenshot[];
  saveStates?: SaveStateSlot[];
  sram?: BatterySramRecord[];
  cheats?: StoredRomCheats[];
}

export interface ProfileMergeStats {
  metaAdded: number;
  metaUpdated: number;
  collectionsAdded: number;
  screenshotsAdded: number;
  saveStatesUpdated: number;
  sramUpdated: number;
  cheatsUpdated: number;
}

export interface ProfileMergeResult {
  snapshot: ProfileSnapshot;
  stats: ProfileMergeStats;
}

export type ProfileParseResult =
  | { ok: true; snapshot: ProfileSnapshot }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function uniqueStrings(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const out: string[] = [];
  for (const v of values) {
    if (typeof v === 'string' && v && !out.includes(v)) out.push(v);
  }
  return out;
}

function normalizeUserMetaEntry(key: string, raw: unknown): GameUserMeta | null {
  if (!isRecord(raw)) return null;
  const gameKey = typeof raw.gameKey === 'string' && raw.gameKey ? raw.gameKey : key;
  if (!gameKey) return null;
  const meta: GameUserMeta = {
    gameKey,
    isFavorite: Boolean(raw.isFavorite),
    collectionIds: uniqueStrings(raw.collectionIds),
    lastPlayedAt: typeof raw.lastPlayedAt === 'number' && Number.isFinite(raw.lastPlayedAt) ? raw.lastPlayedAt : 0,
    playCount: typeof raw.playCount === 'number' && Number.isFinite(raw.playCount) ? raw.playCount : 0,
  };
  if (typeof raw.title === 'string' && raw.title) meta.title = raw.title;
  if (typeof raw.platform === 'string' && raw.platform) meta.platform = raw.platform as GameUserMeta['platform'];
  if (typeof raw.genre === 'string' && raw.genre) meta.genre = raw.genre;
  if (typeof raw.coverUrl === 'string' && raw.coverUrl) meta.coverUrl = raw.coverUrl;
  if (typeof raw.customCoverUrl === 'string' && raw.customCoverUrl) meta.customCoverUrl = raw.customCoverUrl;
  const aliases = uniqueStrings(raw.aliases);
  if (aliases.length > 0) meta.aliases = aliases;
  return meta;
}

function normalizeUserMeta(raw: unknown): Record<string, GameUserMeta> | null {
  if (raw === undefined || raw === null) return {};
  if (!isRecord(raw)) return null;
  const out: Record<string, GameUserMeta> = {};
  for (const [key, value] of Object.entries(raw)) {
    const entry = normalizeUserMetaEntry(key, value);
    if (entry) out[entry.gameKey] = entry;
  }
  return out;
}

function normalizeCollections(raw: unknown): UserCollection[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) return null;
  const out: UserCollection[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (typeof item.id !== 'string' || !item.id) continue;
    out.push({
      id: item.id,
      name: typeof item.name === 'string' && item.name ? item.name : item.id,
      createdAt: typeof item.createdAt === 'number' && Number.isFinite(item.createdAt) ? item.createdAt : 0,
    });
  }
  return out;
}

function normalizeScreenshots(raw: unknown): CapturedScreenshot[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) return null;
  const out: CapturedScreenshot[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (typeof item.id !== 'string' || !item.id) continue;
    if (typeof item.dataUrl !== 'string' || !item.dataUrl) continue;
    out.push({
      id: item.id,
      romId: typeof item.romId === 'string' ? item.romId : '',
      gameKey: typeof item.gameKey === 'string' ? item.gameKey : undefined,
      title: typeof item.title === 'string' ? item.title : '',
      platform: (typeof item.platform === 'string' ? item.platform : 'nes') as CapturedScreenshot['platform'],
      createdAt: typeof item.createdAt === 'number' && Number.isFinite(item.createdAt) ? item.createdAt : 0,
      dataUrl: item.dataUrl,
    });
  }
  return out;
}

function normalizeSaveStates(raw: unknown): SaveStateSlot[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) return null;
  const out: SaveStateSlot[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (typeof item.romId !== 'string' || !item.romId) continue;
    if (typeof item.slotIndex !== 'number' || !Number.isFinite(item.slotIndex)) continue;
    const key =
      typeof item.key === 'string' && item.key ? item.key : `${item.romId}:slot:${item.slotIndex}`;
    out.push({
      key,
      romId: item.romId,
      slotIndex: item.slotIndex,
      updatedAt: typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt) ? item.updatedAt : 0,
      screenshotDataUrl: typeof item.screenshotDataUrl === 'string' ? item.screenshotDataUrl : '',
      consoleRegion: typeof item.consoleRegion === 'string' ? item.consoleRegion : 'dendy',
      stateJson: item.stateJson ?? null,
    });
  }
  return out;
}

function normalizeSram(raw: unknown): BatterySramRecord[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) return null;
  const out: BatterySramRecord[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (typeof item.romId !== 'string' || !item.romId) continue;
    if (!Array.isArray(item.data)) continue;
    const data = item.data.filter((n): n is number => typeof n === 'number' && Number.isFinite(n));
    out.push({
      romId: item.romId,
      data,
      updatedAt: typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt) ? item.updatedAt : 0,
    });
  }
  return out;
}

function normalizeCheats(raw: unknown): StoredRomCheats[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) return null;
  const out: StoredRomCheats[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (typeof item.romId !== 'string' || !item.romId) continue;
    const cheats = Array.isArray(item.cheats)
      ? item.cheats
          .filter(isRecord)
          .map((c, idx) => ({
            id: typeof c.id === 'string' && c.id ? c.id : `cheat-${idx}`,
            code: typeof c.code === 'string' ? c.code : '',
            label: typeof c.label === 'string' ? c.label : '',
            enabled: Boolean(c.enabled),
          }))
          .filter((c) => Boolean(c.code))
      : [];
    out.push({
      romId: item.romId,
      cheats,
      updatedAt: typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt) ? item.updatedAt : 0,
    });
  }
  return out;
}

export function buildProfileSnapshot(input: ProfileSnapshotInput): ProfileSnapshot {
  return {
    version: PROFILE_SYNC_VERSION,
    exportedAt: input.exportedAt ?? Date.now(),
    deviceId: input.deviceId,
    prefs: input.prefs ? normalizeSavedPrefs(input.prefs) : undefined,
    userMeta: normalizeUserMeta(input.userMeta) ?? {},
    collections: normalizeCollections(input.collections) ?? [],
    screenshots: normalizeScreenshots(input.screenshots) ?? [],
    saveStates: normalizeSaveStates(input.saveStates) ?? [],
    sram: normalizeSram(input.sram) ?? [],
    cheats: normalizeCheats(input.cheats) ?? [],
  };
}

export function serializeProfileSnapshot(snapshot: ProfileSnapshot): string {
  return JSON.stringify(snapshot);
}

export function parseProfileSnapshot(raw: string | unknown): ProfileParseResult {
  let data: unknown = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      return { ok: false, error: 'Файл профиля не является корректным JSON' };
    }
  }
  if (!isRecord(data)) {
    return { ok: false, error: 'Файл профиля имеет неверный формат' };
  }
  if (data.version !== undefined) {
    if (typeof data.version !== 'number' || !Number.isFinite(data.version)) {
      return { ok: false, error: 'Не указана версия профиля' };
    }
    if (data.version > PROFILE_SYNC_VERSION) {
      return { ok: false, error: 'Профиль создан более новой версией приложения' };
    }
  }
  const userMeta = normalizeUserMeta(data.userMeta);
  if (!userMeta) return { ok: false, error: 'Повреждён раздел метаданных игр' };
  const collections = normalizeCollections(data.collections);
  if (!collections) return { ok: false, error: 'Повреждён раздел коллекций' };
  const screenshots = normalizeScreenshots(data.screenshots);
  if (!screenshots) return { ok: false, error: 'Повреждён раздел скриншотов' };
  const saveStates = normalizeSaveStates(data.saveStates);
  if (!saveStates) return { ok: false, error: 'Повреждён раздел сохранений' };
  const sram = normalizeSram(data.sram);
  if (!sram) return { ok: false, error: 'Повреждён раздел батарейных сохранений' };
  const cheats = normalizeCheats(data.cheats);
  if (!cheats) return { ok: false, error: 'Повреждён раздел читов' };

  return {
    ok: true,
    snapshot: {
      version: PROFILE_SYNC_VERSION,
      exportedAt:
        typeof data.exportedAt === 'number' && Number.isFinite(data.exportedAt)
          ? data.exportedAt
          : 0,
      deviceId: typeof data.deviceId === 'string' ? data.deviceId : undefined,
      prefs: data.prefs !== undefined ? normalizeSavedPrefs(data.prefs) : undefined,
      userMeta,
      collections,
      screenshots,
      saveStates,
      sram,
      cheats,
    },
  };
}

function mergeUserMetaEntry(local: GameUserMeta, remote: GameUserMeta): GameUserMeta {
  const remoteNewer = remote.lastPlayedAt > local.lastPlayedAt;
  const primary = remoteNewer ? remote : local;
  const secondary = remoteNewer ? local : remote;
  const aliases = Array.from(new Set([...(local.aliases || []), ...(remote.aliases || [])]));
  const merged: GameUserMeta = {
    gameKey: primary.gameKey || secondary.gameKey,
    isFavorite: local.isFavorite || remote.isFavorite,
    collectionIds: Array.from(new Set([...local.collectionIds, ...remote.collectionIds])),
    lastPlayedAt: Math.max(local.lastPlayedAt, remote.lastPlayedAt),
    playCount: Math.max(local.playCount, remote.playCount),
  };
  const title = primary.title || secondary.title;
  if (title) merged.title = title;
  const platform = primary.platform || secondary.platform;
  if (platform) merged.platform = platform;
  const genre = primary.genre || secondary.genre;
  if (genre) merged.genre = genre;
  const coverUrl = primary.coverUrl || secondary.coverUrl;
  if (coverUrl) merged.coverUrl = coverUrl;
  const customCoverUrl = primary.customCoverUrl || secondary.customCoverUrl;
  if (customCoverUrl) merged.customCoverUrl = customCoverUrl;
  if (aliases.length > 0) merged.aliases = aliases;
  return merged;
}

function mergeUserMetaMaps(
  local: Record<string, GameUserMeta>,
  remote: Record<string, GameUserMeta>
): { map: Record<string, GameUserMeta>; added: number; updated: number } {
  const map: Record<string, GameUserMeta> = {};
  for (const [key, entry] of Object.entries(local)) {
    map[entry.gameKey || key] = entry;
  }
  let added = 0;
  let updated = 0;
  for (const [key, entry] of Object.entries(remote)) {
    const targetKey = entry.gameKey || key;
    const existing = map[targetKey];
    if (!existing) {
      map[targetKey] = entry;
      added++;
    } else {
      map[targetKey] = mergeUserMetaEntry(existing, entry);
      updated++;
    }
  }
  return { map, added, updated };
}

function mergeByKey<T>(
  local: T[],
  remote: T[],
  getKey: (item: T) => string,
  pick: (local: T, remote: T) => T
): { items: T[]; added: number; updated: number } {
  const map = new Map<string, T>();
  for (const item of local) map.set(getKey(item), item);
  let added = 0;
  let updated = 0;
  for (const item of remote) {
    const key = getKey(item);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, item);
      added++;
    } else {
      map.set(key, pick(existing, item));
      updated++;
    }
  }
  return { items: Array.from(map.values()), added, updated };
}

export function mergeProfileSnapshots(
  local: ProfileSnapshot,
  remote: ProfileSnapshot
): ProfileMergeResult {
  const meta = mergeUserMetaMaps(local.userMeta, remote.userMeta);

  const collections = mergeByKey(
    local.collections,
    remote.collections,
    (c) => c.id,
    (l, r) => (l.name ? l : r)
  );

  const screenshots = mergeByKey(
    local.screenshots,
    remote.screenshots,
    (s) => s.id,
    (l, r) => (l.dataUrl ? l : r)
  );

  const saveStates = mergeByKey(
    local.saveStates,
    remote.saveStates,
    (s) => s.key,
    (l, r) => (r.updatedAt > l.updatedAt ? r : l)
  );

  const sram = mergeByKey(
    local.sram,
    remote.sram,
    (s) => s.romId,
    (l, r) => (r.updatedAt > l.updatedAt ? r : l)
  );

  const cheats = mergeByKey(
    local.cheats,
    remote.cheats,
    (c) => c.romId,
    (l, r) => (r.updatedAt > l.updatedAt ? r : l)
  );

  const snapshot: ProfileSnapshot = {
    version: PROFILE_SYNC_VERSION,
    exportedAt: Math.max(local.exportedAt, remote.exportedAt),
    deviceId: local.deviceId,
    prefs: local.prefs ? normalizeSavedPrefs(local.prefs) : remote.prefs,
    userMeta: meta.map,
    collections: collections.items.sort((a, b) => a.createdAt - b.createdAt),
    screenshots: screenshots.items.sort((a, b) => b.createdAt - a.createdAt),
    saveStates: saveStates.items.sort((a, b) =>
      a.romId === b.romId ? a.slotIndex - b.slotIndex : a.romId.localeCompare(b.romId)
    ),
    sram: sram.items.sort((a, b) => a.romId.localeCompare(b.romId)),
    cheats: cheats.items.sort((a, b) => a.romId.localeCompare(b.romId)),
  };

  return {
    snapshot,
    stats: {
      metaAdded: meta.added,
      metaUpdated: meta.updated,
      collectionsAdded: collections.added,
      screenshotsAdded: screenshots.added,
      saveStatesUpdated: saveStates.updated,
      sramUpdated: sram.updated,
      cheatsUpdated: cheats.updated,
    },
  };
}
