// js/fp.js — DYSRONTO first-person body.
// Skinned winter-jacket arms (MakeHuman CC0 rig) on a two-bone IK, fists as the default weapon, acquired firearms
// (service pistol, pump shotgun, patrol carbine) with full hand choreography, world pickups, and the gunfire FX
// (1–2 frame muzzle flash, 40 ms light pulse, barrel smoke; no tracers).
//
// API (see the bottom of the file for the full list):
//   FP.init({ camera, scene, AU, P, hooks })      hooks: bullet(o,d,dmg,range,opt) entHit(o,d,max) damage(hit,dmg) cast(o,d,max)
//                                                 meleeWorld(point,normal,dir,force) noise(pos,r) shake(a) groundY(x,y,z) flashLight
//   FP.load(aurl) -> Promise                      arms + pistol scan
//   FP.update(dt, { moving, run, landVy, speed }) every frame while playing (uses Phys.player when present)
//   FP.attackDown()/attackUp()  FP.altDown()/altUp()  FP.reload()  FP.bash()  FP.inspect()  FP.interact()  FP.cycle(±1)  FP.select(kind)
//   FP.give(kind, ammo)  FP.spawnPickup(kind, pos, ammo)  FP.hold(object3D, opts)  FP.swing()  FP.absorb(dmg, from)
//   FP.makeFX(env) -> FX                          gunfire / impact effects module shared with the game
window.FP = (() => {
'use strict';
const T = THREE;
const V = (x, y, z) => new T.Vector3(x || 0, y || 0, z || 0), Qn = () => new T.Quaternion();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, k) => a + (b - a) * k, rnd = (a, b) => a + Math.random() * (b - a);
const ss = u => u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u), bump = (u, a, b) => u <= a || u >= b ? 0 : Math.sin((u - a) / (b - a) * Math.PI);
const rt = () => performance.now() / 1000;
let cam = null, scene = null, AU = null, P = null, H = {}, FXI = null, ready = false;

