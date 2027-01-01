import {
  decodeHtmlEntities,
  SERVER_PLATFORM_LABELS,
  stripHtmlTags,
  type InternetGameEntry,
  type ServerPlatformId,
} from './parsers.ts';
import { dedupeImageUrls } from './imageDedupe';

export const EMU_ORIGIN = 'https://www.emu-land.net';

export interface EmuLandVariant {
  fid: string;
  label: string;
  sizeLabel: string;
  group: string;
  mflUrl: string;
  isRussian: boolean;
}

export interface EmuLandDetailResult {
  title: string;
  platform: ServerPlatformId;
  platformLabel: string;
  genre: string;
  players: string;
  developer: string;
  year: string;
  description: string;
  coverUrl: string | null;
  screenshots: string[];
  pageUrl: string;
  variants: EmuLandVariant[];
  defaultVariant: EmuLandVariant | null;
}

export interface ConsoleRouteInfo {
  id: number;
  basePath: string;
  platform: ServerPlatformId;
}

export const PLATFORM_TO_EMULAND: Record<string, ConsoleRouteInfo> = {
  nes: { id: 13, basePath: '/consoles/dendy', platform: 'nes' },
  md: { id: 39, basePath: '/consoles/genesis', platform: 'md' },
  snes: { id: 37, basePath: '/consoles/snes', platform: 'snes' },
  gb: { id: 1191, basePath: '/portable/gb', platform: 'gb' },
  gbc: { id: 149, basePath: '/portable/gbc', platform: 'gbc' },
  gba: { id: 1173, basePath: '/portable/gba', platform: 'gba' },
  sms: { id: 145, basePath: '/consoles/sms', platform: 'sms' },
};

export function normalizeEmuLandUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = decodeHtmlEntities(raw).trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  if (trimmed.startsWith('/')) return `${EMU_ORIGIN}${trimmed}`;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `${EMU_ORIGIN}/${trimmed}`;
}

export function detectPlatformFromEmuLandPath(
  pathOrUrl: string,
  fallback: ServerPlatformId = 'nes'
): ServerPlatformId {
  const s = pathOrUrl.toLowerCase();
  if (s.includes('/dendy') || s.includes('/nes') || s.includes('/famicom_disk_system')) return 'nes';
  if (s.includes('/genesis') || s.includes('/megadrive') || s.includes('/gen')) return 'md';
  if (s.includes('/snes')) return 'snes';
  if (s.includes('/gbc')) return 'gbc';
  if (s.includes('/gb')) return 'gb';
  if (s.includes('/gba')) return 'gba';
  if (s.includes('/sms') || s.includes('/gg')) return 'sms';
  return fallback;
}

function parseInfoList(html: string): {
  genre: string;
  players: string;
  developer: string;
  year: string;
} {
  let genre = 'Ретро';
  let players = '1–2 игрока';
  let developer = 'Emu-Land';
  let year = 'Классика';

  for (const m of html.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
    const line = stripHtmlTags(m[1]).replace(/^[•\u2022\s]+/, '').trim();
    if (!line) continue;
    if (/^Жанр:/i.test(line)) {
      genre = line.replace(/^Жанр:\s*/i, '').trim() || genre;
    } else if (/^Игроки:/i.test(line)) {
      players = line.replace(/^Игроки:\s*/i, '').trim() || players;
    } else if (/^Разработчик:/i.test(line)) {
      developer = line.replace(/^Разработчик:\s*/i, '').trim() || developer;
    } else if (/^Год выпуска:/i.test(line)) {
      const yr = line.match(/\b(19\d{2}|20\d{2})\b/);
      if (yr) year = yr[1];
    }
  }

  return { genre, players, developer, year };
}

