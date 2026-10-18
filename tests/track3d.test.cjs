'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {TRACKS,makeTrack,segmentAt,PLAYER_DEPTH}=require('../src/core.js');
const {Route,HALF_WIDTH,OFFSET,STEP}=require('../src/track3d.js');
test('3D lane placement preserves gameplay collision distances on every track',()=>{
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
test('3D elevation and simulation sample the same track segment',()=>{
  const segments=makeTrack(TRACKS[0]);
  const route=new Route(segments);
  for(const index of [25,125,500,900]){
    const distance=index*STEP-OFFSET;
    const pose=route.at(distance);
    const segment=segmentAt(segments,distance*6+PLAYER_DEPTH);
    assert.ok(Math.abs(pose.y-segment.y*.014)<1e-7);
  }
});
test('3D route remains continuous across segment boundaries',()=>{
  const route=new Route(makeTrack(TRACKS[1]));
  for(let index=30;index<1200;index+=13){
    const distance=index*STEP-OFFSET;
    const before=route.at(distance-.0001);
    const after=route.at(distance+.0001);
    assert.ok(Math.hypot(after.x-before.x,after.y-before.y,after.z-before.z)<.001);
    assert.ok(Math.abs(after.heading-before.heading)<.001);
  }
});
