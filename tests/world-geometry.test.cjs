const {test}=require('node:test'),assert=require('node:assert/strict');
let geometry;try{geometry=require('../world-geometry.js')}catch{}
const world={width:1900,height:1050};
test('desktop, landscape phone and portrait tablet preserve grid cells relative to background',()=>{assert.ok(geometry,'world geometry missing');const cell=48,background={x:110,y:30,width:1600,height:900};for(const viewport of [{width:1900,height:1050},{width:800,height:360},{width:768,height:1024}]){const scale=geometry.fitScale(world,viewport);assert.ok(Math.abs((cell*scale)/(background.width*scale)-cell/background.width)<1e-12);const camera=geometry.clampCamera(world,viewport,1,0,0);const screen={x:camera.x+846*scale,y:camera.y+429*scale};const point=geometry.worldPoint(screen,world,viewport,{zoom:1,...camera});assert.ok(Math.abs(point.x-846)<1e-8);assert.ok(Math.abs(point.y-429)<1e-8)}});
test('fit centers letterboxing while zoomed camera clamps against logical world',()=>{assert.ok(geometry);assert.deepEqual(geometry.clampCamera({width:1000,height:500},{width:500,height:500},1,999,-999),{x:0,y:125});assert.deepEqual(geometry.clampCamera({width:1000,height:500},{width:500,height:500},2,-999,999),{x:-500,y:0})});
test('rotation preserves viewed world center without editing any token coordinates',()=>{assert.ok(geometry);const before={width:800,height:360},after={width:360,height:800},camera={zoom:3,x:-600,y:-360};const prior=geometry.worldPoint({x:400,y:180},world,before,camera);const reframed=geometry.reframeCamera(world,before,after,camera);const next=geometry.worldPoint({x:180,y:400},world,after,{zoom:3,...reframed});assert.ok(Math.abs(prior.x-next.x)<1e-8);assert.ok(Math.abs(prior.y-next.y)<1e-8)});
test('viewport reframe and repeated fit do not mutate saved scene geometry',()=>{assert.ok(geometry);const scene={canvas:{...world},grid:{size:48},tokens:[{col:12,row:5,size:2}]},before=JSON.stringify(scene);for(let i=0;i<10;i++)geometry.reframeCamera(scene.canvas,{width:1900,height:1050},{width:390,height:800},{zoom:1,x:0,y:0});assert.equal(JSON.stringify(scene),before)});
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const script=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
function source(name){const start=script.indexOf(`      function ${name}(`);assert.ok(start>=0,name);return script.slice(start,script.indexOf('\n      }',start)+8)}
function cameraContext(){const viewport={width:844,height:390},initial=geometry.clampCamera(world,viewport,1,0,0);const c=vm.createContext({WorldGeometry:geometry,Math,state:{cameraZoom:1,cameraX:initial.x,cameraY:initial.y},CAMERA_MIN_ZOOM:1,CAMERA_MAX_ZOOM:4,workspaceLayers:{clientWidth:world.width,clientHeight:world.height},cameraViewport:{clientWidth:viewport.width,clientHeight:viewport.height,getBoundingClientRect:()=>({left:0,top:0,right:844,bottom:390})},scheduleCameraTransform(){},getTouchPairDistance:()=>200});for(const name of ['getWorldDimensions','getCameraScale','clamp','clampCameraPosition','setCameraTransform','cameraViewportPoint','clientToWorkspaceLayer','zoomCameraAtClient','updateTouchCameraGesture'])vm.runInContext(source(name),c);return c}
test('mouse wheel zoom stays anchored to the same world point on a fitted phone viewport',()=>{const c=cameraContext(),before=c.clientToWorkspaceLayer(400,195);assert.equal(c.zoomCameraAtClient(1.5,400,195),true);const after=c.clientToWorkspaceLayer(400,195);assert.ok(Math.abs(before.x-after.x)<1e-8);assert.ok(Math.abs(before.y-after.y)<1e-8);assert.equal(c.state.cameraZoom,1.5)});
test('touch pinch shares the effective scene scale and preserves its world anchor',()=>{const c=cameraContext(),anchor=c.clientToWorkspaceLayer(400,195),candidate={cameraActive:true,cameraAnchor:anchor,startDistance:100,startZoom:1,startCentroid:{x:400,y:195}};c.updateTouchCameraGesture(candidate,{x:400,y:195});const after=c.clientToWorkspaceLayer(400,195);assert.equal(c.state.cameraZoom,2);assert.ok(Math.abs(anchor.x-after.x)<1e-8);assert.ok(Math.abs(anchor.y-after.y)<1e-8)});
test('grid lines remain one screen pixel after scene fit and zoom',()=>{for(const scale of [.2,.75,1,2]){const values={},c=vm.createContext({cameraTransformFrame:1,state:{cameraX:0,cameraY:0},getCameraScale:()=>scale,cameraStage:{style:{}},grid:{style:{setProperty(k,v){values[k]=v}}},renderMovementGuides(){},scheduleTokenStatusPositions(){}});vm.runInContext(source('renderCameraTransform'),c);c.renderCameraTransform();assert.ok(Math.abs(parseFloat(values['--grid-stroke'])*scale-1)<1e-8)}});
test('pinch uses the cached world and viewport geometry instead of forcing layout on each pointer move',()=>{
 const c=cameraContext(),initial=c.clientToWorkspaceLayer(400,195),viewport={width:844,height:390};
 const candidate={cameraActive:true,cameraAnchor:initial,startDistance:100,startZoom:1,startCentroid:{x:400,y:195},cameraMetrics:{left:0,top:0,world,viewport,fit:geometry.fitScale(world,viewport)}};
 c.getCameraScale=()=>{throw Error('unexpected layout read')};c.cameraViewportPoint=()=>{throw Error('unexpected viewport read')};c.clampCameraPosition=()=>{throw Error('unexpected clamping layout read')};
 for(let i=0;i<60;i++){c.getTouchPairDistance=()=>100+i;c.updateTouchCameraGesture(candidate,{x:400,y:195});}
 const scale=geometry.fitScale(world,viewport)*c.state.cameraZoom;
 assert.ok(Math.abs((400-c.state.cameraX)/scale-initial.x)<1e-8);
 assert.ok(Math.abs((195-c.state.cameraY)/scale-initial.y)<1e-8);
});
test('pinch moves only the cached camera transform and restores grid strokes on release',()=>{
 const writes=[],c=vm.createContext({cameraTransformFrame:1,cameraPinchMetrics:{fit:.5},state:{cameraX:-100,cameraY:-60,cameraZoom:2},cameraStage:{style:{}},grid:{style:{setProperty:(k,v)=>writes.push([k,v])}},lightingController:{cameraChanged(){}},getCameraScale:()=>1,renderMovementGuides(){},scheduleTokenStatusPositions(){}});
 vm.runInContext(source('renderCameraTransform'),c);
 for(let i=0;i<60;i++){c.state.cameraZoom=2+i/60;c.renderCameraTransform();}
 assert.equal(writes.length,0);assert.match(c.cameraStage.style.transform,/translate3d/);
 c.cameraPinchMetrics=null;c.renderCameraTransform();assert.deepEqual(writes,[['--grid-stroke','1px']]);
});
test('desktop cached scroll zoom remains anchored without additional layout reads',()=>{
 const c=cameraContext(),viewport={width:844,height:390};
 c.zoomCameraAtClient(1.5,400,195);const anchor=c.clientToWorkspaceLayer(400,195);
 const metrics={left:0,top:0,world,viewport,fit:geometry.fitScale(world,viewport)};
 c.getCameraScale=()=>{throw Error('unexpected scale read')};
 c.cameraViewportPoint=()=>{throw Error('unexpected viewport read')};
 c.clampCameraPosition=()=>{throw Error('unexpected clamping layout read')};
 for(let i=0;i<30;i++)assert.equal(c.zoomCameraAtClient(1.51+i/20,400,195,metrics),true);
 const scale=metrics.fit*c.state.cameraZoom;
 assert.ok(Math.abs((400-c.state.cameraX)/scale-anchor.x)<1e-8);
 assert.ok(Math.abs((195-c.state.cameraY)/scale-anchor.y)<1e-8);
});
test('wheel and middle-button pan reuse the camera artwork until the gesture settles',()=>{
 const listeners=new Map(),timers=new Map(),events=[];let next=0;
 const c=vm.createContext({state:{touchMode:false,isMoving:false,cameraZoom:1,cameraX:0,cameraY:0},cameraPinchMetrics:null,cameraWheelSettleTimer:0,workspaceCard:{addEventListener:(t,fn)=>{(listeners.get(t)||listeners.set(t,[]).get(t)).push(fn)},setPointerCapture(){},hasPointerCapture:()=>false},isCameraGestureTarget:()=>true,blockProjectionSession:null,formationSession:null,lassoSession:null,cameraViewport:{clientHeight:100},cameraViewportPoint:()=>({inside:true}),WheelEvent:{DOM_DELTA_LINE:1,DOM_DELTA_PAGE:2},CAMERA_WHEEL_RATE:.00155,performance:{now:()=>200},debugLog(){},closeTokenActionMenu(){},zoomCameraAtClient:()=>true,setCameraTransform(...a){events.push(['transform',...a])},setTimeout:fn=>{timers.set(++next,fn);return next},clearTimeout:id=>timers.delete(id),beginCameraPinch(candidate){c.cameraPinchMetrics={left:0,top:0,viewport:{width:100,height:100}};candidate.cameraMetrics=c.cameraPinchMetrics;events.push(['start']);},endCameraPinch(){c.cameraPinchMetrics=null;events.push(['stop']);}});
 const start=script.indexOf('      let desktopCameraPan = null;'),end=script.indexOf('      function finishDesktopCameraPan(',start);
 assert.ok(start>=0&&end>start);vm.runInContext(script.slice(start,end),c);
 vm.runInContext(source('finishDesktopCameraPan'),c);
 const fire=(type,patch={})=>{const e={pointerType:'mouse',pointerId:1,button:1,clientX:10,clientY:10,deltaMode:0,deltaY:-10,cancelable:true,preventDefault(){},...patch};for(const fn of listeners.get(type)||[])fn(e);};
 fire('wheel');fire('wheel');assert.equal(events.filter(x=>x[0]==='start').length,1);assert.equal(timers.size,1);
 const wheelTimer=[...timers.values()][0];timers.clear();wheelTimer();assert.equal(events.at(-1)[0],'stop');
 fire('pointerdown');fire('pointermove',{clientX:30});assert.equal(events.at(-1)[0],'transform');assert.ok(events.at(-1)[4]);
 c.finishDesktopCameraPan({pointerId:1,preventDefault(){}},false);assert.equal(events.at(-1)[0],'stop');
});
