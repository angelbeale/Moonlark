// The swimming bird's foam, drawn by the water itself with the shore's own foam (Planet.jsx's sea,
// IslandPlants.jsx's pond): the bird, and the last moment of its path behind it, count as a shore.
// Each frame the water gets WAKE_N points (xyz, and w: 1 fresh … 0 gone): the bird where it floats
// now (a ring of foam round it, moving or not) and a short trail of where it was, each fading.
// On the planet the points are in world space; on the island moon's pond, in the island's own
// frame (metres), so they stay put on the pond as the moon moves.
import * as THREE from 'three';
import { MOON, ISLAND_X, ISLAND_Y, ISLAND_Z, PLANET, SEA } from './world.js';

export const WAKE_N = 16;
export const wakePlanet = Array.from({ length: WAKE_N }, () => new THREE.Vector4());
export const wakePond = Array.from({ length: WAKE_N }, () => new THREE.Vector4());

const LIFE = 0.8; // s: how long a trail point lasts
const EVERY = 0.06; // s: how often one is laid down (while moving)
const trail = []; // { p: Vector3, age, pond }
let since = 0;
const at = new THREE.Vector3();
const unspin = new THREE.Quaternion();

// Where p is in the frame the water's foam is worked in.
function frame(p, pond, out) {
  if (!pond) return out.copy(p).sub(PLANET.center).setLength(PLANET.radius + SEA).add(PLANET.center);
  out.copy(p).sub(MOON.center).applyQuaternion(unspin.copy(MOON.quat).invert());
  return out.set(out.dot(ISLAND_X), out.dot(ISLAND_Y), out.dot(ISLAND_Z));
}

/** Call every frame. floating: on the water now; pos: the bird; pond: on the island moon's pond. */
export function updateWake(dt, floating, pos, pond) {
  for (const t of trail) t.age += dt;
  while (trail.length && trail[0].age > LIFE) trail.shift();
  since += dt;
  if (floating) {
    frame(pos, pond, at);
    const last = trail[trail.length - 1];
    if (since >= EVERY && (!last || last.pond !== pond || last.p.distanceTo(at) > 0.05)) {
      trail.push({ p: at.clone(), age: 0, pond });
      if (trail.length > WAKE_N - 1) trail.shift();
      since = 0;
    }
  }
  for (const list of [wakePlanet, wakePond]) for (const v of list) v.w = 0;
  if (floating) (pond ? wakePond : wakePlanet)[0].set(at.x, at.y, at.z, 1);
  trail.forEach((t, i) => (t.pond ? wakePond : wakePlanet)[i + 1].set(t.p.x, t.p.y, t.p.z, Math.max(0, 1 - t.age / LIFE)));
}

/**
 * GLSL: how far (as foam "depth", metres) point q is from the bird's wake, to be min'd with the
 * water's real depth before the shore foam is worked out. The bird's body is a ring 0.3 m round;
 * a trail point shrinks and counts as ever deeper water as it fades, so its foam thins and goes.
 */
export const WAKE_GLSL = /* glsl */ `
uniform vec4 uWake[${WAKE_N}];
float wakeDepth( vec3 q, bool level, float fade ) { // fade: how much deeper a spent point counts (the water's foam band)
  float best = 1e3;
  for ( int i = 0; i < ${WAKE_N}; i++ ) {
    vec4 k = uWake[i];
    if ( k.w <= 0.0 ) continue;
    vec3 d = q - k.xyz;
    if ( level ) d.y = 0.0; // (the pond: across its surface only)
    float out_ = length( d ) - 0.3 * k.w;
    best = min( best, max( out_, 0.0 ) * 0.6 + ( 1.0 - k.w ) * fade );
  }
  return best;
}
`;
/* ---------- The crocodile's foam ---------- */
// Its body, lying in the water, counts as shore too: a few points along it, plus a trail of where
// it has been while it moves. Its own uniform, so the bird's foam is untouched.
export const CROC_WAKE_N = 14;
export const wakeCroc = Array.from({ length: CROC_WAKE_N }, () => new THREE.Vector4());
const CROC_LIFE = 1.6; // s
const crocTrail = [];
let crocSince = 0;

/** Call every frame. body: points along it on the water (world space); centre: its middle; moving: swimming. */
export function updateCrocWake(dt, body, centre, moving) {
  for (const t of crocTrail) t.age += dt;
  while (crocTrail.length && crocTrail[0].age > CROC_LIFE) crocTrail.shift();
  crocSince += dt;
  frame(centre, false, at);
  const last = crocTrail[crocTrail.length - 1];
  if (moving && crocSince >= 0.12 && (!last || last.p.distanceTo(at) > 0.15)) {
    crocTrail.push({ p: at.clone(), age: 0 });
    if (crocTrail.length > CROC_WAKE_N - body.length) crocTrail.shift();
    crocSince = 0;
  }
  for (const v of wakeCroc) v.w = 0;
  body.forEach((b, i) => { frame(b, false, at); wakeCroc[i].set(at.x, at.y, at.z, 1); });
  crocTrail.forEach((t, i) => wakeCroc[body.length + i].set(t.p.x, t.p.y, t.p.z, Math.max(0, 1 - t.age / CROC_LIFE)));
}

/** GLSL: like wakeDepth, for the crocodile: a wider ring (its body is broad). */
export const CROC_WAKE_GLSL = /* glsl */ `
uniform vec4 uWakeCroc[${CROC_WAKE_N}];
float crocWakeDepth( vec3 q, float fade ) {
  float best = 1e3;
  for ( int i = 0; i < ${CROC_WAKE_N}; i++ ) {
    vec4 k = uWakeCroc[i];
    if ( k.w <= 0.0 ) continue;
    float out_ = length( q - k.xyz ) - 0.55 * k.w;
    best = min( best, max( out_, 0.0 ) * 0.6 + ( 1.0 - k.w ) * fade );
  }
  return best;
}
`;
if (typeof window !== 'undefined') window.wake = { wakePlanet, wakePond, trail }; // (for tests)
