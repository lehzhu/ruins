import {slots,owns} from './equipment.js';
import {flarePower} from './abilities.js';
import {bosses,createGame,mapForWave,nearbyStation} from './sim.js';
import {maps} from './map.js';
import {createRenderer} from './render.js';
import {createAudio} from './audio.js';
import {$,hud,shop} from './hud.js';
import {lobby} from './lobby.js';
import {playOpening} from './opening.js';

const canvas=$('view'), sound=createAudio();
const renderer=createRenderer(canvas,sound.sound);
const picker=document.querySelector('.picker');
const demo=new URLSearchParams(location.search).has('demo');
let id, solo, state, previous, opening, finished=false, screen='start';
let yaw=maps[0].home.yaw, pitch=0, zoom=false, fire=false, impulses={}, mapIndex=0;
const keys=new Set();
const aiming=()=>{
  const me=state?.players.find(p=>p.id===id);
  return (zoom || keys.has('KeyE')) && me?.weapon!=='sword' && me?.weapon!=='flame' && me?.effect!=='frenzy';
};
const fx={kick:0,swing:0,slash:0,toss:0,hurt:0,hit:0,gain:0};
const controls=()=>state && !finished && !screen;
let captured=false, resumeOnRelease=false;

function resetInput(){
  keys.clear();
  zoom=fire=false;
  impulses={};
}
function show(next) {
  screen=next;
  resetInput();
  const front=['start','connect','browse','room'].includes(next);
  $('menu').hidden=!front;
  $('overlay').hidden=!next || front;
  $('hud').hidden=front || !!next;
  document.body.classList.toggle('recording',!next);
  for (const section of document.querySelectorAll('section')) section.hidden=section.id!==next;
  $('error').textContent='';
  if (next==='start') $('start').insertBefore(picker,$('start').querySelector('.actions'));
  if (next==='connect') $('selection').append(picker);
  if (next==='browse') $('onlineSelection').append(picker);
  if (next==='help') {
    $('resume').textContent=state?'Resume':'Back';
    $('help').querySelector('.quit').hidden=!state;
    $('pauseLabel').textContent=state?(solo?'Paused':'Co-op • Run continues'):'PATH 2067';
  }
  if (next) {
    captured=false;
    if (document.pointerLockElement) document.exitPointerLock();
  }
}
function lock() {
  try { canvas.requestPointerLock()?.catch(()=>{}) } catch {}
}
function resume() {
  if (!state) return show('start');
  show('');
  lock();
}
function begin(chosen,snapshot) {
  if (finished) return;
  if (!state) {
    id=chosen;
    if (!snapshot) {
      solo=createGame([id],Math.random,demo?1:null);
      $('hud').classList.toggle('demo',demo);
    }
    if (solo && !demo) {
      show('opening');
      opening=playOpening(()=>show(''));
    } else show('');
  }
  state=snapshot || solo.state;
}
function finish(won,reason) {
  finished=true;
  const p=state.players.find(p=>p.id===id);
  show('end');
  $('result').textContent=reason || (won?'SURVIVED':'SIGNAL LOST');
  $('stats').textContent='Round '+state.wave+' / 10   ·   '+p.kills+' kills   ·   '+p.headshots+' headshot kills   ·   '+p.points+' points';
}
const send=lobby(show,()=>sound.unlock(renderer.camera),lock,begin,()=>{
  if (state && !finished) finish(false,'DISCONNECTED');
  return finished;
});
$('controls').onclick=()=>show('help');
$('opening').onclick=canvas.onclick=()=>{
  // While the pointer is locked, even clicks over the skip button go to the canvas.
  if (screen!=='opening') return;
  opening.skip();
  if (!document.pointerLockElement) lock();
};
$('resume').onclick=$('close').onclick=resume;
document.querySelectorAll('.quit').forEach(b=>b.onclick=()=>location.reload());

