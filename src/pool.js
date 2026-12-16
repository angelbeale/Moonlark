// The giant crocodile's pond (the largest body of water) and the marsh around its nest: where they
// are, for the crocodiles (Crocodiles.jsx) and the reeds (Marsh.jsx).
import * as THREE from 'three';
import { PLANET, SEA } from './world.js';

const depthAt = (dir) => SEA - PLANET.height(dir);

/**
 * The largest body of water: water cells on a 1.5 m latitude-longitude grid joined up by flood fill,
 * the biggest kept. inside(dir): whether a spot is in it; lair: its middle (farthest from its shores), the giant's nest.
 */
function largestPool() {
  const step = 1.5 / PLANET.radius, NLAT = Math.round(Math.PI / step), NLON = Math.round((2 * Math.PI) / step);
  const cell = (d) => {
    const i = Math.min(NLAT - 1, Math.max(0, Math.floor(((Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)) + Math.PI / 2) / Math.PI) * NLAT)));
    const j = Math.floor((((Math.atan2(d.z, d.x) + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI)) * NLON) % NLON;
    return i * NLON + j;
  };
  const dirOf = (c, out) => {
    const i = Math.floor(c / NLON), j = c % NLON, lat = -Math.PI / 2 + ((i + 0.5) * Math.PI) / NLAT, lon = ((j + 0.5) / NLON) * 2 * Math.PI;
    return out.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
  };
  const d = new THREE.Vector3(), depth = new Float32Array(NLAT * NLON);
  for (let c = 0; c < depth.length; c++) depth[c] = depthAt(dirOf(c, d));
  const label = new Int32Array(depth.length).fill(-1);
  let best = -1, bestArea = 0, bestDeep = -1, id = 0;
  for (let s = 0; s < depth.length; s++) {
    if (label[s] >= 0 || depth[s] <= 0.3) continue;
    let area = 0, deep = s;
    const stack = [s];
    label[s] = id;
    while (stack.length) {
      const c = stack.pop(), i = Math.floor(c / NLON), j = c % NLON;
      area += Math.cos(-Math.PI / 2 + ((i + 0.5) * Math.PI) / NLAT);
      if (depth[c] > depth[deep]) deep = c;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di;
        if (a < 0 || a >= NLAT) continue;
        const k = a * NLON + ((j + dj + NLON) % NLON);
        if (label[k] < 0 && depth[k] > 0.3) { label[k] = id; stack.push(k); }
      }
    }
    if (area > bestArea) { bestArea = area; best = id; bestDeep = deep; }
    id++;
  }
  // Its middle: the cell farthest from the pool's shores (distance spreading in from its edge cells).
  const far = new Int32Array(depth.length).fill(-1), queue = [];
  for (let c = 0; c < depth.length; c++) {
    if (label[c] !== best) continue;
    const i = Math.floor(c / NLON), j = c % NLON;
    const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([di, dj]) => { const a = i + di; return a < 0 || a >= NLAT || label[a * NLON + ((j + dj + NLON) % NLON)] !== best; });
    if (edge) { far[c] = 0; queue.push(c); }
  }
  let middle = bestDeep;
  for (let h = 0; h < queue.length; h++) {
    const c = queue[h], i = Math.floor(c / NLON), j = c % NLON;
    if (far[c] > far[middle] || (far[c] === far[middle] && depth[c] > depth[middle])) middle = c;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di;
      if (a < 0 || a >= NLAT) continue;
      const k = a * NLON + ((j + dj + NLON) % NLON);
      if (label[k] === best && far[k] < 0) { far[k] = far[c] + 1; queue.push(k); }
    }
  }
  // body(dir): which body of water a spot is in (an id; -1 on land or in the shallows at the edge).
  return { id: best, body: (dir) => label[cell(dir)], inside: (dir) => label[cell(dir)] === best, lair: dirOf(middle, new THREE.Vector3()), depth: depth[middle], deepest: dirOf(bestDeep, new THREE.Vector3()) };
}
export const POOL = largestPool();

export const MARSH_LENGTH = 60; // m, along the pond's deep water
export const MARSH_WIDTH = 40; // m, across it

/** The marsh's frame at the lair: `along` follows the trough (the deep water's longest spread). */
function marshFrame() {
  const up = POOL.lair.clone();
  const e = new THREE.Vector3(0, 1, 0).cross(up);
  if (e.lengthSq() < 1e-6) e.set(1, 0, 0);
  e.normalize();
  const n = up.clone().cross(e);
  let sxx = 0, sxy = 0, syy = 0;
  const p = new THREE.Vector3();
  const R = PLANET.radius;
  for (let x = -35; x <= 35; x += 1.5) {
    for (let y = -35; y <= 35; y += 1.5) {
      p.copy(up).addScaledVector(e, x / R).addScaledVector(n, y / R).normalize();
      if (SEA - PLANET.height(p) < 3 || x * x + y * y > 35 * 35) continue;
      sxx += x * x; sxy += x * y; syy += y * y;
    }
  }
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const along = e.clone().multiplyScalar(Math.cos(ang)).addScaledVector(n, Math.sin(ang));
  const across = up.clone().cross(along);
  return { up, along, across };
}

export const MARSH_FRAME = marshFrame();

/** Whether a spot (unit direction) is within the marsh (its rounded rectangle, ignoring the ragged edge). */
export function inMarsh(dir) {
  const { up, along, across } = MARSH_FRAME;
  if (dir.dot(up) < 0.9) return false;
  const x = (dir.dot(along) * PLANET.radius) / (MARSH_LENGTH / 2), y = (dir.dot(across) * PLANET.radius) / (MARSH_WIDTH / 2);
  return Math.pow(Math.abs(x), 4) + Math.pow(Math.abs(y), 4) < 1;
}
