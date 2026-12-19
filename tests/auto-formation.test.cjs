const {test}=require('node:test'),assert=require('node:assert/strict'),L=require('../lighting.js');
function formation({connected=true,shift=0}={}){
 const w=256,h=256,data=new Uint8ClampedArray(w*h*4),centers=[];
 const put=(x,y)=>{if(x>=0&&x<w&&y>=0&&y<h)data[(y*w+x)*4+3]=255;};
 for(let row=0;row<4;row++)for(let col=0;col<5;col++){
  const x=32+col*47,y=36+row*58;centers.push({x,y});
  for(let dy=-14;dy<=16;dy++)for(let dx=-12;dx<=12;dx++)if((dx/12)**2+(dy/16)**2<=1)put(x+dx,y+dy);
  // Narrow moving equipment connects distinct torsos without becoming bodies.
  if(connected&&col<4)for(let d=0;d<=47;d++){put(x+d,y+shift);put(x+d,y+shift+1);}
  if(connected&&row<3)for(let d=0;d<=58;d++){put(x+shift,y+d);put(x+shift+1,y+d);}
 }
 return {data,w,h,centers};
}
test('connected bodies are separated by opaque cores regardless of the new filename',()=>{
 const {data,w,h,centers}=formation(),components=L.alphaContacts(data,w,h);
 assert.equal(components.length,1);
 const layout=L.inferFormationLayout(data,w,h,components);
 assert.equal(layout.contacts.length,centers.length);
 for(const {x,y} of centers){
  const c=layout.contacts.find(c=>Math.abs(c.hx*w-x)<5&&Math.abs(c.fy*h-(y+15))<7);
  assert.ok(c,'each soldier gets a ground point in its own silhouette');
  assert.equal(data[(Math.floor(c.fy*h)*w+Math.floor(c.fx*w))*4+3],255);
 }
});
test('single solid figures and already-separated formations retain the original silhouette paths',()=>{
 const {data,w,h}=formation({connected:false}),components=L.alphaContacts(data,w,h);
 assert.equal(components.length,20);assert.equal(L.inferFormationLayout(data,w,h,components),null);
 const giant=new Uint8ClampedArray(w*h*4);
 for(let y=45;y<190;y++)for(let x=55;x<195;x++)giant[(y*w+x)*4+3]=255;
 assert.equal(L.inferFormationLayout(giant,w,h),null);
});
test('automatically inferred contacts stay fixed while light height and direction change',()=>{
 const {data,w,h}=formation(),layout=L.inferFormationLayout(data,w,h);
 const fit={left:200,top:120,width:160,height:160,rotation:90};
 for(const c of layout.contacts){
  const part={...c,left:0,top:0,right:1,bottom:1,referenceHeight:1},anchor=L.rotateContact(fit,c.fx,c.fy);
  let previous=Infinity;
  for(const shadowHeight of [0,50,100]){
   const [light]=L.prepare([{type:'cylindrical',id:'a',x:280,y:200,width:30,height:30,direction:110,color:'#ffffff',intensity:100,enabled:true,shadowHeight,shadowDefinition:100}],48);
   const projection=L.projectShadowPart(L.shadowProjection(light,fit),light,fit,part);
   assert.equal(projection.ax,anchor.x);assert.equal(projection.ay,anchor.y);
   assert.ok(projection.length<previous);previous=projection.length;
  }
 }
});
let canvas;try{canvas=require('@napi-rs/canvas')}catch{}
test('new formation shadows use cached poster ownership and parallel projection when the scene is idle',{skip:!canvas},async()=>{
 const {createCanvas,loadImage}=canvas,makeCanvas=()=>createCanvas(16,16);
 const art=formation(),a=createCanvas(art.w,art.h),ctx=a.getContext('2d'),pixels=ctx.createImageData(art.w,art.h);pixels.data.set(art.data);ctx.putImageData(pixels,0,0);
 const image=await loadImage(a.toBuffer('image/png')),out=makeCanvas(),renderer=L.createShadowRenderer(out,()=>{},{makeCanvas,reuseParallel:true,normalBlend:true});
 const view=L.shadowWorldViewport({width:600,height:600},1,360000,600);
 const light=L.prepare([{type:'cylindrical',id:'a',x:300,y:300,width:30,height:30,direction:90,color:'#ffffff',intensity:100,enabled:true,shadowHeight:40,shadowDynamicDefinition:false,shadowDefinition:100}],48);
 const tokens=[{image,rect:{left:20,top:20,width:100,height:100}},{image,rect:{left:200,top:180,width:100,height:100}}];
 assert.equal(renderer.render(light,tokens,view,'formation'),true);assert.equal(renderer.stats().templateBuilds,1);assert.equal(renderer.stats().templateHits,1);
 assert.equal(renderer.render(light,tokens,view,'formation'),false);
});
