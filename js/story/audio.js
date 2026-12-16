import {frenzyAudio} from './frenzy.js';
import {mix,rooms,sounds} from './weapon-data.js';
import {createChain,play} from './weapon-audio.js';
import {createScore} from './score.js';
// Weapons, reload foley and impacts are layered recipes from weapon-data.js,
// played through a per-location convolution reverb. The station synth still
// covers diegetic props. Everything shares one compressor and ceiling.
// The AudioContext is opened only on a user gesture.
export function createAudio() {
  let grab,ctx, synth, master, listener, chain, score, location=0, nextScare=0;
  function unlock(camera) {
    if (ctx) return ctx.resume();
    listener=camera.position;
    ctx=new AudioContext();
    chain=createChain(ctx,mix,rooms[location]);
    chain.bus.gain.value=mix.weapons;
    master=ctx.createGain();
    master.gain.value=mix.legacy/mix.weapons;
    master.connect(chain.bus);
    grab=frenzyAudio(ctx,master);
    synth=Station.makeSynth(ctx,master,()=>listener);
    score=createScore(chain);
  }
  function room(index) {
    if(index===location) return;
    location=index;
    if(chain && rooms[index]) chain.setRoom(rooms[index]);
  }
  function recipe(name,gain) {
    if(chain && ctx.state==='running') play(chain,sounds[name],{gain});
  }
  // Weapon cues from the viewmodel share this entry point with world props.
  function sound(name,pos,vol) {
    if(sounds[name]) recipe(name,vol);
    else synth?.(name,pos,vol);
  }
  function sweep(from,to,duration,volume) {
    if (!ctx) return;
    const t=ctx.currentTime, osc=ctx.createOscillator(), amp=ctx.createGain();
    osc.type='sawtooth';
    osc.frequency.setValueAtTime(from,t);
    osc.frequency.exponentialRampToValueAtTime(to,t+duration);
    amp.gain.setValueAtTime(volume,t);
    amp.gain.exponentialRampToValueAtTime(.0001,t+duration);
    osc.connect(amp).connect(master);
    osc.start(t); osc.stop(t+duration);
  }
  const direct={shot:'sidearm_fire',smg:'smg_fire',shotgun:'shotgun_fire',slash:'sword_whoosh',swing:'knife_whoosh',
    toss:'grenade_toss',burst:'burst',hit:'hit',sword_hit:'sword_hit',knife_hit:'knife_hit'};
  function effect(key) {
    if(key==='eat'||key==='reach') grab?.(key==='eat');
    if(direct[key]) recipe(direct[key]);
    if(key==='head') { recipe('hit'); sweep(1640,740,.095,.055) }
    if(key==='shield') sweep(530,245,.12,.06);
    if(key==='breakShield') sweep(680,62,.34,.1);
    if(key==='dose') sweep(120,740,.37,.12);
    if (key==='growl') { sweep(91,52,.81,.16); sweep(119,41,.99,.09) }
    if (key==='bite' && ctx) {
      recipe('maw');
      if(ctx.currentTime>=nextScare) {
        recipe('scare');
        nextScare=ctx.currentTime+6;
      }
    }
    if (key==='pickup') sound('button_click',null,.6);
    if (key==='transfer') sound('door_chime',null,.65);
  }
  // One looping hiss for all road flares in earshot. `level` is 0 to 1.
  let hiss;
  function flare(level) {
    if (!ctx || (!hiss && !level)) return;
    if (!hiss) {
      const noise=ctx.createBuffer(1,ctx.sampleRate,ctx.sampleRate), data=noise.getChannelData(0);
      for (let i=0;i<data.length;i++) data[i]=Math.random()*2-1;
      const source=ctx.createBufferSource(), band=ctx.createBiquadFilter();
      hiss=ctx.createGain();
      hiss.gain.value=0;
      source.buffer=noise; source.loop=true;
      band.type='highpass'; band.frequency.value=2600;
      source.connect(band).connect(hiss).connect(master);
      source.start();
    }
    hiss.gain.setTargetAtTime(.11*level,ctx.currentTime,.06);
  }
  return {unlock,sound,effect,room,flare,score:(mode,active)=>score?.(mode,active)};
}
