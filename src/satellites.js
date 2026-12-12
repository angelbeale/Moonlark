// Rock satellites: 200 irregular rocks spread evenly around the planet, 50–200 m above the
// surface. They orbit with the moon (same axis, same period) and each tumbles slowly.
import * as THREE from 'three';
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
    const radius = Math.cbrt(scale.x * scale.y * 0.72 * scale.z); // rough collision sphere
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
      radius,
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
