'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const RR=require('../src/core.js');

function fixture(){
  const race=new RR.Race({seed:24});race.state='running';race.buildings=[];race.traffic=[];race.clouds=[];race.pickups=[];race.police.down=Infinity;race.moveAircraft=()=>{};
  [race,...race.riders].forEach((racer,index)=>Object.assign(racer,{distance:7000-index*600,x:0,altitude:58,health:50,nitro:0,speed:0,cooldown:Infinity}));
  return race;
}
function pack(type='health',overrides={}){return {id:0,type,distance:100,x:0,altitude:58,radius:3.5,cooldown:0,...overrides};}
function starts(race){return new Map([race,...race.riders,race.police].map(racer=>[racer,{...racer}]));}
function tick(race,seconds){for(let frame=0;frame<Math.round(seconds*60);frame++)race.step(1/60);}

test('every map and career length begins with exactly 80 evenly spread, safe randomized supplies',()=>{
  for(const theme of RR.TRACKS)for(const stage of [0,5]){
    const race=new RR.Race({track:theme.id,career:true,stage,seed:24});
    assert.equal(race.pickups.length,RR.PICKUP_COUNT);assert.equal(race.pickups.filter(pickup=>pickup.type==='health').length,40);assert.equal(race.pickups.filter(pickup=>pickup.type==='nitro').length,40);
    for(const [index,pickup] of race.pickups.entries()){
      assert.ok(pickup.distance>=index*race.length/RR.PICKUP_COUNT&&pickup.distance<(index+1)*race.length/RR.PICKUP_COUNT);
      assert.ok(Math.abs(pickup.x)*RR.AIRSPACE_HALF_WIDTH+pickup.radius<RR.AIRSPACE_HALF_WIDTH);
      assert.ok(pickup.altitude>=RR.MIN_ALTITUDE+RR.PICKUP_RADIUS&&pickup.altitude<=RR.MAX_ALTITUDE-RR.PICKUP_RADIUS);
      assert.equal(pickup.cooldown,0);assert.equal(race.pickupPositionFree(pickup),true);
    }
    assert.ok(race.pickups.some(pickup=>pickup.x<-.5));assert.ok(race.pickups.some(pickup=>pickup.x>.5));
    assert.ok(race.pickups.some(pickup=>pickup.altitude<60));assert.ok(race.pickups.some(pickup=>pickup.altitude>180));
  }
  const first=new RR.Race({seed:1});assert.deepEqual(first.pickups,new RR.Race({seed:1}).pickups);assert.notDeepEqual(first.pickups,new RR.Race({seed:2}).pickups);
});

test('all eight participants share health and sprint pickups and only the collector receives the resource',()=>{
  const race=fixture();
  for(const [index,racer] of [race,...race.riders].entries())for(const type of ['health','nitro']){
    const pickup=pack(type,{id:index,distance:racer.distance,x:racer.x,altitude:racer.altitude});race.pickups=[pickup];racer.health=50;racer.nitro=0;
    const before=[race,...race.riders].map(other=>({health:other.health,nitro:other.nitro}));race.collectRacePickups(starts(race));
    assert.equal(racer[type==='health'?'health':'nitro'],type==='health'?75:35);assert.equal(pickup.cooldown,5);assert.equal(pickup.respawnAt,race.time+5);
    [race,...race.riders].forEach((other,otherIndex)=>{if(other!==racer)assert.deepEqual({health:other.health,nitro:other.nitro},before[otherIndex]);});
    race.collectRacePickups(starts(race));assert.equal(racer[type==='health'?'health':'nitro'],type==='health'?75:35);
  }
  assert.equal(race.drainEvents().filter(event=>event.type==='pickup').length,2);
});

