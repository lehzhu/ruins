#!/usr/bin/env node
// Build neighbourhood map data for the game from OpenStreetMap (© OpenStreetMap contributors, ODbL 1.0)
// through the Overpass API. If no Overpass server answers, the same area is read from the main
// OpenStreetMap API instead; the output's `source` says which one was used.
//
//   node tools/osm.mjs <id>|all [--refresh] [--svg out.svg]
//
// Writes data/hoods/<id>.json and data/hoods/index.json. Raw Overpass responses are cached outside
// the repo, in $OSM_CACHE (default: <tmpdir>/ruins-osm); --refresh fetches them again.
//
// Frame: metres from the centre, equirectangular. Before rotation x = east and z = south. The frame
// is then turned by `angle` (radians, positive = from east towards south) so that the main street
// runs along +x:   x = e·cos a + s·sin a,   z = −e·sin a + s·cos a.
// Polygons are open rings (first point not repeated), counter-clockwise seen from above.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// ---------------------------------------------------------------- neighbourhood table
// centre: [lat, lon]. With `cross`, the centre is only a first guess: it is replaced by the mean of
//         the OSM nodes that the two named streets share within 80 m of it. With `pin: true` it is
//         used as it is.
// main:   the street that runs along +x; the measured direction is the one pointing east. `turn` is
//         added to it (Math.PI makes +x point west); `angle` overrides the whole thing.
// R:      playable radius in metres; geometry is clipped at R + margin.
// levels: storeys assumed for a building with neither height nor building:levels.
const HOODS = [
  {
    id: 'queen-spadina', name: 'Queen & Spadina', blurb: 'Brick storefronts and dead streetcars',
    // Pinned to OSM node 23922863 (Queen St W x the southbound Spadina carriageway) and turned half a
    // circle (+x = west-south-west along Queen, +z = north-north-west up Spadina): this is the frame of
    // the old data/district.json and of assets/city/skyline.glb, so the skyline ring still fits.
    centre: [43.6487264, -79.3964806], pin: true, cross: ['Queen Street West', 'Spadina Avenue'], turn: Math.PI,
    main: 'Queen Street West', R: 120, margin: 30, levels: 3,
  },
  // To add a neighbourhood, add a row, e.g.
  // { id: 'kensington', name: 'Kensington Market', blurb: 'Painted rowhouses, narrow market lanes',
  //   centre: [43.6546, -79.4016], cross: ['Augusta Avenue', 'Baldwin Street'], main: 'Baldwin Street',
  //   R: 120, margin: 30, levels: 2.5 },
];

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = process.env.OSM_CACHE || path.join(os.tmpdir(), 'ruins-osm');
// tried in turn; OVERPASS_URL (comma-separated) overrides. All serve the same Overpass API.
const OVERPASS = (process.env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter,https://overpass.private.coffee/api/interpreter').split(',');
const OSM_API = 'https://api.openstreetmap.org/api/0.6';
const LEVEL_H = 3.3, SIMPLIFY = 0.3, MIN_AREA = 4, FETCH_PAD = 60;
const EARTH = 6378137, RAD = Math.PI / 180;
const r2 = v => Math.round(v * 100) / 100;

// ---------------------------------------------------------------- fetch
function fetchRaw(hood, refresh) {
  fs.mkdirSync(CACHE, { recursive: true });
  const file = path.join(CACHE, hood.id + '.json');
  if (!refresh && fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const a = `(around:${hood.R + hood.margin + FETCH_PAD},${hood.centre[0]},${hood.centre[1]})`;
  const q = `[out:json][timeout:120];
(
  way["building"]${a}; relation["building"]${a};
  way["building:part"]${a}; relation["building:part"]${a};
  way["highway"]${a}; way["railway"]${a};
  node["highway"]${a}; node["railway"]${a}; node["emergency"]${a};
  node["natural"="tree"]${a}; way["natural"]${a};
  node["amenity"]${a}; node["shop"]${a}; node["tourism"]${a}; node["office"]${a}; node["craft"]${a};
  node["man_made"]${a}; node["entrance"]${a};
  way["amenity"]${a}; way["shop"]${a}; way["landuse"]${a}; way["leisure"]${a}; way["place"]${a};
  relation["landuse"]${a}; relation["leisure"]${a}; relation["highway"="pedestrian"]${a};
);
out body geom;`;
  const qf = path.join(CACHE, hood.id + '.ql'); fs.writeFileSync(qf, q);
  const pause = s => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, s * 1000);
  // curl, not fetch: node's fetch does not use the HTTPS proxy
  const curl = (...a) => execFileSync('curl', ['-sS', '--fail', '--max-time', '180', '-A', 'ruins-map-build/1.0', '-o', file + '.part', ...a], { stdio: ['ignore', 'ignore', 'pipe'] });
  const why = e => String(e.stderr || e.message).trim().split('\n').pop();
  for (let i = 0; i < OVERPASS.length * 2; i++) {
    const url = OVERPASS[i % OVERPASS.length];
    try {
      curl('--data-urlencode', 'data@' + qf, url);
      const j = JSON.parse(fs.readFileSync(file + '.part', 'utf8'));
      if (!Array.isArray(j.elements)) throw new Error('no elements');
      j.via = 'Overpass API'; fs.writeFileSync(file, JSON.stringify(j)); fs.rmSync(file + '.part'); return j;
    } catch (e) {
      const wait = Math.min(60, 5 * 2 ** i);
      console.error(`${new URL(url).host} attempt ${i + 1} failed (${why(e)}); waiting ${wait} s`); pause(wait);
    }
  }
  // Fallback when no Overpass server answers: the same area from the main OSM API as a bounding box,
  // reshaped to what Overpass "out body geom" returns (ways and relation members carry their geometry).
  const half = hood.R + hood.margin + FETCH_PAD, dLat = half / (RAD * EARTH), dLon = dLat / Math.cos(hood.centre[0] * RAD);
  const bbox = [hood.centre[1] - dLon, hood.centre[0] - dLat, hood.centre[1] + dLon, hood.centre[0] + dLat].map(v => v.toFixed(6)).join(',');
  let err;
  for (let i = 0; i < 4; i++) {
    try {
      curl(`${OSM_API}/map.json?bbox=${bbox}`);
      const j = JSON.parse(fs.readFileSync(file + '.part', 'utf8')), node = new Map(), way = new Map();
      for (const e of j.elements) if (e.type === 'node') node.set(e.id, { lat: e.lat, lon: e.lon });
      for (const e of j.elements) if (e.type === 'way') { e.geometry = e.nodes.map(n => node.get(n)); if (e.geometry.some(g => !g)) { e.nodes = e.nodes.filter(n => node.has(n)); e.geometry = e.geometry.filter(Boolean) } way.set(e.id, e) }
      for (const e of j.elements) if (e.type === 'relation') for (const m of e.members) if (m.type === 'way' && way.has(m.ref)) m.geometry = way.get(m.ref).geometry;
      const out = { via: 'OpenStreetMap API', osm3s: { timestamp_osm_base: new Date().toISOString().slice(0, 19) + 'Z' }, elements: j.elements.filter(e => e.tags) };
      fs.writeFileSync(file, JSON.stringify(out)); fs.rmSync(file + '.part'); return out;
    } catch (e) { err = e; console.error(`OSM API attempt ${i + 1} failed (${why(e)})`); pause(10 * (i + 1)) }
  }
  throw err;
}

// ---------------------------------------------------------------- geometry helpers
const area = p => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1] } return a / 2 };
const centroid = p => { let a = 0, x = 0, z = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length], c = p[i][0] * q[1] - q[0] * p[i][1]; a += c; x += (p[i][0] + q[0]) * c; z += (p[i][1] + q[1]) * c } return Math.abs(a) < 1e-9 ? p[0] : [x / (3 * a), z / (3 * a)] };
const pip = (x, z, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c };
const segDist = (a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz; const t = L ? Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dz) / L)) : 0; return Math.hypot(a[0] + t * dx, a[1] + t * dz) };
const ringDist = p => { let d = Infinity; for (let i = 0; i < p.length; i++) d = Math.min(d, segDist(p[i], p[(i + 1) % p.length])); return pip(0, 0, p) ? 0 : d };
const lineLen = p => { let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return L };

