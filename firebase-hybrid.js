// Phase 1: RTDB presence, annotations and kicks. The existing Firestore queue
// intentionally remains authoritative until cross-database approvals are implemented.
(function(root){
'use strict';
function wrap(legacy,{sdk,db,uid},tabId){
  let liveState={players:{},demonstrations:{},removed:[]}, queue={pending:[],decisions:[]};
  const rosterListeners=new Set(),demoListeners=new Set(),errors=new Set();
  const report=error=>{for(const listener of errors)listener(error);};
  const combined=()=>({...queue,players:liveState.players,removed:[...new Set([...(queue.removed||[]),...liveState.removed])]});
  const rosterChanged=()=>{for(const listener of rosterListeners)listener(combined());};
  const adapter=root.FirebaseLive.create({sdk,db,uid,tabId,normalize:root.SharedDemonstrations.normalize,onError:report});
  const unwatch=adapter.watch(next=>{liveState=next;rosterChanged();for(const listener of demoListeners)listener(next.demonstrations);});
  let queueStop=null;
  return {...legacy,liveTransport:true,actorId:adapter.actorId,
    setLiveProfile(role,name){adapter.setProfile(role==='master'||(role==='player'&&name)?{role,name}:null);},
    async updatePlayer(actorId,name){if(adapter.kicked)return false;adapter.setProfile(name?{role:'player',name}:null);return true;},
    watchMovementRequests(onChange,onError=()=>{}){
      rosterListeners.add(onChange);
      if(!queueStop)queueStop=legacy.watchMovementRequests(next=>{queue=next;rosterChanged();},onError);
      onChange(combined());
      return()=>{rosterListeners.delete(onChange);if(!rosterListeners.size){queueStop?.();queueStop=null;}};
    },
    watchDemonstrations(onChange,onError=()=>{}){
      demoListeners.add(onChange);errors.add(onError);onChange(liveState.demonstrations);
      return()=>{demoListeners.delete(onChange);errors.delete(onError);};
    },
    async saveDemonstration(_id,value){if(adapter.kicked)throw Error('Sessão encerrada pelo Mestre.');adapter.publish(value);},
    async submitMovementRequests(requests){
      if(adapter.kicked||!adapter.connected)throw Error('Sessão offline ou encerrada.');
      if(requests.some(r=>r.actorId!==adapter.actorId))throw Error('Identidade de sessão inválida.');
      return legacy.submitMovementRequests(requests);
    },
    async removePlayer(actorId,targetTab){
      const player=liveState.players[actorId];
      if(!player||player.tabId!==targetTab)return;
      await adapter.kick(player.owner,targetTab);
      await legacy.removeHybridPlayer(actorId);
    },
    stopLive(){queueStop?.();queueStop=null;unwatch();adapter.stop();rosterListeners.clear();demoListeners.clear();errors.clear();}
  };
}
root.FirebaseHybrid={wrap};
})(globalThis);
