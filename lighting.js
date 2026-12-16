// Radial and focal illumination: additive light only, no ambient darkness or cast shadows.
(function(root){
'use strict';
const MAX_LIGHTS=128,MAX_RADIUS=100,MIN_APERTURE=1,MAX_APERTURE=180;
const radians=degrees=>degrees*Math.PI/180;
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};
// Uniform mode retains a short, smooth radial falloff at the outermost 8%.
// Missing fields in older projects keep the original dynamic-distance behavior.
const STATIC_DISTANCE_EDGE_RATIO=.92;
function isDistanceDynamic(l){return l.dynamicDistance!==false;}
function distanceFalloff(l,distance){
 if(!(l.reach>0)||distance>=l.reach)return 0;
 const t=clamp(distance/l.reach,0,1);
 return smooth(isDistanceDynamic(l)?1-t:(1-t)/(1-STATIC_DISTANCE_EDGE_RATIO));
}
function distanceStops(l,opacity,scene=false){
 const rgb=l.r+','+l.g+','+l.b;
 if(isDistanceDynamic(l)&&scene)return [0,.5,1].map(t=>'rgba('+rgb+','+(l.power*opacity*(1-t))+') '+t*100+'%');
 const positions=isDistanceDynamic(l)?[0,.25,.5,.75,1]:[0,STATIC_DISTANCE_EDGE_RATIO,.94,.96,.98,1];
 return positions.map(t=>'rgba('+rgb+','+fmt(l.power*opacity*distanceFalloff(l,t*l.reach))+') '+fmt(t*100)+'%');
}
function distanceGradient(l,position,opacity,scene=false){
 return 'radial-gradient(circle '+fmt(l.reach)+'px at '+position+', '+distanceStops(l,opacity,scene).join(', ')+')';
}
// The visible guide is the nominal cone, not the end of the penumbra.
const INNER_CONE_RATIO=.95,OUTER_CONE_RATIO=1.30,DEFAULT_SOFTNESS=50;
function coneProfile(l){const softness=clamp(l.softness??DEFAULT_SOFTNESS,0,100)/DEFAULT_SOFTNESS;const half=l.aperture/2;return {innerHalf:half*(1-(1-INNER_CONE_RATIO)*softness),outerHalf:half*(1+(OUTER_CONE_RATIO-1)*softness)};}
const fmt=n=>String(Math.round(n*100000)/100000);
function conePlanes(direction,half){return [[-Math.sin(radians(direction-half)),Math.cos(radians(direction-half))],[Math.sin(radians(direction+half)),-Math.cos(radians(direction+half))]];}
function validate(l){
 if(!l||typeof l.id!=='string'||!l.id||l.id.length>160||/[\\/]/.test(l.id)||['__proto__','constructor','prototype'].includes(l.id)||!['radial','focal'].includes(l.type)||typeof l.name!=='string'||!l.name.trim()||l.name.length>64||!Number.isFinite(l.x)||!Number.isFinite(l.y)||Math.abs(l.x)>1e9||Math.abs(l.y)>1e9||!/^#[0-9a-f]{6}$/i.test(l.color)||!Number.isInteger(l.intensity)||l.intensity<0||l.intensity>100||!Number.isInteger(l.radius)||l.radius<1||l.radius>MAX_RADIUS||typeof l.enabled!=='boolean'||typeof l.illuminateScene!=='boolean')throw Error('Iluminação inválida.');
 if(l.type==='focal'&&(!Number.isInteger(l.aperture)||l.aperture<MIN_APERTURE||l.aperture>MAX_APERTURE||!Number.isInteger(l.direction)||l.direction<0||l.direction>=360))throw Error('Abertura ou direção focal inválida.');
 if(l.type==='focal'&&l.softness!==undefined&&(!Number.isInteger(l.softness)||l.softness<0||l.softness>100))throw Error('Suavização focal inválida.');
 if(l.dynamicDistance!==undefined&&typeof l.dynamicDistance!=='boolean')throw Error('Distância dinâmica inválida.');
 return {id:l.id,type:l.type,name:l.name,x:l.x,y:l.y,color:l.color.toLowerCase(),intensity:l.intensity,radius:l.radius,enabled:l.enabled,illuminateScene:l.illuminateScene,...(l.dynamicDistance!==undefined?{dynamicDistance:l.dynamicDistance}:{}),...(l.type==='focal'?{aperture:l.aperture,direction:l.direction,...(l.softness!==undefined?{softness:l.softness}:{})}:{})};
}
function validateList(list){if(!Array.isArray(list)||list.length>MAX_LIGHTS)throw Error('Limite de fontes de luz por cena excedido.');const seen=new Set();return list.map(l=>{const clean=validate(l);if(seen.has(clean.id))throw Error('ID de iluminação duplicado.');seen.add(clean.id);return clean;});}
function prepare(lights,cell){return lights.filter(l=>l.enabled&&l.intensity>0).map(l=>{const profile=l.type==='focal'?coneProfile(l):null;return {...l,reach:l.radius*cell,power:l.intensity/100,r:parseInt(l.color.slice(1,3),16),g:parseInt(l.color.slice(3,5),16),b:parseInt(l.color.slice(5,7),16),...(profile?{...profile,axisX:Math.cos(radians(l.direction)),axisY:Math.sin(radians(l.direction)),halfCos:Math.cos(radians(profile.outerHalf)),planes:conePlanes(l.direction,profile.outerHalf),innerPlanes:conePlanes(l.direction,profile.innerHalf)}:{})};});}
// Precomputed dot product avoids trigonometry for every token and light.
function insideBeam(l,dx,dy,distance){return l.type!=='focal'||distance===0||dx*l.axisX+dy*l.axisY>=distance*l.halfCos-1e-9;}
// CSS conic coordinates start at the top, whereas map coordinates start at the right.
function focalMask(l,position='50% 50%'){
 const {innerHalf,outerHalf}=coneProfile(l),width=outerHalf*2,feather=outerHalf-innerHalf,stops=[];
 if(feather<1e-9)return 'conic-gradient(from '+fmt(l.direction+90-outerHalf)+'deg at '+position+', #000 0deg '+fmt(width)+'deg, transparent '+fmt(width)+'deg 360deg)';
 // Sample the smoothstep curve at six intervals, avoiding filters or blurred token silhouettes.
 for(let i=0;i<=6;i++)stops.push('rgba(0,0,0,'+fmt(smooth(i/6))+') '+fmt(feather*i/6)+'deg');
 stops.push('#000 '+fmt(width-feather)+'deg');
 for(let i=1;i<=6;i++)stops.push('rgba(0,0,0,'+fmt(smooth(1-i/6))+') '+fmt(width-feather+feather*i/6)+'deg');
 stops.push('transparent 360deg');
 return 'conic-gradient(from '+fmt(l.direction+90-width/2)+'deg at '+position+', '+stops.join(', ')+')';
}
function angularFalloff(l,dx,dy,distance){
 if(l.type!=='focal'||distance<1e-9)return 1;
 const {innerHalf,outerHalf}=l.innerHalf===undefined?coneProfile(l):l,angle=Math.abs(Math.atan2(dx*l.axisY-dy*l.axisX,dx*l.axisX+dy*l.axisY))*180/Math.PI;
 if(outerHalf-innerHalf<1e-9)return angle<=outerHalf+1e-9?1:0;
 return smooth((outerHalf-angle)/(outerHalf-innerHalf));
}
function focalClip(l){const steps=Math.max(1,Math.ceil(l.aperture/5)),points=['50% 50%'];for(let i=0;i<=steps;i++){const a=radians(l.direction-l.aperture/2+l.aperture*i/steps);points.push((50+50*Math.cos(a)).toFixed(5)+'% '+(50+50*Math.sin(a)).toFixed(5)+'%');}return 'polygon('+points.join(',')+')';}
// Map-space polar coordinates: clockwise from the right, independent of camera zoom.
function focalTip(l,cell){const a=radians(l.direction),reach=l.radius*cell;return {x:l.x+Math.cos(a)*reach,y:l.y+Math.sin(a)*reach};}
function focalAim(l,p,cell){const dx=p.x-l.x,dy=p.y-l.y,d=Math.hypot(dx,dy);return {radius:clamp(Math.round(d/cell),1,MAX_RADIUS),direction:d<1e-6?l.direction:(Math.round(Math.atan2(dy,dx)*180/Math.PI)+360)%360};}
// Softness handle travels along a half-radius arc, from the nominal side to the axis.
function focalSoftnessPoint(l,cell,value=l.softness??DEFAULT_SOFTNESS){
 const a=radians(l.direction-l.aperture/2*(1-clamp(value,0,100)/100)),reach=l.radius*cell/2;
 return {x:l.x+Math.cos(a)*reach,y:l.y+Math.sin(a)*reach};
}
function focalSoftnessAt(l,p){
 const dx=p.x-l.x,dy=p.y-l.y;if(Math.hypot(dx,dy)<1e-6)return l.softness??DEFAULT_SOFTNESS;
 const angle=Math.atan2(dy,dx)*180/Math.PI,offset=((angle-l.direction+540)%360)-180;
 return Math.round(clamp(1+offset/(l.aperture/2),0,1)*100);
}
function focalSoftnessTrack(l,cell){const a=focalSoftnessPoint(l,cell,0),b=focalSoftnessPoint(l,cell,100),r=l.radius*cell/2;return 'M '+a.x+' '+a.y+' A '+r+' '+r+' 0 0 1 '+b.x+' '+b.y;}
function focalOutline(l,cell){
 const r=l.radius*cell,a=radians(l.direction-l.aperture/2),b=radians(l.direction+l.aperture/2);
 const start={x:l.x+r*Math.cos(a),y:l.y+r*Math.sin(a)},end={x:l.x+r*Math.cos(b),y:l.y+r*Math.sin(b)};
 return 'M '+l.x+' '+l.y+' L '+start.x+' '+start.y+' A '+r+' '+r+' 0 0 1 '+end.x+' '+end.y+' Z';
}
// Clip the token rectangle against both cone boundaries. The radial gradient
// supplies the circular range and falloff, so no center/corner sampling is needed.
function clipHalfPlane(points,nx,ny,c){
 const out=[];for(let i=0;i<points.length;i++){
  const a=points[i],b=points[(i+1)%points.length],da=nx*a[0]+ny*a[1]+c,db=nx*b[0]+ny*b[1]+c;
  const insideA=da>=-1e-9,insideB=db>=-1e-9;
  if(insideA)out.push(a);
  if(insideA!==insideB){const t=clamp(da/(da-db),0,1);out.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}
 }return out;
}
function tokenLightPatch(l,rect){
 const {left,top,width,height}=rect;if(!(width>0&&height>0))return null;
 const x=l.x-left,y=l.y-top,r=l.reach;
 const dx=x-clamp(x,0,width),dy=y-clamp(y,0,height);
 if(dx*dx+dy*dy>=r*r)return null;
 let polygon=null;
 if(l.type==='focal'&&l.outerHalf>90){
  // A sector wider than 180 degrees is a union of half-planes, not an intersection.
  // Let the angular mask render its exact shape; reject wholly outside rectangles cheaply.
  if(l.planes.every(([nx,ny])=>-nx*x-ny*y+Math.max(0,nx*width)+Math.max(0,ny*height)<=1e-9))return null;
 }else if(l.type==='focal'){
  for(const [nx,ny] of l.planes){
   const c=-nx*x-ny*y,min=c+Math.min(0,nx*width)+Math.min(0,ny*height),max=c+Math.max(0,nx*width)+Math.max(0,ny*height);
   if(max<=1e-9)return null;
   if(min>=-1e-9)continue;
   polygon=clipHalfPlane(polygon||[[0,0],[width,0],[width,height],[0,height]],nx,ny,c);
   if(polygon.length<3)return null;
  }
  if(polygon){
   let area=0,nearest=Infinity;
   for(let i=0;i<polygon.length;i++){
    const a=polygon[i],b=polygon[(i+1)%polygon.length],vx=b[0]-a[0],vy=b[1]-a[1],len=vx*vx+vy*vy;
    area+=a[0]*b[1]-a[1]*b[0];
    const t=len?clamp(((x-a[0])*vx+(y-a[1])*vy)/len,0,1):0;
    const px=x-a[0]-vx*t,py=y-a[1]-vy*t;nearest=Math.min(nearest,px*px+py*py);
   }
   if(Math.abs(area)<1e-8)return null;
   // The cone apex lies on the boundary when within the token.
   if(nearest>=r*r&&!(x>=0&&x<=width&&y>=0&&y<=height))return null;
  }
 }
 // Interior footprints keep the inexpensive shared background; only the penumbra uses a mask.
 const masked=l.type==='focal'&&l.outerHalf>l.innerHalf&&l.innerPlanes.some(([nx,ny])=>-nx*x-ny*y+Math.min(0,nx*width)+Math.min(0,ny*height)<-1e-9);
 return {id:l.id,gradient:distanceGradient(l,fmt(x)+'px '+fmt(y)+'px',.72),clip:polygon?'polygon('+polygon.map(([a,b])=>fmt(a/width*100)+'% '+fmt(b/height*100)+'%').join(',')+')':null,mask:masked?focalMask(l,fmt(x)+'px '+fmt(y)+'px'):null};
}
function tokenLightLayers(lights,rect){const out=[];for(const l of lights){const patch=tokenLightPatch(l,rect);if(patch)out.push(patch);}return out;}
function sample(lights,x,y){
 let total=0,r=0,g=0,b=0;
 for(const l of lights){const dx=x-l.x,dy=y-l.y;if(Math.abs(dx)>=l.reach||Math.abs(dy)>=l.reach)continue;const distance=Math.hypot(dx,dy);if(distance>=l.reach||!insideBeam(l,dx,dy,distance))continue;const w=l.power*distanceFalloff(l,distance)*angularFalloff(l,dx,dy,distance);total+=w;r+=l.r*w;g+=l.g*w;b+=l.b*w;}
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
// Card positions are local screen-space coordinates, independent of light geometry.
function clampEditorPosition(position,bounds,width,height){
 return {x:clamp(position.x,8,Math.max(8,bounds.width-width-8)),y:clamp(position.y,8,Math.max(8,bounds.height-height-8))};
}
function initialEditorPosition(anchor,bounds,width,height){
 const right=anchor.x+28,left=anchor.x-width-28;
 return clampEditorPosition({x:right+width<=bounds.width-8?right:left,y:anchor.y-height/2},bounds,width,height);
}
function editorLinkEndpoints(anchor,position,width,height,markerRadius=18){
 const x2=position.x+width/2,y2=position.y+height/2,dx=x2-anchor.x,dy=y2-anchor.y,d=Math.hypot(dx,dy),fraction=d?Math.min(markerRadius/d,1):0;
 return {x1:anchor.x+dx*fraction,y1:anchor.y+dy*fraction,x2,y2};
}
function create(o){
 const {dock,tool,list,palette,focalPalette,editor,markers,background,workspace,viewport}=o;
 const by=id=>editor.querySelector('#'+id),color=by('light-color'),intensity=by('light-intensity'),intensityNumber=by('light-intensity-number'),radius=by('light-radius'),radiusNumber=by('light-radius-number'),enabled=by('light-enabled'),illuminateScene=by('light-scene'),dynamicDistance=by('light-distance-dynamic'),title=by('light-name'),focalControls=by('light-focal-controls'),aperture=by('light-aperture'),apertureNumber=by('light-aperture-number'),direction=by('light-direction'),directionNumber=by('light-direction-number'),softness=by('light-softness'),softnessNumber=by('light-softness-number');
 let applyingDock=false,selected=null,sceneId=null,drag=null,paletteDrag=null,suppressClick=false,frame=0,motionFrame=false,lightingKey='',markerKey='',listKey='',activeLights=[],lit=new Set(),lastMotion=0,loading=false;
 const canEdit=()=>!loading&&o.canEdit(),getScene=()=>o.getScene(),lights=()=>getScene()?.lights||[];
 const current=()=>lights().find(l=>l.id===selected);
 const markerNodes=new Map(),tokenCache=new WeakMap(),focalNodes=new Map();
 const ns='http://www.w3.org/2000/svg',aimGuide=document.createElementNS(ns,'svg'),aimOutline=document.createElementNS(ns,'path'),aimAxis=document.createElementNS(ns,'line'),softTrack=document.createElementNS(ns,'path'),aimHandle=document.createElement('button'),softHandle=document.createElement('button');
 aimGuide.setAttribute('class','light-aim-guide');aimGuide.setAttribute('aria-hidden','true');aimGuide.setAttribute('focusable','false');softTrack.setAttribute('class','light-softness-track');aimGuide.append(aimOutline,aimAxis,softTrack);
 aimHandle.type='button';aimHandle.className='light-aim-handle';aimHandle.setAttribute('aria-label','Ajustar direção e alcance do cone');aimHandle.title='Arraste para girar ou ajustar o alcance. Setas esquerda/direita giram; cima/baixo alteram alcance.';
 aimHandle.hidden=true;softHandle.type='button';softHandle.className='light-aim-handle light-softness-handle';softHandle.hidden=true;softHandle.title='Arraste para o centro para suavizar ou para a lateral para definir a borda.';softHandle.setAttribute('aria-label','Ajustar suavização da borda do cone');aimGuide.style.display='none';markers.append(aimGuide,aimHandle,softHandle);
 let aimDrag=null,softDrag=null,aimKey='';
 const editorPositions=new Map(),editorHeader=editor.querySelector('header');
 let editorPosition=null,editorDrag=null,editorFrame=0,editorLinkKey='';
 const editorLink=document.createElementNS(ns,'line'),editorSpectrum=document.createElementNS(ns,'linearGradient');
 editorLink.setAttribute('class','token-status-link lighting-editor-link');editorLink.style.display='none';
 editorSpectrum.id='lighting-editor-link-spectrum';editorSpectrum.setAttribute('class','magic-spectrum');editorSpectrum.setAttribute('gradientUnits','userSpaceOnUse');
 for(const offset of ['0%','33%','67%','100%']){const stop=document.createElementNS(ns,'stop');stop.setAttribute('offset',offset);editorSpectrum.append(stop);}
 o.statusSpectra.append(editorSpectrum);editorLink.setAttribute('stroke','url(#'+editorSpectrum.id+')');o.statusLinks.append(editorLink);
 const editorPositionKey=()=>JSON.stringify([getScene()?.id,selected]);
 function finishEditorDrag(){
  const d=editorDrag;editorDrag=null;editor.classList.remove('is-dragging');
  if(d){try{if(editorHeader.hasPointerCapture(d.pointer))editorHeader.releasePointerCapture(d.pointer);}catch{}}
 }
 function scheduleEditor(){if(!editorFrame)editorFrame=requestAnimationFrame(()=>{editorFrame=0;positionEditor();});}
 function dragEditor(e){
  const d=editorDrag;if(!d||d.pointer!==e.pointerId)return;
  if(!canEdit()||!current()||editor.hidden||(d.pointerType==='mouse'&&e.type!=='pointerup'&&(e.buttons&1)===0)){finishEditorDrag();return;}
  const bounds=o.editorBounds();editorPosition=clampEditorPosition({x:d.x+e.clientX-d.startX,y:d.y+e.clientY-d.startY},bounds,editor.offsetWidth,editor.offsetHeight);
  editorPositions.set(editorPositionKey(),editorPosition);scheduleEditor();
 }
 editorHeader.tabIndex=0;editorHeader.setAttribute('aria-label','Mover card de iluminação. Use as setas ou arraste.');
 editorHeader.addEventListener('pointerdown',e=>{
  e.stopPropagation();if(!canEdit()||!current()||!e.isPrimary||e.button!==0||editorDrag||e.target.closest('button,input,select,textarea,a')||!editorPosition)return;
  e.preventDefault();editorDrag={pointer:e.pointerId,pointerType:e.pointerType,startX:e.clientX,startY:e.clientY,x:editorPosition.x,y:editorPosition.y};editor.classList.add('is-dragging');
  try{editorHeader.setPointerCapture(e.pointerId);}catch{finishEditorDrag();}
 });
 editorHeader.addEventListener('pointermove',e=>{if(editorDrag?.pointer===e.pointerId){e.stopPropagation();dragEditor(e);}});
 editorHeader.addEventListener('pointerup',e=>{if(editorDrag?.pointer===e.pointerId){e.stopPropagation();dragEditor(e);finishEditorDrag();}});
 for(const event of ['pointercancel','lostpointercapture'])editorHeader.addEventListener(event,e=>{if(editorDrag?.pointer===e.pointerId)finishEditorDrag();});
 editorHeader.addEventListener('keydown',e=>{if(e.target!==editorHeader||!canEdit()||!editorPosition||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();e.stopPropagation();const step=e.shiftKey?40:10;editorPosition=clampEditorPosition({x:editorPosition.x+(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0),y:editorPosition.y+(e.key==='ArrowDown'?step:e.key==='ArrowUp'?-step:0)},o.editorBounds(),editor.offsetWidth,editor.offsetHeight);editorPositions.set(editorPositionKey(),editorPosition);scheduleEditor();});
 for(const event of ['pointerdown','pointermove','pointerup','pointercancel','click'])editor.addEventListener(event,e=>e.stopPropagation());
 editor.addEventListener('contextmenu',e=>{e.preventDefault();e.stopPropagation();});
 window.addEventListener('resize',scheduleEditor);
 function syncAimFields(l){radius.value=radiusNumber.value=String(l.radius);direction.value=directionNumber.value=String(l.direction);}
 function endAim(){const d=aimDrag;aimDrag=null;if(d&&aimHandle.hasPointerCapture?.(d.pointer))aimHandle.releasePointerCapture(d.pointer);}
 function aimAt(e){const d=aimDrag,l=current();if(!d||d.pointer!==e.pointerId||!canEdit()||o.isMoving()||l?.id!==d.id||l.type!=='focal'){endAim();return;}const p=o.toWorld(e.clientX,e.clientY);Object.assign(l,focalAim(l,{x:p.x+d.dx,y:p.y+d.dy},o.cell()));syncAimFields(l);schedule();}
 aimHandle.addEventListener('pointerdown',e=>{const l=current();if(!canEdit()||o.isMoving()||l?.type!=='focal'||e.button!==0||aimDrag||softDrag)return;e.stopPropagation();e.preventDefault();const p=o.toWorld(e.clientX,e.clientY),tip=focalTip(l,o.cell());aimDrag={id:l.id,pointer:e.pointerId,dx:tip.x-p.x,dy:tip.y-p.y};aimHandle.setPointerCapture?.(e.pointerId);});
 aimHandle.addEventListener('pointermove',e=>{if(aimDrag?.pointer!==e.pointerId)return;e.stopPropagation();e.preventDefault();aimAt(e);});
 aimHandle.addEventListener('pointerup',e=>{if(aimDrag?.pointer!==e.pointerId)return;e.stopPropagation();aimAt(e);endAim();});
 for(const event of ['pointercancel','lostpointercapture'])aimHandle.addEventListener(event,e=>{if(aimDrag?.pointer===e.pointerId)endAim();});
 aimHandle.addEventListener('click',e=>e.stopPropagation());
 aimHandle.addEventListener('keydown',e=>{const l=current();if(!canEdit()||o.isMoving()||l?.type!=='focal'||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();e.stopPropagation();if(e.key==='ArrowLeft'||e.key==='ArrowRight')l.direction=(l.direction+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?15:1)+360)%360;else l.radius=clamp(l.radius+(e.key==='ArrowUp'?1:-1),1,MAX_RADIUS);syncAimFields(l);schedule();});
 function syncSoftness(l){if(softness&&softnessNumber)softness.value=softnessNumber.value=String(l.softness??DEFAULT_SOFTNESS);}
 function endSoftness(){const d=softDrag;softDrag=null;if(d&&softHandle.hasPointerCapture?.(d.pointer))softHandle.releasePointerCapture(d.pointer);}
 function softnessAt(e){const d=softDrag,l=current();if(!d||d.pointer!==e.pointerId||!canEdit()||o.isMoving()||l?.id!==d.id||l.type!=='focal'){endSoftness();return;}const p=o.toWorld(e.clientX,e.clientY);l.softness=focalSoftnessAt(l,{x:p.x+d.dx,y:p.y+d.dy});syncSoftness(l);schedule();}
 softHandle.addEventListener('pointerdown',e=>{const l=current();if(!canEdit()||o.isMoving()||l?.type!=='focal'||e.button!==0||softDrag||aimDrag)return;e.stopPropagation();e.preventDefault();const p=o.toWorld(e.clientX,e.clientY),at=focalSoftnessPoint(l,o.cell());softDrag={id:l.id,pointer:e.pointerId,dx:at.x-p.x,dy:at.y-p.y};softHandle.setPointerCapture?.(e.pointerId);});
 softHandle.addEventListener('pointermove',e=>{if(softDrag?.pointer!==e.pointerId)return;e.stopPropagation();e.preventDefault();softnessAt(e);});
 softHandle.addEventListener('pointerup',e=>{if(softDrag?.pointer!==e.pointerId)return;e.stopPropagation();softnessAt(e);endSoftness();schedule();});
 for(const event of ['pointercancel','lostpointercapture'])softHandle.addEventListener(event,e=>{if(softDrag?.pointer===e.pointerId){endSoftness();schedule();}});
 softHandle.addEventListener('click',e=>e.stopPropagation());
 softHandle.addEventListener('keydown',e=>{const l=current();if(!canEdit()||o.isMoving()||l?.type!=='focal'||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key))return;e.preventDefault();e.stopPropagation();l.softness=e.key==='Home'?0:e.key==='End'?100:clamp((l.softness??DEFAULT_SOFTNESS)+(['ArrowRight','ArrowUp'].includes(e.key)?1:-1)*(e.shiftKey?10:1),0,100);syncSoftness(l);schedule();});
 function renderAim(){
  const l=current(),visible=canEdit()&&dock.dataset.open==='true'&&l?.type==='focal';
  if(!visible){endAim();endSoftness();aimGuide.style.display='none';aimHandle.hidden=true;softHandle.hidden=true;aimKey='';return;}
  const cell=o.cell(),scale=o.scale(),tip=focalTip(l,cell),key=JSON.stringify([l.id,l.x,l.y,l.radius,l.direction,l.aperture,l.softness??DEFAULT_SOFTNESS,cell,scale,l.color]);
  if(key===aimKey)return;aimKey=key;aimGuide.style.display='';aimHandle.hidden=false;softHandle.hidden=false;
  aimOutline.setAttribute('d',focalOutline(l,cell));for(const [k,v] of [['x1',l.x],['y1',l.y],['x2',tip.x],['y2',tip.y]])aimAxis.setAttribute(k,v);
  aimGuide.style.setProperty('--light-color',l.color);aimHandle.style.setProperty('--light-color',l.color);
  aimHandle.style.left=tip.x+'px';aimHandle.style.top=tip.y+'px';aimHandle.style.setProperty('--light-marker-scale',String(1/Math.max(.05,scale)));
  aimHandle.setAttribute('aria-label','Ajustar cone: direção '+l.direction+' graus, alcance '+l.radius+' quadrados');
  const at=focalSoftnessPoint(l,cell);softTrack.setAttribute('d',focalSoftnessTrack(l,cell));softHandle.style.left=at.x+'px';softHandle.style.top=at.y+'px';softHandle.style.setProperty('--light-color',l.color);softHandle.style.setProperty('--light-marker-scale',String(1/Math.max(.05,scale)));softHandle.setAttribute('aria-label','Ajustar suavização: '+(l.softness??DEFAULT_SOFTNESS)+'%');
 }
 function closeEditor(){endAim();endSoftness();finishEditorDrag();selected=null;editorPosition=null;editorLink.style.display='none';editorLinkKey='';editor.hidden=true;editor.inert=true;if(editorFrame){cancelAnimationFrame(editorFrame);editorFrame=0;}}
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
  title.textContent=l.name;color.value=l.color;intensity.value=intensityNumber.value=String(l.intensity);radius.value=radiusNumber.value=String(l.radius);enabled.checked=l.enabled;illuminateScene.checked=l.illuminateScene;if(dynamicDistance)dynamicDistance.checked=isDistanceDynamic(l);
  const focal=l.type==='focal';focalControls.hidden=!focal;focalControls.inert=!focal;
  if(focal){aperture.value=apertureNumber.value=String(l.aperture);direction.value=directionNumber.value=String(l.direction);if(softness&&softnessNumber)softness.value=softnessNumber.value=String(l.softness??DEFAULT_SOFTNESS);}
 }
 function positionEditor(){
  const l=current();if(!l||editor.hidden||!canEdit()){editorLink.style.display='none';return;}
  const p=o.toClient(l.x,l.y),bounds=o.editorBounds(),w=editor.offsetWidth||240,h=editor.offsetHeight||280,anchor={x:p.x-bounds.left,y:p.y-bounds.top};
  // Set once per light. Only manual dragging or viewport clamping changes this position.
  editorPosition=editorPosition?clampEditorPosition(editorPosition,bounds,w,h):initialEditorPosition(anchor,bounds,w,h);
  const {x,y}=editorPosition, left=x+'px',top=y+'px';
  if(editor.style.left!==left)editor.style.left=left;if(editor.style.top!==top)editor.style.top=top;
  const endpoints=editorLinkEndpoints(anchor,editorPosition,w,h),key=JSON.stringify(endpoints);
  if(editorLinkKey!==key){editorLinkKey=key;for(const [attribute,value] of Object.entries(endpoints)){editorLink.setAttribute(attribute,value);editorSpectrum.setAttribute(attribute,value);}}
  editorLink.style.display='';
 }
 function openEditor(id){if(!canEdit()||!lights().some(l=>l.id===id))return;if(selected!==id||editor.hidden){finishEditorDrag();selected=id;editorPosition=editorPositions.get(editorPositionKey())||null;}editor.hidden=false;editor.inert=false;refreshEditor();positionEditor();markerKey='';listKey='';schedule();}
 function mutate(patch){if(!canEdit())return;const l=current();if(!l)return;Object.assign(l,patch);schedule();}
 function add(type,point){
  if(!canEdit()||o.isMoving())return;let scene=getScene();if((scene?.lights||[]).length>=MAX_LIGHTS)return;
  if(!scene){o.ensureScene();scene=getScene();}if(!scene)return;
  scene.lights??=[];let n=1;const prefix=type==='focal'?'Focal':'Radial',names=new Set(scene.lights.map(l=>l.name));while(names.has(prefix+' '+n))n++;
  const world=o.world(),p=point||{x:world.width/2,y:world.height/2};
  const l=validate({id:'light~'+crypto.randomUUID(),type,name:prefix+' '+n,x:Math.round(clamp(p.x,0,world.width)*10)/10,y:Math.round(clamp(p.y,0,world.height)*10)/10,color:'#ffcf89',intensity:70,radius:6,enabled:true,illuminateScene:false,dynamicDistance:true,...(type==='focal'?{aperture:60,direction:0,softness:DEFAULT_SOFTNESS}:{})});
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
  const key=JSON.stringify([scale,selected,items.map(l=>[l.id,l.x,l.y,l.color,l.enabled,l.type,l.direction])]);if(key===markerKey)return;markerKey=key;
  const wanted=new Set(items.map(l=>l.id));for(const [id,node] of markerNodes)if(!wanted.has(id)){node.remove();markerNodes.delete(id);}
  for(const l of items){let b=markerNodes.get(l.id);
   if(!b){b=document.createElement('button');b.type='button';b.className='light-marker';b.dataset.lightId=l.id;b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M9 18h6m-5 3h4M8 15c0-2-4-3-4-7a8 8 0 0 1 16 0c0 4-4 5-4 7v1H8z"/></svg>';markers.append(b);markerNodes.set(l.id,b);
    b.addEventListener('pointerdown',e=>{if(!canEdit()||o.isMoving()||e.button!==0)return;e.stopPropagation();e.preventDefault();const p=o.toWorld(e.clientX,e.clientY),item=lights().find(v=>v.id===b.dataset.lightId);if(!item)return;openEditor(item.id);drag={id:item.id,pointer:e.pointerId,dx:item.x-p.x,dy:item.y-p.y};b.setPointerCapture?.(e.pointerId);});
    b.addEventListener('pointermove',e=>{if(drag?.pointer!==e.pointerId)return;e.stopPropagation();const p=o.toWorld(e.clientX,e.clientY);move(drag.id,{x:p.x+drag.dx,y:p.y+drag.dy});});
    const end=e=>{if(drag?.pointer===e.pointerId){e.stopPropagation();drag=null;}};b.addEventListener('pointerup',end);b.addEventListener('pointercancel',end);b.addEventListener('lostpointercapture',end);
    b.addEventListener('click',e=>{e.stopPropagation();openEditor(b.dataset.lightId);});
    b.addEventListener('keydown',e=>{if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)||!canEdit())return;e.preventDefault();e.stopPropagation();const item=lights().find(v=>v.id===b.dataset.lightId);if(!item)return;const step=o.cell();move(item.id,{x:item.x+(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0),y:item.y+(e.key==='ArrowDown'?step:e.key==='ArrowUp'?-step:0)});});
   }
   if(b.dataset.lightType!==l.type){b.dataset.lightType=l.type;b.innerHTML=l.type==='focal'?'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12 19 4a17 17 0 0 1 0 16Z"/><path d="M5 12h12"/></svg>':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M9 18h6m-5 3h4M8 15c0-2-4-3-4-7a8 8 0 0 1 16 0c0 4-4 5-4 7v1H8z"/></svg>';}
   b.style.setProperty('--light-direction',(l.direction??0)+'deg');
   b.setAttribute('aria-label',l.name+' — mover iluminação');b.setAttribute('aria-pressed',String(selected===l.id));b.dataset.enabled=String(l.enabled);b.style.left=l.x+'px';b.style.top=l.y+'px';b.style.setProperty('--light-marker-scale',String(1/Math.max(.05,scale)));b.style.setProperty('--light-color',l.color);
  }
 }
 function clearToken(token){const old=tokenCache.get(token);if(!old||!old.key)return;old.overlay.hidden=true;token.removeAttribute('data-lit');old.key='';lit.delete(token);}
 function applyToken(token,patches){
  if(!patches?.length){clearToken(token);return;}
  let old=tokenCache.get(token);
  const image=token.querySelector('.token__image');if(!image)return;
  if(!old){const overlay=document.createElement('span');overlay.className='token__illumination';overlay.setAttribute('aria-hidden','true');image.after(overlay);old={overlay,key:'',parts:new Map()};tokenCache.set(token,old);}
  const url=image.currentSrc||image.src,key=JSON.stringify([url,patches]);
  if(key===old.key)return;old.key=key;old.overlay.hidden=false;old.overlay.style.setProperty('--light-image','url('+JSON.stringify(url)+')');
  const full=patches.filter(p=>!p.mask&&!p.clip),partial=patches.filter(p=>p.mask||p.clip);
  const bg=full.map(p=>p.gradient).join(',')||'none';
  if(old.background!==bg){old.background=bg;old.overlay.style.backgroundImage=bg;}
  const wanted=new Set(partial.map(p=>p.id));
  for(const [id,part] of old.parts)if(!wanted.has(id)){part.node.remove();old.parts.delete(id);}
  for(const p of partial){let part=old.parts.get(p.id);if(!part){const node=document.createElement('span');node.className='token__light-patch';old.overlay.append(node);part={node};old.parts.set(p.id,part);}
   if(part.gradient!==p.gradient){part.gradient=p.gradient;part.node.style.backgroundImage=p.gradient;}
   if(part.clip!==p.clip){part.clip=p.clip;part.node.style.clipPath=p.clip||'none';}
   if(part.mask!==p.mask){part.mask=p.mask;part.node.style.maskImage=p.mask||'none';part.node.style.webkitMaskImage=p.mask||'none';}
  }
  token.dataset.lit='true';lit.add(token);
 }
 function render(time=0){
  frame=0;const scene=getScene(),items=scene?.lights||[],cell=o.cell();
  if(scene?.id!==sceneId){sceneId=scene?.id;if(!current())closeEditor();markerKey=listKey=lightingKey='';}
  if(selected&&!current())closeEditor();
  const key=JSON.stringify([cell,items]);
  if(key!==lightingKey){lightingKey=key;activeLights=prepare(items,cell);
   const sceneLights=activeLights.filter(l=>l.illuminateScene),layers=sceneLights.filter(l=>l.type==='radial').map(l=>distanceGradient(l,fmt(l.x)+'px '+fmt(l.y)+'px',.60,true));
   background.style.backgroundImage=layers.join(',')||'none';background.hidden=!sceneLights.length;
   const focals=sceneLights.filter(l=>l.type==='focal'),wanted=new Set(focals.map(l=>l.id));
   for(const [id,node] of focalNodes)if(!wanted.has(id)){node.remove();focalNodes.delete(id);}
   for(const l of focals){let node=focalNodes.get(l.id);if(!node){node=document.createElement('span');node.className='scene-focal-light';background.append(node);focalNodes.set(l.id,node);}
    const mask=focalMask(l),size=l.reach*2+'px',gradient=distanceGradient(l,'center',.60,true);
    Object.assign(node.style,{left:l.x-l.reach+'px',top:l.y-l.reach+'px',width:size,height:size,backgroundImage:gradient,maskImage:mask,webkitMaskImage:mask});
   }
  }
  if(dock.dataset.open==='true'&&canEdit())renderList(items);
  renderMarkers(items);renderAim();if(!editor.hidden)positionEditor();
  if(!activeLights.length){for(const token of lit)clearToken(token);return;}
  const origin=o.origin(),scale=o.scale(),bounds=viewport.getBoundingClientRect(),camera=o.camera();
  const all=o.tokens(),updates=[];let moving=false;
  for(const token of all){if(!token.isConnected||token.dataset.dead==='true'){updates.push([token,null]);continue;}
   const grid=o.tokenGrid(token);let rect={left:origin.x+grid.col*cell,top:origin.y+grid.row*cell,width:grid.size*cell,height:grid.size*cell};
   if(token.classList.contains('token--moving')||token.classList.contains('token--remote-moving')){moving=true;const r=token.getBoundingClientRect();rect={left:(r.left-bounds.left-camera.x)/scale,top:(r.top-bounds.top-camera.y)/scale,width:r.width/scale,height:r.height/scale};}
   updates.push([token,tokenLightLayers(activeLights,rect)]);
  }
  for(const [token,value] of updates)applyToken(token,value);
  for(const token of lit)if(!token.isConnected)clearToken(token);
  if(moving)scheduleMotion();
 }
 function schedule(){if(frame&&!motionFrame)return;if(frame)cancelAnimationFrame(frame);motionFrame=false;frame=requestAnimationFrame(render);}
 function scheduleMotion(){if(!frame){motionFrame=true;frame=requestAnimationFrame(time=>{frame=0;motionFrame=false;if(time-lastMotion<30){scheduleMotion();return;}lastMotion=time;render(time);});}}
 function refresh(){const l=current();if(l&&!editor.hidden&&!editor.contains(document.activeElement))refreshEditor();schedule();}
 tool.addEventListener('click',()=>{if(canEdit())dockSwitch.request('lights',!dockSwitch.requested('lights'));});
 for(const [button,type] of [[palette,'radial'],[focalPalette,'focal']]){
  button.addEventListener('pointerdown',e=>{if(!canEdit()||e.button!==0)return;suppressClick=false;paletteDrag={pointer:e.pointerId,x:e.clientX,y:e.clientY,moved:false,type};button.setPointerCapture?.(e.pointerId);});
  button.addEventListener('pointermove',e=>{if(paletteDrag?.pointer===e.pointerId&&Math.hypot(e.clientX-paletteDrag.x,e.clientY-paletteDrag.y)>8)paletteDrag.moved=true;});
  button.addEventListener('pointerup',e=>{const d=paletteDrag;paletteDrag=null;if(d?.pointer!==e.pointerId||!d.moved)return;suppressClick=true;const p=o.toWorld(e.clientX,e.clientY),world=o.world();if(p.insideViewport&&p.x>=0&&p.y>=0&&p.x<=world.width&&p.y<=world.height)add(d.type,p);setTimeout(()=>{suppressClick=false;},350);});
  button.addEventListener('pointercancel',()=>{paletteDrag=null;});
  button.addEventListener('click',()=>{if(suppressClick){suppressClick=false;return;}add(type);});
 }
 color.addEventListener('input',()=>mutate({color:color.value}));
 for(const [range,number,key,min,max] of [[intensity,intensityNumber,'intensity',0,100],[radius,radiusNumber,'radius',1,MAX_RADIUS],[aperture,apertureNumber,'aperture',MIN_APERTURE,MAX_APERTURE],[direction,directionNumber,'direction',0,359],[softness,softnessNumber,'softness',0,100]]){
  if(!range||!number)continue;
  range.addEventListener('input',()=>{if((key==='aperture'||key==='direction'||key==='softness')&&current()?.type!=='focal')return;number.value=range.value;mutate({[key]:Number(range.value)});});
  number.addEventListener('change',()=>{if((key==='aperture'||key==='direction'||key==='softness')&&current()?.type!=='focal')return;const n=clamp(Math.round(Number(number.value)||min),min,max);range.value=number.value=String(n);mutate({[key]:n});});
 }
 enabled.addEventListener('change',()=>mutate({enabled:enabled.checked}));illuminateScene.addEventListener('change',()=>mutate({illuminateScene:illuminateScene.checked}));dynamicDistance?.addEventListener('change',()=>mutate({dynamicDistance:dynamicDistance.checked}));
 by('light-close').addEventListener('click',()=>{closeEditor();markerKey=listKey='';schedule();});
 by('light-remove').addEventListener('click',()=>{if(!canEdit()||!current())return;const scene=getScene();scene.lights=scene.lights.filter(l=>l.id!==selected);editorPositions.delete(editorPositionKey());closeEditor();schedule();});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&canEdit()&&(selected||dockSwitch.requested('lights'))){if(selected){closeEditor();markerKey=listKey='';schedule();}else dockSwitch.request('lights',false);e.preventDefault();e.stopImmediatePropagation();}},true);
 window.addEventListener('blur',()=>{drag=null;paletteDrag=null;endAim();endSoftness();finishEditorDrag();schedule();});
 return {schedule,refresh,setRole,setLoading,requestDock:dockSwitch.request,requested:dockSwitch.requested,get applyingDock(){return applyingDock;}};
}
const api={isDistanceDynamic,distanceFalloff,distanceGradient,STATIC_DISTANCE_EDGE_RATIO,clampEditorPosition,initialEditorPosition,editorLinkEndpoints,validate,validateList,prepare,sample,createDockSwitch,create,insideBeam,angularFalloff,INNER_CONE_RATIO,OUTER_CONE_RATIO,DEFAULT_SOFTNESS,coneProfile,focalMask,focalClip,focalTip,focalAim,focalSoftnessPoint,focalSoftnessAt,focalSoftnessTrack,focalOutline,tokenLightPatch,tokenLightLayers,MAX_LIGHTS,MAX_RADIUS,MIN_APERTURE,MAX_APERTURE};if(typeof module==='object')module.exports=api;else root.CombatLighting=api;
})(globalThis);
