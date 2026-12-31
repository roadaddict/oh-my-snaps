import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  applyFilmCompression,
  applySubtractiveDensity,
  bakeDehancerLut33,
  bakeDehancerNegativeLut33,
  bakePrintMediumLut33,
  evaluateHDCurve,
  processChemicalPixel,
  processNegativePixel,
  processPrintMediumPixel,
  resolveFilmGrainParams,
} from '../../src/engine/dehancer/film-chemistry.ts';
import { DEHANCER_LOOKS } from '../../src/engine/dehancer/dehancer-looks.ts';
import {
  DEFAULT_FILM_CONTROLS,
  HSL_CHANNELS,
  applyLookSelection,
  clampHueToChannel,
  computeHueHistogram,
  constrainCropRect,
  createDefaultEditState,
  createHistory,
  getGraphHueSpans,
  getPresentState,
  graphXToHue,
  hitTestMaskAtPoint,
  hueToGraphX,
  hueToNearestChannel,
  hydrateEditState,
  hydrateHistory,
  isEditModified,
  isHslModified,
  pushHistory,
  redoHistory,
  undoHistory,
} from '../../src/engine/edit-math.ts';
import { bakeCurvesTex } from '../../src/engine/fxr-webgl.js';
import { CORE_LOOKS, filterLooks, ORIGINAL_LOOK } from '../../src/engine/looks-catalog.ts';
import { applyRecipeToThumbPixels, parseCubeLut, parseXmpPreset, sampleLut33 } from '../../src/engine/lut-store.ts';
import { isSupportedPhotoFile, sniffHeifContainer } from '../../src/engine/decoder.ts';
import { pcWeight } from '../../src/ts/color/hsl-pointcolor.ts';
import { WHEEL_NOTCH_PX, WHEEL_SMOOTH_PX, WHEEL_STEP_COOLDOWN_MS, createWheelAccumulator, createZeroDetent, fmtDialValue, parseDialInput, resolveZeroSnapTarget } from '../../src/ui/tactile-dial.ts';
import { computeClippingFlags } from '../../src/ui/histogram-view.ts';
import { shouldDockDesktopPad } from '../../src/ui/tactile-pad.ts';
import { formatColorMatchSummary } from '../../src/ui/panels/color-match-panel.ts';
import { resolveCategoryForLook } from '../../src/ui/panels/looks-panel.ts';

