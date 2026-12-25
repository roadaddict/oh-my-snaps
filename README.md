# Oh My Snaps

**Offline-first film emulation, RAW development, and colour-grading studio for Web and Android.**

Oh My Snaps runs completely on-device with **135 calibrated film looks** plus **12 isolated Dehancer photochemical stocks**, real-time WebGL2 grading, FlashRaw (Rust/WASM) & LibRaw RAW decoding, HEIC/HEIF decoding, OPFS/IndexedDB persistence, and full-resolution export. No account, no cloud upload, no subscription.

## Highlights

- **135 Film Looks + 12 Dehancer Stocks**: Full catalog of Kodak, Fujifilm, cinema, instant, reversal, and B&W 33³ LUTs (`vendor/luts/*.bin`), plus an isolated **Dehancer** folder running a real scene-linear 6-stage photochemical engine (3×3 dye-coupler matrices, highlight film compression, subtractive CMY color density, H&D toe/gamma/shoulder curves with RGB crossover, optical print mediums, and panchromatic B&W weights). Import custom `.cube` LUTs and Lightroom `.xmp` presets, or save/delete inline recipes.
- **Tactile Darkroom UI**: 4 live-switchable themes (`liquid-glass`, `leica-crimson`, `material-expressive`, `swiss-mono`) and 6 toolbar styles (`bold-flat`, `swiss-type`, `fuji-tactile`, `liquid-capsule`, `expanding-pill`, `pure-minimal`), self-hosted `Syne` / `Plus Jakarta Sans` / `JetBrains Mono` typography, skeuomorphic Fuji vernier dials, and global scrub-fade so the photo dominates the viewport while adjusting.
- **Touch & Desktop Photo Viewing**: 0ms press-and-hold Original peek (plus keyboard `\`), split compare divider, live RGB histogram overlay, multi-touch pinch-to-zoom & pan (`1×–5×`), double-tap/double-click `2.5×` zoom, and Ctrl/Cmd+Wheel zoom.
- **Colour, Light & Local Editing**: Exposure, contrast, highlights/shadows/whites/blacks, RGB/channel tone curves, white balance + skin tone, unified HSL spectrum histogram + Point Color + Eyedropper, 3-way lift/gamma/gain wheels + luma, detail (clarity, texture, dehaze, sharpen, denoise), radial/linear/brush masks, spot heal, and clean 90°/flip/aspect crop.
- **Deferred Features**: See [docs/BACKLOG.md](docs/BACKLOG.md) for power features preserved in `archive/legacy-ui` while testing the clean v2 studio on Vercel.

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

### Build the Android APK

```bash
npm install
npm run android:apk
```

The debug-signed sideloadable APK is written to `android/OhMySnaps.apk`.

## Project Layout

```text
index.html              Minimal Vite 8 HTML shell
vite.config.mts         Vite 8 + VitePWA (Workbox InjectManifest) configuration
src/main.ts             Entry point & self-hosted font imports
src/styles/app.css      Unified plain-CSS theme, dock, dial & panel system
src/engine/             WebGL2 FXR pipeline, Dehancer chemistry, 135-look catalog, LUT store, edit math
src/ui/                 Gallery, Editor, vernier dials, photo canvas, panels & modals (vanilla TS)
src/ts/                 Shared runtime, OPFS store, RAW/HEIF/thumb workers, WebGPU scopes & SW
vendor/                 Binary film LUTs (vendor/luts/*.bin), DCP/HEIF/LibRaw/fflate & sample photos
android/                Capacitor 8.7 Android shell (`com.ohmysnaps.app`) & native Java plugins
patches/                patch-package COOP/COEP patch for @capacitor/android
scripts/                Web staging, Android APK build, and preview server scripts
test/                   Node 22 unit tests & Playwright mobile/desktop E2E suite
docs/                   Architecture notes & BACKLOG.md
```

## Development Scripts

- `npm run dev` / `npm run build` — Vite 8 dev server & production `dist/` bundle
- `npm run typecheck` — strict TypeScript check (`tsc --noEmit`)
- `npm run unit:test` — native Node 22 ESM/TS unit tests
- `npm run e2e:test` — Playwright mobile & desktop E2E suite against the built app
- `npm run test` — runs `typecheck`, `unit:test`, `build`, and `e2e:test`
- `npm run stage:web` — builds `dist/` and stages `www/` for Capacitor

## License & Notices

GNU General Public License v3.0 — distributed without warranty; see [LICENSE](LICENSE), [LICENSES-MODELS.md](LICENSES-MODELS.md), and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

Oh My Snaps is inspired by and derived from **Chromasmith** ([TareqAmeer/Chroma-App](https://github.com/TareqAmeer/Chroma-App)); full modification dates, copyright attributions, and third-party notices are documented in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
