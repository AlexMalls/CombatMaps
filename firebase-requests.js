// RTDB requests are individually keyed by authenticated session. Permanent
// approval receipts in Firestore make retries safe across the two databases.
(function(root){
'use strict';
function create({sdk,db,uid,tabId,finalize,onError=()=>{}}){
  const base='combatmaps/v2',ref=path=>sdk.ref(db,base+'/'+path);
  const listeners=new Set(),validId=id=>typeof id==='string'&&/^move~[a-f0-9-]{36}$/.test(id);
  let requests={},decisions={},closed=false;
  const point=p=>p&&['col','row','size'].every(k=>Number.isInteger(p[k]))&&p.size>0&&p.size<=10&&Math.abs(p.col)<=1e6&&Math.abs(p.row)<=1e6;
  const validPayload=p=>p&&typeof p.sceneId==='string'&&p.sceneId.length<=160&&Number.isFinite(p.gridSize)&&p.gridSize>0&&p.canvas&&Number.isFinite(p.canvas.width)&&Number.isFinite(p.canvas.height)&&Array.isArray(p.moves)&&p.moves.length>0&&p.moves.length<=500&&p.moves.every(m=>m&&typeof m.id==='string'&&point(m.from)&&point(m.to));
  const stableJson=json=>{const p=JSON.parse(json);delete p.createdAt;return JSON.stringify(p);};
  function unpack(data){
    const result=[];
    for(const [owner,tabs] of Object.entries(data||{}))for(const [tab,items] of Object.entries(tabs||{}))for(const [id,record] of Object.entries(items||{})){
      if(!validId(id)||record?.id!==id||record.actorId!==owner+':'+tab)continue;
      try{const payload=JSON.parse(record.json);if(payload.id!==id||!validPayload(payload))continue;result.push({...payload,id,actorId:owner+':'+tab,actorName:record.actorName,owner,tab});}catch{}
    }
    return result.sort((a,b)=>(a.createdAt||0)-(b.createdAt||0)||a.id.localeCompare(b.id));
  }
  function state(){
    const pending=unpack(requests),done=[];
    for(const [owner,tabs] of Object.entries(decisions||{}))for(const [tab,items] of Object.entries(tabs||{}))for(const [id,d] of Object.entries(items||{})){
      if(validId(id)&&d?.id===id&&d.actorId===owner+':'+tab&&['accepted','rejected'].includes(d.status))done.push(d);
    }
    return {pending,decisions:done.sort((a,b)=>(a.decidedAt||0)-(b.decidedAt||0)||a.id.localeCompare(b.id))};
  }
  function emit(){if(!closed){const s=state();for(const cb of listeners)cb(s);}}
  const stops=[sdk.onValue(ref('requests'),s=>{requests=s.val()||{};emit();},onError),sdk.onValue(ref('decisions'),s=>{decisions=s.val()||{};emit();},onError)];
  async function submit(items){
    for(const r of items){
      if(!validId(r.id)||r.actorId!==uid+':'+tabId||!r.actorName||r.actorName.length>32||!validPayload(r))throw Error('Pedido de movimento inválido.');
      const json=JSON.stringify(r);
      if(new TextEncoder().encode(json).length>120000)throw Error('Pedido grande demais.');
      const path=uid+'/'+tabId+'/'+r.id,record={id:r.id,actorId:r.actorId,actorName:r.actorName,json};
      if(decisions[uid]?.[tabId]?.[r.id])continue;
      try{
        const result=await sdk.runTransaction(ref('requests/'+path),old=>old?undefined:record,{applyLocally:false});
        if(!result.committed){const old=result.snapshot.val();if(!old||stableJson(old.json)!==stableJson(json))throw Error('Pedido já existe com conteúdo diferente.');}
      }catch(error){
        // A lost acknowledgement may mean the master has already decided.
        const known=await sdk.get(ref('decisions/'+path));
        if(!known.exists())throw error;
      }
    }
    return state();
  }
  async function decideItems(items,accept){
    if(!items.length)return;
    if(items.length>100)throw Error('Avalie no máximo 100 pedidos por vez.');
    // The Firestore transaction returns existing receipts on retries. Never
    // announce an accepted movement until its permanent coordinates commit.
    const results=await finalize(items.map(({owner,tab,...r})=>r),accept);
    const receipts=new Map(results.map(r=>[r.id,r]));
    const patch={};
    for(const item of items){
      const result=receipts.get(item.id);
      if(!result||result.actorId!==item.actorId)throw Error('Resultado de aprovação incompleto.');
      const path=item.owner+'/'+item.tab+'/'+item.id;
      patch['requests/'+path]=null;
      patch['decisions/'+path]={...result,decidedAt:sdk.serverTimestamp()};
    }
    // Opportunistic cleanup only while deciding; no periodic network writes.
    const cutoff=Date.now()-24*60*60*1000;
    for(const [owner,tabs] of Object.entries(decisions))for(const [tab,items] of Object.entries(tabs||{}))for(const [id,d] of Object.entries(items||{})){
      const path='decisions/'+owner+'/'+tab+'/'+id;
      if(Number.isFinite(d.decidedAt)&&d.decidedAt<cutoff&&!(path in patch))patch[path]=null;
    }
    await sdk.update(sdk.ref(db,base),patch);
  }
  return {
    watch(cb){listeners.add(cb);cb(state());return()=>listeners.delete(cb);},
    submit,
    decide(ids,accept){const wanted=new Set(ids);return decideItems(state().pending.filter(r=>wanted.has(r.id)),accept);},
    async rejectSession(owner,tab){
      const snap=await sdk.get(ref('requests/'+owner+'/'+tab));
      return decideItems(unpack({[owner]:{[tab]:snap.val()||{}}}),false);
    },
    stop(){closed=true;stops.forEach(stop=>stop());listeners.clear();}
  };
}
const api={create};if(typeof module==='object')module.exports=api;else root.FirebaseRequests=api;
})(globalThis);
