// Compositor-only token animation; authoritative grid positions are written once.
(function(root){
 'use strict';
 const DURATION=600,EASING='cubic-bezier(0.42,0,0.58,1)';
 const bound=t=>Math.max(0,Math.min(1,t));
 function ease(t){
  t=bound(t);if(t===0||t===1)return t;
  let lo=0,hi=1;
  for(let i=0;i<14;i++){const p=(lo+hi)/2,q=1-p,x=3*q*q*p*.42+3*q*p*p*.58+p*p*p;if(x<t)lo=p;else hi=p;}
  const p=(lo+hi)/2;return p*p*(3-2*p);
 }
 function create({duration=DURATION,reduced=()=>root.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true,onFinish=()=>{}}={}){
  const states=new WeakMap();
  function progress(track){const time=track.animation.currentTime;return ease(typeof time==='number'?time/duration:0);}
  function visual(token){
   const track=states.get(token);if(!track)return null;
   const {rect,animation,dx,dy}=track;if(!animation)return {...rect};
   const remaining=1-progress(track);
   return {...rect,left:rect.left+dx*remaining,top:rect.top+dy*remaining};
  }
  function active(token){const a=states.get(token)?.animation;return !!a&&a.playState!=='finished'&&a.playState!=='idle';}
  function set(token,rect,animate=false){
   const old=states.get(token),changed=!old||['left','top','width','height'].some(k=>old.rect[k]!==rect[k]);
   if(!changed)return false;
   const from=visual(token);
   old?.animation?.cancel();
   const track={rect:{...rect},animation:null,dx:0,dy:0};states.set(token,track);
   for(const k of ['left','top','width','height'])if(!old||old.rect[k]!==rect[k])token.style[k]=rect[k]+'px';
   if(animate&&from&&from.width===rect.width&&from.height===rect.height&&token.isConnected&&!reduced()&&typeof token.animate==='function'){
    const dx=from.left-rect.left,dy=from.top-rect.top;
    if(Math.abs(dx)+Math.abs(dy)>.001){
     track.dx=dx;track.dy=dy;
     const a=token.animate([{transform:'translate3d('+dx+'px,'+dy+'px,0)'},{transform:'translate3d(0,0,0)'}],{duration,easing:EASING,fill:'none'});
     track.animation=a;
     a.onfinish=()=>{if(states.get(token)===track){track.animation=null;onFinish(token);}};
    }
   }
   return true;
  }
  function cancel(token){const track=states.get(token);if(track?.animation){track.animation.cancel();track.animation=null;onFinish(token);}}
  return {set,visual,active,cancel};
 }
 const api={create,ease,DURATION,EASING};if(typeof module==='object')module.exports=api;else root.TokenMotion=api;
})(globalThis);
