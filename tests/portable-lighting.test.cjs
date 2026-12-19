const {test}=require('node:test'),assert=require('node:assert/strict'),L=require('../lighting.js');
let native;try{native=require('@napi-rs/canvas');}catch{}
const ipad={userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15',platform:'MacIntel',maxTouchPoints:5};
const light=(patch={})=>({id:'a',name:'Luz',type:'radial',x:144,y:144,radius:8,color:'#ffffff',intensity:80,shadowIntensity:60,shadowEnabled:true,enabled:true,illuminateScene:true,dynamicDistance:true,...patch});
const rect=(x,y,size=32)=>({left:x,top:y,width:size,height:size});
test('portable mode recognizes iPad desktop UA and iOS browsers without changing PC or Android',()=>{
 assert.equal(L.portableLightingRequired(ipad),true);
 assert.equal(L.portableLightingRequired({userAgent:'Mozilla (iPhone) AppleWebKit/605.1 CriOS/123',maxTouchPoints:5}),true);
 assert.equal(L.portableLightingRequired({...ipad,maxTouchPoints:0}),false);
 assert.equal(L.portableLightingRequired({userAgent:'Mozilla (Windows NT 10.0) AppleWebKit/537.36 Chrome/123',maxTouchPoints:0}),false);
 assert.equal(L.portableLightingRequired({userAgent:'Mozilla (Linux; Android 13) AppleWebKit/537.36 Chrome/123',maxTouchPoints:10}),false);
});
test('mobile filter responds to radial distance, focal and rotated rectangle geometry independently of shadow power',()=>{
 const radial=L.prepare([light()],48),near=L.portableTokenLight(radial,rect(128,128)),far=L.portableTokenLight(radial,rect(360,128));
 assert.ok(near.strength>far.strength);assert.equal(L.portableTokenLight(radial,rect(800,800)),null);
 const uniform=L.prepare([light({dynamicDistance:false})],48);
 assert.ok(Math.abs(L.portableTokenLight(uniform,rect(128,128)).strength-L.portableTokenLight(uniform,rect(300,128)).strength)<1e-9);
 const beam=L.prepare([light({type:'focal',aperture:45,direction:0,softness:15})],48);
 assert.ok(L.portableTokenLight(beam,rect(240,128)));assert.equal(L.portableTokenLight(beam,rect(16,128)),null);
 const cyl=L.prepare([light({type:'cylindrical',x:160,y:100,width:6,height:2,direction:45,softness:25})],24);
 assert.ok(L.portableTokenLight(cyl,rect(197,137,12)));assert.equal(L.portableTokenLight(cyl,rect(197,47,12)),null);
 const strong=L.portableTokenFilter(near),weak=L.portableTokenFilter(far);assert.match(strong,/brightness\(1\.[0-9]+\) contrast\(0\./);assert.notEqual(strong,weak);
 const shadowOnly=L.prepare([light({intensity:0,shadowIntensity:100})],48);assert.equal(L.portableTokenFilter(L.portableTokenLight(shadowOnly,rect(128,128))),'');
 const warm=L.prepare([light({color:'#ffcf89'})],48);assert.match(L.portableTokenFilter(L.portableTokenLight(warm,rect(128,128))),/sepia\(/);
 const dark=L.prepare([light({color:'#000000'})],48);assert.equal(L.portableTokenFilter(L.portableTokenLight(dark,rect(128,128))),'');
});
test('portable scene raster preserves shape and gradient with bounded translucent light',{skip:!native},()=>{
 const makeCanvas=()=>native.createCanvas(1,1),c=makeCanvas(),world={width:320,height:200};
 const beam=L.prepare([light({type:'focal',x:80,y:100,radius:8,aperture:45,direction:0,softness:25,intensity:100})],24);
 L.renderLightTexture(c,beam,world,{makeCanvas,opacity:.28});
 const alpha=(x,y)=>c.getContext('2d').getImageData(x,y,1,1).data[3];
 assert.ok(alpha(120,100)>25&&alpha(120,100)<80);assert.equal(alpha(40,100),0);
 assert.ok(alpha(120,100)>alpha(220,100));
});
test('mobile UI lights the original animated image without adding a mask, retains shadow rendering, and caches idle scenes',{skip:!native},()=>{
 const desc=Object.getOwnPropertyDescriptor(global,'navigator');
 const saved={document:global.document,window:global.window,requestAnimationFrame:global.requestAnimationFrame,cancelAnimationFrame:global.cancelAnimationFrame,CombatLightingWorker:global.CombatLightingWorker,MutationObserver:global.MutationObserver};
 class Node{
  constructor(){this.dataset={};this.attrs={};this.children=[];this.listeners={};this.styles=new Map();this.writes=0;
   this.style={setProperty:(k,v)=>{this.styles.set(k,v);this.writes++},getPropertyValue:k=>this.styles.get(k)||'',removeProperty:k=>{this.styles.delete(k);this.writes++}};
   this.hidden=true;this.isConnected=true;this.classList={contains:()=>false,add(){},remove(){}};this.offsetWidth=240;this.offsetHeight=400;
  }
  setAttribute(k,v){this.attrs[k]=String(v)} removeAttribute(k){if(k==='data-lit')delete this.dataset.lit;if(k==='data-portable-lit')delete this.dataset.portableLit;delete this.attrs[k]}
  append(...nodes){for(const n of nodes){this.children.push(n);n.parent=this;}}
  replaceChildren(...nodes){this.children=[];this.append(...nodes)} remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);}
  addEventListener(k,fn){(this.listeners[k]??=[]).push(fn)} contains(){return false}
 }
 const makeCanvas=()=>{const canvas=native.createCanvas(1,1);canvas.setAttribute=()=>{};return canvas};
 Object.defineProperty(global,'navigator',{value:ipad,configurable:true,writable:true});
 const pending=new Map();let id=0,scenePaints=0;
 global.document={createElement:tag=>{if(tag!=='canvas')return new Node();scenePaints++;return makeCanvas()},createElementNS:()=>new Node(),addEventListener(){}};
 global.window={addEventListener(){}};global.requestAnimationFrame=fn=>{pending.set(++id,fn);return id};global.cancelAnimationFrame=n=>pending.delete(n);
 global.MutationObserver=class{observe(){}};
 const shadowCalls=[];global.CombatLightingWorker={create:()=>({render:(...args)=>shadowCalls.push(args),clear(){},mode:()=> 'worker',setDetailView(){}})};
 const flush=()=>{for(let i=0;pending.size&&i<8;i++){const jobs=[...pending.values()];pending.clear();for(const fn of jobs)fn(0);}};
 const editor=new Node(),fields=new Map();editor.querySelector=id=>{if(!fields.has(id))fields.set(id,new Node());return fields.get(id)};
 const dock=new Node(),workspace=new Node(),background=new Node(),token=new Node(),image=new Node();
 token.grid={col:2,row:2,size:1};token.querySelector=()=>image;image.src='https://raw.githubusercontent.com/example/troops.webp';image.complete=true;image.naturalWidth=image.naturalHeight=896;image.after=()=>{throw Error('external mask must not be inserted')};
 const l=light({type:'cylindrical',width:8,height:6,direction:0,softness:20}),scene={id:'test',lights:[l]};
 try{
  const controller=L.create({dock,tool:new Node(),list:new Node(),palette:new Node(),focalPalette:new Node(),cylindricalPalette:new Node(),editor,markers:new Node(),background,workspace,shadowCanvas:new Node(),statusLinks:new Node(),statusSpectra:new Node(),viewport:{getBoundingClientRect:()=>({left:0,top:0,width:960,height:640})},canEdit:()=>false,isMoving:()=>false,getScene:()=>scene,world:()=>({width:960,height:640}),origin:()=>({x:0,y:0}),cell:()=>48,scale:()=>1,camera:()=>({x:0,y:0}),tokens:()=>[token],tokenGrid:t=>t.grid,lowPower:()=>true,tokenOpen:()=>false,setTokenOpen(){},closeSceneDock(){}});
  controller.schedule();flush();
  assert.equal(workspace.dataset.portableLighting,'true');assert.equal(token.dataset.portableLit,'true');assert.match(image.styles.get('--portable-light-filter'),/brightness\(1\./);
  assert.equal(background.hidden,false);assert.equal(shadowCalls.at(-1)[0].length,1);assert.equal(shadowCalls.at(-1)[4].texture,null);
  const filter=image.styles.get('--portable-light-filter'),writes=image.writes,canvasCount=scenePaints;
  for(let i=0;i<15;i++){controller.schedule();flush();}
  assert.equal(image.writes,writes);assert.equal(scenePaints,canvasCount);
  l.shadowIntensity=90;controller.schedule();flush();assert.equal(image.styles.get('--portable-light-filter'),filter);assert.equal(scenePaints,canvasCount);
  l.intensity=0;controller.schedule();flush();assert.equal(token.dataset.portableLit,undefined);assert.equal(background.hidden,true);assert.equal(shadowCalls.at(-1)[0].length,1);
  l.intensity=100;l.illuminateScene=false;controller.schedule();flush();assert.equal(token.dataset.portableLit,'true');assert.equal(background.hidden,true);
  token.grid={col:30,row:30,size:1};controller.schedule();flush();assert.equal(token.dataset.portableLit,undefined);
 }finally{Object.assign(global,saved);if(desc)Object.defineProperty(global,'navigator',desc);else delete global.navigator;}
});
