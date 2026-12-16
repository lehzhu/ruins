// First-person arms from CC0 MakeHuman/MPFB assets: base-mesh hands (worn as gloves), fitted jacket sleeves
// (inflated for insulation), generated storm cuffs, and the game_engine arm chain (upperarm > lowerarm > hand > 15 finger bones per side).
// Output faces -Z (camera forward): the MakeHuman model is rotated 180 degrees about Y.
import { Document, NodeIO } from '@gltf-transform/core';
import fs from 'fs'; import path from 'path';
const MPFB = '/tmp/claude-0/s/585740958060/scratchpad/mh/mpfb2/src/mpfb/data';
const MHX = '/tmp/claude-0/s/585740958060/scratchpad/mhx';
const out = process.argv[2]; const SC = .1;
function parseObj(file) { const v = [], vt = [], faces = []; let g = ''; for (const line of fs.readFileSync(file, 'utf8').split('\n')) { const p = line.trim().split(/\s+/); if (p[0] === 'v') v.push([+p[1], +p[2], +p[3]]); else if (p[0] === 'vt') vt.push([+p[1], +p[2]]); else if (p[0] === 'g') g = p[1]; else if (p[0] === 'f') faces.push({ g, c: p.slice(1).map(s => { const [a, b] = s.split('/'); return [+a - 1, b ? +b - 1 : -1] }) }) } return { v, vt, faces } }
const base = parseObj(path.join(MPFB, '3dobjs/base.obj'));
const groupVerts = {}; base.faces.forEach(f => { (groupVerts[f.g] ||= new Set()); f.c.forEach(([vi]) => groupVerts[f.g].add(vi)) });
const mean = ids => { const s = [0, 0, 0]; ids.forEach(i => { const p = base.v[i]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2] }); return s.map(x => x / ids.length) };
const rig = JSON.parse(fs.readFileSync(path.join(MPFB, 'rigs/standard/rig.game_engine.json')));
const W = JSON.parse(fs.readFileSync(path.join(MPFB, 'rigs/standard/weights.game_engine.json'))).weights;
const pos = e => e.strategy === 'CUBE' ? mean([...groupVerts[e.cube_name]]) : mean(e.vertex_indices);
const FING = ['thumb', 'index', 'middle', 'ring', 'pinky'];
const chain = s => ['upperarm_' + s, 'lowerarm_' + s, 'hand_' + s, ...FING.flatMap(f => [1, 2, 3].map(i => `${f}_0${i}_${s}`))];
const bones = [...chain('l'), ...chain('r')]; const bi = Object.fromEntries(bones.map((b, i) => [b, i]));
const head = bones.map(b => pos(rig[b].head)), tail = bones.map(b => pos(rig[b].tail));
const sideOf = b => b.endsWith('_l') ? 'l' : b.endsWith('_r') ? 'r' : '';
// base vertex -> [[boneIndex, w]], non-arm weights fold into that side's upperarm; armW = share that was really arm
const raw = new Map(); for (const [b, list] of Object.entries(W)) for (const [v, w] of list) { if (!raw.has(v)) raw.set(v, []); raw.get(v).push([b, w]) }
const vw = new Map(), armW = new Map(), foreW = new Map();
for (const [v, list] of raw) { const tot = list.reduce((a, x) => a + x[1], 0) || 1; let aw = 0, fw = 0; const acc = new Map(); const side = base.v[v][0] > 0 ? 'l' : 'r';
  for (const [b, w] of list) { if (b in bi) { aw += w; if (!/upperarm/.test(b)) fw += w; acc.set(bi[b], (acc.get(bi[b]) || 0) + w) } else { const u = bi['upperarm_' + side]; acc.set(u, (acc.get(u) || 0) + w) } }
  vw.set(v, [...acc.entries()]); armW.set(v, aw / tot); foreW.set(v, fw / tot) }
