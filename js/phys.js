/* phys.js : collision, character controller, prop rigid bodies, carry and player locomotion for Scrawl / DYSRONTO.
   Plain script, defines window.Phys.  three.js r128 (global THREE or passed as T).  Custom solver, no dependencies.
   (If a full solver is ever needed: cannon-es, MIT, https://cdn.jsdelivr.net/npm/cannon-es@0.20.0/dist/cannon-es.js . Not used here.)

   The physical world is the UNION of four things, and every query below sees all of them:
     voxels      the 1 m grid, through the solid(x,y,z) function given to init (y < 0 is ground)
     statics     level.colliders   [{min,max,kind,material}]  axis-aligned boxes. min/max are {x,y,z} or [x,y,z]. Re-read every frame
                 (entries may be getters); an entry with .dead / .disabled / an empty box is skipped; an entry with .vel is kinematic.
     kinematic   level.train.colliders() -> [{min,max,kind,material[,vel]}] in world space, re-read every frame; velocity is taken
                 from .vel or from the frame-to-frame motion, so bodies and characters ride and get shoved by it.
     props       level.props  [{id, object, shape:'box'|'cyl', half:[hx,hy,hz], mass(kg), material, breakable, hp[, offset:[x,y,z], sounds:[soft,hard]]}]
                 dynamic rigid bodies. Phys owns object.position / object.quaternion once registered. 'cyl' is a Y-axis cylinder,
                 radius half[0], half height half[1]. The shape is centred on `offset` in object space; when offset is missing it is
                 taken from the object's bounding box, so both centre-origin and base-origin models work. Objects are assumed to
                 sit under a parent with an identity world transform. Props pushed onto level.props later are picked up.

   SETUP      Phys.init({T, solid, scene, onSound(name,pos,vol)})          Phys.setLevel(level | null)
   PER FRAME  Phys.update(dt)            once per frame, after the level/train moved and before characters move
   QUERY      Phys.raycast(origin, dir, max[, opts]) -> {t, point, normal, kind:'voxel'|'static'|'prop'|'train', id, body, material} | null
                                         opts {props:false, voxels:false, statics:false, ignore:body}
              Phys.overlap(min, max)     any voxel / static / kinematic box in the AABB -> bool
   BODIES     Phys.impulse(id|body, point, impulseVec[, damage])   N·s at a world point; bullets ~4-10, melee ~40, kick ~80
              Phys.explode(point, radius, strength[, damage])      radial impulse (strength N·s at the centre) on every prop in range
              Phys.damage(id|body, amount[, point])                hp -= amount; breakable props at hp <= 0 break
              Phys.addProp(prop) -> body      Phys.removeProp(id|body)      Phys.body(id)      Phys.bodies      Phys.wake(point, radius)
              level.onPropEvent(prop, kind, data) -> true when the level broke / removed the prop (Phys then drops the body).  kinds sent:
                'impact' {speed, point}   'scrape' {speed}   'shot' {point, normal, force, own:true}   'break' {point}   'pickup'   'drop'   'throw' {speed}
              When the level has onPropEvent it owns prop sounds and hp; without it Phys plays impact sounds through onSound and tracks hp itself.
              level.hooks.propHit is set by Phys (if the level has hooks and it is unset): bullets that level.hit() lands on a prop push it.
              A collider with push(px, pz, dx, dz, strength) (swing doors, gate paddles) is shoved when a character presses on it.
   CHARACTER  Phys.moveCapsule(c, desiredVel, dt) -> c      see the comment on the function. Used for the player and every NPC.
              Phys.removeCapsule(c)
   CARRY      Phys.grab(origin, dir[, {capsule, reach, maxMass}]) -> body|null     Phys.aim(origin, dir[, opts]) -> body|null (grabbable?)
              Phys.carry(origin, dir, dt[, holderVel])   every frame while holding      Phys.throwHeld(dir[, power]) / Phys.drop()
              Phys.held -> body|null
   PLAYER     Phys.playerStep(c, input, dt) -> Phys.player      natural locomotion + camera motion, see the comment on the function
              Phys.player = {stridePhase, speed, sprintK, landK, ...}  read by the viewmodel
   STATS      Phys.stats = {bodies, awake, contacts, statics, kinematic, ms}  (ms: smoothed cost of update)                         */
(function () {
'use strict';
const Phys = {}, GRAV = 12.5, EPS = 1e-6;
/* friction, restitution, [soft, hard] impact events (Station.makeSynth names; override per prop with prop.sounds) */
const MAT = {
  metal: { f: .56, r: .2, snd: ['prop_bump', 'bin_crash'] }, steel: { f: .56, r: .2, snd: ['prop_bump', 'bin_crash'] }, plastic: { f: .55, r: .28, snd: ['prop_rock', 'chair_clatter'] },
  wood: { f: .55, r: .18, snd: ['prop_bump', 'table_crash'] }, cardboard: { f: .7, r: .04, snd: ['prop_rock', 'prop_bump'] }, paper: { f: .65, r: .02, snd: ['prop_rock', 'prop_rock'] }, glass: { f: .35, r: .1, snd: ['glass_crack', 'glass_break'] },
  machine: { f: .6, r: .05, snd: ['vend_hit', 'vend_crash'] }, rubber: { f: .9, r: .45, snd: ['prop_rock', 'prop_bump'] }, concrete: { f: .7, r: .08, snd: ['prop_bump', 'door_slam'] },
  def: { f: .55, r: .15, snd: ['prop_bump', 'prop_bump'] } };
const cfg = Phys.cfg = { gravity: GRAV, maxSub: 4, iters: 6, sleepV: .018, sleepT: .5, hardSpeed: 3.6, carryForce: 640, carryMax: 40, reach: 2.5, throwImpulse: 120, throwMax: 12 };
let T = null, solidFn = () => false, scene = null, onSound = null, level = null, camLift = null, frameN = 0, nProps = 0;
const statics = [], kin = [], bodies = [], capsules = [], big = [];
let nStat = 0, nKin = 0, gridSum = NaN, grid = new Map(), qid = 0;
const stats = Phys.stats = { bodies: 0, awake: 0, contacts: 0, statics: 0, kinematic: 0, ms: 0 };
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, hyp = Math.hypot, abs = Math.abs, fl = Math.floor;
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

// ---------------------------------------------------------------- world boxes: statics (grid), kinematic, voxels
const mkBox = () => ({ x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0, vx: 0, vy: 0, vz: 0, kind: 'static', material: null, type: 0, ref: null, q: 0, px: 0, py: 0, pz: 0, seen: 0 });
function fill(b, e) {
  if (!e || e.dead || e.disabled) return false; const mn = e.min, mx = e.max; if (!mn || !mx) return false;
  if (mn.x === undefined) { b.x0 = mn[0]; b.y0 = mn[1]; b.z0 = mn[2]; b.x1 = mx[0]; b.y1 = mx[1]; b.z1 = mx[2] } else { b.x0 = mn.x; b.y0 = mn.y; b.z0 = mn.z; b.x1 = mx.x; b.y1 = mx.y; b.z1 = mx.z }
  if (!(b.x1 > b.x0 && b.y1 > b.y0 && b.z1 > b.z0)) return false; b.kind = e.kind || 'static'; b.material = e.material || null; b.ref = e; return true }
const LEGACY = { vend: 1, bin: 1, table: 1, chair: 1, glass: 1, shutter: 1, elevdoor: 1 };
function refresh(dt) {
  let n = 0, k = 0, sum = 0; const src = level && level.colliders;
  const addKin = (e, def, sp) => { const b = kin[k] || (kin[k] = mkBox()); if (!fill(b, e)) return; b.type = 1; if (!e.kind) b.kind = def; const v = e.vel, h = e.__ph;
    if (v) { const ar = v.x === undefined; b.vx = ar ? v[0] : v.x; b.vy = ar ? v[1] : v.y; b.vz = ar ? v[2] : v.z }
    else if (sp != null) { b.vx = sp; b.vy = b.vz = 0 }
    else if (h && h[3] === frameN - 1 && dt > 1e-4 && abs(b.x0 - h[0]) < 3 && abs(b.y0 - h[1]) < 3 && abs(b.z0 - h[2]) < 3) { b.vx = (b.x0 - h[0]) / dt; b.vy = (b.y0 - h[1]) / dt; b.vz = (b.z0 - h[2]) / dt } else if (!(h && h[3] === frameN)) b.vx = b.vy = b.vz = 0;
    if (!v && sp == null) { if (h) { if (h[3] !== frameN) { h[0] = b.x0; h[1] = b.y0; h[2] = b.z0; h[3] = frameN } } else try { e.__ph = [b.x0, b.y0, b.z0, frameN] } catch (err) {} } k++ };
  if (src) for (let i = 0; i < src.length; i++) { const e = src[i]; if (e && e.vel) { addKin(e, 'static'); continue } const b = statics[n] || (statics[n] = mkBox()); if (!fill(b, e)) continue; b.type = 0; n++; sum += (b.x0 + b.y0 * 1.7 + b.z0 * 2.9 + b.x1 * 4.3 + b.y1 * 5.1 + b.z1 * 6.7) * (1 + (n & 7)) }
  else if (level && level.interactables) { // level without a collider list yet: solid boxes from its knock-over props and panels
    for (const a of level.interactables) { if (!LEGACY[a.kind] || a.dead || a.down || !a.box || (a.kind === 'glass' && a.hp < 2)) continue; const b = statics[n] || (statics[n] = mkBox()); if (!fill(b, a.box)) continue; b.kind = a.kind; b.material = a.kind === 'glass' ? 'glass' : 'metal'; b.type = 0; b.ref = a; n++; sum += (b.x0 + b.y0 * 1.7 + b.z0 * 2.9 + b.x1 * 4.3 + b.y1 * 5.1 + b.z1 * 6.7) * (1 + (n & 7)) } }
  const tr = level && level.train; if (tr && typeof tr.colliders === 'function') { const l = tr.colliders(); const sp = typeof tr.speed === 'number' ? tr.speed : null; if (l) for (let i = 0; i < l.length; i++) addKin(l[i], 'train', sp) }
  nKin = k; if (n !== nStat || sum !== gridSum) { nStat = n; gridSum = sum; grid = new Map(); big.length = 0;
    for (let i = 0; i < n; i++) { const b = statics[i], cx0 = fl(b.x0 / 4), cx1 = fl(b.x1 / 4), cz0 = fl(b.z0 / 4), cz1 = fl(b.z1 / 4); if ((cx1 - cx0 + 1) * (cz1 - cz0 + 1) > 80) { big.push(b); continue }
      for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) { const key = (cx + 4096) * 8192 + cz + 4096; let a = grid.get(key); if (!a) grid.set(key, a = []); a.push(b) } } }
  if (level && level.props && level.props.length !== nProps) { for (const p of level.props) if (p && !p._body) addProp(p); nProps = level.props.length }
  stats.statics = nStat; stats.kinematic = nKin }
/* static + kinematic boxes touching an AABB -> out (no voxels) */
function gather(x0, y0, z0, x1, y1, z1, out) { out.length = 0; qid++;
  const cx0 = fl(x0 / 4), cx1 = fl(x1 / 4), cz0 = fl(z0 / 4), cz1 = fl(z1 / 4);
  for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) { const a = grid.get((cx + 4096) * 8192 + cz + 4096); if (!a) continue; for (let i = 0; i < a.length; i++) { const b = a[i]; if (b.q === qid) continue; b.q = qid; if (b.x0 < x1 && b.x1 > x0 && b.y0 < y1 && b.y1 > y0 && b.z0 < z1 && b.z1 > z0) out.push(b) } }
  for (let i = 0; i < big.length; i++) { const b = big[i]; if (b.x0 < x1 && b.x1 > x0 && b.y0 < y1 && b.y1 > y0 && b.z0 < z1 && b.z1 > z0) out.push(b) }
  for (let i = 0; i < nKin; i++) { const b = kin[i], m = .6; if (b.x0 - m < x1 && b.x1 + m > x0 && b.y0 - m < y1 && b.y1 + m > y0 && b.z0 - m < z1 && b.z1 + m > z0) out.push(b) }
  return out }