test('All category strictly excludes Dehancer film stocks and includes pruned 119-look catalog', () => {
  assert.equal(CORE_LOOKS.length, 119, `Expected 119 calibrated original looks after pruning 16 harsh/inverted LUTs, got ${CORE_LOOKS.length}`);
  assert.equal(DEHANCER_LOOKS.length, 12, `Expected 12 Dehancer stocks, got ${DEHANCER_LOOKS.length}`);
  assert.equal(CORE_LOOKS.filter((l) => l.category === 'film').length, 68, 'Film category must remain untouched at 68 looks');
  assert.equal(CORE_LOOKS.filter((l) => l.category === 'bw').length, 15, 'B&W category must remain untouched at 15 looks');

  const removedIds = [
    'fp100c-fujiflex-new',
    'instax-color-fujiflex-new',
    'spektra-fuji-provia-100f',
    'spektra-fuji-velvia-100',
    'spektra-kodak-ektachrome-100',
    'spektra-kodak-kodachrome-64',
    'ambrotype-by-anatolee-green',
    'lomochrome-purple-xr-100-400-iso100',
    'lomochrome-purple-xr-100-400-iso200',
    'lomochrome-purple-xr-100-400-iso400',
    'polaroid-type-100-sepia-exp-2009',
    'adox-color-implosion-100',
    'fujichrome-cdu-ii-cross',
    'orwo-chrom-ut21-daylight-exp-1992',
    'fuji-reala-500d-exp-2013',
    'fuji-eterna-vivid-500-exp-2013',
  ];
  for (const id of removedIds) {
    assert.ok(!CORE_LOOKS.some((l) => l.id === id), `Harsh/inverted look ${id} should be removed`);
  }

  const all = filterLooks('all', [], []);
  assert.ok(!all.some((l) => l.category === 'dehancer'), 'All must not include Dehancer looks');
  assert.equal(all.length, CORE_LOOKS.length + 1, 'All should show Original + 119 core looks');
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

test('unified HSL helpers map hues accurately and clamp Red wraparound across 360/0', () => {
  assert.equal(hueToNearestChannel(205), 'blue');
  assert.equal(hueToNearestChannel(23), 'orange');
  assert.equal(hueToNearestChannel(355), 'red');
  assert.equal(hueToNearestChannel(2), 'red');

  // Red territory spans [-19, +9] around 4° => [345..13]
  assert.equal(clampHueToChannel(350, 'red'), 350);
  assert.equal(clampHueToChannel(300, 'red'), 345);
  assert.equal(clampHueToChannel(40, 'red'), 13);
  assert.equal(clampHueToChannel(205, 'blue'), 205);
  assert.equal(clampHueToChannel(160, 'blue'), 197);
  assert.equal(clampHueToChannel(280, 'blue'), 246);
});

test('band-aligned hue graph coordinates map every swatch 1:1 with its spectrum column', () => {
  for (let k = 0; k < HSL_CHANNELS.length; k++) {
    const ch = HSL_CHANNELS[k];
    const centerX = hueToGraphX(ch.hueDeg);
    assert.ok(Math.abs(centerX - (k + 0.5) / 8) < 1e-6, `${ch.id} centerX=${centerX} expected ${(k + 0.5) / 8}`);

    for (const t of [0.1, 0.5, 0.9]) {
      const x = (k + t) / 8;
      assert.equal(hueToNearestChannel(graphXToHue(x)), ch.id, `x=${x} should map to ${ch.id}`);
    }
  }

  for (const h of [345, 355, 0, 4, 13, 23, 52, 125, 176, 202, 218, 274, 325]) {
    const rt = graphXToHue(hueToGraphX(h));
    const diff = Math.abs((((rt - h) % 360) + 540) % 360 - 180);
    assert.ok(diff < 1e-6, `round-trip failed for hue ${h}: got ${rt}`);
  }

  const blueX = hueToGraphX(202);
  assert.ok(blueX >= 0.625 && blueX < 0.75, `Blues 202° should sit inside Blue swatch [0.625, 0.75), got ${blueX}`);

  const blueSpans = getGraphHueSpans(202, 26);
  assert.equal(blueSpans.length, 1, 'Blue 202° ± 26° should be a single contiguous span');

  const redSpans = getGraphHueSpans(4, 22);
  assert.equal(redSpans.length, 2, 'Red 4° ± 22° crosses -15.5°/344.5° seam into two spans');

  const makeSolid = (r, g, b) => {
    const buf = new Uint8ClampedArray(16 * 4);
    for (let i = 0; i < buf.length; i += 4) {
      buf[i] = r;
      buf[i + 1] = g;
      buf[i + 2] = b;
      buf[i + 3] = 255;
    }
    return buf;
  };
  const peakBin = (hist) => hist.indexOf(Math.max(...hist));

  // Pure red (0°), red-magenta wrap (350°), orange (~23°), and cyan-blue (~202°)
  const redPeak = peakBin(computeHueHistogram(makeSolid(255, 0, 0), 64));
  const wrapRedPeak = peakBin(computeHueHistogram(makeSolid(255, 0, 42), 64));
  const orangePeak = peakBin(computeHueHistogram(makeSolid(255, 98, 0), 64));
  const bluePeak = peakBin(computeHueHistogram(makeSolid(0, 162, 255), 64));
  assert.ok(redPeak >= 0 && redPeak <= 7, `red peak bin ${redPeak} should be in [0..7]`);
  assert.ok(wrapRedPeak >= 0 && wrapRedPeak <= 7, `wrap red peak bin ${wrapRedPeak} should be in [0..7]`);
  assert.ok(orangePeak >= 8 && orangePeak <= 15, `orange peak bin ${orangePeak} should be in [8..15]`);
  assert.ok(bluePeak >= 40 && bluePeak <= 47, `blue 202° peak bin ${bluePeak} should be in [40..47]`);
});

test('hydrateEditState migrates legacy single-slot pointColor into the nearest independent HSL tone', () => {
  const hydrated = hydrateEditState({
    pointColor: {
      active: true,
      targetHue: 205,
      targetSat: 0.55,
      targetLum: 0.5,
      hex: '#3E8EC4',
      range: 28,
      hueShift: -43,
      satShift: 31,
      lumShift: 0,
    },
  });
  assert.equal(hydrated.pointColor.active, false);
  assert.equal(hydrated.hsl.blue.targetHue, 205);
  assert.equal(hydrated.hsl.blue.hue, -43);
  assert.equal(hydrated.hsl.blue.saturation, 31);
  assert.equal(hydrated.hsl.blue.range, 28);
  assert.equal(hydrated.hsl.orange.hue, 0);
  assert.equal(isHslModified(hydrated), true);
});

test('pcWeight bypasses saturation-distance narrowing when s < 0 while keeping neutral protection', () => {
  const wideRule = { h: 205 / 360, s: -1, range: 20, smoothness: 55 };
  assert.equal(pcWeight(205 / 360, 0.0, wideRule), 0, 'Pure neutral gray stays protected');
  assert.ok(pcWeight(205 / 360, 0.35, wideRule) > 0.9, 'Low-medium saturation included');
  assert.ok(pcWeight(205 / 360, 0.95, wideRule) > 0.9, 'High saturation included');
  assert.equal(pcWeight(25 / 360, 0.85, wideRule), 0, 'Opposite hue excluded');
});

test('resolveFilmGrainParams derives stock-specific grainChroma (0 for B&W, scaled for slide/color)', () => {
  const edits = { grain: 25, grainSize: 1.5, pushPull: 0, lookStrength: 100 };

  for (const id of ['dehancer-double-x', 'dehancer-trix-400']) {
    const look = DEHANCER_LOOKS.find((l) => l.id === id);
    assert.ok(look, `Missing Dehancer B&W look ${id}`);
    assert.equal(resolveFilmGrainParams(edits, look).chroma, 0, `${id} must use pure monochrome silver grain`);
  }

  for (const id of ['acros-100', 'ilford-hp5-plus-400']) {
    const look = CORE_LOOKS.find((l) => l.id === id);
    assert.ok(look, `Missing Core B&W look ${id}`);
    assert.equal(resolveFilmGrainParams(edits, look).chroma, 0, `${id} must use pure monochrome silver grain`);
  }

  for (const id of ['dehancer-kodachrome-64', 'dehancer-velvia-50', 'dehancer-ektar-100']) {
    const look = DEHANCER_LOOKS.find((l) => l.id === id);
    assert.ok(look, `Missing Dehancer stock ${id}`);
    const ch = resolveFilmGrainParams(edits, look).chroma;
    assert.ok(ch > 0.3 && ch < 0.6, `${id} expected intermediate chroma (0.3..0.6), got ${ch}`);
  }

  for (const look of [
    DEHANCER_LOOKS.find((l) => l.id === 'dehancer-gold-200'),
    DEHANCER_LOOKS.find((l) => l.id === 'dehancer-cinestill-800t'),
    ORIGINAL_LOOK,
    CORE_LOOKS.find((l) => l.id === 'portra-400'),
  ]) {
    assert.ok(look, 'Expected color look to exist');
    assert.equal(resolveFilmGrainParams(edits, look).chroma, 1, `${look.id} should use full color grain chroma`);
  }
});

test('split Dehancer negative and print stages compose identically to processChemicalPixel and cache cleanly', () => {
  const v500 = DEHANCER_LOOKS.find((l) => l.id === 'dehancer-vision3-500t');
  assert.ok(v500?.chemistry, 'Vision3 500T must define chemistry profile');

  const samples = [
    [0.12, 0.12, 0.12],
    [0.45, 0.32, 0.25],
    [0.2, 0.58, 0.72],
    [0.86, 0.78, 0.65],
  ];
  for (const [r, g, b] of samples) {
    const full = processChemicalPixel(r, g, b, v500.chemistry, 0.85, {
      filmPush: 0.5,
      colorDensity: 20,
      filmCompression: 15,
    });
    const neg = processNegativePixel(r, g, b, v500.chemistry, 0.85, {
      filmPush: 0.5,
      colorDensity: 20,
      filmCompression: 15,
    });
    const composed = processPrintMediumPixel(neg[0], neg[1], neg[2], v500.chemistry.printMedium, 0.85);
    for (let k = 0; k < 3; k++) {
      assert.ok(Math.abs(full[k] - composed[k]) < 1e-6, `Stage mismatch on channel ${k}: ${full[k]} vs ${composed[k]}`);
    }
  }

  const negA = bakeDehancerNegativeLut33(v500.id, v500.chemistry, {
    filmPush: 0.5,
    colorDensity: 20,
    printMediumOverride: 'kodak-2383',
  });
  const negB = bakeDehancerNegativeLut33(v500.id, v500.chemistry, {
    filmPush: 0.5,
    colorDensity: 20,
    printMediumOverride: 'linear-scan',
  });
  assert.equal(negA.length, 33 * 33 * 33 * 3);
  assert.equal(negA, negB, 'Negative LUT cache key must ignore print medium override');

  const print2383 = bakePrintMediumLut33('kodak-2383');
  const printScan = bakePrintMediumLut33('linear-scan');
  assert.equal(print2383, bakePrintMediumLut33('kodak-2383'), 'Print LUT should be cached');
  assert.notEqual(print2383, printScan, 'Distinct print media must produce distinct cached LUTs');

  const sh2383 = sampleLut33(print2383, 0.15, 0.15, 0.15);
  const hi2383 = sampleLut33(print2383, 0.85, 0.85, 0.85);
  assert.ok(sh2383[2] > sh2383[0], 'Kodak 2383 shadows should split cool (B > R)');
  assert.ok(hi2383[0] > hi2383[2], 'Kodak 2383 highlights should split warm (R > B)');

  const midScan = sampleLut33(printScan, 0.5, 0.5, 0.5);
  assert.ok(Math.abs(midScan[0] - midScan[1]) < 1e-5 && Math.abs(midScan[1] - midScan[2]) < 1e-5, 'Linear Scan print must stay neutral on neutral input');

  // Verify split 33^3 LUT composition matches direct 6-stage processChemicalPixel within trilinear tolerance
  for (const [r, g, b] of samples) {
    const direct = processChemicalPixel(r, g, b, v500.chemistry, 1, {
      filmPush: 0.5,
      colorDensity: 20,
    });
    const nr = sampleLut33(negA, r, g, b);
    const split = sampleLut33(print2383, nr[0], nr[1], nr[2]);
    for (let k = 0; k < 3; k++) {
      assert.ok(Math.abs(direct[k] - split[k]) < 0.02, `Split LUT delta too large on channel ${k}: ${direct[k]} vs ${split[k]}`);
    }
  }
});

test('resolveFilmGrainParams couples developer pushPull smoothly to grain amount and size without jumping format', () => {
  const v500 = DEHANCER_LOOKS.find((l) => l.id === 'dehancer-vision3-500t');
  assert.ok(v500, 'Vision3 500T must exist');

  // Both Dehancer stock grain (22) and user grain (30) on ORIGINAL_LOOK scale smoothly with pushPull
  const cases = [
    { look: v500, grain: v500.defaultGrain ?? 22, base: 22 },
    { look: ORIGINAL_LOOK, grain: 30, base: 30 },
  ];
  for (const { look, grain, base } of cases) {
    const pull = resolveFilmGrainParams({ grain, grainSize: 1.5, pushPull: -2, lookStrength: 100 }, look);
    const norm = resolveFilmGrainParams({ grain, grainSize: 1.5, pushPull: 0, lookStrength: 100 }, look);
    const push = resolveFilmGrainParams({ grain, grainSize: 1.5, pushPull: 2, lookStrength: 100 }, look);

    assert.equal(norm.enabled, true);
    assert.equal(norm.amount, base);
    assert.ok(Math.abs(norm.size - 1.5 * 3.33) < 1e-6);
    assert.equal(pull.format, norm.format);
    assert.equal(push.format, norm.format);
    assert.ok(pull.amount < norm.amount && norm.amount < push.amount, 'Grain amount must scale monotonically with pushPull');
    assert.ok(pull.size < norm.size && norm.size < push.size, 'Grain clump size must scale monotonically with pushPull');
    assert.ok(Math.abs(push.amount / norm.amount - Math.pow(1.22, 2)) < 1e-4);
    assert.ok(Math.abs(pull.amount / norm.amount - Math.pow(1.22, -2)) < 1e-4);
    assert.ok(Math.abs(push.size / norm.size - Math.pow(1.14, 2)) < 1e-4);
    assert.ok(Math.abs(pull.size / norm.size - Math.pow(1.14, -2)) < 1e-4);
  }

  // Zero grain disables grain on BOTH Original and Lab stocks (no hidden floor)
  const offOrig = resolveFilmGrainParams({ grain: 0, grainSize: 1.5, pushPull: 2, lookStrength: 100 }, ORIGINAL_LOOK);
  assert.equal(offOrig.enabled, false);
  assert.equal(offOrig.amount, 0);
  const offLab = resolveFilmGrainParams({ grain: 0, grainSize: 1.5, pushPull: 0, lookStrength: 100 }, v500);
  assert.equal(offLab.enabled, false);
  assert.equal(offLab.amount, 0);
});

test('applyRecipeToThumbPixels renders identity on empty recipe and transforms exposure, saturation, and base LUTs', () => {
  const src = new Uint8ClampedArray([
    120, 60, 40, 255,
    40, 140, 200, 255,
    180, 180, 180, 255,
  ]);

  // Empty recipe preserves pixels identically
  const identity = applyRecipeToThumbPixels(src, {});
  assert.deepEqual(Array.from(identity), Array.from(src));

  // Exposure +1.0 brightens midtone pixels
  const bright = applyRecipeToThumbPixels(src, { exposure: 1.0 });
  assert.ok(bright[0] > src[0] && bright[4] > src[4], 'Exposure +1.0 must brighten thumbnail pixels');
  assert.equal(bright[3], 255);

  // Saturation -100 yields strictly monochrome R=G=B
  const desat = applyRecipeToThumbPixels(src, { saturation: -100 });
  for (let i = 0; i < desat.length; i += 4) {
    assert.equal(desat[i], desat[i + 1], 'Desaturated R must equal G');
    assert.equal(desat[i + 1], desat[i + 2], 'Desaturated G must equal B');
  }

  // Tri-X 400 base LUT yields strictly monochrome silver pixels
  const trix = DEHANCER_LOOKS.find((l) => l.id === 'dehancer-trix-400');
  assert.ok(trix?.chemistry, 'Tri-X 400 must define chemistry profile');
  const trixLut = bakeDehancerLut33(trix.id, trix.chemistry, {});
  const trixOut = applyRecipeToThumbPixels(src, { lookStrength: 100 }, { baseLut: trixLut, isChemBase: true });
  for (let i = 0; i < trixOut.length; i += 4) {
    assert.equal(trixOut[i], trixOut[i + 1], 'Tri-X base LUT thumb R must equal G');
    assert.equal(trixOut[i + 1], trixOut[i + 2], 'Tri-X base LUT thumb G must equal B');
  }
});

test('hydrateHistory preserves mid-stack undo/redo, synthesizes Original for legacy edited photos, and reconciles divergence', () => {
  const def = createDefaultEditState(1200, 800);

  // 1. Multi-step mid-history round-trip (index = 1 of 3 -> both Undo and Redo active)
  let h = createHistory(def);
  const s1 = { ...def, exposure: 0.5 };
  const s2 = { ...def, exposure: 0.5, contrast: 25 };
  h = pushHistory(h, s1, 'Exposure');
  h = pushHistory(h, s2, 'Contrast');
  h = undoHistory(h); // index = 1 (s1)
  const restored = hydrateHistory(h, s1, 1200, 800);
  assert.equal(restored.entries.length, 3);
  assert.equal(restored.index, 1);
  assert.equal(getPresentState(restored).exposure, 0.5);
  assert.equal(getPresentState(undoHistory(restored)).exposure, 0);
  assert.equal(getPresentState(redoHistory(restored)).contrast, 25);

  // 2. Legacy edited photo without stored history -> [Original, Previous edits] at index 1
  const legacyEdits = { ...def, exposure: 0.75 };
  const legacy = hydrateHistory(undefined, legacyEdits, 1200, 800);
  assert.equal(legacy.entries.length, 2);
  assert.equal(legacy.index, 1);
  assert.equal(legacy.entries[0].label, 'Original');
  assert.equal(legacy.entries[1].label, 'Previous edits');
  assert.equal(getPresentState(legacy).exposure, 0.75);
  assert.equal(getPresentState(undoHistory(legacy)).exposure, 0);

  // 3. Unedited photo without stored history -> single [Original] at index 0
  const fresh = hydrateHistory(undefined, def, 1200, 800);
  assert.equal(fresh.entries.length, 1);
  assert.equal(fresh.index, 0);
  assert.equal(fresh.entries[0].label, 'Original');

  // 4. Divergent currentEdits appends 'Restored edits' on top of active index
  const diverged = { ...s1, shadows: 30 };
  const reconciled = hydrateHistory(restored, diverged, 1200, 800);
  assert.equal(reconciled.entries.length, 3);
  assert.equal(reconciled.index, 2);
  assert.equal(reconciled.entries[2].label, 'Restored edits');
  assert.equal(getPresentState(reconciled).shadows, 30);
});

import { inscribedRotateScale, isCropModified } from '../../src/engine/edit-math.ts';
import { autoEnhanceParams } from '../../src/ts/color/auto-enhance.ts';

test('inscribedRotateScale prevents black corners and is symmetric for +/- straighten angles', () => {
  assert.equal(inscribedRotateScale(1200, 800, 0), 1);
  const pos = inscribedRotateScale(1200, 800, 10);
  const neg = inscribedRotateScale(1200, 800, -10);
  assert.ok(pos > 1.1 && pos < 1.5, `Expected realistic auto-zoom factor, got ${pos}`);
  assert.equal(pos, neg, 'Scale must be symmetric for +/- angles');
});

test('hydrateEditState defaults straighten and mask highlights/shadows and isCropModified tracks straighten', () => {
  const def = createDefaultEditState(1200, 800);
  assert.equal(def.crop.straighten, 0);
  assert.equal(isCropModified(def), false);

  const hydrated = hydrateEditState({
    crop: { ...def.crop, straighten: -1.6 },
    masks: [{
      id: 'm1',
      name: 'Spot 1',
      type: 'radial',
      enabled: true,
      inverted: false,
      x: 0.5,
      y: 0.5,
      radiusX: 0.2,
      radiusY: 0.2,
      angle: 0,
      feather: 60,
      brushSize: 40,
      exposure: 0.5,
      contrast: 0,
      temperature: 0,
      saturation: 0,
    }],
  }, 1200, 800);
  assert.equal(hydrated.crop.straighten, -1.6);
  assert.equal(isCropModified(hydrated), true);
  assert.equal(hydrated.masks[0].highlights, 0);
  assert.equal(hydrated.masks[0].shadows, 0);
});

test('autoEnhanceParams returns valid finite adjustments for dark and bright frames', () => {
  const makeImg = (v) => {
    const out = new Uint8ClampedArray(32 * 32 * 4);
    for (let i = 0; i < out.length; i += 4) {
      out[i] = v;
      out[i + 1] = v;
      out[i + 2] = v;
      out[i + 3] = 255;
    }
    return out;
  };
  const dark = autoEnhanceParams(makeImg(28));
  const bright = autoEnhanceParams(makeImg(225));
  for (const k of ['exp', 'con', 'hi', 'sh', 'wh', 'bl', 'temp', 'tint', 'vib']) {
    assert.ok(Number.isFinite(dark[k]), `dark.${k} must be finite`);
    assert.ok(Number.isFinite(bright[k]), `bright.${k} must be finite`);
  }
  assert.ok(dark.exp > bright.exp, `Expected dark frame exp (${dark.exp}) > bright frame exp (${bright.exp})`);
});

test('pushHistory preserves unedited Original root at index 0 past 80 entries', () => {
  const def = createDefaultEditState(1200, 800);
  let h = createHistory(def);
  for (let i = 1; i <= 95; i++) {
    h = pushHistory(h, { ...def, exposure: Number(((i % 19) * 0.05).toFixed(2)), contrast: i }, `Edit ${i}`);
  }
  assert.equal(h.entries.length, 80);
  assert.equal(h.index, 79);
  assert.equal(h.entries[0].label, 'Original');
  assert.equal(isEditModified(h.entries[0].state), false);
  while (h.index > 0) h = undoHistory(h);
  assert.equal(h.index, 0);
  assert.equal(isEditModified(getPresentState(h)), false);
});

test('hydrateHistory heals modified root entries and pins Original during >80 trim', () => {
  const def = createDefaultEditState(1200, 800);
  const edited = { ...def, exposure: 0.6, contrast: 20 };

  // Single modified entry masquerading as Original
  const singleCorrupt = { entries: [{ label: 'Original', state: edited, ts: 100 }], index: 0 };
  const healedSingle = hydrateHistory(singleCorrupt, edited, 1200, 800);
  assert.equal(healedSingle.entries.length, 2);
  assert.equal(healedSingle.index, 1);
  assert.equal(healedSingle.entries[0].label, 'Original');
  assert.equal(isEditModified(healedSingle.entries[0].state), false);
  assert.equal(healedSingle.entries[1].label, 'Previous edits');
  assert.equal(isEditModified(getPresentState(undoHistory(healedSingle))), false);

  // Truncated multi-entry history (>80) whose root is already modified and active index is mid-stack
  const bigEntries = Array.from({ length: 90 }, (_, i) => ({
    label: `Step ${i + 1}`,
    state: { ...def, contrast: i + 1 },
    ts: 200 + i,
  }));
  const midIdx = 45;
  const healedBig = hydrateHistory({ entries: bigEntries, index: midIdx }, bigEntries[midIdx].state, 1200, 800);
  assert.equal(healedBig.entries.length, 80);
  assert.equal(healedBig.entries[0].label, 'Original');
  assert.equal(isEditModified(healedBig.entries[0].state), false);
  assert.equal(getPresentState(healedBig).contrast, bigEntries[midIdx].state.contrast);
});

test('isEditModified detects non-default grainSize edits', () => {
  const def = createDefaultEditState(1200, 800);
  assert.equal(isEditModified(def), false);
  assert.equal(isEditModified({ ...def, grainSize: 2.2 }), true);
  assert.equal(isEditModified({ ...def, grainSize: 1.52 }), false);
});

test('hitTestMaskAtPoint selects spots inside footprint, near rim, overlapping center, linear, and brush', () => {
  const base = {
    enabled: true,
    inverted: false,
    feather: 55,
    brushSize: 40,
    exposure: 0,
    contrast: 0,
    temperature: 0,
    highlights: 0,
    shadows: 0,
    saturation: 0,
  };
  const r1 = { ...base, id: 'r1', name: 'Spot 1', type: 'radial', x: 0.3, y: 0.5, radiusX: 0.14, radiusY: 0.18, angle: 0 };
  const r2 = { ...base, id: 'r2', name: 'Spot 2', type: 'radial', x: 0.42, y: 0.5, radiusX: 0.14, radiusY: 0.18, angle: 0 };
  const lin = { ...base, id: 'l1', name: 'Grad 1', type: 'linear', x: 0.78, y: 0.3, radiusX: 0.2, radiusY: 0.2, angle: 0 };
  const br = { ...base, id: 'b1', name: 'Brush 1', type: 'brush', x: 0.5, y: 0.5, radiusX: 0.2, radiusY: 0.2, angle: 0, strokes: [{ x: 0.2, y: 0.85, r: 0.04 }] };
  const all = [r1, r2, lin, br];

  // Inside radial spot away from its center pin
  assert.equal(hitTestMaskAtPoint(0.2, 0.5, 400, 300, all)?.id, 'r1');

  // Within ~15px outside radial rim hits via near-rim fallback
  assert.equal(hitTestMaskAtPoint(0.3, 0.5 - 0.18 - 0.05, 400, 300, all)?.id, 'r1');

  // Overlapping region chooses closer center
  assert.equal(hitTestMaskAtPoint(0.39, 0.5, 400, 300, [r1, r2])?.id, 'r2');

  // Excluding active spot lets overlapping inactive spot win
  assert.equal(hitTestMaskAtPoint(0.39, 0.5, 400, 300, [r1, r2], 'r2')?.id, 'r1');

  // Far empty corner returns null
  assert.equal(hitTestMaskAtPoint(0.03, 0.03, 400, 300, all), null);

  // Linear center/endpoint/line hits cleanly
  assert.equal(hitTestMaskAtPoint(0.78, 0.32, 400, 300, all)?.id, 'l1');

  // Brush stroke hit
  assert.equal(hitTestMaskAtPoint(0.22, 0.86, 400, 300, all)?.id, 'b1');
});

test('applyLookSelection couples Lab/Film defaults, replaces on switch, flushes all Film controls on Original, and preserves crop', () => {
  const def = createDefaultEditState(1200, 800);
  const cine = DEHANCER_LOOKS.find((l) => l.id === 'dehancer-cinestill-800t');
  const labPortra = DEHANCER_LOOKS.find((l) => l.id === 'dehancer-portra-400');
  const filmGold = CORE_LOOKS.find((l) => l.id === 'gold-200');
  const coreCine = CORE_LOOKS.find((l) => l.id === 'cinestill-800t');
  assert.ok(cine && labPortra && filmGold && coreCine, 'Missing required catalog looks');

  // Selecting Lab CineStill 800T couples grain/halation/bloom/printMedium directly into EditState
  const withCine = applyLookSelection(def, ORIGINAL_LOOK, cine, 1200, 800);
  assert.equal(withCine.lookId, cine.id);
  assert.equal(withCine.grain, 26);
  assert.equal(withCine.halation, 54);
  assert.equal(withCine.bloom, 18);
  assert.equal(withCine.printMedium, 'kodak-2383');

  // Switching Lab CineStill 800T -> Lab Portra 400 replaces coupled optical/print profile cleanly
  const withPortra = applyLookSelection(withCine, cine, labPortra, 1200, 800);
  assert.equal(withPortra.lookId, labPortra.id);
  assert.equal(withPortra.grain, 16);
  assert.equal(withPortra.halation, 0);
  assert.equal(withPortra.bloom, 0);
  assert.equal(withPortra.printMedium, 'kodak-endura');

  // Selecting flagship Film Gold 200 couples grain without overriding its baked paper LUT
  const withGold = applyLookSelection(withPortra, labPortra, filmGold, 1200, 800);
  assert.equal(withGold.grain, 20);
  assert.equal(withGold.halation, 0);
  assert.equal(withGold.bloom, 0);
  assert.equal(withGold.printMedium, 'auto');

  // Selecting CORE_LOOKS CineStill 800T couples its stock defaults
  const withCoreCine = applyLookSelection(def, ORIGINAL_LOOK, coreCine, 1200, 800);
  assert.equal(withCoreCine.grain, 30);
  assert.equal(withCoreCine.halation, 65);
  assert.equal(withCoreCine.bloom, 50);
  assert.equal(withCoreCine.printMedium, 'kodak-2383');

  // Returning to Original flushes ALL 11 Film controls even if customized, preserving Light/Colour/Crop
  const customCrop = { ...def.crop, rect: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 } };
  const heavilyEdited = {
    ...withCoreCine,
    exposure: 0.7,
    temperature: 15,
    crop: customCrop,
    pushPull: 1.2,
    filmDensity: 40,
    filmCompression: 35,
    halation: 80,
    grainSize: 2.3,
    fade: 25,
    vignette: -30,
    lightLeak: 20,
    printMedium: 'fuji-3513',
  };
  const backToOrig = applyLookSelection(heavilyEdited, coreCine, ORIGINAL_LOOK, 1200, 800);
  assert.equal(backToOrig.lookId, 'original');
  for (const [key, val] of Object.entries(DEFAULT_FILM_CONTROLS)) {
    assert.equal(backToOrig[key], val, `Original must flush Film control ${key} to ${val}`);
  }
  assert.equal(backToOrig.exposure, 0.7, 'Original must preserve Light exposure');
  assert.equal(backToOrig.temperature, 15, 'Original must preserve Colour temperature');
  assert.deepEqual(backToOrig.crop.rect, customCrop.rect, 'Original must preserve Crop');

  // Custom recipe look preserves crop; leaving to Original reverts recipe-seeded fields & flushes Film controls
  const recipe = {
    id: 'user-recipe-test',
    name: 'Test Recipe',
    shortName: 'Test',
    category: 'custom',
    description: 'test',
    recipeEdits: { exposure: 0.6, grain: 35, contrast: 22 },
  };
  const croppedBase = { ...def, crop: customCrop };
  const withRecipe = applyLookSelection(croppedBase, ORIGINAL_LOOK, recipe, 1200, 800);
  assert.equal(withRecipe.exposure, 0.6);
  assert.equal(withRecipe.grain, 35);
  assert.deepEqual(withRecipe.crop.rect, customCrop.rect);

  const tweaked = { ...withRecipe, contrast: 50, fade: 30 };
  const leftRecipe = applyLookSelection(tweaked, recipe, ORIGINAL_LOOK, 1200, 800);
  assert.equal(leftRecipe.exposure, 0);
  assert.equal(leftRecipe.grain, 0);
  assert.equal(leftRecipe.fade, 0, 'Original must flush fade even when leaving a custom recipe');
  assert.equal(leftRecipe.contrast, 50, 'User-modified Light field should be preserved when leaving recipe');
  assert.deepEqual(leftRecipe.crop.rect, customCrop.rect);
});

test('sniffHeifContainer detects ISO-BMFF HEIF/HEIC brands and isSupportedPhotoFile accepts Android extensionless/octet-stream picks', async () => {
  const makeFtyp = (major, compat = []) => {
    const size = 16 + compat.length * 4;
    const buf = new Uint8Array(size);
    buf[3] = size;
    const write4 = (off, s) => { for (let i = 0; i < 4; i++) buf[off + i] = s.charCodeAt(i); };
    write4(4, 'ftyp');
    write4(8, major);
    compat.forEach((b, i) => write4(16 + i * 4, b));
    return new Blob([buf], { type: 'application/octet-stream' });
  };

  assert.equal(await sniffHeifContainer(makeFtyp('heic')), true);
  assert.equal(await sniffHeifContainer(makeFtyp('mif1', ['heic', 'msf1'])), true);
  assert.equal(await sniffHeifContainer(makeFtyp('heix')), true);
  assert.equal(await sniffHeifContainer(makeFtyp('msf1')), true);
  assert.equal(await sniffHeifContainer(makeFtyp('avif')), false);
  assert.equal(await sniffHeifContainer(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])])), false);
  assert.equal(await sniffHeifContainer(new Blob([new Uint8Array([1, 2, 3])])), false);

  assert.equal(isSupportedPhotoFile({ name: 'IMG_1001.HIF', type: '' }), true);
  assert.equal(isSupportedPhotoFile({ name: 'IMG_1002.heics', type: 'application/octet-stream' }), true);
  assert.equal(isSupportedPhotoFile({ name: 'content_1234', type: 'application/octet-stream' }), true);
  assert.equal(isSupportedPhotoFile({ name: 'content_1234', type: '' }), true);
  assert.equal(isSupportedPhotoFile({ name: 'notes.txt', type: 'text/plain' }), false);
});

