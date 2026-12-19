const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const O=require('../token-contour.js'),Raster=require('../camera-raster.js'),Store=require('../project-store.js'),RT=require('../realtime-project.js');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const settings={...O.DEFAULT_TRACE,enabled:true,differentiate:true,color:'#00ff00',enemyColor:'#ff0000',opacity:70,thickness:3};
const project=()=>({version:1,types:[{id:'a',name:'Aliado',image:'Midia/Storage/Tokens/a.webp',gridSize:1,maxLife:100},{id:'b',name:'Inimigo',image:'Midia/Storage/Tokens/b.png',gridSize:1,maxLife:100,faction:'enemy'}],statuses:[],maps:[],scenes:[{id:'s',canvas:{width:480,height:480},grid:{size:48},tokens:[{id:'u',typeId:'a',col:1,row:1,size:1,life:100,maxLife:100}]}],activeSceneId:'s',settings:{opacity:10,visible:false}});
test('trace and faction remain backward compatible, shared, and survive persistence and cloud merges',()=>{
 const old=project(),master=structuredClone(old),player=structuredClone(old);master.settings.tokenTrace=settings;master.types[0].faction='ally';player.scenes[0].tokens[0].col=3;player.settings.opacity=95;
 assert.deepEqual(Store.validateProject(old),old);
 assert.deepEqual(Store.joinProject(Store.partitionProject(Store.validateProject(master))),master);
 assert.deepEqual(RT.shared(master).settings,{tokenTrace:RT.canonical(settings)});
 assert.equal(RT.positionChanges(old,master),null);assert.deepEqual(RT.positionChanges(old,player),[{id:'u',col:3,row:1}]);
 for(const next of [RT.merge(old,master,player),RT.merge(old,player,master)]){
  assert.deepEqual(next.settings.tokenTrace,RT.canonical(settings));assert.equal(next.scenes[0].tokens[0].col,3);assert.equal(next.types[0].faction,'ally');
 }
 const empty={...master,activeSceneId:null};assert.deepEqual(RT.shared(empty).settings.tokenTrace,RT.canonical(settings));
 for(const bad of [{enabled:'true'},{thickness:9},{thickness:0},{thickness:.05},{thickness:'0.2'},{opacity:-1},{color:'red'},{enemyColor:'bad'},{differentiate:null}]){
  const p=structuredClone(master);Object.assign(p.settings.tokenTrace,bad);assert.throws(()=>Store.validateProject(p),/tracejado/);
 }
 const p=structuredClone(master);p.types[0].faction='other';assert.throws(()=>Store.validateProject(p),/token inválido/);
});

