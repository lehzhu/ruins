/* Scrawl / DYSRONTO - word-to-item feature.
   Plain script, defines window.Scrawl. Needs three.js r128 as global THREE (or pass T to init).

   Scrawl.init({T, scene, camera, renderer, audio?, audioDest?, lights?})
   Scrawl.update(dt)                                   once per frame
   Scrawl.openCard({onSubmit(word), onDone, onCancel, onChange, maxLen})  /  Scrawl.closeCard()
   Scrawl.hologram(kind, {onDone, to, duration, object})
   Scrawl.makeShark(opts) -> THREE.Group               Scrawl.sharkAnim(group, state, dt, input)
   Scrawl.sharkFire(muzzleWorldPos, dir, hitPoint, opts)
   Scrawl.flock({origin, targets, onHit, ...}) -> {update(dt), dispose()}
   Scrawl.sfx(name, ctx, dest, opts)                   procedural WebAudio one-shots
*/
(function () {
'use strict';
const S = window.Scrawl = window.Scrawl || {};
let T = window.THREE, scene = null, camera = null, renderer = null;
let audioCtx = null, audioDest = null, useLights = true, clock = 0;
const TAU = Math.PI * 2;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t) };
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296 } }
const ORANGE = [2.8, 0.36, 0.03], CYAN = [0.25, 2.2, 2.6];

S.init = function (o) {
  o = o || {};
  T = o.T || window.THREE; scene = o.scene || scene; camera = o.camera || camera; renderer = o.renderer || renderer;
  if (o.audio) { audioCtx = o.audio; audioDest = o.audioDest || o.audio.destination }
  if (o.lights === false) useLights = false;
  return S;
};
function play(name, opts) { if (!audioCtx || audioCtx.state === 'closed') return null; try { return S.sfx(name, audioCtx, audioDest, opts) } catch (e) { return null } }

// ------------------------------------------------------------------ geometry helpers
function V(x, y, z) { return new T.Vector3(x, y, z) }
/* loft: rings = [[Vector3...]...] all with the same point count (closed polygons). Flat shaded, outward wound. */
function loft(rings, capA, capB, uvScale) {
  const pos = [], uv = [], n = rings[0].length, us = uvScale || 3;
  const cen = r => { const c = V(0, 0, 0); r.forEach(p => c.add(p)); return c.multiplyScalar(1 / r.length) };
  const a = V(), b = V(), nn = V();
  function tri(p, q, r, out, u0, v0, u1, v1, u2, v2) {
    a.subVectors(q, p); b.subVectors(r, p); nn.crossVectors(a, b);
    const c = V().add(p).add(q).add(r).multiplyScalar(1 / 3).sub(out);
    if (nn.dot(c) < 0) { pos.push(p.x, p.y, p.z, r.x, r.y, r.z, q.x, q.y, q.z); uv.push(u0, v0, u2, v2, u1, v1) }
    else { pos.push(p.x, p.y, p.z, q.x, q.y, q.z, r.x, r.y, r.z); uv.push(u0, v0, u1, v1, u2, v2) }
  }
  let run = 0;
  for (let i = 0; i < rings.length - 1; i++) {
    const r0 = rings[i], r1 = rings[i + 1], mid = cen(r0).add(cen(r1)).multiplyScalar(.5);
    const d = cen(r0).distanceTo(cen(r1)) * us, v0 = run, v1 = run + d; run = v1;
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n, u0 = j / n * 2, u1 = (j + 1) / n * 2;
      tri(r0[j], r0[k], r1[k], mid, u0, v0, u1, v0, u1, v1);
      tri(r0[j], r1[k], r1[j], mid, u0, v0, u1, v1, u0, v1);
    }
  }
  const cap = (r, other) => {
    const c = cen(r), inside = cen(other);
    for (let j = 0; j < n; j++) { const k = (j + 1) % n; tri(c, r[j], r[k], inside, .5, .5, .5 + (r[j].x - c.x) * us, .5 + (r[j].y - c.y) * us, .5 + (r[k].x - c.x) * us, .5 + (r[k].y - c.y) * us) }
  };
  if (capA) cap(rings[0], rings[1]);
  if (capB) cap(rings[rings.length - 1], rings[rings.length - 2]);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}
function ring(z, rx, ry, cy, n, a0, a1) {
  const out = [], full = a1 === undefined; a0 = a0 || 0; a1 = full ? TAU : a1;
  for (let j = 0; j < n; j++) { const a = a0 + (a1 - a0) * (full ? j / n : j / (n - 1)); out.push(V(Math.cos(a) * rx, (cy || 0) + Math.sin(a) * ry, z)) }
  return out;
}
/* bake + merge: non-indexed concat of position/normal/uv so static parts collapse into one draw call */
function bake(g, m) { const o = g.index ? g.toNonIndexed() : g.clone(); if (m) o.applyMatrix4(m); return o }
function xf(px, py, pz, rx, ry, rz, sx, sy, sz) {
  const m = new T.Matrix4(), q = new T.Quaternion().setFromEuler(new T.Euler(rx || 0, ry || 0, rz || 0));
  return m.compose(V(px || 0, py || 0, pz || 0), q, V(sx === undefined ? 1 : sx, sy === undefined ? (sx === undefined ? 1 : sx) : sy, sz === undefined ? (sx === undefined ? 1 : sx) : sz));
}
function merge(list) {
  let n = 0; list.forEach(g => n += g.attributes.position.count);
  const p = new Float32Array(n * 3), nr = new Float32Array(n * 3), uv = new Float32Array(n * 2); let o = 0;
  list.forEach(g => {
    if (!g.attributes.normal) g.computeVertexNormals();
    p.set(g.attributes.position.array, o * 3); nr.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2); o += g.attributes.position.count;
  });
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setAttribute('normal', new T.BufferAttribute(nr, 3)); g.setAttribute('uv', new T.BufferAttribute(uv, 2));
  return g;
}
function flat(g) { const o = g.index ? g.toNonIndexed() : g; o.computeVertexNormals(); return o }

// ------------------------------------------------------------------ procedural textures
const TEX = {};
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c }
function vnoise(w, h, cell, seed) { // tiling value noise 0..1
  const r = rng(seed), gw = Math.ceil(w / cell), gh = Math.ceil(h / cell), g = new Float32Array(gw * gh);
  for (let i = 0; i < g.length; i++) g[i] = r();
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fx = x / cell, fy = y / cell, x0 = Math.floor(fx) % gw, y0 = Math.floor(fy) % gh, x1 = (x0 + 1) % gw, y1 = (y0 + 1) % gh;
    const tx = smooth(fx % 1), ty = smooth(fy % 1);
    out[y * w + x] = lerp(lerp(g[y0 * gw + x0], g[y0 * gw + x1], tx), lerp(g[y1 * gw + x0], g[y1 * gw + x1], tx), ty);
  }
  return out;
}
function tex(c, srgb, rep) {
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; if (srgb) t.encoding = T.sRGBEncoding;
  if (rep) t.repeat.set(rep, rep); t.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4; return t;
}
/* worn steel: albedo + roughness (+ bump) from the same wear masks so scratches read as bare, shinier metal */
function steelTex() {
  if (TEX.steel) return TEX.steel;
  const N = 256, a = canvas(N, N), r = canvas(N, N), ax = a.getContext('2d'), rx = r.getContext('2d');
  const n1 = vnoise(N, N, 64, 11), n2 = vnoise(N, N, 16, 23), n3 = vnoise(N, N, 4, 37), ia = ax.createImageData(N, N), ir = rx.createImageData(N, N);
  for (let i = 0; i < N * N; i++) {
    const x = i % N, grime = n1[i] * .6 + n2[i] * .4, fine = n3[i];
    const streak = (Math.sin(x * .9 + n2[i] * 9) * .5 + .5) * .06;
    let v = .80 + (grime - .5) * .22 + (fine - .5) * .07 + streak;
    let ro = .50 + (grime - .5) * .5 + (fine - .5) * .16;
    if (grime > .62) { const k = (grime - .62) * 2.6; v -= k * .3; ro += k * .4 }   // dark oily patches, rougher
    v = clamp(v, 0, 1); ro = clamp(ro, .12, 1);
    ia.data[i * 4] = v * 236; ia.data[i * 4 + 1] = v * 240; ia.data[i * 4 + 2] = v * 250; ia.data[i * 4 + 3] = 255;
    ir.data[i * 4] = ir.data[i * 4 + 1] = ir.data[i * 4 + 2] = ro * 255; ir.data[i * 4 + 3] = 255;
  }
  ax.putImageData(ia, 0, 0); rx.putImageData(ir, 0, 0);
  const R = rng(5);
  for (let i = 0; i < 90; i++) { // scratches: bright + polished
    const x = R() * N, y = R() * N, l = 6 + R() * 46, an = (R() - .5) * .7 + (R() < .3 ? 1.57 : 0), w = R() < .15 ? 1.6 : .7;
    [[ax, 'rgba(255,255,255,' + (.25 + R() * .45) + ')'], [rx, 'rgba(40,40,40,' + (.5 + R() * .4) + ')']].forEach(([c, s]) => {
      c.strokeStyle = s; c.lineWidth = w; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(an) * l, y + Math.sin(an) * l); c.stroke();
    });
  }
  for (let i = 0; i < 26; i++) { // chips / pits
    const x = R() * N, y = R() * N, s = 1 + R() * 3;
    ax.fillStyle = R() < .5 ? 'rgba(255,255,255,.5)' : 'rgba(20,22,26,.5)'; ax.beginPath(); ax.ellipse(x, y, s, s * (.4 + R() * .6), R() * 3, 0, TAU); ax.fill();
    rx.fillStyle = 'rgba(230,230,230,.6)'; rx.beginPath(); rx.arc(x, y, s, 0, TAU); rx.fill();
  }
  TEX.steel = { map: tex(a, true), rough: tex(r, false) };
  return TEX.steel;
}
function fabricTex(seed, weave) {
  const key = 'fab' + seed; if (TEX[key]) return TEX[key];
  const N = 128, c = canvas(N, N), x = c.getContext('2d'), n1 = vnoise(N, N, 32, seed), n2 = vnoise(N, N, 3, seed + 1), im = x.createImageData(N, N);
  for (let i = 0; i < N * N; i++) {
    const px = i % N, py = (i / N) | 0, w = weave ? ((px + py) % 4 < 2 ? .08 : -.05) : 0;
    const v = clamp(.72 + (n1[i] - .5) * .3 + (n2[i] - .5) * .3 + w, 0, 1) * 255; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255;
  }
  x.putImageData(im, 0, 0);
  if (weave) { const R = rng(seed + 9); x.fillStyle = 'rgba(255,255,255,.9)'; for (let i = 0; i < 60; i++) { x.beginPath(); x.arc(R() * N, R() * N, .5 + R() * 1.4, 0, TAU); x.fill() } } // snow flecks
  return TEX[key] = tex(c, true, 2);
}
function glowTex() {
  if (TEX.glow) return TEX.glow;
  const c = canvas(128, 128), x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.18, 'rgba(255,255,255,.75)'); g.addColorStop(.45, 'rgba(255,255,255,.2)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); return TEX.glow = new T.CanvasTexture(c);
}
function starTex() {
  if (TEX.star) return TEX.star;
  const c = canvas(256, 256), x = c.getContext('2d'); x.globalCompositeOperation = 'lighter';
  const R = rng(77);
  for (let i = 0; i < 18; i++) {
    const an = R() * TAU, l = 60 + R() * 68, w = 3 + R() * 9; x.save(); x.translate(128, 128); x.rotate(an);
    const g = x.createLinearGradient(0, 0, l, 0); g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.beginPath(); x.moveTo(0, -w); x.lineTo(l, 0); x.lineTo(0, w); x.fill(); x.restore();
  }
  const g = x.createRadialGradient(128, 128, 0, 128, 128, 90); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 256, 256); return TEX.star = new T.CanvasTexture(c);
}

// ------------------------------------------------------------------ SHARK viewmodel
/* Forward is -Z, up +Y, about 0.57 m nose to tail. Root group is the game's to place; all animation happens
   on userData.rig so sharkAnim never fights the game's own positioning. */
