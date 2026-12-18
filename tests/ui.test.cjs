'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const RR=require('../src/core.js');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const source=fs.readFileSync(path.join(root,'src/app.js'),'utf8');

function mount(options={}){
  const elements=new Map();
  const windowListeners=new Map();
  const documentListeners=new Map();
  const state={starts:0,frame:null,rendered:null,reloads:0};
  const document={activeElement:{id:'',tagName:'BODY'},hidden:false,fullscreenElement:null};
  class Element {
    constructor(tagName='div'){
      this.tagName=tagName.toUpperCase();this.hidden=false;this.disabled=false;this.inert=false;
      this.children=[];this.attributes=new Map();this.listeners=new Map();this.dataset={};this.textContent='';this.innerHTML='';this.value='';this.scrollTop=0;
      this.style={setProperty(){}};
      const classes=new Set();this.classList={add:name=>classes.add(name),remove:name=>classes.delete(name),toggle:(name,enabled)=>enabled?classes.add(name):classes.delete(name)};
    }
    set id(value){this.identifier=value;elements.set(value,this);}
    get id(){return this.identifier||'';}
    setAttribute(name,value){this.attributes.set(name,String(value));}
    removeAttribute(name){this.attributes.delete(name);}
    addEventListener(name,callback){this.listeners.set(name,callback);}
    focus(){document.activeElement=this;}
    click(){if(!this.disabled)return this.listeners.get('click')?.({target:this});}
    append(...children){this.children.push(...children);}
    replaceChildren(){for(const child of this.children)if(child.id)elements.delete(child.id);this.children=[];}
    querySelector(selector){return selector==='.panel'?this.panel:null;}
    querySelectorAll(){return this.controls||[];}
    getClientRects(){return this.hidden?[]:[{width:80,height:44}];}
    getContext(){return new Proxy({},{get:()=>()=>{},set:()=>true});}
  }
  for(const match of html.matchAll(/<([a-z][\w-]*)\b[^>]*\bid="([^"]+)"[^>]*>/g)){
    const element=new Element(match[1]);element.id=match[2];element.hidden=/\shidden(?:\s|>)/.test(match[0]);
  }
  const byId=id=>elements.get(id);
  byId('difficulty').value='normal';byId('mode').value='quick';
  byId('route-map').width=320;byId('route-map').height=240;
  const brandbar=new Element('header');
  const modalIds=['pause','result','garage','help','graphics-error'];
  for(const id of modalIds)byId(id).panel=new Element();
  byId('pause').controls=['resume','restart','quit'].map(byId);
  byId('result').controls=['result-next','result-menu'].map(byId);
  byId('garage').controls=[byId('garage-close')];
  byId('help').controls=[byId('help-close'),new Element('summary'),new Element('summary')];
  byId('graphics-error').controls=[byId('graphics-retry')];
  byId('game-shell').children=[brandbar,...['world','menu','hud','touch-controls',...modalIds].map(byId)];
  document.body=new Element('body');
  document.getElementById=byId;document.createElement=tag=>new Element(tag);
  document.querySelector=selector=>selector==='.brandbar'?brandbar:selector==='.modal:not([hidden])'?modalIds.map(byId).find(element=>!element.hidden):null;
  document.querySelectorAll=()=>[];
  document.addEventListener=(name,callback)=>documentListeners.set(name,callback);
  const window={matchMedia:()=>({matches:!!options.reducedMotion}),addEventListener:(name,callback)=>windowListeners.set(name,callback)};
  class Renderer {
    constructor(){if(options.graphicsFailure)throw new Error('private diagnostic');}
    render(race){state.rendered=race;}
    cycleCamera(){return '侧后';}
  }
  class Audio {
    start(){state.starts++;return options.audioStart?options.audioStart():Promise.resolve();}
    setEnabled(){}
    update(){}
    event(){}
  }
  const saved=options.save||RR.defaultSave();
  const localStorage={getItem(){if(options.storageFailure)throw new Error('unavailable');return JSON.stringify(saved);},setItem(){}};
  vm.runInNewContext(source,{RR,RRRenderer:Renderer,RRAudio:Audio,RRMotion:{capture:()=>({})},document,window,localStorage,location:{reload:()=>state.reloads++},navigator:{},requestAnimationFrame:callback=>{state.frame=callback;},setTimeout:()=>1,clearTimeout(){},console});
  const key=(code,shiftKey=false)=>{
    const event={code,shiftKey,repeat:false,prevented:false,preventDefault(){this.prevented=true;}};
    windowListeners.get('keydown')?.(event);return event;
  };
  return {byId,document,brandbar,state,key,windowListeners,documentListeners};
}