function dp(pts, tol) { // Douglas-Peucker on an open polyline
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1; const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let m = -1, md = tol; const A = pts[a], B = pts[b], dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz);
    for (let i = a + 1; i < b; i++) { const d = L ? Math.abs((pts[i][0] - A[0]) * dz - (pts[i][1] - A[1]) * dx) / L : Math.hypot(pts[i][0] - A[0], pts[i][1] - A[1]); if (d > md) { md = d; m = i } }
    if (m > 0) { keep[m] = 1; st.push([a, m], [m, b]) }
  }
  return pts.filter((_, i) => keep[i]);
}
function simplifyRing(ring, tol) { // closed ring, open representation; split at the two farthest-apart corners
  if (ring.length <= 4) return ring;
  let k = 0, md = -1; for (let i = 1; i < ring.length; i++) { const d = Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]); if (d > md) { md = d; k = i } }
  const a = dp(ring.slice(0, k + 1), tol), b = dp([...ring.slice(k), ring[0]], tol);
  const out = [...a.slice(0, -1), ...b.slice(0, -1)];
  return out.length >= 3 ? out : ring;
}
function clipLine(pts, R) { // polyline against the disc of radius R; returns the pieces inside
  const out = []; let cur = [];
  const ins = p => p[0] * p[0] + p[1] * p[1] <= R * R;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], dx = b[0] - a[0], dz = b[1] - a[1];
    const A = dx * dx + dz * dz, B = 2 * (a[0] * dx + a[1] * dz), C = a[0] * a[0] + a[1] * a[1] - R * R, D = B * B - 4 * A * C;
    const ts = []; if (A > 0 && D > 0) { const s = Math.sqrt(D); for (const t of [(-B - s) / (2 * A), (-B + s) / (2 * A)]) if (t > 0 && t < 1) ts.push(t) }
    const at = t => [a[0] + dx * t, a[1] + dz * t];
    if (ins(a)) { if (!cur.length) cur.push(a); if (ins(b) && !ts.length) cur.push(b); else if (ts.length) { cur.push(at(ts[ts.length - 1])); out.push(cur); cur = [] } }
    else if (ts.length === 2) out.push([at(ts[0]), at(ts[1])]);
    else if (ts.length === 1 && ins(b)) cur = [at(ts[0]), b];
  }
  if (cur.length > 1) out.push(cur);
  return out.filter(p => p.length > 1 && lineLen(p) > 0.5);
}
function clipPoly(ring, R, N = 48) { // Sutherland-Hodgman against a regular N-gon around the disc
  let p = ring; const rr = R / Math.cos(Math.PI / N) * Math.cos(Math.PI / N); // apothem = R
  for (let k = 0; k < N && p.length; k++) {
    const t = (k + .5) / N * 2 * Math.PI, nx = Math.cos(t), nz = Math.sin(t), q = [];
    const d = v => v[0] * nx + v[1] * nz - rr;
    for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], da = d(a), db = d(b); if (da <= 0) q.push(a); if ((da < 0) !== (db < 0) && da !== db) { const s = da / (da - db); q.push([a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s]) } }
    p = q;
  }
  return p;
}
function stitch(ways) { // member ways -> closed rings
  const rings = [], pool = ways.map(w => w.slice()); const same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.02;
  while (pool.length) {
    let cur = pool.pop(), grew = true;
    while (!same(cur[0], cur[cur.length - 1]) && grew) {
      grew = false;
      for (let i = 0; i < pool.length; i++) { const w = pool[i], end = cur[cur.length - 1];
        if (same(w[0], end)) { cur = cur.concat(w.slice(1)); pool.splice(i, 1); grew = true; break }
        if (same(w[w.length - 1], end)) { cur = cur.concat(w.slice().reverse().slice(1)); pool.splice(i, 1); grew = true; break } }
    }
    if (cur.length > 3 && same(cur[0], cur[cur.length - 1])) rings.push(cur);
  }
  return rings;
}

