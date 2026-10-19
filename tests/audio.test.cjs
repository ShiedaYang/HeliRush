'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const files={swing:'assets/audio/attack.wav',hurt:'assets/audio/hurt.wav',knockout:'assets/audio/knockout.wav',crash:'assets/audio/eliminated.wav'};
const flush=()=>new Promise(resolve=>setImmediate(resolve));

function fixture(fetchAsset,decodeAsset,options={}){
  const requests=[];const sources=[];const oscillators=[];const warnings=[];
  const parameter=()=>({value:0,setTargetAtTime(value){this.value=value;},setValueAtTime(value){this.value=value;},exponentialRampToValueAtTime(value){this.value=value;}});
  const node=()=>({connect(target){this.target=target;},disconnect(){this.disconnected=true;},start(){this.started=true;},stop(){this.stopped=true;}});
  class AudioContext {
    constructor(){this.currentTime=0;this.destination={};this.state='suspended';}
    async resume(){this.state='running';}
    createGain(){return {...node(),gain:parameter()};}
    createOscillator(){const oscillator={...node(),frequency:parameter()};oscillators.push(oscillator);return oscillator;}
    createBiquadFilter(){return {...node(),frequency:parameter()};}
    createBufferSource(){const source=node();sources.push(source);return source;}
    async decodeAudioData(bytes){return decodeAsset?decodeAsset(bytes):{bytes};}
  }
  const context={window:{AudioContext,...options},atob,console:{warn(...details){warnings.push(details);}},fetch:async url=>{
    requests.push(url);
    if(fetchAsset)return fetchAsset(url);
    const bytes=fs.readFileSync(path.join(__dirname,'..',url));
    return {ok:true,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
  }};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/audio.js'),'utf8'),context);
  return {audio:new context.window.RRAudio(),requests,sources,oscillators,warnings,window:context.window};
}

test('provided attack, hurt, knockout and elimination assets replace the corresponding effects',async()=>{
  const {audio,requests,sources,oscillators}=fixture();await audio.start();await flush();
  for(const [type,file] of Object.entries(files)){
    audio.event(type);await flush();const source=sources.at(-1);
    assert.ok(source.started);assert.equal(source.target,audio.master);
    assert.deepEqual(Buffer.from(source.buffer.bytes),fs.readFileSync(path.join(__dirname,'..',file)));
  }
  assert.deepEqual(requests,Object.values(files));assert.equal(oscillators.length,1);
  audio.event('hit');await flush();assert.equal(sources.length,4);assert.equal(oscillators.length,1);
});

test('preload and decoded buffers are reused across starts and attacks',async()=>{
  const {audio,requests,sources}=fixture();await audio.start();await flush();await audio.start();
  audio.event('swing');await flush();audio.event('swing');await flush();
  assert.equal(requests.length,4);assert.equal(sources.length,2);
  assert.equal(sources[0].buffer,sources[1].buffer);assert.ok(sources[0].stopped);
  sources[0].onended();assert.equal(audio.sampleSources.get('swing'),sources[1]);assert.ok(sources[0].disconnected);
  sources[1].onended();assert.equal(audio.sampleSources.size,0);
});

test('different effects can overlap, but elimination stops other voices and survives the respawn wait',async()=>{
  const {audio,sources}=fixture();await audio.start();await flush();
  audio.event('swing');audio.event('hurt');await flush();assert.equal(audio.sampleSources.size,2);
  audio.event('crash');await flush();assert.ok(sources[0].stopped);assert.ok(sources[1].stopped);
  assert.equal(audio.sampleSources.size,1);assert.ok(audio.sampleSources.has('crash'));
  audio.update({state:'running',respawnTimer:3,speed:0});
  assert.equal(sources[2].stopped,undefined);assert.equal(audio.engineGain.gain.value,0);
});

test('mute stops playback and prevents stale samples from returning after unmute',async()=>{
  let release;
  const waiting=new Promise(resolve=>{release=resolve;});
  const {audio,sources}=fixture(async()=>{await waiting;return {ok:true,arrayBuffer:async()=>new ArrayBuffer(8)};});
  await audio.start();audio.event('swing');audio.setEnabled(false);audio.setEnabled(true);release();await flush();
  assert.equal(sources.length,0);
  audio.event('hurt');await flush();assert.equal(sources.length,1);
  audio.setEnabled(false);assert.ok(sources[0].stopped);assert.equal(audio.master.gain.value,0);
  audio.event('crash');await flush();assert.equal(sources.length,1);
  audio.setEnabled(true);assert.equal(audio.master.gain.value,.23);
});

test('pause, menu and a new countdown stop clips without affecting subsequent playback',async()=>{
  const {audio,sources}=fixture();await audio.start();await flush();
  for(const race of [null,{state:'paused'},{state:'countdown'}]){
    audio.event('knockout');await flush();const source=sources.at(-1);
    audio.update(race);assert.ok(source.stopped);assert.equal(audio.sampleSources.size,0);
  }
  audio.event('swing');await flush();assert.ok(sources.at(-1).started);assert.equal(sources.at(-1).stopped,undefined);
});

test('pausing while a clip is loading cancels its delayed playback',async()=>{
  let release;
  const waiting=new Promise(resolve=>{release=resolve;});
  const {audio,sources}=fixture(async()=>{await waiting;return {ok:true,arrayBuffer:async()=>new ArrayBuffer(8)};});
  await audio.start();audio.event('hurt');audio.update({state:'paused'});release();await flush();
  assert.equal(sources.length,0);
});

test('asset or decoding failures do not break the engine or remaining synthetic cues',async()=>{
  for(const failure of ['http','network','decode']){
    const {audio,sources,oscillators}=fixture(async()=>{
      if(failure==='network')throw new Error('offline');
      return {ok:failure!=='http',arrayBuffer:async()=>new ArrayBuffer(8)};
    },failure==='decode'?async()=>{throw new Error('invalid codec');}:null);
    await audio.start();
    audio.event('swing');await flush();assert.equal(sources.length,0);assert.equal(audio.enabled,true);
    for(const type of ['tick','go','pickup','finish'])audio.event(type);
    assert.equal(oscillators.length,5);
    audio.update({state:'running',respawnTimer:0,speed:50,boosting:false});assert.ok(audio.engineGain.gain.value>0);
  }
});

test('sound remains optional on browsers without Web Audio',async()=>{
  const context={window:{}};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/audio.js'),'utf8'),context);
  const audio=new context.window.RRAudio();await audio.start();
  for(const type of Object.keys(files))audio.event(type);
  audio.update(null);audio.setEnabled(false);assert.equal(audio.context,null);
});

test('the local server serves all four WAV effects with audio MIME types',async()=>{
  let handler;
  const server={listen(){},on(){}};
  const requireServer=name=>name==='node:http'?{createServer(callback){handler=callback;return server;}}:require(name);
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../tools/server.cjs'),'utf8'),{
    require:requireServer,__dirname:path.join(__dirname,'../tools'),process:{env:{}},console,URL
  });
  for(const file of Object.values(files)){
    await new Promise((resolve,reject)=>handler({url:'/'+file,method:'GET'},{
      writeHead(status,headers){
        try{assert.equal(status,200);assert.equal(headers['Content-Type'],'audio/wav');}catch(error){reject(error);}
      },
      end(bytes){try{assert.deepEqual(bytes,fs.readFileSync(path.join(__dirname,'..',file)));resolve();}catch(error){reject(error);}}
    }));
  }
});

