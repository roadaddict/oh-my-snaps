// ── AI brush-select: EdgeSAM multi-point-prompt segmentation, native shell only (main.rs's
// sam_encode/sam_points — see desktop/src-tauri/src/sam.rs). Encodes the CURRENT photo once
// (a few hundred ms, same working resolution the brush/sky masks already use — mskTexDims,
// capped at 512px long edge, so the round-trip stays fast and the mask is immediately
// consistent with the existing resolution-independent brush pipeline). Unlike a single tap,
// this is Lightroom-style: you brush/scribble roughly over the object (drag a stroke), points
// are sampled along the stroke path and accumulated in m.aiPoints (persisted across strokes so
// you can keep refining), and the FULL accumulated point set is resubmitted on every stroke end
// to REPLACE the mask's raster — normal Alt/Option-drag scribbles are negative (exclude) points,
// same convention the old tap mode used for Alt-click.
let _samToken=null,_samEncoding=false,_samEncodeP=null,mskAiTapMode=false,mskAiPromptMode='scribble',_samLastError=null; // surfaced in the mask panel — see mskRebuild's AI branch
// Invalidates BOTH cached SAM embeddings — must be called on every photo change (new load AND
// filmstrip/arrow-key switching within a batch), not just _samToken alone. Missing sam2Token
// here was the "AI Select masks a different photo" bug: samRunPoints prefers sam2Token whenever
// it exists, so once photo A's background sam2 encode landed, EVERY later photo's scribbles
// queried photo A's embedding until app restart — sam_points' token check can't catch this
// because the frontend faithfully resubmits its own (stale) token, which still matches the
// stale cached embedding on the Rust side.
function samInvalidate(){_samToken=null;_sam2Token=null;}
function _samFramedInvoke(cmd,jsonObj,payload){
  const json=new TextEncoder().encode(JSON.stringify(jsonObj));
  const framed=new Uint8Array(4+json.length+payload.length);
  new DataView(framed.buffer).setUint32(0,json.length,true);
  framed.set(json,4);framed.set(payload,4+json.length);
  return window.__TAURI__.core.invoke(cmd,framed);
}
function mskAiTapToggle(force){
  if(force!==undefined){mskAiTapMode=force;if(force)mskAiPromptMode='scribble';}
  else if(mskAiPromptMode==='scribble'&&mskAiTapMode)mskAiTapMode=false;
  else{mskAiPromptMode='scribble';mskAiTapMode=true;}
  _mskAiToolApply();
}
function mskAiBoxToggle(){
  if(mskAiTapMode&&mskAiPromptMode==='box'){mskAiTapMode=false;mskAiPromptMode='scribble';}
  else{mskAiPromptMode='box';mskAiTapMode=true;}
  _mskAiToolApply();
}
// Shared tail of the two AI prompt tools. All button visuals come from mskToolSync (one renderer for
// Scribble/Rectangle/Paint/Erase), never from per-function class flips that drift apart. Arming either
// prompt tool turns the brush off: a stroke must never be both an erase and a scribble.
function _mskAiToolApply(){
  if(mskAiTapMode&&mskPaintMode)_mskBrushOffQuiet();
  if(FX.cv)FX.cv.style.cursor=!mskAiTapMode?'':(mskAiPromptMode==='box'?'crosshair':'none'); // scribble: the round ring is the pointer
  mskCursorSync();mskToolSync();
  if(!mskAiTapMode){_aiStroke=null;_aiStrokeLast=null;_aiStrokeAdded=false;}  // never leave a stroke open
}
// Two-tier fast/quality encode, mirroring desktop-native.js's NativeLibRawShim.refine() pattern
// for RAW decode: EdgeSAM (fast, ~1s) is awaited so the first scribble has SOMETHING to query
// immediately; SAM 2.1 (slower, higher quality) is kicked off in the background right after and
// never awaited by the UI — samRunPoints() below just checks which token is ready at query time
// and prefers SAM 2.1 once it lands. No user-visible mode toggle, same as the RAW refine.
let _sam2Token=null,_sam2Encoding=false;
// The photo an embedding belongs to is the library ITEM, not its current img object: a RAW photo swaps
// it.img for a sharper decode (half -> full tier, NR) while the encode runs, which made the old
// "same img object?" check discard every SAM 2.1 encode on RAW files, so scribbles never used it.
// Photo switches call samInvalidate(), so item identity is the right staleness test.
function _samCurOwner(){return (typeof curItem==='function'&&curItem())||fxWork||fxImg;}
function _samRgb(img){const{w,h}=samInputDims();const d=mskSourceData(w,h,img);const rgb=new Uint8Array(w*h*3);
  for(let i=0,j=0;i<w*h;i++){rgb[j++]=d[i*4];rgb[j++]=d[i*4+1];rgb[j++]=d[i*4+2];}return {rgb,w,h};}
