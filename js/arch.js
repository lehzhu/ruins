// Scrawl: Ruins of the Six — building architecture
// Facade layout for the destructible voxel buildings (Victorian shop rows, brick lofts, concrete mid-rises),
// the instanced decor that sits on them (window surrounds, storefronts, cornices, snow, icicles, painted signs),
// and the anti-aliased procedural facade shader for the non-voxel buildings and the skyline.
// Plain script: defines window.ARCH. game.js calls ARCH.init(env) once before building the district.
window.ARCH = (function () {
  'use strict';
  let T, E, COL;
  const SNOW = 'vec3(.62,.66,.76)';
  const NOISE = 'float ah(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}\nfloat an(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(ah(i),ah(i+vec2(1,0)),f.x),mix(ah(i+vec2(0,1)),ah(i+vec2(1,1)),f.x),f.y);}\n';
  function init(env) { E = env; T = env.T; COL = new T.Color() }

  // ---------------------------------------------------------------- hashing / palette
  function h3(a, b, c) { let h = (a * 374761393 + b * 668265263 + c * 2147483647 + 0x9e3779b9) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h = Math.imul(h ^ (h >>> 15), 2246822519); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 }
  const pk = (arr, r) => arr[Math.min(arr.length - 1, Math.floor(r * arr.length))];
  const shade = (hex, f) => { const r = Math.min(255, ((hex >> 16) & 255) * f) | 0, g = Math.min(255, ((hex >> 8) & 255) * f) | 0, b = Math.min(255, (hex & 255) * f) | 0; return (r << 16) | (g << 8) | b };
  const lum = hex => (((hex >> 16) & 255) * .3 + ((hex >> 8) & 255) * .59 + (hex & 255) * .11) / 255;
  // tints multiply the red-brick texture: red, buff, weathered, soot, painted grey
  const BRICKS = [0xffffff, 0xffffff, 0xffe6c2, 0xe9d2bc, 0xc9b9a8, 0xa89c96, 0xf6dcc6, 0x8a827e];
  const TRIMS = [0xd8d2c4, 0x23252b, 0x5a2a24, 0x24382e, 0x1f2c44, 0xcfc6b0, 0x3a3027];
  const CONCS = [0xd8d4cc, 0xb8b4b0, 0x9c9a98];
  const STONE = 0x9a958a, BASE = 0x9a9690;
  const LITS = [0xffb070, 0xffc58a, 0xffe0b0, 0x8fb4ff, 0xbfe8ff];
  const NEONS = [0xff2a6d, 0x2de2e6, 0xff3df2];
  const AWNS = [0x7a1e1a, 0x1e4a32, 0x1e2a4a, 0x6a5a1e, 0x3a1e3a];
  const cssHex = c => { if (typeof c === 'number') return c; if (typeof c !== 'string') return null; try { return new T.Color(c).getHex() } catch (e) { return null } };

  // ---------------------------------------------------------------- per-building style
  // bd: {h, pts} plus optional levels, mat, kind, roof, name, colour (data/hoods schema)
  function style(bd, o) {
    const seed = Math.floor(h3(o.x0, o.z0, o.area) * 1e6), r = k => h3(seed, k, 77);
    const mat = bd.mat || '', kind = String(bd.kind || '').toLowerCase();
    let n;
    if (bd.levels > 0) n = Math.round(bd.levels);
    else { n = Math.max(1, Math.round(((bd.h || 10) - 1) / 4)); if (o.infill) n = Math.min(3, n); /* infill rows stay under the 16 m chunk layer */ if (!o.infill && bd.h >= 13 && bd.h <= 15) n = pk([2, 3, 3, 3, 3], r(1)) }
    const H = n * 4 + 1; // storeys are 4 voxels: slab rows at 4,8,..; roof slab at H-1; parapet at H
    let type = 'vic';
    if (mat === 'glass' || mat === 'concrete' || H > 22 || /office|apartments|tower|hotel|civic|school|parking/.test(kind)) type = 'modern';
    else if (/warehouse|industrial|loft|factory/.test(kind) || (!o.infill && !bd.mat && o.area > 420 && n >= 3 && r(2) < .6)) type = 'loft';
    if (mat === 'brick' && type === 'modern' && H <= 22) type = 'loft';
    const res = /house|residential|detached|terrace|semi/.test(kind);
    const VT = E.VT, wallT = type === 'modern' || mat === 'stone' || mat === 'concrete' ? VT.CONC : VT.BRICK;
    const given = cssHex(bd.colour);
    const tint = given != null ? given : wallT === VT.CONC ? pk(CONCS, r(3)) : pk(BRICKS, r(3));
    return { type, H, n, seed, wallT, tint, given: given != null, trim: type === 'modern' ? 0x2c2e34 : pk(TRIMS, r(4)), shop: !!o.shop && !res, infill: !!o.infill, x0: o.x0, z0: o.z0, tall: H > 22, lots: new Map(), name: bd.name || '' };
  }
  function lot(st, di, li) {
    const k = di * 4096 + li; let L = st.lots.get(k); if (L) return L;
    const r = i => h3(st.seed + di * 31, li, i);
    const own = !st.infill && !st.given && st.type === 'vic'; // long OSM footprints read as a row of separate buildings
    const trim = own ? pk(TRIMS, r(2)) : st.trim, lit = r(3) < .2 ? (r(4) < .12 ? pk(NEONS, r(5)) : pk(LITS, r(5))) : 0;
    L = { tint: own ? pk(BRICKS, r(1)) : st.tint, trim, lit, boarded: !lit && r(6) < .3, awn: r(7) < .3 ? pk(AWNS, r(8)) : 0, par: r(9) < .3, head: r(10) < .45 ? 'wa' : 'wv', sign: Math.floor(r(11) * SIGNS.length), ink: lum(trim) > .45 ? 0x2a2622 : pk([0xd8c9a0, 0xe6e0d0, 0xc9a24a], r(12)) };
    st.lots.set(k, L); return L;
  }

  // ---------------------------------------------------------------- one wall column of voxels + its decor
  // dirs: exposed directions of this footprint cell (first is the facade direction). c: {inside, occ, ik, kerbAt, cells, b}
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  function column(st, x, z, dirs, c) {
    const VT = E.VT, D = E.DECOS, { inside, occ, ik, kerbAt, cells, b } = c, H = st.H;
    const nb = dirs[0], nx = nb[0], nz = nb[1], tx = nx ? 0 : 1, tz = nx ? 1 : 0;
    const a = nx ? z : x, a0 = nx ? st.z0 : st.x0, di = nx > 0 ? 0 : nx < 0 ? 1 : nz > 0 ? 2 : 3;
    const first = (cx, cz) => { for (let i = 0; i < 4; i++) if (!inside.has(ik(cx + DIRS[i][0], cz + DIRS[i][1]))) return i; return -1 };
    const str = k => { const cx = x + tx * k, cz = z + tz * k; return inside.has(ik(cx, cz)) && first(cx, cz) === di && !occ.has(ik(cx + nx, cz + nz)) };
    const isFront = (cx, cz, d) => kerbAt(cx + d[0] * 4, cz + d[1] * 4) < 4;
    const vox = (y, t, col, kx) => cells.push([x + tx * (kx || 0), y, z + tz * (kx || 0), t, col, b]);
    const deco = (k, y, col, o) => D.push(Object.assign({ k, x, y, z, nx, nz, c: col }, o));
    const party = occ.has(ik(x + nx, z + nz));
    const doorway = col => deco('door', 3, col, { p: [x + .5 + tx * .5, 3.5, z + .5 + tz * .5], keys: [[x, 3, z], [x + tx, 3, z + tz]] }); // frame for a 2 m opening starting at this cell
    const rel = a - a0;
    let top = H, tint = st.tint, trim = st.trim, front = false;

    if (party) { for (let y = 0; y <= H; y++) vox(y, st.wallT, st.tint) }
    else if (st.type === 'vic') {
      const p = ((rel % 6) + 6) % 6, li = st.infill ? 0 : Math.floor(rel / 6), L = lot(st, di, li);
      front = isFront(x - tx * p, z - tz * p, nb); tint = L.tint; trim = L.trim;
      const ok = str(0) && str(-1) && str(1), shopF = st.shop && front;
      if (front && L.par) top = H + 1;
      const band = y => { vox(y, VT.CONC, 0x8c8880); deco('band', y, trim) };
      // ground floor
      if (shopF) {
        if (ok && p >= 4) { band(3); if (p === 4) doorway(trim) } // doorway, fascia carries over it
        else if (ok && p >= 1) {
          vox(0, VT.CONC, shade(trim, .8)); vox(1, VT.GLASS, L.lit); vox(2, VT.GLASS, L.lit);
          deco('ws', 1, trim, { p: [x + .5, 2, z + .5], keys: [[x, 1, z], [x, 2, z]] });
          if (L.boarded) deco('board', 1, 0xffffff, { p: [x + .5, 2, z + .5], keys: [[x, 1, z], [x, 2, z]], flip: h3(x, 1, z) < .5 });
          if (L.awn) deco('awn', 2, L.awn);
          band(3);
          if (p === 2 && str(2) && str(3)) deco('sign', 3, L.ink, { p: [x + .5 + tx, 3.5, z + .5 + tz], keys: [0, 1, 2, 3].map(k => [x + tx * (k - 1), 3, z + tz * (k - 1)]), si: L.sign });
        } else { vox(0, VT.CONC, BASE); vox(1, st.wallT, tint); vox(2, st.wallT, tint); band(3); if (p === 0 && str(0)) deco('pil', 0, trim, { p: [x + .5, 2, z + .5], keys: [[x, 0, z], [x, 1, z], [x, 2, z], [x, 3, z]] }) }
      } else {
        const door = ok && p >= 4 && (front || li % 2 === 0), win = ok && (p === 1 || p === 3);
        if (door && p === 4) doorway(trim);
        if (!door) { vox(0, VT.CONC, BASE); if (win) window1(1, L, front); else { vox(1, st.wallT, tint); vox(2, st.wallT, tint) } }
        vox(3, st.wallT, shade(tint, .9));
      }
      // upper storeys
      for (let y = 4; y < H; y++) { const s = y % 4;
        if (ok && (s === 1 || s === 2) && (front ? p % 2 === 1 : p % 3 === 1) && y - s + 2 <= H - 2) { if (s === 1) window1(y, L, front); continue }
        vox(y, st.wallT, s === 3 ? shade(tint, .9) : tint) }
      for (let y = H; y <= top; y++) vox(y, st.wallT, tint);
      function window1(y, L, fr) { // 1 wide, 2 tall sash window with stone head and sill
        const r = h3(x, y, z), keys = [[x, y, z], [x, y + 1, z]], P = [x + .5, y + 1, z + .5];
        if (r < .07) { deco(L.head, y, trim, { p: P, keys: [[x, y - 1, z], [x, y + 2, z]] }); return } // smashed out
        const lit = r > .955 ? (r > .993 ? pk(NEONS, h3(x, z, y)) : pk(LITS, h3(x, z, y))) : 0;
        vox(y, VT.GLASS, lit); vox(y + 1, VT.GLASS, lit); deco(L.head, y, trim, { p: P, keys });
        if (!lit && r < (fr ? .22 : .14)) deco('board', y, 0xffffff, { p: P, keys, flip: r < .12 });
      }
    } else { // loft / modern: 4 m structural bays, a 3 m window between piers
      const loft = st.type === 'loft', p = ((rel % 4) + 4) % 4, bi = Math.floor(rel / 4), kind = loft ? 'wl' : 'wm';
      let bay = true; for (let k = -p; k <= 4 - p && bay; k++) bay = str(k);
      front = isFront(x - tx * p, z - tz * p, nb);
      const bx = x - tx * p, bz = z - tz * p; // pier cell of this bay
      const state = y => { const r = h3(bx + di * 131, y, bz); return r < (loft ? .05 : .03) ? 1 : r > (loft ? .96 : .94) ? (r > .992 ? pk(NEONS, r * 97 % 1) : pk(LITS, r * 53 % 1)) : (loft && r < .16 ? 2 : 0) };
      const big = (y, rows) => { // called from the first glass cell of a bay (p===1)
        const keys = [], S = state(y), cy = y + rows / 2, P = [x + tx + .5, cy, z + tz + .5], sy = rows / 3;
        for (let k = 0; k < 3; k++) for (let j = 0; j < rows; j++) keys.push([x + tx * k, y + j, z + tz * k]);
        if (S === 1) { deco(kind, y, trim, { p: P, sy, keys: [0, 1, 2].map(k => [x + tx * k, y - 1, z + tz * k]) }); return }
        const lit = S > 2 ? S : 0; for (const q of keys) cells.push([q[0], q[1], q[2], VT.GLASS, lit, b]);
        deco(kind, y, loft ? pk([0x1c1e22, 0x2a2f2a, 0x3a2620], h3(st.seed, 5, 5)) : trim, { p: P, sy, keys });
        if (S === 2) deco('board', y, 0xffffff, { p: P, sx: 3, sy: rows / 2, keys, flip: h3(x, y, z) < .5 });
      };
      const door = bay && bi % 3 === 1;
      if (bay && p >= 1) {
        if (door) { if (p === 1) doorway(trim); if (p === 3) for (let y = 0; y < 3; y++) vox(y, y ? st.wallT : VT.CONC, y ? tint : BASE) }
        else { vox(0, VT.CONC, BASE); if (p === 1) big(1, 2) }
      } else for (let y = 0; y < 3; y++) vox(y, y ? st.wallT : VT.CONC, y ? tint : BASE);
      vox(3, loft ? st.wallT : VT.CONC, loft ? shade(tint, .9) : shade(tint, .8));
      for (let y = 4; y < H; y++) { const s = y % 4;
        if (bay && p >= 1 && s >= 1 && y - s + 3 <= H - 2) { if (p === 1 && s === 1) big(y, 3); continue }
        vox(y, st.wallT, s === 0 && !loft ? shade(tint, .82) : tint) }
      vox(H, st.wallT, tint);
    }
    // roofline: bracketed cornice on street fronts of brick buildings, plain snow-capped coping elsewhere
    dirs.forEach((d, i) => {
      const fr = i === 0 ? front : (st.type !== 'modern' && isFront(x, z, d)), rich = fr && st.type !== 'modern' && !party;
      const k = rich ? 'corn' : 'cope', col = rich ? (st.type === 'loft' ? shade(STONE, .8) : (lum(trim) > .45 ? trim : STONE)) : (st.type === 'modern' ? 0x34363c : 0x6e6a64);
      if (occ.has(ik(x + d[0], z + d[1]))) return;
      D.push({ k, x, y: top, z, nx: d[0], nz: d[1], c: col });
      if (i === 0 && rich && h3(x, top, z) < .16) D.push({ k: 'ice', x, y: top, z, nx: d[0], nz: d[1], c: 0xffffff, sy: .6 + h3(z, top, x) * 1.3 });
      if (i === 0) for (let j = 1; j < dirs.length; j++) { const e = dirs[j]; if (e[0] * d[0] + e[1] * d[1] !== 0) continue; const w = rich ? .56 : .12; // fill the outside corner
        D.push({ k, x, y: top, z, nx: d[0], nz: d[1], c: col, sx: w, p: [x + .5 + e[0] * (.5 + w / 2), top + .5, z + .5 + e[1] * (.5 + w / 2)] }) }
    });
  }

  // ---------------------------------------------------------------- decor geometry
  // every part carries a colour and aK: 0 = fixed colour, 1 = instance colour (paint / trim), 2 = snow
  function part(g, col, k) { const n = g.attributes.position.count, c = new Float32Array(n * 3), a = new Float32Array(n); COL.set(col); for (let i = 0; i < n; i++) { c[i * 3] = COL.r; c[i * 3 + 1] = COL.g; c[i * 3 + 2] = COL.b; a[i] = k } g.setAttribute('color', new T.BufferAttribute(c, 3)); g.setAttribute('aK', new T.BufferAttribute(a, 1)); return g }
  // box on the facade: w × h, projecting from z0 to z0+proj, centred at x,y (voxel-face space: wall face at z=.5)
  function F(w, h, proj, x, y, col, k, z0, rz) { const g = new T.BoxGeometry(w, h, proj); if (rz) g.rotateZ(rz); g.translate(x, y, (z0 === undefined ? .5 : z0) + proj / 2); return part(g.toNonIndexed(), col, k) }
  const merge = a => T.BufferGeometryUtils.mergeBufferGeometries(a);
  const WOOD = [0x6b5236, 0x57422c, 0x7a6040, 0x4c3a28];
  function geos() {
    const ST = STONE, G = {};
    const sash = () => [F(.07, 2, .06, -.465, 0, 0, 1), F(.07, 2, .06, .465, 0, 0, 1), F(1, .07, .06, 0, .965, 0, 1), F(1, .09, .06, 0, -.955, 0, 1), F(.9, .06, .07, 0, 0, 0, 1), F(.035, 1.9, .045, 0, 0, 0, 1),
      F(1.22, .1, .2, 0, -1.05, ST, 0), F(1.12, .07, .15, 0, -.965, 0, 2, .52)];
    // flat stone head with keystone and drip cap
    G.wv = merge(sash().concat([F(1.24, .3, .08, 0, 1.15, ST, 0), F(.2, .36, .13, 0, 1.16, ST, 0), F(1.36, .06, .15, 0, 1.33, ST, 0), F(1.3, .05, .12, 0, 1.385, 0, 2)]));
    // segmental brick-arch head: stone voussoirs fanned over the opening
    const arch = []; for (let i = -3; i <= 3; i++) { const t = i * .2, key = i === 0; arch.push(F(key ? .24 : .3, key ? .38 : .28, key ? .13 : .08, Math.sin(t) * 1.45 * .98, 1.02 + (Math.cos(t) - Math.cos(.6)) * 1.45 + .14 + (key ? .03 : 0), ST, 0, .5, -t)) }
    G.wa = merge(sash().concat(arch, [F(1.06, .1, .05, 0, 1.03, 0, 1)]));
    // warehouse window 3 × 3 m: steel sash, many small panes, stone sill and lintel
    const wl = [F(.07, 3, .06, -1.465, 0, 0, 1), F(.07, 3, .06, 1.465, 0, 0, 1), F(3, .07, .06, 0, 1.465, 0, 1), F(3, .08, .06, 0, -1.46, 0, 1)];
    for (let i = -2; i <= 2; i++) wl.push(F(i ? .03 : .05, 2.9, i ? .04 : .055, i * .5, 0, 0, 1));
    for (let j = -2; j <= 2; j++) wl.push(F(2.9, j ? .03 : .05, j ? .04 : .055, 0, j * .5, 0, 1));
    wl.push(F(3.24, .14, .2, 0, -1.57, ST, 0), F(3.14, .07, .15, 0, -1.47, 0, 2, .52), F(3.3, .34, .07, 0, 1.67, ST, 0));
    G.wl = merge(wl);
    // curtain-wall bay: aluminium frame, two fins, one transom
    G.wm = merge([F(.06, 3, .05, -1.47, 0, 0, 1), F(.06, 3, .05, 1.47, 0, 0, 1), F(3, .06, .05, 0, 1.47, 0, 1), F(3, .06, .05, 0, -1.47, 0, 1), F(.07, 3, .12, -.5, 0, 0, 1), F(.07, 3, .12, .5, 0, 0, 1), F(2.9, .05, .06, 0, -.55, 0, 1)]);
    // shopfront pane 1 × 2 m: slim mullions, transom light, bottom rail on the stall riser
    G.ws = merge([F(.045, 2, .06, -.4775, 0, 0, 1), F(.045, 2, .06, .4775, 0, 0, 1), F(1, .06, .06, 0, .97, 0, 1), F(1, .1, .08, 0, -.95, 0, 1), F(1, .05, .07, 0, .42, 0, 1), F(1.02, .06, .12, 0, -1.03, 0, 1), F(1, .04, .08, 0, -.985, 0, 2, .53)]);
    // signage fascia over the shop: board, bead, small cornice with a snow line
    G.band = merge([F(1, .74, .05, 0, -.02, 0, 1), F(1, .06, .09, 0, -.42, 0, 1), F(1, .09, .16, 0, .39, 0, 1), F(1, .06, .24, 0, .465, 0, 1), F(1, .07, .2, 0, .53, 0, 2, .52)]);
    // pilaster between shops (spans 4 voxels, centred at y=2)
    G.pil = merge([F(.56, 3.25, .09, 0, -.05, 0, 1), F(.68, .42, .14, 0, -1.79, ST, 0), F(.4, 2.2, .12, 0, .1, 0, 1), F(.66, .12, .15, 0, 1.52, 0, 1), F(.5, .34, .2, 0, 1.75, 0, 1), F(.7, .09, .26, 0, 1.95, 0, 1)]);
    // door frame for a 2 × 3 m opening (hung from the lintel row): jambs, head, transom panel set back in the reveal, snow on the step
    G.door = merge([F(.1, 3, .14, -.95, -2, 0, 1, .4), F(.1, 3, .14, .95, -2, 0, 1, .4), F(2, .1, .16, 0, -.55, 0, 1, .4), F(1.8, .46, .05, 0, -.83, 0, 1, .38), F(1.8, .05, .09, 0, -1.08, 0, 1, .38), F(.04, .46, .07, 0, -.83, 0, 1, .39), F(1.84, .07, .55, 0, -3.47, 0, 2, .02)]);
    // roof cornice per metre: frieze, two brackets, corona, cap, snow
    G.corn = merge([F(1, .5, .06, 0, -.22, 0, 1), F(1, .07, .1, 0, -.44, 0, 1), F(.15, .3, .24, -.25, .13, 0, 1), F(.15, .3, .24, .25, .13, 0, 1), F(.15, .12, .14, -.25, -.06, 0, 1), F(.15, .12, .14, .25, -.06, 0, 1), F(1, .13, .46, 0, .345, 0, 1), F(1, .07, .54, 0, .445, 0, 1), F(1, .1, .5, 0, .53, 0, 2, .5)]);
    G.cope = merge([F(1, .09, .62, 0, .5, 0, 1, -.05), F(1, .08, .56, 0, .585, 0, 2, -.02)]);
    // canvas awning, sagging under snow
    const aw = new T.BoxGeometry(1.02, .05, 1.3); aw.rotateX(.42); aw.translate(0, .62, 1.05); const va = new T.BoxGeometry(1.02, .22, .03); va.translate(0, .22, 1.62);
    G.awn = merge([part(aw.toNonIndexed(), 0, 1), part(va.toNonIndexed(), 0, 1)]);
    // boards nailed over a 1 × 2 m opening
    const bd = (y, h, rz, i) => F(1.08, h, .035, 0, y, WOOD[i], 0, .57 + i * .012, rz);
    G.board = merge([bd(-.68, .3, .03, 0), bd(-.3, .26, -.05, 1), bd(.12, .3, .02, 2), bd(.55, .28, .06, 3), bd(.86, .22, -.02, 0), F(1.9, .2, .035, 0, 0, WOOD[1], 0, .62, 1.02)]);
    // icicles under the cornice cap (hang point at y=0)
    const ic = []; [[-.4, .3], [-.27, .55], [-.12, .22], [.02, .7], [.16, .38], [.3, .5], [.42, .2]].forEach(([px, len], i) => { const g = new T.ConeGeometry(.022 + len * .025, len, 5, 1, true); g.rotateX(Math.PI); g.translate(px, -len / 2, 1.0 + (i % 3) * .012); ic.push(g.toNonIndexed()) });
    G.ice = merge(ic);
    return G;
  }
  // decor material: paint/stone/snow from vertex data, snow settles on every upward face, light grime
  function decoMat() {
    const m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: .82, metalness: 0, envMapIntensity: .25, vertexColors: true });
    m.onBeforeCompile = s => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aK;varying vec3 vDP;varying float vSn;varying float vNy;')
        .replace('#include <color_vertex>', '#ifdef USE_INSTANCING_COLOR\nvColor=(aK>.5&&aK<1.5)?instanceColor:color;\n#else\nvColor=color;\n#endif\nvSn=step(1.5,aK);vNy=normal.y;')
        .replace('#include <fog_vertex>', '#include <fog_vertex>\nvec4 dq=vec4(transformed,1.);\n#ifdef USE_INSTANCING\ndq=instanceMatrix*dq;\n#endif\nvDP=(modelMatrix*dq).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vDP;varying float vSn;varying float vNy;\n' + NOISE)
        .replace('#include <color_fragment>', `#include <color_fragment>
        float dgr=an(vec2((vDP.x+vDP.z)*3.1,vDP.y*.7));diffuseColor.rgb*=.72+.4*dgr;
        float dsn=max(vSn,smoothstep(.45,.8,vNy+(an(vDP.xz*5.)-.5)*.35));
        diffuseColor.rgb=mix(diffuseColor.rgb,${SNOW},dsn);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(roughness,.62,dsn);');
    };
    m.customProgramCacheKey = () => 'archDeco';
    return m;
  }

  // ---------------------------------------------------------------- painted shop signs (one atlas, one instanced mesh)
  const SIGNS = ['FABRIC & TRIM', 'DUMPLING HOUSE', 'ARMY SURPLUS', 'ROTATE THIS · VINYL', 'PAWN · GOLD · LOANS', 'SPADINA PHARMACY', 'KING TEXTILES', 'ACTIVE HARDWARE', 'BARBER', 'USED BOOKS', 'TATTOO', 'QUEEN CONVENIENCE', 'COIN LAUNDRY', 'CAMERA REPAIR', 'NOODLE BAR 麵', 'BUTTONS & LACE', 'STEVE’S MUSIC', 'THE BLACK BULL', 'BANH MI 3 FOR $5', 'FUR · LEATHER · SUEDE', 'CHEAP EATS', 'HERBAL · 藥', 'TAILOR · ALTERATIONS', 'RIVOLI', 'CYCLE WORKS', 'DRY GOODS', 'BEAD EMPORIUM', 'HOT POT 火鍋', 'ZIPPERS', 'ELECTRONICS · REPAIR', 'GALLERY', 'FOR LEASE'];
  const SROWS = 16, SCOLS = 2;
  function signAtlas() {
    const W = 1024, Hh = 1024, cw = W / SCOLS, ch = Hh / SROWS, cv = document.createElement('canvas'); cv.width = W; cv.height = Hh; const g = cv.getContext('2d');
    const fonts = ['bold 44px Georgia, "Times New Roman", serif', '900 42px "Arial Narrow", "Helvetica Neue", Arial, sans-serif', 'bold 40px "Trebuchet MS", Verdana, sans-serif', 'italic bold 44px Georgia, serif'];
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
    SIGNS.forEach((t, i) => { const cx = (i % SCOLS) * cw + cw / 2, cy = Math.floor(i / SCOLS) * ch + ch / 2; g.font = fonts[i % fonts.length];
      const tw = g.measureText(t).width, sc = Math.min(1, (cw - 36) / tw); g.save(); g.translate(cx, cy + 2); g.scale(sc, 1); g.fillText(t, 0, 0); g.restore() });
    // weathering: paint flaked off in specks and a few long scrapes
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 2600; i++) { g.globalAlpha = .5 + h3(i, 1, 2) * .5; const s = 1 + h3(i, 3, 4) * 4; g.fillRect(h3(i, 5, 6) * W, h3(i, 7, 8) * Hh, s * (1 + h3(i, 9, 1) * 3), s) }
    for (let i = 0; i < 70; i++) { g.globalAlpha = .7; g.fillRect(h3(i, 11, 6) * W, h3(i, 17, 8) * Hh, 30 + h3(i, 2, 2) * 90, 1.5 + h3(i, 4, 4) * 3) }
    const tx = new T.CanvasTexture(cv); tx.anisotropy = 8; return tx;
  }
  function signMat() {
    const m = new T.MeshStandardMaterial({ map: signAtlas(), alphaTest: .4, roughness: .9, metalness: 0, envMapIntensity: .1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
    m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aUV;').replace('#include <uv_vertex>', `#include <uv_vertex>\nvUv=uv*vec2(${(1 / SCOLS).toFixed(4)},${(1 / SROWS).toFixed(5)})+aUV;`) };
    m.customProgramCacheKey = () => 'archSign';
    return m;
  }

  // ---------------------------------------------------------------- instancing (replaces the old buildDecor)
  function buildDecor() {
    const { DECOS, DECO, VOX, key, scene } = E, has = q => VOX.has(key(q[0], q[1], q[2]));
    const G = geos(), dm = decoMat(), q = new T.Quaternion(), UP = new T.Vector3(0, 1, 0), P = new T.Vector3(), S = new T.Vector3(), M = new T.Matrix4();
    const mats = { ice: new T.MeshStandardMaterial({ color: 0xbfd6ee, roughness: .12, metalness: 0, envMapIntensity: 1.3, transparent: true, opacity: .82 }) };
    G.sign = new T.PlaneGeometry(4, .5); G.sign.translate(0, 0, .56); mats.sign = signMat();
    const by = {}; let n = 0, tris = 0;
    for (const d of DECOS) { const keys = (d.keys || [[d.x, d.y, d.z]]).filter(has); if (!keys.length) continue;
      if (VOX.has(key(d.x + d.nx, d.y, d.z + d.nz))) continue; // faces another building
      d.keys = keys; (by[d.k] || (by[d.k] = [])).push(d) }
    for (const k in by) { const list = by[k], geo = G[k]; if (!geo) continue;
      const im = new T.InstancedMesh(geo, mats[k] || dm, list.length); im.instanceColor = new T.InstancedBufferAttribute(new Float32Array(list.length * 3), 3);
      im.castShadow = k === 'corn' || k === 'awn'; im.receiveShadow = k !== 'ice'; im.frustumCulled = false; im.matrixAutoUpdate = false;
      const uv = k === 'sign' ? new Float32Array(list.length * 2) : null;
      list.forEach((d, i) => { q.setFromAxisAngle(UP, Math.atan2(d.nx, d.nz)); if (d.p) P.set(d.p[0], d.p[1], d.p[2]); else P.set(d.x + .5, d.y + .5, d.z + .5);
        if (k === 'ice') P.y = d.y + .9;
        S.set((d.sx || 1) * (d.flip ? -1 : 1), (d.sy || 1) * (d.flip ? -1 : 1), 1); // flip = half turn in the wall plane
        im.setMatrixAt(i, M.compose(P, q, S)); im.setColorAt(i, COL.set(d.c));
        if (uv) { uv[i * 2] = (d.si % SCOLS) / SCOLS; uv[i * 2 + 1] = 1 - (Math.floor(d.si / SCOLS) + 1) / SROWS }
        for (const kk of d.keys) { const K = key(kk[0], kk[1], kk[2]); let a = DECO.get(K); if (!a) DECO.set(K, a = []); a.push([im, i]) } });
      if (uv) geo.setAttribute('aUV', new T.InstancedBufferAttribute(uv, 2));
      scene.add(im); n += list.length; tris += list.length * geo.attributes.position.count / 3;
    }
    DECOS.length = 0;
    console.log('arch decor', n, 'instances', Math.round(tris), 'tris', Object.keys(by).map(k => k + ':' + by[k].length).join(' '));
  }

  // ---------------------------------------------------------------- voxel wall + glass shading
  // adds weathering to a triMat wall material: rain streaks, blotchy tone, road-salt bloom at the base
  function wallify(m) {
    const prev = m.onBeforeCompile, pk0 = m.customProgramCacheKey;
    m.onBeforeCompile = (s, r) => { prev.call(m, s, r);
      s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      if(abs(vWN.y)<.5){float wal=abs(vWN.x)>abs(vWN.z)?vWP.z:vWP.x;
       float wst=smoothstep(.52,.82,tn(vec2(wal*2.3,vWP.y*.07+7.)))*(.35+.65*tn(vec2(wal*11.,vWP.y*.5)));
       diffuseColor.rgb*=(1.-.45*wst)*(.78+.44*tn(vec2(wal*.31,vWP.y*.43)));
       float wsa=smoothstep(1.5,.05,vWP.y)*(.35+.65*tn(vec2(wal*1.3,vWP.y*2.2)));
       diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.42,.45,.52),wsa*.5);}`) };
    m.customProgramCacheKey = () => (pk0 ? pk0.call(m) : '') + 'archWall';
    return m;
  }
  // window glass: dark reflective panes with frost creeping up from each sash; vertex colour = interior light
  function glassMat() {
    const m = new T.MeshStandardMaterial({ color: 0x0b0e16, roughness: .07, metalness: .9, envMapIntensity: .38 });
    m.onBeforeCompile = s => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGP;varying vec3 vGN;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvGP=(modelMatrix*vec4(transformed,1.)).xyz;vGN=normal;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGP;varying vec3 vGN;\n' + NOISE)
        .replace('#include <color_fragment>', `vec2 gp=vec2(abs(vGN.x)>.5?vGP.z:vGP.x,vGP.y);vec2 gf=fract(gp);float gid=ah(floor(gp)+floor(vGP.xz*.25));
        float gfr=abs(vGN.y)>.5?0.:smoothstep(.32,.0,gf.y+(an(gp*7.)-.5)*.4-gid*.12)*.7;
        gfr=max(gfr,smoothstep(.8,1.,an(gp*2.3+gid*9.))*.3);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.06,.07,.1),gfr);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(roughness+.1*an(gp*3.7),.95,gfr);')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=metalness*(1.-gfr);')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        #ifdef USE_COLOR
        float gl=(.5+.5*smoothstep(-.2,1.,gf.y))*(.8+.2*an(gp*2.1+gid*5.));
        gl*=mix(1.,.72+.28*sin(gp.x*38.+gid*6.),step(gid,.45));
        gl*=mix(1.,.45+.55*step(.5,fract(gp.y*11.)),step(.8,gid));
        totalEmissiveRadiance=vColor*gl*(.5+.2*gfr);
        #endif`)
        .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb=(gl_FragColor.rgb-totalEmissiveRadiance)*mix(1.,.14,gfr)+totalEmissiveRadiance;\n#include <tonemapping_fragment>');
    };
    m.customProgramCacheKey = () => 'archGlass';
    return m;
  }

  // ---------------------------------------------------------------- facade shader for non-voxel buildings and the skyline
  // kind: 'facade' | 'glass' (skyline GLB) | 'near' (extruded OSM buildings just outside the voxel radius; needs color + bh attributes)
  // windows are analytically filtered: edges use fwidth, and the whole pattern fades to its average once a cell is only a few pixels
  const FGL = `varying vec3 vWP;varying vec3 vWN;
  float fh(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453);}
  float fbox(vec2 uv,vec2 lo,vec2 hi,out float k){vec2 f=fract(uv),w=max(fwidth(uv),vec2(1e-5));k=smoothstep(.12,.4,max(w.x,w.y));
   vec2 a=smoothstep(lo-w,lo+w,f)*(1.-smoothstep(hi-w,hi+w,f));return mix(a.x*a.y,(hi.x-lo.x)*(hi.y-lo.y),k);}`;
  function facadeMat(kind) {
    const near = kind === 'near', glass = kind === 'glass';
    const m = new T.MeshStandardMaterial({ color: near ? 0xffffff : glass ? 0x10141c : 0x1c1e25, roughness: glass ? .15 : .88, metalness: glass ? .8 : 0, envMapIntensity: glass ? 1 : .2, vertexColors: near });
    m.extensions = { derivatives: true };
    m.onBeforeCompile = s => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;varying vec3 vWN;' + (near ? 'attribute vec2 bh;varying vec2 vBh;' : ''))
        .replace('#include <fog_vertex>', '#include <fog_vertex>\nvWP=(modelMatrix*vec4(transformed,1.)).xyz;vWN=normalize(mat3(modelMatrix)*objectNormal);' + (near ? 'vBh=bh;' : ''));
      const fs = s.fragmentShader.replace('#include <common>', '#include <common>\n' + FGL + (near ? 'varying vec2 vBh;vec3 fEm;' : ''));
      if (!near) s.fragmentShader = fs.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      if(abs(vWN.y)<.35&&vWP.y>4.){float al=abs(vWN.x)>abs(vWN.z)?vWP.z:vWP.x;vec2 uv=vec2(al/2.4,vWP.y/3.5);vec2 cell=floor(uv);float k;
       float win=fbox(uv,vec2(.18,.22),vec2(.82,.78),k);
       float r=fh(cell+floor(vWP.xz/40.));float thr=${glass ? '.965' : '.95'};float lit=mix(step(thr,r),1.-thr,k);
       vec3 wc=mix(vec3(1.,.62,.32),vec3(.55,.7,1.),mix(step(.985,r),.3,k));
       float fd=clamp(1.-length(vWP.xz-cameraPosition.xz)/1400.,.25,1.);totalEmissiveRadiance+=win*lit*wc*1.1*fd;
       diffuseColor.rgb*=1.-win*.35;}`);
      else s.fragmentShader = fs.replace('#include <color_fragment>', `#include <color_fragment>
      fEm=vec3(0.);
      if(vWN.y>.5)diffuseColor.rgb=${SNOW}*.9;
      else if(abs(vWN.y)<.35){float al=abs(vWN.x)>abs(vWN.z)?vWP.z:vWP.x;float H=floor(vBh.x+.5),sd=floor(vBh.y+.5),y=vWP.y;float k;
       float lotc=floor(al/6.);float lh=fh(vec2(lotc,sd));vec3 wall=diffuseColor.rgb*(.7+.6*lh)*(.85+.3*fh(floor(vec2(al*.7,y*.5))+sd));
       vec3 trim=mix(vec3(.5,.48,.43),vec3(.05,.055,.07),step(.5,fh(vec2(lotc,sd+3.))));
       vec3 col=wall;
       if(y<H-1.&&y>4.){vec2 uv=vec2(al*.5,y*.25);vec2 cell=floor(uv);float w=fbox(uv,vec2(.25,.25),vec2(.75,.75),k);float r=fh(cell+sd);
        float lit=mix(step(.965,r),.035,k),brd=mix(step(r,.16),.16,k);
        vec3 pane=mix(vec3(.02,.025,.04),vec3(.16,.115,.07),brd);col=mix(wall,pane,w);
        col=mix(col,vec3(.3,.29,.27),fbox(uv,vec2(.2,.78),vec2(.8,.84),k)*(1.-k)); // stone heads
        fEm=w*lit*mix(vec3(1.,.62,.32),vec3(.55,.7,1.),step(.985,r))*.9;}
       else if(y<=4.){float aw=max(fwidth(y),1e-4);float bandm=smoothstep(3.-aw,3.+aw,y);vec2 uv=vec2(al/6.,y*.25);
        float w=fbox(uv,vec2(.1,.22),vec2(.72,.74),k);float sl=mix(step(.8,lh),.2,k);
        col=mix(wall*.7,vec3(.02,.025,.04),w);fEm=w*sl*mix(vec3(1.,.72,.45),vec3(.6,.85,1.),step(.93,lh))*.3*(.5+.5*fract(y*.5));
        col=mix(col,trim,bandm);}
       else{col=mix(vec3(.3,.29,.27),${SNOW},smoothstep(H-.35,H-.1,y));}
       float aw2=max(fwidth(y),1e-4);col*=1.-.5*smoothstep(H-1.25-aw2,H-1.,y)*(1.-smoothstep(H-1.,H-1.+aw2,y)); // shadow under the cornice
       diffuseColor.rgb=col;}`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=fEm;');
    };
    m.customProgramCacheKey = () => 'archFacade' + kind;
    return m;
  }
  // per-vertex data for the 'near' facade: building tint and (height, seed)
  function outerAttrs(g, bd, H) {
    const n = g.attributes.position.count, c = new Float32Array(n * 3), bh = new Float32Array(n * 2), p0 = bd.pts[0], sd = h3(Math.round(p0[0]), Math.round(p0[1]), 5), mat = bd.mat || '';
    const given = cssHex(bd.colour);
    if (given != null) COL.set(given).multiplyScalar(.5);
    else if (mat === 'concrete' || mat === 'glass' || mat === 'stone' || H > 22) COL.setRGB(.2, .2, .22).multiplyScalar(.7 + sd * .6);
    else { const t = pk(BRICKS, sd); COL.set(t); COL.setRGB(COL.r * .2, COL.g * .1, COL.b * .078) }
    for (let i = 0; i < n; i++) { c[i * 3] = COL.r; c[i * 3 + 1] = COL.g; c[i * 3 + 2] = COL.b; bh[i * 2] = H; bh[i * 2 + 1] = Math.floor(sd * 100) }
    g.setAttribute('color', new T.BufferAttribute(c, 3)); g.setAttribute('bh', new T.BufferAttribute(bh, 2)); return g;
  }

  return { init, style, column, buildDecor, wallify, glassMat, facadeMat, outerAttrs };
})();