function fakeDocument(){
 class Node{
  constructor(tag){this.tag=tag;this.attrs={};this.children=[];this.style={};this.writes=0;}
  setAttribute(k,v){this.attrs[k]=String(v);this.writes++;}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
 }
 const body=new Node('body');
 return {body,createElementNS:(ns,tag)=>new Node(tag)};
}
test('live filters use native current SourceAlpha, retain gaps and original art without curvature or blur',()=>{
 const document=fakeDocument(),controller=O.create({document});
 const svg=document.body.children[0],filters=svg.children[0].children;
 assert.equal(filters.length,4);
 assert.equal(svg.attrs.width,'0');
 controller.configure(settings);
 for(const filter of filters){
  const [dilate,subtract,flood,composite,merge]=filter.children;
  assert.equal(filter.attrs.primitiveUnits,'userSpaceOnUse');
  assert.equal(dilate.tag,'feMorphology');assert.equal(dilate.attrs.in,'SourceAlpha');assert.equal(dilate.attrs.operator,'dilate');assert.equal(dilate.attrs.radius,'3');
  assert.equal(subtract.attrs.in2,'SourceAlpha');assert.equal(subtract.attrs.operator,'out');
  assert.equal(flood.attrs['flood-opacity'],'0.7');assert.equal(flood.attrs['flood-color'],filter.attrs.id.includes('enemy')?'#ff0000':'#00ff00');
  assert.equal(composite.attrs.in2,'ring');assert.equal(merge.children[1].attrs.in,'SourceGraphic');
  assert.ok(!filter.children.some(n=>n.tag==='feGaussianBlur'||n.tag==='feImage'));
 }
 assert.equal(O.traceColor(settings,'enemy'),'#ff0000');assert.equal(O.traceColor(settings,'ally'),'#00ff00');assert.equal(O.traceColor(settings,undefined),'#00ff00');assert.equal(O.traceColor({...settings,differentiate:false},'enemy'),'#00ff00');
 assert.equal(O.traceSpec({...settings,opacity:0},'enemy'),null);assert.equal(O.traceSpec({...settings,enabled:false},'enemy'),null);
});
test('mass animated tokens share four native filters with no extra images or per-frame JS work',()=>{
 const document=fakeDocument(),controller=O.create({document});
 const tokens=Array.from({length:300},()=>({writes:0,dataset:{selected:'false'},style:{setProperty(k,v){this[k]=v;this.writes=(this.writes||0)+1}}}));
 controller.configure(settings);
 tokens.forEach((t,i)=>controller.update(t,settings,i%2?'enemy':'ally',96));
 assert.equal(document.body.children.length,1);
 assert.equal(tokens[0].style['--token-live-contour'],'url("#combat-contour-ally")');assert.equal(tokens[1].style['--token-live-contour'],'url("#combat-contour-enemy")');
 for(let frame=0;frame<120;frame++)tokens.forEach((t,i)=>controller.update(t,settings,i%2?'enemy':'ally',96));
 assert.ok(tokens.every(t=>t.style.writes===1&&t.dataset.selected==='false'));
 controller.configure({...settings,opacity:15});
 assert.ok(tokens.every(t=>t.style.writes===1));
 controller.update(tokens[1],{...settings,differentiate:false},'enemy',8);
 assert.equal(tokens[1].style['--token-live-contour'],'url("#combat-contour-ally-small")');
});
test('contour editor applies only from master and projects to all tokens without modifying selection or art',()=>{
 const nodes=new Map(),byId=id=>{if(!nodes.has(id))nodes.set(id,{style:{setProperty(k,v){this[k]=v}},dataset:{}});return nodes.get(id)};
 const tokens=[{dataset:{tokenType:'t',selected:'true'}},{dataset:{tokenType:'e',selected:'false'}}],updates=[];
 const editor={open:false,showModal(){this.open=true}};
 const c=vm.createContext({TokenContour:O,tokenTraceSettings:null,workspaceLayers:byId('workspace-layers'),tokens,TOKEN_TYPES:{t:{faction:'ally'},e:{faction:'enemy'}},state:{size:48},tokenContour:{configure(s){this.settings=s},update(t,s,f){updates.push({t,s,f})}},document:{getElementById:byId},tokenTraceEditor:editor,browserPreferences:{role:'player'},isMasterMode:()=>true});
 for(const name of ['refreshTokenTrace','setTokenTraceSettings','readTokenTraceEditor','updateTokenTracePreview','openTokenTraceEditor']){const start=html.indexOf('      function '+name+'(');vm.runInContext(html.slice(start,html.indexOf('\n      }',start)+8),c);}
 c.openTokenTraceEditor();assert.equal(editor.open,false);c.setTokenTraceSettings(settings);
 assert.equal(c.workspaceLayers.dataset.tokenTrace,'true');assert.equal(c.tokenContour.settings.opacity,70);assert.deepEqual(updates.map(x=>x.f),['ally','enemy']);
 c.browserPreferences.role='master';c.openTokenTraceEditor();assert.equal(editor.open,true);assert.equal(byId('token-trace-enemy-row').hidden,false);assert.equal(byId('token-trace-opacity-value').textContent,'70%');assert.equal(byId('token-trace-enemy-color').value,'#ff0000');
 c.setTokenTraceSettings({...settings,enabled:false});assert.equal(c.workspaceLayers.dataset.tokenTrace,'false');assert.deepEqual(tokens.map(t=>t.dataset.selected),['true','false']);
 assert.match(html,/data-master-only hidden>Contorno dos tokens<\/button>/);assert.match(html,/id="token-template-faction"/);assert.match(html,/!\["visible", "absolute", "distance", "opacity", "size", "tokenTrace"\]/);
 assert.doesNotMatch(html,/class="token__trace"/);
 const css=fs.readFileSync(require('node:path').join(__dirname,'../lighting.css'),'utf8');
 assert.match(css,/var\(--portable-light-filter,brightness\(1\)\) var\(--token-live-contour,brightness\(1\)\)/);
});
let canvas;try{canvas=require('@napi-rs/canvas')}catch{}
test('camera raster outlines disconnected figures, inner holes and one-pixel equipment and preserves original artwork',{skip:!canvas},async()=>{
 const {createCanvas,loadImage}=canvas,makeCanvas=()=>createCanvas(1,1);
 const art=createCanvas(80,80),c=art.getContext('2d');c.fillStyle='#234567';
 c.fillRect(12,15,22,28);c.clearRect(19,22,8,10);c.fillRect(43,32,22,30);c.fillRect(49,9,1,23);
 const image=await loadImage(art.toBuffer('image/png')),out=makeCanvas();
 const trace={color:'#ff0000',thickness:2,opacity:70};
 Raster.renderTokenRaster(out,{world:{width:150,height:150},tokens:[{image,rect:{left:20,top:20,width:80,height:80},trace}]},{makeCanvas});
 const pixel=(x,y)=>Array.from(out.getContext('2d').getImageData(x+20,y+20,1,1).data);
 const red=(x,y)=>{const p=pixel(x,y);assert.ok(p[0]>245&&p[1]<5&&p[2]<5&&p[3]>=175&&p[3]<=182,JSON.stringify({x,y,p}));};
 red(11,30);red(34,30);red(19,26);red(48,12);red(50,12);red(42,45);red(65,45);
 assert.deepEqual(pixel(15,20),[35,69,103,255]);assert.deepEqual(pixel(22,26),[0,0,0,0]);assert.deepEqual(pixel(38,30),[0,0,0,0]);
});
test('each changed animation frame is outlined from its own alpha, never from a shared poster',{skip:!canvas},()=>{
 const {createCanvas}=canvas,makeCanvas=()=>createCanvas(1,1);
 const frame=createCanvas(64,64),c=frame.getContext('2d'),horizontal=makeCanvas(),vertical=makeCanvas(),trace={color:'#ff0000',thickness:1,opacity:100};
 c.fillRect(8,8,10,10);let r=Raster.rasterContour(frame,trace,1,1,{makeCanvas,horizontal,vertical}),pixel=(x,y)=>r.outline.getContext('2d').getImageData(x+r.px,y+r.py,1,1).data[3];
 assert.equal(pixel(7,12),255);assert.equal(pixel(39,12),0);
 c.clearRect(0,0,64,64);c.fillRect(40,8,10,10);r=Raster.rasterContour(frame,trace,1,1,{makeCanvas,horizontal,vertical});
 assert.equal(pixel(7,12),0);assert.equal(pixel(39,12),255);
});

