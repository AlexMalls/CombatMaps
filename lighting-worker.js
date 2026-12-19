/* Background renderer: no DOM, no project writes. A failed capability or image
   request returns an error so the page can use its existing compatible engine. */
'use strict';
importScripts('lighting.js?v=autoformation16','animated-shadow.js?v=autoformation16');
const L=self.CombatLighting;
let renderer,shadowCanvas,detailRenderer,detailCanvas,detailLimit=0,detailAnimations,textureKey='',busy=false,dropDetailPending=false;
const images=new Map(),detailImages=new Map(),MAX_IMAGES=36;
const makeCanvas=()=>new OffscreenCanvas(32,32);
const animations=self.CombatAnimatedShadows.create({onStatus:(src,status)=>self.postMessage({type:'animation-status',src,status})});
function release(item){try{item.bitmap.close();}catch{}}
function dropDetail(){detailRenderer?.clear();detailAnimations?.clear();detailRenderer=detailAnimations=null;if(detailCanvas)detailCanvas.width=detailCanvas.height=1;detailCanvas=null;for(const image of detailImages.values())release(image);detailImages.clear();}
async function imageFor(desc,limit=256){
 const {src,naturalWidth,naturalHeight}=desc,key=JSON.stringify([src,naturalWidth,naturalHeight,limit]),cache=limit>256?detailImages:images;
 if(cache.has(key)){const value=cache.get(key);cache.delete(key);cache.set(key,value);return value;}
 const response=await fetch(src,{mode:'cors',credentials:'same-origin'});
 if(!response.ok)throw Error('Imagem de sombra indisponível');
 const blob=await response.blob(),scale=Math.min(1,limit/Math.max(naturalWidth,naturalHeight));
 let bitmap;
 try{bitmap=await createImageBitmap(blob,{resizeWidth:Math.max(1,Math.round(naturalWidth*scale)),resizeHeight:Math.max(1,Math.round(naturalHeight*scale)),resizeQuality:'medium'});}
 catch{bitmap=await createImageBitmap(blob);}
 const image={src,naturalWidth,naturalHeight,complete:true,bitmap};
 cache.set(key,image);
 
 return image;
}
try{
 if(typeof OffscreenCanvas!=='function'||typeof createImageBitmap!=='function')throw Error('Canvas em worker indisponível');
 shadowCanvas=makeCanvas();if(!shadowCanvas.getContext('2d')||typeof shadowCanvas.transferToImageBitmap!=='function')throw Error('Transferência de quadro indisponível');
 renderer=L.createShadowRenderer(shadowCanvas,()=>{},{makeCanvas,cacheBytes:8*1024*1024,reuseParallel:true,normalBlend:true});
 self.postMessage({type:'ready'});
}catch(error){self.postMessage({type:'error',message:String(error.message||error)});}
self.onmessage=async({data:job})=>{
 if(job.type==='detail-clear'){if(busy)dropDetailPending=true;else dropDetail();return;}
 if(job.type==='animation-clear'){animations.retain([]);detailAnimations?.retain([]);return;}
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
  if(job.releaseDetail)dropDetail();else if(!job.detailView)detailAnimations?.retain([]);
  if(!job.lights.length||!job.view||!job.tokens.length){renderer.clear();detailRenderer?.clear();self.postMessage({type:'frame',id:job.id,epoch:job.epoch,view:job.view,hidden:true,...(job.detailView?{detail:{view:job.detailView,hidden:true}}:{})});return;}
  // Load unique assets once (sequentially bounded); reuse low-resolution
  // alpha textures rather than transferring every full PNG every frame.
  const tokens=[],now=Date.now();
  for(const t of job.tokens){const image=await imageFor(t.image),frameImage=t.animationStart!==undefined?animations.frame(image,Math.max(0,now-t.animationStart)):null;tokens.push({rect:t.rect,moving:t.moving,rotation:t.rotation,shadowMode:t.shadowMode,image,frameImage,animationStart:t.animationStart});}
  const changed=renderer.render(job.lights,tokens,job.view,job.lightingKey,{cacheCasts:job.cacheCasts});
  const hidden=!!shadowCanvas.hidden,bitmap=changed===false||hidden?null:shadowCanvas.transferToImageBitmap();
  const message={type:'frame',id:job.id,epoch:job.epoch,view:job.view,hidden,bitmap,unchanged:changed===false,normalBlend:!!shadowCanvas.shadowNormalBlend};
  const transfer=bitmap?[bitmap]:[];
  if(job.detailView){
   try{
    const v=job.detailView,limit=v.maskLimit||512;
    if(!detailRenderer||detailLimit!==limit){
     detailRenderer?.clear();detailAnimations?.clear();detailLimit=limit;detailCanvas=makeCanvas();
     detailRenderer=L.createShadowRenderer(detailCanvas,()=>{},{makeCanvas,cacheBytes:limit>512?8*1024*1024:4*1024*1024,reuseParallel:true,normalBlend:true,maskLimit:limit,maxSprites:limit>512?16:8,maxAnimatedSprites:12});
     detailAnimations=self.CombatAnimatedShadows.create({onStatus:()=>self.postMessage({type:'detail-ready'}),maxSide:limit>512?480:352,maxAssets:3,packed:true,concurrency:1});
    }
    const visible=L.detailShadowTokens(job.lights,tokens,v),high=[];
    detailAnimations.retain(visible.filter(t=>t.animationStart!==undefined).map(t=>t.image.src));
    for(const t of visible){
     const image=Math.max(t.image.naturalWidth,t.image.naturalHeight)>256?{...await imageFor(t.image,limit),shadowReference:t.image}:t.image;
     const frameImage=t.animationStart!==undefined?detailAnimations.frame(image,Math.max(0,now-t.animationStart)):null;
     high.push({...t,image,frameImage:frameImage||(t.frameImage?{...t.frameImage,baseImage:image}:null)});
    }
    const revised=detailRenderer.render(job.lights,high,v,job.lightingKey,{cacheCasts:job.cacheCasts,forceFrame:!!job.forceDetail});
    const detailHidden=!!detailCanvas.hidden,detailBitmap=revised===false||detailHidden?null:detailCanvas.transferToImageBitmap();
    message.detail={view:v,hidden:detailHidden,bitmap:detailBitmap,unchanged:revised===false,normalBlend:!!detailCanvas.shadowNormalBlend};
    if(detailBitmap)transfer.push(detailBitmap);
   }catch{message.detail={view:job.detailView,error:true};}
  }
  self.postMessage(message,transfer);
 }catch(error){self.postMessage({type:'error',id:job.id,epoch:job.epoch,message:String(error.message||error)});}
 finally{for(const [cache,limit] of [[images,MAX_IMAGES],[detailImages,10]])while(cache.size>limit){const first=cache.keys().next().value;release(cache.get(first));cache.delete(first);}busy=false;if(dropDetailPending){dropDetailPending=false;dropDetail();}}
};
