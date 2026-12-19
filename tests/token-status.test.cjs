const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const script=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
function source(name){const i=script.indexOf(`      function ${name}(`);return i<0?'':script.slice(i,script.indexOf('\n      }',i)+8);}
function setup(){
  let timerId=0;const timers=new Map(),opened=new Set();
  const makeToken=id=>({isConnected:true,dataset:{tokenId:id,selected:'false'},captures:new Set(),
    setPointerCapture(id){this.captures.add(id)},hasPointerCapture(id){return this.captures.has(id)},releasePointerCapture(id){this.captures.delete(id)},
    getBoundingClientRect:()=>({left:0,right:200,top:0,bottom:200})});
  const a=makeToken('soldados-01'),b=makeToken('soldados-02');
  const c=vm.createContext({browserPreferences:{role:'master'},isMasterMode:()=>true,TOKEN_TYPES:{},tokenIds:new WeakMap(),tokenData:new Map(),tokenTapCandidates:new Map(),
    TOKEN_TAP_MOVE_TOLERANCE:12,TOKEN_STATUS_HOLD_MS:400,state:{isMoving:false,touchMode:false},
    touchDeselectPointers:new Map(),hasPriorityTool:()=>false,selected:[],tokens:[a,b],
    movementHistory:[],movementRedoHistory:[],MOVEMENT_HISTORY_LIMIT:5,updateMovementHistoryUI(){},cancelTokenDeath(){},beginTokenDeath(){},
    setTokenSelected:(token,value)=>{token.dataset.selected=String(value)},
    reconcileSelectionArtifacts:(before,after)=>{c.selected=after;c.reconciled={before,after}},
    updateTokenSelectionNumbers(){},updateGridPointMarkers(){},closeTokenActionMenu(){},
    getSelectedTokensInNumberOrder:()=>c.selected,openTokenStatus(token){opened.add(c.tokenIds.get(token))},
    openTokenActionMenuAtClient(x,y,token){c.menu={x,y,token}},closeAllTokenStatus(){opened.clear()},toggleTokenSelection(token){token.dataset.selected=token.dataset.selected==='true'?'false':'true'},
    window:{setTimeout(fn){const id=++timerId;timers.set(id,fn);return id},clearTimeout:id=>timers.delete(id)},
    performance:{now:()=>1000},statusLongClickToken:null,statusLongClickUntil:0,
    a,b,opened,timers});
  for(const name of ['canEditTokenLife','getTokenStatusOutline','registerTokenData','getTokenInfo','clearTokenSelection','openStatusForToken','releaseTokenPressPointer',
    'cancelTokenPress','cancelAllTokenPresses','beginTokenPress','moveTokenPress','endTokenPress'])vm.runInContext(source(name),c);
  assert.equal(vm.runInContext('typeof beginTokenPress',c),'function','token press classification is missing');
  vm.runInContext('registerTokenData(a);registerTokenData(b)',c);
  c.event=(id=1,overrides={})=>({pointerId:id,pointerType:'mouse',isPrimary:true,button:0,buttons:1,clientX:100,clientY:100,
    target:{closest:()=>null},...overrides});
  c.hold=()=>{for(const [id,fn] of [...timers]){timers.delete(id);fn()}};
  return c;
}
test('identity stays immutable and each token has its own initial life/status record',()=>{
  const c=setup();assert.equal(vm.runInContext('getTokenInfo(a).life',c),10000);assert.equal(vm.runInContext('getTokenInfo(a).status',c),'Normal');
  c.a.dataset.tokenId='changed';assert.equal(vm.runInContext('getTokenInfo(a).id',c),'soldados-01');
  assert.throws(()=>vm.runInContext('"use strict";getTokenInfo(a).id="changed"',c));
  vm.runInContext('getTokenInfo(a).life=9000',c);assert.equal(vm.runInContext('getTokenInfo(b).life',c),10000);
});
test('instances inherit template health/status and retain an immutable type link',()=>{
 const c=setup();c.TOKEN_TYPES.soldiers={id:'soldiers',maxLife:12000,status:'Pronto'};
 c.newToken={dataset:{tokenId:'soldados-08',tokenType:'soldiers'}};
 vm.runInContext('registerTokenData(newToken)',c);
 assert.equal(vm.runInContext('getTokenInfo(newToken).life',c),12000);
 assert.equal(vm.runInContext('getTokenInfo(newToken).maxLife',c),12000);
 assert.equal(vm.runInContext('getTokenInfo(newToken).status',c),'Pronto');
 assert.equal(vm.runInContext('getTokenInfo(newToken).typeId',c),'soldiers');
 assert.throws(()=>vm.runInContext('"use strict";getTokenInfo(newToken).typeId="other"',c));
 c.newToken.dataset.tokenType='other';assert.equal(vm.runInContext('getTokenInfo(newToken).typeId',c),'soldiers');
});
test('short mouse click selects only on release',()=>{
  const c=setup();c.e=c.event();vm.runInContext('beginTokenPress(e,a)',c);assert.equal(c.a.dataset.selected,'false');
  vm.runInContext('endTokenPress(e)',c);assert.equal(c.a.dataset.selected,'true');assert.equal(c.timers.size,0);assert.equal(c.a.captures.size,0);
});
test('holding opens status without selection and release preserves the panel',()=>{
  const c=setup();c.e=c.event();vm.runInContext('beginTokenPress(e,a)',c);c.hold();assert.ok(c.opened.has('soldados-01'));assert.equal(c.a.dataset.selected,'false');
  vm.runInContext('endTokenPress(e)',c);assert.ok(c.opened.has('soldados-01'));assert.equal(c.a.dataset.selected,'false');
});
test('individual holds accumulate panels and a multi-selection hold opens the selected group',()=>{
  const c=setup();c.e=c.event();vm.runInContext('beginTokenPress(e,a)',c);c.hold();vm.runInContext('endTokenPress(e);beginTokenPress(e,b)',c);c.hold();
  assert.deepEqual([...c.opened],['soldados-01','soldados-02']);vm.runInContext('endTokenPress(e)',c);
  c.opened.clear();c.selected=[c.a,c.b];c.a.dataset.selected=c.b.dataset.selected='true';c.state.selectionOrder=[c.a,c.b];
  vm.runInContext('beginTokenPress(e,b)',c);c.hold();assert.equal(c.opened.size,2);
  assert.equal(c.a.dataset.selected,'false');assert.equal(c.b.dataset.selected,'false');
  assert.equal(c.state.selectionOrder.length,0);assert.equal(c.reconciled.after.length,0);
  vm.runInContext('endTokenPress(e)',c);assert.equal(c.b.dataset.selected,'false');assert.equal(c.opened.size,2);
});
test('movement, cancelled gestures and priority activation prevent stale hold timers',()=>{
  const c=setup();c.e=c.event();vm.runInContext('beginTokenPress(e,a)',c);c.e=c.event(1,{clientX:140});vm.runInContext('moveTokenPress(e)',c);c.hold();vm.runInContext('endTokenPress(e)',c);
  assert.equal(c.opened.size,0);assert.equal(c.a.dataset.selected,'false');
  c.e=c.event();vm.runInContext('beginTokenPress(e,a);cancelAllTokenPresses()',c);c.hold();assert.equal(c.opened.size,0);assert.equal(c.a.captures.size,0);
  c.hasPriorityTool=()=>true;vm.runInContext('beginTokenPress(e,a)',c);assert.equal(c.timers.size,0);
});
test('touch selected-token hold opens the action menu without changing selection; unselected still opens status',()=>{
  const c=setup();c.state.touchMode=true;c.e=c.event(1,{pointerType:'touch'});vm.runInContext('beginTokenPress(e,a);endTokenPress(e)',c);assert.equal(c.a.dataset.selected,'true');
  vm.runInContext('beginTokenPress(e,a)',c);c.hold();vm.runInContext('endTokenPress(e)',c);assert.equal(c.a.dataset.selected,'true');assert.equal(c.menu.token,c.a);assert.equal(c.opened.size,0);
  vm.runInContext('beginTokenPress(e,b)',c);c.hold();vm.runInContext('endTokenPress(e)',c);assert.equal(c.opened.size,1);
});
test('status placement stays within the card and avoids an occupied panel when space exists',()=>{
  const c=setup();vm.runInContext(source('clamp')+source('getTokenStatusPosition'),c);
  c.anchor={left:100,right:148,top:250,bottom:298};c.bounds={width:340,height:740};c.occupied=[];
  const first=vm.runInContext('getTokenStatusPosition(anchor,168,90,bounds,occupied)',c);
  assert.ok(first.x>=8&&first.y>=8&&first.x+168<=332&&first.y+90<=732);
  c.occupied=[first];const second=vm.runInContext('getTokenStatusPosition(anchor,168,90,bounds,occupied)',c);
  assert.ok(second.x+168<=first.x||first.x+168<=second.x||second.y+90<=first.y||first.y+90<=second.y);
});
test('outside click and Escape close panels, while clicks inside and long-release clicks preserve them',()=>{
  const c=setup();const panels=new Map([['soldados-01',{}]]);c.tokenStatusPanels=panels;
  c.closeAllTokenStatus=()=>panels.clear();c.listeners=new Map();c.document={addEventListener:(type,fn)=>c.listeners.set(type,fn)};
  const start=script.indexOf('      document.addEventListener("click", event => {\n        if (!tokenStatusPanels.size');
  // The next priority-listener registration is the end of this independent dismiss block.
  const stop=script.indexOf('      ["pointerdown",',start);
  vm.runInContext(script.slice(start,stop),c);
  c.listeners.get('click')({target:{closest:selector=>selector.includes('.token-status')?{}:null}});assert.equal(panels.size,1);
  c.statusLongClickToken=c.a;c.statusLongClickUntil=1600;
  c.listeners.get('click')({target:{closest:selector=>selector.includes('data-type')?c.a:null}});assert.equal(panels.size,1);
  c.listeners.get('click')({target:{closest:()=>null}});assert.equal(panels.size,0);
  panels.set('soldados-01',{});let stopped=false;c.listeners.get('keydown')({key:'Escape',preventDefault(){},stopImmediatePropagation(){stopped=true}});
  assert.equal(panels.size,0);assert.equal(stopped,true);
});

