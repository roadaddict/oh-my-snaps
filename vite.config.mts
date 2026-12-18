import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, minifySync, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MANIFEST_PATH = path.join(ROOT, 'src', 'core', 'manifest.json');
const MINIFY_BUNDLES = new Set(['shell-early.js', 'core-luts.js', 'studio-core.js', 'shell-late.js']);

interface BundleManifest {
  bundles: Record<string, { join: string; files: string[] }>;
}

function readBundle(name: string): string | null {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) as BundleManifest;
  const spec = manifest.bundles[name];
  if (!spec) return null;
  return spec.files.map((rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')).join(spec.join);
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.bin': 'application/octet-stream',
};

const HEAD_BRAND_TAGS = [
  '<link rel="apple-touch-icon" href="./assets/brand/apple-touch-icon.png?v=3">',
  '<link rel="manifest" href="./assets/brand/site.webmanifest">',
].join('\n');

const HEAD_RUNTIME_TAGS = '';

const BODY_RUNTIME_TAGS = [
  '<script defer src="./assets/shell-early.js"></script>',
  '<script defer src="./assets/core-luts.js"></script>',
  '<script defer src="./assets/studio-core.js"></script>',
  '<script defer src="./assets/shell-late.js"></script>',
  '<script defer src="./mobile/mobile-project.js"></script>',
  '<script defer src="./mobile/mobile-editor.js"></script>',
  '<script defer src="./mobile/mobile-export.js"></script>',
].join('\n');

function chromasmithCorePlugin(): Plugin {
  return {
    name: 'chromasmith-core',

    transformIndexHtml: {
      order: 'post',
      handler(html) {
        return html
          .replace('<!-- chromasmith-brand-meta -->', HEAD_BRAND_TAGS)
          .replace('<!-- chromasmith-head-runtime -->', HEAD_RUNTIME_TAGS)
          .replace('<!-- chromasmith-body-runtime -->', BODY_RUNTIME_TAGS);
      },
    },

    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

        const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
        if (urlPath.startsWith('/assets/')) {
          const bundleName = urlPath.slice('/assets/'.length);
          const code = readBundle(bundleName);
          if (code !== null) {
            res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            res.end(code);
            return;
          }
        }

        for (const prefix of ['/vendor/', '/mobile/', '/assets/brand/']) {
          if (urlPath.startsWith(prefix)) {
            const target = path.resolve(ROOT, '.' + urlPath);
            if (target.startsWith(ROOT + path.sep) && fs.existsSync(target) && fs.statSync(target).isFile()) {
              res.setHeader('Content-Type', MIME[path.extname(target).toLowerCase()] || 'application/octet-stream');
              res.end(fs.readFileSync(target));
              return;
            }
          }
        }

        if (urlPath === '/coi-serviceworker.min.js' || urlPath === '/favicon.ico') {
          const target = path.join(ROOT, urlPath.slice(1));
          if (fs.existsSync(target)) {
            res.setHeader('Content-Type', MIME[path.extname(target).toLowerCase()] || 'application/octet-stream');
            res.end(fs.readFileSync(target));
            return;
          }
        }

        next();
      });
    },

    writeBundle(options) {
      const outDir = options.dir ? path.resolve(ROOT, options.dir) : path.join(ROOT, 'dist');
      const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) as BundleManifest;
      const assetsDir = path.join(outDir, 'assets');
      fs.mkdirSync(assetsDir, { recursive: true });

      for (const name of Object.keys(manifest.bundles)) {
        const code = readBundle(name);
        if (code !== null) {
          let outCode = code;
          if (MINIFY_BUNDLES.has(name)) {
            const res = minifySync(name, code, { compress: true, mangle: false });
            if (res.errors?.length) {
              throw new Error(`Failed to minify ${name}: ${res.errors.map((e) => e.message).join('; ')}`);
            }
            outCode = res.code;
          }
          fs.writeFileSync(path.join(assetsDir, name), outCode, 'utf8');
        }
      }

      for (const dir of ['vendor', 'mobile']) {
        fs.cpSync(path.join(ROOT, dir), path.join(outDir, dir), { recursive: true });
      }
      fs.cpSync(path.join(ROOT, 'assets', 'brand'), path.join(assetsDir, 'brand'), { recursive: true });

      for (const file of ['coi-serviceworker.min.js', 'favicon.ico']) {
        const src = path.join(ROOT, file);
        if (fs.existsSync(src)) {
          fs.copyFileSync(src, path.join(outDir, file));
        }
      }
    },
  };
}

export default defineConfig({
  base: './',
  publicDir: false,
  optimizeDeps: {
    exclude: ['flashraw'],
  },
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Resource-Policy': 'cross-origin',
    },
  },
  preview: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Resource-Policy': 'cross-origin',
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 0,
  },
  worker: {
    format: 'es',
  },
  plugins: [
    chromasmithCorePlugin(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src/ts',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      injectRegister: false,
      manifest: false,
      injectManifest: {
        globDirectory: 'dist',
        globPatterns: ['**/*.{html,js,css,svg,png,webp,ico,webmanifest}'],
        globIgnores: [
          '**/vendor/luts/**',
          '**/vendor/dcp/**',
          '**/vendor/heif/**',
          '**/vendor/libraw/**',
          '**/vendor/mediabunny/**',
          '**/vendor/web/**',
          '**/coi-serviceworker*.js',
          '**/*.wasm',
          '**/flashraw*',
        ],
        dontCacheBustURLsMatching: /^assets\/[^/]+-[0-9A-Za-z_-]{8}\.(?:js|css|wasm)$/,
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        rollupFormat: 'es',
      },
    }),
  ],
});
