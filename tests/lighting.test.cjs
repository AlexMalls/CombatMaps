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
