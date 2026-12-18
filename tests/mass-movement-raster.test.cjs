const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),R=require('../mass-movement-raster.js');
let native;try{native=require('@napi-rs/canvas');}catch{}
const plan=(segments=1000)=>Array.from({length:segments},(_,i)=>[20+(i%50)*24,20+Math.floor(i/50)*24,180+(i%50)*24,180+Math.floor(i/50)*24]);
test('atlas scales with the number of trajectories and stays within desktop and mobile memory limits',()=>{
 const segments=plan();
 for(const coarse of [false,true]){
  const a=R.planAtlas(segments,{coarse,world:{width:1920,height:1080}});
  assert.ok(a);assert.equal(a.frames,4);assert.ok(a.pixelWidth*a.pixelHeight<=(coarse?1200000:2400000));assert.ok(a.pixelHeight<=4096&&a.pixelWidth<=4096);
  assert.equal(a.pixelHeight,a.frameHeight*a.frames);
  assert.ok(a.width<1920&&a.height<1080,'only covered world region rasterized');
 }
 const few=R.planAtlas(plan(24)),many=R.planAtlas(segments);
 assert.equal(few.frames,6);assert.ok(many.ratio<few.ratio);
 assert.equal(R.planAtlas([[0,0,32000,18000]],{coarse:true}),null,'oversized map falls back to low-rate vector');
});
test('atlas contains distinct actual dash phases, keeps transparent gaps and supports invalid red lines',{skip:!native},()=>{
 const segments=[[10,30,210,30]],gradient=[10,30,210,30],p=R.planAtlas(segments),canvas=native.createCanvas(1,1);
 assert.equal(R.paintAtlas(canvas,{segments,gradient,invalid:false},p),true);
 const ctx=canvas.getContext('2d'),a=ctx.getImageData(0,0,p.pixelWidth,p.frameHeight).data,b=ctx.getImageData(0,p.frameHeight,p.pixelWidth,p.frameHeight).data;
 let differences=0,opaque=0,empty=0;for(let i=3;i<a.length;i+=4){if(a[i]!==b[i])differences++;if(a[i]>100)opaque++;if(a[i]===0)empty++;}
 assert.ok(differences>50&&opaque>50&&empty>50);
 R.paintAtlas(canvas,{segments,gradient,invalid:true},p);
 const rgba=ctx.getImageData(0,0,p.pixelWidth,p.frameHeight).data;
 assert.ok(Array.from({length:rgba.length/4},(_,i)=>i*4).some(i=>rgba[i]>180&&rgba[i+1]<100&&rgba[i+3]>200));
});
function harness(){
 let id=0,draws=0,removed=0;
 const timers=new Map(),nodes=[];
 const node=tag=>{const n={tag,hidden:false,isConnected:true,attrs:{},style:{setProperty(k,v){this[k]=v}},setAttribute(k,v){this.attrs[k]=v},getAttribute(k){return this.attrs[k]},append(child){this.child=child},remove(){removed++}};nodes.push(n);return n;};
 const host={insertBefore(wrap,svg){this.wrap=wrap}},svg=node('svg');
 const r=R.create({makeElement:node,setTimer:fn=>{timers.set(++id,fn);return id},clearTimer:i=>timers.delete(i),draw:()=>{draws++;return true},coarse:()=>false,reduced:()=>false});
 const spec=(key='a',invalid=false)=>({key,segments:plan(1000),gradient:[0,0,600,400],world:{width:1920,height:1080},invalid});
 const flush=()=>{for(const [i,fn] of [...timers]){timers.delete(i);fn();}};
 return {r,host,svg,spec,flush,timers,nodes,draws:()=>draws,removed:()=>removed};
}
test('rapid drag queues one settled atlas, unchanged destinations never rerasterize, and cleanup is explicit',()=>{
 const h=harness();for(let i=0;i<100;i++)h.r.update(h.host,h.svg,h.spec(String(i)));
 assert.equal(h.timers.size,1);assert.equal(h.draws(),0);assert.equal(h.svg.attrs['data-raster-state'],'pending');
 h.flush();assert.equal(h.draws(),1);assert.equal(h.svg.attrs['data-raster-state'],'ready');assert.equal(h.host.wrap.hidden,false);
 for(let i=0;i<100;i++)h.r.update(h.host,h.svg,h.spec('99'));
 assert.equal(h.timers.size,0);assert.equal(h.draws(),1);
 h.r.update(h.host,h.svg,h.spec('99',true));assert.equal(h.host.wrap.hidden,true);h.flush();assert.equal(h.draws(),2);
 assert.equal(h.nodes.filter(n=>n.tag==='canvas').length,1);
 h.r.clear(h.host);assert.equal(h.removed(),1);assert.equal(h.host.wrap.child.width,1);assert.equal(h.svg.attrs['data-raster-state'],'pending');
});
test('extreme maps use stepped vector fallback instead of freezing the movement effect',()=>{
 const h=harness(),s=h.spec();s.segments=[[0,0,32000,18000]];s.world={width:32000,height:18000};
 h.r.update(h.host,h.svg,s);h.flush();assert.equal(h.svg.attrs['data-raster-state'],'fallback');assert.equal(h.draws(),0);
 const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
 assert.match(html,/mass-movement-raster-fallback 720ms steps\(4,end\) infinite/);
 assert.match(html,/mass-movement-raster-flow 560ms steps\(var\(--guide-frames,6\),end\) infinite/);
});
