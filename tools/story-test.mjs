// Run with node --test tools/story-test.mjs. No DOM, GL or networking.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, prices, reloadSeconds, respawnDelay, chaseBoost } from '../js/story/sim.js';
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

test('Four unique slots, scaling, disconnection and wipe', () => {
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
  // A new round no longer revives anyone. Only the personal countdown does.
  assert.equal(p.hp, 0);
  near(p.respawn, 45 - dt);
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

// Keeps one survivor alive without ending the round, so only the clock moves.
const immortal = p => Object.assign(p, { effect: 'frenzy', effectTime: 1e7 });

test('Respawn waits 60, 120, 240 and 240 seconds, counted per player', () => {
  assert.deepEqual([1, 2, 3, 4, 9].map(respawnDelay), [60, 120, 240, 240, 240]);
  const { state, step } = createGame([0, 1], () => .5);
  const [p, mate] = state.players;
  immortal(mate);
  for (const [death, wait] of [60, 120, 240, 240].entries()) {
    Object.assign(p, { hp: 0, ammo: 0, reserve: 0, level: 2 });
    step(dt);
    assert.deepEqual([p.deaths, mate.deaths, mate.respawn], [death + 1, 0, 0]);
    near(p.respawn, wait - dt);
    step(wait - .5);
    assert.equal(p.hp, 0);
    near(p.respawn, .5 - dt);
    assert.equal(state.phase, 'fight');
    step(.5);
    assert.deepEqual([p.hp, p.respawn, p.weapon, p.level, p.ammo, p.reserve, p.armour], [100, 0, 'sidearm', 2, 15, 90, 15]);
  }
  // The teammate's own count starts from the first step.
  mate.hp = 0;
  step(dt);
  near(mate.respawn, 60 - dt);
  assert.equal(state.phase, 'fight');
});

test('Respawn uses home, or a teammate with more room when home is overrun', () => {
  const { state, step } = createGame([0, 1], () => .5);
  const [p, mate] = state.players, home = maps[0].home;
  immortal(mate);
  state.enemies.length = 0;
  const floor = navigatorFor(maps[0]).floor;
  const put = (o, x, z) => Object.assign(o, { x, z, y: floor(x, z) });
  put(mate, home.x - 12, home.z);
  put(p, home.x - 12, home.z + 1);
  p.hp = 0;
  step(60);
  assert.equal(p.hp, 100);
  // The slow first spawn of the round has not reached home yet.
  assert.ok(Math.hypot(p.x - home.x, p.z - home.z) < 1.5);
  p.hp = 0;
  step(dt);
  near(p.respawn, 120 - dt);
  p.respawn = 2 * dt;
  state.enemies.length = 0;
  state.enemies.push({ id: 900, kind: 'wrap', boss: false, scale: 1, hp: 3, maxHp: 3, speed: 0, down: 0,
    attack: 0, bite: 0, windup: 0, rush: 0, special: 0, yaw: 0, ...home, x: home.x + 1 });
  put(mate, home.x - 12, home.z);
  step(2 * dt);
  assert.equal(p.hp, 100);
  near(Math.hypot(p.x - mate.x, p.z - mate.z), 0);
});

test('A run survives staggered deaths and ends only when everyone is down together', () => {
  const { state, step } = createGame([0, 1], () => .5);
  const [p, mate] = state.players;
  state.enemies[0].speed = 0;
  p.hp = 0;
  step(3);
  assert.equal(state.phase, 'fight');
  near(p.respawn, 57);
  mate.hp = 0;
  step(dt);
  assert.equal(state.phase, 'lost');
  const solo = createGame([2], () => .5);
  solo.state.players[0].hp = 0;
  solo.step(dt);
  assert.equal(solo.state.phase, 'lost');
});

test('Distant enemies catch up at 2.75x, bosses at 1.6x, easing to normal by ten metres', () => {
  const regular = { boss: false }, boss = { boss: true };
  assert.deepEqual([0, 5, 10].map(d => chaseBoost(regular, d)), [1, 1, 1]);
  near(chaseBoost(regular, 11), 1.875);
  assert.deepEqual([12, 40].map(d => chaseBoost(regular, d)), [2.75, 2.75]);
  near(chaseBoost(boss, 11), 1.3);
  assert.equal(chaseBoost(boss, 30), 1.6);
  for (let d = 10; d < 12; d += .05) assert.ok(chaseBoost(regular, d + .05) > chaseBoost(regular, d));

  // A straight, open stretch of the food court hall.
  for (const [attrs, far] of [[{}, 2.75], [{ boss: true, scale: 1.35, special: 99 }, 1.6]]) {
    const { state, step } = createGame([0], () => .5);
    const p = state.players[0], e = state.enemies[0];
    immortal(p);
    Object.assign(e, attrs, { speed: 2 });
    const run = gap => {
      Object.assign(e, { x: p.x + gap, z: p.z, y: p.y });
      const x = e.x;
      step(dt);
      return (x - e.x) / dt;
    };
    assert.ok(clear(navigatorFor(maps[0]).floor, p, { ...p, x: p.x + 14 }, true));
    near(run(14), 2 * far);
    near(run(11), 2 * (1 + (far - 1) / 2));
    near(run(9), 2);
    near(run(4), 2);
  }
});

test('Both guests follow solo players across stairs on every map', () => {
  for (const wave of [1,4,6,9]) {
    const {state,step}=createGame([0],()=>.5,wave);
    const map=maps[state.map], p=state.players[0];
    Object.assign(p,map.spawns.at(-1));
    state.phase='break';
    state.breakTime=40;
    step(30);
    assert.equal(state.guests.length,2);
    for (const g of state.guests) {
      assert.ok(Math.hypot(g.x-p.x,g.z-p.z,g.y-p.y)<2.5,map.name);
      assert.equal(g.y,map.floor(g.x,g.z));
    }
  }
});

test('Multiplayer guests keep running when players stand still', () => {
  const {state,step}=createGame([0,1],()=>.5);
  step(1);
  const before=structuredClone(state.guests);
  step(.3);
  state.guests.forEach((g,i)=>assert.ok(Math.hypot(g.x-before[i].x,g.z-before[i].z)>.5));
});

test('Guests independently switch to passing players and ignore downed players', () => {
  const {state,step}=createGame([0,1],()=>.5);
  const [a,b]=state.players;
  const targets=()=>step(dt).guests.map(g=>g.target);
  assert.deepEqual(targets(),[0,1]);
  [a.z,b.z]=[b.z,a.z];
  assert.deepEqual(targets(),[1,0]);
  b.hp=0;
  assert.deepEqual(targets(),[0,0]);
  a.x=-20;
  const before=state.guests.map(g=>g.x);
  step(.5);
  state.guests.forEach((g,i)=>assert.ok(g.x<before[i]-1));
});

test('Catch-up speed never tunnels through walls, kiosks or survivors', () => {
  for (const [index, map] of maps.entries()) {
    const { state, step } = createGame([0, 1], () => .5);
    const [p, mate] = state.players;
    // Jump to the map under test through a normal transfer.
    if (index) {
      state.wave = [0, 3, 5, 8][index];
      state.remaining = state.enemies.length = 0;
      step(15 + dt);
    }
    assert.equal(state.map, index);
    immortal(p);
    immortal(mate);
    const floor = navigatorFor(map).floor;
    const template = state.enemies[0];
    state.enemies.length = 0;
    // Over 16 m/s once boosted: half a metre per tick.
    map.spawns.forEach((s, i) => state.enemies.push({ ...template, ...s, id: 500 + i, hp: 99, speed: 6, boss: false, scale: 1 }));
    state.remaining = state.enemies.length;
    const before = state.enemies.map(e => ({ ...e }));
    let fastest = 0;
    for (let i = 0; i < 900; i++) {
      step(dt);
      state.enemies.forEach((e, k) => {
        const from = before[k];
        const y = floor(e.x, e.z);
        assert.notEqual(y, null, map.name);
        near(e.y, y);
        for (const dx of [-.31, .31]) for (const dz of [-.31, .31]) {
          const h = floor(e.x + dx, e.z + dz);
          assert.ok(h != null && Math.abs(h - y) <= .6 + 1e-9, map.name + ' body in a wall');
        }
        const moved = Math.hypot(e.x - from.x, e.z - from.z);
        fastest = Math.max(fastest, moved / dt);
        // The whole hop stays on walkable ground, not just its end.
        for (let t = .1, last = from.y; t <= 1; t += .1) {
          const h = floor(from.x + (e.x - from.x) * t, from.z + (e.z - from.z) * t);
          assert.ok(h != null && Math.abs(h - last) <= .6, map.name + ' skipped an obstacle');
          last = h;
        }
        for (const q of state.players) {
          if (Math.abs(q.y - e.y) <= 1.8) assert.ok(Math.hypot(q.x - e.x, q.z - e.z) > .7, 'ran through a survivor');
        }
        Object.assign(from, e);
      });
    }
    assert.ok(fastest > 12, 'no enemy used the boost on ' + map.name);
    // Everyone reachable arrives instead of wedging on a corner.
    const close = state.enemies.filter(e => Math.min(...state.players.map(q => Math.hypot(q.x - e.x, q.z - e.z))) < 3);
    assert.ok(close.length >= state.enemies.length * .8, map.name + ' ' + close.length + ' / ' + state.enemies.length);
  }
});
