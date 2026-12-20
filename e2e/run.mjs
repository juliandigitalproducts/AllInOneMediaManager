#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Browser E2E for the web build (dist-web): every main route plus the UX decisions V1–V6, on a phone viewport in
 * German. The web build runs the same Svelte UI as the apps, with the in-browser backend (src/web).
 *
 *   npm run build:web && npm run e2e
 *   E2E_SHOTS=/tmp/aiomm-shots npm run e2e      # also writes screenshots
 *   E2E_ONLY=tours npm run e2e                  # only the tour placement checks (393×851, 360×640, 320×640)
 *
 * Needs `playwright-core` (resolved from this project, PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core, or
 * NODE_PATH) and Chrome (CHROME_PATH, default: the installed Google Chrome channel).
 * Android-specific checks (Back key, permissions, real storage) run on the emulator – see e2e/README.md.
 */
import { checkLegal } from './legal.mjs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { extname, join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = process.env.E2E_DIST ? resolve(process.env.E2E_DIST) : join(root, 'dist-web');
if (!existsSync(join(dist, 'index.html'))) {
  console.error('dist-web/ is missing – run `npm run build:web` first.');
  process.exit(2);
}

async function loadPlaywright() {
  const tries = [process.env.PLAYWRIGHT_CORE, 'playwright-core', ...(process.env.NODE_PATH ?? '').split(':').filter(Boolean).map((p) => join(p, 'playwright-core'))].filter(Boolean);
  const req = createRequire(join(root, 'package.json'));
  for (const t of tries) {
    try {
      return req(t);
    } catch {
      /* next */
    }
  }
  console.error('playwright-core not found (npm i -D playwright-core, or set PLAYWRIGHT_CORE).');
  process.exit(2);
}
const { chromium, firefox, webkit } = await loadPlaywright();
const only = process.env.E2E_ONLY;
if (only && !['tours', 'legal', 'flows'].includes(only)) throw new Error('Unknown E2E_ONLY option');
const engine = process.env.E2E_BROWSER || 'chromium';
const locale = process.env.E2E_LOCALE || 'de-DE';
if (only !== 'legal' && (engine !== 'chromium' || locale !== 'de-DE')) throw new Error('Use E2E_ONLY=legal for locale and engine overrides');

