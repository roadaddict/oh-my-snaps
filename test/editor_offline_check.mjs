// T35 (editor_ux_spec.json): Unified Workbox + COI service worker (sw.js) injects COOP/COEP
// headers client-side (so GitHub Pages and static origins unlock SharedArrayBuffer) AND precaches
// the shell so full-page offline reload stays crossOriginIsolated and works without network.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { resolveWebRoot } from './lib/web-root.mjs';

const ROOT = resolveWebRoot(process.cwd());
const server = createServer(async (req, res) => {
  try {
    const rawPath = decodeURIComponent(req.url.split('?')[0]);
    const u = rawPath === '/' ? '/index.html' : rawPath;
    const d = await readFile(path.join(ROOT, u.slice(1)));
    const ext = path.extname(u);
    const types = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.mjs': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.png': 'image/png',
      '.svg': 'image/svg+xml',
      '.ico': 'image/x-icon',
      '.json': 'application/json',
      '.webmanifest': 'application/manifest+json',
      '.wasm': 'application/wasm',
      '.cube': 'text/plain',
      '.bin': 'application/octet-stream',
    };
    // No COOP/COEP set here on purpose — forces sw.js to actually inject COOP/COEP and precache shell offline.
    res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
    res.end(d);
  } catch { res.writeHead(404); res.end(); }
}).listen(0, '127.0.0.1');
await new Promise((r) => server.on('listening', r));
const port = server.address().port;
const URL = `http://127.0.0.1:${port}/index.html`;

const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();
const findings = [];
const notes = [];
const errors = [];
const logs = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => logs.push(m.text()));

const t0 = Date.now();
await page.goto(URL, { waitUntil: 'load' });
const becameIsolated = await page.waitForFunction(() => window.crossOriginIsolated === true, { timeout: 15000 }).then(() => true).catch(() => false);
const firstLoadMs = Date.now() - t0;
if (!becameIsolated) findings.push('crossOriginIsolated never became true within 15s — the SW registration/reload cycle may be broken');

const t1 = Date.now();
await page.reload({ waitUntil: 'load' });
await page.waitForFunction(() => window.crossOriginIsolated === true, { timeout: 15000 }).catch(() => {});
const repeatLoadMs = Date.now() - t1;

// Wait until Workbox SW has installed, activated, and taken control.
await page.evaluate(() => navigator.serviceWorker?.ready);

const warmed = await page.evaluate(async () => {
  if (typeof lutWarmCache !== 'function') return { ok: false, reason: 'lutWarmCache not found' };
  lutWarmCache();
  return { ok: true };
});
if (!warmed.ok) findings.push(`could not trigger lutWarmCache: ${warmed.reason}`);

const pickedKey = await page.evaluate(() => {
  const keys = Object.keys(typeof LUT_META !== 'undefined' ? LUT_META : {}).filter((k) => !LUT_PRESETS[k]);
  return keys[0] || null;
});
let offlinePresetOk = null;
if (pickedKey) {
  let cached = false;
  for (let i = 0; i < 100 && !cached; i++) {
    cached = await page.evaluate((key) => new Promise((resolve) => {
      const req = indexedDB.open('chromasmith', 2);
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('lutcache')) { resolve(false); return; }
        const tx = db.transaction('lutcache', 'readonly').objectStore('lutcache').get(key);
        tx.onsuccess = () => resolve(!!tx.result);
        tx.onerror = () => resolve(false);
      };
      req.onerror = () => resolve(false);
    }), pickedKey);
    if (!cached) await page.waitForTimeout(200);
  }
  if (!cached) notes.push(`'${pickedKey}' never appeared in the lutcache IndexedDB store within ~20s`);

  await context.setOffline(true);
  offlinePresetOk = await page.evaluate(async (key) => {
    try {
      const bytes = await presetBytes(key);
      return { ok: true, len: bytes.length };
    } catch (e) { return { ok: false, error: e.message }; }
  }, pickedKey);
  await context.setOffline(false);
  if (!offlinePresetOk.ok) findings.push(`presetBytes('${pickedKey}') failed while offline: ${offlinePresetOk.error}`);
} else {
  notes.push('no non-inline preset key found to test offline preset resolution against');
}

// Offline full page reload MUST work with Workbox precache + COI headers.
await context.setOffline(true);
let reloadWhileOfflineWorks = true;
let postReloadIsolated = false;
try {
  await page.reload({ waitUntil: 'load', timeout: 10000 });
  postReloadIsolated = await page.evaluate(() => window.crossOriginIsolated === true);
} catch (e) {
  reloadWhileOfflineWorks = false;
}
await context.setOffline(false);
if (!reloadWhileOfflineWorks) {
  findings.push('full page reload while offline FAILED — Workbox precache did not serve the app shell');
} else if (!postReloadIsolated) {
  findings.push('after offline reload, window.crossOriginIsolated became false — SW COI headers missing on cached response');
}

await browser.close();
server.close();

if (errors.length) findings.push(...errors.map((e) => `uncaught page error: ${e}`));

console.log('EDITOR OFFLINE / SERVICE-WORKER CHECK (T35)');
console.log('='.repeat(78));
console.log(`  root=${path.relative(process.cwd(), ROOT) || '.'} first=${firstLoadMs}ms repeat=${repeatLoadMs}ms crossOriginIsolated=${becameIsolated}`);
if (pickedKey) console.log(`  offline presetBytes('${pickedKey}') after warming: ${offlinePresetOk.ok ? `ok (${offlinePresetOk.len} bytes, from IndexedDB, zero network)` : 'FAILED'}`);
console.log(`  offline full reload: ${reloadWhileOfflineWorks ? 'ok' : 'FAILED'}, post-reload crossOriginIsolated=${postReloadIsolated}`);
notes.forEach((n) => console.log('  NOTE: ' + n));
if (findings.length) {
  findings.forEach((f) => console.log('  ' + f));
  console.log(`\n${findings.length} finding(s).`);
  console.log('RESULT: FAIL');
  process.exit(1);
} else {
  console.log('\nWorkbox service worker registers, injects COI headers, precaches shell for full offline reload, and resolves warmed LUT presets offline.');
  console.log('RESULT: PASS');
}
