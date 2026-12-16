// One simulation per solo run or co-op room. Only the plain state object
// crosses the wire. Timers, random rolls and item claims live here.
import { maps } from './map.js';
import { clear, move, navigatorFor } from './nav.js';

import {grab, toss, ordnance} from './abilities.js';
import {batteryRate, armourMax, gear, slots, starter, purchase, equip} from './equipment.js';
export {prices} from './equipment.js';
export const reloadSeconds=gear.sidearm.reload;
export const magSize=gear.sidearm.mag;
export const biteHold = 3, biteFade = .6;
// Seconds a downed player waits: 60, 120, then 240 for every later death.
export const respawnDelay = deaths => Math.min(240, 60 * 2 ** (Math.max(1, deaths) - 1));
// Enemies farther than `from` metres from their prey close the gap quickly.
export const rubberband = {from:10, full:12, regular:2.75, boss:1.6};
export function chaseBoost(enemy, dist) {
  const t = Math.max(0, Math.min(1, (dist - rubberband.from) / (rubberband.full - rubberband.from)));
  return 1 + ((enemy.boss ? rubberband.boss : rubberband.regular) - 1) * t * t * (3 - 2 * t);
}
export const mapForWave = wave => wave <= 3 ? 0 : wave <= 5 ? 1 : wave <= 8 ? 2 : 3;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const dec = (n, dt) => n - dt < 1e-8 ? 0 : n - dt;
const axis = n => Number.isFinite(n) ? Math.max(-1, Math.min(1, n)) : 0;

export const bosses = {
  5: {kind:'wrap', hp:35, interval:7},
  8: {kind:'toronto', hp:45, interval:8},
  10: {kind:'bowl', hp:65, interval:10}
};

function regular(wave,id) {
  if (wave>=2 && id%4===3) return 'falafel';
  if (wave>=4 && id%4===0) return 'stack';
  return id%2 ? 'wrap' : 'bowl';
}

export function nearbyStation(p, mapIndex) {
  const map = maps[mapIndex];
  return map.stations.find(s => distance(s, p) <= 2.6 && clear(map.floor, p, s));
}

// Only the power bank is enabled. Future items define their own payload on
// drop and consume it once when a survivor claims it.
const pickups = {
  bank: {
    chance: .075,
    roll(r) { return { capacity: r < .65 ? 12 : r < .90 ? 24 : 40 }; },
    collect(p, drop) {
      if (p.battery+p.charge>=100 && p.armour>=armourMax(p)) return false;
      p.armour=armourMax(p);
      if (p.battery+p.charge<100) p.charge+=drop.capacity;
      return true;
    }
  }
};

function takeHit(p,amount) {
  const absorbed=Math.min(p.armour,amount);
  p.armour-=absorbed;
  p.hp=Math.max(0,p.hp-(amount-absorbed));
  p.recoveryDelay=5;
}

function recover(p,dt) {
  const active=Math.max(0,dt-p.recoveryDelay);
  p.recoveryDelay=dec(p.recoveryDelay,dt);
  if (!active) return;
  if (p.hp<25) p.hp=Math.min(25,p.hp+5*active);
  p.armour=Math.min(armourMax(p),p.armour+10*active);
}

function updateLight(p, dt) {
  const next = Math.min(100, p.battery + batteryRate(p) * dt);
  const transfer = Math.min(p.charge, dt * 3, 100 - next);
  p.charge = dec(p.charge, transfer);
  p.battery = Math.max(0, next + transfer);
  if (!p.battery) p.light = false;
}

function player(id) {
  return {
    id, hp:100, points:500, weapon:'sidearm', pack:{}, ...starter('sidearm'),
    flameTime:0, flameReach:0, grenades:2, tossDelay:0, tosses:0, slashes:0,
    dose:null, effect:null, effectTime:0, grabs:0, grabbed:null,
    armourLevel:0, armour:15, recoveryDelay:0, regenLevel:0, flashLevel:0, refills:{}, battery: 100, charge: 0, light: true, cooldown: 0, reload: 0,
    kills: 0, hits: 0, headshots: 0, shots: 0, swings: 0, lastGain: 0, lastHit: '',
    deaths: 0, respawn: 0
  };
}

