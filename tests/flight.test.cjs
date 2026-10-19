'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Race,TRACKS,AIRSPACE_HALF_WIDTH,aircraftPose,routePose,loopDelta}=require('../src/core.js');
const {capture,sample}=require('../src/motion.js');
function fixture(){const race=new Race({seed:24});race.state='running';race.riders=[];race.police.down=Infinity;race.buildings=[];race.traffic=[];return race;}
function tick(race,seconds,input={}){for(let frame=0;frame<Math.round(seconds*60);frame++)race.step(1/60,input);}

test('the flight corridor widens to 256 metres and keeps both edges clear of side towers',()=>{
  assert.equal(AIRSPACE_HALF_WIDTH*2,256);
  for(const theme of TRACKS){
    const race=new Race({track:theme.id,seed:24});
    for(let distance=0;distance<race.length;distance+=16)for(const lateral of [-.95,.95]){
      const entity={distance,x:lateral,altitude:40};
      for(const building of race.nearbyBuildings(entity))if(Math.abs(building.x)>1)assert.equal(race.buildingHit(building,entity,entity),null,theme.id+' corridor edge is blocked');
    }
  }
});

test('manual heading stays unchanged when flying toward a bend without A or D',()=>{
  const race=fixture();const corner=race.corners[0];race.distance=corner.entry-20;race.heading=routePose(race.segments,race.distance).heading;race.speed=30;
  const before=aircraftPose(race.segments,race);tick(race,2,{accelerate:true});const after=aircraftPose(race.segments,race);
  assert.equal(race.heading,before.heading);assert.ok(Math.abs(after.x-before.x)<1e-8);assert.ok(after.z<before.z-50);assert.ok(race.navigation().error>.2);
});

test('A and D rotate the flight vector and release stops yaw without recentering to the track',()=>{
  for(const side of [-1,1]){
    const race=fixture();race.speed=25;tick(race,.7,{accelerate:true,left:side<0,right:side>0});
    assert.ok(race.heading*side>.7);assert.ok(aircraftPose(race.segments,race).x*side>5);
    tick(race,1,{brake:true});const heading=race.heading;tick(race,1,{brake:true});assert.ok(Math.abs(race.heading-heading)<.001);assert.ok(race.heading*side>.7);
  }
});

test('navigation repeats corner guidance on every lap and corrects an overshot heading',()=>{
  const race=fixture();race.distance=race.corners[0].entry-40;const first=race.navigation();
  race.distance+=race.length;const second=race.navigation();assert.equal(first.corner.number,second.corner.number);assert.ok(Math.abs(first.remaining-second.remaining)<1e-7);
  race.heading=routePose(race.segments,race.distance).heading+Math.PI/2;assert.ok(race.navigation().error<0);
});

test('wrecks freeze player input for exactly three seconds, keep opponents running and pause safely',()=>{
  const race=fixture();race.riders=[new Race({seed:24}).riders[0]];race.damage(1000,'test',true);const distance=race.distance;const heading=race.heading;
  tick(race,2,{accelerate:true,boost:true,right:true,up:true,attackLeft:true});assert.equal(race.result,null);assert.equal(race.distance,distance);assert.equal(race.heading,heading);assert.equal(race.altitude,58);assert.ok(race.riders[0].distance>30);assert.equal(race.attack(-1),false);
  const remaining=race.respawnTimer;race.pause();tick(race,10);assert.equal(race.respawnTimer,remaining);race.resume();tick(race,.9);assert.ok(race.respawnTimer>0);tick(race,.1);
  assert.equal(race.respawnTimer,0);assert.equal(race.health,race.maxHealth);assert.equal(race.nitro,race.maxNitro);assert.equal(race.speed,0);assert.equal(race.invulnerable,3);assert.equal(race.result,null);
  const health=race.health;race.damage(15,'shield',false);assert.equal(race.health,health);
});

test('respawn finds a safe height over overlapping towers and does not interpolate through the world',()=>{
  const race=fixture();race.distance=120;race.buildings=[{distance:108,x:0,width:80,depth:100,bottom:0,height:150}];race.wreck('test');const previous=capture(race);tick(race,3);
  assert.ok(race.altitude>150);assert.equal(race.buildingHit(race.buildings[0],race,race),null);assert.equal(sample(race,previous,.2),race);assert.equal(race.respawnGeneration,1);
});

test('crossing the line after lap one or two does not settle the race and lap three does',()=>{
  const race=fixture();assert.equal(race.laps,3);
  for(const lap of [1,2,3]){
    race.distance=race.length*lap-.1;race.worldX=undefined;race.heading=routePose(race.segments,race.distance).heading;race.speed=60;race.step(1/60,{accelerate:true});
    if(lap<3){assert.equal(race.result,null);assert.equal(race.state,'running');}else{assert.equal(race.result.reason,'finished');assert.equal(race.distance,race.length*3);}
  }
});

test('AI also races three full laps before being marked finished',()=>{
  const race=fixture();const aircraft=new Race({seed:24}).riders[0];race.riders=[aircraft];race.moveAircraft=pilot=>{pilot.distance+=1;};
  for(const lap of [1,2]){aircraft.distance=race.length*lap-.1;race.step(1/60);assert.equal(aircraft.finished,false);}
  aircraft.distance=race.raceDistance-.1;race.step(1/60);assert.equal(aircraft.finished,true);
});

test('projection crosses the start seam continuously and flying backward removes progress',()=>{
  const race=fixture();race.distance=race.length-4;race.heading=routePose(race.segments,race.distance).heading;race.speed=20;tick(race,.5,{accelerate:true});assert.ok(race.distance>race.length);
  race.heading+=Math.PI;const distance=race.distance;tick(race,.3,{accelerate:true});assert.ok(race.distance<distance);assert.ok(Math.abs(loopDelta(race.heading-routePose(race.segments,race.distance).heading,Math.PI*2))>3);
});
