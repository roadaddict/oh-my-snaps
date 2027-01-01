import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE = process.env.OMS_URL || 'http://127.0.0.1:8080/';
const SHOT_DIR = process.env.OMS_SHOTS || '';
const PHASE = (process.env.OMS_PHASE || 'all').toLowerCase();

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(SHOT_DIR, name), animations: 'disabled', timeout: 45000 });
}

function walkFiles(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(p));
    else out.push(p);
  }
  return out;
}

async function sampleCanvasPatch(page, nx = 0.5, ny = 0.5) {
  return page.evaluate(({ x, y }) => {
    const src = document.querySelector('.oms-stage-canvas');
    if (!src || !src.width || !src.height) return null;
    const tmp = document.createElement('canvas');
    tmp.width = 16;
    tmp.height = 16;
    const ctx = tmp.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    const sx = Math.max(0, Math.min(src.width - 16, Math.floor(src.width * x) - 8));
    const sy = Math.max(0, Math.min(src.height - 16, Math.floor(src.height * y) - 8));
    ctx.drawImage(src, sx, sy, 16, 16, 0, 0, 16, 16);
    return Array.from(ctx.getImageData(0, 0, 16, 16).data);
  }, { x: nx, y: ny });
}

function meanAbsDelta(a, b) {
  if (!a || !b || a.length !== b.length) return -1;
  let s = 0;
  let n = 0;
  for (let i = 0; i < a.length; i += 4) {
    s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    n += 3;
  }
  return s / Math.max(1, n);
}

function meanLuma(patch) {
  if (!patch || !patch.length) return 0;
  let s = 0;
  let n = 0;
  for (let i = 0; i < patch.length; i += 4) {
    s += 0.2126 * patch[i] + 0.7152 * patch[i + 1] + 0.0722 * patch[i + 2];
    n += 1;
  }
  return s / Math.max(1, n);
}

async function dragVerticalDrum(page, selector, dy) {
  const box = await page.locator(`${selector} .oms-vdrum-track`).boundingBox();
  assert.ok(box, `Vertical drum track missing for ${selector}`);
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.5;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx, cy + dy, { steps: 6 });
  const scrubbing = await page.evaluate(() => document.documentElement.dataset.scrubbing);
  assert.equal(scrubbing, 'true', `Expected data-scrubbing="true" while dragging ${selector}`);
  await page.mouse.up();
  await page.waitForTimeout(180);
}

async function dragHorizontalWheel(page, selector, dx) {
  const box = await page.locator(`${selector} .oms-hwheel-track`).boundingBox();
  assert.ok(box, `Horizontal wheel track missing for ${selector}`);
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.5;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + dx, cy, { steps: 6 });
  const scrubbing = await page.evaluate(() => document.documentElement.dataset.scrubbing);
  assert.equal(scrubbing, 'true', `Expected data-scrubbing="true" while dragging ${selector}`);
  await page.mouse.up();
  await page.waitForTimeout(180);
}

async function dragPad(page, selector, rx, ry) {
  const box = await page.locator(selector).boundingBox();
  assert.ok(box, `2D pad missing for ${selector}`);
  const sx = box.x + box.width * 0.5;
  const sy = box.y + box.height * 0.5;
  const tx = box.x + box.width * rx;
  const ty = box.y + box.height * ry;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(tx, ty, { steps: 6 });
  const scrubbing = await page.evaluate(() => document.documentElement.dataset.scrubbing);
  assert.equal(scrubbing, 'true', `Expected data-scrubbing="true" while dragging ${selector}`);
  await page.mouse.up();
  await page.waitForTimeout(180);
}