if (demo) {
  let row, back;
  for (let wave=1;wave<=10;wave++) {
    const map=mapForWave(wave);
    if (wave===1 || map!==mapForWave(wave-1)) {
      const label=document.createElement('strong');
      label.textContent=maps[map].name;
      row=document.createElement('div');
      row.className='actions';
      $('rounds').append(label,row);
    }
    const button=document.createElement('button');
    button.textContent=String(wave);
    if (bosses[wave]) button.append(' - Boss');
    button.onclick=()=>{
      solo=createGame([id],Math.random,wave);
      state=solo.state;
      finished=false;
      previous=null;
      nextGrowl=0;
      lastBurst=-1;
      yaw=maps[map].home.yaw;
      pitch=0;
      for (const key in fx) fx[key]=0;
      resume();
    };
    row.append(button);
  }
  $('cancelJump').onclick=()=>back ? show(back) : resume();
  addEventListener('keydown',e=>{
    if (e.code!=='KeyJ' || e.repeat || !solo) return;
    if (screen==='stages') return $('cancelJump').click();
    back=screen;
    show('stages');
    $('rounds').querySelectorAll('button')[state.wave-1].focus();
  });
}

function input() {
  const down=k=>Number(keys.has(k));
  const command={yaw,pitch,forward:down('KeyW')-down('KeyS'),strafe:down('KeyD')-down('KeyA'),
    sprint:keys.has('ShiftLeft') || keys.has('ShiftRight'),fire,...impulses};
  impulses={};
  return command;
}
setInterval(()=>{
  if (state && !solo && !finished) send(input());
},1000/30);

function supplies() {
  const me=state.players.find(p=>p.id===id);
  if (!me.hp || !nearbyStation(me,state.map)) return;
  show('shop'); shop(me);
}
document.querySelectorAll('[data-buy]').forEach(b=>b.onclick=()=>{
  const command={yaw,pitch,buy:b.dataset.buy};
  if (solo) {
    solo.step(.001,{[id]:command});
    shop(state.players[0]);
  } else send(command);
});
addEventListener('keydown',e=>{
  if (e.repeat) return;
  if (screen==='opening') {
    if (['Space','Enter','Escape'].includes(e.code)) {
      e.preventDefault();
      opening.skip();
    }
    return;
  }
  if (e.code==='Escape') {
    // Never reacquire the pointer while the browser's unlock key is down.
    e.preventDefault();
    if (screen==='help' || screen==='shop' || screen==='stages') resumeOnRelease=true;
    else if (controls()) show('help');
    return;
  }
  if (screen==='shop' && e.code==='KeyX') return resume();
  if (!controls()) return;
  if (e.code==='KeyX') return supplies();
  if (e.code==='KeyF') impulses.light=true;
  if (e.code==='KeyR') impulses.reload=true;
  if (e.code==='KeyG') impulses.toss=true;
  if (e.code==='KeyQ') impulses.use=true;
  if (/^Digit[1-5]$/.test(e.code)) impulses.equip=slots[Number(e.code[5])-1];
  if (e.code==='KeyV') impulses.melee=true;
  keys.add(e.code);
});
addEventListener('keyup',e=>{
  keys.delete(e.code);
  if (e.code==='Escape' && resumeOnRelease) {
    resumeOnRelease=false;
    if (screen==='stages') return $('cancelJump').click();
    if (screen==='help' || screen==='shop') resume();
  }
});
canvas.onwheel=e=>{
  if(!controls() || !e.deltaY) return;
  e.preventDefault();
  const me=state.players.find(p=>p.id===id);
  const available=slots.filter(key=>owns(me,key));
  impulses.equip=available[(available.indexOf(impulses.equip||me.weapon)+Math.sign(e.deltaY)+available.length)%available.length];
};
canvas.oncontextmenu=e=>e.preventDefault();
canvas.onmousedown=e=>{
  if (!controls()) return;
  if (!document.pointerLockElement) lock();
  if (e.button===0) fire=impulses.fire=impulses.grab=true;
  if (e.button===2) zoom=true;
};
addEventListener('mouseup',e=>{
  if (e.button===0) fire=false;
  if (e.button===2) zoom=false;
});
addEventListener('mousemove',e=>{
  if (!controls() || (!document.pointerLockElement && !e.buttons)) return;
  const k=aiming() ? .0012 : .0022;
  yaw-=e.movementX*k;
  pitch=Math.max(-1.5,Math.min(1.5,pitch-e.movementY*k));
});
document.addEventListener('pointerlockchange',()=>{
  const lost=captured && !document.pointerLockElement;
  captured=document.pointerLockElement===canvas;
  if (lost && controls()) show('help');
});
window.addEventListener('blur',()=>{
  resumeOnRelease=false;
  resetInput();
  if (controls() && solo) show('help');
});

