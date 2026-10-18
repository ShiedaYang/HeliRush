(function () {
  'use strict';
  const { Race, TRACKS, UPGRADES, defaultSave, normalizeSave, upgradeCost, buyUpgrade, applyResult, clamp }=RR;
  const byId=id=>document.getElementById(id);
  const storageKey='rr-kobe-save-v1';
  let save=defaultSave();
  let storageAvailable=true;
  try{save=normalizeSave(JSON.parse(localStorage.getItem(storageKey)));}catch{storageAvailable=false;}
  let renderer;
  try{renderer=new RRRenderer(byId('world'));}
  catch(error){
    byId('graphics-error').hidden=false;
    byId('graphics-detail').textContent='3D 渲染初始化失败：'+error.message+'。请使用支持 WebGL 2 的 Edge、Chrome 或 Firefox，并启用浏览器图形加速后重试。';
    byId('graphics-retry').addEventListener('click',()=>location.reload());
    return;
  }
  const audio=new RRAudio();
  audio.enabled=save.sound;
  let trackId='coast';
  let race=null;
  let demo=new Race({track:trackId,seed:24});
  let screen='menu';
  let previousTime=0;
  let accumulator=0;
  let previousMotion=null;
  let lastTick=4;
  let toastTimer=0;
  let messageUntil=0;
  let uiTimer=0;
  let previousPadPause=false;
  const keys=new Set();
  const touch=new Set();
  const keyMap={KeyW:'accelerate',ArrowUp:'accelerate',KeyS:'brake',ArrowDown:'brake',KeyA:'left',ArrowLeft:'left',KeyD:'right',ArrowRight:'right',ShiftLeft:'boost',ShiftRight:'boost',Space:'boost',KeyJ:'punchLeft',KeyK:'punchRight',KeyU:'kickLeft',KeyI:'kickRight'};
  function persist(){
    try{localStorage.setItem(storageKey,JSON.stringify(save));storageAvailable=true;}catch{storageAvailable=false;toast('浏览器无法保存进度，本次仍可正常游玩');}
    updatePilot();
  }
  function money(value){return '$'+value.toLocaleString('en-US');}
  function formatTime(value){const minutes=Math.floor(value/60);const seconds=(value%60).toFixed(2).padStart(5,'0');return String(minutes).padStart(2,'0')+':'+seconds;}
  function toast(text){byId('toast').textContent=text;byId('toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>byId('toast').classList.remove('visible'),3000);}
  function clearInput(){keys.clear();touch.clear();document.querySelectorAll('[data-control]').forEach(button=>button.classList.remove('held'));}
  function showScreen(name){
    screen=name;
    for(const id of ['menu','pause','result','garage','help'])byId(id).hidden=id!==name;
    const playing=['race','pause','result'].includes(name);
    document.body.classList.toggle('racing',playing);
    byId('hud').hidden=!playing;
    byId('touch-controls').hidden=name!=='race';
    clearInput();
    const focusId={menu:'play',pause:'resume',result:'result-next',garage:'garage-close',help:'help-close',race:'world'}[name];
    if(focusId)byId(focusId).focus({preventScroll:true});
  }
  function updatePilot(){
    const rank=save.wins>=10?'ROAD LEGEND':save.wins>=3?'OUTLAW':save.races>=3?'RIDER':'ROOKIE';
    byId('pilot-stats').textContent=rank+' · '+money(save.cash)+' · '+save.wins+' WINS';
    byId('sound').textContent=save.sound?'声音 开':'声音 关';
  }
  function renderTracks(){
    byId('track-list').replaceChildren();
    TRACKS.forEach((track,index)=>{
      const button=document.createElement('button');button.className='track-card'+(track.id===trackId?' active':'');button.style.setProperty('--track',track.color);button.setAttribute('aria-pressed',String(track.id===trackId));
      const record=save.records[track.id+':'+byId('difficulty').value];
      button.innerHTML='<span class="track-number">0'+(index+1)+'</span><strong>'+track.name+'</strong><small>'+track.english+' · '+track.km.toFixed(1)+' KM'+(record?' · '+formatTime(record):'')+'</small><span class="arrow">↗</span>';
      button.addEventListener('click',()=>{trackId=track.id;byId('mode').value='quick';demo=new Race({track:trackId,seed:24});renderTracks();});byId('track-list').append(button);
    });
    const career=byId('mode').value==='career';
    byId('play').innerHTML=career?(save.stage>=6?'开始新巡回赛 <span>↗</span>':'生涯第 '+(save.stage+1)+' / 6 站 <span>↗</span>'):'开始比赛 <span>↗</span>';
  }
  async function startRace(){
    await audio.start();audio.setEnabled(save.sound);
    const career=byId('mode').value==='career';
    if(career&&save.stage>=6){save.stage=0;persist();}
    if(career)trackId=TRACKS[save.stage%3].id;
    race=new Race({track:trackId,difficulty:byId('difficulty').value,upgrades:save.upgrades,career,stage:save.stage});
    previousMotion=RRMotion.capture(race);
    lastTick=4;messageUntil=0;accumulator=0;
    byId('race-message').textContent='';
    byId('race-title').textContent=race.theme.name+(career?' · 生涯 '+(save.stage+1)+'/6':' · 快速比赛');
    showScreen('race');updateHUD();
  }
  function togglePause(){
    if(!race)return;
    if(screen==='race'){race.pause();showScreen('pause');}
    else if(screen==='pause'){race.resume();showScreen('race');}
    audio.update(race);
  }
  function goMenu(){race=null;audio.update(null);showScreen('menu');renderTracks();}
  function garage(){
    showScreen('garage');byId('cash').textContent=money(save.cash);byId('upgrade-list').replaceChildren();
    UPGRADES.forEach(upgrade=>{
      const level=save.upgrades[upgrade.id];const row=document.createElement('div');row.className='upgrade';
      const description=document.createElement('div');description.innerHTML='<strong>'+upgrade.name+'</strong><span class="level-dots">'+'●'.repeat(level)+'○'.repeat(3-level)+'</span><small>'+upgrade.detail+'</small>';
      const button=document.createElement('button');button.className=level>=3?'secondary':'primary';button.textContent=level>=3?'已满级':money(upgradeCost(save,upgrade.id))+' 升级';button.disabled=level>=3||save.cash<upgradeCost(save,upgrade.id);
      button.addEventListener('click',()=>{if(buyUpgrade(save,upgrade.id)){persist();garage();audio.event('tick');toast(upgrade.name+' 已升级');}});
      row.append(description,button);byId('upgrade-list').append(row);
    });
    byId('save-status').textContent=(storageAvailable?'进度已保存在本浏览器':'当前浏览器禁用存储，进度仅在本次会话有效')+' · 已比赛 '+save.races+' 场 · 生涯 '+Math.min(save.stage,6)+'/6';
  }
  function finish(){
    applyResult(save,race);persist();showScreen('result');
    const result=race.result;const champion=race.career&&save.stage===6&&result.qualified;
    byId('result-eyebrow').textContent=champion?'TOUR CHAMPION':result.completed?'FINISH LINE':result.reason==='busted'?'BUSTED':'WRECKED';
    byId('result-title').textContent=champion?'公路之王！':result.completed?(result.position===1?'冠军归来！':'第 '+result.position+' 名冲线'):result.reason==='busted'?'被警察拦下':'座驾损毁';
    byId('result-description').textContent=champion?'六站巡回赛全部通关。下一段传奇，由你书写。':race.career?(result.qualified?'前三名晋级！下一站已就绪。':'生涯赛需要前三名晋级。升级座驾再试一次。'):result.completed?'奖金已到账。去车库升级，让下一次更快。':'奖金已结算。调整策略，再次出发。';
    byId('result-stats').innerHTML='<div><small>RACE TIME</small><strong>'+formatTime(result.time)+'</strong></div><div><small>EARNED</small><strong>'+money(result.reward)+'</strong></div><div><small>KNOCKOUTS / HITS</small><strong>'+result.knockouts+' / '+result.hits+'</strong></div><div><small>POSITION</small><strong>'+result.position+' / 8</strong></div>';
    byId('result-next').textContent=race.career&&result.qualified&&!champion?'下一站 →':champion?'再跑一个巡回赛 →':'再战一场 →';
  }
  function readInput(){
    const input={};
    for(const code of keys)if(keyMap[code])input[keyMap[code]]=true;
    for(const control of touch)input[control]=true;
    const pads=navigator.getGamepads?navigator.getGamepads():[];
    const pad=Array.from(pads).find(item=>item&&item.connected);
    if(pad){
      input.steer=Math.abs(pad.axes[0])>.15?pad.axes[0]:0;
      const pressed=index=>!!pad.buttons[index]&&pad.buttons[index].pressed;
      input.accelerate=input.accelerate||pressed(7)||pressed(12);
      input.brake=input.brake||pressed(6)||pressed(13);
      input.boost=input.boost||pressed(0);
      input.punchLeft=input.punchLeft||pressed(2);input.punchRight=input.punchRight||pressed(1);input.kickLeft=input.kickLeft||pressed(4);input.kickRight=input.kickRight||pressed(5);
      input.left=input.left||pressed(14);input.right=input.right||pressed(15);
      const pause=pressed(9);if(pause&&!previousPadPause)togglePause();previousPadPause=pause;
    }else previousPadPause=false;
    return input;
  }
  function updateHUD(){
    if(!race)return;
    byId('position').innerHTML=race.position+'<span> / 8</span>';
    byId('race-timer').textContent=formatTime(race.time);
    byId('distance').textContent=(race.distance/1000).toFixed(2)+' / '+(race.length/1000).toFixed(2)+' KM';
    byId('progress-fill').style.width=clamp(race.distance/race.length*100,0,100)+'%';
    const health=Math.ceil(race.health/race.maxHealth*100);const nitro=Math.round(race.nitro/race.maxNitro*100);
    byId('health-number').textContent=health+'%';byId('health-fill').style.width=health+'%';byId('health-fill').style.background=health<30?'#ff6476':'#d9ff43';
    byId('nitro-number').textContent=nitro+'%';byId('nitro-fill').style.width=nitro+'%';
    byId('speed-number').textContent=String(Math.round(race.speed*3.6)).padStart(3,'0');
    byId('gear').textContent=race.speed<1?'N':Math.min(6,1+Math.floor(race.speed/16));
    byId('combat-stat').textContent='击倒 '+race.knockouts+' · 命中 '+race.hits;
    byId('race-status').textContent=race.arrest>0?'逮捕警告 '+Math.round(race.arrest/3*100)+'%':race.crashTimer>0?'正在扶起摩托…':Math.abs(race.x)>1.05?'偏离路面！':race.boosting?'NITRO / 氮气喷射':race.speed<10?'保持油门 ↑':'保持领先 / 注意来车';
    byId('countdown').textContent=race.state==='countdown'?Math.max(1,Math.ceil(race.countdown)):'';
  }
  function frame(timestamp){
    const elapsed=previousTime?Math.min(.1,(timestamp-previousTime)/1000):0;previousTime=timestamp;
    if(race){
      const input=readInput();
      accumulator+=elapsed;
      while(accumulator>=1/60){previousMotion=RRMotion.capture(race);race.step(1/60,input);accumulator-=1/60;}
      for(const event of race.drainEvents()){
        audio.event(event.type);
        if(event.text){byId('race-message').textContent=event.text;messageUntil=race.totalTime+(event.type==='warning'?.85:1.5);}
        if(event.type==='finish')finish();
      }
      if(race.state==='countdown'){
        const tick=Math.ceil(race.countdown);if(tick!==lastTick){audio.event('tick');lastTick=tick;}
      }
      if(race.totalTime>messageUntil)byId('race-message').textContent='';
      renderer.render(race,false,accumulator*60,previousMotion);audio.update(race);
      uiTimer+=elapsed;if(uiTimer>.05){updateHUD();uiTimer=0;}
    }else{
      demo.totalTime+=elapsed;demo.distance=(demo.distance+elapsed*22)%6500;demo.speed=55;demo.x=-.13+Math.sin(timestamp*.0001)*.12;demo.lean=Math.sin(timestamp*.0003)*.15;
      demo.riders.forEach((rider,index)=>{rider.distance=demo.distance+80+index*95;rider.speed=55;});demo.police.distance=demo.distance-400;renderer.render(demo,true);
    }
    requestAnimationFrame(frame);
  }
  window.addEventListener('keydown',event=>{
    const editing=['SELECT','INPUT','TEXTAREA'].includes(document.activeElement.tagName);
    if(editing)return;
    if(keyMap[event.code]&&screen==='race'){event.preventDefault();keys.add(event.code);}
    if(!event.repeat&&(event.code==='Escape'||event.code==='KeyP')){event.preventDefault();togglePause();}
    if(!event.repeat&&event.code==='KeyM')toggleSound();
    if(!event.repeat&&event.code==='KeyC')changeCamera();
  });
  window.addEventListener('keyup',event=>keys.delete(event.code));
  window.addEventListener('blur',()=>{clearInput();if(screen==='race')togglePause();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden){clearInput();if(screen==='race')togglePause();}});
  document.querySelectorAll('[data-control]').forEach(button=>{
    button.addEventListener('pointerdown',event=>{event.preventDefault();button.setPointerCapture(event.pointerId);touch.add(button.dataset.control);button.classList.add('held');audio.start();});
    const release=()=>{touch.delete(button.dataset.control);button.classList.remove('held');};
    button.addEventListener('pointerup',release);button.addEventListener('pointercancel',release);button.addEventListener('lostpointercapture',release);
  });
  function toggleSound(){save.sound=!save.sound;audio.start().then(()=>audio.setEnabled(save.sound));persist();}
  function changeCamera(){const name=renderer.cycleCamera();byId('camera').textContent='视角 '+name;toast(name+'视角');}
  byId('camera').addEventListener('click',changeCamera);
  const cameraControl=document.createElement('span');
  cameraControl.innerHTML='<kbd>C</kbd> 追尾 / 低机位 / 头盔';
  byId('help').querySelector('.controls-grid').append(cameraControl);
  window.addEventListener('rr-graphics-lost',()=>{
    if(screen==='race')togglePause();
    byId('graphics-error').hidden=false;
    byId('graphics-detail').textContent='浏览器的 3D 图形上下文已中断。比赛已暂停，点击重新加载后可从已保存的进度继续。';
  });
  byId('graphics-retry').addEventListener('click',()=>location.reload());
  byId('play').addEventListener('click',startRace);byId('pause-button').addEventListener('click',togglePause);byId('resume').addEventListener('click',togglePause);
  byId('restart').addEventListener('click',startRace);byId('quit').addEventListener('click',goMenu);
  byId('result-next').addEventListener('click',startRace);byId('result-menu').addEventListener('click',()=>{goMenu();garage();});
  byId('garage-open').addEventListener('click',garage);byId('garage-close').addEventListener('click',goMenu);
  byId('help-open').addEventListener('click',()=>showScreen('help'));byId('help-close').addEventListener('click',goMenu);
  byId('sound').addEventListener('click',toggleSound);
  byId('fullscreen').addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if(document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen();else toast('当前浏览器不支持全屏，请使用横屏');}catch{toast('浏览器未允许全屏');}});
  byId('difficulty').addEventListener('change',renderTracks);
  byId('mode').addEventListener('change',()=>{if(byId('mode').value==='career'){trackId=TRACKS[(save.stage%6)%3].id;demo=new Race({track:trackId});}renderTracks();});
  renderTracks();updatePilot();showScreen('menu');requestAnimationFrame(frame);
})();
