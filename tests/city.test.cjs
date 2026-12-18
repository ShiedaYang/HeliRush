'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Race,TRACKS,AIRSPACE_HALF_WIDTH,MAIN_HALF_WIDTH,MAX_ALTITUDE,makeTraffic,movingHit,routePose}=require('../src/core.js');
const {capture,sample}=require('../src/motion.js');
function fixture(options={}){const race=new Race({seed:24,...options});race.state='running';race.buildings=[];race.riders=[];race.police.down=Infinity;return race;}

test('128m main road and 256m total airspace keep exactly twice as many obstacles in the outer bands',()=>{
  assert.equal(MAIN_HALF_WIDTH*2,128);assert.equal(AIRSPACE_HALF_WIDTH*2,256);
  for(const theme of TRACKS){
    const race=new Race({track:theme.id,seed:24});const main=race.buildings.filter(building=>building.zone==='main');const outer=race.buildings.filter(building=>building.zone==='outer');
    assert.ok(main.length>=60);assert.equal(outer.length,main.length*2);
    assert.equal(race.traffic.filter(vehicle=>vehicle.zone==='outer').length,race.traffic.filter(vehicle=>vehicle.zone==='main').length*2);
    for(const building of main)assert.ok(Math.abs(building.x)*AIRSPACE_HALF_WIDTH+building.width/2<=MAIN_HALF_WIDTH);
    for(const building of outer){assert.ok(Math.abs(building.x)*AIRSPACE_HALF_WIDTH-building.width/2>=MAIN_HALF_WIDTH);assert.ok(Math.abs(building.x)*AIRSPACE_HALF_WIDTH+building.width/2<AIRSPACE_HALF_WIDTH);}
  }
});

test('continuous boundary buildings have no gaps at straights, bends, hairpins or the lap seam',()=>{
  for(const theme of TRACKS){
    const race=new Race({track:theme.id,seed:24});const walls=race.buildings.filter(building=>building.zone==='boundary');
    assert.ok(walls.length>=1000);assert.ok(walls.every(building=>building.height>MAX_ALTITUDE+20&&Math.abs(Math.abs(building.x)*AIRSPACE_HALF_WIDTH-building.width/2-128)<1e-8));
    for(let distance=0;distance<race.length;distance+=6)for(const side of [-1,1]){
      const entity={distance,x:side*130/AIRSPACE_HALF_WIDTH,altitude:239};
      assert.ok(race.nearbyBuildings(entity).some(building=>building.zone==='boundary'&&race.buildingHit(building,entity,entity,0)!==null),theme.id+' boundary hole at '+distance);
      const main={distance,x:side*60/AIRSPACE_HALF_WIDTH,altitude:58};
      assert.equal(race.nearbyBuildings(main).some(building=>building.zone==='boundary'&&race.buildingHit(building,main,main)!==null),false,'wall must not obstruct the main road');
    }
  }
});

test('the exterior skyline cannot intrude into the flight corridor around tight bends',()=>{
  for(const theme of TRACKS){
    const race=new Race({track:theme.id});
    for(const building of race.buildings.filter(building=>building.zone==='skyline')){
      const center=routePose(race.segments,building.distance,building.x);const safe=AIRSPACE_HALF_WIDTH+Math.hypot(building.width,building.depth)/2;
      for(let index=0;index<race.segments.length;index+=8)assert.ok(Math.hypot(center.x-race.segments[index].x,center.z-race.segments[index].z)>=safe);
    }
  }
});

test('traffic is deterministic and oncoming, with basketballs free to cross the assigned bands',()=>{
  for(const theme of TRACKS){
    assert.deepEqual(makeTraffic(theme),makeTraffic(theme));const race=fixture({track:theme.id});const previous=race.traffic.map(vehicle=>({...vehicle}));
    assert.equal(new Set(previous.map(vehicle=>vehicle.type)).size,7);race.step(1/60);
    for(const [index,vehicle] of race.traffic.entries()){
      assert.ok(vehicle.distance<previous[index].distance);
      if(vehicle.type!=='basketball'){
        assert.ok(Math.abs(vehicle.distance-previous[index].distance+vehicle.speed/60)<1e-8);
        assert.ok(Math.abs(vehicle.altitude-previous[index].altitude)<.1);assert.ok(Math.abs(vehicle.x-previous[index].x)*AIRSPACE_HALF_WIDTH<.1);
      }else{
        assert.ok(Math.abs(vehicle.altitude-previous[index].altitude)<1);assert.ok(Math.abs(vehicle.x-previous[index].x)*AIRSPACE_HALF_WIDTH<1);
      }
      assert.ok(Math.abs(vehicle.x)*AIRSPACE_HALF_WIDTH+vehicle.width/2<AIRSPACE_HALF_WIDTH);
      if(vehicle.zone==='outer'&&vehicle.type!=='basketball')assert.ok(Math.abs(vehicle.x)*AIRSPACE_HALF_WIDTH-vehicle.width/2>MAIN_HALF_WIDTH);
    }
  }
});

