# РетроБокс 8-Бит

Русскоязычный ретро-эмулятор в браузере: NES / Денди / Famicom, Sega Mega Drive / Genesis, Sega Master System / Game Gear, Super Nintendo (SNES), Game Boy, Game Boy Color и Game Boy Advance. Работает как веб-приложение, устанавливается как PWA и умеет запускаться офлайн.

## Возможности

- **Эмуляция**: WASM-ядра RetroArch (`fceumm`, `genesis_plus_gx`, `snes9x`, `gambatte`, `mgba`) через `nostalgist` + встроенный NES-движок на `jsnes` с WebGL-шейдерами (CRT, Dendy warm, DMG green и др.).
- **Каталог и библиотека**: поиск по онлайн-каталогам (Emu-Land, EmuRussia, archive.org), локальные папки с ROM на ПК, сетевые хранилища (WebDAV / HTTP-автоиндекс, автопоиск Keenetic), офлайн-пак `retrobox-pack/`.
- **Геймплей**: слоты сохранений и SRAM, перемотка назад (Rewind), чит-коды (Game Genie / Pro Action Replay), галерея скриншотов, избранное, пользовательские коллекции, история запусков, фильтр по жанрам.
- **Управление**: клавиатура, физические геймпады (профили Xbox / PlayStation / Nintendo / Sega / Денди), экранные контроллеры для телефона, навигация по интерфейсу геймпадом.
- **PWA и офлайн**: установка на главный экран, кэширование оболочки, WASM-ядер и обложек через Service Worker, индикатор автономного режима.
- **Регионы и видео**: профили Денди 50 Гц, NES NTSC 60 Гц, Famicom, NES PAL; фильтры и режимы масштабирования, включая собственный алгоритм **VectorEdge 4×** (структурно-тензорная реконструкция контуров с субпиксельным сглаживанием, см. [docs/vector-edge.md](docs/vector-edge.md)).

## Документация

| Документ | О чём |
|---|---|
| [docs/USER-GUIDE.md](docs/USER-GUIDE.md) | Руководство пользователя: установка, интерфейс, каталог, запуск игр, управление, сохранения, читы, настройки, PWA, частые проблемы. |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | Разработка: стек, структура, запуск, тесты/e2e, сборка, переменные окружения, как добавить платформу/ядро/настройку, соглашения, отладка. |
| [docs/DEPLOY.md](docs/DEPLOY.md) | Деплой: Keenetic (установка, обновление, бэкап, откат, очистка старых файлов, nginx, KeenDNS), ПК, Docker/VPS, статический хостинг, GitHub/CI. |
| [docs/SECURITY.md](docs/SECURITY.md) | Безопасность и приватность: что не коммитить, LAN-доступ, защита API, внешние запросы, чек-лист перед публикацией, действия при утечке. |
| [docs/how-it-works.md](docs/how-it-works.md) | Как всё устроено: три режима работы, где что хранится, как запускается игра, FAQ. |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Направления развития проекта. |
| [docs/vector-edge.md](docs/vector-edge.md) | Алгоритм апскейла VectorEdge 4×. |
| [docs/README.md](docs/README.md) | Оглавление документации. |

## Windows 11 без командной строки: батники и меню

Всё, что нужно, запускается двойным кликом по `.bat` в корне проекта — командная строка и знание npm не требуются. Node.js, зависимости и сборку первый батник установит и соберёт сам.