test('context menus during a hold cannot bubble into map selection actions',()=>{
  const c=setup();c.e=c.event();vm.runInContext('beginTokenPress(e,a)',c);c.hold();
  const start=script.indexOf('token.addEventListener("contextmenu", event => {');
  const end=script.indexOf('          if (performance.now() < suppressContextMenuUntil)',start);
  const body=script.slice(start+'token.addEventListener("contextmenu", event => {'.length,end);
  c.token=c.a;let prevented=false,stopped=false;
  c.contextEvent={pointerId:1,preventDefault(){prevented=true},stopPropagation(){stopped=true}};
  vm.runInContext('(event => {'+body+'})(contextEvent)',c);
  assert.equal(prevented,true);assert.equal(stopped,true);
});

test('connector reaches behind the card in all directions and hides when overlapping',()=>{
  const c=setup();vm.runInContext(source('clamp')+source('getTokenStatusLink'),c);
  c.anchor={left:100,right:140,top:100,bottom:140};
  for(const [panel,expected] of [
    [{x:160,y:80,width:100,height:80},[144,120,210,120]],
    [{x:0,y:80,width:80,height:80},[96,120,40,120]],
    [{x:80,y:0,width:80,height:80},[120,96,120,40]],
    [{x:80,y:160,width:80,height:80},[120,144,120,200]]]){
    c.panel=panel;const r=vm.runInContext('getTokenStatusLink(anchor,panel)',c);
    assert.deepEqual([r.x1,r.y1,r.x2,r.y2],expected);
  }
  c.panel={x:0,y:180,width:80,height:80};
  const diagonal=vm.runInContext('getTokenStatusLink(anchor,panel)',c);
  assert.equal(diagonal.x2,40);assert.equal(diagonal.y2,220);
  assert.equal(diagonal.x1,100.8);assert.equal(diagonal.y1,144);
  c.panel={x:0,y:0,width:80,height:80};
  const corner=vm.runInContext('getTokenStatusLink(anchor,panel)',c);
  const expected=100-4/Math.sqrt(2);
  assert.ok(Math.abs(corner.x1-expected)<1e-9);assert.ok(Math.abs(corner.y1-expected)<1e-9);
  c.panel={x:80,y:80,width:80,height:80};const r=vm.runInContext('getTokenStatusLink(anchor,panel)',c);
  assert.equal(r.x1,r.x2);assert.equal(r.y1,r.y2);
});
test('mouse and touch drag cards independently with bounded positions and clean capture release',()=>{
  for(const pointerType of ['mouse','touch']){
    const c=setup();c.tokenStatusDrag=null;c.workspaceCard={clientWidth:340,clientHeight:600};
    c.scheduleTokenStatusPositions=()=>{};
    c.panel={element:c.a,position:{x:150,y:200,width:168,height:90}};
    c.a.classList={add(){},remove(){}};
    for(const name of ['clamp','beginTokenStatusDrag','moveTokenStatusDrag','finishTokenStatusDrag'])vm.runInContext(source(name),c);
    c.e=c.event(1,{pointerType,stopPropagation(){},preventDefault(){}});
    vm.runInContext('beginTokenStatusDrag(e,panel)',c);assert.ok(c.a.captures.has(1));
    c.e=c.event(1,{pointerType,clientX:800,clientY:-200,stopPropagation(){},preventDefault(){}});
    vm.runInContext('moveTokenStatusDrag(e)',c);
    assert.equal(c.panel.manualPosition.x,164);assert.equal(c.panel.manualPosition.y,8);
    assert.equal(c.a.dataset.selected,'false');
    vm.runInContext('finishTokenStatusDrag(e)',c);assert.equal(c.tokenStatusDrag,null);assert.equal(c.a.captures.size,0);
  }
});

