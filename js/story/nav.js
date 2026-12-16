// Metre-space collision shared by survivors, the AI and line-of-sight tests.
// Kiosks sit on walkable floor but have a solid cabinet and counter.
function collisionFloor(map) {
  return (x, z) => {
    for (const station of map.stations) {
      if (Math.abs(x - station.x) < .48 && Math.abs(z - station.z) < .32) return null;
    }
    return map.floor(x, z);
  };
}
const radius = .31;
const corners = [[-radius,-radius], [radius,-radius], [-radius,radius], [radius,radius]];

function fits(floor, x, z, y) {
  for (const [dx, dz] of corners) {
    const h = floor(x + dx, z + dz);
    if (h == null || Math.abs(y - h) > .6) return false;
  }
  return true;
}

export function move(floor, actor, dx, dz) {
  const x = actor.x + dx, z = actor.z + dz;
  if (fits(floor, x, actor.z, actor.y)) actor.x = x;
  if (fits(floor, actor.x, z, actor.y)) actor.z = z;
  actor.y = floor(actor.x, actor.z);
}

// Sample short segments to reject pillars, stairwell walls, and shots into
// the floor. Sight lines use eye height. Walking paths need body clearance.
export function clear(floor, a, b, walk = false) {
  const dx = b.x - a.x, dz = b.z - a.z, dy = b.y - a.y;
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) * (walk ? 4 : 8)));
  let prev = a.y;
  for (let i = 1; i <= n; i++) {
    const t = i / n, x = a.x + t * dx, z = a.z + t * dz;
    const h = floor(x, z);
    if (h == null) return false;
    if (walk) {
      if (!fits(floor, x, z, prev)) return false;
    } else if (a.y + dy * t < h - .01) return false;
    prev = h;
  }
  return true;
}

// Build the connected half-metre grid once per map. A multi-source flood
// from living players then gives every enemy a target and a path to it.
const grids = new WeakMap();
const key = (x, z) => Math.floor(x * 2) * 65536 + Math.floor(z * 2);
const steps = [[.5,0],[-.5,0],[0,.5],[0,-.5]];

function buildGrid(map) {
  const floor = collisionFloor(map), home = map.home;
  const cells = [], byPosition = new Map();
  function insert(x, z) {
    const id = key(x, z);
    if (byPosition.has(id)) return byPosition.get(id);
    const y = floor(x, z);
    if (y == null || !fits(floor, x, z, y)) return;
    const cell = { x, y, z, index: cells.length, edges: [] };
    cells.push(cell);
    byPosition.set(id, cell);
    return cell;
  }
  insert(Math.floor(home.x * 2) / 2 + .25, Math.floor(home.z * 2) / 2 + .25);
  for (const a of cells) {
    for (const [dx, dz] of steps) {
      const b = insert(a.x + dx, a.z + dz);
      if (b && Math.abs(b.y - a.y) <= .5) a.edges.push(b);
    }
  }
  function at({ x, z }) {
    const cell = byPosition.get(key(x, z));
    if (cell) return cell;
    // An actor pressed against a wall can occupy a partial cell.
    for (const dx of [-.5, 0, .5]) for (const dz of [-.5, 0, .5]) {
      const near = byPosition.get(key(x + dx, z + dz));
      if (near) return near;
    }
  }
  return { cells, at, floor };
}

export function navigatorFor(map) {
  if (!grids.has(map)) grids.set(map, buildGrid(map));
  const { cells, at, floor } = grids.get(map);
  const next = new Array(cells.length), owners = new Array(cells.length);
  const queue = [];
  let refresh = 0;
  function update(players, time) {
    if (time < refresh) return;
    refresh = time + .15;
    queue.length = 0;
    owners.fill(null);
    for (const player of players) {
      const start = at(player);
      if (player.hp <= 0 || !start || owners[start.index]) continue;
      owners[start.index] = player;
      next[start.index] = null;
      queue.push(start);
    }
    for (const a of queue) for (const b of a.edges) {
      if (owners[b.index]) continue;
      owners[b.index] = owners[a.index];
      next[b.index] = a;
      queue.push(b);
    }
  }
  function route(enemy, players) {
    const cell = at(enemy);
    let target = cell && owners[cell.index];
    if (!target || target.hp <= 0 || !players.includes(target)) target = players.find(p => p.hp > 0);
    if (!target) return null;
    const distance = Math.hypot(target.x - enemy.x, target.z - enemy.z);
    if (distance < 15 && clear(floor, enemy, target, true)) {
      return { target, toward: target, distance };
    }
    let toward = cell;
    // Skip unnecessary right angles on a clear stretch without cutting
    // through the inside corner of a wall.
    for (let i = 0; toward && i < 5; i++) {
      const hop = next[toward.index];
      if (!hop || !clear(floor, enemy, hop, true)) break;
      toward = hop;
    }
    return { target, toward: toward || target, distance };
  }
  return { update, route, floor };
}