test('countdown and pause freeze moving hazards and rendering interpolates them without changing physics',()=>{
  const race=new Race({seed:24});const start=race.traffic[0].distance;race.step(.05);assert.equal(race.traffic[0].distance,start);
  race.state='running';const previous=capture(race);race.step(1/60);const actual=race.traffic[0].distance;const rendered=sample(race,previous,.5);
  assert.ok(Math.abs(rendered.traffic[0].distance-(actual+start)/2)<1e-8);assert.equal(race.traffic[0].distance,actual);
  race.pause();race.step(.05);assert.equal(race.traffic[0].distance,actual);
});

test('relative swept collision catches an oncoming ball crossing between frames but permits lateral and vertical dodges',()=>{
  const race=fixture();const ball={...race.traffic.find(vehicle=>vehicle.type==='basketball'),distance:0,x:0,altitude:58};
  const before={distance:0,x:0,altitude:58};const after={distance:100,x:0,altitude:58};
  assert.equal(movingHit(race.segments,ball,before,after,{...ball,distance:90},{...ball,distance:10}),true);
  assert.equal(movingHit(race.segments,ball,{...before,x:20/AIRSPACE_HALF_WIDTH},{...after,x:20/AIRSPACE_HALF_WIDTH},{...ball,distance:90},{...ball,distance:10}),false);
  assert.equal(movingHit(race.segments,ball,{...before,altitude:85},{...after,altitude:85},{...ball,distance:90},{...ball,distance:10}),false);
});

test('airliner wings, flying car bodies and basketball backboards are collidable rather than decoration',()=>{
  const race=fixture();
  for(const [type,lateral,lift] of [['airliner',14,-1],['flyingCar',2,0],['hoop',0,5]]){
    const vehicle={...race.traffic.find(vehicle=>vehicle.type===type),distance:60,x:0,altitude:80};
    const previous={distance:20,x:lateral/AIRSPACE_HALF_WIDTH,altitude:80+lift};const current={...previous,distance:100};
    assert.equal(movingHit(race.segments,vehicle,previous,current),true,type+' needs a collision volume');
    assert.equal(movingHit(race.segments,vehicle,{...previous,altitude:125},{...current,altitude:125}),false);
  }
});

test('moving hazards cause player wrecks and the three-second automatic recovery still works',()=>{
  const race=fixture();const ball={...race.traffic.find(vehicle=>vehicle.type==='flyingCar'),distance:20,x:0,baseX:0,altitude:58,baseAltitude:58,phase:0,speed:80};race.traffic=[ball];race.speed=65;
  for(let frame=0;frame<30&&race.respawnTimer===0;frame++)race.step(1/60,{accelerate:true});
  assert.ok(race.respawnTimer>0);assert.equal(race.health,0);assert.equal(race.result,null);
  for(let frame=0;frame<180;frame++)race.step(1/60);
  assert.equal(race.respawnTimer,0);assert.equal(race.health,race.maxHealth);assert.ok(race.invulnerable>0);
});

test('AI predicts oncoming traffic and changes lane or altitude rather than ramming it',()=>{
  const race=fixture();race.altitude=240;const pilot=new Race({seed:24}).riders[0];Object.assign(pilot,{distance:0,x:-16/AIRSPACE_HALF_WIDTH,speed:55,targetSpeed:60});race.riders=[pilot];
  const car={...race.traffic.find(vehicle=>vehicle.type==='flyingCar'),distance:140,x:pilot.x,baseX:pilot.x,altitude:58,baseAltitude:58,phase:0,speed:42};race.traffic=[car];
  let avoided=false;for(let frame=0;frame<360;frame++){race.step(1/60);avoided=avoided||Math.abs(pilot.x+16/AIRSPACE_HALF_WIDTH)*AIRSPACE_HALF_WIDTH>3||pilot.altitude>65;}
  assert.equal(pilot.trafficContacts||0,0);assert.ok(avoided);assert.ok(pilot.distance>200);
});
