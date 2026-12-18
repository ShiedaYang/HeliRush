(function () {
  'use strict';
  const SAMPLE_FILES={swing:'assets/audio/attack.wav',hurt:'assets/audio/hurt.wav',knockout:'assets/audio/knockout.wav',crash:'assets/audio/eliminated.wav'};
  class AudioEngine {
    constructor() { this.enabled=true;this.context=null;this.master=null;this.engine=null;this.engineGain=null;this.samples=new Map();this.sampleErrors=new Map();this.sampleSources=new Map();this.sampleGeneration=0; }
    async start() {
      try {
        if(!this.context){
          const Context=window.AudioContext||window.webkitAudioContext;
          if(!Context)return;
          this.context=new Context();this.master=this.context.createGain();this.master.gain.value=.23;this.master.connect(this.context.destination);
          this.engine=this.context.createOscillator();this.engine.type='triangle';this.engineGain=this.context.createGain();this.engineGain.gain.value=0;
          const filter=this.context.createBiquadFilter();filter.type='lowpass';filter.frequency.value=400;
          this.engine.connect(filter);filter.connect(this.engineGain);this.engineGain.connect(this.master);this.engine.start();
        }
        for(const type of Object.keys(SAMPLE_FILES))this.loadSample(type);
        await this.context.resume();
      }catch{ this.enabled=false; }
    }
    setEnabled(enabled) {this.enabled=enabled;if(!enabled)this.stopSamples();if(this.master)this.master.gain.setTargetAtTime(enabled?.23:0,this.context.currentTime,.05);}
    loadSample(type) {
      if(!this.context||!SAMPLE_FILES[type])return Promise.resolve(null);
      if(!this.samples.has(type)){
        const context=this.context;
        this.samples.set(type,(async()=>{
          const embedded=window.RRAudioSamples&&window.RRAudioSamples[type];
          let bytes;
          if(embedded)bytes=Uint8Array.from(atob(embedded),character=>character.charCodeAt(0)).buffer;
          else{
            if(window.location&&window.location.protocol==='file:')throw new Error('Offline audio bundle is missing. Reload the page or rebuild assets/audio/samples.js.');
            const response=await fetch(SAMPLE_FILES[type],{cache:'no-cache'});
            if(!response.ok)throw new Error('Audio asset unavailable: '+SAMPLE_FILES[type]);
            bytes=await response.arrayBuffer();
          }
          const buffer=await context.decodeAudioData(bytes);
          this.sampleErrors.delete(type);
          return buffer;
        })().catch(error=>{
          this.samples.delete(type);this.sampleErrors.set(type,error);
          console.warn('HeliRush audio failed: '+type,error);
          return null;
        }));
      }
      return this.samples.get(type);
    }
    async playSample(type) {
      if(!this.context||!this.enabled)return;
      const generation=this.sampleGeneration;
      const buffer=await this.loadSample(type);
      if(!buffer||!this.enabled||generation!==this.sampleGeneration)return;
      const previous=this.sampleSources.get(type);
      if(previous)previous.stop();
      const source=this.context.createBufferSource();source.buffer=buffer;source.connect(this.master);
      this.sampleSources.set(type,source);
      source.onended=()=>{source.disconnect();if(this.sampleSources.get(type)===source)this.sampleSources.delete(type);};
      source.start();
      return source;
    }
    stopSamples() {
      this.sampleGeneration++;
      for(const source of this.sampleSources.values())source.stop();
      this.sampleSources.clear();
    }
    tone(frequency,duration,type='square',volume=.25,ending) {
      if(!this.context||!this.enabled)return;
      const oscillator=this.context.createOscillator();const gain=this.context.createGain();const now=this.context.currentTime;
      oscillator.type=type;oscillator.frequency.setValueAtTime(frequency,now);if(ending)oscillator.frequency.exponentialRampToValueAtTime(ending,now+duration);
      gain.gain.setValueAtTime(volume,now);gain.gain.exponentialRampToValueAtTime(.001,now+duration);oscillator.connect(gain);gain.connect(this.master);oscillator.start(now);oscillator.stop(now+duration);
      oscillator.onended=()=>{oscillator.disconnect();gain.disconnect();};
    }
    event(type) {
      if(SAMPLE_FILES[type]){if(type==='crash')this.stopSamples();this.playSample(type);return;}
      if(type==='go')this.tone(680,.6,'square',.3,1000);
      else if(type==='tick')this.tone(440,.12,'square',.16);
      else if(type==='pickup')this.tone(580,.25,'sine',.3,1160);
      else if(type==='finish')this.tone(700,.65,'triangle',.4,1400);
    }
    update(race) {
      if(!this.context)return;
      if(!race||race.state==='paused'||race.state==='countdown')this.stopSamples();
      const now=this.context.currentTime;const active=race&&race.state==='running'&&!(race.respawnTimer>0);
      this.engine.frequency.setTargetAtTime(active?78+race.speed*.18+(race.boosting?9:0):78,now,.06);
      this.engineGain.gain.setTargetAtTime(active?.13+Math.sin(now*25)*.035:0,now,.025);
    }
  }
  window.RRAudio=AudioEngine;
})();
