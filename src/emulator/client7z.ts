import SevenZip from '7z-wasm';
import { ALL_SUPPORTED_ROM_EXTENSIONS } from './platforms';
import { appUrl } from './appBase';

export interface ClientUnpacked7zResult {
  fileName: string;
  romBytes: Uint8Array;
  embeddedDescription?: string;
  embeddedCoverDataUrl?: string;
}

function scoreRomCandidate(name: string): number {
  const base = (name.split('/').pop() || name).toLowerCase();
  let score = 0;
  if (/\[t[\+\-]rus|\(rus\)|\brus\b/i.test(base)) score += 120;
  if (/\[!\]/.test(base)) score += 80;
  if (/\((world|w|usa, europe|ue|usa|u|europe|e|en)\)/i.test(base)) score += 60;
  if (/\[b\d*\]/.test(base)) score -= 200;
  if (/\[o\d*\]/.test(base)) score -= 120;
  if (/\[h\d*[a-z]?\]|hack/i.test(base)) score -= 90;
  if (/\((beta|proto|sample|demo|unl)\)/i.test(base)) score -= 50;
  return score;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  const step = 0x2000;
  for (let i = 0; i < bytes.length; i += step) {
    const sub = bytes.subarray(i, i + step);
    chunks.push(String.fromCharCode(...sub));
  }
  return btoa(chunks.join(''));
}

export async function extractRomFrom7zClient(
  archiveBytes: Uint8Array,
  originalName: string
): Promise<ClientUnpacked7zResult> {
  const sz = await SevenZip({
    locateFile: (fileName: string) => {
      if (fileName.endsWith('.wasm')) return appUrl('wasm/7zz.wasm');
      return fileName;
    },
    print: () => {},
    printErr: () => {},
  });

  const jobId = `rb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const archivePath = `/${jobId}.7z`;
  const outDir = `/${jobId}_out`;

  const collectFiles = (dir: string): Array<{ fullPath: string; relName: string }> => {
    const out: Array<{ fullPath: string; relName: string }> = [];
    let entries: string[] = [];
    try {
      entries = sz.FS.readdir(dir);
    } catch {
      return out;
    }
    for (const entry of entries) {
      if (entry === '.' || entry === '..') continue;
      const fullPath = `${dir}/${entry}`;
      try {
        const st = sz.FS.stat(fullPath);
        if (sz.FS.isDir(st.mode)) {
          out.push(...collectFiles(fullPath));
        } else if (sz.FS.isFile(st.mode)) {
          out.push({
            fullPath,
            relName: fullPath.slice(outDir.length + 1),
          });
        }
      } catch {
        // Ignore broken entry
      }
    }
    return out;
  };

  try {
    try {
      sz.FS.mkdir(outDir);
    } catch {
      // Directory already exists
    }
    sz.FS.writeFile(archivePath, archiveBytes);
    sz.callMain(['x', '-y', `-o${outDir}`, archivePath]);

    const files = collectFiles(outDir).filter((f) => {
      const base = f.relName.split('/').pop() || '';
      return Boolean(base) && !f.relName.includes('__MACOSX/') && !base.startsWith('._');
    });

    const romCandidates = files.filter((f) =>
      ALL_SUPPORTED_ROM_EXTENSIONS.some((ext) => f.relName.toLowerCase().endsWith(ext))
    );

    if (romCandidates.length === 0) {
      throw new Error(
        `Внутри .7z архива «${originalName}» не найден поддерживаемый ROM-файл.`
      );
    }

    romCandidates.sort((a, b) => scoreRomCandidate(b.relName) - scoreRomCandidate(a.relName));
    const best = romCandidates[0];
    const romBytes = new Uint8Array(sz.FS.readFile(best.fullPath, { encoding: 'binary' }));

    let embeddedDescription: string | undefined;
    const txtEntry = files.find(
      (f) => f.fullPath !== best.fullPath && (/\.(txt|nfo)$/i.test(f.relName) || /readme\.md$/i.test(f.relName))
    );
    if (txtEntry) {
      try {
        const rawTxt = sz.FS.readFile(txtEntry.fullPath, { encoding: 'binary' });
        const decoded = new TextDecoder('utf-8').decode(rawTxt).trim();
        if (decoded) embeddedDescription = decoded.slice(0, 800);
      } catch {
        // Ignore decode issues
      }
    }

    let embeddedCoverDataUrl: string | undefined;
    const imgEntry = files.find((f) => /\.(png|jpe?g|webp)$/i.test(f.relName));
    if (imgEntry) {
      try {
        const imgBytes = sz.FS.readFile(imgEntry.fullPath, { encoding: 'binary' });
        if (imgBytes.length > 0 && imgBytes.length <= 2 * 1024 * 1024) {
          const ext = imgEntry.relName.split('.').pop()?.toLowerCase() || 'png';
          const mime =
            ext === 'jpg' || ext === 'jpeg'
              ? 'image/jpeg'
              : ext === 'webp'
                ? 'image/webp'
                : 'image/png';
          embeddedCoverDataUrl = `data:${mime};base64,${bytesToBase64(imgBytes)}`;
        }
      } catch {
        // Ignore image error
      }
    }

    const baseName = best.relName.split('/').pop() || best.relName;
    return {
      fileName: baseName,
      romBytes,
      embeddedDescription,
      embeddedCoverDataUrl,
    };
  } finally {
    try {
      sz.FS.unlink(archivePath);
    } catch {
      // Ignore cleanup error
    }
  }
}
