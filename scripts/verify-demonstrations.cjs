// Two real browser pages, production controller/merge/store, simulated Firestore transport.
// No production project is read or written.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const codec=require('../project-store.js'),rt=require('../realtime-project.js');
const fixture=rt.shared({version:1,types:[{id:'t',name:'Soldado',instancePrefix:'soldado',image:'Midia/Storage/Tokens/Soldados 01 PNG.png',gridSize:1,maxLife:10000,status:'Normal'}],statuses:[],maps:[],activeSceneId:'s',settings:{visible:true,absolute:false,distance:1.5,size:48,opacity:40},scenes:[{id:'s',name:'Cena compartilhada',canvas:{width:1900,height:1050},grid:{visible:true,absolute:false,distance:1.5,size:48,opacity:40},backgroundUrl:'',imageRect:null,fileName:'',fileSize:0,tokens:[{id:'a',typeId:'t',col:4,row:0,size:1,life:10000,maxLife:10000,status:'Normal'},{id:'b',typeId:'t',col:-4,row:0,size:1,life:10000,maxLife:10000,status:'Normal'}]}]});
const initialParts=codec.partitionProject(fixture),database=new Map([['projects/main',{revision:1,keys:Object.keys(initialParts)}],...Object.entries(initialParts).map(([key,json])=>['projects/main/parts/'+key,{json:rt.encodePart(json,1)}])]);
const transactions=new Map(),clients=new Map(),stats={reads:0,writes:0,commits:0};let nextTransaction=0,port;
const queryDocs=()=>[...database].filter(([key])=>key.startsWith('projects/main/parts/')&&!key.split('/').pop().startsWith('~')).map(([key,value])=>({id:key.split('/').pop(),value}));
const watched=(ref,key)=>ref==='project'?key.startsWith('projects/main/parts/')&&!key.split('/').pop().startsWith('~'):key===ref;
const payload=ref=>ref==='project'?queryDocs():{exists:database.has(ref),value:database.get(ref)};
const publish=(changed=[])=>{for(const [client,ref] of clients){const count=changed.filter(key=>watched(ref,key)).length;if(!count)continue;stats.reads+=count;client.write('data: '+JSON.stringify(payload(ref))+'\n\n')}};
const firebaseStub=`
export const initializeFirestore=()=>({});export const memoryLocalCache=()=>({});export const doc=(db,...parts)=>parts.join('/');export const collection=doc;export const query=ref=>({path:ref});export const documentId=()=>null;export const where=()=>null;export const serverTimestamp=()=>0;
async function request(url,data){const r=await fetch(url,{method:data?'POST':'GET',headers:{'content-type':'application/json'},body:data?JSON.stringify(data):undefined});return r.json()}
export async function runTransaction(db,callback){for(let attempt=0;attempt<8;attempt++){const {id}=await request('/test/start');const pending=[];const result=await callback({get:async ref=>{const value=await request('/test/read?tx='+id+'&path='+encodeURIComponent(ref));return {exists:()=>value.exists,data:()=>value.value}},set:(ref,value)=>pending.push([ref,value]),delete:ref=>pending.push([ref,null])});const commit=await request('/test/commit',{id,pending});if(commit.ok)return result;}throw Error('transaction retry exhausted')}
export function onSnapshot(ref,options,next,error){const stream=new EventSource('/test/watch?path='+encodeURIComponent(typeof ref==='string'?ref:'project'));stream.onmessage=event=>{const data=JSON.parse(event.data),metadata={hasPendingWrites:false,fromCache:false};next(Array.isArray(data)?{metadata,docs:data.map(item=>({id:item.id,data:()=>item.value}))}:{metadata,exists:()=>data.exists,data:()=>data.value})};stream.onerror=()=>error?.(Error('test connection closed'));return()=>stream.close()}`;
(async()=>{const root=path.resolve(__dirname,'..');const server=http.createServer(async(req,res)=>{const url=new URL(req.url,'http://localhost');if(url.pathname==='/test/start'){const id=++nextTransaction;transactions.set(id,{snapshot:structuredClone(database),revision:database.get('projects/main').revision,reads:new Set()});res.end(JSON.stringify({id}));return}if(url.pathname==='/test/read'){const tx=transactions.get(Number(url.searchParams.get('tx'))),key=url.searchParams.get('path');stats.reads++;tx.reads.add(key);res.end(JSON.stringify({exists:tx.snapshot.has(key),value:tx.snapshot.get(key)}));return}if(url.pathname==='/test/commit'){let text='';for await(const piece of req)text+=piece;const {id,pending}=JSON.parse(text),tx=transactions.get(id);transactions.delete(id);if(pending.length&&[...tx.reads].some(key=>JSON.stringify(database.get(key))!==JSON.stringify(tx.snapshot.get(key)))){res.end('{"ok":false}');return}for(const [key,value] of pending){stats.writes++;if(value===null)database.delete(key);else database.set(key,value)}if(pending.length){stats.commits++;publish(pending.map(([key])=>key))}res.end('{"ok":true}');return}if(url.pathname==='/test/watch'){res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive'});const ref=url.searchParams.get('path')||'project';clients.set(res,ref);stats.reads+=ref==='project'?queryDocs().length:1;res.write('data: '+JSON.stringify(payload(ref))+'\n\n');req.on('close',()=>clients.delete(res));return}const file=path.join(root,url.pathname==='/'?'index.html':decodeURIComponent(url.pathname));try{res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':file.endsWith('.png')?'image/png':'image/jpeg');res.end(fs.readFileSync(file))}catch{res.statusCode=404;res.end()}});await new Promise(r=>server.listen(0,'127.0.0.1',r));port=server.address().port;
const browser=await chromium.launch({headless:true,...(process.env.COMBATMAPS_BROWSER_PATH?{executablePath:process.env.COMBATMAPS_BROWSER_PATH}:{}),args:['--no-sandbox','--single-process','--no-zygote']});const phoneBrowser=await chromium.launch({headless:true,...(process.env.COMBATMAPS_BROWSER_PATH?{executablePath:process.env.COMBATMAPS_BROWSER_PATH}:{}),args:['--no-sandbox','--single-process','--no-zygote']});try{const desktop=await browser.newContext(),mobile=await phoneBrowser.newContext(),errors=[];
for(const context of [desktop,mobile]){await context.addInitScript(()=>{Object.defineProperty(window,'indexedDB',{value:{open(){throw Error('Persistent project storage must not be used')}}});const original=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(key!=='combatmaps.browser-preferences.v1')throw Error('Persistent project storage must not be used');return original.call(this,key,value)};localStorage.setItem('combatmaps.browser-preferences.v1',JSON.stringify({role:'master',visible:true,opacity:10}))});
await context.route('https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js',r=>r.fulfill({contentType:'application/javascript',body:'export const initializeApp=()=>({});'}));await context.route('https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js',r=>r.fulfill({contentType:'application/javascript',body:firebaseStub}));
await context.route('https://api.github.com/repos/AlexMalls/CombatMaps/git/trees/main?recursive=1',r=>r.fulfill({json:{tree:[{path:'Midia/Storage/Tokens/Soldados 01 PNG.png',type:'blob',size:916483}]}}));
await context.route('https://raw.githubusercontent.com/**/Midia/Storage/**',r=>r.fulfill({body:fs.readFileSync(path.join(root,'Midia/Storage/Tokens/Soldados 01 PNG.png')),contentType:'image/png'}));
}
const pc=await desktop.newPage(),phone=await mobile.newPage();await phone.addInitScript(()=>{const realNow=Date.now;Date.now=()=>realNow()+120000});pc.on('pageerror',e=>errors.push(e.message));phone.on('pageerror',e=>errors.push(e.message));await pc.setViewportSize({width:1440,height:900});await phone.setViewportSize({width:844,height:390});await Promise.all([pc.goto('http://127.0.0.1:'+port),phone.goto('http://127.0.0.1:'+port)]);await Promise.all([pc.waitForSelector('#token-a'),phone.waitForSelector('#token-a')]);
const initialStats={...stats};await pc.waitForTimeout(1500);assert.equal(stats.writes,initialStats.writes);assert.equal(stats.reads,initialStats.reads,'idle browsers must not poll Firestore');
await phone.mouse.move(400,190);await phone.mouse.wheel(0,-400);await phone.waitForTimeout(400);const phoneCamera=await phone.locator('#camera-stage').getAttribute('style');assert.equal(stats.writes,0,'local camera must not create cloud writes');
await phone.evaluate(()=>window.retainedToken=document.getElementById('token-a'));await pc.locator('#grid-trigger').click();await pc.locator('#grid-value').fill('2');await pc.locator('#grid-value').press('Enter');await phone.waitForFunction(()=>document.getElementById('grid-distance').value==='2');assert.equal(await phone.locator('#camera-stage').getAttribute('style'),phoneCamera);assert.equal(await phone.evaluate(()=>window.retainedToken===document.getElementById('token-a')),true,'grid distance must not recreate tokens');assert.equal(stats.commits,1);await pc.locator('#grid-trigger').click();
const afterOpacity={...stats};await pc.waitForTimeout(1300);assert.equal(stats.commits,afterOpacity.commits,'no echo writes');
for(const [page,name] of [[pc,'Alê'],[phone,'Lua']]){
 await page.locator('#app-settings-trigger').click();
 await page.locator('#change-user-role').click();
 await page.locator('button[data-user-role="player"]').click();
 await page.locator('#player-name').fill(name);
 await page.locator('#player-name').press('Enter');
}
const revisionBefore=database.get('projects/main').revision;
async function at(page,col,row){return page.evaluate(({col,row})=>{const stage=document.getElementById('camera-stage'),r=stage.getBoundingClientRect(),scale=r.width/stage.offsetWidth;return {x:r.left+(stage.offsetWidth/2+col*48)*scale,y:r.top+(stage.offsetHeight/2+row*48)*scale}},{col,row})}
async function tool(page,name){if(await page.locator('#tools-panel').isHidden())await page.locator('#tools-trigger').click();await page.locator('[data-tool="'+name+'"]').click()}
await tool(pc,'ruler');
await phone.evaluate(()=>{
  window.rulerFrames=[];
  function sample(){
    const line=document.querySelector('#shared-demonstrations [data-shared-ruler]');
    if(line)window.rulerFrames.push(Number(line.getAttribute('x2')));
    if(window.rulerFrames.at(-1)!==854)requestAnimationFrame(sample);
  }
  sample();
});
const start=await at(pc,-5,-2),end=await at(pc,-2,1);await pc.mouse.move(start.x,start.y);await pc.mouse.down();await pc.mouse.move(end.x,end.y,{steps:8});
await phone.waitForSelector('#shared-demonstrations [data-shared-ruler]');await phone.waitForFunction(()=>[...document.querySelectorAll('#shared-demonstrations text')].some(n=>n.textContent==='6'));
assert.equal(await phone.locator('#ruler-layer').getAttribute('data-active'),'false','remote tool must not activate the local ruler');
await phone.waitForFunction(()=>window.rulerFrames.at(-1)===854,null,{timeout:5000});
assert.ok(await phone.evaluate(()=>window.rulerFrames.some(x=>x>710&&x<854)),'remote ruler must travel through intermediate positions');
const rulerLine=await phone.locator('#shared-demonstrations [data-shared-ruler]').evaluate(n=>['x1','y1','x2','y2'].map(k=>Number(n.getAttribute(k))));assert.deepEqual(rulerLine,[710,429,854,573]);
await tool(phone,'highlight');
await pc.evaluate(()=>{
  window.fadedCells=false;
  const layer=document.querySelector('#shared-demonstrations');
  const observer=new MutationObserver(()=>{
    if([...layer.querySelectorAll('.grid-highlight-cell')].some(n=>n.getAnimations().length)){
      window.fadedCells=true;observer.disconnect();
    }
  });
  observer.observe(layer,{subtree:true,childList:true});
});
const highlightButton=phone.locator('[data-tool="highlight"]');await highlightButton.focus();await phone.keyboard.press('ArrowLeft');await phone.locator('[data-highlight-shape="cone"]').click();
const hstart=await at(phone,0,0),hend=await at(phone,2,1);await phone.mouse.move(hstart.x,hstart.y);await phone.mouse.down();await phone.mouse.move(hend.x,hend.y,{steps:6});
await pc.waitForSelector('#shared-demonstrations .grid-highlight-cell');assert.equal(database.get('projects/main').revision,revisionBefore,'temporary tools must not save the project');
assert.ok(await pc.evaluate(()=>window.fadedCells),'remote cells should animate into view');
for (const page of [pc,phone]) {
 await page.waitForFunction(()=>document.querySelector('[data-tool-author="ruler"]')?.textContent==='Alê'&&document.querySelector('[data-tool-author="highlight"]')?.textContent==='Lua',null,{timeout:5000});
}
await phone.mouse.up();await pc.waitForTimeout(1200);
assert.equal(await pc.locator('[data-tool-author="highlight"]').textContent(),'Lua');assert.ok(await pc.locator('#shared-demonstrations .grid-highlight-cell').count()>0,'committed highlights stay visible');
await pc.screenshot({path:'/tmp/shared-tools-pc.png'});await phone.screenshot({path:'/tmp/shared-tools-phone.png'});
await pc.mouse.up();await phone.waitForFunction(()=>!document.querySelector('#shared-demonstrations [data-shared-ruler]'));
assert.ok(await pc.locator('#shared-demonstrations .grid-highlight-cell').count()>0,'finishing one author tool must preserve the other author');
await tool(pc,'ruler');await pc.locator('#token-a').click();const target=await at(pc,6,3);await pc.mouse.click(target.x,target.y);await phone.waitForSelector('#shared-demonstrations [data-shared-move="a"]');assert.equal(await phone.locator('#token-a').getAttribute('data-selected'),'false');
await pc.mouse.click(target.x,target.y);await phone.waitForFunction(()=>!document.querySelector('#shared-demonstrations [data-shared-move]'));
const clear=await at(phone,0,0);await phone.mouse.click(clear.x,clear.y,{button:'right'});await pc.waitForFunction(()=>!document.querySelector('#shared-demonstrations .grid-highlight-cell'));
await pc.waitForFunction(()=>!document.querySelector('[data-tool-author]'));
await phone.waitForFunction(()=>!document.querySelector('[data-tool-author]'));
const quiet={...stats};await pc.waitForTimeout(1600);assert.deepEqual(stats,quiet,'cleared tools must not create idle reads or writes');assert.equal(database.get('projects/main').revision,revisionBefore);
console.log('PASS shared ruler during drag, cone preview and commit, simultaneous authors, grid coordinates across zoom, destination guides, clearing, no project writes or idle traffic');
await pc.screenshot({path:'/tmp/realtime-pc.png'});await phone.screenshot({path:'/tmp/realtime-phone.png'});const settled={...stats};await pc.waitForTimeout(2000);assert.equal(stats.writes,settled.writes);assert.deepEqual(errors,[]);console.log('PASS demonstration isolation, no local storage, no page errors. Stats:',stats);
}finally{for(const client of clients.keys())client.end();await browser.close();await phoneBrowser.close();server.close()}})().catch(error=>{console.error(error);process.exit(1)});