| Файл (двойной клик) | Что делает |
|---|---|
| **`RetroBox-Menu.bat`** | **Главное меню**: запуск на ПК и в локальной сети, онлайн-версия, справка, проверка проекта, бэкап/обновление/проверка роутера, установка на роутер, подготовка ROM и выгрузка офлайн-пака. Достаточно выбрать номер и нажать Enter. |
| `RetroBox-Win11.bat` | Запуск на этом ПК: сам поставит Node.js (через winget), выполнит `npm install`, соберёт проект, откроет окно приложения и создаст ярлык «RetroBox 8-Bit» на рабочем столе. |
| `RetroBox-Win11-LAN.bat` | То же, но с доступом с телефона/ТВ/другого ПК по локальной сети (`HOST=0.0.0.0`); в окне покажет адреса вида `http://192.168.x.x:3000/`. |
| `RetroBox-Online.bat` | Открыть онлайн-версию на GitHub Pages в браузере — без установки и без Node.js. |
| `RetroBox-Check.bat` | Проверка проекта перед изменениями: типы, тесты, сборка (`npm run verify`). |
| `RetroBox-Backup-Router.bat` | Сохранить резервную копию сайта и настроек роутера в `backups\router\`. |
| `RetroBox-Deploy-Router.bat` | Безопасное обновление сайта на роутере: бэкап → сборка → заливка → проверка. Останавливается при первой ошибке. |
| `RetroBox-Verify-Router.bat` | Проверить, что сайт на роутере отвечает и все файлы на месте. |
| `RetroBox-Prepare-ROMs.bat` | Мастер подготовки флешки: сортировка ROM по платформам, обложки, описания, `gamelist.xml` (обёртка над `deploy\prepare-roms.ps1`). |
| `RetroBox-Export-Pack.bat` | Мастер выгрузки офлайн-пака игр с интернет-каталога (обёртка над `deploy\export-full-pack.ps1`). |
| `deploy\keenetic-deploy.cmd` | Мастер первичной установки/аудита/удаления РетроБокс на роутере Keenetic (обёртка над `deploy\keenetic-deploy.ps1`). |
| `deploy\prepare-roms.cmd`, `deploy\export-full-pack.cmd` | То же, что батники выше, но напрямую из папки `deploy\`. |

- Батники с русскими сообщениями сами включают кодировку UTF-8 (`chcp 65001`), а PowerShell-скрипты запускаются с `-ExecutionPolicy Bypass` — политика запуска скриптов Windows не помешает.
- Если Node.js ещё не установлен, батники для роутера/проверки подскажут сначала запустить `RetroBox-Win11.bat` (он поставит Node.js и зависимости).
- Адрес и доступ к роутеру для батников берутся из `.env` (образец — `.env.example`, переменные `ROUTER_*`) или из окружения; публичный HTTPS-адрес для проверки — `ROUTER_PUBLIC_URL`.
- В конце каждого батника окно остаётся открытым (`pause`), чтобы можно было прочитать результат. При запуске из `RetroBox-Menu.bat` лишняя пауза не выводится.
- Те же действия доступны из терминала: `npm run verify`, `npm run backup:router`, `npm run deploy:router`, `npm run verify:router` и т.д.

## Три режима работы

Приложение одинаково работает в трёх сценариях. Режим определяется автоматически: если Node.js-бэкенд отвечает на `/api/cache/stats` — используется полный серверный режим, иначе включается клиентский (статический) режим.

| Режим | Что работает | Как запустить |
|---|---|---|
| **ПК (Windows)** | Всё: каталог Emu-Land/EmuRussia/archive.org, локальные папки, сетевые шары, кэш, экспорт пака, WASM-ядра | `RetroBox-Win11.bat` или `npm run dev` / `npm run build && npm start` |
| **Роутер Keenetic** | Статический сайт на nginx + USB-диск с ROM: автопоиск `/roms/`, обложки и описания из `gamelist.xml` / `retrobox-catalog.json`, локальные WASM-ядра, PWA | `npm run deploy:router` (см. [docs/DEPLOY.md](docs/DEPLOY.md) и `deploy/ROUTER-GUIDE.md`) |
| **Сайт** | Статический хостинг (GitHub Pages, nginx, Netlify, Cloudflare Pages) или Node.js на VPS/Docker | GitHub Pages: автодеплой при push в `main` → **https://zenden32.github.io/retrobox-8bit/**; вручную — загрузить `dist/` (+ при желании `retrobox-pack/` в `/roms/`); либо `docker compose up -d` / `npm start` за nginx |

### ПК (Windows 11)

Запустите `RetroBox-Win11.bat` (или `RetroBox-Menu.bat` → пункт 1) — скрипт `win11-launch.ps1` сам установит Node.js через winget (если его нет), выполнит `npm install`, соберёт проект, поднимет сервер на `http://localhost:3000` (порт можно задать переменной `PORT`), откроет его в отдельном окне Edge/Chrome (`--app`) и создаст ярлык на рабочем столе. Для доступа с телефона или ТВ по локальной сети — `RetroBox-Win11-LAN.bat` (пункт 2 меню). Без установки — `RetroBox-Online.bat` (онлайн-версия на GitHub Pages).

