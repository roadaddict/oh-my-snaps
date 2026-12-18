# Contributing to Oh My Snaps

Thanks for contributing! This covers running, testing, and building the WebApp and Android shell.

## Run locally

```bash
npm install
npm run dev       # Vite 8 live dev server with HMR at http://localhost:8080/
# or build & preview the production output:
npm run preview
```

`index.html` is the canonical entrypoint (~225 KB shell), with modular CSS in `src/styles/`, TypeScript workers/runtime in `src/ts/`, and bundled core modules in `src/core/`. `dist/sw.js` (Workbox + COOP/COEP headers) enables `SharedArrayBuffer` client-side so multi-threaded WASM RAW decoding and full offline reload work out of the box.

## Tests & Verification

```bash
npm test                                  # typecheck, lint, unit tests, token gates, vite build, editor checks, mobile UX
npm run export:test                       # 35 WebGL2 export parity renders across fixtures & recipes
node test/onboarding_first_edit.mjs       # onboarding modal & sample workflow
node test/editor_offline_check.mjs        # Workbox SW COOP/COEP + offline reload verification
node test/raw_flashraw_smoke.mjs          # FlashRaw WASM RAW decoder smoke test
```

## Android app (Capacitor)

```bash
npm run android:apk
```

Builds and stages `dist/` via `scripts/stage-web.sh` into `www/`, syncs Capacitor (`com.ohmysnaps.app`), and compiles `android/OhMySnaps.apk` ([workflow](https://github.com/roadaddict/oh-my-snaps/actions/workflows/android-apk.yml)). See [docs/android-shell.md](docs/android-shell.md).

## Licensing

Oh My Snaps is licensed under GNU GPL-3.0 ([LICENSE](LICENSE)). See [LICENSES-MODELS.md](LICENSES-MODELS.md) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) for third-party model weights, LUT presets, and library attributions.
