// Standalone WebGL2 FXR Engine extracted from Oh My Snaps core renderer.
// Zero DOM UI coupling — operates solely on a provided canvas and parameter object.
import { rtColourUniforms } from '../ts/color/rt-colour.ts';

export const SZ = 33;
export const S2 = SZ * SZ;
export const MSK_MAX = 8;
export const CR_MAX_SAMPLES = 8;
export const MSK_PREVIEW_RENDER_TOKEN = Symbol('mask preview only');

const FX = null;
const mskSolo = null;
const _adjSharpMaskPreview = false;
const renderPreview = null;
function isMemoryConstrained() {
  return typeof navigator !== 'undefined' && /iPhone|iPad|Android/i.test(navigator.userAgent || '');
}
function mskBuildTex() {}
async function stockShoulderBytes() {
  return null;
}
const log = (...args) => {
  if (args[1] === 'err') console.error('[FXR]', args[0]);
};

function li(r, g, b) {
  return (r * S2 + g * SZ + b) * 3;
}

const SPEKTRA_SHOULDER_KEYS=new Set([
  "spektra_fuji_c200_ca","spektra_fuji_pro_400h_ca","spektra_fuji_xtra_400_ca",
  "spektra_kodak_ektar_100_endura","spektra_kodak_gold_200_endura",
  "spektra_kodak_portra_160_endura","spektra_kodak_portra_400_endura",
  "spektra_kodak_portra_800_endura","spektra_kodak_portra_800_push1_endura",
  "spektra_kodak_portra_800_push2_endura","spektra_kodak_ultramax_400_endura",
  "spektra_kodak_verita_200d_2383","spektra_kodak_vision3_200t_2383",
  "spektra_kodak_vision3_250d_2383","spektra_kodak_vision3_500t_2383",
  "spektra_kodak_vision3_50d_2383"
]);

export function curveEval(pts){
  const n=pts.length;if(n<2){const y=n?pts[0][1]:0;return _=>y;}
  const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]),d=[],m=[];
  for(let i=0;i<n-1;i++)d.push((ys[i+1]-ys[i])/Math.max(xs[i+1]-xs[i],1e-6));
  m.push(d[0]);for(let i=1;i<n-1;i++)m.push(d[i-1]*d[i]<=0?0:(d[i-1]+d[i])/2);m.push(d[n-2]);
  for(let i=0;i<n-1;i++){if(!d[i]){m[i]=0;m[i+1]=0;continue;}const a=m[i]/d[i],b=m[i+1]/d[i],s=a*a+b*b;
    if(s>9){const t=3/Math.sqrt(s);m[i]=t*a*d[i];m[i+1]=t*b*d[i];}}
  return x=>{if(x<=xs[0])return ys[0];if(x>=xs[n-1])return ys[n-1];
    let i=0;while(x>xs[i+1])i++;const h=xs[i+1]-xs[i],t=(x-xs[i])/h,t2=t*t,t3=t2*t;
    return ys[i]*(2*t3-3*t2+1)+m[i]*h*(t3-2*t2+t)+ys[i+1]*(3*t2-2*t3)+m[i+1]*h*(t3-t2);};
}

function _mskEnsureIds(masks) {
  for (let i = 0; i < masks.length; i++) {
    if (!masks[i].id) masks[i].id = 'm_' + i;
  }
  return masks;
}

function _mskCompositionPlan(masks) {
  return {
    order: masks.map((_, i) => i),
    valid: masks.map(() => true),
  };
}

function _mskGroups(masks) {
  const root = masks.map(() => -1);
  const adj = masks.map((_, i) => i);
  const shared = masks.map(() => false);
  return { root, adj, shared };
}

function _mskGrpOffApply() {
  return () => {};
}

function mskTexDims(w, h) {
  const mw = Math.max(1, Math.round(w || 1024));
  const mh = Math.max(1, Math.round(h || 1024));
  const maxD = 1024;
  const sc = Math.min(1, maxD / Math.max(mw, mh));
  return { w: Math.max(1, Math.round(mw * sc)), h: Math.max(1, Math.round(mh * sc)) };
}

function mskDepthCoverageSource() {
  return null;
}

function mskIsEmptyColorRange() {
  return false;
}

function mskSkinTarget() {
  return { h: 0, s: 0, v: 0.5 };
}

