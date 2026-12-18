'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Race,TRACKS,MAX_HEALTH,ATTACK_DAMAGE,RESPAWN_SECONDS,MIN_ALTITUDE,MAX_ALTITUDE,GROUND_ALTITUDE,AIRCRAFT_RADIUS,PICKUP_RADIUS,makeClouds,cloudCover,makePickups,pickupHit,movingHit,routePose}=require('../src/core.js');
const {capture,sample}=require('../src/motion.js');
function fixture(options={}){const race=new Race({seed:24,...options});race.state='running';race.buildings=[];race.traffic=[];race.riders=[];race.police.down=Infinity;race.pickups=[];return race;}
function tick(race,seconds,input={}){for(let frame=0;frame<Math.round(seconds*60);frame++)race.step(1/60,input);}
function pickup(type,overrides={}){return {id:0,type,distance:0,x:0,altitude:58,radius:3.5,cooldown:0,...overrides};}

test('health is fixed at 100 with all armor levels and every difficulty takes exactly 15 per attack',()=>{
  assert.equal(MAX_HEALTH,100);assert.equal(ATTACK_DAMAGE,15);
  for(const difficulty of ['easy','normal','hard'])for(const armor of [0,1,3]){
    const race=fixture({difficulty,upgrades:{armor}});assert.equal(race.health,100);assert.equal(race.maxHealth,100);assert.equal(race.police.health,100);
    race.damage(ATTACK_DAMAGE,'elbow',false);assert.equal(race.health,85);tick(race,.7);race.damage(ATTACK_DAMAGE,'elbow',false);assert.equal(race.health,70);
  }
});

test('explicit fatal hazards still kill immediately even during attack protection',()=>{
  for(const difficulty of ['easy','normal','hard']){
    const race=fixture({difficulty,upgrades:{armor:3}});race.invulnerable=9;race.damage(1,'obstacle',true);assert.equal(race.health,0);assert.equal(race.respawnTimer,3);assert.equal(race.result,null);
    const distance=race.distance;tick(race,2.9,{accelerate:true,up:true});assert.equal(race.health,0);assert.equal(race.distance,distance);tick(race,.1);assert.equal(race.health,100);assert.equal(race.respawnTimer,0);
  }
});

test('seven ordinary attacks exhaust health and trigger a three-second recovery, not a result screen',()=>{
  const race=fixture();for(let hit=0;hit<7;hit++){race.invulnerable=0;race.damage(15,'elbow',false);}
  assert.equal(race.health,0);assert.equal(race.respawnTimer,RESPAWN_SECONDS);assert.equal(race.crashes,1);assert.equal(race.result,null);
});

test('all city layouts remove transverse bridge obstacles and keep the ground and fog limits',()=>{
  assert.equal(GROUND_ALTITUDE+AIRCRAFT_RADIUS,MIN_ALTITUDE);
  for(const theme of TRACKS){const race=new Race({track:theme.id});assert.equal(race.buildings.some(building=>building.type==='bridge'),false);}
  const race=fixture();tick(race,20,{down:true});assert.equal(race.altitude,MIN_ALTITUDE);assert.equal(race.health,100);tick(race,20,{up:true});assert.equal(race.altitude,MAX_ALTITUDE);assert.equal(race.health,100);
});

test('clouds are deterministic, reduce visibility and do not collide, damage, slow or force steering',()=>{
  const race=fixture();assert.deepEqual(makeClouds(TRACKS[0]),makeClouds(TRACKS[0]));const cloud={...race.clouds[0],distance:0,x:0,altitude:58};race.clouds=[cloud];race.health=67;
  assert.equal(cloudCover(race.segments,race.clouds,race),1);tick(race,.5);assert.equal(race.cloudCover,1);assert.equal(race.health,67);assert.equal(race.crashes,0);assert.equal(race.respawnTimer,0);
  race.speed=30;tick(race,4,{accelerate:true});assert.ok(race.distance>120);assert.equal(race.heading,0);assert.equal(race.health,67);assert.equal(race.cloudCover,0);
});

test('health packs heal exactly 25, cap at 100, disappear and do not repeat within their cooldown',()=>{
  const race=fixture();race.health=40;const pack=pickup('health');race.pickups=[pack];race.collectPickups(race);assert.equal(race.health,65);assert.equal(pack.cooldown,5);
  race.collectPickups(race);tick(race,1);assert.equal(race.health,65);assert.ok(pack.cooldown>3.9);assert.equal(race.drainEvents().filter(event=>event.type==='pickup').length,1);
  pack.cooldown=0;race.health=90;race.collectPickups(race);assert.equal(race.health,100);assert.equal(pack.cooldown,5);
});

test('sprint supplies add 35 and respect upgraded capacity and the exhausted-Space release latch',()=>{
  const race=fixture({upgrades:{nitro:2}});const pack=pickup('nitro');race.pickups=[pack];race.nitro=10;race.collectPickups(race);assert.equal(race.nitro,45);
  race.nitro=race.maxNitro-10;pack.cooldown=0;race.collectPickups(race);assert.equal(race.nitro,race.maxNitro);
  race.nitro=0;race.boostExhausted=true;pack.cooldown=0;race.collectPickups(race);race.step(1/60,{boost:true});assert.equal(race.boosting,false);assert.ok(race.nitro>=35);race.step(1/60);race.step(1/60,{boost:true});assert.equal(race.boosting,true);
});