Вручную:

```bash
npm install
npm run dev        # dev-режим: Express + Vite middleware, http://localhost:3000
npm run build      # собирает dist/ (включая WASM-ядра в dist/cores/)
npm start          # раздаёт dist/ на http://localhost:3000 (если dist/ нет — поднимет dev-режим)
npm run start:lan  # то же, но доступно из локальной сети (HOST=0.0.0.0) — без авторизации, см. SECURITY.md
```

### Роутер Keenetic

На роутере работает только nginx (без Node.js), поэтому приложение собирается в статический сайт и кладётся на USB-диск/внутреннюю память роутера.

Быстрый путь (рекомендуется):

```bash
npm run backup:router   # резервная копия текущего сайта и nginx-конфига в backups/router/
npm run deploy:router   # сборка dist/ + синхронизация на роутер по SSH + проверка
npm run verify:router   # проверка, что сайт отвечает и все файлы на месте
```

Настройки подключения читаются из переменных окружения (см. `.env.example` и [docs/DEPLOY.md](docs/DEPLOY.md)): `ROUTER_HOST`, `ROUTER_PORT`, `ROUTER_USER`, `ROUTER_LOCAL_URL`, `ROUTER_PUBLIC_URL` (необязательно, для проверки по HTTPS-домену KeenDNS). Флаги `--no-build`, `--keep-old` — в `scripts/deploy-router.mjs`.

Первичная настройка роутера (Entware + nginx-vhost + монтирование USB) и альтернативный PowerShell-скрипт `deploy\keenetic-deploy.ps1` — в [docs/DEPLOY.md](docs/DEPLOY.md) и `deploy/ROUTER-GUIDE.md`.

1. Подключите USB-диск с играми (папка `roms/` с подпапками платформ, `gamelist.xml` и `images/`).
2. Примонтируйте USB-диск в `/roms/` (если на нём найден офлайн-пак — `retrobox-catalog.json` или `gamelist.xml`, например `roms/retrobox-pack/`, nginx направляют прямо на папку пака).
3. Откройте `http://<IP-роутера>:8089/` — приложение само найдёт `/roms/`, проиндексирует игры и подтянет обложки/описания.
4. WASM-ядра уже лежат в `dist/cores/` и раздаются роутером (`/cores/...`) — игры запускаются по локальной сети даже без интернета. Для PWA и офлайн-кэша откройте сайт по HTTPS (KeenDNS).

### Сайт

**GitHub Pages (онлайн-версия)**: **https://zenden32.github.io/retrobox-8bit/** — публичный статический сайт из публичного репозитория [Zenden32/retrobox-8bit](https://github.com/Zenden32/retrobox-8bit), собирается автоматически workflow `.github/workflows/pages.yml` при каждом push в `main` (типы → тесты → `npm run build:pages` → деплой). Сайт работает в статическом режиме: открывайте ROM с устройства или подключайте сетевые диски; WASM-ядра и оболочка кэшируются для офлайна. Интернет-каталог и офлайн-пак `/roms/` доступны только там, где есть Node-сервер (ПК/VPS) или сам пак на хостинге. Подробности и локальная проверка — в [docs/DEPLOY.md](docs/DEPLOY.md).

