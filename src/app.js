(function () {
  'use strict';
  const { Race, TRACKS, UPGRADES, defaultSave, normalizeSave, upgradeCost, buyUpgrade, applyResult, clamp }=RR;
  const byId=id=>document.getElementById(id);
  const storageKey='helirush-save-v1';
  let save=defaultSave();
  let storageAvailable=true;
  try{save=normalizeSave(JSON.parse(localStorage.getItem(storageKey) ?? localStorage.getItem('rr-kobe-save-v1')));}catch{storageAvailable=false;}
  let renderer;
  try{renderer=new RRRenderer(byId('world'));}
  catch(error){
    showGraphicsError('无法启动 3D 画面。请在浏览器设置中开启图形加速，再重新加载。也可以换用支持 WebGL 2 的 Edge、Chrome 或 Firefox。');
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
  let menuReturnFocus='play';
  let starting=false;
  const trackPreviews=new Map();
  const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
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
  function showGraphicsError(message){
    const dialog=byId('graphics-error');
    dialog.hidden=false;byId('graphics-detail').textContent=message;
    for(const child of byId('game-shell').children)child.inert=child!==dialog;
    byId('graphics-retry').focus({preventScroll:true});
  }
  function showScreen(name){
    const changed=screen!==name;
    if(screen==='menu'&&['garage','help'].includes(name))menuReturnFocus=document.activeElement.id||'play';
    screen=name;
    for(const id of ['menu','pause','result','garage','help'])byId(id).hidden=id!==name;
    const playing=['race','pause','result'].includes(name);
    document.body.classList.toggle('racing',playing);
    byId('hud').hidden=!playing;
    byId('touch-controls').hidden=name!=='race';
    document.querySelector('.brandbar').inert=['pause','result','garage','help'].includes(name);
    byId('world').inert=name!=='race';byId('hud').inert=name!=='race';
    clearInput();
    const panel=byId(name)?.querySelector('.panel');
    if(panel&&changed)panel.scrollTop=0;
    const focusId={menu:menuReturnFocus,pause:'resume',result:'result-next',garage:'garage-title',help:'help-title',race:'world'}[name];
    if(focusId&&(changed||name==='menu'||name==='race'))byId(focusId)?.focus({preventScroll:true});
  }
  function updatePilot(){
    const rank=save.wins>=10?'传奇飞行员':save.wins>=3?'王牌飞行员':save.races>=3?'飞行员':'新飞行员';
    byId('pilot-stats').textContent=rank+' · '+money(save.cash)+' · 获胜 '+save.wins+' 次';
    byId('sound').textContent=save.sound?'声音 开':'声音 关';
    byId('sound').setAttribute('aria-pressed',String(save.sound));
    byId('menu-save-status').textContent=storageAvailable?'支持离线游玩，进度保存在本浏览器。':'浏览器无法保存进度，关闭页面后将丢失本次记录。';
  }
  function trackPreview(track){
    if(trackPreviews.has(track.id))return trackPreviews.get(track.id);
    const nodes=RR.makeTrack(track);
    const horizontal=nodes.map(node=>node.x);const vertical=nodes.map(node=>node.z);
    const left=Math.min(...horizontal);const top=Math.min(...vertical);
    const width=Math.max(...horizontal)-left;const height=Math.max(...vertical)-top;
    const scale=Math.min(68/width,44/height);
    const points=nodes.filter((node,index)=>index%3===0||index===nodes.length-1).map(node=>((node.x-left)*scale+(80-width*scale)/2).toFixed(1)+','+((node.z-top)*scale+(56-height*scale)/2).toFixed(1)).join(' ');
    const preview='<svg class="track-shape" viewBox="0 0 80 56" aria-hidden="true"><polyline points="'+points+'" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/></svg>';
    trackPreviews.set(track.id,preview);return preview;
  }
  function renderTracks(){
    const career=byId('mode').value==='career';
    const focusedId=document.activeElement.id;
    byId('track-list').replaceChildren();
    TRACKS.forEach(track=>{
      const button=document.createElement('button');button.className='track-card'+(track.id===trackId?' active':'');button.style.setProperty('--track',track.color);button.setAttribute('aria-pressed',String(track.id===trackId));
      button.id='track-'+track.id;button.disabled=career;
      const record=save.records[track.id+':'+byId('difficulty').value+':3laps:city256'];
      button.innerHTML=trackPreview(track)+'<span class="track-copy"><strong>'+track.name+'</strong><small>'+track.km.toFixed(1)+' 公里 × 3 圈</small>'+(record?'<small>最佳 '+formatTime(record)+'</small>':'')+'</span><svg class="track-check" viewBox="0 0 20 20" aria-hidden="true"><path d="m4 10 4 4 8-8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      button.addEventListener('click',()=>{trackId=track.id;byId('mode').value='quick';demo=new Race({track:trackId,seed:24});renderTracks();});byId('track-list').append(button);
    });
    byId('play').textContent=starting?'正在准备飞行…':career?(save.stage>=6?'重新开始生涯':'开始生涯第 '+(save.stage+1)+' 站'):'开始飞行';
    byId('mode-description').textContent=career?'生涯共 6 站，前三名晋级。赛道按进度自动选择。':'自由选择赛道，跑完三圈结算。奖金可在机库升级。';
    if(focusedId.startsWith('track-')&&!career)byId(focusedId)?.focus({preventScroll:true});
  }
  async function startRace(){
    if(starting)return;
    starting=true;
    const startButtons=['play','restart','result-next'].map(byId);
    for(const button of startButtons){button.disabled=true;button.setAttribute('aria-busy','true');}
    renderTracks();
    try{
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
    }catch{
      toast('未能开始飞行，请重新尝试。若画面没有响应，请重新加载页面。');
    }finally{
      starting=false;
      for(const button of startButtons){button.disabled=false;button.removeAttribute('aria-busy');}
      renderTracks();
    }
  }
  function togglePause(){
    if(!race)return;
    if(screen==='race'){race.pause();showScreen('pause');}
    else if(screen==='pause'){race.resume();showScreen('race');}
    audio.update(race);
  }
  function goMenu(){race=null;audio.update(null);renderTracks();showScreen('menu');}
  function garage(focusUpgrade){
    showScreen('garage');byId('cash').textContent=money(save.cash);byId('upgrade-list').replaceChildren();
    UPGRADES.forEach(upgrade=>{
      const level=save.upgrades[upgrade.id];const row=document.createElement('div');row.className='upgrade';
      const description=document.createElement('div');description.innerHTML='<strong>'+upgrade.name+'</strong><span class="upgrade-level">'+level+' / 3 级</span><small>'+upgrade.detail+'</small>';
      const cost=upgradeCost(save,upgrade.id);
      const action=document.createElement('div');action.className='upgrade-action';
      const button=document.createElement('button');button.id='upgrade-'+upgrade.id;button.className=level>=3?'secondary':'primary';button.textContent=level>=3?'已满级':money(cost)+' 升级';button.disabled=level>=3||save.cash<cost;
      button.setAttribute('aria-label',upgrade.name+'，'+(level>=3?'已满级':'升级需要 '+money(cost)));
      button.addEventListener('click',()=>{if(buyUpgrade(save,upgrade.id)){persist();garage(upgrade.id);audio.event('tick');toast(upgrade.name+'已升至 '+save.upgrades[upgrade.id]+' 级');}});
      action.append(button);
      if(level<3&&save.cash<cost){const note=document.createElement('span');note.textContent='还差 '+money(cost-save.cash);action.append(note);}
      row.append(description,action);byId('upgrade-list').append(row);
    });
    byId('save-status').textContent=(storageAvailable?'进度已保存在本浏览器':'当前浏览器禁用存储，进度仅在本次会话有效')+' · 已飞行 '+save.races+' 次 · 生涯 '+Math.min(save.stage,6)+'/6';
    if(typeof focusUpgrade==='string'){
      const button=byId('upgrade-'+focusUpgrade);
      (button.disabled?byId('garage-title'):button).focus({preventScroll:true});
    }
  }
  function finish(){
    applyResult(save,race);persist();showScreen('result');
    const result=race.result;const champion=race.career&&save.stage===6&&result.qualified;
    byId('result-eyebrow').textContent=champion?'六站生涯已完成':race.career?(result.qualified?'已晋级下一站':'未进入前三名'):(result.completed?'三圈已完成':'本场未完赛');
    byId('result-title').textContent=champion?'生涯通关':result.completed?'第 '+result.position+' 名完赛':result.reason==='busted'?'被空警拦截':'飞行结束';
    byId('result-description').textContent=champion?'全部六站已完成，可以重新开始生涯。':race.career?(result.qualified?'奖金已结算，可以继续下一站。':'生涯需要前三名才能晋级。可以先去机库升级，再挑战本站。'):result.completed?'奖金已结算，可以用于机库升级。':'奖金已结算，可以重新挑战或前往机库。';
    byId('result-stats').innerHTML='<div><small>本场用时</small><strong>'+formatTime(result.time)+'</strong></div><div><small>获得奖金</small><strong>'+money(result.reward)+'</strong></div><div><small>击落 / 命中</small><strong>'+result.knockouts+' / '+result.hits+'</strong></div><div><small>名次</small><strong>'+result.position+' / 8</strong></div>';
    byId('result-next').textContent=race.career&&result.qualified&&!champion?'开始下一站':champion?'重新开始生涯':'再飞一场';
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
    byId('distance').textContent=(Math.min(race.raceDistance,race.distance)/1000).toFixed(2)+' / '+(race.raceDistance/1000).toFixed(2)+' 公里';
    byId('lap-label').textContent=lap+' / '+race.laps+' 圈';
    byId('progress-fill').style.width=clamp(race.distance/race.raceDistance*100,0,100)+'%';
    const health=Math.ceil(race.health/race.maxHealth*100);const nitro=Math.round(race.nitro/race.maxNitro*100);
    const healthState=RR.healthFeedback(race,race.totalTime);
    byId('health-number').textContent=Math.ceil(race.health)+' / '+race.maxHealth;byId('health-fill').style.width=health+'%';
    byId('health-meter').setAttribute('aria-valuenow',String(Math.ceil(race.health)));
    byId('health-damage').style.left=healthState.health+'%';byId('health-damage').style.width=(healthState.trailHealth-healthState.health)+'%';byId('health-damage').style.opacity=String(healthState.opacity);
    byId('nitro-number').textContent=nitro+'%';byId('nitro-fill').style.width=nitro+'%';
    byId('speed-number').textContent=String(Math.round(race.speed*3.6)).padStart(3,'0');
    byId('gear').textContent=race.boosting?'冲刺':race.speed<1?'悬停':'巡航';
    byId('altitude-value').innerHTML=Math.round(race.altitude)+' <span>米</span>';
    byId('vertical-value').textContent=Math.abs(race.verticalSpeed)<.5?'高度保持':(race.verticalSpeed>0?'上升 ':'下降 ')+Math.abs(race.verticalSpeed).toFixed(1)+' 米/秒';
    byId('combat-stat').textContent='击落 '+race.knockouts+' · 命中 '+race.hits;
    const obstacle=race.buildings.find(building=>RR.loopDelta(building.distance-race.distance,race.length)>0&&RR.loopDelta(building.distance-race.distance,race.length)<130&&Math.abs(building.x-race.x)*RR.AIRSPACE_HALF_WIDTH<building.width/2+5&&race.altitude>building.bottom-5&&race.altitude<building.height+5);
    const navigation=race.navigation();const corner=navigation.remaining<Math.max(150,race.speed*2.3)?navigation.corner:null;
    const incoming=race.traffic.find(vehicle=>{const gap=RR.loopDelta(vehicle.distance-race.distance,race.length);return gap>0&&gap<170&&Math.abs(vehicle.x-race.x)*RR.AIRSPACE_HALF_WIDTH<vehicle.width/2+12&&Math.abs(vehicle.altitude-race.altitude)<vehicle.height/2+12;});
    byId('race-status').textContent=race.respawnTimer>0?'已坠毁，'+Math.ceil(race.respawnTimer)+' 秒后复活':race.wrongWayTime>0?'逆行，'+Math.max(0,3-race.wrongWayTime).toFixed(1)+' 秒后坠毁，请掉头或刹停':race.arrest>0?'空警锁定 '+Math.round(race.arrest/3*100)+'%':race.altitude>190?'高空浓雾，按 S 下降':race.cloudCover>.25?'进入云团，请减速观察':incoming?incoming.name+'迎面接近，请升降或转向避让':corner?'前方急弯，看楼体箭头减速转向':obstacle?'前方楼宇，按 A/D 绕行':race.boosting?'正在冲刺，消耗冲刺值':race.speed<10?'Shift 加速，空格冲刺':'看楼体箭头，按 A/D 转向';
    byId('race-status').dataset.warning=String(race.respawnTimer>0||race.wrongWayTime>0||race.arrest>0||race.altitude>190||!!incoming||!!obstacle);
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
      if(!reducedMotion.matches){demo.totalTime+=elapsed;demo.distance+=elapsed*22;demo.x=-.13+Math.sin(timestamp*.0001)*.12;}
      demo.speed=55;demo.altitude=130;demo.lean=0;
      demo.riders.forEach((aircraft,index)=>{aircraft.distance=demo.distance+45+index*65;aircraft.altitude=120+index%3*12;aircraft.speed=55;});demo.police.distance=demo.distance-400;renderer.render(demo,true);
    }
    requestAnimationFrame(frame);
  }
  window.addEventListener('keydown',event=>{
    const dialog=!byId('graphics-error').hidden?byId('graphics-error'):document.querySelector('.modal:not([hidden])');
    if(dialog&&event.code==='Tab'){
      const controls=Array.from(dialog.querySelectorAll('button:not(:disabled), select, a[href], summary')).filter(element=>element.getClientRects().length>0);
      const first=controls[0];const last=controls[controls.length-1];
      if(first&&(!controls.includes(document.activeElement)||(event.shiftKey&&document.activeElement===first)||(!event.shiftKey&&document.activeElement===last))){
        event.preventDefault();(event.shiftKey?last:first).focus();
      }
      return;
    }
    if(event.code==='Escape'&&['help','garage','result'].includes(screen)&&byId('graphics-error').hidden){event.preventDefault();goMenu();return;}
    if(dialog&&dialog.id!=='pause')return;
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
  function toggleSound(){save.sound=!save.sound;audio.start().then(()=>audio.setEnabled(save.sound)).catch(()=>toast('声音未能启动，请确认浏览器允许播放音频。'));persist();}
  function changeCamera(){const name=renderer.cycleCamera();byId('camera').textContent='视角 '+name;byId('camera').setAttribute('aria-label','切换视角，当前为'+name);toast('已切换为'+name+'视角');}
  byId('camera').addEventListener('click',changeCamera);
  window.addEventListener('rr-graphics-lost',()=>{
    if(screen==='race')togglePause();
    showGraphicsError('3D 画面已中断，比赛已暂停。重新加载将返回菜单，不能继续本场比赛。'+(storageAvailable?'已保存的奖金和升级仍会保留。':'当前浏览器无法保存进度，重新加载会丢失本次记录。'));
  });
  byId('graphics-retry').addEventListener('click',()=>location.reload());
  byId('play').addEventListener('click',startRace);byId('pause-button').addEventListener('click',togglePause);byId('resume').addEventListener('click',togglePause);
  byId('restart').addEventListener('click',startRace);byId('quit').addEventListener('click',goMenu);
  byId('result-next').addEventListener('click',startRace);byId('result-menu').addEventListener('click',()=>{goMenu();garage();});
  byId('garage-open').addEventListener('click',garage);byId('garage-close').addEventListener('click',goMenu);
  byId('help-open').addEventListener('click',()=>showScreen('help'));byId('help-close').addEventListener('click',goMenu);
  byId('sound').addEventListener('click',toggleSound);
  byId('fullscreen').addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if(document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen();else toast('当前浏览器不支持全屏，请使用横屏');}catch{toast('浏览器未允许全屏');}});
  document.addEventListener('fullscreenchange',()=>{
    const active=!!document.fullscreenElement;
    byId('fullscreen').textContent=active?'退出全屏':'全屏';
    byId('fullscreen').setAttribute('aria-label',active?'退出全屏':'进入全屏');
    byId('fullscreen').setAttribute('aria-pressed',String(active));
  });
  byId('difficulty').addEventListener('change',renderTracks);
  byId('mode').addEventListener('change',()=>{if(byId('mode').value==='career'){trackId=TRACKS[(save.stage%6)%3].id;demo=new Race({track:trackId});}renderTracks();});
  renderTracks();updatePilot();showScreen('menu');requestAnimationFrame(frame);
})();
