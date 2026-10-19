'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Race,TRACKS,defaultSave,normalizeSave,buyUpgrade,applyResult,makeCity,obstacleHit,AIRCRAFT_RADIUS,AIRSPACE_HALF_WIDTH,MIN_ALTITUDE,MAX_ALTITUDE}=require('../src/core.js');
function running(options={}){
  const {simulateAI=false,...settings}=options;const race=new Race({seed:24,...settings});race.state='running';race.buildings=[];race.traffic=[];race.nitro=race.maxNitro;
  if(!simulateAI)race.moveAircraft=()=>{};
  race.riders.forEach(aircraft=>{aircraft.distance=-100000;aircraft.targetSpeed=0;});race.police.distance=-100000;
  return race;
}
function tick(race,seconds,input={}){for(let frame=0;frame<seconds*60;frame++)race.step(1/60,input);}
const tower={id:1,type:'building',x:0,distance:45,width:20,depth:25,bottom:0,height:100};
test('countdown and pause freeze flight position and altitude',()=>{
  const race=new Race({seed:1});tick(race,2,{accelerate:true,up:true});assert.equal(race.distance,0);assert.equal(race.altitude,58);
  race.pause();const countdown=race.countdown;tick(race,2,{up:true});assert.equal(race.countdown,countdown);race.resume();tick(race,2);assert.equal(race.state,'running');
});
test('lift and manual yaw work while hovering without sideways drift or forward thrust',()=>{
  const race=running();tick(race,2,{up:true,right:true});assert.ok(race.altitude>90);assert.ok(race.heading>2);assert.equal(race.x,0);assert.equal(race.distance,0);assert.equal(race.speed,0);
  const altitude=race.altitude;const heading=race.heading;tick(race,2,{down:true,left:true});assert.ok(race.altitude<altitude-20);assert.ok(race.heading<heading-2);assert.equal(race.distance,0);
});
test('normal acceleration does not drain sprint energy, sprint consumes it and braking overrides both',()=>{
  const race=running();tick(race,5,{accelerate:true});assert.ok(race.speed>60);const altitude=race.altitude;const amount=race.nitro;
  assert.equal(race.nitro,race.maxNitro);assert.equal(race.boosting,false);
  tick(race,1,{boost:true});assert.ok(race.speed>race.maxSpeed);assert.ok(race.nitro<amount);assert.equal(race.altitude,altitude);
  tick(race,2,{brake:true,accelerate:true,boost:true});assert.equal(race.speed,0);assert.equal(race.boosting,false);
  const distance=race.distance;tick(race,1);assert.equal(race.distance,distance);assert.ok(race.nitro>amount-21);
});
test('normal acceleration works with empty sprint energy and restores energy without boosting',()=>{
  const race=running();race.nitro=0;tick(race,5,{accelerate:true});assert.equal(race.speed,race.maxSpeed);assert.equal(race.boosting,false);assert.ok(race.nitro>29);
});
test('holding an exhausted sprint never falls back to normal acceleration or restarts automatically',()=>{
  const race=running();race.nitro=0;tick(race,2,{boost:true});assert.equal(race.speed,0);assert.equal(race.distance,0);assert.equal(race.boosting,false);assert.ok(race.nitro>11);
  race.step(1/60);const amount=race.nitro;tick(race,.5,{boost:true});assert.ok(race.speed>0);assert.equal(race.boosting,true);assert.ok(race.nitro<amount);
});
test('holding both inputs consumes sprint energy once and permits normal flight after exhaustion',()=>{
  const race=running();const sprint=running();tick(race,2,{accelerate:true,boost:true});tick(sprint,2,{boost:true});assert.equal(race.nitro,sprint.nitro);assert.equal(race.speed,sprint.speed);
  tick(race,6,{accelerate:true,boost:true});assert.equal(race.boosting,false);assert.equal(race.speed,race.maxSpeed);assert.ok(race.nitro>0);
});
test('releasing sprint while accelerating returns smoothly to normal speed',()=>{
  const race=running();race.speed=race.maxSpeed;tick(race,1,{boost:true});const speed=race.speed;const amount=race.nitro;
  race.step(1/60,{accelerate:true});assert.ok(race.speed<speed);assert.ok(race.speed>speed-.5);assert.ok(race.nitro>amount);assert.equal(race.boosting,false);
  tick(race,2,{accelerate:true});assert.equal(race.speed,race.maxSpeed);
});
test('altitude limits and stopped lift prevent vertical drift',()=>{
  const race=running();tick(race,15,{up:true});assert.equal(race.altitude,MAX_ALTITUDE);assert.equal(race.verticalSpeed,0);
  tick(race,20,{down:true});assert.equal(race.altitude,MIN_ALTITUDE);assert.equal(race.verticalSpeed,0);
});
test('elbows hit once at extension, obey direction and cooldown, and reward knockouts',()=>{
  const race=running();const target=race.riders[0];target.distance=0;target.x=2.88/AIRSPACE_HALF_WIDTH;target.altitude=race.altitude;target.cooldown=100;
  race.attack(-1);tick(race,.7);assert.equal(target.health,100);
  assert.equal(race.attack(1),true);assert.equal(target.health,100);assert.equal(race.attack(1),false);
  tick(race,.2);assert.equal(target.health,100);tick(race,.1);assert.equal(target.health,85);tick(race,.42);assert.equal(target.health,85);
  for(let hit=0;hit<6;hit++){race.attack(1);tick(race,.72);}assert.equal(race.knockouts,1);assert.ok(target.down>0);assert.equal(race.hits,7);
  assert.ok(race.drainEvents().some(event=>event.type==='swing'));assert.equal(race.shots,undefined);
});
test('elbows cannot hit distant, vertically separated, overlapping or wrong-side aircraft',()=>{
  for(const offset of [{x:.6,distance:0,altitude:58},{x:2.88/AIRSPACE_HALF_WIDTH,distance:12,altitude:58},{x:2.88/AIRSPACE_HALF_WIDTH,distance:0,altitude:65},{x:-2.88/AIRSPACE_HALF_WIDTH,distance:0,altitude:58},{x:.54/AIRSPACE_HALF_WIDTH,distance:0,altitude:58}]){
    const race=running();const target=race.riders[0];Object.assign(target,offset,{cooldown:100});
    assert.equal(race.elbowReach(race,target,1),false);
    if(Math.abs(offset.x)*AIRSPACE_HALF_WIDTH<1.6)continue;
    race.attack(1);tick(race,.3);assert.equal(target.health,100,JSON.stringify(offset));
  }
});
test('buildings block elbow contact between adjacent aircraft',()=>{
  const race=running();const target={x:2.88/AIRSPACE_HALF_WIDTH,altitude:58,distance:0};assert.equal(race.elbowReach(race,target,1),true);
  race.buildings=[{...tower,x:1.44/AIRSPACE_HALF_WIDTH,distance:0,width:.2,depth:3}];assert.equal(race.elbowReach(race,target,1),false);
});
test('climbing during an enemy elbow windup avoids the contact',()=>{
  for(const dodge of [false,true]){
    const race=running();const enemy=race.riders[0];enemy.distance=0;enemy.x=2.88/AIRSPACE_HALF_WIDTH;enemy.altitude=58;enemy.cooldown=0;
    race.step(1/60);assert.ok(race.drainEvents().some(event=>event.type==='warning'));assert.equal(race.health,100);
    tick(race,.5,{up:dodge});assert.equal(race.health,dodge?100:85);
  }
});
test('moving away during the player windup misses and close passing does not ram',()=>{
  const race=running();const target=race.riders[0];target.distance=0;target.x=2.88/AIRSPACE_HALF_WIDTH;target.altitude=58;target.cooldown=100;
  race.attack(1);target.distance=10;tick(race,.3);assert.equal(target.health,100);
  target.distance=race.distance;race.speed=50;target.speed=50;tick(race,.3,{accelerate:true});assert.equal(race.crashes,0);assert.equal(race.health,100);
});
test('tower collision stops at the wall and automatically respawns after three seconds',()=>{
  const race=running();race.buildings=[tower];race.speed=65;tick(race,1,{accelerate:true});
  assert.equal(race.crashes,1);assert.ok(race.health<100);assert.equal(race.speed,0);
  assert.ok(race.distance<=tower.distance-tower.depth/2-AIRCRAFT_RADIUS+.001);
  const health=race.health;race.damage(25,'repeat',true);assert.equal(race.health,health);
  tick(race,5);assert.equal(race.respawnTimer,0);assert.equal(race.health,race.maxHealth);tick(race,4,{up:true});assert.ok(race.altitude>tower.height+AIRCRAFT_RADIUS);tick(race,3,{accelerate:true});assert.ok(race.distance>tower.distance+tower.depth);
});
test('swept collision catches high speed movement and ignores safe altitude',()=>{
  assert.notEqual(obstacleHit(tower,{x:0,altitude:58,distance:0},{x:0,altitude:58,distance:100}),null);
  assert.equal(obstacleHit(tower,{x:0,altitude:130,distance:0},{x:0,altitude:130,distance:100}),null);
});
test('AI helicopters do not teleport vertically when avoiding a tower',()=>{
  const race=running({simulateAI:true});race.distance=-10000;race.buildings=[{...tower,width:100}];const aircraft=race.riders[0];aircraft.distance=-100;aircraft.speed=60;aircraft.targetSpeed=60;
  for(let frame=0;frame<300;frame++){const previous=aircraft.altitude;race.step(1/60);assert.ok(Math.abs(aircraft.altitude-previous)<=18/60+1e-8);}
});
test('city layout is deterministic and the initial hover location is clear',()=>{
  for(const track of TRACKS){const first=makeCity(track,track.length);assert.deepEqual(first,makeCity(track,track.length));assert.ok(first.length>350);assert.ok(!first.some(building=>building.type==='bridge'));for(const building of first)assert.equal(obstacleHit(building,{x:0,altitude:58,distance:0},{x:0,altitude:58,distance:0}),null);}
});
test('durability loss triggers respawn while air police interception still ends the flight',()=>{
  const race=running();race.damage(1000,'wreck',true);assert.equal(race.result,null);assert.equal(race.respawnTimer,3);tick(race,3);assert.equal(race.health,race.maxHealth);
  const chase=running();chase.police.distance=0;chase.police.x=.7;tick(chase,3.2);assert.equal(chase.result.reason,'busted');
  const safe=running();safe.police.distance=0;safe.police.altitude=130;safe.time=-100;tick(safe,3.2);assert.equal(safe.result,null);
});
test('finish settles a career reward exactly once and fourth place does not advance',()=>{
  const race=running({career:true});race.distance=race.raceDistance-.1;race.speed=60;race.step(1/60,{accelerate:true});assert.equal(race.result.reason,'finished');
  const save=defaultSave();assert.equal(applyResult(save,race),true);assert.equal(save.stage,1);assert.equal(save.wins,1);const cash=save.cash;assert.equal(applyResult(save,race),false);assert.equal(save.cash,cash);
  const fourth=running({career:true});fourth.riders.slice(0,3).forEach(aircraft=>{aircraft.finished=true;});fourth.finish('finished');const other=defaultSave();applyResult(other,fourth);assert.equal(other.stage,0);
});
test('hangar upgrades and old valid savings remain compatible',()=>{
  const save=defaultSave();assert.equal(buyUpgrade(save,'engine'),false);save.cash=5000;assert.equal(buyUpgrade(save,'engine'),true);assert.equal(save.cash,4500);buyUpgrade(save,'engine');buyUpgrade(save,'engine');assert.equal(save.upgrades.engine,3);assert.equal(buyUpgrade(save,'engine'),false);assert.equal(buyUpgrade(save,'unknown'),false);
  assert.deepEqual(normalizeSave(save),save);assert.deepEqual(normalizeSave({version:9,cash:999}),defaultSave());
  const corrupt=normalizeSave({version:1,cash:-4,stage:99,upgrades:{engine:Infinity,armor:20},records:{'coast:normal':-5}});assert.equal(corrupt.cash,0);assert.equal(corrupt.stage,6);assert.equal(corrupt.upgrades.armor,3);assert.equal(corrupt.upgrades.engine,0);
});
test('all six three-lap stages can be completed with manual steering and ordinary inputs',()=>{
  const save=defaultSave();save.upgrades={engine:3,armor:3,nitro:3,grip:3};
  for(let stage=0;stage<6;stage++){
    const race=new Race({track:TRACKS[stage%3].id,career:true,stage,upgrades:save.upgrades,difficulty:'easy',seed:24});
    for(let frame=0;frame<50000&&!race.result;frame++){const navigation=race.navigation();race.step(1/60,{accelerate:true,boost:true,steer:Math.max(-1,Math.min(1,navigation.error*3-race.yawSpeed*.3)),up:race.altitude<152,down:race.altitude>160,attackLeft:frame%120<60,attackRight:frame%120>=60});}
    assert.ok(race.result,'stage '+stage+' must end');assert.equal(race.result.reason,'finished','stage '+stage+' must be survivable');assert.equal(race.result.qualified,true,'stage '+stage+' must be winnable');applyResult(save,race);assert.equal(save.stage,stage+1);
  }
});
