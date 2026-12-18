# Third-Party Notices & GPL-3.0 Attribution

Oh My Snaps is free software licensed under the **GNU General Public License v3.0 (GPL-3.0)** — see [LICENSE](LICENSE).

## Copyright & Upstream Provenance

- **Oh My Snaps modifications**: Copyright (C) 2026 `roadaddict` (https://github.com/roadaddict/oh-my-snaps)
- **Upstream inspiration & original work**: Inspired by and derived from **Chromasmith** (https://github.com/TareqAmeer/Chroma-App), originally created by Tareq Ameer and contributors under GNU GPL-3.0.

## Modification Notice & Corresponding Source (GPL-3.0 Sections 4, 5 & 6)

**Modified: 2026-12-18** — Substantial derivative modifications by `roadaddict` relative to upstream Chromasmith, including Vite 8 + Rolldown/Oxc modularization, TypeScript strict modules, OPFS binary original storage with integrity checks and self-healing, multi-threaded Web Worker thumbnail/HEIC/FlashRaw pipelines, progressive WebGPU histogram compute shaders, Workbox + COOP/COEP PWA offline support, curated multi-device mobile/tablet UI, original sample/OG assets, and full rebranding to **Oh My Snaps** (`com.ohmysnaps.app`).

In accordance with GNU GPL-3.0 Sections 4–6 and 15–16:
- All corresponding source code is publicly available under GNU GPL-3.0 at https://github.com/roadaddict/oh-my-snaps.
- The original GPL-3.0 license terms and third-party copyright/attribution notices remain intact.
- **No warranty**: This program is distributed in the hope that it will be useful, but **WITHOUT ANY WARRANTY**; without even the implied warranty of **MERCHANTABILITY** or **FITNESS FOR A PARTICULAR PURPOSE** (see GPL-3.0 Sections 15–16).

## Key Open-Source & Data Attributions

- **Spektrafilm LUT Presets** (`vendor/luts/spektra_*.bin`): Derived from `spektrafilm` by Andrea Volpato (https://github.com/andreavolpato/spektrafilm), licensed under **CC BY-SA 4.0**. Modified by quantizing baked 33³ film/print curves and highlight shoulders to 8-bit `.bin` tables (see [LICENSES-MODELS.md](LICENSES-MODELS.md)).
- **FlashRaw & LibRaw**: Camera RAW decoding via **FlashRaw** (`flashraw`, MIT OR Apache-2.0, by Yassine Bouanane — https://github.com/ybouane/flashraw) and **LibRaw** WASM.
- **libheif / Mediabunny / fflate / pako / UTIF**: On-device HEIC/HEIF, MP4, ZIP, deflate, and TIFF decoding/encoding libraries (MPL-2.0 / MIT / LGPL-3.0 as applicable).
- **Monk Skin Tone Scale**: Swatches follow Ellis Monk / Google (2023), licensed **CC BY 4.0**.
- **GeoNames**: Offline place-name data derived from GeoNames `cities15000` (https://www.geonames.org), **CC BY 4.0**.
- **AI / ML Weights**: See [LICENSES-MODELS.md](LICENSES-MODELS.md) for per-model licensing details.
