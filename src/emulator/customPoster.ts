import { getCanonicalGameKey } from './catalogIdentity';
import type { CapturedScreenshot } from './storage';

export interface ScreenshotMatchTarget {
  gameKey?: string;
  romId?: string;
  title?: string;
  platform?: string;
}

function normalizeTitleKey(platform: string | undefined, title: string | undefined): string {
  const clean = (title || '').trim();
  if (!clean) return '';
  return getCanonicalGameKey(platform || 'nes', clean);
}

function normalizeMetaKey(key: string | undefined): string {
  const clean = (key || '').trim();
  if (!clean) return '';
  return clean.startsWith('can:') ? clean.slice(4) : clean;
}

export function matchScreenshotsForGame(
  shots: CapturedScreenshot[] | undefined,
  target: ScreenshotMatchTarget | null | undefined
): CapturedScreenshot[] {
  if (!shots || shots.length === 0 || !target) return [];
  const targetKey = normalizeTitleKey(target.platform, target.title);
  const seen = new Set<string>();
  const matched: CapturedScreenshot[] = [];
  for (const shot of shots) {
    let isMatch = false;
    const targetKeyNorm = normalizeMetaKey(target.gameKey);
    const shotKeyNorm = normalizeMetaKey(shot.gameKey);
    if (targetKeyNorm && shotKeyNorm && targetKeyNorm === shotKeyNorm) {
      isMatch = true;
    } else if (target.romId && shot.romId && shot.romId === target.romId) {
      isMatch = true;
    } else if (targetKey && shot.title) {
      isMatch = normalizeTitleKey(shot.platform, shot.title) === targetKey;
    }
    if (!isMatch || seen.has(shot.id)) continue;
    seen.add(shot.id);
    matched.push(shot);
  }
  return matched.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export function resolvePosterUrl(
  customCoverUrl: string | null | undefined,
  fallback: string | null | undefined
): string | null {
  const custom = (customCoverUrl || '').trim();
  if (custom) return custom;
  const fb = (fallback || '').trim();
  return fb || null;
}

export async function imageFileToPosterDataUrl(file: File, maxSide = 720): Promise<string> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.readAsDataURL(file);
  });
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Не удалось открыть изображение'));
      el.src = rawUrl;
    });
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return rawUrl;
    const scale = Math.min(1, maxSide / Math.max(w, h));
    const cw = Math.max(1, Math.round(w * scale));
    const ch = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!ctx) return rawUrl;
    ctx.drawImage(img, 0, 0, cw, ch);
    const encoded = canvas.toDataURL('image/jpeg', 0.9);
    return encoded.length > 0 && encoded.length <= rawUrl.length ? encoded : rawUrl;
  } catch {
    return rawUrl;
  }
}
