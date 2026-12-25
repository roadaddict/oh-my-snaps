import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  applyFilmCompression,
  applySubtractiveDensity,
  bakeDehancerLut33,
  evaluateHDCurve,
} from '../../src/engine/dehancer/film-chemistry.ts';
import { DEHANCER_LOOKS } from '../../src/engine/dehancer/dehancer-looks.ts';
import {
  constrainCropRect,
  createDefaultEditState,
  createHistory,
  getPresentState,
  isEditModified,
  pushHistory,
  redoHistory,
  undoHistory,
} from '../../src/engine/edit-math.ts';
import { bakeCurvesTex } from '../../src/engine/fxr-webgl.js';
import { CORE_LOOKS, filterLooks } from '../../src/engine/looks-catalog.ts';
import { parseCubeLut, parseXmpPreset } from '../../src/engine/lut-store.ts';

test('All category strictly excludes Dehancer film stocks and includes full 135-look catalog', () => {
  assert.equal(CORE_LOOKS.length, 135, `Expected 135 calibrated original looks, got ${CORE_LOOKS.length}`);
  assert.equal(DEHANCER_LOOKS.length, 12, `Expected 12 Dehancer stocks, got ${DEHANCER_LOOKS.length}`);

  const all = filterLooks('all', [], []);
  assert.ok(!all.some((l) => l.category === 'dehancer'), 'All must not include Dehancer looks');
  assert.equal(all.length, CORE_LOOKS.length + 1, 'All should show Original + 135 core looks');
  assert.ok(all.some((l) => l.id === 'gold-200'), 'Kodak Gold 200 must be in All');

  const film = filterLooks('film', [], []);
  assert.ok(film.some((l) => l.id === 'gold-200'), 'Kodak Gold 200 must be in Film');

  const dehancer = filterLooks('dehancer', [], []);
  assert.equal(dehancer.length, DEHANCER_LOOKS.length + 1, 'Dehancer folder should show Original + 12 stocks');

  const favs = filterLooks('favs', [], ['dehancer-vision3-500t']);
  assert.ok(favs.some((l) => l.id === 'dehancer-vision3-500t'), 'Favourited Dehancer stock should appear in Favs');
});

test('every CORE_LOOKS lutKey exists on disk in vendor/luts/', () => {
  const missing = [];
  for (const look of CORE_LOOKS) {
    assert.ok(look.lutKey, `Look ${look.id} is missing lutKey`);
    const p = path.resolve('vendor/luts', `${look.lutKey}.bin`);
    if (!fs.existsSync(p)) missing.push(`${look.id} -> ${look.lutKey}.bin`);
  }
  assert.deepEqual(missing, [], `Missing LUT binaries:\n${missing.join('\n')}`);
});

test('Dehancer photochemical math preserves identity, compresses highlights, deepens dye density, and bakes 33^3 LUTs', () => {
  // Film compression: exact identity at 0 and below knee 0.45; compresses bright highlights
  assert.equal(applyFilmCompression(0.92, 0), 0.92);
  assert.equal(applyFilmCompression(0.3, 0.9), 0.3);
  assert.ok(applyFilmCompression(0.95, 0.8) < 0.95, 'Film compression should roll off bright energy');

  // H&D curve: toe lift + monotonic growth + highlight shoulder roll-off
  const toeLow = evaluateHDCurve(0, 0.06, 1.0, 0.4);
  const mid = evaluateHDCurve(0.5, 0.06, 1.0, 0.4);
  const high = evaluateHDCurve(1.0, 0.06, 1.0, 0.4);
  assert.ok(toeLow >= 0.055 && toeLow <= 0.07, `Expected lifted toe ~0.06, got ${toeLow}`);
  assert.ok(mid > toeLow && high > mid, 'H&D curve must remain strictly monotonic');
  assert.ok(high < 1.0, `Expected highlight shoulder below 1.0, got ${high}`);

  // Subtractive CMY density: neutral gray untouched, saturated hue deepened
  const gray = applySubtractiveDensity(0.5, 0.5, 0.5, 0.8);
  assert.deepEqual(gray, [0.5, 0.5, 0.5]);
  const [dr, dg, db] = applySubtractiveDensity(0.9, 0.2, 0.1, 0.8);
  const origLuma = 0.2126 * 0.9 + 0.7152 * 0.2 + 0.0722 * 0.1;
  const denseLuma = 0.2126 * dr + 0.7152 * dg + 0.0722 * db;
  assert.ok(denseLuma < origLuma, 'Subtractive density should darken saturated dye luminance');

  // Bake 33^3 LUT + LRU cache hit + monochrome stocks output neutral R=G=B
  const v500 = DEHANCER_LOOKS.find((l) => l.id === 'dehancer-vision3-500t');
  assert.ok(v500?.chemistry, 'Vision3 500T must define chemistry profile');
  const lut1 = bakeDehancerLut33(v500.id, v500.chemistry, { filmPush: 0.5, colorDensity: 20 });
  const lut2 = bakeDehancerLut33(v500.id, v500.chemistry, { filmPush: 0.5, colorDensity: 20 });
  assert.equal(lut1.length, 33 * 33 * 33 * 3);
  assert.equal(lut1, lut2, 'Identical parameters should hit LRU cache');

  for (const bwId of ['dehancer-double-x', 'dehancer-trix-400']) {
    const bw = DEHANCER_LOOKS.find((l) => l.id === bwId);
    assert.ok(bw?.chemistry, `${bwId} must define chemistry profile`);
    const bwLut = bakeDehancerLut33(bw.id, bw.chemistry, {});
    const idx = (20 * 1089 + 8 * 33 + 12) * 3;
    assert.ok(Math.abs(bwLut[idx] - bwLut[idx + 1]) < 1e-4, `${bwId} must be monochrome R=G`);
    assert.ok(Math.abs(bwLut[idx + 1] - bwLut[idx + 2]) < 1e-4, `${bwId} must be monochrome G=B`);
  }
});

