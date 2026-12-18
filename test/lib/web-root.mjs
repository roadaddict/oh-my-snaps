import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export function resolveWebRoot(repoRoot) {
  const distDir = path.join(repoRoot, 'dist');
  return existsSync(path.join(distDir, 'index.html')) ? distDir : repoRoot;
}

export function readAssembledCore(repoRoot) {
  const manifestPath = path.join(repoRoot, 'src', 'core', 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  return Object.values(manifest.bundles)
    .map((cfg) => cfg.files.map((rel) => readFileSync(path.join(repoRoot, rel), 'utf8')).join(cfg.join))
    .join('\n');
}

export function readModularCss(repoRoot, files = ['fonts.css', 'tokens.css', 'studio-base.css', 'studio-theme.css']) {
  return files.map((f) => readFileSync(path.join(repoRoot, 'src', 'styles', f), 'utf8')).join('\n');
}