const VB = []; let nVB = 0;
/* voxel boxes touching an AABB appended to out (pooled, valid until the next call) */
function gatherVox(x0, y0, z0, x1, y1, z1, out) { nVB = 0;
  for (let x = fl(x0); x <= fl(x1); x++) for (let z = fl(z0); z <= fl(z1); z++) for (let y = fl(y0); y <= fl(y1); y++) if (solidFn(x, y, z)) { const b = VB[nVB] || (VB[nVB] = mkBox()); nVB++; b.type = 2; b.kind = 'voxel'; b.x0 = x; b.y0 = y; b.z0 = z; b.x1 = x + 1; b.y1 = y + 1; b.z1 = z + 1; out.push(b) }
  return out }
Phys.overlap = function (mn, mx) { const L = []; gather(mn.x, mn.y, mn.z, mx.x, mx.y, mx.z, L); if (L.length) return true; for (let x = fl(mn.x); x <= fl(mx.x); x++) for (let z = fl(mn.z); z <= fl(mx.z); z++) for (let y = fl(mn.y); y <= fl(mx.y); y++) if (solidFn(x, y, z)) return true; return false };

// ---------------------------------------------------------------- rigid bodies
let N0 = 0, N1 = 0, N2 = 0, C0 = 0, C1 = 0, C2 = 0, L0 = 0, L1 = 0, L2 = 0; // scratch outputs
function updR(b) { const x = b.qx, y = b.qy, z = b.qz, w = b.qw, R = b.R;
  R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y - w * z); R[2] = 2 * (x * z + w * y); R[3] = 2 * (x * y + w * z); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z - w * x); R[6] = 2 * (x * z - w * y); R[7] = 2 * (y * z + w * x); R[8] = 1 - 2 * (x * x + y * y);
  b.ex = abs(R[0]) * b.hx + abs(R[1]) * b.hy + abs(R[2]) * b.hz; b.ey = abs(R[3]) * b.hx + abs(R[4]) * b.hy + abs(R[5]) * b.hz; b.ez = abs(R[6]) * b.hx + abs(R[7]) * b.hy + abs(R[8]) * b.hz;
  if (b.shape === 1) { // tighter: cylinder extents
    const r = b.hx, h = b.hy; b.ex = abs(R[1]) * h + r * Math.sqrt(Math.max(0, 1 - R[1] * R[1])); b.ey = abs(R[4]) * h + r * Math.sqrt(Math.max(0, 1 - R[4] * R[4])); b.ez = abs(R[7]) * h + r * Math.sqrt(Math.max(0, 1 - R[7] * R[7])) } }
function toLocal(b, x, y, z) { const R = b.R; x -= b.px; y -= b.py; z -= b.pz; L0 = R[0] * x + R[3] * y + R[6] * z; L1 = R[1] * x + R[4] * y + R[7] * z; L2 = R[2] * x + R[5] * y + R[8] * z }
/* world-space I^-1 * v -> C0..2 */
function iMul(b, x, y, z) { const R = b.R; const lx = (R[0] * x + R[3] * y + R[6] * z) * b.ii0, ly = (R[1] * x + R[4] * y + R[7] * z) * b.ii1, lz = (R[2] * x + R[5] * y + R[8] * z) * b.ii2; C0 = R[0] * lx + R[1] * ly + R[2] * lz; C1 = R[3] * lx + R[4] * ly + R[5] * lz; C2 = R[6] * lx + R[7] * ly + R[8] * lz }
function applyImp(b, rx, ry, rz, jx, jy, jz) { b.vx += jx * b.im; b.vy += jy * b.im; b.vz += jz * b.im; iMul(b, ry * jz - rz * jy, rz * jx - rx * jz, rx * jy - ry * jx); b.wx += C0; b.wy += C1; b.wz += C2 }
/* 1 / effective mass of body b at offset r along n */
function invEff(b, rx, ry, rz, nx, ny, nz) { const cx = ry * nz - rz * ny, cy = rz * nx - rx * nz, cz = rx * ny - ry * nx; iMul(b, cx, cy, cz); return b.im + (C1 * rz - C2 * ry) * nx + (C2 * rx - C0 * rz) * ny + (C0 * ry - C1 * rx) * nz }
/* is a world point inside the shape? returns depth (>0) and the outward surface normal in N0..2 */
function inside(b, x, y, z) { toLocal(b, x, y, z); const R = b.R;
  if (b.shape === 1) { const rho = hyp(L0, L2), dr = b.hx - rho, dc = b.hy - abs(L1); if (dr <= 0 || dc <= 0) return 0;
    if (dc < dr) { const s = L1 < 0 ? -1 : 1; N0 = R[1] * s; N1 = R[4] * s; N2 = R[7] * s; return dc }
    const ix = rho > EPS ? L0 / rho : 1, iz = rho > EPS ? L2 / rho : 0; N0 = R[0] * ix + R[2] * iz; N1 = R[3] * ix + R[5] * iz; N2 = R[6] * ix + R[8] * iz; return dr }
  const ax = b.hx - abs(L0), ay = b.hy - abs(L1), az = b.hz - abs(L2); if (ax <= 0 || ay <= 0 || az <= 0) return 0;
  if (ax < ay && ax < az) { const s = L0 < 0 ? -1 : 1; N0 = R[0] * s; N1 = R[3] * s; N2 = R[6] * s; return ax }
  if (ay < az) { const s = L1 < 0 ? -1 : 1; N0 = R[1] * s; N1 = R[4] * s; N2 = R[7] * s; return ay }
  const s = L2 < 0 ? -1 : 1; N0 = R[2] * s; N1 = R[5] * s; N2 = R[8] * s; return az }
/* signed distance from a world point to the shape; closest surface point in C0..2, direction shape->point in N0..2 */
function closest(b, x, y, z) { const d = inside(b, x, y, z); if (d > 0) { C0 = x + N0 * d; C1 = y + N1 * d; C2 = z + N2 * d; return -d }
  let cx, cy, cz; const R = b.R;
  if (b.shape === 1) { const rho = hyp(L0, L2), k = rho > b.hx ? b.hx / rho : 1; cx = L0 * k; cz = L2 * k; cy = clamp(L1, -b.hy, b.hy) } else { cx = clamp(L0, -b.hx, b.hx); cy = clamp(L1, -b.hy, b.hy); cz = clamp(L2, -b.hz, b.hz) }
  C0 = b.px + R[0] * cx + R[1] * cy + R[2] * cz; C1 = b.py + R[3] * cx + R[4] * cy + R[5] * cz; C2 = b.pz + R[6] * cx + R[7] * cy + R[8] * cz;
  const dx = x - C0, dy = y - C1, dz = z - C2, l = hyp(dx, dy, dz); if (l > EPS) { N0 = dx / l; N1 = dy / l; N2 = dz / l } else { N0 = 0; N1 = 1; N2 = 0 } return l }

function addProp(p) {
  if (p._body) return p._body; const o = p.object, h = p.half || [.25, .25, .25], shape = p.shape === 'cyl' ? 1 : 0, m = Math.max(.05, p.mass || 5), mat = MAT[p.material] || MAT.def;
  const b = { id: p.id != null ? p.id : 'prop' + bodies.length, prop: p, obj: o, shape, hx: h[0], hy: h[1], hz: shape ? h[0] : h[2], mass: m, im: 1 / m, ii0: 0, ii1: 0, ii2: 0, px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, R: new Float32Array(9),
    vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, ex: 0, ey: 0, ez: 0, ox: 0, oy: 0, oz: 0, rad: 0, material: p.material || 'def', fric: mat.f, rest: mat.r, snd: p.sounds || mat.snd, asleep: false, still: 0, nc: 0, hit: 0, hitX: 0, hitY: 0, hitZ: 0, sndT: 0,
    hp: p.hp != null ? p.hp : 1e9, breakable: !!p.breakable, dead: false, holder: null, holdT: 0, touchC: null, touchF: 0, cx: 0, cy: 0, cz: 0, pts: null, np: 0, dyn: 0, kind: 'prop' };
  const hx = b.hx, hy = b.hy, hz = b.hz;
  if (shape) { const I = m * (3 * hx * hx + 4 * hy * hy) / 12; b.ii0 = b.ii2 = 1 / I; b.ii1 = 1 / (m * hx * hx / 2) } else { b.ii0 = 3 / (m * (hy * hy + hz * hz)); b.ii1 = 3 / (m * (hx * hx + hz * hz)); b.ii2 = 3 / (m * (hx * hx + hy * hy)) }
  b.rad = shape ? hyp(hx, hy) : hyp(hx, hy, hz);
  const P = [];
  if (shape) { for (const s of [-1, 1]) { for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + (s > 0 ? .39 : 0); P.push(Math.cos(a) * hx, s * hy, Math.sin(a) * hx) } P.push(0, s * hy, 0) } for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; P.push(Math.cos(a) * hx, 0, Math.sin(a) * hx) } b.dyn = P.length / 3; P.push(0, 0, 0, 0, 0, 0, 0, 0, 0) }
  else { for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) P.push(x * hx, y * hy, z * hz); P.push(hx, 0, 0, -hx, 0, 0, 0, hy, 0, 0, -hy, 0, 0, 0, hz, 0, 0, -hz);
    if (Math.max(hx, hy, hz) > .45) for (const a of [-1, 1]) for (const c of [-1, 1]) P.push(0, a * hy, c * hz, a * hx, 0, c * hz, a * hx, c * hy, 0); b.dyn = P.length / 3 }
  b.pts = new Float32Array(P); b.np = P.length / 3;
  if (o) { if (o.updateMatrixWorld) o.updateMatrixWorld(true); const q = o.quaternion; b.qx = q.x; b.qy = q.y; b.qz = q.z; b.qw = q.w; updR(b);
    let off = p.offset; if (!off && T && o.isObject3D) { const bb = new T.Box3().setFromObject(o); if (!bb.isEmpty()) { const c = bb.getCenter(new T.Vector3()).sub(o.position); const R = b.R; off = [R[0] * c.x + R[3] * c.y + R[6] * c.z, R[1] * c.x + R[4] * c.y + R[7] * c.z, R[2] * c.x + R[5] * c.y + R[8] * c.z]; for (let i = 0; i < 3; i++) if (abs(off[i]) < .02) off[i] = 0 } }
    off = off || [0, 0, 0]; b.ox = off[0]; b.oy = off[1]; b.oz = off[2]; const R = b.R; b.px = o.position.x + R[0] * b.ox + R[1] * b.oy + R[2] * b.oz; b.py = o.position.y + R[3] * b.ox + R[4] * b.oy + R[5] * b.oz; b.pz = o.position.z + R[6] * b.ox + R[7] * b.oy + R[8] * b.oz }
  else updR(b);
  b.asleep = !p.awake; p._body = b; b.idx = bodies.length; bodies.push(b); stats.bodies = bodies.length; return b }
