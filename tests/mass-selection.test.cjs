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

test('mass guides share one continuously mounted static dashed gradient and reuse all distance labels',()=>{
 let allocations=0,mutations=0,ids=0;
 function node(name){allocations++;return {name,namespaceURI:'http://www.w3.org/2000/svg',attrs:{},children:[],textContent:'',get firstElementChild(){return this.children[0]},get lastElementChild(){return this.children.at(-1)},setAttribute(k,v){mutations++;this.attrs[k]=String(v)},getAttribute(k){return this.attrs[k]??null},append(...children){children.forEach(child=>{child.parent=this;this.children.push(child)})},remove(){this.parent.children.splice(this.parent.children.indexOf(this),1)},replaceChildren(){this.children=[]},querySelector(){return this.children.find(child=>child.attrs.class==='mass-movement-guides')||null}};}
 const c=vm.createContext({document:{createElementNS:(_,name)=>node(name)},crypto:{randomUUID:()=>String(++ids)},state:{size:48},getCameraScale:()=>1,getGridOrigin:()=>({x:0,y:0}),getGridFootprintRect:(col,row)=>({centerX:col*48,centerY:row*48}),getRectEdgePointToward:a=>({x:a.centerX,y:a.centerY}),getRulerLabelPosition:(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2}),rulerNumberFormat:new Intl.NumberFormat('pt-BR')});
 for(const name of ['clearMovementVisuals','renderMassMovementGuides'])vm.runInContext(source(name),c);
 const host=node('div'),moves=Array.from({length:1000},(_,i)=>({from:{col:i%50,row:Math.floor(i/50),size:1},to:{col:i%50+4,row:Math.floor(i/50),size:1}}));
 c.renderMassMovementGuides(host,moves);
 const svg=host.firstElementChild,path=svg.firstElementChild,gradient=svg.children[1].firstElementChild,labels=svg.children.slice(2);
 assert.equal(svg.children.length,1002);assert.equal(gradient.children.length,4);assert.equal(path.attrs.stroke,'url(#'+gradient.attrs.id+')');assert.equal((path.attrs.d.match(/M/g)||[]).length,1000);assert.equal(Number(gradient.attrs.x2)-Number(gradient.attrs.x1),192);
 const before=allocations,unchanged=mutations;c.renderMassMovementGuides(host,moves);assert.equal(allocations,before);assert.equal(mutations,unchanged);
 host.append(node('span'));c.clearMovementVisuals(host,true);assert.equal(host.children.length,1);assert.equal(host.firstElementChild,svg);
 c.renderMassMovementGuides(host,moves.map(m=>({...m,to:{...m.to,col:m.to.col+1}})));assert.equal(svg.firstElementChild,path);assert.equal(svg.children[1].firstElementChild,gradient);assert.ok(svg.children.slice(2).every((label,i)=>label===labels[i]));
 const other=node('div');c.renderMassMovementGuides(other,moves);assert.notEqual(other.firstElementChild.children[1].firstElementChild.attrs.id,gradient.attrs.id);
 c.clearMovementVisuals(host,false);assert.equal(host.children.length,0);
 assert.match(html,/\.mass-movement-guides path \{[^}]*stroke-dasharray:7 5;[^}]*animation:none;/);
});

test('mass drag ignores repeated sub-cell pointer movement and reuses the projection',()=>{
 const {c,tokens,counts}=setup(1000);
 const session={tokens,sourceStates:new Map(tokens.map(t=>[t,t.grid])),startScene:{x:0,y:0}};
 const first=c.buildBlockProjection(session,0,48*30),before=counts().reads;
 for(let i=0;i<100;i++)assert.equal(c.buildBlockProjection(session,i%10,48*30+(i%10)),first);
 assert.equal(counts().reads,before);
 assert.notEqual(c.buildBlockProjection(session,0,48*31),first);
 assert.equal(counts().reads-before,1);
});
test('a remote 1000-token plan reuses every marker and writes just changed destinations',()=>{
 let created=0,removed=0,writes=0;
 const host={append(){}},visual={moveLayer:host};
 const c=vm.createContext({document:{createElement(){created++;return {dataset:{},remove(){removed++}}}},clearMovementVisuals(){},renderMassMovementGuides(){},setGridPointMarkerGeometry(){writes++}});
 vm.runInContext(source('syncMassRemoteMarkers'),c);
 const moves=Array.from({length:1000},(_,i)=>({id:String(i),number:i+1,to:{col:i%50,row:Math.floor(i/50),size:1}})),layout={cell:48,origin:{x:0,y:0}};
 c.syncMassRemoteMarkers(visual,moves,layout);const first=visual.moveMarkers.get('0').node;
 c.syncMassRemoteMarkers(visual,moves,layout);assert.equal(created,1000);assert.equal(writes,1000);
 moves[0]={...moves[0],to:{...moves[0].to,row:30}};c.syncMassRemoteMarkers(visual,moves,layout);
 assert.equal(writes,1001);assert.equal(visual.moveMarkers.get('0').node,first);
 c.syncMassRemoteMarkers(visual,moves.slice(0,999),layout);assert.equal(removed,1);
});
