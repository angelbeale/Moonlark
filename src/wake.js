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
// Where its body breaks the surface counts as shore too: its outline at the waterline, as a chain of
// points from snout to tail tip, each with the body's half-width where it crosses the water (−1
// where it doesn't: wholly under, or out of the water); foam forms round that tapered shape, so it
// bends with the tail. Behind it as it swims, a trail of fading points. Its own uniforms, so the
// bird's foam is untouched.
export const CROC_BODY_N = 19;
export const CROC_TRAIL_N = 10;
export const crocBody = Array.from({ length: CROC_BODY_N }, () => new THREE.Vector4(0, 0, 0, -1));
export const crocTrailPts = Array.from({ length: CROC_TRAIL_N }, () => new THREE.Vector4());
const CROC_LIFE = 1.6; // s
const crocTrail = [];
let crocSince = 0;

/** Call every frame (after setting crocBody). centre: its middle, on the water; moving: swimming. */
export function updateCrocTrail(dt, centre, moving) {
  for (const t of crocTrail) t.age += dt;
  while (crocTrail.length && crocTrail[0].age > CROC_LIFE) crocTrail.shift();
  crocSince += dt;
  frame(centre, false, at);
  const last = crocTrail[crocTrail.length - 1];
  if (moving && crocSince >= 0.12 && (!last || last.p.distanceTo(at) > 0.15)) {
    crocTrail.push({ p: at.clone(), age: 0 });
    if (crocTrail.length > CROC_TRAIL_N) crocTrail.shift();
    crocSince = 0;
  }
  for (const v of crocTrailPts) v.w = 0;
  crocTrail.forEach((t, i) => crocTrailPts[i].set(t.p.x, t.p.y, t.p.z, Math.max(0, 1 - t.age / CROC_LIFE)));
}

/** GLSL: like wakeDepth, for the crocodile: its outline at the waterline, and its trail. */
export const CROC_WAKE_GLSL = /* glsl */ `
uniform vec4 uCrocBody[${CROC_BODY_N}];
uniform vec4 uCrocTrail[${CROC_TRAIL_N}];
float crocWakeDepth( vec3 q, float fade ) {
  float best = 1e3;
  for ( int i = 0; i < ${CROC_BODY_N - 1}; i++ ) {
    vec4 a = uCrocBody[i], b = uCrocBody[i + 1];
    if ( a.w < 0.0 && b.w < 0.0 ) continue; // this stretch doesn't break the surface
    vec3 ab = b.xyz - a.xyz;
    float t = clamp( dot( q - a.xyz, ab ) / max( dot( ab, ab ), 1e-6 ), 0.0, 1.0 );
    float d = length( q - a.xyz - ab * t ) - mix( max( a.w, 0.0 ), max( b.w, 0.0 ), t );
    best = min( best, max( d, 0.0 ) * 0.6 );
  }
  for ( int i = 0; i < ${CROC_TRAIL_N}; i++ ) {
    vec4 k = uCrocTrail[i];
    if ( k.w <= 0.0 ) continue;
    float out_ = length( q - k.xyz ) - 0.6 * k.w;
    best = min( best, max( out_, 0.0 ) * 0.6 + ( 1.0 - k.w ) * fade );
  }
  return best;
}
`;
if (typeof window !== 'undefined') window.wake = { wakePlanet, wakePond, trail }; // (for tests)
