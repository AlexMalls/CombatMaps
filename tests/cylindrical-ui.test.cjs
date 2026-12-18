const{test}=require('node:test'),assert=require('node:assert/strict'),Lighting=require('../lighting.js');
test('cylindrical palette, card, arrow drag, corner resize and scenario overlay are wired together',()=>{
 const saved={document:global.document,window:global.window,requestAnimationFrame:global.requestAnimationFrame,cancelAnimationFrame:global.cancelAnimationFrame};
 class Node{
  constructor(){this.dataset={};this.attrs={};this.children=[];this.listeners={};this.style={setProperty(k,v){this[k]=v}};this.offsetWidth=256;this.offsetHeight=420;this.hidden=false;this.captures=new Set();this.classList={add(){},remove(){}};}
  setAttribute(k,v){this.attrs[k]=String(v)} append(...nodes){for(const n of nodes){this.children.push(n);n.parent=this;}} replaceChildren(...nodes){this.children=[];this.append(...nodes)} remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);}
  addEventListener(k,fn){(this.listeners[k]??=[]).push(fn)} fire(k,data={}){const event={button:0,pointerId:1,isPrimary:true,clientX:0,clientY:0,stopPropagation(){},preventDefault(){},...data};for(const fn of this.listeners[k]??[])fn(event);}
  setPointerCapture(id){this.captures.add(id)} hasPointerCapture(id){return this.captures.has(id)} releasePointerCapture(id){this.captures.delete(id);}
  contains(){return false}
 }
 const editor=new Node(),fields=new Map(),by=id=>{if(!fields.has(id))fields.set(id,new Node());return fields.get(id)};editor.querySelector=by;
 const dock=new Node(),tool=new Node(),list=new Node(),palette=new Node(),focalPalette=new Node(),cylindricalPalette=new Node(),markers=new Node(),background=new Node(),workspace=new Node(),statusSpectra=new Node(),statusLinks=new Node();
 dock.dataset.open='false';const pending=new Map();let id=0;
 global.document={createElement:()=>new Node(),createElementNS:()=>new Node(),addEventListener(){}};global.window={addEventListener(){}};
 global.requestAnimationFrame=fn=>{pending.set(++id,fn);return id};global.cancelAnimationFrame=n=>pending.delete(n);
 const flush=()=>{for(let i=0;pending.size&&i<8;i++){const jobs=[...pending.values()];pending.clear();for(const fn of jobs)fn(0);}};
 const scene={id:'test',lights:[]},viewport={getBoundingClientRect:()=>({left:0,top:0,width:960,height:640})};
 try{
  const controller=Lighting.create({dock,tool,list,palette,focalPalette,cylindricalPalette,editor,markers,background,workspace,statusLinks,statusSpectra,viewport,canEdit:()=>true,isMoving:()=>false,getScene:()=>scene,world:()=>({width:960,height:640}),origin:()=>({x:0,y:0}),cell:()=>48,scale:()=>1,camera:()=>({x:0,y:0}),tokens:()=>[],toWorld:(x,y)=>({x,y,insideViewport:true}),toClient:(x,y)=>({x,y}),editorBounds:()=>({left:0,top:0,width:960,height:640}),tokenOpen:()=>false,setTokenOpen(){},closeSceneDock(){}});
  tool.fire('click');flush();cylindricalPalette.fire('click');flush();
  assert.equal(scene.lights.length,1);const l=scene.lights[0];assert.equal(l.type,'cylindrical');assert.equal(l.width,8);assert.equal(l.height,6);
  assert.equal(by('#light-rectangle-controls').hidden,false);assert.equal(by('#light-radius-controls').hidden,true);assert.equal(by('#light-aperture-controls').hidden,true);assert.equal(by('#light-distance-controls').hidden,true);
  assert.equal(by('#light-shadow-definition').disabled,false);
  assert.equal(by('#light-shadow-static').checked,true);assert.equal(l.shadowStatic,true);
  by('#light-shadow-static').checked=false;by('#light-shadow-static').fire('change');flush();assert.equal(l.shadowStatic,false);
  assert.equal(by('#light-shadow-intensity').value,'70');assert.equal(l.shadowIntensity,70);
  by('#light-intensity').value='20';by('#light-intensity').fire('input');flush();
  assert.equal(l.intensity,20);assert.equal(l.shadowIntensity,70);
  by('#light-shadow-intensity').value='95';by('#light-shadow-intensity').fire('input');flush();
  assert.equal(l.intensity,20);assert.equal(l.shadowIntensity,95);
  by('#light-shadow-intensity-number').value='120';by('#light-shadow-intensity-number').fire('change');flush();assert.equal(l.shadowIntensity,100);
  by('#light-shadow-enabled').checked=false;by('#light-shadow-enabled').fire('change');flush();
  assert.equal(by('#light-shadow-static').disabled,true);assert.equal(by('#light-shadow-intensity').disabled,true);assert.equal(l.shadowIntensity,100);
  by('#light-shadow-enabled').checked=true;by('#light-shadow-enabled').fire('change');flush();assert.equal(by('#light-shadow-intensity').disabled,false);
  // An old scene has no explicit field: lowering the light keeps the old cast.
  l.intensity=62;delete l.shadowIntensity;controller.refresh();flush();
  assert.equal(by('#light-shadow-intensity').value,'62');
  by('#light-intensity').value='10';by('#light-intensity').fire('input');flush();
  assert.equal(l.intensity,10);assert.equal(l.shadowIntensity,62);

  const arrow=markers.children.find(n=>n.attrs['aria-label']?.startsWith('Girar direção')),corner=markers.children.find(n=>n.attrs['aria-label']?.startsWith('Redimensionar área'));
  assert.ok(arrow&&corner);assert.equal(arrow.hidden,false);assert.equal(corner.hidden,false);
  const old={x:l.x,y:l.y,width:l.width,height:l.height};
  const tip=Lighting.rectangleTip(l,1);arrow.fire('pointerdown',{clientX:tip.x,clientY:tip.y});arrow.fire('pointermove',{clientX:l.x,clientY:l.y+54});arrow.fire('pointerup',{clientX:l.x,clientY:l.y+54});flush();
  assert.equal(l.direction,90);assert.deepEqual({x:l.x,y:l.y,width:l.width,height:l.height},old);
  const q=Lighting.rectangleCorner(l,48),to=Lighting.rectanglePoint(l,72,120);assert.equal(corner.style.left,q.x+'px');assert.equal(corner.style.top,q.y+'px');
  const guide=markers.children.find(n=>n.dataset.shape==='cylindrical'&&n.children.length===3);assert.equal(guide.children[0].attrs.d,'M '+Lighting.rectangleBounds(l,48).corners.map(p=>p.x+' '+p.y).join(' L ')+' Z');
  corner.fire('pointerdown',{clientX:q.x,clientY:q.y});corner.fire('pointermove',{clientX:to.x,clientY:to.y});corner.fire('pointerup',{clientX:to.x,clientY:to.y});flush();
  assert.equal(l.width,3);assert.equal(l.height,5);assert.equal(l.direction,90);assert.equal(l.x,old.x);assert.equal(l.y,old.y);
  by('#light-rectangle-width').value='7';by('#light-rectangle-width').fire('input');flush();assert.equal(l.width,7);
  by('#light-scene').checked=true;by('#light-scene').fire('change');flush();
  assert.equal(background.hidden,false);const patch=background.children[0];assert.equal(patch.style.width,'336px');assert.equal(patch.style.height,'240px');assert.match(patch.style.maskImage,/linear-gradient\(90deg.*linear-gradient\(180deg/);assert.equal(patch.style.transform,'rotate(90deg)');
  by('#light-direction').value='45';by('#light-direction').fire('input');flush();assert.equal(l.direction,45);assert.equal(patch.style.transform,'rotate(45deg)');
  focalPalette.fire('click');flush();assert.equal(scene.lights.length,2);assert.equal(by('#light-rectangle-controls').hidden,true);assert.equal(by('#light-radius-controls').hidden,false);assert.equal(by('#light-aperture-controls').hidden,false);
 }finally{Object.assign(global,saved);}
});
