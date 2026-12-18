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

test('zoom detail is padded, resolution-adaptive, reusable, and bounded by the device budget',()=>{
 const world={width:3200,height:2000},bounds={width:1024,height:768},base=L.shadowWorldViewport(world,.62,900000,1536);
 assert.equal(L.shadowDetailViewport(world,bounds,{x:0,y:0},.3,1,base,true),null);
 const camera={x:-1800,y:-1200},detail=L.shadowDetailViewport(world,bounds,camera,3,2,base,true);
 assert.ok(detail.ratio>base.ratio*3);assert.ok(detail.width<world.width/3);assert.ok(detail.height<world.height/3);
 assert.ok(detail.left<600&&detail.top<400);assert.ok(detail.pixelWidth*detail.pixelHeight<1504000);assert.equal(detail.maskLimit,512);
 const near=L.shadowDetailViewport(world,bounds,{x:camera.x-12,y:camera.y-12},3,2,base,true,false,detail);
 assert.strictEqual(near,detail);
 const far=L.shadowDetailViewport(world,bounds,{x:-6500,y:-3000},3,2,base,true,false,detail);
 assert.notStrictEqual(far,detail);assert.ok(far.left>detail.left);
 const desktop=L.shadowDetailViewport(world,bounds,camera,6,2,base,false);
 assert.equal(desktop.maskLimit,768);assert.ok(desktop.pixelWidth*desktop.pixelHeight<3205000);
});

test('detail culling includes offscreen long casts, visible blockers, and excludes distant formations',()=>{
 const image={naturalWidth:48,naturalHeight:48,complete:true,src:'https://example.test/a.png'};
 const token=(left,top)=>({rect:{left,top,width:48,height:48},image});
 const visible=token(280,140),longCast=token(80,140),far=token(1200,900);
 const lights=L.prepare([light({type:'cylindrical',x:350,y:180,width:35,height:15,direction:0,softness:0,shadowHeight:0})],48);
 const view={left:260,top:100,width:200,height:200,ratio:3,pixelWidth:600,pixelHeight:600};
 assert.deepEqual(L.detailShadowTokens(lights,[visible,longCast,far],view),[visible,longCast]);
 assert.deepEqual(L.detailShadowTokens([], [visible,longCast,far],view),[visible]);
});

test('detail replaces rather than darkens the overview, and gestures reuse both cached layers',()=>{
 const jobs=[],draws=[],worker={postMessage:m=>jobs.push(m),terminate(){}},ctx={setTransform(){},clearRect(){},drawImage(b){draws.push(b);}};
 const canvas={hidden:true,style:{},getContext:()=>ctx},detailCanvas={hidden:true,style:{},getContext:()=>ctx};
 const r=Client.create({canvas,detailCanvas,workerFactory:()=>worker,fallback:()=>({render(){},clear(){}}),setTimer:()=>1,clearTimer(){}});
 const send=data=>worker.onmessage({data});send({type:'ready'});
 const world={width:1920,height:1080},base=L.shadowWorldViewport(world),detail=L.shadowDetailViewport(world,{width:700,height:500},{x:-400,y:-300},2,2,base,false);
 const image={complete:true,src:'https://example.test/sprite.png',naturalWidth:40,naturalHeight:40},token={rect:{left:200,top:150,width:40,height:40},image};
 const lights=L.prepare([light()],48);r.render(lights,[token],base,'scene');
 const bitmap=()=>({close(){}});
 send({type:'frame',id:jobs[0].id,epoch:0,view:base,bitmap:bitmap(),hidden:false});
 assert.equal(canvas.hidden,false);assert.equal(detailCanvas.hidden,true);
 r.setDetailView(detail);assert.equal(jobs.length,2);assert.deepEqual(jobs[1].detailView,detail);
 send({type:'frame',id:jobs[1].id,epoch:0,unchanged:true,detail:{view:detail,bitmap:bitmap(),hidden:false}});
 assert.equal(canvas.style.visibility,'hidden');assert.equal(detailCanvas.hidden,false);
 r.setDetailGesture(true);assert.equal(canvas.style.visibility,'');assert.equal(detailCanvas.hidden,true);
 for(let i=0;i<100;i++)r.checkDetailCoverage(world,{width:700,height:500},{x:-400-i,y:-300},2);
 assert.equal(jobs.length,2);
 r.setDetailGesture(false);r.setDetailView(detail);assert.equal(jobs.length,2);assert.equal(detailCanvas.hidden,false);
 r.setDetailGesture(true);token.rect={...token.rect,left:250};r.render(lights,[token],base,'scene');
 assert.equal(jobs.length,3);assert.equal(jobs[2].detailView,undefined);
 send({type:'frame',id:jobs[2].id,epoch:0,view:base,bitmap:bitmap(),hidden:false});
 r.setDetailGesture(false);r.setDetailView(detail);assert.equal(jobs.length,4);assert.equal(detailCanvas.hidden,true);assert.equal(jobs[3].forceDetail,true);
 send({type:'frame',id:jobs[3].id,epoch:0,unchanged:true,detail:{view:detail,hidden:true}});
 // Empty detail area also supersedes any low-res shadow there.
 assert.equal(canvas.style.visibility,'hidden');assert.equal(detailCanvas.hidden,true);
 r.setDetailView(null);assert.equal(canvas.style.visibility,'');assert.equal(detailCanvas.hidden,true);
});