test('bakeCurvesTex is exact identity at fade=0 compression=0 and lifts black toe when faded', () => {
  const idCurves = {
    rgb: [[0, 0], [1, 1]],
    red: [[0, 0], [1, 1]],
    green: [[0, 0], [1, 1]],
    blue: [[0, 0], [1, 1]],
  };
  const idTex = bakeCurvesTex(idCurves, 0, 0);
  assert.equal(idTex[0], 0);
  assert.equal(idTex[128 * 4], 128);
  assert.equal(idTex[255 * 4], 255);

  const fadedTex = bakeCurvesTex(idCurves, 50, 0);
  assert.ok(fadedTex[0] > 15, `expected lifted toe > 15, got ${fadedTex[0]}`);
  assert.ok(fadedTex[255 * 4] >= 250);

  const compTex = bakeCurvesTex(idCurves, 0, 80);
  assert.equal(compTex[0], 0);
  assert.equal(compTex[100 * 4], 100);
  assert.ok(compTex[220 * 4] <= 220, 'highlight compression should pull upper mid/high smoothly');
});

test('edit history undo, redo, and dirty tracking work non-destructively', () => {
  const base = createDefaultEditState(1200, 800);
  assert.equal(isEditModified(base), false);

  let h = createHistory(base);
  const s1 = { ...base, exposure: 0.5 };
  assert.equal(isEditModified(s1), true);
  h = pushHistory(h, s1, 'Exposure');
  assert.equal(getPresentState(h).exposure, 0.5);

  h = undoHistory(h);
  assert.equal(getPresentState(h).exposure, 0);

  h = redoHistory(h);
  assert.equal(getPresentState(h).exposure, 0.5);
});

test('constrainCropRect maintains requested aspect ratio inside unit bounds', () => {
  const rect = constrainCropRect({ x: 0, y: 0, width: 1, height: 1 }, 1, 1600, 800);
  assert.ok(Math.abs(rect.width - 0.5) < 1e-4);
  assert.ok(Math.abs(rect.height - 1) < 1e-4);
  assert.ok(rect.x >= 0 && rect.x + rect.width <= 1 + 1e-6);
});

test('parseCubeLut resamples a 2x2x2 identity .cube to 33^3', () => {
  const cube = [
    'TITLE "Identity Test"',
    'LUT_3D_SIZE 2',
    '0 0 0', '1 0 0', '0 1 0', '1 1 0',
    '0 0 1', '1 0 1', '0 1 1', '1 1 1',
  ].join('\n');
  const parsed = parseCubeLut(cube);
  assert.equal(parsed.title, 'Identity Test');
  assert.equal(parsed.lut.length, 33 * 33 * 33 * 3);
  assert.equal(parsed.lut[0], 0);
  assert.ok(Math.abs(parsed.lut[parsed.lut.length - 1] - 1) < 1e-5);
});

test('parseXmpPreset extracts Lightroom basic adjustments', () => {
  const xmp = `<x:xmpmeta><rdf:Description crs:Exposure2012="0.45" crs:Contrast2012="18" crs:GrainAmount="22"><crs:Name><rdf:Alt><rdf:li xml:lang="x-default">Warm Walk</rdf:li></rdf:Alt></crs:Name></rdf:Description></x:xmpmeta>`;
  const look = parseXmpPreset(xmp, 'warm.xmp');
  assert.equal(look.name, 'Warm Walk');
  assert.equal(look.category, 'custom');
  assert.equal(look.recipeEdits?.exposure, 0.45);
  assert.equal(look.recipeEdits?.contrast, 18);
  assert.equal(look.recipeEdits?.grain, 22);
});
