const {test}=require('node:test'),assert=require('node:assert/strict'),Lighting=require('../lighting.js'),Store=require('../project-store.js'),Realtime=require('../realtime-project.js');
const light=(patch={})=>({id:'light-1',type:'radial',name:'Radial 1',x:100,y:100,color:'#ffcf89',intensity:70,radius:6,enabled:true,illuminateScene:false,...patch});
test('radial light intensity and range are independent, with smooth falloff and disabled state',()=>{
 const full=Lighting.prepare([light()],48);assert.ok(Lighting.sample(full,100,100).brightness>1);
 assert.ok(Lighting.sample(full,200,100).opacity<Lighting.sample(full,100,100).opacity);
 assert.equal(Lighting.sample(full,388,100),null);
 const weak=Lighting.prepare([light({intensity:20})],48),large=Lighting.prepare([light({radius:12})],48);
 assert.ok(Lighting.sample(weak,100,100).brightness<Lighting.sample(full,100,100).brightness);
 assert.equal(Lighting.sample(large,100,100).brightness,Lighting.sample(full,100,100).brightness);
 assert.ok(Lighting.sample(large,400,100));assert.deepEqual(Lighting.prepare([light({enabled:false}),light({intensity:0})],48),[]);
 assert.deepEqual(Lighting.sample(Lighting.prepare([light({color:'#ff0000',intensity:100}),light({id:'b',color:'#0000ff',intensity:100})],48),100,100).color,'rgb(128,0,128)');
});
test('scene lights survive validation, cloud partition round trip, merge, and older files',()=>{
 const scene={id:'s',name:'Cena',canvas:{width:1920,height:1080},grid:{size:48,distance:1.5},backgroundUrl:'',tokens:[]};
 const old={version:1,types:[],statuses:[],scenes:[scene],maps:[],activeSceneId:'s',settings:{}};
 assert.deepEqual(Store.validateProject(old),old);
 const next=structuredClone(old);next.scenes[0].lights=[light()];
 const saved=Store.validateProject(next);assert.deepEqual(Store.joinProject(Store.partitionProject(saved)),saved);
 assert.deepEqual(Realtime.merge(old,old,next).scenes[0].lights,[light()]);
 const changed=structuredClone(next);changed.scenes[0].lights[0].color='#ffffff';
 assert.equal(Realtime.merge(next,next,changed).scenes[0].lights[0].color,'#ffffff');
 assert.throws(()=>Lighting.validateList([light(),light()]));
 for(const patch of [{radius:0},{radius:101},{intensity:101},{color:'url(x)'},{enabled:1},{x:Infinity}])assert.throws(()=>Lighting.validate(light(patch)));
});
test('switch closes one dock before opening the other, even during reversals',()=>{
 let now=0,allowed=true,seq=0;const pending=new Map(),state={tokens:true,lights:false},actions=[];
 const sw=Lighting.createDockSwitch({isOpen:k=>state[k],apply:(k,v)=>{state[k]=v;actions.push([k,v,now]);assert.ok(!(state.tokens&&state.lights));},allowed:()=>allowed,now:()=>now,delay:()=>370,setTimer:(fn,ms)=>{pending.set(++seq,{fn,when:now+ms});return seq;},clearTimer:id=>pending.delete(id)});
 const advance=t=>{now=t;for(const [id,p] of [...pending])if(p.when<=now){pending.delete(id);p.fn();}};
 sw.request('lights',true);assert.deepEqual(state,{tokens:false,lights:false});advance(369);assert.equal(state.lights,false);advance(370);assert.equal(state.lights,true);
 sw.request('tokens',true);advance(500);sw.request('lights',true);assert.equal(state.lights,true);advance(800);assert.equal(state.tokens,false);
 sw.request('tokens',true);allowed=false;sw.reset();advance(1200);assert.deepEqual(state,{tokens:false,lights:false});
});
test('1000 tokens and 16 lights produce bounded illumination values',()=>{
 const lights=Lighting.prepare(Array.from({length:16},(_,i)=>light({id:'l'+i,x:i*120,y:100})),48);
 let count=0;for(let i=0;i<1000;i++){const v=Lighting.sample(lights,i%50*48,Math.floor(i/50)*48);if(v){count++;assert.ok(v.opacity>=0&&v.opacity<=.72&&v.brightness>=1&&v.brightness<=1.55);}}
 assert.ok(count>0&&count<1000);
});