function place(p, map, offset) {
  Object.assign(p, map.home, { pitch: 0 });
  move(map.floor, p, 0, offset);
}

function control(p, input, dt) {
  if (Number.isFinite(input.yaw)) p.yaw = input.yaw;
  if (Number.isFinite(input.pitch)) p.pitch = Math.max(-1.55, Math.min(1.55, input.pitch));
  const f = axis(input.forward), s = axis(input.strafe);
  const stride = (input.sprint ? 7.8 : 4.6) * dt / Math.max(1, Math.hypot(f, s));
  const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw);
  return [(s * cos - f * sin) * stride, (-f * cos - s * sin) * stride];
}

// Intersect a finite cylinder from feet to crown. For a fallen zombie the
// same axis lies on the floor, pointing backwards along its frozen yaw.
function intersect(origin, dir, enemy) {
  const r = .42 * enemy.scale, height = 1.95 * enemy.scale;
  const x = origin.x - enemy.x, z = origin.z - enemy.z;
  const y = origin.y - enemy.y - (enemy.down ? r : 0);
  const sin = Math.sin(enemy.yaw), cos = Math.cos(enemy.yaw);
  const h = enemy.down ? -sin * x - cos * z : y;
  const dh = enemy.down ? -sin * dir.x - cos * dir.z : dir.y;
  const a = 1 - dh * dh;
  const b = x * dir.x + y * dir.y + z * dir.z - h * dh;
  const c = x * x + y * y + z * z - h * h - r * r;
  const disc = b * b - a * c;
  if (disc < 0 || (a < 1e-8 && c > 0)) return;
  const root = Math.sqrt(disc);
  let enter = a < 1e-8 ? 0 : Math.max(0, (-b - root) / a);
  let exit = a < 1e-8 ? Infinity : (-b + root) / a;
  if (Math.abs(dh) < 1e-8) {
    if (h < 0 || h > height) return;
  } else {
    const bottom = -h / dh, top = (height - h) / dh;
    enter = Math.max(enter, Math.min(bottom, top));
    exit = Math.min(exit, Math.max(bottom, top));
  }
  if (exit < enter) return;
  // Classify standing hits where the ray passes closest to the centre
  // line. Otherwise at bite distance, aiming at a toe hits the front of
  // an invisible body cylinder well above the visible foot.
  const t = enemy.down || a < 1e-8 ? enter : Math.max(enter, Math.min(exit, -b / a));
  const localY = (h + t * dh) / enemy.scale;
  return { enemy, t: enter, region: localY < .4 ? 'foot' : localY >= 1.35 ? 'head' : 'body' };
}

function trace(p, state, reach, floor, yaw=p.yaw, pitch=p.pitch) {
  const origin = { x: p.x, y: p.y + 1.62, z: p.z };
  const cp = Math.cos(pitch);
  const dir = { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp };
  let nearest;
  for (const enemy of state.enemies) {
    const hit = intersect(origin, dir, enemy);
    if (hit && (!nearest || hit.t < nearest.t)) nearest = hit;
  }
  if (!nearest || nearest.t > reach) return;
  const end = { x: p.x + nearest.t * dir.x, y: origin.y + nearest.t * dir.y, z: p.z + nearest.t * dir.z };
  if (clear(floor, origin, end)) return {...nearest, point:end};
}