test('status visuals are independent of movement selection, reused on reopen and removed on close',()=>{
  const c=setup();
  const makeNode=()=>({children:[],attrs:{},classList:{add(){}},style:{},
    append(...items){this.children.push(...items)},setAttribute(key,value){this.attrs[key]=value},
    addEventListener(){},remove(){this.removed=true}});
  c.document={createElement:makeNode,createElementNS:makeNode};
  c.tokenStatusLayer=makeNode();c.tokenStatusLinks=makeNode();c.tokenStatusSpectra=makeNode();
  c.tokenStatusPanels=new Map();c.tokenLifeFormat=new Intl.NumberFormat('pt-BR');
  c.positionTokenStatusPanels=()=>{};c.finishTokenStatusDrag=()=>{};c.tokenStatusFrame=0;
  c.a.style={setProperty(){}};
  vm.runInContext(source('getTokenDamagePercent')+source('updateTokenHealthVisuals'),c);
  vm.runInContext(source('openTokenStatus')+source('closeAllTokenStatus'),c);
  vm.runInContext('openTokenStatus(a);openTokenStatus(a)',c);
  assert.equal(c.tokenStatusPanels.size,1);assert.equal(c.tokenStatusLinks.children.length,2);
  assert.equal(c.a.dataset.selected,'false');assert.equal(c.tokenStatusSpectra.children.length,1);
  const panel=c.tokenStatusPanels.get('soldados-01');assert.equal(panel.life.textContent,'10.000');
  assert.equal(panel.actions.hidden,false);c.browserPreferences.role='player';vm.runInContext('updateTokenHealthVisuals(a)',c);assert.equal(panel.actions.hidden,true);assert.equal(panel.subtract.disabled,true);assert.equal(panel.add.disabled,true);
  assert.equal(panel.link.attrs.stroke,`url(#${panel.spectrum.id})`);
  vm.runInContext('closeAllTokenStatus()',c);
  assert.equal(c.tokenStatusPanels.size,0);
  for(const node of [panel.element,panel.link,panel.outline,panel.spectrum])assert.equal(node.removed,true);
  assert.equal(c.a.dataset.selected,'false');
});