const focal=(patch={})=>light({id:'focal-1',type:'focal',name:'Focal 1',aperture:60,direction:0,...patch});
test('focal cone illuminates only in front, within the configured angle and radius',()=>{
 const beam=Lighting.prepare([focal()],48);
 assert.ok(Lighting.sample(beam,200,100));
 assert.equal(Lighting.sample(beam,0,100),null);
 assert.equal(Lighting.sample(beam,200,200),null);
 assert.equal(Lighting.sample(beam,388,100),null);
 assert.ok(Lighting.sample(beam,100,100));
 const point=(degrees,distance)=>[100+Math.cos(degrees*Math.PI/180)*distance,100+Math.sin(degrees*Math.PI/180)*distance];
 assert.ok(Lighting.sample(beam,...point(29,100)));
 assert.ok(Lighting.sample(beam,...point(31,100)));assert.equal(Lighting.sample(beam,...point(40,100)),null);
 const narrow=Lighting.prepare([focal({aperture:1})],48),wide=Lighting.prepare([focal({aperture:180})],48);
 assert.ok(Lighting.sample(narrow,...point(.49,100)));
 assert.ok(Lighting.sample(narrow,...point(.51,100)));assert.equal(Lighting.sample(narrow,...point(.66,100)),null);
 assert.ok(Lighting.sample(wide,...point(80,100)));
 assert.ok(Lighting.sample(wide,...point(91,100)));assert.ok(Lighting.sample(wide,...point(-90,100)));assert.equal(Lighting.sample(wide,...point(118,100)),null);
});
test('direction wraps around north and 360 degrees; intensity and distance stay independent',()=>{
 const beam=Lighting.prepare([focal({direction:359,aperture:20})],48);
 assert.ok(Lighting.sample(beam,200,100));
 assert.equal(Lighting.sample(beam,100,200),null);
 const down=Lighting.prepare([focal({direction:90})],48);
 assert.ok(Lighting.sample(down,100,200));assert.equal(Lighting.sample(down,200,100),null);
 const weak=Lighting.prepare([focal({intensity:10})],48),far=Lighting.prepare([focal({radius:12})],48);
 assert.ok(Lighting.sample(weak,100,100).brightness<Lighting.sample(beam,100,100).brightness);
 assert.deepEqual(Lighting.sample(far,100,100),Lighting.sample(beam,100,100));
 assert.ok(Lighting.sample(far,500,100));assert.equal(Lighting.sample(beam,500,100),null);
 assert.equal(Lighting.sample(Lighting.prepare([focal({enabled:false})],48),200,100),null);
});
test('mixed radial and focal sources persist without altering legacy radial schema',()=>{
 const scene={id:'s',name:'Cena',canvas:{width:1920,height:1080},grid:{size:48},backgroundUrl:'',tokens:[],lights:[light(),focal({direction:273,aperture:180,illuminateScene:true})]};
 const project={version:1,types:[],statuses:[],scenes:[scene],maps:[],activeSceneId:'s',settings:{}};
 const validated=Store.validateProject(project);
 assert.deepEqual(validated,project);assert.deepEqual(Store.joinProject(Store.partitionProject(validated)),project);
 const updated=structuredClone(project);updated.scenes[0].lights[1].aperture=1;
 assert.equal(Realtime.merge(project,project,updated).scenes[0].lights.find(l=>l.id==='focal-1').aperture,1);
 for(const patch of [{aperture:0},{aperture:181},{aperture:1.5},{direction:-1},{direction:360},{direction:1.2},{type:'unknown'}])assert.throws(()=>Lighting.validate(focal(patch)));
 assert.throws(()=>Lighting.validate(focal({aperture:undefined})));
 assert.equal(Lighting.validate(light({aperture:99})).aperture,undefined);
});
test('optional scenario beam uses the same direction and aperture for its circular mask',()=>{
 assert.match(Lighting.focalMask(focal({direction:0,aperture:180})),/from -27deg.*rgba\(0,0,0,0\) 234deg, transparent 360deg/);
 assert.match(Lighting.focalMask(focal({direction:90,aperture:60})),/from 141deg.*rgba\(0,0,0,0\) 78deg, transparent 360deg/);
 assert.match(Lighting.focalClip(focal({direction:0,aperture:180})),/^polygon\(50% 50%,50\.00000% 0\.00000%/);
 assert.match(Lighting.focalClip(focal({direction:0,aperture:180})),/50\.00000% 100\.00000%\)$/);
});
test('1000 tokens can be sampled across a mixed scene with 16 light sources',()=>{
 const items=Array.from({length:16},(_,i)=>i%2?focal({id:'l'+i,x:i*120,y:100,direction:i*20,aperture:10+i*10}):light({id:'l'+i,x:i*120,y:100}));
 const lights=Lighting.prepare(items,48);let count=0;
 for(let i=0;i<1000;i++){const v=Lighting.sample(lights,i%50*48,Math.floor(i/50)*48);if(v){count++;assert.ok(v.opacity<=.72&&v.brightness<=1.55);}}
 assert.ok(count>0&&count<1000);
});

test('focal endpoint supports full rotation and independent distance, including snapped bounds',()=>{
 const l=focal({x:100,y:100,radius:6,direction:0});
 assert.deepEqual(Lighting.focalTip(l,48),{x:388,y:100});
 assert.deepEqual(Lighting.focalAim(l,{x:100,y:580},48),{radius:10,direction:90});
 assert.deepEqual(Lighting.focalAim(l,{x:-140,y:100},48),{radius:5,direction:180});
 assert.deepEqual(Lighting.focalAim(l,{x:100,y:-44},48),{radius:3,direction:270});
 assert.deepEqual(Lighting.focalAim(l,{x:100,y:100},48),{radius:1,direction:0});
 assert.deepEqual(Lighting.focalAim(l,{x:1e6,y:100},48),{radius:100,direction:0});
 for(let direction=0;direction<360;direction++){const light=focal({direction,radius:13});assert.deepEqual(Lighting.focalAim(light,Lighting.focalTip(light,48),48),{direction,radius:13});}
 assert.match(Lighting.focalOutline(focal({aperture:180}),48),/^M 100 100 L .* A 288 288 0 0 1 .* Z$/);
});

