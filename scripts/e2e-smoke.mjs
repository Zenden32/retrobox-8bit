import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const baseUrl = process.argv[2] || process.env.E2E_URL || 'http://127.0.0.1:3000/';
const browserCandidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Yandex/YandexBrowser/Application/browser.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);
const executablePath = browserCandidates.find((candidate) => fs.existsSync(candidate));
if (!executablePath) {
  console.error('[e2e] браузер не найден — задайте CHROME_PATH или установите Chrome/Edge/Yandex.');
  process.exit(2);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const profile = path.join(os.tmpdir(), `retrobox-e2e-${Date.now()}`);
const browser = await puppeteer.launch({
  executablePath,
  headless: 'new',
  args: ['--no-first-run', '--no-default-browser-check', '--window-size=1440,900', `--user-data-dir=${profile}`],
});

const pageErrors = [];
let page;
try {
  page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  page.on('pageerror', (err) => pageErrors.push(String(err?.message || err).slice(0, 160)));

  const waitFor = async (fn, timeoutSec) => {
    const started = Date.now();
    while (Date.now() - started < timeoutSec * 1000) {
      try {
        if (await fn()) return true;
      } catch {
        // retry
      }
      await sleep(500);
    }
    return false;
  };
  const clickText = (text) =>
    page.evaluate((t) => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) =>
        (b.textContent || '').trim().replace(/\s+/g, ' ').includes(t)
      );
      if (!btn) return false;
      btn.click();
      return true;
    }, text);

  await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const homeLoaded = await waitFor(
    () => page.evaluate(() => document.querySelectorAll('[data-gp-card="true"]').length > 0),
    90
  );
  check('главная загрузилась и показывает карточки', homeLoaded);

  const bundle = await page.evaluate(() =>
    Array.from(document.scripts)
      .map((s) => s.src)
      .filter((src) => /index-.*\.js/.test(src))
      .map((src) => src.split('/').pop())[0] || ''
  );
  check('загружен бандл приложения', Boolean(bundle), bundle);
  await sleep(1500);

  // Каталог → Интернет-каталог
  await clickText('Каталог');
  await sleep(1200);
  await clickText('Интернет-каталог');
  const catalogLoaded = await waitFor(
    () =>
      page.evaluate(
        () => document.querySelectorAll('article[data-gp-card="true"] [data-gp-primary="true"]').length >= 4
      ),
    60
  );
  const cardCount = await page.evaluate(() => document.querySelectorAll('article[data-gp-card="true"]').length);
  check('каталог показывает карточки игр', catalogLoaded, `карточек: ${cardCount}`);

  if (catalogLoaded) {
    await sleep(1200);

    // 1. Клик по обложке открывает окно игры
    await page.evaluate(() => {
      document
        .querySelector('article[data-gp-card="true"] button[aria-label^="Подробнее о"]')
        ?.click();
    });
    const modalOpened = await waitFor(
      () =>
        page.evaluate(() => Boolean(document.querySelector('[data-modal-root="true"], [role="dialog"][aria-modal="true"]'))),
      10
    );
    check('окно игры открывается', modalOpened);
    await page.keyboard.press('Escape');
    const modalClosed = await waitFor(
      () =>
        page.evaluate(() => !document.querySelector('[data-modal-root="true"], [role="dialog"][aria-modal="true"]')),
      6
    );
    check('окно игры закрывается по Escape', modalClosed);
    await sleep(500);

    // 2. Первый клик по звезде срабатывает сразу
    const star = await page.evaluate(() => {
      const el = document.querySelectorAll('article[data-gp-card="true"]')[1]?.querySelector('[data-gp-action="favorite"]');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, label: el.getAttribute('aria-label') };
    });
    if (star) {
      await page.mouse.move(star.x, star.y);
      await page.mouse.down();
      await page.mouse.up();
      await sleep(600);
      const after = await page.evaluate(
        () => document.querySelectorAll('article[data-gp-card="true"]')[1]?.querySelector('[data-gp-action="favorite"]')?.getAttribute('aria-label')
      );
      check('первый клик по звезде срабатывает', after !== star.label, `${star.label} → ${after}`);
    } else {
      check('первый клик по звезде срабатывает', false, 'кнопка звезды не найдена');
    }

    // 3. Навигация стрелками выделяет карточку без рамки
    await page.keyboard.press('ArrowDown');
    await sleep(400);
    await page.keyboard.press('ArrowDown');
    await sleep(400);
    const focus = await page.evaluate(() => {
      const el = document.querySelector('[data-gp-focused="true"]');
      if (!el) return null;
      const cs = getComputedStyle(el);
      return {
        isCard: el.matches('[data-gp-card="true"]'),
        outlineStyle: cs.outlineStyle,
        outlineWidth: cs.outlineWidth,
      };
    });
    const noFrame = Boolean(focus && (focus.outlineStyle === 'none' || focus.outlineWidth === '0px'));
    check(
      'стрелки выделяют карточку без рамки',
      Boolean(focus && focus.isCard && noFrame),
      focus ? `карточка=${focus.isCard}, outline=${focus.outlineWidth} ${focus.outlineStyle}` : 'фокус не найден'
    );
  }

  check('нет ошибок в консоли страницы', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
} catch (err) {
  check('сценарий выполнен без исключений', false, String(err?.message || err));
} finally {
  await browser.close().catch(() => {});
  fs.rmSync(profile, { recursive: true, force: true });
}

const failed = results.filter((r) => !r.ok);
console.log(`\n[e2e] пройдено ${results.length - failed.length} из ${results.length}`);
process.exit(failed.length === 0 ? 0 : 1);
