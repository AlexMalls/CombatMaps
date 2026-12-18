const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),Store=require('../project-store.js'),Rt=require('../realtime-project.js');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
function source(name){const start=html.indexOf('      function '+name+'(');assert.ok(start>=0,name);return html.slice(start,html.indexOf('\n      }',start)+8);}
function setup(){
 const infoMap=new Map(),ids=new WeakMap(),removed=[],animated=[],messages=[],calls=[];
 function make(id,typeId,connected=false){const t={dataset:{tokenId:id,tokenType:typeId},isConnected:connected,remove(){this.isConnected=false;removed.push(id)}};ids.set(t,id);infoMap.set(id,{id,typeId,life:100,maxLife:100});return t;}
 const a=make('a','t',true),b=make('b','u',true),d=make('d','t'),e=make('e','u'),m=make('m','t'),undone=make('undone','t'),inactiveUndone=make('other-undo','t');
 const scenes=[{id:'s1',name:'Primeira',workspaceTokens:[a,b]},{id:'s2',name:'Segunda',workspaceTokens:[d,e],history:{undo:[],redo:[{kind:'spawn',token:inactiveUndone}]}}],maps=[{id:'map',workspaceTokens:[m]}],types={t:{id:'t',name:'Tropa'},u:{id:'u',name:'Unidade'}};
 const c=vm.createContext({browserPreferences:{role:'master'},isMasterMode:()=>true,assetExplorer:{open:true},sceneEditor:{open:false},tokenTemplateEditor:{open:false},TOKEN_TYPES:types,activeSceneId:'s1',scenes,maps,tokens:[a,b],state:{isMoving:false,moveSelectionOrder:[a]},movementHistory:[{items:[{token:a},{token:b}]},{kind:'health',token:a}],movementRedoHistory:[{kind:'spawn',token:undone}],tokenClipboard:[{typeId:'t'},{typeId:'u'}],tokenIds:ids,tokenData:infoMap,getTokenInfo:t=>infoMap.get(ids.get(t)),confirm:msg=>{messages.push(msg);return c.approve;},approve:true,alert:msg=>messages.push(msg),cancelWorkspaceGestures(){calls.push('cancel')},clearTokenSelection(){calls.push('selection')},clearAllGridPoints(){calls.push('grid')},closeTokenStatus(){},cancelTokenDeath(){},playTokenDeletion:t=>animated.push(ids.get(t)),tokenMotion:{cancel(){}},clearTimeout(){},remoteMovementTimers:new WeakMap(),closeAllTokenStatus(){},clearGridHighlights(){},setCommandBarOpen(){},renderTokenDock(){calls.push('tokenDock')},updateAllTokens(){calls.push('update')},updateMovementHistoryUI(){},renderSceneDock(){calls.push('sceneDock')},renderAssetExplorerContent(){calls.push('catalog')},loadScene(id){c.activeSceneId=id;c.tokens.push(...scenes.find(s=>s.id===id).workspaceTokens);calls.push('load '+id)},syncSceneWorld(){calls.push('empty')},setCameraTransform(){},renderActiveSceneBackground(){}});
 for(const n of ['catalogHistoryTokens','pruneCatalogHistory','disposeCatalogToken','deleteCatalogAsset'])vm.runInContext(source(n),c);
 return {c,a,b,d,e,m,removed,animated,messages,calls,infoMap};
}
test('deleting a token type confirms all placed instances, prunes history and clipboard, and preserves other types and scenes',()=>{
 const {c,b,e,removed,animated,messages,infoMap}=setup();
 assert.equal(c.deleteCatalogAsset('tokens','t'),true);assert.match(messages[0],/3 instâncias/);assert.equal(c.TOKEN_TYPES.t,undefined);assert.ok(c.TOKEN_TYPES.u);
 assert.deepEqual(c.tokens,[b]);assert.equal(c.scenes[0].workspaceTokens[0],b);assert.equal(c.scenes[1].workspaceTokens[0],e);assert.equal(c.maps[0].workspaceTokens.length,0);
 assert.deepEqual(new Set(removed),new Set(['a','d','m','undone','other-undo']));assert.deepEqual(animated,['a']);
 assert.equal(c.movementHistory.length,1);assert.equal(c.movementHistory[0].items.length,1);assert.equal(c.movementHistory[0].items[0].token,b);assert.equal(c.movementRedoHistory.length,0);assert.equal(c.scenes[1].history.redo.length,0);
 assert.equal(c.tokenClipboard.length,1);assert.equal(c.tokenClipboard[0].typeId,'u');assert.deepEqual([...infoMap.keys()],['b','e']);
});
test('cancel, player mode and moving state never mutate the catalog or instances',()=>{
 const {c,messages,removed}=setup();c.approve=false;assert.equal(c.deleteCatalogAsset('tokens','t'),false);assert.equal(c.deleteCatalogAsset('scenes','s1'),false);assert.equal(messages.length,2);assert.equal(removed.length,0);
 c.approve=true;c.browserPreferences.role='player';assert.equal(c.deleteCatalogAsset('tokens','t'),false);assert.equal(messages.length,2);
 c.browserPreferences.role='master';c.state.isMoving=true;assert.equal(c.deleteCatalogAsset('scenes','s1'),false);assert.match(messages[2],/término do movimento/);assert.equal(c.scenes.length,2);assert.ok(c.TOKEN_TYPES.t);
});
test('deleting inactive scenes preserves active scene, its tokens and history',()=>{
 const {c,a,b,removed,messages,calls}=setup();assert.equal(c.deleteCatalogAsset('scenes','s2'),true);assert.match(messages[0],/2 tokens/);assert.equal(c.activeSceneId,'s1');assert.deepEqual(c.tokens,[a,b]);assert.equal(c.scenes.length,1);assert.deepEqual(new Set(removed),new Set(['d','e','other-undo']));assert.equal(c.movementHistory.length,2);assert.ok(!calls.includes('selection'));assert.ok(c.TOKEN_TYPES.t);
});
test('deleting active scene loads another, deleting final scene leaves an empty workspace',()=>{
 const {c,d,e,removed,calls}=setup();assert.equal(c.deleteCatalogAsset('scenes','s1'),true);assert.equal(c.activeSceneId,'s2');assert.deepEqual(c.tokens,[d,e]);assert.ok(calls.includes('load s2'));assert.ok(removed.includes('undone'));assert.equal(c.movementHistory.length,0);assert.equal(c.movementRedoHistory.length,0);
 assert.equal(c.deleteCatalogAsset('scenes','s2'),true);assert.equal(c.activeSceneId,null);assert.equal(c.tokens.length,0);assert.equal(c.scenes.length,0);assert.ok(calls.includes('empty'));assert.ok(c.TOKEN_TYPES.t);assert.equal(c.maps.length,1);
});
test('catalog delete buttons are separate accessible actions and only requested categories receive them',()=>{
 assert.match(source('createDeletableAssetCard'),/document.createElement\("article"\)/);assert.match(source('createDeletableAssetCard'),/card.append\(item, remove\)/);assert.match(source('createDeletableAssetCard'),/deleteCatalogAsset\(category, id\)/);
 assert.match(source('renderAssetExplorerContent'),/createDeletableAssetCard\(item, "tokens"/);assert.match(source('renderSceneCatalog'),/category === "scenes" \? createDeletableAssetCard/);
});
function project(){
 const type=id=>({id,name:id,image:'Midia/Storage/Tokens/'+id+'.png',gridSize:1,maxLife:100}),token=(id,typeId)=>({id,typeId,life:100,maxLife:100,col:0,row:0,size:1,status:'Normal'}),scene=(id,tokens)=>({id,name:id,canvas:{width:1920,height:1080},grid:{size:48,distance:1.5},backgroundUrl:'',tokens});
 return {version:1,types:[type('t'),type('u')],statuses:[],scenes:[scene('s1',[token('a','t')]),scene('s2',[token('b','u')])],maps:[],activeSceneId:'s1',settings:{}};
}
test('concurrent spawn or health edits cannot recreate a deleted type; resulting cloud project validates',()=>{
 const base=project(),local=structuredClone(base),remote=structuredClone(base);local.types.shift();local.scenes[0].tokens=[];remote.scenes[0].tokens[0].life=40;remote.scenes[1].tokens.push({...base.scenes[0].tokens[0],id:'new'});
 const merged=Store.validateProject(Rt.merge(base,local,remote));assert.equal(merged.types.length,1);assert.equal(merged.scenes[0].tokens.length,0);assert.deepEqual(merged.scenes[1].tokens.map(t=>t.id),['b']);
});
test('concurrent switch to a deleted scene never leaves invalid activeSceneId',()=>{
 const base=project(),local=structuredClone(base),remote=structuredClone(base);local.scenes.pop();remote.activeSceneId='s2';const merged=Store.validateProject(Rt.merge(base,local,remote));assert.equal(merged.activeSceneId,'s1');
 const last=structuredClone(base);last.scenes.pop();const empty=structuredClone(last);empty.scenes=[];empty.activeSceneId=null;assert.equal(Store.validateProject(Rt.merge(last,empty,last)).activeSceneId,null);
});
