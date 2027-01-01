export type ServerPlatformId = 'nes' | 'md' | 'sms' | 'snes' | 'gb' | 'gbc' | 'gba' | 'other';

export interface InternetGameEntry {
  id: string;
  source: 'emuland' | 'emurussia' | 'retrobrews' | 'archive' | 'custom_url' | 'dat';
  sourceLabel: string;
  platform: ServerPlatformId;
  platformLabel: string;
  title: string;
  description: string;
  developer: string;
  year: string;
  genre: string;
  players: string;
  coverUrl: string | null;
  screenshots?: string[];
  romUrl: string | null;
  romFileName: string | null;
  emulandPath?: string;
  archiveIdentifier?: string;
  archiveSearchHint?: string;
  networkGameId?: string;
  crc32?: string;
  sizeLabel?: string;
  pageUrl?: string;
}

const ROM_EXT_RE = /\.(nes|unf|fds|md|bin|gen|smd|sms|gg|sfc|smc|gb|gbc|gba|zip|7z)(?:\?|$)/i;

export const SERVER_PLATFORM_LABELS: Record<ServerPlatformId, string> = {
  nes: 'NES / Денди',
  md: 'Sega Mega Drive',
  sms: 'Sega SMS / GG',
  snes: 'Super Nintendo',
  gb: 'Game Boy',
  gbc: 'Game Boy Color',
  gba: 'Game Boy Advance',
  other: 'Ретро-система',
};

export function detectServerPlatform(textOrFileName: string, fallback: ServerPlatformId = 'nes'): ServerPlatformId {
  const s = textOrFileName.toLowerCase();
  if (/\.nes\b|\.unf\b|\.fds\b|\/nes\/|dendy|денди|famicom|nes-games/.test(s)) return 'nes';
  if (/\.md\b|\.bin\b|\.gen\b|\.smd\b|\/gen\/|mega drive|megadrive|genesis|md-games|сега|sega cd/.test(s)) return 'md';
  if (/\.sms\b|\.gg\b|\/sms\/|master system|game gear|sms-games/.test(s)) return 'sms';
  if (/\.sfc\b|\.smc\b|\/snes\/|super nintendo|super famicom|snes/.test(s)) return 'snes';
  if (/\.gba\b|\/gba\/|game boy advance|gba-games/.test(s)) return 'gba';
  if (/\.gbc\b|game boy color|gbc-games/.test(s)) return 'gbc';
  if (/\.gb\b|\/gb\/|game boy|gameboy/.test(s)) return 'gb';
  return fallback;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): string {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

export function isSafePublicUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80')
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => String.fromCharCode(parseInt(h, 16)));
}

export function stripHtmlTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveRelativeUrl(baseUrl: string, maybeRelative: string): string | null {
  const trimmed = maybeRelative.trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed, baseUrl).toString();
  } catch {
    return null;
  }
}

function extractXmlTag(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  if (!m) return '';
  const inner = m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  return decodeHtmlEntities(inner).trim();
}

function formatReleaseYear(rawDate: string): string {
  const m = rawDate.match(/^(\d{4})/);
  return m ? m[1] : 'Homebrew';
}

export function parseGamelistXml(
  xmlText: string,
  baseUrl: string,
  source: InternetGameEntry['source'] = 'retrobrews',
  sourceLabel = 'Retrobrews (GitHub)',
  defaultPlatform: ServerPlatformId = 'nes'
): InternetGameEntry[] {
  const entries: InternetGameEntry[] = [];
  const gameMatches = xmlText.matchAll(/<game\b[^>]*>([\s\S]*?)<\/game>/gi);

  let idx = 0;
  for (const match of gameMatches) {
    const block = match[1];
    const relPath = extractXmlTag(block, 'path');
    const name = extractXmlTag(block, 'name');
    if (!name || !relPath) continue;

    const romUrl = resolveRelativeUrl(baseUrl, relPath);
    if (!romUrl || !ROM_EXT_RE.test(romUrl)) continue;

    const platform = detectServerPlatform(`${romUrl} ${baseUrl}`, defaultPlatform);
    const desc = stripHtmlTags(extractXmlTag(block, 'desc')) || `Homebrew-игра для ${SERVER_PLATFORM_LABELS[platform]}.`;
    const rawImg = extractXmlTag(block, 'image');
    const coverUrl = rawImg ? resolveRelativeUrl(baseUrl, rawImg) : null;
    const developer = extractXmlTag(block, 'developer') || 'Сообщество Retrobrews';
    const year = formatReleaseYear(extractXmlTag(block, 'releasedate'));
    const playersRaw = extractXmlTag(block, 'players');
    const players = playersRaw ? `${playersRaw} игр.` : '1 игрок';
    const rawGenre = extractXmlTag(block, 'genre');
    const genre = rawGenre && rawGenre.toLowerCase() !== name.toLowerCase() ? rawGenre : 'Homebrew';
    const fileName = relPath.split('/').pop() || `${name}.nes`;

    entries.push({
      id: `${source}-${platform}-${idx++}-${fileName.replace(/[^a-zA-Z0-9_-]/g, '')}`,
      source,
      sourceLabel,
      platform,
      platformLabel: SERVER_PLATFORM_LABELS[platform],
      title: name,
      description: desc,
      developer,
      year,
      genre,
      players,
      coverUrl,
      romUrl,
      romFileName: fileName,
      pageUrl: baseUrl,
    });
  }
  return entries;
}

