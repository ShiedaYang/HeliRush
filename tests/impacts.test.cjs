'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Race,AIRSPACE_HALF_WIDTH,AIRCRAFT_RADIUS,IMPACT_SPEED,ELBOW_HIT_TIME,KNOCKBACK_SPEED,KNOCKBACK_DRAG,buildingImpactDamage,aircraftPose}=require('../src/core.js');

function fixture(options={}){
  const race=new Race({seed:24,...options});race.state='running';race.riders=[];race.police.down=Infinity;race.traffic=[];race.pickups=[];race.clouds=[];race.buildings=[];
  return race;
}
function tick(race,seconds,input={}){for(let frame=0;frame<Math.round(seconds*60);frame++)race.step(1/60,input);}
const tower={id:1,distance:40,x:0,width:20,depth:10,bottom:0,height:350};
function enemy(race,side=1,heading=0){
  race.distance=200;race.heading=heading;
  const aircraft={id:0,name:'TARGET',distance:200-side*Math.sin(heading)*2.88,x:side*Math.cos(heading)*2.88/AIRSPACE_HALF_WIDTH,altitude:58,health:100,down:0,speed:0,targetSpeed:0,cooldown:100,attack:0,side:0,finished:false};
  race.riders=[aircraft];return aircraft;
}

test('wall damage is 25 at and below 150 km/h and increases linearly to 100 at normal top speed',()=>{
  for(const engine of [0,1,3]){
    const race=fixture({upgrades:{engine}});
    for(const speed of [0,5,IMPACT_SPEED-.01,IMPACT_SPEED])assert.equal(buildingImpactDamage(speed,race.maxSpeed),25);
    assert.equal(buildingImpactDamage((IMPACT_SPEED+race.maxSpeed)/2,race.maxSpeed),63);
    assert.equal(buildingImpactDamage(race.maxSpeed,race.maxSpeed),100);
    assert.equal(buildingImpactDamage(race.maxSpeed*1.4,race.maxSpeed),100);
  }
  assert.ok(buildingImpactDamage(65,65)>buildingImpactDamage(65,65*1.18));
});

test('a low-speed wall impact stops outside the wall and removes 25 health without causing a wreck',()=>{
  const race=fixture();race.buildings=[tower];race.distance=30.8;race.speed=30;race.invulnerable=10;
  race.step(.05,{accelerate:true});assert.equal(race.health,75);assert.equal(race.respawnTimer,0);assert.equal(race.speed,0);
  assert.ok(race.distance<=tower.distance-tower.depth/2-AIRCRAFT_RADIUS);assert.equal(race.buildingHit(tower,race,race),null);
});

test('holding the accelerator against one wall cannot repeatedly drain health',()=>{
  const race=fixture();race.buildings=[tower];race.distance=30.8;race.speed=30;
  tick(race,3,{accelerate:true});assert.equal(race.health,75);assert.equal(race.crashes,0);assert.equal(race.respawnTimer,0);
  assert.equal(race.drainEvents().filter(event=>event.type==='hurt').length,1);
});

test('leaving a wall and impacting it again causes a new independently calculated hit',()=>{
  const race=fixture();race.buildings=[tower];race.distance=30.8;race.speed=30;race.step(.05,{accelerate:true});
  race.distance=10;race.x=0;race.worldX=undefined;race.speed=0;race.step(1/60);assert.equal(race.wallContacts.size,0);
  race.distance=30.8;race.worldX=undefined;race.speed=30;race.step(.05,{accelerate:true});assert.equal(race.health,50);
});

test('normal top-speed and sprint wall impacts cost 100 health and trigger the existing respawn',()=>{
  for(const boost of [false,true]){
    const race=fixture({upgrades:{engine:3}});race.buildings=[tower];race.distance=30.8;race.speed=race.maxSpeed*(boost?1.4:1);race.nitro=100;
    race.step(.05,{accelerate:true,boost});assert.equal(race.health,0);assert.equal(race.respawnTimer,3);
    assert.equal(race.knockbackX,0);assert.equal(race.knockbackZ,0);
  }
});

test('AI wall impacts use the same speed-scaled health loss and contact latch',()=>{
  const race=fixture();const aircraft=enemy(race);aircraft.targetSpeed=60;
  race.buildingCollision(aircraft,tower,IMPACT_SPEED);assert.equal(aircraft.health,75);assert.equal(aircraft.down,0);
  race.buildingCollision(aircraft,tower,60);assert.equal(aircraft.health,75);
  aircraft.wallContacts.clear();race.buildingCollision(aircraft,tower,60);assert.equal(aircraft.health,0);assert.equal(aircraft.down,3);
});