test('fine thickness is normalized, saved and synchronized without integer rounding',()=>{
 for(const thickness of [.1,.2,.4,.9,1.1,2.5,6]){
  const next={...settings,thickness};
  assert.equal(O.traceSettings(next).thickness,thickness);
  const p=project();p.settings.tokenTrace=next;
  assert.equal(Store.validateProject(p).settings.tokenTrace.thickness,thickness);
  assert.equal(Store.joinProject(Store.partitionProject(p)).settings.tokenTrace.thickness,thickness);
  assert.equal(RT.shared(p).settings.tokenTrace.thickness,thickness);
 }
 assert.equal(O.traceSettings({...settings,thickness:.24}).thickness,.2);
 assert.equal(O.traceSettings({...settings,thickness:0}).thickness,.1);
 assert.equal(O.traceSettings({...settings,thickness:7}).thickness,6);
 assert.equal(O.traceSettings({...settings,thickness:NaN}).thickness,O.DEFAULT_TRACE.thickness);
 assert.match(html,/id="token-trace-thickness" type="range" min="0.1" max="6" step="0.1"/);
});
test('live subpixel contour interpolates alpha coverage before independent color and opacity',()=>{
 const document=fakeDocument(),controller=O.create({document}),filter=document.body.children[0].children[0].children[0];
 controller.configure({...settings,thickness:.1});
 const [upper,blend,subtract,flood]=filter.children;
 assert.equal(upper.attrs.radius,'1');
 assert.equal(blend.attrs.operator,'arithmetic');
 assert.equal(blend.attrs.in,'SourceAlpha');
 assert.equal(blend.attrs.k2,'0.9');assert.equal(blend.attrs.k3,'0.1');
 assert.equal(subtract.attrs.in,'expanded');
 assert.equal(flood.attrs['flood-opacity'],'0.7');
 controller.configure({...settings,thickness:1.6});
 const [lower,high,mix]=filter.children;
 assert.equal(lower.attrs.radius,'1');assert.equal(high.attrs.radius,'2');
 assert.equal(mix.attrs.k2,'0.4');assert.equal(mix.attrs.k3,'0.6');
 controller.configure({...settings,thickness:1});
 assert.equal(filter.children.length,5);assert.equal(filter.children[0].attrs.radius,'1');
});
test('pinch raster supports distinct fractional outlines without forcing one opaque pixel',{skip:!canvas},()=>{
 const {createCanvas}=canvas,makeCanvas=()=>createCanvas(1,1),horizontal=makeCanvas(),vertical=makeCanvas();
 const frame=createCanvas(48,48);frame.getContext('2d').fillRect(12,12,24,24);
 const coverage=(thickness,scale,x)=>{
  const {outline,px,py}=Raster.rasterContour(frame,{color:'#ff0000',thickness,opacity:100},scale,scale,{makeCanvas,horizontal,vertical});
  return outline.getContext('2d').getImageData(x+px,24+py,1,1).data[3];
 };
 const thin=coverage(.1,1,11),half=coverage(.5,1,11),full=coverage(1,1,11);
 assert.ok(thin>10&&thin<40,thin);assert.ok(half>100&&half<150,half);assert.equal(full,255);
 assert.equal(coverage(.5,1,10),0);
 assert.equal(coverage(.5,2,11),255);
 assert.equal(coverage(.5,2,10),0);
 assert.equal(coverage(1,2,10),255);
 assert.equal(coverage(.1,1,13),0);
});