const GPU_PREF_KEY='omsGpuPreference';
function gpuPreference(){
  try{
    const v=localStorage.getItem(GPU_PREF_KEY);
    return v==='high-performance'||v==='low-power'?v:'default';
  }catch(e){return'default';}
}
function gpuContextOptions(){
  return{preserveDrawingBuffer:true,antialias:false,premultipliedAlpha:false,powerPreference:gpuPreference()};
}
// WebKit (Safari, the macOS/iOS app's WKWebView) answers gl.getUniformLocation with a synchronous
// round trip to its GPU process, ~0.7 ms each on an Intel Mac. render() asks ~200 times per call,
// so 150 ms of a 160 ms grade was these lookups (measured live: video export spent ~2x per frame
// on them). A program's locations never change once linked, so remember them per program.
function glCacheUniformLocations(gl){
  if(!gl||gl.__csUlocCache)return;
  const raw=gl.getUniformLocation.bind(gl),byProg=new WeakMap();
  gl.getUniformLocation=(prog,name)=>{
    if(!prog)return raw(prog,name);
    let m=byProg.get(prog);if(!m){m=new Map();byProg.set(prog,m);}
    let loc=m.get(name);if(loc===undefined){loc=raw(prog,name);m.set(name,loc);}
    return loc;
  };
  // getAttribLocation is the same synchronous round trip (~2.5 ms each, 11 per render).
  const rawA=gl.getAttribLocation.bind(gl),attrByProg=new WeakMap();
  gl.getAttribLocation=(prog,name)=>{
    if(!prog)return rawA(prog,name);
    let m=attrByProg.get(prog);if(!m){m=new Map();attrByProg.set(prog,m);}
    let loc=m.get(name);if(loc===undefined){loc=rawA(prog,name);m.set(name,loc);}
    return loc;
  };
  const link=gl.linkProgram.bind(gl);gl.linkProgram=prog=>{byProg.delete(prog);attrByProg.delete(prog);return link(prog);}; // a relink invalidates
  gl.__csUlocCache=true;
}
class FXR{
  constructor(canvas){
    this.cv=canvas||document.getElementById('fx-canvas')||document.createElement('canvas');
    const options=gpuContextOptions();
    this.gl=this.cv.getContext('webgl2',options)||this.cv.getContext('experimental-webgl2',options);
    this.ok=!!this.gl;if(!this.ok)return;
    glCacheUniformLocations(this.gl);
    // A browser may later discard a high-performance context to conserve power. Persist Auto
    // for the next renderer creation instead of repeatedly asking for a context that just lost.
    this.cv.addEventListener('webglcontextlost',e=>{
      // preventDefault is what asks the browser to fire webglcontextrestored later (without it a lost context stays dead).
      try{e.preventDefault();}catch(_){}
      this._lost=true;
      if(gpuPreference()==='high-performance'){
        try{localStorage.setItem(GPU_PREF_KEY,'default');}catch(e){}
        if(typeof log==='function')log('GPU context was lost; reverting the next launch to Auto.','warn');
      }
    });
    this.cv.addEventListener('webglcontextrestored',()=>{try{this._restoreContext();}catch(err){console.error('GL context restore failed',err);if(typeof log==='function')log('Graphics context restore failed: '+(err&&err.message||err),'warn');}});
    this._init();
  }
  // Every GL object dies with the context. Rebuild this instance in place (other code holds the const FX): drop all own state except
  // the canvas and the render counter, recompile, then re-upload what only the renderer knows about (grade textures from their CPU
  // shadows, the source image). The page then re-renders (onRestored).
  _restoreContext(){
    const cv=this.cv,snap={_lutSnapshot:this._lutSnapshot,_printLutSnapshot:this._printLutSnapshot,_hslSnapshot:this._hslSnapshot,
      _curveSnapshot:this._curveSnapshot,_stockShoulderSnapshot:this._stockShoulderSnapshot},img=this._lastSetImg,rc=(this._rc||0)+1000,cb=this.onRestored,gone=this._lostLog;
    for(const k of Object.keys(this))if(k!=='cv')delete this[k];
    this.cv=cv;this.gl=cv.getContext('webgl2',gpuContextOptions());this.ok=!!this.gl;
    if(!this.ok)throw new Error('no WebGL2 context after restore');
    glCacheUniformLocations(this.gl);
    this._rc=rc;this.onRestored=cb;this._lost=false;
    this._init();
    this.resetTextureSnapshotFrom(snap);
    if(img)this.setImage(img);
    if(typeof log==='function')log('Graphics context restored; preview re-rendered.','ok');
    if(typeof this.onRestored==='function')this.onRestored();
  }
  // Lut-pass cache support: every upload into a bound texture bumps that texture's __v, so a cache key can tell "same bytes" from
  // "re-uploaded" without hashing. Conservative: unknown writes (anything not wrapped here) are never inputs of the lut pass.
  _hookTexVersions(){const gl=this.gl;if(!gl||gl.__csTexHook)return;gl.__csTexHook=true;
    let au=0;const bt={},aT=gl.activeTexture.bind(gl),bT=gl.bindTexture.bind(gl);
    gl.activeTexture=u=>{au=u-gl.TEXTURE0;return aT(u);};
    gl.bindTexture=(t,x)=>{bt[au+':'+t]=x;return bT(t,x);};
    const bump=(t)=>{const x=bt[au+':'+t];if(x)x.__v=(x.__v||0)+1;};
    ['texImage2D','texImage3D','texSubImage2D','texSubImage3D','texStorage2D','texStorage3D','copyTexImage2D','copyTexSubImage2D','copyTexSubImage3D','compressedTexImage2D','compressedTexSubImage2D','compressedTexImage3D','compressedTexSubImage3D','generateMipmap'].forEach(n=>{
      const f=gl[n];if(typeof f!=='function')return;const g=f.bind(gl);gl[n]=function(t){bump(t);return g.apply(null,arguments);};});}
  // Stage cache (lens -> nr -> lut): a preview render that opts in (opts.lutCache) skips a stage when NOTHING it reads changed since the
  // last time it wrote its texture: the key is the stage's complete uniform set + identity/upload-version of every texture it can sample
  // + the previous stage's own key. Self-validating (the key lives on the output texture, set to null by any uncached write) and never
  // used for export/tiles/offscreen targets. Typical win: only grain/halation/bloom/vignette/print/sat changed -> the lut pass (the dominant
  // GPU cost of a settled frame) is skipped.
  _stageKey(u,name,srcName,srcSig){const id=(t)=>{if(!t)return 0;if(!t.__id)t.__id=(FXR._tid=(FXR._tid||0)+1);return t.__id+'.'+(t.__v||0);};
    const tx=this.txs;
    return name+'|'+JSON.stringify(u,(k,v)=>v instanceof Float32Array?Array.from(v):v)+'|'+[this.w,this.h,srcName,srcName==='img'?id(this.imgTx):srcSig,id(tx[name]),this.imgW,this.imgH].join(',')
      +(name==='lut'?'|'+[id(this.lutTx),id(this.hslTx),id(this.pcSelTx),id(this.curveTx),id(this.maskTx),id(this.maskTx2),id(tx.stockShoulder),id(this.depthTx),id(this.mskCrvTx),id(this.drcTx)].join(','):'');}
  _stagePass(name,u,b,srcName,opts,uncacheable){
    const tx=this.txs[name];let key=null;
    if(tx&&opts&&opts.lutCache===true&&!uncacheable&&!opts.outFb&&!this._lost){
      const ss=srcName==='img'?'':(this.txs[srcName]&&this.txs[srcName]._stageSig);
      if(srcName==='img'||ss){try{key=this._stageKey(u,name,srcName,ss);}catch(e){key=null;}}
    }
    if(key!==null&&tx._stageSig===key){this._lutSkips=(this._lutSkips||0)+1;(this._stageSkips||(this._stageSkips={}))[name]=((this._stageSkips||{})[name]||0)+1;return;}
    this._pass(this.progs[name],this.fbs[name],u,b);
    if(tx)tx._stageSig=key;
  }
  _init(){
    this._hookTexVersions();
    this.progs={};this.fbs={};this.txs={};this.imgTx=null;this.lutTx=null;this.w=0;this.h=0;
    // CPU shadows let a still export copy the exact active grade textures into its own FXR.
    // These are private immutable snapshots, separate from UI state that can change mid-export.
    this._lutSnapshot=null;this._printLutSnapshot=null;this._hslSnapshot=null;
    this._curveSnapshot=null;this._depthSnapshot=null;this._stockShoulderSnapshot=null;
    this._setupQuad();this._compileAll();
  }
  _setupQuad(){const gl=this.gl,b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);this.qb=b}
  _sh(t,src){const gl=this.gl,s=gl.createShader(t);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){const e=gl.getShaderInfoLog(s);console.error('GLSL compile error:',e);log('Shader error: '+e.split('\n')[0],'err');}return s}
  _prog(vs,fs){const gl=this.gl,p=gl.createProgram();gl.attachShader(p,this._sh(gl.VERTEX_SHADER,vs));gl.attachShader(p,this._sh(gl.FRAGMENT_SHADER,fs));gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS)){const e=gl.getProgramInfoLog(p);console.error('GLSL link error:',e);log('Link error: '+e,'err');}return p}
  _compileAll(){
    const VS=`#version 300 es\nin vec2 a;out vec2 uv;\nvoid main(){uv=a*.5+.5;gl_Position=vec4(a,0,1);}`;
    // ── OKLAB (Björn Ottosson) — shared by the lut pass and lumdown, interpolated into both so the
    // skin path and the low-frequency lightness it compares against live in the SAME space.
    //
    // Why the skin tool moved here from HSV: HSV is not a perceptual space, it is a cheap
    // reprojection of RGB, and every boundary problem this tool hit lived where that shows.
    // Its "saturation" is max-min over max, which is near-identical for bright limestone and for
    // deep-shadow skin, so separating them needed two hand-tuned luminance-gated cuts. Oklab
    // CHROMA separates them outright: measured on __TM3390.jpg, rock C=0.0046 and sunglasses
    // C=0.0051, against C=0.0186 for the darkest real skin and 0.049-0.075 for lit skin — a single
    // threshold with ~3.6x margin. Oklab L is also real lightness rather than max(r,g,b), which is
    // what the frequency separation and Preserve modeling were always meant to act on.
    //
    // Constants verified before use: white/black/mid-grey give a=b=0 exactly, and a 20k-sample
    // round trip over random sRGB has a max error of 4.2e-4 / 255. Input/output is DISPLAY sRGB;
    // the linearisation is done inside, since Oklab is defined on linear light.
    const GLSL_OKLAB=`
float _ok_s2l(float c){return c<=0.04045?c/12.92:pow((c+0.055)/1.055,2.4);}
float _ok_l2s(float c){c=max(c,0.0);return c<=0.0031308?c*12.92:1.055*pow(c,1.0/2.4)-0.055;}
float _ok_cbrt(float x){return sign(x)*pow(abs(x),1.0/3.0);}
vec3 rgb2oklab(vec3 c){
  vec3 lin=vec3(_ok_s2l(c.r),_ok_s2l(c.g),_ok_s2l(c.b));
  float l=0.4122214708*lin.r+0.5363325363*lin.g+0.0514459929*lin.b;
  float m=0.2119034982*lin.r+0.6806995451*lin.g+0.1073969566*lin.b;
  float s=0.0883024619*lin.r+0.2817188376*lin.g+0.6299787005*lin.b;
  float l_=_ok_cbrt(l),m_=_ok_cbrt(m),s_=_ok_cbrt(s);
  return vec3(0.2104542553*l_+0.7936177850*m_-0.0040720468*s_,
              1.9779984951*l_-2.4285922050*m_+0.4505937099*s_,
              0.0259040371*l_+0.7827717662*m_-0.8086757660*s_);
}
vec3 oklab2rgb(vec3 lab){
  float l_=lab.x+0.3963377774*lab.y+0.2158037573*lab.z;
  float m_=lab.x-0.1055613458*lab.y-0.0638541728*lab.z;
  float s_=lab.x-0.0894841775*lab.y-1.2914855480*lab.z;
  float l=l_*l_*l_,m=m_*m_*m_,s=s_*s_*s_;
  return vec3(_ok_l2s( 4.0767416621*l-3.3077115913*m+0.2309699292*s),
              _ok_l2s(-1.2684380046*l+2.6097574011*m-0.3413193965*s),
              _ok_l2s(-0.0041960863*l-0.7034186147*m+1.7076147010*s));
}
// LCh: x = L, y = chroma, z = hue as a 0..1 turn (so the existing circular-distance code carries
// over unchanged from the HSV version).
vec3 rgb2oklch(vec3 c){
  vec3 lab=rgb2oklab(c);
  float C=length(lab.yz);
  float h=fract(atan(lab.z,lab.y)/6.28318530718+1.0);
  return vec3(lab.x,C,h);
}
vec3 oklch2rgb(vec3 lch){
  float a=lch.y*cos(lch.z*6.28318530718),b=lch.y*sin(lch.z*6.28318530718);
  return oklab2rgb(vec3(lch.x,a,b));
}
`;
    this.progs.lut=this._prog(VS,`#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 uv;out vec4 o;
uniform sampler2D img;uniform sampler3D lut3;uniform float useLut;uniform float lutMix;
// ROADMAP.md R4 -- native film-stock highlight shoulder. Extends (does not replace) the
// look LUT's own edge-clamp behaviour: texture(lut3,...) with CLAMP_TO_EDGE means any scene
// value above white (c.rgb component > 1.0) samples the SAME white-node output regardless of
// how far above white it is -- a flat clip that discards real RAW headroom (R1) before it ever
// reaches the comp-pass tonemap. stockShoulderTex is a 256x1 RGB texture (one column per
// channel), baked offline from the REAL spektrafilm density-curve model at synthetic exposures
// up to +4 stops above white (see tools/calib/ R4 notes / ROADMAP.md); its u=0 texel is, by
// construction, numerically continuous with this LUT's own white-node output (verified in the
// bake script, not assumed) so there is no seam at the c.rgb==1.0 boundary. useStockShoulder is
// 1 only when the active look is one of the 16 baked spektra_* keys AND the user picked 'Film
// stock (native)' -- gated in JS (render()), never inferred here, so this branch is fully
// unreachable (and stockShoulderTex is never sampled) at every existing recipe/golden.
uniform sampler2D stockShoulderTex;uniform float useStockShoulder;
// VIDEO source transform — the only two uniforms a video frame needs at the actual entry
// point of the pipeline (everything downstream already treats img as just "the source pixel").
// Both default to the identity so every still golden in test/golden/ stays byte-exact.
// srcFlipY: video frames are NOT flipped with UNPACK_FLIP_Y_WEBGL (see setVideoFrame's comment
// — flipping a VideoFrame can force a CPU readback), so this negates V on the SOURCE SAMPLE only.
// srcXf: 2x2 rotation packed (a,b,c,d) -> [x',y']=[a*x+b*y, c*x+d*y], applied about the uv centre,
// for the MP4 display-matrix rotation (0/90/180/270) WebCodecs does not apply for you.
uniform float srcFlipY;uniform vec4 srcXf;
// srcUvXf: video GEOMETRY (crop, 90-degree rotate, flip, straighten) as a column-major mat3 on uv (y-up),
// mapping an OUTPUT uv to the uv of the oriented source frame. Identity (the default every photo gets) is
// exact, so stills and goldens stay byte-identical. Built on the CPU by FXR.geomUvXf to reproduce applyGeomTo.
uniform mat3 srcUvXf;
// GATE WEAVE + FILM BREATH (video). A film projector's gate never holds a frame perfectly still,
// and the lamp/shutter never delivers exactly the same exposure twice — a clip graded with
// otherwise-perfect stability reads as digital no matter how good the grain is. Both default to
// zero, so a still (which has no frame index) is byte-identical to before.
// ⚠️ Both are driven by the SAME per-frame hash the grain uses (fxVideoFrameSeed), never a
// linear ramp: CLAUDE.md §12 records that a linear step near-repeats and produces a visible
// periodic pulse, which on a POSITIONAL offset would read as a rhythmic judder rather than weave.
uniform vec2 vidWeave;   // sub-pixel source offset, in uv
uniform float vidBreath; // per-frame exposure multiplier, 1.0 = none
vec2 vidUV(vec2 u){
  u=(srcUvXf*vec3(u,1.0)).xy;
  if(srcFlipY>0.5)u.y=1.0-u.y;
  vec2 c=u-0.5;
  return vec2(srcXf.x*c.x+srcXf.y*c.y,srcXf.z*c.x+srcXf.w*c.y)+0.5;
}
// Basic adjustments (applied AFTER the LUT, BEFORE film FX — so halation/bloom react to
// the edited image, as real film would). adjOn gates the whole block (default 0 = bypass,
// byte-identical to before). exposure in stops; contrast/temp/tint/tone/sat/vib in -1..1.
uniform float adjOn,adjExp,adjCon,adjHi,adjSh,adjWh,adjBl,adjTemp,adjTint,adjVib,adjSat,adjSharp,adjSharpDetail,adjSharpRadius,adjSharpMask,adjSharpMaskPreview,adjClarity,adjSkin,adjDehaze,adjTexture;
uniform float adjWavelet1,adjWavelet2,adjWavelet3,adjWaveletResidual;
uniform float useVlog;   // input transform: 1 = source is Panasonic V-Log (convert to Rec.709 first)
// CHR-262 film negative: out = fnOut * (in / base)^-p per channel, applied to every source tap (fnTex).
// fnOn=0 (default) is an exact identity and never evaluates log/exp. fnBW=1 collapses the result to luma.
uniform float fnOn,fnOut,fnBW;
uniform vec3 fnRef,fnExp;
// ROADMAP.md R1: lets basicAdjust's exposure/contrast/tonal-zone clamps pass real >1.0 values
// through to the (now-float, when this is on — see FXR._initBufs) "lut" FBO instead of clipping
// them here, so the comp shader's tonemapShoulder has genuine headroom to roll off. Deliberately
// scoped to basicAdjust ONLY — curves/HSL/masks still clamp to [0,1] even under this flag (a
// stated limit, not an oversight: extending it there is real additional work per stage, same
// "small, scoped version" tradeoff this file already makes for the gamut-warning diagnostic).
uniform float useTonemap;
uniform float useHlg;    // 1 = source is unconverted HLG (see hlg2rec709; engine-dependent)
uniform float hlgLw;     // HLG nominal peak luminance in nits (default 400; drives the BT.2408 system gamma)
// Tone curves: 256x1 RGBA table baked on the CPU (master composed with per-channel point curves,
// monotone cubic). Sampled at texel centers so an identity table is byte-identical passthrough.
uniform sampler2D curveTex;uniform float useCurve;
// HSL color mixer: a 33^3 LUT baked on the CPU from applyHSL (8 hue bands x hue/sat/lum),
// applied right after the look LUT. Gated off (and never baked) when every band is zero.
uniform sampler3D hslLut;uniform float useHsl;
// CHR-259 Point Colour "Show selection": a 33^3 R8 cube of the SELECTED range's weight (pcWeight),
// baked on the same grid and input space as hslLut and sampled at the same point. Preview-only:
// pcShowSel is forced to 0 unless render() gets the private preview token.
uniform sampler3D pcSelLut;uniform float pcShowSel;
// LOCAL ADJUSTMENTS: up to 4 ANALYTIC masks (radial ellipse / linear gradient) evaluated in
// GLOBAL image uv (uvOffL/uvScaleL) so they are resolution-independent and land identically in
// the preview, the 1:1 loupe and every export tile. Per mask: exposure/contrast/temp/sat plus
// an optional luminance-range gate and invert. Applied after basicAdjust, before the curves.
uniform float mskN;
uniform vec4 mskA[8];  // radial: cx,cy,rx,ry | linear: x0,y0 -> x1,y1 (full effect at p0, none past p1)
uniform vec4 mskB[8];  // type (0 radial / 1 linear), feather 0..1, invert 0/1, isTexture 0/1
uniform vec4 mskC[8];  // exposure (stops), contrast, temp, sat  (each -1..1-ish, pre-scaled in JS)
uniform vec4 mskD[8];  // lumLo, lumHi (0..1 range gate), highlights, shadows (tonal, -1..1)
uniform vec4 mskE[8];  // x: composition op (0 none, 1 subtract, 2 intersect, 3 add, 4 operand minus self, 5 pass operand through)
                        // (this mask's shape combined with the shape resolved by mskO), y: tint,
                        // z: hue(deg), w: Amount 0..1 — one master scale on the whole
                        // mask, so it can be dialled back without rescaling all eight sliders
uniform vec4 mskF[8];  // x: Color-paint target hue, y: amount, z: radial rotation, w: colour saturation gate
uniform vec4 mskO[8];  // x: resolved composition operand slot, y: graph-valid flag, z: true-shape aspect (0 = legacy)
uniform float mskTopo[8]; // mask slots in dependency-first order, packed by the CPU for bounded evaluation
// SKIN TONE / COLOUR RANGE (see colRangeWeight + the uniformity block in the mask loop).
// mskG gates the mask by COLOUR (which pixels), mskH/mskI say where those pixels move TO.
uniform vec4 mskG[8];  // x: number of colour samples (0 = gate off), y: CHROMA gate range 0..1
                        // (independent of hue — skin varies far more in hue/shade than in chroma,
                        // so a shared slider either over-widens chroma or under-widens hue), z
                        // unused, w: HUE gate range 0..1
// Colour-gate SAMPLES, 8 per mask, two packed per vec4 as (h0,s0,h1,s1). Mask i reads mskCS[i*4..i*4+3].
// Skin is not a ball in hue/sat space — sheen pushes lit skin toward magenta —
// so one centre cannot cover a whole body without a range so wide it swallows everything else.
// The gate is the UNION (max) of the per-sample kernels, i.e. a locus traced by several picks.
uniform vec4 mskCS[32];   // 8 masks x 8 samples, 2 per vec4 => 4 vec4 per mask (mask i: i*4 .. i*4+3)
uniform vec4 mskH[8];  // x,y,z: hue/sat/lum UNIFORMITY strength 0..1, w: "preserve modeling" 0..1 (lum only)
uniform vec4 mskI[8];  // x,y,z: target hue 0..1 / sat 0..1 / value 0..1, w: measured mean value of the gated pixels
uniform float mskShowSel; // >=0: render mask #n's EFFECTIVE selection weight in the preview display mode
uniform float mskShowSelOp;      // Selection-view overlay opacity, 0.1..1.0 (UI-only, never exported)
uniform float mskShowSelOutline; // Selection-view: >0.5 draws only the boundary of w (edge-detect), not a fill
uniform float mskShowSelMode;    // 0 colour on B&W, 1 colour on image, 2 white-on-black, 3 image on B&W, 4 image on black, 5 image on white
uniform vec3 mskShowSelColor;    // UI-only overlay colour for modes 0 and 1
uniform float mskAnyTex;  // 1 when any mask has a nonzero Texture, so the source high-pass is computed
uniform float mskAnyClarity;  // same idea for per-mask Clarity, which needs a WIDER tap set
uniform float mskAnySharp; // 1 when any mask has nonzero local Sharpen, so srcHP is computed
uniform float mskAnySharpMask; // 1 when any locally sharpened mask protects smooth areas
// Quarter-res blurred luminance of this render's own source (see progs.lumdown + two blur passes).
// Sampled in LOCAL uv, not global: the buffer is built from the same tile that is being rendered,
// and renderTiled's halo guarantees the neighbourhood the blur needed is present.
uniform sampler2D skinLum;uniform float useSkinLum;
// 4x4 box-averaged COLOUR of the source, used to evaluate the colour-range gate (see lumdown).
uniform sampler2D skinCol;uniform float useSkinCol;
uniform vec4 mskJ[8];     // x: Texture (-1..1, source high-pass gain; negative softens)
                          // z: Tan one-way (0/1) — see skinUniformity
                          // y: EXCLUDE flag — this mask applies nothing itself and is instead
                          //    subtracted from every other mask. Unlike the older "subtract prev"
                          //    (which reaches back exactly one slot, so only ONE region could ever
                          //    be excluded) any number of masks can be erasers, and order stops
                          //    mattering. z,w free.
uniform float mskAnyNR;  // 1 when any mask has nonzero Noise Reduction, so the bilateral tap ring is computed
uniform vec4 mskK[8];     // x: Noise Reduction strength 0..1 (unipolar — see srcNR block in main()).
                          // Unlike Texture/Clarity there is no "negative" reading: this operator only
                          // smooths, so 0 is simply off. y: Whites (-1..1), z: Blacks (-1..1),
                          // w: local Dehaze (-1..1).
uniform vec4 mskL[8];     // x: local Sharpen amount (-1..1); y: smooth-area protection (0..1); zw reserved.
uniform float mskShowSharpMask; // selected mask edge-protection preview index, -1 when inactive
uniform vec2 uvOffL,uvScaleL;
// CHR-289 Retinex DRC: drcMap is a per-photo R16F map of d = (log illumination - log anchor), read in GLOBAL uv so preview, loupe and tiled export agree. drcOn gates everything; shadows/highlights are strengths 0..1.
uniform sampler2D drcMap;uniform float drcOn,drcSh,drcHl;
// ROADMAP R7 — Depth Range gate (colRangeWeight's sibling): x: gate on 0/1, y: depLo, z: depHi
// (0..1, same range-gate convention as mskD's lumLo/lumHi); w: signed local Vibrance (-1..1).
// depthTx is the per-photo
// relative-depth map (0=far,1=near — see vendor/depth/README.md), uploaded ONCE per photo
// (FXR.setDepthTex), sampled here in the same photo-space "uv" skinCol already uses (NOT the
// masked-space "gm", since depth is a property of the pixel itself, not the mask's own space).
uniform vec4 mskDep[8];uniform sampler2D depthTx;uniform float useDepthTx;
// Painted/sky masks: up to 8 raster masks packed one-per-channel into TWO RGBA textures (slots
// 0-3 -> maskTex, slots 4-7 -> maskTex2), authored in JS (brush strokes or the sky heuristic) at a
// fixed resolution independent of image size, sampled here in the SAME global uv as the analytic
// masks so it lines up identically in preview/loupe/every export tile.
uniform sampler2D maskTex;
uniform sampler2D maskTex2;
uniform sampler2D mskCrvTex; // 256x8: row i = mask i's tone curve (R,G,B columns), used when mskL[i].z>0.5
uniform vec2 texSize;
float s2lp(float c){return c<=0.04045?c/12.92:pow((c+0.055)/1.055,2.4);}
float l2sp(float c){return c<=0.0031308?c*12.92:1.055*pow(max(c,0.0),1.0/2.4)-0.055;}
// V-Log (Lumix/Panasonic) -> Rec.709 input transform. Inverse V-Log EOTF constants b/c/d from
// the Panasonic V-Log/V-Gamut whitepaper (cut2 = 0.181 = 5.6*0.01+0.125); then the exact
// V-Gamut -> Rec.709 primaries matrix (both D65, derived from the published chromaticities),
// clamp, and sRGB-encode (the app's working space). 18% grey: V-Log 0.423 -> linear 0.18.
float vlogInv(float v){return v<0.181?(v-0.125)/5.6:pow(10.0,(v-0.598206)/0.241514)-0.00873;}
// ── HLG (BT.2100) -> Rec.709 ─────────────────────────────────────────────────────────────────
// Applied ONLY when the browser engine hands us an UNCONVERTED HLG frame. Measured on a real
// iPhone HLG clip (IMG_8015.MOV, frame 0, identical downsample):
//     ffmpeg naive, no conversion   mean=137.2  meanSat=29.6
//     Apple ColorSync HLG->709      mean=124.1  meanSat=41.3   <- the target
//     WKWebView (the desktop app)   mean=137.5  meanSat=30.1   <- i.e. NOT converted
//     Chromium (the web build)      mean=122.9  meanSat=41.3   <- converted correctly
// WKWebView decodes HLG and tags the VideoFrame bt709/sRGB WITHOUT converting it, which is why
// HLG footage rendered flat and ~30% under-saturated in the desktop app. See fxNeedsHlgTransform.
//
// ⚠️ This is the STANDARD chain, not a hand-rolled curve. Every constant comes from the ITU
// specs and each step is cross-checked against the colour-science reference library in
// tools/calib/hlg_to_709.py (inverse OETF matches to 2.6e-9; full EOTF to 3.1e-6 cd/m^2):
//   1. HLG inverse OETF                                    [BT.2100]
//   2. OOTF with system gamma = 1.2 + 0.42*log10(L_W/1000)  [BT.2408 formula, NOT fitted]
//   3. normalise by HLG reference white = 203 cd/m^2        [BT.2408; == eotf_BT2100_HLG(0.75)]
//   4. linear BT.2020 -> linear BT.709
//   5. clip, sRGB encode                                    [the space this pipeline works in]
// L_W defaults to 400 nits — the documented nominal for HLG-mastered material, and the best
// match to Apple's own conversion (mean abs error 6-8/255 across the sweep).
// ⚠️ Never rename these to "sample"/"output"/"filter" — reserved words in GLSL ES (CLAUDE.md 3).
const float HLG_A=0.17883277, HLG_B=0.28466892, HLG_C=0.55991073;
const float HLG_REF_WHITE_NITS=203.0;
vec3 hlgInvOetf(vec3 e){
  vec3 lo=(e*e)/3.0;
  vec3 hi=(exp((e-HLG_C)/HLG_A)+HLG_B)/12.0;
  return mix(lo,hi,step(vec3(0.5),e));
}
vec3 hlg2rec709(vec3 c,float lW){
  c=clamp(c,0.0,1.0);
  vec3 lin=hlgInvOetf(c);                                    // scene linear, BT.2020
  float ys=dot(lin,vec3(0.2627,0.6780,0.0593));              // BT.2020 luma
  float g=1.2+0.42*(log(lW/1000.0)/2.302585093);             // BT.2408 system gamma (log10)
  lin=lW*lin*pow(max(ys,1e-9),g-1.0);                        // OOTF -> display cd/m^2
  lin/=HLG_REF_WHITE_NITS;                                   // reference white -> 1.0
  lin=mat3( 1.660491,-0.124550,-0.018151,
           -0.587641, 1.132900,-0.100579,
           -0.072850,-0.008349, 1.118730)*lin;               // linear BT.2020 -> linear BT.709
  lin=clamp(lin,0.0,1.0);                                    // hard clip (BT.2407 would desaturate)
  return mix(lin*12.92, 1.055*pow(max(lin,1e-6),vec3(1.0/2.4))-0.055, step(vec3(0.0031308),lin));
}
vec3 vlog2rec709(vec3 c){
  vec3 lin=vec3(vlogInv(c.r),vlogInv(c.g),vlogInv(c.b));
  lin=mat3(1.806576,-0.170090,-0.025206,
          -0.695697, 1.305955,-0.154468,
          -0.110879,-0.135865, 1.179674)*lin;   // column-major: V-Gamut -> Rec.709
  lin=clamp(lin,0.0,1.0);
  return vec3(l2sp(lin.r),l2sp(lin.g),l2sp(lin.b));
}
float gmp(float v,float c,float w){return exp(-(v-c)*(v-c)/(2.0*w*w));}
// Same hue-rotation matrix the "CSS hue-rotate filter" spec uses (Rec.601 luma weights) — a
// well-established, cheap approximation; exact for a pure rotation of the RGB cube around the
// grey axis, which is all a "Hue" slider needs to do.
vec3 hueRotate(vec3 c,float deg){
  float a=radians(deg),cs=cos(a),sn=sin(a);
  mat3 m=mat3(
    0.213+cs*0.787-sn*0.213, 0.213-cs*0.213+sn*0.143, 0.213-cs*0.213-sn*0.787,
    0.715-cs*0.715-sn*0.715, 0.715+cs*0.285+sn*0.140, 0.715-cs*0.715+sn*0.715,
    0.072-cs*0.072+sn*0.928, 0.072-cs*0.072-sn*0.283, 0.072+cs*0.928+sn*0.072);
  vec3 r=m*c;
  return useTonemap<0.5?clamp(r,0.0,1.0):r;                 // ROADMAP.md R1 — don't clip a rotated highlight
}
// LR-style Color paint: mixes toward a FIXED target hue at the pixel's own luminance
// (not a rotation of whatever hue is already there, like TH.y/hueRotate above) — a genuine
// tint-with-a-chosen-color control per mask, distinct from the existing Temp/Tint white-balance
// sliders.
vec3 hsl2rgb(vec3 hsl){
  float h=hsl.x,s=hsl.y,l=hsl.z;
  float cc=(1.0-abs(2.0*l-1.0))*s;
  float x=cc*(1.0-abs(mod(h*6.0,2.0)-1.0));
  float m=l-cc*0.5;
  vec3 rgb;
  if(h<1.0/6.0)rgb=vec3(cc,x,0.0);
  else if(h<2.0/6.0)rgb=vec3(x,cc,0.0);
  else if(h<3.0/6.0)rgb=vec3(0.0,cc,x);
  else if(h<4.0/6.0)rgb=vec3(0.0,x,cc);
  else if(h<5.0/6.0)rgb=vec3(x,0.0,cc);
  else rgb=vec3(cc,0.0,x);
  return rgb+m;
}
vec3 tintToward(vec3 c,float hueDeg,float amt,float sat){
  float l=dot(c,vec3(.2126,.7152,.0722));
  vec3 target=hsl2rgb(vec3(mod(hueDeg,360.0)/360.0,clamp(sat,0.0,1.0),l));
  return mix(c,target,clamp(amt,0.0,1.0));
}
${GLSL_OKLAB}
// COLOUR-RANGE GATE — restricts a mask to pixels near a picked hue/saturation, so a rough brush
// or a frame-filling radial can still land on skin only. Same weighted-kernel shape as pcWeight
// (Point Color) for a consistent feel, re-centred on the pick and driven by its own Range.
// NOTE: deliberately does NOT carry over pcWeight's "min(1, s*3)" saturation floor. That term
// stops the 8-band mixer touching neutrals, but skin highlights and specular sheen are genuinely
// low-saturation — the floor would drop the brightest skin out of the selection and leave a
// bright halo along every highlight. The ws gaussian, centred on the PICKED saturation, already
// rejects neutrals correctly.
// FLAT-TOPPED kernel: full weight out to CR_CORE of the half-width, then a smooth falloff to 0.
// A plain parabola (1-(d/half)^2) only reaches exactly 1.0 AT the sample point, so every other
// pixel is slightly under-selected — and since uniformity moves each pixel by w*u*(target-x), an
// uneven w competes with the distance term and dilutes the contraction (CLAUDE.md 5b). A plateau
// makes the weight exactly 1.0 across the whole sampled band, which is what the contraction needs,
// while keeping a soft edge so the selection boundary never reads as a hard cut.
// ⚠️ Do NOT name a parameter "half" — it is a RESERVED WORD in GLSL ES. Doing so fails to compile
// the fragment shader, and the failure is SILENT in a way the backtick trap is not: the page loads
// fine and simply renders with every mask doing nothing, which looks like a logic bug for hours.
const float CR_CORE=0.45;
float crAxis(float d,float hw){
  float core=CR_CORE*hw;
  if(d<=core)return 1.0;
  float t=clamp((d-core)/max(hw-core,1e-6),0.0,1.0);
  return 1.0-t*t;
}
// Kernel for ONE sample centre. Split out so the multi-sample union below stays readable.
float crSampleWeight(vec2 hc,float ch,float cc,float hHalf,float cHalf){
  float dh=abs(hc.x-ch);if(dh>0.5)dh=1.0-dh;
  return crAxis(dh,hHalf)*crAxis(abs(hc.y-cc),cHalf);
}
float colRangeWeight(vec3 c,vec4 G,vec4 S0,vec4 S1,vec4 S2,vec4 S3){
  int n=int(G.x+0.5);
  if(n<1)return 1.0;
  vec3 lch=rgb2oklch(c);
  vec2 hc=lch.zy;                                 // (hue turn, chroma) — the two gate axes
  float hHalf=0.02+G.w*0.14;                      // hue range 0-100 -> +/-7deg .. +/-58deg
  float cHalf=0.012+G.y*0.10;                     // chroma range 0-100; skin spans ~0.019..0.075
  // UNION, not sum: overlapping samples must not push past 1, and a pixel belongs to the selection
  // if it is near ANY pick. Keeping the weight FLAT across the sampled region is what lets the
  // uniformity contraction actually converge — see CLAUDE.md 5b.
  float w=crSampleWeight(hc,S0.x,S0.y,hHalf,cHalf);
  if(n>1)w=max(w,crSampleWeight(hc,S0.z,S0.w,hHalf,cHalf));
  if(n>2)w=max(w,crSampleWeight(hc,S1.x,S1.y,hHalf,cHalf));
  if(n>3)w=max(w,crSampleWeight(hc,S1.z,S1.w,hHalf,cHalf));
  if(n>4)w=max(w,crSampleWeight(hc,S2.x,S2.y,hHalf,cHalf));
  if(n>5)w=max(w,crSampleWeight(hc,S2.z,S2.w,hHalf,cHalf));
  if(n>6)w=max(w,crSampleWeight(hc,S3.x,S3.y,hHalf,cHalf));
  if(n>7)w=max(w,crSampleWeight(hc,S3.z,S3.w,hHalf,cHalf));
  // CHROMA FLOOR — skin always carries some chroma; rock, snow, concrete, sunglasses and pupils do
  // not. This ONE threshold replaces the two hand-tuned luminance-gated cuts the HSV version
  // needed, and that simplification is the whole reason for moving to Oklab. Measured on
  // __TM3390.jpg: rock C=0.0046 and sunglass lenses C=0.0051..0.0101, against C=0.0186 for the
  // darkest real skin (shadowed pec) and C=0.0201 for the darkest beard — so 0.010..0.016 clears
  // both ends on a single perceptually-uniform axis, replacing two brightness-conditioned hacks.
  // ⚠️ This is why HSV had to go: the old dark-value cut needed to reject near-black sunglasses
  // (HSV v=0.02..0.05) but the darkest BEARD pixels sit at v=0.14, so the same cut scored them 0.12
  // and punched visible holes through the beard and chest. In chroma those cases are 2x apart
  // instead of overlapping, and both land correctly with one threshold.
  w*=smoothstep(0.010,0.016,lch.y);
  return w;
}
// SKIN TONE UNIFORMITY — the one CONTRACTIVE operator in the app. Every other colour control
// here (adjSkin, applyHSL, applyPointColors, maskAdjust) is additive: "x -> x + delta", which
// leaves the spread of the selected tones untouched. On a subject whose face is sun-exposed and
// whose chest is pale, adding a constant moves both equally — the chest stays pale RELATIVE to a
// face that is now over-cooked. This instead pulls toward a reference: "x -> x + u*(target - x)",
// so distance to the target shrinks by (1-u). Far-from-target pixels move a lot, near-target
// pixels barely move, and the spread collapses onto one tone. "Tan" then moves the TARGET (in
// JS), never the pixels, so pushing it deepens the whole selection instead of compounding on the
// parts that were already dark.
// LUM is the exception, and it needed FREQUENCY SEPARATION to work at all. Write v = vLow + vHigh,
// where vLow is the local (blurred) lightness and vHigh the fine detail. Then
//     v' = v + w*u*(target - vLow)
// moves only the LOW-frequency component toward the target and leaves vHigh untouched BY
// CONSTRUCTION — so an uneven tan evens out while pores, stubble and the shading that gives a body
// its form all survive intact. That is the pro dodge-and-burn move, expressed in one term.
// The two alternatives are both worse and were what shipped first:
//   vRef = v     -> per-pixel contraction: closes the gap but crushes the whole lightness range
//                   flat (measured: all skin collapsed into v 0.61-0.66, plasticky).
//   vRef = srcV  -> the gated region's global mean: a pure offset, form intact but the tan
//                   difference barely closes (14% at Preserve 70).
// U.w ("Preserve modeling") now blends LOCAL (0) -> GLOBAL mean (1), i.e. from true evening-out to
// a plain level shift, with the local end as the useful default. When the blur buffer is unavailable
// (useSkinLum 0) it falls back to the pixel's own value, which is the old behaviour.
vec3 skinUniformity(vec3 c,float w,vec4 U,vec4 T,float vLow,float oneWay){
  if(w<=0.001||(U.x==0.0&&U.y==0.0&&U.z==0.0))return c;
  vec3 lch=rgb2oklch(c);                          // x=L, y=chroma, z=hue turn
  float dh=T.x-lch.z;                             // shortest way round the hue wheel
  if(dh>0.5)dh-=1.0;
  if(dh<-0.5)dh+=1.0;
  lch.z=fract(lch.z+w*U.x*dh+1.0);
  lch.y+=w*U.y*(T.y-lch.y);
  float local=useSkinLum>0.5?vLow:lch.x;
  float vRef=mix(local,T.w,U.w);
  float dL=T.z-vRef;
  // ONE-WAY TAN: tanning should only ever darken. Without this, any skin already darker than the
  // target gets LIGHTENED toward it — so shadowed areas, the underside of the jaw and the edges of
  // hair are lifted, which reads as a flat, washed-out patch rather than a tan.
  // "oneWay" is now a 0..1 STRENGTH, not a hard flag: at 1 it's the original full clamp, at 0 no
  // clamp at all, and in between it blends toward the clamp — lets a photo allow a little shadow
  // lift instead of an absolute one-way rule.
  dL=mix(dL,min(dL,0.0),oneWay);
  lch.x+=w*U.z*dL;
  vec3 rgb=oklch2rgb(vec3(useTonemap<0.5?clamp(lch.x,0.0,1.0):max(lch.x,0.0),max(lch.y,0.0),lch.z));
  return useTonemap<0.5?clamp(rgb,0.0,1.0):rgb;              // ROADMAP.md R1 — skin convergence keeps highlight headroom
}
vec3 maskAdjust(vec3 c,float w,vec4 A,vec2 TH,vec4 CT){ // A: exp,con,temp,sat | TH: tint,hue(deg) | CT: colHue(deg),colAmt,rot(unused here),colSat — weighted by w
  vec3 lin=vec3(s2lp(c.r),s2lp(c.g),s2lp(c.b));
  lin*=exp2(A.x*w);                                        // exposure (stops), linear light
  lin.r*=1.0+0.22*A.z*w;lin.b*=1.0-0.22*A.z*w;             // temp (matches basicAdjust scaling)
  lin.g*=1.0-0.14*TH.x*w;lin.r*=1.0+0.05*TH.x*w;lin.b*=1.0+0.05*TH.x*w; // tint (matches basicAdjust)
  c=vec3(l2sp(lin.r),l2sp(lin.g),l2sp(lin.b));
  if(useTonemap<0.5)c=clamp(c,0.0,1.0);                    // ROADMAP.md R1 — masked highlight roll-off
  c=(c-0.5)*(1.0+A.y*w)+0.5;                               // contrast around mid-grey
  if(useTonemap<0.5)c=clamp(c,0.0,1.0);
  float l=dot(clamp(c,0.0,1.0),vec3(.2126,.7152,.0722));   // luma proxy always reads a clamped copy, like basicAdjust's zone gate
  c=mix(vec3(l),c,1.0+A.w*w);                              // saturation
  if(useTonemap<0.5)c=clamp(c,0.0,1.0);
  if(TH.y!=0.0)c=mix(c,hueRotate(c,TH.y),w);
  if(CT.y>0.0)c=tintToward(c,CT.x,CT.y*w,CT.w);
  return c;
}
// ROADMAP R11 — Lift/Gamma/Gain colour wheels, applied as the real ASC-CDL (American Society
// of Cinematographers Color Decision List) Slope/Offset/Power transform, same formula behind
// DaVinci Resolve's primary wheels and OpenColorIO's CDLTransform:
//     out = clamp( (in * slope + offset) ^ power , 0, 1 )   per channel
// slope/offset/power are computed on the CPU from the 3 wheels' (hue,radius)+luminance state
// (cdlComputeSOP in the JS — see tools/calib/verify_cdl.mjs for the Node-side validation) and passed
// in as plain vec3 uniforms, so the shader itself is just the formula, nothing to get wrong.
// useCDL is identity-gated in getFXParams (cdlIdentity()) exactly like useCurve/useHsl, so an
// all-neutral wheel state costs nothing and stays byte-identical to today's export goldens.
uniform vec3 cdlSlope;uniform vec3 cdlOffset;uniform vec3 cdlPower;uniform float useCDL;
vec3 applyCDL(vec3 c){
  if(useCDL<0.5)return c;
  vec3 base=max(c*cdlSlope+cdlOffset,0.0);                 // pow() of a negative base is undefined in GLSL
  vec3 o=vec3(pow(base.r,cdlPower.r),pow(base.g,cdlPower.g),pow(base.b,cdlPower.b));
  return clamp(o,0.0,1.0);
}
// CHR-291 channel mixer + CHR-290 Lab adjustments + CHR-291 colour toning. Runs right after the
// colour wheels (CDL), before masks and the film FX passes. Each stage is gated by a JS-side
// identity check (rtColourUniforms), so untouched values never convert and stay byte-identical.
// Mixer: linear sRGB (IEC 61966-2-1 transfer), out = M * in, rows = output R,G,B; luminance is NOT
// preserved (same as RawTherapee's mixer). Lab: CIE 1976 L*a*b* from linear sRGB via XYZ, D65
// reference white, no chromatic adaptation. Out-of-gamut results clamp to 0..1 (or only below 0
// when highlight headroom "useTonemap" is on).
uniform float rtMixOn,rtLabOn;uniform vec3 rtMixR,rtMixG,rtMixB,rtLab;uniform vec2 rtToneS,rtToneH;
const vec3 RT_WHITE=vec3(0.95047,1.0,1.08883);
float rtLabF(float t){return t>216.0/24389.0?pow(t,1.0/3.0):(24389.0/27.0*t+16.0)/116.0;}
float rtLabFi(float f){float t=f*f*f;return t>216.0/24389.0?t:(116.0*f-16.0)/(24389.0/27.0);}
vec3 rtLin2Lab(vec3 l){
  vec3 x=vec3(dot(l,vec3(0.4124564,0.3575761,0.1804375)),dot(l,vec3(0.2126729,0.7151522,0.0721750)),dot(l,vec3(0.0193339,0.1191920,0.9503041)))/RT_WHITE;
  vec3 f=vec3(rtLabF(x.x),rtLabF(x.y),rtLabF(x.z));
  return vec3(116.0*f.y-16.0,500.0*(f.x-f.y),200.0*(f.y-f.z));
}
vec3 rtLab2Lin(vec3 lab){
  float fy=(lab.x+16.0)/116.0;
  vec3 x=vec3(rtLabFi(fy+lab.y/500.0),rtLabFi(fy),rtLabFi(fy-lab.z/200.0))*RT_WHITE;
  return vec3(dot(x,vec3(3.2404542,-1.5371385,-0.4985314)),dot(x,vec3(-0.9692660,1.8760108,0.0415560)),dot(x,vec3(0.0556434,-0.2040259,1.0572252)));
}
vec3 rtColour(vec3 c){
  if(rtMixOn<0.5&&rtLabOn<0.5)return c;
  vec3 lin=vec3(s2lp(c.r),s2lp(c.g),s2lp(c.b));
  if(rtMixOn>0.5)lin=vec3(dot(rtMixR,lin),dot(rtMixG,lin),dot(rtMixB,lin));
  if(rtLabOn>0.5){
    vec3 lab=rtLin2Lab(lin);
    float L=max(lab.x,0.0);
    L=100.0*pow(L/100.0,exp2(-rtLab.x));                    // lightness: gamma on L*, 0 and 100 fixed
    L=max(50.0+(L-50.0)*(1.0+rtLab.y),0.0);                  // contrast around L* 50
    vec2 ab=lab.yz*(1.0+rtLab.z);                            // chromaticity: -1 gives neutral grey
    float tw=clamp(L/100.0,0.0,1.0);                         // toning: shadows to highlights by L*
    ab+=mix(rtToneS,rtToneH,tw)*30.0;                        // slider 100 = 30 a*/b* units
    lin=rtLab2Lin(vec3(L,ab));
  }
  lin=useTonemap<0.5?clamp(lin,0.0,1.0):max(lin,0.0);
  return vec3(l2sp(lin.r),l2sp(lin.g),l2sp(lin.b));
}
vec3 basicAdjust(vec3 c){
  if(adjOn<0.5)return c;
  // exposure + white balance in linear light
  vec3 lin=vec3(s2lp(c.r),s2lp(c.g),s2lp(c.b));
  lin*=exp2(adjExp);
  lin.r*=1.0+0.22*adjTemp; lin.b*=1.0-0.22*adjTemp;          // temp: + warmer
  lin.g*=1.0-0.14*adjTint; lin.r*=1.0+0.05*adjTint; lin.b*=1.0+0.05*adjTint; // tint: + magenta
  c=vec3(l2sp(lin.r),l2sp(lin.g),l2sp(lin.b));
  if(useTonemap<0.5)c=clamp(c,0.0,1.0);
  // contrast: S-curve around mid-grey (display space)
  c=(c-0.5)*(1.0+adjCon)+0.5;
  if(useTonemap<0.5)c=clamp(c,0.0,1.0);
  // tonal zones (highlights/shadows/whites/blacks) keyed on luminance
  float lv=dot(clamp(c,0.0,1.0),vec3(.2126,.7152,.0722)); // zone gating always reads a clamped proxy — gmp's gaussians are meant for the 0..1 display range regardless of tonemap
  float t=adjSh*0.30*gmp(lv,.25,.20)+adjHi*0.30*gmp(lv,.80,.16)+adjWh*0.18*gmp(lv,.92,.10)+adjBl*0.22*gmp(lv,.10,.12);
  c=c+t;
  if(useTonemap<0.5)c=clamp(c,0.0,1.0);
  // saturation + vibrance (vibrance scales weaker on already-saturated pixels)
  float l=dot(c,vec3(.2126,.7152,.0722));
  c=mix(vec3(l),c,1.0+adjSat);
  float mx=max(c.r,max(c.g,c.b)),mn=min(c.r,min(c.g,c.b)),sv=mx>0.0?(mx-mn)/mx:0.0;
  c=mix(vec3(l),c,1.0+adjVib*(1.0-sv));
  // Skin warmth: independent of Adobe/DCP colour-science matching (proven impractical —
  // Lightroom's per-shot chromatic-adaptation is proprietary/undocumented). Instead this is
  // a manual, hue-gated dial so skin can be tuned to taste in ONE control instead of the full
  // 8-band HSL mixer. Targets the orange/skin hue band (~10-45deg) via a soft gaussian gate
  // (same shape convention as applyHSL's per-band weighting), unaffected by other hues.
  if(adjSkin!=0.0&&mx>1e-4){
    float mx2=max(c.r,max(c.g,c.b)),mn2=min(c.r,min(c.g,c.b)),d2=mx2-mn2;
    float h=0.0;
    if(d2>1e-5){
      if(mx2==c.r)h=mod((c.g-c.b)/d2,6.0);
      else if(mx2==c.g)h=(c.b-c.r)/d2+2.0;
      else h=(c.r-c.g)/d2+4.0;
      h*=60.0;
    }
    float skinGate=exp(-pow((h-27.0)/22.0,2.0))*smoothstep(0.0,0.12,sv);
    vec3 lin2=vec3(s2lp(c.r),s2lp(c.g),s2lp(c.b));
    lin2.r*=1.0+0.30*adjSkin*skinGate; lin2.b*=1.0-0.30*adjSkin*skinGate;
    c=vec3(l2sp(lin2.r),l2sp(lin2.g),l2sp(lin2.b));
  }
  // Dehaze — cheap haze-weighted contrast/black-point/saturation lift, NOT a physical dark-channel
  // model (see ROADMAP item 9). Haze reads as BRIGHT + DESATURATED (a hazy sky or distant ridge),
  // so gate the whole effect on exactly that combination: the hazy region moves a lot, an already-
  // saturated foreground barely moves at all — the thing plain Contrast/Saturation can't do because
  // neither is keyed on brightness+desaturation together. Negative values do the inverse (adds
  // atmospheric haze back in) by construction, since every term below is linear in adjDehaze.
  if(adjDehaze!=0.0){
    float lv2=dot(c,vec3(.2126,.7152,.0722));
    float mx3=max(c.r,max(c.g,c.b)),mn3=min(c.r,min(c.g,c.b)),sv3=mx3>0.0?(mx3-mn3)/mx3:0.0;
    float haze=smoothstep(0.35,0.85,lv2)*(1.0-smoothstep(0.05,0.35,sv3));
    float amt=adjDehaze*haze;
    c=clamp((c-0.5)*(1.0+0.35*amt)+0.5,0.0,1.0);  // extra contrast in the haze band
    c=clamp(c-0.22*amt,0.0,1.0);                   // pull the veil toward black (amt<0 lifts it — adds haze)
    float l2=dot(c,vec3(.2126,.7152,.0722));
    c=clamp(mix(vec3(l2),c,1.0+0.7*amt),0.0,1.0);  // saturation lift, same haze gate
  }
  return clamp(c,0.0,1.0);
}
float mskShapeWeight(int i,vec2 gm){    // pure shape weight for mask i, no lum-gate/subtract
  vec4 A=mskA[i],B=mskB[i];
  float w;
  // S: true-shape masks (mskO.z = the photo's width/height) are measured in on-screen proportions,
  // so a rotated ellipse or diagonal gradient is not skewed on a non-square photo. 0 = the old
  // stretched 0..1 space, kept for masks saved before. Unrotated/axis-aligned shapes match either way.
  vec2 S=vec2(mskO[i].z>0.0?mskO[i].z:1.0,1.0);
  if(B.w>0.5){w=i<4?texture(maskTex,gm)[i]:texture(maskTex2,gm)[i-4];}      // painted/sky raster mask, packed channel i (slots 4-7 in maskTex2)
  else if(B.x<0.5){vec2 d0=(gm-A.xy)*S;float rot=mskF[i].z;float cr=cos(rot),sr=sin(rot);
    vec2 d1=vec2(d0.x*cr+d0.y*sr,-d0.x*sr+d0.y*cr); // rotate into the ellipse's own (unrotated) axes
    vec2 dd=d1/max(A.zw*S,vec2(1e-4));float t=length(dd);
    // Feather = where the falloff STARTS, as a fraction of the radius: f=0 is a hard edge at the
    // ellipse boundary, f=1 is a gradient all the way from the centre. NOTE the stored value is
    // 0..0.5 (the slider maps 0-100 -> 0-0.5): the original "1.0-2.0*f" form saturated at f=0.5,
    // so every value above it was identical and the top half of the slider did nothing. Keeping
    // the 2x here preserves how every already-saved mask renders while the slider regains its
    // full travel. Flat interior (LOW feather) is what lets Skin Tone uniformity converge
    // evenly — see CLAUDE.md 5b.
    float f=clamp(B.y,0.01,0.5);w=1.0-smoothstep(max(1.0-2.0*f,0.0),1.0,t);}
  // type 2 = SHAPELESS: the whole frame, so the colour and/or luminance range gates are the only
  // thing selecting. Invert is deliberately NOT applied here — inverting a full-frame shape gives
  // zero everywhere. For these masks it inverts the GATES instead, in the mask loop.
  else if(B.x>1.5){w=1.0;return w;}
  else{vec2 n=(A.zw-A.xy)*S;float t=dot((gm-A.xy)*S,n)/max(dot(n,n),1e-6);w=1.0-smoothstep(0.0,1.0,t);}
  // Shapeless masks invert only after every gate below (including depth). A baked depth raster
  // uses the texture branch above, but keeps B.x>1.5 so the same combined-invert rule applies.
  if(B.z>0.5&&B.x<1.5)w=1.0-w;
  return w;
}
// Compose complete shape/invert/range/depth coverage once, shared by adjustments and Selection
// preview. The CPU packs a dependency-first order, so nested references take at most eight steps.
// Amount/mute are adjustment strength and never change the coverage another mask can reference.
void mskSelectionWeights(vec2 gm2,vec2 uv2,vec3 srcCol,vec3 gateCol2,out float weights[8]){
  float base[8];
  for(int i=0;i<8;i++){
    base[i]=0.0;weights[i]=0.0;
    if(float(i)>=mskN)continue;
    float w=mskShapeWeight(i,gm2);
    vec4 D=mskD[i];
    if(D.x>0.001||D.y<0.999){float lv2=dot(srcCol,vec3(.2126,.7152,.0722));
      w*=smoothstep(D.x-0.12,D.x+0.03,lv2)*(1.0-smoothstep(D.y-0.03,D.y+0.12,lv2));}
    w*=colRangeWeight(gateCol2,mskG[i],mskCS[i*4],mskCS[i*4+1],mskCS[i*4+2],mskCS[i*4+3]);
    bool depthUnavailable=false;
    {vec4 Dep=mskDep[i];if(Dep.x>0.5){
      if(useDepthTx>0.5){float dv2=texture(depthTx,uv2).r;
        w*=smoothstep(Dep.y-0.06,Dep.y+0.03,dv2)*(1.0-smoothstep(Dep.z-0.03,Dep.z+0.06,dv2));}
      else{w=0.0;depthUnavailable=true;}}}
    if(mskB[i].x>1.5&&mskB[i].z>0.5)w=1.0-w;
    if(depthUnavailable)w=0.0;
    base[i]=clamp(w,0.0,1.0);
  }
  for(int step=0;step<8;step++){
    if(float(step)>=mskN)break;
    int i=int(mskTopo[step]+0.5);
    if(i<0||i>=8||float(i)>=mskN)continue;
    if(mskO[i].y<0.5){weights[i]=0.0;continue;}
    float w=base[i];int operand=int(mskO[i].x);
    if(operand>=0&&operand<8&&operand!=i){
      if(mskE[i].x>4.5)w=weights[operand];                // hidden group component: result passes through
      else if(mskE[i].x>3.5)w=max(0.0,weights[operand]-w);   // group component: running result minus this shape
      else if(mskE[i].x>2.5)w=max(w,weights[operand]);
      else if(mskE[i].x>1.5)w=min(w,weights[operand]);
      else if(mskE[i].x>0.5)w=max(0.0,w-weights[operand]);
    }
    weights[i]=clamp(w,0.0,1.0);
  }
  // Erasers are a global subtraction tool, but their own coverage includes all range gates and
  // composition. Keep this after graph resolution so all consumers see the same effective edge.
  for(int i=0;i<8;i++){
    if(float(i)>=mskN||mskJ[i].y>0.5)continue;
    for(int j=0;j<8;j++){
      if(float(j)>=mskN)break;
      if(i!=j&&mskJ[j].y>0.5)weights[i]=max(0.0,weights[i]-weights[j]);
    }
  }
}
float mskSelWAt(int i,vec2 gm2,vec2 uv2){
  vec3 srcCol=texture(img,uv2).rgb;
  vec3 gateCol2=useSkinCol>0.5?texture(skinCol,uv2).rgb:srcCol;
  float weights[8];mskSelectionWeights(gm2,uv2,srcCol,gateCol2,weights);
  return weights[i];
}
// Range weight for the per-mask NR bilateral filter (see the mskAnyNR block in main() below).
// Declared before use — see CLAUDE.md §3 on GLSL function ordering. exp(-dl^2/(2*sigR^2)) with
// sigR=0.08 (78.125 == 1/(2*0.08*0.08)), chosen ~1.3x a typical sensor-noise sigma of 0.06 — the
// standard sigma-ratio convention (Tomasi & Manduchi 1998), validated numerically in Node first.
float nrRangeW(vec3 samp,vec3 center){
  float dl=dot(samp-center,vec3(.2126,.7152,.0722));
  return exp(-dl*dl*78.125);
}
// CHR-262: negative-to-positive conversion, the same math as desktop/src-tauri/src/film_negative.rs
// (reference input -> reference output, per-channel negative power). A pure power is closed under a
// gamma change, so the exponent means the same on display-encoded or linear working values. Samples
// are floored at 0.001 so a black pixel reaches a large finite output instead of infinity.
vec3 fnConv(vec3 v){
  vec3 q=max(v,vec3(0.001))/max(fnRef,vec3(0.002));
  vec3 o=fnOut*exp(-fnExp*log(q));
  if(fnBW>.5)o=vec3(dot(o,vec3(.2126,.7152,.0722)));
  return clamp(o,vec3(0.0),vec3(8.0));
}
// Every source-image tap used by the early detail operators goes through here so sharpen, wavelet and
// noise taps see the converted positive rather than the negative.
vec4 fnTex(vec2 p){
  vec4 t=texture(img,p);
  if(fnOn>.5)t.rgb=fnConv(t.rgb);
  return t;
}
// Four-tap cross low-pass for a compact custom multiscale band control. This is not RawTherapee's
// Haar Contrast-by-Detail-Levels implementation; radii are measured in source texture pixels.
vec3 waveletLow(vec2 p,float radius){
  vec2 off=texSize*radius;
  return (fnTex(vidUV(p+vec2(off.x,0.))+vidWeave).rgb+
          fnTex(vidUV(p-vec2(off.x,0.))+vidWeave).rgb+
          fnTex(vidUV(p+vec2(0.,off.y))+vidWeave).rgb+
          fnTex(vidUV(p-vec2(0.,off.y))+vidWeave).rgb)*(0.25*vidBreath);
}
void main(){vec4 c=fnTex(vidUV(uv)+vidWeave);
if(vidBreath!=1.0)c.rgb*=vidBreath;
// Source-pixel high-pass, computed ONCE. Used by the global Sharpen/Clarity below and, when any
// mask asks for it, by the per-mask Texture control in the mask loop. Hoisted (rather than
// recomputed there) so the 4 extra taps are paid at most once per pixel — and skipped entirely
// when nothing needs it, so the default path costs exactly what it did before.
vec3 srcHP=vec3(0.0);
bool needHP=(adjOn>.5&&(adjSharp!=0.||adjClarity!=0.))||mskAnyTex>0.5||mskAnySharp>0.5;
if(needHP){
  vec3 nb=(fnTex(vidUV(uv+vec2(0.,texSize.y)))+fnTex(vidUV(uv-vec2(0.,texSize.y)))
          +fnTex(vidUV(uv+vec2(texSize.x,0.)))+fnTex(vidUV(uv-vec2(texSize.x,0.)))).rgb*0.25;
  srcHP=c.rgb-nb;
}
// WIDE source high-pass, for per-mask Clarity. Deliberately a separate, larger radius rather
// than reusing srcHP: Texture (radius 1) moves skin GRAIN, Clarity (radius 3) moves the
// midtone structure a portrait retoucher actually reaches for, and at the same radius the two
// controls would just be one control with two names. Gated so the 4 extra taps are never paid
// by a photo that doesn't ask for them, exactly like mskAnyTex.
vec3 srcHPW=vec3(0.0);
if(mskAnyClarity>0.5){
  float rW=3.0;
  vec3 nbW=(fnTex(vidUV(uv+vec2(0.,texSize.y*rW)))+fnTex(vidUV(uv-vec2(0.,texSize.y*rW)))
           +fnTex(vidUV(uv+vec2(texSize.x*rW,0.)))+fnTex(vidUV(uv-vec2(texSize.x*rW,0.)))).rgb*0.25;
  srcHPW=c.rgb-nbW;
}
vec3 srcHPSharp=srcHP,srcHPWSharp=srcHPW;
if(adjSharp!=0.0&&abs(adjSharpRadius-1.0)>0.001){
  vec2 sharpOff=texSize*adjSharpRadius;
  vec3 sharpNb=(fnTex(vidUV(uv+vec2(0.,sharpOff.y)))+fnTex(vidUV(uv-vec2(0.,sharpOff.y)))
               +fnTex(vidUV(uv+vec2(sharpOff.x,0.)))+fnTex(vidUV(uv-vec2(sharpOff.x,0.)))).rgb*0.25;
  srcHPSharp=c.rgb-sharpNb;
  if(adjSharpDetail>0.5){
    vec2 wideOff=sharpOff*3.0;
    vec3 wideNb=(fnTex(vidUV(uv+vec2(0.,wideOff.y)))+fnTex(vidUV(uv-vec2(0.,wideOff.y)))
                +fnTex(vidUV(uv+vec2(wideOff.x,0.)))+fnTex(vidUV(uv-vec2(wideOff.x,0.)))).rgb*0.25;
    srcHPWSharp=c.rgb-wideNb;
  }
}
float sharpKeep=1.0;
bool showSharpMask=adjSharpMaskPreview>0.5;
if(adjSharpMask>0.0&&(adjSharp!=0.0||showSharpMask)){
  vec2 sharpDX=vec2(texSize.x,0.0),sharpDY=vec2(0.0,texSize.y);
  float lumL=dot(fnTex(vidUV(uv-sharpDX)).rgb,vec3(.2126,.7152,.0722));
  float lumR=dot(fnTex(vidUV(uv+sharpDX)).rgb,vec3(.2126,.7152,.0722));
  float lumU=dot(fnTex(vidUV(uv-sharpDY)).rgb,vec3(.2126,.7152,.0722));
  float lumD=dot(fnTex(vidUV(uv+sharpDY)).rgb,vec3(.2126,.7152,.0722));
  float edge=max(abs(lumR-lumL),abs(lumD-lumU));
  float threshold=0.12*adjSharpMask;
  sharpKeep=smoothstep(threshold,threshold+0.025,edge);
}
float localSharpEdge=0.0;
if(mskAnySharpMask>0.5||mskShowSharpMask>=0.0){
  float localLumL=dot(fnTex(vidUV(uv-vec2(texSize.x,0.0))).rgb,vec3(.2126,.7152,.0722));
  float localLumR=dot(fnTex(vidUV(uv+vec2(texSize.x,0.0))).rgb,vec3(.2126,.7152,.0722));
  float localLumU=dot(fnTex(vidUV(uv-vec2(0.0,texSize.y))).rgb,vec3(.2126,.7152,.0722));
  float localLumD=dot(fnTex(vidUV(uv+vec2(0.0,texSize.y))).rgb,vec3(.2126,.7152,.0722));
  localSharpEdge=max(abs(localLumR-localLumL),abs(localLumD-localLumU));
}
if(adjOn>.5&&adjSharp!=0.&&abs(adjSharpDetail-0.5)>0.001&&(mskAnyClarity<0.5)){
  float detailRadius=3.0;
  vec3 nbDetail=(fnTex(vidUV(uv+vec2(0.,texSize.y*detailRadius)))+fnTex(vidUV(uv-vec2(0.,texSize.y*detailRadius)))
                +fnTex(vidUV(uv+vec2(texSize.x*detailRadius,0.)))+fnTex(vidUV(uv-vec2(texSize.x*detailRadius,0.)))).rgb*0.25;
  srcHPW=c.rgb-nbDetail;
}
// Per-mask Noise Reduction: a small, FIXED 3x3 bilateral filter (Tomasi & Manduchi 1998 — spatial
// Gaussian x range Gaussian) on SOURCE pixels, same pre-grade/post-apply convention as Texture and
// Clarity above. Unlike a box blur, taps that differ a lot in luminance from the center (i.e.
// across an edge) are down-weighted, so it smooths grain within a region without blurring across
// a boundary — validated numerically in Node against a synthetic step+noise chart before this GLSL
// was written (9-tap bilateral cut flat-region noise variance ~2.7x vs the untouched noisy image,
// while a same-tap-count box blur nearly DOUBLED the edge error by bleeding across the boundary).
// Spatial weights are baked constants for the fixed ring (sigS=0.9 texel): orthogonal neighbours
// 0.540, diagonal neighbours 0.291, center is always 1.0. Gated on mskAnyNR exactly like
// mskAnyTex/mskAnyClarity, so the 8 extra taps are never paid by a photo that doesn't ask for them.
vec3 srcNR=vec3(0.0);
if(mskAnyNR>0.5){
  vec3 cc=c.rgb;
  vec3 s10=fnTex(vidUV(uv+vec2(0.0,-texSize.y))).rgb;
  vec3 s01=fnTex(vidUV(uv+vec2(-texSize.x,0.0))).rgb;
  vec3 s21=fnTex(vidUV(uv+vec2(texSize.x,0.0))).rgb;
  vec3 s12=fnTex(vidUV(uv+vec2(0.0,texSize.y))).rgb;
  vec3 s00=fnTex(vidUV(uv+vec2(-texSize.x,-texSize.y))).rgb;
  vec3 s20=fnTex(vidUV(uv+vec2(texSize.x,-texSize.y))).rgb;
  vec3 s02=fnTex(vidUV(uv+vec2(-texSize.x,texSize.y))).rgb;
  vec3 s22=fnTex(vidUV(uv+vec2(texSize.x,texSize.y))).rgb;
  float w10=0.540*nrRangeW(s10,cc),w01=0.540*nrRangeW(s01,cc),w21=0.540*nrRangeW(s21,cc),w12=0.540*nrRangeW(s12,cc);
  float w00=0.291*nrRangeW(s00,cc),w20=0.291*nrRangeW(s20,cc),w02=0.291*nrRangeW(s02,cc),w22=0.291*nrRangeW(s22,cc);
  float wsum=1.0+w10+w01+w21+w12+w00+w20+w02+w22;
  srcNR=(cc+s10*w10+s01*w01+s21*w21+s12*w12+s00*w00+s20*w20+s02*w02+s22*w22)/wsum;
}
// CHR-261: compact, zero-default multiscale detail contrast. Fine/Small/Medium bands are
// differences between progressively wider low-pass scales. Residual adjusts the remaining
// Uniforms are already normalised to -1..1 by the recipe builder (slider/100) - do NOT divide again.
// low-frequency image around the working-value midpoint (0.5). Input may be display encoded or
// extended-range scene-linear depending on setImage(); this control does not claim a linear-light
// midpoint. All taps are skipped when controls are neutral.
if(adjOn>.5&&(adjWavelet1!=0.||adjWavelet2!=0.||adjWavelet3!=0.||adjWaveletResidual!=0.)){
  vec3 detailDelta=vec3(0.0);
  vec3 low1=vec3(0.0),low2=vec3(0.0),low4=vec3(0.0);
  if(adjWavelet1!=0.||adjWavelet2!=0.||adjWavelet3!=0.||adjWaveletResidual!=0.)low1=waveletLow(uv,1.0);
  if(adjWavelet2!=0.||adjWavelet3!=0.||adjWaveletResidual!=0.)low2=waveletLow(uv,2.0);
  if(adjWavelet3!=0.||adjWaveletResidual!=0.)low4=waveletLow(uv,4.0);
  if(adjWavelet1!=0.)detailDelta+=(c.rgb-low1)*adjWavelet1;
  if(adjWavelet2!=0.)detailDelta+=(low1-low2)*adjWavelet2;
  if(adjWavelet3!=0.)detailDelta+=(low2-low4)*adjWavelet3;
  if(adjWaveletResidual!=0.)detailDelta+=(low4-vec3(0.5))*adjWaveletResidual;
  c.rgb=clamp(c.rgb+detailDelta,0.0,1.0);
}
// Sharpening / Clarity: unsharp mask on source pixels BEFORE LUT (smooth LUT preserves HP detail).
// adjSharp blends radius-1 edges with radius-3 texture; default detail 0.5 is radius-1 only.
// adjClarity weights by midtone mask (4*lum*(1-lum)).
if(adjOn>.5&&(adjSharp!=0.||adjClarity!=0.)){
  vec3 hp=mix(srcHPSharp,srcHPWSharp,clamp((adjSharpDetail-0.5)*2.0,0.0,1.0));
  float lv=dot(c.rgb,vec3(.2126,.7152,.0722));
  float cw=4.*lv*(1.-lv);
  // Detail below 0.5 = edge-only: fade out small-amplitude high-pass (fine texture) for Sharpen only,
  // so the lower half of the slider is not a dead zone. Detail 0.5 leaves hpS == hp exactly.
  vec3 hpS=hp;
  if(adjSharpDetail<0.499){
    float edgeLo=(0.5-adjSharpDetail)*2.0;
    float hpMag=max(abs(hp.r),max(abs(hp.g),abs(hp.b)));
    hpS=hp*smoothstep(0.0,0.02+0.2*edgeLo,hpMag);
  }
  c.rgb=clamp(c.rgb+hpS*adjSharp*sharpKeep+hp*(adjClarity*cw),0.,1.);
}
// Texture (global): a MID-frequency, luminance-only, edge-protected detail move. Deliberately NOT
// Sharpen's radius-1 high-pass: it measures against an 8-tap ring at radius 2.5 texels (so it picks
// up pores, fabric and foliage rather than pixel-level edges), adds the result to luminance only
// (no colour fringing), and fades out where the local difference is already large so hard edges
// do not halo. Positive crisps surface detail, negative smooths it. Gated: zero cost at default.
if(adjOn>.5&&adjTexture!=0.){
  float rT=2.5,rD=rT*0.7071;
  vec3 nbT=(texture(img,vidUV(uv+vec2(0.,texSize.y*rT)))+texture(img,vidUV(uv-vec2(0.,texSize.y*rT)))
           +texture(img,vidUV(uv+vec2(texSize.x*rT,0.)))+texture(img,vidUV(uv-vec2(texSize.x*rT,0.)))
           +texture(img,vidUV(uv+texSize*rD))+texture(img,vidUV(uv-texSize*rD))
           +texture(img,vidUV(uv+vec2(texSize.x,-texSize.y)*rD))+texture(img,vidUV(uv+vec2(-texSize.x,texSize.y)*rD))).rgb*0.125;
  float hlT=dot(c.rgb-nbT,vec3(.2126,.7152,.0722));
  float protT=1.-smoothstep(0.05,0.22,abs(hlT));
  c.rgb=clamp(c.rgb+vec3(hlT*adjTexture*4.0*protT),0.,1.);
}
// Input transform BEFORE the look LUT (sharpen above runs on raw source values — consistent
// for all 5 taps; log-space unsharp is fine). With V-Log in and no LUT the image is neutral Rec.709.
if(useHlg>.5)c.rgb=hlg2rec709(c.rgb,hlgLw);
if(useVlog>.5)c.rgb=vlog2rec709(clamp(c.rgb,0.0,1.0));
// CHR-289 Retinex DRC: scene-linear gain from the illumination map, after the input transform and before the look LUT and exposure. Gain is applied in linear light (hue preserving); maxGain is 4 (+-2 stops).
if(drcOn>.5){
  float drcD=texture(drcMap,uvOffL+uv*uvScaleL).r;
  float drcG=exp(clamp(-(drcD<0.0?drcSh:drcHl)*drcD,-1.3862944,1.3862944));
  c.rgb=vec3(l2sp(s2lp(c.r)*drcG),l2sp(s2lp(c.g)*drcG),l2sp(s2lp(c.b)*drcG));
}
if(useLut>.5){float sc=32./33.,of=.5/33.;vec3 lb=c.rgb;vec3 graded=texture(lut3,c.rgb*sc+of).rgb;
  if(useStockShoulder>.5){
    // Per-channel: only headroom past white gets replaced (log2<=0 => c.rgb<=1.0 => identity,
    // leaving the LUT's own already-correct [0,1] mapping alone). Stops are clamped to the
    // baked texture's 0..4 domain -- beyond +4 stops the real model was already flat (verified
    // in the bake's own validation: tail slope ~0 by u=1.0), so clamping there is a no-op on
    // the curve shape, not a truncation.
    vec3 stops=log2(max(c.rgb,vec3(1e-6)));
    vec3 u=clamp(stops*0.25,0.0,1.0);
    vec3 shoulder=vec3(texture(stockShoulderTex,vec2(u.r,.5)).r,
                        texture(stockShoulderTex,vec2(u.g,.5)).g,
                        texture(stockShoulderTex,vec2(u.b,.5)).b);
    graded=vec3(c.rgb.r<=1.0?graded.r:shoulder.r,
                c.rgb.g<=1.0?graded.g:shoulder.g,
                c.rgb.b<=1.0?graded.b:shoulder.b);
  }
  c.rgb=mix(lb,graded,lutMix);}
// Point Colour selection weight, measured on the colour as it ENTERS the HSL stage (the cube was baked
// over that input), before later stages move the colour. Composited by the selection overlay below.
float pcSelW=-1.0,pcSelEdge=0.0;
if(pcShowSel>0.5){float sc=32./33.,of=.5/33.;pcSelW=texture(pcSelLut,clamp(c.rgb,0.0,1.0)*sc+of).r;
  pcSelEdge=clamp((abs(dFdx(pcSelW))+abs(dFdy(pcSelW)))*4.0,0.0,1.0);}
if(useHsl>.5){float sc=32./33.,of=.5/33.;vec3 ccH=clamp(c.rgb,0.0,1.0);vec3 gradedH=texture(hslLut,ccH*sc+of).rgb;c.rgb=useTonemap>0.5?gradedH+(c.rgb-ccH):gradedH;}
c.rgb=basicAdjust(c.rgb);
c.rgb=applyCDL(c.rgb);
c.rgb=rtColour(c.rgb);
float selShowW=-1.0,selShowEdge=0.0; // selection-view overlay, composited at the end
if(mskN>0.5){
  vec2 gm=uvOffL+uv*uvScaleL;
  // Local (low-frequency) lightness for the skin frequency separation. LOCAL uv on purpose — the
  // buffer was built from this render's own source, and a tile's halo covers the blur's reach.
  float vLow=useSkinLum>0.5?texture(skinLum,uv).a:0.0;
  // Gate on the averaged colour, adjust the sharp one. See lumdown for why.
  // Range gates use the incoming comp-pass source consistently, before global grading. The
  // outline helper samples this same image at neighbouring texels, so its edge matches the fill.
  vec3 sourceForMask=texture(img,uv).rgb;
  vec3 gateCol=useSkinCol>0.5?texture(skinCol,uv).rgb:sourceForMask;
  float selWeights[8];mskSelectionWeights(gm,uv,sourceForMask,gateCol,selWeights);
  for(int i=0;i<8;i++){
    if(float(i)>=mskN)break;
    float coverage=selWeights[i];
    float w=coverage*mskE[i].w;              // Amount/mute scale this adjustment, never operand coverage
    if(mskShowSharpMask>=0.0&&abs(mskShowSharpMask-float(i))<0.5){
      float threshold=0.12*max(mskL[i].y,0.01);
      float keep=smoothstep(threshold,threshold+0.025,localSharpEdge);
      o=vec4(vec3(clamp(coverage*keep,0.0,1.0)),1.0);
      return;
    }
    // "Selection" preview mode: record this mask's EFFECTIVE weight (shape x lum gate x colour gate)
    // and keep going. The overlay is composited once, after every mask and the curve, over the
    // FINISHED colour, so the selected mask's own adjustments stay visible under the tint.
    if(mskShowSel>=0.0&&abs(mskShowSel-float(i))<0.5){
      selShowW=clamp(coverage,0.0,1.0);
      if(mskShowSelOutline>0.5){
        // Edge-only outline: re-evaluate the effective weight at 4 neighbouring texels and keep
        // only where it changes sharply (the selection BOUNDARY).
        vec2 gs=texSize*uvScaleL;
        float wL=mskSelWAt(i,gm-vec2(gs.x,0.0),uv-vec2(texSize.x,0.0));
        float wR=mskSelWAt(i,gm+vec2(gs.x,0.0),uv+vec2(texSize.x,0.0));
        float wU=mskSelWAt(i,gm-vec2(0.0,gs.y),uv-vec2(0.0,texSize.y));
        float wD=mskSelWAt(i,gm+vec2(0.0,gs.y),uv+vec2(0.0,texSize.y));
        selShowEdge=clamp((abs(wR-wL)+abs(wD-wU))*2.0,0.0,1.0);
      }
    }
    if(mskJ[i].y>0.5)continue;                                   // eraser coverage is previewable but applies no adjustment
    if(w>0.001){
      vec4 D=mskD[i];
      // Texture: add or SUBTRACT the source high-pass inside the mask. Negative softens, which is
      // the most-wanted local move in portrait work (calm skin texture while eyes stay sharp) and
      // was impossible before — masks carried no detail controls at all. The high-pass is measured
      // on SOURCE pixels while this applies post-grade; that mismatch is deliberate and matches
      // what the global Sharpen/Clarity already do.
      if(mskJ[i].x!=0.0){c.rgb=c.rgb+srcHP*(mskJ[i].x*w);if(useTonemap<0.5)c.rgb=clamp(c.rgb,0.0,1.0);}
      // Local Sharpen uses the same radius-1 source edge response as global Sharpen, but is
      // independently weighted by the mask's effective selection and Amount. Its zero default
      // preserves existing masks; positive values add edge contrast, negative values soften it.
      if(mskL[i].x!=0.0){
        float localSharpKeep=1.0;
        if(mskL[i].x>0.0&&mskL[i].y>0.0){float threshold=0.12*mskL[i].y;localSharpKeep=smoothstep(threshold,threshold+0.025,localSharpEdge);}
        c.rgb=c.rgb+srcHP*(mskL[i].x*w*localSharpKeep*0.75);if(useTonemap<0.5)c.rgb=clamp(c.rgb,0.0,1.0);
      }
      // Clarity: midtone-weighted wide-radius contrast, the same 4*l*(1-l) weighting the global
      // Clarity uses — so it builds structure in the midtones without touching highlight
      // roll-off or crushing shadows, and negative smooths.
      if(mskJ[i].w!=0.0){
        float lvC=dot(clamp(c.rgb,0.0,1.0),vec3(.2126,.7152,.0722)); // midtone-weight proxy always reads a clamped copy
        c.rgb=c.rgb+srcHPW*(mskJ[i].w*w*4.0*lvC*(1.0-lvC));
        if(useTonemap<0.5)c.rgb=clamp(c.rgb,0.0,1.0);
      }
      // Noise Reduction: mix toward the bilateral-filtered source by strength*w. Unipolar (no
      // "negative NR") — see mskK[i].x's comment for why this is unlike Texture/Clarity.
      if(mskK[i].x>0.0){
        c.rgb=mix(c.rgb,srcNR,mskK[i].x*w);
        if(useTonemap<0.5)c.rgb=clamp(c.rgb,0.0,1.0);
      }
      c.rgb=skinUniformity(c.rgb,w,mskH[i],mskI[i],vLow,mskJ[i].z); // converge toward the target FIRST,
      c.rgb=maskAdjust(c.rgb,w,mskC[i],mskE[i].yz,mskF[i]);         // then the additive sliders act on it
      if(mskL[i].z>0.5){                                              // per-mask tone curve, blended in by the mask weight
        vec3 cc=clamp(c.rgb,0.0,1.0);float crow=(float(i)+0.5)/8.0;
        vec3 cu=vec3(texture(mskCrvTex,vec2(cc.r,crow)).r,texture(mskCrvTex,vec2(cc.g,crow)).g,texture(mskCrvTex,vec2(cc.b,crow)).b);
        c.rgb=mix(c.rgb,cu,w);
      }
      if(D.z!=0.0||D.w!=0.0){                                     // per-mask Highlights/Shadows
        float lv3=dot(clamp(c.rgb,0.0,1.0),vec3(.2126,.7152,.0722));
        float t3=(D.w*0.30*gmp(lv3,.25,.20)+D.z*0.30*gmp(lv3,.80,.16))*w;
        c.rgb=c.rgb+t3;
        if(useTonemap<0.5)c.rgb=clamp(c.rgb,0.0,1.0);
      }
      // Match the Basic Adjustments tonal windows and gains. Skip the entire zero path so
      // existing masks retain their exact operation sequence and output.
      if(mskK[i].y!=0.0||mskK[i].z!=0.0){
        float lvWB=dot(clamp(c.rgb,0.0,1.0),vec3(.2126,.7152,.0722));
        float tWB=(mskK[i].y*0.18*gmp(lvWB,.92,.10)+mskK[i].z*0.22*gmp(lvWB,.10,.12))*w;
        c.rgb=c.rgb+tWB;
        if(useTonemap<0.5)c.rgb=clamp(c.rgb,0.0,1.0);
      }
      // Local Dehaze follows the Basic Adjustments heuristic but scales every stage by this
      // mask's effective coverage. Guard both the control and computed amount so haze-gate-zero
      // pixels (for example a saturated foreground) do not get clipped or rounded needlessly.
      if(mskK[i].w!=0.0){
        float lvDH=dot(c.rgb,vec3(.2126,.7152,.0722));
        float mxDH=max(c.r,max(c.g,c.b)),mnDH=min(c.r,min(c.g,c.b)),svDH=mxDH>0.0?(mxDH-mnDH)/mxDH:0.0;
        float hazeDH=smoothstep(0.35,0.85,lvDH)*(1.0-smoothstep(0.05,0.35,svDH));
        float amtDH=mskK[i].w*hazeDH*w;
        if(amtDH!=0.0){
          c.rgb=clamp((c.rgb-0.5)*(1.0+0.35*amtDH)+0.5,0.0,1.0);
          c.rgb=clamp(c.rgb-0.22*amtDH,0.0,1.0);
          float lvDH2=dot(c.rgb,vec3(.2126,.7152,.0722));
          c.rgb=clamp(mix(vec3(lvDH2),c.rgb,1.0+0.7*amtDH),0.0,1.0);
        }
      }
      // Local Vibrance uses the global saturation-aware weighting on the current graded colour.
      // It runs after this mask's local controls in the LUT pass; global Vibrance remains later,
      // in the comp pass after print, so their ordering is intentionally not identical.
      if(mskDep[i].w!=0.0){
        float lvV=dot(c.rgb,vec3(.2126,.7152,.0722));
        float mxV=max(c.r,max(c.g,c.b)),mnV=min(c.r,min(c.g,c.b)),svV=mxV>0.0?(mxV-mnV)/mxV:0.0;
        c.rgb=mix(vec3(lvV),c.rgb,1.0+mskDep[i].w*(1.0-svV)*w);
        if(useTonemap<0.5)c.rgb=clamp(c.rgb,0.0,1.0);
      }
    }
  }
}
if(showSharpMask){o=vec4(vec3(sharpKeep),1.0);return;}
if(useCurve>.5){vec3 ccC=clamp(c.rgb,0.0,1.0);vec3 t=ccC*(255.0/256.0)+(0.5/256.0);
  vec3 curved=vec3(texture(curveTex,vec2(t.r,.5)).r,texture(curveTex,vec2(t.g,.5)).g,texture(curveTex,vec2(t.b,.5)).b);
  c.rgb=useTonemap>0.5?curved+(c.rgb-ccC):curved;}
if(pcSelW>=0.0){selShowW=pcSelW;selShowEdge=pcSelEdge;}
if(selShowW>=0.0){
  // Modes: 0 colour on B&W, 1 colour on image, 2 white-on-black, 3 image on B&W, 4 image on black, 5 image on white.
  vec3 fc=clamp(c.rgb,0.0,1.0);
  float g=dot(fc,vec3(.2126,.7152,.0722));
  float dw=mskShowSelOutline>0.5?selShowEdge:selShowW;
  if(mskShowSelMode>2.5){
    vec3 back=mskShowSelMode<3.5?vec3(g):(mskShowSelMode<4.5?vec3(0.0):vec3(1.0));
    o=vec4(mix(back,fc,dw),1.0);
  }else if(mskShowSelMode>1.5){
    o=vec4(vec3(dw),1.0);
  }else{
    vec3 base=mskShowSelMode>0.5?fc:vec3(g);
    vec3 overlay=mskShowSelMode>0.5?mskShowSelColor:vec3(1.0,0.15,0.15);
    if(mskShowSelMode<0.5&&any(greaterThan(abs(mskShowSelColor-vec3(1.0,0.15,0.15)),vec3(0.0001))))overlay=mskShowSelColor;
    o=vec4(mix(base,overlay,dw*mskShowSelOp),1.0);
  }
  return;
}
o=c;}`);

    // SOURCE EMISSION v22 — rule-based model (linear light), replacing the v5
    // red-surplus model which badly mismatched Dehancer (it never halated green/
    // cyan/purple/yellow/red, and pink-flooded the gray bars by self-emitting).
    // Derived from a dense pixel-loss fit (tools/calib/optimize_hal.py) directly against
    // the Dehancer halation-only PNG (loss 0.0287→0.0239, ~17% better than v5):
    //   sat  = max(rgb) - min(rgb)                              (0 for neutral gray)
    //   emit = smoothstep(thr,thr+knee,lum) *
    //          ( kW * lum^powL  +  kC * sat *
    //            max(R + aG*G - bB*max(B-R,0) + bP*min(R,B), 0) )
    //   (bB term is asymmetric — only the blue EXCESS over red; bP*min(R,B) is a
    //   "magenta-ness" booster, zero whenever either channel is zero — see v22.1b
    //   note at FXR.CAL.halation for why both purple-specific terms are needed.)
    // Two emission drivers, matching how real film halation actually works (any
    // bright source scatters off the backing and re-exposes in the backing's
    // red-orange dye color):
    //   • kW*lum^powL  (powL≈3.9, steep): a "brightness toward white" term — white
    //     halates strongly, mid-grays (lum~0.5) almost not at all. FIXES the pink-
    //     flooded gray bars (their self-emission collapses near zero).
    //   • kC*sat*(warm-weighted RGB): a saturation/warmth term — saturated colors
    //     (red, orange, green, cyan, purple, yellow) glow; neutral grays (sat=0)
    //     don't; blue is suppressed (bB≈0.97); warm is boosted (aG≈0.20). FIXES
    //     missing color halation incl. red, while keeping blue minimal.
    // The resulting glow is tinted red-orange by gainG≈0.08×gainR (below), and the
    // channel-split σ_R≫σ_G naturally produces a thin warm/amber inner rim fading
    // to deep red further out — the "tiny inner glow at bright edges" cue, with no
    // separate term needed (verified: a dedicated inner-glow component converged to
    // ~zero gain in tools/calib/optimize_innerglow.py — it adds bleed risk, not signal).
    // Bloom:
    //   emit = smoothstep(thr, thr+knee, lum) * lum^power  (lum-gated, neutral)
    this.progs.src=this._prog(VS,`#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;out vec4 o;
uniform sampler2D img;
uniform float thr,knee,power,bluesupp,mode,powL,kW,kC,aG,bP,powLg,gA,gB;
float s2l(float c){return c<=0.04045?c/12.92:pow((c+0.055)/1.055,2.4);}
void main(){
  vec3 c=texture(img,uv).rgb;
  vec3 lin=vec3(s2l(c.r),s2l(c.g),s2l(c.b));
  float lum=dot(lin,vec3(.2126,.7152,.0722));
  float bright=smoothstep(thr,thr+knee,lum);
  if(mode<0.5){
    // halation: rule-based emission (see comment block above).
    //   bluesupp doubles as bB (blue-suppression weight in the warmth term).
    //   ASYMMETRIC blue suppression: bB only discounts the blue EXCESS over red
    //   (max(B-R,0)), not raw B. The old symmetric "R - bB*B" made saturated
    //   purple (R≈B, e.g. 200,0,200) collapse to ~0 emission (R and B nearly
    //   cancel) even though Dehancer clearly halates purple (~70% of red's
    //   strength). This form leaves red/orange/yellow/green/purple/warm
    //   (B<=R) completely unaffected by bB, while still suppressing
    //   blue/cyan/cool (B>R) in proportion to their blue excess.
    //   MAGENTA/PURPLE DRIVER (+bP*min(R,B)): purple still under-halates vs
    //   Dehancer at full strength (0.187 vs 0.325) even with the asymmetric fix,
    //   because this chart's purple swatch is (200,0,200) -- R==B exactly, so
    //   "max(B-R,0)=0" and bB has NO effect on it (it's purely an R/B-excess
    //   suppressor, not a purple booster). min(R,B) is a clean "magenta-ness"
    //   detector: it is PROVABLY zero whenever either channel is zero -- i.e.
    //   for red/orange/yellow/green (B=0) and cyan/blue (R=0) -- and only
    //   activates where R and B are both present together (magenta/purple/pink,
    //   and slightly for warm/red-with-blue-tint). Validated: adding it moves
    //   ONLY the purple gap (0.187->0.327, matching Dehancer's 0.325) with every
    //   other color's gap-R and interior-flood value bit-identical.
    float sat=max(lin.r,max(lin.g,lin.b))-min(lin.r,min(lin.g,lin.b));
    float white=pow(clamp(lum,0.0,1.0),powL);
    float magenta=min(lin.r,lin.b);
    float color=sat*max(lin.r+aG*lin.g-bluesupp*max(lin.b-lin.r,0.0)+bP*magenta,0.0);
    float emitR=bright*(kW*white+kC*color);   // warm "backing dye" — fires for ALL bright sources
    // GREEN emission: drives the yellow band at a bright edge (red spreads wider than green via
    // sigma-split, so near the edge R+G=yellow, deeper R-only=red). HUE-GATED so it appears only
    // for sources where green is present and not red-dominated (white/grey/yellow/green/cyan), and
    // NOT for red/orange/purple (otherwise they get a wrong yellow rim). gate = smoothstep over
    // (G-R) in linear: ~1 when G>=R (white,grey,yellow,green,cyan), ~0 when R>>G (red,orange,purple).
    float white_g=pow(clamp(lum,0.0,1.0),powLg);
    float gate=smoothstep(gA,gB,lin.g-lin.r);
    float emitG=bright*white_g*gate;
    o=vec4(emitR,emitG,0.0,1.);  // .r=warm backing, .g=yellow driver — blurred per-channel (sigR,sigG)
  } else {
    // bloom: lum-gated source COLOR — bloom carries hue of source light
    float gate=bright*pow(clamp(lum,0.,1.),power);
    o=vec4(lin*gate,1.);
  }
}`);

    // AREA-NORMALIZED separable Gaussian (energy-conserving): divide by the
    // weight sum. For halation/bloom sigmas (~8-12px) the 3-sigma radius fits
    // in +/-48 taps, so this is a DENSE 1:1 kernel — no pixel-skipping, no grid
    // artefacts (the failure mode of the old adaptStep code).
    this.progs.blur=this._prog(VS,`#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;out vec4 o;
uniform sampler2D img;uniform vec2 dir;uniform float sig;uniform float capScale;
void main(){
  vec4 s=vec4(0.);float t=0.;
  int cap=capScale>0.?min(48,max(1,int(48.*capScale+0.5))):48;
  int r=min(int(sig*3.)+1,cap);
  for(int i=-48;i<=48;i++){
    if(abs(i)>r)continue;
    float w=exp(-float(i*i)/(2.*sig*sig));
    s+=texture(img,uv+dir*float(i))*w;
    t+=w;
  }
  o=t>0.?s/t:vec4(0.);
}`);

    // ROADMAP.md R6 — DECONVOLUTION SHARPENING (damped Richardson-Lucy). Unlike the existing
    // unsharp-mask Sharpen/Clarity (adjSharp/adjClarity, which only amplify existing edge
    // contrast), this models the lens/sensor blur as a small Gaussian PSF and iteratively
    // INVERTS it — recovering real detail, not just boosting contrast at edges. Validated in
    // plain Node first (see calib's rl_validate script / CLAUDE.md's R6 entry): at 3 iterations
    // damped RL beats unsharp mask on both detail recovery AND noise/ringing amplification on a
    // synthetic noisy-blurred edge. Runs as its own tiny multi-pass sub-pipeline (this program +
    // the existing separable `blur` program, ping-ponged — see render()'s "deconv" stage) rather
    // than being crammed into the single-pass `lut` shader, because RL needs a fresh blur of the
    // CURRENT ESTIMATE on every iteration.
    //   ratio = obs / reblur(est)                          (classic RL correction ratio)
    //   U     = tanh(|obs-reblur(est)| / dampT)             (damping: ~0 near convergence/noise
    //                                                         floor, ~1 on real structure)
    //   step  = clamp(1 + U*(ratio-1), 1-maxStep, 1+maxStep) (per-iteration step CAP — the
    //                                                         "conservative ring-artifact cap"
    //                                                         ROADMAP.md explicitly calls for)
    //   est'  = est * step
    // This is the damped-RL family (White 1994 / Dey et al. 2006 style damping), not invented —
    // see the Node validation for the measured effect of dampT/maxStep on ringing.
    this.progs.deconvUpdate=this._prog(VS,`#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;out vec4 o;
uniform sampler2D obs,est,reblur;
uniform float dampT,maxStep;
void main(){
  vec3 o3=texture(obs,uv).rgb;
  vec3 e3=texture(est,uv).rgb;
  vec3 r3=texture(reblur,uv).rgb;
  vec3 ratio=o3/max(r3,vec3(1e-4));
  vec3 diff=o3-r3;
  vec3 U=vec3(tanh(abs(diff.r)/dampT),tanh(abs(diff.g)/dampT),tanh(abs(diff.b)/dampT));
  vec3 step_=vec3(1.0)+U*(ratio-vec3(1.0));
  step_=clamp(step_,vec3(1.0-maxStep),vec3(1.0+maxStep));
  o=vec4(clamp(e3*step_,0.0,1.0),1.0);
}`);
    // Final Amount blend: mix(original, RL-deconvolved result, amount) — same UX pattern as
    // every other Amount/strength slider in the app (0 = bit-identical to today).
    this.progs.deconvMix=this._prog(VS,`#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;out vec4 o;
uniform sampler2D obs,est;
uniform float amount;
void main(){
  o=vec4(mix(texture(obs,uv).rgb,texture(est,uv).rgb,amount),1.0);
}`);

    // LUMINANCE DOWNSAMPLE for the skin-tone frequency separation. A 4x4 box average straight into
    // a quarter-res buffer: the two Gaussian passes that follow then need a sigma 4x smaller, which
    // keeps them inside the blur shader's 48-tap cap (a 2%-of-width sigma is ~80px at 4000px, i.e.
    // 240 taps at full res — impossible). Box-averaging first is also what makes the downsample
    // alias-free, so the low-frequency estimate doesn't shimmer.
    this.progs.lumdown=this._prog(VS,`#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;out vec4 o;
uniform sampler2D img;uniform vec2 texSize;
${GLSL_OKLAB}
void main(){
  vec3 sc=vec3(0.);
  for(int j=0;j<4;j++)for(int i=0;i<4;i++){
    vec2 off=(vec2(float(i),float(j))-1.5)*texSize;
    sc+=texture(img,uv+off).rgb;
  }
  sc/=16.;
  // rgb = the 4x4-averaged COLOUR, used to evaluate the colour-range gate; a = its luminance,
  // which the two Gaussian passes then blur further for the frequency separation. Gating on an
  // averaged colour is the point: sunlit rock and foliage carry enough per-pixel chroma noise that
  // a scattering of their pixels are genuinely skin-coloured, so a per-pixel gate speckles across
  // the whole background. Averaging first removes isolated noise while the ADJUSTMENT still lands
  // on the original sharp pixel — select from a denoised copy, apply to the real one.
  // .a is Oklab L, NOT a Rec.709 luma: skinUniformity compares this against an Oklab target, so a
  // luma here would be a silent unit mismatch — the low-frequency reference and the target would
  // live on different scales and Preserve modeling would drift.
  o=vec4(sc,rgb2oklab(sc).x);
}`);

    // TRIPLE-SIGMA HALATION BLUR — same shader for both H and V passes.
    // H-pass: input has scalar emit in all 3 channels (from hsrc);
    //   output .r = Gaussian blur at sigR, .g = at sigG, .b = at sigB.
    // V-pass: input has per-channel H-blurs; each channel V-blurred at its sigma,
    //   completing a full 2D Gaussian per channel independently.
    this.progs.blur_hal=this._prog(VS,`#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;out vec4 o;
uniform sampler2D img;uniform vec2 dir;uniform float sigR,sigG,sigB;uniform float capScale;
void main(){
  vec3 s=vec3(0.),t=vec3(0.);
  float sm=max(max(sigR,sigG),sigB);
  int cap=capScale>0.?min(64,max(1,int(64.*capScale+0.5))):64;
  int r=min(int(sm*3.)+1,cap);
  for(int i=-64;i<=64;i++){
    if(abs(i)>r)continue;
    float fi=float(i);
    vec3 e=texture(img,uv+dir*fi).rgb;
    vec3 w=vec3(exp(-fi*fi/(2.*sigR*sigR)),exp(-fi*fi/(2.*sigG*sigG)),exp(-fi*fi/(2.*sigB*sigB)));
    s+=e*w;t+=w;
  }
  o=vec4(s/max(t,vec3(1e-6)),1.);
}`);

    // LENS CORRECTION — manual distortion / vignette / chromatic-aberration, run FIRST (on
    // the raw decoded source, before NR/sharpen/LUT) so downstream crop/masks/export tiling
    // see the corrected geometry. No camera/lens profile database — the RW2s this app reads
    // don't expose usable distortion coefficients in an easily-parseable form (checked: no
    // compact correction tag, only opaque vendor binary blobs), so this is manual-only, the
    // same fallback most lens-correction UIs offer before a profile is found. Single-term
    // radial model (classic "Brown-Conrady lite") — good enough for a slider, not a profile.
    this.progs.lens=this._prog(VS,`#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;out vec4 o;
uniform sampler2D img;uniform float lnsDist,lnsVig,lnsCA,lnsDefr,lnsPV,lnsPH,lnsRot,lnsScale,lnsAsp;uniform vec2 lnsOff;uniform vec2 aspect;uniform vec2 texSize;
// PERSPECTIVE / KEYSTONE — a real projective transform, not a shear. Converging verticals (the
// building-shot problem) are a perspective effect, so undoing them needs the division: a shear
// straightens the edges but leaves the spacing wrong, which reads as a stretched building rather
// than a corrected one. Both terms live in the DENOMINATOR, which is what makes this a homography.
//
// This maps OUTPUT coordinates back to SOURCE ones, so it composes with the distortion scaling
// below in the reverse of the order a reader expects: perspective is applied to the output point
// FIRST, and the result is then scaled by the distortion model to find the pixel to sample.
vec2 lensPersp(vec2 c){
  if(lnsRot!=0.0){
    float sa=sin(lnsRot),ca2=cos(lnsRot);
    c=vec2(ca2*c.x-sa*c.y,sa*c.x+ca2*c.y);
  }
  float d=1.0+lnsPV*c.y+lnsPH*c.x;
  // Guard the pole: at d<=0 the homography flips the image through infinity. Clamping instead of
  // letting it wrap keeps an over-driven slider ugly-but-sane rather than kaleidoscopic.
  d=max(d,0.15);
  c=c/d*lnsScale;
  // Aspect (Lightroom Transform): positive widens the photo (samples a narrower source span on x),
  // negative makes it taller. Offset then shifts the frame; both are exact identity at 0.
  if(lnsAsp>0.0)c.x/=1.0+lnsAsp; else if(lnsAsp<0.0)c.y/=1.0-lnsAsp;
  return c-lnsOff;
}
// Defringe: desaturate the purple/green edge fringes left on high-contrast boundaries by lateral
// chromatic aberration. Distinct from lnsCA above, which geometrically SHIFTS the red and blue
// channels — that fixes a fringe that is uniform across the frame, and does nothing for the
// local, edge-only fringing that survives it (or that a fast lens produces wide open). This
// instead finds pixels that are BOTH near a luminance edge AND strongly purple or green, and
// pulls their chroma toward the local luminance, which is what Lightroom's own defringe does.
vec3 defringe(vec3 col,vec2 uvc,float amt){
  float l=dot(col,vec3(.2126,.7152,.0722));
  // Local luminance gradient: fringes only exist at edges, so gating on one keeps flat purple
  // or green SUBJECTS (a lilac shirt, foliage) untouched — the failure that makes a naive
  // "desaturate purple" defringe unusable on real photos.
  float lx=dot(texture(img,uvc+vec2(texSize.x,0.)).rgb,vec3(.2126,.7152,.0722))
          -dot(texture(img,uvc-vec2(texSize.x,0.)).rgb,vec3(.2126,.7152,.0722));
  float ly=dot(texture(img,uvc+vec2(0.,texSize.y)).rgb,vec3(.2126,.7152,.0722))
          -dot(texture(img,uvc-vec2(0.,texSize.y)).rgb,vec3(.2126,.7152,.0722));
  float edge=smoothstep(0.04,0.20,length(vec2(lx,ly)));
  // Purple = red and blue both above green; green fringe = the converse. Measured against the
  // channel MEAN rather than a hue angle so it stays cheap and has no wrap-around case.
  float purple=max(0.0,min(col.r,col.b)-col.g);
  float grn=max(0.0,col.g-max(col.r,col.b));
  float fringe=smoothstep(0.02,0.14,max(purple,grn));
  return mix(col,vec3(l),clamp(amt*edge*fringe,0.0,1.0));
}
void main(){
  vec2 c=uv-0.5; vec2 ca=c*aspect;              // aspect-correct so the effect is circular, not elliptical
  float r2=dot(ca,ca);
  float distScale=1.0+lnsDist*r2;                 // + pulls corners in (fixes barrel), - pushes out (fixes pincushion)
  float caScaleR=1.0+lnsCA*r2, caScaleB=1.0-lnsCA*r2;
  vec2 cp=lensPersp(c);
  vec2 uvG=0.5+cp*distScale;
  vec2 uvR=0.5+cp*distScale*caScaleR, uvB=0.5+cp*distScale*caScaleB;
  vec3 col=vec3(texture(img,uvR).r,texture(img,uvG).g,texture(img,uvB).b);
  if(lnsDefr>0.0)col=defringe(col,uvG,lnsDefr);
  float vig=1.0+lnsVig*r2;                        // + brightens corners (fixes vignetting)
  col*=clamp(vig,0.0,4.0);
  bool outside=uvG.x<0.0||uvG.x>1.0||uvG.y<0.0||uvG.y>1.0;
  o=vec4(outside?vec3(0.0):clamp(col,0.0,1.0),1.0);
}`);

    // NOISE REDUCTION — edge-aware (bilateral) luminance denoise + wider chroma denoise,
    // run on the SOURCE before sharpen/LUT (so it tames sensor noise, not film grain). Only
    // runs when Luminance or Color amount > 0 (otherwise the pass is skipped entirely, so the
    // default path is byte-identical). Luma/chroma split: keep a bilateral-denoised luminance
    // (edges preserved) and a spatially-blurred chroma (colour noise is coarse and cheap to kill).
    // nrScale (=fullImageWidth/REF, same convention as the halation sigmas), nrChromaStep and
    // nrChromaSig widen the 9x9 tap grid in absolute pixels so chroma NR reaches real high-ISO
    // blotch size at full/export resolution instead of the old fixed ±3px (invisible past a
    // downscaled preview, and too narrow at 24MP even at full strength — v1 of this fix still
    // wasn't enough: a real ISO 6400+ frame's chroma blotches run 5-15px across, well past the
    // ~8px max reach the first pass gave). The Gaussian weight is now computed in the SAME
    // real-pixel offset used for sampling (dC, not the raw tap index), so widening the step
    // widens the blur radius itself, not just the sample spacing — a true wider blur, not a
    // sparser sample of the same small radius. Luma keeps a much tighter step so edge/detail
    // preservation doesn't degrade.
    this.progs.nr=this._prog(VS,`#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;out vec4 o;
uniform sampler2D img;uniform vec2 texSize;uniform float nrLuma,nrColor,nrDetail,nrContrast,nrColorDetail,nrColorSmooth,nrScale,nrChromaStep,nrChromaSig,nrHlDesat;
float yl(vec3 c){return dot(c,vec3(0.299,0.587,0.114));}
void main(){
  vec3 c0=texture(img,uv).rgb; float l0=yl(c0);
  // range sigma on luma shrinks as Detail rises, so strong edges stop being averaged across
  float sigR=mix(0.22,0.035,clamp(nrDetail,0.,1.));
  float lumaStep=clamp(nrScale,1.0,2.5); // tight — edge/detail preservation, only mildly scaled
  // Near-black pixels have almost no real signal (measured: mean ~2/255 in a true-black patch),
  // so the sensor's per-pixel chroma variance reads as highly visible colour speckle relative
  // to that near-zero base — a flat-strength blur measurably still leaves ~45% of the chroma
  // std behind there. Real shadows have no fine chroma detail worth preserving anyway (it's
  // read noise, not signal), so widen the chroma reach further as luma approaches 0 — the same
  // shape Lightroom's Color NR uses (aggressive in true blacks, gentle by midtones). Tapers out
  // by ~15% luma so midtone chroma detail is untouched.
  // ⚠️ Scaling the sample offset AND sigma by the SAME factor is a no-op on blur strength — a
  // self-similar rescale samples the identical Gaussian *shape* just moved further out, so the
  // same ~handful of taps end up significantly weighted either way (measured: no improvement).
  // sigBoost must grow FASTER than the offset so sigma widens relative to the tap spacing —
  // that's what actually pulls more of the 9x9 grid's 81 taps into the weighted average.
  float darkBoost=mix(2.4,1.0,smoothstep(0.0,0.15,l0));
  float sigBoost=mix(4.2,1.0,smoothstep(0.0,0.15,l0));
  vec3 lsum=vec3(0.); float lw=0.;   // bilateral (edge-preserving) accumulation
  vec3 csum=vec3(0.); float cw=0.;   // spatial-only accumulation (for chroma)
  for(int y=-4;y<=4;y++){
    for(int x=-4;x<=4;x++){
      vec2 off=vec2(float(x),float(y));
      vec2 dC=off*nrChromaStep*darkBoost;
      float csig=nrChromaSig*sigBoost*(1.0+0.65*clamp(nrColorSmooth,-1.0,1.0))
        *(1.0+0.65*max(-nrColorDetail,0.0));
      float ws=exp(-dot(dC,dC)/(2.*csig*csig));
      vec3 cC=texture(img,uv+dC*texSize).rgb;
      // Color Detail is centered at zero (UI value 50), preserving the previous renderer
      // exactly by default. Higher values reject chroma samples across colour edges; lower
      // values intentionally smooth across those edges. Smoothness widens the spatial kernel.
      vec3 chromaDelta=(cC-yl(cC))-(c0-l0);
      float edgeSigma=0.32/(1.0+max(nrColorDetail,0.0)*1.1);
      float edgeWeight=exp(-dot(chromaDelta,chromaDelta)/(2.0*edgeSigma*edgeSigma));
      ws*=mix(1.0,edgeWeight,max(nrColorDetail,0.0));
      csum+=cC*ws; cw+=ws;
      vec2 dL=off*lumaStep;
      float wsl=exp(-dot(dL,dL)/(2.*1.6*1.6));
      vec3 cL=texture(img,uv+dL*texSize).rgb;
      float dl=yl(cL)-l0; float wr=exp(-dl*dl/(2.*sigR*sigR));
      lsum+=cL*wsl*wr; lw+=wsl*wr;
    }
  }
  vec3 bil=lsum/max(lw,1e-4);   // edge-preserving denoise: take its luminance
  vec3 spa=csum/max(cw,1e-4);   // full blur: take its chroma
  float denoisedY=yl(bil);
  // Contrast restores part of the original local luminance residual after smoothing. A zero
  // default keeps the existing output exact; this control matters only while luma NR is active.
  float y=mix(mix(l0,denoisedY,clamp(nrLuma,0.,1.)),l0,clamp(nrContrast,0.,1.)*clamp(nrLuma,0.,1.));
  vec3 chroma=mix(c0-l0, spa-yl(spa), clamp(nrColor,0.,1.));
  // Highlight Desaturation — manual, off by default (see the UI tooltip). Demosaic false-color
  // fringing on bright specular highlights (sunlit water, glints) resists ordinary chroma NR:
  // the artifact partially survives coarse smoothing/protection tuned to preserve real colored
  // edges elsewhere, and a global fix for it kept regressing OTHER photos when tried at the
  // native-decode level (see raw_decode.rs history) — hence a per-photo manual override instead
  // of a change to the shared pipeline. Real content this bright is near-neutral anyway, so
  // above ~0.45 luma, fade the chroma toward zero; smoothstep keeps it a smooth blend into
  // shadows, not a hard cutoff. Threshold measured (not guessed): on a real sunlit-water photo,
  // 0.45-0.80 brought the highlight chroma-noise band to within ~8% of Lightroom's own level
  // (a tighter 0.85-0.97 band barely helped, 8%->only 2% closed — most of the visible fringing
  // sits well below "obviously blown white"). Reaching this far down WILL flatten real midtone
  // colour too at high Amount — an accepted tradeoff for a manual, off-by-default, per-photo
  // control the user dials in only when a specific image needs it.
  float hl=smoothstep(0.45,0.80,y);
  chroma*=(1.0-hl*clamp(nrHlDesat,0.,1.));
  o=vec4(clamp(vec3(y)+chroma,0.,1.),1.);
}`);

    // COMPOSITE — LINEAR-light screen of RGB glows, then back to sRGB, then grain.
    //   hGlow.rgb = per-channel halation blurs (σ_R, σ_G, σ_B independently).
    //   bGlow.rgb = source-colored bloom glow (carries hue of source light).
    //   Per-channel gains halR/halG/halB produce the warm backing color gradient
    //   automatically from the physics (σ_R >> σ_G → red spreads wider than green).
    this.progs.comp=this._prog(VS,`#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;out vec4 o;
uniform sampler2D base,hGlow,bGlow,hEmit;
uniform highp sampler3D printLut;       // optional print-profile 3D LUT (Kodak/Fuji print)
uniform float halR,halG,halB,halProt,halWhite,blmA,grA,grFreq,grPowG,grWi,grWs,seed,debug,vigAmt,usePrint,halHP,adjSat2,adjVib2,gamutWarn;
uniform float useTonemap; // ROADMAP.md R1 (scene-referred highlight roll-off), default 0/off — see the comment at the clamp/shoulder site below
uniform float tonemapStyle; // ROADMAP.md R2: 0=BT.2390 knee (default), 1=AgX filmic — only read when useTonemap>0.5
uniform float useDither,ditherSeed; // TPDF dither at final quantization — see the JS call site's comment
uniform float dustA,scrA,leakA,fxSeed,artAsp,dustMode; // film artifacts (dust/scratches/light leak) + stable seed + image aspect; dustMode: 0=both,1=black,2=white
uniform vec3 grK;     // per-channel grain gain (R,G,B)
uniform vec2 grHi;    // highlight rolloff gate (lo,hi)
uniform vec2 uvOff,uvScale; // map local uv → GLOBAL image uv so grain is continuous across tiles
float s2l(float c){return c<=0.04045?c/12.92:pow((c+0.055)/1.055,2.4);}
float l2s(float c){return c<=0.0031308?c*12.92:1.055*pow(c,1.0/2.4)-0.055;}
vec3 S2L(vec3 c){return vec3(s2l(c.r),s2l(c.g),s2l(c.b));}
vec3 L2S(vec3 c){return vec3(l2s(c.r),l2s(c.g),l2s(c.b));}
vec3 screen(vec3 a,vec3 b){return 1.-(1.-a)*(1.-b);}
// ROADMAP.md R1 — scene-referred highlight roll-off, ITU-R BT.2390's own Hermite-spline knee
// (the same real broadcast-standard family this file already uses precisely elsewhere for HLG,
// CLAUDE.md §12): identity below KS, a smooth cubic shoulder from (KS,KS) to (1,CEIL) above it,
// clamped flat at CEIL beyond input 1.0 (BT.2390's own spline is only well-behaved for its
// bounded t∈[0,1] domain — verified: evaluating the polynomial at t=1 collapses exactly to CEIL,
// so clamping t there is the correct extension, not a hack). KS<1 is what makes this a REAL
// roll-off rather than a clip that merely moved: without float FBOs upstream (see this shader's
// own "base" texture, gated the same way — the "lut" FBO only becomes RGBA16F when this flag is
// on) nothing above display-8-bit-1.0 would ever survive to reach this function anyway.
float bt2390Knee(float x,float ks,float ceil_){
  float t=clamp((x-ks)/max(1.0-ks,1e-6),0.0,1.0);
  float t2=t*t,t3=t2*t;
  return (2.0*t3-3.0*t2+1.0)*ks+(t3-2.0*t2+t)*(1.0-ks)+(-2.0*t3+3.0*t2)*ceil_;
}
vec3 tonemapShoulder(vec3 lin){
  const float KS=0.8,CEIL=1.0; // knee starts at 80% of white, shoulders smoothly up to white
  return vec3(
    lin.r<=KS?lin.r:bt2390Knee(lin.r,KS,CEIL),
    lin.g<=KS?lin.g:bt2390Knee(lin.g,KS,CEIL),
    lin.b<=KS?lin.b:bt2390Knee(lin.b,KS,CEIL)
  );
}
// ROADMAP.md R2 — AgX filmic highlight roll-off, an alternative to the BT.2390 knee above.
// Ported verbatim (matrices, EV range, sigmoid coefficients — nothing re-derived) from
// three.js's AgXToneMapping (MIT, github.com/mrdoob/three.js,
// src/renderers/shaders/ShaderChunk/tonemapping_pars_fragment.glsl.js), itself a direct port of
// Google Filament's AgX (github.com/google/filament/pull/7236), which is Troy Sobotka's AgX as
// shipped in Blender — a documented, widely-replicated transform (CLAUDE.md's own rule: port a
// real reference, don't invent one). Input/output are Linear-sRGB, same contract as
// tonemapShoulder above, so it drops into the same L2S(...) call site with no extra conversion.
const mat3 AGX_INSET=mat3(
  vec3(0.856627153315983,0.137318972929847,0.11189821299995),
  vec3(0.0951212405381588,0.761241990602591,0.0767994186031903),
  vec3(0.0482516061458583,0.101439036467562,0.811302368396859)
);
const mat3 AGX_OUTSET=mat3(
  vec3(1.1271005818144368,-0.1413297634984383,-0.14132976349843826),
  vec3(-0.11060664309660323,1.157823702216272,-0.11060664309660294),
  vec3(-0.016493938717834573,-0.016493938717834257,1.2519364065950405)
);
const mat3 AGX_SRGB_TO_REC2020=mat3(
  vec3(0.6274,0.0691,0.0164),
  vec3(0.3293,0.9195,0.0880),
  vec3(0.0433,0.0113,0.8956)
);
const mat3 AGX_REC2020_TO_SRGB=mat3(
  vec3(1.6605,-0.1246,-0.0182),
  vec3(-0.5876,1.1329,-0.1006),
  vec3(-0.0728,-0.0083,1.1187)
);
vec3 agxContrastApprox(vec3 x){ // iolite-engine.com/blog_posts/minimal_agx_implementation, mean err^2 3.67e-6
  vec3 x2=x*x,x4=x2*x2;
  return 15.5*x4*x2-40.14*x4*x+31.96*x4-6.868*x2*x+0.4298*x2+0.1191*x-0.00232;
}
vec3 agxToneMap(vec3 lin){
  const float AGX_MIN_EV=-12.47393,AGX_MAX_EV=4.026069; // log2(2^-10 * 0.18) .. log2(2^6.5 * 0.18)
  vec3 c=AGX_INSET*(AGX_SRGB_TO_REC2020*lin);
  c=log2(max(c,vec3(1e-10)));
  c=clamp((c-AGX_MIN_EV)/(AGX_MAX_EV-AGX_MIN_EV),0.0,1.0);
  c=agxContrastApprox(c);
  c=AGX_OUTSET*c;
  c=pow(max(vec3(0.0),c),vec3(2.2));
  return clamp(AGX_REC2020_TO_SRGB*c,0.0,1.0);
}
float h21(vec2 p){p=fract(p*vec2(127.1,311.7));p+=dot(p,p+45.32);return fract(p.x*p.y);}
// VALUE noise for film grain: lattice hash + smooth interp → CLUMPS of a controllable size.
// ⚠️ Use hash12 (Dave Hoskins), NOT h21 — h21's 127.1 multiplier has a 0.1 fractional residue, so
// adjacent lattice cells barely differ → a REPEATING tiled pattern (visible streaks/"organized
// grid", the v1 grain bug). hash12 decorrelates cleanly. Quintic interp + 3 octaves ROTATED
// between each other so no axis-aligned grid survives. Unit std ≈ 0.157 (baked into grK).
float hash12(vec2 p){vec3 p3=fract(vec3(p.xyx)*0.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float vlat(vec2 P){vec2 i=floor(P),f=fract(P);f=f*f*f*(f*(f*6.-15.)+10.);
  float a=hash12(i),b=hash12(i+vec2(1,0)),c=hash12(i+vec2(0,1)),d=hash12(i+vec2(1,1));
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y)-0.5;}
float vnoise(vec2 P){mat2 R=mat2(0.80,-0.60,0.60,0.80);vec2 P1=R*P,P2=R*P1;
  return 0.6*vlat(P1+10.0)+0.3*vlat(P2*2.04+50.0)+0.18*vlat(P*8.33+90.0);}
void main(){
  vec3 base_s=texture(base,uv).rgb;
  vec3 rawH=texture(hGlow,uv).rgb;
  vec3 rawB=texture(bGlow,uv).rgb;
  // HIGH-PASS GLOW: keep only the part of the blur that spread BEYOND the local
  // emission (max(blur(emit) - emit, 0)). In a flat colored block blur(emit) ~=
  // emit so the glow ~= 0 (no interior flooding -> fixes the red-bar-turns-orange
  // bug for every color); at gaps/edges blur(emit) > local emit so the halo is
  // full. emit is the scalar pre-blur source (replicated in hEmit.rgb).
  // PER-CHANNEL high-pass: hEmit carries (emitR, emitG) so each channel subtracts its OWN local
  // emission — red and green high-pass at their own scale, keeping the warm/yellow blend smooth.
  // halHP (default 1) = high-pass strength. No-remjet film (no anti-halation backing) floods
  // interiors too, so it lowers halHP → less local emit is subtracted → the wide blur survives
  // across flat regions (bold, smoothly-flooded no-remjet glow instead of a carved dark ring).
  vec3 emv=texture(hEmit,uv).rgb;
  rawH=max(rawH-emv*halHP,0.0);
  // Warm film glow uses the channel-split emission (σ_R wide red, σ_G narrow green → yellow band).
  // White glow (B&W photos): the emission only writes .rg, so a channel-split glow can never be
  // neutral (its blue is always 0 → yellow). Instead drive ALL THREE channels from the neutral
  // brightness backing (rawH.r = emitR, which fires for every bright source) so the glow is a true
  // grey — works identically for standard, no-remjet and extreme.
  vec3 hg=(halWhite>0.5)?vec3(rawH.r*halR):rawH*vec3(halR,halG,halB);
  // SHADOW PROTECT (user slider, default 0 = calibrated Dehancer behavior): attenuate
  // the halation glow RECEIVED by dark pixels so small dark features fully surrounded
  // by bright emitters (eyes, nostrils) do not flood red. halProt is the linear-light
  // luminance below which protection ramps in (0 disables).
  if(halProt>0.0){
    float bl=dot(S2L(base_s),vec3(.2126,.7152,.0722));
    hg*=smoothstep(0.0,halProt,bl);
  }
  vec3 bg=rawB*blmA;                   // source-colored bloom
  // ---- diagnostic views ----
  if(debug>0.5){
    if(debug<1.5){o=vec4(clamp(rawH*3.,0.,1.),1.);return;}   // halation raw RGB
    if(debug<2.5){o=vec4(clamp(rawB*3.,0.,1.),1.);return;}   // bloom raw RGB
    o=vec4(L2S(clamp(hg,0.,1.)),1.);return;                   // halation gain-applied
  }
  // ---- real composite in LINEAR light ----
  vec3 lin=S2L(base_s);
  lin=screen(lin, bg);   // bloom first (source-colored)
  lin=screen(lin, hg);   // halation: warm backing via channel-split σ
  // ROADMAP.md R4: tonemapStyle 2 ("Film stock (native)") only changes the LUT PASS's own
  // per-channel replacement above white (stockShoulderTex) -- this comp-stage knee/AgX choice
  // for the REST of the composite (halation/bloom highlights etc.) has no native-stock
  // equivalent, so 2 falls through to the same BT.2390 knee as the default (0). Only exactly 1
  // (AgX) takes the agxToneMap branch -- a plain "tonemapStyle&gt;0.5" test here would have
  // wrongly routed native's 2 into AgX too.
  vec3 res=L2S(useTonemap>0.5?((tonemapStyle>0.5&&tonemapStyle<1.5)?agxToneMap(max(lin,0.0)):tonemapShoulder(max(lin,0.0))):clamp(lin,0.,1.));
  // ---- FILM GRAIN — in the NEGATIVE (before print). Value-noise CLUMPS (not 1px white noise),
  //      per-channel signal-dependent σ = grA·grK·v^grPowG·highlightGate, with a shared+
  //      independent mix (corr≈0.4). Calibrated to Dehancer per film format (FXR.CAL.grain).
  if(grA>0.){
    vec2 guv=uvOff+uv*uvScale;          // global image uv (continuous across tiles / 1:1 loupe)
    vec2 P=guv*grFreq+vec2(seed);       // grFreq = clump-cells across the image (fixed-pixel grain)
    float nS=vnoise(P);                  // shared luminance-correlated component
    vec3 v=clamp(res,0.,1.);
    if(grWi<0.001){
      float lv=dot(v,vec3(0.2126,0.7152,0.0722));
      float lgate=1.0-smoothstep(grHi.x,grHi.y,lv);
      float lsig=grA*grK.g*pow(lv,grPowG)*lgate;
      res+=vec3(nS*lsig);
    }else{
      vec3 nC=vec3(vnoise(P+11.1),vnoise(P+23.7),vnoise(P+37.3));  // per-channel independent
      vec3 gate=1.0-smoothstep(vec3(grHi.x),vec3(grHi.y),v);       // grain rolls off in highlights
      vec3 sig=grA*grK*pow(v,vec3(grPowG))*gate;
      res+=(grWi*nC+grWs*nS)*sig;          // mix preserves unit variance, gives the measured ~0.4 corr
    }
  }
  // ---- FILM ARTIFACTS — negative defects, applied BEFORE the print (like grain). All coords are
  //      IMAGE-RELATIVE (q = fraction of image height, aspect-corrected) so the preview, the 1:1
  //      loupe and the tiled export all place identical artifacts; fxSeed is stable per image
  //      (user "Reshuffle" re-rolls it), so export always matches preview.
  if(dustA>0.||scrA>0.||leakA>0.){
    vec2 g2=uvOff+uv*uvScale;
    vec2 q=vec2(g2.x*artAsp,g2.y);
    if(dustA>0.){
      // sparse dust: one candidate per 0.02-height cell; center kept 0.2 from the cell edge so a
      // speck (max r 0.16 cell) never clips at a cell border. Rare cells become elongated hairs.
      vec2 Pd=q/0.02;vec2 idc=floor(Pd);
      if(hash12(idc+fxSeed)<dustA*0.10){
        vec2 ctr=idc+0.2+0.6*vec2(hash12(idc+7.31+fxSeed),hash12(idc+13.77+fxSeed));
        vec2 dv=Pd-ctr;
        float hh=hash12(idc+3.7+fxSeed);
        if(hh>0.86){float an=hh*40.0;vec2 dr=vec2(cos(an),sin(an));dv=vec2(dot(dv,dr)*0.22,dot(dv,vec2(-dr.y,dr.x)));}
        float rr=0.06+0.10*hash12(idc+21.13+fxSeed);
        float spot=smoothstep(rr,rr*0.35,length(dv));
        float liteR=step(0.3,hash12(idc+31.7+fxSeed));            // 70% light (dust on the neg prints white)
        float lite=dustMode<0.5?liteR:(dustMode<1.5?0.0:1.0);     // dustMode forces all-black or all-white specks
        float op=(0.45+0.5*hash12(idc+41.3+fxSeed))*clamp(dustA*2.0,0.,1.);
        res=mix(res,vec3(lite>0.5?0.93:0.06),spot*op);
      }
    }
    if(scrA>0.){
      // thin vertical scratches: one candidate per 0.08-height column, wobbling x via value noise,
      // faded in/out along y (lifetime gating) so they never run the full frame edge to edge.
      float sxc=q.x/0.08;float sid=floor(sxc);
      if(hash12(vec2(sid,fxSeed*3.7))<scrA*0.45){
        float xl=(sid+0.15+0.7*hash12(vec2(sid,fxSeed+9.1)))*0.08+0.002*vlat(vec2(q.y*12.0,sid*7.7+fxSeed));
        float line=smoothstep(0.0011,0.0002,abs(q.x-xl));
        float vis=smoothstep(0.05,0.35,0.5+vlat(vec2(sid*13.1+fxSeed,q.y*5.0)));
        float lop=(0.25+0.35*hash12(vec2(sid,fxSeed+17.3)))*clamp(scrA*1.6,0.,1.);
        res=mix(res,vec3(0.88),line*vis*lop);
      }
    }
    if(leakA>0.){
      // warm light leak from a random left/right edge: wide orange blob + hotter red core,
      // screen-blended in LINEAR light (a leak EXPOSES the negative), gently noise-modulated.
      float side=step(0.5,hash12(vec2(fxSeed,1.71)));
      vec2 lc=vec2(side*artAsp,0.25+0.5*hash12(vec2(fxSeed,2.93)));
      float dl=length(q-lc);
      float R=0.45+0.25*hash12(vec2(fxSeed,4.13));
      float blob=exp(-dl*dl/(R*R))*(0.75+0.25*vlat(q*3.0+fxSeed));
      vec3 leak=vec3(1.0,0.30,0.05)*blob*leakA;
      leak+=vec3(0.9,0.05,0.02)*exp(-dl*dl/(R*R*0.25))*leakA*0.5;
      vec3 l2=S2L(res);l2=1.-(1.-l2)*(1.-clamp(leak,0.,1.));res=L2S(l2);
    }
  }
  // ---- print profile (Kodak/Fuji): 2nd 3D LUT applied AFTER film + halation + GRAIN — Dehancer
  //      order (negative+grain → print), so the print stock modulates the grain as on real film.
  if(usePrint>0.001){float psc=32./33.,pof=.5/33.;vec3 pr=texture(printLut,clamp(res,0.,1.)*psc+pof).rgb;res=mix(res,pr,usePrint);}
  // SATURATION / VIBRANCE applied AFTER the print stage (matches Dehancer's grade-after-print
  // order). Moving them here means desaturating actually neutralizes the print's neutral tint
  // (print maps grey -> a warm/cool cast; pulling saturation to 0 must collapse the PRINTED
  // pixel to its luma, not re-tint an already-grey pixel). Identity when both are 0 (default).
  if(adjSat2!=0.0||adjVib2!=0.0){
    float sl=dot(res,vec3(.2126,.7152,.0722));
    res=mix(vec3(sl),res,1.0+adjSat2);
    float smx=max(res.r,max(res.g,res.b)),smn=min(res.r,min(res.g,res.b)),ssv=smx>0.0?(smx-smn)/smx:0.0;
    res=mix(vec3(sl),res,1.0+adjVib2*(1.0-ssv));
    res=clamp(res,0.0,1.0);
  }
  // VIGNETTE — applied last (post-grain), darkens corners in display space
  if(vigAmt>0.){vec2 vc=uv*2.-1.;float vd=dot(vc,vc);res*=1.-smoothstep(0.3,1.5,vd)*vigAmt;}
  // TPDF (triangular) dither: sum of two independent uniforms in [0,1) minus 1 gives a
  // triangular distribution in [-1,1); scaled to +/-1 LSB at 8-bit. Masks banding from a hard
  // S-curve/LUT on a low-bit-depth (4:2:0 video) source hitting an 8-bit canvas. Off by default
  // (useDither=0) so every still golden is untouched — see the JS call site for why.
  if(useDither>0.5){
    float d=hash12(gl_FragCoord.xy+ditherSeed)+hash12(gl_FragCoord.xy*1.37+ditherSeed+7.0)-1.0;
    // useDither 2 = still export: HALF-LSB amplitude, so a value that is already an exact 8-bit level (identity / untouched
    // pixels) always rounds back to itself while smooth gradients still get their band edges broken up. 1 = video, full +/-1 LSB.
    res+=d*(useDither>1.5?0.5:1.0)/255.0;
  }
  // GAMUT WARNING — preview-only diagnostic overlay (item 8), same "never in export" contract as
  // the mask Selection view: only preview render() call sites ever pass gamutWarn=1 (see the JS
  // opts.gamutWarn plumbing), so this branch is dead code on every export/render-tiled path by
  // construction, not by a runtime check here. Flags any pixel about to clip on ANY channel at
  // this, the FINAL display clamp, with a diagonal zebra stripe (the standard video-scope
  // convention for "this would clip") — verified in isolation (a synthetic WebGL2 program fed a
  // deliberately out-of-range vec3 through this exact branch) to actually zebra rather than emit
  // the clamped colour.
  // render() now forces hdrIntermediate whenever opts.gamutWarn is set (see the _initBufs call
  // site), so the "lut" FBO is RGBA16F while this toggle is on and basicAdjust/curves/masks
  // clipping is caught here too, not just clipping introduced after the lut pass. Falls back to
  // the old 8-bit-only scope silently on hardware without EXT_color_buffer_float (_hdrSupported()).
  if(gamutWarn>0.5&&gamutWarn<3.5){
    bool cHi=gamutWarn>1.5&&any(greaterThanEqual(res,vec3(0.998)));
    bool cLo=(gamutWarn<1.5||gamutWarn>2.5)&&all(lessThanEqual(res,vec3(0.004)));
    if(cHi){o=vec4(1.0,0.23,0.12,1.0);return;}
    if(cLo){o=vec4(0.25,0.45,1.0,1.0);return;}
  }
  if(gamutWarn>3.5&&(any(lessThan(res,vec3(0.0)))||any(greaterThan(res,vec3(1.0))))){
    float stripe=mod(floor((gl_FragCoord.x+gl_FragCoord.y)/4.0),2.0);
    o=vec4(vec3(stripe),1.0);return;
  }
  o=vec4(clamp(res,0.,1.),1.);
}`);

    // ROADMAP R7 — depth-driven lens blur / tilt-shift composite. Takes the comp pass's finished
    // frame (dofSrc) plus 3 progressively-blurred copies of it (dofL1<dofL2<dofL3, built with
    // `blur` at increasing sigma — see render()'s dofOn block) and continuously blends between
    // the two layers adjacent to a per-pixel defocus amount `a`, exactly the math validated in
    // plain Node BEFORE this shader was written (no jump at a layer boundary, monotonic in `a` —
    // see the depth_blend_validate script referenced from CLAUDE.md's R7 entry). Two selectable
    // weight sources share this one compositor: real depth (a per-photo map from
    // vendor/depth/README.md's model, `dofMode=0`) or a plain vertical-position band for
    // miniature-style tilt-shift (`dofMode=1`, no model needed — the standard real technique for
    // that look is a focus band around one image row, not depth). ⚠️ `dofBand`/`dofFalloff` are
    // measured in the SAME 0..1 space as the value being gated (depth 0..1, or global image-
    // relative uv.y via uvOffL/uvScaleL so a tile/export composes identically to every other
    // local-adjust mask in this file).
    this.progs.dof=this._prog(VS,`#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;out vec4 o;
uniform sampler2D dofSrc,dofL1,dofL2,dofL3,depthTx;
uniform float dofMode;      // 0 = depth blur, 1 = tilt-shift (vertical band)
uniform float dofFocus;     // depth mode: focus depth 0..1 (0=far,1=near). tilt-shift: focus uv.y
uniform float dofBand;      // half-width of the sharp band (0..1) — 0 for depth mode
uniform float dofFalloff;   // distance beyond the band over which blur ramps to max (>0)
uniform float dofR1,dofR2,dofR3; // blur radii driving dofL1/L2/L3 — MUST match the sigmas used to build them
uniform vec2 uvOffL,uvScaleL;
void main(){
  vec3 c0=texture(dofSrc,uv).rgb;
  float val;
  if(dofMode>0.5){vec2 gm=uvOffL+uv*uvScaleL;val=gm.y;}
  else{val=texture(depthTx,uv).r;}
  float dist=max(0.0,abs(val-dofFocus)-dofBand);
  float a=clamp(dist/max(dofFalloff,1e-4),0.0,1.0);
  float target=a*dofR3;
  vec3 c1=texture(dofL1,uv).rgb,c2=texture(dofL2,uv).rgb,c3=texture(dofL3,uv).rgb;
  vec3 outc;
  if(target<=dofR1){float t=dofR1>0.0?target/dofR1:0.0;outc=mix(c0,c1,t);}
  else if(target<=dofR2){float t=(target-dofR1)/max(dofR2-dofR1,1e-4);outc=mix(c1,c2,t);}
  else{float t=clamp((target-dofR2)/max(dofR3-dofR2,1e-4),0.0,1.0);outc=mix(c2,c3,t);}
  o=vec4(outc,1.0);
}`);
  }
  // float16: allocate RGBA16F instead of RGBA8 (see the `lut` FBO's use of this at _initBufs).
  // Requires EXT_color_buffer_float to be RENDERABLE in WebGL2 (linear-filterable half-float
  // sampling is core, but using one as a framebuffer colour attachment is not) — callers must
  // check _hdrSupported() first; this method assumes the caller already downgraded to false.
  // Buffers are pooled by name+size+format: a size/glow-scale/resource change parks the old set
  // here instead of deleting it, so drag start/end (screen draft <-> settled size), the 1:1 crop
  // and the coarse underlay each get their buffers back instead of reallocating ~10 textures.
  // Idle (parked) bytes are LRU-capped by _bufPoolBudget().
  _allocTex(n,tw,th,float16){
    const key=n+'|'+tw+'x'+th+'|'+(float16?1:0),pool=this._bufPool||(this._bufPool=new Map());
    const hit=pool.get(key);
    if(hit){pool.delete(key);this.txs[n]=hit.t;this.fbs[n]=hit.f;this._bufLive[n]=hit;return;}
    this._newTex(n,tw,th,float16);
    this._bufLive[n]={t:this.txs[n],f:this.fbs[n],key,bytes:tw*th*(float16?8:4)};
    this._bufAllocCount=(this._bufAllocCount||0)+1;
  }
  _bufPoolBudget(){
    if(FXR.BUF_POOL_BYTES!=null)return FXR.BUF_POOL_BYTES;
    const constrained=typeof isMemoryConstrained==='function'&&isMemoryConstrained();
    // Desktop preview renderer: a 9 MP settle set (RGBA16F lut + scratch) is >1/6 of the 256 MB budget, so it was freed on
    // every draft<->settle switch and re-allocated at the next settle (measured live, Intel Iris: settle 800-1300 ms vs 400 ms
    // with the set kept; draft after settle 95-215 ms vs 35-50 ms). Keep up to 768 MB (the full all-effects 9 MP set measured 606 MB; at 512 MB the LRU evicted part of it and the settle stayed 700-950 ms, at 768 MB 510-560 ms / 90 ms with the lut stage cached) parked for FX only.
    if(this._previewPool&&!constrained)return 768e6;
    return constrained?48e6:256e6;
  }
  _bufTrim(budget){const gl=this.gl,pool=this._bufPool;if(!pool)return;
    let idle=0;pool.forEach(e=>{idle+=e.bytes;});
    for(const[k,e]of pool){if(idle<=budget)break;gl.deleteFramebuffer(e.f);gl.deleteTexture(e.t);idle-=e.bytes;pool.delete(k);}
  }
  _bufStats(){let live=0,idle=0;Object.values(this._bufLive||{}).forEach(e=>{live+=e.bytes;});
    if(this._bufPool)this._bufPool.forEach(e=>{idle+=e.bytes;});
    return{liveBytes:live,idleBytes:idle,totalBytes:live+idle,pooled:this._bufPool?this._bufPool.size:0,allocs:this._bufAllocCount||0};}
  _newTex(n,tw,th,float16){const gl=this.gl;
    const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);
    if(float16)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,tw,th,0,gl.RGBA,gl.HALF_FLOAT,null);
    else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,tw,th,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    this.txs[n]=t;const f=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t,0);this.fbs[n]=f;
    // WebGL must hand out zeroed textures; left to itself ANGLE (WKWebView) zero-fills a new render target
    // on the CPU at its first draw (CpuSwizzleBlt in the GPU process, ~300 ms for a 9 MP set on the Intel
    // Mac, stalling every later GL call). A full clear marks it initialised and zeroes it on the GPU.
    gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
  }
  // Cached feature probe for rendering to an RGBA16F framebuffer (the `lut` FBO holds the fully
  // graded base — see CLAUDE.md §12's "RGBA8 intermediate problem": an 8-bit source through a
  // hard S-curve and two 3D LUTs into an 8-bit buffer bands in skies, and video starts from
  // 8-bit 4:2:0 rather than a still's 12-14-bit source, so it can't rely on grain-as-dither to
  // hide it the way stills do). Feature-detected and cached; falls back to RGBA8 silently.
  _hdrSupported(){
    if(this._hdrSupportedCache==null)this._hdrSupportedCache=!!this.gl.getExtension('EXT_color_buffer_float');
    return this._hdrSupportedCache;
  }
  // glowScale (gs) downsamples ONLY the halation/bloom blur buffers. The blur is
  // low-frequency, so computing it at 1/gs resolution and bilinearly upsampling in the
  // composite is visually identical — but cuts the 6 scratch buffers to 1/gs² of their
  // memory. The full-res `lut` base + the full-res composite/grain are untouched, so the
  // EXPORTED IMAGE stays at native resolution. This is what lets a 24MP photo export on
  // iOS (≈860MB → ≈430MB of GPU memory at gs=2) without the tab being killed.
  _initBufs(w,h,gs,hdrIntermediate,resources){gs=gs||1;hdrIntermediate=!!hdrIntermediate&&this._hdrSupported();resources=resources||{};
    const resourceKey=[resources.lens?1:0,resources.nr?1:0,resources.deconv?1:0,resources.dof?1:0,resources.glow?1:0].join('');
    // The canvas follows the render size even when the buffers are reused (presentTiles may have
    // resized it for a composite since the last render at this size). An offscreen render
    // (opts.outFb) leaves the on-screen canvas alone.
    if(!resources.offscreen){if(this.cv.width!==w)this.cv.width=w;if(this.cv.height!==h)this.cv.height=h;}
    if(this.w===w&&this.h===h&&this.gs===gs&&this.hdrIntermediate===hdrIntermediate&&this._resourceKey===resourceKey)return;
    // Park the current set (most recently used last), keep stockShoulder (a LUT-like texture
    // that only lives in txs, not a scratch buffer — deleting it here used to leave the shoulder
    // pass bound to the photo after any size change).
    // A single buffer bigger than 1/6 of the budget (a 24MP export-size target) is freed at once:
    // it is a one-off, and parking it would evict the preview-sized sets the pool is for.
    const pool=this._bufPool||(this._bufPool=new Map()),live=this._bufLive||{},gl=this.gl,maxEntry=this._bufPoolBudget()/6;
    Object.values(live).forEach(e=>{pool.delete(e.key);
      if(e.bytes>maxEntry){gl.deleteFramebuffer(e.f);gl.deleteTexture(e.t);}else pool.set(e.key,e);});
    const keepShoulder=this.txs.stockShoulder;
    this.fbs={};this.txs={};this._bufLive={};
    if(keepShoulder)this.txs.stockShoulder=keepShoulder;
    if(w*h>(this._previewPool&&this._bufPoolBudget()>256e6?16e6:8e6))this._bufTrim(0); // export-size frame: give it all the memory, as before pooling (the desktop preview renderer keeps its 9 MP settle set parked)
    const w2=Math.max(1,Math.ceil(w/gs)),h2=Math.max(1,Math.ceil(h/gs));
    this._allocTex('lut',w,h,hdrIntermediate);                            // full-res graded base — RGBA16F only when requested+supported
    if(resources.lens)this._allocTex('lens',w,h);                         // lens-corrected source (only used when Lens on)
    if(resources.nr)this._allocTex('nr',w,h);                             // denoised source (only used when NR on)
    // ROADMAP.md R6 — deconvolution sharpening scratch chain: dcEstA/dcEstB ping-pong the RL
    // estimate across iterations, dcBlurH/dcBlurV are the separable-Gaussian reblur-of-estimate
    // scratch (reuses progs.blur, same shader the halation/skin chains use), deconvOut is the
    // final Amount-blended result the `lut` pass samples from. Full-res like lens/nr (only paid
    // for when Deconvolution amount>0 — see render()'s dcOn gate).
    if(resources.deconv)['dcEstA','dcEstB','dcBlurH','dcBlurV','deconvOut'].forEach(n=>this._allocTex(n,w,h));
    // ROADMAP R7 — depth blur / tilt-shift scratch: dofSrc holds the comp pass's finished frame
    // when the feature is on (instead of comp writing straight to outFb); dofHtmp is reused as
    // the horizontal-blur scratch for all three radii in turn (they run sequentially, never
    // concurrently, so one scratch buffer suffices — same reuse-across-sequential-passes idea as
    // the halation chain's own scratch buffers); dofL1/L2/L3 hold the three progressively-blurred
    // full-res layers progs.dof blends between. Full-res like lens/nr above — only ever WRITTEN
    // when P.depthBlur/P.tiltShift is enabled (render()'s dofOn gate), so this is idle memory,
    // not idle GPU time, when the feature is off.
    if(resources.dof)['dofSrc','dofHtmp','dofL1','dofL2','dofL3'].forEach(n=>this._allocTex(n,w,h));
    // ROADMAP.md R1: hemitF/the halation-bloom scratch chain also need to be float when the
    // scene-referred tonemap is active, or a >1.0 highlight from the (now-float) `lut` FBO gets
    // clamped right back to 8-bit the moment the emission pass writes it — same reasoning as
    // `lut` above, just extended down the rest of the chain the comp shader's tonemapShoulder
    // ultimately reads from.
    if(resources.glow){
      this._allocTex('hemitF',w,h,hdrIntermediate);                       // FULL-res halation emit (for a sharp high-pass)
      ['bsrc','bglow_h','bglow_v','hsrc','hglow_h','hglow_v'].forEach(n=>this._allocTex(n,w2,h2,hdrIntermediate)); // reduced-res glow
    }
    // Quarter-res luminance ping-pong for the skin-tone frequency separation (see progs.lumdown).
    const w4=Math.max(1,Math.ceil(w/4)),h4=Math.max(1,Math.ceil(h/4));
    // The LUT pass always binds these texture units, even when no skin luminance gate is active.
    // Keep the tiny quarter-res targets allocated so a disabled gate never leaves an undefined
    // texture bound; the resource flag only controls whether the expensive luminance pass runs.
    ['sklo_a','sklo_b'].forEach(n=>this._allocTex(n,w4,h4));
    this._allocTex('skbox',w4,h4);
    this.w=w;this.h=h;this.w2=w2;this.h2=h2;this.w4=w4;this.h4=h4;this.gs=gs;this.hdrIntermediate=hdrIntermediate;this._resourceKey=resourceKey;
    this._bufTrim(this._bufPoolBudget());
  }
  // Free every parked (idle) buffer — e.g. before a big export or when the photo closes.
  releaseBufferPool(){this._bufTrim(0);}
  // Strip-wise background upload of img._rgbaSrc into a fresh texture (img._preTx) so the later setImage()
  // adopts it instead of pushing ~96MB in one texImage2D (which stalls WebKit's GPU process / next frame commit).
  // Same bytes + same FLIP_Y orientation as setImage: strip of source rows [y,y+n) lands at texture rows [H-y-n,H-y).
  // Each strip is fenced; the next is sent only after the previous signalled (never a blocking wait).
  // Free a preupload that will never be adopted (photo left before its full frame was swapped in).
  dropPreupload(img){if(img&&img._preTx){try{this.gl.deleteTexture(img._preTx);}catch(_){}img._preTx=null;img._preSrc=null;}}
  preuploadImage(img){
    const gl=this.gl,src=img&&img._rgbaSrc;
    if(!src||src.data.length!==src.w*src.h*4||img._sceneLinearPresent||!gl||gl.isContextLost())return Promise.resolve(false);
    const W=src.w,H=src.h,STRIP=256,tx=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,tx);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,W,H,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    // Strips are partial uploads, so ANGLE would zero the whole texture on the CPU before the first one
    // (~135 ms per photo in the GPU process). A full GPU clear marks it initialised instead.
    {const zf=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,zf);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tx,0);
      gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.deleteFramebuffer(zf);gl.bindTexture(gl.TEXTURE_2D,tx);}
    let y=0,fence=null,fenceAt=0;
    return new Promise(resolve=>{
      const fail=()=>{try{gl.deleteTexture(tx);}catch(_){}resolve(false);};
      const step=()=>{
        try{
          if(gl.isContextLost())return fail();
          // Hidden window (another app in front, screen locked): WebKit throttles timers and may not
          // signal fences until the page is shown again, so strip mode would never finish and the photo
          // would never reach full quality (export then refuses). Nothing is on screen to stutter, so
          // send all remaining rows at once. Same for a fence that hasn't signalled within 400ms.
          const rush=document.hidden||(fence&&performance.now()-fenceAt>400);
          if(fence){
            if(!gl.getQueryParameter(fence,gl.QUERY_RESULT_AVAILABLE)&&!rush){setTimeout(step,6);return;}
            gl.deleteQuery(fence);fence=null;
          }
          if(y>=H){
            gl.bindTexture(gl.TEXTURE_2D,tx);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
            tx._csDims=W+'x'+H;
            if(img._preTx&&img._preTx!==tx){try{gl.deleteTexture(img._preTx);}catch(_){}}
            img._preTx=tx;img._preSrc=src;
            return resolve(true);
          }
          const n=rush?H-y:Math.min(STRIP,H-y);
          gl.bindTexture(gl.TEXTURE_2D,tx);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
          gl.texSubImage2D(gl.TEXTURE_2D,0,0,H-y-n,W,n,gl.RGBA,gl.UNSIGNED_BYTE,src.data.subarray(y*W*4,(y+n)*W*4));
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
          y+=n;
          if(y>=H){step();return;} // last rows sent: finish now, no fence wait
          // Completion marker: an empty occlusion query, not fenceSync (synchronous in WebKit and ~60-150 ms
          // per call here while the GPU is busy — see fxGpuIdle); its availability tracks the same completion.
          fence=gl.createQuery();gl.beginQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE,fence);gl.endQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE);fenceAt=performance.now();gl.flush();
          setTimeout(step,0);
        }catch(_){fail();}
      };
      step();
    });
  }
  setImage(img){const gl=this.gl;if(this.cv&&this.cv.id==='fx-canvas')this._lastSetImg=img; // only the on-screen renderer keeps it (for context restore); export renderers must not pin big canvases
    // A real image change while a working texture is parked (pushTempImage whose render threw
    // before popTempImage): the parked frame is stale now — free it rather than restore it later.
    if(this._parkedImg&&!this._pushingTemp){const pt=this._parkedImg.tx;if(pt&&pt!==this.vidTx&&pt!==this.imgTx)gl.deleteTexture(pt);this._parkedImg=null;}
    // vidTx is a PERSISTENT texture reused across video frames (see setVideoFrame) — never
    // delete it here, only the one-shot photo texture. Without this guard, loading a photo
    // right after grading a video would delete the still-live video texture out from under it.
    // Same-size 8-bit re-upload (export tiles, a promoted frame replacing one of equal size, a
    // geometry re-bake): keep the texture's storage and overwrite it with texSubImage2D instead
    // of delete + reallocate. The pixels written are identical either way.
    if(img&&img._preTx&&img._rgbaSrc&&img._preSrc===img._rgbaSrc&&img._preTx._csDims===img._rgbaSrc.w+'x'+img._rgbaSrc.h&&!(img._sceneLinearPresent&&img._sceneLinear&&this._hdrSupported())){
      const pt=img._preTx,src=img._rgbaSrc;img._preTx=null;img._preSrc=null;
      if(this.imgTx&&this.imgTx!==this.vidTx&&this.imgTx!==pt)gl.deleteTexture(this.imgTx);
      this.imgTx=pt;this.usingSceneLinear=false;
      this.imgW=src.w;this.imgH=src.h;img._rgbaSrc=null; // one-shot, same as the direct upload below
      gl.bindTexture(gl.TEXTURE_2D,pt);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      this.imgTx._csSrc=(typeof WeakRef==='function')?new WeakRef(img):null;
      this._ensureLutTx();return;
    }
    const rgbaSrc=img&&img._rgbaSrc,sl0=!!(img&&img._sceneLinearPresent&&img._sceneLinear&&this._hdrSupported());
    const nw=rgbaSrc&&rgbaSrc.data.length===rgbaSrc.w*rgbaSrc.h*4?rgbaSrc.w:(img&&(img.naturalWidth||img.width)),nh=rgbaSrc&&rgbaSrc.data.length===rgbaSrc.w*rgbaSrc.h*4?rgbaSrc.h:(img&&(img.naturalHeight||img.height));
    const reuse=!sl0&&this.imgTx&&this.imgTx!==this.vidTx&&this.imgTx._csDims===nw+'x'+nh;
    if(!reuse){
      if(this.imgTx&&this.imgTx!==this.vidTx)gl.deleteTexture(this.imgTx);
      this.imgTx=gl.createTexture();
    }
    gl.bindTexture(gl.TEXTURE_2D,this.imgTx);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
    // ROADMAP.md R1: a RAW with real measured headroom (img._sceneLinearPresent — the SAME
    // hrOut>12 signal that already gates the HDR gain-map export toggle) uploads the genuine
    // extended-range float buffer instead of the always-8-bit canvas ImageData, so a real
    // blown sky/window survives onto the GPU as e.g. 3.0 rather than being clamped to 1.0
    // before this call ever runs. Falls back to the ordinary 8-bit path for every other image
    // (PNG/JPEG, or a RAW with no measured headroom) — those never carry `_sceneLinear` at all,
    // so `this.usingSceneLinear` stays false and nothing downstream changes for them.
    this.usingSceneLinear=!!(img&&img._sceneLinearPresent&&img._sceneLinear&&this._hdrSupported());
    if(this.usingSceneLinear){
      const{data,w,h}=img._sceneLinear;
      const rgba=new Float32Array(w*h*4);
      for(let i=0,j=0;i<w*h;i++,j+=4){rgba[j]=data[3*i];rgba[j+1]=data[3*i+1];rgba[j+2]=data[3*i+2];rgba[j+3]=1;}
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,w,h,0,gl.RGBA,gl.FLOAT,rgba);
      this.imgW=w;this.imgH=h;this.imgTx._csDims=null;
    }else{
      // Full-frame native-cache canvases carry their source RGBA (img._rgbaSrc): uploading that typed array
      // takes ~70ms where a 24MP canvas upload costs 400-600ms (WebKit read-back + flip), same bytes (alpha is 255).
      const src=rgbaSrc;
      if(src&&src.data.length===src.w*src.h*4){
        if(reuse)gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,src.w,src.h,gl.RGBA,gl.UNSIGNED_BYTE,src.data);
        else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,src.w,src.h,0,gl.RGBA,gl.UNSIGNED_BYTE,src.data);
        img._rgbaSrc=null; // one-shot: don't pin ~96MB beside the canvas' own copy
        this.imgW=src.w;this.imgH=src.h;
      }else{
        if(reuse)gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,img);
        else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
        this.imgW=img.naturalWidth||img.width;this.imgH=img.naturalHeight||img.height;
      }
      this.imgTx._csDims=this.imgW+'x'+this.imgH;
    }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    // Which object this texture holds (pushTempCrop only copies from the texture when it IS the
    // caller's source — an export through FX leaves its own source/tile here).
    this.imgTx._csSrc=(img&&typeof WeakRef==='function')?new WeakRef(img):null;
    this._ensureLutTx();
  }
  // Loupe / full-res crop / crop-mode renders upload a small crop for one render and used to
  // restore with setImage(fxWork) — deleting and re-uploading the whole working frame (a 24MP
  // canvas upload is 400-600ms in WebKit) on every loupe pan settle. Park the working texture
  // instead and put it back untouched.
  pushTempImage(img){
    if(!this._parkedImg)this._parkedImg={tx:this.imgTx,w:this.imgW,h:this.imgH,sl:this.usingSceneLinear};
    else if(this.imgTx&&this.imgTx!==this.vidTx&&this.imgTx!==this._parkedImg.tx)this.gl.deleteTexture(this.imgTx);
    this.imgTx=null; // setImage must not delete the parked texture
    this._pushingTemp=true;try{this.setImage(img);}finally{this._pushingTemp=false;}
  }
  // pushTempImage for a sub-rect (sx,sy,sw,sh, top-left origin, source px) of the CURRENT
  // working texture, copied on the GPU (blit) instead of drawImage into a canvas + re-upload —
  // a zoomed-out crisp crop covers most of a 24MP frame, and that canvas round trip was most of
  // its cost. Same 8-bit pixels, same flipped orientation as setImage(crop). Returns false (caller
  // uses the canvas path) for a float/video/missing source or an out-of-range rect.
  pushTempCrop(img,sx,sy,sw,sh){const gl=this.gl,src=this.imgTx;
    if(this._parkedImg||!src||!img||!src._csSrc||src._csSrc.deref()!==img||src===this.vidTx||this.usingSceneLinear||typeof gl.blitFramebuffer!=='function'||src._csDims!==this.imgW+'x'+this.imgH)return false;
    if(sx<0||sy<0||sw<1||sh<1||sx+sw>this.imgW||sy+sh>this.imgH)return false;
    if(!this._imgReadFb)this._imgReadFb=gl.createFramebuffer();
    const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,sw,sh,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    const dst=gl.createFramebuffer();
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,this._imgReadFb);gl.framebufferTexture2D(gl.READ_FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,src,0);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,dst);gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t,0);
    const y0=this.imgH-(sy+sh); // texture rows are bottom-up (uploaded with UNPACK_FLIP_Y)
    gl.blitFramebuffer(sx,y0,sx+sw,y0+sh,0,0,sw,sh,gl.COLOR_BUFFER_BIT,gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null);gl.deleteFramebuffer(dst);
    this._parkedImg={tx:this.imgTx,w:this.imgW,h:this.imgH,sl:this.usingSceneLinear};
    t._csDims=sw+'x'+sh;this.imgTx=t;this.imgW=sw;this.imgH=sh;this.usingSceneLinear=false;
    return true;
  }
  popTempImage(){
    const p=this._parkedImg;if(!p)return false;this._parkedImg=null;
    if(this.imgTx&&this.imgTx!==this.vidTx&&this.imgTx!==p.tx)this.gl.deleteTexture(this.imgTx);
    this.imgTx=p.tx;this.imgW=p.w;this.imgH=p.h;this.usingSceneLinear=p.sl;
    return !!p.tx;
  }
  // Lazy neutral-passthrough 3D LUT init, shared by setImage and setVideoFrame — was originally
  // inlined at the end of setImage only; hoisted out so both source paths initialize it exactly
  // once on first use, instead of silently depending on which one happened to run first.
  _ensureLutTx(){const gl=this.gl;
  if (!this.lutTx) {
    this.lutTx = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, this.lutTx);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);

    // 2x2x2 neutral passthrough LUT data
    const idData = new Uint8Array([
      0,0,0,255,   255,0,0,255,   0,255,0,255,   255,255,0,255,
      0,0,255,255, 255,0,255,255, 0,255,255,255, 255,255,255,255
    ]);

    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA, 2, 2, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, idData);
  }
  }
  // setVideoFrame(src,w,h) — sibling to setImage for VideoFrame/canvas sources drawn from a
  // decoded video sample. Uses a PERSISTENT texture (this.vidTx) reallocated only when the
  // frame size changes (texImage2D), and texSubImage2D otherwise — the cheap upload path a
  // fixed-size video clip should always hit after its first frame. imgTx is aliased to vidTx
  // so the rest of the pipeline (the `img` sampler binding, basicAdjust, masks, etc.) needs
  // zero changes to grade a video frame exactly like a photo.
  // ⚠️ CORRECTED: the original comment here claimed skipping UNPACK_FLIP_Y_WEBGL was needed to
  // preserve a zero-copy blit path for a raw VideoFrame upload — but this method never uploads a
  // raw VideoFrame, only a plain 2D canvas source already rendered onto a 2D context.
  // A canvas source needs EXACTLY the same flip setImage() already applies to photo canvases, or
  // every video frame uploads vertically mirrored.
  // flipY=false: `src` is a raw RGBA buffer already stored bottom-up (videodecode.rs's native export frames).
  setVideoFrame(src,w,h,flipY=true){const gl=this.gl;
    const needAlloc=!this.vidTx||this.vidW!==w||this.vidH!==h;
    if(needAlloc){
      if(this.vidTx)gl.deleteTexture(this.vidTx);
      this.vidTx=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,this.vidTx);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
      this.vidW=w;this.vidH=h;
    }else{
      gl.bindTexture(gl.TEXTURE_2D,this.vidTx);
    }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,!!flipY);
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,src);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
    // Delete a stale one-shot photo texture before aliasing over it (mirrors setImage's own guard).
    if(this.imgTx&&this.imgTx!==this.vidTx)gl.deleteTexture(this.imgTx);
    this.imgTx=this.vidTx;
    this.imgW=w;this.imgH=h;this._vidBase={w,h};
    this._ensureLutTx();
  }
  // setVideoElement(v,lw,lh) — live-playback sibling of setVideoFrame: uploads the CURRENT frame of a playing
  // <video> straight into the persistent vidTx (hardware-decoded, no JS decode, no 2D-canvas hop). Measured on a
  // 4K HEVC clip in WKWebView: ~15 ms, against ~150 ms for decode -> 2D canvas -> texture. lw/lh are the LOGICAL
  // size (the proxy canvas dims the shader constants were tuned against); the texture itself keeps the video's
  // native size, so sampling it is a plain LINEAR minify.
  setVideoElement(v,lw,lh){const gl=this.gl;const vw=v.videoWidth,vh=v.videoHeight;
    const needAlloc=!this.vidTx;
    if(needAlloc){
      this.vidTx=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,this.vidTx);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    }else gl.bindTexture(gl.TEXTURE_2D,this.vidTx);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
    // ⚠️ texImage2D EVERY frame, never texSubImage2D: WebKit only takes its fast GPU path for texImage2D(video)
    // (measured on a playing 4K HEVC clip: texImage2D 16 ms, texSubImage2D 140 ms - it falls back to a CPU copy).
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,v);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
    if(this.imgTx&&this.imgTx!==this.vidTx)gl.deleteTexture(this.imgTx);
    this.imgTx=this.vidTx;this.vidW=vw;this.vidH=vh;this.imgW=lw;this.imgH=lh;this._vidBase={w:lw,h:lh};
    this.usingSceneLinear=false;this.vidTx._csDims=null;this.vidTx._csSrc=null;
    this._ensureLutTx();
  }
  setLUT(lut){const gl=this.gl;if(this.lutTx){gl.deleteTexture(this.lutTx);this.lutTx=null;}
    if(!lut){this._lutSnapshot=null;this._ensureLutTx();return;}
    this._lutSnapshot=new Float32Array(lut);
    const d=new Uint8Array(SZ*SZ*SZ*3);
    for(let r=0;r<SZ;r++)for(let g=0;g<SZ;g++)for(let b=0;b<SZ;b++){
      const s=li(r,g,b),ds=(b*S2+g*SZ+r)*3;
      d[ds]=lut[s]*255+.5|0;d[ds+1]=lut[s+1]*255+.5|0;d[ds+2]=lut[s+2]*255+.5|0;
    }
    this.lutTx=gl.createTexture();gl.bindTexture(gl.TEXTURE_3D,this.lutTx);
    // RGB8/UNSIGNED_BYTE at width 33 → rows are 33*3=99 bytes. WebGL's default
    // UNPACK_ALIGNMENT is 4, which expects rows padded to 100 and reads past our
    // buffer → texImage3D throws INVALID_OPERATION, leaving the LUT texture incomplete
    // (every sample reads black → blank preview AND export). Force tight packing.
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
    gl.texImage3D(gl.TEXTURE_3D,0,gl.RGB8,SZ,SZ,SZ,0,gl.RGB,gl.UNSIGNED_BYTE,d);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,4);
    gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_WRAP_R,gl.CLAMP_TO_EDGE);
  }
  // Print-profile 3D LUT (Kodak/Fuji print), applied in the comp pass AFTER halation.
  // Pass null to clear. Mirrors setLUT's tight-packing fix.
  setPrintLUT(lut){const gl=this.gl;if(this.printTx){gl.deleteTexture(this.printTx);this.printTx=null;}
    this._printLutSnapshot=lut?new Float32Array(lut):null;
    if(!lut)return;
    const d=new Uint8Array(SZ*SZ*SZ*3);
    for(let r=0;r<SZ;r++)for(let g=0;g<SZ;g++)for(let b=0;b<SZ;b++){
      const s=li(r,g,b),ds=(b*S2+g*SZ+r)*3;
      d[ds]=lut[s]*255+.5|0;d[ds+1]=lut[s+1]*255+.5|0;d[ds+2]=lut[s+2]*255+.5|0;
    }
    this.printTx=gl.createTexture();gl.bindTexture(gl.TEXTURE_3D,this.printTx);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
    gl.texImage3D(gl.TEXTURE_3D,0,gl.RGB8,SZ,SZ,SZ,0,gl.RGB,gl.UNSIGNED_BYTE,d);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,4);
    gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_WRAP_R,gl.CLAMP_TO_EDGE);
  }
  // HSL-mixer 3D LUT: takes PRE-PACKED bytes (SZ³·3, x=r fastest — same layout setLUT builds).
  setHslLUT(d){const gl=this.gl;this._hslSnapshot=new Uint8Array(d);if(!this.hslTx)this.hslTx=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D,this.hslTx);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
    gl.texImage3D(gl.TEXTURE_3D,0,gl.RGB8,SZ,SZ,SZ,0,gl.RGB,gl.UNSIGNED_BYTE,d);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,4);
    gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_WRAP_R,gl.CLAMP_TO_EDGE);}
  // CHR-259 Point Colour selection-view cube: SZ^3 single-channel weight bytes, same layout as setHslLUT.
  setPcSelLUT(d){const gl=this.gl;this._pcSelSnapshot=new Uint8Array(d);if(!this.pcSelTx)this.pcSelTx=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D,this.pcSelTx);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
    gl.texImage3D(gl.TEXTURE_3D,0,gl.R8,SZ,SZ,SZ,0,gl.RED,gl.UNSIGNED_BYTE,d);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,4);
    gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_WRAP_R,gl.CLAMP_TO_EDGE);}
  // Tone-curve table: 256x1 RGBA8 (R/G/B columns = the three baked per-channel curves).
  // Per-mask tone curves: 256x8 RGBA8, row i = mask i. Rebuilt only when a curve actually changes.
  setMaskCurves(MK){const gl=this.gl;
    const sig=MK.map(m=>m.crv&&m.crv.length>1?JSON.stringify(m.crv):'').join('|');
    if(this._mskCrvSig===sig&&this.mskCrvTx)return;
    this._mskCrvSig=sig;
    const d=new Uint8Array(256*8*4);
    for(let r=0;r<8;r++){
      const pts=MK[r]&&MK[r].crv&&MK[r].crv.length>1?MK[r].crv:null,f=pts?curveEval(pts):null;
      for(let i=0;i<256;i++){const v=f?Math.min(1,Math.max(0,f(i/255))):i/255,b=(r*256+i)*4,q=v*255+.5|0;d[b]=q;d[b+1]=q;d[b+2]=q;d[b+3]=255;}
    }
    if(!this.mskCrvTx)this.mskCrvTx=gl.createTexture();
    gl.activeTexture(gl.TEXTURE0+10);gl.bindTexture(gl.TEXTURE_2D,this.mskCrvTx);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,256,8,0,gl.RGBA,gl.UNSIGNED_BYTE,d);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);}
  setCurveTex(d){const gl=this.gl;this._curveSnapshot=new Uint8Array(d);if(!this.curveTx)this.curveTx=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,this.curveTx);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,256,1,0,gl.RGBA,gl.UNSIGNED_BYTE,d);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);}
  // ROADMAP.md R4 — native film-stock highlight shoulder: 256x1 RGB8 (R/G/B columns = the three
  // baked per-channel roll-off curves, u in [0,1] -> 0..4 stops above white). Same shape/upload
  // convention as setCurveTex above but RGB (not RGBA) since the source .bin is tightly packed
  // 256*3 bytes — UNPACK_ALIGNMENT must drop to 1 or the last row of a non-4-multiple width
  // upload reads garbage/throws (256*3=768 is div-by-4 actually, but keep this defensive since a
  // future stock could bake a non-256 width). Stored on this.txs.stockShoulder (generic bucket)
  // so the existing binding fallback (`this.txs[name]`) picks it up with no new special-case.
  setStockShoulderTex(d){const gl=this.gl;this._stockShoulderSnapshot=new Uint8Array(d);if(!this.txs.stockShoulder)this.txs.stockShoulder=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,this.txs.stockShoulder);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,256,1,0,gl.RGB,gl.UNSIGNED_BYTE,d);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,4);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);}
  // Painted/sky raster masks: up to 8 packed one-per-channel (slot i -> channel i) into TWO
  // RGBA textures (slots 0-3 -> maskTex, slots 4-7 -> maskTex2), authored in JS at a fixed
  // resolution (mskTexDims) independent of image size. FLIP_Y to match imgTx's convention so it
  // samples correctly in the same global uv (uvOffL/uvScaleL) the analytic radial/linear masks
  // already use.
  setMaskTex(data,w,h){const gl=this.gl;if(!this.maskTx)this.maskTx=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,this.maskTx);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,data);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);}
  setMaskTex2(data,w,h){const gl=this.gl;if(!this.maskTx2)this.maskTx2=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,this.maskTx2);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,data);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);}
  // ROADMAP R7 — one single-channel relative-depth map per photo (0=far,255=near — see
  // vendor/depth/README.md), consumed by BOTH the Depth Range mask gate (colRangeWeight's sibling
  // in the lut pass) and the depth-blur compositor (progs.dof) above. Uploaded ONCE per photo
  // (like setMaskTex), never recomputed per mask/per frame — the same "compute once, reuse many"
  // rule CLAUDE.md §5b's `srcV` uniform already follows. R8 (single channel) keeps this a quarter
  // the bytes of an RGBA upload for the same resolution.
  setDepthTex(data,w,h,sourceIdentity=data){const gl=this.gl;const snapshot={data:new Uint8Array(data),w,h,identity:sourceIdentity,version:(this._depthMapVersion||0)+1};this._depthMapVersion=snapshot.version;this._depthSnapshot=snapshot;this._depthSourceIdentity=sourceIdentity;this._mskDepthCoverageCache=null;if(!this.depthTx)this.depthTx=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,this.depthTx);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,w,h,0,gl.RED,gl.UNSIGNED_BYTE,data);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    this.hasDepthTx=true;}
  // CHR-289: per-photo Retinex illumination map (R16F, d = log illumination - log anchor), uploaded once per
  // photo/geometry like the depth map; strengths are uniforms, so slider moves never re-upload it.
  setDrcTex(d,w,h,identity=d){const gl=this.gl;this._drcSnapshot={d:new Float32Array(d),w,h,identity};this._drcIdentity=identity;if(!this.drcTx)this.drcTx=gl.createTexture();
    this.drcTx.__v=(this.drcTx.__v||0)+1;
    gl.bindTexture(gl.TEXTURE_2D,this.drcTx);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.R16F,w,h,0,gl.RED,gl.FLOAT,d);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);}
  clearDrcTex(){if(this.drcTx){this.gl.deleteTexture(this.drcTx);this.drcTx=null;}this._drcSnapshot=null;this._drcIdentity=null;}
  clearDepthTex(){if(this.depthTx){this.gl.deleteTexture(this.depthTx);this.depthTx=null;}this._depthSnapshot=null;this._depthSourceIdentity=null;this._depthMapVersion=(this._depthMapVersion||0)+1;this._mskDepthCoverageCache=null;this.hasDepthTx=false;}
  resetTextureSnapshotFrom(source){
    if(source._lutSnapshot)this.setLUT(source._lutSnapshot);
    else{if(this.lutTx)this.gl.deleteTexture(this.lutTx);this.lutTx=null;this._ensureLutTx();this._lutSnapshot=null;}
    this.setPrintLUT(source._printLutSnapshot);
    if(source._hslSnapshot)this.setHslLUT(source._hslSnapshot);
    else{if(this.hslTx)this.gl.deleteTexture(this.hslTx);this.hslTx=null;this._hslSnapshot=null;}
    if(source._pcSelSnapshot)this.setPcSelLUT(source._pcSelSnapshot);
    else{if(this.pcSelTx)this.gl.deleteTexture(this.pcSelTx);this.pcSelTx=null;this._pcSelSnapshot=null;}
    if(source._curveSnapshot)this.setCurveTex(source._curveSnapshot);
    else{if(this.curveTx)this.gl.deleteTexture(this.curveTx);this.curveTx=null;this._curveSnapshot=null;}
    if(source._stockShoulderSnapshot)this.setStockShoulderTex(source._stockShoulderSnapshot);
    else{if(this.txs.stockShoulder)this.gl.deleteTexture(this.txs.stockShoulder);this.txs.stockShoulder=null;this._stockShoulderSnapshot=null;}
    this.clearDepthTex();
    if(source._drcSnapshot){const q=source._drcSnapshot;this.setDrcTex(q.d,q.w,q.h,q.identity);}else this.clearDrcTex();
  }
  _pass(prog,fb,uniforms,bindings,vp){
    const gl=this.gl;gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.viewport(0,0,vp?vp[0]:this.w,vp?vp[1]:this.h);gl.useProgram(prog);
    bindings.forEach(([unit,name,is3d])=>{gl.activeTexture(gl.TEXTURE0+unit);if(is3d){gl.bindTexture(gl.TEXTURE_3D,name==='hsl'?(this.hslTx||this.lutTx):name==='pcSel'?(this.pcSelTx||this.lutTx):this.lutTx)}else if(name==='img'){gl.bindTexture(gl.TEXTURE_2D,this.imgTx)}else if(name==='curve'){gl.bindTexture(gl.TEXTURE_2D,this.curveTx||this.imgTx)}else if(name==='maskTex'){gl.bindTexture(gl.TEXTURE_2D,this.maskTx||this.imgTx)}else if(name==='maskTex2'){gl.bindTexture(gl.TEXTURE_2D,this.maskTx2||this.imgTx)}else if(name==='stockShoulder'){gl.bindTexture(gl.TEXTURE_2D,this.txs.stockShoulder||this.imgTx)}else if(name==='depthTx'){gl.bindTexture(gl.TEXTURE_2D,this.depthTx||this.imgTx)}else if(name==='drcTx'){gl.bindTexture(gl.TEXTURE_2D,this.drcTx||this.imgTx)}else if(name==='mskCrv'){gl.bindTexture(gl.TEXTURE_2D,this.mskCrvTx||this.imgTx)}else{gl.bindTexture(gl.TEXTURE_2D,this.txs[name])}});
    // CRITICAL: sampler uniforms need uniform1i (texture-unit index); ALL other scalars
    // are `uniform float` in GLSL and MUST use uniform1f — even when the value is an
    // integer like mode=1 or norm=0. The old code keyed off Number.isInteger(v), which
    // wrongly set float uniforms (mode/useLut/thr/norm) with uniform1i → INVALID_OPERATION,
    // leaving them stuck at 0. That silently broke mode switching (bloom/outer halation
    // never ran) and LUT toggling. Distinguish by sampler-name instead.
    const SAMPLERS={img:1,lut3:1,base:1,hGlow:1,bGlow:1,curveTex:1,hslLut:1,pcSelLut:1,maskTex:1,maskTex2:1,mskCrvTex:1,skinLum:1,skinCol:1,stockShoulderTex:1,drcMap:1,obs:1,est:1,reblur:1,depthTx:1};
    Object.entries(uniforms).forEach(([k,v])=>{
    const loc = gl.getUniformLocation(prog,k);

    if (v instanceof Float32Array) {
        if(k==='mskTopo[0]')gl.uniform1fv(loc,v); // scalar dependency-order array; other packed masks are vec4 arrays
        else gl.uniform4fv(loc, v);          // vec4 uniform arrays (local-adjust masks)
    } else if (Array.isArray(v)) {
        if (v.length === 2) gl.uniform2f(loc, v[0], v[1]);
        else if (v.length === 3) gl.uniform3f(loc, v[0], v[1], v[2]);
        else if (v.length === 9) gl.uniformMatrix3fv(loc, false, v); // srcUvXf (video geometry)
    } else if (SAMPLERS[k]) {
        gl.uniform1i(loc, v);
    } else {
        gl.uniform1f(loc, v);
    }
});   // <-- this was lost

gl.bindBuffer(gl.ARRAY_BUFFER,this.qb);
const al=gl.getAttribLocation(prog,'a');
gl.enableVertexAttribArray(al);
gl.vertexAttribPointer(al,2,gl.FLOAT,false,0,0);
gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  }
  // opts.glowScale (gs): downsample factor for the halation/bloom blur buffers (1 = full,
  //   2 = half-res glow → ~4× less scratch memory, visually identical).
  // opts.scOverride: force the sigma-scale (=fullImageWidth/REF) — used by the tiled path so
  //   a tile blurs with the WHOLE image's radius, not the tile's.
  // opts.uvOff/uvScale: map this render's local uv → global image uv (grain continuity for tiles).
  // opts.srcGeo (video only, from FXR.geomUvXf): the clip's geometry is applied by the lut pass as a source-uv transform, and the
  // logical image size (texSize, sharpen radii...) becomes the geometry output size, as it was when applyGeomTo ran on a 2D canvas.
  render(P,w,h,opts){this._rc=(this._rc||0)+1;const gl=this.gl;const gs=(opts&&opts.glowScale)||1;
    const srcGeo=(opts&&opts.srcGeo)||null;
    if(this.imgTx&&this.imgTx===this.vidTx&&this._vidBase){this.imgW=srcGeo?srcGeo.w:this._vidBase.w;this.imgH=srcGeo?srcGeo.h:this._vidBase.h;}
    // ROADMAP.md R1: the scene-referred tonemap needs the SAME float intermediate video already
    // uses (opts.hdrIntermediate) — OR'd in here rather than requiring every still call site to
    // remember to pass it, since "tonemap is on" already implies "float FBOs are needed" by
    // construction. P.tonemap is false by default everywhere, so this is a no-op for every
    // existing call site (identical to `opts&&opts.hdrIntermediate` alone).
    // this.usingSceneLinear (set by setImage, ROADMAP.md R1): a RAW with real measured headroom
    // forces the float chain + shoulder on its own — the manual P.tonemap flag stays available
    // for testing/demo purposes independent of real source data.
    const tonemapOn=P.tonemap||this.usingSceneLinear;
    // 3.1.5 fix: the gamut-warning overlay reads the `lut` FBO after basicAdjust/curves/masks —
    // if that FBO is 8-bit those stages' clipping is already GPU-clamped before the check ever
    // runs, so the toggle could never catch anything but post-lut clipping. Force the float
    // intermediate whenever gamutWarn is requested; _initBufs still falls back to RGBA8 on
    // hardware without EXT_color_buffer_float, so this is a silent no-op there, not a crash.
    const lns0=P.lens||{},nr0=P.nr||{},dc0=P.deconv||{},db0=P.depthBlur||{},ts0=P.tiltShift||{};
    const masks0=P.masks||[],anyGate0=masks0.some(m=>m.crOn&&m.crSamples&&m.crSamples.length);
    this._initBufs(w,h,gs,(opts&&(opts.hdrIntermediate||opts.gamutWarn))||tonemapOn,{
      lens:!!(lns0.dist||lns0.vig||lns0.ca||lns0.defringe||lns0.pv||lns0.ph||lns0.rot||lns0.asp||lns0.ox||lns0.oy||(lns0.scale!=null&&lns0.scale!==1)),
      nr:!!(nr0.luma>0||nr0.color>0||nr0.hlDesat>0),
      deconv:!!(dc0.amount>0),
      dof:!!((db0&&db0.enabled)||(ts0&&ts0.enabled)),
      glow:!!((P.halation&&P.halation.enabled)||(P.bloom&&P.bloom.enabled)||P.debug),
      offscreen:!!(opts&&opts.outFb),
      skinGate:anyGate0,
      skinLum:anyGate0&&masks0.some(m=>m.crOn&&m.uL),
    });
    const w2=this.w2,h2=this.h2;
    const iw2=1/w2,ih2=1/h2;          // texel step in the REDUCED-res glow buffers
    // ── CALIBRATED CONSTANTS (measured from Dehancer targets, ref width 2400px) ──
    // Halation v6: channel-split σ_R=6.14 σ_G=2.62 σ_B=1.0 px; gain_R=6.89 gain_G=0.109 @amount70
    // Bloom v6:    source-coloured; σ=12.42 gain=0.111 @amount40
    const C=FXR.CAL;
    const REF=C.refWidth, sc=(opts&&opts.scOverride)||(w/REF);
    // Preview only: emulate the export's kernel truncation at this render's scale (see the blur passes). opts.truncRefW = the
    // width the export will render at; the tap cap shrinks by sc / (truncRefW/REF) (per reduced-res texel: / gs). 0 = no emulation.
    const capK=(opts&&opts.truncRefW>0)?Math.max(0.02,sc/(opts.truncRefW/REF)/gs):0; // >=1 => the shader's plain 64-tap cap
    const H=C.halation, B=C.bloom;
    // sliders: Amount scales gain; Radius scales sigma; (bloom) Threshold sets thr.
    const dbg=P.debug||0;
    const hOn=P.halation.enabled||dbg>0, bOn=P.bloom.enabled||dbg>0;
    // No-remjet film (no anti-halation backing) halates much more strongly AND shows a bright
    // yellow edge band (boosted green) fading to orange/red — PER-CHANNEL calibration in
    // FXR.CAL.halation.noRemjet (see tools/calib/optimize_noremjet.py). "Extreme" multiplies the
    // no-remjet gains further (≈×5–6 of standard) for a stylised look; it implies no-remjet.
    const wantNR=!!(P.halation.noRemjet||P.halation.extreme);
    const NR=(wantNR&&H.noRemjet)?H.noRemjet:null;
    const ext=(P.halation.extreme&&H.extremeScale)?H.extremeScale:1;
    const amtH=hOn?(P.halation.amount/H.defAmount):0;
    const bGain=bOn?B.gain*(P.bloom.amount/B.defAmount):0;
    const halWhite=!!P.halation.white;   // neutral/white glow (B&W photos) instead of warm film glow
    // per-channel gains (at amount=defAmount): no-remjet overrides R/G/B; ext scales up.
    const gainR=(NR?NR.gainR:H.gainR)*ext, gainG=(NR?NR.gainG:H.gainG)*ext, gainB=(NR?(NR.gainB||0):H.gainB)*ext;
    // Halation: radius slider scales σ_R; σ_G,σ_B track the calibrated ratio. No-remjet widens
    // each channel by its own scale (σ_G scale vs σ_R sets the yellow-band width).
    const sSR=NR?NR.sigmaScaleR:1, sSG=NR?NR.sigmaScaleG:1;
    const hSigR=Math.max(0.5,(P.halation.radius||H.sigmaR)*sSR*sc);
    // White mode: equalise the per-channel blur so the glow is neutral grey (no red fringe).
    const hSigG=halWhite?hSigR:Math.max(0.3,hSigR*(H.sigmaG/H.sigmaR)*(sSG/sSR));
    const hSigB=halWhite?hSigR:Math.max(0.2,hSigR*(H.sigmaB/H.sigmaR));
    const bSig=Math.max(0.5, (P.bloom.radius? P.bloom.radius : B.sigma)*sc);
    const bThr=(P.bloom.threshold!=null)?P.bloom.threshold:B.thr;
    // Glow runs in the reduced buffers: each reduced texel spans `gs` full-res pixels, so the
    // blur sigma must be divided by gs to keep the SAME spatial spread (and it costs fewer taps).
    const RG=[w2,h2]; // reduced viewport for every emit/blur pass
    const hSigR2=Math.max(0.4,hSigR/gs),hSigG2=Math.max(0.3,hSigG/gs),hSigB2=Math.max(0.2,hSigB/gs),bSig2=Math.max(0.4,bSig/gs);

    // Pass 1: LUT grade + basic adjustments -> lut (sRGB), FULL resolution (the export base)
    const A=P.adjust||{};
    // Local-adjust masks: pack up to 4 masks into vec4 uniform arrays; global-uv mapped via
    // uvOffL/uvScaleL (same opts mapping the comp pass uses) so tiles/loupe place them identically.
    const allMasks=P.masks||[];_mskEnsureIds(allMasks);
    const MK=allMasks.length?allMasks.slice(0,MSK_MAX):[];
    // Mask groups: a component applies no adjustment of its own; the group's last slot applies the
    // root's adjustments to the combined shape (see _mskGroups).
    const MKG=_mskGroups(MK),MSK_NOADJ={};
    if(MK.length)this.setMaskCurves(MK.map((m,i)=>MKG.adj[i]>=0?MK[MKG.adj[i]]:MSK_NOADJ));
    const mskRef=this._maskReferenceSize,md=mskTexDims(this===FX?undefined:(mskRef&&mskRef.w||this.imgW),this===FX?undefined:(mskRef&&mskRef.h||this.imgH));
    // Preserve the native GPU depth comparison as the exact zero-refinement baseline.
    // Build a derived raster only when Feather/Edge actually modifies that selection.
    const depthMaskSources=MK.map(m=>((Number(m.refineFeather)||0)||(Number(m.refineEdge)||0))?mskDepthCoverageSource(this,m,md.w,md.h):null);
    // These uniform-staging arrays are allocated ONCE per renderer and zero-filled per
    // frame, not reallocated. render() is the hottest function in the app (every preview tick,
    // every export tile), and eleven fresh typed arrays per call was pure allocator churn for
    // buffers whose size never changes.
    const U=this._mskU||(this._mskU={
      mA:new Float32Array(32),mB:new Float32Array(32),mC:new Float32Array(32),mD:new Float32Array(32),
      mE:new Float32Array(32),mF:new Float32Array(32),mG:new Float32Array(32),mH:new Float32Array(32),
      mI:new Float32Array(32),
      mS:new Float32Array(128),  // colour-gate samples: 8 masks x 8 samples x (h,s) = 32 vec4
      mJ:new Float32Array(32),   // per-mask detail: x = Texture
      mK:new Float32Array(32),   // per-mask detail: x = Noise Reduction (bilateral) strength 0..1
      mL:new Float32Array(32),   // per-mask local Sharpen amount, identity at zero
      mO:new Float32Array(32),   // x = resolved operand slot, y = valid graph node
      mTopo:new Float32Array(8), // dependency-first order; adjustments still apply in user list order
      mDep:new Float32Array(32)});// ROADMAP R7: x = Depth Range gate on/off, y = depLo, z = depHi
    const mA=U.mA,mB=U.mB,mC=U.mC,mD=U.mD,mE=U.mE,mF=U.mF,mG=U.mG,mH=U.mH,mI=U.mI,mS=U.mS,mJ=U.mJ,mK=U.mK,mL=U.mL,mO=U.mO,mTopo=U.mTopo,mDep=U.mDep;
    // ⚠️ MUST clear: the packing loop below only writes slots for masks that EXIST, so a stale
    // value from a previous frame with more masks would otherwise linger in an unused slot.
    mA.fill(0);mB.fill(0);mC.fill(0);mD.fill(0);mE.fill(0);mF.fill(0);mG.fill(0);mH.fill(0);mI.fill(0);mS.fill(0);mJ.fill(0);mK.fill(0);mL.fill(0);mO.fill(0);mTopo.fill(-1);mDep.fill(0);
    const composePlan=_mskCompositionPlan(MK);
    composePlan.order.forEach((slot,rank)=>{mTopo[rank]=slot;});
    const _grpRestore=_mskGrpOffApply(MK);
    try{MK.forEach((m,i)=>{const o=i*4,ai=MKG.adj[i],a=ai>=0?MK[ai]:MSK_NOADJ;
      if(m.type==='brush'){mB[o+3]=1;}                                              // raster (painted/sky) mask — mA unused
      else if(m.type==='none'){mB[o]=2;if(depthMaskSources[i])mB[o+3]=1;} // shapeless range mask; depth source is rasterized when ready
      else if(m.type==='linear'){mA[o]=m.x0;mA[o+1]=m.y0;mA[o+2]=m.x1;mA[o+3]=m.y1;mB[o]=1;}
      else{mA[o]=m.cx;mA[o+1]=m.cy;mA[o+2]=m.rx;mA[o+3]=m.ry;mB[o]=0;}
      mB[o+1]=m.feather!=null?m.feather:0.5;mB[o+2]=m.invert?1:0;
      mC[o]=a.exp||0;mC[o+1]=a.con||0;mC[o+2]=a.temp||0;mC[o+3]=a.sat||0;
      mD[o]=m.lumLo!=null?m.lumLo:0;mD[o+1]=m.lumHi!=null?m.lumHi:1;
      mD[o+2]=a.hi||0;mD[o+3]=a.sh||0;
      // ROADMAP R7 — Depth Range gate, same on/off + floor/ceiling shape as the luminance gate
      // just above. depOn stays false (mDep[o]=0) for every mask created before this feature and
      // for every mask that never turned it on, so this is a pure no-op for them.
      mDep[o]=m.depOn&&!depthMaskSources[i]?1:0;mDep[o+1]=m.depLo!=null?m.depLo:0;mDep[o+2]=m.depHi!=null?m.depHi:1;
      mDep[o+3]=a.vibrance||0; // local Vibrance: signed normalized saturation-aware adjustment
      const op=m.compositionMigrated?m.composeOp:(m.composeOp||(m.intersect?'intersect':m.subtract?'subtract':''));
      const operand=op?MK.findIndex(x=>x.id===m.operandId):-1;
      // 4 = group component subtract: the running group result minus this shape (Lightroom order).
      // 5 = a hidden (muted) group component: passes the group result through unchanged.
      mE[o]=MKG.shared[i]&&m.muted?5:op==='add'?3:op==='intersect'?2:op==='subtract'?(MKG.shared[i]?4:1):0;
      mO[o]=operand>=0?operand:-1;mO[o+1]=composePlan.valid[i]&&!mskIsEmptyColorRange(m)?1:0; // an unpicked Colour Range selects nothing (Lightroom)mO[o+2]=(m.type==='radial'||m.type==='linear')&&m.ar>0?m.ar:0;
      mE[o+1]=a.tint||0;mE[o+2]=a.hue||0;
      // Amount, default 1 => identity for masks saved before it existed. Muting rides the same
      // slot (amount 0) rather than dropping the mask from the array, because removing it would
      // renumber shader slots and force every stored operand ID to resolve again.
      // Solo (UI-only, never persisted — see mskSolo) rides the same slot: every non-eraser mask
      // except the soloed one is zeroed, exactly like mute, so isolating a mask's contribution
      // costs nothing new in the shader.
      const soloedOut=(typeof mskSolo!=='undefined'&&mskSolo!=null&&MKG.root[i]!==(MKG.root[mskSolo]>=0?MKG.root[mskSolo]:mskSolo)&&!m.isExclude);
      const hiddenAll=!!(opts&&opts.previewOnly===MSK_PREVIEW_RENDER_TOKEN&&opts.hideMasks); // eye icon: preview-only, never in an export
      mE[o+3]=(ai<0||a.muted||soloedOut||hiddenAll)?0:(a.amount!=null?a.amount:100)/100; // a = the group root: muting it mutes the group
      mF[o]=a.colHue||0;mF[o+1]=a.colAmt||0;mF[o+2]=m.rot||0;mF[o+3]=a.colSat!=null?a.colSat:0.65;
      mJ[o]=(a.tex||0)/100;   // Texture: -1..1 gain on the source high-pass
      mJ[o+1]=m.isExclude?1:0;// eraser: subtracted from every other mask, applies nothing itself
      // 0..1 strength of the one-way clamp (was a hard boolean) — see tanOneWayAmt's doc comment.
      mJ[o+2]=(a.tanOneWayAmt!=null?a.tanOneWayAmt:(a.tanOneWay?100:0))/100;
      mJ[o+3]=(a.clarity||0)/100;  // Clarity: -1..1 gain on the WIDE source high-pass (see srcHPW)
      mK[o]=(a.nr||0)/100;    // Noise Reduction: 0..1 unipolar mix toward the bilateral-filtered source
      mK[o+1]=a.wh||0;        // Whites: signed -1..1, identity for legacy masks
      mK[o+2]=a.bl||0;        // Blacks: signed -1..1, identity for legacy masks
      mK[o+3]=a.dehaze||0;    // Dehaze: signed -1..1, identity for legacy masks
      mL[o]=(a.sharp||0)/100; // Sharpen: -1..1 signed local edge gain
      mL[o+1]=(a.sharpMask||0)/100; // Sharpen Mask: 0..1 smooth-area protection, identity when absent
      mL[o+2]=(a.crv&&a.crv.length>1)?1:0; // per-mask tone curve present
      // Colour-range gate + skin uniformity. The TARGET (where gated pixels move to) is resolved
      // on the CPU by mskSkinTarget() — it folds the target mode (match-pick / MST swatch /
      // custom colour) and the Tan sliders into one hsv triple, so the shader stays dumb.
      const CS=(m.crOn&&m.crSamples)?m.crSamples.slice(0,CR_MAX_SAMPLES):[];
      mG[o]=CS.length;mG[o+3]=(m.crRange!=null?m.crRange:35)/100;
      // Chroma range defaults to following the hue range (crRangeC null) so an untouched mask
      // behaves exactly as it did with one shared slider; setting it independently narrows/widens
      // ONLY the colour-purity axis, e.g. to exclude wood/sand without also shrinking valid skin
      // hue variation.
      mG[o+1]=(m.crRangeC!=null?m.crRangeC:(m.crRange!=null?m.crRange:35))/100;
      // Two samples per vec4, 4 vec4 per mask (16 floats/mask): mskCS[i*4]=(h0,s0,h1,s1), etc.
      CS.forEach((p,k)=>{const q=i*16+k*2;mS[q]=p.h||0;mS[q+1]=p.s||0;});
      mH[o]=(a.uH||0)/100;mH[o+1]=(a.uS||0)/100;mH[o+2]=(a.uL||0)/100;
      mH[o+3]=(a.preserve!=null?a.preserve:70)/100;
      const tgt=mskSkinTarget(ai>=0?a:m);
      mI[o]=tgt.h;mI[o+1]=tgt.s;mI[o+2]=tgt.v;
      // srcV: mean value of the gated pixels, measured ONCE in JS (mskMeasureSrcV) and passed in.
      // Must be identical for preview, loupe and every export tile — re-measuring per tile would
      // make each tile converge to a different level and show as blocks.
      mI[o+3]=(ai>=0?a:m).srcV!=null?(ai>=0?a:m).srcV:tgt.v;});}finally{_grpRestore();}
    if(MK.some(m=>m.type==='brush'||(m.origin==='depth'&&m.depOn)))mskBuildTex(this,MK);
    const uvOffL=(opts&&opts.uvOff)||[0,0],uvScaleL=(opts&&opts.uvScale)||[1,1];
    // LENS CORRECTION: runs FIRST on the raw source into fbs.lens (manual distortion/vignette/
    // CA — see the lens shader). Chain: img -> [lens] -> [nr] -> lut, each stage conditionally
    // skipped (reading straight from the previous stage's output name) so the default
    // no-correction path never touches these buffers.
    const lnsP=P.lens, lnsOn=!!(lnsP&&(lnsP.dist||lnsP.vig||lnsP.ca||lnsP.defringe||lnsP.pv||lnsP.ph||lnsP.rot||lnsP.asp||lnsP.ox||lnsP.oy||(lnsP.scale!=null&&lnsP.scale!==1)));
    if(lnsOn){
      this._stagePass('lens',
        {img:0,lnsDist:lnsP.dist||0,lnsVig:lnsP.vig||0,lnsCA:lnsP.ca||0,lnsDefr:lnsP.defringe||0,
         lnsPV:lnsP.pv||0,lnsPH:lnsP.ph||0,lnsRot:lnsP.rot||0,lnsScale:lnsP.scale!=null?lnsP.scale:1,lnsAsp:lnsP.asp||0,lnsOff:[lnsP.ox||0,lnsP.oy||0],
         texSize:[1/this.imgW,1/this.imgH],
         aspect:this.imgW>=this.imgH?[1,this.imgH/this.imgW]:[this.imgW/this.imgH,1]},[[0,'img',false]],'img',opts);
    }
    const srcAfterLens=lnsOn?'lens':'img';
    // NOISE REDUCTION: denoise into fbs.nr, then the lut pass samples that instead of imgTx.
    // Runs at render resolution (so on export tiles it is full-res/tile-res and correct; the
    // preview is approximate, same as sharpen/grain — the 1:1 loupe is true).
    const nrP=P.nr, nrOn=!!(nrP&&(nrP.luma>0||nrP.color>0||nrP.hlDesat>0));
    if(nrOn){
      // Wider + genuinely stronger than v1: step scales 1x(off)→4x(full amount) instead of
      // 0.75x→1.5x, and the Gaussian sigma (nrChromaSig, in the shader) now tracks the step
      // directly so a bigger step is a wider blur, not just sparser taps of the same size.
      const nrChromaStep=Math.max(1,sc)*(1.0+nrP.color*3.0);
      const nrChromaSig=nrChromaStep*1.2;
      this._stagePass('nr',
        {img:0,nrLuma:nrP.luma,nrColor:nrP.color,nrDetail:nrP.detail!=null?nrP.detail:0.5,nrContrast:nrP.contrast||0,
         nrColorDetail:nrP.colorDetail||0,nrColorSmooth:nrP.colorSmooth||0,
         nrScale:sc,nrChromaStep,nrChromaSig,nrHlDesat:nrP.hlDesat||0,
         texSize:[1/this.imgW,1/this.imgH]},[[0,srcAfterLens,false]],srcAfterLens,opts);
    }
    let lutSrc=nrOn?'nr':srcAfterLens;
    // ROADMAP.md R6 — DECONVOLUTION SHARPENING. Runs on the same "source so far" (post lens/NR,
    // pre-LUT) stage as noise reduction, right before the lut pass consumes it — see the
    // progs.deconvUpdate/deconvMix comment above for the algorithm. Zero-cost when amount<=0:
    // the whole block (and its 3*2+1 extra draw calls) is skipped and lutSrc is left untouched,
    // which is what keeps every export golden byte-identical by construction, not just by a
    // no-op blend.
    const dcP=P.deconv,dcAmt=(dcP&&dcP.amount)||0;
    if(dcAmt>0){
      // Radius is specified in reference-image (REF-width) pixels, same convention as the
      // halation sigmas, so it scales correctly across preview/export/tile resolutions.
      const dcSigma=Math.max(0.4,Math.min(8,(dcP.radius!=null?dcP.radius:1.5)))*sc;
      const dcIters=3;                    // real-time budget — see the Node validation
      const dcDampT=0.06,dcMaxStep=0.35;  // damped-RL constants, tuned in the Node validation
      let curEst=lutSrc;                  // RL est_0 = the observed image itself
      const names=['dcEstA','dcEstB'];
      for(let it=0;it<dcIters;it++){
        this._pass(this.progs.blur,this.fbs.dcBlurH,{img:0,dir:[1/this.w,0],sig:dcSigma},[[0,curEst,false]]);
        this._pass(this.progs.blur,this.fbs.dcBlurV,{img:0,dir:[0,1/this.h],sig:dcSigma},[[0,'dcBlurH',false]]);
        const outName=names[it%2];
        this._pass(this.progs.deconvUpdate,this.fbs[outName],{obs:0,est:1,reblur:2,dampT:dcDampT,maxStep:dcMaxStep},
          [[0,lutSrc,false],[1,curEst,false],[2,'dcBlurV',false]]);
        curEst=outName;
      }
      this._pass(this.progs.deconvMix,this.fbs.deconvOut,{obs:0,est:1,amount:Math.min(1,dcAmt)},[[0,lutSrc,false],[1,curEst,false]]);
      lutSrc='deconvOut';
    }
    // SKIN FREQUENCY SEPARATION — build a quarter-res, heavily blurred luminance of this render's
    // own source, BEFORE the lut pass that consumes it. Only when a mask actually uses lightness
    // uniformity, so the default path pays nothing. Sigma is a fixed fraction of the FULL image
    // width (scOverride carries that through for tiles and the loupe, exactly as the halation
    // sigmas do), which is what keeps the low-frequency estimate identical at every render size.
    const anyGate=MK.some(m=>m.crOn&&m.crSamples&&m.crSamples.length);
    const skinLumOn=anyGate&&MK.some(m=>m.crOn&&m.uL);
    const RQ=[this.w4,this.h4];
    if(anyGate){
      // Box pass: 4x4-averaged colour + its luminance. Cheap (quarter res) and it is what makes the
      // gate robust to per-pixel chroma noise in rock and foliage.
      this._pass(this.progs.lumdown,this.fbs.skbox,{img:0,texSize:[1/this.imgW,1/this.imgH]},[[0,lutSrc,false]],RQ);
    }
    if(skinLumOn){
      const sigQ=Math.max(1.5,Math.min(24,FXR.CAL.skinBlurFrac*REF*sc/4));  // /4 = the quarter-res buffer
      this._pass(this.progs.blur,this.fbs.sklo_b,{img:0,dir:[1/this.w4,0],sig:sigQ},[[0,'skbox',false]],RQ);
      this._pass(this.progs.blur,this.fbs.sklo_a,{img:0,dir:[0,1/this.h4],sig:sigQ},[[0,'sklo_b',false]],RQ);
    }
    // ROADMAP.md R4 — native film-stock shoulder. Only wanted when tonemapStyle==2 ('Film
    // stock (native)') AND the active look is one of the 16 baked spektra_* keys; otherwise
    // this whole path is inert (useShoulderNow stays 0) and falls back to whatever tonemapStyle
    // the comp-pass branch already applies (BT.2390 default) — the sel-tonemap UI's own
    // fallback-to-BT.2390 behaviour lives here, not as a shader branch, so the shader never has
    // to guard against a missing/stale texture.
    const shoulderRawKey=(P.lutKey||'').replace(/^p:/,'');
    const shoulderWanted=P.tonemapStyle===2&&SPEKTRA_SHOULDER_KEYS.has(shoulderRawKey);
    const useShoulderNow=shoulderWanted&&this._shoulderKey===shoulderRawKey;
    if(shoulderWanted&&this._shoulderKey!==shoulderRawKey&&this._shoulderPending!==shoulderRawKey){
      this._shoulderPending=shoulderRawKey;
      stockShoulderBytes(shoulderRawKey).then(b=>{
        if(this._shoulderPending!==shoulderRawKey)return; // superseded by a newer selection
        this._shoulderPending=null;
        if(b){this.setStockShoulderTex(b);this._shoulderKey=shoulderRawKey;
          if(typeof renderPreview==='function')renderPreview();}
      }).catch(()=>{if(this._shoulderPending===shoulderRawKey)this._shoulderPending=null;});
    }
    const lutU={img:0,lut3:1,useLut:P.lut?1:0,lutMix:(P.lutMix!=null?P.lutMix:1),useVlog:P.input==='vlog'?1:0,useTonemap:tonemapOn?1:0,
      useHlg:P.hlg&&P.hlg.enabled?1:0,
      hlgLw:(P.hlg&&P.hlg.lw!=null)?P.hlg.lw:400.0,
      srcUvXf:srcGeo?srcGeo.m:FXR.GEO_IDENT,srcFlipY:(P.video&&P.video.flipY)?1:0,srcXf:FXR.rotXf((P.video&&P.video.rotation)||0),
      vidWeave:(P.filmMotion&&P.filmMotion.weave)||[0,0],
      vidBreath:(P.filmMotion&&P.filmMotion.breath!=null)?P.filmMotion.breath:1.0,
      curveTex:2,useCurve:(P.curves&&this.curveTx)?1:0,
      hslLut:3,useHsl:(P.hsl&&this.hslTx)?1:0,
      // CHR-259: Point Colour selection view — preview token only, so export/tile renders never show it.
      pcSelLut:11,pcShowSel:(opts&&opts.previewOnly===MSK_PREVIEW_RENDER_TOKEN&&opts.showPcSel&&this.pcSelTx)?1:0,
      useCDL:P.cdl?1:0,cdlSlope:(P.cdlSOP||{slope:[1,1,1]}).slope,cdlOffset:(P.cdlSOP||{offset:[0,0,0]}).offset,cdlPower:(P.cdlSOP||{power:[1,1,1]}).power,
      maskTex:4,maskTex2:7,mskCrvTex:10,
      stockShoulderTex:8,useStockShoulder:useShoulderNow?1:0,
      mskN:MK.length,'mskA[0]':mA,'mskB[0]':mB,'mskC[0]':mC,'mskD[0]':mD,'mskE[0]':mE,'mskF[0]':mF,'mskO[0]':mO,'mskTopo[0]':mTopo,
      'mskG[0]':mG,'mskH[0]':mH,'mskI[0]':mI,'mskCS[0]':mS,'mskJ[0]':mJ,'mskK[0]':mK,'mskL[0]':mL,'mskDep[0]':mDep,
      mskAnyTex:MK.some(m=>m.tex)?1:0,
      mskAnyClarity:MK.some(m=>m.clarity)?1:0,
      mskAnySharp:MK.some(m=>m.sharp)?1:0,
      mskAnySharpMask:MK.some(m=>m.sharp>0&&m.sharpMask)?1:0,
      mskAnyNR:MK.some(m=>m.nr)?1:0,
      skinLum:5,useSkinLum:skinLumOn?1:0,skinCol:6,useSkinCol:anyGate?1:0,
      // ROADMAP R7 — depthTx bound whenever a real map has been uploaded for THIS photo (via
      // FXR.setDepthTex); useDepthTx off means every mask's Depth Range gate is skipped, so a
      // photo with no computed map yet (the common case until a user actually opens the mask
      // panel — see fxEnsureDepthMap) is byte-identical to before this feature existed.
      depthTx:9,useDepthTx:this.depthTx?1:0,
       // Selection display is preview-only. The private token cannot be reconstructed from
       // recipe/snapshot data, so ordinary and export/tile calls always bind the identity path.
       mskShowSel:(opts&&opts.previewOnly===MSK_PREVIEW_RENDER_TOKEN&&opts.showSel!=null)?opts.showSel:-1,
       mskShowSelOp:(opts&&opts.previewOnly===MSK_PREVIEW_RENDER_TOKEN&&opts.showSelOpacity!=null)?opts.showSelOpacity:0.75,
       mskShowSelOutline:(opts&&opts.previewOnly===MSK_PREVIEW_RENDER_TOKEN&&opts.showSelOutline)?1:0,
       mskShowSelMode:(opts&&opts.previewOnly===MSK_PREVIEW_RENDER_TOKEN&&opts.showSelMode!=null)?opts.showSelMode:0,
       mskShowSelColor:(opts&&opts.previewOnly===MSK_PREVIEW_RENDER_TOKEN&&opts.showSelColor)?opts.showSelColor:[1,.15,.15],
       mskShowSharpMask:(opts&&opts.previewOnly===MSK_PREVIEW_RENDER_TOKEN&&opts.showSharpMask!=null)?opts.showSharpMask:-1,
      uvOffL,uvScaleL,
      adjOn:A.enabled?1:0,adjExp:A.exposure||0,adjCon:A.contrast||0,adjHi:A.highlights||0,
      adjSh:A.shadows||0,adjWh:A.whites||0,adjBl:A.blacks||0,adjTemp:A.temp||0,
      // saturation/vibrance moved to the comp pass (applied AFTER the print stage, Dehancer
      // grade-after-print order) — zero them here so they aren't applied twice.
      adjTint:A.tint||0,adjVib:0,adjSat:0,
      adjSharp:A.sharpness||0,adjSharpDetail:(A.sharpDetail==null?0.5:A.sharpDetail),adjSharpRadius:(A.sharpRadius==null?1:A.sharpRadius),adjSharpMask:A.sharpMask||0,adjSharpMaskPreview:_adjSharpMaskPreview?1:0,adjClarity:A.clarity||0,adjSkin:A.skin||0,adjDehaze:A.dehaze||0,adjTexture:A.texture||0,
      drcMap:12,drcOn:(A.enabled&&A.drc&&(A.drc.shadows||A.drc.highlights)&&this.drcTx)?1:0,drcSh:(A.drc&&A.drc.shadows)||0,drcHl:(A.drc&&A.drc.highlights)||0,
      adjWavelet1:(A.wavelet&&A.wavelet.fine)||0,adjWavelet2:(A.wavelet&&A.wavelet.small)||0,
      adjWavelet3:(A.wavelet&&A.wavelet.medium)||0,adjWaveletResidual:(A.wavelet&&A.wavelet.residual)||0,
      ...rtColourUniforms(A.rtColour,A.enabled),
      fnOn:(P.filmNeg&&P.filmNeg.enabled&&P.filmNeg.domain!=='camera-linear16-v1')?1:0,fnOut:P.filmNeg?P.filmNeg.out:0.02,fnBW:(P.filmNeg&&P.filmNeg.bw)?1:0,
      fnRef:P.filmNeg?P.filmNeg.ref:[1,1,1],fnExp:P.filmNeg?P.filmNeg.exp:[1,1,1],
      texSize:[1/this.imgW,1/this.imgH]};
    this._stagePass('lut',lutU,[[0,lutSrc,false],[1,'',true],[2,'curve',false],[3,'hsl',true],[4,'maskTex',false],[5,'sklo_a',false],[6,'skbox',false],[7,'maskTex2',false],[8,'stockShoulder',false],[9,'depthTx',false],[10,'mskCrv',false],[11,'pcSel',true],[12,'drcTx',false]],lutSrc,opts,anyGate);

    // EMISSION IS COMPUTED AT FULL RES only when a glow effect is active, then DOWNSAMPLED into
    // buffers. Computing emit ON a downsampled base (the old gs>1 path) is wrong: the
    // threshold smoothstep is nonlinear, so a 1–2px bright line averaged with its dark
    // neighbours falls below thr and emits NOTHING — fine-line halation vanished on phones
    // (gs=2). emit-then-downsample is linear in the emission, so thin-line energy survives.
    // The downsample is the normalized blur prog with dir=[0,0]: every tap lands on the same
    // uv, weights cancel → an exact bilinear-filtered copy (at gs=1 it's an EXACT copy, so
    // desktop output is byte-identical to before).
    const DS={img:0,dir:[0,0],sig:1};
    const glowOn=hOn||bOn;
    // BLOOM: emit (neutral, lum^power) FULL-res → hemitF (scratch) → downsample → blur (h,v)
    // (mode=1 path ignores powL/kW/kC/aG/bP — pass harmless defaults)
    if(glowOn){
      this._pass(this.progs.src,this.fbs.hemitF,
        {img:0,thr:bThr,knee:B.knee,power:B.power,bluesupp:0.0,mode:1.0,powL:1.0,kW:0.0,kC:0.0,aG:0.0,bP:0.0,powLg:1.0,gA:0.0,gB:1.0},[[0,'lut',false]]);
      this._pass(this.progs.blur,this.fbs.bsrc,DS,[[0,'hemitF',false]],RG);
      // The blur kernels are capped (blur r<=48 taps, blur_hal r<=64), so on a wide image (sigma scales with render width) the
      // EXPORT's glow is a truncated Gaussian: that tighter halo is the look. A smaller render must reproduce the same SHAPE, so
      // capK scales the tap cap by (this render's sigma scale / the export's): see opts.truncRefW. capK=0 => the plain cap (export).
      this._pass(this.progs.blur,this.fbs.bglow_h,{img:0,dir:[iw2,0],sig:bSig2,capScale:capK},[[0,'bsrc',false]],RG);
      this._pass(this.progs.blur,this.fbs.bglow_v,{img:0,dir:[0,ih2],sig:bSig2,capScale:capK},[[0,'bglow_h',false]],RG);
    }

    // HALATION emit (rule-based; powL,kW,kC,aG,bP; bluesupp doubles as bB — see CAL.halation).
    // Full-res into hemitF (kept for the composite's high-pass subtraction, which must be
    // sharp so flat interiors null exactly), then downsampled into hsrc (the wide-blur input).
    // NOTE: this overwrites the bloom emit in hemitF — bloom is done with it by here.
    // No-remjet lowers the luminance curve (powL/powLg) and threshold so dim greys halate too.
    const emPowL=(NR&&NR.powL!=null)?NR.powL:H.powL, emPowLg=(NR&&NR.powLg!=null)?NR.powLg:H.powLg;
    const emitU={img:0,thr:(NR&&NR.thr!=null)?NR.thr:H.thr,knee:H.knee,power:H.power,bluesupp:H.bluesupp,mode:0.0,
      powL:emPowL,kW:H.kW,kC:H.kC,aG:H.aG,bP:H.bP,powLg:emPowLg,gA:H.gA,gB:H.gB};
    if(glowOn){
      this._pass(this.progs.src,this.fbs.hemitF,emitU,[[0,'lut',false]]);   // FULL res
      this._pass(this.progs.blur,this.fbs.hsrc,DS,[[0,'hemitF',false]],RG); // downsampled blur input
      this._pass(this.progs.blur_hal,this.fbs.hglow_h,{img:0,dir:[iw2,0],sigR:hSigR2,sigG:hSigG2,sigB:hSigB2,capScale:capK},[[0,'hsrc',false]],RG);
      this._pass(this.progs.blur_hal,this.fbs.hglow_v,{img:0,dir:[0,ih2],sigR:hSigR2,sigG:hSigG2,sigB:hSigB2,capScale:capK},[[0,'hglow_h',false]],RG);
    }

    // FINAL composite (linear screen) + grain — FULL resolution; samples the reduced glow
    // buffers with LINEAR filtering → free bilinear upscale of the (smooth) glow.
    const outFb=(opts&&opts.outFb!==undefined)?opts.outFb:null;
    const ovp=(opts&&opts.outVp)||[w,h];
    // ROADMAP R7 — depth blur / tilt-shift: OFF by default (P.depthBlur/P.tiltShift both undefined
    // on every existing call site), in which case this is a no-op and comp writes straight to
    // outFb exactly as before — the identity path that keeps every golden byte-exact. When ON,
    // comp instead writes into the full-res `dofSrc` scratch buffer so the blur/composite passes
    // below can run on its output before the FINAL result reaches outFb/ovp.
    const DB=P.depthBlur,TS=P.tiltShift;
    const dofOn=!!((DB&&DB.enabled)||(TS&&TS.enabled));
    gl.bindFramebuffer(gl.FRAMEBUFFER,dofOn?this.fbs.dofSrc:outFb);
    gl.viewport(0,0,dofOn?w:ovp[0],dofOn?h:ovp[1]);
    gl.useProgram(this.progs.comp);
    // hEmit = hsrc (pre-blur scalar emit) — needed for the high-pass glow subtraction.
    [['base','lut'],['hGlow',glowOn?'hglow_v':'lut'],['bGlow',glowOn?'bglow_v':'lut'],['hEmit',glowOn?'hemitF':'lut']].forEach(([u,n],i)=>{
      gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,this.txs[n]);
      gl.uniform1i(gl.getUniformLocation(this.progs.comp,u),i);
    });
    const cp=this.progs.comp,ul=k=>gl.getUniformLocation(cp,k);
    // Print profile: bind the print 3D LUT on its own texture unit (after the 4 2D maps).
    const prOn=!!(P.print&&this.printTx);
    const prMix=prOn?(P.printMix!=null?Math.max(0,Math.min(1,P.printMix)):1):0;
    gl.activeTexture(gl.TEXTURE0+4);gl.bindTexture(gl.TEXTURE_3D,prOn?this.printTx:this.lutTx);
    gl.uniform1i(ul('printLut'),4);gl.uniform1f(ul('usePrint'),prMix);
    gl.uniform1f(ul('useTonemap'),tonemapOn?1:0); // ROADMAP.md R1 — see getFXParams' comment and render()'s tonemapOn
    // ROADMAP.md R2/R4 — 0=BT.2390 (default), 1=AgX, 2=native film-stock shoulder. Was
    // `P.tonemapStyle?1:0` (a boolean coercion) before R4 — harmless while only 0/1 existed, but
    // it would have collapsed R4's 2 down to 1 (AgX) here even though the comp-shader branch
    // above was separately fixed to treat 2 as BT.2390 — pass the numeric value through exactly.
    gl.uniform1f(ul('tonemapStyle'),Number(P.tonemapStyle)||0);
    // White mode: equal gains tuned to the Rec.709 luminance of the warm gain vector, so the
    // neutral glow carries the same visual weight as the warm one at a given Amount.
    const gW=0.2126*gainR+0.7152*gainG+0.0722*gainB; // luminance of the active gain vector
    gl.uniform1f(ul('halR'),(halWhite?gW:gainR)*amtH);
    gl.uniform1f(ul('halG'),(halWhite?gW:gainG)*amtH);
    gl.uniform1f(ul('halB'),(halWhite?gW:gainB)*amtH);
    gl.uniform1f(ul('halWhite'),halWhite?1:0);   // neutral glow: drive all 3 channels from rawH.r
    gl.uniform1f(ul('halProt'),(P.halation.enabled&&P.halation.protect)?P.halation.protect:0);
    gl.uniform1f(ul('halHP'),(NR&&NR.hp!=null)?NR.hp:1.0);   // high-pass strength (no-remjet floods → <1)
    // saturation/vibrance applied here (post-print) instead of in the lut pass — see comp shader.
    gl.uniform1f(ul('adjSat2'),(A.enabled?A.saturation:0)||0);
    gl.uniform1f(ul('adjVib2'),(A.enabled?A.vibrance:0)||0);
    gl.uniform1f(ul('blmA'),bGain);
    // FILM GRAIN (value-noise, per-channel signal-dependent — see FXR.CAL.grain). Film format
    // (8/16/35/65mm) sets clump cell size + strength; Amount = intensity (with headroom past
    // Dehancer's max); Size = fine multiplier on the format's clump size.
    {const G=C.grain,fmt=G.formats[P.grain.format]||G.formats['35mm'];
     const amtNorm=(P.grain.enabled?P.grain.amount/100:0)*G.amountSpan;   // 0..~1.5 (headroom)
     const amtScale=amtNorm>0?Math.pow(amtNorm,G.powA):0;
     const grA=P.grain.enabled?amtScale*fmt.scale:0;
     const sizeMul=(P.grain.size||5)/5;                                   // slider 5 = format-accurate
     // Clump cell = a fixed PIXEL size in the OUTPUT (so it's visible in the preview AND matches
     // Dehancer at export). grFreq = cells across the FULL image = fullOutputW / cellPx. Divide by
     // uvScale so a tile/loupe (which renders a sub-region) keeps the SAME global cell grid.
     const uvSx=(opts&&opts.uvScale)?opts.uvScale[0]:1;
     const cellPx=fmt.cellPx*sizeMul;
     // Preview: the cell grid is defined against the EXPORT width (opts.truncRefW), not this render's, so a Fit preview shows the
     // export's grain (same cell grid, same seed => same pattern) instead of clumps 2.5x coarser/stronger once shrunk to the screen.
     const grFreq=((opts&&opts.truncRefW>0)?opts.truncRefW:(w/uvSx))/Math.max(cellPx,0.5);
     // A render coarser than the export (Fit, or zoomed between Fit and 1:1) point-samples several grain cells per pixel, which keeps
     // their FULL amplitude, while the export viewed at that size averages them — so Fit showed grain ~2.3x stronger than the
     // export does at the same size. Attenuate by (export px per render px)^-0.8 — fitted at two Fit widths (3x: 0.42, 5x: 0.27) so Fit matches a box-downsampled export (test/zoom_effect_parity.mjs).
     const grDown=(opts&&opts.truncRefW>0)?opts.truncRefW/Math.max(1,w/uvSx):1,grAtt=grDown>1?Math.pow(grDown,-((typeof window!=='undefined'&&window.__grAttP!=null)?window.__grAttP:0.8)):1;
     const grChroma=(P.grain&&P.grain.chroma!=null)?Math.max(0,Math.min(1,P.grain.chroma)):1;
     const kMono=0.2126*G.kR+0.7152*G.kG+0.0722*G.kB;
     const kR=kMono+(G.kR-kMono)*grChroma;
     const kG=kMono+(G.kG-kMono)*grChroma;
     const kB=kMono+(G.kB-kMono)*grChroma;
     const grWi=grChroma<=1e-4?0:G.wi*Math.sqrt(grChroma);
     const grWs=Math.sqrt(Math.max(0,1-grWi*grWi));
     gl.uniform1f(ul('grA'),grA*grAtt);
     gl.uniform1f(ul('grFreq'),grFreq);
     gl.uniform3f(ul('grK'),kR,kG,kB);
     gl.uniform1f(ul('grPowG'),G.powG);
     gl.uniform2f(ul('grHi'),G.hiLo,G.hiHi);
     gl.uniform1f(ul('grWi'),grWi);gl.uniform1f(ul('grWs'),grWs);}
    // FILM ARTIFACTS (dust/scratches/light leak) — image-relative coords + a stable per-image
    // seed (fxState.artSeed via P.artifacts.seed) so preview, loupe, tiles and export all match.
    {const AR=P.artifacts||{},aOn=AR.enabled?1:0;
     const uvSy=(opts&&opts.uvScale)?opts.uvScale[1]:1;
     const uvSx2=(opts&&opts.uvScale)?opts.uvScale[0]:1;
     gl.uniform1f(ul('dustA'),aOn?(AR.dust||0)/100:0);
     gl.uniform1f(ul('scrA'),aOn?(AR.scratch||0)/100:0);
     gl.uniform1f(ul('leakA'),aOn?(AR.leak||0)/100:0);
     gl.uniform1f(ul('dustMode'),AR.dustMode||0);
     gl.uniform1f(ul('fxSeed'),(AR.seed!=null)?AR.seed:7.7);
     gl.uniform1f(ul('artAsp'),((w/uvSx2)/(h/uvSy))||1);}
    const seedForFrame=(opts&&opts.seed!=null)?opts.seed:Math.random()*100;
    gl.uniform1f(ul('seed'),seedForFrame);
    gl.uniform1f(ul('debug'),P.debug||0);
    gl.uniform1f(ul('vigAmt'),P.vignette||0);
    gl.uniform1f(ul('gamutWarn'),(opts&&opts.gamutWarn)?(opts.gamutWarn===true?4:+opts.gamutWarn):0);
    // TPDF dither at final quantization — masks 8-bit banding from a hard S-curve/LUT on
    // low-bit-depth (4:2:0 video) source. Off by default (useDither=0 → the shader adds
    // nothing) so every still golden is untouched; keyed on the SAME per-frame seed as grain
    // so it changes frame to frame rather than fixing a static dither pattern to the screen.
    gl.uniform1f(ul('useDither'),(opts&&opts.dither===2)?2:(opts&&opts.dither)?1:0);
    gl.uniform1f(ul('ditherSeed'),seedForFrame);
    const uvOff=(opts&&opts.uvOff)||[0,0],uvScale=(opts&&opts.uvScale)||[1,1];
    gl.uniform2f(ul('uvOff'),uvOff[0],uvOff[1]);gl.uniform2f(ul('uvScale'),uvScale[0],uvScale[1]);
    gl.bindBuffer(gl.ARRAY_BUFFER,this.qb);const al=gl.getAttribLocation(cp,'a');gl.enableVertexAttribArray(al);gl.vertexAttribPointer(al,2,gl.FLOAT,false,0,0);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);

    // ROADMAP R7 — depth blur / tilt-shift: 3 progressively-blurred copies of the just-finished
    // frame (dofSrc), each built with the SAME separable `blur` program the halation/bloom chains
    // already use, then blended per-pixel by progs.dof. Radii scale with `sc` (=fullImageWidth/REF,
    // opts.scOverride-aware) exactly like the halation sigmas above, so a tile/loupe/export blurs
    // at the SAME pixel scale as the full image — not the tile's own smaller scale.
    if(dofOn){
      const eff=DB&&DB.enabled?DB:TS;             // whichever is active carries Amount/focus/etc.
      const amt=(eff.amount!=null?eff.amount:60)/100;         // 0..1, UI default 60
      const r3=Math.max(0.1,amt*24*sc);           // max blur radius in px at THIS render's scale
      const r1=r3*0.15,r2=r3*0.45;
      const mkBlur=(srcName,dstName,sig)=>{
        this._pass(this.progs.blur,this.fbs.dofHtmp,{img:0,dir:[1/w,0],sig},[[0,srcName,false]]);
        this._pass(this.progs.blur,this.fbs[dstName],{img:0,dir:[0,1/h],sig},[[0,'dofHtmp',false]]);
      };
      mkBlur('dofSrc','dofL1',r1);
      mkBlur('dofSrc','dofL2',r2);
      mkBlur('dofSrc','dofL3',r3);
      gl.bindFramebuffer(gl.FRAMEBUFFER,outFb);gl.viewport(0,0,ovp[0],ovp[1]);gl.useProgram(this.progs.dof);
      [['dofSrc','dofSrc'],['dofL1','dofL1'],['dofL2','dofL2'],['dofL3','dofL3'],['depthTx','depthTx']].forEach(([u,n],i)=>{
        gl.activeTexture(gl.TEXTURE0+i);
        gl.bindTexture(gl.TEXTURE_2D,n==='depthTx'?(this.depthTx||this.txs.dofSrc):this.txs[n]);
        gl.uniform1i(gl.getUniformLocation(this.progs.dof,u),i);
      });
      const dp=this.progs.dof,dul=k=>gl.getUniformLocation(dp,k);
      const tiltMode=!!(TS&&TS.enabled&&!(DB&&DB.enabled));
      gl.uniform1f(dul('dofMode'),tiltMode?1:0);
      if(tiltMode){
        gl.uniform1f(dul('dofFocus'),eff.focus!=null?eff.focus:0.5);       // image-relative uv.y, 0.5 = centre band
        gl.uniform1f(dul('dofBand'),Math.max(0,(eff.band!=null?eff.band:12)/100/2));
        gl.uniform1f(dul('dofFalloff'),Math.max(0.02,(eff.falloff!=null?eff.falloff:35)/100));
      }else{
        gl.uniform1f(dul('dofFocus'),eff.focus!=null?eff.focus:0.7);       // depth 0..1, 1=nearest
        gl.uniform1f(dul('dofBand'),Math.max(0,(eff.band!=null?eff.band:6)/100/2));
        gl.uniform1f(dul('dofFalloff'),Math.max(0.02,(eff.falloff!=null?eff.falloff:30)/100));
      }
      gl.uniform1f(dul('dofR1'),r1);gl.uniform1f(dul('dofR2'),r2);gl.uniform1f(dul('dofR3'),r3);
      gl.uniform2f(dul('uvOffL'),uvOff[0],uvOff[1]);gl.uniform2f(dul('uvScaleL'),uvScale[0],uvScale[1]);
      gl.bindBuffer(gl.ARRAY_BUFFER,this.qb);const al2=gl.getAttribLocation(dp,'a');gl.enableVertexAttribArray(al2);gl.vertexAttribPointer(al2,2,gl.FLOAT,false,0,0);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    }
  }
  // Reads the on-screen canvas. Its size equals the last render's (this.w/h) except after
  // presentTiles, which composites cached 1:1 tiles at a different size — so read the canvas size.
  getPixels(){const gl=this.gl,W=this.cv.width,H=this.cv.height,px=new Uint8Array(W*H*4);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,px);
    const row=W*4,tmp=new Uint8Array(row);
    for(let y=0;y<H>>1;y++){const y2=H-1-y;tmp.set(px.subarray(y*row,y*row+row));px.copyWithin(y*row,y2*row,y2*row+row);px.set(tmp,y2*row)}
    return{px,w:W,h:H};
  }
  // Same pixels as getPixels(), but the main thread doesn't sit inside readPixels while the GPU
  // finishes a full-resolution export render (2-3 s for 24MP on this Mac — the export's longest
  // "not responding" stretch): read into a pixel-pack buffer behind a fence, poll the fence from
  // timers, then copy out. Falls back to the synchronous read where fences aren't available.
  async getPixelsAsync(){const gl=this.gl;
    if(typeof gl.fenceSync!=='function'||typeof gl.getBufferSubData!=='function')return this.getPixels();
    const W=this.cv.width,H=this.cv.height;
    // Wait (without blocking) for the render itself to finish BEFORE issuing the read: WebKit's
    // readPixels-into-buffer call blocks the main thread until every earlier GPU command is done,
    // so issued straight after the render it sat 2-4 s inside one call (the "readback" time that
    // wasn't gpuWait/copyOut in the real-app EXPORT_DIAG). Polled from timers, that wait is free.
    const pollFence=async()=>{const f=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);gl.flush();
      try{for(;;){const s=gl.clientWaitSync(f,0,0);
        if(s===gl.ALREADY_SIGNALED||s===gl.CONDITION_SATISFIED)return;
        if(s===gl.WAIT_FAILED||gl.isContextLost())throw new Error('GPU readback failed');
        await new Promise(r=>setTimeout(r,8));}}finally{gl.deleteSync(f);}};
    const tR=performance.now();await pollFence();const gpuRender=performance.now()-tR;
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    const tI=performance.now();
    const pbo=gl.createBuffer();gl.bindBuffer(gl.PIXEL_PACK_BUFFER,pbo);gl.bufferData(gl.PIXEL_PACK_BUFFER,W*H*4,gl.STREAM_READ);
    let sync=null;
    try{
      gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,0);
      sync=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);gl.flush();
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null);
      const t0=performance.now(),issue=t0-tI;
      for(;;){const s=gl.clientWaitSync(sync,0,0);
        if(s===gl.ALREADY_SIGNALED||s===gl.CONDITION_SATISFIED)break;
        if(s===gl.WAIT_FAILED||gl.isContextLost())throw new Error('GPU readback failed');
        await new Promise(r=>setTimeout(r,8));}
      const t1=performance.now();
      const px=new Uint8Array(W*H*4);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER,pbo);gl.getBufferSubData(gl.PIXEL_PACK_BUFFER,0,px);
      const t2=performance.now();
      const row=W*4,tmp=new Uint8Array(row);
      for(let y=0;y<H>>1;y++){const y2=H-1-y;tmp.set(px.subarray(y*row,y*row+row));px.copyWithin(y*row,y2*row,y2*row+row);px.set(tmp,y2*row)}
      this._lastReadTimes={gpuRender,readIssue:issue,gpuWait:t1-t0,copyOut:t2-t1,flip:performance.now()-t2};
      return{px,w:W,h:H};
    }finally{if(sync)gl.deleteSync(sync);gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null);gl.deleteBuffer(pbo);}
  }
  // ── Offscreen targets + tile presentation (the Full-res 1:1 tile cache, see fxTiles*) ──
  // RGBA8 texture+framebuffer; NEAREST so a blit or a sample never resamples.
  newTarget(w,h){const gl=this.gl,t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);
    gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,w,h);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    const f=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t,0);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    return{t,f,w,h,bytes:w*h*4};
  }
  freeTarget(o){if(!o)return;const gl=this.gl;gl.deleteFramebuffer(o.f);gl.deleteTexture(o.t);o.t=o.f=null;}
  // Exact pixel copy (bottom-left origin, like every GL framebuffer). src/dst null = the canvas.
  copyTarget(src,sx,sy,w,h,dst,dx,dy){const gl=this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,src?src.f:null);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,dst?dst.f:null);
    gl.blitFramebuffer(sx,sy,sx+w,sy+h,dx,dy,dx+w,dy+h,gl.COLOR_BUFFER_BIT,gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null);
  }
  // Resize the canvas to w×h and blit each {tile,x,y} (x/y = its bottom-left in canvas px).
  presentTiles(w,h,list){const gl=this.gl;
    if(this.cv.width!==w)this.cv.width=w;if(this.cv.height!==h)this.cv.height=h;
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,w,h);
    gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
    list.forEach(({tile,x,y})=>this.copyTarget(tile,0,0,tile.w,tile.h,null,x,y));
  }
}