// One pulse per fuel unit. Use the same clipped reach for lighting and hits.
function flamePulse(p,state,power,random,floor) {
  const eye={x:p.x,y:p.y+1.62,z:p.z};
  const cp=Math.cos(p.pitch), dx=-Math.sin(p.yaw)*cp, dz=-Math.cos(p.yaw)*cp, dy=Math.sin(p.pitch);
  p.flameTime=.14;
  p.flameReach=0;
  for (let t=.125;t<=7;t+=.125) {
    const h=floor(p.x+dx*t,p.z+dz*t);
    if (h==null || eye.y+dy*t<h) break;
    p.flameReach=t;
  }
  let first=true;
  // Kills remove entries, so visit the group in reverse order.
  for (let i=state.enemies.length-1;i>=0;i--) {
    const e=state.enemies[i], x=e.x-p.x, z=e.z-p.z;
    const y=Math.max(e.y+.2,Math.min(e.y+(e.down?.45:1.7)*e.scale,eye.y+dy*Math.hypot(x,z)/Math.max(cp,.01)));
    const height=y-eye.y, along=x*dx+z*dz+height*dy;
    if (along<=0 || along>p.flameReach) continue;
    if (Math.hypot(x-dx*along,z-dz*along,height-dy*along)>.42*e.scale+.19*along) continue;
    const point={x:e.x,y,z:e.z};
    if (!clear(floor,eye,point)) continue;
    if (first) { p.lastGain=0; first=false }
    damage(p,state,e,'body',power,random,point);
  }
}

function fire(p, state, melee, random, floor) {
  const item=gear[p.weapon];
  const sword=!melee && p.weapon==='sword';
  if (melee) p.swings++;
  else if (sword) p.slashes++;
  else { p.shots++; p.ammo-- }
  p.cooldown=melee ? .55 : item.delay;
  const power=melee?1:item.power*(1+p.level*.5);
  if (!melee && p.weapon==='flame') return flamePulse(p,state,power,random,floor);
  const reach=melee?1.8:sword?2.55:Infinity;
  const hits=new Map();
  const count=melee?1:sword?9:p.weapon==='shotgun'?7:1;
  // Resolve the whole fan against one snapshot, then credit each target once.
  for (let i=0;i<count;i++) {
    const a=i*Math.PI/3, offset=i===0?0:1;
    const dx=sword ? (i-4)*.135 : offset*.108*Math.cos(a);
    const dy=sword ? 0 : offset*.085*Math.sin(a);
    const hit=trace(p,state,reach,floor,p.yaw+dx,p.pitch+dy);
    if (!hit) continue;
    const old=hits.get(hit.enemy);
    if (!old) hits.set(hit.enemy,{...hit,power});
    else if (!sword) old.power+=power;
  }
  if (hits.size) p.lastGain=0;
  for (const hit of hits.values()) damage(p,state,hit.enemy,hit.region,hit.power,random,hit.point);
}

function damage(p,state,enemy,region,power,random,point) {
  const head = region === 'head', foot = region === 'foot';
  enemy.hp -= power * (head ? 2.6 : foot ? .5 : 1);
  if (region==='blast' && enemy.hp<=1e-8) point={x:enemy.x,y:enemy.y+enemy.scale,z:enemy.z};
  if (point) {
    const {id,kind,boss,scale,x,y,z,yaw,down}=enemy;
    const length=Math.hypot(x-p.x,z-p.z)||1;
    const impact={id,time:state.time,...point,ground:y,region,scale,
      dx:(x-p.x)/length,dz:(z-p.z)/length,fatal:enemy.hp<=1e-8};
    if (impact.fatal) impact.pose={kind,boss,scale,x,y,z,yaw,down};
    state.impacts.push(impact);
    if (state.impacts.length>24) state.impacts.shift();
  }
  if (foot && !enemy.boss) enemy.down = 10;
  p.hits++;
  let gain=10;
  p.lastHit = region;
  if (enemy.hp <= 1e-8) {
    p.kills++;
    if (head) p.headshots++;
    gain += head ? 200 : 100;
    state.enemies.splice(state.enemies.indexOf(enemy), 1);
    state.remaining--;
    const { id, x, y, z } = enemy;
    for (const [kind, item] of Object.entries(pickups)) {
      if (random() < item.chance) state.drops.push({ id, x, y, z, kind, ...item.roll(random()) });
    }
  }
  p.lastGain+=gain;
  p.points+=gain;
}

