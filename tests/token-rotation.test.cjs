const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const Lighting=require('../lighting.js'),Store=require('../project-store.js'),Realtime=require('../realtime-project.js'),Raster=require('../camera-raster.js');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8'),script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
function source(name){const start=script.indexOf(`      function ${name}(`);assert.ok(start>=0,name);return script.slice(start,script.indexOf('\n      }',start)+8);}
test('group rotations are 90-degree instance changes, preserve grid selection and support undo/redo',()=>{
 const make=rotation=>({isConnected:true,dataset:{rotation:String(rotation),gridCol:'3',gridRow:'5',selected:'true'},style:{setProperty(k,v){this[k]=v}}});
 const a=make(0),b=make(270),unselected=make(180);let refresh=0;
 const c=vm.createContext({canEditTokenLife:()=>true,state:{isMoving:false},hasPriorityTool:()=>false,tokenActionMenu:{hidden:false},getSelectedTokensInNumberOrder:()=>[a,b],getTokenInfo:()=>({life:100}),movementHistory:[],movementRedoHistory:[],MOVEMENT_HISTORY_LIMIT:30,updateMovementHistoryUI(){},lightingController:{refresh(){refresh++}}});
 for(const fn of ['setTokenRotation','rotateSelectedTokens','undoLastMovement','redoLastMovement'])vm.runInContext(source(fn),c);
 assert.equal(c.rotateSelectedTokens(90),true);assert.equal(a.dataset.rotation,'90');assert.equal(b.dataset.rotation,'0');assert.equal(unselected.dataset.rotation,'180');assert.equal(a.dataset.gridCol,'3');assert.equal(a.dataset.selected,'true');
 assert.equal(c.undoLastMovement(),true);assert.equal(a.dataset.rotation,'0');assert.equal(b.dataset.rotation,'270');
 assert.equal(c.redoLastMovement(),true);assert.equal(a.dataset.rotation,'90');assert.equal(b.dataset.rotation,'0');
 assert.equal(c.rotateSelectedTokens(-90),true);assert.equal(a.dataset.rotation,'0');assert.equal(b.dataset.rotation,'270');assert.equal(refresh,4);
 c.canEditTokenLife=()=>false;assert.equal(c.rotateSelectedTokens(90),false);assert.equal(c.undoLastMovement(),false);
 c.canEditTokenLife=()=>true;c.state.isMoving=true;assert.equal(c.rotateSelectedTokens(90),false);
});
test('old projects remain valid and new default/instance orientation and shadow mode survive save, partition and merge',()=>{
 const old={version:1,types:[{id:'t',image:'Midia/Storage/Tokens/test.webp',gridSize:1,maxLife:100}],statuses:[],maps:[],activeSceneId:'s',settings:{},scenes:[{id:'s',canvas:{width:480,height:480},grid:{size:48},tokens:[{id:'a',typeId:'t',col:1,row:2,size:1,maxLife:100,life:100}]}]};
 assert.deepEqual(Store.validateProject(old),old);
 const local=structuredClone(old);local.types[0].rotation=270;local.types[0].shadowMode='top-down';local.scenes[0].tokens[0].rotation=90;
 assert.deepEqual(Store.joinProject(Store.partitionProject(Store.validateProject(local))),local);
 assert.equal(Realtime.positionChanges(old,local),null);
 const remote=structuredClone(old);remote.scenes[0].tokens[0].col=4;
 const merged=Realtime.merge(old,local,remote);assert.equal(merged.scenes[0].tokens[0].rotation,90);assert.equal(merged.scenes[0].tokens[0].col,4);
 for(const rotation of [45,360,-90,'90']){const invalid=structuredClone(local);invalid.scenes[0].tokens[0].rotation=rotation;assert.throws(()=>Store.validateProject(invalid));}
});
test('the ground contacts of an upright formation rotate in its footprint, not with the light',()=>{
 const base={left:100,top:100,width:80,height:40},part={fx:.2,fy:.8,hx:.2,hy:.1,left:0,top:0,right:.4,bottom:.8,referenceHeight:1};
 const [light]=Lighting.prepare([{type:'cylindrical',id:'a',x:150,y:150,width:20,height:20,direction:0,softness:0,color:'#ffffff',intensity:100,enabled:true,shadowHeight:0,shadowDefinition:100}],48);
 const expected=[[116,132],[128,96],[164,108],[152,144]];
 for(const [i,rotation] of [0,90,180,270].entries()){
  const fit={...base,rotation},p=Lighting.shadowProjection(light,Lighting.rotatedFit(fit)),q=Lighting.projectShadowPart(p,light,fit,part);
  assert.ok(Math.abs(q.ax-expected[i][0])<1e-8);assert.ok(Math.abs(q.ay-expected[i][1])<1e-8);assert.ok(q.right>q.ax);assert.equal(q.b,-1);assert.equal(q.a,0);
 }
});
test('overhead mode detects the actual giant asset but leaves soldiers alone and can be overridden',()=>{
 assert.equal(Lighting.shadowModeFor('https://raw.githubusercontent.com/AlexMalls/CombatMaps/main/Midia/Storage/Tokens/Gigante%20de%20Pedra.webp'),'top-down');
 assert.equal(Lighting.shadowModeFor('Soldados 01 Animado.webp'),'upright');
 assert.equal(Lighting.shadowModeFor('Gigante de Pedra.webp','upright'),'upright');
 assert.equal(Lighting.shadowModeFor('Other.webp','top-down'),'top-down');
});
let canvas;try{canvas=require('@napi-rs/canvas')}catch{}
test('overhead anchor identifies the body, not a lower hammer, and keeps a solid contact for all elevations and rotations',{skip:!canvas},()=>{
 const c=canvas.createCanvas(96,96),ctx=c.getContext('2d');ctx.fillStyle='#fff';
 ctx.fillRect(28,16,40,40);ctx.fillRect(18,52,20,7);ctx.fillRect(18,59,4,24);ctx.fillRect(9,80,24,9);
 const part={...Lighting.topDownContact(ctx.getImageData(0,0,96,96).data,96,96),topDown:true};assert.ok(part.fx>.4&&part.fx<.6);assert.ok(part.fy<.5);assert.ok(part.radius>.15);
 for(const rotation of [0,90,180,270]){
  let prior;
  for(const shadowHeight of [0,50,100]){
   const [l]=Lighting.prepare([{id:'a',type:'cylindrical',x:120,y:120,width:30,height:30,direction:130,color:'#ffffff',intensity:100,enabled:true,shadowHeight,shadowDefinition:100}],48);
   const fit={left:100,top:100,width:96,height:96,rotation},p=Lighting.shadowProjection(l,fit),q=Lighting.projectShadowPart(p,l,fit,part);
   const ground=Lighting.rotateContact(fit,part.fx,part.fy);assert.equal(q.anchorX,ground.x);assert.equal(q.anchorY,ground.y);
   const det=q.a*q.d-q.b*q.c,dx=ground.x-q.ax,dy=ground.y-q.ay,srcX=(q.d*dx-q.c*dy)/det,srcY=(-q.b*dx+q.a*dy)/det;
   assert.ok(Math.hypot(srcX,srcY)<=part.radius*96*.81); // actual contact always maps to opaque body
   if(prior!==undefined)assert.ok(q.length<prior);prior=q.length;
  }
 }
});
test('camera raster rotates a non-square silhouette while illumination/damage remain in world coordinates',{skip:!canvas},async()=>{
 const {createCanvas,loadImage}=canvas,art=createCanvas(40,20),ctx=art.getContext('2d');ctx.fillStyle='#203040';ctx.fillRect(0,0,20,20);
 const image=await loadImage(art.toBuffer('image/png')),frame=createCanvas(80,80),texture=createCanvas(80,80);texture.getContext('2d').fillStyle='rgba(255,255,255,.72)';texture.getContext('2d').fillRect(0,0,80,40);
 const world={width:80,height:80},rect={left:20,top:20,width:40,height:40};
 Raster.renderTokenRaster(frame,{world,tokens:[{rect,image,rotation:90,damage:.5}],texture},{makeCanvas:()=>createCanvas(32,32)});
 const px=(x,y)=>[...frame.getContext('2d').getImageData(x,y,1,1).data];
 assert.ok(px(40,28)[0]>32&&px(40,28)[3]===255);assert.equal(px(40,50)[3],0);assert.equal(px(22,28)[3],0);
});
test('rotating an overhead sprite invalidates cached casts and blockers, while settled frames remain cached',{skip:!canvas},async()=>{
 const {createCanvas,loadImage}=canvas,art=createCanvas(96,96),ctx=art.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(28,16,40,40);ctx.fillRect(9,42,22,6);ctx.fillRect(9,48,4,40);
 const image=await loadImage(art.toBuffer('image/png')),out=createCanvas(32,32),makeCanvas=()=>createCanvas(32,32);
 const renderer=Lighting.createShadowRenderer(out,()=>{},{makeCanvas,reuseParallel:true,normalBlend:true}),view=Lighting.shadowWorldViewport({width:400,height:400},1,160000,400);
 const token={image,rect:{left:140,top:100,width:96,height:96},rotation:0,shadowMode:'top-down'};
 const lights=Lighting.prepare([{id:'a',type:'cylindrical',x:200,y:200,width:20,height:20,direction:130,color:'#ffffff',intensity:100,enabled:true,shadowHeight:45,shadowDefinition:100}],48);
 renderer.render(lights,[token],view,'same');const first=Buffer.from(out.toBuffer('image/png'));assert.equal(renderer.render(lights,[token],view,'same'),false);
 token.rotation=90;assert.equal(renderer.render(lights,[token],view,'same'),true);assert.notDeepEqual(out.toBuffer('image/png'),first);assert.equal(renderer.stats().templateBuilds,2);assert.equal(renderer.render(lights,[token],view,'same'),false);
});