**Статический хостинг** (nginx, Netlify, Cloudflare Pages, S3 и т.п.):

1. Соберите `npm run build` и загрузите содержимое `dist/` в корень сайта.
2. Чтобы сразу получить каталог с играми, положите офлайн-пак в `/roms/` рядом с сайтом (достаточно `retrobox-catalog.json` или `gamelist.xml`, `roms/` и `images/`). Приложение найдёт его автоматически — даже если хостинг не отдаёт листинг каталогов.
3. WASM-ядра входят в `dist/cores/` — интернет для запуска игр не нужен. Без офлайн-пака можно открывать ROM с устройства (кнопка «Открыть ROM» / перетаскивание) или подключать сетевые диски.
4. Для PWA и офлайн-режима сайт должен открываться по HTTPS.

**Локальный офлайн-пак на ПК**: если в корне проекта есть папка `retrobox-pack/` (с `retrobox-catalog.json` или `gamelist.xml`), Node-сервер автоматически раздаёт её по адресу `/roms/`.

**Node.js на VPS / Docker** (полный серверный функционал):

```bash
docker compose up -d          # http://<сервер>:3000, ROM из ./roms монтируются в /roms
# или вручную
npm ci && npm run build && HOST=127.0.0.1 npm start
```

Пример конфигурации nginx для обоих вариантов — в `deploy/nginx-site.conf`. При старте сервер автоматически подключает папку из `ROM_DIR` (по умолчанию `/roms`, если она существует).

## Скрипты

| Команда | Что делает |
|---|---|
| `npm run dev` | Запуск сервера в dev-режиме (Vite middleware, HMR выключен). |
| `npm run dev:lan` | Dev-режим с доступом из локальной сети (`HOST=0.0.0.0`). |
| `npm run build` | Production-сборка в `dist/` (Service Worker, PWA-манифест, WASM-ядра в `dist/cores/`). |
| `npm run build:pages` | Сборка для GitHub Pages с базовым путём `/retrobox-8bit/` (так же собирает workflow `pages.yml`). |
| `npm start` | Запуск сервера: `dist/`, если он собран, иначе dev-режим. |
| `npm run start:lan` | То же с доступом из локальной сети. |
| `npm run preview` | Предпросмотр собранного `dist/` через Vite. |
| `npm run typecheck` / `npm run lint` | Проверка типов TypeScript (`tsc --noEmit`). |
| `npm test` | Юнит-тесты (`node:test` через `tsx`): ядро/парсеры, модель библиотеки, модель каталога — 3 файла в `tests/`. |
| `npm run e2e` | Дымовой e2e-тест в браузере (Puppeteer, нужен установленный Chrome/Edge). |
| `npm run verify` / `npm run check` | Полная проверка перед коммитом: типы + тесты + сборка. |
| `npm run clean` | Удаляет `dist/`, `dev-dist/`, `.retrobox-cache/`, `server.js` и логи. |
| `npm run hooks:install` | Включает локальные git-хуки (`.githooks/`: pre-commit — typecheck + тесты, pre-push — защита `main` от force-push и удаления). |
| `npm run deploy:router` | Сборка и выкладка на роутер Keenetic по SSH (`--no-build`, `--keep-old`). |
| `npm run backup:router` | Резервная копия сайта и nginx-конфига роутера в `backups/router/`. |
| `npm run verify:router` | Проверка живого сайта на роутере (локальный адрес и, если задан, `ROUTER_PUBLIC_URL`). |

## Настройки окружения