S.SHARK_VM = { pos: [.19, -.185, -.36], rot: [0, .05, 0] };
S.makeShark = function (opts) {
  opts = opts || {};
  const st = steelTex(), g = new T.Group(), rig = new T.Group(); g.add(rig); g.name = 'scrawl-shark';
  const steel = new T.MeshStandardMaterial({ color: 0x9aa3ae, map: st.map, roughnessMap: st.rough, bumpMap: st.rough, bumpScale: .0012, roughness: .78, metalness: .72, flatShading: true, envMapIntensity: 1.1 });
  const belly = new T.MeshStandardMaterial({ color: 0xd9dde2, map: st.map, roughnessMap: st.rough, roughness: .7, metalness: .55, flatShading: true });
  const dark = new T.MeshStandardMaterial({ color: 0x23262c, map: st.map, roughnessMap: st.rough, roughness: .62, metalness: .8, flatShading: true });
  const paint = new T.MeshStandardMaterial({ color: 0xf0641a, map: st.map, roughnessMap: st.rough, roughness: .6, metalness: .25, flatShading: true, emissive: 0xf0641a, emissiveIntensity: .22 });
  const tooth = new T.MeshStandardMaterial({ color: 0xf2efe6, roughness: .35, metalness: .05, flatShading: true });
  const hot = k => new T.MeshBasicMaterial({ color: new T.Color(ORANGE[0] * k, ORANGE[1] * k, ORANGE[2] * k), toneMapped: false, fog: false });
  const gills = [hot(1), hot(1), hot(1)], throat = hot(1.15), decal = hot(.55);
  [...gills, throat, decal].forEach(m => m.userData.base = m.color.clone());
  const add = (geo, mat, parent) => { const m = new T.Mesh(geo, mat); (parent || rig).add(m); return m };
  const N = 10;

  // body: tapered faceted hull, slightly taller than wide
  const hull = [[.215, .014, .02, .012], [.17, .03, .038, .009], [.09, .054, .062, .003], [-.02, .067, .075, 0], [-.115, .07, .078, 0], [-.2, .064, .07, -.002], [-.238, .057, .061, -.004]];
  const body = loft(hull.map(h => ring(h[0], h[1], h[2], h[3], N, Math.PI / N)), true, true);
  add(body, steel);
  // pale underbelly plate (countershading) hugging the lower hull
  add(loft([[.12, .04, .05], [-.02, .058, .068], [-.2, .056, .063]].map(h => ring(h[0], h[1] * 1.03, h[2] * 1.04, -.004, 7, Math.PI * 1.12, Math.PI * 1.88)), true, true), belly);

  // upper jaw / snout: half hull with a flat palate
  const sn = [[-.236, .057, .061, -.004], [-.29, .05, .046, 0], [-.335, .03, .024, .006], [-.358, .009, .007, .011]];
  add(loft(sn.map(h => ring(h[0], h[1], h[2], h[3], 7, 0, Math.PI)), true, true), steel);
  // lower jaw on a hinge
  const jaw = new T.Group(); jaw.position.set(0, -.012, -.226); rig.add(jaw);
  const lj = [[0, .055, .05, 0], [-.05, .046, .037, 0], [-.09, .027, .02, 0], [-.104, .008, .006, 0]];
  add(loft(lj.map(h => ring(h[0], h[1], h[2], h[3], 7, Math.PI, TAU)), true, true), belly, jaw);
  // teeth: little pyramids along both palate rims
  const cone = new T.ConeGeometry(.0072, .021, 4), upT = [], loT = [];
  const rim = (secs, t) => { const f = t * (secs.length - 1), i = Math.min(secs.length - 2, Math.floor(f)), u = f - i; return [lerp(secs[i][0], secs[i + 1][0], u), lerp(secs[i][1], secs[i + 1][1], u), lerp(secs[i][3], secs[i + 1][3], u)] };
  for (let i = 0; i < 7; i++) for (const s of [-1, 1]) {
    const a = rim(sn, .08 + i * .135); upT.push(bake(cone, xf(s * (a[1] - .006), a[2] - .009, a[0], Math.PI, 0, s * .12, 1 - i * .05)));
    if (i < 6) { const b = rim(lj, .12 + i * .15); loT.push(bake(cone, xf(s * (b[1] - .007), .008, b[0], 0, 0, s * .1, .9 - i * .05))) }
  }
  upT.push(bake(cone, xf(0, .002, -.352, Math.PI, 0, 0, .8)));
  add(merge(upT), tooth); add(merge(loT), tooth, jaw);
  // throat: glowing core at the back of the mouth, plus a dark emitter collar
  add(merge([bake(new T.CircleGeometry(.04, 10), xf(0, -.006, -.2395, 0, Math.PI, 0)), bake(new T.ConeGeometry(.02, .05, 6), xf(0, -.006, -.262, -Math.PI / 2, 0, 0))]), throat);
  // palate glow strip so the mouth reads from behind the gun
  const collar = [bake(flat(new T.TorusGeometry(.05, .011, 5, 10)), xf(0, -.006, -.236, 0, 0, 0, 1, 1.08, 1))];

  // gills: glowing slots in a dark housing ring, wrapping both flanks
  add(loft([[-.207, .0655, .0725], [-.2, .068, .0755], [-.132, .0725, .0805], [-.125, .071, .079]].map(h => ring(h[0], h[1], h[2], -.001, N, Math.PI / N)), false, false), dark);
  const slot = new T.BoxGeometry(.009, .015, .058), gl = [[], [], []];
  for (const s of [-1, 1]) for (let k = 0; k < 5; k++) {
    const phi = (-38 + k * 25) * Math.PI / 180, a = s > 0 ? phi : Math.PI - phi;
    gl[k % 3].push(bake(slot, xf(Math.cos(a) * .0712, Math.sin(a) * .079 - .001, -.166, 0, 0, a, 1)));
  }
  gl.forEach((list, i) => add(merge(list), gills[i]));

  // dark hardware: coil ribs, heat-sink rails, grip, foregrip, eyes
  const hard = collar.slice();
  const tor = flat(new T.TorusGeometry(.066, .0125, 5, 12));
  [[.012, 1.0], [.05, .94], [.088, .86]].forEach(([z, s]) => hard.push(bake(tor, xf(0, .001, z, 0, 0, Math.PI / 12, s, s * 1.12, 1))));
  const fin = new T.BoxGeometry(.012, .02, .015);
  for (const s of [-1, 1]) for (let k = 0; k < 6; k++) { const a = s > 0 ? .75 : Math.PI - .75; hard.push(bake(fin, xf(Math.cos(a) * .069, Math.sin(a) * .076, -.1 + k * .021, .35, 0, a))) }
  hard.push(bake(new T.BoxGeometry(.036, .115, .046), xf(0, -.118, .1, .3, 0, 0)));                 // pistol grip
  hard.push(bake(new T.BoxGeometry(.042, .034, .13), xf(0, -.086, -.055, 0, 0, 0)));                // foregrip block
  hard.push(bake(new T.BoxGeometry(.012, .008, .07), xf(0, -.098, .04, -.25, 0, 0)));               // trigger guard
  for (const s of [-1, 1]) hard.push(bake(flat(new T.IcosahedronGeometry(.0095, 0)), xf(s * .043, .027, -.283)));
  add(merge(hard), dark);
  add(merge([-1, 1].map(s => bake(new T.SphereGeometry(.0035, 5, 4), xf(s * .0505, .029, -.286)))), decal);

  // orange paint: collar band behind the gills, tail chevron, snout stripe
  const pt = [];
  pt.push(loft([[-.118, .0712, .0792], [-.1, .0708, .0788]].map(h => ring(h[0], h[1], h[2], 0, N, Math.PI / N)), false, false));
  pt.push(loft([[.13, .0445, .0525], [.15, .0385, .0465]].map(h => ring(h[0], h[1], h[2], .006, N, Math.PI / N)), false, false));
  add(merge(pt), paint);

  // fins (each on its own pivot so they can kick)
  const ext = (pts, depth) => { const sh = new T.Shape(); pts.forEach((p, i) => i ? sh.lineTo(p[0], p[1]) : sh.moveTo(p[0], p[1])); const e = new T.ExtrudeGeometry(sh, { depth: depth, bevelEnabled: true, bevelThickness: .003, bevelSize: .003, bevelSegments: 1 }); e.translate(0, 0, -depth / 2); return flat(e) };
  const dorsal = new T.Group(); dorsal.position.set(0, .07, -.085); rig.add(dorsal);
  const dpts = [[0, 0], [.07, .088], [.094, .084], [.112, 0]];
  add(bake(ext(dpts, .01), xf(0, 0, 0, 0, -Math.PI / 2, 0)), steel, dorsal);
  const dshape = new T.Shape(); [[.022, .008], [.068, .066], [.082, .064], [.092, .008]].forEach((p, i) => i ? dshape.lineTo(p[0], p[1]) : dshape.moveTo(p[0], p[1]));
  const hole = new T.Path(); [[.04, .016], [.067, .05], [.076, .05], [.08, .016]].forEach((p, i) => i ? hole.lineTo(p[0], p[1]) : hole.moveTo(p[0], p[1])); dshape.holes.push(hole);
  const dg = new T.ShapeGeometry(dshape);
  add(merge([bake(dg, xf(-.0088, 0, 0, 0, -Math.PI / 2, 0)), bake(dg, xf(.0088, 0, 0, 0, -Math.PI / 2, 0))]), decal, dorsal);
  decal.side = T.DoubleSide;
  const tail = new T.Group(); tail.position.set(0, .012, .205); rig.add(tail);
  add(bake(ext([[0, .016], [.04, .05], [.075, .125], [.066, .04], [.05, 0], [.064, -.07], [.03, -.035], [0, -.014]], .008), xf(0, 0, 0, 0, -Math.PI / 2, 0)), steel, tail);
  const pecs = [];
  for (const s of [-1, 1]) {
    const p = new T.Group(); p.position.set(s * .058, -.03, -.1); p.rotation.set(0, 0, s * -.5); rig.add(p);
    add(bake(ext([[0, 0], [.035, 0], [.085, -.07], [.06, -.066]], .007), new T.Matrix4().makeBasis(V(0, 0, 1), V(-s, 0, 0), V(0, -s, 0))), steel, p);
    p.userData.side = s; pecs.push(p);
  }

  // worn edges: faint bare-metal highlight along the hull's hard creases
  const wear = new T.LineSegments(new T.EdgesGeometry(body, 14), new T.LineBasicMaterial({ color: 0xe6ecf4, transparent: true, opacity: .16 })); rig.add(wear);

  // chunky gloved hands + forearms
  let hands = null;
  if (opts.hands !== false) {
    hands = new T.Group(); rig.add(hands);
    const glove = new T.MeshStandardMaterial({ color: 0x2a2622, map: fabricTex(3, false), roughness: .86, metalness: 0, flatShading: true });
    const knit = new T.MeshStandardMaterial({ color: 0x8a4a22, map: fabricTex(5, true), roughness: 1, metalness: 0, flatShading: true });
    const coat = new T.MeshStandardMaterial({ color: 0x3a3d44, map: fabricTex(7, true), roughness: 1, metalness: 0, flatShading: true });
    const gp = [], kp = [], cp = [], bx = (w, h, d) => new T.BoxGeometry(w, h, d);
    const limb = (a, b, r0, r1, n) => { const d = b.clone().sub(a), l = d.length(), c = flat(new T.CylinderGeometry(r1, r0, l, n || 8)); const m = new T.Matrix4().compose(a.clone().add(b).multiplyScalar(.5), new T.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()), V(1, 1, 1)); return bake(c, m) };
    // right hand: fist round the pistol grip
    gp.push(bake(bx(.07, .082, .074), xf(.004, -.126, .104, .3, 0, 0)));
    for (let i = 0; i < 4; i++) gp.push(bake(bx(.074, .0175, .034), xf(.003, -.092 - i * .0195, .07 + i * .006, .3, 0, (i - 1.5) * .03)));
    gp.push(bake(bx(.022, .03, .06), xf(-.04, -.088, .09, .1, .15, 0)));                                // thumb
    gp.push(bake(bx(.016, .016, .04), xf(.012, -.078, .05, -.5, 0, 0)));                                // trigger finger
    kp.push(limb(V(.012, -.15, .14), V(.03, -.185, .185), .05, .054, 8));
    cp.push(limb(V(.026, -.178, .176), V(.16, -.44, .52), .056, .085, 8));
    // left hand: cupping the foregrip, thumb on the near side
    gp.push(bake(bx(.082, .036, .1), xf(-.004, -.118, -.055, 0, .1, 0)));
    for (let i = 0; i < 4; i++) gp.push(bake(bx(.02, .058, .0215), xf(.047, -.094, -.094 + i * .0245, 0, 0, .12)));
    gp.push(bake(bx(.021, .055, .028), xf(-.049, -.092, -.07, .5, 0, -.15)));
    kp.push(limb(V(-.02, -.128, -.01), V(-.06, -.165, .04), .048, .054, 8));
    cp.push(limb(V(-.052, -.158, .03), V(-.3, -.42, .4), .056, .088, 8));
    add(merge(gp), glove, hands); add(merge(kp), knit, hands); add(merge(cp), coat, hands);
  }

  const muzzle = new T.Object3D(); muzzle.position.set(0, -.008, -.3); rig.add(muzzle);
  const halo = new T.Sprite(new T.SpriteMaterial({ map: glowTex(), color: new T.Color(2.2, .42, .04), transparent: true, opacity: .3, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
  halo.position.set(0, -.006, -.25); halo.scale.set(.2, .2, 1); rig.add(halo);
  let light = null;
  if (opts.light !== false && useLights) { light = new T.PointLight(0xff7a22, 0, 5, 2); light.position.set(0, .0, -.27); rig.add(light) }
  g.traverse(o => { if (o.isMesh || o.isLineSegments || o.isSprite) { o.renderOrder = 10; o.frustumCulled = false } });
  g.userData = { rig, muzzle, gills, throat, decal, halo, jaw, dorsal, tail, pecs, hands, light, wear, materials: { steel, belly, dark, paint, tooth }, anim: null };
  return g;
};

/* Spring-damped viewmodel animation. state: 'idle'|'fire'|'charge'|'draw'|'holster'|'inspect'.
   'fire' is an impulse: it kicks on the frame the state changes to 'fire' (and re-kicks every 0.45 s if held).
   input (optional): {mx, my} look delta this frame in px, {move} 0..1 walk amount, {run} bool. */
const HOLSTER = { p: [.07, -.46, .14], r: [-1.25, .45, .65] };
S.sharkAnim = function (g, state, dt, input) {
  const U = g.userData; if (!U || !U.rig) return;
  let a = U.anim;
  if (!a) a = U.anim = { p: [0, 0, 0], pv: [0, 0, 0], r: [0, 0, 0], rv: [0, 0, 0], jaw: .22, jawV: 0, tail: 0, tailV: 0, fin: 0, finV: 0, pec: 0, pecV: 0, glow: 1, flash: 0, charge: 0, t: 0, st: 0, state: null, bob: 0, sx: 0, sy: 0, mv: 0, seed: Math.random() * 100 };
  dt = clamp(dt || 0, 0, .05); a.t += dt; a.st += dt;
  const enter = state !== a.state; let kick = false;
  if (enter) {
    if (state === 'draw') { for (let i = 0; i < 3; i++) { a.p[i] = HOLSTER.p[i]; a.r[i] = HOLSTER.r[i]; a.pv[i] = a.rv[i] = 0 } a.jaw = 0; play('cardFlick', { gain: .5 }) }
    if (state === 'fire') kick = true;
    if (state === 'charge') { a.charge = 0; a.whine = play('sharkCharge') }
    if (a.state === 'charge' && a.whine) { a.whine.stop(); a.whine = null }
    a.state = state; a.st = 0;
  } else if (state === 'fire' && a.st > .45) { kick = true; a.st = 0 }
  const t = a.t, tp = [0, 0, 0], tr = [0, 0, 0]; let k = 70, c = 11, jawT = .22 + Math.sin(t * 1.45) * .035, tailT = Math.sin(t * 1.1) * .07, pecT = Math.sin(t * 1.45 + 1) * .03, finT = 0, glowT = 1;
  // breathing idle: slow figure-eight with a little roll, always present under everything else
  const br = state === 'holster' ? 0 : 1;
  tp[0] = Math.sin(t * .72) * .0028 * br; tp[1] = Math.sin(t * 1.45) * .0046 * br; tr[0] = Math.sin(t * 1.45 + .7) * .011 * br; tr[1] = Math.sin(t * .6) * .009 * br; tr[2] = Math.sin(t * .72 + .4) * .013 * br;
  if (input) { // sway lag + walk bob
    a.sx = lerp(a.sx, clamp((input.mx || 0) * .0022, -.12, .12), 1 - Math.exp(-dt * 14)); a.sy = lerp(a.sy, clamp((input.my || 0) * .0022, -.1, .1), 1 - Math.exp(-dt * 14));
    a.mv = lerp(a.mv, input.move || 0, 1 - Math.exp(-dt * 6)); a.bob += dt * (input.run ? 11.5 : 7.6) * a.mv;
    tr[1] += -a.sx; tr[2] += -a.sx * .7; tr[0] += -a.sy; tp[0] += -a.sx * .12; tp[1] += a.sy * .1;
    tp[1] -= Math.abs(Math.sin(a.bob)) * .013 * a.mv; tp[0] += Math.cos(a.bob) * .008 * a.mv; tr[2] += Math.cos(a.bob) * .02 * a.mv; tailT += Math.cos(a.bob) * .12 * a.mv;
  }
  if (state === 'draw') { k = 44; c = 7.4; jawT = a.st < .35 ? .6 : jawT; glowT = a.st < .5 ? .3 + a.st * 2.4 : 1 }
  else if (state === 'holster') {
    k = 36; c = 9; const u = smooth((a.st - .1) / .12);
    for (let i = 0; i < 3; i++) { tp[i] = HOLSTER.p[i] * u; tr[i] = HOLSTER.r[i] * u } if (a.st < .1) tr[0] = .1; jawT = 0; glowT = .25; pecT = -.2;
  } else if (state === 'inspect') {
    k = 30; c = 7.6; const ph = a.st % 4.4;
    if (ph < 2.1) { tp[0] += -.17; tp[1] += .055; tp[2] += .05; tr[0] += .12; tr[1] += 1.12; tr[2] += .22; jawT = ph > .9 && ph < 1.5 ? .95 : .15 }
    else { tp[0] += -.13; tp[1] += .03; tp[2] += .0; tr[0] += .42; tr[1] += .55; tr[2] += -.3; tailT = Math.sin(t * 5) * .3; pecT = .3; jawT = ph > 3 && ph < 3.5 ? 1 : .2 }
    glowT = 1.25 + Math.sin(t * 5) * .25;
  } else if (state === 'charge') {
    a.charge = Math.min(1, a.charge + dt / 1.2); const ch = a.charge, sh = ch * ch;
    k = 120; c = 13; tp[2] += .04 * ch; tp[1] -= .006 * ch; tr[0] -= .035 * ch;
    tp[0] += (Math.sin(t * 61) + Math.sin(t * 97.3)) * .0026 * sh; tp[1] += (Math.sin(t * 73) + Math.sin(t * 113)) * .0026 * sh; tr[2] += Math.sin(t * 67) * .02 * sh; tr[0] += Math.sin(t * 83) * .009 * sh;
    jawT = .25 + .7 * ch; glowT = 1 + 2.6 * ch; pecT = .45 * ch; finT = Math.sin(t * 40) * .05 * sh; tailT = Math.sin(t * 30) * .12 * ch;
  }
  if (kick) {
    const pw = 1 + a.charge * .8, rr = () => Math.random() - .5;
    a.pv[2] += 2.3 * pw; a.pv[1] += .32 * pw; a.pv[0] += rr() * .4; a.rv[0] += 3.6 * pw; a.rv[2] += rr() * 2.2; a.rv[1] += rr() * 1.6;
    a.jaw = 1.15; a.jawV = 0; a.tailV += (rr() > 0 ? 1 : -1) * 20 * pw; a.finV += 16 * pw; a.pecV += 15 * pw; a.glow = 4.6; a.flash = 1; a.charge = 0;
  }
  // integrate (two substeps keeps the stiff jaw spring stable at 30 fps)
  const sub = dt > .012 ? 2 : 1, h = dt / sub;
  for (let s = 0; s < sub; s++) {
    for (let i = 0; i < 3; i++) {
      a.pv[i] += ((tp[i] - a.p[i]) * k - a.pv[i] * c) * h; a.p[i] += a.pv[i] * h;
      a.rv[i] += ((tr[i] - a.r[i]) * k - a.rv[i] * c) * h; a.r[i] += a.rv[i] * h;
    }
    a.jawV += ((jawT - a.jaw) * 210 - a.jawV * 9.5) * h; a.jaw += a.jawV * h; if (a.jaw < 0) { a.jaw = 0; a.jawV *= -.35 }   // teeth clack and bounce
    a.tailV += ((tailT - a.tail) * 90 - a.tailV * 7) * h; a.tail += a.tailV * h;
    a.finV += ((finT - a.fin) * 150 - a.finV * 9) * h; a.fin += a.finV * h;
    a.pecV += ((pecT - a.pec) * 110 - a.pecV * 8) * h; a.pec += a.pecV * h;
  }
  a.glow = lerp(a.glow, glowT, 1 - Math.exp(-dt * (a.glow > glowT ? 5 : 9))); a.flash *= Math.exp(-dt * 13);
  U.rig.position.set(a.p[0], a.p[1], a.p[2]); U.rig.rotation.set(a.r[0], a.r[1], a.r[2]);
  U.jaw.rotation.x = -a.jaw * .62; U.tail.rotation.y = a.tail; U.dorsal.rotation.x = clamp(a.fin, -.6, .6) * .5; U.dorsal.rotation.z = Math.sin(a.fin * 3) * .06;
  U.pecs.forEach(p => { p.rotation.z = p.userData.side * (-.5 - a.pec); p.rotation.y = p.userData.side * a.pec * .5 });
  const heat = (m, k) => { const b = m.userData.base; m.color.setRGB(b.r * k, Math.min(b.g * k, .3 + .12 * k), Math.min(b.b * k, .02 + .02 * k)) };   // stay orange as it brightens, drift to yellow-hot only at full charge
  U.gills.forEach((m, i) => heat(m, a.glow * (.82 + .26 * Math.sin(t * 2.3 - i * 1.05)) + a.flash * 2));
  heat(U.throat, a.glow * (.86 + .14 * Math.sin(t * 9 + Math.sin(t * 3.1) * 2)) + a.flash * 3);
  heat(U.decal, .75 + a.glow * .25);
  if (U.halo) { const hs = .16 + .11 * a.glow + .5 * a.flash; U.halo.scale.set(hs, hs, 1); U.halo.material.opacity = clamp(.12 + .2 * a.glow + a.flash, 0, 1) * (.92 + .08 * Math.sin(t * 31)) }
  if (U.light) { U.light.intensity = .55 * a.glow + 14 * a.flash; U.light.distance = 2.2 + 12 * Math.min(1, a.flash * 3) }
  return a;
};

// ------------------------------------------------------------------ SHARK firing FX (pooled)
let FX = null;
const SPARKS = 320, SHOTS = 4;
function ensureFX() {
  if (FX || !T || !scene) return FX;
  const f = FX = { v1: V(), v2: V(), v3: V(), q: new T.Quaternion(), m: new T.Matrix4(), col: new T.Color(), shots: [], sp: [], live: 0, next: 0, nshot: 0 };
  const g = new T.BoxGeometry(1, 1, 1);
  f.mesh = new T.InstancedMesh(g, new T.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, transparent: true, blending: T.AdditiveBlending, depthWrite: false, fog: false }), SPARKS);
  f.mesh.frustumCulled = false; f.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); f.mesh.renderOrder = 6;
  const zero = new T.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < SPARKS; i++) { f.mesh.setMatrixAt(i, zero); f.mesh.setColorAt(i, f.col.setRGB(0, 0, 0)); f.sp.push({ life: 0, max: 1, p: V(), v: V(), w: 1, b: 0, n: null, d: 0, fy: -1e9, hot: 1 }) }
  f.mesh.instanceColor.setUsage(T.DynamicDrawUsage); f.mesh.visible = false; scene.add(f.mesh);
  const beamG = new T.CylinderGeometry(1, 1, 1, 10, 1, true); beamG.rotateX(Math.PI / 2); beamG.translate(0, 0, .5);
  const sprite = (map, r, gg, b) => { const s = new T.Sprite(new T.SpriteMaterial({ map, color: new T.Color(r, gg, b), transparent: true, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false })); s.visible = false; s.renderOrder = 12; scene.add(s); return s };
  for (let i = 0; i < SHOTS; i++) {
    const bm = new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, fog: false, toneMapped: false,
      uniforms: { uA: { value: 0 }, uT: { value: 0 }, uLen: { value: 1 } },
      vertexShader: 'varying vec3 vN;varying vec3 vV;varying float vZ;void main(){vZ=position.z;vec4 mv=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*vec3(normal.xy,0.));vV=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}',
      fragmentShader: 'uniform float uA,uT,uLen;varying vec3 vN;varying vec3 vV;varying float vZ;void main(){float f=abs(dot(normalize(vN),normalize(vV)));float core=pow(f,5.);float body=pow(f,1.4);float z=vZ*uLen;float w=.72+.28*sin(z*9.-uT*70.)*sin(z*3.7+uT*23.);float tip=smoothstep(0.,.03,vZ)*smoothstep(1.,.985,vZ);vec3 c=vec3(3.2,.5,.04)*body*w+vec3(2.5,1.6,.7)*core;gl_FragColor=vec4(c*uA*tip,1.);}'
    });
    const beam = new T.Mesh(beamG, bm); beam.visible = false; beam.frustumCulled = false; beam.renderOrder = 7; scene.add(beam);
    const ring = new T.Mesh(new T.RingGeometry(.72, 1, 24), new T.MeshBasicMaterial({ color: new T.Color(3, .6, .06), transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, toneMapped: false, fog: false }));
    ring.visible = false; ring.renderOrder = 7; scene.add(ring);
    f.shots.push({ t: 9, beam, ring, flash: sprite(glowTex(), 2.0, .42, .04), star: sprite(starTex(), 1.8, .5, .07), hit: sprite(glowTex(), 3, .55, .06), hstar: sprite(starTex(), 3, .7, .1), len: 1, pw: 1 });
  }
  if (useLights) { f.light = new T.PointLight(0xff8a2a, 0, 9, 2); scene.add(f.light) }
  return f;
}
/* opts: {normal: Vector3 surface normal at the hit, floorY: world y sparks bounce on, power: 0.5..2, sparks: count, sound: bool} */
S.sharkFire = function (muzzle, dir, hit, opts) {
  const f = ensureFX(); if (!f) return;
  opts = opts || {}; const pw = opts.power || 1, sh = f.shots[f.nshot++ % SHOTS];
  const d = f.v1.copy(dir).normalize(), end = hit ? f.v2.copy(hit) : f.v2.copy(muzzle).addScaledVector(d, 60);
  sh.t = 0; sh.pw = pw; sh.len = Math.max(.2, end.distanceTo(muzzle)); sh.hasHit = !!hit;
  sh.beam.position.copy(muzzle); sh.beam.lookAt(end); sh.beam.material.uniforms.uLen.value = sh.len; sh.beam.visible = true;
  sh.flash.position.copy(muzzle).addScaledVector(d, .06); sh.star.position.copy(sh.flash.position); sh.flash.visible = sh.star.visible = true; sh.star.material.rotation = Math.random() * TAU;
  if (hit) {
    const n = opts.normal ? f.v3.copy(opts.normal).normalize() : f.v3.copy(d).negate();
    sh.hit.position.copy(end).addScaledVector(n, .05); sh.hstar.position.copy(sh.hit.position); sh.hit.visible = sh.hstar.visible = true; sh.hstar.material.rotation = Math.random() * TAU;
    sh.ring.position.copy(end).addScaledVector(n, .02); sh.ring.lookAt(f.q0 = sh.ring.position.clone().add(n)); sh.ring.visible = true;
    if (f.light) { f.light.position.copy(end).addScaledVector(n, .35); f.lt = 1; f.lp = pw }
    // spark spray: fast streaks off the wall in a wide cone round the normal, biased back along the reflection
    const cnt = Math.min(SPARKS, opts.sparks || Math.round(120 * pw)), fy = opts.floorY !== undefined ? opts.floorY : (camera ? camera.getWorldPosition(new T.Vector3()).y - 1.62 : end.y - 2);
    const refl = d.clone().addScaledVector(n, -2 * d.dot(n)), nn = n.clone(), pd = end.clone().dot(nn);
    const t1 = Math.abs(nn.y) > .9 ? V(1, 0, 0) : V(0, 1, 0); t1.cross(nn).normalize(); const t2 = nn.clone().cross(t1);
    for (let i = 0; i < cnt; i++) {
      const s = f.sp[f.next++ % SPARKS], a = Math.random() * TAU, spread = Math.pow(Math.random(), .6) * 1.25, sp = (3 + Math.pow(Math.random(), 1.4) * 15) * (.8 + pw * .2);
      s.v.copy(nn).multiplyScalar(Math.cos(spread)).addScaledVector(t1, Math.sin(spread) * Math.cos(a)).addScaledVector(t2, Math.sin(spread) * Math.sin(a)).addScaledVector(refl, .25).normalize().multiplyScalar(sp);
      s.v.y += 1.5 + Math.random() * 2.5; s.p.copy(end).addScaledVector(nn, .03); s.max = s.life = .5 + Math.random() * Math.random() * 1.6; s.w = .014 + Math.random() * .022; s.b = 0; s.n = nn; s.d = pd; s.fy = fy; s.hot = .6 + Math.random() * .9;
    }
    f.mesh.visible = true;
  }
  if (opts.sound !== false) play('sharkFire', { gain: Math.min(1.3, .8 + pw * .2) });
};
function updateFX(dt) {
  const f = FX; if (!f) return;
  for (const sh of f.shots) {
    if (sh.t > 1) continue; sh.t += dt; const t = sh.t, pw = sh.pw;
    const bu = clamp(1 - t / .3, 0, 1), r = (.022 + .11 * bu * bu) * (.7 + .3 * pw);
    sh.beam.visible = bu > 0; sh.beam.scale.set(r, r, sh.len); sh.beam.material.uniforms.uA.value = Math.pow(bu, .7) * 1.25; sh.beam.material.uniforms.uT.value = clock;
    const fu = clamp(1 - t / .13, 0, 1), fs = (.55 + (1 - fu) * 1.3) * pw;
    sh.flash.visible = sh.star.visible = fu > 0; sh.flash.scale.set(fs * 1.5, fs * 1.5, 1); sh.star.scale.set(fs * 2.4, fs * 2.4, 1); sh.flash.material.opacity = fu; sh.star.material.opacity = fu * fu;
    const hu = clamp(1 - t / .32, 0, 1), on = sh.hasHit && hu > 0, hs = .5 + (1 - hu) * 1.1;
    sh.hit.visible = sh.hstar.visible = sh.ring.visible = on;
    if (on) { sh.hit.scale.set(hs * 1.6, hs * 1.6, 1); sh.hstar.scale.set(hs * 2.2, hs * 2.2, 1); sh.hit.material.opacity = hu; sh.hstar.material.opacity = hu * hu; const rs = .15 + (1 - hu * hu) * 1.25; sh.ring.scale.set(rs, rs, rs); sh.ring.material.opacity = hu * hu * .8 }
    if (t > .36) sh.t = 9;
  }
  if (f.light) { if (f.lt > 0) { f.lt = Math.max(0, f.lt - dt / .3); f.light.intensity = 9 * f.lt * f.lt * f.lp } else f.light.intensity = 0 }
  if (!f.mesh.visible) return;
  let live = 0; const z = f.v1, vd = f.v2, sc = f.v3.set(1, 1, 1), zAx = f.zAx || (f.zAx = V(0, 0, 1));
  for (let i = 0; i < SPARKS; i++) {
    const s = f.sp[i]; if (s.life <= 0) continue;
    s.life -= dt;
    if (s.life <= 0) { f.m.makeScale(0, 0, 0); f.mesh.setMatrixAt(i, f.m); continue }
    live++; s.v.y -= 13 * dt; s.v.multiplyScalar(1 - .9 * dt); s.p.addScaledVector(s.v, dt);
    if (s.p.y < s.fy && s.v.y < 0) { s.p.y = s.fy; s.v.y *= -.38; s.v.x *= .6; s.v.z *= .6; s.b++; s.life = Math.min(s.life, .5) }      // skitter on the floor
    if (s.n) { const dd = s.p.dot(s.n) - s.d; if (dd < 0) { s.p.addScaledVector(s.n, -dd); const vn = s.v.dot(s.n); if (vn < 0) s.v.addScaledVector(s.n, -1.5 * vn) } } // and off the wall
    const sp = s.v.length(), u = s.life / s.max, len = clamp(sp * .034, .05, .42);
    vd.copy(s.v).multiplyScalar(1 / (sp || 1)); f.q.setFromUnitVectors(zAx, vd); sc.set(s.w, s.w, len);
    f.m.compose(z.copy(s.p).addScaledVector(vd, -len * .5), f.q, sc); f.mesh.setMatrixAt(i, f.m);
    const k = Math.min(1, u * 3) * s.hot; f.mesh.setColorAt(i, f.col.setRGB(3.2 * k, (.26 + .7 * u * u) * k, (.02 + .1 * u * u * u) * k));
  }
  f.mesh.instanceMatrix.needsUpdate = true; f.mesh.instanceColor.needsUpdate = true;
  if (!live) f.mesh.visible = false;
}

