const {test}=require('node:test'),assert=require('node:assert/strict'),A=require('../animated-shadow.js'),L=require('../lighting.js');
let canvasModule;try{canvasModule=require('@napi-rs/canvas');}catch{}
// Two transparent, lossless WebP animation frames with different arm poses.
// The second ANMF is a partial update, exercising RIFF frame composition.
const bytes=Buffer.from('UklGRqoAAABXRUJQVlA4WAoAAAASAAAALwAALwAAQU5JTQYAAAAAAAAAAABBTk1GQAAAAAQAAAMAABMAACIAAKAAAAJWUDhMJwAAAC8TgAgQDzCAAzpA8x/wUAhJknMG5295Bjn/A0T0fxyAsMDc09U/EABBTk1GNgAAAAQAAAUAACAAAAUAAPAAAAJWUDhMHgAAAC8gQAEQDzCAAzpA8x/wIMw22vxlz2DfQ4jof7DyFw==','base64');
test('animated WebP parser handles frame dimensions, offsets, timing, loop and candidate sources',()=>{
 const p=A.parseWebP(bytes);assert.deepEqual([p.width,p.height,p.loops,p.frames.length],[48,48,0,2]);assert.deepEqual(p.frames.map(f=>f.ms),[160,240]);assert.ok(p.frames[1].w<48);
 assert.equal(A.candidate('https://example.com/tropa.WebP?raw=1'),true);assert.equal(A.candidate('asset.png'),false);
 const a={samples:[{time:0,id:0},{time:160,id:1}],total:400,loops:0};
 assert.equal(A.selectFrame(a,150).id,0);assert.equal(A.selectFrame(a,160).id,1);assert.equal(A.selectFrame(a,420).id,0);assert.equal(A.selectFrame({...a,loops:1},1000).id,1);
});
test('Safari-compatible WebP frame extraction yields real differing transparent masks and preserves foot pixels',{skip:!canvasModule},async()=>{
 const {createCanvas,loadImage}=canvasModule;
 const a=await A.decodeWebP(A.parseWebP(bytes),{makeCanvas:createCanvas,decodeBitmap:async blob=>loadImage(Buffer.from(await blob.arrayBuffer())),yieldFrame:async()=>{}});
 assert.equal(a.samples.length,2);
 const alpha=(i,x,y)=>a.samples[i].canvas.getContext('2d').getImageData(x,y,1,1).data[3];
 assert.equal(alpha(0,10,12),255);assert.equal(alpha(1,10,12),0);
 assert.equal(alpha(0,36,12),0);assert.equal(alpha(1,36,12),255);
 assert.equal(alpha(0,24,39),255);assert.equal(alpha(1,24,39),255);
});
test('animation frames alter projected alpha only when static shadows are disabled; unchanged frames reuse the cache',{skip:!canvasModule},async()=>{
 const {createCanvas,loadImage}=canvasModule,makeCanvas=(w=32,h=32)=>createCanvas(w,h),world={width:500,height:300};
 const a=await A.decodeWebP(A.parseWebP(bytes),{makeCanvas,decodeBitmap:async blob=>loadImage(Buffer.from(await blob.arrayBuffer())),yieldFrame:async()=>{}});
 const base={src:'https://example.com/animated.webp',bitmap:a.samples[0].canvas,complete:true,naturalWidth:48,naturalHeight:48};
 const token={image:base,rect:{left:140,top:100,width:48,height:48}};
 const frames=a.samples.map(s=>({...base,bitmap:s.canvas,frameId:'fixture:'+s.id,baseImage:base}));
 const output=makeCanvas(),r=L.createShadowRenderer(output,()=>{},{makeCanvas,reuseParallel:true}),view=L.shadowWorldViewport(world,1,150000,500);
 const light={id:'a',name:'Luz',type:'cylindrical',color:'#ffffff',intensity:100,x:250,y:150,width:20,height:12,direction:0,enabled:true,softness:0,shadowHeight:0,shadowDefinition:100};
 const paint=(staticShadow,frame,key)=>r.render(L.prepare([{...light,shadowStatic:staticShadow}],48),[{...token,frameImage:frame}],view,key);
 const pixels=()=>Buffer.from(output.getContext('2d').getImageData(0,0,output.width,output.height).data);
 paint(true,frames[0],'static');const staticA=pixels();paint(true,frames[1],'static');const staticB=pixels();
 // Ignore the token footprint, where the actual animated blocker can change.
 const outside=(a,b)=>{let diff=0;for(let y=0;y<output.height;y++)for(let x=0;x<output.width;x++){if(x>=140&&x<188&&y>=100&&y<148)continue;if(a[(y*output.width+x)*4]!==b[(y*output.width+x)*4])diff++;}return diff;};
 assert.equal(outside(staticA,staticB),0);
 paint(false,frames[0],'animated');const animatedA=pixels();paint(false,frames[1],'animated');const animatedB=pixels();
 assert.ok(outside(animatedA,animatedB)>20);assert.equal(paint(false,frames[1],'animated'),false);
});
test('static shadows default on, validate independently and affect only shadow cache keys',()=>{
 const light={id:'a',name:'Luz',type:'radial',color:'#ffffff',intensity:70,x:100,y:100,radius:6,enabled:true,illuminateScene:false};
 assert.equal(L.staticShadows(L.validate(light)),true);assert.equal(L.validate({...light,shadowStatic:false}).shadowStatic,false);
 assert.throws(()=>L.validate({...light,shadowStatic:'false'}));
 const key=s=>L.effectRenderKeys('scene',48,L.prepare([{...light,shadowStatic:s}],48));
 assert.equal(key(true).visualKey,key(false).visualKey);assert.notEqual(key(true).shadowKey,key(false).shadowKey);
});

