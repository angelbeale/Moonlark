// Shared world data: celestial bodies, terrain height functions, gravity and movement constants.
// Each body's terrain mesh, the player's ground collision and prop placement all use the
// same height function, so what you see is exactly what you walk on.
import * as THREE from 'three';
import { ISLAND, ISLAND2, ISLAND3, ISLAND_REACH } from './island.js';

/* ---------- Bodies ---------- */
export const SEA = 0; // planet sea level, relative to its radius
export const PLANET_RADIUS = 100;
export const PLANET_GRAVITY = 9.8; // m/s² at the planet's surface (like Earth)
// Earth gravity at all heights (user's trial, 2026-12-16): the planet pulls PLANET_GRAVITY however
// high you are, and there's no tripling in space. Except near a moon's garden, where the planet's
// pull is the old inverse-square one (else it would pull you off the moon), blending into the
// constant pull between EARTH_NEAR_MOON and EARTH_FAR_MOON from the garden.
// false: the old rules (inverse square everywhere, ×3 beyond the atmosphere).
export const EARTH_GRAVITY = true;
const EARTH_NEAR_MOON = 60, EARTH_FAR_MOON = 100; // m from a moon's garden
// The moon is the floating island from the BLDG study, about 120 m long (see island.js).
export const MOON_RADIUS = 30; // a nominal size (for escape speed and the like): it's a slab, not a ball
export const MOON_REACH = ISLAND_REACH + 2; // the farthest the island reaches from its centre (the larger moon's)
export const MOON_GRAVITY = 4; // m/s² (before the planet's pull against it), pulling into the slab: light on its feet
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
  return out.copy(moon ? moon.dir0 : MOON_DIR).applyAxisAngle(MOON_AXIS, orbitAngle(t)).multiplyScalar(MOON_DISTANCE);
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

function makeWaves(seed, count, f0, df, a0) {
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
float shoreShape( float h, vec3 d ) {
  float c = shoreCliff( d );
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
`;
/**
 * Cliff shores: the land climbs 1.5–6 m from the water and the seabed drops away below. Along the
 * coast the height, how sharply it climbs and whether it climbs in one slope or two (with a ledge
 * between) all wander, so it reads as worn rock rather than one even wall. Same as SHORE_GLSL.
 */
function shoreShape(h, d) {
  const c = shoreType(d).cliff;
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
const planetHeight = (d) => rawHeight(d) - pondDeepening(d) + (CRATERS.length ? craterHeight(d) : 0);

export const PLANET = {
  name: 'Planet',
  center: new THREE.Vector3(0, 0, 0),
  radius: PLANET_RADIUS,
  surfaceGravity: PLANET_GRAVITY,
  height: planetHeight,
  floor: -Infinity, // you walk along the seabed, under the water
};

/** A floating-island moon: its island (island.js), where it starts on the orbit, and its frame. */
function makeMoon(name, island, dir0, X, Y, Z) {
  return {
    name,
    isMoon: true,
    island,
    dir0,
    X, Y, Z, // the island's axes in the moon's own frame
    toMoon: new THREE.Matrix4().makeBasis(X, Y, Z),
    reach: island.REACH + 2,
    center: dir0.clone().multiplyScalar(MOON_DISTANCE), // moves along its orbit (see moonCenterAt)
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
  for (const m of MOONS) { moonCenterAt(t, m.center, m); moonSpinAt(t, m.quat); }
}
/** The moon nearest point p (by distance from its centre). */
export function nearestMoon(p) {
  let best = MOON, bd = Infinity;
  for (const m of MOONS) { const d = p.distanceToSquared(m.center); if (d < bd) { bd = d; best = m; } }
  return best;
}

export const BODIES = [PLANET, ...MOONS];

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
  return point ? out.add(moon.center) : out;
};
/** World point p in a moon's island frame (metres). Writes into out. */
export const worldToIsland = (p, out, moon = MOON) => {
  zq.copy(p).sub(moon.center).applyQuaternion(mUnspin.copy(moon.quat).invert());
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
  mq.copy(p).sub(body.center);
  const far = mq.length() - body.reach; // well clear of it: skip measuring its ground exactly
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
  zq.applyQuaternion(mUnspin.copy(moon.quat).invert());
  return moon.island.overTop(mi.set(zq.dot(moon.X), zq.dot(moon.Y), zq.dot(moon.Z)));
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
  pcI.copy(PLANET.center).sub(m.center).applyQuaternion(mUnspin);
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
    zq.copy(p).sub(m.center).applyQuaternion(mUnspin.copy(m.quat).invert());
    best = Math.max(best, inBeam(m, mi.set(zq.dot(m.X), zq.dot(m.Y), zq.dot(m.Z))));
  }
  return best;
}

/** Sum of every body's inverse-square pull at point p. Writes into `out`. */
const gUp = new THREE.Vector3(), gw = new THREE.Vector3();
export function gravityAt(p, out) {
  out.set(0, 0, 0);
  let moonish = 0; // how much the old (inverse-square) planet pull applies here: 1 near a moon's garden
  for (const m of MOONS) {
    zq.copy(p).sub(m.center);
    if (zq.lengthSq() >= (m.reach + 200) ** 2) continue;
    zq.applyQuaternion(mUnspin.copy(m.quat).invert());
    const pull = m.island.topPull(mi.set(zq.dot(m.X), zq.dot(m.Y), zq.dot(m.Z)), gUp);
    const beam = inBeam(m, mi);
    moonish = Math.max(moonish, beam * (1 - smooth01(EARTH_NEAR_MOON, EARTH_FAR_MOON, pull.dist)));
    // On the planted side only (the underside doesn't pull), and only inside its beam: the column
    // from its rim down to the planet (so stepping off the rim lets you go).
    const above = smooth01(-4, 0, pull.h) * beam;
    const k = pull.dist / ISLAND_PULL_FALLOFF;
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
    if (EARTH_GRAVITY && b === PLANET) mag = b.surfaceGravity + (mag - b.surfaceGravity) * moonish;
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
export function startDirection(avoid = []) {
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