// ---------------------------------------------------------------- tag helpers
function metres(v) { // "12", "12 m", "12.5m", "40 ft", "40'"
  if (v == null) return null; const s = String(v).trim().replace(',', '.'); const m = s.match(/^(-?\d+(?:\.\d+)?)\s*(m|metres?|meters?|ft|feet|')?$/i);
  if (!m) return null; const n = +m[1]; return /^(ft|feet|')$/i.test(m[2] || '') ? n * 0.3048 : n;
}
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : null };
const MAT = {
  brick: 'brick', bricks: 'brick', masonry: 'brick', clinker: 'brick', brick_veneer: 'brick',
  concrete: 'concrete', cement_block: 'concrete', plaster: 'concrete', stucco: 'concrete', cement: 'concrete', render: 'concrete', panel: 'concrete', precast_concrete: 'concrete', reinforced_concrete: 'concrete',
  glass: 'glass', mirror: 'glass', metal: 'glass', steel: 'glass', aluminium: 'glass', curtain_wall: 'glass',
  stone: 'stone', sandstone: 'stone', limestone: 'stone', granite: 'stone', marble: 'stone', terracotta: 'stone',
  wood: 'wood', timber: 'wood', timber_framing: 'wood', vinyl: 'wood', siding: 'wood', clapboard: 'wood',
};
function material(t, h, levels) {
  for (const k of ['building:facade:material', 'building:material', 'building:cladding', 'material']) { const m = MAT[String(t[k] || '').toLowerCase().split(';')[0]]; if (m) return [m, 'tag'] }
  const kind = t.building || t['building:part'] || 'yes', yr = num(String(t.start_date || t['building:year_built'] || t.year_built || '').match(/\d{4}/)?.[0]);
  const lv = levels ?? h / LEVEL_H;
  // a tagged warm facade colour on a tall building means masonry, not curtain wall
  const col = String(t['building:colour'] || t['building:facade:colour'] || '').toLowerCase(), hex = col.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/)?.slice(1).map(v => parseInt(v, 16));
  const warm = /^(red|brown|beige|tan|orange|yellow|maroon|sienna|firebrick|goldenrod|darkred|brick|terracotta|salmon|peru|chocolate|saddlebrown|burlywood|wheat|khaki)$/.test(col) || !!hex && hex[0] > hex[2] + 40 && hex[0] >= hex[1];
  if (/^(church|cathedral|chapel|synagogue|mosque|temple|civic|government|public|courthouse|bank)$/.test(kind)) return ['stone', 'guess'];
  if (/^(shed|hut|cabin|stable|barn)$/.test(kind)) return ['wood', 'guess'];
  if (/^(parking|garage|garages|carport|industrial|warehouse|service|transportation|roof|bridge)$/.test(kind)) return ['concrete', 'guess'];
  if (yr && yr < 1940) return [lv > 12 ? 'stone' : 'brick', 'guess'];
  if (warm) return ['brick', 'guess'];
  if (yr && yr >= 1995 && lv >= 8) return ['glass', 'guess'];
  if (lv >= 14) return ['glass', 'guess'];
  if (lv >= 7) return ['concrete', 'guess'];
  return ['brick', 'guess']; // the low Victorian and Edwardian main-street fabric
}
const FOOD = new Set(['restaurant', 'cafe', 'fast_food', 'bar', 'pub', 'food_court', 'ice_cream', 'biergarten', 'nightclub']);
const DRIVE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'road', 'busway']);
const PATHS = new Set(['service', 'footway', 'pedestrian', 'path', 'steps', 'cycleway', 'track', 'corridor']);
const LANES = { motorway: 4, trunk: 4, primary: 4, secondary: 4, tertiary: 2, unclassified: 2, residential: 2, living_street: 1, road: 2, busway: 2, service: 1 };