async function run() {
  // Static guards: zero #D4FF4A and zero chromasmith in src/, index.html, dist/
  const textTargets = [
    ...walkFiles('src').filter((p) => /\.(ts|js|css|json)$/.test(p)),
    'index.html',
    'dist/index.html',
    ...fs.readdirSync('dist/assets').filter((f) => f.endsWith('.css')).map((f) => path.join('dist/assets', f)),
  ];
  for (const file of textTargets) {
    const content = fs.readFileSync(file, 'utf8');
    assert.ok(!/#d4ff4a/i.test(content), `Found forbidden neon lime #D4FF4A in ${file}`);
    assert.ok(!/chromasmith/i.test(content), `Found leftover chromasmith string in ${file}`);
  }
  const htmlSize = fs.statSync('dist/index.html').size;
  assert.ok(htmlSize < 4096, `dist/index.html should be tiny (<4KB), got ${htmlSize} bytes`);

  const browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
  });

  try {
    if (PHASE === 'all' || PHASE === 'mobile') {
    // ── Mobile 390×844 Full Revamped UI Flow ────────────────────────────────
    const mCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const mp = await mCtx.newPage();
    const mErrors = [];
    mp.on('pageerror', (e) => mErrors.push('PAGE: ' + e.message));
    mp.on('console', (m) => { if (m.type() === 'error') mErrors.push('CON: ' + m.text()); });
    mp.on('response', (r) => { if (r.status() >= 400) mErrors.push(`HTTP ${r.status()}: ${r.url()}`); });

    await mp.goto(BASE, { waitUntil: 'domcontentloaded' });
    await mp.waitForSelector('.oms-gal-tile', { timeout: 15000 });
    await mp.evaluate(() => document.fonts.ready);
    await mp.waitForTimeout(450);

    // Self-hosted Syne font loaded
    const hasSyne = await mp.evaluate(() =>
      Array.from(document.fonts).some((f) => f.family.replace(/['"]/g, '') === 'Syne' && f.status === 'loaded'),
    );
    assert.equal(hasSyne, true, 'Self-hosted Syne font should be loaded');
    assert.equal(await mp.locator('.oms-gal-tile').count(), 5, 'Expected 5 seeded sample photos');
    const galAmbient = await mp.evaluate(() => {
      const el = document.querySelector('.oms-gal-ambient');
      if (!el) return null;
      const before = getComputedStyle(el, '::before');
      return {
        pointerEvents: getComputedStyle(el).pointerEvents,
        animationName: before.animationName,
        bgImg: before.backgroundImage,
      };
    });
    assert.ok(galAmbient, 'Expected .oms-gal-ambient layer in Gallery');
    assert.equal(galAmbient.pointerEvents, 'none', 'Gallery ambient layer must not capture pointer events');
    assert.equal(galAmbient.animationName, 'oms-gal-breath-a', `Expected oms-gal-breath-a animation on Gallery ambient ::before, got "${galAmbient.animationName}"`);
    assert.ok(galAmbient.bgImg.includes('radial-gradient'), `Expected radial-gradient glow on Gallery ambient ::before, got "${galAmbient.bgImg}"`);
    assert.equal(await mp.locator('.oms-gal-add').count(), 0, 'Old dark slot-1 .oms-gal-add tile must be removed');
    // Minimal Gallery header (Styles only; Favs & Select moved to bottom 3-key console)
    assert.equal(await mp.locator('.oms-gal-header [data-ga="styles"]').count(), 1, 'Expected Styles button in Gallery header');
    assert.equal(await mp.locator('.oms-gal-header [data-ga="fav"]').count(), 0, 'Favs must be moved out of Gallery header');
    assert.equal(await mp.locator('.oms-gal-header [data-ga="select"]').count(), 0, 'Select must be moved out of Gallery header');

    const mConsole = await mp.evaluate(() => {
      const gal = document.querySelector('.oms-gallery');
      const dock = document.querySelector('.oms-gal-dock');
      const fav = dock?.querySelector('[data-ga="fav"].oms-gal-sunken-key');
      const add = dock?.querySelector('.oms-gal-add-key');
      const sel = dock?.querySelector('[data-ga="select"].oms-gal-sunken-key');
      if (!gal || !dock || !fav || !add || !sel) return null;
      const ds = getComputedStyle(dock);
      const fs = getComputedStyle(fav);
      const as = getComputedStyle(add);
      const ss = getComputedStyle(sel);
      return {
        position: ds.position,
        insideGallery: gal.contains(dock),
        bottom: dock.getBoundingClientRect().bottom,
        dockBg: ds.backgroundColor,
        dockBackdrop: ds.backdropFilter,
        favRadius: fs.borderRadius,
        favShadow: fs.boxShadow,
        addRadius: as.borderRadius,
        addBackdrop: as.backdropFilter,
        addBgImg: as.backgroundImage,
        selRadius: ss.borderRadius,
      };
    });
    assert.ok(mConsole, 'Expected rail-free 3-key console inside .oms-gal-dock on mobile Gallery');
    assert.equal(mConsole.position, 'absolute', `Gallery dock must use position: absolute inside .oms-gallery, got ${mConsole.position}`);
    assert.equal(mConsole.insideGallery, true, 'Gallery dock must be mounted inside .oms-gallery');
    assert.ok(mConsole.bottom > 700, `Gallery console should sit in lower thumb zone (>700px), got ${mConsole.bottom}`);
    assert.equal(mConsole.dockBg, 'rgba(0, 0, 0, 0)', `Gallery dock must not have an outer toolbar rail bg, got ${mConsole.dockBg}`);
    assert.equal(mConsole.dockBackdrop, 'none', `Gallery dock must not blur behind an outer rail, got ${mConsole.dockBackdrop}`);
    assert.equal(mConsole.favRadius, '10px', `Expected 10px machined radius on Favs key, got ${mConsole.favRadius}`);
    assert.ok(mConsole.favShadow.includes('inset'), `Expected sunken inset shadow on Favs key, got ${mConsole.favShadow}`);
    assert.equal(mConsole.addRadius, '10px', `Expected 10px machined radius on Add photo key, got ${mConsole.addRadius}`);
    assert.ok(mConsole.addBackdrop.includes('blur('), `Expected liquid-glass backdrop blur on Add photo key, got ${mConsole.addBackdrop}`);
    assert.ok(mConsole.addBgImg.includes('radial-gradient'), `Expected radial accent reflex on Add photo key, got ${mConsole.addBgImg}`);
    assert.equal(mConsole.selRadius, '10px', `Expected 10px machined radius on Select key, got ${mConsole.selRadius}`);

    // Toggle Favs filter via bottom sunken key
    await mp.click('.oms-gal-dock [data-ga="fav"]');
    await mp.waitForSelector('.oms-gal-dock [data-ga="fav"].is-on');
    await mp.click('.oms-gal-dock [data-ga="fav"]');
    await mp.waitForFunction(() => !document.querySelector('.oms-gal-dock [data-ga="fav"]')?.classList.contains('is-on'), null, { timeout: 3000 });

    // Morph to Select mode and back via Done key
    await mp.click('.oms-gal-dock [data-ga="select"]');
    await mp.waitForSelector('.oms-gal-dock.is-sel [data-sa="fav"]');
    assert.equal(await mp.locator('.oms-gal-dock.is-sel [data-sa="trash"]').count(), 1, 'Select morph must show Delete action');
    assert.equal(await mp.locator('.oms-gal-add-key').count(), 0, 'Add photo key must morph away in Select mode');
    await mp.click('.oms-gal-dock [data-ga="select"]');
    await mp.waitForSelector('.oms-gal-dock .oms-gal-add-key');
    assert.equal(await mp.locator('.oms-gal-dock.is-sel').count(), 0, 'Done must morph back to 3-key console');

    // Subtle borderless, cardless, wider darkish Studio tips (hidable & recoverable)
    assert.equal(await mp.locator('.oms-gal-tips .oms-gal-tip-card').count(), 6, 'Expected 6 Studio tips in sparse Gallery');
    const tipsGeom = await mp.evaluate(() => {
      const tips = document.querySelector('.oms-gal-tips');
      const card = document.querySelector('.oms-gal-tip-card');
      const dock = document.querySelector('.oms-gal-dock');
      if (!tips || !card || !dock) return null;
      const cs = getComputedStyle(card);
      return {
        tipsTop: tips.getBoundingClientRect().top,
        tipsBottom: tips.getBoundingClientRect().bottom,
        dockTop: dock.getBoundingClientRect().top,
        borderTopWidth: cs.borderTopWidth,
        bg: cs.backgroundColor,
        width: card.getBoundingClientRect().width,
      };
    });
    assert.ok(tipsGeom && tipsGeom.tipsTop > 480 && tipsGeom.tipsBottom <= tipsGeom.dockTop + 4, `Gallery tips should align quietly at bottom above dock: ${JSON.stringify(tipsGeom)}`);
    assert.equal(tipsGeom.borderTopWidth, '0px', `Tips must be borderless, got ${tipsGeom.borderTopWidth}`);
    assert.equal(tipsGeom.bg, 'rgba(0, 0, 0, 0)', `Tips must not have card background fill, got ${tipsGeom.bg}`);
    assert.ok(tipsGeom.width >= 240, `Tips must be wider (>=240px), got ${tipsGeom.width}`);
    await mp.click('[data-gal-tips-hide]');
    await mp.waitForSelector('[data-gal-tips-show]');
    assert.equal(await mp.locator('.oms-gal-tip-card').count(), 0, 'Hiding tips must collapse cards');
    await mp.click('[data-gal-tips-show]');
    await mp.waitForFunction(() => document.querySelectorAll('.oms-gal-tip-card').length === 6, null, { timeout: 3000 });

    // Flat black PWA update chip (auto-apply, no confirmation buttons)
    await mp.evaluate(() => window.__omsPwaUpdatePreview?.('installing', 0.64));
    await mp.waitForSelector('.oms-pwa-update.is-show.is-installing');
    const pwaInst = await mp.evaluate(() => {
      const el = document.querySelector('.oms-pwa-update');
      const cs = el ? getComputedStyle(el) : null;
      const msg = document.querySelector('.oms-pwa-msg')?.textContent?.trim() || '';
      const bar = document.querySelector('.oms-pwa-progress-bar');
      return {
        msg,
        width: bar ? bar.style.width : '',
        rectW: bar ? bar.getBoundingClientRect().width : 0,
        bg: cs?.backgroundColor || '',
        backdrop: cs?.backdropFilter || '',
        radius: cs?.borderRadius || '',
        reloadCount: document.querySelectorAll('[data-pwa-reload]').length,
        dismissCount: document.querySelectorAll('[data-pwa-dismiss]').length,
      };
    });
    assert.equal(pwaInst.msg, 'Updating… 64%', `Expected "Updating… 64%", got "${pwaInst.msg}"`);
    assert.ok(pwaInst.width === '64%' && pwaInst.rectW > 0, `Expected PWA progress bar width 64% (>0px), got ${JSON.stringify(pwaInst)}`);
    assert.equal(pwaInst.bg, 'rgb(11, 11, 13)', `Expected flat black #0B0B0D bg, got ${pwaInst.bg}`);
    assert.equal(pwaInst.backdrop, 'none', `Expected no backdrop blur on flat update chip, got ${pwaInst.backdrop}`);
    assert.equal(pwaInst.radius, '8px', `Expected 8px machined radius on update chip, got ${pwaInst.radius}`);
    assert.equal(pwaInst.reloadCount, 0, 'Expected no Reload confirmation button');
    assert.equal(pwaInst.dismissCount, 0, 'Expected no Dismiss confirmation button');
    await mp.evaluate(() => window.__omsPwaUpdatePreview?.('reloading'));
    await mp.waitForSelector('.oms-pwa-update.is-show.is-reloading');
    assert.equal((await mp.locator('.oms-pwa-msg').textContent())?.trim(), 'Updating…', 'Expected "Updating…" during reload');
    assert.equal(await mp.locator('.oms-pwa-progress-bar').evaluate((el) => el.style.width), '100%', 'Expected 100% progress bar during reload');
    await mp.evaluate(() => window.__omsPwaUpdatePreview?.('hide'));
    await mp.waitForFunction(() => !document.querySelector('.oms-pwa-update')?.classList.contains('is-show'), null, { timeout: 3000 });

    await maybeShot(mp, 'revamp_mobile_gallery.png');

    // Open first sample photo
    await mp.click('.oms-gal-tile >> nth=0');
    await mp.waitForSelector('.oms-looks-panel .oms-look-card', { timeout: 15000 });
    await mp.waitForFunction(() => document.querySelectorAll('.oms-look-card.is-ready').length >= 4, null, { polling: 250, timeout: 25000 });
    await mp.waitForTimeout(400);

    // Unified modeless topbar (Back left; Undo, Redo, Compare, More, Share right; Redo disabled initially for zero-shift)
    const mTabs = await mp.evaluate(() => Array.from(document.querySelectorAll('.oms-nav-btn')).map((b) => b.dataset.tab));
    const mLabels = await mp.evaluate(() => Array.from(document.querySelectorAll('.oms-nav-btn .oms-nav-lbl')).map((s) => s.textContent?.trim()));
    assert.deepEqual(mTabs, ['film', 'effects', 'fix', 'colour', 'crop'], `Unexpected mobile tabs: ${JSON.stringify(mTabs)}`);
    assert.deepEqual(mLabels, ['Looks', 'Film', 'Light', 'Colour', 'Crop'], `Unexpected mobile tab labels: ${JSON.stringify(mLabels)}`);
    assert.equal(await mp.locator('[data-expand]').count(), 0, 'Looks must not render [data-expand] button');
    assert.equal(await mp.locator('[data-tb="export"]').textContent(), 'Share', 'Primary export button should be labeled Share');
    assert.equal(await mp.locator('[data-tb="redo"]:visible:disabled').count(), 1, 'Redo button should stay mounted and disabled when nothing to redo');

    // Safe unzoomed framing + borderless glass top/bottom
    const mLayout = await mp.evaluate(() => {
      const top = document.querySelector('.oms-topbar');
      const dock = document.querySelector('.oms-dock');
      const canvas = document.querySelector('.oms-stage-canvas');
      return {
        theme: document.documentElement.dataset.theme,
        toolbar: document.documentElement.dataset.toolbar,
        topBorder: getComputedStyle(top).borderBottomWidth,
        dockBorder: getComputedStyle(dock).borderTopWidth,
        topShadow: getComputedStyle(top).boxShadow,
        dockShadow: getComputedStyle(dock).boxShadow,
        topBlur: getComputedStyle(top).backdropFilter,
        dockBlur: getComputedStyle(dock).backdropFilter,
        topRect: top.getBoundingClientRect().toJSON(),
        dockRect: dock.getBoundingClientRect().toJSON(),
        canvasRect: canvas.getBoundingClientRect().toJSON(),
      };
    });
    assert.equal(mLayout.theme, 'leica-crimson', `Expected default theme leica-crimson, got ${mLayout.theme}`);
    assert.equal(mLayout.toolbar, 'bold-flat', `Expected default toolbar bold-flat, got ${mLayout.toolbar}`);
    assert.equal(mLayout.topBorder, '0px', 'Topbar should have 0px bottom border');
    assert.equal(mLayout.dockBorder, '0px', 'Dock should have 0px top border');
    assert.ok(!mLayout.topShadow.includes('inset'), `Topbar should have no inset hairline border, got "${mLayout.topShadow}"`);
    assert.ok(!mLayout.dockShadow.includes('inset'), `Dock should have no inset hairline border, got "${mLayout.dockShadow}"`);
    assert.ok(mLayout.topBlur.includes('blur('), 'Topbar should have standard backdrop-filter blur');
    assert.ok(mLayout.dockBlur.includes('blur('), 'Dock should have standard backdrop-filter blur');
    const navStyle = await mp.evaluate(() => {
      const s = getComputedStyle(document.querySelector('[data-toolbar="bold-flat"] .oms-toolbar-nav'));
      return { bgImg: s.backgroundImage, shadow: s.boxShadow };
    });
    assert.ok(navStyle.bgImg.includes('linear-gradient'), `Bottom toolbar should use transparent gradient glass tray, got "${navStyle.bgImg}"`);
    assert.ok(!navStyle.shadow.includes('inset'), `Bottom toolbar should have no inset hairline border, got "${navStyle.shadow}"`);
    const activeNavBg = await mp.evaluate(() => getComputedStyle(document.querySelector('[data-toolbar="bold-flat"] .oms-nav-btn.is-active')).backgroundColor);
    assert.notEqual(activeNavBg, 'rgb(224, 49, 43)', `Active bold-flat tab must be frosted transparent glass, not solid red: ${activeNavBg}`);

    // Liquid Glass theme + Liquid Capsule toolbar inherit Bold Flat breathing wave & frosted reflex effects
    await mp.click('[data-tb="more"]');
    await mp.waitForSelector('[data-act="styles"]');
    await mp.click('[data-act="styles"]');
    await mp.waitForSelector('.oms-styles-ov [data-tb="liquid-capsule"]');
    const tbStyleIds = await mp.locator('.oms-styles-ov .oms-tb-card').evaluateAll((els) => els.map((e) => e.dataset.tb));
    assert.deepEqual(tbStyleIds, ['bold-flat', 'tactile-pill', 'liquid-capsule', 'pure-minimal'], `Expected 4 kept toolbar styles, got ${JSON.stringify(tbStyleIds)}`);
    assert.equal(await mp.locator('.oms-styles-ov [data-tb="swiss-type"], .oms-styles-ov [data-tb="fuji-tactile"], .oms-styles-ov [data-tb="expanding-pill"]').count(), 0, 'Removed toolbar styles must not appear in Styles modal');
    await mp.click('.oms-styles-ov [data-tb="liquid-capsule"]');
    await mp.click('.oms-styles-ov [data-th="liquid-glass"]');
    await mp.click('.oms-styles-ov [data-close]');
    await mp.waitForTimeout(160);
    const lgCheck = await mp.evaluate(() => {
      const dockBefore = getComputedStyle(document.querySelector('.oms-dock'), '::before');
      const nav = getComputedStyle(document.querySelector('.oms-toolbar-nav'));
      const active = getComputedStyle(document.querySelector('.oms-nav-btn.is-active'));
      return {
        theme: document.documentElement.dataset.theme,
        toolbar: document.documentElement.dataset.toolbar,
        waveAnim: dockBefore.animationName,
        navRadius: nav.borderRadius,
        navShadow: nav.boxShadow,
        activeBgImg: active.backgroundImage,
      };
    });
    assert.equal(lgCheck.theme, 'liquid-glass', `Expected theme liquid-glass, got ${lgCheck.theme}`);
    assert.equal(lgCheck.toolbar, 'liquid-capsule', `Expected toolbar liquid-capsule, got ${lgCheck.toolbar}`);
    assert.equal(lgCheck.waveAnim, 'oms-dock-wave-a', `Expected breathing edge wave on Liquid Glass dock, got "${lgCheck.waveAnim}"`);
    assert.equal(lgCheck.navRadius, '999px', `Expected 999px capsule radius on Liquid Capsule toolbar, got "${lgCheck.navRadius}"`);
    assert.ok(!lgCheck.navShadow.includes('inset'), `Liquid Capsule tray should have no inset hairline border, got "${lgCheck.navShadow}"`);
    assert.ok(lgCheck.activeBgImg.includes('radial-gradient'), `Liquid Capsule active pill must show frosted radial accent reflex, got "${lgCheck.activeBgImg}"`);
    // Restore default bold-flat + leica-crimson
    await mp.click('[data-tb="more"]');
    await mp.waitForSelector('[data-act="styles"]');
    await mp.click('[data-act="styles"]');
    await mp.waitForSelector('.oms-styles-ov [data-tb="bold-flat"]');
    await mp.click('.oms-styles-ov [data-tb="bold-flat"]');
    await mp.click('.oms-styles-ov [data-th="leica-crimson"]');
    await mp.click('.oms-styles-ov [data-close]');
    await mp.waitForTimeout(120);
    assert.ok(mLayout.canvasRect.top >= mLayout.topRect.bottom - 1, 'Canvas should not overlap topbar');
    assert.ok(mLayout.canvasRect.bottom <= mLayout.dockRect.top + 1, 'Canvas should not overlap dock');
    assert.equal(await mp.locator('[data-pad-toggle="film"]').count(), 0, 'Looks must not render Magic Pad toggle');

    // Subtle unified breathing-wave splash underneath clicked toolbar button (returning to film)
    for (const tabId of ['effects', 'fix', 'colour', 'crop', 'film']) {
      await mp.click(`[data-tab="${tabId}"]`);
      const fx = await mp.evaluate((id) => {
        const dock = document.querySelector('.oms-dock');
        const layer = document.querySelector('.oms-dock-fx');
        const a = document.querySelector('.oms-dock-fx-a');
        const b = document.querySelector('.oms-dock-fx-b');
        const btn = document.querySelector(`.oms-nav-btn[data-tab="${id}"]`);
        if (!dock || !layer || !a || !b || !btn) return null;
        const dr = dock.getBoundingClientRect();
        const br = btn.getBoundingClientRect();
        const tapX = parseFloat(layer.style.getPropertyValue('--oms-tap-x') || 'NaN');
        const expectedX = br.left + br.width * 0.5 - dr.left;
        return {
          dockTab: dock.dataset.dockTab ?? null,
          fxTab: layer.dataset.fxTab ?? null,
          playing: layer.classList.contains('is-playing'),
          animA: getComputedStyle(a).animationName,
          animB: getComputedStyle(b).animationName,
          tapDiff: Math.abs(tapX - expectedX),
        };
      }, tabId);
      assert.ok(fx, `Missing dock FX elements for tab ${tabId}`);
      assert.equal(fx.dockTab, null, 'Per-tab dock tint attribute should be removed');
      assert.equal(fx.fxTab, null, 'Per-tab fx attribute should be removed');
      assert.equal(fx.playing, true, `Expected .oms-dock-fx.is-playing on ${tabId} click`);
      assert.equal(fx.animA, 'oms-dock-splash-swell', `Expected oms-dock-splash-swell on ${tabId}, got "${fx.animA}"`);
      assert.equal(fx.animB, 'oms-dock-splash-wave', `Expected oms-dock-splash-wave on ${tabId}, got "${fx.animB}"`);
      assert.ok(fx.tapDiff <= 4, `Expected --oms-tap-x within 4px of ${tabId} button center, got diff=${fx.tapDiff.toFixed(1)}px`);
    }
    await mp.waitForSelector('.oms-looks-panel .oms-look-card', { timeout: 10000 });
    // Pause continuous background CSS waves after animation assertions so SwiftShader can focus on WebGL2 assertions
    await mp.emulateMedia({ reducedMotion: 'reduce' });

    // Category tabs: Heart next to All, Lab excluded from All
    const catOrder = await mp.evaluate(() => Array.from(document.querySelectorAll('.oms-cat-tab')).map((b) => b.dataset.lookCat));
    assert.deepEqual(catOrder, ['all', 'favs', 'dehancer', 'film', 'cine', 'color', 'bw', 'custom']);
    assert.equal((await mp.locator('[data-look-cat="dehancer"]').textContent())?.trim(), 'Lab', 'Dehancer category label should be renamed to Lab');
    assert.equal(await mp.locator('[data-look-id="dehancer-vision3-500t"]').count(), 0, 'All must exclude Lab stocks');
    assert.equal(await mp.locator('[data-look-id="gold-200"]').count(), 1, 'Gold 200 must exist in All');

    // Select Gold 200 & toggle inline Strength wheel (5-step increment)
    await mp.click('[data-look-id="gold-200"]');
    await mp.waitForTimeout(300);
    await maybeShot(mp, 'revamp_mobile_film.png');
    await mp.click('[data-look-id="gold-200"]');
    await mp.waitForSelector('.oms-film-strength-row:not([hidden])');
    const strBox = await mp.locator('.oms-film-strength-row .oms-hwheel-track').boundingBox();
    assert.ok(strBox, 'Strength horizontal wheel track missing');
    await mp.mouse.move(strBox.x + strBox.width * 0.5, strBox.y + strBox.height * 0.5);
    await mp.mouse.down();
    await mp.mouse.move(strBox.x + strBox.width * 0.5 + 45, strBox.y + strBox.height * 0.5, { steps: 6 });
    await mp.waitForTimeout(320);
    const strDragBorder = await mp.evaluate(() => getComputedStyle(document.querySelector('.oms-film-strength-row .oms-hwheel-track')).borderTopColor);
    assert.ok(/,\s*0\)$/.test(strDragBorder), `Expected transparent border on active Strength wheel, got ${strDragBorder}`);
    await maybeShot(mp, 'revamp_mobile_strength_scrub.png');
    await mp.mouse.up();
    await mp.waitForTimeout(180);
    const goldStrength = await mp.locator('.oms-film-strength-row .oms-hwheel-val').textContent();
    const goldStrengthNum = Number(goldStrength);
    assert.ok(goldStrengthNum < 100 && goldStrengthNum % 5 === 0, `Expected reduced 5-step strength readout, got ${goldStrength}`);
    await maybeShot(mp, 'revamp_mobile_film_strength.png');

    // Return from Strength wheel to header row
    await mp.click('.oms-film-strength-row .oms-hwheel-meta');

    // Undo / Redo pill feedback & zero-shift topbar button position
    const undoBefore = await mp.locator('[data-tb="undo"]').boundingBox();
    await mp.click('[data-tb="undo"]');
    await mp.waitForSelector('.oms-history-pill.is-show');
    assert.equal(await mp.locator('[data-tb="redo"]:not([disabled])').count(), 1, 'Redo button should enable after Undo');
    const undoAfter = await mp.locator('[data-tb="undo"]').boundingBox();
    assert.ok(undoBefore && undoAfter && Math.abs(undoAfter.x - undoBefore.x) < 1, `Undo button shifted horizontally: before=${undoBefore?.x} after=${undoAfter?.x}`);
    await mp.click('[data-tb="redo"]');
    await mp.waitForTimeout(200);

    // Custom tab: open Save form, verify Undo preserves typed name & saving creates live thumb
    await mp.click('[data-look-cat="custom"]');
    await mp.waitForSelector('.oms-look-act >> nth=1');
    await mp.click('.oms-look-act >> nth=1');
    await mp.fill('.oms-save-look-form input', 'Test Warm');
    await mp.click('[data-tb="undo"]');
    await mp.waitForTimeout(150);
    assert.equal(await mp.inputValue('.oms-save-look-form input'), 'Test Warm', 'Undo must preserve open preset creation form');
    await mp.click('.oms-save-look-btn');
    await mp.waitForFunction(() => {
      const cards = Array.from(document.querySelectorAll('.oms-look-card')).filter((c) => c.dataset.lookId?.startsWith('user-recipe-'));
      return cards.length === 1 && cards[0].classList.contains('is-ready') && cards[0].querySelector('img')?.src.startsWith('data:image/jpeg');
    }, null, { polling: 300, timeout: 15000 });

    // Switch to Fix tab — Whole photo (10 grouped drums: Tone/Detail + Edge Jump Pills + header Curves button)
    await mp.click('[data-tab="fix"]');
    await mp.waitForSelector('.oms-fix-panel .oms-vdrum-rail .oms-vdrum');
    assert.equal(await mp.locator('.oms-fix-panel .oms-vdrum').count(), 10, 'Light Whole photo must show 10 vertical drums (Tone 6 + Detail 4)');
    assert.equal(await mp.locator('.oms-fix-panel [data-dial-group]').count(), 2, 'Light Whole photo must show 2 dial groups (Tone, Detail)');
    assert.deepEqual(
      await mp.locator('.oms-fix-panel [data-dial-group="tone"] .oms-vdrum').evaluateAll((els) => els.map((e) => e.dataset.fixKey)),
      ['light', 'contrast', 'highlights', 'shadows', 'whites', 'blacks'],
      'Light Tone group must follow community-sentiment order',
    );
    assert.equal(await mp.locator('[data-expand]').count(), 0, 'Fix must not render [data-expand] button');
    assert.equal(await mp.locator('[data-fix-curves-btn]').count(), 1, 'Light header must render Curves toggle button');
    await mp.waitForSelector('.oms-spot-hint-pill:not([hidden])', { timeout: 10000 });
    const lightRailCheck = await mp.evaluate(() => {
      const rail = document.querySelector('.oms-fix-panel .oms-vdrum-rail');
      const lightVal = document.querySelector('[data-fix-key="light"] .oms-vdrum-val')?.textContent?.trim();
      return {
        scrollW: rail?.scrollWidth ?? 0,
        clientW: rail?.clientWidth ?? 0,
        lightVal,
      };
    });
    assert.ok(lightRailCheck.scrollW > lightRailCheck.clientW + 20, `Light drum rail should overflow horizontally: ${JSON.stringify(lightRailCheck)}`);
    // Verify Variant 1 Edge Jump Pill progression: Detail → -> ← Tone (right pill off)
    await mp.waitForSelector('.oms-fix-panel [data-edge-next]:not(.is-off)');
    assert.ok((await mp.locator('.oms-fix-panel [data-edge-next]').textContent())?.includes('Detail'), 'Light right edge pill should point to Detail');
    await mp.click('.oms-fix-panel [data-edge-next]');
    await mp.waitForTimeout(550);
    await mp.waitForFunction(() => {
      const p = document.querySelector('.oms-fix-panel [data-edge-prev]');
      const n = document.querySelector('.oms-fix-panel [data-edge-next]');
      return p && !p.classList.contains('is-off') && p.textContent?.includes('Tone') && (!n || n.classList.contains('is-off'));
    }, null, { timeout: 8000 });
    await mp.evaluate(() => {
      const rail = document.querySelector('.oms-fix-panel .oms-vdrum-rail');
      if (rail) rail.scrollLeft = 0;
    });
    await mp.waitForTimeout(160);
    // Header Curves button opens Tone Curves directly
    await mp.click('[data-fix-curves-btn]');
    await mp.waitForSelector('.oms-curves-canvas');
    await mp.click('[data-pro-back="fix"]');
    await mp.waitForSelector('.oms-fix-panel .oms-vdrum');

    await mp.click('[data-fix-key="light"] .oms-vdrum-val');
    await mp.waitForTimeout(100);
    assert.equal(await mp.locator('.oms-dial-input').count(), 0, 'Mobile touch readout tap must not spawn inline .oms-dial-input');
    assert.equal(await mp.locator('.oms-fix-panel .oms-fix-hist').count(), 0, 'Mobile Light view must not render desktop inline histogram');
    await maybeShot(mp, 'revamp_mobile_fix_whole.png');

    // Horizontal drag on Light drum rail scrolls without changing Light value
    const lightRailBox = await mp.locator('.oms-fix-panel .oms-vdrum-rail').boundingBox();
    assert.ok(lightRailBox, 'Light drum rail boundingBox missing');
    await mp.mouse.move(lightRailBox.x + lightRailBox.width * 0.72, lightRailBox.y + lightRailBox.height * 0.5);
    await mp.mouse.down();
    await mp.mouse.move(lightRailBox.x + lightRailBox.width * 0.18, lightRailBox.y + lightRailBox.height * 0.5, { steps: 6 });
    await mp.mouse.up();
    await mp.waitForTimeout(150);
    const afterLightHScroll = await mp.evaluate(() => ({
      scrollLeft: document.querySelector('.oms-fix-panel .oms-vdrum-rail')?.scrollLeft ?? 0,
      lightVal: document.querySelector('[data-fix-key="light"] .oms-vdrum-val')?.textContent?.trim(),
    }));
    assert.ok(afterLightHScroll.scrollLeft > 20, `Horizontal drag should scroll Light rail: ${JSON.stringify(afterLightHScroll)}`);
    assert.equal(afterLightHScroll.lightVal, lightRailCheck.lightVal, 'Horizontal drag on Light rail must not alter Light value');
    await mp.evaluate(() => {
      const rail = document.querySelector('.oms-fix-panel .oms-vdrum-rail');
      if (rail) rail.scrollLeft = 0;
    });
    await mp.waitForTimeout(120);

    // Auto button applies subtle image-aware enhance and toggles off cleanly
    await mp.click('.oms-auto-btn');
    await mp.waitForTimeout(300);
    assert.equal(await mp.locator('.oms-auto-btn.is-on').count(), 1, 'Auto button should highlight after click');
    const readFixVals = async () => mp.evaluate(() => {
      const get = (k) => Number(document.querySelector(`[data-fix-key="${k}"] .oms-vdrum-val`)?.textContent?.trim() || '0');
      return {
        light: get('light'),
        contrast: get('contrast'),
        highlights: get('highlights'),
        shadows: get('shadows'),
        clarity: get('clarity'),
        dehaze: get('dehaze'),
      };
    });
    const autoOn = await readFixVals();
    assert.ok(Math.abs(autoOn.light) <= 25, `Auto light should stay subtle on portrait-patio, got ${JSON.stringify(autoOn)}`);
    assert.ok(Math.abs(autoOn.contrast) <= 20, `Auto contrast should stay subtle on portrait-patio, got ${JSON.stringify(autoOn)}`);
    assert.ok(Math.abs(autoOn.highlights) <= 20 && Math.abs(autoOn.shadows) <= 20, `Auto hi/sh should stay subtle, got ${JSON.stringify(autoOn)}`);
    assert.ok(Math.abs(autoOn.clarity) <= 12 && Math.abs(autoOn.dehaze) <= 12, `Auto clarity/dehaze should stay subtle, got ${JSON.stringify(autoOn)}`);
    await mp.click('.oms-auto-btn');
    await mp.waitForTimeout(200);
    assert.equal(await mp.locator('.oms-auto-btn.is-on').count(), 0, 'Second Auto click should revert Auto off');
    const autoOff = await readFixVals();
    for (const [k, v] of Object.entries(autoOff)) {
      assert.equal(v, 0, `Auto revert must restore ${k} to 0, got ${v}`);
    }
    await mp.click('.oms-auto-btn');
    await mp.waitForTimeout(250);
    assert.equal(await mp.locator('.oms-auto-btn.is-on').count(), 1, 'Re-enabling Auto should highlight again');
    await dragVerticalDrum(mp, '[data-fix-key="light"]', 35);

    // Fix → header Curves button → Tone Curves (HiDPI canvas) & return via ← Light
    await mp.click('[data-fix-curves-btn]');
    await mp.waitForSelector('.oms-curves-canvas');
    const fixProRowCheck = await mp.evaluate(() => {
      const back = document.querySelector('[data-pro-back="fix"]')?.getBoundingClientRect();
      const nav = document.querySelector('.oms-fix-panel .oms-pro-inline-nav')?.getBoundingClientRect();
      return { backTop: back?.top ?? 0, navTop: nav?.top ?? 999 };
    });
    assert.ok(Math.abs(fixProRowCheck.backTop - fixProRowCheck.navTop) < 8, `< Light and inline Pro tabs must share one row: ${JSON.stringify(fixProRowCheck)}`);
    await mp.waitForFunction(() => {
      const c = document.querySelector('.oms-curves-canvas');
      if (!c) return false;
      const r = c.getBoundingClientRect();
      return r.width > 250 && c.width >= Math.floor(r.width);
    }, null, { polling: 200, timeout: 10000 });
    const curvesRowCheck = await mp.evaluate(() => {
      const tabs = document.querySelector('.oms-curves-top .oms-inline-tabs')?.getBoundingClientRect();
      const presets = document.querySelector('.oms-curves-top .oms-inline-presets')?.getBoundingClientRect();
      const top = document.querySelector('.oms-curves-top')?.getBoundingClientRect();
      return { tabsTop: tabs?.top ?? 0, presetsTop: presets?.top ?? 999, overflow: (presets?.right ?? 999) - (top?.right ?? 0) };
    });
    assert.ok(Math.abs(curvesRowCheck.tabsTop - curvesRowCheck.presetsTop) < 8, `Curves header should fit on one row: ${JSON.stringify(curvesRowCheck)}`);
    assert.ok(curvesRowCheck.overflow <= 1, `Curves header should not overflow horizontally: ${JSON.stringify(curvesRowCheck)}`);
    assert.equal(await mp.locator('.oms-curves-top .oms-preset-chip', { hasText: 'Linear' }).count(), 0, 'Redundant Linear preset chip should be removed');
    await mp.locator('.oms-curves-top .oms-preset-chip', { hasText: 'S-Curve' }).click();
    await mp.waitForTimeout(150);
    assert.equal(await mp.locator('.oms-curves-top .oms-preset-chip.is-on').textContent(), 'S-Curve', 'S-Curve preset chip should highlight when active');
    await maybeShot(mp, 'revamp_mobile_fix_curves.png');

    // Reset to linear, add midpoint, drag >55px below canvas and release -> verify single Undo entry "Removed curve point"
    await mp.click('.oms-curves-top .oms-inline-reset');
    await mp.waitForTimeout(120);
    const cvBox = await mp.locator('.oms-curves-canvas').boundingBox();
    assert.ok(cvBox, 'Curves canvas boundingBox missing');
    const mx = cvBox.x + cvBox.width * 0.5;
    const my = cvBox.y + cvBox.height * 0.5;
    await mp.mouse.move(mx, my);
    await mp.mouse.down();
    await mp.mouse.move(mx, my - 22, { steps: 3 });
    await mp.mouse.up();
    await mp.waitForTimeout(120);
    await mp.mouse.move(mx, my - 22);
    await mp.mouse.down();
    await mp.mouse.move(mx, cvBox.y + cvBox.height + 65, { steps: 6 });
    await mp.mouse.up();
    await mp.waitForTimeout(150);
    await mp.click('[data-tb="undo"]');
    await mp.waitForSelector('.oms-history-pill.is-show');
    const delUndoLbl = await mp.locator('.oms-hist-pill-lbl').textContent();
    assert.equal(delUndoLbl, 'Removed curve point', `Expected single Undo entry "Removed curve point", got "${delUndoLbl}"`);
    await mp.click('[data-tb="undo"]');
    await mp.click('[data-tb="undo"]');
    await mp.click('[data-tb="undo"]');
    await mp.waitForTimeout(120);
    await mp.click('[data-pro-back="fix"]');
    await mp.waitForSelector('.oms-fix-panel .oms-vdrum');

    // Switch to Spot mode → 6 drums + radial ring + readout pill + pixel Y-orientation check
    await mp.click('[data-fix-mode="spot"]');
    await mp.waitForSelector('.oms-mask-pin.is-radial');
    await mp.waitForSelector('.oms-spot-pill');
    assert.equal(await mp.locator('.oms-fix-panel .oms-vdrum').count(), 6, 'Fix Spot mode must show 6 vertical drums');

    // Drag Spot 1 center handle to top of canvas (y ≈ 0.24) to verify WebGL Y-axis alignment
    const stageBoxSpot = await mp.locator('.oms-stage-canvas').boundingBox();
    const centerHandle = await mp.locator('[data-mask-handle="center"]').boundingBox();
    assert.ok(stageBoxSpot && centerHandle, 'Stage canvas or Spot center handle missing');
    await mp.mouse.move(centerHandle.x + centerHandle.width / 2, centerHandle.y + centerHandle.height / 2);
    await mp.mouse.down();
    await mp.mouse.move(stageBoxSpot.x + stageBoxSpot.width * 0.5, stageBoxSpot.y + stageBoxSpot.height * 0.24, { steps: 6 });
    await mp.mouse.up();
    await mp.waitForTimeout(500);

    const beforeTop = await sampleCanvasPatch(mp, 0.5, 0.24);
    const beforeBot = await sampleCanvasPatch(mp, 0.5, 0.76);
    const beforeTopLuma = meanLuma(beforeTop);
    await dragVerticalDrum(mp, '[data-fix-key="light"]', 60);
    await mp.waitForFunction((targetLuma) => {
      const src = document.querySelector('.oms-stage-canvas');
      if (!src || !src.width || !src.height) return false;
      const tmp = document.createElement('canvas');
      tmp.width = 16;
      tmp.height = 16;
      const ctx = tmp.getContext('2d', { willReadFrequently: true });
      if (!ctx) return false;
      const sx = Math.max(0, Math.min(src.width - 16, Math.floor(src.width * 0.5) - 8));
      const sy = Math.max(0, Math.min(src.height - 16, Math.floor(src.height * 0.24) - 8));
      ctx.drawImage(src, sx, sy, 16, 16, 0, 0, 16, 16);
      const px = ctx.getImageData(0, 0, 16, 16).data;
      let s = 0;
      let n = 0;
      for (let i = 0; i < px.length; i += 4) {
        s += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
        n += 1;
      }
      return (s / Math.max(1, n)) > targetLuma;
    }, beforeTopLuma + 10, { polling: 750, timeout: 18000 });
    const afterTop = await sampleCanvasPatch(mp, 0.5, 0.24);
    const afterBot = await sampleCanvasPatch(mp, 0.5, 0.76);
    const topLumaDelta = meanLuma(afterTop) - beforeTopLuma;
    const botLumaDelta = meanLuma(afterBot) - meanLuma(beforeBot);
    assert.ok(topLumaDelta > 10, `Spot at top (y=0.24) must brighten top patch, got delta=${topLumaDelta.toFixed(2)}`);
    assert.ok(Math.abs(botLumaDelta) < 4, `Spot at top (y=0.24) must NOT affect bottom mirror (y=0.76), got delta=${botLumaDelta.toFixed(2)}`);

    const pillTxt = await mp.locator('.oms-spot-pill').textContent();
    assert.ok(/^Light \+\d+$/.test(pillTxt || ''), `Expected spot pill "Light +XX", got "${pillTxt}"`);
    await maybeShot(mp, 'revamp_mobile_fix_spot.png');

    // Multi-mask Spot + popover (viewport containment) & switcher chips
    await mp.click('[data-spot-add]');
    await mp.waitForSelector('.oms-popover-menu:visible');
    const spotPopBox = await mp.locator('.oms-popover-menu:visible').boundingBox();
    assert.ok(spotPopBox && spotPopBox.y >= 0 && spotPopBox.x >= 0 && spotPopBox.x + spotPopBox.width <= 390 && spotPopBox.y + spotPopBox.height <= 844, `Spot popover clipped: ${JSON.stringify(spotPopBox)}`);
    await mp.click('[data-add-mask="radial"]');
    await mp.waitForFunction(() => document.querySelectorAll('[data-spot-chip]').length === 2, null, { timeout: 5000 });
    const spotRowAlign = await mp.evaluate(() => {
      const seg = document.querySelector('.oms-fix-panel .oms-seg-pill')?.getBoundingClientRect();
      const chip = document.querySelector('[data-spot-chip]')?.getBoundingClientRect();
      const bar = document.querySelector('.oms-spot-bar-inline')?.getBoundingClientRect();
      const head = document.querySelector('.oms-fix-panel .oms-panel-head')?.getBoundingClientRect();
      if (!seg || !chip || !bar || !head) return null;
      return {
        dy: Math.abs((seg.top + seg.bottom) / 2 - (chip.top + chip.bottom) / 2),
        insideHead: bar.left >= seg.right - 1 && bar.right <= head.right + 1,
        barWidth: Math.round(bar.width),
      };
    });
    assert.ok(spotRowAlign && spotRowAlign.dy < 6 && spotRowAlign.insideHead, `Spot chips must share one row with Whole/Spot controls: ${JSON.stringify(spotRowAlign)}`);
    assert.equal(await mp.locator('.oms-mask-inactive-dot').count(), 1, 'Expected 1 inactive spot dot on stage when 2 spots exist');
    assert.equal(await mp.locator('.oms-mask-inactive-ring').count(), 1, 'Expected 1 dashed inactive spot ring when 2 spots exist');
    const inDotBox = await mp.locator('.oms-mask-inactive-dot').boundingBox();
    assert.ok(inDotBox && inDotBox.width >= 40 && inDotBox.height >= 40, `Inactive spot pin target too small: ${JSON.stringify(inDotBox)}`);
    // Tap inside Spot 1's dashed ring away from its center pin -> selects Spot 1 without creating Spot 3
    const inRingBox = await mp.locator('.oms-mask-inactive-ring').boundingBox();
    assert.ok(inRingBox, 'Inactive spot ring boundingBox missing');
    await mp.mouse.click(inRingBox.x + inRingBox.width * 0.22, inRingBox.y + inRingBox.height * 0.5);
    await mp.waitForFunction(() => document.querySelector('[data-spot-chip]')?.classList.contains('is-active'), null, { timeout: 5000 });
    assert.equal(await mp.locator('[data-spot-chip]').count(), 2, 'Picking inactive spot must not create an extra spot');
    // Tapping empty space in Spot mode must not accidentally create Spot 3
    const stageRect = await mp.locator('.oms-stage-canvas').boundingBox();
    assert.ok(stageRect, 'Stage canvas boundingBox missing');
    await mp.mouse.click(stageRect.x + 10, stageRect.y + 10);
    await mp.waitForTimeout(150);
    assert.equal(await mp.locator('[data-spot-chip]').count(), 2, 'Tapping empty space in Spot mode must not create an extra spot');
    await mp.click('[data-spot-chip] >> nth=0');
    await mp.waitForTimeout(150);

    // Spot resize drag check
    const ringBefore = await mp.locator('.oms-mask-pin.is-radial').boundingBox();
    const edgeBox = await mp.locator('[data-mask-handle="radius"]').boundingBox();
    await mp.mouse.move(edgeBox.x + edgeBox.width / 2, edgeBox.y + edgeBox.height / 2);
    await mp.mouse.down();
    await mp.mouse.move(edgeBox.x + edgeBox.width / 2 + 28, edgeBox.y + edgeBox.height / 2 + 20, { steps: 5 });
    await mp.mouse.up();
    await mp.waitForTimeout(200);
    const ringAfter = await mp.locator('.oms-mask-pin.is-radial').boundingBox();
    assert.ok(ringAfter.width > ringBefore.width + 15, `Expected radial spot ring to grow: before=${ringBefore.width} after=${ringAfter.width}`);

    // Fix → Spot 2D Pad mode (C Fix: a spot): Cooler/Warmer × Darker/Brighter + live spot pill
    await mp.click('[data-pad-toggle="fix"]');
    await mp.waitForSelector('.oms-fix-panel .oms-pad');
    await dragPad(mp, '.oms-fix-panel .oms-pad', 0.62, 0.25);
    const fixPadT = await mp.locator('.oms-fix-panel .oms-pad-lbl.is-top').textContent();
    const fixPadR = await mp.locator('.oms-fix-panel .oms-pad-lbl.is-right').textContent();
    const fixSpotPadPill = await mp.locator('.oms-spot-pill').textContent();
    assert.ok(/^Brighter \d+$/.test(fixPadT || ''), `Expected Fix pad top label "Brighter XX", got "${fixPadT}"`);
    assert.ok(/^Warmer \d+$/.test(fixPadR || ''), `Expected Fix pad right label "Warmer XX", got "${fixPadR}"`);
    assert.ok(/^(Light|Warmth) \+\d+$/.test(fixSpotPadPill || ''), `Expected live spot pill during Fix pad drag, got "${fixSpotPadPill}"`);
    await maybeShot(mp, 'revamp_mobile_fix_spot_pad.png');
    await mp.click('[data-pad-toggle="fix"]');
    await mp.waitForSelector('.oms-fix-panel .oms-vdrum');

    // Delete both spots via trash button → returns to Whole photo
    await mp.click('.oms-spot-del-btn');
    await mp.waitForTimeout(150);
    await mp.click('.oms-spot-del-btn');
    await mp.waitForFunction(() => document.querySelectorAll('.oms-mask-pin').length === 0, null, { timeout: 5000 });

    // Switch to Film tab — 10 grouped drums (Develop 3 + Emulsion 4 + Finish 3) + Edge Jump Pills + Print dropdown + scrub fade shot
    await mp.click('[data-tab="effects"]');
    await mp.waitForSelector('.oms-effects-panel .oms-vdrum-rail .oms-vdrum');
    assert.equal(await mp.locator('.oms-effects-panel .oms-vdrum').count(), 10, 'Film must show 10 vertical drums (Develop 3 + Emulsion 4 + Finish 3)');
    assert.equal(await mp.locator('.oms-effects-panel [data-dial-group]').count(), 3, 'Film must show 3 dial groups');
    assert.deepEqual(
      await mp.locator('.oms-effects-panel [data-dial-group="develop"] .oms-vdrum').evaluateAll((els) => els.map((e) => e.dataset.effectKey)),
      ['pushPull', 'filmCompression', 'filmDensity'],
      'Film Develop group must start with Push/Pull, Compress, Density',
    );
    assert.equal(await mp.locator('[data-expand]').count(), 0, 'Film must not render [data-expand] button');

    const peekCheck = await mp.evaluate(() => {
      const rail = document.querySelector('.oms-effects-panel .oms-vdrum-rail');
      const halation = document.querySelector('[data-effect-key="halation"]');
      if (!rail || !halation) return null;
      const rr = rail.getBoundingClientRect();
      const hr = halation.getBoundingClientRect();
      return { railRight: rr.right, halLeft: hr.left, halRight: hr.right };
    });
    assert.ok(peekCheck && peekCheck.halLeft < peekCheck.railRight && peekCheck.halRight > peekCheck.railRight - 2, `Expected Halation drum to peek on right edge of Film rail: ${JSON.stringify(peekCheck)}`);
    await mp.waitForSelector('.oms-effects-panel [data-edge-next]:not(.is-off)');
    assert.ok((await mp.locator('.oms-effects-panel [data-edge-next]').textContent())?.includes('Finish'), 'Film right edge pill should skip visible Emulsion and point to Finish');

    // Jump to Finish via Edge Jump Pill -> left pill becomes Emulsion and right pill hides
    await mp.click('.oms-effects-panel [data-edge-next]');
    await mp.waitForTimeout(450);
    await mp.waitForFunction(() => {
      const p = document.querySelector('.oms-effects-panel [data-edge-prev]');
      const n = document.querySelector('.oms-effects-panel [data-edge-next]');
      return p && !p.classList.contains('is-off') && p.textContent?.includes('Emulsion') && (!n || n.classList.contains('is-off'));
    }, null, { polling: 150, timeout: 6000 });
    await mp.click('.oms-effects-panel [data-edge-prev]');
    await mp.waitForFunction(() => {
      const rail = document.querySelector('.oms-effects-panel .oms-vdrum-rail');
      const h = document.querySelector('[data-effect-key="halation"] .oms-vdrum-track');
      if (!rail || !h) return false;
      const rr = rail.getBoundingClientRect();
      const hr = h.getBoundingClientRect();
      const prev = window.__omsPrevHalLeft;
      window.__omsPrevHalLeft = rail.scrollLeft;
      return hr.left >= rr.left + 8 && hr.right <= rr.right - 8 && prev === rail.scrollLeft;
    }, null, { polling: 160, timeout: 6000 });
    await dragVerticalDrum(mp, '[data-effect-key="halation"]', 48);

    // Hold drag on Grain drum to verify gorgeous 0.28 dim fade
    await mp.evaluate(() => {
      const rail = document.querySelector('.oms-effects-panel .oms-vdrum-rail');
      const g = document.querySelector('[data-effect-key="grain"]');
      if (rail && g) rail.scrollLeft = Math.max(0, g.offsetLeft - 60);
    });
    await mp.waitForTimeout(160);
    const grainBox = await mp.locator('[data-effect-key="grain"] .oms-vdrum-track').boundingBox();
    assert.ok(grainBox, 'Grain vertical drum track missing');
    await mp.mouse.move(grainBox.x + grainBox.width * 0.5, grainBox.y + grainBox.height * 0.5);
    await mp.mouse.down();
    await mp.mouse.move(grainBox.x + grainBox.width * 0.5, grainBox.y + grainBox.height * 0.5 + 40, { steps: 6 });
    await mp.waitForTimeout(320);
    const navOpacity = await mp.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.oms-toolbar-nav')).opacity));
    const grainDragBorder = await mp.evaluate(() => getComputedStyle(document.querySelector('[data-effect-key="grain"] .oms-vdrum-track')).borderTopColor);
    assert.ok(navOpacity >= 0.20 && navOpacity <= 0.35, `Expected dimmed nav opacity around 0.28 during scrub, got ${navOpacity}`);
    assert.ok(/,\s*0\)$/.test(grainDragBorder), `Expected transparent border on active Grain drum, got ${grainDragBorder}`);
    await maybeShot(mp, 'revamp_mobile_scrub_fade.png');
    await mp.mouse.up();
    await mp.waitForTimeout(200);
    await maybeShot(mp, 'revamp_mobile_effects.png');

    // Horizontal scroll Film rail back to Develop and scrub Push/Pull
    await mp.evaluate(() => {
      const rail = document.querySelector('.oms-effects-panel .oms-vdrum-rail');
      if (rail) rail.scrollLeft = 0;
    });
    await mp.waitForSelector('.oms-effects-panel [data-edge-prev].is-off', { state: 'attached', timeout: 5000 });
    const pushBefore = await mp.locator('[data-effect-key="pushPull"] .oms-vdrum-val').textContent();
    await dragVerticalDrum(mp, '[data-effect-key="pushPull"]', 40);
    const pushAfter = await mp.locator('[data-effect-key="pushPull"] .oms-vdrum-val').textContent();
    assert.notEqual(pushAfter, pushBefore, `Expected Push/Pull drag to change value from ${pushBefore}, got ${pushAfter}`);

    // Film 2D Pad mode: always Grainy × Dreamy + live subtitle synced to Film drums
    await mp.click('[data-pad-toggle="effects"]');
    await mp.waitForSelector('.oms-effects-panel .oms-pad');
    await dragPad(mp, '.oms-effects-panel .oms-pad', 0.84, 0.25);
    const fxPadR = await mp.locator('.oms-effects-panel .oms-pad-lbl.is-right').textContent();
    const fxPadT = await mp.locator('.oms-effects-panel .oms-pad-lbl.is-top').textContent();
    const fxSub = await mp.locator('.oms-effects-panel .oms-effects-sub:visible').textContent();
    assert.ok(/^Grainy \d+$/.test(fxPadR || ''), `Expected Film pad right label "Grainy XX", got "${fxPadR}"`);
    assert.ok(/^Dreamy \d+$/.test(fxPadT || ''), `Expected Film pad top label "Dreamy XX", got "${fxPadT}"`);
    assert.ok(fxSub && /Halation/i.test(fxSub) && /grain/i.test(fxSub), `Expected live Film summary subtitle with Halation & grain, got "${fxSub}"`);
    await maybeShot(mp, 'revamp_mobile_effects_pad.png');
    await mp.click('[data-pad-toggle="effects"]');
    await mp.waitForSelector('.oms-effects-panel .oms-vdrum');

    // Print ▾ dropdown popover (viewport containment) & select Kodak 2383
    await mp.click('.oms-print-toggle');
    await mp.waitForSelector('.oms-popover-menu:visible');
    const printPopBox = await mp.locator('.oms-popover-menu:visible').boundingBox();
    assert.ok(printPopBox && printPopBox.y >= 0 && printPopBox.x >= 0 && printPopBox.x + printPopBox.width <= 390 && printPopBox.y + printPopBox.height <= 844, `Print popover clipped: ${JSON.stringify(printPopBox)}`);
    await mp.click('[data-print="kodak-2383"]');
    await mp.waitForTimeout(200);
    assert.ok((await mp.locator('.oms-print-toggle').textContent())?.includes('2383'), 'Expected Print toggle pill to show 2383');

    // Switch to Colour tab — lands on Basic (4 Leica Micro-LED tabs: Basic | HSL | Wheels | Match)
    await mp.click('[data-tab="colour"]');
    await mp.waitForSelector('.oms-colour-panel .oms-vdrum[data-colour-key="warmth"]');
    const colTabs = await mp.locator('[data-colour-tab]').evaluateAll((els) => els.map((e) => e.dataset.colourTab));
    assert.deepEqual(colTabs, ['basic', 'hsl', 'wheels', 'match'], `Unexpected Colour tabs: ${JSON.stringify(colTabs)}`);
    const ledCheck = await mp.evaluate(() => {
      const pill = document.querySelector('.oms-colour-panel .oms-seg-pill');
      const opt = document.querySelector('.oms-colour-panel .oms-seg-opt.is-active');
      if (!pill || !opt) return null;
      const ps = getComputedStyle(pill);
      const os = getComputedStyle(opt);
      const after = getComputedStyle(opt, '::after');
      return {
        pillBg: ps.backgroundColor,
        transform: os.textTransform,
        font: os.fontFamily,
        afterW: after.width,
        afterH: after.height,
      };
    });
    assert.ok(ledCheck, 'Colour Leica Micro-LED tab metrics missing');
    assert.ok(/rgba\(0,\s*0,\s*0,\s*0\)|transparent/.test(ledCheck.pillBg), `Expected transparent .oms-seg-pill background, got ${ledCheck.pillBg}`);
    assert.equal(ledCheck.transform, 'uppercase', `Expected uppercase Leica Micro-LED tabs, got ${ledCheck.transform}`);
    assert.ok(ledCheck.afterW === '12px' && ledCheck.afterH === '2px', `Expected 12px × 2px active micro-LED bar, got ${ledCheck.afterW} × ${ledCheck.afterH}`);
    assert.deepEqual(
      await mp.locator('.oms-colour-panel .oms-vdrum').evaluateAll((els) => els.map((e) => e.dataset.colourKey)),
      ['warmth', 'tint', 'vibrance', 'colour', 'skinTone'],
      'Mobile Colour Basic must render 5 vertical drums in order',
    );
    await dragVerticalDrum(mp, '[data-colour-key="warmth"]', 42);
    await mp.waitForFunction(() => document.querySelector('[data-colour-tab="basic"]')?.classList.contains('is-mod'), null, { timeout: 5000 });
    await maybeShot(mp, 'revamp_mobile_colour_basic.png');

    // Colour Basic 2D Magic Pad: Warmth × Vibrance
    await mp.click('[data-pad-toggle="colour"]');
    await mp.waitForSelector('.oms-colour-panel .oms-pad');
    await dragPad(mp, '.oms-colour-panel .oms-pad', 0.78, 0.25);
    const basicPadR = (await mp.locator('.oms-colour-panel .oms-pad-lbl.is-right').textContent())?.trim() || '';
    const basicPadT = (await mp.locator('.oms-colour-panel .oms-pad-lbl.is-top').textContent())?.trim() || '';
    assert.ok(/^Warmer \d+$/.test(basicPadR), `Expected Basic pad right label "Warmer XX", got "${basicPadR}"`);
    assert.ok(/^Vivid \d+$/.test(basicPadT), `Expected Basic pad top label "Vivid XX", got "${basicPadT}"`);
    await mp.click('[data-pad-toggle="colour"]');
    await mp.waitForSelector('.oms-colour-panel .oms-vdrum[data-colour-key="warmth"]');

    // Switch to HSL tab — live 64-bar band-aligned Color Graph + 8-zone bar + 3 machined horizontal barrels
    await mp.click('[data-colour-tab="hsl"]');
    await mp.waitForSelector('.oms-colour-graph');
    assert.equal(await mp.locator('[data-expand]').count(), 0, 'Colour must not render [data-expand] button');
    assert.equal(await mp.locator('.oms-colour-graph .oms-hsl-bar').count(), 64, 'Color Graph must show 64 hue bars');
    assert.equal(await mp.locator('.oms-colour-graph .oms-hsl-band-group').count(), 8, 'Color Graph must show 8 band groups');
    assert.equal(await mp.locator('.oms-colour-zones .oms-colour-zone').count(), 8, 'Color Graph must show 8 quick-tap zones');
    assert.equal(await mp.locator('.oms-colour-panel .oms-hwheel').count(), 3, 'Colour must show 3 horizontal barrels');
    assert.equal(await mp.locator('.oms-colour-panel .oms-hwheel-knurl').count(), 3, 'Each horizontal barrel must render bottom knurl');
    assert.equal(await mp.locator('.oms-colour-panel .oms-hwheel-needle').count(), 3, 'Each horizontal barrel must render bottom-center needle');

    // Verify 1:1 geometric alignment between each band bar group, its marker, and the swatch directly beneath it
    const bandIds = ['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'];
    for (const id of bandIds) {
      await mp.click(`[data-band="${id}"]`);
      const align = await mp.evaluate((bandId) => {
        const grp = document.querySelector(`[data-band-group="${bandId}"]`)?.getBoundingClientRect();
        const sw = document.querySelector(`[data-band="${bandId}"]`)?.getBoundingClientRect();
        const mk = document.querySelector('.oms-hsl-marker')?.getBoundingClientRect();
        if (!grp || !sw || !mk) return null;
        return {
          leftDiff: Math.abs(grp.left - sw.left),
          rightDiff: Math.abs(grp.right - sw.right),
          markerDiff: Math.abs((mk.left + mk.right) / 2 - (sw.left + sw.right) / 2),
        };
      }, id);
      assert.ok(align, `Missing group/swatch/marker rects for band ${id}`);
      assert.ok(align.leftDiff < 1 && align.rightDiff < 1, `Band ${id} bar group misaligned with swatch: ${JSON.stringify(align)}`);
      assert.ok(align.markerDiff < 1.5, `Band ${id} marker center misaligned with swatch: ${JSON.stringify(align)}`);
    }
    // Verify clicking directly on the spectrum above the Blue swatch selects Blue and keeps marker inside it
    const blueSw = await mp.locator('[data-band="blue"]').boundingBox();
    const specRect = await mp.locator('.oms-colour-graph-well').boundingBox();
    assert.ok(blueSw && specRect, 'Blue swatch and spectrum well rects required');
    await mp.mouse.click(blueSw.x + blueSw.width / 2, specRect.y + specRect.height / 2);
    const blueClickCheck = await mp.evaluate(() => {
      const sw = document.querySelector('[data-band="blue"]')?.getBoundingClientRect();
      const mk = document.querySelector('.oms-hsl-marker')?.getBoundingClientRect();
      const active = document.querySelector('[data-band="blue"]')?.classList.contains('is-active');
      if (!sw || !mk) return null;
      const mc = (mk.left + mk.right) / 2;
      return { active, inside: mc >= sw.left && mc <= sw.right, mc, left: sw.left, right: sw.right };
    });
    assert.ok(blueClickCheck?.active && blueClickCheck.inside, `Clicking above Blue swatch must activate Blue and keep marker inside: ${JSON.stringify(blueClickCheck)}`);

    const cBox = await mp.locator('.oms-stage-canvas').boundingBox();
    await mp.mouse.click(cBox.x + cBox.width * 0.45, cBox.y + cBox.height * 0.45);
    await mp.waitForSelector('.oms-color-dot-marker');
    await dragHorizontalWheel(mp, '.oms-colour-panel .oms-hwheel:first-child', -48);
    const richVal = await mp.locator('.oms-colour-panel .oms-hwheel:first-child .oms-hwheel-val').textContent();
    assert.ok(Number(richVal) > 0, `Dragging horizontal wheel LEFT must increase value, got "${richVal}"`);
    await maybeShot(mp, 'revamp_mobile_colour.png');

    // Colour 2D Pad mode (C Colour): magenta → "Pinks", Richer × Deeper + live sample pill
    await mp.click('[data-pad-toggle="colour"]');
    await mp.waitForSelector('.oms-colour-panel .oms-pad');
    await mp.click('[data-band="magenta"]');
    assert.equal(await mp.locator('.oms-colour-panel .oms-pad-title').textContent(), 'Pinks', 'Magenta zone should display plural title Pinks on Colour pad');
    await dragPad(mp, '.oms-colour-panel .oms-pad', 0.78, 0.72);
    const colPadR = await mp.locator('.oms-colour-panel .oms-pad-lbl.is-right').textContent();
    const colPadB = await mp.locator('.oms-colour-panel .oms-pad-lbl.is-bottom').textContent();
    const colDotPill = await mp.locator('.oms-color-dot-pill').textContent();
    assert.ok(/^Richer \d+$/.test(colPadR || ''), `Expected Colour pad right label "Richer XX", got "${colPadR}"`);
    assert.ok(/^Deeper \d+$/.test(colPadB || ''), `Expected Colour pad bottom label "Deeper XX", got "${colPadB}"`);
    assert.ok(/^(Richness|Brightness) [+-]\d+$/.test(colDotPill || ''), `Expected live colour sample pill during Colour pad drag, got "${colDotPill}"`);
    await maybeShot(mp, 'revamp_mobile_colour_pad.png');
    await mp.click('[data-pad-toggle="colour"]');
    await mp.waitForSelector('.oms-colour-panel .oms-hwheel');

    // Horizontal wheel uses the same cylindrical machined drum styling as vertical drums
    const hwheelStyle = await mp.evaluate(() => {
      const tr = document.querySelector('.oms-colour-panel .oms-hwheel-track');
      if (!tr) return null;
      const cs = getComputedStyle(tr);
      return { bg: cs.backgroundImage, shadow: cs.boxShadow, radius: cs.borderRadius };
    });
    assert.ok(hwheelStyle, 'Expected .oms-colour-panel .oms-hwheel-track');
    assert.ok(
      hwheelStyle.bg.includes('linear-gradient(') && hwheelStyle.bg.includes('rgb(27, 29, 34)'),
      `Expected cylindrical machined gradient on horizontal wheel, got "${hwheelStyle.bg}"`,
    );
    assert.ok(hwheelStyle.shadow.includes('rgba(255, 255, 255, 0.12)'), `Expected top bevel highlight shadow on horizontal wheel, got "${hwheelStyle.shadow}"`);
    assert.equal(hwheelStyle.radius, '9px', `Expected 9px barrel radius on horizontal wheel, got "${hwheelStyle.radius}"`);

    // Colour → inline Wheels tab
    await mp.click('[data-colour-tab="wheels"]');
    await mp.waitForSelector('.oms-wheel-canvas');
    // Colour → inline Match tab (My photo upload + library strip + 5-cell breakdown)
    await mp.click('[data-colour-tab="match"]');
    await mp.waitForSelector('.oms-cc-strip');
    assert.equal(await mp.locator('[data-cc-upload]').count(), 1, 'Expected My photo upload button in inline Match tab');
    assert.equal(await mp.locator('.oms-cc-sig-cell').count(), 5, 'Expected 5-cell Color Match signature breakdown');
    const photoTileCount = await mp.locator('[data-cc-photo]').count();
    assert.ok(photoTileCount >= 1, 'Expected at least 1 selectable library/sample reference tile in Match tab');
    await mp.locator('[data-cc-photo]').first().click();
    await mp.waitForFunction(() => document.querySelector('[data-colour-tab="match"]')?.classList.contains('is-mod'), null, { timeout: 8000 });
    assert.ok(await mp.locator('[data-tab="colour"]').evaluate((el) => el.classList.contains('has-edit')), 'Bottom Colour tab should show modified dot when Color Match is active');
    await mp.click('[data-colour-tab="wheels"]');
    await mp.waitForSelector('.oms-wheel-cc-note');
    await mp.click('[data-colour-tab="hsl"]');
    await mp.waitForFunction(() => {
      const b = document.querySelector('.oms-cc-banner');
      return b && !b.hidden;
    }, null, { timeout: 4000 });

    // Global Colour Reset clears Basic, HSL, Wheels, Color Match, dots, and banner
    await mp.click('[data-colour-reset="all"]');
    await mp.waitForFunction(() => {
      const b = document.querySelector('.oms-cc-banner');
      const r = document.querySelector('[data-colour-reset="all"]');
      return (!b || b.hidden) && (!r || r.hidden);
    }, null, { timeout: 5000 });
    assert.equal(await mp.locator('.oms-seg-opt.is-mod').count(), 0, 'Global Colour Reset must clear all tab modified dots');
    assert.equal(await mp.locator('[data-tab="colour"]').evaluate((el) => el.classList.contains('has-edit')), false, 'Global Colour Reset must clear bottom Colour tab modified dot');
    await mp.click('[data-colour-tab="basic"]');
    await mp.waitForSelector('[data-colour-key="warmth"] .oms-vdrum-val');
    assert.equal((await mp.locator('[data-colour-key="warmth"] .oms-vdrum-val').textContent())?.trim(), '0', 'Global Colour Reset must zero Basic warmth dial');
    await mp.click('[data-colour-tab="hsl"]');
    await mp.waitForSelector('.oms-colour-graph');

    // ••• More → Color Wheels & Color Match route directly into inline Colour tabs
    await mp.click('[data-tb="more"]');
    await mp.waitForSelector('[data-act="pro-wheels"]');
    await mp.click('[data-act="pro-wheels"]');
    await mp.waitForSelector('.oms-wheel-canvas');
    assert.ok(await mp.locator('[data-colour-tab="wheels"]').evaluate((el) => el.classList.contains('is-active')), 'More -> Color Wheels should activate inline Wheels tab');
    await mp.click('[data-tb="more"]');
    await mp.waitForSelector('[data-act="colorcopy"]');
    await mp.click('[data-act="colorcopy"]');
    await mp.waitForSelector('.oms-cc-strip');
    assert.ok(await mp.locator('[data-colour-tab="match"]').evaluate((el) => el.classList.contains('is-active')), 'More -> Color Match should activate inline Match tab');
    await mp.click('[data-colour-tab="hsl"]');
    await mp.waitForSelector('.oms-colour-panel .oms-hwheel');

    // Switch to Crop tab — modeless crop box + Straighten wheel updates pixels
    await mp.click('[data-tab="crop"]');
    await mp.waitForSelector('.oms-crop-box');
    const beforeStraighten = await mp.evaluate(() => {
      const src = document.querySelector('.oms-stage-canvas');
      if (!src || !src.width || !src.height) return null;
      const tmp = document.createElement('canvas');
      tmp.width = 64; tmp.height = 64;
      const ctx = tmp.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(src, 0, 0, 64, 64);
      return Array.from(ctx.getImageData(0, 0, 64, 64).data);
    });
    await dragHorizontalWheel(mp, '.oms-crop-panel .oms-hwheel', -35);
    await mp.waitForFunction(async () => {
      const lbl = document.querySelector('.oms-crop-panel .oms-hwheel-val')?.textContent || '';
      return lbl !== '0.0°';
    }, null, { timeout: 5000 });
    await mp.waitForTimeout(600);
    await mp.waitForFunction((before) => {
      const src = document.querySelector('.oms-stage-canvas');
      if (!src || !src.width || !src.height || !before) return false;
      const tmp = document.createElement('canvas');
      tmp.width = 64; tmp.height = 64;
      const ctx = tmp.getContext('2d', { willReadFrequently: true });
      if (!ctx) return false;
      ctx.drawImage(src, 0, 0, 64, 64);
      const cur = ctx.getImageData(0, 0, 64, 64).data;
      let s = 0, n = 0;
      for (let i = 0; i < cur.length; i += 4) {
        s += Math.abs(cur[i] - before[i]) + Math.abs(cur[i + 1] - before[i + 1]) + Math.abs(cur[i + 2] - before[i + 2]);
        n += 3;
      }
      return (s / Math.max(1, n)) > 0.5;
    }, beforeStraighten, { polling: 1000, timeout: 30000 });
    await maybeShot(mp, 'revamp_mobile_crop.png');

    // Open More sheet (cleaned-up 2×2 Pro Tools grid: Spot Heal, Color Wheels, Color Match, Load LUT) & Export ("Share") sheet
    await mp.click('[data-tb="more"]');
    await mp.waitForSelector('.oms-pro-grid .oms-pro-tile');
    assert.equal(await mp.locator('.oms-pro-grid .oms-pro-tile').count(), 4, 'Options must show 4 Pro Tools tiles (2×2)');
    assert.equal(await mp.locator('[data-act="pro-curves"]').count(), 0, 'Options must not show removed Tone Curves tile');
    assert.equal(await mp.locator('[data-act="pro-detail"]').count(), 0, 'Options must not show removed Detail tile');
    assert.equal(await mp.locator('[data-act="pro-lab"]').count(), 0, 'Options must not show removed pro-lab tile');
    assert.equal(await mp.locator('[data-act="fav"]').count(), 0, 'Options must not render Favourites row');
    assert.ok((await mp.locator('[data-act="import"]').textContent())?.includes('Load LUT'), 'Options must show Load LUT tile');
    const optCheck = await mp.evaluate(() => {
      const grid = document.querySelector('.oms-pro-grid');
      const card = document.querySelector('.oms-more-ov .oms-modal-card');
      const icon = document.querySelector('.oms-pro-tile-ic svg');
      const cols = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0;
      const iconW = icon ? icon.getBoundingClientRect().width : 0;
      return {
        cols,
        iconW,
        scrollH: card ? card.scrollHeight : 0,
        clientH: card ? card.clientHeight : 0,
      };
    });
    assert.equal(optCheck.cols, 2, `Options Pro Tools grid must have 2 columns, got ${optCheck.cols}`);
    assert.ok(optCheck.iconW >= 22, `Options Pro Tools icons should be >= 22px, got ${optCheck.iconW}`);
    assert.ok(optCheck.scrollH <= optCheck.clientH + 2, `Options sheet should fit without scrolling: ${JSON.stringify(optCheck)}`);
    await maybeShot(mp, 'revamp_mobile_options.png');
    await mp.click('[data-act="histogram"]');
    await mp.waitForSelector('.oms-hist-overlay:not([hidden])');

    // Split Share button -> dropdown -> compact Export options dialog -> direct 1-click Share
    assert.equal(await mp.locator('[data-tb="export-menu"]').count(), 1, 'Topbar should render split Share dropdown caret');
    await mp.click('[data-tb="export-menu"]');
    await mp.waitForSelector('.oms-share-menu:visible');
    const shareMenuBox = await mp.locator('.oms-share-menu:visible').boundingBox();
    assert.ok(shareMenuBox && shareMenuBox.x >= 0 && shareMenuBox.y >= 0 && shareMenuBox.x + shareMenuBox.width <= 390 && shareMenuBox.y + shareMenuBox.height <= 844, `Share dropdown clipped: ${JSON.stringify(shareMenuBox)}`);
    assert.equal(await mp.locator('[data-share-act="download"]').count(), 1, 'Share menu must include Save photo');
    assert.equal(await mp.locator('[data-share-act="options"]').count(), 1, 'Share menu must include Options');
    const shareBlur = await mp.evaluate(() => getComputedStyle(document.querySelector('.oms-share-menu')).backdropFilter);
    assert.ok(shareBlur.includes('blur('), `Share dropdown should use smoked glass backdrop-filter blur, got "${shareBlur}"`);
    await maybeShot(mp, 'share_dropdown_mobile.png');

    await mp.click('[data-share-act="options"]');
    await mp.waitForSelector('.oms-exp-ov .oms-exp-save-btn');
    const expFit = await mp.evaluate(() => {
      const card = document.querySelector('.oms-exp-card');
      return card ? { scrollH: card.scrollHeight, clientH: card.clientHeight, blur: getComputedStyle(card).backdropFilter } : null;
    });
    assert.ok(expFit && expFit.scrollH <= expFit.clientH + 2, `Compact Export dialog should fit without scrolling: ${JSON.stringify(expFit)}`);
    assert.ok(expFit && expFit.blur.includes('blur('), `Export dialog card should use smoked glass backdrop-filter blur, got "${expFit?.blur}"`);
    await maybeShot(mp, 'export_compact_mobile.png');
    await mp.click('[data-close]');
    await mp.waitForTimeout(100);

    await mp.evaluate(() => {
      window.__omsShared = null;
      navigator.canShare = (data) => Boolean(data && data.files && data.files.length > 0);
      navigator.share = async (data) => {
        const f = data?.files?.[0];
        window.__omsShared = f ? { name: f.name, type: f.type, size: f.size } : null;
      };
    });
    await mp.click('[data-tb="export"]');
    await mp.waitForFunction(() => Boolean(window.__omsShared), null, { polling: 150, timeout: 15000 });
    const sharedInfo = await mp.evaluate(() => window.__omsShared);
    assert.ok(sharedInfo && sharedInfo.type === 'image/jpeg' && sharedInfo.size > 1000, `Direct 1-click Share must invoke navigator.share with JPEG File, got ${JSON.stringify(sharedInfo)}`);
    assert.equal(await mp.locator('.oms-exp-ov').count(), 0, 'Direct 1-click Share must bypass Export options dialog');

    // WebGL2 Grain Pipeline: reset prior colour/print/halation edits so Dehancer Tri-X 400 tests pure monochrome
    await mp.click('[data-tb="more"]');
    await mp.waitForSelector('[data-act="reset"]');
    await mp.click('[data-act="reset"]');
    await mp.waitForTimeout(250);
    assert.equal(await mp.locator('[data-tb="undo"]:disabled').count(), 1, 'Undo must be disabled immediately after Reset all edits');
    assert.equal(await mp.locator('[data-tb="redo"]:disabled').count(), 1, 'Redo must be disabled immediately after Reset all edits');
    assert.equal(await mp.locator('.oms-nav-btn.has-edit').count(), 0, 'Reset all edits must clear every tab edit indicator');

    // Coupled Film controls: Lab CineStill 800T -> Lab Portra 400 -> Original flushes all Film controls
    await mp.click('[data-tab="film"]');
    await mp.click('[data-look-cat="dehancer"]');
    await mp.waitForSelector('[data-look-id="dehancer-cinestill-800t"]');
    await mp.click('[data-look-id="dehancer-cinestill-800t"]');
    await mp.waitForTimeout(200);
    assert.equal(await mp.locator('[data-tab="effects"].has-edit').count(), 1, 'Selecting Lab CineStill 800T must mark Film tab modified');
    await mp.click('[data-tab="effects"]');
    await mp.waitForSelector('.oms-effects-panel .oms-vdrum');
    assert.equal((await mp.locator('[data-effect-key="halation"] .oms-vdrum-val').textContent())?.trim(), '54', 'CineStill 800T must couple Halation 54');
    assert.equal((await mp.locator('[data-effect-key="bloom"] .oms-vdrum-val').textContent())?.trim(), '18', 'CineStill 800T must couple Bloom 18');
    assert.equal((await mp.locator('[data-effect-key="grain"] .oms-vdrum-val').textContent())?.trim(), '26', 'CineStill 800T must couple Grain 26');
    assert.ok((await mp.locator('.oms-print-toggle').textContent())?.includes('2383'), 'CineStill 800T must couple Print 2383');

    await mp.click('[data-tab="film"]');
    await mp.waitForSelector('[data-look-id="dehancer-cinestill-800t"]');
    assert.ok(await mp.locator('[data-look-cat="dehancer"]').evaluate((el) => el.classList.contains('is-active')), 'Returning to Looks must reopen on Lab category when Lab CineStill 800T is applied');
    await mp.waitForFunction(() => {
      const grid = document.querySelector('.oms-looks-grid');
      const card = document.querySelector('[data-look-id="dehancer-cinestill-800t"]');
      if (!grid || !card) return false;
      const gr = grid.getBoundingClientRect();
      const cr = card.getBoundingClientRect();
      return cr.right > gr.left && cr.left < gr.right;
    }, null, { timeout: 5000 });
    await mp.click('[data-look-id="dehancer-portra-400"]');
    await mp.waitForTimeout(200);
    await mp.click('[data-tab="effects"]');
    await mp.waitForSelector('.oms-effects-panel .oms-vdrum');
    assert.equal((await mp.locator('[data-effect-key="halation"] .oms-vdrum-val').textContent())?.trim(), '0', 'Portra 400 must clear CineStill Halation to 0');
    assert.equal((await mp.locator('[data-effect-key="bloom"] .oms-vdrum-val').textContent())?.trim(), '0', 'Portra 400 must clear CineStill Bloom to 0');
    assert.equal((await mp.locator('[data-effect-key="grain"] .oms-vdrum-val').textContent())?.trim(), '16', 'Portra 400 must couple Grain 16');
    assert.ok((await mp.locator('.oms-print-toggle').textContent())?.includes('Endura'), 'Portra 400 must couple Print Endura');

    // Return-to-active-look scroll check on a look far down in All (acros-100)
    await mp.click('[data-tab="film"]');
    await mp.click('[data-look-cat="all"]');
    await mp.waitForSelector('[data-look-id="acros-100"]');
    await mp.evaluate(() => {
      const grid = document.querySelector('.oms-looks-grid');
      const card = document.querySelector('[data-look-id="acros-100"]');
      if (grid && card) grid.scrollLeft = Math.max(0, card.offsetLeft - 80);
    });
    await mp.click('[data-look-id="acros-100"]');
    await mp.waitForTimeout(160);
    await mp.click('[data-tab="fix"]');
    await mp.waitForSelector('.oms-fix-panel');
    await mp.click('[data-tab="film"]');
    await mp.waitForFunction(() => {
      const grid = document.querySelector('.oms-looks-grid');
      const card = document.querySelector('[data-look-id="acros-100"]');
      if (!grid || !card) return false;
      const gr = grid.getBoundingClientRect();
      const cr = card.getBoundingClientRect();
      return grid.scrollLeft > 40 && cr.left >= gr.left - 8 && cr.right <= gr.right + 8;
    }, null, { timeout: 5000 });
    await mp.click('[data-look-id="original"]');
    await mp.waitForTimeout(200);
    assert.equal(await mp.locator('[data-tab="effects"].has-edit').count(), 0, 'Returning to Original from Lab stock must flush Film tab modified state');
    await mp.click('[data-tab="effects"]');
    await mp.waitForSelector('.oms-effects-panel .oms-vdrum');
    for (const key of ['halation', 'bloom', 'grain']) {
      const val = (await mp.locator(`[data-effect-key="${key}"] .oms-vdrum-val`).textContent())?.trim();
      assert.equal(val, '0', `Expected ${key} flushed to 0 after returning to Original, got ${val}`);
    }
    assert.ok((await mp.locator('.oms-print-toggle').textContent())?.includes('Auto'), 'Returning to Original must flush Print back to Auto');
    await mp.click('[data-tb="more"]');
    await mp.waitForSelector('[data-act="reset"]');
    await mp.click('[data-act="reset"]');
    await mp.waitForTimeout(200);

    await mp.click('[data-tab="film"]');
    await mp.click('[data-look-cat="dehancer"]');
    await mp.waitForSelector('[data-look-id="dehancer-trix-400"]');
    await mp.click('[data-look-id="dehancer-trix-400"]');
    await mp.waitForFunction(() => {
      const src = document.querySelector('.oms-stage-canvas');
      if (!src || !src.width) return false;
      const tmp = document.createElement('canvas');
      tmp.width = 24; tmp.height = 24;
      const ctx = tmp.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(src, src.width * 0.3, src.height * 0.3, 48, 48, 0, 0, 24, 24);
      const px = ctx.getImageData(0, 0, 24, 24).data;
      let maxDiff = 0;
      for (let i = 0; i < px.length; i += 4) {
        maxDiff = Math.max(maxDiff, Math.abs(px[i] - px[i + 1]), Math.abs(px[i + 1] - px[i + 2]));
      }
      return maxDiff === 0;
    }, null, { polling: 300, timeout: 15000 });

    // Undo back to Original must disable Undo and clear all edit indicators, then Redo restores edits
    await mp.click('[data-tb="undo"]');
    await mp.waitForTimeout(150);
    assert.equal(await mp.locator('[data-tb="undo"]:disabled').count(), 1, 'Undo to start must disable Undo button');
    assert.equal(await mp.locator('.oms-nav-btn.has-edit').count(), 0, 'Undo to start must leave zero modified tab dots');
    await mp.click('[data-tb="redo"]');
    await mp.waitForTimeout(200);

    // History persistence across Gallery switch & full reload
    await mp.click('[data-tb="back"]');
    await mp.waitForSelector('.oms-gal-tile', { timeout: 10000 });
    await mp.click('.oms-gal-tile >> nth=0');
    await mp.waitForSelector('.oms-topbar [data-tb="undo"]:not([disabled])', { timeout: 10000 });
    await mp.reload({ waitUntil: 'domcontentloaded' });
    await mp.waitForSelector('.oms-gal-tile', { timeout: 15000 });
    await mp.click('.oms-gal-tile >> nth=0');
    await mp.waitForSelector('.oms-topbar [data-tb="undo"]:not([disabled])', { timeout: 15000 });

    // ── Mobile Browser Back / Forward & CloseWatcher Navigation ─────────────
    await mp.click('[data-tab="fix"]');
    await mp.waitForSelector('.oms-fix-panel .oms-vdrum');
    await mp.click('[data-fix-curves-btn]');
    await mp.waitForSelector('.oms-curves-canvas');
    await mp.click('[data-tab="colour"]');
    await mp.waitForSelector('[data-colour-tab="basic"].is-active');
    await mp.click('[data-colour-tab="wheels"]');
    await mp.waitForSelector('.oms-wheels-panel');
    await mp.click('[data-tab="crop"]');
    await mp.waitForSelector('.oms-crop-panel');

    // CloseWatcher / Escape dismisses More sheet without navigating away from Crop
    await mp.click('[data-tb="more"]');
    await mp.waitForSelector('.oms-more-ov');
    await mp.keyboard.press('Escape');
    await mp.waitForSelector('.oms-more-ov', { state: 'detached', timeout: 3000 });
    assert.equal(await mp.locator('.oms-crop-panel').count(), 1, 'Escape on More sheet must keep user on Crop tab');

    // Back × 6 steps cleanly through Wheels -> Basic -> Curves -> Light -> Looks -> Gallery
    await mp.goBack();
    await mp.waitForSelector('.oms-wheels-panel', { timeout: 5000 });
    await mp.goBack();
    await mp.waitForSelector('[data-colour-tab="basic"].is-active', { timeout: 5000 });
    await mp.goBack();
    await mp.waitForSelector('.oms-curves-canvas', { timeout: 5000 });
    await mp.goBack();
    await mp.waitForSelector('.oms-fix-panel .oms-vdrum', { timeout: 5000 });
    await mp.goBack();
    await mp.waitForSelector('.oms-looks-panel', { timeout: 10000 });
    await mp.goBack();
    await mp.waitForSelector('.oms-gal-tile', { timeout: 15000 });

    // Forward × 2 steps cleanly into Looks -> Light (longer timeout for Tri-X WebGL2 thumbnail burst on SwiftShader)
    await mp.goForward();
    await mp.waitForSelector('.oms-looks-panel', { timeout: 25000 });
    await mp.goForward();
    await mp.waitForSelector('.oms-fix-panel .oms-vdrum', { timeout: 25000 });

    // In-app Back button jumps straight to root Gallery (history.state.id === 0)
    await mp.click('[data-tb="back"]');
    await mp.waitForSelector('.oms-gal-tile', { timeout: 10000 });
    await mp.waitForFunction(() => window.history.state?.id === 0, null, { timeout: 5000 });

    // Gallery Select mode Back exits selection instead of exiting app
    await mp.click('.oms-gal-dock [data-ga="select"]');
    await mp.waitForSelector('.oms-gal-dock.is-sel');
    await mp.goBack();
    await mp.waitForSelector('.oms-gal-dock .oms-gal-add-key', { timeout: 5000 });
    assert.equal(await mp.locator('.oms-gal-dock.is-sel').count(), 0, 'Back from Gallery Select must return to normal Gallery');

    assert.deepEqual(mErrors, [], `Mobile console/page errors:\n${mErrors.join('\n')}`);
    await mCtx.close();
    console.log('PASS fresh_e2e (mobile): 390×844 verified with 0 errors');
    }

    if (PHASE === 'all' || PHASE === 'desktop') {
    // ── Desktop 1366×820 Split Inspector Verification ───────────────────────
    const dCtx = await browser.newContext({ viewport: { width: 1366, height: 820 } });
    const dp = await dCtx.newPage();
    await dp.emulateMedia({ reducedMotion: 'reduce' });
    const dErrors = [];
    dp.on('pageerror', (e) => dErrors.push('PAGE: ' + e.message));
    dp.on('console', (m) => { if (m.type() === 'error') dErrors.push('CON: ' + m.text()); });
    dp.on('response', (r) => { if (r.status() >= 400) dErrors.push(`HTTP ${r.status()}: ${r.url()}`); });

    await dp.goto(BASE, { waitUntil: 'domcontentloaded' });
    await dp.waitForSelector('.oms-gal-tile', { timeout: 15000 });
    assert.equal(await dp.locator('.oms-gal-add').count(), 0, 'Desktop Gallery must not render old slot-1 .oms-gal-add tile');
    const dPillBottom = await dp.evaluate(() => document.querySelector('.oms-gal-dock .oms-gal-add-key')?.getBoundingClientRect().bottom ?? 0);
    assert.ok(dPillBottom > 700, `Desktop 3-key console Add photo button should sit at bottom (>700px), got ${dPillBottom}`);
    await dp.click('.oms-gal-tile >> nth=1');
    await dp.waitForSelector('.oms-desktop-film-host .oms-look-card', { timeout: 15000 });
    await dp.waitForFunction(() => document.querySelectorAll('.oms-desktop-film-host .oms-look-card.is-ready').length >= 8, null, { polling: 250, timeout: 25000 });
    await dp.waitForTimeout(450);

    // Verify compact Looks top (<= 35% of sidebar height) -> spacious Settings middle -> 4 tool tabs anchored at bottom
    const dInfo = await dp.evaluate(() => {
      const dock = document.querySelector('.oms-dock');
      const filmHost = document.querySelector('.oms-desktop-film-host');
      const filmGrid = document.querySelector('.oms-desktop-film-host .oms-looks-grid');
      const nav = document.querySelector('.oms-dock .oms-toolbar-nav');
      const panelHost = document.querySelector('.oms-panel-host');
      const cols = getComputedStyle(filmGrid).gridTemplateColumns.split(' ').length;
      const visibleTabs = Array.from(document.querySelectorAll('.oms-nav-btn')).filter((b) => getComputedStyle(b).display !== 'none').map((b) => b.dataset.tab);
      const hwheels = document.querySelectorAll('.oms-fix-panel .oms-hwheel').length;
      const expandCount = document.querySelectorAll('[data-expand]').length;
      const dockR = dock.getBoundingClientRect();
      const filmR = filmHost.getBoundingClientRect();
      const panelR = panelHost.getBoundingClientRect();
      const navR = nav.getBoundingClientRect();
      return {
        cols,
        visibleTabs,
        hwheels,
        expandCount,
        filmShare: filmR.height / dockR.height,
        panelShare: panelR.height / dockR.height,
        filmBottom: filmR.bottom,
        panelTop: panelR.top,
        panelBottom: panelR.bottom,
        navTop: navR.top,
        navBottom: navR.bottom,
        dockBottom: dockR.bottom,
      };
    });
    assert.equal(dInfo.cols, 3, `Desktop Film grid must be 3 columns (+32% bigger cards), got ${dInfo.cols}`);
    assert.deepEqual(dInfo.visibleTabs, ['effects', 'fix', 'colour', 'crop'], `Unexpected desktop tabs: ${JSON.stringify(dInfo.visibleTabs)}`);
    assert.equal(dInfo.hwheels, 10, `Desktop Light Whole photo must render 10 horizontal wheels (Tone 6 + Detail 4), got ${dInfo.hwheels}`);
    assert.equal(dInfo.expandCount, 0, 'Desktop must not render [data-expand] buttons');
    assert.equal(await dp.locator('[data-pad-toggle="film"]').count(), 0, 'Desktop Looks must not render Magic Pad toggle');
    assert.ok(dInfo.filmShare >= 0.37 && dInfo.filmShare <= 0.43, `Desktop Looks must occupy ~40% of dock height, got ${(dInfo.filmShare * 100).toFixed(1)}%`);
    assert.ok(dInfo.panelShare >= 0.42, `Desktop Settings should occupy >= 42% of dock height, got ${(dInfo.panelShare * 100).toFixed(1)}%`);
    assert.ok(dInfo.panelTop >= dInfo.filmBottom - 4 && dInfo.navTop >= dInfo.panelBottom - 4 && dInfo.dockBottom - dInfo.navBottom <= 20, `Desktop order must be Looks -> Settings -> Toolbar at bottom: ${JSON.stringify(dInfo)}`);
    assert.equal(await dp.locator('.oms-desktop-pad-host:not([hidden])').count(), 0, 'Compact desktop (1366×820) must keep docked Magic Pad hidden');

    // Desktop Light inline live RGB histogram above dials
    await dp.waitForFunction(() => {
      const c = document.querySelector('.oms-fix-panel .oms-fix-hist-canvas');
      if (!c) return false;
      const r = c.getBoundingClientRect();
      return r.width >= 260 && r.height >= 54 && c.width >= Math.floor(r.width);
    }, null, { polling: 200, timeout: 10000 });
    const sampleHistCanvas = async () => dp.evaluate(() => {
      const c = document.querySelector('.oms-fix-panel .oms-fix-hist-canvas');
      if (!c || !c.width || !c.height) return null;
      const tmp = document.createElement('canvas');
      tmp.width = 64;
      tmp.height = 16;
      const ctx = tmp.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(c, 0, 0, 64, 16);
      return Array.from(ctx.getImageData(0, 0, 64, 16).data);
    });
    const histGeom = await dp.evaluate(() => {
      const histR = document.querySelector('.oms-fix-panel .oms-fix-hist')?.getBoundingClientRect();
      const lightR = document.querySelector('[data-fix-key="light"]')?.getBoundingClientRect();
      const panelR = document.querySelector('.oms-panel-host')?.getBoundingClientRect();
      const blacksR = document.querySelector('[data-fix-key="blacks"]')?.getBoundingClientRect();
      return {
        histBottom: histR?.bottom ?? 9999,
        lightTop: lightR?.top ?? 0,
        panelBottom: panelR?.bottom ?? 0,
        blacksBottom: blacksR?.bottom ?? 9999,
      };
    });
    assert.ok(histGeom.histBottom <= histGeom.lightTop + 1, `Histogram must sit above Light dial: ${JSON.stringify(histGeom)}`);
    assert.ok(histGeom.blacksBottom <= histGeom.panelBottom + 6, `All 6 Tone dials should fit above fold at 1366×820: ${JSON.stringify(histGeom)}`);
    // Desktop sticky Edge Jump Pill jumps down to Detail and reveals Tone ↑
    await dp.waitForSelector('.oms-fix-panel [data-edge-next]:not(.is-off)');
    assert.ok((await dp.locator('.oms-fix-panel [data-edge-next]').textContent())?.includes('Detail'), 'Desktop Light bottom edge pill should point to Detail');
    await dp.click('.oms-fix-panel [data-edge-next]');
    await dp.waitForFunction(() => {
      const host = document.querySelector('.oms-panel-host');
      const prev = document.querySelector('.oms-fix-panel [data-edge-prev]');
      return host && host.scrollTop > 20 && prev && !prev.classList.contains('is-off');
    }, null, { timeout: 5000 });
    await dp.click('.oms-fix-panel [data-edge-prev]');
    await dp.waitForFunction(() => {
      const host = document.querySelector('.oms-panel-host');
      return host && host.scrollTop < 10;
    }, null, { timeout: 5000 });
    const histBefore = await sampleHistCanvas();
    assert.ok(histBefore && histBefore.some((v, idx) => idx % 4 !== 3 && v > 20), 'Desktop histogram canvas must render non-empty RGB/Luma pixels');
    await maybeShot(dp, 'revamp_desktop_fix_whole.png');

    // Dynamic reset button on horizontal wheel: hidden/disabled at 0 -> enabled after drag -> resets to 0 on click
    const lightReset = dp.locator('[data-fix-key="light"] .oms-hwheel-reset');
    assert.equal(await lightReset.isDisabled(), true, 'Light reset button must be disabled at 0');
    const lightTrackBox = await dp.locator('[data-fix-key="light"] .oms-hwheel-track').boundingBox();
    assert.ok(lightTrackBox, 'Light horizontal wheel track missing');
    await dp.mouse.move(lightTrackBox.x + lightTrackBox.width * 0.5, lightTrackBox.y + lightTrackBox.height * 0.5);
    await dp.mouse.down();
    await dp.mouse.move(lightTrackBox.x + lightTrackBox.width * 0.5 - 48, lightTrackBox.y + lightTrackBox.height * 0.5, { steps: 6 });
    const scrubCheck = await dp.evaluate(() => ({
      scrubbing: document.documentElement.dataset.scrubbing,
      histOpacity: parseFloat(getComputedStyle(document.querySelector('.oms-fix-panel .oms-fix-hist')).opacity),
    }));
    assert.equal(scrubCheck.scrubbing, 'true', 'Expected data-scrubbing="true" while dragging Light');
    assert.equal(scrubCheck.histOpacity, 1, `Desktop histogram must stay at opacity 1 while scrubbing, got ${scrubCheck.histOpacity}`);
    await dp.mouse.up();
    await dp.waitForTimeout(320);
    const histAfterDrag = await sampleHistCanvas();
    const histDelta = meanAbsDelta(histBefore, histAfterDrag);
    assert.ok(histDelta > 0.5, `Histogram must update live when Light changes, got delta=${histDelta.toFixed(2)}`);
    assert.equal(await lightReset.isDisabled(), false, 'Light reset button must enable once modified');
    const lightResetOpacity = await lightReset.evaluate((el) => parseFloat(getComputedStyle(el).opacity));
    assert.ok(lightResetOpacity > 0.8, `Modified Light reset button should be visible (opacity > 0.8), got ${lightResetOpacity}`);
    await lightReset.click();
    await dp.waitForTimeout(160);
    assert.equal((await dp.locator('[data-fix-key="light"] .oms-hwheel-val').textContent())?.trim(), '0', 'Clicking dynamic reset must restore Light to 0');
    assert.equal(await lightReset.isDisabled(), true, 'Light reset button must disable again after reset');

    // Magnetic zero-snap: move Contrast positive (5-unit increment), then drag right past zero into the hold cushion -> lands cleanly on 0
    await dragHorizontalWheel(dp, '[data-fix-key="contrast"]', -48);
    const conMidVal = (await dp.locator('[data-fix-key="contrast"] .oms-hwheel-val').textContent())?.trim() || '0';
    assert.ok(Number(conMidVal) > 0 && Number(conMidVal) % 5 === 0, `Expected positive 5-step Contrast before zero-snap test, got ${conMidVal}`);
    await dragHorizontalWheel(dp, '[data-fix-key="contrast"]', 56);
    const conSnapped = (await dp.locator('[data-fix-key="contrast"] .oms-hwheel-val').textContent())?.trim();
    assert.equal(conSnapped, '0', `Magnetic zero-snap must catch Contrast on 0, got ${conSnapped}`);

    // Damped desktop wheel scroll: 80px smooth threshold + 55ms burst cooldown + 1:1 notched return
    const wheelRes = await dp.evaluate(() => {
      const hit = document.querySelector('[data-fix-key="contrast"] .oms-hwheel-hit');
      const valEl = document.querySelector('[data-fix-key="contrast"] .oms-hwheel-val');
      if (!hit || !valEl) return null;
      const fire = (dy) => hit.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, deltaMode: 0, cancelable: true, bubbles: true }));
      fire(-25);
      fire(-25);
      const v1 = valEl.textContent?.trim();
      fire(-20);
      fire(-20);
      const v2 = valEl.textContent?.trim();
      fire(-100);
      const vBurst = valEl.textContent?.trim();
      return { v1, v2, vBurst };
    });
    assert.ok(wheelRes, 'Contrast horizontal wheel hit area missing');
    assert.equal(wheelRes.v1, '0', `Small trackpad wheel ticks (<80px) must stay at 0, got ${wheelRes.v1}`);
    assert.equal(wheelRes.v2, '+5', `Accumulated smooth scroll (>=80px) must advance Contrast by +5, got ${wheelRes.v2}`);
    assert.equal(wheelRes.vBurst, '+5', `Wheel burst during cooldown must stay at +5, got ${wheelRes.vBurst}`);
    await dp.waitForTimeout(90);
    await dp.evaluate(() => {
      const hit = document.querySelector('[data-fix-key="contrast"] .oms-hwheel-hit');
      hit?.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, deltaMode: 0, cancelable: true, bubbles: true }));
    });
    await dp.waitForTimeout(60);
    assert.equal((await dp.locator('[data-fix-key="contrast"] .oms-hwheel-val').textContent())?.trim(), '0', 'Single notched wheel down after cooldown must step Contrast back to 0');

    // Desktop direct inline exact-value entry: Enter commits, Escape cancels, scaled Light maps 25 -> +25
    await dp.click('[data-fix-key="contrast"] .oms-hwheel-val');
    const conInput = dp.locator('[data-fix-key="contrast"] .oms-dial-input');
    await conInput.waitFor({ state: 'visible', timeout: 3000 });
    await conInput.fill('-37');
    await conInput.press('Enter');
    await dp.waitForTimeout(120);
    assert.equal((await dp.locator('[data-fix-key="contrast"] .oms-hwheel-val').textContent())?.trim(), '-37', 'Typing -37 + Enter must set Contrast to -37');

    await dp.click('[data-fix-key="light"] .oms-hwheel-val');
    const lightInput = dp.locator('[data-fix-key="light"] .oms-dial-input');
    await lightInput.waitFor({ state: 'visible', timeout: 3000 });
    await lightInput.fill('25');
    await lightInput.press('Enter');
    await dp.waitForTimeout(120);
    assert.equal((await dp.locator('[data-fix-key="light"] .oms-hwheel-val').textContent())?.trim(), '+25', 'Typing 25 + Enter must set Light to +25');

    await dp.click('[data-fix-key="light"] .oms-hwheel-val');
    await lightInput.waitFor({ state: 'visible', timeout: 3000 });
    await lightInput.fill('999');
    await lightInput.press('Escape');
    await dp.waitForTimeout(120);
    assert.equal((await dp.locator('[data-fix-key="light"] .oms-hwheel-val').textContent())?.trim(), '+25', 'Escape must cancel inline edit and preserve +25');

    // Capture 1440×1020 tall desktop: Histogram + Dials + inline -18 + docked Magic Pad above lower toolbar
    await dp.setViewportSize({ width: 1440, height: 1020 });
    await dp.waitForSelector('.oms-desktop-pad-host:not([hidden]) .oms-pad', { timeout: 5000 });
    await dp.waitForTimeout(250);
    const tallPadGeom = await dp.evaluate(() => {
      const panelR = document.querySelector('.oms-panel-host')?.getBoundingClientRect();
      const padR = document.querySelector('.oms-desktop-pad-host')?.getBoundingClientRect();
      const navR = document.querySelector('.oms-dock .oms-toolbar-nav')?.getBoundingClientRect();
      const topLbl = document.querySelector('.oms-desktop-pad-host .oms-pad-lbl.is-top')?.textContent?.trim() || '';
      return { panelBottom: panelR?.bottom ?? 0, padTop: padR?.top ?? 0, padBottom: padR?.bottom ?? 9999, navTop: navR?.top ?? 0, topLbl };
    });
    assert.ok(tallPadGeom.padTop >= tallPadGeom.panelBottom - 2 && tallPadGeom.padBottom <= tallPadGeom.navTop + 2, `Docked pad must sit between panel-host and lower toolbar: ${JSON.stringify(tallPadGeom)}`);
    assert.equal(tallPadGeom.topLbl, 'Brighter 25', `Docked Light pad must reflect Light +25, got "${tallPadGeom.topLbl}"`);

    await dp.click('[data-fix-key="highlights"] .oms-hwheel-val');
    const hiInput = dp.locator('[data-fix-key="highlights"] .oms-dial-input');
    await hiInput.waitFor({ state: 'visible', timeout: 3000 });
    await hiInput.fill('-18');
    await maybeShot(dp, 'dials_100_desktop_edit.png');
    await hiInput.press('Escape');

    // Drag docked Light Magic Pad -> dials above update bidirectionally (Contrast × Light)
    await dragPad(dp, '.oms-desktop-pad-host .oms-pad', 0.72, 0.25);
    const conAfterPad = Number((await dp.locator('[data-fix-key="contrast"] .oms-hwheel-val').textContent())?.trim() || '0');
    assert.ok(conAfterPad > 0, `Dragging docked Light pad right must increase Contrast dial, got ${conAfterPad}`);

    // Toggle docked pad off & back on via header button (Histogram + Dials stay mounted)
    await dp.click('[data-pad-toggle="fix"]');
    await dp.waitForTimeout(120);
    assert.equal(await dp.locator('.oms-desktop-pad-host:not([hidden])').count(), 0, 'Toggle button must hide docked Magic Pad');
    assert.equal(await dp.locator('.oms-fix-panel .oms-fix-hist').count(), 1, 'Histogram must remain visible when docked pad is hidden');
    await dp.click('[data-pad-toggle="fix"]');
    await dp.waitForSelector('.oms-desktop-pad-host:not([hidden]) .oms-pad', { timeout: 5000 });

    // Switch to Colour on tall desktop -> 5 horizontal Basic wheels + docked Basic Magic Pad visible
    await dp.click('[data-tab="colour"]');
    await dp.waitForSelector('.oms-colour-panel .oms-hwheel[data-colour-key="warmth"]');
    assert.equal(await dp.locator('.oms-colour-panel .oms-hwheel').count(), 5, 'Desktop Colour Basic must render 5 horizontal wheels');
    await dp.waitForSelector('.oms-desktop-pad-host:not([hidden]) .oms-pad', { timeout: 5000 });
    await dp.waitForTimeout(200);
    await maybeShot(dp, 'desktop_1440_tall_colour_pad.png');

    // Switch to Crop on tall desktop -> docked pad hidden
    await dp.click('[data-tab="crop"]');
    await dp.waitForTimeout(120);
    assert.equal(await dp.locator('.oms-desktop-pad-host:not([hidden])').count(), 0, 'Crop tab must hide docked Magic Pad');

    // Return to Light, reset modified dials, and shrink back to compact 1366×820 (docked pad auto-hides)
    await dp.click('[data-tab="fix"]');
    await dp.waitForSelector('.oms-desktop-pad-host:not([hidden]) .oms-pad', { timeout: 5000 });
    await dp.click('[data-fix-key="contrast"] .oms-hwheel-reset');
    await dp.click('[data-fix-key="light"] .oms-hwheel-reset');
    await dp.waitForTimeout(160);
    assert.equal((await dp.locator('[data-fix-key="light"] .oms-hwheel-val').textContent())?.trim(), '0', 'Reset after inline edit must restore Light to 0');

    await dp.setViewportSize({ width: 1366, height: 820 });
    await dp.waitForFunction(() => document.querySelectorAll('.oms-desktop-pad-host:not([hidden])').length === 0, { timeout: 5000 });
    assert.equal(await dp.locator('.oms-desktop-pad-host:not([hidden])').count(), 0, 'Shrinking to 1366×820 must auto-hide docked Magic Pad');

    await dp.click('[data-tab="effects"]');
    await dp.waitForSelector('.oms-effects-panel .oms-hwheel');
    assert.equal(await dp.locator('.oms-effects-panel .oms-hwheel').count(), 10, 'Desktop Film (>5 controls) must render 10 horizontal wheels');
    assert.deepEqual(
      await dp.locator('.oms-effects-panel [data-dial-group]').evaluateAll((els) => els.map((e) => e.dataset.dialGroup)),
      ['develop', 'emulsion', 'finish'],
      'Desktop Film groups must follow Develop -> Emulsion -> Finish order',
    );
    const deskFilmNext = await dp.evaluate(() => {
      const btn = document.querySelector('.oms-effects-panel [data-edge-next]:not(.is-off)');
      return btn ? (btn.textContent || '') : '';
    });
    assert.ok(!deskFilmNext.includes('Emulsion'), `Desktop Film edge pill must not show visible Emulsion group, got "${deskFilmNext}"`);

    // Desktop live coupling: Lab CineStill 800T updates Film wheels, Original flushes them back to 0 / Auto
    await dp.click('.oms-desktop-film-host [data-look-cat="dehancer"]');
    await dp.waitForSelector('.oms-desktop-film-host [data-look-id="dehancer-cinestill-800t"]');
    await dp.click('.oms-desktop-film-host [data-look-id="dehancer-cinestill-800t"]');
    await dp.waitForTimeout(180);
    assert.equal((await dp.locator('[data-effect-key="halation"] .oms-hwheel-val').textContent())?.trim(), '54', 'Desktop CineStill 800T must update Halation wheel to 54');
    assert.equal((await dp.locator('[data-effect-key="grain"] .oms-hwheel-val').textContent())?.trim(), '26', 'Desktop CineStill 800T must update Grain wheel to 26');
    assert.ok((await dp.locator('.oms-print-toggle').textContent())?.includes('2383'), 'Desktop CineStill 800T must update Print pill to 2383');
    await maybeShot(dp, 'revamp_desktop_effects.png');

    // Option A · Summary Header collapse/expand on desktop Looks
    const expandedGeom = await dp.evaluate(() => ({
      filmH: document.querySelector('.oms-desktop-film-host')?.getBoundingClientRect().height ?? 0,
      panelH: document.querySelector('.oms-panel-host')?.getBoundingClientRect().height ?? 0,
    }));
    await dp.click('.oms-desktop-film-host [data-looks-collapse]');
    await dp.waitForTimeout(160);
    const colState = await dp.evaluate(() => {
      const host = document.querySelector('.oms-desktop-film-host');
      const btn = host?.querySelector('[data-looks-collapse]');
      const miniImg = host?.querySelector('.oms-film-mini-img');
      return {
        isCollapsed: host?.classList.contains('is-collapsed') ?? false,
        ariaExpanded: btn?.getAttribute('aria-expanded'),
        title: host?.querySelector('.oms-film-title')?.textContent?.trim() ?? '',
        miniSrc: miniImg?.getAttribute('src') ?? '',
        filmH: host?.getBoundingClientRect().height ?? 999,
        panelH: document.querySelector('.oms-panel-host')?.getBoundingClientRect().height ?? 0,
        stored: localStorage.getItem('oms.desktopLooksCollapsed'),
      };
    });
    assert.equal(colState.isCollapsed, true, 'Desktop Looks host must have is-collapsed class');
    assert.equal(colState.ariaExpanded, 'false', 'Collapse button must report aria-expanded="false"');
    assert.equal(await dp.locator('.oms-desktop-film-host .oms-looks-collapsible:visible').count(), 0, 'Collapsible grid/tabs must hide when collapsed');
    assert.equal(await dp.locator('.oms-desktop-film-host .oms-film-mini-thumb:visible').count(), 1, 'Mini thumbnail must show when collapsed');
    assert.ok(colState.miniSrc.startsWith('data:image/'), `Mini thumbnail must render data URL, got "${colState.miniSrc.slice(0, 32)}"`);
    assert.ok(colState.title.includes('800T'), `Collapsed Summary Header must show active look title 800T, got "${colState.title}"`);
    assert.ok(colState.filmH <= 64, `Collapsed Looks header should be compact (<=64px), got ${colState.filmH}`);
    assert.ok(colState.panelH >= expandedGeom.panelH + 180, `Collapsing Looks must give Settings >=180px more height: before=${expandedGeom.panelH}, after=${colState.panelH}`);
    assert.equal(colState.stored, '1', 'Collapse state must persist in localStorage');

    // Inline Strength stays accessible while collapsed, and chevron remains visible
    await dp.click('.oms-desktop-film-host .oms-film-strength-chip');
    await dp.waitForSelector('.oms-desktop-film-host .oms-film-strength-row:not([hidden])');
    assert.equal(await dp.locator('.oms-desktop-film-host [data-looks-collapse]:visible').count(), 1, 'Collapse chevron must remain visible when inline Strength is open');
    await dp.click('.oms-desktop-film-host .oms-film-strength-row .oms-hwheel-meta');
    await dp.waitForSelector('.oms-desktop-film-host .oms-film-head-info:not([hidden])');
    await maybeShot(dp, 'desktop_looks_collapsed.png');

    await dp.click('.oms-desktop-film-host [data-looks-collapse]');
    await dp.waitForTimeout(160);
    assert.equal(await dp.locator('.oms-desktop-film-host.is-collapsed').count(), 0, 'Expanding Looks must remove is-collapsed');
    assert.equal(await dp.locator('.oms-desktop-film-host [data-looks-collapse]').getAttribute('aria-expanded'), 'true', 'Expanded chevron must report aria-expanded="true"');
    assert.equal(await dp.locator('.oms-desktop-film-host .oms-looks-collapsible:visible').count(), 1, 'Collapsible grid/tabs must show when expanded');
    assert.equal(await dp.locator('.oms-desktop-film-host .oms-film-mini-thumb:visible').count(), 0, 'Mini thumbnail must hide when expanded');
    assert.equal(await dp.evaluate(() => localStorage.getItem('oms.desktopLooksCollapsed')), '0', 'Expanded state must persist "0" in localStorage');

    await dp.click('.oms-desktop-film-host [data-look-id="original"]');
    await dp.waitForTimeout(180);
    assert.equal((await dp.locator('[data-effect-key="halation"] .oms-hwheel-val').textContent())?.trim(), '0', 'Desktop Original must flush Halation wheel to 0');
    assert.equal((await dp.locator('[data-effect-key="grain"] .oms-hwheel-val').textContent())?.trim(), '0', 'Desktop Original must flush Grain wheel to 0');
    assert.ok((await dp.locator('.oms-print-toggle').textContent())?.includes('Auto'), 'Desktop Original must flush Print pill to Auto');

    await dp.click('[data-tab="fix"]');
    await dp.click('[data-fix-mode="spot"]');
    await dp.waitForSelector('.oms-mask-pin.is-radial');
    assert.equal(await dp.locator('.oms-fix-panel .oms-hwheel').count(), 6, 'Desktop Spot (>5 controls) must render 6 horizontal wheels');
    const spotHistGeom = await dp.evaluate(() => {
      const histR = document.querySelector('.oms-fix-panel .oms-fix-hist')?.getBoundingClientRect();
      const lightR = document.querySelector('[data-fix-key="light"]')?.getBoundingClientRect();
      return histR && lightR ? { histBottom: histR.bottom, lightTop: lightR.top } : null;
    });
    assert.ok(spotHistGeom && spotHistGeom.histBottom <= spotHistGeom.lightTop + 1, `Desktop Spot histogram must sit above Light dial: ${JSON.stringify(spotHistGeom)}`);
    await dragHorizontalWheel(dp, '[data-fix-key="light"]', -48);
    await maybeShot(dp, 'revamp_desktop_fix_spot.png');

    // Desktop Pad mode hides inline histogram
    await dp.click('[data-pad-toggle="fix"]');
    await dp.waitForSelector('.oms-fix-panel .oms-pad');
    assert.equal(await dp.locator('.oms-fix-panel .oms-fix-hist').count(), 0, 'Desktop Pad mode must hide inline histogram');

    // ••• More -> Spot Heal opens inline Heal Pro tool
    await dp.click('[data-tb="more"]');
    await dp.waitForSelector('[data-act="pro-heal"]');
    await dp.click('[data-act="pro-heal"]');
    await dp.waitForSelector('.oms-fix-panel .oms-pro-inline-nav');
    assert.ok(await dp.locator('.oms-fix-panel [data-whole-pro="heal"]').evaluate((el) => el.classList.contains('is-active')), 'More -> Spot Heal should activate inline Heal tab');

    // Desktop Back / Forward navigation (Light -> Colour -> Crop -> Back -> Back -> Forward)
    await dp.click('[data-pro-back="fix"]');
    await dp.waitForSelector('.oms-fix-panel .oms-hwheel');
    await dp.click('[data-tab="colour"]');
    await dp.waitForSelector('.oms-colour-panel');
    await dp.click('[data-tab="crop"]');
    await dp.waitForSelector('.oms-crop-panel');
    await dp.goBack();
    await dp.waitForSelector('.oms-colour-panel', { timeout: 5000 });
    await dp.goBack();
    await dp.waitForSelector('.oms-fix-panel .oms-hwheel', { timeout: 5000 });
    await dp.goForward();
    await dp.waitForSelector('.oms-colour-panel', { timeout: 5000 });

    assert.deepEqual(dErrors, [], `Desktop console/page errors:\n${dErrors.join('\n')}`);
    await dCtx.close();
    console.log('PASS fresh_e2e (desktop): 1366×820 & 1440×1020 verified with 0 errors');
    }

    if (PHASE === 'all') {
      console.log('PASS fresh_e2e: Revamped darkroom UI verified on Mobile (390×844) & Desktop (1366×820) with 0 errors');
    }
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