export function parseDatCatalog(rawText: string): InternetGameEntry[] {
  const entries: InternetGameEntry[] = [];
  const headerName = rawText.match(/<name>([^<]+)<\/name>|name\s+"([^"]+)"/i);
  const guessedPlatform = detectServerPlatform(headerName?.[1] || headerName?.[2] || rawText.slice(0, 600), 'nes');

  if (rawText.includes('<game')) {
    const gameMatches = rawText.matchAll(/<game\b([^>]*)>([\s\S]*?)<\/game>/gi);
    let idx = 0;
    for (const m of gameMatches) {
      const attrs = m[1];
      const body = m[2];
      const attrName = attrs.match(/name="([^"]+)"/i)?.[1] || '';
      const desc = extractXmlTag(body, 'description') || attrName;
      const romTag = body.match(/<rom\b([^>]*)/i)?.[1] || '';
      const romName = romTag.match(/name="([^"]+)"/i)?.[1] || `${attrName}.nes`;
      const crc = romTag.match(/crc="([0-9a-fA-F]+)"/i)?.[1]?.toUpperCase();
      const sizeBytes = Number(romTag.match(/size="(\d+)"/i)?.[1] || '0');
      const title = decodeHtmlEntities(desc || attrName).trim();
      if (!title) continue;

      const plat = detectServerPlatform(romName, guessedPlatform);
      entries.push({
        id: `dat-xml-${idx++}`,
        source: 'dat',
        sourceLabel: 'База DAT/XML',
        platform: plat,
        platformLabel: SERVER_PLATFORM_LABELS[plat],
        title,
        description: `Запись базы данных ROM${crc ? ` · CRC32: ${crc}` : ''}${sizeBytes ? ` · ${Math.round(sizeBytes / 1024)} КБ` : ''}.`,
        developer: 'Каталог No-Intro / DAT',
        year: 'DAT',
        genre: 'База ROM',
        players: '1–2 игрока',
        coverUrl: null,
        romUrl: null,
        romFileName: romName,
        archiveSearchHint: title.replace(/\s*\([^)]*\)/g, '').trim(),
        crc32: crc,
        sizeLabel: sizeBytes ? `${Math.round(sizeBytes / 1024)} КБ` : undefined,
      });
      if (entries.length >= 400) break;
    }
    if (entries.length > 0) return entries;
  }

  const cmpMatches = rawText.matchAll(/game\s*\(([\s\S]*?)\n\s*\)/gi);
  let idx = 0;
  for (const m of cmpMatches) {
    const block = m[1];
    const name = block.match(/name\s+"([^"]+)"/i)?.[1] || '';
    const desc = block.match(/description\s+"([^"]+)"/i)?.[1] || name;
    const crc = block.match(/\bcrc\s+([0-9a-fA-F]{8})/i)?.[1]?.toUpperCase();
    const sizeBytes = Number(block.match(/\bsize\s+(\d+)/i)?.[1] || '0');
    const romFile = block.match(/rom\s*\([^)]*name\s+"([^"]+)"/i)?.[1] || `${name}.nes`;
    if (!desc) continue;

    const plat = detectServerPlatform(romFile, guessedPlatform);
    entries.push({
      id: `dat-cmp-${idx++}`,
      source: 'dat',
      sourceLabel: 'База ClrMamePro DAT',
      platform: plat,
      platformLabel: SERVER_PLATFORM_LABELS[plat],
      title: desc,
      description: `Индекс картриджа из DAT-файла${crc ? ` · CRC32: ${crc}` : ''}.`,
      developer: 'Каталог DAT',
      year: 'DAT',
      genre: 'База ROM',
      players: '1–2 игрока',
      coverUrl: null,
      romUrl: null,
      romFileName: romFile,
      archiveSearchHint: desc.replace(/\s*\([^)]*\)/g, '').trim(),
      crc32: crc,
      sizeLabel: sizeBytes ? `${Math.round(sizeBytes / 1024)} КБ` : undefined,
    });
    if (entries.length >= 400) break;
  }

  return entries;
}

function extractMetaTag(html: string, nameOrProp: string): string {
  const r1 = new RegExp(
    `<meta[^>]+(?:name|property)=["']${nameOrProp}["'][^>]+content=["']([^"']+)["']`,
    'i'
  );
  const r2 = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["']${nameOrProp}["']`,
    'i'
  );
  const raw = html.match(r1)?.[1] || html.match(r2)?.[1] || '';
  return decodeHtmlEntities(raw).trim();
}

function mapEmuRussiaConsoleLabel(rawSys: string, fallback: ServerPlatformId): ServerPlatformId {
  const s = rawSys.toLowerCase();
  if (s.includes('dendy') || s.includes('денди') || s.includes('(nes)') || s.includes('/nes/')) return 'nes';
  if (s.includes('genesis') || s.includes('mega drive') || s.includes('/gen/')) return 'md';
  if (s.includes('master system') || s.includes('game gear') || s.includes('/sms/')) return 'sms';
  if (s.includes('super nintendo') || s.includes('snes') || s.includes('/snes/')) return 'snes';
  if (s.includes('game boy advance') || s.includes('gba') || s.includes('/gba/')) return 'gba';
  if (s.includes('game boy color') || s.includes('gbc')) return 'gbc';
  if (s.includes('game boy') || s.includes('/gb/')) return 'gb';
  return fallback;
}

/**
 * Parses Russian encyclopedia / game catalog HTML from emu-russia.net
 * (works for both console browse pages and search results).
 */
