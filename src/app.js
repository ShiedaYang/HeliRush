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
  let mapRace=null;
  let mapLayout=null;
  const keys=new Set();
  const touch=new Set();
  const keyMap={KeyW:'up',ArrowUp:'up',KeyS:'down',ArrowDown:'down',KeyA:'left',ArrowLeft:'left',KeyD:'right',ArrowRight:'right',ShiftLeft:'accelerate',ShiftRight:'accelerate',ControlLeft:'brake',ControlRight:'brake',Space:'boost',KeyJ:'attackLeft',KeyK:'attackRight'};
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
    const rank=save.wins>=10?'SKY LEGEND':save.wins>=3?'ACE':save.races>=3?'PILOT':'CADET';
    byId('pilot-stats').textContent=rank+' · '+money(save.cash)+' · '+save.wins+' WINS';
    byId('sound').textContent=save.sound?'声音 开':'声音 关';
  }
  function renderTracks(){
    byId('track-list').replaceChildren();
    TRACKS.forEach((track,index)=>{
      const button=document.createElement('button');button.className='track-card'+(track.id===trackId?' active':'');button.style.setProperty('--track',track.color);button.setAttribute('aria-pressed',String(track.id===trackId));
      const record=save.records[track.id+':'+byId('difficulty').value+':3laps:city256'];
      button.innerHTML='<span class="track-number">0'+(index+1)+'</span><strong>'+track.name+'</strong><small>'+track.english+' · '+track.km.toFixed(1)+' KM × 3 圈'+(record?' · '+formatTime(record):'')+'</small><span class="arrow">↗</span>';
      button.addEventListener('click',()=>{trackId=track.id;byId('mode').value='quick';demo=new Race({track:trackId,seed:24});renderTracks();});byId('track-list').append(button);
    });
    const career=byId('mode').value==='career';
    byId('play').innerHTML=career?(save.stage>=6?'开始新任务 <span>↗</span>':'生涯第 '+(save.stage+1)+' / 6 站 <span>↗</span>'):'开始飞行 <span>↗</span>';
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
    byId('race-title').textContent=race.theme.name+(career?' · 生涯 '+(save.stage+1)+'/6':' · 快速飞行');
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
    byId('save-status').textContent=(storageAvailable?'进度已保存在本浏览器':'当前浏览器禁用存储，进度仅在本次会话有效')+' · 已飞行 '+save.races+' 次 · 生涯 '+Math.min(save.stage,6)+'/6';
  }
  function finish(){
    applyResult(save,race);persist();showScreen('result');
    const result=race.result;const champion=race.career&&save.stage===6&&result.qualified;
    byId('result-eyebrow').textContent=champion?'SKY CHAMPION':result.completed?'EXTRACTION POINT':result.reason==='busted'?'INTERCEPTED':'AIRCRAFT LOST';
    byId('result-title').textContent=champion?'云际之王！':result.completed?(result.position===1?'王牌归来！':'第 '+result.position+' 名抵达'):result.reason==='busted'?'被空警拦截':'机体损毁';
    byId('result-description').textContent=champion?'六站城市飞行任务全部完成。下一段传奇，由你书写。':race.career?(result.qualified?'前三名晋级！下一站已就绪。':'生涯任务需要前三名晋级。升级直升机再试一次。'):result.completed?'奖金已到账。去机库升级，准备下次起飞。':'奖金已结算。调整飞行路线，再次起飞。';
    byId('result-stats').innerHTML='<div><small>RACE TIME</small><strong>'+formatTime(result.time)+'</strong></div><div><small>EARNED</small><strong>'+money(result.reward)+'</strong></div><div><small>KNOCKOUTS / HITS</small><strong>'+result.knockouts+' / '+result.hits+'</strong></div><div><small>POSITION</small><strong>'+result.position+' / 8</strong></div>';
    byId('result-next').textContent=race.career&&result.qualified&&!champion?'下一站 →':champion?'开始新任务 →':'再次起飞 →';
  }
  function readInput(){
    const input={};
    for(const code of keys)if(keyMap[code])input[keyMap[code]]=true;
    for(const control of touch)input[control]=true;
    const pads=navigator.getGamepads?navigator.getGamepads():[];
    const pad=Array.from(pads).find(item=>item&&item.connected);
    if(pad){
      input.steer=Math.abs(pad.axes[0])>.15?pad.axes[0]:0;
      input.lift=Math.abs(pad.axes[1]||0)>.15?-pad.axes[1]:0;
      const pressed=index=>!!pad.buttons[index]&&pad.buttons[index].pressed;
      input.accelerate=input.accelerate||pressed(7);
      input.brake=input.brake||pressed(6);
      input.boost=input.boost||pressed(0);
      input.attackLeft=input.attackLeft||pressed(2);input.attackRight=input.attackRight||pressed(1);
      input.up=input.up||pressed(12);input.down=input.down||pressed(13);
      input.left=input.left||pressed(14);input.right=input.right||pressed(15);
      const pause=pressed(9);if(pause&&!previousPadPause)togglePause();previousPadPause=pause;
    }else previousPadPause=false;
    return input;
  }
  function updateMap(){
    const canvas=byId('route-map');const context=canvas.getContext('2d');
    if(mapRace!==race){
      const horizontal=race.segments.map(node=>node.x);const depth=race.segments.map(node=>node.z);
      const minimumX=Math.min(...horizontal);const minimumZ=Math.min(...depth);
      const width=Math.max(...horizontal)-minimumX;const height=Math.max(...depth)-minimumZ;
      const scale=Math.min((canvas.width-36)/width,(canvas.height-36)/height);
      mapLayout={scale,left:(canvas.width-width*scale)/2-minimumX*scale,top:(canvas.height-height*scale)/2-minimumZ*scale};mapRace=race;
    }
    const point=pose=>[mapLayout.left+pose.x*mapLayout.scale,mapLayout.top+pose.z*mapLayout.scale];
    context.clearRect(0,0,canvas.width,canvas.height);context.lineJoin='round';context.lineCap='round';context.beginPath();
    race.segments.forEach((node,index)=>{const [horizontal,vertical]=point(node);if(index)context.lineTo(horizontal,vertical);else context.moveTo(horizontal,vertical);});
    context.strokeStyle='#38576a';context.lineWidth=10;context.stroke();context.strokeStyle='#87c7ce';context.lineWidth=3;context.stroke();
    context.strokeStyle='#ffb469';context.lineWidth=4;
    for(const corner of race.corners){
      const first=Math.floor(corner.entry/race.length*(race.segments.length-1));const last=Math.ceil(corner.exit/race.length*(race.segments.length-1));context.beginPath();
      for(let index=first;index<=last;index++){const [horizontal,vertical]=point(race.segments[index]);if(index===first)context.moveTo(horizontal,vertical);else context.lineTo(horizontal,vertical);}context.stroke();
    }
    const start=point(race.segments[0]);context.fillStyle='#ffffff';context.fillRect(start[0]-5,start[1]-5,10,10);
    for(const aircraft of [...race.riders,race.police]){
      if(aircraft.down>0||aircraft.finished)continue;
      const marker=point(RR.routePose(race.segments,aircraft.distance,aircraft.x));context.beginPath();context.arc(...marker,3.5,0,Math.PI*2);context.fillStyle=aircraft.police?'#ff6476':aircraft.color;context.fill();
    }
    const pose=RR.aircraftPose(race.segments,race);const marker=point(pose);
    context.save();context.translate(...marker);context.rotate(pose.heading);context.beginPath();context.moveTo(0,-9);context.lineTo(6,6);context.lineTo(0,3);context.lineTo(-6,6);context.closePath();context.fillStyle='#d9ff43';context.fill();context.restore();
  }
  function updateHUD(){
    if(!race)return;
    byId('position').innerHTML=race.position+'<span> / 8</span>';
    byId('race-timer').textContent=formatTime(race.time);
    const lap=Math.min(race.laps,Math.floor(race.distance/race.length)+1);
    byId('distance').textContent='圈 '+lap+'/'+race.laps+' · '+(Math.min(race.raceDistance,race.distance)/1000).toFixed(2)+' / '+(race.raceDistance/1000).toFixed(2)+' KM';
    byId('lap-label').textContent=lap+' / '+race.laps+' 圈';
    byId('progress-fill').style.width=clamp(race.distance/race.raceDistance*100,0,100)+'%';
    const health=Math.ceil(race.health/race.maxHealth*100);const nitro=Math.round(race.nitro/race.maxNitro*100);
    byId('health-number').textContent=Math.ceil(race.health)+' / '+race.maxHealth;byId('health-fill').style.width=health+'%';byId('health-fill').style.background=health<30?'#ff6476':'#d9ff43';
    byId('nitro-number').textContent=nitro+'%';byId('nitro-fill').style.width=nitro+'%';
    byId('speed-number').textContent=String(Math.round(race.speed*3.6)).padStart(3,'0');
    byId('gear').textContent=race.boosting?'冲刺':race.speed<1?'悬停':'巡航';
    byId('altitude-value').innerHTML=Math.round(race.altitude)+' <span>M</span>';
    byId('vertical-value').textContent=Math.abs(race.verticalSpeed)<.5?'高度保持':(race.verticalSpeed>0?'↑ ':'↓ ')+Math.abs(race.verticalSpeed).toFixed(1)+' M/S';
    byId('combat-stat').textContent='击落 '+race.knockouts+' · 命中 '+race.hits;
    const obstacle=race.buildings.find(building=>RR.loopDelta(building.distance-race.distance,race.length)>0&&RR.loopDelta(building.distance-race.distance,race.length)<130&&Math.abs(building.x-race.x)*RR.AIRSPACE_HALF_WIDTH<building.width/2+5&&race.altitude>building.bottom-5&&race.altitude<building.height+5);
    const navigation=race.navigation();const corner=navigation.remaining<Math.max(150,race.speed*2.3)?navigation.corner:null;
    const incoming=race.traffic.find(vehicle=>{const gap=RR.loopDelta(vehicle.distance-race.distance,race.length);return gap>0&&gap<170&&Math.abs(vehicle.x-race.x)*RR.AIRSPACE_HALF_WIDTH<vehicle.width/2+12&&Math.abs(vehicle.altitude-race.altitude)<vehicle.height/2+12;});
    byId('race-status').textContent=race.respawnTimer>0?'已坠毁 · '+Math.ceil(race.respawnTimer)+' 秒后自动复活':race.wrongWayTime>0?'逆向飞行 · '+Math.max(0,3-race.wrongWayTime).toFixed(1)+' 秒后强制坠毁':race.arrest>0?'雷达锁定 '+Math.round(race.arrest/3*100)+'%':race.altitude>190?'云顶浓雾 · 越高视野越差 · S 下降':race.cloudCover>.25?'云团遮挡 · 减速观察楼体箭头':incoming?'逆向接近：'+incoming.name+' · 升降或转向避让':corner?'急弯接近 · 看楼体箭头减速转向':obstacle?'楼宇接近 · A/D 转向绕行':race.boosting?'SPRINT / 空格冲刺':race.speed<10?'Shift 加速 · 空格冲刺':'观察楼体箭头 · A/D 手动转向';
    byId('countdown').textContent=race.state==='countdown'?Math.max(1,Math.ceil(race.countdown)):race.respawnTimer>0?Math.ceil(race.respawnTimer):'';
    updateMap();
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
      demo.totalTime+=elapsed;demo.distance+=elapsed*22;demo.speed=55;demo.altitude=130;demo.x=-.13+Math.sin(timestamp*.0001)*.12;demo.lean=0;
      demo.riders.forEach((aircraft,index)=>{aircraft.distance=demo.distance+45+index*65;aircraft.altitude=120+index%3*12;aircraft.speed=55;});demo.police.distance=demo.distance-400;renderer.render(demo,true);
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
