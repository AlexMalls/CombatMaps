const {test}=require('node:test'),assert=require('node:assert/strict'),O=require('../token-selection-outline.js');
function rgba(w,h,predicate){const a=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++)a[(y*w+x)*4+3]=predicate(x,y)?255:0;return a;}
function inside(points,x,y){let result=false;for(let i=0,j=points.length-1;i<points.length;j=i++){const [a,b]=points[i],[c,d]=points[j];if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)result=!result;}return result;}
test('outline follows a non-rectangular exterior and ignores enclosed transparent gaps',()=>{
 const w=100,h=80,a=rgba(w,h,(x,y)=>((x-50)/38)**2+((y-40)/30)**2<=1&&((x-50)/13)**2+((y-40)/12)**2>=1);
 const o=O.makeOutline(a,w,h);
 assert.equal((o.path.match(/M/g)||[]).length,1);assert.equal((o.path.match(/Z/g)||[]).length,1);
 assert.ok(inside(o.points,58,48),'transparent hole remains inside the exterior');
 assert.ok(!inside(o.points,12,12),'transparent corner remains outside');
 assert.equal(o.displayWidth,116);assert.equal(o.displayHeight,96);
 const svg=decodeURIComponent(O.svgUrl(o));assert.match(svg,/#cfffe8/);assert.match(svg,/stroke-opacity=".78"/);
});
test('formation with separated figures and an internal empty space gets a single enclosing path',()=>{
 const w=100,h=100,a=rgba(w,h,(x,y)=>[[20,20],[75,20],[20,75],[75,75]].some(([cx,cy])=>Math.hypot(x-cx,y-cy)<10));
 const o=O.makeOutline(a,w,h);assert.equal((o.path.match(/M/g)||[]).length,1);
 for(const [x,y] of [[20,20],[75,20],[20,75],[75,75],[50,50]])assert.ok(inside(o.points,x+8,y+8));
 assert.ok(!inside(o.points,0,0));
 assert.equal(O.makeOutline(rgba(10,10,()=>false),10,10),null);
});
test('identical artwork shares one outline across a mass selection; updates and deselection do not recompute',async()=>{
 let reads=0;const queue=[];
 const controller=O.create({schedule:fn=>queue.push(fn),makeCanvas:()=>{const c={width:0,height:0};c.getContext=()=>({drawImage(){reads++},getImageData(){return {data:rgba(c.width,c.height,(x,y)=>x>30&&x<c.width-30&&y>30&&y<c.height-30)}}});return c;}});
 const image={src:'troops.webp',naturalWidth:864,naturalHeight:648,complete:true};
 const tokens=Array.from({length:500},()=>({dataset:{selected:'true'},querySelector:()=>image,style:{setProperty(){}}}));
 tokens.forEach(t=>controller.update(t));assert.equal(queue.length,1);queue.shift()();await Promise.resolve();assert.equal(reads,1);
 assert.ok(tokens.every(t=>t.dataset.selectionOutline==='true'));
 tokens.forEach(t=>{t.dataset.selected='false';controller.update(t);t.dataset.selected='true';controller.update(t);});assert.equal(queue.length,0);assert.equal(reads,1);
});
test('a newly replaced image invalidates the previous outline and inaccessible alpha falls back to the square',async()=>{
 const queue=[];const controller=O.create({schedule:fn=>queue.push(fn),makeCanvas:()=>({getContext(){throw Error('tainted')}}),loadImage:async()=>{throw Error('CORS')}});
 const image={src:'new.webp',naturalWidth:100,naturalHeight:80,complete:false};
 const token={dataset:{selected:'true',selectionOutline:'true'},querySelector:()=>image,style:{setProperty(){throw Error('should not apply')}}};
 controller.update(token);assert.equal(token.dataset.selectionOutline,undefined);assert.equal(queue.length,0);
 image.complete=true;controller.update(token);queue.shift()();await Promise.resolve();await Promise.resolve();assert.equal(token.dataset.selectionOutline,undefined);
});

test('external contour uses rounded Bézier corners instead of pixel stair-steps, retaining one closed path',()=>{
 const w=224,h=168,a=rgba(w,h,(x,y)=>x>20&&x<204&&y<148&&y>20+(x%12<6?3:0));
 const o=O.makeOutline(a,w,h);
 assert.equal((o.path.match(/M/g)||[]).length,1);
 assert.equal((o.path.match(/Z/g)||[]).length,1);
 assert.equal((o.path.match(/Q/g)||[]).length,o.points.length);
 assert.ok(o.points.length<30,'minor pixel-level dents should not survive the smoothed envelope');
 assert.ok(inside(o.points,112,84));
});

test('square selection bypasses outline generation and can switch back without changing the selected tokens',async()=>{
 let enabled=false,reads=0;const queue=[];
 const controller=O.create({isEnabled:()=>enabled,schedule:fn=>queue.push(fn),makeCanvas:()=>{const c={width:0,height:0};c.getContext=()=>({drawImage(){reads++},getImageData(){return {data:rgba(c.width,c.height,(x,y)=>x>20&&x<c.width-20&&y>20&&y<c.height-20)}}});return c;}});
 const image={src:'token.webp',naturalWidth:100,naturalHeight:80,complete:true},token={dataset:{selected:'true'},querySelector:()=>image,style:{setProperty(){}}};
 controller.update(token);assert.equal(queue.length,0);assert.equal(reads,0);
 enabled=true;controller.update(token);assert.equal(queue.length,1);queue.shift()();await Promise.resolve();assert.equal(token.dataset.selectionOutline,'true');
 enabled=false;controller.update(token);enabled=true;controller.update(token);assert.equal(queue.length,0);assert.equal(reads,1);assert.equal(token.dataset.selected,'true');
});
test('configuration changes the visible selection style immediately and preserves the current selection',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8'),start=html.indexOf('      function setTokenSelectionStyle(');
 const inputs=[{value:'outline'},{value:'square'}],a={dataset:{selected:'true'}},b={dataset:{selected:'false'}},updated=[],saved=[],document={documentElement:{dataset:{}},querySelectorAll:()=>inputs};
 const c=vm.createContext({document,browserPreferences:{opacity:31},BrowserPreferences:{save:value=>{saved.push(value);return value}},selectionOutline:{update:t=>updated.push(t)},tokens:[a,b]});
 vm.runInContext(html.slice(start,html.indexOf('\n      }',start)+8),c);
 c.setTokenSelectionStyle('square',false);assert.equal(document.documentElement.dataset.tokenSelectionStyle,'square');assert.equal(inputs[1].checked,true);assert.equal(saved.length,0);assert.equal(updated.length,0);
 c.setTokenSelectionStyle('outline');assert.equal(document.documentElement.dataset.tokenSelectionStyle,'outline');assert.equal(inputs[0].checked,true);assert.deepEqual(updated,[a]);assert.equal(saved[0].selectionStyle,'outline');assert.equal(saved[0].opacity,31);assert.equal(a.dataset.selected,'true');assert.equal(b.dataset.selected,'false');
 assert.match(html,/html:not\(\[data-token-selection-style="square"\]\) \[data-type="token"\]\[data-selected="true"\]\[data-selection-outline="true"\]::after/);
});
