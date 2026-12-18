const {test}=require('node:test'),assert=require('node:assert/strict'),Lighting=require('../lighting.js');
// Optional native Canvas implementation for pixel-level regression tests.
// Browser rendering remains dependency-free.
let canvasModule;try{canvasModule=require('@napi-rs/canvas');}catch{}
test('canvas shadows use max opacity, actual alpha silhouettes, light boundaries and multiple sources',{skip:!canvasModule},async()=>{
 const {createCanvas,loadImage}=canvasModule,previousDocument=global.document;
 global.document={createElement(){const canvas=createCanvas(300,150);canvas.style={};return canvas;}};
 try{
  const canvas=document.createElement('canvas'),renderer=Lighting.createShadowRenderer(canvas);
  const source=createCanvas(40,40),ctx=source.getContext('2d');
  ctx.fillStyle='#27c6ff';ctx.fillRect(8,8,24,24);ctx.clearRect(14,8,4,12);
  const image=await loadImage(source.toBuffer('image/png'));
  const spec={id:'a',type:'radial',x:20,y:151.5,color:'#ffffff',intensity:100,radius:20,enabled:true,illuminateScene:true,dynamicDistance:false,shadowHeight:0,shadowDynamicDefinition:false,shadowDefinition:100};
  const token={image,rect:{left:140,top:120,width:40,height:40}};
  const view=Lighting.shadowViewport({width:640,height:320},{width:640,height:320},{x:0,y:0},1,1);
  const px=(x,y)=>[...canvas.getContext('2d').getImageData(x,y,1,1).data];
  const render=(lights,tokens,key)=>renderer.render(Lighting.prepare(lights,48),tokens,view,key);
  render([spec],[token],'one');
  const single=px(220,151);assert.ok(single[0]<100&&single[0]>40);assert.equal(px(160,140)[3],0);assert.equal(px(320,30)[0],255);
  render([spec,{...spec,id:'b'}],[token],'two');assert.deepEqual(px(220,151),single);
  render([spec,{...spec,id:'b',intensity:40}],[token],'mixed');assert.deepEqual(px(220,151),single);
  render([spec],[token,{...token,rect:{left:200,top:120,width:40,height:40}}],'blocked');assert.equal(px(220,151)[3],0);
  render([{...spec,shadowHeight:100}],[token],'tall');assert.equal(px(220,151)[0],255);
  render([{...spec,shadowDefinition:0}],[token],'blurred');assert.ok(px(220,138)[0]>single[0]&&px(220,138)[0]<255);
  render([{...spec,type:'focal',direction:180,aperture:30}],[token],'outside');assert.equal(canvas.hidden,true);
  render([{...spec,type:'focal',direction:0,aperture:4,softness:0}],[token],'narrow');assert.ok(px(220,151)[0]<255);assert.equal(px(220,160)[0],255);
  render([{...spec,type:'focal',direction:0,aperture:30}],[token],'inside');assert.ok(px(220,151)[0]<100);
  render([spec,{...spec,id:'right',x:320}],[token],'opposite');assert.ok(px(105,151)[0]<100&&px(220,151)[0]<100);
  render([{...spec,radius:4}],[token],'short range');assert.equal(px(220,151)[0],255);
  render([],[],'clear');assert.equal(canvas.hidden,true);
 }finally{global.document=previousDocument;}
});

