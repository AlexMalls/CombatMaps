(function(root){
'use strict';
// A temporary world-space image of stationary token artwork. The interactive
// buttons, status cards, selection outlines, lights and ground shadows remain
// separate. During a pinch the display can scale one image instead of hundreds
// of independently blended/masked DOM surfaces.
function renderTokenRaster(canvas,spec,{makeCanvas=()=>document.createElement('canvas'),maxPixels=1500000,maxSide=2048,pixelRatio=1}={}){
 const {world,tokens,texture,dropShadow=false,damageColor='#ed3446',damageOpacity=.7}=spec;
 const ratio=Math.min(pixelRatio,maxSide/Math.max(world.width,world.height),Math.sqrt(maxPixels/(world.width*world.height)));
 if(!(ratio>0&&Number.isFinite(ratio)))return false;
 canvas.width=Math.max(1,Math.ceil(world.width*ratio));canvas.height=Math.max(1,Math.ceil(world.height*ratio));
 const out=canvas.getContext('2d'),sprite=makeCanvas(),mask=makeCanvas(),s=sprite.getContext('2d'),m=mask.getContext('2d');
 if(!out||!s||!m)return false;
 const rx=canvas.width/world.width,ry=canvas.height/world.height;
 out.setTransform(rx,0,0,ry,0,0);
 try{
  for(const {rect,image,damage=0,rotation=0} of tokens){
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
   const silhouette=c=>{c.globalCompositeOperation='destination-in';drawArt(c);};
   reset(s);drawArt(s);
   if(texture){
    reset(m);m.drawImage(texture,-rect.left,-rect.top,world.width,world.height);silhouette(m);
    s.globalCompositeOperation='soft-light';s.setTransform(1,0,0,1,0,0);s.drawImage(mask,0,0);
   }
   if(damage>0){
    reset(m);m.fillStyle=damageColor;m.fillRect(0,rect.height*(1-damage),rect.width,rect.height*damage);silhouette(m);
    s.setTransform(1,0,0,1,0,0);s.globalCompositeOperation='source-over';s.globalAlpha=damageOpacity;s.drawImage(mask,0,0);
   }
   if(dropShadow){out.shadowColor='rgba(0,0,0,.5)';out.shadowOffsetY=3*ry;out.shadowBlur=3*Math.max(rx,ry);}
   out.drawImage(sprite,rect.left,rect.top,rect.width,rect.height);
  }
  return true;
 }finally{sprite.width=sprite.height=mask.width=mask.height=1;}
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
const api={renderTokenRaster,create};if(typeof module==='object')module.exports=api;else root.CombatCameraRaster=api;
})(globalThis);