test('resolveZeroSnapTarget and createZeroDetent provide magnetic zero-snap without skipping fine values', () => {
  assert.equal(resolveZeroSnapTarget(-100, 100, 0), 0);
  assert.equal(resolveZeroSnapTarget(-2, 2, 0), 0);
  assert.equal(resolveZeroSnapTarget(0, 100, 85), null);
  assert.equal(resolveZeroSnapTarget(1, 3, 1.5), null);
  assert.equal(resolveZeroSnapTarget(0, 100, 0), null);
  assert.equal(resolveZeroSnapTarget(0, 100, 100), null);

  // Starting at 0: holds within breakoutPx=4, then steps smoothly past breakout with no jump
  const fromZero = createZeroDetent({
    min: -100,
    max: 100,
    step: 2,
    defaultValue: 0,
    unitsPerPx: 0.5,
    holdPx: 14,
    breakoutPx: 4,
  });
  fromZero.begin(0, 100);
  assert.deepEqual(fromZero.move(100, 0, 1), { value: 0, atDetent: true });
  assert.deepEqual(fromZero.move(104, 0, 1), { value: 0, atDetent: true });
  assert.deepEqual(fromZero.move(108, 0, 1), { value: 2, atDetent: false });

  // Approaching zero from +20: preserves fine +4/+2 values, catches 0, holds across holdPx=14, breaks out smoothly into -2
  const approach = createZeroDetent({
    min: -100,
    max: 100,
    step: 2,
    defaultValue: 0,
    unitsPerPx: 0.5,
    holdPx: 14,
    breakoutPx: 4,
  });
  approach.begin(20, 200);
  assert.deepEqual(approach.move(168, 20, 1), { value: 4, atDetent: false });
  assert.deepEqual(approach.move(164, 4, 1), { value: 2, atDetent: false });
  assert.deepEqual(approach.move(162, 2, 1), { value: 0, atDetent: true });
  assert.deepEqual(approach.move(148, 0, 1), { value: 0, atDetent: true });
  assert.deepEqual(approach.move(144, 0, 1), { value: -2, atDetent: false });

  // Fast single-step swipe crossing zero catches cleanly on 0
  const fast = createZeroDetent({
    min: -100,
    max: 100,
    step: 2,
    defaultValue: 0,
    unitsPerPx: 1,
    holdPx: 14,
    breakoutPx: 4,
  });
  fast.begin(10, 100);
  assert.deepEqual(fast.move(70, 10, 1), { value: 0, atDetent: true });
});

