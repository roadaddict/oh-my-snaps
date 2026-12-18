// Architecture guard: enforces thin Vite HTML shell (< 260 KB), modular CSS/TS presence,
// valid src/core/manifest.json with per-module line ceilings, and zero legacy .js.html fragments.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let bad = 0;

function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

const legacySlices = walk(path.join(root, 'src')).filter((f) => f.endsWith('.js.html'));
if (legacySlices.length || fs.existsSync(path.join(root, 'src', 'app'))) {
  console.error('FAIL legacy src/app or .js.html slices still present:', legacySlices);
  bad = 1;
}

const indexBytes = fs.statSync(path.join(root, 'index.html')).size;
if (indexBytes > 260 * 1024) {
  console.error(`FAIL index.html is ${indexBytes} bytes (> 260 KB shell limit)`);
  bad = 1;
}

for (const reqFile of [
  'vite.config.mts',
  'tsconfig.json',
  'src/styles/fonts.css',
  'src/styles/tokens.css',
  'src/styles/studio-base.css',
  'src/styles/studio-theme.css',
  'src/ts/main.ts',
  'src/ts/capabilities.ts',
  'src/ts/opfs-store.ts',
  'src/ts/heif.worker.ts',
  'src/ts/heif-worker-client.ts',
  'src/ts/legacy-bridge.ts',
  'src/ts/lazy-loaders.ts',
  'src/ts/cpu-worker-client.ts',
  'src/ts/thumb-worker-client.ts',
  'src/ts/raw/flashraw-decoder.ts',
  'src/ts/webgpu/scope-compute.ts',
  'src/ts/sw.ts',
  'src/ts/pwa-register.ts',
]) {
  if (!fs.existsSync(path.join(root, reqFile))) {
    console.error(`FAIL missing required modular file: ${reqFile}`);
    bad = 1;
  }
}

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'src', 'core', 'manifest.json'), 'utf8'));
const CEILING = 1800;
let moduleCount = 0;
let maxLines = 0;

for (const [bundle, spec] of Object.entries(manifest.bundles)) {
  for (const rel of spec.files) {
    const full = path.join(root, rel);
    if (!fs.existsSync(full)) {
      console.error(`FAIL ${bundle} lists missing file ${rel}`);
      bad = 1;
      continue;
    }
    const lines = fs.readFileSync(full, 'utf8').split('\n').length;
    moduleCount++;
    if (lines > maxLines) maxLines = lines;
    if (lines > CEILING) {
      console.error(`FAIL ${rel}: ${lines} lines > ${CEILING}`);
      bad = 1;
    }
  }
}

if (!bad) {
  console.log(`ok modular src layout: index.html ${(indexBytes / 1024).toFixed(1)}KB, ${moduleCount} modules, max ${maxLines} lines`);
}
process.exit(bad);
