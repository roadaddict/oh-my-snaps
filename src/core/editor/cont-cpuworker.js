function _cpuRun(fnName,args,transfer){
  return typeof window.__csCpuRun==='function'
    ?window.__csCpuRun(fnName,args,transfer)
    :Promise.reject(new Error('CPU worker bridge unavailable'));
}
const _dcpCache={},_dcpLutCache={};
// cameraPrefix: the vendor/dcp/ filename prefix (see cameraDcpPrefix), REQUIRED now — a photo
// with no matching bundled camera profile must never silently fall back to the Panasonic
// files (that was the original bug: every camera got the DC-S9 profile applied to it).
// source: 'bundled' (default, fetch() from vendor/dcp/ — unchanged) or one of dcp_store.rs's own
// source strings ('user-camera'/'system-camera'/'adobe-standard', ROADMAP.md's F1) — a real
// Adobe Camera Raw / DNG Converter profile already installed on this machine, read in place via
// Tauri IPC instead of fetch(). Bundled always wins when it matches (resolveDcpSource never
// returns a disk source unless the bundled 2-camera table already missed), so this is additive.
async function getDcpLUT(cameraPrefix,name,iso,source){
  if(!cameraPrefix)throw new Error('no bundled DCP profile for this camera');
  source=source||'bundled';
  const cacheKey=source+':'+cameraPrefix+'|'+name;
  const key=cacheKey+'@'+(iso||200);
  if(_dcpLutCache[key])return _dcpLutCache[key];
  if(!_dcpCache[cacheKey]){
    let buf;
    if(source==='bundled'){
      let r;
      try{
        r=await fetch('vendor/dcp/'+cameraPrefix+' Camera '+name+'.dcp');
        if(!r.ok&&name!=='Standard'){ // this camera doesn't have that specific style — fall back to its Standard
          r=await fetch('vendor/dcp/'+cameraPrefix+' Camera Standard.dcp');
        }
      }catch(e){throw new Error('Failed to load camera profile: '+errStr(e))}
      if(!r.ok)throw new Error('DCP profile fetch failed: '+cameraPrefix+' '+name+' ('+r.status+')');
      try{buf=await r.arrayBuffer();}catch(e){throw new Error('Failed to load camera profile: '+errStr(e))}
    }else{
      // Same "this camera doesn't have that specific style — fall back to Standard" retry the
      // bundled fetch() path above does, for parity on the Camera/ tree (multiple real styles
      // per camera, same as vendor/dcp/). Adobe Standard's flat tree only ever has 'Standard'
      // (see resolveDcpSource/dcp_store.rs's DcpProfileSet.styles), so the retry there is a
      // guaranteed no-op — harmless, not worth special-casing out.
      try{
        const bytes=await window.__TAURI__.core.invoke('read_dcp_file',{source,prefix:cameraPrefix,style:name});
        buf=new Uint8Array(bytes).buffer;
      }catch(e){
        if(name==='Standard')throw new Error('Failed to load installed camera profile: '+errStr(e));
        try{
          const bytes=await window.__TAURI__.core.invoke('read_dcp_file',{source,prefix:cameraPrefix,style:'Standard'});
          buf=new Uint8Array(bytes).buffer;
        }catch(e2){throw new Error('Failed to load installed camera profile: '+errStr(e2))}
      }
    }
    _dcpCache[cacheKey]=parseDCP(buf,cameraPrefix+' Camera '+name+'.dcp');
  }
  // Off the main thread (see _cpuRun): 274,625 iterations of the DNG pipeline froze the UI for
  // the whole bake on every RAW load / profile change. parseDCP's output is plain arrays and
  // numbers, so it structured-clones into the worker as-is; nothing is transferred, because
  // _dcpCache keeps the parsed profile for the next profile switch.
  const lut=await _cpuRun('bakeDcpLUT',[_dcpCache[cacheKey],dcpFit(iso,cameraPrefix)]);
  _dcpLutCache[key]=lut;return lut;
}
// HDR from RAW (ROADMAP 13/14's replacement — see gainmap.rs's own header): CIRAWFilter was
// measured directly against a real RW2 and does nothing for this camera's files (its own
// extendedDynamicRangeAmount reads back identical at 0 and 1), so the source of a RAW's HDR
// headroom has to be OUR decode, not Core Image's RAW pipeline. It's already computed here and
// already thrown away: CLAUDE.md §7 records the DCP LookTable as "TABLE-INDEX clamps only, values
// extended-range" — the trilinear-sampled c00..c11 below can genuinely exceed 1.0 before the
// `+0.5` write clamps it to 255. HR_MAX_STOPS caps how much of that gets carried into the export.
const HR_MAX_STOPS=2; // 4x — beyond this a photo's own highlights are noise, not real detail
// sRGB OETF (gamma ENCODE). Needed because Core Image gamma-DECODES an untagged 8-bit PNG on
// load before any filter sees it — measured directly (desktop's gainmap_from_map_probe.rs): a
// raw linear byte of 128/255 (intended 2.506x at 2 stops) wrote back reading only 1.647x, which
// matches the sRGB EOTF almost exactly. Encoding here cancels that decode out on the Rust side.
function _srgbEncode(v){return v<=0.0031308?v*12.92:1.055*Math.pow(v,1/2.4)-0.055;}
function hrByteForHeadroom(maxV){
  if(maxV<=1)return 0;
  const norm=Math.min(1,Math.log2(maxV)/HR_MAX_STOPS);
  return Math.round(255*_srgbEncode(norm));
}
function applyDcpLUT(u16,w,h,lut,hrOut,extOut){ // u16: interleaved RGB Uint16, linear camera space
  // extOut (ROADMAP.md R1, optional Float32Array(w*h*3)): the SAME per-pixel `v` this loop
  // already computes, before `rgba`'s *255+quantize-and-clamp throws away anything above 1.0.
  // This is the actual fix for "scene-referred only pays when the source has headroom" — RAW
  // yes, an 8-bit JPEG mostly not: `v` genuinely exceeds 1.0 for a real blown sky/window once
  // bakeDcpLUT's own upper clamp was removed (see that function's comment), and until this
  // point in the pipeline that headroom was being computed and then unconditionally discarded.
  const N=lut.n,L=lut.data,NM=N-1,rgba=new Uint8ClampedArray(w*h*4);
  const sc=NM/65535;
  for(let i=0,j=0;i<w*h;i++){
    const fr=u16[3*i]*sc,fg=u16[3*i+1]*sc,fb=u16[3*i+2]*sc;
    const r0=Math.min(fr|0,NM-1),g0=Math.min(fg|0,NM-1),b0=Math.min(fb|0,NM-1);
    const rf=fr-r0,gf=fg-g0,bf=fb-b0;
    let maxV=0;
    for(let k=0;k<3;k++){
      const q=(rr,gg,bb)=>L[3*((bb*N+gg)*N+rr)+k]; // baked order: b outer, g, r inner
      const c00=q(r0,g0,b0)*(1-rf)+q(r0+1,g0,b0)*rf, c10=q(r0,g0+1,b0)*(1-rf)+q(r0+1,g0+1,b0)*rf,
            c01=q(r0,g0,b0+1)*(1-rf)+q(r0+1,g0,b0+1)*rf, c11=q(r0,g0+1,b0+1)*(1-rf)+q(r0+1,g0+1,b0+1)*rf;
      const v=(c00*(1-gf)+c10*gf)*(1-bf)+(c01*(1-gf)+c11*gf)*bf;
      if(hrOut&&v>maxV)maxV=v;
      if(extOut)extOut[3*i+k]=v;
      rgba[j+k]=255*v+0.5;
    }
    // ⚠️ Computed for free in the SAME loop that already runs for every RAW load, never a
    // second pass — the headroom map costs nothing extra unless hrOut is actually supplied.
    if(hrOut)hrOut[i]=hrByteForHeadroom(maxV);
    rgba[j+3]=255;j+=4;
  }
  return rgba;
}

// Camera profile carried INSIDE a DNG (iPhone/Pixel/Samsung/converted files): a DCP-shaped object
// for bakeDcpLUT built from the file's own tags — ForwardMatrix, else ColorMatrix inverted and
// adapted D65→D50 — plus its ProfileToneCurve and Look/HueSatMap table when present. Returns null
// for anything that isn't a DNG carrying a usable matrix (caller falls back to LibRaw sRGB).