const top4 = list => { const l = (list || []).slice().sort((a, b) => b[1] - a[1]).slice(0, 4); const s = l.reduce((a, b) => a + b[1], 0) || 1; while (l.length < 4) l.push([0, 0]); return [l.map(x => x[0]), l.map(x => x[1] / s)] };
function parseClo(file) { const lines = fs.readFileSync(file, 'utf8').split('\n'); const o = { refs: [], scale: {} }; let mode = '';
  for (const ln of lines) { const p = ln.trim().split(/\s+/); if (!p[0] || p[0].startsWith('#')) continue;
    if (p[0] === 'obj_file') o.obj = p[1]; else if (/^[xyz]_scale$/.test(p[0])) { const [a, b, d] = [+p[1], +p[2], +p[3]]; const ax = 'xyz'.indexOf(p[0][0]); o.scale[ax] = Math.abs(base.v[a][ax] - base.v[b][ax]) / d }
    else if (p[0] === 'verts') mode = 'v'; else if (p[0] === 'delete_verts') mode = 'd'; else if (/^[a-z_]+$/.test(p[0])) { }
    else if (mode === 'v') { if (p.length >= 9) o.refs.push(p.slice(0, 9).map(Number)); else o.refs.push([+p[0], +p[0], +p[0], 1, 0, 0, 0, 0, 0]) } } return o }
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = a => Math.hypot(...a), nrm = a => { const l = len(a) || 1; return a.map(x => x / l) }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lerp = (a, b, k) => a + (b - a) * k;
const doc = new Document(), buffer = doc.createBuffer(), io = new NodeIO();
// mesh builder: positions/normals per source vertex (welded), split only on UV
function build(name, obj, P, wOf, keep, inflate, uvScale) {
  const N = P.map(() => [0, 0, 0]);
  for (const f of obj.faces) { if (!keep(f)) continue; const ids = f.c.map(c => c[0]); for (let i = 1; i + 1 < ids.length; i++) { const A = P[ids[0]], B = P[ids[i]], C = P[ids[i + 1]], n = cross(sub(B, A), sub(C, A)); for (const k of [ids[0], ids[i], ids[i + 1]]) { N[k][0] += n[0]; N[k][1] += n[1]; N[k][2] += n[2] } } }
  // weld coincident positions so UV seams do not split normals
  const wk = new Map(); P.forEach((p, i) => { const k = p.map(x => Math.round(x * 2000)).join(','); if (!wk.has(k)) wk.set(k, [0, 0, 0]); const a = wk.get(k); a[0] += N[i][0]; a[1] += N[i][1]; a[2] += N[i][2] });
  const NN = P.map(p => nrm(wk.get(p.map(x => Math.round(x * 2000)).join(','))));
  const key = new Map(), verts = [], nors = [], uvs = [], J = [], Wt = [], tris = [];
  for (const f of obj.faces) { if (!keep(f)) continue;
    const idx = f.c.map(([vi, ti]) => { const k = vi * 100000 + ti; if (!key.has(k)) { key.set(k, verts.length / 3); const d = inflate(vi, P[vi]); const p = P[vi], n = NN[vi];
      verts.push(-(p[0] + n[0] * d) * SC, (p[1] + n[1] * d) * SC, -(p[2] + n[2] * d) * SC); nors.push(-n[0], n[1], -n[2]); const t = ti >= 0 ? obj.vt[ti] : [0, 0]; uvs.push(t[0] * (uvScale || 1), (1 - t[1]) * (uvScale || 1)); const [j, w] = top4(wOf(vi)); J.push(...j); Wt.push(...w) } return key.get(k) });
    for (let i = 1; i + 1 < idx.length; i++) tris.push(idx[0], idx[i], idx[i + 1]) }
  return prim(name, verts, nors, uvs, J, Wt, tris);
}
function prim(name, verts, nors, uvs, J, Wt, tris) { const acc = (arr, type) => doc.createAccessor().setArray(arr).setType(type).setBuffer(buffer);
  console.log(name, verts.length / 3, 'verts', tris.length / 3, 'tris');
  return doc.createPrimitive().setAttribute('POSITION', acc(new Float32Array(verts), 'VEC3')).setAttribute('NORMAL', acc(new Float32Array(nors), 'VEC3')).setAttribute('TEXCOORD_0', acc(new Float32Array(uvs), 'VEC2'))
    .setAttribute('JOINTS_0', acc(new Uint8Array(J), 'VEC4')).setAttribute('WEIGHTS_0', acc(new Float32Array(Wt), 'VEC4')).setIndices(acc(new Uint16Array(tris), 'SCALAR')).setMaterial(doc.createMaterial(name).setRoughnessFactor(.9).setMetallicFactor(0)) }