// ------------------------------------------------------------------ FLOCK: golden origami cranes
function craneGeo() {
  if (TEX.crane) return TEX.crane;
  const p = [], w = [];
  const tri = (a, b, c, wa, wb, wc) => { p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); w.push(wa || 0, wb || 0, wc || 0) };
  const C = [0, .032, 0], F = [0, .004, .075], B = [0, .004, -.075], K = [0, -.04, 0], L = [-.032, 0, 0], R = [.032, 0, 0];
  tri(C, F, R); tri(C, R, B); tri(C, B, L); tri(C, L, F); tri(K, R, F); tri(K, B, R); tri(K, L, B); tri(K, F, L);
  const Nk = [0, .135, .2], Fl = [-.015, .004, .05], Fr = [.015, .004, .05], K2 = [0, -.022, .06];
  tri(Fl, Fr, Nk); tri(K2, Fl, Nk); tri(Fr, K2, Nk);
  tri(Nk, [-.007, .108, .196], [0, .086, .272]); tri(Nk, [.007, .108, .196], [0, .086, .272]);          // folded-down beak
  const Tt = [0, .155, -.205], Bl = [-.015, .004, -.05], Br = [.015, .004, -.05], K3 = [0, -.022, -.06];
  tri(Bl, Br, Tt); tri(K3, Bl, Tt); tri(Br, K3, Tt);
  for (const s of [-1, 1]) { // wings: main sail + a folded leading facet; w = flap weight, signed by side
    const Wf = [s * .024, .012, .062], Wb = [s * .024, .012, -.062], Wt = [s * .285, .045, -.03], We = [s * .15, -.004, .092];
    tri(Wf, Wb, Wt, 0, 0, s); tri(Wf, Wt, We, 0, s, s * .55);
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('aWing', new T.Float32BufferAttribute(w, 1));
  return TEX.crane = g;
}
const CRANE_VS = `attribute float aWing; attribute vec3 aSeed; uniform float uTime; varying vec3 vView; varying float vHeat;
#include <fog_pars_vertex>
void main(){ vec3 p=position; float s=sign(aWing), wt=abs(aWing);
  float a=(sin(uTime*(9.+aSeed.y*7.)+aSeed.x*6.283)*.95+.18)*wt*aSeed.z; float c=cos(a), sn=sin(a)*s;
  p.xy=vec2(p.x*c-p.y*sn, p.x*sn+p.y*c);
  vec4 mvPosition=modelViewMatrix*instanceMatrix*vec4(p,1.); vView=mvPosition.xyz; vHeat=aSeed.y; gl_Position=projectionMatrix*mvPosition;
  #include <fog_vertex>
}`;
const CRANE_FS = `uniform float uGlow; varying vec3 vView; varying float vHeat;
#include <fog_pars_fragment>
void main(){ vec3 n=normalize(cross(dFdx(vView),dFdy(vView))); 
  float l=clamp(.5+.5*dot(n,normalize(vec3(.25,.85,.45))),0.,1.); float rim=pow(1.-abs(n.z),2.);
  vec3 c=mix(vec3(.8,.17,.008),vec3(1.5,.86,.06),l*l)+vec3(1.2,1.,.5)*smoothstep(.9,1.,l)+vec3(.6,.2,.02)*rim;
  gl_FragColor=vec4(c*uGlow*(.85+.3*vHeat),1.);
  #include <fog_fragment>
}`;
const TRAIL_VS = `attribute vec3 aInfo; uniform float uTime,uScale; varying float vA;
void main(){ float age=uTime-aInfo.x, u=clamp(age/aInfo.y,0.,1.); vec3 p=position; p.y-=age*age*.35; p.x+=sin(age*5.+aInfo.z*40.)*.05;
  vec4 mv=modelViewMatrix*vec4(p,1.); vA=(age<0.||u>=1.)?0.:(1.-u)*(1.-u)*(.6+.4*sin(age*30.+aInfo.z*90.)); gl_PointSize=clamp(aInfo.z*uScale/max(.3,-mv.z),1.,40.); gl_Position=projectionMatrix*mv; }`;
