'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {capture,sample}=require('../src/motion.js');
function state(){return {state:'running',distance:0,x:0,lean:0,speed:75,altitude:58,verticalSpeed:0,pitch:0,totalTime:0,riders:[{distance:20,x:.4,speed:60,altitude:60}],police:{distance:-50,x:-.5,speed:80,altitude:70},traffic:[]};}
test('display motion stays uniform at 60, 120, 144 and 240 Hz',()=>{
  for(const fps of [60,120,144,240]){
    const race=state();let previous=capture(race);let accumulator=0;
    for(let frame=1;frame<=fps;frame++){
      accumulator+=1/fps;
      while(accumulator>=1/60){previous=capture(race);race.distance+=race.speed/60;race.totalTime+=1/60;accumulator-=1/60;}
      const rendered=sample(race,previous,accumulator*60);
      const expected=Math.max(0,frame/fps-1/60)*race.speed;
      assert.ok(Math.abs(rendered.distance-expected)<1e-8,'uneven motion at '+fps+' Hz, frame '+frame);
    }
  }
});
test('all vehicles share interpolation time without altering physics state',()=>{
  const race=state();const previous=capture(race);
  race.distance=2;race.x=.2;race.lean=.5;race.altitude=62;race.verticalSpeed=10;race.totalTime=1/60;race.riders[0].distance=24;race.riders[0].altitude=64;race.police.distance=-46;
  const rendered=sample(race,previous,.5);
  assert.equal(rendered.distance,1);assert.equal(rendered.x,.1);assert.equal(rendered.lean,.25);
  assert.equal(rendered.riders[0].distance,22);assert.equal(rendered.police.distance,-48);assert.equal(rendered.altitude,60);assert.equal(rendered.verticalSpeed,5);assert.equal(rendered.riders[0].altitude,62);
  assert.equal(race.distance,2);assert.equal(race.riders[0].distance,24);assert.equal(previous.riders[0].distance,20);
});
test('pause, finish and countdown do not animate beyond the simulation',()=>{
  const race=state();const previous=capture(race);race.distance=20;
  for(const mode of ['paused','finished','countdown']){race.state=mode;assert.equal(sample(race,previous,.3),race);}
});
