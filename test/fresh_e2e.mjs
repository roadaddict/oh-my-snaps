import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE = process.env.OMS_URL || 'http://127.0.0.1:8080/';
const SHOT_DIR = process.env.OMS_SHOTS || '';

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(160);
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

async function assertNoVernierOverlap(page, label) {
  const overlap = await page.evaluate(() => {
    const val = document.querySelector('.oms-vernier-val');
    if (!val) return 'missing .oms-vernier-val';
    const vr = val.getBoundingClientRect();
    if (vr.width === 0 || vr.height === 0) return 'zero-size .oms-vernier-val';
    const nums = Array.from(document.querySelectorAll('.oms-vt-num'));
    for (const n of nums) {
      const style = getComputedStyle(n);
      if (parseFloat(style.opacity) <= 0.05 || style.visibility === 'hidden' || style.display === 'none') continue;
      const nr = n.getBoundingClientRect();
      const hit = nr.right > vr.left + 1 && nr.left < vr.right - 1 && nr.bottom > vr.top + 1 && nr.top < vr.bottom - 1;
      if (hit) {
        return `tick "${n.textContent}" (${Math.round(nr.left)}..${Math.round(nr.right)}) overlaps readout (${Math.round(vr.left)}..${Math.round(vr.right)})`;
      }
    }
    return null;
  });
  assert.equal(overlap, null, `Vernier label overlap (${label}): ${overlap}`);
}

