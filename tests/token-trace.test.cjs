const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const O=require('../token-selection-outline.js'),Store=require('../project-store.js'),RT=require('../realtime-project.js');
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
 for(const bad of [{enabled:'true'},{thickness:9},{opacity:-1},{color:'red'},{enemyColor:'bad'},{differentiate:null}]){
  const p=structuredClone(master);Object.assign(p.settings.tokenTrace,bad);assert.throws(()=>Store.validateProject(p),/tracejado/);
 }
 const p=structuredClone(master);p.types[0].faction='other';assert.throws(()=>Store.validateProject(p),/token inválido/);
});
test('dash is the sole smoothed exterior, not the outline of internal holes; color and size are customizable',()=>{
 const w=100,h=80,a=new Uint8ClampedArray(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(Math.hypot(x-50,(y-40)*1.2)<30&&Math.hypot(x-50,y-40)>10)a[(y*w+x)*4+3]=255;
 const outline=O.makeOutline(a,w,h),art=O.traceArtwork(outline,'#00ff00',3,()=>{throw Error('SVG fallback')});
 assert.equal((outline.path.match(/M/g)||[]).length,1);
 const svg=decodeURIComponent(art.url);assert.match(svg,/stroke-dasharray="/);assert.match(svg,/#00ff00/);assert.match(svg,/fill="none"/);assert.ok(art.displayWidth>outline.displayWidth);
 assert.strictEqual(O.traceArtwork(outline,'#00ff00',3),art);
 assert.equal(O.traceColor(settings,'enemy'),'#ff0000');assert.equal(O.traceColor(settings,'ally'),'#00ff00');assert.equal(O.traceColor(settings,undefined),'#00ff00');assert.equal(O.traceColor({...settings,differentiate:false},'enemy'),'#00ff00');
});
test('mass trace shares poster reads and raster style, remains independent of selection, and recolors without reading WebP again',async()=>{
 let reads=0;const queue=[],image={src:'formation.webp',naturalWidth:512,naturalHeight:512,complete:true};
 const makeTraceNode=()=>({dataset:{},style:{values:{},setProperty(k,v){this.values[k]=v},removeProperty(k){delete this.values[k]}}});
 const controller=O.create({isEnabled:()=>false,schedule:fn=>queue.push(fn),makeTraceNode,makeCanvas:()=>{const c={width:0,height:0};c.getContext=()=>({drawImage(){reads++},getImageData(){const data=new Uint8ClampedArray(c.width*c.height*4);for(let y=40;y<c.height-40;y++)for(let x=40;x<c.width-40;x++)data[(y*c.width+x)*4+3]=255;return {data}}});return c;}});
 const tokens=Array.from({length:300},()=>({dataset:{selected:'false'},querySelector(s){return s==='.token__image'?image:this.node},append(node){this.node=node}}));
 tokens.forEach(t=>controller.updateTrace(t,{...settings,enabled:false},'ally'));assert.equal(queue.length,0);
 tokens.forEach((t,i)=>controller.updateTrace(t,settings,i%2?'enemy':'ally'));assert.equal(queue.length,1);queue.shift()();await Promise.resolve();
 assert.equal(reads,1);assert.ok(tokens.every(t=>t.node.dataset.ready==='true'&&t.dataset.selected==='false'));
 assert.equal(tokens[0].node.style.values['--trace-color'],'#00ff00');assert.equal(tokens[1].node.style.values['--trace-color'],'#ff0000');
 assert.equal(new Set(tokens.map(t=>t.node.style.values['--trace-image'])).size,2);
 tokens.forEach(t=>controller.updateTrace(t,{...settings,opacity:15,differentiate:false},'enemy'));await Promise.resolve();
 assert.equal(reads,1);assert.equal(queue.length,0);assert.equal(new Set(tokens.map(t=>t.node.style.values['--trace-image'])).size,1);
});
test('trace editor applies only from master and projects to all tokens without modifying selection or art',()=>{
 const nodes=new Map(),byId=id=>{if(!nodes.has(id))nodes.set(id,{style:{setProperty(k,v){this[k]=v}},dataset:{}});return nodes.get(id)};
 const tokens=[{dataset:{tokenType:'t',selected:'true'}},{dataset:{tokenType:'e',selected:'false'}}],updates=[];
 const editor={open:false,showModal(){this.open=true}};
 const c=vm.createContext({TokenSelectionOutline:O,tokenTraceSettings:null,workspaceLayers:byId('workspace-layers'),tokens,TOKEN_TYPES:{t:{faction:'ally'},e:{faction:'enemy'}},selectionOutline:{updateTrace(t,s,f){updates.push({t,s,f})}},document:{getElementById:byId},tokenTraceEditor:editor,browserPreferences:{role:'player'},isMasterMode:()=>true});
 for(const name of ['refreshTokenTrace','setTokenTraceSettings','readTokenTraceEditor','updateTokenTracePreview','openTokenTraceEditor']){const start=html.indexOf('      function '+name+'(');vm.runInContext(html.slice(start,html.indexOf('\n      }',start)+8),c);}
 c.openTokenTraceEditor();assert.equal(editor.open,false);c.setTokenTraceSettings(settings);
 assert.equal(c.workspaceLayers.dataset.tokenTrace,'true');assert.equal(c.workspaceLayers.style['--token-trace-opacity'],'0.7');assert.deepEqual(updates.map(x=>x.f),['ally','enemy']);
 c.browserPreferences.role='master';c.openTokenTraceEditor();assert.equal(editor.open,true);assert.equal(byId('token-trace-enemy-row').hidden,false);assert.equal(byId('token-trace-opacity-value').textContent,'70%');assert.equal(byId('token-trace-enemy-color').value,'#ff0000');
 c.setTokenTraceSettings({...settings,enabled:false});assert.equal(c.workspaceLayers.dataset.tokenTrace,'false');assert.deepEqual(tokens.map(t=>t.dataset.selected),['true','false']);
 assert.match(html,/data-master-only hidden>Tracejado<\/button>/);assert.match(html,/id="token-template-faction"/);assert.match(html,/!\["visible", "absolute", "distance", "opacity", "size", "tokenTrace"\]/);
});

let canvas;try{canvas=require('@napi-rs/canvas')}catch{}
test('native raster variant contains actual separate colored dashes and transparent gaps',{skip:!canvas},async()=>{
 const {createCanvas,loadImage,Path2D}=canvas,previous=global.Path2D;global.Path2D=Path2D;
 try{
  const art=createCanvas(120,120),c=art.getContext('2d');c.fillStyle='#fff';c.beginPath();c.arc(60,60,40,0,Math.PI*2);c.fill();
  const outline=O.makeOutline(c.getImageData(0,0,120,120).data,120,120),variant=O.traceArtwork(outline,'#35f7a1',2,()=>createCanvas(1,1));
  assert.match(variant.url,/^url\("data:image\/png;base64,/);
  const image=await loadImage(Buffer.from(variant.url.match(/base64,([^"]+)/)[1],'base64')),out=createCanvas(image.width,image.height);out.getContext('2d').drawImage(image,0,0);
  const data=out.getContext('2d').getImageData(0,0,out.width,out.height).data;
  let colored=0,gaps=0;for(let i=0;i<data.length;i+=4)if(data[i+3]>240){assert.ok(Math.abs(data[i]-53)<3&&Math.abs(data[i+1]-247)<3&&Math.abs(data[i+2]-161)<3);colored++;}
  for(let i=0;i<360;i++){const x=Math.round(out.width/2+86*Math.cos(i*Math.PI/180)),y=Math.round(out.height/2+86*Math.sin(i*Math.PI/180));if(data[(y*out.width+x)*4+3]===0)gaps++;}
  assert.ok(colored>200);assert.ok(gaps>40&&gaps<320,'real gaps in the outline instead of solid stroke');assert.equal(data[(Math.floor(out.height/2)*out.width+Math.floor(out.width/2))*4+3],0);
 }finally{global.Path2D=previous;}
});
