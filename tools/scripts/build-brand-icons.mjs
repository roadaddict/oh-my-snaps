// Renders assets/brand/favicon.svg into Web/PWA PNG icons, favicon.ico, og-image.jpeg,
// and (with --all) native assets/*.png + Android mipmap/drawable icons and splash screens.
// Run: node tools/scripts/build-brand-icons.mjs [--all]
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const includeNative = process.argv.includes('--all');
const svg = fs.readFileSync(path.join(root, 'assets/brand/favicon.svg'), 'utf8');
const photoPath = path.join(root, 'vendor/splash/sample.webp');
const fontPath = path.join(root, 'vendor/fonts/gramatika/GramatikaBold.otf');
const photo = 'data:image/webp;base64,' + fs.readFileSync(photoPath).toString('base64');
const font = fs.existsSync(fontPath)
  ? 'data:font/otf;base64,' + fs.readFileSync(fontPath).toString('base64')
  : null;

// Bare mark without the rounded background tile, for maskable/adaptive icons and light splashes.
const bareMark = svg.replace(/<rect width="64" height="64" rx="14" fill="#0e0f12"\s*\/>/, '');
const bareMarkLight = bareMark.replace('stroke="#f3f1eb"', 'stroke="#141414"');

// Wrap a single PNG buffer inside a standard ICO header (1 entry).
function pngToIco(pngBuf, size) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = icon
  header.writeUInt16LE(1, 4); // count = 1
  const entry = Buffer.alloc(16);
  entry.writeUInt8(size >= 256 ? 0 : size, 0);
  entry.writeUInt8(size >= 256 ? 0 : size, 1);
  entry.writeUInt8(0, 2); // palette
  entry.writeUInt8(0, 3); // reserved
  entry.writeUInt16LE(1, 4); // planes
  entry.writeUInt16LE(32, 6); // bpp
  entry.writeUInt32LE(pngBuf.length, 8);
  entry.writeUInt32LE(header.length + entry.length, 12);
  return Buffer.concat([header, entry, pngBuf]);
}

