'use strict';
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const files={swing:'attack.wav',hurt:'hurt.wav',knockout:'knockout.wav',crash:'eliminated.wav'};
const samples={};
for(const [type,file] of Object.entries(files)){
  const bytes=fs.readFileSync(path.join(root,'assets/audio',file));
  if(bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WAVE')throw new Error('Expected PCM WAV: '+file);
  samples[type]=bytes.toString('base64');
}
fs.writeFileSync(path.join(root,'assets/audio/samples.js'),"'use strict';\nwindow.RRAudioSamples=Object.freeze("+JSON.stringify(samples)+');\n');
console.log('Bundled four WAV effects for HTTP and file:// playback.');
