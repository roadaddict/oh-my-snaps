#!/usr/bin/env node
// Guard against raw origin==='ai' / origin!=='ai' comparisons outside mskIsAI()
// across all modular source files in src/core/ and src/ts/.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const ALLOW = [
  /function mskIsAI\(/,
  /function mskIsPromptedSAM\(/,
  /function _mskIsOneShotAI\(/,
  /^\s*\/\//,
  /\?'AI'/,
];

async function listFiles(dir) {
  const out = [];
  for (const ent of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...(await listFiles(p)));
    else if (/\.(js|mjs|ts)$/.test(ent.name)) out.push(p);
  }
  return out.sort();
}

const files = [
  ...(await listFiles(path.join(ROOT, 'src', 'core'))),
  ...(await listFiles(path.join(ROOT, 'src', 'ts'))),
];

const offenders = [];
for (const file of files) {
  const rel = path.relative(ROOT, file);
  const src = await readFile(file, 'utf8');
  src.split('\n').forEach((line, i) => {
    if (!/origin\s*[!=]==\s*'ai'/.test(line)) return;
    if (ALLOW.some((re) => re.test(line))) return;
    offenders.push(`${rel}:${i + 1}: ${line.trim()}`);
  });
}

if (offenders.length) {
  console.error("✗ Raw origin comparisons against 'ai' found — use mskIsAI(m) instead.");
  for (const o of offenders) console.error('  ' + o);
  process.exit(1);
}
console.log(`✓ no raw origin==='ai' / origin!=='ai' comparisons outside mskIsAI (${files.length} source files checked)`);
