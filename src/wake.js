// The swimming bird's foam, drawn by the water itself with the shore's own foam (Planet.jsx's sea,
// IslandPlants.jsx's pond): the bird, and the last moment of its path behind it, count as a shore.
// Each frame the water gets WAKE_N points (xyz, and w: 1 fresh … 0 gone): the bird where it floats
// now (a ring of foam round it, moving or not) and a short trail of where it was, each fading.
// On the planet the points are in world space; on a moon's pond, in that island's own frame
// (metres), so they stay put on the pond as the moon moves. Each moon's ponds get their own list.
import * as THREE from 'three';
import { MOON, MOON2, PLANET, SEA, worldToIsland } from './world.js';

export const WAKE_N = 16;
export const wakePlanet = Array.from({ length: WAKE_N }, () => new THREE.Vector4());
export const wakePond = Array.from({ length: WAKE_N }, () => new THREE.Vector4()); // (the first moon's)
const wakePond2 = Array.from({ length: WAKE_N }, () => new THREE.Vector4());
/** The wake points for a moon's ponds. */
export const wakeFor = (moon) => (moon === MOON2 ? wakePond2 : wakePond);

const LIFE = 0.8; // s: how long a trail point lasts
const EVERY = 0.06; // s: how often one is laid down (while moving)
const trail = []; // { p: Vector3, age, pond (the moon, or null on the planet) }
let since = 0;
const at = new THREE.Vector3();

// Where p is in the frame the water's foam is worked in (pond: the moon whose pond it is, or null).
function frame(p, pond, out) {
  if (!pond) { out.copy(p).sub(PLANET.center).normalize(); return out.multiplyScalar(PLANET.radius + PLANET.sea(out)).add(PLANET.center); } // (on the water where it is: the rock planet's tide stands up to 5 m off the others' sea level, and its froth was lost: user)
  return worldToIsland(p, out, pond);
}

/** Call every frame. floating: on the water now; pos: the bird; pond: the moon whose pond it's on (or null). */
export function updateWake(dt, floating, pos, pond) {
  pond = pond || null;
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
  for (const list of [wakePlanet, wakePond, wakePond2]) for (const v of list) v.w = 0;
  const listFor = (m) => (m ? wakeFor(m) : wakePlanet);
  if (floating) listFor(pond)[0].set(at.x, at.y, at.z, 1);
  trail.forEach((t, i) => listFor(t.pond)[i + 1].set(t.p.x, t.p.y, t.p.z, Math.max(0, 1 - t.age / LIFE)));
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
export const CROC_BODY_N = 19; // (per crocodile)
export const CROC_TRAIL_N = 10; // (per crocodile)
export const CROC_MAX = 7; // crocodiles the water draws foam for (two hunters, the wanderer, two giants, two guards)
export const crocBody = Array.from({ length: CROC_BODY_N * CROC_MAX }, () => new THREE.Vector4(0, 0, 0, -1));
export const crocTrailPts = Array.from({ length: CROC_TRAIL_N * CROC_MAX }, () => new THREE.Vector4());
const CROC_LIFE = 1.6; // s
const crocTrails = Array.from({ length: CROC_MAX }, () => ({ list: [], since: 0 }));

/** Call every frame for crocodile k (after setting its crocBody points). centre: its middle, on the water; moving: swimming. */
export function updateCrocTrail(k, dt, centre, moving) {
  const tr = crocTrails[k], list = tr.list;
  for (const t of list) t.age += dt;
  while (list.length && list[0].age > CROC_LIFE) list.shift();
  tr.since += dt;
  frame(centre, null, at);
  const last = list[list.length - 1];
  if (moving && tr.since >= 0.12 && (!last || last.p.distanceTo(at) > 0.15)) {
    list.push({ p: at.clone(), age: 0 });
    if (list.length > CROC_TRAIL_N) list.shift();
    tr.since = 0;
  }
  for (let i = 0; i < CROC_TRAIL_N; i++) {
    const t = list[i], v = crocTrailPts[k * CROC_TRAIL_N + i];
    if (t) v.set(t.p.x, t.p.y, t.p.z, Math.max(0, 1 - t.age / CROC_LIFE)); else v.w = 0;
  }
}

/** GLSL: like wakeDepth, for the crocodile: its outline at the waterline, and its trail. */
export const CROC_WAKE_GLSL = /* glsl */ `
uniform vec4 uCrocBody[${CROC_BODY_N * CROC_MAX}];
uniform vec4 uCrocTrail[${CROC_TRAIL_N * CROC_MAX}];
float crocWakeDepth( vec3 q, float fade ) {
  float best = 1e3;
  for ( int i = 0; i < ${CROC_BODY_N * CROC_MAX - 1}; i++ ) {
    if ( ( i + 1 ) % ${CROC_BODY_N} == 0 ) continue; // (from one crocodile's tail to the next one's snout)
    vec4 a = uCrocBody[i], b = uCrocBody[i + 1];
    if ( a.w < 0.0 && b.w < 0.0 ) continue; // this stretch doesn't break the surface
    vec3 ab = b.xyz - a.xyz;
    float t = clamp( dot( q - a.xyz, ab ) / max( dot( ab, ab ), 1e-6 ), 0.0, 1.0 );
    float d = length( q - a.xyz - ab * t ) - mix( max( a.w, 0.0 ), max( b.w, 0.0 ), t );
    best = min( best, max( d, 0.0 ) * 0.6 );
  }
  for ( int i = 0; i < ${CROC_TRAIL_N * CROC_MAX}; i++ ) {
    vec4 k = uCrocTrail[i];
    if ( k.w <= 0.0 ) continue;
    float out_ = length( q - k.xyz ) - 0.6 * k.w;
    best = min( best, max( out_, 0.0 ) * 0.6 + ( 1.0 - k.w ) * fade );
  }
  return best;
}
`;
if (typeof window !== 'undefined') window.wake = { wakePlanet, wakePond, trail }; // (for tests)
