import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import {installSafeWakeLockShim} from './emulator/retroArchEngine.ts';
import {APP_BASE} from './emulator/appBase.ts';
import App from './App.tsx';
import './index.css';

installSafeWakeLockShim();

const RETROARCH_CORE_LIST = [
  'fceumm',
  'genesis_plus_gx',
  'snes9x',
  'gambatte',
  'mgba',
];

async function warmOfflineAssets(): Promise<void> {
  if (!navigator.onLine || !navigator.serviceWorker.controller) {
    return;
  }
  const origin = window.location.origin;
  const base = APP_BASE;

  // 1. Always verify root document & 7zz.wasm are cached for offline launch
  if (typeof caches !== 'undefined') {
    try {
      const docCache = await caches.open('retrobox-document-v1');
      if (!(await docCache.match(`${origin}${base}`))) {
        await fetch(`${origin}${base}`, { credentials: 'same-origin' }).catch(() => {});
      }
      const shellCache = await caches.open('retrobox-app-shell-v1');
      const sevenZipUrl = `${origin}${base}wasm/7zz.wasm`;
      if (!(await shellCache.match(sevenZipUrl))) {
        await fetch(sevenZipUrl, { credentials: 'same-origin' }).catch(() => {});
      }
    } catch {
      // Ignore document warm-up errors
    }
  }

  // 2. In dev mode, warm Vite ES modules & assets so standalone offline launch works
  if (import.meta.env.DEV && sessionStorage.getItem('retrobox_dev_sw_warmed') !== '1') {
    sessionStorage.setItem('retrobox_dev_sw_warmed', '1');
    try {
      const urls = new Set<string>([
        `${origin}${base}`,
        `${origin}${base}manifest.webmanifest`,
        `${origin}${base}@vite/client`,
        `${origin}${base}src/main.tsx`,
        `${origin}${base}wasm/7zz.wasm`,
      ]);

      for (const entry of performance.getEntriesByType('resource')) {
        const name = entry.name;
        if (!name.startsWith(origin)) continue;
        const u = new URL(name);
        if (
          u.pathname.startsWith('/api/') ||
          /^\/(sw\.js|dev-sw\.js|workbox-|registerSW\.js)/i.test(u.pathname)
        ) {
          continue;
        }
        urls.add(u.href);
      }

      const cache = typeof caches !== 'undefined' ? await caches.open('retrobox-app-shell-v1') : null;
      const missing: string[] = [];
      for (const u of urls) {
        if (cache) {
          const hit = await cache.match(u);
          if (hit) continue;
        }
        missing.push(u);
      }

      const BATCH = 6;
      for (let i = 0; i < missing.length; i += BATCH) {
        if (!navigator.onLine) break;
        await Promise.allSettled(
          missing.slice(i, i + BATCH).map((u) => fetch(u, { credentials: 'same-origin' }))
        );
      }
      window.dispatchEvent(new Event('retrobox:sw-warmed'));
    } catch {
      // Ignore dev warm-up errors
    }
  }

  // 3. Verify & pre-warm all 5 RetroArch cores in CacheStorage (self-heals if browser evicted cache)
  if (typeof caches !== 'undefined') {
    try {
      const coreCache = await caches.open('retrobox-wasm-cores-v1');
      for (const core of RETROARCH_CORE_LIST) {
        for (const kind of ['js', 'wasm'] as const) {
          if (!navigator.onLine) break;
          const canonicalUrl = `${origin}/api/cores/${core}/${core}_libretro.${kind}`;
          if (await coreCache.match(canonicalUrl)) continue;

          const mime = kind === 'js' ? 'application/javascript; charset=utf-8' : 'application/wasm';
          let res = await fetch(canonicalUrl, { credentials: 'same-origin' }).catch(() => null);
          let ct = (res?.headers.get('content-type') || '').toLowerCase();
          if (!res || !res.ok || ct.includes('text/html')) {
            // Static hosting (Keenetic router / website): bundled cores live under <base>cores/
            const staticUrl = `${origin}${base}cores/${core}/${core}_libretro.${kind}`;
            res = await fetch(staticUrl, { credentials: 'same-origin' }).catch(() => null);
            ct = (res?.headers.get('content-type') || '').toLowerCase();
            if (res && res.ok && !ct.includes('text/html')) {
              try {
                const bytes = new Uint8Array(await res.arrayBuffer());
                await coreCache.put(
                  canonicalUrl,
                  new Response(bytes.slice(), { status: 200, headers: { 'Content-Type': mime } })
                );
              } catch {
                // Ignore cache write errors if quota is tight
              }
            }
          }
        }
      }
      if (navigator.onLine) {
        localStorage.setItem('retrobox_cores_warmed_v1', '1');
      }
      window.dispatchEvent(new Event('retrobox:sw-warmed'));
    } catch {
      // Ignore core warm-up errors
    }
  }
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    // Reload once automatically only if an older controller was already active
    if (sessionStorage.getItem('retrobox_sw_had_ctrl') === '1') {
      refreshing = true;
      window.location.reload();
    } else {
      sessionStorage.setItem('retrobox_sw_had_ctrl', '1');
    }
  });
  if (navigator.serviceWorker.controller) {
    sessionStorage.setItem('retrobox_sw_had_ctrl', '1');
  }

  registerSW({
    immediate: true,
    onNeedReload() {
      // Handled safely by controllerchange guard above
    },
    onNeedRefresh() {
      // Auto-update mode activates the new SW immediately
    },
    onRegisteredSW(_swUrl, registration) {
      if (registration) {
        void registration.update().catch(() => {});
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible' && navigator.onLine) {
            void registration.update().catch(() => {});
          }
        });
      }
      void navigator.serviceWorker.ready.then(() => {
        if (navigator.serviceWorker.controller) {
          window.setTimeout(() => void warmOfflineAssets(), 800);
        } else {
          navigator.serviceWorker.addEventListener(
            'controllerchange',
            () => {
              window.setTimeout(() => void warmOfflineAssets(), 800);
            },
            { once: true }
          );
        }
      });
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
