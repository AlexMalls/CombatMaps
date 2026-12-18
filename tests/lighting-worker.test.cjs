const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),L=require('../lighting.js'),Client=require('../lighting-worker-client.js');
let canvasModule;try{canvasModule=require('@napi-rs/canvas');}catch{}
const light=(patch={})=>({id:'a',type:'radial',name:'Luz',x:100,y:100,color:'#ffffff',radius:10,intensity:100,enabled:true,dynamicDistance:false,shadowHeight:0,shadowDynamicDefinition:false,shadowDefinition:80,...patch});
test('shared light texture matches rotated rectangles, radial range and focal coverage',{skip:!canvasModule},()=>{
 const {createCanvas}=canvasModule,makeCanvas=()=>createCanvas(32,32),c=makeCanvas(),world={width:320,height:200};
 const px=(x,y)=>[...c.getContext('2d').getImageData(x,y,1,1).data];
 let list=L.prepare([light({type:'cylindrical',x:160,y:100,width:6,height:2,direction:45,softness:0})],24);
 L.renderLightTexture(c,list,world,{makeCanvas});
 assert.ok(px(160,100)[3]>175);assert.ok(px(205,145)[3]>175);assert.equal(px(205,55)[3],0);
 list=L.prepare([light({type:'focal',direction:0,aperture:40,softness:30,radius:6})],24);
 L.renderLightTexture(c,list,world,{makeCanvas});
 assert.ok(px(180,100)[3]>160);assert.equal(px(20,100)[3],0);assert.equal(px(180,150)[3],0);
 list=L.prepare([light({radius:4})],24);L.renderLightTexture(c,list,world,{makeCanvas});
 assert.ok(px(100,100)[3]>175);assert.equal(px(220,100)[3],0);
 const capped=L.lightTextureSize({width:20000,height:14000});assert.ok(capped.width<=1200&&capped.width*capped.height<=602000);
});
function harness(){
 const messages=[],draws=[],textures=[],fallbacks=[],timers=new Map();let id=0,revoked=[];
 const worker={postMessage:m=>messages.push(m),terminate(){this.terminated=true}};
 const ctx={setTransform(){},clearRect(){},drawImage(b){draws.push(b);}};
 const canvas={style:{},hidden:true,getContext:()=>ctx};
 const r=Client.create({canvas,workerFactory:()=>worker,fallback:()=>({render:(...a)=>fallbacks.push(a),clear(){}}),onTexture:t=>textures.push(t),urlApi:{createObjectURL:()=>('blob:'+ ++id),revokeObjectURL:u=>revoked.push(u)},setTimer:f=>{timers.set(++id,f);return id},clearTimer:i=>timers.delete(i)});
 const input={image:{complete:true,src:'https://example.test/sprite.png',naturalWidth:40,naturalHeight:40},rect:{left:0,top:0,width:40,height:40}};
 const view={left:0,top:0,ratio:1,pixelWidth:300,pixelHeight:200};
 const render=(x,key='a')=>{input.rect={...input.rect,left:x};r.render([light()], [input],view,'lights',{texture:{key,world:{width:300,height:200},lights:[light()]}});};
 const send=data=>worker.onmessage({data});
 const frame=(job,bitmap={close(){this.closed=true}})=>send({type:'frame',id:job.id,epoch:job.epoch,view,bitmap,hidden:false});
 return {r,worker,messages,draws,textures,fallbacks,render,send,frame,canvas,revoked,timers};
}
test('worker queue keeps only the most recent pending movement and paints in order',()=>{
 const h=harness();h.render(0);h.render(10);assert.equal(h.messages.length,0);h.send({type:'ready'});assert.equal(h.messages.length,1);assert.equal(h.messages[0].tokens[0].rect.left,10);
 h.render(20);h.render(30);h.render(40);
 assert.equal(h.messages.length,1);
 const b={close(){this.closed=true}};h.frame(h.messages[0],b);assert.equal(b.closed,true);assert.equal(h.messages.length,2);assert.equal(h.messages[1].tokens[0].rect.left,40);
 h.frame(h.messages[1]);assert.equal(h.draws.length,2);assert.equal(h.canvas.hidden,false);
 h.render(40);assert.equal(h.messages.length,2);
});
test('clear ignores previous scene frames and revokes old shared light texture',()=>{
 const h=harness();h.send({type:'ready'});h.render(0);const first=h.messages[0];
 h.send({type:'texture',epoch:first.epoch,key:'a',blob:{},worldWidth:300,worldHeight:200});assert.equal(h.textures[0].width,300);
 h.r.clear();h.render(50,'b');h.frame(first);assert.equal(h.draws.length,0);assert.equal(h.messages.length,2);assert.equal(h.messages[1].tokens[0].rect.left,50);
 assert.equal(h.revoked.length,1);h.frame(h.messages[1]);assert.equal(h.draws.length,1);
});
test('worker failure preserves shadows by invoking synchronous compatibility renderer at latest destination',()=>{
 const h=harness();h.send({type:'ready'});h.render(0);h.render(75);h.send({type:'error',message:'unsupported'});
 assert.equal(h.r.mode(),'compatibility');assert.equal(h.worker.terminated,true);assert.equal(h.fallbacks.length,1);assert.equal(h.fallbacks[0][1][0].rect.left,75);
 h.render(90);assert.equal(h.fallbacks.length,2);
});
test('actual worker script renders a texture and transferable shadow frame from a cached decoded asset',{skip:!canvasModule},async()=>{
 const {createCanvas,loadImage}=canvasModule,art=createCanvas(40,40);art.getContext('2d').fillRect(8,8,24,24);
 const bytes=art.toBuffer('image/png'),messages=[];let fetches=0;
 const OffscreenCanvas=function(w,h){const c=createCanvas(w,h);c.convertToBlob=async()=>new Blob([c.toBuffer('image/png')]);c.transferToImageBitmap=()=>c;return c;};
 const ctx=vm.createContext({OffscreenCanvas,createImageBitmap:async blob=>loadImage(Buffer.from(await blob.arrayBuffer())),fetch:async()=>{fetches++;return {ok:true,blob:async()=>new Blob([bytes])};},self:{postMessage:m=>messages.push(m)},Blob});
 ctx.importScripts=(...paths)=>paths.forEach(path=>vm.runInContext(fs.readFileSync(require.resolve('../'+path.split('?')[0]),'utf8'),ctx));ctx.self.CombatLighting=undefined;
 // The browser worker's self and globalThis are the same object.
 vm.runInContext('self=globalThis;self.postMessage=m=>messages.push(m);',Object.assign(ctx,{messages}));
 vm.runInContext(fs.readFileSync(require.resolve('../lighting-worker.js'),'utf8'),ctx);
 assert.equal(messages[0].type,'ready');
 const prepared=L.prepare([light({x:20,y:151.5,radius:20})],48),view=L.shadowViewport({width:640,height:320},{width:640,height:320},{x:0,y:0},1,1);
 const job={type:'render',id:1,epoch:0,lightingKey:'a',lights:prepared,view,texture:{key:'texture-a',lights:prepared,world:{width:640,height:320}},tokens:[{rect:{left:140,top:120,width:40,height:40},moving:false,image:{src:'https://example.test/sprite.png',naturalWidth:40,naturalHeight:40}}]};
 await ctx.onmessage({data:job});
 assert.equal(messages[1].type,'texture');assert.equal(messages[2].type,'frame');assert.ok(messages[2].bitmap);assert.ok(messages[2].bitmap.getContext('2d').getImageData(220,151,1,1).data[0]<160);
 job.id=2;job.tokens[0].rect.left=180;job.tokens[0].moving=true;await ctx.onmessage({data:job});
 assert.equal(messages[3].type,'frame');assert.equal(fetches,1);
});