async function samEnsureEncoded(opts={}){
  const wantsSam2=/^sam2_/.test(opts.preferredBackend||'');
  if(!window.__TAURI__)return;
  // EdgeSAM already encoded but SAM 2.1 never landed (failed, or an earlier caller skipped it): start it now.
  if(!wantsSam2&&_samToken&&!_sam2Token&&!_sam2Encoding&&!_samEncoding&&!opts.noBackgroundRefine){
    const img0=(typeof curItem==='function'&&curItem()&&curItem().img)||fxWork||fxImg;
    if(img0){const r=_samRgb(img0);samEnsureEncoded2(img0,r.rgb,r.w,r.h);}
    return;
  }
  // An encode already in flight (the Masks panel pre-warms it, item 28): wait for it instead of returning with no
  // token, which made a quick first click right after opening a photo fail with "AI Select is not ready yet".
  if(_samEncoding&&_samEncodeP&&!wantsSam2){try{await _samEncodeP;}catch(_){}if(_samToken)return;}
  if(_samEncoding||(wantsSam2?_sam2Token:_samToken))return;
  const img=(typeof curItem==='function'&&curItem()&&curItem().img)||fxWork||fxImg;
  if(!img)return;
  const owner=_samCurOwner();
  _samEncoding=true;
  let _encDone;_samEncodeP=new Promise(r=>{_encDone=r;});
  const endActivity=opts.silent?()=>{}:fxPhotoActivity(typeof curItem==='function'?curItem():null,'Preparing AI Select…');
  if(!opts.silent&&typeof toast==='function')toast('Preparing AI Select…',true);
  try{
    const{rgb,w,h}=_samRgb(img);
    const token='sam-'+Date.now()+'-'+Math.random().toString(36).slice(2);
    if(!wantsSam2&&!_samToken)await _samFramedInvoke('sam_encode',{token,width:w,height:h},rgb);
    // The user may have switched photos while this awaited (a filmstrip click, an arrow key) —
    // re-check identity before caching the token, or a slow encode of the OUTGOING photo would
    // land after the switch and get used for the new one.
    const stillCurrent=_samCurOwner()===owner;
    if(stillCurrent){
      if(!wantsSam2&&!_samToken)_samToken=token;
      if(wantsSam2)await samEnsureEncoded2(img,rgb,w,h,{silent:true,noUpgrade:true,throwOnError:true});
      else if(!opts.noBackgroundRefine)samEnsureEncoded2(img,rgb,w,h); // fire-and-forget — NOT awaited, see doc comment above
    }else if(wantsSam2)throw new Error('Photo changed while preparing the requested SAM model');
  }catch(e){
    const msg='AI Select: could not prepare this photo — '+(e&&e.message||e);
    if(opts.throwOnError)throw e;
    if(!opts.silent){log(msg,'err');_samLastError=msg;
      if(typeof toast==='function')toast(msg);
      if(fxState.masks[mskSel]&&mskIsAI(fxState.masks[mskSel]))mskRebuild();}
  }finally{_samEncoding=false;endActivity();_encDone();}
}
async function samEnsureEncoded2(img,rgb,w,h,opts={}){
  if(!window.__TAURI__||_sam2Token||_sam2Encoding)return;
  _sam2Encoding=true;
  const item=typeof curItem==='function'?curItem():null,owner=_samCurOwner();
  const endActivity=opts.silent?()=>{}:fxPhotoActivity(item&&item.img===img?item:null,'Improving AI Select…');
  if(!opts.silent&&fxState.masks[mskSel]&&mskIsAI(fxState.masks[mskSel]))mskRebuild(); // show the spinner
  try{
    const token='sam2-'+Date.now()+'-'+Math.random().toString(36).slice(2);
    await _samFramedInvoke('sam2_encode',{token,width:w,height:h},rgb);
    // Same stale-completion guard as samEnsureEncoded — this encode can take a while, plenty of
    // time for the user to have moved on to a different photo before it lands.
    if(_samCurOwner()!==owner)return;
    _sam2Token=token;
    // Silently upgrade the current mask in place if it already has a scribble — matches the RAW
    // refine's "gets better without asking" UX rather than requiring a fresh stroke.
    const m=fxState.masks[mskSel];
    if(!opts.noUpgrade&&m&&mskIsAI(m)&&m.aiPoints&&m.aiPoints.length)await samRunPoints(m);
  }catch(e){
    if(opts.throwOnError)throw e;
    log('AI Select (background quality upgrade): '+(e&&e.message||e),'warn'); // non-fatal — EdgeSAM still works
  }finally{
    _sam2Encoding=false;
    endActivity();
    if(!opts.silent&&fxState.masks[mskSel]&&mskIsAI(fxState.masks[mskSel]))mskRebuild(); // hide the spinner
  }
}
// Resubmits m.aiPoints (the FULL accumulated scribble point set, not just the latest stroke) and
// replaces m.px with the resulting mask — called once per completed stroke, not per pointermove,
// so dragging stays smooth (SAM only runs on release). Prefers SAM 2.1 once its background encode
// has landed (see samEnsureEncoded2 above), falling back to EdgeSAM otherwise.
// SAM-family point decoders are designed around a handful of clean point prompts (a click or
// two) — the "drag a rough scribble" UI, at AI_MIN_SPACING sampling, accumulates dozens of raw
// path points for even a short drag, many of which stray past the true object edge on anything
// but a very precise trace. Feeding the model 20+ noisy positive points (each one a "there's an
// object HERE" signal it tries to satisfy) degrades the result — the mask overreaches or picks
// a different combined region — matching the reported "AI select doesn't actually select the
// item". Cap to a small, evenly-spaced subset per polarity (preserves both the drag's overall
// shape AND any exclude/positive intent) instead of every sampled point.
const AI_MAX_POINTS_PER_POLARITY=6;
function samSubsamplePoints(points){
  const pos=points.filter(p=>p.positive),neg=points.filter(p=>!p.positive);
  const pick=arr=>{
    if(arr.length<=AI_MAX_POINTS_PER_POLARITY)return arr;
    const out=[];
    for(let i=0;i<AI_MAX_POINTS_PER_POLARITY;i++)out.push(arr[Math.round(i*(arr.length-1)/(AI_MAX_POINTS_PER_POLARITY-1))]);
    return out;
  };
  return pick(pos).concat(pick(neg));
}
// _boxFilterMean, _guidedFilter, _samDilateBinary, and _samMatteCore live in src/ts/masks/matte.ts.
function _samRefineMask(mask,w,h){
  try{
    const img=(typeof curItem==='function'&&curItem()&&curItem().img)||fxWork||fxImg;
    const rgba=img&&mskSourceData(w,h,img);
    if(!rgba||rgba.length!==w*h*4)return mask;
    return _samMatteCore(mask,w,h,rgba);
  }catch(e){log('AI Select: edge matting skipped — '+(e&&e.message||e),'warn');return mask;}
}
// "Select Background" complements only a usable subject segmentation. The two checks prevent
// empty inference from becoming a full-frame selection and full-frame subject inference from
// becoming an empty mask. Keep soft edges by complementing each coverage value, not binarizing.
function _samComplementSubjectMask(mask){
  if(!mask||!mask.length)return null;
  let hasSubject=false,hasBackground=false;
  for(let i=0;i<mask.length;i++){
    hasSubject=hasSubject||mask[i]>0;
    hasBackground=hasBackground||mask[i]<255;
  }
  return hasSubject&&hasBackground?Uint8ClampedArray.from(mask,value=>255-value):null;
}
function _samNormalizeBox(box){
  if(!box||![box.x0,box.y0,box.x1,box.y1].every(Number.isFinite))return null;
  const x0=Math.max(0,Math.min(1,Math.min(box.x0,box.x1))),x1=Math.max(0,Math.min(1,Math.max(box.x0,box.x1)));
  const y0=Math.max(0,Math.min(1,Math.min(box.y0,box.y1))),y1=Math.max(0,Math.min(1,Math.max(box.y0,box.y1)));
  return x1-x0>=0.004&&y1-y0>=0.004?{x0,y0,x1,y1}:null;
}
// Progress + cancel for AI work in the Masks panel. A native model call cannot be interrupted, so Cancel
// means "discard the result when it lands": the job is flagged and the caller drops its output.
// The strip only appears after 300 ms so quick calls never flash it.
const _aiJobs=new Set();
function mskAiBusy(label){
  const job={label,cancelled:false,done(){_aiJobs.delete(job);mskAiBusyRender();}};
  _aiJobs.add(job);
  setTimeout(()=>{if(_aiJobs.has(job))mskAiBusyRender();},150);
  job._t0=Date.now();
  return job;
}
function mskAiBusyCancel(){_aiJobs.forEach(j=>{j.cancelled=true;});_aiJobs.clear();mskAiBusyRender();if(typeof toast==='function')toast('AI selection cancelled');}
function mskAiBusyRender(){
  const live=[..._aiJobs].filter(j=>Date.now()-j._t0>=150);
  // On-canvas pill: the panel strip can be scrolled out of view, which made a running selection look like a frozen page.
  let pill=document.getElementById('msk-ai-busy-cv');const wrap=document.getElementById('fx-wrap');
  if(live.length&&wrap){if(!pill){pill=document.createElement('div');pill.id='msk-ai-busy-cv';pill.setAttribute('role','status');pill.setAttribute('aria-live','polite');wrap.appendChild(pill);}
    pill.innerHTML='<span class="msk-ai-spin"></span><span>'+live[live.length-1].label+'…</span><button type="button" class="btn bgh" onclick="mskAiBusyCancel()">Cancel</button>';pill.classList.add('on');}
  else if(pill)pill.classList.remove('on');
  const el=document.getElementById('msk-ai-busy');if(!el)return;
  if(!live.length){el.classList.remove('on');el.innerHTML='';return;}
  el.classList.add('on');
  el.innerHTML='<span class="msk-ai-spin"></span><span>'+live[live.length-1].label+'…</span><button class="btn bgh" onclick="mskAiBusyCancel()">Cancel</button>';
}
async function samRunPoints(m,opts={}){
  if(!window.__TAURI__)return{ok:false,error:'AI mask recomputation requires the desktop app'};
  const aiBox=m.aiBox&&typeof _samNormalizeBox==='function'?_samNormalizeBox(m.aiBox):null,hasPoints=!!(m.aiPoints&&m.aiPoints.length);
  if(!aiBox&&!hasPoints)return{ok:false,error:'This mask has no saved AI prompts'};
  const item=curItem();
  // A target raster is replaced, but the user's requested Feather/Edge settings remain part of
  // the mask's intent and are reapplied to the new photo by the normal raster builder.
  const detachedRefinement=opts.detached?{feather:m.refineFeather,edge:m.refineEdge}:null;
  const endActivity=opts.detached?()=>{}:fxPhotoActivity(item,'Selecting subject…');
  const job=opts.detached?null:mskAiBusy('Selecting subject');
  try{
    await samEnsureEncoded({silent:!!opts.silent,noBackgroundRefine:!!opts.detached,preferredBackend:opts.preferredBackend,throwOnError:!!opts.preferredBackend});
    // A semantic-copy candidate is detached from live masks. If another encode was already
    // underway, wait for this photo's token instead of treating the in-flight flag as ready.
    if(opts.detached&&(_samEncoding||/^sam2_/.test(opts.preferredBackend||'')&&_sam2Encoding)&&!(/^sam2_/.test(opts.preferredBackend||'')?_sam2Token:_samToken)){
      const deadline=Date.now()+30000;
      while((_samEncoding||/^sam2_/.test(opts.preferredBackend||'')&&_sam2Encoding)&&!(/^sam2_/.test(opts.preferredBackend||'')?_sam2Token:_samToken)&&curItem()===item&&Date.now()<deadline)await new Promise(r=>setTimeout(r,25));
    }
    if(opts.detached&&opts.preferredBackend&&!(/^sam2_/.test(opts.preferredBackend||'')?_sam2Token:_samToken)&&!_samEncoding){
      await samEnsureEncoded({silent:true,noBackgroundRefine:true,preferredBackend:opts.preferredBackend,throwOnError:true});
      const deadline=Date.now()+30000;
      while((/^sam2_/.test(opts.preferredBackend||'')?_sam2Encoding:_samEncoding)&&!(/^sam2_/.test(opts.preferredBackend||'')?_sam2Token:_samToken)&&curItem()===item&&Date.now()<deadline)await new Promise(r=>setTimeout(r,25));
    }
    if(opts.expectedItem&&curItem()!==opts.expectedItem)return{ok:false,error:'Photo changed during mask recomputation'};
    const requiredSam2=/^sam2_/.test(opts.preferredBackend||'');
    if(requiredSam2?!_sam2Token:!_samToken){
      const msg=opts.preferredBackend?'The saved '+(requiredSam2?'SAM 2.1':'EdgeSAM')+' backend is unavailable for this photo':'AI Select is not ready yet — try again in a moment';
      if(!opts.silent){toast(msg);_samLastError=msg;mskRebuild();}return{ok:false,error:msg};
    }
    const points=hasPoints?samSubsamplePoints(m.aiPoints).map(p=>({x:p.nx,y:p.ny,positive:p.positive})):null;
    // SAM 2.1 for scribbles AND rectangles once its encode has landed (measured clearly more accurate, F4);
    // a saved recipe that names a backend keeps it.
    const useSam2=opts.preferredBackend?/^sam2_/.test(opts.preferredBackend):!!_sam2Token;
    const cmd=aiBox?(useSam2?'sam2_box':'sam_box'):(useSam2?'sam2_points':'sam_points');
    let header,mask;
    const pre=opts.precomputed;
    if(pre&&aiBox&&pre.backend===cmd&&pre.px&&pre.px.length===pre.mtW*pre.mtH){
      // A detected-chip hover already ran this exact box on this backend (mskSceneAdd): same answer, no second inference.
      header={width:pre.mtW,height:pre.mtH};mask=pre.px;
    }else{
      const rect=aiBox?{x1:aiBox.x0,y1:aiBox.y0,x2:aiBox.x1,y2:aiBox.y1}:null;
      const payload=aiBox?{token:useSam2?_sam2Token:_samToken,rect}:{token:useSam2?_sam2Token:_samToken,points};
      const buf=await window.__TAURI__.core.invoke(cmd,payload);
      // Response is framed: [u32 headerLen][json {width,height}][mask bytes, row-major, one per pixel]
      const dv=new DataView(buf);
      const hlen=dv.getUint32(0,true);
      header=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,4,hlen)));
      mask=new Uint8Array(buf,4+hlen);
    }
    if(job&&job.cancelled)return{ok:false,error:'Cancelled',cancelled:true};
    if(curItem()!==item||(opts.expectedItem&&curItem()!==opts.expectedItem))return{ok:false,error:'Photo changed during mask recomputation'};
    if(mask.length!==header.width*header.height){
      const msg='AI Select: mask size mismatch — try scribbling again';
      if(!opts.silent){log(msg,'err');_samLastError=msg;if(typeof toast==='function')toast(msg);mskRebuild();}return{ok:false,error:msg};
    }
    // The model's own soft edge, NOT _samRefineMask's colour matting: measured on a dark dog against a dark wall,
    // matting grew the selection from 6.6% to 54.6% outside the subject and cost ~1.8 s per scribble
    // (docs/plans/mask-tool-fixes.md F2). Edge snapping stays available on demand via Refine edges.
    let refined=mask;
    // Detected people/animals: the matting model's hair/fur alpha inside SAM's edge band (item 14), then the
    // clean-up + photo-guided upsample every one-shot AI raster gets (items 25/26).
    // The matte costs seconds the first time on a photo, so the selection lands at once with SAM's edge and the
    // hair/fur edge follows in place when the matte is ready (only if the mask was not changed meanwhile).
    let edgeLater=false;
    if(m.aiEdge&&!opts.detached){
      const model=await mskMatteModelFor(m.aiEdge),{w:aw,h:ah}=samInputDims(),cached=model&&item&&item._matte&&item._matte[model+'|'+aw+'x'+ah];
      if(cached||opts.edgeNow){const e=await _mskEdgeMatte(item,refined,header.width,header.height,m.aiEdge);if(e)refined=e;}
      else if(model&&aiBox)edgeLater={px:Uint8ClampedArray.from(refined),mtW:header.width,mtH:header.height,backend:cmd};
    }
    // Every SAM result is stored at the mask texture size, edge snapped to the photo (item 25) — except an older mask
    // still holding a model-size raster with manual Paint/Erase on it, whose brush delta must keep matching sizes.
    const T=mskTexDims(),legacy=m.px&&m.px.length&&m.px.length!==T.w*T.h&&m._aiBase;
    if(m.aiUpsample!==false&&!legacy){const f=_mskFinishAiRaster(refined,header.width,header.height,{specks:true});refined=f.px;header={width:f.w,height:f.h};}
    const resolvedMask=m.aiSelectionMode==='background'?_samComplementSubjectMask(refined):refined;
    if(!resolvedMask){
      const msg='AI Background could not be created because the subject mask is empty or covers the entire photo';
      if(!opts.silent){log(msg,'warn');_samLastError=msg;if(typeof toast==='function')toast(msg);mskRebuild();}
      return{ok:false,error:msg};
    }
    // Manual Paint/Erase on an AI mask survives the next scribble: the brush's net change since the last AI
    // result (px - _aiBase) is re-applied on top of the new result instead of being overwritten.
    const _base=m._aiBase,_prev=m.px,_out=Uint8ClampedArray.from(resolvedMask);
    if(_base&&_prev&&_base.length===_prev.length&&_prev.length===_out.length){for(let i=0;i<_out.length;i++){const d=_prev[i]-_base[i];if(d)_out[i]=_out[i]+d;}}
    Object.defineProperty(m,'_aiBase',{value:Uint8ClampedArray.from(resolvedMask),writable:true,enumerable:false,configurable:true});
    m.px=_out;m.mtW=header.width;m.mtH=header.height;
    _mskRecordAIProvenance(m,item,cmd,m.origin==='sky');
    if(opts.detached){m.refineFeather=detachedRefinement.feather;m.refineEdge=detachedRefinement.edge;}
    else{m.refineFeather=0;m.refineEdge=0;}
    delete m._refineCache;
    if(Number.isInteger(m.faceFallbackGroup))await _mskApplyFaceFallback(m,item,m.faceFallbackGroup,!!opts.silent);
    if(!opts.detached){_mskTexDirty=true;_samLastError=null;}
    // "+ Coat" is one button making two masks: the FIRST real segmentation of a coat mask spawns
    // its paired eye-brightness mask right alongside it. Only once — re-scribbling to refine the
    // coat selection later must not keep spawning new eye masks.
    // _mskAddCoatEyeMask may SPLICE the eye mask in just before this one (see its own comment on
    // why — cutting the eye's shape out of the coat's own effect via 'subtract previous'), which
    // shifts this mask's array index. Re-find it so the panel stays on the coat mask the user was
    // just actively scribbling, rather than silently jumping to the newly-inserted Eyes mask.
    if(!opts.detached&&m.origin==='coat'&&!m._coatEyeAdded){m._coatEyeAdded=true;_mskAddCoatEyeMask(m);mskSel=fxState.masks.indexOf(m);}
    if(!opts.detached){if(typeof hapt==='function')hapt();mskRebuild();fxUpdate();renderPreview();fxHistoryPush();}
    if(edgeLater){const stored=m.px;
      // Bounded re-entry, not a retry loop: the inner call passes edgeNow:true, so it applies the matte
      // in place and never sets edgeLater again — at most one follow-up is ever pending per scribble.
      mskMatteModelFor(m.aiEdge).then(md=>_mskMatteFor(item,md)).then(()=>{
        if(curItem()===item&&fxState.masks.includes(m)&&m.px===stored&&_samNormalizeBox(m.aiBox))return samRunPoints(m,{silent:true,precomputed:edgeLater,edgeNow:true});
      }).catch(e=>log('Edge matting skipped — '+(e&&e.message||e),'warn'));}
    return{ok:true,width:header.width,height:header.height};
  }catch(e){
    const msg='AI Select failed — '+(e&&e.message||e);
    if(!opts.silent){log(msg,'err');_samLastError=msg;
      if(typeof toast==='function')toast(msg);
      mskRebuild();}
    return{ok:false,error:msg};
  }finally{
    endActivity();if(job)job.done();
  }
}