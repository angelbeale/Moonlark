// Shared world data: celestial bodies, terrain height functions, gravity and movement constants.
// Each body's terrain mesh, the player's ground collision and prop placement all use the
// same height function, so what you see is exactly what you walk on.
import * as THREE from 'three';
import { ISLAND, ISLAND2, ISLAND3, ISLAND_B, ISLAND_B2, ISLAND_B3, ISLAND_C, ISLAND_REACH } from './island.js';

/* ---------- Bodies ---------- */
export const SEA = 0; // planet sea level, relative to its radius
/** The sea's height over the radius along direction d, in the bird's world (PLANET.sea; the rock planet's moves: its tide). */
export const SEA_LEVEL = () => SEA;
export const PLANET_RADIUS = 100;
export const PLANET_GRAVITY = 9.8; // m/s² at the planet's surface (like Earth)
// Earth gravity at all heights (user's trial, 2026-12-16): the planet pulls PLANET_GRAVITY however
// high you are, and there's no tripling in space. Except near a moon's garden (in its beam), where the
// planet doesn't pull at all (user: diving to a moon floated down softly; like on Earth there, only the
// moon's own pull), its pull coming back between EARTH_NEAR_MOON and EARTH_FAR_MOON from the garden.
// false: the old rules (inverse square everywhere, ×3 beyond the atmosphere).
export const EARTH_GRAVITY = true;
const EARTH_NEAR_MOON = 60, EARTH_FAR_MOON = 100; // m from a moon's garden
// The moon is the floating island from the BLDG study, about 120 m long (see island.js).
export const MOON_RADIUS = 30; // a nominal size (for escape speed and the like): it's a slab, not a ball
export const MOON_REACH = ISLAND_REACH + 2; // the farthest the island reaches from its centre (the larger moon's)
export const MOON_GRAVITY = 9.8; // m/s², pulling into the slab: like Earth's (user; was 4, light on its feet, with the planet's pull against it)
export const MOON_DISTANCE = PLANET_RADIUS + 150; // center to center: its planted top about 120–145 m up
export const MOON_DIR = new THREE.Vector3(0.35, 0.8, 0.45).normalize();
// The sun circles the planet once every SUN_PERIOD seconds, on an orbit tilted like Earth's axis.
export const SUN_PERIOD = 120; // seconds per revolution (one full day/night cycle)
export const SUN_TILT = 0.4; // radians (~23°)
// Starting longitude: the game begins at night in the spawn area (user, 2026-12-17), a little after
// sunset there (the sun about 17 degrees down), so the night lasts about 45 s before dawn. (It was
// Math.atan2(120, 90): a sunny morning.)
const SUN_START = 3.9;
export const SUN_DIR = new THREE.Vector3(); // direction toward the sun, updated every frame

/** Sun direction at time t (seconds since the game started). Writes into SUN_DIR by default. */
export function sunDirectionAt(t, out = SUN_DIR) {
  const a = SUN_START + (t / SUN_PERIOD) * Math.PI * 2;
  const c = Math.cos(SUN_TILT);
  return out.set(Math.sin(a) * c, Math.sin(SUN_TILT), Math.cos(a) * c);
}
sunDirectionAt(0);

/** Shared game clock (seconds), advanced by the player's fixed-step simulation. Sun and moon both follow it. */
export const WORLD_TIME = { t: 0 };
/** What the camera is looking at: the bird (set by the player each frame; the clouds keep the way to it clear). */
export const VIEW = { target: new THREE.Vector3() };

// The moon circles the planet at half the sun's speed: one revolution every 2 × SUN_PERIOD seconds.
export const MOON_PERIOD = SUN_PERIOD * 2;
// Orbit plane: through the moon's starting position, heading "east", so it rises and sets like the sun.
const MOON_EAST = new THREE.Vector3(0, 1, 0).cross(MOON_DIR).normalize();
export const MOON_AXIS = MOON_DIR.clone().cross(MOON_EAST).normalize();
// The island's axes in the moon's own frame: its planted top (+Y) faces the planet (the moon is
// tidally locked, so it always does), its long side (+X) runs along the orbit's axis.
export const ISLAND_X = MOON_AXIS.clone();
export const ISLAND_Y = MOON_DIR.clone().negate();
export const ISLAND_Z = ISLAND_X.clone().cross(ISLAND_Y).normalize();
export const ISLAND_TO_MOON = new THREE.Matrix4().makeBasis(ISLAND_X, ISLAND_Y, ISLAND_Z);
// The second moon: on the same orbit, half a turn ahead, so it is always on the opposite side of the
// planet. Its planted top faces the planet too, its long side along the same axis.
export const MOON2_DIR = MOON_DIR.clone().negate();
const ISLAND2_Y = MOON2_DIR.clone().negate();
const ISLAND2_Z = ISLAND_X.clone().cross(ISLAND2_Y).normalize();
// The third (small) moon: on the same orbit too, a quarter turn ahead of the first, as far as it
// can be from both of the others (they're half a turn apart).
export const MOON3_DIR = MOON_DIR.clone().applyAxisAngle(MOON_AXIS, Math.PI / 2);
const ISLAND3_Y = MOON3_DIR.clone().negate();
const ISLAND3_Z = ISLAND_X.clone().cross(ISLAND3_Y).normalize();
/** Moon center at time t (the first moon's, unless another is given). Writes into out. */
export const orbitAngle = (t) => (t / MOON_PERIOD) * Math.PI * 2;
export function moonCenterAt(t, out, moon) {
  out.copy(moon ? moon.dir0 : MOON_DIR).multiplyScalar(moon?.distance ?? MOON_DISTANCE);
  if (moon?.offset) out.add(moon.offset); // (one of a pair riding together: the new world's halves)
  return out.applyAxisAngle(MOON_AXIS, orbitAngle(t));
}
/** The moon's turn at time t: it is tidally locked, turning once per orbit so its long axis stays
 * pointed along the planet's pull. Writes into out (a quaternion). */
export function moonSpinAt(t, out) {
  return out.setFromAxisAngle(MOON_AXIS, orbitAngle(t));
}

/* ---------- Jump: instant on pressing Space, to a fixed height ---------- */
export const JUMP_WALK_HEIGHT = 1; // metres
export const JUMP_RUN_HEIGHT = 3; // metres, while running (Shift)

/* ---------- Old charged-jump curve (no longer used for jumping; kept for reference) ---------- */
export const JUMP_MIN = 3;
export const JUMP_LINEAR = 6;
export const JUMP_ACCEL = 1.5;
export const jumpSpeed = (t) => JUMP_MIN + JUMP_LINEAR * t + JUMP_ACCEL * t * t;

/* ---------- Gravity boost: once past escape velocity, Space increases gravity while held ---------- */
export const GRAVITY_BOOST_RATE = 2; // multiplier gained per second held: ×3 after 1 s, ×5 after 2 s

/* ---------- Jetpack: hold F (or right mouse) to thrust ---------- */
// Thrust is always perpendicular to gravity (along the ground), never up:
// in your WASD direction, or the way you're facing if no direction is held.
export const JET_THRUST = 2.5; // m/s², WASD in the air: along the ground
export const LIFT_THRUST = 19; // m/s², Space in the air (flapping): straight up against gravity, about twice surface gravity
export const SPACE_TIME_LIMIT = 20; // seconds you can stay beyond the atmosphere before going limp
export const SPACE_RESPAWN_TIME = 60; // seconds beyond the atmosphere before you're respawned
export const CRASH_SPEED = 30; // m/s: hitting the planet's ground faster than this shatters you

/* ---------- Ground movement: speed builds the longer you hold a direction ---------- */
export const START_SPEED = 4;
export const MAX_SPEED = 10; // walking top speed
export const RUN_SPEED = 30; // running top speed (hold Shift)
export const GROUND_ACCEL = 6; // Shift (running) doubles it
export const GROUND_FRICTION = 16;
export const BRAKE = 30;
export const TURN_RATE = 6;
export const WATER_SPEED = 0.75; // running top speed multiplier in the water (25% slower)
export const WATER_WALK_SPEED = 5; // walking top speed in the water
export const WALK_SPEED = 7; // reference speed for the walk animation

/* ---------- Air: momentum carries over; drag from the planet's atmosphere only ---------- */
export const AIR_ACCEL = 3;
export const AIR_DRAG = 0.15;
export const ATMOSPHERE_HEIGHT = 600; // drag fades by ~1/3 every 600 m up (10× the original 60 m)
export const ATMOSPHERE_THICKNESS = 120; // edge of the air above the surface: glow shell, breathing, wings

/* ---------- Space: beyond the atmosphere, gravity on the player is tripled ---------- */
export const SPACE_GRAVITY_MULT = 3;
export const ATMOSPHERE_RADIUS = PLANET_RADIUS + ATMOSPHERE_THICKNESS; // 250 m from the planet's center
const SPACE_BLEND = 20; // m: ramp from ×1 to ×3 over this distance so the change isn't a jolt

/** Gravity multiplier at distance r from the planet's center (1 inside the atmosphere, 3 in space). */
export function spaceGravityFactor(r) {
  if (EARTH_GRAVITY) return 1;
  const t = Math.min(1, Math.max(0, (r - ATMOSPHERE_RADIUS) / SPACE_BLEND));
  return 1 + (SPACE_GRAVITY_MULT - 1) * t;
}

/* ---------- Helpers ---------- */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const randomUnit = (r) => {
  const z = r() * 2 - 1;
  const t = r() * Math.PI * 2;
  const s = Math.sqrt(1 - z * z);
  return new THREE.Vector3(s * Math.cos(t), s * Math.sin(t), z);
};

export function makeWaves(seed, count, f0, df, a0) {
  const r = rng(seed);
  return Array.from({ length: count }, (_, i) => {
    const k = randomUnit(r).multiplyScalar(f0 + i * df);
    return { kx: k.x, ky: k.y, kz: k.z, a: a0 / (1 + i * 0.55), p: r() * Math.PI * 2 };
  });
}

const sumWaves = (waves, d) => {
  let h = 0;
  for (const w of waves) h += w.a * Math.sin(d.x * w.kx + d.y * w.ky + d.z * w.kz + w.p);
  return h;
};

/* ---------- Terrain height functions (input: unit direction from the body's center) ---------- */
// Broad landforms, plus finer waves that ruffle the coastlines into coves, spits and islets.
export const PLANET_WAVES = [...makeWaves(42, 18, 3, 1.1, 4.8), ...makeWaves(91, 14, 26, 3.2, 0.7)]; // also compiled into GLSL (canopy.js)
export const PLANET_BASE_HEIGHT = 2.9;
// Craters left where the bird crashed (added at run time by Craters.jsx): a bowl with a raised rim.
export const CRATERS = []; // { dir (unit), radius, depth, rim } in metres
export function craterProfile(rho, c) {
  const x = rho / c.radius;
  const w = (rho - c.radius) / (c.radius * 0.35);
  let h = c.rim * Math.exp(-w * w);
  if (x < 1) h -= c.depth * (1 - x * x);
  return h;
}
export function craterHeight(d) {
  let h = 0;
  for (const c of CRATERS) {
    const dx = d.x - c.dir.x, dy = d.y - c.dir.y, dz = d.z - c.dir.z;
    const rho = Math.sqrt(dx * dx + dy * dy + dz * dz) * PLANET_RADIUS;
    if (rho < c.radius * 2.5) h += craterProfile(rho, c);
  }
  return h;
}
/*
 * Shore types: a slow pattern splits the coastline into about a third each of sandy beach,
 * steep rocky cliff and vegetated shore (planting down to the water). Also compiled into GLSL
 * (canopy.js) so the water's depth colours match the cliffs.
 */
const SHORE_LOW = -0.315, SHORE_HIGH = 0.166, SHORE_BLEND = 0.07; // thirds of the coastline
export const shoreNoise = (d) => Math.sin(d.x * 3.1 + 0.5) * Math.sin(d.z * 2.7 + 1.2) + 0.5 * Math.sin(d.y * 4.3 + 2.0 + d.x * 1.3);
const step01 = (x, a, b) => THREE.MathUtils.smoothstep(x, a, b);
const BEACH_B = { band: 3, flat: 0.75, cliff: 0.45 };
/** { beach, cliff, veg }: how much of each shore type a direction has (they sum to 1). */
export function shoreType(d) {
  const n = shoreNoise(d);
  const beach = 1 - step01(n, SHORE_LOW - SHORE_BLEND, SHORE_LOW + SHORE_BLEND);
  const cliff = step01(n, SHORE_HIGH - SHORE_BLEND, SHORE_HIGH + SHORE_BLEND);
  return { beach, cliff, veg: Math.max(0, 1 - beach - cliff) };
}
export const SHORE_GLSL = /* glsl */ `
float shoreCliff( vec3 d ) {
  float n = sin( d.x * 3.1 + 0.5 ) * sin( d.z * 2.7 + 1.2 ) + 0.5 * sin( d.y * 4.3 + 2.0 + d.x * 1.3 );
  return smoothstep( ${(SHORE_HIGH - SHORE_BLEND).toFixed(4)}, ${(SHORE_HIGH + SHORE_BLEND).toFixed(4)}, n );
}
float shoreShapeK( float h, vec3 d, float k ) {
  float c = shoreCliff( d ) * k;
  if ( c <= 0.0 ) return h;
  float v = 0.5 + 0.5 * sin( d.x * 11.0 + d.y * 7.0 + 1.3 ) * sin( d.z * 9.0 - d.x * 5.0 + 0.4 );
  float w = 0.5 + 0.5 * sin( d.y * 19.0 + d.z * 13.0 + 2.1 ) * sin( d.x * 17.0 - d.z * 7.0 + 0.9 );
  float rise = 2.6 + 2.2 * w + 1.0 * sin( d.x * 37.0 + d.z * 23.0 ) * sin( d.y * 31.0 - d.x * 19.0 );
  float steep = 1.0 + 2.2 * v;
  if ( h <= 0.0 ) return h - c * 2.5 * smoothstep( 0.0, 0.6 + 0.9 * v, -h );
  float slope1 = smoothstep( 0.0, steep, h );
  float tiered = 0.55 * smoothstep( 0.0, 0.4 * steep, h ) + 0.45 * smoothstep( 0.6 * steep, 1.3 * steep, h );
  float ledge = smoothstep( 0.35, 0.75, 0.5 + 0.5 * sin( d.x * 23.0 - d.y * 17.0 + 0.7 ) * sin( d.z * 21.0 + d.y * 5.0 ) );
  return h + c * rise * mix( slope1, tiered, ledge );
}
float shoreShape( float h, vec3 d ) { return shoreShapeK( h, d, 1.0 ); }
float shoreShapeB( float h, vec3 d ) { // (world.js shoreShapeB)
  float c = shoreCliff( d ), a = abs( h );
  if ( a < ${BEACH_B.band.toFixed(3)} ) h *= 1.0 - ( 1.0 - c ) * ${BEACH_B.flat.toFixed(3)} * ( 1.0 - smoothstep( 0.0, ${BEACH_B.band.toFixed(3)}, a ) );
  return shoreShapeK( h, d, ${BEACH_B.cliff.toFixed(3)} );
}
`;
/**
 * Cliff shores: the land climbs 1.5–6 m from the water and the seabed drops away below. Along the
 * coast the height, how sharply it climbs and whether it climbs in one slope or two (with a ledge
 * between) all wander, so it reads as worn rock rather than one even wall. Same as SHORE_GLSL.
 */
