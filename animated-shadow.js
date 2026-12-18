// Decode animation alpha once per asset, at bounded resolution/rate. Native
// canvas.drawImage(HTMLImageElement) exposes the poster, not the playing frame.
// WebP ANMF decoding also works on Safari without the ImageDecoder API.
(function(root){
'use strict';
const MAX_SIDE=224,MAX_SAMPLES=80,MAX_ASSETS=8;
const sourceOf=image=>image?.currentSrc||image?.src||'';
const candidate=src=>/\.(webp|gif|avif|apng)(?:[?#]|$)/i.test(src)||/^data:image\/(webp|gif|avif|apng)[;,]/i.test(src)||/^blob:/i.test(src);
const str=(b,o,n)=>String.fromCharCode(...b.subarray(o,o+n));
const u24=(b,o)=>b[o]+b[o+1]*256+b[o+2]*65536;
const u32=(b,o)=>new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(o,true);
const duration=ms=>ms<=10?100:ms;
function parseWebP(buffer){
 const b=new Uint8Array(buffer);if(b.length<12||str(b,0,4)!=='RIFF'||str(b,8,4)!=='WEBP')return null;
 let width=0,height=0,loops=0;const frames=[];
 for(let o=12;o+8<=b.length;){
  const tag=str(b,o,4),n=u32(b,o+4),p=o+8,end=p+n;if(end>b.length)throw Error('WebP truncado');
  if(tag==='VP8X'&&n>=10){width=u24(b,p+4)+1;height=u24(b,p+7)+1;}
  if(tag==='ANIM'&&n>=6)loops=b[p+4]+256*b[p+5];
  if(tag==='ANMF'&&n>=16){
   const x=u24(b,p)*2,y=u24(b,p+3)*2,w=u24(b,p+6)+1,h=u24(b,p+9)+1,ms=duration(u24(b,p+12)),flags=b[p+15];
   if(!width||!height||x+w>width||y+h>height)throw Error('Quadro WebP inválido');
   frames.push({x,y,w,h,ms,dispose:!!(flags&1),replace:!!(flags&2),payload:b.subarray(p+16,end)});
  }
  o=end+(n&1);
 }
 return frames.length>1?{width,height,loops,frames}:null;
}
function standalone(frame){
 // ALPH+VP8 needs an extended header; VP8L carries its own alpha.
 const payload=frame.payload,extended=str(payload,0,4)==='ALPH',extra=extended?18:0,b=new Uint8Array(12+extra+payload.length+(payload.length&1)),view=new DataView(b.buffer);
 b.set([82,73,70,70],0);view.setUint32(4,b.length-8,true);b.set([87,69,66,80],8);
 if(extended){b.set([86,80,56,88],12);view.setUint32(16,10,true);b[20]=16;
  for(const [offset,value] of [[24,frame.w-1],[27,frame.h-1]]){b[offset]=value&255;b[offset+1]=(value>>8)&255;b[offset+2]=(value>>16)&255;}
 }
 b.set(payload,12+extra);return new Blob([b],{type:'image/webp'});
}
const dimensions=(w,h,maxSide=MAX_SIDE)=>{const s=Math.min(1,maxSide/Math.max(w,h));return {width:Math.max(1,Math.round(w*s)),height:Math.max(1,Math.round(h*s))};};
function samplePixels(canvas,makeCanvas,packed=false){
 if(!packed)return {canvas:capture(canvas,makeCanvas)};
 const {width,height}=canvas,rgba=canvas.getContext('2d').getImageData(0,0,width,height).data,alpha=new Uint8Array(width*height);
 for(let i=0;i<alpha.length;i++)alpha[i]=rgba[i*4+3];
 return {alpha,width,height};
}
function releaseSample(sample){if(sample.canvas)sample.canvas.width=sample.canvas.height=1;sample.alpha=null;}
function capture(canvas,makeCanvas){
 const copy=makeCanvas(canvas.width,canvas.height),ctx=copy.getContext('2d');ctx.drawImage(canvas,0,0);
 ctx.globalCompositeOperation='source-in';ctx.fillStyle='#000';ctx.fillRect(0,0,copy.width,copy.height);return copy;
}
async function bitmapFor(blob,w,h){
 if(typeof root.createImageBitmap==='function'){
  try{return await root.createImageBitmap(blob,{resizeWidth:w,resizeHeight:h,resizeQuality:'medium'});}catch{try{return await root.createImageBitmap(blob);}catch{}}
 }
 if(typeof root.Image!=='function')throw Error('Decodificador indisponível');
 const url=root.URL.createObjectURL(blob);
 try{return await new Promise((resolve,reject)=>{const image=new root.Image();image.onload=()=>resolve(image);image.onerror=reject;image.src=url;});}finally{root.URL.revokeObjectURL(url);}
}
const yieldTask=()=>new Promise(resolve=>setTimeout(resolve,0));
async function decodeWebP(parsed,{makeCanvas,decodeBitmap=bitmapFor,yieldFrame=yieldTask,isCancelled=()=>false,maxSide=MAX_SIDE,packed=false}){
 const {width,height,frames,loops}=parsed,size=dimensions(width,height,maxSide);
 // Compose WebP patches on the native pixel grid (bounded to 1024 px for
 // large assets), then downsample the completed frame once. Fractional
 // clearRect/drawImage on the tiny overview mask erases thin equipment at
 // different edges as the encoder changes its ANMF rectangles.
 const work=dimensions(width,height,Math.max(1024,maxSide)),canvas=makeCanvas(work.width,work.height),ctx=canvas.getContext('2d');
 const sample=makeCanvas(size.width,size.height),sampleCtx=sample.getContext('2d',{willReadFrequently:packed}),sx=work.width/width,sy=work.height/height;
 const rect=f=>{const x=Math.round(f.x*sx),y=Math.round(f.y*sy);return [x,y,Math.max(1,Math.round((f.x+f.w)*sx)-x),Math.max(1,Math.round((f.y+f.h)*sy)-y)];};
 const total=frames.reduce((n,f)=>n+f.ms,0),interval=Math.max(85,total/MAX_SAMPLES),samples=[];let elapsed=0,next=0,previous;
 try{
  for(let i=0;i<frames.length;i++){
   if(isCancelled())throw Error('Cancelado');
   const f=frames[i],r=rect(f);
   if(previous?.dispose)ctx.clearRect(...rect(previous));
   if(f.replace)ctx.clearRect(...r);
   const bitmap=await decodeBitmap(standalone(f),r[2],r[3]);
   try{ctx.drawImage(bitmap,...r);}finally{bitmap.close?.();}
   if(i===0||next<elapsed+f.ms||i===frames.length-1){
    if(samples.length>=MAX_SAMPLES+1){releaseSample(samples.pop());}
    sampleCtx.clearRect(0,0,size.width,size.height);sampleCtx.drawImage(canvas,0,0,size.width,size.height);
    samples.push({time:elapsed,id:i,...samplePixels(sample,makeCanvas,packed)});while(next<elapsed+f.ms)next+=interval;
   }
   elapsed+=f.ms;previous=f;if(i%4===3)await yieldFrame();
  }
  return {samples,total,loops};
 }catch(e){for(const s of samples)releaseSample(s);throw e;}finally{canvas.width=canvas.height=sample.width=sample.height=1;}
}
async function decodeOther(blob,{makeCanvas,isCancelled=()=>false,maxSide=MAX_SIDE,packed=false}){
 if(typeof root.ImageDecoder!=='function'||!blob.type||!await root.ImageDecoder.isTypeSupported(blob.type))return null;
 const decoder=new root.ImageDecoder({data:await blob.arrayBuffer(),type:blob.type,preferAnimation:true}),samples=[];let total=0,next=0;
 try{
  await decoder.tracks.ready;const track=decoder.tracks.selectedTrack;if(!track?.animated||track.frameCount<2)return null;
  const stride=Math.max(1,Math.ceil(track.frameCount/MAX_SAMPLES));
  for(let i=0;i<track.frameCount;i++){
   if(isCancelled())throw Error('Cancelado');
   const {image}=await decoder.decode({frameIndex:i});
   try{const ms=duration((image.duration??100000)/1000);
    if(i===0||i%stride===0&&total>=next||i===track.frameCount-1){
     const size=dimensions(image.displayWidth,image.displayHeight,maxSide),canvas=makeCanvas(size.width,size.height),ctx=canvas.getContext('2d');ctx.drawImage(image,0,0,size.width,size.height);ctx.globalCompositeOperation='source-in';ctx.fillStyle='#000';ctx.fillRect(0,0,size.width,size.height);samples.push({time:total,id:i,...(packed?samplePixels(canvas,makeCanvas,true):{canvas})});if(packed)canvas.width=canvas.height=1;next=total+85;
    }
    total+=ms;
   }finally{image.close();}
   if(i%4===3)await yieldTask();
  }
  const loops=track.repetitionCount===Infinity?0:Math.max(1,(track.repetitionCount||0)+1);
  return {samples,total,loops};
 }catch(e){for(const s of samples)releaseSample(s);throw e;}finally{decoder.close();}
}
function selectFrame(animation,elapsed){
 if(!animation?.samples?.length)return null;
 const {total,loops,samples}=animation;
 const t=loops&&elapsed>=total*loops?total-1:Math.max(0,elapsed)%total;
 let lo=0,hi=samples.length-1;while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(samples[mid].time<=t)lo=mid;else hi=mid-1;}
 return samples[lo];
}
function create({makeCanvas=(w,h)=>{const c=typeof OffscreenCanvas==='function'?new OffscreenCanvas(w,h):document.createElement('canvas');c.width=w;c.height=h;return c;},fetchBlob=async src=>{const r=await fetch(src,{mode:'cors',credentials:'same-origin'});if(!r.ok)throw Error('Mídia indisponível');return r.blob();},onStatus=()=>{},concurrency=2,maxSide=MAX_SIDE,maxAssets=MAX_ASSETS,packed=true}={}){
 const entries=new Map();let serial=0,active=new Set(),running=0;
 function dispose(e){e.cancelled=true;for(const s of e.animation?.samples||[])releaseSample(s);if(e.display)e.display.width=e.display.height=1;}
 function retain(sources){
  active=new Set(sources.filter(candidate));
  for(const [src,e] of entries)if(!active.has(src)&&(e.status==='queued'||e.status==='loading'||e.status==='deferred')){dispose(e);entries.delete(src);}
 }
 function pump(){
  if(running>=concurrency)return;
  for(const [src,e] of entries){
   if(running>=concurrency)break;if(e.status!=='queued')continue;
   const used=[...entries.values()].filter(v=>v.status==='animated'||v.status==='loading').length;
   if(used>=maxAssets){
    const idle=[...entries].find(([key,v])=>v.status==='animated'&&!active.has(key));
    if(idle){dispose(idle[1]);entries.delete(idle[0]);}
    else if(running){break;}
    else{e.status='deferred';onStatus(src,e.status);continue;}
   }
   running++;e.status='loading';
   // Decode a maximum of two distinct assets concurrently.
   Promise.resolve().then(async()=>{
    const blob=await fetchBlob(src),buffer=await blob.arrayBuffer();if(e.cancelled)return null;
    const parsed=parseWebP(buffer),options={makeCanvas,isCancelled:()=>e.cancelled,maxSide,packed};
    if(parsed)return decodeWebP(parsed,options);
    if(str(new Uint8Array(buffer),0,4)==='RIFF')return null;
    return decodeOther(blob,options);
   }).then(animation=>{if(e.cancelled){for(const s of animation?.samples||[])releaseSample(s);return;}e.animation=animation;e.status=animation?.samples.length>1?'animated':'static';onStatus(src,e.status);},()=>{if(!e.cancelled){e.status='static';onStatus(src,e.status);}}).finally(()=>{running--;pump();});
  }
 }
 function request(src){
  if(!candidate(src))return null;
  if(entries.has(src)){const e=entries.get(src);entries.delete(src);entries.set(src,e);return e;}
  const e={status:'queued',id:++serial,cancelled:false};entries.set(src,e);
  // Only metadata remains for static assets; bound even that small cache.
  if(entries.size>512){const idle=[...entries].find(([key,v])=>v.status==='static'&&!active.has(key));if(idle)entries.delete(idle[0]);}
  pump();return e;
 }
 function frame(image,elapsed){
  const e=request(sourceOf(image));if(e?.status!=='animated')return null;
  const f=selectFrame(e.animation,elapsed);if(!f)return null;
  let bitmap=f.canvas;
  if(!bitmap&&f.alpha){
   if(!e.display){e.display=makeCanvas(f.width,f.height);e.displayId=null;}
   if(e.displayId!==f.id){const ctx=e.display.getContext('2d'),pixels=ctx.createImageData(f.width,f.height);for(let i=0;i<f.alpha.length;i++)pixels.data[i*4+3]=f.alpha[i];ctx.putImageData(pixels,0,0);e.displayId=f.id;}
   bitmap=e.display;
  }
  if(!bitmap)return null;
  return {src:sourceOf(image),naturalWidth:image.naturalWidth,naturalHeight:image.naturalHeight,complete:true,bitmap,frameId:'mask'+maxSide+':'+e.id+':'+f.id,baseImage:image};
 }
 return {frame,retain,status:src=>entries.get(src)?.status,clear(){for(const e of entries.values())dispose(e);entries.clear();}};
}
const api={candidate,sourceOf,parseWebP,standalone,decodeWebP,selectFrame,create};if(typeof module==='object')module.exports=api;else root.CombatAnimatedShadows=api;
})(globalThis);
