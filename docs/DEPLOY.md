# Деплой РетроБокс 8-Бит

Как опубликовать приложение: на роутер Keenetic, VPS/Docker, статический хостинг или GitHub.

---

## 1. Общая картина

Сборка — это папка `dist/` (один и тот же сайт для всех вариантов):

- `index.html`, `assets/` (основной бандл + ленивые чанки), `sw.js`, `workbox-*.js`, `manifest.webmanifest`, `version.json`;
- `cores/<core>/` — WASM-ядра RetroArch (20 МБ);
- `help.html`, `help/` — справка с картинками;
- `wasm/7zz.wasm`, `src/assets/`, иконки PWA.

Приложение само определяет режим: если `/api/cache/stats` отвечает JSON — режим ПК (Node-сервер), иначе режим статики (роутер/хостинг) и игры берутся из `/roms/`.

---

## 2. Деплой на Keenetic (роутер + ТВ + телефон)

### Требования

- Роутер Keenetic с Entware и nginx (`/opt/bin/nginx`), SSH на порту 222 (по умолчанию), пользователь `root`.
- Флешка/USB-диск, смонтированный в `/opt` с правом записи.
- Офлайн-пак с играми в `/roms/` (USB-диск), `retrobox-catalog.json` или `gamelist.xml` + `roms/` + `images/`.
- Node.js 20.19+ на ПК для сборки и запуска скриптов.
- Настроенный SSH-доступ с ПК на роутер (ключ или пароль через `SSH_ASKPASS`; см. `scripts/router-lib.mjs`).

### Windows 11 без командной строки: батники и .cmd

Всё перечисленное ниже можно делать двойным кликом по файлу в корне проекта:

| Файл | Действие |
|---|---|
| `RetroBox-Menu.bat` | Меню со всеми действиями (запуск, онлайн-версия, справка, проверка, роутер, флешка, офлайн-пак). |
| `RetroBox-Backup-Router.bat` | Бэкап сайта и nginx-конфигов роутера в `backups\router\` (`npm run backup:router`). |
| `RetroBox-Deploy-Router.bat` | Безопасное обновление: бэкап → `npm run deploy:router` → `npm run verify:router`; при ошибке останавливается. |
| `RetroBox-Verify-Router.bat` | Проверка живого сайта на роутере (`npm run verify:router`). |
| `deploy\keenetic-deploy.cmd` | Мастер первичной установки/аудита/удаления на Keenetic (обёртка над `keenetic-deploy.ps1`). |
| `RetroBox-Prepare-ROMs.bat` / `deploy\prepare-roms.cmd` | Мастер подготовки флешки с ROM (обёртка над `prepare-roms.ps1`). |
| `RetroBox-Export-Pack.bat` / `deploy\export-full-pack.cmd` | Мастер выгрузки офлайн-пака (обёртка над `export-full-pack.ps1`). |

Батники сами включают UTF-8 (`chcp 65001`), PowerShell-скрипты запускаются с `-ExecutionPolicy Bypass`, а в конце окно остаётся открытым, чтобы было видно результат. Настройки роутера (`ROUTER_HOST`, `ROUTER_PORT`, `ROUTER_USER`, `ROUTER_LOCAL_URL`, `ROUTER_PUBLIC_URL`) скрипты читают из `.env` (см. `.env.example`) или из окружения. Если Node.js не установлен, батники подскажут сначала запустить `RetroBox-Win11.bat`.

### Первичная установка (если сайта на роутере ещё нет)

Двойной клик по `deploy\keenetic-deploy.cmd` (или `RetroBox-Menu.bat` → пункт 9) — мастер сам задаст вопросы про IP, порт SSH и папку с играми. Из терминала:

```powershell
.\deploy\keenetic-deploy.ps1 -RouterIp 192.168.1.1 -SshPort 222 -Action install
```

Скрипт проверит Entware/nginx, создаст изолированный vhost в `/opt/etc/nginx/retrobox.d/`, подберёт свободный порт (обычно 8089), зальёт `dist/` и проверит `nginx -t` с откатом при ошибке. Он не трогает порты 80/443, Home Assistant и Алису. Подробнее — `deploy/ROUTER-GUIDE.md`.

### Обновление сайта (обычный путь)

Без командной строки: двойной клик по **`RetroBox-Deploy-Router.bat`** (бэкап → сборка → заливка → проверка; при ошибке остановится). Из терминала:

```bash
# 1. Бэкап текущего сайта и nginx-конфигов в backups/router/ (хранится 7 последних)
npm run backup:router

