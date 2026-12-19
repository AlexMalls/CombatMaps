// Radial and focal illumination with non-accumulating, height-dependent cast shadows.
(function(root){
'use strict';
const MAX_LIGHTS=128,MAX_RADIUS=100,MIN_APERTURE=1,MAX_APERTURE=180,MAX_RECT_SIZE=100,DEFAULT_RECT_WIDTH=8,DEFAULT_RECT_HEIGHT=6;
const radians=degrees=>degrees*Math.PI/180;
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};
// Uniform mode retains a short, smooth radial falloff at the outermost 8%.
// Missing fields in older projects keep the original dynamic-distance behavior.
const STATIC_DISTANCE_EDGE_RATIO=.92;
function isDistanceDynamic(l){return l.type!=='cylindrical'&&l.dynamicDistance!==false;}
function distanceFalloff(l,distance){
 if(!(l.reach>0)||distance>=l.reach)return 0;
 const t=clamp(distance/l.reach,0,1);
 return smooth(isDistanceDynamic(l)?1-t:(1-t)/(1-STATIC_DISTANCE_EDGE_RATIO));
}
// Soft-light uses neutral gray as its no-op. Map the lamp color into the
// bright half of that curve, so color warms the existing surface instead of
// painting a pale veil over its albedo and fine texture.
const lightRGB=l=>[l.r,l.g,l.b].map(c=>Math.round(128+c*127/255)).join(',');
function distanceStops(l,opacity,scene=false){
 const rgb=lightRGB(l);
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
// A planar projection of the token's alpha silhouette. Height (0–100) affects
// only the projection, never the light itself. Older projects opt in by default.
const MAX_SHADOW_OPACITY=.72,DEFAULT_SHADOW_HEIGHT=50,DEFAULT_SHADOW_DEFINITION=80;
const castsShadows=l=>l.shadowEnabled!==false;
const staticShadows=l=>l.shadowStatic!==false;
// Legacy sources keep their current appearance until either slider is edited.
const getShadowIntensity=l=>l.shadowIntensity??l.intensity;
const getShadowPower=l=>l.shadowPower??(l.shadowIntensity!==undefined?l.shadowIntensity/100:l.power??l.intensity/100);
const hasDynamicDefinition=l=>l.type!=='cylindrical'&&l.shadowDynamicDefinition!==false;
// A cylindrical light is a rectangular field of parallel rays. The field
// and direction rotate together about its fixed center; size is local.
function rectangleAxes(l){
 const snap=n=>Math.abs(n)<1e-12?0:n;
 return [l.axisX??snap(Math.cos(radians(l.direction))),l.axisY??snap(Math.sin(radians(l.direction)))];
}
function rectanglePoint(l,x,y){const [u,v]=rectangleAxes(l);return {x:l.x+u*x-v*y,y:l.y+v*x+u*y};}
function rectangleLocal(l,x,y){const [u,v]=rectangleAxes(l),dx=x-l.x,dy=y-l.y;return {x:u*dx+v*dy,y:-v*dx+u*dy};}
function rectangleBounds(l,cell){
 const width=l.width*cell,height=l.height*cell,left=l.x-width/2,top=l.y-height/2;
 const corners=[[-width/2,-height/2],[width/2,-height/2],[width/2,height/2],[-width/2,height/2]].map(([x,y])=>rectanglePoint(l,x,y));
 return {left,top,right:left+width,bottom:top+height,width,height,corners};
}
function rectangleFeather(l){return .25*clamp((l.softness??DEFAULT_SOFTNESS)/100,0,1);}
function rectangleFalloff(l,x,y){
 const q=l.area;if(!q)return 0;
 const p=rectangleLocal(l,x,y),dx=q.width/2-Math.abs(p.x),dy=q.height/2-Math.abs(p.y);
 if(dx<-1e-9||dy<-1e-9)return 0;
 const f=rectangleFeather(l);if(f===0)return 1;
 return smooth(dx/(f*q.width))*smooth(dy/(f*q.height));
}
function rectangleContains(l,rect,inset=0){
 const q=l.area,[u,v]=rectangleAxes(l),p=rectangleLocal(l,rect.left+rect.width/2,rect.top+rect.height/2);
 return Math.abs(p.x)+(Math.abs(u)*rect.width+Math.abs(v)*rect.height)/2<=q.width*(.5-inset)+1e-9&&Math.abs(p.y)+(Math.abs(v)*rect.width+Math.abs(u)*rect.height)/2<=q.height*(.5-inset)+1e-9;
}
function rectangleIntersection(l,rect){
 const q=l.area,[u,v]=rectangleAxes(l),p=rectangleLocal(l,rect.left+rect.width/2,rect.top+rect.height/2);
 // Separating-axis reject in the rotated light frame and the map frame.
 const hw=rect.width/2,hh=rect.height/2,a=q.width/2,b=q.height/2,eps=1e-9;
 if(Math.abs(p.x)>=a+Math.abs(u)*hw+Math.abs(v)*hh-eps||Math.abs(p.y)>=b+Math.abs(v)*hw+Math.abs(u)*hh-eps||
    Math.abs(rect.left+hw-l.x)>=hw+Math.abs(u)*a+Math.abs(v)*b-eps||
    Math.abs(rect.top+hh-l.y)>=hh+Math.abs(v)*a+Math.abs(u)*b-eps)return null;
 let points=[[0,0],[rect.width,0],[rect.width,rect.height],[0,rect.height]];
 const dx=rect.left-l.x,dy=rect.top-l.y;
 for(const [nx,ny,margin] of [[u,v,a],[-u,-v,a],[-v,u,b],[v,-u,b]]){
  points=clipHalfPlane(points,nx,ny,margin+nx*dx+ny*dy);if(points.length<3)return null;
 }
 return points;
}
function rectangleMask(l,left,top,width,height,local=false){
 const q=l.area,f=rectangleFeather(l);if(!f)return null;
 const [u,v]=local?[1,0]:rectangleAxes(l),direction=local?0:l.direction;
 // CSS linear-gradient measures pixel stops from the projection of the
 // box's extreme corner, not from its top-left when the angle is diagonal.
 const axis=(nx,ny,angle,size)=>{
  const start=nx*(l.x-left)+ny*(l.y-top)-Math.min(0,nx*width)-Math.min(0,ny*height)-size/2;
  const stops=[];for(let i=0;i<=6;i++)stops.push('rgba(0,0,0,'+fmt(smooth(i/6))+') '+fmt(start+size*f*i/6)+'px');
  stops.push('#000 '+fmt(start+size*(1-f))+'px');
  for(let i=1;i<=6;i++)stops.push('rgba(0,0,0,'+fmt(smooth(1-i/6))+') '+fmt(start+size*(1-f+f*i/6))+'px');
  return 'linear-gradient('+((angle%360+360)%360)+'deg, '+stops.join(', ')+')';
 };
 return axis(u,v,direction+90,q.width)+', '+axis(-v,u,direction+180,q.height);
}
function solidGradient(l,opacity){const c='rgba('+lightRGB(l)+','+fmt(l.power*opacity)+')';return 'linear-gradient('+c+','+c+')';}
function rectanglePatch(l,rect){
 const points=rectangleIntersection(l,rect);if(!points)return null;
 const clip=rectangleContains(l,rect)?null:'polygon('+points.map(([x,y])=>fmt(clamp(x/rect.width,0,1)*100)+'% '+fmt(clamp(y/rect.height,0,1)*100)+'%').join(',')+')';
 const f=rectangleFeather(l),mask=f&&!rectangleContains(l,rect,f)?rectangleMask(l,rect.left,rect.top,rect.width,rect.height):null;
 return {id:l.id,gradient:solidGradient(l,.72),clip,mask,...(mask?{maskComposite:'intersect'}:{})};
}
// Polar direction uses the same map coordinates as the focal light.
function rectangleAim(l,p){const dx=p.x-l.x,dy=p.y-l.y;return Math.hypot(dx,dy)<1e-6?l.direction:(Math.round(Math.atan2(dy,dx)*180/Math.PI)+360)%360;}
function rectangleTip(l,scale){const a=radians(l.direction),r=54/Math.max(.05,scale);return {x:l.x+Math.cos(a)*r,y:l.y+Math.sin(a)*r};}
function rectangleCorner(l,cell){return rectanglePoint(l,l.width*cell/2,l.height*cell/2);}
function rectangleResize(l,p,cell){const q=rectangleLocal(l,p.x,p.y);return {width:clamp(Math.round(2*q.x/cell),1,MAX_RECT_SIZE),height:clamp(Math.round(2*q.y/cell),1,MAX_RECT_SIZE)};}
function shadowProjection(l,rect){
 const power=getShadowPower(l);
 if(!castsShadows(l)||!(power>0&&l.reach>0&&rect.width>0&&rect.height>0))return null;
 const cx=rect.left+rect.width/2,cy=rect.top+rect.height/2,dx=cx-l.x,dy=cy-l.y,distance=Math.hypot(dx,dy),size=Math.min(rect.width,rect.height);
 if(l.type==='cylindrical'){
  const overlap=rectangleIntersection(l,rect);if(!overlap)return null;
  const center=overlap.reduce((p,q)=>[p[0]+q[0]/overlap.length,p[1]+q[1]/overlap.length],[rect.left,rect.top]);
  const strength=Math.max(rectangleFalloff(l,cx,cy),.5*rectangleFalloff(l,center[0],center[1]));
  const opacity=MAX_SHADOW_OPACITY*power*strength;if(opacity<.002)return null;
  const height=clamp((l.shadowHeight??DEFAULT_SHADOW_HEIGHT)/100,0,1),length=size*(.07+4.5*(1-height)**2);
  const definition=clamp((l.shadowDefinition??DEFAULT_SHADOW_DEFINITION)/100,0,1),blur=size*.20*(1-definition)**1.5;
  const u=l.axisX,v=l.axisY,anchorX=cx,anchorY=rect.top+rect.height;
  return {x:anchorX+u*length,y:anchorY+v*length,anchorX,anchorY,u,v,length,blur,opacity};
 }
 if(distance<1e-6||distance>=l.reach+Math.hypot(rect.width,rect.height)/2)return null;
 let strength=distanceFalloff(l,distance)*angularFalloff(l,dx,dy,distance);
 // A light grazing the token may miss its center but still cast a partial shadow.
 if(strength<.002)for(const a of [-.4,0,.4])for(const b of [-.4,0,.4]){
  const x=dx+a*rect.width,y=dy+b*rect.height,d=Math.hypot(x,y);
  strength=Math.max(strength,.5*distanceFalloff(l,d)*angularFalloff(l,x,y,d));
 }
 const opacity=MAX_SHADOW_OPACITY*power*strength;if(opacity<.002)return null;
 const u=dx/distance,v=dy/distance,height=clamp((l.shadowHeight??DEFAULT_SHADOW_HEIGHT)/100,0,1);
 // Near-overhead sources give a short contact cast; low sources produce a
 // longer cast, with a finite length for large maps/near-horizontal lights.
 const length=Math.min(size*(.07+4.5*(1-height)**2),distance*(.07+1.8*(1-height)**2),Math.max(0,l.reach-distance)+size/2);
 const definition=hasDynamicDefinition(l)?1-.9*clamp(distance/l.reach,0,1):clamp((l.shadowDefinition??DEFAULT_SHADOW_DEFINITION)/100,0,1);
 const blur=size*.20*(1-definition)**1.5;
 const anchorX=cx,anchorY=rect.top+rect.height;
 return {x:anchorX+u*length,y:anchorY+v*length,anchorX,anchorY,u,v,length,blur,opacity};
}
// The supplied soldiers artwork contains a formation rather than one upright
// figure. These normalized head/ground contacts follow the original artwork;
// each visible figure gets its own fixed pivot, even when their alpha overlaps.
const SOLDIER_CONTACTS=[
 [44,137,64,239],[132,98,130,180],[225,118,235,216],[304,83,307,204],
 [403,117,391,225],[475,112,479,190],[549,130,558,222],
 [47,278,45,362],[115,207,113,296],[197,219,204,321],[279,225,278,315],
 [335,253,333,408],[427,228,444,330],[514,213,536,308],
 [138,324,126,414],[242,333,226,437],[505,332,505,427],[45,388,50,494],
 [154,444,164,575],[280,456,270,580],[382,401,389,587],[554,432,568,573]
].map(([hx,hy,fx,fy])=>({hx:hx/600,hy:hy/599,fx:fx/600,fy:fy/599}));
// Tropa_Leve is a 36-person animated formation. Connected alpha alone
// merges many adjacent troops (20 blobs in the poster). Map each real head
// and ground contact in the source artwork, independently of light height,
// animation frame, and the overview/detail raster resolution.
const TROPA_LEVE_CONTACTS=[
 [57,75,84,185],[142,142,137,246],[190,106,203,209],[278,96,291,197],[365,64,361,145],[423,44,429,146],
 [476,110,505,206],[558,89,572,171],[636,85,656,174],[742,66,751,163],[706,153,716,241],[796,147,822,276],
 [390,145,394,273],[66,207,62,304],[190,235,188,347],[263,205,271,300],[325,256,333,390],[452,238,461,366],
 [549,182,565,291],[646,201,659,309],[775,251,782,345],[93,309,63,455],[155,376,163,506],[243,305,243,416],
 [414,352,406,490],[527,290,540,400],[623,306,625,409],[706,323,720,434],[805,355,812,461],[96,477,114,626],
 [238,488,245,637],[300,414,303,527],[365,503,369,613],[487,415,474,627],[646,419,648,564],[746,430,753,621]
].map(([hx,hy,fx,fy])=>({hx:(hx+.5)/864,hy:(hy+.5)/648,fx:(fx+.5)/864,fy:(fy+.5)/648}));
// The square 896×896 replacement artwork has a different arrangement of
// 22 soldiers. These points were measured on its actual 550px poster preview.
const SOLDADOS_ANIMADO_CONTACTS=[
 [48,119,54,218],[127,90,125,178],[210,108,210,192],[282,75,282,190],
 [368,109,363,212],[428,102,433,184],[495,116,506,209],[109,186,109,290],
 [181,196,185,310],[254,198,254,284],[392,202,405,306],[471,194,488,295],
 [56,255,45,343],[123,287,115,385],[223,297,222,412],[300,232,300,357],
 [462,293,461,403],[54,350,48,462],[137,401,151,527],[259,407,247,535],
 [344,358,348,534],[505,406,518,527]
].map(([hx,hy,fx,fy])=>({hx:(hx+.5)/550,hy:(hy+.5)/550,fx:(fx+.5)/550,fy:(fy+.5)/550}));
function formationContacts(src){
 if(typeof src!=='string')return null;
 let path=src.split(/[?#]/)[0];try{path=decodeURIComponent(path);}catch{}
 return /(?:^|\/)Soldados 01 PNG\.png$/i.test(path)?SOLDIER_CONTACTS:/(?:^|\/)Tropa_Leve\.webp$/i.test(path)?TROPA_LEVE_CONTACTS:/(?:^|\/)Soldados 01 Animado\.webp$/i.test(path)?SOLDADOS_ANIMADO_CONTACTS:null;
}
function pointSegmentDistance(x,y,c,aspect=1){
 const dx=(c.fx-c.hx)*aspect,dy=c.fy-c.hy,ox=(x-c.hx)*aspect,oy=y-c.hy,t=clamp((ox*dx+oy*dy)/(dx*dx+dy*dy||1),0,1);
 return (ox-t*dx)**2+(oy-t*dy)**2;
}
// Preserve the whole equipment/body silhouette of a separated soldier.
// For touching silhouettes, retain the nearest-body partition, rather than
// allowing one connected mass to acquire a single foot at its bottom.
function refineFormationLabels(alpha,w,h,labels,contacts){
 const regions=new Int32Array(w*h);regions.fill(-1);const queue=new Int32Array(w*h),owners=[];
 for(let seed=0;seed<regions.length;seed++){
  if(regions[seed]>=0||alpha[seed*4+3]<96)continue;
  const id=owners.length;owners.push(new Set());let head=0,tail=1;queue[0]=seed;regions[seed]=id;
  while(head<tail){
   const i=queue[head++],x=i%w,y=Math.floor(i/w);
   for(let yy=Math.max(0,y-1);yy<=Math.min(h-1,y+1);yy++)for(let xx=Math.max(0,x-1);xx<=Math.min(w-1,x+1);xx++){
    const j=yy*w+xx;if(regions[j]<0&&alpha[j*4+3]>=96){regions[j]=id;queue[tail++]=j;}
   }
  }
 }
 for(let i=0;i<contacts.length;i++){
  const c=contacts[i];for(const t of [0,.15,.35,.58,.8,1]){
   const x=clamp(Math.floor((c.hx+(c.fx-c.hx)*t)*w),0,w-1),y=clamp(Math.floor((c.hy+(c.fy-c.hy)*t)*h),0,h-1),region=regions[y*w+x];
   if(region>=0)owners[region].add(i);
  }
 }
 const single=owners.map(set=>set.size===1?set.values().next().value:-1);
 for(let i=0;i<regions.length;i++){const owner=single[regions[i]];if(owner>=0)labels[i]=owner;}
 // If a moving foot leaves its reference pixel, snap only within that
 // soldier's small local contact neighborhood, never to a neighboring body.
 return contacts.map((c,i)=>{
  const x=clamp(Math.floor(c.fx*w),0,w-1),y=clamp(Math.floor(c.fy*h),0,h-1),radius=Math.max(1,Math.min(4,Math.ceil((c.fy-c.hy)*h*.075)));
  if(alpha[(y*w+x)*4+3]>=96&&labels[y*w+x]===i)return c;
  let best=Infinity,foot=null;
  for(let yy=Math.max(0,y-radius);yy<=Math.min(h-1,y+radius);yy++)for(let xx=Math.max(0,x-radius);xx<=Math.min(w-1,x+radius);xx++){
   const j=yy*w+xx;if(labels[j]!==i||alpha[j*4+3]<96)continue;
   const dist=(xx+.5-c.fx*w)**2+(yy+.5-c.fy*h)**2;if(dist<best){best=dist;foot={...c,fx:(xx+.5)/w,fy:(yy+.5)/h};}
  }
  return foot||c;
 });
}
// Build ownership and ground contacts from the poster once, never from the
// current animated alpha. A transient one-pixel connection between a spear
// and a neighboring soldier must not transfer the spear to another pivot.
function createFormationLayout(alpha,w,h,contacts,aspect=w/h){
 const labels=new Uint8Array(w*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  let best=Infinity,index=0;
  for(let i=0;i<contacts.length;i++){const d=pointSegmentDistance((x+.5)/w,(y+.5)/h,contacts[i],aspect);if(d<best){best=d;index=i;}}
  labels[y*w+x]=index;
 }
 return stabilizeFormationLayout(alpha,w,h,labels,contacts);
}
function stabilizeFormationLayout(alpha,w,h,labels,contacts){
 if(!alpha)return {width:w,height:h,labels,contacts};
 const feet=refineFormationLabels(alpha,w,h,labels,contacts);
 // Extend each reference silhouette a few pixels into transparent space.
 // Small gestures then retain their original ownership as well.
 const radius=Math.max(1,Math.round(Math.max(w,h)*.015)),reference=labels.slice();
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*w+x;if(alpha[i*4+3]>=96)continue;
  let best=radius*radius+1,owner=reference[i];
  for(let yy=Math.max(0,y-radius);yy<=Math.min(h-1,y+radius);yy++)for(let xx=Math.max(0,x-radius);xx<=Math.min(w-1,x+radius);xx++){
   const j=yy*w+xx,d=(xx-x)**2+(yy-y)**2;
   if(d<best&&alpha[j*4+3]>=96){best=d;owner=reference[j];}
  }
  labels[i]=owner;
 }
 return {width:w,height:h,labels,contacts:feet};
}
// Extract separate alpha components for arbitrary readable artwork. The pivot
// is an actual opaque pixel on the lower contour, not the transparent box.
function alphaContacts(data,w,h){
 const seen=new Uint8Array(w*h),queue=new Int32Array(w*h),components=[];
 for(let seed=0;seed<w*h;seed++){
  if(seen[seed]||data[seed*4+3]<96)continue;
  let head=0,tail=1,left=w,right=0,top=h,bottom=0,sx=0;queue[0]=seed;seen[seed]=1;
  while(head<tail){
   const i=queue[head++],x=i%w,y=Math.floor(i/w);left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);sx+=x;
   for(let yy=Math.max(0,y-1);yy<=Math.min(h-1,y+1);yy++)for(let xx=Math.max(0,x-1);xx<=Math.min(w-1,x+1);xx++){
    const j=yy*w+xx;if(!seen[j]&&data[j*4+3]>=96){seen[j]=1;queue[tail++]=j;}
   }
  }
  if(tail<Math.max(5,w*h*.0015))continue;
  let foot=queue[0],score=Infinity;const mean=sx/tail,band=Math.max(1,(bottom-top)*.05);
  for(let j=0;j<tail;j++){const i=queue[j],x=i%w,y=Math.floor(i/w);if(y<bottom-band)continue;const d=(x-mean)**2+(bottom-y)**2*4;if(d<score){score=d;foot=i;}}
  components.push({hx:(mean+.5)/w,hy:(top+.5)/h,fx:(foot%w+.5)/w,fy:(Math.floor(foot/w)+.5)/h,area:tail,left,right,top,bottom});
 }
 components.sort((a,b)=>b.area-a.area);return components.filter(c=>c.area>=components[0]?.area*.035).slice(0,64);
}
// Infer figures from the opaque body cores, rather than treating touching
// capes/shields/spears as one connected character. The only input is the
// canonical poster alpha; filenames, animation phases and zoom are irrelevant.
function inferFormationLayout(alpha,w,h,components=alphaContacts(alpha,w,h)){
 if(!alpha||w<12||h<12)return null;
 const field=alphaDistanceField(alpha,w,h),minSide=Math.min(w,h);
 let maximum=0;for(const v of field)if(v>maximum)maximum=v;
 // A single substantial torso (e.g. a giant) must not turn into a troop.
 if(maximum<6||maximum/3>minSide*.22)return null;
 const threshold=Math.max(6,minSide*.027*3,maximum*.34),candidates=[];
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*w+x,r=field[i];if(r<threshold)continue;
  let peak=true;
  for(let yy=Math.max(0,y-2);yy<=Math.min(h-1,y+2)&&peak;yy++)for(let xx=Math.max(0,x-2);xx<=Math.min(w-1,x+2);xx++)if(field[yy*w+xx]>r){peak=false;break;}
  if(peak)candidates.push({x,y,r:r/3});
 }
 candidates.sort((a,b)=>b.r-a.r||a.y-b.y||a.x-b.x);
 const cores=[];
 for(const c of candidates){
  // Thick adjacent bodies stay independent, thin weapons never seed a cast.
  if(cores.every(p=>(c.x-p.x)**2+(c.y-p.y)**2>(1.52*Math.max(c.r,p.r))**2))cores.push(c);
  if(cores.length===64)break;
 }
 // Only split a crowded connected silhouette with several plausible bodies.
 // Already separated figures use their exact alpha components.
 if(cores.length<4||cores.length<components.length+2)return null;
 const radii=cores.map(c=>c.r).sort((a,b)=>a-b),median=radii[Math.floor(radii.length/2)];
 if(median<minSide*.022||radii.at(-1)>median*2.6)return null;
 const spanX=Math.max(...cores.map(c=>c.x))-Math.min(...cores.map(c=>c.x));
 const spanY=Math.max(...cores.map(c=>c.y))-Math.min(...cores.map(c=>c.y));
 if(spanX<minSide*.18||spanY<minSide*.18)return null;
 // Assign artwork to nearest torso on a slightly vertically elongated grid.
 // This keeps a spear or cape in the same soldier's partition throughout a loop.
 const labels=new Uint8Array(w*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  let nearest=Infinity,owner=0;
  for(let k=0;k<cores.length;k++){
   const c=cores[k],dx=x-c.x,dy=y-c.y,score=dx*dx+.82*dy*dy;
   if(score<nearest){nearest=score;owner=k;}
  }
  labels[y*w+x]=owner;
 }
 const contacts=cores.map((c,k)=>{
  // Estimate the visible lower contour close to each torso's centerline.
  // Thin protrusions do not move the base to the end of a weapon.
  let footX=c.x,footY=c.y,best=-Infinity;
  const half=Math.max(2,c.r*.82),far=Math.min(h-1,Math.ceil(c.y+c.r*1.8));
  for(let y=c.y;y<=far;y++)for(let x=Math.max(0,Math.floor(c.x-half));x<=Math.min(w-1,Math.ceil(c.x+half));x++){
   const i=y*w+x;if(labels[i]!==k||alpha[i*4+3]<96||field[i]<Math.max(3,c.r*.32))continue;
   const score=y-.52*Math.abs(x-c.x);if(score>best){best=score;footX=x;footY=y;}
  }
  const headY=Math.max(0,Math.min(footY-1,c.y-c.r*.9));
  return {hx:(c.x+.5)/w,hy:(headY+.5)/h,fx:(footX+.5)/w,fy:(footY+.5)/h};
 });
 return stabilizeFormationLayout(alpha,w,h,labels,contacts);
}
// Project relative to the ground contact, never relative to the sprite center.
// The screen-up axis becomes the cast direction. The perpendicular width is
// independent of light height; only the longitudinal axis changes.
// Rotate the ground contact in the map, not the light direction. Source
// head-to-foot coordinates remain in the original artwork for upright casts.
function rotationAxes(rotation=0){
 switch((Number(rotation)||0)%360){case 90:return [0,1];case 180:return [-1,0];case 270:return [0,-1];default:return [1,0];}
}
function rotateContact(fit,x,y){
 if(!fit.rotation)return {x:fit.left+x*fit.width,y:fit.top+y*fit.height};
 const [c,s]=rotationAxes(fit.rotation),dx=(x-.5)*fit.width,dy=(y-.5)*fit.height;
 return {x:fit.left+fit.width/2+c*dx-s*dy,y:fit.top+fit.height/2+s*dx+c*dy};
}
function rotatedFit(fit){
 if(!rotationAxes(fit.rotation)[0])return {...fit,left:fit.left+(fit.width-fit.height)/2,top:fit.top+(fit.height-fit.width)/2,width:fit.height,height:fit.width};
 return fit;
}
function shadowModeFor(src,mode='auto'){
 if(mode==='top-down'||mode==='upright')return mode;
 let path=String(src||'').split(/[?#]/)[0];try{path=decodeURIComponent(path);}catch{}
 // Known overhead assets. Other artwork keeps the original upright/formation
 // behavior unless explicitly set to overhead in the catalog.
 return /(?:^|\/)(?:Token[_ -])?Gigante[_ -](?:de[_ -]Pedra|do[_ -]Fogo)(?:[_ -]Repouso)?\.(?:webp|png|gif)$/i.test(path)?'top-down':'upright';
}
// Find a stable point in the thick body, ignoring a thin hammer, sword or
// transparent margins. A chamfer distance transform is built once per asset.
function alphaDistanceField(alpha,w,h){
 const d=new Uint16Array(w*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*w+x;d[i]=alpha[i*4+3]<96?0:Math.min(30000,3*(Math.min(x+1,y+1,w-x,h-y)));
 }
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;if(x)d[i]=Math.min(d[i],d[i-1]+3);if(y){d[i]=Math.min(d[i],d[i-w]+3);if(x)d[i]=Math.min(d[i],d[i-w-1]+4);if(x+1<w)d[i]=Math.min(d[i],d[i-w+1]+4);}}
 for(let y=h-1;y>=0;y--)for(let x=w-1;x>=0;x--){const i=y*w+x;if(x+1<w)d[i]=Math.min(d[i],d[i+1]+3);if(y+1<h){d[i]=Math.min(d[i],d[i+w]+3);if(x)d[i]=Math.min(d[i],d[i+w-1]+4);if(x+1<w)d[i]=Math.min(d[i],d[i+w+1]+4);}}
 return d;
}
function topDownContact(alpha,w,h){
 const d=alphaDistanceField(alpha,w,h);
 let best=0;for(let i=1;i<d.length;i++)if(d[i]>d[best]||(d[i]===d[best]&&Math.hypot(i%w+.5-w/2,Math.floor(i/w)+.5-h/2)<Math.hypot(best%w+.5-w/2,Math.floor(best/w)+.5-h/2)))best=i;
 if(!d[best])return {fx:.5,fy:.5,radius:.03};
 return {fx:(best%w+.5)/w,fy:(Math.floor(best/w)+.5)/h,radius:Math.max(.005,(d[best]/3-1)/Math.min(w,h))};
}
function projectTopDownPart(p,l,fit,part){
 const anchor=rotateContact(fit,part.fx,part.fy),dx=anchor.x-l.x,dy=anchor.y-l.y,distance=Math.hypot(dx,dy);
 const u=l.type==='cylindrical'?p.u:distance>1e-6?dx/distance:p.u,v=l.type==='cylindrical'?p.v:distance>1e-6?dy/distance:p.v;
 const [co,si]=rotationAxes(fit.rotation),size=Math.min(fit.width,fit.height),length=p.length,k=length/Math.max(1,size);
 // Stretch in ray direction, leaving a solid source pixel anchored inside
 // the body's ground contact. The cap keeps that inverse point in the body.
 const shift=Math.min(length*.55,(1+k)*part.radius*size*.8),ax=anchor.x+u*shift,ay=anchor.y+v*shift;
 const aa=1+k*u*u,bb=k*u*v,dd=1+k*v*v,a=aa*co+bb*si,b=bb*co+dd*si,c=-aa*si+bb*co,d=-bb*si+dd*co;
 const x0=-part.fx*fit.width,y0=-part.fy*fit.height,x1=x0+fit.width,y1=y0+fit.height;
 const corners=[[x0,y0],[x1,y0],[x0,y1],[x1,y1]].map(([x,y])=>[ax+a*x+c*y,ay+b*x+d*y]);
 return {ax,ay,anchorX:anchor.x,anchorY:anchor.y,rayU:u,rayV:v,contactRadius:part.radius*size,a,b,c,d,x0,y0,width:fit.width,height:fit.height,length,left:Math.min(...corners.map(q=>q[0])),top:Math.min(...corners.map(q=>q[1])),right:Math.max(...corners.map(q=>q[0])),bottom:Math.max(...corners.map(q=>q[1]))};
}
function projectShadowPart(p,l,fit,part){
 if(part.topDown)return projectTopDownPart(p,l,fit,part);
 const anchor=rotateContact(fit,part.fx,part.fy),ax=anchor.x,ay=anchor.y,dx=ax-l.x,dy=ay-l.y,distance=Math.hypot(dx,dy);
 const u=l.type==='cylindrical'?p.u:distance>1e-6?dx/distance:p.u,v=l.type==='cylindrical'?p.v:distance>1e-6?dy/distance:p.v;
 const bodyHeight=Math.max(fit.height*.04,(part.fy-part.hy)*fit.height);
 const reference=part.referenceHeight||1;
 const length=p.length*clamp((part.fy-part.hy)/reference,.08,1.6)+bodyHeight*.12;
 const stretch=length/bodyHeight,a=v,b=-u,c=-u*stretch,d=-v*stretch;
 const x0=(part.left-part.fx)*fit.width,y0=(part.top-part.fy)*fit.height,x1=(part.right-part.fx)*fit.width,y1=Math.min(0,(part.bottom-part.fy)*fit.height);
 const corners=[[x0,y0],[x1,y0],[x0,y1],[x1,y1]].map(([x,y])=>[ax+a*x+c*y,ay+b*x+d*y]);
 return {ax,ay,a,b,c,d,x0,y0,width:x1-x0,height:y1-y0,length,left:Math.min(...corners.map(c=>c[0])),top:Math.min(...corners.map(c=>c[1])),right:Math.max(...corners.map(c=>c[0])),bottom:Math.max(...corners.map(c=>c[1]))};
}

function shadowViewport(world,bounds,camera,scale,pixelRatio=1,quality=1){
 if(!(scale>0&&bounds.width>0&&bounds.height>0))return null;
 const left=Math.max(0,Math.floor(-camera.x/scale)),top=Math.max(0,Math.floor(-camera.y/scale));
 const right=Math.min(world.width,Math.ceil((bounds.width-camera.x)/scale)),bottom=Math.min(world.height,Math.ceil((bounds.height-camera.y)/scale));
 const width=right-left,height=bottom-top;if(!(width>0&&height>0))return null;
 // Only rasterize the visible map; limit both dimensions and total pixel count.
 const ratio=Math.min(2,Math.max(.1,scale*pixelRatio)*quality,2048/Math.max(width,height),Math.sqrt(3000000/(width*height)));
 return {left,top,width,height,ratio,pixelWidth:Math.ceil(width*ratio),pixelHeight:Math.ceil(height*ratio)};
}
// Mobile shadows are stored in world coordinates, not in camera coordinates.
 // A camera pan/pinch can therefore reuse the SAME raster, including the
 // previously offscreen area, without invalidating casts or token blockers.
function shadowWorldViewport(world,quality=.62,maxPixels=900000,maxSide=1536){
 const width=world.width,height=world.height;
 if(!Number.isFinite(width)||!Number.isFinite(height)||!(width>0&&height>0&&quality>0))return null;
 const ratio=Math.min(quality,maxSide/Math.max(width,height),Math.sqrt(maxPixels/(width*height)));
 return {left:0,top:0,width,height,ratio,pixelWidth:Math.max(1,Math.ceil(width*ratio)),pixelHeight:Math.max(1,Math.ceil(height*ratio))};
}
// A second, padded world-space raster is requested only after the camera
// settles. Its pixels follow screen magnification, not the size of the map.
function shadowDetailViewport(world,bounds,camera,scale,dpr,base,coarse=false,compatibility=false,previous=null){
 if(!base||!(scale>0&&bounds.width>0&&bounds.height>0))return null;
 const x0=clamp(-camera.x/scale,0,world.width),y0=clamp(-camera.y/scale,0,world.height);
 const x1=clamp((bounds.width-camera.x)/scale,0,world.width),y1=clamp((bounds.height-camera.y)/scale,0,world.height);
 if(x1<=x0||y1<=y0)return null;
 const px=(x1-x0)*.12,py=(y1-y0)*.12;
 const left=Math.max(0,Math.floor(x0-px)),top=Math.max(0,Math.floor(y0-py));
 const width=Math.min(world.width,Math.ceil(x1+px))-left,height=Math.min(world.height,Math.ceil(y1+py))-top;
 const maxPixels=coarse?(compatibility?850000:1500000):(compatibility?1700000:3200000),maxSide=coarse?1800:2560;
 const desired=Math.min(scale*Math.min(dpr||1,coarse?1.5:2),coarse?6:8,maxSide/Math.max(width,height),Math.sqrt(maxPixels/(width*height)));
 const ratio=Math.floor(desired*16)/16;
 if(ratio<base.ratio*1.25)return null;
 const maskLimit=coarse?512:768;
 if(previous&&previous.maskLimit===maskLimit&&previous.left+previous.width<=world.width&&previous.top+previous.height<=world.height&&previous.left<=x0&&previous.top<=y0&&previous.left+previous.width>=x1&&previous.top+previous.height>=y1&&previous.ratio>=ratio*.88&&previous.ratio<=ratio*1.5)return previous;
 return {left,top,width,height,ratio,pixelWidth:Math.ceil(width*ratio),pixelHeight:Math.ceil(height*ratio),maskLimit};
}
function shadowIntersects(rect,view,margin=0){return rect.left+rect.width+margin>=view.left&&rect.top+rect.height+margin>=view.top&&rect.left-margin<=view.left+view.width&&rect.top-margin<=view.top+view.height;}
// Retain a caster outside the camera when its projected shadow might enter
// it. This same conservative test is used by the rasterizer before decoding.
function detailShadowTokens(lights,tokens,view){
 if(!view)return [];
 return tokens.filter(({rect,image,rotation})=>{
  if(!image?.naturalWidth||!image.naturalHeight)return false;
  const fit=rotatedFit({...containedImageRect(rect,image),rotation});
  if(shadowIntersects(fit,view))return true;
  return lights.some(l=>{const p=shadowProjection(l,fit);return p&&shadowIntersects(fit,view,p.length*1.7+Math.max(fit.width,fit.height)+p.blur*3+2);});
 });
}
function containedImageRect(rect,image){
 const fit=Math.min(rect.width/image.naturalWidth,rect.height/image.naturalHeight),width=image.naturalWidth*fit,height=image.naturalHeight*fit;
 return {left:rect.left+(rect.width-width)/2,top:rect.top+(rect.height-height)/2,width,height};
}
// Composite onto opaque WHITE (neutral multiplication), using the canvas
// darken operation. Per pixel min(gray_a,gray_b) == max(shadow opacity).
// Do NOT blend transparent black stamps directly: that accumulates opacity.
// No pixel reads, so remote/cloud image assets remain usable without CORS.
// Multiplying a grey shadow into an opaque map is mathematically identical
// to overlaying black with alpha 1-grey. Bake this once for settled mobile
// frames, so WebKit need not run a backdrop blend pass on every camera frame.
function convertShadowAlpha(context,width,height){
 try{
  const frame=context.getImageData(0,0,width,height),pixels=frame.data;
  for(let i=0;i<pixels.length;i+=4){
   pixels[i+3]=Math.round(pixels[i+3]*(255-pixels[i])/255);
   pixels[i]=pixels[i+1]=pixels[i+2]=0;
  }
  context.putImageData(frame,0,0);return true;
 }catch{return false;} // A cross-origin Safari fallback may be tainted.
}
function createShadowRenderer(canvas,onChange=()=>{},{makeCanvas=()=>document.createElement('canvas'),cacheBytes=16*1024*1024,reuseParallel=false,normalBlend=false,maskLimit=256,maxSprites=96,maxAnimatedSprites=32}={}){
 const context=canvas.getContext('2d',{alpha:true}),stamp=makeCanvas(),scratch=stamp.getContext('2d'),coverage=makeCanvas(),coverageContext=coverage.getContext('2d'),cast=makeCanvas(),castContext=cast.getContext('2d'),sprites=new Map(),animatedSprites=new Map(),staticBase=makeCanvas(),staticContext=staticBase.getContext('2d'),staticBlockers=makeCanvas(),blockerContext=staticBlockers.getContext('2d');
 const castCache=new Map(),CAST_CACHE_BYTES=cacheBytes,templates=new Map(),TEMPLATE_BYTES=4*1024*1024;let castCacheBytes=0,castCacheScope='',templateBytes=0,templateBuilds=0,templateHits=0;
 let renderedKey='',staticKey='',staticDrawn=false,spriteRevision=0,lastStats={staticRebuilt:false,staticCasters:0,movingCasters:0};
 // Releasing backing stores explicitly avoids Safari retaining many discarded
 // canvases until the next garbage collection.
 function releaseTile(entry){entry.canvas.width=1;entry.canvas.height=1;}
 function clearCastCache(){for(const entry of castCache.values())releaseTile(entry);castCache.clear();castCacheBytes=0;}
 function clear(){renderedKey=staticKey=castCacheScope='';clearCastCache();for(const entry of templates.values())releaseTile(entry);templates.clear();templateBytes=0;canvas.hidden=true;}
 const blurAvailable=(()=>{
  if(!scratch||!('filter' in scratch))return false;
  try{
   scratch.save();scratch.filter='blur(2px)';scratch.fillStyle='#000';scratch.fillRect(12,12,4,4);
   // A browser may expose the property without implementing Canvas blur.
   const supported=scratch.getImageData(10,13,1,1).data[3]>0;
   scratch.restore();scratch.clearRect(0,0,stamp.width,stamp.height);return supported;
  }catch{try{scratch.restore();scratch.clearRect(0,0,stamp.width,stamp.height);}catch{}return false;}
 })();
 // Safari versions without CanvasRenderingContext2D.filter may clip an
 // off-canvas source before drawing its offset shadow. Blur the *actual*
 // alpha mask instead: a separable five-tap binomial kernel with additive
 // alpha, no pixel reads on cross-origin images, no off-canvas shadow.
 function portableBlur(w,h,blur,opacity){
  if(coverage.width<w)coverage.width=w;if(coverage.height<h)coverage.height=h;
  const ctx=coverageContext,weights=[1/16,4/16,6/16,4/16,1/16];
  ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);ctx.globalCompositeOperation='lighter';
  for(let i=0;i<5;i++){ctx.globalAlpha=weights[i];ctx.drawImage(cast,0,0,w,h,(i-2)*blur,0,w,h);}
  ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
  scratch.globalCompositeOperation='lighter';
  for(let i=0;i<5;i++){scratch.globalAlpha=opacity*weights[i];scratch.drawImage(coverage,0,0,w,h,0,(i-2)*blur,w,h);}
 }
 function buildMask(image,limit=maskLimit){
  const mask=makeCanvas(),available=image.bitmap?Math.max(image.bitmap.width,image.bitmap.height):Infinity,ratio=Math.min(1,limit/Math.max(image.naturalWidth,image.naturalHeight),available/Math.max(image.naturalWidth,image.naturalHeight));
  mask.width=Math.max(1,Math.round(image.naturalWidth*ratio));mask.height=Math.max(1,Math.round(image.naturalHeight*ratio));
  const ctx=mask.getContext('2d');if(!ctx)return null;
  try{ctx.drawImage(image.bitmap||image,0,0,mask.width,mask.height);}catch{return null;}
  ctx.globalCompositeOperation='source-in';ctx.fillStyle='#000';ctx.fillRect(0,0,mask.width,mask.height);
  return mask;
 }
 // Formation ownership does not change between animation frames. Reuse
 // its rasterized partitions; only the current frame alpha needs masking.
 const partitionPlans=new WeakMap();
 function partsFor(mask,contacts,layout=null){
  const w=mask.width,h=mask.height,formation=!!layout;
  if(!contacts?.length)contacts=[{hx:.5,hy:0,fx:.5,fy:1}];
  if(contacts.length===1){const c=contacts[0];return [{...c,referenceHeight:Math.max(.04,c.fy-c.hy),left:0,top:0,right:1,bottom:1,mask}];}
  const partitionScale=Math.min(1,256/Math.max(w,h));
  const partition=layout||createFormationLayout(null,Math.max(1,Math.round(w*partitionScale)),Math.max(1,Math.round(h*partitionScale)),contacts,1);
  let plans=partitionPlans.get(partition);
  if(!plans){plans=new Map();partitionPlans.set(partition,plans);}
  const key=w+'x'+h;
  let plan=plans.get(key);
  if(!plan){
   const {width:pw,height:ph,labels}=partition,groups=partition.contacts.map(c=>({...c,left:w,top:h,right:0,bottom:0}));
   const labelAt=(x,y)=>labels[Math.min(ph-1,Math.floor(y*ph/h))*pw+Math.min(pw-1,Math.floor(x*pw/w))];
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){const g=groups[labelAt(x,y)];g.left=Math.min(g.left,x);g.top=Math.min(g.top,y);g.right=Math.max(g.right,x+1);g.bottom=Math.max(g.bottom,y+1);}
   plan=groups.map((g,i)=>{
    g.bottom=Math.min(g.bottom,formation?Math.floor(g.fy*h)+1:Math.ceil(g.fy*h));
    const width=g.right-g.left,height=g.bottom-g.top;if(width<=0||height<=0)return null;
    const ownership=makeCanvas();ownership.width=width;ownership.height=height;
    const ctx=ownership.getContext('2d');if(!ctx)throw Error('Memória de sombra indisponível');
    const pixels=ctx.createImageData(width,height);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(labelAt(x+g.left,y+g.top)===i)pixels.data[(y*width+x)*4+3]=255;
    ctx.putImageData(pixels,0,0);
    return {g,ownership,width,height};
   }).filter(Boolean);
   if(formation){
    if(plans.size>=2){const oldest=plans.keys().next().value;for(const p of plans.get(oldest))p.ownership.width=p.ownership.height=1;plans.delete(oldest);}
    plans.set(key,plan);
   }
  }
  return plan.map(({g,ownership,width,height})=>{
   const part=formation?makeCanvas():ownership;
   if(formation){part.width=width;part.height=height;}
   const ctx=part.getContext('2d');if(!ctx)throw Error('Memória de sombra indisponível');
   if(formation)ctx.drawImage(ownership,0,0);
   ctx.globalCompositeOperation='destination-in';ctx.drawImage(mask,-g.left,-g.top);
   return {fx:g.fx,fy:g.fy,hx:g.hx,hy:g.hy,referenceHeight:1,left:g.left/w,top:g.top/h,right:g.right/w,bottom:g.bottom/h,mask:part};
  });
 }
 function analyzePoster(mask,known){
  let reduced=mask;try{
   if(Math.max(mask.width,mask.height)>256){const ratio=256/Math.max(mask.width,mask.height);reduced=makeCanvas();reduced.width=Math.max(1,Math.round(mask.width*ratio));reduced.height=Math.max(1,Math.round(mask.height*ratio));reduced.getContext('2d').drawImage(mask,0,0,reduced.width,reduced.height);}
   const w=reduced.width,h=reduced.height,alpha=reduced.getContext('2d').getImageData(0,0,w,h).data;
   if(known)return {contacts:known,layout:known===SOLDIER_CONTACTS?null:createFormationLayout(alpha,w,h,known)};
   const contacts=alphaContacts(alpha,w,h),inferred=inferFormationLayout(alpha,w,h,contacts);
   return inferred?{contacts:inferred.contacts,layout:inferred,formationBlurScale:clamp(inferred.contacts.map(c=>c.fy-c.hy).sort((a,b)=>a-b)[Math.floor(inferred.contacts.length/2)]*3,.25,1)}:{contacts,layout:contacts.length>1?createFormationLayout(alpha,w,h,contacts):null};
  }catch{return known?{contacts:known,layout:known===SOLDIER_CONTACTS?null:createFormationLayout(null,Math.min(256,mask.width),Math.min(256,mask.height),known)}:null;}
  finally{if(reduced!==mask)reduced.width=reduced.height=1;}
 }
 function evictSprite(cache,max){
  if(cache.size<=max)return;const key=cache.keys().next().value,value=cache.get(key);cache.delete(key);
  // Animated formations can own hundreds of small canvases even at overview
  // resolution. Release evicted backing stores instead of waiting for Safari GC.
  if(value){for(const layer of new Set([value.mask,...value.parts.map(p=>p.mask)]))layer.width=layer.height=1;}
  if(cache===sprites&&value?.layout){const plans=partitionPlans.get(value.layout);if(plans)for(const plan of plans.values())for(const p of plan)p.ownership.width=p.ownership.height=1;partitionPlans.delete(value.layout);}
 }
 function silhouette(image){
  const src=image.currentSrc||image.src;if(!image.complete||!image.naturalWidth||!image.naturalHeight)return null;
  const key=JSON.stringify([src,image.naturalWidth,image.naturalHeight]);
  if(image.frameId!==undefined){
   const frameKey=JSON.stringify([key,image.frameId]);if(animatedSprites.has(frameKey)){const value=animatedSprites.get(frameKey);animatedSprites.delete(frameKey);animatedSprites.set(frameKey,value);return value;}
   const base=silhouette(image.baseImage),mask=buildMask(image);if(!mask||!base)return base;
   const contacts=base.contacts||base.parts.map(({hx,hy,fx,fy})=>({hx,hy,fx,fy}));
   const value={mask,parts:partsFor(mask,contacts,base.layout),contacts,layout:base.layout,formationBlurScale:base.formationBlurScale,topContact:base.topContact};
   animatedSprites.set(frameKey,value);evictSprite(animatedSprites,maxAnimatedSprites);return value;
  }
  if(sprites.has(key)){const value=sprites.get(key);sprites.delete(key);sprites.set(key,value);return value;}
  const mask=buildMask(image);if(!mask)return null;
  const known=formationContacts(src),reference=(image.shadowReference||Math.max(mask.width,mask.height)>256)?buildMask(image.shadowReference||image,256)||mask:mask;
  const analysis=analyzePoster(reference,known);
  if(reference!==mask)reference.width=reference.height=1;
  const value={mask,parts:partsFor(mask,analysis?.contacts,analysis?.layout),contacts:analysis?.contacts,layout:analysis?.layout,formationBlurScale:analysis?.formationBlurScale,topContact:null};
  sprites.set(key,value);evictSprite(sprites,maxSprites);
  // A displayed CDN image may not have been CORS-loaded. Request an anonymous
  // poster solely for analysis; apply the same algorithm on Safari fallback.
  if(!analysis&&typeof src==='string'&&typeof root.Image==='function'){
   const copy=new root.Image();copy.crossOrigin='anonymous';copy.onload=()=>{
    if(sprites.get(key)!==value)return;
    const clean=buildMask(copy),sample=clean&&buildMask(copy,256),next=sample&&analyzePoster(sample,known);
    if(sample)sample.width=sample.height=1;
    if(!clean||!next?.contacts.length){if(clean)clean.width=clean.height=1;return;}
    // Invalidate any fallback projection/animated ownership from the unreadable poster.
    for(const layer of new Set([value.mask,...value.parts.map(p=>p.mask)]))layer.width=layer.height=1;
    value.mask=clean;value.contacts=next.contacts;value.layout=next.layout;value.formationBlurScale=next.formationBlurScale;value.parts=partsFor(clean,next.contacts,next.layout);value.topContact=null;
    for(const [k,entry] of animatedSprites)if(k.startsWith('['+JSON.stringify(key)+',')){for(const layer of new Set([entry.mask,...entry.parts.map(p=>p.mask)]))layer.width=layer.height=1;animatedSprites.delete(k);}
    spriteRevision++;renderedKey=staticKey='';onChange();
   };copy.src=src;
  }
  return value;
 }
 function castParts(image,sprite,mode){
  if(mode!=='top-down')return sprite.parts;
  const reference=image.baseImage?silhouette(image.baseImage)||sprite:sprite;
  if(!reference.topContact){let sample=reference.mask;try{
   // Both overview and zoomed detail infer the same poster contact at the
   // same resolution, rather than moving the contact as the mask changes LOD.
   const base=image.baseImage||image,poster=base.shadowReference||base;
   if(Math.max(sample.width,sample.height)>256)sample=buildMask(poster,256)||sample;
   const ctx=sample.getContext('2d');
   reference.topContact=topDownContact(ctx.getImageData(0,0,sample.width,sample.height).data,sample.width,sample.height);
  }catch{reference.topContact={fx:.5,fy:.5,radius:.03};}finally{if(sample!==reference.mask)sample.width=sample.height=1;}}
  return [{...reference.topContact,topDown:true,left:0,top:0,right:1,bottom:1,mask:sprite.mask}];
 }
 function drawProjection(target,q,fit,ratio,tx,ty){
  if(!(q.width>0&&q.height>0))return;
  if(q.part.topDown){
   // Prevent a stretched overhead silhouette from spilling toward the light.
   // The clipping line passes behind the fixed contact, under the body.
   target.save();target.setTransform(1,0,0,1,0,0);
   const u=q.rayU,v=q.rayV,back=q.contactRadius*.35*ratio,
    x=tx+(q.anchorX-q.ax)*ratio-u*back,y=ty+(q.anchorY-q.ay)*ratio-v*back,
    span=Math.max(16,Math.hypot(target.canvas.width,target.canvas.height)*2+Math.hypot(x,y));
   target.beginPath();target.moveTo(x-v*span,y+u*span);
   target.lineTo(x+v*span,y-u*span);target.lineTo(x+v*span+u*span,y-u*span+v*span);
   target.lineTo(x-v*span+u*span,y+u*span+v*span);target.closePath();target.clip();
  }
  target.setTransform(ratio*q.a,ratio*q.b,ratio*q.c,ratio*q.d,tx,ty);
  const part=q.part,sourceHeight=part.mask.height*q.height/((part.bottom-part.top)*fit.height);
  target.drawImage(part.mask,0,0,part.mask.width,sourceHeight,q.x0,q.y0,q.width,q.height);
  if(q.part.topDown)target.restore();
 }
 // Parallel lights share the exact same projection for identical artwork,
 // footprint, direction and height. Bake its full-opacity blurred silhouette
 // once, then translate and clip it independently at every ground contact.
 function projectionTemplate(image,sprite,l,p,fit,ratio){
  if(!reuseParallel||l.type!=='cylindrical')return null;
  const key=JSON.stringify([spriteRevision,image.currentSrc||image.src,image.frameId,fit.width,fit.height,fit.rotation,fit.shadowMode,p.u,p.v,p.length,p.blur,ratio]);
  if(templates.has(key)){const tile=templates.get(key);templates.delete(key);templates.set(key,tile);templateHits++;return tile;}
  const projections=castParts(image,sprite,fit.shadowMode).map(part=>({part,...projectShadowPart(p,l,fit,part)})),pad=p.blur*3+2;
  const x=Math.floor((Math.min(...projections.map(q=>q.left))-pad-fit.left)*ratio),y=Math.floor((Math.min(...projections.map(q=>q.top))-pad-fit.top)*ratio);
  const w=Math.ceil((Math.max(...projections.map(q=>q.right))+pad-fit.left)*ratio)-x,h=Math.ceil((Math.max(...projections.map(q=>q.bottom))+pad-fit.top)*ratio)-y,bytes=w*h*4;
  if(!(w>0&&h>0)||bytes>TEMPLATE_BYTES/4||w>1024||h>1024)return null;
  if(stamp.width<w)stamp.width=w;if(stamp.height<h)stamp.height=h;if(cast.width<w)cast.width=w;if(cast.height<h)cast.height=h;
  castContext.setTransform(1,0,0,1,0,0);castContext.clearRect(0,0,w,h);
  for(const q of projections){
   const tx=(q.ax-fit.left)*ratio-x,ty=(q.ay-fit.top)*ratio-y;
   drawProjection(castContext,q,fit,ratio,tx,ty);
  }
  castContext.setTransform(1,0,0,1,0,0);
  scratch.setTransform(1,0,0,1,0,0);scratch.globalCompositeOperation='source-over';scratch.globalAlpha=1;scratch.clearRect(0,0,w,h);
  scratch.save();const blur=p.blur*ratio;
  if(blur>.15&&!blurAvailable)portableBlur(w,h,blur,1);
  else{if(blurAvailable)scratch.filter=blur>.15?'blur('+blur+'px)':'none';scratch.drawImage(cast,0,0,w,h,0,0,w,h);}
  scratch.restore();
  const tile=makeCanvas();tile.width=w;tile.height=h;const c=tile.getContext('2d');if(!c)return null;
  c.drawImage(stamp,0,0,w,h,0,0,w,h);
  while(templateBytes+bytes>TEMPLATE_BYTES&&templates.size){const first=templates.keys().next().value,entry=templates.get(first);templates.delete(first);templateBytes-=entry.bytes;releaseTile(entry);}
  const result={canvas:tile,x,y,w,h,bytes};templates.set(key,result);templateBytes+=bytes;templateBuilds++;return result;
 }
 function drawCasts(target,lights,tokens,view,cacheable=false){
  const {left,top,ratio,pixelWidth:W,pixelHeight:H}=view;
  let drawn=false,casters=0;
  target.setTransform(1,0,0,1,0,0);target.globalCompositeOperation='darken';
  for(const {image:baseImage,frameImage,fit,skipStatic} of tokens){
   for(const l of lights){
    if(skipStatic&&staticShadows(l))continue;
    const image=!staticShadows(l)&&frameImage?frameImage:baseImage;
    const cacheKey=cacheable?JSON.stringify([l.id,image.currentSrc||image.src,image.naturalWidth,image.naturalHeight,fit]):null;
    const cached=cacheable&&castCache.get(cacheKey);
    if(cached){castCache.delete(cacheKey);castCache.set(cacheKey,cached);target.drawImage(cached.canvas,cached.x,cached.y);drawn=true;continue;}
    const p=shadowProjection(l,rotatedFit(fit));if(!p)continue;
    // Reject casters whose farthest possible shadow cannot reach the viewport.
    const margin=p.length*1.7+Math.max(fit.width,fit.height)+p.blur*3+2;
    if(fit.left+fit.width+margin<left||fit.top+fit.height+margin<top||fit.left-margin>left+view.width||fit.top-margin>top+view.height)continue;
    const sprite=silhouette(image);if(!sprite)continue;casters++;
    if(fit.shadowMode!=='top-down'&&sprite.formationBlurScale)p.blur*=sprite.formationBlurScale;
    const template=projectionTemplate(image,sprite,l,p,fit,ratio);
    const projections=template?null:castParts(image,sprite,fit.shadowMode).map(part=>({part,...projectShadowPart(p,l,fit,part)})),pad=p.blur*3+2;
    if(template){p.left=fit.left+template.x/ratio;p.top=fit.top+template.y/ratio;p.right=p.left+template.w/ratio;p.bottom=p.top+template.h/ratio;}
    else{p.left=Math.min(...projections.map(q=>q.left))-pad;p.top=Math.min(...projections.map(q=>q.top))-pad;p.right=Math.max(...projections.map(q=>q.right))+pad;p.bottom=Math.max(...projections.map(q=>q.bottom))+pad;}
    const x0=Math.max(0,Math.floor((p.left-left)*ratio)),y0=Math.max(0,Math.floor((p.top-top)*ratio)),x1=Math.min(W,Math.ceil((p.right-left)*ratio)),y1=Math.min(H,Math.ceil((p.bottom-top)*ratio)),w=x1-x0,h=y1-y0;
    if(w<=0||h<=0)continue;
    if(stamp.width<w)stamp.width=Math.min(W,Math.max(w,stamp.width*2));
    if(stamp.height<h)stamp.height=Math.min(H,Math.max(h,stamp.height*2));
    if(template){
     scratch.setTransform(1,0,0,1,0,0);scratch.globalCompositeOperation='source-over';scratch.globalAlpha=1;scratch.clearRect(0,0,w,h);scratch.save();scratch.globalAlpha=p.opacity;
     scratch.drawImage(template.canvas,(fit.left-left)*ratio+template.x-x0,(fit.top-top)*ratio+template.y-y0);
     scratch.restore();
    }else{
    if(cast.width<w)cast.width=Math.min(W,Math.max(w,cast.width*2));
    if(cast.height<h)cast.height=Math.min(H,Math.max(h,cast.height*2));
    // Union the full-strength silhouettes before applying opacity or blur.
    // Contact points stay fixed and overlapping figures never stack darkness.
    castContext.setTransform(1,0,0,1,0,0);castContext.clearRect(0,0,w,h);
    for(const q of projections){
     const tx=(q.ax-left)*ratio-x0,ty=(q.ay-top)*ratio-y0;
     drawProjection(castContext,q,fit,ratio,tx,ty);
    }
    castContext.setTransform(1,0,0,1,0,0);
    scratch.setTransform(1,0,0,1,0,0);scratch.globalCompositeOperation='source-over';scratch.globalAlpha=1;scratch.clearRect(0,0,w,h);
    scratch.save();scratch.globalAlpha=p.opacity;
    const blur=p.blur*ratio;
    if(blur>.15&&!blurAvailable)portableBlur(w,h,blur,p.opacity);
    else{
     if(blurAvailable)scratch.filter=blur>.15?'blur('+blur+'px)':'none';
     scratch.drawImage(cast,0,0,w,h,0,0,w,h);
    }
    scratch.restore();
    }
    // Respect range and cone feathering, even when the projected silhouette
    // extends beyond its caster or touches the perimeter of the light.
    scratch.setTransform(ratio,0,0,ratio,-left*ratio-x0,-top*ratio-y0);
    scratch.globalCompositeOperation='destination-in';
    const farX=Math.max(Math.abs(p.left-l.x),Math.abs(p.right-l.x)),farY=Math.max(Math.abs(p.top-l.y),Math.abs(p.bottom-l.y));
    if(l.type==='cylindrical'){
     const q=l.area,f=rectangleFeather(l);
     if(!rectangleContains(l,{left:p.left,top:p.top,width:p.right-p.left,height:p.bottom-p.top},f)){
      if(!f){
       // Rasterize the hard boundary in an explicitly cleared mask before
       // applying destination-in. This also avoids engines clearing a whole
       // exactly-sized scratch surface for a transformed, partially clipped rect.
       if(coverage.width<w)coverage.width=w;if(coverage.height<h)coverage.height=h;
       const ctx=coverageContext,[u,v]=rectangleAxes(l);
       ctx.setTransform(1,0,0,1,0,0);ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;ctx.clearRect(0,0,w,h);
       ctx.setTransform(ratio*u,ratio*v,-ratio*v,ratio*u,(l.x-left)*ratio-x0,(l.y-top)*ratio-y0);
       ctx.fillStyle='#fff';ctx.fillRect(-q.width/2,-q.height/2,q.width,q.height);
       scratch.setTransform(1,0,0,1,0,0);scratch.drawImage(coverage,0,0,w,h,0,0,w,h);
      }else for(const [a,b,size] of [[l.axisX,l.axisY,q.width],[-l.axisY,l.axisX,q.height]]){
       const g=scratch.createLinearGradient(l.x-a*size/2,l.y-b*size/2,l.x+a*size/2,l.y+b*size/2);
       for(let i=0;i<=6;i++)g.addColorStop(f*i/6,'rgba(255,255,255,'+smooth(i/6)+')');
       g.addColorStop(1-f,'#fff');
       for(let i=1;i<=6;i++)g.addColorStop(1-f+f*i/6,'rgba(255,255,255,'+smooth(1-i/6)+')');
       scratch.fillStyle=g;scratch.fillRect(left+x0/ratio,top+y0/ratio,w/ratio,h/ratio);
      }
     }
    }else if(farX*farX+farY*farY>(l.reach*.92)**2){
     const radial=scratch.createRadialGradient(l.x,l.y,0,l.x,l.y,l.reach);
     radial.addColorStop(0,'#fff');radial.addColorStop(.92,'#fff');radial.addColorStop(1,'transparent');
     scratch.fillStyle=radial;scratch.fillRect(left+x0/ratio,top+y0/ratio,w/ratio,h/ratio);
    }
    // Most casts lie fully in the solid cone. Only boundary casts need a
    // separate angular mask. Nested sectors approximate the same smoothstep
    // feather without relying on browser-specific conic-gradient rendering.
    if(l.type==='focal'&&l.innerPlanes.some(([nx,ny])=>nx*((nx>=0?p.left:p.right)-l.x)+ny*((ny>=0?p.top:p.bottom)-l.y)<0)){
     if(coverage.width<w)coverage.width=Math.min(W,Math.max(w,coverage.width*2));
     if(coverage.height<h)coverage.height=Math.min(H,Math.max(h,coverage.height*2));
     const ctx=coverageContext;ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);
     ctx.setTransform(ratio,0,0,ratio,-left*ratio-x0,-top*ratio-y0);ctx.fillStyle='#fff';
     const feather=l.outerHalf-l.innerHalf,steps=feather>1e-9?12:1;let previous=0;
     for(let i=1;i<=steps;i++){
      const weight=smooth(i/steps),half=l.outerHalf-feather*(i-.5)/steps;
      ctx.globalAlpha=(weight-previous)/(1-previous);previous=weight;
      ctx.beginPath();ctx.moveTo(l.x,l.y);ctx.arc(l.x,l.y,l.reach,radians(l.direction-half),radians(l.direction+half));ctx.closePath();ctx.fill();
     }
     ctx.globalAlpha=1;
     scratch.setTransform(1,0,0,1,0,0);scratch.drawImage(coverage,0,0,w,h,0,0,w,h);
    }
    // The mask now contains one cast only; flatten to opaque gray on white.
    scratch.setTransform(1,0,0,1,0,0);scratch.globalCompositeOperation='destination-over';scratch.fillStyle='#fff';scratch.fillRect(0,0,w,h);
    if(cacheable&&w*h*4<=CAST_CACHE_BYTES/8){
     const bytes=w*h*4;
     while(castCacheBytes+bytes>CAST_CACHE_BYTES&&castCache.size){const first=castCache.keys().next().value,entry=castCache.get(first);castCacheBytes-=entry.bytes;castCache.delete(first);releaseTile(entry);}
     const tile=makeCanvas();tile.width=w;tile.height=h;
     const tileContext=tile.getContext('2d');if(tileContext){tileContext.drawImage(stamp,0,0,w,h,0,0,w,h);castCache.set(cacheKey,{canvas:tile,x:x0,y:y0,bytes});castCacheBytes+=bytes;}
    }
    target.drawImage(stamp,0,0,w,h,x0,y0,w,h);drawn=true;
   }
  }
  return {drawn,casters};
 }
 function drawBlockers(target,tokens,view){
  const {left,top,ratio}=view;
  target.setTransform(ratio,0,0,ratio,-left*ratio,-top*ratio);
  for(const {image:baseImage,frameImage,fit} of tokens){
   const image=frameImage||baseImage;
   if(!shadowIntersects(rotatedFit(fit),view))continue;
   const sprite=silhouette(image);if(sprite){
    if(!fit.rotation){target.setTransform(ratio,0,0,ratio,-left*ratio,-top*ratio);target.drawImage(sprite.mask,fit.left,fit.top,fit.width,fit.height);continue;}
    const [c,s]=rotationAxes(fit.rotation),cx=fit.left+fit.width/2,cy=fit.top+fit.height/2;
    target.setTransform(ratio*c,ratio*s,-ratio*s,ratio*c,(cx-left)*ratio,(cy-top)*ratio);
    target.drawImage(sprite.mask,-fit.width/2,-fit.height/2,fit.width,fit.height);
   }
  }
  target.setTransform(1,0,0,1,0,0);
 }
 function resize(layer,W,H){if(layer.width!==W)layer.width=W;if(layer.height!==H)layer.height=H;}
 function render(lights,tokens,view,lightingKey,{cacheCasts=true,forceFrame=false}={}){
  if(!context||!scratch||!coverageContext||!castContext||!staticContext||!blockerContext||!view||!lights.length||!tokens.length){clear();return;}
  const {left,top,ratio,pixelWidth:W,pixelHeight:H}=view;
  const signature=({rect,image,moving,frameImage,rotation,shadowMode})=>[rect,image?.currentSrc||image?.src,image?.complete,image?.naturalWidth,image?.naturalHeight,!!moving,frameImage?.frameId,rotation,shadowMode];
  const fixed=tokens.filter(t=>!t.moving&&!t.frameImage),mobile=tokens.filter(t=>t.moving||t.frameImage);
  const fixedAnimated=tokens.filter(t=>!t.moving&&t.frameImage).map(t=>({...t,frameImage:null}));
  const scope=JSON.stringify([lightingKey,view,spriteRevision,cacheCasts]);
  if(scope!==castCacheScope){castCacheScope=scope;clearCastCache();}
  const nextStaticKey=JSON.stringify([scope,fixed.map(signature),fixedAnimated.map(signature)]);
  const key=JSON.stringify([nextStaticKey,mobile.map(signature)]);
  if(key===renderedKey&&!forceFrame)return false;renderedKey=key;
  const prepareTokens=list=>list.filter(({image})=>image?.complete&&image.naturalWidth&&image.naturalHeight).map(({image,rect,frameImage,moving,rotation,shadowMode})=>({image,frameImage,skipStatic:!moving&&!!frameImage,fit:{...containedImageRect(rect,image),rotation:Number(rotation)||0,shadowMode:shadowModeFor(image.currentSrc||image.src,shadowMode)}}));
  lastStats={staticRebuilt:nextStaticKey!==staticKey,staticCasters:0,movingCasters:0};
  if(nextStaticKey!==staticKey){
   staticKey=nextStaticKey;
   resize(staticBase,W,H);resize(staticBlockers,W,H);
   staticContext.setTransform(1,0,0,1,0,0);staticContext.globalCompositeOperation='source-over';staticContext.fillStyle='#fff';staticContext.fillRect(0,0,W,H);
   const stationary=prepareTokens(fixed),result=drawCasts(staticContext,lights,stationary,view,cacheCasts);
   const frozen=drawCasts(staticContext,lights.filter(staticShadows),prepareTokens(fixedAnimated),view,cacheCasts);
   staticDrawn=result.drawn||frozen.drawn;lastStats.staticCasters=result.casters+frozen.casters;
   // Cache silhouettes of all stationary tokens separately. Erase only after
   // composing moving and stationary shadows, so overlap never stacks.
   blockerContext.setTransform(1,0,0,1,0,0);blockerContext.globalCompositeOperation='source-over';blockerContext.clearRect(0,0,W,H);
   drawBlockers(blockerContext,stationary,view);
  }
  resize(canvas,W,H);
  if(canvas.style)Object.assign(canvas.style,{left:left+'px',top:top+'px',width:W/ratio+'px',height:H/ratio+'px'});
  context.setTransform(1,0,0,1,0,0);context.globalCompositeOperation='source-over';context.clearRect(0,0,W,H);context.drawImage(staticBase,0,0);
  const dynamic=prepareTokens(mobile),result=drawCasts(context,lights,dynamic,view);lastStats.movingCasters=result.casters;
  if(staticDrawn||result.drawn){
   context.globalCompositeOperation='destination-out';
   context.drawImage(staticBlockers,0,0);drawBlockers(context,dynamic,view);
  }
  context.setTransform(1,0,0,1,0,0);context.globalCompositeOperation='source-over';canvas.hidden=!(staticDrawn||result.drawn);
  canvas.shadowNormalBlend=!!(normalBlend&&cacheCasts&&!mobile.length&&!canvas.hidden&&convertShadowAlpha(context,W,H));
  if(canvas.style)canvas.style.mixBlendMode=canvas.shadowNormalBlend?'normal':'multiply';
  return true;
 }
 return {render,clear,stats:()=>({...lastStats,...(reuseParallel?{templateBuilds,templateHits}:{})})};
}

