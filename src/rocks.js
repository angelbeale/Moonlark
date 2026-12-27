// Rocks you can stand on: every boulder and shard on the planet (flora.js) and on the moons
// (islandPlants.js), with their real shape, the very geometry that's drawn. Near the bird, a ray
// straight down finds the rock's top under its feet (to land, stand, walk and perch on), and a ray
// across at its height finds the rock's side (to bump into). See Player.jsx standOnRocks.
import * as THREE from 'three';
import { collidersOf } from './flora.js';
import { speciesParts, instanceMatrix, islandRockShape } from './Props.jsx';
import { islandPlants } from './islandPlants.js';
import { ISLAND_SCALE } from './island.js';
import { moonsOf, PLANET, WORLDS } from './world.js';

const ROCK_KINDS = new Set(['boulder', 'shard', 'moonRock', 'desertBoulder', 'desertShard']);
/** Is this collider (flora.js COLLIDERS) a rock? (Rocks are stood on; trunks only bumped into.) */
export const isRock = (it) => ROCK_KINDS.has(it.species);

// Each rock: its geometry, its matrix (planet rocks: from the planet's centre, which stays put; moon
// rocks: in the moon's frame), its bounding sphere there, and the body it's on.
let ROCKS = null;
const ROCKS_OF = new Map(); // (each world's: its colliders and moons)
function rocks(w = WORLDS.bird) {
  if (ROCKS_OF.has(w)) return ROCKS_OF.get(w);
  ROCKS = [];
  ROCKS_OF.set(w, ROCKS);
  const sphere = new THREE.Sphere();
  const add = (geometry, local, body) => {
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    sphere.copy(geometry.boundingSphere).applyMatrix4(local);
    ROCKS.push({ geometry, local, body, centre: sphere.center.clone(), size: sphere.radius });
  };
  for (const it of collidersOf(w)) {
    if (!isRock(it)) continue;
    const parts = speciesParts(it.species, it.variant);
    if (!parts?.[0]) continue;
    add(parts[0], instanceMatrix(it, new THREE.Matrix4()).clone(), it.body);
  }
  // The moons' boulders and stones, as IslandPlants.jsx places them (study units, under the moon's frame).
  for (const moon of moonsOf(w)) {
    const toMoon = new THREE.Matrix4()
      .copy(moon.toMoon)
      .multiply(new THREE.Matrix4().makeTranslation(0, moon.island.OFFSET_Y, 0))
      .multiply(new THREE.Matrix4().makeScale(ISLAND_SCALE, ISLAND_SCALE, ISLAND_SCALE));
    for (const r of islandPlants(moon.island).rocks) {
      const m = new THREE.Matrix4().compose(r.p, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, r.rot ?? 1.3, 0.1)), new THREE.Vector3().setScalar(r.scale));
      add(islandRockShape(r.shape), toMoon.clone().multiply(m), moon);
    }
  }
  return ROCKS;
}

const toWorld = new THREE.Matrix4(), bodyM = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1);
const cW = new THREE.Vector3();
/** A rock's matrix in the world right now (moon rocks move with their moon). Writes into out. */
function worldMatrix(R, out) {
  if (R.body === PLANET) return out.copy(R.local); // (the planet's centre is the origin)
  return out.multiplyMatrices(bodyM.compose(R.body.center, R.body.quat, one), R.local);
}

// (The planet's rocks by cells GRID m wide: looked for only in the cells round p (2026-12-26, speed: all of
// them were looked over each frame). Moon rocks, few and moving, always.)
const GRID = 24, GRIDS = new WeakMap(), cand = [];
const cellKey = (x, y, z) => (x + 512) * 1048576 + (y + 512) * 1024 + (z + 512);
function gridOf(list) {
  let g = GRIDS.get(list);
  if (g) return g;
  g = { cells: new Map(), big: 0, moons: [] };
  list.forEach((R, i) => {
    if (R.body !== PLANET) { g.moons.push(i); return; }
    g.big = Math.max(g.big, R.size);
    const k = cellKey(Math.floor(R.centre.x / GRID), Math.floor(R.centre.y / GRID), Math.floor(R.centre.z / GRID));
    if (!g.cells.has(k)) g.cells.set(k, []);
    g.cells.get(k).push(i);
  });
  GRIDS.set(list, g);
  return g;
}

/** The rocks (of world w: the bird's unless given) whose bounding sphere comes within `pad` of p. Calls fn(rock) for each. */
export function rocksNear(p, pad, fn, w) {
  const list = rocks(w), g = gridOf(list), span = Math.ceil((g.big + pad) / GRID);
  if (span <= 4) {
    cand.length = 0;
    const cx = Math.floor(p.x / GRID), cy = Math.floor(p.y / GRID), cz = Math.floor(p.z / GRID);
    for (let x = cx - span; x <= cx + span; x++) for (let y = cy - span; y <= cy + span; y++) for (let z = cz - span; z <= cz + span; z++) {
      const c = g.cells.get(cellKey(x, y, z));
      if (c) for (const i of c) cand.push(i);
    }
    for (const i of g.moons) cand.push(i);
    cand.sort((a, b) => a - b); // (in the list's order, as before)
    for (const i of cand.slice()) {
      const R = list[i];
      if (R.body === PLANET) cW.copy(R.centre);
      else cW.copy(R.centre).applyQuaternion(R.body.quat).add(R.body.center);
      const reach = R.size + pad;
      if (cW.distanceToSquared(p) < reach * reach) fn(R, cW);
    }
    return;
  }
  for (const R of list) {
    if (R.body === PLANET) cW.copy(R.centre);
    else cW.copy(R.centre).applyQuaternion(R.body.quat).add(R.body.center);
    const reach = R.size + pad;
    if (cW.distanceToSquared(p) < reach * reach) fn(R, cW);
  }
}

const mesh = new THREE.Mesh(undefined, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
mesh.matrixAutoUpdate = false;
const ray = new THREE.Raycaster();
const hits = [];
/**
 * The first point on rock R along the ray from `origin` in unit direction `dir` (no farther than
 * `far`), or null. Writes the point into out.
 */
export function rockHit(R, origin, dir, far, out) {
  mesh.geometry = R.geometry;
  worldMatrix(R, toWorld);
  mesh.matrixWorld.copy(toWorld);
  ray.set(origin, dir);
  ray.far = far;
  hits.length = 0;
  mesh.raycast(ray, hits);
  if (!hits.length) return null;
  let best = hits[0];
  for (const h of hits) if (h.distance < best.distance) best = h;
  return out.copy(best.point);
}
