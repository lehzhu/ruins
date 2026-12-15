// Map loader for Under Toronto modules (Map 2: Dundas).
// Reads a module JSON (rooms, links, spawns, unlock) and builds a simple
// three.js blockout: floor, walls and ceiling per room, laid out by links.
// Sizes are placeholders from dundas.json until checked against OSM.

export async function loadMap(THREE, url = 'data/maps/dundas.json') {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Map not found: ' + url);
  return buildMap(THREE, await res.json());
}

const COLORS = {
  platform: 0x3a3f44, concourse: 0x4a4a48, turnstiles: 0x55504a,
  path_tunnel: 0x33383c, hall: 0x4d4944, track_tunnel: 0x26292c
};

// Place rooms on a grid by walking links from the player spawn room.
function layout(map) {
  const pos = {}; const start = map.spawns?.player || map.rooms[0].id;
  pos[start] = [0, 0];
  const queue = [start]; let side = 0;
  const byId = Object.fromEntries(map.rooms.map(r => [r.id, r]));
  while (queue.length) {
    const id = queue.shift(); const [x, z] = pos[id]; const a = byId[id];
    for (const l of map.links) {
      const other = l.from === id ? l.to : l.to === id ? l.from : null;
      if (!other || pos[other]) continue;
      const b = byId[other];
      const stairs = l.via === 'stairs' || l.via === 'track';
      if (stairs) { side = side ? -side : 1; pos[other] = [x, z + side * (a.size[1] / 2 + b.size[1] / 2 + 4)]; }
      else pos[other] = [x + a.size[0] / 2 + b.size[0] / 2, z];
      queue.push(other);
    }
  }
  return pos;
}

export function buildMap(THREE, map) {
  const group = new THREE.Group(); group.name = 'map:' + map.id;
  const pos = layout(map); const rooms = {}; const H = 4;
  for (const r of map.rooms) {
    const [w, d] = r.size; const [x, z] = pos[r.id] || [0, 0];
    const mat = new THREE.MeshStandardMaterial({ color: COLORS[r.type] ?? 0x444444, roughness: 0.85 });
    const room = new THREE.Group(); room.name = r.id; room.position.set(x, 0, z);
    const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.2, d), mat); floor.position.y = -0.1; room.add(floor);
    const ceil = floor.clone(); ceil.position.y = H; room.add(ceil);
    for (const [sx, sz, ww, dd] of [[0, d / 2, w, 0.3], [0, -d / 2, w, 0.3]]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(ww, H, dd), mat); wall.position.set(sx, H / 2, sz); room.add(wall);
    }
    room.userData = { ...r, bounds: { w, d } };
    group.add(room); rooms[r.id] = room;
  }
  const locked = map.links.filter(l => l.locked).map(l => l.to);
  const gates = {};
  for (const id of locked) {
    const room = rooms[id]; if (!room) continue;
    const gate = new THREE.Mesh(new THREE.BoxGeometry(0.4, H, room.userData.bounds.d),
      new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff3a1a, emissiveIntensity: 0.6 }));
    gate.position.set(-room.userData.bounds.w / 2, H / 2, 0); room.add(gate); gates[id] = gate;
  }
  const spawn = rooms[map.spawns?.player]?.position.clone().setY(1.6) ?? new THREE.Vector3(0, 1.6, 0);
  function unlock(goal) {
    if (!map.unlock || goal !== map.unlock.goal) return null;
    const g = gates[map.unlock.opens]; if (g) { g.parent.remove(g); delete gates[map.unlock.opens]; }
    return map.unlock.next_module;
  }
  return { group, rooms, spawn, cover: map.spawns?.cover || [], isLocked: id => !!gates[id], unlock, data: map };
}
