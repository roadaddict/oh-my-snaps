// OKLab helpers live in src/ts/color/oklab.ts and are bridged via legacy-bridge.ts.
const MSK_MAX=8;   // must match mskA..mskK[8] in the lut shader and the two maskTex/maskTex2 raster channels
const CR_MAX_SAMPLES=8;   // must match mskCS's 2-per-vec4 packing and colRangeWeight's unrolled max.
// Raised from 6: auto-seeding (mskAutoSamples, k=4) already claims 4 of the old 6 slots, leaving
// only 2 for a manual shift-click add-on — too little headroom on a subject with more than two
// extra tonal zones (group shots, mixed lighting). 8 gives auto-seed the same 4 plus 4 free slots.

// ══ RASTER MASK STORAGE ══════════════════════════════════════════════════════════════════════
// A raster mask's `px` is a Uint8ClampedArray of 0..255 coverage, one byte per pixel, at
// mskTexDims() resolution (up to 2048px on the long edge = ~2.8M px).
//
// ⚠️ It used to be a plain `new Array(w*h)` of JS numbers — 8 bytes per pixel instead of 1, and
// far worse once serialized: `JSON.stringify` writes each entry as up to 4 characters of text.
// Combined with history retaining 20 snapshots, ONE brush mask on a 24MP photo cost well over a
// hundred megabytes (measured: 9.5MB of history JSON for a mere 512x384 mask). Typed storage
// plus base64 for the serialized form is ~14x smaller in memory and ~3x smaller on disk.
//
// ⚠️ A Uint8ClampedArray does NOT survive JSON.stringify — it serializes to {"0":..,"1":..},
// which is both enormous and lossy on the way back. Every persistence path (session save,
// Library sidecar, copy/paste recipe, undo history) must therefore go through _mskToSnap /
// _mskFromSnap rather than JSON-cloning a live mask directly.
// Deep copy for plain state (curves/HSL/geometry/canvas). structuredClone is available in every
// engine this app runs in; the JSON fallback keeps an ancient WKWebView from throwing.
const _clone=(v)=>{try{return structuredClone(v);}catch(e){return JSON.parse(JSON.stringify(v));}};
// E7: `frozen` = the caller says px is not mutated in place (history rasters / masks with _pxFrozen: mskPxForWrite
// clones before any write). Only then is the encoding memoised per array, and the hit is re-validated by a
// full-array word hash (~1ms per 2.8MB vs ~10ms+ for btoa) so a stray in-place write can never serve stale bytes.
const _pxB64Memo=new WeakMap();
function _pxHash(px){
  let h=2166136261>>>0;const n=px.length>>2;
  if(!(px.byteOffset&3)){const w=new Uint32Array(px.buffer,px.byteOffset,n);for(let i=0;i<n;i++)h=Math.imul(h^w[i],16777619);}
  else for(let i=0;i<n*4;i++)h=Math.imul(h^px[i],16777619);
  for(let i=n*4;i<px.length;i++)h=Math.imul(h^px[i],16777619);
  return h>>>0;
}
function _pxToB64(px,frozen){
  if(frozen){const c=_pxB64Memo.get(px),h=_pxHash(px);if(c&&c.h===h&&c.n===px.length)return c.r;const r=_pxToB64(px);_pxB64Memo.set(px,{h,n:px.length,r});return r;}
  let bin='';const CH=0x8000;                      // chunked: apply() blows the stack on ~2.8M args
  for(let i=0;i<px.length;i+=CH)bin+=String.fromCharCode.apply(null,px.subarray(i,Math.min(i+CH,px.length)));
  return btoa(bin);
}
function _pxFromB64(s){
  const bin=atob(s),a=new Uint8ClampedArray(bin.length);
  for(let i=0;i<bin.length;i++)a[i]=bin.charCodeAt(i);
  return a;
}
// Snapshot (plain-JSON) form of a live mask. `skipRaster` is for the undo-history path, which
// keeps the raster alive by REFERENCE instead (see fxHistoryPush) — encoding it there would
// re-pay base64 on every debounced slider tick for data that is already in memory.
// ⚠️ Both directions must clone the nested arrays, not alias them. A shallow copy would leave a
// live mask and the snapshot it came from sharing one crSamples/aiPoints array, so adding an
// eyedropper sample would retroactively mutate the undo entry it was restored from.
function _mskToSnap(m,skipRaster){
  const o={};
  for(const k in m){if(k==='px'||k[0]==='_')continue;o[k]=m[k];}
  o.crSamples=(m.crSamples||[]).map(p=>Object.assign({},p));
  if(m.aiPoints)o.aiPoints=m.aiPoints.map(p=>Object.assign({},p));
  if(m.aiBox)o.aiBox=Object.assign({},m.aiBox);
  if(m.crv)o.crv=m.crv.map(p=>p.slice());
  if(m.aiProvenance)o.aiProvenance=_mskNormalizeAIProvenance(m.aiProvenance);
  if(!skipRaster&&m.px&&m.px.length)o.pxb64=_pxToB64(m.px,m._pxFrozen===true);
  return o;
}
function _mskFromSnap(o){
  const m=Object.assign({},o);
  if(o.crv)m.crv=o.crv.map(p=>p.slice());
  m.crSamples=(o.crSamples||[]).map(p=>Object.assign({},p));
  if(o.aiPoints)m.aiPoints=o.aiPoints.map(p=>Object.assign({},p));
  if(o.aiBox)m.aiBox=Object.assign({},o.aiBox);
  if(o.aiProvenance)m.aiProvenance=_mskNormalizeAIProvenance(o.aiProvenance);
  return _mskMigrate(m);
}
function _mskCloneLive(m){return _mskFromSnap(_mskToSnap(m));}
window.chromasmithMaskToSnapshot=m=>_mskToSnap(m);