test('fmtDialValue and parseDialInput format 0..100 integers and parse exact desktop entries', () => {
  // Formatting
  assert.equal(fmtDialValue(0, 1, true), '0');
  assert.equal(fmtDialValue(42, 1, true), '+42');
  assert.equal(fmtDialValue(-100, 1, true), '-100');
  assert.equal(fmtDialValue(85, 1, false), '85');
  assert.equal(fmtDialValue(0.5, 0.02, true), '+25');
  assert.equal(fmtDialValue(-0.74, 0.02, true), '-37');
  assert.equal(fmtDialValue(-0.004, 0.02, true), '0');

  // Parsing standard integer, 5-step exact entries, and scaled dials
  assert.equal(parseDialInput('25', { min: -2, max: 2, step: 0.1, displayScale: 0.02 }), 0.5);
  assert.equal(parseDialInput('-37', { min: -100, max: 100, step: 5, displayScale: 1 }), -37);
  assert.equal(parseDialInput('+100', { min: -100, max: 100, step: 5, displayScale: 1 }), 100);
  assert.equal(parseDialInput('85%', { min: 0, max: 100, step: 5, displayScale: 1 }), 85);

  // 5-step drag detent catches zero cleanly and steps in multiples of 5
  const fiveStepDetent = createZeroDetent({
    min: -100,
    max: 100,
    step: 5,
    defaultValue: 0,
    unitsPerPx: 0.5,
    holdPx: 18,
    breakoutPx: 4,
  });
  fiveStepDetent.begin(20, 200);
  assert.deepEqual(fiveStepDetent.move(170, 20, 1), { value: 5, atDetent: false });
  assert.deepEqual(fiveStepDetent.move(164, 5, 1), { value: 0, atDetent: true });
  assert.deepEqual(fiveStepDetent.move(146, 0, 1), { value: 0, atDetent: true });
  assert.deepEqual(fiveStepDetent.move(136, 0, 1), { value: -5, atDetent: false });

  // Comma decimal separator and unit stripping for physical-unit dials
  assert.equal(parseDialInput('1,5', { min: -2, max: 2, step: 0.1, displayScale: 1 }), 1.5);
  assert.equal(parseDialInput('-1,6°', { min: -20, max: 20, step: 0.1, displayScale: 1 }), -1.6);
  assert.equal(parseDialInput('32°', { min: 14, max: 60, step: 1, displayScale: 1 }), 32);
  assert.equal(parseDialInput('2.2×', { min: 1, max: 3, step: 0.1, displayScale: 1 }), 2.2);

  // Clamping & invalid rejection
  assert.equal(parseDialInput('999', { min: -100, max: 100, step: 1, displayScale: 1 }), 100);
  assert.equal(parseDialInput('-999', { min: -2, max: 2, step: 0.02, displayScale: 0.02 }), -2);
  assert.equal(parseDialInput('', { min: -100, max: 100, step: 1, displayScale: 1 }), null);
  assert.equal(parseDialInput('abc', { min: -100, max: 100, step: 1, displayScale: 1 }), null);
});