const TRAIL_FS = `varying float vA; void main(){ vec2 d=gl_PointCoord-.5; float r=1.-smoothstep(.0,.5,length(d)); if(vA<=0.004) discard; gl_FragColor=vec4(vec3(2.2,.85,.1)*r*r*vA,1.); }`;
const flocks = [];
/* opts: {origin:Vector3, targets:()=>[Vector3 | {position}], onHit(target, craneIndex), dir:Vector3, count=90, life=10,
          speed=13, hitRadius=.55, diveRange=9, aimY=0, trail=true, onDone()}  ->  {update(dt), dispose(), alive, count} */
S.flock = function (o) {
  o = o || {}; if (!T || !scene) return { update() {}, dispose() {}, alive: false };
  const N = clamp(o.count || 90, 1, 400), life = o.life || 10, speed = o.speed || 13, hitR = o.hitRadius || .55, diveR = o.diveRange || 9, aimY = o.aimY || 0;
  const origin = (o.origin || (camera ? camera.getWorldPosition(V()) : V())).clone();
  const fdir = o.dir ? o.dir.clone().normalize() : (camera ? camera.getWorldDirection(V()) : V(0, 0, -1));
  const geo = craneGeo().clone(), seed = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { seed[i * 3] = Math.random(); seed[i * 3 + 1] = Math.random(); seed[i * 3 + 2] = 1 }
  const seedA = new T.InstancedBufferAttribute(seed, 3); seedA.setUsage(T.DynamicDrawUsage); geo.setAttribute('aSeed', seedA);
  const mat = new T.ShaderMaterial({ vertexShader: CRANE_VS, fragmentShader: CRANE_FS, side: T.DoubleSide, fog: !!scene.fog, toneMapped: false, extensions: { derivatives: true },
    uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, { uTime: { value: 0 }, uGlow: { value: o.glow || 1.15 } }]) });
  const mesh = new T.InstancedMesh(geo, mat, N); mesh.frustumCulled = false; mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); scene.add(mesh);
  const zero = new T.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < N; i++) mesh.setMatrixAt(i, zero);
  // trail: shader-animated sparkle points, only writes on emission
  const TN = o.trail === false ? 0 : 700; let trail = null, tpos, tinfo, tnext = 0;
  if (TN) {
    const tg = new T.BufferGeometry(); tpos = new Float32Array(TN * 3); tinfo = new Float32Array(TN * 3); for (let i = 0; i < TN; i++) tinfo[i * 3] = -100, tinfo[i * 3 + 1] = 1;
    tg.setAttribute('position', new T.BufferAttribute(tpos, 3).setUsage(T.DynamicDrawUsage)); tg.setAttribute('aInfo', new T.BufferAttribute(tinfo, 3).setUsage(T.DynamicDrawUsage));
    trail = new T.Points(tg, new T.ShaderMaterial({ vertexShader: TRAIL_VS, fragmentShader: TRAIL_FS, transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false, uniforms: { uTime: { value: 0 }, uScale: { value: 300 } } }));
    trail.frustumCulled = false; scene.add(trail);
  }
  const emit = (p, size, lf, jit) => { if (!TN) return; const i = tnext++ % TN; tpos[i * 3] = p.x + (Math.random() - .5) * jit; tpos[i * 3 + 1] = p.y + (Math.random() - .5) * jit; tpos[i * 3 + 2] = p.z + (Math.random() - .5) * jit; tinfo[i * 3] = time; tinfo[i * 3 + 1] = lf; tinfo[i * 3 + 2] = size; tdirty = true };
  // leader traces the ribbon; cranes follow its history with a per-bird delay and a swirl offset
  const HN = 240, hist = [], lead = { p: origin.clone(), v: fdir.clone().multiplyScalar(speed * .8).add(V(0, speed * .25, 0)) };
  for (let i = 0; i < HN; i++) hist.push(origin.clone()); let hi = 0, hAcc = 0;
  const HDT = 1 / 30, cr = [];
  for (let i = 0; i < N; i++) cr.push({ st: 0, delay: (i / N) * Math.min(2.6, N * .028) + Math.random() * .08, lag: .1 + Math.random() * .3, p: origin.clone(), v: V(), ph: Math.random() * TAU, rad: .2 + Math.random() * 1.0, spin: (2.2 + Math.random() * 2.4) * (Math.random() < .5 ? -1 : 1), s: 0, size: 1.15 + Math.random() * .85, tg: null, age: 0, dead: 0 });
  let time = 0, alive = true, tdirty = false, manual = false, remaining = N, flutterT = 0;
  const m = new T.Matrix4(), q = new T.Quaternion(), sc = V(), zAx = V(0, 0, 1), a = V(), b = V(), c = V(), up = V(0, 1, 0), tpv = V(), side = V(), upv = V();
  const tpos3 = t => { const tp = t.isVector3 ? t : (t.position || t); return tpv.set(tp.x, tp.y + aimY, tp.z) };
  play('flutter', { dur: Math.min(4, life * .5) });
  const H = {
    alive: true, count: N, mesh, trail,
    update(dt) { manual = true; step(dt) },
    dispose() {
      if (!alive) return; alive = false; H.alive = false; scene.remove(mesh); geo.dispose(); mat.dispose(); if (trail) { scene.remove(trail); trail.geometry.dispose(); trail.material.dispose() }
      const i = flocks.indexOf(H); if (i >= 0) flocks.splice(i, 1);
    },
    _auto(dt) { if (!manual) step(dt) }
  };
  function step(dt) {
    if (!alive) return; dt = Math.min(dt, .05); time += dt; mat.uniforms.uTime.value = time;
    if (trail) { trail.material.uniforms.uTime.value = time; if (renderer) trail.material.uniforms.uScale.value = renderer.domElement.height * .5 / Math.tan((camera && camera.fov ? camera.fov : 75) * Math.PI / 360) }
    const tl = (o.targets && o.targets()) || [], ending = time > life;
    // leader: steer at the nearest target, otherwise loop lazily ahead of the origin
    let best = null, bd = 1e9; for (const t of tl) { const d = tpos3(t).distanceToSquared(lead.p); if (d < bd) { bd = d; best = t } }
    if (best) { a.copy(tpos3(best)); a.y += 1.6 + Math.sin(time * 1.3) * .8; const dd = Math.sqrt(bd); if (dd < 3.5) { b.subVectors(lead.p, a).setY(0).normalize(); a.addScaledVector(b, 3).add(c.crossVectors(b, up).multiplyScalar(4)) } }
    else { a.copy(origin).addScaledVector(fdir, 9 + Math.sin(time * .5) * 3); a.x += Math.sin(time * .9) * 7; a.z += Math.cos(time * .9) * 7; a.y += 2.6 + Math.sin(time * 1.4) * 1.6 }
    if (ending) a.copy(lead.p).addScaledVector(lead.v, 1).add(V(0, 14, 0));
    a.sub(lead.p).normalize().multiplyScalar(speed * .85); lead.v.lerp(a, 1 - Math.exp(-dt * 2.4));
    lead.v.y += Math.sin(time * 3.1) * 5 * dt; side.crossVectors(lead.v, up).normalize(); lead.v.addScaledVector(side, Math.cos(time * 2.3) * 7 * dt);
    lead.p.addScaledVector(lead.v, dt);
    hAcc += dt; while (hAcc >= HDT) { hAcc -= HDT; hi = (hi + 1) % HN; hist[hi].copy(lead.p) }
    const hAt = (ago, out) => { const f = clamp(ago / HDT, 0, HN - 2), i0 = Math.floor(f), u = f - i0; return out.copy(hist[(hi - i0 + HN * 2) % HN]).lerp(hist[(hi - i0 - 1 + HN * 2) % HN], u) };
    remaining = 0;
    for (let i = 0; i < N; i++) {
      const k = cr[i]; if (k.st === 3) continue; remaining++;
      if (k.st === 0) { if (time < k.delay) continue; k.st = 1; k.p.copy(origin); k.v.copy(fdir).multiplyScalar(speed * .5).add(V((Math.random() - .5) * 3, 2 + Math.random() * 2, (Math.random() - .5) * 3)); emit(k.p, .09, .6, .1) }
      k.age += dt; k.s = Math.min(1, k.s + dt * 3.5);
      if (k.st === 1) {
        const ago = Math.max(0, Math.min(time - k.delay, k.delay * .75 + k.lag));
        hAt(ago, a); hAt(ago + .1, b); c.subVectors(a, b); if (c.lengthSq() < 1e-6) c.copy(fdir); c.normalize();
        side.crossVectors(c, up); if (side.lengthSq() < 1e-4) side.set(1, 0, 0); side.normalize(); upv.crossVectors(side, c);
        const an = k.ph + time * k.spin, rr = k.rad * (.5 + .5 * Math.min(1, k.age * .8));
        a.addScaledVector(side, Math.cos(an) * rr).addScaledVector(upv, Math.sin(an) * rr * .8);
        b.subVectors(a, k.p); const dist = b.length(); b.multiplyScalar(1 / (dist || 1)).multiplyScalar(speed * clamp(.55 + dist * .5, .6, 1.7));
        k.v.lerp(b, 1 - Math.exp(-dt * 5));
        if (!ending && tl.length && k.age > .55) { // peel off and dive when something is in range
          let bt = null, bb = diveR * diveR; const off = (i * 7) % tl.length;
          for (let j = 0; j < tl.length; j++) { const t = tl[(j + off) % tl.length], d = tpos3(t).distanceToSquared(k.p) * (j === 0 ? .55 : 1); if (d < bb) { bb = d; bt = t } }
          if (bt && Math.random() < dt * (o.diveRate || 1.3)) { k.st = 2; k.tg = bt; k.dive = 0 }
        }
        if (ending) { k.v.y += 9 * dt; k.dead += dt; k.s = Math.max(0, 1 - k.dead * 1.4); if (k.s <= 0) { k.st = 3; mesh.setMatrixAt(i, zero); continue } }
      } else if (k.st === 2) {
        if (tl.indexOf(k.tg) < 0) { k.st = 1; k.tg = null }
        else {
          k.dive += dt; a.copy(tpos3(k.tg)); b.subVectors(a, k.p); const dist = b.length();
          if (dist < hitR + speed * 1.9 * dt) {
            for (let j = 0; j < 7; j++) emit(a, .1 + Math.random() * .14, .35 + Math.random() * .5, .5);
            k.st = 3; mesh.setMatrixAt(i, zero); const tg = k.tg; k.tg = null; if (o.onHit) o.onHit(tg, i); if (Math.random() < .35) play('craneHit'); continue;
          }
          b.multiplyScalar(speed * 1.9 / dist); k.v.lerp(b, 1 - Math.exp(-dt * (5 + k.dive * 14)));
        }
      }
      // light separation keeps the ribbon from collapsing into a point
      for (let j = (i * 13) % N, n = 0; n < 6; n++, j = (j + 17) % N) { const k2 = cr[j]; if (k2 === k || k2.st === 0 || k2.st === 3) continue; a.subVectors(k.p, k2.p); const d2 = a.lengthSq(); if (d2 < .5 && d2 > 1e-6) k.v.addScaledVector(a, dt * 1.2 / d2) }
      k.p.addScaledVector(k.v, dt);
      if (Math.random() < dt * (k.st === 2 ? 22 : 8)) emit(k.p, .035 + Math.random() * .06, .5 + Math.random() * .9, .15);
      // orient along velocity with a bank into the turn
      a.copy(k.v).normalize(); q.setFromUnitVectors(zAx, a); const s = k.size * k.s; sc.set(s, s, s); m.compose(k.p, q, sc); mesh.setMatrixAt(i, m);
      seed[i * 3 + 2] = k.st === 2 ? .25 : 1;
    }
    mesh.instanceMatrix.needsUpdate = true; seedA.needsUpdate = true;
    if (tdirty && trail) { trail.geometry.attributes.position.needsUpdate = true; trail.geometry.attributes.aInfo.needsUpdate = true; tdirty = false }
    flutterT -= dt;
    if (!remaining && time > 1) { H.done = (H.done || 0) + dt; if (H.done > 1.6) { H.dispose(); if (o.onDone) o.onDone() } }
  }
  flocks.push(H); return H;
};