function shoreShape(h, d, k = 1) {
  const c = shoreType(d).cliff * k;
  if (c <= 0) return h;
  const v = 0.5 + 0.5 * Math.sin(d.x * 11 + d.y * 7 + 1.3) * Math.sin(d.z * 9 - d.x * 5 + 0.4); // gentle … sharp
  const w = 0.5 + 0.5 * Math.sin(d.y * 19 + d.z * 13 + 2.1) * Math.sin(d.x * 17 - d.z * 7 + 0.9); // low … high
  const rise = 2.6 + 2.2 * w + 1.0 * Math.sin(d.x * 37 + d.z * 23) * Math.sin(d.y * 31 - d.x * 19); // an uneven top
  const steep = 1.0 + 2.2 * v; // how much of the land's own rise the climb is spread over
  if (h <= 0) return h - c * 2.5 * step01(-h, 0, 0.6 + 0.9 * v);
  const slope1 = step01(h, 0, steep);
  const tiered = 0.55 * step01(h, 0, 0.4 * steep) + 0.45 * step01(h, 0.6 * steep, 1.3 * steep); // a ledge partway up
  const ledge = step01(0.5 + 0.5 * Math.sin(d.x * 23 - d.y * 17 + 0.7) * Math.sin(d.z * 21 + d.y * 5), 0.35, 0.75);
  return h + c * rise * (slope1 + (tiered - slope1) * ledge);
}
/*
 * The new world's shores (user: too much of it was steep; some beach): where it isn't cliff, the ground
 * near the water is flattened (its slope cut to 1 - flat at the waterline, easing back to the land's
 * own by band m up or down), so it shelves gently into the sea as beach; and its cliffs climb only
 * cliff of the height they do here. Same as SHORE_GLSL's shoreShapeB.
 */
function shoreShapeB(h, d, calm = 0) {
  const c = shoreType(d).cliff * (1 - calm), a = Math.abs(h);
  if (a < BEACH_B.band) h *= 1 - (1 - c) * BEACH_B.flat * (1 - step01(a, 0, BEACH_B.band));
  return shoreShape(h, d, BEACH_B.cliff * (1 - calm));
}
/** The planet's ground as the waves and shores make it (before the giant's pond is deepened). */
const rawHeight = (d) => shoreShape(PLANET_BASE_HEIGHT + sumWaves(PLANET_WAVES, d), d);

/*
 * The giant's pond, deepened (user, 2026-12-16): deep enough all through for the giant to lurk
 * unseen, without moving its shore. Over the pond's water only, the floor is lowered where it's
 * shallower than POND_MIN_DEPTH, that minimum ramping in from nothing at the water's edge to the full
 * depth POND_RAMP in from it; deeper water is left as it is (so its deepest point, the giant's
 * nest, stays where it was). Worked out on a 1.5 m latitude-longitude grid (the same as pool.js
 * finds the pond on) and smoothed between its points. The sea's shader reads the same grid
 * (DEEPEN_TEXTURE) to see the water's real depth.
 */
const POND_MIN_DEPTH = 5; // m
const POND_HALF = 0.5; // ...and then only this share of that lowering (user: halfway between the old pond and the full deepening)
const POND_RAMP = 4; // m in from the water's edge (a steeper bank under the water; the shore itself stays put)
const DEEP_STEP = 1.5 / PLANET_RADIUS;
const DEEP_NLAT = Math.round(Math.PI / DEEP_STEP), DEEP_NLON = Math.round((2 * Math.PI) / DEEP_STEP);
let DEEPEN = null; // { E: lowering per grid point (m), cap: { dir, cos } around the pond }
function deepenField() {
  if (DEEPEN) return DEEPEN;
  const NLAT = DEEP_NLAT, NLON = DEEP_NLON, N = NLAT * NLON;
  const dirOf = (c, out) => {
    const i = Math.floor(c / NLON), j = c % NLON, lat = -Math.PI / 2 + ((i + 0.5) * Math.PI) / NLAT, lon = ((j + 0.5) / NLON) * 2 * Math.PI;
    return out.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
  };
  const v = new THREE.Vector3(), w = new THREE.Vector3();
  const depth = new Float32Array(N);
  for (let c = 0; c < N; c++) depth[c] = SEA - rawHeight(dirOf(c, v));
  // The largest body of water (as pool.js finds it).
  const label = new Int32Array(N).fill(-1);
  let bestId = -1, bestArea = 0, id = 0;
  for (let s0 = 0; s0 < N; s0++) {
    if (label[s0] >= 0 || depth[s0] <= 0.3) continue;
    let area = 0;
    const stack = [s0];
    label[s0] = id;
    while (stack.length) {
      const c = stack.pop(), i = Math.floor(c / NLON), j = c % NLON;
      area += Math.cos(-Math.PI / 2 + ((i + 0.5) * Math.PI) / NLAT);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di;
        if (a < 0 || a >= NLAT) continue;
        const k = a * NLON + ((j + dj + NLON) % NLON);
        if (label[k] < 0 && depth[k] > 0.3) { label[k] = id; stack.push(k); }
      }
    }
    if (area > bestArea) { bestArea = area; bestId = id; }
    id++;
  }
  // How far in from the water's edge each of its points is: a spread inward from the dry ground
  // round it, by the true distance between neighbouring points.
  const inward = new Float32Array(N).fill(Infinity);
  const queue = [];
  for (let c = 0; c < N; c++) if (label[c] !== bestId) { inward[c] = 0; }
  for (let c = 0; c < N; c++) {
    if (label[c] !== bestId) continue;
    const i = Math.floor(c / NLON), j = c % NLON;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di;
      if (a < 0 || a >= NLAT) continue;
      if (label[a * NLON + ((j + dj + NLON) % NLON)] !== bestId) { inward[c] = 0.75; queue.push(c); break; } // (half a step in)
    }
  }
  for (let qi = 0; qi < queue.length; qi++) {
    const c = queue[qi], i = Math.floor(c / NLON), j = c % NLON;
    dirOf(c, v);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const a = i + di;
      if ((!di && !dj) || a < 0 || a >= NLAT) continue;
      const k = a * NLON + ((j + dj + NLON) % NLON);
      if (label[k] !== bestId) continue;
      const dd = inward[c] + v.angleTo(dirOf(k, w)) * PLANET_RADIUS;
      if (dd < inward[k]) { inward[k] = dd; queue.push(k); }
    }
  }
  const E = new Float32Array(N);
  const centre = new THREE.Vector3();
  for (let c = 0; c < N; c++) {
    if (label[c] !== bestId) continue;
    const goal = POND_MIN_DEPTH * THREE.MathUtils.smoothstep(inward[c], 0.75, POND_RAMP);
    E[c] = POND_HALF * Math.max(0, goal - depth[c]);
    centre.add(dirOf(c, v));
  }
  centre.normalize();
  let cos = 1;
  for (let c = 0; c < N; c++) if (E[c] > 0) cos = Math.min(cos, dirOf(c, v).dot(centre));
  DEEPEN = { E, cap: { dir: centre, cos: Math.cos(Math.acos(cos) + 3 * DEEP_STEP) } };
  return DEEPEN;
}
/** How much the giant's pond's floor is lowered under direction d (m; 0 everywhere else). */
export function pondDeepening(d) {
  const { E, cap } = deepenField();
  if (d.x * cap.dir.x + d.y * cap.dir.y + d.z * cap.dir.z < cap.cos) return 0;
  const fi = ((Math.asin(Math.max(-1, Math.min(1, d.y))) + Math.PI / 2) / Math.PI) * DEEP_NLAT - 0.5;
  const fj = ((((Math.atan2(d.z, d.x) + 2 * Math.PI) % (2 * Math.PI)) / (2 * Math.PI)) * DEEP_NLON) - 0.5;
  const i0 = Math.max(0, Math.min(DEEP_NLAT - 1, Math.floor(fi))), i1 = Math.min(DEEP_NLAT - 1, i0 + 1), ti = Math.max(0, Math.min(1, fi - i0));
  const j0f = Math.floor(fj), tj = fj - j0f, j0 = ((j0f % DEEP_NLON) + DEEP_NLON) % DEEP_NLON, j1 = (j0 + 1) % DEEP_NLON;
  const at = (i, j) => E[i * DEEP_NLON + j];
  return (at(i0, j0) * (1 - tj) + at(i0, j1) * tj) * (1 - ti) + (at(i1, j0) * (1 - tj) + at(i1, j1) * tj) * ti;
}
/** The deepening as a texture (latitude down v, longitude across u, 0–255 for 0–POND_MIN_DEPTH m), for the sea's shader. */
let deepenTexture = null;
export function DEEPEN_TEXTURE() {
  if (deepenTexture) return deepenTexture;
  const { E } = deepenField();
  const data = new Uint8Array(E.length);
  for (let c = 0; c < E.length; c++) data[c] = Math.round(Math.min(1, E[c] / POND_MIN_DEPTH) * 255);
  deepenTexture = new THREE.DataTexture(data, DEEP_NLON, DEEP_NLAT, THREE.RedFormat, THREE.UnsignedByteType);
  deepenTexture.wrapS = THREE.RepeatWrapping;
  deepenTexture.magFilter = deepenTexture.minFilter = THREE.LinearFilter;
  deepenTexture.needsUpdate = true;
  return deepenTexture;
}
export const DEEPEN_SCALE = POND_MIN_DEPTH; // (the texture's 1 in metres)

/** The planet's ground under ground in the old way (no pond deepening): for things placed by the shape it had (flora, the marsh). */
export const PLANET_RAW_HEIGHT = (d) => rawHeight(d) + (CRATERS.length ? craterHeight(d) : 0);
const plainHeight = (d) => rawHeight(d) - pondDeepening(d) + (CRATERS.length ? craterHeight(d) : 0);
/** The ground without the openings' funnels (for things placed before it was there: flora.js's loose rock). */
export const PLANET_PLAIN_HEIGHT = plainHeight;

/*
 * The openings (user): at the deepest point of every large pond the floor rounds over a lip into an
 * opening, and through it lies a pond of the new world (WORLD_B: another planet with its own land, in
 * the same space, drawn on a layer of its own), where the floor carries on with "down" the other way.
 * Each opening is paired with one in the other world; p.mat carries a point across, from this side's
 * frame (a, b, u) to the other's, turned over (u to -u, and so b too, so it's a turn, not a mirror).
 * Portal.jsx draws each opening as a window onto the other world, and Player.jsx carries the bird
 * (and the camera) across when it passes the opening's plane.
 *   The lip: from the waist (vertical there, so the other side's lip carries on smoothly) curving out
 * to the lip ring, drawn on its own (Portal.jsx) over the ground, which runs just under it and blends
 * back into the pond floor by its reach. Not round (user: irregular): waist, lip and reach all scale
 * with the angle round the axis, each pair of openings by its own waves.
 */
