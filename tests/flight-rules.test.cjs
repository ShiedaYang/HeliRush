'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Race,TRACKS,IMPACT_SPEED,MAX_ALTITUDE,AIRCRAFT_RADIUS,AIRSPACE_HALF_WIDTH,aircraftPose,routePose}=require('../src/core.js');

function fixture(){
  const race=new Race({seed:24});race.state='running';race.buildings=[];race.traffic=[];race.pickups=[];race.clouds=[];
  const opponent={...race.riders[0],distance:104,x:0,altitude:58,speed:0,cooldown:100,heading:0};
  race.riders=[opponent];race.police.down=Infinity;race.distance=100;race.heading=0;
  return {race,opponent};
}
function tick(race,seconds,input={}){for(let frame=0;frame<Math.round(seconds*60);frame++)race.step(1/60,input);}
function contact(race,opponent,firstSpeed,secondSpeed,heading=0,gap=4,dt=.05){
  race.distance=100;race.x=0;race.worldX=undefined;race.speed=firstSpeed;race.heading=0;
  Object.assign(opponent,{distance:100+gap,x:0,worldX:undefined,speed:secondSpeed,heading});
  const starts=new Map([[race,{...race}],[opponent,{...opponent}]]);
  race.distance+=firstSpeed*dt;opponent.distance+=Math.cos(heading)*secondSpeed*dt;
  race.resolveAircraftContacts(starts,dt);
}

test('every new race begins with zero sprint energy, including upgraded helicopters and countdown',()=>{
  for(const nitro of [0,1,3]){
    const race=new Race({seed:24,upgrades:{nitro}});assert.equal(race.nitro,0);assert.equal(race.maxNitro,100+nitro*25);
    tick(race,2);assert.equal(race.nitro,0);race.state='running';race.riders=[];race.police.down=Infinity;race.traffic=[];tick(race,1);assert.ok(race.nitro>0);
  }
});

test('low relative speed blocks both airframes and slows them without health loss',()=>{
  const {race,opponent}=fixture();contact(race,opponent,60,50,0,2.9);
  assert.equal(race.health,100);assert.equal(opponent.health,100);assert.equal(race.respawnTimer,0);
  assert.ok(race.speed<60);assert.ok(opponent.speed<50);
  const first=aircraftPose(race.segments,race);const second=aircraftPose(race.segments,opponent);assert.ok(first.z-second.z>=2.69);
});

test('150 km/h relative speed causes no damage, while exceeding it removes 25 health from both',()=>{
  for(const [speed,damage] of [[IMPACT_SPEED-.01,0],[IMPACT_SPEED,0],[IMPACT_SPEED+.01,25],[65,25]]){
    const {race,opponent}=fixture();race.invulnerable=10;contact(race,opponent,speed,0);
    assert.equal(race.health,100-damage);assert.equal(opponent.health,100-damage);assert.equal(race.respawnTimer,0);
  }
});

test('head-on aircraft with equal scalar speeds still take damage from their relative velocity vectors',()=>{
  const {race,opponent}=fixture();contact(race,opponent,30,30,Math.PI);
  assert.equal(race.health,75);assert.equal(opponent.health,75);assert.equal(race.respawnTimer,0);
  assert.ok(aircraftPose(race.segments,race).z>aircraftPose(race.segments,opponent).z);
});

test('swept contact prevents high-speed airframes from tunnelling through each other',()=>{
  const {race,opponent}=fixture();contact(race,opponent,90,90,Math.PI,5);
  assert.equal(race.health,75);assert.equal(opponent.health,75);
  assert.ok(aircraftPose(race.segments,race).z-aircraftPose(race.segments,opponent).z>=2.69);
});

test('crossing flight headings use world-space lateral relative speed, not scalar speed subtraction',()=>{
  const {race,opponent}=fixture();race.x=-2/AIRSPACE_HALF_WIDTH;opponent.x=2/AIRSPACE_HALF_WIDTH;opponent.distance=race.distance;
  const starts=new Map([[race,{...race}],[opponent,{...opponent}]]);
  race.x+=1.5/AIRSPACE_HALF_WIDTH;opponent.x-=1.5/AIRSPACE_HALF_WIDTH;race.speed=opponent.speed=30;
  race.resolveAircraftContacts(starts,.05);assert.equal(race.health,75);assert.equal(opponent.health,75);
});