// Render a shared, bounded world-space light texture. All token masks sample
// this one texture rather than maintaining independent CSS gradients per light.
function lightTextureSize(world,maxPixels=600000,maxSide=1200){
 const w=world.width,h=world.height;
 if(!(w>0&&h>0))return null;
 const ratio=Math.min(1,maxSide/Math.max(w,h),Math.sqrt(maxPixels/(w*h)));
 return {width:Math.max(1,Math.round(w*ratio)),height:Math.max(1,Math.round(h*ratio)),worldWidth:w,worldHeight:h};
}
function renderLightTexture(canvas,lights,world,{makeCanvas=()=>document.createElement('canvas'),maxPixels=600000,maxSide=1200,opacity=.72}={}){
 const size=lightTextureSize(world,maxPixels,maxSide);if(!size)return null;
 const {width:W,height:H}=size,sx=W/world.width,sy=H/world.height;
 const layer=makeCanvas(),angular=makeCanvas();canvas.width=layer.width=angular.width=W;canvas.height=layer.height=angular.height=H;
 const out=canvas.getContext('2d'),ctx=layer.getContext('2d'),mask=angular.getContext('2d');
 if(!out||!ctx||!mask)throw Error('Textura de luz indisponível');
 const reset=c=>{c.setTransform(1,0,0,1,0,0);c.globalAlpha=1;c.globalCompositeOperation='source-over';c.clearRect(0,0,W,H);c.setTransform(sx,0,0,sy,0,0);};
 const rgba=(l,a)=>'rgba('+lightRGB(l)+','+fmt(a)+')';
 const edgeGradient=(c,a,b,feather)=>{
  const g=c.createLinearGradient(a[0],a[1],b[0],b[1]);if(!feather){g.addColorStop(0,'#fff');g.addColorStop(1,'#fff');return g;}
  for(let i=0;i<=6;i++)g.addColorStop(feather*i/6,'rgba(255,255,255,'+smooth(i/6)+')');
  g.addColorStop(1-feather,'#fff');for(let i=1;i<=6;i++)g.addColorStop(1-feather+feather*i/6,'rgba(255,255,255,'+smooth(1-i/6)+')');return g;
 };
 reset(out);out.setTransform(1,0,0,1,0,0);out.globalCompositeOperation='source-over';
 for(const l of lights){
  if(!(l.power>0))continue;
  reset(ctx);
  if(l.type==='cylindrical'){
   const q=l.area,f=rectangleFeather(l);
   ctx.translate(l.x,l.y);ctx.rotate(radians(l.direction));
   ctx.fillStyle=rgba(l,l.power*opacity);ctx.fillRect(-q.width/2,-q.height/2,q.width,q.height);
   if(f){ctx.globalCompositeOperation='destination-in';ctx.fillStyle=edgeGradient(ctx,[-q.width/2,0],[q.width/2,0],f);ctx.fillRect(-q.width/2,-q.height/2,q.width,q.height);ctx.fillStyle=edgeGradient(ctx,[0,-q.height/2],[0,q.height/2],f);ctx.fillRect(-q.width/2,-q.height/2,q.width,q.height);}
  }else{
   const g=ctx.createRadialGradient(l.x,l.y,0,l.x,l.y,l.reach);
   const positions=isDistanceDynamic(l)?[0,.125,.25,.375,.5,.625,.75,.875,1]:[0,.92,.94,.96,.98,1];
   for(const t of positions)g.addColorStop(t,rgba(l,l.power*opacity*distanceFalloff(l,t*l.reach)));
   ctx.fillStyle=g;ctx.fillRect(l.x-l.reach,l.y-l.reach,l.reach*2,l.reach*2);
   if(l.type==='focal'){
    reset(mask);
    // Build the cone alpha exactly once for the scene, with nested sectors.
    const feather=l.outerHalf-l.innerHalf,steps=feather>1e-9?12:1;let prev=0;
    mask.fillStyle='#fff';
    for(let i=1;i<=steps;i++){const weight=smooth(i/steps),half=l.outerHalf-feather*(i-.5)/steps;mask.globalAlpha=(weight-prev)/(1-prev);prev=weight;mask.beginPath();mask.moveTo(l.x,l.y);mask.arc(l.x,l.y,l.reach,radians(l.direction-half),radians(l.direction+half));mask.closePath();mask.fill();}
    mask.globalAlpha=1;ctx.setTransform(1,0,0,1,0,0);ctx.globalCompositeOperation='destination-in';ctx.drawImage(angular,0,0);
   }
  }
  out.drawImage(layer,0,0);
 }
 out.globalCompositeOperation='source-over';
 layer.width=angular.width=1;layer.height=angular.height=1;
 return size;
}