# 2. Сборка + дельта-заливка + проверка + очистка старых файлов
npm run deploy:router

# 3. Быстрая проверка, что роутер и сайт отдают актуальную сборку
npm run verify:router
```

Что делает `npm run deploy:router` (`scripts/deploy-router.mjs`):

1. Собирает проект (`npm run build`; можно пропустить флагом `--no-build`).
2. Проверяет SSH-доступ и что `/opt` смонтирован в `rw`.
3. Сравнивает **все файлы** `dist/` с роутером по размеру (включая ленивые чанки, `help/`, ядра, `wasm/`, `src/`).
4. Заливает только новое/изменившееся в `/tmp/rb-deploy` (RAM), сохраняя структуру папок.
5. Устанавливает: сначала остальные файлы, затем `index.html` последним и атомарно (`mv`). Перед этим сохраняет текущие `index.html`, `sw.js`, `version.json`, `manifest.webmanifest` в `/tmp/rb-prev`.
6. Проверяет: все файлы на роутере совпадают по размерам; локальный адрес и (если задан `ROUTER_PUBLIC_URL`) публичный сайт отдают новый бандл; по HTTP доступны все новые чанки, `help.html`, `help/help-01.jpg`, `manifest`, `sw.js`, `version.json`.
7. При любой ошибке — откатывает служебные файлы из `/tmp/rb-prev` и завершается с ошибкой.
8. Очищает устаревшие хешированные файлы прошлых сборок в `assets/` и старые `workbox-*.js` в корне (только по маске; ядра, `src/`, `wasm/`, `help/`, `roms/` не трогает). Отключить очистку: `node scripts/deploy-router.mjs --keep-old`.

### Переменные окружения для деплоя

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `ROUTER_HOST` | `192.168.1.1` | IP роутера |
| `ROUTER_PORT` | `222` | SSH-порт |
| `ROUTER_USER` | `root` | SSH-пользователь |
| `ROUTER_LOCAL_URL` | `http://192.168.1.1:8089/` | Локальный адрес сайта |
| `ROUTER_PUBLIC_URL` | (пусто) | Публичный HTTPS-адрес (например, `https://<ваш-домен-KeenDNS>/`); если пусто — проверяется только локальный |

Пример: `ROUTER_HOST=192.168.1.50 ROUTER_PUBLIC_URL=https://retro.example.com/ npm run deploy:router`

Переменные читаются из `.env` (`scripts/router-lib.mjs`, через `dotenv`) и из окружения; переменные окружения имеют приоритет. Для нестандартного askpass-скрипта SSH-пароля — `ROUTER_ASKPASS`.

### Nginx на роутере

Активный конфиг — `/opt/etc/nginx/retrobox.d/retrobox.conf` (изолированный `server` на порту 8089):

- `root /opt/var/www/retrobox;`
- `location /assets/` и `/cores/` — долгий кэш (`immutable`), `try_files $uri =404`;
- `location = /index.html`, `sw.js`, `manifest.webmanifest`, `workbox-*.js` — `no-store`;
- `location /api/` — `404` (на статике нет Node);
- `location /roms/` — `alias` на папку офлайн-пака на USB-диске (обычно `/tmp/mnt/<UUID>/roms/retrobox-pack/`), `autoindex on`;
- прокси `/emu-proxy/`, `/emu-ss-proxy/`, `/emu-dl-proxy/` для каталога Emu-Land (если используются).

После ручной правки конфига: `nginx -t && nginx -s reload` (или через сервис Entware). Деплой-скрипт конфиг nginx не изменяет.

### Публичный доступ (KeenDNS / HTTPS)

Чтобы сайт был доступен снаружи и устанавливался как PWA (нужен HTTPS):

1. В Keenetic: «Сетевые правила → Доменные имена (KeenDNS)» → добавьте поддомен, укажите локальный IP роутера и порт TCP `8089`.
2. Проверьте `https://<ваш-домен>/` — должен открыться РетроБокс.
3. Пропишите `ROUTER_PUBLIC_URL=https://<ваш-домен>/` в `.env` или окружении, чтобы деплой проверял и публичный адрес.