test('full resources never waste pickups and a dead player cannot collect one to skip respawn',()=>{
  const race=fixture();race.nitro=race.maxNitro;const health=pickup('health');const nitro=pickup('nitro');race.pickups=[health,nitro];race.collectPickups(race);assert.equal(health.cooldown,0);assert.equal(nitro.cooldown,0);
  race.wreck('test');race.collectPickups(race);assert.equal(race.health,0);assert.equal(health.cooldown,0);assert.equal(race.respawnTimer,3);
});

test('pickup contact is swept in 3D and rejects the wrong altitude or the other lane',()=>{
  const race=fixture();const pack=pickup('health',{distance:50});const before={distance:0,x:0,altitude:58};const after={distance:100,x:0,altitude:58};
  assert.equal(pickupHit(race.segments,pack,before,after),true);assert.equal(pickupHit(race.segments,pack,{...before,x:.2},{...after,x:.2}),false);assert.equal(pickupHit(race.segments,pack,{...before,altitude:85},{...after,altitude:85}),false);
});

test('flying through the visible collection halo picks up generated supplies without exact box alignment',()=>{
  for(const type of ['nitro','health']){
    const race=fixture();const pack=makePickups(race.theme).find(item=>item.type===type);race.pickups=[pack];
    race.distance=pack.distance-25;race.x=pack.x+9/128;race.altitude=pack.altitude;race.heading=routePose(race.segments,race.distance).heading;race.speed=45;race.health=40;race.nitro=5;
    tick(race,1,{accelerate:true});
    assert.equal(pack.cooldown>0,true,type);assert.equal(race.drainEvents().filter(event=>event.type==='pickup').length,1);
    if(type==='health')assert.equal(race.health,65);else assert.ok(race.nitro>=45);
  }
});

test('the collection halo has a clear limit, supports vertical contact and does not reach across lanes',()=>{
  const race=fixture();const pack=pickup('health');const reach=PICKUP_RADIUS+AIRCRAFT_RADIUS;
  const inside={distance:0,x:(reach-.01)/128,altitude:58};const outside={...inside,x:(reach+.01)/128};
  assert.equal(pickupHit(race.segments,pack,inside,inside),true);assert.equal(pickupHit(race.segments,pack,outside,outside),false);
  const above={distance:0,x:0,altitude:58+reach-.01};assert.equal(pickupHit(race.segments,pack,above,above),true);
});

test('pickup checks use world-space contact instead of discarding visible packs by route progress',()=>{
  const race=fixture();const pack=pickup('health',{distance:450});const pose=routePose(race.segments,pack.distance,pack.x);
  Object.assign(race,{distance:50,x:0,worldX:pose.x,worldZ:pose.z,poseDistance:50,poseX:0,health:50});race.pickups=[pack];
  race.collectPickups(race);assert.equal(race.health,75);assert.equal(pack.cooldown,5);
});

test('generated supplies avoid buildings, pause their refresh timer and relocate after five seconds',()=>{
  for(const theme of TRACKS){const race=new Race({track:theme.id});assert.deepEqual(makePickups(theme),makePickups(theme));assert.ok(race.pickups.length>30);for(const pack of race.pickups)assert.equal(race.nearbyBuildings(pack).some(building=>race.buildingHit(building,pack,pack,pack.radius+AIRCRAFT_RADIUS)!==null),false);}
  const race=fixture();const pack=pickup('health');race.pickups=[pack];race.health=25;race.collectPickups(race);race.pause();tick(race,5);assert.equal(pack.cooldown,5);race.resume();race.distance=500;
  const follower={...new Race({seed:24}).riders[0],distance:100,cooldown:Infinity};race.riders=[follower];race.moveAircraft=()=>{};tick(race,5);assert.equal(pack.cooldown,0);assert.ok(pack.distance>100&&pack.distance<500);assert.equal(pack.respawnAt,undefined);
});

test('UFOs, birds and rockets travel against racers and their visible bodies have real collision volumes',()=>{
  const race=new Race({seed:24});
  for(const type of ['ufo','bird','rocket']){
    const vehicle={...race.traffic.find(item=>item.type===type),distance:60,x:0,altitude:80};const before={distance:20,x:0,altitude:80};const after={...before,distance:100};
    assert.ok(vehicle.speed>0);assert.equal(movingHit(race.segments,vehicle,before,after),true);assert.equal(movingHit(race.segments,vehicle,{...before,altitude:120},{...after,altitude:120}),false);
  }
});

test('lethal AI wall damage recovers after three seconds without interpolating the respawn jump',()=>{
  const race=fixture();race.altitude=240;const pilot=new Race({seed:24}).riders[0];Object.assign(pilot,{distance:0,x:0,altitude:58,speed:60,targetSpeed:60,health:25});race.riders=[pilot];race.buildings=[{distance:45,x:0,width:100,depth:25,bottom:0,height:100}];
  for(let frame=0;frame<120&&pilot.down<=0;frame++)race.step(1/60);assert.equal(pilot.health,0);assert.equal(pilot.down,3);
  tick(race,2.9);assert.equal(pilot.health,0);const previous=capture(race);tick(race,.1);assert.equal(pilot.health,100);assert.equal(pilot.down,0);assert.equal(pilot.respawnGeneration,1);assert.equal(sample(race,previous,.1).riders[0],pilot);
});