test('worker only decodes high-resolution artwork for visible detail candidates',{skip:!canvasModule},async()=>{
 const {createCanvas,loadImage}=canvasModule,art=createCanvas(32,32);art.getContext('2d').fillRect(5,5,22,22);
 const bytes=art.toBuffer('image/png'),messages=[],fetches=[],sizes=[];
 const OffscreenCanvas=function(w,h){const c=createCanvas(w,h);c.convertToBlob=async()=>new Blob([c.toBuffer('image/png')]);c.transferToImageBitmap=()=>c;return c;};
 const ctx=vm.createContext({OffscreenCanvas,createImageBitmap:async(blob,opts)=>{sizes.push(opts?.resizeWidth);return loadImage(Buffer.from(await blob.arrayBuffer()));},fetch:async src=>{fetches.push(src);return {ok:true,blob:async()=>new Blob([bytes])};},Blob,messages});
 ctx.importScripts=(...paths)=>paths.forEach(path=>vm.runInContext(fs.readFileSync(require.resolve('../'+path.split('?')[0]),'utf8'),ctx));
 vm.runInContext('self=globalThis;postMessage=m=>messages.push(m);',ctx);
 vm.runInContext(fs.readFileSync(require.resolve('../lighting-worker.js'),'utf8'),ctx);
 const world={width:1920,height:1080},view=L.shadowWorldViewport(world),detailView={left:120,top:80,width:400,height:260,ratio:3,pixelWidth:1200,pixelHeight:780,maskLimit:768};
 const token=(name,left,top)=>({rect:{left,top,width:48,height:48},image:{src:'https://example.test/'+name+'.png',naturalWidth:1024,naturalHeight:1024}});
 const lights=L.prepare([light({x:120,y:150,radius:10})],48),job={type:'render',id:1,epoch:0,lightingKey:'s',lights,view,tokens:[token('near',180,150),token('far',1600,900)],cacheCasts:true};
 await ctx.onmessage({data:job});assert.deepEqual(sizes,[256,256]);
 await ctx.onmessage({data:{...job,id:2,detailView}});
 assert.deepEqual(sizes,[256,256,768]);assert.match(fetches[2],/near\.png$/);assert.equal(messages.at(-1).unchanged,true);assert.ok(messages.at(-1).detail.bitmap);
 await ctx.onmessage({data:{...job,id:3,detailView}});assert.equal(sizes.length,3);assert.equal(messages.at(-1).detail.unchanged,true);
});

test('mass planning slows only the animated shadow timer and skips ticks while the worker is occupied',()=>{
 const prev=global.CombatAnimatedShadows;global.CombatAnimatedShadows={candidate:()=>true};
 try{
  const jobs=[],timers=new Map(),worker={postMessage:m=>jobs.push(m),terminate(){}};
  let id=0,busy=true;const canvas={style:{},hidden:true,getContext:()=>({setTransform(){},clearRect(){},drawImage(){}})};
  const client=Client.create({canvas,fallback:()=>({render(){},clear(){}}),isBusy:()=>busy,workerFactory:()=>worker,setTimer:(fn,ms)=>{timers.set(++id,{fn,ms});return id},clearTimer:id=>timers.delete(id)});
  const send=data=>worker.onmessage({data});
  const token={image:{src:'troops.webp',complete:true,naturalWidth:896,naturalHeight:896},rect:{left:150,top:150,width:48,height:48}};
  const view={left:0,top:0,ratio:1,pixelWidth:400,pixelHeight:300};
  send({type:'ready'});client.render([light({shadowStatic:false})],[token],view,'scene');send({type:'animation-status',src:'troops.webp',status:'animated'});
  const tick=[...timers.entries()].find(([,v])=>v.ms===300||v.ms===420);assert.ok(tick);
  timers.delete(tick[0]);tick[1].fn();assert.equal(jobs.filter(m=>m.type==='render').length,1);
  busy=false;const later=[...timers.entries()].find(([,v])=>v.ms===300||v.ms===420);timers.delete(later[0]);later[1].fn();
  assert.ok([...timers.values()].some(v=>v.ms===90||v.ms===150));
  client.clear();
 }finally{global.CombatAnimatedShadows=prev;}
});
