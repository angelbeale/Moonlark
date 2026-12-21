// The new world's clusters (user): where its trees and shrubs stand close together. Only there does
// its grass grow, and its ground is green (the first moon's clearing green); everywhere else is the
// sandy colour of its rocks. Worked out from the planting itself (flora.js worldFlora): each plant
// spreads a soft weight over a lat-long grid out to RADIUS, and a spot with enough plants round it is
// in a cluster. No React here, so it runs anywhere the planting does.
import * as THREE from 'three';
import { PLANET } from './world.js';
import { worldFlora } from './flora.js';

const CLUMP = new Set(['bush', 'flowerBush', 'twig', 'cliffBush', 'broadleaf', 'tall', 'savanna', 'stonePine', 'giant']);
const RADIUS = 5; // m round each plant
const STEP = 1.5 / PLANET.radius, NLAT = Math.round(Math.PI / STEP), NLON = Math.round((2 * Math.PI) / STEP);
const cache = new Map();

/** World w's clusters: at(d), how much the spot at direction d is in one (0–1); plants, theirs. */
export function clusters(w) {
  if (cache.has(w)) return cache.get(w);
  const grid = new Float32Array(NLAT * NLON);
  const plants = worldFlora(w).filter((t) => CLUMP.has(t.species) && !t.lone && !t.thinned);
  const c = new THREE.Vector3();
  const cellDir = (i, j) => {
    const lat = -Math.PI / 2 + ((i + 0.5) * Math.PI) / NLAT, lon = ((j + 0.5) / NLON) * 2 * Math.PI;
    return c.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
  };
  const reach = Math.ceil(RADIUS / 1.5) + 1;
  for (const p of plants) {
    const d = p.dir, lat = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)), lon = (Math.atan2(d.z, d.x) + 2 * Math.PI) % (2 * Math.PI);
    const i0 = Math.round(((lat + Math.PI / 2) / Math.PI) * NLAT - 0.5), j0 = Math.round((lon / (2 * Math.PI)) * NLON - 0.5);
    const rj = Math.min(NLON >> 1, Math.ceil(reach / Math.max(0.05, Math.cos(lat))));
    for (let di = -reach; di <= reach; di++) {
      const i = i0 + di;
      if (i < 0 || i >= NLAT) continue;
      for (let dj = -rj; dj <= rj; dj++) {
        const j = (((j0 + dj) % NLON) + NLON) % NLON;
        const dist = Math.acos(THREE.MathUtils.clamp(cellDir(i, j).dot(d), -1, 1)) * PLANET.radius;
        if (dist < RADIUS) grid[i * NLON + j] += 1 - (dist / RADIUS) ** 2;
      }
    }
  }
  const at = (d) => {
    const lat = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)), lon = (Math.atan2(d.z, d.x) + 2 * Math.PI) % (2 * Math.PI);
    const y = THREE.MathUtils.clamp(((lat + Math.PI / 2) / Math.PI) * NLAT - 0.5, 0, NLAT - 1.001), x = (lon / (2 * Math.PI)) * NLON - 0.5;
    const i = Math.floor(y), fy = y - i, j = Math.floor(x), fx = x - j;
    const g = (ii, jj) => grid[ii * NLON + (((jj % NLON) + NLON) % NLON)];
    const v = (g(i, j) * (1 - fx) + g(i, j + 1) * fx) * (1 - fy) + (g(i + 1, j) * (1 - fx) + g(i + 1, j + 1) * fx) * fy;
    return THREE.MathUtils.smoothstep(v, 0.8, 2.0);
  };
  const out = { at, plants, radius: RADIUS };
  cache.set(w, out);
  return out;
}