// ------------------------------------------------------------------ HOLOGRAM (cyan wireframe, camera-locked)
const HOLO = {}, holos = [];
S.registerHologram = function (kind, factory) { HOLO[String(kind).toLowerCase()] = factory };
const HL_VS = `uniform float uY0,uY1; varying float vY; void main(){ vec4 w=modelMatrix*vec4(position,1.); vY=(w.y-uY0)/(uY1-uY0); gl_Position=projectionMatrix*viewMatrix*w; }`;
const HL_FS = `uniform float uReveal,uA,uT,uFill; varying float vY; void main(){ if(vY>uReveal) discard; float edge=smoothstep(.12,0.,uReveal-vY)*step(uReveal,1.02);
  float scan=.72+.28*sin(vY*90.-uT*14.); float fl=.9+.1*sin(uT*47.)*sin(uT*31.); vec3 c=vec3(.18,1.9,2.4)*scan*fl+vec3(1.4,2.2,2.4)*edge*1.4; gl_FragColor=vec4(c*uA*mix(1.,.07+.25*edge,uFill),1.); }`;
function holoSource(kind) {
  kind = String(kind || '').toLowerCase();
  if (HOLO[kind]) return HOLO[kind]();
  if (kind === 'shark') return S.makeShark({ hands: false, light: false });
  if (kind === 'flock' || kind === 'crane') {
    const g = new T.Group(), cg = craneGeo();
    [[0, 0, 0, .1, 1], [-.32, .16, -.1, .5, .62], [.3, -.12, .05, -.4, .7], [.12, .26, -.2, .9, .5]].forEach(c => { const m = new T.Mesh(cg, new T.MeshBasicMaterial()); m.position.set(c[0], c[1], c[2]); m.rotation.set(c[3] * .3, c[3] * 2, c[3] * .4); m.scale.setScalar(c[4]); g.add(m) });
    return g;
  }
  const g = new T.Group(); g.add(new T.Mesh(new T.OctahedronGeometry(.2, 0), new T.MeshBasicMaterial())); const r = new T.Mesh(new T.TorusGeometry(.28, .012, 4, 16), new T.MeshBasicMaterial()); r.rotation.x = 1.2; g.add(r); return g;
}
/* opts: {onDone(kind), duration=1.1, to:[x,y,z] camera-space point the finished hologram collapses toward,
          at:[x,y,z] camera-space position, size=.34, object: custom Object3D to trace}  ->  {cancel()} */
S.hologram = function (kind, opts) {
  opts = opts || {}; const dur = opts.duration || 1.1;
  if (!T || !scene || !camera) { const id = setTimeout(() => opts.onDone && opts.onDone(kind), dur * 1000); return { cancel() { clearTimeout(id) } } }
  const src = opts.object || holoSource(kind), root = new T.Group(), spin = new T.Group(); root.add(spin);
  src.updateMatrixWorld(true);
  const uni = { uReveal: { value: 0 }, uA: { value: 1 }, uT: { value: 0 }, uY0: { value: 0 }, uY1: { value: 1 } };
  const mk = fill => new T.ShaderMaterial({ vertexShader: HL_VS, fragmentShader: HL_FS, transparent: true, depthWrite: false, depthTest: false, blending: T.AdditiveBlending, toneMapped: false, fog: false, side: T.DoubleSide,
    uniforms: { uReveal: uni.uReveal, uA: uni.uA, uT: uni.uT, uY0: uni.uY0, uY1: uni.uY1, uFill: { value: fill } } });
  const lineM = mk(0), fillM = mk(1), box = new T.Box3(), geos = [];
  src.traverse(o => {
    if (!o.isMesh || !o.geometry) return;
    const e = new T.EdgesGeometry(o.geometry, 18); geos.push(e);
    const l = new T.LineSegments(e, lineM), f = new T.Mesh(o.geometry, fillM);
    [l, f].forEach(x => { x.matrixAutoUpdate = false; x.matrix.copy(o.matrixWorld); x.frustumCulled = false; x.renderOrder = 30; spin.add(x) });
    box.union(new T.Box3().setFromObject(o));
  });
  const size = box.getSize(V()), cen = box.getCenter(V()), k = (opts.size || .46) / Math.max(size.x, size.y, size.z, 1e-3);
  const inner = new T.Group(); while (spin.children.length) inner.add(spin.children[0]); inner.position.copy(cen).multiplyScalar(-k); inner.scale.setScalar(k); spin.add(inner);
  const hh = size.y * k;
  // projector: a ring and a soft cone of light under the model
  const ringM = new T.MeshBasicMaterial({ color: new T.Color(CYAN[0], CYAN[1], CYAN[2]), transparent: true, blending: T.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false, fog: false, side: T.DoubleSide });
  const ring = new T.Mesh(new T.RingGeometry(.2, .215, 40), ringM); ring.rotation.x = -Math.PI / 2; ring.position.y = -hh / 2 - .05; ring.renderOrder = 29; root.add(ring);
  const ring2 = new T.Mesh(new T.RingGeometry(.12, .127, 32), ringM); ring2.rotation.x = -Math.PI / 2; ring2.position.y = ring.position.y; ring2.renderOrder = 29; root.add(ring2);
  const coneM = new T.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: T.AdditiveBlending, side: T.DoubleSide, toneMapped: false, fog: false, uniforms: { uA: uni.uA },
    vertexShader: 'varying float vH;void main(){vH=uv.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform float uA;varying float vH;void main(){gl_FragColor=vec4(vec3(.1,.9,1.2)*pow(1.-vH,2.)*.35*uA,1.);}' });
  const cone = new T.Mesh(new T.CylinderGeometry(.3, .2, hh + .12, 24, 1, true), coneM); cone.position.y = ring.position.y + (hh + .12) / 2; cone.renderOrder = 28; root.add(cone);
  const at = opts.at || [0, -.03, -.72], to = opts.to || (String(kind).toLowerCase() === 'shark' ? S.SHARK_VM.pos : null);
  scene.add(root);
  const h = { root, t: 0, dur, kind, done: false,
    cancel() { if (h.done) return; h.done = true; scene.remove(root); if (!opts.object) src.traverse(o => { if (o.geometry && o.geometry !== TEX.crane) o.geometry.dispose(); if (o.material && o.material.dispose) o.material.dispose() }); geos.forEach(g => g.dispose()); [lineM, fillM, ringM, coneM].forEach(m => m.dispose()); ring.geometry.dispose(); ring2.geometry.dispose(); cone.geometry.dispose(); const i = holos.indexOf(h); if (i >= 0) holos.splice(i, 1) },
    step(dt) {
      h.t += dt; const u = h.t / dur, pos = V(at[0], at[1], at[2]); let s = 1, alpha = 1;
      const build = smooth(u / .55); uni.uReveal.value = build * 1.15; uni.uT.value = h.t;
      spin.rotation.y = -1.1 + (1 - Math.pow(1 - Math.min(1, u / .85), 3)) * TAU * 1.35 + h.t * .6; spin.rotation.x = Math.sin(h.t * 2.2) * .06 + .12;
      s = .6 + .4 * (1 - Math.pow(1 - Math.min(1, u / .3), 3)) + Math.sin(Math.min(1, u / .3) * Math.PI) * .08;
      if (u > .82) { const e = smooth((u - .82) / .18); alpha = 1 + e * 1.5; s *= 1 - e * .55; if (to) pos.lerp(V(to[0], to[1], to[2]), e * e); else s *= 1 + e * 1.2; if (u > .94) alpha *= 1 - (u - .94) / .06 }
      ring.scale.setScalar(.4 + .6 * smooth(u / .15)); ring2.rotation.z = h.t * 3; cone.visible = ring.visible = ring2.visible = u < .84; uni.uA.value = alpha * Math.min(1, u / .06);
      root.scale.setScalar(s); camera.updateMatrixWorld(); root.position.copy(pos).applyMatrix4(camera.matrixWorld); root.quaternion.setFromRotationMatrix(camera.matrixWorld); root.updateMatrixWorld(true);
      const wy = root.position.y; uni.uY0.value = wy - hh / 2 * s - .001; uni.uY1.value = wy + hh / 2 * s + .001;
      if (u >= 1) { h.cancel(); if (opts.onDone) opts.onDone(kind) }
    } };
  holos.push(h); h.step(0); play('hologram');
  return h;
};

/* Tear everything down (level change / returning to title). Shark groups made with makeShark are the game's to remove. */
S.dispose = function () {
  S.closeCard(true); flocks.slice().forEach(f => f.dispose()); holos.slice().forEach(h => h.cancel());
  if (FX) { [FX.mesh, FX.light].concat(...FX.shots.map(s => [s.beam, s.ring, s.flash, s.star, s.hit, s.hstar])).forEach(o => { if (!o) return; scene.remove(o); if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose() }); FX = null }
};
S.update = function (dt) {
  dt = Math.min(dt || 0, .1); clock += dt;
  updateFX(dt);
  for (let i = flocks.length - 1; i >= 0; i--) flocks[i]._auto(dt);
  for (let i = holos.length - 1; i >= 0; i--) holos[i].step(dt);
};

// ------------------------------------------------------------------ WRITING CARD (DOM + canvas)
/* Stroke font: each glyph is strokes of points in a unit box (x right, y down, 0 = cap height, 1 = baseline).
   A leading ~ marks a stroke drawn as a smooth curve; everything else is angular, like fast block capitals. */