test('two figures inside one transparent token cast from their own feet, not the token bounding box',{skip:!canvasModule},async()=>{
 const {createCanvas,loadImage}=canvasModule,previousDocument=global.document;
 global.document={createElement(){const canvas=createCanvas(300,150);canvas.style={};return canvas;}};
 try{
  const c=document.createElement('canvas'),r=Lighting.createShadowRenderer(c),art=createCanvas(80,80),ctx=art.getContext('2d');
  ctx.fillStyle='#39f';ctx.fillRect(12,8,15,24);ctx.fillRect(52,28,15,27);
  const image=await loadImage(art.toBuffer('image/png')),token={image,rect:{left:140,top:100,width:80,height:80}};
  const spec={id:'a',type:'radial',x:180,y:0,color:'#ffffff',intensity:100,radius:30,enabled:true,dynamicDistance:false,illuminateScene:true,shadowDynamicDefinition:false,shadowDefinition:100};
  const view=Lighting.shadowViewport({width:480,height:480},{width:480,height:480},{x:0,y:0},1,1);
  const px=(x,y)=>c.getContext('2d').getImageData(x,y,1,1).data;
  const contacts=Lighting.alphaContacts(ctx.getImageData(0,0,80,80).data,80,80);
  for(const height of [0,50,100]){
   const l=Lighting.prepare([{...spec,shadowHeight:height}],48)[0];r.render([l],[token],view,''+height);
   for(const contact of contacts){
    const fx=token.rect.left+contact.fx*80,fy=token.rect.top+contact.fy*80,d=Math.hypot(fx-l.x,fy-l.y),u=(fx-l.x)/d,v=(fy-l.y)/d;
    // The first ground pixels immediately beyond the feet are dark at every height.
    const after=px(Math.round(fx+u*3),Math.round(fy+v*3));assert.ok(after[0]<230&&after[3]>200,'contact must stay attached at height '+height);
   }
  }
 }finally{global.document=previousDocument;}
});

test('cylindrical shadows use parallel rays and stop at the rectangular border',{skip:!canvasModule},async()=>{
 const {createCanvas,loadImage}=canvasModule,previousDocument=global.document;
 global.document={createElement(){const canvas=createCanvas(300,150);canvas.style={};return canvas;}};
 try{
  const c=document.createElement('canvas'),r=Lighting.createShadowRenderer(c),art=createCanvas(40,40),ctx=art.getContext('2d');ctx.fillStyle='#39f';ctx.fillRect(8,8,24,24);
  const image=await loadImage(art.toBuffer('image/png')),token={image,rect:{left:240,top:120,width:40,height:40}};
  const spec={id:'c',type:'cylindrical',name:'Cilíndrica',x:200,y:140,width:5,height:4,direction:0,softness:0,color:'#ffffff',intensity:100,enabled:true,illuminateScene:true,shadowHeight:0,shadowDefinition:100};
  const view=Lighting.shadowViewport({width:480,height:300},{width:480,height:300},{x:0,y:0},1,1),px=(x,y)=>c.getContext('2d').getImageData(x,y,1,1).data[0];
  const render=(patch,key)=>r.render(Lighting.prepare([{...spec,...patch}],48),[token],view,key);
  render({},'right');assert.ok(px(300,151)<100);assert.equal(px(330,151),255);assert.equal(px(220,151),255);
  render({direction:180},'left');assert.ok(px(220,151)<100);assert.equal(px(300,151),255);assert.equal(px(65,151),255);
  render({softness:100},'feather');assert.ok(px(313,151)>px(290,151));assert.equal(px(325,151),255);
  // Rotate the light and its shadow boundary for a token near its center.
  token.rect.left=180;render({direction:45},'diagonal');assert.ok(px(257,208)<100);assert.equal(px(300,251),255);
  render({direction:45,softness:100},'diagonal-feather');assert.ok(px(275,226)>px(240,191));assert.equal(px(300,251),255);
  render({direction:90},'vertical');assert.ok(px(200,240)<100);assert.equal(px(200,270),255);
 }finally{global.document=previousDocument;}
});

