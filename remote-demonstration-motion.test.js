'use strict';
const assert=require('node:assert/strict'),Motion=require('./remote-demonstration-motion.js');
let now=0,frame=null,reduced=false,frames=0;const m=Motion.create({clock:()=>now,requestFrame:fn=>{frame=fn;return ++frames;},cancelFrame:()=>{frame=null;},reduced:()=>reduced});
const key={},second={};let v,w;
const step=t=>{now=t;const fn=frame;frame=null;fn?.();};
m.set(key,[100,50],x=>v=x,[0,0]);assert.deepEqual(v,[0,0]);
step(50);assert.deepEqual(v,[50,25]);m.set(key,[150,100],x=>v=x);assert.deepEqual(v,[50,25]);
step(100);assert.deepEqual(v,[100,62.5]);m.set(key,[150,100],x=>v=x);step(150);assert.deepEqual(v,[150,100]);assert.equal(frame,null);
m.set(second,[40],x=>w=x,[0]);step(175);assert.deepEqual(w,[10]);m.remove(second);assert.equal(frame,null);
m.set(key,[200,200],x=>v=x);reduced=true;step(180);assert.deepEqual(v,[200,200]);assert.equal(frame,null);
m.set(second,[80],x=>w=x,[0]);assert.deepEqual(w,[80]);m.clear();assert.equal(frame,null);
console.log({interpolation:true,retargetWithoutJump:true,unchangedTargetDoesNotRestart:true,cleanup:true,reducedMotion:true});

let time=0,draw,tip;
const line=Motion.create({duration:48,entryDuration:112,clock:()=>time,requestFrame:fn=>{draw=fn;return 1},cancelFrame:()=>{},reduced:()=>false});
const send=x=>line.set('ruler',[x],v=>tip=v[0],[0]);
send(0);send(112);time=28;draw();assert.equal(tip,28);
send(124);assert.equal(tip,28);time=52;draw();assert.equal(tip,76);
time=76;draw();assert.equal(tip,124);
