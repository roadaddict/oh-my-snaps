# Oh My Snaps — Deferred Feature Backlog

This backlog tracks capabilities that exist in the archived legacy UI (git tag `archive/legacy-ui`) or remain planned, which were **intentionally excluded** from the clean v2 studio shell so the web app stays fast, minimal, and faithful to the reference design while testing on Vercel.

Items can be promoted cleanly one at a time after the core web UX is signed off.

---

## Included in the Clean v2 Studio

- Unified darkroom UI with 4 themes (`liquid-glass`, `leica-crimson`, `material-expressive`, `swiss-mono`) and 6 switchable toolbar styles (`bold-flat`, `swiss-type`, `fuji-tactile`, `liquid-capsule`, `expanding-pill`, `pure-minimal`)
- Full 135 calibrated original LUT film looks (`vendor/luts/*.bin`) + 12 isolated **Dehancer** photochemical stocks (real scene-linear 3×3 dye-coupler matrices, highlight compression, subtractive CMY density, H&D toe/gamma/shoulder curves with RGB crossover, optical print mediums, panchromatic B&W weights)
- Custom `.cube` 3D LUT and Adobe Lightroom `.xmp` preset import + inline recipe saving/deletion
- Film Lab (Print medium, Push/Pull, Density, Compression, Halation, Bloom, Grain, Grain Size, Fade, Vignette, Light Leak)
- Adjust tools: Light, RGB/Channel Tone Curves, Color (Temp/Tint/Vibrance/Saturation/Skin), unified HSL Histogram + Point Color + Eyedropper, 3-Way Color Grading Wheels + Luma, Detail (Clarity/Texture/Dehaze/Sharpen/Denoise), Radial/Linear/Brush Masks, Spot Heal
- Crop (90° Rotate, Flip H/V, Aspect Ratio presets + orientation swap, grid overlays)
- 0ms press-and-hold Original peek (+ keyboard `\`), Split Compare divider, live RGB Histogram overlay, multi-touch pinch-to-zoom & pan (`1×–5×`), double-tap/double-click `2.5×` zoom, Ctrl/Cmd+Wheel zoom
- Non-destructive Edit History timeline, Undo/Redo, Copy/Paste edits, Color Match from another photo, ZIP Library Backup/Restore, full-res Canvas/WebGL2 Export

---

## Deferred Features (Available in `archive/legacy-ui`)

### Android / Capacitor Native Integration
- [ ] Native Android gallery save (`Documents/Oh My Snaps` & Photos album via `@capacitor-community/media`) and Share Sheet export
- [ ] Android Share Sheet incoming import (`SEND` / `SEND_MULTIPLE`) into the v2 library
- [ ] Hardware back-button handling for sub-sheets, modals, and zoom reset
- [ ] In-app sideload update check comparing GitHub release build marker against `BUILD` in `src/engine/build-info.ts`
- [ ] Re-verify Capacitor Android APK build (`npm run android:apk`) with the v2 UI

### Library & Workflow Power Features
- [ ] Named photo versions / virtual copies (multiple independent grade stacks per source image)
- [ ] Batch recipe queue (apply current look/edits across multi-selected gallery frames)
- [ ] Selective Copy/Paste (checkboxes for Light, Color, HSL, Wheels, Film Lab, Crop)
- [ ] Trash retention UI & undo-delete toast banner polish (basic restore/empty exists when trashed frames are present)
- [ ] Guided missing-file relink for external library backups

### Color Science, RAW & Optics
- [ ] Camera-specific DCP profile selection & dual-illuminant rendering (`vendor/dcp/` payloads are kept on disk)
- [ ] Full manual LibRaw / FlashRaw exposure & white-balance pre-decode tuning sliders
- [ ] Dust & scratches procedural overlay controls
- [ ] Film border frames (archived under `archive/legacy-ui:vendor/frames/`)

### Smart / Compute-Heavy Additions
- [ ] AI auto-enhance suggestion pass (`src/ts/color/auto-enhance.ts` kept for future hookup)
- [ ] On-device AI subject & sky masking segmentation
- [ ] On-device AI blemish / object inpainting
- [ ] WebGPU compute scopes (waveform, vectorscope, RGB parade) using `src/ts/webgpu/scope-compute.ts`

### Out of Scope for Current Web Studio
- [ ] Video clip grading & export (removed `vendor/mediabunny/`)
- [ ] Desktop Tauri / Windows / macOS native shells and custom titlebar menus
- [ ] Book/print layout & freeform collage editor
- [ ] Straighten & Skew perspective sliders (explicitly kept out of Crop UI)
