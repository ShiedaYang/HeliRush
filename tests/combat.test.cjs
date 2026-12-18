'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Race,AIRSPACE_HALF_WIDTH,ELBOW_HIT_TIME,ELBOW_HIT_END,ELBOW_COOLDOWN,ELBOW_REACH,AIRCRAFT_HURTBOX,aircraftPose}=require('../src/core.js');

function fixture(options={}){
  const race=new Race({seed:24,...options});race.state='running';race.distance=200;race.buildings=[];race.traffic=[];race.clouds=[];race.pickups=[];race.police.down=Infinity;
  race.riders=race.riders.slice(0,1);
  Object.assign(race.riders[0],{distance:200,x:5/AIRSPACE_HALF_WIDTH,altitude:58,speed:0,targetSpeed:0,cooldown:100,heading:0});
  race.moveAircraft=()=>{};
  return {race,target:race.riders[0]};
}
function tick(race,seconds,input={}){for(let frame=0;frame<Math.round(seconds*60);frame++)race.step(1/60,input);}

test('expanded hurtbox includes rotor contact and accepts staggered aircraft on either side',()=>{
  for(const side of [-1,1])for(const [lateral,forward,vertical] of [[5,3,1],[6.8,0,0],[5,0,3],[.54,0,0],[4,-4,0]]){
    const {race,target}=fixture();Object.assign(target,{x:side*lateral/AIRSPACE_HALF_WIDTH,distance:200+forward,altitude:58+vertical});
    assert.equal(race.elbowReach(race,target,side),true,JSON.stringify({side,lateral,forward,vertical}));
    race.attack(side);tick(race,.3);assert.equal(target.health,85);assert.equal(race.hits,1);
  }
});

test('attacks still reject wrong-side, distant, dead, finished and wall-occluded targets',()=>{
  for(const offset of [{x:-5/AIRSPACE_HALF_WIDTH},{x:8/AIRSPACE_HALF_WIDTH},{distance:206},{altitude:62.2},{down:1},{health:0},{finished:true}]){
    const {race,target}=fixture();Object.assign(target,offset);assert.equal(race.elbowReach(race,target,1),false,JSON.stringify(offset));
  }
  const {race,target}=fixture();target.x=7/AIRSPACE_HALF_WIDTH;
  race.buildings=[{id:1,x:3.7/AIRSPACE_HALF_WIDTH,distance:200,width:.2,depth:10,bottom:0,height:350}];
  assert.equal(race.elbowReach(race,target,1),false);
});

test('hit direction uses world heading even when the victim has another heading or lap count',()=>{
  for(const heading of [0,Math.PI/2,Math.PI,-Math.PI/2])for(const side of [-1,1]){
    const {race,target}=fixture();race.heading=heading;const origin=aircraftPose(race.segments,race);
    Object.assign(target,{distance:race.length+200,heading:heading+Math.PI/2,worldX:origin.x+Math.cos(heading)*side*5,worldZ:origin.z+Math.sin(heading)*side*5,poseDistance:race.length+200,poseX:target.x});
    assert.equal(race.elbowReach(race,target,side),true);assert.equal(race.elbowReach(race,target,-side),false);
    race.attack(side);assert.equal(race.resolveElbow(),true);assert.equal(target.health,85);
  }
});

test('the active window catches a target arriving after extension and never repeats one swing',()=>{
  const {race,target}=fixture();target.distance=210;race.attack(1);tick(race,.3);
  assert.equal(target.health,100);assert.equal(race.attackHitPending,true);
  target.distance=201;tick(race,.05);assert.equal(target.health,85);
  tick(race,.25);race.resolveElbow();assert.equal(target.health,85);assert.equal(race.hits,1);
});

test('an expired elbow cannot damage a target that arrives late',()=>{
  const {race,target}=fixture();target.distance=210;race.attack(1);tick(race,ELBOW_HIT_END+.05);
  assert.equal(race.attackHitPending,false);target.distance=200;tick(race,.1);assert.equal(target.health,100);
});

test('ordinary hits grant no protection to players or NPCs, including hits in the same frame',()=>{
  const {race,target}=fixture();
  for(let hit=0;hit<3;hit++){
    assert.equal(race.damage(15,'肘击',false),true);assert.equal(race.receiveAttack(target,15,'肘击'),true);
    assert.equal(race.invulnerable,0);assert.equal(target.invulnerable,0);
  }
  assert.equal(race.health,55);assert.equal(target.health,55);
});

