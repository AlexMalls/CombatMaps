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
(async()=>{const root=path.resolve(__dirname,'..');const server=http.createServer(async(req,res)=>{const url=new URL(req.url,'http://localhost');if(url.pathname==='/test/start'){const id=++nextTransaction;transactions.set(id,{snapshot:structuredClone(database),revision:database.get('projects/main').revision,reads:new Set()});res.end(JSON.stringify({id}));return}if(url.pathname==='/test/read'){const tx=transactions.get(Number(url.searchParams.get('tx'))),key=url.searchParams.get('path');stats.reads++;tx.reads.add(key);res.end(JSON.stringify({exists:tx.snapshot.has(key),value:tx.snapshot.get(key)}));return}if(url.pathname==='/test/commit'){let text='';for await(const piece of req)text+=piece;const {id,pending}=JSON.parse(text),tx=transactions.get(id);transactions.delete(id);if(pending.length&&[...tx.reads].some(key=>JSON.stringify(database.get(key))!==JSON.stringify(tx.snapshot.get(key)))){res.end('{"ok":false}');return}for(const [key,value] of pending){stats.writes++;if(value===null)database.delete(key);else database.set(key,value)}if(pending.length){stats.commits++;publish(pending.map(([key])=>key))}res.end('{"ok":true}');return}if(url.pathname==='/test/watch'){res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive'});const ref=url.searchParams.get('path')||'project';clients.set(res,ref);stats.reads+=ref==='project'?queryDocs().length:1;res.write('data: '+JSON.stringify(payload(ref))+'\n\n');req.on('close',()=>clients.delete(res));return}const file=path.join(root,url.pathname==='/'?'index.html':decodeURIComponent(url.pathname));try{res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':file.endsWith('.png')?'image/png':'image/jpeg');res.end(file.endsWith('index.html')?fs.readFileSync(file,'utf8').replace('      initializeUserRole();', `      window.movementTest = { plan(grouped) { clearAllGridPoints(); clearTokenSelection(); selectTokenSet(tokens); const selected = getSelectedTokensInNumberOrder(); replaceGridPointMarkersFromData(selected.map((t,index) => ({selectionIndex:index,...getTokenGridState(t),row:getTokenGridState(t).row+2,groupId:grouped?'gesture-test':undefined}))); }, send:executeMoveSelection };
      initializeUserRole();`):fs.readFileSync(file))}catch{res.statusCode=404;res.end()}});await new Promise(r=>server.listen(0,'127.0.0.1',r));port=server.address().port;
const browser=await chromium.launch({headless:true,...(process.env.COMBATMAPS_BROWSER_PATH?{executablePath:process.env.COMBATMAPS_BROWSER_PATH}:{}),args:['--no-sandbox','--single-process','--no-zygote']});const phoneBrowser=await chromium.launch({headless:true,executablePath:process.env.COMBATMAPS_BROWSER_PATH,args:['--no-sandbox','--single-process','--no-zygote']});try{const context=await browser.newContext(),phoneContext=await phoneBrowser.newContext({hasTouch:true,isMobile:true}),errors=[];
for(const targetContext of [context,phoneContext]){
await targetContext.addInitScript(()=>{Object.defineProperty(window,'indexedDB',{value:{open(){throw Error('Persistent project storage must not be used')}}});const original=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(key!=='combatmaps.browser-preferences.v1')throw Error('Persistent project storage must not be used');return original.call(this,key,value)}});
await targetContext.route('https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js',r=>r.fulfill({contentType:'application/javascript',body:'export const initializeApp=()=>({});'}));await targetContext.route('https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js',r=>r.fulfill({contentType:'application/javascript',body:firebaseStub}));
await targetContext.route('https://api.github.com/repos/AlexMalls/CombatMaps/git/trees/main?recursive=1',r=>r.fulfill({json:{tree:[{path:'Midia/Storage/Tokens/Soldados 01 PNG.png',type:'blob',size:916483}]}}));
await targetContext.route('https://raw.githubusercontent.com/**/Midia/Storage/**',r=>r.fulfill({body:fs.readFileSync(path.join(root,'Midia/Storage/Tokens/Soldados 01 PNG.png')),contentType:'image/png'}));
}
const pc=await context.newPage(),phone=await phoneContext.newPage();pc.on('pageerror',e=>errors.push(e.message));phone.on('pageerror',e=>errors.push(e.message));await pc.setViewportSize({width:1440,height:900});await phone.setViewportSize({width:844,height:390});await Promise.all([pc.goto('http://127.0.0.1:'+port),phone.goto('http://127.0.0.1:'+port)]);await Promise.all([pc.waitForSelector('#token-a'),phone.waitForSelector('#token-a')]);
async function settings(page,open){if(await page.locator('#app-settings-trigger').getAttribute('aria-expanded')!==String(open))await page.locator('#app-settings-trigger').click();await page.waitForTimeout(220)}
await pc.locator('button[data-user-role="master"]').click();await phone.locator('button[data-user-role="player"]').click();await phone.locator('#player-name').fill('  Alê   Silva ');await phone.locator('#player-name').press('Enter');
await phone.reload();await phone.waitForSelector('#token-a');
assert.equal(await phone.locator('#user-role-dialog').isVisible(),false);
await phone.evaluate(()=>window.movementTest.plan(false));
await phone.evaluate(()=>window.movementTest.send());
await pc.waitForFunction(()=>document.querySelectorAll('.movement-request').length===2);
assert.equal(await pc.locator('.movement-request strong').first().textContent(),'Alê Silva');
assert.equal(await phone.locator('#token-a').getAttribute('data-grid-row'),'0');
assert.equal(await pc.locator('#token-a').getAttribute('data-grid-row'),'0');
assert.equal(await phone.locator('#players-trigger').isVisible(),false);
const gear=await pc.locator('#app-settings-trigger').boundingBox(),icon=await pc.locator('#players-trigger').boundingBox();
assert.ok(icon.x>=gear.x+gear.width && Math.abs(icon.y-gear.y)<1);
await pc.locator('#players-trigger').click();
await pc.getByRole('button',{name:'Expulsar Alê Silva'}).waitFor({timeout:5000});
await pc.locator('#players-trigger').click();
await pc.getByRole('button',{name:'Recusar todos',exact:true}).click();
await phone.waitForFunction(()=>!document.querySelector('[data-pending-move]'));
assert.equal(await phone.locator('#token-a').getAttribute('data-selected'),'true');
assert.equal(await phone.locator('#token-a').getAttribute('data-grid-row'),'0');
await phone.locator('#app-settings-trigger').click();await phone.locator('#change-user-role').click();
await phone.locator('button[data-user-role="player"]').click();
const input=phone.locator('#player-name');assert.equal(await input.inputValue(),'Alê Silva');
await input.fill('   ');await input.press('Enter');assert.equal(await input.isVisible(),true);
await input.fill('Lua');await input.press('Enter');
await phone.evaluate(()=>window.movementTest.plan(true));await phone.evaluate(()=>window.movementTest.send());
await pc.waitForFunction(()=>document.querySelectorAll('.movement-request').length===1);
assert.equal(await pc.locator('.movement-request p').textContent().then(t=>t.includes('#1')&&t.includes('#2')),true);
assert.equal(await pc.locator('.movement-request strong').textContent(),'Lua');
const selectionBefore=await pc.locator('#token-a').getAttribute('data-selected');
await pc.locator('.movement-request').hover();assert.equal(await pc.locator('.token--request-highlight').count(),2);
assert.equal(await pc.locator('#token-a').getAttribute('data-selected'),selectionBefore);
await pc.mouse.move(50,50);assert.equal(await pc.locator('.token--request-highlight').count(),0);
await pc.screenshot({path:'/tmp/movement-queue-pending.png'});
await phone.reload();await phone.waitForSelector('#token-a');await phone.waitForSelector('[data-pending-move]');
await pc.getByRole('button',{name:'Aceitar',exact:true}).click();
await phone.waitForFunction(()=>document.querySelector('#token-a').dataset.gridRow==='2'&&document.querySelector('#token-b').dataset.gridRow==='2');
await pc.waitForFunction(()=>document.querySelector('#token-a').dataset.gridRow==='2');
for (const page of [pc,phone]) {
 const motion=await page.locator('#token-a').evaluate(token=>{
  const animation=token.getAnimations().find(a=>a.transitionProperty==='top');
  if(!animation)return null;
  animation.pause();const duration=animation.effect.getTiming().duration,values=[];
  for(const fraction of [0,.25,.5,.75,1]){animation.currentTime=duration*fraction;values.push(parseFloat(getComputedStyle(token).top));}
  animation.finish();return {duration,values};
 });
 assert.ok(motion,'shared movement must animate rather than teleport');
 const [start,quarter,middle,threeQuarter,end]=motion.values,span=end-start;
 assert.ok(motion.duration>=500&&motion.duration<=1000);
 assert.ok((quarter-start)/span<.2,'slow start');assert.ok(Math.abs((middle-start)/span-.5)<.02,'fast middle');assert.ok((end-threeQuarter)/span<.2,'slow arrival');
}
console.log('PASS approved movement accelerates then decelerates on both devices');

assert.equal(await phone.locator('[data-pending-move]').count(),0);
const queue=JSON.parse(database.get('projects/main/parts/~movement-requests').json);assert.equal(queue.pending.length,0);assert.equal(queue.decisions.filter(d=>d.status==='accepted').length,1);
console.log('PASS individual requests, grouped stack, no movement before approval, rejection preserves selection, pending survives reload, atomic approval synchronized across browsers');
await phone.evaluate(()=>{window.movementTest.plan(true);window.movementTest.send()});
await pc.waitForFunction(()=>document.querySelectorAll('.movement-request').length===1,null,{timeout:4000});
await pc.locator('#players-trigger').click();
pc.once('dialog',d=>d.accept());
await pc.getByRole('button',{name:'Expulsar Lua'}).click({timeout:5000});
await phone.locator('#removed-notice').waitFor({timeout:5000});
assert.equal(await phone.locator('main.workspace').evaluate(n=>n.inert),true);
await pc.waitForFunction(()=>!document.querySelector('.movement-request')&&!document.querySelector('#players-list li'));
assert.equal(await phone.locator('#token-a').getAttribute('data-grid-row'),'2');
assert.equal(await pc.locator('#players-list li').count(),0);
await phone.locator('button[data-user-role="player"]').click();
await phone.locator('#player-name').press('Enter');
await pc.getByRole('button',{name:'Expulsar Lua'}).waitFor({timeout:6000});
await phone.waitForSelector('#token-a');
assert.equal(await phone.locator('#user-role-dialog').isVisible(),false);
console.log('PASS master roster beside settings, removal resets player and cancels pending requests, explicit re-entry');
await pc.screenshot({path:'/tmp/movement-requests-pc.png'});await phone.screenshot({path:'/tmp/movement-requests-phone.png'});
await pc.waitForTimeout(2200);const settled={...stats};await pc.waitForTimeout(2000);assert.equal(stats.writes,settled.writes);assert.deepEqual(errors,[]);console.log('PASS no browser project persistence, no idle writes, no page errors. Stats:',stats);
}finally{for(const client of clients.keys())client.end();await browser.close();await phoneBrowser.close();server.close()}})().catch(error=>{console.error(error);process.exit(1)});
