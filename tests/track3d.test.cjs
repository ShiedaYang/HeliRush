'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Race,TRACKS,makeTrack,obstacleHit,makeCorners,loopDelta,AIRSPACE_HALF_WIDTH}=require('../src/core.js');
const {Route,HALF_WIDTH}=require('../src/track3d.js');
test('3D flight coordinates preserve lateral collision distances in every city',()=>{
  for(const theme of TRACKS){
    const route=new Route(makeTrack(theme));
    for(const distance of [0,100,1000,4500,6500]){
      const center=route.at(distance);
      const right=route.at(distance,1);
      const left=route.at(distance,-1);
      assert.ok(Math.abs(Math.hypot(right.x-center.x,right.z-center.z)-HALF_WIDTH)<1e-8);
      assert.ok(Math.abs(Math.hypot(right.x-left.x,right.z-left.z)-2*HALF_WIDTH)<1e-8);
      assert.equal(center.y,right.y);
      assert.ok(Math.abs((right.x-center.x)*center.forwardX+(right.z-center.z)*center.forwardZ)<1e-8);
      assert.ok(Number.isFinite(center.pitch));
    }
  }
});
test('every city is a closed, arc-length sampled circuit with both left and right curves',()=>{
  for(const theme of TRACKS){
    const nodes=makeTrack(theme);const route=new Route(nodes);let length=0;
    for(let index=1;index<nodes.length;index++)length+=Math.hypot(nodes[index].x-nodes[index-1].x,nodes[index].z-nodes[index-1].z);
    assert.ok(Math.abs(length-theme.length)<.3);assert.ok(nodes.some(node=>node.curve<-.0005));assert.ok(nodes.some(node=>node.curve>.0005));
    for(const lateral of [-1,0,1]){
      const start=route.at(0,lateral);const end=route.at(theme.length,lateral);
      assert.ok(Math.hypot(start.x-end.x,start.z-end.z)<1e-9);assert.ok(Math.abs(start.forwardX-end.forwardX)<1e-9);assert.ok(Math.abs(start.forwardZ-end.forwardZ)<1e-9);
      const before=route.at(-.001,lateral);const after=route.at(.001,lateral);assert.ok(Math.hypot(before.x-after.x,before.z-after.z)<.003);
    }
    for(let distance=0;distance<theme.length;distance+=10){const pose=route.at(distance);const next=route.at(distance+1);assert.equal(pose.y,0);assert.ok(Math.abs(Math.hypot(next.x-pose.x,next.z-pose.z)-1)<.002);}
  }
});
test('3D flight coordinates remain continuous across segment boundaries',()=>{
  const route=new Route(makeTrack(TRACKS[1]));
  for(let index=1;index<route.nodes.length-1;index+=13){
    const distance=route.nodes[index].distance;
    const before=route.at(distance-.0001);
    const after=route.at(distance+.0001);
    assert.ok(Math.hypot(after.x-before.x,after.y-before.y,after.z-before.z)<.001);
    assert.ok(Math.abs(after.heading-before.heading)<.001);
  }
});

test('oriented building collision agrees with curved world geometry, including the lap seam',()=>{
  for(const theme of TRACKS){
    const nodes=makeTrack(theme);
    for(const distance of [0,theme.length*.25,theme.length*.6,theme.length-2]){
      const building={x:0,distance,width:12,depth:20,bottom:0,height:100};
      assert.notEqual(obstacleHit(building,{distance:distance-30,x:0,altitude:58},{distance:distance+30,x:0,altitude:58},3.4,nodes),null);
      for(let offset=-30;offset<30;offset+=2)assert.equal(obstacleHit(building,{distance:distance+offset,x:1,altitude:58},{distance:distance+offset+2,x:1,altitude:58},3.4,nodes),null);
      assert.equal(obstacleHit(building,{distance:distance-30,x:0,altitude:120},{distance:distance+30,x:0,altitude:120},3.4,nodes),null);
    }
  }
});

test('F1-inspired layouts retain long straights, sharp ninety-degree turns, chicanes and hairpins',()=>{
  for(const theme of TRACKS){
    const nodes=makeTrack(theme);const corners=makeCorners(nodes);const step=theme.length/(nodes.length-1);
    let straight=0;let longest=0;
    for(const node of nodes){straight=Math.abs(node.curve)<.0001?straight+step:0;longest=Math.max(longest,straight);}
    assert.ok(longest>350,theme.id+' needs a real straight');assert.ok(nodes.filter(node=>Math.abs(node.curve)<.0001).length>nodes.length*.5);
    assert.ok(Math.max(...nodes.map(node=>Math.abs(node.curve)))>.0045,theme.id+' must not be rounded into an oval');
    assert.ok(corners.some(corner=>corner.type==='发卡弯'&&corner.angle>Math.PI*.8));assert.ok(corners.some(corner=>corner.type==='急S弯'));
    assert.ok(corners.filter(corner=>corner.angle>Math.PI*.4).length>=5);assert.ok(corners.every(corner=>corner.speed<180));
  }
});

test('city blocks never intrude into the centerline, even where two hairpin legs are close',()=>{
  for(const theme of TRACKS){
    const race=new Race({track:theme.id,seed:24});assert.equal(new Set(race.buildings.map(building=>building.id)).size,race.buildings.length);
    for(let index=0;index<race.segments.length-1;index+=4){
      const entity={distance:race.segments[index].distance,x:0,altitude:40};
      for(const building of race.nearbyBuildings(entity))if(Math.abs(building.x)>1)assert.equal(race.buildingHit(building,entity,entity),null,theme.id+' side tower blocks the flight line');
    }
  }
});

test('world-space collision lookup includes buildings belonging to the other leg of a hairpin',()=>{
  const race=new Race({seed:24});let pair;
  for(let first=0;first<race.segments.length&&!pair;first+=10)for(let second=first+10;second<race.segments.length;second+=10){
    const player=race.segments[first];const remote=race.segments[second];
    if(Math.abs(loopDelta(player.distance-remote.distance,race.length))<220)continue;
    const horizontal=player.x-remote.x;const depth=player.z-remote.z;
    if(Math.hypot(horizontal,depth)>800||Math.cos(player.heading-remote.heading)>-.9)continue;
    if(Math.abs(horizontal*Math.sin(remote.heading)-depth*Math.cos(remote.heading))>5)continue;
    pair={player,remote,x:(horizontal*Math.cos(remote.heading)+depth*Math.sin(remote.heading))/AIRSPACE_HALF_WIDTH};break;
  }
  assert.ok(pair,'layout needs parallel hairpin legs');
  const building={x:pair.x,distance:pair.remote.distance,width:14,depth:20,bottom:0,height:100};race.buildings=[building];
  const entity={distance:pair.player.distance,x:0,altitude:58};
  assert.ok(race.nearbyBuildings(entity).includes(building));assert.notEqual(race.buildingHit(building,entity,entity),null);
});