// ---------------------------------------------------------------- build
function build(hood, raw) {
  const els = raw.elements, [lat0, lon0] = hood.centre0 = hood.centre;
  const isMain = e => e.type === 'way' && DRIVE.has(e.tags?.highway) && e.tags.name === hood.main;
  // 1. centre: the shared nodes of the two crossing streets
  let centre = hood.centre.slice();
  if (hood.cross && !hood.pin) {
    const near = g => Math.hypot((g.lon - lon0) * RAD * EARTH * Math.cos(lat0 * RAD), (g.lat - lat0) * RAD * EARTH) < 80;
    const nodesOf = name => { const m = new Map(); for (const e of els) if (e.type === 'way' && DRIVE.has(e.tags?.highway) && e.tags.name === name) e.nodes.forEach((n, i) => m.set(n, e.geometry[i])); return m };
    const A = nodesOf(hood.cross[0]), B = nodesOf(hood.cross[1]), sh = [...A].filter(([n, g]) => B.has(n) && near(g)).map(([, g]) => g);
    if (!sh.length) throw new Error(`${hood.id}: ${hood.cross.join(' and ')} share no node near the centre`);
    centre = [sh.reduce((s, g) => s + g.lat, 0) / sh.length, sh.reduce((s, g) => s + g.lon, 0) / sh.length];
    hood.crossNodes = sh.length;
  }
  const kx = RAD * EARTH * Math.cos(centre[0] * RAD), kz = RAD * EARTH;
  const en = g => [(g.lon - centre[1]) * kx, -(g.lat - centre[0]) * kz]; // east, south
  // 2. angle: length-weighted direction of the main street inside R, pointing east
  let angle = hood.angle;
  if (angle == null) {
    let sx = 0, sz = 0;
    for (const e of els) if (isMain(e)) { const p = e.geometry.map(en); for (let i = 1; i < p.length; i++) { if (segDist(p[i - 1], p[i]) > hood.R) continue; let dx = p[i][0] - p[i - 1][0], dz = p[i][1] - p[i - 1][1]; if (dx < 0) { dx = -dx; dz = -dz } sx += dx; sz += dz } }
    if (!sx && !sz) throw new Error(`${hood.id}: main street "${hood.main}" not found`);
    angle = Math.atan2(sz, sx) + (hood.turn || 0);
    if (angle > Math.PI) angle -= 2 * Math.PI;
  }
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const P = g => { const [e, s] = en(g); return [e * ca + s * sa, -e * sa + s * ca] };
  const RC = hood.R + hood.margin;
  const rp = p => p.map(v => [r2(v[0]), r2(v[1])]);
  const ccw = p => area(p) > 0 ? p.slice().reverse() : p; // counter-clockwise seen from above = negative area in (x, z)
  const openRing = p => (p.length > 1 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 0.02) ? p.slice(0, -1) : p;
  const ringsOf = e => { // -> {outer: [ring], inner: [ring]} in local metres
    if (e.type === 'way') { const g = e.geometry.map(P); return (e.nodes[0] === e.nodes[e.nodes.length - 1] && g.length > 3) ? { outer: [openRing(g)], inner: [] } : { outer: [], inner: [] } }
    const mem = (e.members || []).filter(m => m.type === 'way' && m.geometry);
    return { outer: stitch(mem.filter(m => m.role !== 'inner').map(m => m.geometry.map(P))).map(openRing), inner: stitch(mem.filter(m => m.role === 'inner').map(m => m.geometry.map(P))).map(openRing) };
  };
  const clean = ring => ccw(simplifyRing(ring, SIMPLIFY));

  // 3. buildings and building parts
  const shape = (t, ring) => {
    const kind = t.building || t['building:part'];
    const levels = num(t['building:levels']), roofL = num(t['roof:levels']) || 0, roofH = metres(t['roof:height']) || 0;
    let h = metres(t.height) ?? metres(t['building:height']), hSrc = 'height';
    if (h == null && levels != null) { h = levels * LEVEL_H + (roofH || roofL * LEVEL_H * .8); hSrc = 'levels' }
    if (h == null) hSrc = null;
    let minH = metres(t.min_height); if (minH == null && num(t['building:min_level'])) minH = num(t['building:min_level']) * LEVEL_H;
    const o = { h, hSrc, pts: ring, kind };
    if (levels != null) o.levels = levels;
    if (minH) o.minH = r2(minH);
    if (t['roof:shape']) o.roof = t['roof:shape'];
    if (roofH) o.roofH = r2(roofH);
    const colour = t['building:colour'] || t['building:facade:colour']; if (colour) o.colour = colour;
    if (t['roof:colour']) o.roofColour = t['roof:colour'];
    const name = t.name || t['name:en'] || t['addr:housename'] || t.old_name; if (name) o.name = name;
    if (t['addr:housenumber']) o.addr = (t['addr:housenumber'] + ' ' + (t['addr:street'] || '')).trim();
    const yr = String(t.start_date || t['building:year_built'] || t.year_built || '').match(/\d{4}/)?.[0]; if (yr) o.year = +yr;
    if (t.heritage || t['heritage:operator']) o.heritage = 1;
    o._t = t; return o;
  };
  const outlines = [], parts = [];
  for (const e of els) {
    const t = e.tags || {}; if (e.type === 'node' || (!t.building && !t['building:part'])) continue;
    if (t.building === 'no' || t.location === 'underground' || t.layer < 0 && !t.height && !t['building:levels']) continue;
    const { outer, inner } = ringsOf(e);
    for (const ring of outer) {
      const pts = clean(ring); if (pts.length < 3 || Math.abs(area(pts)) < MIN_AREA) continue;
      const o = shape(t, pts); o.id = e.type[0] + e.id;
      const holes = inner.map(clean).filter(hh => hh.length >= 3 && Math.abs(area(hh)) >= MIN_AREA && pip(...centroid(hh), pts)); if (holes.length) o.holes = holes;
      (t.building ? outlines : parts).push(o);
    }
  }
  // a part belongs to the outline that contains it; the outline stays the footprint, the parts hang off it
  for (const p of parts) {
    const c = centroid(p.pts), probe = [c, ...p.pts];
    let best = null, score = 0; for (const o of outlines) { const s = probe.filter(q => pip(q[0], q[1], o.pts)).length; if (s > score) { score = s; best = o } }
    if (best && score >= probe.length * .5) (best.parts ??= []).push(p); else if (!p.minH) outlines.push(p); // free-standing part: treat as a building
  }
  const SMALL = /^(garage|garages|shed|carport|roof|hut|kiosk|service|toilets)$/;
  for (const o of outlines) o._t0 = o.hSrc === 'height' || o.hSrc === 'levels' ? o.h : null; // tagged heights only
  const buildings = [];
  for (const o of outlines) {
    if (ringDist(o.pts) > RC) continue; // buildings are kept whole when any of the footprint is inside R + margin
    const t = o._t, ph = (o.parts || []).map(p => p.h).filter(v => v != null);
    if (o.h == null && ph.length) { o.h = Math.max(...ph); o.hSrc = 'parts' }
    if (o.h == null && !SMALL.test(o.kind)) { // no tag: the median of tagged low-rise neighbours within 35 m, if there are at least three
      const c = centroid(o.pts), near = outlines.filter(q => q !== o && q._t0 && q._t0 <= 8 * LEVEL_H && !SMALL.test(q.kind) && Math.hypot(centroid(q.pts)[0] - c[0], centroid(q.pts)[1] - c[1]) < 35).map(q => q._t0).sort((a, b) => a - b);
      if (near.length >= 3) { o.h = near[near.length >> 1]; o.hSrc = 'neighbours' }
    }
    if (o.h == null) { const k = o.kind, lv = /^(garage|garages|shed|carport|roof|hut|kiosk|service|toilets)$/.test(k) ? 1 : /^(house|detached|semidetached_house|terrace|residential)$/.test(k) ? Math.min(hood.levels, 2.5) : hood.levels; o.h = lv * LEVEL_H; o.hSrc = 'default' }
    const [mat, matSrc] = material(t, o.h, o.levels);
    const b = { h: r2(o.h), pts: rp(o.pts), kind: o.kind, mat, hSrc: o.hSrc, matSrc };
    for (const k of ['levels', 'minH', 'roof', 'roofH', 'colour', 'roofColour', 'name', 'addr', 'year', 'heritage']) if (o[k] != null) b[k] = o[k];
    if (o.holes) b.holes = o.holes.map(rp);
    if (o.parts) b.parts = o.parts.map(p => { const q = { h: r2(p.h ?? o.h), pts: rp(p.pts) }; const pm = material(p._t, q.h, p.levels); q.mat = pm[1] === 'tag' ? pm[0] : mat; for (const k of ['minH', 'levels', 'roof', 'roofH', 'colour', 'roofColour', 'name']) if (p[k] != null) q[k] = p[k]; return q });
    b.id = o.id; buildings.push(b);
  }
  buildings.sort((a, b) => Math.hypot(...centroid(a.pts)) - Math.hypot(...centroid(b.pts)));

  // 4. linear features
  const roads = [], paths = [], sidewalks = [], crossings = [], rails = [], trees = [], landuse = [], parks = [], poi = [], retail = [], streetlights = [];
  const lines = e => clipLine(e.geometry.map(P), RC).map(p => rp(dp(p, SIMPLIFY))).filter(p => p.length > 1);
  for (const e of els) {
    if (e.type !== 'way') continue; const t = e.tags || {};
    if (t.railway === 'tram' && !(t.tunnel && t.tunnel !== 'no')) { rails.push(...lines(e)); continue }
    const k = t.highway; if (!k || t.area === 'yes' || (t.tunnel && t.tunnel !== 'no') || t.indoor === 'yes' || (t.level && num(t.level) !== 0 && k !== 'steps' && !DRIVE.has(k))) continue;
    if (k === 'footway' && t.footway === 'sidewalk') { sidewalks.push(...lines(e)); continue }
    if (k === 'footway' && (t.footway === 'crossing' || t.crossing)) { crossings.push(...lines(e)); continue }
    if (!DRIVE.has(k) && !PATHS.has(k)) continue;
    for (const pts of lines(e)) {
      const lanes = num(t.lanes), w = metres(t.width);
      const o = { n: t.name || '', l: lanes ?? LANES[k] ?? 0, k, pts };
      if (w) o.w = r2(w); if (lanes == null) o.lSrc = 'default';
      if (t.oneway === 'yes' || t.oneway === '-1') o.oneway = 1;
      if (t.surface) o.surface = t.surface; if (t.service) o.service = t.service;
      if (t.bridge && t.bridge !== 'no') o.bridge = 1; if (t.covered === 'yes') o.covered = 1;
      (DRIVE.has(k) ? roads : paths).push(o);
    }
  }
  // 5. areas
  const AREA = t => t.amenity === 'parking' && t.parking !== 'underground' ? 'parking' : (t.highway === 'pedestrian' || t.highway === 'footway') && t.area === 'yes' || t.place === 'square' ? 'plaza'
    : t.leisure === 'park' || t.leisure === 'garden' || t.leisure === 'playground' || t.leisure === 'pitch' ? t.leisure : t.landuse === 'grass' || t.natural === 'grassland' || t.landuse === 'village_green' ? 'grass'
    : t.natural === 'water' ? 'water' : t.landuse === 'construction' || t.landuse === 'brownfield' ? t.landuse : t.natural === 'scrub' || t.natural === 'wood' ? t.natural : null;
  for (const e of els) {
    const t = e.tags || {}; if (e.type === 'node' || t.building) continue; const k = t.railway === 'platform' || t.public_transport === 'platform' ? 'platform' : AREA(t); if (!k) continue;
    for (const ring of ringsOf(e).outer) {
      const pts = clipPoly(ccw(ring), RC); if (pts.length < 3) continue; const c = clean(pts); if (Math.abs(area(c)) < MIN_AREA) continue;
      const o = { k, pts: rp(c) }; if (t.name) o.name = t.name; if (t.surface) o.surface = t.surface; landuse.push(o);
      if (k === 'park' || k === 'garden') parks.push(o.pts);
    }
  }
  // 6. points
  const inR = p => Math.hypot(p[0], p[1]) <= RC;
  for (const e of els) {
    const t = e.tags || {};
    if (e.type === 'way' && t.natural === 'tree_row') { for (const seg of clipLine(e.geometry.map(P), RC)) { const L = lineLen(seg), n = Math.max(2, Math.round(L / 8) + 1); let acc = 0, i = 1; for (let k = 0; k < n; k++) { const d = L * k / (n - 1); while (i < seg.length - 1 && acc + Math.hypot(seg[i][0] - seg[i - 1][0], seg[i][1] - seg[i - 1][1]) < d) { acc += Math.hypot(seg[i][0] - seg[i - 1][0], seg[i][1] - seg[i - 1][1]); i++ } const sl = Math.hypot(seg[i][0] - seg[i - 1][0], seg[i][1] - seg[i - 1][1]) || 1, u = (d - acc) / sl; trees.push([r2(seg[i - 1][0] + (seg[i][0] - seg[i - 1][0]) * u), r2(seg[i - 1][1] + (seg[i][1] - seg[i - 1][1]) * u)]) } } continue }
    let p = null;
    if (e.type === 'node') p = P(e); else if (e.type === 'way' && (t.amenity || t.shop) && e.geometry?.length > 2) p = centroid(openRing(e.geometry.map(P)));
    if (!p || !inR(p)) continue; const x = r2(p[0]), z = r2(p[1]);
    if (e.type === 'node' && t.natural === 'tree') { trees.push([x, z]); continue }
    if (e.type === 'node' && t.highway === 'street_lamp') { streetlights.push([x, z]); continue }
    const type = t.shop ? t.shop : t.amenity ? t.amenity : t.tourism || t.office && 'office' || t.craft
      || (e.type === 'node' && (t.railway === 'tram_stop' || t.highway === 'bus_stop' ? (t.railway || t.highway) : /^(traffic_signals|crossing|stop)$/.test(t.highway || '') ? t.highway : t.emergency === 'fire_hydrant' ? 'fire_hydrant' : /^(surveillance|street_cabinet|utility_pole|manhole)$/.test(t.man_made || '') ? t.man_made : t.railway === 'subway_entrance' ? 'subway_entrance' : null));
    if (!type || (e.type === 'way' && t.amenity === 'parking')) continue;
    poi.push([x, z, type, t.name || '']);
    if (t.shop && t.shop !== 'vacant') retail.push([x, z, 'shop']); else if (FOOD.has(t.amenity)) retail.push([x, z, 'food']);
  }

  const count = a => a.reduce((m, b) => (m[b] = (m[b] || 0) + 1, m), {});
  const out = {
    source: `© OpenStreetMap contributors, ODbL 1.0, via ${raw.via || 'Overpass API'}`,
    id: hood.id, name: hood.name,
    centre: `${hood.cross ? hood.cross.join(' & ') : hood.name}`,
    centreLL: [+centre[0].toFixed(7), +centre[1].toFixed(7)],
    frame: `x,z metres from the centre, rotated so ${hood.main} runs along +x. x = e*cos(angle) + s*sin(angle), z = -e*sin(angle) + s*cos(angle), with e = metres east and s = metres south of centreLL; xBearing is the compass bearing of +x. Polygons are open rings, counter-clockwise seen from above.${hood.turn ? ' Same frame as the old data/district.json and assets/city/skyline.glb.' : ''}`,
    angle, xBearing: r2(((Math.atan2(ca, -sa) / RAD) + 360) % 360), R: hood.R, clip: RC, built: raw.osm3s?.timestamp_osm_base || null,
    buildings, roads, paths, sidewalks, crossings, rails, trees, streetlights, retail, poi, landuse, parks,
  };
  out.stats = { buildings: buildings.length, hSrc: count(buildings.map(b => b.hSrc)), matSrc: count(buildings.map(b => b.matSrc)), named: buildings.filter(b => b.name).length, withParts: buildings.filter(b => b.parts).length, roads: roads.length, paths: paths.length, sidewalks: sidewalks.length, crossings: crossings.length, rails: rails.length, trees: trees.length, streetlights: streetlights.length, poi: poi.length, retail: retail.length, landuse: landuse.length };
  return out;
}