const PORTAL_DEPTH = 16; // m below sea level: the opening's plane
const PORTAL_WAIST = 10; // m: the opening's radius (before its shape)
const PORTAL_LIP = 22; // m from the axis: the lip ring's outer edge
const PORTAL_LIP_UP = 6; // m over the plane there
const PORTAL_REACH = 36; // m: back to the pond floor by here
const LARGE_POND = 5000; // m²: a pond this big gets an opening
// The pull under water fades to nothing at the opening's plane, over this far either side (user: the
// buoyancy you dive against on this side turns into the far side's, lifting you to its surface).
const PORTAL_CALM = 6; // m
const PORTAL_STILL = 0.2; // the least of the pull felt there (none at all would leave you hanging)
const PORTAL_SHAPE = [[0.16, 2], [0.1, 3], [0.06, 5], [0.04, 7]]; // (amount, waves round)
const PORTAL_KMAX = 1 + PORTAL_SHAPE.reduce((s, [k]) => s + k, 0);
const PORTAL_SHORE = 3; // m: an opening's lip ring stays this far inside its pond's shore (user: shores untouched)
// (User: much bigger, in whatever way fits: each pair takes the shape of its two ponds, stretched along
// them, with a narrower rim than at first.)
const PORTAL_RIM = 1.12; // (user: thin) the lip ring's distance from the axis, over the opening's
const PORTAL_REACH_K = 2.2; // and the reach's
const PORTAL_FIT_N = 96; // directions round the middle measured
// (User: an island in each opening, standing up out of the water on both sides, through the plane.)
const PORTAL_ISLE = 0.8; // its radius at the plane, over the opening's (user: almost all of it; its own outline)
const PORTAL_ISLE_GAP = 4; // m of water at least between it and the opening's edge, to swim through
const PORTAL_ISLE_UP = 3; // m over the sea at its top
const PORTAL_SHELF = 3.5; // m under the sea: the shelf it stands on (user: not just a cliff), deepening by PORTAL_SHELF_DROP at its edge
const PORTAL_SHELF_DROP = 2.5;
const MARSH_ISLE_TOP = -0.22; // m: the top of an island dressed as the marsh, mostly just under the water
const PORTAL_TOP = 1; // m over the sea: its land, one low, nearly flat top (user: like the moons, not a hill)
/** Smooth noise over a plane (0–1, a lump per unit), and three layers of it (about 0–1). */
const hash2 = (x, y, s) => { let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1440662683); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
function lumps2(x, y, s) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, f = (t) => t * t * (3 - 2 * t), a = f(u), b = f(v);
  const p = hash2(i, j, s), q = hash2(i + 1, j, s), r = hash2(i, j + 1, s), w = hash2(i + 1, j + 1, s);
  return p + (q - p) * a + (r - p) * b + (p - q - r + w) * a * b;
}
const fbm2 = (x, y, s) => (lumps2(x, y, s) * 0.55 + lumps2(x * 2.1 + 5.2, y * 2.1 - 1.7, s + 1) * 0.3 + lumps2(x * 4.3 - 3.1, y * 4.3 + 7.3, s + 2) * 0.15);
const PORTAL_WOBBLE = 0.1; // how much of the fit the outline's own waves may take back (irregular)
/** How far the shore is from u, in each of PORTAL_FIT_N directions round it (from a, toward b). */
function shoreRoom(u, height, others = []) {
  const a = new THREE.Vector3(0, 1, 0).cross(u).normalize(), b = new THREE.Vector3().crossVectors(u, a), d = new THREE.Vector3();
  // (Nor more than halfway to another opening, less a strip of ground for both rims: where two
  // ponds are one water, the two openings' rims grew into each other (user: a stripe across one).)
  const near = others.map((m) => { const D = u.angleTo(m) * PLANET_RADIUS; return { D, phi: Math.atan2(m.dot(b), m.dot(a)) }; }).filter((o) => o.D < 320);
  const out = new Float32Array(PORTAL_FIT_N);
  for (let i = 0; i < PORTAL_FIT_N; i++) {
    const th = (i / PORTAL_FIT_N) * Math.PI * 2;
    let r = 1;
    for (; r < 160; r += 1) {
      d.copy(u).multiplyScalar(PLANET_RADIUS).addScaledVector(a, Math.cos(th) * r).addScaledVector(b, Math.sin(th) * r).normalize();
      if (height(d) > SEA - 1) break;
    }
    for (const { D, phi } of near) {
      const c = Math.cos(th - phi);
      if (c > 0.05) r = Math.min(r, (D / 2 + PORTAL_SHORE - 2) / c); // (the rim ends PORTAL_SHORE in from this: 2 m short of halfway)
    }
    out[i] = r;
  }
  return out;
}
const fitAt = (arr, th) => { // (arr round the circle, read at angle th, in between linearly)
  const n = arr.length, x = ((((th / (Math.PI * 2)) * n) % n) + n) % n, i = Math.floor(x), t = x - i;
  return arr[i] * (1 - t) + arr[(i + 1) % n] * t;
};
/**
 * One pair's opening radius (at the plane) in each direction, fitting both ponds: roomA read from
 * A's frame, roomB from B's (whose frame, once linked, is turned by turnB and read the other way
 * round, linkPortals). The turn chosen lines the two ponds up for the most room.
 */
function fitPair(roomA, roomB, shape) {
  const n = PORTAL_FIT_N, rp = PLANET_RADIUS + SEA - PORTAL_DEPTH, toPlane = rp / (PLANET_RADIUS + SEA);
  const fitOf = (room) => Float32Array.from(room, (r) => Math.max(1, ((r - PORTAL_SHORE) * toPlane) / PORTAL_RIM));
  const fa = fitOf(roomA), fb = fitOf(roomB);
  let best = -1, turn = 0, prof = null;
  for (let k = 0; k < n; k++) {
    const phi = (k / n) * Math.PI * 2, p = new Float32Array(n);
    let area = 0;
    for (let i = 0; i < n; i++) { const th = (i / n) * Math.PI * 2; p[i] = Math.min(fa[i], fitAt(fb, phi - th)); area += p[i] * p[i]; }
    if (area > best) { best = area; turn = phi; prof = p; }
  }
  // Smooth, never past the fit: the least over a window, then averaged over the same window.
  const w = 6, lo = new Float32Array(n), sm = new Float32Array(n);
  for (let i = 0; i < n; i++) { let m = Infinity; for (let j = -w; j <= w; j++) m = Math.min(m, prof[(i + j + n) % n]); lo[i] = m; }
  for (let i = 0; i < n; i++) { let t = 0; for (let j = -w; j <= w; j++) t += lo[(i + j + n) % n]; sm[i] = t / (2 * w + 1); }
  // Its own waves (irregular), only ever taking a little back.
  for (let i = 0; i < n; i++) {
    const th = (i / n) * Math.PI * 2;
    let k = 0;
    for (let j = 0; j < PORTAL_SHAPE.length; j++) k += PORTAL_SHAPE[j][0] * Math.sin(PORTAL_SHAPE[j][1] * th + shape[j]);
    sm[i] *= 1 - PORTAL_WOBBLE * (0.5 + (0.5 * k) / (PORTAL_KMAX - 1));
  }
  return { profile: sm, turn };
}
/**
 * How big an opening at u can be, as a share of the full size (at most 1): its lip ring, at its widest,
 * stays PORTAL_SHORE inside the shore all round (the water at least 1 m deep). Beyond the ring the
 * ground only eases back where the water is deep (portalCut), so the shore, its froth and what grows
 * on it are as they were.
 */
function portalRoom(u, height) {
  const a = new THREE.Vector3(0, 1, 0).cross(u).normalize(), b = new THREE.Vector3().crossVectors(u, a), d = new THREE.Vector3();
  let room = Infinity;
  for (let i = 0; i < 64; i++) {
    const th = (i / 64) * Math.PI * 2;
    for (let r = 1; r < 80; r += 1) {
      d.copy(u).multiplyScalar(PLANET_RADIUS).addScaledVector(a, Math.cos(th) * r).addScaledVector(b, Math.sin(th) * r).normalize();
      if (height(d) > SEA - 1) { room = Math.min(room, r); break; }
    }
  }
  // (The ring is measured at the opening's plane, deeper: seen from the centre it spreads wider up at the surface.)
  return Math.min(1, Math.max(0, room - PORTAL_SHORE) / ((PORTAL_LIP * PORTAL_KMAX * (PLANET_RADIUS + SEA)) / (PLANET_RADIUS + SEA - PORTAL_DEPTH)));
}

/**
 * Bodies of water on a 1.5 m latitude-longitude grid (joined up by flood fill), largest first:
 * { area (m²), dir (its deepest point), depth (m), middle (the point farthest from its shore) }.
 */
export function waterBodies(height) {
  const step = 1.5 / PLANET_RADIUS, NLAT = Math.round(Math.PI / step), NLON = Math.round((2 * Math.PI) / step);
  const dirOf = (c, o) => {
    const i = Math.floor(c / NLON), j = c % NLON, lat = -Math.PI / 2 + ((i + 0.5) * Math.PI) / NLAT, lon = ((j + 0.5) / NLON) * 2 * Math.PI;
    return o.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
  };
  const v = new THREE.Vector3(), depth = new Float32Array(NLAT * NLON);
  for (let c = 0; c < depth.length; c++) depth[c] = SEA - height(dirOf(c, v));
  const label = new Int32Array(depth.length).fill(-1), out = [];
  for (let s = 0; s < depth.length; s++) {
    if (label[s] >= 0 || depth[s] <= 0.3) continue;
    let area = 0, deep = s;
    const stack = [s], id = out.length;
    label[s] = id;
    while (stack.length) {
      const c = stack.pop(), i = Math.floor(c / NLON), j = c % NLON;
      area += Math.cos(-Math.PI / 2 + ((i + 0.5) * Math.PI) / NLAT) * 2.25;
      if (depth[c] > depth[deep]) deep = c;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di;
        if (a < 0 || a >= NLAT) continue;
        const k = a * NLON + ((j + dj + NLON) % NLON);
        if (label[k] < 0 && depth[k] > 0.3) { label[k] = id; stack.push(k); }
      }
    }
    out.push({ area, dir: dirOf(deep, new THREE.Vector3()), depth: depth[deep], best: -1 });
  }
  // Each water cell's distance (in steps) from the nearest shallows (under 1 m deep), spreading out
  // from them a cell at a time; each body's middle, the cell farthest from them.
  const far = new Int32Array(depth.length).fill(-1), queue = [];
  for (let c = 0; c < depth.length; c++) if (depth[c] <= 1) { far[c] = 0; queue.push(c); }
  for (let q = 0; q < queue.length; q++) {
    const c = queue[q], i = Math.floor(c / NLON), j = c % NLON;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di;
      if (a < 0 || a >= NLAT) continue;
      const k = a * NLON + ((j + dj + NLON) % NLON);
      if (far[k] < 0) { far[k] = far[c] + 1; queue.push(k); }
    }
  }
  for (let c = 0; c < depth.length; c++) {
    const w = out[label[c]];
    if (w && (w.best < 0 || far[c] > far[w.best])) w.best = c;
  }
  for (const w of out) w.middle = dirOf(w.best, new THREE.Vector3());
  return out.sort((a, b) => b.area - a.area);
}

/**
 * An opening at direction u (frame a, b, u; shape: its waves' phases). Paired by linkPortals.
 * own: the phases of its island's own shape, above the column it shares with its pair (the new
 * world's differ, so the two halves aren't mirror images: user).
 */
