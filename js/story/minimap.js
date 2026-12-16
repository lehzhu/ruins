// Camcorder minimap: a north-up floor plan that develops only where the
// viewer has had line of sight. Built from each level's floor(x, z), so it
// always matches the walkable geometry. One cell is half a metre.
import { maps } from './map.js';
import { colors } from './render.js';
import { biteHold, biteFade } from './sim.js';

const CELL = 0.5, X0 = -40, Z0 = -8, GW = 224, GH = 84;   // world grid, covers every level
const VW = 72, VH = 52;                                  // view window in cells (36 × 26 m)
const SIGHT = 11;                                        // metres the reveal reaches
const RAYS = 120;
const PAPER = [247, 243, 223], PHOSPHOR = [121, 255, 116];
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
  // Keep the dithered floor at its original resolution. Draw small moving
  // symbols at higher resolution so the arrow retains its point at any yaw.
  const scale = 3, floor = document.createElement('canvas');
  floor.width = VW; floor.height = VH;
  const tiles = floor.getContext('2d');
  canvas.width = VW * scale; canvas.height = VH * scale;
  const g = canvas.getContext('2d');
  g.scale(scale, scale);
  g.imageSmoothingEnabled = false;
  const img = tiles.createImageData(VW, VH);
  let frame = 0, lastText = '';
  return function update(s, viewer, heading = viewer.yaw) {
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
    tiles.putImageData(img, 0, 0);
    g.clearRect(0, 0, VW, VH);
    g.drawImage(floor, 0, 0, VW, VH);
    drawMarkers(g, s, viewer, heading);
    const text = maps[s.map].name + '  ·  ' + Math.min(100, Math.round(level.found / level.walkable * 100)) + '% mapped';
    if (text !== lastText) { label.textContent = text; lastText = text; }
  };
}

function drawMarkers(g, state, viewer, heading) {
  g.save();
  g.translate(VW / 2 + .5, VH / 2 + .5);
  g.strokeStyle = '#100f12';
  g.lineWidth = 1.4;
  g.lineJoin = 'round';
  g.fillStyle = '#ff3027';
  for (const bite of state.bites ?? []) {
    const age = state.time - bite.time;
    g.globalAlpha = Math.max(0, Math.min(1, (biteHold + biteFade - age) / biteFade));
    const dx = (bite.x - viewer.x) / CELL, dz = (bite.z - viewer.z) / CELL;
    // Only displace close markers. Preserve their bearing and leave the
    // arrow fully visible even when the bite comes from straight ahead.
    const distance = Math.hypot(dx, dz);
    const offset = distance ? Math.max(1, 7.5 / distance) : 1;
    g.beginPath();
    g.arc(dx * offset, distance ? dz * offset : -7.5, 1.6, 0, Math.PI * 2);
    g.stroke();
    g.fill();
  }
  g.globalAlpha = 1;
  // A downed teammate leaves a cross in their jacket colour where they
  // fell, with the seconds until they return. Far ones pin to the frame.
  g.font = 'bold 5px monospace';
  g.textBaseline = 'middle';
  for (const p of state.players) {
    if (p === viewer || p.hp || !p.respawn) continue;
    const x = Math.max(-VW / 2 + 3, Math.min(VW / 2 - 11, (p.x - viewer.x) / CELL));
    const y = Math.max(-VH / 2 + 4, Math.min(VH / 2 - 4, (p.z - viewer.z) / CELL));
    g.strokeStyle = '#100f12';
    g.lineWidth = 2.4;
    for (const colour of ['#100f12', '#' + colors[p.id].toString(16).padStart(6, '0')]) {
      g.strokeStyle = g.fillStyle = colour;
      g.beginPath();
      g.moveTo(x - 2, y - 2); g.lineTo(x + 2, y + 2);
      g.moveTo(x + 2, y - 2); g.lineTo(x - 2, y + 2);
      g.stroke();
      g.lineWidth = 1.1;
    }
    const text = Math.ceil(p.respawn) + 's';
    g.strokeStyle = '#100f12';
    g.lineWidth = 1.6;
    g.strokeText(text, x + 3.5, y + .5);
    g.fillStyle = '#fff9df';
    g.fillText(text, x + 3.5, y + .5);
  }
  g.strokeStyle = '#100f12';
  g.lineWidth = 1.4;
  g.fillStyle = '#ff3027';
  // Forward is (-sin(yaw), -cos(yaw)) on the north-up map.
  g.rotate(-heading);
  g.beginPath();
  g.moveTo(0, -4.5);
  g.lineTo(2.25, 2.5);
  g.lineTo(-2.25, 2.5);
  g.closePath();
  g.stroke();
  g.fillStyle = '#fff9df';
  g.fill();
  g.restore();
}
