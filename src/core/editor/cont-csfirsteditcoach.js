function csFirstEditCoach(stage){
  const copy={
    look:['Choose a film look','Open <b>Looks</b> and choose a film look. The look is an editable starting point; your source photo stays unchanged.','Show looks'],
    compare:['Compare with the original','Press and hold <b>Show original</b> (or hold Space) to compare the unedited photo.','Show original'],
    export:['Export your edit','Open <b>Output</b> and export a copy. On desktop the success message includes <b>Show in Finder/Explorer</b>; in a browser, the file goes to your browser downloads.','Show output options']
  }[stage];
  if(!copy)return;
  const [title,body,action]=copy;
  _csModal(`First edit · ${stage==='look'?'1':stage==='compare'?'2':'3'} of 3`,
    `<p style="margin:0 0 14px;font-size:13px;color:var(--mut)">${body}</p><div class="btn-row" style="justify-content:flex-end;gap:8px"><button type="button" class="btn bgh" data-guide-skip>Skip guide</button><button type="button" class="btn bpri" data-guide-action>${action}</button></div>`);
  const ov=document.getElementById('cs-modal-ov');
  ov.querySelector('[data-guide-skip]').onclick=()=>{ov.__csClose?ov.__csClose():ov.remove();csFirstEditSkip();};
  ov.querySelector('[data-guide-action]').onclick=()=>{
    if(ov.__csClose)ov.__csClose(false);else ov.remove();
    if(stage==='look'){switchTab('fx');fxSection('looks');}
    else if(stage==='compare')csFirstEditCompareDemo();
    else{switchTab('fx');if(document.body.classList.contains('sk2')&&typeof sk2ExportOpen==='function')sk2ExportOpen();else fxSection('export');}
  };
}
function csFirstEditPhotoOpened(){
  if(!csFirstEditGuideEnabled()||csFirstEditStage()==='skipped'||csFirstEditStage()==='complete')return;
  csFirstEditSetStage('look');csFirstEditCoach('look');
}
function csFirstEditLookApplied(){if(csFirstEditGuideEnabled()&&csFirstEditStage()==='look'){csFirstEditSetStage('compare');csFirstEditCoach('compare');}}
function csFirstEditCompareShown(){
  if(!csFirstEditGuideEnabled()||csFirstEditStage()!=='compare')return;
  csFirstEditSetStage('export');setTimeout(()=>csFirstEditCoach('export'),250);
}
function csFirstEditCompareDemo(){
  if(!fxImages.length){csFirstEditSetStage('look');csFirstEditCoach('look');return;}
  fxCompare=true;renderPreview();requestAnimationFrame(()=>setTimeout(()=>{if(fxCompare){fxCompare=false;renderPreview();}},1400));
}
function csFirstEditFinish(){if(csFirstEditStage()!=='export')return false;csFirstEditSetStage('complete');return true;}
function tourMaybeShow(){
  if(window.__csCoiReloadExpected)return;
  if(document.body.classList.contains('mobile-fx')||document.body.classList.contains('oms-unified')||window.innerWidth<=700||(window.MobileLibrary&&window.MobileLibrary.isOpen()))return;
  try{
    if(localStorage.getItem(_TOUR_KEY))return;
    if(typeof fxImages!=='undefined'&&fxImages&&fxImages.length)return; // already mid-session, not a new user
    localStorage.setItem(_TOUR_KEY,'1');localStorage.setItem('chromasmith-newuser-v2','1');
    document.body.classList.add('cs-adv-hidden');
  }catch(e){return;}
  _csModal('Welcome to <span class="cs-nowrap">Oh My Snaps</span>',tourHtml());
  tourBind();
}
window.chromasmithShowTour=function(){_csModal('Welcome to <span class="cs-nowrap">Oh My Snaps</span>',tourHtml());tourBind();}; // manual replay (Help menu / palette) — bypasses the once-only flag
window.chromasmithShowShortcuts=csOpenShortcuts;