test('motion snapshots reuse stationary shadow casts and token blockers, with the same pixels as a full redraw',{skip:!canvasModule},async()=>{
 const {createCanvas,loadImage}=canvasModule,previousDocument=global.document;
 global.document={createElement(){const c=createCanvas(300,150);c.style={};return c;}};
 try{
  const c=document.createElement('canvas'),r=Lighting.createShadowRenderer(c),reference=document.createElement('canvas'),full=Lighting.createShadowRenderer(reference);
  const art=createCanvas(40,40),ctx=art.getContext('2d');ctx.fillStyle='#39f';ctx.fillRect(8,8,24,24);
  const image=await loadImage(art.toBuffer('image/png')),tokens=Array.from({length:30},(_,i)=>({image,rect:{left:40+(i%10)*48,top:60+Math.floor(i/10)*60,width:40,height:40},moving:i===0}));
  const view=Lighting.shadowViewport({width:640,height:420},{width:640,height:420},{x:0,y:0},1,1);
  const lights=Lighting.prepare([{id:'a',type:'radial',x:20,y:10,color:'#ffffff',intensity:100,radius:30,enabled:true,dynamicDistance:false,shadowHeight:25,shadowDynamicDefinition:false,shadowDefinition:100}],48);
  r.render(lights,tokens,view,'fixed');assert.equal(r.stats().staticRebuilt,true);assert.equal(r.stats().staticCasters,29);
  for(const dx of [12,28,42]){
   tokens[0].rect.left=40+dx;r.render(lights,tokens,view,'fixed');
   assert.deepEqual(r.stats(),{staticRebuilt:false,staticCasters:0,movingCasters:1});
   full.render(lights,tokens.map(t=>({...t,moving:false})),view,'full-'+dx);
   const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data,expected=reference.getContext('2d').getImageData(0,0,c.width,c.height).data;
   // Sequential versus grouped Porter-Duff alpha can differ by 1 due to
   // intermediate 8-bit rounding, but the rendered effects must agree.
   let largest=0;for(let i=0;i<data.length;i++)largest=Math.max(largest,Math.abs(data[i]-expected[i]));assert.ok(largest<=2,'pixel delta '+largest);
  }
  tokens[0].moving=false;r.render(lights,tokens,view,'fixed');assert.equal(r.stats().staticRebuilt,true);assert.ok(r.stats().staticCasters<=1);
 }finally{global.document=previousDocument;}
});

test('Safari-compatible blur renders dynamic shadows without Canvas filter or off-canvas shadow offsets',{skip:!canvasModule},async()=>{
 const {createCanvas,loadImage}=canvasModule,previousDocument=global.document;
 // Older Safari/WebKit exposes no CanvasRenderingContext2D.filter.
 global.document={createElement(){
  const c=createCanvas(300,150);c.style={};const get=c.getContext.bind(c);let proxy;
  c.getContext=(...args)=>proxy??=new Proxy(get(...args),{
   has:(t,k)=>k==='filter'?false:k in t,
   get(t,k){const v=Reflect.get(t,k,t);return typeof v==='function'?v.bind(t):v;},
   set(t,k,v){if(k==='filter')throw Error('Canvas filter unavailable');Reflect.set(t,k,v,t);return true;}
  });return c;
 }};
 try{
  const c=document.createElement('canvas'),r=Lighting.createShadowRenderer(c),art=createCanvas(40,40),ctx=art.getContext('2d');ctx.fillStyle='#39f';ctx.fillRect(8,8,24,24);
  const image=await loadImage(art.toBuffer('image/png')),token={image,rect:{left:140,top:120,width:40,height:40}};
  const spec={id:'a',type:'radial',x:20,y:151.5,color:'#ffffff',intensity:100,radius:20,enabled:true,dynamicDistance:false,shadowHeight:0,shadowDynamicDefinition:false,shadowDefinition:0};
  const view=Lighting.shadowViewport({width:640,height:320},{width:640,height:320},{x:0,y:0},1,1),px=(x,y)=>[...c.getContext('2d').getImageData(x,y,1,1).data];
  const render=(lights,key)=>r.render(Lighting.prepare(lights,48),[token],view,key);
  render([spec],'soft');const center=px(220,151),edge=px(220,138);
  assert.ok(center[0]<180&&center[0]>50,'blurred shadow must remain visible');assert.ok(edge[0]>center[0]&&edge[0]<255,'soft border must remain visible');
  assert.equal(px(160,140)[3],0,'token silhouette is protected');
  render([spec,{...spec,id:'b'}],'overlap');assert.deepEqual(px(220,151),center,'shadows must not stack');
  render([{...spec,shadowDefinition:100}],'sharp');assert.ok(px(220,151)[0]<=center[0]);assert.equal(px(220,138)[0],255);
  render([{...spec,type:'focal',aperture:10,direction:0,softness:0}],'cone');assert.ok(px(220,151)[0]<220);assert.equal(px(220,180)[0],255);
  render([{...spec,type:'cylindrical',x:200,y:150,width:5,height:4,direction:0,softness:0}],'rectangle');assert.ok(px(220,151)[0]<220);assert.equal(px(330,151)[0],255);
  token.moving=true;token.rect.left=180;render([spec],'motion');assert.ok(px(260,151)[0]<220);
 }finally{global.document=previousDocument;}
});

