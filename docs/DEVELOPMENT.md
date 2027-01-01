# Разработка и архитектура РетроБокс 8-Бит

Руководство для разработчика: стек, структура, запуск, тесты, сборка, расширение.

---

## 1. Стек

| Слой | Технологии |
|---|---|
| Фронтенд | React 19, TypeScript 7 (`strict: true`), Vite 8, Tailwind CSS 4 (`@tailwindcss/vite`), lucide-react |
| PWA | `vite-plugin-pwa` (Workbox, autoUpdate, precache + runtime caching) |
| Эмуляция | `jsnes` (NES/Денди, WebGL2-постобработка VectorEdge 4×), WASM-ядра RetroArch через `nostalgist` (`fceumm`, `genesis_plus_gx`, `snes9x`, `gambatte`, `mgba`) |
| Сервер | Node.js + Express 4 (`server.ts` + `server/`), `tsx` для запуска TypeScript |
| Архивы | `fflate` (zip), `7z-wasm` + `public/wasm/7zz.wasm` (7z) |
| Тесты | `node:test` через `tsx`, e2e — `puppeteer-core` (Chrome/Edge/Yandex) |

---

## 2. Структура проекта

```text
index.html                 Точка входа Vite (метатеги, шрифты, #root)
RetroBox-*.bat             Батники Windows 11: меню, запуск (ПК/LAN), онлайн, проверка, роутер, ROM/пак
win11-launch.ps1           Лончер Windows 11: Node.js через winget, npm install, сборка, сервер, ярлык
server.ts                  Express-сервер: /api/*, раздача dist/, локальный офлайн-пак /roms, Vite middleware в dev
server/                    Серверная логика
  localLibrary.ts          Локальные папки на ПК: скан, индексация, чтение ROM/обложек, кэш
  networkShare.ts          Сетевые диски (WebDAV/HTTP): подключение, скан, прокси изображений/ROM
  emuLand.ts               Клиент Emu-Land.net (поиск, каталог, детали, ссылки на скачивание)
  emuLandParser.ts         Парсинг HTML Emu-Land
  emuLandIndex.ts          Индекс каталога Emu-Land по платформам
  parsers.ts               Общие парсеры: CRC32, gamelist.xml, DAT, platform detection, безопасные URL
  packExporter.ts          Экспорт офлайн-пака (ROM + обложки + retrobox-catalog.json)
  archive7z.ts             Распаковка 7z на сервере
  imageDedupe.ts           Дедупликация URL изображений
  ttlCache.ts              TTL-кэш
src/
  main.tsx                 Точка входа React, регистрация SW, прогрев офлайн-ассетов
  App.tsx                  Оркестратор состояния: вкладки, запуск игр, сохранения, настройки, сеть
  index.css                Дизайн-токены, PS5-компоненты, hover/focus-правила, адаптив
  buildInfo.ts             Версия и штамп сборки (инжектятся Vite define)
  components/              UI-компоненты (см. ниже)
    library/               LibraryPanel: libraryTypes.ts, libraryModel.ts (чистые функции), LibraryHeader.tsx
    database/              DatabasePanel: databaseTypes.ts, databaseModel.ts (чистые функции), DatabaseGameCard.tsx
  emulator/                Клиентская логика эмуляции и данных (см. ниже)
  assets/images/           Только реально используемые картинки (hero-фон)
public/                    Статические файлы: PWA-иконки, help.html + help/*.jpg, wasm/7zz.wasm
data/cores/                WASM-ядра RetroArch (копируются в dist/cores/ при сборке)
scripts/                   CLI-скрипты: деплой/бэкап/проверка роутера, e2e, экспорт пака, LAN-запуск, очистка, build-pages
.github/workflows/         ci.yml (проверки), pages.yml (деплой на GitHub Pages)
deploy/                    PowerShell- и .cmd-скрипты для Keenetic (keenetic-deploy, prepare-roms, export-full-pack), пример nginx
tests/                     Юнит-тесты (node:test через tsx): core.test.ts, library.test.ts, database.test.ts
docs/                      Документация (этот файл и др.)
retrobox-pack/             Локальный офлайн-пак (в git не входит)
backups/                   Бэкапы сайта роутера (в git не входит)
.githooks/pre-commit       Локальный хук: typecheck + тесты перед коммитом
.githooks/pre-push         Запрет force-push и удаления main/master
.github/                   CI-workflow и Dependabot
```

### Ключевые компоненты `src/components/`

