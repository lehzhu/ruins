import {play} from './weapon-audio.js';

// Eighth notes, in semitones above D2. Leave space for combat and the
// diegetic flare hiss; each dose borrows the station's two-note warning.
const tracks={
  frenzy:{bpm:156,wave:'sawtooth',decay:.36,notes:[0,0,12,0,1,0,7,1,0,0,12,0,6,5,1,1]},
  resistance:{bpm:88,wave:'triangle',decay:1.4,notes:[0,null,7,null,12,null,null,7,0,null,7,null,13,12,null,null]},
  invisible:{bpm:72,wave:'sine',decay:2.6,notes:[24,null,null,31,null,null,25,null,24,null,null,null,19,null,null,null]},
  flare:{bpm:120,wave:'triangle',decay:.95,notes:[12,19,24,null,28,24,19,null,14,21,26,null,25,24,19,16]}
};

function beat(mode,i) {
  const track=tracks[mode];
  if(!track) {
    // Overlapping ventilation swells, detuned mains hum and distant rail squeal.
    const layers=[
      {wave:'noise',filter:['bandpass',[320,110],.75],a:1.7,d:13,gain:.13},
      {wave:'sine',f:60,a:.8,d:14,gain:.029},
      {wave:'sine',f:[119.4,121],a:1.2,d:11,gain:.013}
    ];
    if(i%4===2) layers.push(
      {wave:'sine',f:[293,277],a:2,d:6,gain:.012,wet:.65},
      {wave:'noise',filter:['bandpass',[870,540],16],a:2.3,d:7,gain:.12,wet:.8});
    return {layers};
  }
  const note=track.notes[i%track.notes.length], layers=[];
  if(note!==null) {
    const f=73.42*2**(note/12), ghost=mode==='invisible';
    layers.push({wave:track.wave,f,a:ghost?.22:.009,d:track.decay,gain:ghost?.031:.12,
      filter:['lowpass',[f*6,f*1.2]],wet:ghost?.18:.1});
  }
  if(mode==='frenzy' || mode==='resistance') {
    if(i%4===0 || (mode==='frenzy' && i%4===2))
      layers.push({wave:'sine',f:[154,45],sweep:.1,a:.003,d:.46,gain:.24});
    if(i%4===1 || i%4===3)
      layers.push({wave:'noise',filter:['bandpass',mode==='frenzy'?3900:650,1],a:.003,d:.17,gain:.09});
  }
  return {layers};
}

export function createScore(chain) {
  const {ctx}=chain;
  let mode, channel, next, index;
  return function update(effect,active) {
    const now=ctx.currentTime, wanted=active?(effect || 'station'):null;
    if(mode!==wanted) {
      // Fade both dry and reverb input, including already queued notes.
      if(channel) for(const node of [channel.bus,channel.send]) node.gain.setTargetAtTime(0,now,.05);
      mode=wanted;
      channel=null;
      if(!active) return;
      channel={ctx,bus:ctx.createGain(),send:ctx.createGain()};
      channel.bus.connect(chain.bus);
      channel.send.connect(chain.send);
      next=now;
      index=0;
    }
    if(!channel) return;
    // Schedule against audio time, never replay a backlog after a stalled frame.
    next=Math.max(next,now);
    while(next<now+.2) {
      play(channel,beat(mode,index++),{when:next});
      next+=tracks[mode]?30/tracks[mode].bpm:3;
    }
  };
}
