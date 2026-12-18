// ── Manual ROI box (item 7/16) — constrains WHERE Auto level searches, for the documented
// ambiguous-scene failure (CLAUDE.md: a lake's far shoreline can genuinely outscore the true
// horizon). Stored per-item (it._ahRoi), never persisted to session/XMP — this is a lightweight
// aid for the current Auto level run, not an edit, so it deliberately doesn't touch
// getUISnapshot/_SESS_SELECTS or any save format.
let _ahRoiArmed=false,_ahRoiDrag=null;
function ahRoiSyncUI(){
  const it=curItem(),roi=it&&it._ahRoi;
  const ov=document.getElementById('fx-ahroi-overlay'),rect=document.getElementById('fx-ahroi-rect');
  const clearBtn=document.getElementById('btn-ah-roi-clear');
  if(clearBtn)clearBtn.style.display=roi?'':'none';
  if(ov){ov.style.display=roi?'':'none';fxPlacePhotoOverlay(ov);}
  if(rect&&roi){rect.setAttribute('x',roi.x0);rect.setAttribute('y',roi.y0);
    rect.setAttribute('width',Math.max(0.001,roi.x1-roi.x0));rect.setAttribute('height',Math.max(0.001,roi.y1-roi.y0));}
}
function ahRoiArm(){
  const it=curItem();if(!it||!it.img){toast('Load a photo first');return;}
  _ahRoiArmed=true;
  const btn=document.getElementById('btn-ah-roi');if(btn)btn.classList.add('on');
  const wrap=document.getElementById('fx-zoom-wrap');if(wrap)wrap.style.cursor='crosshair';
  toast('Drag a box around the horizon on the photo',true);
}
function ahRoiClear(){
  const it=curItem();if(it)it._ahRoi=null;
  ahRoiSyncUI();
}
function _ahRoiFrac(e){
  if(!fxPointerToPhotoNorm(e))return null;
  const p=fxPointerToPhotoNorm(e,true);return{x:p.nx,y:p.ny};
}
(function(){
  const wrap=document.getElementById('fx-zoom-wrap');
  if(!wrap)return;
  wrap.addEventListener('pointerdown',(e)=>{
    if(!_ahRoiArmed)return;
    const p=_ahRoiFrac(e);if(!p)return;
    e.preventDefault();
    _ahRoiDrag={x0:p.x,y0:p.y,x1:p.x,y1:p.y};
    const ov=document.getElementById('fx-ahroi-overlay');if(ov)ov.style.display='';
    const rect=document.getElementById('fx-ahroi-rect');
    if(rect){rect.setAttribute('x',p.x);rect.setAttribute('y',p.y);rect.setAttribute('width',0.001);rect.setAttribute('height',0.001);}
  });
  wrap.addEventListener('pointermove',(e)=>{
    if(!_ahRoiDrag)return;
    const p=_ahRoiFrac(e);if(!p)return;
    _ahRoiDrag.x1=p.x;_ahRoiDrag.y1=p.y;
    const rect=document.getElementById('fx-ahroi-rect');
    if(rect){
      const x0=Math.min(_ahRoiDrag.x0,_ahRoiDrag.x1),y0=Math.min(_ahRoiDrag.y0,_ahRoiDrag.y1);
      const x1=Math.max(_ahRoiDrag.x0,_ahRoiDrag.x1),y1=Math.max(_ahRoiDrag.y0,_ahRoiDrag.y1);
      rect.setAttribute('x',x0);rect.setAttribute('y',y0);
      rect.setAttribute('width',Math.max(0.001,x1-x0));rect.setAttribute('height',Math.max(0.001,y1-y0));
    }
  });
  window.addEventListener('pointerup',()=>{
    if(!_ahRoiDrag)return;
    const it=curItem();
    const x0=Math.min(_ahRoiDrag.x0,_ahRoiDrag.x1),y0=Math.min(_ahRoiDrag.y0,_ahRoiDrag.y1);
    const x1=Math.max(_ahRoiDrag.x0,_ahRoiDrag.x1),y1=Math.max(_ahRoiDrag.y0,_ahRoiDrag.y1);
    const tooSmall=(x1-x0)<0.03||(y1-y0)<0.03;   // an accidental click/tiny drag clears rather than sets a useless sliver
    if(it)it._ahRoi=tooSmall?null:{x0,y0,x1,y1};
    _ahRoiDrag=null;_ahRoiArmed=false;
    const btn=document.getElementById('btn-ah-roi');if(btn)btn.classList.remove('on');
    wrap.style.cursor='';
    ahRoiSyncUI();
    if(!tooSmall)toast('Region set — Auto level will search only inside it',true);
  });
})();
// Straighten slider is quadratic: fine steps near level (subtle corrections), full +-45 at the ends.
function _stS2A(s){const t=(parseFloat(s)||0)/45;return Math.round(45*t*Math.abs(t)*20)/20;}
function _stA2S(a){const t=Math.max(-1,Math.min(1,(a||0)/45));return 45*Math.sign(t)*Math.sqrt(Math.abs(t));}
function geomStraightenSlider(v){geomStraighten(_stS2A(v));}
function geomStraighten(v){const g=curGeom();if(!g)return;g.angle=parseFloat(v)||0;document.getElementById('vl-straighten').textContent=(g.angle).toFixed(2)+'°';broadcastGeom(); /* crop kept: it is normalised to the same-aspect inscribed frame, so it stays valid */updateWork();clearTimeout(fxTimer);fxTimer=setTimeout(()=>{renderPreview();fxHistoryPush();},120);}
function geomResetRotate(){const it=curItem();if(!it||!it.geom)return;it.geom.rot=0;it.geom.flipH=false;it.geom.flipV=false;broadcastGeom();updateWork();renderPreview();buildLookGallery();fxHistoryPush();}
function geomReset(){const it=curItem();if(!it)return;it.geom=defGeom();if(typeof hapt==='function')hapt();broadcastGeom();const ss=document.getElementById('sl-straighten');if(ss){ss.value=0;fxPaintSlider(ss);}document.getElementById('vl-straighten').textContent='0°';if(cropMode)cropExit();updateWork();renderPreview();buildLookGallery();fxHistoryPush();log('Geometry reset','info');}
// ══ CHR-248: UPRIGHT "Level" and "Vertical" ═══════════════════════════════════════════════
// Lightroom's Upright modes, the two simplest: Level rotates so horizontal and vertical structure
// is square to the frame; Vertical removes converging verticals (and levels them). Both only SET
// the existing controls (Straighten / Vertical / Rotate), so preview, export and tiled renders need
// nothing new. Method, re-implemented from published descriptions (no code reused):
//  1. Line segments: a simplified LSD (Grompone von Gioi et al., "LSD: a Line Segment Detector",
//     IPOL 2012) — pixels grouped by region growing on level-line orientation (22.5 deg tolerance),
//     each region fitted by weighted PCA into a segment. No a-contrario validation; a length and
//     thickness gate stands in for it.
//  2. Classify near-vertical / near-horizontal segments, then fit the transform to make them
//     axis-aligned, rejecting outliers by iterative trimming (the idea behind darktable's "ashift"
//     module and Markus Hebel's ShiftN: fit lens-shift + rotation to the converging line sets).
//     darktable is GPL, so only its documented behaviour was used, not its source.
// Vertical fits the SAME homography the lens shader samples with (lensPersp: rotate, then divide
// by 1+pv*y+ph*x, in centred 0..1 coords with y UP because textures are uploaded flipped), so the
// fit is exact for what gets rendered. Source lines map to output lines by l_out = H^T l_src.
const UP_EDGE=480;            // analysis long edge; straight lines survive heavy downscaling
function _upGray(img){
  const w0=img.naturalWidth||img.width,h0=img.naturalHeight||img.height;
  const k=Math.min(1,UP_EDGE/Math.max(w0,h0));
  const w=Math.max(16,Math.round(w0*k)),h=Math.max(16,Math.round(h0*k));
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(img,0,0,w,h);
  const d=x.getImageData(0,0,w,h).data,g=new Float32Array(w*h);
  for(let i=0,p=0;i<w*h;i++,p+=4)g[i]=(0.2126*d[p]+0.7152*d[p+1]+0.0722*d[p+2])/255;
  return{g,w,h};
}
// Upright LSD + geometry fitting helpers live in src/ts/geometry/upright.ts via legacy-bridge.ts
function _upAmt(){const s=document.getElementById('sl-upright-amt');return s?+s.value:85;}
function _upAmtLabel(){const s=document.getElementById('sl-upright-amt'),v=document.getElementById('vl-upright-amt');if(s&&v)v.textContent=s.value+'%';if(s&&typeof fxPaintSlider==='function')fxPaintSlider(s);}
function _upSetSlider(id,v){const s=document.getElementById(id);if(!s)return;s.value=v;const vl=document.getElementById('vl-'+id.slice(3));if(vl)vl.textContent=s.value;if(typeof fxPaintSlider==='function')fxPaintSlider(s);}
/// Button handlers. Both analyse geomCanvas(it): exactly the frame the lens shader receives.
function uprightLevel(){
  const it=curItem();if(!it||!it.img){toast('Load a photo first');return;}
  const G=_upGray(geomCanvas(it)),segs=upLineSegments(G.g,G.w,G.h),d0=upLevelAngle(segs,G.w,G.h);
  const d=d0===null?null:Math.round(upAmount(d0,_upAmt())*20)/20;
  if(d===null){toast('Level: no clear horizontal or vertical lines found',false);return;}
  if(d===0){toast('Already level',true);return;}
  const g=curGeom(),a=Math.max(-45,Math.min(45,Math.round((((g&&g.angle)||0)+d)*20)/20));
  const sl=document.getElementById('sl-straighten');if(sl){sl.value=_stA2S(a);fxPaintSlider(sl);}
  geomStraighten(a); // one history entry (debounced push inside)
  toast(`Level: ${d>0?'+':''}${d.toFixed(1)}°`,true);log(`Upright Level: ${d.toFixed(2)}° (${segs.length} segments)`,'ok');
}
function uprightVertical(){
  const it=curItem();if(!it||!it.img){toast('Load a photo first');return;}
  const G=_upGray(geomCanvas(it)),segs=upLineSegments(G.g,G.w,G.h);
  const f=upFitVertical(segs,G.w,G.h,adjVal('sl-lens-ph')/250);
  if(!f){toast('Vertical: not enough vertical lines found',false);return;}
  const k=_upAmt()/100;
  _upSetSlider('sl-lens-pv',Math.max(-100,Math.min(100,Math.round(f.pv*k*250))));
  _upSetSlider('sl-lens-rot',Math.max(-100,Math.min(100,Math.round(f.rot*k*1800/Math.PI))));
  fxUpdate(); // both sliders land in ONE debounced history entry
  toast('Vertical applied',true);log(`Upright Vertical: pv ${f.pv.toFixed(3)}, rot ${(f.rot*180/Math.PI).toFixed(2)}° from ${f.lines} lines`,'ok');
}
