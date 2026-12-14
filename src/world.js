// Shared world data: celestial bodies, terrain height functions, gravity and movement constants.
// Each body's terrain mesh, the player's ground collision and prop placement all use the
// same height function, so what you see is exactly what you walk on.
import * as THREE from 'three';

/* ---------- Bodies ---------- */
export const SEA = 0; // planet sea level, relative to its radius
export const PLANET_RADIUS = 100;
export const PLANET_GRAVITY = 9.8; // m/s² at the planet's surface (like Earth)
export const MOON_RADIUS = 60;
export const MOON_REACH = MOON_RADIUS * 1.25; // the farthest the moon reaches from its centre
// Same density as the planet, so surface gravity scales with radius: 14 × 30/100 = 4.2 m/s².
export const MOON_GRAVITY = PLANET_GRAVITY * (MOON_RADIUS / PLANET_RADIUS);
export const MOON_DISTANCE = PLANET_RADIUS + 100 + MOON_RADIUS * 1.3; // center to center: its near end about 100 m up
export const MOON_DIR = new THREE.Vector3(0.35, 0.8, 0.45).normalize();
// The sun circles the planet once every SUN_PERIOD seconds, on an orbit tilted like Earth's axis.
export const SUN_PERIOD = 120; // seconds per revolution (one full day/night cycle)
export const SUN_TILT = 0.4; // radians (~23°)
const SUN_START = Math.atan2(120, 90); // starting longitude: the spawn area begins in daylight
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