function makePortal(u, shape, profile, turn = 0, own = shape, bare = false) {
  const WAIST = Math.max(...profile), size = WAIST / PORTAL_WAIST; // (WAIST: its widest; the outline, scale(th) of that)
  const LIP = WAIST * PORTAL_RIM, REACH = WAIST * PORTAL_REACH_K, LIP_UP = Math.min(PORTAL_LIP_UP * 1.5, 0.5 * (LIP - WAIST));
  const a = new THREE.Vector3(0, 1, 0).cross(u).normalize().applyAxisAngle(u, turn);
  const b = new THREE.Vector3().crossVectors(u, a);
  const rp = PLANET_RADIUS + SEA - PORTAL_DEPTH;
  const C = u.clone().multiplyScalar(rp);
  const t = new THREE.Vector3();
  const cos = Math.cos(Math.atan(REACH / rp)), COS_LIP = Math.cos(Math.atan((LIP + 2) / rp));
  const scale = (th) => fitAt(profile, th) / WAIST;
  // The island's humps of land (isleZ): where, how big, which way they're drawn out (the same for both of a pair).
  const MEAN_W = profile.reduce((s, v) => s + v, 0) / profile.length, meanR = PORTAL_ISLE * MEAN_W, SEED = Math.round(own[0] * 1000);
  const HUMP_L = 1.3, HUMP_C = Math.cos(own[2]), HUMP_S = Math.sin(own[2]);
  const LAND_R0 = 0.26 * meanR, LAND_R1 = 0.6 * meanR, LAND_R2 = 0.8 * meanR; // (flat top to here, beach to here, shelf by here)
  const H1 = [Math.cos(own[1]) * 0.15 * meanR, Math.sin(own[1]) * 0.15 * meanR];
  // (The island's outline from phases ph: its own (own) above, the pair's shared one (shape) for the column.)
  const isleOf = (th, ph) => {
    if (bare) return 0; // (no island: open water right across)
    const w = WAIST * scale(th);
    const k = 1 + 0.13 * Math.sin(2 * th + ph[3]) + 0.1 * Math.sin(3 * th + ph[2]) + 0.07 * Math.sin(5 * th + ph[1]) + 0.05 * Math.sin(8 * th + ph[0]) + 0.03 * Math.sin(13 * th + ph[2] * 2);
    return Math.max(0, Math.min(PORTAL_ISLE * (0.5 * w + 0.5 * MEAN_W) * k, w - PORTAL_ISLE_GAP));
  };
  const P = {
    u, a, b, C, rp, shape, scale, bare,
    waist: WAIST, lip: LIP, reach: REACH, cos, size,
    mat: new THREE.Matrix4(), rot: new THREE.Matrix3(), world: null, other: null,
    /** Carried across to the other world (in place): a point, and a direction. */
    point: (p) => p.applyMatrix4(P.mat),
    vector: (v) => v.applyMatrix3(P.rot),
    /** The angle round the opening's axis (0 along a, a quarter turn along b). */
    angle: (p) => { t.copy(p).sub(C); return Math.atan2(t.dot(b), t.dot(a)); },
    /** The opening's radius at angle th. */
    waistAt: (th) => WAIST * scale(th),
    /** Is p within margin of the opening, seen along its axis? */
    inside: (p, margin) => P.across(p) < P.waistAt(P.angle(p)) + margin,
    /** How much of the pull is felt under water here: least at the opening's plane (see PORTAL_CALM). */
    calm: (p) => {
      t.copy(p).sub(C);
      const h = t.dot(u);
      if (h > PORTAL_CALM || t.addScaledVector(u, -h).length() > LIP) return 1;
      return PORTAL_STILL + (1 - PORTAL_STILL) * THREE.MathUtils.smoothstep(Math.abs(h), 0, PORTAL_CALM);
    },
    /** The island's radius at the plane at angle th, and the middle of the water round it there. */
    // (Its shelf's edge: its own wobbly outline, only partly following the opening's (user: not tracing
    // it); beneath, the rock tucks back to a narrower stem where it meets the other side's.)
    isleAt: (th) => isleOf(th, own),
    // (The column: the same on both sides, so the two halves meet; kept well inside either's own outline.)
    stemAt: (th) => Math.min(isleOf(th, shape) * (0.5 + 0.06 * Math.sin(3 * th + shape[1]) + 0.04 * Math.sin(7 * th + shape[3])), 0.85 * Math.min(isleOf(th, shape), P.isleAt(th), P.other ? P.other.isleAt(th) : Infinity)),
    ringAt: (th) => 0.5 * (P.isleAt(th) + WAIST * scale(th)),
    /** The underside of its shelf, rho from the axis (between the stem and the edge): from the plane at
     * the stem up to just under the top at the edge, where the shelf thins to nothing. */
    isleUnder: (rho, th) => {
      const S = P.stemAt(th), E = P.isleAt(th), t = Math.min(1, Math.max(0, (rho - S) / Math.max(E - S, 1e-3)));
      return Math.max(0, P.isleZ(E * 0.9999, th) - 0.35) * Math.sqrt(t);
    },
    /** The island's height over the plane, rho from the axis at angle th (user: natural, not an
     * extrusion): a rough shelf under the water, out of which one or two low humps of land rise, their
     * shores wherever they come up through the sea; only at its very edge, deep down, a drop to the
     * plane (upright there, meeting the other side's). */
    isleZ: (rho, th) => {
      const ri = P.isleAt(th), s = Math.min(1, rho / Math.max(ri, 1e-3)), sm = THREE.MathUtils.smoothstep;
      const x = rho * Math.cos(th), y = rho * Math.sin(th);
      // (One piece of land (user): drawn out one way, its outline wobbling; flat on top, a long gentle
      // beach, then down to the rough shelf.)
      const dx = x - H1[0], dy = y - H1[1], u1 = dx * HUMP_C + dy * HUMP_S, u2 = dy * HUMP_C - dx * HUMP_S;
      const ang = Math.atan2(u2, u1);
      const wob = 1 + 0.36 * (fbm2(Math.cos(ang) * 1.3 + own[0], Math.sin(ang) * 1.3 + own[1], SEED + 7) - 0.5);
      const dist = Math.hypot(u1 / HUMP_L, u2 * HUMP_L) / wob;
      const rough = fbm2(x / 9 + own[0], y / 9 + own[1], SEED) - 0.5; // (lumps some 9 m across, and smaller on them)
      let rel = PORTAL_TOP + 0.35 * rough;
      // (Dressed as the marsh (user 2026-12-26: swampy, more water over it): its top just under the water,
      // low hummocks breaking the surface here and there, one small rise in the middle for its tree.)
      if (P.other?.world?.key === 'C') rel = MARSH_ISLE_TOP + 0.9 * rough + 0.55 * (1 - sm(dist, 0.03 * meanR, 0.12 * meanR));
      rel += (-0.8 - rel) * sm(dist, LAND_R0, LAND_R1); // (the beach)
      rel += (-PORTAL_SHELF + 2 * rough - rel) * sm(dist, LAND_R1, LAND_R2); // (the shelf)
      rel -= PORTAL_SHELF_DROP * sm(s, 0.55, 1); // (sloping away to its edge)
      const sea = Math.sqrt((PLANET_RADIUS + SEA) ** 2 - rho * rho) - rp; // (the sea's height over the plane, rho out)
      return Math.max(1, sea + rel + (P.lift ?? 0)); // (lift: an island in a tide's reach stands higher, flooding only near high water)
    },
    /** Is direction d over the opening or its rim (out to the lip ring, and margin m more)? Nothing
     * is planted there. (Not the whole reach, where the ground eases back to the pond floor: since
     * the openings grew that took in the slopes round their ponds, and stripped them bare.) */
    covers: (d, m = 2) => {
      const c = d.x * u.x + d.y * u.y + d.z * u.z;
      if (c < COS_LIP) return false;
      const tan = Math.sqrt(Math.max(0, 1 - c * c)) / c, th = Math.atan2(d.dot(b), d.dot(a));
      return rp * tan < LIP * scale(th) + m;
    },
    /** How far p is above the opening's plane (negative: past it). */
    above: (p) => t.copy(p).sub(C).dot(u),
    /** How far p is from the opening's axis. */
    across: (p) => { t.copy(p).sub(C); return t.addScaledVector(u, -t.dot(u)).length(); },
    /** The lip's height over the plane, rho metres from the axis at angle th (rho at least the waist
     * there): rising steeply from the plane at the waist (so it meets the other side's), uneven. */
    lipAt: (rho, th) => {
      const k = scale(th), w = WAIST * k, l = LIP * k;
      const s = Math.sqrt(Math.min(1, Math.max(0, rho - w) / (l - w)));
      const bumps = 0.9 * s * (1 - s) * (Math.sin(7 * th + 0.9 * rho + 1.7 + shape[0]) + 0.6 * Math.sin(11 * th - 0.6 * rho + 0.4 + shape[1]));
      return LIP_UP * (1 + 0.25 * Math.sin(3 * th + 2.6 + shape[2])) * s + bumps * size;
    },
  };
  return P;
}
/** Pair two openings: each one's mat takes its side's frame to the other's, turned over. */
function linkPortals(A, B) {
  B.b.negate(); // (B's frame: a, -b, so that the same angle is the same spot of the shared rim)
  for (const [P, Q] of [[A, B], [B, A]]) {
    const from = new THREE.Matrix4().makeBasis(P.a, P.b, P.u).transpose();
    const to = new THREE.Matrix4().makeBasis(Q.a, Q.b, Q.u.clone().negate());
    P.mat.makeTranslation(Q.C.x, Q.C.y, Q.C.z).multiply(to).multiply(from).multiply(new THREE.Matrix4().makeTranslation(-P.C.x, -P.C.y, -P.C.z));
    P.rot.setFromMatrix4(P.mat);
    P.other = Q;
  }
}
/** The ground cut by the openings: inside one, a floor just past its plane (the bird always reaches
 * the plane; the window hides the floor); round it, the lip; out to its reach, back to the floor h. */
function portalCut(portals, d, h, sink = 0) {
  // (The nearest opening whose reach takes d in: where two are close, their reaches overlap, and the
  // first found could be the other, shaping this one's island by its own.)
  let P = null, best = -2;
  for (const Q of portals) { const c = d.x * Q.u.x + d.y * Q.u.y + d.z * Q.u.z; if (c >= Q.cos && c > best) { best = c; P = Q; } }
  if (P) {
    const { u, a, b, rp } = P;
    const c = best;
    const tan = Math.sqrt(Math.max(0, 1 - c * c)) / c;
    const th = Math.atan2(d.dot(b), d.dot(a)), k = P.scale(th);
    const W = P.waist * k, L = P.lip * k, REACH = P.reach * k;
    if (rp * tan < W) {
      // The island (its top, along d), or else the floor just past the plane.
      const ri = P.isleAt(th);
      if (!sink && rp * tan < ri) {
        let rho = rp * tan, z = 0;
        for (let i = 0; i < 4; i++) { z = P.isleZ(rho, th); rho = (rp + z) * tan; }
        if (rho < ri) return Math.hypot(rp + z, rho) - PLANET_RADIUS;
      }
      return SEA - PORTAL_DEPTH - 0.6;
    }
    // Where the lip's surface is in this direction (its point, rho from the axis and z over the plane, lies along d).
    let rho = rp * tan;
    for (let i = 0; i < 3; i++) rho = Math.max(W, (rp + P.lipAt(rho, th)) * tan);
    const surf = Math.hypot(rp + P.lipAt(rho, th), rho) - PLANET_RADIUS;
    const sm = THREE.MathUtils.smoothstep;
    const under = sink * (1 - sm(rho, L - 1, L)); // (under the lip ring, out to its edge)
    if (rho <= L) return THREE.MathUtils.lerp(surf - under, h, sm(h, SEA - 1.5, SEA - 1)); // (a shoal inside the ring stays as it was)
    // Beyond the ring: back to the pond floor by the reach, and not at all in shallow water (the shore stays put).
    return THREE.MathUtils.lerp(surf, h, Math.max(sm(rho, L, REACH), sm(h, SEA - 4, SEA - 1.5)));
  }
  return h;
}

// The new world's land: the same kind of ground from other waves (B_SEEDS: chosen for its large ponds).
const B_SEEDS = [13, 1000];
export const PLANET_B_WAVES = [...makeWaves(B_SEEDS[0], 18, 3, 1.1, 4.8), ...makeWaves(B_SEEDS[1], 14, 26, 3.2, 0.7)];
/*
 * The new world's ocean (user): one half of it sinks (by OCEAN_DROP, easing down across a band round
 * the planet), so a great sea fills it, its shore wandering with the land's own rises and hollows (its
 * ponds stay, the ones near the coast opening onto it); and out in the middle of it, a cluster of
 * islands (ISLES_B: round rises, each lifting the seabed back up above the water). Planet.jsx copies
 * this into the water's shader (OCEAN_B_GLSL), so the two must stay alike.
 */
export const OCEAN_B = new THREE.Vector3(-0.328, -0.602, 0.728).normalize(); // (the side away from where J brings you up)
export const OCEAN_DROP = 9, OCEAN_EASE = [-0.15, 0.35]; // m; dot(d, OCEAN_B) over which it sinks
const ISLE_WIDEN = 1.6, ISLE_LOWER = 0.6;
export const ISLES_B = (() => {
  const r = rng(4747), out = [];
  const t1 = new THREE.Vector3(0, 1, 0).cross(OCEAN_B).normalize(), t2 = OCEAN_B.clone().cross(t1);
  for (let i = 0; i < 7; i++) {
    const a = r() * Math.PI * 2, s = (i === 0 ? 0 : 12 + r() * 38) / PLANET_RADIUS; // (m from the middle)
    const d = OCEAN_B.clone().addScaledVector(t1, Math.cos(a) * s).addScaledVector(t2, Math.sin(a) * s).normalize();
    out.push({ d, r: i === 0 ? 16 : 6 + r() * 8, a: OCEAN_DROP + (i === 0 ? 6 : 2 + r() * 4) });
  }
  // (Two pairs of them, each side by side, made tall lumps (user: too tall): kept down under low domes,
  // top m out of the water (isleCapB). 1 and 4: pebble bars; 2 and 3: bare patches of sand.)
  out[1].top = out[4].top = 0.6; out[1].kind = out[4].kind = 'planted';
  // (1 and 4 (user: not two circles, more interesting): shores swelling and pinching all round, each
  // its own way: its radius times 1 + the sum of these waves round it.)
  out[1].wob = [[2, 0.22, 0.4], [3, 0.18, 2.1], [5, 0.1, 4.0]];
  out[4].wob = [[2, 0.25, 3.3], [3, 0.14, 0.9], [4, 0.12, 5.2]];
  for (const I of out) if (I.wob) { I.t1 = new THREE.Vector3(0, 1, 0).cross(I.d).normalize(); I.t2 = I.d.clone().cross(I.t1); }
  out[2].top = out[3].top = 0.3; out[2].kind = out[3].kind = 'sand';
  // (2 and 3 (user: two circles side by side, abnormal): one patch of sand, 2, its shore wandering;
  // 3 just under the water, a sandy shallow off it.)
  out[2].wob = [[2, 0.2, 1.2], [3, 0.15, 2.6], [5, 0.08, 0.3]]; out[3].top = -0.35;
  { const I = out[2]; I.t1 = new THREE.Vector3(0, 1, 0).cross(I.d).normalize(); I.t2 = I.d.clone().cross(I.t1); }
  // (0, 5 and 6, the big ones (user: steep walls, abnormal; blend in with the land round about): wider
  // and lower, rising gently out of the sea.)
  for (const i of [0, 5, 6]) { out[i].r *= ISLE_WIDEN; out[i].a *= ISLE_LOWER; }
  return out;
})();
/*
 * Round the ocean's islands their shores are beach, not cliff (user: a ring of cliff round each one
 * looked like a wall): the shore's cliff eased away within ISLE_CALM of their radii. Planet.jsx's water
 * shader has the same (ISLE_SHORE_GLSL).
 */
const ISLE_CALM = [1.6, 2.6];
function isleCalm(d) {
  let calm = 0;
  for (const I of ISLES_B) calm = Math.max(calm, 1 - step01(Math.acos(Math.min(1, d.dot(I.d))) * PLANET_RADIUS / I.r, ISLE_CALM[0], ISLE_CALM[1]));
  return calm;
}
export const ISLE_SHORE_GLSL = /* glsl */ `
float isleCalmB( vec3 d ) {
  float calm = 0.0;
${ISLES_B.map((I) => `  calm = max( calm, 1.0 - smoothstep( ${ISLE_CALM[0].toFixed(3)}, ${ISLE_CALM[1].toFixed(3)}, acos( min( 1.0, dot( d, vec3( ${I.d.toArray().map((x) => x.toFixed(6)).join(', ')} ) ) ) ) * ${(PLANET_RADIUS / I.r).toFixed(4)} ) );`).join('\n')}
  return calm;
}
float shoreShapeIsleB( float h, vec3 d ) { // (world.js shoreShapeB, with isleCalm)
  float k = 1.0 - isleCalmB( d );
  float c = shoreCliff( d ) * k, a = abs( h );
  if ( a < ${BEACH_B.band.toFixed(3)} ) h *= 1.0 - ( 1.0 - c ) * ${BEACH_B.flat.toFixed(3)} * ( 1.0 - smoothstep( 0.0, ${BEACH_B.band.toFixed(3)}, a ) );
  return shoreShapeK( h, d, ${BEACH_B.cliff.toFixed(3)} * k );
}
`;
function oceanB(d) {
  let h = -OCEAN_DROP * step01(d.dot(OCEAN_B), OCEAN_EASE[0], OCEAN_EASE[1]);
  for (const I of ISLES_B) {
    const m = Math.acos(Math.min(1, d.dot(I.d))) * PLANET_RADIUS / I.r;
    if (m < 3) h += I.a * Math.exp(-m * m);
  }
  return h;
}
/** The low islands kept down: under a dome ISLE_DOME of their radius² down from their top, fading out past 2.6 radii. */
export const ISLE_DOME = 0.8;
function isleCapB(h, d) {
  // (Under whichever dome is highest here, so that side by side one doesn't sink the other; eased off
  // between 2 and 2.6 radii from the nearest.)
  let cap = -Infinity, w = 0;
  for (const I of ISLES_B) {
    if (I.top === undefined) continue;
    let m = Math.acos(Math.min(1, d.dot(I.d))) * PLANET_RADIUS / I.r;
    if (m < 2.6) {
      if (I.wob) { const th = Math.atan2(d.dot(I.t2), d.dot(I.t1)); let k = 1; for (const [n, a, p] of I.wob) k += a * Math.sin(n * th + p); m /= k; }
      cap = Math.max(cap, I.top - ISLE_DOME * m * m); w = Math.max(w, 1 - step01(m, 2, 2.6));
    }
  }
  return w > 0 ? h + (Math.min(h, cap) - h) * w : h;
}
/*
 * A low islet off the shore (user: a blobby sand spit there, make it a typical island, as low as the
 * land round it): a round dome TOP m high, its shore wandering (wob, as ISLES_B's), the old spit round
 * it taken down under the water (to SEA_UNDER m), eased back to the ground as it was from REACH to
 * FADE m out. Planet.jsx copies it into the water's shader; flora.js plants it.
 */