test('NPC pickups cap both resources and full, dead, finished and police aircraft cannot consume supplies',()=>{
  const race=fixture();const racer=race.riders[0];const pickup=pack('health',{distance:racer.distance});race.pickups=[pickup];
  racer.health=90;race.collectRacePickups(starts(race));assert.equal(racer.health,100);
  pickup.cooldown=0;delete pickup.respawnAt;race.collectRacePickups(starts(race));assert.equal(pickup.cooldown,0);
  pickup.type='nitro';racer.nitro=90;race.collectRacePickups(starts(race));assert.equal(racer.nitro,100);
  for(const state of [{down:3},{finished:true},{health:0}]){
    Object.assign(racer,{health:50,down:0,finished:false},state);pickup.type='health';pickup.cooldown=0;race.collectRacePickups(starts(race));assert.equal(pickup.cooldown,0);
  }
  Object.assign(race.police,{down:0,health:50,distance:pickup.distance,x:0,altitude:58});race.collectPickups(race.police,race.police);assert.equal(race.police.health,50);assert.equal(pickup.cooldown,0);
});

test('contested pickups go to the earliest swept contact rather than always giving the human priority',()=>{
  for(const reverse of [false,true]){
    const race=fixture();const racer=race.riders[0];Object.assign(race,{distance:0,x:0,altitude:58});Object.assign(racer,{distance:80,x:0,altitude:58});
    const before=starts(race);race.distance=200;racer.distance=120;const pickup=pack();race.pickups=[pickup];if(reverse)race.riders.reverse();
    race.collectRacePickups(before);assert.equal(race.health,50);assert.equal(racer.health,75);assert.equal(pickup.cooldown,5);
    pickup.cooldown=0;racer.health=100;race.collectRacePickups(before);assert.equal(race.health,75);assert.equal(racer.health,100);
  }
});

test('the actual race step detects NPC flight through a supply, including high-speed pass-through',()=>{
  const race=fixture();const racer=race.riders[0];Object.assign(racer,{distance:50,x:0,altitude:58});race.pickups=[pack()];
  race.moveAircraft=aircraft=>{if(aircraft===racer)aircraft.distance+=100;};race.step(1/60);
  assert.equal(racer.health,75);assert.equal(race.pickups[0].cooldown,5);assert.equal(race.health,50);
});

test('a consumed slot stays absent for five active seconds and respawns using the current standings',()=>{
  const race=fixture();const racer=race.riders[6];const pickup=pack('health',{distance:racer.distance});race.pickups=[pickup];race.collectPickups(racer,racer);
  const original={distance:pickup.distance,x:pickup.x,altitude:pickup.altitude};race.pause();tick(race,10);assert.equal(pickup.cooldown,5);assert.equal(race.time,0);race.resume();
  tick(race,4.9);assert.ok(pickup.cooldown>0);assert.deepEqual({distance:pickup.distance,x:pickup.x,altitude:pickup.altitude},original);
  race.distance=1000;racer.distance=8000;race.pickupRandom=()=>.1;const second=race.pickupStandings()[1];tick(race,.1);
  assert.equal(pickup.cooldown,0);assert.equal(pickup.respawnAt,undefined);assert.ok(pickup.distance>second.distance&&pickup.distance<racer.distance);
  assert.notDeepEqual({distance:pickup.distance,x:pickup.x,altitude:pickup.altitude},original);assert.equal(race.pickups.length,1);
});

test('rank group thresholds are 30 percent for 2-4, 50 percent for 5-8 and 20 percent for 7-8',()=>{
  const race=fixture();
  for(const [choice,expected] of [[0,2],[.29999999,2],[.3,5],[.79999999,5],[.8,7],[.99999999,7]]){
    const values=[choice,0];race.pickupRandom=()=>values.shift();assert.equal(race.pickupSpawnWindow().rank,expected);
  }
  race.pickupRandom=RR.randomGenerator(721);const counts=Array(9).fill(0);const samples=50000;
  for(let sample=0;sample<samples;sample++)counts[race.pickupSpawnWindow().rank]++;
  assert.equal(counts[1],0);
  for(const [rank,probability] of [[2,.1],[3,.1],[4,.1],[5,.125],[6,.125],[7,.225],[8,.225]])assert.ok(Math.abs(counts[rank]/samples-probability)<.008,rank+': '+counts[rank]/samples);
});

