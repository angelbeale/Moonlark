// Rock satellites: 200 irregular rocks spread evenly around the planet, 50–200 m above the
// surface. They orbit with the moon (same axis, same period) and each tumbles slowly.
import * as THREE from 'three';
import { facetedRock } from './stone.js';
import { rng, PLANET_RADIUS, MOON_RADIUS, MOON_DIR, MOON_DISTANCE, MOON_AXIS, orbitAngle } from './world.js';

const COUNT = 200;
export const SATELLITE_SHAPES = 12; // distinct rock shapes, each drawn as one instanced mesh
const MIN_ALT = 50;
const MAX_ALT = 200;
const MAX_RADIUS = MOON_RADIUS / 3; // no rock wider than a third of the moon
const ROCK_BULGE = 1.32; // the rock mesh reaches up to 1.32 × its scale

function generate() {
  const r = rng(909);
  // Even spread: a Fibonacci sphere, randomly turned so no rock sits exactly on a pole.
  const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 6.3, r() * 6.3, r() * 6.3));
  const moon = MOON_DIR.clone().multiplyScalar(MOON_DISTANCE);
  const golden = Math.PI * (3 - Math.sqrt(5));
  const out = [];
  for (let i = 0; i < COUNT; i++) {
    const y = 1 - ((i + 0.5) / COUNT) * 2;
    const ring = Math.sqrt(1 - y * y);
    const dir = new THREE.Vector3(Math.cos(golden * i) * ring, y, Math.sin(golden * i) * ring).applyQuaternion(turn);
    // Irregular sizes: overall scale plus a different stretch on each axis.
    const stretch = new THREE.Vector3(0.7 + r() * 0.6, 0.7 + r() * 0.6, 0.7 + r() * 0.6);
    const maxScale = MAX_RADIUS / (ROCK_BULGE * Math.max(stretch.x, stretch.y, stretch.z));
    const size = maxScale * (0.25 + 0.75 * r() * r());
    const scale = stretch.multiplyScalar(size);
    // Altitude 50–200 m, kept clear of the moon (they orbit together, so clear now means clear always).
    let alt = MIN_ALT + r() * (MAX_ALT - MIN_ALT);
    const home = new THREE.Vector3();
    for (;;) {
      home.copy(dir).multiplyScalar(PLANET_RADIUS + alt);
      if (home.distanceTo(moon) > MOON_RADIUS + MAX_RADIUS * ROCK_BULGE + 15 || alt <= MIN_ALT) break;
      alt = Math.max(MIN_ALT, alt - 5);
    }
    out.push({
      shape: Math.floor(r() * SATELLITE_SHAPES),
      home, // position at time 0
      scale,
      extent: ROCK_BULGE * Math.max(scale.x, scale.y, scale.z), // nothing of the rock reaches farther than this
      spinAxis: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(),
      spinRate: (0.04 + r() * 0.12) * (r() < 0.5 ? -1 : 1), // rad/s: a slow tumble
      spin0: r() * Math.PI * 2,
      pos: home.clone(), // current position
      quat: new THREE.Quaternion(), // current orientation
    });
  }
  return out;
}

export const SATELLITES = generate();

/** Move every satellite to where it is at time t. */
export function updateSatellites(t) {
  const a = orbitAngle(t);
  for (const s of SATELLITES) {
    s.pos.copy(s.home).applyAxisAngle(MOON_AXIS, a);
    s.quat.setFromAxisAngle(s.spinAxis, s.spin0 + s.spinRate * t);
  }
}
updateSatellites(0);

/* ---------- Shapes, shared by the renderer and the collision test ---------- */
export const SATELLITE_GEOMETRIES = Array.from({ length: SATELLITE_SHAPES }, (_, shape) => {
  // Fractured basalt: some long and pointed, some squat and blocky.
  const r = rng(2000 + shape * 31);
  const axes = new THREE.Vector3(0.65 + r() * 0.45, 1.0 + r() * 1.1, 0.55 + r() * 0.45);
  return facetedRock(r, { axes, cleaves: 12 + Math.floor(r() * 8), chips: 18 + Math.floor(r() * 14), base: new THREE.Color('#67676c'), maxRadius: 1.3 });
});

const qInv = new THREE.Quaternion();
const u = new THREE.Vector3();
const surf = new THREE.Vector3();
const nrm = new THREE.Vector3();

/**
 * Where a point is relative to a satellite's actual rock surface (its mesh, not an approximation).
 * The rock is star-shaped around its centre, so the surface in the point's direction is the
 * triangle hit by a ray from the centre. Writes out.dist (signed distance along the surface
 * normal: negative = inside the rock) and out.normal (world space, pointing out of the rock).
 */
export function satelliteContact(sat, point, out) {
  // Into the rock's own unit space: undo position, spin and stretch.
  u.copy(point).sub(sat.pos).applyQuaternion(qInv.copy(sat.quat).invert()).divide(sat.scale);
  const len = u.length();
  if (len < 1e-6) u.set(0, 1, 0);
  const dx = u.x / (len || 1), dy = u.y / (len || 1), dz = u.z / (len || 1);
  const p = SATELLITE_GEOMETRIES[sat.shape].attributes.position.array;
  let best = -1;
  let bi = -1;
  for (let i = 0; i < p.length; i += 9) {
    // Möller–Trumbore, ray from the origin along (dx, dy, dz).
    const ax = p[i], ay = p[i + 1], az = p[i + 2];
    const e1x = p[i + 3] - ax, e1y = p[i + 4] - ay, e1z = p[i + 5] - az;
    const e2x = p[i + 6] - ax, e2y = p[i + 7] - ay, e2z = p[i + 8] - az;
    const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (det > -1e-12 && det < 1e-12) continue;
    const inv = 1 / det;
    const sx = -ax, sy = -ay, sz = -az;
    const a = (sx * px + sy * py + sz * pz) * inv;
    if (a < 0 || a > 1) continue;
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
    const b = (dx * qx + dy * qy + dz * qz) * inv;
    if (b < 0 || a + b > 1) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (t > best) {
      best = t;
      bi = i;
    }
  }
  if (bi < 0) {
    out.dist = Infinity;
    return out;
  }
  // Surface point and face normal, back in world space.
  surf.set(dx * best, dy * best, dz * best);
  const ax = p[bi], ay = p[bi + 1], az = p[bi + 2];
  const e1x = p[bi + 3] - ax, e1y = p[bi + 4] - ay, e1z = p[bi + 5] - az;
  const e2x = p[bi + 6] - ax, e2y = p[bi + 7] - ay, e2z = p[bi + 8] - az;
  nrm.set(e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x);
  if (nrm.dot(surf) < 0) nrm.negate();
  nrm.divide(sat.scale).applyQuaternion(sat.quat).normalize(); // normals transform by the inverse stretch
  surf.multiply(sat.scale).applyQuaternion(sat.quat).add(sat.pos);
  out.normal.copy(nrm);
  out.dist = u.copy(point).sub(surf).dot(nrm);
  return out;
}