test('a continuous contact cannot drain health every frame, and separated passing aircraft do not collide',()=>{
  const {race,opponent}=fixture();contact(race,opponent,65,0);assert.equal(race.health,75);
  race.time+=1/60;contact(race,opponent,65,0);assert.equal(race.health,75);assert.equal(opponent.health,75);
  for(let frame=0;frame<120;frame++){
    race.time+=1/60;const starts=new Map([[race,{...race}],[opponent,{...opponent}]]);race.resolveAircraftContacts(starts,1/60);
  }
  assert.equal(race.health,75);assert.equal(opponent.health,75);
  const other=fixture();other.race.x=2.88/AIRSPACE_HALF_WIDTH;other.opponent.distance=other.race.distance;
  other.race.resolveAircraftContacts(new Map([[other.race,{...other.race}],[other.opponent,{...other.opponent}]]),.05);
  assert.equal(other.race.speed,0);assert.equal(other.race.health,100);
});

test('AI versus AI collisions use the same bilateral damage and blocking rules',()=>{
  const {race,opponent}=fixture();race.altitude=190;
  const rival={...opponent,id:2,distance:100,speed:65};race.riders=[rival,opponent];
  const starts=new Map([[rival,{...rival}],[opponent,{...opponent}]]);rival.distance+=65*.05;
  race.resolveAircraftContacts(starts,.05);assert.equal(rival.health,75);assert.equal(opponent.health,75);assert.equal(race.health,100);
});

test('collision health depletion triggers normal three-second recovery instead of instant death at full health',()=>{
  const {race,opponent}=fixture();race.health=opponent.health=25;contact(race,opponent,65,0);
  assert.equal(race.health,0);assert.equal(opponent.health,0);assert.equal(race.respawnTimer,3);assert.equal(opponent.down,3);assert.equal(race.knockouts,1);
});

test('basketballs remove exactly 25 health per contact for player and AI, independently of attack shields',()=>{
  const {race,opponent}=fixture();const ball={id:0,type:'basketball',name:'篮球'};race.invulnerable=10;
  assert.equal(race.trafficCollision(race,ball),true);assert.equal(race.health,75);assert.equal(race.respawnTimer,0);
  assert.equal(race.trafficCollision(race,ball),false);assert.equal(race.health,75);
  assert.equal(race.trafficCollision(opponent,ball),true);assert.equal(opponent.health,75);assert.equal(opponent.down,0);
  race.time=1.1;race.trafficCollision(race,ball);assert.equal(race.health,50);
});

test('all building obstacles extend above the flight ceiling, so flying at maximum altitude cannot bypass them',()=>{
  for(const theme of TRACKS){
    const race=new Race({track:theme.id,seed:24});
    assert.ok(race.buildings.every(building=>building.height>MAX_ALTITUDE+AIRCRAFT_RADIUS));
    for(const building of race.buildings.filter(building=>building.zone==='main'||building.zone==='outer')){
      const center={distance:building.distance,x:building.x,altitude:MAX_ALTITUDE};assert.notEqual(race.buildingHit(building,center,center),null);
    }
  }
});

test('player and AI respawn beside full-height obstacles rather than inside them or above the ceiling',()=>{
  const {race,opponent}=fixture();race.buildings=[{id:0,distance:100,x:0,width:80,depth:100,bottom:0,height:350}];
  for(const actor of [race,opponent]){
    actor.distance=120;actor.x=0;actor.altitude=240;race.safeSpawn(actor);
    assert.ok(actor.altitude<MAX_ALTITUDE);assert.equal(race.buildingHit(race.buildings[0],actor,actor),null);
  }
});

test('three consecutive seconds of reverse flight trigger a wreck and reset safely on revival',()=>{
  const {race}=fixture();race.riders=[];race.distance=400;race.heading=Math.PI;race.speed=20;
  tick(race,2.9,{accelerate:true});assert.equal(race.respawnTimer,0);assert.ok(race.wrongWayTime>2.89);
  tick(race,.1,{accelerate:true});assert.equal(race.health,0);assert.equal(race.respawnTimer,3);assert.equal(race.wrongWayTime,0);
  assert.ok(race.drainEvents().some(event=>event.type==='crash'&&event.text.includes('逆向')));
  tick(race,3);assert.equal(race.health,100);assert.equal(race.wrongWayTime,0);assert.equal(race.heading,routePose(race.segments,race.distance).heading);
});

test('reverse timers freeze on pause and reset on forward flight or hovering, without punishing stationary turning',()=>{
  const {race}=fixture();race.riders=[];race.distance=400;race.heading=Math.PI;race.speed=20;
  tick(race,1,{accelerate:true});race.pause();const remaining=race.wrongWayTime;tick(race,5);assert.equal(race.wrongWayTime,remaining);
  race.resume();race.heading=0;tick(race,.1,{accelerate:true});assert.equal(race.wrongWayTime,0);
  race.heading=Math.PI;tick(race,.5,{accelerate:true});assert.ok(race.wrongWayTime>.4);
  race.speed=0;tick(race,5);assert.equal(race.wrongWayTime,0);assert.equal(race.crashes,0);
});