const GLYPHS = {
  A: [.86, '0,1 .46,0 .92,1|.2,.64 .76,.62'], B: [.8, '.08,0 .06,1|~.08,.02 .62,.04 .76,.26 .5,.46 .1,.5 .6,.54 .84,.76 .6,.96 .06,1'],
  C: [.82, '~.9,.16 .56,0 .16,.24 .08,.62 .3,.96 .62,1 .92,.84'], D: [.84, '.08,0 .06,1|~.08,.02 .56,.06 .9,.44 .7,.88 .06,1'],
  E: [.76, '.86,.02 .1,0 .07,1 .88,.97|.09,.5 .68,.47'], F: [.74, '.08,1 .1,0 .88,.02|.09,.5 .66,.47'],
  G: [.86, '~.9,.18 .56,0 .16,.24 .08,.64 .32,.97 .66,.98 .9,.78|.92,1 .9,.56 .54,.57'], H: [.84, '.1,0 .07,1|.9,0 .88,1|.09,.5 .89,.48'],
  I: [.3, '.5,0 .46,1'], J: [.74, '~.76,0 .76,.7 .56,.98 .28,.98 .08,.74'], K: [.8, '.1,0 .07,1|.88,0 .09,.58|.36,.42 .9,1'],
  L: [.72, '.1,0 .07,1 .86,.98'], M: [1.04, '.05,1 .1,0 .5,.72 .9,0 .96,1'], N: [.86, '.08,1 .1,0 .86,1 .9,0'],
  O: [.9, '~.52,0 .2,.14 .07,.52 .26,.92 .54,1 .84,.8 .93,.44 .76,.1 .46,0'], P: [.78, '.08,1 .1,0|~.1,.02 .62,.04 .84,.28 .6,.52 .09,.56'],
  Q: [.9, '~.52,0 .2,.14 .07,.52 .26,.92 .54,1 .84,.8 .93,.44 .76,.1 .46,0|.58,.72 .96,1.06'], R: [.8, '.08,1 .1,0|~.1,.02 .62,.04 .84,.27 .6,.5 .09,.54|.44,.53 .9,1'],
  S: [.8, '~.88,.12 .56,0 .2,.1 .14,.34 .46,.5 .8,.66 .82,.88 .5,1 .08,.9'], T: [.82, '.02,.02 .98,0|.5,.01 .47,1'],
  U: [.86, '~.1,0 .08,.66 .28,.96 .62,.98 .86,.7 .9,0'], V: [.86, '.05,0 .48,1 .94,0'], W: [1.12, '.02,0 .26,1 .5,.3 .74,1 .98,0'],
  X: [.82, '.08,0 .92,1|.92,0 .06,1'], Y: [.82, '.05,0 .5,.5 .95,0|.5,.5 .47,1'], Z: [.82, '.08,.02 .92,0 .08,1 .92,.98']
};
function glyphStrokes(ch, size, seed) {
  const def = GLYPHS[ch]; if (!def) return null;
  const R = rng(seed), rot = (R() - .5) * .09, sc = .94 + R() * .12, dy = (R() - .5) * .05, slant = .2 + (R() - .5) * .05, cs = Math.cos(rot), sn = Math.sin(rot);
  const strokes = def[1].split('|').map(s => {
    const sm = s[0] === '~', pts = (sm ? s.slice(1) : s).trim().split(/\s+/).map(p => { const q = p.split(','); return [parseFloat(q[0]) * def[0] + (R() - .5) * .05, parseFloat(q[1]) + (R() - .5) * .05] });
    let line = [];
    if (sm && pts.length > 2) {
      for (let i = 0; i < pts.length - 1; i++) { const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
        for (let k = 0; k < 10; k++) { const t = k / 10, t2 = t * t, t3 = t2 * t; line.push([0, 1].map(a => .5 * ((2 * p1[a]) + (-p0[a] + p2[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t2 + (-p0[a] + 3 * p1[a] - 3 * p2[a] + p3[a]) * t3))) } }
      line.push(pts[pts.length - 1]);
    } else { // angular strokes: subdivide so the hand tremor and partial drawing stay smooth
      for (let i = 0; i < pts.length - 1; i++) { const n = Math.max(2, Math.ceil(Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) / .08)); for (let k = 0; k < n; k++) line.push([lerp(pts[i][0], pts[i + 1][0], k / n), lerp(pts[i][1], pts[i + 1][1], k / n)]) }
      line.push(pts[pts.length - 1]);
    }
    const tr = R() * 9, out = []; let len = 0;
    line.forEach((p, i) => {
      let x = p[0] + (1 - p[1]) * slant, y = p[1] - 1 + dy; x += Math.sin(i * .9 + tr) * .008; y += Math.cos(i * .7 + tr) * .008;
      const X = (x * cs - y * sn) * sc * size, Y = (x * sn + y * cs) * sc * size;
      if (out.length) len += Math.hypot(X - out[out.length - 1].x, Y - out[out.length - 1].y); out.push({ x: X, y: Y, d: len });
    });
    return { pts: out, len: len };
  });
  let total = 0; strokes.forEach(s => total += s.len);
  return { strokes, total, adv: (def[0] * .8 + .24) * size };
}
function strokeAt(s, d) { const p = s.pts; if (d <= 0) return p[0]; if (d >= s.len) return p[p.length - 1]; let i = 1; while (p[i].d < d) i++; const u = (d - p[i - 1].d) / (p[i].d - p[i - 1].d || 1); return { x: lerp(p[i - 1].x, p[i].x, u), y: lerp(p[i - 1].y, p[i].y, u) } }

let C = null, cardRAF = 0, cardLast = 0;
S._cardManual = false;
function el(tag, css, parent) { const e = document.createElement(tag); e.style.cssText = css; if (parent) parent.appendChild(e); return e }
function cardPath(x, W, H, i, c) { x.beginPath(); x.moveTo(c + i * .4, i); x.lineTo(W - c - i * .4, i); x.lineTo(W - i, c + i * .4); x.lineTo(W - i, H - c - i * .4); x.lineTo(W - c - i * .4, H - i); x.lineTo(c + i * .4, H - i); x.lineTo(i, H - c - i * .4); x.lineTo(i, c + i * .4); x.closePath() }
function drawPaper(cv, W, H, dpr) {
  const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
  const c = H * .1, b = H * .034;
  x.lineJoin = 'round'; cardPath(x, W, H, b * .5, c); x.fillStyle = '#343a43'; x.strokeStyle = '#343a43'; x.lineWidth = b; x.fill(); x.stroke();
  cardPath(x, W, H, b * 1.08, c * .96); x.strokeStyle = '#5b636e'; x.lineWidth = 1.2; x.stroke();
  x.save(); cardPath(x, W, H, b * 1.25, c * .94); x.lineWidth = b * .5; x.strokeStyle = '#f4f2ea'; x.stroke(); x.clip();
  const g = x.createLinearGradient(0, 0, W * .3, H); g.addColorStop(0, '#fbfaf5'); g.addColorStop(.6, '#f1efe6'); g.addColorStop(1, '#e2dfd4'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  const R = rng(91); // paper tooth: speckle + a few long fibres
  for (let i = 0; i < 2600; i++) { x.fillStyle = R() < .5 ? 'rgba(90,80,60,.05)' : 'rgba(255,255,255,.35)'; x.fillRect(R() * W, R() * H, 1 + R(), 1 + R()) }
  x.strokeStyle = 'rgba(120,105,80,.07)'; x.lineWidth = .6; for (let i = 0; i < 40; i++) { const fx = R() * W, fy = R() * H, a = R() * 6.3, l = 6 + R() * 16; x.beginPath(); x.moveTo(fx, fy); x.quadraticCurveTo(fx + Math.cos(a) * l * .5 + (R() - .5) * 6, fy + Math.sin(a) * l * .5 + (R() - .5) * 6, fx + Math.cos(a) * l, fy + Math.sin(a) * l); x.stroke() }
  x.strokeStyle = 'rgba(60,120,175,.2)'; x.lineWidth = Math.max(1, H * .006); [.3, .5, .705, .9].forEach(v => { x.beginPath(); x.moveTo(0, H * v); x.lineTo(W, H * v); x.stroke() });
  const tw = H * .2; x.fillStyle = '#f26a1b'; x.beginPath(); x.moveTo(0, 0); x.lineTo(c + tw * 1.25, 0); x.lineTo(0, c + tw * 1.25); x.fill();
  x.fillStyle = 'rgba(255,190,120,.5)'; x.beginPath(); x.moveTo(c + tw * 1.25, 0); x.lineTo(c + tw * 1.25 - 5, 0); x.lineTo(0, c + tw * 1.25 - 5); x.lineTo(0, c + tw * 1.25); x.fill();
  x.strokeStyle = '#4a515b'; x.lineWidth = H * .011; x.lineCap = 'round'; for (let i = 0; i < 4; i++) { const tx = W * .87 + i * H * .03, ty = H * .835; x.beginPath(); x.moveTo(tx + H * .01, ty); x.lineTo(tx, ty + H * .045); x.stroke() }
  const v = x.createRadialGradient(W * .5, H * .45, H * .3, W * .5, H * .5, W * .62); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(40,50,70,.13)'); x.fillStyle = v; x.fillRect(0, 0, W, H);
  x.restore();
}
/* opts: { onSubmit(word) -> kind string | true (recognised) | false/undefined (fizzle),
           onDone(kind, word)  after the hologram finishes - spawn the item here,
           onCancel(), onChange(word), maxLen = 12, hologram = true, zIndex = 40, parent = document.body } */
S.openCard = function (o) {
  if (C) S.closeCard(true);
  o = o || {};
  const vw = innerWidth, vh = innerHeight, W = Math.round(clamp(Math.min(vw * .46, vh * 1.0), 280, 820)), H = Math.round(W * .44), dpr = Math.min(2, window.devicePixelRatio || 1);
  const root = el('div', 'position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;overflow:hidden;z-index:' + (o.zIndex || 40), o.parent || document.body); root.id = 'scrawl-card';
  const flash = el('div', 'position:absolute;left:0;top:0;width:100%;height:100%;opacity:0;background:radial-gradient(ellipse at 50% 68%,rgba(215,252,255,1),rgba(60,210,255,.55) 38%,rgba(0,150,255,0) 78%)', root);
  const fx = el('canvas', 'position:absolute;left:0;top:0;width:100%;height:100%', root); fx.width = vw; fx.height = vh;
  const wrap = el('div', 'position:absolute;left:50%;bottom:' + Math.round(vh * .07) + 'px;width:' + W + 'px;height:' + H + 'px;margin-left:' + (-W / 2) + 'px;will-change:transform;transform:translateY(200vh)', root);
  const cvCss = 'position:absolute;left:0;top:0;width:100%;height:100%';
  const paper = el('canvas', cvCss + ';filter:drop-shadow(0 ' + Math.round(H * .08) + 'px ' + Math.round(H * .1) + 'px rgba(0,0,0,.6))', wrap), ink = el('canvas', cvCss, wrap);
  paper.width = ink.width = W * dpr; paper.height = ink.height = H * dpr; drawPaper(paper, W, H, dpr);
  const th = H * .088, PL = Math.max(vw, vh);
  const penCss = 'position:absolute;left:0;top:' + (-th / 2) + 'px;height:' + th + 'px;width:' + PL + 'px;transform-origin:0 50%;border-radius:' + th / 2 + 'px;will-change:transform;';
  const penSh = el('div', penCss + 'background:rgba(8,14,24,.5);filter:blur(' + (th * .28) + 'px)', wrap);
  const pen = el('div', penCss + 'background:linear-gradient(180deg,#8fe9ff 0%,#3cc9f5 22%,#17a8e2 58%,#0b7db5 100%);box-shadow:0 0 0 ' + Math.max(2, th * .09) + 'px #0c3f60, 0 0 ' + th * .5 + 'px rgba(40,200,255,.35)', wrap);
  el('div', 'position:absolute;left:' + (-th * .18) + 'px;top:' + (th * .08) + 'px;width:' + th * .84 + 'px;height:' + th * .84 + 'px;border-radius:50%;background:radial-gradient(circle at 42% 42%,#fff 0%,#e9fbff 38%,#7fe3ff 72%,#28b4ea 100%);box-shadow:0 0 ' + th * .7 + 'px ' + th * .16 + 'px rgba(90,225,255,.9),0 0 0 ' + Math.max(1.5, th * .06) + 'px #0c3f60', pen);
  el('div', 'position:absolute;left:' + th * 1.1 + 'px;top:' + th * .16 + 'px;right:0;height:' + th * .12 + 'px;border-radius:' + th + 'px;background:rgba(255,255,255,.55)', pen);
  const ch = H * .35;
  C = { o, root, flash, fx, fxc: fx.getContext('2d'), wrap, paper, ink, ix: ink.getContext('2d'), pen, penSh, W, H, dpr, ch, th, left: W * .17, base: H * .7, avail: W * .78, lw: ch * .105,
    letters: [], ghosts: [], smudges: [], parts: [], word: '', maxLen: o.maxLen || 12, mode: 'open', mt: 0, t: 0, sq: 1, seed: (Math.random() * 1e6) | 0,
    y: H * 2.2 + vh * .1, yv: 0, rot: -19, rotv: 0, x: 0, xv: 0, tilt: -4.5, px: W * 1.25, py: H * 1.3, pvx: 0, pvy: 0, lift: 1, pa: 0, pav: 0, submit: false, scr: null, flashA: 0 };
  C.key = function (e) {
    if (!C || e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(e.key)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.type === 'keydown' && !e.repeat || e.key === 'Backspace' && e.type === 'keydown') S.cardKey(e.key);
  };
  if (o.keys !== false) { addEventListener('keydown', C.key, true); addEventListener('keypress', C.key, true) }
  play('cardFlick');
  if (!S._cardManual) { cardLast = performance.now(); cancelAnimationFrame(cardRAF); cardRAF = requestAnimationFrame(cardLoop) }
  S.cardTick(0);
  return S;
};
function cardLoop(now) { if (!C || S._cardManual) return; const dt = Math.min(.05, (now - cardLast) / 1000); cardLast = now; S.cardTick(dt); if (C) cardRAF = requestAnimationFrame(cardLoop) }
function cardDestroy() { if (!C) return; removeEventListener('keydown', C.key, true); removeEventListener('keypress', C.key, true); if (C.root.parentNode) C.root.parentNode.removeChild(C.root); C = null; cancelAnimationFrame(cardRAF) }
S.closeCard = function (immediate) { if (!C) return; if (immediate === true) return cardDestroy(); if (C.mode === 'accept' || C.mode === 'closing') return; C.mode = 'closing'; C.mt = 0; removeEventListener('keydown', C.key, true); removeEventListener('keypress', C.key, true); play('cardFlick', { gain: .6 }) };
S.cardOpen = function () { return !!C && (C.mode === 'open' || C.mode === 'fizzle') };
S.cardWord = function () { return C ? C.word : '' };
S.cardType = function (str) { for (const ch of String(str)) S.cardKey(ch) };
/* Feed a key by hand (touch keyboards, tests): a letter, 'Backspace', 'Enter' or 'Escape'. */
S.cardKey = function (key) {
  if (!C || C.mode !== 'open') return;
  if (key === 'Enter') { if (C.word.length) C.submit = true; return }
  if (key === 'Escape') { const o = C.o; S.closeCard(); if (o.onCancel) o.onCancel(); return }
  if (key === 'Backspace') {
    if (!C.letters.length) return; const l = C.letters.pop(); C.word = C.word.slice(0, -1); C.submit = false;
    const h = C.ch, R = rng(C.seed + C.t * 1000), zz = []; let len = 0; // zig-zag scratch across the glyph box
    for (let i = 0; i <= 6; i++) { const p = { x: l.x + (i / 6) * l.g.adv * .78 + h * .1 + (R() - .5) * h * .08, y: C.base - (i % 2 ? .12 : .9) * h + (R() - .5) * h * .12, d: 0 }; if (i) len += Math.hypot(p.x - zz[i - 1].x, p.y - zz[i - 1].y); p.d = len; zz.push(p) }
    const gh = { l, zz: { pts: zz, len }, t: 0 }; C.ghosts.push(gh); C.scr = gh; play('penStrike'); if (C.o.onChange) C.o.onChange(C.word); return;
  }
  const chr = String(key).toUpperCase(); if (chr.length !== 1 || !GLYPHS[chr] || C.word.length >= C.maxLen) return;
  const g = glyphStrokes(chr, C.ch, C.seed + C.letters.length * 131 + chr.charCodeAt(0) * 7 + C.ghosts.length * 17 + C.smudges.length);
  const prev = C.letters[C.letters.length - 1], x = prev ? prev.x + prev.g.adv : C.left;
  C.letters.push({ ch: chr, g, x, si: 0, d: 0, air: .07, airD: .07, from: null, done: false, started: false });
  C.word += chr; if (C.o.onChange) C.o.onChange(C.word);
};
function inkStroke(x, pts, upTo, lw, alpha) { // variable-width pass: heavier on the downstroke start, tapering at the lift
  if (pts.length < 2) return; const L = pts[pts.length - 1].d || 1;
  for (let pass = 0; pass < 2; pass++) {
    x.strokeStyle = pass ? 'rgba(140,228,255,' + .55 * alpha + ')' : 'rgba(22,146,222,' + alpha + ')';
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]; let b = pts[i]; if (a.d >= upTo) break;
      if (b.d > upTo) { const u = (upTo - a.d) / (b.d - a.d); b = { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), d: upTo } }
      const u = a.d / L, w = lw * (1.12 - .34 * u + .12 * Math.sin(u * 9 + pts.length)) * (pass ? .32 : 1);
      x.lineWidth = w; x.beginPath(); x.moveTo(a.x, a.y - (pass ? lw * .16 : 0)); x.lineTo(b.x, b.y - (pass ? lw * .16 : 0)); x.stroke();
    }
  }
}
function drawLetter(x, l, alpha, ox) {
  x.save(); x.translate(l.x + (ox || 0), C.base);
  for (let i = 0; i < l.g.strokes.length; i++) { if (!l.done && i > l.si) break; const s = l.g.strokes[i]; inkStroke(x, s.pts, l.done || i < l.si ? s.len + 1 : l.d, C.lw, alpha) }
  x.restore();
}
function cardToScreen(lx, ly) { const r = C.wrap.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, a = (C.rot + C.tilt) * Math.PI / 180, dx = lx - C.W / 2, dy = ly - C.H / 2; return [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a)] }
S.cardTick = function (dt) {
  if (!C) return; const c = C, W = c.W, H = c.H, h = c.ch; c.t += dt; c.mt += dt;
  // card body springs: rise, settle, shake
  const closing = c.mode === 'closing', yT = closing ? H * 2.4 + innerHeight * .1 : 0, rT = closing ? 12 : 0, sub = dt > .012 ? 2 : 1, hs = dt / sub;
  for (let s = 0; s < sub; s++) {
    c.yv += ((yT - c.y) * (closing ? 60 : 130) - c.yv * (closing ? 9 : 15.5)) * hs; c.y += c.yv * hs;
    c.rotv += ((rT - c.rot) * 110 - c.rotv * 11) * hs; c.rot += c.rotv * hs; c.xv += (-c.x * 300 - c.xv * 12) * hs; c.x += c.xv * hs;
  }
  const bob = Math.sin(c.t * 1.3) * H * .008;
  c.wrap.style.transform = 'translate(' + c.x.toFixed(2) + 'px,' + (c.y + bob).toFixed(2) + 'px) rotate(' + (c.rot + c.tilt + Math.sin(c.t * .9) * .25).toFixed(3) + 'deg)';
  if (closing && c.mt > .45) return cardDestroy();

  // squeeze: long words shrink toward the left margin so they always fit
  let need = 0; c.letters.forEach(l => need += l.g.adv); const sqT = Math.min(1, c.avail / Math.max(need, 1)); c.sq = lerp(c.sq, sqT, 1 - Math.exp(-dt * 12));
  const toCard = p => ({ x: c.left + (p.x - c.left) * c.sq, y: c.base + (p.y - c.base) * c.sq });

  // writing: advance the scratch-out first, then the first unfinished letter
  let tgt = null, lift = 1, writing = false;
  for (let i = c.ghosts.length - 1; i >= 0; i--) { const g = c.ghosts[i]; g.t += dt; if (g.t > .55) { c.smudges.push({ x: g.l.x + g.l.g.adv * .45, y: c.base - h * .5, r: h * .6, a: .1 }); c.ghosts.splice(i, 1); if (c.scr === g) c.scr = null } }
  if (c.scr && c.scr.t < .2) { const p = strokeAt(c.scr.zz, c.scr.t / .2 * c.scr.zz.len); tgt = toCard(p); lift = 0; writing = true }
  else if (c.mode === 'open') {
    const pend = c.letters.filter(l => !l.done), l = pend[0];
    if (l) {
      writing = true; const sp = l.g.total / (.2 + l.g.strokes.length * .035) * (1 + (pend.length - 1) * .9); let rem = dt;
      if (!l.started) { l.started = true; l.from = { x: (c.px - c.left) / c.sq + c.left - l.x, y: (c.py - c.base) / c.sq }; play('penScratch', { strokes: l.g.strokes.length }) }
      while (rem > 0 && !l.done) {
        const s = l.g.strokes[l.si];
        if (l.air > 0) { const use = Math.min(rem, l.air); l.air -= use; rem -= use; const u = smooth(1 - l.air / l.airD), a = l.from, b = s.pts[0]; tgt = toCard({ x: l.x + lerp(a.x, b.x, u), y: c.base + lerp(a.y, b.y, u) }); lift = Math.sin(u * Math.PI) * .8 + .15 }
        else { l.d += sp * rem; rem = 0; if (l.d >= s.len) { rem = (l.d - s.len) / sp; l.from = s.pts[s.pts.length - 1]; l.si++; l.d = 0; if (l.si >= l.g.strokes.length) { l.done = true; l.si = l.g.strokes.length - 1 } else { l.air = l.airD = .05 } }
          const p = l.done ? l.from : strokeAt(s, l.d); tgt = toCard({ x: l.x + p.x, y: c.base + p.y }); lift = 0 }
      }
    } else if (c.submit) { c.submit = false; cardSubmit() }
  }
  if (!C) return;
  // pen: glued to the nib while inking, sprung and hovering otherwise
  if (!tgt) {
    const last = c.letters[c.letters.length - 1], rest = toCard({ x: last ? last.x + last.g.adv + h * .12 : c.left + h * .25, y: c.base - h * .22 });
    tgt = { x: rest.x + Math.sin(c.t * 1.7) * h * .03, y: rest.y + Math.cos(c.t * 1.1) * h * .035 };
    if (c.mode === 'accept' || closing) tgt = { x: W * 1.5, y: H * 1.6 }; else if (c.mode === 'fizzle') tgt = { x: rest.x + h * .9, y: rest.y - h * .5 };
  }
  if (writing && lift < .05) { c.pvx = (tgt.x - c.px) / Math.max(dt, .001) * .3; c.pvy = (tgt.y - c.py) / Math.max(dt, .001) * .3; c.px = tgt.x; c.py = tgt.y }
  else for (let s = 0; s < sub; s++) { const k = writing ? 2600 : 190, d = writing ? 90 : 21; c.pvx += ((tgt.x - c.px) * k - c.pvx * d) * hs; c.pvy += ((tgt.y - c.py) * k - c.pvy * d) * hs; c.px += c.pvx * hs; c.py += c.pvy * hs }
  c.lift = lerp(c.lift, lift, 1 - Math.exp(-dt * 26));
  const paT = clamp(c.pvx * .006, -7, 7); c.pav += ((paT - c.pa) * 160 - c.pav * 16) * dt; c.pa += c.pav * dt;
  const up = c.lift * h * .16, ang = 43 + c.pa;
  c.pen.style.transform = 'translate(' + (c.px + up * .5).toFixed(2) + 'px,' + (c.py - up).toFixed(2) + 'px) rotate(' + ang.toFixed(2) + 'deg)';
  c.penSh.style.transform = 'translate(' + (c.px + c.th * .2 + up * 1.4).toFixed(2) + 'px,' + (c.py + c.th * .3 + up * 1.1).toFixed(2) + 'px) rotate(' + ang.toFixed(2) + 'deg)';
  c.penSh.style.opacity = (.75 - c.lift * .35).toFixed(3);

  // ink
  const x = c.ix; x.setTransform(c.dpr, 0, 0, c.dpr, 0, 0);
  if (c.mode !== 'accept') {
    x.clearRect(0, 0, W, H); x.lineCap = 'round'; x.lineJoin = 'round';
    c.smudges.forEach(s => { const p = toCard(s), g = x.createRadialGradient(p.x, p.y, 0, p.x, p.y, s.r); g.addColorStop(0, 'rgba(40,150,215,' + s.a + ')'); g.addColorStop(1, 'rgba(40,150,215,0)'); x.fillStyle = g; x.save(); x.translate(p.x, p.y); x.scale(1.5, .8); x.translate(-p.x, -p.y); x.fillRect(p.x - s.r, p.y - s.r, s.r * 2, s.r * 2); x.restore() });
    x.save(); x.translate(c.left, c.base); x.scale(c.sq, c.sq); x.translate(-c.left, -c.base);
    c.ghosts.forEach(g => { const a = 1 - smooth((g.t - .2) / .33); drawLetter(x, g.l, a * .9); x.save(); inkStroke(x, g.zz.pts, g.t / .2 * g.zz.len, c.lw * 1.15, a); x.restore() });
    if (c.mode === 'fizzle') { // ink smears sideways and bleeds out
      const u = clamp(c.mt / .62, 0, 1), e = 1 - Math.pow(1 - u, 2);
      try { x.filter = 'blur(' + (e * h * .09).toFixed(1) + 'px)' } catch (er) {}
      for (let k = 0; k < 5; k++) c.letters.forEach((l, i) => drawLetter(x, l, (1 - u) * (k ? .22 : .9), (k * h * .16 * e) * (i % 2 ? 1 : .75) + Math.sin(i * 2.1) * e * 4));
      x.filter = 'none';
      if (u >= 1) { c.smudges.push({ x: c.left + need * .5, y: c.base - h * .45, r: Math.max(h, need * .55), a: .09 }); c.letters = []; c.word = ''; c.mode = 'open'; if (c.o.onChange) c.o.onChange('') }
    } else c.letters.forEach(l => drawLetter(x, l, 1));
    x.restore();
  }

  // accept: flash, burn the card away bottom-up, send the embers to where the hologram forms
  if (c.mode === 'accept') {
    const p = clamp(c.mt / .62, 0, 1), D = c.dis, px = c.paper.getContext('2d'); px.setTransform(1, 0, 0, 1, 0, 0);
    for (let i = 0; i < D.th.length; i++) {
      if (D.gone[i]) continue; const t = D.th[i], cx = (i % D.cols) * D.cs, cy = Math.floor(i / D.cols) * D.cs;
      if (t < p) { D.gone[i] = 1; px.clearRect(cx, cy, D.cs, D.cs); if (Math.random() < .11) { const s = cardToScreen((cx + D.cs / 2) / c.dpr, (cy + D.cs / 2) / c.dpr); c.parts.push({ x: s[0], y: s[1], vx: (Math.random() - .5) * 240, vy: -60 - Math.random() * 260, life: .45 + Math.random() * .55, max: 1, s: 2 + Math.random() * 4 }) } }
      else if (t < p + .07 && !D.hot[i]) { D.hot[i] = 1; px.globalCompositeOperation = 'source-atop'; px.fillStyle = 'rgba(90,235,255,.82)'; px.fillRect(cx, cy, D.cs, D.cs); px.globalCompositeOperation = 'source-over' }
    }
    if (!c.holoStarted && c.mt > .3) { c.holoStarted = true; const o = c.o, kind = c.kind, word = c.wordDone; if (o.hologram === false) { if (o.onDone) o.onDone(kind, word) } else S.hologram(kind, { onDone: () => o.onDone && o.onDone(kind, word), to: o.to }) }
    if (c.mt > .62) { c.wrap.style.display = 'none' }
  }
  c.flashA *= Math.exp(-dt * 5); c.flash.style.opacity = c.flashA < .01 ? '0' : c.flashA.toFixed(3);
  const f = c.fxc;
  if (c.parts.length || c.fxDirty) {
    f.clearRect(0, 0, c.fx.width, c.fx.height); f.globalCompositeOperation = 'lighter'; c.fxDirty = c.parts.length > 0;
    const hx = innerWidth / 2, hy = innerHeight * .56;
    for (let i = c.parts.length - 1; i >= 0; i--) { const q = c.parts[i]; q.life -= dt; if (q.life <= 0) { c.parts.splice(i, 1); continue }
      q.vx += (hx - q.x) * 7 * dt; q.vy += (hy - q.y) * 7 * dt; q.vx *= 1 - 1.6 * dt; q.vy *= 1 - 1.6 * dt; q.x += q.vx * dt; q.y += q.vy * dt;
      const a = Math.min(1, q.life * 3); f.fillStyle = 'rgba(70,215,255,' + (a * .85).toFixed(3) + ')'; f.fillRect(q.x - q.s / 2, q.y - q.s / 2, q.s, q.s); f.fillStyle = 'rgba(220,250,255,' + (a * .7).toFixed(3) + ')'; f.fillRect(q.x - q.s / 4, q.y - q.s / 4, q.s / 2, q.s / 2) }
  }
  if (c.mode === 'accept' && c.mt > .7 && !c.parts.length && c.flashA < .01) cardDestroy();
};
function cardSubmit() {
  const c = C, o = c.o, word = c.word; let res = false;
  try { res = o.onSubmit ? o.onSubmit(word) : false } catch (e) { console.error(e) }
  if (!C || C !== c) return;
  if (res) {
    c.kind = typeof res === 'string' ? res : (res && res.kind) || word.toLowerCase(); c.wordDone = word; c.mode = 'accept'; c.mt = 0; c.flashA = 1;
    removeEventListener('keydown', c.key, true); removeEventListener('keypress', c.key, true);
    const px = c.paper.getContext('2d'); px.setTransform(1, 0, 0, 1, 0, 0); px.drawImage(c.ink, 0, 0); c.ix.setTransform(1, 0, 0, 1, 0, 0); c.ix.clearRect(0, 0, c.ink.width, c.ink.height); c.paper.style.filter = 'drop-shadow(0 0 ' + Math.round(c.H * .12) + 'px rgba(60,220,255,.8))';
    const cs = Math.max(3, Math.round(c.H * c.dpr / 46)), cols = Math.ceil(c.paper.width / cs), rows = Math.ceil(c.paper.height / cs), th = new Float32Array(cols * rows);
    for (let i = 0; i < th.length; i++) { const ry = Math.floor(i / cols) / rows, rx = (i % cols) / cols; th[i] = Math.random() * .42 + .5 * (1 - ry) + .08 * Math.abs(rx - .5) }
    c.dis = { cs, cols, th, gone: new Uint8Array(th.length), hot: new Uint8Array(th.length) }; c.rotv += 40; c.yv -= 260; play('accept');
  } else { c.mode = 'fizzle'; c.mt = 0; c.xv += 620; c.rotv += (Math.random() < .5 ? -1 : 1) * 190; c.pvx += 900; c.pvy -= 700; play('fizzle') }
}