test('left and right elbows add an impulse in the attacker local strike direction for every heading',()=>{
  for(const heading of [0,Math.PI/2,Math.PI,-Math.PI/2])for(const side of [-1,1]){
    const race=fixture();const target=enemy(race,side,heading);const previous=aircraftPose(race.segments,target);
    assert.equal(race.attack(side),true);race.resolveElbow();assert.equal(target.health,85);assert.equal(race.hits,1);
    assert.ok(Math.abs(target.knockbackX-Math.cos(heading)*side*KNOCKBACK_SPEED)<1e-9);
    assert.ok(Math.abs(target.knockbackZ-Math.sin(heading)*side*KNOCKBACK_SPEED)<1e-9);
    assert.equal(aircraftPose(race.segments,target).x,previous.x);assert.equal(aircraftPose(race.segments,target).z,previous.z);
    assert.equal(race.knockbackX,0);assert.equal(race.knockbackZ,0);
  }
});

test('an enemy elbow pushes the player away in the enemy strike direction and respects attack protection',()=>{
  for(const protectedTarget of [false,true]){
    const race=fixture();const attacker=enemy(race);race.moveAircraft=()=>{};
    attacker.attackHitPending=true;attacker.side=-1;attacker.attackStartedAt=0;attacker.attack=.5;race.totalTime=ELBOW_HIT_TIME-1/60;race.invulnerable=protectedTarget?5:0;
    race.step(1/60);assert.equal(race.health,protectedTarget?100:85);assert.equal(race.knockbackX,protectedTarget?0:-KNOCKBACK_SPEED);
    if(!protectedTarget){const before=aircraftPose(race.segments,race);race.step(.05);assert.ok(aircraftPose(race.segments,race).x<before.x-.5);}
  }
});

test('AI victims drift smoothly from impulses rather than teleporting or immediately cancelling them',()=>{
  const race=fixture();const target=enemy(race);const before=aircraftPose(race.segments,target);
  race.applyKnockback(race,target,1);race.step(.05);const after=aircraftPose(race.segments,target);
  assert.ok(after.x>before.x+.5);assert.ok(after.x<before.x+1);assert.ok(target.knockbackX>0);assert.ok(target.knockbackX<KNOCKBACK_SPEED);
});

test('knockback displacement and damping are frame-rate independent and repeated impulses are bounded',()=>{
  for(const fps of [30,60,120,240]){
    const race=fixture();const target=enemy(race);race.applyKnockback(race,target,1);let displacement=0;
    for(let frame=0;frame<fps;frame++)displacement+=race.advanceKnockback(target,1/fps).x;
    assert.ok(Math.abs(displacement-KNOCKBACK_SPEED/KNOCKBACK_DRAG*(1-Math.exp(-KNOCKBACK_DRAG)))<1e-9);
    for(let hit=0;hit<10;hit++)race.applyKnockback(race,target,1);assert.ok(Math.hypot(target.knockbackX,target.knockbackZ)<=32);
  }
});

test('knockback into a building is swept, blocked and charged once using the actual impact speed',()=>{
  const race=fixture();const wall={id:2,distance:0,x:8/AIRSPACE_HALF_WIDTH,width:4,depth:100,bottom:0,height:350};race.buildings=[wall];
  const attacker={distance:0,x:-2.88/AIRSPACE_HALF_WIDTH,altitude:58,heading:0};race.applyKnockback(attacker,race,1);
  tick(race,1);assert.equal(race.health,75);assert.equal(race.respawnTimer,0);assert.equal(race.knockbackX,0);
  assert.ok(aircraftPose(race.segments,race).x<=8-2-AIRCRAFT_RADIUS+.001);assert.equal(race.buildingHit(wall,race,race),null);
});

test('pausing freezes knockback, and death and revival clear residual impulses',()=>{
  const race=fixture();race.knockbackX=18;race.pause();tick(race,1);assert.equal(race.knockbackX,18);assert.equal(race.x,0);
  race.resume();race.wreck('test');assert.equal(race.knockbackX,0);tick(race,3);assert.equal(race.knockbackX,0);assert.equal(race.knockbackZ,0);
});