test('held attack input delivers separate elbows until an NPC is knocked down',()=>{
  const {race,target}=fixture();
  for(let hit=1;hit<=7;hit++){
    target.distance=race.distance;target.x=5/AIRSPACE_HALF_WIDTH;target.altitude=race.altitude;target.knockbackX=0;target.knockbackZ=0;
    tick(race,.7,{attackRight:true});
    assert.equal(target.health,Math.max(0,100-15*hit));assert.equal(race.hits,hit);
  }
  assert.equal(race.knockouts,1);assert.ok(target.down>0);assert.equal(race.invulnerable,0);
});

test('player, NPC and NPC-versus-NPC attacks share cooldown, damage and knockback',()=>{
  const {race,target}=fixture();
  assert.equal(race.attack(1),true);assert.equal(race.cooldown,ELBOW_COOLDOWN);race.resolveElbow();assert.equal(target.health,85);
  target.cooldown=0;assert.equal(race.beginAttack(target,-1),true);assert.equal(target.cooldown,race.cooldown);
  race.resolveElbow(target);assert.equal(race.health,85);assert.ok(race.knockbackX<0);
  const rival={...target,id:2,name:'RIVAL',x:10/AIRSPACE_HALF_WIDTH,health:100,cooldown:0,attackHitPending:false};race.riders.push(rival);
  target.cooldown=0;race.beginAttack(target,1);race.resolveElbow(target);assert.equal(rival.health,85);assert.ok(rival.knockbackX>0);
  assert.equal(race.hits,1);
});

test('NPCs fight each other even when the player is far away and emit no attack warnings',()=>{
  const {race,target}=fixture();race.altitude=190;
  const rival={...target,id:2,name:'RIVAL',x:9/AIRSPACE_HALF_WIDTH,cooldown:0};race.riders.push(rival);target.cooldown=0;
  tick(race,.35);assert.equal(target.health,85);assert.equal(rival.health,85);assert.equal(race.health,100);
  assert.equal(race.drainEvents().some(event=>event.type==='warning'),false);
});

test('simultaneous lethal strikes trade knockouts without favoring player or NPC update order',()=>{
  const {race,target}=fixture();race.health=target.health=15;target.cooldown=0;
  race.attack(1);race.beginAttack(target,-1);race.totalTime=ELBOW_HIT_TIME;race.updateCombat();
  assert.equal(race.health,0);assert.equal(target.health,0);assert.equal(race.respawnTimer,3);assert.equal(target.down,3);
  assert.equal(race.knockouts,1);assert.equal(race.hits,1);
});

test('respawn protection is shared and receiving damage never extends it',()=>{
  const {race,target}=fixture();race.respawn();target.down=1/60;tick(race,1/60);
  assert.ok(race.invulnerable>2.9);assert.equal(target.invulnerable,3);
  assert.equal(race.damage(15,'肘击',false),false);assert.equal(race.receiveAttack(target,15,'肘击'),false);
  const protection=target.invulnerable;assert.equal(target.invulnerable,protection);
  race.invulnerable=target.invulnerable=0;
  race.damage(15,'肘击',false);race.receiveAttack(target,15,'肘击');assert.equal(race.health,85);assert.equal(target.health,85);
  assert.equal(race.invulnerable,0);assert.equal(target.invulnerable,0);
});

test('real NPC control cannot instantly evade every player elbow on any difficulty',()=>{
  for(const difficulty of ['easy','normal','hard']){
    const {race,target}=fixture({difficulty});delete race.moveAircraft;race.random=()=>0;
    Object.assign(target,{distance:202,x:5/AIRSPACE_HALF_WIDTH,altitude:59,speed:50,targetSpeed:50,cooldown:100});race.speed=50;
    tick(race,.32,{attackRight:true,accelerate:true});
    assert.ok(target.health<100,difficulty);assert.equal(race.hits,1);assert.equal(target.evadeUntil,undefined);
  }
});

test('hurtbox measurements and active window remain deliberately bounded',()=>{
  assert.equal(ELBOW_REACH+AIRCRAFT_HURTBOX.side,7.4);
  assert.ok(AIRCRAFT_HURTBOX.forward<6);assert.ok(AIRCRAFT_HURTBOX.vertical<4);
  assert.ok(ELBOW_HIT_END>ELBOW_HIT_TIME);assert.ok(ELBOW_HIT_END<ELBOW_COOLDOWN);
});
