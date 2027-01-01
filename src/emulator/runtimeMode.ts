/**
 * Lightweight runtime probe to detect whether the Node.js Express backend (/api/*)
 * is running or whether the app is served statically (e.g., Keenetic router Nginx).
 *
 * Caching the result prevents waiting seconds for dead /api/* timeouts on every
 * search, launch, or cover lookup when running on a router.
 */

let cachedBackendState: boolean | null = null;
let inflightProbe: Promise<boolean> | null = null;

const SESSION_KEY = 'retrobox_backend_available_v1';

export function isServerOnlyApiUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return /^\/api\/(?:cache\/thumb|local-folders\/thumbs|network-shares\/image|proxy\/image)\b/i.test(
    trimmed
  );
}

export function getCachedBackendAvailable(): boolean | null {
  if (cachedBackendState !== null) return cachedBackendState;
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (raw === '1') {
      cachedBackendState = true;
      return true;
    }
    if (raw === '0') {
      cachedBackendState = false;
      return false;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

export function markBackendAvailable(available: boolean): void {
  cachedBackendState = available;
  try {
    if (available) {
      sessionStorage.setItem(SESSION_KEY, '1');
    } else {
      sessionStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export async function isBackendAvailable(forceRecheck = false): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return false;
  }
  if (!forceRecheck) {
    const cached = getCachedBackendAvailable();
    if (cached !== null) return cached;
  }
  if (inflightProbe) return inflightProbe;

  inflightProbe = (async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1400);
    try {
      const res = await fetch('/api/cache/stats', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: ctrl.signal,
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      const ok = res.ok && ct.includes('application/json');
      markBackendAvailable(ok);
      return ok;
    } catch {
      markBackendAvailable(false);
      return false;
    } finally {
      clearTimeout(timer);
      inflightProbe = null;
    }
  })();

  return inflightProbe;
}

export function sanitizeCoverUrlForRuntime(
  url: string | null | undefined,
  backendHint?: boolean | null
): string | null {
  const clean = (url || '').trim();
  if (!clean) return null;
  if (isServerOnlyApiUrl(clean)) {
    const avail = backendHint !== undefined ? backendHint : getCachedBackendAvailable();
    if (avail === false) return null;
  }
  return clean;
}

/**
 * Converts a thumbnails.libretro.com URL into a fast jsDelivr CDN mirror URL
 * (plus fallbacks) so cover art loads reliably even when libretro's origin is slow.
 */
export function buildCoverFallbackChain(src: string): string[] {
  const trimmed = src.trim();
  if (!trimmed) return [];

  const libretroMatch = trimmed.match(
    /^https?:\/\/thumbnails\.libretro\.com\/([^/]+)\/(Named_Boxarts|Named_Snaps|Named_Titles)\/(.+)$/i
  );
  if (libretroMatch) {
    const repoRaw = decodeURIComponent(libretroMatch[1]).replace(/\s+/g, '_');
    const folder = libretroMatch[2];
    const filePart = libretroMatch[3];
    return [
      `https://cdn.jsdelivr.net/gh/libretro-thumbnails/${repoRaw}@master/${folder}/${filePart}`,
      `https://fastly.jsdelivr.net/gh/libretro-thumbnails/${repoRaw}@master/${folder}/${filePart}`,
      `https://gcore.jsdelivr.net/gh/libretro-thumbnails/${repoRaw}@master/${folder}/${filePart}`,
      `https://raw.githubusercontent.com/libretro-thumbnails/${repoRaw}/master/${folder}/${filePart}`,
      trimmed,
    ];
  }

  const jsdMatch = trimmed.match(
    /^https?:\/\/cdn\.jsdelivr\.net\/gh\/libretro-thumbnails\/([^@]+)@master\/(Named_Boxarts|Named_Snaps|Named_Titles)\/(.+)$/i
  );
  if (jsdMatch) {
    const [, repo, folder, filePart] = jsdMatch;
    return [
      trimmed,
      `https://raw.githubusercontent.com/libretro-thumbnails/${repo}/master/${folder}/${filePart}`,
      `https://fastly.jsdelivr.net/gh/libretro-thumbnails/${repo}@master/${folder}/${filePart}`,
      `https://gcore.jsdelivr.net/gh/libretro-thumbnails/${repo}@master/${folder}/${filePart}`,
    ];
  }

  return [trimmed];
}

export function normalizePreferredCoverUrl(url: string | null | undefined): string | null {
  const clean = sanitizeCoverUrlForRuntime(url);
  if (!clean) return null;
  if (/^https?:\/\/thumbnails\.libretro\.com\//i.test(clean)) {
    return buildCoverFallbackChain(clean)[0] || clean;
  }
  return clean;
}