export function parseEmuRussiaHtml(
  html: string,
  pageUrl: string,
  defaultPlatform: ServerPlatformId = 'nes'
): InternetGameEntry[] {
  const entries: InternetGameEntry[] = [];
  const baseObjUrl = new URL(pageUrl);

  // Split by gdb_table pairs: metadata table followed by screenshot + description table
  const parts = html.split(/<table\b[^>]*class=["']gdb_table["'][^>]*>/i);
  if (parts.length < 3) return entries;

  let currentConsolePlatform: ServerPlatformId = defaultPlatform;

  for (let i = 1; i + 1 < parts.length; i += 2) {
    // Check preceding chunk for `<tr class="hd5"><td>Console Name</td></tr>` in search pages
    const prevChunk = parts[i - 1];
    const hd5Matches = [...prevChunk.matchAll(/<tr\b[^>]*class=["']hd5["'][^>]*>\s*<td[^>]*>([\s\S]*?)<\/td>/gi)];
    if (hd5Matches.length > 0) {
      const sysLabel = stripHtmlTags(hd5Matches[hd5Matches.length - 1][1]);
      currentConsolePlatform = mapEmuRussiaConsoleLabel(sysLabel, defaultPlatform);
    }

    const metaTable = parts[i].split(/<\/table>/i)[0] || '';
    const descTable = parts[i + 1].split(/<\/table>/i)[0] || '';

    const rows = new Map<string, string>();
    for (const r of metaTable.matchAll(/<tr[^>]*>\s*<td[^>]*class=["']gdb_left_col["'][^>]*>([\s\S]*?)<\/td>\s*<td[^>]*class=["']gdb_right_col["'][^>]*>([\s\S]*?)<\/td>/gi)) {
      const k = stripHtmlTags(r[1]).toLowerCase();
      const v = stripHtmlTags(r[2]);
      if (k && v && !rows.has(k)) {
        rows.set(k, v);
      }
    }

    const title =
      rows.get('американское название') ||
      rows.get('европейское название') ||
      rows.get('русское название') ||
      rows.get('японское название') ||
      rows.get('другие названия') ||
      '';

    if (!title) continue;

    // Extract page link & cover screenshot from descTable or metaTable links
    const linkMatch = descTable.match(/href=["']([^"']*\/roms\/[^"']+)["']/i) || metaTable.match(/href=["']([^"']*\/roms\/[^"']+\/0-Z\/full\/[^"']+)["']/i);
    const rawPageHref = linkMatch?.[1] || '';
    const detailUrl = rawPageHref ? resolveRelativeUrl(baseObjUrl.toString(), rawPageHref) : pageUrl;

    const imgMatch = descTable.match(/<img\b[^>]*src=["']([^"']*\/gdb\/[^"']+)["']/i);
    const coverUrl = imgMatch?.[1] ? resolveRelativeUrl(baseObjUrl.toString(), imgMatch[1]) : null;

    const descMatch = descTable.match(/<td\b[^>]*class=["']gdb_right_col["'][^>]*>([\s\S]*?)<\/td>/i);
    const rawDesc = descMatch ? stripHtmlTags(descMatch[1]) : '';
    const description =
      rawDesc && !rawDesc.includes('описания для этой игры ещё нет')
        ? rawDesc
        : 'Игра из русскоязычного каталога Эму-Россия.';

    const urlPlatform = mapEmuRussiaConsoleLabel(
      `${rawPageHref} ${imgMatch?.[1] || ''} ${pageUrl}`,
      currentConsolePlatform
    );

    const year = rows.get('год выпуска') || 'Ретро';
    const developer = rows.get('издатель/разработчик') || 'Эму-Россия';
    const playersRaw = rows.get('игроки');
    const players = playersRaw ? `${playersRaw} игр.` : '1–2 игрока';
    const genre = rows.get('жанр') || 'Ретро';

    entries.push({
      id: `emurussia-${urlPlatform}-${entries.length}-${title.slice(0, 18).replace(/[^a-zA-Z0-9_-]/g, '')}`,
      source: 'emurussia',
      sourceLabel: 'Эму-Россия (RU)',
      platform: urlPlatform,
      platformLabel: SERVER_PLATFORM_LABELS[urlPlatform],
      title,
      description,
      developer,
      year,
      genre,
      players,
      coverUrl,
      romUrl: null,
      romFileName: null,
      archiveSearchHint: title,
      pageUrl: detailUrl || pageUrl,
    });

    if (entries.length >= 120) break;
  }

  return entries;
}

export function parseHtmlGamePage(html: string, pageUrl: string): InternetGameEntry[] {
  if (/emu-russia\.net/i.test(pageUrl) && html.includes('gdb_table')) {
    const emuEntries = parseEmuRussiaHtml(html, pageUrl, detectServerPlatform(pageUrl, 'nes'));
    if (emuEntries.length > 0) return emuEntries;
  }

  const ogTitle = extractMetaTag(html, 'og:title');
  const docTitle = decodeHtmlEntities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').trim();
  const baseTitle = ogTitle || docTitle || new URL(pageUrl).hostname;

  const ogDesc = extractMetaTag(html, 'og:description');
  const metaDesc = extractMetaTag(html, 'description');
  const firstPara = stripHtmlTags(html.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1] || '');
  const description =
    ogDesc || metaDesc || (firstPara.length > 24 ? firstPara.slice(0, 320) : 'Страница игры, разобранная HTML-парсером.');

  const ogImage = extractMetaTag(html, 'og:image');
  let coverUrl = ogImage ? resolveRelativeUrl(pageUrl, ogImage) : null;
  if (!coverUrl) {
    const imgMatch = html.match(/<img[^>]+src=["']([^"']+\.(?:png|jpe?g|webp))(?:\?[^"']*)?["']/i);
    if (imgMatch?.[1]) {
      coverUrl = resolveRelativeUrl(pageUrl, imgMatch[1]);
    }
  }

  const links: Array<{ url: string; label: string }> = [];
  const seen = new Set<string>();
  const anchorRe = /<a\b[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const m of html.matchAll(anchorRe)) {
    const href = m[1];
    if (!ROM_EXT_RE.test(href)) continue;
    const abs = resolveRelativeUrl(pageUrl, href);
    if (!abs || seen.has(abs)) continue;
    seen.add(abs);
    const label = stripHtmlTags(m[2]) || abs.split('/').pop() || 'game.nes';
    links.push({ url: abs, label });
  }

  if (links.length === 0) {
    const plat = detectServerPlatform(`${pageUrl} ${baseTitle}`, 'other');
    return [
      {
        id: `html-${Date.now()}`,
        source: 'custom_url',
        sourceLabel: 'HTML-парсер',
        platform: plat,
        platformLabel: SERVER_PLATFORM_LABELS[plat],
        title: baseTitle,
        description,
        developer: new URL(pageUrl).hostname,
        year: 'Web',
        genre: 'Веб-страница',
        players: '1 игрок',
        coverUrl,
        romUrl: null,
        romFileName: null,
        archiveSearchHint: baseTitle,
        pageUrl,
      },
    ];
  }

  return links.slice(0, 100).map((lnk, idx) => {
    const fileName = lnk.url.split('/').pop()?.split('?')[0] || `rom-${idx}.nes`;
    const plat = detectServerPlatform(`${fileName} ${pageUrl}`, 'nes');
    const cleanName =
      links.length === 1
        ? baseTitle
        : lnk.label && lnk.label.length > 2 && !lnk.label.startsWith('http')
          ? lnk.label.replace(/\.(nes|zip|7z|md|bin|gen|sfc|smc|gb|gbc|gba|sms|gg)$/i, '')
          : fileName.replace(/\.(nes|zip|7z|md|bin|gen|sfc|smc|gb|gbc|gba|sms|gg)$/i, '');

    return {
      id: `html-${idx}-${fileName.replace(/[^a-zA-Z0-9_-]/g, '')}`,
      source: 'custom_url',
      sourceLabel: 'HTML-парсер',
      platform: plat,
      platformLabel: SERVER_PLATFORM_LABELS[plat],
      title: cleanName,
      description,
      developer: new URL(pageUrl).hostname,
      year: 'Web',
      genre: 'Извлечённый ROM',
      players: '1–2 игрока',
      coverUrl,
      romUrl: lnk.url,
      romFileName: fileName,
      pageUrl,
    };
  });
}

export function parseJsonCatalog(jsonText: string, baseUrl: string): InternetGameEntry[] {
  const parsed = JSON.parse(jsonText) as unknown;
  let arr: unknown[] = [];
  if (Array.isArray(parsed)) {
    arr = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const candidate = obj.games || obj.items || obj.results || obj.docs || obj.data;
    if (Array.isArray(candidate)) arr = candidate;
  }

  const out: InternetGameEntry[] = [];
  for (let i = 0; i < arr.length && out.length < 150; i++) {
    const item = arr[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const title = String(rec.title || rec.name || rec.identifier || '').trim();
    if (!title) continue;
    const rawDesc = Array.isArray(rec.description)
      ? rec.description.join(' ')
      : String(rec.description || rec.desc || rec.summary || '');
    const description = stripHtmlTags(rawDesc) || 'Запись из JSON-каталога.';
    const rawImg = String(rec.cover || rec.coverUrl || rec.image || rec.thumbnail || '');
    const coverUrl = rawImg ? resolveRelativeUrl(baseUrl, rawImg) : null;
    const rawRom = String(rec.rom || rec.romUrl || rec.downloadUrl || rec.url || rec.file || '');
    const romUrl = rawRom && ROM_EXT_RE.test(rawRom) ? resolveRelativeUrl(baseUrl, rawRom) : null;
    const plat = detectServerPlatform(`${romUrl || ''} ${title} ${description}`, 'nes');

    out.push({
      id: `json-${i}-${title.slice(0, 16).replace(/[^a-zA-Z0-9_-]/g, '')}`,
      source: 'custom_url',
      sourceLabel: 'JSON-парсер',
      platform: plat,
      platformLabel: SERVER_PLATFORM_LABELS[plat],
      title,
      description,
      developer: String(rec.developer || rec.author || rec.creator || 'Не указан'),
      year: String(rec.year || rec.date || 'Homebrew').slice(0, 10),
      genre: String(rec.genre || 'Homebrew'),
      players: String(rec.players || '1 игрок'),
      coverUrl,
      romUrl,
      romFileName: romUrl ? romUrl.split('/').pop()?.split('?')[0] || `${title}.nes` : null,
      pageUrl: baseUrl,
    });
  }
  return out;
}

export async function parseUrlSmart(rawUrl: string): Promise<{
  kind: string;
  entries: InternetGameEntry[];
}> {
  let current = isSafePublicUrl(rawUrl);
  if (!current) {
    throw new Error('Укажите корректную публичную HTTP/HTTPS-ссылку.');
  }

  let res: Response | null = null;
  for (let hop = 0; hop < 4; hop++) {
    const attempt = await fetch(current.toString(), {
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
      headers: {
        'User-Agent': 'RetroBox8Bit-CatalogParser/2.0',
        Accept: 'application/xml, text/xml, application/json, text/html, text/plain, */*',
      },
    });
    if (attempt.status >= 300 && attempt.status < 400) {
      const loc = attempt.headers.get('location');
      if (!loc) break;
      const nextSafe = isSafePublicUrl(new URL(loc, current).toString());
      if (!nextSafe) throw new Error('Ссылка перенаправляет на недопустимый локальный адрес.');
      current = nextSafe;
      continue;
    }
    res = attempt;
    break;
  }

  if (!res) {
    throw new Error('Слишком много перенаправлений при загрузке URL.');
  }
  const safe = current;
  if (!res.ok) {
    throw new Error(`Сервер источника вернул ошибку HTTP ${res.status}`);
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const text = await res.text();
  if (text.length > 6_000_000) {
    throw new Error('Файл ответа слишком большой для парсинга (> 6 МБ).');
  }

  const trimmed = text.trimStart();
  if (contentType.includes('json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return {
      kind: 'JSON-каталог',
      entries: parseJsonCatalog(text, safe.toString()),
    };
  }

  if (trimmed.includes('<gameList') || trimmed.includes('<game>')) {
    const plat = detectServerPlatform(safe.toString(), 'nes');
    const list = parseGamelistXml(text, safe.toString(), 'custom_url', 'XML Gamelist', plat);
    if (list.length > 0) {
      return { kind: 'XML Gamelist', entries: list };
    }
  }

  if (trimmed.includes('<datafile') || /^clrmamepro\s*\(/im.test(trimmed) || /\ngame\s*\(/i.test(trimmed)) {
    const datEntries = parseDatCatalog(text);
    if (datEntries.length > 0) {
      return { kind: 'DAT / No-Intro база', entries: datEntries };
    }
  }

  return {
    kind: /emu-russia\.net/i.test(safe.hostname) ? 'Эму-Россия (RU каталог)' : 'HTML-страница / OpenGraph',
    entries: parseHtmlGamePage(text, safe.toString()),
  };
}

export async function searchEmuRussiaCatalog(params: {
  q?: string;
  consoleId?: string;
  letter?: string;
}): Promise<InternetGameEntry[]> {
  const sysMap: Record<string, { path: string; plat: ServerPlatformId }> = {
    nes: { path: 'nes', plat: 'nes' },
    md: { path: 'gen', plat: 'md' },
    snes: { path: 'snes', plat: 'snes' },
    gb: { path: 'gb', plat: 'gb' },
    gbc: { path: 'gbc', plat: 'gbc' },
    gba: { path: 'gba', plat: 'gba' },
    sms: { path: 'sms', plat: 'sms' },
  };
  const chosen = sysMap[params.consoleId || 'nes'] || sysMap.nes;
  const q = (params.q || '').trim();
  const filterConsole = params.consoleId && params.consoleId !== 'all';
  const keepConsole = (entries: InternetGameEntry[]) =>
    filterConsole
      ? entries.filter((e) => e.platform === chosen.plat || (chosen.plat === 'gb' && e.platform === 'gbc'))
      : entries;

  const fetchBrowseLetter = async (letter: string): Promise<InternetGameEntry[]> => {
    const url = `https://emu-russia.net/ru/roms/${chosen.path}/${letter}/full/`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(10000),
      headers: { 'User-Agent': 'RetroBox8Bit-CatalogParser/2.0' },
    });
    if (!res.ok) {
      throw new Error(`Эму-Россия вернула ошибку HTTP ${res.status}`);
    }
    const html = await res.text();
    return parseEmuRussiaHtml(html, url, chosen.plat);
  };

  if (q) {
    const firstChar = q.replace(/^[^\p{L}\p{N}]+/u, '').charAt(0).toLowerCase();
    const letter = /[0-9]/.test(firstChar) ? '0-9' : /[a-z]/.test(firstChar) ? firstChar : '';
    if (letter) {
      try {
        const qLow = q.toLowerCase();
        const hits = keepConsole(await fetchBrowseLetter(letter)).filter((e) =>
          e.title.toLowerCase().includes(qLow)
        );
        if (hits.length > 0) return hits;
      } catch {
        // Fall back to site-wide search below
      }
    }
    const res = await fetch('https://emu-russia.net/ru/search/', {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      headers: {
        'User-Agent': 'RetroBox8Bit-CatalogParser/2.0',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ Search_Field: q, Submit: 'Искать!' }).toString(),
    });
    if (!res.ok) {
      throw new Error(`Эму-Россия вернула ошибку HTTP ${res.status}`);
    }
    const html = await res.text();
    return keepConsole(parseEmuRussiaHtml(html, 'https://emu-russia.net/ru/search/', chosen.plat));
  }

  const safeLetter = /^[0-9a-z]$/i.test(params.letter || '')
    ? (params.letter || 'a').toLowerCase()
    : params.letter === '0-9'
      ? '0-9'
      : 'a';
  return fetchBrowseLetter(safeLetter);
}

export async function searchArchiveOrgUniversal(params: {
  q: string;
  platform?: string;
  rusOnly?: boolean;
  section?: string;
}): Promise<InternetGameEntry[]> {
  const cleanQ = expandQueryForSearch(params.q).replace(/["()[\]]/g, ' ');
  const plat = params.platform || 'all';
  const sec = (params.section || 'top').toLowerCase();

  let platFilter =
    '(nes OR dendy OR famicom OR genesis OR "mega drive" OR snes OR "super nintendo" OR "game boy" OR gba OR "master system")';
  if (plat === 'nes') platFilter = '(subject:nes OR subject:famicom OR title:nes OR title:dendy OR title:famicom)';
  else if (plat === 'md') platFilter = '(subject:genesis OR subject:"mega drive" OR title:genesis OR title:"mega drive" OR description:"mega drive" OR description:"sega genesis")';
  else if (plat === 'snes') platFilter = '(subject:snes OR subject:"super nintendo" OR title:snes OR title:"super nintendo")';
  else if (plat === 'gb' || plat === 'gbc') platFilter = '(subject:"game boy" OR title:"game boy" OR title:gbc)';
  else if (plat === 'gba') platFilter = '(subject:"game boy advance" OR title:gba OR title:"game boy advance")';
  else if (plat === 'sms') platFilter = '(subject:"master system" OR subject:"game gear" OR title:"master system")';

  const rusFilter = params.rusOnly || sec === 'ru' ? ' AND (russian OR rus OR "T+Rus" OR dendy OR "на русском")' : '';
  let textFilter = cleanQ ? ` AND title:(${cleanQ})` : '';
  if (!cleanQ) {
    if (/^[a-z]$/.test(sec)) textFilter = ` AND title:${sec}*`;
    else if (sec === '0-9') textFilter = ' AND title:(0* OR 1* OR 2* OR 3* OR 4* OR 5* OR 6* OR 7* OR 8* OR 9*)';
  }
  const sizeFilter = ' AND item_size:[1024 TO 25000000]';
  const noiseFilter =
    ' AND NOT (dreamcast OR saturn OR playstation OR ps1 OR ps2 OR ps3 OR xbox OR wii OR dos OR soundtrack OR ost OR manual OR magazine OR scans OR torrent OR arcade OR mame OR bios OR retroarch OR emulator OR winampskin OR "rom collection" OR collection OR crossover OR "paint composer")';
  const qExpr = `mediatype:software AND ${platFilter}${rusFilter}${textFilter}${sizeFilter}${noiseFilter}`;

  const url = new URL('https://archive.org/advancedsearch.php');
  url.searchParams.set('q', qExpr);
  url.searchParams.append('fl[]', 'identifier');
  url.searchParams.append('fl[]', 'title');
  url.searchParams.append('fl[]', 'description');
  url.searchParams.append('fl[]', 'creator');
  url.searchParams.append('fl[]', 'year');
  url.searchParams.append('fl[]', 'subject');
  url.searchParams.append('fl[]', 'item_size');
  url.searchParams.append('sort[]', sec === 'best' ? 'avg_rating desc' : 'downloads desc');
  url.searchParams.set('rows', '30');
  url.searchParams.set('output', 'json');

  const res = await fetch(url.toString(), {
    signal: AbortSignal.timeout(9000),
    headers: { 'User-Agent': 'RetroBox8Bit-CatalogParser/2.0' },
  });
  if (!res.ok) {
    throw new Error(`Archive.org ответил с кодом ${res.status}`);
  }
  const data = (await res.json()) as {
    response?: {
      docs?: Array<{
        identifier: string;
        title?: string;
        description?: string | string[];
        creator?: string | string[];
        subject?: string | string[];
        year?: string | number;
        item_size?: number;
      }>;
    };
  };

  const docs = data.response?.docs || [];
  return docs.map((doc) => {
    const descRaw = Array.isArray(doc.description)
      ? doc.description.join(' ')
      : doc.description || '';
    const subjRaw = Array.isArray(doc.subject) ? doc.subject.join(' ') : doc.subject || '';
    const creatorRaw = Array.isArray(doc.creator)
      ? doc.creator[0] || 'Archive.org'
      : doc.creator || 'Сообщество Archive.org';

    const fallbackPlat: ServerPlatformId =
      plat !== 'all' ? (plat as ServerPlatformId) : 'nes';
    const detectedPlat = detectServerPlatform(
      `${doc.title || ''} ${doc.identifier} ${subjRaw} ${descRaw}`,
      fallbackPlat
    );
    const sizeKb = doc.item_size ? Math.max(1, Math.round(doc.item_size / 1024)) : 0;

    return {
      id: `archive-${doc.identifier}`,
      source: 'archive',
      sourceLabel: params.rusOnly ? 'Archive.org (RU)' : 'Archive.org',
      platform: detectedPlat,
      platformLabel: SERVER_PLATFORM_LABELS[detectedPlat],
      archiveIdentifier: doc.identifier,
      title: String(doc.title || doc.identifier),
      description:
        stripHtmlTags(descRaw).slice(0, 320) ||
        `Образ для ${SERVER_PLATFORM_LABELS[detectedPlat]} (готов к запуску).`,
      developer: String(creatorRaw),
      year: doc.year ? String(doc.year) : 'Архив',
      genre: params.rusOnly ? 'Русский перевод / ROM' : 'Internet Archive',
      players: '1–2 игрока',
      coverUrl: `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
      romUrl: null,
      romFileName: null,
      sizeLabel: sizeKb > 0 ? `${sizeKb} КБ` : undefined,
      pageUrl: `https://archive.org/details/${encodeURIComponent(doc.identifier)}`,
    };
  });
}

interface IndexedPackSpec {
  identifier: string;
  platform: ServerPlatformId;
  isRussian: boolean;
  sourceLabel: string;
}

const ARCHIVE_INDEXED_PACKS: IndexedPackSpec[] = [
  {
    identifier: 'nes-nintendo-entertainment-system-dendy-famicom',
    platform: 'nes',
    isRussian: true,
    sourceLabel: 'Денди / NES (RU)',
  },
  {
    identifier: 'Nes-Unl-roms',
    platform: 'nes',
    isRussian: false,
    sourceLabel: 'Денди / Многоигровки',
  },
  {
    identifier: 'Sega-Mega-Drive-Genesis-RUS-roms-torrent',
    platform: 'md',
    isRussian: true,
    sourceLabel: 'Sega MD (RU)',
  },
  {
    identifier: 'Super-Nintendo-Entertainment-System-RUS-roms-torrent',
    platform: 'snes',
    isRussian: true,
    sourceLabel: 'SNES (RU)',
  },
  {
    identifier: 'no-intro-nes-roms-from-myrient-a-e',
    platform: 'nes',
    isRussian: false,
    sourceLabel: 'NES База A–E',
  },
  {
    identifier: 'no-intro-nes-roms-from-myrient-f-l',
    platform: 'nes',
    isRussian: false,
    sourceLabel: 'NES База F–L',
  },
  {
    identifier: 'no-intro-nes-roms-from-myrient-m-r',
    platform: 'nes',
    isRussian: false,
    sourceLabel: 'NES База M–R',
  },
  {
    identifier: 'no-intro-nes-roms-from-myrient-s-z',
    platform: 'nes',
    isRussian: false,
    sourceLabel: 'NES База S–Z',
  },
];

const archivePackCache = new Map<
  string,
  { fetchedAt: number; items: InternetGameEntry[] }
>();

function cleanRomDisplayName(fileName: string): string {
  return fileName
    .replace(/\.(nes|unf|fds|md|gen|bin|smd|sfc|smc|gb|gbc|gba|sms|gg|zip|7z)$/i, '')
    .replace(/_/g, ' ')
    .trim();
}

async function getIndexedPackEntries(spec: IndexedPackSpec): Promise<InternetGameEntry[]> {
  const now = Date.now();
  const cached = archivePackCache.get(spec.identifier);
  if (cached && now - cached.fetchedAt < 12 * 60 * 60 * 1000) {
    return cached.items;
  }

  const res = await fetch(
    `https://archive.org/metadata/${encodeURIComponent(spec.identifier)}/files`,
    {
      signal: AbortSignal.timeout(10000),
      headers: { 'User-Agent': 'RetroBox8Bit-Index/2.0' },
    }
  );
  if (!res.ok) return cached?.items || [];
  const data = (await res.json()) as {
    result?: Array<{ name: string; size?: string | number }>;
  };

  const files = (data.result || []).filter((f) => {
    const base = f.name.split('/').pop() || '';
    if (!base || f.name.includes('__MACOSX/') || base.startsWith('._')) return false;
    return (
      /\.(nes|unf|fds|md|gen|bin|smd|sfc|smc|gb|gbc|gba|sms|gg|zip|7z)$/i.test(f.name) &&
      !f.name.endsWith('_archive.torrent')
    );
  });

  const items: InternetGameEntry[] = files.map((f, idx) => {
    const cleanTitle = cleanRomDisplayName(f.name.split('/').pop() || f.name);
    const sizeKb = f.size ? Math.max(1, Math.round(Number(f.size) / 1024)) : 0;
    const encodedPath = f.name
      .split('/')
      .map((p) => encodeURIComponent(p))
      .join('/');
    const hasRusTag = spec.isRussian || /\[T[\+\-]Rus|\(Rus\)|\bRus\b/i.test(cleanTitle);

    return {
      id: `pack-${spec.identifier}-${idx}`,
      source: 'archive',
      sourceLabel: hasRusTag ? `${SERVER_PLATFORM_LABELS[spec.platform]} (RU)` : spec.sourceLabel,
      platform: spec.platform,
      platformLabel: SERVER_PLATFORM_LABELS[spec.platform],
      title: cleanTitle,
      description: hasRusTag
        ? `Русская версия для ${SERVER_PLATFORM_LABELS[spec.platform]} · прямой запуск в 1 клик.`
        : `Проверенный образ картриджа ${SERVER_PLATFORM_LABELS[spec.platform]} · прямой запуск в 1 клик.`,
      developer: spec.sourceLabel,
      year: hasRusTag ? 'RU' : 'ROM',
      genre: hasRusTag ? 'Русский перевод' : SERVER_PLATFORM_LABELS[spec.platform],
      players: '1–2 игрока',
      coverUrl: null,
      romUrl: `https://archive.org/download/${encodeURIComponent(spec.identifier)}/${encodedPath}`,
      romFileName: f.name.split('/').pop() || f.name,
      sizeLabel: sizeKb > 0 ? `${sizeKb} КБ` : undefined,
      pageUrl: `https://archive.org/details/${encodeURIComponent(spec.identifier)}`,
    };
  });

  archivePackCache.set(spec.identifier, { fetchedAt: now, items });
  return items;
}

function scoreRomMatch(entry: InternetGameEntry, queryLower: string): number {
  const titleLower = entry.title.toLowerCase();
  if (!queryLower) {
    let base = 0;
    if (/\[T\+Rus/i.test(entry.title) || entry.genre === 'Русский перевод') base += 25;
    if (entry.romUrl) base += 20;
    return base;
  }

  let score = 0;
  const words = queryLower.split(/\s+/).filter(Boolean);
  for (const w of words) {
    if (!titleLower.includes(w)) return -1;
  }

  if (titleLower.startsWith(queryLower)) score += 120;
  else if (titleLower.includes(` ${queryLower}`)) score += 85;
  else score += 50;

  // Prefer direct playable ROM files over archive search items
  if (entry.romUrl) score += 45;
  // Prefer Russian translations & standard clean USA/Europe/World releases
  if (/\[T\+Rus|\(Rus\)/i.test(entry.title) || entry.genre === 'Русский перевод') score += 35;
  if (/\((USA|World|Europe|En)\)/i.test(entry.title)) score += 20;
  if (/\((Beta|Proto|Sample|Demo|Unl|Pirate)/i.test(entry.title)) score -= 28;
  if (/\[b\d*\]|Hack/i.test(entry.title)) score -= 12;

  return score;
}

const RU_QUERY_ALIASES: Array<[RegExp, string]> = [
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
  [/принц\s*персии/gi, 'prince of persia'],
  [/червяк\s*джим/gi, 'earthworm jim'],
  [/мортал\s*комбат/gi, 'mortal kombat'],
];

function expandQueryForSearch(raw: string): string {
  let out = raw.trim();
  for (const [re, en] of RU_QUERY_ALIASES) {
    out = out.replace(re, en);
  }
  return out;
}

export async function searchIndexedDirectRoms(params: {
  q: string;
  platform?: string;
  rusOnly?: boolean;
}): Promise<InternetGameEntry[]> {
  const plat = params.platform || 'all';
  const qLower = expandQueryForSearch(params.q).toLowerCase();

  // Select only relevant packs to minimize latency
  const targetPacks = ARCHIVE_INDEXED_PACKS.filter((p) => {
    if (plat !== 'all' && p.platform !== plat) return false;
    if (params.rusOnly && !p.isRussian) return false;
    // Skip non-matching alphabetical NES Myrient slices if query starts with ASCII letter
    if (
      qLower &&
      p.identifier.startsWith('no-intro-nes-roms-from-myrient-') &&
      /^[a-z]/.test(qLower)
    ) {
      const ch = qLower[0];
      if (p.identifier.endsWith('-a-e') && !(ch >= 'a' && ch <= 'e')) return false;
      if (p.identifier.endsWith('-f-l') && !(ch >= 'f' && ch <= 'l')) return false;
      if (p.identifier.endsWith('-m-r') && !(ch >= 'm' && ch <= 'r')) return false;
      if (p.identifier.endsWith('-s-z') && !(ch >= 's' && ch <= 'z')) return false;
    }
    return true;
  });

  // If no query yet and platform='all', only fetch Russian packs first for fast initial screen
  const packsToFetch =
    !qLower && plat === 'all'
      ? targetPacks.filter((p) => p.isRussian).slice(0, 3)
      : targetPacks.slice(0, 6);

  const lists = await Promise.allSettled(packsToFetch.map((p) => getIndexedPackEntries(p)));
  const allItems: InternetGameEntry[] = [];
  for (const res of lists) {
    if (res.status === 'fulfilled') {
      allItems.push(...res.value);
    }
  }

  const scored: Array<{ entry: InternetGameEntry; score: number }> = [];
  for (const item of allItems) {
    if (params.rusOnly && !/\[T[\+\-]Rus|\(Rus\)|Русский перевод/i.test(`${item.title} ${item.genre}`)) {
      continue;
    }
    const s = scoreRomMatch(item, qLower);
    if (s >= 0) scored.push({ entry: item, score: s });
  }

  scored.sort((a, b) => b.score - a.score || a.entry.title.length - b.entry.title.length);
  return scored.slice(0, 48).map((s) => s.entry);
}

export async function resolveArchiveRomFile(identifier: string): Promise<{
  romUrl: string;
  fileName: string;
  sizeLabel: string;
  coverUrl: string;
}> {
  const cleanId = identifier.replace(/[^a-zA-Z0-9._-]/g, '');
  const res = await fetch(`https://archive.org/metadata/${encodeURIComponent(cleanId)}`, {
    signal: AbortSignal.timeout(10000),
    headers: { 'User-Agent': 'RetroBox8Bit-CatalogParser/2.0' },
  });
  if (!res.ok) {
    throw new Error(`Не удалось получить файлы элемента ${cleanId} (HTTP ${res.status})`);
  }
  const meta = (await res.json()) as {
    files?: Array<{ name: string; size?: string | number; format?: string }>;
  };

  const files = (meta.files || []).filter((f) => {
    const base = f.name.split('/').pop() || '';
    return Boolean(base) && !f.name.includes('__MACOSX/') && !base.startsWith('._');
  });
  const romFile =
    files.find((f) => /\.(nes|unf|md|bin|gen|smd|sfc|smc|gb|gbc|gba|sms|gg|fds)$/i.test(f.name)) ||
    files.find((f) => /\.(zip|7z)$/i.test(f.name) && !f.name.endsWith('_archive.torrent'));

  if (!romFile) {
    throw new Error(
      `В элементе Archive.org «${cleanId}» не найдено файлов ROM, .zip или .7z.`
    );
  }

  const sizeBytes = Number(romFile.size || 0);
  const sizeLabel = sizeBytes > 0 ? `${Math.max(1, Math.round(sizeBytes / 1024))} КБ` : 'ROM';
  const encodedPath = romFile.name
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');

  return {
    romUrl: `https://archive.org/download/${encodeURIComponent(cleanId)}/${encodedPath}`,
    fileName: romFile.name.split('/').pop() || `${cleanId}.nes`,
    sizeLabel,
    coverUrl: `https://archive.org/services/img/${encodeURIComponent(cleanId)}`,
  };
}