export const ISLET_B = (() => {
  const c = new THREE.Vector3(0.26166, -0.02577, 0.96482).normalize(), f = new THREE.Vector3(0.376, 0.923, -0.077);
  f.addScaledVector(c, -f.dot(c)).normalize();
  const s = c.clone().cross(f), d = c.clone().addScaledVector(s, -3 / PLANET_RADIUS).normalize();
  const t1 = new THREE.Vector3(0, 1, 0).cross(d).normalize(), t2 = d.clone().cross(t1);
  return { d, t1, t2, r: 6.5, top: 1.3, under: -1.2, reach: 12, fade: 16, wob: [[2, 0.18, 0.7], [3, 0.12, 2.2], [5, 0.06, 4.1]] };
})();
function isletB(h, d) {
  const I = ISLET_B, m = Math.acos(Math.min(1, d.dot(I.d))) * PLANET_RADIUS;
  if (m >= I.fade) return h;
  const th = Math.atan2(d.dot(I.t2), d.dot(I.t1));
  let k = 1; for (const [n, a, p] of I.wob) k += a * Math.sin(n * th + p);
  const q = m / (I.r * k), dome = I.top * (1 - q * q);
  return THREE.MathUtils.lerp(h, Math.max(dome, Math.min(h, I.under)), 1 - step01(m, I.reach, I.fade));
}
const rawHeightB = (d) => isletB(isleCapB(shoreShapeB(PLANET_BASE_HEIGHT + sumWaves(PLANET_B_WAVES, d) + oceanB(d), d, isleCalm(d)), d), d);

// The openings: one in each large pond, paired largest with largest; each pair with its own shape.
// (Paired roomiest with roomiest, so each pair is as big as it can be.)
const byRoom = (ponds, height) => ponds.map((w) => ({ ...w, room: portalRoom(w.middle, height) })).sort((a, b) => b.room - a.room);
const PONDS_A = byRoom(waterBodies(plainHeight).filter((w) => w.area >= LARGE_POND), plainHeight);
const PONDS_B = byRoom(waterBodies(rawHeightB).filter((w) => w.area >= LARGE_POND), rawHeightB);
// (The new world's ocean swallowed most of its big ponds: it takes the openings they had, as many as
// the first world has, each at a deep spot of it with the most room, well apart from the others and
// from the islands.)
if (PONDS_B.length < PONDS_A.length) {
  const r = rng(2323), spots = [];
  const t1 = new THREE.Vector3(0, 1, 0).cross(OCEAN_B).normalize(), t2 = OCEAN_B.clone().cross(t1);
  for (let i = 0; i < 90; i++) {
    const a = r() * Math.PI * 2, s = (40 + r() * 90) / PLANET_RADIUS;
    const u = OCEAN_B.clone().addScaledVector(t1, Math.cos(a) * s).addScaledVector(t2, Math.sin(a) * s).normalize();
    if (rawHeightB(u) > SEA - OCEAN_DROP * 0.6) continue;
    if (ISLES_B.some((I) => u.angleTo(I.d) * PLANET_RADIUS < I.r * 2.5 + 12)) continue;
    spots.push(u);
  }
  const rooms = spots.map((u) => ({ middle: u, room: portalRoom(u, rawHeightB) })).sort((a, b) => b.room - a.room);
  for (const s of rooms) {
    if (PONDS_B.length >= PONDS_A.length) break;
    if (PONDS_B.every((p) => p.middle.angleTo(s.middle) * PLANET_RADIUS > 45)) PONDS_B.push(s);
  }
  PONDS_B.sort((a, b) => b.room - a.room);
}
export const PORTALS_A = [], PORTALS_B = [];
// (The second of the big ones goes to the marsh instead (user 2026-12-26): this side made as it was, the
// same shape and island, its other side put in the marsh's fourth pool, below.)
const TO_MARSH = 1;
let MARSH_BIG = null;
// (And the smaller of the two left to the new world goes to the rock planet instead (user 2026-12-26: so the
// first world reaches every other world through an opening with an island): this side as it was.)
const TO_ROCK = 2;
let ROCK_DOOR = null;
{
  const r = rng(777);
  for (let i = 0; i < Math.min(PONDS_A.length, PONDS_B.length); i++) {
    const shape = PORTAL_SHAPE.map(() => r() * Math.PI * 2);
    // (A pair is one shape, fitting both ponds, so their rims meet.)
    // (Each in its pond's middle, the spot farthest from the shore, for the most room.)
    const { profile, turn } = fitPair(shoreRoom(PONDS_A[i].middle, plainHeight, PONDS_A.filter((_, k) => k !== i).map((p) => p.middle)), shoreRoom(PONDS_B[i].middle, rawHeightB, PONDS_B.filter((_, k) => k !== i).map((p) => p.middle)), shape);
    const A = makePortal(PONDS_A[i].middle, shape, profile);
    if (i === TO_MARSH) { MARSH_BIG = { A, shape, profile }; PORTALS_A.push(A); continue; }
    if (i === TO_ROCK) { ROCK_DOOR = { A, shape, profile }; PORTALS_A.push(A); continue; }
    const B = makePortal(PONDS_B[i].middle, shape, profile, turn, shape.map((p, j) => p + 2.1 + 1.3 * j)); // (its island its own shape: user)
    linkPortals(A, B);
    PORTALS_A.push(A); PORTALS_B.push(B);
  }
}
/*
 * The marsh world (WORLD_C, a test: user): the Everglades. Mostly a shallow sheet of water (MARSH_C
 * deep) that grass grows out of, with low islands strung out in chains winding through it (the
 * ridges of one noise, broken into separate islands by another), and here and there a clearing where
 * the water is deeper and no grass grows. Reached through an opening out in the new world's ocean,
 * whose other side is in a deep pool (C_POOL) of its own.
 */
const hashC = (x, y, z, s) => { let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683) ^ Math.imul(s, 2246822519); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
function lumpsC(x, y, z, s) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = (t) => t * t * (3 - 2 * t);
  const u = f(x - i), v = f(y - j), w = f(z - k), mix = (a, b, t) => a + (b - a) * t;
  const row = (b, c) => mix(hashC(i, j + b, k + c, s), hashC(i + 1, j + b, k + c, s), u);
  return mix(mix(row(0, 0), row(1, 0), v), mix(row(0, 1), row(1, 1), v), w);
}
export const MARSH_C = 0.7; // m: the water's depth over the marsh (user: deeper; was 0.35)
export const C_CLEAR = 1.5; // m: deeper than this, no grass (the clearings)
const C_LAND = [0.47, 0.97], C_TOP = 0.2; // (low: barely out of the water, user: not extruded; was 0.9)
// (a wide band: the islands' banks slope gently into the water, user: less stepped)
// (the islands: where the chains' ridge (times the breaks) passes these; m over the sea at their tops)
const C_POOL = new THREE.Vector3(0.31, 0.79, -0.53).normalize(), C_POOL_R = [42, 58], C_POOL_DEEP = 9; // (deep enough for the giant to go right under: user) // the opening's pool: m round it, m deep
const C_OPENING = 0.6; // its opening's size, as a share of the most there's room for
const C_POOL_GAP = [2, 6]; // m: its deep water this far past the opening's rim, shelving up to the marsh over this much more
let POOL_RIM = null; // (the opening, once made)
// A second, small opening's pool (user 2026-12-25: from a pond in the first world), well away from the first's
// and from the stones opposite it; its shore, once made, close round its rim too.
const C_POOL2 = new THREE.Vector3().crossVectors(C_POOL, new THREE.Vector3(1, 0, 0)).normalize(), C_POOL2_R = [16, 24];
let POOL2_RIM = null;
// (A third, for the opening to the rock planet (user 2026-12-26): across the marsh from the ocean's.)
const C_POOL3 = C_POOL.clone().negate(), C_POOL3_R = [30, 42];
let POOL3_RIM = null;
// (A fourth, for the big opening from the first world (user 2026-12-26): opposite the small one's.)
const C_POOL4 = C_POOL2.clone().negate(), C_POOL4_R = [70, 90];
let POOL4_RIM = null;
/** How much of an island there is at d (0 marsh, 1 its land), and the clearings' (0–1). */
function marshC(d) {
  const x = d.x * PLANET_RADIUS, y = d.y * PLANET_RADIUS, z = d.z * PLANET_RADIUS;
  // (Bent, so the chains wind.)
  const wx = x + 9 * (lumpsC(x / 15, y / 15, z / 15, 1) - 0.5), wy = y + 9 * (lumpsC(x / 15, y / 15, z / 15, 2) - 0.5), wz = z + 9 * (lumpsC(x / 15, y / 15, z / 15, 3) - 0.5);
  const ridge = 1 - Math.abs(2 * lumpsC(wx / 26, wy / 26, wz / 26, 4) - 1); // (1 along winding lines: the chains)
  const breaks = 0.55 + 0.9 * lumpsC(x / 6, y / 6, z / 6, 5); // (gaps between the islands along them)
  const land = THREE.MathUtils.smoothstep(ridge * breaks, C_LAND[0], C_LAND[1]);
  const clear = THREE.MathUtils.smoothstep(lumpsC(x / 14 + 50, y / 14, z / 14, 6) * 0.75 + lumpsC(x / 5, y / 5, z / 5, 7) * 0.25, 0.64, 0.7);
  return { land, clear, x, y, z, v: ridge * breaks };
}
/** How much of an opening's pool (centre u; P, its opening once made; R, the room before) there is at d. */
function poolK(d, u, P, R) {
  const m = Math.acos(Math.min(1, d.dot(u))) * PLANET_RADIUS;
  if (m > 80) return 0;
  if (P) {
    // (Once its opening is made: its shore close round the opening's rim, following its outline (user: the pond too big).)
    const th = Math.atan2(d.dot(P.b), d.dot(P.a)), edge = Math.atan((P.lip * P.scale(th)) / P.rp) * PLANET_RADIUS + C_POOL_GAP[0];
    return 1 - THREE.MathUtils.smoothstep(m, edge, edge + C_POOL_GAP[1]);
  }
  return 1 - THREE.MathUtils.smoothstep(m, R[0], R[1]); // (the room the opening is fitted to)
}
function exactHeightC(d) {
  const { land, clear, x, y, z } = marshC(d);
  const fine = lumpsC(x / 2.5, y / 2.5, z / 2.5, 8) - 0.5;
  let h = -MARSH_C + 0.12 * fine; // (the marsh's floor)
  h -= 3.8 * clear * (1 - land); // (a clearing: deeper, deep enough for an alligator to lie hidden in: user)
  h += (C_TOP + 0.15 * (lumpsC(x / 7, y / 7, z / 7, 9) - 0.5) + MARSH_C) * land; // (an island)
  // The opening's pool: deep, no islands.
  const k = Math.max(poolK(d, C_POOL, POOL_RIM, C_POOL_R), poolK(d, C_POOL2, POOL2_RIM, C_POOL2_R), poolK(d, C_POOL3, POOL3_RIM, C_POOL3_R), poolK(d, C_POOL4, POOL4_RIM, C_POOL4_R));
  return k > 0 ? THREE.MathUtils.lerp(h, -C_POOL_DEEP + 0.4 * fine, k) : h;
}
/*
 * Worked out exactly it's slow (a dozen noises a point; the ground, the water and the grass want it
 * a million times over: a 5 s freeze on a phone). So once, a little at a time in the time each frame
 * leaves spare (buildMarshGrid, as the bird goes into the new world, on the way), it's laid down on a
 * latitude-longitude grid (C_GRID_W across, ~0.6 m apart), and from then on read from it.
 */