// forearm axis parameter per side: 0 at elbow, 1 at wrist
const ax = {}; for (const s of ['l', 'r']) { const e = head[bi['lowerarm_' + s]], w = head[bi['hand_' + s]], d = sub(w, e), L = len(d); ax[s] = { e, w, d: nrm(d), L, u: head[bi['upperarm_' + s]] } }
const tOf = p => { const a = ax[p[0] > 0 ? 'l' : 'r']; return dot(sub(p, a.e), a.d) / a.L };
const mesh = doc.createMesh('fp-arms');
// gloves: the base hands plus the last third of the forearm (tucked under the cuff), inflated 3.5 mm = leather thickness
mesh.addPrimitive(build('glove', base, base.v, vi => vw.get(vi), f => f.g === 'body' && f.c.every(([vi]) => (foreW.get(vi) || 0) > .5 && tOf(base.v[vi]) > .62), (vi, p) => .035 + .02 * Math.min(1, Math.max(0, 1.02 - tOf(p)) * 4), 1));
// sleeves: fitted jacket, inflated 11 mm with a taper to the cuff; faces must be mostly arm-weighted
const clo = parseClo(path.join(MHX, 'clothes/male_casualsuit05/male_casualsuit05.mhclo')), cobj = parseObj(path.join(MHX, 'clothes/male_casualsuit05', clo.obj));
const sx = clo.scale[0] || 1, sy = clo.scale[1] || 1, sz = clo.scale[2] || 1;
const CP = cobj.v.map((_, i) => { const r = clo.refs[i]; const a = base.v[r[0]], b = base.v[r[1]], d = base.v[r[2]]; return [0, 1, 2].map(k => a[k] * r[3] + b[k] * r[4] + d[k] * r[5] + r[6 + k] * [sx, sy, sz][k]) });
const cW = i => { const r = clo.refs[i]; const acc = new Map(); [[r[0], r[3]], [r[1], r[4]], [r[2], r[5]]].forEach(([v, w]) => (vw.get(v) || []).forEach(([b, x]) => acc.set(b, (acc.get(b) || 0) + x * w))); return [...acc.entries()] };
const cArm0 = i => { const r = clo.refs[i]; return (armW.get(r[0]) || 0) * r[3] + (armW.get(r[1]) || 0) * r[4] + (armW.get(r[2]) || 0) * r[5] };
const cArm = i => { const r = clo.refs[i]; return (armW.get(r[0]) || 0) * r[3] + (armW.get(r[1]) || 0) * r[4] + (armW.get(r[2]) || 0) * r[5] };
CP.forEach((p, i) => { if (cArm0(i) < .5) return; const a = ax[p[0] > 0 ? 'l' : 'r'], t = tOf(p); if (t > .9) { const k = (t - .9) * a.L * .93; p[0] -= a.d[0] * k; p[1] -= a.d[1] * k; p[2] -= a.d[2] * k }  const tt = tOf(p); if (tt > .25) { const q = sub(p, a.e), al = dot(q, a.d), u = Math.min(1, (tt - .25) / .6), f = 1 - .36 * u * u * (3 - 2 * u); for (let i = 0; i < 3; i++) p[i] = a.e[i] + a.d[i] * al + (q[i] - a.d[i] * al) * f } });
let tmax = 0; CP.forEach((p, i) => { if (cArm(i) > .5) tmax = Math.max(tmax, tOf(p)) }); console.log('sleeve reaches forearm t =', tmax.toFixed(2));
mesh.addPrimitive(build('sleeve', cobj, CP, cW, f => f.c.every(([vi]) => cArm(vi) > .42), (vi, p) => { const t = tOf(p); return .1 * Math.min(1, Math.max(.35, (1.0 - t) * 3)) }, 1));
// shoulder tube: the sleeve continues back past the shoulder so its cut end is never in front of the camera
{ const verts = [], nors = [], uvs = [], J = [], Wt = [], tris = [];
  for (const s of ['l', 'r']) { const b = bi['upperarm_' + s], U = head[b], E = ax[s].e, d = nrm(sub(E, U)), L = len(sub(E, U)); let r = 0, n = 0; CP.forEach((p, i) => { if ((p[0] > 0 ? 'l' : 'r') !== s || cArm(i) < .42) return; const q = sub(p, U), al = dot(q, d) / L; if (al > .3 && al < .7) { r += len(sub(q, d.map(x => x * al * L))); n++ } }); r = r / n + .1 - .03; console.log('upper sleeve radius dm', s, r.toFixed(2));
    const u = nrm(cross(d, [0, 0, 1])), v = cross(d, u), SEG = 14, rings = [[.55, r * .96], [.3, r], [0, r * 1.04], [-.6, r * 1.1], [-1.5, r * 1.12], [-1.5, 0]], base0 = verts.length / 3;
    rings.forEach(([t, rr], ri) => { for (let k = 0; k <= SEG; k++) { const th = k / SEG * Math.PI * 2, c = Math.cos(th), sn = Math.sin(th); const p = [0, 1, 2].map(i => U[i] + d[i] * t * L + (u[i] * c + v[i] * sn) * rr), nn = nrm([0, 1, 2].map(i => u[i] * c + v[i] * sn));
      verts.push(-p[0] * SC, p[1] * SC, -p[2] * SC); nors.push(-nn[0], nn[1], -nn[2]); uvs.push(k / SEG * .5, ri * .2); J.push(b, 0, 0, 0); Wt.push(1, 0, 0, 0) } });
    for (let ri = 0; ri + 1 < rings.length; ri++) for (let k = 0; k < SEG; k++) { const A = base0 + ri * (SEG + 1) + k, B = A + 1, C = A + SEG + 1, D = C + 1; tris.push(A, B, C, B, D, C) } }
  mesh.addPrimitive(prim('sleeve-tube', verts, nors, uvs, J, Wt, tris)) }
