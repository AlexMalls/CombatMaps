const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
function source(name){const start=html.indexOf('      function '+name+'(');assert.ok(start>=0,name);return html.slice(start,html.indexOf('\n      }',start)+8);}
function setup(n){
 let created=0,removed=0,geometryWrites=0,reads=0;
 const tokens=Array.from({length:n},(_,i)=>({grid:{col:i%50,row:Math.floor(i/50),size:1},life:10000,isConnected:true,dataset:{selected:'true'}}));
 const stationary={grid:{col:55,row:0,size:2},life:10000};
 const c=vm.createContext({tokens:[...tokens,stationary],state:{size:48,selectionOrder:tokens,isMoving:false,blockSensitivity:1},gridPointMarkers:[],nextGridPointId:1,workspaceLayers:{clientWidth:48000,clientHeight:48000},getTokenInfo:t=>{reads++;return {life:t.life}},getTokenGridState:t=>t.grid,getSelectedTokensInNumberOrder:()=>tokens,tokenFits:()=>true,gridPointMarkersLayer:{append(){}},movementGuidesLayer:{dataset:{}},tokenActionMenu:{hidden:true},renderMovementGuides(){},setGridPointMarkerGeometry(){geometryWrites++},document:{createElement(){created++;return {dataset:{},remove(){removed++}}}},clientToWorkspaceLayer:(x,y)=>({x,y})});
 for(const name of ['createMovementOccupancy','buildMovementOccupancy','gridFootprintsOverlap','canExecuteMoveSelection','syncGridPointMarkerData','replaceGridPointMarkersFromData','buildBlockProjection'])vm.runInContext(source(name),c);
 return {c,tokens,counts:()=>({created,removed,geometryWrites,reads})};
}
test('1000 destinations keep node identity and make no geometry writes on unchanged frame',()=>{
 const {c,tokens,counts}=setup(1000),data=tokens.map((t,i)=>({...t.grid,groupId:'drag',selectionIndex:i}));
 c.replaceGridPointMarkersFromData(data);const nodes=c.gridPointMarkers.map(m=>m.element);const before=counts();
 for(let i=0;i<20;i++)c.replaceGridPointMarkersFromData(data);
 assert.equal(counts().created,1000);assert.equal(counts().removed,0);assert.equal(counts().geometryWrites,before.geometryWrites);
 c.replaceGridPointMarkersFromData(data.map(p=>({...p,row:p.row+20})));assert.equal(counts().created,1000);assert.equal(counts().geometryWrites,2000);assert.ok(c.gridPointMarkers.every((m,i)=>m.element===nodes[i]));
});
test('1000-token occupancy detects stationary collisions and duplicate destinations without pairwise scans',()=>{
 const {c,tokens,counts}=setup(1000);c.gridPointMarkers=tokens.map(t=>({...t.grid,row:t.grid.row+20}));let before=counts().reads;
 assert.equal(c.canExecuteMoveSelection(),true);assert.equal(counts().reads-before,1);
 c.gridPointMarkers[0]={col:55,row:0,size:1};assert.equal(c.canExecuteMoveSelection(),false);
 c.gridPointMarkers[0]={...c.gridPointMarkers[1]};assert.equal(c.canExecuteMoveSelection(),false);
});
test('1000-token block projection preserves every destination and rejects occupied grid cells',()=>{
 const {c,tokens,counts}=setup(1000);const session={tokens,sourceStates:new Map(tokens.map(t=>[t,t.grid])),startScene:{x:0,y:0}};
 const before=counts().reads;const result=c.buildBlockProjection(session,0,48*30);
 assert.equal(result.invalid,false);assert.equal(result.candidates.length,1000);assert.equal(counts().reads-before,1);assert.equal(result.candidates[999].row,tokens[999].grid.row+30);
 assert.equal(c.buildBlockProjection(session,48*6,0).invalid,true);
});
test('indexed footprints match brute force for mixed sizes and negative coordinates',()=>{
 const {c}=setup(0);const list=[{col:-3,row:-3,size:3},{col:1,row:1,size:2},{col:8,row:-2,size:4}],index=c.createMovementOccupancy();list.forEach(p=>index.add(p));
 for(let x=-7;x<15;x++)for(let y=-7;y<10;y++)for(let size=1;size<=4;size++){const p={col:x,row:y,size};assert.equal(index.overlaps(p),list.some(other=>c.gridFootprintsOverlap(p,other)));}
});