const C_GRID_W = 1024, C_GRID_H = 512;
let C_GRID = null;
/** The grid's rows, one at a time (a generator: drive it a few rows a frame; done, the grid is in use). */
export function* buildMarshGrid() {
  if (C_GRID) return;
  const g = new Float32Array(C_GRID_W * (C_GRID_H + 1)), d = new THREE.Vector3();
  for (let j = 0; j <= C_GRID_H; j++) {
    const lat = -Math.PI / 2 + (j / C_GRID_H) * Math.PI, cl = Math.cos(lat), sl = Math.sin(lat);
    for (let i = 0; i < C_GRID_W; i++) {
      const lon = (i / C_GRID_W) * Math.PI * 2;
      g[j * C_GRID_W + i] = exactHeightC(d.set(cl * Math.cos(lon), sl, cl * Math.sin(lon)));
    }
    yield;
  }
  C_GRID = g;
}
export const marshGridReady = () => !!C_GRID;
function gridHeightC(d) {
  const lat = Math.asin(Math.max(-1, Math.min(1, d.y))), lon = Math.atan2(d.z, d.x);
  const fx = ((lon < 0 ? lon + Math.PI * 2 : lon) / (Math.PI * 2)) * C_GRID_W, fy = ((lat + Math.PI / 2) / Math.PI) * C_GRID_H;
  const i = Math.floor(fx), j = Math.min(C_GRID_H - 1, Math.floor(fy)), u = fx - i, v = fy - j;
  const i0 = i % C_GRID_W, i1 = (i + 1) % C_GRID_W, r0 = j * C_GRID_W, r1 = r0 + C_GRID_W;
  const a = C_GRID[r0 + i0] + (C_GRID[r0 + i1] - C_GRID[r0 + i0]) * u, b = C_GRID[r1 + i0] + (C_GRID[r1 + i1] - C_GRID[r1 + i0]) * u;
  return a + (b - a) * v;
}
const rawHeightC = (d) => (C_GRID ? gridHeightC(d) : exactHeightC(d));
export const PORTALS_C = [];
{
  // Its opening in the new world: out in the ocean, at the spot with the most deep water all round it
  // (40 m to the shallows every way), well clear of the other openings (found by a search over the
  // whole planet, too slow to do as the game loads).
  const r = rng(2424), best = { u: new THREE.Vector3(-0.619, 0.709, 0.339).normalize() };
  const shape = PORTAL_SHAPE.map(() => r() * Math.PI * 2);
  const { profile, turn } = fitPair(shoreRoom(best.u, rawHeightB, PORTALS_B.map((P) => P.u)), shoreRoom(C_POOL, rawHeightC), shape);
  // (Smaller than the room allows: its pool, whose shore follows its rim, not too big round its island: user.)
  for (let i = 0; i < profile.length; i++) profile[i] *= C_OPENING;
  const B = makePortal(best.u, shape, profile), C = makePortal(C_POOL, shape, profile, turn, shape.map((p, j) => p + 1.3 + 0.9 * j));
  linkPortals(B, C);
  PORTALS_B.push(B); PORTALS_C.push(C);
  POOL_RIM = C;
}
{
  // A small opening from a pond in the first world (user 2026-12-25: picked with P, in its middle) to
  // a pool of its own in the marsh.
  const r = rng(2525), a = new THREE.Vector3(-0.5653, 0.8117, 0.1473).normalize();
  const shape = PORTAL_SHAPE.map(() => r() * Math.PI * 2);
  const { profile, turn } = fitPair(shoreRoom(a, plainHeight, PORTALS_A.map((P) => P.u)), shoreRoom(C_POOL2, rawHeightC, [C_POOL]), shape);
  // (No island in it: user.)
  const A = makePortal(a, shape, profile, 0, shape, true), C = makePortal(C_POOL2, shape, profile, turn, shape, true);
  linkPortals(A, C);
  PORTALS_A.push(A); PORTALS_C.push(C);
  POOL2_RIM = C;
}
{
  // The big opening from the first world: its shape as it was made there (MARSH_BIG); its island here its own.
  const { A, shape, profile } = MARSH_BIG;
  const C = makePortal(C_POOL4, shape, profile, 0, shape.map((p, j) => p + 0.7 + 1.9 * j));
  linkPortals(A, C);
  PORTALS_C.push(C);
  POOL4_RIM = C;
}
/** The first world's opening into the marsh (the marsh is put up as the bird nears it: Planet.jsx). */
export const MARSH_DOOR_A = PORTALS_A[PORTALS_A.length - 1];
const planetCHeight = (d) => portalCut(PORTALS_C, d, rawHeightC(d));
const planetCShapeHeight = (d) => portalCut(PORTALS_C, d, rawHeightC(d), 0.4);
const planetHeight = (d) => portalCut(PORTALS_A, d, plainHeight(d));
// (The ground's mesh runs just under the openings' lips, drawn on their own (Portal.jsx), so its
// coarser triangles don't poke through; what you touch is the lip itself.)
const planetShapeHeight = (d) => portalCut(PORTALS_A, d, plainHeight(d), 0.4);
const planetBHeight = (d) => portalCut(PORTALS_B, d, rawHeightB(d));
const planetBShapeHeight = (d) => portalCut(PORTALS_B, d, rawHeightB(d), 0.4);

/** The two worlds. layer: what's drawn of each is on this layer (the camera sees its world's). */
export const WORLD_A = { key: 'A', layer: 1, height: planetHeight, shapeHeight: planetShapeHeight, plainHeight, portals: PORTALS_A };
export const WORLD_B = { key: 'B', layer: 2, height: planetBHeight, shapeHeight: planetBShapeHeight, plainHeight: rawHeightB, portals: PORTALS_B };
for (const P of PORTALS_A) P.world = WORLD_A;
for (const P of PORTALS_B) P.world = WORLD_B;
/** The marsh world (a test: user): its grass only (no plants, creatures or moons). */
export const WORLD_C = { key: 'C', layer: 3, height: planetCHeight, shapeHeight: planetCShapeHeight, plainHeight: rawHeightC, portals: PORTALS_C, marsh: marshC };
for (const P of PORTALS_C) P.world = WORLD_C;
/*
 * The black rock planet (WORLD_D, a test: user 2026-12-25): bare black rock, boulders and pebbles, almost
 * no earth; and its sea a tide. The water is a ball like the other worlds' seas, but off the planet's
 * centre by TIDE_SHIFT and going round it once every TIDE_TURN s, so it stands TIDE_SHIFT higher on one
 * side and lower on the other: half the planet sinking under it as it turns, the other half coming out.
 * Its ground: broad swells, ribs of crag, deep basins (tide pools at the ebb) and a rough grain of
 * boulders, read from a grid as the marsh's is (buildRockGrid).
 */
export const TIDE_SEA = 0, TIDE_SHIFT = 5, TIDE_TURN = 75; // m (the water's middle level), m, s (user: about 5 minutes; then twice as fast, and twice again, 2026-12-26)
const TIDE_AXIS = new THREE.Vector3(0.18, 1, 0.1).normalize(); // (it goes round the planet about this)
const TIDE_A = new THREE.Vector3().crossVectors(TIDE_AXIS, new THREE.Vector3(1, 0, 0)).normalize(), TIDE_B = new THREE.Vector3().crossVectors(TIDE_AXIS, TIDE_A);
/** The water's centre at time t (seconds of WORLD_TIME), into out. */
export function tideCentre(t, out = new THREE.Vector3()) {
  const a = (t / TIDE_TURN) * Math.PI * 2;
  return out.copy(TIDE_A).multiplyScalar(Math.cos(a) * TIDE_SHIFT).addScaledVector(TIDE_B, Math.sin(a) * TIDE_SHIFT);
}
const _tc = new THREE.Vector3();
/** The water's height over the planet's radius along direction d (unit), now: where the ray out along d meets its ball. */
export function tideAt(d, t = WORLD_TIME.t) {
  const c = tideCentre(t, _tc), Rw = PLANET_RADIUS + TIDE_SEA, dc = d.dot(c);
  return dc + Math.sqrt(Rw * Rw - c.lengthSq() + dc * dc) - PLANET_RADIUS;
}
// (A smooth sphere for the most part (user), with peaks and valleys here and there (the peaks low: 1.5-6 m, user): each a rounded bump
// or dip, made craggy by noise; the rocks on it are what's rough (Planet.jsx RockCarpet).)
const D_FEATURES = (() => {
  const r = rng(5151), out = [];
  // (The valleys deeper, wider and more of them (user 2026-12-26: the water deeper, for its mosasaur): 8-18 m.)
  for (let i = 0; i < 75; i++) {
    const u = randomUnit(r), peak = i < 40;
    out.push({ u, rad: (peak ? 5 + 11 * r() : 12 + 20 * r()) / PLANET_RADIUS, h: peak ? 1.5 + 3.5 * r() * r() + r() : -(8 + 10 * r()) });
  }
  return out;
})();
/*
 * Its opening to the marsh (user 2026-12-26), in a deep pool of its own where the tide never changes
 * the sea's height: at the pole the water's ball goes round (TIDE_AXIS), its middle always level with
 * it, so the sea there stays at one height (0.1 m under the others': near enough for the openings, which
 * are made for a sea that stays put) while the rest of the planet floods and drains.
 */
const D_POOL = TIDE_AXIS.clone(), D_POOL_R = [30, 42];
let POOL_D_RIM = null;
// (Its opening to the first world (user 2026-12-26): at the tide's other pole, the sea as still there.)
const D_POOL2 = TIDE_AXIS.clone().negate();
let POOL_D2_RIM = null;
// (Its opening to the new world (user 2026-12-26): away from both poles, so in the tide's reach (user: let
// its island flood at high water); where its deepest water is, at this far from the poles.)
const D_POOL3_TILT = 0.95; // rad from the tide's axis: clear of the other two pools
const D_TIDE_LIFT = -0.45; // (user: lower again, was 2 then 0.5; lower than this and nothing grows on it) // m: its island's half on this side stands this much higher
const D3_ROOM = 44; // m: the most room it's sized to (the big openings' size)
let D_POOL3 = null, POOL_D3_RIM = null;
function exactHeightD(d) {
  const x = d.x * PLANET_RADIUS, y = d.y * PLANET_RADIUS, z = d.z * PLANET_RADIUS;
  const L = (sc, sd) => lumpsC(x / sc, y / sc, z / sc, sd);
  const k = Math.max(poolK(d, D_POOL, POOL_D_RIM, D_POOL_R), poolK(d, D_POOL2, POOL_D2_RIM, D_POOL_R), D_POOL3 ? poolK(d, D_POOL3, POOL_D3_RIM, D_POOL_R) : 0);
  if (k >= 1) return -C_POOL_DEEP + 0.4 * (L(2.5, 33) - 0.5);
  const h = exactRockD(d, x, y, z, L);
  return k > 0 ? THREE.MathUtils.lerp(h, -C_POOL_DEEP + 0.4 * (L(2.5, 33) - 0.5), k) : h;
}
function exactRockD(d, x, y, z, L) {
  let h = 0.7 * (L(30, 31) - 0.5); // (barely rolling)
  for (const F of D_FEATURES) {
    const c = d.dot(F.u);
    if (c < 0.9) continue;
    const m = Math.acos(Math.min(1, c)) / F.rad;
    if (m > 2.2) continue;
    const k = Math.exp(-m * m * (F.h > 0 ? 1.6 : 1.1));
    h += F.h * k * (F.h > 0 ? 0.75 + 0.5 * L(4, 32) : 1); // (peaks craggy)
  }
  return h;
}
const D_GRID_W = 1024, D_GRID_H = 512;
let D_GRID = null;
/** The rock planet's ground on a latitude-longitude grid, a row at a time (as buildMarshGrid). */
export function* buildRockGrid() {
  if (D_GRID) return;
  const g = new Float32Array(D_GRID_W * (D_GRID_H + 1)), d = new THREE.Vector3();
  for (let j = 0; j <= D_GRID_H; j++) {
    const lat = -Math.PI / 2 + (j / D_GRID_H) * Math.PI, cl = Math.cos(lat), sl = Math.sin(lat);
    for (let i = 0; i < D_GRID_W; i++) {
      const lon = (i / D_GRID_W) * Math.PI * 2;
      g[j * D_GRID_W + i] = exactHeightD(d.set(cl * Math.cos(lon), sl, cl * Math.sin(lon)));
    }
    yield;
  }
  D_GRID = g;
}
export const rockGridReady = () => !!D_GRID;
function gridHeightD(d) {
  const lat = Math.asin(Math.max(-1, Math.min(1, d.y))), lon = Math.atan2(d.z, d.x);
  const fx = ((lon < 0 ? lon + Math.PI * 2 : lon) / (Math.PI * 2)) * D_GRID_W, fy = ((lat + Math.PI / 2) / Math.PI) * D_GRID_H;
  const i = Math.floor(fx), j = Math.min(D_GRID_H - 1, Math.floor(fy)), u = fx - i, v = fy - j;
  const i0 = i % D_GRID_W, i1 = (i + 1) % D_GRID_W, r0 = j * D_GRID_W, r1 = r0 + D_GRID_W;
  const a = D_GRID[r0 + i0] + (D_GRID[r0 + i1] - D_GRID[r0 + i0]) * u, b = D_GRID[r1 + i0] + (D_GRID[r1 + i1] - D_GRID[r1 + i0]) * u;
  return a + (b - a) * v;
}
const rawHeightD = (d) => (D_GRID ? gridHeightD(d) : exactHeightD(d));
export const PORTALS_D = [];
{
  // Its opening to the marsh, the marsh's end in its third pool; an island in it (user 2026-12-26), each side's its own shape.
  const r = rng(2626);
  const shape = PORTAL_SHAPE.map(() => r() * Math.PI * 2);
  const { profile, turn } = fitPair(shoreRoom(C_POOL3, rawHeightC, [C_POOL, C_POOL2]), shoreRoom(D_POOL, rawHeightD), shape);
  const C = makePortal(C_POOL3, shape, profile, 0, shape), D = makePortal(D_POOL, shape, profile, turn, shape.map((p, j) => p + 1.1 + 1.7 * j));
  linkPortals(C, D);
  PORTALS_C.push(C); PORTALS_D.push(D);
  POOL3_RIM = C; POOL_D_RIM = D;
  C.world = WORLD_C;
}
{
  // Its opening to the first world: that side's shape as it was made there (ROCK_DOOR); its island here its own.
  const { A, shape, profile } = ROCK_DOOR;
  const D = makePortal(D_POOL2, shape, profile, 0, shape.map((p, j) => p + 0.4 + 2.3 * j));
  linkPortals(A, D);
  PORTALS_D.push(D);
  POOL_D2_RIM = D;
}
{
  // Its opening to the new world: the new world's end in the pond its old opening to the first world left free.
  const side = new THREE.Vector3().crossVectors(TIDE_AXIS, new THREE.Vector3(1, 0, 0)).normalize(), side2 = new THREE.Vector3().crossVectors(TIDE_AXIS, side);
  let best = null, low = Infinity;
  for (let i = 0; i < 36; i++) {
    const az = (i / 36) * Math.PI * 2, u = TIDE_AXIS.clone().multiplyScalar(Math.cos(D_POOL3_TILT)).addScaledVector(side, Math.sin(D_POOL3_TILT) * Math.cos(az)).addScaledVector(side2, Math.sin(D_POOL3_TILT) * Math.sin(az)).normalize();
    let h = 0; // (the ground round it, lowest wins)
    for (let k = 0; k < 8; k++) { const t = (k / 8) * Math.PI * 2; h += exactRockD(u.clone().addScaledVector(side, 0.12 * Math.cos(t)).addScaledVector(side2, 0.12 * Math.sin(t)).normalize(), 0, 0, 0, () => 0.5); }
    h += exactRockD(u, 0, 0, 0, () => 0.5) * 2;
    if (h < low) { low = h; best = u; }
  }
  D_POOL3 = best;
  const pond = PONDS_B[TO_ROCK], r = rng(3737);
  const shape = PORTAL_SHAPE.map(() => r() * Math.PI * 2);
  // (Its room capped (user 2026-12-26: it came out 85 m across, both sides in wide water, and its rim rose
  // into an arch over it): as big as the others at most.)
  const cap = (room) => room.map((m) => Math.min(m, D3_ROOM));
  const { profile, turn } = fitPair(cap(shoreRoom(pond.middle, rawHeightB, PORTALS_B.map((P) => P.u))), cap(shoreRoom(D_POOL3, rawHeightD, [D_POOL, D_POOL2])), shape);
  const B = makePortal(pond.middle, shape, profile, 0, shape.map((p, j) => p + 2.1 + 1.3 * j)), D = makePortal(D_POOL3, shape, profile, turn, shape.map((p, j) => p + 2.6 + 0.9 * j));
  D.lift = D_TIDE_LIFT;
  linkPortals(B, D);
  PORTALS_B.push(B); PORTALS_D.push(D);
  POOL_D3_RIM = D;
  B.world = WORLD_B;
}
const planetDHeight = (d) => portalCut(PORTALS_D, d, rawHeightD(d));
const planetDShapeHeight = (d) => portalCut(PORTALS_D, d, rawHeightD(d), 0.4);
export const WORLD_D = { key: 'D', layer: 4, height: planetDHeight, shapeHeight: planetDShapeHeight, plainHeight: rawHeightD, portals: PORTALS_D, tide: tideAt, rock: true };
for (const P of PORTALS_D) P.world = WORLD_D;
// (It has no openings: where the game asks for the nearest, one that's never near: far above its plane, inside nothing.)
WORLD_D.noPortal = { world: WORLD_D, bare: true, u: new THREE.Vector3(0, 1, 0), a: new THREE.Vector3(1, 0, 0), b: new THREE.Vector3(0, 0, 1), C: new THREE.Vector3(0, 1e6, 0), lip: 0, reach: 0,
  calm: () => 1, above: () => 1e6, across: () => 1e6, inside: () => false, covers: () => false, angle: () => 0, scale: () => 1, point: () => {}, vector: () => {},
  ringAt: () => 0, lipAt: () => 0, waistAt: () => 0, isleAt: () => 0, stemAt: () => 0, isleZ: () => 0, isleUnder: () => 0 }; // (every part the game asks an opening for: user, diving froze the bird when one was missing)