// ------------------------------------------------------------------ SFX: procedural WebAudio recipes
/* Scrawl.sfx(name, ctx, dest, opts) -> {stop(), out: GainNode}
   names: sharkFire, sharkCharge (sustains until stop() or opts.dur), penScratch, penStrike, cardFlick,
          hologram, flutter, craneHit, accept, fizzle.     opts.gain scales loudness. */
const NOISE = new WeakMap();
function noise(ctx) { let b = NOISE.get(ctx); if (!b) { b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = b.getChannelData(0); let last = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = last * .02 + w * .98; d[i] = last } NOISE.set(ctx, b) } return b }
function drive(ctx, amt) { const w = ctx.createWaveShaper(), n = 512, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(x * amt) } w.curve = c; return w }
S.sfx = function (name, ctx, dest, opts) {
  if (!ctx) return null; opts = opts || {}; dest = dest || ctx.destination;
  const t0 = ctx.currentTime + .005, out = ctx.createGain(), G = opts.gain === undefined ? 1 : opts.gain, live = []; out.connect(dest);
  const osc = (type, f) => { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t0); live.push(o); return o };
  const nz = (rate) => { const s = ctx.createBufferSource(); s.buffer = noise(ctx); s.loop = true; s.playbackRate.value = rate || 1; live.push(s); return s };
  const gain = v => { const g = ctx.createGain(); g.gain.setValueAtTime(v, t0); return g };
  const filt = (type, f, q) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.setValueAtTime(f, t0); b.Q.value = q || .7; return b };
  const chain = (...n) => { for (let i = 0; i < n.length - 1; i++) n[i].connect(n[i + 1]); return n[n.length - 1] };
  const env = (p, pts) => { p.cancelScheduledValues(t0); p.setValueAtTime(pts[0][1], t0 + pts[0][0]); for (let i = 1; i < pts.length; i++) (pts[i][2] ? p.exponentialRampToValueAtTime(Math.max(1e-4, pts[i][1]), t0 + pts[i][0]) : p.linearRampToValueAtTime(pts[i][1], t0 + pts[i][0])) };
  const pan = v => { if (!ctx.createStereoPanner) return gain(1); const p = ctx.createStereoPanner(); p.pan.value = v; return p };
  let dur = 1; const R = Math.random;
  out.gain.value = ({ sharkFire: .42, cardFlick: .16, penScratch: 2, penStrike: 1.4, flutter: 3.2, craneHit: 1.3, accept: .7, hologram: .75 })[name] || 1;   // level-matched so nothing clips at gain 1
  switch (name) {
    case 'sharkFire': { // sub thump + driven body + crack, then a long plasma sizzle
      dur = 1.7; const sub = osc('sine', 118), sg = gain(0); env(sub.frequency, [[0, 118], [.09, 52, 1], [.5, 30, 1]]); env(sg.gain, [[0, 0], [.004, 1.15 * G], [.16, .7 * G], [.62, 0]]); chain(sub, sg, out);
      const b1 = osc('sawtooth', 196), b2 = osc('square', 147), bf = filt('lowpass', 2400, 1.2), bg = gain(0), sh = drive(ctx, 3.5);
      env(b1.frequency, [[0, 220], [.12, 60, 1], [.4, 38, 1]]); env(b2.frequency, [[0, 160], [.14, 45, 1]]); env(bf.frequency, [[0, 2600], [.3, 240, 1]]); env(bg.gain, [[0, 0], [.003, .55 * G], [.1, .3 * G], [.42, 0]]);
      b1.connect(sh); b2.connect(sh); chain(sh, bf, bg, out);
      const cr = nz(1), cf = filt('highpass', 1800), cg = gain(0); env(cg.gain, [[0, 0], [.002, .8 * G], [.035, .14 * G], [.11, 0]]); chain(cr, cf, cg, out);
      const sz = nz(1.3), zf = filt('bandpass', 5200, 1.1), zg = gain(0), lfo = osc('sawtooth', 31), lg = gain(.5), zm = gain(1);
      env(zf.frequency, [[0, 7200], [1.4, 2600, 1]]); env(zg.gain, [[0, 0], [.03, .34 * G], [.25, .2 * G], [1.6, 0, 1]]); env(lfo.frequency, [[0, 46], [1.5, 13, 1]]);
      chain(lfo, lg); lg.connect(zm.gain); chain(sz, zf, zm, zg, out);
      const tk = nz(.5), tf = filt('lowpass', 160), tg = gain(0); env(tg.gain, [[0, 0], [.01, .9 * G], [.3, .25 * G], [.8, 0]]); chain(tk, tf, tg, out);  // room rumble
      break;
    }
    case 'sharkCharge': { // rising detuned whine with a growl underneath; stop() releases it
      dur = opts.dur || 1.25; const hold = opts.dur ? dur : 30, a = osc('sawtooth', 110), b = osc('sawtooth', 111.5), c = osc('sine', 220), f = filt('bandpass', 400, 4), g = gain(0), tr = osc('sine', 18), tg = gain(.18), am = gain(1);
      [a, b].forEach(o => env(o.frequency, [[0, 110], [dur, 880, 1]])); env(c.frequency, [[0, 330], [dur, 2640, 1]]); env(f.frequency, [[0, 380], [dur, 3000, 1]]); env(tr.frequency, [[0, 14], [dur, 62, 1]]);
      env(g.gain, [[0, 0], [.08, .1 * G], [dur, .3 * G]]); chain(tr, tg); tg.connect(am.gain); a.connect(f); b.connect(f); const cg = gain(.12); chain(c, cg, am); chain(f, am, g, out);
      const hz = nz(1.5), hf = filt('highpass', 4000), hg = gain(0); env(hg.gain, [[0, 0], [dur, .09 * G]]); chain(hz, hf, hg, out);
      dur = hold; out._rel = g; break;
    }
    case 'penScratch': { // felt nib dragging on card: one soft burst per stroke
      const n = clamp(opts.strokes || 2, 1, 4), s = nz(.8 + R() * .5), f = filt('bandpass', 2300 + R() * 1400, 1.3), hp = filt('highpass', 900), g = gain(0), pts = [[0, 0]]; let t = 0;
      for (let i = 0; i < n; i++) { const d = .05 + R() * .04; pts.push([t + .008, (.13 + R() * .08) * G], [t + d, .05 * G], [t + d + .012, 0]); t += d + .03 }
      env(g.gain, pts); env(f.frequency, [[0, f.frequency.value], [t, f.frequency.value * (.7 + R() * .7)]]); chain(s, f, hp, g, out);
      const tp = osc('triangle', 240 + R() * 80), tg = gain(0); env(tg.gain, [[0, .07 * G], [.03, 0]]); chain(tp, tg, out); dur = t + .05; break;
    }
    case 'penStrike': { // quick angry zig-zag
      const s = nz(1.1), f = filt('bandpass', 3000, 1.6), g = gain(0), pts = [[0, 0]]; for (let i = 0; i < 5; i++) pts.push([i * .038 + .006, .24 * G], [i * .038 + .03, .06 * G]); pts.push([.22, 0]);
      env(g.gain, pts); env(f.frequency, [[0, 2600], [.2, 3900]]); chain(s, f, g, out); dur = .26; break;
    }
    case 'cardFlick': { // card stock whoosh, edge snap, soft thud
      const s = nz(1), f = filt('bandpass', 700, 1.1), g = gain(0); env(f.frequency, [[0, 600], [.11, 3400, 1], [.2, 1400, 1]]); env(g.gain, [[0, 0], [.07, .32 * G], [.12, .5 * G], [.2, 0]]); chain(s, f, g, out);
      const k = nz(2), kf = filt('highpass', 2500), kg = gain(0); env(kg.gain, [[.11, 0], [.113, .5 * G], [.14, 0]]); chain(k, kf, kg, out);
      const th = osc('sine', 150), tg = gain(0); env(th.frequency, [[.11, 170], [.2, 70, 1]]); env(tg.gain, [[.11, 0], [.115, .5 * G], [.26, 0]]); chain(th, tg, out); dur = .3; break;
    }
    case 'hologram': { // glassy rising shimmer with a scanning hiss
      dur = 1.25; [660, 990, 1320, 1980, 2640, 3960].forEach((fq, i) => { const o = osc('sine', fq), o2 = osc('sine', fq * 1.004), g = gain(0), t = i * .09;
        env(o.frequency, [[0, fq * .5], [t + .12, fq, 1], [dur, fq * 1.03]]); env(g.gain, [[0, 0], [t, 0], [t + .04, .075 * G / (1 + i * .25)], [dur - .15, .03 * G / (1 + i * .3)], [dur, 0]]);
        const tr = osc('sine', 9 + i * 2.3), tg = gain(.035 * G / (1 + i * .3)); chain(tr, tg); tg.connect(g.gain); o.connect(g); o2.connect(g); g.connect(out) });
      const s = nz(1), f = filt('bandpass', 900, 6), g = gain(0); env(f.frequency, [[0, 700], [.9, 7500, 1]]); env(g.gain, [[0, 0], [.1, .12 * G], [.9, .08 * G], [1.15, 0]]); chain(s, f, g, out);
      const lo = osc('sine', 82), lg = gain(0); env(lg.gain, [[0, 0], [.2, .22 * G], [1.2, 0]]); env(lo.frequency, [[0, 60], [1, 110]]); chain(lo, lg, out); break;
    }
    case 'flutter': { // paper wing-beats, dozens, scattered across the stereo field
      dur = opts.dur || 2.6; const n = opts.count || Math.round(dur * 26);
      for (let i = 0; i < n; i++) { const t = Math.pow(R(), .8) * (dur - .1), s = nz(.6 + R() * .9), f = filt('bandpass', 500 + R() * 1700, 1.5 + R() * 2), g = gain(0), p = pan(R() * 1.6 - .8), a = (.06 + R() * .1) * G * Math.sin(Math.PI * Math.min(1, t / dur + .15));
        env(g.gain, [[0, 0], [t, 0], [t + .012, a], [t + .03, a * .25], [t + .045, a * .7], [t + .085, 0]]); chain(s, f, g, p, out) }
      const s = nz(.4), f = filt('bandpass', 380, .8), g = gain(0); env(g.gain, [[0, 0], [dur * .25, .1 * G], [dur, 0]]); chain(s, f, g, out);          // body of the swarm
      for (let i = 0; i < 6; i++) { const t = R() * dur * .8, o = osc('sine', 2200 + R() * 2600), g2 = gain(0); env(g2.gain, [[0, 0], [t, 0], [t + .01, .03 * G], [t + .3, 0, 1]]); chain(o, g2, pan(R() * 2 - 1), out) } // gold glints
      break;
    }
    case 'craneHit': { const s = nz(1.4), f = filt('bandpass', 1800 + R() * 1500, 2), g = gain(0); env(g.gain, [[0, 0], [.004, .22 * G], [.09, 0]]); chain(s, f, g, out);
      const o = osc('triangle', 1500 + R() * 1200), og = gain(0); env(og.gain, [[0, .07 * G], [.18, 0, 1]]); chain(o, og, out); dur = .2; break; }
    case 'accept': { dur = .9; [523.25, 783.99, 1046.5, 1568].forEach((fq, i) => { const o = osc('triangle', fq), g = gain(0); env(g.gain, [[0, 0], [i * .03 + .008, .13 * G], [.8, 0, 1]]); chain(o, g, out) });
      const lo = osc('sine', 70), lg = gain(0); env(lo.frequency, [[0, 95], [.3, 50, 1]]); env(lg.gain, [[0, 0], [.01, .55 * G], [.45, 0]]); chain(lo, lg, out);
      const s = nz(1), f = filt('highpass', 5000), g = gain(0); env(g.gain, [[0, .16 * G], [.5, 0, 1]]); chain(s, f, g, out); break; }
    case 'fizzle': { dur = .55; const o = osc('sawtooth', 280), f = filt('lowpass', 1400, 3), g = gain(0); env(o.frequency, [[0, 300], [.4, 52, 1]]); env(g.gain, [[0, 0], [.01, .2 * G], [.45, 0]]); chain(o, f, g, out);
      const s = nz(.7), sf = filt('bandpass', 1200, 2), sg = gain(0), pts = [[0, 0]]; for (let i = 0; i < 7; i++) pts.push([.02 + i * .06, (R() < .7 ? .22 : .03) * G], [.05 + i * .06, .02 * G]); pts.push([.5, 0]); env(sg.gain, pts); chain(s, sf, sg, out); break; }
    default: return null;
  }
  const end = t0 + dur + .1; live.forEach(n => { n.start(t0); n.stop(end) });
  let stopped = false; const tid = setTimeout(() => { try { out.disconnect() } catch (e) {} }, (dur + .4) * 1000);
  return { out, stop() { if (stopped) return; stopped = true; clearTimeout(tid); const t = ctx.currentTime; try { out.gain.cancelScheduledValues(t); out.gain.setValueAtTime(out.gain.value, t); out.gain.linearRampToValueAtTime(0, t + .06); live.forEach(n => n.stop(t + .08)) } catch (e) {} setTimeout(() => { try { out.disconnect() } catch (e) {} }, 200) } };
};
})();
