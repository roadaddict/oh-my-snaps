import assert from 'node:assert/strict';
import test from 'node:test';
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
import { DEHANCER_LOOKS } from '../../src/engine/dehancer/dehancer-looks.ts';
import { filterLooks } from '../../src/engine/looks-catalog.ts';
import { parseCubeLut, parseXmpPreset } from '../../src/engine/lut-store.ts';

test('All category strictly excludes Dehancer film stocks', () => {
  const all = filterLooks('all', [], []);
  assert.ok(!all.some((l) => l.category === 'dehancer'), 'All must not include Dehancer looks');

  const dehancer = filterLooks('dehancer', [], []);
  assert.equal(dehancer.length, DEHANCER_LOOKS.length + 1, 'Dehancer folder should show Original + 12 stocks');

  const favs = filterLooks('favs', [], ['dehancer-500t']);
  assert.ok(favs.some((l) => l.id === 'dehancer-500t'), 'Favourited Dehancer stock should appear in Favs');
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
