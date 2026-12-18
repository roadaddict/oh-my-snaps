#!/usr/bin/env node
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveWebRoot } from './lib/web-root.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB_ROOT = resolveWebRoot(ROOT);

// Build a minimal valid uncompressed 16x16 16-bit Bayer RGGB DNG (single-IFD TIFF/EP).
function buildSyntheticDng(w = 16, h = 16) {
  const pixelBytesLen = w * h * 2;
  const ifdStart = 8;
  const entries = [];

  const strMake = 'TestCam\0';
  const strModel = 'TestModel\0';
  // TIFF tags must be sorted numerically ascending by tag ID.
  // Data area starts after IFD header (2) + N * 12 + nextIFD (4).
  const numTags = 17;
  const dataStart = ifdStart + 2 + numTags * 12 + 4;
  let dataCursor = dataStart;

  const alloc = (len) => {
    const off = dataCursor;
    dataCursor += len + (len & 1);
    return off;
  };

  const offMake = alloc(strMake.length);
  const offModel = alloc(strModel.length);
  const offPixels = alloc(pixelBytesLen);
  const offColorMatrix1 = alloc(9 * 8); // 9 SRATIONAL (i32 num, i32 den)
  const offAsShotNeutral = alloc(3 * 8); // 3 RATIONAL

  const totalSize = dataCursor;
  const buf = new Uint8Array(totalSize);
  const dv = new DataView(buf.buffer);

  // TIFF Header ('II', 42, IFD0 offset)
  buf[0] = 0x49;
  buf[1] = 0x49;
  dv.setUint16(2, 42, true);
  dv.setUint32(4, ifdStart, true);

  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i++) buf[off + i] = s.charCodeAt(i);
  };
  writeStr(offMake, strMake);
  writeStr(offModel, strModel);

  // Write synthetic gradient Bayer pixels
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const val = 4000 + ((x + y) * 1800);
      dv.setUint16(offPixels + idx * 2, val, true);
    }
  }

  // Identity / sRGB-D65 approx ColorMatrix1 (SRATIONAL x 9, multiplied by 10000)
  const cm = [10000, 0, 0, 0, 10000, 0, 0, 0, 10000];
  cm.forEach((n, i) => {
    dv.setInt32(offColorMatrix1 + i * 8, n, true);
    dv.setInt32(offColorMatrix1 + i * 8 + 4, 10000, true);
  });

  // AsShotNeutral [1, 1, 1]
  for (let i = 0; i < 3; i++) {
    dv.setUint32(offAsShotNeutral + i * 8, 10000, true);
    dv.setUint32(offAsShotNeutral + i * 8 + 4, 10000, true);
  }

  const pushShort = (tag, val) => entries.push([tag, 3, 1, val, true]);
  const pushTwoShortsInline = (tag, a, b) => entries.push([tag, 3, 2, (a & 0xffff) | ((b & 0xffff) << 16), true]);
  const pushLong = (tag, val) => entries.push([tag, 4, 1, val, true]);
  const pushBytesInline4 = (tag, a, b, c, d) => entries.push([tag, 1, 4, a | (b << 8) | (c << 16) | (d << 24), true]);
  const pushPtr = (tag, type, count, off) => entries.push([tag, type, count, off, true]);

  pushLong(254, 0); // NewSubfileType = full-res primary image
  pushLong(256, w); // ImageWidth
  pushLong(257, h); // ImageLength
  pushShort(258, 16); // BitsPerSample
  pushShort(259, 1); // Compression = Uncompressed
  pushShort(262, 32803); // PhotometricInterpretation = CFA
  pushPtr(271, 2, strMake.length, offMake); // Make
  pushPtr(272, 2, strModel.length, offModel); // Model
  pushLong(273, offPixels); // StripOffsets
  pushShort(277, 1); // SamplesPerPixel
  pushLong(278, h); // RowsPerStrip
  pushLong(279, pixelBytesLen); // StripByteCounts
  pushTwoShortsInline(33421, 2, 2); // CFARepeatPatternDim
  pushBytesInline4(33422, 0, 1, 1, 2); // CFAPattern RGGB inline (4 bytes fit in value field)
  pushBytesInline4(50706, 1, 4, 0, 0); // DNGVersion 1.4.0.0
  pushPtr(50721, 10, 9, offColorMatrix1); // ColorMatrix1
  pushPtr(50728, 5, 3, offAsShotNeutral); // AsShotNeutral

  assert.equal(entries.length, numTags);
  entries.sort((a, b) => a[0] - b[0]);

  dv.setUint16(ifdStart, entries.length, true);
  entries.forEach(([tag, type, count, val], idx) => {
    const e = ifdStart + 2 + idx * 12;
    dv.setUint16(e, tag, true);
    dv.setUint16(e + 2, type, true);
    dv.setUint32(e + 4, count, true);
    dv.setUint32(e + 8, val >>> 0, true);
  });
  dv.setUint32(ifdStart + 2 + entries.length * 12, 0, true);

  return buf;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.bin': 'application/octet-stream',
};

