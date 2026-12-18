'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Race,TRACKS,AIRSPACE_HALF_WIDTH,MIN_ALTITUDE,MAX_ALTITUDE,makeTraffic,movingHit}=require('../src/core.js');
const {capture,sample}=require('../src/motion.js');

function fixture(track='coast'){
  const race=new Race({track,seed:24});race.buildings=[];race.riders=[];race.police.down=Infinity;race.pickups=[];race.clouds=[];
  return race;
}

test('every basketball crosses both halves of the corridor and visits low and high airspace',()=>{
  for(const theme of TRACKS){
    const race=fixture(theme.id);
    for(const ball of race.traffic.filter(vehicle=>vehicle.type==='basketball')){
      const positions=[];
      for(let time=0;time<=120;time+=.25){
        const position=race.predictTraffic(ball,time);positions.push(position);
        assert.ok(Math.abs(position.x)*AIRSPACE_HALF_WIDTH+ball.radius<AIRSPACE_HALF_WIDTH);
        assert.ok(position.altitude-ball.radius>MIN_ALTITUDE);assert.ok(position.altitude+ball.radius<MAX_ALTITUDE);
        if(positions.length>1)assert.ok(position.distance<positions.at(-2).distance);
      }
      const sideways=positions.map(position=>position.x*AIRSPACE_HALF_WIDTH);const heights=positions.map(position=>position.altitude);
      assert.ok(Math.min(...sideways)<-60);assert.ok(Math.max(...sideways)>60);
      assert.ok(Math.min(...heights)<60);assert.ok(Math.max(...heights)>180);
    }
  }
});

test('basketballs change lateral and vertical direction and vary oncoming speed',()=>{
  const race=fixture();const ball=race.traffic.find(vehicle=>vehicle.type==='basketball');
  const velocities=[];
  for(let time=0;time<60;time+=.2){const before=race.predictTraffic(ball,time);const after=race.predictTraffic(ball,time+.2);velocities.push({sideways:(after.x-before.x)*AIRSPACE_HALF_WIDTH/.2,vertical:(after.altitude-before.altitude)/.2,forward:(before.distance-after.distance)/.2});}
  assert.ok(velocities.some(velocity=>velocity.sideways>10));assert.ok(velocities.some(velocity=>velocity.sideways<-10));
  assert.ok(velocities.some(velocity=>velocity.vertical>10));assert.ok(velocities.some(velocity=>velocity.vertical<-10));
  assert.ok(Math.max(...velocities.map(velocity=>velocity.forward))-Math.min(...velocities.map(velocity=>velocity.forward))>10);
  assert.ok(velocities.every(velocity=>velocity.forward>0));
});

test('NPC future predictions match real basketball movement at different update rates',()=>{
  for(const fps of [30,60,120,240]){
    const race=fixture();race.traffic=race.traffic.filter(vehicle=>vehicle.type==='basketball');
    const expected=race.traffic.map(ball=>race.predictTraffic(ball,8));
    for(let frame=0;frame<8*fps;frame++){race.time+=1/fps;race.updateTraffic(1/fps);}
    race.traffic.forEach((ball,index)=>{for(const field of ['distance','x','altitude'])assert.ok(Math.abs(ball[field]-expected[index][field])<1e-8,fps+' '+field);});
    const future=race.traffic.map(ball=>race.predictTraffic(ball,1.5));
    for(let frame=0;frame<1.5*fps;frame++){race.time+=1/fps;race.updateTraffic(1/fps);}
    race.traffic.forEach((ball,index)=>{for(const field of ['distance','x','altitude'])assert.ok(Math.abs(ball[field]-future[index][field])<1e-8);});
  }
});

test('seeded trajectories are repeatable, different for each ball, and do not alter other hazards',()=>{
  const race=fixture();assert.deepEqual(makeTraffic(TRACKS[0]),makeTraffic(TRACKS[0]));
  const balls=race.traffic.filter(vehicle=>vehicle.type==='basketball');
  assert.equal(new Set(balls.map(ball=>{const position=race.predictTraffic(ball,9);return position.x.toFixed(5)+':'+position.altitude.toFixed(5);})).size,balls.length);
  for(const vehicle of race.traffic.filter(vehicle=>vehicle.type!=='basketball')){
    const position=race.predictTraffic(vehicle,7);const sway=['airliner','rocket'].includes(vehicle.type)?1.8:vehicle.type==='hoop'?5:8;
    assert.equal(position.distance,vehicle.distance-vehicle.speed*7);
    assert.equal(position.x,vehicle.baseX+Math.sin(7*.55+vehicle.phase)*sway/AIRSPACE_HALF_WIDTH);
    assert.equal(position.altitude,vehicle.baseAltitude+Math.sin(7*.8+vehicle.phase)*3);
  }
});

test('countdown and pause freeze every movement axis, while display interpolation follows the actual ball',()=>{
  const race=fixture();race.traffic=race.traffic.filter(vehicle=>vehicle.type==='basketball');
  const start=race.traffic.map(ball=>({distance:ball.distance,x:ball.x,altitude:ball.altitude}));race.step(.05);
  race.traffic.forEach((ball,index)=>{for(const field of ['distance','x','altitude'])assert.equal(ball[field],start[index][field]);});
  race.state='running';const before=capture(race);race.step(1/60);const rendered=sample(race,before,.5);
  race.traffic.forEach((ball,index)=>{for(const field of ['distance','x','altitude'])assert.ok(Math.abs(rendered.traffic[index][field]-(start[index][field]+ball[field])/2)<1e-8);});
  const stopped=race.traffic.map(ball=>({distance:ball.distance,x:ball.x,altitude:ball.altitude}));race.pause();race.step(.05);
  race.traffic.forEach((ball,index)=>{for(const field of ['distance','x','altitude'])assert.equal(ball[field],stopped[index][field]);});
});

test('the moving visible ball collides at its new 3D position and still costs only 25 health',()=>{
  const race=fixture();race.state='running';const ball=race.traffic.find(vehicle=>vehicle.type==='basketball');
  const before=race.predictTraffic(ball,8);const after=race.predictTraffic(ball,8.05);
  const pilot={distance:(before.distance+after.distance)/2,x:(before.x+after.x)/2,altitude:(before.altitude+after.altitude)/2};
  assert.equal(movingHit(race.segments,ball,pilot,pilot,before,after),true);
  assert.equal(movingHit(race.segments,ball,{...pilot,altitude:pilot.altitude+20},{...pilot,altitude:pilot.altitude+20},before,after),false);
  assert.equal(race.trafficCollision(race,ball),true);assert.equal(race.health,75);assert.equal(race.respawnTimer,0);
  assert.equal(race.trafficCollision(race,ball),false);assert.equal(race.health,75);
});
