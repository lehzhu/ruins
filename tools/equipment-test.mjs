import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame} from '../js/story/sim.js';
import {maps,burstClearance} from '../js/story/map.js';

test('Full-size bursts fit below the local ceiling on both floors and stairs',()=>{
  for (const map of maps) {
    const {sx0,sx1,cx1,cz0,cz1}=map.geo;
    const hallCeiling={path:4.72,line2:4.44,bayview:4.32}[map.variant];
    for (const [x,z,ceiling] of [
      [0,4,hallCeiling], [(sx0+sx1)/2,18,8.72],
      [cx1-4,(cz0+cz1)/2,8.72], [cx1+5,(cz0+cz1)/2,11.93]
    ]) {
      const floor=map.floor(x,z);
      assert.notEqual(floor,null);
      const y=floor+.09;
      const size=burstClearance(map,{x,y,z});
      assert.ok(size>2 && y+size<ceiling, map.name+' at '+x+','+z);
    }
  }
});

const dt=1/30;
function run(colors=[0]) {
  const {state,step}=createGame(colors,()=>.5);
  const [p]=state.players, enemy=state.enemies[0];
  p.points=20000;
  enemy.speed=0;
  const send=(input,seconds=dt)=>step(seconds,{0:input});
  const shop=()=>Object.assign(p,maps[0].stations[0],{x:-12});
  return {state,p,enemy,send,shop};
}
test('Station keeps ammo and damage levels per slot, rejects unowned gear, retains purchases through a respawn',()=>{
  const {state,p,send,shop}=run([0,1]);
  send({equip:'smg',buy:'smg'});
  assert.equal(p.weapon,'sidearm');
  shop();
  send({buy:'smg'});
  send({buy:'damage'});
  send({fire:true});
  assert.deepEqual([p.weapon,p.ammo,p.level],['smg',31,1]);
  send({buy:'shotgun'});
  assert.deepEqual([p.ammo,p.level],[6,0]);
  send({equip:'smg'});
  assert.deepEqual([p.ammo,p.level],[31,1]);
  send({buy:'ammo'});
  send({buy:'sword'});
  send({buy:'ammo'});
  send({buy:'sword'});
  assert.equal(p.points,20000-300-200-550-75-550);
  assert.equal(p.pack.smg.ammo,32);
  p.hp=0;
  // The teammate must outlive the 60 second countdown.
  Object.assign(state.players[1],{effect:'frenzy',effectTime:1e6});
  state.wave=3;
  state.remaining=state.enemies.length=0;
  send({},15.1);
  assert.equal(state.map,1);
  assert.equal(p.hp,0);
  send({},45);
  assert.equal(p.hp,100);
  assert.equal(p.weapon,'sidearm');
  send({equip:'smg'});
  assert.equal(p.level,1);
  assert.equal(p.ammo,32);
});
test('Automatic fire, separate reload, spread and sweeping arc',()=>{
  const {state,p,send,shop,enemy}=run();
  shop();
  send({buy:'smg'});
  send({buy:'ammo'});
  send({fire:true},.5);
  assert.ok(p.shots>=5);
  send({reload:true},1.7);
  assert.equal(p.ammo,32);
  assert.equal(p.reserve,32-p.shots);
  send({buy:'shotgun'});
  Object.assign(p,maps[0].home);
  Object.assign(enemy,{x:p.x+2,z:p.z,hp:5});
  send({fire:true,pitch:-.23});
  assert.equal(p.ammo,5);
  assert.equal(p.kills,1);
  assert.equal(p.hits,1);
  shop();
  send({buy:'sword'},.9);
  Object.assign(p,maps[0].home);
  state.enemies=[-1,1].map(s=>({...enemy,x:p.x+1.7,z:p.z+s*.65,id:s+8,hp:2}));
  send({fire:true,pitch:0});
  assert.equal(p.kills,3);
  assert.equal(p.slashes,1);
  assert.equal(p.ammo,0);
});
test('G toss spends once, has a fuse, respects cover and never injures players',()=>{
  const {state,p,send,shop,enemy}=run([0,1]);
  shop();
  send({buy:'grenade'});
  send({buy:'grenade'});
  assert.equal(p.grenades,3);
  assert.equal(p.points,19700);
  send({toss:true},.8);
  assert.equal(p.grenades,2);
  const g=state.grenades[0];
  assert.ok(g.x>p.x && g.fuse>0);
  Object.assign(g,{x:-7,z:.5,y:1.09,vx:0,vy:0,vz:0});
  Object.assign(p,{x:-7,z:.5});
  Object.assign(state.players[1],{x:-7,z:.4});
  const at=(id,x,z)=>({...enemy,id,x,z,bite:5});
  const boss={...at(4,-7,3),hp:35,boss:true};
  const covered=at(3,-4,.5), far=at(5,-14,.5);
  state.enemies=[at(1,-7,2.4),at(2,-8,.5),covered,boss,far];
  state.remaining=state.enemies.length;
  send({},.36);
  assert.equal(state.bursts.length,0);
  send({},.05);
  assert.equal(state.bursts.length,1);
  assert.equal(state.grenades.length,0);
  assert.deepEqual(state.enemies,[covered,boss,far]);
  assert.equal(boss.hp,25);
  assert.equal(p.lastGain,230);
  assert.deepEqual(state.players.map(p=>p.hp),[100,100]);
  send({},1.2);
  assert.equal(state.bursts.length,1);
  send({},.81);
  assert.equal(state.bursts.length,0);
});
test('One carried dose, no stacking, resistance halves bites and expires after 20s',()=>{
  const {state,p,send,shop,enemy}=run();
  shop();
  send({buy:'resistance'});
  send({buy:'invisible'});
  assert.equal(p.points,19500);
  Object.assign(enemy,{x:p.x+1,z:p.z,bite:0});
  send({use:true},.37);
  assert.deepEqual([p.hp,p.armour],[100,7.5]);
  send({buy:'invisible'});
  send({use:true});
  assert.equal(p.effect,'resistance');
  assert.equal(p.dose,'invisible');
  state.enemies.length=state.remaining=0;
  send({},p.effectTime-.005);
  assert.equal(p.effect,'resistance');
  send({},.01);
  assert.equal(p.effect,null);
});
test('Frenzy requires taps, blocks damage, eats regulars one by one and hits bosses for six',()=>{
  const {state,p,send,shop,enemy}=run();
  shop();
  send({buy:'frenzy'});
  assert.equal(p.points,16000);
  Object.assign(enemy,{x:p.x+1,z:p.z,bite:0,hp:10});
  const boss={...enemy,id:77,boss:true,hp:35,x:p.x+1.6};
  state.enemies.push(boss);
  send({use:true,grab:true,fire:true},.9);
  assert.equal(p.grabs,1);
  assert.equal(p.kills,1);
  assert.equal(p.hp,100);
  assert.equal(boss.hp,35);
  send({melee:true});
  assert.equal(boss.hp,29);
  assert.equal(p.ammo,15);
});
test('Invisible players are ignored and the AI retargets visible teammates',()=>{
  const {state,p,send,shop,enemy}=run([0,1]);
  shop();
  send({buy:'invisible'});
  Object.assign(enemy,{x:p.x+1,z:p.z,bite:0});
  Object.assign(state.players[1],{x:p.x+2,z:p.z});
  send({use:true},.37);
  assert.equal(p.hp,100);
  assert.deepEqual([state.players[1].hp,state.players[1].armour],[100,0]);
  state.players[1].hp=0;
  enemy.bite=0;
  send({},.4);
  assert.equal(p.hp,100);
  assert.equal(enemy.bite,0);
});