test('mobile parallel projection atlas reuses one silhouette for many moving units while clipping and anchoring each cast',{skip:!canvasModule},async()=>{
 const {createCanvas,loadImage}=canvasModule,previousDocument=global.document;
 global.document={createElement(){const c=createCanvas(300,150);c.style={};return c;}};
 try{
  const c=document.createElement('canvas'),r=Lighting.createShadowRenderer(c,()=>{},{reuseParallel:true});
  const art=createCanvas(40,40),ctx=art.getContext('2d');ctx.fillStyle='#39f';ctx.fillRect(8,8,24,24);
  const image=await loadImage(art.toBuffer('image/png')),tokens=[{image,rect:{left:100,top:80,width:40,height:40},moving:true},{image,rect:{left:100,top:160,width:40,height:40},moving:true}];
  const spec={id:'a',type:'cylindrical',x:220,y:140,width:8,height:5,direction:0,softness:0,color:'#ffffff',intensity:100,enabled:true,shadowHeight:0,shadowDefinition:100};
  const view=Lighting.shadowViewport({width:480,height:300},{width:480,height:300},{x:0,y:0},1,1),px=(x,y)=>[...c.getContext('2d').getImageData(x,y,1,1).data];
  r.render(Lighting.prepare([spec],48),tokens,view,'one');
  assert.equal(r.stats().templateBuilds,1);assert.equal(r.stats().templateHits,1);
  assert.ok(px(155,111)[0]<100&&px(155,191)[0]<100);
  assert.equal(px(118,100)[3],0);assert.equal(px(118,180)[3],0);assert.equal(px(440,111)[0],255);
  tokens[0].rect.left+=48;tokens[1].rect.left+=48;
  r.render(Lighting.prepare([spec],48),tokens,view,'one');
  assert.equal(r.stats().templateBuilds,1);assert.equal(r.stats().templateHits,3);
  assert.equal(px(168,111)[3],0);assert.ok(px(203,111)[0]<100&&px(203,191)[0]<100);
  r.render(Lighting.prepare([{...spec,direction:90}],48),tokens,view,'rotation');
  assert.equal(r.stats().templateBuilds,2);assert.ok(px(168,145)[0]<100);
 }finally{global.document=previousDocument;}
});

test('a stationary full-map shadow bitmap is reused until a token or light actually changes, including offscreen areas',{skip:!canvasModule},async()=>{
 const {createCanvas,loadImage}=canvasModule;
 const makeCanvas=()=>{const c=createCanvas(32,32);c.style={};return c;};
 const c=makeCanvas(),ctx=c.getContext('2d'),draw=ctx.drawImage.bind(ctx);let draws=0;
 ctx.drawImage=(...args)=>{draws++;return draw(...args);};
 const r=Lighting.createShadowRenderer(c,()=>{},{makeCanvas,reuseParallel:true});
 const art=createCanvas(40,40);art.getContext('2d').fillRect(8,8,24,24);
 const image=await loadImage(art.toBuffer('image/png'));
 const token={image,rect:{left:500,top:120,width:40,height:40},moving:false};
 const world={width:960,height:480},view=Lighting.shadowWorldViewport(world,1);
 const spec={id:'a',type:'cylindrical',x:480,y:240,width:20,height:10,direction:0,softness:0,color:'#ffffff',intensity:100,enabled:true,shadowHeight:0,shadowDefinition:100};
 const lights=Lighting.prepare([spec],48),px=(x,y)=>ctx.getImageData(x,y,1,1).data;
 r.render(lights,[token],view,'static');assert.ok(px(565,151)[0]<100);const first=draws;assert.ok(first>0);
 for(let i=0;i<60;i++)r.render(lights,[token],view,'static');
 assert.equal(draws,first);assert.ok(px(565,151)[0]<100);
 token.rect={...token.rect,top:200};
 r.render(lights,[token],view,'static');assert.ok(draws>first);assert.equal(px(565,151)[0],255);assert.ok(px(565,231)[0]<100);
 const after=draws;r.render(Lighting.prepare([{...spec,direction:180}],48),[token],view,'rotation');assert.ok(draws>after);assert.equal(px(565,231)[0],255);assert.ok(px(460,231)[0]<100);
});