- `PS5HomeScreen.tsx` — главная (недавние, избранное, популярные, разделы).
- `PS5TopBar.tsx` — верхняя навигация и иконки.
- `LibraryPanel.tsx` — «Мои игры»: кэш, папки ПК, сетевые диски, офлайн-пак, фильтры, обогащение метаданных. Типы, чистые функции каталога (`libraryModel.ts`: `buildSavedCatalogResult`, `buildBrowserCatalogResult`, `buildClientUnifiedPool`, `buildRecentSavedRoms`, `buildSavedGenreList`, `normalizeServerUnifiedItem`, `toRomVariantOption`) и шапка с фильтром (`LibraryHeader.tsx`) вынесены в `components/library/`.
- `DatabasePanel.tsx` — «Интернет-каталог» (Emu-Land/EmuRussia/archive.org) + поиск. Типы (`databaseTypes.ts`), чистые функции (`databaseModel.ts`: поиск Archive.org, статический каталог, сопоставление с USB/кэшем, финализация, импорт DAT/JSON, `enrichParsedEntry`) и карточка (`DatabaseGameCard.tsx`) вынесены в `components/database/`.
- `UnifiedGameCard.tsx`, `UnifiedCoverArt.tsx` — карточка игры и обложка с fallback-цепочкой и повторами загрузки.
- `GameDetailModal.tsx` — окно игры: описание, скриншоты, варианты ROM.
- `ConsoleViewport.tsx` — игровой экран, WebGL2-конвейер, встраивание canvas.
- `PS5ControlCenter.tsx` — центр паузы (сохранения, качество, читы, скриншоты, геймпады).
- `GamepadPanel.tsx` — назначение геймпадов, профили, ремап клавиатуры/кнопок.
- `SettingsPanel.tsx` — настройки (качество, экран, звук, кнопки, офлайн, данные, расширенные, о приложении).
- `NetworkSharePanel.tsx` — управление сетевыми дисками и источниками.
- `VirtualController.tsx` — экранные кнопки для телефона.
- `SaveAndCheatsPanel.tsx`, `LaunchProgressBar.tsx`, `PaginationBar.tsx`, `CatalogToolbar.tsx`, `PWAControls.tsx`, `ErrorBoundary.tsx` и др.

### Ключевые модули `src/emulator/`

- `emulatorEngine.ts` — встроенный NES-движок на jsnes: кадровый цикл, регионы (Денди 50 Гц / NTSC / PAL), звук, save states, SRAM, скриншоты, WebGL-фильтры.
- `retroArchEngine.ts` — запуск WASM-ядер через nostalgist, ввод P1/P2, сохранения, аудио, wake lock.
- `graphicsCore.ts`, `graphicsModel.ts` — WebGL2-постобработка и пресеты (включая VectorEdge 4×).
- `gamepadEngine.ts` — клавиатура, Gamepad API, профили, виртуальные кнопки, турбо.
- `gamepadUiNavigator.ts` — навигация по интерфейсу геймпадом/клавиатурой.
- `romParser.ts` — определение платформы по расширению и магическим байтам, разбор iNES/SNES/GB/GBA.
- `storage.ts` — IndexedDB (`retrobox_nes_db`): ROM, сейвы, SRAM, читы, скриншоты, избранное, коллекции, шары.
- `networkShareClient.ts` — клиентская индексация офлайн-пака (`retrobox-catalog.json` / `gamelist.xml`) и сетевых шар.
- `catalogIdentity.ts` — нормализация названий, дедупликация, теги переводов/хаков, сортировки.
- `retroCatalogDb.ts`, `clientMetaEnricher.ts` — встроенная база описаний/жанров и обогащение метаданных.
- `runtimeMode.ts` — определение режима (ПК-сервер / статика), fallback-цепочки обложек.
- `preferences.ts` — типы и пресеты настроек (вынесены из `SettingsPanel`).
- `rewindBuffer.ts`, `audioEngine.ts`, `client7z.ts`, `gamelistExporter.ts`, `routerLibraryStore.ts`, `emuLandCatalog.ts`, `emuLandIndex.ts`, `customMappers.ts`, `platforms.ts`.

---

## 3. Запуск и скрипты