test('focal cone illuminates a token corner even when its center is outside',()=>{
 const [beam]=Lighting.prepare([focal({x:0,y:0,aperture:90,radius:10})],48);
 const rect={left:100,top:180,width:48,height:48};
 assert.equal(Lighting.sample([beam],124,204),null);
 assert.ok(Lighting.sample([beam],145,181));
 const patch=Lighting.tokenLightPatch(beam,rect);
 assert.ok(patch);assert.match(patch.clip,/^polygon\(/);
 assert.match(patch.gradient,/at -100px -180px/);
 assert.equal(Lighting.tokenLightPatch(beam,{left:100,top:250,width:48,height:48}),null);
});
test('very narrow focal beam crossing a footprint works without any sampled corner or center',()=>{
 const [beam]=Lighting.prepare([focal({x:0,y:0,aperture:1,radius:10})],48);
 const rect={left:100,top:-12,width:48,height:48};
 for(const x of [100,124,148])for(const y of [-12,12,36])assert.equal(Lighting.sample([beam],x,y),null);
 const patch=Lighting.tokenLightPatch(beam,rect);
 assert.ok(patch?.clip);
});
test('radial range can reach only a corner and retains continuous falloff, without tinting the whole image',()=>{
 const [radial]=Lighting.prepare([light({x:0,y:0,radius:3})],48);
 assert.equal(Lighting.sample([radial],124,124),null);
 const patch=Lighting.tokenLightPatch(radial,{left:100,top:100,width:48,height:48});
 assert.ok(patch);assert.equal(patch.clip,null);
 assert.match(patch.gradient,/circle 144px at -100px -100px/);
 assert.match(patch.gradient,/rgba\(255,231,196,0\) 100%/);
 assert.equal(Lighting.tokenLightPatch(radial,{left:110,top:110,width:48,height:48}),null);
});
test('fully covered focal footprints avoid extra clip nodes, and mixed patches retain independent colors',()=>{
 const beams=Lighting.prepare([focal({x:0,y:0,aperture:180,color:'#ff0000',radius:10}),light({x:0,y:0,color:'#0000ff',radius:10})],48);
 const rect={left:100,top:-24,width:48,height:48},patches=Lighting.tokenLightLayers(beams,rect);
 assert.equal(patches.length,2);assert.ok(patches.every(p=>p.clip===null));
 assert.match(patches[0].gradient,/rgba\(255,128,128,/);assert.match(patches[1].gradient,/rgba\(128,128,255,/);
 assert.deepEqual(Lighting.tokenLightLayers([],rect),[]);
 assert.equal(Lighting.tokenLightPatch(beams[0],{left:-100,top:-24,width:48,height:48}),null);
});
test('large scene renders only intersecting light patches',()=>{
 const lights=Lighting.prepare(Array.from({length:16},(_,i)=>i%2?focal({id:'f'+i,x:i*120,y:100,direction:i*20}):light({id:'r'+i,x:i*120,y:100})),48);
 let count=0;for(let i=0;i<1000;i++){const p=Lighting.tokenLightLayers(lights,{left:i%50*48,top:Math.floor(i/50)*48,width:48,height:48});count+=p.length;}
 assert.ok(count>0&&count<16000);
});

test('focal feathering fades smoothly between inner and outer cones at every angle',()=>{
 const [l]=Lighting.prepare([focal({aperture:80,direction:350})],48);
 const weight=offset=>{const a=(350+offset)*Math.PI/180;return Lighting.angularFalloff(l,100*Math.cos(a),100*Math.sin(a),100);};
 assert.ok(Math.abs(weight(0)-1)<1e-9);
 assert.ok(Math.abs(weight(38)-1)<1e-9);
 assert.ok(weight(40)>.94&&weight(40)<.95);
 assert.ok(Math.abs(weight(45)-.5)<1e-9);
 assert.ok(weight(49)<.2&&weight(49)>0);
 assert.ok(weight(52)<1e-9);assert.equal(weight(53),0);
 assert.ok(Math.abs(weight(-45)-weight(45))<1e-9);
});
test('token penumbra uses a spatial mask even when the whole token is inside the outer cone',()=>{
 const [l]=Lighting.prepare([focal({x:0,y:0,aperture:90,radius:10})],48);
 const core=Lighting.tokenLightPatch(l,{left:150,top:-10,width:20,height:20});
 assert.ok(core);assert.equal(core.mask,null);assert.equal(core.clip,null);
 const edge=Lighting.tokenLightPatch(l,{left:150,top:140,width:20,height:20});
 assert.ok(edge?.mask);assert.equal(edge.clip,null);
 assert.match(edge.mask,/at -150px -140px/);
 assert.match(edge.mask,/rgba\(0,0,0,0\) 0deg/);
 assert.match(edge.mask,/#000 101\.25deg/);
 const partial=Lighting.tokenLightPatch(l,{left:100,top:180,width:48,height:48});
 assert.ok(partial?.clip&&partial.mask);
});
test('radial lights and the focal inner cone do not require a feather mask',()=>{
 const [l]=Lighting.prepare([light({x:0,y:0})],48);
 assert.equal(Lighting.tokenLightPatch(l,{left:50,top:50,width:48,height:48}).mask,null);
 const [narrow]=Lighting.prepare([focal({x:0,y:0,aperture:1,radius:10})],48);
 assert.ok(Lighting.tokenLightPatch(narrow,{left:100,top:-12,width:48,height:48}).mask);
});

test('wide focal penumbra extends behind the nominal semicircle without losing either side',()=>{
 const [beam]=Lighting.prepare([focal({x:0,y:0,aperture:180,radius:10})],48);
 for(const y of [-150,150]){
  const patch=Lighting.tokenLightPatch(beam,{left:-45,top:y,width:20,height:20});
  assert.ok(patch?.mask);assert.equal(patch.clip,null);
  assert.ok(Lighting.sample([beam],-35,y+10));
 }
 assert.equal(Lighting.tokenLightPatch(beam,{left:-200,top:-10,width:20,height:20}),null);
 assert.equal(Lighting.sample([beam],-200,0),null);
 assert.match(Lighting.focalOutline(focal({x:0,y:0,aperture:180,radius:10}),48),/ A 480 480 0 0 1 /);
});

test('softness slider preserves the legacy default and varies penumbra width without moving the nominal guide',()=>{
 const legacy=focal({aperture:80}),standard=focal({aperture:80,softness:50}),hard=focal({aperture:80,softness:0}),soft=focal({aperture:80,softness:100});
 assert.deepEqual(Lighting.coneProfile(legacy),Lighting.coneProfile(standard));
 assert.equal(Lighting.focalMask(legacy),Lighting.focalMask(standard));
 assert.deepEqual(Lighting.coneProfile(hard),{innerHalf:40,outerHalf:40});
 assert.ok(Math.abs(Lighting.coneProfile(soft).innerHalf-36)<1e-8);
 assert.ok(Math.abs(Lighting.coneProfile(soft).outerHalf-64)<1e-8);
 assert.equal(Lighting.focalOutline(hard,48),Lighting.focalOutline(soft,48));
 const weight=(l,angle)=>{const a=angle*Math.PI/180;return Lighting.angularFalloff(Lighting.prepare([l],48)[0],100*Math.cos(a),100*Math.sin(a),100);};
 assert.equal(weight(hard,39),1);assert.equal(weight(hard,41),0);
 assert.equal(weight(standard,55),0);assert.ok(weight(soft,55)>0);
 assert.ok(weight(soft,40)>.94&&weight(soft,40)<.95);
 assert.match(Lighting.focalMask(hard),/#000 0deg 80deg, transparent 80deg 360deg/);
 const rect={left:100,top:75,width:48,height:48};
 const patches=Lighting.tokenLightLayers(Lighting.prepare([focal({x:0,y:0,aperture:80,softness:0,radius:10})],48),rect);
 assert.equal(patches.length,1);assert.ok(patches[0].clip);assert.equal(patches[0].mask,null);
});
test('softness is validated and persisted per focal source; old projects and radial sources remain compatible',()=>{
 for(const softness of [0,1,50,100])assert.equal(Lighting.validate(focal({softness})).softness,softness);
 for(const softness of [-1,101,1.5,'50',null])assert.throws(()=>Lighting.validate(focal({softness})));
 assert.equal(Lighting.validate(focal()).softness,undefined);
 assert.equal(Lighting.validate(light({softness:100})).softness,undefined);
 const scene={id:'s',name:'Cena',canvas:{width:1920,height:1080},grid:{size:48},backgroundUrl:'',tokens:[],lights:[focal({softness:0})]};
 const p={version:1,types:[],statuses:[],scenes:[scene],maps:[],activeSceneId:'s',settings:{}};
 assert.deepEqual(Store.joinProject(Store.partitionProject(Store.validateProject(p))),p);
 const next=structuredClone(p);next.scenes[0].lights[0].softness=100;
 assert.equal(Realtime.merge(p,p,next).scenes[0].lights[0].softness,100);
 const [wide]=Lighting.prepare([focal({x:0,y:0,aperture:180,softness:100,radius:10})],48);
 assert.ok(Lighting.tokenLightPatch(wide,{left:-50,top:150,width:20,height:20})?.mask);
 assert.equal(Lighting.tokenLightPatch(wide,{left:-200,top:-10,width:20,height:20}),null);
});

test('on-map softness handle round trips the slider value across all directions and aperture extremes',()=>{
 for(const aperture of [1,30,66,90,180])for(const direction of [0,1,90,180,270,359])for(const softness of [0,1,25,50,75,99,100]){
  const l=focal({aperture,direction,softness,x:100,y:100,radius:12});
  const p=Lighting.focalSoftnessPoint(l,48);
  assert.ok(Math.abs(Math.hypot(p.x-l.x,p.y-l.y)-288)<1e-8);
  assert.equal(Lighting.focalSoftnessAt(l,p),softness);
  assert.equal(Lighting.focalSoftnessAt(l,{x:l.x,y:l.y}),softness);
 }
 const l=focal({x:0,y:0,aperture:90,direction:0,radius:6});
 assert.equal(Lighting.focalSoftnessAt(l,{x:100,y:-200}),0);
 assert.equal(Lighting.focalSoftnessAt(l,{x:100,y:20}),100);
 assert.match(Lighting.focalSoftnessTrack(l,48),/ A 144 144 0 0 1 /);
});

test('lighting card position is fixed independently of source motion and cone rotation, except viewport clamping',()=>{
 const bounds={width:1200,height:800},w=256,h=600;
 const initial=Lighting.initialEditorPosition({x:600,y:400},bounds,w,h);
 assert.deepEqual(initial,{x:628,y:100});
 const manual={x:80,y:120};
 assert.deepEqual(Lighting.clampEditorPosition(manual,bounds,w,h),manual);
 const before=Lighting.editorLinkEndpoints({x:600,y:400},manual,w,h);
 const after=Lighting.editorLinkEndpoints({x:900,y:200},manual,w,h);
 assert.equal(before.x2,after.x2);assert.equal(before.y2,after.y2);assert.notEqual(before.x1,after.x1);
 assert.ok(Math.abs(Math.hypot(after.x1-900,after.y1-200)-18)<1e-8);
 assert.deepEqual(Lighting.clampEditorPosition({x:900,y:300},{width:800,height:700},w,h),{x:536,y:92});
 assert.deepEqual(Lighting.initialEditorPosition({x:1150,y:400},bounds,w,h),{x:866,y:100});
});
test('lighting card link remains finite even when the light is directly beneath the card',()=>{
 const p={x:100,y:100},w=200,h=100,anchor={x:200,y:150};
 assert.deepEqual(Lighting.editorLinkEndpoints(anchor,p,w,h),{x1:200,y1:150,x2:200,y2:150});
});

test('uniform distance light preserves intensity across the first 92 percent of reach, with a smooth tip fade',()=>{
 for(const source of [light,focal]){
  const [l]=Lighting.prepare([source({x:0,y:0,radius:10,intensity:100,dynamicDistance:false})],48);
  for(const ratio of [0,.1,.25,.5,.75,.9,.92])assert.ok(Math.abs(Lighting.distanceFalloff(l,ratio*l.reach)-1)<1e-9);
  assert.ok(Math.abs(Lighting.distanceFalloff(l,.96*l.reach)-.5)<1e-9);
  assert.ok(Lighting.distanceFalloff(l,.98*l.reach)<.2);
  assert.equal(Lighting.distanceFalloff(l,l.reach),0);
  assert.equal(Lighting.distanceFalloff(l,l.reach+1),0);
  assert.deepEqual(Lighting.sample([l],48,0),Lighting.sample([l],432,0));
  assert.equal(Lighting.sample([l],480,0),null);
  assert.match(Lighting.distanceGradient(l,'center',.6,true),/rgba\(255,231,196,0\.6\) 0%, rgba\(255,231,196,0\.6\) 92%/);
  const p=Lighting.tokenLightPatch(l,{left:100,top:-10,width:20,height:20});
  assert.match(p.gradient,/rgba\(255,231,196,0\.72\) 0%, rgba\(255,231,196,0\.72\) 92%/);
  assert.match(p.gradient,/rgba\(255,231,196,0\) 100%/);
 }
});
test('distance switch leaves cone aperture, side penumbra, and legacy gradient unchanged',()=>{
 const [a,b,c]=Lighting.prepare([focal({x:0,y:0}),focal({x:0,y:0,dynamicDistance:true}),focal({x:0,y:0,dynamicDistance:false})],48);
 assert.equal(Lighting.distanceGradient(a,'center',.72),Lighting.distanceGradient(b,'center',.72));
 assert.ok(Lighting.distanceFalloff(a,a.reach*.5)<1);
 assert.equal(Lighting.focalMask(a),Lighting.focalMask(c));
 assert.equal(Lighting.focalOutline(a,48),Lighting.focalOutline(c,48));
 const rect={left:100,top:52,width:48,height:48},old=Lighting.tokenLightPatch(a,rect),uniform=Lighting.tokenLightPatch(c,rect);
 assert.ok(old?.mask);assert.equal(old.mask,uniform.mask);assert.equal(old.clip,uniform.clip);
});
test('distance setting persists per source and old scenes remain valid',()=>{
 for(const source of [light,focal]){
  assert.equal(Lighting.isDistanceDynamic(source()),true);
  assert.equal(Lighting.validate(source()).dynamicDistance,undefined);
  assert.equal(Lighting.validate(source({dynamicDistance:false})).dynamicDistance,false);
  assert.equal(Lighting.validate(source({dynamicDistance:true})).dynamicDistance,true);
  for(const dynamicDistance of [0,1,'false',null])assert.throws(()=>Lighting.validate(source({dynamicDistance})));
 }
 const scene={id:'s',name:'Cena',canvas:{width:1920,height:1080},grid:{size:48},backgroundUrl:'',tokens:[],lights:[focal({dynamicDistance:false})]};
 const p={version:1,types:[],statuses:[],scenes:[scene],maps:[],activeSceneId:'s',settings:{}};
 assert.deepEqual(Store.joinProject(Store.partitionProject(Store.validateProject(p))),p);
 const next=structuredClone(p);next.scenes[0].lights[0].dynamicDistance=true;
 assert.equal(Realtime.merge(p,p,next).scenes[0].lights[0].dynamicDistance,true);
});

test('shadow height affects projection only: low casts are longer, all light samples unchanged',()=>{
 const rect={left:185,top:80,width:40,height:40};
 const p=h=>Lighting.prepare([light({shadowHeight:h,intensity:100,dynamicDistance:false})],48)[0];
 const low=Lighting.shadowProjection(p(0),rect),mid=Lighting.shadowProjection(p(50),rect),high=Lighting.shadowProjection(p(100),rect);
 assert.ok(low.length>mid.length&&mid.length>high.length&&high.length>0);
 assert.ok(low.x>mid.x&&mid.x>high.x&&high.x>205);
 assert.equal(low.opacity,high.opacity);assert.equal(low.blur,high.blur);
 assert.deepEqual(Lighting.sample([p(0)],205,100),Lighting.sample([p(100)],205,100));
 assert.deepEqual(Lighting.tokenLightLayers([p(0)],rect),Lighting.tokenLightLayers([p(100)],rect));
 const opposite=Lighting.shadowProjection(p(0),{...rect,left:0});
 assert.ok(opposite.x<20);
});
test('shadow opacity follows local light strength, never exceeds its non-black cap, and respects light range/cone',()=>{
 const rect={left:185,top:80,width:40,height:40};
 const project=(spec,r=rect)=>Lighting.shadowProjection(Lighting.prepare([spec],48)[0],r);
 const full=project(light({intensity:100,dynamicDistance:false}));
 const weak=project(light({intensity:25,dynamicDistance:false}));
 assert.equal(full.opacity,Lighting.MAX_SHADOW_OPACITY);
 assert.equal(weak.opacity,full.opacity*.25);
 assert.ok(project(light({intensity:100})).opacity<full.opacity);
 assert.equal(project(light({shadowEnabled:false})),null);
 assert.equal(project(light(),{...rect,left:1000}),null);
 assert.equal(project(focal({direction:180})),null);
 assert.ok(project(focal({direction:0})));
});
test('dynamic definition softens with distance; manual definition is independent of distance',()=>{
 const near={left:125,top:80,width:30,height:30},far={...near,left:300};
 const p=patch=>Lighting.prepare([light({radius:12,...patch})],48)[0];
 assert.ok(Lighting.shadowProjection(p({}),far).blur>Lighting.shadowProjection(p({}),near).blur);
 const a=p({shadowDynamicDefinition:false,shadowDefinition:0}),b=p({shadowDynamicDefinition:false,shadowDefinition:100});
 assert.equal(Lighting.shadowProjection(a,near).blur,Lighting.shadowProjection(a,far).blur);
 assert.ok(Lighting.shadowProjection(a,near).blur>0);
 assert.equal(Lighting.shadowProjection(b,near).blur,0);
 assert.equal(Lighting.shadowProjection(p({shadowDefinition:0}),near).blur,Lighting.shadowProjection(p({shadowDefinition:100}),near).blur);
});
test('shadow settings validate and survive project round trip and concurrent merge without modifying legacy sources',()=>{
 const settings={shadowEnabled:false,shadowHeight:25,shadowDynamicDefinition:false,shadowDefinition:37};
 const old=light(),next=light(settings);
 assert.deepEqual(Lighting.validate(old),old);assert.equal(Lighting.castsShadows(old),true);assert.equal(Lighting.hasDynamicDefinition(old),true);
 assert.deepEqual(Lighting.validate(next),next);
 for(const invalid of [{shadowEnabled:'true'},{shadowHeight:-1},{shadowHeight:101},{shadowHeight:2.5},{shadowDynamicDefinition:0},{shadowDefinition:101}])assert.throws(()=>Lighting.validate(light(invalid)));
 const scene={id:'s',name:'Cena',canvas:{width:1920,height:1080},grid:{size:48},backgroundUrl:'',tokens:[],lights:[old]};
 const base={version:1,types:[],statuses:[],scenes:[scene],maps:[],activeSceneId:'s',settings:{}},updated=structuredClone(base);
 updated.scenes[0].lights=[next];const saved=Store.validateProject(updated);
 assert.deepEqual(Store.joinProject(Store.partitionProject(saved)),saved);
 const other=structuredClone(base);other.scenes[0].lights[0].color='#ff0000';
 assert.deepEqual(Realtime.merge(base,other,updated).scenes[0].lights[0],{...next,color:'#ff0000'});
});
test('shadow raster follows the viewport and is bounded even with huge maps and high DPR',()=>{
 const view=Lighting.shadowViewport({width:1e9,height:1e9},{width:3840,height:2160},{x:-2000,y:-800},2,3);
 assert.equal(view.left,1000);assert.equal(view.top,400);assert.ok(view.pixelWidth<=2048&&view.pixelHeight<=2048);
 assert.ok(view.pixelWidth*view.pixelHeight<=3010000);
 assert.equal(Lighting.shadowViewport({width:100,height:100},{width:500,height:500},{x:-200,y:-200},1),null);
});

test('every formation shadow pivots on its own ground contact at every light height and angle',()=>{
 const contacts=Lighting.formationContacts('https://raw.githubusercontent.com/AlexMalls/CombatMaps/main/Midia/Storage/Tokens/Soldados%2001%20PNG.png');
 assert.equal(contacts.length,22);
 const fit={left:100,top:100,width:180,height:180};
 for(const [x,y] of [[20,10],[450,100],[100,450],[0,230]]){
  const lightAt=h=>Lighting.prepare([light({x,y,radius:30,intensity:100,dynamicDistance:false,shadowHeight:h})],48)[0];
  for(const c of contacts){
   const part={...c,referenceHeight:1,left:Math.max(0,c.hx-.12),right:Math.min(1,c.hx+.12),top:Math.max(0,c.hy-.08),bottom:Math.min(1,c.fy+.025)};
   const l=lightAt(0),h=lightAt(100),long=Lighting.projectShadowPart(Lighting.shadowProjection(l,fit),l,fit,part),short=Lighting.projectShadowPart(Lighting.shadowProjection(h,fit),h,fit,part);
   assert.equal(long.ax,fit.left+c.fx*fit.width);assert.equal(long.ay,fit.top+c.fy*fit.height);
   assert.equal(long.ax,short.ax);assert.equal(long.ay,short.ay);
   assert.equal(long.a,short.a);assert.equal(long.b,short.b);assert.ok(long.length>short.length);
   assert.equal(long.y0+long.height,0); // nothing below the foot plane can stretch backwards
  }
 }
});
test('transparent margins and separated figures use independent opaque foot contacts',()=>{
 const w=48,h=48,data=new Uint8ClampedArray(w*h*4);
 for(const [x0,y0,x1,y1] of [[5,5,15,24],[29,10,39,39]])for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)data[(y*w+x)*4+3]=255;
 const contacts=Lighting.alphaContacts(data,w,h);assert.equal(contacts.length,2);
 for(const c of contacts){const x=Math.floor(c.fx*w),y=Math.floor(c.fy*h);assert.equal(data[(y*w+x)*4+3],255);}
 assert.notEqual(contacts[0].fy,contacts[1].fy);
 assert.ok(contacts.every(c=>c.fy<.85&&c.fy>c.hy));
});

const cylindrical=(patch={})=>({id:'c',type:'cylindrical',name:'Cilíndrica 1',x:240,y:240,width:8,height:4,direction:0,softness:0,color:'#fffabc',intensity:80,enabled:true,illuminateScene:true,...patch});
test('cylindrical field rotates with the arrow and illuminates uniformly at any orientation',()=>{
 const prepared=Lighting.prepare([cylindrical()],48)[0],same=Lighting.sample([prepared],240,240);
 assert.deepEqual(prepared.area.corners,[{x:48,y:144},{x:432,y:144},{x:432,y:336},{x:48,y:336}]);
 for(const [x,y] of [[50,146],[430,334],[50,240],[240,335]])assert.deepEqual(Lighting.sample([prepared],x,y),same);
 for(const [x,y] of [[47,240],[433,240],[240,143],[240,337]])assert.equal(Lighting.sample([prepared],x,y),null);
 for(const direction of [45,90,217,359]){
  const rotated=Lighting.prepare([cylindrical({direction,dynamicDistance:true})],48)[0];
  for(const [x,y] of [[-190,-94],[190,94],[190,0],[0,94]]){const p=Lighting.rectanglePoint(rotated,x,y);assert.deepEqual(Lighting.sample([rotated],p.x,p.y),same);}
  for(const [x,y] of [[193,0],[0,97],[-193,0],[0,-97]]){const p=Lighting.rectanglePoint(rotated,x,y);assert.equal(Lighting.sample([rotated],p.x,p.y),null);}
  assert.equal(Lighting.isDistanceDynamic(rotated),false);
 }
 const rotated=Lighting.prepare([cylindrical({direction:90})],48)[0];
 assert.equal(Lighting.sample([rotated],430,334),null);assert.deepEqual(Lighting.sample([rotated],240,430),same);
 assert.equal(Lighting.isDistanceDynamic(rotated),false);
});
test('cylindrical edges feather in both axes and partial token footprints are clipped precisely',()=>{
 const [l]=Lighting.prepare([cylindrical({softness:50})],48);
 assert.equal(Lighting.rectangleFalloff(l,240,240),1);
 assert.equal(Lighting.rectangleFalloff(l,48,240),0);
 assert.ok(Lighting.rectangleFalloff(l,72,240)>0&&Lighting.rectangleFalloff(l,72,240)<1);
 assert.ok(Lighting.rectangleFalloff(l,72,156)<Lighting.rectangleFalloff(l,72,240));
 const partial=Lighting.tokenLightPatch(l,{left:24,top:192,width:48,height:48});assert.ok(partial.clip.includes('50%'));assert.equal(partial.maskComposite,'intersect');assert.match(partial.mask,/linear-gradient\(90deg.*linear-gradient\(180deg/);
 const whole=Lighting.tokenLightPatch(l,{left:200,top:200,width:48,height:48});assert.equal(whole.mask,null);assert.equal(whole.clip,null);
 assert.equal(Lighting.tokenLightPatch(l,{left:0,top:0,width:48,height:48}),null);
});
test('rotated rectangular token patches reject bounding-box corners and feather along both rotated axes',()=>{
 const [l]=Lighting.prepare([cylindrical({direction:45,softness:50})],48);
 const local=(x,y)=>Lighting.rectanglePoint(l,x,y),center=local(0,0),edge=local(180,0);
 assert.equal(Lighting.rectangleFalloff(l,center.x,center.y),1);
 assert.ok(Lighting.rectangleFalloff(l,edge.x,edge.y)>0&&Lighting.rectangleFalloff(l,edge.x,edge.y)<1);
 const outside=local(0,130);assert.equal(Lighting.tokenLightPatch(l,{left:outside.x-5,top:outside.y-5,width:10,height:10}),null);
 const patch=Lighting.tokenLightPatch(l,{left:edge.x-24,top:edge.y-24,width:48,height:48});
 assert.match(patch.clip,/^polygon\(/);assert.match(patch.mask,/linear-gradient\(135deg.*linear-gradient\(225deg/);
 assert.equal(patch.maskComposite,'intersect');
 const inner=Lighting.tokenLightPatch(l,{left:230,top:230,width:20,height:20});assert.equal(inner.clip,null);assert.equal(inner.mask,null);
});
test('a cylindrical light rotates its outline and resize corner with the arrow',()=>{
 const l=cylindrical(),scale=.5;
 assert.deepEqual(Lighting.rectangleTip(l,scale),{x:348,y:240});
 assert.equal(Lighting.rectangleAim(l,{x:240,y:340}),90);
 assert.equal(Lighting.rectangleAim(l,{x:140,y:240}),180);
 assert.equal(Lighting.rectangleAim(l,{x:240,y:140}),270);
 assert.equal(Lighting.rectangleAim(l,{x:240,y:240}),0);
 assert.deepEqual(Lighting.rectangleResize(l,{x:384,y:288},48),{width:6,height:2});
 assert.deepEqual(Lighting.rectangleResize(l,{x:100,y:90000},48),{width:1,height:100});
 const rotated={...l,direction:90};assert.deepEqual(Lighting.rectangleBounds(rotated,48).corners,[{x:336,y:48},{x:336,y:432},{x:144,y:432},{x:144,y:48}]);
 assert.deepEqual(Lighting.rectangleCorner(rotated,48),{x:144,y:432});
 for(const direction of [45,90,123,180,270,359]){const r={...l,direction};assert.deepEqual(Lighting.rectangleResize(r,Lighting.rectanglePoint(r,144,48),48),{width:6,height:2});}
});
test('cylindrical lights project parallel shadows in the arrow direction, including at the editor center',()=>{
 const [l]=Lighting.prepare([cylindrical({direction:90,shadowHeight:0,shadowDynamicDefinition:true})],48);
 assert.equal(Lighting.hasDynamicDefinition(l),false);
 const part={fx:.5,fy:.9,hx:.5,hy:.1,referenceHeight:.8,left:0,right:1,top:0,bottom:1};
 const rects=[{left:210,top:120,width:40,height:40},{left:220,top:220,width:40,height:40},{left:252,top:310,width:40,height:40}];
 const casts=rects.map(r=>{const p=Lighting.shadowProjection(l,r);assert.ok(p);return Lighting.projectShadowPart(p,l,r,part);});
 for(const p of casts){assert.ok(Math.abs(p.a-1)<1e-9&&Math.abs(p.b)<1e-9&&Math.abs(p.c)<1e-9&&p.d<0);assert.equal(p.length,casts[0].length);}
 const [other]=Lighting.prepare([cylindrical({direction:270,shadowHeight:100})],48),r=rects[0],p=Lighting.projectShadowPart(Lighting.shadowProjection(other,r),other,r,part);
 assert.equal(p.ax,casts[0].ax);assert.equal(p.ay,casts[0].ay);assert.ok(p.d>0&&p.length<casts[0].length);
 assert.equal(Lighting.shadowProjection(l,{left:480,top:220,width:40,height:40}),null);
});
test('cylindrical source dimensions, direction and shadow settings persist alongside old lights',()=>{
 const c=cylindrical({shadowHeight:22,shadowDefinition:66,shadowDynamicDefinition:false});
 assert.deepEqual(Lighting.validate(c),c);assert.deepEqual(Lighting.validate(light()),light());
 for(const patch of [{width:0},{height:101},{height:1.5},{direction:360},{direction:undefined},{softness:101}])assert.throws(()=>Lighting.validate(cylindrical(patch)));
 const base={version:1,types:[],statuses:[],scenes:[{id:'s',name:'Cena',canvas:{width:1920,height:1080},grid:{size:48},backgroundUrl:'',tokens:[],lights:[light(),c]}],maps:[],activeSceneId:'s',settings:{}};
 assert.deepEqual(Store.joinProject(Store.partitionProject(Store.validateProject(base))),base);
 const next=structuredClone(base);next.scenes[0].lights[1].width=17;
 assert.equal(Realtime.merge(base,base,next).scenes[0].lights.find(x=>x.id==='c').width,17);
});

test('radial, focal and cylindrical lights have independent light and shadow intensities, including zero',()=>{
 for(const [factory,rect] of [[light,{left:185,top:80,width:40,height:40}],[focal,{left:185,top:80,width:40,height:40}],[cylindrical,{left:260,top:220,width:40,height:40}]]){
  const p=patch=>Lighting.prepare([factory({dynamicDistance:false,intensity:20,shadowIntensity:100,...patch})],48)[0];
  const dim=p({}),bright=p({intensity:90}),onlyShadow=p({intensity:0}),gentleShadow=p({shadowIntensity:25}),noShadow=p({shadowIntensity:0});
  const cast=l=>Lighting.shadowProjection(l,rect);
  assert.equal(cast(dim).opacity,Lighting.MAX_SHADOW_OPACITY);
  assert.deepEqual(cast(dim),cast(bright));assert.deepEqual(cast(dim),cast(onlyShadow));
  assert.equal(cast(gentleShadow).opacity,Lighting.MAX_SHADOW_OPACITY*.25);
  assert.equal(cast(noShadow),null);
  const x=rect.left+rect.width/2,y=rect.top+rect.height/2;
  assert.ok(Lighting.sample([bright],x,y).brightness>Lighting.sample([dim],x,y).brightness);
  assert.deepEqual(Lighting.sample([dim],x,y),Lighting.sample([gentleShadow],x,y));
  assert.deepEqual(Lighting.tokenLightLayers([dim],rect),Lighting.tokenLightLayers([gentleShadow],rect));
  assert.equal(Lighting.sample([onlyShadow],x,y),null);assert.deepEqual(Lighting.tokenLightLayers([onlyShadow],rect),[]);
  assert.deepEqual(Lighting.prepare([factory({intensity:0,shadowIntensity:100,shadowEnabled:false})],48),[]);
  assert.deepEqual(Lighting.prepare([factory({enabled:false,intensity:0,shadowIntensity:100})],48),[]);
 }
});
test('the light and shadow cache keys invalidate independently',()=>{
 const keys=patch=>Lighting.effectRenderKeys('s',48,Lighting.prepare([light({intensity:20,shadowIntensity:80,...patch})],48));
 const original=keys({}),moreLight=keys({intensity:90}),moreShadow=keys({shadowIntensity:100}),onlyShadow=keys({intensity:0});
 assert.equal(original.shadowKey,moreLight.shadowKey);assert.equal(original.shadowKey,onlyShadow.shadowKey);
 assert.notEqual(original.visualKey,moreLight.visualKey);
 assert.equal(original.visualKey,moreShadow.visualKey);assert.notEqual(original.shadowKey,moreShadow.shadowKey);
 assert.equal(onlyShadow.visualLights.length,0);assert.equal(onlyShadow.shadowLights.length,1);
 assert.equal(keys({shadowIntensity:0}).shadowLights.length,0);
 assert.notEqual(original.shadowKey,keys({x:120}).shadowKey);assert.notEqual(original.visualKey,keys({x:120}).visualKey);
});
test('explicit independent shadow intensity persists in exports, imports and realtime merges without migrating old projects',()=>{
 const old=light({intensity:70});assert.equal(Lighting.getShadowIntensity(old),70);assert.deepEqual(Lighting.validate(old),old);
 for(const value of [0,1,75,100])assert.equal(Lighting.validate(light({shadowIntensity:value})).shadowIntensity,value);
 for(const value of [-1,101,2.5,'80',null])assert.throws(()=>Lighting.validate(light({shadowIntensity:value})));
 const base={version:1,types:[],statuses:[],scenes:[{id:'s',name:'Cena',canvas:{width:1920,height:1080},grid:{size:48},backgroundUrl:'',tokens:[],lights:[light({intensity:70,shadowIntensity:70})]}],maps:[],activeSceneId:'s',settings:{}};
 const local=structuredClone(base),remote=structuredClone(base);
 local.scenes[0].lights[0].intensity=20;remote.scenes[0].lights[0].shadowIntensity=95;
 const merged=Realtime.merge(base,local,remote),saved=Store.validateProject(merged);
 assert.equal(saved.scenes[0].lights[0].intensity,20);assert.equal(saved.scenes[0].lights[0].shadowIntensity,95);
 assert.deepEqual(Store.joinProject(Store.partitionProject(saved)),saved);
});

test('Tropa_Leve uses the 36 distinct visible soldiers rather than merged alpha blobs, with height-independent anchors',()=>{
 const contacts=Lighting.formationContacts('https://raw.githubusercontent.com/AlexMalls/CombatMaps/main/Midia/Storage/Tokens/Tropa_Leve.webp?raw=1');
 assert.equal(contacts.length,36);
 assert.equal(new Set(contacts.map(c=>c.fx+':'+c.fy)).size,36);
 assert.ok(contacts.every(c=>c.hx>0&&c.hx<1&&c.fx>0&&c.fx<1&&c.hy>0&&c.fy<1&&c.fy>c.hy));
 assert.equal(Lighting.formationContacts('https://example.test/another.webp'),null);
 const fit={left:100,top:60,width:320,height:240};
 for(const direction of [0,45,135,270]){
  const at=height=>Lighting.prepare([cylindrical({x:240,y:200,width:25,height:25,direction,shadowHeight:height})],48)[0];
  for(const c of contacts){
   const part={...c,left:Math.max(0,c.hx-.08),right:Math.min(1,c.hx+.08),top:Math.max(0,c.hy-.05),bottom:c.fy,referenceHeight:1};
   const low=at(0),high=at(100),long=Lighting.projectShadowPart(Lighting.shadowProjection(low,fit),low,fit,part),short=Lighting.projectShadowPart(Lighting.shadowProjection(high,fit),high,fit,part);
   assert.equal(long.ax,short.ax);assert.equal(long.ay,short.ay);assert.ok(long.length>short.length);
  }
 }
});

test('formation partition keeps an isolated soldier and equipment together, splits touching figures and snaps moving feet only locally',()=>{
 const w=80,h=64,rgba=new Uint8ClampedArray(w*h*4),paint=(x0,y0,x1,y1)=>{for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)rgba[(y*w+x)*4+3]=255;};
 const c=[{hx:15/w,hy:12/h,fx:15.5/w,fy:40.5/h},{hx:52/w,hy:10/h,fx:52.5/w,fy:35.5/h}];
 paint(11,11,20,40);paint(19,18,42,21); // extended equipment attached to the first soldier
 paint(48,9,57,37);
 const labels=new Uint8Array(w*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++)labels[y*w+x]=x<34?0:1;
 const refined=Lighting.refineFormationLabels(rgba,w,h,labels,c);
 assert.equal(labels[19*w+40],0,'equipment keeps its original body instead of its nearest neighboring axis');
 assert.equal(labels[22*w+52],1);assert.ok(refined[0].fy<c[0].fy);assert.equal(refined[1].fy,c[1].fy);
 // Create a bridge so the two figures appear as a single alpha component.
 paint(41,18,49,21);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)labels[y*w+x]=x<34?0:1;
 Lighting.refineFormationLabels(rgba,w,h,labels,c);
 assert.equal(labels[15*w+15],0);assert.equal(labels[15*w+52],1);
});

test('animated formation ownership and ground contacts stay fixed when a weapon briefly touches another soldier',()=>{
 const w=80,h=64,poster=new Uint8ClampedArray(w*h*4),paint=(a,x0,y0,x1,y1)=>{for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)a[(y*w+x)*4+3]=255;};
 const contacts=[{hx:15/w,hy:12/h,fx:15.5/w,fy:40.5/h},{hx:52/w,hy:10/h,fx:52.5/w,fy:35.5/h}];
 paint(poster,11,11,20,40);paint(poster,19,18,42,21);paint(poster,48,9,57,37);
 const layout=Lighting.createFormationLayout(poster,w,h,contacts),weapon=19*w+40;
 assert.equal(layout.labels[weapon],0);assert.equal(layout.labels[21*w+40],0,'neighboring transparent area accommodates subtle movement');
 const next=poster.slice();paint(next,41,18,49,21);
 const perFrame=Lighting.createFormationLayout(next,w,h,contacts);
 assert.equal(perFrame.labels[weapon],1,'reclassifying the joined silhouette would incorrectly move its weapon');
 // Animation uses the immutable poster layout while only the alpha changes.
 assert.equal(layout.labels[weapon],0);assert.deepEqual(layout.contacts,Lighting.createFormationLayout(poster,w,h,contacts).contacts);
});

test('the new square animated formation uses 22 calibrated ground contacts at all light heights',()=>{
 const src='https://raw.githubusercontent.com/AlexMalls/CombatMaps/main/Midia/Storage/Tokens/Soldados%2001%20Animado.webp?raw=1';
 const points=Lighting.formationContacts(src),fit={left:100,top:60,width:240,height:240};
 assert.equal(points.length,22);assert.equal(new Set(points.map(c=>c.fx+':'+c.fy)).size,22);
 assert.ok(points.every(c=>c.hx>0&&c.hy>0&&c.fx<1&&c.fy<1&&c.hy<c.fy));
 for(const c of points){
  const part={...c,left:c.hx-.04,top:c.hy-.035,right:c.hx+.04,bottom:c.fy,referenceHeight:1};
  for(const direction of [0,45,135,225,315]){
   const project=shadowHeight=>{const l=Lighting.prepare([cylindrical({x:240,y:200,width:25,height:25,direction,shadowHeight})],48)[0];return Lighting.projectShadowPart(Lighting.shadowProjection(l,fit),l,fit,part)};
   const a=project(0),b=project(100);assert.equal(a.ax,b.ax);assert.equal(a.ay,b.ay);assert.ok(a.length>b.length);
  }
 }
 assert.equal(Lighting.formationContacts('Soldados 01 Animado.webp'),points);
 assert.equal(Lighting.formationContacts('Tropa_Leve.webp').length,36);
});