const tileHtml = (mark, bg, pct, size, radius = 0) =>
  `<div style="width:${size}px;height:${size}px;background:${bg};border-radius:${radius}px;display:flex;align-items:center;justify-content:center;overflow:hidden">${mark.replace('<svg ', `<svg width="${Math.round(size * pct)}" height="${Math.round(size * pct)}" style="display:block" `)}</div>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage();

  async function shot(width, height, html, outRel, { type = 'png', quality, omitBackground = false } = {}) {
    await page.setViewportSize({ width, height });
    await page.setContent(`<body style="margin:0;background:transparent">${html}</body>`);
    await page.evaluate(() => document.fonts.ready);
    const outPath = path.join(root, outRel);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    return await page.screenshot({
      path: outPath,
      type,
      ...(quality ? { quality } : {}),
      omitBackground,
    });
  }

  // Web/PWA icons + root favicon.ico
  const icon32 = await shot(32, 32, tileHtml(bareMark, '#0e0f12', 0.84, 32, 7), 'assets/brand/icon-32.png', { omitBackground: true });
  fs.writeFileSync(path.join(root, 'favicon.ico'), pngToIco(icon32, 32));
  await shot(180, 180, tileHtml(bareMark, '#0e0f12', 0.72, 180), 'assets/brand/apple-touch-icon.png');
  await shot(512, 512, tileHtml(bareMark, '#0e0f12', 0.68, 512), 'assets/brand/icon-512.png');

  // Open Graph banner (1200x630)
  const fontFace = font ? `@font-face{font-family:G;src:url(${font})}` : '';
  const ogHtml = `<style>${fontFace}
    .og-wrap{position:relative;width:1200px;height:630px;background:#0e0f12;color:#f3f1eb;font-family:${font ? "'G'," : ''}system-ui,sans-serif;overflow:hidden}
    .og-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center 52%}
    .scrim{position:absolute;inset:0;background:linear-gradient(95deg,rgba(10,11,14,.92) 0%,rgba(10,11,14,.70) 46%,rgba(10,11,14,.16) 100%)}
    .content{position:absolute;left:76px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center}
    h1{font-size:84px;line-height:.94;margin:28px 0 0;font-weight:800;letter-spacing:-.02em}
    p{font-size:26px;color:#dedad1;margin:20px 0 0;max-width:680px;line-height:1.4;font-family:system-ui,sans-serif}
  </style>
  <div class="og-wrap">
    <img class="og-bg" src="${photo}" alt="">
    <div class="scrim"></div>
    <div class="content">
      ${svg.replace('<svg ', '<svg width="112" height="112" style="display:block" ')}
      <h1>OH MY SNAPS</h1>
      <p>Film Emulation · RAW Studio · Colour Grading<br>Private on your device.</p>
    </div>
  </div>`;
  await shot(1200, 630, ogHtml, 'assets/brand/og-image.jpeg', { type: 'jpeg', quality: 86 });

  if (includeNative) {
    // Generic native app icon + splash templates
    await shot(1024, 1024, tileHtml(bareMark, '#0e0f12', 0.70, 1024), 'assets/icon-only.png');
    await shot(2732, 2732, tileHtml(bareMark, '#0e0f12', 0.28, 2732), 'assets/splash-dark.png');
    await shot(2732, 2732, tileHtml(bareMarkLight, '#f2f0ea', 0.28, 2732), 'assets/splash.png');

    // Android mipmap launcher icons + adaptive foregrounds
    const mipmaps = [
      ['mdpi', 48, 108],
      ['hdpi', 72, 162],
      ['xhdpi', 96, 216],
      ['xxhdpi', 144, 324],
      ['xxxhdpi', 192, 432],
    ];
    for (const [density, legacySize, fgSize] of mipmaps) {
      const dir = `android/app/src/main/res/mipmap-${density}`;
      await shot(
        legacySize,
        legacySize,
        tileHtml(bareMark, '#0e0f12', 0.72, legacySize, Math.round(legacySize * 0.22)),
        `${dir}/ic_launcher.png`,
        { omitBackground: true },
      );
      await shot(
        legacySize,
        legacySize,
        tileHtml(bareMark, '#0e0f12', 0.68, legacySize, Math.round(legacySize / 2)),
        `${dir}/ic_launcher_round.png`,
        { omitBackground: true },
      );
      await shot(
        fgSize,
        fgSize,
        tileHtml(bareMark, 'transparent', 0.56, fgSize),
        `${dir}/ic_launcher_foreground.png`,
        { omitBackground: true },
      );
    }

    // Android splash screens (matching every existing density dimension)
    const splashes = [
      ['drawable', 480, 320],
      ['drawable-land-mdpi', 480, 320],
      ['drawable-land-hdpi', 800, 480],
      ['drawable-land-xhdpi', 1280, 720],
      ['drawable-land-xxhdpi', 1600, 960],
      ['drawable-land-xxxhdpi', 1920, 1280],
      ['drawable-port-mdpi', 320, 480],
      ['drawable-port-hdpi', 480, 800],
      ['drawable-port-xhdpi', 720, 1280],
      ['drawable-port-xxhdpi', 960, 1600],
      ['drawable-port-xxxhdpi', 1280, 1920],
    ];
    for (const [folder, w, h] of splashes) {
      const markPx = Math.round(Math.min(w, h) * 0.28);
      const html = `<div style="width:${w}px;height:${h}px;background:#0e0f12;display:flex;align-items:center;justify-content:center">${bareMark.replace('<svg ', `<svg width="${markPx}" height="${markPx}" style="display:block" `)}</div>`;
      await shot(w, h, html, `android/app/src/main/res/${folder}/splash.png`);
    }
  }
} finally {
  await browser.close();
}

console.log(`Generated brand assets${includeNative ? ' (including native + Android)' : ''}.`);
