const {test}=require('node:test'),assert=require('node:assert/strict');let prefs;try{prefs=require('../browser-preferences.js')}catch{}
function memory(){const data=new Map();return {getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),data}}
test('first visit defaults to no role and a visible 10 percent grid',()=>{assert.ok(prefs,'browser preferences module missing');assert.deepEqual(prefs.read(memory()),{role:null,visible:true,opacity:10,selectionStyle:'outline'})});
test('role and grid overrides persist without storing project data',()=>{assert.ok(prefs);const store=memory();prefs.save({role:'player',visible:false,opacity:33,scenes:['forbidden']},store);assert.deepEqual(prefs.read(store),{role:'player',visible:false,opacity:33,selectionStyle:'outline'});prefs.save({...prefs.read(store),role:'master'},store);assert.equal(prefs.read(store).role,'master');assert.equal(store.data.size,1);assert.equal([...store.data.values()][0].includes('scenes'),false)});
test('corrupt or unavailable browser storage falls back safely',()=>{assert.ok(prefs);assert.deepEqual(prefs.read({getItem(){throw Error('blocked')}}),{role:null,visible:true,opacity:10,selectionStyle:'outline'});const store=memory();store.setItem(prefs.KEY,'{"role":"admin","opacity":900}');assert.deepEqual(prefs.read(store),{role:null,visible:true,opacity:10,selectionStyle:'outline'})});
test('selection style is a local preference, defaults to outline and survives other preference changes',()=>{
 const store=memory();
 prefs.save({selectionStyle:'square',role:'player'},store);
 assert.equal(prefs.read(store).selectionStyle,'square');
 prefs.save({...prefs.read(store),opacity:45},store);
 assert.equal(prefs.read(store).selectionStyle,'square');
 prefs.save({...prefs.read(store),selectionStyle:'invalid'},store);
 assert.equal(prefs.read(store).selectionStyle,'outline');
});