// The moon circles the planet at half the sun's speed: one revolution every 2 × SUN_PERIOD seconds.
export const MOON_PERIOD = SUN_PERIOD * 2;
// Orbit plane: through the moon's starting position, heading "east", so it rises and sets like the sun.
const MOON_EAST = new THREE.Vector3(0, 1, 0).cross(MOON_DIR).normalize();
export const MOON_AXIS = MOON_DIR.clone().cross(MOON_EAST).normalize();
/** Moon center at time t. Writes into out. */
export const orbitAngle = (t) => (t / MOON_PERIOD) * Math.PI * 2;
export function moonCenterAt(t, out) {
  return out.copy(MOON_DIR).applyAxisAngle(MOON_AXIS, orbitAngle(t)).multiplyScalar(MOON_DISTANCE);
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
export const CRASH_SPEED = 20; // m/s: hitting the planet's ground faster than this shatters you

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
  float rise = CLIFF_RISE + 1.3 * sin( d.x * 37.0 + d.z * 23.0 ) * sin( d.y * 31.0 - d.x * 19.0 );
  return h + c * ( h > 0.0 ? rise * smoothstep( 0.0, CLIFF_STEEP, h ) : -CLIFF_DROP * smoothstep( 0.0, CLIFF_STEEP, -h ) );
}
`.replace(/CLIFF_RISE/g, '4.2').replace(/CLIFF_DROP/g, '2.5').replace(/CLIFF_STEEP/g, '0.5');
/** Cliff shores: the land jumps up ~4 m right at the water and the seabed drops away below. */
function shoreShape(h, d) {
  const c = shoreType(d).cliff;
  if (c <= 0) return h;
  const rise = 4.2 + 1.3 * Math.sin(d.x * 37 + d.z * 23) * Math.sin(d.y * 31 - d.x * 19); // an uneven top
  return h + c * (h > 0 ? rise * step01(h, 0, 0.5) : -2.5 * step01(-h, 0, 0.5));
}
const planetHeight = (d) => shoreShape(PLANET_BASE_HEIGHT + sumWaves(PLANET_WAVES, d), d) + (CRATERS.length ? craterHeight(d) : 0);

// The moon: one long, chipped shard of dark stone. Its body is a polyhedron (big flat faces
// meeting at sharp edges) cut round a stretched ellipsoid, so it is long and slab-like rather than
// round. Shallow scoops with sharp rims are flaked out of its faces, and a few thin cracks run across.
// Its own axes (at its starting place): long along the pull toward the planet, broad along its
// orbit, thin across the orbit plane.
const MOON_FRAME = [MOON_DIR.clone(), MOON_EAST.clone(), MOON_AXIS.clone()];
const MOON_SHAPE = [1.25, 0.88, 0.72]; // half-lengths along those axes, in moon radii (a soft, rounded stone)
function moonSupport(n) {
  // How far the stretched ellipsoid reaches along direction n (in moon radii).
  let s = 0;
  for (let i = 0; i < 3; i++) {
    const k = n.dot(MOON_FRAME[i]) * MOON_SHAPE[i];
    s += k * k;
  }
  return Math.sqrt(s);
}
const MOON_PLANES = (() => {
  const r = rng(77);
  const out = [];
  for (let i = 0; i < 20; i++) {
    const n = randomUnit(r);
    // Few, broad faces; the outer end (away from the planet) tapers to a blunt point.
    const taper = 1 - 0.22 * Math.max(0, n.dot(MOON_DIR));
    out.push({ n, c: MOON_RADIUS * moonSupport(n) * taper * (0.84 + r() * 0.1) });
  }
  return out;
})();
const MOON_CHIPS = (() => {
  // Flake scars: each a shallow dish (a slice of a sphere), so its rim is a sharp edge.
  const r = rng(79);
  return Array.from({ length: 26 }, () => ({ d: randomUnit(r), w: 0.14 + r() * 0.26, depth: 1.5 + r() * 3.5 }));
})();
const MOON_CRACKS = (() => {
  const r = rng(78);
  return Array.from({ length: 4 }, () => ({ g: randomUnit(r), width: 0.5 + r() * 0.7, depth: 0.5 + r() * 0.8 }));
})();
const moonLocal = new THREE.Vector3();
const moonUnspin = new THREE.Quaternion();
/** Height of the moon's surface along a world direction from its centre (it turns, see moonSpinAt). */
function moonHeightNow(d) {
  return moonHeight(moonLocal.copy(d).applyQuaternion(moonUnspin.copy(MOON.quat).invert()));
}
/** Height along a direction in the moon's own (unturned) frame. */
function moonHeight(d) {
  // Soft minimum of the planes (edges rounded off over ~6 m) instead of their hard minimum.
  const S = 6;
  let sum = Math.exp(-(MOON_RADIUS * 2) / S);
  for (const p of MOON_PLANES) {
    const k = d.x * p.n.x + d.y * p.n.y + d.z * p.n.z;
    if (k > 1e-3) sum += Math.exp(-Math.min(p.c / k, MOON_RADIUS * 2) / S);
  }
  const rad = -S * Math.log(sum);
  let h = rad - MOON_RADIUS;
  for (const c of MOON_CHIPS) {
    const ang = Math.acos(Math.min(1, d.x * c.d.x + d.y * c.d.y + d.z * c.d.z));
    if (ang < c.w) h -= c.depth * 0.6 * (1 - (ang / c.w) ** 2) ** 2; // a smooth hollow
  }
  for (const g of MOON_CRACKS) {
    const across = Math.abs(d.x * g.g.x + d.y * g.g.y + d.z * g.g.z) * MOON_RADIUS; // metres from the crack's line
    if (across < g.width * 2) h -= g.depth * 0.6 * Math.exp(-((across / g.width) ** 2) * 2); // a soft groove
  }
  return h;
}

export const PLANET = {
  name: 'Planet',
  center: new THREE.Vector3(0, 0, 0),
  radius: PLANET_RADIUS,
  surfaceGravity: PLANET_GRAVITY,
  height: planetHeight,
  floor: -Infinity, // you walk along the seabed, under the water
};

export const MOON = {
  name: 'Moon',
  center: MOON_DIR.clone().multiplyScalar(MOON_DISTANCE), // moves along its orbit (see moonCenterAt)
  radius: MOON_RADIUS,
  surfaceGravity: MOON_GRAVITY,
  quat: new THREE.Quaternion(), // its current turn (see moonSpinAt)
  height: moonHeightNow,
  shapeHeight: moonHeight, // in its own frame, for building its mesh
  floor: -Infinity,
};

export const BODIES = [PLANET, MOON];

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

/** Distance from a body's center to its walkable surface in unit direction d. */
export const groundRadius = (body, d) => body.radius + Math.max(body.height(d), body.floor);

/** Sum of every body's inverse-square pull at point p. Writes into `out`. */
export function gravityAt(p, out) {
  out.set(0, 0, 0);
  for (const b of BODIES) {
    const dx = p.x - b.center.x;
    const dy = p.y - b.center.y;
    const dz = p.z - b.center.z;
    const r2 = Math.max(dx * dx + dy * dy + dz * dz, b.radius * b.radius);
    const r = Math.sqrt(r2);
    const mag = (b.surfaceGravity * b.radius * b.radius) / r2;
    out.x -= (dx / r) * mag;
    out.y -= (dy / r) * mag;
    out.z -= (dz / r) * mag;
  }
  return out;
}

/** Peak height above the launch point for a straight-up jump of speed v (Infinity = escapes). */
export function jumpApex(body, r0, v) {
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
  const r = rng(3);
  for (let i = 0; i < 20000; i++) {
    const d = randomUnit(r);
    const h = planetHeight(d);
    const angle = d.angleTo(MOON_DIR);
    if (angle > 0.2 && angle < 0.5 && h > 1.5 && h < 4 && avoid.every((t) => t.body !== PLANET || t.dir.distanceTo(d) > 0.08)) return d;
  }
  return MOON_DIR.clone();
}
