import {
  autoConnectRouterRomsIfNeeded,
  listAllClientNetworkGames,
  listAllClientNetworkShares,
  patchNetworkGamesClient,
} from './networkShareClient';
import { enrichGameMetaClient } from './clientMetaEnricher';
import { isWeakCatalogDescription } from './retroCatalogDb';
import { sanitizeCoverUrlForRuntime } from './runtimeMode';
import type { StoredNetworkGame, StoredNetworkShare } from './storage';

export interface RouterLibrarySnapshot {
  shares: StoredNetworkShare[];
  games: StoredNetworkGame[];
  loaded: boolean;
  loading: boolean;
  enrichProgress: string | null;
}

type Listener = (snapshot: RouterLibrarySnapshot) => void;

let snapshot: RouterLibrarySnapshot = {
  shares: [],
  games: [],
  loaded: false,
  loading: false,
  enrichProgress: null,
};

const listeners = new Set<Listener>();
let loadPromise: Promise<RouterLibrarySnapshot> | null = null;

// Shared deduplication across ALL panels (Catalog, Library, NetworkSharePanel)
const attemptedEnrichIds = new Set<string>();
const inflightEnrichIds = new Set<string>();
let activeEnrichSeq = 0;

function emit(): void {
  const next: RouterLibrarySnapshot = { ...snapshot };
  for (const listener of listeners) {
    try {
      listener(next);
    } catch {
      // Never break sibling subscribers
    }
  }
}

export function getRouterLibrarySnapshot(): RouterLibrarySnapshot {
  return snapshot;
}

