// Benchmark views (?bench=forest | canopy | orbit): hold the camera at a fixed spot so frame
// rates can be compared between versions. forest = 4 m up inside the densest stand of trees,
// looking along the ground (add &day for a sunlit stand); canopy = 35 m up looking down across it; orbit = the whole planet.
import { useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { FLORA } from './flora.js';
import { T, ISLAND_SCALE, POND_WATER_Y } from './island.js';
import { SUN_DIR, PLANET, MOON, MOON2, SEA, ISLAND_X, ISLAND_Y, ISLAND_Z, groundFrame, newGroundFrame, rng, randomUnit, shoreType } from './world.js';
import { zones, forestNoise } from './canopy.js';

const TREES = new Set(['tall', 'broadleaf', 'spreader', 'birch', 'pine', 'giant']);
const params = new URLSearchParams(location.search);
export const BENCH = params.get('bench');
// &day: pick the densest stand on the sunlit side instead (for looking at the leaves, not timing).
const DAY = params.has('day');

/** The tree with the most other trees within ~12 m. */
function densestForest() {
  const trees = FLORA.filter((it) => TREES.has(it.species) && it.body.name === 'Planet' && (!DAY || it.dir.dot(SUN_DIR) > 0.6));
  let best = trees[0], most = -1;
  for (const t of trees) {
    let n = 0;
    for (const o of trees) if (t.dir.angleTo(o.dir) < 0.12) n++;
    if (n > most) { most = n; best = t; }
  }
  return best;
}

/**
 * ?bench=path: standing on a walkway between green planting, looking along it.
 * ?bench=arid: on open arid ground. Both 2 m up, sunlit with &day.
 */
function zoneView(kind) {
  const r = rng(99);
  const ok = (d) => {
    const h = PLANET.height(d);
    if (h < SEA + 1.5 || h > 7) return false;
    if (DAY && d.dot(SUN_DIR) < 0.5) return false;
    const z = zones(d);
    return kind === 'path' ? z.path > 0.9 && forestNoise(d) > 0.68 && h > 2.5 : z.arid > 0.95;
  };
  let d = null;
  for (let i = 0; i < 200000 && !d; i++) {
    const t = randomUnit(r);
    if (ok(t)) d = t;
  }
  if (!d) return null;
  const up = d.clone();
  const side = new THREE.Vector3().crossVectors(up, Math.abs(up.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
  const fwd = new THREE.Vector3().crossVectors(side, up);
  // Look the way the walkway runs (the direction that stays on it longest), or anywhere on arid ground.
  let best = fwd, score = -1;
  for (let k = 0; k < 24 && kind === 'path'; k++) {
    const a = (k / 24) * Math.PI * 2;
    const dir = fwd.clone().multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a));
    let s = 0;
    for (let m = 2; m <= 14; m += 2) s += zones(d.clone().addScaledVector(dir, m / PLANET.radius).normalize()).path;
    if (s > score) { score = s; best = dir; }
  }
  const ground = d.clone().multiplyScalar(PLANET.radius + PLANET.height(d));
  return { pos: ground.clone().addScaledVector(up, 2), look: ground.clone().addScaledVector(up, 1.2).addScaledVector(best, 20), up };
}

const FLY_A = new THREE.Vector3(0.3, 0.2, 0.93).normalize();
const FLY_B = new THREE.Vector3().crossVectors(FLY_A, new THREE.Vector3(0, 1, 0)).normalize();

/** ?bench=beach | cliff | vegshore: from 25 m out over the water, looking at that kind of shore. */
const SHORES = { beach: 'beach', cliff: 'cliff', vegshore: 'veg' };
function shoreView(kind) {
  const r = rng(7);
  for (let i = 0; i < 400000; i++) {
    const d = randomUnit(r);
    const h = PLANET.height(d);
    if (h < 0 || h > 0.3) continue;
    if (DAY && d.dot(SUN_DIR) < 0.5) continue;
    if (shoreType(d)[SHORES[kind]] < 0.95) continue;
    const up = d.clone();
    const side = new THREE.Vector3().crossVectors(up, Math.abs(up.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
    const fwd = new THREE.Vector3().crossVectors(side, up);
    // Seaward: the direction where the ground 25 m away is lowest.
    let sea = null, low = Infinity;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const dir = fwd.clone().multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a));
      const hh = PLANET.height(d.clone().addScaledVector(dir, 25 / PLANET.radius).normalize());
      if (hh < low) { low = hh; sea = dir; }
    }
    if (low > -1) continue; // not open water
    const at = d.clone().multiplyScalar(PLANET.radius);
    const cam = d.clone().addScaledVector(sea, 25 / PLANET.radius).normalize();
    return { pos: cam.clone().multiplyScalar(PLANET.radius + SEA + 4), look: at.clone().addScaledVector(up, 3), up: cam };
  }
  return null;
}