WORLD_D.noPortal.other = WORLD_D.noPortal;

/** Which world the bird is in (its ground, plants and moons: setBirdWorld), and the camera. */
export const WORLDS = { bird: WORLD_A, cam: WORLD_A, ready: false, drawing: null }; // (ready: the start is up, "tap to play" showing: App.jsx; drawing: the world the view through an opening shows, while it's drawn, Portal.jsx)
export const otherWorld = (w) => (w === WORLD_A ? WORLD_B : WORLD_A);
/** The opening of world w nearest p (by direction). */
export function nearestPortal(w, p) {
  if (!w.portals.length) return w.noPortal; // (a world with none: one that's never near)
  let best = w.portals[0], bd = -2;
  const l = p.length() || 1;
  for (const P of w.portals) { const c = p.dot(P.u) / l; if (c > bd) { bd = c; best = P; } }
  return best;
}
/** Is direction d over one of world w's openings' funnels? (Nothing is planted there.) */
export const inPortal = (d, w = WORLD_A) => w.portals.some((P) => P.covers(d));
/** Whether direction d is on opening P's island (inside its shore's outline, k times as far out). */
const _isleV = new THREE.Vector3();
export const onIsle = (P, d, k = 1) => !P.bare && d.dot(P.u) > 0.95 && P.across(_isleV.copy(d).multiplyScalar(P.rp)) < k * P.isleAt(P.angle(_isleV));
/** The look an opening's island takes (user 2026-12-26): the world on the other side's ('A', 'B', 'C' or 'D'). */
export const isleLook = (P) => P.other.world.key;
/** How near the very middle of opening P's island direction d is: 1 within ISLE_MIDDLE[0] of its radius, 0 past ISLE_MIDDLE[1]
 * (the islands dressed as the new world's: sand, grass only there (user 2026-12-26)). */
export const ISLE_MIDDLE = [0.16, 0.3];
export const isleMiddle = (P, d) => 1 - THREE.MathUtils.smoothstep(P.across(_isleV.copy(d).multiplyScalar(P.rp)) / Math.max(1e-3, P.isleAt(P.angle(_isleV))), ISLE_MIDDLE[0], ISLE_MIDDLE[1]);
/** The bird (Player.jsx): obj, its model; shown, whether it's drawn at all; past, whether it's in
 * the other world from the camera (then it's seen only through a window, Portal.jsx). */
export const PORTAL_BIRD = { obj: null, shown: true, past: false };
const worldListeners = [];
/** Call fn(world) whenever the bird changes world (its plants, rocks and the like follow). */
export const onBirdWorld = (fn) => worldListeners.push(fn);

export const PLANET = {
  name: 'Planet',
  center: new THREE.Vector3(0, 0, 0),
  radius: PLANET_RADIUS,
  surfaceGravity: PLANET_GRAVITY,
  height: planetHeight,
  sea: SEA_LEVEL, // (the sea over the radius along a direction, in the bird's world: setBirdWorld)
  shapeHeight: planetShapeHeight,
  floor: -Infinity, // you walk along the seabed, under the water
};

/** A floating-island moon: its island (island.js), where it starts on the orbit, and its frame. */
/* (scale: the whole moon, island and all, this many times its island's size; distance: its centre's
 * from the planet's. Its island's own measures (island.js) stay in island metres: world.js converts.) */
function makeMoon(name, island, dir0, X, Y, Z, scale = 1, distance = MOON_DISTANCE) {
  return {
    scale, distance,
    name,
    isMoon: true,
    island,
    dir0,
    X, Y, Z, // the island's axes in the moon's own frame
    toMoon: new THREE.Matrix4().makeBasis(X, Y, Z),
    reach: (island.REACH + 2) * scale, // (world metres)
    center: dir0.clone().multiplyScalar(distance), // moves along its orbit (see moonCenterAt)
    radius: MOON_RADIUS,
    surfaceGravity: MOON_GRAVITY,
    quat: new THREE.Quaternion(), // its current turn (see moonSpinAt)
    floor: -Infinity,
  };
}
export const MOON = makeMoon('Moon', ISLAND, MOON_DIR, ISLAND_X, ISLAND_Y, ISLAND_Z);
export const MOON2 = makeMoon('second moon', ISLAND2, MOON2_DIR, ISLAND_X, ISLAND2_Y, ISLAND2_Z);
export const MOON3 = makeMoon('small moon', ISLAND3, MOON3_DIR, ISLAND_X, ISLAND3_Y, ISLAND3_Z);
export const MOONS = [MOON, MOON2, MOON3];
/** Move every moon along its orbit to time t. */
export function placeMoons(t) {
  for (const m of ALL_MOONS) { moonCenterAt(t, m.center, m); moonSpinAt(t, m.quat); }
}
/** The moon nearest point p (by distance from its centre). */
export function nearestMoon(p) {
  let best = MOON, bd = Infinity;
  for (const m of MOONS) { const d = p.distanceToSquared(m.center); if (d < bd) { bd = d; best = m; } }
  return best;
}

export const BODIES = [PLANET, ...MOONS];

const MOONS_A = [...MOONS];
/*
 * The new world's moon (user): as high as the old world's moons (was twice as far: user, lowered), on the same orbit a little behind
 * where the first starts, lying the other way in the sky (its length along its path, not across it),
 * and broken in two (user): two halves (island.js HALF_B1, HALF_B2) riding together end to end along
 * that length, MOON_B_GAP m apart at their ends, each rolled MOON_B_ROLL about its length, opposite ways.
 */
const MOON_B_DIR = MOON_DIR.clone().applyAxisAngle(MOON_AXIS, -0.5);
const MOON_B_GAP = 120, MOON_B_ROLL = THREE.MathUtils.degToRad(5);
// The smaller half (user): a little nearer the planet, and turned 30° about its own face.
const MOON_B2_NEARER = 60, MOON_B2_YAW = THREE.MathUtils.degToRad(30);
const ISLAND_B_X = MOON_B_DIR.clone().negate().cross(ISLAND_X).normalize(); // (along the orbit)
function moonHalf(name, island, roll, along, yaw = 0, nearer = 0) {
  const Y = MOON_B_DIR.clone().negate().applyAxisAngle(ISLAND_B_X, roll);
  const X = ISLAND_B_X.clone().applyAxisAngle(Y, yaw), Z = X.clone().cross(Y).normalize(); // (yaw: turned about its own face)
  const m = makeMoon(name, island, MOON_B_DIR, X, Y, Z, 1, MOON_DISTANCE);
  m.offset = ISLAND_B_X.clone().multiplyScalar(along).addScaledVector(MOON_B_DIR, -nearer);
  m.center.add(m.offset);
  m.recolor = true; // (the new world's colours on its plants: Planet.jsx)
  return m;
}
// (Where their ends are, along the length: the first's far end, the second's near end.)
const B1_END = Math.max(...ISLAND_B.rimPoints(240).map((p) => p.x)), B2_END = Math.min(...ISLAND_B2.rimPoints(240).map((p) => p.x));
const B_SEP = B1_END - B2_END + MOON_B_GAP; // centre to centre
export const MOON_B = moonHalf('great moon', ISLAND_B, MOON_B_ROLL, -B_SEP / 2);
export const MOON_B2 = moonHalf('great moon (far half)', ISLAND_B2, -MOON_B_ROLL, B_SEP / 2, MOON_B2_YAW, MOON_B2_NEARER);
// The ends facing each other across the gap, as offsets from the pair's middle: the great half's far
// end, and the point of the smaller half's rim nearest it (as it is now turned and lowered).
const atOffset = (m, p) => m.offset.clone().addScaledVector(m.X, p.x).addScaledVector(m.Y, p.y).addScaledVector(m.Z, p.z);
const B1_TIP = atOffset(MOON_B, ISLAND_B.rimPoints(240).reduce((a, p) => (p.x > a.x ? p : a)));
const B2_TIP = ISLAND_B2.rimPoints(240).map((p) => atOffset(MOON_B2, p)).reduce((a, p) => (p.distanceTo(B1_TIP) < a.distanceTo(B1_TIP) ? p : a));
// The little moon in the gap (user): midway between the two ends (as far from the one as the other),
// a little below them, and turned askew.
export const MOON_B3 = moonHalf('little moon', ISLAND_B3, THREE.MathUtils.degToRad(-12), 0);
MOON_B3.center.sub(MOON_B3.offset);
MOON_B3.offset.copy(B1_TIP).add(B2_TIP).multiplyScalar(0.5).addScaledVector(MOON_B_DIR, 6);
MOON_B3.center.add(MOON_B3.offset);
/** The rock debris floating in the gap, round the little moon (Planet.jsx draws it): in MOON_B's own
 * frame (metres), each { p, size, spin }. */
export const DEBRIS_B = (() => {
  const r = rng(8888), out = [];
  for (let i = 0; i < 18; i++) { // (spread along the whole gap, sparse: user; 35 halved for speed, user 2026-12-22)
    // (Along the gap from the one end to the other, in the great half's own frame.)
    const along = B1_TIP.clone().lerp(B2_TIP, 0.03 + r() * 0.94).sub(MOON_B.offset);
    const p = new THREE.Vector3(along.dot(MOON_B.X), along.dot(MOON_B.Y) - 10 + (r() - 0.5) * 26, along.dot(MOON_B.Z) + (r() - 0.5) * 30);
    out.push({ p, size: 0.6 + r() ** 2.2 * 5, spin: new THREE.Euler(r() * 6.3, r() * 6.3, r() * 6.3), shape: Math.floor(r() * 6) });
  }
  return out;
})();
/*
 * The marsh world's moon (user 2026-12-25): one like the others, on the same orbit, a third of a turn
 * on from the first; low, its garden (the side facing the planet) MOON_C_UP over the marsh.
 */
const MOON_C_UP = 50; // m
const MOON_C_DIR = MOON_DIR.clone().applyAxisAngle(MOON_AXIS, (Math.PI * 2) / 3);
const ISLAND_C_Y = MOON_C_DIR.clone().negate(), ISLAND_C_Z = ISLAND_X.clone().cross(ISLAND_C_Y).normalize();
// (How far its garden reaches toward the planet from its centre: the highest point of its top, which faces down.)
const C_TOP_REACH = (() => {
  let most = -Infinity;
  const q = new THREE.Vector3();
  for (let x = -14; x <= 14; x += 0.25) for (let z = -14; z <= 14; z += 0.25) {
    const [t, r] = ISLAND_C.T.unplan(x, z);
    if (r <= ISLAND_C.T.radius(t)) most = Math.max(most, ISLAND_C.topPoint(x, z, q).y);
  }
  return most;
})();
export const MOON_C = makeMoon('marsh moon', ISLAND_C, MOON_C_DIR, ISLAND_X, ISLAND_C_Y, ISLAND_C_Z, 1, PLANET_RADIUS + SEA + MOON_C_UP + C_TOP_REACH);
const ALL_MOONS = [...MOONS_A, MOON_B, MOON_B2, MOON_B3, MOON_C];
/** World w's moons. */
export const moonsOf = (w) => (w === WORLD_A ? MOONS_A : w === WORLD_B ? [MOON_B, MOON_B2, MOON_B3] : w === WORLD_C ? [MOON_C] : []); // (the rock planet: none)
/** The bird goes into world w: the planet's ground is w's from now on, and its moons (the new
 * world's: none yet). Everything listening (onBirdWorld) follows: plants, rocks, creatures. */
export function setBirdWorld(w) {
  if (WORLDS.bird === w) return;
  WORLDS.bird = w;
  PLANET.height = w.height;
  PLANET.sea = w.tide ?? SEA_LEVEL; // (the rock planet's: its tide)
  MOONS.length = 0;
  MOONS.push(...moonsOf(w));
  BODIES.length = 0;
  BODIES.push(PLANET, ...MOONS);
  for (const fn of worldListeners) fn(w);
}

