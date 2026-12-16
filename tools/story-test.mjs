// Run with node --test tools/story-test.mjs. No DOM, GL or networking.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, prices, reloadSeconds } from '../js/story/sim.js';
import { maps } from '../js/story/map.js';
import { clear, move, navigatorFor } from '../js/story/nav.js';

const dt = 1 / 30;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' != ' + b);

function shopApproach(s) {
  return { x: s.x + 1, y: s.y, z: s.z };
}

function aim(p, enemy, localY = 1.65) {
  return {
    yaw: Math.atan2(p.x - enemy.x, p.z - enemy.z),
    pitch: Math.atan2(enemy.y + localY * enemy.scale - p.y - 1.62, Math.hypot(enemy.x - p.x, enemy.z - p.z)),
    fire: true
  };
}

test('Head kill, ordinary kill and single-hit score', () => {
  const { state, step } = createGame([3], () => .5);
  const p = state.players[0];
  const initial = p.points;
  step(dt, { 3: { fire: true } });
  assert.deepEqual([p.lastHit, p.headshots, p.points - initial], ['head', 1, 210]);
  step(1.6);
  const target = state.enemies[0];
  step(dt, { 3: aim(p, target, 1) });
  assert.deepEqual([p.lastHit, p.lastGain], ['body', 10]);
  step(.23);
  step(dt, { 3: aim(p, target, 1) });
  assert.deepEqual([p.lastGain, p.points - initial, p.kills, p.hits], [110, 330, 2, 3]);
});

test('Foot shots floor a wrap for ten seconds and the fallen body can be hit', () => {
  const { state, step } = createGame([0], () => .5);
  const p = state.players[0], e = state.enemies[0];
  step(dt, { 0: aim(p, e, .2) });
  assert.equal(p.lastHit, 'foot');
  assert.equal(e.hp, 1.5);
  step(.3);
  step(dt, { 0: aim(p, { ...e, x: e.x + 1 }, .83) });
  assert.equal(p.lastHit, 'body');
  assert.equal(e.hp, .5);
  state.remaining = 1;
  step(9.6);
  assert.ok(e.down > 0);
  near(e.x, -4);
  step(.1);
  assert.equal(e.down, 0);
  assert.ok(e.x < -4);
});

test('A pillar blocks hits and a closer wrap shields one behind it', () => {
  const { state, step } = createGame([0], () => .5);
  const e = state.enemies[0], p = state.players[0];
  Object.assign(p, { x: -8, z: .5 });
  Object.assign(e, { x: -4, z: .5 });
  step(dt, { 0: { fire: true } });
  assert.equal(p.hits, 0);
  p.z = e.z = 3;
  state.enemies.push({ ...e, id: 100, x: -6 });
  step(.24, { 0: { fire: true } });
  assert.equal(p.hits, 1);
  assert.equal(state.enemies[0], e);
});

test('Power bank odds, one owner, partial refill, wave-independent drain and light toggle', () => {
  for (const [chance, roll, capacity] of [[.075, 0, 0], [.074, .649, 12], [0, .65, 24], [0, .90, 40]]) {
    const samples = [chance, roll];
    const { state, step } = createGame([1, 2], () => samples.shift() ?? .5);
    const [first, second] = state.players, e = state.enemies[0];
    step(dt, { 1: aim(first, e) });
    assert.equal(state.drops[0]?.capacity ?? 0, capacity);
    if (!capacity) continue;
    for (const p of state.players) Object.assign(p, { x: e.x, z: e.z, battery: 30 });
    step(dt, { 1: { light: true }, 2: { light: true } });
    assert.equal(state.drops.length, 0);
    assert.equal(first.charge, capacity);
    assert.equal(second.charge, 0);
    step(1);
    near(first.battery, 34+dt);
    near(second.battery, 31+dt);
    step(1, { 2: { light: true } });
    near(second.battery, 31+dt);
    state.wave = 10;
    step(1);
    near(second.battery, 31+dt);
    second.flashLevel=5;
    second.battery = .001;
    step(dt);
    assert.equal(second.battery, 0);
    assert.equal(second.light, false);
  }
});

test('Station enforces range, funds, upgrade cap, ammo and healing', () => {
  const { state, step } = createGame([0], () => .5);
  const p = state.players[0];
  p.hp = 50;
  p.ammo = 0;
  const buy = item => step(dt, { 0: { buy: item } });
  buy('heal');
  assert.equal(p.hp, 50);
  Object.assign(p, shopApproach(maps[0].stations[0]));
  buy('heal');
  assert.equal(p.hp, 90);
  buy('ammo');
  assert.equal(p.ammo, 15);
  assert.equal(p.reserve, 90);
  assert.equal(p.points, 175);
  buy('damage');
  assert.equal(p.level, 0);
  p.points = 4000;
  for (let i = 0; i < 4; i++) buy('damage');
  assert.equal(p.level, 3);
  assert.equal(p.points, 2300);
  p.ammo = 9;
  p.reserve = 4;
  step(reloadSeconds + .1, { 0: { reload: true } });
  assert.deepEqual([p.ammo, p.reserve], [13, 0]);
  p.ammo = 0;
  Object.assign(state.enemies[0], { x: p.x + 1, z: p.z });
  step(dt, { 0: { melee: true } });
  assert.deepEqual([p.swings, p.kills], [1, 1]);
});