// ?bench=islandtop: the island moon's planted top (it faces the planet) from above it;
// islandwalk: standing on it; pond: on the bank looking over the pond. (Add &t=68 for a time
// it's in full sun.) clearing: standing in the first moon's clearing, looking along it to the pond;
// moon2top: the second moon's planted top from above.
const ISLAND_VIEW = ['islandtop', 'islandwalk', 'pond', 'clearing', 'moon2top'].includes(BENCH);
function islandView() {
  const top = ISLAND_Y.clone().applyQuaternion(MOON.quat);
  const along = ISLAND_X.clone().applyQuaternion(MOON.quat);
  if (BENCH === 'pond') {
    const side = ISLAND_Z.clone().applyQuaternion(MOON.quat);
    const centre = MOON.center.clone().addScaledVector(along, T.pond.x * ISLAND_SCALE).addScaledVector(side, T.pond.z * ISLAND_SCALE).addScaledVector(top, POND_WATER_Y);
    const pos = centre.clone().addScaledVector(along, -4).addScaledVector(side, -10).addScaledVector(top, 55);
    return { pos, look: centre.clone().addScaledVector(top, -1.5), up: top };
  }
  if (BENCH === 'clearing') {
    const side = ISLAND_Z.clone().applyQuaternion(MOON.quat);
    const at = (x, h) => MOON.center.clone().addScaledVector(along, x * ISLAND_SCALE).addScaledVector(side, T.pathZ(x) * ISLAND_SCALE).addScaledVector(top, h);
    const gf = groundFrame(MOON, at(-5.5, 40), newGroundFrame());
    const pos = gf.origin.clone().addScaledVector(gf.dir, gf.ground + 2.2);
    const gl = groundFrame(MOON, at(0.5, 40), newGroundFrame());
    return { pos, look: gl.origin.clone().addScaledVector(gl.dir, gl.ground - 1), up: top };
  }
  if (BENCH === 'moon2top') {
    const top2 = MOON2.Y.clone().applyQuaternion(MOON2.quat);
    return { pos: MOON2.center.clone().addScaledVector(top2, 70).addScaledVector(along, -30), look: MOON2.center.clone(), up: top2 };
  }
  if (BENCH === 'islandtop') {
    const pos = MOON.center.clone().addScaledVector(top, 75).addScaledVector(along, -95);
    return { pos, look: MOON.center.clone().addScaledVector(along, 5), up: top };
  }
  const gf = groundFrame(MOON, MOON.center.clone().addScaledVector(top, 40).addScaledVector(along, -10), newGroundFrame());
  const pos = gf.origin.clone().addScaledVector(gf.dir, gf.ground + 2.5);
  return { pos, look: pos.clone().addScaledVector(along, -40).addScaledVector(top, -2), up: top };
}