function validate(l){
 if(!l||typeof l.id!=='string'||!l.id||l.id.length>160||/[\\/]/.test(l.id)||['__proto__','constructor','prototype'].includes(l.id)||!['radial','focal','cylindrical'].includes(l.type)||typeof l.name!=='string'||!l.name.trim()||l.name.length>64||!Number.isFinite(l.x)||!Number.isFinite(l.y)||Math.abs(l.x)>1e9||Math.abs(l.y)>1e9||!/^#[0-9a-f]{6}$/i.test(l.color)||!Number.isInteger(l.intensity)||l.intensity<0||l.intensity>100||(l.type!=='cylindrical'&&(!Number.isInteger(l.radius)||l.radius<1||l.radius>MAX_RADIUS))||typeof l.enabled!=='boolean'||typeof l.illuminateScene!=='boolean')throw Error('Iluminação inválida.');
 if(l.type==='focal'&&(!Number.isInteger(l.aperture)||l.aperture<MIN_APERTURE||l.aperture>MAX_APERTURE||!Number.isInteger(l.direction)||l.direction<0||l.direction>=360))throw Error('Abertura ou direção focal inválida.');
 if(l.type==='cylindrical'&&(!Number.isInteger(l.width)||l.width<1||l.width>MAX_RECT_SIZE||!Number.isInteger(l.height)||l.height<1||l.height>MAX_RECT_SIZE||!Number.isInteger(l.direction)||l.direction<0||l.direction>=360))throw Error('Dimensões ou direção cilíndrica inválidas.');
 if((l.type==='focal'||l.type==='cylindrical')&&l.softness!==undefined&&(!Number.isInteger(l.softness)||l.softness<0||l.softness>100))throw Error('Suavização focal inválida.');
 if(l.saturation!==undefined&&(!Number.isInteger(l.saturation)||l.saturation<0||l.saturation>200))throw Error('Saturação inválida.');
 if(l.dynamicDistance!==undefined&&typeof l.dynamicDistance!=='boolean')throw Error('Distância dinâmica inválida.');
 for(const key of ['shadowEnabled','shadowDynamicDefinition','shadowStatic'])if(l[key]!==undefined&&typeof l[key]!=='boolean')throw Error('Configuração de sombra inválida.');
 for(const key of ['shadowHeight','shadowDefinition','shadowIntensity'])if(l[key]!==undefined&&(!Number.isInteger(l[key])||l[key]<0||l[key]>100))throw Error('Configuração de sombra inválida.');
 return {id:l.id,type:l.type,name:l.name,x:l.x,y:l.y,color:l.color.toLowerCase(),intensity:l.intensity,...(l.saturation!==undefined?{saturation:l.saturation}:{}),...(l.type==='cylindrical'?{width:l.width,height:l.height,direction:l.direction,...(l.softness!==undefined?{softness:l.softness}:{})}:{radius:l.radius}),enabled:l.enabled,illuminateScene:l.illuminateScene,...(l.dynamicDistance!==undefined?{dynamicDistance:l.dynamicDistance}:{}),...Object.fromEntries(['shadowEnabled','shadowHeight','shadowDynamicDefinition','shadowDefinition','shadowIntensity','shadowStatic'].filter(k=>l[k]!==undefined).map(k=>[k,l[k]])),...(l.type==='focal'?{aperture:l.aperture,direction:l.direction,...(l.softness!==undefined?{softness:l.softness}:{})}:{})};
}
function validateList(list){if(!Array.isArray(list)||list.length>MAX_LIGHTS)throw Error('Limite de fontes de luz por cena excedido.');const seen=new Set();return list.map(l=>{const clean=validate(l);if(seen.has(clean.id))throw Error('ID de iluminação duplicado.');seen.add(clean.id);return clean;});}
function adjustedLightColor(l){const c=[1,3,5].map(i=>parseInt(l.color.slice(i,i+2),16)),gray=.2126*c[0]+.7152*c[1]+.0722*c[2],factor=(l.saturation??100)/100;return c.map(v=>clamp(gray+(v-gray)*factor,0,255));}
function prepare(lights,cell){return lights.filter(l=>l.enabled&&(l.intensity>0||(castsShadows(l)&&getShadowIntensity(l)>0))).map(l=>{const profile=l.type==='focal'?coneProfile(l):null,[r,g,b]=adjustedLightColor(l);return {...l,...(l.type==='cylindrical'?{area:rectangleBounds(l,cell),axisX:Math.cos(radians(l.direction)),axisY:Math.sin(radians(l.direction)),reach:Math.hypot(l.width,l.height)*cell/2}:{reach:l.radius*cell}),power:l.intensity/100,shadowPower:getShadowIntensity(l)/100,r,g,b,...(profile?{...profile,axisX:Math.cos(radians(l.direction)),axisY:Math.sin(radians(l.direction)),halfCos:Math.cos(radians(profile.outerHalf)),planes:conePlanes(l.direction,profile.outerHalf),innerPlanes:conePlanes(l.direction,profile.innerHalf)}:{})};});}
// Separate the cache keys as well as the strengths: changing just shadow
// intensity never invalidates the token illumination texture and vice versa.
function effectRenderKeys(sceneId,cell,lights){
 const geometry=l=>[l.id,l.type,l.x,l.y,l.reach,l.width,l.height,l.direction,l.aperture,l.softness,isDistanceDynamic(l)];
 const visualLights=lights.filter(l=>l.power>0),shadowLights=lights.filter(l=>castsShadows(l)&&getShadowPower(l)>0);
 return {visualLights,shadowLights,
  visualKey:JSON.stringify([sceneId,cell,visualLights.map(l=>[geometry(l),l.color,l.saturation??100,l.power,l.illuminateScene])]),
  shadowKey:JSON.stringify([sceneId,cell,shadowLights.map(l=>[geometry(l),getShadowPower(l),l.shadowHeight??DEFAULT_SHADOW_HEIGHT,hasDynamicDefinition(l),l.shadowDefinition??DEFAULT_SHADOW_DEFINITION,staticShadows(l)])])};
}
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
 if(!(l.power>0))return null;
 const {left,top,width,height}=rect;if(!(width>0&&height>0))return null;
 if(l.type==='cylindrical')return rectanglePatch(l,rect);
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
 for(const l of lights){let w;if(l.type==='cylindrical')w=l.power*rectangleFalloff(l,x,y);else{const dx=x-l.x,dy=y-l.y;if(Math.abs(dx)>=l.reach||Math.abs(dy)>=l.reach)continue;const distance=Math.hypot(dx,dy);if(distance>=l.reach||!insideBeam(l,dx,dy,distance))continue;w=l.power*distanceFalloff(l,distance)*angularFalloff(l,dx,dy,distance);}total+=w;r+=l.r*w;g+=l.g*w;b+=l.b*w;}
 if(total<.002)return null;
 return {color:'rgb('+Math.round(r/total)+','+Math.round(g/total)+','+Math.round(b/total)+')',opacity:Math.min(.72,total*.52),brightness:1+Math.min(1,total)*.55};
}
// Serial dock handoff, including rapid reversals. No simultaneous opening.
// iPadOS can present a desktop Macintosh user agent. Avoid the external
// animated-image mask and nested soft-light compositor on mobile WebKit.
function portableLightingRequired(navigator){
 const ua=navigator?.userAgent||'',appleMobile=/iPad|iPhone|iPod/i.test(ua)||
  (/Macintosh|MacIntel/i.test(ua+' '+(navigator?.platform||''))&&(navigator?.maxTouchPoints||0)>1);
 return /AppleWebKit/i.test(ua)&&appleMobile;
}
function lightWeight(l,x,y){
 if(l.type==='cylindrical')return l.power*rectangleFalloff(l,x,y);
 const dx=x-l.x,dy=y-l.y;if(Math.abs(dx)>=l.reach||Math.abs(dy)>=l.reach)return 0;
 const d=Math.hypot(dx,dy);return d>=l.reach?0:l.power*distanceFalloff(l,d)*angularFalloff(l,dx,dy,d);
}
// Sample the actual artwork footprint, not the whole transparent grid box.
// Integrate the source falloff over the area; center and edge samples allow
// partially lit tokens to brighten gradually as they enter a beam.
function portableTokenLight(lights,rect){
 if(!(rect.width>0&&rect.height>0))return null;
 let total=0,r=0,g=0,b=0;
 const {left,top,width,height}=rect,cx=left+width/2,cy=top+height/2;
 for(const l of lights){
  if(!(l.power>0))continue;
  let w=0;
  if(l.type==='cylindrical'){
   const intersection=rectangleIntersection(l,rect);if(!intersection)continue;
   if(rectangleContains(l,rect,rectangleFeather(l)))w=l.power;
   else{
    const center=intersection.reduce((p,q)=>[p[0]+q[0]/intersection.length,p[1]+q[1]/intersection.length],[left,top]);
    let area=0;for(let i=0;i<intersection.length;i++){const a=intersection[i],b=intersection[(i+1)%intersection.length];area+=a[0]*b[1]-a[1]*b[0];}
    for(const u of [.125,.5,.875])for(const v of [.125,.5,.875])w+=lightWeight(l,left+width*u,top+height*v)/9;
    // The exact overlap area also covers thin rectangles between samples.
    if(w<.002)w=lightWeight(l,center[0],center[1])*Math.min(1,Math.abs(area)/(2*width*height));
   }
  }else{
   const dx=l.x-clamp(l.x,left,left+width),dy=l.y-clamp(l.y,top,top+height);
   if(dx*dx+dy*dy>=l.reach*l.reach)continue;
   for(const u of [.125,.5,.875])for(const v of [.125,.5,.875])w+=lightWeight(l,left+width*u,top+height*v)/9;
   // A very thin radial/focal beam may hit only the edge. Preserve a
   // proportionate contribution rather than lighting the full token.
   if(w<.002){
    const x=clamp(l.x,left,left+width),y=clamp(l.y,top,top+height);
    w=Math.max(lightWeight(l,x,y)*.12,lightWeight(l,cx,cy)*.12);
    if(l.type==='focal'&&l.outerHalf<=90&&l.planes){
     let polygon=[[0,0],[width,0],[width,height],[0,height]];
     for(const [nx,ny] of l.planes)polygon=clipHalfPlane(polygon,nx,ny,nx*(left-l.x)+ny*(top-l.y));
     if(polygon.length>=3){
      const p=polygon.reduce((p,q)=>[p[0]+q[0]/polygon.length,p[1]+q[1]/polygon.length],[left,top]);
      let area=0;for(let j=0;j<polygon.length;j++){const a=polygon[j],b=polygon[(j+1)%polygon.length];area+=a[0]*b[1]-a[1]*b[0];}
      w=Math.max(w,lightWeight(l,p[0],p[1])*Math.min(1,Math.abs(area)/(2*width*height)));
     }
    }
   }
  }
  if(w<=0)continue;total+=w;r+=l.r*w;g+=l.g*w;b+=l.b*w;
 }
 if(total<.005)return null;
 return {strength:Math.min(1.4,total),r:r/total,g:g/total,b:b/total};
}
function portableTokenFilter(light){
 if(!light)return '';
 const strength=light.strength,peak=Math.max(light.r,light.g,light.b),low=Math.min(light.r,light.g,light.b),chroma=peak-low;
 const n=x=>String(Math.round(x*1000)/1000);
 // Contrast compression limits clipped highlights rather than whitening the
 // sprite. Native filters act on its real animated alpha every paint.
 const intensity=strength*(.45*peak+.55*(.2126*light.r+.7152*light.g+.0722*light.b))/255;
 if(intensity<.005)return '';
 let filter='brightness('+n(1+.42*intensity)+') contrast('+n(1-.16*intensity)+')';
 if(chroma>3&&peak>0){
  const hue=60*(peak===light.r?(light.g-light.b)/chroma:peak===light.g?2+(light.b-light.r)/chroma:4+(light.r-light.g)/chroma);
  const tint=Math.min(.38,chroma/255*intensity*.38);
  const delta=((hue-40+540)%360)-180;
  // Small built-in color adjustments retain the underlying artwork and avoid
  // an SVG filter / remote mask that could vanish on mobile WebKit.
  filter+=' sepia('+n(tint)+') hue-rotate('+n(delta*tint*.85)+'deg)';
 }
 return filter;
}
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
 const {dock,tool,list,palette,focalPalette,cylindricalPalette,editor,markers,background,workspace,viewport}=o;
 let textureState=null,detailView=null,baseShadowView=null,detailTimer=0,cameraGesturing=false;
 // The shadow renderer is unchanged. Mobile WebKit uses native per-image
 // lighting and a separately cached scene field rather than remote CSS masks.
 const lowPower=!!o.lowPower?.(),portableLighting=portableLightingRequired(root.navigator);
 let portableSceneCanvas=null,portableSceneKey='';
 workspace.dataset.optimizedLighting='true';
 workspace.dataset.lightingProfile=lowPower?'mobile':'desktop';
 workspace.dataset.portableLighting=String(portableLighting);
 background.dataset.portableLighting=String(portableLighting);
 const cameraRaster=root.CombatCameraRaster?(()=>{
  const canvas=document.createElement('canvas');canvas.className='camera-token-raster';canvas.hidden=true;canvas.setAttribute('aria-hidden','true');workspace.prepend(canvas);
  const draw=lowPower?undefined:(target,spec)=>root.CombatCameraRaster.renderTokenRaster(target,spec,{maxPixels:3000000,maxSide:2560,pixelRatio:Math.min(root.devicePixelRatio||1,1.5)});
  return root.CombatCameraRaster.create({canvas,draw,onVisibility:visible=>{workspace.dataset.cameraRaster=String(visible);}});
 })():null;
 const detailCanvas=o.detailShadowCanvas;
 const detailFallback=view=>detailCanvas?createShadowRenderer(detailCanvas,schedule,{cacheBytes:lowPower?4*1024*1024:8*1024*1024,reuseParallel:true,normalBlend:true,maskLimit:view.maskLimit,maxSprites:lowPower?8:16,maxAnimatedSprites:12}):null;
 const fallback=()=>createShadowRenderer(o.shadowCanvas,schedule,{cacheBytes:lowPower?6*1024*1024:16*1024*1024,reuseParallel:true,normalBlend:true});
 const shadowRenderer=o.shadowCanvas?(root.CombatLightingWorker?root.CombatLightingWorker.create({canvas:o.shadowCanvas,detailCanvas,detailFallback,fallback,isBusy:()=>workspace.dataset.massSelection==="true"||workspace.dataset.massRemotePlanning==="true",onAnimationChange:schedule,onTexture:t=>{textureState=t;schedule();},onStatus:mode=>{workspace.dataset.shadowEngine=mode;}}):fallback()):null;
 const by=id=>editor.querySelector('#'+id),color=by('light-color'),saturation=by('light-saturation'),saturationNumber=by('light-saturation-number'),intensity=by('light-intensity'),intensityNumber=by('light-intensity-number'),radius=by('light-radius'),radiusNumber=by('light-radius-number'),enabled=by('light-enabled'),illuminateScene=by('light-scene'),dynamicDistance=by('light-distance-dynamic'),title=by('light-name'),focalControls=by('light-focal-controls'),aperture=by('light-aperture'),apertureNumber=by('light-aperture-number'),direction=by('light-direction'),directionNumber=by('light-direction-number'),softness=by('light-softness'),softnessNumber=by('light-softness-number');
 const rectangleControls=by('light-rectangle-controls'),rectangleWidth=by('light-rectangle-width'),rectangleWidthNumber=by('light-rectangle-width-number'),rectangleHeight=by('light-rectangle-height'),rectangleHeightNumber=by('light-rectangle-height-number'),radiusControls=by('light-radius-controls'),apertureControls=by('light-aperture-controls'),distanceControls=by('light-distance-controls'),shadowDynamicControls=by('light-shadow-dynamic-controls');
 const shadowStatic=by('light-shadow-static'),shadowEnabled=by('light-shadow-enabled'),shadowIntensity=by('light-shadow-intensity'),shadowIntensityNumber=by('light-shadow-intensity-number'),shadowHeight=by('light-shadow-height'),shadowHeightNumber=by('light-shadow-height-number'),shadowDynamic=by('light-shadow-dynamic'),shadowDefinition=by('light-shadow-definition'),shadowDefinitionNumber=by('light-shadow-definition-number');
 function syncShadowFields(l){
  if(!shadowEnabled)return;const active=castsShadows(l),dynamic=hasDynamicDefinition(l);
  shadowEnabled.checked=active;shadowDynamic.checked=dynamic;if(shadowStatic){shadowStatic.checked=staticShadows(l);shadowStatic.disabled=!active;}
  if(shadowIntensity&&shadowIntensityNumber){shadowIntensity.value=shadowIntensityNumber.value=String(getShadowIntensity(l));shadowIntensity.disabled=shadowIntensityNumber.disabled=!active;}
  shadowHeight.value=shadowHeightNumber.value=String(l.shadowHeight??DEFAULT_SHADOW_HEIGHT);
  shadowDefinition.value=shadowDefinitionNumber.value=String(l.shadowDefinition??DEFAULT_SHADOW_DEFINITION);
  shadowHeight.disabled=shadowHeightNumber.disabled=!active;shadowDynamic.disabled=!active||l.type==='cylindrical';if(shadowDynamicControls)shadowDynamicControls.hidden=l.type==='cylindrical';
  shadowDefinition.disabled=shadowDefinitionNumber.disabled=!active||dynamic;
 }
 let applyingDock=false,selected=null,sceneId=null,drag=null,paletteDrag=null,suppressClick=false,frame=0,motionFrame=false,lightingKey='',visualKey='',shadowKey='',markerKey='',listKey='',activeLights=[],visualLights=[],shadowLights=[],lit=new Set(),lastMotion=0,loading=false;
 const canEdit=()=>!loading&&o.canEdit(),getScene=()=>o.getScene(),lights=()=>getScene()?.lights||[];
 const current=()=>lights().find(l=>l.id===selected);
 const markerNodes=new Map(),tokenCache=new WeakMap(),tokenRenderCache=new WeakMap(),focalNodes=new Map();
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
 function syncAimFields(l){if(l.type==='focal')radius.value=radiusNumber.value=String(l.radius);direction.value=directionNumber.value=String(l.direction);}
 function syncRectangleFields(l){if(rectangleWidth&&rectangleHeight){rectangleWidth.value=rectangleWidthNumber.value=String(l.width);rectangleHeight.value=rectangleHeightNumber.value=String(l.height);}}
 const directional=l=>l?.type==='focal'||l?.type==='cylindrical';
 function directionalTip(l){return l.type==='cylindrical'?rectangleTip(l,o.scale()):focalTip(l,o.cell());}
 function endAim(){const d=aimDrag;aimDrag=null;if(d&&aimHandle.hasPointerCapture?.(d.pointer))aimHandle.releasePointerCapture(d.pointer);}
 function aimAt(e){const d=aimDrag,l=current();if(!d||d.pointer!==e.pointerId||!canEdit()||o.isMoving()||l?.id!==d.id||!directional(l)){endAim();return;}const p=o.toWorld(e.clientX,e.clientY),point={x:p.x+d.dx,y:p.y+d.dy};if(l.type==='cylindrical')l.direction=rectangleAim(l,point);else Object.assign(l,focalAim(l,point,o.cell()));syncAimFields(l);schedule();}
 aimHandle.addEventListener('pointerdown',e=>{const l=current();if(!canEdit()||o.isMoving()||!directional(l)||e.button!==0||aimDrag||softDrag)return;e.stopPropagation();e.preventDefault();const p=o.toWorld(e.clientX,e.clientY),tip=directionalTip(l);aimDrag={id:l.id,pointer:e.pointerId,dx:tip.x-p.x,dy:tip.y-p.y};aimHandle.setPointerCapture?.(e.pointerId);});
 aimHandle.addEventListener('pointermove',e=>{if(aimDrag?.pointer!==e.pointerId)return;e.stopPropagation();e.preventDefault();aimAt(e);});
 aimHandle.addEventListener('pointerup',e=>{if(aimDrag?.pointer!==e.pointerId)return;e.stopPropagation();aimAt(e);endAim();schedule();});
 for(const event of ['pointercancel','lostpointercapture'])aimHandle.addEventListener(event,e=>{if(aimDrag?.pointer===e.pointerId){endAim();schedule();}});
 aimHandle.addEventListener('click',e=>e.stopPropagation());
 aimHandle.addEventListener('keydown',e=>{const l=current();if(!canEdit()||o.isMoving()||!directional(l)||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();e.stopPropagation();if(l.type==='cylindrical'){l.direction=(l.direction+(['ArrowLeft','ArrowUp'].includes(e.key)?-1:1)*(e.shiftKey?15:1)+360)%360;}else if(e.key==='ArrowLeft'||e.key==='ArrowRight')l.direction=(l.direction+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?15:1)+360)%360;else l.radius=clamp(l.radius+(e.key==='ArrowUp'?1:-1),1,MAX_RADIUS);syncAimFields(l);schedule();});
 function syncSoftness(l){if(softness&&softnessNumber)softness.value=softnessNumber.value=String(l.softness??DEFAULT_SOFTNESS);}
 function endSoftness(){const d=softDrag;softDrag=null;if(d&&softHandle.hasPointerCapture?.(d.pointer))softHandle.releasePointerCapture(d.pointer);}
 function softnessAt(e){const d=softDrag,l=current();if(!d||d.pointer!==e.pointerId||!canEdit()||o.isMoving()||l?.id!==d.id||!directional(l)){endSoftness();return;}const p=o.toWorld(e.clientX,e.clientY),point={x:p.x+d.dx,y:p.y+d.dy};if(l.type==='cylindrical'){Object.assign(l,rectangleResize(l,point,o.cell()));syncRectangleFields(l);}else{l.softness=focalSoftnessAt(l,point);syncSoftness(l);}schedule();}
 softHandle.addEventListener('pointerdown',e=>{const l=current();if(!canEdit()||o.isMoving()||!directional(l)||e.button!==0||softDrag||aimDrag)return;e.stopPropagation();e.preventDefault();const p=o.toWorld(e.clientX,e.clientY),at=l.type==='cylindrical'?rectangleCorner(l,o.cell()):focalSoftnessPoint(l,o.cell());softDrag={id:l.id,pointer:e.pointerId,dx:at.x-p.x,dy:at.y-p.y};softHandle.setPointerCapture?.(e.pointerId);});
 softHandle.addEventListener('pointermove',e=>{if(softDrag?.pointer!==e.pointerId)return;e.stopPropagation();e.preventDefault();softnessAt(e);});
 softHandle.addEventListener('pointerup',e=>{if(softDrag?.pointer!==e.pointerId)return;e.stopPropagation();softnessAt(e);endSoftness();schedule();});
 for(const event of ['pointercancel','lostpointercapture'])softHandle.addEventListener(event,e=>{if(softDrag?.pointer===e.pointerId){endSoftness();schedule();}});
 softHandle.addEventListener('click',e=>e.stopPropagation());
 softHandle.addEventListener('keydown',e=>{const l=current();if(!canEdit()||o.isMoving()||!directional(l)||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key))return;e.preventDefault();e.stopPropagation();if(l.type==='cylindrical'){const step=e.shiftKey?5:1;if(e.key==='Home'||e.key==='End'){l.width=l.height=e.key==='Home'?1:MAX_RECT_SIZE;}else if(e.key==='ArrowLeft'||e.key==='ArrowRight')l.width=clamp(l.width+(e.key==='ArrowLeft'?-step:step),1,MAX_RECT_SIZE);else l.height=clamp(l.height+(e.key==='ArrowUp'?-step:step),1,MAX_RECT_SIZE);syncRectangleFields(l);schedule();return;}l.softness=e.key==='Home'?0:e.key==='End'?100:clamp((l.softness??DEFAULT_SOFTNESS)+(['ArrowRight','ArrowUp'].includes(e.key)?1:-1)*(e.shiftKey?10:1),0,100);syncSoftness(l);schedule();});
 function renderAim(){
  const l=current(),visible=canEdit()&&dock.dataset.open==='true'&&directional(l);
  if(!visible){endAim();endSoftness();aimGuide.style.display='none';aimHandle.hidden=true;softHandle.hidden=true;aimKey='';return;}
  const cell=o.cell(),scale=o.scale(),cyl=l.type==='cylindrical',tip=directionalTip(l),key=JSON.stringify([l.id,l.type,l.x,l.y,l.radius,l.width,l.height,l.direction,l.aperture,l.softness??DEFAULT_SOFTNESS,cell,scale,l.color]);
  if(key===aimKey)return;aimKey=key;aimGuide.style.display='';aimHandle.hidden=false;softHandle.hidden=false;
  aimGuide.dataset.shape=l.type;aimHandle.dataset.shape=l.type;softHandle.dataset.shape=l.type;
  const q=cyl?rectangleBounds(l,cell):null;
  aimOutline.setAttribute('d',cyl?'M '+q.corners.map(p=>fmt(p.x)+' '+fmt(p.y)).join(' L ')+' Z':focalOutline(l,cell));
  for(const [k,v] of [['x1',l.x],['y1',l.y],['x2',tip.x],['y2',tip.y]])aimAxis.setAttribute(k,v);
  aimGuide.style.setProperty('--light-color',l.color);aimHandle.style.setProperty('--light-color',l.color);
  aimHandle.style.left=tip.x+'px';aimHandle.style.top=tip.y+'px';aimHandle.style.setProperty('--light-marker-scale',String(1/Math.max(.05,scale)));aimHandle.style.setProperty('--light-direction',l.direction+'deg');
  aimHandle.setAttribute('aria-label',cyl?'Girar direção da luz cilíndrica: '+l.direction+' graus':'Ajustar cone: direção '+l.direction+' graus, alcance '+l.radius+' quadrados');
  aimHandle.title=cyl?'Arraste a ponta da seta em torno do centro para girar a iluminação e sua área.':'Arraste para girar ou ajustar o alcance. Setas esquerda/direita giram; cima/baixo alteram alcance.';
  const at=cyl?rectangleCorner(l,cell):focalSoftnessPoint(l,cell);
  softTrack.setAttribute('d',cyl?'':focalSoftnessTrack(l,cell));softHandle.style.left=at.x+'px';softHandle.style.top=at.y+'px';softHandle.style.setProperty('--light-color',l.color);softHandle.style.setProperty('--light-marker-scale',String(1/Math.max(.05,scale)));
  softHandle.setAttribute('aria-label',cyl?'Redimensionar área: '+l.width+' por '+l.height+' quadrados':'Ajustar suavização: '+(l.softness??DEFAULT_SOFTNESS)+'%');
  softHandle.title=cyl?'Arraste o canto para ajustar largura e comprimento. Use as setas no teclado.':'Arraste para o centro para suavizar ou para a lateral para definir a borda.';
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
  title.textContent=l.name;color.value=l.color;if(saturation&&saturationNumber)saturation.value=saturationNumber.value=String(l.saturation??100);intensity.value=intensityNumber.value=String(l.intensity);if(l.type!=='cylindrical')radius.value=radiusNumber.value=String(l.radius);enabled.checked=l.enabled;illuminateScene.checked=l.illuminateScene;if(dynamicDistance)dynamicDistance.checked=isDistanceDynamic(l);syncShadowFields(l);
  const focal=l.type==='focal',cyl=l.type==='cylindrical';focalControls.hidden=!directional(l);focalControls.inert=!directional(l);
  if(radiusControls)radiusControls.hidden=cyl;if(apertureControls)apertureControls.hidden=!focal;if(distanceControls)distanceControls.hidden=cyl;
  if(rectangleControls){rectangleControls.hidden=!cyl;rectangleControls.inert=!cyl;}
  if(focal)aperture.value=apertureNumber.value=String(l.aperture);
  if(directional(l)){direction.value=directionNumber.value=String(l.direction);syncSoftness(l);}
  if(cyl)syncRectangleFields(l);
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
 function mutate(patch){if(!canEdit())return;const l=current();if(!l)return;
  // Materialize the legacy default BEFORE changing light intensity. Existing
  // scenes keep exactly the previous shadow strength, without bulk migration.
  if('intensity' in patch&&l.shadowIntensity===undefined)l.shadowIntensity=getShadowIntensity(l);
  Object.assign(l,patch);schedule();
 }
 function add(type,point){
  if(!canEdit()||o.isMoving())return;let scene=getScene();if((scene?.lights||[]).length>=MAX_LIGHTS)return;
  if(!scene){o.ensureScene();scene=getScene();}if(!scene)return;
  scene.lights??=[];let n=1;const prefix=type==='focal'?'Focal':type==='cylindrical'?'Cilíndrica':'Radial',names=new Set(scene.lights.map(l=>l.name));while(names.has(prefix+' '+n))n++;
  const world=o.world(),p=point||{x:world.width/2,y:world.height/2};
  const l=validate({id:'light~'+crypto.randomUUID(),type,name:prefix+' '+n,x:Math.round(clamp(p.x,0,world.width)*10)/10,y:Math.round(clamp(p.y,0,world.height)*10)/10,color:'#ffcf89',intensity:70,radius:6,enabled:true,illuminateScene:false,dynamicDistance:type!=='cylindrical',shadowEnabled:true,shadowStatic:true,shadowIntensity:70,shadowHeight:DEFAULT_SHADOW_HEIGHT,shadowDynamicDefinition:type!=='cylindrical',shadowDefinition:DEFAULT_SHADOW_DEFINITION,...(type==='focal'?{aperture:60,direction:0,softness:DEFAULT_SOFTNESS}:type==='cylindrical'?{width:DEFAULT_RECT_WIDTH,height:DEFAULT_RECT_HEIGHT,direction:0,softness:DEFAULT_SOFTNESS}:{})});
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
    const end=e=>{if(drag?.pointer===e.pointerId){e.stopPropagation();drag=null;schedule();}};b.addEventListener('pointerup',end);b.addEventListener('pointercancel',end);b.addEventListener('lostpointercapture',end);
    b.addEventListener('click',e=>{e.stopPropagation();openEditor(b.dataset.lightId);});
    b.addEventListener('keydown',e=>{if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)||!canEdit())return;e.preventDefault();e.stopPropagation();const item=lights().find(v=>v.id===b.dataset.lightId);if(!item)return;const step=o.cell();move(item.id,{x:item.x+(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0),y:item.y+(e.key==='ArrowDown'?step:e.key==='ArrowUp'?-step:0)});});
   }
   if(b.dataset.lightType!==l.type){b.dataset.lightType=l.type;b.innerHTML=l.type==='cylindrical'?'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="1"/><path d="M7 12h10m-3-3 3 3-3 3"/></svg>':l.type==='focal'?'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12 19 4a17 17 0 0 1 0 16Z"/><path d="M5 12h12"/></svg>':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M9 18h6m-5 3h4M8 15c0-2-4-3-4-7a8 8 0 0 1 16 0c0 4-4 5-4 7v1H8z"/></svg>';}
   b.style.setProperty('--light-direction',(l.direction??0)+'deg');
   b.setAttribute('aria-label',l.name+' — mover iluminação');b.setAttribute('aria-pressed',String(selected===l.id));b.dataset.enabled=String(l.enabled);b.style.left=l.x+'px';b.style.top=l.y+'px';b.style.setProperty('--light-marker-scale',String(1/Math.max(.05,scale)));b.style.setProperty('--light-color',l.color);
  }
 }
 function clearToken(token){
  const old=tokenCache.get(token);if(old?.key){old.overlay.hidden=true;old.key='';}
  if(token.dataset.portableLit==='true'){token.removeAttribute('data-portable-lit');token.querySelector('.token__image')?.style.removeProperty('--portable-light-filter');}
  if(token.dataset.lit!==undefined)token.removeAttribute('data-lit');lit.delete(token);
 }
 function applyPortableToken(token,filter,image){
  if(!filter||!image){clearToken(token);return;}
  if(image.style.getPropertyValue('--portable-light-filter')!==filter)image.style.setProperty('--portable-light-filter',filter);
  if(token.dataset.portableLit!=='true')token.dataset.portableLit='true';
  if(token.dataset.lit!=='true')token.dataset.lit='true';lit.add(token);
 }
 function renderPortableScene(world){
  const sceneLights=visualLights.filter(l=>l.illuminateScene),key=JSON.stringify([visualKey,world.width,world.height]);
  if(key===portableSceneKey)return;
  portableSceneKey=key;
  if(!sceneLights.length){background.hidden=true;if(portableSceneCanvas)portableSceneCanvas.width=portableSceneCanvas.height=1;return;}
  try{
   if(!portableSceneCanvas){portableSceneCanvas=document.createElement('canvas');portableSceneCanvas.className='portable-scene-light';portableSceneCanvas.setAttribute('aria-hidden','true');background.append(portableSceneCanvas);}
   // This world-space canvas contains only the lights permitted to affect the
   // map. Normal translucent color avoids WebKit's nested blending failure.
   background.style.backgroundImage='none';
   const size=renderLightTexture(portableSceneCanvas,sceneLights,world,{maxPixels:600000,maxSide:1200,opacity:.28});
   background.hidden=!size;
   if(size)portableSceneCanvas.hidden=false;
  }catch{
   // An ordinary scene gradient is a last-resort background-only fallback.
   if(portableSceneCanvas)portableSceneCanvas.hidden=true;
   background.style.backgroundImage=sceneLights.filter(l=>l.type==='radial').map(l=>distanceGradient(l,fmt(l.x)+'px '+fmt(l.y)+'px',.28,true)).join(',')||'none';
   background.hidden=false;
  }
 }

 function applyTextureToken(token,texture,rect,image){
  if(!image||!texture){clearToken(token);return;}
  let old=tokenCache.get(token);
  if(!old){const overlay=document.createElement('span');overlay.className='token__illumination';overlay.setAttribute('aria-hidden','true');const field=document.createElement('span');field.className='token__light-field';overlay.append(field);image.after(overlay);old={overlay,field,key:'',parts:new Map()};tokenCache.set(token,old);}
  const source=image.currentSrc||image.src,key=JSON.stringify([texture.url,source,rect.left,rect.top,rect.width,rect.height]);
  if(key===old.key)return;
  if(!old.texture){for(const part of old.parts.values())part.node.remove();old.parts.clear();old.background=null;old.source=null;old.textureUrl=null;old.texture=true;}
  old.key=key;old.overlay.hidden=false;
  if(old.textureUrl!==texture.url){old.textureUrl=texture.url;old.field.style.backgroundImage='url('+JSON.stringify(texture.url)+')';old.field.style.backgroundSize=texture.width+'px '+texture.height+'px';old.field.style.backgroundRepeat='no-repeat';}
  if(old.source!==source){old.source=source;old.overlay.style.setProperty('--light-image','url('+JSON.stringify(source)+')');}
  old.field.style.backgroundPosition=(-rect.left)+'px '+(-rect.top)+'px';
  token.dataset.lit='true';lit.add(token);
 }
 function applyToken(token,patches){
  if(!patches?.length){clearToken(token);return;}
  let old=tokenCache.get(token);
  const image=token.querySelector('.token__image');if(!image)return;
  if(!old){const overlay=document.createElement('span');overlay.className='token__illumination';overlay.setAttribute('aria-hidden','true');const field=document.createElement('span');field.className='token__light-field';overlay.append(field);image.after(overlay);old={overlay,field,key:'',parts:new Map()};tokenCache.set(token,old);}
  if(old.texture){old.texture=false;old.textureUrl=null;old.background=null;old.field.style.backgroundSize='';old.field.style.backgroundPosition='';old.field.style.backgroundRepeat='';}
  const url=image.currentSrc||image.src,key=JSON.stringify([url,patches]);
  if(key===old.key)return;old.key=key;old.source=url;old.overlay.hidden=false;old.overlay.style.setProperty('--light-image','url('+JSON.stringify(url)+')');
  const full=patches.filter(p=>!p.mask&&!p.clip),partial=patches.filter(p=>p.mask||p.clip);
  const bg=full.map(p=>p.gradient).join(',')||'none';
  if(old.background!==bg){old.background=bg;old.field.style.backgroundImage=bg;}
  const wanted=new Set(partial.map(p=>p.id));
  for(const [id,part] of old.parts)if(!wanted.has(id)){part.node.remove();old.parts.delete(id);}
  for(const p of partial){let part=old.parts.get(p.id);if(!part){const node=document.createElement('span');node.className='token__light-patch';old.field.append(node);part={node};old.parts.set(p.id,part);}
   if(part.gradient!==p.gradient){part.gradient=p.gradient;part.node.style.backgroundImage=p.gradient;}
   if(part.clip!==p.clip){part.clip=p.clip;part.node.style.clipPath=p.clip||'none';}
   if(part.mask!==p.mask){part.mask=p.mask;part.node.style.maskImage=p.mask||'none';part.node.style.webkitMaskImage=p.mask||'none';}if(part.composite!==p.maskComposite){part.composite=p.maskComposite;part.node.style.maskComposite=p.maskComposite||'add';part.node.style.webkitMaskComposite=p.maskComposite?'source-in':'source-over';}
  }
  token.dataset.lit='true';lit.add(token);
 }
 // The preview is built once after a stable scene update, never in response
 // to the camera. It is discarded for moving/death-animation tokens so even
 // remote gameplay remains live during a simultaneous pinch.
 function prepareCameraRaster(world,texture,shadowLights,interactive){
  if(!cameraRaster)return;
  if(portableLighting&&visualLights.length){cameraRaster.request(null);return;}
  if(interactive||loading||o.isMoving()||drag||aimDrag||softDrag){cameraRaster.request(null);return;}
  const textureKey=JSON.stringify([visualKey,world.width,world.height]);
  if(visualLights.length&&texture?.key!==textureKey){cameraRaster.request(null);return;}
  const origin=o.origin(),cell=o.cell(),showDamage=document.documentElement.dataset.showTokenDamage!=='false',art=[];
  for(const token of workspace.querySelectorAll(':scope > [data-type="token"]')){
   if(token.dataset.dead==='true'||token.dataset.positioned!=='true')continue;
   if(token.dataset.deathPhase||token.classList.contains('token--moving')||token.classList.contains('token--remote-moving')||o.tokenMoving?.(token)){cameraRaster.request(null);return;}
   const image=token.querySelector('.token__image'),grid=o.tokenGrid(token);
   if(!image?.complete||!image.naturalWidth||!image.naturalHeight||(shadowLights.some(l=>!staticShadows(l))&&shadowRenderer?.mayAnimate?.(image))){cameraRaster.request(null);return;}
   const rect={left:origin.x+grid.col*cell,top:origin.y+grid.row*cell,width:grid.size*cell,height:grid.size*cell};
   const life=parseFloat(token.style.getPropertyValue('--token-life-remaining')||'100');
   art.push({image,rect,rotation:Number(token.dataset.rotation)||0,damage:showDamage?clamp(1-life/100,0,1):0,trace:o.tokenTrace?.(token)||null});
  }
  if(!art.length){cameraRaster.request(null);return;}
  const dropShadow=!shadowLights.length;
  const key=JSON.stringify([sceneId,world,texture?.url,dropShadow,art.map(({image,rect,damage,rotation,trace})=>[image.currentSrc||image.src,image.naturalWidth,image.naturalHeight,rect,damage,rotation,trace])]);
  cameraRaster.request({key,world,tokens:art,textureUrl:texture?.url||null,dropShadow});
 }
 function render(time=0){
  frame=0;const scene=getScene(),items=scene?.lights||[],cell=o.cell();
  if(scene?.id!==sceneId){sceneId=scene?.id;if(!current())closeEditor();markerKey=listKey=lightingKey=visualKey=shadowKey='';textureState=null;detailView=baseShadowView=null;shadowRenderer?.clear();}
  if(selected&&!current())closeEditor();
  const key=JSON.stringify([sceneId,cell,items]);
  if(key!==lightingKey){lightingKey=key;activeLights=prepare(items,cell);
   const effects=effectRenderKeys(sceneId,cell,activeLights);
   visualLights=effects.visualLights;shadowLights=effects.shadowLights;shadowKey=effects.shadowKey;
   if(effects.visualKey!==visualKey){visualKey=effects.visualKey;
   if(!portableLighting){
   const sceneLights=visualLights.filter(l=>l.illuminateScene),layers=sceneLights.filter(l=>l.type==='radial').map(l=>distanceGradient(l,fmt(l.x)+'px '+fmt(l.y)+'px',.60,true));
   background.style.backgroundImage=layers.join(',')||'none';background.hidden=!sceneLights.length;
   const directionalLights=sceneLights.filter(l=>l.type!=='radial'),wanted=new Set(directionalLights.map(l=>l.id));
   for(const [id,node] of focalNodes)if(!wanted.has(id)){node.remove();focalNodes.delete(id);}
   for(const l of directionalLights){let node=focalNodes.get(l.id);if(!node){node=document.createElement('span');node.className='scene-focal-light';background.append(node);focalNodes.set(l.id,node);}
    const cyl=l.type==='cylindrical',q=cyl?l.area:{left:l.x-l.reach,top:l.y-l.reach,width:l.reach*2,height:l.reach*2};
    const mask=cyl?rectangleMask(l,q.left,q.top,q.width,q.height,true):focalMask(l),gradient=cyl?solidGradient(l,.60):distanceGradient(l,'center',.60,true);
    Object.assign(node.style,{left:q.left+'px',top:q.top+'px',width:q.width+'px',height:q.height+'px',transform:cyl?'rotate('+l.direction+'deg)':'none',transformOrigin:'center',backgroundImage:gradient,maskImage:mask||'none',webkitMaskImage:mask||'none',maskComposite:cyl?'intersect':'add',webkitMaskComposite:cyl?'source-in':'source-over'});
   }
   }
   }
  }
  if(dock.dataset.open==='true'&&canEdit())renderList(items);
  renderMarkers(items);renderAim();if(!editor.hidden)positionEditor();
  if(shadowRenderer)workspace.dataset.dynamicShadows=String(shadowLights.length>0);
  if(portableLighting)renderPortableScene(o.world());
  if(!activeLights.length){for(const token of lit){clearToken(token);tokenRenderCache.delete(token);}shadowRenderer?.clear();detailView=baseShadowView=null;cameraRaster?.request(null);return;}
  const origin=o.origin(),scale=o.scale(),bounds=viewport.getBoundingClientRect(),camera=o.camera(),world=o.world();
  const expectedTextureKey=JSON.stringify([visualKey,world.width,world.height]);
  const texture=!portableLighting&&visualLights.length&&textureState?.key===expectedTextureKey&&textureState.width===world.width&&textureState.height===world.height?textureState:null;
  const tokenLightKey=texture?'texture:'+texture.url:visualKey;
  const all=o.tokens(),updates=[],shadowTokens=[];let moving=false,movingCount=0;
  for(const token of all){if(!token.isConnected||token.dataset.dead==='true'){tokenRenderCache.delete(token);updates.push([token,null]);continue;}
   const grid=o.tokenGrid(token),image=token.querySelector('.token__image');let rect={left:origin.x+grid.col*cell,top:origin.y+grid.row*cell,width:grid.size*cell,height:grid.size*cell};
   const inMotion=token.classList.contains('token--moving')||token.classList.contains('token--remote-moving')||!!o.tokenMoving?.(token);
   if(inMotion){moving=true;movingCount++;const visual=o.visualTokenRect?.(token);if(visual)rect=visual;else if(!o.visualTokenRect){const r=token.getBoundingClientRect();rect={left:(r.left-bounds.left-camera.x)/scale,top:(r.top-bounds.top-camera.y)/scale,width:r.width/scale,height:r.height/scale};}}
   const imageKey=image?.currentSrc||image?.src,imageSize=image?.complete?image.naturalWidth+'x'+image.naturalHeight:'pending',prev=tokenRenderCache.get(token),rotation=Number(token.dataset.rotation)||0,shadowMode=o.tokenShadowMode?.(token)||'auto';
   if(!prev||prev.light!==tokenLightKey||prev.image!==imageKey||prev.imageSize!==imageSize||prev.rotation!==rotation||prev.left!==rect.left||prev.top!==rect.top||prev.width!==rect.width||prev.height!==rect.height){
    if(portableLighting){
     const fit=image?.naturalWidth&&image?.naturalHeight?rotatedFit({...containedImageRect(rect,image),rotation}):rect;
     updates.push([token,portableTokenFilter(portableTokenLight(visualLights,fit)),null,image]);
    }else if(texture)updates.push([token,texture,rect,image]);else updates.push([token,tokenLightLayers(visualLights,rect)]);
    tokenRenderCache.set(token,{light:tokenLightKey,image:imageKey,imageSize,rotation,...rect});
   }
   shadowTokens.push({rect,image,moving:inMotion,rotation,shadowMode});
  }
  for(const [token,value,rect,image] of updates){if(portableLighting)applyPortableToken(token,value,image);else if(rect)applyTextureToken(token,value,rect,image);else applyToken(token,value);}
  for(const token of lit)if(!token.isConnected){clearToken(token);tokenRenderCache.delete(token);}
  // Keep a bounded offscreen surface during large formations and many lights.
  // Static scenes retain full resolution; while dragging or moving, adapt
  // raster density to the number of candidate token/source pairs.
  const interactive=moving||drag||aimDrag||softDrag,pairs=shadowTokens.length*shadowLights.length,coarse=o.lowPower?.()??false;
  // Keep the normal raster density stable when just a few tokens move;
  // this lets the first/last frame reuse cached stationary cast stamps.
  const compatibility=shadowRenderer?.mode?.()==='compatibility';
  const baseQuality=coarse?(compatibility?.47:.62):(compatibility?.78:1),work=(drag||aimDrag||softDrag)?pairs:movingCount*shadowLights.length;
  const budget=coarse?35:90,quality=interactive&&work>budget?clamp(baseQuality*Math.sqrt(budget/work),.38,baseQuality):baseQuality;
  // High-DPI tablet screens need fewer raster pixels, not less map detail.
  const dpr=Math.min(root.devicePixelRatio||1,coarse?1:2);
  const beforeRender=root.performance?.now?.()??0;
  const maxShadowPixels=coarse?(compatibility?600000:900000):(compatibility||interactive&&work>budget?1500000:3000000);
  const view=shadowWorldViewport(world,quality*dpr,maxShadowPixels,coarse?1536:2560);
  if(baseShadowView&&view&&(baseShadowView.width!==view.width||baseShadowView.height!==view.height)){detailView=null;shadowRenderer?.setDetailView?.(null);}
  baseShadowView=shadowLights.length?view:null;
  if(!baseShadowView){detailView=null;shadowRenderer?.setDetailView?.(null);}
  else if(!cameraGesturing&&!detailTimer&&!detailView)queueDetail();
  const textureSpec=portableLighting?null:{key:expectedTextureKey,lights:visualLights,world,maxPixels:coarse?600000:2000000,maxSide:coarse?1200:2048};
  shadowRenderer?.render(shadowLights,shadowTokens,view,shadowKey,{cacheCasts:!(drag||aimDrag||softDrag),texture:textureSpec});
  const cost=(root.performance?.now?.()??beforeRender)-beforeRender;
  // Animation itself stays on the compositor. Lighting has its own adaptive
  // budget and catches up to the exact full-quality destination when idle.
  motionInterval=Math.max(coarse?(compatibility?50:32):28,Math.min(120,Math.ceil(cost*1.75)),movingCount*shadowLights.length>100?65:0);
  prepareCameraRaster(world,texture,shadowLights,interactive);
  if(moving)scheduleMotion();
 }
 let motionInterval=33;
 function schedule(){cameraRaster?.suspend();if(frame&&!motionFrame)return;if(frame)cancelAnimationFrame(frame);motionFrame=false;frame=requestAnimationFrame(render);}
 function scheduleMotion(){if(!frame){motionFrame=true;frame=requestAnimationFrame(time=>{frame=0;motionFrame=false;if(time-lastMotion<motionInterval){scheduleMotion();return;}lastMotion=time;render(time);});}}
 // Camera gestures reuse the existing overview raster. After settling,
 // request just the padded detail region without rescanning DOM tokens.
 function queueDetail(){
  if(!detailCanvas||!shadowRenderer?.setDetailView||!baseShadowView||cameraGesturing)return;
  if(detailTimer)clearTimeout(detailTimer);
  detailTimer=setTimeout(()=>{
   detailTimer=0;if(cameraGesturing||!baseShadowView)return;
   const world=o.world(),bounds=viewport.getBoundingClientRect(),coarse=!!o.lowPower?.(),compatibility=shadowRenderer.mode?.()==='compatibility';
   detailView=shadowDetailViewport(world,bounds,o.camera(),o.scale(),root.devicePixelRatio||1,baseShadowView,coarse,compatibility,detailView);
   shadowRenderer.setDetailView(detailView);
  },160);
 }
 function setCameraGesture(active){
  cameraGesturing=!!active;cameraRaster?.setActive(active);shadowRenderer?.setDetailGesture?.(active);
  if(detailTimer){clearTimeout(detailTimer);detailTimer=0;}
  if(!active)queueDetail();
 }
 function cameraChanged(){
  if(typeof queueDetail==='function'&&!cameraGesturing){shadowRenderer?.checkDetailCoverage?.(o.world(),viewport.getBoundingClientRect(),o.camera(),o.scale());queueDetail();}
  if(dock.dataset.open==='true'&&canEdit()){renderMarkers(lights());renderAim();}
  if(!editor.hidden)positionEditor();
 }
 function refresh(){const l=current();if(l&&!editor.hidden&&!editor.contains(document.activeElement))refreshEditor();schedule();}
 tool.addEventListener('click',()=>{if(canEdit())dockSwitch.request('lights',!dockSwitch.requested('lights'));});
 for(const [button,type] of [[palette,'radial'],[focalPalette,'focal'],[cylindricalPalette,'cylindrical']]){
  if(!button)continue;
  button.addEventListener('pointerdown',e=>{if(!canEdit()||e.button!==0)return;suppressClick=false;paletteDrag={pointer:e.pointerId,x:e.clientX,y:e.clientY,moved:false,type};button.setPointerCapture?.(e.pointerId);});
  button.addEventListener('pointermove',e=>{if(paletteDrag?.pointer===e.pointerId&&Math.hypot(e.clientX-paletteDrag.x,e.clientY-paletteDrag.y)>8)paletteDrag.moved=true;});
  button.addEventListener('pointerup',e=>{const d=paletteDrag;paletteDrag=null;if(d?.pointer!==e.pointerId||!d.moved)return;suppressClick=true;const p=o.toWorld(e.clientX,e.clientY),world=o.world();if(p.insideViewport&&p.x>=0&&p.y>=0&&p.x<=world.width&&p.y<=world.height)add(d.type,p);setTimeout(()=>{suppressClick=false;},350);});
  button.addEventListener('pointercancel',()=>{paletteDrag=null;});
  button.addEventListener('click',()=>{if(suppressClick){suppressClick=false;return;}add(type);});
 }
 color.addEventListener('input',()=>mutate({color:color.value}));
 for(const [range,number,key,min,max] of [[saturation,saturationNumber,'saturation',0,200],[intensity,intensityNumber,'intensity',0,100],[radius,radiusNumber,'radius',1,MAX_RADIUS],[rectangleWidth,rectangleWidthNumber,'width',1,MAX_RECT_SIZE],[rectangleHeight,rectangleHeightNumber,'height',1,MAX_RECT_SIZE],[aperture,apertureNumber,'aperture',MIN_APERTURE,MAX_APERTURE],[direction,directionNumber,'direction',0,359],[softness,softnessNumber,'softness',0,100],[shadowIntensity,shadowIntensityNumber,'shadowIntensity',0,100],[shadowHeight,shadowHeightNumber,'shadowHeight',0,100],[shadowDefinition,shadowDefinitionNumber,'shadowDefinition',0,100]]){
  if(!range||!number)continue;
  range.addEventListener('input',()=>{if(range.disabled)return;if((key==='aperture'&&current()?.type!=='focal')||((key==='direction'||key==='softness')&&!directional(current()))||((key==='width'||key==='height')&&current()?.type!=='cylindrical'))return;number.value=range.value;mutate({[key]:Number(range.value)});});
  number.addEventListener('change',()=>{if(number.disabled)return;if((key==='aperture'&&current()?.type!=='focal')||((key==='direction'||key==='softness')&&!directional(current()))||((key==='width'||key==='height')&&current()?.type!=='cylindrical'))return;const n=clamp(Math.round(Number(number.value)||min),min,max);range.value=number.value=String(n);mutate({[key]:n});});
 }
 enabled.addEventListener('change',()=>mutate({enabled:enabled.checked}));illuminateScene.addEventListener('change',()=>mutate({illuminateScene:illuminateScene.checked}));dynamicDistance?.addEventListener('change',()=>{if(current()?.type!=='cylindrical')mutate({dynamicDistance:dynamicDistance.checked});});
 shadowEnabled?.addEventListener('change',()=>{mutate({shadowEnabled:shadowEnabled.checked});if(current())syncShadowFields(current());});
 shadowStatic?.addEventListener('change',()=>{if(!shadowStatic.disabled)mutate({shadowStatic:shadowStatic.checked});});
 shadowDynamic?.addEventListener('change',()=>{if(shadowDynamic.disabled)return;mutate({shadowDynamicDefinition:shadowDynamic.checked});if(current())syncShadowFields(current());});
 // Life changes and removals can happen without moving a token.
 if(shadowRenderer){const observer=new MutationObserver(records=>{if(records.some(record=>record.type==='attributes'||[...record.addedNodes,...record.removedNodes].some(node=>node.nodeType===1&&node.matches('[data-type="token"]'))))schedule();});observer.observe(workspace,{subtree:true,childList:true,attributes:true,attributeFilter:['data-dead','data-death-phase']});workspace.addEventListener('load',e=>{if(e.target.matches('.token__image')){shadowRenderer?.noteImage?.(e.target);schedule();}},true);}
 by('light-close').addEventListener('click',()=>{closeEditor();markerKey=listKey='';schedule();});
 by('light-remove').addEventListener('click',()=>{if(!canEdit()||!current())return;const scene=getScene();scene.lights=scene.lights.filter(l=>l.id!==selected);editorPositions.delete(editorPositionKey());closeEditor();schedule();});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&canEdit()&&(selected||dockSwitch.requested('lights'))){if(selected){closeEditor();markerKey=listKey='';schedule();}else dockSwitch.request('lights',false);e.preventDefault();e.stopImmediatePropagation();}},true);
 window.addEventListener('blur',()=>{drag=null;paletteDrag=null;endAim();endSoftness();finishEditorDrag();schedule();});
 return {schedule,cameraChanged,setCameraGesture,refresh,setRole,setLoading,requestDock:dockSwitch.request,requested:dockSwitch.requested,get applyingDock(){return applyingDock;}};
}
const api={rotationAxes,rotateContact,rotatedFit,shadowModeFor,topDownContact,projectTopDownPart,portableLightingRequired,portableTokenLight,portableTokenFilter,lightTextureSize,renderLightTexture,rectanglePoint,rectangleLocal,rectangleCorner,rectangleBounds,rectangleFeather,rectangleFalloff,rectangleMask,rectanglePatch,rectangleAim,rectangleTip,rectangleResize,MAX_RECT_SIZE,shadowProjection,projectShadowPart,alphaContacts,inferFormationLayout,formationContacts,refineFormationLabels,createFormationLayout,shadowViewport,shadowWorldViewport,shadowDetailViewport,detailShadowTokens,containedImageRect,convertShadowAlpha,createShadowRenderer,castsShadows,staticShadows,getShadowIntensity,effectRenderKeys,hasDynamicDefinition,MAX_SHADOW_OPACITY,DEFAULT_SHADOW_HEIGHT,DEFAULT_SHADOW_DEFINITION,isDistanceDynamic,distanceFalloff,distanceGradient,STATIC_DISTANCE_EDGE_RATIO,clampEditorPosition,initialEditorPosition,editorLinkEndpoints,validate,validateList,prepare,sample,createDockSwitch,create,insideBeam,angularFalloff,INNER_CONE_RATIO,OUTER_CONE_RATIO,DEFAULT_SOFTNESS,coneProfile,focalMask,focalClip,focalTip,focalAim,focalSoftnessPoint,focalSoftnessAt,focalSoftnessTrack,focalOutline,tokenLightPatch,tokenLightLayers,MAX_LIGHTS,MAX_RADIUS,MIN_APERTURE,MAX_APERTURE};if(typeof module==='object')module.exports=api;else root.CombatLighting=api;
})(globalThis);