test('Four unique slots, scaling, revival, disconnection and wipe', () => {
  for (const colors of [[], [0, 0], [0, 1, 2, 3, 4]]) assert.throws(() => createGame(colors));
  const { state, step, remove } = createGame([0, 1, 2, 3], () => .5);
  assert.equal(state.remaining, 15);
  const [p] = state.players;
  Object.assign(p, { hp: 0, ammo: 0, reserve: 0, level: 2 });
  state.remaining = state.enemies.length = 0;
  state.wave = 4;
  step(dt);
  assert.equal(state.phase, 'break');
  assert.equal(p.hp, 0);
  step(15);
  assert.deepEqual([p.hp, p.level, p.ammo, p.reserve], [100, 2, 15, 90]);
  assert.equal(state.remaining, 36);
  assert.equal(state.enemies[0].maxHp, 87.5);
  remove(2);
  assert.deepEqual(state.players.map(p => p.id), [0, 1, 3]);
  step(120);
  assert.equal(state.phase, 'lost');
  const time = state.time;
  step(1);
  assert.equal(state.time, time);
});

test('Simultaneous bites leave independent team markers at impact through the fade', () => {
  const { state, step } = createGame([0, 1], () => .5);
  const [a, b] = state.players;
  b.x += 5;
  b.effect = 'resistance';
  b.effectTime = 5;
  const [e] = state.enemies;
  Object.assign(e, { x: a.x + 1, z: a.z, bite: 0 });
  state.enemies.push({ ...e, id: 99, x: b.x - 1, z: b.z });
  step(.32); assert.equal(a.hp,100); step(.03);
  assert.deepEqual([a.hp,b.hp,a.armour,b.armour],[100,100,0,7.5]);
  const impacts = state.enemies.map(({x,z}) => ({ x, z, time: state.time }));
  assert.deepEqual(state.bites, impacts);
  e.x += 3;
  state.enemies.length = state.remaining = 0;
  step(3);
  assert.deepEqual(state.bites, impacts);
  step(.3);
  assert.equal(state.bites.length, 2);
  step(.31);
  assert.deepEqual(state.bites, []);
});

test('Frenzy blocks bite markers, repeated hits count separately and transfers clear them', () => {
  const { state, step } = createGame([0], () => .5);
  const [p] = state.players, [e] = state.enemies;
  Object.assign(p, { effect: 'frenzy', effectTime: .5 });
  Object.assign(e, { x: p.x + 1, z: p.z, bite: 0 });
  step(dt);
  assert.deepEqual(state.bites, []);
  step(2.98);
  assert.equal(state.bites.length, 2);
  assert.ok(state.bites[0].time < state.bites[1].time);
  state.wave = 3;
  state.enemies.length = state.remaining = 0;
  step(dt);
  assert.equal(state.map, 1);
  assert.deepEqual(state.bites, []);
});

test('Charging wrap telegraphs, resists knockdown and hits once for 30. Bowl adds two enemies.', () => {
  for (const wave of [5, 10]) {
    const { state, step } = createGame([0], () => .5);
    const p = state.players[0];
    state.wave = wave - 1;
    state.remaining = state.enemies.length = 0;
    step(15 + dt);
    const e = state.enemies[0];
    assert.ok(e.boss);
    assert.equal(e.kind, wave === 5 ? 'wrap' : 'bowl');
    assert.equal(e.maxHp, wave === 5 ? 35 : 65);
    e.special = dt;
    state.remaining = 1;
    step(dt, { 0: aim(p, e, .15) });
    assert.equal(p.lastHit, 'foot');
    assert.equal(e.down, 0);
    if (wave === 5) {
      assert.ok(e.windup > 0);
      step(1);
      assert.ok(e.rush > 0);
      step(1.2);
      assert.deepEqual([p.hp,p.armour],[85,0]);
      assert.deepEqual(state.bites, []);
    } else assert.equal(state.remaining, 3);
  }
});

test('Union boss rallies nearby regulars temporarily, without changing their base speed', () => {
  const {state,step}=createGame([0],()=>.5);
  state.wave=7;
  state.remaining=state.enemies.length=0;
  step(15+dt);
  const boss=state.enemies[0];
  assert.deepEqual([state.map,state.wave,boss.kind,boss.boss],[2,8,'toronto',true]);
  step(1.2);
  const other=state.enemies[1], speed=other.speed;
  Object.assign(other,{x:boss.x+2,z:boss.z,y:boss.y});
  boss.special=dt;
  step(dt);
  assert.ok(other.hype>2.9);
  step(3);
  assert.equal(other.hype,0);
  assert.equal(other.speed,speed);
});

