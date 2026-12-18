'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Race,TRACKS,loopDelta,AIRSPACE_HALF_WIDTH}=require('../src/core.js');
function isolated(options={}){
  const {traffic=false,...settings}=options;const race=new Race({seed:24,...settings});if(!traffic)race.traffic=[];race.state='running';race.distance=-1000;race.altitude=240;race.police.down=Infinity;
  return race;
}
function tick(race,seconds,input={}){for(let frame=0;frame<seconds*60;frame++)race.step(1/60,input);}
test('AI navigation completes every curved circuit without building collisions when not fighting',()=>{
  const scenarios=[...TRACKS.map(theme=>({track:theme.id,difficulty:'normal',seed:24})),{track:'coast',difficulty:'easy',seed:7},{track:'coast',difficulty:'hard',seed:99}];
  for(const scenario of scenarios){
    const race=isolated({...scenario,traffic:true});const label=scenario.track+' '+scenario.difficulty;
    race.riders.forEach(aircraft=>{aircraft.cooldown=Infinity;});
    for(let frame=0;frame<70000&&!race.riders.every(aircraft=>aircraft.finished);frame++){
      const previous=race.riders.map(aircraft=>({...aircraft}));race.step(1/60);
      for(const [index,aircraft] of race.riders.entries()){
        assert.ok(Math.abs(aircraft.altitude-previous[index].altitude)<=15/60+1e-8);
        assert.ok(Math.abs(aircraft.x-previous[index].x)<=8/AIRSPACE_HALF_WIDTH/60+1e-8);
        if(frame%60===0)for(const building of race.buildings){
          if(Math.abs(loopDelta(building.distance-aircraft.distance,race.length))>building.depth/2+15)continue;
          assert.equal(race.buildingHit(building,aircraft,aircraft),null,label+' pilot '+index+' intersects a building');
        }
      }
    }
    for(const aircraft of race.riders){assert.equal(aircraft.finished,true,label+' pilot '+aircraft.id+' must not stall');assert.ok((aircraft.avoidCount||0)<5,label+' requires predictive avoidance, not repeated emergency stops');}
  }
});

