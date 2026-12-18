// ── Detection list + raster clean-up helpers (pure helpers live in src/ts/masks/detect-helpers.ts) ──
// Every one-shot AI raster (chips, Auto Subject, Background, Foreground, Landscape, Sky) ends here: speck/pinhole
// clean-up (item 26), optional sky clean-up (21/22), then the fast-guided-filter upsample to the mask texture size
// against the photo (24/25). Returns {px,w,h}.
function _mskFinishAiRaster(px,w,h,opt={}){
  let a=Uint8ClampedArray.from(px);
  if(opt.sky)mskSkyCleanup(a,w,h);
  else if(opt.specks)mskCleanSpecks(a,w,h);
  const T=mskTexDims();
  if(T.w<=w&&T.h<=h)return{px:a,w,h};
  const rgba=mskSourceData(T.w,T.h);
  return{px:mskGuidedUpsample(a,w,h,T.w,T.h,rgba),w:T.w,h:T.h};
}
// One matte per photo and model at AI resolution (non-enumerable on the item, never saved).
async function _mskMatteFor(item,model){
  const img=item&&item.img;if(!img||!window.__TAURI__)return null;
  const{w,h}=samInputDims(),key=model+'|'+w+'x'+h;
  const c=item._matte||(Object.defineProperty(item,'_matte',{value:{},writable:true,configurable:true,enumerable:false}),item._matte);
  if(c[key])return c[key];
  // The pre-warm and a chip click can ask at once: share the one in-flight run (a failure clears it for a retry).
  const pk='_p|'+key;if(c[pk])return c[pk];
  const rgb=mskAiRgb(img,w,h);if(!rgb)return null;
  return c[pk]=(async()=>{try{
    const buf=await _samFramedInvoke('matte_run',{width:w,height:h,model},rgb);
    const dv=new DataView(buf),hlen=dv.getUint32(0,true),hd=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,4,hlen)));
    const body=new Uint8Array(buf,4+hlen);
    if(hd.width!==w||hd.height!==h||body.length!==w*h)throw new Error('unexpected matte size');
    return c[key]={px:Uint8ClampedArray.from(body),w,h};
  }finally{delete c[pk];}})();
}
let _mskMatteModels=null;
async function mskMatteModels(){
  if(_mskMatteModels)return _mskMatteModels;
  try{_mskMatteModels=await window.__TAURI__.core.invoke('matte_models');}catch(e){_mskMatteModels=[];}
  return _mskMatteModels||[];
}
// MODNet is a portrait (people) matting model; ISNet (DIS) is general-object. Pick by what the subject is.
// Subject from detections (Lightroom's Select Subject picks the main subject(s)): every person/animal whose box
// is at least a quarter of the largest one, each segmented from its box with SAM (2.1 when ready — box IoU 0.979),
// edges from the matting model where it agrees. Returns {px,w,h,label} or null when nothing alive was detected.
async function _mskSubjectFromDetections(item,list){
  const area=c=>(c.box.x1-c.box.x0)*(c.box.y1-c.box.y0);
  const live=(list||[]).filter(c=>c.box&&(c.group==='people'||c.group==='animals')).sort((a,b)=>area(b)-area(a));
  if(!live.length)return null;
  // Size alone picked the big out-of-focus dog brushing past the lens over the small sharp one the photo is about:
  // weigh each box by how sharp it is (Laplacian energy inside it) and keep the in-focus ones.
  let sharp=null;try{const W=512,H=Math.max(1,Math.round(512*((item.img&&item.img.height)||1)/((item.img&&item.img.width)||1))),d=mskSourceData(W,H,item.img||fxWork||fxImg);
    if(d)sharp=live.map(c=>mskBoxSharpness(d,W,H,c.box));}catch(_){sharp=null;}
  const main=mskFocusPick(live,sharp).slice(0,6);
  await samEnsureEncoded({silent:true});
  for(let i=0;i<50&&!_sam2Token&&(_sam2Encoding||_samEncoding);i++)await new Promise(r=>setTimeout(r,150));
  if(curItem()!==item)return null;
  const be=_sam2Token?'sam2_box':'sam_box',tok=_sam2Token||_samToken;if(!tok)return null;
  let acc=null,w=0,h=0;
  for(const c of main){
    const b=_samNormalizeBox(c.box);if(!b)continue;
    const buf=await window.__TAURI__.core.invoke(be,{token:tok,rect:{x1:b.x0,y1:b.y0,x2:b.x1,y2:b.y1}});
    const dv=new DataView(buf),hl=dv.getUint32(0,true),hd=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,4,hl)));
    let px=mskClipToBox(new Uint8ClampedArray(new Uint8Array(buf,4+hl)),hd.width,hd.height,c.box);w=hd.width;h=hd.height;
    const e=await _mskEdgeMatte(item,px,w,h,c.group);if(e)px=mskClipToBox(e,w,h,c.box);
    if(!acc)acc=px;else for(let i=0;i<acc.length;i++)if(px[i]>acc[i])acc[i]=px[i];
  }
  if(!acc)return null;
  const kinds=[...new Set(main.map(c=>c.kind))];
  const label=main.length===1?main[0].label.replace(/ \d+$/,''):kinds.length===1?mskDetName(kinds[0])+'s':'Subjects';
  return{px:acc,w,h,label,backend:be};
}
async function mskMatteModelFor(kind){
  const ms=await mskMatteModels();if(!ms.length)return null;
  let want=null;try{want=localStorage.getItem('chromasmithMatteModel');}catch(_){}
  if(want&&ms.includes(want))return want;
  if(kind==='people')return ms.includes('modnet')?'modnet':ms[0];
  return ms.includes('isnet')?'isnet':ms[0];
}
async function _mskEdgeMatte(item,sam,w,h,kind){
  try{
    const model=await mskMatteModelFor(kind);if(!model)return null;
    const mt=await _mskMatteFor(item,model);if(!mt||mt.w!==w||mt.h!==h)return null;
    // band ~1% of the long side: wide enough for hair and fur, too narrow to reach a neighbouring subject.
    return mskMatteInBand(sam,mt.px,w,h,Math.max(3,Math.round(Math.max(w,h)*0.01)));
  }catch(e){log('Edge matting skipped — '+(e&&e.message||e),'warn');return null;}
}