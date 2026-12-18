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
  renderer.placeAircraft=()=>{};renderer.gpu={render(){}};
  return {renderer,race};
}
test('chase cameras keep the helicopter anchored during thrust, strafing and ascent',()=>{
  for(const mode of [0,1]){
    const {renderer,race}=fixture();renderer.cameraMode=mode;let anchor;
    for(const distance of [0,10,140,510,1100,3200]){
      race.distance=distance;race.speed=distance%90;race.x=Math.sin(distance)*.6;race.altitude=58+distance%120;
      renderer.render(race,false);renderer.camera.updateMatrixWorld();
      const pose=renderer.route.at(distance,race.x);
      const point=new THREE.Vector3(pose.x,race.altitude+.5,pose.z).project(renderer.camera);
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
    assert.equal(renderer.camera.fov,62);assert.ok(renderer.camera.position.distanceTo(position)<1e-12);
    assert.ok(1-Math.abs(renderer.camera.quaternion.dot(rotation))<1e-12);
  }
  renderer.cameraMode=2;renderer.render(race,false);assert.equal(renderer.camera.fov,74);
});

test('curves cannot rotate any flight camera, while A and D yaw rotate it with the airframe',()=>{
  for(const mode of [0,1,2]){
    const {renderer,race}=fixture();renderer.cameraMode=mode;race.buildings=[];race.police.down=Infinity;
    race.distance=race.corners[0].entry-20;race.speed=30;renderer.render(race,false);const rotation=renderer.camera.quaternion.clone();
    for(let frame=0;frame<120;frame++)race.step(1/60,{accelerate:true});renderer.render(race,false);
    assert.ok(1-Math.abs(renderer.camera.quaternion.dot(rotation))<1e-12,'a bend must not turn the camera');
    for(let frame=0;frame<30;frame++)race.step(1/60,{brake:true,right:true});renderer.render(race,false);
    assert.ok(1-Math.abs(renderer.camera.quaternion.dot(rotation))>.02,'manual yaw must turn the camera');
    const pose=RR.aircraftPose(race.segments,race);renderer.camera.updateMatrixWorld();
    const view=renderer.camera.getWorldDirection(new THREE.Vector3());const horizontal=Math.hypot(view.x,view.z);
    if(mode!==1)assert.ok(Math.abs(view.x/horizontal-pose.forwardX)<1e-12);
  }
});
test('airframe does not bob or disappear and rotor phase is independent of forward speed',()=>{
  const {renderer,race}=fixture();renderer.demo=false;
  const model={root:new THREE.Group(),body:new THREE.Group(),rotor:new THREE.Group(),tailRotor:new THREE.Group(),flames:[],sirens:[]};
  race.distance=100;race.speed=80;race.invulnerable=2;race.totalTime=1;
  Renderer.prototype.placeAircraft.call(renderer,model,race,race,true);const phase=model.rotor.rotation.y;
  for(const speed of [0,5,90]){
    race.speed=speed;Renderer.prototype.placeAircraft.call(renderer,model,race,race,true);
    assert.equal(model.body.position.y,0);assert.equal(model.body.visible,true);assert.equal(model.rotor.rotation.y,phase);
  }
  race.totalTime+=.01;Renderer.prototype.placeAircraft.call(renderer,model,race,race,true);
  assert.ok(Math.abs(model.rotor.rotation.y-phase-.18)<1e-10);
});

function aircraftFixture(){
  const {renderer,race}=fixture();renderer.geometryCache=new Map();renderer.materialCache=new Map();
  renderer.worldGeometries=[];renderer.worldMaterials=[];renderer.textTexture=()=>new THREE.Texture();
  renderer.roadTexture=()=>new THREE.Texture();renderer.ceilingTexture=()=>new THREE.Texture();
  renderer.jerseyTexture=(uniform,back)=>{const texture=new THREE.Texture();texture.userData={team:uniform.team,number:uniform.number,label:back?uniform.surname:uniform.team,back};return texture;};
  const model=renderer.helicopter('#d9ff43',false,true);return {renderer,race,model};
}

test('guidance is attached to facades with no flight rails, gates or floating arrows',()=>{
  const {renderer,race}=aircraftFixture();renderer.world=new THREE.Group();renderer.windowTexture=()=>new THREE.Texture();renderer.buildCity(race);
  assert.equal(renderer.world.children.filter(object=>object.name==='flight-boundary').length,0);assert.equal(renderer.world.getObjectByName('flight-direction-arrows'),undefined);
  const panels=renderer.world.children.filter(object=>object.name==='facade-wayfinding');assert.ok(panels.length>=2);assert.ok(panels.reduce((total,mesh)=>total+mesh.count,0)>500);
  for(const panel of panels){const matrix=new THREE.Matrix4();panel.getMatrixAt(0,matrix);const scale=new THREE.Vector3();matrix.decompose(new THREE.Vector3(),new THREE.Quaternion(),scale);assert.ok(scale.z<.2,'wayfinding is a thin facade decal');}
});

test('all seven hazards have distinct complete 3D models facing oncoming traffic',()=>{
  const {renderer,race}=aircraftFixture();
  for(const type of ['basketball','hoop','airliner','flyingCar','ufo','bird','rocket']){
    const model=renderer.trafficModel({type});assert.equal(model.name,'hazard-'+type);assert.ok(model.children.length>=4);
    renderer.placeTraffic(model,{type,distance:60,x:0,altitude:80},race);assert.equal(model.visible,true);assert.ok(Math.abs(model.rotation.y+Math.PI)<1e-8);
    let meshes=0;model.traverse(object=>{if(object.isMesh){assert.ok(object.geometry&&object.material);meshes++;}});assert.ok(meshes>=4);
  }
});

test('the ground is the lower flight limit and clouds and ceiling fog obscure the view without moving the camera',()=>{
  const {renderer,race}=aircraftFixture();renderer.world=new THREE.Group();renderer.windowTexture=()=>new THREE.Texture();renderer.cloudTexture=()=>new THREE.Texture();renderer.scene=new THREE.Scene();renderer.scene.fog=new THREE.Fog('#cddae2',350,1500);renderer.buildCity(race);renderer.buildWeather(race);
  const ground=renderer.world.getObjectByName('race-ground');assert.equal(ground.position.y+ground.scale.y/2,RR.GROUND_ALTITUDE);assert.ok(renderer.world.getObjectByName('ceiling-fog-bank'));
  const cloud=race.clouds[0];race.distance=cloud.distance;race.x=cloud.x;race.altitude=cloud.altitude;renderer.render(race,false);assert.ok(renderer.weatherVeil.material.uniforms.opacity.value>.7);assert.ok(renderer.scene.fog.far<150);
  race.distance=cloud.distance+180;race.altitude=58;renderer.render(race,false);assert.equal(renderer.weatherVeil.material.uniforms.opacity.value,0);assert.equal(renderer.scene.fog.far,1500);
  race.altitude=RR.MAX_ALTITUDE;renderer.render(race,false);assert.equal(renderer.weatherVeil.material.uniforms.opacity.value,1);assert.equal(renderer.scene.fog.far,5);
});

test('medical and sprint supplies have visible distinct models and disappear while refreshing',()=>{
  const {renderer,race}=aircraftFixture();
  for(const type of ['health','nitro']){const pack={type,distance:40,x:0,altitude:58,cooldown:0};const model=renderer.pickupModel(pack);assert.equal(model.name,'pickup-'+type);assert.ok(model.children.length>=5);renderer.placePickup(model,pack,race);assert.equal(model.visible,true);pack.cooldown=5;renderer.placePickup(model,pack,race);assert.equal(model.visible,false);}
});

test('consumed supplies stay hidden and reuse their model at the newly generated collision position',()=>{
  const {renderer,race}=aircraftFixture();race.buildings=[];race.health=50;race.distance=40;
  const pack={id:0,type:'health',distance:40,x:0,altitude:58,radius:3.5,cooldown:0};race.pickups=[pack];const model=renderer.pickupModel(pack);
  renderer.placePickup(model,pack,race);const original=model.position.clone();race.collectPickups(race);renderer.placePickup(model,pack,race);assert.equal(model.visible,false);
  const follower={...new RR.Race({seed:24}).riders[0],distance:100};race.riders=[follower];race.distance=600;race.time=4.99;race.updatePickups();renderer.placePickup(model,pack,race);assert.equal(model.visible,false);
  race.time=5;race.updatePickups();race.distance=pack.distance-40;renderer.placePickup(model,pack,race);assert.equal(model.visible,true);
  const pose=renderer.route.at(pack.distance,pack.x);assert.ok(Math.hypot(model.position.x-pose.x,model.position.y-pack.altitude,model.position.z-pose.z)<1e-8);assert.ok(model.position.distanceTo(original)>20);
});

test('pickup collection rings match physics and explicitly distinguish full resources from usable packs',()=>{
  const {renderer,race}=aircraftFixture();race.nitro=race.maxNitro;
  for(const type of ['health','nitro']){
    const pack={type,distance:40,x:0,altitude:58,cooldown:0};const model=renderer.pickupModel(pack);
    const ring=model.getObjectByName('pickup-collection-ring');assert.equal(ring.scale.x,RR.PICKUP_RADIUS);assert.equal(ring.scale.y,RR.PICKUP_RADIUS);
    renderer.placePickup(model,pack,race);assert.equal(model.userData.label.material.map,model.userData.labels[1]);assert.equal(ring.material.opacity,.18);
    race.health=40;race.nitro=20;renderer.placePickup(model,pack,race);assert.equal(model.userData.label.material.map,model.userData.labels[0]);assert.equal(ring.material.opacity,.65);
    race.health=race.maxHealth;race.nitro=race.maxNitro;
  }
});

test('the upper boundary is unlettered cloud cover and visibility fades monotonically to complete fog',()=>{
  const {renderer,race}=aircraftFixture();const signs=[];renderer.textTexture=text=>{signs.push(text);return new THREE.Texture();};renderer.world=new THREE.Group();renderer.windowTexture=()=>new THREE.Texture();renderer.cloudTexture=()=>new THREE.Texture();renderer.scene=new THREE.Scene();renderer.scene.fog=new THREE.Fog('#cddae2',350,1500);
  renderer.buildCity(race);renderer.buildWeather(race);race.clouds=[];renderer.cloudModels=[];
  assert.equal(renderer.world.getObjectByName('ceiling-height-paint'),undefined);assert.ok(renderer.world.getObjectByName('cloud-ceiling-canopy'));
  assert.equal(signs.some(text=>text.includes('MAX ALT')||text.includes('CEILING')),false);
  let opacity=-1;let visibility=Infinity;
  for(const altitude of [180,190,200,210,220,230,235,240]){
    race.altitude=altitude;renderer.render(race,false);const next=renderer.weatherVeil.material.uniforms.opacity.value;
    assert.ok(next>=opacity);assert.ok(renderer.scene.fog.far<=visibility);opacity=next;visibility=renderer.scene.fog.far;
  }
  assert.equal(opacity,1);assert.equal(renderer.weatherVeil.renderOrder,100);assert.equal(renderer.weatherVeil.material.depthTest,false);
});

test('painted road and cloud ceiling follow the complete closed circuit and preserve flight limits',()=>{
  const {renderer,race}=aircraftFixture();renderer.world=new THREE.Group();renderer.windowTexture=()=>new THREE.Texture();renderer.cloudTexture=()=>new THREE.Texture();
  renderer.buildCity(race);renderer.buildWeather(race);
  for(const [name,width,altitude] of [['city-main-road',128,RR.GROUND_ALTITUDE+.09],['city-road-buffer',256,RR.GROUND_ALTITUDE+.04],['cloud-ceiling-canopy',320,RR.MAX_ALTITUDE+9]]){
    const surface=renderer.world.getObjectByName(name);assert.ok(surface.material.map);assert.equal(surface.userData.width,width);
    const positions=surface.geometry.getAttribute('position');const coordinates=surface.geometry.getAttribute('uv');const count=positions.count;
    for(let index=0;index<count;index++)assert.ok(Math.abs(positions.getY(index)-altitude)<.0001);
    for(const side of [0,1]){assert.ok(Math.abs(positions.getX(side)-positions.getX(count-2+side))<.0001);assert.ok(Math.abs(positions.getZ(side)-positions.getZ(count-2+side))<.0001);}
    assert.ok(coordinates.getY(count-1)>40);assert.ok(surface.geometry.index.count>6000);
  }
  assert.equal(race.buildings.some(building=>building.type==='bridge'),false);assert.equal(RR.MIN_ALTITUDE,8);assert.equal(RR.MAX_ALTITUDE,240);
});

test('asphalt, lane markings, cloud canopy and sky are procedurally textured rather than plain surfaces',()=>{
  const {renderer,race}=aircraftFixture();const labels=[];let paintOperations=0;let gradients=0;
  const drawing={fillRect(){paintOperations++;},beginPath(){},moveTo(){},lineTo(){},stroke(){},save(){},restore(){},translate(){},scale(){},fillText(text){labels.push(text);},createRadialGradient(){gradients++;return {addColorStop(){}};},createLinearGradient(){gradients++;return {addColorStop(){}};}};
  context.document={createElement:()=>({getContext:()=>drawing})};renderer.gpu.capabilities={getMaxAnisotropy:()=>8};renderer.worldTextures=[];
  try{
    for(const buffer of [true,false]){const texture=Renderer.prototype.roadTexture.call(renderer,false,buffer);assert.equal(texture.wrapT,THREE.RepeatWrapping);assert.equal(texture.anisotropy,8);}
    const ceiling=Renderer.prototype.ceilingTexture.call(renderer,false);assert.equal(ceiling.wrapT,THREE.RepeatWrapping);assert.equal(labels.length,0);
    const sky=renderer.skyTexture(race.theme);assert.equal(sky.image.width,2048);assert.equal(sky.image.height,1024);
    renderer.skyTexture(RR.TRACKS[2]);assert.ok(gradients>400);assert.ok(paintOperations>28000);assert.equal(renderer.worldTextures.length,5);
  }finally{delete context.document;}
});

test('open cabin contains a seated pilot and has no side panels or wing weapons',()=>{
  const {model}=aircraftFixture();assert.equal(model.pilot.root.parent,model.body);assert.equal(model.pilot.arms.length,2);
  assert.ok(model.body.getObjectByName('cabin-floor'));assert.ok(model.body.getObjectByName('cabin-roof'));
  model.root.updateMatrixWorld(true);
  const raycaster=new THREE.Raycaster();
  for(const side of [-1,1]){
    raycaster.set(new THREE.Vector3(side*3,.6,0),new THREE.Vector3(-side,0,0));
    const hits=raycaster.intersectObject(model.root,true);assert.ok(hits.length>0);
    assert.ok(hits[0].object.parent===model.pilot.torso,'side opening must expose the pilot');
  }
  const attachments=model.body.children.filter(object=>object.isMesh&&Math.abs(object.position.x)>1);
  assert.equal(attachments.length,0);assert.equal(model.flashes,undefined);
});

test('left and right elbows extend outside the cabin, fold back, and do not move the airframe',()=>{
  for(const side of [-1,1]){
    const {renderer,race,model}=aircraftFixture();const arm=model.pilot.arms.find(arm=>arm.side===side);const restingElbow=arm.elbow.position.clone();race.attack(side);race.totalTime=RR.ELBOW_HIT_TIME;
    Renderer.prototype.placeAircraft.call(renderer,model,race,race,true);model.root.updateMatrixWorld(true);
    const elbow=arm.elbow.getWorldPosition(new THREE.Vector3());model.body.worldToLocal(elbow);
    const hand=arm.hand.getWorldPosition(new THREE.Vector3());model.body.worldToLocal(hand);
    assert.ok(elbow.x*side>1.5);assert.ok(hand.x*side<elbow.x*side,'elbow leads with forearm folded');
    const upper=arm.shoulder.clone().sub(arm.elbow.position).normalize();const lower=arm.hand.position.clone().sub(arm.elbow.position).normalize();
    assert.ok(upper.dot(lower)>.7,'forearm must fold back toward the shoulder rather than punch outward');
    assert.ok(arm.hand.position.distanceTo(arm.shoulder)<.25,'fist stays tucked at the chest');
    assert.equal(model.body.position.x,0);assert.equal(model.body.position.y,0);assert.ok(Math.abs(model.body.rotation.z)<1e-12);
    race.totalTime=RR.ELBOW_DURATION+.01;Renderer.prototype.placeAircraft.call(renderer,model,race,race,true);
    assert.ok(Math.abs(model.pilot.torso.position.x)<1e-12);assert.ok(arm.elbow.position.distanceTo(restingElbow)<1e-12);
  }
});

test('arm bones keep constant lengths throughout the elbow strike',()=>{
  const {renderer,model}=aircraftFixture();
  for(const side of [-1,1])for(let frame=0;frame<=60;frame++){
    renderer.poseCrew(model.pilot,frame/60,side);
    for(const arm of model.pilot.arms){assert.ok(Math.abs(arm.shoulder.distanceTo(arm.elbow.position)-.45)<1e-12);assert.ok(Math.abs(arm.elbow.position.distanceTo(arm.hand.position)-.42)<1e-12);}
  }
});

test('player wears gold Lakers 24 with Bryant on the back and uncovered arms',()=>{
  const {model}=aircraftFixture();const crew=model.pilot;const jersey=crew.torso.getObjectByName('basketball-jersey');
  assert.equal(crew.uniform.team,'LAKERS');assert.equal(crew.uniform.number,'24');assert.equal(crew.uniform.color,'#fdb927');
  assert.equal(jersey.material[4].map.userData.label,'BRYANT');assert.equal(jersey.material[4].map.userData.back,true);
  assert.equal(jersey.material[5].map.userData.label,'LAKERS');assert.equal(jersey.material[5].map.userData.back,false);
  for(const arm of crew.arms)assert.equal(arm.upper.material.color.getHexString(),'e6b18a');
});

test('AI uniforms cycle through the six requested jerseys without changing the police suit',()=>{
  const {renderer}=aircraftFixture();const expected=[['LAKERS','23'],['WARRIORS','30'],['WARRIORS','35'],['ROCKETS','13'],['PORTLAND','0'],['CLEVELAND','2']];
  for(let index=0;index<7;index++){
    const model=renderer.helicopter('#ff0000',false,false,index);const jersey=model.pilot.torso.getObjectByName('basketball-jersey');
    assert.deepEqual([model.pilot.uniform.team,model.pilot.uniform.number],expected[index%6]);
    for(const face of [4,5])assert.equal(jersey.material[face].map.userData.number,expected[index%6][1]);
  }
  const police=renderer.helicopter('#ffffff',true,false);assert.equal(police.pilot.uniform,null);assert.ok(police.pilot.torso.getObjectByName('flight-suit'));
});

test('jersey textures paint the correct front and back labels and cache repeated uniforms',()=>{
  const {renderer,model}=aircraftFixture();const labels=[];const drawing={fillRect(){},beginPath(){},moveTo(){},lineTo(){},fill(){},stroke(){},strokeText(){},fillText(text){labels.push(text);}};
  context.document={createElement:()=>({getContext:()=>drawing})};renderer.gpu.capabilities={getMaxAnisotropy:()=>4};renderer.worldTextures=[];
  const texture=Renderer.prototype.jerseyTexture.call(renderer,model.pilot.uniform,true);
  assert.deepEqual(labels,['BRYANT','24']);assert.equal(texture.image.width,512);assert.equal(texture.image.height,768);assert.equal(texture.anisotropy,4);
  assert.equal(Renderer.prototype.jerseyTexture.call(renderer,model.pilot.uniform,true),texture);assert.equal(renderer.worldTextures.length,1);
  labels.length=0;Renderer.prototype.jerseyTexture.call(renderer,model.pilot.uniform,false);assert.deepEqual(labels,['LAKERS','24']);assert.equal(renderer.worldTextures.length,2);
  delete context.document;
});

test('compact swept tail and rotor stay below the jersey instead of rising behind the pilot',()=>{
  const {model}=aircraftFixture();assert.equal(model.tail.parent,model.body);assert.equal(model.tailRotor.parent,model.tail);
  for(let phase=0;phase<Math.PI*2;phase+=.1){
    model.tailRotor.rotation.x=phase;model.root.updateMatrixWorld(true);
    const bounds=new THREE.Box3().setFromObject(model.tail);
    assert.ok(bounds.max.y<.1);assert.ok(bounds.min.y>-.96);assert.ok(bounds.max.z<4.2);
  }
});

test('tail geometry never blocks the back number in chase or rear-quarter cameras',()=>{
  const {renderer,race,model}=aircraftFixture();const raycaster=new THREE.Raycaster();
  for(const mode of [0,1])for(const distance of [0,1000,race.length-.1])for(const lean of [-1,0,1])for(const pitch of [-.12,0,.12]){
    renderer.cameraMode=mode;Object.assign(race,{distance,lean,pitch,totalTime:distance/60});
    Renderer.prototype.placeAircraft.call(renderer,model,race,race,true);renderer.render(race,false);model.root.updateMatrixWorld(true);
    for(const horizontal of [-.18,0,.18])for(const height of [.29,.4,.54,.67,.74]){
      const point=model.pilot.torso.localToWorld(new THREE.Vector3(horizontal,height,.201));
      raycaster.set(renderer.camera.position,point.clone().sub(renderer.camera.position).normalize());raycaster.far=renderer.camera.position.distanceTo(point);
      assert.equal(raycaster.intersectObject(model.tail,true).length,0,'tail occludes jersey at camera '+mode);
    }
  }
});

test('NPC name stays white while attacking and the visible health bar reflects elbow damage',()=>{
  const {renderer,race}=fixture();race.buildings=[];race.police.down=Infinity;
  const target={id:0,name:'TARGET',distance:0,x:5/RR.AIRSPACE_HALF_WIDTH,altitude:58,speed:0,health:100,down:0,cooldown:0,attack:.6,attackStartedAt:0,side:-1};
  race.riders=[target];
  const model={root:new THREE.Object3D(),body:new THREE.Object3D(),rotor:new THREE.Object3D(),tailRotor:new THREE.Object3D(),flames:[],sirens:[],label:{material:{color:new THREE.Color('#ff667d')}},healthBar:{scale:new THREE.Vector3()}};
  Renderer.prototype.placeAircraft.call(renderer,model,target,race,false);
  assert.equal(model.label.material.color.getHexString(),'ffffff');assert.equal(model.healthBar.scale.x,2.8);
  race.attack(1);race.resolveElbow();Renderer.prototype.placeAircraft.call(renderer,model,target,race,false);
  assert.equal(target.health,85);assert.equal(model.healthBar.scale.x,2.8*.85);
  assert.equal(model.label.material.color.getHexString(),'ffffff');assert.equal(model.healthBar.visible,true);
});

test('world health segments stay left-anchored and place the red loss exactly after green health',()=>{
  const {renderer,race,model}=aircraftFixture();renderer.nameplate(model,{name:'TARGET'});
  assert.equal(model.healthScale,undefined);
  Renderer.prototype.placeAircraft.call(renderer,model,race,race,true);
  const left=-model.healthBar.center.x*model.healthBar.scale.x;
  race.damage(15,'肘击',false);Renderer.prototype.placeAircraft.call(renderer,model,race,race,true);
  const greenLeft=-model.healthBar.center.x*model.healthBar.scale.x;const greenRight=greenLeft+model.healthBar.scale.x;
  const redLeft=-model.healthLoss.center.x*model.healthLoss.scale.x;const redRight=redLeft+model.healthLoss.scale.x;
  assert.equal(model.healthBar.material.color.getHexString(),'64e39a');assert.equal(model.healthLoss.material.color.getHexString(),'ff677b');
  assert.ok(Math.abs(left-greenLeft)<1e-10);assert.ok(Math.abs(greenRight-redLeft)<1e-10);assert.ok(Math.abs(redRight-1.4)<1e-10);
  assert.equal(model.healthLoss.visible,true);assert.equal(model.healthLoss.material.opacity,1);
  race.totalTime=1;Renderer.prototype.placeAircraft.call(renderer,model,race,race,true);
  assert.equal(model.healthLoss.visible,false);assert.equal(model.healthBar.scale.x,2.8*.85);assert.equal(model.healthBackdrop.visible,true);
});

test('player overhead health works without a nameplate and follows third-person camera visibility',()=>{
  const {renderer,race,model}=aircraftFixture();renderer.healthBars(model);assert.equal(model.label,undefined);
  for(const mode of [0,1]){
    renderer.cameraMode=mode;Renderer.prototype.placeAircraft.call(renderer,model,race,race,true);
    assert.equal(model.healthBar.visible,true);assert.equal(model.healthBackdrop.visible,true);
  }
  race.damage(15,'肘击',false);Renderer.prototype.placeAircraft.call(renderer,model,race,race,true);
  assert.equal(model.healthBar.scale.x,2.8*.85);assert.equal(model.healthLoss.visible,true);assert.ok(model.healthBar.position.y>2.5);
  renderer.cameraMode=2;Renderer.prototype.placeAircraft.call(renderer,model,race,race,true);
  assert.equal(model.healthBar.visible,false);assert.equal(model.healthBackdrop.visible,false);assert.equal(model.healthLoss.visible,false);
});

test('red damage tint is isolated to the victim and restores every original material',()=>{
  const {renderer,race,model}=aircraftFixture();const other=renderer.helicopter('#d9ff43',false,false);
  const common=renderer.material('#192333',.75,.2);const commonColor=common.color.clone();
  const original=other.damageMaterials.map(entry=>entry.material.color.getHexString());
  race.damage(15,'肘击',false);Renderer.prototype.placeAircraft.call(renderer,model,race,race,true);
  assert.ok(model.damageMaterials.every(entry=>entry.material.color.getHexString()==='ff344f'));
  assert.deepEqual(other.damageMaterials.map(entry=>entry.material.color.getHexString()),original);assert.equal(common.color.getHexString(),commonColor.getHexString());
  assert.equal(model.body.visible,true);
  race.totalTime=1;Renderer.prototype.placeAircraft.call(renderer,model,race,race,true);
  for(const entry of model.damageMaterials){assert.equal(entry.material.color.getHexString(),entry.color.getHexString());if(entry.emissive){assert.equal(entry.material.emissive.getHexString(),entry.emissive.getHexString());assert.equal(entry.material.emissiveIntensity,entry.intensity);}}
});

test('the rendered basketball follows its wandering 3D collision position rather than hovering at spawn',()=>{
  const {renderer,race}=aircraftFixture();const ball=RR.makeTraffic(race.theme).find(vehicle=>vehicle.type==='basketball');const model=renderer.trafficModel(ball);
  const positions=[];
  for(let time=0;time<=30;time+=2){
    const vehicle=race.predictTraffic(ball,time);race.distance=vehicle.distance-60;race.totalTime=time;
    renderer.placeTraffic(model,vehicle,race);const pose=renderer.route.at(vehicle.distance,vehicle.x);
    assert.equal(model.visible,true);assert.equal(model.position.x,pose.x);assert.equal(model.position.y,vehicle.altitude);assert.equal(model.position.z,pose.z);
    assert.ok(Number.isFinite(model.rotation.x)&&Number.isFinite(model.rotation.z));positions.push(model.position.clone());
  }
  assert.ok(Math.max(...positions.map(position=>position.y))-Math.min(...positions.map(position=>position.y))>80);
  assert.ok(positions.some(position=>position.distanceTo(positions[0])>100));
});