FXR._rotXfCache={};
FXR.rotXf=function(deg){
  const k=((deg%360)+360)%360;
  if(!FXR._rotXfCache[k]){
    const m=k===90?[0,1,-1,0]:k===180?[-1,0,0,-1]:k===270?[0,-1,1,0]:[1,0,0,1];
    FXR._rotXfCache[k]=new Float32Array(m);
  }
  return FXR._rotXfCache[k];
};
// Video geometry on the GPU: reproduces applyGeomTo (rotate+flip, then straighten, then crop) as ONE mat3 that maps an
// OUTPUT uv (y-up) to the source-frame uv the lut pass samples (srcUvXf, see vidUV). sw/sh = the oriented source frame in
// the pixel units applyGeomTo would have seen; returns {m (col-major 9), w, h (output size, same rounding as applyGeomTo)}
// or null for an identity geometry. FXR.GEO_IDENT is what every non-geometry render must upload.
FXR.GEO_IDENT=[1,0,0,0,1,0,0,0,1];
// True when an early stage that runs on the RAW source texture (lens correction, noise reduction, deconvolution) is active: those
// buffers are built in source space, so video geometry (srcUvXf, applied only in the lut pass) can't be used and the clip keeps the 2D-canvas path.
// Same conditions render() uses to enable the stages.
FXR.srcStagesOn=function(P){
  const l=P&&P.lens,n=P&&P.nr;
  return !!(l&&(l.dist||l.vig||l.ca||l.defringe||l.pv||l.ph||l.rot||l.asp||l.ox||l.oy||(l.scale!=null&&l.scale!==1)))||!!(n&&(n.luma>0||n.color>0||n.hlDesat>0))||!!(P&&P.deconv&&P.deconv.amount>0);
};
FXR.geomUvXf=function(g,sw,sh){
  if(!g||!(g.rot||g.flipH||g.flipV||g.angle||g.crop))return null;
  const mul=(A,B)=>{const R=[];for(let i=0;i<3;i++)for(let j=0;j<3;j++)R.push(A[i*3]*B[j]+A[i*3+1]*B[3+j]+A[i*3+2]*B[6+j]);return R;};
  const T=(x,y)=>[1,0,x,0,1,y,0,0,1],S=(x,y)=>[x,0,0,0,y,0,0,0,1],L=(a,b,c,d)=>[a,b,0,c,d,0,0,0,1];
  const FL=[1,0,0,0,-1,1,0,0,1]; // uv y-up <-> y-down
  let aw=sw,ah=sh,M;
  const rot=((g.rot||0)%360+360)%360,hasRot=!!(g.rot||g.flipH||g.flipV);
  if(hasRot&&(rot===90||rot===270)){aw=sh;ah=sw;}
  let bw=aw,bh=ah;
  const rad=(g.angle||0)*Math.PI/180;
  if(g.angle){const c=Math.abs(Math.cos(rad)),s=Math.abs(Math.sin(rad));
    const pw=Math.min(aw*aw/(aw*c+ah*s),ah*aw/(aw*s+ah*c));bw=Math.max(1,Math.round(pw));bh=Math.max(1,Math.round(pw*ah/aw));}
  let ow=bw,oh=bh,cx=0,cy=0;
  if(g.crop){cx=Math.max(0,Math.round(g.crop.x*bw));cy=Math.max(0,Math.round(g.crop.y*bh));
    ow=Math.max(1,Math.round(g.crop.w*bw));oh=Math.max(1,Math.round(g.crop.h*bh));}
  // out uv(y-up) -> y-down px of the cropped output -> px in the straightened canvas -> px in the rotated canvas -> px in the source -> uv(y-up)
  M=mul(S(ow,oh),FL);
  M=mul(T(cx,cy),M);
  if(g.angle){const c=Math.cos(rad),s=Math.sin(rad);
    M=mul(T(aw/2,ah/2),mul(L(c,s,-s,c),mul(T(-bw/2,-bh/2),M)));}
  if(hasRot){const r=rot*Math.PI/180,c=Math.cos(r),s=Math.sin(r);
    // p_s = cS + F * R(-rot) * (p_a - cA), F = scale(flipH?-1:1, flipV?-1:1)
    M=mul(T(sw/2,sh/2),mul(S(g.flipH?-1:1,g.flipV?-1:1),mul(L(c,s,-s,c),mul(T(-aw/2,-ah/2),M))));}
  M=mul(FL,mul(S(1/sw,1/sh),M));
  // L(c,s,-s,c) = R(-a) = the inverse of the canvas rotate(a) matrix, so each stage undoes what applyGeomTo drew.
  return{m:[M[0],M[3],M[6],M[1],M[4],M[7],M[2],M[5],M[8]],w:ow,h:oh};
};
FXR.CAL={
  refWidth:2400,
  // Skin-tone frequency separation: blur sigma as a fraction of the reference width, so the
  // low-frequency lightness estimate is the same physical scale at every render size. 2% ~= 48px
  // at the 2400px reference, ~80px on a 4000px file — broad enough to be "the tan gradient"
  // rather than "the shading", which is the whole point of the separation.
  skinBlurFrac:0.02,
  // channel-split halation (σ_R=7.52 ≫ σ_G=3.76 ≫ σ_B=1.13 px at 1x ref)
  //   → red spreads widest, green narrower, blue essentially local → warm backing
  //   colour AND the thin amber-to-red inner-rim cue both emerge from physics.
  // bloom unchanged from v21: source-coloured, σ=12.42px, gain=0.111 (still PASSes).
  // TWO-CHANNEL emission (tools/calib/optimize_hal2.py): .r = warm "backing dye" (all bright sources),
  // .g = HUE-GATED yellow driver. The green is gated by `gate=smoothstep(gA,gB, G-R)` (linear) so
  // it fires only for G≥R sources (white/grey/yellow/green/cyan) and NOT red/orange/purple — those
  // keep a pure-red halo (matches Dehancer's per-colour halo G/R: red 0.0, white 0.6, etc.). The
  // yellow→orange→red edge gradient now appears in BOTH standard and no-remjet (σ_R≫σ_G: near the
  // edge R+G=yellow, deeper R-only=red). Standard red params (gainR,sigmaR + emitR's kW/kC/aG/bP/
  // bluesupp/powL) are UNCHANGED, so every red-based scorecard requirement is byte-identical; only
  // the green channel (gainG,sigmaG,powLg,gA,gB) is new. Green sigmaG fit to the std white edge.
  halation:{thr:0.10,knee:0.141,power:1.0,bluesupp:0.9691,
            powL:3.9247,kW:1.0028,kC:0.8860,aG:0.1972,bP:2.10,
            powLg:3.9247,gA:-1.0,gB:0.15,             // green channel: steep lum curve + G≥R hue gate
            sigmaR:7.5233,sigmaG:2.9672,sigmaB:1.1285,
            // gainG kept LOW so the green peak never exceeds red on COMPACT sources (dots): a
            // narrow-σ green over-concentrates in 2D, so a too-high gainG turns white dots green
            // instead of yellow. Dot-safe = gainG ≲ gainR·(σ_G/σ_R)². Fit to the white-dot radial.
            gainR:1.2380,gainG:0.0764,gainB:0.0,defAmount:70,
            // "No remjet" film (no anti-halation backing): stronger, wider, with the SAME yellow
            // edge, PLUS (1) a flatter luminance curve (powL/powLg≈1.6) so dim greys/cool also
            // halate, and (2) a low high-pass (hp=0.55) so the wide blur floods interiors smoothly
            // (no carved dark ring / colour step). Per-channel gains absolute @amount=70; σ scales
            // relative to the base σ_R/σ_G. extremeScale: the "Extreme" toggle multiplies ≈×5–6.
            noRemjet:{gainR:1.80,gainG:0.34,gainB:0.0,sigmaScaleR:1.40,sigmaScaleG:1.75,
                      thr:0.05,hp:0.55,powL:1.628,powLg:1.628},
            extremeScale:3.0},
  bloom:{thr:0.10,knee:0.15,power:1.0,sigma:12.42,gain:0.111,defAmount:40},
  // FILM GRAIN — value-noise, per-channel signal-dependent σ, calibrated to Dehancer's grain
  // module measured from grain-test-2x.png rendered at each film format (tools/calib/measure_grain*,
  // grain refs dehancer-{8,16,35,65}mm-{60,100}.png). Model (display space, before print):
  //   σ_c = grA · k_c · v_c^powG · (1−smoothstep(hiLo,hiHi,v_c))         per channel
  //   noise_c = (wi·indep_c + ws·shared) · σ_c    (wi²+ws²=1 → unit variance, corr=ws²≈0.40)
  //   grA = (amount/100·amountSpan)^powA · format.scale                  (value-noise unit std baked into k)
  // R is ~1.2× G≈B; σ rises to a peak near v≈0.7 then rolls off (highlight gate). Format sets the
  // clump CELL size (px at refW=4800) + a strength scale (65mm finest/weakest, 35mm strongest).
  grain:{kR:0.75,kG:0.63,kB:0.63,powG:0.69,powA:0.59,hiLo:0.72,hiHi:0.95,
         wi:0.7746,ws:0.6325,amountSpan:1.5,refW:4800,
         formats:{ '8mm':{cellPx:5.0,scale:0.83}, '16mm':{cellPx:4.0,scale:1.00},
                   '35mm':{cellPx:3.0,scale:1.00}, '65mm':{cellPx:3.0,scale:0.52} }}
};