// Constrain a step to the near side of each live body, keeping the part
// parallel to its surface. Both the initial step and the slide go through
// the map collision routine so they respect walls, kiosks and stair heights.
function moveAmong(floor, actor, blockers, dx, dz) {
  if (!dx && !dz) return;
  const {x, y, z} = actor;
  const candidate = {x, y, z};
  const reach = Math.hypot(dx, dz);
  move(floor, candidate, dx, dz);
  for (let pass = 0; pass < 3; pass++) {
    let blocked = false;
    for (const other of blockers) {
      if (!other.hp || Math.abs(other.y - y) > 1.8) continue;
      const radius = .31 + (other.down ? .25 : .42) * (actor.scale ?? other.scale ?? 1);
      const ox = x - other.x, oz = z - other.z;
      if (Math.abs(ox) > radius + reach || Math.abs(oz) > radius + reach) continue;
      const dist = Math.hypot(ox, oz);
      // A survivor standing on a recovering enemy must be able to leave.
      if (!dist) continue;
      const nx = ox / dist, nz = oz / dist;
      const penetration = Math.min(radius, dist) -
        ((candidate.x - other.x) * nx + (candidate.z - other.z) * nz);
      if (penetration < 1e-8) continue;
      blocked = true;
      const sx = candidate.x - x + nx * penetration;
      const sz = candidate.z - z + nz * penetration;
      candidate.x = x;
      candidate.y = y;
      candidate.z = z;
      move(floor, candidate, sx, sz);
    }
    if (!blocked) {
      Object.assign(actor, candidate);
      return;
    }
  }
  // Pinned against a wall or between several bodies. Stay on valid ground.
}

function updatePlayer(p, input, state, dt, random, first, floor) {
  p.flameTime=dec(p.flameTime,dt);
  p.effectTime=dec(p.effectTime,dt);
  if (!p.effectTime) p.effect=null;
  if (!p.hp) return;
  recover(p,dt);
  moveAmong(floor, p, state.enemies, ...control(p, input, dt));
  if (first && input.light && p.battery > 0) p.light = !p.light;
  updateLight(p, dt);
  for (let i = state.drops.length - 1; i >= 0; i--) {
    const drop = state.drops[i];
    if (distance(drop, p) <= 1.6 && pickups[drop.kind].collect(p, drop)) state.drops.splice(i, 1);
  }
  if (first && input.equip) equip(p,input.equip);
  if (first && typeof input.buy === 'string' && nearbyStation(p,state.map)) purchase(p,input.buy);
  p.tossDelay=dec(p.tossDelay,dt);
  if(first && input.toss && !p.tossDelay && p.grenades) toss(p,state);
  if(first && input.use && p.dose && !p.effect) {
    p.effect=p.dose;
    p.dose=null;
    p.effectTime=20;
    if(p.effect==='frenzy') p.reload=0;
  }
  const item=gear[p.weapon];
  p.cooldown = dec(p.cooldown, dt);
  if (p.cooldown<.01 || !p.effect) p.grabbed=null;
  if (p.effect==='frenzy') {
    if (first && (input.melee || input.grab)) grab(p,state,random,floor,damage);
    return;
  }
  if (p.reload) {
    p.reload = dec(p.reload, dt);
    if (!p.reload) {
      const count = Math.min(item.mag - p.ammo, p.reserve);
      p.ammo += count;
      p.reserve -= count;
    }
    return;
  }
  if (((first && input.reload) || (input.fire && !p.ammo)) && p.ammo < item.mag && p.reserve) {
    p.reload = item.reload;
  } else if (!p.cooldown && ((first && input.melee) || (input.fire && (p.ammo || p.weapon==='sword')))) {
    fire(p, state, first && input.melee, random, floor);
  }
}

// `chase` is the distance to the prey itself, which may be far beyond the
// next waypoint. It alone decides the catch-up speed.
function approach(enemy, toward, floor, dt, enemies, players, chase = 0) {
  const dx = toward.x - enemy.x, dz = toward.z - enemy.z, len = Math.hypot(dx, dz);
  if (len < .001) return;
  enemy.yaw = Math.atan2(dx, dz);
  const step = Math.min(len, enemy.speed * (enemy.hype>0 ? 1.45 : 1) * chaseBoost(enemy, chase) * dt);
  let vx = dx * step / len, vz = dz * step / len;
  for (const other of enemies) {
    if (enemy === other || other.down) continue;
    const x = enemy.x - other.x, z = enemy.z - other.z, d = x * x + z * z;
    if (d > 0 && d < .55) {
      vx += dt * x * 1.8;
      vz += dt * z * 1.8;
    }
  }
  // Collision only tests the destination. Keep every hop shorter than a
  // survivor's sprint step so a catch-up burst cannot skip a wall or a body.
  const hops = Math.max(1, Math.ceil(Math.hypot(vx, vz) / .25));
  for (let i = 0; i < hops; i++) moveAmong(floor, enemy, players, vx / hops, vz / hops);
}