---

## 3. Локальный ПК (Windows/Linux/macOS)

```bash
npm install
npm run build
npm start            # http://localhost:3000, доступ только с этого ПК (HOST=127.0.0.1)
```

- Для доступа с телефона/ТВ по локальной сети: `npm run start:lan` (`HOST=0.0.0.0`, скрипт напечатает LAN-адреса) или `HOST=0.0.0.0` в `.env`.
- Если в корне проекта есть папка `retrobox-pack/` (с `retrobox-catalog.json` или `gamelist.xml`), сервер автоматически раздаёт её по `/roms/` — приложение найдёт пак само.
- На Windows без командной строки: **`RetroBox-Win11.bat`** — установка Node.js и зависимостей, сборка, запуск и открытие окна приложения; **`RetroBox-Win11-LAN.bat`** — то же с доступом из локальной сети (печатает адреса `http://<IP-ПК>:3000/`); **`RetroBox-Online.bat`** — открыть онлайн-версию на GitHub Pages; **`RetroBox-Menu.bat`** — меню всех действий; **`RetroBox-Check.bat`** — проверка типов, тестов и сборки.

---

## 4. Docker / VPS

```bash
docker compose up -d --build
# http://<сервер>:3000
```

`docker-compose.yml` монтирует `./roms` в `/roms` (только чтение) и том `retrobox-cache` для `.retrobox-cache`. Контейнер собирается в два этапа (`Dockerfile`), в рантайме — `NODE_ENV=production`, `HOST=0.0.0.0`.

Без Docker на VPS:

```bash
npm ci
npm run build
HOST=127.0.0.1 PORT=3000 npm start     # за reverse-proxy nginx
```

Пример nginx для VPS/сайта — `deploy/nginx-site.conf`. Для HTTPS — Let's Encrypt/Certbot или прокси KeenDNS.

---

## 5. Статический хостинг и GitHub Pages

**GitHub Pages** — публичный сайт **https://zenden32.github.io/retrobox-8bit/** (репозиторий `Zenden32/retrobox-8bit`, ветка `main`).

Как это работает:

- Workflow `.github/workflows/pages.yml` на каждый push в `main` (и вручную через Actions → Deploy to GitHub Pages → Run workflow) запускает `npm ci`, `typecheck`, `test`, `npm run build:pages` и публикует `dist/` на Pages.
- `npm run build:pages` = `vite build` с `VITE_BASE=/retrobox-8bit/` (`scripts/build-pages.mjs`). От базового пути зависят ссылки в `index.html`, манифест PWA (`start_url`, `scope`, `id`, иконки), Service Worker (`scope`, `navigateFallback`) и пути к ядрам/справке (`src/emulator/appBase.ts`). Для роутера и корня домена сборка идёт как раньше — с `base: '/'`.
- В настройках репозитория: Settings → Pages → Build and deployment → Source = **GitHub Actions** (включено через API, `build_type: workflow`).
- Сайт статический: интернет-каталога и пака `/roms/` на нём нет — игры открываются с устройства («Открыть ROM» / перетаскивание) или через сетевые диски; WASM-ядра лежат в `dist/cores/` и кэшируются Service Worker'ом.
- Локальная проверка Pages-сборки: `npm run build:pages`, затем `VITE_BASE=/retrobox-8bit/ npx vite preview` и открыть `http://127.0.0.1:4173/retrobox-8bit/`.

**Другой статический хостинг** (nginx, Netlify, Cloudflare Pages, S3):

1. `npm run build` (для корня домена) или `npm run build:pages` (для подпапки, при необходимости измените путь в `scripts/build-pages.mjs`).
2. Загрузите содержимое `dist/` в корень сайта.
3. Чтобы сразу был каталог игр, положите офлайн-пак в `/roms/` рядом с сайтом (`retrobox-catalog.json` или `gamelist.xml`, `roms/`, `images/`). Приложение найдёт его автоматически, даже если хостинг не отдаёт листинг каталогов.
4. WASM-ядра уже в `dist/cores/` — интернет для запуска игр не нужен.
5. Без офлайн-пака игры открываются с устройства («Открыть ROM» / перетаскивание) или через сетевые диски.
6. Для PWA и офлайна сайт должен открываться по HTTPS.