/**
 * Bake 256x1 RGBA8 curve texture combining RGB/R/G/B monotone splines,
 * film matte toe lift (fade 0..100), and asymptotic highlight roll-off (compression 0..100).
 */
export function bakeCurvesTex(curves, fade = 0, compression = 0) {
  const cl = (v) => Math.min(1, Math.max(0, v));
  const fM = curveEval(curves.rgb || [[0, 0], [1, 1]]);
  const fR = curveEval(curves.red || [[0, 0], [1, 1]]);
  const fG = curveEval(curves.green || [[0, 0], [1, 1]]);
  const fB = curveEval(curves.blue || [[0, 0], [1, 1]]);
  const toe = (Math.max(0, Math.min(100, fade)) / 100) * 0.16;
  const compAmt = Math.max(0, Math.min(100, compression)) / 100;
  const knee = 0.55;
  const roll = (x) => {
    let y = cl(x);
    if (compAmt > 0 && y > knee) {
      const span = 1 - knee;
      const t = (y - knee) / span;
      // Soft asymptotic shoulder: exact identity when compAmt === 0, pulls clipped peaks gently down.
      const k = compAmt * 1.45;
      const compressed = t / (1 + k * t);
      const normMax = 1 / (1 + k);
      const blendTarget = Math.min(1, compressed / Math.max(0.45, normMax + (1 - normMax) * 0.25));
      y = knee + span * (t * (1 - compAmt * 0.55) + blendTarget * (compAmt * 0.55));
      y = Math.min(1, Math.max(knee, y));
    }
    if (toe > 0) {
      y = toe + y * (1 - toe * 0.88);
    }
    return cl(y);
  };
  const d = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    d[i * 4] = (roll(fM(cl(fR(v)))) * 255 + 0.5) | 0;
    d[i * 4 + 1] = (roll(fM(cl(fG(v)))) * 255 + 0.5) | 0;
    d[i * 4 + 2] = (roll(fM(cl(fB(v)))) * 255 + 0.5) | 0;
    d[i * 4 + 3] = 255;
  }
  return d;
}

export { FXR, mskTexDims };