// ---------------------------------------------------------------- output
function toJSON(d) { // one feature per line: diffs stay readable
  const lines = Object.entries(d).map(([k, v]) => Array.isArray(v) && v.length && typeof v[0] === 'object'
    ? `${JSON.stringify(k)}:[\n${v.map(e => JSON.stringify(e)).join(',\n')}\n]` : `${JSON.stringify(k)}:${JSON.stringify(v)}`);
  return '{\n' + lines.join(',\n') + '\n}\n';
}
function toSVG(d, S = 5) {
  const W = (d.clip + 12) * 2 * S, c = W / 2, X = p => (c + p[0] * S).toFixed(1) + ',' + (c + p[1] * S).toFixed(1);
  const poly = (pts, st) => `<polygon points="${pts.map(X).join(' ')}" ${st}/>`, line = (pts, st) => `<polyline points="${pts.map(X).join(' ')}" fill="none" ${st}/>`;
  const MC = { brick: '#9c4a34', concrete: '#8d8d88', glass: '#5d8fb0', stone: '#b9a98a', wood: '#a07a4a' }, LU = { platform: '#8a8f99', parking: '#3b3b44', plaza: '#6d675c', grass: '#35603a', park: '#35603a', garden: '#35603a' };
  const s = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${W}" font-family="sans-serif"><rect width="100%" height="100%" fill="#16181c"/>`];
  d.landuse.forEach(l => s.push(poly(l.pts, `fill="${LU[l.k] || '#444'}" opacity=".8"`)));
  d.roads.forEach(r => s.push(line(r.pts, `stroke="#4a4d55" stroke-width="${Math.max(6, r.l * 3.3) * S}" stroke-linecap="round"`)));
  d.paths.forEach(r => s.push(line(r.pts, r.k === 'service' ? `stroke="#3c3f46" stroke-width="${3.5 * S}"` : `stroke="#c9b458" stroke-width="2" stroke-dasharray="6 4"`)));
  d.sidewalks.forEach(p => s.push(line(p, `stroke="#b9bcc4" stroke-width="${1.6 * S}" opacity=".7"`)));
  d.crossings.forEach(p => s.push(line(p, `stroke="#fff" stroke-width="${2.5 * S}" stroke-dasharray="3 3" opacity=".7"`)));
  d.roads.forEach(r => s.push(line(r.pts, `stroke="#888" stroke-width="1" stroke-dasharray="10 8"`)));
  d.buildings.forEach(b => { s.push(poly(b.pts, `fill="${MC[b.mat]}" stroke="#111" stroke-width="1.5" opacity="${b.hSrc === 'default' ? .55 : 1}"`)); (b.holes || []).forEach(h => s.push(poly(h, `fill="#16181c" stroke="#111"`))); (b.parts || []).forEach(p => s.push(poly(p.pts, `fill="none" stroke="#fff" stroke-width=".8" opacity=".6"`))) });
  d.rails.forEach(p => s.push(line(p, `stroke="#ff4d4d" stroke-width="2"`)));
  d.trees.forEach(t => s.push(`<circle cx="${c + t[0] * S}" cy="${c + t[1] * S}" r="${2 * S}" fill="#4fbf5f" opacity=".8"/>`));
  d.streetlights.forEach(t => s.push(`<circle cx="${c + t[0] * S}" cy="${c + t[1] * S}" r="4" fill="#ffe066"/>`));
  d.poi.forEach(t => s.push(`<circle cx="${c + t[0] * S}" cy="${c + t[1] * S}" r="3" fill="${/signals|crossing|stop|hydrant|bench|waste|bicycle|post_box|cabinet|pole/.test(t[2]) ? '#66d9ff' : '#ff9df0'}"/>`));
  d.buildings.forEach(b => { const q = centroid(b.pts); s.push(`<text x="${c + q[0] * S}" y="${c + q[1] * S}" font-size="11" fill="#fff" text-anchor="middle">${b.h}${b.hSrc === 'default' ? '?' : ''}${b.name ? ' ' + b.name.replace(/[<&>]/g, '') : ''}</text>`) });
  const seen = new Set(); d.roads.forEach(r => { if (!r.n || seen.has(r.n)) return; const big = d.roads.filter(q => q.n === r.n).sort((a, b) => lineLen(b.pts) - lineLen(a.pts))[0].pts, m = [(big[0][0] + big[1][0]) / 2, (big[0][1] + big[1][1]) / 2]; seen.add(r.n); s.push(`<text x="${c + m[0] * S}" y="${c + m[1] * S}" font-size="15" font-weight="bold" fill="#ffd24d" stroke="#000" stroke-width=".4">${r.n}</text>`) });
  s.push(`<circle cx="${c}" cy="${c}" r="${d.R * S}" fill="none" stroke="#fff" stroke-dasharray="8 6"/><circle cx="${c}" cy="${c}" r="${d.clip * S}" fill="none" stroke="#777" stroke-dasharray="3 6"/>`);
  const na = [-Math.sin(d.angle), -Math.cos(d.angle)]; // north in the rotated frame
  s.push(`<line x1="60" y1="60" x2="${60 + na[0] * 40}" y2="${60 + na[1] * 40}" stroke="#fff" stroke-width="3"/><text x="${60 + na[0] * 52}" y="${64 + na[1] * 52}" fill="#fff" font-size="16" text-anchor="middle">N</text><text x="20" y="${W - 16}" fill="#fff" font-size="14">${d.name} · R ${d.R} m · brick red, concrete grey, glass blue, stone tan · pale = default height · red = tram track · green = tree · pink = shop or amenity · cyan = street furniture</text></svg>`);
  return s.join('\n');
}

