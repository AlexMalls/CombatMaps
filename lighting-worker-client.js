(function(root){
'use strict';
// One running frame + one replaceable pending frame. A slow worker never
// builds a backlog; input and the token compositor remain independently live.
function create({canvas,fallback,onTexture=()=>{},onStatus=()=>{},workerFactory=()=>new Worker('lighting-worker.js?v=shadowintensity8'),urlApi=root.URL,setTimer=setTimeout,clearTimer=clearTimeout}){
 let worker=null,ready=false,failed=false,inflight=null,pending=null,latest=null,signature='',epoch=0,nextId=0,timeout=0,context=null,local=null,textureUrl=null,textureKey='',fallbackTexturePending='',fallbackTimer=0;
 function revokeTexture(){if(textureUrl)urlApi.revokeObjectURL(textureUrl);textureUrl=null;textureKey='';}
 function acceptTexture(data){
  if(data.epoch!==epoch||!data.blob||data.key===textureKey||!latest?.options.texture)return;
  if(data.worldWidth!==latest.options.texture.world.width||data.worldHeight!==latest.options.texture.world.height)return;
  const old=textureUrl;textureUrl=urlApi.createObjectURL(data.blob);textureKey=data.key;
  onTexture({key:data.key,url:textureUrl,width:data.worldWidth,height:data.worldHeight});
  // Give the next scheduled paint a chance to swap all CSS references.
  if(old)setTimer(()=>urlApi.revokeObjectURL(old),500);
 }
 function fallbackDraw(args){
  if(!args)return;
  local??=fallback();
  const {lights,tokens,view,lightingKey,options}=args;
  local.render(lights,tokens,view,lightingKey,options);
  const spec=options.texture;
  if(spec&&spec.key!==textureKey&&spec.key!==fallbackTexturePending&&typeof root.CombatLighting?.renderLightTexture==='function'){
   const requestedEpoch=epoch;fallbackTexturePending=spec.key;
   if(fallbackTimer)clearTimer(fallbackTimer);
   fallbackTimer=setTimer(()=>{
    fallbackTimer=0;
    if(requestedEpoch!==epoch||latest?.options.texture?.key!==spec.key){fallbackTexturePending='';if(latest)fallbackDraw(latest);return;}
    try{
     const field=document.createElement('canvas'),size=root.CombatLighting.renderLightTexture(field,spec.lights,spec.world,{maxPixels:Math.min(spec.maxPixels??600000, spec.maxPixels>600000?1200000:320000),maxSide:spec.maxSide>1200?1536:850});
     if(!size||!field.toBlob){fallbackTexturePending='';return;}
     field.toBlob(blob=>{fallbackTexturePending='';if(blob&&requestedEpoch===epoch&&latest?.options.texture?.key===spec.key)acceptTexture({epoch:requestedEpoch,key:spec.key,blob,...size});field.width=field.height=1;},'image/png');
    }catch{fallbackTexturePending='';}
   },80);
  }
 }
 function stopTimer(){if(timeout)clearTimer(timeout);timeout=0;}
 function fail(){
  if(failed)return;failed=true;ready=false;stopTimer();worker?.terminate();worker=null;inflight=pending=null;onStatus('compatibility');
  if(latest)fallbackDraw(latest);else canvas.hidden=true;
 }
 function pump(){
  if(!ready||failed||inflight||!pending)return;
  const job=pending;pending=null;inflight=job;
  try{worker.postMessage(job);timeout=setTimer(fail,15000);}catch{fail();}
 }
 function receive(data){
  if(data.type==='ready'){stopTimer();ready=true;onStatus('worker');pump();return;}
  if(data.type==='error'){fail();return;}
  if(data.type==='texture'){try{acceptTexture(data);}catch{}return;}
  if(data.type!=='frame')return;
  const bitmap=data.bitmap;
  if(!inflight||data.id!==inflight.id){bitmap?.close?.();return;}
  stopTimer();inflight=null;
  try{
   if(data.epoch===epoch){
    if(data.hidden||!bitmap||!data.view){canvas.hidden=true;}
    else{
     const v=data.view;
     context??=canvas.getContext('2d',{alpha:true});
     if(!context)throw Error('Canvas visível indisponível');
     if(canvas.width!==v.pixelWidth)canvas.width=v.pixelWidth;if(canvas.height!==v.pixelHeight)canvas.height=v.pixelHeight;
     Object.assign(canvas.style,{left:v.left+'px',top:v.top+'px',width:v.pixelWidth/v.ratio+'px',height:v.pixelHeight/v.ratio+'px',mixBlendMode:data.normalBlend?'normal':'multiply'});
     context.setTransform(1,0,0,1,0,0);context.globalCompositeOperation='source-over';context.clearRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0);canvas.hidden=false;
    }
   }
  }catch{fail();}finally{bitmap?.close?.();}
  pump();
 }
 try{
  worker=workerFactory();worker.onmessage=e=>receive(e.data);worker.onerror=fail;worker.onmessageerror=fail;timeout=setTimer(fail,5000);
 }catch{fail();}
 function render(lights,tokens,view,lightingKey,options={}){
  latest={lights,tokens,view,lightingKey,options};
  if(failed){fallbackDraw(latest);return;}
  const serial=tokens.filter(({image})=>image?.complete&&image.naturalWidth&&image.naturalHeight).map(({rect,image,moving})=>({rect,moving:!!moving,image:{src:image.currentSrc||image.src,naturalWidth:image.naturalWidth,naturalHeight:image.naturalHeight}}));
  if(serial.some(t=>!t.image.src)){fail();return;}
  const key=JSON.stringify([lightingKey,view,serial,options.cacheCasts,options.texture?.key]);
  if(key===signature)return;signature=key;
  pending={type:'render',id:++nextId,epoch,lights,tokens:serial,view,lightingKey,cacheCasts:options.cacheCasts!==false,texture:options.texture};
  pump();
 }
 function clear(){
  if(!latest&&!pending&&canvas.hidden)return;
  epoch++;latest=null;pending=null;signature='';fallbackTexturePending='';if(fallbackTimer)clearTimer(fallbackTimer);fallbackTimer=0;
  canvas.hidden=true;local?.clear();revokeTexture();onTexture(null);
 }
 return {render,clear,mode:()=>failed?'compatibility':ready?'worker':'starting'};
}
const api={create};if(typeof module==='object')module.exports=api;else root.CombatLightingWorker=api;
})(globalThis);
