// ── one-tap looks gallery (live thumbnails of the loaded photo through each preset) ──
// Decoded-LUT cache. ⚠️ LRU-CAPPED, and that cap is the point: each entry is a
// Float32Array(33³*3) = 431 KB, so the old unbounded object retained ~49 MB once the gallery
// had rendered all 113 looks — for thumbnails that are never looked at again. A Map preserves
// insertion order, so "oldest key" is just keys().next().
const _presetLutCache=new Map();
const PRESET_LUT_CACHE_MAX=24;                 // ~10 MB, comfortably more than one screenful
async function presetLut(key){
  const hit=_presetLutCache.get(key);
  if(hit){_presetLutCache.delete(key);_presetLutCache.set(key,hit);return hit;} // refresh recency
  const lut=lutFromBytes(await presetBytes(key));
  _presetLutCache.set(key,lut);
  while(_presetLutCache.size>PRESET_LUT_CACHE_MAX)_presetLutCache.delete(_presetLutCache.keys().next().value);
  return lut;
}
// Category filter for the gallery/grid — 113 built-in looks need grouping to stay scannable.
// 'All' shows every category with section-header dividers; picking a chip narrows to just that
// category (Original stays visible either way so you can always get back to no-LUT).
let fxLookCatFilter=window.__TAURI__?'User Looks':((()=>{try{return(JSON.parse(localStorage.getItem('csFavLooks')||'[]')||[]).length>0?'Favourites':'All';}catch(_){return 'All';}})()),fxLookSearch=''; // desktop opens on user looks; web/mobile opens on Favourites when saved
// Free-text filter beside the chips. At 113 looks the categories alone stopped being enough —
// finding "portra 800" meant knowing it lives under C41 Still and then reading the whole group.
// Subsequence match on the pretty name, same forgiving rule the ⌘K palette uses.
let _lookSearchT=0;
function fxLookSearchChanged(v){
  fxLookSearch=(v||'').trim().toLowerCase();
  clearTimeout(_lookSearchT);_lookSearchT=setTimeout(buildLookGallery,120); // E6: one rebuild per typing burst, not per keystroke
}
// E6: rendered thumbnails survive gallery rebuilds. Keyed by look key inside a cache that is tied to the
// current source pixels (size + content hash of the 132px thumbnail source), so a photo switch, crop or
// geometry change produces a different signature and starts a fresh cache.
let _lookThumbCache={sig:'',map:new Map()};
function _lookThumbs(px,w,h){
  let hh=2166136261;for(let i=0;i<px.length;i++)hh=Math.imul(hh^px[i],16777619);
  const sig=w+'x'+h+':'+(hh>>>0);
  if(_lookThumbCache.sig!==sig)_lookThumbCache={sig,map:new Map()};
  return _lookThumbCache.map;
}
function _lookMatches(key){
  if(!fxLookSearch)return true;
  const hay=prettyLUT(key).toLowerCase();
  let i=0;for(const ch of fxLookSearch){i=hay.indexOf(ch,i);if(i<0)return false;i++;}
  return true;
}
function buildLookCatChips(){
  const host=document.getElementById('fx-looks-cats');if(!host)return;
  const dh=window.__omsDehancer;
  const specials=window.csLookSpecials?csLookSpecials():[];
  const baseCats=dh?.curated?dh.curated.map(c=>c.name):groupedLutKeys().map(([c])=>c);
  const nonFavSpecials=specials.filter(c=>c!=='Favourites');
  const hasFav=specials.includes('Favourites');
  const cats=['All',...(dh?['Dehancer']:[]),...baseCats,...nonFavSpecials,'Custom',...(hasFav?['Favourites']:[])];
  if(!cats.includes(fxLookCatFilter))fxLookCatFilter='All';
  host.innerHTML='';
  const heartSvg='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20.4s-7.4-4.7-9.2-9C1.2 7.6 3.5 4 7.2 4c2 0 3.7 1.1 4.8 2.8C13.1 5.1 14.8 4 16.8 4c3.7 0 6 3.6 4.4 7.4-1.8 4.3-9.2 9-9.2 9z"/></svg>';
  cats.forEach(c=>{
    const b=document.createElement('button');
    const isFav=c==='Favourites';
    b.className='btn bgh oms-cat-tab'+(isFav?' oms-cat-heart':'')+(c===fxLookCatFilter?' on':'');
    b.dataset.lookCat=c;
    if(isFav){b.innerHTML=heartSvg;b.setAttribute('aria-label','Favourites');b.title='Favourites';}
    else{b.textContent=c;}
    b.setAttribute('aria-pressed',String(c===fxLookCatFilter));
    b.onclick=()=>{fxLookCatFilter=c;buildLookCatChips();buildLookGallery();};
    host.appendChild(b);
    if(c===fxLookCatFilter&&host.scrollWidth>host.clientWidth)requestAnimationFrame(()=>{host.scrollLeft=Math.max(0,b.offsetLeft-host.clientWidth/2+b.offsetWidth/2);});
  });
}
// Coalesced and deferred: the thumbnails read the working image back (getPx -> getImageData), which in WKWebView
// waits for every queued GL render. Called straight from a photo open / recipe restore that read was a ~260 ms
// freeze in the middle of the reveal (measured live). So wait for the GPU to drain and for an idle moment, and run
// one rebuild for any burst of calls. Shared state (_gen/_io/_reseed) stays on buildLookGallery.
function buildLookGallery(){
  if(buildLookGallery._pending)return;
  buildLookGallery._pending=true;
  const go=()=>{buildLookGallery._pending=false;_buildLookGalleryNow();};
  const next=()=>typeof requestAnimationFrame==='function'&&!document.hidden?requestAnimationFrame(go):setTimeout(go,0);
  if(typeof fxGpuIdle==='function')fxGpuIdle(next);else next();
}
function _buildLookGalleryNow(){
  const host=document.getElementById('fx-looks'),ctrl=document.getElementById('fx-looks-ctrl');
  if(!host||!ctrl)return;
  const work=fxWork||fxImg;
  // Empty state: with no photo the preset grid can't render, and the panel used to show nothing.
  let empty=document.getElementById('fx-looks-empty');
  if(!empty){empty=document.createElement('div');empty.id='fx-looks-empty';empty.textContent='Open a photo to pick a look.';empty.style.cssText='margin-top:14px;font-size:var(--fs-2);color:var(--mut)';ctrl.parentNode.insertBefore(empty,ctrl);}
  empty.hidden=!!work;
  if(!work){ctrl.style.display='none';return;}
  ctrl.style.display='block';host.innerHTML='';
  buildLookCatChips();
  let pxd;try{pxd=getPx(work,132);}catch(e){ctrl.style.display='none';return;}
  const{px,w,h}=pxd,cur=(document.getElementById('sel-lut')||{}).value||'',thumbs=_lookThumbs(px,w,h);
  // entries: mix of ['val','label',optionalStockSpec] cells and ['__hdr__','Category Name'] dividers.
  // Curated catalog removes 3x-5x duplicates & experimental clutter from the UI while leaving all
  // LUT_META keys + vendor/luts/*.bin files untouched for legacy recipes and power-user search.
  const dh=window.__omsDehancer;
  const dhKeys=dh?.keys;
  const curated=dh?.curated;
  const displayName=k=>(dh?.displayName&&dh.displayName(k))||prettyLUT(k);
  const groups=groupedLutKeys();
  let entries=[['','Original']];
  if(fxLookSearch){
    const seen=new Set();
    if(dh){
      const dl=dh.looks.filter(l=>_lookMatches(l.key)||l.label.toLowerCase().includes(fxLookSearch));
      if(dl.length){entries.push(['__hdr__','Dehancer']);dl.forEach(l=>{seen.add(l.key);entries.push(['p:'+l.key,l.shortName,l.stockSpec]);});}
    }
    if(curated){
      curated.forEach(cat=>{
        const ls=cat.looks.filter(l=>!seen.has(l.key)&&(_lookMatches(l.key)||l.label.toLowerCase().includes(fxLookSearch)));
        if(ls.length){entries.push(['__hdr__',cat.name]);ls.forEach(l=>{seen.add(l.key);entries.push(['p:'+l.key,l.label]);});}
      });
    }
    const legacy=[];
    groups.forEach(([,keys])=>keys.forEach(k=>{if(!seen.has(k)&&_lookMatches(k)){seen.add(k);legacy.push(k);}}));
    if(legacy.length){entries.push(['__hdr__','Archive']);legacy.forEach(k=>entries.push(['p:'+k,prettyLUT(k)]));}
  }else if(fxLookCatFilter==='Dehancer'&&dh){
    dh.looks.forEach(l=>entries.push(['p:'+l.key,l.shortName,l.stockSpec]));
  }else if(fxLookCatFilter==='Custom'){
    entries=[['__act_import__','Import'],['__act_save__','Save'],['','Original']];
    const usr=window.csLookSpecialKeys?csLookSpecialKeys('User Looks'):[];
    (usr||[]).forEach(k=>entries.push(['p:'+k,displayName(k)]));
  }else if(fxLookCatFilter==='All'){
    if(curated){
      curated.forEach(cat=>{
        if(!cat.looks.length)return;
        entries.push(['__hdr__',cat.name]);
        cat.looks.forEach(l=>entries.push(['p:'+l.key,l.label]));
      });
    }else{
      groups.forEach(([cat,keys])=>{
        const ks=keys.filter(k=>!dhKeys||!dhKeys.has(k));
        if(!ks.length)return;
        entries.push(['__hdr__',cat]);
        ks.forEach(k=>entries.push(['p:'+k,displayName(k)]));
      });
    }
  }else{
    const curCat=curated&&curated.find(c=>c.name===fxLookCatFilter);
    if(curCat){
      curCat.looks.forEach(l=>entries.push(['p:'+l.key,l.label]));
    }else{
      const sp=window.csLookSpecialKeys?csLookSpecialKeys(fxLookCatFilter):null;
      const grp=sp?[fxLookCatFilter,sp]:groups.find(([cat])=>cat===fxLookCatFilter);
      (grp?grp[1]:[]).forEach(k=>{const spec=dh?.get?.(k)?.stockSpec;entries.push(['p:'+k,displayName(k),spec]);});
      if(fxLookCatFilter==='Favourites'&&entries.length===1)entries.push(['__hint__','Star any look to pin your favourites here.']);
    }
  }
  // Cells are created immediately (so layout/click targets exist), but a cell only RENDERS once
  // it scrolls into view. This used to queue one requestAnimationFrame per entry unconditionally
  // — at 113 looks that is ~113 frames (≈1.9s) of thumbnail work on every photo load, crop apply
  // and geometry undo, almost all of it for cells below the fold. Same IntersectionObserver
  // pool pattern the Library grid already uses for its own thumbs (library-ui.js _thumbIO), plus
  // a small per-frame batch so a fast scroll doesn't render one cell per frame.
  // A rebuild during rendering (gen check) abandons the stale queue.
  const gen=(buildLookGallery._gen=(buildLookGallery._gen||0)+1);
  if(buildLookGallery._io)buildLookGallery._io.disconnect();
  const queue=[];
  let pumping=false;
  const io=buildLookGallery._io=(typeof IntersectionObserver==='function')
    ? new IntersectionObserver(ents=>{
        ents.forEach(e=>{
          if(!e.isIntersecting||e.target._lookDone)return;
          e.target._lookDone=true;              // one render per cell, ever — _reseed may have claimed it
          io.unobserve(e.target);
          queue.push(e.target._lookJob);
        });
        pump();
      },{root:null,rootMargin:'300px 300px'})     // start a screenful early so scrolling feels instant
    : null;
  const MARGIN=300;
  // ⚠️ An IntersectionObserver delivers NOTHING while document.visibilityState is 'hidden', and
  // the Looks card is display:none in single-section layouts — so relying on the observer alone
  // left the gallery permanently blank in exactly two real cases: a gallery built in a
  // background tab, and one built while its own section was closed. Both were reproduced.
  // So: seed synchronously from getBoundingClientRect (deterministic, works hidden or not) and
  // let the observer handle only the cells that scroll in later. A zero-size rect means the
  // element is not laid out at all — it must NOT count as visible, or every cell in a
  // display:none card would qualify and we would be back to rendering all 113 eagerly.
  // ⚠️ If the viewport height reads as 0 — an offscreen/hidden host, a headless pane, a
  // not-yet-laid-out embed — every cell would test as "below the fold" and the gallery would
  // stay blank FOREVER. The old eager version could not fail that way, so the degenerate case
  // must fall back to it: no usable viewport => treat every laid-out cell as visible.
  const vh=()=>window.innerHeight||(document.documentElement&&document.documentElement.clientHeight)||0;
  const vw=()=>window.innerWidth||(document.documentElement&&document.documentElement.clientWidth)||0;
  const nearView=el=>{
    const r=el.getBoundingClientRect();
    if(!(r.width>0&&r.height>0))return false;    // not laid out at all (display:none card)
    const h=vh(),w=vw();
    if(h<=0)return true;                          // no usable viewport — render rather than hide
    if(w>0&&!(r.right>-MARGIN&&r.left<w+MARGIN))return false;
    return r.bottom>-MARGIN&&r.top<h+MARGIN;
  };
  buildLookGallery._reseed=()=>{
    if(gen!==buildLookGallery._gen||!io)return;
    let added=0;
    host.querySelectorAll('.look-cell').forEach(cell=>{
      if(!cell._lookJob||cell._lookDone||!nearView(cell))return;
      cell._lookDone=true;io.unobserve(cell);queue.push(cell._lookJob);added++;
    });
    if(added)pump();
  };
  const RENDER_PER_FRAME=5;
  async function pump(){
    if(pumping)return;pumping=true;
    while(queue.length){
      if(gen!==buildLookGallery._gen){pumping=false;return;} // gallery rebuilt — drop the queue
      for(let n=0;n<RENDER_PER_FRAME&&queue.length;n++){
        const job=queue.shift();if(!job)continue;
        try{
          const out=job.val?applyLUTtoPx(px,await presetLut(job.val.slice(2))):px;
          if(gen!==buildLookGallery._gen){pumping=false;return;}
          const od=new Uint8ClampedArray(out);
          job.cv.getContext('2d').putImageData(new ImageData(od,w,h),0,0);
          job.cv.parentElement&&job.cv.parentElement.classList.add('look-ready');
          if(job.val){thumbs.set(job.val,od);if(thumbs.size>300)thumbs.delete(thumbs.keys().next().value);}
        }catch(e){
          // A vendor/luts fetch can fail (offline before the warm-up finished). Leave the cell
          // blank and label it rather than killing the rest of the queue.
          job.cv.parentElement&&job.cv.parentElement.classList.add('look-cell-err');
        }
      }
      await new Promise(r=>requestAnimationFrame(r));
    }
    pumping=false;
  }
  let curCat=fxLookCatFilter==='All'?'':fxLookCatFilter;
  entries.forEach(([val,label,stockSpec])=>{
    if(val==='__hdr__'){
      const hdr=document.createElement('div');hdr.className='look-cat-hdr';hdr.textContent=label;curCat=label;
      host.appendChild(hdr);return;
    }
    if(val==='__hint__'){
      const hint=document.createElement('div');hint.className='look-empty-hint';hint.textContent=label;
      host.appendChild(hint);return;
    }
    if(val==='__act_import__'||val==='__act_save__'){
      const btn=document.createElement('button');btn.type='button';btn.className='look-cell oms-look-action-tile';
      const isImp=val==='__act_import__';
      btn.setAttribute('aria-label',isImp?'Import .cube or .xmp preset':'Save current edits as a custom look');
      btn.innerHTML='<span class="oms-look-act-box">'+(isImp?'<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M12 12v6"/><path d="m15 15-3-3-3 3"/></svg><small>.CUBE/.XMP</small>':'<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/><line x1="12" y1="7" x2="12" y2="13"/><line x1="9" y1="10" x2="15" y2="10"/></svg><small>RECIPE</small>')+'</span><span class="look-nm">'+label+'</span>';
      btn.onclick=()=>{
        if(isImp){const f=document.getElementById('fx-lut-file');if(f)f.click();else if(typeof window.importCubeLut==='function')window.importCubeLut();}
        else if(typeof window.fxUserLookSave==='function')window.fxUserLookSave();
        else if(typeof window.presetSave==='function')window.presetSave();
        else if(typeof window.fxMoreMenu==='function')window.fxMoreMenu();
      };
      host.appendChild(btn);return;
    }
    const cell=document.createElement('div');cell.className='look-cell'+(val===cur?' sel':'')+(window.csIsFav&&csIsFav(val)?' fav':'');
    if(val)cell.dataset.lookKey=val;
    const cv=document.createElement('canvas');cv.width=w;cv.height=h;
    cell.appendChild(cv);
    if(val){
      const ov=document.createElement('span');ov.className='look-sel-overlay';ov.setAttribute('aria-hidden','true');
      const mixVal=(document.getElementById('sl-lut-mix')||{}).value||'100';
      ov.innerHTML='<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="7" x2="11" y2="7"/><line x1="15" y1="7" x2="20" y2="7"/><circle cx="13" cy="7" r="2"/><line x1="4" y1="17" x2="7" y2="17"/><line x1="11" y1="17" x2="20" y2="17"/><circle cx="9" cy="17" r="2"/></svg><em class="look-sel-num">'+mixVal+'</em>';
      cell.appendChild(ov);
    }
    const nm=document.createElement('div');nm.className='look-nm';nm.textContent=label;cell.appendChild(nm);
    if(stockSpec){const sp=document.createElement('div');sp.className='look-spec';sp.textContent=stockSpec;cell.appendChild(sp);}
    if(val){const st=document.createElement('button');st.type='button';st.className='look-fav';st.textContent='\u2605';st.title='Favourite';st.setAttribute('aria-label','Favourite '+label);
      st.onclick=e=>{e.stopPropagation();if(window.csToggleFav)csToggleFav(cell,val);};cell.appendChild(st);}
    cell.title=label+(stockSpec?' ('+stockSpec+')':curCat&&val?' — '+curCat:'');
    cell.onclick=()=>{
      // Tap the already-chosen look again: open Strength sub-sheet in unified shell or jump to Strength slider.
      if(val&&cell.classList.contains('sel')){
        if((document.body.classList.contains('mobile-fx')||document.body.classList.contains('oms-unified'))&&typeof window.omsOpenLookStrength==='function'){window.omsOpenLookStrength(val,label);return;}
        const mx=document.getElementById('row-lut-mix');if(mx&&mx.style.display!=='none'){mx.scrollIntoView({block:'nearest',behavior:'smooth'});mx.classList.remove('lk-flash');void mx.offsetWidth;mx.classList.add('lk-flash');return;}
      }
      fxPickLookCell(cell,val);};
    host.appendChild(cell);
    cell._lookJob={val,cv};
    const cached=val&&thumbs.get(val);
    if(cached){cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(cached),w,h),0,0);cell.classList.add('look-ready');cell._lookDone=true;return;} // E6: already rendered for these pixels
    // ⚠️ observe AFTER appendChild — an unattached element never intersects anything, so
    // observing first would leave every cell permanently blank.
    if(io)io.observe(cell);else{cell._lookDone=true;queue.push(cell._lookJob);}
  });
  if(io)buildLookGallery._reseed();              // paint whatever is already on screen, without waiting on the observer
  else pump();                                   // no IntersectionObserver at all: render them all, as before
}
// Shared by click and arrow-key nav so both paths apply the look + update .sel identically.
function fxPickLookCell(cell,val){
  const sel=document.getElementById('sel-lut');if(sel)sel.value=val;selectLUT(val);
  const host=document.getElementById('fx-looks');
  if(host)host.querySelectorAll('.look-cell').forEach(c=>c.classList.remove('sel'));
  cell.classList.add('sel');
  // Clicking a cell doesn't move focus to it (the cell itself has no tabindex — the GRID is
  // the single tab stop, per the wireframe's own #preset-grid tabindex="0"), so without this
  // the host never has focus and a subsequent arrow press falls through to the browser's
  // native "scroll the nearest scrollable ancestor" behaviour instead of reaching our keydown
  // handler at all. Must match the native-scroll (focus-preserving) behaviour, not jump the page.
  if(host&&document.activeElement!==host)host.focus({preventScroll:true});
}
// 3.4.10: arrow keys move the preset selection through the live grid. The column count is
// READ from the grid's own computed style every keypress (grid-template-columns token count)
// rather than hardcoded — .looks-grid is 3 cols by default but 2 cols under .fx-deskb (CSS
// above), and mobile/tablet widths could add more break points later; a hardcoded stride would
// silently navigate diagonally the moment the CSS column count changes.
function initLookGalleryKeyNav(){
  const host=document.getElementById('fx-looks');if(!host||host._kbdWired)return;host._kbdWired=true;
  const liveCols=()=>{
    const tmpl=getComputedStyle(host).gridTemplateColumns.trim();
    const n=tmpl?tmpl.split(/\s+/).length:0;
    return n>0?n:1;
  };
  host.addEventListener('keydown',e=>{
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Enter',' '].includes(e.key))return;
    const cells=[...host.querySelectorAll('.look-cell')];if(!cells.length)return;
    let idx=cells.findIndex(c=>c.classList.contains('kbd-focus'));
    if(idx<0)idx=Math.max(0,cells.findIndex(c=>c.classList.contains('sel')));
    if(e.key==='Enter'||e.key===' '){e.preventDefault();const c=cells[idx];if(window.sk2PeekEnd)window.sk2PeekEnd(true);if(c)fxPickLookCell(c,c._lookJob?c._lookJob.val:'');return;}
    e.preventDefault();
    const cols=liveCols();
    let next=idx;
    if(e.key==='ArrowLeft')next=idx-1;
    else if(e.key==='ArrowRight')next=idx+1;
    else if(e.key==='ArrowUp')next=idx-cols;
    else if(e.key==='ArrowDown')next=idx+cols;
    next=Math.max(0,Math.min(cells.length-1,next));
    cells.forEach(c=>c.classList.remove('kbd-focus'));
    cells[next].classList.add('kbd-focus');
    cells[next].scrollIntoView({block:'nearest'});
    // Swiss v2: arrow keys preview (scrub) a look; Enter/Space or a click commits it.
    if(typeof window.sk2PeekLook==='function')window.sk2PeekLook(cells[next]);
    else fxPickLookCell(cells[next],cells[next]._lookJob?cells[next]._lookJob.val:'');
  });
  host.addEventListener('focusout',()=>{host.querySelectorAll('.look-cell.kbd-focus').forEach(c=>c.classList.remove('kbd-focus'));if(window.sk2PeekEnd)window.sk2PeekEnd();});
}
