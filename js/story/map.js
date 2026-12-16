// Shared collision and station geometry in metres. Node hosts never need a
// renderer to resolve stairs, walkability, item locations or line of sight.
export const pillars = [[-15, -4], [3, -4], [-6, 0], [6, 0]];
export const planters = [[-20, 6.9], [10.5, 6.9]];

// Undersides of the fixtures in Station.hall, platform and concourse.
// Use the actual detonation height, including on the two stair runs.
export function burstClearance(map, {x,y,z}) {
  let ceiling = 8.72;
  if (z < 9) {
    ceiling = map.variant === 'path' ? 4.72 : map.variant === 'line2' ? 4.44 : 4.32;
  } else if (x >= map.geo.cx1) {
    ceiling = 11.93;
  }
  return Math.max(0, ceiling - y - 0.10);
}

// The hall connects to a mezzanine through a stairwell cut into its floor.
// Both stair runs use continuous slopes under the rendered treads. Chairs,
// tables and bins are loose props pushed aside by Station.update.
function floorFor({ lower, columns, obstacles, geo }) {
  const [left, front, right] = lower;
  const { sx0, sx1, mx0, mx1, mz1, gate, gz, booth, cz0, cz1, cx1 } = geo;
  return function floor(x, z) {
    if (z >= front && z < 8 && x >= left && x < right) {
      for (const [px, pz] of columns) {
        if (x >= px && x < px + 1 && z >= pz && z < pz + 1) return null;
      }
      for (const [x0, z0, x1, z1] of obstacles) {
        if (x >= x0 && x < x1 && z >= z0 && z < z1) return null;
      }
      return 1;
    }
    if (z >= 8 && z < 19 && x >= sx0 && x < sx1) return 1 + Math.max(0, z - 9) / 2;
    if (x >= mx0 && x < mx1 && z >= 9 && z < mz1) {
      if (z < 19 && x >= sx0 - 1 && x < sx1 + 1) return null;
      if (gate) {
        if (z >= gz && z < gz + 1 && (x < gate[0] || x >= gate[1])) return null;
        if (z >= gz - 1 && z < gz && x >= booth && x < booth + 3) return null;
      } else if (x >= mx1 - 5 && x < mx1 - 4 && z >= 21 && z < 22) return null;
      if (x < mx0 + 1 && z > 19.7 && z < 22.1) return null;
      return 6;
    }
    if (x >= mx1 && x < cx1 && z >= cz0 && z < cz1) return 6;
    if (x >= cx1 && x < cx1 + 10.4 && z >= cz0 + 1 && z < cz1 - 1) return 6 + Math.min(3, (x - cx1) / 2);
    return null;
  };
}

function location(layout) {
  const floor = floorFor(layout);
  const position = ([x, z]) => ({ x, y: floor(x, z), z });
  return {
    ...layout, floor, home: { ...position(layout.start), yaw: layout.start[2] },
    stations: layout.stations.map(position), spawns: layout.spawns.map(position),
  };
}

const path = location({
  name: 'PATH', variant: 'path', start: [-15, 3.5, -Math.PI / 2],
  lower: [-22, -4.9, 14], columns: pillars, planters,
  obstacles: [[13.1, -1.6, 14, 0.7], ...planters.map(([x, z]) => [x, z, x + 2.4, z + 0.8])],
  geo: { sx0: 2, sx1: 9, mx0: -6, mx1: 16, mz1: 29, gate: null, cz0: 24, cz1: 29, cx1: 57 },
  stations: [[-13, 7], [17, 25]],
  spawns: [
    [-4, 3.5], [3, 2.8], [11, -3], [12, 5], [-20.5, -3.5], [-9, -3.6],
    [5.5, 7.2], [5.5, 20.5], [-4, 26], [13, 12], [20, 26.5], [36, 26.5],
    [54, 26.5], [65.5, 26.5],
  ],
});

// The tracks carry passing trains. Both the players and infected stay on
// the platforms while a bank of turnstiles connects the transfer levels.
const bloor = location({
  name: 'Bloor–Yonge', variant: 'line2', start: [-22, 5, -Math.PI / 2],
  lower: [-34, 0, 34],
  columns: Array.from({ length: 11 }, (_, i) => [i * 6 - 30, 2]),
  obstacles: [[-25, 7.1, -23, 8], [23, 7.1, 25, 8], [-17, 7.1, -15, 8], [9, 7.1, 11, 8]],
  geo: {
    sx0: 4, sx1: 8, esc: [], mx0: -2, mx1: 12, mz1: 25,
    gate: [4, 9], gz: 21, booth: 9, cz0: 20, cz1: 25, cx1: 28,
  },
  stations: [[-20, 7], [14, 21]],
  spawns: [
    [-11, 5], [-5, 1], [5, 4.5], [-32, 2.5], [-28, 6], [14, 1],
    [20, 6], [32, 4], [6, 7], [1, 13], [6, 23], [18, 22], [36, 22.5],
  ],
});

const union = location({
  name: 'Union', variant: 'bayview', start: [-23, 4, -Math.PI / 2],
  lower: [-32, 0, 32],
  columns: [[-25, 2], [-17, 2], [-9, 2], [-1, 2], [7, 2], [15, 2], [23, 2], [25, 5]],
  obstacles: [[-20.2, 7, -17.8, 8], [23.8, 7, 26.2, 8], [28, 7, 29, 8]],
  geo: {
    sx0: -6, sx1: 1, esc: [[-6, -4]], elevX: 6, mx0: -13, mx1: 16, mz1: 29,
    gate: [-5, 5], gz: 23, booth: 6, cz0: 24, cz1: 29, cx1: 43,
  },
  stations: [[-22, 7], [-9, 25]],
  spawns: [
    [-12, 4], [-4, 5], [-30, 5], [-20, 1], [3, 1], [12, 6], [20, 4], [30, 5],
    [-3, 7], [-2, 20], [-10, 15], [14, 11], [22, 26], [39, 26], [51.5, 26.5],
  ],
});

const tmu = location({
  name: 'TMU / Eaton Centre', variant: 'bayview', start: [34, 26.5, Math.PI / 2],
  lower: [-22, 0, 22], columns: [[-11, 3], [2, 2], [13, 5]],
  obstacles: [[-17, 7, -15, 8], [16, 7, 18, 8], [19, 7, 20, 8]],
  geo: {
    sx0: 0, sx1: 6, esc: [[4, 6]], elevX: 0, mx0: -7, mx1: 18, mz1: 29,
    gate: null, cz0: 21, cz1: 29, cx1: 54,
  },
  stations: [[33, 28], [-4, 7]],
  spawns: [
    [23, 26.5], [19, 22.5], [11, 27], [44, 23], [48, 27], [53, 24],
    [62, 25], [-5, 26], [9, 13], [3, 20], [3, 6], [-20, 4], [20, 1],
  ],
});

export const maps = [path, bloor, union, tmu];
export const { home, floor, spawns } = path;