async function run() {
  // Static guards: zero #D4FF4A and zero chromasmith in src/, index.html, dist/index.html, dist/assets/*.css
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
    // ── Mobile 390x844 Full Flow ────────────────────────────────────────────
    const mCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const mp = await mCtx.newPage();
    const mErrors = [];
    mp.on('pageerror', (e) => mErrors.push('PAGE: ' + e.message));
    mp.on('console', (m) => { if (m.type() === 'error') mErrors.push('CON: ' + m.text()); });
    mp.on('response', (r) => { if (r.status() >= 400) mErrors.push(`HTTP ${r.status()}: ${r.url()}`); });

    await mp.goto(BASE, { waitUntil: 'domcontentloaded' });
    await mp.waitForSelector('.oms-gal-tile', { timeout: 15000 });
    await mp.evaluate(() => document.fonts.ready);
    await mp.waitForTimeout(500);

    // Self-hosted Syne font loaded
    const hasSyne = await mp.evaluate(() =>
      Array.from(document.fonts).some((f) => f.family.replace(/['"]/g, '') === 'Syne' && f.status === 'loaded'),
    );
    assert.equal(hasSyne, true, 'Self-hosted Syne font should be loaded');

    // Gallery header has EXACTLY 3 right-side controls: fav, styles, select
    const galActions = await mp.evaluate(() =>
      Array.from(document.querySelectorAll('.oms-gal-header [data-ga]')).map((el) => el.getAttribute('data-ga')),
    );
    assert.deepEqual(galActions, ['fav', 'styles', 'select'], `Unexpected gallery header actions: ${JSON.stringify(galActions)}`);

    const galBorder = await mp.evaluate(() => getComputedStyle(document.querySelector('.oms-gal-header')).borderBottomWidth);
    assert.equal(galBorder, '0px', `Gallery header should have 0px bottom border, got ${galBorder}`);
    const tileCount = await mp.locator('.oms-gal-tile').count();
    assert.equal(tileCount, 5, `Expected 5 seeded sample photos, got ${tileCount}`);
    await maybeShot(mp, 'v2-m-gallery.png');

    // Toggle fav filter & back
    await mp.click('[data-ga="fav"]');
    await mp.waitForTimeout(150);
    const favCount = await mp.locator('.oms-gal-tile').count();
    assert.equal(favCount, 3, `Expected 3 initially favourited samples, got ${favCount}`);
    await mp.click('[data-ga="fav"]');
    await mp.waitForTimeout(150);

    // Select mode dock
    await mp.click('[data-ga="select"]');
    await mp.waitForSelector('.oms-gal-seldock:not([hidden])');
    await mp.click('[data-ga="select"]');

    // Open first sample photo
    await mp.click('.oms-gal-tile >> nth=0');
    await mp.waitForSelector('.oms-looks-panel .oms-look-card', { timeout: 15000 });
    await mp.waitForFunction(() => document.querySelectorAll('.oms-look-card.is-ready').length >= 4, null, { timeout: 15000 });
    await mp.waitForTimeout(350);

    // Borderless liquid-glass topbar/dock & full-bleed stage with safe unzoomed framing
    const mLayout = await mp.evaluate(() => {
      const root = document.querySelector('.oms-editor');
      const top = document.querySelector('.oms-topbar');
      const dock = document.querySelector('.oms-dock');
      const stage = document.querySelector('.oms-stage');
      const canvas = document.querySelector('.oms-stage-canvas');
      return {
        cssDockH: root.style.getPropertyValue('--oms-dock-h'),
        topBorder: getComputedStyle(top).borderBottomWidth,
        dockBorder: getComputedStyle(dock).borderTopWidth,
        topBlur: getComputedStyle(top).backdropFilter,
        dockBlur: getComputedStyle(dock).backdropFilter,
        stageRect: stage.getBoundingClientRect().toJSON(),
        topRect: top.getBoundingClientRect().toJSON(),
        dockRect: dock.getBoundingClientRect().toJSON(),
        canvasRect: canvas.getBoundingClientRect().toJSON(),
      };
    });
    assert.equal(Math.round(parseFloat(mLayout.cssDockH)), Math.round(mLayout.dockRect.height), `On open --oms-dock-h (${mLayout.cssDockH}) must match dock height (${mLayout.dockRect.height})`);
    assert.equal(mLayout.topBorder, '0px', `Mobile topbar should have 0px bottom border, got ${mLayout.topBorder}`);
    assert.equal(mLayout.dockBorder, '0px', `Mobile dock should have 0px top border, got ${mLayout.dockBorder}`);
    assert.ok(mLayout.topBlur.includes('blur('), `Mobile topbar missing standard backdrop-filter blur: ${mLayout.topBlur}`);
    assert.ok(mLayout.dockBlur.includes('blur('), `Mobile dock missing standard backdrop-filter blur: ${mLayout.dockBlur}`);
    assert.ok(Math.round(mLayout.stageRect.top) === 0 && Math.round(mLayout.stageRect.height) === 844, `Mobile stage should span full viewport: ${JSON.stringify(mLayout.stageRect)}`);
    assert.ok(mLayout.canvasRect.top >= mLayout.topRect.bottom - 1, `Unzoomed mobile canvas overlaps topbar: canvas.top=${mLayout.canvasRect.top} < top.bottom=${mLayout.topRect.bottom}`);
    assert.ok(mLayout.canvasRect.bottom <= mLayout.dockRect.top + 1, `Unzoomed mobile canvas overlaps dock: canvas.bottom=${mLayout.canvasRect.bottom} > dock.top=${mLayout.dockRect.top}`);

    // Looks tab order: Heart immediately next to All
    const tabOrder = await mp.evaluate(() =>
      Array.from(document.querySelectorAll('.oms-cat-tab')).map((el) => el.getAttribute('data-look-cat')),
    );
    assert.deepEqual(
      tabOrder,
      ['all', 'favs', 'dehancer', 'film', 'cine', 'color', 'bw', 'custom'],
      `Unexpected Looks tab order: ${JSON.stringify(tabOrder)}`,
    );

    // Verify All excludes Dehancer and includes Kodak Gold 200
    const allHasDehancer = await mp.evaluate(() => !!document.querySelector('[data-look-id="dehancer-vision3-500t"]'));
    assert.equal(allHasDehancer, false, 'All tab must exclude Dehancer stocks');
    assert.equal(await mp.locator('[data-look-id="gold-200"]').count(), 1, 'Gold 200 must exist in All');
    await maybeShot(mp, 'v2-m-looks.png');

    // Film tab contains Kodak Gold 200
    await mp.click('[data-look-cat="film"]');
    await mp.waitForSelector('[data-look-id="gold-200"]');
    await mp.waitForTimeout(250);
    await maybeShot(mp, 'v2-m-film-looks.png');

    // Dehancer folder check
    await mp.click('[data-look-cat="dehancer"]');
    await mp.waitForFunction(() => document.querySelectorAll('.oms-look-card.is-ready').length >= 4, null, { timeout: 15000 });
    await mp.waitForTimeout(350);
    const dhCount = await mp.locator('.oms-look-card').count();
    assert.equal(dhCount, 13, `Expected Original + 12 Dehancer stocks, got ${dhCount}`);
    await maybeShot(mp, 'v2-m-dehancer.png');

    // Custom tab check
    await mp.click('[data-look-cat="custom"]');
    await mp.waitForTimeout(150);
    assert.equal(await mp.locator('.oms-look-act').count(), 2, 'Custom tab should show Import & Save tiles');

    // Press-and-hold Original peek on photo canvas (0ms swap)
    const stageBox = await mp.locator('.oms-stage-canvas').boundingBox();
    assert.ok(stageBox, 'Canvas stage should exist');
    await mp.mouse.move(stageBox.x + stageBox.width * 0.5, stageBox.y + stageBox.height * 0.5);
    await mp.mouse.down();
    await mp.waitForTimeout(220);
    assert.equal(await mp.locator('.oms-orig-pill:visible').count(), 1, 'Hold should reveal ORIGINAL pill');
    assert.equal(await mp.locator('.oms-stage-orig:visible').count(), 1, 'Hold should reveal original canvas');
    await mp.mouse.up();
    await mp.waitForTimeout(120);
    assert.equal(await mp.locator('.oms-orig-pill:visible').count(), 0, 'Release should hide ORIGINAL pill');
    assert.equal(await mp.locator('.oms-stage-orig:visible').count(), 0, 'Release should hide original canvas');

    // Double-click zoom in & click zoom pill to reset
    await mp.mouse.dblclick(stageBox.x + stageBox.width * 0.5, stageBox.y + stageBox.height * 0.5);
    await mp.waitForTimeout(200);
    assert.equal(await mp.locator('.oms-zoom-pill:visible').count(), 1, 'Double-click should show zoom pill');
    await maybeShot(mp, 'v2-m-zoomed.png');
    await mp.click('.oms-zoom-pill');
    await mp.waitForTimeout(120);
    assert.equal(await mp.locator('.oms-zoom-pill:visible').count(), 0, 'Clicking zoom pill should reset to 1x');

    // Go back to All, select Classic Chrome, verify ZERO image jump, tap again to open Strength sub-sheet
    await mp.click('[data-look-cat="all"]');
    await mp.waitForSelector('[data-look-id="classic-chrome"]');
    await mp.waitForTimeout(150);
    const canvasBeforeLook = await mp.locator('.oms-stage-canvas').boundingBox();
    assert.ok(canvasBeforeLook, 'Canvas boundingBox before look should exist');
    await mp.click('[data-look-id="classic-chrome"]');
    await mp.waitForTimeout(250);
    const canvasAfterLook = await mp.locator('.oms-stage-canvas').boundingBox();
    assert.ok(canvasAfterLook, 'Canvas boundingBox after look should exist');
    assert.ok(Math.abs(canvasBeforeLook.y - canvasAfterLook.y) < 1, `Image jumped vertically on look apply: before=${canvasBeforeLook.y} after=${canvasAfterLook.y}`);
    assert.ok(Math.abs(canvasBeforeLook.height - canvasAfterLook.height) < 1, `Image height changed on look apply: before=${canvasBeforeLook.height} after=${canvasAfterLook.height}`);
    assert.ok(Math.abs(mLayout.canvasRect.top - canvasAfterLook.y) < 1, `Image position differs from initial open: open=${mLayout.canvasRect.top} after=${canvasAfterLook.y}`);
    assert.equal(await mp.locator('[data-tab="looks"].has-edit').count(), 1, 'Looks tab should show active-edit dot after applying Classic Chrome');

    // Undo / Redo disappearing feedback pill
    await mp.click('[data-tb="undo"]');
    await mp.waitForSelector('.oms-history-pill.is-show');
    const undoText = await mp.locator('.oms-history-pill').textContent();
    assert.ok(/Undo.*Chrome/i.test(undoText || ''), `Expected Undo Chrome pill text, got ${undoText}`);
    assert.equal(await mp.locator('[data-tab="looks"].has-edit').count(), 0, 'Looks tab edit dot should clear after Undo');
    await maybeShot(mp, 'v2-m-undo-pill.png');
    await mp.click('[data-tb="redo"]');
    await mp.waitForSelector('.oms-history-pill.is-show');
    const redoText = await mp.locator('.oms-history-pill').textContent();
    assert.ok(/Redo.*Chrome/i.test(redoText || ''), `Expected Redo Chrome pill text, got ${redoText}`);
    assert.equal(await mp.locator('[data-tab="looks"].has-edit').count(), 1, 'Looks tab edit dot should return after Redo');
    await mp.waitForTimeout(1750);
    assert.equal(await mp.locator('.oms-history-pill.is-show').count(), 0, 'History pill should auto-hide after 1.5s');

    await mp.click('[data-look-id="classic-chrome"]');
    await mp.waitForSelector('.oms-strength-head');
    assert.equal(await mp.locator('.oms-looks-panel').count(), 0, 'Looks panel must not be in DOM during Strength sub-sheet');
    assert.equal(await mp.locator('.oms-toolbar-nav:visible').count(), 0, 'Toolbar nav must be hidden during mobile sub-sheet');
    const subFootBorder = await mp.evaluate(() => getComputedStyle(document.querySelector('.oms-sub-footer')).borderTopWidth);
    assert.equal(subFootBorder, '0px', `Mobile sub-footer should have 0px top border, got ${subFootBorder}`);
    await mp.waitForTimeout(250);
    await assertNoVernierOverlap(mp, 'mobile-strength');
    await maybeShot(mp, 'v2-m-strength.png');

    // Scrub vernier and confirm Cancel reverts
    const dialBox = await mp.locator('.oms-vernier-viewport').boundingBox();
    assert.ok(dialBox, 'Vernier viewport should exist');
    await mp.mouse.move(dialBox.x + dialBox.width * 0.5, dialBox.y + dialBox.height * 0.5);
    await mp.mouse.down();
    await mp.mouse.move(dialBox.x + dialBox.width * 0.25, dialBox.y + dialBox.height * 0.5, { steps: 5 });
    const scrubbingAttr = await mp.evaluate(() => document.documentElement.dataset.scrubbing);
    assert.equal(scrubbingAttr, 'true', 'data-scrubbing must be true while dragging vernier');
    await mp.mouse.up();
    await mp.click('[data-cancel]');
    await mp.waitForSelector('.oms-looks-panel');

    // Regression: Undo / Redo must NOT cancel or clear an open preset creation form
    await mp.click('[data-look-cat="custom"]');
    await mp.click('.oms-look-act:has-text("Save")');
    await mp.waitForSelector('.oms-save-look-form:visible');
    await mp.fill('.oms-save-look-form input', 'Draft Preset');
    await mp.click('[data-tb="undo"]');
    await mp.waitForTimeout(150);
    assert.equal(await mp.locator('.oms-save-look-form:visible').count(), 1, 'Undo must not hide preset creation form');
    assert.equal(await mp.locator('.oms-save-look-form input').inputValue(), 'Draft Preset', 'Undo must preserve draft preset name');
    await mp.click('[data-tb="redo"]');
    await mp.waitForTimeout(150);
    assert.equal(await mp.locator('.oms-save-look-form:visible').count(), 1, 'Redo must not hide preset creation form');
    assert.equal(await mp.locator('.oms-save-look-form input').inputValue(), 'Draft Preset', 'Redo must preserve draft preset name');
    await mp.click('.oms-save-look-btn');
    await mp.waitForSelector('[data-look-id^="user-rec-"].is-ready', { timeout: 5000 });
    const customThumb = await mp.evaluate(() => {
      const img = document.querySelector('[data-look-id^="user-rec-"] .oms-look-img');
      return img instanceof HTMLImageElement ? { src: img.src, nw: img.naturalWidth } : null;
    });
    assert.ok(customThumb?.src.startsWith('data:image/'), `Expected custom preset thumb data URL, got ${customThumb?.src?.slice(0, 40)}`);
    assert.ok(customThumb.nw > 0, `Expected custom preset thumb naturalWidth > 0, got ${customThumb?.nw}`);
    await mp.click('[data-look-cat="all"]');
    await mp.waitForSelector('[data-look-id="classic-chrome"]');

    // Adjust tab -> check all 8 exclusive sub-sheets
    await mp.click('[data-tab="adjust"]');
    await mp.waitForSelector('.oms-adjust-grid');
    assert.equal(await mp.locator('[data-adj-group]').count(), 8, 'Expected 8 Adjust groups');

    // Light
    await mp.click('[data-adj-group="light"]');
    await mp.waitForSelector('.oms-subsheet .oms-param-strip');
    await assertNoVernierOverlap(mp, 'mobile-light');
    await maybeShot(mp, 'v2-m-light.png');
    await mp.click('[data-cancel]');

    // Curves
    await mp.click('[data-adj-group="curves"]');
    await mp.waitForSelector('.oms-curves-svg');
    await mp.click('[data-cancel]');

    // Color
    await mp.click('[data-adj-group="color"]');
    await mp.waitForSelector('.oms-vernier-spectrum[data-spec="temp"]');
    await assertNoVernierOverlap(mp, 'mobile-color');
    await mp.click('[data-cancel]');

    // Unified 8-tone HSL (always 4-col: Hue · Sat · Lum · Range; independent & preserved per tone)
    await mp.click('[data-adj-group="hsl"]');
    await mp.waitForSelector('.oms-hsl-card');
    assert.equal(await mp.locator('.oms-hsl-bar').count(), 60, 'Expected 60 hue histogram bars');
    assert.equal(await mp.locator('.oms-hsl-swatch').count(), 8, 'Expected 8 HSL channel swatches');
    assert.equal(await mp.locator('.oms-subsheet .oms-param-strip.is-grid-4').count(), 1, 'Unified HSL should always use 4-col strip');
    assert.ok(await mp.locator('.oms-hsl-swatch[data-band="orange"].is-active').count() === 1, 'Orange should start active when untouched');
    await assertNoVernierOverlap(mp, 'mobile-hsl-orange');
    await maybeShot(mp, 'v2-m-hsl.png');

    // Click blue region on histogram -> switches to Blue, preserves edits across tone switches
    const histBox = await mp.locator('.oms-hsl-bars').boundingBox();
    assert.ok(histBox, 'HSL histogram bars should exist');
    await mp.mouse.click(histBox.x + histBox.width * (205 / 360), histBox.y + histBox.height * 0.5);
    await mp.waitForTimeout(120);
    assert.ok(await mp.locator('.oms-hsl-swatch[data-band="blue"].is-active').count() === 1, 'Clicking ~205° on histogram should activate Blue');
    const blueReadoutInit = await mp.locator('.oms-hsl-readout').textContent();
    assert.ok(/Blue/.test(blueReadoutInit || ''), `Expected Blue readout, got ${blueReadoutInit}`);

    // Scrub Blue Sat and Hue
    const hDial = await mp.locator('.oms-vernier-viewport').boundingBox();
    assert.ok(hDial, 'HSL vernier should exist');
    await mp.mouse.move(hDial.x + hDial.width * 0.5, hDial.y + hDial.height * 0.5);
    await mp.mouse.down();
    await mp.mouse.move(hDial.x + hDial.width * 0.28, hDial.y + hDial.height * 0.5, { steps: 4 });
    await mp.mouse.up();
    await mp.waitForTimeout(100);
    const blueSatVal = await mp.locator('.oms-param-btn[data-param="sat"] .oms-param-val').textContent();
    assert.ok(blueSatVal && blueSatVal.trim().length > 0, 'Blue Sat should show non-zero modified value');
    assert.equal(await mp.locator('.oms-hsl-swatch[data-band="blue"].is-mod').count(), 1, 'Blue swatch should show modified indicator dot');
    await mp.click('.oms-param-btn[data-param="hue"]');
    await mp.mouse.move(hDial.x + hDial.width * 0.5, hDial.y + hDial.height * 0.5);
    await mp.mouse.down();
    await mp.mouse.move(hDial.x + hDial.width * 0.72, hDial.y + hDial.height * 0.5, { steps: 4 });
    await mp.mouse.up();
    await mp.waitForTimeout(100);
    const blueHueVal = await mp.locator('.oms-param-btn[data-param="hue"] .oms-param-val').textContent();
    assert.ok(blueHueVal && blueHueVal.trim().length > 0, 'Blue Hue should show non-zero modified value');
    await maybeShot(mp, 'v2-m-hsl-edited.png');

    // Switch to Orange -> independent (0), while Blue keeps its .is-mod indicator dot
    await mp.click('.oms-hsl-swatch[data-band="orange"]');
    await mp.waitForTimeout(100);
    assert.equal(await mp.locator('.oms-hsl-swatch[data-band="orange"].is-active').count(), 1, 'Orange swatch should be active');
    assert.equal(await mp.locator('.oms-param-btn[data-param="sat"] .oms-param-val').textContent(), '', 'Orange Sat should remain unmodified (independent)');
    assert.equal(await mp.locator('.oms-param-btn[data-param="hue"] .oms-param-val').textContent(), '', 'Orange Hue should remain unmodified (independent)');
    assert.equal(await mp.locator('.oms-hsl-swatch[data-band="blue"].is-mod').count(), 1, 'Blue must keep its modified dot while editing Orange');
    assert.equal(await mp.locator('.oms-hsl-other-dot').count(), 1, 'Spectrum should display pip for modified Blue tone');

    // Return to Blue by clicking its region on the histogram -> exact picked target & edits preserved!
    await mp.mouse.click(histBox.x + histBox.width * (225 / 360), histBox.y + histBox.height * 0.5);
    await mp.waitForTimeout(100);
    assert.equal(await mp.locator('.oms-hsl-swatch[data-band="blue"].is-active').count(), 1, 'Clicking blue histogram should re-select Blue');
    assert.equal(await mp.locator('.oms-param-btn[data-param="sat"] .oms-param-val').textContent(), blueSatVal, 'Blue Sat must be preserved');
    assert.equal(await mp.locator('.oms-param-btn[data-param="hue"] .oms-param-val').textContent(), blueHueVal, 'Blue Hue must be preserved');
    const blueReadoutBack = await mp.locator('.oms-hsl-readout').textContent();
    assert.equal(blueReadoutBack, await mp.locator('.oms-hsl-readout').textContent(), 'Blue readout should remain stable');
    assert.ok(/Blue · 205° →/.test(blueReadoutBack || ''), `Expected preserved Blue target readout (~205° → ...), got ${blueReadoutBack}`);
    await mp.click('[data-cancel]');

    // Wheels
    await mp.click('[data-adj-group="wheels"]');
    await mp.waitForSelector('.oms-wheel-canvas');
    assert.equal(await mp.locator('.oms-wheel-canvas').count(), 1, 'Expected single HSV wheel');
    await assertNoVernierOverlap(mp, 'mobile-wheels');
    await maybeShot(mp, 'v2-m-wheels.png');
    await mp.click('[data-cancel]');

    // Detail (Clarity + Texture merged -> 4-col strip)
    await mp.click('[data-adj-group="detail"]');
    await mp.waitForSelector('.oms-param-btn[data-param="clarity"]');
    assert.equal(await mp.locator('.oms-param-btn[data-param="texture"]').count(), 0, 'Separate Texture slider should be merged into Clarity');
    assert.equal(await mp.locator('.oms-subsheet .oms-param-btn').count(), 4, 'Expected 4 Detail params');
    assert.equal(await mp.locator('.oms-subsheet .oms-param-strip.is-grid-4').count(), 1, 'Detail should use 4-col strip');
    await mp.click('[data-cancel]');

    // Masks (center pin + white circle edge resize handle + 0ms exit clear)
    await mp.click('[data-adj-group="masks"]');
    await mp.waitForSelector('.oms-mask-pin.is-radial');
    await mp.waitForSelector('.oms-mask-handle.is-center');
    await mp.waitForSelector('.oms-mask-handle.is-radius');
    await maybeShot(mp, 'v2-m-masks.png');
    const beforeRing = await mp.locator('.oms-mask-pin.is-radial').boundingBox();
    const edgeDot = await mp.locator('.oms-mask-handle.is-radius').boundingBox();
    assert.ok(beforeRing && edgeDot, 'Radial ring and edge resize handle should have bounding boxes');
    await mp.mouse.move(edgeDot.x + edgeDot.width / 2, edgeDot.y + edgeDot.height / 2);
    await mp.mouse.down();
    await mp.mouse.move(edgeDot.x + edgeDot.width / 2 + 45, edgeDot.y + edgeDot.height / 2, { steps: 5 });
    await mp.mouse.up();
    await mp.waitForTimeout(120);
    const afterResizeRing = await mp.locator('.oms-mask-pin.is-radial').boundingBox();
    assert.ok(afterResizeRing && afterResizeRing.width > beforeRing.width + 40, `Pulling radial edge dot should resize ring: before=${beforeRing?.width} after=${afterResizeRing?.width}`);
    const centerDot = await mp.locator('.oms-mask-handle.is-center').boundingBox();
    assert.ok(centerDot, 'Center handle should have bounding box');
    await mp.mouse.move(centerDot.x + centerDot.width / 2, centerDot.y + centerDot.height / 2);
    await mp.mouse.down();
    await mp.mouse.move(centerDot.x + centerDot.width / 2 + 28, centerDot.y + centerDot.height / 2 - 18, { steps: 4 });
    await mp.mouse.up();
    await mp.waitForTimeout(120);
    const afterMoveRing = await mp.locator('.oms-mask-pin.is-radial').boundingBox();
    const cxBefore = afterResizeRing.x + afterResizeRing.width / 2;
    const cxAfter = afterMoveRing.x + afterMoveRing.width / 2;
    assert.ok(cxAfter > cxBefore + 18, `Dragging center handle should move mask center: before=${cxBefore} after=${cxAfter}`);
    await mp.click('[data-add="brush"]');
    await mp.waitForSelector('.oms-param-btn[data-param="brushSize"]');
    await mp.click('[data-cancel]');
    assert.equal(await mp.locator('.oms-mask-pin').count(), 0, 'Mask overlay should clear immediately on cancel');

    // Spot Heal
    await mp.click('[data-adj-group="retouch"]');
    await mp.waitForSelector('.oms-heal-panel');
    await mp.click('[data-cancel]');

    // Film Lab (pushPull active & 5 Print pills, zero <select>)
    await mp.click('[data-tab="film"]');
    await mp.waitForSelector('.oms-film-panel');
    assert.equal(await mp.locator('.oms-film-panel .oms-param-btn').count(), 10, 'Expected 10 Film Lab params');
    assert.equal(await mp.locator('.oms-film-panel [data-print]').count(), 5, 'Expected 5 Print medium pills');
    assert.equal(await mp.locator('.oms-film-panel select').count(), 0, 'Film Lab must not contain a <select>');
    const activeFilmParam = await mp.locator('.oms-film-panel .oms-param-btn.is-active').getAttribute('data-param');
    assert.equal(activeFilmParam, 'pushPull', 'Film Lab should default to pushPull');
    await assertNoVernierOverlap(mp, 'mobile-film');
    await maybeShot(mp, 'v2-m-film.png');

    // WebGL2 grain & Dehancer post-grain print pipeline verification
    const sampleStagePixels = async () => mp.evaluate(() => {
      const src = document.querySelector('.oms-stage-canvas');
      if (!(src instanceof HTMLCanvasElement) || src.width === 0 || src.height === 0) return null;
      const w = Math.min(256, src.width);
      const h = Math.min(256, src.height);
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(src, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h).data;
      const samples = [];
      for (let y = Math.floor(h * 0.15); y < Math.floor(h * 0.85); y += 8) {
        for (let x = Math.floor(w * 0.15); x < Math.floor(w * 0.85); x += 8) {
          const i = (y * w + x) * 4;
          samples.push([data[i], data[i + 1], data[i + 2]]);
        }
      }
      return samples;
    });

    // Gap 1 E2E: Dehancer Tri-X 400 at 100% strength + high grain must produce strictly monochrome silver-halide grain
    await mp.click('[data-tab="looks"]');
    await mp.click('[data-look-cat="dehancer"]');
    await mp.waitForSelector('[data-look-id="dehancer-trix-400"]');
    await mp.click('[data-look-id="dehancer-trix-400"]');
    await mp.waitForTimeout(100);
    await mp.click('[data-look-id="dehancer-trix-400"]'); // open Look Strength sub-sheet
    await mp.waitForSelector('.oms-vernier');
    await mp.focus('.oms-vernier');
    await mp.keyboard.press('End'); // set lookStrength to 100%
    await mp.click('[data-done]');
    await mp.waitForTimeout(120);

    await mp.click('[data-tab="film"]');
    await mp.waitForSelector('.oms-film-panel');
    await mp.click('.oms-film-panel [data-param="grain"]');
    await mp.focus('.oms-film-panel .oms-vernier');
    await mp.keyboard.press('End'); // raise grain to 100
    await mp.waitForFunction(() => {
      const src = document.querySelector('.oms-stage-canvas');
      if (!(src instanceof HTMLCanvasElement) || src.width === 0 || src.height === 0) return false;
      const w = Math.min(256, src.width);
      const h = Math.min(256, src.height);
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      if (!ctx) return false;
      ctx.drawImage(src, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h).data;
      let maxDelta = 0;
      let sum = 0;
      let sqSum = 0;
      let n = 0;
      for (let y = Math.floor(h * 0.15); y < Math.floor(h * 0.85); y += 8) {
        for (let x = Math.floor(w * 0.15); x < Math.floor(w * 0.85); x += 8) {
          const i = (y * w + x) * 4;
          const r = data[i], g = data[i + 1], b = data[i + 2];
          maxDelta = Math.max(maxDelta, Math.abs(r - g), Math.abs(g - b), Math.abs(r - b));
          const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          sum += l;
          sqSum += l * l;
          n++;
        }
      }
      if (n <= 50) return false;
      const m = sum / n;
      const v = sqSum / n - m * m;
      return maxDelta <= 2 && v > 25;
    }, null, { polling: 300, timeout: 15000 });

    const trixSamples = await sampleStagePixels();
    assert.ok(trixSamples && trixSamples.length > 50, 'Expected WebGL2 pixel readback samples for Tri-X 400');
    let maxChromaDelta = 0;
    let lumaSum = 0;
    let lumaSqSum = 0;
    for (const [r, g, b] of trixSamples) {
      maxChromaDelta = Math.max(maxChromaDelta, Math.abs(r - g), Math.abs(g - b), Math.abs(r - b));
      const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      lumaSum += y;
      lumaSqSum += y * y;
    }
    const mean = lumaSum / trixSamples.length;
    const variance = lumaSqSum / trixSamples.length - mean * mean;
    assert.ok(variance > 25, `Expected visible grain/image variance on Tri-X 400, got ${variance.toFixed(2)}`);
    assert.ok(maxChromaDelta <= 2, `Tri-X 400 grain must stay monochrome (max |c1-c2| <= 2), got ${maxChromaDelta}`);

    // Gap 2 E2E: Dehancer Vision3 500T post-grain print LUT switching (Auto 2383 vs Scan) must visibly alter pixels
    await mp.click('[data-tab="looks"]');
    await mp.waitForSelector('[data-look-id="dehancer-vision3-500t"]');
    await mp.click('[data-look-id="dehancer-vision3-500t"]');
    await mp.waitForTimeout(250);
    await mp.click('[data-tab="film"]');
    await mp.waitForSelector('.oms-film-panel [data-print="auto"]');
    await mp.click('.oms-film-panel [data-print="auto"]');
    await mp.waitForTimeout(250);
    const v500Auto = await sampleStagePixels();
    await mp.click('.oms-film-panel [data-print="linear-scan"]');
    await mp.waitForTimeout(250);
    const v500Scan = await sampleStagePixels();
    assert.ok(v500Auto && v500Scan && v500Auto.length === v500Scan.length, 'Expected matching Vision3 sample counts');
    let printDiffSum = 0;
    for (let i = 0; i < v500Auto.length; i++) {
      printDiffSum +=
        Math.abs(v500Auto[i][0] - v500Scan[i][0]) +
        Math.abs(v500Auto[i][1] - v500Scan[i][1]) +
        Math.abs(v500Auto[i][2] - v500Scan[i][2]);
    }
    const meanPrintDiff = printDiffSum / (v500Auto.length * 3);
    assert.ok(meanPrintDiff > 1.5, `Expected Dehancer printLUT switch (2383 vs Scan) to change pixels, got avg delta ${meanPrintDiff.toFixed(2)}`);

    // Clean up Film Lab & Look selection before subsequent checks
    await mp.click('.oms-film-panel [data-print="auto"]');
    const filmReset = mp.locator('.oms-film-panel .oms-param-reset');
    if (await filmReset.isVisible()) await filmReset.click();
    await mp.waitForTimeout(120);
    await mp.click('[data-tab="looks"]');
    await mp.click('[data-look-cat="all"]');
    await mp.waitForSelector('[data-look-id="classic-chrome"]');
    await mp.click('[data-look-id="classic-chrome"]');
    await mp.waitForTimeout(150);

    // Crop (NO Straighten / Skew)
    await mp.click('[data-tab="crop"]');
    await mp.waitForSelector('.oms-crop-panel');
    const cropText = await mp.locator('.oms-crop-panel').textContent();
    assert.ok(!/straighten|skew/i.test(cropText || ''), 'Crop must not contain Straighten or Skew');
    await maybeShot(mp, 'v2-m-crop.png');
    await mp.click('[data-cancel]');

    // More Sheet
    await mp.click('[data-tb="more"]');
    await mp.waitForSelector('.oms-more-ov');
    await maybeShot(mp, 'v2-m-more.png');

    // Styles Showcase Modal -> also shoot reference combo (material-expressive + fuji-tactile)
    await mp.click('[data-act="styles"]');
    await mp.waitForSelector('.oms-styles-ov');
    assert.equal(await mp.locator('.oms-tb-card').count(), 6, 'Expected 6 toolbar styles');
    assert.equal(await mp.locator('.oms-theme-card').count(), 4, 'Expected 4 themes');
    await maybeShot(mp, 'v2-m-styles.png');
    await mp.click('.oms-styles-ov [data-th="material-expressive"]');
    await mp.click('.oms-styles-ov [data-tb="fuji-tactile"]');
    assert.equal(await mp.evaluate(() => document.documentElement.dataset.theme), 'material-expressive');
    assert.equal(await mp.evaluate(() => document.documentElement.dataset.toolbar), 'fuji-tactile');
    await mp.click('.oms-styles-ov [data-close]');
    await mp.click('[data-tab="film"]');
    await maybeShot(mp, 'v2-m-ref-film.png');
    await mp.click('[data-tab="adjust"]');
    await mp.click('[data-adj-group="hsl"]');
    await mp.waitForSelector('.oms-hsl-card');
    await maybeShot(mp, 'v2-m-ref-hsl.png');
    await mp.click('[data-cancel]');
    await mp.click('[data-tab="looks"]');
    await mp.click('[data-look-cat="all"]');
    await maybeShot(mp, 'v2-m-ref-looks.png');

    // Revert to defaults for Export & Persistence
    await mp.click('[data-tb="more"]');
    await mp.click('[data-act="styles"]');
    await mp.click('.oms-styles-ov [data-th="liquid-glass"]');
    await mp.click('.oms-styles-ov [data-tb="bold-flat"]');
    await mp.click('.oms-styles-ov [data-close]');

    // Export Sheet
    await mp.click('[data-tb="export"]');
    await mp.waitForSelector('.oms-exp-ov');
    await maybeShot(mp, 'v2-m-export.png');
    await mp.click('.oms-exp-ov [data-close]');

    // Persistence check: apply Exposure via Light -> Done -> reload -> verify persisted
    await mp.click('[data-tab="adjust"]');
    await mp.click('[data-adj-group="light"]');
    const db2 = await mp.locator('.oms-vernier-viewport').boundingBox();
    await mp.mouse.move(db2.x + db2.width * 0.5, db2.y + db2.height * 0.5);
    await mp.mouse.down();
    await mp.mouse.move(db2.x + db2.width * 0.3, db2.y + db2.height * 0.5, { steps: 4 });
    await mp.mouse.up();
    await mp.click('[data-done]');
    await mp.waitForTimeout(450);
    assert.equal(await mp.locator('[data-tab="adjust"].has-edit').count(), 1, 'Adjust tab should show active-edit dot after editing Light');

    // Return to Library and reopen -> History and Undo MUST stay active!
    await mp.click('[data-tb="back"]');
    await mp.waitForSelector('.oms-gal-tile', { timeout: 15000 });
    await mp.click('.oms-gal-tile >> nth=0');
    await mp.waitForSelector('.oms-looks-panel', { timeout: 15000 });
    assert.equal(await mp.locator('[data-tb="undo"]').isDisabled(), false, 'Undo must remain enabled after returning from Library');

    await mp.click('[data-tb="more"]');
    await mp.waitForSelector('.oms-more-ov');
    await mp.click('[data-act="history"]');
    await mp.waitForSelector('.oms-hist-ov');
    const histRows = await mp.locator('.oms-hist-ov .oms-more-row').allTextContents();
    assert.ok(histRows.length >= 3, `Expected >= 3 persisted history entries, got ${histRows.length}`);
    assert.ok(histRows.some((t) => /Original/i.test(t)), 'History must include Original');
    assert.ok(histRows.some((t) => /Light/i.test(t)), 'History must include Light');
    await mp.click('.oms-hist-ov [data-close]');

    // Undo Light while reopened -> Redo becomes enabled; leave mid-history and reload!
    await mp.click('[data-tb="undo"]');
    await mp.waitForSelector('.oms-history-pill.is-show');
    const reopenUndoText = await mp.locator('.oms-history-pill').textContent();
    assert.ok(/Undo.*Light/i.test(reopenUndoText || ''), `Expected Undo Light pill text, got ${reopenUndoText}`);
    assert.equal(await mp.locator('[data-tb="redo"]').isDisabled(), false, 'Redo must be enabled after undoing Light');

    await mp.click('[data-tb="back"]');
    await mp.waitForSelector('.oms-gal-tile', { timeout: 15000 });

    await mp.reload({ waitUntil: 'domcontentloaded' });
    await mp.waitForSelector('.oms-gal-tile', { timeout: 15000 });
    await mp.waitForTimeout(350);
    assert.ok(await mp.locator('.oms-tile-edited').count() >= 1, 'Edited badge should persist after reload');

    // Reopen after full reload -> BOTH Undo and Redo must remain active!
    await mp.click('.oms-gal-tile >> nth=0');
    await mp.waitForSelector('.oms-looks-panel', { timeout: 15000 });
    assert.equal(await mp.locator('[data-tb="undo"]').isDisabled(), false, 'Undo must remain enabled after reload');
    assert.equal(await mp.locator('[data-tb="redo"]').isDisabled(), false, 'Redo must remain enabled after reload');

    assert.deepEqual(mErrors, [], `Mobile errors:\n${mErrors.join('\n')}`);
    await mCtx.close();

    // ── Desktop 1280x800 Full Check ─────────────────────────────────────────
    const dCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const dp = await dCtx.newPage();
    const dErrors = [];
    dp.on('pageerror', (e) => dErrors.push('PAGE: ' + e.message));
    dp.on('console', (m) => { if (m.type() === 'error') dErrors.push('CON: ' + m.text()); });
    dp.on('response', (r) => { if (r.status() >= 400) dErrors.push(`HTTP ${r.status()}: ${r.url()}`); });

    await dp.goto(BASE, { waitUntil: 'domcontentloaded' });
    await dp.waitForSelector('.oms-gal-tile', { timeout: 15000 });
    await dp.waitForTimeout(400);
    const selBox = await dp.locator('[data-ga="select"]').boundingBox();
    assert.ok(selBox && selBox.x + selBox.width <= 1280, `Desktop Select button clipped: ${JSON.stringify(selBox)}`);
    await maybeShot(dp, 'v2-d-gallery.png');

    await dp.click('.oms-gal-tile >> nth=0');
    await dp.waitForSelector('.oms-dock .oms-look-card', { timeout: 15000 });
    await dp.waitForFunction(() => {
      const cards = Array.from(document.querySelectorAll('.oms-dock .oms-look-card'));
      return cards.length >= 9 && cards.slice(0, 9).every((c) => c.classList.contains('is-ready'));
    }, null, { timeout: 15000 });
    await dp.waitForTimeout(300);
    const readyStats = await dp.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('.oms-dock .oms-look-card'));
      return {
        first9Ready: cards.slice(0, 9).every((c) => c.classList.contains('is-ready')),
        totalReady: cards.filter((c) => c.classList.contains('is-ready')).length,
        totalCards: cards.length,
      };
    });
    assert.equal(readyStats.first9Ready, true, `First 9 desktop look cards must all be ready without gaps: ${JSON.stringify(readyStats)}`);
    assert.ok(readyStats.totalReady < 45, `Desktop Looks grid must lazy-load offscreen thumbs (<45 ready), got ${readyStats.totalReady}/${readyStats.totalCards}`);

    const dockBox = await dp.locator('.oms-dock').boundingBox();
    assert.ok(dockBox && Math.round(dockBox.width) === 360, `Desktop right inspector should be 360px, got ${dockBox?.width}`);
    const dLayout = await dp.evaluate(() => {
      const top = document.querySelector('.oms-topbar');
      const dock = document.querySelector('.oms-dock');
      const stage = document.querySelector('.oms-stage');
      const canvas = document.querySelector('.oms-stage-canvas');
      return {
        topBorder: getComputedStyle(top).borderBottomWidth,
        dockBorderLeft: getComputedStyle(dock).borderLeftWidth,
        stageRect: stage.getBoundingClientRect().toJSON(),
        topRect: top.getBoundingClientRect().toJSON(),
        dockRect: dock.getBoundingClientRect().toJSON(),
        canvasRect: canvas.getBoundingClientRect().toJSON(),
      };
    });
    assert.equal(dLayout.topBorder, '0px', `Desktop topbar should have 0px bottom border, got ${dLayout.topBorder}`);
    assert.equal(dLayout.dockBorderLeft, '0px', `Desktop dock should have 0px left border, got ${dLayout.dockBorderLeft}`);
    assert.ok(Math.round(dLayout.stageRect.width) === 1280 && Math.round(dLayout.stageRect.height) === 800, `Desktop stage should span full viewport: ${JSON.stringify(dLayout.stageRect)}`);
    assert.ok(dLayout.canvasRect.top >= dLayout.topRect.bottom - 1, `Unzoomed desktop canvas overlaps topbar: canvas.top=${dLayout.canvasRect.top} < top.bottom=${dLayout.topRect.bottom}`);
    assert.ok(dLayout.canvasRect.right <= dLayout.dockRect.left + 1, `Unzoomed desktop canvas overlaps dock: canvas.right=${dLayout.canvasRect.right} > dock.left=${dLayout.dockRect.left}`);
    await maybeShot(dp, 'v2-d-looks.png');

    await dp.click('[data-tab="adjust"]');
    await dp.waitForSelector('.oms-adjust-grid');
    await maybeShot(dp, 'v2-d-adjust.png');

    // Desktop sub-sheet check: Wheels (no doubled floating pills, footer anchored near dock bottom)
    await dp.click('[data-adj-group="wheels"]');
    await dp.waitForSelector('.oms-wheel-canvas');
    await dp.waitForTimeout(250);
    assert.equal(await dp.locator('.oms-topbar:visible').count(), 1, 'Desktop topbar must stay visible during sub-sheet');
    assert.equal(await dp.locator('.oms-float-corner:visible').count(), 0, 'Desktop floating corner pills must be hidden');
    const wDock = await dp.locator('.oms-dock').boundingBox();
    const wFoot = await dp.locator('.oms-sub-footer').boundingBox();
    assert.ok(wDock && wFoot && (wDock.y + wDock.height) - (wFoot.y + wFoot.height) <= 90, `Desktop sub-footer not anchored near dock bottom (dockBottom=${wDock?.y + wDock?.height}, footBottom=${wFoot?.y + wFoot?.height})`);
    await assertNoVernierOverlap(dp, 'desktop-wheels');
    await maybeShot(dp, 'v2-d-wheels.png');
    await dp.click('[data-cancel]');

    // Desktop HSL check
    await dp.click('[data-adj-group="hsl"]');
    await dp.waitForSelector('.oms-hsl-card');
    await dp.waitForTimeout(250);
    assert.equal(await dp.locator('.oms-float-corner:visible').count(), 0, 'Desktop floating corner pills must be hidden in HSL');
    const hDock = await dp.locator('.oms-dock').boundingBox();
    const hFoot = await dp.locator('.oms-sub-footer').boundingBox();
    assert.ok(hDock && hFoot && (hDock.y + hDock.height) - (hFoot.y + hFoot.height) <= 90, `Desktop HSL sub-footer not anchored near dock bottom`);
    await assertNoVernierOverlap(dp, 'desktop-hsl');
    await maybeShot(dp, 'v2-d-hsl.png');
    await dp.click('[data-cancel]');

    // Desktop Options sheet
    await dp.click('[data-tb="more"]');
    await dp.waitForSelector('.oms-more-ov');
    await maybeShot(dp, 'v2-d-more.png');
    await dp.click('[data-act="styles"]');
    await dp.waitForSelector('.oms-styles-ov');
    await maybeShot(dp, 'v2-d-styles.png');
    await dp.click('.oms-styles-ov [data-close]');

    assert.deepEqual(dErrors, [], `Desktop errors:\n${dErrors.join('\n')}`);
    await dCtx.close();

    console.log('PASS fresh_e2e: Mobile & Desktop v2 UI verified with 0 errors');
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error('FAIL fresh_e2e:', err);
  process.exit(1);
});