function removeProp(x) { const b = getBody(x); if (!b) return; const i = bodies.indexOf(b); if (i >= 0) bodies.splice(i, 1); if (b.prop) b.prop._body = null; if (held && held.b === b) held = null; b.dead = true; stats.bodies = bodies.length }
function getBody(x) { if (x == null) return null; if (typeof x === 'object' && x.R) return x; if (typeof x === 'object' && x._body) return x._body; for (let i = 0; i < bodies.length; i++) if (bodies[i].id === x) return bodies[i]; return null }
function wake(b) { if (b.asleep) { b.asleep = false } b.still = 0 }
function syncObj(b) { const o = b.obj; if (!o) return; const R = b.R; o.position.set(b.px - (R[0] * b.ox + R[1] * b.oy + R[2] * b.oz), b.py - (R[3] * b.ox + R[4] * b.oy + R[5] * b.oz), b.pz - (R[6] * b.ox + R[7] * b.oy + R[8] * b.oz)); o.quaternion.set(b.qx, b.qy, b.qz, b.qw) }
function emit(kind, b, data) { if (!level || !level.onPropEvent || b.dead) return false; let r = false; try { r = level.onPropEvent(b.prop || b.id, kind, data || {}) === true } catch (err) { console.error(err) } if (r && kind !== 'break') { removeProp(b) } return r }
const v3 = (x, y, z) => T ? new T.Vector3(x, y, z) : { x, y, z };
function sound(name, x, y, z, v) { if (onSound && name) onSound(name, T ? new T.Vector3(x, y, z) : { x, y, z }, v) }
function damage(x, amt, pt, nrm) { const b = getBody(x); if (!b || b.dead) return; if (level && level.onPropEvent) { emit('shot', b, { point: pt || v3(b.px, b.py, b.pz), normal: nrm || null, force: amt, own: true }); return } b.hp -= amt; if (b.hp <= 0 && b.breakable) breakBody(b, pt) }
function breakBody(b, pt) { if (b.dead) return; const lv = level && level.onPropEvent; if (!lv) sound(b.snd[1], b.px, b.py, b.pz, 1); const handled = emit('break', b, { point: pt || v3(b.px, b.py, b.pz) }); removeProp(b); if (!handled && b.obj) b.obj.visible = false }
Phys.impulse = function (x, pt, j, dmg) { if (x && x.x !== undefined && !x.R && !x._body) { const h = j, p0 = x; x = h && (h.body || h.id); j = pt; pt = p0; dmg = undefined } // also accepts (point, impulseVec, raycastHit)
  const b = getBody(x); if (!b || b.dead) return null; wake(b); applyImp(b, pt.x - b.px, pt.y - b.py, pt.z - b.pz, j.x, j.y, j.z); const s = hyp(j.x, j.y, j.z) * b.im; if (s > b.hit) { b.hit = s; b.hitX = pt.x; b.hitY = pt.y; b.hitZ = pt.z } if (dmg) damage(b, dmg, pt, null); return b };
Phys.explode = function (pt, radius, strength, dmg) { for (let i = bodies.length - 1; i >= 0; i--) { const b = bodies[i], dx = b.px - pt.x, dy = b.py - pt.y + .25, dz = b.pz - pt.z, d = hyp(dx, dy, dz); if (d > radius + b.rad) continue; const k = Math.max(0, 1 - d / (radius + b.rad)), s = strength * k / (d || 1); wake(b);
    applyImp(b, (Math.random() - .5) * b.hx, (Math.random() - .5) * b.hy, (Math.random() - .5) * b.hz, dx * s, dy * s + strength * k * .25, dz * s); if (dmg) damage(b, dmg * k, pt) } };
Phys.wake = function (pt, r) { for (const b of bodies) if (!pt || hyp(b.px - pt.x, b.py - pt.y, b.pz - pt.z) < (r || 2) + b.rad) wake(b) };

// contacts
const CT = []; let nC = 0;
function contact(a, b, x, y, z, nx, ny, nz, depth, vx, vy, vz, mu) { if (nC >= 900) return; const c = CT[nC] || (CT[nC] = {}); nC++; c.a = a; c.b = b; c.x = x; c.y = y; c.z = z; c.nx = nx; c.ny = ny; c.nz = nz; c.d = depth; c.vx = vx; c.vy = vy; c.vz = vz; c.mu = mu; c.jn = 0; c.jt = 0; c.rv = 0; a.nc++; if (b) b.nc++ }
const GL = [], CORN = [0, 0, 0];
function facePick(b, px, py, pz, x0, y0, z0, x1, y1, z1, mask, rvx, rvy, rvz) { // choose the face a point is pushed out of. mask bit set = face unusable. Result N0..2, returns depth
  let best = 1e9, alt = 1e9, bn = 2, an = 2; const cx = b.px, cy = b.py, cz = b.pz;
  const t = (i, d, ok) => { if (mask & (1 << i)) return; if (d < alt) { alt = d; an = i } if (ok && d < best) { best = d; bn = i } };
  t(0, x1 - px, cx > x1 - .02 || rvx > 1); t(1, px - x0, cx < x0 + .02 || rvx < -1); t(2, y1 - py, cy > y1 - .02 || rvy > 1); t(3, py - y0, cy < y0 + .02 || rvy < -1); t(4, z1 - pz, cz > z1 - .02 || rvz > 1); t(5, pz - z0, cz < z0 + .02 || rvz < -1);
  if (best > 1e8) { best = alt; bn = an } if (best > 1e8) { best = y1 - py; bn = 2 }
  N0 = bn === 0 ? 1 : bn === 1 ? -1 : 0; N1 = bn === 2 ? 1 : bn === 3 ? -1 : 0; N2 = bn === 4 ? 1 : bn === 5 ? -1 : 0; return best }
function collideWorld(b, h) {
  const R = b.R, P = b.pts, m = .05; gather(b.px - b.ex - m, b.py - b.ey - m, b.pz - b.ez - m, b.px + b.ex + m, b.py + b.ey + m, b.pz + b.ez + m, GL);
  let np = b.np;
  if (b.shape === 1) { // exact lowest point of each rim and of the mid section, so cylinders roll smoothly
    const gx = -R[3], gz = -R[5], l = hyp(gx, gz); let k = b.dyn * 3; if (l > .02) { const ux = gx / l * b.hx, uz = gz / l * b.hx; P[k] = ux; P[k + 1] = b.hy; P[k + 2] = uz; P[k + 3] = ux; P[k + 4] = -b.hy; P[k + 5] = uz; P[k + 6] = ux; P[k + 7] = 0; P[k + 8] = uz } else np = b.dyn }
  for (let i = 0; i < np; i++) { const lx = P[i * 3], ly = P[i * 3 + 1], lz = P[i * 3 + 2], rx = R[0] * lx + R[1] * ly + R[2] * lz, ry = R[3] * lx + R[4] * ly + R[5] * lz, rz = R[6] * lx + R[7] * ly + R[8] * lz, x = b.px + rx, y = b.py + ry, z = b.pz + rz;
    const ix = fl(x), iy = fl(y), iz = fl(z);
    if (solidFn(ix, iy, iz)) { const mask = (solidFn(ix + 1, iy, iz) ? 1 : 0) | (solidFn(ix - 1, iy, iz) ? 2 : 0) | (solidFn(ix, iy + 1, iz) ? 4 : 0) | (solidFn(ix, iy - 1, iz) ? 8 : 0) | (solidFn(ix, iy, iz + 1) ? 16 : 0) | (solidFn(ix, iy, iz - 1) ? 32 : 0);
      const d = facePick(b, x, y, z, ix, iy, iz, ix + 1, iy + 1, iz + 1, mask, 0, 0, 0); contact(b, null, x, y, z, N0, N1, N2, Math.min(d, .5), 0, 0, 0, b.fric * 1.1) }
    for (let j = 0; j < GL.length; j++) { const g = GL[j]; let x0 = g.x0, y0 = g.y0, z0 = g.z0, x1 = g.x1, y1 = g.y1, z1 = g.z1, rvx = 0, rvy = 0, rvz = 0;
      if (g.type === 1) { rvx = g.vx - b.vx; rvy = g.vy - b.vy; rvz = g.vz - b.vz; const sx = rvx * h, sy = rvy * h, sz = rvz * h; if (sx > 0) x0 -= sx; else x1 -= sx; if (sy > 0) y0 -= sy; else y1 -= sy; if (sz > 0) z0 -= sz; else z1 -= sz }
      if (x <= x0 || x >= x1 || y <= y0 || y >= y1 || z <= z0 || z >= z1) continue;
      const d = facePick(b, x, y, z, x0, y0, z0, x1, y1, z1, 0, rvx, rvy, rvz); contact(b, null, x, y, z, N0, N1, N2, Math.min(d, .5), g.vx, g.vy, g.vz, b.fric * ((MAT[g.material] || MAT.concrete).f / .56)) } }
  for (let j = 0; j < GL.length; j++) { const g = GL[j]; // box corners poking into the body (things narrower than the prop)
    for (let k = 0; k < 8; k++) { const x = k & 1 ? g.x1 : g.x0, y = k & 2 ? g.y1 : g.y0, z = k & 4 ? g.z1 : g.z0; if (abs(x - b.px) > b.ex || abs(y - b.py) > b.ey || abs(z - b.pz) > b.ez) continue; const d = inside(b, x, y, z); if (d > 0) contact(b, null, x, y, z, -N0, -N1, -N2, Math.min(d, .3), g.vx, g.vy, g.vz, b.fric) } } }
function collidePair(a, b) { // sample points of a inside b
  const R = a.R, P = a.pts, np = a.dyn, mu = Math.sqrt(a.fric * b.fric), lim = b.rad * b.rad;
  for (let i = 0; i < np; i++) { const lx = P[i * 3], ly = P[i * 3 + 1], lz = P[i * 3 + 2], x = a.px + R[0] * lx + R[1] * ly + R[2] * lz, y = a.py + R[3] * lx + R[4] * ly + R[5] * lz, z = a.pz + R[6] * lx + R[7] * ly + R[8] * lz;
    const dx = x - b.px, dy = y - b.py, dz = z - b.pz; if (dx * dx + dy * dy + dz * dz > lim) continue; const d = inside(b, x, y, z); if (d > 0) contact(a, b, x, y, z, N0, N1, N2, Math.min(d, .3), 0, 0, 0, mu) } }

