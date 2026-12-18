// ── Google Photos OAuth callback (runs in the SIGN-IN POPUP, not the app) ─────
// This page is cross-origin isolated (coi-serviceworker sets COOP same-origin for
// SharedArrayBuffer), which DISOWNS every popup — window.opener/postMessage can never reach
// back, so Google's GIS popup library is unusable here. Instead gpAuth() opens a manual
// implicit-flow popup that redirects back to THIS page with the token in the hash
// (state=gpcb); this handler stores it in localStorage (which crosses COOP boundaries fine —
// the opener listens for the storage event), then halts app boot in the popup.
const _GP_CB=(()=>{try{
  if(!/[#&]state=gpcb(&|$)/.test(location.hash))return false;
  const p=new URLSearchParams(location.hash.slice(1));
  localStorage.setItem('gpTokRelay',JSON.stringify({at:p.get('access_token')||'',err:p.get('error')||'',
    exp:Date.now()+(parseInt(p.get('expires_in')||'3600',10)||3600)*1000,t:Date.now()}));
  history.replaceState(null,'',location.pathname+location.search);
  document.documentElement.innerHTML='<body style="background:#141414;color:#ddd;font:14px system-ui;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">Google Photos connected &#10003; — you can close this window.</body>';
  setTimeout(()=>{try{window.close()}catch(e){}},150);
  return true;
}catch(e){return false}})();
if(_GP_CB)throw new Error('gp-oauth-callback — not an error: halting app boot inside the sign-in popup');
// ═══════════════════════════
// COLOUR MATH
// ═══════════════════════════
const sat=(r,g,b)=>{const mx=Math.max(r,g,b);return mx>0?(mx-Math.min(r,g,b))/mx:0};
const lum=(r,g,b)=>0.2126*r+0.7152*g+0.0722*b;
function gm(v,c,w){return Math.exp(-Math.pow(v-c,2)/(2*w*w))}
function contrast(v,c,p=.18){const e=1e-9;return v<=p?p*Math.pow(Math.max(v/p,e),1-c*.25):1-(1-p)*Math.pow(Math.max((1-v)/(1-p),e),1-c*.25)}
// Color Grading (3-way) — equiluminant hue/sat rotation + independent luminance
// offset. The chroma "tint" is a triad of cosines spaced 120° apart, which sums to
// zero by construction (cos θ + cos(θ−120°) + cos(θ+120°) ≡ 0) — i.e. it is
// PROVABLY luminance-neutral: rotating hue/raising sat can never shift overall
// brightness, only the explicit `l` term can. This fully decouples (h,s) from l,
// so deriveXMP's inverse is an exact closed-form projection (no joint nonlinear
// solve, no cross-talk — contrast with the old hsv2r-based tint, whose mean shifts
// with hue and silently leaked into the fitted Luminance values). Zones weighted by
// CURRENT (post-tone, pre-CG) luminance lv0. cg={shadow,mid,high}{h,s,l},
// h:0-360 s:0-100 l:-100..100. CG_ZONES centers/widths shared with the deriver.
const CG_K=0.6,CG_ZONES=[['shadow',.20,.18],['mid',.50,.20],['high',.82,.16]];
function cgTint(hueDeg,satPct){
  const th=hueDeg*Math.PI/180,m=(satPct/100)*CG_K*.5;
  return[m*Math.cos(th),m*Math.cos(th-2*Math.PI/3),m*Math.cos(th+2*Math.PI/3)];
}
function applyCG(R,G,B,lv0,cg){
  if(!cg)return[R,G,B];
  for(const[zn,zc,zw] of CG_ZONES){const z=cg[zn];if(!z)continue;const w=gm(lv0,zc,zw);
    if(z.s){const[tr,tg,tb]=cgTint(z.h||0,z.s);R+=w*tr;G+=w*tg;B+=w*tb}
    if(z.l){const lo=w*(z.l/100)*.5;R+=lo;G+=lo;B+=lo}}
  return[Math.max(0,Math.min(1,R)),Math.max(0,Math.min(1,G)),Math.max(0,Math.min(1,B))];
}
// Tone-only stage (exposure/contrast/shadows/highlights/whites/blacks) — split out
// of applyGrade so deriveXMP can replay EXACTLY this stage (with its own derived
// Exposure/Highlights/Shadows numbers) to get the same `graded(src)` baseline that
// HSL/CG actually receive as input — measuring color/lum deltas against raw src
// would misattribute the global tonal shift as a per-band/per-zone color effect.
function applyTone(r,g,b,s){
  let R=s2l(r),G=s2l(g),B=s2l(b);const es=Math.pow(2,s.exposure*.75);
  R=Math.min(1,R*es);G=Math.min(1,G*es);B=Math.min(1,B*es);
  const c=s.contrast/100;R=contrast(R,c);G=contrast(G,c);B=contrast(B,c);
  R=l2s(R);G=l2s(G);B=l2s(B);
  const lv=lum(R,G,B),adj=(s.shadows/200)*.30*gm(lv,.22,.18)+(s.highlights/200)*.33*gm(lv,.82,.14)+(s.whites/200)*.18*gm(lv,.92,.10)+(s.blacks/200)*.20*gm(lv,.08,.10);
  return[Math.max(0,Math.min(1,R+adj)),Math.max(0,Math.min(1,G+adj)),Math.max(0,Math.min(1,B+adj))];
}
function applyGrade(r,g,b,s){
  let[R,G,B]=applyTone(r,g,b,s);
  const lv0=lum(R,G,B);
  [R,G,B]=applyHSL(R,G,B,s.hue,s.sat,s.lum);
  return applyCG(R,G,B,lv0,s.cg);
}

// ═══════════════════════════
// LUT OPS
// ═══════════════════════════
const SZ=33,S2=SZ*SZ;
const li=(r,g,b)=>(r*S2+g*SZ+b)*3;
function sampleLUT(lut,r,g,b){
  const sc=SZ-1,ri=r*sc,gi=g*sc,bi=b*sc;
  const r0=Math.min(ri|0,sc-1),g0=Math.min(gi|0,sc-1),b0=Math.min(bi|0,sc-1);
  const rf=ri-r0,gf=gi-g0,bf=bi-b0;
  let or=0,og=0,ob=0;
  for(let dr=0;dr<2;dr++)for(let dg=0;dg<2;dg++)for(let db=0;db<2;db++){
    const w=(dr?rf:1-rf)*(dg?gf:1-gf)*(db?bf:1-bf),i=li(r0+dr,g0+dg,b0+db);
    or+=lut[i]*w;og+=lut[i+1]*w;ob+=lut[i+2]*w;
  }return[or,og,ob];
}
function writeCube(lut,title){
  const L=[`TITLE "${title}"`,`#LUMIXPHOTOSTYLE STD`,`LUT_3D_SIZE ${SZ}`,``];
  for(let b=0;b<SZ;b++)for(let g=0;g<SZ;g++)for(let r=0;r<SZ;r++){const i=li(r,g,b);L.push(`${lut[i].toFixed(6)} ${lut[i+1].toFixed(6)} ${lut[i+2].toFixed(6)}`)}
  return L.join('\n');
}
// Trilinear sample of an arbitrary-size N³ LUT stored R-fastest ((r*N+g)*N+b)*3.
function sampleLUTn(src,N,r,g,b){
  const sc=N-1,ri=r*sc,gi=g*sc,bi=b*sc;
  const r0=Math.min(ri|0,sc-1),g0=Math.min(gi|0,sc-1),b0=Math.min(bi|0,sc-1);
  const rf=ri-r0,gf=gi-g0,bf=bi-b0;let or=0,og=0,ob=0;
  for(let dr=0;dr<2;dr++)for(let dg=0;dg<2;dg++)for(let db=0;db<2;db++){
    const w=(dr?rf:1-rf)*(dg?gf:1-gf)*(db?bf:1-bf),i=(((r0+dr)*N+(g0+dg))*N+(b0+db))*3;
    or+=src[i]*w;og+=src[i+1]*w;ob+=src[i+2]*w;
  }return[or,og,ob];
}
// Parse a .cube into our 33³ li-layout LUT. Robust to: any LUT_3D_SIZE (resampled to 33³
// via trilinear interp), DOMAIN_MIN/DOMAIN_MAX lines, leading/trailing whitespace, blank
// lines, CRLF, and any non-numeric metadata line (e.g. a stray header). Previously this
// assumed exactly 33³ and only stripped #/TITLE/LUT_* — so a 17³ or 65³ LUT mapped into the
// wrong cells (silent corruption) and DOMAIN_MIN/MAX rows were parsed as data → NaN/shift.
function parseCube(txt){
  let size=0;const data=[];
  for(const raw of txt.split(/\r?\n/)){
    const l=raw.trim();
    if(!l||l[0]==='#')continue;
    const up=l.toUpperCase();
    if(up.startsWith('LUT_3D_SIZE')){const v=parseInt(l.split(/\s+/)[1]);if(v>1)size=v;continue;}
    if(up.startsWith('TITLE')||up.startsWith('DOMAIN_')||up.startsWith('LUT_'))continue;
    const p=l.split(/\s+/);if(p.length<3)continue;
    const r=parseFloat(p[0]),g=parseFloat(p[1]),b=parseFloat(p[2]);
    if(!isFinite(r)||!isFinite(g)||!isFinite(b))continue; // skip any non-numeric line
    data.push(r,g,b);
  }
  const N=size>0?size:Math.max(2,Math.round(Math.cbrt(data.length/3)));
  if(data.length<N*N*N*3)return identLUT(); // truncated/garbage → safe passthrough
  const lut=new Float32Array(SZ*SZ*SZ*3);
  if(N===SZ){ // exact: cube file order is R-fastest, identical to li(r,g,b)
    let n=0;for(let b=0;b<SZ;b++)for(let g=0;g<SZ;g++)for(let r=0;r<SZ;r++){const i=li(r,g,b);lut[i]=data[n++];lut[i+1]=data[n++];lut[i+2]=data[n++]}
    return lut;
  }
  // other size: pack into an N³ source (R-fastest) then resample to 33³
  const src=new Float32Array(N*N*N*3);
  let n=0;for(let b=0;b<N;b++)for(let g=0;g<N;g++)for(let r=0;r<N;r++){const i=((r*N+g)*N+b)*3;src[i]=data[n++];src[i+1]=data[n++];src[i+2]=data[n++]}
  for(let r=0;r<SZ;r++)for(let g=0;g<SZ;g++)for(let b=0;b<SZ;b++){const[or,og,ob]=sampleLUTn(src,N,r/32,g/32,b/32),i=li(r,g,b);lut[i]=or;lut[i+1]=og;lut[i+2]=ob}
  return lut;
}
function identLUT(){const l=new Float32Array(SZ*SZ*SZ*3);for(let r=0;r<SZ;r++)for(let g=0;g<SZ;g++)for(let b=0;b<SZ;b++){const i=li(r,g,b);l[i]=r/32;l[i+1]=g/32;l[i+2]=b/32}return l}
function applyLUTtoPx(px,lut){
  const o=new Uint8ClampedArray(px.length);
  for(let i=0;i<px.length;i+=4){const[r2,g2,b2]=sampleLUT(lut,px[i]/255,px[i+1]/255,px[i+2]/255);o[i]=r2*255+.5|0;o[i+1]=g2*255+.5|0;o[i+2]=b2*255+.5|0;o[i+3]=px[i+3]}
  return o;
}

// ═══════════════════════════
// XMP PARSER
// ═══════════════════════════
function parseXMP(txt){
  const g=(a,d=0)=>{const m=txt.match(new RegExp(`crs:${a}\\s*=\\s*"([^"]+)"`));return m?parseFloat(m[1]):d};
  const C=['Red','Orange','Yellow','Green','Aqua','Blue','Purple','Magenta'],hue={},sat={},lum_={};
  C.forEach(c=>{hue[c]=g(`HueAdjustment${c}`);sat[c]=g(`SaturationAdjustment${c}`);lum_[c]=g(`LuminanceAdjustment${c}`)});
  const cg={shadow:{h:g('ColorGradeShadowHue'),s:g('ColorGradeShadowSat'),l:g('ColorGradeShadowLum')},mid:{h:g('ColorGradeMidtoneHue'),s:g('ColorGradeMidtoneSat'),l:g('ColorGradeMidtoneLum')},high:{h:g('ColorGradeHighlightHue'),s:g('ColorGradeHighlightSat'),l:g('ColorGradeHighlightLum')}};
  return{exposure:g('Exposure2012'),contrast:g('Contrast2012'),highlights:g('Highlights2012'),shadows:g('Shadows2012'),whites:g('Whites2012'),blacks:g('Blacks2012'),vibrance:g('Vibrance'),saturation:g('Saturation'),hue,sat,lum:lum_,cg};
}

// ═══════════════════════════
// IMG LOADING
// ═══════════════════════════
// Decode via <img> + object URL. Every modern browser auto-applies EXIF orientation when
// decoding an <img> (CSS image-orientation:from-image is the default), and WebGL honors
// UNPACK_FLIP_Y_WEBGL for <img> sources. A createImageBitmap version was tried and REVERTED:
// browsers IGNORE UNPACK_FLIP_Y for ImageBitmap uploads (and Safari ignores
// imageOrientation:'from-image'), so both the preview and the export came out rotated/flipped.
// Object URL instead of FileReader dataURL avoids the ~33% base64 memory overhead on big photos.
// HEIC/HEIF is decoded by the ENGINE, not by this app, and the engines disagree: WKWebView (the
// desktop shell and iOS) hands it to ImageIO and it just works, while Chromium — i.e. the Pages
// web build — cannot decode it at all and fails with a bare "could not be decoded".
//
// ⚠️ Verified rather than assumed, because a bare decode error is indistinguishable from a
// corrupt file and would send someone hunting for a bad photo: Chromium's createImageBitmap AND
// <img> both reject a real iPhone HEIC (test/probe_heic.mjs), and macOS ImageIO decodes the same
// files fine. So the message has to name the FORMAT and the surface, not just say "failed".
const HEIC_RE=/\.(heic|heif)$/i;
function _csU8ToB64(u8){let s='';for(let i=0;i<u8.length;i+=32768)s+=String.fromCharCode.apply(null,u8.subarray(i,i+32768));return btoa(s);}
function _csB64ToBlob(b64,mime){const bin=atob(b64),out=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return new Blob([out],{type:mime||'image/jpeg'});}
function _csLoadHeifLib(){
  if(window.libheif)return Promise.resolve(window.libheif);
  if(window._csHeifReady)return window._csHeifReady;
  window._csHeifReady=new Promise((resolve,reject)=>{
    const s=document.createElement('script');
    s.src=new URL('vendor/heif/libheif-bundle.js',document.baseURI).href;
    s.onload=()=>window.libheif?resolve(window.libheif):reject(new Error('libheif did not initialize'));
    s.onerror=()=>reject(new Error('Could not load HEIC decoder'));
    document.head.appendChild(s);
  });
  return window._csHeifReady;
}
window.csDecodeHeicBlob=async function(file,maxDim){
  const buf=await file.arrayBuffer();
  const jd=window.Capacitor&&window.Capacitor.Plugins&&window.Capacitor.Plugins.JpegDecode;
  if(typeof capNative==='function'&&capNative()&&jd&&typeof jd.decodeStill==='function'){
    try{
      const res=await jd.decodeStill({data:_csU8ToB64(new Uint8Array(buf)),maxDim:maxDim||0});
      if(res&&res.data)return _csB64ToBlob(res.data,res.mime||'image/jpeg');
    }catch(_){}
  }
  if(typeof window.__csDecodeHeicWorker==='function'){
    try{
      return await window.__csDecodeHeicWorker(buf,maxDim||0);
    }catch(_){}
  }
  const lib=await _csLoadHeifLib();
  const mod=window._csHeifMod||(window._csHeifMod=(typeof lib==='function'?lib():lib));
  const dec=new mod.HeifDecoder();
  const imgs=dec.decode(new Uint8Array(buf));
  if(!imgs||!imgs.length)throw new Error('Empty HEIC image');
  try{
    const img=imgs.find(im=>im.is_primary&&im.is_primary())||imgs[0];
    const w=img.get_width(),h=img.get_height();
    const cv=document.createElement('canvas');cv.width=w;cv.height=h;
    const ctx=cv.getContext('2d'),imgData=ctx.createImageData(w,h);
    await new Promise((resolve,reject)=>img.display(imgData,d=>d?resolve(d):reject(new Error('HEIC pixel decode failed'))));
    ctx.putImageData(imgData,0,0);
    let outCv=cv;
    if(maxDim>0&&Math.max(w,h)>maxDim){
      const sc=maxDim/Math.max(w,h),tw=Math.max(1,Math.round(w*sc)),th=Math.max(1,Math.round(h*sc));
      outCv=document.createElement('canvas');outCv.width=tw;outCv.height=th;
      const octx=outCv.getContext('2d');octx.imageSmoothingQuality='high';octx.drawImage(cv,0,0,tw,th);
    }
    const blob=await new Promise(r=>outCv.toBlob(r,'image/jpeg',0.94));
    if(!blob)throw new Error('Could not encode decoded HEIC frame');
    return blob;
  }finally{
    for(const im of imgs){try{if(im&&typeof im.free==='function')im.free();}catch(_){}}
  }
};