test('createWheelAccumulator damps trackpad scrolling with 80px threshold, cooldown, and zero dwell', () => {
  const acc = createWheelAccumulator({
    notchPx: WHEEL_NOTCH_PX,
    smoothPx: WHEEL_SMOOTH_PX,
    cooldownMs: WHEEL_STEP_COOLDOWN_MS,
    idleResetMs: 400,
  });

  // Smooth trackpad micro-deltas require 80px before stepping once
  assert.equal(acc.push(20, 0, 0), 0);
  assert.equal(acc.push(20, 0, 20), 0);
  assert.equal(acc.push(20, 0, 40), 0);
  assert.equal(acc.push(20, 0, 60), 1);

  // Rapid inertia events inside 55ms cooldown are dropped instead of banking extra steps
  assert.equal(acc.push(120, 0, 90), 0);
  assert.equal(acc.push(120, 0, 114), 0);
  assert.equal(acc.push(120, 0, 116), 1);

  // Zero-crossing dwell hold pauses emission for 150ms
  acc.hold(150, 200);
  assert.equal(acc.push(100, 0, 280), 0);
  assert.equal(acc.push(100, 0, 349), 0);
  assert.equal(acc.push(100, 0, 351), 1);

  // Direction reversal clears stale opposite delta
  assert.equal(acc.push(40, 0, 700), 0);
  assert.equal(acc.push(-40, 0, 720), 0);
  assert.equal(acc.push(-40, 0, 740), -1);

  // Idle gap (>400ms) resets leftover accumulator (smooth deltas < notchPx)
  assert.equal(acc.push(50, 0, 1000), 0);
  assert.equal(acc.push(50, 0, 1450), 0);
  assert.equal(acc.push(30, 0, 1480), 1);

  // Discrete mouse wheel notches (±100, ±120, Firefox line mode 3) step 1:1 when spaced past cooldown
  assert.equal(acc.push(-100, 0, 1800), -1);
  assert.equal(acc.push(120, 0, 2100), 1);
  assert.equal(acc.push(3, 1, 2400), 1);
  assert.equal(acc.push(0, 0, 2600), 0);
});

