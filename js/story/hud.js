import { maps } from './map.js';
import {batteryRate,gear,doses,offer,armourMax,beamLevels,prices} from './equipment.js';
import { nearbyStation, respawnDelay } from './sim.js';
import { createMinimap } from './minimap.js';

export const $=id=>document.getElementById(id);
export const names=['Orange','Blue','Red','Purple'];
const story=[
  'The PATH is sealed. Hold the food court.',
  'Bloor–Yonge • The transfer tunnels are infected.',
  'Union • Every outbound train is empty.',
  'TMU / Eaton Centre • Clear the last outbreak.'
];
function label(id,text) {
  const el=$(id);
  if (el.textContent!==text) el.textContent=text;
}
const pad=n=>String(Math.floor(n)).padStart(2,'0');
const details={
  ammo:['Buy ammo',''], damage:['Damage',''], flashlight:['Flashlight',''], regen:['Battery regen',''], armour:['Power armour',''],
  heal:['Heal','Restore 40 HP'], grenade:['Grenade','One charge · carry up to 3'],
  smg:['2 · SMG','Rapid fire · 32 rounds'],shotgun:['3 · Shotgun','Wide spread · 6 rounds'],
  flame:['5 · Flamethrower','Hold fire · lights the room · 60 fuel'],
  sword:['4 · Sword','Sweeping arc · unlimited'],
  resistance:['Resistance','Half damage from bites'],invisible:['Invisibility','Enemies lose sight of you'],
  frenzy:['Frenzy','Immune · eat with V or click'],
  flare:['Flare','Blazing red light far past the beam · team sees it']
};
export function shop(p) {
  label('wallet',p.points+' PTS');
  label('current',gear[p.weapon].name+' ×'+(1+p.level*.5).toFixed(1)+' · Supplies');
  for (const b of document.querySelectorAll('[data-buy]')) {
    const key=b.dataset.buy;
    const {price,reason,available}=offer(p,key);
    const [title,description]=details[key];
    if (!b.firstChild) {
      const note=document.createElement('small');
      note.textContent=description;
      b.append(document.createElement('span'),title,note);
    }
    const note=b.lastChild;
    if (key==='ammo') {
      const {mag,reserve,name}=gear[p.weapon];
      const count=Math.min(mag,mag+reserve-p.ammo-p.reserve);
      note.textContent=mag?name+' · +'+count+(p.weapon==='flame'?' fuel · ':' rounds · ')+p.ammo+' / '+p.reserve:'Switch to a gun';
    }
    if (key==='damage') note.textContent=gear[p.weapon].name+' · '+p.level+'/3 · +50% per tier';
    if (key==='regen') note.textContent=p.regenLevel+'/5 · +0.2/s per tier · always active';
    if (key==='flashlight') {
      const next=beamLevels[Math.min(p.flashLevel+1,prices.flashlight.length)];
      note.textContent=p.flashLevel+'/5 · '+next.toFixed(2)+'× beam · −0.2/s per tier';
    }
    if (key==='armour') note.textContent=p.armourLevel+'/3 · '+Math.min(30,armourMax(p)+5)+' capacity · rechargeable';
    b.firstChild.textContent=reason || price+' PTS';
    b.disabled=!available;
  }
}
let minimap;
export function hud(s,me,p,fx,heading) {
  minimap??=createMinimap($('minimap'),$('mapped'));
  minimap(s,p,heading);
  const pause=s.phase==='break', t=s.time;
  label('timer',pad(t/3600)+':'+pad(t/60%60)+':'+pad(t%60));
  label('location',maps[s.map].name.toUpperCase()+'  /  2067');
  label('round','Round '+pad(s.wave)+' / 10   ·   '+(pause?'Clear':s.remaining+' left'));
  label('hp',String(Math.ceil(p.hp)));
  label('points',p.points+' PTS');
  const frenzy=p.effect==='frenzy', sword=p.weapon==='sword';
  label('ammo',frenzy?'FRENZY':sword?'∞':(p.weapon==='flame'?'FUEL ':'')+p.ammo+' / '+p.reserve);
  label('tier',frenzy?'[V] / CLICK · GRAB':gear[p.weapon].name+' ×'+(1+p.level*.5).toFixed(1));
  label('belt','[G] ×'+p.grenades+'  ·  [Q] '+(doses[p.dose]||'Empty'));
  label('effect',p.effect?doses[p.effect]+' '+Math.ceil(p.effectTime)+'s':'');
  $('effect').className=p.effect||'';
  label('shield',String(Math.ceil(p.armour)));
  const status=p.armour>=armourMax(p)?'':p.recoveryDelay>0?' · '+Math.ceil(p.recoveryDelay)+'s':' · CHARGING';
  label('shieldStatus',' / '+armourMax(p)+' ARMOUR'+(p.hp?status:''));
  $('armour').classList.toggle('empty',!p.armour);
  label('charge',String(Math.ceil(p.battery)));
  const rate=batteryRate(p)+(p.charge>0 && (p.battery<100 || batteryRate(p)<0)?3:0);
  label('light',' / 100  '+(p.light?'ON':'OFF')+(p.flashLevel?' · L'+p.flashLevel:'')+(rate && (rate<0 || p.battery<100)?' · '+(rate>0?'+':'')+rate.toFixed(1)+'/s':''));
  $('battery').classList.toggle('low',p.battery<20);
  label('team',s.players.filter(q=>q.id!==p.id).map(q=>names[q.id]+' '+
    (Math.ceil(q.hp)||'DOWN · respawns in '+Math.ceil(q.respawn)+'s')).join(' · '));
  // The countdown is the simulation's own, so every screen agrees on it.
  const down=!me.hp && s.phase!=='lost';
  $('respawn').hidden=!down;
  if (down) {
    const left=Math.ceil(me.respawn);
    label('respawnTime',Math.floor(left/60)+':'+pad(left%60));
    const next=respawnDelay(me.deaths+1);
    label('respawnNote','Death '+me.deaths+'  ·  Next death waits '+(next/60)+' min'+(me.deaths>=3?' (max)':''));
  }
  label('spectate',me.hp?'':'Watching '+names[p.id]);
  const boss=s.enemies.find(e=>e.boss);
  $('boss').hidden=!boss;
  if (boss) {
    const wrap=boss.kind==='wrap';
    const toronto=boss.kind==='toronto';
    $('boss').querySelector('span').textContent=toronto ?
      (s.enemies.some(e=>e.hype>0)?'Last train / crowd rush':'The Toronto Man') :
      wrap?(boss.windup?'Incoming rush':'Giant wrap'):'Giant bowl';
    $('boss').querySelector('meter').value=boss.hp/boss.maxHp;
    $('boss').className=boss.kind;
  }
  const transfer=[3,5,8].includes(s.wave);
  label('caption',pause?((transfer?story[s.map]+'  /  ':'')+'Round '+(s.wave+1)+' in '+Math.ceil(s.breakTime)+'s'):t<4 && s.wave===1?story[0]:'');
  label('prompt',p.reload?'Reloading':nearbyStation(p,s.map)?'[X] Supplies':
    !frenzy && !sword && !p.ammo?(p.reserve?'[R] Reload':'Empty   /   [V] Melee'):!p.battery?'Battery empty':'');
  $('damage').style.opacity=fx.hurt;
  $('hit').style.opacity=fx.hit;
  $('gain').style.opacity=Math.min(1,fx.gain*2);
  if (fx.gain>0) {
    label('gain','+'+p.lastGain+' '+({head:'Headshot',foot:'Foot hit',body:'',blast:'Blast',eat:'Devoured',strike:'Strike'}[p.lastHit]||''));
    $('hit').classList.toggle('critical',p.lastHit==='head');
    label('hit',p.lastHit==='head'?'✦':'×');
  }
  if (!$('shop').hidden) shop(me);
}
