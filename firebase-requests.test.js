'use strict';
async function testApproval(FirebaseRequests,FirebaseProjectSource,MovementRequests,SharedDemonstrations){
 const assert=(v,msg)=>{if(!v)throw Error(msg);},clone=x=>x==null?null:JSON.parse(JSON.stringify(x));
 const project={version:1,activeSceneId:'scene',settings:{},types:[],statuses:[],maps:[],scenes:[{id:'scene',grid:{size:10},canvas:{width:1000,height:1000},tokens:[{id:'token',life:1,col:0,row:0,size:1}]}]};
 const codec={validateProject:p=>p,partitionProject:p=>({'scenes~0':JSON.stringify(p)}),joinProject:p=>JSON.parse(p['scenes~0']),diffParts:(a,b)=>[...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>a[k]!==b[k])};
 const rt={shared:p=>p,encodePart:(text,revision)=>JSON.stringify({text,revision}),decodePart:JSON.parse};
 const m={exports:{}};new Function('module','require',FirebaseProjectSource)(m,path=>({'./project-store.js':codec,'./realtime-project.js':rt,'./shared-demonstrations.js':SharedDemonstrations,'./movement-requests.js':MovementRequests}[path]));
 const data=new Map([['projects/main',{revision:1,keys:['scenes~0']}],['projects/main/parts/scenes~0',{json:rt.encodePart(JSON.stringify(project),1)}]]);
 const snap=v=>({exists:()=>v!=null,data:()=>clone(v),val:()=>clone(v)});
 let projectWrites=0;
 const fire={doc:(_, ...p)=>p.join('/'),serverTimestamp:()=>123,async runTransaction(_,cb){const ops=[];const out=await cb({get:async path=>snap(data.get(path)),set:(path,v)=>ops.push([path,clone(v)]),delete:path=>ops.push([path,null])});for(const [path,v] of ops){if(path==='projects/main')projectWrites++;if(v===null)data.delete(path);else data.set(path,v);}return out;}};
 const permanent=m.exports.createStore({fire,db:{}});
 const memory={},watchers=[];
 const get=path=>path.split('/').reduce((v,k)=>v?.[k],memory);
 function put(path,val){const keys=path.split('/');let parent=memory;for(const k of keys.slice(0,-1))parent=parent[k]||={};if(val==null)delete parent[keys.at(-1)];else parent[keys.at(-1)]=clone(val);}
 function emit(){for(const w of watchers)w.cb(snap(get(w.path)));}
 let failNext=false,writeCount=0;
 const sdk={ref:(_,path)=>path,serverTimestamp:()=>Date.now(),onValue(path,cb){watchers.push({path,cb});cb(snap(get(path)));return()=>{};},get:async path=>snap(get(path)),async runTransaction(path,cb){const old=get(path),next=cb(clone(old));if(next===undefined)return {committed:false,snapshot:snap(old)};put(path,next);writeCount++;emit();return {committed:true,snapshot:snap(next)};},async update(path,changes){if(failNext){failNext=false;throw Error('simulated RTDB outage after Firestore commit');}for(const [k,v] of Object.entries(changes))put(path+'/'+k,v);writeCount++;emit();}};
 const create=(uid,tabId)=>FirebaseRequests.create({sdk,db:{},uid,tabId,finalize:(items,accept)=>permanent.finalizeHybridRequests(items,accept)});
 const master=create('master','master-tab'),players=Array.from({length:6},(_,i)=>create('p'+i,'tab'+i));
 let queue;master.watch(s=>{queue=s;});
 const requests=players.map((_,i)=>({id:'move~00000000-0000-0000-0000-00000000000'+i,actorId:'p'+i+':tab'+i,actorName:'Player '+i,sceneId:'scene',gridSize:10,canvas:{width:1000,height:1000},createdAt:i,moves:[{id:'token',number:1,from:{col:0,row:0,size:1},to:{col:i+1,row:0,size:1}}]}));
 await Promise.all(players.map((p,i)=>p.submit([requests[i]])));
 assert(queue.pending.length===6,'all six proposals independent');
 const before=writeCount;await players[0].submit([{...requests[0],createdAt:999}]);assert(writeCount===before,'stable retry did not write');
 failNext=true;let failed=false;try{await master.decide([requests[0].id],true);}catch{failed=true;}
 assert(failed&&queue.pending.length===6&&projectWrites===1,'permanent position committed before simulated RTDB failure');
 await master.decide([requests[0].id],true);
 assert(projectWrites===1&&queue.pending.length===5&&queue.decisions[0].status==='accepted','retry used immutable receipt without moving again');
 await master.decide([requests[1].id],true);
 assert(queue.decisions.find(d=>d.id===requests[1].id).status==='rejected'&&projectWrites===1,'stale token origin rejected');
 await master.rejectSession('p2','tab2');
 assert(queue.pending.length===3&&queue.decisions.find(d=>d.id===requests[2].id).status==='rejected','kick rejects outstanding requests');
 return {players:6,independentProposals:6,retryWrites:0,firestoreProjectWrites:projectWrites,simulatedFailureRecovered:true,staleMoveRejected:true,kickPendingRejected:true};
}
testApproval(require('./firebase-requests.js'),require('node:fs').readFileSync(require('node:path').join(__dirname,'firebase-project.js'),'utf8'),require('./movement-requests.js'),require('./shared-demonstrations.js')).then(console.log,error=>{console.error(error);process.exitCode=1;});
