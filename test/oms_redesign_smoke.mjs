#!/usr/bin/env node
// Smoke test for Oh My Snaps UI/UX redesign invariants (themes, toolbars, 4-tab nav,
// Dehancer isolation, scrub-fade, vernier dial, unified HSL, Film Lab, clean Crop, Gallery).
const { chromium } = await import(process.env.CHROMASMITH_PLAYWRIGHT_MODULE || 'playwright');
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { resolveWebRoot } from './lib/web-root.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const webRoot = resolveWebRoot(root);
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.bin': 'application/octet-stream',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

const server = createServer(async (req, res) => {
  try {
    const clean = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    const f = path.resolve(webRoot, '.' + (clean === '/' ? '/index.html' : clean));
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
    res.setHeader('Content-Type', mime[path.extname(f)] || 'application/octet-stream');
    res.end(await readFile(f));
  } catch {
    res.writeHead(404).end();
  }
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/index.html`;

const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
  args: ['--use-gl=swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader'],
});

try {
  // Verify zero prohibited #D4FF4A in redesign CSS
  const css = await readFile(path.join(root, 'src/styles/oms-redesign.css'), 'utf8');
  assert(!/#d4ff4a/i.test(css), 'Prohibited #D4FF4A found in oms-redesign.css');

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ctx.addInitScript(() => {
    localStorage.setItem('chromasmith-tour-seen-v1', '1');
    localStorage.setItem('cs_install_seen', '1');
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));

  await page.goto(url, { waitUntil: 'load' });
  await page.setInputFiles('#in-fx-img', path.join(root, 'test/fixtures/gradient.png'));
  await page.waitForFunction(() => {
    const c = document.getElementById('fx-canvas');
    return c && c.width > 0;
  }, null, { timeout: 30000 });
  await page.waitForTimeout(500);

  // 1. Default theme & toolbar + live switching + persistence
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'liquid-glass');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.toolbar), 'bold-flat');
  await page.evaluate(() => {
    window.omsSetTheme('leica-crimson');
    window.omsSetToolbar('fuji-tactile');
  });
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'leica-crimson');
  assert.equal(await page.evaluate(() => localStorage.getItem('oms_ui_theme_v1')), 'leica-crimson');
  assert.equal(await page.evaluate(() => localStorage.getItem('oms_toolbar_style_v1')), 'fuji-tactile');
  await page.evaluate(() => {
    window.omsSetTheme('liquid-glass');
    window.omsSetToolbar('bold-flat');
  });

  // 2. Clean 4-tab bottom nav & retired duplicate quicknav
  const tabs = await page.evaluate(() =>
    [...document.querySelectorAll('#fx-mobile-nav [data-oms-tab]')].map((b) => ({
      tab: b.dataset.omsTab,
      text: b.textContent.trim(),
      hasSvg: Boolean(b.querySelector('svg')),
    })),
  );
  assert.deepEqual(tabs.map((t) => t.tab), ['looks', 'adjust', 'film', 'crop']);
  assert(tabs.every((t) => t.hasSvg), 'Every root tab has an SVG icon');
  assert.equal(
    await page.evaluate(() => getComputedStyle(document.getElementById('fx-quicknav')).display),
    'none',
    '#fx-quicknav must be hidden on mobile',
  );

  // 3. Dehancer isolation in Looks tab
  await page.evaluate(() => {
    window.omsShell.setTab('looks');
    fxLookCatFilter = 'All';
    buildLookGallery();
  });
  await page.waitForTimeout(400);
  const dehancerCheck = await page.evaluate(() => {
    const dhKeys = [...window.__omsDehancer.keys];
    const allCells = [...document.querySelectorAll('#fx-looks .look-cell[data-look-key]')].map((c) =>
      c.dataset.lookKey.replace(/^p:/, ''),
    );
    const leaked = dhKeys.filter((k) => allCells.includes(k));
    const hasDehancerTab = Boolean(document.querySelector('#fx-looks-cats [data-look-cat="Dehancer"]'));
    const favTab = document.querySelector('#fx-looks-cats [data-look-cat="Favourites"]');
    return { dhCount: dhKeys.length, leaked, hasDehancerTab, favText: favTab?.textContent?.trim() ?? null, favHasSvg: Boolean(favTab?.querySelector('svg')) };
  });
  assert.equal(dehancerCheck.dhCount, 12, '12 Dehancer stocks defined');
  assert.equal(dehancerCheck.hasDehancerTab, true, 'Dehancer tab present');
  assert.deepEqual(dehancerCheck.leaked, [], 'All tab excludes Dehancer keys');
  if (dehancerCheck.favText !== null) {
    assert.equal(dehancerCheck.favText, '', 'Favourites tab is icon-only');
    assert.equal(dehancerCheck.favHasSvg, true, 'Favourites tab renders heart SVG');
  }

  await page.evaluate(() => {
    document.querySelector('#fx-looks-cats [data-look-cat="Dehancer"]').click();
  });
  await page.waitForTimeout(300);
  const dhRendered = await page.evaluate(() => document.querySelectorAll('#fx-looks .look-cell[data-look-key]').length);
  assert.equal(dhRendered, 12, 'Dehancer tab renders all 12 stocks');

  // 4. Adjust 8-group strip + focused Light sub-sheet + floating corner pills + vernier scrub-fade
  await page.evaluate(() => window.omsShell.setTab('adjust'));
  const groups = await page.evaluate(() =>
    [...document.querySelectorAll('#oms-dock .oms-adjust-btn')].map((b) => b.dataset.omsGroup),
  );
  assert.deepEqual(groups, ['light', 'curves', 'color', 'hsl', 'wheels', 'detail', 'local', 'retouch']);

  await page.evaluate(() => window.omsShell.openAdjustGroup('light'));
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => document.body.classList.contains('oms-subsheet-open')), true);
  assert.equal(await page.evaluate(() => document.getElementById('oms-float-controls').hidden), false);
  const dialH = await page.evaluate(() => document.querySelector('#oms-dock .oms-vernier-track').getBoundingClientRect().height);
  assert(dialH <= 36, `Expected slim vernier dial <= 36px, got ${dialH}px`);

  // Scrubbing sets data-scrubbing="true" and updates underlying #sl-adj-exp
  const trackBox = await page.locator('#oms-dock .oms-vernier-track').boundingBox();
  await page.mouse.move(trackBox.x + trackBox.width / 2, trackBox.y + trackBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(trackBox.x + trackBox.width / 2 + 50, trackBox.y + trackBox.height / 2, { steps: 4 });
  assert.equal(await page.evaluate(() => document.documentElement.dataset.scrubbing), 'true', 'data-scrubbing active during drag');
  await page.mouse.up();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.scrubbing), undefined, 'data-scrubbing cleared on release');
  assert(Number(await page.evaluate(() => document.getElementById('sl-adj-exp').value)) > 0, 'Vernier dial drives #sl-adj-exp');

  // 5. Film Lab tab
  await page.evaluate(() => window.omsShell.setTab('film'));
  const filmCount = await page.evaluate(() => document.querySelectorAll('#oms-dock .oms-param-btn').length);
  assert(filmCount >= 8, `Film Lab should have >= 8 chemistry params, got ${filmCount}`);

  // 6. Crop tab (clean: no Straighten or Skew controls in dock)
  await page.evaluate(() => window.omsShell.setTab('crop'));
  const cropText = await page.evaluate(() => document.getElementById('oms-dock').textContent);
  assert(cropText.includes('Rotate') && cropText.includes('Flip H') && cropText.includes('Flip V'));
  assert(!/straighten|skew/i.test(cropText), 'Straighten & Skew must be excluded from Crop UI');

  // 7. Unified HSL + Point Color bar
  await page.evaluate(() => window.omsShell.openAdjustGroup('hsl'));
  await page.waitForTimeout(200);
  const hslCheck = await page.evaluate(() => ({
    hist: Boolean(document.getElementById('hsl-hist')),
    eye: Boolean(document.querySelector('.oms-hsl-eye')),
    chips: Boolean(document.getElementById('hsl-chips')),
    unified: Boolean(document.getElementById('oms-hsl-unified')),
  }));
  assert(hslCheck.hist && hslCheck.eye && hslCheck.chips && hslCheck.unified, 'Unified HSL + Point Color diagram present');

  // 8. Theme/Toolbar Showcase Modal opens and closes cleanly
  await page.evaluate(() => window.omsOpenThemeModal());
  assert.equal(await page.evaluate(() => document.querySelectorAll('.oms-theme-card').length), 4);
  assert.equal(await page.evaluate(() => document.querySelectorAll('.oms-tb-card').length), 6);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.querySelector('.oms-theme-modal-ov')), null);

  // 9. Gallery header invariants
  await page.evaluate(() => MobileLibrary.open());
  await page.waitForTimeout(300);
  const galCheck = await page.evaluate(() => ({
    count: document.querySelector('#mlib .oms-count')?.textContent?.trim(),
    favBtn: Boolean(document.querySelector('#mlib [data-a="favtoggle"]')),
    themeBtn: Boolean(document.querySelector('#mlib [data-a="theme"]')),
    noOverflow: document.querySelector('#mlib .top').scrollWidth <= document.querySelector('#mlib .top').clientWidth + 1,
  }));
  assert(/^\d{2}$/.test(galCheck.count || ''), `Gallery count formatted as 2-digit mono: ${galCheck.count}`);
  assert(galCheck.favBtn && galCheck.themeBtn, 'Gallery has icon-only Heart fav & Palette style buttons');
  assert(galCheck.noOverflow, 'Gallery header does not overflow on 390px phone');

  assert.deepEqual(errs, [], 'No page errors');
  console.log('PASS oms redesign smoke test: themes(4), toolbars(6), 4-tab nav, Dehancer(12) isolated, vernier scrub-fade, Film Lab, clean Crop, unified HSL, Gallery');
} finally {
  await browser.close();
  server.close();
}
