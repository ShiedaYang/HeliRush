'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Race,TRACKS,defaultSave,normalizeSave,buyUpgrade,applyResult,segmentAt,PLAYER_DEPTH,clamp}=require('../src/core.js');
function running(options={}){const race=new Race({seed:24,...options});race.state='running';race.traffic=[];race.riders.forEach(rider=>{rider.distance=-1000;rider.targetSpeed=0;});race.police.distance=-2000;return race;}
function tick(race,seconds,input={}){for(let frame=0;frame<seconds*60;frame++)race.step(1/60,input);}
test('countdown and pause never move the player or advance race time',()=>{const race=new Race({seed:1});tick(race,2,{accelerate:true});assert.equal(race.distance,0);assert.equal(race.time,0);race.pause();const countdown=race.countdown;tick(race,2,{accelerate:true});assert.equal(race.countdown,countdown);race.resume();tick(race,2);assert.equal(race.state,'running');});
test('acceleration, brake, boost consumption and recharge',()=>{const race=running();tick(race,5,{accelerate:true});assert.ok(race.speed>60);const amount=race.nitro;tick(race,1,{accelerate:true,boost:true});assert.ok(race.nitro<amount);assert.ok(race.speed>race.maxSpeed);tick(race,1,{brake:true});assert.ok(race.speed<55);const empty=race.nitro;tick(race,1);assert.ok(race.nitro>empty);});
test('attacks respect side, range and cooldown and award knockouts',()=>{const race=running();const target=race.riders[0];target.distance=0;target.x=.4;race.attack(-1,'kick');assert.equal(target.health,100);race.cooldown=0;race.attack(1,'kick');assert.equal(target.health,51);assert.equal(race.attack(1,'kick'),false);race.cooldown=0;race.attack(1,'kick');race.cooldown=0;target.x=.4;race.attack(1,'punch');assert.equal(race.knockouts,1);assert.ok(target.down>0);});
test('traffic collision has recovery and temporary damage immunity',()=>{const race=running();race.speed=65;race.traffic=[{distance:1,x:0,speed:0,type:'car',hitCooldown:0}];race.step(1/60,{accelerate:true});assert.equal(race.crashes,1);assert.ok(race.crashTimer>0);const health=race.health;race.damage(25,'repeat',true);assert.equal(race.health,health);tick(race,3);assert.equal(race.crashTimer,0);assert.ok(race.health>0);});
test('durability loss and police arrest end the race',()=>{const race=running();race.damage(1000,'wreck',true);assert.equal(race.result.reason,'wrecked');const chase=running();chase.police.distance=0;chase.police.x=.7;tick(chase,3.2);assert.equal(chase.result.reason,'busted');});
test('finish settles a career reward exactly once',()=>{const race=running({career:true});race.distance=race.length-.1;race.speed=60;race.step(1/60,{accelerate:true});assert.equal(race.result.reason,'finished');assert.equal(race.result.position,1);const save=defaultSave();assert.equal(applyResult(save,race),true);assert.equal(save.stage,1);assert.equal(save.wins,1);const cash=save.cash;assert.equal(applyResult(save,race),false);assert.equal(save.cash,cash);assert.ok(save.records['coast:normal']>0);});
test('a fourth place finish does not advance career',()=>{const race=running({career:true});race.riders.slice(0,3).forEach(rider=>{rider.finished=true;});race.finish('finished');const save=defaultSave();applyResult(save,race);assert.equal(save.stage,0);assert.equal(race.result.qualified,false);});
test('garage cannot overspend, upgrade beyond cap or buy an unknown part',()=>{const save=defaultSave();assert.equal(buyUpgrade(save,'engine'),false);save.cash=5000;assert.equal(buyUpgrade(save,'engine'),true);assert.equal(save.cash,4500);buyUpgrade(save,'engine');buyUpgrade(save,'engine');assert.equal(save.upgrades.engine,3);assert.equal(buyUpgrade(save,'engine'),false);assert.equal(buyUpgrade(save,'unknown'),false);});
test('corrupt saves are sanitized and incompatible versions reset',()=>{assert.deepEqual(normalizeSave({version:9,cash:999}),defaultSave());const save=normalizeSave({version:1,cash:-4,stage:99,upgrades:{engine:Infinity,armor:20},records:{'coast:normal':-5},sound:false});assert.equal(save.cash,0);assert.equal(save.stage,6);assert.equal(save.upgrades.armor,3);assert.equal(save.upgrades.engine,0);assert.deepEqual(save.records,{});assert.equal(save.sound,false);});
test('all tracks simulate deterministically without invalid numerical state',()=>{for(const track of TRACKS){const first=new Race({track:track.id,seed:29});const second=new Race({track:track.id,seed:29});for(let frame=0;frame<1800;frame++){const input={accelerate:true,boost:frame%300<60,right:frame%500<40};first.step(1/60,input);second.step(1/60,input);}assert.equal(first.distance,second.distance);assert.ok(Number.isFinite(first.x));assert.ok(Number.isFinite(first.speed));assert.ok(first.health>=0);assert.ok(first.nitro>=0);}});
test('all six career stages can be completed through ordinary driving input',()=>{
  const save=defaultSave();save.upgrades={engine:3,armor:3,nitro:3,grip:3};
  for(let stage=0;stage<6;stage++){
    const race=new Race({track:TRACKS[stage%3].id,career:true,stage,upgrades:save.upgrades,difficulty:'easy',seed:24});
    for(let frame=0;frame<18000&&!race.result;frame++){
      let desiredX=.02;
      const threat=race.traffic.find(car=>car.distance-race.distance>-12&&car.distance-race.distance<95&&Math.abs(car.x)<.4);
      if(threat)desiredX=threat.x>0?-.65:.65;
      const curve=segmentAt(race.segments,race.distance*6+PLAYER_DEPTH).curve;
      const compensation=curve*(race.speed/race.maxSpeed)**2*(.37-race.upgrades.grip*.045)/(1.05+race.upgrades.grip*.105);
      race.step(1/60,{accelerate:true,boost:true,steer:clamp((desiredX-race.x)*4+compensation,-1,1),kickLeft:frame%120<60,kickRight:frame%120>=60});
    }
    assert.ok(race.result,'stage '+stage+' must reach an ending');
    assert.equal(race.result.reason,'finished','stage '+stage+' must be survivable');
    assert.equal(race.result.qualified,true,'stage '+stage+' must be winnable');
    applyResult(save,race);
    assert.equal(save.stage,stage+1);
  }
  assert.equal(save.stage,6);
});