/** The ground's real slope direction (surface normal) under direction d, from the height function. */
export function surfaceNormal(body, d, out = new THREE.Vector3()) {
  const t1 = new THREE.Vector3().crossVectors(d, Math.abs(d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
  const t2 = new THREE.Vector3().crossVectors(d, t1);
  const e = 0.004;
  const at = (u, v) => { const p = d.clone().addScaledVector(t1, u).addScaledVector(t2, v).normalize(); return p.multiplyScalar(body.radius + body.height(p)); };
  const a = at(-e, 0), b = at(e, 0), c = at(0, -e), f = at(0, e);
  out.crossVectors(b.sub(a), f.sub(c)).normalize();
  if (out.dot(d) < 0) out.negate();
  return out;
}

/* ---------- The island moon's ground and pull (see island.js) ---------- */
const mq = new THREE.Vector3();
const mi = new THREE.Vector3();
const mc = new THREE.Vector3();
const mu = new THREE.Vector3();
const mUnspin = new THREE.Quaternion();
export const islandToWorld = (v, out, point, moon = MOON) => {
  out.copy(moon.X).multiplyScalar(v.x).addScaledVector(moon.Y, v.y).addScaledVector(moon.Z, v.z).applyQuaternion(moon.quat);
  return point ? out.multiplyScalar(moon.scale).add(moon.center) : out; // (directions aren't scaled)
};
/** World point p in a moon's island frame (metres). Writes into out. */
export const worldToIsland = (p, out, moon = MOON) => {
  zq.copy(p).sub(moon.center).applyQuaternion(mUnspin.copy(moon.quat).invert()).divideScalar(moon.scale);
  return out.set(zq.dot(moon.X), zq.dot(moon.Y), zq.dot(moon.Z));
};

/**
 * Where the ground is, seen from point p, for a body: measured from `origin` along unit `dir`
 * (which runs through p), p is `r` out and the ground `ground` out. For the planet that is from
 * its centre; for the island moon it's from the nearest point of the slab's middle layer, the way
 * its gravity pulls. Writes into out ({ origin, dir, r, ground }).
 */
export function groundFrame(body, p, out) {
  if (!body.isMoon) {
    out.origin.copy(body.center);
    out.dir.copy(p).sub(body.center);
    out.r = out.dir.length();
    out.dir.divideScalar(out.r || 1);
    out.ground = groundRadius(body, out.dir);
    out.water = false;
    return out;
  }
  const I = body.island;
  mUnspin.copy(body.quat).invert();
  const s = body.scale;
  mq.copy(p).sub(body.center).divideScalar(s);
  const far = mq.length() - body.reach / s; // well clear of it: skip measuring its ground exactly
  mq.applyQuaternion(mUnspin);
  mi.set(mq.dot(body.X), mq.dot(body.Y), mq.dot(body.Z));
  I.core(mi, mc);
  mu.subVectors(mi, mc);
  out.r = mu.length();
  if (out.r < 1e-6) mu.set(0, 1, 0);
  else mu.divideScalar(out.r);
  out.ground = far > 2 ? out.r - far : I.exitDistance(mc, mu);
  // The ponds: their water is ground you float on.
  out.water = false;
  const pond = far <= 2 && mu.y > 0.3 ? I.pondOver(mi) : null;
  if (pond) {
    const P = pond.plane; // where the line out from the core meets the (tilted) water
    const w = (P.a + P.bx * mc.x + P.bz * mc.z - mc.y) / (mu.y - P.bx * mu.x - P.bz * mu.z);
    if (w > out.ground) { out.ground = w; out.water = true; }
  }
  islandToWorld(mc, out.origin, true, body);
  islandToWorld(mu, out.dir, false, body);
  out.r *= s; out.ground *= s; // (island metres → world)
  return out;
}
/*
 * The island's pull is one-sided: on its planted side it pulls toward the garden (straight down
 * over it, and in toward it from above and out past the rim), fading with distance; never on the
 * underside, nor level with the rim out beside it. The planet pulls
 * the other way, so between them there's a balance point (about 60 m out from the garden): climb
 * past it and you fall onto the garden; climb back past it from the island, or step off its rim,
 * and you fall home to the planet. The underside and cliffs are off limits: no pull holds you
 * there, they only bounce you away.
 */
const ISLAND_PULL_FALLOFF = 60; // m from the garden where its pull is down to half
const zq = new THREE.Vector3();
const smooth01 = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Where p is over a moon's planted top ({ edge, h }, see island.js overTop), or null if far off. */
export function islandOverTop(p, moon = MOON) {
  zq.copy(p).sub(moon.center);
  if (zq.lengthSq() > (moon.reach + 90) ** 2) return null;
  zq.applyQuaternion(mUnspin.copy(moon.quat).invert()).divideScalar(moon.scale);
  const o = moon.island.overTop(mi.set(zq.dot(moon.X), zq.dot(moon.Y), zq.dot(moon.Z)));
  if (o && moon.scale !== 1) o.h *= moon.scale;
  return o;
}
/** A moon's "up" (out of its planted top) in the world right now. Writes into out. */
export const islandUp = (out, moon = MOON) => out.copy(moon.Y).applyQuaternion(moon.quat);

export const newGroundFrame = () => ({ origin: new THREE.Vector3(), dir: new THREE.Vector3(), r: 0, ground: 0, water: false });

const gfA = newGroundFrame(), gfB = newGroundFrame(), gfC = newGroundFrame();
const nT1 = new THREE.Vector3(), nT2 = new THREE.Vector3(), nP = new THREE.Vector3();
/** The island's real ground slope (surface normal) under point p. Writes into out. */
export function moonNormal(p, out, moon = MOON) {
  groundFrame(moon, p, gfA);
  const d = gfA.dir;
  nT1.crossVectors(d, Math.abs(d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
  nT2.crossVectors(d, nT1);
  const e = 0.5;
  const at = (g, t) => { groundFrame(moon, nP.copy(p).addScaledVector(t, e), g); return g.origin.addScaledVector(g.dir, g.ground); };
  const a = gfA.origin.clone().addScaledVector(d, gfA.ground);
  const b = at(gfB, nT1).sub(a);
  const c = at(gfC, nT2).sub(a);
  out.crossVectors(b, c).normalize();
  if (out.dot(d) < 0) out.negate();
  return out;
}

/** Distance from a body's center to its walkable surface in unit direction d. */
export const groundRadius = (body, d) => body.radius + Math.max(body.height(d), body.floor);

/*
 * A moon's beam: the column hanging from its rim straight down to the planet (the light curtain,
 * Beam.jsx). Its pull works only in there. inBeam: 1 inside, 0 outside, with a soft edge a few
 * percent of the island's size wide. q: island point (metres); the moon's turn must be in mUnspin.
 */
const BEAM_SOFT = 0.03; // of the way out to the rim
const pcI = new THREE.Vector3(), bq = new THREE.Vector3();
function inBeam(m, q) {
  // The planet's centre in the island's frame (straight out of its planted top: it's tidally locked).
  pcI.copy(PLANET.center).sub(m.center).applyQuaternion(mUnspin).divideScalar(m.scale);
  pcI.set(pcI.dot(m.X), pcI.dot(m.Y), pcI.dot(m.Z));
  // Follow the line from the planet's centre through q to the ground's level, and see whether it
  // comes down inside the rim there. (The ground's height there isn't known until we know where
  // that is: start from the middle's, and correct it a few times.)
  const dy = q.y - pcI.y;
  if (Math.abs(dy) < 1e-6) return 0;
  let y0 = m.gardenY ??= m.island.topPoint(0, 0).y, over = null;
  for (let i = 0; i < 3; i++) {
    const t = (y0 - pcI.y) / dy;
    if (t <= 0) return 0;
    bq.copy(q).sub(pcI).multiplyScalar(t).add(pcI);
    over = m.island.overTop(bq);
    y0 = bq.y - over.h; // the ground there (over the rim's edge, beyond it)
  }
  return 1 - smooth01(1 - BEAM_SOFT, 1 + BEAM_SOFT, over.edge);
}

/** How far point p is inside a moon's beam (the light column down to the planet): 1 inside, 0 out. */
export function inMoonBeam(p) {
  let best = 0;
  for (const m of MOONS) {
    zq.copy(p).sub(m.center).applyQuaternion(mUnspin.copy(m.quat).invert()).divideScalar(m.scale);
    best = Math.max(best, inBeam(m, mi.set(zq.dot(m.X), zq.dot(m.Y), zq.dot(m.Z))));
  }
  return best;
}

/** Sum of every body's inverse-square pull at point p. Writes into `out`. */
const gUp = new THREE.Vector3(), gw = new THREE.Vector3();
export function gravityAt(p, out) {
  out.set(0, 0, 0);
  let moonish = 0; // how far the planet's pull is gone here: 1 near a moon's garden
  for (const m of MOONS) {
    zq.copy(p).sub(m.center);
    if (zq.lengthSq() >= (m.reach + 200) ** 2) continue;
    zq.applyQuaternion(mUnspin.copy(m.quat).invert()).divideScalar(m.scale);
    const pull = m.island.topPull(mi.set(zq.dot(m.X), zq.dot(m.Y), zq.dot(m.Z)), gUp);
    const pd = pull.dist * m.scale, ph = pull.h * m.scale; // (island metres → world)
    const beam = inBeam(m, mi);
    moonish = Math.max(moonish, beam * (1 - smooth01(EARTH_NEAR_MOON * m.scale, EARTH_FAR_MOON * m.scale, pd)));
    // On the planted side only (the underside doesn't pull), and only inside its beam: the column
    // from its rim down to the planet (so stepping off the rim lets you go).
    const above = smooth01(-4, 0, ph) * beam;
    const k = pd / (ISLAND_PULL_FALLOFF * m.scale);
    const mag = (MOON_GRAVITY * above) / (1 + k * k);
    // Island frame → world.
    gw.set(0, 0, 0).addScaledVector(m.X, gUp.x * mag).addScaledVector(m.Y, gUp.y * mag).addScaledVector(m.Z, gUp.z * mag);
    out.add(gw.applyQuaternion(m.quat));
  }
  for (const b of BODIES) {
    if (b.isMoon) continue; // their pull is above
    const dx = p.x - b.center.x;
    const dy = p.y - b.center.y;
    const dz = p.z - b.center.z;
    const r2 = Math.max(dx * dx + dy * dy + dz * dz, b.radius * b.radius);
    const r = Math.sqrt(r2);
    let mag = (b.surfaceGravity * b.radius * b.radius) / r2;
    if (EARTH_GRAVITY && b === PLANET) mag = b.surfaceGravity * (1 - moonish);
    out.x -= (dx / r) * mag;
    out.y -= (dy / r) * mag;
    out.z -= (dz / r) * mag;
  }
  return out;
}

/** Peak height above the launch point for a straight-up jump of speed v (Infinity = escapes). */
export function jumpApex(body, r0, v) {
  if (EARTH_GRAVITY && body === PLANET) return (v * v) / (2 * body.surfaceGravity);
  const mu = body.surfaceGravity * body.radius * body.radius;
  const inv = 1 / r0 - (v * v) / (2 * mu);
  const apex = inv <= 0 ? Infinity : 1 / inv - r0;
  // From the planet, a jump that leaves the atmosphere meets tripled gravity beyond it.
  if (body !== PLANET || r0 + apex <= ATMOSPHERE_RADIUS) return apex;
  const vEdge2 = v * v - 2 * mu * (1 / r0 - 1 / ATMOSPHERE_RADIUS); // speed² at the atmosphere's edge
  const invSpace = 1 / ATMOSPHERE_RADIUS - vEdge2 / (2 * SPACE_GRAVITY_MULT * mu);
  return invSpace <= 0 ? Infinity : 1 / invSpace - r0;
}

/** Speed needed at distance r from a body's center to escape its gravity for good. */
export function escapeSpeed(body, r) {
  if (EARTH_GRAVITY && body === PLANET) return Infinity; // (a pull that never weakens: nothing escapes it)
  const mu = body.surfaceGravity * body.radius * body.radius;
  if (body !== PLANET) return Math.sqrt((2 * mu) / r);
  // Climb to the atmosphere's edge at normal gravity, then out to infinity at triple gravity.
  if (r >= ATMOSPHERE_RADIUS) return Math.sqrt((2 * SPACE_GRAVITY_MULT * mu) / r);
  return Math.sqrt(2 * mu * (1 / r - 1 / ATMOSPHERE_RADIUS) + (2 * SPACE_GRAVITY_MULT * mu) / ATMOSPHERE_RADIUS);
}

/** Place an object on a body's surface with its local +Y pointing away from the body's center. */
export function surfaceMatrix(body, d, sink, scale, twist) {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
  q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), twist));
  const pos = d.clone().multiplyScalar(body.radius + body.height(d) - sink).add(body.center);
  return new THREE.Matrix4().compose(pos, q, new THREE.Vector3(scale, scale, scale));
}

/** A dry, grassy spot near the point under the moon, so the moon is in view from the start. */
// (The start (user: keep its look): the spot the search below found before the openings grew and
// their islands were planted, which moved what it finds. Kept while it's still dry land.)
const START_KEPT = new THREE.Vector3(0.881264108560795, 0.45277570210528717, -0.13552761543542147);
export function startDirection(avoid = []) {
  if (planetHeight(START_KEPT) > 1) return START_KEPT.clone();
  // On dry land near the moon side, in the most open spot found: as far as possible from every
  // plant and rock (taller ones need more room), so the bird starts in plain view.
  const r = rng(3);
  // Stones need a wide berth for their size (they block the view and the first steps); bushes a
  // few metres; trees room in proportion to their height. Only things near the search area count.
  const near = avoid
    .filter((t) => t.body === PLANET && !t.scree && t.dir.angleTo(MOON_DIR) < 1.25) // (the loose rocks keep clear of it instead: flora.js)
    .map((t) => ({ dir: t.dir, need: /oulder|hard|ock/.test(t.species) ? 2 + 4 * t.scale.x : /ush|twig/.test(t.species) ? 2.5 : 1.5 + (t.height || 0) * 0.5 }));
  let best = null;
  let bestRoom = -Infinity;
  for (let i = 0; i < 12000; i++) {
    const d = randomUnit(r);
    const h = planetHeight(d);
    const angle = d.angleTo(MOON_DIR);
    if (angle < 0.1 || angle > 1.1 || h < 1 || h > 8) continue;
    let room = Infinity;
    for (const t of near) {
      const m = t.dir.distanceTo(d) * PLANET_RADIUS - t.need;
      if (m < room) room = m;
      if (room <= bestRoom) break; // can't beat the best spot so far
    }
    if (room > bestRoom) { bestRoom = room; best = d; }
    if (room > 5) break;
  }
  return best || MOON_DIR.clone();
}
