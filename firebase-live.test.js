'use strict';
async function runTests(FirebaseLive,SharedDemonstrations){
  const assert=(condition,message)=>{if(!condition)throw Error(message);};
  const interval=FirebaseLive.SYNC_INTERVAL_MS;
  assert(interval===30,'RTDB target interval is 30 ms');
  const db={}, watchers=[], disconnects=new Map(), operations=[], timers=new Map();
  let hold=null;
  let counter=0,now=0,tid=0;
  const clone=v=>v==null?null:JSON.parse(JSON.stringify(v));
  const get=path=>path.split('/').filter(Boolean).reduce((v,k)=>v?.[k],db);
  function put(path,value){
    const keys=path.split('/').filter(Boolean);let target=db;
    for(const key of keys.slice(0,-1))target=target[key]||={};
    if(value==null)delete target[keys.at(-1)];else target[keys.at(-1)]=clone(value);
  }
  function notify(){for(const w of watchers)if(w.path!=='.info/connected')w.callback({val:()=>clone(get(w.path))});}
  function sdkFor(owner){
    const record=(kind,path,value)=>operations.push({owner,kind,path,value:clone(value),at:now});
    return {ref:(_,path)=>path,push:path=>path+'/'+(++counter),onDisconnect:path=>({remove:async()=>{disconnects.set(path,owner);record('onDisconnect',path,null);}}),
      onValue(path,callback){const w={owner,path,callback};watchers.push(w);callback({val:()=>path==='.info/connected'?true:clone(get(path))});return()=>{const i=watchers.indexOf(w);if(i>=0)watchers.splice(i,1);};},
      async set(path,v){record('set',path,v);put(path,v);notify();},
      async update(path,v){record('update',path,v);for(const [k,x] of Object.entries(v))put(path+'/'+k,x);notify();if(hold)await hold;},
      async remove(path){record('remove',path,null);put(path,null);notify();}
    };
  }
  async function settle(){for(let i=0;i<20;i++)await Promise.resolve();}
  async function advance(ms){await settle();now+=ms;for(let round=0;round<20;round++){const ready=[...timers].filter(([,t])=>t.at<=now);if(!ready.length)break;for(const [id,t] of ready){timers.delete(id);t.fn();}await settle();}}
  const errors=[],states={};
  const client=(uid,role)=>{const c=FirebaseLive.create({sdk:sdkFor(uid),db,uid,tabId:'tab-'+uid,normalize:SharedDemonstrations.normalize,onError:e=>{if(e)errors.push(e);},clock:()=>now,setTimer:(fn,ms)=>{timers.set(++tid,{fn,at:now+ms});return tid;},clearTimer:id=>timers.delete(id)});c.watch(s=>{states[uid]=s;});c.setProfile({role,name:uid});return c;};
  const master=client('master','master'),players=Array.from({length:6},(_,i)=>client('p'+i,'player'));
  await advance(0);
  assert(Object.keys(states.master.players).length===6,'six players present');
  assert(operations.filter(x=>x.kind==='onDisconnect').length===7,'one disconnect hook per connection');
  const base={sceneId:'scene',cells:[[0,0]],moves:[],ruler:null,preview:null};
  players.forEach((p,i)=>p.publish({...base,cells:[[i,0]]}));master.publish(base);await advance(interval);
  assert(Object.keys(states.master.demonstrations).length===7,'six concurrent annotations');
  const before=operations.length;
  for(let i=0;i<Math.ceil(120000/interval);i++){players.forEach((p,j)=>p.publish({...base,cells:[[j,0]]}));master.publish(base);await advance(interval);}
  assert(operations.length===before,'stationary annotations caused zero operations');
  players[0].publish({...base,cells:[[0,0],[1,0]]});players[0].publish({...base,cells:[[0,0],[2,0]]});await advance(interval);
  const change=operations.at(-1);
  assert(change.kind==='update'&&Object.keys(change.value).length===1&&change.value['annotation/cells/2,0']===true,'coalesced one-cell delta');
  const lastWrite=operations.length;
  players[0].publish({...base,cells:[[0,0],[3,0]]});await advance(10);
  assert(operations.length===lastWrite,'no write before 30 ms');
  players[0].publish({...base,cells:[[0,0],[4,0]]});await advance(interval-11);
  assert(operations.length===lastWrite,'no write at 29 ms');
  await advance(1);
  assert(operations.length===lastWrite+1,'one write at 30 ms');
  assert(operations.at(-1).at-change.at===interval,'precise throttle');
  assert(operations.at(-1).value['annotation/cells/4,0']===true&&!('annotation/cells/3,0' in operations.at(-1).value),'coalesced latest frame');
  let release;
  hold=new Promise(resolve=>{release=resolve;});
  const queued=operations.length;
  for(let x=5;x<=10;x++){
    players[0].publish({...base,cells:[[0,0],[x,0]]});await advance(interval);
  }
  assert(operations.length===queued+4,'bound writes while acknowledgements are delayed');
  hold=null;release();await advance(0);
  assert(operations.length===queued+5&&operations.at(-1).value['annotation/cells/10,0'],'flush newest position after backlog');
  const disconnect=(uid)=>{for(const w of watchers)if(w.owner===uid&&w.path==='.info/connected')w.callback({val:()=>false});for(const [path,owner] of [...disconnects])if(owner===uid){put(path,null);disconnects.delete(path);}notify();};
  disconnect('p1');await advance(0);
  assert(!states.master.players['p1:tab-p1']&&!states.master.demonstrations['tab-p1'],'disconnect clears presence and annotation');
  for(const w of watchers)if(w.owner==='p1'&&w.path==='.info/connected')w.callback({val:()=>true});
  await advance(0);assert(states.master.players['p1:tab-p1']&&states.master.demonstrations['tab-p1'],'reconnect republishes latest state');
  await master.kick('p2','tab-p2');await advance(0);
  assert(!states.master.players['p2:tab-p2']&&states.p2.kicked,'kick propagates');
  const kickedCount=operations.length;players[2].publish({...base,cells:[[99,99]]});await advance(interval);
  assert(operations.length===kickedCount,'kicked client no longer publishes');
  assert(!errors.length,'no adapter errors');
  return {clients:7,players:6,intervalMs:interval,stationaryTicks:Math.ceil(120000/interval),stationaryWrites:0,throttleVerified:true,cellDelta:change.value,disconnect:true,reconnect:true,kick:true,operations:operations.length};
}
runTests(require('./firebase-live.js'),require('./shared-demonstrations.js')).then(console.log,error=>{console.error(error);process.exitCode=1;});
