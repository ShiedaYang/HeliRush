'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {Race}=require('../src/core.js');
const source=fs.readFileSync(path.join(__dirname,'../src/app.js'),'utf8');
const declaration=source.match(/const keyMap=(\{[^;]+\});/);
assert.ok(declaration,'keyboard bindings must be available to the input integration test');
const keyMap=vm.runInNewContext('('+declaration[1]+')');

test('both Shift keys accelerate without spending energy while Space alone or with Shift sprints',()=>{
  for(const codes of [['ShiftLeft'],['ShiftRight'],['Space'],['ShiftLeft','Space'],['ShiftRight','Space']]){
    const race=new Race({seed:24});race.state='running';race.buildings=[];race.riders=[];race.police.down=Infinity;race.speed=race.maxSpeed;race.nitro=50;
    const input=Object.fromEntries(codes.map(code=>[keyMap[code],true]));
    for(let frame=0;frame<60;frame++)race.step(1/60,input);
    if(codes.includes('Space')){
      assert.equal(race.boosting,true);assert.ok(race.speed>race.maxSpeed);assert.ok(Math.abs(race.nitro-29)<1e-8);
    }else{
      assert.equal(race.boosting,false);assert.equal(race.speed,race.maxSpeed);assert.ok(Math.abs(race.nitro-56)<1e-8);
    }
  }
});