test('stationary world cache creates one worker frame across camera moves, then invalidates on real scene changes',()=>{
 const h=harness(),world={width:1920,height:1080};
 h.send({type:'ready'});
 const image={complete:true,src:'https://example.test/asset.png',naturalWidth:40,naturalHeight:40},token={image,rect:{left:240,top:120,width:40,height:40},moving:false};
 const lights=L.prepare([light()],48);
 const render=(key='scene')=>h.r.render(lights,[token],L.shadowWorldViewport(world),key,{cacheCasts:true});
 render();assert.equal(h.messages.length,1);h.frame(h.messages[0]);
 // 120 idle or camera-driven render requests must not enqueue anything.
 for(let i=0;i<120;i++)render();
 assert.equal(h.messages.length,1);assert.equal(h.draws.length,1);
 token.rect={...token.rect,left:480};render();assert.equal(h.messages.length,2);h.frame(h.messages[1]);
 render('changed-light');assert.equal(h.messages.length,3);h.frame(h.messages[2]);
 token.image={...image,src:'https://example.test/other.png'};render('changed-light');assert.equal(h.messages.length,4);
});

test('world-space shadow raster covers the complete scene at bounded mobile memory cost',()=>{
 const view=L.shadowWorldViewport({width:1920,height:1080});assert.equal(view.left,0);assert.equal(view.top,0);assert.equal(view.width,1920);assert.equal(view.height,1080);
 for(const [width,height] of [[1920,1080],[768,1024],[16384,16384],[32768,1024]]){
  const v=L.shadowWorldViewport({width,height});assert.ok(v.pixelWidth<=1536&&v.pixelHeight<=1536);assert.ok(v.pixelWidth*v.pixelHeight<=903072);
  assert.ok(v.pixelWidth/v.ratio>=width&&v.pixelHeight/v.ratio>=height);
 }
 assert.equal(L.shadowWorldViewport({width:0,height:1080}),null);
});