// ---------- static server for dist-web ----------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.bin': 'application/octet-stream', '.onnx': 'application/octet-stream', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.md': 'text/markdown' };
const server = createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  let file = join(dist, url === '/' ? 'index.html' : url);
  if (!file.startsWith(dist) || !existsSync(file) || statSync(file).isDirectory()) file = join(dist, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

// ---------- test files ----------
const work = mkdtempSync(join(tmpdir(), 'aiomm-e2e-'));
// A tiny valid JPEG (8×8) – enough for the index and the rename plan.
const TINY_JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwCSiiivGPWP/9k=', 'base64');
const many = join(work, 'many');
mkdirSync(many);
const MANY = 520;
for (let i = 0; i < MANY; i++) writeFileSync(join(many, `IMG_${String(i).padStart(4, '0')}.jpg`), TINY_JPEG);
const emptyDir = join(work, 'leer');
mkdirSync(emptyDir);
writeFileSync(join(emptyDir, 'notiz.txt'), 'keine Medien');

// ---------- helpers ----------
const I18N_KEYS = new Set();
(function flatten(o, prefix) {
  for (const [k, v] of Object.entries(o)) typeof v === 'object' ? flatten(v, `${prefix}${k}.`) : I18N_KEYS.add(`${prefix}${k}`);
})(JSON.parse(readFileSync(join(root, 'src/lib/i18n/de.json'), 'utf8')), '');
const DE = JSON.parse(readFileSync(join(root, 'src/lib/i18n/de.json'), 'utf8'));
const AI_TAGS = Object.values(DE.ui.aiTag);
// Tour pages from src/lib/tour/steps.ts ("page: [ … ]" lines).
const TOUR_PAGES = [...readFileSync(join(root, 'src/lib/tour/steps.ts'), 'utf8').matchAll(/^\s+(\w+): \[/gm)].map((m) => m[1]);
const shots = process.env.E2E_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const results = [];
const errors = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info && !ok ? ` – ${info}` : ''}`);
};
const browser = engine === 'firefox' ? await firefox.launch({ executablePath: process.env.FIREFOX_PATH })
  : engine === 'webkit' ? await webkit.launch()
  : await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }), args: ['--no-sandbox', '--disable-gpu'] });

async function newPage(init, viewport = { width: 412, height: 860 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: engine !== 'firefox', hasTouch: true, locale,
    colorScheme: process.env.E2E_DARK ? 'dark' : 'light', reducedMotion: process.env.E2E_REDUCED ? 'reduce' : 'no-preference' });
  // Pickers fall back to <input type=file>, which Playwright can fill.
  await ctx.addInitScript(() => {
    delete window.showDirectoryPicker;
    delete window.showOpenFilePicker;
  });
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|favicon|ERR_|net::/.test(m.text()) && errors.push(`console.error: ${m.text().slice(0, 200)}`));
  page.setDefaultTimeout(15000);
  return page;
}
const shot = async (page, name) => shots && page.screenshot({ path: join(shots, `${name}.png`) });
const hash = (page) => page.evaluate(() => location.hash);
const go = async (page, route) => {
  await page.evaluate((r) => (location.hash = r), route);
  await page.waitForTimeout(700);
  await closeTour(page);
};
async function closeTour(page) {
  for (let i = 0; i < 4 && (await page.locator('.tour-bubble').count()); i++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
}
async function firstRun(page, route = '') {
  await page.goto(base + route, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  const fin = page.locator('.unified-dialog md-filled-button').last();
  if (await fin.count()) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    check('V2 the mandatory first-run setup is not closed by Esc/Back', (await page.locator('.unified-dialog').count()) > 0);
    await fin.click();
    await page.waitForTimeout(500);
  }
  await closeTour(page);
}
const dialog = (page) => page.locator('[role="alertdialog"]');
async function grantIfAsked(page) {
  // Web build: a permission switch (modify/delete files) is asked on first use.
  const d = dialog(page);
  if (await d.locator('md-switch').count()) {
    await d.locator('md-switch').click();
    await page.waitForTimeout(200);
    await d.locator('md-filled-button').click();
    await page.waitForTimeout(500);
  }
}
async function clearSources(page) {
  const clear = page.locator('[data-tour="sources"] md-text-button').filter({ hasText: 'Leeren' });
  if (await clear.count()) await clear.click();
  await page.waitForTimeout(200);
}
async function pickFiles(page, paths) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-tour="sources"] md-outlined-button').filter({ hasText: 'Dateien hinzufügen' }).click()]);
  await chooser.setFiles(paths);
  await page.waitForTimeout(800);
}

try {
 if (!only || only === 'legal') {
   const page = await newPage();
   await firstRun(page);
   const strings = locale.startsWith('en') ? JSON.parse(readFileSync(join(root, 'src/lib/i18n/en.json'), 'utf8')) : DE;
   await checkLegal({ page, go, check, shot, strings });
   await page.context().close();
 }
 if (!only || only === 'flows') {
  const page = await newPage();
  await firstRun(page);

  // Exercise the shipped recorder with a real browser stream and synthetic pixels only.
  const recorder = readdirSync(join(dist, 'assets')).find((file) => /^recorder-.*\.js$/.test(file));
  if (!recorder) throw new Error('Missing recorder chunk in web build');
  const recording = await page.evaluate(async (file) => {
    const { recordCanvas } = await import('/assets/' + file);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d');
    const draw = async () => {
      for (const color of ['red', 'green', 'blue']) {
        context.fillStyle = color;
        context.fillRect(0, 0, 64, 64);
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    };
    const { blob } = await recordCanvas(canvas, 24, 500000, draw);
    const url = URL.createObjectURL(blob);
    try {
      const video = document.createElement('video');
      await new Promise((resolve, reject) => {
        video.onloadeddata = resolve;
        video.onerror = () => reject(new Error('Recorded video cannot be decoded'));
        video.src = url;
      });
      const cancelled = await recordCanvas(canvas, 24, 500000, draw, () => true)
        .then(() => false, (err) => err.message === 'Cancelled');
      return { playable: video.videoWidth === 64 && video.videoHeight === 64, cancelled };
    } finally {
      URL.revokeObjectURL(url);
    }
  }, recorder);
  check('Recorded video decodes with its original dimensions', recording.playable);
  check('Cancelled export never returns partial video', recording.cancelled);

  // ---------- all main routes render ----------
  const ROUTES = ['home', 'duplicates', 'sort', 'persons', 'intro', 'montage', 'maintenance', 'quality', 'rename', 'privacy', 'storage', 'library', 'redact', 'bgremove', 'upscale', 'img2video', 'editor', 'cover', 'videoeditor', 'settings', 'ai', 'permissions', 'transfers', 'imprint', 'privacyPolicy', 'licenses', 'about'];
  for (const r of ROUTES) {
    const before = errors.length;
    await go(page, `/${r}`);
    await page.waitForFunction(() => (document.querySelector('main')?.innerText.trim().length ?? 0) > 20, null, { timeout: 8000 }).catch(() => {});
    const text = (await page.locator('main').first().innerText().catch(() => '')).trim();
    // An untranslated text shows its key, e.g. "rename.emptyTitle".
    const rawKeys = text.split(/\s+/).map((w) => w.replace(/[.,:;!?)]+$/, '')).filter((w) => I18N_KEYS.has(w));
    check(`route /${r} renders`, text.length > 20 && errors.length === before, errors.slice(before).join(' | ') || `text ${text.length}`);
    check(`route /${r} has no raw i18n keys`, rawKeys.length === 0, rawKeys.slice(0, 5).join(', '));
    if (r === 'home') await shot(page, 'route-home');
  }

  // ---------- icons are real ligatures ----------
  const icons = new Set();
  const walk = (d) => readdirSync(d).forEach((f) => {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(svelte|ts)$/.test(f) && !f.endsWith('.test.ts')) {
      const s = readFileSync(p, 'utf8');
      for (const m of s.matchAll(/<Icon\b[^>]*?\sname="([a-z0-9_]+)"/g)) icons.add(m[1]);
      for (const m of s.matchAll(/<Icon\b[^>]*?\sname=\{([^}]*)\}/g)) for (const x of m[1].matchAll(/(?:^|[?:])\s*'([a-z0-9_]+)'/g)) icons.add(x[1]);
      for (const m of s.matchAll(/\bicon:\s*'([a-z0-9_]+)'/g)) icons.add(m[1]);
      for (const m of s.matchAll(/\sicon="([a-z0-9_]+)"/g)) icons.add(m[1]);
    }
  });
  walk(join(root, 'src'));
  const notLigature = await page.evaluate(async (names) => {
    const box = document.createElement('div');
    document.body.append(box);
    const spans = names.map((n) => {
      const s = document.createElement('span');
      s.className = 'material-symbols-rounded';
      s.style.cssText = 'font-size:24px;position:absolute;white-space:nowrap';
      s.textContent = n;
      box.append(s);
      return s;
    });
    await document.fonts.ready;
    await new Promise((r) => setTimeout(r, 300));
    const bad = spans.filter((s) => s.getBoundingClientRect().width > 32).map((s) => s.textContent);
    box.remove();
    return bad;
  }, [...icons]);
  check(`all ${icons.size} icon names used in the UI are Material Symbols ligatures`, icons.size > 100 && notLigature.length === 0, notLigature.join(', '));

  // ---------- V1 ----------
  await go(page, '/home');
  const tile = page.locator('main .tile').filter({ hasText: 'Intro entfernen' });
  check('V1 "Intro entfernen" is a tile on Home', (await tile.count()) === 1);
  const sameGroup = await tile.evaluate((t) => [...t.parentElement.querySelectorAll(':scope > .tile')].map((x) => x.textContent ?? ''));
  check('V1 tile sits in the file tools group (with Stapel-Umbenennung, Duplikate)', sameGroup.some((x) => /Stapel-Umbenennung/.test(x)) && sameGroup.some((x) => /Duplikat/.test(x)), sameGroup.join(' | ').slice(0, 200));
  await tile.click();
  await page.waitForTimeout(600);
  check('V1 tile opens the intro tool', (await hash(page)).includes('intro'));
  await closeTour(page);

  // ---------- V2 ----------
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  check('V2 Esc on a sub page goes to the previous page', !(await hash(page)).includes('intro'), await hash(page));
  check('V2 Back on Home is left to the system (exit)', (await page.evaluate(() => window.__aiommBack())) === 'exit');
  await page.locator('.topbar md-icon-button').first().click();
  await page.waitForTimeout(400);
  check('V2 drawer opens', (await page.locator('.drawer-panel').count()) === 1);
  check('V1 "Intro entfernen" in the menu', (await page.locator('.drawer-panel').getByText('Intro entfernen').count()) > 0);
  // Emulator report A2: "Video-Editor (ohne KI) (ohne KI)" – the AI badge is shown next to the label, never inside it.
  const items = await page.locator('.drawer-panel .drawer-item').allInnerTexts();
  const dupBadge = items.filter((txt) => AI_TAGS.some((tag) => txt.split(tag).length > 2));
  check(`menu: no label repeats its AI badge (${items.length} entries)`, items.length > 15 && dupBadge.length === 0, dupBadge.join(' | '));
  await shot(page, 'v1-drawer');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  check('V2 Esc closes the drawer first and stays on Home', (await page.locator('.drawer-panel').count()) === 0 && /home|^$|^#\/?$/.test(await hash(page)));

  // ---------- V6 empty state ----------
  await go(page, '/rename');
  await pickFiles(page, [join(emptyDir, 'notiz.txt')]);
  await page.locator('[data-tour="run"]').first().click();
  await page.waitForTimeout(2500);
  const empty = page.locator('.empty-state');
  check('V6 empty state "Keine Dateien gefunden"', (await empty.count()) === 1 && /Keine Dateien gefunden/.test(await empty.innerText()), await empty.innerText().catch(() => 'none'));
  check('V6 empty state text', /Wähle einen anderen Ordner oder passe die Filter an\./.test(await empty.innerText().catch(() => '')));
  const applyBtn = page.locator('md-filled-tonal-button').filter({ hasText: /umbenennen/i }).first();
  check('V6 "Umbenennen" is disabled when nothing was found', (await applyBtn.getAttribute('disabled')) !== null);
  await shot(page, 'v6-empty');
  const chooserP = page.waitForEvent('filechooser', { timeout: 5000 }).then(() => true).catch(() => false);
  await empty.getByText('Ordner wählen').click();
  check('V6 "Ordner wählen" opens the folder picker', await chooserP);
  await page.waitForTimeout(300);

  // ---------- V6 > 500 ----------
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await closeTour(page);
  await go(page, '/rename');
  // Clear chosen sources from before.
  await clearSources(page);
  await pickFiles(page, readdirSync(many).map((f) => join(many, f)));
  await page.locator('[data-tour="run"]').first().click();
  await page.waitForFunction(() => document.querySelectorAll('table.data tbody tr').length >= 500, null, { timeout: 60000 }).catch(() => {});
  const rows = await page.locator('table.data tbody tr').count();
  check('V6 the table shows at most 500 rows', rows === 500, String(rows));
  const banner = page.locator('.notice.info').filter({ hasText: 'Vorschau zeigt' });
  check(`V6 info banner "Vorschau zeigt 500 von ${MANY} Dateien. Umbenannt werden alle ${MANY}."`, (await banner.innerText().catch(() => '')).includes(`Vorschau zeigt 500 von ${MANY} Dateien. Umbenannt werden alle ${MANY}.`), await banner.innerText().catch(() => 'none'));
  await shot(page, 'v6-over-500');
  await applyBtn.click();
  await page.waitForTimeout(500);
  check(`V4 the confirm dialog names the real count (${MANY})`, (await dialog(page).locator('h2').innerText().catch(() => '')).trim() === `${MANY} Dateien umbenennen?`, await dialog(page).locator('h2').innerText().catch(() => ''));
  check('V4 "und … weitere" under the first 3 examples', new RegExp(`und ${MANY - 3} weitere`).test(await dialog(page).innerText().catch(() => '')));
  await dialog(page).getByText('Abbrechen').click();
  await page.waitForTimeout(300);

  // ---------- V4 with samples: dialog, Esc, apply, undo ----------
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await go(page, '/rename');
  await clearSources(page);
  await page.locator('[data-samples]').first().click();
  await page.waitForTimeout(3000);
  await page.locator('[data-tour="run"]').first().click();
  await page.waitForTimeout(4000);
  await applyBtn.click();
  await page.waitForTimeout(500);
  const title = (await dialog(page).locator('h2').innerText().catch(() => '')).trim();
  check('V4 confirm dialog "{n} Dateien umbenennen?"', /^\d+ Dateien umbenennen\?$/.test(title), title);
  const body = await dialog(page).innerText().catch(() => '');
  check('V4 preview "alt → neu" (max. 3 lines)', (body.match(/→/g) ?? []).length >= 1 && (body.match(/→/g) ?? []).length <= 3, body.replace(/\s+/g, ' ').slice(0, 160));
  check('V4 buttons "Abbrechen" and "Umbenennen"', /Abbrechen/.test(body) && /Umbenennen/.test(body));
  await shot(page, 'v4-dialog');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  check('V2 Esc closes the dialog and stays on the page', (await dialog(page).count()) === 0 && (await hash(page)).includes('rename'));
  await applyBtn.click();
  await page.waitForTimeout(400);
  await dialog(page).locator('md-filled-button').click();
  await page.waitForTimeout(800);
  await grantIfAsked(page);
  await page.waitForTimeout(2500);
  const toast = await page.locator('.toasts').innerText().catch(() => '');
  check('V4 snackbar "{n} Dateien umbenannt" with "Rückgängig"', /\d+ Dateien umbenannt/.test(toast) && /Rückgängig/.test(toast), toast.replace(/\s+/g, ' '));
  await shot(page, 'v4-snackbar');
  const undo = page.locator('.toasts').getByText('Rückgängig');
  if (await undo.count()) {
    await undo.first().click();
    await page.waitForTimeout(2500);
    check('V4 undo restores the old names', /wiederhergestellt/.test(await page.locator('.toasts').innerText().catch(() => '')));
  }

  // ---------- V3 category ----------
  await go(page, '/library');
  const boxes = page.locator('.sel-box');
  check('V3 library thumbnails are selectable', (await boxes.count()) > 1, String(await boxes.count()));
  if ((await boxes.count()) > 1) {
    await boxes.nth(0).click();
    await boxes.nth(1).click();
    const bar = page.locator('.selection-bar');
    check('V3 action bar "2 ausgewählt" with "Kategorie ändern"', /2 ausgewählt/.test(await bar.innerText()) && /Kategorie ändern/.test(await bar.innerText()));
    await bar.getByText('Kategorie ändern').click();
    await page.waitForTimeout(300);
    const sheet = page.locator('[role="dialog"][aria-labelledby="cp-title"]');
    check('V3 category sheet for 2 files', /2 Dateien/.test(await sheet.innerText()));
    await sheet.locator('md-outlined-text-field').click();
    await page.keyboard.type('E2E-Kategorie');
    await page.waitForTimeout(200);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    check('V2 unsaved input: Esc asks "Änderungen verwerfen?"', /Änderungen verwerfen\?/.test(await dialog(page).innerText().catch(() => '')));
    await shot(page, 'v2-discard');
    await dialog(page).getByText('Weiter bearbeiten').click();
    await page.waitForTimeout(300);
    check('V2 "Weiter bearbeiten" keeps the sheet and the input', (await sheet.count()) === 1);
    await sheet.getByText(/E2E-Kategorie/).first().click();
    await page.waitForTimeout(600);
    check('V3 selection ends after setting the category', (await page.locator('.selection-bar').count()) === 0);
    await page.locator('.thumb').first().click();
    await page.waitForTimeout(500);
    const chip = page.locator('.sheet .chip').filter({ hasText: 'E2E-Kategorie' });
    check('V3 detail chip shows the category with "manuell"', (await chip.count()) === 1 && /manuell/.test(await chip.innerText()), await chip.innerText().catch(() => 'none'));
    await shot(page, 'v3-chip');
    await chip.click();
    await page.waitForTimeout(300);
    check('V3 tapping the chip opens "Kategorie ändern"', (await sheet.count()) === 1);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    check('V2 Esc closes the picker before the detail view', (await sheet.count()) === 0 && (await page.locator('.sheet.large').count()) === 1);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    check('V2 Esc then closes the detail view, still on the page', (await page.locator('.sheet.large').count()) === 0 && (await hash(page)).includes('library'));
  }

  // ---------- V3 faces (on-device face detection on the samples) ----------
  if (!process.env.E2E_SKIP_FACES) {
    await go(page, '/persons');
    await page.locator('[data-samples]').first().click();
    await page.waitForTimeout(3000);
    await page.locator('[data-tour="run"]').first().click();
    await page.waitForFunction(() => document.querySelectorAll('button.face').length >= 2, null, { timeout: 240000 }).catch(() => {});
    const faces = page.locator('button.face');
    check('V3 faces detected and shown', (await faces.count()) >= 2, String(await faces.count()));
    if ((await faces.count()) >= 2) {
      await closeTour(page);
      const box = await faces.nth(0).boundingBox();
      // Long-press (touch) opens the context menu.
      await page.touchscreen.tap(box.x + 5, box.y + 5).catch(() => {});
      await page.waitForTimeout(200);
      if (await page.locator('.selection-bar').count()) await page.keyboard.press('Escape');
      // Playwright's dispatchEvent('contextmenu') builds a plain Event without coordinates; use a real MouseEvent.
      await faces.nth(0).evaluate((el, [cx, cy]) => el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: cx, clientY: cy })), [box.x + 5, box.y + 5]);
      await page.waitForTimeout(300);
      const menu = page.locator('[role="menu"]');
      check('V3 context menu "Anderer Person zuordnen"', /Anderer Person zuordnen/.test(await menu.innerText().catch(() => '')));
      await menu.getByText('Anderer Person zuordnen').click();
      await page.waitForTimeout(400);
      const ps = page.locator('[role="dialog"][aria-labelledby="pp-title"]');
      const txt = await ps.innerText().catch(() => '');
      check('V3 person sheet: "+ Neue Person" on top, search field', /\+ Neue Person/.test(txt) && (await ps.locator('md-outlined-text-field').count()) === 1);
      await shot(page, 'v3-person-sheet');
      await ps.getByText('+ Neue Person').click();
      // The name field takes the focus on its own; wait for it before typing.
      const focused = await page.waitForFunction(() => document.activeElement?.tagName === 'MD-OUTLINED-TEXT-FIELD', null, { timeout: 3000 }).then(() => true, () => false);
      check('V3 "+ Neue Person" focuses the name field', focused);
      await page.keyboard.type('E2E Person');
      await ps.locator('md-filled-button').click();
      await page.waitForTimeout(1200);
      const names = await page.evaluate(() => [...document.querySelectorAll('md-outlined-text-field')].map((e) => e.value).filter(Boolean));
      check('V3 the new person appears', names.includes('E2E Person'), JSON.stringify(names));
      const f2 = page.locator('button.face');
      await f2.nth(0).click();
      await f2.nth(1).click();
      const bar = page.locator('.selection-bar');
      check('V3 multi-select shows "Anderer Person zuordnen" in the action bar', /Anderer Person zuordnen/.test(await bar.innerText().catch(() => '')));
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      check('V2 Esc clears the selection before leaving the page', (await bar.count()) === 0 && (await hash(page)).includes('persons'));
      await page.locator('[data-tour="run"]').first().click();
      await page.waitForTimeout(8000);
      const names2 = await page.evaluate(() => [...document.querySelectorAll('md-outlined-text-field')].map((e) => e.value).filter(Boolean));
      check('V3 the manual person survives a new detection run', names2.includes('E2E Person'), JSON.stringify(names2));
    }
  }
  await page.context().close();

  // ---------- V5 (Android bridge simulated: no storage access) ----------
  const p2 = await newPage(() => {
    window.__granted = false;
    window.__opened = 0;
    window.AllInOneMediaManagerAndroid = { hasStorageAccess: () => window.__granted, hasAllFilesAccess: () => window.__granted, openStorageSettings: () => window.__opened++ };
  });
  await firstRun(p2, '#/rename');
  const state = p2.getByText('Zugriff auf deine Dateien nötig');
  check('V5 the permission state replaces the content', await state.isVisible());
  check('V5 text', await p2.getByText('Damit der Media Manager deine Fotos und Videos ordnen kann, braucht er Zugriff auf deinen Speicher.').isVisible());
  check('V5 no toast for the missing permission', !/Zugriff|ermission|denied/i.test(await p2.locator('.toasts').innerText().catch(() => '')));
  check('V5 the tool content is hidden', (await p2.locator('[data-tour="run"]').count()) === 0);
  await shot(p2, 'v5-state');
  await p2.getByText('Berechtigungen öffnen').click();
  check('V5 "Berechtigungen öffnen" opens the app settings', (await p2.evaluate(() => window.__opened)) === 1);
  await p2.getByText('Erneut prüfen').click();
  check('V5 "Erneut prüfen" without access keeps the state', await state.isVisible());
  await p2.evaluate(() => {
    window.__granted = true;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await p2.waitForTimeout(500);
  check('V5 coming back with access loads the content by itself', !(await state.isVisible()) && (await p2.locator('[data-tour="run"]').count()) > 0);
  await go(p2, '/library');
  await p2.evaluate(() => {
    window.__granted = false;
    window.dispatchEvent(new Event('focus'));
  });
  await p2.waitForTimeout(400);
  check('V5 library shows the same state without access', await state.isVisible());
  await p2.context().close();
 }

  // ---------- tours: every bubble and its buttons fully on screen (emulator report A1/A4) ----------
  const tourSizes = !only || only === 'tours' ? [{ width: 393, height: 851 }, { width: 360, height: 640 }, { width: 320, height: 640 }] : [];
  for (const vp of tourSizes) {
    const tag = `${vp.width}x${vp.height}`;
    const p3 = await newPage(null, vp);
    await p3.goto(base, { waitUntil: 'networkidle' });
    await p3.waitForTimeout(1200);
    const fits = await p3.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      [...document.querySelectorAll('.bottombar .nav-item, .unified-dialog')].every(el => {
        const rect = el.getBoundingClientRect();
        return rect.left >= 0 && rect.right <= innerWidth + 1;
      }));
    check(`${tag}: setup and navigation fit the viewport`, fits);
    const setup = p3.locator('.unified-dialog');
    if (await setup.count()) {
      // Emulator report A3: the level cards were cut off on the right.
      const over = await p3.evaluate(() => [...document.querySelectorAll('.unified-dialog, .unified-dialog *')].filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible').length);
      check(`${tag}: first-run setup has no horizontal overflow`, over === 0, `${over} elements`);
      await p3.locator('.unified-dialog md-filled-button').last().click();
      await p3.waitForTimeout(500);
    }
    await closeTour(p3);
    const bad = [];
    let steps = 0;
    for (const tp of TOUR_PAGES) {
      await p3.evaluate((r) => (location.hash = r), `/${tp}`);
      await p3.waitForTimeout(900);
      await closeTour(p3);
      const start = p3.getByRole('button', { name: DE.tour.start, exact: true });
      if (!(await start.count())) {
        bad.push(`${tp}: no tour button (${await hash(p3)})`);
        continue;
      }
      await start.first().click();
      for (let i = 0; i < 12; i++) {
        await p3.waitForTimeout(700); // smooth scroll + bubble placement
        const bubble = p3.locator('.tour-bubble');
        if (!(await bubble.count())) break;
        steps++;
        const off = await p3.evaluate(() => {
          const vw = innerWidth;
          const vh = innerHeight;
          const out = [];
          const b = document.querySelector('.tour-bubble');
          for (const el of [b, ...b.querySelectorAll('md-filled-button, md-text-button, md-icon-button')]) {
            const r = el.getBoundingClientRect();
            if (r.top < 0 || r.left < 0 || r.bottom > vh || r.right > vw) out.push(`${el.tagName.toLowerCase()} ${Math.round(r.left)},${Math.round(r.top)}–${Math.round(r.right)},${Math.round(r.bottom)}`);
          }
          return { out, title: b.querySelector('h3')?.textContent ?? '' };
        });
        if (off.out.length) bad.push(`${tp} step ${i + 1} "${off.title}": ${off.out.join('; ')}`);
        if (shots && off.out.length) await shot(p3, `tour-${tag}-${tp}-${i + 1}`);
        // Next/Done must be reachable by a real tap.
        const tapped = await bubble.locator('md-filled-button').click({ timeout: 3000 }).then(() => true, (e) => (bad.push(`${tp} step ${i + 1}: Next not tappable (${String(e.message).split('\n')[0]})`), false));
        if (!tapped) {
          await shot(p3, 'tap-' + tag + '-' + tp + '-' + (i + 1));
          break;
        }
      }
      if (!bad.some((x) => x.startsWith(`${tp} `)) && (await p3.locator('.tour-bubble').count())) bad.push(`${tp}: tour did not end`);
      await closeTour(p3);
    }
    check(`${tag}: every tour step (${steps} on ${TOUR_PAGES.length} pages) keeps bubble and buttons on screen`, bad.length === 0 && steps >= TOUR_PAGES.length, bad.slice(0, 6).join(' | '));
    await p3.context().close();
  }
} catch (e) {
  check('E2E run finished without an exception', false, String(e?.stack ?? e).slice(0, 600));
} finally {
  await browser.close();
  server.close();
}

const failed = results.filter((r) => !r.ok);
const errs = [...new Set(errors)];
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (errs.length) console.log(`page errors:\n  ${errs.join('\n  ')}`);
process.exit(failed.length || errs.length ? 1 : 0);
