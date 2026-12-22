// The giants' ponds (the largest body of water, and the one with the deepest point of the rest) and
// the marsh around the first giant's nest: where they are, for the crocodiles (Crocodiles.jsx) and the
// reeds (Marsh.jsx).
import * as THREE from 'three';
import { PLANET, SEA, PLANET_RAW_HEIGHT, PLANET_PLAIN_HEIGHT, inPortal } from './world.js';

const depthAt = (dir) => SEA - PLANET_PLAIN_HEIGHT(dir); // (without the edge's funnel: world.js PORTAL)
const NEST_DEEP = 8; // m: a nest shallower than this, and the giant shows in it
const BAND_OUT = 5; // m: how far out of its pond the giant may come after the bird

/**
 * The giants' ponds: water cells on a 1.5 m latitude-longitude grid joined up by flood fill. The
 * first giant has the largest body of water; the second, the one holding the deepest point of all
 * the others. Each: inside(dir), whether a spot is in it; near(dir), in it or no more than BAND_OUT
 * out of it; lair, the giant's nest, at its deepest point.
 */
function giantsPools() {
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
  const bodies = []; // { id, area, deep }
  let id = 0;
  for (let s = 0; s < depth.length; s++) {
    if (label[s] >= 0 || depth[s] <= 0.3) continue;
    let area = 0, deep = s, nest = -1, nestDepth = -Infinity, old = -1; // (old: the nest by the floor's shape before the openings) // (nest: the deepest spot clear of an opening's funnel, world.js)
    const q = new THREE.Vector3();
    const stack = [s];
    label[s] = id;
    while (stack.length) {
      const c = stack.pop(), i = Math.floor(c / NLON), j = c % NLON;
      area += Math.cos(-Math.PI / 2 + ((i + 0.5) * Math.PI) / NLAT);
      if (depth[c] > depth[deep]) deep = c;
      // (The nest by the floor as it really is: an opening's rim raises it, user 2026-12-22.)
      const real = SEA - PLANET.height(dirOf(c, q));
      if ((old < 0 || depth[c] > depth[old]) && !inPortal(q)) old = c;
      if ((nest < 0 || real > nestDepth) && !inPortal(q)) { nest = c; nestDepth = real; }
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di;
        if (a < 0 || a >= NLAT) continue;
        const k = a * NLON + ((j + dj + NLON) % NLON);
        if (label[k] < 0 && depth[k] > 0.3) { label[k] = id; stack.push(k); }
      }
    }
    // (The old nest kept where it's still deep enough to hide in: the first giant's marsh is round it.)
    if (old >= 0 && SEA - PLANET.height(dirOf(old, q)) >= NEST_DEEP) { nest = old; nestDepth = SEA - PLANET.height(q); }
    bodies.push({ id, area, deep, nest: nest >= 0 ? nest : deep, nestDepth });
    id++;
  }
  bodies.sort((a, b) => b.area - a.area);
  const rest = bodies.slice(1).sort((a, b) => depth[b.deep] - depth[a.deep]);
  const body = (dir) => label[cell(dir)];
  return [bodies[0], rest[0]].map(({ id, nest, nestDepth }) => pondOf(id, nest, nestDepth));

  function pondOf(best, nest, nestDepth) {
  // How far each cell is from the pond (0 in it), out to BAND_OUT past its edge: a spread outward
  // from its cells, a cell at a time, by the true distance between neighbouring cells' middles.
  const out = new Float32Array(depth.length).fill(Infinity);
  const queue = [];
  for (let c = 0; c < depth.length; c++) if (label[c] === best) { out[c] = 0; queue.push(c); }
  const p = new THREE.Vector3(), q = new THREE.Vector3();
  while (queue.length) {
    const c = queue.shift(), i = Math.floor(c / NLON), j = c % NLON;
    dirOf(c, p);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const a = i + di;
      if ((!di && !dj) || a < 0 || a >= NLAT) continue;
      const k = a * NLON + ((j + dj + NLON) % NLON);
      const dd = out[c] + p.angleTo(dirOf(k, q)) * PLANET.radius;
      if (dd < out[k] && dd <= BAND_OUT + 1.5) { out[k] = dd; queue.push(k); }
    }
  }
  // body(dir): which body of water a spot is in (an id; -1 on land or in the shallows at the edge).
  // near(dir): in the pond, or out of it by no more than BAND_OUT (where the giant may hunt).
  return { id: best, body, inside: (dir) => label[cell(dir)] === best, near: (dir) => out[cell(dir)] <= BAND_OUT, lair: dirOf(nest, new THREE.Vector3()), depth: nestDepth };
  }
}
export const POOLS = giantsPools();
export const [POOL, POOL2] = POOLS; // (POOL: the first giant's, with the marsh)
/** Whether body of water b (POOL.body's id) is a giant's. */
export const giantWater = (b) => b >= 0 && POOLS.some((q) => q.id === b);

export const MARSH_LENGTH = 30; // m, along the pond's deep water
export const MARSH_WIDTH = 20; // m, across it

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
      if (SEA - PLANET_RAW_HEIGHT(p) < 3 || x * x + y * y > 35 * 35) continue; // (the pond's shape before it was deepened: the marsh stays put)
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
