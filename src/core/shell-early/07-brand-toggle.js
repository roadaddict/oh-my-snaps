(function(){var b=document.body,L=document.getElementById('cs-tog-lib'),S=document.getElementById('cs-tog-studio');
function sync(){var f=b.classList.contains('lib-full');L.classList.toggle('on',f);S.classList.toggle('on',!f);L.setAttribute('aria-pressed',f);S.setAttribute('aria-pressed',!f)}
new MutationObserver(sync).observe(b,{attributes:true,attributeFilter:['class']});sync();
function go(lib){if(b.classList.contains('lib-full')===lib)return;var t=document.getElementById(lib?'lib-side-tab-library':'lib-side-tab-develop');if(t)t.click();else if(window.chromasmithToggleLibrary)window.chromasmithToggleLibrary()}
L.onclick=function(){if(window.MobileLibrary){MobileLibrary.isOpen()?MobileLibrary.close():MobileLibrary.open();return}go(true)};S.onclick=function(){if(window.MobileLibrary&&MobileLibrary.isOpen())MobileLibrary.close();if(b.classList.contains('cs-page-other')&&typeof switchTab==='function')switchTab('fx');go(false)};
/* Both top bars pad themselves past the brand by --cs-brand-w. It used to be a hand-typed guess per breakpoint (four stacked overrides, all wrong at some width), so the search field slid under the gallery|studio switch. Measure the real brand instead. */
var br=document.getElementById('cs-brand');
function fit(){if(!br||!b.classList.contains('deskx'))return;var r=br.getBoundingClientRect();if(!r.width)return;var base=b.classList.contains('mac-titlebar-overlay')?84:12;b.style.setProperty('--cs-brand-w',Math.max(0,Math.ceil(r.right+16-base))+'px')}
if(window.ResizeObserver&&br)new ResizeObserver(fit).observe(br);
new MutationObserver(fit).observe(b,{attributes:true,attributeFilter:['class']});addEventListener('resize',fit);if(document.fonts&&document.fonts.ready)document.fonts.ready.then(fit);fit();
})();
