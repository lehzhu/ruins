/* ai.js : enemies, allies and encounter pacing for Scrawl / DYSRONTO.  Plain script, defines window.AI.  three.js r128 (global THREE).

   AI.init(ctx)   ctx = {
     scene,                               THREE.Scene the agents live in
     solid(x,y,z) -> bool,                voxel occupancy on the 1 m grid (integers)
     cast(origin, dir, max) -> {t}|null,  voxel ray (game.js cast)
     level,                               optional Station level: camLift, raycast, hit, interactables, enemySpawns, waypoints, shopSpots, navBoxes, train
     player: { pos:Vector3 (feet, live), eye():Vector3, hurt(n, why, fromPos), alive():bool, stealth():bool },
     audio: () => ({ ctx, out, rev }),    WebAudio graph (may return null until the user starts the game)
     people: [Object3D],                  rigged MakeHuman scenes (game_engine bones) cloned with SkeletonUtils
     fx: { tracer(a,b,col), impact(point, normal[3], kind), blood(p, dir), sparks(p, n), boom(p, s), dust(p, r) },   all optional
     sfx: { shot(pos, heavy) },           optional, else a built-in synth is used
     say(text),                           one line of ally speech (the only text the AI ever shows)
     onKill(agent, info), onLoot(kind, ammo), onBullet(end, hit, dir, weapon), envMap(), blocked(x,y,z), listener(), spawns:[Vector3] (levels without a Station),
     phys (window.Phys: moveCapsule / raycast are used when Phys.ready, else a voxel mover and the voxel cast),
     fp (window.FP: makeWorldModel(kind) gives NPCs the player's weapon models, spawnPickup(kind, pos, ammo) is used for drops) }
     player also takes yaw(), hp() and push(dx, dz) (crowd pressure when Phys is absent)

   AI.spawn(kind, pos, opts) -> agent     kinds: drone quad enforcer raider thrall police army raccoon
                                          opts: { weapon, squad, route:[Vector3], leader:true, state, home, yaw }
   AI.update(dt, t)                       once per frame while playing
   AI.raycast(origin, dir, max[, ignore]) -> { t, agent, part, head, point } | null      bullets against agents (weak points resolved per part)
   AI.damage(agentOrHit, amount, { part, dir, from, point })    amount is in "sidearm bullets" (1 = one pistol round)
   AI.explode(pos, radius, amount, from)  AI.emp(pos, radius, seconds)
   AI.noise(pos, radius[, source])        something audible happened: agents in earshot investigate (no exact position, no wallhack)
   AI.command(eyePos, lookDir)            direct recruited allies by looking: at a hostile = focus it, at the floor = move/hold there, at an ally or at your feet = regroup
   AI.mark(target, seconds)               a machine marks a target for the Headcount (thralls)
   AI.bodies()                            stable array of {x,y,z} feet positions for level.update(dt, t, [player, ...AI.bodies()])
   AI.count(filter)  AI.hostiles()  AI.allies()  AI.clear()  AI.stats  (ms per update, agents, paths)
   AI.director                            { start(opts), update(dt), phase:'calm|build|peak|relax', tension 0..1, stage, exitOpen, objective, force(stage) }
   AI.Nav                                 { path(from, to) -> [Vector3]|null, flowDir(tag, goal, pos) -> Vector3|null, walk(x,y,z) }
   AI.PLAYER                              the pseudo-agent that stands for the player in perception and targeting
   AI.WEAPONS                             shared weapon table (hitscan with spread); FP.spawnPickup(kind, pos, ammo) is used for drops when present

   Factions: 'player' (you + recruited allies), 'machine' (drones, robots), 'raider', 'neutral' (thralls, raccoons).
   machine <-> player, raider <-> player and machine <-> raider are hostile.  Thralls only turn on a target a drone has marked. */
(function () {
'use strict';
const T = window.THREE;
const AI = { agents: [], ready: false, stats: { ms: 0, agents: 0, paths: 0, casts: 0 } };
let C = null, NOW = 0, FRAME = 0, UID = 1;
const PI = Math.PI, TAU = PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a), pick = a => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const angd = (a, b) => { let d = (b - a) % TAU; if (d > PI) d -= TAU; if (d < -PI) d += TAU; return d };
const smooth = u => u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u);
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 1.15;
const V = (x, y, z) => new T.Vector3(x, y, z);
const _a = V(), _b = V(), _c = V(), _d = V(), _e = V(), _f = V(), _q = new T.Quaternion(), _q2 = new T.Quaternion(), _q3 = new T.Quaternion(), _m = new T.Matrix4(), _eu = new T.Euler();
const UP = V(0, 1, 0), FWD = V(0, 0, 1);

// ================================================================== geometry kit: merges many primitives into one mesh per material
function Kit() { this.m = new Map() }
Kit.prototype.add = function (mat, geo, p, r, s) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone(); if (geo.index) geo.dispose();
  _eu.set(r ? r[0] : 0, r ? r[1] : 0, r ? r[2] : 0); _q.setFromEuler(_eu);
  _m.compose(_a.set(p ? p[0] : 0, p ? p[1] : 0, p ? p[2] : 0), _q, _b.set(s ? s[0] : 1, s ? s[1] : 1, s ? s[2] : 1)); g.applyMatrix4(_m);
  let l = this.m.get(mat); if (!l) this.m.set(mat, l = []); l.push(g); return this };
Kit.prototype.build = function (parent, shadow) {
  const out = [];
  for (const [mat, list] of this.m) {
    let n = 0; for (const g of list) n += g.attributes.position.count;
    const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2); let o = 0;
    for (const g of list) { const c = g.attributes.position.count; P.set(g.attributes.position.array, o * 3); if (g.attributes.normal) N.set(g.attributes.normal.array, o * 3); if (g.attributes.uv) U.set(g.attributes.uv.array, o * 2); o += c; g.dispose() }
    const G = new T.BufferGeometry(); G.setAttribute('position', new T.BufferAttribute(P, 3)); G.setAttribute('normal', new T.BufferAttribute(N, 3)); G.setAttribute('uv', new T.BufferAttribute(U, 2));
    const m = new T.Mesh(G, mat); m.castShadow = shadow !== false; m.receiveShadow = true; if (parent) parent.add(m); out.push(m) }
  this.m.clear(); return out };
// rounded box: one chamfer segment with smooth normals
function rbox(w, h, d, r) {
  const g = new T.BoxGeometry(w, h, d, 3, 3, 3), p = g.attributes.position, n = g.attributes.normal, H = [w / 2, h / 2, d / 2]; r = Math.min(r == null ? .012 : r, H[0] * .98, H[1] * .98, H[2] * .98);
  const c = [0, 0, 0], q = [0, 0, 0];
  for (let i = 0; i < p.count; i++) { c[0] = p.getX(i); c[1] = p.getY(i); c[2] = p.getZ(i); let L = 0;
    for (let k = 0; k < 3; k++) { if (Math.abs(c[k]) < H[k] - 1e-6) c[k] = Math.sign(c[k]) * (H[k] - r); q[k] = clamp(c[k], -H[k] + r, H[k] - r); L += (c[k] - q[k]) * (c[k] - q[k]) }
    L = Math.sqrt(L) || 1; const nx = (c[0] - q[0]) / L, ny = (c[1] - q[1]) / L, nz = (c[2] - q[2]) / L;
    p.setXYZ(i, q[0] + nx * r, q[1] + ny * r, q[2] + nz * r); n.setXYZ(i, nx, ny, nz) }
  return g }
const cyl = (r1, r2, h, s, open) => new T.CylinderGeometry(r1, r2, h, s || 16, 1, !!open);
const sph = (r, ws, hs, p0, pl, t0, tl) => new T.SphereGeometry(r, ws || 16, hs || 12, p0 || 0, pl == null ? TAU : pl, t0 || 0, tl == null ? PI : tl);
const tor = (R, r, rs, ts, arc) => new T.TorusGeometry(R, r, rs || 8, ts || 24, arc == null ? TAU : arc);
const tube = (pts, r, seg, rs) => new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(p => V(p[0], p[1], p[2]))), seg || 12, r, rs || 6, false);
const lathe = (pts, seg) => new T.LatheGeometry(pts.map(p => new T.Vector2(p[0], p[1])), seg || 20);
function prism(pts, depth) { const s = new T.Shape(); pts.forEach((p, i) => i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1])); const g = new T.ExtrudeGeometry(s, { depth, bevelEnabled: false }); g.translate(0, 0, -depth / 2); return g }

