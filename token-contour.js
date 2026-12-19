// Persistent, unsmoothed outline of the actually displayed alpha channel.
// A same-document SVG filter acts on the native image, including animated
// WebP/GIF frames, so no poster extraction, duplicate animation clock or CORS
// pixel reads are needed for the live contour.
(function(root){
'use strict';
const DEFAULT_TRACE=Object.freeze({enabled:false,differentiate:false,color:'#cfffe8',enemyColor:'#ff7777',thickness:2,opacity:85});
function traceSettings(value){
 const color=(v,fallback)=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)?v.toLowerCase():fallback;
 const number=(v,fallback,min,max,precision=1)=>Number.isFinite(v)?Math.max(min,Math.min(max,Math.round(v*precision)/precision)):fallback;
 return {enabled:value?.enabled===true,differentiate:value?.differentiate===true,color:color(value?.color,DEFAULT_TRACE.color),enemyColor:color(value?.enemyColor,DEFAULT_TRACE.enemyColor),thickness:number(value?.thickness,DEFAULT_TRACE.thickness,.1,6,10),opacity:number(value?.opacity,DEFAULT_TRACE.opacity,0,100)};
}
function traceColor(settings,faction){return settings.differentiate&&faction==='enemy'?settings.enemyColor:settings.color;}
function traceSpec(settings,faction){
 if(!settings?.enabled||settings.opacity<=0)return null;
 return {color:traceColor(settings,faction),thickness:settings.thickness,opacity:settings.opacity};
}
// Four shared filters: two faction colors, and a wider filter region for
// very small grid footprints. The radius is in fitted map pixels, never
// in the image's original pixel dimensions.
function filterId(settings,faction,size=48){
 const side=settings.differentiate&&faction==='enemy'?'enemy':'ally';
 return 'combat-contour-'+side+(size*.16<settings.thickness+1?'-small':'');
}
function create({document=root.document}={}){
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
 svg.setAttribute('aria-hidden','true');svg.setAttribute('width','0');svg.setAttribute('height','0');
 svg.style.cssText='position:absolute;pointer-events:none;overflow:hidden;width:0;height:0';
 const defs=document.createElementNS(ns,'defs');svg.append(defs);
 const nodes=[];
 for(const side of ['ally','enemy'])for(const small of [false,true]){
  const filter=document.createElementNS(ns,'filter'),pad=small?100:16;
  const attr=(element,values)=>{for(const [k,v] of Object.entries(values))element.setAttribute(k,String(v));return element;};
  attr(filter,{id:'combat-contour-'+side+(small?'-small':''),filterUnits:'objectBoundingBox',primitiveUnits:'userSpaceOnUse',x:-pad+'%',y:-pad+'%',width:100+2*pad+'%',height:100+2*pad+'%','color-interpolation-filters':'sRGB'});
  defs.append(filter);nodes.push({side,filter});
 }
 // Do not use display:none on the SVG: WebKit must retain the definitions.
 document.body.append(svg);
 let filterKey='';
 function configure(settings){
  const key=JSON.stringify([settings.color,settings.enemyColor,settings.thickness,settings.opacity]);if(key===filterKey)return;
  filterKey=key;
  const low=Math.floor(settings.thickness),high=Math.ceil(settings.thickness),fraction=Number((settings.thickness-low).toFixed(1));
  for(const {side,filter} of nodes){
   const children=[];
   const add=(tag,attrs,parent=null)=>{
    const node=document.createElementNS(ns,tag);
    for(const [k,v] of Object.entries(attrs))node.setAttribute(k,String(v));
    if(parent)parent.append(node);else children.push(node);
    return node;
   };
   // Morphology kernels can snap to whole pixels. Interpolate their alpha
   // coverage, including the zero-radius original, to retain subpixel strokes.
   // Whole-pixel thicknesses keep the original inexpensive single kernel.
   const expanded='expanded';
   if(low===high){
    add('feMorphology',{in:'SourceAlpha',operator:'dilate',radius:low,result:expanded});
   }else{
    const lower=low?'lower':'SourceAlpha';
    if(low)add('feMorphology',{in:'SourceAlpha',operator:'dilate',radius:low,result:lower});
    add('feMorphology',{in:'SourceAlpha',operator:'dilate',radius:high,result:'upper'});
    add('feComposite',{in:lower,in2:'upper',operator:'arithmetic',k1:0,k2:Number((1-fraction).toFixed(1)),k3:fraction,k4:0,result:expanded});
   }
   add('feComposite',{in:expanded,in2:'SourceAlpha',operator:'out',result:'ring'});
   add('feFlood',{'flood-color':side==='enemy'?settings.enemyColor:settings.color,'flood-opacity':settings.opacity/100,result:'ink'});
   add('feComposite',{in:'ink',in2:'ring',operator:'in',result:'colored'});
   const merge=add('feMerge',{});add('feMergeNode',{in:'colored'},merge);add('feMergeNode',{in:'SourceGraphic'},merge);
   filter.replaceChildren(...children);
  }
 }
 configure(DEFAULT_TRACE);

 const applied=new WeakMap();
 function update(token,settings,faction,size){
  if(!settings.enabled)return;
  const id=filterId(settings,faction,size);
  if(applied.get(token)===id)return;
  applied.set(token,id);
  // Keep fragment references as an inline style so Safari resolves the URL
  // against this document, not against an external stylesheet.
  token.style.setProperty('--token-live-contour','url("#'+id+'")');
 }
 return {configure,update};
}
const api={DEFAULT_TRACE,traceSettings,traceColor,traceSpec,filterId,create};if(typeof module==='object')module.exports=api;else root.TokenContour=api;
})(globalThis);
