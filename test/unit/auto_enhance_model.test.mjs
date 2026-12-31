// Learned hybrid (AUTO_MODEL embedded in index.html) — behaviour + fallback. Run: node --test test/unit/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as ae from '../../src/ts/color/auto-enhance.ts';
const img = (n, f) => { const d = new Uint8ClampedArray(n * 4); for (let i = 0; i < n; i++) { const [r, g, b] = f(i, n); d.set([r, g, b, 255], i * 4); } return d; };
const ramp = (lo, hi) => (i, n) => { const v = lo + (hi - lo) * (i / (n - 1)); return [v, v, v]; };
const N = 10000;

test('model is embedded and every output stays inside its clamp', () => {
  assert.ok(ae.AUTO_MODEL && ae.AUTO_MODEL.labels.length === 7, 'AUTO_MODEL present');
  for (const f of [ramp(0, 0), ramp(255, 255), ramp(0, 255), ramp(2, 70), ramp(150, 255), (i) => [i % 256, (i * 7) % 256, (i * 13) % 256]]) {
    const P = ae.autoEnhanceParams(img(N, f));
    for (const [k, v] of Object.entries(P)) assert.ok(Number.isFinite(v) && Math.abs(v) <= 100, `${k}=${v}`);
    const Pm = ae.autoEnhanceParams(img(N, f), ae.AUTO_MODEL);
    for (const [k, v] of Object.entries(Pm)) assert.ok(Number.isFinite(v) && Math.abs(v) <= 100, `model.${k}=${v}`);
    assert.ok(Pm.hi <= 40 && Pm.sh >= -40, `hi ${Pm.hi} sh ${Pm.sh}`);
  }
});

test('dark photos get more exposure than bright ones', () => {
  assert.ok(ae.autoEnhanceParams(img(N, ramp(2, 70))).exp > ae.autoEnhanceParams(img(N, ramp(150, 255))).exp + 15);
});

test('Google Photos-style subtle prior: well-exposed photo gets gentle polish without harsh HDR', () => {
  const P = ae.autoEnhanceParams(img(N, ramp(8, 247)));
  assert.ok(Math.abs(P.exp) <= 6, `exp ${P.exp}`);
  assert.ok(P.hi >= -12 && P.hi <= 0, `hi ${P.hi}`);
  assert.ok(P.sh >= 0 && P.sh <= 12, `sh ${P.sh}`);
  assert.ok(P.vib <= 12, `vib ${P.vib}`);
  assert.ok(P.cla <= 12, `cla ${P.cla}`);
  assert.ok(Math.abs(P.temp) <= 2 && Math.abs(P.tint) <= 2, `temp ${P.temp} tint ${P.tint}`);
});

test('without a model autoEnhanceParams is exactly the rule engine', () => {
  const d = img(N, ramp(20, 200));
  assert.deepEqual(ae.autoEnhanceParams(d, null), ae.autoEnhanceRules(d));
});

test('a model that throws falls back to the rule engine', () => {
  const d = img(N, ramp(20, 200));
  assert.deepEqual(ae.autoEnhanceParams(d, { labels: ['exp'], mu: [0], sd: [1], W: [] }), ae.autoEnhanceRules(d));
});

test('features are finite and fixed-length even for degenerate images', () => {
  for (const f of [ramp(0, 0), ramp(255, 255), ramp(128, 128)]) {
    const x = ae.autoEnhanceFeatures(img(N, f));
    assert.equal(x.length, ae.AUTO_FEATURE_NAMES.length); assert.ok(x.every(Number.isFinite));
  }
});
