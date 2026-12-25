import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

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
  '.otf': 'font/otf',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.bin': 'application/octet-stream',
};

function ohMySnapsStaticPlugin(): Plugin {
  return {
    name: 'oh-my-snaps-static',

    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

        const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
        for (const prefix of ['/vendor/', '/assets/brand/']) {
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
      fs.cpSync(path.join(ROOT, 'vendor'), path.join(outDir, 'vendor'), { recursive: true });
      fs.cpSync(path.join(ROOT, 'assets', 'brand'), path.join(outDir, 'assets', 'brand'), { recursive: true });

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
    ohMySnapsStaticPlugin(),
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
