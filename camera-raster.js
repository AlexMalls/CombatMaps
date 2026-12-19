(function(root){
'use strict';
// A temporary world-space image of stationary token artwork. The interactive
// buttons, status cards, selection outlines, lights and ground shadows remain
// separate. During a pinch the display can scale one image instead of hundreds
// of independently blended/masked DOM surfaces.
// Match the live square alpha dilation in the short-lived pinch raster.
// The two separable offset passes work even when the CDN image taints the
// canvas. No getImageData, blur or exterior-hull simplification.
function rasterContour(source,trace,sx,sy,{makeCanvas,horizontal,vertical}){
 const {width:w,height:h}=source,radiusX=trace.thickness*sx,radiusY=trace.thickness*sy,rx=Math.ceil(radiusX),ry=Math.ceil(radiusY);
 const px=rx+1,py=ry+1,W=w+2*px,H=h+2*py;
 horizontal.width=W;horizontal.height=H;vertical.width=W;vertical.height=H;
 const a=horizontal.getContext('2d'),b=vertical.getContext('2d');
 a.imageSmoothingEnabled=b.imageSmoothingEnabled=false;
 const outline=makeCanvas();outline.width=W;outline.height=H;const ink=outline.getContext('2d');
 const lowX=Math.floor(radiusX),lowY=Math.floor(radiusY),fx=radiusX-lowX,fy=radiusY-lowY;
 // Mix complete integer-radius masks instead of repeatedly drawing translucent
 // offsets (which would accumulate alpha on straight edges). At integer radii
 // this still uses a single separable dilation pass.
 const drawMask=(dx,dy,coverage)=>{
  if(coverage<=1e-8)return;
  a.clearRect(0,0,W,H);b.clearRect(0,0,W,H);
  for(let x=-dx;x<=dx;x++)a.drawImage(source,px+x,py);
  for(let y=-dy;y<=dy;y++)b.drawImage(horizontal,0,y);
  ink.globalCompositeOperation='lighter';ink.globalAlpha=coverage*trace.opacity/100;
  ink.drawImage(vertical,0,0);
 };
 drawMask(lowX,lowY,1-Math.max(fx,fy));
 if(fx>fy)drawMask(rx,lowY,fx-fy);
 if(fy>fx)drawMask(lowX,ry,fy-fx);
 drawMask(rx,ry,Math.min(fx,fy));
 ink.globalAlpha=1;ink.globalCompositeOperation='destination-out';ink.drawImage(source,px,py);
 ink.globalCompositeOperation='source-in';ink.fillStyle=trace.color;ink.fillRect(0,0,W,H);
 ink.globalCompositeOperation='source-over';
 return {outline,px,py,bytes:W*H*4};
}
function renderTokenRaster(canvas,spec,{makeCanvas=()=>document.createElement('canvas'),maxPixels=1500000,maxSide=2048,pixelRatio=1}={}){
 const {world,tokens,texture,dropShadow=false,damageColor='#ed3446',damageOpacity=.7}=spec;
 const ratio=Math.min(pixelRatio,maxSide/Math.max(world.width,world.height),Math.sqrt(maxPixels/(world.width*world.height)));
 if(!(ratio>0&&Number.isFinite(ratio)))return false;
 canvas.width=Math.max(1,Math.ceil(world.width*ratio));canvas.height=Math.max(1,Math.ceil(world.height*ratio));
 const out=canvas.getContext('2d'),sprite=makeCanvas(),mask=makeCanvas(),s=sprite.getContext('2d'),m=mask.getContext('2d');
 if(!out||!s||!m)return false;
 const rx=canvas.width/world.width,ry=canvas.height/world.height;
 const outlineCache=new Map(),OUTLINE_BUDGET=6*1024*1024;let outlineBytes=0,horizontal=null,vertical=null,combined=null,temporary=null;
 const release=entry=>{if(entry){entry.outline.width=entry.outline.height=1;if(entry.base)entry.base.width=entry.base.height=1;}};

 out.setTransform(rx,0,0,ry,0,0);
 try{
  for(const {rect,image,damage=0,rotation=0,trace} of tokens){
   if(!(rect.width>0&&rect.height>0&&image?.complete&&image.naturalWidth&&image.naturalHeight))return false;
   const fit=Math.min(rect.width/image.naturalWidth,rect.height/image.naturalHeight),iw=image.naturalWidth*fit,ih=image.naturalHeight*fit;
   const ix=(rect.width-iw)/2,iy=(rect.height-ih)/2;
   if(rect.left+rect.width<=0||rect.top+rect.height<=0||rect.left>=world.width||rect.top>=world.height)continue;
   // Bound scratch memory for unusually large tokens, while preserving
   // their destination geometry and image aspect ratio on the map.
   const w=Math.max(1,Math.min(512,Math.ceil(rect.width*rx))),h=Math.max(1,Math.min(512,Math.ceil(rect.height*ry))),sx=w/rect.width,sy=h/rect.height;
   if(sprite.width!==w)sprite.width=w;if(sprite.height!==h)sprite.height=h;
   if(mask.width!==w)mask.width=w;if(mask.height!==h)mask.height=h;
   const reset=c=>{c.setTransform(1,0,0,1,0,0);c.globalCompositeOperation='source-over';c.globalAlpha=1;c.clearRect(0,0,w,h);c.setTransform(sx,0,0,sy,0,0);};
   const drawArt=c=>{c.save();if(rotation){c.translate(rect.width/2,rect.height/2);c.rotate(rotation*Math.PI/180);c.translate(-rect.width/2,-rect.height/2);}c.drawImage(image,ix,iy,iw,ih);c.restore();};
   let contour=null;
   const silhouette=c=>{c.globalCompositeOperation='destination-in';if(contour?.base){c.setTransform(1,0,0,1,0,0);c.drawImage(contour.base,0,0);}else drawArt(c);};
   reset(s);
   if(trace?.opacity>0){
    const key=JSON.stringify([image.currentSrc||image.src,image.naturalWidth,image.naturalHeight,w,h,rect.width,rect.height,rotation,trace]);
    contour=outlineCache.get(key);
    if(!contour){
     drawArt(s);
     horizontal??=makeCanvas();vertical??=makeCanvas();
     contour=rasterContour(sprite,trace,sx,sy,{makeCanvas,horizontal,vertical});
     // Cache the exact artwork that produced the contour as well. Even if
     // an engine exposes different animation phases for equivalent images,
     // a reused outline can never be combined with a different frame.
     contour.base=makeCanvas();contour.base.width=w;contour.base.height=h;contour.base.getContext('2d').drawImage(sprite,0,0);contour.bytes+=w*h*4;
     if(contour.bytes<=OUTLINE_BUDGET){
      while(outlineBytes+contour.bytes>OUTLINE_BUDGET&&outlineCache.size){const first=outlineCache.keys().next().value,entry=outlineCache.get(first);outlineCache.delete(first);outlineBytes-=entry.bytes;release(entry);}
      outlineCache.set(key,contour);outlineBytes+=contour.bytes;
     }else temporary=contour;
    }else{
     s.setTransform(1,0,0,1,0,0);s.clearRect(0,0,w,h);s.drawImage(contour.base,0,0);s.setTransform(sx,0,0,sy,0,0);
    }
   }else drawArt(s);
   if(texture){
    reset(m);m.drawImage(texture,-rect.left,-rect.top,world.width,world.height);silhouette(m);
    s.globalCompositeOperation='soft-light';s.setTransform(1,0,0,1,0,0);s.drawImage(mask,0,0);
   }
   if(damage>0){
    reset(m);m.fillStyle=damageColor;m.fillRect(0,rect.height*(1-damage),rect.width,rect.height*damage);silhouette(m);
    s.setTransform(1,0,0,1,0,0);s.globalCompositeOperation='source-over';s.globalAlpha=damageOpacity;s.drawImage(mask,0,0);
   }
   if(dropShadow){out.shadowColor='rgba(0,0,0,.5)';out.shadowOffsetY=3*ry;out.shadowBlur=3*Math.max(rx,ry);}
   if(contour){
    // Keep the outline and its exact matching sprite in the same bitmap;
    // never show a live outline on top of an independently frozen token.
    combined??=makeCanvas();combined.width=contour.outline.width;combined.height=contour.outline.height;
    const c=combined.getContext('2d');c.drawImage(contour.outline,0,0);c.drawImage(sprite,contour.px,contour.py);
    out.drawImage(combined,rect.left-contour.px/sx,rect.top-contour.py/sy,combined.width/sx,combined.height/sy);
    if(temporary){release(temporary);temporary=null;}
   }else out.drawImage(sprite,rect.left,rect.top,rect.width,rect.height);
  }
  return true;
 }finally{
  sprite.width=sprite.height=mask.width=mask.height=1;
  for(const layer of [horizontal,vertical,combined])if(layer)layer.width=layer.height=1;
  for(const entry of outlineCache.values())release(entry);release(temporary);
 }
}
function create({canvas,onVisibility=()=>{},draw=renderTokenRaster,loadTexture=url=>new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=reject;image.src=url;}),setTimer=setTimeout,clearTimer=clearTimeout,delay=160}){
 let active=false,requested=null,readyKey='',timer=0,building=false,valid=false,visible=false;
 function show(value){
  value=!!value;if(value===visible)return;visible=value;canvas.hidden=!value;onVisibility(value);
 }
 function sync(){show(active&&valid&&!!requested&&readyKey===requested.key);}
 function cancel(){if(timer)clearTimer(timer);timer=0;}
 function arm(){
  if(active||!valid||!requested||requested.key===readyKey||timer||building)return;
  timer=setTimer(async()=>{
   timer=0;if(active||!valid||!requested)return;
   const spec=requested;building=true;
   try{
    const texture=spec.textureUrl?await loadTexture(spec.textureUrl):null;
    // Never spend time rasterizing during the gesture, or show a stale
    // scene if a remote move, asset load, or light edit arrived meanwhile.
    if(active||!valid||requested?.key!==spec.key)return;
    readyKey='';
    if(draw(canvas,{...spec,texture}))readyKey=spec.key;
    else requested=null;
   }catch{readyKey='';if(requested?.key===spec.key)requested=null;}
   finally{building=false;sync();arm();}
  },delay);
 }
 function request(spec){
  valid=!!spec;
  if(!spec){requested=null;cancel();sync();return;}
  if(requested?.key!==spec.key){cancel();requested=spec;}
  sync();arm();
 }
 function suspend(){valid=false;cancel();sync();}
 function setActive(value){active=!!value;if(active)cancel();sync();arm();}
 return {request,suspend,setActive,visible:()=>visible,ready:()=>valid&&!!requested&&readyKey===requested.key};
}
const api={renderTokenRaster,rasterContour,create};if(typeof module==='object')module.exports=api;else root.CombatCameraRaster=api;
})(globalThis);
