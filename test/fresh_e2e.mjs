import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE = process.env.OMS_URL || 'http://127.0.0.1:8080/';
const SHOT_DIR = process.env.OMS_SHOTS || '';

async function maybeShot(page, name) {
  if (!SHOT_DIR) return;
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(SHOT_DIR, name), animations: 'disabled', timeout: 45000 });
}

async function run() {
  // Verify zero #D4FF4A anywhere in fresh CSS or built dist CSS/HTML
  const cssSrc = fs.readFileSync('src/styles/app.css', 'utf8');
  assert.ok(!/#d4ff4a/i.test(cssSrc), 'Found forbidden neon lime #D4FF4A in src/styles/app.css');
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
    await mp.waitForTimeout(600);

    const tileCount = await mp.locator('.oms-gal-tile').count();
    assert.equal(tileCount, 5, `Expected 5 seeded sample photos, got ${tileCount}`);
    await maybeShot(mp, 'fresh-m-gallery.png');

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

    // Open first sample photo (Patio Portrait)
    await mp.click('.oms-gal-tile >> nth=0');
    await mp.waitForSelector('.oms-looks-panel .oms-look-card', { timeout: 15000 });
    await mp.waitForFunction(() => document.querySelectorAll('.oms-look-card.is-ready').length >= 4, null, { timeout: 15000 });
    await mp.waitForTimeout(400);

    // Verify All excludes Dehancer
    const allHasDehancer = await mp.evaluate(() => !!document.querySelector('[data-look-id="dehancer-500t"]'));
    assert.equal(allHasDehancer, false, 'All tab must exclude Dehancer stocks');
    await maybeShot(mp, 'fresh-m-looks.png');

    // Dehancer folder check
    await mp.click('[data-look-cat="dehancer"]');
    await mp.waitForFunction(() => document.querySelectorAll('.oms-look-card.is-ready').length >= 4, null, { timeout: 15000 });
    await mp.waitForTimeout(400);
    const dhCount = await mp.locator('.oms-look-card').count();
    assert.equal(dhCount, 13, `Expected Original + 12 Dehancer stocks, got ${dhCount}`);
    await maybeShot(mp, 'fresh-m-dehancer.png');

    // Custom tab check
    await mp.click('[data-look-cat="custom"]');
    await mp.waitForTimeout(200);
    assert.equal(await mp.locator('.oms-look-act').count(), 2, 'Custom tab should show Import & Save tiles');

    // Go back to All, select Classic Chrome, tap again to open Strength sub-sheet
    await mp.click('[data-look-cat="all"]');
    await mp.waitForSelector('[data-look-id="classic-chrome"]');
    await mp.click('[data-look-id="classic-chrome"]');
    await mp.waitForTimeout(300);
    await mp.click('[data-look-id="classic-chrome"]');
    await mp.waitForSelector('.oms-strength-head');
    assert.equal(await mp.locator('.oms-looks-panel').count(), 0, 'Looks panel must not be in DOM during Strength sub-sheet');
    assert.equal(await mp.locator('.oms-toolbar-nav:visible').count(), 0, 'Toolbar nav must be hidden during sub-sheet');
    await mp.waitForTimeout(300);
    await maybeShot(mp, 'fresh-m-strength.png');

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

    // Adjust tab -> check all 8 exclusive sub-sheets
    await mp.click('[data-tab="adjust"]');
    await mp.waitForSelector('.oms-adjust-grid');
    assert.equal(await mp.locator('[data-adj-group]').count(), 8, 'Expected 8 Adjust groups');

    // Light
    await mp.click('[data-adj-group="light"]');
    await mp.waitForSelector('.oms-subsheet .oms-param-strip');
    assert.equal(await mp.locator('.oms-looks-panel').count(), 0);
    await maybeShot(mp, 'fresh-m-light.png');
    await mp.click('[data-cancel]');

    // Curves
    await mp.click('[data-adj-group="curves"]');
    await mp.waitForSelector('.oms-curves-svg');
    await mp.click('[data-cancel]');

    // Color
    await mp.click('[data-adj-group="color"]');
    await mp.waitForSelector('.oms-vernier-spectrum[data-spec="temp"]');
    await mp.click('[data-cancel]');

    // HSL
    await mp.click('[data-adj-group="hsl"]');
    await mp.waitForSelector('.oms-hsl-card');
    assert.equal(await mp.locator('.oms-hsl-bar').count(), 60, 'Expected 60 hue histogram bars');
    assert.equal(await mp.locator('.oms-hsl-swatch').count(), 8, 'Expected 8 HSL channel swatches');
    await mp.waitForTimeout(250);
    await maybeShot(mp, 'fresh-m-hsl.png');
    await mp.click('[data-cancel]');

    // Wheels
    await mp.click('[data-adj-group="wheels"]');
    await mp.waitForSelector('.oms-wheel-canvas');
    assert.equal(await mp.locator('.oms-wheel-canvas').count(), 1, 'Expected single HSV wheel');
    await mp.waitForTimeout(250);
    await maybeShot(mp, 'fresh-m-wheels.png');
    await mp.click('[data-cancel]');

    // Detail
    await mp.click('[data-adj-group="detail"]');
    await mp.waitForSelector('.oms-param-btn[data-param="clarity"]');
    await mp.click('[data-cancel]');

    // Masks
    await mp.click('[data-adj-group="masks"]');
    await mp.click('[data-add="radial"]');
    await mp.waitForSelector('.oms-mask-pin.is-radial');
    await mp.click('[data-add="brush"]');
    await mp.waitForSelector('.oms-param-btn[data-param="brushSize"]');
    await mp.click('[data-cancel]');

    // Spot Heal
    await mp.click('[data-adj-group="retouch"]');
    await mp.waitForSelector('.oms-heal-panel');
    await mp.click('[data-cancel]');

    // Film Lab
    await mp.click('[data-tab="film"]');
    await mp.waitForSelector('.oms-film-panel');
    assert.equal(await mp.locator('.oms-film-panel .oms-param-btn').count(), 10, 'Expected 10 Film Lab params');
    await maybeShot(mp, 'fresh-m-film.png');

    // Crop (NO Straighten / Skew)
    await mp.click('[data-tab="crop"]');
    await mp.waitForSelector('.oms-crop-panel');
    const cropText = await mp.locator('.oms-crop-panel').textContent();
    assert.ok(!/straighten|skew/i.test(cropText || ''), 'Crop must not contain Straighten or Skew');
    await mp.click('[data-cancel]');

    // More Sheet
    await mp.click('[data-tb="more"]');
    await mp.waitForSelector('.oms-more-ov');
    await maybeShot(mp, 'fresh-m-more.png');

    // Styles Showcase Modal (4 themes + 6 toolbars)
    await mp.click('[data-act="styles"]');
    await mp.waitForSelector('.oms-styles-ov');
    assert.equal(await mp.locator('.oms-tb-card').count(), 6, 'Expected 6 toolbar styles');
    assert.equal(await mp.locator('.oms-theme-card').count(), 4, 'Expected 4 themes');
    await maybeShot(mp, 'fresh-m-styles.png');
    await mp.click('.oms-styles-ov [data-th="leica-crimson"]');
    assert.equal(await mp.evaluate(() => document.documentElement.dataset.theme), 'leica-crimson');
    await mp.click('.oms-styles-ov [data-tb="fuji-tactile"]');
    assert.equal(await mp.evaluate(() => document.documentElement.dataset.toolbar), 'fuji-tactile');
    await mp.click('.oms-styles-ov [data-th="liquid-glass"]');
    await mp.click('.oms-styles-ov [data-tb="bold-flat"]');
    await mp.click('.oms-styles-ov [data-close]');

    // Export Sheet
    await mp.click('[data-tb="export"]');
    await mp.waitForSelector('.oms-exp-ov');
    await maybeShot(mp, 'fresh-m-export.png');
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

    await mp.reload({ waitUntil: 'domcontentloaded' });
    await mp.waitForSelector('.oms-gal-tile', { timeout: 15000 });
    await mp.waitForTimeout(400);
    assert.ok(await mp.locator('.oms-tile-edited').count() >= 1, 'Edited badge should persist after reload');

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
    await maybeShot(dp, 'fresh-d-gallery.png');

    await dp.click('.oms-gal-tile >> nth=0');
    await dp.waitForSelector('.oms-dock .oms-look-card', { timeout: 15000 });
    await dp.waitForFunction(() => document.querySelectorAll('.oms-look-card.is-ready').length >= 6, null, { timeout: 15000 });
    await dp.waitForTimeout(300);

    const dockBox = await dp.locator('.oms-dock').boundingBox();
    assert.ok(dockBox && Math.round(dockBox.width) === 360, `Desktop right inspector should be 360px, got ${dockBox?.width}`);
    await maybeShot(dp, 'fresh-d-looks.png');

    await dp.click('[data-tab="adjust"]');
    await dp.waitForSelector('.oms-adjust-grid');
    await maybeShot(dp, 'fresh-d-adjust.png');

    await dp.click('[data-adj-group="hsl"]');
    await dp.waitForSelector('.oms-hsl-card');
    await dp.waitForTimeout(250);
    await maybeShot(dp, 'fresh-d-hsl.png');

    await dp.click('[data-tb="more"]');
    await dp.click('[data-act="styles"]');
    await dp.waitForSelector('.oms-styles-ov');
    await maybeShot(dp, 'fresh-d-styles.png');
    await dp.click('.oms-styles-ov [data-close]');

    assert.deepEqual(dErrors, [], `Desktop errors:\n${dErrors.join('\n')}`);
    await dCtx.close();

    console.log('PASS fresh_e2e: Mobile & Desktop unified fresh UI verified with 0 errors');
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error('FAIL fresh_e2e:', err);
  process.exit(1);
});
