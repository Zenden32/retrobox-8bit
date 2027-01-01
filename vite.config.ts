import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const pkgVersion = JSON.parse(
  fs.readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf8')
).version as string;
const buildStamp = new Date().toISOString();
const base = (process.env.VITE_BASE || '/').replace(/\/?$/, '/');
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export default defineConfig(() => {
  return {
    base,
    define: {
      __APP_VERSION__: JSON.stringify(pkgVersion),
      __BUILD_STAMP__: JSON.stringify(buildStamp),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: null,
        useCredentials: true,
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png'],
        manifest: {
          id: base,
          name: 'РетроБокс 8-Бит',
          short_name: 'РетроБокс',
          description: 'Мультиплатформенный ретро-эмулятор Денди, Сега, SNES и Game Boy с сохранениями, перемоткой и офлайн-режимом.',
          theme_color: '#06080F',
          background_color: '#06080F',
          display: 'standalone',
          orientation: 'any',
          prefer_related_applications: false,
          start_url: base,
          scope: base,
          lang: 'ru',
          icons: [
            {
              src: `${base}pwa-192x192.png`,
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${base}pwa-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${base}pwa-maskable-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,wasm}', 'help/*.jpg'],
          globIgnores: ['cores/**'],
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          navigateFallback: `${base}index.html`,
          navigateFallbackDenylist: [new RegExp(`^${escapeRegExp(base)}api/`)],
          navigateFallbackAllowlist: [new RegExp(`^(?!${escapeRegExp(base)}api/).*$`)],
          runtimeCaching: [
            {
              urlPattern: /\/cores\/[^/]+\/[^/]+_libretro\.(?:js|wasm)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'retrobox-wasm-cores-v1',
                expiration: {
                  maxEntries: 16,
                  maxAgeSeconds: 60 * 60 * 24 * 180,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /\/api\/(local-folders\/thumbs|network-shares\/image|proxy\/image).*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'retrobox-covers-v1',
                expiration: {
                  maxEntries: 350,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: ({ url, sameOrigin, request }) =>
                sameOrigin &&
                request.method === 'GET' &&
                (request.mode === 'navigate' || url.pathname === base || url.pathname === `${base}index.html`),
              handler: 'NetworkFirst',
              options: {
                cacheName: 'retrobox-document-v1',
                networkTimeoutSeconds: 2,
                expiration: {
                  maxEntries: 12,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: ({ url, sameOrigin, request }) =>
                sameOrigin &&
                request.method === 'GET' &&
                !url.pathname.startsWith('/api/') &&
                !url.pathname.startsWith(`${base}api/`) &&
                !url.pathname.startsWith(`${base}node_modules/`) &&
                !url.pathname.startsWith(`${base}@`) &&
                !url.pathname.startsWith(`${base}roms/images/`) &&
                !url.pathname.startsWith(`${base}roms/roms/`) &&
                url.pathname !== base &&
                url.pathname !== `${base}index.html` &&
                !new RegExp(`^${escapeRegExp(base)}(sw\\.js|dev-sw\\.js|workbox-.*|registerSW\\.js)$`, 'i').test(url.pathname),
              handler: 'NetworkFirst',
              options: {
                cacheName: 'retrobox-app-shell-v1',
                networkTimeoutSeconds: 2,
                expiration: {
                  maxEntries: 400,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      // Records the build stamp and the hashed entry bundle names so the app and
      // the deploy scripts can tell exactly which build a device is serving.
      {
        name: 'write-build-version',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const indexFile = path.join(distDir, 'index.html');
          if (!fs.existsSync(indexFile)) {
            return;
          }
          const html = fs.readFileSync(indexFile, 'utf8');
          const bundle = (html.match(/assets\/index-[A-Za-z0-9_-]+\.js/) || [])[0] || '';
          const style = (html.match(/assets\/index-[A-Za-z0-9_-]+\.css/) || [])[0] || '';
          fs.writeFileSync(
            path.join(distDir, 'version.json'),
            JSON.stringify({ version: pkgVersion, stamp: buildStamp, bundle, style }, null, 2)
          );
        },
      },
      // Bundles the RetroArch WASM cores into dist/cores/<core>/ so static hosts
      // (Keenetic router nginx, GitHub Pages, Netlify, any website) can serve them
      // same-origin without a Node.js backend or internet access.
      {
        name: 'copy-wasm-cores',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const coresSrcDir = path.resolve(import.meta.dirname, 'data/cores');
          if (!fs.existsSync(distDir) || !fs.existsSync(coresSrcDir)) {
            return;
          }
          const cores = ['fceumm', 'genesis_plus_gx', 'snes9x', 'gambatte', 'mgba'];
          for (const core of cores) {
            const coreOutDir = path.join(distDir, 'cores', core);
            fs.mkdirSync(coreOutDir, {recursive: true});
            for (const kind of ['js', 'wasm']) {
              const fileName = `${core}_libretro.${kind}`;
              const src = path.join(coresSrcDir, fileName);
              if (fs.existsSync(src)) {
                fs.copyFileSync(src, path.join(coreOutDir, fileName));
              }
            }
          }
        },
      },
    ],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    optimizeDeps: {
      include: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
    },
    server: {
      // HMR can be disabled via DISABLE_HMR env var.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU.
      watch:
        process.env.DISABLE_HMR === 'true'
          ? null
          : {
              ignored: ['**/data/**', '**/dist/**', '**/public/assets/**', '**/.git/**'],
            },
    },
  };
});
