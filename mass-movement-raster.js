// Cached animation atlas for many movement guides. The browser compositor
// scrolls a prepainted bitmap; neither JS nor SVG repaints on animation ticks.
(function(root){
'use strict';
const STOPS=[[0,'rgba(207,255,232,.92)'],[.24,'rgba(214,238,226,.84)'],[.72,'rgba(241,189,130,.88)'],[1,'rgba(242,154,73,.98)']];
function planAtlas(segments,{coarse=false,world=null}={}){
 if(!segments.length)return null;
 let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
 for(const [ax,ay,bx,by] of segments){
  if(![ax,ay,bx,by].every(Number.isFinite))return null;
  x0=Math.min(x0,ax,bx);y0=Math.min(y0,ay,by);x1=Math.max(x1,ax,bx);y1=Math.max(y1,ay,by);
 }
 const pad=6;
 x0=Math.floor(x0-pad);y0=Math.floor(y0-pad);x1=Math.ceil(x1+pad);y1=Math.ceil(y1+pad);
 if(world){x0=Math.max(0,x0);y0=Math.max(0,y0);x1=Math.min(world.width,x1);y1=Math.min(world.height,y1);}
 const width=x1-x0,height=y1-y0;
 if(!(width>0&&height>0))return null;
 const maxPixels=coarse?1200000:2400000,maxSide=4096;
 const quality=coarse?(segments.length>=96?.62:.85):(segments.length>=96?.8:1);
 let frames=segments.length>=192?4:6;
 const resolution=n=>Math.min(quality,maxSide/width,maxSide/(height*n),Math.sqrt(maxPixels/(width*height*n)));
 if(frames===6&&resolution(6)<.42)frames=4;
 const ratio=resolution(frames);
 // For extremely large maps, a low-cadence vector fallback keeps thin
 // lines readable rather than shrinking them into invisible subpixels.
 if(!(ratio>=.28))return null;
 const pixelWidth=Math.max(1,Math.floor(width*ratio)),frameHeight=Math.max(1,Math.floor(height*ratio));
 return {left:x0,top:y0,width,height,frames,ratio,pixelWidth,frameHeight,pixelHeight:frameHeight*frames};
}
function paintAtlas(canvas,spec,plan){
 if(!plan)return false;
 const {segments,gradient,invalid}=spec,{left,top,width,height,pixelWidth,frameHeight,frames}=plan;
 canvas.width=pixelWidth;canvas.height=plan.pixelHeight;
 const ctx=canvas.getContext('2d');if(!ctx)return false;
 const rx=pixelWidth/width,ry=frameHeight/height;
 // One world-space path for every soldier. Rebuild the path only if the
 // browser does not support Path2D, never during playback.
 const path=typeof root.Path2D==='function'?new root.Path2D():null;
 const trace=target=>{for(const [ax,ay,bx,by] of segments){target.moveTo(ax,ay);target.lineTo(bx,by);}};
 if(path)trace(path);
 for(let i=0;i<frames;i++){
  ctx.save();
  // Isolate each sprite-sheet frame so a long diagonal cannot bleed into
  // an adjacent frame, even when parts lie outside the world bounds.
  ctx.beginPath();ctx.rect(0,i*frameHeight,pixelWidth,frameHeight);ctx.clip();
  ctx.setTransform(rx,0,0,ry,-left*rx,i*frameHeight-top*ry);
  if(invalid)ctx.strokeStyle='#ef3f3f';
  else{
   const [x1,y1,x2,y2]=gradient;
   const g=ctx.createLinearGradient(x1,y1,x2,y2);for(const [offset,color] of STOPS)g.addColorStop(offset,color);ctx.strokeStyle=g;
  }
  ctx.lineWidth=Math.max(2.5,.85/Math.min(rx,ry));ctx.lineCap='round';
  ctx.setLineDash([7,5]);ctx.lineDashOffset=-12*i/frames;
  if(path)ctx.stroke(path);else{ctx.beginPath();trace(ctx);ctx.stroke();}
  ctx.restore();
 }
 return true;
}
function create({makeElement=tag=>document.createElement(tag),setTimer=setTimeout,clearTimer=clearTimeout,delay=125,coarse=()=>root.matchMedia?.('(pointer: coarse)')?.matches===true,reduced=()=>root.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches===true,draw=paintAtlas}={}){
 const entries=new WeakMap();
 function setState(svg,state){if(svg.getAttribute('data-raster-state')!==state)svg.setAttribute('data-raster-state',state);}
 function hide(entry){if(entry.wrap)entry.wrap.hidden=true;setState(entry.svg,'pending');}
 function clear(host){
  const entry=entries.get(host);if(!entry)return;
  if(entry.timer)clearTimer(entry.timer);
  if(entry.canvas){entry.canvas.width=entry.canvas.height=1;entry.wrap.remove();}
  entry.key=null;setState(entry.svg,'pending');entries.delete(host);
 }
 function update(host,svg,spec){
  if(!spec.segments.length){clear(host);setState(svg,'pending');return;}
  let entry=entries.get(host);
  const key=spec.key+'|'+(spec.invalid?1:0)+'|'+(spec.world?spec.world.width+'x'+spec.world.height:'')+'|'+Number(coarse());
  if(entry&&entry.svg!==svg){clear(host);entry=null;}
  if(entry?.key===key)return;
  if(!entry){entry={svg,key:null,timer:0,wrap:null,canvas:null};entries.set(host,entry);}
  if(entry.timer)clearTimer(entry.timer);
  entry.key=key;hide(entry);
  // During a changing drag keep precise, static vector feedback. When
  // destinations settle, switch to the cached animation without a flash.
  entry.timer=setTimer(()=>{
   entry.timer=0;if(entry.key!==key||entries.get(host)!==entry||!svg.isConnected)return;
   if(reduced()){setState(svg,'pending');return;}
   const plan=planAtlas(spec.segments,{coarse:coarse(),world:spec.world});
   if(!plan){setState(svg,'fallback');return;}
   try{
    if(!entry.canvas){
     const wrap=makeElement('div'),canvas=makeElement('canvas');wrap.className='mass-movement-raster';wrap.setAttribute('aria-hidden','true');
     wrap.hidden=true;wrap.append(canvas);host.insertBefore(wrap,svg);entry.wrap=wrap;entry.canvas=canvas;
    }
    if(draw(entry.canvas,spec,plan)===false)throw Error('Canvas unavailable');
    Object.assign(entry.wrap.style,{left:plan.left+'px',top:plan.top+'px',width:plan.width+'px',height:plan.height+'px'});
    Object.assign(entry.canvas.style,{width:plan.width+'px',height:plan.height*plan.frames+'px'});
    entry.canvas.style.setProperty('--guide-frames',String(plan.frames));
    entry.wrap.hidden=false;setState(svg,'ready');
   }catch{
    if(entry.canvas){entry.canvas.width=entry.canvas.height=1;entry.wrap.hidden=true;}
    setState(svg,'fallback');
   }
  },delay);
 }
 return {update,clear};
}
const instance=create(),api={planAtlas,paintAtlas,create,update:instance.update,clear:instance.clear};
if(typeof module==='object')module.exports=api;else root.CombatMovementRaster=api;
})(globalThis);
