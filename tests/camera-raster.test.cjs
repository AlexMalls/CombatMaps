const {test}=require('node:test'),assert=require('node:assert/strict'),Raster=require('../camera-raster.js'),Lighting=require('../lighting.js');
let canvasModule;try{canvasModule=require('@napi-rs/canvas')}catch{}
function fixture(){
 const draws=[],visibility=[],timers=new Map(),canvas={hidden:true};let id=0;
 const cache=Raster.create({canvas,draw:(c,s)=>{draws.push(s.key);return true},onVisibility:v=>visibility.push(v),setTimer:fn=>{timers.set(++id,fn);return id},clearTimer:id=>timers.delete(id),loadTexture:async()=>({})});
 async function advance(){const todo=[...timers.values()];timers.clear();for(const fn of todo)await fn();}
 return {cache,canvas,visibility,draws,advance,timers};
}
test('idle token artwork is rasterized once, reused for many pinches and restored on gesture end',async()=>{
 const {cache,canvas,draws,advance}=fixture();cache.request({key:'initial'});await advance();
 assert.deepEqual(draws,['initial']);assert.equal(canvas.hidden,true);
 for(let i=0;i<20;i++){cache.setActive(true);assert.equal(canvas.hidden,false);cache.setActive(false);assert.equal(canvas.hidden,true);}
 cache.suspend();cache.request({key:'initial'});await advance();assert.deepEqual(draws,['initial']);
});
test('a real scene change during a pinch immediately restores live artwork and never rebuilds while pinching',async()=>{
 const {cache,canvas,draws,advance}=fixture();cache.request({key:'scene-a'});await advance();cache.setActive(true);
 assert.equal(canvas.hidden,false);cache.suspend();assert.equal(canvas.hidden,true);
 cache.request({key:'scene-b'});await advance();assert.deepEqual(draws,['scene-a']);
 cache.setActive(false);await advance();assert.deepEqual(draws,['scene-a','scene-b']);
 cache.setActive(true);assert.equal(canvas.hidden,false);cache.request(null);assert.equal(canvas.hidden,true);
});
test('camera raster preserves sprite alpha, world-space illumination, and damage only on the sprite',{skip:!canvasModule},async()=>{
 const {createCanvas,loadImage}=canvasModule,makeCanvas=()=>createCanvas(32,32),art=makeCanvas(),texture=createCanvas(160,100),output=makeCanvas();
 art.getContext('2d').fillStyle='#203040';art.getContext('2d').fillRect(8,8,16,16);
 const image=await loadImage(art.toBuffer('image/png')),ctx=texture.getContext('2d');ctx.fillStyle='rgba(255,255,255,.72)';ctx.fillRect(0,0,80,100);
 const tokens=[{rect:{left:20,top:20,width:32,height:32},image,damage:.5},{rect:{left:100,top:20,width:32,height:32},image,damage:0}];
 assert.equal(Raster.renderTokenRaster(output,{world:{width:160,height:100},tokens,texture},{makeCanvas}),true);
 const px=(x,y)=>[...output.getContext('2d').getImageData(x,y,1,1).data];
 assert.equal(px(21,21)[3],0);assert.equal(px(101,21)[3],0);
 assert.ok(px(35,30)[0]>180);assert.ok(px(35,30)[1]>180);
 assert.ok(px(35,40)[0]>px(35,40)[1]);assert.deepEqual(px(115,35),[32,48,64,255]);
 assert.equal(px(36,49)[3],0);
});
test('opaque grey multiply shadows convert to transparent black with the same resulting background color',{skip:!canvasModule},()=>{
 const {createCanvas}=canvasModule,c=createCanvas(3,1),ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,1,1);ctx.fillStyle='#505050';ctx.fillRect(1,0,1,1);
 assert.equal(Lighting.convertShadowAlpha(ctx,3,1),true);
 const rgba=[...ctx.getImageData(0,0,3,1).data];assert.deepEqual(rgba,[0,0,0,0,0,0,0,175,0,0,0,0]);
 const result=createCanvas(3,1).getContext('2d');result.fillStyle='rgb(150,200,100)';result.fillRect(0,0,3,1);result.drawImage(c,0,0);
 const out=[...result.getImageData(1,0,1,1).data];assert.ok(Math.abs(out[0]-150*80/255)<=1&&Math.abs(out[1]-200*80/255)<=1&&Math.abs(out[2]-100*80/255)<=1);
});
test('an obsolete async texture cannot appear over a new scene during pinch',async()=>{
 let complete;const pending=[],draws=[],canvas={hidden:true};
 const cache=Raster.create({canvas,loadTexture:()=>new Promise(r=>{complete=r}),draw:(_c,spec)=>{draws.push(spec.key);return true;},setTimer:fn=>{pending.push(fn);return pending.length},clearTimer(){}});
 cache.request({key:'old',textureUrl:'blob:old'});const old=pending.shift()();
 cache.suspend();cache.request({key:'new'});cache.setActive(true);complete({});await old;
 assert.deepEqual(draws,[]);assert.equal(canvas.hidden,true);
 cache.setActive(false);await pending.shift()();assert.deepEqual(draws,['new']);cache.setActive(true);assert.equal(canvas.hidden,false);
});
