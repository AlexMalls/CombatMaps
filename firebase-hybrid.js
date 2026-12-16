// RTDB presence, annotations, kicks and pending movement requests.
// Firestore remains authoritative for the permanent project and approval receipts.
(function(root){
'use strict';
function wrap(legacy,{sdk,db,uid},tabId){
  let liveState={players:{},demonstrations:{},removed:[]}, queue={pending:[],decisions:[]};
  const rosterListeners=new Set(),demoListeners=new Set(),errors=new Set(),queueErrors=new Set();
  const report=error=>{for(const listener of errors)listener(error);if(error)for(const listener of queueErrors)listener(error);};
  const combined=()=>({...queue,players:liveState.players,removed:[...new Set([...(queue.removed||[]),...liveState.removed])]});
  const rosterChanged=()=>{for(const listener of rosterListeners)listener(combined());};
  const adapter=root.FirebaseLive.create({sdk,db,uid,tabId,normalize:root.SharedDemonstrations.normalize,onError:report});
  const unwatch=adapter.watch(next=>{liveState=next;rosterChanged();for(const listener of demoListeners)listener(next.demonstrations);});
  const requestTransport=root.FirebaseRequests.create({sdk,db,uid,tabId,finalize:(items,accept)=>legacy.finalizeHybridRequests(items,accept),onError:report});
  const stopQueue=requestTransport.watch(next=>{queue=next;rosterChanged();});
  let authorized=false,stopPermission=null;
  return {...legacy,liveTransport:true,actorId:adapter.actorId,
    watchMasterPermission(callback){
      stopPermission?.();
      stopPermission=sdk.onValue(sdk.ref(db,'combatmaps/v2/masters/'+uid),snap=>{
        authorized=snap.val()===true;
        callback(authorized,uid);
      },error=>{authorized=false;callback(false,uid,error);});
    },
    setLiveProfile(role,name){
      if(role==='master'&&!authorized){adapter.setProfile(null);return;}
      adapter.setProfile(role==='master'||(role==='player'&&name)?{role,name}:null);},
    async updatePlayer(actorId,name){if(adapter.kicked)return false;adapter.setProfile(name?{role:'player',name}:null);return true;},
    watchMovementRequests(onChange,onError=()=>{}){
      rosterListeners.add(onChange);
      queueErrors.add(onError);onChange(combined());
      return()=>{rosterListeners.delete(onChange);queueErrors.delete(onError);};
    },
    watchDemonstrations(onChange,onError=()=>{}){
      demoListeners.add(onChange);errors.add(onError);onChange(liveState.demonstrations);
      return()=>{demoListeners.delete(onChange);errors.delete(onError);};
    },
    async saveDemonstration(_id,value){if(adapter.kicked)throw Error('Sessão encerrada pelo Mestre.');adapter.publish(value);},
    async submitMovementRequests(requests){
      if(adapter.kicked||!adapter.connected)throw Error('Sessão offline ou encerrada.');
      if(requests.some(r=>r.actorId!==adapter.actorId))throw Error('Identidade de sessão inválida.');
      return requestTransport.submit(requests);
    },
    async decideMovementRequests(ids,accept){
      if(!authorized)throw Error('Mestre não autorizado neste navegador.');
      return requestTransport.decide(ids,accept);},
    async removePlayer(actorId,targetTab){
      if(!authorized)throw Error("Mestre não autorizado neste navegador.");
      const player=liveState.players[actorId];
      if(!player||player.tabId!==targetTab)return;
      await adapter.kick(player.owner,targetTab);
      await requestTransport.rejectSession(player.owner,targetTab);
    },
    stopLive(){stopPermission?.();stopQueue();requestTransport.stop();unwatch();adapter.stop();rosterListeners.clear();demoListeners.clear();errors.clear();queueErrors.clear();}
  };
}
root.FirebaseHybrid={wrap};
})(globalThis);