let nextGrowl=0, lastBurst=-1;
function feedback(p,dt) {
  for (const [key,length] of Object.entries({kick:.16,swing:.51,slash:.56,toss:.4,hurt:.56,hit:.17,gain:.85}))
    fx[key]=Math.max(0,fx[key]-dt/length);
  if (previous) {
    if (p.shots>previous.shots) { fx.kick=p.weapon==='flame'?.09:1; if (p.weapon!=='flame') sound.effect(p.weapon==='sidearm'?'shot':p.weapon) }
    if(p.slashes>previous.slashes) {fx.slash=1;sound.effect('slash')}
    if(p.tosses>previous.tosses) {fx.toss=1;sound.effect('toss')}
    if(p.effect && p.effect!==previous.effect) sound.effect('dose');
    if(p.grabs>previous.grabs) sound.effect(p.grabbed?'eat':'reach');
    if (p.swings>previous.swings) { fx.swing=1; sound.effect('swing') }
    if (p.hits>previous.hits) {
      fx.hit=fx.gain=1;
      // Blades land with their own low end. The sim counts every hit the same way.
      if(p.lastHit!=='eat') sound.effect(p.lastHit==='head'?'head':fx.slash>.4?'sword_hit':fx.swing>.4?'knife_hit':'hit');
    }
    if (p.armour<previous.armour) sound.effect(p.armour?'shield':'breakShield');
    if (p.hp<previous.hp || p.armour<previous.armour) sound.effect('bite');
    if (p.hp<previous.hp) fx.hurt=1;
    if (p.charge>previous.charge || p.points<previous.points) sound.effect('pickup');
  }
  for(const b of state.bursts) if(b.time>lastBurst) {
    lastBurst=b.time;
    sound.effect('burst');
  }
  if (state.time>nextGrowl && state.enemies.some(e=>Math.hypot(e.x-p.x,e.y-p.y,e.z-p.z)<7)) {
    nextGrowl=state.time+3;
    sound.effect('growl');
  }
  previous={...p};
}
let last=performance.now();
function frame(now) {
  const dt=Math.max(0,Math.min(.1,(now-last)/1000));
  last=now;
  // Draw round one on the same frame the recording gives up the screen.
  if (screen==='opening') opening.update(dt);
  if (!state) {
    renderer.title(dt);
  } else if (!finished && !(solo && screen)) {
    if (solo) solo.step(dt,{[id]:input()});
    const me=state.players.find(p=>p.id===id);
    const viewer=me.hp?me:state.players.find(p=>p.hp) || me;
    if (state.map!==mapIndex || (previous && !previous.hp && me.hp)) {
      mapIndex=state.map;
      sound.room(mapIndex);
      yaw=maps[mapIndex].home.yaw;
      pitch=0;
      if (screen==='shop') show('');
      sound.effect('transfer');
    }
    if (!me.hp && screen==='shop') show('');
    feedback(me,dt);
    sound.score(me.hp?me.effect:null,true);
    // Flares hiss for everyone nearby, loudest in your own hand.
    sound.flare(Math.max(0,...state.players.map(p=>flarePower(p)/(1+(p===viewer?0:.3*Math.hypot(p.x-viewer.x,p.z-viewer.z))))));
    const zoomLevel=renderer.draw(state,dt,viewer,me.hp?{yaw,pitch,zoom:aiming()}:viewer,fx);
    $('cross').hidden=zoomLevel>.7 || !!fx.swing || !!fx.slash;
    hud(state,me,viewer,fx,me.hp ? yaw : viewer.yaw);
    if (['won','lost'].includes(state.phase)) finish(state.phase==='won');
  } else {
    sound.score(null,false);
    sound.flare(0);
  }
  requestAnimationFrame(frame);
}
renderer.title(0);
$('solo').textContent=demo?'Play demo':'Play solo';
$('solo').disabled=$('coop').disabled=$('online').disabled=false;
requestAnimationFrame(frame);
