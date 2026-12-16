// Staging adapter: ephemeral Firebase RTDB transport. No heartbeat or global document writes.
(function(root){
'use strict';
const SYNC_INTERVAL_MS=30, MAX_PENDING=4;
function createLive({sdk,db,uid,tabId,normalize,onError=()=>{},clock=Date.now,setTimer=setTimeout,clearTimer=clearTimeout}){
  const base='combatmaps/v2', ref=path=>sdk.ref(db,path);
  const live=ref(base+'/live'), removed=ref(base+'/removed');
  const listeners=new Set(), actorId=uid+':'+tabId;
  let profile=null,annotation=null,remote={},kicks={},connection=null,sent=null,online=false,closed=false,epoch=0,last=-Infinity,timer=null,pending=0,resync=false,previous=null,retryAt=0,failures=0,blocked=false;
  const clone=v=>v==null?null:JSON.parse(JSON.stringify(v));
  const equal=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null);
  function encode(value){
    if(!value)return null;
    const {cells,moves,actorId,actorName,...rest}=normalize(value)||{};
    if(!rest.sceneId)return null;
    return {...rest,cells:Object.fromEntries((cells||[]).map(([x,y])=>[x+','+y,true])),moves:Object.fromEntries((moves||[]).map((m,i)=>{const key='m'+encodeURIComponent(m.id).replace(/\./g,'%2E');return [key.length<=700?key:'i'+i,m];}))};
  }
  function decode(value,p){
    if(!value)return null;
    return normalize({...value,actorId:p.role==='player'?p.uid+':'+p.tabId:undefined,actorName:p.role==='master'?'Mestre':p.name,cells:Object.keys(value.cells||{}).map(k=>k.split(',').map(Number)),moves:Array.isArray(value.moves)?value.moves:Object.values(value.moves||{})});
  }
  function delta(before,after,path='',out={}){
    if(equal(before,after))return out;
    const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
    if(object(before)&&object(after)){
      for(const key of new Set([...Object.keys(before),...Object.keys(after)]))delta(before[key],after[key],path?path+'/'+key:key,out);
    }else out[path]=after??null;
    return out;
  }
  function state(){
    const players={},demonstrations={},removedActors=[];
    for(const [owner,tabs] of Object.entries(remote||{}))for(const entry of Object.values(tabs||{})){
      const p=entry?.profile;
      if(!p||kicks[owner]?.[p.tabId])continue;
      if(p.role==='player'){
        players[owner+':'+p.tabId]={name:p.name,tabId:p.tabId,owner,expiresAt:Number.MAX_SAFE_INTEGER,connected:true};
      }
      try{const a=decode(entry.annotation,{...p,uid:owner});if(a)demonstrations[p.tabId]={...a,expiresAt:Number.MAX_SAFE_INTEGER,connected:true};}catch(error){onError(error);}
    }
    for(const [id,tabs] of Object.entries(kicks||{}))if(id===uid&&tabs?.[tabId])removedActors.push(actorId);
    return {players,demonstrations,removed:removedActors,kicked:!!kicks[uid]?.[tabId]};
  }
  function notify(){const s=state();for(const listener of listeners)listener(s);}
  function schedule(){
    if(closed||!online||!connection||pending>=MAX_PENDING||(resync&&pending>0)||timer!==null||blocked||kicks[uid]?.[tabId])return;
    const desired=profile?{profile,annotation}:null;
    if(!resync&&equal(sent,desired))return;
    timer=setTimer(()=>{timer=null;void flush();},Math.max(0,SYNC_INTERVAL_MS-(clock()-last),retryAt-clock()));
  }
  async function flush(){
    if(closed||!online||!connection||pending>=MAX_PENDING||(resync&&pending>0)||kicks[uid]?.[tabId])return;
    const target=connection,version=epoch,desired=profile?clone({profile,annotation}):null;
    if(!resync&&equal(sent,desired))return;
    // RTDB orders writes per connection. Diff against queued state, not the last ACK.
    // After a failure, drain outstanding writes before replacing this session only.
    const before=resync?null:sent;
    sent=desired;resync=false;pending++;last=clock();
    try{
      if(!desired)await sdk.remove(target);
      else if(!before)await sdk.set(target,desired);
      else{const changes=delta(before,desired);if(Object.keys(changes).length)await sdk.update(target,changes);}
      if(version===epoch&&connection===target&&!resync){failures=0;retryAt=0;onError(null);}
    }catch(error){if(version===epoch){resync=true;failures++;blocked=String(error.code||'').toLowerCase().includes('permission_denied')||String(error.code||'').toLowerCase().includes('permission-denied');retryAt=clock()+Math.min(30000,1000*2**failures);onError(error);}}
    finally{if(version===epoch){pending--;schedule();}}
  }
  async function handleConnection(connected){
    const version=++epoch;
    online=false;
    if(timer!==null){clearTimer(timer);timer=null;}
    if(connection)previous=connection;
    connection=null;sent=null;pending=0;resync=false;
    if(!connected||closed)return;
    try{
      const target=sdk.push(ref(base+'/live/'+uid));
      await sdk.onDisconnect(target).remove();
      if(version!==epoch||closed)return;
      if(previous){await sdk.remove(previous);previous=null;}
      if(version!==epoch||closed)return;
      connection=target;online=true;last=-Infinity;blocked=false;retryAt=0;failures=0;schedule();
    }catch(error){onError(error);}
  }
  const stops=[
    sdk.onValue(live,s=>{remote=s.val()||{};notify();},onError),
    sdk.onValue(removed,s=>{kicks=s.val()||{};notify();schedule();},onError),
    sdk.onValue(ref('.info/connected'),s=>{void handleConnection(s.val()===true);},onError)
  ];
  return {
    actorId,
    watch(listener){listeners.add(listener);listener(state());return()=>listeners.delete(listener);},
    setProfile(value){
      if(value&&(!['master','player'].includes(value.role)||(value.role==='player'&&(!value.name||value.name.length>32))))throw Error('Perfil inválido.');
      const next=value?{role:value.role,name:value.role==='master'?'Mestre':value.name,tabId}:null;
      if(!equal(next,profile)){annotation=null;profile=next;blocked=false;retryAt=0;}schedule();
    },
    publish(value){annotation=encode(value);schedule();},
    async kick(owner,targetTab){
      const patch={['removed/'+owner+'/'+targetTab]:true};
      for(const [key,entry] of Object.entries(remote[owner]||{}))if(entry.profile?.tabId===targetTab)patch['live/'+owner+'/'+key]=null;
      await sdk.update(ref(base),patch);
    },
    stop(){closed=true;epoch++;if(timer!==null)clearTimer(timer);stops.forEach(stop=>stop());listeners.clear();if(connection&&online)sdk.remove(connection).catch(onError);},
    get connected(){return online;},
    get kicked(){return !!kicks[uid]?.[tabId];},
  };
}
const api={create:createLive,SYNC_INTERVAL_MS};if(typeof module==='object')module.exports=api;else root.FirebaseLive=api;
})(globalThis);