export function subscribeRouterLibrary(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function reloadRouterLibraryFromDb(): Promise<RouterLibrarySnapshot> {
  try {
    const [shares, games] = await Promise.all([
      listAllClientNetworkShares().catch(() => [] as StoredNetworkShare[]),
      listAllClientNetworkGames().catch(() => [] as StoredNetworkGame[]),
    ]);
    snapshot = {
      ...snapshot,
      shares,
      games,
      loaded: true,
      loading: false,
    };
    emit();
    return snapshot;
  } catch {
    snapshot = { ...snapshot, loaded: true, loading: false };
    emit();
    return snapshot;
  }
}

export async function ensureRouterLibraryLoaded(
  options?: { forceRescan?: boolean; allowAutoDiscover?: boolean }
): Promise<RouterLibrarySnapshot> {
  const forceRescan = Boolean(options?.forceRescan);
  const allowAutoDiscover = options?.allowAutoDiscover !== false;

  if (!forceRescan && snapshot.loaded && (snapshot.games.length > 0 || !allowAutoDiscover)) {
    return snapshot;
  }
  if (loadPromise && !forceRescan) return loadPromise;

  snapshot = { ...snapshot, loading: true };
  emit();

  loadPromise = (async () => {
    try {
      let [shares, games] = await Promise.all([
        listAllClientNetworkShares().catch(() => [] as StoredNetworkShare[]),
        listAllClientNetworkGames().catch(() => [] as StoredNetworkGame[]),
      ]);

      if (allowAutoDiscover && (forceRescan || games.length === 0)) {
        const discovered = await autoConnectRouterRomsIfNeeded(forceRescan).catch(
          () => [] as StoredNetworkGame[]
        );
        if (discovered.length > 0 || forceRescan) {
          [shares, games] = await Promise.all([
            listAllClientNetworkShares().catch(() => shares),
            listAllClientNetworkGames().catch(() => discovered),
          ]);
        }
      }

      snapshot = {
        ...snapshot,
        shares,
        games,
        loaded: true,
        loading: false,
      };
      emit();
      return snapshot;
    } finally {
      loadPromise = null;
    }
  })();

  return loadPromise;
}

export async function patchRouterGamesAndBroadcast(
  patches: Array<{ id: string } & Partial<StoredNetworkGame>>
): Promise<void> {
  if (patches.length === 0) return;
  const byId = new Map(patches.map((p) => [p.id, p]));
  snapshot = {
    ...snapshot,
    games: snapshot.games.map((g) => {
      const p = byId.get(g.id);
      return p ? { ...g, ...p } : g;
    }),
  };
  emit();
  await patchNetworkGamesClient(patches).catch(() => {});
}

export function resetEnrichAttemptForIds(ids: string[]): void {
  for (const id of ids) attemptedEnrichIds.delete(id);
}

/**
 * Single shared enrichment coordinator used by Catalog, Library, and Network views.
 * Prevents duplicate Libretro/Wikipedia requests when switching tabs or re-rendering.
 */
export async function enrichRouterGamesShared(
  candidates: StoredNetworkGame[],
  options?: { force?: boolean; concurrency?: number }
): Promise<number> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 0;
  const force = Boolean(options?.force);
  const concurrency = Math.max(1, Math.min(6, options?.concurrency ?? 5));

  const targets = candidates.filter((g) => {
    if (!g || !g.id.startsWith('cnetg-')) return false;
    if (inflightEnrichIds.has(g.id)) return false;
    if (!force && attemptedEnrichIds.has(g.id)) return false;
    const hasCover = Boolean(sanitizeCoverUrlForRuntime(g.coverUrl, false));
    const hasDesc = Boolean(g.description && !isWeakCatalogDescription(g.description));
    return force || !hasCover || !hasDesc;
  });

  if (targets.length === 0) return 0;

  const seq = ++activeEnrichSeq;
  for (const t of targets) {
    attemptedEnrichIds.add(t.id);
    inflightEnrichIds.add(t.id);
  }

  let done = 0;
  let updated = 0;
  let cursor = 0;
  const pendingPatches: Array<{ id: string } & Partial<StoredNetworkGame>> = [];

  snapshot = { ...snapshot, enrichProgress: `0/${targets.length}` };
  emit();

  const flushPatches = async () => {
    if (pendingPatches.length === 0) return;
    const batch = pendingPatches.splice(0, pendingPatches.length);
    await patchRouterGamesAndBroadcast(batch);
  };

  const worker = async () => {
    while (cursor < targets.length) {
      const target = targets[cursor++];
      try {
        const enriched = await enrichGameMetaClient({
          platform: target.platform,
          fileName: target.fileName,
          title: target.title,
          sizeLabel: target.sizeKb > 0 ? `${target.sizeKb} КБ` : undefined,
          onlineArt: true,
        });

        const nextCover =
          enriched.coverUrl || sanitizeCoverUrlForRuntime(target.coverUrl, false) || null;
        const nextDesc =
          enriched.description && !isWeakCatalogDescription(enriched.description)
            ? enriched.description
            : target.description && !isWeakCatalogDescription(target.description)
              ? target.description
              : '';
        const nextShots =
          enriched.screenshots.length > 0
            ? enriched.screenshots
            : nextCover
              ? [nextCover]
              : [];
        const nextStatus: 'basic' | 'enriched' =
          nextCover && !isWeakCatalogDescription(nextDesc) ? 'enriched' : 'basic';

        if (enriched.coverUrl || nextDesc || isWeakCatalogDescription(target.description)) {
          updated++;
          pendingPatches.push({
            id: target.id,
            coverUrl: nextCover,
            screenshots: nextShots,
            description: nextDesc,
            developer: enriched.developer || target.developer,
            year: enriched.year || target.year,
            genre: enriched.genre || target.genre,
            players: enriched.players || target.players,
            metaStatus: nextStatus,
          });
          if (pendingPatches.length >= 4) {
            await flushPatches();
          }
        }
      } catch {
        // Ignore single game failure
      } finally {
        inflightEnrichIds.delete(target.id);
        done++;
        if (seq === activeEnrichSeq) {
          snapshot = {
            ...snapshot,
            enrichProgress: done < targets.length ? `${done}/${targets.length}` : null,
          };
          emit();
        }
      }
    }
  };

  try {
    await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, () => worker()));
    await flushPatches();
  } finally {
    if (seq === activeEnrichSeq) {
      snapshot = { ...snapshot, enrichProgress: null };
      emit();
    }
  }

  return updated;
}
