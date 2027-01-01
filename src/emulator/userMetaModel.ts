import {
  buildRomSourceKeys,
  getCanonicalMetaKey,
  lookupGameMeta,
} from './catalogIdentity';
import type { RomCatalogItem } from './homebrewRoms';
import type { GameUserMeta } from './storage';

export interface MetaSeedInfo {
  title?: string;
  platform?: RomCatalogItem['platform'];
  genre?: string;
  coverUrl?: string;
}

export interface CanonicalMetaTarget {
  targetKey: string;
  alias?: string;
}

export interface MetaEntryPatch {
  isFavorite?: boolean;
  collectionIds?: string[];
  lastPlayedAt?: number;
  playCount?: number;
  customCoverUrl?: string | null;
}

export function resolveCanonicalMetaTarget(
  rawKey: string,
  info?: { title?: string; platform?: RomCatalogItem['platform'] }
): CanonicalMetaTarget {
  if (rawKey.startsWith('can:')) {
    return { targetKey: rawKey };
  }
  if (info?.title) {
    return {
      targetKey: getCanonicalMetaKey(info.platform, info.title),
      alias: rawKey,
    };
  }
  return { targetKey: rawKey };
}

function resolveExistingMeta(
  userMeta: Record<string, GameUserMeta>,
  rawKey: string,
  targetKey: string,
  info: MetaSeedInfo
): GameUserMeta | undefined {
  return (
    userMeta[targetKey] ||
    lookupGameMeta(userMeta, {
      id: rawKey,
      title: info.title,
      platform: info.platform,
      canonicalKey: targetKey.startsWith('can:') ? targetKey.slice(4) : undefined,
    })
  );
}

export function buildUserMetaEntry(
  existing: GameUserMeta | undefined,
  targetKey: string,
  alias: string | undefined,
  info: MetaSeedInfo,
  patch: MetaEntryPatch = {}
): GameUserMeta {
  const aliasSet = new Set<string>(existing?.aliases || []);
  if (alias && alias !== targetKey) aliasSet.add(alias);
  if (existing?.gameKey && existing.gameKey !== targetKey) aliasSet.add(existing.gameKey);
  const customCoverUrl =
    patch.customCoverUrl === undefined
      ? existing?.customCoverUrl
      : patch.customCoverUrl ?? undefined;
  return {
    gameKey: targetKey,
    isFavorite: patch.isFavorite ?? existing?.isFavorite ?? false,
    collectionIds: patch.collectionIds ?? existing?.collectionIds ?? [],
    lastPlayedAt: patch.lastPlayedAt ?? existing?.lastPlayedAt ?? 0,
    playCount: patch.playCount ?? existing?.playCount ?? 0,
    title: info.title || existing?.title,
    platform: info.platform || existing?.platform,
    genre: info.genre || existing?.genre,
    coverUrl: info.coverUrl || existing?.coverUrl,
    customCoverUrl,
    aliases: aliasSet.size > 0 ? Array.from(aliasSet) : undefined,
  };
}

function replaceMetaEntry(
  prev: Record<string, GameUserMeta>,
  existing: GameUserMeta | undefined,
  targetKey: string,
  nextItem: GameUserMeta
): Record<string, GameUserMeta> {
  const nextMap = { ...prev, [targetKey]: nextItem };
  if (existing && existing.gameKey !== targetKey) {
    delete nextMap[existing.gameKey];
  }
  return nextMap;
}

