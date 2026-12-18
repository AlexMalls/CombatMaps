(function(root){
 'use strict';
 const KEY='combatmaps.browser-preferences.v1';
 function normalizeName(value){
  if(typeof value!=='string')return '';
  const name=value.normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u200b\u202a-\u202e\u2066-\u2069]/g,' ').trim().replace(/\s+/g,' ');
  return name.length<=32&&/[\p{L}\p{N}\p{S}]/u.test(name)?name:'';
 }
 function normalize(value={}){const playerName=normalizeName(value?.playerName);return {...(playerName?{playerName}:{}),...(typeof value?.playerId==='string'&&value.playerId.length<=100?{playerId:value.playerId}:{}),role:['master','player'].includes(value?.role)?value.role:null,visible:typeof value?.visible==='boolean'?value.visible:true,opacity:Number.isFinite(value?.opacity)&&value.opacity>=0&&value.opacity<=100?Math.round(value.opacity):10,selectionStyle:value?.selectionStyle==='square'?'square':'outline'};}
 function read(storage){try{return normalize(JSON.parse((storage||root.localStorage).getItem(KEY)||'{}'))}catch{return normalize()}}
 function save(value,storage){const clean=normalize(value);try{const target=storage||root.localStorage,text=JSON.stringify(clean);if(target.getItem(KEY)!==text)target.setItem(KEY,text)}catch{}return clean;}
 const api={KEY,read,save,normalizeName};if(typeof module==='object')module.exports=api;else root.BrowserPreferences=api;
})(globalThis);