// ------------------------------------------------------------------ viewmodel projection: its own narrower field of view (the world's 78 degrees stretches arms into thin tubes),
// and depth squeezed into the nearest 12% of the range so arms never clip into walls
const VMK = 1.3;
const VMU = { amb: { value: new T.Color(.12, .13, .15) }, key: { value: new T.Color(.5, .55, .6) } }, VML = { amb: new T.Color(.12, .13, .15), key: new T.Color(.5, .55, .6), t: 0 };
const apparent = (v, out) => { out = out || V(); cam.worldToLocal(out.copy(v)); out.x *= VMK; out.y *= VMK; return cam.localToWorld(out) }; // where a viewmodel point appears to be in the world
function vm(m) {
  if (!m || m.userData.vm) return m; const k0 = m.customProgramCacheKey ? m.customProgramCacheKey() : '', old = m.onBeforeCompile;
  m.userData.vm = 1; const std = !!m.isMeshStandardMaterial;
  m.onBeforeCompile = (s, r) => { if (old) old(s, r); s.vertexShader = s.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\ngl_Position.xy *= ' + VMK.toFixed(3) + '; gl_Position.z = gl_Position.z * .12 - gl_Position.w * .88;');
    if (std) { s.uniforms.uVmAmb = VMU.amb; s.uniforms.uVmKey = VMU.key; // the level's ceiling light on the body: ambient + a soft key from above (the station lights its own surfaces analytically, so scene lights alone leave the arms black)
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uVmAmb; uniform vec3 uVmKey;').replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { vec3 vmN = inverseTransformDirection(geometry.normal, viewMatrix); float vmUp = clamp(vmN.y * .5 + .5, 0., 1.);
        vec3 vmIrr = uVmAmb * (.4 + .6 * vmUp) + uVmKey * vmUp * vmUp;
        reflectedLight.indirectDiffuse += vmIrr * BRDF_Diffuse_Lambert(material.diffuseColor);
        vec3 vmL = normalize((viewMatrix * vec4(.1, 1., .25, 0.)).xyz); float vmNL = max(dot(geometry.normal, vmL), 0.), vmNH = max(dot(geometry.normal, normalize(vmL + geometry.viewDir)), 0.);
        { vec3 vmR = inverseTransformDirection(reflect(-geometry.viewDir, geometry.normal), viewMatrix); float vmU = clamp(vmR.y * .5 + .5, 0., 1.); vec3 vmEnv = mix(uVmAmb * .6, uVmAmb * .4 + uVmKey * .5, vmU * vmU) * (1. + .6 * smoothstep(.8, 1., vmU));
          reflectedLight.indirectSpecular += vmEnv * material.specularColor * (1. - .55 * material.specularRoughness); }
        reflectedLight.directSpecular += uVmKey * vmNL * pow(vmNH, mix(90., 5., material.specularRoughness)) * mix(.5, .06, material.specularRoughness) * (material.specularColor + .04); }`) } };
  m.customProgramCacheKey = () => 'fpvm' + k0; m.needsUpdate = true; return m;
}
function vmAll(o, clone) { o.traverse(c => { if (!c.material) return; const f = m => vm(clone && !m.userData.vm ? m.clone() : m); c.material = Array.isArray(c.material) ? c.material.map(f) : f(c.material); c.frustumCulled = false; c.castShadow = false; c.renderOrder = 10 }); return o }

// ------------------------------------------------------------------ procedural textures
function cnv(n, draw) { const c = document.createElement('canvas'); c.width = c.height = n; draw(c.getContext('2d'), n); return c }
function ctex(c, srgb, rep) { const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; if (srgb) t.encoding = T.sRGBEncoding; if (rep) t.repeat.set(rep[0], rep[1]); t.anisotropy = 4; return t }
function nrmFrom(hc, k, rep) { const n = hc.width, src = hc.getContext('2d').getImageData(0, 0, n, n).data, out = cnv(n, () => {}), og = out.getContext('2d'), im = og.createImageData(n, n), d = im.data;
  const h = (x, y) => src[(((y + n) % n) * n + (x + n) % n) * 4] / 255;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const dx = (h(x + 1, y) - h(x - 1, y)) * k, dy = (h(x, y + 1) - h(x, y - 1)) * k, l = Math.hypot(dx, dy, 1), i = (y * n + x) * 4; d[i] = (-dx / l * .5 + .5) * 255; d[i + 1] = (dy / l * .5 + .5) * 255; d[i + 2] = (1 / l * .5 + .5) * 255; d[i + 3] = 255 }
  og.putImageData(im, 0, 0); return ctex(out, false, rep) }
const blot = (g, n, cnt, r0, r1, col, a) => { for (let i = 0; i < cnt; i++) { const x = Math.random() * n, y = Math.random() * n, r = rnd(r0, r1) * n; for (const [ox, oy] of [[0, 0], [n, 0], [-n, 0], [0, n], [0, -n]]) { const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r); gr.addColorStop(0, `rgba(${col},${a})`); gr.addColorStop(1, `rgba(${col},0)`); g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2) } } };
let MAT = null;
function materials() {
  if (MAT) return MAT;
  // insulated parka shell: red ripstop nylon, grimed, with quilting wrinkles
  const WR = []; for (let i = 0; i < 16; i++) { const x = rnd(0, 256), y = rnd(0, 256), a = rnd(-.5, .5), L = rnd(40, 120); WR.push([x, y, x + L * .33, y + a * L * .33 + rnd(-8, 8), x + L * .66, y + a * L * .66 + rnd(-8, 8), x + L, y + a * L]) }
  const fabH = cnv(256, (g, n) => { g.fillStyle = '#808080'; g.fillRect(0, 0, n, n); blot(g, n, 26, .06, .2, '255,255,255', .22); blot(g, n, 26, .05, .16, '0,0,0', .25);
    g.globalAlpha = .22; for (let i = 0; i < n; i += 2) { g.fillStyle = i % 16 === 0 ? '#606060' : '#747474'; g.fillRect(i, 0, 1, n); g.fillRect(0, i, n, 1) } g.globalAlpha = 1;
    g.lineWidth = 5; g.lineCap = 'round'; for (const w of WR) { g.strokeStyle = 'rgba(20,20,20,.5)'; g.beginPath(); g.moveTo(w[0], w[1]); g.bezierCurveTo(w[2], w[3], w[4], w[5], w[6], w[7]); g.stroke(); g.strokeStyle = 'rgba(235,235,235,.35)'; g.beginPath(); g.moveTo(w[0], w[1] + 6); g.bezierCurveTo(w[2], w[3] + 6, w[4], w[5] + 6, w[6], w[7] + 6); g.stroke() } });
  const fabC = cnv(256, (g, n) => { g.fillStyle = '#84201a'; g.fillRect(0, 0, n, n); blot(g, n, 30, .05, .2, '40,8,8', .35); blot(g, n, 16, .04, .14, '170,70,52', .18); blot(g, n, 10, .03, .1, '20,18,16', .3);
    g.lineWidth = 5; g.lineCap = 'round'; for (const w of WR) { g.strokeStyle = 'rgba(30,4,4,.4)'; g.beginPath(); g.moveTo(w[0], w[1]); g.bezierCurveTo(w[2], w[3], w[4], w[5], w[6], w[7]); g.stroke() } });
  // work gloves: dark split leather, scuffed pale at the wear points
  const leaH = cnv(256, (g, n) => { g.fillStyle = '#7a7a7a'; g.fillRect(0, 0, n, n); for (let i = 0; i < 2600; i++) { const x = Math.random() * n, y = Math.random() * n, r = rnd(1, 3.2); g.fillStyle = Math.random() < .5 ? 'rgba(255,255,255,.16)' : 'rgba(0,0,0,.2)'; g.beginPath(); g.arc(x, y, r, 0, 6.3); g.fill() }
    g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 1.2; for (let i = 0; i < 40; i++) { const x = Math.random() * n, y = Math.random() * n; g.beginPath(); g.moveTo(x, y); g.lineTo(x + rnd(-26, 26), y + rnd(-26, 26)); g.stroke() } });
  const leaC = cnv(256, (g, n) => { g.fillStyle = '#3a2d21'; g.fillRect(0, 0, n, n); blot(g, n, 34, .03, .12, '120,94,66', .34); blot(g, n, 30, .03, .14, '8,6,5', .45);
    g.strokeStyle = 'rgba(150,120,90,.25)'; g.lineWidth = 1; for (let i = 0; i < 60; i++) { const x = Math.random() * n, y = Math.random() * n; g.beginPath(); g.moveTo(x, y); g.lineTo(x + rnd(-14, 14), y + rnd(-14, 14)); g.stroke() } });
  const knH = cnv(64, (g, n) => { for (let x = 0; x < n; x++) { const v = Math.round(128 + 110 * Math.sin(x / n * Math.PI * 2 * 4)); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, 0, 1, n) } g.fillStyle = 'rgba(0,0,0,.25)'; for (let y = 0; y < n; y += 4) g.fillRect(0, y, n, 1) });
  MAT = {
    sleeve: new T.MeshStandardMaterial({ map: ctex(fabC, true, [4, 4]), normalMap: nrmFrom(fabH, 2.6, [4, 4]), normalScale: new T.Vector2(1, 1), roughness: .74, metalness: 0, envMapIntensity: .5 }),
    glove: new T.MeshStandardMaterial({ map: ctex(leaC, true, [6, 6]), normalMap: nrmFrom(leaH, 1.6, [6, 6]), normalScale: new T.Vector2(.7, .7), roughness: .68, metalness: 0, envMapIntensity: .45 }),
    cuff: new T.MeshStandardMaterial({ color: 0x17181b, side: T.DoubleSide, normalMap: nrmFrom(knH, 3, [5, 1]), roughness: .6, metalness: 0, envMapIntensity: .2 })
  };
  [MAT.sleeve, MAT.glove, MAT.cuff].forEach(m => { m.skinning = true; m.userData.noEnvBoost = true; vm(m) });
  return MAT;
}
let WM = null;
function wmats() {
  if (WM) return WM;
  // worn blued steel: fine drag scratches and rubbed-bright patches in colour, roughness and height
  const scr = (g, n, cnt, col, lw, L) => { for (let i = 0; i < cnt; i++) { g.strokeStyle = col; g.lineWidth = rnd(lw * .5, lw); const x = Math.random() * n, y = Math.random() * n, a = rnd(-.25, .25); g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * rnd(L * .3, L), y + Math.sin(a) * rnd(L * .3, L)); g.stroke() } };
  const stH = cnv(256, (g, n) => { g.fillStyle = '#8a8a8a'; g.fillRect(0, 0, n, n); blot(g, n, 60, .02, .1, '255,255,255', .2); blot(g, n, 60, .02, .1, '0,0,0', .25); scr(g, n, 160, 'rgba(255,255,255,.28)', 1, 46) });
  const stC = cnv(256, (g, n) => { g.fillStyle = '#b9bcc4'; g.fillRect(0, 0, n, n); blot(g, n, 50, .03, .12, '70,74,84', .5); blot(g, n, 26, .02, .07, '255,246,230', .5); scr(g, n, 120, 'rgba(255,255,255,.5)', 1.1, 40); scr(g, n, 60, 'rgba(40,30,24,.4)', 1.4, 20) });
  const rough = ctex(stH, false, [2, 2]), wear = ctex(stC, true, [2, 2]), stN = nrmFrom(stH, .5, [2, 2]);
  // walnut: long grain with pores, in colour and relief
  const wdC = cnv(256, (g, n) => { g.fillStyle = '#5c3622'; g.fillRect(0, 0, n, n); for (let i = 0; i < 220; i++) { g.strokeStyle = `rgba(${Math.random() < .5 ? '28,13,6' : '128,80,44'},${rnd(.12, .4)})`; g.lineWidth = rnd(.5, 2.6); const y = Math.random() * n; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(n * .3, y + rnd(-7, 7), n * .7, y + rnd(-7, 7), n, y); g.stroke() } blot(g, n, 10, .05, .15, '20,10,5', .35) });
  const wdH = cnv(256, (g, n) => { g.fillStyle = '#808080'; g.fillRect(0, 0, n, n); for (let i = 0; i < 260; i++) { g.strokeStyle = `rgba(${Math.random() < .6 ? '0,0,0' : '255,255,255'},${rnd(.1, .3)})`; g.lineWidth = rnd(.5, 1.6); const y = Math.random() * n; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(n * .3, y + rnd(-6, 6), n * .7, y + rnd(-6, 6), n, y); g.stroke() } });
  // polymer stipple, cut checkering (knurl), rubber ribs
  const stp = cnv(128, (g, n) => { g.fillStyle = '#707070'; g.fillRect(0, 0, n, n); for (let i = 0; i < 1500; i++) { g.fillStyle = Math.random() < .5 ? 'rgba(255,255,255,.5)' : 'rgba(0,0,0,.5)'; g.beginPath(); g.arc(Math.random() * n, Math.random() * n, rnd(.8, 1.9), 0, 6.3); g.fill() } });
  const knu = cnv(64, (g, n) => { g.fillStyle = '#404040'; g.fillRect(0, 0, n, n); for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const cx = x * 8 + 4, cy = y * 8 + 4, gr = g.createRadialGradient(cx, cy, 0, cx, cy, 5.5); gr.addColorStop(0, '#fff'); gr.addColorStop(1, '#404040'); g.fillStyle = gr; g.beginPath(); g.moveTo(cx, cy - 4); g.lineTo(cx + 4, cy); g.lineTo(cx, cy + 4); g.lineTo(cx - 4, cy); g.fill() } });
  const rib = cnv(64, (g, n) => { for (let y = 0; y < n; y++) { const v = Math.round(128 + 110 * Math.sin(y / n * Math.PI * 2 * 6)); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, y, n, 1) } });
  const S = (c, r, me, o) => new T.MeshStandardMaterial(Object.assign({ color: c, roughness: r, metalness: me, envMapIntensity: .6 }, o || {}));
  const NS = (k) => new T.Vector2(k, k);
  WM = { steel: S(0x7a7f8a, .44, .9, { roughnessMap: rough, map: wear, normalMap: stN, normalScale: NS(.35) }), blue: S(0x565c68, .4, .9, { roughnessMap: rough, map: wear, normalMap: stN, normalScale: NS(.3) }),
    edge: S(0x9aa0aa, .34, .95, { roughnessMap: rough }),                                    // rubbed-bright corners, pins and screw heads
    poly: S(0x0b0b0d, .5, .05, { normalMap: nrmFrom(stp, 1.4, [3, 3]), normalScale: NS(.3) }), stip: S(0x0a0a0c, .5, .05, { normalMap: nrmFrom(stp, 2.4, [40, 40]), normalScale: NS(.6) }),
    alu: S(0x5a5e68, .5, .75, { roughnessMap: rough, map: wear, normalMap: stN, normalScale: NS(.25) }), knurl: S(0x30333a, .5, .85, { normalMap: nrmFrom(knu, 3, [6, 3]), normalScale: NS(1) }),
    wood: S(0xffffff, .5, 0, { map: ctex(wdC, true, [1, 1]), normalMap: nrmFrom(wdH, 1.2, [1, 1]), normalScale: NS(.6) }), woodX: S(0xffffff, .5, 0, { map: ctex(wdC, true, [6, 14]), normalMap: nrmFrom(wdH, 1.2, [6, 14]), normalScale: NS(.6) }),
    rubber: S(0x08080a, .5, 0, { normalMap: nrmFrom(rib, 3, [1, 3]), normalScale: NS(1) }), brass: S(0xc8963c, .3, 1), hull: S(0x6a1512, .5, .05), bore: S(0x050506, .6, .2), bead: S(0xd8c890, .35, 1), mag: S(0x33363c, .48, .85, { roughnessMap: rough, map: wear, normalMap: nrmFrom(rib, 1.2, [1, 2]), normalScale: NS(.5) }) };
  Object.values(WM).forEach(vm); return WM;
}

// ------------------------------------------------------------------ hand poses
// A hand pose is { p: wrist position, q: orientation, F: 17 finger values }.  Orientation is given as finger direction f and
// back-of-hand direction b.  F = thumb [oppose, j1, j2, j3], index/middle/ring/pinky [mcp, pip, dip] curls (radians), spread.
const _bx = V(), _by = V(), _bz = V(), _bm = new T.Matrix4();
function qFB(f, b, out) { _bz.set(f[0], f[1], f[2]).normalize().negate(); _by.set(b[0], b[1], b[2]); _bx.crossVectors(_by, _bz).normalize(); _by.crossVectors(_bz, _bx); _bm.makeBasis(_bx, _by, _bz); return (out || Qn()).setFromRotationMatrix(_bm) }
const fg = (t, i, m, r, p, s) => Float32Array.of(t[0], t[1], t[2], t[3], i[0], i[1], i[2], m[0], m[1], m[2], r[0], r[1], r[2], p[0], p[1], p[2], s || 0);
const FG = {
  relax: fg([.25, .1, .15, .2], [.28, .4, .25], [.38, .5, .3], [.48, .55, .32], [.55, .6, .36], .02),
  open: fg([0, 0, .05, .05], [.04, .06, .04], [.03, .06, .04], [.05, .08, .05], [.08, .1, .06], .12),
  splay: fg([-.2, -.2, 0, 0], [-.12, .02, 0], [-.1, .02, 0], [-.1, .03, 0], [-.08, .04, 0], .3),
  fist: fg([.85, .35, .55, .7], [1.45, 1.7, 1.05], [1.5, 1.72, 1.05], [1.52, 1.72, 1.05], [1.55, 1.7, 1.05], 0),
  loose: fg([.6, .25, .35, .45], [1.05, 1.3, .8], [1.12, 1.35, .82], [1.18, 1.38, .84], [1.22, 1.4, .85], 0),
  grip: fg([.35, .1, .25, .3], [.35, .55, .35], [1.25, 1.5, .85], [1.3, 1.52, .85], [1.34, 1.52, .85], 0),
  trig: fg([.35, .1, .25, .3], [.6, 1.05, .5], [1.25, 1.5, .85], [1.3, 1.52, .85], [1.34, 1.52, .85], 0),
  wrap: fg([.3, .1, .2, .25], [.95, 1.15, .65], [1.0, 1.2, .68], [1.05, 1.22, .7], [1.08, 1.22, .7], .02),
  hold: fg([.15, .2, .3, .3], [.8, 1.0, .65], [.85, 1.05, .68], [.88, 1.05, .7], [.92, 1.05, .7], .03),
  pinch: fg([.7, .3, .4, .35], [.75, .95, .5], [.8, 1.0, .55], [.9, 1.05, .6], [1.0, 1.1, .6], 0),
  thumb: fg([.2, .5, .7, .6], [.5, .6, .4], [.55, .7, .4], [.6, .7, .4], [.65, .7, .4], 0),
  palm: fg([-.1, 0, .1, .1], [-.05, .12, .08], [-.05, .12, .08], [-.03, .14, .08], [0, .16, .1], .1)
};
const PK = 1 / 1.22;
function pose(p, f, b, F) { return { p: V(p[0] * PK, p[1] * PK, p[2]), q: qFB(f, b), F: typeof F === 'string' ? FG[F] : F || FG.relax } }
function mirror(o) { return { p: V(-o.p.x, o.p.y, o.p.z), q: new T.Quaternion(o.q.x, -o.q.y, -o.q.z, o.q.w), F: o.F } }
// right-hand authoring; left = mirror.  Camera space: +X right, +Y up, -Z forward.
const HP = {
  rest: pose([.215, -.315, -.33], [-.3, .2, -1], [.72, .68, .1], 'loose'),
  walkF: pose([.2, -.27, -.42], [-.25, .4, -1], [.8, .6, .1], 'loose'),
  walkB: pose([.25, -.44, -.2], [-.15, -.15, -1], [.8, .6, 0], 'loose'),
  runF: pose([.16, -.07, -.4], [-.3, 1, -.4], [1, .1, .3], 'loose'),
  runB: pose([.27, -.44, -.12], [0, -.3, -1], [1, .1, 0], 'loose'),
  guard: pose([.17, -.2, -.36], [-.3, 1, -.42], [.95, .1, -.45], 'fist'),
  guardLo: pose([.2, -.27, -.34], [-.28, .8, -.6], [.95, .1, -.4], 'fist'),
  jabWind: pose([.16, -.19, -.3], [-.2, .7, -.75], [.8, .3, -.4], 'fist'),
  jab: pose([.04, -.11, -.5], [-.06, .1, -1], [.25, 1, .05], 'fist'),
  crossWind: pose([.24, -.2, -.2], [-.2, .55, -.8], [.9, .3, -.2], 'fist'),
  cross: pose([-.02, -.095, -.54], [-.14, .08, -1], [.1, 1, .05], 'fist'),
  hookWind: pose([.36, -.16, -.24], [-.55, .35, -.75], [.3, .9, -.3], 'fist'),
  hookMid: pose([.22, -.11, -.42], [-1, .1, -.45], [0, 1, .15], 'fist'),
  hook: pose([-.07, -.1, -.42], [-1, .05, .25], [-.1, 1, .1], 'fist'),
  hayWind: pose([.37, -.04, -.2], [-.1, .75, -.65], [.9, .35, .2], 'fist'),
  hayMid: pose([.28, -.03, -.4], [-.75, .15, -.7], [.25, .95, 0], 'fist'),
  hay: pose([-.1, -.1, -.5], [-.85, -.12, -.5], [-.1, .98, -.1], 'fist'),
  hayEnd: pose([-.24, -.26, -.36], [-.9, -.4, -.1], [-.2, .9, -.3], 'fist'),
  block: pose([.085, -.05, -.3], [-.12, 1, -.16], [.5, .1, -.86], 'fist'),
  shoveWind: pose([.15, -.2, -.26], [-.05, .8, -.6], [0, .6, .8], 'palm'),
  shove: pose([.11, -.1, -.5], [-.05, .95, -.3], [0, .3, 1], 'palm'),
  look: pose([.13, -.13, -.38], [-.25, .92, -.3], [.25, -.2, -.95], 'open'),
  lookFist: pose([.13, -.13, -.38], [-.25, .92, -.3], [.25, -.2, -.95], 'fist'),
  lookBack: pose([.14, -.14, -.4], [-.3, .9, -.3], [-.2, .25, .95], 'splay'),
  tugged: pose([.1, -.2, -.4], [-.6, .5, -.62], [.5, .8, .2], 'loose'),
  tug: pose([.17, -.215, -.3], [-.95, .3, .05], [.1, .2, -1], 'pinch'),
  crackCup: pose([.02, -.2, -.4], [-.85, .5, -.1], [.2, .1, -1], 'wrap'),
  crackFist: pose([.03, -.2, -.4], [-.6, .55, -.55], [.6, .75, .25], 'fist'),
  blowA: pose([.06, -.11, -.27], [-.7, .68, -.15], [.6, .5, -.6], 'loose'),
  reach: pose([.1, -.2, -.5], [0, -.3, -1], [.3, 1, 0], 'open'),
  belt: pose([.3, -.5, -.02], [-.2, -.6, -.8], [1, 0, 0], 'pinch'),
  down: pose([.3, -.55, -.1], [0, -.3, -1], [1, .2, 0], 'relax'),
  item: pose([.24, -.27, -.42], [-.1, .35, -1], [1, .15, .1], 'wrap')
};
const HL = {}; for (const k in HP) HL[k] = mirror(HP[k]);
const _pa = { p: V(), q: Qn(), F: new Float32Array(17) };
function mix(a, b, k, out) { out = out || { p: V(), q: Qn(), F: new Float32Array(17) }; out.p.lerpVectors(a.p, b.p, k); out.q.copy(a.q).slerp(b.q, k); for (let i = 0; i < 17; i++) out.F[i] = a.F[i] + (b.F[i] - a.F[i]) * k; return out }
function cpy(a, out) { out.p.copy(a.p); out.q.copy(a.q); out.F.set(a.F); return out }
const mk = () => ({ p: V(), q: Qn(), F: new Float32Array(17) });
// keyed track: [[t, pose, ease?], ...]; pose may be a function returning a pose (live anchors)
const _ka = mk(), _kb = mk();
function track(keys, t, out) { let i = 0; while (i < keys.length - 1 && t >= keys[i + 1][0]) i++; const a = keys[i], b = keys[Math.min(keys.length - 1, i + 1)]; const pa = typeof a[1] === 'function' ? a[1]() : a[1], pb = typeof b[1] === 'function' ? b[1]() : b[1];
  if (a === b || t <= a[0]) return cpy(pa, out); let u = (t - a[0]) / (b[0] - a[0]); const e = b[2]; u = e === 'in' ? u * u : e === 'out' ? 1 - (1 - u) * (1 - u) : e === 'lin' ? u : e === 'snap' ? u * u * u : ss(u); cpy(pa, _ka); cpy(pb, _kb); return mix(_ka, _kb, u, out) }

// ------------------------------------------------------------------ arms rig + two-bone IK
const root = new T.Group(), sw = new T.Group(), armG = new T.Group(); root.add(sw, armG); root.name = 'fp-root';
const ARM_SCALE = 1.06, ARMS = {};
const SH0 = V(.235, -.3, .1); // right shoulder in camera space
function setupArms(gl) {
  armG.add(gl.scene); armG.scale.setScalar(ARM_SCALE); const M = materials(); const B = {};
  gl.scene.traverse(o => { if (o.isBone) B[o.name] = o; if (o.isSkinnedMesh) { o.material = M[o.material.name] || (/sleeve/.test(o.material.name) ? M.sleeve : M.glove); if (o.material === M.cuff || /tube/.test(o.name)) {} o.frustumCulled = false; o.renderOrder = 10; o.castShadow = false; o.receiveShadow = false } });
  const rest = b => { const p = V(); let o = b; while (o && o.isBone) { p.add(o.position); o = o.parent } return p };
  for (const s of ['l', 'r']) { const up = B['upperarm_' + s], lo = B['lowerarm_' + s], hd = B['hand_' + s], pu = rest(up), pl = rest(lo), ph = rest(hd);
    const A = ARMS[s] = { s, up, lo, hd, u0: pl.clone().sub(pu), l0: ph.clone().sub(pl), sgn: s === 'r' ? 1 : -1, cur: mk(), tgt: mk(), S: V(), Sv: V(), fingers: [], el: V(), init: false };
    A.L1 = A.u0.length() * ARM_SCALE; A.L2 = A.l0.length() * ARM_SCALE; A.u0.normalize(); A.l0.normalize();
    const f0 = rest(B['middle_01_' + s]).sub(ph).normalize(), across = rest(B['index_01_' + s]).sub(rest(B['pinky_01_' + s])).normalize();
    const n = V().crossVectors(f0, across).normalize(); if (n.y > 0) n.negate(); // palm normal: rest pose has palms down
    const back = n.clone().negate(), z = f0.clone().negate(), x = V().crossVectors(back, z).normalize(); back.crossVectors(z, x);
    A.H0i = Qn().setFromRotationMatrix(new T.Matrix4().makeBasis(x, back, z)).invert(); A.n = n; A.f0 = f0; A.across = across;
    A.knuckle = rest(B['middle_01_' + s]).sub(ph).length() * ARM_SCALE; A.S.set(SH0.x * A.sgn, SH0.y, SH0.z);
    ['thumb', 'index', 'middle', 'ring', 'pinky'].forEach((fn, fi) => { const js = [1, 2, 3].map(i => B[`${fn}_0${i}_${s}`]), ps = js.map(rest); const tail = js[2].userData && js[2].userData.tail ? V().fromArray(js[2].userData.tail) : ps[2].clone().add(ps[2].clone().sub(ps[1]));
      const ds = [ps[1].clone().sub(ps[0]), ps[2].clone().sub(ps[1]), tail.sub(ps[2])].map(d => d.normalize());
      const axes = ds.map(d => fi === 0 ? V().crossVectors(d, across.clone().multiplyScalar(-.85).addScaledVector(n, .55).normalize()).normalize() : V().crossVectors(d, n).normalize());
      A.fingers.push({ js, axes, d0: ds[0], spread: fi === 0 ? 0 : (fi - 2.2) * .5 }) }) }
  ARMS.r.cur = cpy(HP.down, mk()); ARMS.l.cur = cpy(HL.down, mk());
}
const _d = V(), _e = V(), _pp = V(), _q1 = Qn(), _q2 = Qn(), _q3 = Qn(), _qh = Qn(), _t1 = V(), _qa = Qn();
function solveArm(A, pole) {
  const c = A.cur, S = A.S; _d.subVectors(c.p, S); let dist = _d.length(); const reach = (A.L1 + A.L2) * .985;
  if (dist > reach) { S.addScaledVector(_d, (dist - reach) / dist); if (S.z < -.02) S.z = -.02; if (S.y > -.2) S.y = -.2; _d.subVectors(c.p, S); dist = _d.length(); if (dist > reach) { c.p.copy(S).addScaledVector(_d, reach / dist); _d.subVectors(c.p, S); dist = reach } } // the shoulder follows a long reach, but stays behind the lens
  dist = Math.max(dist, Math.abs(A.L1 - A.L2) + .01); _d.divideScalar(dist);
  const a = (A.L1 * A.L1 - A.L2 * A.L2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, A.L1 * A.L1 - a * a));
  _pp.copy(pole).addScaledVector(_d, -pole.dot(_d)); if (_pp.lengthSq() < 1e-6) _pp.set(0, -1, 0); _pp.normalize();
  _e.copy(S).addScaledVector(_d, a).addScaledVector(_pp, h); A.el.copy(_e);
  _q1.setFromUnitVectors(A.u0, _t1.subVectors(_e, S).normalize());                       // upper arm: swing only
  _t1.subVectors(c.p, _e).normalize().applyQuaternion(_qa.copy(_q1).invert()); _q2.setFromUnitVectors(A.l0, _t1); // forearm, local to the upper arm
  _qh.copy(c.q).multiply(A.H0i);                                                         // hand in rig space
  _q3.copy(_q1).multiply(_q2); _qa.copy(_q3).invert().multiply(_qh);                     // hand local to the forearm
  const tw = _qa.x * A.l0.x + _qa.y * A.l0.y + _qa.z * A.l0.z; let ang = 2 * Math.atan2(tw, _qa.w); if (ang > Math.PI) ang -= Math.PI * 2; if (ang < -Math.PI) ang += Math.PI * 2;
  _q3.setFromAxisAngle(A.l0, ang * .55);                                                // carry about half of the wrist roll up the forearm
  _q2.multiply(_q3); _qa.premultiply(_q3.invert());
  A.up.position.copy(S).divideScalar(ARM_SCALE); A.up.quaternion.copy(_q1); A.lo.quaternion.copy(_q2); A.hd.quaternion.copy(_qa);
  const F = c.F; A.fingers.forEach((f, fi) => { if (fi === 0) { f.js[0].quaternion.setFromAxisAngle(A.f0, F[0] * -A.sgn).multiply(_q3.setFromAxisAngle(f.axes[0], F[1])); f.js[1].quaternion.setFromAxisAngle(f.axes[1], F[2]); f.js[2].quaternion.setFromAxisAngle(f.axes[2], F[3]) }
    else { const o = 1 + fi * 3; f.js[0].quaternion.setFromAxisAngle(A.n, f.spread * F[16] * A.sgn).multiply(_q3.setFromAxisAngle(f.axes[0], F[o])); f.js[1].quaternion.setFromAxisAngle(f.axes[1], F[o + 1]); f.js[2].quaternion.setFromAxisAngle(f.axes[2], F[o + 2]) } });
}

// ------------------------------------------------------------------ audio (procedural, through the game's AU helper)
// Weapons and foley go through their own bus: soft saturation -> compressor -> the game's master, with a send into a generated
// concrete-tunnel impulse response (long, dark, with early slap-backs off the platform walls).  The same graph builds on an
// OfflineAudioContext, which is how the levels and the low end are checked (FP.renderShot).
const au = () => AU && AU.ctx ? AU : null;
function buildBus(c, dest) {
  const nb = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), nd = nb.getChannelData(0); let br = 0; for (let i = 0; i < nd.length; i++) { const w = Math.random() * 2 - 1; br = .97 * br + .03 * w; nd[i] = w * .5 + br * 2 }
  const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 5; comp.attack.value = .003; comp.release.value = .18;
  const sat = c.createWaveShaper(), cv = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; cv[i] = Math.tanh(x * 1.6) / Math.tanh(1.6) } sat.curve = cv; sat.oversample = '2x';
  const bus = c.createGain(); bus.gain.value = .8; const lim = c.createGain(); lim.gain.value = .82; bus.connect(sat); sat.connect(comp); comp.connect(lim); lim.connect(dest);
  // impulse response: 3.4 s, energy ~ exp decay, high end dies first, discrete early reflections
  const L = Math.floor(c.sampleRate * 3.4), ir = c.createBuffer(2, L, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const x = ir.getChannelData(ch); let lp = 0, lp2 = 0; for (let i = 0; i < L; i++) { const t = i / c.sampleRate, k = Math.min(.5, .32 * Math.exp(-t * 2.2) + .035); lp += ((Math.random() * 2 - 1) - lp) * k; lp2 += (lp - lp2) * .5; x[i] = lp2 * Math.exp(-t * 1.9) * 3.2 * Math.min(1, t * 90) }
    for (const [ms, g] of [[19, .5], [37, -.42], [61, .34], [97, -.26], [151, .2], [233, -.14]]) { const i0 = Math.floor((ms + ch * 3) / 1000 * c.sampleRate); for (let k2 = 0; k2 < 90; k2++) x[i0 + k2] += g * (Math.random() * 2 - 1) * (1 - k2 / 90) } }
  const rev = c.createConvolver(); rev.buffer = ir; const send = c.createGain(); send.gain.value = 1; const ret = c.createGain(); ret.gain.value = .62; send.connect(rev); rev.connect(ret); ret.connect(comp);
  return { ctx: c, bus, send, nb };
}
let BUS = null; const bus = () => { const a = au(); if (!a) return null; if (!BUS || BUS.ctx !== a.ctx) BUS = buildBus(a.ctx, a.out); return BUS };
function nz(B, t0, dur, f0, f1, q, gain, type, wet) { const c = B.ctx, src = c.createBufferSource(); src.buffer = B.nb; src.playbackRate.value = rnd(.8, 1.2); const f = c.createBiquadFilter(); f.type = type || 'lowpass'; f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(Math.max(25, f1), t0 + dur); f.Q.value = q || 1; const g = c.createGain(); g.gain.setValueAtTime(.0001, t0); g.gain.linearRampToValueAtTime(gain, t0 + .0015); g.gain.exponentialRampToValueAtTime(.0001, t0 + dur); src.connect(f); f.connect(g); g.connect(B.bus); if (wet) { const w = c.createGain(); w.gain.value = wet; g.connect(w); w.connect(B.send) } src.start(t0, rnd(0, 1.5)); src.stop(t0 + dur + .05) }
function tn(B, t0, dur, f0, f1, gain, type, wet) { const c = B.ctx, o = c.createOscillator(); o.type = type || 'sine'; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(Math.max(18, f1), t0 + dur); const g = c.createGain(); g.gain.setValueAtTime(.0001, t0); g.gain.linearRampToValueAtTime(gain, t0 + .002); g.gain.exponentialRampToValueAtTime(.0001, t0 + dur); o.connect(g); g.connect(B.bus); if (wet) { const w = c.createGain(); w.gain.value = wet; g.connect(w); w.connect(B.send) } o.start(t0); o.stop(t0 + dur + .05) }
// one gunshot = sub thump + body punch + crack + action + tunnel tail, with a little random pitch per shot
const SHOT = { pistol: { sub: [64, 38, .16, 1], body: [210, 85, .11, .7], crack: [.013, .9, 6500], mech: .16, wet: .5 }, shotgun: { sub: [50, 28, .3, 1.5], body: [150, 55, .22, 1.05], crack: [.022, .55, 4200], mech: 0, wet: .8, boom: 1 }, carbine: { sub: [70, 42, .13, .9], body: [250, 105, .085, .7], crack: [.009, 1.7, 9500], mech: .2, wet: .6, snap: 1 } };
function shotAt(B, kind, t0) { const K = SHOT[kind] || SHOT.pistol, p = 1 + rnd(-.045, .045);
  tn(B, t0, K.sub[2], K.sub[0] * p, K.sub[1] * p, K.sub[3], 'sine', .12); nz(B, t0, K.sub[2] * .8, 110, 40, .7, K.sub[3] * .7, 'lowpass', .1);             // sub-bass thump
  tn(B, t0, K.body[2], K.body[0] * p, K.body[1] * p, K.body[3], 'triangle', K.wet * .6); nz(B, t0, K.body[2] * 1.4, 520 * p, 110, .8, K.body[3], 'bandpass', K.wet); // body punch
  nz(B, t0, K.crack[0], K.crack[2] * p, K.crack[2] * .5, .6, K.crack[1], 'highpass', K.wet * .5); tn(B, t0, .004, 3200, 900, .25, 'square');                   // crack transient
  if (K.snap) nz(B, t0 + .001, .03, 11000, 5000, 1.2, 1.1, 'bandpass', .5); if (K.boom) { tn(B, t0 + .004, .42, 84 * p, 30, .9, 'sine', .3); nz(B, t0, .3, 1800, 120, .6, .7, 'lowpass', .9) }
  nz(B, t0 + .012, .5 + K.wet * .4, 900, 90, .5, .22 * K.wet, 'lowpass', 1.2);                                                                            // the room answering
  if (K.mech) { nz(B, t0 + .034, .03, 3400, 1500, 4, K.mech, 'bandpass'); tn(B, t0 + .034, .05, 300, 130, K.mech * .8, 'triangle'); nz(B, t0 + .075, .035, 2600, 1100, 4, K.mech * 1.2, 'bandpass'); tn(B, t0 + .075, .06, 170, 70, K.mech * 1.2) } }
// offline render of one shot through the full bus: peak, RMS, share of energy below 120 Hz and between 120-400 Hz, clipping count
async function renderShot(kind, n) { const sr = 44100, oc = new OfflineAudioContext(1, sr * 2, sr), B = buildBus(oc, oc.destination); for (let i = 0; i < (n || 1); i++) shotAt(B, kind, .05 + i * .22); const buf = await oc.startRendering(), x = buf.getChannelData(0);
  let peak = 0, clip = 0, sum = 0; for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > peak) peak = a; if (a >= .999) clip++; sum += x[i] * x[i] }
  const N = 32768, re = new Float32Array(N), im = new Float32Array(N); for (let i = 0; i < N; i++) re[i] = x[i] * (.5 - .5 * Math.cos(2 * Math.PI * i / N)); // radix-2 FFT of the first 0.74 s
  for (let i = 0, j = 0; i < N; i++) { if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t } let m = N >> 1; while (m >= 1 && j & m) { j ^= m; m >>= 1 } j |= m }
  for (let len = 2; len <= N; len <<= 1) { const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang); for (let i = 0; i < N; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr; re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t } } }
  let lo = 0, mid = 0, hi = 0, tot = 0; for (let k = 1; k < N / 2; k++) { const f = k * sr / N, e = re[k] * re[k] + im[k] * im[k]; tot += e; if (f < 120) lo += e; else if (f < 400) mid += e; else if (f > 2000) hi += e }
  let tail = 0; for (let i = Math.floor(sr * .8); i < Math.floor(sr * 1.3); i++) tail += x[i] * x[i]; return { kind, peak: +peak.toFixed(3), clipped: clip, rms: +Math.sqrt(sum / x.length).toFixed(4), below120: +(lo / tot).toFixed(3), band120_400: +(mid / tot).toFixed(3), above2k: +(hi / tot).toFixed(3), tailRms_0p8_1p3s: +Math.sqrt(tail / (sr * .5)).toFixed(4) } }
const SND = {
  n(t, dur, f0, f1, q, g, type, wet) { const B = bus(); if (B) nz(B, B.ctx.currentTime + t, dur, f0, f1, q, g, type, wet == null ? .25 : wet) },
  o(t, dur, f0, f1, g, type, wet) { const B = bus(); if (B) tn(B, B.ctx.currentTime + t, dur, f0, f1, g, type, wet == null ? .15 : wet) },
  thud(t, g, f) { this.o(t, .16, (f || 95) * rnd(.93, 1.07), 40, g, 'sine', .3); this.n(t, .09, 420, 90, .8, g * .7, 'lowpass', .3) },                     // weight under a clack
  clack(t, g, f) { this.n(t, .035, (f || 3200) * rnd(.9, 1.1), 1200, 4, g, 'bandpass', .5); this.o(t, .03, 1400 * rnd(.9, 1.1), 600, g * .25, 'square', .3); this.thud(t, g * .9, 120) },
  whoosh(g) { this.n(0, .17, 500, 2600, 1.1, .2 * g, 'bandpass'); this.n(.02, .12, 2600, 900, .8, .07 * g, 'bandpass') },
  cloth(g) { this.n(0, .22, 1500, 600, .7, .06 * (g || 1), 'bandpass'); this.n(.1, .1, 3200, 1800, 2, .03 * (g || 1), 'bandpass') },
  hit(h) { this.thud(0, h ? 1 : .7, 85); this.o(0, .13, 120, 45, .95); this.n(0, .07, 1900, 300, 1, .6); this.n(0, .02, 5200, 2200, 2, .22, 'bandpass'); this.n(.012, .05, 700, 200, 1.5, .4); if (h) { this.o(0, .3, 72, 28, 1); this.n(0, .2, 900, 110, .8, .65); this.n(.03, .04, 3000, 1200, 3, .25, 'bandpass') } },
  wall(h) { this.o(0, .1, 170, 70, .6); this.n(0, .06, 1300, 400, 2, .45, 'bandpass'); this.n(0, .015, 4000, 2500, 4, .15, 'bandpass'); if (h) this.o(0, .2, 90, 40, .6) },
  block() { this.o(0, .1, 140, 60, .7); this.n(0, .09, 1000, 250, 1, .5) },
  knuckle() { for (let i = 0; i < 4; i++) this.n(i * .075 + rnd(0, .02), .014, 3400, 1700, 7, .13, 'bandpass') },
  creak() { this.n(0, .16, 900, 1400, 6, .05, 'bandpass'); this.n(.09, .12, 1300, 800, 7, .04, 'bandpass') },
  breath() { this.n(0, .5, 900, 500, 1.2, .05, 'bandpass'); this.n(.6, .7, 700, 400, 1.2, .06, 'bandpass') },
  dry() { this.o(0, .025, 2300, 1500, .12, 'square'); this.n(0, .02, 5000, 2500, 5, .16, 'bandpass'); this.thud(0, .12, 160) },
  slideB() { this.clack(0, .3, 4600); this.n(.01, .06, 2600, 1200, 3, .12, 'bandpass') },
  slideF() { this.clack(0, .55, 3400); this.thud(0, .55, 110); this.n(.02, .1, 900, 400, 6, .08, 'bandpass') },
  magOut() { this.clack(0, .26, 4000); this.n(.04, .12, 1700, 600, 2, .14, 'bandpass') },
  magIn() { this.n(0, .05, 2400, 900, 3, .3, 'bandpass'); this.clack(.035, .5, 2800); this.thud(.035, .6, 100) },
  magTap() { this.thud(0, .75, 85); this.n(0, .05, 1500, 400, 2, .3) },
  magFloor(heavy) { this.thud(0, heavy ? .6 : .45, 150); this.n(0, .07, 2600, 700, 3, .3, 'bandpass', .6); this.o(0, .06, heavy ? 900 : 1500, 500, .12, 'triangle', .5); this.n(.11, .05, 2200, 800, 3, .14, 'bandpass', .6); this.thud(.11, .2, 170) },
  pumpB() { this.n(0, .09, 2000, 700, 3, .5, 'bandpass', .5); this.clack(.05, .55, 2400); this.thud(.05, .7, 95) },
  pumpF() { this.n(0, .07, 2600, 1000, 3, .5, 'bandpass', .5); this.clack(.045, .65, 3000); this.thud(.045, .85, 80) },
  shellIn() { this.n(0, .04, 2600, 1200, 4, .26, 'bandpass'); this.clack(.06, .4, 3200); this.thud(.06, .4, 130) },
  shellGrab() { this.n(0, .05, 2200, 900, 3, .14, 'bandpass'); this.o(0, .03, 700, 400, .08, 'triangle') },
  boltF() { this.clack(0, .7, 3600); this.thud(0, .9, 90); this.n(.03, .14, 900, 500, 8, .12, 'bandpass', .6) },
  charge() { this.clack(0, .4, 2800); this.n(.02, .1, 2200, 900, 3, .2, 'bandpass'); this.clack(.15, .7, 3600); this.thud(.15, .8, 90) },
  grab() { this.n(0, .08, 1800, 700, 2, .2, 'bandpass'); this.thud(.02, .2, 150) },
  tink(k) { const f = k === '12ga' ? 1500 : rnd(3800, 5200); this.o(0, .09, f, f * .8, k === '12ga' ? .07 : .05, 'triangle', .8); this.o(.07, .06, f * 1.07, f * .85, .025, 'triangle', .8); if (k === '12ga') this.n(0, .05, 1200, 500, 2, .12, 'bandpass', .5) },
  foot(v) { this.thud(0, .16 * v, 78); this.n(0, .05, 700, 200, 1, .06 * v, 'lowpass', .3) },
  land(v) { this.thud(0, .55 * v, 62); this.n(0, .14, 600, 120, .8, .3 * v, 'lowpass', .4); this.cloth(1.2) },
  shot(k) { const B = bus(); if (B) shotAt(B, k === 'shotgun' || k === 'carbine' ? k : 'pistol', B.ctx.currentTime) }
};

// ------------------------------------------------------------------ weapon models (weapon space: -Z along the bore, +Y up, origin at the firing-hand grip)
const mesh = (g, m, p, x, y, z) => { const o = new T.Mesh(g, m); o.position.set(x || 0, y || 0, z || 0); p.add(o); return o };
const box = (p, m, w, h, d, x, y, z) => mesh(new T.BoxGeometry(w, h, d), m, p, x, y, z);
const cylZ = (p, m, r1, r2, len, x, y, z, seg) => { const g = new T.CylinderGeometry(r1, r2, len, seg || 14); g.rotateX(-Math.PI / 2); return mesh(g, m, p, x, y, z) }; // r1 = front (-Z) radius
function ext(p, m, pts, w, bev) { const s = new T.Shape(); pts.forEach((q, i) => i ? s.lineTo(q[0], q[1]) : s.moveTo(q[0], q[1])); s.closePath();
  const b = bev || 0, g = new T.ExtrudeGeometry(s, { depth: w - b * 2, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelSegments: 2, steps: 1 }); g.translate(0, 0, -(w - b * 2) / 2); g.rotateY(-Math.PI / 2); return mesh(g, m, p) } // profile in (z, y)
function anchor(p, name, pos, f, b) { const o = new T.Object3D(); o.position.set(pos[0], pos[1], pos[2]); if (f) qFB(f, b, o.quaternion); o.name = name; p.add(o); (p.userData.anchors || (p.userData.anchors = {}))[name] = o; return o }
let PISTOL_SRC = null;
function buildPistol() {
  const M = wmats(), g = new T.Group(), U = g.userData = { anchors: {}, kind: 'pistol' };
  const slide = new T.Group(); g.add(slide); U.slide = slide;
  if (PISTOL_SRC) { // scanned service pistol, 216 mm long; split into frame and slide by triangle position
    const mk2 = () => { const sp = PISTOL_SRC.clone(true); sp.rotation.y = Math.PI / 2; const w = new T.Group(); w.add(sp); const bb = new T.Box3().setFromObject(w), sz = bb.getSize(V()); w.scale.setScalar(.238 / Math.max(sz.x, sz.y, sz.z)); w.updateMatrixWorld(true); const b2 = new T.Box3().setFromObject(w); w.position.set(-(b2.min.x + b2.max.x) / 2, .0375 - b2.max.y, .064 - b2.max.z); w.updateMatrixWorld(true); return w };
    const fr = mk2(), sl = mk2(); g.add(fr); slide.add(sl);
    const split = (w, keepSlide) => w.traverse(o => { if (!o.isMesh) return; const geo = o.geometry, pos = geo.attributes.position, k = pos.normalized ? 1 / (pos.array instanceof Int16Array ? 32767 : pos.array instanceof Int8Array ? 127 : pos.array instanceof Uint16Array ? 65535 : 255) : 1, idx = geo.index.array, out = [], a = V();
      const P3 = i => a.set(pos.getX(i) * k, pos.getY(i) * k, pos.getZ(i) * k).applyMatrix4(o.matrixWorld);
      for (let i = 0; i < idx.length; i += 3) { let cy = 0, cz = 0; for (let j = 0; j < 3; j++) { const q = P3(idx[i + j]); cy += q.y / 3; cz += q.z / 3 } const isS = cy > .0095 && cz > -.078 || cy > .0225 && cz > -.11; if (isS === keepSlide) out.push(idx[i], idx[i + 1], idx[i + 2]) }
      const g2 = geo.clone(); g2.setIndex(out); o.geometry = g2; o.material = vm(o.material.clone()); o.material.envMapIntensity = .5; o.material.color.multiplyScalar(.95); o.frustumCulled = false; o.renderOrder = 10 });
    split(fr, false); split(sl, true);
  } else { box(g, M.blue, .03, .03, .15, 0, .005, -.03); ext(g, M.wood, [[.02, .01], [.058, -.1], [.02, -.105], [-.012, .0]], .03, .004); box(slide, M.blue, .03, .026, .16, 0, .021, -.035); cylZ(g, M.steel, .007, .007, .05, 0, .02, -.14) }
  
  const mag = new T.Group(); g.add(mag); U.mag = mag; U.magHome = V(0, -.036, .03); mag.position.copy(U.magHome); mag.rotation.x = .3; mag.userData.home = { parent: g, p: U.magHome.clone(), r: mag.rotation.clone() }; rbox(mag, M.mag, .02, .118, .03, 0, 0, 0, .003); rbox(mag, M.steel, .026, .007, .042, 0, -.062, -.002, .002); for (let i = 0; i < 6; i++) for (const sx of [-1, 1]) pinX(mag, M.bore, .0016, sx * .0096, -.04 + i * .014, .004, .002); box(mag, M.brass, .008, .005, .018, 0, .0585, -.004);
  anchor(g, 'gripR', [.026, -.05, .135], [-.08, .3, -1], [1, .12, -.06]); anchor(g, 'gripL', [-.07, -.095, .09], [.52, .3, -.82], [-.8, -.25, -.55]);
  anchor(g, 'muzzle', [0, .0237, -.178]); anchor(g, 'port', [0, .038, -.03]); anchor(g, 'magwell', [-.03, -.165, .1], [.45, .8, -.42], [-.8, .3, -.5]); anchor(g, 'magOut', [-.045, -.3, .15], [.45, .8, -.42], [-.8, .3, -.5]);
  anchor(slide, 'rack', [-.05, .06, .09], [.8, -.45, -.4], [-.3, .5, -.85]);
  U.sightY = .0455; U.len = .24; return g;
}
// chamfered box: rounded-rectangle section (x, y) extruded along z with a bevel, so every edge catches a highlight
function rbox(p, m, w, h, d, x, y, z, r) { r = Math.min(r == null ? .003 : r, w / 2 - .0004, h / 2 - .0004, d / 2 - .0004); const b = r * .7, hw = w / 2 - b, hh = h / 2 - b, s = new T.Shape(); s.moveTo(-hw + r, -hh); s.lineTo(hw - r, -hh); s.quadraticCurveTo(hw, -hh, hw, -hh + r); s.lineTo(hw, hh - r); s.quadraticCurveTo(hw, hh, hw - r, hh); s.lineTo(-hw + r, hh); s.quadraticCurveTo(-hw, hh, -hw, hh - r); s.lineTo(-hw, -hh + r); s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  const g = new T.ExtrudeGeometry(s, { depth: d - b * 2, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 2, curveSegments: 3, steps: 1 }); g.translate(0, 0, -(d - b * 2) / 2); return mesh(g, m, p, x, y, z) }
const pinX = (p, m, r, x, y, z, len) => { const g = new T.CylinderGeometry(r, r, len || .004, 10); g.rotateZ(Math.PI / 2); return mesh(g, m, p, x, y, z) }; // pin / screw head on a side face
function screw(p, M, r, x, y, z) { const sg = x > 0 ? 1 : -1; pinX(p, M.edge, r, x, y, z, .003); box(p, M.bore, .0012, r * 1.5, r * .32, x + sg * .0012, y, z) }
function buildShotgun() {
  const M = wmats(), g = new T.Group(), U = g.userData = { anchors: {}, kind: 'shotgun' };
  // receiver: machined steel, rounded top, ejection port on the right, loading port below, cross pins, tang safety
  rbox(g, M.blue, .037, .05, .2, 0, .044, -.085, .004); { const t = new T.CylinderGeometry(.0185, .0185, .2, 18, 1, false, -Math.PI / 2, Math.PI); t.rotateX(-Math.PI / 2); t.rotateZ(0); mesh(t, M.blue, g, 0, .067, -.085) }
  box(g, M.bore, .004, .02, .064, .0172, .056, -.1); box(g, M.bore, .025, .003, .074, 0, .0185, -.115); rbox(g, M.steel, .021, .003, .05, 0, .0198, -.125, .001);                 // ports + shell lifter
  [[-.03, .034], [-.075, .03], [-.15, .04]].forEach(([z, y]) => { pinX(g, M.edge, .0032, .0188, y, z, .002); pinX(g, M.edge, .0032, -.0188, y, z, .002) }); screw(g, M, .0038, .0189, .05, -.045);
  rbox(g, M.knurl, .011, .005, .016, 0, .089, .004, .0015); rbox(g, M.steel, .006, .01, .012, 0, .026, -.01, .0015).rotation.x = -.5;                                               // safety, action release
  // trigger guard + trigger
  { const t = new T.TorusGeometry(.021, .0034, 8, 18, Math.PI); t.rotateY(Math.PI / 2); t.rotateX(Math.PI); t.scale(1.25, 1, 1.2); mesh(t, M.blue, g, 0, .019, -.03); const tr = rbox(g, M.steel, .0055, .022, .006, 0, .009, -.026, .002); tr.rotation.x = .35; U.trigger = tr }
  // walnut stock with a ribbed rubber recoil pad and sling stud
  U.stock = [ext(g, M.woodX, [[.015, .074], [.06, .06], [.12, .05], [.36, .03], [.365, -.088], [.34, -.092], [.2, -.045], [.11, -.012], [.07, -.022], [.045, -.014], [.015, .02]], .04, .009),
    ext(g, M.rubber, [[.366, .032], [.39, .03], [.39, -.09], [.366, -.088]], .041, .006)]; ext(g, M.poly, [[.362, .032], [.367, .032], [.367, -.089], [.362, -.089]], .0415, .001); pinX(g, M.edge, .004, 0, -.07, .3, .012).rotation.z = Math.PI / 2;
  // 470 mm cylinder-bore barrel, brass bead, crowned muzzle; magazine tube, cap with detent, barrel clamp
  cylZ(g, M.blue, .0108, .0113, .47, 0, .069, -.42, 18); cylZ(g, M.edge, .0109, .0109, .003, 0, .069, -.6545, 18); cylZ(g, M.bore, .0092, .0092, .004, 0, .069, -.6548, 14); mesh(new T.SphereGeometry(.0028, 10, 8), M.bead, g, 0, .0815, -.645); cylZ(g, M.blue, .004, .004, .006, 0, .08, -.645, 8).rotation.x = Math.PI / 2;
  cylZ(g, M.blue, .0125, .0125, .4, 0, .042, -.385, 18); cylZ(g, M.knurl, .0135, .0135, .024, 0, .042, -.593, 18); cylZ(g, M.edge, .006, .009, .006, 0, .042, -.607, 12); rbox(g, M.blue, .014, .036, .016, 0, .0555, -.565, .003); pinX(g, M.edge, .0028, .0075, .055, -.565, .002);
  // pump: walnut forend with cut finger grooves on twin steel action bars; travels 95 mm
  const pump = new T.Group(); g.add(pump); U.pump = pump; { const f = new T.CylinderGeometry(.0235, .0252, .2, 20); f.rotateX(-Math.PI / 2); f.scale(1, 1.12, 1); mesh(f, M.woodX, pump, 0, .038, -.4); for (let i = 0; i < 10; i++) { const r = new T.TorusGeometry(.0246, .0024, 6, 22); r.scale(1, 1.12, 1); mesh(r, M.woodX, pump, 0, .038, -.325 - i * .0165) }
    cylZ(pump, M.blue, .0262, .0262, .006, 0, .038, -.302, 20).scale.y = 1.12; cylZ(pump, M.blue, .0245, .0245, .006, 0, .038, -.498, 20).scale.y = 1.12;
    rbox(pump, M.steel, .003, .008, .2, .0128, .05, -.26, .001); rbox(pump, M.steel, .003, .008, .2, -.0128, .05, -.26, .001); anchor(pump, 'gripL', [-.045, -.045, -.31], [.62, .5, -.6], [-.5, -.72, -.5]) }
  const bolt = rbox(g, M.edge, .003, .017, .05, .0165, .056, -.095, .001); U.bolt = bolt; U.boltZ = -.095; box(bolt, M.bore, .0012, .006, .012, .001, 0, -.012);
  // side saddle on the left of the receiver: four spare shells, brass up
  const sad = new T.Group(); g.add(sad); U.saddle = sad; rbox(sad, M.poly, .008, .03, .1, -.0225, .046, -.085, .002); U.saddleShells = []; for (let i = 0; i < 4; i++) { const sh = new T.Group(); sad.add(sh); sh.position.set(-.031, .046, -.05 - i * .0235); sh.rotation.x = Math.PI / 2; cylZ(sh, M.hull, .0098, .0098, .05, 0, 0, -.008, 12); cylZ(sh, M.brass, .0102, .0102, .014, 0, 0, .024, 12); U.saddleShells.push(sh) }
  const shell = new T.Group(); g.add(shell); U.shell = shell; shell.visible = false; shell.userData.home = { parent: g, p: V(), r: new T.Euler() }; cylZ(shell, M.hull, .0098, .0098, .05, 0, 0, -.008, 12); cylZ(shell, M.brass, .0102, .0102, .014, 0, 0, .024, 12); cylZ(shell, M.edge, .003, .003, .001, 0, 0, .0315, 8);
  anchor(g, 'gripR', [.03, -.045, .135], [-.1, .48, -1], [1, .2, -.05]); anchor(g, 'muzzle', [0, .069, -.66]); anchor(g, 'port', [.02, .056, -.1]); anchor(g, 'loadport', [-.005, -.02, -.03], [.06, .16, -1], [-.3, -1, 0]); anchor(g, 'chamber', [.012, -.03, -.035], [.5, .62, -.62], [.45, -.85, -.25]);
  anchor(g, 'saddle', [-.1, .0, -.01], [.75, .5, -.45], [-.6, .3, -.75]);
  U.sightY = .092; U.len = 1.0; return g;
}
function buildCarbine() {
  const M = wmats(), g = new T.Group(), U = g.userData = { anchors: {}, kind: 'carbine' };
  // lower receiver: forged aluminium, magazine well with a flared mouth, take-down and pivot pins, selector, magazine catch, bolt catch
  rbox(g, M.alu, .032, .036, .19, 0, .03, -.06, .004); ext(g, M.alu, [[-.075, .015], [-.14, .015], [-.147, -.046], [-.079, -.036]], .031, .003); ext(g, M.alu, [[-.076, -.03], [-.148, -.04], [-.15, -.048], [-.076, -.038]], .034, .002);
  pinX(g, M.edge, .0036, .0165, .04, .02, .003); pinX(g, M.edge, .0036, -.0165, .04, .02, .003); pinX(g, M.edge, .0036, .0165, .036, -.145, .003); pinX(g, M.edge, .0036, -.0165, .036, -.145, .003);
  { const sel = rbox(g, M.steel, .004, .007, .022, -.0175, .034, -.012, .0015); sel.rotation.x = .5; pinX(g, M.edge, .005, -.0168, .034, -.004, .003); rbox(g, M.knurl, .004, .011, .009, .0175, .03, -.088, .001); rbox(g, M.steel, .0045, .018, .011, -.018, .05, -.07, .0015) }
  // stippled pistol grip, trigger guard, curved trigger
  ext(g, M.stip, [[.008, .012], [.038, .012], [.08, -.086], [.04, -.097], [.02, -.04], [.002, -.016]], .029, .007); rbox(g, M.alu, .009, .0035, .062, 0, -.023, -.04, .0012); { const tr = rbox(g, M.steel, .0055, .024, .006, 0, .001, -.03, .002); tr.rotation.x = .3; U.trigger = tr }
  // upper receiver: flat-top rail, forward assist, brass deflector, ejection port with its dust cover open, charging handle
  rbox(g, M.alu, .034, .034, .2, 0, .064, -.065, .004); cylZ(g, M.alu, .0172, .0172, .2, 0, .08, -.065, 18);
  rbox(g, M.alu, .017, .005, .178, 0, .0955, -.055, .001); for (let i = 0; i < 12; i++) rbox(g, M.alu, .0212, .0062, .0066, 0, .1, .025 - i * .0145, .0012);
  cylZ(g, M.steel, .0062, .0062, .03, .022, .074, .0, 10); cylZ(g, M.knurl, .0075, .0075, .008, .022, .074, .018, 10); ext(g, M.alu, [[-.025, .058], [-.04, .058], [-.04, .074]], .008, .001).position.x = .019;
  rbox(g, M.bore, .003, .02, .06, .0165, .068, -.075, .001); rbox(g, M.alu, .003, .017, .06, .0192, .05, -.075, .001).rotation.z = -.5; const bolt = rbox(g, M.edge, .003, .016, .048, .0158, .068, -.081, .001); U.bolt = bolt; U.boltZ = -.081;
  const ch = new T.Group(); g.add(ch); U.charge = ch; rbox(ch, M.steel, .046, .0065, .015, 0, .0905, .043, .002); rbox(ch, M.steel, .012, .008, .03, 0, .089, .03, .002); rbox(ch, M.knurl, .01, .007, .012, -.024, .0905, .041, .002);
  // receiver extension, castle nut, six-position stock with rubber pad
  cylZ(g, M.alu, .0145, .0145, .2, 0, .072, .135, 16); cylZ(g, M.knurl, .0175, .0175, .012, 0, .072, .042, 16); ext(g, M.poly, [[.1, .092], [.245, .092], [.25, -.03], [.225, -.036], [.17, .05], [.1, .054]], .034, .006); ext(g, M.rubber, [[.247, .093], [.258, .09], [.262, -.03], [.251, -.032]], .035, .003); rbox(g, M.poly, .008, .01, .03, 0, .05, .135, .002);
  // 368 mm barrel, ribbed handguard with heat slots and delta ring, front sight tower with post, bayonet lug, sling swivel, birdcage flash hider
  cylZ(g, M.steel, .0085, .0093, .37, 0, .08, -.35, 14); cylZ(g, M.alu, .0182, .0165, .014, 0, .08, -.171, 16);
  { const h = new T.CylinderGeometry(.0225, .0262, .17, 16); h.rotateX(-Math.PI / 2); mesh(h, M.poly, g, 0, .078, -.262); for (let i = 0; i < 7; i++) { const r = new T.TorusGeometry(.0248 - i * .0005, .0022, 6, 20); mesh(r, M.poly, g, 0, .078, -.2 - i * .021) }
    for (const sx of [-1, 1]) for (let i = 0; i < 6; i++) { box(g, M.bore, .002, .004, .011, sx * .0178, .0955 - i * .0001, -.2105 - i * .021); box(g, M.bore, .002, .004, .011, sx * .0178, .0605, -.2105 - i * .021) } cylZ(g, M.alu, .0215, .0215, .008, 0, .078, -.351, 16) }
  ext(g, M.steel, [[-.357, .07], [-.385, .07], [-.379, .128], [-.37, .128]], .013, .002); rbox(g, M.steel, .0032, .013, .0032, 0, .134, -.3745, .0008); for (const sx of [-1, 1]) ext(g, M.steel, [[-.366, .126], [-.383, .126], [-.381, .142], [-.37, .142]], .0025, .0005).position.x = sx * .0075;
  rbox(g, M.steel, .01, .008, .022, 0, .066, -.39, .002); { const t = new T.TorusGeometry(.007, .0016, 6, 12); mesh(t, M.steel, g, 0, .056, -.372) }
  cylZ(g, M.steel, .011, .0105, .045, 0, .08, -.556, 12); cylZ(g, M.bore, .0046, .0046, .004, 0, .08, -.5795, 10); for (let i = 0; i < 5; i++) { const a = (i - 2) * 1.05; box(g, M.bore, .0036, .0036, .026, Math.sin(a) * .0102, .08 + Math.cos(a) * .0102, -.558) } cylZ(g, M.edge, .0112, .0112, .002, 0, .08, -.5335, 12);
  // rear back-up sight: aperture between protective ears, windage knob
  rbox(g, M.steel, .026, .012, .03, 0, .108, .02, .002); { const t = new T.TorusGeometry(.005, .0022, 8, 14); mesh(t, M.steel, g, 0, .1265, .02); rbox(g, M.steel, .004, .012, .006, .0085, .121, .02, .001); rbox(g, M.steel, .004, .012, .006, -.0085, .121, .02, .001); pinX(g, M.knurl, .005, .016, .112, .02, .005) }
  // 30-round magazine: curved steel body with pressed ribs, floorplate, a round showing at the lips
  const mag = new T.Group(); g.add(mag); U.mag = mag; U.magHome = V(0, 0, 0); mag.userData.home = { parent: g, p: V(), r: new T.Euler() }; ext(mag, M.mag, [[-.082, .012], [-.14, .012], [-.148, -.06], [-.166, -.16], [-.11, -.168], [-.094, -.065]], .024, .003); ext(mag, M.poly, [[-.106, -.166], [-.17, -.158], [-.172, -.168], [-.108, -.177]], .027, .002);
  for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) { const r = box(mag, M.mag, .0015, .12, .004, sx * .0122, -.06, -.105 - i * .014); r.rotation.x = -.14 } cylZ(mag, M.brass, .0028, .0048, .03, 0, .015, -.112, 8);
  anchor(g, 'gripR', [.03, -.075, .108], [-.1, .52, -1], [1, .16, -.04]); anchor(g, 'gripL', [-.04, .005, -.19], [.6, .52, -.6], [-.55, -.7, -.45]);
  anchor(g, 'muzzle', [0, .08, -.582]); anchor(g, 'port', [.02, .068, -.075]); anchor(g, 'magwell', [-.045, -.215, -.1], [.45, .85, -.25], [-.8, .3, -.5]); anchor(g, 'magOut', [-.05, -.37, -.13], [.45, .85, -.25], [-.8, .3, -.5]); anchor(g, 'catch', [-.07, .0, -.05], [.75, .62, -.2], [-.6, .55, -.55]); anchor(ch, 'rack', [-.06, .075, .1], [.75, .2, -.6], [-.5, .75, -.4]);
  U.sightY = .1265; U.len = .84; return g;
}

// ------------------------------------------------------------------ weapon data (researched from the real types; see CREDITS.md / report)
// dmg is in game units (an infected has 2 + 0.55*wave hit points; head x2.6).
const WD = {
  fists: { name: '', fists: true },
  pistol: { name: 'Service pistol', build: buildPistol, cap: 8, resMax: 48, dmg: 1, pellets: 1, spread: .011, adsSpread: .0025, range: 90, interval: .17, kick: .042, kickYaw: .012, push: 1, flash: 'pistol', shell: '9mm', eject: [-1.5, 1.7, .25], noise: 22, shake: .05,
    hip: [.062, -.098, -.37], hipR: [0, .07, -.05], adsZ: -.46, sprint: { p: [.06, -.02, .1], r: [.75, .25, .1] }, twoHand: true, drawT: .42, adsFov: .22, rl: { p: [.0, .05, .03], r: [.3, .2, -.8] } },
  shotgun: { name: 'Pump shotgun', build: buildShotgun, cap: 5, resMax: 25, dmg: .62, pellets: 9, spread: .028, adsSpread: .022, range: 45, interval: .25, kick: .12, kickYaw: .03, push: 1.9, flash: 'shotgun', shell: '12ga', eject: [1.7, .9, .3], noise: 34, shake: .2, pump: true,
    hip: [.085, -.15, -.215], hipR: [0, .035, 0], adsZ: -.16, sprint: { p: [-.05, -.05, .06], r: [.05, .75, .35] }, drawT: .6, adsFov: .18, rl: { p: [-.02, .03, .03], r: [.3, .12, -.6] } },
  carbine: { name: 'Patrol carbine', build: buildCarbine, cap: 30, resMax: 90, dmg: 1.6, pellets: 1, spread: .0065, adsSpread: .0012, range: 140, interval: .105, kick: .034, kickYaw: .014, push: .7, flash: 'carbine', shell: '556', eject: [1.9, 1.1, .7], noise: 30, shake: .06,
    hip: [.08, -.15, -.235], hipR: [0, .03, 0], adsZ: -.13, sprint: { p: [-.05, -.04, .06], r: [.05, .8, .35] }, drawT: .55, adsFov: .3, rl: { p: [.0, .04, .04], r: [.34, .15, -.5] } }
};
const ORDER = ['fists', 'pistol', 'shotgun', 'carbine'];
const INV = { fists: { kind: 'fists', fists: true } };     // owned weapons: { kind, mag, chamber, res, g (model), slideBack }
let cur = INV.fists, pending = null, lastGun = null;
const ST = { stam: 100, stamT: 0, combo: 0, comboT: 0, guard: 0, guardT: 0, block: false, blockK: 0, hold: 0, holding: false, alt: false, heavy: false, adsK: 0, idle: 0, fidgetT: 9, look: 0,
  stride: 0, speed: 0, sprintK: 0, land: 0, moveK: 0, breathT: 0, hitstop: 0, lunge: 0, lungeV: 0, roll: 0, rollV: 0, kp: 0, kpv: 0, ky: 0, kyv: 0, heat: 0, drawK: 1, trig: false, semi: false, tired: 0, item: null, swing: 0, t: 0, pitchLook: 0 };
const SW = { p: V(), v: V(), r: V(), rv: V(), mx: 0, my: 0 };
const _st = V(), _sr = V();
function spring(x, v, t, k, c, dt) { v.x += ((t.x - x.x) * k - v.x * c) * dt; v.y += ((t.y - x.y) * k - v.y * c) * dt; v.z += ((t.z - x.z) * k - v.z * c) * dt; x.addScaledVector(v, dt) }
const wg = new T.Group(); sw.add(wg);          // holds the current firearm
const wOff = { p: V(), r: V() };               // action offsets on the weapon (reload tilt, inspect, bash)
const dyn = { L: mk(), R: mk() };              // scratch poses
function gun() { return cur && cur.g }
function anchorPose(o, F, out) { o.updateWorldMatrix(true, false); _am.copy(root.matrixWorld).invert().multiply(o.matrixWorld); _am.decompose(out.p, out.q, _as); out.F.set(typeof F === 'string' ? FG[F] : F || FG.wrap); return out }
const _am = new T.Matrix4(), _as = V();
const AN = n => { const g = gun(); return g && g.userData.anchors[n] };
function findAnchor(n) { const g = gun(); if (!g) return null; let r = null; g.traverse(o => { if (o.name === n) r = o }); return r }

// ------------------------------------------------------------------ actions (timelines)
let act = null;
function run(a) { if (act && act.onCancel) act.onCancel(); a.t = 0; a.i = 0; a.ev = (a.ev || []).slice().sort((x, y) => x[0] - y[0]); act = a; ST.idle = 0; return a }
function stepAct(dt) { if (!act) return; const a = act; a.t += dt * (a.rate || 1); while (a.i < a.ev.length && a.t >= a.ev[a.i][0]) { a.ev[a.i][1](); a.i++; if (act !== a) return } if (a.t >= a.dur) { act = null; if (a.onEnd) a.onEnd() } }
const busy = () => !!act && !act.soft;

// ---------------- fists
const PUNCH = {
  jab: { side: 'l', dur: .4, hitT: .13, dmg: .55, range: 1.75, stam: 7, force: 1, keys: [[0, 'guard'], [.045, 'jabWind'], [.13, 'jab', 'snap'], [.2, 'jab'], [.4, 'guard']], lunge: .5, roll: -.012, yaw: .012, pitch: -.006 },
  cross: { side: 'r', dur: .52, hitT: .17, dmg: .9, range: 1.85, stam: 11, force: 1.6, keys: [[0, 'guard'], [.075, 'crossWind'], [.17, 'cross', 'snap'], [.25, 'cross'], [.52, 'guard']], lunge: .9, roll: .03, yaw: -.03, pitch: -.012 },
  hook: { side: 'l', dur: .6, hitT: .21, dmg: 1.15, range: 1.6, stam: 13, force: 2, keys: [[0, 'guard'], [.1, 'hookWind'], [.165, 'hookMid', 'in'], [.21, 'hook', 'lin'], [.3, 'hook'], [.6, 'guard']], lunge: .6, roll: -.05, yaw: .06, pitch: -.008 },
  hay: { side: 'r', dur: .95, hitT: .2, dmg: 2.4, range: 1.95, stam: 26, force: 4, heavy: true, keys: [[0, 'hayWind'], [.12, 'hayMid', 'in'], [.2, 'hay', 'lin'], [.3, 'hay'], [.5, 'hayEnd'], [.95, 'guard']], lunge: 1.5, roll: .09, yaw: -.1, pitch: -.03 }
};
const COMBO = ['jab', 'cross', 'hook'];
function punch(name) {
  const d = PUNCH[name], tired = ST.stam < d.stam; if (ST.stam < 4 && !d.heavy) { ST.tired = .6 } ST.stam = Math.max(0, ST.stam - d.stam); ST.stamT = .7; ST.guard = 1; ST.guardT = 4.5;
  const pw = tired ? .55 : 1, lib = d.side === 'l' ? HL : HP, keys = d.keys.map(k => [k[0], lib[k[1]], k[2]]);
  SND.whoosh(d.heavy ? 1.5 : d.side === 'r' ? 1.1 : .8); SND.cloth(1);
  run({ name, dur: d.dur, rate: tired ? .78 : 1, side: d.side, keys, punch: d, ev: [[d.hitT - .05, () => { ST.lungeV += d.lunge * 2.2 * pw; ST.rollV += d.roll * 30; ST.kyv += d.yaw * 16; ST.kpv += d.pitch * 16 }], [d.hitT, () => strike(d, pw)]] });
}
const _o = V(), _dir = V(), _dd = V();
function strike(d, pw) {
  // short sweep: centre ray plus four fanned rays, nearest hit wins
  cam.getWorldPosition(_o); cam.getWorldDirection(_dir); let best = null, bestWorld = null; const offs = [[0, 0], [.12, 0], [-.12, 0], [0, .1], [0, -.14]];
  for (const [ox, oy] of offs) { _dd.set(ox, oy, -1).normalize().transformDirection(cam.matrixWorld); const w = H.cast ? H.cast(_o, _dd, d.range) : null, max = w ? Math.min(d.range, w.t) : d.range, e = H.entHit ? H.entHit(_o, _dd, max) : null;
    if (e && (!best || e.t < best.t)) { best = e; best.dir = _dd.clone() } if (!e && w && ox === 0 && oy === 0) bestWorld = { t: w.t, n: w.n, dir: _dd.clone(), w } }
  let ph = null; if (!best && window.Phys && Phys.raycast && Phys.ready) { try { ph = Phys.raycast(_o, _dir, d.range) } catch (e) {} if (ph && bestWorld && ph.kind !== 'prop' && bestWorld.t <= ph.t + .05) ph = null }
  if (best) { const pt = _o.clone().addScaledVector(best.dir, best.t); best.melee = true; best.force = d.force * pw; if (H.damage) H.damage(best, d.dmg * pw * (ST.dmgMul || 1)); if (H.knock) H.knock(best, best.dir, d.force * pw);
    SND.hit(d.heavy); hitFeel(d, pw, true); if (FXI) FXI.thump(pt, best.dir, d.heavy ? 1.6 : 1); if (H.noise) H.noise(_o, d.heavy ? 14 : 8); API.lastHit = { kind: 'ent', t: rt(), name: d === PUNCH.hay ? 'hay' : '' }; return }
  if (ph || bestWorld) { const pt = ph && ph.point ? ph.point : _o.clone().addScaledVector(_dir, bestWorld.t), nn = ph && ph.normal ? ph.normal : V(bestWorld.n[0], bestWorld.n[1], bestWorld.n[2]);
    if (ph && ph.body && Phys.impulse) { try { Phys.impulse(ph.body, pt, _dir.clone().multiplyScalar(d.force * 28 * pw), d.dmg * pw) } catch (e) {} } // melee ~30-110 N·s
    if (H.meleeWorld) H.meleeWorld(pt, nn, _dir.clone(), d.force * pw, bestWorld && bestWorld.w); SND.wall(d.heavy); hitFeel(d, pw * .7, false); if (FXI) FXI.thump(pt, nn, .7); API.lastHit = { kind: 'world', t: rt() }; return }
  API.lastHit = null; ST.rollV += d.roll * 14; // a miss over-rotates
}
function hitFeel(d, pw, flesh) { ST.hitstop = d.heavy ? .075 : .045; if (H.shake) H.shake((d.heavy ? .32 : .12) * pw); ST.lungeV -= d.lunge * 3.4 * pw; ST.kpv += (d.heavy ? .5 : .22) * pw; ST.kyv -= d.yaw * 22 * pw; ST.rollV -= d.roll * 26; SW.v.z += .35 * pw; SW.rv.x += .9 * pw }
function shove() { if (busy() || ST.stam < 8) return; ST.stam -= 12; ST.stamT = .7; ST.guard = 1; ST.guardT = 3; SND.whoosh(1); SND.cloth(1.4);
  const d = { range: 1.7, dmg: .25, force: 5, lunge: 1, roll: 0, yaw: 0, heavy: false };
  run({ name: 'shove', dur: .62, both: [[0, 'guard'], [.1, 'shoveWind'], [.2, 'shove', 'snap'], [.3, 'shove'], [.62, 'guard']], ev: [[.14, () => { ST.lungeV += 2.2 }], [.2, () => strike(d, 1)]] }) }

// ---------------- firearms
function ammoOf(w) { return w.fists ? 0 : w.mag + (w.chamber ? 1 : 0) }
function equip(w, quick) {
  if (w === cur && !pending) return; if (act && act.hard) return; if (cur.g && cur !== w) { pending = w; const d = WD[cur.kind]; SND.cloth(1); run({ name: 'holster', dur: quick ? .16 : .28, onEnd: () => finishEquip() }); return }
  pending = w; finishEquip();
}
function finishEquip() { const w = pending; pending = null; if (!w) return; if (cur.g) wg.remove(cur.g); if (cur !== w && !cur.fists) lastGun = cur; cur = w; ST.adsK = 0; if (P) P.ads = false; wOff.p.set(0, 0, 0); wOff.r.set(0, 0, 0);
  if (w.g) { wg.add(w.g); ST.drawK = 0; SND.cloth(1.2); const d = WD[w.kind]; syncParts(w); run({ name: 'draw', dur: d.drawT, ev: w.fresh && w.kind !== 'pistol' ? [] : [] }); w.fresh = false } else { ST.guard = Math.max(ST.guard, .0) } if (API.onChange) API.onChange(cur.kind) }
function syncParts(w) { const U = w.g.userData; if (U.slide) U.slide.position.z = w.slideBack ? .028 : 0; if (U.mag) dock(U.mag); if (U.pump) U.pump.position.z = 0; if (U.bolt) U.bolt.position.z = U.boltZ + (w.slideBack ? .04 : 0); if (U.shell) U.shell.visible = false }
function give(kind, ammo, opts) {
  opts = opts || {}; if (kind === 'ammo') { for (const k in INV) { const w = INV[k]; if (!w.fists) { w.res = WD[k].resMax; if (w.g.userData.saddleShells) { w.sad = 4; w.g.userData.saddleShells.forEach(o => o.visible = true) } } } return true }
  const d = WD[kind]; if (!d || d.fists) return false; let w = INV[kind]; const n = ammo == null ? d.cap * 2 : ammo;
  if (w) { w.res = Math.min(d.resMax, w.res + n); if (opts.equip !== false) equip(w); return true }
  w = INV[kind] = { kind, has: true, g: d.build(), mag: Math.min(d.cap, n), chamber: false, res: Math.max(0, Math.min(d.resMax, n - d.cap)), slideBack: false, fresh: true }; if (w.mag > 0) { w.mag--; w.chamber = true } else w.slideBack = !d.pump;
  if (opts.equip !== false) equip(w); return true;
}
function trigger() {
  const w = cur, d = WD[w.kind]; if (w.fists || busy() || ST.cd > 0 || ST.sprintK > .6) return false;
  if (!w.chamber) { ST.cd = .25; SND.dry(); SW.rv.x += .6; if (w.res > 0) ST.autoRl = .24; return false }
  w.chamber = false; ST.cd = d.interval; ST.idle = 0; act = act && act.soft ? null : act;
  const g = w.g, U = g.userData, mz = U.anchors.muzzle, tip = mz.getWorldPosition(V()); cam.getWorldPosition(_o); cam.getWorldDirection(_dir);
  const sp = lerp(d.spread, d.adsSpread, ST.adsK) * (1 + ST.moveK * .6) * (1 + ST.heat * .12);
  for (let i = 0; i < d.pellets; i++) { const r = Math.sqrt(Math.random()) * sp, a = Math.random() * 6.283; _dd.set(Math.cos(a) * r, Math.sin(a) * r, -1).normalize().transformDirection(cam.matrixWorld); if (H.bullet) H.bullet(_o, _dd, d.dmg, d.range, { pellet: i, kind: w.kind }) }
  SND.shot(w.kind); if (FXI) { FXI.muzzle(tip, _dir, d.flash, mz); FXI.heat(d.pump ? 2.2 : 1, mz, U.anchors.port) } if (H.noise) H.noise(_o, d.noise); if (H.shake) H.shake(d.shake);
  // recoil: muzzle climb with partial recovery, weapon shoved back into the hands
  const k = d.kick * (1 - .35 * ST.adsK); if (P) { P.pitch = Math.min(1.5, P.pitch + k * .3); P.yaw += rnd(-1, 1) * d.kickYaw * .3 + (w.kind === 'carbine' ? d.kickYaw * .12 : 0) } ST.kpv += k * 9; ST.kyv += rnd(-1, 1) * d.kickYaw * 9;
  SW.v.z += .55 * d.push; SW.v.y += .12 * d.push; SW.rv.x += 1.7 * d.push * (1 - .4 * ST.adsK); SW.rv.z += rnd(-1, 1) * .5 * d.push; SW.rv.y += rnd(-1, 1) * .3 * d.push; ST.heat = Math.min(6, ST.heat + (d.pump ? 2 : 1));
  if (d.pump) { w.needPump = true; run({ name: 'pump', dur: .56, hard: true, ev: [[.2, () => { SND.pumpB(); ejectShell(w) }], [.36, () => { SND.pumpF(); chamberFromMag(w) }]], onEnd: () => { w.needPump = false } }) }
  else { ejectShell(w); w.cyc = rt(); if (w.mag > 0) { w.mag--; w.chamber = true } else { w.slideBack = true } }
  return true;
}
function chamberFromMag(w) { if (w.mag > 0) { w.mag--; w.chamber = true } }
function ejectShell(w) { const d = WD[w.kind], U = w.g.userData; if (FXI && U.anchors.port) FXI.shell(apparent(U.anchors.port.getWorldPosition(V())), cam.getWorldQuaternion(Qn()), d.shell, d.eject) }
function cancelReload() { if (act && act.name === 'reload' && act.interruptible) { if (act.onCancel) act.onCancel(); act = null } }
// carried object: follows the support hand (magazine being stripped, shell from the belt)
let carry = null; const _cm = new T.Matrix4(), _cm2 = new T.Matrix4(), _one = V(1, 1, 1);
const handM = (A, out) => out.compose(A.cur.p, A.cur.q, _one);
function grab(obj, rel) { obj.updateWorldMatrix(true, false); const r = rel || handM(ARMS.l, _cm).invert().multiply(_cm2.copy(root.matrixWorld).invert().multiply(obj.matrixWorld)).clone(); if (!obj.userData.home) obj.userData.home = { parent: obj.parent, p: obj.position.clone(), r: obj.rotation.clone() }; root.add(obj); obj.matrixAutoUpdate = false; obj.visible = true; carry = { obj, rel: r }; carryTick() }
function carryTick() { if (!carry) return; carry.obj.matrix.copy(handM(ARMS.l, _cm)).multiply(carry.rel); carry.obj.matrixWorldNeedsUpdate = true }
function dock(obj, show) { const h = obj.userData.home; if (carry && carry.obj === obj) carry = null; if (!h) return; h.parent.add(obj); obj.matrixAutoUpdate = true; obj.position.copy(h.p); obj.rotation.copy(h.r); obj.visible = show !== false }
const SHELL_REL = new T.Matrix4().makeTranslation(.004, -.032, -.072);
// ease with overshoot (anticipation / settle on the big moves)
const back = u => { u = clamp(u, 0, 1); const c1 = 1.9, c3 = c1 + 1; return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2) };
function nudge(p, y, v) { ST.kpv += p; ST.kyv += y || 0; SW.v.y += v || 0 }                                  // camera + weapon jolt on an impact
function dropMag(w) { const U = w.g.userData, m = U.mag; if (!FXI || !FXI.dropMag) return; m.updateWorldMatrix(true, false); FXI.dropMag(m.getWorldPosition(V()), m.getWorldQuaternion(Qn()), w.kind, m); m.visible = false }
function reload() {
  const w = cur, d = WD[w.kind]; if (w.fists || busy() || w.res <= 0 || w.mag >= d.cap) return false; ST.idle = 0; if (P) P.ads = false; act = null;
  const U = w.g.userData, A = (n, F) => () => anchorPose(U.anchors[n] || findAnchor(n), F || 'pinch', mk()), belt = () => cpy(HL.belt, mk()), sup = () => supportPose(mk());
  if (U.mag && !U.magRel) { const a = U.anchors.magwell, h = U.mag.userData.home; U.magRel = new T.Matrix4().compose(a.position, a.quaternion, _one).invert().multiply(new T.Matrix4().compose(h.p, new T.Quaternion().setFromEuler(h.r), _one)) } // a fresh magazine sits in the hand the way a seated one does
  const off = (fn, dx, dy, dz) => () => { const o = fn(); o.p.x += dx; o.p.y += dy; o.p.z += dz; return o };
  if (d.pump) { // shell by shell: off the side saddle first, then from the pouch; the thumb seats each one; a dry gun gets racked at the end
    const empty = !w.chamber, evs = [], L = [[0, sup]]; let t = .26; const n = Math.min(d.cap - w.mag, w.res); if (w.sad == null) w.sad = 4;
    for (let i = 0; i < n; i++) { const t0 = t, fromSad = w.sad - i > 0, src = fromSad ? A('saddle') : belt, lp = A('loadport'), si = w.sad - i - 1;
      L.push([t0 + (fromSad ? .16 : .22), src], [t0 + (fromSad ? .24 : .3), src], [t0 + .5, off(lp, 0, -.03, .05)], [t0 + .58, lp, 'in'], [t0 + .66, off(lp, 0, .006, -.018)]);
      evs.push([t0 + (fromSad ? .2 : .24), () => { if (fromSad && U.saddleShells[si]) U.saddleShells[si].visible = false; grab(U.shell, SHELL_REL); SND.shellGrab(); if (!fromSad) SND.cloth(.7) }],
        [t0 + .6, () => { dock(U.shell, false); w.res--; w.mag++; if (fromSad) w.sad--; SND.shellIn(); nudge(.12, 0, .22); SW.rv.x += .5 }]); t += fromSad ? .6 : .68 }
    let end = t + .3; if (empty) { L.push([t + .16, sup], [t + .7, sup]); evs.push([t + .26, () => { SND.pumpB(); nudge(.3, .1, -.2); SW.v.z += .5 }], [t + .46, () => { SND.pumpF(); chamberFromMag(w); nudge(-.25, -.08, .25); SW.v.z -= .6 }]); end = t + .8 } else L.push([t + .24, sup]);
    run({ name: 'reload', dur: end, interruptible: true, L, ev: evs, pumpOpen: empty ? [t + .22, t + .44] : null, tilt: [.2, t - .05, 1], onCancel: () => dock(U.shell, false), onEnd: () => dock(U.shell, false) }); return true }
  const empty = !w.chamber, pistol = w.kind === 'pistol';
  // Magazine change.  Empty: the firing hand hits the release and the magazine falls free while the off hand is already going to the belt;
  // fresh magazine in, heel of the palm slaps it home, then the slide stop (pistol) or bolt catch (carbine) is released.
  // Tactical (round still chambered): the off hand pulls the partial magazine, stows it, and brings the fresh one; nothing to release.
  const tOut = empty ? .3 : (pistol ? .46 : .42), tBelt = empty ? .62 : tOut + .44, tIn = tBelt + (empty ? .5 : .56), tSlap = tIn + .13, tRel = empty ? tSlap + (pistol ? .24 : .34) : tSlap, end = tRel + .36;
  const mw = A('magwell'), mo = A('magOut'), L = [[0, sup]];
  if (empty) L.push([tBelt - .12, belt], [tBelt + .1, belt]); else L.push([tOut - .12, mw], [tOut, mw], [tOut + .13, mo], [tBelt, belt], [tBelt + .18, belt]);
  L.push([tIn - .13, mo], [tIn, mw, 'in'], [tIn + .05, off(mw, 0, -.035, .012)], [tSlap, off(mw, 0, .012, -.004), 'in'], [tSlap + .07, mw]);
  if (empty && !pistol) L.push([tRel - .1, A('catch', 'thumb')], [tRel + .05, A('catch', 'thumb')]); L.push([pistol && empty ? tRel - .04 : end, sup]);
  run({ name: 'reload', dur: end, hard: true, L, tilt: [.16, end - .3, 1], pistolRack: pistol && empty ? [tRel - .08, tRel] : null,
    ev: [[tOut - .03, () => { SND.magOut(); nudge(-.06, 0, -.25) }], [tOut, () => { if (empty) dropMag(w); else grab(U.mag) }], [tBelt, () => { if (!empty) U.mag.visible = false; SND.cloth(.9) }], [tBelt + (empty ? .08 : .18), () => { if (empty) { U.mag.visible = true; grab(U.mag, U.magRel) } else U.mag.visible = true; SND.grab() }],
      [tIn, () => { dock(U.mag); SND.magIn(); nudge(.12, 0, .3); const n = Math.min(d.cap - w.mag, w.res); w.mag += n; w.res -= n }], [tSlap, () => { SND.magTap(); nudge(.38, rnd(-.1, .1), .6); SW.rv.x -= 1.2; if (H.shake) H.shake(.05) }],
      [tRel, () => { if (empty) { w.slideBack = false; chamberFromMag(w); pistol ? SND.slideF() : SND.boltF(); nudge(-.3, pistol ? 0 : -.2, 0); SW.v.z -= .5; SW.rv.x -= 1.1; w.cyc = -9; if (H.shake) H.shake(.06) } }]],
    onCancel: () => dock(U.mag), onEnd: () => dock(U.mag) }); return true;
}
function supportPose(out) { const g = gun(); if (!g) return ST.item && ST.item.gL ? anchorPose(ST.item.gL, ST.item.gL.userData.F || 'hold', out) : cpy(HL.rest, out); const a = findAnchor('gripL'); return anchorPose(a, WD[cur.kind].twoHand ? 'wrap' : 'hold', out) }
function inspect() { if (busy() || cur.fists) { if (cur.fists && !busy()) fidget('look'); return } const pistol = cur.kind === 'pistol'; SND.cloth(1);
  run({ name: 'inspect', dur: 3.2, soft: true, W: [[0, [0, 0, 0], [0, 0, 0]], [.55, pistol ? [-.07, .05, .06] : [-.06, .05, .05], [.2, 1.15, .35]], [1.4, pistol ? [-.07, .055, .06] : [-.06, .055, .05], [.25, 1.25, .3]], [1.95, pistol ? [-.03, .05, .05] : [0, .04, .03], [.1, -.7, -.55]], [2.65, pistol ? [-.03, .05, .05] : [0, .04, .03], [.14, -.75, -.5]], [3.2, [0, 0, 0], [0, 0, 0]]], ev: [[1.5, () => SND.cloth(.7)], [2.7, () => SND.cloth(.7)]] }) }
function bash() {
  if (busy()) return; if (cur.fists) { shove(); return } if (ST.stam < 6) return; ST.stam -= 12; ST.stamT = .7; SND.whoosh(1.2); SND.cloth(1); const long = cur.kind !== 'pistol';
  const d = { range: long ? 1.9 : 1.6, dmg: long ? 1.3 : .8, force: long ? 3 : 1.8, lunge: 1, roll: .05, yaw: -.04, heavy: long };
  run({ name: 'bash', dur: .62, hard: true, W: long ? [[0, [0, 0, 0], [0, 0, 0]], [.12, [.05, .04, .16], [.25, .5, .5]], [.22, [-.08, .03, -.26], [-.1, -.35, .25], 'snap'], [.3, [-.08, .03, -.24], [-.1, -.35, .25]], [.62, [0, 0, 0], [0, 0, 0]]] : [[0, [0, 0, 0], [0, 0, 0]], [.1, [.08, .1, .2], [.9, .2, -.3]], [.2, [-.06, -.02, -.3], [-.55, -.1, .2], 'snap'], [.28, [-.06, -.02, -.28], [-.55, -.1, .2]], [.62, [0, 0, 0], [0, 0, 0]]],
    ev: [[.14, () => { ST.lungeV += 2; ST.rollV += 1.2 }], [.21, () => strike(d, 1)]] }) }

// ---------------- fidgets (fists only): flex a hand, tug a glove, crack the knuckles, look at the palms, warm the hands
function fidget(kind) {
  kind = kind || ['flex', 'tug', 'crack', 'look', 'blow'][Math.floor(Math.random() * 5)]; const R = HP, L = HL;
  if (kind === 'flex') run({ name: 'fidget', soft: true, dur: 2.6, Rk: [[0, R.rest], [.5, R.look], [.95, R.lookFist], [1.3, R.lookBack], [1.75, R.lookFist], [2.05, R.look], [2.6, R.rest]], look: [.4, 2.1, .1], ev: [[.9, () => SND.creak()], [1.7, () => SND.creak()]] });
  else if (kind === 'tug') run({ name: 'fidget', soft: true, dur: 2.5, Rk: [[0, R.rest], [.5, R.tugged], [1.9, R.tugged], [2.5, R.rest]], Lk: [[0, L.rest], [.55, mirror(HP.tug)], [.9, tugP(.0)], [1.15, tugP(.035)], [1.35, tugP(.0)], [1.6, tugP(.04)], [1.9, tugP(.01)], [2.5, L.rest]], look: [.4, 1.9, .16], ev: [[1.0, () => SND.creak()], [1.45, () => { SND.creak(); SND.cloth(.8) }]] });
  else if (kind === 'crack') run({ name: 'fidget', soft: true, dur: 2.4, Rk: [[0, R.rest], [.5, R.crackFist], [.95, R.crackFist], [1.1, pushP(R.crackFist, -.02)], [1.45, R.crackFist], [2.4, R.rest]], Lk: [[0, L.rest], [.5, crackL()], [.95, crackL()], [1.1, pushP(crackL(), .012)], [1.45, crackL()], [2.4, L.rest]], look: [.4, 1.5, .12], ev: [[1.05, () => SND.knuckle()], [.5, () => SND.cloth(.6)]] });
  else if (kind === 'look') run({ name: 'fidget', soft: true, dur: 3.2, Rk: [[0, R.rest], [.6, R.look], [1.5, R.look], [2.1, R.lookBack], [2.6, R.lookBack], [3.2, R.rest]], Lk: [[0, L.rest], [.7, L.look], [1.5, L.look], [2.1, L.lookBack], [2.6, L.lookBack], [3.2, L.rest]], look: [.45, 2.6, .2], ev: [[.3, () => SND.cloth(.7)], [1.9, () => SND.creak()]] });
  else run({ name: 'fidget', soft: true, dur: 3, Rk: [[0, R.rest], [.6, R.blowA], [1.1, pushP(R.blowA, .012, 1)], [1.5, pushP(R.blowA, -.012, 1)], [1.9, pushP(R.blowA, .012, 1)], [2.3, R.blowA], [3, R.rest]], Lk: [[0, L.rest], [.6, L.blowA], [1.1, pushP(L.blowA, -.012, 1)], [1.5, pushP(L.blowA, .012, 1)], [1.9, pushP(L.blowA, -.012, 1)], [2.3, L.blowA], [3, L.rest]], look: [.4, 2.3, .05], ev: [[.7, () => SND.breath()], [1.1, () => SND.cloth(.9)], [1.9, () => SND.cloth(.9)]] });
}
function tugP(d) { const p = mirror(HP.tug); p.p.z += d; p.p.y -= d * .3; return p }
function crackL() { return mirror(HP.crackCup) }
function pushP(p, d, ax) { const o = cpy(p, mk()); if (ax) o.p.y += d; else o.p.x += d; return o }

// ---------------- pickups: physical objects in the world; walk over or look and press E
const PICK = [];
function pickModel(kind) { const d = WD[kind]; let g; if (d && d.build) { g = d.build(); g.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.onBeforeCompile = () => {}; o.material.customProgramCacheKey = () => 'fpworld'; o.material.userData = {}; o.castShadow = true; o.renderOrder = 0; o.frustumCulled = true } }) }
  else { g = new T.Group(); const m = new T.MeshStandardMaterial({ color: 0x3d4a2e, roughness: .7, metalness: .2 }); box(g, m, .16, .09, .1, 0, .045, 0); box(g, new T.MeshStandardMaterial({ color: 0xc8963c, roughness: .3, metalness: 1 }), .12, .012, .06, 0, .096, 0) } return g }
function spawnPickup(kind, pos, ammo, opts) {
  opts = opts || {}; const g = new T.Group(), m = pickModel(kind); const long = kind === 'shotgun' || kind === 'carbine';
  if (kind !== 'ammo') { m.rotation.set(0, 0, Math.PI / 2 * (Math.random() < .5 ? 1 : -1)); m.position.y = .02 + (long ? .0 : .0); m.position.z = long ? .2 : .05 } g.add(m); g.position.set(pos.x, pos.y, pos.z); g.rotation.y = opts.yaw != null ? opts.yaw : rnd(0, 6.28);
  scene.add(g); const p = { kind, g, ammo: ammo == null ? (WD[kind] ? WD[kind].cap : 0) : ammo, vy: opts.drop === false ? 0 : 1.5, rest: opts.drop === false, taken: false, vel: opts.vel ? V(opts.vel.x, 0, opts.vel.z) : V(), spin: rnd(-3, 3) }; PICK.push(p); return p;
}
function pickTick(dt) {
  if (!PICK.length) return; cam.getWorldPosition(_o); cam.getWorldDirection(_dir); let lookAt = null, bd = 2.4;
  for (let i = PICK.length - 1; i >= 0; i--) { const p = PICK[i], gp = p.g.position;
    if (p.taken) { p.k += dt / .26; const k = ss(p.k); p.hand.getWorldPosition(_dd); gp.lerpVectors(p.from, _dd, k); p.g.scale.setScalar(1 - k * .5); if (p.k >= 1) { scene.remove(p.g); PICK.splice(i, 1); grant(p) } continue }
    if (!p.rest) { p.vy -= 9.8 * dt; gp.y += p.vy * dt; gp.addScaledVector(p.vel, dt); p.g.rotation.y += p.spin * dt; const gy = H.groundY ? H.groundY(gp.x, gp.y, gp.z) : 0; if (gy != null && gp.y <= gy + .012) { gp.y = gy + .012; if (p.vy < -1.5) { p.vy *= -.25; p.vel.multiplyScalar(.4); p.spin *= .4; SND.n(0, .05, 1800, 500, 2, .2, 'bandpass'); SND.o(0, .06, 240, 110, .2) } else { p.rest = true } } }
    _dd.copy(gp).sub(_o); const dist = _dd.length(), flat = Math.hypot(gp.x - _o.x, gp.z - _o.z);
    if (p.rest && flat < .75 && _o.y - gp.y < 2.2 && _o.y - gp.y > .5 && !busy() && (!INV[p.kind] || p.kind === 'ammo' || INV[p.kind].res < WD[p.kind].resMax) && !(p.kind === 'ammo' && !lastGun && cur.fists)) { take(p); continue }
    if (dist < bd && _dd.normalize().dot(_dir) > .9) { bd = dist; lookAt = p } }
  API.lookPickup = lookAt;
}
function take(p) { if (p.taken || (act && act.hard)) return false; p.taken = true; p.k = 0; p.from = p.g.position.clone(); p.hand = ARMS.l ? ARMS.l.hd : cam; const lp = root.worldToLocal(p.g.position.clone()), rp = mk(); lp.z = Math.min(lp.z, -.25); lp.y = Math.max(lp.y, -.62); lp.multiplyScalar(Math.min(1, .78 / lp.length())); rp.p.copy(lp); qFB([lp.x * .5, lp.y, lp.z], [-.4, .5, -.6], rp.q); rp.F.set(FG.open); const gr = cpy(rp, mk()); gr.F.set(FG.wrap);
  SND.cloth(1); ST.pitchLook = .0; run({ name: 'pickup', dur: .62, soft: false, Lk: [[0, () => cpy(ARMS.l.cur, mk())], [.22, rp, 'out'], [.3, gr], [.62, cur.g ? () => supportPose(mk()) : HL.rest]], dip: [.05, .5, .05], ev: [[.24, () => { SND.grab() }]] }); return true }
function grant(p) { if (p.kind === 'ammo') give('ammo'); else give(p.kind, p.ammo); if (API.onPickup) API.onPickup(p.kind, p.ammo) }
function interact() { const p = API.lookPickup; if (p && !p.taken) return take(p); return false }

// ---------------- generic held item (lexicon items, SHARK): the firing hand grips it
// ---------------- held lexicon weapons (slots 2-5): canonical orientation, class hold poses, sights found on the model
// Weapon space after canon(): bore / blade along -Z, top +Y, real-world metres.  data/assets/weapons.json is authored +Z forward, +Y up, in metres;
// anything else (scans, noun assets) is aligned from its bounding box: long axis forward, heavy end (head, blade) away from the hand, wide side vertical.
const SCAN_FIX = { antique_katana_01: { flip: 1 } }; // per-scan overrides: { flip: 0|1, roll: radians }
function boxesOf(rootO) { rootO.updateMatrixWorld(true); const inv = new T.Matrix4().copy(rootO.matrixWorld).invert(), out = []; rootO.traverse(o => { if (!o.isMesh || !o.geometry || o.userData.noBox) return; if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); const b = o.geometry.boundingBox.clone().applyMatrix4(new T.Matrix4().multiplyMatrices(inv, o.matrixWorld)); out.push({ b, c: b.getCenter(V()), s: b.getSize(V()), o }) }); return out }
function classOf(meta, len) { const w = (meta.word || '').toLowerCase(), b = meta.b;
  if (/bow\b/.test(w) && !/cross/.test(w)) return 'bow';
  if (b === 'gun' || b === 'rocket' || b === 'lance' || b === 'flare' || b === 'grapple') return b === 'rocket' || /launcher|mortar|bazooka|flamethrower|rotary|heavy machine/.test(w) ? 'launcher' : len < .46 ? 'handgun' : 'long';
  if (b === 'melee' || b === 'smash') return /knuckle/.test(w) ? 'thrown' : len < .8 ? 'melee1' : 'melee2';
  return 'thrown' }
function canon(obj, meta) {
  const spec = meta.spec, isW = !!(spec && spec.kind === 'weapon' && spec.parts && !meta.scan), g0 = new T.Group(), g1 = new T.Group(), g2 = new T.Group(), M = new T.Group(); g0.add(obj); g1.add(g0); g2.add(g1); M.add(g2);
  const fix = meta.scan && SCAN_FIX[meta.scan] || {}; let bx = new T.Box3().setFromObject(M), sz = bx.getSize(V());
  const wantCls = classOf(meta, Math.max(sz.x, sz.y, sz.z)), gunLike = wantCls === 'handgun' || wantCls === 'long' || wantCls === 'launcher', stick = gunLike || wantCls === 'melee1' || wantCls === 'melee2';
  if (wantCls === 'bow') { if (sz.z >= sz.y && sz.z >= sz.x) g0.rotation.x = Math.PI / 2; else if (sz.x > sz.y) g0.rotation.z = Math.PI / 2 }        // limbs vertical
  else if (isW) g0.rotation.y = Math.PI;
  else if (stick) { if (sz.x >= sz.y && sz.x >= sz.z) g0.rotation.y = Math.PI / 2; else if (sz.y >= sz.z) g0.rotation.x = -Math.PI / 2; else g0.rotation.y = Math.PI;
    // which end is the business end: the heavier one (vertex centroid) goes forward
    M.updateMatrixWorld(true); bx = new T.Box3().setFromObject(M); const mid = (bx.min.z + bx.max.z) / 2; let cz = 0, n = 0, cy = 0, cx = 0; const v = V(), inv = new T.Matrix4().copy(M.matrixWorld).invert();
    M.traverse(o => { if (!o.isMesh) return; const pa = o.geometry.attributes.position, k = pa.normalized ? 1 / 32767 : 1, m = new T.Matrix4().multiplyMatrices(inv, o.matrixWorld), st = Math.max(1, Math.floor(pa.count / 600)); for (let i = 0; i < pa.count; i += st) { v.set(pa.getX(i) * k, pa.getY(i) * k, pa.getZ(i) * k).applyMatrix4(m); cz += v.z; cy += v.y; cx += v.x; n++ } }); cz /= n || 1;
    let flip = cz > mid; if (gunLike) flip = !flip; if (fix.flip) flip = !flip; if (flip) g1.rotation.y = Math.PI;
    M.updateMatrixWorld(true); sz = new T.Box3().setFromObject(M).getSize(V()); if (sz.x > sz.y * 1.25) g2.rotation.z = Math.PI / 2; if (fix.roll) g2.rotation.z += fix.roll }
  // scale: metres as authored; a noun asset is fitted to its stated size; nothing longer than 2.6 m or smaller than a fist
  M.updateMatrixWorld(true); bx = new T.Box3().setFromObject(M); sz = bx.getSize(V()); let L = Math.max(sz.x, sz.y, sz.z) || .1, k = 1; if (!isW && !meta.scan) k = clamp(spec && spec.size || L, .12, gunLike ? .5 : stick ? .95 : .4) / L; if (L * k > 2.6) k = 2.6 / L; if (L * k < .09) k = .09 / L; g2.scale.setScalar(k);
  M.updateMatrixWorld(true); bx = new T.Box3().setFromObject(M); g2.position.x = -(bx.min.x + bx.max.x) / 2; M.updateMatrixWorld(true);
  const B = boxesOf(M); bx = new T.Box3(); B.forEach(q => bx.union(q.b)); sz = bx.getSize(V()); const len = sz.z, cls = classOf(meta, wantCls === 'bow' ? sz.y : len), zF = bx.min.z, zR = bx.max.z, C = { g: M, cls, len, box: bx, sight: null, scope: null };
  if (cls === 'handgun' || cls === 'long' || cls === 'launcher') {
    // grip: the lowest-reaching compact part behind the middle; muzzle: the front-most part; sights: the top line over the bore
    // muzzle first: the front-most part gives the bore line.  Grip: a compact part hanging below the bore behind the middle; of several (magazine, grip) the rear one.
    for (let i = B.length - 1; i >= 0; i--) { const q = B[i]; if (q.s.x > .14 && q.s.y > .14 && q.b.max.y > bx.min.y + sz.y * .6 && q.s.z < len * .6 && /flame/.test((meta.word || '').toLowerCase())) { q.o.visible = false; B.splice(i, 1) } } // a fuel tank rides on the back, not in front of the face
    const bore0 = (() => { let f = B[0]; for (const q of B) if (q.b.min.z < f.b.min.z) f = q; return f.c.y })();
    let grip = null; for (const q of B) { if (q.s.z > Math.max(.085, len * .12) || q.s.y < .035 || q.b.min.y > bore0 - .035 || q.c.z < zF + len * .3 || q.b.max.y > bore0 + .03 || (cls !== 'handgun' && q.c.z > zR - Math.max(.1, len * .14))) continue; if (!grip || q.c.z > grip.c.z) grip = q }
    if (grip) { const tor = grip.o.geometry.type === 'TorusGeometry'; C.G = tor ? V(0, grip.c.y + .005, Math.min(zR - .03, grip.c.z + .055)) : V(0, grip.b.max.y - Math.min(.04, grip.s.y * .4), grip.c.z) }
    else C.G = V(0, bore0 - .045, cls === 'handgun' ? zR - len * .22 : zR - Math.max(.26, len * .36)); // straight stock: the wrist behind the action
    let front = B[0]; for (const q of B) if (q.b.min.z < front.b.min.z - .002 || (Math.abs(q.b.min.z - front.b.min.z) <= .002 && q.s.x * q.s.y > front.s.x * front.s.y)) front = q; C.muzzle = V(front.c.x, front.c.y, front.b.min.z);
    let top = -9, rearZ = zR, scope = null; for (const q of B) { if (q.b.min.x > .014 || q.b.max.x < -.014) continue; top = Math.max(top, q.b.max.y) }
    for (const q of B) { const gp = q.o.geometry.parameters || {}; if (q.o.geometry.type === 'CylinderGeometry' && q.s.z > Math.max(.07, q.s.x * 2) && Math.abs(q.s.x - q.s.y) < .004 && q.s.x >= .022 && q.b.max.y > top - .012 && q.c.y > C.muzzle.y + .02) scope = q }
    rearZ = -9; for (const q of B) if (q.b.max.y > top - .006 && Math.abs(q.c.x) < .02) rearZ = Math.max(q.c.z, rearZ);
    if (scope) { const gp = scope.o.geometry.parameters, og = new T.CylinderGeometry(gp.radiusTop, gp.radiusBottom, gp.height, 20, 1, true); scope.o.geometry = og; scope.o.material = scope.o.material.clone(); scope.o.material.side = T.DoubleSide; C.scope = scope; for (const q of B) if (q !== scope && (q.o.material.transparent || (q.o.geometry.type === 'SphereGeometry' && Math.abs(q.c.y - scope.c.y) < .03))) q.o.visible = false; C.sight = V(scope.c.x, scope.c.y, scope.b.max.z) } else if (cls === 'launcher') C.sight = V(bx.min.x - .012, Math.min(top, C.muzzle.y + sz.x * .5) - .01, C.G.z - .1); // a tube on the shoulder: the eye sits beside it
    else if (top - bore0 > .11) C.sight = V(C.muzzle.x, bore0 + .04, C.G.z); // something tall rides on top (tank, drum): aim along the barrel
    else C.sight = V(0, top + .0015, rearZ);
    C.fore = V(0, bore0 - .035, lerp(C.G.z, C.muzzle.z, cls === 'launcher' ? .42 : .5)); C.port = V(.022, C.muzzle.y, C.G.z - .05);
  } else if (cls === 'melee1' || cls === 'melee2') { let rear = B[0]; for (const q of B) if (q.b.max.z > rear.b.max.z) rear = q; const pole = len > 1.45, gz = zR - (pole ? len * .28 : Math.min(.11, len * .2));
    let yy = rear.c.y, xx = rear.c.x; for (const q of B) if (q.b.min.z <= gz && q.b.max.z >= gz && q.s.z > len * .3) { yy = q.c.y; xx = q.c.x } C.G = V(xx, yy, gz); C.fore = V(xx, yy, gz - (pole ? len * .26 : Math.min(.3, len * .3))); C.muzzle = V(0, yy, zF) }
  else if (cls === 'bow') { C.G = bx.getCenter(V()); C.muzzle = V(C.G.x, C.G.y + .02, bx.min.z) }
  else { C.G = V(0, (bx.min.y + bx.max.y) / 2, (zF + zR) / 2); C.muzzle = V(0, C.G.y, zF) }
  return C;
}
// ------------------------------------------------------------------ weapon kit: every lexicon weapon is assembled from shared parts by TYPE
// (receivers, barrels and muzzle devices, stocks, grips, magazines, optics, bipods, handguards, tubes, limbs, blades, hafts, heads); the word's spec
// only supplies overall length and furniture colour.  Assemblies are built in weapon space with the grip at the origin and return their own
// anchors (muzzle, sights, support point, ejection port), so nothing has to be guessed from boxes.
const KM = {}; function km(base, hex) { const k = base + hex; if (KM[k]) return KM[k]; const m = wmats()[base].clone(); m.color.set(hex); delete m.userData.vm; m.userData = {}; return KM[k] = vm(m) }
const cz = (p, m, r, z0, z1, y, x, r2, seg) => cylZ(p, m, r2 == null ? r : r2, r, Math.abs(z1 - z0), x || 0, y, (z0 + z1) / 2, seg || 14); // z0 rear, z1 front; r2 = front radius
const ring = (p, m, R, r, y, z, x) => mesh(new T.TorusGeometry(R, r, 6, 18), m, p, x || 0, y, z);
function furnOf(spec) { let c = null, wood = false; for (const q of (spec && spec.parts) || []) { if (q.m === 'wood') { c = q.c; wood = true; break } if (!c && /matte|plastic|cloth|rubber/.test(q.m)) c = q.c } return { wood, m: wood ? km('woodX', '#ffffff') : km('poly', c || '#141518'), tint: c } }
function tguard(g, M, z, y) { const t = new T.TorusGeometry(.02, .003, 8, 16, Math.PI); t.rotateY(Math.PI / 2); t.rotateX(Math.PI); t.scale(1, 1, 1.25); mesh(t, M.blue, g, 0, y, z); rbox(g, M.steel, .005, .02, .0055, 0, y - .01, z + .004, .002).rotation.x = .3 }
function scopeOn(g, M, y, z, len, r) { const t = new T.CylinderGeometry(r, r, len, 20, 1, true); t.rotateX(-Math.PI / 2); const m = new T.MeshStandardMaterial({ color: 0x0c0d10, roughness: .45, metalness: .4, side: T.DoubleSide }); vm(m); mesh(t, m, g, 0, y, z); for (const s of [-1, 1]) { const b = new T.CylinderGeometry(r * 1.18, r, len * .2, 20, 1, true); b.rotateX(-Math.PI / 2); mesh(b, m, g, 0, y, z + s * len * .42).rotation.y = s > 0 ? Math.PI : 0 }
  cylZ(g, M.knurl, r * .55, r * .55, .016, 0, y + r + .006, z, 10).rotation.x = Math.PI / 2; pinX(g, M.knurl, r * .55, r + .008, y, z, .014); for (const s of [-1, 1]) { ring(g, M.steel, r + .0025, .0035, y, z + s * len * .2); rbox(g, M.steel, .012, .016, .014, 0, y - r - .006, z + s * len * .2, .002) }
  const ret = new T.MeshBasicMaterial({ color: 0x050505 }); vm(ret); box(g, ret, r * 1.9, .0006, .0006, 0, y, z - len * .3); box(g, ret, .0006, r * 1.9, .0006, 0, y, z - len * .3); return V(0, y, z + len * .5) }
function dotOn(g, M, y, z) { rbox(g, M.blue, .03, .008, .04, 0, y, z, .002); const fr = new T.TorusGeometry(.014, .003, 6, 4); fr.rotateZ(Math.PI / 4); fr.scale(1, 1, 2.4); mesh(fr, M.blue, g, 0, y + .021, z - .008); const d = new T.MeshBasicMaterial({ color: new T.Color(3, .25, .2), toneMapped: false }); vm(d); mesh(new T.SphereGeometry(.0011, 6, 4), d, g, 0, y + .021, z - .008); return V(0, y + .021, z + .02) }
function bipod(g, M, y, z, down) { rbox(g, M.blue, .02, .012, .02, 0, y, z, .002); for (const s of [-1, 1]) { const l = cylZ(g, M.steel, .0035, .004, .2, 0, 0, 0, 8); if (down) { l.rotation.set(Math.PI / 2 - .25, 0, s * .32); l.position.set(s * .035, y - .09, z - .02) } else l.position.set(s * .012, y - .008, z + .1); const f = rbox(g, M.rubber, .012, .006, .022, 0, 0, 0, .002); f.position.copy(l.position).add(down ? V(s * .032, -.095, -.024) : V(0, 0, .1)) } }
function irons(g, M, y, zr, zf, hf) { rbox(g, M.steel, .014, .008, .012, 0, y - .004, zr, .0015); for (const s of [-1, 1]) rbox(g, M.steel, .003, .007, .004, s * .0048, y + .0025, zr, .0008); rbox(g, M.steel, .0026, hf || .012, .004, 0, y + .006 - (hf || .012) / 2, zf, .0008); rbox(g, M.steel, .01, .004, .012, 0, y - (hf || .012) + .004, zf, .001); return V(0, y + .006, zr) }
function muzzleDev(g, M, kind, y, z, r) { if (kind === 'brake') { rbox(g, M.blue, r * 3.2, r * 2.4, .05, 0, y, z - .025, .003); for (let i = 0; i < 2; i++) box(g, M.bore, r * 3.4, r * 1.1, .009, 0, y, z - .014 - i * .02); return z - .05 } if (kind === 'hider') { cz(g, M.steel, r * 1.3, z, z - .04, y); for (let i = 0; i < 5; i++) { const a = (i - 2) * 1.05; box(g, M.bore, .003, .003, .024, Math.sin(a) * r * 1.22, y + Math.cos(a) * r * 1.22, z - .022) } return z - .04 }
  if (kind === 'supp') { cz(g, M.poly, r * 2.3, z, z - .16, y, 0, null, 18); ring(g, M.steel, r * 2.1, .002, y, z - .002); return z - .16 } if (kind === 'bell') { cz(g, M.brass, r * 1.1, z, z - .09, y, 0, r * 2.6, 18); ring(g, M.brass, r * 2.6, .003, y, z - .09); return z - .09 } if (kind === 'emit') { for (let i = 0; i < 3; i++) ring(g, M.edge, r * (1.9 - i * .25), .0035, y, z - .012 - i * .02); const e = new T.MeshBasicMaterial({ color: new T.Color(.5, 1.8, 2.2), toneMapped: false }); vm(e); mesh(new T.SphereGeometry(r * .9, 10, 8), e, g, 0, y, z - .03); return z - .06 } ring(g, M.edge, r, .0012, y, z); return z }
// long gun: o = { L, rec:'ar|ak|bolt|lever|pump|dbl|bull|smg|lmg|hmg|energy|musket|harpoon|gl|rotary|nail', stock:'fixed|wood|fold|none', mag:'box|curved|drum|belt|tube|cell|none', scope, dot, bipod, muz, carry, furn }
function kitLong(o) { const M = wmats(), g = new T.Group(), F = o.furn, L = o.L, bore = .05, wood = F.wood || o.stock === 'wood', bull = o.rec === 'bull';
  const stockL = o.stock === 'none' ? 0 : bull ? L * .46 : clamp(L * .3, .16, .34), recL = bull ? .12 : clamp(L * .24, .13, .26), zR = .05, zF = zR - recL, zMz0 = -(L - stockL - zR), recM = o.rec === 'ar' || o.rec === 'smg' || bull || o.rec === 'energy' ? M.alu : M.blue, br = o.rec === 'hmg' ? .011 : o.rec === 'dbl' || o.rec === 'pump' || o.rec === 'gl' ? .011 : .0075;
  // receiver
  rbox(g, recM, .034, .056, recL + (bull ? stockL - .03 : 0), 0, bore - .014, (zR + zF) / 2 + (bull ? (stockL - .03) / 2 : 0), .005);
  if (o.rec === 'ar' || bull || o.rec === 'smg') { for (let i = 0; i < Math.floor(recL / .0145); i++) rbox(g, recM, .021, .006, .0066, 0, bore + .019, zR - .012 - i * .0145, .0012); rbox(g, recM, .017, .005, recL - .01, 0, bore + .0145, (zR + zF) / 2, .001); rbox(g, M.bore, .003, .018, .05, .0165, bore, zF + recL * .55, .001); pinX(g, M.edge, .0035, .0172, bore - .03, zR - .02, .003); pinX(g, M.edge, .0035, .0172, bore - .03, zF + .02, .003) }
  else if (o.rec === 'ak' || o.rec === 'lmg') { const t = new T.CylinderGeometry(.017, .017, recL * .86, 14, 1, false, -Math.PI / 2, Math.PI); t.rotateX(-Math.PI / 2); mesh(t, recM, g, 0, bore + .012, (zR + zF) / 2 - .01); rbox(g, M.steel, .006, .012, .03, .02, bore + .002, zF + recL * .45, .002); pinX(g, M.edge, .003, .0172, bore - .02, zF + .03, .003); rbox(g, M.steel, .004, .03, .008, .0185, bore - .02, zR - .05, .001).rotation.x = -.5 }
  else if (o.rec === 'bolt') { cz(g, M.blue, .0165, zR - .01, zF + .01, bore + .008, 0, null, 16); rbox(g, M.bore, .003, .012, .06, .0158, bore + .01, zF + recL * .5, .001); const h = cylZ(g, M.edge, .004, .004, .045, 0, 0, 0, 8); h.rotation.set(0, Math.PI / 2, -.6); h.position.set(.03, bore - .003, zR - .03); mesh(new T.SphereGeometry(.009, 10, 8), M.edge, g, .05, bore - .016, zR - .03) }
  else if (o.rec === 'lever') { const t = new T.TorusGeometry(.026, .0035, 6, 16); t.rotateY(Math.PI / 2); t.scale(1, .8, 1.6); mesh(t, M.blue, g, 0, -.03, .035); rbox(g, M.edge, .004, .016, .012, .012, bore + .012, zR - .02, .001); screw(g, M, .0035, .0175, bore - .01, zF + .05) }
  else if (o.rec === 'energy') { for (let i = 0; i < 3; i++) rbox(g, M.edge, .038, .004, .012, 0, bore + .016, zR - .03 - i * .03, .001); const e = new T.MeshBasicMaterial({ color: new T.Color(.4, 1.6, 2), toneMapped: false }); vm(e); rbox(g, e, .036, .012, recL * .5, 0, bore - .01, (zR + zF) / 2, .002); rbox(g, M.alu, .04, .02, recL * .56, 0, bore - .026, (zR + zF) / 2, .003) }
  else if (o.rec === 'hmg') { rbox(g, M.blue, .06, .07, recL, 0, bore - .005, (zR + zF) / 2, .006); for (const s of [-1, 1]) { cz(g, km('woodX', '#ffffff'), .011, zR + .09, zR + .02, bore - .012, s * .04); rbox(g, M.blue, .008, .05, .008, s * .04, bore - .012, zR + .012, .002) } rbox(g, M.steel, .03, .012, .02, 0, bore - .012, zR + .1, .003) }
  else if (o.rec === 'musket' || o.rec === 'dbl' || o.rec === 'pump' || o.rec === 'harpoon' || o.rec === 'gl') { screw(g, M, .0035, .0175, bore - .012, zF + recL * .4); if (o.rec === 'musket') { rbox(g, M.edge, .006, .02, .03, .019, bore + .005, zR - .04, .002); const hm = rbox(g, M.steel, .006, .03, .008, .019, bore + .028, zR - .012, .002); hm.rotation.x = .5; rbox(g, M.edge, .01, .006, .016, .019, bore + .016, zR - .06, .002) } }
  if (o.carry) { rbox(g, recM, .012, .008, recL * .7, 0, bore + .05, (zR + zF) / 2, .003); for (const z of [zR - .03, zF + .03]) rbox(g, recM, .01, .036, .012, 0, bore + .03, z, .002) }
  // grip + trigger
  const pg = !(o.rec === 'bolt' || o.rec === 'lever' || o.rec === 'musket' || o.rec === 'dbl' || o.rec === 'pump' || o.rec === 'harpoon' || o.rec === 'hmg') || o.pg;
  if (o.rec !== 'hmg') tguard(g, M, -.045, .006); if (pg) ext(g, F.wood ? F.m : km('stip', '#0c0c0e'), [[-.012, .012], [.02, .012], [.058, -.085], [.02, -.094], [.004, -.04], [-.016, -.014]], .028, .007);
  // stock
  const SM = wood ? km('woodX', '#ffffff') : F.m, zB = zR + stockL; let stockParts = [];
  if (o.stock === 'wood' || (!pg && o.stock !== 'none')) stockParts = [ext(g, SM, [[zR - .04, bore + .012], [zR + .03, bore - .002], [zR + .09, bore - .012], [zB - .01, bore - .03], [zB, bore - .14], [zB - .03, bore - .145], [zR + .12, bore - .09], [zR + .04, bore - .07], [zR - .005, bore - .078], [zR - .04, bore - .05]], .04, .009), ext(g, M.rubber, [[zB, bore - .028], [zB + .018, bore - .03], [zB + .018, bore - .142], [zB, bore - .14]], .041, .005)];
  else if (o.stock === 'fixed' && !bull) stockParts = [ext(g, SM, [[zR - .005, bore + .012], [zB, bore + .012], [zB + .004, bore - .11], [zB - .03, bore - .115], [zR + .07, bore - .03], [zR - .005, bore - .028]], .034, .007), ext(g, M.rubber, [[zB + .002, bore + .013], [zB + .014, bore + .01], [zB + .018, bore - .11], [zB + .006, bore - .112]], .035, .003)];
  else if (o.stock === 'fold') { stockParts = [cz(g, M.steel, .005, zB, zR, bore + .004, .012), cz(g, M.steel, .005, zB, zR, bore - .03, .012), rbox(g, M.rubber, .03, .1, .014, 0, bore - .03, zB + .004, .004)]; pinX(g, M.edge, .005, .018, bore - .012, zR + .008, .004) }
  else if (bull) stockParts = [ext(g, M.rubber, [[zB - .03, bore + .015], [zB - .012, bore + .012], [zB - .01, bore - .09], [zB - .03, bore - .09]], .036, .004)];
  // barrel, handguard, muzzle device
  const hgL = o.rec === 'smg' || bull ? Math.min(.14, -zMz0 + zF - .02) : clamp((zF - zMz0) * (o.rec === 'bolt' || o.rec === 'lever' || o.rec === 'musket' || o.rec === 'dbl' || o.rec === 'harpoon' ? .62 : .5), .08, .5), zH = zF - hgL; let zMz = zMz0;
  if (o.rec === 'dbl') { for (const s of [-1, 1]) cz(g, M.blue, br, zF + .01, zMz, bore, s * .0115, br * .97, 16); rbox(g, M.blue, .004, .004, zF - zMz, 0, bore + .011, (zF + zMz) / 2, .001); mesh(new T.SphereGeometry(.0028, 8, 6), M.bead, g, 0, bore + .016, zMz + .012); cz(g, M.bore, br * .82, zMz - .0005, zMz - .002, bore, .0115); cz(g, M.bore, br * .82, zMz - .0005, zMz - .002, bore, -.0115) }
  else if (o.rec === 'rotary') { for (let i = 0; i < 6; i++) cz(g, M.blue, .007, zF, zMz, bore + Math.cos(i * 1.047) * .024, Math.sin(i * 1.047) * .024); for (const z of [zF - .03, (zF + zMz) / 2, zMz + .02]) cz(g, M.steel, .036, z + .008, z - .008, bore, 0, null, 18); cz(g, M.alu, .045, zR - .01, zF - .01, bore, 0, null, 18); rbox(g, M.blue, .02, .02, .12, 0, bore + .06, zF + .02, .004); rbox(g, M.blue, .012, .05, .012, 0, bore + .035, zF + .07, .002); rbox(g, M.blue, .012, .05, .012, 0, bore + .035, zF - .03, .002) }
  else { cz(g, o.rec === 'energy' ? M.alu : M.blue, br * 1.15, zF + .01, zMz, bore, 0, br, 16); if (o.rec === 'pump') { cz(g, M.blue, .0125, zF, zMz + .05, bore - .026, 0, null, 16); cz(g, M.knurl, .0135, zMz + .05, zMz + .03, bore - .026, 0, null, 16) }
    if (o.rec === 'hmg') { cz(g, M.blue, .024, zF, zF - (zF - zMz) * .55, bore, 0, null, 18); for (let i = 0; i < 6; i++) for (const s of [-1, 1]) box(g, M.bore, .002, .008, .018, s * .0238, bore, zF - .03 - i * .04) }
    if (o.rec === 'gl') { cz(g, M.blue, .026, zF + .01, zMz, bore, 0, null, 20); cz(g, M.bore, .021, zMz - .0005, zMz - .003, bore, 0, null, 18); for (let i = 0; i < 4; i++) ring(g, M.steel, .0265, .002, bore, zF - .03 - i * .03) }
    if (o.rec === 'harpoon') { cz(g, M.edge, .004, zMz, zMz - .22, bore); const tip = new T.ConeGeometry(.012, .05, 4); tip.rotateX(-Math.PI / 2); mesh(tip, M.edge, g, 0, bore, zMz - .24); for (const s of [-1, 1]) { const bb = rbox(g, M.edge, .003, .003, .04, s * .012, bore, zMz - .2, .001); bb.rotation.y = s * .4 } cz(g, M.blue, .03, zF - .02, zF - .06, bore - .045, 0, null, 16); ring(g, M.steel, .03, .003, bore - .045, zF - .04).rotation.y = Math.PI / 2 }
    zMz = muzzleDev(g, M, o.muz || 'plain', bore, zMz, br) }
  if (o.rec === 'ar') { const h = new T.CylinderGeometry(.0225, .0255, hgL, 16); h.rotateX(-Math.PI / 2); mesh(h, F.m, g, 0, bore - .002, zF - hgL / 2); for (let i = 0; i < Math.floor(hgL / .022); i++) ring(g, F.m, .0245, .002, bore - .002, zF - .02 - i * .022); cz(g, M.alu, .018, zF + .004, zF - .01, bore, 0, .0165, 16) }
  else if (o.rec === 'ak' || o.rec === 'lmg') { ext(g, SM === M.rubber ? F.m : (F.wood ? F.m : km('woodX', '#ffffff')), [[zF, bore + .004], [zH, bore + .004], [zH, bore - .03], [zF, bore - .036]], .038, .008); cz(g, M.blue, .007, zF, zH - .04, bore + .022); rbox(g, M.blue, .014, .022, .016, 0, bore + .012, zH - .04, .002); cz(g, F.wood ? F.m : km('woodX', '#ffffff'), .012, zF - .01, zH + .01, bore + .022, 0, null, 12) }
  else if (o.rec === 'smg' || bull || o.rec === 'energy' || o.rec === 'nail') { rbox(g, o.rec === 'energy' ? M.alu : F.m, .036, .044, hgL, 0, bore - .004, zF - hgL / 2, .006); for (let i = 0; i < 3; i++) for (const s of [-1, 1]) box(g, M.bore, .002, .006, hgL * .18, s * .0182, bore + .004, zF - hgL * (.22 + i * .28)) }
  else if (o.rec === 'pump') { const f = new T.CylinderGeometry(.0235, .025, .17, 18); f.rotateX(-Math.PI / 2); f.scale(1, 1.1, 1); mesh(f, SM, g, 0, bore - .028, zF - .19); for (let i = 0; i < 8; i++) ring(g, SM, .0245, .0022, bore - .028, zF - .125 - i * .0165).scale.y = 1.1 }
  else if (o.rec !== 'hmg' && o.rec !== 'rotary' && o.rec !== 'gl') ext(g, SM, [[zF + .01, bore - .004], [zH, bore - .004], [zH - .012, bore - .02], [zH, bore - .034], [zF + .01, bore - .04]], .036, .009), o.rec === 'musket' && [zF - hgL * .3, zF - hgL * .8].forEach(z => ring(g, M.brass, .0145, .0028, bore - .012, z)), o.rec === 'musket' && cz(g, M.edge, .003, zF - .02, zMz + .03, bore - .02);
  // magazine
  const zM = bull ? zR + stockL * .35 : zF + recL * .32;
  if (o.mag === 'box') { ext(g, M.mag, [[zM + .028, bore - .04], [zM - .028, bore - .04], [zM - .034, bore - .15], [zM + .022, bore - .15]], .024, .003); rbox(g, M.poly, .027, .008, .06, 0, bore - .153, zM - .006, .002) }
  else if (o.mag === 'curved') { ext(g, M.mag, [[zM + .03, bore - .04], [zM - .03, bore - .04], [zM - .05, bore - .12], [zM - .085, bore - .19], [zM - .03, bore - .21], [zM - .0, bore - .13]], .024, .003); for (const s of [-1, 1]) for (let i = 0; i < 3; i++) box(g, M.mag, .0015, .11, .004, s * .0122, bore - .1, zM - .012 - i * .013).rotation.x = -.3 }
  else if (o.mag === 'drum') { const dr = new T.CylinderGeometry(.055, .055, .05, 22); dr.rotateZ(Math.PI / 2); mesh(dr, M.mag, g, 0, bore - .095, zM); const dc = new T.CylinderGeometry(.02, .02, .054, 14); dc.rotateZ(Math.PI / 2); mesh(dc, M.edge, g, 0, bore - .095, zM); rbox(g, M.mag, .026, .03, .04, 0, bore - .045, zM, .003) }
  else if (o.mag === 'belt') { rbox(g, km('poly', '#3d4a32'), .07, .09, .11, -.05, bore - .075, zM, .008); rbox(g, M.blue, .04, .008, .06, -.02, bore + .014, zM, .002); for (let i = 0; i < 5; i++) cz(g, M.brass, .0045, zM + .03, zM - .02, bore - .02 - i * .001, -.022 - i * .009, .003, 8) }
  else if (o.mag === 'cell') { rbox(g, M.alu, .03, .05, .06, 0, bore - .065, zM, .005); const e = new T.MeshBasicMaterial({ color: new T.Color(.4, 1.6, 2), toneMapped: false }); vm(e); for (const s of [-1, 1]) box(g, e, .002, .03, .04, s * .0155, bore - .065, zM) }
  // sights / optics / bipod
  let sight, scope = false; if (o.scope) { sight = scopeOn(g, M, bore + .05, (zR + zF) / 2 - .02, clamp(L * .2, .16, .24), .0125); scope = true } else if (o.dot) sight = dotOn(g, M, bore + .026, (zR + zF) / 2);
  else sight = irons(g, M, bore + (o.rec === 'hmg' ? .07 : .052), zR - .02, o.rec === 'dbl' || o.rec === 'pump' ? zF - .02 : zMz0 + .03, o.rec === 'hmg' ? .06 : .05);
  if (o.bipod) bipod(g, M, bore - .03, zH - .03, false);
  const C = { g, cls: 'long', len: L, G: V(0, 0, 0), muzzle: V(0, bore, zMz), sight, scope, fore: V(0, bore - .06, o.rec === 'pump' ? zF - .19 : bull ? zF - hgL * .5 : zF - hgL * .55), port: V(.022, bore, zF + recL * .55), stock: stockParts.filter(Boolean) }; if (o.rec === 'hmg' || o.rec === 'rotary') C.cls = 'launcher'; return C }
// handguns: o = { L, kind:'auto|revolver|mp|flint|flare|zip|nail|tranq|energy|sawed', furn }
function kitHand(o) { const M = wmats(), g = new T.Group(), F = o.furn, L = clamp(o.L, .16, .42), bore = .052, zR = .045, zMz = zR - L, GM = F.wood ? F.m : km('stip', '#0c0c0e'), k = o.kind; let sy = bore + .022, zs = zR - .012, mzK = 'plain', br = .0062, energy = k === 'energy';
  const grip = (pts) => ext(g, GM, pts || [[-.016, .014], [.024, .014], [.056, -.088], [.014, -.096], [.0, -.04], [-.02, -.012]], .03, .008);
  if (k === 'auto' || k === 'mp' || k === 'tranq' || energy) { rbox(g, energy ? M.alu : M.blue, .028, .028, L * (k === 'tranq' ? .5 : .92), 0, bore + .004, zR - L * (k === 'tranq' ? .25 : .46), .004); rbox(g, energy ? M.alu : M.steel, .027, .022, L * .6, 0, bore - .02, zR - L * .36, .004); grip(); tguard(g, M, -.045, bore - .034); for (let i = 0; i < 6; i++) box(g, M.bore, .0285, .012, .0018, 0, bore + .006, zR - .014 - i * .005); rbox(g, M.bore, .003, .01, .03, .013, bore + .008, zR - L * .5, .001);
    if (k === 'mp') { ext(g, M.mag, [[.03, -.09], [.002, -.096], [.018, -.17], [.05, -.164]], .022, .003); rbox(g, M.poly, .02, .05, .022, 0, bore - .06, zMz + .04, .004); mzK = 'hider' } if (k === 'tranq') { br = .005; cz(g, M.blue, br, zR - L * .5, zMz, bore + .004, 0, null, 12); cz(g, M.alu, .013, zR - .02, zR - .09, bore - .024, 0, null, 14) }
    if (energy) { for (let i = 0; i < 3; i++) rbox(g, M.edge, .032, .004, .01, 0, bore + .02, zR - .03 - i * .026, .001); const e = new T.MeshBasicMaterial({ color: new T.Color(.4, 1.6, 2), toneMapped: false }); vm(e); rbox(g, e, .0295, .008, L * .4, 0, bore - .006, zR - L * .45, .001); mzK = 'emit' } else if (k !== 'tranq') { const h = rbox(g, M.steel, .008, .016, .01, 0, bore + .012, zR + .003, .002); h.rotation.x = -.4 } rbox(g, M.steel, .022, .006, .036, 0, -.094, .034, .002) }
  else if (k === 'revolver') { rbox(g, M.blue, .024, .05, .07, 0, bore - .004, zR - .035, .005); const cy = new T.CylinderGeometry(.021, .021, .042, 18); cy.rotateX(Math.PI / 2); mesh(cy, M.steel, g, 0, bore, zR - .058); for (let i = 0; i < 6; i++) { const f = new T.CylinderGeometry(.0045, .0045, .03, 8); f.rotateX(Math.PI / 2); mesh(f, M.bore, g, Math.sin(i * 1.047) * .021, bore + Math.cos(i * 1.047) * .021, zR - .064) } rbox(g, M.blue, .016, .012, .03, 0, bore + .024, zR - .058, .003);
    cz(g, M.blue, .0085, zR - .08, zMz, bore, 0, .0078, 14); rbox(g, M.blue, .006, .008, L - .1, 0, bore + .011, (zR - .08 + zMz) / 2, .002); cz(g, M.blue, .005, zR - .08, zMz + .03, bore - .013); grip([[-.012, .01], [.024, .016], [.06, -.03], [.07, -.088], [.03, -.098], [.012, -.04], [-.014, -.014]]); tguard(g, M, -.04, bore - .036); const h = rbox(g, M.steel, .008, .02, .008, 0, bore + .026, zR + .004, .002); h.rotation.x = -.6; br = .0078; sy = bore + .028 }
  else if (k === 'flint') { ext(g, km('woodX', '#ffffff'), [[zMz + .03, bore - .004], [zR - .02, bore - .004], [zR + .02, bore - .02], [zR + .075, bore - .1], [zR + .05, bore - .12], [zR + .0, bore - .05], [zMz + .03, bore - .03]], .034, .009); mesh(new T.SphereGeometry(.02, 12, 8), M.brass, g, 0, bore - .115, zR + .064); cz(g, M.blue, .0095, zR - .02, zMz, bore + .006, 0, .0085, 12); rbox(g, M.edge, .006, .02, .034, .02, bore + .002, zR - .05, .002); const hm = rbox(g, M.steel, .006, .032, .008, .02, bore + .03, zR - .022, .002); hm.rotation.x = .5; rbox(g, M.edge, .012, .006, .016, .02, bore + .018, zR - .072, .002); tguard(g, M, zR - .06, bore - .034); cz(g, M.edge, .003, zR - .08, zMz + .01, bore - .02); [zMz + .05, zR - .1].forEach(z => ring(g, M.brass, .0135, .0025, bore, z)); br = .0085; sy = bore + .017; bore; }
  else if (k === 'flare') { rbox(g, km('poly', '#b4401a'), .03, .034, .08, 0, bore - .004, zR - .04, .006); cz(g, km('poly', '#b4401a'), .019, zR - .07, zMz, bore, 0, null, 18); cz(g, M.bore, .0155, zMz - .0005, zMz - .003, bore, 0, null, 14); grip(); tguard(g, M, -.045, bore - .034); const h = rbox(g, M.steel, .008, .018, .01, 0, bore + .016, zR + .002, .002); h.rotation.x = -.5; br = .0155; sy = bore + .02 }
  else if (k === 'zip') { cz(g, M.steel, .009, zR, zMz, bore, 0, null, 12); for (const z of [zR - .02, zMz + .03]) ring(g, M.edge, .0105, .0022, bore, z); grip([[-.01, .04], [.02, .04], [.04, -.08], [.012, -.086]]); for (let i = 0; i < 5; i++) ring(g, km('poly', '#16161a'), .017, .003, -.01 - i * .014, .018 + i * .005).rotation.x = Math.PI / 2 + .3; rbox(g, M.edge, .004, .03, .004, 0, bore - .03, -.03, .001).rotation.x = .3; br = .007; sy = bore + .011 }
  else if (k === 'nail') { rbox(g, km('poly', '#c9a21a'), .05, .07, .1, 0, bore + .004, zR - .05, .01); rbox(g, M.blue, .026, .03, L - .12, 0, bore - .004, zR - .1 - (L - .12) / 2, .004); cz(g, M.steel, .006, zMz + .03, zMz, bore - .004); ext(g, M.mag, [[zMz + .02, bore - .022], [zMz + .05, bore - .022], [.05, -.1], [.02, -.1]], .014, .002); grip(); tguard(g, M, -.045, bore - .034); br = .006; sy = bore + .04 }
  else if (k === 'sawed') { ext(g, km('woodX', '#ffffff'), [[zR - .04, bore + .012], [zR + .02, bore - .004], [zR + .08, bore - .09], [zR + .05, bore - .11], [zR + .0, bore - .05], [zR - .04, bore - .044]], .038, .009); rbox(g, M.blue, .036, .046, .09, 0, bore - .004, zR - .08, .005); for (const s of [-1, 1]) { cz(g, M.blue, .011, zR - .12, zMz, bore, s * .0115, null, 16); cz(g, M.bore, .0092, zMz - .0005, zMz - .002, bore, s * .0115) } rbox(g, M.blue, .004, .004, L - .16, 0, bore + .011, (zR - .12 + zMz) / 2, .001); ext(g, km('woodX', '#ffffff'), [[zR - .13, bore - .012], [zMz + .04, bore - .012], [zMz + .05, bore - .034], [zR - .13, bore - .034]], .04, .008); tguard(g, M, zR - .07, bore - .034); for (const s of [-1, 1]) { const h = rbox(g, M.steel, .006, .016, .008, s * .01, bore + .022, zR - .04, .002); h.rotation.x = -.5 } rbox(g, M.edge, .008, .006, .03, 0, bore + .022, zR - .075, .002); br = .0092; sy = bore + .016 }
  if (k !== 'sawed' && k !== 'flint' && k !== 'zip') { if (k === 'auto' || k === 'mp' || energy) cz(g, energy ? M.alu : M.steel, br, zMz + .012, zMz, bore + .004, 0, null, 12); }
  const by = k === 'auto' || k === 'mp' || k === 'tranq' || energy ? bore + .004 : k === 'flint' ? bore + .006 : k === 'nail' ? bore - .004 : bore; let zEnd = muzzleDev(g, M, mzK, by, zMz, br); if (!energy && k !== 'sawed') cz(g, M.bore, br * .7, zEnd - .0004, zEnd - .002, by, 0, null, 10);
  const sight = irons(g, M, sy, zs, zMz + .014, .008); return { g, cls: 'handgun', len: L, G: V(0, 0, 0), muzzle: V(0, by, zEnd), sight, fore: V(0, by - .03, zMz + L * .4), port: V(.018, by + .004, zR - L * .45) } }
// launchers / heavy tubes: kind 'rpg|mortar|flame'
function kitTube(o) { const M = wmats(), g = new T.Group(), F = o.furn, L = o.kind === 'mortar' ? .72 : clamp(o.L, .7, 1.3); let y = .085; const zR = L * .42, zF = zR - L, OD = km('poly', '#3d4a32'), k = o.kind; let sight, mz;
  if (k === 'flame') { const bore = .05; cz(g, M.blue, .011, .05, zF + .06, bore, 0, null, 14); cz(g, M.steel, .016, zF + .06, zF, bore, 0, .02, 16); cz(g, M.bore, .012, zF - .0005, zF - .003, bore); cz(g, M.edge, .003, zF + .12, zF - .012, bore + .024); rbox(g, M.blue, .01, .014, .03, 0, bore + .016, zF + .1, .002); rbox(g, M.blue, .034, .05, .12, 0, bore - .012, 0, .006); ext(g, km('stip', '#0c0c0e'), [[-.012, .012], [.02, .012], [.058, -.085], [.02, -.094], [.004, -.04], [-.016, -.014]], .028, .007); tguard(g, M, -.045, .006); rbox(g, M.blue, .026, .04, .03, 0, bore - .03, zF + L * .45, .004); rbox(g, km('stip', '#0c0c0e'), .028, .08, .03, 0, bore - .08, zF + L * .45, .008);
    const tk = cz(g, km('poly', '#7a2a1c'), .04, .3, .08, bore - .07, 0, null, 18); mesh(new T.SphereGeometry(.04, 14, 10), km('poly', '#7a2a1c'), g, 0, bore - .07, .3); mesh(new T.SphereGeometry(.04, 14, 10), km('poly', '#7a2a1c'), g, 0, bore - .07, .08); ring(g, M.steel, .041, .003, bore - .07, .19); const hs = new T.TorusGeometry(.05, .006, 8, 16, Math.PI); hs.rotateY(Math.PI / 2); mesh(hs, M.rubber, g, 0, bore - .02, .1).rotation.x = -.4; cz(g, M.brass, .008, .07, .05, bore - .03);
    return { g, cls: 'long', len: L, G: V(0, 0, 0), muzzle: V(0, bore, zF), sight: irons(g, M, bore + .034, .03, zF + .08, .012), fore: V(0, bore - .04, zF + L * .45), port: null } }
  if (k === 'mortar') { y = .05; const zF0 = zF; cz(g, OD, .031, zR * .6, zF, y, 0, null, 20); cz(g, M.bore, .026, zF - .0005, zF - .004, y, 0, null, 18); ring(g, M.steel, .032, .004, y, zF + .01); ring(g, M.steel, .032, .004, y, zR * .6 - .02); mesh(new T.SphereGeometry(.026, 12, 8), M.steel, g, 0, y, zR * .6 + .02); rbox(g, M.blue, .16, .012, .12, 0, y - .06, zR * .6 + .03, .004); bipod(g, M, y - .04, zF + .25, true); rbox(g, M.blue, .03, .05, .05, 0, y - .05, 0, .005); ext(g, km('stip', '#0c0c0e'), [[-.012, .04], [.02, .04], [.05, -.06], [.016, -.07]], .028, .007); rbox(g, M.blue, .02, .03, .03, -.05, y + .03, zF + .2, .003); return { g, cls: 'long', len: L, G: V(0, 0, 0), muzzle: V(0, y, zF), sight: V(-.05, y + .05, .0), fore: V(0, y - .05, zF + L * .4), port: null, eye: .5, hip: { p: [.13, -.25, -.26], r: [.22, .42, -.12] } } }
  // shoulder-fired rocket: tube, flared venturi, heat shield, grips, optic, warhead on the front
  cz(g, OD, .036, zR, zF, y, 0, null, 22); const vz = new T.CylinderGeometry(.036, .06, .16, 22, 1, true); vz.rotateX(Math.PI / 2); const vm2 = OD.clone(); vm2.side = T.DoubleSide; vm(vm2); mesh(vz, vm2, g, 0, y, zR + .08); cz(g, km('woodX', '#ffffff'), .04, zR - .1, zR - .36, y, 0, null, 22); for (const z of [zR - .1, zR - .36, zF + .05]) ring(g, M.steel, .041, .003, y, z);
  rbox(g, M.blue, .026, .04, .06, 0, y - .05, 0, .004); ext(g, km('woodX', '#ffffff'), [[-.012, .04], [.02, .04], [.05, -.07], [.016, -.08], [-.014, .0]], .028, .007); tguard(g, M, -.04, .026); ext(g, km('woodX', '#ffffff'), [[-.17, .05], [-.14, .05], [-.125, -.06], [-.155, -.065]], .028, .007);
  const wh = new T.CylinderGeometry(.03, .05, .12, 20); wh.rotateX(-Math.PI / 2); mesh(wh, OD, g, 0, y, zF - .1); cz(g, OD, .05, zF - .16, zF - .22, y, 0, null, 20); const nose = new T.ConeGeometry(.05, .14, 20); nose.rotateX(-Math.PI / 2); mesh(nose, OD, g, 0, y, zF - .29); cz(g, M.edge, .008, zF - .36, zF - .39, y); cz(g, OD, .03, zF, zF - .04, y);
  rbox(g, M.blue, .03, .05, .09, -.055, y + .03, -.05, .005); cz(g, M.bore, .012, -.005, -.007, y + .034, -.055); rbox(g, M.steel, .012, .016, .03, -.036, y + .01, -.05, .002); rbox(g, M.steel, .004, .05, .004, 0, y + .06, zF + .06, .001);
  return { g, cls: 'launcher', len: L, G: V(0, 0, 0), muzzle: V(0, y, zF - .39), sight: V(-.055, y + .034, -.005), fore: V(0, y - .06, -.15), port: null } }
// bows, crossbows, slingshot, blowgun
function curveTube(g, m, pts, r) { const c = new T.CatmullRomCurve3(pts.map(q => V(q[0], q[1], q[2]))); return mesh(new T.TubeGeometry(c, 24, r, 8, false), m, g) }
function line(g, a, b, r) { const m = new T.MeshBasicMaterial({ color: 0xd8d2c0 }); vm(m); const d = V(b[0] - a[0], b[1] - a[1], b[2] - a[2]), l = d.length(), o = mesh(new T.CylinderGeometry(r || .0012, r || .0012, l, 5), m, g, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); o.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); return o }
function arrow(g, M, y, z0, z1, x) { cz(g, km('woodX', '#ffffff'), .0035, z0, z1, y, x || 0, null, 8); const t = new T.ConeGeometry(.008, .035, 4); t.rotateX(-Math.PI / 2); mesh(t, M.edge, g, x || 0, y, z1 - .016); for (let i = 0; i < 3; i++) { const f = rbox(g, km('poly', '#a8a090'), .0012, .014, .05, x || 0, y, z0 - .04, .0005); f.rotation.z = i * 2.094; f.position.y += Math.cos(i * 2.094) * .008; f.position.x += -Math.sin(i * 2.094) * .008 } }
function kitBow(o) { const M = wmats(), g = new T.Group(), H = clamp(o.L, 1.1, 1.75) / 2, rec = o.recurve, W = km('woodX', '#ffffff');
  curveTube(g, W, [[0, H, .1], [0, H * .8, rec ? -.02 : .04], [0, H * .4, -.03], [0, .08, -.005], [0, 0, 0], [0, -.08, -.005], [0, -H * .4, -.03], [0, -H * .8, rec ? -.02 : .04], [0, -H, .1]], .011); rbox(g, km('stip', '#1a1410'), .026, .13, .03, 0, 0, .002, .01); rbox(g, W, .012, .006, .03, .012, .03, -.012, .002);
  line(g, [0, H, .1], [0, 0, .16]); line(g, [0, -H, .1], [0, 0, .16]); arrow(g, M, .034, .16, -.52, .012); for (const s of [-1, 1]) mesh(new T.SphereGeometry(.008, 8, 6), M.edge, g, 0, s * H, .1);
  return { g, cls: 'bow', len: .1, G: V(0, 0, 0), muzzle: V(.012, .034, -.55), sight: null } }
function kitXbow(o) { const C = kitLong({ L: clamp(o.L, .6, .9), rec: 'harpoon', stock: 'wood', mag: 'none', furn: { wood: true, m: km('woodX', '#ffffff') }, pg: false }), g = C.g, M = wmats(), bore = .05, zP = C.muzzle.z + .28; g.children.slice().forEach(c => { if (c.position.z < zP - .05 && Math.abs(c.position.y - bore) < .012 || (c.geometry && c.geometry.type === 'ConeGeometry')) g.remove(c) });
  curveTube(g, M.blue, [[-.3, bore, zP + .11], [-.2, bore, zP + .03], [-.06, bore, zP], [0, bore, zP - .004], [.06, bore, zP], [.2, bore, zP + .03], [.3, bore, zP + .11]], .009); line(g, [-.3, bore, zP + .11], [0, bore + .004, zP + .3]); line(g, [.3, bore, zP + .11], [0, bore + .004, zP + .3]); rbox(g, M.blue, .05, .03, .04, 0, bore - .006, zP, .004);
  const st = new T.TorusGeometry(.035, .004, 6, 14, Math.PI); st.rotateX(-Math.PI / 2); mesh(st, M.steel, g, 0, bore - .01, zP - .02); rbox(g, M.steel, .02, .006, .32, 0, bore + .001, zP + .15, .002); arrow(g, M, bore + .008, zP + .3, zP - .08); C.muzzle.set(0, bore + .008, zP - .1); C.sight = scopeOn(g, M, bore + .06, .0, .18, .014); C.scope = true; C.fore.z = zP + .16; C.quiet = true; return C }
function kitMisc(kind, o) { const M = wmats(), g = new T.Group(), W = km('woodX', '#ffffff');
  if (kind === 'sling') { cz(g, W, .012, .0, -.0, 0); const h = mesh(new T.CylinderGeometry(.012, .014, .11, 10), W, g, 0, -.02, 0); for (const s of [-1, 1]) { const a = mesh(new T.CylinderGeometry(.008, .01, .1, 8), W, g, s * .035, .07, 0); a.rotation.z = -s * .45; line(g, [s * .055, .115, 0], [0, .1, .12], .003) } rbox(g, km('poly', '#3a2a1c'), .04, .03, .006, 0, .1, .122, .003); return { g, cls: 'thrown', len: .2, G: V(0, -.02, 0), muzzle: V(0, .1, -.05) } }
  const L = clamp(o.L, .9, 1.3); cz(g, W, .012, .12, -(L - .12), .05, 0, .011, 14); for (const z of [.1, -.2, -(L - .14)]) ring(g, km('poly', '#2a1c12'), .0125, .003, .05, z); cz(g, M.bore, .008, -(L - .12) - .0004, -(L - .12) - .003, .05); cz(g, km('poly', '#3a2a1c'), .016, .15, .11, .05, 0, .012, 12); return { g, cls: 'long', len: L, G: V(0, .03, 0), muzzle: V(0, .05, -(L - .12)), sight: V(0, .09, .1), fore: V(0, .012, -.35), port: null, quiet: true } }
// melee: o = { L, head:'blade|katana|saber|rapier|great|knife|dagger|cleaver|machete|shiv|bayonet|axe|battleaxe|tomahawk|hammer|sledge|mace|morning|club|bat|spear|pike|javelin|halberd|glaive|trident|scythe|pick|shovel|staff|crowbar|wrench|pan|tonfa|baton|flail|nunchaku|chainsaw|knuckles' }
function kitMelee(o) { const M = wmats(), g = new T.Group(), L = o.L, h = o.head, W = km('woodX', '#ffffff'), wrap = km('stip', '#1a1512'), pole = L > 1.45 && !/blade|katana|saber|rapier|great/.test(h), hl = pole ? L : /axe|hammer|sledge|mace|morning|club|pick|shovel|flail|tomahawk|scythe|staff/.test(h) ? L * .78 : Math.min(.2, Math.max(.1, L * .22)), zB = pole ? L * .28 : /axe|hammer|sledge|mace|morning|club|pick|shovel|flail|tomahawk|scythe|staff/.test(h) ? Math.min(.14, L * .2) : hl * .5, zT = zB - L;
  const blade = (pts, th, m) => { const b = ext(g, m || M.edge, pts, th || .005, (th || .005) * .46); return b }, wrapH = (z0, z1, r) => { cz(g, wrap, r || .014, z0, z1, 0, 0, null, 12); for (let z = z0 - .012; z > z1 + .008; z -= .016) ring(g, wrap, (r || .014) + .0012, .0018, 0, z) };
  if (/blade|katana|saber|rapier|great|knife|dagger|cleaver|machete|shiv|bayonet/.test(h)) { const big = h === 'great', gz = zB - hl, w = h === 'great' ? .05 : h === 'rapier' ? .012 : h === 'cleaver' ? .085 : h === 'machete' ? .055 : h === 'knife' || h === 'dagger' || h === 'shiv' || h === 'bayonet' ? .026 : .034, curve = h === 'katana' || h === 'saber' ? .05 : h === 'machete' ? -.02 : 0;
    if (h === 'shiv') { rbox(g, km('poly', '#5a5448'), .02, .022, hl, 0, 0, zB - hl / 2, .006); for (let z = zB - .01; z > gz + .01; z -= .012) ring(g, km('poly', '#8a8272'), .013, .002, 0, z) } else { wrapH(zB, gz, big ? .016 : .013); mesh(new T.SphereGeometry(big ? .022 : .016, 12, 8), h === 'katana' ? M.blue : M.brass, g, 0, 0, zB + .006).scale.set(.8, 1, 1) }
    if (h === 'katana') { const t = new T.CylinderGeometry(.036, .036, .005, 20); t.rotateX(Math.PI / 2); mesh(t, M.blue, g, 0, 0, gz); cz(g, M.brass, .013, gz - .004, gz - .024, 0, 0, null, 8) } else if (h === 'rapier') { ring(g, M.brass, .045, .004, 0, gz - .01); rbox(g, M.brass, .16, .008, .008, 0, 0, gz, .003); const kb = new T.TorusGeometry(.05, .004, 6, 14, Math.PI); kb.rotateY(Math.PI / 2); kb.rotateX(Math.PI); mesh(kb, M.brass, g, 0, -.012, gz + hl * .5).scale.z = hl / .1 } else if (h === 'saber') { rbox(g, M.brass, .05, .014, .01, 0, 0, gz, .003); const kb = new T.TorusGeometry(.05, .004, 6, 14, Math.PI); kb.rotateY(Math.PI / 2); kb.rotateX(Math.PI); mesh(kb, M.brass, g, 0, -.012, gz + hl * .5).scale.z = hl / .1 }
    else if (h !== 'shiv' && h !== 'cleaver' && h !== 'machete') rbox(g, big || h === 'blade' ? M.brass : M.blue, big ? .03 : .02, big ? .22 : h === 'blade' ? .16 : .07, .012, 0, 0, gz - .004, .004);
    const n = 9, top = [], bot = []; for (let i = 0; i <= n; i++) { const u = i / n, z = lerp(gz - .01, zT, u), c = curve * Math.sin(u * Math.PI * .5) * u, ww = h === 'cleaver' ? w * (u < .92 ? 1 : .7) : h === 'machete' ? w * (.6 + .5 * Math.sin(u * 2.4)) : w * (u < .8 ? 1 - u * .12 : (1 - u) * 4.4 * .9 + .02); top.push([z, c + (h === 'katana' || h === 'saber' || h === 'machete' || h === 'cleaver' || h === 'knife' ? ww * .35 : ww / 2)]); bot.push([z, c - (h === 'katana' || h === 'saber' || h === 'machete' || h === 'cleaver' || h === 'knife' ? ww * .65 : ww / 2)]) }
    blade(top.concat(bot.reverse()), big ? .007 : h === 'rapier' ? .006 : .0045); if (!/rapier|shiv|cleaver/.test(h)) for (const s of [-1, 1]) box(g, M.steel, .0006, w * .22, (gz - zT) * .6, s * (big ? .0037 : .0024), curve * .2 + (h === 'katana' || h === 'saber' ? w * .08 : 0), lerp(gz, zT, .38)); if (h === 'cleaver') pinX(g, M.bore, .006, 0, .012, zT + .03, .008) }
  else { // hafted and odd tools
    const r = pole ? .0145 : h === 'bat' ? .014 : h === 'sledge' ? .017 : .015, metal = /crowbar|wrench|pan|baton|tonfa|knuckles|chainsaw/.test(h);
    if (!metal && h !== 'flail' && h !== 'nunchaku') { cz(g, W, r, zB, h === 'bat' ? zB - L * .35 : zT + (pole ? .0 : .02), 0, 0, null, 14); if (!pole) wrapH(zB, zB - Math.min(.2, hl * .4), r + .001); else { wrapH(.08, -.1, r + .001); wrapH(-L * .26 + .08, -L * .26 - .1, r + .001) } mesh(new T.SphereGeometry(r * 1.15, 10, 8), pole ? M.steel : W, g, 0, 0, zB) }
    if (h === 'axe' || h === 'tomahawk' || h === 'battleaxe') { const s = h === 'battleaxe' ? 1.5 : h === 'tomahawk' ? .8 : 1.1, z = zT + .05; rbox(g, M.blue, .03, .04 * s, .05 * s, 0, 0, z, .006); blade([[z + .03 * s, -.015], [z + .045 * s, -.11 * s], [z - .05 * s, -.11 * s], [z - .03 * s, -.015]], .02, M.steel); blade([[z + .047 * s, -.1 * s], [z + .05 * s, -.125 * s], [z - .055 * s, -.125 * s], [z - .052 * s, -.1 * s]], .006, M.edge); if (h === 'battleaxe') { blade([[z + .03 * s, .015], [z + .045 * s, .11 * s], [z - .05 * s, .11 * s], [z - .03 * s, .015]], .02, M.steel); blade([[z + .047 * s, .1 * s], [z + .05 * s, .125 * s], [z - .055 * s, .125 * s], [z - .052 * s, .1 * s]], .006, M.edge) } else if (h === 'tomahawk') { const sp = new T.ConeGeometry(.01, .05, 6); mesh(sp, M.steel, g, 0, .045, z) } }
    else if (h === 'hammer' || h === 'sledge') { const s = h === 'sledge' ? 1.7 : 1, z = zT + .03 * s; rbox(g, M.blue, .034 * s, .1 * s, .04 * s, 0, 0, z, .006 * s); for (const q of [-1, 1]) rbox(g, M.edge, .036 * s, .012 * s, .042 * s, 0, q * .05 * s, z, .004 * s); if (h === 'hammer') { const cl = blade([[z + .012, .04], [z + .03, .09], [z + .016, .1], [z - .012, .05]], .028, M.blue); } }
    else if (h === 'mace' || h === 'morning' || h === 'club') { const z = zT + .06; if (h === 'club') { cz(g, W, .034, zB - L * .45, zT, 0, 0, .03, 14); for (let i = 0; i < 10; i++) { const sp = new T.ConeGeometry(.007, .035, 6); const m = mesh(sp, M.edge, g, 0, 0, 0), a = i * 1.26; m.position.set(Math.sin(a) * .04, Math.cos(a) * .04, zT + .03 + (i % 5) * .045); m.rotation.z = -a } } else { mesh(new T.SphereGeometry(.045, 16, 12), M.blue, g, 0, 0, z); if (h === 'mace') for (let i = 0; i < 6; i++) { const f = blade([[z + .05, 0], [z + .02, .07], [z - .03, .07], [z - .05, 0]], .008, M.steel); f.rotation.z = i * 1.047 } else for (let i = 0; i < 14; i++) { const a = i * 2.4, b = Math.acos(1 - 2 * (i + .5) / 14), d = V(Math.sin(b) * Math.cos(a), Math.sin(b) * Math.sin(a), Math.cos(b)), sp = mesh(new T.ConeGeometry(.008, .045, 6), M.edge, g, d.x * .06, d.y * .06, z + d.z * .06); sp.quaternion.setFromUnitVectors(V(0, 1, 0), d) } ring(g, M.steel, .017, .004, 0, z + .05) } }
    else if (h === 'bat') { cz(g, W, .014, zB - L * .35, zT, 0, 0, .033, 16); mesh(new T.SphereGeometry(.033, 14, 10), W, g, 0, 0, zT).scale.z = .5; mesh(new T.CylinderGeometry(.022, .022, .012, 14), W, g, 0, 0, zB + .004).rotation.x = Math.PI / 2 }
    else if (/spear|pike|javelin|halberd|glaive|trident/.test(h)) { const z = zT; if (h === 'trident') { rbox(g, M.blue, .12, .014, .016, 0, 0, z + .16, .004); for (const s of [-1, 0, 1]) { cz(g, M.steel, .006, z + .16, z + (s ? .03 : 0), 0, s * .052); const t = new T.ConeGeometry(.012, .05, 4); t.rotateX(-Math.PI / 2); mesh(t, M.edge, g, s * .052, 0, z + (s ? .01 : -.02)) } } else if (h === 'glaive') blade([[z + .34, .012], [z + .3, .05], [z + .06, .06], [z - .04, .0], [z + .34, -.012]], .006); else { blade([[z + .22, 0], [z + .16, .032], [z, 0], [z + .16, -.032]], .008); cz(g, M.blue, .017, z + .3, z + .2, 0, 0, .012, 12) }
      if (h === 'halberd') { blade([[z + .42, -.012], [z + .46, -.13], [z + .3, -.13], [z + .34, -.012]], .008, M.steel); blade([[z + .465, -.12], [z + .47, -.145], [z + .29, -.145], [z + .295, -.12]], .005); blade([[z + .4, .012], [z + .38, .09], [z + .36, .012]], .008, M.steel) } if (h === 'javelin') wrapH(-.02, -.2, r + .001) }
    else if (h === 'scythe') { cz(g, W, r, zT + .3, zT + .02, 0); blade([[zT + .06, .0], [zT + .04, -.12], [zT + .0, -.3], [zT - .05, -.46], [zT - .0, -.3], [zT + .02, -.02]], .006); const hd = cz(g, W, .012, 0, -.1, -.06); hd.rotation.x = Math.PI / 2; hd.position.set(0, -.05, -L * .3) }
    else if (h === 'pick') { const z = zT + .04; rbox(g, M.blue, .03, .05, .04, 0, 0, z, .005); curveTube(g, M.steel, [[0, .3, z + .06], [0, .16, z + .01], [0, 0, z - .01], [0, -.16, z + .01], [0, -.3, z + .06]], .012); for (const s of [-1, 1]) { const t = mesh(new T.ConeGeometry(.012, .06, 6), M.edge, g, 0, s * .32, z + .07); t.rotation.x = s > 0 ? -.3 : Math.PI + .3 } }
    else if (h === 'shovel') { const z = zT + .22; blade([[z, .0], [z - .02, .09], [z - .2, .085], [z - .27, 0], [z - .2, -.085], [z - .02, -.09]], .006, M.steel).rotation.z = Math.PI / 2; cz(g, M.blue, .019, z + .1, z - .02, 0, 0, null, 12); const d = new T.TorusGeometry(.045, .008, 6, 12); d.rotateY(Math.PI / 2); mesh(d, W, g, 0, 0, zB + .03).scale.set(1, .8, 1) }
    else if (h === 'staff') { for (const z of [zB - .01, zT + .01]) cz(g, M.blue, r + .002, z + .04, z - .04, 0) }
    else if (h === 'crowbar') { curveTube(g, km('blue', '#8a2a1e'), [[0, 0, zB], [0, 0, zB - L * .5], [0, 0, zT + .08], [0, .02, zT + .02], [0, .06, zT]], .009); blade([[zT + .012, .05], [zT - .03, .075], [zT - .02, .05]], .02, M.edge).position.y = 0; blade([[zB - .0, .008], [zB + .05, -.012], [zB + .0, -.008]], .018, M.edge) }
    else if (h === 'wrench') { rbox(g, M.steel, .01, .024, L * .7, 0, 0, zB - L * .35, .004); const jw = new T.TorusGeometry(.022, .008, 6, 12, Math.PI * 1.4); jw.rotateY(Math.PI / 2); mesh(jw, M.steel, g, 0, 0, zT + .03).rotation.x = 2.2; ring(g, M.steel, .014, .006, 0, zB - .005).rotation.y = Math.PI / 2 }
    else if (h === 'pan') { wrapH(zB, zB - .15, .012); rbox(g, M.blue, .016, .008, .05, 0, 0, zB - .17, .003); const pn = new T.CylinderGeometry(.12, .1, .035, 26, 1, true); const pm = M.blue.clone(); pm.side = T.DoubleSide; vm(pm); mesh(pn, pm, g, 0, .012, zB - .3); mesh(new T.CylinderGeometry(.1, .1, .004, 26), M.bore, g, 0, -.004, zB - .3) }
    else if (h === 'tonfa' || h === 'baton') { cz(g, h === 'baton' ? M.poly : M.poly, .015, zB, zT, 0, 0, null, 14); wrapH(zB, zB - .13, .016); if (h === 'tonfa') { const sd = cz(g, M.poly, .014, 0, -.11, 0); sd.rotation.x = Math.PI / 2; sd.position.set(0, -.055, zB - .16); mesh(new T.SphereGeometry(.018, 10, 8), M.poly, g, 0, -.115, zB - .16) } else { for (let i = 0; i < 2; i++) { const e = new T.MeshBasicMaterial({ color: new T.Color(.5, 1.6, 2.4), toneMapped: false }); vm(e); cz(g, e, .004, zT + .0, zT - .02, i ? .008 : -.008) } for (let i = 0; i < 4; i++) ring(g, M.edge, .0165, .0025, 0, zT + .03 + i * .03) } }
    else if (h === 'flail' || h === 'nunchaku') { cz(g, W, .015, zB, zB - L * .42, 0, 0, null, 12); wrapH(zB, zB - .14, .016); const z0 = zB - L * .42; for (let i = 0; i < 6; i++) { const l = ring(g, M.steel, .009, .0028, -i * .004, z0 - .012 - i * .016); l.rotation.y = i % 2 ? Math.PI / 2 : 0; l.rotation.x = Math.PI / 2 } if (h === 'flail') { const z = z0 - .15; mesh(new T.SphereGeometry(.04, 14, 10), M.blue, g, 0, -.03, z); for (let i = 0; i < 12; i++) { const a = i * 2.4, b = Math.acos(1 - 2 * (i + .5) / 12), d = V(Math.sin(b) * Math.cos(a), Math.sin(b) * Math.sin(a), Math.cos(b)), sp = mesh(new T.ConeGeometry(.007, .04, 6), M.edge, g, d.x * .052, -.03 + d.y * .052, z + d.z * .052); sp.quaternion.setFromUnitVectors(V(0, 1, 0), d) } } else { const s2 = cz(g, W, .015, z0 - .11, z0 - .11 - L * .42, -.03); s2.rotation.x = .25 } }
    else if (h === 'chainsaw') { rbox(g, km('poly', '#b4581a'), .1, .12, .26, 0, .02, zB - .13, .02); rbox(g, M.poly, .11, .03, .08, 0, .09, zB - .1, .01); const hb = new T.TorusGeometry(.07, .01, 8, 16, Math.PI); mesh(hb, M.rubber, g, 0, .08, zB - .22).rotation.y = Math.PI / 2; blade([[zB - .26, .04], [zT + .04, .035], [zT, 0], [zT + .04, -.035], [zB - .26, -.04]], .008, M.steel); for (let z = zB - .27; z > zT + .02; z -= .018) for (const s of [-1, 1]) rbox(g, M.edge, .01, .008, .008, 0, s * (.04 - Math.max(0, (zB - .27 - z) / (L) * .01)), z, .001); rbox(g, M.poly, .03, .05, .1, 0, -.01, zB + .03, .01); pinX(g, M.edge, .012, .052, .0, zB - .16, .006) }
    else if (h === 'knuckles') { for (let i = 0; i < 4; i++) ring(g, M.brass, .012, .0045, .012, -.036 + i * .024).rotation.y = Math.PI / 2; rbox(g, M.brass, .012, .012, .1, 0, -.012, 0, .005); rbox(g, M.brass, .012, .02, .09, 0, .03, 0, .005); return { g, cls: 'thrown', len: .12, G: V(0, -.03, 0), muzzle: V(0, 0, -.06) } } }
  return { g, flat: /blade|katana|saber|great|knife|dagger|cleaver|machete|bayonet|axe|tomahawk|shovel|glaive|halberd|scythe|pan/.test(h), cls: pole || L >= .8 ? 'melee2' : 'melee1', len: L, G: V(0, 0, pole ? 0 : zB - Math.min(.08, hl * .45)), fore: V(0, 0, pole ? -L * .26 : zB - Math.min(.3, L * .32)), muzzle: V(0, 0, zT) } }
// thrown: kind 'frag|incend|flash|molotov|dynamite|pipe|mine|prox|satchel|sticky|shuriken'
function kitThrown(kind) { const M = wmats(), g = new T.Group(), OD = km('poly', '#3d4a32');
  if (kind === 'frag' || kind === 'incend' || kind === 'sticky') { const b = mesh(new T.SphereGeometry(.032, 16, 12), kind === 'incend' ? km('poly', '#7a2a1c') : kind === 'sticky' ? km('poly', '#2a3a4a') : OD, g, 0, 0, 0); b.scale.y = 1.2; if (kind === 'frag') { for (let i = 0; i < 4; i++) ring(g, km('poly', '#2c3624'), .0325 * Math.cos((i - 1.5) * .42), .0022, (i - 1.5) * .016, 0).rotation.x = Math.PI / 2; for (let i = 0; i < 8; i++) { const r = ring(g, km('poly', '#2c3624'), .039, .002, 0, 0); r.rotation.y = i * .3927; r.scale.y = 1.2 } } if (kind === 'sticky') for (let i = 0; i < 10; i++) { const a = i * 2.4, bb = Math.acos(1 - 2 * (i + .5) / 10); mesh(new T.SphereGeometry(.008, 6, 5), km('poly', '#9aa83a'), g, Math.sin(bb) * Math.cos(a) * .033, Math.cos(bb) * .038, Math.sin(bb) * Math.sin(a) * .033) }
    mesh(new T.CylinderGeometry(.012, .014, .022, 12), M.steel, g, 0, .046, 0); rbox(g, M.steel, .012, .05, .004, 0, .03, .03, .0015).rotation.x = .25; ring(g, M.edge, .012, .0018, .056, -.014).rotation.y = Math.PI / 2 }
  else if (kind === 'flash' || kind === 'pipe' || kind === 'dynamite') { if (kind === 'dynamite') { for (const [x, z] of [[0, .014], [-.013, -.008], [.013, -.008]]) mesh(new T.CylinderGeometry(.013, .013, .19, 12), km('poly', '#8a2a20'), g, x, 0, z); for (const y of [-.05, .05]) ring(g, M.poly, .027, .004, y, 0).rotation.x = Math.PI / 2; curveTube(g, km('poly', '#d8d2c0'), [[0, .095, .014], [.01, .13, .02], [-.005, .16, .0]], .002) } else if (kind === 'pipe') { mesh(new T.CylinderGeometry(.02, .02, .18, 14), M.steel, g, 0, 0, 0); for (const y of [-.095, .095]) mesh(new T.CylinderGeometry(.025, .025, .024, 8), M.blue, g, 0, y, 0); curveTube(g, km('poly', '#d8d2c0'), [[0, .1, 0], [.012, .13, .01], [0, .16, 0]], .002) } else { mesh(new T.CylinderGeometry(.022, .022, .11, 6), M.alu, g, 0, 0, 0); for (let i = 0; i < 3; i++) for (let k = 0; k < 6; k++) { const a = k * 1.047 + .52; box(g, M.bore, .006, .012, .002, Math.sin(a) * .0195, -.03 + i * .03, Math.cos(a) * .0195).rotation.y = a } mesh(new T.CylinderGeometry(.012, .014, .02, 10), M.steel, g, 0, .065, 0); rbox(g, M.steel, .012, .06, .004, 0, .04, .026, .0015).rotation.x = .2; ring(g, M.edge, .012, .0018, .075, -.014).rotation.y = Math.PI / 2 } }
  else if (kind === 'molotov') { const gl = new T.MeshStandardMaterial({ color: 0x3a5a2a, roughness: .2, metalness: 0, transparent: true, opacity: .7 }); vm(gl); mesh(new T.CylinderGeometry(.032, .034, .14, 16), gl, g, 0, -.03, 0); mesh(new T.CylinderGeometry(.012, .03, .05, 14), gl, g, 0, .064, 0); mesh(new T.CylinderGeometry(.012, .012, .05, 12), gl, g, 0, .11, 0); mesh(new T.CylinderGeometry(.029, .031, .08, 14), km('poly', '#6a4a16'), g, 0, -.055, 0); curveTube(g, km('poly', '#c8c0aa'), [[0, .12, 0], [.004, .15, .004], [.02, .17, .0], [.03, .15, -.01]], .008) }
  else if (kind === 'shuriken') { const pts = []; for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, r = i % 2 ? .014 : .05; pts.push([Math.cos(a) * r, Math.sin(a) * r]) } ext(g, M.edge, pts, .004, .0018); pinX(g, M.bore, .006, 0, 0, 0, .006) }
  else { const r = kind === 'satchel' ? 0 : kind === 'prox' ? .07 : .1; if (kind === 'satchel') { rbox(g, km('poly', '#5a4a2c'), .2, .12, .09, 0, 0, 0, .02); rbox(g, km('poly', '#4a3c22'), .2, .05, .095, 0, .035, 0, .012); const st = new T.TorusGeometry(.09, .006, 6, 14, Math.PI); mesh(st, km('poly', '#3a2e1a'), g, 0, .06, 0); pinX(g, M.brass, .008, 0, .01, .047, .006).rotation.y = Math.PI / 2 } else { mesh(new T.CylinderGeometry(r, r * 1.06, .05, 24), OD, g, 0, 0, 0); mesh(new T.CylinderGeometry(r * .55, r * .55, .012, 20), kind === 'prox' ? M.alu : M.blue, g, 0, .03, 0); for (let i = 0; i < 8; i++) ring(g, km('poly', '#2c3624'), .004, .002, .026, 0).position.set(Math.sin(i * .785) * r * .8, .026, Math.cos(i * .785) * r * .8); if (kind === 'prox') { const e = new T.MeshBasicMaterial({ color: new T.Color(2.4, .3, .2), toneMapped: false }); vm(e); mesh(new T.SphereGeometry(.006, 8, 6), e, g, 0, .04, 0) } } }
  return { g, cls: 'thrown', len: .15, G: V(0, kind === 'molotov' ? -.03 : 0, 0), muzzle: V(0, 0, -.06) } }
// word -> assembly.  Unlisted guns fall back to a plausible variant from their class and size.
const KIT = { pistol: ['H', 'auto'], 'machine pistol': ['H', 'mp'], revolver: ['H', 'revolver'], 'flintlock pistol': ['H', 'flint'], 'flare gun': ['H', 'flare'], 'zip gun': ['H', 'zip'], 'nail gun': ['H', 'nail'], 'tranquilizer gun': ['H', 'tranq'], 'laser pistol': ['H', 'energy'], 'plasma pistol': ['H', 'energy'], 'ion pistol': ['H', 'energy'], 'sawed-off shotgun': ['H', 'sawed'],
  'assault rifle': ['L', { rec: 'ak', stock: 'wood', mag: 'curved', pg: true }], carbine: ['L', { rec: 'ar', stock: 'fixed', mag: 'curved', muz: 'hider' }], 'battle rifle': ['L', { rec: 'ak', stock: 'wood', mag: 'box', muz: 'brake', pg: true }], 'submachine gun': ['L', { rec: 'smg', stock: 'fold', mag: 'box' }], 'sniper rifle': ['L', { rec: 'bolt', stock: 'wood', mag: 'box', scope: 1, bipod: 1, muz: 'brake' }], 'hunting rifle': ['L', { rec: 'bolt', stock: 'wood', mag: 'none', scope: 1 }], 'bolt-action rifle': ['L', { rec: 'bolt', stock: 'wood', mag: 'none' }], 'lever-action rifle': ['L', { rec: 'lever', stock: 'wood', mag: 'none' }], 'anti-materiel rifle': ['L', { rec: 'bolt', stock: 'fixed', mag: 'box', scope: 1, bipod: 1, muz: 'brake', pg: true }],
  shotgun: ['L', { rec: 'dbl', stock: 'wood', mag: 'none' }], 'pump shotgun': ['L', { rec: 'pump', stock: 'wood', mag: 'none' }], blunderbuss: ['L', { rec: 'musket', stock: 'wood', mag: 'none', muz: 'bell' }], musket: ['L', { rec: 'musket', stock: 'wood', mag: 'none' }], 'light machine gun': ['L', { rec: 'lmg', stock: 'fixed', mag: 'belt', bipod: 1, carry: 1, muz: 'hider', pg: true }], 'bullpup rifle': ['L', { rec: 'bull', stock: 'fixed', mag: 'curved', dot: 1, muz: 'hider' }], 'grenade launcher': ['L', { rec: 'gl', stock: 'fold', mag: 'drum', pg: true }], 'harpoon gun': ['L', { rec: 'harpoon', stock: 'none', mag: 'none', pg: true }],
  'laser rifle': ['L', { rec: 'energy', stock: 'fixed', mag: 'cell', dot: 1, muz: 'emit' }], 'plasma rifle': ['L', { rec: 'energy', stock: 'fixed', mag: 'cell', muz: 'emit' }], railgun: ['L', { rec: 'energy', stock: 'fixed', mag: 'cell', scope: 1, bipod: 1, muz: 'emit' }], 'gauss rifle': ['L', { rec: 'energy', stock: 'fixed', mag: 'cell', scope: 1, muz: 'emit' }], 'arc gun': ['L', { rec: 'energy', stock: 'none', mag: 'cell', muz: 'emit' }], 'heavy machine gun': ['L', { rec: 'hmg', stock: 'none', mag: 'belt', muz: 'hider' }], 'rotary machine gun': ['L', { rec: 'rotary', stock: 'none', mag: 'belt', pg: true }],
  'rocket launcher': ['T', 'rpg'], mortar: ['T', 'mortar'], flamethrower: ['T', 'flame'], bow: ['B', 0], longbow: ['B', 0], 'recurve bow': ['B', 1], crossbow: ['X'], slingshot: ['S', 'sling'], blowgun: ['S', 'blow'],
  sword: ['M', 'blade'], katana: ['M', 'katana'], greatsword: ['M', 'great'], rapier: ['M', 'rapier'], cutlass: ['M', 'saber'], scimitar: ['M', 'saber'], knife: ['M', 'knife'], 'combat knife': ['M', 'knife'], dagger: ['M', 'dagger'], bayonet: ['M', 'bayonet'], shiv: ['M', 'shiv'], machete: ['M', 'machete'], 'meat cleaver': ['M', 'cleaver'], 'throwing knife': ['M', 'dagger'],
  axe: ['M', 'axe'], 'fire axe': ['M', 'axe'], 'battle axe': ['M', 'battleaxe'], tomahawk: ['M', 'tomahawk'], 'throwing axe': ['M', 'tomahawk'], hammer: ['M', 'hammer'], sledgehammer: ['M', 'sledge'], mace: ['M', 'mace'], 'morning star': ['M', 'morning'], 'spiked club': ['M', 'club'], 'baseball bat': ['M', 'bat'], spear: ['M', 'spear'], pike: ['M', 'pike'], javelin: ['M', 'javelin'], halberd: ['M', 'halberd'], glaive: ['M', 'glaive'], trident: ['M', 'trident'], scythe: ['M', 'scythe'], pickaxe: ['M', 'pick'], shovel: ['M', 'shovel'], 'bo staff': ['M', 'staff'],
  crowbar: ['M', 'crowbar'], wrench: ['M', 'wrench'], 'frying pan': ['M', 'pan'], tonfa: ['M', 'tonfa'], 'stun baton': ['M', 'baton'], flail: ['M', 'flail'], nunchaku: ['M', 'nunchaku'], chainsaw: ['M', 'chainsaw'], 'brass knuckles': ['M', 'knuckles'],
  'frag grenade': ['G', 'frag'], 'incendiary grenade': ['G', 'incend'], flashbang: ['G', 'flash'], 'molotov cocktail': ['G', 'molotov'], dynamite: ['G', 'dynamite'], 'pipe bomb': ['G', 'pipe'], landmine: ['G', 'mine'], 'proximity mine': ['G', 'prox'], 'satchel charge': ['G', 'satchel'], 'sticky bomb': ['G', 'sticky'], shuriken: ['G', 'shuriken'] };
function kitFor(meta) { const spec = meta.spec, w = (meta.word || (spec && spec.word) || '').toLowerCase(); let k = KIT[w]; if (!spec || spec.kind !== 'weapon') { if (!k) return null }
  const L = spec && spec.size || .6, furn = furnOf(spec), tags = (spec && spec.tags) || [];
  if (!k) { if (tags.indexOf('ranged') >= 0 && spec.stats && spec.stats.ammo !== 'thrown') k = L < .46 ? ['H', tags.indexOf('power') >= 0 ? 'energy' : 'auto'] : ['L', tags.indexOf('power') >= 0 ? { rec: 'energy', stock: 'fixed', mag: 'cell', muz: 'emit' } : { rec: 'ar', stock: 'fixed', mag: 'box', muz: 'hider' }]; else if (tags.indexOf('melee') >= 0) k = ['M', L > 1.4 ? 'spear' : tags.indexOf('cut') >= 0 ? 'blade' : 'club']; else return null }
  let C; switch (k[0]) { case 'H': C = kitHand({ L, kind: k[1], furn }); break; case 'L': C = kitLong(Object.assign({ L: clamp(L, .5, 1.5), furn }, k[1])); break; case 'T': C = kitTube({ L, kind: k[1], furn }); break; case 'B': C = kitBow({ L, recurve: k[1] }); break; case 'X': C = kitXbow({ L }); break; case 'S': C = kitMisc(k[1], { L }); break; case 'M': C = kitMelee({ L: Math.min(L, 2.6), head: k[1] }); break; case 'G': C = kitThrown(k[1]); break }
  if (C) { C.kit = true; C.g.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.renderOrder = 10 } }) } return C }

// a noun that the lexicon lets you swing or shoot: if its own shape is not a usable handle (not clearly elongated), it becomes an improvised
// weapon in its colour: a taped plank with nails, a taped length of pipe, or a pipe gun
function improv(meta, obj) { const spec = meta.spec; if (!spec || spec.kind === 'weapon' || meta.scan || !/^(melee|smash|gun)$/.test(meta.b || '')) return null;
  const sz = new T.Box3().setFromObject(obj).getSize(V()), d = [sz.x, sz.y, sz.z].sort((a, b) => b - a); if (meta.b !== 'gun' && d[0] / Math.max(d[1], 1e-3) >= 2.6 && (spec.parts || []).length <= 6) return null; // already stick-shaped: keep it
  let col = '#6a5a48'; for (const q of spec.parts || []) if (q.c) { col = q.c; break } const M = wmats(), w = String(meta.word || ''), h = w.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  if (meta.b === 'gun') { const C = kitHand({ L: .26, kind: 'zip', furn: { wood: false, m: km('poly', col) } }); C.kit = true; return C }
  const g = new T.Group(), L = .72, tape = km('poly', '#b8b4a6'), tint = km('poly', col);
  if (h % 2) { rbox(g, km('woodX', '#ffffff'), .034, .085, L, 0, 0, .1 - L / 2, .006); rbox(g, tint, .036, .087, L * .34, 0, 0, .1 - L + L * .17, .006); for (let i = 0; i < 4; i++) { const n = mesh(new T.ConeGeometry(.004, .05, 6), M.edge, g, 0, .05, .1 - L + .04 + i * .05); n.rotation.z = (i % 2 ? .3 : -.3) } for (let z = .08; z > -.08; z -= .017) rbox(g, tape, .037, .088, .014, 0, 0, z, .006) }
  else { cz(g, M.steel, .017, .1, .1 - L, 0, 0, null, 14); cz(g, tint, .0178, .1 - L * .62, .1 - L + .03, 0, 0, null, 14); cz(g, M.blue, .022, .1 - L + .03, .1 - L, 0, 0, null, 8); for (let z = .085; z > -.09; z -= .016) ring(g, tape, .018, .0022, 0, z); ring(g, M.blue, .021, .005, 0, .1) }
  g.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.renderOrder = 10 } }); return { g, kit: true, cls: 'melee1', len: L, G: V(0, 0, 0), fore: V(0, 0, -.25), muzzle: V(0, 0, .1 - L) } }
// class hold poses.  hp: where the grip sits at the hip (sway space), hr: weapon rotation about the grip, eye: grip distance ahead of the eye when aimed,
// r / l: wrist offset from the grip / support point and the hand's finger + back directions in weapon space.
const HC = {
  handgun: { hp: [.07, -.135, -.34], hr: [0, .1, -.06], eye: .43, zoom: .2, r: { o: [.026, -.005, .105], f: [-.08, .3, -1], b: [1, .12, -.06], F: 'grip' }, l: { o: [-.07, -.05, .06], f: [.52, .3, -.82], b: [-.8, -.25, -.55], F: 'wrap', at: 'G' } },
  long: { hp: [.1, -.175, -.2], hr: [-.02, .1, -.07], eye: .26, zoom: .3, r: { o: [.03, 0, .105], f: [-.1, .5, -1], b: [1, .18, -.04], F: 'grip' }, l: { o: [-.04, -.062, .07], f: [.6, .52, -.6], b: [-.55, -.7, -.45], F: 'hold', at: 'fore' } },
  launcher: { hp: [.15, -.2, -.2], hr: [-.02, .08, -.05], eye: .12, zoom: .22, r: { o: [.03, 0, .105], f: [-.1, .5, -1], b: [1, .18, -.04], F: 'grip' }, l: { o: [-.045, -.07, .07], f: [.6, .52, -.6], b: [-.55, -.7, -.45], F: 'hold', at: 'fore' } },
  melee1: { hp: [.15, -.15, -.4], hr: [.8, .32, -.16], r: { o: [.03, .06, .045], f: [0, -.8, -.6], b: [1, 0, 0], F: 'fist' } },
  melee2: { hp: [.125, -.25, -.3], hr: [.62, .42, -.1], r: { o: [.03, .06, .045], f: [0, -.8, -.6], b: [1, 0, 0], F: 'fist' }, l: { o: [-.03, .06, .045], f: [0, -.8, -.6], b: [-1, 0, 0], F: 'fist', at: 'fore' } },
  thrown: { hp: [.15, -.165, -.36], hr: [0, .25, 0], r: { o: [.03, -.055, .08], f: [-.2, .45, -1], b: [.35, -1, 0], F: 'hold' } },
  bow: { hp: [-.09, -.12, -.44], hr: [0, 0, .38], eye: .5, zoom: .16, l: { o: [-.02, 0, .075], f: [0, 0, -1], b: [-1, 0, 0], F: 'fist', at: 'G' } }
};
function hold(obj, opts) {
  if (ST.item) { sw.remove(ST.item.g); ST.item = null; if (act && (act.item || act.name === 'reload')) act = null } if (!obj) return; opts = opts || {}; const g = new T.Group(); sw.add(g); vmAll(obj, opts.cloneMaterials !== false);
  const it = ST.item = { g, obj, shark: !!opts.shark, drawK: 0, hipP: V(), hipR: V(), adsP: null, zoom: .2, cls: 'item' };
  if (opts.shark) { g.add(obj); const sg = obj.userData.shark || obj, rigO = sg.userData.rig || sg; it.gR = anchor(rigO, 'gripR', [.035, -.085, .2], [-.1, .45, -1], [1, .15, -.05]); it.gL = anchor(rigO, 'gripL', [-.06, -.07, -.02], [.6, .5, -.6], [-.55, -.7, -.45]); it.cls = 'shark'; it.adsP = V(-sg.position.x, -.072 - sg.position.y, .05); it.mz = sg.userData.muzzle || null; it.zoom = .2 }
  else { const C = (opts.meta && !opts.meta.scan && (kitFor(opts.meta) || improv(opts.meta, obj))) || canon(obj, opts.meta || { b: opts.weapon ? 'melee' : 'throw' }), h = HC[C.cls], G = C.G; if (C.kit) it.obj = C.g; it.C = C; it.cls = C.cls; C.g.position.copy(G).negate(); g.add(C.g); it.hipP.fromArray(h.hp); it.hipR.fromArray(h.hr); it.zoom = C.scope ? .55 : h.zoom || 0;
    if (C.flat) it.hipR.z -= .6; if (C.hip) { it.hipP.fromArray(C.hip.p); it.hipR.fromArray(C.hip.r) }
    if (C.cls === 'melee2' && C.len > 1.45) { it.hipR.set(.3, .3, -.05); it.hipP.set(.14, -.24, -.2) }
    const ko = d0 => !C.kit || d0 !== h.r ? [0, 0, 0] : C.cls === 'long' || C.cls === 'launcher' ? [0, -.072, .004] : C.cls === 'handgun' ? [0, -.034, .02] : [0, 0, 0];
    const A = (d, at) => { const o = new T.Object3D(), k2 = ko ? ko(d) : [0, 0, 0]; o.position.set(at.x - G.x + d.o[0] + k2[0], at.y - G.y + d.o[1] + k2[1], at.z - G.z + d.o[2] + k2[2]); qFB(d.f, d.b, o.quaternion); o.userData.F = d.F; g.add(o); return o };
    if (h.r) it.gR = A(h.r, G); if (h.l) it.gL = A(h.l, h.l.at === 'fore' && C.fore ? C.fore : G);
    it.mz = new T.Object3D(); it.mz.position.copy(C.muzzle).sub(G); g.add(it.mz); if (C.port) { it.port = new T.Object3D(); it.port.position.copy(C.port).sub(G); g.add(it.port) }
    if (C.sight) { const eyeD = C.eye || (C.scope ? .11 : h.eye), zW = C.scope ? -eyeD - C.sight.z : Math.min(-eyeD - G.z, -.06 - C.sight.z); it.adsP = V(G.x - C.sight.x, G.y - C.sight.y, zW + G.z) } // the sight line, as found on this model, goes through the lens
    else if (C.cls === 'bow') it.adsP = V(-.03, -.02, -.5);
    else if (opts.meta && opts.meta.b === 'gun') { it.adsP = it.hipP.clone().add(V(-.07, .09, .06)); it.zoom = .1 } // a thrown blade or sling: drawn back beside the head to aim
    const w = (opts.meta && opts.meta.word || '').toLowerCase(), tags = opts.meta && opts.meta.spec && opts.meta.spec.tags || [], am = opts.meta && opts.meta.spec && opts.meta.spec.stats && opts.meta.spec.stats.ammo;
    it.energy = tags.indexOf('power') >= 0; it.quiet = C.quiet || C.cls === 'bow' || /crossbow|blowgun|sling|harpoon|tranq|nail|throwing|shuriken|javelin/.test(w) || am === 'arrow' || am === 'thrown';
    it.flash = it.energy || it.quiet || /flamethrower/.test(w) ? null : am === 'shell' || /shotgun|blunderbuss|musket|flintlock/.test(w) ? 'shotgun' : C.cls === 'handgun' ? 'pistol' : 'carbine';
    it.shell = !it.flash || /revolver|flintlock|musket|blunderbuss|sawed|launcher|zip/.test(w) ? null : am === 'shell' ? '12ga' : C.cls === 'handgun' ? '9mm' : '556' }
  if (!opts.shark) obj.traverse(o => { const m = o.material; if (m && m.isMeshStandardMaterial) { if (!m.roughnessMap) m.roughness = clamp(m.roughness, .45, .62); m.metalness = Math.min(m.metalness, .8); m.envMap = null; m.needsUpdate = true } }); // under the station's strong lights a very rough dark surface turns to pale sheen and a flat mirror face washes out
  it.canAds = !!it.adsP; SND.cloth(1); return it;
}
// a shot from the held lexicon gun: sound, recoil, flash on the model's own muzzle, smoke, brass from its port.  The game resolves the hit (bullet()).
function itemFire(o) { const it = ST.item; if (!it) return null; o = o || {}; const heavy = !!(o.heavy || o.pellets), mz = it.mz; cam.getWorldDirection(_dir); const tip = mz ? mz.getWorldPosition(V()) : cam.getWorldPosition(V());
  if (it.flash && FXI && mz) { FXI.muzzle(tip, _dir, it.flash, mz); FXI.heat(heavy ? 2 : 1, mz, it.port) } if (it.shell && it.port && FXI) FXI.shell(apparent(it.port.getWorldPosition(V())), cam.getWorldQuaternion(Qn()), it.shell, [1.7, 1.2, .4]);
  if (it.energy) { SND.o(0, .16, 1900, 320, .22, 'sawtooth'); SND.n(0, .1, 6000, 1800, 3, .16, 'bandpass'); SND.o(0, .2, 160, 60, .3) } else if (it.quiet) { SND.o(0, .09, 240, 120, .3, 'triangle'); SND.n(0, .08, 2400, 700, 2, .2, 'bandpass') } else SND.shot(it.flash === 'shotgun' ? 'shotgun' : it.cls === 'handgun' ? 'pistol' : 'carbine');
  const k = (it.quiet ? .012 : it.energy ? .02 : o.pellets ? .11 : heavy ? .075 : it.cls === 'handgun' ? .042 : .034) * (1 - .35 * ST.adsK), push = it.quiet ? .25 : it.energy ? .4 : o.pellets ? 1.8 : heavy ? 1.3 : it.cls === 'handgun' ? 1 : .7;
  if (P) { P.pitch = Math.min(1.5, P.pitch + k * .3); P.yaw += rnd(-1, 1) * k * .1 } ST.kpv += k * 9; ST.kyv += rnd(-1, 1) * k * 3; SW.v.z += .55 * push; SW.v.y += .12 * push; SW.rv.x += 1.7 * push * (1 - .4 * ST.adsK); SW.rv.z += rnd(-1, 1) * .5 * push; ST.idle = 0; ST.heat = Math.min(6, ST.heat + 1); if (H.shake) H.shake(heavy ? .14 : .05); return tip }
function itemReload(dur, done) { const it = ST.item; if (!it || busy()) return false; const bow = it.cls === 'bow' || it.quiet; SND.cloth(1); if (P) P.ads = false;
  const sup = () => it.gL ? anchorPose(it.gL, it.gL.userData.F || 'hold', mk()) : cpy(HL.rest, mk()), belt = () => cpy(HL.belt, mk());
  run({ name: 'reload', item: true, hard: true, dur, L: it.cls === 'bow' ? null : [[0, sup], [dur * .3, belt], [dur * .45, belt], [dur * .72, sup], [dur, sup]], Rk: it.cls === 'bow' ? [[0, () => cpy(ARMS.r.cur, mk())], [dur * .5, HP.belt], [dur, HP.rest]] : null, itemTilt: [dur * .15, dur * .8, bow ? .5 : 1],
    ev: [[dur * .3, () => bow ? SND.grab() : SND.magOut()], [dur * .72, () => { bow ? SND.creak() : SND.magIn(); SW.v.y += .3; SW.rv.x -= .8 }], [dur * .9, () => { if (!bow && dur > 1.5) SND.slideF() }]], onEnd: () => done && done() }); return true }
function swing() { ST.swing = .4; SND.whoosh(1.3); SND.cloth(1); ST.lungeV += 1.4; ST.rollV += 1.2; ST.stam = Math.max(0, ST.stam - 9); ST.stamT = .6 }

// ---------------- damage taken: a raised guard soaks most of a frontal hit and costs stamina
function absorb(n, from) { if (!ST.block || ST.blockK < .5) { ST.guard = 1; ST.guardT = 4; return n } let front = true; if (from && cam) { cam.getWorldPosition(_o); cam.getWorldDirection(_dir); _dd.set(from.x - _o.x, 0, from.z - _o.z).normalize(); front = _dd.dot(_dir) > .1 } if (!front) return n;
  const k = ST.stam > 10 ? .25 : .6; ST.stam = Math.max(0, ST.stam - 14); ST.stamT = .9; SND.block(); SW.v.z += .6; SW.rv.x += 1.4; ST.kpv += .5; if (H.shake) H.shake(.12); return n * k }

// ------------------------------------------------------------------ per-frame update
const _pole = V(), _tp = mk(), _tl = mk(), _tr = mk(), _eu = new T.Euler(), _qq = Qn(), _wv = V();
function wtrack(keys, t) { let i = 0; while (i < keys.length - 1 && t >= keys[i + 1][0]) i++; const a = keys[i], b = keys[Math.min(keys.length - 1, i + 1)]; let u = a === b ? 0 : clamp((t - a[0]) / (b[0] - a[0]), 0, 1); u = b[3] === 'snap' ? u * u * u : ss(u); wOff.p.set(lerp(a[1][0], b[1][0], u), lerp(a[1][1], b[1][1], u), lerp(a[1][2], b[1][2], u)); wOff.r.set(lerp(a[2][0], b[2][0], u), lerp(a[2][1], b[2][1], u), lerp(a[2][2], b[2][2], u)) }
function update(dt, inp) {
  if (!ready) return; inp = inp || {}; const realDt = dt; ST.t += dt;
  // ---- locomotion state (Phys.player when the physics module is present)
  const pp = window.Phys && Phys.player; let speed = inp.speed != null ? inp.speed : inp.moving ? (inp.run ? 7.8 : 4.6) : 0, sprint = inp.run && inp.moving ? 1 : 0, land = 0;
  if (pp) { if (pp.speed != null) speed = pp.speed; if (pp.sprintK != null) sprint = pp.sprintK; if (pp.landK != null) land = pp.landK; if (pp.stridePhase != null) ST.stride = pp.stridePhase * Math.PI; else ST.stride += dt * speed * 1.25 } else ST.stride += dt * (speed > .2 ? 4.2 + speed * .95 : 0); // Phys counts steps (an integer is a foot strike), so half a turn per step
  if (inp.landVy && inp.landVy < -3) { const lv = clamp(-inp.landVy / 12, 0, 1); if (ST.land < .1) SND.land(.4 + lv); ST.land = Math.max(ST.land, lv) } if (land) ST.land = Math.max(ST.land, land);
  if (pp && pp.step && pp.step !== ST.lastStep) SND.foot((pp.stepVol == null ? .7 : pp.stepVol) * (1 + sprint * .5)); ST.lastStep = pp ? pp.step : 0;
  ST.speed = speed; ST.moveK += (clamp(speed / 4.6, 0, 1) - ST.moveK) * Math.min(1, dt * 8); ST.sprintK += ((sprint > .5 && !ST.alt && !busy() ? 1 : 0) - ST.sprintK) * Math.min(1, dt * 7);
  // ---- hit-stop: the arms and the camera kick freeze for 2–3 frames on impact
  if (ST.hitstop > 0) { ST.hitstop -= realDt; dt *= .04 }
  if (ST.autoRl > 0) { ST.autoRl -= dt; if (ST.autoRl <= 0 && !busy()) reload() }
  VML.t -= realDt; if (VML.t <= 0 && H.light) { VML.t = .15; const l = H.light(); if (l) { const c = l.color || [.86, .95, 1]; VML.amb.setRGB(c[0] * l.amb, c[1] * l.amb, c[2] * l.amb); VML.key.setRGB(c[0] * l.key, c[1] * l.key, c[2] * l.key) } } VMU.amb.value.lerp(VML.amb, Math.min(1, realDt * 8)); VMU.key.value.lerp(VML.key, Math.min(1, realDt * 8));
  ST.cd = (ST.cd || 0) - dt; ST.heat = Math.max(0, ST.heat - dt * .55);
  // ---- stamina
  ST.stamT -= dt; if (ST.stamT <= 0) ST.stam = Math.min(100, ST.stam + dt * (ST.block ? 9 : 24)); if (P) P.stam = ST.stam;
  ST.breathT -= dt; if (ST.stam < 30 && ST.breathT <= 0) { ST.breathT = 1.5; SND.breath() } ST.tired = Math.max(0, ST.tired - dt);
  // ---- input: held attack = heavy haymaker
  let w = cur, d = WD[w.kind];
  if (w.fists && ST.holding) { ST.hold += dt; if (ST.hold > .24 && !busy() && !ST.heavy && ST.stam >= 10) { ST.heavy = true; ST.guard = 1; ST.guardT = 4; SND.cloth(1.3) } }
  ST.comboT -= dt; if (ST.comboT <= 0) ST.combo = 0; ST.guardT -= dt; if (ST.guardT <= 0 && !ST.block && !ST.heavy) ST.guard = Math.max(0, ST.guard - dt * 1.6); else if (ST.guardT > 0 || ST.block) ST.guard = Math.min(1, ST.guard + dt * 7);
  ST.block = w.fists && !ST.item && ST.alt && !(act && act.punch); ST.blockK += ((ST.block ? 1 : 0) - ST.blockK) * Math.min(1, dt * 16);
  ST.blockK2 = (ST.blockK2 || 0) + ((ST.item && !ST.item.canAds && ST.alt ? 1 : 0) - (ST.blockK2 || 0)) * Math.min(1, dt * 12); // a melee item raised across the body
  // aim down sights: right mouse with any firearm (roster, lexicon gun, SHARK, bow).  Heavier guns come up slower; the zoom trails the pose.
  const canAds = ST.item ? ST.item.canAds : !w.fists, wantAds = canAds && ST.alt && !busy() && ST.sprintK < .5, aw = ST.item ? (ST.item.cls === 'handgun' ? 12 : ST.item.cls === 'launcher' ? 6.5 : 8.5) : w.kind === 'pistol' ? 12 : 9;
  if (P) P.ads = wantAds; ST.adsK += ((wantAds ? 1 : 0) - ST.adsK) * Math.min(1, dt * aw); ST.zoomK = (ST.zoomK || 0) + (ST.adsK * (ST.item ? ST.item.zoom : w.fists ? 0 : d.adsFov) - (ST.zoomK || 0)) * Math.min(1, dt * 7);
  if (!w.fists && ST.trig && !ST.semi) { if (!busy()) { ST.semi = true; trigger() } else if (act.name === 'reload' && act.interruptible) { ST.semi = true; cancelReload() } }
  stepAct(dt); pickTick(dt); w = cur; d = WD[w.kind];
  // ---- idle fidgets and glances at the hands
  const still = !busy() && !act && speed < .3 && !ST.alt && !ST.holding; ST.idle = still ? ST.idle + dt : 0;
  if (w.fists && !ST.item && still && ST.guard <= 0) { ST.fidgetT -= dt; if (ST.fidgetT <= 0) { ST.fidgetT = rnd(9, 17); fidget() } } else if (!w.fists && still && ST.idle > 14 && !act) { ST.idle = -8; inspect() }
  if (act && act.soft && (speed > 1 || ST.alt || ST.holding || ST.trig)) act = null;
  // ---- camera feel: lunge, roll, kick springs (kick returns to the aim point)
  ST.lungeV += (-ST.lunge * 190 - ST.lungeV * 20) * dt; ST.lunge += ST.lungeV * dt; ST.rollV += (-ST.roll * 150 - ST.rollV * 17) * dt; ST.roll += ST.rollV * dt;
  ST.kpv += (-ST.kp * 120 - ST.kpv * 17) * dt; const dkp = ST.kpv * dt; ST.kp += dkp; ST.kyv += (-ST.ky * 120 - ST.kyv * 17) * dt; const dky = ST.kyv * dt; ST.ky += dky;
  let look = 0; if (act && act.look) look = bump(act.t, act.look[0] - .4, act.look[1] + .5) * act.look[2]; if (act && act.dip) look = Math.max(look, bump(act.t, act.dip[0], act.dip[1]) * act.dip[2]); ST.look += (look - ST.look) * Math.min(1, dt * 5);
  if (P) { P.pitch = clamp(P.pitch + dkp * .01, -1.5, 1.5); P.yaw += dky * .01 }
  { const bz = ST.adsK * (1 + clamp((40 - ST.stam) / 40, 0, 1) * 2.5) * (1 + (ST.zoomK || 0) * 1.5) * (inp.reduced ? .2 : 1); cam.rotation.x += Math.sin(ST.t * 1.25) * .0032 * bz; cam.rotation.y += Math.sin(ST.t * .8 + 1.3) * .0026 * bz }
  cam.rotation.x += ST.kp * .01 - ST.look - ST.land * .03; cam.rotation.y += ST.ky * .01; cam.rotation.z += ST.roll * .01 + (pp ? 0 : Math.sin(ST.stride) * .004 * ST.moveK * (1 + ST.sprintK));
  if (ST.lunge) { cam.getWorldDirection(_dir); _dir.y *= .3; cam.position.addScaledVector(_dir, clamp(ST.lunge, -.05, .2) * .1) }
  cam.updateMatrixWorld();
  // ---- sway group: mouse lag, breathing, stride bob, sprint, landing
  const mvx = clamp(SW.mx * .0016, -1.2, 1.2), mvy = clamp(SW.my * .0016, -1.2, 1.2); SW.mx *= Math.pow(.02, dt * 8); SW.my *= Math.pow(.02, dt * 8);
  const ads = ST.adsK, hip = 1 - ads * .93, tired = clamp((40 - ST.stam) / 40, 0, 1), brf = 1.5 + tired * 2.2, br = Math.sin(ST.t * brf), br2 = Math.sin(ST.t * brf + .9), tr = Math.sin(ST.t * 7.3) * Math.sin(ST.t * 3.1) * (.0009 + tired * .0025);
  const sph = ST.stride, mK = ST.moveK * (1 + ST.sprintK * .9), bx = Math.sin(sph) * .013 * mK, by = -Math.abs(Math.cos(sph)) * .017 * mK;
  _st.set(bx * hip - mvx * .028 * hip + tr, by * hip + br * (.0042 + tired * .006) * hip - mvy * .02 * hip - ST.land * .09, ST.land * .03);
  _sr.set(br2 * (.011 + tired * .02) * hip + mvy * .07 * hip + ST.land * .22, -mvx * .09 * hip + Math.sin(sph) * .012 * mK, mvx * .11 * hip + Math.sin(sph) * .03 * mK * hip);
  ST.land = Math.max(0, ST.land - dt * 5.5);
  spring(SW.p, SW.v, _st, 150, 16, dt); spring(SW.r, SW.rv, _sr, 115, 13.5, dt);
  sw.position.copy(SW.p); sw.rotation.set(SW.r.x, SW.r.y, SW.r.z);
  // ---- weapon pose inside the sway group
  if (w.g) { const g = w.g, U = g.userData; ST.drawK = Math.min(1, ST.drawK + dt / d.drawT); let dr = 1 - ss(ST.drawK); if (act && act.name === 'holster') dr = ss(act.t / act.dur);
    if (act && act.W) wtrack(act.W, act.t); else if (act && act.tilt) { const tl = act.tilt, k = (act.t < tl[0] * .22 ? -.12 * Math.sin(act.t / (tl[0] * .22) * Math.PI) : back((act.t - tl[0] * .22) / (tl[0] * 1.5))) * (1 - back((act.t - tl[1]) / .3)) * tl[2]; const rl = d.rl; wOff.p.set(rl.p[0] * k, rl.p[1] * k, rl.p[2] * k); wOff.r.set(rl.r[0] * k, rl.r[1] * k, rl.r[2] * k) } else { wOff.p.multiplyScalar(Math.max(0, 1 - dt * 14)); wOff.r.multiplyScalar(Math.max(0, 1 - dt * 14)) }
    const sp = ST.sprintK * (1 - ads), sk = d.sprint, sbob = Math.sin(sph) * sp;
    wg.position.set(lerp(d.hip[0], 0, ads) + wOff.p.x + sk.p[0] * sp + sbob * .02, lerp(d.hip[1], -U.sightY, ads) + wOff.p.y + sk.p[1] * sp - Math.abs(Math.cos(sph)) * .02 * sp - dr * .34, lerp(d.hip[2], d.adsZ, ads) + wOff.p.z + sk.p[2] * sp + dr * .1);
    wg.rotation.set(d.hipR[0] * (1 - ads) + wOff.r.x + sk.r[0] * sp - dr * 1.0 + sbob * .05, d.hipR[1] * (1 - ads) + wOff.r.y + sk.r[1] * sp + dr * .35, d.hipR[2] + wOff.r.z + sk.r[2] * sp + sbob * .04);
    if (U.stock) for (const o of U.stock) o.visible = ads < .75;
    // moving parts
    const cy = rt() - (w.cyc || -9); if (U.slide) { const back = w.slideBack ? 1 : cy < .03 ? cy / .03 : cy < .085 ? 1 - (cy - .03) / .055 : 0; let z = back * .028; if (act && act.pistolRack) z = Math.max(z, w.slideBack ? .028 + bump(act.t, act.pistolRack[0], act.pistolRack[1]) * .004 : 0); U.slide.position.z = z }
    if (U.bolt && !d.pump) { const back = w.slideBack ? 1 : cy < .025 ? cy / .025 : cy < .075 ? 1 - (cy - .025) / .05 : 0; U.bolt.position.z = U.boltZ + back * .044 }
    if (U.pump) { let k = 0; if (act && act.name === 'pump') k = bump(act.t, .12, .44); if (act && act.pumpOpen) k = Math.max(k, ss((act.t - act.pumpOpen[0]) / .12) * (1 - ss((act.t - act.pumpOpen[1]) / .1))); U.pump.position.z = k * .095; U.bolt.position.z = U.boltZ + k * .05 }
  }
  if (ST.item) { const it = ST.item, a = it.adsP ? ST.adsK : 0; it.drawK = Math.min(1, it.drawK + dt * 2.6); const dr = 1 - ss(it.drawK); ST.swing = Math.max(0, ST.swing - dt);
    let rx = 0, ry = 0, rz = 0, px = 0, py = 0, pz = 0; if (ST.swing > 0) { const t = 1 - ST.swing / .4, wind = ss(t / .28), hit = ss((t - .28) / .2), rec = 1 - ss((t - .55) / .45), kk = (wind * .5 - hit * 1.9) * rec; rx = kk; ry = hit * rec * .55; rz = hit * rec * .5; px = -hit * rec * .16; pz = -hit * rec * .14 + wind * rec * .06; py = -hit * rec * .05 }
    if (act && act.itemTilt) { const tl = act.itemTilt, k = ss(act.t / tl[0]) * (1 - ss((act.t - tl[1]) / .22)) * tl[2]; rx += .4 * k; rz -= .5 * k; py += .03 * k; px -= .02 * k }
    if (it.C && it.C.stock) for (const o of it.C.stock) o.visible = a < .75;
    const sp = ST.sprintK * (1 - a), gunC = it.cls === 'handgun' || it.cls === 'long' || it.cls === 'launcher', guardK = !it.adsP && it.cls !== 'thrown' && it.cls !== 'item' ? ss(ST.blockK2 || 0) : 0;
    const P0 = it.hipP, R0 = it.hipR, A0 = it.adsP || P0;
    it.g.position.set(lerp(P0.x, A0.x, a) + px - guardK * .06, lerp(P0.y, A0.y, a) + py - dr * .36 - sp * (gunC ? .03 : 0) + guardK * .07, lerp(P0.z, A0.z, a) + pz + sp * .05 + guardK * .04);
    it.g.rotation.set(R0.x * (1 - a) + rx - dr * .9 + (gunC ? sp * .1 : 0) + guardK * .2, R0.y * (1 - a) + ry + (gunC ? sp * (it.cls === 'handgun' ? .25 : .7) : 0) - guardK * .5, R0.z * (1 - a) + rz + (gunC ? sp * .3 : 0) + guardK * .5) }
  root.updateMatrixWorld(true);
  // ---- hand targets
  const R = ARMS.r, L = ARMS.l, tR = R.tgt, tL = L.tgt; let lamR = 16, lamL = 16;
  const sprintPhase = Math.sin(sph), walkK = ST.moveK * (1 - ST.sprintK);
  const swingPose = (lib, sgn, out) => { // natural arm swing, opposite arms opposite phase
    const s = sprintPhase * sgn; cpy(lib.rest, out); if (ST.moveK > .02) { const f = ST.sprintK > .5 ? lib.runF : lib.walkF, b = ST.sprintK > .5 ? lib.runB : lib.walkB; mix(out, s > 0 ? f : b, Math.abs(s) * clamp(ST.moveK * (ST.sprintK > .5 ? 1 : .75), 0, 1), out) } return out };
  if (w.g) { // firearm: firing hand on the grip, support hand on the weapon unless an action moves it
    anchorPose(AN('gripR'), ST.trig || rt() - (w.cyc || -9) < .12 ? 'trig' : 'grip', tR); lamR = 90;
    if (act && act.L) { track(act.L, act.t, tL); lamL = 34 } else if (act && act.Lk) { track(act.Lk, act.t, tL); lamL = 26 } else { supportPose(tL); lamL = 60 }
    if (act && act.name === 'holster') { lamL = 20 }
  } else if (ST.item) { const it = ST.item;
    if (it.gR) { anchorPose(it.gR, it.gR.userData.F === 'grip' && ST.trig ? 'trig' : it.gR.userData.F || 'wrap', tR); lamR = 80 } else { // bow: the right hand hangs, then draws the string to the cheek
      swingPose(HP, 1, tR); if (ST.adsK > .01) { _tp.p.set(.1, -.115, -.2); qFB([-.6, .2, -1], [.6, .8, .1], _tp.q); _tp.F.set(FG.pinch); mix(tR, _tp, ss(ST.adsK), tR) } lamR = 24 }
    if (act && act.L) { track(act.L, act.t, tL); lamL = 30 } else if (it.gL) { anchorPose(it.gL, it.gL.userData.F || 'hold', tL); lamL = 80 } else swingPose(HL, -1, tL);
    if (act && act.Rk && !it.gR) { track(act.Rk, act.t, tR); lamR = 22 } }
  else { // fists
    const gk = ss(ST.guard), bk = ss(ST.blockK);
    for (const [A, lib, sgn, t] of [[R, HP, 1, tR], [L, HL, -1, tL]]) { swingPose(lib, sgn, t); if (gk > 0) mix(t, lib.guard, gk * (1 - .35 * ST.sprintK), t); if (bk > 0) mix(t, lib.block, bk, t) }
    if (ST.heavy && !busy()) { const k = clamp((ST.hold - .24) / .3, 0, 1); mix(tR, HP.hayWind, ss(k), tR); tR.p.x += Math.sin(ST.t * 31) * .003 * k; mix(tL, HL.guardLo, .6, tL); lamR = 14 }
    if (act) { if (act.punch) { const t = act.side === 'r' ? tR : tL, o = act.side === 'r' ? tL : tR, ol = act.side === 'r' ? HL : HP; track(act.keys, act.t, t); mix(o, ol.guardLo, bump(act.t, 0, act.dur) * .8, o); if (act.side === 'r') lamR = 70; else lamL = 70 }
      if (act.both) { track(act.both.map(k => [k[0], HP[k[1]], k[2]]), act.t, tR); track(act.both.map(k => [k[0], HL[k[1]], k[2]]), act.t, tL); lamR = lamL = 60 }
      if (act.Rk) { track(act.Rk, act.t, tR); lamR = 22 } if (act.Lk) { track(act.Lk, act.t, tL); lamL = 22 } }
    // sway-group motion carries the free hands
    for (const t of [tR, tL]) { t.p.applyEuler(_eu.set(SW.r.x, SW.r.y, SW.r.z)).add(SW.p); t.q.premultiply(_qq.setFromEuler(_eu)) }
    if (ST.tired > 0) { tR.p.y -= .03 * ST.tired; tL.p.y -= .03 * ST.tired }
  }
  // ---- follow + solve
  for (const [A, lam] of [[R, lamR], [L, lamL]]) { const c = A.cur, t = A.tgt, k = 1 - Math.exp(-dt * lam); if (!A.init) { cpy(t, c); A.init = true } c.p.lerp(t.p, k); c.q.slerp(t.q, k); const fk = 1 - Math.exp(-dt * 18); for (let i = 0; i < 17; i++) c.F[i] += (t.F[i] - c.F[i]) * fk;
    // shoulder: rides the body, rolls forward with a reaching hand
    const reachZ = clamp((-c.p.z - .36) / .2, 0, 1); _wv.set(SH0.x * A.sgn + c.p.x * .12, SH0.y + SW.p.y * .5 - ST.land * .03 + reachZ * .03, SH0.z - reachZ * .1); A.S.lerp(_wv, 1 - Math.exp(-dt * 22));
    _pole.set(A.sgn * (.75 - .5 * clamp((c.p.y + .2) / .3, 0, 1)), -1, .25); if (ST.blockK > .1 && w.fists) _pole.x += A.sgn * .5 * ST.blockK; solveArm(A, _pole) }
  carryTick();
}

// ------------------------------------------------------------------ gunfire / impact FX (shared module; the game builds it with FP.makeFX)
function makeFX(env) {
  const sc = env.scene, solidY = env.groundY || (() => 0), light = env.flashLight || null;
  const tex = (n, draw) => { const t = new T.CanvasTexture(cnv(n, draw)); t.encoding = T.sRGBEncoding; return t };
  const rad = (g, n, stops) => { const h = n / 2, gr = g.createRadialGradient(h, h, 0, h, h, h); stops.forEach(s => gr.addColorStop(s[0], s[1])); g.fillStyle = gr; g.fillRect(0, 0, n, n) };
  const spikes = (g, n, cnt, len, wid, jit) => { const h = n / 2; g.globalCompositeOperation = 'lighter'; for (let i = 0; i < cnt; i++) { const a = i / cnt * Math.PI * 2 + rnd(-jit, jit), L = h * len * rnd(.6, 1); g.save(); g.translate(h, h); g.rotate(a); const lg = g.createLinearGradient(0, 0, L, 0); lg.addColorStop(0, 'rgba(255,236,190,.95)'); lg.addColorStop(.5, 'rgba(255,170,70,.5)'); lg.addColorStop(1, 'rgba(255,110,30,0)'); g.fillStyle = lg; g.beginPath(); g.moveTo(0, -wid); g.lineTo(L, 0); g.lineTo(0, wid); g.fill(); g.restore() } };
  const starT = tex(128, (g, n) => { rad(g, n, [[0, 'rgba(255,255,240,1)'], [.14, 'rgba(255,220,150,.9)'], [.36, 'rgba(255,140,40,.28)'], [.7, 'rgba(255,90,20,0)']]); spikes(g, n, 5, .95, 7, .35) });
  const bloomT = tex(128, (g, n) => { rad(g, n, [[0, 'rgba(255,255,235,1)'], [.25, 'rgba(255,214,130,.95)'], [.55, 'rgba(255,130,40,.5)'], [1, 'rgba(255,80,20,0)']]); spikes(g, n, 11, .98, 10, .5) });
  const coreT = tex(64, (g, n) => rad(g, n, [[0, 'rgba(255,255,240,1)'], [.3, 'rgba(255,200,120,.7)'], [1, 'rgba(255,110,30,0)']]));
  const tongueT = tex(128, (g, n) => { const lg = g.createLinearGradient(0, n, 0, 0); lg.addColorStop(0, 'rgba(255,244,210,1)'); lg.addColorStop(.3, 'rgba(255,176,80,.75)'); lg.addColorStop(1, 'rgba(255,90,20,0)'); g.fillStyle = lg; g.beginPath(); g.moveTo(n * .4, n); g.quadraticCurveTo(n * .05, n * .55, n * .5, 0); g.quadraticCurveTo(n * .95, n * .55, n * .6, n); g.fill() });
  const dotT = tex(32, (g, n) => rad(g, n, [[0, 'rgba(255,255,255,1)'], [.4, 'rgba(255,255,255,.5)'], [1, 'rgba(255,255,255,0)']]));
  const smokeT = tex(128, (g, n) => { for (let i = 0; i < 22; i++) { const x = n * rnd(.28, .72), y = n * rnd(.28, .72), r = n * rnd(.1, .24), gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,.2)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, n, n) } });
  const holeT = tex(64, (g, n) => { const h = n / 2; rad(g, n, [[0, 'rgba(0,0,0,1)'], [.16, 'rgba(10,8,6,1)'], [.26, 'rgba(60,52,44,.9)'], [.5, 'rgba(40,34,28,.45)'], [1, 'rgba(0,0,0,0)']]); g.strokeStyle = 'rgba(15,12,10,.7)'; g.lineWidth = 1.2; for (let i = 0; i < 6; i++) { const a = Math.random() * 6.28; g.beginPath(); g.moveTo(h + Math.cos(a) * 6, h + Math.sin(a) * 6); g.lineTo(h + Math.cos(a + .3) * h * .55, h + Math.sin(a - .2) * h * .55); g.stroke() } }); holeT.encoding = T.LinearEncoding;
  const addM = (map, col, near) => { const m = new T.MeshBasicMaterial({ map, color: col, transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false, side: T.DoubleSide, fog: false }); return near ? vm(m) : m };
  // ---- muzzle flash: shaped per weapon.  Local space: -Z out of the muzzle.
  function flashRig(near) { const G = new T.Group(); G.visible = false; const plane = (map, w, h, col) => new T.Mesh(new T.PlaneGeometry(w, h), addM(map, col, near));
    const tongue = (len, wid, col, n) => { const g = new T.Group(); for (let i = 0; i < (n || 2); i++) { const geo = new T.PlaneGeometry(wid, len); geo.translate(0, len / 2, 0); geo.rotateX(-Math.PI / 2); geo.rotateZ(i * Math.PI / (n || 2)); g.add(new T.Mesh(geo, addM(tongueT, col, near))) } return g };
    const hot = new T.Color(3.2, 2.3, 1.3), warm = new T.Color(2.6, 1.6, .8);
    const pistol = new T.Group(); pistol.add(plane(starT, .15, .15, hot), tongue(.11, .05, warm)); pistol.children[0].position.z = -.012;
    const shotgun = new T.Group(); shotgun.add(plane(bloomT, .36, .36, hot), tongue(.3, .15, warm, 3), plane(coreT, .16, .16, hot)); shotgun.children[0].position.z = -.05; shotgun.children[2].position.z = -.02;
    const carbine = new T.Group(); carbine.add(plane(coreT, .1, .1, hot)); [[0, 1], [.92, -.4], [-.92, -.4]].forEach(([x, y]) => { const t = tongue(.17, .05, hot, 1); t.children[0].geometry.rotateX(Math.PI / 2); t.rotation.z = Math.atan2(-x, y); carbine.add(t) }); carbine.add(tongue(.07, .03, warm)); carbine.children[0].position.z = -.01;
    G.add(pistol, shotgun, carbine); G.userData.kinds = { pistol, shotgun, carbine }; G.traverse(o => { o.renderOrder = 12; o.frustumCulled = false }); return G }
  const mzNear = flashRig(true), mzWorld = flashRig(false); sc.add(mzWorld);
  let mzAt = -9, mzFrames = 0, mzCur = null, lightAt = -9, lightI = 0;
  // ---- pools
  const SPN = 48, spark = new T.InstancedMesh(new T.PlaneGeometry(.012, 1).translate(0, -.5, 0), addM(dotT, new T.Color(3, 1.9, .9)), SPN); spark.frustumCulled = false; sc.add(spark);
  const ZERO = new T.Matrix4().makeScale(0, 0, 0), SP = []; for (let i = 0; i < SPN; i++) { SP.push({ at: -9, L: 0, p: V(), v: V() }); spark.setMatrixAt(i, ZERO) } let spI = 0, spLive = false;
  const SHN = 28, shellG = new T.CylinderGeometry(1, 1, 1, 8); shellG.rotateZ(Math.PI / 2); const shell = new T.InstancedMesh(shellG, new T.MeshStandardMaterial({ color: 0xffffff, metalness: .85, roughness: .32, envMapIntensity: 1.2 }), SHN); shell.frustumCulled = false; sc.add(shell);
  const SHK = { '9mm': [.0049, .019, 0xc8963c], '556': [.0048, .045, 0xc09038], '12ga': [.0102, .07, 0x9a1f1c] }, SH = [], cc = new T.Color(); for (let i = 0; i < SHN; i++) { SH.push({ l: 0, p: V(), v: V(), r: new T.Euler(), w: V(), b: 0, s: V(1, 1, 1) }); shell.setMatrixAt(i, ZERO); shell.setColorAt(i, cc.set(0xc8963c)) } let shI = 0;
  const squeeze = m => { m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\ngl_Position.xy *= ' + VMK.toFixed(3) + '; gl_Position.z = gl_Position.z * .12 - gl_Position.w * .88;') }; return m };
  const PFN = 56, PF = []; for (let i = 0; i < PFN; i++) { const near = i < 36, s = new T.Sprite((near ? squeeze : x => x)(new T.SpriteMaterial({ map: smokeT, transparent: true, depthWrite: false, opacity: 0 }))); s.visible = false; s.renderOrder = near ? 11 : 1; sc.add(s); PF.push({ s, near, l: 0, L: 1, v: V(), g: 1, o: .5, curl: 0, seed: 0 }) } let pfN = 0, pfW = 36;
  const GRN = 40, grit = new T.InstancedMesh(new T.TetrahedronGeometry(.012, 0), new T.MeshStandardMaterial({ color: 0xffffff, roughness: .95 }), GRN); grit.frustumCulled = false; sc.add(grit); const GR = []; for (let i = 0; i < GRN; i++) { GR.push({ l: 0, p: V(), v: V(), s: 1 }); grit.setMatrixAt(i, ZERO); grit.setColorAt(i, cc.set(0x888888)) } let grI = 0;
  const holeM = new T.MeshBasicMaterial({ map: holeT, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  const _q = Qn(), _s = V(), _y = V(0, 1, 0), _m = new T.Matrix4(), _v = V(), _n = V();
  function puffAt(p, col, size, life, vy, op, near, vel, grow, curl) { let d; if (near) { d = PF[pfN]; pfN = (pfN + 1) % 36 } else { d = PF[pfW]; pfW = 36 + (pfW - 36 + 1) % (PFN - 36) } d.s.material.color.set(col); d.s.position.copy(p); d.s.scale.setScalar(size); d.s.material.rotation = rnd(0, 6); d.l = d.L = life; d.v.set(rnd(-.08, .08), vy, rnd(-.08, .08)); if (vel) d.v.add(vel); d.g = grow != null ? grow : size * 1.8; d.o = op; d.curl = curl || 0; d.seed = rnd(0, 20); d.s.visible = true; d.s.material.opacity = 0; return d }
  function sparks(p, n, N, speed) { const t = rt(); for (let k = 0; k < n; k++) { const d = SP[spI]; spI = (spI + 1) % SPN; d.at = t; d.L = rnd(.04, .078); d.p.copy(p); d.v.set(rnd(-1, 1), rnd(-.4, 1), rnd(-1, 1)).normalize().multiplyScalar(.6).add(N).normalize().multiplyScalar(speed * rnd(.5, 1.2)) } spLive = true }
  function gritAt(p, N, n, col, sp) { for (let k = 0; k < n; k++) { const d = GR[grI]; d.l = rnd(.35, .7); d.p.copy(p); d.v.set(rnd(-1, 1), rnd(-.2, 1), rnd(-1, 1)).multiplyScalar(.9).addScaledVector(N, 1.2).multiplyScalar(sp * rnd(.6, 1.4)); d.s = rnd(.6, 1.7); grit.setColorAt(grI, cc.set(col).multiplyScalar(rnd(.6, 1))); grI = (grI + 1) % GRN } if (grit.instanceColor) grit.instanceColor.needsUpdate = true }
  const DM = [];
  let heatK = 0, heatMz = null, heatPort = null, wispT = 0; const _wp = V(), _wq = Qn(), _lastMz = V(), _mzVel = V(); let lastMzT = 0;
  const api = {
    attach() {}, // legacy no-op: the flash now parents itself to the muzzle anchor passed to muzzle()
    // muzzle(worldTip, dir, kind, anchor): 1–2 frame flash shaped per weapon + 40 ms light pulse (real time) + first smoke
    muzzle(tip, dir, kind, anchorObj) { kind = kind || 'pistol'; const G = anchorObj ? mzNear : mzWorld; if (anchorObj) { if (G.parent !== anchorObj) anchorObj.add(G); G.position.set(0, 0, 0); G.quaternion.identity() } else { G.position.copy(tip); G.quaternion.setFromUnitVectors(_v.set(0, 0, -1), dir) }
      for (const k in G.userData.kinds) G.userData.kinds[k].visible = k === kind; const K = G.userData.kinds[kind] || G.userData.kinds.pistol; K.visible = true; K.rotation.z = rnd(0, 6.28); const s = rnd(.8, 1.2); K.scale.set(s, s, rnd(.75, 1.25)); G.visible = true; mzCur = G; mzAt = rt(); mzFrames = 0;
      if (light) { light.position.copy(tip).addScaledVector(dir, .25); light.color.setRGB(1, .78, .5); lightI = kind === 'shotgun' ? 2.6 : kind === 'carbine' ? 1.5 : 1.5; light.distance = kind === 'shotgun' ? 10 : 7; light.intensity = lightI; lightAt = rt() }
      const n = kind === 'shotgun' ? 5 : 2; for (let i = 0; i < n; i++) puffAt(_v.copy(tip).addScaledVector(dir, .06 + i * .07), 0x8d9299, kind === 'shotgun' ? .1 : .05, rnd(.9, 1.5), .18, kind === 'shotgun' ? .2 : .14, !!anchorObj, _n.copy(dir).multiplyScalar(rnd(.5, 1.4) * (kind === 'shotgun' ? 1.6 : 1)), kind === 'shotgun' ? .5 : .32, 1) },
    // heat(amount, muzzleAnchor, portAnchor): barrel smoke builds with rapid fire and keeps curling from the muzzle and the ejection port
    heat(a, mzA, portA) { heatK = Math.min(7, heatK + a); heatMz = mzA; heatPort = portA; if (portA) { portA.getWorldPosition(_wp); puffAt(_wp, 0x9a9ea4, .025, .7, .2, .12, true, null, .16, 1) } },
    smoke(p, vel, size, op, life) { return puffAt(p, 0x8d9299, size || .06, life || 1.4, .2, op || .14, false, vel, .3, 1) },
    tracer() {}, // removed: small arms do not draw a visible bullet path
    shell(worldPos, camQ, kind, dir) { const d = SH[shI], K = SHK[kind] || SHK['9mm']; shell.setColorAt(shI, cc.set(K[2])); shell.instanceColor.needsUpdate = true; shI = (shI + 1) % SHN; d.l = 5; d.b = 0; d.s.set(K[1], K[0], K[0]); d.p.copy(worldPos); dir = dir || [2, 2.2, .1]; d.v.set(dir[0] * rnd(.8, 1.2), dir[1] * rnd(.85, 1.15), dir[2] + rnd(-.3, .3)).applyQuaternion(camQ); if (env.playerVel) d.v.addScaledVector(env.playerVel(), .8); d.r.set(rnd(0, 6), rnd(0, 6), 0); d.w.set(rnd(-25, 25), rnd(-25, 25), rnd(-25, 25)); d.k = kind },
    // impact(point, normal[3], kind): dust and grit by material; short sparks on metal only
    impact(p, n, kind) { const N = _n.set(n[0], n[1], n[2]).clone(); const soft = kind === 'snow' || kind === 'ground';
      const col = soft ? 0xc9d0d8 : kind === 'brick' ? 0x7a4e3e : kind === 'glass' ? 0xbfd8e8 : kind === 'metal' ? 0x6e7278 : kind === 'wood' ? 0x7a6248 : kind === 'tile' ? 0xb9b6aa : 0x99928a;
      if (kind === 'metal') sparks(p, 5, N, 7);
      puffAt(_v.copy(p).addScaledVector(N, .06), col, soft ? .3 : .16, .8, .12, soft ? .55 : .42, false, N.clone().multiplyScalar(.5), soft ? .7 : .55); puffAt(_v.copy(p).addScaledVector(N, .12), col, .1, .5, .3, .3, false, N.clone().multiplyScalar(1.1), .5);
      if (kind !== 'glass') gritAt(p, N, kind === 'metal' ? 2 : 5, col, soft ? 1.4 : 2.4) },
    // a magazine let go of: falls from the weapon, bounces on the floor with a thud, lies there a while
    dropMag(pos, quat, kind, src) { const ud = src.userData; src.userData = {}; const m = src.clone(true); src.userData = ud; m.visible = true; m.matrixAutoUpdate = true; m.position.copy(pos); m.quaternion.copy(quat); sc.add(m); DM.push({ m, v: V(rnd(-.2, .2), -.4, rnd(-.2, .2)).add(env.playerVel ? env.playerVel().clone().multiplyScalar(.7) : V()), w: V(rnd(-4, 4), rnd(-2, 2), rnd(-6, 6)), l: 7, b: 0, heavy: kind !== 'pistol' }); if (DM.length > 4) sc.remove(DM.shift().m) },
    thump(p, dir, k) { puffAt(p, 0x8a8880, .12 * k, .45, .15, .25, false, null, .5) },
    hole(p, n) { const m = new T.Mesh(new T.PlaneGeometry(.09, .09), holeM); const N = V(n[0], n[1], n[2]); m.position.copy(p).addScaledVector(N, .01); m.lookAt(p.clone().add(N)); m.rotateZ(rnd(0, 6)); m.scale.setScalar(rnd(.8, 1.3)); return m },
    mist(p, dir) { puffAt(p, 0x3a0606, .26, .45, .1, .5, false, null, .6); puffAt(_v.copy(p).addScaledVector(dir, .3), 0x2a0404, .2, .55, -.2, .4, false, null, .5) },
    sparks,
    // brightest additive thing currently on screen (for tests): seconds since the newest flash/spark started, or -1 when none is visible
    brightAge() { const t = rt(); let a = -1; if (mzCur && mzCur.visible) a = t - mzAt; if (light && light.intensity > 0) a = Math.max(a, t - lightAt); for (const d of SP) if (t - d.at < d.L) a = Math.max(a, t - d.at); return a },
    update(dt) {
      const t = rt();
      // flash: gone after ~30 ms of real time once it has been on screen for a frame (never more than 2 frames at 60 Hz)
      if (mzCur && mzCur.visible) { mzFrames++; const el = t - mzAt; if (mzFrames > 1 && el > .026 || el > .05 || mzFrames > 2) { mzCur.visible = false } }
      if (light) { const el = t - lightAt; light.intensity = el < .04 ? lightI * (1 - el / .04) * (1 - el / .04) : 0 }
      if (spLive) { spLive = false; for (let i = 0; i < SPN; i++) { const d = SP[i], el = t - d.at; if (el >= d.L) { if (d.L) { spark.setMatrixAt(i, ZERO); d.L = 0 } continue } spLive = true; d.v.y -= 9.8 * dt; d.p.addScaledVector(d.v, dt); const sp = d.v.length(); _q.setFromUnitVectors(_y, _s.copy(d.v).divideScalar(-sp || 1)); _m.compose(d.p, _q, _s.set(1, Math.min(.16, sp * .014), 1)); spark.setMatrixAt(i, _m) } spark.instanceMatrix.needsUpdate = true }
      let any = false; for (let i = 0; i < SHN; i++) { const d = SH[i]; if (d.l <= 0) continue; any = true; d.l -= dt; d.v.y -= 9.8 * dt; d.p.addScaledVector(d.v, dt); d.r.x += d.w.x * dt; d.r.y += d.w.y * dt; d.r.z += d.w.z * dt;
        const gy = solidY(d.p.x, d.p.y, d.p.z); if (gy != null && d.p.y < gy + .006) { d.p.y = gy + .006; if (d.v.y < -.6) { d.b++; if (d.b < 3) { if (d.k === '12ga' || !env.tink) SND.tink(d.k); else env.tink(d.p, d.k) } } d.v.y = -d.v.y * .35; d.v.x *= .55; d.v.z *= .55; d.w.multiplyScalar(.5); if (Math.abs(d.v.y) < .3) { d.r.x = 0; d.r.z = 0; d.w.set(0, d.w.y * .5, 0) } }
        _m.compose(d.p, _q.setFromEuler(d.r), d.s); shell.setMatrixAt(i, d.l > 0 ? _m : ZERO) } if (any) shell.instanceMatrix.needsUpdate = true;
      for (let i = DM.length - 1; i >= 0; i--) { const d = DM[i]; d.l -= dt; if (d.l <= 0) { sc.remove(d.m); DM.splice(i, 1); continue } if (d.rest) continue; d.v.y -= 9.8 * dt; d.m.position.addScaledVector(d.v, dt); d.m.rotation.x += d.w.x * dt; d.m.rotation.z += d.w.z * dt; const gy = solidY(d.m.position.x, d.m.position.y, d.m.position.z);
        if (gy != null && d.m.position.y < gy + .03) { d.m.position.y = gy + .03; if (d.b === 0) SND.magFloor(d.heavy); d.b++; if (d.v.y > -1.2 || d.b > 2) { d.rest = true; d.m.rotation.x = Math.PI / 2; d.m.rotation.z = rnd(0, 6) } else { d.v.y *= -.28; d.v.x *= .5; d.v.z *= .5; d.w.multiplyScalar(.4) } } }
      any = false; for (let i = 0; i < GRN; i++) { const d = GR[i]; if (d.l <= 0) continue; any = true; d.l -= dt; d.v.y -= 9.8 * dt; d.p.addScaledVector(d.v, dt); _m.makeScale(d.s, d.s, d.s).setPosition(d.p); grit.setMatrixAt(i, d.l > 0 ? _m : ZERO) } if (any) grit.instanceMatrix.needsUpdate = true;
      // barrel smoke: thin wisps that keep rising from a hot muzzle, thicker the more rounds went through it
      heatK = Math.max(0, heatK - dt * .7); if (heatK > .15 && heatMz && heatMz.parent) { heatMz.getWorldPosition(_wp); if (lastMzT) _mzVel.copy(_wp).sub(_lastMz).divideScalar(Math.max(dt, .001)).multiplyScalar(.25); _lastMz.copy(_wp); lastMzT = t; wispT -= dt * (2.5 + heatK * 5.5);
        while (wispT <= 0) { wispT += 1; puffAt(_wp, 0x9fa4aa, .018 + heatK * .004, rnd(1.1, 1.9), rnd(.22, .34), Math.min(.2, .05 + heatK * .03), true, _mzVel.clampLength(0, 1.5), .1 + heatK * .012, 1); if (heatPort && heatK > 1.5 && Math.random() < .35) { heatPort.getWorldPosition(_v); puffAt(_v, 0x9fa4aa, .014, rnd(.7, 1.1), .25, .07, true, null, .08, 1) } } } else lastMzT = 0;
      for (const d of PF) { if (d.l <= 0) continue; d.l -= dt; const age = d.L - d.l; if (d.curl) { d.v.x += Math.sin(age * 3.1 + d.seed) * .5 * dt; d.v.z += Math.cos(age * 2.6 + d.seed * 1.7) * .5 * dt; d.v.multiplyScalar(1 - dt * 1.6); d.v.y += dt * .5 } d.s.position.addScaledVector(d.v, dt); d.s.scale.addScalar(d.g * dt); d.s.material.rotation += dt * .4 * (d.seed > 10 ? 1 : -1); const k = d.l / d.L; d.s.material.opacity = d.o * Math.min(1, age * 14) * k * k; if (d.l <= 0) d.s.visible = false }
    }
  };
  FXI = api; return api;
}

// ------------------------------------------------------------------ loading / init / public API
function loadGLB(url) { return new Promise((res, rej) => { const gl = new T.GLTFLoader(); if (window.MeshoptDecoder && gl.setMeshoptDecoder) gl.setMeshoptDecoder(MeshoptDecoder); gl.load(url, res, undefined, rej) }) }
const API = {
  root, WD, ST, INV, ARMS, HP, HL, FG, SND, makeFX, vm, vmAll, lastHit: null, lookPickup: null, onChange: null, onPickup: null,
  init(o) { cam = o.camera; scene = o.scene; AU = o.AU || null; P = o.P || null; H = o.hooks || {}; if (o.fx) FXI = o.fx; cam.add(root); if (P && P.stam == null) P.stam = 100; return API },
  setAudio(a) { AU = a },
  setLight(amb, key, color) { const c = color || [.86, .95, 1]; VML.amb.setRGB(c[0] * amb, c[1] * amb, c[2] * amb); VML.key.setRGB(c[0] * key, c[1] * key, c[2] * key) }, // or pass hooks.light() -> { amb, key, color }
  async load(aurl) { aurl = aurl || (p => p); const mw = window.MeshoptDecoder && MeshoptDecoder.ready; if (mw) await mw;
    const [arms, pistol] = await Promise.all([loadGLB(aurl('assets/people/fp-arms.glb')), loadGLB(aurl('assets/props/sidearm.glb')).catch(() => null)]);
    setupArms(arms); if (pistol) PISTOL_SRC = pistol.scene; ready = true; return API },
  get ready() { return ready },
  update,
  mouse(dx, dy) { SW.mx += dx; SW.my += dy },
  attackDown() { if (!ready) return; ST.trig = true; ST.semi = false; if (cur.fists && !ST.item) { ST.holding = true; ST.hold = 0; ST.heavy = false } },
  attackUp() { if (!ready) return; ST.trig = false; if (cur.fists && ST.holding) { ST.holding = false; if (ST.item) return; if (ST.heavy) { ST.heavy = false; if (!busy()) { punch('hay'); ST.combo = 0 } } else if (!busy() || (act && act.punch && act.t > act.punch.hitT + .06)) { const n = COMBO[ST.combo % 3]; ST.combo++; ST.comboT = .95; punch(n) } } },
  altDown() { ST.alt = true; if (cur.fists && !ST.item) { ST.guard = 1; ST.guardT = 2; SND.cloth(.8) } }, altUp() { ST.alt = false },
  reload, bash, inspect, interact, shove, fidget, give, spawnPickup, hold, swing, absorb, punch, trigger,
  fire() { ST.semi = true; return trigger() },
  kick(k) { if (P) { P.pitch = Math.min(1.5, P.pitch + k * .25); P.yaw += rnd(-1, 1) * k * .06 } ST.kpv += k * 8; SW.v.z += 5 * k; SW.rv.x += 14 * k; SW.rv.z += rnd(-1, 1) * 5 * k; ST.idle = 0 }, // recoil from a held lexicon item (SHARK, word guns)                       // one trigger press (tests / bots)
  select(kind) { const w = INV[kind]; if (w) equip(w); return !!w },
  cycle(dir) { const have = ORDER.filter(k => INV[k]); const i = have.indexOf(pending ? pending.kind : cur.kind); equip(INV[have[((i + (dir || 1)) % have.length + have.length) % have.length]]) },
  holster() { equip(INV.fists) }, last() { if (cur.fists && lastGun) equip(lastGun); else equip(INV.fists) },
  drop() { const w = cur; if (w.fists || busy()) return; cam.getWorldPosition(_o); cam.getWorldDirection(_dir); const pos = _o.clone().addScaledVector(_dir, .5); pos.y -= .3; const n = ammoOf(w) + w.res; delete INV[w.kind]; wg.remove(w.g); cur = INV.fists; lastGun = null; spawnPickup(w.kind, pos, n, { vel: { x: _dir.x * 2.5, z: _dir.z * 2.5 } }); if (API.onChange) API.onChange('fists') },
  get kind() { return cur.kind }, get current() { return cur }, get busy() { return busy() }, get action() { return act ? act.name : null }, get blocking() { return ST.block && ST.blockK > .5 }, get stamina() { return ST.stam },
  ammo() { const d = WD[cur.kind]; return cur.fists ? { mag: 0, cap: 0, res: 0, resMax: 0, name: '' } : { mag: ammoOf(cur), cap: d.cap, res: cur.res, resMax: d.resMax, name: d.name, reloading: !!act && act.name === 'reload' } },
  setRes(v) { if (cur.fists) return; cur.res = clamp(v, 0, WD[cur.kind].resMax) }, setMag(v) { if (cur.fists) return; const d = WD[cur.kind]; v = clamp(v, 0, d.cap + 1); cur.chamber = v > 0; cur.mag = Math.max(0, v - 1); cur.slideBack = !cur.chamber && !d.pump; },
  refill() { give('ammo') },
  itemFire, itemReload, canon, HC, renderShot, get adsK() { return ST.adsK }, zoom() { return ST.zoomK || 0 }, get item() { return ST.item },
  meleeStrike(o) { o = o || {}; const d = { range: o.range || 2, dmg: o.dmg || 1, force: o.force || 2, lunge: .8, roll: .04, yaw: -.03, heavy: (o.force || 2) > 2.5 }; API.lastHit = null; strike(d, 1); return API.lastHit }, // a held melee item landing: same sweep and pipeline as the fists
  muzzleAnchor() { const g = gun(); return g ? g.userData.anchors.muzzle : ST.item && ST.item.mz || null },
  muzzleWorld(out) { const g = gun(); out = out || V(); if (!g && ST.item && ST.item.mz) return ST.item.mz.getWorldPosition(out); if (g) return g.userData.anchors.muzzle.getWorldPosition(out); return cam.getWorldPosition(out) },
  pickups: PICK,
  // world-space copy of a weapon model for NPCs (js/ai.js): -Z along the bore, userData.muzzle = Object3D at the muzzle
  makeWorldModel(kind) { if (!WD[kind] || !WD[kind].build) return null; const m = pickModel(kind); m.rotation.y = Math.PI; const g = new T.Group(); g.add(m); // js/ai.js convention: +Z along the bore, grips and muzzle as Vector3 in model space
    g.userData = Object.assign({ kind }, kind === 'pistol' ? { gripR: V(0, -.04, -.03), gripL: V(.012, -.055, -.02), muzzle: V(0, .0237, .178), len: .24 } : kind === 'shotgun' ? { gripR: V(0, 0, -.07), gripL: V(0, .02, .4), muzzle: V(0, .069, .66), butt: V(0, -.03, -.385), len: 1.05, pump: 1 } : { gripR: V(0, -.04, -.04), gripL: V(0, .05, .26), muzzle: V(0, .08, .582), butt: V(0, .03, -.25), len: .84 }); return g },
  // debugging / tests
  _pose(side, name) { const A = ARMS[side]; if (A) { cpy((side === 'l' ? HL : HP)[name], A.tgt) } }, _act() { return act }, _run: run, _sw: SW
};
return API;
})();