test('computeClippingFlags detects shadow and highlight channel clipping', () => {
  const makeHist = () => ({
    r: new Uint32Array(64),
    g: new Uint32Array(64),
    b: new Uint32Array(64),
    l: new Uint32Array(64),
    max: 100,
  });

  // Unclipped midtone histogram
  const mid = makeHist();
  mid.r[32] = 1000;
  mid.g[32] = 1000;
  mid.b[32] = 1000;
  mid.l[32] = 1000;
  assert.deepEqual(computeClippingFlags(mid), {
    shadowClip: false,
    highlightClip: false,
    shadowColor: '',
    highlightColor: '',
  });

  // Full-black shadow clip
  const blk = makeHist();
  blk.r[0] = 50;
  blk.g[0] = 50;
  blk.b[0] = 50;
  blk.l[0] = 50;
  blk.l[32] = 950;
  assert.deepEqual(computeClippingFlags(blk), {
    shadowClip: true,
    highlightClip: false,
    shadowColor: '#F7F5F0',
    highlightColor: '',
  });

  // Red-only shadow clip
  const redShadow = makeHist();
  redShadow.r[0] = 20;
  redShadow.l[32] = 1000;
  assert.deepEqual(computeClippingFlags(redShadow), {
    shadowClip: true,
    highlightClip: false,
    shadowColor: '#F0645E',
    highlightColor: '',
  });

  // Blown-white highlight clip
  const wht = makeHist();
  wht.r[63] = 20;
  wht.g[63] = 20;
  wht.b[63] = 20;
  wht.l[63] = 20;
  wht.l[32] = 980;
  assert.deepEqual(computeClippingFlags(wht), {
    shadowClip: false,
    highlightClip: true,
    shadowColor: '',
    highlightColor: '#F7F5F0',
  });
});