import {beamPower,offer} from '../js/story/equipment.js';

test('Flashlight power is personal, capped, battery gated and survives slot changes',()=>{
  const {state,p,send,shop}=run([0,1]);
  const other=state.players[1];
  send({buy:'flashlight'});
  assert.equal(p.flashLevel,0);
  shop();
  for (const cost of [250,500,1000,2000,3000]) {
    const before=p.points;
    assert.equal(offer(p,'flashlight').price,cost);
    send({buy:'flashlight'});
    assert.equal(p.points,before-cost);
  }
  send({buy:'flashlight'});
  assert.equal(p.points,13250);
  assert.equal(offer(p,'flashlight').reason,'Maxed');
  send({buy:'sword'});
  assert.equal(beamPower(p),2.35);
  assert.equal(beamPower(other),1);
  send({light:true});
  assert.equal(beamPower(p),0);
  p.light=true; p.battery=0;
  assert.equal(beamPower(p),0);
});

test('One magazine per purchase, gentle independent refill curves and no charge at capacity',()=>{
  const {p,send,shop}=run();
  shop();
  send({buy:'shotgun'});
  assert.deepEqual([p.ammo,p.reserve,p.points],[6,0,19600]);
  assert.equal(offer(p,'smg').price,450);
  for(let i=0;i<12;i++) {
    p.ammo=p.reserve=0;
    const before=p.points;
    send({buy:'ammo'});
    assert.deepEqual([p.ammo,p.reserve,before-p.points],[6,0,Math.min(175,75+i*10)]);
  }
  send({buy:'smg'});
  assert.deepEqual([p.ammo,p.reserve,offer(p,'ammo').price],[32,0,75]);
  p.ammo=12;
  send({buy:'ammo'});
  assert.deepEqual([p.ammo,p.reserve],[32,12]);
  p.reserve=160;
  const before=p.points;
  send({buy:'ammo'});
  assert.equal(p.points,before);
  assert.equal(offer(p,'ammo').price,85);
  send({equip:'shotgun'});
  assert.equal(offer(p,'ammo').price,175);
});