Переменные читаются из `.env` (см. `.env.example`; `.env` в git не попадает):

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `PORT` | `3000` | Порт HTTP-сервера. |
| `HOST` | `127.0.0.1` | Адрес прослушивания. По умолчанию только этот компьютер (безопасно). `0.0.0.0` — доступ из локальной сети (телефон, ТВ, роутер); задайте явно, если он нужен. |
| `NODE_ENV` | авто | `production` — раздавать `dist/`; `development` — Vite dev-сервер. Без значения режим выбирается по наличию `dist/index.html`. |
| `ENABLE_HMR` | выкл. | `true` — включить HMR Vite в dev-режиме. |
| `VITE_BASE` | `/` | Базовый путь сайта при сборке: `/retrobox-8bit/` для project-сайта GitHub Pages, `/` для роутера/корня домена. |
| `ROM_DIR` | `/roms` | Папка с ROM, автоматически подключаемая при старте сервера (если существует). |
| `ROUTER_HOST` | `192.168.1.1` | Адрес роутера для `deploy:router` / `backup:router` / `verify:router`. |
| `ROUTER_PORT` | `222` | SSH-порт роутера. |
| `ROUTER_USER` | `root` | SSH-пользователь роутера. |
| `ROUTER_LOCAL_URL` | `http://192.168.1.1:8089/` | Локальный адрес сайта на роутере для проверки. |
| `ROUTER_PUBLIC_URL` | пусто | Публичный HTTPS-адрес (KeenDNS) для проверки в `verify:router`/`deploy:router`. |

## Структура проекта

```text
RetroBox-*.bat         Батники для Windows 11: меню, запуск на ПК/LAN, онлайн-версия,
                       проверка, бэкап/обновление/проверка роутера, подготовка ROM, экспорт пака
win11-launch.ps1       Лончер Windows 11: установка Node.js, npm install, сборка, запуск, ярлык
server.ts              Express-сервер: API каталога, прокси ROM/обложек, локальные папки,
                       сетевые шары, кэш, экспорт пака, раздача WASM-ядер, Vite/static
server/                Серверная логика: localLibrary, networkShare, emuLand, parsers,
                       packExporter, archive7z
src/App.tsx            Оркестратор состояния приложения
src/components/        UI: главный экран, библиотека, каталог, настройки, геймпады, панели
src/emulator/          Движки эмуляции, парсер ROM, геймпады, IndexedDB-хранилище,
                       канонизация каталога, встроенная база описаний, rewind, аудио,
                       клиентский режим сетевых шар и офлайн-пака
data/cores/            WASM-ядра RetroArch (js + wasm) — копируются в dist/cores/ при сборке
public/                PWA-иконки, 7zz.wasm, help.html
retrobox-pack/         Готовый офлайн-пак (ROM + обложки + gamelist.xml + retrobox-catalog.json),
                       в git не входит
deploy/                PowerShell- и .cmd-скрипты для Keenetic (keenetic-deploy, prepare-roms,
                       export-full-pack), пример nginx-site.conf, ROUTER-GUIDE.md
scripts/               Node-скрипты: деплой/бэкап/проверка роутера, LAN-запуск, clean,
                       e2e-smoke, экспорт офлайн-пака (export-full-pack.ts)
tests/                 Юнит-тесты (node:test): core.test.ts, library.test.ts, database.test.ts
docs/                  Документация (см. docs/README.md)
.githooks/             Локальные git-хуки (pre-commit: typecheck + тесты; pre-push: защита main)
.github/workflows/     CI (ci.yml) и деплой на GitHub Pages (pages.yml), .github/dependabot.yml
Dockerfile, docker-compose.yml  Сборка и запуск сервера в контейнере (VPS / сайт)
```

## Офлайн-пак и роутер Keenetic