test('health changes affect only the matching token, clamp at zero and reverse its damage overlay',()=>{
  const c=setup();c.tokenStatusPanels=new Map();c.scheduleTokenStatusPositions=()=>{};
  const css=new Map();c.a.style={setProperty:(key,value)=>css.set(key,value)};c.b.style={setProperty(){}};
  c.tokenLifeFormat=new Intl.NumberFormat('pt-BR');
  const panel={life:{},actions:{},subtract:{},add:{}};c.tokenStatusPanels.set('soldados-01',panel);
  for(const name of ['getTokenDamagePercent','updateTokenHealthVisuals','applyTokenLifeState','changeTokenLife'])vm.runInContext(source(name),c);
  for(let i=0;i<5;i++)vm.runInContext('changeTokenLife(a,-1000)',c);
  assert.equal(vm.runInContext('getTokenInfo(a).life',c),5000);assert.equal(css.get('--token-life-remaining'),'50%');
  assert.equal(panel.life.textContent,'5.000');assert.equal(vm.runInContext('getTokenInfo(b).life',c),10000);
  for(let i=0;i<6;i++)vm.runInContext('changeTokenLife(a,-1000)',c);
  assert.equal(vm.runInContext('getTokenInfo(a).life',c),0);assert.equal(css.get('--token-life-remaining'),'0%');assert.equal(panel.subtract.disabled,true);
  vm.runInContext('changeTokenLife(a,1000)',c);assert.equal(css.get('--token-life-remaining'),'10%');assert.equal(panel.subtract.disabled,false);
  for(let i=0;i<12;i++)vm.runInContext('changeTokenLife(a,1000)',c);
  assert.equal(vm.runInContext('getTokenInfo(a).life',c),10000);assert.equal(css.get('--token-life-remaining'),'100%');assert.equal(panel.add.disabled,true);
  vm.runInContext('changeTokenLife(a,-1000)',c);assert.equal(panel.add.disabled,false);
  vm.runInContext('getTokenInfo(a).maxLife=9500;changeTokenLife(a,1000)',c);
  assert.equal(vm.runInContext('getTokenInfo(a).life',c),9500);
});
test('health buttons do not begin a status-card drag',()=>{
  const c=setup();c.tokenStatusDrag=null;c.panel={position:{x:0,y:0},element:{}};
  c.e=c.event(1,{target:{closest:()=>({tagName:'BUTTON'})},stopPropagation(){},preventDefault(){throw Error('button click prevented')}});
  vm.runInContext(source('beginTokenStatusDrag')+'beginTokenStatusDrag(e,panel)',c);
  assert.equal(c.tokenStatusDrag,null);
});