test('shouldDockDesktopPad enables docked Magic Pad only on tall desktop viewports', () => {
  assert.equal(shouldDockDesktopPad(390, 844), false);
  assert.equal(shouldDockDesktopPad(1366, 820), false);
  assert.equal(shouldDockDesktopPad(1440, 900), false);
  assert.equal(shouldDockDesktopPad(1024, 920), true);
  assert.equal(shouldDockDesktopPad(1440, 1020), true);
  assert.equal(shouldDockDesktopPad(1920, 1080), true);
});

test('formatColorMatchSummary formats neutral inactive state and scaled signed active signature', () => {
  const inactive = formatColorMatchSummary({
    active: false,
    sourcePhotoId: null,
    sourceName: '',
    strength: 75,
    shadowShift: [0.05, -0.02, 0.04],
    midShift: [0.01, 0.02, -0.03],
    highlightShift: [-0.04, 0.01, 0.03],
    contrastDelta: 0.1,
    saturationDelta: -0.2,
  });
  assert.deepEqual(inactive, {
    shadowSwatch: 'rgb(120, 122, 130)',
    midSwatch: 'rgb(120, 122, 130)',
    highSwatch: 'rgb(120, 122, 130)',
    contrastLabel: '0',
    satLabel: '0',
  });

  const active = formatColorMatchSummary({
    active: true,
    sourcePhotoId: 'p1',
    sourceName: 'Test.jpg',
    strength: 50,
    shadowShift: [0.05, 0, -0.05],
    midShift: [0, 0.02, 0],
    highlightShift: [-0.02, 0, 0.04],
    contrastDelta: 0.1,
    saturationDelta: -0.2,
  });
  assert.equal(active.shadowSwatch, 'rgb(106, 92, 78)');
  assert.equal(active.midSwatch, 'rgb(134, 140, 134)');
  assert.equal(active.highSwatch, 'rgb(180, 186, 197)');
  assert.equal(active.contrastLabel, '+10');
  assert.equal(active.satLabel, '-10');
});

test('resolveCategoryForLook returns to the applied look category when absent from current tab', () => {
  const userLooks = [
    { id: 'user-recipe-1', name: 'Warm Fade', shortName: 'Warm Fade', category: 'film', description: '', isUser: true },
  ];
  assert.equal(resolveCategoryForLook('original', 'film', userLooks, []), 'film');
  assert.equal(resolveCategoryForLook('portra-400', 'all', userLooks, []), 'all');
  assert.equal(resolveCategoryForLook('dehancer-vision3-500t', 'all', userLooks, []), 'dehancer');
  assert.equal(resolveCategoryForLook('user-recipe-1', 'all', userLooks, []), 'custom');
  assert.equal(resolveCategoryForLook('acros-100', 'cine', userLooks, []), 'bw');
  assert.equal(resolveCategoryForLook('dehancer-vision3-500t', 'favs', userLooks, ['dehancer-vision3-500t']), 'favs');
});





