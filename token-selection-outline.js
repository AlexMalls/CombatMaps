/* A cached, single exterior silhouette for each token asset.
   No per-frame work, SVG filters, or changes to the token's hit area. */
(function(root){
 'use strict';
 const MAX_SIDE=224,PAD=8;
 function distance(mask,w,h,target){
  const d=new Uint16Array(mask.length);for(let i=0;i<d.length;i++)d[i]=mask[i]===target?0:30000;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;let v=d[i];if(x)v=Math.min(v,d[i-1]+3);if(y){v=Math.min(v,d[i-w]+3);if(x)v=Math.min(v,d[i-w-1]+4);if(x+1<w)v=Math.min(v,d[i-w+1]+4);}d[i]=v;}
  for(let y=h-1;y>=0;y--)for(let x=w-1;x>=0;x--){const i=y*w+x;let v=d[i];if(x+1<w)v=Math.min(v,d[i+1]+3);if(y+1<h){v=Math.min(v,d[i+w]+3);if(x)v=Math.min(v,d[i+w-1]+4);if(x+1<w)v=Math.min(v,d[i+w+1]+4);}d[i]=v;}
  return d;
 }
 function close(mask,w,h,r){
  const d=distance(mask,w,h,1),expanded=Uint8Array.from(d,v=>+(v<=3*r)),e=distance(expanded,w,h,0);
  return Uint8Array.from(e,(v,i)=>+(mask[i]||v>3*r));
 }
 function flood(mask,w,h,seed,seen,value){
  const queue=new Int32Array(mask.length);let head=0,tail=1;seen[seed]=1;queue[0]=seed;
  while(head<tail){
   const i=queue[head++],x=i%w;
   const visit=j=>{if(!seen[j]&&mask[j]===value){seen[j]=1;queue[tail++]=j;}};
   if(x)visit(i-1);if(x+1<w)visit(i+1);if(i>=w)visit(i-w);if(i+w<mask.length)visit(i+w);
  }
  return tail;
 }
 function single(mask,w,h){
  const first=mask.indexOf(1);if(first<0)return false;
  const seen=new Uint8Array(mask.length);flood(mask,w,h,first,seen,1);
  return !mask.some((v,i)=>v&&!seen[i]);
 }
 function fillHoles(mask,w,h){
  const outside=new Uint8Array(mask.length);flood(mask,w,h,0,outside,0);
  return Uint8Array.from(mask,(v,i)=>+(v||!outside[i]));
 }
 function convexHull(mask,w,h){
  const points=[];
  for(let y=0;y<h;y++){let l=w,r=-1;for(let x=0;x<w;x++)if(mask[y*w+x]){l=Math.min(l,x);r=x;}if(r>=0){points.push([l,y],[r+1,y],[l,y+1],[r+1,y+1]);}}
  points.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  function half(list){const out=[];for(const p of list){while(out.length>1&&cross(out.at(-2),out.at(-1),p)<=0)out.pop();out.push(p);}out.pop();return out;}
  return half(points).concat(half(points.reverse()));
 }
 function exteriorPath(mask,w,h){
  const next=new Map(),stride=w+1;
  const edge=(x,y,xx,yy)=>{const a=y*stride+x,b=yy*stride+xx;let list=next.get(a);if(!list)next.set(a,list=[]);list.push(b);};
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(mask[y*w+x]){
   const i=y*w+x;
   if(!y||!mask[i-w])edge(x,y,x+1,y);
   if(x===w-1||!mask[i+1])edge(x+1,y,x+1,y+1);
   if(y===h-1||!mask[i+w])edge(x+1,y+1,x,y+1);
   if(!x||!mask[i-1])edge(x,y+1,x,y);
  }
  function direction(a,b){const d=b-a;return d===1?0:d===stride?1:d===-1?2:3;}
  const loops=[];
  while(next.size){
   const start=next.keys().next().value,points=[];let current=start,previous=null;
   do{
    points.push([current%stride,Math.floor(current/stride)]);
    const options=next.get(current);if(!options?.length)break;
    let index=0;
    if(previous!==null&&options.length>1){const dir=direction(previous,current),priority=[1,0,3,2];index=options.map(b=>priority.indexOf((direction(current,b)-dir+4)%4)).reduce((best,v,i,a)=>v<a[best]?i:best,0);}
    const following=options.splice(index,1)[0];if(!options.length)next.delete(current);
    previous=current;current=following;
   }while(current!==start);
   if(current===start&&points.length>=3)loops.push(points);
  }
  // Only the outside path, never the boundaries of transparent holes.
  const area=pts=>Math.abs(pts.reduce((sum,p,i)=>sum+p[0]*pts[(i+1)%pts.length][1]-p[1]*pts[(i+1)%pts.length][0],0));
  return loops.sort((a,b)=>area(b)-area(a))[0]||[];
 }
 function simplify(points,tolerance=1.5){
  if(points.length<4)return points;
  const p=points.concat([points[0]]),keep=new Uint8Array(p.length);keep[0]=keep[p.length-1]=1;
  function segment(a,b){const ax=p[a][0],ay=p[a][1],dx=p[b][0]-ax,dy=p[b][1]-ay,len=dx*dx+dy*dy;let max=tolerance*tolerance,k=-1;
   for(let i=a+1;i<b;i++){const x=p[i][0]-ax,y=p[i][1]-ay,t=len?Math.max(0,Math.min(1,(x*dx+y*dy)/len)):0,d=(x-t*dx)**2+(y-t*dy)**2;if(d>max){max=d;k=i;}}
   if(k>=0){keep[k]=1;segment(a,k);segment(k,b);}
  }
  segment(0,p.length-1);return p.slice(0,-1).filter((_,i)=>keep[i]);
 }
 function roundedPath(points,radius){
  const format=p=>p.map(v=>Math.round(v*100)/100).join(' ');
  const towards=(a,b)=>{const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy),t=length?Math.min(.5,radius/length):0;return [a[0]+dx*t,a[1]+dy*t];};
  const entries=points.map((p,i)=>towards(p,points[(i+points.length-1)%points.length]));
  const exits=points.map((p,i)=>towards(p,points[(i+1)%points.length]));
  let path='M'+format(entries[0]);
  for(let i=0;i<points.length;i++){if(i)path+='L'+format(entries[i]);path+='Q'+format(points[i])+' '+format(exits[i]);}
  return path+'Z';
 }
 function makeOutline(rgba,width,height){
  if(!width||!height)return null;
  // The padded canvas keeps the complete line visible even for opaque art.
  const w=width+PAD*2,h=height+PAD*2,raw=new Uint8Array(w*h);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)raw[(y+PAD)*w+x+PAD]=+(rgba[(y*width+x)*4+3]>=48);
  if(!raw.some(Boolean))return null;
  // Join nearby soldiers and small concavities into one formation boundary.
  // Far-apart islands use a single enclosing hull, not separate outlines.
  const max=Math.max(width,height),r=Math.max(2,Math.round(max*.045));
  // Additional workspace for the closing radius prevents clipping near the border.
  const extra=Math.max(r,Math.round(max*.10)),ew=w+2*extra,eh=h+2*extra,extended=new Uint8Array(ew*eh);
  for(let y=0;y<h;y++)extended.set(raw.subarray(y*w,(y+1)*w),(y+extra)*ew+extra);
  let joined=close(extended,ew,eh,r);
  if(!single(joined,ew,eh))joined=close(extended,ew,eh,extra);
  const merged=new Uint8Array(w*h);
  for(let y=0;y<h;y++)merged.set(joined.subarray((y+extra)*ew+extra,(y+extra)*ew+extra+w),y*w);
  const d=distance(merged,w,h,1),expanded=Uint8Array.from(d,v=>+(v<=9));
  const mask=fillHoles(expanded,w,h),connected=single(mask,w,h);
  const points=simplify(connected?exteriorPath(mask,w,h):convexHull(mask,w,h));
  if(points.length<3)return null;
  // Round the exterior with actual Bézier curves rather than a chain of
  // pixel-derived straight segments. Cap the rounding distance so long
  // sides and major silhouette features stay close to their original shape.
  const path=roundedPath(points,Math.max(1.5,max*.022));
  return {path,width:w,height:h,displayWidth:w*100/max,displayHeight:h*100/max,points};
 }
 function svgUrl(outline){
  const {path,width,height}=outline;
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+width+' '+height+'"><path d="'+path+'" fill="none" stroke="#073d3d" stroke-opacity=".72" stroke-width="3" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/><path d="'+path+'" fill="none" stroke="#cfffe8" stroke-opacity=".78" stroke-width="1.4" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/></svg>';
  return 'url("data:image/svg+xml,'+encodeURIComponent(svg)+'")';
 }
 // Bulk selections reuse a single bitmap rather than rasterizing the
 // same complex vector outline separately for every selected token.
 function rasterUrl(outline,canvas){
  if(typeof root.Path2D!=='function'||typeof canvas.toDataURL!=='function')return null;
  try{
   canvas.width=outline.width*2;canvas.height=outline.height*2;
   const ctx=canvas.getContext('2d');ctx.scale(2,2);ctx.lineJoin=ctx.lineCap='round';
   const path=new root.Path2D(outline.path),factor=Math.max(outline.width,outline.height)/96;
   ctx.strokeStyle='rgba(7,61,61,.72)';ctx.lineWidth=3*factor;ctx.stroke(path);
   ctx.strokeStyle='rgba(207,255,232,.78)';ctx.lineWidth=1.4*factor;ctx.stroke(path);
   return 'url("'+canvas.toDataURL('image/png')+'")';
  }catch{return null;}
 }
 // The outline geometry is shared with selection. Static dash variants are
 // baked at 2× resolution, then reused by every instance of the same asset.
 const DEFAULT_TRACE=Object.freeze({enabled:false,differentiate:false,color:'#cfffe8',enemyColor:'#ff7777',thickness:2,opacity:85});
 function traceSettings(value){
  const color=(v,fallback)=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)?v.toLowerCase():fallback;
  const number=(v,fallback,min,max)=>Number.isFinite(v)?Math.max(min,Math.min(max,Math.round(v))):fallback;
  return {enabled:value?.enabled===true,differentiate:value?.differentiate===true,color:color(value?.color,DEFAULT_TRACE.color),enemyColor:color(value?.enemyColor,DEFAULT_TRACE.enemyColor),thickness:number(value?.thickness,DEFAULT_TRACE.thickness,1,6),opacity:number(value?.opacity,DEFAULT_TRACE.opacity,0,100)};
 }
 function traceColor(settings,faction){return settings.differentiate&&faction==='enemy'?settings.enemyColor:settings.color;}
 function traceMetrics(outline,thickness){
  const max=Math.max(outline.width,outline.height)-2*PAD,scale=max/96,extra=8;
  const width=outline.width+extra*2,height=outline.height+extra*2,stroke=thickness*scale;
  return {width,height,extra,stroke,dash:Math.max(5,thickness*2.7)*scale,gap:Math.max(4,thickness*2)*scale,displayWidth:width*100/max,displayHeight:height*100/max};
 }
 const traceVariants=new WeakMap();
 function traceArtwork(outline,color,thickness,makeCanvas){
  let variants=traceVariants.get(outline);if(!variants)traceVariants.set(outline,variants=new Map());
  const key=color+':'+thickness;if(variants.has(key))return variants.get(key);
  const m=traceMetrics(outline,thickness),{width,height,extra,stroke,dash,gap}=m;let url;
  if(typeof root.Path2D==='function'){
   let canvas;
   try{
    canvas=makeCanvas();canvas.width=width*2;canvas.height=height*2;
    const ctx=canvas.getContext('2d');ctx.scale(2,2);ctx.translate(extra,extra);ctx.lineJoin=ctx.lineCap='round';ctx.lineWidth=stroke;ctx.strokeStyle=color;ctx.setLineDash([dash,gap]);ctx.stroke(new root.Path2D(outline.path));
    url='url("'+canvas.toDataURL('image/png')+'")';
   }catch{}finally{if(canvas)canvas.width=canvas.height=1;}
  }
  if(!url){
   const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+[-extra,-extra,width,height].join(' ')+'"><path d="'+outline.path+'" fill="none" stroke="'+color+'" stroke-width="'+stroke+'" stroke-dasharray="'+dash+' '+gap+'" stroke-linecap="round" stroke-linejoin="round"/></svg>';
   url='url("data:image/svg+xml,'+encodeURIComponent(svg)+'")';
  }
  const result={...m,url};if(variants.size>=6)variants.delete(variants.keys().next().value);variants.set(key,result);return result;
 }
 function create({makeCanvas=()=>document.createElement('canvas'),loadImage=src=>new Promise((resolve,reject)=>{const image=new Image();image.crossOrigin='anonymous';image.onload=()=>resolve(image);image.onerror=reject;image.src=src;}),schedule=fn=>setTimeout(fn,0),maxAssets=96,isEnabled=()=>true,makeTraceNode=()=>{const node=document.createElement('span');node.className='token__trace';node.setAttribute('aria-hidden','true');return node;}}={}){
  const cache=new Map(),applied=new WeakMap(),traced=new WeakMap(),queue=[];let queued=false;
  const srcOf=image=>image?.src||'';
  function read(image){
   const scale=MAX_SIDE/Math.max(image.naturalWidth,image.naturalHeight),w=Math.max(1,Math.round(image.naturalWidth*scale)),h=Math.max(1,Math.round(image.naturalHeight*scale)),canvas=makeCanvas();
   canvas.width=w;canvas.height=h;
   try{const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0,w,h);const outline=makeOutline(ctx.getImageData(0,0,w,h).data,w,h);return outline?{...outline,url:svgUrl(outline),raster:rasterUrl(outline,canvas)}:null;}
   finally{canvas.width=canvas.height=1;}
  }
  function pump(){
   if(queued||!queue.length)return;queued=true;
   schedule(()=>{queued=false;const job=queue.shift();job();pump();});
  }
  function request(src,image){
   let entry=cache.get(src);
   if(entry){cache.delete(src);cache.set(src,entry);return entry.promise;}
   entry={pending:true};entry.promise=new Promise(resolve=>{
    queue.push(async()=>{let value=null;
     try{if(srcOf(image)!==src||!image.complete)throw Error("Image changed");value=read(image);}catch{try{value=read(await loadImage(src));}catch{}}
     entry.pending=false;resolve(value);
     while(cache.size>maxAssets){const idle=[...cache].find(([,e])=>!e.pending);if(!idle)break;cache.delete(idle[0]);}
    });pump();
   });cache.set(src,entry);return entry.promise;
  }
  function update(token){
   if(!isEnabled()||token.dataset.selected!=='true')return;
   const image=token.querySelector('.token__image'),src=srcOf(image),prior=applied.get(token);
   if(prior?.src===src)return;
   delete token.dataset.selectionOutline;
   if(!src||!image.complete||!image.naturalWidth){applied.delete(token);return;}
   const state={src};applied.set(token,state);
   request(src,image).then(outline=>{
    if(applied.get(token)!==state||srcOf(token.querySelector('.token__image'))!==src||!outline)return;
    token.style.setProperty('--token-outline-image',outline.url);
    token.style.setProperty('--token-outline-raster',outline.raster||outline.url);
    token.style.setProperty('--token-outline-width',outline.displayWidth+'%');
    token.style.setProperty('--token-outline-height',outline.displayHeight+'%');
    token.dataset.selectionOutline='true';
   });
  }
  function updateTrace(token,settings,faction,image=token.querySelector('.token__image')){
   if(!settings.enabled)return;
   const src=srcOf(image),color=traceColor(settings,faction),thickness=settings.thickness;
   let state=traced.get(token);const key=JSON.stringify([src,color,thickness]);
   if(state?.key===key)return;
   let node=state?.node||token.querySelector('.token__trace');
   if(!node){node=makeTraceNode();token.append(node);}
   node.style.setProperty('--trace-color',color);node.style.setProperty('--trace-thickness',thickness+'px');
   if(state?.src!==src){delete node.dataset.ready;node.style.removeProperty('--trace-image');}
   if(!src||!image?.complete||!image.naturalWidth){traced.delete(token);return;}
   state={src,key,node};traced.set(token,state);
   request(src,image).then(outline=>{
    if(traced.get(token)!==state||srcOf(token.querySelector('.token__image'))!==src||!outline)return;
    const art=traceArtwork(outline,color,thickness,makeCanvas);
    node.style.setProperty('--trace-image',art.url);node.style.setProperty('--trace-width',art.displayWidth+'%');node.style.setProperty('--trace-height',art.displayHeight+'%');node.dataset.ready='true';
   });
  }
  return {update,updateTrace};
 }
 const api={makeOutline,svgUrl,create,DEFAULT_TRACE,traceSettings,traceColor,traceMetrics,traceArtwork};if(typeof module==='object')module.exports=api;else root.TokenSelectionOutline=api;
})(globalThis);