function startServer(useCoiHeaders) {
  const srv = createServer(async (req, res) => {
    try {
      const rel = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
      const target = path.resolve(WEB_ROOT, '.' + (rel === '/' ? '/index.html' : rel));
      if (!target.startsWith(WEB_ROOT)) throw new Error('oob');
      const data = await readFile(target);
      const headers = { 'Content-Type': MIME[path.extname(target)] || 'application/octet-stream' };
      if (useCoiHeaders) {
        headers['Cross-Origin-Opener-Policy'] = 'same-origin';
        headers['Cross-Origin-Embedder-Policy'] = 'require-corp';
        headers['Cross-Origin-Resource-Policy'] = 'same-origin';
      }
      res.writeHead(200, headers);
      res.end(data);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve({ server: srv, port: srv.address().port })));
}

const dngBytes = Array.from(buildSyntheticDng(16, 16));
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
  args: ['--use-gl=swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--enable-unsafe-swiftshader'],
});

try {
  for (const mode of [
    { name: 'COOP/COEP isolated', useCoi: true },
    { name: 'non-isolated (no COOP/COEP)', useCoi: false },
  ]) {
    const { server, port } = await startServer(mode.useCoi);
    const context = await browser.newContext({
      serviceWorkers: 'block', // Ensure non-isolated mode stays genuinely non-isolated!
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'load' });
      await page.waitForFunction(() => typeof loadRw2 === 'function' && typeof window.__csDecodeRawFlashRaw === 'function', {
        timeout: 30000,
      });

      const res = await page.evaluate(async (bytesArr) => {
        const logs = [];
        const origLog = window.log;
        window.log = (m, k) => {
          logs.push(String(m));
          if (typeof origLog === 'function') try { origLog(m, k); } catch {}
        };
        try {
          const file = new File([new Uint8Array(bytesArr)], 'synthetic.dng');
          const decoded = await loadRw2(file);
          const ctx = decoded.canvas.getContext('2d');
          const px = ctx.getImageData(0, 0, decoded.canvas.width, decoded.canvas.height).data;
          let sum = 0;
          for (let i = 0; i < px.length; i += 4) sum += px[i] + px[i + 1] + px[i + 2];
          return {
            ok: true,
            crossOriginIsolated: window.crossOriginIsolated,
            width: decoded.canvas.width,
            height: decoded.canvas.height,
            make: decoded.meta?.make,
            model: decoded.meta?.model,
            sum,
            logs,
          };
        } catch (err) {
          return { ok: false, crossOriginIsolated: window.crossOriginIsolated, error: String(err?.message || err), logs };
        } finally {
          if (origLog) window.log = origLog;
        }
      }, dngBytes);

      assert.equal(errors.length, 0, `uncaught errors in ${mode.name}: ${errors.join('; ')}`);
      assert.equal(res.crossOriginIsolated, mode.useCoi, `expected crossOriginIsolated=${mode.useCoi}`);
      assert.equal(res.ok, true, `${mode.name} failed: ${res.error} (logs: ${JSON.stringify(res.logs)})`);
      assert.equal(res.width, 16);
      assert.equal(res.height, 16);
      assert.ok(res.sum > 0, 'decoded RGBA pixels should be non-zero');
      assert.ok(res.logs.some((l) => /FlashRaw/i.test(l)), `expected FlashRaw log entry, got ${JSON.stringify(res.logs)}`);
      console.log(`PASS FlashRaw smoke [${mode.name}]: ${res.width}x${res.height} make=${res.make} model=${res.model}`);
    } finally {
      await context.close();
      server.close();
    }
  }
} finally {
  await browser.close();
}