- `retrobox-pack/` — готовый каталог (ROM, обложки, скриншоты, `gamelist.xml`, `retrobox-catalog.json`). Копируется на USB-диск роутера в `/roms/` или на статический хостинг в `/roms/` и подключается автоматически.
- `deploy/prepare-roms.ps1` (или `RetroBox-Prepare-ROMs.bat` / `deploy\prepare-roms.cmd`) — сортирует ROM по платформам, скачивает обложки и описания, собирает `gamelist.xml`.
- `deploy/keenetic-deploy.ps1` (или `deploy\keenetic-deploy.cmd`) — установка/аудит/удаление RetroBox на Keenetic (Entware + nginx) по SSH.
- `deploy/export-full-pack.ps1` / `scripts/export-full-pack.ts` (или `RetroBox-Export-Pack.bat` / `deploy\export-full-pack.cmd`) — выгрузка офлайн-пака из каталога Emu-Land.
- `scripts/deploy-router.mjs`, `scripts/backup-router.mjs`, `scripts/check-router.mjs` — деплой, бэкап и проверка на роутере (см. [docs/DEPLOY.md](docs/DEPLOY.md)).

## Хранение данных и приватность

- **Браузер (IndexedDB `retrobox_nes_db`)**: пользовательские ROM, SRAM, слоты сохранений, читы, скриншоты, избранное, коллекции, история запусков, сетевые шары.
- **Сервер (`.retrobox-cache/`)**: индексы локальных папок и сетевых шар, кэш ROM и обложек. Папка создаётся автоматически и в git не входит.
- **Секреты и личные данные** (`.env`, `backups/`, ROM-пак, кэш) в репозиторий не попадают — список исключений в `.gitignore`, правила и чек-лист — в [docs/SECURITY.md](docs/SECURITY.md).
- Node-сервер по умолчанию слушает только `127.0.0.1`; при `HOST=0.0.0.0` в локальной сети нет авторизации. Подробности — в [docs/SECURITY.md](docs/SECURITY.md).

## Автоматизация и качество

- **Git-хуки**: `.githooks/pre-commit` запускает `npm run typecheck` и `npm test` перед каждым коммитом; `.githooks/pre-push` запрещает force-push и удаление `main`. Включить: `npm run hooks:install`.
- **CI** (`.github/workflows/ci.yml`): на каждый push и pull request в `main` — `npm ci`, `typecheck`, `test`, `build` на Node 24; есть ручной запуск (`workflow_dispatch`).
- **Деплой на GitHub Pages** (`.github/workflows/pages.yml`): на каждый push в `main` и вручную — проверки, сборка `npm run build:pages` и публикация на https://zenden32.github.io/retrobox-8bit/.
- **Защита `main`** в GitHub: запрет force-push и удаления, обязательный статус CI перед merge (настраивается в Settings → Branches; доступно, так как репозиторий публичный). Локально то же самое дублирует `.githooks/pre-push`.
- **Dependabot** (`.github/dependabot.yml`): еженедельные PR с обновлениями npm-зависимостей и GitHub Actions.
- **Проверка перед коммитом вручную**: `npm run verify` (типы + тесты + сборка).
- **Редактор**: `.editorconfig` (LF, UTF-8, отступы 2 пробела).

## Диагностика

- **Сборка зависает** — Tailwind CSS v4 сканирует файлы проекта; источники ограничены в `src/index.css` (`source(none)` + `@source`), а `retrobox-pack/` исключён в `.gitignore`. Если добавляете новые папки с исходниками, добавьте их в `@source`.
- **Порт 3000 занят** — задайте `PORT` в `.env`.
- **На роутере не видны игры** — проверьте, что в `/roms/` лежит папка с ROM (и желательно `gamelist.xml` или `retrobox-catalog.json`) и что nginx-vhost запущен (`/opt/etc/init.d/S81retrobox-nginx status`); `npm run verify:router` показывает, какие файлы не отдаются.
- **На статическом сайте не видны игры** — положите офлайн-пак в `/roms/` рядом с сайтом (нужен `retrobox-catalog.json` или `gamelist.xml`) либо откройте ROM с устройства.
- **Не запускаются игры на роутере/сайте** — убедитесь, что в `dist/cores/` есть файлы ядер (они копируются при `npm run build`) и что хостинг отдаёт их как статические файлы, а не HTML SPA.
