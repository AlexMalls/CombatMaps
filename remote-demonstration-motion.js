// Local-only interpolation: no Firebase writes or changes to authoritative grid coordinates.
(function(root){
 'use strict';
 function create({duration=100,entryDuration=duration,clock=()=>performance.now(),requestFrame=fn=>requestAnimationFrame(fn),cancelFrame=id=>cancelAnimationFrame(id),reduced=()=>root.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true}={}){
  const tracks=new Map();let frame=null;
  const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
  function valueAt(t,now){const p=Math.max(0,Math.min(1,(now-t.start)/t.span));return p===1?t.target:t.from.map((v,i)=>v+(t.target[i]-v)*p);}
  function schedule(){if(frame===null&&[...tracks.values()].some(t=>t.active))frame=requestFrame(draw);}
  function draw(){frame=null;const now=clock(),snap=reduced();
   for(const t of tracks.values())if(t.active){t.current=snap?t.target:valueAt(t,now);t.active=!same(t.current,t.target);t.apply(t.current);}
   schedule();
  }
  function set(key,target,apply,initial=target){
   const now=clock();let t=tracks.get(key);target=target.slice();
   if(!t){t={current:initial.slice(),from:initial.slice(),target,start:now,span:entryDuration,moved:!same(initial,target),apply,active:!same(initial,target)};tracks.set(key,t);}
   else{t.apply=apply;if(!same(t.target,target)){t.current=t.active?valueAt(t,now):t.target;t.from=t.current.slice();t.span=t.moved?duration:entryDuration;t.moved=true;t.target=target;t.start=now;t.active=!same(t.current,target);}}
   if(reduced()||t.span<=0){t.current=t.target;t.active=false;}
   t.apply(t.current);schedule();
  }
  function remove(key){tracks.delete(key);if(frame!==null&&![...tracks.values()].some(t=>t.active)){cancelFrame(frame);frame=null;}}
  function clear(){tracks.clear();if(frame!==null){cancelFrame(frame);frame=null;}}
  return {set,remove,clear};
 }
 const api={create};if(typeof module==='object')module.exports=api;else root.RemoteDemonstrationMotion=api;
})(globalThis);
