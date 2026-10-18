'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const RR=require('../src/core.js');
const RRTrack3D=require('../src/track3d.js');
const RRMotion=require('../src/motion.js');
const context={console,window:{},RR,RRTrack3D,RRMotion};
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname,'../vendor/three.min.js'),'utf8'),context);
vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/renderer3d.js'),'utf8'),context);
const THREE=context.THREE;
const Renderer=context.window.RRRenderer;
function fixture(){
  const race=new RR.Race({seed:24});race.state='running';race.riders=[];race.traffic=[];
  const renderer=Object.create(Renderer.prototype);
  renderer.lastRace=race;renderer.route=new RRTrack3D.Route(race.segments);renderer.cameraMode=0;
  renderer.camera=new THREE.PerspectiveCamera(61,16/9,.08,2100);
  renderer.cameraPosition=new THREE.Vector3();renderer.cameraTarget=new THREE.Vector3();
  renderer.sunlight=new THREE.Object3D();renderer.sunlight.target=new THREE.Object3D();
  renderer.sky=new THREE.Object3D();renderer.sun=new THREE.Object3D();renderer.boostLight={intensity:0};
  renderer.placeBike=()=>{};renderer.gpu={render(){}};
  return {renderer,race};
}
test('chase cameras keep the rider anchored during acceleration, corners and hills',()=>{
  for(const mode of [0,1]){
    const {renderer,race}=fixture();renderer.cameraMode=mode;let anchor;
    for(const distance of [0,10,140,510,1100,3200]){
      race.distance=distance;race.speed=distance%90;race.x=Math.sin(distance)*.6;
      renderer.render(race,false);renderer.camera.updateMatrixWorld();
      const pose=renderer.route.at(distance,race.x);
      const point=new THREE.Vector3(pose.x,pose.y+1.2,pose.z).project(renderer.camera);
      if(!anchor)anchor=point.clone();
      assert.ok(Math.abs(point.x-anchor.x)<1e-9);assert.ok(Math.abs(point.y-anchor.y)<1e-9);
    }
  }
});
test('boosting and crashes never shake or zoom the camera',()=>{
  const {renderer,race}=fixture();race.distance=100;renderer.render(race,false);
  const position=renderer.camera.position.clone();const rotation=renderer.camera.quaternion.clone();
  for(const time of [1,2,2.031,3.14]){
    race.totalTime=time;race.speed=100;race.boosting=true;race.crashTimer=1.5;renderer.render(race,false);
    assert.equal(renderer.camera.fov,61);assert.ok(renderer.camera.position.distanceTo(position)<1e-12);
    assert.ok(1-Math.abs(renderer.camera.quaternion.dot(rotation))<1e-12);
  }
  renderer.cameraMode=2;renderer.render(race,false);assert.equal(renderer.camera.fov,78);
});
test('bike body does not bob or flash and wheel angle follows distance',()=>{
  const {renderer,race}=fixture();renderer.demo=false;
  const model={root:new THREE.Group(),lean:new THREE.Group(),rider:new THREE.Group(),wheels:[new THREE.Group(),new THREE.Group()],arms:[new THREE.Group(),new THREE.Group()],legs:[new THREE.Group(),new THREE.Group()],flames:[],sirens:[]};
  race.distance=100;race.speed=80;race.invulnerable=2;
  Renderer.prototype.placeBike.call(renderer,model,race,race,true);const wheelAngle=model.wheels[0].rotation.x;
  for(const time of [1,1.07,2.4,10]){
    race.totalTime=time;race.speed=5;Renderer.prototype.placeBike.call(renderer,model,race,race,true);
    assert.equal(model.lean.position.y,0);assert.equal(model.lean.visible,true);assert.equal(model.wheels[0].rotation.x,wheelAngle);
  }
  race.distance+=.415;Renderer.prototype.placeBike.call(renderer,model,race,race,true);
  assert.ok(Math.abs(model.wheels[0].rotation.x-wheelAngle+1)<1e-10);
});
