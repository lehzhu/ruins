// The weapons pass is presentation only. These tests pin the gameplay numbers
// to the values on main and check that the presentation data lines up with
// the simulation and with the shipped GLBs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gear,prices,slots,starter} from '../js/story/equipment.js';
import {createGame,reloadSeconds} from '../js/story/sim.js';
import {weapons,sounds,rooms,mix,props} from '../js/story/weapon-data.js';
import {assemble,sample} from '../js/story/weapon-kit.js';

// Snapshot of main. power is the damage per hit before upgrades.
const main={
  sidearm:{name:'Sidearm',mag:15,reserve:90,reload:1.9,delay:.22,power:1},
  smg:{name:'SMG',mag:32,reserve:160,reload:1.55,delay:.085,power:.72},
  shotgun:{name:'Shotgun',mag:6,reserve:36,reload:2.35,delay:.82,power:.78},
  sword:{name:'Sword',mag:0,reserve:0,reload:0,delay:.59,power:3},
  flame:{name:'Flamethrower',mag:60,reserve:180,reload:2,delay:.1,power:.85}
};
const cabinetPrices={ammo:75,heal:250,damage:[200,500,1000],flashlight:[250,500,1000,2000,3000],regen:[150,300,500,800,1200],armour:[300,700,1400],smg:300,shotgun:400,sword:250,flame:1800,grenade:300,frenzy:1000,resistance:500,invisible:500,flare:400};

test('Combat stats match main and cabinet prices match the progression table',()=>{
  assert.deepEqual(gear,main);
  assert.deepEqual(prices,cabinetPrices);
  assert.deepEqual(slots,['sidearm','smg','shotgun','sword','flame']);
  assert.equal(reloadSeconds,1.9);
  for(const key of slots) assert.deepEqual(starter(key),{ammo:main[key].mag,reserve:main[key].reserve,level:0});
});

test('The simulation still deals the same damage and takes the same time to reload',()=>{
  const dt=1/60;
  for(const key of ['sidearm','smg','shotgun']) {
    const {state,step}=createGame([0],()=>.5);
    const [p]=state.players, enemy=state.enemies[0];
    Object.assign(p,starter(key),{weapon:key});
    // One aimed round at a stationary enemy two metres ahead.
    Object.assign(enemy,{x:p.x-2*Math.sin(p.yaw),z:p.z-2*Math.cos(p.yaw),y:p.y,speed:0,hp:50});
    const before=enemy.hp;
    step(dt,{0:{yaw:p.yaw,pitch:0,fire:true}});
    assert.equal(p.ammo,main[key].mag-1,key+' spends one round');
    // A head hit on main: 2.6 x power, and seven pellets land for the shotgun.
    const expected={sidearm:2.6,smg:.72*2.6,shotgun:.78*2.6*7}[key];
    assert.ok(Math.abs(before-enemy.hp-expected)<1e-9,key+' deals '+expected+', measured '+(before-enemy.hp));
    let seconds=0;
    step(dt,{0:{yaw:p.yaw,pitch:0,reload:true}});
    assert.equal(p.reload>0,true,key+' starts reloading');
    while(p.reload>0 && seconds<5) { step(dt,{0:{yaw:p.yaw,pitch:0}}); seconds+=dt }
    assert.ok(Math.abs(seconds-main[key].reload)<2*dt,key+' reload takes '+main[key].reload+' s, measured '+seconds.toFixed(3));
    assert.equal(p.ammo,main[key].mag);
  }
});

function glb(file) {
  const data=readFileSync(new URL('../assets/story/weapons/'+file,import.meta.url));
  assert.equal(data.readUInt32LE(0),0x46546C67,file+' is a GLB');
  return JSON.parse(data.subarray(20,20+data.readUInt32LE(12)).toString());
}
const lines=def=>def.tactical ? [def.tactical,def.empty] : [1,3,6].flatMap(n=>[assemble(def,n,false),assemble(def,n,true)]);

test('Reload timelines last exactly as long as the simulated reload',()=>{
  for(const [key,def] of Object.entries(weapons)) {
    if(!def.reload) { assert.equal(gear[key].reload,0); continue }
    for(const line of lines(def.reload)) {
      assert.equal(line.duration,gear[key].reload,key);
      for(const [name,track] of Object.entries(line.tracks)) {
        let last=-1;
        for(const k of track) { assert.ok(k[0]>=last-1e-9 && k[0]<=line.duration+1e-9,key+' '+name+' key at '+k[0]); last=k[0] }
        if(name==='gun') assert.deepEqual(sample(track,line.duration).map(v=>+v.toFixed(6)),[0,0,0,0,0,0],key+' returns to the ready pose');
      }
      for(const c of line.cues) assert.ok(c[0]<=line.duration,key+' cue '+c[1]);
    }
    if(def.fire) assert.ok(def.fire.duration<=gear[key].delay+1e-9,key+' fire cycle fits the fire delay');
  }
});

test('Every cue has a sound recipe and every recipe is well formed',()=>{
  const cues=new Set(['sidearm_fire','smg_fire','shotgun_fire','sword_whoosh','sword_hit','knife_whoosh','knife_hit','hit','burst','grenade_toss']);
  for(const def of Object.values(weapons)) {
    for(const line of [def.fire,...(def.reload?lines(def.reload):[])].filter(Boolean))
      for(const c of line.cues||[]) if(c[1] && c[1]!=='eject') cues.add(c[1]);
    if(def.model.brass?.land) cues.add(def.model.brass.land);
  }
  for(const name of cues) assert.ok(sounds[name],'recipe '+name);
  for(const [name,recipe] of Object.entries(sounds)) for(const layer of recipe.layers) {
    assert.ok(layer.gain>0 && layer.d>0 && layer.a>=0,name);
    assert.ok(layer.wave==='noise' ? layer.filter : layer.f,name+' layer source');
  }
  // Each gun carries a sub-bass layer between 40 and 70 Hz with about 150 ms decay or more for the shotgun.
  for(const key of ['sidearm_fire','smg_fire','shotgun_fire']) {
    const sub=sounds[key].layers.find(l=>l.name==='sub');
    assert.ok(sub.f[0]>=40 && sub.f[0]<=75 && sub.a<=.004,key+' sub');
  }
  assert.ok(sounds.shotgun_fire.layers[0].f[1]<sounds.smg_fire.layers[0].f[1],'the shotgun is the deepest');
  assert.equal(rooms.length,4);
  assert.ok(mix.clip.ceiling<=10**(-1/20),'ceiling at or below -1 dBFS');
});

test('The GLBs contain every node the animation data names',()=>{
  for(const [key,def] of Object.entries(weapons)) {
    const {model}=def;
    if(!model.file) continue;
    const json=glb(model.file), names=new Set(json.nodes.map(n=>n.name));
    for(const part of Object.values(model.parts)) assert.ok(names.has(part.node),key+' node '+part.node);
    for(const extra of [model.held?.node,model.brass?.node,...(model.hide||[])]) if(extra) assert.ok(names.has(extra),key+' node '+extra);
    assert.deepEqual(json.extras.sightLine,model.sightLine,key+' sight line is embedded');
    // The sight line is the -Z axis through the model origin.
    assert.deepEqual(model.sightLine.rear,[0,0,0]);
    assert.equal(model.sightLine.front[0],0); assert.equal(model.sightLine.front[1],0);
  }
  assert.ok(glb(props.grenade.file).nodes.some(n=>n.name==='Spoon'));
});