function followPlayers(state, nav, dt) {
  nav.update(state.players,state.time);
  for (const guest of state.guests) {
    const route=nav.route(guest,state.players);
    if (!route) continue;
    let {target,toward}=route;
    // Resolve close encounters immediately, even inside the same navigation cell.
    for (const p of state.players) {
      if (p.hp && distance(guest,p)<distance(guest,target) && clear(nav.floor,guest,p,true)) {
        target=toward=p;
      }
    }
    const gap=distance(guest,target);
    guest.target=target.id;
    // Circle nearby teammates in opposite directions, turning back at walls.
    if (state.players.length>1 && toward===target && gap<guest.spacing+.5) {
      const angle=Math.atan2(guest.x-target.x,guest.z-target.z);
      for (let i=0;i<2;i++) {
        const turn=angle+guest.direction*.55;
        const point={x:target.x+guest.spacing*Math.sin(turn),z:target.z+guest.spacing*Math.cos(turn)};
        point.y=nav.floor(point.x,point.z);
        if (point.y!=null && clear(nav.floor,guest,point,true)) {
          toward=point;
          break;
        }
        guest.direction*=-1;
      }
    }
    guest.running=toward!==target || gap>guest.spacing;
    if (guest.running) approach(guest,toward,nav.floor,dt,state.guests,state.players,gap);
    else guest.yaw=Math.atan2(target.x-guest.x,target.z-guest.z);
  }
}

const biteDelay={falafel:.2,wrap:.35,bowl:.46,stack:.58};
function tickEnemy(e, state, nav, dt, visible) {
  if (e.hype) e.hype=dec(e.hype,dt);
  e.attack = dec(e.attack, 3 * dt);
  e.bite = dec(e.bite, dt);
  e.down = dec(e.down, dt);
  if (e.down) { e.anticipation=0; return }
  const path = nav.route(e, visible);
  if (!path) { e.anticipation=0; return }
  const { target, toward, distance: dist } = path;
  const floor = nav.floor;
  const direct = target === toward;
  if (direct && !e.windup && !e.rush) e.yaw = Math.atan2(target.x - e.x, target.z - e.z);

  const inReach=direct && dist<1.35*e.scale;
  if (!inReach || target.id!==e.prey || e.bite) e.anticipation=0;
  if (e.boss) {
    e.special = dec(e.special, dt);
    if (e.kind==='toronto' && !e.special) {
      // Last train: hype up the nearby crowd, without permanently stacking speed.
      e.attack=1;
      e.special=bosses[8].interval;
      for (const other of state.enemies) {
        if (!other.boss && distance(e,other)<9) other.hype=3;
      }
    }
    if (e.kind === 'bowl' && !e.special) {
      state.remaining += 2;
      e.special = 10;
      e.attack = 1;
    }
    if (e.kind === 'wrap') {
      // Lock the heading before the dash so a sidestep can dodge it.
      if (!e.special && direct) {
        e.windup = 1;
        e.special = 7;
      }
      if (e.windup) {
        e.windup = dec(e.windup, dt);
        if (!e.windup) e.rush = 1.25;
        return;
      }
      if (e.rush) {
        e.rush = dec(e.rush, dt);
        e.attack = 1;
        const x = e.x, z = e.z;
        moveAmong(floor, e, state.players, Math.sin(e.yaw) * 10 * dt, Math.cos(e.yaw) * 10 * dt);
        const victim = visible.find(p => p.hp && distance(e, p) < 1.35 && clear(floor, e, p, true));
        if (victim) {
          if (victim.effect!=='frenzy') takeHit(victim,30);
          e.bite = 1.3;
          e.rush = 0;
        } else if (Math.hypot(e.x - x, e.z - z) < 8 * dt) e.rush = 0;
        return;
      }
    }
  }
  if (!direct || dist > 1.1 * e.scale) approach(e, toward, floor, dt, state.enemies, state.players, dist);
  if (inReach && !e.bite) {
    e.prey=target.id;
    e.anticipation=(e.anticipation||0)+dt/(e.boss?.66:biteDelay[e.kind]??.35);
    if (e.anticipation<1-1e-8) return;
    e.anticipation=0;
    if (target.hp && target.effect !== 'frenzy') {
      takeHit(target,target.effect==='resistance'?7.5:15);
      // Share the attacker's position at impact, even if it dies before the next snapshot.
      state.bites.push({ x: e.x, z: e.z, time: state.time });
    }
    e.attack = 1;
    e.bite = e.boss ? 1.3 : .95;
  }
}