export function applyPlaySession(
  userMeta: Record<string, GameUserMeta>,
  rom: RomCatalogItem,
  now: number = Date.now()
): { nextMap: Record<string, GameUserMeta>; nextItem: GameUserMeta } {
  const canKey = getCanonicalMetaKey(rom.platform, rom.title || rom.subtitle);
  const existing = lookupGameMeta(userMeta, rom) || userMeta[canKey];
  const aliasSet = new Set<string>(existing?.aliases || []);
  if (existing?.gameKey && existing.gameKey !== canKey) aliasSet.add(existing.gameKey);
  if (rom.id !== canKey) aliasSet.add(rom.id);
  for (const sk of buildRomSourceKeys(rom.sourceKey, rom.sourceKeys)) {
    if (sk !== canKey) aliasSet.add(sk);
  }
  const nextItem: GameUserMeta = {
    gameKey: canKey,
    isFavorite: existing?.isFavorite ?? false,
    collectionIds: existing?.collectionIds ?? [],
    lastPlayedAt: now,
    playCount: (existing?.playCount ?? 0) + 1,
    title: rom.title,
    platform: rom.platform,
    genre: rom.genre,
    coverUrl: rom.coverImage || existing?.coverUrl,
    customCoverUrl: existing?.customCoverUrl,
    aliases: aliasSet.size > 0 ? Array.from(aliasSet) : undefined,
  };
  return { nextMap: replaceMetaEntry(userMeta, existing, canKey, nextItem), nextItem };
}

export function applyToggleFavorite(
  userMeta: Record<string, GameUserMeta>,
  rawKey: string,
  info: MetaSeedInfo
): { nextMap: Record<string, GameUserMeta>; nextItem: GameUserMeta; isFavorite: boolean } {
  const { targetKey, alias } = resolveCanonicalMetaTarget(rawKey, info);
  const existing = resolveExistingMeta(userMeta, rawKey, targetKey, info);
  const isFavorite = !(existing?.isFavorite ?? false);
  const nextItem = buildUserMetaEntry(existing, targetKey, alias, info, { isFavorite });
  return {
    nextMap: replaceMetaEntry(userMeta, existing, targetKey, nextItem),
    nextItem,
    isFavorite,
  };
}

export function applyToggleGameCollection(
  userMeta: Record<string, GameUserMeta>,
  rawKey: string,
  collectionId: string,
  info: MetaSeedInfo
): { nextMap: Record<string, GameUserMeta>; nextItem: GameUserMeta; added: boolean } {
  const { targetKey, alias } = resolveCanonicalMetaTarget(rawKey, info);
  const existing = resolveExistingMeta(userMeta, rawKey, targetKey, info);
  const currentIds = existing?.collectionIds ?? [];
  const added = !currentIds.includes(collectionId);
  const collectionIds = added
    ? [...currentIds, collectionId]
    : currentIds.filter((id) => id !== collectionId);
  const nextItem = buildUserMetaEntry(existing, targetKey, alias, info, { collectionIds });
  return {
    nextMap: replaceMetaEntry(userMeta, existing, targetKey, nextItem),
    nextItem,
    added,
  };
}

export function applySetCustomCover(
  userMeta: Record<string, GameUserMeta>,
  rawKey: string,
  info: MetaSeedInfo,
  coverUrl: string | null
): { nextMap: Record<string, GameUserMeta>; nextItem: GameUserMeta } {
  const { targetKey, alias } = resolveCanonicalMetaTarget(rawKey, info);
  const existing = resolveExistingMeta(userMeta, rawKey, targetKey, info);
  const nextItem = buildUserMetaEntry(existing, targetKey, alias, info, {
    customCoverUrl: coverUrl,
  });
  return {
    nextMap: replaceMetaEntry(userMeta, existing, targetKey, nextItem),
    nextItem,
  };
}

export function removeCollectionFromUserMeta(
  userMeta: Record<string, GameUserMeta>,
  collectionId: string
): { nextMap: Record<string, GameUserMeta>; updated: GameUserMeta[] } {
  const nextMap: Record<string, GameUserMeta> = {};
  const updated: GameUserMeta[] = [];
  for (const [key, item] of Object.entries(userMeta)) {
    if (item.collectionIds.includes(collectionId)) {
      const nextItem: GameUserMeta = {
        ...item,
        collectionIds: item.collectionIds.filter((id) => id !== collectionId),
      };
      nextMap[key] = nextItem;
      updated.push(nextItem);
    } else {
      nextMap[key] = item;
    }
  }
  return { nextMap, updated };
}