function extractCleanDescription(htmlBlock: string, fallback: string): string {
  const ftextMatch = htmlBlock.match(/<div\b[^>]*class=["']ftext["'][^>]*>([\s\S]*?)<\/div>\s*(?:<\/div>|<div\b[^>]*class=["'](?:ss-area|romlist-area|fbottom|link_content))/i)
    || htmlBlock.match(/<div\b[^>]*class=["']ftext["'][^>]*>([\s\S]*?)<\/div>/i);
  if (!ftextMatch) return fallback;
  const withoutLinks = ftextMatch[1].replace(/<div\b[^>]*class=["']link_content["'][^>]*>[\s\S]*?<\/div>/gi, '');
  const paragraphs = [...withoutLinks.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((m) => stripHtmlTags(m[1]))
    .filter((p) => p.length > 0 && !/^Рекомендованные игры:/i.test(p));
  const text = paragraphs.length > 0 ? paragraphs.join('\n\n') : stripHtmlTags(withoutLinks);
  return text || fallback;
}

function extractGalleryScreenshots(htmlBlock: string): string[] {
  const urls: string[] = [];
  const pushUrl = (raw?: string | null) => {
    const norm = normalizeEmuLandUrl(raw);
    if (norm) urls.push(norm);
  };

  const galleryMatch = htmlBlock.match(/data-gallery=(["'])([\s\S]*?)\1/i);
  if (galleryMatch) {
    try {
      const jsonStr = decodeHtmlEntities(galleryMatch[2]).replace(/\\\//g, '/');
      const parsed = JSON.parse(jsonStr) as { list?: Array<{ src?: string }> };
      for (const item of parsed.list || []) {
        pushUrl(item.src);
      }
    } catch {
      // Ignore malformed gallery JSON
    }
  }

  for (const m of htmlBlock.matchAll(/<a\b[^>]*class=(["'])ss\1[^>]*href=(["'])([^"']+)\2/gi)) {
    pushUrl(m[3]);
  }

  const mainImg = htmlBlock.match(/<img\b[^>]*src=(["'])((?:https?:)?\/\/[^"']*ss\.emu-land\.net[^"']*)\1/i)
    || htmlBlock.match(/<img\b[^>]*src=(["'])([^"']*ss\.emu-land\.net[^"']*)\1/i);
  if (mainImg?.[2]) pushUrl(mainImg[2]);

  return dedupeImageUrls(urls).slice(0, 8);
}

export function parseBrowseFcontainers(
  html: string,
  fallbackPlatform: ServerPlatformId
): InternetGameEntry[] {
  const out: InternetGameEntry[] = [];
  const blocks = html.split(/<div\b[^>]*class=["']fcontainer["'][^>]*>/i);

  for (let i = 1; i < blocks.length; i++) {
    const block = blocks[i];
    const headerMatch = block.match(/<h4\b[^>]*class=["']rheader["'][^>]*>\s*<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!headerMatch) continue;

    const detailHref = decodeHtmlEntities(headerMatch[1]).trim();
    const title = stripHtmlTags(headerMatch[2]);
    if (!title || !detailHref) continue;

    const plat = detectPlatformFromEmuLandPath(detailHref, fallbackPlatform);
    const info = parseInfoList(block);
    const screenshots = extractGalleryScreenshots(block);
    const coverUrl = screenshots[0] || null;
    const description = extractCleanDescription(
      block,
      `Игра для ${SERVER_PLATFORM_LABELS[plat]} из каталога Emu-Land.`
    );

    const slug = detailHref.replace(/[^a-zA-Z0-9_-]/g, '_');

    out.push({
      id: `emuland-${plat}-${slug}`,
      source: 'emuland',
      sourceLabel: 'Emu-Land.net',
      platform: plat,
      platformLabel: SERVER_PLATFORM_LABELS[plat],
      title,
      description,
      developer: info.developer,
      year: info.year,
      genre: info.genre,
      players: info.players,
      coverUrl,
      screenshots,
      romUrl: null,
      romFileName: `${title}.zip`,
      emulandPath: detailHref,
      pageUrl: `${EMU_ORIGIN}${detailHref}`,
    });
  }

  return out;
}

export function parseEmuLandTotalPages(html: string): number {
  const numBlock = html.match(/<div\b[^>]*class=["']num["'][^>]*>([\s\S]*?)<\/div>/i)?.[1];
  if (!numBlock) return 1;

  let maxPage = 1;
  for (const m of numBlock.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = decodeHtmlEntities(m[1]);
    const label = stripHtmlTags(m[2]);
    const hrefNum = href.match(/\/roms\/[^/]+\/(\d+)(?:[/?#]|$)/i);
    if (hrefNum) {
      maxPage = Math.max(maxPage, Number(hrefNum[1]));
    }
    if (/^\d+$/.test(label)) {
      maxPage = Math.max(maxPage, Number(label));
    }
  }
  return maxPage;
}

const RU_TO_EN_EMULAND: Array<[RegExp, string]> = [
  [/марио/gi, 'mario'],
  [/контра/gi, 'contra'],
  [/соник/gi, 'sonic'],
  [/танчики/gi, 'battle city'],
  [/аладдин/gi, 'aladdin'],
  [/черепашки/gi, 'turtles'],
  [/чип\s*и\s*дейл/gi, 'chip'],
  [/утиные\s*истории/gi, 'ducktales'],
  [/черный\s*плащ|чёрный\s*плащ/gi, 'darkwing'],
  [/боевые\s*жабы/gi, 'battletoads'],
  [/король\s*лев/gi, 'lion king'],
  [/тетрис/gi, 'tetris'],
  [/бомбермен/gi, 'bomberman'],
  [/мортал\s*комбат/gi, 'mortal kombat'],
];

export function normalizeEmuLandSearchQuery(raw: string): string {
  let out = raw.trim();
  for (const [re, en] of RU_TO_EN_EMULAND) {
    out = out.replace(re, en);
  }
  return out.trim();
}

export function parseEmuLandSearchHtml(
  html: string,
  plat: string
): InternetGameEntry[] {
  const out: InternetGameEntry[] = [];
  const route = plat !== 'all' ? PLATFORM_TO_EMULAND[plat] : undefined;
  const blocks = html.split(/<div\b[^>]*class=["']fcontainer["'][^>]*>/i);

  for (let i = 1; i < blocks.length; i++) {
    const block = blocks[i];
    const fheaderMatch = block.match(/<div\b[^>]*class=["']fheader["'][^>]*>([\s\S]*?)<\/div>/i);
    const headerLinks = fheaderMatch?.[1] || '';
    const sectionPlatform = detectPlatformFromEmuLandPath(
      headerLinks,
      route?.platform || 'other'
    );
    // Keep only systems supported by RetroBox cores
    if (
      !headerLinks.includes('/consoles/dendy') &&
      !headerLinks.includes('/consoles/genesis') &&
      !headerLinks.includes('/consoles/snes') &&
      !headerLinks.includes('/consoles/sms') &&
      !headerLinks.includes('/consoles/famicom_disk_system') &&
      !headerLinks.includes('/portable/gb') &&
      !headerLinks.includes('/portable/gbc') &&
      !headerLinks.includes('/portable/gba') &&
      !headerLinks.includes('/portable/gg')
    ) {
      continue;
    }

    for (const row of block.matchAll(/<p>([\s\S]*?)<\/p>/gi)) {
      const pHtml = row[1];
      const linkMatch = pHtml.match(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
      if (!linkMatch) continue;
      const detailHref = decodeHtmlEntities(linkMatch[1]).trim();
      const title = stripHtmlTags(linkMatch[2]);
      if (!title || !detailHref) continue;

      const rowPlat = detectPlatformFromEmuLandPath(detailHref, sectionPlatform);
      if (plat !== 'all' && rowPlat !== plat && !(plat === 'gb' && rowPlat === 'gbc')) {
        continue;
      }

      const imgMatch = pHtml.match(/<img\b[^>]*src=["']([^"']+)["']/i);
      const coverUrl = normalizeEmuLandUrl(imgMatch?.[1]);
      const mutedTags = [...pHtml.matchAll(/<small\b[^>]*class=["'][^"']*muted-text[^"']*["'][^>]*>([\s\S]*?)<\/small>/gi)]
        .map((m) => stripHtmlTags(m[1]).replace(/^\|\s*/, '').trim())
        .filter(Boolean);

      const genreTag = mutedTags.find((t) => !/^Игроки:/i.test(t) && !/^\(/.test(t)) || SERVER_PLATFORM_LABELS[rowPlat];
      const playersTag = mutedTags.find((t) => /^Игроки:/i.test(t))?.replace(/^Игроки:\s*/i, '') || '1–2 игрока';
      const slug = detailHref.replace(/[^a-zA-Z0-9_-]/g, '_');

      out.push({
        id: `emuland-${rowPlat}-${slug}`,
        source: 'emuland',
        sourceLabel: 'Emu-Land.net',
        platform: rowPlat,
        platformLabel: SERVER_PLATFORM_LABELS[rowPlat],
        title,
        description: `Картридж для ${SERVER_PLATFORM_LABELS[rowPlat]} (Emu-Land.net). Нажмите «Запуск» для автоматической загрузки ROM, русского описания и скриншотов.`,
        developer: 'Emu-Land.net',
        year: 'Классика',
        genre: genreTag,
        players: playersTag,
        coverUrl,
        screenshots: coverUrl ? [coverUrl] : [],
        romUrl: null,
        romFileName: `${title}.zip`,
        emulandPath: detailHref,
        pageUrl: `${EMU_ORIGIN}${detailHref}`,
      });
    }
  }

  return out.slice(0, 150);
}

function scoreVariant(v: EmuLandVariant, preferRussian: boolean): number {
  let score = 0;
  const lbl = v.label.toLowerCase();
  const grp = v.group.toLowerCase();

  if (v.isRussian) {
    score += preferRussian ? 300 : 15;
  }
  if (grp.includes('основн')) score += 60;
  if (/\((world|usa|u|w|ue|usa,\s*europe)\)/i.test(v.label)) score += 90;
  else if (/\((europe|e)\)/i.test(v.label)) score += 70;
  else if (/\((japan|j)\)/i.test(v.label)) score += 45;

  if (/\[\!\]/i.test(v.label)) score += 35;
  if (/\[b\d*\]|\[h|\[o|hack|beta|proto|sample|pirate|unl|пират/i.test(lbl) || grp.includes('пират')) {
    score -= 80;
  }
  if (/fds conversion/i.test(lbl)) score -= 35;
  return score;
}

export function parseMflVariants(mflHtml: string, preferRussian: boolean): EmuLandVariant[] {
  const variants: EmuLandVariant[] = [];
  const groups = mflHtml.split(/<div\b[^>]*class=["']collaps-item[^"']*["'][^>]*>/i);

  for (let i = 1; i < groups.length; i++) {
    const grpBlock = groups[i];
    const titleMatch = grpBlock.match(/<div\b[^>]*class=["']title["'][^>]*>([\s\S]*?)<\/div>/i);
    const groupName = stripHtmlTags(titleMatch?.[1] || 'Файлы');
    const isRusGroup = /перевед|рус/i.test(groupName);

    for (const item of grpBlock.matchAll(/<div\b[^>]*class=["']file["'][^>]*>([\s\S]*?)<\/div>/gi)) {
      const fHtml = item[1];
      const linkMatch = fHtml.match(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
      if (!linkMatch) continue;
      const href = decodeHtmlEntities(linkMatch[1]).trim();
      const label = stripHtmlTags(linkMatch[2]);
      if (!href || !label) continue;

      const sizeMatch = fHtml.match(/<small\b[^>]*class=["'][^"']*size[^"']*["'][^>]*>([\s\S]*?)<\/small>/i);
      const sizeLabel = stripHtmlTags(sizeMatch?.[1] || '').replace(/[()]/g, '').trim();
      const fidMatch = href.match(/[?&]fid=(\d+)/i);
      const isRussian = isRusGroup || /\(ru\)|\[t[\+\-]rus|rus/i.test(label);

      variants.push({
        fid: fidMatch?.[1] || `${variants.length}`,
        label,
        sizeLabel: sizeLabel || 'ZIP',
        group: groupName,
        mflUrl: href.startsWith('http') ? href : `${EMU_ORIGIN}${href}`,
        isRussian,
      });
    }
  }

  variants.sort((a, b) => scoreVariant(b, preferRussian) - scoreVariant(a, preferRussian));
  return variants;
}

export function parseEmuLandDetailHtml(
  html: string,
  normalizedPath: string,
  preferRussian = false
): {
  title: string;
  platform: ServerPlatformId;
  info: { genre: string; players: string; developer: string; year: string };
  description: string;
  screenshots: string[];
  mflPath: string | null;
  directHref: string | null;
} {
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const title = stripHtmlTags(h1Match?.[1] || '')
    .replace(/\s+/g, ' ')
    .trim() || normalizedPath.split('/').pop() || 'Игра';

  const platform = detectPlatformFromEmuLandPath(normalizedPath, 'nes');
  const info = parseInfoList(html);
  const screenshots = extractGalleryScreenshots(html);
  const description = extractCleanDescription(
    html,
    `Игра для ${SERVER_PLATFORM_LABELS[platform]} с сайта Emu-Land.net.`
  );

  const mflCallMatch = html.match(/mgame\(['"]([^'"]*act=getmfl[^'"]*)['"]/i);
  const directMatch = html.match(/game_dl\(['"]([^'"]+)['"]/i) || html.match(/href=["']([^"']*act=getfile[^"']*)["']/i);

  void preferRussian;
  return {
    title,
    platform,
    info,
    description,
    screenshots,
    mflPath: mflCallMatch?.[1] ? decodeHtmlEntities(mflCallMatch[1]) : null,
    directHref: directMatch?.[1] ? decodeHtmlEntities(directMatch[1]) : null,
  };
}
