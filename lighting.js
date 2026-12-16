// Radial illumination, stage one: additive light only, no ambient darkness or cast shadows.
(function(root){
'use strict';
const MAX_LIGHTS=128,MAX_RADIUS=100;
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
function validate(l){
 if(!l||typeof l.id!=='string'||!l.id||l.id.length>160||/[\\/]/.test(l.id)||['__proto__','constructor','prototype'].includes(l.id)||l.type!=='radial'||typeof l.name!=='string'||!l.name.trim()||l.name.length>64||!Number.isFinite(l.x)||!Number.isFinite(l.y)||Math.abs(l.x)>1e9||Math.abs(l.y)>1e9||!/^#[0-9a-f]{6}$/i.test(l.color)||!Number.isInteger(l.intensity)||l.intensity<0||l.intensity>100||!Number.isInteger(l.radius)||l.radius<1||l.radius>MAX_RADIUS||typeof l.enabled!=='boolean'||typeof l.illuminateScene!=='boolean')throw Error('Iluminação radial inválida.');
 return {id:l.id,type:'radial',name:l.name,x:l.x,y:l.y,color:l.color.toLowerCase(),intensity:l.intensity,radius:l.radius,enabled:l.enabled,illuminateScene:l.illuminateScene};
}
function validateList(list){if(!Array.isArray(list)||list.length>MAX_LIGHTS)throw Error('Limite de fontes de luz por cena excedido.');const seen=new Set();return list.map(l=>{const clean=validate(l);if(seen.has(clean.id))throw Error('ID de iluminação duplicado.');seen.add(clean.id);return clean;});}
function prepare(lights,cell){return lights.filter(l=>l.enabled&&l.intensity>0).map(l=>({...l,reach:l.radius*cell,power:l.intensity/100,r:parseInt(l.color.slice(1,3),16),g:parseInt(l.color.slice(3,5),16),b:parseInt(l.color.slice(5,7),16)}));}
function sample(lights,x,y){
 let total=0,r=0,g=0,b=0;
 for(const l of lights){const dx=x-l.x,dy=y-l.y;if(Math.abs(dx)>=l.reach||Math.abs(dy)>=l.reach)continue;const distance=Math.hypot(dx,dy);if(distance>=l.reach)continue;const t=1-distance/l.reach,w=l.power*t*t*(3-2*t);total+=w;r+=l.r*w;g+=l.g*w;b+=l.b*w;}
 if(total<.002)return null;
 return {color:'rgb('+Math.round(r/total)+','+Math.round(g/total)+','+Math.round(b/total)+')',opacity:Math.min(.72,total*.52),brightness:1+Math.min(1,total)*.55};
}
// Serial dock handoff, including rapid reversals. No simultaneous opening.
function createDockSwitch({isOpen,apply,allowed,now=()=>performance.now(),delay=()=>370,setTimer=setTimeout,clearTimer=clearTimeout}){
 let wanted=null,timer=null,closedUntil={tokens:0,lights:0};
 const cancel=()=>{if(timer!==null)clearTimer(timer);timer=null;};
 function shut(kind,opts){if(isOpen(kind)){apply(kind,false,opts);closedUntil[kind]=now()+delay();}}
 function request(kind,open,opts={}){
  if(!open){if(wanted===kind){cancel();wanted=null;}shut(kind,opts);return;}
  cancel();wanted=kind;if(!allowed()){wanted=null;return;}
  const other=kind==='lights'?'tokens':'lights';shut(other,{});
  const finish=()=>{timer=null;if(wanted!==kind||!allowed())return;apply(kind,true,opts);};
  const wait=Math.max(0,closedUntil[other]-now());
  if(wait>0)timer=setTimer(finish,wait);else finish();
 }
 function reset(){cancel();wanted=null;shut('tokens',{});shut('lights',{});}
 return {request,reset,requested:kind=>wanted===kind||isOpen(kind)};
}
function create(o){
 const {dock,tool,list,palette,editor,markers,background,workspace,viewport}=o;
 const by=id=>editor.querySelector('#'+id),color=by('light-color'),intensity=by('light-intensity'),intensityNumber=by('light-intensity-number'),radius=by('light-radius'),radiusNumber=by('light-radius-number'),enabled=by('light-enabled'),illuminateScene=by('light-scene'),title=by('light-name');
 let applyingDock=false,selected=null,sceneId=null,drag=null,paletteDrag=null,suppressClick=false,frame=0,motionFrame=false,lightingKey='',markerKey='',listKey='',activeLights=[],lit=new Set(),lastMotion=0,loading=false;
 const canEdit=()=>!loading&&o.canEdit(),getScene=()=>o.getScene(),lights=()=>getScene()?.lights||[];
 const current=()=>lights().find(l=>l.id===selected);
 const markerNodes=new Map(),tokenCache=new WeakMap();
 function closeEditor(){selected=null;editor.hidden=true;editor.inert=true;}
 function showDock(open){
  dock.dataset.open=String(open);dock.inert=!open;tool.setAttribute('aria-expanded',String(open));tool.setAttribute('aria-pressed',String(open));
  if(!open){drag=null;paletteDrag=null;closeEditor();}
  markerKey='';listKey='';schedule();
 }
 const dockSwitch=createDockSwitch({isOpen:k=>k==='tokens'?o.tokenOpen():dock.dataset.open==='true',apply:(k,v,opts)=>{applyingDock=true;try{if(k==='tokens')o.setTokenOpen(v,opts);else {if(v)o.closeSceneDock();showDock(v);}}finally{applyingDock=false;}},allowed:canEdit,delay:()=>root.matchMedia?.('(prefers-reduced-motion: reduce)').matches?0:370});
 function setRole(){tool.hidden=!o.canEdit();tool.inert=!o.canEdit();if(!o.canEdit()){dockSwitch.reset();closeEditor();}markerKey='';schedule();}
 function setLoading(value){loading=value;tool.disabled=value;if(value){dockSwitch.reset();closeEditor();}schedule();}
 function refreshEditor(){
  const l=current();if(!l||!canEdit()){closeEditor();return;}
  title.textContent=l.name;color.value=l.color;intensity.value=intensityNumber.value=String(l.intensity);radius.value=radiusNumber.value=String(l.radius);enabled.checked=l.enabled;illuminateScene.checked=l.illuminateScene;
 }
 function positionEditor(){
  const l=current();if(!l||editor.hidden)return;
  const p=o.toClient(l.x,l.y),rect=o.editorBounds(),w=editor.offsetWidth||240,h=editor.offsetHeight||280;
  let x=p.x-rect.left+24,y=p.y-rect.top-h/2;
  if(x+w>rect.width-12)x=p.x-rect.left-w-24;
  editor.style.left=clamp(x,8,Math.max(8,rect.width-w-8))+'px';
  editor.style.top=clamp(y,8,Math.max(8,rect.height-h-8))+'px';
 }
 function openEditor(id){if(!canEdit()||!lights().some(l=>l.id===id))return;selected=id;editor.hidden=false;editor.inert=false;refreshEditor();positionEditor();markerKey='';listKey='';schedule();}
 function mutate(patch){if(!canEdit())return;const l=current();if(!l)return;Object.assign(l,patch);schedule();}
 function add(point){
  if(!canEdit()||o.isMoving())return;let scene=getScene();if((scene?.lights||[]).length>=MAX_LIGHTS)return;
  if(!scene){o.ensureScene();scene=getScene();}if(!scene)return;
  scene.lights??=[];let n=1;const names=new Set(scene.lights.map(l=>l.name));while(names.has('Radial '+n))n++;
  const world=o.world(),p=point||{x:world.width/2,y:world.height/2};
  const l=validate({id:'light~'+crypto.randomUUID(),type:'radial',name:'Radial '+n,x:Math.round(clamp(p.x,0,world.width)*10)/10,y:Math.round(clamp(p.y,0,world.height)*10)/10,color:'#ffcf89',intensity:70,radius:6,enabled:true,illuminateScene:false});
  scene.lights.push(l);openEditor(l.id);schedule();
 }
 function move(id,p){if(!canEdit()||o.isMoving())return;const l=lights().find(l=>l.id===id);if(!l)return;const world=o.world();l.x=Math.round(clamp(p.x,0,world.width)*10)/10;l.y=Math.round(clamp(p.y,0,world.height)*10)/10;schedule();}
 function renderList(items){
  const key=JSON.stringify(items.map(l=>[l.id,l.name,l.color,l.enabled,selected===l.id]));
  if(key===listKey)return;listKey=key;
  list.replaceChildren();
  if(!items.length){const empty=document.createElement('span');empty.className='token-dock__empty';empty.textContent='Nenhuma iluminação nesta cena';list.append(empty);return;}
  for(const l of items){const b=document.createElement('button');b.type='button';b.className='lighting-dock__item';b.dataset.lightId=l.id;b.setAttribute('aria-pressed',String(selected===l.id));b.setAttribute('aria-label',l.name+(l.enabled?' ligada':' desligada'));const dot=document.createElement('span');dot.className='light-swatch';dot.style.background=l.color;dot.dataset.enabled=String(l.enabled);const name=document.createElement('span');name.textContent=l.name;b.append(dot,name);b.addEventListener('click',()=>openEditor(l.id));list.append(b);}
 }
 function renderMarkers(items){
  const visible=canEdit()&&dock.dataset.open==='true',scale=o.scale();
  markers.hidden=!visible;
  if(!visible){for(const node of markerNodes.values())node.remove();markerNodes.clear();markerKey='';return;}
  const key=JSON.stringify([scale,selected,items.map(l=>[l.id,l.x,l.y,l.color,l.enabled])]);if(key===markerKey)return;markerKey=key;
  const wanted=new Set(items.map(l=>l.id));for(const [id,node] of markerNodes)if(!wanted.has(id)){node.remove();markerNodes.delete(id);}
  for(const l of items){let b=markerNodes.get(l.id);
   if(!b){b=document.createElement('button');b.type='button';b.className='light-marker';b.dataset.lightId=l.id;b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M9 18h6m-5 3h4M8 15c0-2-4-3-4-7a8 8 0 0 1 16 0c0 4-4 5-4 7v1H8z"/></svg>';markers.append(b);markerNodes.set(l.id,b);
    b.addEventListener('pointerdown',e=>{if(!canEdit()||o.isMoving()||e.button!==0)return;e.stopPropagation();e.preventDefault();const p=o.toWorld(e.clientX,e.clientY),item=lights().find(v=>v.id===b.dataset.lightId);if(!item)return;openEditor(item.id);drag={id:item.id,pointer:e.pointerId,dx:item.x-p.x,dy:item.y-p.y};b.setPointerCapture?.(e.pointerId);});
    b.addEventListener('pointermove',e=>{if(drag?.pointer!==e.pointerId)return;e.stopPropagation();const p=o.toWorld(e.clientX,e.clientY);move(drag.id,{x:p.x+drag.dx,y:p.y+drag.dy});});
    const end=e=>{if(drag?.pointer===e.pointerId){e.stopPropagation();drag=null;}};b.addEventListener('pointerup',end);b.addEventListener('pointercancel',end);b.addEventListener('lostpointercapture',end);
    b.addEventListener('click',e=>{e.stopPropagation();openEditor(b.dataset.lightId);});
    b.addEventListener('keydown',e=>{if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)||!canEdit())return;e.preventDefault();e.stopPropagation();const item=lights().find(v=>v.id===b.dataset.lightId);if(!item)return;const step=o.cell();move(item.id,{x:item.x+(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0),y:item.y+(e.key==='ArrowDown'?step:e.key==='ArrowUp'?-step:0)});});
   }
   b.setAttribute('aria-label',l.name+' — mover iluminação');b.setAttribute('aria-pressed',String(selected===l.id));b.dataset.enabled=String(l.enabled);b.style.left=l.x+'px';b.style.top=l.y+'px';b.style.setProperty('--light-marker-scale',String(1/Math.max(.05,scale)));b.style.setProperty('--light-color',l.color);
  }
 }
 function clearToken(token){const old=tokenCache.get(token);if(!old||!old.key)return;old.overlay.hidden=true;token.removeAttribute('data-lit');token.style.removeProperty('--token-light-brightness');old.key='';lit.delete(token);}
 function applyToken(token,light){
  if(!light){clearToken(token);return;}
  let old=tokenCache.get(token);
  const image=token.querySelector('.token__image');if(!image)return;
  if(!old){const overlay=document.createElement('span');overlay.className='token__illumination';overlay.setAttribute('aria-hidden','true');image.after(overlay);old={overlay,key:''};tokenCache.set(token,old);}
  const url=image.currentSrc||image.src,key=JSON.stringify([url,light.color,Math.round(light.opacity*100)/100,Math.round(light.brightness*100)/100]);
  if(key===old.key)return;old.key=key;old.overlay.hidden=false;old.overlay.style.setProperty('--light-image','url('+JSON.stringify(url)+')');old.overlay.style.backgroundColor=light.color;old.overlay.style.opacity=String(Math.round(light.opacity*100)/100);token.style.setProperty('--token-light-brightness',String(Math.round(light.brightness*100)/100));token.dataset.lit='true';lit.add(token);
 }
 function render(time=0){
  frame=0;const scene=getScene(),items=scene?.lights||[],cell=o.cell();
  if(scene?.id!==sceneId){sceneId=scene?.id;if(!current())closeEditor();markerKey=listKey=lightingKey='';}
  if(selected&&!current())closeEditor();
  const key=JSON.stringify([cell,items]);
  if(key!==lightingKey){lightingKey=key;activeLights=prepare(items,cell);
   const layers=activeLights.filter(l=>l.illuminateScene).map(l=>'radial-gradient(circle '+l.reach+'px at '+l.x+'px '+l.y+'px, rgba('+l.r+','+l.g+','+l.b+','+(l.power*.60)+') 0%, rgba('+l.r+','+l.g+','+l.b+','+(l.power*.30)+') 50%, transparent 100%)');
   background.style.backgroundImage=layers.join(',')||'none';background.hidden=!layers.length;
  }
  if(dock.dataset.open==='true'&&canEdit())renderList(items);
  renderMarkers(items);if(!editor.hidden)positionEditor();
  if(!activeLights.length){for(const token of lit)clearToken(token);return;}
  const origin=o.origin(),scale=o.scale(),bounds=viewport.getBoundingClientRect(),camera=o.camera();
  const all=o.tokens(),updates=[];let moving=false;
  for(const token of all){if(!token.isConnected||token.dataset.dead==='true'){updates.push([token,null]);continue;}
   const grid=o.tokenGrid(token);let x=origin.x+(grid.col+grid.size/2)*cell,y=origin.y+(grid.row+grid.size/2)*cell;
   if(token.classList.contains('token--moving')||token.classList.contains('token--remote-moving')){moving=true;const r=token.getBoundingClientRect();x=(r.left+r.width/2-bounds.left-camera.x)/scale;y=(r.top+r.height/2-bounds.top-camera.y)/scale;}
   updates.push([token,sample(activeLights,x,y)]);
  }
  for(const [token,value] of updates)applyToken(token,value);
  for(const token of lit)if(!token.isConnected)clearToken(token);
  if(moving)scheduleMotion();
 }
 function schedule(){if(frame&&!motionFrame)return;if(frame)cancelAnimationFrame(frame);motionFrame=false;frame=requestAnimationFrame(render);}
 function scheduleMotion(){if(!frame){motionFrame=true;frame=requestAnimationFrame(time=>{frame=0;motionFrame=false;if(time-lastMotion<30){scheduleMotion();return;}lastMotion=time;render(time);});}}
 function refresh(){const l=current();if(l&&!editor.hidden&&!editor.contains(document.activeElement))refreshEditor();schedule();}
 tool.addEventListener('click',()=>{if(canEdit())dockSwitch.request('lights',!dockSwitch.requested('lights'));});
 palette.addEventListener('pointerdown',e=>{if(!canEdit()||e.button!==0)return;suppressClick=false;paletteDrag={pointer:e.pointerId,x:e.clientX,y:e.clientY,moved:false};palette.setPointerCapture?.(e.pointerId);});
 palette.addEventListener('pointermove',e=>{if(paletteDrag?.pointer===e.pointerId&&Math.hypot(e.clientX-paletteDrag.x,e.clientY-paletteDrag.y)>8)paletteDrag.moved=true;});
 palette.addEventListener('pointerup',e=>{const d=paletteDrag;paletteDrag=null;if(d?.pointer!==e.pointerId||!d.moved)return;suppressClick=true;const p=o.toWorld(e.clientX,e.clientY);const world=o.world();if(p.insideViewport&&p.x>=0&&p.y>=0&&p.x<=world.width&&p.y<=world.height)add(p);setTimeout(()=>{suppressClick=false;},350);});
 palette.addEventListener('pointercancel',()=>{paletteDrag=null;});
 palette.addEventListener('click',()=>{if(suppressClick){suppressClick=false;return;}add();});
 color.addEventListener('input',()=>mutate({color:color.value}));
 for(const [range,number,key,min,max] of [[intensity,intensityNumber,'intensity',0,100],[radius,radiusNumber,'radius',1,MAX_RADIUS]]){
  range.addEventListener('input',()=>{number.value=range.value;mutate({[key]:Number(range.value)});});
  number.addEventListener('change',()=>{const n=clamp(Math.round(Number(number.value)||min),min,max);range.value=number.value=String(n);mutate({[key]:n});});
 }
 enabled.addEventListener('change',()=>mutate({enabled:enabled.checked}));illuminateScene.addEventListener('change',()=>mutate({illuminateScene:illuminateScene.checked}));
 by('light-close').addEventListener('click',()=>{closeEditor();markerKey=listKey='';schedule();});
 by('light-remove').addEventListener('click',()=>{if(!canEdit()||!current())return;const scene=getScene();scene.lights=scene.lights.filter(l=>l.id!==selected);closeEditor();schedule();});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&canEdit()&&(selected||dockSwitch.requested('lights'))){if(selected){closeEditor();markerKey=listKey='';schedule();}else dockSwitch.request('lights',false);e.preventDefault();e.stopImmediatePropagation();}},true);
 window.addEventListener('blur',()=>{drag=null;paletteDrag=null;});
 return {schedule,refresh,setRole,setLoading,requestDock:dockSwitch.request,requested:dockSwitch.requested,get applyingDock(){return applyingDock;}};
}
const api={validate,validateList,prepare,sample,createDockSwitch,create,MAX_LIGHTS,MAX_RADIUS};if(typeof module==='object')module.exports=api;else root.CombatLighting=api;
})(globalThis);