test('mobile settled shadows use normal alpha blending and moving shadows use the original max-opacity compositor',{skip:!canvasModule},async()=>{
 const {createCanvas,loadImage}=canvasModule,makeCanvas=()=>{const c=createCanvas(32,32);c.style={};return c;};
 const c=makeCanvas(),r=Lighting.createShadowRenderer(c,()=>{},{makeCanvas,reuseParallel:true,normalBlend:true});
 const art=createCanvas(40,40);art.getContext('2d').fillRect(8,8,24,24);const image=await loadImage(art.toBuffer('image/png'));
 const world={width:480,height:300},view=Lighting.shadowWorldViewport(world,1),token={image,rect:{left:100,top:80,width:40,height:40},moving:false};
 const spec={id:'a',type:'cylindrical',x:220,y:140,width:8,height:5,direction:0,softness:0,color:'#ffffff',intensity:100,enabled:true,shadowHeight:0,shadowDefinition:100};
 const l=Lighting.prepare([spec],48),px=(x,y)=>[...c.getContext('2d').getImageData(x,y,1,1).data];
 r.render(l,[token],view,'static');assert.equal(c.style.mixBlendMode,'normal');assert.equal(px(155,111)[0],0);assert.ok(px(155,111)[3]>150);assert.equal(px(440,290)[3],0);
 const first=px(155,111);r.render(l,[token],view,'static');assert.deepEqual(px(155,111),first);
 token.moving=true;token.rect.left+=48;r.render(l,[token],view,'static');assert.equal(c.style.mixBlendMode,'multiply');assert.equal(px(440,290)[0],255);
 token.moving=false;r.render(l,[token],view,'static');assert.equal(c.style.mixBlendMode,'normal');assert.ok(px(203,111)[3]>150);
});

test('independent intensities preserve actual cast pixels with the illumination muted to zero',{skip:!canvasModule},async()=>{
 const {createCanvas,loadImage}=canvasModule,makeCanvas=()=>createCanvas(300,150),canvas=makeCanvas(),field=makeCanvas(),renderer=Lighting.createShadowRenderer(canvas,()=>{},{makeCanvas});
 const art=createCanvas(40,40);art.getContext('2d').fillRect(8,8,24,24);const image=await loadImage(art.toBuffer('image/png'));
 const token={image,rect:{left:140,top:120,width:40,height:40}},world={width:640,height:320},view=Lighting.shadowWorldViewport(world,1);
 const spec={id:'a',type:'radial',x:20,y:151.5,color:'#ffffff',intensity:100,shadowIntensity:100,radius:20,enabled:true,illuminateScene:true,dynamicDistance:false,shadowHeight:0,shadowDynamicDefinition:false,shadowDefinition:100};
 const render=(patch,key)=>{const lights=Lighting.prepare([{...spec,...patch}],48);renderer.render(lights,[token],view,key);Lighting.renderLightTexture(field,lights,world,{makeCanvas});return {shadow:[...canvas.getContext('2d').getImageData(220,151,1,1).data],light:[...field.getContext('2d').getImageData(160,140,1,1).data]}};
 const full=render({},'full'),dim=render({intensity:15},'dim'),dark=render({intensity:0},'dark'),weak=render({intensity:15,shadowIntensity:20},'weak');
 assert.deepEqual(full.shadow,dim.shadow);assert.deepEqual(full.shadow,dark.shadow);
 assert.ok(full.light[3]>dim.light[3]&&dim.light[3]>0);assert.equal(dark.light[3],0);
 assert.deepEqual(weak.light,dim.light);assert.ok(weak.shadow[0]>full.shadow[0]&&weak.shadow[0]<255);
});
