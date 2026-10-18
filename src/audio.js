(function () {
  'use strict';
  class AudioEngine {
    constructor() { this.enabled=true;this.context=null;this.master=null;this.engine=null;this.engineGain=null; }
    async start() {
      try {
        if(!this.context){
          const Context=window.AudioContext||window.webkitAudioContext;
          if(!Context)return;
          this.context=new Context();this.master=this.context.createGain();this.master.gain.value=.23;this.master.connect(this.context.destination);
          this.engine=this.context.createOscillator();this.engine.type='sawtooth';this.engineGain=this.context.createGain();this.engineGain.gain.value=0;
          const filter=this.context.createBiquadFilter();filter.type='lowpass';filter.frequency.value=400;
          this.engine.connect(filter);filter.connect(this.engineGain);this.engineGain.connect(this.master);this.engine.start();
        }
        await this.context.resume();
      }catch{ this.enabled=false; }
    }
    setEnabled(enabled) {this.enabled=enabled;if(this.master)this.master.gain.setTargetAtTime(enabled?.23:0,this.context.currentTime,.05);}
    tone(frequency,duration,type='square',volume=.25,ending) {
      if(!this.context||!this.enabled)return;
      const oscillator=this.context.createOscillator();const gain=this.context.createGain();const now=this.context.currentTime;
      oscillator.type=type;oscillator.frequency.setValueAtTime(frequency,now);if(ending)oscillator.frequency.exponentialRampToValueAtTime(ending,now+duration);
      gain.gain.setValueAtTime(volume,now);gain.gain.exponentialRampToValueAtTime(.001,now+duration);oscillator.connect(gain);gain.connect(this.master);oscillator.start(now);oscillator.stop(now+duration);
      oscillator.onended=()=>{oscillator.disconnect();gain.disconnect();};
    }
    event(type) {
      if(type==='go')this.tone(680,.6,'square',.3,1000);
      else if(type==='tick')this.tone(440,.12,'square',.16);
      else if(type==='hit'||type==='hurt')this.tone(140,.12,'sawtooth',.5,38);
      else if(type==='crash')this.tone(90,.65,'sawtooth',.7,20);
      else if(type==='knockout')this.tone(320,.4,'triangle',.5,880);
      else if(type==='swing')this.tone(170,.1,'triangle',.16,65);
      else if(type==='finish')this.tone(700,.65,'triangle',.4,1400);
    }
    update(race) {
      if(!this.context)return;
      const now=this.context.currentTime;const active=race&&race.state==='running';
      this.engine.frequency.setTargetAtTime(active?38+race.speed*2.4+(race.boosting?25:0):35,now,.06);
      this.engineGain.gain.setTargetAtTime(active?.11+race.speed*.0007:0,now,.08);
    }
  }
  window.RRAudio=AudioEngine;
})();
