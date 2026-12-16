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
  const spec={id:'a',type:'radial',x:20,y:140,color:'#ffffff',intensity:100,radius:20,enabled:true,illuminateScene:true,dynamicDistance:false,shadowHeight:0,shadowDynamicDefinition:false,shadowDefinition:100};
  const token={image,rect:{left:140,top:120,width:40,height:40}};
  const view=Lighting.shadowViewport({width:640,height:320},{width:640,height:320},{x:0,y:0},1,1);
  const px=(x,y)=>[...canvas.getContext('2d').getImageData(x,y,1,1).data];
  const render=(lights,tokens,key)=>renderer.render(Lighting.prepare(lights,48),tokens,view,key);
  render([spec],[token],'one');
  const single=px(220,140);assert.ok(single[0]<100&&single[0]>40);assert.equal(px(160,140)[3],0);assert.equal(px(320,30)[0],255);
  render([spec,{...spec,id:'b'}],[token],'two');assert.deepEqual(px(220,140),single);
  render([spec,{...spec,id:'b',intensity:40}],[token],'mixed');assert.deepEqual(px(220,140),single);
  render([spec],[token,{...token,rect:{left:200,top:120,width:40,height:40}}],'blocked');assert.equal(px(220,140)[3],0);
  render([{...spec,shadowHeight:100}],[token],'tall');assert.equal(px(220,140)[0],255);
  render([{...spec,shadowDefinition:0}],[token],'blurred');assert.ok(px(220,127)[0]>single[0]&&px(220,127)[0]<255);
  render([{...spec,type:'focal',direction:180,aperture:30}],[token],'outside');assert.equal(canvas.hidden,true);
  render([{...spec,type:'focal',direction:0,aperture:2,softness:0}],[token],'narrow');assert.ok(px(220,140)[0]<100);assert.equal(px(220,148)[0],255);
  render([{...spec,type:'focal',direction:0,aperture:30}],[token],'inside');assert.ok(px(220,140)[0]<100);
  render([spec,{...spec,id:'right',x:320}],[token],'opposite');assert.ok(px(105,140)[0]<100&&px(220,140)[0]<100);
  render([{...spec,radius:4}],[token],'short range');assert.equal(px(220,140)[0],255);
  render([],[],'clear');assert.equal(canvas.hidden,true);
 }finally{global.document=previousDocument;}
});
