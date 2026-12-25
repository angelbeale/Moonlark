// Shade under the trees (user: no shadows from the trees on the ground; baked, real shadows costing
// too much). The sun goes round the planet every two minutes, so a shadow cast one way would be
// wrong most of the time: instead each tree leaves a soft pool of shade under its crown, darkest near
// its trunk and fading out at the crown's edge, as a tree leaves under a sun going all the way round
// it. Worked out once, into the ground's colour (Planet.jsx) and the grass's (grassPlaces.js), which
// take it from there: no cost while playing.
import * as THREE from 'three';
import { PLANET, WORLD_A } from './world.js';
import { FLORA, worldFlora } from './flora.js';

// Each kind's crown: its radius at scale 1 (m, about 0.8 of its leaves' half-width, the leaves
// thinning out toward the edge) and how dark the ground is at its heart (0 none, 1 black).
const CROWN = {
  broadleaf: [5, 0.32],
  tall: [6.5, 0.32],
  giant: [10, 0.36],
  spreader: [9.5, 0.34],
  birch: [3.4, 0.22],
  pine: [3.5, 0.29],
  stonePine: [7, 0.3],
  savanna: [5.3, 0.22],
  palm: [3.2, 0.21],
  dead: [2, 0.09],
};
const HEART = 0.3; // of its radius: full shade inside this
const CELL = 16; // m: the lookup grid's cell (more than the widest crown)
const MOST = 0.42; // the darkest the ground gets, however many crowns overlap (else thick forest went black)
const SPAN = 16; // cells each way from the planet's centre (its radius 100 m, hills and all, inside)
const key = (x, y, z) => ((x + SPAN) * 2 * SPAN + (y + SPAN)) * 2 * SPAN + (z + SPAN);

const GRIDS = new Map();
function gridOf(w) {
  if (GRIDS.has(w)) return GRIDS.get(w);
  const items = (w === WORLD_A ? FLORA : worldFlora(w)).filter((it) => it.body === PLANET && CROWN[it.species]);
  const grid = new Array((2 * SPAN) ** 3);
  for (const it of items) {
    const [r0, dark] = CROWN[it.species];
    const p = it.dir.clone().multiplyScalar(PLANET.radius);
    const r = r0 * Math.max(it.scale.x, it.scale.z);
    const k = key(Math.floor(p.x / CELL), Math.floor(p.y / CELL), Math.floor(p.z / CELL));
    (grid[k] ??= []).push(p.x, p.y, p.z, r, dark);
  }
  GRIDS.set(w, grid);
  return grid;
}

/** How shaded the ground in direction d (a unit vector) is in world w: 0 open … about 0.35 under a big crown, MOST at most. */
export function treeShade(w, d) {
  const grid = gridOf(w);
  const px = d.x * PLANET.radius, py = d.y * PLANET.radius, pz = d.z * PLANET.radius;
  const cx = Math.floor(px / CELL), cy = Math.floor(py / CELL), cz = Math.floor(pz / CELL);
  let light = 1;
  for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) for (let z = cz - 1; z <= cz + 1; z++) {
    const list = grid[key(x, y, z)];
    if (!list) continue;
    for (let i = 0; i < list.length; i += 5) {
      const dx = list[i] - px, dy = list[i + 1] - py, dz = list[i + 2] - pz, r = list[i + 3];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= r * r) continue;
      light *= 1 - list[i + 4] * (1 - THREE.MathUtils.smoothstep(Math.sqrt(d2), r * HEART, r));
    }
  }
  return Math.min(MOST, 1 - light);
}

/** colorFn (out, h, slope, d) with world w's tree shade put on it. */
export const shaded = (colorFn, w) => (out, h, slope, d) => {
  colorFn(out, h, slope, d);
  const s = treeShade(w, d);
  if (s > 0) out.multiplyScalar(1 - s);
  return out;
};
