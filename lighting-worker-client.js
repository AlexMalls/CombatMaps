(function(root){
'use strict';
// One running frame + one replaceable pending frame. A slow worker never
// builds a backlog; input and the token compositor remain independently live.
function create({canvas,fallback,detailCanvas=null,detailFallback=null,onTexture=()=>{},onStatus=()=>{},onAnimationChange=()=>{},isBusy=()=>false,workerFactory=()=>new Worker('lighting-worker.js?v=autoformation16'),urlApi=root.URL,setTimer=setTimeout,clearTimer=clearTimeout}){
 let worker=null,ready=false,failed=false,inflight=null,pending=null,latest=null,signature='',epoch=0,nextId=0,timeout=0,context=null,local=null,textureUrl=null,textureKey='',fallbackTexturePending='',fallbackTimer=0;
 let requestedDetail=null,detailReady=null,detailGesture=false,detailContext=null,detailLocal=null,detailLocalLimit=0,detailRevision=0,detailAllowed=true,detailAnimation=null,detailDirty=false,lastContentKey='';
 const viewKey=view=>JSON.stringify(view);
 function syncDetail(){
  if(!detailCanvas)return;
  const show=!!(requestedDetail&&detailReady&&viewKey(requestedDetail)===detailReady.key&&!detailGesture&&detailAllowed&&!detailDirty);
  canvas.style.visibility=show?'hidden':'';
  detailCanvas.hidden=!show||!!detailReady?.hidden;
 }
 function setDetailView(view){
  if(!detailCanvas)return;if(viewKey(view)===viewKey(requestedDetail)){detailAllowed=true;syncDetail();if(view&&latest)dispatch(latest);return;}
  requestedDetail=view;detailAllowed=true;detailDirty=false;
  if(!view){detailReady=null;detailLocal?.clear();detailLocal=null;detailAnimation?.clear();detailAnimation=null;detailCanvas.width=detailCanvas.height=1;}
  syncDetail();if(latest)dispatch(latest);
 }
 function checkDetailCoverage(world,bounds,camera,scale){
  if(!requestedDetail||!detailCanvas||detailGesture||!(scale>0))return;
  const x0=Math.max(0,-camera.x/scale),y0=Math.max(0,-camera.y/scale),x1=Math.min(world.width,(bounds.width-camera.x)/scale),y1=Math.min(world.height,(bounds.height-camera.y)/scale),v=requestedDetail;
  detailAllowed=x0>=v.left-.01&&y0>=v.top-.01&&x1<=v.left+v.width+.01&&y1<=v.top+v.height+.01;syncDetail();
 }
 function setDetailGesture(active){
  detailGesture=!!active;syncDetail();
  // No camera-generated worker frames while the gesture is active.
  // On release, keep the overview until the settled camera selects a view.
  if(active){detailAllowed=false;if(pending?.detailView){delete pending.detailView;delete pending.forceDetail;detailDirty=true;signature='';}syncDetail();}
 }
 const animation=root.CombatAnimatedShadows,animationStatus=new Map(),starts=new Map();let animationTimer=0,localAnimation=null;
 const now=()=>Date.now();
 const source=image=>image?.currentSrc||image?.src||'';
 const mayAnimate=image=>!!animation?.candidate(source(image))&&!['static','deferred'].includes(animationStatus.get(source(image)));
 const wantsAnimation=lights=>lights.some(l=>l.shadowStatic===false);
 function relevant(token,lights){
  if(!mayAnimate(token.image)||!token.image?.complete||!token.image.naturalWidth||!token.image.naturalHeight)return false;
  const dynamic=lights.filter(l=>l.shadowStatic===false);
  const L=root.CombatLighting;if(!L?.shadowProjection)return !!dynamic.length;
  const fit=L.rotatedFit?.({...L.containedImageRect(token.rect,token.image),rotation:token.rotation})||L.containedImageRect(token.rect,token.image);return dynamic.some(l=>L.shadowProjection(l,fit));
 }
 function noteImage(image){const src=source(image);if(image?.complete&&image.naturalWidth&&image.naturalHeight&&animation?.candidate(src)&&!starts.has(src)){starts.set(src,now());if(starts.size>512)starts.delete(starts.keys().next().value);}}
 function markAnimation(src,status){animationStatus.set(src,status);onAnimationChange();armAnimation();}
 function armAnimation(){
  if(animationTimer){clearTimer(animationTimer);animationTimer=0;}
  if(!latest||!wantsAnimation(latest.lights)||!latest.tokens.some(t=>animationStatus.get(source(t.image))==='animated'&&relevant(t,latest.lights)))return;
  const coarse=root.matchMedia?.('(pointer: coarse)')?.matches;
  animationTimer=setTimer(()=>{animationTimer=0;if(!latest)return;if(!root.document?.hidden&&!inflight&&!pending)dispatch(latest);armAnimation();},isBusy()?(coarse?420:300):(coarse?150:90));
 }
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
  let framed=tokens;const animationNow=now();
  if(localAnimation)localAnimation.retain(wantsAnimation(lights)?tokens.filter(t=>relevant(t,lights)).map(t=>source(t.image)):[]);
  if(animation&&wantsAnimation(lights)){
   localAnimation??=animation.create({onStatus:markAnimation,concurrency:1});
   localAnimation.retain(tokens.filter(t=>relevant(t,lights)).map(t=>source(t.image)));
   framed=tokens.map(t=>{const src=source(t.image);return relevant(t,lights)?{...t,frameImage:localAnimation.frame(t.image,animationNow-(starts.get(src)??animationNow))}:t;});
  }
  local.render(lights,framed,view,lightingKey,options);
  if(detailCanvas&&detailFallback&&requestedDetail&&!detailGesture&&detailAllowed){
   const v=requestedDetail,L=root.CombatLighting,visible=L?.detailShadowTokens?L.detailShadowTokens(lights,framed,v):framed;
   if(!detailLocal||detailLocalLimit!==v.maskLimit){detailLocal?.clear();detailLocal=detailFallback(v);detailLocalLimit=v.maskLimit;detailReady=null;}
   if(animation&&wantsAnimation(lights)){
    detailAnimation??=animation.create({onStatus:()=>{detailRevision++;if(latest&&!detailGesture&&detailAllowed)dispatch(latest);},concurrency:1,maxSide:v.maskLimit>=768?480:352,maxAssets:3,packed:true});
    detailAnimation.retain(visible.filter(t=>relevant(t,lights)).map(t=>source(t.image)));
   }else detailAnimation?.retain([]);
   const high=visible.map(t=>{const frameImage=detailAnimation&&wantsAnimation(lights)&&relevant(t,lights)?detailAnimation.frame(t.image,animationNow-(starts.get(source(t.image))??animationNow)):null;return frameImage?{...t,frameImage}:t;});
   const changed=detailLocal?.render(lights,high,v,lightingKey,options);detailReady={key:viewKey(v),hidden:changed===false?(detailReady?.hidden??true):!!detailCanvas.hidden};detailDirty=false;syncDetail();
  }else{if(!requestedDetail)detailAnimation?.retain([]);syncDetail();}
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
  if(failed)return;failed=true;ready=false;stopTimer();worker?.terminate();worker=null;inflight=pending=null;onStatus('compatibility');detailReady=null;syncDetail();
  if(latest){fallbackDraw(latest);armAnimation();}else canvas.hidden=true;
 }
 function pump(){
  if(!ready||failed||inflight||!pending)return;
  const job=pending;pending=null;inflight=job;
  try{worker.postMessage(job);timeout=setTimer(fail,15000);}catch{fail();}
 }
 function receive(data){
  if(data.type==='ready'){stopTimer();ready=true;onStatus('worker');pump();return;}
  if(data.type==='error'){fail();return;}
  if(data.type==='detail-ready'){detailRevision++;if(latest&&!detailGesture&&detailAllowed)dispatch(latest);return;}
  if(data.type==='animation-status'){markAnimation(data.src,data.status);return;}
  if(data.type==='texture'){try{acceptTexture(data);}catch{}return;}
  if(data.type!=='frame')return;
  const bitmap=data.bitmap;
  if(!inflight||data.id!==inflight.id){bitmap?.close?.();data.detail?.bitmap?.close?.();return;}
  stopTimer();inflight=null;
  try{
   if(data.epoch===epoch&&!data.unchanged){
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
   if(data.epoch===epoch&&data.detail&&detailCanvas&&viewKey(data.detail.view)===viewKey(requestedDetail)){
    const d=data.detail,v=d.view;
    if(d.error){detailReady=null;detailDirty=false;}
    else if(!d.unchanged){
     if(!d.hidden&&d.bitmap){
      detailContext??=detailCanvas.getContext('2d',{alpha:true});if(!detailContext)throw Error('Canvas de detalhe indisponível');
      if(detailCanvas.width!==v.pixelWidth)detailCanvas.width=v.pixelWidth;if(detailCanvas.height!==v.pixelHeight)detailCanvas.height=v.pixelHeight;
      Object.assign(detailCanvas.style,{left:v.left+'px',top:v.top+'px',width:v.pixelWidth/v.ratio+'px',height:v.pixelHeight/v.ratio+'px',mixBlendMode:d.normalBlend?'normal':'multiply'});
      detailContext.setTransform(1,0,0,1,0,0);detailContext.globalCompositeOperation='source-over';detailContext.clearRect(0,0,detailCanvas.width,detailCanvas.height);detailContext.drawImage(d.bitmap,0,0);
     }
     detailReady={key:viewKey(v),hidden:!!d.hidden};if(!detailGesture&&detailAllowed)detailDirty=false;
    }
   }
   syncDetail();
  }catch{fail();}finally{bitmap?.close?.();data.detail?.bitmap?.close?.();}
  pump();
 }
 try{
  worker=workerFactory();worker.onmessage=e=>receive(e.data);worker.onerror=fail;worker.onmessageerror=fail;timeout=setTimer(fail,5000);
 }catch{fail();}
 function dispatch(args){
  const {lights,tokens,view,lightingKey,options}=args,animated=wantsAnimation(lights);
  const serial=tokens.filter(({image})=>image?.complete&&image.naturalWidth&&image.naturalHeight).map(({rect,image,moving,rotation,shadowMode})=>({rect,moving:!!moving,rotation,shadowMode,image:{src:source(image),naturalWidth:image.naturalWidth,naturalHeight:image.naturalHeight},...(animated&&relevant({rect,image},lights)?{animationStart:starts.get(source(image))??now()}:{} )}));
  if(serial.some(t=>!t.image.src)){fail();return;}
  const tick=animated&&serial.some(t=>t.animationStart!==undefined&&animationStatus.get(t.image.src)==='animated')?Math.floor(now()/85):0;
  const detailView=detailCanvas&&!detailGesture&&detailAllowed?requestedDetail:null;
  const contentKey=JSON.stringify([lightingKey,view,serial,options.cacheCasts,tick]);
  if(!detailView&&requestedDetail&&lastContentKey&&contentKey!==lastContentKey){detailDirty=true;syncDetail();}
  lastContentKey=contentKey;
  if(failed){fallbackDraw(args);return;}
  const key=JSON.stringify([contentKey,options.texture?.key,detailView,detailView?detailRevision:0]);
  if(key===signature)return;signature=key;
  pending={type:'render',id:++nextId,epoch,lights,tokens:serial,view,lightingKey,cacheCasts:options.cacheCasts!==false,texture:options.texture,...(detailView?{detailView,forceDetail:detailDirty||detailReady?.key!==viewKey(detailView)}:(!requestedDetail&&detailCanvas?{releaseDetail:true}:{}) )};
  pump();
 }
 function render(lights,tokens,view,lightingKey,options={}){
  for(const t of tokens)noteImage(t.image);
  if(!latest||!wantsAnimation(latest.lights)||JSON.stringify(latest.tokens.map(t=>source(t.image)))!==JSON.stringify(tokens.map(t=>source(t.image))))for(const [src,status] of animationStatus)if(status==='deferred')animationStatus.delete(src);
  latest={lights,tokens,view,lightingKey,options};dispatch(latest);armAnimation();
 }
 function clear(){
  if(!latest&&!pending&&canvas.hidden)return;
  if(latest&&wantsAnimation(latest.lights))try{worker?.postMessage({type:'animation-clear'});}catch{}
  if(requestedDetail||detailReady)try{worker?.postMessage({type:'detail-clear'});}catch{}
  epoch++;latest=null;pending=null;signature='';requestedDetail=detailReady=null;detailAllowed=true;detailDirty=false;lastContentKey='';detailLocal?.clear();detailLocal=null;detailAnimation?.clear();detailAnimation=null;if(detailCanvas)detailCanvas.width=detailCanvas.height=1;syncDetail();starts.clear();if(animationTimer)clearTimer(animationTimer);animationTimer=0;fallbackTexturePending='';if(fallbackTimer)clearTimer(fallbackTimer);fallbackTimer=0;
  canvas.hidden=true;local?.clear();localAnimation?.retain([]);revokeTexture();onTexture(null);
 }
 return {render,clear,mayAnimate,noteImage,setDetailView,setDetailGesture,checkDetailCoverage,mode:()=>failed?'compatibility':ready?'worker':'starting'};
}
const api={create};if(typeof module==='object')module.exports=api;else root.CombatLightingWorker=api;
})(globalThis);