const args = process.argv.slice(2), want = args.find(a => !a.startsWith('--')), refresh = args.includes('--refresh'), svgAt = args.indexOf('--svg');
if (!want) { console.error('usage: node tools/osm.mjs <id>|all [--refresh] [--svg out.svg]\nids: ' + HOODS.map(h => h.id).join(', ')); process.exit(1) }
const todo = want === 'all' ? HOODS : HOODS.filter(h => h.id === want);
if (!todo.length) { console.error('unknown neighbourhood: ' + want); process.exit(1) }
fs.mkdirSync(path.join(ROOT, 'data/hoods'), { recursive: true });
const idxFile = path.join(ROOT, 'data/hoods/index.json');
const index = fs.existsSync(idxFile) ? JSON.parse(fs.readFileSync(idxFile, 'utf8')) : [];
for (const hood of todo) {
  const d = build(hood, fetchRaw(hood, refresh));
  fs.writeFileSync(path.join(ROOT, 'data/hoods', hood.id + '.json'), toJSON(d));
  if (svgAt >= 0) fs.writeFileSync(todo.length > 1 ? args[svgAt + 1].replace(/(\.svg)?$/, '-' + hood.id + '.svg') : args[svgAt + 1], toSVG(d));
  const e = { id: hood.id, name: hood.name, blurb: hood.blurb, centre: d.centreLL, angle: d.angle, R: hood.R }, i = index.findIndex(x => x.id === hood.id);
  if (i >= 0) index[i] = e; else index.push(e);
  console.log(hood.id, 'centre', d.centreLL.join(','), `(${hood.crossNodes ?? 0} shared nodes)`, 'angle', d.angle.toFixed(5), 'rad =', (d.angle / RAD).toFixed(2) + '°', JSON.stringify(d.stats));
}
index.sort((a, b) => HOODS.findIndex(h => h.id === a.id) - HOODS.findIndex(h => h.id === b.id));
fs.writeFileSync(idxFile, '[\n' + index.filter(e => HOODS.some(h => h.id === e.id)).map(e => JSON.stringify(e)).join(',\n') + '\n]\n');