test('respawns use the track-forward half-plane with independent full-width lateral positions',()=>{
  const race=fixture();const racer=race.riders[0];racer.x=.85;racer.heading=Math.PI;race.pickupRandom=RR.randomGenerator(511);
  const samples=[];
  for(let sample=0;sample<600;sample++){
    const window=race.pickupSpawnWindow();const pickup=pack();assert.equal(race.relocatePickup(pickup,window.minimum,window.maximum),true);
    assert.ok(pickup.distance>window.target.distance);assert.ok(pickup.distance<race.distance);samples.push(pickup.x);
  }
  assert.ok(Math.min(...samples)<-.85);assert.ok(Math.max(...samples)>.85);assert.ok(Math.abs(samples.reduce((sum,value)=>sum+value,0)/samples.length)<.07);
  const outcomes=[];
  for(const lateral of [-.85,.85]){
    racer.x=lateral;race.pickupRandom=()=>.1;const window=race.pickupSpawnWindow();const pickup=pack();race.relocatePickup(pickup,window.minimum,window.maximum);outcomes.push({distance:pickup.distance,x:pickup.x,altitude:pickup.altitude});
  }
  assert.deepEqual(outcomes[0],outcomes[1]);
});

test('the lap seam and tightly packed racers keep new supplies ahead of their target and behind the leader',()=>{
  const race=fixture();[race,...race.riders].forEach((racer,index)=>{racer.distance=race.length+80-index*30;});
  for(const rankChoice of [0,.3,.8]){
    race.pickupRandom=()=>rankChoice;const window=race.pickupSpawnWindow();const pickup=pack();race.relocatePickup(pickup,window.minimum,window.maximum);
    assert.ok(pickup.distance>window.target.distance&&pickup.distance<race.distance);
    const actual=RR.routePose(race.segments,pickup.distance,pickup.x);const wrapped=RR.routePose(race.segments,((pickup.distance%race.length)+race.length)%race.length,pickup.x);
    assert.ok(Math.hypot(actual.x-wrapped.x,actual.z-wrapped.z)<1e-8);
  }
  race.riders[6].distance=race.distance-.02;race.pickupRandom=()=>.99;const window=race.pickupSpawnWindow();assert.ok(window.minimum<window.maximum);
});

test('a temporarily impossible spawn remains pending instead of spawning ahead of first or losing its slot',()=>{
  const race=fixture();[race,...race.riders].forEach(racer=>{racer.distance=100;});const pickup=pack();race.pickups=[pickup];race.grantPickup(race,pickup);race.time=5;race.updatePickups();
  assert.ok(pickup.cooldown>0);assert.equal(race.pickups.length,1);assert.equal(pickup.respawnAt,5);
  race.distance=600;race.pickupPositionFree=()=>false;race.updatePickups();assert.ok(pickup.cooldown>0);
  race.pickupPositionFree=()=>true;race.updatePickups();assert.equal(pickup.cooldown,0);assert.ok(pickup.distance>100&&pickup.distance<600);
});

test('repeated replacements preserve the fixed pool, type balance and unique identities without leaking slots',()=>{
  const race=fixture();race.pickups=RR.makePickups(race.theme);const ids=race.pickups.map(pickup=>pickup.id);
  for(let cycle=0;cycle<160;cycle++){
    const pickup=race.pickups[cycle%race.pickups.length];const racer=race.riders[0];racer.health=50;racer.nitro=0;race.grantPickup(racer,pickup);race.time+=5;race.updatePickups();
    assert.equal(race.pickups.length,80);assert.equal(pickup.cooldown,0);assert.equal(pickup.respawnAt,undefined);assert.ok(pickup.distance<race.distance);
  }
  assert.deepEqual(race.pickups.map(pickup=>pickup.id),ids);assert.equal(new Set(ids).size,80);assert.equal(race.pickups.filter(pickup=>pickup.type==='health').length,40);
});