// storm cuffs: ribbed knit band from inside the gathered sleeve end down onto the glove gauntlet
{ const verts = [], nors = [], uvs = [], J = [], Wt = [], tris = [];
  for (const s of ['l', 'r']) { const a = ax[s], b = bi['lowerarm_' + s]; const radAt = (pts, t0, t1, w) => { let r = 0, n = 0; pts.forEach((p, i) => { if ((p[0] > 0 ? 'l' : 'r') !== s || !w(i)) return; const t = tOf(p); if (t > t0 && t < t1) { const q = sub(p, a.e), al = dot(q, a.d); r = Math.max(r, len(sub(q, a.d.map(x => x * al)))); n++ } }); return r };
    const rs = radAt(CP, .8, .92, i => cArm(i) > .5) + .045, rg = radAt(base.v, .88, .98, i => (foreW.get(i) || 0) > .5) + .035; console.log('cuff radii dm', s, rs.toFixed(2), rg.toFixed(2));
    const u = nrm(cross(a.d, [0, 0, 1])), v = cross(a.d, u); const SEG = 20, prof = [[.8, rs * .82], [.86, rs * .9], [.9, rs * .86], [.93, lerp(rs, rg, .55)], [.96, lerp(rs, rg, .85) + .02], [.985, rg + .03], [1.0, rg + .01], [1.005, rg - .03]]; const base0 = verts.length / 3;
    prof.forEach(([t, rr], ri) => { for (let k = 0; k <= SEG; k++) { const th = k / SEG * Math.PI * 2, c = Math.cos(th), sn = Math.sin(th); const p = [0, 1, 2].map(i => a.e[i] + a.d[i] * t * a.L + (u[i] * c + v[i] * sn) * rr), nn = nrm([0, 1, 2].map(i => u[i] * c + v[i] * sn));
      verts.push(-p[0] * SC, p[1] * SC, -p[2] * SC); nors.push(-nn[0], nn[1], -nn[2]); uvs.push(k / SEG * 6, ri / (prof.length - 1)); J.push(b, 0, 0, 0); Wt.push(1, 0, 0, 0) } });
    for (let ri = 0; ri + 1 < prof.length; ri++) for (let k = 0; k < SEG; k++) { const A = base0 + ri * (SEG + 1) + k, B = A + 1, C = A + SEG + 1, D = C + 1; tris.push(A, C, B, B, C, D) } }
  mesh.addPrimitive(prim('cuff', verts, nors, uvs, J, Wt, tris)) }
// skeleton: each upperarm is a root child; rest rotations are identity
const R = p => [-p[0] * SC, p[1] * SC, -p[2] * SC];
const nodes = bones.map(b => doc.createNode(b)); const root = doc.createNode('fp-root');
bones.forEach((b, i) => { const par = rig[b].parent in bi ? rig[b].parent : null; const ph = par ? head[bi[par]] : [0, 0, 0]; nodes[i].setTranslation(R(sub(head[i], ph))); nodes[i].setExtras({ tail: R(tail[i]) }); (par ? nodes[bi[par]] : root).addChild(nodes[i]) });
const ibm = new Float32Array(bones.length * 16); bones.forEach((b, i) => { const h = R(head[i]); ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -h[0], -h[1], -h[2], 1], i * 16) });
const skin = doc.createSkin('rig').setInverseBindMatrices(doc.createAccessor().setArray(ibm).setType('MAT4').setBuffer(buffer)); skin.setSkeleton(root); nodes.forEach(n => skin.addJoint(n));
doc.createScene('s').addChild(root).addChild(doc.createNode('fp-arms').setMesh(mesh).setSkin(skin));
await io.write(out, doc); console.log(out, (fs.statSync(out).size / 1e3).toFixed(0), 'kB');
for (const b of ['upperarm_l', 'lowerarm_l', 'hand_l', 'middle_01_l', 'index_01_l', 'pinky_01_l', 'thumb_01_l']) console.log(b, R(head[bi[b]]).map(x => x.toFixed(3)).join(' '));