export default function Bench() {
  const { camera, gl } = useThree();
  const view = useMemo(() => {
    if (BENCH === 'night') {
      // Deep on the night side, on high ground, looking up toward the galaxy's core (Sky.jsx).
      const core = new THREE.Vector3().crossVectors(new THREE.Vector3(0.35, 0.62, -0.7).normalize(), new THREE.Vector3(1, 0, 0)).normalize();
      const r = rng(12);
      for (let i = 0; i < 100000; i++) {
        const d = randomUnit(r);
        if (d.dot(SUN_DIR) > -0.6 || PLANET.height(d) < 1 || d.dot(core) < 0.2) continue;
        const ground = d.clone().multiplyScalar(PLANET.radius + PLANET.height(d) + 4);
        return { pos: ground, look: ground.clone().addScaledVector(core, 100).addScaledVector(d, 25), up: d };
      }
    }
    if (BENCH === 'sky' || BENCH === 'dusk') {
      // Standing on open ground, looking up across the sky (sky: midday; dusk: near the day/night line).
      const r = rng(11);
      for (let i = 0; i < 100000; i++) {
        const d = randomUnit(r);
        const k = d.dot(SUN_DIR);
        if (BENCH === 'sky' ? k < 0.75 : Math.abs(k - 0.05) > 0.05) continue;
        if (PLANET.height(d) < 1) continue;
        const up = d.clone();
        const side = new THREE.Vector3().crossVectors(up, new THREE.Vector3(0, 1, 0)).normalize();
        const ground = d.clone().multiplyScalar(PLANET.radius + PLANET.height(d));
        return { pos: ground.clone().addScaledVector(up, 30), look: ground.clone().addScaledVector(up, 70).addScaledVector(side, 120), up };
      }
    }
    if (BENCH === 'moon') {
      const toMoon = MOON.center.clone().normalize();
      const side = new THREE.Vector3().crossVectors(toMoon, new THREE.Vector3(0, 1, 0)).normalize();
      const pos = MOON.center.clone().addScaledVector(SUN_DIR, 150).addScaledVector(side, 60); // from its sunlit side
      return { pos, look: MOON.center.clone(), up: toMoon };
    }
    if (BENCH === 'moonsky') {
      // Standing on the planet, looking up at the moon about 40° above the horizon.
      const toMoon = MOON.center.clone().normalize();
      const side = new THREE.Vector3().crossVectors(toMoon, new THREE.Vector3(0, 1, 0)).normalize();
      const d = toMoon.clone().applyAxisAngle(side, 0.75);
      const pos = d.clone().multiplyScalar(PLANET.radius + Math.max(SEA, PLANET.height(d)) + 30);
      return { pos, look: MOON.center.clone(), up: d };
    }
    if (ISLAND_VIEW) return null; // worked out every frame: the island moves
    if (BENCH === 'sun') {
      // Standing on the sunlit side, looking at the sun low over the horizon.
      const r = rng(11);
      for (let i = 0; i < 20000; i++) {
        const d = randomUnit(r);
        const s = d.dot(SUN_DIR);
        if (s < 0.25 || s > 0.4 || PLANET.height(d) < 1) continue;
        const ground = d.clone().multiplyScalar(PLANET.radius + PLANET.height(d) + 25); // above the treetops
        return { pos: ground, look: ground.clone().addScaledVector(SUN_DIR, 100), up: d };
      }
    }
    if (SHORES[BENCH]) {
      const v = shoreView(BENCH);
      if (v) return v;
    }
    if (BENCH === 'path' || BENCH === 'arid') {
      const v = zoneView(BENCH);
      if (v) return v;
    }
    const spot = densestForest();
    const up = spot.dir.clone();
    const side = new THREE.Vector3().crossVectors(up, Math.abs(up.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
    const ahead = new THREE.Vector3().crossVectors(side, up);
    // Stand in a gap between trunks (no tree within 3 m), near the densest spot.
    const trees = FLORA.filter((it) => TREES.has(it.species) && it.body.name === 'Planet');
    let ground = spot.base.clone();
    search: for (let ring = 2; ring < 20; ring++) {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const p = spot.base.clone().addScaledVector(side, Math.cos(a) * ring).addScaledVector(ahead, Math.sin(a) * ring);
        const d = p.clone().normalize();
        if (trees.every((t) => t.dir.angleTo(d) * 100 > 3)) { ground = p; break search; }
      }
    }
    if (BENCH === 'orbit') return { pos: up.clone().multiplyScalar(320), look: new THREE.Vector3(), up: ahead };
    if (BENCH === 'canopy') return { pos: ground.clone().addScaledVector(up, 35).addScaledVector(ahead, -25), look: ground.clone().addScaledVector(ahead, 20), up };
    return { pos: ground.clone().addScaledVector(up, 4), look: ground.clone().addScaledVector(up, 3).addScaledVector(ahead, 30), up };
  }, []);
  // Runs after the player's camera update (mounted later), so it has the last word.
  useFrame(({ clock }) => {
    // Last frame's work over all its render passes, for the bench script: draw calls and triangles.
    gl.info.autoReset = false;
    window.benchInfo = { calls: gl.info.render.calls, triangles: gl.info.render.triangles };
    gl.info.reset();
    if (BENCH === 'fly') {
      // Fly a great circle 14 m above sea level at 20 m/s, looking ahead and a little down.
      const R = PLANET.radius + 14, a = (clock.elapsedTime * 20) / R;
      const p = FLY_A.clone().multiplyScalar(Math.cos(a)).addScaledVector(FLY_B, Math.sin(a));
      const ahead = FLY_B.clone().multiplyScalar(Math.cos(a)).addScaledVector(FLY_A, -Math.sin(a));
      camera.position.copy(p).multiplyScalar(R);
      camera.up.copy(p);
      camera.lookAt(camera.position.clone().addScaledVector(ahead, 30).addScaledVector(p, -8));
      return;
    }
    const v = ISLAND_VIEW ? islandView() : view;
    camera.position.copy(v.pos);
    camera.up.copy(v.up);
    camera.lookAt(v.look);
  });
  return null;
}