test('Recovery waits five seconds, stops at 25 HP and never revives a teammate',()=>{
  const {state,p,send}=run([0,1]);
  state.enemies.length=state.remaining=0;
  state.players[1].hp=0;
  Object.assign(p,{hp:12,armour:0,recoveryDelay:5});
  send({},4.5);
  assert.deepEqual([p.hp,p.armour],[12,0]);
  send({},1.5);
  assert.ok(Math.abs(p.hp-17)<1e-6 && Math.abs(p.armour-10)<1e-6);
  send({},3);
  assert.deepEqual([p.hp,p.armour,state.players[1].hp],[25,15,0]);
  p.hp=60;
  send({},1);
  assert.equal(p.hp,60);
});

test('Armour upgrades are personal and power banks work with a full battery',()=>{
  const {state,p,send,shop}=run([0,1]);
  shop();
  for (const capacity of [20,25,30,30]) {
    send({buy:'armour'});
    assert.equal(p.armour,capacity);
  }
  assert.equal(p.points,20000-300-700-1400);
  assert.equal(state.players[1].armour,15);
  Object.assign(p,{light:false,battery:100,armour:0,recoveryDelay:5});
  state.drops.push({id:500,kind:'bank',x:p.x,y:p.y,z:p.z,capacity:12});
  send({});
  assert.deepEqual([p.armour,p.charge,state.drops.length],[30,0,0]);
});

test('Matched tiers sustain the beam and surplus regenerates up to full',()=>{
  const {state,p,shop,send}=run([0,1]);
  shop();
  p.battery=50;
  send({buy:'regen'});
  send({},1);
  assert.ok(Math.abs(p.battery-50.2)<.01);
  for (let level=1;level<=5;level++) {
    send({buy:'flashlight'});
    if (level>1) send({buy:'regen'});
    const before=p.battery;
    send({},.2);
    assert.equal(p.battery,before);
  }
  send({buy:'regen'});
  assert.equal(p.regenLevel,5);
  assert.equal(state.players[1].regenLevel,0);
  assert.equal(p.points,20000-6750-2950);
  send({light:true},1);
  assert.ok(Math.abs(p.battery-52.2)<.02);
  p.battery=99.99;
  send({});
  assert.equal(p.battery,100);
});

test('Flame slot has a premium price, personal fuel, refill and reload',()=>{
  const {p,state,send,shop}=run([0,1]);
  shop();
  p.points=1799;
  send({buy:'flame'});
  assert.equal(p.weapon,'sidearm');
  p.points=2000;
  send({buy:'flame'});
  assert.deepEqual([p.points,p.weapon,p.ammo,p.reserve],[200,'flame',60,0]);
  send({buy:'ammo'});
  assert.deepEqual([p.points,p.ammo,p.reserve],[125,60,60]);
  send({fire:true});
  send({equip:'sidearm'});
  send({equip:'flame'});
  assert.equal(p.ammo,59);
  send({reload:true});
  assert.equal(p.reload,2);
  send({},2.1);
  assert.deepEqual([p.ammo,p.reserve],[60,59]);
  assert.equal(state.players[1].weapon,'sidearm');
});

test('Flame lights a clear corridor, hits each exposed target once and stops at a kiosk',()=>{
  const {p,state,enemy,send,shop}=run();
  shop();
  send({buy:'flame'});
  Object.assign(p,maps[0].home);
  const targets=state.enemies=[-.5,.5,2].map((offset,i)=>({...enemy,id:i+1,hp:5,x:p.x+3,y:p.y,z:p.z+offset}));
  send({fire:true});
  assert.deepEqual(targets.map(e=>e.hp),[4.15,4.15,5]);
  assert.ok(p.flameTime>0 && p.flameReach>=3);
  send({},.2);
  assert.equal(p.flameTime,0);
  shop();
  Object.assign(targets[0],{x:p.x-2,z:p.z});
  send({yaw:Math.PI/2,fire:true});
  assert.ok(p.flameReach>0 && p.flameReach<1);
  assert.equal(targets[0].hp,4.15);
  send({},.2);
  p.ammo=0;
  send({fire:true});
  assert.equal(p.flameTime,0);
});
test('Flare is a 400 point dose that burns for 20 seconds and never stacks',async()=>{
  const {flarePower}=await import('../js/story/abilities.js');
  const {state,p,send,shop}=run([0,1]);
  shop();
  send({buy:'flare'});
  assert.deepEqual([p.points,p.dose,flarePower(p)],[19600,'flare',0]);
  state.enemies.length=state.remaining=0;
  send({use:true});
  assert.deepEqual([p.effect,p.dose,p.effectTime],['flare',null,20]);
  send({},1);
  assert.equal(flarePower(p),1);
  // Teammates read the same synced fields, and a downed carrier goes dark.
  assert.equal(flarePower({...p,hp:0}),0);
  send({},18.9);
  assert.ok(flarePower(p)>0 && flarePower(p)<.2);
  send({},.2);
  assert.deepEqual([p.effect,flarePower(p)],[null,0]);
});