function solve(c, rest) {
  const a = c.a, b = c.b, nx = c.nx, ny = c.ny, nz = c.nz, rax = c.x - a.px, ray = c.y - a.py, raz = c.z - a.pz; let rbx = 0, rby = 0, rbz = 0;
  let vx = a.vx + a.wy * raz - a.wz * ray - c.vx, vy = a.vy + a.wz * rax - a.wx * raz - c.vy, vz = a.vz + a.wx * ray - a.wy * rax - c.vz;
  const bd = b && !b.asleep; if (b) { rbx = c.x - b.px; rby = c.y - b.py; rbz = c.z - b.pz; if (bd) { vx -= b.vx + b.wy * rbz - b.wz * rby; vy -= b.vy + b.wz * rbx - b.wx * rbz; vz -= b.vz + b.wx * rby - b.wy * rbx } }
  const vn = vx * nx + vy * ny + vz * nz;
  if (rest) { // pre-step: restitution target and impact bookkeeping
    const re = b ? Math.min(a.rest, b.rest) : a.rest; c.rv = vn < -1.4 ? -vn * re : 0; const sa = b ? -vn * Math.min(1, 2 * a.im ? 2 * b.mass / (a.mass + b.mass) : 1) : -vn, sb = b ? -vn * Math.min(1, 2 * a.mass / (a.mass + b.mass)) : 0; if (sa > a.hit) { a.hit = sa; a.hitX = c.x; a.hitY = c.y; a.hitZ = c.z } if (b && sb > b.hit) { b.hit = sb; b.hitX = c.x; b.hitY = c.y; b.hitZ = c.z }
    if (b && b.asleep && -vn > .35) wake(b); return }
  let k = invEff(a, rax, ray, raz, nx, ny, nz); if (bd) k += invEff(b, rbx, rby, rbz, nx, ny, nz);
  let dj = (c.rv - vn) / k; const j0 = c.jn; c.jn = Math.max(0, j0 + dj); dj = c.jn - j0;
  if (dj) { applyImp(a, rax, ray, raz, nx * dj, ny * dj, nz * dj); if (bd) applyImp(b, rbx, rby, rbz, -nx * dj, -ny * dj, -nz * dj) }
  // friction
  vx = a.vx + a.wy * raz - a.wz * ray - c.vx; vy = a.vy + a.wz * rax - a.wx * raz - c.vy; vz = a.vz + a.wx * ray - a.wy * rax - c.vz;
  if (bd) { vx -= b.vx + b.wy * rbz - b.wz * rby; vy -= b.vy + b.wz * rbx - b.wx * rbz; vz -= b.vz + b.wx * rby - b.wy * rbx }
  const v2 = vx * nx + vy * ny + vz * nz; vx -= nx * v2; vy -= ny * v2; vz -= nz * v2; const vt = hyp(vx, vy, vz); if (vt < 1e-5) return;
  const tx = vx / vt, ty = vy / vt, tz = vz / vt; let kt = invEff(a, rax, ray, raz, tx, ty, tz); if (bd) kt += invEff(b, rbx, rby, rbz, tx, ty, tz);
  let jt = vt / kt; const room = Math.max(0, c.mu * c.jn - c.jt); if (jt > room) jt = room; if (jt <= 0) return; c.jt += jt * .5;
  applyImp(a, rax, ray, raz, -tx * jt, -ty * jt, -tz * jt); if (bd) applyImp(b, rbx, rby, rbz, tx * jt, ty * jt, tz * jt) }
function push(b, nx, ny, nz, want) { const cur = b.cx * nx + b.cy * ny + b.cz * nz; if (cur < want) { const d = want - cur; b.cx += nx * d; b.cy += ny * d; b.cz += nz * d } }
const AW = [];
function stepBodies(h) {
  AW.length = 0; nC = 0; const g = cfg.gravity;
  for (let i = 0; i < bodies.length; i++) { const b = bodies[i]; b.nc = 0; if (b.asleep) continue; AW.push(b); b.vy -= g * h; const ld = 1 - .03 * h, ad = 1 - .35 * h; b.vx *= ld; b.vy *= ld; b.vz *= ld; b.wx *= ad; b.wy *= ad; b.wz *= ad;
    const w = hyp(b.wx, b.wy, b.wz); if (w > 40) { const k = 40 / w; b.wx *= k; b.wy *= k; b.wz *= k } b.cx = b.cy = b.cz = 0 }
  for (let i = 0; i < AW.length; i++) { const a = AW[i]; collideWorld(a, h);
    for (let j = 0; j < bodies.length; j++) { const b = bodies[j]; if (b === a || (!b.asleep && b.idx <= a.idx)) continue; const dx = a.px - b.px, dy = a.py - b.py, dz = a.pz - b.pz, r = a.rad + b.rad; if (dx * dx + dy * dy + dz * dz > r * r) continue;
      if (abs(dx) > a.ex + b.ex || abs(dy) > a.ey + b.ey || abs(dz) > a.ez + b.ez) continue; const n0 = nC; collidePair(a, b); const n1 = nC; collidePair(b, a); for (let k = n1; k < nC; k++) { const c = CT[k]; c.a = a; c.b = b; c.nx = -c.nx; c.ny = -c.ny; c.nz = -c.nz } } }
  for (let i = 0; i < nC; i++) solve(CT[i], true);
  for (let it = 0; it < cfg.iters; it++) for (let i = 0; i < nC; i++) solve(CT[i], false);
  for (let i = 0; i < nC; i++) { const c = CT[i], a = c.a, b = c.b, want = Math.min(.12, (c.d - .004) * .45); if (want <= 0) continue; if (b && !b.asleep) { const wa = a.im / (a.im + b.im); push(a, c.nx, c.ny, c.nz, want * wa); push(b, -c.nx, -c.ny, -c.nz, want * (1 - wa)) } else push(a, c.nx, c.ny, c.nz, want) }
  for (let i = 0; i < AW.length; i++) { const b = AW[i]; if (b.nc) { const rr = 1 - 1.1 * h; b.wx *= rr; b.wy *= rr; b.wz *= rr }
    b.px += b.vx * h + b.cx; b.py += b.vy * h + b.cy; b.pz += b.vz * h + b.cz;
    const wx = b.wx, wy = b.wy, wz = b.wz, qx = b.qx, qy = b.qy, qz = b.qz, qw = b.qw, k = .5 * h; b.qx += k * (wx * qw + wy * qz - wz * qy); b.qy += k * (wy * qw + wz * qx - wx * qz); b.qz += k * (wz * qw + wx * qy - wy * qx); b.qw += k * (-wx * qx - wy * qy - wz * qz);
    const l = 1 / hyp(b.qx, b.qy, b.qz, b.qw); b.qx *= l; b.qy *= l; b.qz *= l; b.qw *= l; updR(b);
    if (b.py < -30) { b.py = 2; b.vx = b.vy = b.vz = 0 }
    const e = b.vx * b.vx + b.vy * b.vy + b.vz * b.vz + b.rad * b.rad * (wx * wx + wy * wy + wz * wz) * .5;
    if (e < cfg.sleepV && b.nc && !b.holder) { b.still += h; if (b.still > cfg.sleepT) { b.asleep = true; b.vx = b.vy = b.vz = b.wx = b.wy = b.wz = 0 } } else b.still = 0 }
  stats.contacts = nC }
function bodyEvents(dt) { const lv = !!(level && level.onPropEvent);
  for (let i = bodies.length - 1; i >= 0; i--) { const b = bodies[i]; b.sndT -= dt; if (b.holdT > 0) { b.holdT -= dt; if (b.holdT <= 0 && !(held && held.b === b)) b.holder = null }
    if (b.hit > 1.3) { const s = b.hit; b.hit = 0; if (b.sndT <= 0) { b.sndT = .14; if (!lv) sound(s > cfg.hardSpeed ? b.snd[1] : b.snd[0], b.hitX, b.hitY, b.hitZ, clamp(s / 8, .12, 1)); if (emit('impact', b, { speed: s, point: v3(b.hitX, b.hitY, b.hitZ) })) continue }
      if (!lv && s > 6 && b.hp < 1e8) { b.hp -= (s - 6) * .5; if (b.hp <= 0 && b.breakable) { breakBody(b); continue } } }
    b.hit = 0; if (lv && !b.asleep && b.nc && !b.holder && b.sndT <= 0) { const hs = hyp(b.vx, b.vz); if (hs > 1.1 && abs(b.wx) + abs(b.wy) + abs(b.wz) < 2.5) { b.sndT = .3; emit('scrape', b, { speed: hs }) } } } }
function wakeChecks() {
  for (let i = 0; i < bodies.length; i++) { const b = bodies[i]; b.idx = i; if (!b.asleep) continue;
    for (let j = 0; j < nKin; j++) { const g = kin[j]; if (abs(g.vx) + abs(g.vy) + abs(g.vz) < .02) continue; const m = .25; if (g.x0 - m < b.px + b.ex && g.x1 + m > b.px - b.ex && g.y0 - m < b.py + b.ey && g.y1 + m > b.py - b.ey && g.z0 - m < b.pz + b.ez && g.z1 + m > b.pz - b.ez) { wake(b); break } }
    if (b.asleep && (i + frameN) % 40 === 0) { // is whatever it rested on still there?
      const n0 = nC; nC = 0; const py = b.py; b.py -= .03; collideWorld(b, 0); let sup = nC > 0; nC = n0; b.py = py; b.nc = 0;
      if (!sup) for (let j = 0; j < bodies.length && !sup; j++) { const o = bodies[j]; if (o !== b && abs(o.px - b.px) < o.ex + b.ex + .03 && abs(o.pz - b.pz) < o.ez + b.ez + .03 && abs(o.py - b.py) < o.ey + b.ey + .04) sup = o.asleep }
      if (!sup) wake(b) } } }

// ---------------------------------------------------------------- raycast
const hitR = { t: 0, nx: 0, ny: 0, nz: 0 };
function rayBox(ox, oy, oz, dx, dy, dz, x0, y0, z0, x1, y1, z1, max) { let t0 = 0, t1 = max, ax = -1, s = 0;
  for (let i = 0; i < 3; i++) { const o = i === 0 ? ox : i === 1 ? oy : oz, d = i === 0 ? dx : i === 1 ? dy : dz, a = i === 0 ? x0 : i === 1 ? y0 : z0, b = i === 0 ? x1 : i === 1 ? y1 : z1;
    if (abs(d) < 1e-9) { if (o < a || o > b) return -1; continue } let ta = (a - o) / d, tb = (b - o) / d, sg = -1; if (ta > tb) { const q = ta; ta = tb; tb = q; sg = 1 } if (ta > t0) { t0 = ta; ax = i; s = sg } if (tb < t1) t1 = tb; if (t0 > t1) return -1 }
  if (ax < 0) return -1; hitR.nx = ax === 0 ? s : 0; hitR.ny = ax === 1 ? s : 0; hitR.nz = ax === 2 ? s : 0; return t0 }
function rayBody(b, ox, oy, oz, dx, dy, dz, max) { const R = b.R; toLocal(b, ox, oy, oz); const lx = L0, ly = L1, lz = L2, ex = R[0] * dx + R[3] * dy + R[6] * dz, ey = R[1] * dx + R[4] * dy + R[7] * dz, ez = R[2] * dx + R[5] * dy + R[8] * dz; let t = -1, nx = 0, ny = 0, nz = 0;
  if (b.shape === 1) { const r = b.hx, a = ex * ex + ez * ez, bb = lx * ex + lz * ez, c = lx * lx + lz * lz - r * r; let best = 1e9;
    if (a > 1e-9) { const disc = bb * bb - a * c; if (disc >= 0) { const tt = (-bb - Math.sqrt(disc)) / a, y = ly + ey * tt; if (tt >= 0 && abs(y) <= b.hy) { best = tt; nx = (lx + ex * tt) / r; nz = (lz + ez * tt) / r; ny = 0 } } }
    if (abs(ey) > 1e-9) for (const s of [-1, 1]) { const tt = (s * b.hy - ly) / ey; if (tt >= 0 && tt < best) { const x = lx + ex * tt, z = lz + ez * tt; if (x * x + z * z <= r * r && ey * s < 0) { best = tt; nx = 0; ny = s; nz = 0 } } }
    if (best < max) t = best }
  else { t = rayBox(lx, ly, lz, ex, ey, ez, -b.hx, -b.hy, -b.hz, b.hx, b.hy, b.hz, max); nx = hitR.nx; ny = hitR.ny; nz = hitR.nz }
  if (t < 0 || t > max) return -1; hitR.nx = R[0] * nx + R[1] * ny + R[2] * nz; hitR.ny = R[3] * nx + R[4] * ny + R[5] * nz; hitR.nz = R[6] * nx + R[7] * ny + R[8] * nz; return t }