```bash
npm install
npm run dev          # dev-режим (Express + Vite middleware), http://localhost:3000
npm run dev:lan      # то же с HOST=0.0.0.0 (доступ из локальной сети)
npm run build        # production-сборка в dist/ (PWA, SW, WASM-ядра в dist/cores)
npm run build:pages  # сборка для GitHub Pages с базовым путём /retrobox-8bit/
npm start            # production-сервер (dist/), по умолчанию HOST=127.0.0.1
npm run start:lan    # production-сервер с HOST=0.0.0.0
npm run preview      # vite preview
npm run clean        # удалить dist/, dev-dist/, coverage/, server.js
```

### Проверки

```bash
npm run typecheck    # tsc --noEmit (strict)
npm run lint         # то же, что typecheck
npm test             # юнит-тесты: core.test.ts, library.test.ts, database.test.ts (node:test через tsx)
npm run verify       # typecheck + тесты + сборка (то же, что npm run check)
npm run e2e          # e2e-smoke по запущенному серверу (нужен Chrome/Edge/Yandex)
```

E2E: сначала поднимите сервер (`npm start` или `npm run dev`), затем в другом терминале:

```bash
npm run e2e          # по умолчанию http://127.0.0.1:3000/
npm run e2e -- http://192.168.1.1:8089/
```

Переменные для e2e: `CHROME_PATH` — путь к браузеру, `E2E_URL` — адрес.

### Хуки и CI

- `npm run hooks:install` — включает локальные хуки (`.githooks/pre-commit`: typecheck + тесты; `.githooks/pre-push`: запрет force-push и удаления `main`). Пропустить разово: `SKIP_HOOKS=1 git commit ...` / `SKIP_HOOKS=1 git push --force-with-lease`.
- GitHub Actions (`.github/workflows/ci.yml`): на push/PR и вручную (`workflow_dispatch`) — `npm ci`, `typecheck`, `test`, `build` на Node 24.
- GitHub Pages (`.github/workflows/pages.yml`): на push в `main` — те же проверки, `npm run build:pages` и публикация `dist/` на https://zenden32.github.io/retrobox-8bit/.
- Ветка `main` защищена: запрет force-push и удаления, обязательный CI перед merge.
- Dependabot (`.github/dependabot.yml`): еженедельные обновления npm-зависимостей и ежемесячные — GitHub Actions.
- Пути в клиенте: для подпапки (GitHub Pages `/retrobox-8bit/`) используйте `appUrl()` / `APP_BASE` из `src/emulator/appBase.ts` (база берётся из `VITE_BASE`); не хардкодьте `/cores/...`, `/wasm/...`, `/help.html` от корня.

---

## 4. Переменные окружения сервера

Читаются из `.env` (см. `.env.example`):

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `PORT` | `3000` | Порт HTTP-сервера. |
| `HOST` | `127.0.0.1` | Адрес прослушивания. `0.0.0.0` — доступ из локальной сети. |
| `NODE_ENV` | авто | `production` — раздавать `dist/`; `development` — Vite dev. Без значения — по наличию `dist/index.html`. |
| `ENABLE_HMR` | выкл. | `true` — включить HMR Vite в dev-режиме. |
| `ROM_DIR` | `/roms` | Папка с ROM, автоматически подключаемая при старте (если существует). |
| `VITE_BASE` | `/` | Базовый путь сборки: `/retrobox-8bit/` для GitHub Pages (`npm run build:pages`), `/` для роутера и корня домена. |
| `ROUTER_HOST` | `192.168.1.1` | IP роутера для скриптов деплоя/бэкапа/проверки. |
| `ROUTER_PORT` | `222` | SSH-порт роутера. |
| `ROUTER_USER` | `root` | SSH-пользователь роутера. |
| `ROUTER_LOCAL_URL` | `http://192.168.1.1:8089/` | Локальный адрес сайта на роутере. |
| `ROUTER_PUBLIC_URL` | (пусто) | Публичный HTTPS-адрес (например, KeenDNS); если задан — деплой и проверка проверяют и его. |

---

## 5. Как устроен запуск игры

1. ROM берётся из источника: кэш браузера, папка на ПК (через сервер), сетевой диск, офлайн-пак (`/roms/...`) или интернет-каталог (через `/api/proxy/rom`).
2. ROM определяется по магическим байтам/расширению (`romParser.ts`): платформа, маппер, размер, наличие батарейки, предпочтительное ядро.
3. Для NES без проблемных мапперов запускается `EmulatorEngine` (jsnes): кадровый цикл с аккумулятором времени, `nes.frame()`, WebGL2-рендер (`GraphicsEnhancementCore`), WebAudio.
4. Для остальных платформ и сложных мапперов — `RetroArchEngine` (nostalgist): ядро из `/api/cores/...` (ПК) или `/cores/...` (статика), canvas 2D/WebGL, ввод P1/P2.
5. Сохранения: `putSaveState`/`getSaveStatesForRom` в IndexedDB; SRAM (`saveBatterySram`) для игр с батарейкой; читы — `saveCheatsForRom`.
6. Скриншоты: `engine.captureScreenshot()` → `saveCapturedScreenshot`.