test('a complete NPC race remains finishable with mutual elbows, knockback and respawns enabled',()=>{
  const race=isolated({traffic:true});let exchangedDamage=false;
  Object.assign(race.riders[0],{distance:0,x:0,altitude:58,speed:50,targetSpeed:60,cooldown:0});
  Object.assign(race.riders[1],{distance:1,x:5/AIRSPACE_HALF_WIDTH,altitude:58,speed:50,targetSpeed:60,cooldown:0});
  for(let frame=0;frame<70000&&!race.riders.every(aircraft=>aircraft.finished);frame++){
    race.step(1/60);
    exchangedDamage=exchangedDamage||race.riders[0].health<100||race.riders[1].health<100;
    for(const aircraft of race.riders){assert.ok(Number.isFinite(aircraft.distance));assert.ok(aircraft.health>=0&&aircraft.health<=100);}
  }
  assert.equal(exchangedDamage,true);assert.ok(race.riders.every(aircraft=>aircraft.finished));
});
test('opponents ahead continue racing instead of waiting for a hovering player',()=>{
  const race=isolated();race.distance=0;race.buildings=[];race.riders=race.riders.slice(0,1);tick(race,8);
  assert.ok(race.riders[0].distance>250);assert.ok(race.riders[0].speed>40);
});
test('AI brakes, slides clear and climbs rather than teleporting or sticking to a wide wall',()=>{
  const race=isolated();const aircraft=race.riders[0];race.riders=[aircraft];
  Object.assign(aircraft,{distance:-100,x:0,altitude:58,speed:60,targetSpeed:60});
  race.buildings=[{id:1,type:'building',x:0,distance:45,width:100,depth:25,bottom:0,height:100}];
  let climbed=false;let slowed=false;
  for(let frame=0;frame<1200;frame++){
    const previous=aircraft.altitude;race.step(1/60);assert.ok(Math.abs(aircraft.altitude-previous)<=15/60+1e-8);
    climbed=climbed||aircraft.altitude>104;slowed=slowed||aircraft.speed<15;
    assert.equal(race.buildingHit(race.buildings[0],aircraft,aircraft),null);
  }
  assert.ok(climbed&&slowed);assert.ok(aircraft.distance>150);
});
test('a faster AI chooses a passing lane instead of flying through a slower pilot',()=>{
  const race=isolated();race.buildings=[];race.riders=race.riders.slice(0,2);
  const [follower,leader]=race.riders;
  Object.assign(follower,{distance:0,x:0,altitude:58,speed:55,targetSpeed:62});
  Object.assign(leader,{distance:16,x:0,altitude:58,speed:30,targetSpeed:30});
  let passed=false;
  for(let frame=0;frame<600;frame++){
    race.step(1/60);const gap=leader.distance-follower.distance;
    if(Math.abs(gap)<3)assert.ok(Math.abs(leader.x-follower.x)*AIRSPACE_HALF_WIDTH>2.4||Math.abs(leader.altitude-follower.altitude)>3);
    passed=passed||gap<0;
  }
  assert.ok(passed);assert.ok(follower.distance>leader.distance+80);
});
test('AI synchronizes speed for elbow contact without advance attack warnings',()=>{
  const race=isolated({difficulty:'hard'});race.distance=0;race.altitude=58;race.speed=50;race.health=race.maxHealth=10000;race.buildings=[];race.riders=race.riders.slice(0,1);
  Object.assign(race.riders[0],{distance:-8,x:.6,altitude:58,speed:50,targetSpeed:65,cooldown:0});
  let warned=false;let hit=false;
  for(let frame=0;frame<1200&&!hit;frame++){
    race.step(1/60,{accelerate:true});
    for(const event of race.drainEvents()){if(event.type==='warning')warned=true;if(event.type==='hurt')hit=true;assert.notEqual(event.type,'crash');}
  }
  assert.equal(warned,false);assert.ok(hit);assert.ok(race.health<10000);
});
test('NPC reaction waits for visible animation instead of dodging before the first impact',()=>{
  const race=isolated({difficulty:'hard'});race.distance=0;race.altitude=58;race.buildings=[];race.riders=race.riders.slice(0,1);race.random=()=>0;
  const aircraft=race.riders[0];Object.assign(aircraft,{distance:0,x:2.88/AIRSPACE_HALF_WIDTH,altitude:58,speed:0,targetSpeed:0,cooldown:100});
  race.attack(1);race.step(1/60);assert.equal(aircraft.evadeUntil,undefined);tick(race,.28);
  assert.equal(race.hits,1);assert.equal(aircraft.health,85);assert.equal(aircraft.evadeUntil,undefined);
  tick(race,.25);assert.ok(aircraft.evadeUntil>race.time);assert.ok(aircraft.x>4.5/AIRSPACE_HALF_WIDTH);assert.ok(aircraft.altitude>58);
});

test('AI brakes before a sharp corner and accelerates again on the exit straight',()=>{
  for(const track of TRACKS){
    const race=isolated({track:track.id});race.buildings=[];race.riders=race.riders.slice(0,1);
    const aircraft=race.riders[0];const turn=race.corners[0];Object.assign(aircraft,{distance:turn.entry-180,speed:65,targetSpeed:65,x:0,altitude:58});
    let entrySpeed=Infinity;let slowest=Infinity;let exitSpeed=0;
    for(let frame=0;frame<1800&&aircraft.distance<turn.exit+180;frame++){
      const previous=aircraft.speed;race.step(1/60);assert.ok(Math.abs(aircraft.speed-previous)<=32/60+1e-8);
      if(aircraft.distance<turn.entry&&aircraft.distance>turn.entry-10)entrySpeed=Math.min(entrySpeed,aircraft.speed);
      if(aircraft.distance>=turn.entry&&aircraft.distance<=turn.exit)slowest=Math.min(slowest,aircraft.speed);
      if(aircraft.distance>turn.exit+20)exitSpeed=Math.max(exitSpeed,aircraft.speed);
    }
    assert.ok(entrySpeed<55);assert.ok(slowest<48);assert.ok(exitSpeed>45);assert.ok(aircraft.distance>turn.exit+150);
  }
});
