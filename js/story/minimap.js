// Camcorder minimap: a north-up floor plan that develops only where the
// viewer has had line of sight. Built from each level's floor(x, z), so it
// always matches the walkable geometry. One pixel is half a metre.
import { maps } from './map.js';
import { colors } from './render.js';

const CELL = 0.5, X0 = -40, Z0 = -8, GW = 224, GH = 84;   // world grid, covers every level
const VW = 72, VH = 52;                                  // view window in cells (36 × 26 m)
const SIGHT = 11;                                        // metres the reveal reaches
const RAYS = 120;
const PAPER = [247, 243, 223], PHOSPHOR = [121, 255, 116], RED = [255, 73, 61];
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + .5) / 16);
const team = colors.map(c => [c >> 16 & 255, c >> 8 & 255, c & 255]);

const levels = maps.map(m => {
  const height = new Float32Array(GW * GH).fill(NaN);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const h = m.floor(X0 + (i + .5) * CELL, Z0 + (j + .5) * CELL);
    if (h != null) height[j * GW + i] = h;
  }
  const edge = new Uint8Array(GW * GH);
  let walkable = 0;
  for (let j = 1; j < GH - 1; j++) for (let i = 1; i < GW - 1; i++) {
    const k = j * GW + i;
    if (Number.isNaN(height[k])) continue;
    walkable++;
    for (const n of [k - 1, k + 1, k - GW, k + GW]) {
      if (Number.isNaN(height[n]) || Math.abs(height[n] - height[k]) > 1.2) { edge[k] = 1; break; }
    }
  }
  return { height, edge, walkable, seen: new Float32Array(GW * GH).fill(-1), found: 0, stations: m.stations };
});

const cell = (x, z) => [Math.floor((x - X0) / CELL), Math.floor((z - Z0) / CELL)];

function reveal(level, x, z, now) {
  const [ci, cj] = cell(x, z);
  const { height, seen } = level;
  const steps = SIGHT / CELL * 2;
  for (let r = 0; r < RAYS; r++) {
    const a = r / RAYS * Math.PI * 2, dx = Math.cos(a) * .5, dz = Math.sin(a) * .5;
    let fi = ci + .5, fj = cj + .5, prev = height[cj * GW + ci];
    for (let s = 0; s < steps; s++) {
      const i = fi | 0, j = fj | 0;
      if (i < 0 || j < 0 || i >= GW || j >= GH) break;
      const k = j * GW + i, h = height[k];
      if (Number.isNaN(h) || (!Number.isNaN(prev) && Math.abs(h - prev) > 1.2)) break;   // wall or ledge
      if (seen[k] < 0) { seen[k] = now; level.found++; }
      prev = h; fi += dx; fj += dz;
    }
  }
}

export function createMinimap(canvas, label) {
  canvas.width = VW; canvas.height = VH;
  const g = canvas.getContext('2d');
  const img = g.createImageData(VW, VH);
  let frame = 0, lastText = '';
  return function update(s, viewer) {
    const level = levels[s.map], now = performance.now() / 1000;
    for (const p of s.players) if (p.hp) {
      if (p === viewer || frame % 4 === 0) reveal(level, p.x, p.z, now);   // teammates map for you too
    }
    frame++;
    const [pi, pj] = cell(viewer.x, viewer.z);
    const myH = viewer.y ?? level.height[pj * GW + pi];
    const oi = pi - (VW >> 1), oj = pj - (VH >> 1);
    const d = img.data;
    d.fill(0);
    for (let y = 0; y < VH; y++) for (let x = 0; x < VW; x++) {
      const i = oi + x, j = oj + y;
      if (i < 0 || j < 0 || i >= GW || j >= GH) continue;
      const k = j * GW + i, t = level.seen[k];
      if (t < 0) continue;
      const h = level.height[k], age = now - t, b = BAYER[(y & 3) * 4 + (x & 3)];
      const ramp = h % 1 !== 0 && h > 1 && h < 6;
      const other = Math.abs(h - myH) > 2.5;                    // the level you are not on sits back
      let c = PAPER, a = level.edge[k] ? 235 : ramp ? ((x + y) & 1 ? 120 : 40) : h >= 3 ? 78 : 52;
      if (other) a *= .45;
      if (age < .9) {                                            // freshly seen: develops in green, dithered
        if (b > age / .9) continue;
        if (age < .45) { c = PHOSPHOR; a = Math.max(a, 170); }
      }
      const o = (y * VW + x) * 4;
      d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = a;
    }
    const dot = (wx, wz, col, shape) => {
      const [i, j] = cell(wx, wz), cx = i - oi, cy = j - oj;
      for (const [u, v] of shape) {
        const x = cx + u, y = cy + v;
        if (x < 0 || y < 0 || x >= VW || y >= VH) continue;
        const o = (y * VW + x) * 4;
        d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255;
      }
    };
    const PLUS = [[0, -1], [-1, 0], [0, 0], [1, 0], [0, 1]];
    for (const st of level.stations) {
      const [i, j] = cell(st.x, st.z);
      if (level.seen[j * GW + i] >= 0) dot(st.x, st.z, PHOSPHOR, PLUS);
    }
    for (const p of s.players) if (p !== viewer && p.hp) dot(p.x, p.z, team[p.id], [[0, 0], [1, 0], [0, 1], [1, 1]]);
    // the viewer: a pixel arrow along the view direction (forward is -sin, -cos of yaw)
    const fx = -Math.sin(viewer.yaw), fz = -Math.cos(viewer.yaw), arrow = [];
    for (let v = -3; v <= 3; v++) for (let u = -3; u <= 3; u++) {
      const along = u * fx + v * fz, across = Math.abs(-u * fz + v * fx);
      if (along >= -1.6 && along <= 2.6 && across <= (2.6 - along) * .62) arrow.push([u, v]);
    }
    dot(viewer.x, viewer.z, RED, arrow);
    g.putImageData(img, 0, 0);
    const text = maps[s.map].name + '  ·  ' + Math.min(100, Math.round(level.found / level.walkable * 100)) + '% mapped';
    if (text !== lastText) { label.textContent = text; lastText = text; }
  };
}
