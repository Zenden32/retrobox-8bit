import {
  getAllBatterySram,
  getAllGameUserMeta,
  getAllRomCheats,
  getAllSaveStates,
  getAllScreenshots,
  getUserCollections,
  deleteGameUserMetaKey,
  putBatterySramRecord,
  putGameUserMeta,
  putRomCheats,
  putSaveState,
  putUserCollection,
  saveCapturedScreenshot,
  type CapturedScreenshot,
  type GameUserMeta,
  type UserCollection,
} from './storage';
import {
  loadSavedPrefs,
  savePrefs,
  type EmulatorPreferences,
} from './preferences';
import {
  buildProfileSnapshot,
  mergeProfileSnapshots,
  parseProfileSnapshot,
  serializeProfileSnapshot,
  type ProfileMergeStats,
  type ProfileSnapshot,
} from './profileSync';

export interface ProfileExportResult {
  snapshot: ProfileSnapshot;
  json: string;
  fileName: string;
}

export function buildProfileFileName(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `retrobox-profile-${y}-${m}-${d}.json`;
}

export async function collectProfileFromStorage(
  prefs?: EmulatorPreferences
): Promise<ProfileSnapshot> {
  const [userMeta, collections, screenshots, saveStates, sram, cheats] = await Promise.all([
    getAllGameUserMeta(),
    getUserCollections(),
    getAllScreenshots(),
    getAllSaveStates(),
    getAllBatterySram(),
    getAllRomCheats(),
  ]);
  return buildProfileSnapshot({
    prefs: prefs ?? loadSavedPrefs(),
    userMeta,
    collections,
    screenshots,
    saveStates,
    sram,
    cheats,
  });
}

export async function exportProfileJson(
  prefs?: EmulatorPreferences
): Promise<ProfileExportResult> {
  const snapshot = await collectProfileFromStorage(prefs);
  return {
    snapshot,
    json: serializeProfileSnapshot(snapshot),
    fileName: buildProfileFileName(),
  };
}

export interface ProfileImportResult {
  snapshot: ProfileSnapshot;
  stats: ProfileMergeStats;
  prefs?: EmulatorPreferences;
  userMeta: Record<string, GameUserMeta>;
  collections: UserCollection[];
  screenshots: CapturedScreenshot[];
}

export type ProfileImportOutcome =
  | { ok: true; result: ProfileImportResult }
  | { ok: false; error: string };

export async function importProfileJson(raw: string): Promise<ProfileImportOutcome> {
  const parsed = parseProfileSnapshot(raw);
  if (!parsed.ok) return parsed;
  const local = await collectProfileFromStorage();
  const merged = mergeProfileSnapshots(local, parsed.snapshot);
  const snapshot = merged.snapshot;

  const mergedMetaKeys = new Set(Object.keys(snapshot.userMeta));
  const staleMetaKeys = Object.keys(local.userMeta).filter((key) => !mergedMetaKeys.has(key));

  await Promise.all([
    ...Object.values(snapshot.userMeta).map((item) => putGameUserMeta(item).catch(() => {})),
    ...staleMetaKeys.map((key) => deleteGameUserMetaKey(key).catch(() => {})),
    ...snapshot.collections.map((item) => putUserCollection(item).catch(() => {})),
    ...snapshot.screenshots.map((item) => saveCapturedScreenshot(item).catch(() => {})),
    ...snapshot.saveStates.map((item) => putSaveState(item).catch(() => {})),
    ...snapshot.sram.map((item) => putBatterySramRecord(item).catch(() => {})),
    ...snapshot.cheats.map((item) => putRomCheats(item).catch(() => {})),
  ]);

  const appliedPrefs = parsed.snapshot.prefs ?? snapshot.prefs;
  if (appliedPrefs) {
    savePrefs(appliedPrefs);
  }

  return {
    ok: true,
    result: {
      snapshot: { ...snapshot, prefs: appliedPrefs },
      stats: merged.stats,
      prefs: appliedPrefs,
      userMeta: snapshot.userMeta,
      collections: snapshot.collections,
      screenshots: snapshot.screenshots,
    },
  };
}