---

## 6. Как расширять

### Добавить платформу / ядро RetroArch

1. Добавьте ядро в `data/cores/` (`<core>_libretro.js` + `.wasm`), имя — в `RETROARCH_CORE_LIST` в `src/main.tsx` и `ALLOWED_CORES` в `server.ts`.
2. Платформу и расширения — в `src/emulator/platforms.ts` (`PLATFORMS`, `ALL_SUPPORTED_ROM_EXTENSIONS`).
3. Магические байты/детект — в `src/emulator/romParser.ts` (`detectPlatformFromMagicBytes`), серверный детект — в `server/parsers.ts` (`detectServerPlatform`).
4. Маппинг ядра — в `src/emulator/retroArchEngine.ts` и `src/emulator/platforms.ts`; при необходимости — настройки ввода в `retroArchEngine.ts`.
5. Обложки/жанры — при необходимости дополните `src/emulator/retroCatalogDb.ts`.
6. Добавьте юнит-тест в подходящий файл `tests/*.test.ts` (новый файл также добавьте в скрипт `test` в `package.json`) и проверьте `npm run verify`.

### Добавить пункт настроек или настройку

- Тип настройки, значения по умолчанию, загрузка/сохранение и пресеты — `src/emulator/preferences.ts` (`EmulatorPreferences`, `DEFAULT_PREFS`, `loadSavedPrefs`, `savePrefs`).
- UI — `src/components/SettingsPanel.tsx` (вкладки описаны в `SETTINGS_NAV`).
- Применение — `src/App.tsx` (эффекты синхронизируют настройки с движками) и/или `ConsoleViewport.tsx`.

### Добавить экран/панель

- Компонент в `src/components/`, при тяжёлом импорте — через `React.lazy` + `<Suspense>` в `App.tsx`.
- Вкладка в `src/components/AppHeader.tsx` (`MainTab`) и рендер в `App.tsx`.

---

## 7. Соглашения по коду

- TypeScript strict; без `any`, где можно обойтись типами (исключения — обёртки над внутренностями jsnes).
- Импорты с расширением `.ts`/`.tsx` там, где файл запускается напрямую через `tsx`/Node (`server.ts`, `server/`, `tests/`).
- Стили — Tailwind-классы + утилиты из `src/index.css` (`ps5-*`, `gb-*`). Не добавляйте разрозненные transition-правила — используйте общий «часовой механизм» из `index.css`.
- Карточки каталога (`article[data-gp-card]`) — единая hover/focus-цель: внутренние кнопки не масштабируются отдельно.
- Комментарии — только по делу (почему, а не что).
- Не коммитьте `.env`, `backups/`, `dist/`, `retrobox-pack/`, `.retrobox-cache/`, `node_modules/`.

---

## 8. Отладка

- **Консоль браузера** — ошибки страницы и сети; `npm run e2e` проверяет базовый сценарий и падает при ошибках в консоли.
- **Сервер** — логи в терминале, где запущен `npm start`/`npm run dev`.
- **Режим ПК/статики** — определяется запросом `/api/cache/stats` (см. `src/emulator/runtimeMode.ts`).
- **Service Worker** — в DevTools → Application → Service Workers; очистка кэшей — Настройки → Данные.
- **Роутер** — `npm run verify:router` (проверка HTTP-доступности сайта и пака), `npm run backup:router` (бэкап), `npm run deploy:router` (деплой с проверкой и откатом). Подробнее — [DEPLOY.md](DEPLOY.md).

---

## 9. Известные ограничения

- Нет сетевой игры (netplay) — каждое устройство запускает свою копию игры.
- Пользовательские данные (сохранения, избранное) хранятся в IndexedDB конкретного браузера и не синхронизируются между устройствами.
- Монолитные `LibraryPanel.tsx`, `DatabasePanel.tsx`, `App.tsx` — кандидаты на рефакторинг.
- Интернет-каталог в режиме статики зависит от прокси Emu-Land на роутере (первый запрос может занимать десятки секунд из-за PoW-проверки Emu-Land).
