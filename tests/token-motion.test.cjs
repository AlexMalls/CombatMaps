const {test}=require('node:test'),assert=require('node:assert/strict'),Motion=require('../token-motion.js');
function token(){
 const animations=[],writes=[];
 const t={isConnected:true,style:new Proxy({},{set(o,k,v){writes.push([k,v]);o[k]=v;return true}}),animations,writes,animate(frames,options){const a={frames,options,currentTime:0,playState:'running',cancel(){this.playState='idle'}};animations.push(a);return a;}};
 return t;
}
const rect=(left,top)=>({left,top,width:48,height:48});
test('moving a token commits destination once and animates its transform from the previous visual point',()=>{
 const t=token();let finished=0;const motion=Motion.create({reduced:()=>false,onFinish:()=>finished++});
 motion.set(t,rect(100,80));t.writes.length=0;
 motion.set(t,rect(340,176),true);
 assert.deepEqual(t.writes,[['left','340px'],['top','176px']]);
 const a=t.animations[0];assert.match(a.frames[0].transform,/translate3d\(-240px,-96px,0\)/);assert.equal(a.options.duration,600);
 assert.deepEqual(motion.visual(t),rect(100,80));a.currentTime=300;
 const midway=motion.visual(t);assert.ok(Math.abs(midway.left-220)<.05&&Math.abs(midway.top-128)<.05);
 assert.equal(motion.set(t,rect(340,176),true),false);assert.equal(t.animations.length,1);
 a.currentTime=600;a.playState='finished';a.onfinish();assert.deepEqual(motion.visual(t),rect(340,176));assert.equal(motion.active(t),false);assert.equal(finished,1);
});
test('a new remote destination continues from the in-flight transform, without jumping or layout reads',()=>{
 const t=token(),motion=Motion.create({reduced:()=>false});motion.set(t,rect(0,0));motion.set(t,rect(240,0),true);const a=t.animations[0];a.currentTime=200;
 const point=motion.visual(t);motion.set(t,rect(480,48),true);assert.equal(a.playState,'idle');assert.deepEqual(motion.visual(t),point);assert.equal(t.animations.length,2);
 a.onfinish();assert.equal(motion.active(t),true);
 const next=t.animations[1];next.currentTime=600;next.onfinish();assert.deepEqual(motion.visual(t),rect(480,48));
});
test('reduced motion, new tokens and grid resizing do not start transforms',()=>{
 const t=token(),motion=Motion.create({reduced:()=>true});motion.set(t,rect(0,0),true);motion.set(t,rect(48,48),true);assert.equal(t.animations.length,0);
 const m=Motion.create({reduced:()=>false});m.set(t,rect(0,0));m.set(t,{left:80,top:100,width:60,height:60},true);assert.equal(t.animations.length,0);
});
test('actual remote reconciliation routes position-only snapshots to the changed token instead of a scene rebuild',()=>{
 const vm=require('node:vm'),fs=require('node:fs'),RealtimeProject=require('../realtime-project.js');
 const source=fs.readFileSync(require.resolve('../index.html'),'utf8');
 const start=source.indexOf('      function applyRealtimeProject(input)'),end=source.indexOf('\n      let demonstrationChannel',start);
 const before={version:1,types:[],statuses:[],maps:[],activeSceneId:'s',settings:{},scenes:[{id:'s',grid:{size:48},tokens:[{id:'a',col:0,row:0,size:1,life:10},{id:'b',col:4,row:0,size:1,life:10}]}]};
 const next=structuredClone(before);next.scenes[0].tokens[0].row=5;
 const a={isConnected:true,dataset:{gridCol:'0',gridRow:'0'}},b={isConnected:true,dataset:{gridCol:'4',gridRow:'0'}},animated=[],updated=[];
 const c=vm.createContext({ProjectStore:{validateProject:x=>x},snapshotProject:()=>before,RealtimeProject,tokens:[a,b],input:next,getTokenInfo:t=>({id:t===a?'a':'b',life:10}),animateRemoteMovement:t=>animated.push(t),updateTokenGeometry:t=>updated.push(t),clearAllGridPoints(){},clearMovementHistory(){},updateTokenSelectionNumbers(){},commandBar:{refresh(){}},lightingController:{schedule(){}}});
 vm.runInContext(source.slice(start,end)+'\napplyRealtimeProject(input);',c);
 assert.deepEqual(animated,[a]);assert.deepEqual(updated,[a]);assert.equal(a.dataset.gridRow,'5');assert.equal(b.dataset.gridRow,'0');
});