function raycast(o, d, max, opts) {
  max = max || 100; opts = opts || {}; const ox = o.x, oy = o.y, oz = o.z; let dx = d.x, dy = d.y, dz = d.z; const dl = hyp(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
  let best = max, kind = null, nx = 0, ny = 0, nz = 0, body = null, ref = null, mat = null;
  if (opts.voxels !== false) { let x = fl(ox), y = fl(oy), z = fl(oz); const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1, tdx = abs(1 / (dx || 1e-12)), tdy = abs(1 / (dy || 1e-12)), tdz = abs(1 / (dz || 1e-12));
    let tx = ((dx > 0 ? x + 1 : x) - ox) / (dx || 1e-12), ty = ((dy > 0 ? y + 1 : y) - oy) / (dy || 1e-12), tz = ((dz > 0 ? z + 1 : z) - oz) / (dz || 1e-12), t = 0, a = 0, b = 1, c = 0;
    for (let i = 0; i < 600 && t <= best; i++) { if (solidFn(x, y, z)) { best = t; kind = 'voxel'; nx = a; ny = b; nz = c; ref = { x, y, z }; break } if (tx < ty && tx < tz) { x += sx; t = tx; tx += tdx; a = -sx; b = 0; c = 0 } else if (ty < tz) { y += sy; t = ty; ty += tdy; a = 0; b = -sy; c = 0 } else { z += sz; t = tz; tz += tdz; a = 0; b = 0; c = -sz } } }
  if (opts.statics !== false) { for (let i = 0; i < nStat + nKin; i++) { const g = i < nStat ? statics[i] : kin[i - nStat], t = rayBox(ox, oy, oz, dx, dy, dz, g.x0, g.y0, g.z0, g.x1, g.y1, g.z1, best); if (t >= 0 && t < best) { best = t; kind = g.kind === 'train' ? 'train' : 'static'; nx = hitR.nx; ny = hitR.ny; nz = hitR.nz; ref = g.ref; mat = g.material; body = null } } }
  if (opts.props !== false) for (let i = 0; i < bodies.length; i++) { const b = bodies[i]; if (b === opts.ignore) continue; const px = b.px - ox, py = b.py - oy, pz = b.pz - oz, along = px * dx + py * dy + pz * dz; if (along < -b.rad || along > best + b.rad) continue; if (px * px + py * py + pz * pz - along * along > b.rad * b.rad) continue;
    const t = rayBody(b, ox, oy, oz, dx, dy, dz, best); if (t >= 0 && t < best) { best = t; kind = 'prop'; nx = hitR.nx; ny = hitR.ny; nz = hitR.nz; body = b; ref = b.prop; mat = b.material } }
  if (!kind) return null; const V3 = T ? T.Vector3 : null, pt = V3 ? new V3(ox + dx * best, oy + dy * best, oz + dz * best) : { x: ox + dx * best, y: oy + dy * best, z: oz + dz * best };
  return { t: best, point: pt, normal: V3 ? new V3(nx, ny, nz) : { x: nx, y: ny, z: nz }, kind, id: body ? body.id : null, body, material: mat, collider: ref } }

// ---------------------------------------------------------------- capsule character controller
/* Phys.moveCapsule(c, desiredVel, dt) -> c
     c = { pos:Vector3 (FEET), vel:Vector3, radius:.32, height:1.8, grounded:false, stepHeight:.45, mass:80 }   (missing fields get these defaults)
     desiredVel: {x,z} the horizontal velocity you want this frame (m/s). On the ground c.vel.xz is set to it directly (do your own
       acceleration, or use playerStep); in the air it only steers by c.airControl (default .08). Pass null to leave c.vel alone.
       desiredVel.y > 0 while grounded jumps with that speed. Gravity, collide-and-slide, stairs, ground snapping, platforms, prop
       pushing and capsule-vs-capsule separation are all done here.
     optional inputs on c:   climbHeight (0: off; 1.15 lets it mantle 1 m voxel ledges, smoothly), climbDelay (.16 s of pushing),
       pushForce (N, default 5.5*mass), gravityScale (1), airControl, noCollide (ignore other capsules), onImpact(body, speed, impulse)
     outputs on c:   grounded, ground {kind:'voxel'|'static'|'train'|'prop'|..., material, body, vx,vy,vz} | null, slope (rise/run of the
       ground along the motion, smoothed), landed (impact speed on the frame it lands, else 0), wall {x,z} | null (blocking normal),
       mantling 0..1, pos / vel.  pos.y already includes the visible stair surface (level.camLift), so don't add camLift again.     */
const CL = [], GR = { y: 0, kind: null, material: null, body: null, vx: 0, vy: 0, vz: 0, lift: 0 };
function colTop(ix, iz, yTop, yBot) { for (let iy = Math.ceil(yTop) - 1, lo = fl(yBot) - 1; iy >= lo; iy--) if (solidFn(ix, iy, iz)) return solidFn(ix, iy + 1, iz) || iy + 1 > yTop + 1e-6 ? NaN : iy + 1; return NaN }
function probeGround(c, x, z, yTop, yBot) {
  const rf = c.radius * .55; let best = -1e9; GR.kind = null; GR.body = null; GR.material = null; GR.vx = GR.vy = GR.vz = 0; GR.lift = 0;
  const cx = fl(x), cz = fl(z); let top = colTop(cx, cz, yTop, yBot - 1), lifted = false;
  if (top === top) { const lift = camLift ? camLift(x, top, z) || 0 : 0; if (top + lift >= yBot - .02 && top + lift <= yTop + (lift > 0 ? .35 : 0)) { best = top + lift; GR.kind = 'voxel'; GR.lift = lift; lifted = lift > 0 } }
  if (!lifted) for (let ix = fl(x - rf); ix <= fl(x + rf); ix++) for (let iz = fl(z - rf); iz <= fl(z + rf); iz++) { if (ix === cx && iz === cz) continue; top = colTop(ix, iz, yTop, yBot); if (top === top && top > best && top >= yBot && !(camLift && camLift(clamp(x, ix, ix + .999), top, clamp(z, iz, iz + .999)) > 0)) { best = top; GR.kind = 'voxel'; GR.lift = 0 } }
  gather(x - rf, yBot - .01, z - rf, x + rf, yTop + .01, z + rf, CL);
  for (let i = 0; i < CL.length; i++) { const g = CL[i]; if (g.y1 > yTop || g.y1 < yBot || g.y1 <= best) continue; const qx = clamp(x, g.x0, g.x1) - x, qz = clamp(z, g.z0, g.z1) - z; if (qx * qx + qz * qz > rf * rf) continue; best = g.y1; GR.kind = g.kind; GR.material = g.material; GR.vx = g.vx; GR.vy = g.vy; GR.vz = g.vz; GR.lift = 0 }
  for (let i = 0; i < bodies.length; i++) { const b = bodies[i]; if (b.holder === c || abs(b.px - x) > b.ex || abs(b.pz - z) > b.ez || b.py - b.ey > yTop || b.py + b.ey < yBot) continue; if (b.vx * b.vx + b.vy * b.vy + b.vz * b.vz > 6) continue;
    const t = rayBody(b, x, yTop + .01, z, 0, -1, 0, yTop - yBot + .02); if (t < 0 || hitR.ny < .6) continue; const y = yTop + .01 - t; if (y > best) { best = y; GR.kind = 'prop'; GR.body = b; GR.material = b.material; GR.vx = b.vx; GR.vy = b.vy; GR.vz = b.vz; GR.lift = 0 } }
  if (best < -1e8) return false; GR.y = best; return true }
function capsuleFree(c, x, y, z) { const r = c.radius * .8; CL.length = 0; gather(x - r, y + .06, z - r, x + r, y + c.height - .05, z + r, CL); if (CL.length) return false; for (let ix = fl(x - r); ix <= fl(x + r); ix++) for (let iz = fl(z - r); iz <= fl(z + r); iz++) for (let iy = fl(y + .06); iy <= fl(y + c.height - .05); iy++) if (solidFn(ix, iy, iz)) return false; return true }
/* a ledge worth climbing: level ground wide and deep enough to stand on (not a bin, a rail or a bench back). Leaves the height in GR.y */
function ledgeAt(c, x, z, nx, nz, yTop, yBot) { if (!probeGround(c, x, z, yTop, yBot) || GR.kind === 'prop') return false; const y = GR.y, k = GR.kind, m = GR.material, s = c.radius * 1.6;
  for (const [a, b] of [[-nz * s, nx * s], [nz * s, -nx * s], [-nx * s, -nz * s]]) if (!probeGround(c, x + a, z + b, y + .12, y - .12)) return false; GR.y = y; GR.kind = k; GR.material = m; return true }
function capWorld(c, st, stepEff, h, wx, wz) {
  const p = c.pos, v = c.vel, r = c.radius, H = c.height;
  for (let it = 0; it < 3; it++) { let any = false; gather(p.x - r, p.y + stepEff, p.z - r, p.x + r, p.y + H, p.z + r, CL); gatherVox(p.x - r, p.y + stepEff, p.z - r, p.x + r, p.y + H, p.z + r, CL);
    for (let i = 0; i < CL.length; i++) { const g = CL[i]; let x0 = g.x0, y0 = g.y0, z0 = g.z0, x1 = g.x1, y1 = g.y1, z1 = g.z1, rvx = 0, rvz = 0;
      if (g.type === 1) { rvx = g.vx - v.x - st.pvx; rvz = g.vz - v.z - st.pvz; const sx = rvx * h, sz = rvz * h; if (sx > 0) x0 -= sx; else x1 -= sx; if (sz > 0) z0 -= sz; else z1 -= sz }
      if (y1 <= p.y + stepEff + 1e-4 || y0 >= p.y + H) continue;
      const a = p.y + r, b = p.y + H - r; let dy = 0; if (y0 > b) dy = b - y0; else if (y1 < a) dy = a - y1;
      const dx = p.x - clamp(p.x, x0, x1), dz = p.z - clamp(p.z, z0, z1), d2 = dx * dx + dy * dy + dz * dz; if (d2 >= r * r) continue;
      let nx, ny, nz, pen;
      if (d2 > 1e-10) { const d = Math.sqrt(d2); nx = dx / d; ny = dy / d; nz = dz / d; pen = r - d }
      else { // axis inside the box: leave by the nearest open face
        let m = 1e9, f = 2; const vox = g.type === 2, t = (i, d, ok) => { if (ok && d < m) { m = d; f = i } };
        t(0, x1 - p.x + r, !(vox && solidFn(g.x0 + 1, g.y0, g.z0)) && !(rvx < -1)); t(1, p.x - x0 + r, !(vox && solidFn(g.x0 - 1, g.y0, g.z0)) && !(rvx > 1)); t(4, z1 - p.z + r, !(vox && solidFn(g.x0, g.y0, g.z0 + 1)) && !(rvz < -1)); t(5, p.z - z0 + r, !(vox && solidFn(g.x0, g.y0, g.z0 - 1)) && !(rvz > 1));
        t(2, y1 - p.y, !(vox && solidFn(g.x0, g.y0 + 1, g.z0))); if (m > 1e8) { m = y1 - p.y; f = 2 }
        nx = f === 0 ? 1 : f === 1 ? -1 : 0; ny = f === 2 ? 1 : 0; nz = f === 4 ? 1 : f === 5 ? -1 : 0; pen = m }
      p.x += nx * pen; p.y += ny * pen; p.z += nz * pen; any = true;
      const vn = (v.x + st.pvx - g.vx) * nx + (v.y - g.vy) * ny + (v.z + st.pvz - g.vz) * nz; if (vn < 0) { v.x -= nx * vn; v.y -= ny * vn; v.z -= nz * vn }
      if (abs(ny) < .5) { st.wnx = nx; st.wnz = nz; st.wall = 2; if (nx * wx + nz * wz < -.45) st.into = true;
        const e = g.ref; if (e && g.type !== 2 && typeof e.push === 'function' && vn < -.2 && !(frameN - e.__pf < 8)) { e.__pf = frameN; try { e.push(p.x, p.z, -nx, -nz, clamp(-vn * .6 + .4, .4, 3)) } catch (err) {} } } }
    if (!any) break } }
function capProps(c, st, h) {
  const p = c.pos, v = c.vel, r = c.radius, H = c.height, ns = 4, mc = c.mass;
  for (let i = 0; i < bodies.length; i++) { const b = bodies[i]; if (b.holder === c || b === st.gbody) continue; const dx = b.px - p.x, dz = b.pz - p.z, rr = r + b.rad; if (dx * dx + dz * dz > rr * rr || b.py - b.ey > p.y + H || b.py + b.ey < p.y) continue;
    if (c.grounded && b.mass > .4 * mc && b.py + b.ey <= p.y + c.stepHeight && b.asleep) continue; // heavy and low: a step, not an obstacle
    let bd = 1e9, bx = 0, by = 0, bz = 0, nx = 0, ny = 0, nz = 0;
    for (let k = ns - 1; k >= 0; k--) { const sy = p.y + r + k * (H - 2 * r) / (ns - 1), d = closest(b, p.x, sy, p.z); if (d < bd - 1e-4) { bd = d; bx = C0; by = C1; bz = C2; nx = N0; ny = N1; nz = N2 } }
    if (bd >= r) continue; let pen = r - bd;
    if (c.grounded || ny > 0) { const l = hyp(nx, nz); if (l < .25) { if (ny > 0) continue; const dl = hyp(dx, dz) || 1; nx = -dx / dl; nz = -dz / dl } else { nx /= l; nz /= l } ny = 0 }
    const rx = bx - b.px, ry = by - b.py, rz = bz - b.pz, bvx = b.vx + b.wy * rz - b.wz * ry, bvy = b.vy + b.wz * rx - b.wx * rz, bvz = b.vz + b.wx * ry - b.wy * rx;
    const cvx = v.x + st.pvx, cvz = v.z + st.pvz, vn = (cvx - bvx) * nx + (v.y - bvy) * ny + (cvz - bvz) * nz;
    if (vn < 0) { const ke = invEff(b, rx, ry, rz, nx, ny, nz); let J = -vn / (1 / mc + ke); const bodySpeed = hyp(b.vx, b.vy, b.vz), F = c.pushForce || 5.5 * mc, cap = F * h + (b.touchC === c && frameN - b.touchF < 10 ? 0 : .22 * J); b.touchC = c; b.touchF = frameN; const hitMe = bodySpeed > 2.5 && (b.vx * nx + b.vy * ny + b.vz * nz) > 1.5;
      if (!hitMe && J > cap) J = cap; wake(b); applyImp(b, rx, ry, rz, -nx * J, -ny * J, -nz * J);
      if (hitMe) { v.x += nx * J / mc * .6; v.z += nz * J / mc * .6; if (c.onImpact) c.onImpact(b, -vn, J) }
      else { const bn = (b.vx + b.wy * rz - b.wz * ry) * nx + (b.vy + b.wz * rx - b.wx * rz) * ny + (b.vz + b.wx * ry - b.wy * rx) * nz, cn = cvx * nx + v.y * ny + cvz * nz; if (cn < bn) { const d = bn - cn; v.x += nx * d; v.y += ny * d; v.z += nz * d } }
      if (J * b.im > b.hit) { b.hit = Math.min(J * b.im, -vn); b.hitX = bx; b.hitY = by; b.hitZ = bz } }
    p.x += nx * pen; p.y += ny * pen; p.z += nz * pen; st.touch = b } }
function capCaps(c) { if (c.noCollide) return; const p = c.pos;
  for (let i = capsules.length - 1; i >= 0; i--) { const o = capsules[i]; if (o === c) continue; if (frameN - o._ph.stamp > 90 || o.dead) { capsules.splice(i, 1); o._ph.reg = false; continue } if (o.noCollide) continue;
    const q = o.pos; if (q.y > p.y + c.height || q.y + o.height < p.y) continue; const dx = p.x - q.x, dz = p.z - q.z, rr = c.radius + o.radius, d2 = dx * dx + dz * dz; if (d2 >= rr * rr) continue;
    let d = Math.sqrt(d2), nx, nz; if (d > 1e-4) { nx = dx / d; nz = dz / d } else { nx = 1; nz = 0; d = 0 } const pen = rr - d, wc = o.mass / (c.mass + o.mass);
    p.x += nx * pen * wc; p.z += nz * pen * wc; q.x -= nx * pen * (1 - wc) * .5; q.z -= nz * pen * (1 - wc) * .5;
    const vn = (c.vel.x - o.vel.x) * nx + (c.vel.z - o.vel.z) * nz; if (vn < 0) { c.vel.x -= nx * vn * wc; c.vel.z -= nz * vn * wc } } }
function regCapsule(c) { c._ph = { reg: false, stamp: 0, wasG: false, pvx: 0, pvy: 0, pvz: 0, pushT: 0, man: null, wall: 0, wnx: 0, wnz: 0, into: false, gbody: null, touch: null, slope: 0 };
  if (c.radius == null) c.radius = .32; if (c.height == null) c.height = 1.8; if (c.stepHeight == null) c.stepHeight = .45; if (c.mass == null) c.mass = 80; if (c.grounded == null) c.grounded = false; c.ground = null; c.slope = 0; c.landed = 0; c.wall = null; c.mantling = 0 }
function moveCapsule(c, wish, dt) {
  if (!c._ph) regCapsule(c); const st = c._ph, p = c.pos, v = c.vel; if (!st.reg) { st.reg = true; capsules.push(c) } st.stamp = frameN; c.landed = 0; if (!(dt > 0)) return c;
  const g = cfg.gravity * (c.gravityScale == null ? 1 : c.gravityScale), sx0 = p.x, sy0 = p.y, sz0 = p.z;
  let wx = 0, wz = 0;
  if (wish) { const wl = hyp(wish.x, wish.z); if (wl > 1e-4) { wx = wish.x / wl; wz = wish.z / wl }
    if (c.grounded) { v.x = wish.x; v.z = wish.z; if (wish.y > 0) { v.y = wish.y; c.grounded = false } } else { const k = Math.min(1, (c.airControl == null ? .08 : c.airControl) * 10 * dt); v.x += (wish.x - v.x) * k; v.z += (wish.z - v.z) * k } }
  else { const l = hyp(v.x, v.z); if (l > .05) { wx = v.x / l; wz = v.z / l } }
  if (c.grounded && v.y > .01) c.grounded = false;
  if (st.wasG && !c.grounded) { v.x += st.pvx; v.y += st.pvy > 0 ? st.pvy : 0; v.z += st.pvz; st.pvx = st.pvy = st.pvz = 0 } // left a moving platform: keep its velocity
  if (st.man) { // mantling a ledge: eased, no collision
    const m = st.man; if (abs(p.x - m.lx) + abs(p.y - m.ly) + abs(p.z - m.lz) > .05) { st.man = null; c.mantling = 0; return moveCapsule(c, wish, dt) } m.t += dt / m.d; const t = clamp(m.t, 0, 1), e = x => x * x * (3 - 2 * x), ky = e(clamp(t * 1.45, 0, 1)), kx = e(clamp((t - .3) / .7, 0, 1));
    p.x = m.x0 + (m.x1 - m.x0) * kx; p.z = m.z0 + (m.z1 - m.z0) * kx; p.y = m.y0 + (m.y1 - m.y0) * ky; v.x = (m.x1 - m.x0) / m.d * .5; v.z = (m.z1 - m.z0) / m.d * .5; v.y = 0; c.mantling = Math.max(.001, t); m.lx = p.x; m.ly = p.y; m.lz = p.z;
    if (t >= 1) { st.man = null; c.mantling = 0; c.grounded = true; st.wasG = true } return c }
  const sp = hyp(v.x + st.pvx, v.y, v.z + st.pvz), n = clamp(Math.ceil(Math.max(sp * dt / (c.radius * .55), dt * 40)), 1, 12), h = dt / n;
  st.into = false; if (st.wall > 0) st.wall--; st.touch = null;
  for (let s = 0; s < n; s++) {
    const y0 = p.y;
    if (!c.grounded) { v.y -= g * h; if (v.y < -45) v.y = -45; p.y += v.y * h } else v.y = 0;
    p.x += (v.x + st.pvx) * h; p.z += (v.z + st.pvz) * h; if (c.grounded) p.y += st.pvy * h;
    const stepEff = c.grounded ? c.stepHeight : .12;
    capWorld(c, st, stepEff, h, wx, wz); if (bodies.length) capProps(c, st, h); if (capsules.length > 1) capCaps(c);
    // ground
    const yTop = Math.max(y0, p.y) + stepEff, snap = c.grounded ? c.stepHeight + .08 + abs(st.pvy) * h : 0;
    if (v.y <= 0 && probeGround(c, p.x, p.z, yTop, p.y - snap - .001)) {
      if (!c.grounded) { if (p.y <= GR.y + .001) { c.landed = Math.max(c.landed, -(v.y - GR.vy)); c.grounded = true; v.y = 0; v.x -= GR.vx; v.z -= GR.vz; if (GR.y - p.y < .14) p.y = GR.y } }
      if (c.grounded) { const d = GR.y - p.y; if (d > 0) p.y += Math.min(d, Math.max((1.2 + .62 * hyp(v.x, v.z)) * h, d * (1 - Math.exp(-14 * h)))); else if (d < 0) p.y += Math.max(d, Math.min(-(2.6 + hyp(v.x, v.z)) * h, d * (1 - Math.exp(-18 * h))));
        st.pvx = GR.vx; st.pvy = GR.vy; st.pvz = GR.vz; st.gbody = GR.body; const G = c.ground || (c.ground = {}); G.kind = GR.kind; G.material = GR.material; G.body = GR.body; G.vx = GR.vx; G.vy = GR.vy; G.vz = GR.vz; G.y = GR.y } }
    else if (c.grounded) { c.grounded = false; v.x += st.pvx; v.z += st.pvz; st.pvx = st.pvy = st.pvz = 0; st.gbody = null; c.ground = null } }
  if (!c.grounded) { st.gbody = null; c.ground = null }
  // ledge mantle
  if (c.climbHeight > 0 && st.into && (wx || wz) && v.y <= .5) { st.pushT += dt; if (st.pushT >= (c.climbDelay == null ? .16 : c.climbDelay)) { const qx = p.x - st.wnx * (c.radius + .28), qz = p.z - st.wnz * (c.radius + .28);
      if (ledgeAt(c, qx, qz, st.wnx, st.wnz, p.y + c.climbHeight, p.y + (c.grounded ? c.stepHeight : .1)) && capsuleFree(c, qx, GR.y, qz) && capsuleFree(c, p.x, GR.y, p.z)) { const dh = GR.y - p.y; st.man = { t: 0, d: .28 + .34 * dh, x0: p.x, y0: p.y, z0: p.z, x1: qx, y1: GR.y, z1: qz, lx: p.x, ly: p.y, lz: p.z }; c.grounded = false; c.mantling = .001 } st.pushT = 0 } }
  else st.pushT = Math.max(0, st.pushT - dt * 2);
  const run = hyp(p.x - sx0 - st.pvx * dt, p.z - sz0 - st.pvz * dt), rise = p.y - sy0 - st.pvy * dt; if (c.grounded && run > 1e-3) st.slope += (clamp(rise / run, -1.2, 1.2) - st.slope) * Math.min(1, dt * 9); else st.slope *= Math.max(0, 1 - dt * 6); c.slope = st.slope;
  if (st.wall > 0) { const w = c.wall || (c.wall = { x: 0, z: 0 }); w.x = st.wnx; w.z = st.wnz } else c.wall = null;
  st.wasG = c.grounded; return c }
Phys.removeCapsule = function (c) { const i = capsules.indexOf(c); if (i >= 0) capsules.splice(i, 1); if (c._ph) c._ph.reg = false };

// ---------------------------------------------------------------- carry (hold, drag, throw)
let held = null;
function grabbable(o, d, opts) { opts = opts || {}; const h = raycast(o, d, opts.reach || cfg.reach); if (!h || h.kind !== 'prop') return null; const b = h.body; if (b.mass > (opts.maxMass || cfg.carryMax) || (b.holder && b.holder !== opts.capsule && held && held.b === b)) return null; if (opts.capsule && opts.capsule._ph && opts.capsule._ph.gbody === b) return null; return b }
Phys.aim = (o, d, opts) => grabbable(o, d, opts);
let Q0 = 0, Q1 = 0, Q2 = 0, Q3 = 1;
function qm(ax, ay, az, aw, bx, by, bz, bw) { Q0 = aw * bx + ax * bw + ay * bz - az * by; Q1 = aw * by - ax * bz + ay * bw + az * bx; Q2 = aw * bz + ax * by - ay * bx + az * bw; Q3 = aw * bw - ax * bx - ay * by - az * bz }
Phys.grab = function (o, d, opts) { opts = opts || {}; const b = grabbable(o, d, opts); if (!b) return null; if (held) Phys.drop(); const yaw = Math.atan2(-d.x, -d.z);
  qm(0, -Math.sin(yaw / 2), 0, Math.cos(yaw / 2), b.qx, b.qy, b.qz, b.qw); // orientation relative to the holder's yaw
  held = { b, dist: Math.max(.95, b.rad + .62), rx: Q0, ry: Q1, rz: Q2, rw: Q3, far: 0, cap: opts.capsule || null }; b.holder = opts.capsule || held; b.holdT = 0; wake(b); emit('pickup', b); return b };
Phys.carry = function (o, d, dt, hv) { if (!held) return null; const b = held.b; if (b.dead) { held = null; return null } wake(b);
  let dx = d.x, dy = clamp(d.y, -.55, .8), dz = d.z; const l = hyp(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l; const k = clamp(b.mass / cfg.carryMax, 0, 1), hd = held.dist * (1 - .12 * k), tx = o.x + dx * hd, ty = o.y + dy * hd - .12 - .45 * k * k, tz = o.z + dz * hd;
  const w = 17 - 9 * k, g = cfg.gravity, ex = tx - b.px, ey = ty - b.py, ez = tz - b.pz;
  let ax = w * w * ex - 2 * w * (b.vx - (hv ? hv.x : 0)), ay = w * w * ey - 2 * w * (b.vy - (hv ? hv.y : 0)) + g, az = w * w * ez - 2 * w * (b.vz - (hv ? hv.z : 0));
  const am = cfg.carryForce / b.mass, al = hyp(ax, ay, az); if (al > am) { const q = am / al; ax *= q; ay *= q; az *= q } b.vx += ax * dt; b.vy += ay * dt; b.vz += az * dt;
  // hold its orientation relative to the view yaw, loosely: w follows the error rotation (target * q^-1)
  const yaw = Math.atan2(-d.x, -d.z); qm(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2), held.rx, held.ry, held.rz, held.rw); qm(Q0, Q1, Q2, Q3, -b.qx, -b.qy, -b.qz, b.qw); const sg = Q3 < 0 ? -2 : 2;
  const ad = Math.exp(-dt * (12 - 6 * k)), ak = (60 - 40 * k) * dt; b.wx = b.wx * ad + Q0 * sg * ak; b.wy = b.wy * ad + Q1 * sg * ak; b.wz = b.wz * ad + Q2 * sg * ak;
  held.far = hyp(ex, ey, ez) > 1.5 ? held.far + dt : 0; if (held.far > .3) Phys.drop(); return b };
Phys.drop = function () { if (!held) return; const b = held.b; held = null; b.holdT = .25; emit('drop', b) };
Phys.throwHeld = function (d, power) { if (!held) return null; const b = held.b, l = hyp(d.x, d.y, d.z) || 1, sp = Math.min(cfg.throwMax, cfg.throwImpulse * (power == null ? 1 : power) / b.mass); held = null; b.holdT = .35;
  b.vx += d.x / l * sp; b.vy += d.y / l * sp + 1.2; b.vz += d.z / l * sp; b.wx += (Math.random() - .5) * 5; b.wy += (Math.random() - .5) * 3; b.wz += (Math.random() - .5) * 5; wake(b); b.sndT = 0; emit('throw', b, { speed: sp }); return b };
Object.defineProperty(Phys, 'held', { get() { return held ? held.b : null } });

// ---------------------------------------------------------------- player locomotion + camera motion
/* Phys.playerStep(c, input, dt) -> Phys.player
     c      the player's capsule (see moveCapsule).  pos = feet.
     input  { fwd:-1..1, strafe:-1..1, yaw, pitch, sprint, walk, jump (held), use (held: grab/carry), throw (true on the click frame),
              slow (0..1, e.g. aiming), speedMul, climb (on a ladder, going up), gravityScale, noAir (no air steering), reduced (reduced motion),
              canUse (false to block grabbing, e.g. another interaction is under the crosshair), eye (1.62) }
     output Phys.player:
       stridePhase   in steps; integer = a foot strikes (even: left, odd: right).  speed (m/s, horizontal, relative to the ground)
       sprintK 0..1, landK 0..1 (landing compression), stamina 0..1, moving, sprinting, grounded
       eyeY          eye height above c.pos.y including bob, footfall dip, jump crouch, landing spring
       offX, offZ    world-space lateral head sway;  roll, pitch (radians to ADD to the camera: strafe/turn roll, sprint lean, landing nod)
       step          0, or -1/+1 on the frame the left/right foot lands (footstep sound + print);  stepVol 0..1;  stepX, stepZ foot position
       landed        landing speed on the frame of touchdown, else 0;  jumped: true on take-off
       carrying (body|null), canGrab (body|null, something light is under the crosshair), mantle 0..1                                      */
const PL = Phys.player = { stridePhase: 0, speed: 0, sprintK: 0, landK: 0, stamina: 1, moving: false, sprinting: false, grounded: false, eyeY: 1.62, offX: 0, offZ: 0, roll: 0, pitch: 0, step: 0, stepVol: 0, stepX: 0, stepZ: 0, landed: 0, jumped: false, carrying: null, canGrab: null, mantle: 0, crouchK: 0, bobY: 0, bobX: 0 };
const LS = { accK: 0, jumpT: -1, jumpBuf: 0, jumpHeld: false, coyote: 0, exhausted: false, restT: 0, landY: 0, landV: 0, footY: 0, footV: 0, ampK: 0, roll: 0, lean: 0, lastYaw: null, yawRate: 0, useHeld: false, eyeY: null, takeoff: 0, stumble: 0, aimT: 0, nod: 0 };
const SPEED = Phys.speeds = { walk: 1.5, jog: 3.6, sprint: 6.0, back: .62, strafe: .8, jump: Math.sqrt(2 * GRAV * .48) };
function playerStep(c, inp, dt) {
  if (!c._ph) regCapsule(c); const v = c.vel, st = c._ph, S = LS; PL.step = 0; PL.landed = 0; PL.jumped = false; if (!(dt > 0)) return PL;
  const yaw = inp.yaw || 0, fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = -fz, rz = fx;
  if (S.lastYaw == null) S.lastYaw = yaw; let dy = yaw - S.lastYaw; dy -= Math.round(dy / 6.2832) * 6.2832; S.lastYaw = yaw; S.yawRate += (clamp(dy / dt, -12, 12) - S.yawRate) * Math.min(1, dt * 10);
  let f = clamp(inp.fwd || 0, -1, 1), s = clamp(inp.strafe || 0, -1, 1); const il = hyp(f, s); if (il > 1) { f /= il; s /= il } const has = il > .05;
  // stamina + gait
  const carryK = held ? clamp(held.b.mass / cfg.carryMax, 0, 1) : 0, slow = clamp(inp.slow || 0, 0, 1);
  if (S.exhausted && PL.stamina > .3) S.exhausted = false;
  const wantSprint = !!inp.sprint && f > .6 && abs(s) < .6 && !S.exhausted && slow < .5 && c.grounded, sprinting = wantSprint && PL.stamina > 0;
  if (sprinting && hyp(v.x, v.z) > SPEED.jog * .9) { PL.stamina -= dt / 9; S.restT = .9; if (PL.stamina <= 0) { PL.stamina = 0; S.exhausted = true } } else { S.restT -= dt; if (S.restT <= 0) PL.stamina = Math.min(1, PL.stamina + dt / (has ? 7 : 4.5)) }
  let top = inp.walk ? SPEED.walk : sprinting ? SPEED.sprint : SPEED.jog; top *= 1 - .45 * slow; top *= 1 - .4 * carryK; if (S.exhausted) top *= .86;
  const fk = f >= 0 ? 1 : SPEED.back, dirK = has ? hyp(f * fk, s * SPEED.strafe) / il : 1;
  const slope = c.slope || 0, slopeK = slope > 0 ? 1 - .42 * clamp(slope / .55, 0, 1) : 1 - .16 * clamp(-slope / .55, 0, 1);
  top *= dirK * slopeK * (inp.speedMul || 1) * (1 - .5 * S.stumble); S.stumble = Math.max(0, S.stumble - dt * 2.2);
  const wl = has ? hyp(f * fx + s * rx, f * fz + s * rz) : 0, wx = has ? (f * fx + s * rx) / wl : 0, wz = has ? (f * fz + s * rz) / wl : 0, mag = Math.min(1, il), tvx = wx * top * mag, tvz = wz * top * mag;
  // acceleration with inertia: along-track and cross-track are limited separately; hard cross-track demand bleeds speed
  if (c.grounded && !st.man) {
    S.accK = has ? Math.min(1, S.accK + dt / .14) : 0; const sp = hyp(v.x, v.z);
    if (sp < .15) { // from rest: push off along the wish direction
      const a = has ? 11.5 * (.4 + .6 * S.accK) : 0; if (has) { const ns = Math.min(top * mag, sp + a * dt); v.x = wx * ns; v.z = wz * ns } else { v.x = v.z = 0 } }
    else { const ux = v.x / sp, uz = v.z / sp, tp = tvx * ux + tvz * uz, tcx = tvx - ux * tp, tcz = tvz - uz * tp, tc = hyp(tcx, tcz);
      let dp = tp - sp; const over = sp > SPEED.jog ? clamp((sp - SPEED.jog) / (SPEED.sprint - SPEED.jog), 0, 1) : 0;
      if (dp > 0) { const a = (sp > SPEED.jog * .97 ? 4.6 : 11.5) * (.4 + .6 * S.accK); dp = Math.min(dp, a * dt, Math.max(dp * 9 * dt, .6 * dt)) } else { const a = has ? 13 : 9.5 + 1.2 * sp; dp = Math.max(dp, -a * dt) }
      const grip = 17 - 7 * over, dc = Math.min(tc, grip * dt), sat = tc > 1e-4 ? clamp((tc - dc) / (sp + .5), 0, 1) : 0;
      let ns = sp + dp - sat * (1.5 + 5.5 * over) * dt * sp * .35; if (ns < 0) ns = 0;
      v.x = ux * ns + (tc > 1e-5 ? tcx / tc * dc : 0); v.z = uz * ns + (tc > 1e-5 ? tcz / tc * dc : 0);
      if (!has && hyp(v.x, v.z) < .12) v.x = v.z = 0 } }
  else if (!c.grounded && has && !inp.noAir) { const sp = hyp(v.x, v.z), lim = Math.max(S.takeoff, 1.6), a = 1.6 * dt; v.x += wx * a; v.z += wz * a; const n2 = hyp(v.x, v.z); if (n2 > lim && n2 > sp) { const k = Math.max(sp, lim) / n2; v.x *= k; v.z *= k } }
  // jump: buffered press -> short wind-up crouch -> take-off
  const jp = !!inp.jump; if (jp && !S.jumpHeld) S.jumpBuf = .14; S.jumpHeld = jp; S.jumpBuf -= dt; S.coyote = c.grounded ? .1 : S.coyote - dt;
  if (S.jumpT < 0 && S.jumpBuf > 0 && S.coyote > 0 && !st.man && PL.stamina > .04) { S.jumpT = 0; S.jumpBuf = 0 }
  if (S.jumpT >= 0) { S.jumpT += dt; if (S.jumpT >= .09) { if (S.coyote > -.05) { v.y = SPEED.jump * (1 - .18 * carryK) * (S.exhausted ? .88 : 1); c.grounded = false; PL.jumped = true; PL.stamina = Math.max(0, PL.stamina - .07); S.restT = Math.max(S.restT, .5); S.takeoff = hyp(v.x, v.z); S.coyote = -1 } S.jumpT = -1 } }
  if (c.grounded) S.takeoff = hyp(v.x, v.z);
  c.gravityScale = inp.climb ? 0 : inp.gravityScale == null ? 1 : inp.gravityScale; if (inp.climb) { v.y = 3.2; c.grounded = false }
  c.climbDelay = jp ? .02 : .28;
  const wasG = c.grounded, px0 = c.pos.x, pz0 = c.pos.z;
  moveCapsule(c, null, dt);
  const gvx = v.x, gvz = v.z, speed = c.grounded ? hyp(gvx, gvz) : hyp(gvx, gvz); PL.speed = speed; PL.grounded = c.grounded; PL.mantle = c.mantling || 0;
  PL.sprinting = sprinting && speed > SPEED.jog + .4; PL.sprintK += (clamp((speed - SPEED.jog) / (SPEED.sprint - SPEED.jog), 0, 1) * (c.grounded ? 1 : .6) - PL.sprintK) * Math.min(1, dt * 6); PL.moving = c.grounded && speed > .25;
  // landing: compression scales with the fall, hard landings cost momentum
  if (c.landed > 0) { const ls = c.landed; PL.landed = ls; S.landV -= Math.min(ls, 13) * .2; S.nod += Math.min(ls, 12) * .012; if (ls > 4.2) { const k = clamp((ls - 4.2) / 7, 0, .75); v.x *= 1 - k; v.z *= 1 - k; S.stumble = Math.max(S.stumble, k) }
    if (ls > 1.2) { PL.step = S.side || 1; PL.stepVol = clamp(.5 + ls / 8, 0, 1); PL.stepX = c.pos.x; PL.stepZ = c.pos.z } }
  // stride: phase advances with the distance actually covered over the ground
  const moved = c.grounded && wasG ? hyp(c.pos.x - px0 - st.pvx * dt, c.pos.z - pz0 - st.pvz * dt) : 0, stepLen = .46 + .22 * Math.min(speed, 7);
  if (moved > 0 && speed > .25) { const p0 = PL.stridePhase; PL.stridePhase = p0 + moved / stepLen; if (fl(PL.stridePhase) !== fl(p0)) { const side = fl(PL.stridePhase) & 1 ? 1 : -1; S.side = -side; PL.step = side; PL.stepVol = clamp(.32 + speed / 9, 0, 1); PL.stepX = c.pos.x + rx * side * .11; PL.stepZ = c.pos.z + rz * side * .11; S.footV -= (.16 + .085 * speed) } if (PL.stridePhase > 1e4) PL.stridePhase -= 1e4 }
  else if (c.grounded && speed < .2) { const fr = PL.stridePhase - fl(PL.stridePhase); if (fr > .02 && fr < .98) PL.stridePhase += Math.min(.985 - fr, dt * 1.6) } // the trailing foot comes to rest, no step
  // camera motion
  const m = inp.reduced ? .15 : 1, ph = PL.stridePhase, fr = ph - fl(ph);
  S.ampK += ((PL.moving ? clamp(speed / SPEED.jog, .25, 1.6) : 0) - S.ampK) * Math.min(1, dt * (PL.moving ? 7 : 5));
  const bobY = -Math.cos((fr - .07) * 6.2832) * (.012 + .013 * S.ampK) * S.ampK, bobX = Math.cos(ph * Math.PI) * (.007 + .008 * S.ampK) * Math.min(1, S.ampK * 1.5);
  { const k = 210, d = 20; S.footV += (-k * S.footY - d * S.footV) * dt; S.footY += S.footV * dt; S.footY = clamp(S.footY, -.08, .04) }
  { const k = 95, d = 13.5, sub = Math.max(1, Math.ceil(dt * 120)), h = dt / sub; for (let i = 0; i < sub; i++) { S.landV += (-k * S.landY - d * S.landV) * h; S.landY += S.landV * h } if (S.landY < -.34) { S.landY = -.34; if (S.landV < 0) S.landV = 0 } }
  PL.landK = clamp(-S.landY / .14, 0, 1); S.nod *= Math.exp(-dt * 7);
  const crouchT = S.jumpT >= 0 ? 1 : 0; PL.crouchK += (crouchT - PL.crouchK) * Math.min(1, dt * (crouchT ? 26 : 9));
  const rollT = c.grounded ? clamp(-(gvx * rx + gvz * rz) * .0065 + S.yawRate * clamp(speed / 6, 0, 1) * .011, -.045, .045) : 0; S.roll += (rollT - S.roll) * Math.min(1, dt * 7);
  S.lean += (PL.sprintK - S.lean) * Math.min(1, dt * 4);
  if (S.eyeY == null || !c.grounded || abs(S.eyeY - c.pos.y) > .6) S.eyeY = c.pos.y; else S.eyeY += (c.pos.y - S.eyeY) * Math.min(1, dt * 15);
  const eyeH = (inp.eye || 1.62) + clamp(S.eyeY - c.pos.y, -.3, .3), tgt = eyeH + (bobY + S.footY) * m + S.landY * (inp.reduced ? .4 : 1) - PL.crouchK * .085 - S.lean * .03 - (PL.mantle > 0 ? Math.sin(PL.mantle * Math.PI) * .16 : 0);
  PL.eyeY = tgt; PL.bobY = bobY * m; PL.bobX = bobX * m; PL.offX = rx * bobX * m + fx * S.lean * .035; PL.offZ = rz * bobX * m + fz * S.lean * .035;
  PL.roll = (S.roll + Math.cos(ph * Math.PI) * .0035 * S.ampK) * m; PL.pitch = (-S.lean * .022 - S.nod * (PL.landK > 0 ? 1 : .5) + Math.sin(fr * 6.2832) * .0022 * S.ampK) * m;
  // carry: hold use on a light prop to lift it, click to throw, release to set it down
  const pit = inp.pitch || 0, cp = Math.cos(pit), look = { x: fx * cp, y: Math.sin(pit), z: fz * cp }, eye = { x: c.pos.x, y: c.pos.y + PL.eyeY, z: c.pos.z };
  const use = !!inp.use;
  if (held && held.cap === c) { if (inp.throw) { Phys.throwHeld(look); S.useHeld = true } else if (!use) Phys.drop(); else Phys.carry(eye, look, dt, { x: v.x + st.pvx, y: v.y, z: v.z + st.pvz }) }
  else if (use && !S.useHeld && inp.canUse !== false) { Phys.grab(eye, look, { capsule: c }); }
  if (!use) S.useHeld = false; else if (!held) S.useHeld = true;
  S.aimT -= dt; if (S.aimT <= 0) { S.aimT = .1; PL.canGrab = held || inp.canUse === false ? null : grabbable(eye, look, { capsule: c }) } PL.carrying = held ? held.b : null;
  return PL }

// ---------------------------------------------------------------- lifecycle
Phys.init = function (o) { o = o || {}; T = o.T || (typeof THREE !== 'undefined' ? THREE : null); if (o.solid) solidFn = o.solid; scene = o.scene || null; onSound = o.onSound || null; Phys.ready = true; return Phys };
Phys.setLevel = function (lv) { level = lv || null; Phys.level = level; for (const b of bodies) if (b.prop) b.prop._body = null; bodies.length = 0; held = null; nStat = 0; nKin = 0; gridSum = NaN; grid = new Map(); big.length = 0; nProps = 0; camLift = level && typeof level.camLift === 'function' ? (x, y, z) => level.camLift(x, y, z) : null;
  if (level && level.props) { for (const p of level.props) if (p) { p._body = null; addProp(p) } nProps = level.props.length } if (level && level.hooks && !level.hooks.propHit) level.hooks.propHit = (prop, pt, nrm, force) => { const b = prop && prop._body; if (!b) return; force = force == null ? 1 : force; if (nrm) Phys.impulse(b, pt, { x: -nrm.x * force * 6, y: -nrm.y * force * 6 + force, z: -nrm.z * force * 6 }); damage(b, force, pt, nrm) };
  refresh(0); stats.bodies = bodies.length };
Phys.update = function (dt) { const t0 = now(); frameN++; dt = Math.min(dt, .1); refresh(dt); wakeChecks();
  let aw = 0; for (let i = 0; i < bodies.length; i++) if (!bodies[i].asleep) aw++;
  if (aw && dt > 0) { const n = clamp(Math.ceil(dt * 110), 1, cfg.maxSub), h = dt / n; for (let s = 0; s < n; s++) stepBodies(h); for (let i = 0; i < AW.length; i++) if (!AW[i].dead) syncObj(AW[i]) } else stats.contacts = 0;
  bodyEvents(dt); stats.awake = aw; stats.ms += (now() - t0 - stats.ms) * .05 };
Phys.sync = function () { for (const b of bodies) syncObj(b) };
Phys.raycast = raycast; Phys.moveCapsule = moveCapsule; Phys.playerStep = playerStep; Phys.addProp = addProp; Phys.removeProp = removeProp; Phys.body = getBody; Phys.damage = damage; Phys.bodies = bodies; Phys.capsules = capsules; Phys.materials = MAT; Phys.level = null; Phys.ready = false;
Phys.groundAt = function (x, y, z, range) { const c = { radius: .32 }; return probeGround(c, x, z, y + .45, y - (range || 4)) ? GR.y : null };
if (typeof window !== 'undefined') window.Phys = Phys; if (typeof module !== 'undefined') module.exports = Phys;
})();
