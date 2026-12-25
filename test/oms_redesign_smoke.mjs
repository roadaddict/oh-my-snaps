#!/usr/bin/env node
// Smoke test for Oh My Snaps curated UI/UX redesign invariants:
// 4 darkroom themes, 3 distinct toolbar styles with accurate previews, 4-tab nav,
// curated zero-duplicate Looks (12 calibrated Dehancer + 32 Fujifilm/Print&Cine/B&W),
// hidden mobile #fx-looks-workflows, Film Lab off-state 0 readouts, vernier scrub-fade,
// clean Crop, unified HSL, and 3-column borderless mobile Gallery contact sheet.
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

  // 1. Default theme & toolbar + live switching + persistence + retired style fallback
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

  // 2. Clean 4-tab bottom nav & retired duplicate quicknav + mobile workflows hidden
  const tabs = await page.evaluate(() =>
    [...document.querySelectorAll('#fx-mobile-nav [data-oms-tab]')].map((b) => ({
      tab: b.dataset.omsTab,
      hasSvg: Boolean(b.querySelector('svg')),
    })),
  );
  assert.deepEqual(tabs.map((t) => t.tab), ['looks', 'adjust', 'film', 'crop']);
  assert(tabs.every((t) => t.hasSvg), 'Every root tab has an SVG icon');
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('fx-quicknav')).display), 'none');
  const wf = await page.evaluate(() => {
    const el = document.getElementById('fx-looks-workflows');
    return el ? getComputedStyle(el).display : 'none';
  });
  assert.equal(wf, 'none', '#fx-looks-workflows hidden on mobile');

  // 3. Curated Looks catalog: Dehancer 12 (all calibrated incl. ilford_hp5_plus_400) + 32 curated
  await page.evaluate(() => {
    window.omsShell.setTab('looks');
    fxLookCatFilter = 'All';
    buildLookGallery();
  });
  await page.waitForTimeout(400);
  const lookCheck = await page.evaluate(() => {
    const dhKeys = [...window.__omsDehancer.keys];
    const cats = [...document.querySelectorAll('#fx-looks-cats .oms-cat-tab')].map((b) => b.dataset.lookCat);
    const allCells = [...document.querySelectorAll('#fx-looks .look-cell[data-look-key]')].map((c) =>
      c.dataset.lookKey.replace(/^p:/, ''),
    );
    const leaked = dhKeys.filter((k) => allCells.includes(k));
    const hasHp5 = dhKeys.includes('ilford_hp5_plus_400');
    const favTab = document.querySelector('#fx-looks-cats [data-look-cat="Favourites"]');
    return {
      dhCount: dhKeys.length,
      hasHp5,
      cats,
      allCount: allCells.length,
      leaked,
      favText: favTab?.textContent?.trim() ?? null,
      favHasSvg: Boolean(favTab?.querySelector('svg')),
    };
  });
  assert.equal(lookCheck.dhCount, 12, '12 Dehancer stocks defined');
  assert.equal(lookCheck.hasHp5, true, 'Dehancer 12 includes calibrated ilford_hp5_plus_400');
  assert.deepEqual(lookCheck.leaked, [], 'All tab excludes Dehancer keys');
  assert.equal(lookCheck.allCount, 32, `All tab shows 32 curated non-Dehancer looks, got ${lookCheck.allCount}`);
  for (const req of ['All', 'Dehancer', 'Fujifilm', 'Print & Cine', 'B&W']) {
    assert(lookCheck.cats.includes(req), `Missing curated category tab: ${req}`);
  }
  assert(!lookCheck.cats.includes('Spektrafilm') && !lookCheck.cats.includes('Niche'), 'Raw duplicate categories hidden');
  if (lookCheck.favText !== null) {
    assert.equal(lookCheck.favText, '', 'Favourites tab is icon-only');
    assert.equal(lookCheck.favHasSvg, true, 'Favourites tab renders heart SVG');
  }

  await page.evaluate(() => {
    document.querySelector('#fx-looks-cats [data-look-cat="Dehancer"]').click();
  });
  await page.waitForTimeout(300);
  const dhRendered = await page.evaluate(() => document.querySelectorAll('#fx-looks .look-cell[data-look-key]').length);
  assert.equal(dhRendered, 12, 'Dehancer tab renders all 12 stocks');

  // 4. Adjust 8-group strip + Light sub-sheet + vernier scrub-fade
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

  const trackBox = await page.locator('#oms-dock .oms-vernier-track').boundingBox();
  await page.mouse.move(trackBox.x + trackBox.width / 2, trackBox.y + trackBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(trackBox.x + trackBox.width / 2 + 50, trackBox.y + trackBox.height / 2, { steps: 4 });
  assert.equal(await page.evaluate(() => document.documentElement.dataset.scrubbing), 'true');
  await page.mouse.up();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.scrubbing), undefined);
  assert(Number(await page.evaluate(() => document.getElementById('sl-adj-exp').value)) > 0);

  // 5. Film Lab off-state accuracy (shows 0 when disabled, enables #tg-grain when scrubbed > 0)
  await page.evaluate(() => {
    document.getElementById('tg-grain')?.classList.remove('on');
    document.getElementById('tg-hal')?.classList.remove('on');
    document.getElementById('tg-bloom')?.classList.remove('on');
    window.omsShell.setTab('film');
  });
  await page.waitForTimeout(150);
  const filmOffCheck = await page.evaluate(() => {
    const valText = document.querySelector('#oms-dock .oms-vernier-val')?.textContent?.trim();
    const modBadges = [...document.querySelectorAll('#oms-dock .oms-param-btn.is-mod')].map((b) => b.dataset.paramKey);
    const prints = [...document.querySelectorAll('#oms-dock .oms-film-top .oms-cat-tab')].map((b) => b.textContent.trim());
    return { valText, modBadges, prints };
  });
  assert.equal(filmOffCheck.valText, '0', `Disabled Grain must read 0, got ${filmOffCheck.valText}`);
  assert(!filmOffCheck.modBadges.includes('grain') && !filmOffCheck.modBadges.includes('hal') && !filmOffCheck.modBadges.includes('bloom'), 'Disabled Film Lab stages must not show false active badges');
  assert.deepEqual(filmOffCheck.prints, ['Auto', 'Kodak Print', 'Fuji Print']);

  const filmTrack = await page.locator('#oms-dock .oms-vernier-track').boundingBox();
  await page.mouse.move(filmTrack.x + filmTrack.width / 2, filmTrack.y + filmTrack.height / 2);
  await page.mouse.down();
  await page.mouse.move(filmTrack.x + filmTrack.width / 2 + 40, filmTrack.y + filmTrack.height / 2, { steps: 4 });
  await page.mouse.up();
  assert.equal(await page.evaluate(() => document.getElementById('tg-grain').classList.contains('on')), true, 'Scrubbing Grain > 0 enables #tg-grain');

  // 6. Crop tab (clean: no Straighten or Skew controls in dock)
  await page.evaluate(() => window.omsShell.setTab('crop'));
  const cropText = await page.evaluate(() => document.getElementById('oms-dock').textContent);
  assert(cropText.includes('Rotate') && cropText.includes('Flip H') && cropText.includes('Flip V'));
  assert(!/straighten|skew/i.test(cropText));

  // 7. Unified HSL + Point Color bar
  await page.evaluate(() => window.omsShell.openAdjustGroup('hsl'));
  await page.waitForTimeout(200);
  const hslCheck = await page.evaluate(() => ({
    hist: Boolean(document.getElementById('hsl-hist')),
    eye: Boolean(document.querySelector('.oms-hsl-eye')),
    chips: Boolean(document.getElementById('hsl-chips')),
    unified: Boolean(document.getElementById('oms-hsl-unified')),
  }));
  assert(hslCheck.hist && hslCheck.eye && hslCheck.chips && hslCheck.unified);

  // 8. Theme/Toolbar Showcase Modal: 4 themes + 3 curated distinct toolbar previews
  await page.evaluate(() => window.omsOpenThemeModal());
  assert.equal(await page.evaluate(() => document.querySelectorAll('.oms-theme-card').length), 4);
  const tbPreviews = await page.evaluate(() =>
    [...document.querySelectorAll('.oms-tb-preview')].map((el) => el.dataset.previewToolbar),
  );
  assert.deepEqual(tbPreviews, ['bold-flat', 'fuji-tactile', 'pure-minimal']);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.querySelector('.oms-theme-modal-ov')), null);

  // 9. Gallery header & 3-column contact sheet on 390px phone
  await page.evaluate(() => MobileLibrary.open());
  await page.waitForTimeout(300);
  const galCheck = await page.evaluate(() => {
    const gridCols = getComputedStyle(document.querySelector('#mlib .grid')).gridTemplateColumns.trim().split(/\s+/).length;
    return {
      count: document.querySelector('#mlib .oms-count')?.textContent?.trim(),
      favBtn: Boolean(document.querySelector('#mlib [data-a="favtoggle"]')),
      themeBtn: Boolean(document.querySelector('#mlib [data-a="theme"]')),
      noOverflow: document.querySelector('#mlib .top').scrollWidth <= document.querySelector('#mlib .top').clientWidth + 1,
      gridCols,
    };
  });
  assert(/^\d{2}$/.test(galCheck.count || ''), `Gallery count formatted as 2-digit mono: ${galCheck.count}`);
  assert(galCheck.favBtn && galCheck.themeBtn);
  assert(galCheck.noOverflow);
  assert.equal(galCheck.gridCols, 3, `Expected 3-column Gallery grid on 390px phone, got ${galCheck.gridCols}`);

  assert.deepEqual(errs, [], 'No page errors');
  console.log('PASS oms curated smoke test: themes(4), toolbars(3 distinct), Dehancer(12 calibrated), curated(32), Film Lab off-state 0, clean Crop, unified HSL, 3-col Gallery');
} finally {
  await browser.close();
  server.close();
}
