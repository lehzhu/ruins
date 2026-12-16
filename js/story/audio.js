import {frenzyAudio} from './frenzy.js';
// Reuse the station synth for diegetic sounds and layer short pitch sweeps
// over impacts. The AudioContext is opened only on a user gesture.
export function createAudio() {
  let grab,ctx, synth, master, listener;
  function unlock(camera) {
    if (ctx) return ctx.resume();
    listener=camera.position;
    ctx=new AudioContext();
    master=ctx.createGain();
    master.gain.value=.33;
    master.connect(ctx.destination);
    grab=frenzyAudio(ctx,master);
    synth=Station.makeSynth(ctx,master,()=>listener);
    for (const hz of [60,120.4]) {
      const osc=ctx.createOscillator(), vol=ctx.createGain();
      osc.frequency.value=hz;
      vol.gain.value=.035;
      osc.connect(vol).connect(master);
      osc.start();
    }
  }
  function sound(name,pos,vol) { synth?.(name,pos,vol) }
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
  function effect(key) {
    if(key==='eat'||key==='reach') grab?.(key==='eat');
    if(key==='smg') { sound('tube_pop',null,.52); sweep(340,50,.1,.31) }
    if(key==='shotgun') { sound('vend_hit',null,.95); sweep(140,26,.38,.62); sweep(370,90,.13,.22) }
    if(key==='slash') { sweep(770,90,.29,.14); sweep(1640,460,.14,.07) }
    if(key==='toss') sweep(280,110,.18,.08);
    if(key==='burst') {sound('vend_hit',null,1);sweep(165,24,.53,.6);sweep(680,40,.16,.24)}
    if(key==='dose') sweep(120,740,.37,.12);
    if (key==='shot') { sound('tube_pop',null,.9); sweep(170,25,.23,.4) }
    if (key==='hit') sound('prop_bump',null,.7);
    if (key==='growl') { sweep(91,52,.81,.16); sweep(119,41,.99,.09) }
    if (key==='pain') sweep(146,36,.32,.4);
    if (key==='swing') {
      sound('door_push',null,.8);
      sweep(340,51,.18,.19);
      setTimeout(()=>sweep(1270,340,.09,.04),116);
    }
    if (key==='reload') sound('vend_clunk',null,.7);
    if (key==='pickup') sound('button_click',null,.6);
    if (key==='transfer') sound('door_chime',null,.65);
  }
  return {unlock,sound,effect};
}