---

## 6. GitHub и CI

Репозиторий: **публичный** `https://github.com/Zenden32/retrobox-8bit`, основная ветка `main`.

- CI (`.github/workflows/ci.yml`): на каждый push/PR и вручную — `npm ci`, `typecheck`, `test`, `build` на Node 24.
- Pages (`.github/workflows/pages.yml`): на push в `main` — сборка с базой `/retrobox-8bit/` и публикация на https://zenden32.github.io/retrobox-8bit/.
- Защита ветки `main` (Settings → Branches / Rulesets): запрещены force-push и удаление, перед merge обязателен зелёный CI. Настроено через API: `allow_force_pushes=false`, `allow_deletions=false`, `enforce_admins=true`, `required_status_checks=[Typecheck, tests, build]`.
- Dependabot (`.github/dependabot.yml`): еженедельные PR с обновлениями npm-зависимостей и ежемесячные — GitHub Actions.
- Локальные хуки: `npm run hooks:install` (pre-commit — typecheck + тесты; pre-push — защита `main` от force-push и удаления).
- Перед push полезно прогнать `npm run verify`.

```bash
git remote -v                      # origin
git push -u origin main            # Pages и CI запустятся сами
```

---

## 7. Обновление версии и релиз

1. Измените `version` в `package.json` (и при желании `description`).
2. `npm run verify` — типы, тесты, сборка.
3. `git add -A && git commit -m "release: vX.Y.Z" && git push`.
4. Для роутера: `RetroBox-Deploy-Router.bat` (или `npm run backup:router && npm run deploy:router && npm run verify:router`).
5. Проверьте `http://<роутер>:8089/version.json` — `stamp` и `bundle` должны совпадать с локальным `dist/version.json`.

---

## 8. Чек-лист после деплоя

- [ ] `RetroBox-Verify-Router.bat` или `npm run verify:router` — все проверки ✓ (index, version, бандл, manifest, sw, help, `/roms/retrobox-catalog.json`).
- [ ] На ПК/ТВ/телефоне открывается главная, есть карточки.
- [ ] «Мои игры» показывают пак, обложки загружаются.
- [ ] «Настройки» и «Геймпады» открываются (ленивые чанки загрузились).
- [ ] Запускается NES-игра (jsnes) и SNES/Sega-игра (RetroArch-ядро).
- [ ] `help.html` открывается, картинки на месте.
- [ ] В DevTools нет ошибок в консоли.

---

## 9. Откат

- **Автоматический**: при провале проверки деплой-скрипт сам возвращает `index.html`, `sw.js`, `version.json`, `manifest.webmanifest` из `/tmp/rb-prev`.
- **Ручной из бэкапа**: `backups/router/retrobox-router-<дата>.tgz` содержит `retrobox/` (весь сайт) и конфиги nginx. Распакуйте и загрузите на роутер (например, `scp` в `/tmp`, затем `cp -r` в `/opt/var/www/retrobox`). Для nginx-конфигов: вернуть `retrobox.conf` в `/opt/etc/nginx/retrobox.d/` и выполнить `nginx -t && nginx -s reload`.
- После отката обновите страницу с `Ctrl+F5` (Service Worker подхватит новую версию).

---

## 10. Типовые проблемы деплоя

| Ошибка | Решение |
|---|---|
| `/opt смонтирован не в rw` | Флешка роутера только для чтения — перемонтируйте/замените, проверьте `mount | grep /opt`. |
| `нет SSH-доступа к роутеру` | Проверьте `ROUTER_HOST/PORT/USER`, ключ или `SSH_ASKPASS`, доступность порта 222. |
| `новая сборка не подтвердилась` | Проверьте nginx на роутере (`nginx -t`, `nginx -s reload`), что `ROUTER_LOCAL_URL`/`ROUTER_PUBLIC_URL` указывают на этот сайт; скрипт уже откатил служебные файлы. |
| На роутере старые чанки / 404 на `LibraryPanel-*.js` | Запустите `RetroBox-Deploy-Router.bat` или `npm run deploy:router` (синхронизирует все файлы `dist/`, не только `index-*.js`). |
| Пусто в «Моих играх» на роутере | Проверьте `http://<IP-роутера>:8089/roms/retrobox-catalog.json` и `alias` в `retrobox.conf`. |
