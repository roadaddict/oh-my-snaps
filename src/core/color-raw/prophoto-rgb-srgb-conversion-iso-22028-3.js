// ── ProPhoto RGB → sRGB conversion (ISO 22028-3 / ROMM RGB) ─────────────────────────────────
// Lightroom's internal working colour space — Classic AND cloud/CC alike — is ProPhoto RGB, and
// its "Edit In" TIFF handoff carries that profile embedded. Lightroom Classic exposes a Color
// Space preference to change this to sRGB before handoff; Lightroom CC (cloud) has NO such
// setting at all — Adobe's own guidance for third-party Edit-In plugins is to auto-detect and
// respect whatever profile is embedded. So for cloud LR users specifically, there is no
// Lightroom-side fix available — Chromasmith has to actually convert. The whole rendering
// pipeline downstream (s2l/l2s, every LUT/adjustment) is sRGB-referenced, so a ProPhoto source
// decoded without this conversion is genuinely colorimetrically wrong (not just a display-
// tagging mismatch, which was the separate bug fixed earlier for embedSRGBTag).
// Standard published constants (not guessed/approximated) — self-verified below: a ProPhoto
// white (1,1,1) must map to an sRGB white (1,1,1) through XYZ D50→D65 Bradford adaptation, and
// it does, to 4 decimal places, which is a hard necessary condition for a correct conversion.
// ProPhoto RGB matrices, TRC helpers, self-check and convertProPhotoRGBAtoSRGB live in src/ts/color/prophoto.ts via legacy-bridge.ts
// A safe, ASCII-only subset of a decoded TIFF's basic descriptive EXIF tags — for "Save to
// Lightroom" (see UTIF.encodeImage's caller in exportFX) to carry forward into the re-encoded
// TIFF, instead of the previous behaviour of losing ALL metadata (the file being written back
// wasn't even a real TIFF — see exportFX's comment). Deliberately narrow: UTIF.encodeImage is a
// minimal encoder, empirically verified (see git history) to round-trip plain-ASCII string tags
// perfectly at any length, but to CORRUPT the specific tag containing any non-ASCII byte (e.g.
// "©") — not a size-limit issue, a character-set one. So every value is ASCII-stripped before
// being included, and only simple flat string/rational tags are attempted at all — no XMP (t700,
// often many KB), IPTC, GPS, or the EXIF sub-IFD (t34665, an offset-based substructure that isn't
// safe to blindly relocate into a freshly re-encoded file). Partial metadata preservation beats
// the previous total loss, without risking a corrupted file Lightroom can't even open.
// NOTE: the EXIF sub-IFD/GPS/XMP/IPTC (shutter/aperture/ISO/lens/capture date) ARE now restored,
// but NATIVELY: write_lightroom_tiff in main.rs re-reads the original Edit-In TIFF off disk and
// splices those structures into UTIF's output (tiff_meta.rs) — this JS whitelist stays as-is,
// feeding UTIF only what it can safely encode.
function _asciiOnly(s){return typeof s==='string'?s.replace(/[^\x20-\x7e]/g,'').trim():'';}
function safeTiffMetaFrom(ifd0){
  const out={};
  const strTag=(key,tag)=>{
    const v=ifd0[tag];
    if(Array.isArray(v)&&typeof v[0]==='string'){const s=_asciiOnly(v[0]);if(s)out[key]=[s];}
  };
  strTag('t271','t271'); // Make
  strTag('t272','t272'); // Model
  strTag('t306','t306'); // DateTime
  strTag('t315','t315'); // Artist
  strTag('t33432','t33432'); // Copyright
  strTag('t270','t270'); // ImageDescription
  return out;
}
async function loadTiff(file){
  if(typeof UTIF==='undefined'&&typeof window.__csEnsureTiffCodec==='function')await window.__csEnsureTiffCodec();
  const buf=await file.arrayBuffer();
  const ifds=UTIF.decode(buf);UTIF.decodeImage(buf,ifds[0]);
  const rgba=UTIF.toRGBA8(ifds[0]);
  // Embedded ICC profile (tag 34675) — read BEFORE the canvas is painted so a needed colour
  // conversion (ProPhoto RGB → sRGB, see convertProPhotoRGBAtoSRGB above) can run in-place on
  // rgba first; every downstream consumer (preview, masks, export) reads from this SAME canvas,
  // so converting once here fixes all of them together. Kept on the returned entry afterward
  // only for potential future diagnostic display — no longer used to tag exports (see
  // embedSRGBTag's comment: re-embedding the source's own profile onto re-rendered, now-sRGB
  // pixels was a separate, earlier bug).
  const icc=ifds[0].t34675?new Uint8Array(ifds[0].t34675):null;
  if(icc){
    const desc=iccProfileDescription(icc);
    log(`${file.name}: source TIFF color profile — ${desc||'(embedded, name unreadable)'}`,'info');
    if(desc&&/prophoto/i.test(desc)){
      convertProPhotoRGBAtoSRGB(rgba);
      log(`Converted from ProPhoto RGB to sRGB (Lightroom's internal working space — this is expected for an "Edit In" handoff, not an error)`,'ok');
    }else if(desc&&!/srgb/i.test(desc)){
      log(`⚠️ Not sRGB and not recognised as ProPhoto RGB — colors may look off vs. the original. Only sRGB and ProPhoto RGB sources are color-converted; re-export with a recognised profile if possible.`,'warn');
    }
  }
  const c=document.createElement('canvas');c.width=ifds[0].width;c.height=ifds[0].height;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer),c.width,c.height),0,0);
  // DPI from TIFF tags: t282=XResolution (RATIONAL), t296=ResolutionUnit (2=inch, 3=cm)
  // UTIF returns RATIONAL tags as nested [num,den] pairs, e.g. t282 = [[240,1]] — unpack
  // before comparing (a bare xr[0] is the array [240,1], which fails `>0` → silent 72 default).
  let dpi=72;const xr=ifds[0].t282,un=ifds[0].t296;
  if(xr&&xr.length){const rv=xr[0],v=Array.isArray(rv)?(rv[1]?rv[0]/rv[1]:rv[0]):rv;if(v>0)dpi=(un&&un[0]===3)?Math.round(v*2.54):Math.round(v);}
  const tiffMeta=safeTiffMetaFrom(ifds[0]); // basic EXIF subset for "Save to Lightroom" — see safeTiffMetaFrom's comment
  return{canvas:c,dpi,icc,tiffMeta};
}
// ═══ FORMAT REGISTRY — single source of truth ═══════════════════════════════════════════════
// Mirrored byte-for-byte into desktop/src-tauri/src/formats.rs. test/lint_formats.mjs (npm test)
// and formats.rs's own matches_html_registry() unit test both assert the two agree — if you
// edit one, edit the other, or a gate fails. Do NOT add a THIRD copy of any of these lists
// anywhere (every extension check in this file and in the desktop Rust code should go through
// the regexes/functions built from these arrays).
const FMT_RAW = ['3fr','ari','arw','bay','crw','cr2','cr3','dcr','dcs','dng','erf','fff',
  'iiq','k25','kdc','mef','mos','mrw','nef','nrw','orf','pef','pro','ptx','raf','raw',
  'rw2','rwl','sr2','srf','srw','x3f'];
// Decodable by a plain <img> in at least one shipping surface (web, WKWebView, or both).
// NEVER route these through the Rust still-decode path — the export goldens depend on
// jpg/png/webp keeping the browser-native <img> path byte-exact.
const FMT_STILL_NATIVE = ['png','jpg','jpeg','gif','webp','avif','bmp','ico','heic','heif'];
// TIFF is its own path (UTIF → loadTiff) on every platform; listed separately so it is never
// folded into either bucket above.
const FMT_STILL_TIFF = ['tif','tiff'];
// Desktop-only: no browser decodes these. The `image` crate + jxl-oxide do (still_decode.rs).
const FMT_STILL_RUST = ['exr','hdr','tga','dds','qoi','ff','pnm','pbm','pgm','ppm','pam','jxl'];
const FMT_ALL = [...FMT_RAW, ...FMT_STILL_NATIVE, ...FMT_STILL_TIFF, ...FMT_STILL_RUST];
function _fmtExtRe(arr){return new RegExp('\\.('+arr.join('|')+')$','i')}