function refillDemo(p) {
  const {mag,reserve}=gear[p.weapon];
  Object.assign(p,{hp:100,armour:armourMax(p),battery:100,ammo:mag,reserve,grenades:3});
  p.points=Math.max(p.points,9999);
  if (!p.effect && !p.dose) p.dose='frenzy';
}

export function createGame(colors, random = Math.random, demoWave = null) {
  if (!Array.isArray(colors) || !colors.length || new Set(colors).size !== colors.length ||
      !colors.every(id => Number.isInteger(id) && id >= 0 && id < 4)) throw new Error('Invalid colour slots');
  const demo=demoWave!==null;
  if (demo && (colors.length!==1 || !Number.isInteger(demoWave) || demoWave<1 || demoWave>10))
    throw new Error('Select a solo demo round from 1 to 10');
  const state = {
    players: colors.map(player), enemies: [], drops: [], grenades:[], bursts:[], wave: 0, map: 0, time: 0,
    phase: 'fight', remaining: 0, breakTime: 0, bites: [], impacts: []
  };
  let nav, guestNav, nextId = 1, spawnTimer = 0, scaling = 1;

  function transfer(mapIndex) {
    state.map = mapIndex;
    state.drops.length=state.grenades.length=state.bursts.length=state.bites.length=state.impacts.length=0;
    nav = navigatorFor(maps[mapIndex]);
    // Guests also follow invisible players, without revealing them to enemies.
    guestNav = navigatorFor(maps[mapIndex]);
    const home=maps[mapIndex].home;
    state.guests=[-1,1].map(side=>({
      x:home.x-Math.sin(home.yaw)*2.25, y:home.y, z:home.z+side*.81,
      yaw:home.yaw, speed:4.8, spacing:side<0?1.6:2.4, direction:side, running:false
    }));
    state.players.forEach((p, i) => place(p, maps[mapIndex], i - (state.players.length - 1) / 2));
  }

  function spawn(boss = false) {
    const { players, wave, enemies } = state;
    const { spawns } = maps[state.map];
    const choices = spawns.filter(s => {
      const d = Math.min(...players.filter(p => p.hp).map(p => distance(s, p)));
      return d >= 7 && d <= 26 && !enemies.some(e => distance(s, e) < 1.5);
    });
    const start = choices.length ? choices : spawns;
    const pos = enemies.length === 0 && spawnTimer === 0 ? start[0] : start[Math.floor(random() * start.length)];
    const kind = boss ? bosses[wave].kind : regular(wave,nextId);
    const hp = boss ? bosses[wave].hp * scaling : Math.round(2 + 4 * (wave - 1) / 9) + (kind==='stack' ? 1 : 0);
    const speed = (1.15 + wave * .13) * (boss ? .75 : kind==='falafel' ? 1.33 : kind==='stack' ? .76 : kind==='bowl' ? .89 : 1);
    const target = players.find(p => p.hp);
    enemies.push({
      ...pos, yaw: Math.atan2(target.x - pos.x, target.z - pos.z),
      id: nextId++, hp, maxHp: hp, kind, boss, scale: boss ? 1.35 : 1,
      speed, down: 0, attack: 0, bite: .5, windup: 0, rush: 0, special: bosses[wave]?.interval ?? 0
    });
    spawnTimer = Math.max(.35, 1.6 - wave * .08) / scaling;
  }

  // Return at the map's home spawn. If enemies are camping it, stand with
  // the living teammate who has the most room instead.
  function revive(p) {
    const room = at => Math.min(Infinity, ...state.enemies.map(e => distance(e, at)));
    const map = maps[state.map];
    let spot = null, best = room(map.home);
    if (best < 6) for (const mate of state.players) {
      if (mate.hp && room(mate) > best) { best = room(mate); spot = mate }
    }
    if (spot) Object.assign(p, {x:spot.x, y:spot.y, z:spot.z, yaw:spot.yaw, pitch:0});
    else place(p, map, state.players.indexOf(p) - (state.players.length - 1) / 2);
    equip(p,'sidearm');
    Object.assign(p,{hp:100,armour:armourMax(p),recoveryDelay:0,ammo:magSize,reserve:gear.sidearm.reserve,
      reload:0,cooldown:0,respawn:0});
  }

  // Each death starts a fixed countdown. It runs through breaks and transfers.
  function down(p, dt) {
    if (p.hp) return;
    if (!p.respawn) p.respawn = respawnDelay(++p.deaths);
    if (dt && !(p.respawn = dec(p.respawn, dt))) revive(p);
  }

  function startRound() {
    state.wave++;
    state.phase = 'fight';
    scaling = 1 + (state.players.length - 1) * .5;
    const boss = !!bosses[state.wave];
    state.remaining = (6 + (state.wave - 1) * 2) * scaling + Number(boss);
    spawnTimer = 0;
    spawn(boss);
  }

  function tick(dt, inputs, first) {
    state.time += dt;
    while (state.impacts.length && state.time-state.impacts[0].time>5.5) state.impacts.shift();
    while (state.bites.length && state.time - state.bites[0].time >= biteHold + biteFade) state.bites.shift();
    for (const p of state.players) {
      down(p, dt);
      updatePlayer(p, inputs[p.id] || {}, state, dt, random, first, nav.floor);
    }
    ordnance(state,dt,nav.floor,random,damage);
    followPlayers(state,guestNav,dt);
    if (state.phase === 'break') {
      state.breakTime = dec(state.breakTime, dt);
      if (!state.breakTime) startRound();
      return;
    }
    if (state.remaining === 0) {
      if (state.wave === 10) state.phase = 'won';
      else {
        state.phase = 'break';
        state.breakTime = 15;
        const destination = mapForWave(state.wave + 1);
        if (destination !== state.map) transfer(destination);
      }
      return;
    }
    spawnTimer -= dt;
    if (spawnTimer <= 0 && state.enemies.length < Math.min(18, state.remaining)) spawn();
    const visible=state.players.filter(p=>p.hp && p.effect!=='invisible');
    nav.update(visible,state.time);
    for (const e of state.enemies) tickEnemy(e,state,nav,dt,visible);
    if (demo) return;
    // A wipe needs everyone down at the same moment. Otherwise start the clock now.
    if (!state.players.some(p => p.hp)) state.phase = 'lost';
    else for (const p of state.players) down(p, 0);
  }

  function step(dt, inputs = {}) {
    let first = true;
    while (dt > 1e-8 && (state.phase === 'fight' || state.phase === 'break')) {
      const slice = Math.min(dt, 1 / 30);
      tick(slice, inputs, first);
      if (demo) refillDemo(state.players[0]);
      dt -= slice;
      first = false;
    }
    return state;
  }

  function remove(id) {
    state.grenades=state.grenades.filter(g=>g.owner!==id);
    state.players = state.players.filter(p => p.id !== id);
    if (state.phase !== 'won' && !state.players.some(p => p.hp)) state.phase = 'lost';
  }

  if (demo) {
    const p=state.players[0];
    for (const key of slots) if (key!==p.weapon) p.pack[key]=starter(key);
    refillDemo(p);
    state.wave=demoWave-1;
  }
  transfer(mapForWave(state.wave+1));
  startRound();
  return { state, step, remove };
}