test('all local page assets and app element references resolve without a network dependency',()=>{
  assert.doesNotMatch(html,/class="health-scale"/);
  const identifiers=Array.from(html.matchAll(/\bid="([^"]+)"/g),match=>match[1]);
  assert.equal(new Set(identifiers).size,identifiers.length);
  for(const match of source.matchAll(/byId\('([^']+)'\)/g))assert.ok(identifiers.includes(match[1]),match[1]);
  for(const match of html.matchAll(/(?:src|href)="([^"]+)"/g)){
    assert.ok(!/^https?:/.test(match[1]));
    assert.ok(fs.existsSync(path.resolve(root,match[1].split('?')[0])),match[1]);
  }
});

test('track selection uses distinct real circuit previews and keeps keyboard focus',()=>{
  const app=mount();
  assert.equal(app.document.activeElement.id,'play');
  const tracks=app.byId('track-list').children;
  assert.equal(tracks.length,3);
  assert.equal(new Set(tracks.map(button=>button.innerHTML.match(/points="([^"]+)"/)[1])).size,3);
  app.byId('track-night').focus();app.byId('track-night').click();
  assert.equal(app.byId('track-night').attributes.get('aria-pressed'),'true');
  assert.equal(app.document.activeElement.id,'track-night');
});

test('career mode explains the fixed route and disables unrelated track selection',()=>{
  const save=RR.defaultSave();save.stage=1;
  const app=mount({save});
  app.byId('mode').value='career';app.byId('mode').listeners.get('change')();
  assert.equal(app.byId('track-desert').attributes.get('aria-pressed'),'true');
  assert.ok(app.byId('track-list').children.every(button=>button.disabled));
  assert.match(app.byId('play').textContent,/第 2 站/);
  assert.match(app.byId('mode-description').textContent,/自动选择/);
});

test('help starts at the heading, traps keyboard focus and returns to its opener',()=>{
  const app=mount();app.byId('help-open').focus();app.byId('help-open').click();
  assert.equal(app.document.activeElement.id,'help-title');assert.equal(app.brandbar.inert,true);
  assert.equal(app.byId('help').panel.scrollTop,0);
  assert.equal(app.key('Tab').prevented,true);assert.equal(app.document.activeElement.id,'help-close');
  assert.equal(app.key('Tab',true).prevented,true);
  assert.equal(app.document.activeElement,app.byId('help').controls.at(-1));
  assert.equal(app.key('Tab').prevented,true);assert.equal(app.document.activeElement.id,'help-close');
  app.key('Escape');assert.equal(app.byId('menu').hidden,false);assert.equal(app.brandbar.inert,false);
  assert.equal(app.document.activeElement.id,'help-open');
});

test('starting is guarded against duplicate clicks and reports the initial zero sprint value',async()=>{
  let release;
  const ready=new Promise(resolve=>{release=resolve;});
  const app=mount({audioStart:()=>ready});
  const started=app.byId('play').click();app.byId('play').click();
  assert.equal(app.state.starts,1);assert.equal(app.byId('play').disabled,true);
  assert.equal(app.byId('play').attributes.get('aria-busy'),'true');
  release();await started;
  assert.equal(app.byId('hud').hidden,false);assert.equal(app.byId('nitro-number').textContent,'0%');
  assert.equal(app.document.activeElement.id,'world');
  for(const id of ['play','restart','result-next'])assert.equal(app.byId(id).disabled,false);
  app.key('KeyP');assert.equal(app.byId('pause').hidden,false);
  app.key('Escape');assert.equal(app.byId('pause').hidden,true);
});

test('a failed start restores controls and offers a retry',async()=>{
  const app=mount({audioStart:()=>Promise.reject(new Error('audio unavailable'))});
  await app.byId('play').click();
  assert.equal(app.byId('play').disabled,false);assert.equal(app.byId('play').textContent,'开始飞行');
  assert.match(app.byId('toast').textContent,/重新尝试/);assert.equal(app.byId('menu').hidden,false);
});

test('garage makes insufficient funds and upgrade levels readable',()=>{
  const app=mount();app.byId('garage-open').focus();app.byId('garage-open').click();
  assert.equal(app.document.activeElement.id,'garage-title');
  const row=app.byId('upgrade-list').children[0];
  assert.match(row.children[0].innerHTML,/0 \/ 3 级/);
  assert.equal(row.children[1].children[0].disabled,true);
  assert.equal(row.children[1].children[1].textContent,'还差 $500');
  app.key('Escape');assert.equal(app.document.activeElement.id,'garage-open');
});

test('graphics errors isolate the recovery action and avoid promising a live race save',async()=>{
  const failed=mount({graphicsFailure:true});
  assert.equal(failed.byId('graphics-error').hidden,false);assert.equal(failed.brandbar.inert,true);
  assert.equal(failed.document.activeElement.id,'graphics-retry');
  assert.doesNotMatch(failed.byId('graphics-detail').textContent,/private diagnostic/);
  failed.byId('graphics-retry').click();assert.equal(failed.state.reloads,1);
  const app=mount();await app.byId('play').click();app.windowListeners.get('rr-graphics-lost')();
  assert.match(app.byId('graphics-detail').textContent,/不能继续本场比赛/);
  assert.equal(app.byId('hud').inert,true);assert.equal(app.document.activeElement.id,'graphics-retry');
});

test('reduced motion stops the menu fly-through and unavailable storage is stated honestly',()=>{
  const app=mount({reducedMotion:true,storageFailure:true});
  app.state.frame(1000);const before=app.state.rendered.distance;app.state.frame(1100);
  assert.equal(app.state.rendered.distance,before);
  assert.match(app.byId('menu-save-status').textContent,/关闭页面后将丢失/);
});

test('HUD health fills 0-85 in green, exposes 85-100 as fading loss and keeps meter values accessible',async()=>{
  const app=mount();await app.byId('play').click();app.state.frame(1000);
  const race=app.state.rendered;race.state='running';race.buildings=[];race.riders=[];race.police.down=Infinity;race.traffic=[];race.pickups=[];race.clouds=[];
  race.damage(15,'肘击',false);app.state.frame(1100);
  assert.equal(app.byId('health-fill').style.width,'85%');assert.equal(app.byId('health-fill').style.background,undefined);
  assert.equal(app.byId('health-damage').style.left,'85%');assert.equal(app.byId('health-damage').style.width,'15%');assert.equal(app.byId('health-damage').style.opacity,'1');
  assert.equal(app.byId('health-number').textContent,'85 / 100');assert.equal(app.byId('health-meter').attributes.get('aria-valuenow'),'85');
  for(let timestamp=1200;timestamp<=1900;timestamp+=100)app.state.frame(timestamp);
  assert.equal(app.byId('health-damage').style.width,'0%');assert.equal(app.byId('health-damage').style.opacity,'0');assert.equal(app.byId('health-fill').style.width,'85%');
});

for(const scenario of [
  {stage:0,position:2,title:'第 2 名完赛',next:'开始下一站',status:'已晋级下一站'},
  {stage:5,position:1,title:'生涯通关',next:'重新开始生涯',status:'六站生涯已完成'},
  {stage:0,position:4,title:'第 4 名完赛',next:'再飞一场',status:'未进入前三名'}
]){
  test('result actions match career stage '+scenario.stage+' and place '+scenario.position,async()=>{
    const save=RR.defaultSave();save.stage=scenario.stage;
    const app=mount({save});app.byId('mode').value='career';app.byId('mode').listeners.get('change')();
    await app.byId('play').click();app.state.frame(1000);
    const race=app.state.rendered;race.distance=race.raceDistance;race.time=120;
    race.riders.forEach((aircraft,index)=>{aircraft.distance=race.raceDistance-100;aircraft.finished=index<scenario.position-1;});
    race.finish('finished');
    app.state.frame(1016);
    assert.equal(app.byId('result').hidden,false);
    assert.equal(app.byId('result-title').textContent,scenario.title);
    assert.equal(app.byId('result-next').textContent,scenario.next);
    assert.equal(app.byId('result-eyebrow').textContent,scenario.status);
    assert.match(app.byId('result-stats').innerHTML,/本场用时/);
    app.byId('result-menu').click();assert.equal(app.byId('garage').hidden,false);
  });
}
