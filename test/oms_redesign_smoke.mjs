#!/usr/bin/env node
// Smoke test for Oh My Snaps unified scaffolding UI/UX (Mobile + Desktop):
// 5 seeded samples on clean launch, 4 themes, all 6 interactive toolbar styles,
// 4-tab nav, curated 44 looks + Custom tab + borderless tabs, recessed numbered
// Fuji vernier dial, hidden bottom nav & Cancel revert, Curves SVG, single-wheel
// Wheels (LUMA), single-card HSL (48 bars / 8 swatches), Masks, Spot Heal,
// Film Lab 0-state, clean Crop, MoreSheet, ExportSheet, and Desktop 360px inspector.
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
  const css = await readFile(path.join(root, 'src/styles/oms-redesign.css'), 'utf8');
  assert(!/#d4ff4a/i.test(css), 'Prohibited #D4FF4A found in oms-redesign.css');

  // ── MOBILE (390×844) ───────────────────────────────────────────────────────
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ctx.addInitScript(() => {
    localStorage.setItem('chromasmith-tour-seen-v1', '1');
    localStorage.setItem('cs_install_seen', '1');
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));

  await page.goto(url, { waitUntil: 'load' });
  // 1. Clean launch auto-opens Gallery and seeds the 5 sample photos
  await page.waitForFunction(() => document.querySelectorAll('#mlib .cell').length === 5, null, { timeout: 30000 });
  const galCheck = await page.evaluate(() => ({
    open: document.getElementById('mlib').classList.contains('open'),
    count: document.querySelector('#mlib .oms-count')?.textContent?.trim(),
    noOverflow: document.querySelector('#mlib .top').scrollWidth <= document.querySelector('#mlib .top').clientWidth + 1,
    gridCols: getComputedStyle(document.querySelector('#mlib .grid')).gridTemplateColumns.trim().split(/\s+/).length,
  }));
  assert.equal(galCheck.open, true, 'Gallery auto-opens on clean launch');
  assert.equal(galCheck.count, '05', '5 sample photos seeded');
  assert(galCheck.noOverflow, 'Gallery top bar does not overflow at 390px');
  assert.equal(galCheck.gridCols, 3, 'Mobile Gallery uses 3-column contact sheet');

  // Open first seeded sample photo into editor
  await page.locator('#mlib .cell').first().click();
  await page.waitForFunction(() => {
    const c = document.getElementById('fx-canvas');
    return c && c.width > 0 && !document.getElementById('mlib').classList.contains('open');
  }, null, { timeout: 30000 });
  await page.waitForTimeout(450);

  // 2. Default theme & toolbar + live switching + persistence
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'liquid-glass');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.toolbar), 'bold-flat');
  await page.evaluate(() => {
    window.omsSetTheme('leica-crimson');
    window.omsSetToolbar('fuji-tactile');
  });
  assert.equal(await page.evaluate(() => localStorage.getItem('oms_ui_theme_v1')), 'leica-crimson');
  assert.equal(await page.evaluate(() => localStorage.getItem('oms_toolbar_style_v1')), 'fuji-tactile');
  await page.evaluate(() => {
    window.omsSetTheme('liquid-glass');
    window.omsSetToolbar('bold-flat');
  });

  // 3. Clean 4-tab bottom nav & retired duplicates
  const tabs = await page.evaluate(() =>
    [...document.querySelectorAll('#fx-mobile-nav [data-oms-tab]')].map((b) => ({
      tab: b.dataset.omsTab,
      hasSvg: Boolean(b.querySelector('svg')),
    })),
  );
  assert.deepEqual(tabs.map((t) => t.tab), ['looks', 'adjust', 'film', 'crop']);
  assert(tabs.every((t) => t.hasSvg));
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('fx-quicknav')).display), 'none');
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('fx-looks-workflows')).display), 'none');

  // 4. Curated Looks catalog + Custom tab + strictly borderless active tab
  await page.evaluate(() => {
    window.omsShell.setTab('looks');
    fxLookCatFilter = 'All';
    buildLookGallery();
  });
  await page.waitForTimeout(450);
  const lookCheck = await page.evaluate(() => {
    const dhKeys = [...window.__omsDehancer.keys];
    const cats = [...document.querySelectorAll('#fx-looks-cats .oms-cat-tab')].map((b) => b.dataset.lookCat);
    const allCells = [...document.querySelectorAll('#fx-looks .look-cell[data-look-key]')].map((c) =>
      c.dataset.lookKey.replace(/^p:/, ''),
    );
    const activeCat = document.querySelector('#fx-looks-cats .oms-cat-tab.on');
    const acs = activeCat ? getComputedStyle(activeCat) : null;
    return {
      dhCount: dhKeys.length,
      hasHp5: dhKeys.includes('ilford_hp5_plus_400'),
      cats,
      allCount: allCells.length,
      leaked: dhKeys.filter((k) => allCells.includes(k)),
      activeBorderStyle: acs?.borderTopStyle,
      activeShadow: acs?.boxShadow,
    };
  });
  assert.equal(lookCheck.dhCount, 12);
  assert.equal(lookCheck.hasHp5, true);
  assert(lookCheck.cats.includes('Custom'), 'Custom tab present');
  assert.deepEqual(lookCheck.leaked, []);
  assert.equal(lookCheck.allCount, 32);
  assert.equal(lookCheck.activeBorderStyle, 'none', `Expected borderless active look tab, got border ${lookCheck.activeBorderStyle}`);
  assert.equal(lookCheck.activeShadow, 'none', `Expected no box-shadow on active look tab, got ${lookCheck.activeShadow}`);

  // Custom tab surfaces Import + Save action tiles
  await page.locator('#fx-looks-cats [data-look-cat="Custom"]').click();
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => document.querySelectorAll('#fx-looks .oms-look-action-tile').length), 2, 'Custom tab shows Import and Save tiles');

  // 5. Focused Light sub-sheet: hides bottom nav, shows numbered vernier dial, Cancel reverts snapshot
  await page.evaluate(() => window.omsShell.setTab('adjust'));
  const groups = await page.evaluate(() =>
    [...document.querySelectorAll('#oms-dock .oms-adjust-btn')].map((b) => b.dataset.omsGroup),
  );
  assert.deepEqual(groups, ['light', 'curves', 'color', 'hsl', 'wheels', 'detail', 'local', 'retouch']);

  const expBefore = Number(await page.evaluate(() => document.getElementById('sl-adj-exp').value));
  await page.evaluate(() => window.omsShell.openAdjustGroup('light'));
  await page.waitForTimeout(200);
  const subCheck = await page.evaluate(() => ({
    navDisplay: getComputedStyle(document.getElementById('fx-mobile-nav')).display,
    hasDone: Boolean(document.querySelector('#oms-dock .oms-footer-done')),
    hasCancel: Boolean(document.querySelector('#oms-dock .oms-footer-cancel')),
    tickNums: document.querySelectorAll('#oms-dock .oms-vt-num').length,
    dialH: document.querySelector('#oms-dock .oms-vernier-track').getBoundingClientRect().height,
  }));
  assert.equal(subCheck.navDisplay, 'none', 'Bottom nav hides during focused sub-sheet');
  assert(subCheck.hasDone && subCheck.hasCancel, 'Focused footer has Cancel & Done pill');
  assert(subCheck.tickNums >= 5, `Numbered vernier scale should show numeric labels, got ${subCheck.tickNums}`);
  assert(subCheck.dialH <= 42, `Compact vernier height <= 42px, got ${subCheck.dialH}px`);

  const trackBox = await page.locator('#oms-dock .oms-vernier-track').boundingBox();
  await page.mouse.move(trackBox.x + trackBox.width * 0.25, trackBox.y + trackBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(trackBox.x + trackBox.width * 0.25 + 60, trackBox.y + trackBox.height / 2, { steps: 4 });
  assert.equal(await page.evaluate(() => document.documentElement.dataset.scrubbing), 'true');
  await page.mouse.up();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.scrubbing), undefined);
  assert(Number(await page.evaluate(() => document.getElementById('sl-adj-exp').value)) > expBefore);

  await page.locator('#oms-dock .oms-footer-cancel').click();
  await page.waitForTimeout(150);
  assert.equal(Number(await page.evaluate(() => document.getElementById('sl-adj-exp').value)), expBefore, 'Cancel restores snapshot');

  // 6. Curves SVG sub-sheet
  await page.evaluate(() => window.omsShell.openAdjustGroup('curves'));
  await page.waitForTimeout(150);
  const curveCheck = await page.evaluate(() => ({
    chs: document.querySelectorAll('#oms-dock .oms-curve-ch').length,
    presets: document.querySelectorAll('#oms-dock .oms-curve-preset').length,
    hasSvg: Boolean(document.querySelector('#oms-dock .oms-curve-svg path[d]')),
  }));
  assert.equal(curveCheck.chs, 4);
  assert.equal(curveCheck.presets, 4);
  assert(curveCheck.hasSvg, 'Curves interactive SVG path rendered');
  await page.locator('#oms-dock .oms-footer-cancel').click();

  // 7. Single-wheel Wheels sub-sheet
  await page.evaluate(() => window.omsShell.openAdjustGroup('wheels'));
  await page.waitForTimeout(150);
  const wheelCheck = await page.evaluate(() => ({
    tabs: [...document.querySelectorAll('#oms-dock .oms-wheel-tabs button')].map((b) => b.textContent.trim()),
    canvas: Boolean(document.querySelector('#oms-dock .oms-wheel-canvas')),
    inset: document.querySelector('#oms-dock .oms-vernier-inset-label')?.textContent?.trim(),
  }));
  assert.deepEqual(wheelCheck.tabs, ['Shadows', 'Midtones', 'Highlights']);
  assert(wheelCheck.canvas, 'Single HSV wheel canvas rendered');
  assert.equal(wheelCheck.inset, 'LUMA', 'LUMA inset label shown');

  // 8. Single-card Unified HSL sub-sheet
  await page.evaluate(() => window.omsShell.openAdjustGroup('hsl'));
  await page.waitForTimeout(200);
  const hslCheck = await page.evaluate(() => ({
    card: Boolean(document.querySelector('#oms-dock .oms-hsl-card')),
    bars: document.querySelectorAll('#oms-dock .oms-hsl-bars > span:not(.oms-hsl-needle)').length,
    swatches: document.querySelectorAll('#oms-dock .oms-hsl-sw').length,
    eye: Boolean(document.querySelector('#oms-dock .oms-hsl-eye')),
    params: [...document.querySelectorAll('#oms-dock .oms-param-btn')].map((b) => b.dataset.paramKey),
  }));
  assert(hslCheck.card && hslCheck.eye);
  assert.equal(hslCheck.bars, 48, '48-bar hue spectrum histogram rendered');
  assert.equal(hslCheck.swatches, 8, '8 color swatches rendered inside card');
  assert.deepEqual(hslCheck.params, ['hue', 'sat', 'lum', 'range']);

  // 9. Masks & Spot Heal sub-sheets
  await page.evaluate(() => window.omsShell.openAdjustGroup('local'));
  await page.waitForTimeout(150);
  assert(await page.evaluate(() => document.querySelectorAll('#oms-dock .oms-mask-add-btn').length === 3));
  assert(await page.evaluate(() => document.querySelectorAll('#oms-dock .oms-param-btn').length === 5));
  await page.locator('#oms-dock .oms-footer-cancel').click();

  await page.evaluate(() => window.omsShell.openAdjustGroup('retouch'));
  await page.waitForTimeout(150);
  const healInsets = await page.evaluate(() =>
    [...document.querySelectorAll('#oms-dock .oms-vernier-inset-label')].map((el) => el.textContent.trim()),
  );
  assert.deepEqual(healInsets, ['SIZE', 'FEATHER']);
  await page.locator('#oms-dock .oms-footer-cancel').click();

  // 10. Film Lab off-state accuracy
  await page.evaluate(() => {
    document.getElementById('tg-grain')?.classList.remove('on');
    document.getElementById('tg-hal')?.classList.remove('on');
    document.getElementById('tg-bloom')?.classList.remove('on');
    window.omsShell.setTab('film');
  });
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => document.querySelector('#oms-dock .oms-vernier-val')?.textContent?.trim()), '0');

  // 11. Clean Crop (no Straighten/Skew)
  await page.evaluate(() => window.omsShell.setTab('crop'));
  const cropText = await page.evaluate(() => document.getElementById('oms-dock').textContent);
  assert(cropText.includes('Rotate') && cropText.includes('Flip H') && cropText.includes('Flip V'));
  assert(!/straighten|skew/i.test(cropText));

  // 12. Theme/Toolbar Showcase Modal: 4 themes + ALL 6 interactive toolbar previews
  await page.evaluate(() => window.omsOpenThemeModal());
  assert.equal(await page.evaluate(() => document.querySelectorAll('.oms-theme-card').length), 4);
  assert.deepEqual(
    await page.evaluate(() => [...document.querySelectorAll('.oms-tb-preview')].map((el) => el.dataset.previewToolbar)),
    ['bold-flat', 'swiss-type', 'fuji-tactile', 'liquid-capsule', 'expanding-pill', 'pure-minimal'],
  );
  await page.locator('.oms-tb-preview[data-preview-toolbar="expanding-pill"] [data-preview-tab="film"]').click();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.toolbar), 'expanding-pill');
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.omsSetToolbar('bold-flat'));

  // 13. Unified MoreSheet & ExportSheet modals
  await page.evaluate(() => window.omsOpenMoreSheet());
  assert(await page.evaluate(() => Boolean(document.querySelector('.oms-more-ov .oms-exif-block'))));
  await page.locator('.oms-more-ov [data-close]').click();

  await page.evaluate(() => window.omsOpenExportSheet());
  assert.equal(await page.evaluate(() => document.querySelectorAll('.oms-export-ov [data-exp-size]').length), 3);
  assert.equal(await page.evaluate(() => document.querySelectorAll('.oms-export-ov [data-exp-fmt]').length), 3);
  await page.locator('.oms-export-ov [data-close]').click();

  assert.deepEqual(errs, [], `Mobile page errors: ${errs.join('; ')}`);
  await ctx.close();

  // ── DESKTOP (1280×800) ─────────────────────────────────────────────────────
  const dCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await dCtx.addInitScript(() => {
    localStorage.setItem('chromasmith-tour-seen-v1', '1');
    localStorage.setItem('cs_install_seen', '1');
  });
  const dPage = await dCtx.newPage();
  const dErrs = [];
  dPage.on('pageerror', (e) => dErrs.push(String(e)));

  await dPage.goto(url, { waitUntil: 'load' });
  await dPage.waitForFunction(() => document.querySelectorAll('#mlib .cell').length === 5, null, { timeout: 30000 });
  const dGalCols = await dPage.evaluate(() =>
    getComputedStyle(document.querySelector('#mlib .grid')).gridTemplateColumns.trim().split(/\s+/).length,
  );
  assert(dGalCols >= 5, `Desktop Gallery should have 5+ columns, got ${dGalCols}`);

  await dPage.locator('#mlib .cell').first().click();
  await dPage.waitForFunction(() => {
    const c = document.getElementById('fx-canvas');
    return c && c.width > 0 && !document.getElementById('mlib').classList.contains('open');
  }, null, { timeout: 30000 });
  await dPage.waitForTimeout(450);

  const dCheck = await dPage.evaluate(() => {
    const panel = document.querySelector('.fx-panel');
    return {
      unified: document.body.classList.contains('oms-unified'),
      hasDeskBar: Boolean(document.getElementById('oms-desk-unified-bar')),
      hasDeskNav: Boolean(document.getElementById('oms-desk-nav')),
      panelW: panel ? Math.round(panel.getBoundingClientRect().width) : 0,
      looksCols: getComputedStyle(document.getElementById('fx-looks')).gridTemplateColumns.trim().split(/\s+/).length,
    };
  });
  assert(dCheck.unified && dCheck.hasDeskBar && dCheck.hasDeskNav, 'Desktop unified shell active');
  assert.equal(dCheck.panelW, 360, `Desktop right inspector width should be 360px, got ${dCheck.panelW}px`);
  assert.equal(dCheck.looksCols, 3, `Desktop Looks grid should be 3 columns, got ${dCheck.looksCols}`);

  await dPage.evaluate(() => window.omsShell.setTab('adjust'));
  await dPage.waitForTimeout(150);
  const adjCols = await dPage.evaluate(() =>
    getComputedStyle(document.querySelector('#oms-dock .oms-adjust-groups')).gridTemplateColumns.trim().split(/\s+/).length,
  );
  assert.equal(adjCols, 2, `Desktop Adjust groups should be 2-column grid, got ${adjCols}`);

  assert.deepEqual(dErrs, [], `Desktop page errors: ${dErrs.join('; ')}`);
  await dCtx.close();

  console.log('PASS oms unified smoke test: 5 seeded samples, 4 themes, 6 toolbars, Custom tab, vernier, Curves, Wheels(1), HSL(48/8), Masks, Heal, Film Lab, Crop, More, Export, Desktop 360px inspector');
} finally {
  await browser.close();
  server.close();
}