test('All spawns connect to home and both stations on every map', () => {
  for (const map of maps) {
    const nav = navigatorFor(map);
    for (const [i, end] of [map.home, ...map.stations.map(shopApproach)].entries()) {
      const players = [{ ...end, hp: 100 }];
      nav.update(players, i);
      for (const start of map.spawns) {
        const enemy = { ...start };
        let arrived = false;
        for (let j = 0; j < 1300; j++) {
          const { toward, target, distance } = nav.route(enemy, players);
          if (toward === target && distance <= 1.35) { arrived = true; break; }
          const dx = toward.x - enemy.x, dz = toward.z - enemy.z;
          const stepSize = Math.min(1, .1 / Math.hypot(dx, dz));
          move(nav.floor, enemy, dx * stepSize, dz * stepSize);
        }
        assert.ok(arrived, map.name + ' from ' + JSON.stringify(start));
      }
    }
  }
});

test('Play all ten rounds through normal spawning, scoring and shop actions', () => {
  let seed = 200;
  const { state, step } = createGame([0], () => (seed = seed * 16807 % 2147483647) / 2147483647);
  const p = state.players[0], visits = [], bosses = [];
  const firstSeen = new Map();
  let floor;
  const distance = e => Math.hypot(e.x - p.x, e.y - p.y, e.z - p.z);
  let map = -1;
  for (let i = 0; i < 30000 && state.phase !== 'won' && state.phase !== 'lost'; i++) {
    if (map !== state.map) {
      map = state.map;
      floor = navigatorFor(maps[map]).floor;
      // Stationary sentry at the shop, sighting only visible enemies.
      Object.assign(p, shopApproach(maps[map].stations[0]));
    }
    if (state.wave > visits.length) {
      visits.push(map);
      if (state.enemies[0].boss) bosses.push(state.wave);
    }
    for (const e of state.enemies) if (!firstSeen.has(e.kind)) firstSeen.set(e.kind,state.wave);
    const input = {};
    if (p.hp < 61) input.buy = 'heal';
    else if (p.reserve < 30) input.buy = 'ammo';
    else if (p.points > prices.damage[p.level] + 200) input.buy = 'damage';
    if (p.ammo < 10 && !state.enemies.length) input.reload = true;
    const e = state.enemies.slice().sort((a,b) => distance(a) - distance(b))
      .find(t => clear(floor, { ...p, y: p.y + 1.62 }, { ...t, y: t.y + 1.65 * t.scale }));
    if (e) Object.assign(input, aim(p, e));
    step(dt, { 0: input });
  }
  assert.equal(state.phase, 'won');
  assert.deepEqual(visits, [0,0,0,1,1,2,2,2,3,3]);
  assert.deepEqual(bosses, [5, 8, 10]);
  assert.deepEqual(Object.fromEntries(firstSeen),{wrap:1,bowl:1,falafel:2,stack:4,toronto:8});
  assert.ok(p.kills >= 152);
  assert.equal(p.level, 3);
  assert.equal(state.remaining, 0);
});

test('Different bite speeds allow time to dodge and reset after a miss',()=>{
  const durations=[];
  for(const kind of ['falafel','wrap','bowl','stack']){
    const {state,step}=createGame([0],()=>.5);
    const [p]=state.players, [e]=state.enemies;
    Object.assign(e,{kind,x:p.x+1,z:p.z,speed:0,bite:0});
    step(.1);
    assert.ok(e.anticipation>0 && p.hp===100);
    e.x+=2;
    step(dt);
    assert.equal(e.anticipation,0);
    e.x-=2;
    let n=0;
    while(p.armour===15 && n<30){step(dt); n++}
    assert.deepEqual([p.hp,p.armour],[100,0]);
    durations.push(n);
  }
  assert.deepEqual(durations,[6,11,14,18]);
});

test('Impact snapshot preserves hit position, reaction and fatal pose after removal',()=>{
  const {state,step}=createGame([0],()=>.5);
  const [p]=state.players,[e]=state.enemies;
  step(dt,{0:aim(p,e,1)});
  assert.equal(state.impacts[0].region,'body');
  assert.equal(state.impacts[0].fatal,false);
  step(.25);
  step(dt,{0:aim(p,e)});
  const hit=state.impacts.at(-1);
  assert.equal(hit.region,'head');
  assert.equal(hit.pose.kind,e.kind);
  assert.ok(hit.fatal && Number.isFinite(hit.y));
  assert.ok(!state.enemies.includes(e));
  step(5.6);
  assert.equal(state.impacts.length,0);
});
