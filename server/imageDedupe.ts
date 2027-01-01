const LOCAL_HOST = 'local.invalid';

export function imageIdentity(raw: string | null | undefined): string {
  let value = (raw || '').trim();
  if (!value) return '';
  if (/^(data|blob):/i.test(value)) return value;

  const proxyMatch = value.match(/\/api\/proxy\/image\?([^#]*)/i);
  if (proxyMatch) {
    try {
      const inner = new URLSearchParams(proxyMatch[1]).get('url');
      if (inner) value = inner;
    } catch {
      // keep original value
    }
  }

  let decoded = value;
  for (let i = 0; i < 3; i++) {
    let next = decoded;
    try {
      next = decodeURIComponent(decoded);
    } catch {
      break;
    }
    if (next === decoded) break;
    decoded = next;
  }

  decoded = decoded
    .replace(/^\/emu-ss-proxy\//i, 'https://ss.emu-land.net/')
    .replace(/^\/emu-proxy\//i, 'https://www.emu-land.net/')
    .replace(/^\/emu-dl-proxy\//i, 'https://dl.emu-land.net/');
  if (decoded.startsWith('//')) decoded = `https:${decoded}`;

  try {
    const parsed = new URL(decoded, `http://${LOCAL_HOST}/`);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase().replace(/\/{2,}/g, '/');
    return host === LOCAL_HOST ? path : `${host}${path}`;
  } catch {
    return decoded.toLowerCase();
  }
}

export function dedupeImageUrls<T extends string>(urls: Array<T | null | undefined>): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const url of urls) {
    if (!url) continue;
    const id = imageIdentity(url);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(url);
  }
  return out;
}

export function isEmuLandImage(url: string | null | undefined): boolean {
  const id = imageIdentity(url);
  return id.startsWith('ss.emu-land.net/') || id.startsWith('www.emu-land.net/') || id.startsWith('dl.emu-land.net/');
}

export function mergeScreenshotLists(
  primary: string[] | undefined,
  extra: string[] | undefined,
  limit = 5
): { screenshots: string[]; usedEmuLand: boolean } {
  const merged = dedupeImageUrls([...(primary || []), ...(extra || [])]);
  const emu = merged.filter((u) => isEmuLandImage(u));
  if (emu.length > 0 && emu.length < merged.length) {
    return { screenshots: emu.slice(0, limit), usedEmuLand: true };
  }
  return { screenshots: merged.slice(0, limit), usedEmuLand: emu.length > 0 };
}
