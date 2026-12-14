// Rock satellites: 200 irregular rocks spread evenly around the planet, 50–200 m above the
// surface, every one wholly above the cloud base (in among the clouds or beyond them). They orbit about the moon's axis, SAT_SPEED times as fast as it (so they overtake it) and each tumbles slowly.
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rock } from './Props.jsx';
import { rng, PLANET_RADIUS, MOON_REACH, MOON_DIR, MOON_DISTANCE, MOON_AXIS, orbitAngle } from './world.js';

const COUNT = 200;
export const SATELLITE_SHAPES = 12; // distinct rock shapes, each drawn as one instanced mesh
const CLOUD_BASE = 45; // m above the planet's radius (Clouds.jsx)
const MIN_ALT = 50; // m: the lowest a rock's underside comes (just above the cloud base)
const MAX_ALT = 200;
export const SAT_SPEED = 1.5; // orbit rate, as a multiple of the moon's
const MAX_RADIUS = 10; // m: the largest rock's radius
const ROCK_BULGE = 1.32; // the rock mesh reaches up to 1.32 × its scale

function generate() {
  const r = rng(909);
  // Even spread: a Fibonacci sphere, randomly turned so no rock sits exactly on a pole.
  const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 6.3, r() * 6.3, r() * 6.3));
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
    // Altitude up to 200 m with the underside never below MIN_ALT, kept clear of the moon's whole
    // orbit (they go round faster than it, so each one passes it): both turn about MOON_AXIS, so the
    // closest a rock's circle comes to the moon's is its distance from that circle in the plane.
    const reach = ROCK_BULGE * Math.max(scale.x, scale.y, scale.z);
    const low = MIN_ALT + reach;
    let alt = low + r() * (MAX_ALT - low);
    const home = new THREE.Vector3();
    for (;;) {
      home.copy(dir).multiplyScalar(PLANET_RADIUS + alt);
      if (Math.hypot(Math.hypot(home.x - MOON_AXIS.x * home.dot(MOON_AXIS), home.y - MOON_AXIS.y * home.dot(MOON_AXIS), home.z - MOON_AXIS.z * home.dot(MOON_AXIS)) - MOON_DISTANCE, home.dot(MOON_AXIS)) > MOON_REACH + MAX_RADIUS * ROCK_BULGE + 15 || alt <= low) break;
      alt = Math.max(low, alt - 5);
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
if (typeof window !== 'undefined') window.satellites = SATELLITES; // (for tests)

/** Move every satellite to where it is at time t. */
export function updateSatellites(t) {
  const a = orbitAngle(t) * SAT_SPEED;
  for (const s of SATELLITES) {
    s.pos.copy(s.home).applyAxisAngle(MOON_AXIS, a);
    s.quat.setFromAxisAngle(s.spinAxis, s.spin0 + s.spinRate * t);
  }
}
updateSatellites(0);

/* ---------- Shapes, shared by the renderer and the collision test ---------- */
export const SATELLITE_GEOMETRIES = Array.from({ length: SATELLITE_SHAPES }, (_, shape) => {
  // The planet's own stones (Props.jsx): rounded boulders and split shards, grey with moss, some
  // long, some squat. Stretched, then fitted inside ROCK_BULGE (the collision test relies on it),
  // and unindexed: satelliteContact walks the triangles three corners at a time.
  const r = rng(2000 + shape * 31);
  const angular = shape % 2 === 1;
  const g = rock(r, { angular, moss: false, base: new THREE.Color(angular ? '#7a7672' : '#8a857c'), detailLevel: 4 }); // (finer than the planet's small stones: these are up to 10 m across)
  g.scale(0.8 + r() * 0.35, 0.9 + r() * 0.6, 0.75 + r() * 0.35);
  const p = g.attributes.position;
  let far = 0;
  for (let i = 0; i < p.count; i++) far = Math.max(far, Math.hypot(p.getX(i), p.getY(i), p.getZ(i)));
  if (far > 1.3) g.scale(1.3 / far, 1.3 / far, 1.3 / far);
  // rock() hands back loose triangles: weld them again before re-shading, or every face comes out
  // flat (the planet's stones are shaded smooth while still welded).
  g.deleteAttribute('normal');
  const welded = mergeVertices(g);
  welded.computeVertexNormals();
  return welded.toNonIndexed();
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