// ================================================================== procedural textures + materials
const TEX = {}, MAT = {};
function ctex(key, w, h, draw, rep) { if (TEX[key]) return TEX[key]; const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.encoding = T.sRGBEncoding; t.anisotropy = 4; if (rep) t.repeat.set(rep[0], rep[1]); return TEX[key] = t }
function speck(g, w, h, n, cols, s0, s1) { for (let i = 0; i < n; i++) { g.fillStyle = pick(cols); const s = rnd(s0, s1); g.globalAlpha = rnd(.25, .9); g.beginPath(); g.ellipse(rnd(0, w), rnd(0, h), s, s * rnd(.4, 1), rnd(0, 3), 0, TAU); g.fill() } g.globalAlpha = 1 }
const texWeave = () => ctex('weave', 64, 64, (g, w, h) => { g.fillStyle = '#808080'; g.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) { const a = ((x + y) / 4) % 2; g.fillStyle = a ? '#9a9a9a' : '#666'; g.fillRect(x, y, 4, 4); g.fillStyle = a ? '#b0b0b0' : '#555'; g.fillRect(x + 1, y + 1, 2, 2) } }, [10, 10]);
const texKnit = () => ctex('knit', 64, 64, (g, w, h) => { g.fillStyle = '#777'; g.fillRect(0, 0, w, h); for (let x = 0; x < w; x += 8) { const gr = g.createLinearGradient(x, 0, x + 8, 0); gr.addColorStop(0, '#444'); gr.addColorStop(.5, '#bbb'); gr.addColorStop(1, '#444'); g.fillStyle = gr; g.fillRect(x, 0, 8, h) } g.strokeStyle = 'rgba(40,40,40,.5)'; for (let y = 0; y < h; y += 4) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke() } }, [4, 4]);
const texCamo = () => ctex('camo', 256, 256, (g, w, h) => { g.fillStyle = '#d9dcda'; g.fillRect(0, 0, w, h); speck(g, w, h, 70, ['#c2c7ca', '#b1b7bc', '#e9ebea'], 10, 26); speck(g, w, h, 60, ['#9299a1', '#a5abb1'], 5, 14); speck(g, w, h, 80, ['#767d86', '#f4f5f4'], 1.5, 5); const d = g.getImageData(0, 0, w, h); for (let i = 0; i < d.data.length; i += 4) { const n = (Math.random() - .5) * 14; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n } g.putImageData(d, 0, 0) }, [2, 2]);
const texNavy = () => ctex('navy', 64, 64, (g, w, h) => { g.fillStyle = '#10131d'; g.fillRect(0, 0, w, h); const d = g.getImageData(0, 0, w, h); for (let i = 0; i < d.data.length; i += 4) { const n = (Math.random() - .5) * 10; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n * 1.4 } g.putImageData(d, 0, 0) }, [6, 6]);
const texChecker = () => ctex('checker', 128, 24, (g, w, h) => { g.fillStyle = '#0b0c10'; g.fillRect(0, 0, w, h); g.fillStyle = '#e8e8e4'; for (let r = 0; r < 3; r++) for (let i = 0; i < 16; i++) if ((i + r) % 2) g.fillRect(i * 8, r * 8, 8, 8) }, [3, 1]);
const texHazard = () => ctex('hazard', 64, 64, (g, w, h) => { g.fillStyle = '#d8a514'; g.fillRect(0, 0, w, h); g.fillStyle = '#121212'; for (let i = -64; i < 128; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 16, 0); g.lineTo(i + 80, 64); g.lineTo(i + 64, 64); g.fill() } speck(g, w, h, 30, ['#3a3020', '#6a5a30'], 1, 4) }, [2, 1]);
const texTread = () => ctex('tread', 32, 64, (g, w, h) => { g.fillStyle = '#18191b'; g.fillRect(0, 0, w, h); g.fillStyle = '#2c2e31'; for (let y = 0; y < h; y += 16) { g.fillRect(0, y, w, 7); g.fillStyle = '#0c0c0d'; g.fillRect(0, y + 7, w, 2); g.fillStyle = '#2c2e31' } }, [1, 14]);
const texPlate = () => ctex('plate', 128, 128, (g, w, h) => { g.fillStyle = '#7d8187'; g.fillRect(0, 0, w, h); speck(g, w, h, 160, ['#5d6066', '#8f9399', '#4a4038', '#6a5140'], 1, 9); g.strokeStyle = 'rgba(20,20,20,.5)'; for (let i = 0; i < 26; i++) { g.lineWidth = rnd(.4, 1.4); g.beginPath(); const x = rnd(0, w), y = rnd(0, h); g.moveTo(x, y); g.lineTo(x + rnd(-30, 30), y + rnd(-30, 30)); g.stroke() } });
function texLabel(txt, fg, bg, w, h) { return ctex('lbl' + txt + fg + bg, w || 128, h || 40, (g, W, H) => { g.fillStyle = bg; g.fillRect(0, 0, W, H); g.fillStyle = fg; g.font = `bold ${Math.round(H * .72)}px Arial, Helvetica, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, W / 2, H / 2 + 1) }) }
const texSoft = () => ctex('soft', 64, 64, (g, w) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.35, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, w) });
const texFlash = () => ctex('flash', 64, 64, (g, w) => { g.translate(32, 32); for (let i = 0; i < 7; i++) { g.rotate(TAU / 7 + rnd(-.2, .2)); const gr = g.createLinearGradient(0, 0, 30, 0); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.moveTo(0, -5); g.lineTo(rnd(18, 31), 0); g.lineTo(0, 5); g.fill() } });

function std(key, o) { if (MAT[key]) return MAT[key]; const m = new T.MeshStandardMaterial(o); m.name = key; if (C && C.envMap && (o.metalness || 0) >= .5) { const e = C.envMap(); if (e) { m.envMap = e; m.envMapIntensity = (o.envMapIntensity || 1) * (C.level ? .22 : .6) } } else if (m.envMapIntensity !== undefined) m.envMapIntensity = 0; return MAT[key] = m }
function glow(key, r, g, b) { if (MAT[key]) return MAT[key]; const m = new T.MeshBasicMaterial({ color: new T.Color(r, g, b), toneMapped: false }); m.name = key; return MAT[key] = m }
const M = {
  carbon: () => std('carbon', { color: 0x1b1d22, roughness: .55, metalness: .25, bumpMap: texWeave(), bumpScale: .0015 }),
  shell: () => std('shell', { color: 0x23272e, roughness: .38, metalness: .55 }),
  shell2: () => std('shell2', { color: 0x4a4f58, roughness: .45, metalness: .6 }),
  armor: () => std('armor', { color: 0x2c3036, roughness: .62, metalness: .7, map: texPlate() }),
  alu: () => std('alu', { color: 0x9aa0a8, roughness: .35, metalness: .9 }),
  steel: () => std('steel', { color: 0x55595f, roughness: .42, metalness: .9 }),
  gun: () => std('gun', { color: 0x17181b, roughness: .48, metalness: .75 }),
  poly: () => std('poly', { color: 0x1d1e20, roughness: .78, metalness: .05 }),
  rubber: () => std('rubber', { color: 0x0e0e10, roughness: .95, metalness: 0 }),
  lens: () => std('lens', { color: 0x05060a, roughness: .08, metalness: .9, envMapIntensity: 1.4 }),
  wood: () => std('wood', { color: 0x4a3220, roughness: .7, metalness: 0 }),
  hazard: () => std('hazard', { color: 0x9a9a9a, roughness: .6, metalness: .2, map: texHazard() }),
  tread: () => std('tread', { color: 0xffffff, roughness: .95, metalness: 0, map: texTread() }),
  nylon: c => std('nylon' + c, { color: c, roughness: .9, metalness: 0, bumpMap: texWeave(), bumpScale: .002 }),
  knit: c => std('knit' + c, { color: c, roughness: 1, metalness: 0, bumpMap: texKnit(), bumpScale: .004 }),
  plain: (c, ro, me) => std('plain' + c + (ro || '') + (me || ''), { color: c, roughness: ro == null ? .8 : ro, metalness: me || 0 }),
  camo: () => std('camo', { color: 0xffffff, roughness: .95, metalness: 0, map: texCamo() }),
  checker: () => std('checker', { color: 0xffffff, roughness: .7, metalness: 0, map: texChecker() }),
  red: () => glow('red', 4, .3, .4), redDim: () => glow('redDim', 1.4, .12, .16), cyan: () => glow('cyan', .5, 2.6, 3), amber: () => glow('amber', 3, 1.5, .25), green: () => glow('green', .3, 2.4, .5), white: () => glow('white', 2.4, 2.4, 2.6)
};
const beamMat = () => new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false, side: T.DoubleSide, uniforms: { c: { value: new T.Color(1, .12, .16) }, k: { value: 1 } },
  vertexShader: 'varying float vY;varying vec3 vN,vV;void main(){vY=uv.y;vec4 mv=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}',
  fragmentShader: 'uniform vec3 c;uniform float k;varying float vY;varying vec3 vN,vV;void main(){float f=pow(abs(dot(normalize(vN),normalize(vV))),1.6);float a=pow(vY,2.2)*f*.5+pow(vY,9.)*.5;gl_FragColor=vec4(c*a*k,1.);}' });

// ================================================================== audio: prop wash, servos, synthesised barks
const SND = {
  ac() { if (!C || !C.audio) return null; const a = typeof C.audio === 'function' ? C.audio() : C.audio; return a && a.ctx && a.ctx.state === 'running' ? a : null },
  lpos() { return C.listener ? C.listener() : C.player.eye() },
  near(p, r) { const l = this.lpos(); return l.distanceToSquared(p) < r * r },
  nbuf(a) { if (!this._nb || this._nbc !== a.ctx) { const c = a.ctx, b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; this._nb = b; this._nbc = c } return this._nb },
  pan(a, p, hrtf) { const pn = a.ctx.createPanner(); pn.panningModel = hrtf ? 'HRTF' : 'equalpower'; pn.distanceModel = 'inverse'; pn.refDistance = 3.5; pn.rolloffFactor = 1.3; pn.positionX.value = p.x; pn.positionY.value = p.y; pn.positionZ.value = p.z; pn.connect(a.out); if (a.rev) { const g = a.ctx.createGain(); g.gain.value = .5; pn.connect(g); g.connect(a.rev) } return pn },
  noise(a, dst, t0, dur, f0, f1, q, gain, type) { const c = a.ctx, s = c.createBufferSource(); s.buffer = this.nbuf(a); s.loop = true; const f = c.createBiquadFilter(); f.type = type || 'bandpass'; f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t0 + dur); f.Q.value = q; const g = c.createGain(); g.gain.setValueAtTime(gain, t0); g.gain.exponentialRampToValueAtTime(.0001, t0 + dur); s.connect(f); f.connect(g); g.connect(dst); s.start(t0, Math.random()); s.stop(t0 + dur + .02) },
  tone(a, dst, t0, dur, f0, f1, gain, type) { const c = a.ctx, o = c.createOscillator(); o.type = type || 'sine'; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur); const g = c.createGain(); g.gain.setValueAtTime(.0001, t0); g.gain.linearRampToValueAtTime(gain, t0 + .006); g.gain.exponentialRampToValueAtTime(.0001, t0 + dur); o.connect(g); g.connect(dst); o.start(t0); o.stop(t0 + dur + .02) },
  shot(p, w) { if (C.sfx && C.sfx.shot) { C.sfx.shot(p, !!w.heavy); return } const a = this.ac(); if (!a || !this.near(p, 90)) return; const t = a.ctx.currentTime, d = this.pan(a, p); this.noise(a, d, t, .03, 9000, 3000, .5, .9, 'highpass'); this.noise(a, d, t, w.heavy ? .45 : .22, 4200, 200, .7, w.heavy ? 1 : .7, 'lowpass'); this.tone(a, d, t, w.heavy ? .35 : .18, w.heavy ? 110 : 160, 40, .8) },
  zap(p) { const a = this.ac(); if (!a || !this.near(p, 60)) return; const t = a.ctx.currentTime, d = this.pan(a, p); this.noise(a, d, t, .05, 7000, 2500, 1.5, .5, 'bandpass'); this.tone(a, d, t, .07, 1900, 500, .16, 'square'); this.tone(a, d, t, .12, 140, 60, .4) },
  whiz(p) { const a = this.ac(); if (!a) return; const t = a.ctx.currentTime, d = this.pan(a, p); this.noise(a, d, t, .16, 5200, 1400, 6, .5, 'bandpass') },
  servo(p, f, g) { const a = this.ac(); if (!a || !this.near(p, 26)) return; const t = a.ctx.currentTime, d = this.pan(a, p); this.tone(a, d, t, .11, f, f * 1.35, g || .035, 'sawtooth'); this.noise(a, d, t, .08, 3200, 1800, 5, (g || .035) * .8) },
  foot(p, heavy) { const a = this.ac(); if (!a || !this.near(p, 24)) return; const t = a.ctx.currentTime, d = this.pan(a, p); this.noise(a, d, t, heavy ? .12 : .06, heavy ? 500 : 1600, 150, 1, heavy ? .4 : .14, 'lowpass'); if (heavy) this.tone(a, d, t, .1, 90, 45, .3) },
  chirp(p, kind) { const a = this.ac(); if (!a || !this.near(p, 70)) return; const t = a.ctx.currentTime, d = this.pan(a, p, true);
    if (kind === 'lock') { this.tone(a, d, t, .12, 620, 900, .25, 'sawtooth'); this.tone(a, d, t + .13, .12, 900, 1300, .25, 'sawtooth'); this.tone(a, d, t + .26, .3, 1300, 1280, .25, 'square') }
    else if (kind === 'mark') { for (let i = 0; i < 4; i++) this.tone(a, d, t + i * .09, .07, 1500 - i * 240, 1400 - i * 240, .22, 'square') }
    else if (kind === 'uplink') { for (let i = 0; i < 6; i++) this.tone(a, d, t + i * .055, .04, pick([880, 1320, 1760, 2200]), 1000, .12, 'square') }
    else if (kind === 'lost') { this.tone(a, d, t, .35, 700, 320, .16, 'triangle') }
    else if (kind === 'windup') { this.tone(a, d, t, 1.6, 90, 520, .22, 'sawtooth'); this.noise(a, d, t, 1.6, 400, 3800, 2, .16) }
    else this.tone(a, d, t, .1, 1000, 1200, .15, 'square') },
  crash(p, s) { if (C.fx && C.fx.boom) C.fx.boom(p, s * .25); const a = this.ac(); if (!a || !this.near(p, 60)) return; const t = a.ctx.currentTime, d = this.pan(a, p); this.noise(a, d, t, .5 * s, 2600, 200, .7, .9 * s, 'lowpass'); for (let i = 0; i < 4; i++) this.tone(a, d, t + i * .05 + rnd(0, .03), .25, rnd(900, 2600), rnd(400, 900), .1, 'triangle') },
  thud(p, g) { const a = this.ac(); if (!a || !this.near(p, 30)) return; const t = a.ctx.currentTime, d = this.pan(a, p); this.tone(a, d, t, .22, 85, 38, g || .5); this.noise(a, d, t, .18, 700, 150, 1, (g || .5) * .6, 'lowpass') },
  chitter(p) { const a = this.ac(); if (!a || !this.near(p, 20)) return; const t = a.ctx.currentTime, d = this.pan(a, p); for (let i = 0; i < 5; i++) this.tone(a, d, t + i * .07, .05, rnd(1800, 2600), rnd(1200, 2000), .06, 'square') },
  /* voice: a glottal sawtooth through two vowel formants, consonant noise bursts, pitch contour per bark. Not words, but cadence and urgency read. */
  VOW: { a: [800, 1250], e: [520, 1850], i: [310, 2250], o: [480, 900], u: [340, 780] },
  BARK: {
    contact: [['o', .13, 1.3, 'k'], ['a', .17, 1.05, 't']], contact2: [['e', .1, 1.25, 't'], ['a', .14, 1.1, 'k'], ['i', .12, .95, '']], reload: [['i', .09, 1.05, ''], ['o', .2, 1.22, 'l'], ['i', .12, .9, '']],
    move: [['u', .13, 1.12, 'm'], ['i', .11, .96, '']], flank: [['a', .11, 1.1, 'f'], ['i', .1, 1.2, 'k'], ['e', .14, .95, '']], cover: [['a', .1, 1.2, 'k'], ['e', .12, 1.1, ''], ['i', .12, .9, 'm']],
    pain: [['a', .2, .95, '']], death: [['a', .42, 1.1, '']], lost: [['e', .12, .92, ''], ['i', .1, .9, ''], ['o', .2, .8, 'g']], help: [['e', .2, 1.35, 'h'], ['o', .1, 1.1, ''], ['e', .22, 1.25, 'h']],
    clear: [['i', .22, 1.0, 'k']], ack: [['o', .1, 1.0, 'k'], ['e', .12, .9, '']], taunt: [['e', .12, 1.1, ''], ['u', .16, 1.2, 'j'], ['a', .2, .85, '']], join: [['i', .1, 1.0, 'w'], ['o', .12, 1.05, ''], ['u', .16, .9, 'j']], murmur: [['u', .5, .7, 'm']] },
  bark(ag, type, vol) {
    const a = this.ac(); if (!a || ag.dead && type !== 'death') return; if (ag._bk > NOW && type !== 'death' && type !== 'pain') return; ag._bk = NOW + 1.6;
    const p = ag.head ? ag.head() : ag.pos; if (!this.near(p, 55)) return; const seq = this.BARK[type] || this.BARK.contact, v = ag.voice || (ag.voice = { f: rnd(95, 150), radio: false });
    const c = a.ctx; let t = c.currentTime + .02; const dst = this.pan(a, p), out = c.createGain(); out.gain.value = (vol || 1) * (type === 'murmur' ? .12 : .55);
    if (v.radio) { const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = .9; out.connect(bp); bp.connect(dst); this.noise(a, dst, t, .05, 3000, 2500, 1, .12, 'highpass'); t += .06 } else out.connect(dst);
    for (const [vw, dur, pm, con] of seq) { const F = this.VOW[vw], f0 = v.f * pm * (type === 'death' || type === 'pain' ? 1.15 : 1);
      if (con) { this.noise(a, out, t, .035, con === 'k' || con === 't' ? 4200 : 2200, 1800, 1.2, .35, 'highpass'); t += .025 }
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f0 * 1.06, t); o.frequency.linearRampToValueAtTime(f0 * (type === 'death' ? .55 : .92), t + dur);
      const g = c.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(1, t + .02); g.gain.setValueAtTime(1, t + dur * .7); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
      for (let k = 0; k < 2; k++) { const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = F[k] * rnd(.95, 1.05); f.Q.value = 7; const fg = c.createGain(); fg.gain.value = k ? .55 : 1; o.connect(f); f.connect(fg); fg.connect(g) }
      g.connect(out); o.start(t); o.stop(t + dur + .03); t += dur + .03 }
    if (v.radio) this.noise(a, dst, t, .06, 2800, 2400, 1, .1, 'highpass') },
  // drone prop wash: 4 voices shared by the nearest drones. blade-pass sawtooth pair (beating) + chopped broadband air + low wash
  voices: [],
  voice(a) { const c = a.ctx, o1 = c.createOscillator(), o2 = c.createOscillator(), o3 = c.createOscillator(), lfo = c.createOscillator(); o1.type = o2.type = 'sawtooth'; o3.type = 'square'; lfo.type = 'sine';
    const og = c.createGain(); og.gain.value = .5; const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500; o1.connect(og); o2.connect(og); const o3g = c.createGain(); o3g.gain.value = .12; o3.connect(o3g); o3g.connect(og); og.connect(lp);
    const ns = c.createBufferSource(); ns.buffer = this.nbuf(a); ns.loop = true; const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.1; const ng = c.createGain(); ng.gain.value = .5; const lg = c.createGain(); lg.gain.value = .45; lfo.connect(lg); lg.connect(ng.gain); ns.connect(bp); bp.connect(ng);
    const wl = c.createBiquadFilter(); wl.type = 'lowpass'; wl.frequency.value = 420; const wg = c.createGain(); wg.gain.value = 0; ns.connect(wl); wl.connect(wg);
    const g = c.createGain(); g.gain.value = 0; lp.connect(g); ng.connect(g); wg.connect(g); const pn = this.pan(a, V(0, 0, 0), true); pn.refDistance = 5; g.connect(pn);
    [o1, o2, o3, lfo, ns].forEach(x => x.start()); return { ctx: c, o1, o2, o3, lfo, bp, wg, g, pn, d: null } },
  droneTick(dt) { const a = this.ac(); if (!a) return; if (this.voices.length && this.voices[0].ctx !== a.ctx) this.voices.length = 0; while (this.voices.length < 4) this.voices.push(this.voice(a));
    const l = this.lpos(), ds = AI.agents.filter(d => d.kind === 'drone' && !d.gone && (!d.dead || d.crashT < 1.2)).sort((x, y) => x.pos.distanceToSquared(l) - y.pos.distanceToSquared(l)).slice(0, 4), t = a.ctx.currentTime;
    this.voices.forEach((v, i) => { const d = ds[i]; if (!d) { v.g.gain.setTargetAtTime(0, t, .1); v.d = null; return } const p = d.pos; v.pn.positionX.setTargetAtTime(p.x, t, .03); v.pn.positionY.setTargetAtTime(p.y, t, .03); v.pn.positionZ.setTargetAtTime(p.z, t, .03);
      const rel = _a.copy(p).sub(l), dist = rel.length() || 1, vr = d.vel.dot(rel) / dist, dop = clamp(1 - vr / 60, .82, 1.2), th = d.dead ? Math.max(0, 1 - d.crashT * 1.4) * (.6 + Math.random() * .6) : d.thrust;
      const f = (d.bpf + 75 * th) * dop * (d.dead ? .6 + Math.random() * .25 : 1); v.o1.frequency.setTargetAtTime(f, t, .05); v.o2.frequency.setTargetAtTime(f * 1.013 + 1.5, t, .05); v.o3.frequency.setTargetAtTime(f * 2.02, t, .05); v.lfo.frequency.setTargetAtTime(f, t, .05); v.bp.frequency.setTargetAtTime(f * 4.2, t, .05);
      v.wg.gain.setTargetAtTime(clamp(1.6 - dist / 5, 0, 1) * .9, t, .1); v.g.gain.setTargetAtTime(d.off > 0 ? 0 : (.07 + .09 * th) * (d.dead ? th : 1), t, .06); v.d = d }) }
};

// ================================================================== built-in FX (tracers, muzzle flash, sparks) used when the game does not provide its own
const FXL = { tr: [], sp: [] };
// no visible bullet streaks (user: tracers read as unrealistic); NPC fire reads by muzzle flash, sound and impacts
function tracer(a, b, col) { sparks(a, 2, 0xffe2a8); return;
  let t = FXL.tr.find(t => t.l <= 0); if (!t) { if (FXL.tr.length > 40) return; const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(6), 3)); t = { m: new T.Line(g, new T.LineBasicMaterial({ color: 0xffffff, transparent: true, toneMapped: false, blending: T.AdditiveBlending, depthWrite: false })), l: 0 }; t.m.frustumCulled = false; C.scene.add(t.m); FXL.tr.push(t) }
  const p = t.m.geometry.attributes.position; p.setXYZ(0, a.x, a.y, a.z); p.setXYZ(1, b.x, b.y, b.z); p.needsUpdate = true; t.m.material.color.set(col || 0xffd9a0).multiplyScalar(2.2); t.l = .07; t.m.visible = true }
function sparks(p, n, col) { if (C.fx && C.fx.sparks) { C.fx.sparks(p, n, null, 4, col); return }
  for (let i = 0; i < n; i++) { let s = FXL.sp.find(s => s.l <= 0); if (!s) { if (FXL.sp.length > 90) return; s = { m: new T.Sprite(new T.SpriteMaterial({ map: texSoft(), color: 0xffffff, blending: T.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false })), v: V(), l: 0 }; C.scene.add(s.m); FXL.sp.push(s) }
    s.m.position.copy(p); s.m.material.color.set(col || 0xffb060).multiplyScalar(3); s.v.set(rnd(-2.5, 2.5), rnd(.5, 4), rnd(-2.5, 2.5)); s.l = rnd(.2, .55); s.m.scale.setScalar(rnd(.03, .07)); s.m.visible = true } }
function fxTick(dt) { for (const t of FXL.tr) if (t.l > 0) { t.l -= dt; t.m.material.opacity = clamp(t.l / .07, 0, 1); if (t.l <= 0) t.m.visible = false }
  for (const s of FXL.sp) if (s.l > 0) { s.l -= dt; s.v.y -= 9 * dt; s.m.position.addScaledVector(s.v, dt); if (s.l <= 0) s.m.visible = false } }
function impactFx(p, n, kind) { if (C.fx && C.fx.impact) C.fx.impact(p, n || [0, 1, 0], kind || 'concrete'); else sparks(p, 3, 0xcfc0a8) }
function bloodFx(p, dir) { if (C.fx && C.fx.blood) C.fx.blood(p, dir) }
function smokePuff(p, s) { if (C.fx && C.fx.puff) C.fx.puff(p, s) }

// ================================================================== world queries
const solid = (x, y, z) => C.solid(x, y, z);
const nk = (x, y, z) => ((x + 1024) * 128 + (y + 32)) * 2048 + (z + 1024);
function groundY(x, z, yh) { const cx = Math.floor(x), cz = Math.floor(z); let y = Math.floor(yh + .6) + 1; while (y > -1 && !solid(cx, y - 1, cz)) y--; while (solid(cx, y, cz) && y < 60) y++; return y }
function ceilY(x, y, z, max) { const cx = Math.floor(x), cz = Math.floor(z); let yy = Math.floor(y); for (let i = 0; i < (max || 8); i++, yy++) if (solid(cx, yy, cz)) return yy; return y + (max || 8) }
const physOn = () => C.phys && C.phys.ready && C.phys.raycast && !C.physRayBad;
/* nearest opaque thing along a ray. With phys.js: voxels + static colliders + props + train in one query (glass is see-through for sight, solid for bullets).
   Without it: the voxel cast plus the level's interactable boxes. */
function rayWorld(o, d, max, sight) { AI.stats.casts++;
  if (physOn()) { try { let h = C.phys.raycast(o, d, max), skip = 0; while (h && sight && skip++ < 3 && (h.material === 'glass' || (h.collider && h.collider.kind === 'glass'))) { const t0 = h.t + .08; if (t0 >= max) return null; const h2 = C.phys.raycast(_ro.set(o.x + d.x * t0, o.y + d.y * t0, o.z + d.z * t0), d, max - t0); if (!h2) return null; h2.t += t0; h = h2 }
      return h ? { t: h.t, n: [h.normal.x, h.normal.y, h.normal.z], ph: h, vox: h.kind === 'voxel' ? { x: h.collider.x, y: h.collider.y, z: h.collider.z, n: [h.normal.x, h.normal.y, h.normal.z], g: h.collider.y < 0, t: h.t } : null } : null } catch (e) { C.physRayBad = 1 } }
  let t = max, hit = null; const h = C.cast(o, d, max); if (h && h.t < t) { t = h.t; hit = { t, vox: h, n: h.n } }
  if (C.level && C.level.raycast) { const l = C.level.raycast(o, d, t); if (l && l.dist < t && !(sight && l.kind === 'glass')) { t = l.dist; hit = { t, lvl: l, n: [l.normal.x, l.normal.y, l.normal.z] } } }
  return hit }
const _ro = V();
function los(a, b) { _f.copy(b).sub(a); const L = _f.length(); if (L < .05) return true; _f.multiplyScalar(1 / L); const h = rayWorld(a, _f.clone(), L, true); return !h || h.t >= L - .35 }

// level colliders that stop bodies (vending machines, unbroken glass, shutters, tables); doors, turnstiles and chairs get pushed by level.update
const COL = { grid: new Map(), nav: new Set(), t: -1, list: [] };
const BLOCKS = { glass: 1, vend: 1, shutter: 1, elevdoor: 1, table: 1, shrine: 1 };
const STAT = { g: new Map(), lvl: null };
const cv = (v, i) => v == null ? 0 : Array.isArray(v) ? v[i] : i === 0 ? v.x : i === 1 ? v.y : v.z;
function statBuild() { const L = C.level; STAT.lvl = L; STAT.g.clear(); if (!L || !L.colliders) return; for (const c of L.colliders) { if (c.dynamic || c.dead || c.disabled || c.kind === 'train') continue; const b = [cv(c.min, 0), cv(c.min, 1), cv(c.min, 2), cv(c.max, 0), cv(c.max, 1), cv(c.max, 2)]; if (!(b[3] > b[0]) || b[3] - b[0] > 60 || b[5] - b[2] > 60) { if (!(b[3] > b[0])) continue }
    for (let x = Math.floor(b[0] / 2); x <= Math.floor(b[3] / 2); x++) for (let z = Math.floor(b[2] / 2); z <= Math.floor(b[5] / 2); z++) { const k = x * 4096 + z; let l = STAT.g.get(k); if (!l) STAT.g.set(k, l = []); l.push(b) } } }
function statHit(x0, y0, z0, x1, y1, z1) { const l = STAT.g.get(Math.floor((x0 + x1) / 4) * 4096 + Math.floor((z0 + z1) / 4)); if (!l) return false; for (const b of l) if (b[0] < x1 && b[3] > x0 && b[1] < y1 && b[4] > y0 && b[2] < z1 && b[5] > z0) return true; return false }
function colTick() { if (C.level !== STAT.lvl) statBuild(); if (NOW < COL.t) return; COL.t = NOW + 1.5; COL.grid.clear(); COL.nav.clear(); COL.list.length = 0; const L = C.level; if (!L || !L.interactables || (C.phys && C.phys.ready)) return;
  for (const a of L.interactables) { if (a.dead || a.down || !BLOCKS[a.kind] || !a.box || a.box.isEmpty()) continue; const b = a.box; if (b.max.x - b.min.x > 14 || b.max.z - b.min.z > 14) continue; COL.list.push(a);
    for (let x = Math.floor(b.min.x - .35); x <= Math.floor(b.max.x + .35); x++) for (let z = Math.floor(b.min.z - .35); z <= Math.floor(b.max.z + .35); z++) { const k = x * 4096 + z; let l = COL.grid.get(k); if (!l) COL.grid.set(k, l = []); l.push(b);
      if (b.min.x < x + .75 && b.max.x > x + .25 && b.min.z < z + .75 && b.max.z > z + .25) for (let y = Math.floor(b.min.y - .9); y <= Math.floor(b.max.y - .2); y++) COL.nav.add(nk(x, y, z)) } } }
function colHit(x, y, z, r, h) { const l = COL.grid.get(Math.floor(x) * 4096 + Math.floor(z)); if (!l) return false; for (const b of l) { if (y + h < b.min.y || y + .25 > b.max.y) continue; const dx = x - clamp(x, b.min.x, b.max.x), dz = z - clamp(z, b.min.z, b.max.z); if (dx * dx + dz * dz < r * r) return true } return false }
function boxHit(x, y, z, r, h) { const y0 = Math.floor(y + .02), y1 = Math.floor(y + h - .05); for (let cx = Math.floor(x - r); cx <= Math.floor(x + r); cx++) for (let cz = Math.floor(z - r); cz <= Math.floor(z + r); cz++) for (let cy = y0; cy <= y1; cy++) if (solid(cx, cy, cz) || (C.blocked && C.blocked(cx, cy, cz))) return true; return colHit(x, y, z, r, h) }
/* capsule mover for ground agents. Uses Phys.moveCapsule(c, desiredVel, dt) when phys.js provides it, else a voxel mover with 1 m step-up (stairs) and gravity. */
function moveGround(a, dt) {
  const w = a.wish, p = a.pos;
  if (C.phys && C.phys.ready && C.phys.moveCapsule && !C.physMoveBad) { try { const c = a.cap || (a.cap = { pos: p, vel: a.vel, radius: a.r, height: a.h, stepHeight: .45, climbHeight: 1.15, mass: a.mass || 75, grounded: true }); const x0 = p.x, z0 = p.z; C.phys.moveCapsule(c, w, dt); a.gr = c.grounded; a.blocked = w.x * w.x + w.z * w.z > .2 && Math.hypot(p.x - x0, p.z - z0) < Math.hypot(w.x, w.z) * dt * .3; return } catch (e) { C.physMoveBad = 1; if (window.console) console.warn('AI: Phys.moveCapsule failed, using the voxel mover', e) } }
  const k = a.gr ? Math.min(1, dt * 12) : Math.min(1, dt * 2); a.vel.x += (w.x - a.vel.x) * k; a.vel.z += (w.z - a.vel.z) * k; a.vel.y = Math.max(-30, a.vel.y - 20 * dt);
  const r = a.r, h = a.h; let blocked = false;
  let nx = p.x + a.vel.x * dt; if (!boxHit(nx, p.y, p.z, r, h)) p.x = nx; else if (a.gr && !boxHit(nx, p.y + 1.02, p.z, r, h)) { p.x = nx; p.y += 1.02 } else { a.vel.x = 0; blocked = true }
  let nz = p.z + a.vel.z * dt; if (!boxHit(p.x, p.y, nz, r, h)) p.z = nz; else if (a.gr && !boxHit(p.x, p.y + 1.02, nz, r, h)) { p.z = nz; p.y += 1.02 } else { a.vel.z = 0; blocked = true }
  const ny = p.y + a.vel.y * dt; if (!boxHit(p.x, ny, p.z, r, h)) { p.y = ny; a.gr = false } else { if (a.vel.y < 0) { a.gr = true; p.y = Math.floor(ny) + 1; if (boxHit(p.x, p.y, p.z, r, h)) p.y = ny - a.vel.y * dt } a.vel.y = 0 }
  a.blocked = blocked }

// ================================================================== navigation: A* for single goals, shared flow fields for many agents chasing one goal
const Nav = { wc: new Map(), wt: 0, q: [], flows: new Map(), flowBudget: 0 };
Nav.walk = function (x, y, z) { const k = nk(x, y, z); let v = Nav.wc.get(k); if (v === undefined) { v = !solid(x, y, z) && !solid(x, y + 1, z) && solid(x, y - 1, z) && !COL.nav.has(k) && !(C.blocked && (C.blocked(x, y, z) || C.blocked(x, y + 1, z))) && !(STAT.g.size && statHit(x + .28, y + .35, z + .28, x + .72, y + 1.5, z + .72)); Nav.wc.set(k, v) } return v };
Nav.cell = function (p) { const x = Math.floor(p.x), z = Math.floor(p.z); let y = groundY(p.x, p.z, p.y); if (Nav.walk(x, y, z)) return [x, y, z];
  for (let r = 1; r <= 3; r++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) { if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue; for (const dy of [0, 1, -1]) { const yy = groundY(x + dx + .5, z + dz + .5, p.y + dy); if (Nav.walk(x + dx, yy, z + dz) && Math.abs(yy - p.y) < 2.5) return [x + dx, yy, z + dz] } } return null };
const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
// step from (x,y,z) in direction i -> new y or -99
function stepTo(x, y, z, i) { const dx = NB[i][0], dz = NB[i][1], nx = x + dx, nz = z + dz;
  if (i >= 4) { return Nav.walk(nx, y, nz) && Nav.walk(x + dx, y, z) && Nav.walk(x, y, z + dz) ? y : -99 }
  if (STAT.g.size) { const mx = x + .5 + dx * .5, mz = z + .5 + dz * .5; if (statHit(mx - .2, y + .45, mz - .2, mx + .2, y + 1.4, mz + .2)) return -99 }
  if (Nav.walk(nx, y, nz)) return y; if (Nav.walk(nx, y + 1, nz) && !solid(x, y + 2, z)) return y + 1; if (Nav.walk(nx, y - 1, nz) && !solid(nx, y + 1, nz)) return y - 1; return -99 }
Nav.path = function (from, to, maxExp) {
  AI.stats.paths++; const s = Nav.cell(from), g = Nav.cell(to); if (!s || !g) return null; const gk = nk(g[0], g[1], g[2]);
  const open = [], G = new Map(), came = new Map(), pos = new Map(); const sk = nk(s[0], s[1], s[2]); G.set(sk, 0); pos.set(sk, s);
  const hf = c => { const dx = Math.abs(c[0] - g[0]), dz = Math.abs(c[2] - g[2]); return (dx + dz) + (1.414 - 2) * Math.min(dx, dz) + Math.abs(c[1] - g[1]) * 1.2 };
  const push = (k, f) => { open.push([f, k]); let i = open.length - 1; while (i > 0) { const pr = (i - 1) >> 1; if (open[pr][0] <= open[i][0]) break; const t = open[pr]; open[pr] = open[i]; open[i] = t; i = pr } };
  const pop = () => { const top = open[0], last = open.pop(); if (open.length) { open[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < open.length && open[l][0] < open[m][0]) m = l; if (r < open.length && open[r][0] < open[m][0]) m = r; if (m === i) break; const t = open[m]; open[m] = open[i]; open[i] = t; i = m } } return top };
  push(sk, hf(s)); let best = sk, bh = hf(s), n = 0; const lim = maxExp || 5000; let found = false;
  while (open.length && n++ < lim) { const [f, k] = pop(); if (k === gk) { found = true; break } const c = pos.get(k), gc = G.get(k); if (f - hf(c) > gc + 1e-6) continue;
    for (let i = 0; i < 8; i++) { const ny = stepTo(c[0], c[1], c[2], i); if (ny === -99) continue; const nx = c[0] + NB[i][0], nz = c[2] + NB[i][1], k2 = nk(nx, ny, nz), g2 = gc + (i >= 4 ? 1.414 : 1) + (ny !== c[1] ? .4 : 0) + (Nav.cost ? Nav.cost(nx, ny, nz) : 0);
      if (G.has(k2) && G.get(k2) <= g2) continue; const c2 = [nx, ny, nz]; G.set(k2, g2); came.set(k2, k); pos.set(k2, c2); const h2 = hf(c2); if (h2 < bh) { bh = h2; best = k2 } push(k2, g2 + h2) } }
  const out = []; let k = found ? gk : best; while (k !== undefined && k !== sk) { const c = pos.get(k); out.push(V(c[0] + .5, c[1], c[2] + .5)); k = came.get(k) } out.reverse();
  // drop collinear points
  for (let i = out.length - 2; i > 0; i--) { const a = out[i - 1], b = out[i], c = out[i + 1]; if (a.y === b.y && b.y === c.y && Math.abs((b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x)) < 1e-6) out.splice(i, 1) }
  out.partial = !found; return out };
/* flow field: BFS outward from a goal cell; any number of agents then read their direction from it in O(1). Keyed by a tag (e.g. the target's id). */
Nav.flowDir = function (tag, goal, p) {
  let f = Nav.flows.get(tag); const gc = Nav.cell(goal); if (!gc) return null; const gk = nk(gc[0], gc[1], gc[2]);
  if (!f || (f.gk !== gk && NOW - f.t > .6 && Nav.flowBudget > 0)) { Nav.flowBudget--; const m = new Map(), q = [gc]; m.set(gk, -1); let qi = 0;
    while (qi < q.length && q.length < 5000) { const c = q[qi++]; for (let i = 0; i < 4; i++) { const ny = stepTo(c[0], c[1], c[2], i); if (ny === -99) continue; const nx = c[0] + NB[i][0], nz = c[2] + NB[i][1], k = nk(nx, ny, nz); if (m.has(k)) continue; m.set(k, i ^ 1); q.push([nx, ny, nz]) } }
    f = { m, gk, t: NOW, use: NOW }; Nav.flows.set(tag, f); if (Nav.flows.size > 8) { let ok = null, ot = 1e9; for (const [k, v] of Nav.flows) if (v.use < ot) { ot = v.use; ok = k } Nav.flows.delete(ok) } }
  f.use = NOW; const x = Math.floor(p.x), z = Math.floor(p.z), y0 = groundY(p.x, p.z, p.y);
  for (const y of [y0, y0 + 1, y0 - 1]) { const d = f.m.get(nk(x, y, z)); if (d === undefined) continue; if (d < 0) return _e.set(goal.x - p.x, 0, goal.z - p.z).normalize(); return _e.set(x + NB[d][0] + .5 - p.x, 0, z + NB[d][1] + .5 - p.z).normalize() } return null };
Nav.tick = function () { if (NOW > Nav.wt) { Nav.wt = NOW + 2; Nav.wc.clear() } Nav.flowBudget = 1; let n = 2; while (Nav.q.length && n-- > 0) { const r = Nav.q.shift(); if (r.a.dead) continue; r.a.pathBusy = false; const p = Nav.path(r.a.pos, r.to, r.lim); r.cb(p) } };
Nav.request = function (a, to, cb, lim) { if (a.pathBusy) return; a.pathBusy = true; Nav.q.push({ a, to: to.clone(), cb, lim }) };
/* reachable cells around a point (bounded flood) with their step distance: used by the cover finder and for wander/search points */
Nav.flood = function (p, maxSteps, maxCells) { const s = Nav.cell(p); if (!s) return []; const out = [[s[0], s[1], s[2], 0]], seen = new Set([nk(s[0], s[1], s[2])]); let qi = 0;
  while (qi < out.length && out.length < (maxCells || 260)) { const c = out[qi++]; if (c[3] >= maxSteps) continue; for (let i = 0; i < 4; i++) { const ny = stepTo(c[0], c[1], c[2], i); if (ny === -99) continue; const nx = c[0] + NB[i][0], nz = c[2] + NB[i][1], k = nk(nx, ny, nz); if (seen.has(k)) continue; seen.add(k); out.push([nx, ny, nz, c[3] + 1]) } } return out };
AI.Nav = Nav;

/* cover: a reachable cell where something solid stands between you (crouched) and the threat. 'low' cover lets you stand up to fire, 'high' cover needs a side step (peek). */
function findCover(a, threatPos, opt) {
  opt = opt || {}; const cells = Nav.flood(opt.around || a.pos, opt.steps || 11, 240), te = _a.copy(threatPos); te.y += 1.5; const tEye = te.clone(); let best = null, bs = -1e9;
  const want = opt.range || 12, o = V(), d = V();
  for (let i = 0; i < cells.length; i += (cells.length > 120 ? 2 : 1)) { const c = cells[i], cx = c[0] + .5, cz = c[2] + .5; const dist = Math.hypot(cx - threatPos.x, cz - threatPos.z); if (dist < 4.5 || dist > 34) continue;
    if (AI.agents.some(o2 => o2 !== a && !o2.dead && o2.cover && o2.cover.x === c[0] && o2.cover.z === c[2] && o2.cover.y === c[1])) continue;
    o.set(cx, c[1] + .75, cz); d.copy(tEye).sub(o); const L = d.length(); d.multiplyScalar(1 / L); const h = rayWorld(o, d, Math.min(L, 2.6), false); if (!h || h.t > 2.2) continue;
    o.y = c[1] + 1.55; d.copy(tEye).sub(o).normalize(); const hs = rayWorld(o, d, 2.6, false), low = !hs; let peek = null;
    if (!low) { const sx = -d.z, sz = d.x; for (const s of [1, -1]) { const px = Math.floor(cx + sx * s * 1.0), pz = Math.floor(cz + sz * s * 1.0); if (!Nav.walk(px, c[1], pz)) continue; o.set(px + .5, c[1] + 1.55, pz + .5); _b.copy(tEye).sub(o); const L2 = _b.length(); _b.multiplyScalar(1 / L2); const hp = rayWorld(o, _b.clone(), Math.min(L2, 6), false); if (!hp) { peek = V(px + .5, c[1], pz + .5); break } } if (!peek) continue }
    let s = -c[3] * .8 - Math.abs(dist - want) * .35 + (low ? 2.5 : 1.5) + rnd(0, 1.2); if (opt.side) { const tx = threatPos.x - a.pos.x, tz = threatPos.z - a.pos.z, l = Math.hypot(tx, tz) || 1; s += ((cx - a.pos.x) * (-tz / l) + (cz - a.pos.z) * (tx / l)) * opt.side * .5 }
    if (opt.near) s -= Math.hypot(cx - opt.near.x, cz - opt.near.z) * .5; if (opt.away) s += Math.min(14, dist) * .6;
    if (s > bs) { bs = s; best = { x: c[0], y: c[1], z: c[2], p: V(cx, c[1], cz), low, peek, t: NOW } } }
  return best }

// ================================================================== weapons (shared table; hitscan with spread)
/* dmg = hit points off the player (100 hp).  Against agents a round is worth dmg / 9 "sidearm bullets", the unit AI.damage uses. */
const WEAPONS = AI.WEAPONS = {
  pistol: { dmg: 9, rpm: 260, mag: 12, reload: 2.0, spread: .02, burst: [1, 2], pause: [.5, 1.1], range: 38, pellets: 1, col: 0xffd9a0, ammo: 12 },
  shotgun: { dmg: 5, rpm: 55, mag: 5, reload: 3.0, spread: .065, burst: [1, 1], pause: [.9, 1.5], range: 20, pellets: 7, heavy: true, col: 0xffc880, ammo: 6 },
  carbine: { dmg: 10, rpm: 560, mag: 30, reload: 2.4, spread: .014, burst: [2, 4], pause: [.55, 1.2], range: 60, pellets: 1, col: 0xffe0a8, ammo: 20 },
  dronegun: { dmg: 4, rpm: 640, mag: 30, reload: 2.4, spread: .028, burst: [3, 5], pause: [.9, 1.6], range: 30, pellets: 1, col: 0xff5040 },
  turret: { dmg: 5, rpm: 480, mag: 36, reload: 3, spread: .02, burst: [3, 4], pause: [.9, 1.5], range: 45, pellets: 1, col: 0xff6a4a },
  rotary: { dmg: 5, rpm: 900, mag: 400, reload: 4, spread: .045, burst: [22, 30], pause: [2.4, 3.2], range: 50, pellets: 1, heavy: true, col: 0xff7a4a }
};
function makeGun(kind) {
  // the same weapon models the player holds (fp.js builds them barrel along -Z with hand anchors); else the built-in ones below
  const fp = C.fp; if (fp && fp.makeWorldModel && !C.ownGuns) { try { const m = fp.makeWorldModel(kind), an = m && m.userData && m.userData.anchors; if (an && an.muzzle && an.gripR) { const G = new T.Group(); m.rotation.y = PI; m.position.set(0, 0, 0); G.add(m); const f = n => V(-an[n].position.x, an[n].position.y, -an[n].position.z), mz = f('muzzle'), gr = f('gripR'); gr.x = 0;
        const gl = kind === 'pistol' ? V(.012, gr.y - .015, gr.z + .018) : an.gripL ? f('gripL') : V(0, gr.y + .012, mz.z * .5); if (kind !== 'pistol') { gl.x = 0; gl.y = Math.min(gl.y, gr.y + .04) } const u = { kind, muzzle: mz, gripR: gr, gripL: gl, len: mz.z + .3 };
        const fl = new T.Sprite(new T.SpriteMaterial({ map: texFlash(), color: new T.Color(4, 2.4, 1), blending: T.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false })); fl.position.copy(mz); fl.scale.setScalar(.001); fl.visible = false; G.add(fl); u.flash = fl; G.userData = u; return G } } catch (e) {} }
  const K = new Kit(), G = new T.Group(), gm = M.gun(), pl = M.poly(), st = M.steel(); let u;
  if (kind === 'pistol') {
    K.add(gm, rbox(.027, .032, .19, .006), [0, .034, .04]); K.add(pl, rbox(.026, .024, .15, .006), [0, .008, .025]); K.add(pl, rbox(.027, .105, .046, .01), [0, -.048, -.035], [.22, 0, 0]);
    K.add(pl, tor(.022, .004, 6, 12, PI), [0, -.006, .03], [0, PI / 2, PI]); K.add(st, cyl(.0065, .0065, .012, 10), [0, .034, .139], [PI / 2, 0, 0]); K.add(gm, rbox(.006, .008, .012, .002), [0, .054, -.045]); K.add(gm, rbox(.004, .007, .008, .001), [0, .054, .125]);
    u = { gripR: V(0, -.035, -.03), gripL: V(.012, -.05, -.012), muzzle: V(0, .034, .15), kind, len: .2 } }
  else if (kind === 'shotgun') {
    K.add(gm, rbox(.044, .062, .24, .008), [0, 0, 0]); K.add(st, cyl(.0115, .0115, .52, 12), [0, .014, .38], [PI / 2, 0, 0]); K.add(gm, cyl(.0125, .0125, .36, 12), [0, -.014, .3], [PI / 2, 0, 0]); K.add(gm, cyl(.014, .014, .02, 12), [0, -.014, .485], [PI / 2, 0, 0]);
    K.add(pl, rbox(.05, .044, .17, .012), [0, -.016, .27]); for (let i = 0; i < 6; i++) K.add(pl, rbox(.052, .004, .008, .001), [0, -.03, .21 + i * .024]);
    K.add(pl, rbox(.036, .085, .05, .012), [0, -.05, -.13], [.5, 0, 0]); K.add(pl, prism([[0, .03], [.3, .012], [.3, -.09], [.06, -.03], [0, -.03]], .036), [0, -.004, -.12], [0, PI / 2, 0]); K.add(M.rubber(), rbox(.038, .11, .02, .006), [0, -.043, -.43]);
    K.add(pl, tor(.024, .004, 6, 12, PI), [0, -.034, -.05], [0, PI / 2, PI]); K.add(st, sph(.004, 8, 6), [0, .03, .62]);
    u = { gripR: V(0, -.05, -.13), gripL: V(0, -.035, .27), muzzle: V(0, .014, .65), butt: V(0, -.03, -.43), kind, len: 1.05, pump: 1 } }
  else {
    K.add(gm, rbox(.044, .068, .2, .008), [0, 0, 0]); K.add(pl, rbox(.046, .05, .27, .01), [0, .006, .235]); for (let i = 0; i < 7; i++) { K.add(gm, rbox(.05, .012, .014, .002), [0, .008, .125 + i * .036]) }
    K.add(st, cyl(.0085, .0085, .16, 10), [0, .008, .45], [PI / 2, 0, 0]); K.add(gm, cyl(.011, .011, .05, 10), [0, .008, .545], [PI / 2, 0, 0]); K.add(gm, rbox(.02, .012, .46, .003), [0, .041, .12]);
    K.add(gm, prism([[0, 0], [.055, 0], [.075, -.17], [.022, -.18]], .026), [0, -.03, .035], [0, -PI / 2, 0]); K.add(pl, rbox(.032, .095, .042, .01), [0, -.07, -.075], [.32, 0, 0]);
    K.add(gm, cyl(.014, .014, .2, 10), [0, .006, -.2], [PI / 2, 0, 0]); K.add(pl, prism([[0, .028], [.1, .028], [.1, -.085], [.07, -.085], [0, -.012]], .04), [0, .004, -.2], [0, PI / 2, 0]); K.add(M.rubber(), rbox(.042, .115, .014, .004), [0, -.024, -.306]);
    K.add(gm, cyl(.016, .016, .07, 12), [0, .072, .02], [PI / 2, 0, 0]); K.add(gm, rbox(.024, .022, .03, .004), [0, .054, .02]); K.add(M.lens(), cyl(.013, .013, .072, 12), [0, .072, .02], [PI / 2, 0, 0]); K.add(gm, rbox(.008, .034, .01, .002), [0, .062, .33]);
    K.add(pl, tor(.022, .004, 6, 12, PI), [0, -.036, -.02], [0, PI / 2, PI]); K.add(M.nylon(0x2a2a26), tube([[.024, .0, .3], [.05, -.1, .12], [.05, -.12, -.1], [.024, -.01, -.24]], .006, 10, 5));
    u = { gripR: V(0, -.07, -.075), gripL: V(0, -.03, .22), muzzle: V(0, .008, .57), butt: V(0, -.02, -.31), kind, len: .9 } }
  K.build(G); const fl = new T.Sprite(new T.SpriteMaterial({ map: texFlash(), color: new T.Color(4, 2.4, 1), blending: T.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false })); fl.position.copy(u.muzzle); fl.scale.setScalar(.001); fl.visible = false; G.add(fl); u.flash = fl; G.userData = u; return G }

// dropped weapons: FP.spawnPickup(kind, pos, ammo) when fp.js is there, else the gun itself tumbles to the floor and is collected by walking over it
const PICK = [];
function dropWeapon(a) { const g = a.gun, kind = a.wname; if (!g || !WEAPONS[kind].ammo) return; const wp = g.getWorldPosition(V()); a.gun = null; if (g.parent) g.parent.remove(g);
  const ammo = Math.max(3, Math.round((a.mag || 0) * .5) + WEAPONS[kind].ammo);
  if (C.fp && C.fp.spawnPickup) { try { C.fp.spawnPickup(kind, wp, ammo); return } catch (e) {} }
  g.position.copy(wp); g.rotation.set(rnd(-1, 1), rnd(0, 6), rnd(-1, 1)); g.userData.flash.visible = false; C.scene.add(g); PICK.push({ g, kind, ammo, v: V(rnd(-1, 1), 1.5, rnd(-1, 1)), w: V(rnd(-5, 5), rnd(-3, 3), rnd(-5, 5)), rest: false, t: 60 }) }
function pickTick(dt) { for (let i = PICK.length - 1; i >= 0; i--) { const k = PICK[i], p = k.g.position; k.t -= dt;
    if (!k.rest) { k.v.y -= 18 * dt; p.addScaledVector(k.v, dt); k.g.rotation.x += k.w.x * dt; k.g.rotation.z += k.w.z * dt; const gy = groundY(p.x, p.z, p.y + .5) + (C.level && C.level.camLift ? C.level.camLift(p.x, groundY(p.x, p.z, p.y + .5), p.z) : 0) + .03; if (p.y <= gy && k.v.y < 0) { p.y = gy; if (k.v.y < -2.5) { k.v.y *= -.25; k.v.x *= .5; k.v.z *= .5; k.w.multiplyScalar(.5); SND.foot(p, false) } else { k.rest = true; k.g.rotation.set(0, k.g.rotation.y, PI / 2) } } }
    else if (!PLY.dead && Math.hypot(p.x - PLY.pos.x, p.z - PLY.pos.z) < 1.0 && Math.abs(p.y - PLY.pos.y) < 1.4) { if (C.onLoot) C.onLoot(k.kind, k.ammo); k.t = 0 }
    if (k.t <= 0) { C.scene.remove(k.g); PICK.splice(i, 1) } } }

// ================================================================== factions, the player stand-in, scheduling
const HOST = { player: { machine: 1, raider: 1 }, machine: { player: 1, raider: 1 }, raider: { player: 1, machine: 1 }, neutral: {} };
const PLY = AI.PLAYER = { id: 0, isPlayer: true, kind: 'player', faction: 'player', pos: V(), vel: V(), r: .35, h: 1.75, markT: 0, markPos: V(), _lp: null,
  get dead() { return !C.player.alive() }, head() { return C.player.eye() }, center() { return V(this.pos.x, this.pos.y + 1.15, this.pos.z) } };
function hostile(a, b) { if (a === b || b.dead || b.gone) return false; if (b.kind === 'raccoon' || a.kind === 'raccoon') return false;
  if (a.kind === 'thrall') return a.prey === b; if (b.kind === 'thrall') return a.faction === 'player' && b.prey && b.prey.faction === 'player' && b.aggro > 0;
  return !!HOST[a.faction][b.faction] }
const LATER = []; function later(s, fn) { LATER.push({ t: NOW + s, fn }) }
function ents() { return AI._ents }

// ================================================================== agent base: perception, memory, damage
class Agent {
  constructor(kind, pos, o) { o = o || {}; this.id = UID++; this.kind = kind; this.o = o; this.pos = pos.clone(); this.vel = V(); this.wish = V(); this.yaw = o.yaw || 0; this.r = .3; this.h = 1.7; this.gr = true;
    this.faction = 'neutral'; this.hp = this.maxHp = 3; this.dead = false; this.gone = false; this.state = 'idle'; this.st = 0; this.mem = new Map(); this.threat = null; this.sees = null; this.senseT = rnd(0, .3); this.senseDt = .25;
    this.eyeH = 1.6; this.fovCos = Math.cos(1.05); this.sightR = 34; this.nearR = 2.5; this.hearK = 1; this.skill = 1; this.forget = 22; this.squad = o.squad || null; this.home = (o.home || pos).clone(); this.route = o.route || null; this.ri = 0;
    this.G = new T.Group(); this.G.rotation.order = 'YXZ'; this.G.position.copy(pos); C.scene.add(this.G); this.dmgPlayer = 0; this.lastHit = -99; this.stim = null; this.off = 0; if (this.squad) this.squad.add(this) }
  head() { return V(this.pos.x, this.pos.y + this.eyeH, this.pos.z) }
  center() { return V(this.pos.x, this.pos.y + this.h * .62, this.pos.z) }
  lookDir() { return _d.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)) }
  set(s) { if (this.state !== s) { this.prev = this.state; this.state = s; this.st = 0; if (this.enter) this.enter(s) } }
  memo(e) { let m = this.mem.get(e.id); if (!m) { m = { e, aw: 0, spotted: false, vis: false, pos: e.pos.clone(), vel: V(), t: -99, since: 0 }; this.mem.set(e.id, m) } return m }
  know(e, pos, quiet) { const m = this.memo(e); const fresh = !m.spotted; m.aw = 1; m.spotted = true; m.pos.copy(pos || e.pos); m.t = NOW; if (fresh) { m.since = NOW; if (!quiet && this.onSpot) this.onSpot(e, m, true) } return m }
  sense() {
    const eye = this.head(), ld = this.lookDir().clone(), list = ents(); this.sees = null; let seeD = 1e9; const alert = this.threat ? 3 : 1;
    for (const e of list) { if (!hostile(this, e)) continue; const tp = e.center(), dx = tp.x - eye.x, dy = tp.y - eye.y, dz = tp.z - eye.z, d = Math.hypot(dx, dy, dz); let m = this.mem.get(e.id);
      const range = this.sightR * (e.isPlayer && C.player.stealth && C.player.stealth() ? .55 : 1); let vis = false;
      if (d < range && (d < this.nearR || (dx * ld.x + dy * ld.y + dz * ld.z) / (d || 1) > this.fovCos)) vis = los(eye, tp) || los(eye, e.head());
      if (!vis && !m) continue; if (!m) m = this.memo(e);
      if (vis) { m.aw = Math.min(1, m.aw + this.senseDt * lerp(5, 1.1, d / range) * this.skill * alert * (m.spotted ? 4 : 1));
        if (m.aw >= 1) { const fresh = !m.spotted; m.spotted = true; m.vis = true; m.pos.copy(e.pos); m.vel.copy(e.vel); m.t = NOW; if (fresh) { m.since = NOW; if (this.onSpot) this.onSpot(e, m, false) } if (d < seeD) { seeD = d; this.sees = m } }
        else { m.vis = false; if (!this.stim || this.stim.w < 2) this.stim = { pos: e.pos.clone(), t: NOW, w: 1.5 } } }
      else { m.vis = false; if (!m.spotted) m.aw = Math.max(0, m.aw - this.senseDt * .3); else if (NOW - m.t > this.forget) { m.spotted = false; m.aw = 0 } } }
    let best = null, bs = -1e9; for (const m of this.mem.values()) { if (!m.spotted || m.e.dead || m.e.gone || !hostile(this, m.e)) { if (m.e.dead || m.e.gone) this.mem.delete(m.e.id); continue }
      const s = (m.vis ? 10 : 0) + 8 / (1 + m.pos.distanceTo(this.pos) * .2) - (NOW - m.t) * .25 + (m.e === this.focus ? 12 : 0) + (m.e === this.hitBy && NOW - this.lastHit < 4 ? 4 : 0); if (s > bs) { bs = s; best = m } }
    if (this.threat && !best && this.onLost) this.onLost(); this.threat = best }
  hear(pos, r, src) { if (this.dead || this.off > 0) return; const d = pos.distanceTo(this.pos); if (d > r * this.hearK) return; if (src && !hostile(this, src) && src.faction === this.faction) { return }
    if (src && hostile(this, src)) { const m = this.memo(src); m.aw = Math.max(m.aw, .7) }
    const j = Math.min(4, d * .12); if (!this.stim || this.stim.w <= 2 || NOW - this.stim.t > 2) this.stim = { pos: V(pos.x + rnd(-j, j), pos.y, pos.z + rnd(-j, j)), t: NOW, w: 2 } }
  partMult() { return 1 }
  damage(n, info) { if (this.dead) return { killed: false, mult: 1 }; info = info || {}; const mult = this.partMult(info.part, info); n *= mult; if (this.state === 'pinned') { n *= .15; if (this.hp - n < this.maxHp * .45) n = 0 } this.hp -= n; this.lastHit = NOW;
    const from = info.from; if (from) { this.hitBy = from; if (from.isPlayer) this.dmgPlayer += n; if (hostile(this, from) || from.isPlayer) { const m = this.memo(from), j = m.vis ? 0 : 2.5; if (!m.vis) { m.aw = 1; if (!m.spotted) { m.spotted = true; m.since = NOW; m.pos.set(from.pos.x + rnd(-j, j), from.pos.y, from.pos.z + rnd(-j, j)); m.t = NOW; if (this.onSpot) this.onSpot(from, m, true) } else if (NOW - m.t > 1.5) { m.pos.set(from.pos.x + rnd(-j, j), from.pos.y, from.pos.z + rnd(-j, j)); m.t = NOW } } } }
    if (this.hp <= 0) { this.die(info); return { killed: true, mult } } if (this.onHit) this.onHit(n, info); return { killed: false, mult } }
  die(info) { if (this.dead) return; this.dead = true; this.deadT = 0; this.cover = null; this.wish.set(0, 0, 0); if (this.cap) { this.cap.dead = true; if (C.phys && C.phys.removeCapsule) C.phys.removeCapsule(this.cap); this.cap = null } if (this.squad) this.squad.lost(this, info); if (this.onDie) this.onDie(info || {}); if (C.onKill) C.onKill(this, info || {}) }
  remove() { this.gone = true; if (this.G.parent) this.G.parent.remove(this.G); if (this.squad) this.squad.remove(this) }
  // steer along a path / toward a point. returns true on arrival
  goTo(p, speed, arrive) { arrive = arrive || .45; const dx = p.x - this.pos.x, dz = p.z - this.pos.z, d2 = dx * dx + dz * dz; if (d2 < arrive * arrive && Math.abs(p.y - this.pos.y) < 1.6) { this.path = null; this.wish.set(0, 0, 0); return true }
    if (!this.dest || this.dest.distanceToSquared(p) > 1.2 || !this.path || NOW > this.repathT) { this.dest = (this.dest || V()).copy(p); this.repathT = NOW + rnd(2.5, 4); if (d2 < 2.2 && Math.abs(p.y - this.pos.y) < .6) { this.path = [p.clone()] } else Nav.request(this, p, pa => { if (pa && pa.length) { this.path = pa; this.pi = 0 } else if (!this.path) { this.path = [p.clone()]; this.pi = 0 } }) }
    const pa = this.path; if (!pa || !pa.length) { this.wish.set(0, 0, 0); return false } if (this.pi == null || this.pi >= pa.length) this.pi = pa.length - 1;
    let w = pa[this.pi]; while (this.pi < pa.length - 1 && Math.hypot(w.x - this.pos.x, w.z - this.pos.z) < .55) w = pa[++this.pi];
    if (this.pi >= pa.length - 1 && pa.partial && Math.hypot(w.x - this.pos.x, w.z - this.pos.z) < .6) { this.repathT = 0 }
    const tx = w.x - this.pos.x, tz = w.z - this.pos.z, l = Math.hypot(tx, tz) || 1; this.wish.set(tx / l * speed, 0, tz / l * speed); this.moveYaw = Math.atan2(tx, tz);
    if (this.blocked) { this.stuck = (this.stuck || 0) + .016; if (this.stuck > .8) { this.stuck = 0; this.repathT = 0; this.wish.x += -tz / l * speed * (this.id % 2 ? 1 : -1); this.wish.z += tx / l * speed * (this.id % 2 ? 1 : -1) } } else this.stuck = 0;
    return false }
  separate(dt) { for (const o of AI.agents) { if (o === this || o.dead || o.fly !== this.fly) continue; const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z, dd = dx * dx + dz * dz, rr = this.r + o.r + .12; if (dd < rr * rr && dd > 1e-5 && Math.abs(this.pos.y - o.pos.y) < 1.5) { const d = Math.sqrt(dd), f = (rr - d) / rr * 2.2; this.wish.x += dx / d * f; this.wish.z += dz / d * f } }
    if (this.faction !== 'player' || this.state !== 'follow') return; const dx = this.pos.x - PLY.pos.x, dz = this.pos.z - PLY.pos.z, dd = dx * dx + dz * dz; if (dd < 1 && dd > 1e-5) { const d = Math.sqrt(dd); this.wish.x += dx / d * 2.4 * (1 - d); this.wish.z += dz / d * 2.4 * (1 - d) } }
  lift() { return C.level && C.level.camLift ? C.level.camLift(this.pos.x, Math.round(this.pos.y), this.pos.z) : 0 }
}

// ================================================================== shooting
function raySph(o, d, c, r) { const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z, b = ox * d.x + oy * d.y + oz * d.z, q = ox * ox + oy * oy + oz * oz - r * r, h = b * b - q; if (h < 0) return -1; const t = -b - Math.sqrt(h); return t > 0 ? t : (q < 0 ? .001 : -1) }
AI.raycast = function (o, d, max, ignore, faction) { let best = null, bt = max == null ? 200 : max;
  for (const a of AI.agents) { if (a.dead || a.gone || a === ignore || (faction && a.faction === faction)) continue; const c = a.center(); const R = a.boundR || 1.25; const tq = raySph(o, d, c, R); if (tq < 0 || tq > bt) continue;
    const ps = a.parts(); for (const p of ps) { const t = raySph(o, d, p.c, p.r); if (t >= 0 && t < bt) { bt = t; best = { t, agent: a, part: p.n, head: p.n === 'head' ? 1 : 0, e: a, k: 'a' } } } }
  if (best) best.point = V(o.x + d.x * bt, o.y + d.y * bt, o.z + d.z * bt); return best };
function rayPlayer(o, d, max) { if (PLY.dead) return -1; const p = PLY.pos; let t = raySph(o, d, _a.set(p.x, p.y + 1.6, p.z), .17), b = t >= 0 && t < max ? t : -1; t = raySph(o, d, _a.set(p.x, p.y + 1.12, p.z), .33); if (t >= 0 && t < max && (b < 0 || t < b)) b = t; t = raySph(o, d, _a.set(p.x, p.y + .5, p.z), .27); if (t >= 0 && t < max && (b < 0 || t < b)) b = t; return b }
const WHY = { drone: 'A hunter drone found you.', quad: 'A patrol unit ran you down.', enforcer: 'The enforcer cut you apart.', raider: 'Raiders took everything you had.', thrall: 'The Headcount closed around you.' };
function fireShot(a, w, muzzle, dir) {
  if (a.gun) { const f = a.gun.userData.flash; if (f) { f.visible = true; f.scale.setScalar(rnd(.16, .26) * (w.heavy ? 1.6 : 1)); f.material.rotation = rnd(0, 6); a.flashT = .05 } }
  SND.shot(muzzle, w); AI.noise(muzzle, w.heavy ? 34 : 26, a);
  for (let i = 0; i < w.pellets; i++) { const d = _c.copy(dir); d.x += gauss() * w.spread; d.y += gauss() * w.spread; d.z += gauss() * w.spread; d.normalize(); const dd = d.clone();
    let t = w.range * 1.6, hitW = rayWorld(muzzle, dd, t, false); if (hitW) t = hitW.t; const ha = AI.raycast(muzzle, dd, t, a, a.faction); if (ha) t = ha.t;
    let hp = -1; if (HOST[a.faction] && HOST[a.faction].player || a.kind === 'thrall') { hp = rayPlayer(muzzle, dd, t); if (hp >= 0) t = hp }
    const end = V(muzzle.x + dd.x * t, muzzle.y + dd.y * t, muzzle.z + dd.z * t); tracer(muzzle, end, w.col);
    if (hp >= 0) C.player.hurt(w.dmg * (a.dmgK || 1), WHY[a.kind] || 'You were shot.', a.pos);
    else if (ha) ha.agent.damage(w.dmg / 9, { part: ha.part, dir: dd, from: a, point: end });
    else if (hitW) { if (C.onBullet) C.onBullet(end, hitW, dd, w); else { if (hitW.lvl && C.level.hit) C.level.hit(hitW.lvl.point, hitW.lvl.normal, w.heavy ? 2 : 1); impactFx(end, hitW.n, hitW.lvl ? (hitW.lvl.kind === 'glass' ? 'glass' : 'metal') : 'concrete') } }
    if (hp < 0 && !PLY.dead && HOST[a.faction] && HOST[a.faction].player) { const e = C.player.eye(), u = (e.x - muzzle.x) * dd.x + (e.y - muzzle.y) * dd.y + (e.z - muzzle.z) * dd.z; if (u > 1 && u < t) { const cx = muzzle.x + dd.x * u - e.x, cy = muzzle.y + dd.y * u - e.y, cz = muzzle.z + dd.z * u - e.z; if (cx * cx + cy * cy + cz * cz < 1.2 && Math.random() < .6) SND.whiz(V(e.x + cx, e.y + cy, e.z + cz)) } } } }
/* aim: the muzzle direction slews toward where the agent believes the target is, with an error that settles the longer it tracks and grows with movement */
class Aim {
  constructor(rate, err) { this.yaw = 0; this.pitch = 0; this.rate = rate; this.err = err; this.ex = 0; this.ey = 0; this.on = 0; this.cd = 0; this.burst = 0; this.react = 0; this.mag = 0; this.rl = 0 }
  track(a, from, m, dt, w) { const tp = _a.copy(m.pos); tp.y += (m.e.isPlayer ? 1.25 : (m.e.h || 1.6) * .62); if (m.vis) { const tt = from.distanceTo(tp) / 300; tp.addScaledVector(m.vel, tt) }
    const dx = tp.x - from.x, dy = tp.y - from.y, dz = tp.z - from.z, wy = Math.atan2(dx, dz), wp = Math.atan2(dy, Math.hypot(dx, dz)), mx = this.rate * dt;
    const ay = angd(this.yaw, wy), ap = wp - this.pitch; this.yaw += clamp(ay, -mx, mx); this.pitch += clamp(ap, -mx, mx); this.off = Math.abs(ay) + Math.abs(ap);
    this.on = m.vis && this.off < .12 ? this.on + dt : Math.max(0, this.on - dt * 2); const sp = m.vel.length() * .22 + a.vel.length() * .3, sg = this.err * (1 + sp) * (1 + 2.2 * Math.exp(-this.on / .7));
    this.ex += (-this.ex * 2.5) * dt + gauss() * sg * Math.sqrt(dt) * 3; this.ey += (-this.ey * 2.5) * dt + gauss() * sg * .6 * Math.sqrt(dt) * 3; return this.off }
  dir(out) { const y = this.yaw + this.ex, p = this.pitch + this.ey, c = Math.cos(p); return (out || V()).set(Math.sin(y) * c, Math.sin(p), Math.cos(y) * c) }
  /* burst logic. returns number of rounds to fire this frame (0/1) */
  trigger(dt, w, can) { this.cd -= dt; if (this.rl > 0) { this.rl -= dt; if (this.rl <= 0) this.mag = w.mag; return 0 } if (this.mag <= 0) { this.rl = w.reload; this.burst = 0; return -1 }
    if (this.burst <= 0) { if (can && this.cd <= 0) { this.burst = Math.round(rnd(w.burst[0], w.burst[1])) } else return 0 }
    if (this.cd > 0) return 0; if (!can && this.burst > 0 && w.pellets > 1) { this.burst = 0; return 0 } this.cd = 60 / w.rpm; this.burst--; this.mag--; if (this.burst <= 0) this.cd = rnd(w.pause[0], w.pause[1]); return 1 }
}
AI.noise = function (pos, radius, source) { const src = source === 'player' || source === PLY ? PLY : (source && source.id ? source : null); for (const a of AI.agents) { if (a === src || a.dead) continue; a.hear(pos, radius, src) } };
AI.damage = function (h, n, info) { const a = h.agent || h.e || h; info = Object.assign({ from: PLY }, info || {}); if (h.part && !info.part) info.part = h.part; if (h.dir && !info.dir) info.dir = h.dir; if (!a || !a.damage) return { killed: false, mult: 1 }; return a.damage(n, info) };
AI.explode = function (pos, r, n, from) { for (const a of AI.agents) { if (a.dead) continue; const d = a.center().distanceTo(pos); if (d < r + 1.5) a.damage(n * clamp(1.4 - d / (r + 1.5), .25, 1) * 3, { part: 'blast', dir: a.center().sub(pos).normalize(), from: from === undefined ? PLY : from, blast: true }) } };
AI.emp = function (pos, r, sec) { let n = 0; for (const a of AI.agents) if (!a.dead && a.faction === 'machine' && a.pos.distanceTo(pos) < r) { a.off = sec; n++; sparks(a.center(), 8, 0x66ccff) } return n };
AI.mark = function (e, sec, by) { e.markT = NOW + (sec || 10); (e.markPos || (e.markPos = V())).copy(e.pos); e.markBy = by };

// ================================================================== humans: MakeHuman rig (game_engine bones, identity rest frames) driven by IK
function basisQ(F, N, out) { const X = _a.copy(F).normalize(), Zc = _b.crossVectors(X, N).normalize(), Y = _c.crossVectors(Zc, X); _m.makeBasis(X, Y, Zc); return (out || new T.Quaternion()).setFromRotationMatrix(_m) }
/* two-bone IK in model space. up/lo: bones, sh: root position, tg: target, pole: bend hint, d1/d2: rest directions, parentQ: model-space rotation of the root's parent. Returns the model-space rotation of the lower bone. */
const _k = V(), _kd = V(), _md = V(), _pp = V(), _qr = new T.Quaternion(), _qm = new T.Quaternion(), _qi = new T.Quaternion();
function ik2(up, lo, sh, tg, pole, d1, d2, l1, l2, parentQ) {
  _k.copy(tg).sub(sh); let len = _k.length(); if (len < 1e-4) { _k.set(0, -1, 0); len = 1e-4 } const D = clamp(len, Math.abs(l1 - l2) + .01, (l1 + l2) * .998); _k.multiplyScalar(1 / len);
  const cA = clamp((l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), -1, 1), sA = Math.sqrt(1 - cA * cA);
  _pp.copy(pole).addScaledVector(_k, -pole.dot(_k)); if (_pp.lengthSq() < 1e-6) _pp.set(_k.y, _k.z, _k.x).addScaledVector(_k, -(_k.y * _k.x + _k.z * _k.y + _k.x * _k.z)); _pp.normalize();
  _kd.copy(_k).multiplyScalar(cA).addScaledVector(_pp, sA); _md.copy(_k).multiplyScalar(D).addScaledVector(_kd, -l1).normalize();
  _qr.setFromUnitVectors(d1, _kd); _a.copy(d2).applyQuaternion(_qr); _qm.setFromUnitVectors(_a, _md).multiply(_qr);
  up.quaternion.copy(_qi.copy(parentQ).invert()).multiply(_qr); lo.quaternion.copy(_qi.copy(_qr).invert()).multiply(_qm); return _qm }
const BODIES = [], _inv = new T.Matrix4();
class Human extends Agent {
  constructor(kind, pos, o) {
    super(kind, pos, o); const src = C.people[o && o.model != null ? o.model % C.people.length : Math.floor(Math.random() * C.people.length)];
    const m = this.model = T.SkeletonUtils.clone(src), b = this.b = {}, mats = this.mats = {};
    m.traverse(q => { if (q.isBone) b[q.name] = q; if (q.isMesh) { q.castShadow = true; q.receiveShadow = true; q.frustumCulled = false; q.material = q.material.clone(); const n = q.material.name || ''; const k = /skin/.test(n) ? 'skin' : /suit/.test(n) ? 'suit' : /shoe/.test(n) ? 'shoes' : /low-poly|eye/.test(n) ? 'eyes' : 'hair'; mats[k] = q.material; if (k === 'hair') this.hairMesh = q } });
    const lift = this.lift0 = src.userData.lift != null ? src.userData.lift : .85; m.position.y = lift; this.G.add(m); this.G.updateMatrixWorld(true);
    const R = this.rest = {}; for (const n in b) { R[n] = b[n].getWorldPosition(V()).sub(this.G.position); R[n].y -= lift } this.pel0 = b.pelvis.position.clone();
    this.leg = {}; this.arm = {}; for (const s of ['l', 'r']) { const d1 = R['calf_' + s].clone().sub(R['thigh_' + s]), d2 = R['foot_' + s].clone().sub(R['calf_' + s]); this.leg[s] = { l1: d1.length(), l2: d2.length(), d1: d1.normalize(), d2: d2.normalize() };
      const u = R['lowerarm_' + s].clone().sub(R['upperarm_' + s]), l = R['hand_' + s].clone().sub(R['lowerarm_' + s]); const F = R['middle_01_' + s] ? R['middle_01_' + s].clone().sub(R['hand_' + s]).normalize() : l.clone().normalize();
      let N = R['index_01_' + s] && R['pinky_01_' + s] ? F.clone().cross(R['pinky_01_' + s].clone().sub(R['index_01_' + s])).normalize() : V(s === 'l' ? -1 : 1, 0, 0); if (N.x * (s === 'l' ? -1 : 1) < 0) N.negate();
      this.arm[s] = { l1: u.length(), l2: l.length(), d1: u.normalize(), d2: l.normalize(), F, N, hq: basisQ(F, N).invert(), curl: F.clone().cross(N).normalize(), fingers: ['index', 'middle', 'ring', 'pinky'].map(f => [1, 2, 3].map(i => b[f + '_0' + i + '_' + s])).filter(f => f[0]) } }
    this.ankle = R.foot_l.y + lift; this.hipH = R.thigh_l.y + lift;
    this.P = { crouch: 0, aim: 0, lean: 0, pitch: 0, twist: 0, reach: 0, rl: 0, point: 0, loot: 0, bow: 0 }; this.W = { crouch: 0, aim: 0, lean: 0, pitch: 0, twist: 0, reach: 0, rl: 0, point: 0, loot: 0, bow: 0 };
    this.ph = Math.random(); this.fl = V(); this.flv = V(); this.kick = 0; this.lookAt = null; this.headY = 0; this.headP = 0; this.gaitT = 1; this.armor = 1; this.headK = 2.6; this.vy = pos.y; this.curlK = [0, 0]; this.sway = rnd(0, 6);
    this.hp = this.maxHp = 5; this.voice = { f: rnd(92, 150), radio: false } }
  attach(bone, kit, mats) { const g = new T.Group(); kit.build(g); g.position.copy(this.rest[bone]).negate(); this.b[bone].add(g); return g }
  arm_(kind) { this.wname = kind; this.w = WEAPONS[kind]; this.gun = makeGun(kind); this.G.add(this.gun); this.aim = new Aim(3.6, .03 / this.skill); this.aim.mag = this.w.mag; this.aim.yaw = this.yaw; this.mag = this.w.mag }
  head() { const e = this.b.head.matrixWorld.elements; return V(e[12], e[13] + .06, e[14]) }
  center() { const e = this.b.spine_03.matrixWorld.elements; return V(e[12], e[13] + .05, e[14]) }
  lookDir() { const y = this.yaw + this.P.twist + this.headY; return _d.set(Math.sin(y), 0, Math.cos(y)) }
  parts() { if (this._pf === FRAME) return this._ps; this._pf = FRAME; const ps = this._ps || (this._ps = [{ n: 'head', c: V(), r: .125 }, { n: 'torso', c: V(), r: .25 }, { n: 'torso', c: V(), r: .22 }, { n: 'leg', c: V(), r: .16 }, { n: 'leg', c: V(), r: .16 }]), b = this.b;
    let e = b.head.matrixWorld.elements; ps[0].c.set(e[12], e[13] + .06, e[14]); e = b.spine_03.matrixWorld.elements; ps[1].c.set(e[12], e[13] + .08, e[14]); e = b.pelvis.matrixWorld.elements; ps[2].c.set(e[12], e[13] + .02, e[14]); e = b.calf_l.matrixWorld.elements; ps[3].c.set(e[12], e[13] - .05, e[14]); e = b.calf_r.matrixWorld.elements; ps[4].c.set(e[12], e[13] - .05, e[14]); return ps }
  partMult(p) { return p === 'head' ? this.headK : p === 'leg' ? .7 : p === 'blast' ? 1 : this.armor }
  onHit(n, info) { const d = info.dir; if (d) { const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), f = d.x * sy + d.z * cy, s = d.x * cy - d.z * sy; this.flv.x += f * 9 * Math.min(1.5, n); this.flv.z += s * 7 * Math.min(1.5, n) } this.stag = .25; if (info.point) bloodFx(info.point, d); if (Math.random() < .6) SND.bark(this, 'pain') }
  onDie(info) { const d = info.dir || V(Math.sin(this.yaw + PI), 0, Math.cos(this.yaw + PI)); const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), f = d.x * sy + d.z * cy; this.fallDir = f > .15 ? 1 : -1; if (info.blast) this.fallDir = f > 0 ? 1 : -1;
    this.fallA = .02; this.fallW = .6 + Math.abs(f) * 1.4; this.fallRoll = rnd(-.35, .35); this.slide = V(d.x, 0, d.z).multiplyScalar(info.blast ? 3.5 : 1.3); this.limp = {}; const L = this.limp, s = this.fallDir;
    L.thigh_l = [rnd(-.5, .15), 0, rnd(0, .25)]; L.thigh_r = [rnd(-.5, .15), 0, -rnd(0, .25)]; L.calf_l = [rnd(.1, 1), 0, 0]; L.calf_r = [rnd(.1, 1), 0, 0]; L.upperarm_l = [rnd(-.5, .4) * s, 0, rnd(.1, 1.0)]; L.upperarm_r = [rnd(-.5, .4) * s, 0, -rnd(.1, 1.0)]; L.lowerarm_l = [rnd(-.9, -.1), 0, 0]; L.lowerarm_r = [rnd(-.9, -.1), 0, 0];
    L.head = [rnd(-.3, .3), rnd(-.6, .6), rnd(-.3, .3)]; L.spine_02 = [rnd(-.15, .1) * s, rnd(-.2, .2), rnd(-.1, .1)]; L.foot_l = [.5, 0, .2]; L.foot_r = [.5, 0, -.2];
    if (info.point) bloodFx(info.point, d); SND.bark(this, 'death'); dropWeapon(this); BODIES.push(this); if (BODIES.length > 9) { const o = BODIES.shift(); o.deadT = Math.max(o.deadT, 40) } if (this.eyeGlow) this.eyeGlow.forEach(g => g.material.opacity = .25) }
  deadTick(dt) { const t = this.deadT += dt, b = this.b, L = this.limp, G = this.G;
    if (t > 46) { this.remove(); const i = BODIES.indexOf(this); if (i >= 0) BODIES.splice(i, 1); return } if (t > 42) { G.position.y -= dt * .12; return } if (this.rested) return;
    // buckle, then topple like an inverted pendulum, small bounce, settle
    const k = Math.min(1, dt * 7); for (const n in L) { const q = b[n]; if (!q) continue; _eu.set(L[n][0], L[n][1], L[n][2]); _q.setFromEuler(_eu); q.quaternion.slerp(_q, k * (this.fallA > 1.2 ? 1 : .45)) }
    b.pelvis.position.y = damp(b.pelvis.position.y, this.pel0.y - .2, 6, dt);
    if (!this.hitGround) { this.fallW += 13 * Math.sin(this.fallA + .12) * dt; this.fallA += this.fallW * dt; if (this.fallA >= 1.5) { this.fallA = 1.5; if (this.fallW > 2.2 && !this.bounced) { this.bounced = 1; this.fallW *= -.2; SND.thud(this.pos, .55); if (C.fx && C.fx.dust) C.fx.dust(this.pos, .4) } else { this.hitGround = 1; if (!this.bounced) SND.thud(this.pos, .4) } } }
    else if (t > 6) this.rested = true;
    G.rotation.x = -this.fallDir * this.fallA; G.rotation.z = this.fallRoll * smooth(this.fallA / 1.5);
    this.slide.multiplyScalar(Math.exp(-dt * 4)); const nx = this.pos.x + this.slide.x * dt, nz = this.pos.z + this.slide.z * dt; if (!boxHit(nx, this.pos.y, nz, .25, .6)) { this.pos.x = nx; this.pos.z = nz }
    const gy = groundY(this.pos.x, this.pos.z, this.pos.y); this.pos.y = damp(this.pos.y, gy, 10, dt); G.position.set(this.pos.x, this.pos.y + this.lift() + smooth(this.fallA / 1.5) * (this.fallDir > 0 ? .14 : .12), this.pos.z) }
  animate(dt) {
    const b = this.b, P = this.P, W = this.W, G = this.G, R = this.rest;
    for (const k in P) P[k] = damp(P[k], W[k], k === 'pitch' || k === 'twist' ? 14 : 8, dt);
    this.flv.x += (-this.fl.x * 90 - this.flv.x * 11) * dt; this.flv.z += (-this.fl.z * 90 - this.flv.z * 11) * dt; this.fl.x += this.flv.x * dt * .1; this.fl.z += this.flv.z * dt * .1; this.kick = Math.max(0, this.kick - dt * 9);
    const vx = this.vel.x, vz = this.vel.z, sp = Math.hypot(vx, vz), sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), lf = vx * sy + vz * cy, ls = vx * cy - vz * sy, dx = sp > .05 ? ls / sp : 0, dz = sp > .05 ? lf / sp : 1;
    const runK = clamp((sp - 2.3) / 2.4, 0, 1), gk = smooth(sp / .45), Tc = lerp(1.12, .62, clamp((sp - .7) / 4.2, 0, 1)) * this.gaitT; if (sp > .1) this.ph = (this.ph + dt / Tc) % 1; const ph = this.ph, duty = lerp(.62, .4, runK), Sst = sp * Tc * duty;
    const t = NOW + this.sway, drop = .03 + P.crouch * .4 + P.bow * .05 + (Math.cos(ph * TAU * 2) * .5 + .5) * (.03 + .035 * runK) * gk + Math.sin(t * 1.3) * .004;
    b.pelvis.position.set(this.pel0.x + Math.sin(ph * TAU) * .022 * gk + P.lean * .07, this.pel0.y - drop, this.pel0.z - P.crouch * .05);
    b.pelvis.rotation.set(runK * .1 + P.crouch * .12, -Math.cos(ph * TAU) * .09 * gk, Math.sin(ph * TAU) * .035 * gk);
    const sp_ = runK * .2 + gk * .03 + P.crouch * .38 + P.bow * .5 + P.loot * .35 - P.pitch * .55 + this.fl.x * .35 + Math.sin(t * 1.6) * .012, tw = P.twist + Math.cos(ph * TAU) * .09 * gk, rl = P.lean * .22 + this.fl.z * .3 - Math.sin(ph * TAU) * .03 * gk;
    b.spine_01.rotation.set(sp_ * .3, tw * .25, rl * .3); b.spine_02.rotation.set(sp_ * .35, tw * .3, rl * .35); b.spine_03.rotation.set(sp_ * .35, tw * .45, rl * .35);
    // head: look at a point (or along the aim), split over neck and head
    let hy = 0, hp = -sp_ * .7 - P.pitch * .35 + P.bow * .5; if (this.lookAt) { const e = b.head.matrixWorld.elements, lx = this.lookAt.x - e[12], ly = this.lookAt.y - e[13], lz = this.lookAt.z - e[14]; hy = clamp(angd(this.yaw + P.twist, Math.atan2(lx, lz)), -1.25, 1.25); hp += -clamp(Math.atan2(ly, Math.hypot(lx, lz)), -.7, .6) + P.pitch * .35 }
    this.headY = damp(this.headY, hy, 7, dt); this.headP = damp(this.headP, hp, 7, dt); const aimHead = P.aim * (this.gun && !this.gun.userData.kind.startsWith('pis') ? 1 : 0);
    b.neck_01.rotation.set(this.headP * .4 + aimHead * .08, this.headY * .4, -aimHead * .1); b.head.rotation.set(this.headP * .6 + this.fl.x * .3 + aimHead * .06, this.headY * .6, -aimHead * .16 + (this.tilt || 0));
    this.vy = damp(this.vy, this.pos.y + this.lift(), 14, dt); G.position.set(this.pos.x, this.vy, this.pos.z); G.rotation.y = this.yaw; G.updateMatrixWorld(true);
    // legs
    const pq = b.pelvis.quaternion, inv = _inv.copy(G.matrixWorld).invert(), hip = V(), tg = V(), pole = V();
    for (let i = 0; i < 2; i++) { const s = i ? 'r' : 'l', sg = i ? -1 : 1, L = this.leg[s], p = (ph + (i ? .5 : 0)) % 1; let off, up = 0, pit = 0;
      if (p < duty) { const u = p / duty; off = .5 - u; if (u > .75) { pit = (u - .75) / .25 * (.26 + .2 * runK) * gk; up = pit * .06 } else if (u < .12) pit = -(1 - u / .12) * .22 * gk }
      else { const u = (p - duty) / (1 - duty); off = -.5 + smooth(u); up = Math.sin(PI * u) * (.05 + .1 * runK) * gk + (1 - u) * .027 * gk; pit = lerp(.3 + .45 * runK, -.2, smooth(u)) * gk }
      const kneel = P.crouch * (i ? 1 : 0) * (this.kneel ? 1 : 0);
      tg.set(sg * (.1 + P.crouch * .07) + dx * Sst * off + P.lean * .05, this.ankle + up + kneel * .06, dz * Sst * off + P.crouch * (i ? -.16 : .12) - kneel * .12);
      hip.setFromMatrixPosition(b['thigh_' + s].matrixWorld).applyMatrix4(inv); pole.set(sg * (.12 + P.crouch * .5), kneel ? -.6 : 0, 1);
      const qc = ik2(b['thigh_' + s], b['calf_' + s], hip, tg, pole, L.d1, L.d2, L.l1, L.l2, pq); _eu.set(pit + kneel * 1.1, 0, 0); _q.setFromEuler(_eu); b['foot_' + s].quaternion.copy(_q2.copy(qc).invert()).multiply(_q) }
    // arms
    _q3.copy(pq).multiply(b.spine_01.quaternion).multiply(b.spine_02.quaternion).multiply(b.spine_03.quaternion); const chestQ = _q3.clone();
    const gun = this.gun, sh = V(), ht = [V(), V()], hq = [null, null];
    if (gun) { const u = gun.userData, pis = u.kind === 'pistol', pv = V(0, this.hipH + (R.upperarm_l.y - R.thigh_l.y) - drop * .92 - .04, .02 + P.crouch * .1 + P.bow * .1), a = P.aim, k = this.kick;
      const qa = new T.Quaternion().setFromEuler(_eu.set(-P.pitch, P.twist, 0, 'YXZ')), lo = pis ? _a.set(-.14, -.36, .2) : _a.set(-.07, -.3, .26), hi = pis ? _b.set(-.03, .1 + P.pitch * .05, .5 - k * .03) : _b.set(-.105, .075, .37 - k * .035);
      const o = lo.lerp(hi, a).clone(); o.y -= P.rl * .1; o.z -= P.rl * .06; o.applyQuaternion(qa).add(pv); gun.position.copy(o);
      _eu.set(lerp(pis ? .95 : .62, 0, a) - k * (pis ? .16 : .05) - P.rl * .5, lerp(pis ? .1 : .5, 0, a), lerp(pis ? 0 : -.35, 0, a) + P.rl * .5, 'YXZ'); gun.quaternion.copy(qa).multiply(_q.setFromEuler(_eu)); _eu.order = 'XYZ';
      ht[1].copy(u.gripR).add(_a.set(-.035, pis ? -.01 : .0, -.01)).applyQuaternion(gun.quaternion).add(o); const rlk = Math.sin(clamp(P.rl, 0, 1) * PI);
      ht[0].copy(pis ? u.gripL : u.gripL).add(_a.set(pis ? .04 : 0, pis ? 0 : -.035 - rlk * .2, pis ? 0 : -rlk * .16)).applyQuaternion(gun.quaternion).add(o);
      hq[1] = _q.set(0, 0, 0, 1).copy(gun.quaternion).multiply(basisQ(_d.set(.15, -.35, .92), _e.set(1, 0, 0), _q2)).clone(); hq[0] = pis ? gun.quaternion.clone().multiply(basisQ(_d.set(-.2, -.35, .9), _e.set(-1, 0, 0), _q2)) : gun.quaternion.clone().multiply(basisQ(_d.set(-.85, .25, .45), _e.set(0, 1, 0), _q2));
      this.curlK[0] = this.curlK[1] = 1 }
    else { const sw = Math.cos(ph * TAU) * .2 * gk * (1 + runK), rc = P.reach, pt = P.point, lt = P.loot;
      for (let i = 0; i < 2; i++) { const sg = i ? -1 : 1, s = i ? 'r' : 'l'; sh.setFromMatrixPosition(b['upperarm_' + s].matrixWorld).applyMatrix4(inv); const w = Math.sin(t * (1.1 + i * .3) + i) * .012;
        ht[i].set(sh.x + sg * .07, sh.y - .56 + Math.abs(sw) * .04, sh.z + .03 - sg * sw + w);
        if (rc > .01) ht[i].lerp(_a.set(sh.x - sg * .05, sh.y - .08 + Math.sin(t * 5 + i * 2) * .04 * rc, sh.z + .5), rc);
        if (lt > .01) ht[i].lerp(_a.set(sh.x - sg * .03, sh.y - .3 + Math.sin(t * 4 + i * 3) * .1, sh.z + .38 + Math.cos(t * 3 + i) * .06), lt);
        if (pt > .01 && !i) ht[i].lerp(_a.set(sh.x + .05, sh.y + .02, sh.z + .55), pt); hq[i] = null; this.curlK[i] = .25 + rc * .2 } }
    if (this.gun && P.point > .01) { sh.setFromMatrixPosition(b.upperarm_l.matrixWorld).applyMatrix4(inv); ht[0].lerp(_a.set(sh.x + .08, sh.y + .04, sh.z + .56).applyAxisAngle(UP, P.twist), P.point); hq[0] = null; this.curlK[0] = .2 }
    for (let i = 0; i < 2; i++) { const s = i ? 'r' : 'l', sg = i ? -1 : 1, A = this.arm[s]; sh.setFromMatrixPosition(b['upperarm_' + s].matrixWorld).applyMatrix4(inv); const cq = _q.copy(chestQ).multiply(b['clavicle_' + s].quaternion).clone();
      pole.set(sg * (gun ? (i ? .75 : .45) : .35), gun ? -.7 : -.15, gun ? -.3 : -1).applyAxisAngle(UP, P.twist); const ql = ik2(b['upperarm_' + s], b['lowerarm_' + s], sh, ht[i], pole, A.d1, A.d2, A.l1, A.l2, cq);
      const hb = b['hand_' + s]; if (hq[i]) hb.quaternion.copy(_q2.copy(ql).invert()).multiply(hq[i]).multiply(A.hq); else hb.quaternion.set(0, 0, 0, 1);
      const c = this.curlK[i]; if (c !== A.c0) { A.c0 = c; for (const f of A.fingers) for (let j = 0; j < 3; j++) if (f[j]) f[j].quaternion.setFromAxisAngle(A.curl, c * (j ? 1.1 : .75)) } }
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0 && gun) gun.userData.flash.visible = false } }
  muzzle() { const g = this.gun; g.updateMatrixWorld(true); return g.localToWorld(g.userData.muzzle.clone()) }
}

// ------------------------------------------------------------------ outfits (rigid kit on bones; model space: sole -.85, hip .05, shoulders .52, eyes .725, crown .86)
function cutGeo(g, fn) { g = g.index ? g.toNonIndexed() : g; const p = g.attributes.position, keep = []; for (let i = 0; i < p.count; i += 3) { const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3, z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3; if (!fn(x, y, z)) keep.push(i, i + 1, i + 2) }
  const o = new T.BufferGeometry(); for (const n of ['position', 'normal', 'uv']) { const s = g.attributes[n], a = new Float32Array(keep.length * s.itemSize); keep.forEach((vi, j) => { for (let k = 0; k < s.itemSize; k++) a[j * s.itemSize + k] = s.array[vi * s.itemSize + k] }); o.setAttribute(n, new T.BufferAttribute(a, s.itemSize)) } return o }
/* sphere with whole lat/long cells removed (clean-edged openings): drop(ix, iy) on a ws x hs grid, ix 0 at -X going through +Z (front = ws/4) */
function cutSph(r, ws, hs, drop) { return cutGeo(sph(r, ws, hs), (x, y, z) => { const th = Math.acos(clamp(y / Math.hypot(x, y, z), -1, 1)), ph = Math.atan2(z, -x); return drop(Math.floor(((ph < 0 ? ph + TAU : ph) / TAU) * ws), Math.floor(th / PI * hs)) }) }
function xf(g, p, r, sc) { _eu.set(r ? r[0] : 0, r ? r[1] : 0, r ? r[2] : 0); _q.setFromEuler(_eu); _m.compose(_a.set(p[0], p[1], p[2]), _q, _b.set(sc ? sc[0] : 1, sc ? sc[1] : 1, sc ? sc[2] : 1)); g = g.index ? g.toNonIndexed() : g; g.applyMatrix4(_m); return g }
const lblMat = (txt, fg, bg) => std('lbl' + txt, { color: 0xffffff, roughness: .8, map: texLabel(txt, fg, bg) });
const HC = [0, .74, .062]; // head centre (skull x +-.088 at the ears, z -.04..+.168 at the nose, chin .62, crown .85)
function vest(a, col, o) { o = o || {}; const K = new Kit(), ny = M.nylon(col), dk = M.nylon(o.trim || 0x15161a);
  K.add(ny, rbox(.33, .3, .06, .025), [0, .37, .158], [-.06, 0, 0]); K.add(ny, rbox(.33, .34, .05, .025), [0, .37, -.105], [.04, 0, 0]);
  for (const s of [-1, 1]) { K.add(ny, rbox(.055, .03, .24, .012), [s * .105, .535, .01]); K.add(ny, rbox(.03, .15, .2, .012), [s * .178, .3, .01]); K.add(dk, rbox(.06, .012, .03, .004), [s * .105, .5, .16]) }
  for (let i = 0; i < 3; i++) K.add(dk, rbox(.3, .008, .004, .002), [0, .29 + i * .05, .19 - i * .003]);
  a.attach('spine_03', K); const K2 = new Kit(), n = o.pouches == null ? 3 : o.pouches; for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * .085; K2.add(ny, rbox(.07, .115, .04, .012), [x, .245, .205]); K2.add(dk, rbox(.072, .03, .042, .008), [x, .29, .206]) }
  if (o.side) { K2.add(ny, rbox(.05, .1, .09, .015), [.19, .2, .0]); K2.add(ny, rbox(.045, .09, .08, .015), [-.19, .2, -.02]) } a.attach('spine_02', K2); a.armor = o.armor || .6 }
function belt(a, col, holster) { const K = new Kit(), m = M.nylon(col); K.add(m, tor(.155, .022, 6, 20), [0, .135, .005], [PI / 2, 0, 0], [1.06, .78, 1.6]); K.add(M.steel(), rbox(.045, .035, .012, .004), [0, .135, .128]);
  K.add(m, rbox(.05, .07, .04, .012), [.12, .125, .1]); K.add(m, rbox(.04, .09, .035, .012), [-.07, .12, .115]); a.attach('pelvis', K);
  if (holster) { const H = new Kit(); H.add(M.poly(), rbox(.05, .16, .085, .015), [-.19, -.02, .03], [.1, 0, 0]); H.add(M.gun(), rbox(.03, .07, .04, .008), [-.19, .08, .0], [.2, 0, 0]); H.add(m, rbox(.02, .035, .13, .006), [-.17, -.06, .03]); a.attach('thigh_r', H) } }
function pack(a, mat, roll) { const K = new Kit(); K.add(mat, rbox(.27, .36, .15, .05), [0, .36, -.21]); K.add(mat, rbox(.2, .16, .06, .025), [0, .3, -.3]); K.add(mat, rbox(.25, .06, .16, .025), [0, .545, -.2]);
  if (roll) K.add(roll, cyl(.058, .058, .34, 14), [0, .6, -.2], [0, 0, PI / 2]); const dk = M.nylon(0x15161a); for (const s of [-1, 1]) { K.add(dk, tube([[s * .1, .52, -.14], [s * .11, .56, 0], [s * .115, .5, .13], [s * .13, .3, .14], [s * .15, .22, -.1]], .013, 12, 5)); K.add(dk, rbox(.03, .02, .05, .005), [s * .09, .2, -.29]) } a.attach('spine_03', K) }
function knee(a, mat) { for (const s of ['l', 'r']) { const K = new Kit(), x = a.rest['calf_' + s].x, y = a.rest['calf_' + s].y; K.add(mat, sph(.052, 12, 8), [x, y - .01, .052], null, [1, 1.3, .55]); K.add(M.nylon(0x0c0c0e), tor(.058, .008, 5, 14), [x, y - .05, .012], [PI / 2, 0, 0], [1, 1.05, 1]); a.attach('calf_' + s, K) } }
const OUTFIT = {
  raider(a) { const m = a.mats, tint = pick([[.5, .42, .34], [.33, .36, .4], [.4, .44, .32], [.3, .27, .26], [.52, .3, .24]]), g = rnd(.55, .95); m.suit.color.setRGB(tint[0] * g, tint[1] * g, tint[2] * g); m.shoes.color.multiplyScalar(.35); if (a.hairMesh) a.hairMesh.visible = false;
    const knitC = pick([0x070708, 0x0b0c08, 0x100807, 0x080a0e]), K = new Kit(), kn = M.knit(knitC);
    K.add(kn, cutSph(.1, 24, 18, (ix, iy) => ix >= 3 && ix <= 8 && (iy === 8 || iy === 9)), [0, .732, .066], null, [.98, 1.38, 1.26]); K.add(kn, cyl(.062, .08, .1, 16, true), [0, .59, .03]);
    const gog = Math.random(), gy = gog < .45 ? 0 : .058, gz = gog < .45 ? 0 : -.012; if (gog < .8) { K.add(M.rubber(), rbox(.15, .054, .03, .016), [0, .728 + gy, .178 + gz], [gy ? -.3 : 0, 0, 0]); K.add(gog < .45 && Math.random() < .4 ? std('gogA', { color: 0x7a4208, roughness: .1, metalness: .6, envMapIntensity: 1.5 }) : M.lens(), rbox(.132, .038, .012, .006), [0, .728 + gy + (gy ? .005 : 0), .192 + gz], [gy ? -.3 : 0, 0, 0]); K.add(M.nylon(0x121210), tor(.1, .01, 5, 22), [0, .733 + gy * .7, .064], [PI / 2 + (gy ? .1 : 0), 0, 0], [1, 1.27, 1]) }
    a.attach('head', K);
    const B = new Kit(), plate = Math.random() < .25 ? M.hazard() : M.armor(), coat = M.nylon(pick([0x2f3328, 0x3a2f26, 0x26282e]));
    B.add(coat, sph(.1, 14, 10), [0, .595, -.1], [.3, 0, 0], [1.35, .6, .95]); B.add(M.plain(0x8a7a62, 1), tor(.112, .026, 6, 18, PI * 1.3), [0, .6, .0], [PI / 2 - .2, 0, PI * .85], [1, 1.1, 1]);
    B.add(plate, rbox(.23, .27, .014, .006), [0, .385, .2], [-.06, 0, rnd(-.04, .04)]); for (const [x, y] of [[-.09, .49], [.09, .49], [-.09, .28], [.09, .28]]) B.add(M.steel(), cyl(.009, .009, .01, 8), [x, y, .209 - (y - .385) * .06], [PI / 2, 0, 0]);
    const str = M.nylon(0x1a1a18); for (const s of [-1, 1]) { B.add(str, tube([[s * .09, .5, .2], [s * .12, .56, .04], [s * .11, .5, -.11]], .012, 8, 5)); B.add(str, tube([[s * .1, .28, .2], [s * .21, .27, .04], [s * .13, .28, -.11]], .012, 8, 5)) } a.attach('spine_03', B);
    const side = Math.random() < .5 ? 'l' : 'r', S = new Kit(), sx = a.rest['upperarm_' + side].x; S.add(M.tread(), cutGeo(sph(.085, 14, 10), (x, y) => y < -.01), [sx * 1.12, .535, .0], [0, 0, side === 'l' ? -.5 : .5], [1, .75, 1.15]); S.add(str, tor(.062, .008, 5, 12), [sx * 1.3, .44, 0], [PI / 2, 0, side === 'l' ? -.6 : .6]); a.attach('upperarm_' + side, S);
    const K2 = new Kit(), ny = M.nylon(pick([0x3a3d2c, 0x2b2b2b, 0x4a3c2a])); for (let i = 0; i < 3; i++) K2.add(ny, rbox(.068, .11, .038, .012), [(i - 1) * .082, .215, .208]); a.attach('spine_02', K2);
    if (Math.random() < .7) pack(a, M.nylon(pick([0x2f3328, 0x3a2f26, 0x4a4436])), Math.random() < .6 ? M.plain(pick([0x1c242c, 0x2a2a22, 0x30201a]), .95) : null);
    belt(a, 0x2a241c, false); knee(a, Math.random() < .5 ? M.poly() : M.tread()); a.armor = .75 },
  thrall(a) { const m = a.mats, g = rnd(.5, 1); const tint = pick([[1, 1, 1], [.7, .75, .9], [.9, .8, .7], [.55, .55, .6]]); m.suit.color.setRGB(tint[0] * g, tint[1] * g, tint[2] * g); m.skin.color.setRGB(.86, .9, .95);
    if (m.eyes) { m.eyes.emissive = new T.Color(.5, 2.4, 2.8); m.eyes.color.setRGB(.5, .9, 1); m.eyes.toneMapped = false }
    a.eyeGlow = [-1, 1].map(s => { const sp = new T.Sprite(new T.SpriteMaterial({ map: texSoft(), color: new T.Color(.35, 1.7, 2), blending: T.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, opacity: .7 })); sp.scale.setScalar(.07); sp.position.set(s * .031 - a.rest.head.x, .728 - a.rest.head.y, .14 - a.rest.head.z); a.b.head.add(sp); return sp });
    const K = new Kit(); let any = false; if (Math.random() < .55) { any = true; const c = M.knit(pick([0x6a2420, 0x2a3a4a, 0x55503a, 0x222226, 0x7a7468])); K.add(c, tor(.064, .03, 8, 20), [0, .6, .022], [PI / 2 - .12, 0, 0], [1, 1.1, 1]); K.add(c, rbox(.07, .24, .02, .01), [.04, .47, .135], [-.1, 0, .06]) }
    if (any) a.attach('spine_03', K); if (Math.random() < .35) { const H = new Kit(), c = M.knit(pick([0x7a2420, 0x2a3a4a, 0x3a3a2a, 0x222226])); H.add(c, sph(.092, 18, 10, 0, TAU, 0, PI * .5), [0, .785, .056], [-.14, 0, 0], [1, .95, 1.16]); H.add(c, tor(.088, .017, 6, 22), [0, .785, .056], [PI / 2 - .14, 0, 0], [1, 1.16, 1]); a.attach('head', H) } },
  police(a) { const m = a.mats; m.suit.map = texNavy(); m.suit.color.setRGB(1, 1, 1); m.suit.roughness = .85; m.suit.needsUpdate = true; m.shoes.color.multiplyScalar(.25);
    const K = new Kit(), nv = M.plain(0x080a12, .8), blk = std('peak', { color: 0x030304, roughness: .18, metalness: .2 }), cy = .8, cz = .058, t = -.1;
    K.add(M.checker(), cyl(.081, .079, .034, 28, true), [0, cy, cz], [t, 0, 0], [1, 1, 1.19]);
    K.add(nv, lathe([[.08, .016], [.094, .034], [.108, .052], [.106, .064], [.08, .072], [0, .075]], 28), [0, cy + .001, cz + .001], [t - .05, 0, 0], [1, 1, 1.19]);
    K.add(blk, cutGeo(xf(cyl(.128, .124, .005, 28), [0, 0, 0], null, [.86, 1, 1.1]), (x, y, z) => z < .083), [0, cy - .034, cz - .012], [t + .34, 0, 0]); K.add(blk, rbox(.15, .007, .01, .003), [0, cy - .016, cz + .096], [t, 0, 0]);
    K.add(M.alu(), prism([[-.013, .017], [.013, .017], [.015, .0], [0, -.02], [-.015, 0]], .005), [0, cy + .044, cz + .112], [t - .3, 0, 0]); if (a.hairMesh) { a.hairMesh.visible = false; K.add(M.plain(pick([0x0a0806, 0x1a120c, 0x2a2018, 0x3a3a3c]), 1), cutSph(.1, 24, 16, (ix, iy) => iy > 10 || (ix >= 3 && ix <= 8 && iy > 5)), [0, .75, .052], null, [.9, 1.02, .97]) } a.attach('head', K);
    vest(a, 0x0c0e15, { pouches: 4, side: true, armor: .55 }); const V2 = new Kit();
    V2.add(lblMat('POLICE', '#e6e6e6', '#0c0e15'), new T.PlaneGeometry(.15, .045), [0, .455, .1855], [-.06, 0, 0]); V2.add(lblMat('POLICE', '#e6e6e6', '#0c0e15'), new T.PlaneGeometry(.24, .07), [0, .455, -.1315], [-.04, PI, 0]);
    V2.add(M.alu(), prism([[-.017, .022], [.017, .022], [.019, 0], [0, -.026], [-.019, 0]], .005), [.095, .39, .19], [-.06, 0, 0]);
    V2.add(M.poly(), rbox(.04, .085, .028, .008), [-.1, .49, .185], [-.2, 0, 0]); V2.add(M.poly(), cyl(.004, .004, .09, 6), [-.115, .57, .175]); V2.add(M.rubber(), tube([[-.1, .45, .2], [-.15, .36, .19], [-.2, .26, .1], [-.19, .18, .04]], .005, 18, 5));
    V2.add(std('hivis', { color: 0xc9d1d8, roughness: .35, metalness: .6 }), rbox(.3, .014, .004, .002), [0, .3, .1935], [-.06, 0, 0]); a.attach('spine_03', V2);
    belt(a, 0x08080a, true); a.headK = 2.4 },
  army(a) { const m = a.mats; m.suit.map = texCamo(); m.suit.color.setRGB(1, 1, 1); m.suit.roughness = .95; m.suit.needsUpdate = true; m.shoes.color.setRGB(.55, .56, .55); if (a.hairMesh) a.hairMesh.visible = false;
    const K = new Kit(), cm = M.camo(), ol = M.nylon(0x4b5142);
    K.add(cm, sph(.113, 24, 14, 0, TAU, 0, PI * .5), [0, .775, .056], [-.05, 0, 0], [1, 1.0, 1.1]); K.add(cm, cutGeo(xf(cyl(.113, .116, .07, 24, true), [0, 0, 0], null, [1, 1, 1.1]), (x, y, z) => z > .05 && y < .012), [0, .742, .056], [-.05, 0, 0]);
    K.add(ol, tor(.115, .006, 5, 24), [0, .772, .056], [PI / 2 - .05, 0, 0], [1, 1.1, 1]); K.add(M.poly(), rbox(.04, .034, .016, .005), [0, .8, .176], [-.25, 0, 0]);
    for (const s of [-1, 1]) { K.add(M.poly(), rbox(.01, .026, .08, .004), [s * .114, .765, .05]); K.add(ol, tube([[s * .1, .735, .04], [s * .086, .67, .08], [s * .04, .627, .13], [0, .622, .14]], .0045, 10, 5)) }
    K.add(std('ballistic', { color: 0x101214, roughness: .08, metalness: .7, transparent: true, opacity: .8, envMapIntensity: 1.6 }), rbox(.13, .03, .01, .005), [0, .728, .162]); a.attach('head', K);
    const N = new Kit(); N.add(M.knit(0xb9bcb8), cyl(.06, .08, .1, 16, true), [0, .6, .03]); a.attach('neck_01', N);
    vest(a, 0x4b5142, { pouches: 3, side: true, armor: .5, trim: 0x33382c }); const V2 = new Kit(); V2.add(M.poly(), rbox(.05, .12, .04, .01), [.13, .46, -.14]); V2.add(M.poly(), cyl(.003, .002, .38, 5), [.13, .7, -.14], [.08, 0, 0]); a.attach('spine_03', V2);
    pack(a, cm, std('mat', { color: 0x3c4038, roughness: .95 })); belt(a, 0x4b5142, false); knee(a, M.plain(0x7d8286, .7)); a.headK = 1.6; a.kneel = true }
};

// ================================================================== squads: shared knowledge travels by shout/radio with a delay, never instantly
class Squad {
  constructor(faction) { this.faction = faction; this.m = []; this.pinners = null; this.recruited = false; this.calm = 0 }
  add(a) { if (!this.m.includes(a)) this.m.push(a); if (!this.leader) this.leader = a }
  remove(a) { const i = this.m.indexOf(a); if (i >= 0) this.m.splice(i, 1) }
  alive() { return this.m.filter(a => !a.dead && !a.gone) }
  lost(a, info) { const l = this.alive().filter(o => o !== a); if (this.leader === a) this.leader = l[0] || null; for (const o of l) { if (o.pos.distanceTo(a.pos) < 25) { later(rnd(.4, 1.2), () => { if (!o.dead) { SND.bark(o, 'cover'); if (o.cover && Math.random() < .5) o.tacT = 0 } }); if (info && info.from && hostile(o, info.from)) later(rnd(.5, 1), () => { if (!o.dead && !info.from.dead) o.know(info.from, info.from.pos, true) }) } } }
  share(from, e, pos) { for (const o of this.m) { if (o === from || o.dead) continue; const far = o.pos.distanceTo(from.pos); if (far > (from.voice && from.voice.radio || from.faction === 'machine' ? 90 : 32)) continue; const p = pos.clone(); later(rnd(.7, 1.5) + far * .02, () => { if (!o.dead && !e.dead) { const m = o.mem.get(e.id); if (!m || !m.vis) o.know(e, p, true) } }) } }
}
function sayOnce(key, text, gap) { if (!C.say) return; AI._said = AI._said || {}; if (AI._said[key] > NOW) return; if (AI._sayT > NOW) return; AI._said[key] = NOW + (gap || 12); AI._sayT = NOW + 2.2; C.say(text) }
const NAMES = { drone: 'Drone', quad: 'Patrol unit', enforcer: 'Enforcer', raider: 'Raider', thrall: 'Headcount' };
function bearing(from, to) { const a = angd(Math.atan2(to.x - from.x, to.z - from.z), Math.atan2(-Math.sin(C.player.yaw ? C.player.yaw() : 0), -Math.cos(C.player.yaw ? C.player.yaw() : 0))); const dy = to.y - from.y; if (dy > 2.5) return 'above us'; if (dy < -2.5) return 'below'; return Math.abs(a) < .6 ? 'front' : Math.abs(a) > 2.5 ? 'behind us' : a > 0 ? 'right side' : 'left side' }

// ================================================================== shooters: raiders, police, army.  patrol / loot / investigate / engage (cover, peek, flank, push, retreat) / search / follow / hold / pinned
const SHOOTER = {
  raider: { faction: 'raider', hp: 5, skill: .8, guns: ['pistol', 'pistol', 'shotgun', 'carbine'], walk: 1.45, move: 3.3, sprint: 4.6, sight: 30 },
  police: { faction: 'player', hp: 10, skill: 1, guns: ['pistol', 'pistol', 'carbine'], walk: 1.5, move: 3.5, sprint: 5, sight: 36, radio: true },
  army: { faction: 'player', hp: 12, skill: 1.3, guns: ['carbine'], walk: 1.5, move: 3.6, sprint: 5.2, sight: 42, radio: true }
};
class Shooter extends Human {
  constructor(kind, pos, o) { super(kind, pos, o); const D = SHOOTER[kind]; this.D = D; this.faction = D.faction; this.hp = this.maxHp = D.hp; this.skill = D.skill; this.sightR = D.sight; this.voice.radio = !!D.radio; if (o.voice) this.voice.f = o.voice;
    OUTFIT[kind](this); this.arm_(o.weapon || pick(D.guns)); this.role = o.role || 'rifle'; this.react = .6; this.tac = ''; this.tacT = 0; this.hideT = 0; this.peek = false; this.sT = 0; this.sDir = 1; this.lookT = 0; this.recruited = !!o.recruited; this.base = o.state || (this.route ? 'patrol' : o.loot ? 'loot' : 'idle'); this.set(this.base); this.waitT = 0; this.yawT = this.yaw }
  onSpot(e, m, viaHit) { this.react = rnd(.35, .75) / this.skill + (viaHit ? .25 : 0); if (this.state === 'pinned') return; const sq = this.squad, first = !sq || !(sq.callT > NOW); if (sq) { sq.callT = NOW + 5; sq.share(this, e, m.pos) }
    if (first) { SND.bark(this, Math.random() < .5 ? 'contact' : 'contact2'); this.W.point = 1; later(.9, () => this.W.point = 0) } if (this.faction === 'player' && this.recruited && first) sayOnce('c' + e.kind, `"${NAMES[e.kind] || 'Contact'}, ${bearing(PLY.pos, m.pos)}!"`, 9);
    if (this.state !== 'engage' && this.state !== 'pinned') { this.set('engage'); this.tacT = 0 } }
  onLost() { if (this.state === 'engage') { SND.bark(this, 'lost') } }
  enter(s) { this.path = null; this.dest = null; if (s !== 'engage') { this.cover = null; this.tac = '' } }
  face(y, rate, dt) { this.yaw += clamp(angd(this.yaw, y), -rate * dt, rate * dt) }
  scan(dt) { this.lookT -= dt; if (this.lookT <= 0) { this.lookT = rnd(1.2, 3.5); const h = this.head(), a = this.yaw + rnd(-1.2, 1.2); this.lookAt = Math.random() < .25 ? null : V(h.x + Math.sin(a) * 6, h.y + rnd(-1, .6), h.z + Math.cos(a) * 6) } }
  coverOK(m) { const c = this.cover; if (!c) return false; if (NOW < (c.chk || 0)) return true; c.chk = NOW + 1.2; const o = V(c.p.x, c.p.y + .75, c.p.z), d = V(m.pos.x, m.pos.y + 1.5, m.pos.z).sub(o), L = d.length(); if (L < 4) return false; d.multiplyScalar(1 / L); const h = rayWorld(o, d, Math.min(L, 2.6), false); return !!h }
  pickTac(m, d) { const w = this.w, since = NOW - m.t, ally = this.faction === 'player'; this.tacT = rnd(2.5, 4.5);
    if (this.hp < this.maxHp * .35 && !this.fled) { this.fled = true; const c = findCover(this, m.pos, { away: true, range: 24, steps: 16 }); if (c) { this.cover = c; this.tac = 'retreat'; this.tacT = 9; SND.bark(this, 'cover'); return } }
    if (!m.vis && since > (this.role === 'flank' ? 2.5 : 5.5) && (!ally || m.pos.distanceTo(PLY.pos) < 20)) { this.tac = 'push'; this.cover = null; this.tacT = 7; if (Math.random() < .5) SND.bark(this, this.role === 'flank' ? 'flank' : 'move'); return }
    if (this.cover && this.coverOK(m)) { this.tac = this.pos.distanceTo(this.cover.p) < 1.2 ? 'hold' : 'toCover'; return }
    const c = findCover(this, m.pos, { range: clamp(w.range * .35, 6, 15), side: this.role === 'flank' ? (this.id % 2 ? 2 : -2) : 0, near: ally && this.recruited ? PLY.pos : (this.state === 'holdpos' ? this.cmd : null), steps: this.role === 'flank' ? 16 : 11 });
    if (c) { this.cover = c; this.tac = 'toCover'; this.tacT = 9; if (this.role === 'flank' && Math.random() < .6) SND.bark(this, 'flank') } else { this.cover = null; this.tac = d > w.range * .7 && !ally ? 'push' : 'strafe' } }
  combat(dt, m, allowMove) { // aim + fire at m; returns nothing. sets pose
    const w = this.w, aim = this.aim, W = this.W, P = this.P, since = NOW - m.t, d = m.pos.distanceTo(this.pos); const from = this.head(); from.y -= .12; aim.track(this, from, m, dt, w); W.pitch = clamp(aim.pitch, -.9, .9);
    let can = this.canFire && m.vis && aim.off < .12 && NOW - m.since > this.react && d < w.range && P.aim > .8 && P.rl < .2;
    if (can && (this.fchk || 0) < NOW) { this.fchk = NOW + .25; const mz = this.muzzle(), dir = aim.dir(); const fa = AI.raycast(mz, dir, d, this); this.fblock = (fa && fa.agent.faction === this.faction && fa.agent !== m.e) || (this.faction === 'player' && m.e !== PLY && rayPlayer(mz, dir, d) >= 0) } if (this.fblock) can = false;
    const r = aim.trigger(dt, w, can || (aim.burst > 0 && since < 1.2 && this.canFire)); this.mag = aim.mag;
    if (r === 1) { fireShot(this, w, this.muzzle(), aim.dir()); this.kick = 1 } else if (r === -1) { W.rl = 1; SND.bark(this, 'reload'); later(w.reload * .85, () => this.W.rl = 0); if (this.tac === 'hold') { this.peek = false; this.hideT = w.reload } } }
  engage(dt) { const m = this.threat, W = this.W; if (!m) { this.set(this.faction === 'player' ? (this.recruited ? (this.cmd ? 'holdpos' : 'follow') : this.base) : 'search'); return }
    const d = m.pos.distanceTo(this.pos), since = NOW - m.t, ally = this.faction === 'player'; this.tacT -= dt; if (this.tacT <= 0 || (this.tac === 'hold' && !this.cover) || !this.tac) this.pickTac(m, d);
    if (ally && this.recruited && !this.cmd && this.pos.distanceTo(PLY.pos) > 22) { this.set('follow'); return }
    let crouch = 0, aimK = 1, faceAim = m.vis || since < 3; this.canFire = true; this.wish.set(0, 0, 0);
    switch (this.tac) {
      case 'toCover': if (this.goTo(this.cover.p, this.D.sprint, .3)) { this.tac = 'hold'; this.hideT = rnd(.5, 1.3); this.peek = false; this.tacT = rnd(7, 11) } else { aimK = d < 10 && m.vis ? .9 : .2; this.canFire = d < 10; faceAim = aimK > .5 } break;
      case 'hold': { this.hideT -= dt; const c = this.cover; if (this.peek) { if (this.hideT <= 0 || this.aim.rl > 0 || (NOW - this.lastHit < .5 && Math.random() < dt * 4)) { this.peek = false; this.hideT = rnd(.9, 2.2) } } else if (this.hideT <= 0 && this.aim.rl <= 0) { this.peek = true; this.hideT = rnd(1.8, 3.4) }
        this.goTo(this.peek && c.peek ? c.peek : c.p, 2.4, .16); crouch = this.peek ? 0 : 1; aimK = this.peek ? 1 : .12; this.canFire = this.peek; if (!this.coverOK(m)) { this.cover = null; this.tacT = 0 } break }
      case 'strafe': { this.sT -= dt; if (this.sT <= 0) { this.sT = rnd(.8, 1.9); this.sDir = pick([-1, 1, 0]) } const tx = m.pos.x - this.pos.x, tz = m.pos.z - this.pos.z, l = Math.hypot(tx, tz) || 1, want = clamp(this.w.range * .3, 5, 12), ap = d > want + 3 ? 1 : d < want - 2 ? -1 : 0;
        this.wish.set((-tz / l * this.sDir + tx / l * ap * .8) * 1.9, 0, (tx / l * this.sDir + tz / l * ap * .8) * 1.9); crouch = this.sDir === 0 && !ap ? .75 : 0; break }
      case 'push': if (this.goTo(m.pos, this.D.move, 1.8) && !m.vis) { m.spotted = false; m.aw = .5; this.searchAt = m.pos.clone(); this.set('search'); return } aimK = m.vis ? 1 : .7; if (m.vis && d < this.w.range * .5) { this.tacT = 0 } break;
      case 'retreat': { const arrived = this.goTo(this.cover.p, this.D.sprint, .3); this.canFire = arrived; crouch = arrived ? 1 : 0; aimK = arrived ? .5 : .1; faceAim = arrived; if (arrived && this.tacT < 1) { this.tac = 'hold'; this.hideT = 1; this.peek = false; this.tacT = 8 } break } }
    W.crouch = crouch; W.aim = aimK; this.combat(dt, m); const sp = this.wish.length();
    this.face(faceAim ? this.aim.yaw : (sp > .3 ? Math.atan2(this.wish.x, this.wish.z) : this.yaw), faceAim ? 7 : 9, dt); W.twist = faceAim ? clamp(angd(this.yaw, this.aim.yaw), -1, 1) : 0; W.lean = this.tac === 'hold' && this.peek && this.cover && this.cover.peek ? .5 * Math.sign(Math.sin(this.id * 7)) : 0;
    this.lookAt = m.vis ? null : null }
  brain(dt) { const W = this.W, s = this.state; this.canFire = false;
    if (s !== 'engage' && s !== 'pinned') { W.pitch = 0; W.twist = 0; W.lean = 0; if (this.threat) { this.set('engage'); this.tacT = 0; return } if (this.stim && NOW - this.stim.t < .4 && (s === 'idle' || s === 'patrol' || s === 'loot' || s === 'search') && this.stim.w >= 1.5 && !(this.faction === 'player' && this.recruited)) { this.invAt = this.stim.pos.clone(); this.set('investigate') } }
    switch (this.state) {
      case 'idle': this.wish.set(0, 0, 0); W.crouch = 0; W.aim = 0; W.loot = 0; this.scan(dt); if (this.faction === 'player' && !this.recruited && this.squad && this.squad.pinners && this.pos.distanceTo(PLY.pos) < 3.5) { recruit(this.squad); break } if (this.home && this.pos.distanceTo(this.home) > 2.5) this.goTo(this.home, this.D.walk, .6); break;
      case 'patrol': { W.crouch = 0; W.aim = 0; W.loot = 0; if (this.waitT > 0) { this.waitT -= dt; this.wish.set(0, 0, 0); this.scan(dt); this.face(this.yaw + Math.sin(NOW * .7 + this.id) * .5, .8, dt) } else if (this.goTo(this.route[this.ri % this.route.length], this.D.walk, .7)) { this.ri++; this.waitT = rnd(1, 3.5) } else { this.lookAt = null; if (this.moveYaw != null) this.face(this.moveYaw, 5, dt) } break }
      case 'loot': { const pts = this.o.loot, p = pts[this.ri % pts.length]; if (this.waitT > 0) { this.waitT -= dt; this.wish.set(0, 0, 0); W.crouch = .85; W.loot = 1; W.aim = 0; this.lookAt = null; if (this.waitT <= 0) { this.ri += 1 + Math.floor(Math.random() * 2); W.loot = 0; if (Math.random() < .3) SND.bark(this, 'taunt', .6) } }
        else { W.crouch = 0; W.loot = 0; W.aim = 0; if (this.goTo(p, this.D.walk, .8)) { this.waitT = rnd(3, 6.5); if (this.o.lootFace) this.yawT = Math.atan2(this.o.lootFace.x - this.pos.x, this.o.lootFace.z - this.pos.z) } else if (this.moveYaw != null) this.face(this.moveYaw, 5, dt) } if (this.waitT > 0 && this.o.lootFace) this.face(this.yawT, 4, dt); break }
      case 'investigate': { W.crouch = 0; W.aim = .55; W.loot = 0; if (this.st < .5) { this.wish.set(0, 0, 0); this.face(Math.atan2(this.invAt.x - this.pos.x, this.invAt.z - this.pos.z), 5, dt); this.lookAt = this.invAt } else if (this.goTo(this.invAt, this.D.move * .65, 1.6) || this.st > 14) { this.searchAt = this.invAt; this.set('search') } else if (this.moveYaw != null) this.face(this.moveYaw, 5, dt); if (this.stim && this.stim.t > NOW - .3 && this.st > 1) this.invAt.copy(this.stim.pos); break }
      case 'search': { W.crouch = 0; W.aim = .6; W.loot = 0; if (!this.sPts) { const fl = Nav.flood(this.searchAt || this.pos, 8, 120); this.sPts = []; for (let i = 0; i < 3 && fl.length; i++) { const c = pick(fl); this.sPts.push(V(c[0] + .5, c[1], c[2] + .5)) } this.si = 0 }
        if (this.waitT > 0) { this.waitT -= dt; this.wish.set(0, 0, 0); this.face(this.yaw + 1, 1.6, dt); this.scan(dt) } else if (this.si >= this.sPts.length || this.st > 22) { this.sPts = null; SND.bark(this, 'clear', .7); this.set(this.faction === 'player' && this.recruited ? 'follow' : this.base); return } else if (this.goTo(this.sPts[this.si], this.D.move * .6, .8)) { this.si++; this.waitT = rnd(1.5, 2.6) } else if (this.moveYaw != null) this.face(this.moveYaw, 5, dt); break }
      case 'engage': this.engage(dt); break;
      case 'follow': { W.loot = 0; W.crouch = 0; W.aim = 0; const k = this.squad ? this.squad.m.indexOf(this) : 0, py = C.player.yaw ? C.player.yaw() : 0, ox = (k % 2 ? 1 : -1) * (1.4 + (k >> 1) * 1.1), oz = 2.2 + (k >> 1) * 1.3, sx = PLY.pos.x + Math.cos(py) * ox + Math.sin(py) * oz, sz = PLY.pos.z - Math.sin(py) * ox + Math.cos(py) * oz;
        const slot = _f.set(sx, PLY.pos.y, sz), d = Math.hypot(PLY.pos.x - this.pos.x, PLY.pos.z - this.pos.z), ds = Math.hypot(sx - this.pos.x, sz - this.pos.z), dy = Math.abs(PLY.pos.y - this.pos.y);
        if (d > 3.4 || dy > 1.2) this.going = true; else if (ds < .9 || d < 2) this.going = false;
        if (this.going) { const sp = d > 9 ? this.D.sprint : d > 5 ? this.D.move : this.D.walk * 1.3; const f = d > 5 || dy > 1.2 ? Nav.flowDir('ply', PLY.pos, this.pos) : null; if (f) { this.wish.set(f.x * sp, 0, f.z * sp); this.moveYaw = Math.atan2(f.x, f.z) } else this.goTo(slot.clone(), sp, .6); if (this.moveYaw != null) this.face(this.moveYaw, 6, dt); this.lookAt = null }
        else { this.wish.set(0, 0, 0); this.face(py + PI + Math.sin(NOW * .4 + this.id) * .9, 1.5, dt); this.scan(dt) } break }
      case 'holdpos': { W.loot = 0; W.aim = .3; if (this.goTo(this.cmd, this.D.move, .6)) { W.crouch = .8; this.scan(dt) } else { W.crouch = 0; if (this.moveYaw != null) this.face(this.moveYaw, 6, dt) } if (this.pos.distanceTo(PLY.pos) > 30) { this.cmd = null; this.set('follow') } break }
      case 'pinned': { const sq = this.squad, pin = sq && sq.pinners ? sq.pinners.filter(p => !p.dead && !p.gone) : []; this.wish.set(0, 0, 0);
        if (!pin.length && this.st > 1) { const helped = sq.pinners.some(p => p.dmgPlayer > 0) || this.pos.distanceTo(PLY.pos) < 12; if (helped) recruit(sq); else { this.base = 'idle'; this.set('idle') } return }
        const th = this.threat || (pin[0] ? { pos: pin[0].pos, e: pin[0], vis: false, vel: pin[0].vel, t: NOW, since: 0 } : null); this.hideT -= dt; const up = this.hideT < .9 && this.hideT > 0;
        if (this.hideT <= 0) this.hideT = rnd(2.6, 5.5); W.crouch = up ? .55 : 1; W.bow = up ? 0 : .7; W.aim = up ? 1 : .1; W.loot = 0;
        if (th) { const yw = Math.atan2(th.pos.x - this.pos.x, th.pos.z - this.pos.z); this.face(yw, 5, dt); if (up) { this.aim.yaw = yw + Math.sin(NOW * 9) * .12; this.aim.pitch = .05; W.pitch = .05; this.aim.cd -= dt; if (this.aim.cd <= 0 && this.P.aim > .8) { this.aim.cd = rnd(.22, .4); fireShot(this, Object.assign({}, this.w, { spread: .16 }), this.muzzle(), this.aim.dir()); this.kick = 1 } } }
        this.helpT = (this.helpT || rnd(1, 4)) - dt; if (this.helpT <= 0) { this.helpT = rnd(5, 9); SND.bark(this, 'help'); if (this.pos.distanceTo(PLY.pos) < 22) sayOnce('pinned', this.kind === 'army' ? '"Friendly! We\'re pinned down, over here!"' : '"Officer needs help! Over here!"', 14) } break } } }
  update(dt) { if (this.dead) { this.deadTick(dt); return } this.st += dt; this.senseT -= dt; if (this.senseT <= 0) { this.senseT = this.senseDt; this.sense() }
    if (this.stag > 0) { this.stag -= dt; this.wish.set(0, 0, 0) } else this.brain(dt); this.separate(dt); moveGround(this, dt); this.animate(dt) }
}
function recruit(sq) { if (sq.recruited) return; sq.recruited = true; const l = sq.alive(); l.forEach((a, i) => { a.recruited = true; a.cmd = null; a.W.bow = 0; a.set('follow'); later(.3 + i * .5, () => SND.bark(a, i ? 'ack' : 'join')) }); if (l.length) { sayOnce('join', l[0].kind === 'army' ? '"Good timing. We move with you."' : '"You just saved our skins. We\'re with you."', 1); if (C.onEvent) C.onEvent('recruit', sq) } }
AI.recruit = recruit;
AI.allies = () => AI.agents.filter(a => !a.dead && a.faction === 'player' && a.recruited);
/* look + key: hostile under the crosshair = focus fire; an ally or your own feet = regroup; anywhere else = move there and hold */
AI.command = function (eye, dir) { const al = AI.allies(); if (!al.length) return null; const h = AI.raycast(eye, dir, 70); const w = rayWorld(eye, dir.clone(), 45, false);
  if (h && (!w || h.t < w.t)) { if (hostile(al[0], h.agent) || h.agent.kind === 'thrall') { al.forEach((a, i) => { a.focus = h.agent; if (h.agent.kind === 'thrall') { h.agent.prey = h.agent.prey || PLY; h.agent.aggro = 1 } a.know(h.agent, h.agent.pos, true); later(.2 + i * .3, () => SND.bark(a, 'ack')) }); sayOnce('cmdF', '"On it."', 3); return 'focus' }
    if (h.agent.faction === 'player') { al.forEach(a => { a.cmd = null; a.focus = null; if (a.state !== 'engage') a.set('follow') }); SND.bark(al[0], 'ack'); sayOnce('cmdR', '"Forming up."', 3); return 'regroup' } }
  if (dir.y < -.8 || !w) { al.forEach(a => { a.cmd = null; if (a.state !== 'engage') a.set('follow') }); SND.bark(al[0], 'ack'); sayOnce('cmdR', '"Forming up."', 3); return 'regroup' }
  const p = V(eye.x + dir.x * (w.t - .4), eye.y + dir.y * (w.t - .4), eye.z + dir.z * (w.t - .4)); p.y = groundY(p.x, p.z, p.y + .5); const c = Nav.cell(p); if (!c) return null; const fl = Nav.flood(V(c[0] + .5, c[1], c[2] + .5), 2, 12);
  al.forEach((a, i) => { const q = fl[Math.min(fl.length - 1, i * 2)]; a.cmd = V(q[0] + .5, q[1], q[2] + .5); a.cover = null; if (a.state !== 'engage') a.set('holdpos'); else a.tacT = 0; a.W.point = 0; later(.15 + i * .3, () => SND.bark(a, 'move')) }); sayOnce('cmdM', '"Moving."', 3); return 'move' };

// ================================================================== thralls ("Headcount"): a crowd that drifts, stares and surrounds; it only attacks a target a drone has marked
// rubberbanding (user request): chasers sprint hard toward their target until about 20 m away, then drop to their normal pace
const RUBBER_NEAR = 20, RUBBER_FAST = 7.6; function rubber(d, base) { return base + (RUBBER_FAST - base) * clamp((d - RUBBER_NEAR) / 6, 0, 1) }
class Thrall extends Human {
  constructor(pos, o) { super('thrall', pos, o); this.faction = 'neutral'; this.hp = this.maxHp = 3; this.gaitT = rnd(1.2, 1.5); OUTFIT.thrall(this); this.tilt = rnd(-.22, .22); this.aggro = 0; this.prey = null; this.anchor = (o.anchor || pos).clone(); this.set('drift'); this.waitT = rnd(0, 4); this.seesP = false; this.atk = 0; this.spd = rnd(.5, .75); this.voice.f = rnd(70, 110); this.ringA = rnd(0, TAU); this.headK = 2.2 }
  sense() { const h = this.head(), d = h.distanceTo(PLY.head()); this.pd = d; this.seesP = !PLY.dead && d < 12 && los(h, PLY.head()); let prey = null, bd = 34;
    for (const e of ents()) { if (!(e.markT > NOW) || e.dead) continue; const dd = e.markPos.distanceTo(this.pos); if (dd < bd) { bd = dd; prey = e } }
    if (prey) { if (!this.prey) { later(rnd(0, .8), () => { if (!this.dead) SND.bark(this, 'taunt', .5) }) } this.prey = prey; this.calm = NOW + 3 } else if (this.prey && NOW > this.calm) this.prey = null }
  update(dt) { if (this.dead) { this.deadTick(dt); return } this.st += dt; this.senseT -= dt; if (this.senseT <= 0) { this.senseT = .35 + Math.random() * .1; this.sense() } const W = this.W; this.wish.set(0, 0, 0);
    this.aggro = damp(this.aggro, this.prey ? 1 : 0, 3, dt); if (this.eyeGlow) { const k = .07 + this.aggro * .06 + Math.sin(NOW * 9 + this.id) * .012 * this.aggro; this.eyeGlow[0].scale.setScalar(k); this.eyeGlow[1].scale.setScalar(k) }
    if (this.stag > 0) this.stag -= dt; else if (this.prey) { const e = this.prey, vis = this.pos.distanceTo(e.pos) < 14 && los(this.head(), e.head()), tp = vis ? e.pos : e.markPos, d = Math.hypot(tp.x - this.pos.x, tp.z - this.pos.z); this.gaitT = .8; W.reach = d < 5 ? 1 : .35; W.bow = .25; this.lookAt = vis ? e.head() : null;
      if (d > 1.0) { const f = d > 2.2 ? Nav.flowDir(e.isPlayer ? 'ply' : 'e' + e.id, tp, this.pos) : null, sp = rubber(d, 2.5 + (this.id % 5) * .12); this.gaitT = sp > 4 ? .5 : .8; if (f) this.wish.set(f.x * sp, 0, f.z * sp); else this.wish.set((tp.x - this.pos.x) / d * sp, 0, (tp.z - this.pos.z) / d * sp) }
      this.yaw += clamp(angd(this.yaw, Math.atan2(tp.x - this.pos.x, tp.z - this.pos.z)), -5 * dt, 5 * dt); this.atk -= dt;
      if (vis && d < 1.25 && Math.abs(e.pos.y - this.pos.y) < 1.5 && this.atk <= 0) { this.atk = 1.15; this.flv.x -= 6; SND.thud(this.pos, .35); if (e.isPlayer) C.player.hurt(7, WHY.thrall, this.pos); else e.damage(.7, { from: this, dir: V(Math.sin(this.yaw), 0, Math.cos(this.yaw)) }) } }
    else { this.gaitT = 1.35; W.reach = 0; W.bow = 0;
      if (this.seesP) { this.lookAt = PLY.head(); const dx = PLY.pos.x - this.pos.x, dz = PLY.pos.z - this.pos.z, d = Math.hypot(dx, dz) || 1; this.yaw += clamp(angd(this.yaw, Math.atan2(dx, dz)), -.9 * dt, .9 * dt);
        if (d > 2.7) { const rx = PLY.pos.x + Math.cos(this.ringA) * 2.2 - this.pos.x, rz = PLY.pos.z + Math.sin(this.ringA) * 2.2 - this.pos.z, rl = Math.hypot(rx, rz) || 1; this.wish.set(rx / rl * this.spd, 0, rz / rl * this.spd) } else if (d < 1.5) this.wish.set(-dx / d * .4, 0, -dz / d * .4);
        this.murT = (this.murT || rnd(2, 9)) - dt; if (this.murT <= 0) { this.murT = rnd(5, 12); SND.bark(this, 'murmur') } }
      else { this.lookAt = null; if (this.waitT > 0) { this.waitT -= dt } else { if (!this.dp || this.goTo(this.dp, this.spd, .7) || this.st > 14) { this.st = 0; if (this.route && this.ri < this.route.length) { this.anchor.copy(this.route[this.ri++]) } const fl = Nav.flood(this.anchor, 5, 60); if (fl.length) { const c = pick(fl); this.dp = V(c[0] + .5, c[1], c[2] + .5) } this.waitT = this.route && this.ri < this.route.length ? 0 : rnd(1, 7) } else if (this.moveYaw != null) this.yaw += clamp(angd(this.yaw, this.moveYaw), -2.5 * dt, 2.5 * dt) } } }
    this.separate(dt); moveGround(this, dt);
    if (!PLY.dead && C.player.push) { const dx = PLY.pos.x - this.pos.x, dz = PLY.pos.z - this.pos.z, dd = dx * dx + dz * dz; if (dd < .42 && dd > 1e-4 && Math.abs(PLY.pos.y - this.pos.y) < 1.2) { const d = Math.sqrt(dd); C.player.push(dx / d * (.65 - d) * 4 * dt, dz / d * (.65 - d) * 4 * dt) } }
    this.animate(dt) }
}

// ================================================================== machines
function netAlert(from, e, pos) { SND.chirp(from.center(), 'uplink'); for (const o of AI.agents) { if (o === from || o.dead || o.faction !== 'machine' || o.off > 0) continue; const far = o.pos.distanceTo(from.pos); if (far > 75) continue; const p = pos.clone(); later(rnd(1.4, 2.4) + far * .01, () => { if (!o.dead && !e.dead) { const m = o.mem.get(e.id); if (!m || !m.vis) o.know(e, p, true) } }) } }
const SPOTS = [];
/* HUNTER DRONE.  Reference: enterprise quadcopters (~0.8-0.9 m diagonal wheelbase, folding carbon arms, 21 in two-blade props, top battery bay, under-slung
   3-axis gimbal with camera + spotlight, twin skids), with the saucer dome and single red eye of the trailer / comic. Perception is the red search cone itself. */
function droneModel(d) {
  const B = d.B = new T.Group(); d.G.add(B); const K = new Kit(), sh = M.shell(), cb = M.carbon(), s2 = M.shell2();
  K.add(sh, rbox(.34, .085, .46, .035), [0, 0, 0]); K.add(sh, sph(.2, 24, 12, 0, TAU, 0, PI * .5), [0, .03, .0], null, [1, .5, 1.22]); K.add(s2, rbox(.17, .05, .2, .02), [0, .1, -.08]); K.add(cb, rbox(.3, .012, .42, .005), [0, -.046, 0]);
  K.add(cb, rbox(.22, .055, .07, .022), [0, -.005, .235]); for (const s of [-1, 1]) { K.add(M.lens(), cyl(.016, .016, .012, 14), [s * .065, -.005, .272], [PI / 2, 0, 0]); K.add(s2, rbox(.012, .05, .3, .004), [s * .172, .0, 0]) } K.add(M.lens(), rbox(.05, .018, .01, .003), [0, -.005, .271]);
  for (let i = 0; i < 5; i++) K.add(cb, rbox(.1, .004, .012, .001), [0, .128, -.14 + i * .028]);
  const mp = d.mp = [[.37, .37], [-.37, .37], [-.37, -.37], [.37, -.37]];
  mp.forEach(([x, z], i) => { const a = Math.atan2(x, z); K.add(cb, tube([[x * .34, .01, z * .42], [x * .7, .04, z * .72], [x, .045, z]], .017, 8, 8)); K.add(s2, cyl(.044, .048, .055, 16), [x, .075, z]); K.add(cb, cyl(.05, .03, .03, 16), [x, .035, z]); K.add(M.alu(), cyl(.012, .012, .03, 8), [x, .112, z]);
    K.add(cb, tor(.275, .008, 5, 14, PI * .55), [x, .1, z], [PI / 2, 0, PI / 2 - a - PI * .275]); K.add(i < 2 ? M.red() : M.white(), rbox(.03, .008, .012, .003), [x * 1.0, .04, z * 1.0 + (z > 0 ? .05 : -.05)]) });
  for (const s of [-1, 1]) { K.add(cb, tube([[s * .11, -.04, .12], [s * .17, -.16, .15], [s * .18, -.2, .13], [s * .18, -.2, -.13], [s * .17, -.16, -.15], [s * .11, -.04, -.12]], .008, 20, 6)); K.add(M.rubber(), cyl(.013, .013, .08, 8), [s * .18, -.2, .1], [PI / 2, 0, 0]); K.add(M.rubber(), cyl(.013, .013, .08, 8), [s * .18, -.2, -.1], [PI / 2, 0, 0]); K.add(cb, cyl(.004, .003, .14, 5), [s * .07, .16, -.2], [-.3, 0, s * .2]) }
  K.add(cb, rbox(.05, .045, .15, .012), [-.1, -.075, .14]); K.add(M.gun(), cyl(.009, .009, .1, 8), [-.1, -.078, .255], [PI / 2, 0, 0]); K.add(M.gun(), cyl(.013, .013, .03, 8), [-.1, -.078, .3], [PI / 2, 0, 0]);
  K.add(lblMat(String(10 + Math.floor(Math.random() * 89)), '#9aa0a8', '#23272e'), new T.PlaneGeometry(.09, .04), [0, .131, .1], [-PI / 2, 0, 0]); K.build(B);
  d.rot = mp.map(([x, z], i) => { const g = new T.Group(); g.position.set(x, .128, z); const k = new Kit(); for (const s of [0, PI]) { k.add(cb, prism([[0, -.016], [.12, -.022], [.262, -.01], [.266, .004], [.12, .02], [0, .012]], .004), [0, 0, 0], [-PI / 2 + .12, s, 0]) } k.build(g, false);
    const disc = new T.Mesh(new T.CircleGeometry(.266, 24), new T.MeshBasicMaterial({ color: 0x0a0b0e, transparent: true, opacity: .22, depthWrite: false, side: T.DoubleSide })); disc.rotation.x = -PI / 2; g.add(disc); g.userData.disc = disc; g.userData.blades = g.children[0]; B.add(g); return g });
  const gm = d.gim = new T.Group(); gm.position.set(.02, -.09, .1); gm.rotation.order = 'YXZ'; B.add(gm); const k2 = new Kit(); k2.add(s2, cyl(.02, .02, .04, 10), [0, .03, 0]); k2.add(sh, sph(.068, 18, 14), [0, -.03, 0]); k2.add(cb, tor(.04, .009, 6, 18), [0, -.03, .052]); k2.add(M.lens(), cyl(.016, .016, .02, 12), [.05, -.03, .045], [PI / 2, 0, 0]);
  k2.build(gm); d.eyeM = new T.MeshBasicMaterial({ color: new T.Color(4, .3, .4), toneMapped: false }); const eye = new T.Mesh(sph(.036, 14, 10), d.eyeM); eye.position.set(0, -.03, .045); gm.add(eye);
  d.halo = new T.Sprite(new T.SpriteMaterial({ map: texSoft(), color: new T.Color(2.2, .15, .2), blending: T.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false })); d.halo.scale.setScalar(.5); d.halo.position.set(0, -.03, .06); gm.add(d.halo);
  const cg = new T.ConeGeometry(Math.tan(.27) * 14, 14, 32, 1, true); cg.translate(0, -7, 0); cg.rotateX(-PI / 2); d.cone = new T.Mesh(cg, beamMat()); d.cone.position.set(0, -.03, .05); d.cone.frustumCulled = false; gm.add(d.cone);
  d.spot = new T.Mesh(new T.CircleGeometry(1, 28), new T.MeshBasicMaterial({ map: texSoft(), color: new T.Color(1.6, .12, .16), blending: T.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4 })); d.spot.visible = false; d.spot.frustumCulled = false; C.scene.add(d.spot);
  d.muz = V(-.1, -.078, .32) }
class Drone extends Agent {
  constructor(pos, o) { super('drone', pos, o); this.faction = 'machine'; this.hp = this.maxHp = 4; this.fly = true; this.r = .5; this.h = .4; this.boundR = .7; this.sightR = 21; this.fovCos = Math.cos(.3); this.nearR = 2.6; this.skill = 1.4; this.hearK = .55; this.forget = 16;
    this.alt = o.alt || 2.5; this.w = WEAPONS.dronegun; this.aim = new Aim(2.8, .028); this.aim.mag = this.w.mag; this.gy = this.yaw; this.gp = -.5; this.thrust = .4; this.bpf = rnd(150, 178); this.spin = rnd(0, 6); this.orb = rnd(0, TAU); this.orbD = pick([-1, 1]); this.orbT = 0; this.lockT = 0; this.acc = V(); this.tilt = V(); droneModel(this); this.set('patrol'); this.waitT = 0; this.ph = rnd(0, 9); this.beamD = 12 }
  head() { return this.gim.getWorldPosition(V()) }
  center() { return this.pos.clone() }
  lookDir() { const c = Math.cos(this.gp); return _d.set(Math.sin(this.gy) * c, Math.sin(this.gp), Math.cos(this.gy) * c) }
  parts() { const ps = this._ps || (this._ps = [{ n: 'body', c: V(), r: .36 }, { n: 'eye', c: V(), r: .1 }]); ps[0].c.copy(this.pos); this.gim.getWorldPosition(ps[1].c); return ps }
  partMult(p) { return p === 'eye' ? 2 : 1 }
  onSpot(e, m, viaHit) { if (this.state !== 'lock') { this.set('lock'); this.lockT = 0; this.netT = 2; this.markT = 1; SND.chirp(this.pos, 'lock') } }
  onHit(n, info) { sparks(info.point || this.pos, 5, 0xffb060); if (info.dir) this.vel.addScaledVector(info.dir, 2.2) }
  onDie(info) { this.crashT = 0; this.om = V(rnd(-6, 6), rnd(-3, 3), rnd(-6, 6)); if (info.dir) this.vel.addScaledVector(info.dir, 3); this.vel.y += 1.2; this.cone.visible = false; this.spot.visible = false; sparks(this.pos, 14, 0xff8040); SND.crash(this.pos, .7); this.rotDead = this.rot.map(() => rnd(.2, 1)); this.wreck = 28 }
  /* fly toward a ground-referenced goal: straight when the way is clear, else along a walkable path, holding height under the ceiling */
  flyTo(goal, speed, dt, alt) { const p = this.pos; alt = alt == null ? this.alt : alt; let tx = goal.x, tz = goal.z, ty = goal.y;
    const direct = Math.hypot(tx - p.x, tz - p.z) < 3 || ((this.dchk || 0) > NOW ? this.dok : (this.dchk = NOW + .5, this.dok = los(p, _a.set(tx, ty + Math.min(alt, 1.8), tz).clone())));
    if (!direct) { if (!this.dest || this.dest.distanceToSquared(goal) > 4 || !this.path || NOW > this.repathT) { this.dest = (this.dest || V()).copy(goal); this.repathT = NOW + 3; Nav.request(this, goal, pa => { this.path = pa && pa.length ? pa : null; this.pi = 0 }) }
      const pa = this.path; if (pa) { while (this.pi < pa.length - 1 && Math.hypot(pa[this.pi].x - p.x, pa[this.pi].z - p.z) < 1.3) this.pi++; const w = pa[Math.min(this.pi, pa.length - 1)]; tx = w.x; tz = w.z; ty = w.y } }
    const fy = groundY(p.x, p.z, p.y), cy = ceilY(p.x, Math.max(fy, Math.floor(p.y)) + .01, p.z, 9), wantY = Math.min(Math.max(fy, ty - .5) + alt, cy - .75);
    const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz), sp = Math.min(speed, d * 1.6); _a.set(d > .05 ? dx / d * sp : 0, clamp((wantY - p.y) * 2.5, -3, 3), d > .05 ? dz / d * sp : 0); this.steer(_a, dt); return d }
  steer(want, dt) { const p = this.pos, v = this.vel, sp = v.length();
    if (sp > .4) { _b.copy(v).multiplyScalar(1 / sp); const h = rayWorld(p, _b.clone(), .9 + sp * .35, false); if (h) { want.x += h.n[0] * 5; want.y += h.n[1] * 3; want.z += h.n[2] * 5; want.multiplyScalar(.6) } }
    for (const o of AI.agents) { if (o === this || !o.fly || o.dead) continue; const dx = p.x - o.pos.x, dy = p.y - o.pos.y, dz = p.z - o.pos.z, dd = dx * dx + dy * dy + dz * dz; if (dd < 2.6 && dd > 1e-4) { const k = (2.6 - dd) * 1.5 / Math.sqrt(dd); want.x += dx * k; want.y += dy * k * .5; want.z += dz * k } }
    _c.copy(want).sub(v); const al = _c.length(), mx = 11 * dt; if (al > mx) _c.multiplyScalar(mx / al); this.acc.copy(_c).multiplyScalar(1 / Math.max(dt, 1e-3)); v.add(_c);
    const nx = p.x + v.x * dt, ny = p.y + v.y * dt, nz = p.z + v.z * dt, r = .34; let hit = false;
    if (solid(Math.floor(nx + Math.sign(v.x) * r), Math.floor(p.y), Math.floor(p.z))) { v.x *= -.3; hit = true } else p.x = nx;
    if (solid(Math.floor(p.x), Math.floor(p.y), Math.floor(nz + Math.sign(v.z) * r))) { v.z *= -.3; hit = true } else p.z = nz;
    if (solid(Math.floor(p.x), Math.floor(ny + (v.y > 0 ? .25 : -.25)), Math.floor(p.z))) { v.y *= -.3; hit = true } else p.y = ny; this.thrust = damp(this.thrust, clamp(.34 + this.acc.length() / 16 + Math.max(0, v.y) * .12 + sp * .02, 0, 1), 6, dt); return hit }
  gimbalTo(y, p, rate, dt) { this.gy += clamp(angd(this.gy, y), -rate * dt, rate * dt); this.gp += clamp(p - this.gp, -rate * dt, rate * dt) }
  brain(dt) { const m = this.threat, t = NOW + this.ph; let hy = null;
    if (this.state === 'lock' && !m) this.set('patrol'); if (this.state !== 'lock' && this.state !== 'hunt' && m) { this.set(m.vis ? 'lock' : 'hunt') }
    switch (this.state) {
      case 'patrol': { if (this.stim && NOW - this.stim.t < .4 && this.stim.w >= 1.5) { this.invAt = this.stim.pos.clone(); this.set('inspect'); break }
        const rt = this.route; if (this.waitT > 0) { this.waitT -= dt; this.flyTo(this.pos, 0, dt); this.gimbalTo(this.yaw + Math.sin(t * .8) * 1.5, -.55 + Math.sin(t * .5) * .2, 1.6, dt) }
        else if (rt && rt.length) { if (this.flyTo(rt[this.ri % rt.length], 3.2, dt) < 1.6) { this.ri++; this.waitT = Math.random() < .5 ? rnd(1.5, 3.5) : 0 } hy = Math.atan2(this.vel.x, this.vel.z); this.gimbalTo(this.yaw + Math.sin(t * .9) * .85, -.5 + Math.sin(t * .6) * .16, 1.5, dt) }
        else { if (this.flyTo(this.home, 2.5, dt) < 2) this.waitT = 3; this.gimbalTo(this.yaw + Math.sin(t * .8) * 1.2, -.5, 1.5, dt) } break }
      case 'inspect': { const d = this.flyTo(this.invAt, 4, dt); const e = this.head(); this.gimbalTo(Math.atan2(this.invAt.x - e.x, this.invAt.z - e.z) + Math.sin(t * 1.6) * .35, Math.atan2(this.invAt.y + .8 - e.y, Math.hypot(this.invAt.x - e.x, this.invAt.z - e.z)) + Math.sin(t * 1.1) * .15, 2.2, dt); hy = this.gy;
        if (this.stim && this.stim.t > NOW - .3 && this.st > 1) this.invAt.copy(this.stim.pos); if ((d < 5 && this.st > 4) || this.st > 14) this.set('patrol'); break }
      case 'lock': { const e = m.e, since = NOW - m.t, from = this.head(); if (!m.vis && since > 1.6) { this.set('hunt'); break }
        const tp = _e.copy(m.pos); tp.y += e.isPlayer ? 1.2 : (e.h || 1.6) * .6; this.gimbalTo(Math.atan2(tp.x - from.x, tp.z - from.z), Math.atan2(tp.y - from.y, Math.hypot(tp.x - from.x, tp.z - from.z)), 3.2, dt); hy = this.gy;
        if (m.vis) { this.lockT += dt; this.markT -= dt; this.netT -= dt; if (this.markT <= 0) { if (!(e.markT > NOW)) SND.chirp(this.pos, 'mark'); AI.mark(e, 9, this); this.markT = .5 } if (this.netT <= 0) { this.netT = 9; netAlert(this, e, m.pos) } }
        this.orbT -= dt; if (this.orbT <= 0) { this.orbT = rnd(2.5, 5.5); this.orbD = pick([-1, 1]); this.orbR = rnd(6, 9.5) } this.orb += this.orbD * dt * .55;
        const g = V(m.pos.x + Math.cos(this.orb) * this.orbR, m.pos.y, m.pos.z + Math.sin(this.orb) * this.orbR); const gc = Nav.cell(g); if (!gc || Math.abs(gc[1] - m.pos.y) > 2.5 || !los(tp.clone(), _a.set(g.x, m.pos.y + 2, g.z).clone())) { this.orbD = -this.orbD; this.orb += this.orbD * .4; this.orbR = Math.max(3.5, this.orbR - 1); g.copy(m.pos) }
        this.flyTo(g.clone(), 5.5, dt, clamp(this.alt + .3, 1.6, 3.2)); const mz = this.B.localToWorld(this.muz.clone()); this.aim.track(this, mz, m, dt, this.w);
        const r = this.aim.trigger(dt, this.w, m.vis && this.aim.off < .14 && this.lockT > .7 && from.distanceTo(tp) < this.w.range); if (r === 1) { fireShot(this, this.w, mz, this.aim.dir()); this.B.rotation.x -= .03 } break }
      case 'hunt': { if (!m) { this.set('patrol'); break } if (m.vis) { this.set('lock'); break } if (!this.hPts) { this.hPts = [m.pos.clone()]; const fl = Nav.flood(m.pos, 9, 140); for (let i = 0; i < 2 && fl.length; i++) { const c = pick(fl); this.hPts.push(V(c[0] + .5, c[1], c[2] + .5)) } this.hi = 0; this.waitT = 0 }
        this.gimbalTo(this.gy + 1.5, -.5 + Math.sin(t * 1.3) * .22, 1.5, dt); hy = this.gy;
        if (this.waitT > 0) { this.waitT -= dt; this.flyTo(this.pos, 0, dt); if (this.waitT <= 0) this.hi++ } else if (this.hi >= this.hPts.length || this.st > 24) { this.hPts = null; m.spotted = false; m.aw = 0; this.threat = null; SND.chirp(this.pos, 'lost'); this.set('patrol') } else if (this.flyTo(this.hPts[this.hi], 4.5, dt) < 2.2) this.waitT = rnd(2, 3.5); break } }
    if (hy != null && this.vel.lengthSq() + (this.state === 'lock' ? 9 : 0) > .3) this.yaw += clamp(angd(this.yaw, hy), -3.5 * dt, 3.5 * dt) }
  enter(s) { this.path = null; this.dest = null; if (s !== 'hunt') this.hPts = null }
  crashTick(dt) { const p = this.pos, v = this.vel; this.crashT += dt; if (this.rested) { this.wreck -= dt; if (this.wreck > 20 && Math.random() < dt * 1.5) sparks(p, 3, 0xffa040); if (this.wreck <= 0) { C.scene.remove(this.spot); this.remove() } return }
    v.y -= 15 * dt; let hit = 0; const r = .28; let n = p.x + v.x * dt; if (solid(Math.floor(n + Math.sign(v.x) * r), Math.floor(p.y), Math.floor(p.z))) { v.x *= -.35; hit = Math.abs(v.x) } else p.x = n;
    n = p.z + v.z * dt; if (solid(Math.floor(p.x), Math.floor(p.y), Math.floor(n + Math.sign(v.z) * r))) { v.z *= -.35; hit = Math.max(hit, Math.abs(v.z)) } else p.z = n;
    n = p.y + v.y * dt; const fl = groundY(p.x, p.z, p.y) + this.lift() + .2; if (n < fl && v.y < 0) { hit = Math.max(hit, -v.y * .35); if (v.y < -2.2) { v.y *= -.32; v.x *= .6; v.z *= .6; this.om.multiplyScalar(.5); this.om.x += rnd(-3, 3) } else { v.set(0, 0, 0); this.rested = true; this.G.rotation.x = Math.round(this.G.rotation.x / PI) * PI + rnd(-.2, .2); this.G.rotation.z = rnd(-.25, .25); this.halo.visible = false; this.eyeM.color.setRGB(.05, .02, .02) } p.y = Math.max(n, fl) } else if (solid(Math.floor(p.x), Math.floor(n + .3), Math.floor(p.z)) && v.y > 0) v.y *= -.3; else p.y = n;
    if (hit > 1.2) { sparks(p, Math.min(12, 3 + hit * 2), 0xffa040); SND.crash(p, clamp(hit / 6, .25, 1)); smokePuff(p, 1) } if (!PLY.dead && v.lengthSq() > 16 && p.distanceTo(PLY.center()) < .9 && !this.hitP) { this.hitP = 1; C.player.hurt(8, 'A falling drone hit you.', p) }
    this.G.position.copy(p); this.G.rotation.x += this.om.x * dt; this.G.rotation.y += this.om.y * dt; this.G.rotation.z += this.om.z * dt; this.rot.forEach((g, i) => { this.rotDead[i] = Math.max(0, this.rotDead[i] - dt * .7); g.rotation.y += this.rotDead[i] * 40 * dt; g.userData.disc.visible = false });
    const fk = Math.random() < Math.max(0, .8 - this.crashT) ? 3 : .15; this.eyeM.color.setRGB(fk, fk * .08, fk * .1); this.halo.material.opacity = fk / 4 }
  update(dt) { if (this.dead) { this.crashTick(dt); return } this.st += dt; const G = this.G;
    if (this.off > 0) { this.off -= dt; this.vel.y -= 6 * dt; this.vel.x *= .96; this.vel.z *= .96; const fl = groundY(this.pos.x, this.pos.z, this.pos.y) + .22; this.pos.addScaledVector(this.vel, dt); if (this.pos.y < fl) { this.pos.y = fl; this.vel.set(0, 0, 0) } this.cone.visible = false; this.spot.visible = false; this.eyeM.color.setRGB(.15, .1, .1); this.halo.visible = false; this.thrust = 0; G.position.copy(this.pos); return }
    G.updateMatrixWorld(true); this.senseT -= dt; if (this.senseT <= 0) { this.senseT = .2; this.sense() } this.brain(dt);
    // attitude from acceleration, rotor blur, gimbal, beam
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), af = this.acc.x * sy + this.acc.z * cy, as = this.acc.x * cy - this.acc.z * sy; this.B.rotation.x = damp(this.B.rotation.x, clamp(af * .035 + (this.vel.x * sy + this.vel.z * cy) * .03, -.5, .5), 6, dt); this.B.rotation.z = damp(this.B.rotation.z, clamp(-as * .035 - (this.vel.x * cy - this.vel.z * sy) * .03, -.5, .5), 6, dt);
    G.position.set(this.pos.x, this.pos.y + Math.sin(NOW * 2.1 + this.ph) * .035, this.pos.z); G.rotation.y = this.yaw; this.spin += dt * (60 + this.thrust * 50); this.rot.forEach((g, i) => { g.rotation.y = this.spin * (i % 2 ? 1 : -1) + i; g.userData.blades.visible = FRAME % 2 === i % 2 });
    this.gim.rotation.set(-this.gp - this.B.rotation.x, angd(this.yaw, this.gy), 0); const lock = this.state === 'lock', k = lock ? 1.5 + Math.sin(NOW * 30) * .25 : this.state === 'hunt' || this.state === 'inspect' ? 1.15 : .85; this.cone.visible = true; this.halo.visible = true; this.cone.material.uniforms.k.value = k; this.eyeM.color.setRGB(lock ? 5 : 3.4, .3, .4); this.halo.scale.setScalar(lock ? .75 : .5);
    this.beamT = (this.beamT || 0) - dt; if (this.beamT <= 0) { this.beamT = .08; const o = this.head(), d = this.lookDir().clone(), h = rayWorld(o, d, 15, false); this.beamD = h ? h.t : 15; this.beamN = h ? h.n : null; if (h) { this.spot.position.set(o.x + d.x * h.t + h.n[0] * .03, o.y + d.y * h.t + h.n[1] * .03, o.z + d.z * h.t + h.n[2] * .03); this.spot.lookAt(this.spot.position.x + h.n[0], this.spot.position.y + h.n[1], this.spot.position.z + h.n[2]); this.spot.scale.setScalar(Math.tan(.27) * h.t * 1.25) } this.spot.visible = !!h }
    this.spot.material.opacity = clamp(1.2 - this.beamD / 15, .15, 1) * (lock ? 1 : .65); const cs = clamp(this.beamD / 14, .05, 1.07); this.cone.scale.setScalar(cs) }
}

/* SECURITY QUADRUPED.  Reference: legged patrol robots (about 1.1 m long, 0.5 m wide, 0.6 m walking height, 30-50 kg; 12 DOF: hip abduction + hip pitch + knee per leg,
   knees pointing back; belly/rear battery; front and rear stereo sensor heads; top payload rails). Trot gait with world-locked stance feet and analytic 2-link IK. */
function quadModel(q) {
  const B = q.B = new T.Group(); q.G.add(B); const K = new Kit(), sh = M.shell(), s2 = M.shell2(), cb = M.carbon(), ar = M.armor();
  K.add(sh, rbox(.24, .17, .86, .045), [0, 0, 0]); K.add(ar, rbox(.27, .022, .5, .008), [0, .096, .04]); K.add(ar, rbox(.2, .02, .16, .008), [0, .1, .36], [.25, 0, 0]);
  for (const s of [-1, 1]) { K.add(M.alu(), cyl(.008, .008, .56, 6), [s * .125, .112, .02], [PI / 2, 0, 0]); K.add(s2, rbox(.03, .1, .5, .012), [s * .128, -.01, 0]); for (const z of [-1, 1]) K.add(s2, cyl(.082, .082, .11, 18), [s * .135, -.015, z * .34], [0, 0, PI / 2]) }
  K.add(sh, rbox(.2, .14, .13, .035), [0, .005, .475]); K.add(M.lens(), rbox(.15, .04, .012, .004), [0, .035, .541]); K.add(M.red(), rbox(.11, .012, .01, .003), [0, -.02, .541]); for (const s of [-1, 1]) K.add(M.lens(), cyl(.014, .014, .012, 10), [s * .075, -.022, .54], [PI / 2, 0, 0]);
  K.add(sh, rbox(.2, .13, .09, .03), [0, .005, -.465]); K.add(M.lens(), rbox(.12, .03, .01, .004), [0, .02, -.512]);
  K.add(s2, rbox(.19, .07, .4, .022), [0, -.115, .0]); K.add(M.hazard(), rbox(.192, .02, .1, .004), [0, -.1, .1]);
  // rear power pack with cooling fins: the weak point
  K.add(s2, rbox(.2, .11, .2, .02), [0, .15, -.3]); for (let i = 0; i < 6; i++) K.add(M.alu(), rbox(.18, .1, .006, .002), [0, .16, -.38 + i * .03]); K.add(M.amber(), rbox(.15, .05, .12, .01), [0, .165, -.3]); K.add(M.hazard(), rbox(.204, .018, .05, .003), [0, .1, -.3]);
  K.add(cb, tube([[-.09, .1, .2], [-.09, .17, .14], [-.09, .17, -.1], [-.09, .1, -.16]], .009, 14, 6)); K.add(cb, cyl(.004, .003, .22, 5), [.09, .2, -.2], [-.15, 0, 0]); K.build(B);
  const tu = q.tur = new T.Group(); tu.position.set(0, .13, .08); tu.rotation.order = 'YXZ'; B.add(tu); const k2 = new Kit(); k2.add(s2, cyl(.07, .08, .04, 16), [0, .0, 0]); k2.add(sh, rbox(.1, .08, .16, .02), [0, .07, 0]); k2.add(M.gun(), cyl(.012, .012, .26, 8), [.0, .075, .2], [PI / 2, 0, 0]); k2.add(M.gun(), cyl(.017, .017, .05, 8), [0, .075, .32], [PI / 2, 0, 0]); k2.add(sh, rbox(.04, .04, .07, .01), [.07, .09, .03]); k2.add(M.red(), cyl(.011, .011, .01, 10), [.07, .09, .068], [PI / 2, 0, 0]); k2.add(cb, rbox(.05, .07, .09, .01), [-.075, .06, -.02]); k2.build(tu); q.muz = V(0, .075, .35);
  q.L1 = .32; q.L2 = .34; q.legs = [[1, 1, 0], [-1, 1, .5], [1, -1, .5], [-1, -1, 0]].map(([sx, sz, ph]) => { const hip = new T.Group(); hip.position.set(sx * .135, -.015, sz * .34); B.add(hip); const up = new T.Group(); up.position.x = sx * .075; hip.add(up); const ku = new Kit();
    ku.add(s2, cyl(.07, .07, .07, 16), [0, 0, 0], [0, 0, PI / 2]); ku.add(sh, rbox(.048, .3, .075, .02), [0, -.16, 0]); ku.add(cb, rbox(.052, .2, .03, .01), [0, -.14, .03]); ku.add(s2, cyl(.046, .046, .062, 14), [0, -.32, 0], [0, 0, PI / 2]); ku.build(up);
    const lo = new T.Group(); lo.position.y = -.32; up.add(lo); const kl = new Kit(); kl.add(cb, cyl(.018, .015, .32, 8), [0, -.16, 0]); kl.add(M.alu(), cyl(.021, .021, .03, 8), [0, -.3, 0]); kl.add(M.rubber(), sph(.034, 10, 8), [0, -.335, 0]); kl.build(lo);
    return { sx, sz, ph, hip, up, lo, p: V(), from: V(), sw: false, init: false, hx: sx * .21, hz: sz * .34 } }) }
class Quad extends Agent {
  constructor(pos, o) { super('quad', pos, o); this.faction = 'machine'; this.hp = this.maxHp = 14; this.r = .4; this.h = .8; this.mass = 45; this.boundR = .85; this.eyeH = .6; this.sightR = 30; this.fovCos = Math.cos(1.0); this.nearR = 3.5; this.skill = 1.15; this.forget = 20;
    this.w = WEAPONS.turret; this.aim = new Aim(2.4, .03); this.aim.mag = this.w.mag; this.aim.yaw = this.yaw; quadModel(this); this.gph = Math.random(); this.bodyY = .56; this.bp = 0; this.br = 0; this.set(this.route ? 'patrol' : 'idle'); this.waitT = 0; this.vy = pos.y; this.sT = 0; this.sDir = 0; this.lunge = 0; this.limpK = 1; this.stepK = 0 }
  head() { return this.B.localToWorld(V(0, .02, .5)) }
  center() { return V(this.pos.x, this.vy + this.bodyY, this.pos.z) }
  parts() { if (this._pf === FRAME) return this._ps; this._pf = FRAME; const ps = this._ps || (this._ps = [{ n: 'head', c: V(), r: .15 }, { n: 'body', c: V(), r: .2 }, { n: 'body', c: V(), r: .2 }, { n: 'pack', c: V(), r: .15 }]); this.B.updateMatrixWorld(); ps[0].c.set(0, .0, .46).applyMatrix4(this.B.matrixWorld); ps[1].c.set(0, 0, .18).applyMatrix4(this.B.matrixWorld); ps[2].c.set(0, -.02, -.2).applyMatrix4(this.B.matrixWorld); ps[3].c.set(0, .17, -.33).applyMatrix4(this.B.matrixWorld); return ps }
  partMult(p) { return p === 'pack' ? 3 : p === 'head' ? 1.4 : p === 'blast' ? 1.3 : .45 }
  onSpot(e, m) { if (this.state !== 'engage') { this.set('engage'); SND.chirp(this.center(), 'lock'); this.netT = 2.5 } }
  onHit(n, info) { sparks(info.point || this.center(), info.part === 'pack' ? 9 : 4, info.part === 'pack' ? 0xffc040 : 0xffe0a0); this.stag = info.part === 'pack' ? .5 : .12; if (info.part === 'pack') SND.servo(this.pos, 300, .08) }
  onDie(info) { sparks(this.center(), 18, 0xffb040); SND.crash(this.pos, .9); smokePuff(this.center(), 1.6); this.fallV = 0; this.rollT = pick([-1, 1]) * rnd(.5, 1.1); this.wreck = 32; if (info.dir) this.vel.set(info.dir.x * 1.5, 0, info.dir.z * 1.5) }
  enter() { this.path = null; this.dest = null }
  brain(dt) { const m = this.threat; if (m && this.state !== 'engage') this.set('engage'); this.wish.set(0, 0, 0); let ty = null;
    switch (this.state) {
      case 'idle': if (this.stim && NOW - this.stim.t < .4) { this.invAt = this.stim.pos.clone(); this.set('investigate') } ty = this.yaw + Math.sin(NOW * .5 + this.id) * .01; this.aim.yaw = damp(this.aim.yaw, this.yaw + Math.sin(NOW * .6 + this.id) * 1.2, 2, dt); this.aim.pitch = 0; break;
      case 'patrol': if (this.stim && NOW - this.stim.t < .4 && this.stim.w >= 1.5) { this.invAt = this.stim.pos.clone(); this.set('investigate'); break }
        if (this.waitT > 0) { this.waitT -= dt; this.aim.yaw += Math.sin(NOW * .9) * dt * 1.2 } else if (this.goTo(this.route[this.ri % this.route.length], 1.35, .8)) { this.ri++; this.waitT = rnd(1.5, 4) } else { ty = this.moveYaw; this.aim.yaw = damp(this.aim.yaw, this.yaw + Math.sin(NOW * .7 + this.id) * .9, 3, dt) } this.aim.pitch = damp(this.aim.pitch, 0, 3, dt); break;
      case 'investigate': if (this.goTo(this.invAt, 2.4, 2.2) || this.st > 14) { this.waitT = 3; this.set(this.route ? 'patrol' : 'idle') } else ty = this.moveYaw; this.aim.yaw += clamp(angd(this.aim.yaw, Math.atan2(this.invAt.x - this.pos.x, this.invAt.z - this.pos.z)), -2 * dt, 2 * dt); if (this.stim && this.stim.t > NOW - .3 && this.st > 1) this.invAt.copy(this.stim.pos); break;
      case 'engage': { if (!m) { SND.chirp(this.center(), 'lost'); this.set(this.route ? 'patrol' : 'idle'); break } const d = m.pos.distanceTo(this.pos), since = NOW - m.t, e = m.e; const mz = this.tur.localToWorld(this.muz.clone());
        this.aim.track(this, mz, m, dt, this.w); ty = Math.atan2(m.pos.x - this.pos.x, m.pos.z - this.pos.z);
        if (m.vis) { this.netT -= dt; if (this.netT <= 0) { this.netT = 10; netAlert(this, e, m.pos) } }
        if (this.lunge > 0) { this.lunge -= dt; if (this.lunge < .25 && !this.lunged) { this.lunged = true; const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw); this.vel.x = fx * 7; this.vel.z = fz * 7; SND.zap(this.center()); sparks(this.head(), 8, 0x66ccff); if (d < 2.6 && Math.abs(e.pos.y - this.pos.y) < 1.4) { if (e.isPlayer) C.player.hurt(14, WHY.quad, this.pos); else e.damage(1.6, { from: this, dir: V(fx, 0, fz) }) } } if (this.lunge > .25) this.wish.set(0, 0, 0); else this.wish.set(Math.sin(this.yaw) * 5, 0, Math.cos(this.yaw) * 5); break }
        if (m.vis && d < 2.3 && (this.lungeCd || 0) < NOW) { this.lunge = .75; this.lunged = false; this.lungeCd = NOW + 3.5; SND.servo(this.pos, 500, .09); break }
        if (this.o.guard && !m.e.isPlayer) { m.t = Math.max(m.t, NOW - 2); this.path = null } else if (!m.vis && since > 1.2) { if (this.goTo(m.pos, 3, 1.6) && since > 3) { m.spotted = false; m.aw = 0; this.threat = null } else ty = this.moveYaw || ty }
        else if (d > 13) this.goTo(m.pos, 2.9, 9); else { this.path = null; this.sT -= dt; if (this.sT <= 0) { this.sT = rnd(1.2, 2.8); this.sDir = pick([-1, 0, 0, 1]) } const tx = (m.pos.x - this.pos.x) / (d || 1), tz = (m.pos.z - this.pos.z) / (d || 1), ap = d < 6 ? -1 : 0; this.wish.set((-tz * this.sDir + tx * ap) * 1.5, 0, (tx * this.sDir + tz * ap) * 1.5) }
        const r = this.aim.trigger(dt, this.w, m.vis && this.aim.off < .1 && NOW - m.since > .8 && d < this.w.range && Math.abs(angd(this.yaw, this.aim.yaw)) < 2.2); if (r === 1) { fireShot(this, this.w, mz, this.aim.dir()); this.tur.position.z = .06 } break } }
    if (ty != null) this.yaw += clamp(angd(this.yaw, ty), -2.4 * dt, 2.4 * dt) }
  gait(dt) { const sp = Math.hypot(this.vel.x, this.vel.z), Tc = lerp(.72, .4, clamp(sp / 3.4, 0, 1)), duty = .58, sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), dead = this.dead || this.off > 0; let need = sp > .12 && !dead, sumF = 0, sumR = 0, sumL = 0, sumRt = 0;
    for (const L of this.legs) { const hx = this.pos.x + L.hx * cy + L.hz * sy, hz = this.pos.z - L.hx * sy + L.hz * cy; L.home = L.home || V(); L.home.set(hx, 0, hz); if (!L.init) { L.init = true; L.p.set(hx, groundY(hx, hz, this.pos.y), hz) } if (Math.hypot(L.p.x - hx, L.p.z - hz) > .13) need = need || !dead }
    if (need) { this.gph = (this.gph + dt / Tc) % 1; this.stepK = 1 } else this.stepK = 0;
    for (const L of this.legs) { const p = (this.gph + L.ph) % 1;
      if (need && p >= duty) { const u = (p - duty) / (1 - duty); if (!L.sw) { L.sw = true; L.from.copy(L.p) } const tx = L.home.x + this.vel.x * Tc * duty * .5, tz = L.home.z + this.vel.z * Tc * duty * .5, gy = groundY(tx, tz, this.pos.y + .3) + (C.level && C.level.camLift ? C.level.camLift(tx, groundY(tx, tz, this.pos.y + .3), tz) : 0), s = smooth(u); L.p.set(lerp(L.from.x, tx, s), lerp(L.from.y, gy, s) + Math.sin(PI * u) * (.09 + sp * .012), lerp(L.from.z, tz, s)) }
      else if (L.sw) { L.sw = false; if (!dead) SND.foot(L.p, false); if (L.ph === 0 && Math.random() < .5) SND.servo(this.pos, rnd(380, 520), .02) }
      if (L.sz > 0) sumF += L.p.y; else sumR += L.p.y; if (L.sx > 0) sumL += L.p.y; else sumRt += L.p.y }
    const avg = (sumF + sumR) / 4; return { avg, pitch: Math.atan2((sumR - sumF) / 2, .68), roll: Math.atan2((sumL - sumRt) / 2, .42), sp } }
  solve() { const B = this.B; this.G.updateMatrixWorld(true); const inv = _inv.copy(B.matrixWorld).invert(), l1 = this.L1, l2 = this.L2;
    for (const L of this.legs) { const f = _a.copy(L.p).applyMatrix4(inv); f.y += .034; const dx = f.x - L.hip.position.x, dy = f.y - L.hip.position.y, dz = f.z - L.hip.position.z; const ab = Math.atan2(dx - L.sx * .075, -dy); L.hip.rotation.z = clamp(ab, -.7, .7);
      const yy = -Math.hypot(dx - L.sx * .075, dy), D = clamp(Math.hypot(yy, dz), .12, (l1 + l2) * .995), base = Math.atan2(dz, -yy), al = Math.acos(clamp((l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), -1, 1)), be = Math.acos(clamp((l1 * l1 + l2 * l2 - D * D) / (2 * l1 * l2), -1, 1));
      L.up.rotation.x = -(base - al); L.lo.rotation.x = -(PI - be) } }
  update(dt) { const G = this.G, B = this.B;
    if (this.dead) { this.deadT = (this.deadT || 0) + dt; if (this.wreck != null) { this.wreck -= dt; if (this.wreck <= 0) { this.remove(); return } if (this.wreck > 24 && Math.random() < dt * 2) sparks(this.center(), 2, 0xffa040) }
      this.fallV += 9 * dt; this.bodyY = Math.max(.13, this.bodyY - this.fallV * dt); const k = smooth(clamp((.56 - this.bodyY) / .4, 0, 1)); if (this.bodyY <= .131 && !this.thud) { this.thud = 1; SND.thud(this.pos, .6) }
      this.vel.multiplyScalar(Math.exp(-dt * 3)); const nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.z * dt; if (!boxHit(nx, this.pos.y, nz, .3, .4)) { this.pos.x = nx; this.pos.z = nz }
      for (const L of this.legs) { L.hip.rotation.z = damp(L.hip.rotation.z, L.sx * (.5 + k * .4), 5, dt); L.up.rotation.x = damp(L.up.rotation.x, L.sz * .9, 4, dt); L.lo.rotation.x = damp(L.lo.rotation.x, -2.2, 4, dt) } G.position.set(this.pos.x, this.vy, this.pos.z); B.position.y = this.bodyY; B.rotation.z = this.rollT * k * .5; B.rotation.x = k * .08; this.tur.rotation.x = damp(this.tur.rotation.x, .5, 3, dt); return }
    this.st += dt; if (this.off > 0) { this.off -= dt; this.wish.set(0, 0, 0); this.bodyY = damp(this.bodyY, .22, 3, dt) } else { this.bodyY = damp(this.bodyY, this.lunge > .25 ? .4 : .56, 6, dt); this.senseT -= dt; if (this.senseT <= 0) { this.senseT = .25; this.sense() } if (this.stag > 0) { this.stag -= dt; this.wish.set(0, 0, 0) } else this.brain(dt) }
    this.separate(dt); moveGround(this, dt); const g = this.gait(dt);
    this.vy = damp(this.vy, g.avg, 12, dt); this.bp = damp(this.bp, g.pitch, 8, dt); this.br = damp(this.br, g.roll, 8, dt); G.position.set(this.pos.x, this.vy, this.pos.z); G.rotation.y = this.yaw;
    B.position.y = this.bodyY + Math.sin(this.gph * TAU * 2) * .012 * this.stepK + Math.sin(NOW * 1.7 + this.id) * .004; B.rotation.x = this.bp + (this.lunge > .25 ? .18 : 0) + Math.sin(this.gph * TAU * 2 + 1) * .012 * this.stepK; B.rotation.z = this.br + Math.sin(this.gph * TAU) * .025 * this.stepK;
    this.tur.rotation.set(-clamp(this.aim.pitch, -.4, .8) - B.rotation.x, angd(this.yaw, this.aim.yaw), 0); this.tur.position.z = damp(this.tur.position.z, .08, 14, dt); this.solve() }
}

/* ENFORCER (later levels).  Reference: tracked EOD / tactical robots (rubber-band tracks with road wheels and front flippers, turntable torso), scaled up, behind a ballistic shield.
   Slow, loud, nearly immune from the front; the rear power pack is the weak point and opens to vent after every burst. */
function enforcerModel(e) {
  const B = e.B = new T.Group(); e.G.add(B); const K = new Kit(), ar = M.armor(), sh = M.shell(), s2 = M.shell2(), tr = M.tread();
  K.add(ar, rbox(.6, .24, 1.0, .05), [0, .34, 0]); K.add(ar, rbox(.58, .03, .36, .01), [0, .4, .46], [.6, 0, 0]); K.add(sh, rbox(.5, .1, .7, .03), [0, .48, -.05]);
  for (const s of [-1, 1]) { K.add(tr, rbox(.2, .36, 1.24, .17), [s * .41, .19, 0]); K.add(ar, rbox(.03, .16, .98, .01), [s * .525, .3, 0]); K.add(M.hazard(), rbox(.032, .05, .22, .004), [s * .527, .3, .36]);
    for (let i = 0; i < 5; i++) K.add(s2, cyl(.075, .075, .215, 14), [s * .41, .1, -.42 + i * .21], [0, 0, PI / 2]); K.add(M.steel(), cyl(.11, .11, .22, 12), [s * .41, .2, -.5], [0, 0, PI / 2]); K.add(M.steel(), cyl(.09, .09, .22, 12), [s * .41, .2, .5], [0, 0, PI / 2]) }
  K.add(M.white(), rbox(.07, .035, .01, .004), [.2, .36, .505]); K.add(M.white(), rbox(.07, .035, .01, .004), [-.2, .36, .505]); K.build(B);
  e.flip = [-1, 1].map(s => { const g = new T.Group(); g.position.set(s * .56, .2, .5); const k = new Kit(); k.add(tr, rbox(.09, .15, .5, .07), [0, 0, .2]); k.add(s2, cyl(.06, .06, .1, 12), [0, 0, 0], [0, 0, PI / 2]); k.add(s2, cyl(.045, .045, .1, 12), [0, 0, .4], [0, 0, PI / 2]); k.build(g); g.rotation.x = -.5; B.add(g); return g });
  const U = e.U = new T.Group(); U.position.set(0, .53, -.05); B.add(U); const k2 = new Kit();
  k2.add(s2, cyl(.27, .3, .07, 24), [0, .03, 0]); k2.add(ar, rbox(.4, .44, .34, .06), [0, .3, 0]); k2.add(sh, rbox(.3, .1, .2, .03), [0, .58, .02]); k2.add(M.red(), rbox(.22, .02, .01, .004), [0, .585, .122]); k2.add(M.lens(), rbox(.26, .05, .012, .006), [0, .585, .118]);
  for (const s of [-1, 1]) { k2.add(ar, rbox(.05, .5, .46, .015), [s * .3, .33, .04], [0, s * -.25, s * .1]); k2.add(M.amber(), cyl(.02, .02, .03, 8), [s * .13, .645, -.02]) }
  k2.add(ar, rbox(.58, .62, .035, .012), [0, .3, .3], [-.06, 0, 0]); k2.add(M.lens(), rbox(.3, .05, .04, .01), [0, .5, .3], [-.06, 0, 0]); k2.add(M.hazard(), rbox(.582, .07, .037, .004), [0, .04, .318], [-.06, 0, 0]);
  k2.add(s2, rbox(.38, .32, .16, .03), [0, .3, -.25]); for (let i = 0; i < 7; i++) k2.add(M.alu(), rbox(.006, .28, .1, .002), [-.15 + i * .05, .3, -.35]);
  k2.add(sh, rbox(.14, .14, .22, .03), [.33, .34, .12]); k2.add(sh, rbox(.12, .16, .2, .03), [-.33, .34, .1]); k2.add(M.lens(), cyl(.05, .05, .02, 16), [.33, .34, .235], [PI / 2, 0, 0]); k2.add(M.carbon(), tube([[-.33, .28, .0], [-.3, .16, -.14], [-.15, .2, -.26]], .028, 10, 7)); k2.build(U);
  e.packM = new T.MeshBasicMaterial({ color: new T.Color(.6, .25, .05), toneMapped: false }); const pk = new T.Mesh(rbox(.3, .24, .06, .01), e.packM); pk.position.set(0, .3, -.33); U.add(pk);
  const gn = e.gunG = new T.Group(); gn.position.set(-.33, .34, .22); U.add(gn); const k3 = new Kit(); k3.add(M.gun(), cyl(.055, .055, .16, 14), [0, 0, .06], [PI / 2, 0, 0]); k3.build(gn);
  e.barrels = new T.Group(); gn.add(e.barrels); const k4 = new Kit(); for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; k4.add(M.gun(), cyl(.012, .012, .46, 8), [Math.cos(a) * .026, Math.sin(a) * .026, .32], [PI / 2, 0, 0]) } k4.add(M.steel(), cyl(.042, .042, .02, 12), [0, 0, .3], [PI / 2, 0, 0]); k4.add(M.steel(), cyl(.042, .042, .02, 12), [0, 0, .52], [PI / 2, 0, 0]); k4.build(e.barrels); e.muz = V(0, 0, .58);
  const fl = new T.Sprite(new T.SpriteMaterial({ map: texFlash(), color: new T.Color(4, 2.2, .9), blending: T.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false })); fl.position.copy(e.muz); fl.visible = false; gn.add(fl); e.gun = { userData: { flash: fl } } }
class Enforcer extends Agent {
  constructor(pos, o) { super('enforcer', pos, o); this.faction = 'machine'; this.hp = this.maxHp = 30; this.r = .55; this.h = 1.3; this.mass = 400; this.boundR = 1.15; this.eyeH = 1.1; this.sightR = 34; this.fovCos = Math.cos(.9); this.nearR = 4; this.skill = 1; this.w = WEAPONS.rotary; this.aim = new Aim(1.1, .03); this.aim.mag = this.w.mag; this.aim.yaw = this.yaw; enforcerModel(this); this.set(this.route ? 'patrol' : 'idle'); this.phase = 'ready'; this.pt = 0; this.spin = 0; this.vy = pos.y; this.vent = 0; this.trk = 0; this.waitT = 0 }
  head() { return this.U.localToWorld(V(0, .58, .1)) }
  center() { return V(this.pos.x, this.vy + .75, this.pos.z) }
  lookDir() { return _d.set(Math.sin(this.aim.yaw), 0, Math.cos(this.aim.yaw)) }
  parts() { if (this._pf === FRAME) return this._ps; this._pf = FRAME; const ps = this._ps || (this._ps = [{ n: 'shield', c: V(), r: .33 }, { n: 'body', c: V(), r: .27 }, { n: 'head', c: V(), r: .12 }, { n: 'pack', c: V(), r: .2 }, { n: 'hull', c: V(), r: .32 }, { n: 'hull', c: V(), r: .32 }]); this.U.updateMatrixWorld(); const mu = this.U.matrixWorld, mb = this.B.matrixWorld;
    ps[0].c.set(0, .3, .36).applyMatrix4(mu); ps[1].c.set(0, .3, 0).applyMatrix4(mu); ps[2].c.set(0, .6, .04).applyMatrix4(mu); ps[3].c.set(0, .3, -.34).applyMatrix4(mu); ps[4].c.set(0, .3, .3).applyMatrix4(mb); ps[5].c.set(0, .3, -.3).applyMatrix4(mb); return ps }
  partMult(p) { return p === 'pack' ? (this.vent > 0 ? 3.2 : 1.5) : p === 'head' ? 1.2 : p === 'shield' ? .1 : p === 'hull' ? .22 : p === 'blast' ? 1.2 : .35 }
  onSpot() { if (this.state !== 'engage') { this.set('engage'); this.netT = 3 } }
  onHit(n, info) { sparks(info.point || this.center(), info.part === 'pack' ? 10 : 3, info.part === 'shield' ? 0xfff0c0 : 0xffb050) }
  onDie() { sparks(this.center(), 30, 0xffa040); SND.crash(this.pos, 1.2); if (C.fx && C.fx.boom) C.fx.boom(this.center(), .7); smokePuff(this.center(), 2.4); this.wreck = 40 }
  enter() { this.path = null; this.dest = null }
  update(dt) { const G = this.G; if (this.dead) { this.wreck -= dt; this.U.rotation.x = damp(this.U.rotation.x, .45, 2, dt); this.gunG.rotation.x = damp(this.gunG.rotation.x, .7, 2, dt); this.packM.color.setRGB(.05, .03, .02); if (this.wreck > 30 && Math.random() < dt * 3) sparks(this.center(), 2, 0xffa040); if (this.wreck <= 0) this.remove(); return }
    this.st += dt; G.updateMatrixWorld(true); this.wish.set(0, 0, 0); let ty = null; const m = this.threat;
    if (this.off > 0) { this.off -= dt } else { this.senseT -= dt; if (this.senseT <= 0) { this.senseT = .3; this.sense() } if (m && this.state !== 'engage') this.set('engage');
      if (this.state === 'engage') { if (!m) { this.set(this.route ? 'patrol' : 'idle') } else { const d = m.pos.distanceTo(this.pos), mz = this.gunG.localToWorld(this.muz.clone()); this.aim.track(this, mz, m, dt, this.w); ty = Math.atan2(m.pos.x - this.pos.x, m.pos.z - this.pos.z);
          if (m.vis) { this.netT -= dt; if (this.netT <= 0) { this.netT = 12; netAlert(this, m.e, m.pos) } } if ((!m.vis && NOW - m.t > 1.5) || d > 16) { this.goTo(m.pos, 1.5, 3); if (this.moveYaw != null && !m.vis) ty = this.moveYaw } else if (d < 5) this.wish.set(-Math.sin(ty) * .8, 0, -Math.cos(ty) * .8);
          this.pt -= dt; if (this.phase === 'ready' && m.vis && this.aim.off < .5 && d < this.w.range && this.pt <= 0) { this.phase = 'windup'; this.pt = 1.5; SND.chirp(this.center(), 'windup') }
          else if (this.phase === 'windup' && this.pt <= 0) { this.phase = 'fire'; this.shots = Math.round(rnd(this.w.burst[0], this.w.burst[1])); this.aim.cd = 0 }
          else if (this.phase === 'fire') { this.aim.cd -= dt; while (this.aim.cd <= 0 && this.shots > 0) { this.aim.cd += 60 / this.w.rpm; this.shots--; fireShot(this, this.w, mz, this.aim.dir()) } if (this.shots <= 0) { this.phase = 'vent'; this.pt = 2.8; this.vent = 2.8; SND.servo(this.pos, 220, .1) } }
          else if (this.phase === 'vent' && this.pt <= 0) { this.phase = 'ready'; this.pt = rnd(.3, 1) } } }
      else if (this.state === 'patrol') { if (this.waitT > 0) this.waitT -= dt; else if (this.goTo(this.route[this.ri % this.route.length], 1.1, 1)) { this.ri++; this.waitT = rnd(2, 4) } else ty = this.moveYaw; this.aim.yaw = damp(this.aim.yaw, this.yaw + Math.sin(NOW * .5) * .8, 2, dt); this.aim.pitch = 0; if (this.stim && NOW - this.stim.t < .4) this.aim.yaw += clamp(angd(this.aim.yaw, Math.atan2(this.stim.pos.x - this.pos.x, this.stim.pos.z - this.pos.z)), -1, 1) }
      else { this.aim.yaw = damp(this.aim.yaw, this.yaw + Math.sin(NOW * .4) * 1, 2, dt) } }
    if (ty != null) this.yaw += clamp(angd(this.yaw, ty), -.9 * dt, .9 * dt); this.vent = Math.max(0, this.vent - dt);
    moveGround(this, dt); const sp = Math.hypot(this.vel.x, this.vel.z); this.trk += sp * dt; if (sp > .2) { this.rumT = (this.rumT || 0) - dt; if (this.rumT <= 0) { this.rumT = .22; SND.foot(this.pos, true) } }
    this.vy = damp(this.vy, this.pos.y + this.lift(), 8, dt); G.position.set(this.pos.x, this.vy + Math.sin(this.trk * 9) * .004, this.pos.z); G.rotation.y = this.yaw; this.B.rotation.x = damp(this.B.rotation.x, -sp * .01, 4, dt);
    this.U.rotation.y = angd(this.yaw, this.aim.yaw); this.gunG.rotation.x = -clamp(this.aim.pitch, -.5, .6); const sw = this.phase === 'windup' ? 1 - this.pt / 1.5 : this.phase === 'fire' ? 1 : 0; this.spin = damp(this.spin, sw * 38, 3, dt); this.barrels.rotation.z += this.spin * dt;
    const v = this.vent > 0 ? 2.2 + Math.sin(NOW * 12) * .5 : .5 + sw; this.packM.color.setRGB(v * 1.3, v * .5, v * .08); this.flip.forEach(f => f.rotation.x = damp(f.rotation.x, this.state === 'engage' ? -.15 : -.6, 2, dt));
    if (this.gun.userData.flash.visible) { this.flashT -= dt; if (this.flashT <= 0) this.gun.userData.flash.visible = false } const tx = TEX.tread; if (tx) tx.offset.y = -(this.trk * 1.4) % 1 }
}

/* RACCOONS: neutral ambient life. They forage, sit up to watch you, and bolt from gunfire. */
function coonModel(c) { const B = c.B = new T.Group(); c.G.add(B); const fur = M.plain(0x6c6670, 1), lt = M.plain(0xa59da4, 1), dk = M.plain(0x1f1b1f, 1), K = new Kit();
  K.add(fur, sph(.15, 16, 12), [0, .2, -.02], [.15, 0, 0], [1, .92, 1.55]); K.add(fur, sph(.12, 14, 10), [0, .22, -.18], null, [1.05, 1, 1.1]); K.add(lt, sph(.1, 12, 8), [0, .14, .02], null, [.9, .6, 1.5]); K.build(B);
  const H = c.H = new T.Group(); H.position.set(0, .25, .2); B.add(H); const k2 = new Kit(); k2.add(fur, sph(.085, 14, 10), [0, 0, .03], null, [1.1, .95, 1]); k2.add(lt, sph(.05, 10, 8), [0, -.02, .1], null, [1, .8, 1.3]); k2.add(dk, sph(.016, 8, 6), [0, -.012, .16]); k2.add(dk, rbox(.15, .034, .05, .015), [0, .012, .075]); k2.add(lt, rbox(.15, .014, .05, .006), [0, .042, .07]);
  for (const s of [-1, 1]) { k2.add(fur, sph(.032, 8, 6), [s * .06, .075, .0], null, [1, 1.2, .5]); k2.add(lt, sph(.018, 6, 5), [s * .06, .078, .008], null, [1, 1.2, .5]); k2.add(glow('coonEye', 1.6, 1.3, .5), sph(.011, 8, 6), [s * .034, .014, .098]) } k2.build(H);
  c.tail = []; let par = B, off = V(0, .22, -.3); for (let i = 0; i < 6; i++) { const g = new T.Group(); g.position.copy(off); par.add(g); const m = new T.Mesh(sph(.058 - i * .006, 10, 8), i % 2 ? dk : lt); m.scale.set(1, 1, 1.4); m.position.z = -.04; m.castShadow = true; g.add(m); c.tail.push(g); par = g; off = V(0, 0, -.075) }
  c.legs = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([sx, sz]) => { const g = new T.Group(); g.position.set(sx * .085, .13, sz * .13 - .03); B.add(g); const k = new Kit(); k.add(dk, cyl(.03, .022, .13, 8), [0, -.06, 0]); k.add(dk, sph(.028, 8, 6), [0, -.125, .015], null, [1, .5, 1.5]); k.build(g); return g }) }
class Raccoon extends Agent {
  constructor(pos, o) { super('raccoon', pos, o); this.faction = 'neutral'; this.hp = this.maxHp = 1; this.r = .16; this.h = .4; this.mass = 8; this.boundR = .45; this.eyeH = .3; coonModel(this); this.set('forage'); this.waitT = rnd(0, 3); this.ph = 0; this.up = 0; this.vy = pos.y }
  parts() { const ps = this._ps || (this._ps = [{ n: 'body', c: V(), r: .2 }]); ps[0].c.set(this.pos.x, this.vy + .2, this.pos.z); return ps }
  sense() {} hear(pos, r, src) { if (this.dead || pos.distanceTo(this.pos) > r * .7) return; this.fleeFrom = pos.clone(); this.set('flee'); this.st = 0; this.dp = null; SND.chitter(this.pos) }
  onDie(info) { this.B.rotation.z = 1.5; this.B.position.y = .05; this.wreck = 25 }
  update(dt) { if (this.dead) { this.wreck -= dt; if (this.wreck <= 0) this.remove(); return } this.st += dt; this.wish.set(0, 0, 0); let up = 0; const dp = Math.hypot(PLY.pos.x - this.pos.x, PLY.pos.z - this.pos.z);
    if (this.state === 'flee') { if (!this.dp) { const fl = Nav.flood(this.pos, 12, 160); let b = null, bs = -1; for (const c of fl) { const s = Math.hypot(c[0] + .5 - this.fleeFrom.x, c[2] + .5 - this.fleeFrom.z) + Math.random() * 2; if (s > bs) { bs = s; b = c } } this.dp = b ? V(b[0] + .5, b[1], b[2] + .5) : this.pos.clone() } if (this.goTo(this.dp, 4.2, .6) || this.st > 6) { this.set('forage'); this.waitT = rnd(3, 6); this.home.copy(this.pos) } }
    else if (dp < 4.5 && dp > 1.6 && Math.abs(PLY.pos.y - this.pos.y) < 1.5) { up = 1; this.yaw += clamp(angd(this.yaw, Math.atan2(PLY.pos.x - this.pos.x, PLY.pos.z - this.pos.z)), -4 * dt, 4 * dt); this.chT = (this.chT || rnd(2, 6)) - dt; if (this.chT <= 0) { this.chT = rnd(5, 10); SND.chitter(this.pos) } }
    else if (dp <= 1.6) { this.fleeFrom = PLY.pos.clone(); this.dp = null; this.set('flee'); this.st = 4 }
    else if (this.waitT > 0) this.waitT -= dt; else if (!this.dp || this.goTo(this.dp, 1.1, .4) || this.st > 9) { this.st = 0; const fl = Nav.flood(this.home, 6, 70); if (fl.length) { const c = pick(fl); this.dp = V(c[0] + .5, c[1], c[2] + .5) } this.waitT = rnd(1, 5) }
    if (this.moveYaw != null && this.wish.lengthSq() > .1) this.yaw += clamp(angd(this.yaw, this.moveYaw), -7 * dt, 7 * dt); moveGround(this, dt);
    const sp = Math.hypot(this.vel.x, this.vel.z); this.ph += dt * (4 + sp * 5) * (sp > .1 ? 1 : 0); this.up = damp(this.up, up, 5, dt); this.vy = damp(this.vy, this.pos.y + this.lift(), 12, dt); this.G.position.set(this.pos.x, this.vy, this.pos.z); this.G.rotation.y = this.yaw;
    const B = this.B, sniff = sp < .1 && !up ? Math.sin(NOW * 7 + this.id) * .06 : 0; B.rotation.x = -this.up * 1.05; B.position.y = this.up * .1 + Math.abs(Math.sin(this.ph)) * .02 * Math.min(1, sp); this.H.rotation.x = this.up * .9 + sniff + (sp < .1 && !up ? .35 : 0); this.H.rotation.y = Math.sin(NOW * 1.3 + this.id) * .3 * (sp < .1 ? 1 : 0);
    this.legs.forEach((l, i) => { const a = Math.sin(this.ph + (i === 0 || i === 3 ? 0 : PI)) * .7 * Math.min(1, sp * .8); l.rotation.x = a + (i < 2 ? this.up * 1.6 : this.up * .9) }); this.tail.forEach((t, i) => { t.rotation.y = Math.sin(NOW * 2.2 + i * .6 + this.id) * .14; t.rotation.x = (i ? .06 : -.3) + this.up * (i ? -.12 : .8) + Math.sin(this.ph * .5 + i) * .03 }) }
}

// ================================================================== public API: spawn / update
AI.spawn = function (kind, pos, o) { if (!C) return null; o = o || {}; const p = pos.isVector3 ? pos.clone() : V(pos.x, pos.y, pos.z); let a = null;
  if (kind === 'drone') a = new Drone(p, o); else if (kind === 'quad') a = new Quad(p, o); else if (kind === 'enforcer') a = new Enforcer(p, o); else if (kind === 'raccoon') a = new Raccoon(p, o);
  else if (kind === 'thrall') { if (!C.people || !C.people.length) return null; a = new Thrall(p, o) } else if (SHOOTER[kind]) { if (!C.people || !C.people.length) return null; a = new Shooter(kind, p, o) } else return null;
  if (o.route) a.route = o.route; AI.agents.push(a); return a };
AI.squad = f => new Squad(f);
AI.count = f => { let n = 0; for (const a of AI.agents) if (!a.dead && !a.gone && (!f || f(a))) n++; return n };
AI.hostiles = () => AI.agents.filter(a => !a.dead && !a.gone && (HOST.player[a.faction] || (a.kind === 'thrall' && a.prey && a.prey.faction === 'player')));
const BOD = []; AI.bodies = () => { BOD.length = 0; for (const a of AI.agents) if (!a.dead && !a.fly) BOD.push(a.pos); return BOD };
AI.clear = function () { for (const a of AI.agents) { if (a.spot) C.scene.remove(a.spot); a.remove() } AI.agents.length = 0; for (const k of PICK) C.scene.remove(k.g); PICK.length = 0; BODIES.length = 0; LATER.length = 0; Nav.q.length = 0; Nav.flows.clear() };
AI.init = function (ctx) { C = ctx; C.people = C.people || []; PLY.pos = C.player.pos; PLY._lp = null; const h0 = C.player.hurt; if (!C.player._wrapped) { C.player._wrapped = true; C.player.hurt = (n, why, from) => { DIR.dmg += n; h0(n, why, from) } }
  if (C.spotLights !== false && !SPOTS.length) for (let i = 0; i < 2; i++) { const l = new T.SpotLight(0xff2a30, 0, 20, .3, .6, 1.4); l.castShadow = false; C.scene.add(l); C.scene.add(l.target); SPOTS.push(l) }
  AI.ready = true; AI._ents = [PLY]; return AI };
AI.update = function (dt, t) { if (!C) return; const t0 = performance.now(); dt = Math.min(dt, .05); if (dt <= 0) return; NOW += dt; FRAME++; AI.now = NOW; AI.stats.casts = 0;
  if (PLY._lp) { _a.copy(PLY.pos).sub(PLY._lp).multiplyScalar(1 / dt); if (_a.lengthSq() < 400) PLY.vel.lerp(_a, .3) } else PLY._lp = V(); PLY._lp.copy(PLY.pos);
  const E = AI._ents; E.length = 0; E.push(PLY); for (const a of AI.agents) if (!a.dead && !a.gone) E.push(a);
  colTick(); Nav.tick(); for (let i = LATER.length - 1; i >= 0; i--) if (LATER[i].t <= NOW) { const f = LATER[i].fn; LATER.splice(i, 1); f() }
  const tr = C.level && C.level.train, trOn = tr && tr.bounds && Math.abs(tr.speed || 0) > 2;
  for (const a of AI.agents) { if (a.gone) continue; a.update(dt); if (trOn && !a.dead && !a.fly && tr.bounds.containsPoint(_a.set(a.pos.x, a.pos.y + .8, a.pos.z))) a.damage(99, { dir: V(Math.sign(tr.speed), .2, 0), from: null, blast: true }) }
  for (let i = AI.agents.length - 1; i >= 0; i--) if (AI.agents[i].gone) AI.agents.splice(i, 1);
  if (SPOTS.length) { const ds = AI.agents.filter(d => d.kind === 'drone' && !d.dead && d.off <= 0).sort((x, y) => x.pos.distanceToSquared(PLY.pos) - y.pos.distanceToSquared(PLY.pos)); SPOTS.forEach((l, i) => { const d = ds[i]; if (!d) { l.intensity = 0; return } const o = d.head(), dir = d.lookDir(); l.position.copy(o); l.target.position.set(o.x + dir.x * 6, o.y + dir.y * 6, o.z + dir.z * 6); l.intensity = d.state === 'lock' ? 4 : 2.2 }) }
  pickTick(dt); fxTick(dt); SND.droneTick(dt); DIR.update(dt);
  const ms = performance.now() - t0; AI.stats.ms = AI.stats.ms * .95 + ms * .05; AI.stats.agents = AI.agents.length };

// ================================================================== encounter director: calm -> build -> peak -> relax, escalating packages instead of waves
const DIR = AI.director = { on: false, phase: 'idle', tension: 0, stage: -1, pt: 0, t: 0, dmg: 0, exitOpen: false, loops: 0, site: null, log: [],
  objective() { return !this.on ? null : this.site && this.site.exit ? (this.exitOpen ? { n: '02', text: this.site.exitLabel || 'REACH THE SURFACE' } : { n: '01', text: 'SURVIVE THE SWEEP' }) : { n: '01', text: 'SURVIVE' } },
  survey() { const L = C.level, S = { spawns: [], tunnels: [], routes: {}, booth: null, exit: null, under: !!L };
    if (L) { for (const q of L.enemySpawns || []) { const p = V(q.x + .5, q.y, q.z + .5); p.y = groundY(p.x, p.z, p.y + .5); if (!Nav.cell(p)) continue; S.spawns.push(p); if (q.y < .5) S.tunnels.push(p) } const w = (L.waypoints || [])[0]; if (w) { S.exit = V(w.x, w.y, w.z); S.exitLabel = w.label }
      for (const b of L.navBoxes || []) { const zc = (b.z0 + b.z1) / 2, xc = (b.x0 + b.x1) / 2, long = b.x1 - b.x0 > b.z1 - b.z0, y = b.y; if (b.y1 != null) continue; const pts = long ? [V(b.x0 + 2.5, y, zc), V(xc, y, zc + .8), V(b.x1 - 2.5, y, zc)] : [V(xc, y, b.z0 + 2), V(xc, y, b.z1 - 2)]; S.routes[b.name] = pts.filter(p => Nav.cell(p)).map(p => { const c = Nav.cell(p); return V(c[0] + .5, c[1], c[2] + .5) }) }
      const bs = (L.shopSpots || []).find(s => s.kind === 'ammo'); if (bs) { const c = Nav.cell(V(bs.x, Math.floor(bs.y) - .4, bs.z)) || Nav.cell(V(bs.x, Math.floor(bs.y), bs.z)); S.booth = c ? V(c[0] + .5, c[1], c[2] + .5) : V(bs.x, Math.floor(bs.y), bs.z) } }
    else { for (const p of C.spawns || []) S.spawns.push(p.clone()); S.sky = true }
    if (!S.tunnels.length) S.tunnels = S.spawns.slice(); const home = C.player.pos.clone(); S.home = home; if (!S.booth) S.booth = home.clone();
    S.loot = Nav.flood(S.booth, 3, 30).filter((c, i) => i % 4 === 1).slice(0, 4).map(c => V(c[0] + .5, c[1], c[2] + .5)); if (!S.loot.length) S.loot = [S.booth.clone()]; this.site = S; return S },
  far(list, n, minD) { const p = C.player.pos, eye = C.player.eye(); const c = list.map(s => ({ s, d: s.distanceTo(p), v: s.distanceTo(p) < 40 && los(eye, V(s.x, s.y + 1.2, s.z)) })).filter(q => q.d > (minD || 14)); c.sort((a, b) => (a.v - b.v) || (a.d - b.d)); const out = c.slice(0, Math.max(1, n || 1)).map(q => q.s); return out.length ? out : list.slice(0, 1) },
  start(o) { o = o || {}; this.on = true; this.phase = 'calm'; this.pt = o.calm == null ? 9 : o.calm; this.stage = -1; this.tension = 0; this.dmg = 0; this.exitOpen = false; this.loops = 0; this.t = 0; this.pol = null; this.survey(); if (o.police !== false && this.site.under) this.police(); if (o.coons !== false) this.ambient(); return this },
  ambient() { const S = this.site, n = S.under ? 2 : 4; for (let i = 0; i < n; i++) { const fl = Nav.flood(i % 2 && S.routes.mezzanine && S.routes.mezzanine[0] ? S.routes.mezzanine[0] : S.home, 14, 200); if (fl.length > 20) { const c = fl[fl.length - 1 - Math.floor(Math.random() * 20)]; AI.spawn('raccoon', V(c[0] + .5, c[1], c[2] + .5)) } } },
  /* scripted: two officers pinned behind the collector booth by a patrol unit. Break the unit and they join you. */
  police(kind) { const S = this.site; if (this.pol || !S.booth) return null; const b = S.booth, cells = Nav.flood(b, 6, 80); if (cells.length < 6) return null;
    // the guard stands toward the stairs/mezzanine side; officers take the booth cells that are covered from it
    const mz = S.routes.mezzanine, gp = mz && mz.length ? mz[0].clone() : V(cells[cells.length - 1][0] + .5, cells[cells.length - 1][1], cells[cells.length - 1][2] + .5); let gpos = gp; let bd = 1e9; for (const c of Nav.flood(b, 9, 160)) { const p = V(c[0] + .5, c[1], c[2] + .5), d = p.distanceTo(b); if (d > 6.5 && d < 9.5 && Math.abs(c[1] - b.y) < .5) { const s = p.distanceTo(gp); if (s < bd) { bd = s; gpos = p } } }
    const sq = new Squad('player'), kd = kind || 'police', spots = []; for (const c of cells) { const p = V(c[0] + .5, c[1], c[2] + .5); if (p.distanceTo(b) > 4 || c[1] !== Math.round(b.y)) continue; const o = V(p.x, p.y + .75, p.z), d = V(gpos.x, gpos.y + .6, gpos.z).sub(o), L = d.length(); d.multiplyScalar(1 / L); const h = rayWorld(o, d, Math.min(L, 2.6), false); if (h) spots.push(p) }
    if (spots.length < 2) for (const c of cells.filter(c => c[1] === Math.round(b.y)).slice(1, 4)) spots.push(V(c[0] + .5, c[1], c[2] + .5)); spots.sort((x, y) => x.distanceTo(b) - y.distanceTo(b));
    const guard = AI.spawn('quad', gpos, { guard: true, yaw: Math.atan2(b.x - gpos.x, b.z - gpos.z) }); const A = [AI.spawn(kd, spots[0], { squad: sq, state: 'pinned', weapon: 'pistol', voice: 118 }), AI.spawn(kd, spots[Math.min(spots.length - 1, 2)], { squad: sq, state: 'pinned', weapon: kd === 'army' ? 'carbine' : 'pistol', voice: 172, model: 2 })].filter(Boolean);
    sq.pinners = [guard]; for (const a of A) { a.yaw = Math.atan2(gpos.x - a.pos.x, gpos.z - a.pos.z); a.know(guard, guard.pos, true); guard.know(a, a.pos, true) } guard.state = 'engage'; this.pol = { sq, guard, A }; this.log.push('police'); return this.pol },
  pack(stage) { const S = this.site, k = this.loops, list = [], add = (kind, pos, o, delay) => later(delay || 0, () => { const a = AI.spawn(kind, pos, o); if (a) a.stage = stage });
    const plat = S.routes.platform || [], mezz = S.routes.mezzanine || [], corr = S.routes.corridor || [], track = S.routes.track || [];
    if (stage === 0) { const tn = this.far(S.tunnels, 2, 18); tn.forEach((p, i) => add('drone', V(p.x, p.y + (S.sky ? 20 : 2.2), p.z), { route: (track.length ? track.concat(plat) : plat.length ? plat : [S.home.clone(), p.clone()]).slice().sort(() => Math.random() - .5), alt: S.sky ? 7 : 2.5 }, i * 16)) }
    else if (stage === 1) { const sp = this.far(S.tunnels.concat(S.spawns), 1 + (k > 0 ? 1 : 0), 20); sp.forEach((p, i) => add('quad', p, { route: (plat.concat(i ? track : [])).slice().reverse() }, i * 5)) }
    else if (stage === 2) { const hi = S.spawns.filter(p => p.y > S.booth.y - 1.5 || !S.under), sp = this.far(hi.length ? hi : S.spawns, 1, 18)[0], sq = new Squad('raider'), n = 3 + Math.min(2, k), guns = ['carbine', 'shotgun', 'pistol', 'pistol', 'carbine'];
      for (let i = 0; i < n; i++) { const c = Nav.flood(sp, 3, 20)[i * 2] || [sp.x, sp.y, sp.z]; add('raider', V(Math.floor(c[0]) + .5, c[1], Math.floor(c[2]) + .5), { squad: sq, weapon: guns[i], role: i === 1 ? 'flank' : 'rifle', loot: S.loot.slice(i % S.loot.length).concat(S.loot.slice(0, i % S.loot.length)), lootFace: S.booth }, i * .9) } }
    else { const tn = this.far(S.tunnels, 2, 16), n = 3 + Math.min(2, k); for (let i = 0; i < n; i++) { const p = tn[i % tn.length]; add('drone', V(p.x + rnd(-1, 1), p.y + (S.sky ? 20 : 2.2 + (i % 2) * .5), p.z + rnd(-.6, .6)), { route: (plat.length ? plat.concat(mezz) : [S.home.clone()]).slice().sort(() => Math.random() - .5), alt: S.sky ? 6 + i : 2.3 + (i % 2) * .5 }, i * 2.5) }
      const hi = S.spawns.filter(p => p.y > S.booth.y - 1.5 || !S.under), sp = this.far(hi.length ? hi : S.spawns, 1, 16)[0], rt = (corr.slice().reverse()).concat(mezz, plat.length ? [plat[1] || plat[0]] : [S.home.clone()]), cells = Nav.flood(sp, 6, 60), tn2 = 9 + Math.min(4, k * 2);
      for (let i = 0; i < tn2; i++) { const c = cells[(i * 3 + 1) % Math.max(1, cells.length)] || [sp.x, sp.y, sp.z]; add('thrall', V(Math.floor(c[0]) + .5, c[1], Math.floor(c[2]) + .5), { route: rt.map(p => p.clone()), anchor: sp }, 1 + i * .7) }
      if (k > 0 || (C.level && C.level.variant && C.level.variant !== 'bayview')) add('enforcer', this.far(hi.length ? hi : S.spawns, 1, 20)[0], { route: corr.concat(mezz) }, 6) } },
  force(stage) { this.stage = stage; this.pack(stage % 4); this.phase = 'build'; this.pt = 30; this.log.push('force' + stage) },
  update(dt) { if (!this.on || !this.site) return; this.t += dt; this.dmg *= Math.exp(-dt * .12); const pl = C.player;
    let eng = 0, vis = 0, host = 0; for (const a of AI.agents) { if (a.dead || a.gone) continue; if (a.kind === 'thrall') { if (a.prey && a.prey.isPlayer) { eng += .5; host++ } continue } if (!HOST.player[a.faction]) continue; host++; const m = a.threat; if (m && (m.e.isPlayer || m.e.recruited)) { eng++; if (m.vis) vis++ } }
    const tgt = clamp(.13 * eng + .12 * vis + this.dmg / 45 + (pl.hp && pl.hp() < 35 ? .2 : 0), 0, 1); this.tension = damp(this.tension, tgt, tgt > this.tension ? 1.5 : .16, dt); this.host = host; this.pt -= dt;
    // the sweep closes in: when nothing has found the player for a while, one unaware hunter is sent to check the area they are in (a rough position, never the exact one)
    this.nudgeT = eng > 0 ? 14 : (this.nudgeT == null ? 18 : this.nudgeT) - dt; if (this.nudgeT <= 0 && this.stage >= 0) { this.nudgeT = rnd(14, 22); const c = AI.agents.filter(a => !a.dead && !a.gone && HOST.player[a.faction] && !a.threat && !a.o.guard && (a.state === 'patrol' || a.state === 'idle' || (a.state === 'loot' && a.st > 25)));
      if (c.length) { const a = c.sort((x, y) => x.pos.distanceTo(pl.pos) - y.pos.distanceTo(pl.pos))[Math.floor(Math.random() * Math.min(2, c.length))], fl = Nav.flood(pl.pos, 7, 90); if (fl.length) { const q = pick(fl); a.stim = { pos: V(q[0] + .5, q[1], q[2] + .5), t: NOW, w: 2 }; this.log.push('nudge:' + a.kind) } } }
    const S = this.site; if (S.under && this.stage < 2 && pl.pos.y > S.booth.y - 1.6 && this.phase === 'calm') this.pt = Math.min(this.pt, 4);
    if (this.stage >= 3 && !this.exitOpen && (this.t - this.t3 > 40 || this.phase === 'relax')) { this.exitOpen = true; this.log.push('exit@' + this.t.toFixed(0)) }
    switch (this.phase) {
      case 'calm': if (this.pt <= 0) { if (host >= 12) { this.pt = 5; break } this.stage++; if (this.stage > 3 && this.stage % 4 === 0) this.loops++; if (this.stage === 3) this.t3 = this.t; this.pack(this.stage % 4); this.phase = 'build'; this.pt = 34; this.log.push('s' + this.stage + '@' + this.t.toFixed(0)) } break;
      case 'build': if (this.tension > .5 || this.pt <= 0) { this.phase = 'peak'; this.pt = 70; this.low = 0 } break;
      case 'peak': this.low = this.tension < .2 ? this.low + dt : 0; if (this.low > 5 || this.pt <= 0) { this.phase = 'relax'; this.pt = rnd(11, 16) } break;
      case 'relax': if (this.pt <= 0) { this.phase = 'calm'; this.pt = rnd(9, 15) } break } }
};
window.AI = AI;
})();
