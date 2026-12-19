(function(root){
 'use strict';
 const absent=Symbol('absent');
 function canonical(value){if(Array.isArray(value)){const items=value.map(canonical);if(items.every(item=>item&&typeof item==='object'&&typeof item.id==='string'))items.sort((a,b)=>a.id.localeCompare(b.id));return items;}if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().filter(key=>value[key]!==undefined).map(key=>[key,canonical(value[key])]));return value;}
 function shared(project){const p=JSON.parse(JSON.stringify(project));p.settings=Object.fromEntries((p.activeSceneId?['tokenTrace']:['absolute','distance','size','tokenTrace']).filter(key=>key in p.settings).map(key=>[key,p.settings[key]]));for(const scene of [...p.scenes,...p.maps])if(scene.grid){delete scene.grid.visible;delete scene.grid.opacity;}return canonical(p);}
 function equal(a,b){return a===b||(a!==absent&&b!==absent&&JSON.stringify(canonical(a))===JSON.stringify(canonical(b)));}
 function merge(base,local,remote){
  function combine(b,l,r){
   if(equal(l,b))return r;
   if(equal(r,b))return l;
   if(l===absent||r===absent)return absent; // A deletion wins over an older edit.
   if(Array.isArray(l)&&Array.isArray(r)&&Array.isArray(b)&&[...b,...l,...r].every(x=>x&&typeof x==='object'&&typeof x.id==='string')){
    const index=list=>new Map(list.map(x=>[x.id,x])),bi=index(b),li=index(l),ri=index(r),ids=[...new Set([...r,...l].map(x=>x.id))];
    return ids.map(id=>combine(bi.get(id)??absent,li.get(id)??absent,ri.get(id)??absent)).filter(x=>x!==absent);
   }
   if(l&&r&&typeof l==='object'&&typeof r==='object'&&!Array.isArray(l)&&!Array.isArray(r)){
    const before=b&&b!==absent&&typeof b==='object'?b:{},result={};
    for(const key of new Set([...Object.keys(before),...Object.keys(l),...Object.keys(r)])){const value=combine(key in before?before[key]:absent,key in l?l[key]:absent,key in r?r[key]:absent);if(value!==absent)result[key]=value;}return result;
   }
   return l;
  }
  const merged=combine(shared(base),shared(local),shared(remote));
  // A type removed from the catalog wins even against an instance that
  // another client spawned concurrently. Keep reference integrity on save.
  const remainingTypes=new Set(merged.types.map(t=>t.id)),deletedTypes=new Set(base.types.filter(t=>!remainingTypes.has(t.id)).map(t=>t.id));
  if(deletedTypes.size)for(const scene of [...merged.scenes,...merged.maps])if(scene.tokens)scene.tokens=scene.tokens.filter(t=>!deletedTypes.has(t.typeId));
  // A simultaneous scene switch must not leave the active ID pointing to
  // a removed scene.
  if(merged.activeSceneId!==null&&!merged.scenes.some(s=>s.id===merged.activeSceneId)&&base.scenes.some(s=>s.id===merged.activeSceneId))merged.activeSceneId=merged.scenes[0]?.id??null;
  return shared(merged);
 }
 // Detect a pure position update in the visible scene. All other changes must
 // use the normal reconciliation (life/death, permissions, lights, grid, etc.).
 function positionChanges(before,incoming){
  const a=shared(before),b=shared(incoming),id=a.activeSceneId;
  if(!id||id!==b.activeSceneId)return null;
  const old=a.scenes.find(s=>s.id===id),next=b.scenes.find(s=>s.id===id);
  if(!old||!next||old.tokens.length!==next.tokens.length)return null;
  const changes=[];
  for(let i=0;i<old.tokens.length;i++){
   const x=old.tokens[i],y=next.tokens[i];if(x.id!==y.id)return null;
   if(x.col!==y.col||x.row!==y.row){changes.push({id:y.id,col:y.col,row:y.row});y.col=x.col;y.row=x.row;}
  }
  return JSON.stringify(a)===JSON.stringify(b)?changes:null;
 }
 function encodePart(text,revision){return JSON.stringify({part:text,revision});}
 function decodePart(text){try{const value=JSON.parse(text);if(typeof value?.part==='string'&&Number.isSafeInteger(value.revision))return {text:value.part,revision:value.revision}}catch{}return {text,revision:0};}
 const api={shared,merge,canonical,positionChanges,encodePart,decodePart};if(typeof module==='object')module.exports=api;else root.RealtimeProject=api;
})(globalThis);
