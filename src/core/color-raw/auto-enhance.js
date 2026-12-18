// ── Auto-enhance ───────────────────────────────────────────────────────────────
let _autoEnh=null; // values the last Auto-enhance applied; a second click while they still hold resets Light
const _AE_IDS=['sl-adj-exp','sl-adj-bl','sl-adj-wh','sl-adj-temp','sl-adj-tint','sl-adj-hi','sl-adj-sh','sl-adj-con','sl-adj-vib'];
// Pure rules/features/ridge model live in src/ts/color/auto-enhance.ts.
function autoEnhance(){
  const src=fxWork||fxImg;if(!src){log('Load an image first','warn');return;}
  const aeBtn=document.querySelector('[onclick="autoEnhance()"]');
  if(_autoEnh&&_AE_IDS.every((id,i)=>+document.getElementById(id)?.value===_autoEnh[i])){_autoEnh=null;aeBtn?.classList.remove('on');fxResetSection('adjust');return;}
  const sw=src.naturalWidth||src.width,sh0=src.naturalHeight||src.height;
  const mw=Math.min(sw,128),mh=Math.max(1,(mw*sh0/sw)|0); // 128 px: the learned model was fitted on 128 px thumbnails
  const tc=document.createElement('canvas');tc.width=mw;tc.height=mh;
  tc.getContext('2d').drawImage(src,0,0,mw,mh);
  const P=autoEnhanceParams(tc.getContext('2d').getImageData(0,0,mw,mh).data);
  const setSlider=(id,v)=>{const el=document.getElementById(id);if(el)el.value=v;};
  setSlider('sl-adj-exp',P.exp);setSlider('sl-adj-bl',P.bl);setSlider('sl-adj-wh',P.wh);
  setSlider('sl-adj-temp',P.temp);setSlider('sl-adj-tint',P.tint);
  setSlider('sl-adj-hi',P.hi);setSlider('sl-adj-sh',P.sh);setSlider('sl-adj-con',P.con);setSlider('sl-adj-vib',P.vib);
  const tg=document.getElementById('tg-adjust');if(!tg.classList.contains('on'))toggleFX('adjust');
  _autoEnh=[P.exp,P.bl,P.wh,P.temp,P.tint,P.hi,P.sh,P.con,P.vib];aeBtn?.classList.add('on');
  fxUpdate();
  log(`Auto-enhance: exp ${P.exp}, highlights ${P.hi}, shadows ${P.sh}, contrast ${P.con}, blacks ${P.bl}, whites ${P.wh}, vibrance ${P.vib}, temp ${P.temp}, tint ${P.tint}`,'ok');
}