function embeddedSamples(){
  const context={window:{}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../assets/audio/samples.js'),'utf8'),context);
  return context.window.RRAudioSamples;
}

test('every effect is a nonempty 48 kHz mono 16-bit PCM WAV and matches the offline bundle',()=>{
  const samples=embeddedSamples();
  for(const [type,file] of Object.entries(files)){
    const bytes=fs.readFileSync(path.join(__dirname,'..',file));
    assert.deepEqual(Buffer.from(samples[type],'base64'),bytes);
    assert.equal(bytes.toString('ascii',0,4),'RIFF');assert.equal(bytes.toString('ascii',8,12),'WAVE');
    let formatFound=false;let dataFound=false;
    for(let offset=12;offset+8<=bytes.length;){
      const chunk=bytes.toString('ascii',offset,offset+4);const size=bytes.readUInt32LE(offset+4);const payload=offset+8;
      if(chunk==='fmt '){
        assert.equal(bytes.readUInt16LE(payload),1);assert.equal(bytes.readUInt16LE(payload+2),1);
        assert.equal(bytes.readUInt32LE(payload+4),48000);assert.equal(bytes.readUInt16LE(payload+14),16);formatFound=true;
      }
      if(chunk==='data'){
        assert.ok(size>4800);assert.ok(payload+size<=bytes.length);
        let peak=0;for(let position=payload;position<payload+size;position+=2)peak=Math.max(peak,Math.abs(bytes.readInt16LE(position)));
        assert.ok(peak>500,'effect must contain audible samples');dataFound=true;
      }
      offset=payload+size+(size%2);
    }
    assert.ok(formatFound);assert.ok(dataFound);
  }
});

test('double-click file:// startup decodes embedded effects without forbidden fetch requests',async()=>{
  const samples=embeddedSamples();
  const {audio,requests,sources,warnings}=fixture(async()=>{throw new Error('file:// fetch blocked by CORS');},null,{
    location:{protocol:'file:'},RRAudioSamples:samples
  });
  await audio.start();await flush();
  for(const [type,file] of Object.entries(files)){
    audio.event(type);await flush();
    assert.deepEqual(Buffer.from(sources.at(-1).buffer.bytes),fs.readFileSync(path.join(__dirname,'..',file)));
  }
  assert.equal(requests.length,0);assert.equal(warnings.length,0);assert.equal(audio.sampleErrors.size,0);
});

test('HTTP startup also uses the offline bundle without downloading effects again',async()=>{
  const {audio,requests,sources}=fixture(async()=>{throw new Error('offline');},null,{
    location:{protocol:'http:'},RRAudioSamples:embeddedSamples()
  });
  await audio.start();audio.event('swing');await flush();
  assert.equal(requests.length,0);assert.equal(sources.length,1);
});

test('missing file:// bundle reports errors and can recover instead of permanently caching silence',async()=>{
  const {audio,requests,sources,warnings,window}=fixture(null,null,{location:{protocol:'file:'}});
  await audio.start();await flush();
  assert.equal(requests.length,0);assert.equal(audio.sampleErrors.size,4);assert.equal(warnings.length,4);
  assert.equal(audio.samples.size,0);
  window.RRAudioSamples=embeddedSamples();audio.event('swing');await flush();
  assert.equal(sources.length,1);assert.equal(audio.sampleErrors.has('swing'),false);
});

test('a failed HTTP request is reported and retried on the next playback attempt',async()=>{
  let available=false;
  const {audio,sources,warnings}=fixture(async()=>({ok:available,arrayBuffer:async()=>new ArrayBuffer(8)}));
  await audio.start();await flush();assert.equal(audio.samples.size,0);assert.equal(warnings.length,4);
  available=true;audio.event('hurt');await flush();assert.equal(sources.length,1);assert.equal(audio.sampleErrors.has('hurt'),false);
});

test('game entry point loads the offline bundle before the audio engine and application',()=>{
  const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
  const bundle=html.indexOf('src="assets/audio/samples.js');
  assert.ok(bundle>0);assert.ok(bundle<html.indexOf('src="src/audio.js'));assert.ok(bundle<html.indexOf('src="src/app.js'));
});
