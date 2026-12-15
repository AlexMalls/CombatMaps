// One shared Firestore project; images stay in GitHub. No persistent browser cache.
(function(root){
 'use strict';
 const codec=root.ProjectStore||(typeof module==='object'?require('./project-store.js'):null);
 const rt=root.RealtimeProject||(typeof module==='object'?require('./realtime-project.js'):null);
 const demonstrations=root.SharedDemonstrations||(typeof module==='object'?require('./shared-demonstrations.js'):null);
 const movements=root.MovementRequests||(typeof module==='object'?require('./movement-requests.js'):null);
 const config={apiKey:'AIzaSyCwQEiGG-6Wk9mYsB6gxkDo42vblwYOhT8',authDomain:'combatmaps-5f734.firebaseapp.com',projectId:'combatmaps-5f734',appId:'1:851486436173:web:b8e5d01344b32137106504'};
 let sdk;
 async function initialize(){
  if(!sdk)sdk=(async()=>{
   const hybrid=root.CombatMapsHybridConfig,enabled=hybrid?.enabled===true;
   if(enabled&&!/^https:\/\/[a-z0-9-]+\.(firebaseio\.com|[a-z0-9-]+\.firebasedatabase\.app)\/?$/.test(hybrid.databaseURL||''))throw Error('Informe a URL exata do Realtime Database de teste.');
   const [app,fire,authSDK,liveSDK]=await Promise.all(['app','firestore',...(enabled?['auth','database']:[])].map(name=>import(`https://www.gstatic.com/firebasejs/12.19.0/firebase-${name}.js`)));
   const selected=enabled&&hybrid.firebaseConfig?hybrid.firebaseConfig:config;
   const instance=app.initializeApp(enabled?{...selected,databaseURL:hybrid.databaseURL}:selected);
   if(!enabled)return {fire,db:fire.initializeFirestore(instance,{localCache:fire.memoryLocalCache()})};
   const auth=authSDK.getAuth(instance);await auth.authStateReady();
   const user=auth.currentUser||(await authSDK.signInAnonymously(auth)).user;
   const db=fire.initializeFirestore(instance,{localCache:fire.memoryLocalCache()});
   console.info('[CombatMaps staging] UID da sessão:',user.uid);
   return {fire,db,live:{sdk:liveSDK,db:liveSDK.getDatabase(instance,hybrid.databaseURL),uid:user.uid}};
  })().catch(error=>{sdk=null;throw error;});
  return sdk;
 }
 function createStore(s){
  let revision=0,parts={},project=null,legacyRevision=0;
  const meta=s.fire.doc(s.db,'projects','main'),part=key=>s.fire.doc(s.db,'projects','main','parts',key);
  async function read(tx,head){const values=await Promise.all((head.keys||[]).map(async key=>{const item=await tx.get(part(key));if(!item.exists())throw Error('Projeto incompleto no banco.');return [key,rt.decodePart(item.data().json).text]}));const plain=Object.fromEntries(values);return {parts:plain,project:codec.validateProject(codec.joinProject(plain)),revision:head.revision};}
  function remember(result){if(result.revision>=revision){parts=result.parts;project=result.project;revision=result.revision;}}
  function writeProject(tx,current,merged,maxParts=400){
     const next=codec.partitionProject(merged),before=current.project?rt.shared(current.project):null;
     if(before){for(const group of ['meta','types','statuses','scenes','maps']){
      const value=p=>group==='meta'?{version:p.version,activeSceneId:p.activeSceneId,settings:p.settings}:p[group];
      if(JSON.stringify(value(before))===JSON.stringify(value(merged))){for(const key of Object.keys(next))if(key.startsWith(group+'~'))delete next[key];for(const [key,text] of Object.entries(current.parts))if(key.startsWith(group+'~'))next[key]=text;}
     }}
     const changed=codec.diffParts(current.parts,next);if(!changed.length)return {...current,project:merged};
     if(changed.length>maxParts)throw Error('Projeto grande demais para uma gravação.');
     const nextRevision=current.revision+1,encoded=new Map(changed.filter(key=>key in next).map(key=>[key,rt.encodePart(next[key],nextRevision)]));
     if([...encoded.values()].reduce((sum,text)=>sum+new TextEncoder().encode(text).length,0)>8000000)throw Error('Alteração excede o limite de gravação.');
     for(const key of changed){if(key in next)tx.set(part(key),{json:encoded.get(key)});else tx.delete(part(key));}
     tx.set(meta,{version:1,revision:nextRevision,keys:Object.keys(next),updatedAt:s.fire.serverTimestamp()});
     return {parts:next,project:merged,revision:nextRevision};
  }
  function writeQueue(tx,ref,state){const json=JSON.stringify(state);if(new TextEncoder().encode(json).length>350000)throw Error("Fila de movimentos grande demais.");tx.set(ref,{json});}
  return {
   enableLive(tabId){return s.live?root.FirebaseHybrid.wrap(this,s.live,tabId):this;},
   async load(){const result=await s.fire.runTransaction(s.db,async tx=>{const head=await tx.get(meta);return head.exists()?read(tx,head.data()):{parts:{},project:null,revision:0}});remember(result);legacyRevision=result.revision;return result.project;},
   watch(onChange,onError=()=>{}){
    let last='';return s.fire.onSnapshot(s.fire.query(s.fire.collection(s.db,'projects','main','parts'),s.fire.where(s.fire.documentId(),'<','~')),{includeMetadataChanges:true},snapshot=>{
     if(snapshot.metadata?.hasPendingWrites||snapshot.metadata?.fromCache)return;
     try{const next={},versions=[];for(const item of snapshot.docs){if(!/^(meta|types|statuses|scenes|maps)~\d+$/.test(item.id))continue;const decoded=rt.decodePart(item.data().json);next[item.id]=decoded.text;versions.push(decoded.revision);}
      if(!Object.keys(next).length){if(last!=='empty'){last='empty';onChange({project:null,revision:0})}return;}
      const nextRevision=Math.max(legacyRevision,...versions),signature=nextRevision+JSON.stringify(next);if(signature===last)return;
      const result={parts:next,project:codec.validateProject(codec.joinProject(next)),revision:nextRevision};remember(result);last=signature;onChange({project:result.project,revision:result.revision});
     }catch(error){onError(error)}
    },onError);
   },
   async save(local,{base=project,replace=false}={}){
    const result=await s.fire.runTransaction(s.db,async tx=>{
     const head=await tx.get(meta),currentRevision=head.exists()?head.data().revision:0;
     const current=currentRevision===revision&&project?{parts,project,revision}:head.exists()?await read(tx,head.data()):{parts:{},project:null,revision:0};
     const empty={version:1,types:[],statuses:[],scenes:[],maps:[],activeSceneId:null,settings:{}};
     const merged=codec.validateProject(replace?rt.shared(local):rt.merge(base||empty,local,current.project||empty));
     return writeProject(tx,current,merged);
    });remember(result);return {project:result.project,revision:result.revision};
   },
   async updatePlayer(actorId,name,tabId,now){
    return s.fire.runTransaction(s.db,async tx=>{
     const ref=part('~movement-requests'),snap=await tx.get(ref);
     const state=snap.exists()?JSON.parse(snap.data().json):{pending:[],decisions:[]};
     if(state.removed?.includes(actorId))return false;
     const players=state.players ||= {};
     for(const [id,p] of Object.entries(players))if(p.expiresAt<=now)delete players[id];
     if(name)players[actorId]={name,tabId,expiresAt:now+120000};
     else if(players[actorId]?.tabId===tabId)delete players[actorId];
     else return true;
     writeQueue(tx,ref,state);
     return true;
    });
   },
   async removePlayer(actorId,tabId){
    return s.fire.runTransaction(s.db,async tx=>{
     const ref=part('~movement-requests'),demo=part('~demonstrations');
     const snap=await tx.get(ref);
     if(!snap.exists())return;
     const state=JSON.parse(snap.data().json);
     if(state.players?.[actorId]?.tabId!==tabId)return;
     const marks=await tx.get(demo);
     const ids=state.pending.filter(r=>r.actorId===actorId).map(r=>r.id);
     const next=movements.decide(state,null,ids,false).state;
     delete next.players[actorId];
     next.removed=[...next.removed,actorId].slice(-500);
     writeQueue(tx,ref,next);
     if(marks.exists()){
      const data=JSON.parse(marks.data().json);
      let changed=false;
      for(const [key,value] of Object.entries(data)){
       if(key===tabId||value.actorId===actorId){delete data[key];changed=true;}
      }
      if(changed)tx.set(demo,{json:JSON.stringify(data)});
     }
    });
   },
   async finalizeHybridRequests(requests,accept){
    if(!requests.length)return [];
    if(requests.length>100||new Set(requests.map(r=>r.id)).size!==requests.length||requests.some(r=>!/^move~[a-f0-9-]{36}$/.test(r.id)||typeof r.actorId!=='string'))throw Error('Pedidos inválidos.');
    const receipt=id=>s.fire.doc(s.db,'projects','main','movementReceipts',id);
    const result=await s.fire.runTransaction(s.db,async tx=>{
     const snapshots=await Promise.all(requests.map(r=>tx.get(receipt(r.id))));
     const existing=new Map(),pending=[];
     requests.forEach((r,i)=>{
      if(!snapshots[i].exists()){pending.push(r);return;}
      const d=snapshots[i].data();
      if(d.actorId!==r.actorId)throw Error('Identidade do pedido divergente.');
      existing.set(r.id,{id:r.id,actorId:r.actorId,status:d.status,reason:d.reason});
     });
     let current={project:null,parts:{},revision:0};
     if(accept&&pending.length){
      const head=await tx.get(meta);
      if(head.exists())current=head.data().revision===revision&&project?{parts,project,revision}:await read(tx,head.data());
     }
     const decision=movements.decide({pending,decisions:[]},current.project,pending.map(r=>r.id),accept);
     const saved=accept&&decision.project?writeProject(tx,current,codec.validateProject(decision.project),Math.min(400,499-pending.length)):null;
     for(const d of decision.state.decisions){
      tx.set(receipt(d.id),{...d,decidedAt:s.fire.serverTimestamp()});
      existing.set(d.id,d);
     }
     return {saved,decisions:requests.map(r=>existing.get(r.id))};
    });
    if(result.saved)remember(result.saved);
    return result.decisions;
   },
   watchMovementRequests(onChange,onError=()=>{}){
    return s.fire.onSnapshot(part('~movement-requests'),{includeMetadataChanges:true},snapshot=>{if(snapshot.metadata?.hasPendingWrites||snapshot.metadata?.fromCache)return;try{onChange(snapshot.exists()?JSON.parse(snapshot.data().json):{pending:[],decisions:[]})}catch(error){onError(error)}},onError);
   },
   async submitMovementRequests(requests){return s.fire.runTransaction(s.db,async tx=>{const ref=part('~movement-requests'),snap=await tx.get(ref),before=snap.exists()?JSON.parse(snap.data().json):{},next=movements.enqueue(before,requests);if(JSON.stringify(before)!==JSON.stringify(next))writeQueue(tx,ref,next);return next;});},
   async decideMovementRequests(ids,accept){
    const result=await s.fire.runTransaction(s.db,async tx=>{
     const ref=part('~movement-requests'),snap=await tx.get(ref),state=snap.exists()?JSON.parse(snap.data().json):{};
     if(!state.pending?.some(r=>ids.includes(r.id)))return null;
     let current={project:null,parts:{},revision:0};
     if(accept){const head=await tx.get(meta);current=head.exists()?(head.data().revision===revision&&project?{parts,project,revision}:await read(tx,head.data())):current;}
     const result=movements.decide(state,current.project,ids,accept);
     // All reads precede all writes, and queue decisions commit with scene changes.
     const saved=accept&&result.project?writeProject(tx,current,codec.validateProject(result.project)):null;
     writeQueue(tx,ref,result.state);return saved;
    });if(result)remember(result);
   },
   watchDemonstrations(onChange,onError=()=>{}){
    return s.fire.onSnapshot(part('~demonstrations'),{includeMetadataChanges:true},snapshot=>{
     if(snapshot.metadata?.hasPendingWrites||snapshot.metadata?.fromCache)return;
     try{onChange(snapshot.exists()?JSON.parse(snapshot.data().json):{})}catch(error){onError(error)}
    },onError);
   },
   async saveDemonstration(id,value,now,roster){
    return s.fire.runTransaction(s.db,async tx=>{const ref=part('~demonstrations'),current=await tx.get(ref);let state={};if(current.exists())state=JSON.parse(current.data().json);const next=demonstrations.merge(state,id,value,now,roster);if(JSON.stringify(next)!==JSON.stringify(state))tx.set(ref,{json:JSON.stringify(next)});});
   },
   getRevision:()=>revision
  };
 }
 // Keep the SDK lazy so the interface can explain connection failures.
 async function connect(){const connection=await initialize();return {store:()=>createStore(connection)}}
 const api={create:connect,createStore};if(typeof module==='object')module.exports=api;else root.FirebaseProject=api;
})(globalThis);
