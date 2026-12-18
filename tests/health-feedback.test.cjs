'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Race,healthFeedback,HEALTH_TRAIL_HOLD,HEALTH_TRAIL_FADE,DAMAGE_FLASH_DURATION}=require('../src/core.js');

function fixture(){
  const race=new Race({seed:24});race.state='running';race.buildings=[];race.riders=[];race.police.down=Infinity;race.traffic=[];race.pickups=[];race.clouds=[];
  return race;
}

test('100 to 85 preserves green 0-85 and briefly marks only 85-100 as damage',()=>{
  const race=fixture();race.totalTime=5;race.damage(15,'肘击',false);
  const feedback=healthFeedback(race,5);
  assert.deepEqual(feedback,{health:85,trailHealth:100,opacity:1,tint:1});
  const halfway=healthFeedback(race,5+HEALTH_TRAIL_HOLD+HEALTH_TRAIL_FADE/2);
  assert.equal(halfway.health,85);assert.equal(halfway.trailHealth,100);assert.ok(Math.abs(halfway.opacity-.5)<1e-8);
  const ended=healthFeedback(race,6);assert.equal(ended.opacity,0);assert.equal(ended.trailHealth,85);assert.equal(ended.health,85);assert.equal(ended.tint,0);
});

test('consecutive damage accumulates the red section without adding immunity',()=>{
  const race=fixture();race.damage(15,'肘击',false);race.totalTime=.1;race.damage(15,'肘击',false);
  assert.equal(race.health,70);assert.equal(race.invulnerable,0);
  assert.deepEqual(healthFeedback(race,.1),{health:70,trailHealth:100,opacity:1,tint:1});
  race.totalTime=1;race.damage(15,'肘击',false);
  assert.deepEqual(healthFeedback(race,1),{health:55,trailHealth:70,opacity:1,tint:1});
});

test('healing clears the red trail and cannot revive stale damage on the next hit',()=>{
  const race=fixture();race.damage(60,'碰撞',false);race.health+=25;
  assert.equal(healthFeedback(race,0).trailHealth,65);assert.equal(healthFeedback(race,0).tint,0);
  race.damage(25,'肘击',false);assert.equal(healthFeedback(race,0).trailHealth,65);assert.equal(healthFeedback(race,0).health,40);
});

test('fatal hits, revival and a new race never retain a stale red body or red bar',()=>{
  const race=fixture();race.damage(100,'碰撞',false);
  assert.equal(healthFeedback(race,0).health,0);assert.equal(healthFeedback(race,0).trailHealth,100);
  race.respawn();assert.deepEqual(healthFeedback(race,0),{health:100,trailHealth:100,opacity:0,tint:0});
  assert.deepEqual(healthFeedback(fixture(),0),{health:100,trailHealth:100,opacity:0,tint:0});
});

test('player, NPC, wall and basketball damage all provide the same visual feedback',()=>{
  const race=fixture();const target={...race.police,id:0,name:'TARGET',health:100,down:0};
  race.collisionDamage(target,15,'肘击');assert.deepEqual(healthFeedback(target,0),{health:85,trailHealth:100,opacity:1,tint:1});
  race.trafficCollision(race,{type:'basketball'});assert.equal(healthFeedback(race,0).health,75);assert.equal(healthFeedback(race,0).trailHealth,100);
  race.totalTime=.1;race.buildingCollision(race,{},0);assert.equal(healthFeedback(race,.1).health,50);assert.equal(healthFeedback(race,.1).trailHealth,100);
  race.trafficCollision(target,{id:9,type:'ufo',name:'UFO'});assert.equal(healthFeedback(target,.1).health,0);assert.equal(healthFeedback(target,.1).trailHealth,100);
});

test('blocked damage causes no flash and pause freezes presentation on the simulation clock',()=>{
  const race=fixture();race.invulnerable=3;assert.equal(race.damage(15,'肘击',false),false);assert.equal(healthFeedback(race,0).opacity,0);
  race.invulnerable=0;race.damage(15,'肘击',false);race.pause();const before=healthFeedback(race,race.totalTime);race.step(1);assert.deepEqual(healthFeedback(race,race.totalTime),before);
});

test('damage pulses are bounded, and reduced motion uses one fading tint instead of blinking',()=>{
  const race=fixture();race.damage(15,'肘击',false);
  assert.equal(healthFeedback(race,.01).tint,1);assert.equal(healthFeedback(race,.2).tint,0);assert.equal(healthFeedback(race,.34).tint,1);assert.equal(healthFeedback(race,DAMAGE_FLASH_DURATION).tint,0);
  const tints=[0,.08,.16,.24,.32,.4,.48].map(time=>healthFeedback(race,time,true).tint);
  assert.equal(tints[0],1);assert.equal(tints.at(-1),0);assert.ok(tints.every((value,index)=>index===0||value<tints[index-1]));
  const snapshot=JSON.stringify(race);for(let frame=0;frame<240;frame++)healthFeedback(race,frame/240);assert.equal(JSON.stringify(race),snapshot);
});
