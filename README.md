# Oh My Snaps

**Offline-first film emulation, RAW development, and colour-grading studio for Web and Android.**

Oh My Snaps runs completely on-device—with 113 calibrated film looks, procedural grain, halation, bloom, curves, an 8-band colour mixer, lift/gamma/gain colour wheels, local masks & retouching, FlashRaw (Rust/WASM SIMD + threads) & LibRaw RAW decoding, progressive WebGPU compute histograms, and full-resolution tiled WebGL2 export. No account, no cloud upload, no subscription.

## Highlights

- **Film Lab & Looks**: 113 calibrated film looks (Kodak, Fujifilm, cinema, instant, reversal, B&W), print profiles, custom `.cube` LUT import/export, film grain, halation, bloom, dust & scratches, light leaks, and film frames.
- **Colour & Light**: Exposure, contrast, white balance + eyedropper, tone & RGB curves, parametric curves, 8-band HSL mixer, lift/gamma/gain wheels, point colour, dehaze, sharpening, and noise reduction.
- **Masks & Retouching**: Radial, linear gradient, brush, colour-range, and luminance-range masks, plus heal and clone tools.
- **Modern Web Architecture (2026–2027)**: Vite 8 (`rolldown` + `oxc` + Lightning CSS) bundling, TypeScript strict runtime & workers (`heif.worker`, `thumb.worker`, `flashraw.worker`, `cpu-pixel.worker`), OPFS binary original storage with IndexedDB fallback & self-healing, lazy TIFF/LUT loading, progressive WebGPU compute scopes, and Workbox + COOP/COEP offline service worker.
- **Android Shell (Capacitor)**: Touch-first mobile gallery, Android Share Sheet import (`SEND` / `SEND_MULTIPLE`), hardware-accelerated JPEG decode, `Documents/Oh My Snaps` & Photos album export, and COOP/COEP WebView support.

## Quickstart

### Prerequisites
- Node.js 22+ & npm
- Android SDK + JDK 21 (only if building the Android `.apk`)

### Local Web Studio

```bash
npm install
npm run dev       # Vite 8 live dev server with HMR at http://localhost:8080/
# or test the production bundle:
npm run preview
```

Add `?mlib=1` to open straight into the mobile gallery layout.

### Build the Android APK

```bash
npm install
npm run android:apk
```

The debug-signed sideloadable APK is written to `android/OhMySnaps.apk`.

## Project Layout

```text
index.html              Thin Vite 8 HTML shell (~225 KB)
vite.config.mts         Vite 8 + VitePWA (Workbox InjectManifest) configuration
src/styles/             Modular stylesheets (fonts, generated tokens, base & theme CSS)
src/ts/                 TypeScript runtime, workers, FlashRaw decoder, WebGPU compute, SW
src/core/               Core Studio JS modules & manifest.json
src/data/ & src/vendor-legacy/  Inline core metadata, pako, and lazy UTIF codecs
mobile/                 Touch-first mobile gallery (OPFS + IndexedDB), editor UI, export bridge
android/                Capacitor 8.7 Android shell (`com.ohmysnaps.app`) & native Java plugins
patches/                patch-package COOP/COEP patch for @capacitor/android
design/                 Design tokens (`tokens.json`, `approved.json`) & verifier
vendor/                 Binary film LUTs (`vendor/luts/*.bin`), LibRaw/HEIF/Mediabunny/DCP payloads, sample
scripts/                Web staging, Android APK build, and preview server scripts
test/                   Unit tests, token gates, WebGL2 export parity, offline SW, and Playwright UX suite
```

## Development Scripts

- `npm run dev` / `npm run build` — Vite 8 dev server & production `dist/` bundle
- `npm run typecheck` — strict TypeScript check (`tsc --noEmit`)
- `npm run tokens:gates` — regenerate/check CSS design tokens from `design/tokens.json` into `src/styles/tokens.css`
- `npm run lint:src` — verify thin HTML shell & modular `src/` layout
- `npm run unit:test` — run native Node 22 ESM/TS unit tests
- `npm run export:test` — full WebGL2 export parity suite
- `npm run mobile:test` — Playwright mobile & Android WebView UX checks

## License & Notices

GNU General Public License v3.0 — distributed without warranty; see [LICENSE](LICENSE), [LICENSES-MODELS.md](LICENSES-MODELS.md), and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

Oh My Snaps is inspired by and derived from **Chromasmith** ([TareqAmeer/Chroma-App](https://github.com/TareqAmeer/Chroma-App)); full modification dates, copyright attributions, and third-party notices are documented in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