test('both desktop and mobile camera edits bypass the full lighting scheduler, retaining editor handles',()=>{
 const src=fs.readFileSync(require.resolve('../lighting.js'),'utf8'),start=src.indexOf(' function cameraChanged(){'),end=src.indexOf('\n function refresh()',start);
 const calls=[],ctx=vm.createContext({optimized:true,dock:{dataset:{open:'false'}},editor:{hidden:true},canEdit:()=>true,lights:()=>[],schedule:()=>calls.push('render'),renderMarkers:()=>calls.push('markers'),renderAim:()=>calls.push('aim'),positionEditor:()=>calls.push('editor')});
 vm.runInContext(src.slice(start,end),ctx);
 for(let i=0;i<100;i++)ctx.cameraChanged();
 assert.deepEqual(calls,[]);
 ctx.dock.dataset.open='true';ctx.editor.hidden=false;ctx.cameraChanged();assert.deepEqual(calls,['markers','aim','editor']);
 ctx.optimized=false;ctx.cameraChanged();assert.deepEqual(calls,['markers','aim','editor','markers','aim','editor']);
});

test('desktop resolution is higher than mobile while staying world-space and bounded',()=>{
 const world={width:1920,height:1080},mobile=L.shadowWorldViewport(world,.62,900000,1536),desktop=L.shadowWorldViewport(world,1,3000000,2560);
 assert.equal(desktop.left,0);assert.equal(desktop.top,0);assert.equal(desktop.pixelWidth,1920);assert.equal(desktop.pixelHeight,1080);assert.ok(desktop.pixelWidth>mobile.pixelWidth);
 const huge=L.shadowWorldViewport({width:16000,height:10000},2,3000000,2560);assert.ok(huge.pixelWidth<=2560&&huge.pixelWidth*huge.pixelHeight<3005000);
 const mobileTexture=L.lightTextureSize(world,600000,1200),desktopTexture=L.lightTextureSize(world,2000000,2048);assert.ok(desktopTexture.width>mobileTexture.width&&desktopTexture.width*desktopTexture.height<=2005000);
});

test('only opt-in animated assets schedule new worker frames; switching back to static stops the timer',()=>{
 const previous=global.CombatAnimatedShadows,clock=Date.now;let now=10000;Date.now=()=>now;global.CombatAnimatedShadows=require('../animated-shadow.js');
 try{
  const h=harness();h.send({type:'ready'});
  const image={complete:true,src:'https://example.test/tropa.webp',naturalWidth:48,naturalHeight:48},t={rect:{left:100,top:100,width:48,height:48},image};
  const view=L.shadowWorldViewport({width:300,height:200});
  const render=staticShadows=>h.r.render([light({shadowStatic:staticShadows})],[t],view,'s'+staticShadows);
  render(true);assert.equal(h.messages[0].tokens[0].animationStart,undefined);h.frame(h.messages[0]);assert.equal(h.timers.size,0);
  render(false);assert.equal(h.messages[1].tokens[0].animationStart,10000);h.frame(h.messages[1]);assert.equal(h.timers.size,0);
  h.send({type:'animation-status',src:image.src,status:'animated'});assert.equal(h.timers.size,1);
  now+=150;const [id,callback]=[...h.timers.entries()][0];h.timers.delete(id);callback();assert.equal(h.messages.length,3);h.frame(h.messages[2]);assert.equal(h.timers.size,1);
  render(true);h.frame(h.messages[3]);assert.equal(h.timers.size,0);
 }finally{global.CombatAnimatedShadows=previous;Date.now=clock;}
});
