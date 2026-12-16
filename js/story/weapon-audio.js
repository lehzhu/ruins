// Shared audio base: a recipe player for layered one-shots, a generated
// convolution reverb per location and a gentle master compressor with a
// ceiling. Works on AudioContext and OfflineAudioContext alike, so the mix
// can be measured offline.
const noises=new WeakMap();
function noise(ctx) {
  if(!noises.has(ctx)) {
    const buffer=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate), d=buffer.getChannelData(0);
    for(let i=0;i<d.length;i++) d[i]=Math.random()*2-1;
    noises.set(ctx,buffer);
  }
  return noises.get(ctx);
}

// Exponentially decaying noise, darker as it rings, with a few early slaps.
export function impulse(ctx,room) {
  const rate=ctx.sampleRate, length=Math.ceil(rate*(room.rt+.1));
  const buffer=ctx.createBuffer(2,length,rate);
  let seed=room.seed||7;
  const random=()=>((seed=seed*48271%2147483647)/2147483647)*2-1;
  for(let ch=0;ch<2;ch++) {
    const d=buffer.getChannelData(ch);
    let low=0, sub=0;
    for(let i=0;i<length;i++) {
      const t=i/rate;
      // One-pole lowpass whose cutoff falls from `bright` to `dark`.
      const cutoff=room.dark+(room.bright-room.dark)*Math.exp(-t*5/room.rt);
      const k=1-Math.exp(-2*Math.PI*cutoff/rate);
      const n=random();
      low+=(n-low)*k;
      sub+=(n-sub)*.012;
      const build=Math.min(1,t/room.rise);
      d[i]=(low+sub*room.boom)*build*Math.exp(-6.9*t/room.rt);
    }
    for(const [time,level] of room.taps) {
      const at=Math.floor((time*(ch?1.07:1))*rate);
      for(let i=0;i<220 && at+i<length;i++) d[at+i]+=level*random()*Math.exp(-i/50);
    }
    let peak=0;
    for(let i=0;i<length;i++) peak=Math.max(peak,Math.abs(d[i]));
    for(let i=0;i<length;i++) d[i]*=room.level/peak;
  }
  return buffer;
}

export function createChain(ctx,mix,room,destination=ctx.destination) {
  const bus=ctx.createGain(), comp=ctx.createDynamicsCompressor(), makeup=ctx.createGain();
  const limit=ctx.createDynamicsCompressor(), ceiling=ctx.createWaveShaper();
  const send=ctx.createGain(), delay=ctx.createDelay(.2), verb=ctx.createConvolver(), wet=ctx.createGain(), dark=ctx.createBiquadFilter();
  const set=(node,values)=>{for(const k in values) node[k].value=values[k]};
  set(comp,mix.compressor);
  set(limit,mix.limiter);
  makeup.gain.value=mix.makeup;
  // Soft ceiling: linear below the knee, then an asymptote at `ceiling`.
  const curve=new Float32Array(4097), {knee,ceiling:top}=mix.clip;
  for(let i=0;i<curve.length;i++) {
    const x=i/2048-1, a=Math.abs(x);
    curve[i]=Math.sign(x)*(a<knee ? a : knee+(top-knee)*Math.tanh((a-knee)/(top-knee)));
  }
  ceiling.curve=curve;
  ceiling.oversample='2x';
  dark.type='lowpass';
  verb.normalize=false;
  bus.connect(comp).connect(makeup).connect(limit).connect(ceiling).connect(destination);
  send.connect(delay).connect(verb).connect(dark).connect(wet).connect(bus);
  function setRoom(r) {
    verb.buffer=impulse(ctx,r);
    delay.delayTime.value=r.pre;
    dark.frequency.value=r.bright;
    wet.gain.value=mix.wet;
  }
  setRoom(room);
  return {bus,send,setRoom,ctx};
}

// Play one recipe: {gain, vary:{pitch,gain}, layers:[...]}.
// Layer: {wave:'sine'|'triangle'|'square'|'sawtooth'|'noise', at, f:[from,to],
//   sweep, filter:[type,[from,to]|hz,q], a, d, gain, wet}
// `a` is the attack and `d` the time to fall 60 dB, both in seconds.
export function play(chain,recipe,{when,gain=1,random=Math.random}={}) {
  const {ctx}=chain, start=(when??ctx.currentTime)+.002;
  const vary=recipe.vary||{};
  const pitch=1+(vary.pitch||0)*(random()*2-1);
  const level=gain*(recipe.gain??1)*(1+(vary.gain||0)*(random()*2-1));
  let end=start;
  for(const layer of recipe.layers) {
    const t=start+(layer.at||0), a=layer.a??.002, d=layer.d;
    const amp=ctx.createGain(), peak=level*layer.gain*(1+.06*(random()*2-1));
    let source;
    if(layer.wave==='noise') {
      source=ctx.createBufferSource();
      source.buffer=noise(ctx);
      source.loop=true;
      source.start(t,random()*1.5);
    } else {
      source=ctx.createOscillator();
      source.type=layer.wave;
      const [from,to=from]=[].concat(layer.f);
      source.frequency.setValueAtTime(from*pitch,t);
      if(to!==from) source.frequency.exponentialRampToValueAtTime(to*pitch,t+(layer.sweep??d));
      source.start(t);
    }
    source.stop(t+a+d+.03);
    let node=source;
    if(layer.filter) {
      const [type,hz,q=.7]=layer.filter, filter=ctx.createBiquadFilter();
      const [from,to=from]=[].concat(hz);
      filter.type=type;
      filter.Q.value=q;
      filter.frequency.setValueAtTime(from*pitch,t);
      if(to!==from) filter.frequency.exponentialRampToValueAtTime(to*pitch,t+a+d*.8);
      node=node.connect(filter);
    }
    amp.gain.setValueAtTime(0,t);
    amp.gain.linearRampToValueAtTime(peak,t+a);
    amp.gain.exponentialRampToValueAtTime(peak*.001,t+a+d);
    amp.gain.setValueAtTime(0,t+a+d+.005);
    node.connect(amp).connect(chain.bus);
    if(layer.wet) {
      const share=ctx.createGain();
      share.gain.value=layer.wet;
      amp.connect(share).connect(chain.send);
    }
    end=Math.max(end,t+a+d);
  }
  return end;
}
