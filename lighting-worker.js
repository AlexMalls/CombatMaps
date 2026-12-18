/* Background renderer: no DOM, no project writes. A failed capability or image
   request returns an error so the page can use its existing compatible engine. */
'use strict';
importScripts('lighting.js?v=naturallight9','animated-shadow.js?v=naturallight9');
const L=self.CombatLighting;
let renderer,shadowCanvas,textureKey='',busy=false;
const images=new Map(),MAX_IMAGES=36;
const makeCanvas=()=>new OffscreenCanvas(32,32);
const animations=self.CombatAnimatedShadows.create({onStatus:(src,status)=>self.postMessage({type:'animation-status',src,status})});
function release(item){try{item.bitmap.close();}catch{}}
async function imageFor(desc){
 const {src,naturalWidth,naturalHeight}=desc,key=JSON.stringify([src,naturalWidth,naturalHeight]);
 if(images.has(key)){const value=images.get(key);images.delete(key);images.set(key,value);return value;}
 const response=await fetch(src,{mode:'cors',credentials:'same-origin'});
 if(!response.ok)throw Error('Imagem de sombra indisponível');
 const blob=await response.blob(),scale=Math.min(1,256/Math.max(naturalWidth,naturalHeight));
 let bitmap;
 try{bitmap=await createImageBitmap(blob,{resizeWidth:Math.max(1,Math.round(naturalWidth*scale)),resizeHeight:Math.max(1,Math.round(naturalHeight*scale)),resizeQuality:'medium'});}
 catch{bitmap=await createImageBitmap(blob);}
 const image={src,naturalWidth,naturalHeight,complete:true,bitmap};
 images.set(key,image);
 
 return image;
}
try{
 if(typeof OffscreenCanvas!=='function'||typeof createImageBitmap!=='function')throw Error('Canvas em worker indisponível');
 shadowCanvas=makeCanvas();if(!shadowCanvas.getContext('2d')||typeof shadowCanvas.transferToImageBitmap!=='function')throw Error('Transferência de quadro indisponível');
 renderer=L.createShadowRenderer(shadowCanvas,()=>{},{makeCanvas,cacheBytes:8*1024*1024,reuseParallel:true,normalBlend:true});
 self.postMessage({type:'ready'});
}catch(error){self.postMessage({type:'error',message:String(error.message||error)});}
self.onmessage=async({data:job})=>{
 if(job.type==='animation-clear'){animations.retain([]);return;}
 if(job.type!=='render'||!renderer||busy)return;busy=true;
 try{
  if(job.texture&&job.epoch+':'+job.texture.key!==textureKey){
   const field=makeCanvas();const size=L.renderLightTexture(field,job.texture.lights,job.texture.world,{makeCanvas,maxPixels:job.texture.maxPixels??600000,maxSide:job.texture.maxSide??1200});
   if(size&&typeof field.convertToBlob==='function'){
    const blob=await field.convertToBlob({type:'image/png'});textureKey=job.epoch+':'+job.texture.key;
    self.postMessage({type:'texture',epoch:job.epoch,key:job.texture.key,blob,...size});
   }
   field.width=field.height=1;
  }
  animations.retain(job.tokens.filter(t=>t.animationStart!==undefined).map(t=>t.image.src));
  if(!job.lights.length||!job.view||!job.tokens.length){renderer.clear();self.postMessage({type:'frame',id:job.id,epoch:job.epoch,view:job.view,hidden:true});return;}
  // Load unique assets once (sequentially bounded); reuse low-resolution
  // alpha textures rather than transferring every full PNG every frame.
  const tokens=[];
  for(const t of job.tokens){const image=await imageFor(t.image),frameImage=t.animationStart!==undefined?animations.frame(image,Math.max(0,Date.now()-t.animationStart)):null;tokens.push({rect:t.rect,moving:t.moving,image,frameImage});}
  const changed=renderer.render(job.lights,tokens,job.view,job.lightingKey,{cacheCasts:job.cacheCasts});
  if(changed===false){self.postMessage({type:'frame',id:job.id,epoch:job.epoch,unchanged:true});return;}
  const hidden=!!shadowCanvas.hidden;
  const bitmap=hidden?null:shadowCanvas.transferToImageBitmap();
  const message={type:'frame',id:job.id,epoch:job.epoch,view:job.view,hidden,bitmap,normalBlend:!!shadowCanvas.shadowNormalBlend};
  self.postMessage(message,bitmap?[bitmap]:[]);
 }catch(error){self.postMessage({type:'error',id:job.id,epoch:job.epoch,message:String(error.message||error)});}
 finally{while(images.size>MAX_IMAGES){const first=images.keys().next().value;release(images.get(first));images.delete(first);}busy=false;}
};