test('detail animation samples use compact alpha buffers at requested resolution, preserving timing and silhouette',{skip:!canvasModule},async()=>{
 const {createCanvas,loadImage}=canvasModule,p=A.parseWebP(bytes);
 const opts={makeCanvas:createCanvas,decodeBitmap:async blob=>loadImage(Buffer.from(await blob.arrayBuffer())),yieldFrame:async()=>{}};
 const low=await A.decodeWebP(p,{...opts,maxSide:24}),high=await A.decodeWebP(p,{...opts,maxSide:48,packed:true});
 assert.equal(low.samples[0].canvas.width,24);assert.equal(high.samples[0].width,48);assert.equal(high.samples[0].alpha.byteLength,48*48);
 assert.equal(high.samples[0].canvas,undefined);assert.deepEqual(high.samples.map(f=>f.time),low.samples.map(f=>f.time));
 assert.equal(high.samples[0].alpha[12*48+10],255);assert.equal(high.samples[1].alpha[12*48+10],0);
});

test('packed detail cache reconstructs the selected real alpha frame without retaining an RGBA canvas per sample',{skip:!canvasModule},async()=>{
 const {createCanvas,loadImage}=canvasModule,old=global.createImageBitmap;
 global.createImageBitmap=async blob=>loadImage(Buffer.from(await blob.arrayBuffer()));
 try{
  let ready;const loaded=new Promise(resolve=>{ready=resolve;});
  const engine=A.create({makeCanvas:createCanvas,fetchBlob:async()=>new Blob([bytes],{type:'image/webp'}),maxSide:48,maxAssets:1,packed:true,onStatus:(_,status)=>ready(status)});
  const image={src:'https://example.com/detail.webp',naturalWidth:48,naturalHeight:48,complete:true};
  engine.retain([image.src]);assert.equal(engine.frame(image,0),null);assert.equal(await loaded,'animated');
  const a=engine.frame(image,0),alpha=x=>a.bitmap.getContext('2d').getImageData(x,12,1,1).data[3];
  assert.equal(alpha(10),255);assert.equal(alpha(36),0);
  const b=engine.frame(image,200);assert.notEqual(a.frameId,b.frameId);assert.strictEqual(a.bitmap,b.bitmap);assert.equal(alpha(10),0);assert.equal(alpha(36),255);engine.clear();
 }finally{global.createImageBitmap=old;}
});

test('partial WebP updates compose before reducing the mask, retaining thin contours at odd overview resolutions',{skip:!canvasModule},async()=>{
 const {createCanvas,loadImage}=canvasModule,parsed=A.parseWebP(bytes),opts={makeCanvas:createCanvas,decodeBitmap:async blob=>loadImage(Buffer.from(await blob.arrayBuffer())),yieldFrame:async()=>{}};
 const native=await A.decodeWebP(parsed,{...opts,maxSide:48}),reduced=await A.decodeWebP(parsed,{...opts,maxSide:23,packed:true});
 for(let f=0;f<native.samples.length;f++){
  const expected=createCanvas(23,23),ctx=expected.getContext('2d');ctx.drawImage(native.samples[f].canvas,0,0,23,23);
  const rgba=ctx.getImageData(0,0,23,23).data;
  assert.deepEqual(reduced.samples[f].alpha,Uint8Array.from({length:23*23},(_,i)=>rgba[i*4+3]));
 }
});
