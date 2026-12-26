import { RAIN_CENTRE, startInRain } from './weather.js';
import { leafFocus, updateGrassTrail, carryGrassTrail } from './leafSway.js';
import { THREAT } from './threats.js';
import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Character, useCharacterRefs, animateCharacter } from './Bird.jsx';
import { animateWolf, groundWolf, WOLF_RUN, WOLF_SWIM, WOLF_BODY, WOLF_WADE, wolfTurnRate } from './Wolf.jsx';
import { PLAYER, setPlayerKind } from './playerKind.js';
import { COLLIDERS, FLORA } from './flora.js';
import * as THREE from 'three';
import Feathers, { emitImpact, emitCrash, emitSplash, emitFeather, clearDebris } from './Feathers.jsx';
import { updateWake } from './wake.js';
import Craters, { addCrater, clearCraters } from './Craters.jsx';
import { TOUCH, DRAG_TURN } from './touch.js';
import { IS_MAC, DIVE_KEYS, isDiveKey, takesShortcut } from './diveKey.js';
import {
  VIEW, islandToWorld, groundFrame, newGroundFrame, moonNormal, islandOverTop, islandUp, ISLAND_Y, BODIES, PLANET, MOON, MOON2, MOON3, MOON_B, MOON_B2, MOON_B3, MOON_C, ISLES_B, nearestMoon, placeMoons, WORLD_TIME, SEA, ATMOSPHERE_RADIUS, LIFT_THRUST, SPACE_TIME_LIMIT, SPACE_RESPAWN_TIME, CRASH_SPEED, JUMP_RUN_HEIGHT, WATER_WALK_SPEED, escapeSpeed, spaceGravityFactor, EARTH_GRAVITY, JET_THRUST, gravityAt, groundRadius, startDirection,
  START_SPEED, GROUND_ACCEL, GROUND_FRICTION, BRAKE, TURN_RATE,
  AIR_DRAG, inPortal, WORLDS, WORLD_A, WORLD_B, WORLD_C, WORLD_D, nearestPortal, setBirdWorld, PORTAL_BIRD,
} from './world.js';
import { ISLAND_SCALE } from './island.js';

import { islandPlants } from './islandPlants.js';
import { PRESETS } from './islandTree.js';
import { isRock, rocksNear, rockHit } from './rocks.js';

// The tree trunks among the colliders (the rocks left out), worked out again only when the colliders
// change (another world): not sorted out afresh every frame (user 2026-12-22: speed).
let TRUNKS = [], TRUNKS_FIRST = null, TRUNKS_N = -1;
function trunks(all) {
  if (all[0] !== TRUNKS_FIRST || all.length !== TRUNKS_N) { TRUNKS = all.filter((t) => !isRock(t)); TRUNKS_FIRST = all[0]; TRUNKS_N = all.length; }
  return TRUNKS;
}

// A moon's tree trunks, as upright cylinders in island metres { base, radius, height }. (Its
// boulders and stones are stood on and bumped into by their real shape: rocks.js.)
const moonColliders = new Map();
function getMoonColliders(moon = MOON) {
  if (moonColliders.has(moon)) return moonColliders.get(moon);
  const S = ISLAND_SCALE;
  const at = (p) => new THREE.Vector3(p.x * S, p.y * S + moon.island.OFFSET_Y, p.z * S);
  const { trees } = islandPlants(moon.island);
  const list = [
    ...trees
      .filter((t) => (PRESETS[t.kind]?.radius?.[0] ?? 0) > 0.1)
      .map((t) => ({ base: at(t.p), radius: PRESETS[t.kind].radius[0] * t.scale * S * 0.8, height: 6 })),
  ];
  moonColliders.set(moon, list);
  return list;
}
const Y_UP = new THREE.Vector3(0, 1, 0);

const V = () => new THREE.Vector3();


// Close to a moon you move with it (its frame), so you can stand on it while it orbits.
const MOON_FRAME_OUT = 240; // m past the moon's reach, from its center: the farthest out you can ride along with it
const hitGF = newGroundFrame(); // ground under the player, per body
const camGF = newGroundFrame(); // ground under the camera
const moonPrev = new THREE.Vector3();
const moonPrevQ = new THREE.Quaternion();
const moonSpin = new THREE.Quaternion();
const moonStep = new THREE.Vector3();
const BODY_HEIGHT = 0.95; // feet → middle of the body

const NO_KEYS = {}; // limp or crashed: no controls
const HEAD_HEIGHT = 1.8; // feet to head: when this point is below sea level, you're under water
const RESPAWN_DELAY = 6; // seconds after crashing
const GHOST_MAX = 30; // s: caught by the hawk in the air, the longest before respawning (it respawns as soon as the camera reaches the ground)
const LIMP_PULL = 4; // gravity multiplier while passed out beyond the atmosphere
const LIMP_BRAKE = 0.6; // per second: outward speed lost while passed out
const GLIDE_ALIGN = 2.2; // per second: how fast a glide's momentum swings round to the heading
const SWIPE_BEAT = 0.4; // s: one swipe up is Space held this long (a jump, or one wing beat)
const DIVE_OPEN = 0.6; // s: how fast the wings open again when you take over in a dive
const DIVE_EASE = 3; // s: how long the bird takes to fold its wings into a dive (letting go)
const DIVE_SNAP = 0.3; // s: the same, asked for (a swipe down, or the dive key): an immediate nose dive (user)
const DIVE_TURN = 2.5; // rad/s: and the flight path tips straight over into it at this rate
const DIVE_DELAY = 0.5; // s: hands off this long in the air before the bird noses over into a dive
// Flight: a point mass with lift and drag (lift = LIFT_K·air·v²·CL, drag likewise with CD).
const LIFT_K = 0.072; // 1/m: air density × wing area / (2 × mass), for a cormorant (2.5 kg, 0.3 m²)
const CL_MAX = 1.4; // the most lift the spread wings give (just short of a stall)
const CL_MIN = -0.6; // pushing down (needed on this small planet when flying faster than orbit)
const CL_TUCK = 0.25; // with the wings tucked into a dive, only a little lift either way
const CL_SLOPE = 5; // lift coefficient per radian of angle of attack (for the bird's pitch)
const CD0 = 0.016; // drag of the spread wings and body at zero lift
const CD0_TUCK = 0.008; // tucked: a streamlined dart
const INDUCED_DRAG = 0.06; // drag that comes with lift (CD = CD0 + k·CL²): a lift-to-drag of about 16
const MAX_LOAD = 4; // g: the hardest the wings can pull (a pull-out's tightest arc)
const PATH_RATE = 1.5; // per second: how briskly the bird steers its flight path toward its aim
const GLIDE_GAMMA = THREE.MathUtils.degToRad(-5); // a glide's shallow descent (user, testing: 5°, was 3.8°): it sinks about 8.7% of its speed
const DIVE_GAMMA = THREE.MathUtils.degToRad(-45); // a dive's descent, wings tucked (user: 45°; was 20°, first a near-vertical 77°)
const SWOOP_SPEED = 18; // m/s: in a swoop, speed above this is turned into climb
const SWOOP_HOLD = 1.2; // s: how long a swoop holds its climb
const SWOOP_ROUND = 1.5; // s: how long it takes to round over the top into a glide
const SWOOP_STEEP = 1.3; // how steeply a swoop climbs for its spare speed
const SWOOP_MAX_CLIMB = 0.7; // rad: the steepest a swoop climbs (40°)
const WALK_SPEED_BIRD = 2.6; // m/s: on the ground the bird always walks (a waddle)
const MAX_CLIMB = 12; // m/s: fastest climb on flapping wings
// How much the air holds up a wing: everywhere, now. (It used to die away to nothing at the edge
// of the atmosphere, leaving the bird tucked and helpless up there; user: no altitude limit.) The air
// is the same at every height.
function wingAir() {
  return 1;
}
// The moon keeps its own thin air: wings work up to MOON_AIR m above its ground, fading the same way
// (it sits mostly outside the planet's atmosphere, where they would otherwise be dead).
const MOON_AIR = 90;
const RIM_LEAP = 7; // m/s: the push off the island's rim, toward the planet
const RETURN_RADIUS = 340; // m from the planet's centre (just past the island's far side)
const RETURN_BRAKE = 2; // per second: outward speed lost beyond it
const RETURN_PULL = 6; // m/s²: extra pull home beyond it
const ORBIT_FLOOR = 60; // m up: above this (eased in over 30 m), no going into orbit...
const ORBIT_FRACTION = 0.85; // ...sideways speed is held under this share of the orbital speed there...
const ORBIT_BLEED = 1.5; // ...the excess fading at this rate (per second)
// Landing on the island: coming down toward the garden (from 20–90 m up), the bird dives nose-first
// straight at it, then at FLARE_HEIGHT swings level and floats down onto it. Space takes back control.
const LAND_DIVE_SPEED = 18; // m/s: the dive
const FLARE_HEIGHT = 20; // m above the ground: level out here
const TOUCH_SPEED = 3; // m/s: the descent at touchdown
const FLARE_GLIDE = 4; // m/s: a little forward glide through the flare
const LAND_SLIDE = 8; // m/s: how fast WASD moves you across the garden in the dive
const GARDEN_GRAVITY = 8.7; // m/s²: on the island's garden, the same as on the planet's land
const GARDEN_GRAVITY_TOP = 8; // m above the garden: the planet-strength pull fades out between 4 m and this
const LAND_START_SINK = 3; // m/s: coming down toward the garden faster than this starts a landing
const moonGF = newGroundFrame();
const rideGF = newGroundFrame(); // (the moon's ground, for the halfway rule)
function moonAir(p) {
  groundFrame(nearestMoon(p), p, moonGF);
  const x = Math.max(0, moonGF.r - moonGF.ground) / MOON_AIR;
  if (x >= 1) return 0;
  const w = 1 - x * x * x * x;
  return w * w;
}
/** Wing air at p: the planet's atmosphere or the moon's, whichever holds up more. */
function airAt(p) {
  return Math.max(wingAir(p.length()), moonAir(p));
}
const AIR_TURN = 2.2; // rad/s: how fast the heading turns toward WASD in the air
const FLOAT_DEPTH = 0.5; // water deeper than this, you float on it
const WOLF_FLOAT = 1.0; // m: the wolf (its long legs) stands, and runs, in water up to this deep (user); deeper, it swims
const floatDepth = () => (PLAYER.kind === 'wolf' ? WOLF_FLOAT : FLOAT_DEPTH);
const LAND_LEAD = 0.3; // s: the landing animation starts this long before touchdown...
const LAND_MIN_H = 2; // ...but no lower than this (m), so slow landings still flare...
const LAND_MAX_H = 9; // ...and no higher than this (m)
const PLUNGE_SPEED = 9; // hit deep water faster than this from the air and you go under
const BUOYANCY_NET = 1.2; // the buoyancy beats gravity by this (in g)
// Under water, flying turned over. The dive key (or a swipe down, SWIPE_BEAT long) swims you down, nose first
// (DIVE_SWIM_*), against the buoyancy (which beats gravity by 1.2 g).
// WASD (or a finger down) swims you along, gliding up at SWIM_GLIDE (the buoyancy held off the way
// the wings hold off gravity). Nothing for SURFACE_DELAY and the buoyancy takes you back up.
// The dive key swims you down, nose first, along your heading at DIVE_SWIM_GAMMA, easing to DIVE_SWIM_SPEED.
const DIVE_SWIM_GAMMA = THREE.MathUtils.degToRad(45);
const DIVE_SWIM_SPEED = 3.5; // m/s
const DIVE_SWIM_EASE = 3; // /s
const SWIM_PUSH = 18; // m/s² along, with WASD (about 11 m/s against the water drag; user: 2x the first 6, after trying 3x, then +50%)
const SWIM_GLIDE = THREE.MathUtils.degToRad(5); // the glide's gentle rise
const SURFACE_DELAY = 0.2; // s
const RISE_GAMMA = THREE.MathUtils.degToRad(45); // the rise to the surface: the nose-dive turned over
const RISE_TURN = 2.5; // /s: how fast the way you're going bends round to it
const BUOYANCY = 1 + BUOYANCY_NET;
// The openings' pull and launch (user): the pull reaches PORTAL_PULL_REACH times the lip's radius out from
// the middle of the opening's plane, up to PORTAL_PULL m/s² near it; within PORTAL_HOLD m over the plane, over
// the opening, it draws you in at PORTAL_DRAW m/s; out the other side you're launched at PORTAL_LAUNCH m/s.
// Through an opening the camera trails along the bird's own path (user: it must follow it without a
// break): it takes to the path over CAM_PATH_IN s as the bird is drawn in, keeps to it until the bird
// is out of the water on the other side, then eases back to its usual place over CAM_PATH_OUT s.
const CAM_PATH_IN = 0.5, CAM_PATH_OUT = 2.5, CAM_TRAIL = 120; // s, s, frames kept
const VIEW_ROLL = THREE.MathUtils.degToRad(80), VIEW_ROLL_END = 0.35, VIEW_ROLL_MIN = 0.6, VIEW_ROLL_KEEP = 3, VIEW_ROLL_BIG = 0.6; // rad/s, rad, rad/s, rad/s, rad: the camera's up, eased (the roll through an opening)
const CAM_ROCK_GAP = 0.8; // m: in an opening's channel, the camera's distance kept from its rock
const PORTAL_PULL_REACH = 1.2, PORTAL_DEPTH_PULL = 14, PORTAL_PULL = 30, PORTAL_HOLD = 10, PORTAL_DRAW = 16, PORTAL_LAUNCH = 7, PORTAL_LAUNCH_TIME = 6, PORTAL_LAUNCH_TILT = 0.44, PORTAL_GRACE = 5;
// (Out the other side it rises at PORTAL_LAUNCH m/s, slowly enough to watch it come up through the
// water (user: it was over before you saw it), then leaps clear of the surface at PORTAL_LEAP m/s, splashing.)
const PORTAL_LEAP = 9;
const PORTAL_PULL_DEEP = 5, PORTAL_PULL_EASE = 2; // m (user: was 10, 2026-12-26 half as deep): no pull till you've dived this deep; full within this much more
let DEBUG_HOOKS = false; // (?debug: test hooks)
const _pullDir = new THREE.Vector3();
const TRY_PORTAL = new THREE.Vector3(0.328, 0.602, -0.728); // (key 4: the opening in the deepest lake)
/*
 * Where J (or 5) puts you in the new world (user: on land).
 */
// (Key 5 (and J): pinned where the user chose, with P, 2026-12-21, facing the way they faced. The game's
// own start is not this: it stays where it is.)
const NEW_WORLD_START = new THREE.Vector3(-0.14349, 0.02702, 0.98928).normalize();
const NEW_WORLD_LOOK = new THREE.Vector3(0.807, 0.581, 0.101);
let landSpawnB = null;
function newWorldLanding() {
  landSpawnB ??= { d: NEW_WORLD_START.clone(), look: tangentize(NEW_WORLD_LOOK.clone(), NEW_WORLD_START) };
  return landSpawnB;
}
const BODY_CLEAR = 0.35; // m: how far round the bird the edge's steep lip is kept off (see 'the lip is steep') // upward push under water, in multiples of gravity (when not diving)

/** Project v onto the plane perpendicular to up and normalize, with a fallback if degenerate. */
// The crocodiles' bodies: solid. Land on one's back and you stand there, carried along as it
// moves; walk or fly into its side and you're pushed off it. (Each body is a run of oval
// cross-sections, snout to tail: see THREAT.backs.)
const CROC_BACK = { name: 'crocodile', center: PLANET.center }; // (what you stand on, on a crocodile's back)
const BIRD_GIRTH = 0.2; // m: the bird's own half-width, against a crocodile's side
const ROCK_GIRTH = 0.3; // m: how close the bird's middle comes to a rock's side
const ROCK_STEP = 0.6; // m: below a rock's top no more than this, you're put on top (a kerb's step)
const rk = { u: new THREE.Vector3(), o: new THREE.Vector3(), d: new THREE.Vector3(), p: new THREE.Vector3(), off: new THREE.Vector3(), out: new THREE.Vector3(), at: new THREE.Vector3() };
const STEP_UP = 0.5; // m: below its back no more than this, you're put on top (not pushed off the side)
const cb = { u: new THREE.Vector3(), seg: new THREE.Vector3(), q: new THREE.Vector3(), m: new THREE.Vector3(), side: new THREE.Vector3(), mv: new THREE.Vector3() };
// The wolf's attack reaching a crocodile: its jaws or paw (WOLF_REACH ahead of its feet, a little up)
// within WOLF_STRIKE of the body's side. The side it came from: a blow at its head from ahead of its
// snout (or as it lunges at the wolf), the front; else its left or right, by which side of its body the
// wolf is on (from behind too: the pack has front hits only).
const PORTAL_PAST = 20; // m: how far past an opening's plane the bird can be and still be going through it
const WOLF_STRIKE_AT = 0.3, WOLF_REACH = 2.6, WOLF_STRIKE = 1.4; // s into the attack; m; m
const WOLF_STEER = 5; // per s: how fast the wolf's heading closes on the way it's steered (eased)
const ws = { at: new THREE.Vector3(), u: new THREE.Vector3(), seg: new THREE.Vector3(), m: new THREE.Vector3(), q: new THREE.Vector3(), left: new THREE.Vector3(), to: new THREE.Vector3() };
function wolfStrike(s) {
  if (WORLDS.bird === WORLD_B) return; // (the crocodiles are the first world's and the marsh's)
  const u = ws.u.copy(s.pos).sub(PLANET.center).normalize();
  const at = ws.at.copy(s.pos).addScaledVector(s.face, WOLF_REACH).addScaledVector(u, 1);
  let best = null;
  for (const back of THREAT.backs) {
    if (!back || back.croc.hidden || back.croc.mode === 'carry' || back.croc.world !== WORLDS.bird) continue;
    const S = back.secs;
    if (at.distanceTo(S[Math.floor(S.length / 2)].p) > 15 * back.croc.size) continue;
    for (let i = 0; i < S.length - 1; i++) {
      const A = S[i], B = S[i + 1];
      ws.seg.subVectors(B.p, A.p);
      const t = THREE.MathUtils.clamp(ws.q.subVectors(at, A.p).dot(ws.seg) / Math.max(ws.seg.lengthSq(), 1e-6), 0, 1);
      ws.m.copy(A.p).addScaledVector(ws.seg, t);
      const gap = at.distanceTo(ws.m) - (A.hw + (B.hw - A.hw) * t);
      if (gap < WOLF_STRIKE && (!best || gap < best.gap)) best = { gap, croc: back.croc, i, head: S[0].p, neck: S[1].p, back: S[Math.min(3, S.length - 1)].p };
    }
  }
  if (!best) return;
  const c = best.croc;
  const fwd = ws.seg.subVectors(best.neck, best.back); // (the way its body points, shoulders to neck: not its head, turned at the wolf, nor c.heading, which can lag)
  fwd.addScaledVector(u, -fwd.dot(u)).normalize();
  const left = ws.left.crossVectors(u, fwd).normalize(); // (its left)
  const to = ws.to.subVectors(s.pos, best.neck);
  to.addScaledVector(u, -to.dot(u));
  const snout = ws.q.subVectors(best.head, best.neck); // (the way its head points)
  const ahead = s.pos.distanceTo(best.head) < 3 * c.size && ws.m.subVectors(s.pos, best.head).dot(snout.normalize()) > -0.6 * c.size; // (the wolf at its head, not back past its jaw)
  c.hitFrom = c.mode === 'lunge' || ahead ? 'F' : to.dot(left) > 0 ? 'FL' : 'FR';
}

function standOnCrocs(s, prevGround) {
  THREAT.riding = null;
  if (s.caught || s.broken) return;
  const u = cb.u.copy(s.pos).sub(PLANET.center).normalize();
  if (WORLDS.bird === WORLD_B) return; // (the crocodiles are the first world's and the marsh's)
  for (const back of THREAT.backs) {
    if (!back || back.croc.mode === 'lunge' || back.croc.world !== WORLDS.bird) continue; // (its snout lets the bird into its jaws)
    const S = back.secs;
    if (s.pos.distanceTo(S[Math.floor(S.length / 2)].p) > 12 * back.croc.size) continue;
    let hit = null;
    for (let i = 0; i < S.length - 1; i++) {
      const A = S[i], B = S[i + 1];
      cb.seg.copy(B.p).sub(A.p).addScaledVector(u, -cb.seg.copy(B.p).sub(A.p).dot(u)); // (its run, level)
      const L2 = cb.seg.lengthSq();
      if (L2 < 1e-6) continue;
      const t = THREE.MathUtils.clamp(cb.q.copy(s.pos).sub(A.p).dot(cb.seg) / L2, 0, 1);
      cb.m.copy(A.p).lerp(B.p, t);
      cb.q.copy(s.pos).sub(cb.m);
      const h = cb.q.dot(u); // the bird's feet above (+) or below (−) the body's middle there
      cb.q.addScaledVector(u, -h);
      const sd = cb.q.length(), hw = A.hw + (B.hw - A.hw) * t + BIRD_GIRTH, hh = A.hh + (B.hh - A.hh) * t;
      if (sd >= hw) continue;
      const k = Math.sqrt(1 - (sd / hw) ** 2), top = hh * k;
      if (h > top || h < -top - 1) continue;
      const stand = h > top - STEP_UP || prevGround === CROC_BACK;
      const depth = stand ? top - h : hw - sd;
      if (!hit || depth < hit.depth) hit = { depth, stand, i, t, side: cb.side.copy(cb.q).divideScalar(Math.max(sd, 1e-4)).clone() };
    }
    if (!hit) continue;
    if (hit.stand) {
      // On its back: lifted onto it, and carried along with it.
      s.pos.addScaledVector(u, hit.depth);
      const A = S[hit.i], B = S[hit.i + 1];
      s.pos.add(cb.mv.copy(A.p).sub(A.prev).lerp(cb.q.copy(B.p).sub(B.prev), hit.t));
      const vn = s.vel.dot(u);
      if (vn < 0) s.vel.addScaledVector(u, -vn);
      s.ground = CROC_BACK;
      THREAT.riding = back.croc;
    } else {
      // Against its side: pushed out.
      s.pos.addScaledVector(hit.side, hit.depth);
      const into = s.vel.dot(hit.side);
      if (into < 0) s.vel.addScaledVector(hit.side, -into);
    }
  }
}

function tangentize(v, up) {
  v.projectOnPlane(up);
  if (v.lengthSq() < 1e-6) v.set(1, 0, 0).projectOnPlane(up);
  if (v.lengthSq() < 1e-6) v.set(0, 0, 1).projectOnPlane(up);
  return v.normalize();
}

/** A start in the new world: on land near its opening there (newWorldLanding), as 5 brings you. */
function newWorldState() {
  const s = spawnState();
  setBirdWorld(WORLD_B);
  WORLDS.cam = WORLD_B;
  const { d, look } = newWorldLanding();
  s.pos.copy(d).multiplyScalar(groundRadius(PLANET, d));
  s.up.copy(d); s.fwd.copy(look); s.face.copy(look);
  s.ground = PLANET;
  return s;
}
/** A start in the marsh world (K, a test: user): on an island not far from its opening's pool, looking out over the marsh. */
function marshWorldState() {
  const s = spawnState();
  setBirdWorld(WORLD_C);
  WORLDS.cam = WORLD_C;
  const P = WORLD_C.portals[0], d = new THREE.Vector3();
  let found = null;
  for (let m = P.reach + 6; m < 160 && !found; m += 2) for (let k = 0; k < 24 && !found; k++) { // (past the opening's rim and its slopes)
    const th = (k / 24) * Math.PI * 2;
    d.copy(P.u).addScaledVector(P.a, (Math.cos(th) * m) / PLANET.radius).addScaledVector(P.b, (Math.sin(th) * m) / PLANET.radius).normalize();
    if (WORLD_C.height(d) > SEA + 0.12) found = d.clone();
  }
  found ??= P.u.clone();
  const out = tangentize(found.clone().sub(P.u), found);
  s.pos.copy(found).multiplyScalar(groundRadius(PLANET, found));
  s.up.copy(found); s.fwd.copy(out); s.face.copy(out);
  s.ground = PLANET;
  return s;
}
/** How deep the sea is over the ground along direction d, in the bird's world (the rock planet's tide moves: PLANET.sea). */
const wetDepth = (d) => PLANET.sea(d) - PLANET.height(d);
const tmpSeaDir = new THREE.Vector3();
/** A start on the black rock planet (L, a test: user): on rock the tide has left, well clear of the water. */
function rockWorldState() {
  const s = spawnState();
  setBirdWorld(WORLD_D);
  WORLDS.cam = WORLD_D;
  const r = Math.random, d = new THREE.Vector3();
  let found = null;
  for (let k = 0; k < 400 && !found; k++) { // (out of the water, 2 m and more, and not about to be soon: on the ebbing side)
    d.set(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1); if (d.lengthSq() > 1 || d.lengthSq() < 1e-3) continue; d.normalize();
    if (WORLD_D.height(d) - WORLD_D.tide(d) > 2 && WORLD_D.tide(d, WORLD_TIME.t + 10) < WORLD_D.tide(d)) found = d.clone();
  }
  found ??= d.set(0, 1, 0).clone();
  const look = tangentize(new THREE.Vector3(0, 0, 1), found);
  s.pos.copy(found).multiplyScalar(groundRadius(PLANET, found));
  s.up.copy(found); s.fwd.copy(look); s.face.copy(look);
  s.ground = PLANET;
  return s;
}
function spawnState() {
  setBirdWorld(WORLD_A); // (every start is in this world)
  WORLDS.cam = WORLD_A;
  const d = startDirection(FLORA); // in the open: clear of every tree, bush and rock
  const fwd = tangentize(new THREE.Vector3(0, 0, 1), d);
  return {
    pos: d.clone().multiplyScalar(groundRadius(PLANET, d)), // feet on the ground (a drop would crash you)
    vel: V(),
    up: d.clone(), // smoothed local "up" (away from whatever gravity dominates)
    fwd, // camera heading, tangent to the surface
    face: fwd.clone(), // direction the character faces
    ground: PLANET, // the body currently stood on, or null when airborne
    spaceHeld: false, // Space was down last step (jumps fire on the press, not while held)
    jumpHold: false, // the Space press that jumped is still held (it doesn't also fire the lift thrusters)
    launchBody: null, // body the current jump left from
    escaped: false, // currently above that body's escape velocity
    hudT: 0,
    spaceTime: 0, // seconds spent beyond the atmosphere on this trip
    limp: 0, // seconds limp (0 = conscious)
    tumble: 0, // s still to fall upside down, flapping, after a marsh hawk's strike (MarshHawks.jsx)
    under: false, // below the surface of deep water (diving, or bobbing back up)
    beatsSeen: TOUCH.beats, // swipes already turned into wing beats
    divesSeen: TOUCH.dives, // swipes down already acted on
    pressesSeen: TOUCH.presses,
    touchDive: false, // diving from a swipe down
    strokeLeft: 0, // s of the current swipe-down stroke in the water still to go
    beatLeft: 0, // s of the current swipe's wing beat still to go
    diving: false, // airborne with hands off: nosing down toward the ground
    broken: 0, // seconds since crashing (0 = in one piece)
    featherCool: 0, // seconds until the next knock can shed feathers
  };
}

/** For reviewing a moon (keys 1, 2 and 3): a fresh start just short of its
 * pond and facing it: on the first moon, in the clearing where it runs in; on the second, round
 * whichever pond has the most open ground by it (fewest shrubs, so the camera isn't in them). */
function moonSpawnState(moon = MOON) {
  const s = spawnState();
  const I = moon.island, T = I.T;
  // Round a pond, a little out from its bank: in the clearing, or where the fewest shrubs stand
  // within FOLIAGE_R (study units). With no pond (the small moon), in the middle, facing along it.
  const FOLIAGE_R = 2;
  const { foliage } = islandPlants(I);
  let P = T.pond ?? { x: 1, z: 0, waterY: I.topPoint(1, 0).y, shore: () => 0 };
  let best = -Infinity, bx = T.pond ? P.x : -0.6, bz = T.pond ? P.z : 0;
  for (const pond of T.hasClearing && T.pond ? [T.pond] : T.ponds) {
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      const d = 1.6 * pond.shore(c, sn), x = pond.x + c * d, z = pond.z + sn * d;
      const on = T.hasClearing ? T.clearing(x, z)
        : -foliage.reduce((n, f) => n + (Math.hypot(f.p.x - x, f.p.z - z) < FOLIAGE_R), 0) - 0.1 * Math.hypot(x, z);
      if (on > best) { best = on; bx = x; bz = z; P = pond; }
    }
  }
  const p = islandToWorld(I.topPoint(bx, bz), new THREE.Vector3(), true, moon);
  const gf = groundFrame(moon, p, newGroundFrame());
  s.pos.copy(gf.origin).addScaledVector(gf.dir, gf.ground);
  s.up.copy(gf.dir);
  const toPond = islandToWorld(new THREE.Vector3(P.x * ISLAND_SCALE, P.waterY, P.z * ISLAND_SCALE), new THREE.Vector3(), true, moon).sub(s.pos);
  s.fwd.copy(tangentize(toPond, gf.dir));
  s.face.copy(s.fwd);
  s.ground = moon;
  s.onIsland = true;
  return s;
}

/** Altitude above the nearest body's surface, and which body that is. */
const nearGF = newGroundFrame();
function nearestSurface(p) {
  let best = null;
  let alt = Infinity;
  for (const b of BODIES) {
    groundFrame(b, p, nearGF);
    const a = nearGF.r - nearGF.ground;
    if (a < alt) {
      alt = a;
      best = b;
    }
  }
  return { body: best, alt };
}

const GUIDE = { high: false, glided: false }; // first-flight milestones, once per game
const guideDir = new THREE.Vector3();

/* ---------- Crashing: a puff of dust and feathers (the bird lives: user, no death from a hard landing) ---------- */
const crashAt = new THREE.Vector3();
function crash(s, root, normal, vel) {
  emitCrash(crashAt.copy(s.pos).addScaledVector(normal, BODY_HEIGHT), normal, vel);
}

/** Caught (by a crocodile, or the hawk): no burst of feathers, just one knocked loose.
 * ghost (the hawk): the bird is drawn in its talons, but its own flight carries on unseen as if it
 * had let go of the controls (gliding, then nosing over into a dive), and the camera follows that. */
// The middle of the bird's body, above its feet and a little forward (its spine in the model, x3).
const BIRD_CORE = new THREE.Vector3(0, 0.57, 0.2);
function caught(s, normal, ghost) {
  s.broken = 1e-6;
  s.caught = true;
  s.ghost = !!ghost;
  s.limp = 0;
  emitFeather(crashAt.copy(s.pos).addScaledVector(normal, BODY_HEIGHT), normal, s.vel);
}

export default function Player({ hudRef, chargeRef, warnRef, onPauseChange }) {
  const { camera, gl } = useThree();
  const refs = useCharacterRefs();
  const keys = useRef({});
  // (On phones and tablets, higher and tilted further down, to show more of the ground (user).)
  const look = useRef(TOUCH.device ? { yaw: 0, pitch: 0.7, dist: 10 } : { yaw: 0, pitch: 0.3, dist: 9 });
  const st = useRef(null);
  const paused = useRef(true); // the game starts paused, behind "Click to play"
  if (!st.current) st.current = spawnState();
  // Testing: ?spawn=moonfar / ?spawn=moonnear starts on that side of the moon; ?debug exposes the state.
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
  // Testing: ?t=<seconds> starts the clock (sun, moon) at that time.
  if (q?.has('t') && !st.current.timeSet) {
    WORLD_TIME.t = Number(q.get('t')) || 0;
    placeMoons(WORLD_TIME.t);
    st.current.timeSet = true;
  }
  startInRain(st.current.pos, WORLD_TIME.t); // the game always starts in the rain (weather.js)
  // ?spawn=moon2 / moon3: on the second or the small moon (as the 2 and 3 keys do).
  if ((q?.get('spawn') === 'moon2' || q?.get('spawn') === 'moon3') && !st.current.moonTest) {
    st.current = moonSpawnState(q.get('spawn') === 'moon3' ? MOON3 : MOON2);
    st.current.moonTest = true;
  }
  if (q?.get('spawn')?.startsWith('moon') && !st.current.moonTest) {
    const s = st.current;
    // moonnear: on the planted top (it faces the planet); moonfar: on the underside.
    const side = ISLAND_Y.clone().applyQuaternion(MOON.quat).multiplyScalar(q.get('spawn') === 'moonnear' ? 1 : -1);
    const gf = groundFrame(MOON, MOON.center.clone().addScaledVector(side, 40), newGroundFrame());
    s.pos.copy(gf.origin).addScaledVector(gf.dir, gf.ground);
    const d = gf.dir.clone();
    s.up.copy(d);
    s.fwd.copy(tangentize(new THREE.Vector3(0, 0, 1), d));
    s.face.copy(s.fwd);
    s.ground = MOON;
    s.onIsland = q.get('spawn') === 'moonnear';
    s.moonTest = true;
  }
  if (q?.has('debug')) {
    DEBUG_HOOKS = true;
    Object.defineProperty(window, 'playerState', { get: () => st.current, configurable: true }); // follows respawns
    window.moonAlt = () => { const gf = groundFrame(MOON, st.current.pos, newGroundFrame()); return +(gf.r - gf.ground).toFixed(2); };
    window.zoneInfo = () => islandOverTop(st.current.pos);
    window.islandUpNow = () => islandUp(new THREE.Vector3());
    window.moonCentre = () => MOON.center.clone();
    window.cameraNow = () => camera.position.clone();
    window.moonColliders = () => getMoonColliders().map((c) => ({ at: islandToWorld(c.base, new THREE.Vector3(), true), radius: c.radius, height: c.height }));
    window.islandPoint = (x, y, z) => islandToWorld(new THREE.Vector3(x, y, z), new THREE.Vector3(), true); // island-frame metres to world
    window.pondCentre = () => islandToWorld(new THREE.Vector3(MOON.island.T.pond.x * ISLAND_SCALE, MOON.island.T.pond.waterY, MOON.island.T.pond.z * ISLAND_SCALE), new THREE.Vector3(), true);
    // Stand in the rain, a little off its centre (weather.js). (For tests.)
    window.toPole = () => {
      const s = st.current, c = RAIN_CENTRE.clone();
      const d = c.clone().applyAxisAngle(new THREE.Vector3(1, 0, 0).cross(c).normalize(), 0.1);
      s.pos.copy(d).multiplyScalar(groundRadius(PLANET, d));
      s.vel.set(0, 0, 0); s.up.copy(d); s.fwd.copy(tangentize(new THREE.Vector3(0, 0, 1), d)); s.face.copy(s.fwd); s.ground = PLANET;
    };
    window.wolfAnim = () => { const w = refs.wolf.current; return w && { clip: w.current, t: +w.actions[w.current].time.toFixed(3), rate: +w.actions[w.current].getEffectiveTimeScale().toFixed(2), lift: +w.root.position.y.toFixed(3), turn: +w.turn.toFixed(2), paws: (w.debug = true, w.paws), pawsBefore: w.pawsBefore, ik: +(w.ikW ?? 0).toFixed(2), sides: [...w.sides].map((n) => n + ':' + w.actions[n].getEffectiveWeight().toFixed(2)).join(' '), crouch: +w.actions.crouch.getEffectiveWeight().toFixed(2), shown: refs.wolfBody.current.visible }; };
    window.wolfRig = () => refs.wolf.current; // (tests)
    window.planetGround = (dir) => ({ centre: PLANET.center.clone(), r: groundRadius(PLANET, dir.clone().normalize()) }); // (tests: the ground's radius that way, in the player's frame)
    window.worlds = { A: WORLD_A, B: WORLD_B, C: WORLD_C, D: WORLD_D, now: WORLDS }; // (tests)
    window.birdAnim = () => { const b = refs.bird.current; return b && { clip: b.current, t: +b.actions[b.current].time.toFixed(3) }; };
    window.groundNow = () => { const gf = groundFrame(st.current.ground ?? MOON, st.current.pos, newGroundFrame()); return { water: gf.water, gap: +(gf.r - gf.ground).toFixed(2) }; };
  }

  /* ---------- Input ---------- */
  useEffect(() => {
    const canvas = gl.domElement;
    // Pause: only Esc pauses; Esc or a click resumes. The mouse is captured while playing.
    let releasedAt = -1e9; // when the browser last let go of the mouse (its own Esc handling)
    const setPaused = (v) => {
      if (paused.current === v) return;
      paused.current = v;
      keys.current = {};
      onPauseChange(v);
    };
    const capture = () => {
      if (document.pointerLockElement === canvas) return;
      try {
        const p = canvas.requestPointerLock();
        if (p && p.catch) p.catch(() => {}); // refused (e.g. too soon after a release): click to get the mouse
      } catch {
        /* no pointer lock: play on with the mouse free */
      }
    };
    const down = (e) => {
      if (e.code === 'Escape') {
        // The Esc that made the browser release the mouse has already paused the game.
        if (performance.now() - releasedAt < 400) return;
        if (paused.current) {
          setPaused(false);
          capture(); // browsers may insist on a click for this; until then the mouse is free
        } else setPaused(true);
        return;
      }
      // 1, 2, 3 (top row or number pad): start again on the first, second or third moon (the first
      // by its pond), for looking the islands over.
      // (In the new world, 1 is its one moon; 8 takes you to it from anywhere: user.)
      const to8 = e.code === 'Digit8' || e.code === 'Numpad8';
      const inB = WORLDS.bird === WORLD_B || to8;
      const inC = !to8 && WORLDS.bird === WORLD_C; // (the marsh: 1 is its one moon)
      const moonKey = to8 ? MOON_B : inC ? { Digit1: MOON_C, Numpad1: MOON_C }[e.code] : inB ? { Digit1: MOON_B, Numpad1: MOON_B, Digit2: MOON_B2, Numpad2: MOON_B2, Digit3: MOON_B3, Numpad3: MOON_B3 }[e.code] : { Digit1: MOON, Numpad1: MOON, Digit2: MOON2, Numpad2: MOON2, Digit3: MOON3, Numpad3: MOON3 }[e.code];
      if (moonKey && !paused.current && !e.repeat) {
        st.current = moonSpawnState(moonKey);
        if (inB) { setBirdWorld(WORLD_B); WORLDS.cam = WORLD_B; }
        if (inC) { setBirdWorld(WORLD_C); WORLDS.cam = WORLD_C; }
        clearDebris();
        clearCraters();
        return;
      }
      // 4: start again floating on the sea right over an opening (world.js makePortal), for trying it;
      // 5 (or J: user): the new world, on land near its opening there (newWorldLanding).
      // K or 0: the marsh world (a test: user).
      // L: the black rock planet (a test: user).
      if (e.code === 'KeyL' && !paused.current && !e.repeat) {
        st.current = rockWorldState();
        clearDebris();
        clearCraters();
        return;
      }
      if ((e.code === 'KeyK' || e.code === 'Digit0' || e.code === 'Numpad0') && !paused.current && !e.repeat) {
        st.current = marshWorldState();
        clearDebris();
        clearCraters();
        return;
      }
      const k45 = e.code === 'Digit4' || e.code === 'Numpad4' ? WORLD_A : e.code === 'Digit5' || e.code === 'Numpad5' || e.code === 'KeyJ' ? WORLD_B : null;
      if (k45 && !paused.current && !e.repeat) {
        if (k45 === WORLD_B) {
          st.current = newWorldState();
          clearDebris();
          clearCraters();
          return;
        }
        const s = spawnState();
        setBirdWorld(k45);
        WORLDS.cam = k45;
        const P = nearestPortal(k45, TRY_PORTAL);
        s.pos.copy(P.u).multiplyScalar(PLANET.radius + SEA).addScaledVector(P.b, -P.ringAt(-Math.PI / 2) + P.rp - PLANET.radius - SEA); // (over the water round its island, far enough back that a straight dive, 45° down, goes through it there)
        s.up.copy(P.u);
        s.fwd.copy(P.b); s.face.copy(P.b);
        s.ground = null;
        st.current = s;
        clearDebris();
        clearCraters();
        return;
      }
      // C (character): the bird or the wolf, wherever it is (user). The wolf can't fly or dive: in the
      // air it falls; under water it comes up.
      if (e.code === 'KeyC' && !paused.current && !e.repeat) {
        setPlayerKind(PLAYER.kind === 'wolf' ? 'bird' : 'wolf');
        return;
      }
      // H (home): start again at the bird's start on the planet, as a respawn does.
      if (e.code === 'KeyH' && !paused.current && !e.repeat) {
        st.current = spawnState();
        clearDebris();
        clearCraters();
        return;
      }
      keys.current[e.code] = true;
      if (e.code === 'Space' || (!paused.current && takesShortcut(e))) e.preventDefault();
    };
    const up = (e) => {
      // (Alt let go would otherwise open the browser's menu and take the keys from the game.)
      if (!paused.current && isDiveKey(e.code)) e.preventDefault();
      // A Mac doesn't report other keys let go while Command is down: start afresh when it comes up
      // (a key still held repeats, and is picked up again).
      if (IS_MAC && e.code.startsWith('Meta')) keys.current = {};
      keys.current[e.code] = false;
    };
    // Command+W closes the tab on a Mac and can't be blocked: have the browser ask first.
    const leaving = (e) => {
      if (IS_MAC && !paused.current && (keys.current.MetaLeft || keys.current.MetaRight)) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const move = (e) => {
      if (document.pointerLockElement !== canvas) return;
      look.current.yaw -= e.movementX * 0.0025;
      look.current.pitch = THREE.MathUtils.clamp(look.current.pitch + e.movementY * 0.0025, -0.35, 1.35);
    };
    const wheel = (e) => {
      look.current.dist = THREE.MathUtils.clamp(look.current.dist + e.deltaY * 0.01, 3.5, 40);
    };
    const click = () => {
      const byFinger = performance.now() - TOUCH.lastTouch < 1000;
      setPaused(false);
      if (!byFinger) capture();
    };
    // Swipe up anywhere: Space for a moment, so a jump on the ground and one wing beat in the air.
    const swipes = new Map();
    const beat = () => {
      if (paused.current) return;
      TOUCH.beats++; // the simulation turns each one into a short press (see SWIPE_BEAT)
      window.dispatchEvent(new CustomEvent('game-input', { detail: 'space' }));
    };
    let dragged = 0; // px of sideways drag so far (the hint goes once you've steered a little)
    const touchStart = (e) => {
      TOUCH.lastTouch = performance.now();
      for (const t of e.changedTouches) {
        swipes.set(t.identifier, { x: t.clientX, y: t.clientY, lastX: t.clientX, at: TOUCH.lastTouch, done: false });
        TOUCH.presses++;
      }
      TOUCH.fingers = swipes.size; // a finger down moves the bird forward
    };
    const touchMove = (e) => {
      e.preventDefault(); // no page scrolling or zooming
      for (const t of e.changedTouches) {
        const sw = swipes.get(t.identifier);
        if (!sw) continue;
        // Dragging sideways turns the camera, the way the mouse does on a computer.
        const step = t.clientX - sw.lastX;
        sw.lastX = t.clientX;
        if (!paused.current) {
          look.current.yaw -= step * DRAG_TURN;
          dragged += Math.abs(step);
          if (dragged > 40) window.dispatchEvent(new CustomEvent('game-input', { detail: 'drag' }));
        }
        if (sw.done) continue;
        const dx = t.clientX - sw.x;
        const dy = t.clientY - sw.y;
        if (dy < -35 && -dy > Math.abs(dx)) {
          sw.done = true;
          beat();
        } else if (dy > 35 && dy > Math.abs(dx) && !paused.current) {
          // Swipe down: tuck the wings and nose-dive, until the next touch.
          sw.done = true;
          TOUCH.dives++;
          window.dispatchEvent(new CustomEvent('game-input', { detail: 'dive' }));
        }
      }
    };
    const touchEnd = (e) => {
      TOUCH.lastTouch = performance.now();
      for (const t of e.changedTouches) {
        const sw = swipes.get(t.identifier);
        if (sw && !paused.current && TOUCH.lastTouch - sw.at > 500) window.dispatchEvent(new CustomEvent('game-input', { detail: 'hold' }));
        swipes.delete(t.identifier);
      }
      TOUCH.fingers = swipes.size;
    };
    const lockChange = () => {
      if (document.pointerLockElement === canvas) setPaused(false);
      else {
        // The mouse was let go: Esc (or leaving the window) pauses.
        releasedAt = performance.now();
        setPaused(true);
      }
    };
    // Losing the window's focus (switching apps, or another pane taking focus, as in an editor's
    // preview) pauses, and lets go of the mouse: otherwise the browser can quietly stop sending
    // mouse moves while the game runs on. A click resumes and captures the mouse again.
    const blur = () => {
      keys.current = {};
      if (performance.now() - TOUCH.lastTouch < 1000) return; // touch devices: no mouse to lose
      setPaused(true);
      if (document.pointerLockElement === canvas) document.exitPointerLock();
    };
    // The same if the mouse is let go without telling us (no pointerlockchange): checked twice a second.
    let hadLock = false;
    const watchLock = setInterval(() => {
      const locked = document.pointerLockElement === canvas;
      if (locked) hadLock = true;
      else if (hadLock && !paused.current && performance.now() - TOUCH.lastTouch > 1000) {
        hadLock = false;
        setPaused(true);
      }
    }, 500);
    const mouseDown = (e) => { if (e.button === 2) keys.current.MouseRight = true; };
    const mouseUp = (e) => { if (e.button === 2) keys.current.MouseRight = false; };
    const noMenu = (e) => e.preventDefault();

    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('beforeunload', leaving);
    window.addEventListener('mousemove', move);
    window.addEventListener('mousedown', mouseDown);
    window.addEventListener('mouseup', mouseUp);
    canvas.addEventListener('contextmenu', noMenu);
    window.addEventListener('blur', blur);
    canvas.addEventListener('wheel', wheel, { passive: true });
    canvas.addEventListener('click', click);
    document.addEventListener('pointerlockchange', lockChange);
    canvas.addEventListener('touchstart', touchStart, { passive: true });
    canvas.addEventListener('touchmove', touchMove, { passive: false });
    canvas.addEventListener('touchend', touchEnd);
    canvas.addEventListener('touchcancel', touchEnd);
    return () => {
      canvas.removeEventListener('touchstart', touchStart);
      canvas.removeEventListener('touchmove', touchMove);
      canvas.removeEventListener('touchend', touchEnd);
      canvas.removeEventListener('touchcancel', touchEnd);
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('beforeunload', leaving);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mousedown', mouseDown);
      window.removeEventListener('mouseup', mouseUp);
      canvas.removeEventListener('contextmenu', noMenu);
      window.removeEventListener('blur', blur);
      clearInterval(watchLock);
      canvas.removeEventListener('wheel', wheel);
      canvas.removeEventListener('click', click);
      document.removeEventListener('pointerlockchange', lockChange);
    };
  }, [gl, onPauseChange]);

  /* ---------- Simulation ---------- */
  const tmp = useRef({
    splashAt: new THREE.Vector3(),
    mUp: new THREE.Vector3(),
    mBase: new THREE.Vector3(),
    up: V(), upAxis: V(), islandUp: V(), right: V(), wish: V(), vTan: V(), d: V(), g: V(), rel: V(), thrust: V(), heading: V(), vert: V(), ikP: V(), vel: V(), liftDir: V(), across: V(), q: new THREE.Quaternion(), tumbleAxis: V(0.6, 0.3, 0.74).normalize(), target: V(), desired: V(), knockAt: V(), knockN: V(), m: new THREE.Matrix4(),
  }).current;

  // Bumping into something: feathers fly, more the harder the knock, none for a light one.
  const knock = (s, impact, normal) => {
    if (s.featherCool > 0 || impact <= 9) return;
    emitImpact(impact, tmp.knockAt.copy(s.pos).addScaledVector(tmp.up, BODY_HEIGHT), normal, s.vel, { light: 9, full: CRASH_SPEED });
    s.featherCool = 0.2;
  };

  // One fixed-size simulation step. Called several times per rendered frame when needed.
  const tick = (dt) => {
    const s = st.current;
    // For whatever hunts the bird (threats.js): where it is, and a way to be eaten.
    THREAT.player = s;
    THREAT.eat ??= (normal, ghost) => {
      const b = st.current;
      if (b.broken) return false;
      caught(b, normal, ghost);
      return true;
    };
    // Struck by a marsh hawk (MarshHawks.jsx): falling, upside down and flapping, for a while, or till it comes down.
    if (s.tumble > 0) s.tumble = s.ground || s.under || s.caught || s.broken ? 0 : Math.max(0, s.tumble - dt);
    // Limp, crashed or tumbling: the controls do nothing.
    const k = s.limp > 0 || s.broken > 0 || s.tumble > 0 ? NO_KEYS : keys.current;
    if (!s.broken && !refs.root.current.visible) refs.root.current.visible = true; // respawned
    s.featherCool = Math.max(0, s.featherCool - dt);
    if (s.broken) {
      s.broken += dt;
      if (!s.ghost) s.vel.set(0, 0, 0); // (the hawk's catch: its flight carries on, hands off)
      // The hawk's catch: the game ends the moment the bird's own (hands-off) flight, which the camera
      // follows, comes down to earth or water. (Caught on the ground, it was already down: then the
      // usual wait. Never in the air longer than GHOST_MAX.)
      const down = !!s.ground || s.under || nearestSurface(s.pos).alt < 0.3;
      if (s.ghost && !down) s.ghostAir = true;
      const ghostEnd = s.ghost && (s.ghostAir ? down || s.broken > GHOST_MAX : s.broken > RESPAWN_DELAY);
      if (s.ghost ? ghostEnd : s.broken > RESPAWN_DELAY) {
        // (Back in the world it died in (user): the new world's, on land by its opening, as 5 brings you.)
        st.current = WORLDS.bird === WORLD_B ? newWorldState() : WORLDS.bird === WORLD_C ? marshWorldState() : WORLDS.bird === WORLD_D ? rockWorldState() : spawnState(); // (the marsh: by its opening, as 0 brings you)
        clearDebris(); // no trace of where it died: no feathers, no crater
        clearCraters();
        return;
      }
    }
    const L = look.current;
    const { up, right, wish, vTan, d, g, rel } = tmp;

    // Advance the clock and move the moons along their orbit. Past the halfway point from the
    // planet's surface to a moon's (nearer its surface than the planet's), you ride along with the
    // moon; short of it, its orbit doesn't touch you. (Crossing over, your speed relative to the
    // frame you were in carries on.)
    // (M: the moon you're on, or the nearer one. They're on opposite sides of the planet, far apart.)
    const M = s.ground?.isMoon ? s.ground : nearestMoon(s.pos);
    moonPrev.copy(M.center);
    moonPrevQ.copy(M.quat);
    WORLD_TIME.t += dt;
    placeMoons(WORLD_TIME.t);
    moonStep.subVectors(M.center, moonPrev);
    groundFrame(M, s.pos, rideGF);
    const nearMoon = s.ground === M
      || (s.pos.distanceTo(M.center) < M.reach + MOON_FRAME_OUT
        && rideGF.r - rideGF.ground < s.pos.length() - groundRadius(PLANET, rel.copy(s.pos).normalize()));
    // (The island's air carries you along with it: coming near, you don't keep your speed relative
    // to the planet, so it doesn't slide away from under you as you come in to land.)
    s.inMoonFrame = nearMoon;
    // The camera is carried along too: left behind, it eased after the bird across the moon's whole
    // orbital speed, trailing by an amount that changed with every frame's length, so the island
    // shook in view while the sky held still.
    if (nearMoon) {
      s.pos.add(moonStep);
      camera.position.add(moonStep);
      carryGrassTrail(moonStep); // (the pressed grass moves with the moon)
    }
    // Standing on the moon: turned with it as it turns.
    // In its landing zone too (past the halfway point), so the island doesn't turn away under a bird in the air over it.
    if (s.ground === M || (s.overIsland && nearMoon)) {
      moonSpin.copy(M.quat).multiply(moonPrevQ.invert());
      s.pos.sub(M.center).applyQuaternion(moonSpin).add(M.center);
      s.vel.applyQuaternion(moonSpin);
      camera.position.sub(M.center).applyQuaternion(moonSpin).add(M.center);
      carryGrassTrail(null, moonSpin, M.center);
    }

    // Gravity: every body pulls, weaker with distance (inverse square).
    // The island: over its planted top you can stand on it (its underside and cliffs only bounce
    // you off), and low over it you turn with it. Its pull is in gravityAt (see world.js).
    {
      const o = islandOverTop(s.pos, M);
      s.onIsland = !!o && o.edge <= 1.02 && o.h >= -1.5;
      s.overIsland = s.onIsland && o.h < 90; // the whole way in: it doesn't turn away under you
      s.islandH = o ? o.h : Infinity;
      if (s.ground === M && o && o.edge > 1.0) {
        // Stepping off the rim: a leap out and toward the planet, to fly home.
        const iu = islandUp(tmp.islandUp, M);
        const out = tmp.upAxis.copy(s.pos).sub(M.center).projectOnPlane(iu).normalize();
        s.vel.addScaledVector(iu, RIM_LEAP).addScaledVector(out, RIM_LEAP * 0.5);
        s.ground = null;
      }
    }
    gravityAt(s.pos, g);
    // Down by an opening the pull fades away, to nearly nothing at its plane (world.js makePortal calm).
    const birdPortal = nearestPortal(WORLDS.bird, s.pos);
    const calm = s.under ? birdPortal.calm(s.pos) : 1;
    if (calm < 1) g.multiplyScalar(calm);
    // Down on the island's garden its pull is the planet's, so you walk, hop and take off just as you
    // do at home; it eases back to the island's own light pull over the first few metres up.
    if (s.onIsland && s.islandH < GARDEN_GRAVITY_TOP) {
      const iu = islandUp(tmp.islandUp, M);
      const into = -g.dot(iu);
      if (into > 1e-3) {
        const k = 1 - THREE.MathUtils.smoothstep(s.islandH, GARDEN_GRAVITY_TOP - 4, GARDEN_GRAVITY_TOP); // (smoothstep needs min < max)
        g.multiplyScalar(1 + (GARDEN_GRAVITY / g.length() - 1) * k);
      }
    }
    const gMag = g.length();

    // Local "up": the surface normal when standing, otherwise away from the net pull.
    // On the island: one "up" for the whole garden (straight out of the planted top), not the
    // slope underfoot, so the bird stands and the view sits level as it walks over the bumps.
    if (s.ground === M) islandUp(d, M);
    else if (s.ground) d.copy(s.pos).sub(s.ground.center).normalize();
    else if (gMag > 1e-4) d.copy(g).divideScalar(-gMag);
    else d.copy(s.up);
    const pullUp = tmp.pullUp || (tmp.pullUp = new THREE.Vector3());
    pullUp.copy(d); // (straight up from the pull, while s.up still turns toward it: the water lifts along this)
    // Turn "up" toward it. A turn, not a blend, so even a full flip (flying into the island's
    // landing zone head first, or falling off its rim toward the planet) swings round smoothly.
    {
      const ang = Math.acos(THREE.MathUtils.clamp(s.up.dot(d), -1, 1));
      if (ang > 1e-5) {
        // A big flip rolls round the heading, so the bird keeps flying the way it was going
        // (pitching over would turn it back the way it came).
        const axis = ang > 2.0 ? tmp.upAxis.copy(s.fwd).projectOnPlane(s.up) : tmp.upAxis.crossVectors(s.up, d);
        if (axis.lengthSq() < 1e-10) axis.copy(s.fwd).projectOnPlane(s.up);
        axis.normalize();
        let turn = ang * (1 - Math.exp(-(s.ground ? 20 : calm < 1 ? 0.2 + 1.0 * calm : ang > 1.5 ? 2.2 : 3) * dt));
        // (Come through an opening upside down: it turns over no faster than the camera does
        // (VIEW_ROLL), so the two turn together and it holds still in view while the world turns
        // round it (user: it spun, quicker than the view).)
        if (s.launchT > 0) turn = Math.min(turn, VIEW_ROLL * Math.min(1, ang / VIEW_ROLL_END) * dt + 1e-4);
        if (s.launchT > 0 && ang > 0.6) {
          // (Come through an opening upside down: it pulls over as at the top of a loop, turning about
          // its wings' line, not rolling (user: the view spun round); heading and all turn with it, so the
          // camera behind only tilts as it follows. It comes out heading back over its own back.)
          axis.crossVectors(s.up, s.fwd);
          if (axis.lengthSq() > 1e-8) {
            axis.normalize();
            const tryUp = tmp.tryUp || (tmp.tryUp = new THREE.Vector3());
            if (tryUp.copy(s.up).applyAxisAngle(axis, turn).dot(d) < tryUp.copy(s.up).applyAxisAngle(axis, -turn).dot(d)) turn = -turn;
            s.fwd.applyAxisAngle(axis, turn);
            s.face.applyAxisAngle(axis, turn);
          }
        }
        s.up.applyAxisAngle(axis, turn);
      }
    }
    s.up.normalize();
    up.copy(s.up);

    // Camera heading: apply mouse yaw around local up, keep it tangent.
    tangentize(s.fwd.applyAxisAngle(up, L.yaw), up);
    L.yaw = 0;
    right.crossVectors(s.fwd, up).normalize();

    // Input direction from WASD, relative to the camera (unit length, or zero).
    // On a touch device, a finger on the screen is W: forward, where the camera points.
    // A swipe down dives instead, until a finger is put down again (or a swipe up, or landing).
    if (TOUCH.presses !== s.pressesSeen) {
      s.pressesSeen = TOUCH.presses;
      s.touchDive = false;
    }
    if (TOUCH.dives !== s.divesSeen) {
      s.divesSeen = TOUCH.dives;
      // In deep water (afloat or under), a stroke down; in the air, a nose-dive.
      const afloat = s.ground === PLANET && !s.onRock && wetDepth(rel.copy(s.pos).normalize()) > FLOAT_DEPTH;
      if (s.under || afloat) s.strokeLeft = SWIPE_BEAT;
      else s.touchDive = true;
    }
    const wolf = PLAYER.kind === 'wolf'; // (the wolf: runs, jumps and swims on top; no flying, no diving)
    const stroke = !wolf && s.strokeLeft > 0;
    s.strokeLeft = Math.max(0, s.strokeLeft - dt);
    if (s.ground || TOUCH.beats !== s.beatsSeen) s.touchDive = false;
    const fingerFwd = k !== NO_KEYS && TOUCH.fingers > 0 && !s.touchDive ? 1 : 0;
    const ix = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
    const iz = Math.min(1, (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0) + fingerFwd);
    const planetDir = rel.copy(s.pos).normalize();
    const waterDepth = wetDepth(planetDir); // > 0 where the ground is under water
    const inWater = s.ground === PLANET && !s.onRock && waterDepth > 0.2; // (not standing on a rock in it)
    // Deep water: you float on the surface. The dive key (or a swipe down) takes you under; see DIVE_SWIM_GAMMA.
    const seaR = PLANET.radius + PLANET.sea(planetDir); // (the rock planet's: its tide, here)
    const diveKey = !wolf && DIVE_KEYS.some((c) => k[c]); // Alt, or Command on a Mac (see diveKey.js)
    // The wolf: the same key bites (user: an attack), on the press.
    const attackDown = wolf && DIVE_KEYS.some((c) => k[c]);
    const attackPressed = attackDown && !s.attackHeld;
    s.attackHeld = attackDown;
    // Its attack lands a moment after it starts: a crocodile in reach reacts (user).
    if (attackPressed && s.ground && !s.under && !(s.ground === PLANET && !s.onRock && waterDepth > floatDepth())) s.strikeIn = WOLF_STRIKE_AT; // (on its feet: not afloat, as its attack plays)
    if (s.strikeIn > 0 && (s.strikeIn -= dt) <= 0) wolfStrike(s);
    if (wolf && s.under) s.under = false; // (the wolf, changed into under water: it comes up)
    if (s.under && waterDepth <= FLOAT_DEPTH) s.under = false; // paddled into the shallows
    if (!s.under && (diveKey || stroke) && s.ground === PLANET && !s.onRock && waterDepth > FLOAT_DEPTH) {
      s.under = true;
      s.ground = null;
      s.vel.addScaledVector(up, -3);
    }
    // On the ground: walk, run, jump.
    // In the air: WASD fire the thrusters along the ground, Space fires the lift thrusters.
    const standing = !!s.ground;
    // A swipe up (touch) is Space held for a moment: a fresh press each time, counted in game time
    // so a slow frame can't swallow it.
    if (k !== NO_KEYS && TOUCH.beats !== s.beatsSeen) {
      s.beatsSeen = TOUCH.beats;
      s.beatLeft = SWIPE_BEAT;
      s.spaceHeld = false;
      s.jumpHold = false;
    }
    const space = !!k.Space || s.beatLeft > 0;
    s.beatLeft = Math.max(0, s.beatLeft - dt);
    const jumpPressed = space && !s.spaceHeld;
    s.spaceHeld = space;
    if (!space) s.jumpHold = false;
    // ×3 out in space beyond the atmosphere, but not within the moon's air: there it's plain gravity.
    const moonA = moonAir(s.pos);
    const spaceMult = 1 + (spaceGravityFactor(s.pos.length()) - 1) * (1 - Math.min(1, moonA * 4));
    // Passed out in space: you always fall back. Extra pull while beyond the atmosphere.
    const gMult = spaceMult * (s.limp && spaceMult > 1.01 ? LIMP_PULL : 1);
    wish.set(0, 0, 0).addScaledVector(s.fwd, iz).addScaledVector(right, ix);
    const hasInput = wish.lengthSq() > 0;
    if (hasInput) wish.normalize();

    // Split velocity into "along the ground" (vTan) and "away from the surface" (vUp).
    let vUp = s.vel.dot(up);
    if (standing) { s.diveMix = 0; s.handsOff = 0; } // a fresh takeoff starts gliding
    vTan.copy(s.vel).addScaledVector(up, -vUp);
    let sp = vTan.length();
    // On land the bird walks and on the water it paddles; only in the air (after a jump) does it
    // glide. Touch down from a fast glide and it brakes straight back to a walk.
    const maxSpeed = wolf ? (inWater && waterDepth > WOLF_FLOAT ? WOLF_SWIM : WOLF_RUN) : inWater ? WATER_WALK_SPEED : WALK_SPEED_BIRD;

    s.wolfTurn = 0;
    if (!(standing && hasInput && wolf)) s.wolfHead = null;
    if (standing) {
      if (hasInput && wolf) {
        // The wolf keeps a heading of its own, turned only by the controls: round in a curve to the way
        // it's sent (after a landing out of line with the camera, or any turn), never snapping round
        // (user); its turn clips blend in (Wolf.jsx). Knocked by a tree or a rock, it slides along it
        // and loses speed, but keeps facing and running its way (user: it was spun round by them).
        if (!s.wolfHead) s.wolfHead = sp > 0.5 ? vTan.clone().divideScalar(sp) : wish.clone();
        const head = s.wolfHead.addScaledVector(up, -s.wolfHead.dot(up)).normalize();
        const ang = Math.atan2(tmp.heading.crossVectors(head, wish).dot(up), head.dot(wish));
        // (Eased: a small steer is a gentle curve, not taken whole in one frame: user, jerky when steering.)
        const most = wolfTurnRate(sp) * dt, t = THREE.MathUtils.clamp(ang * (1 - Math.exp(-WOLF_STEER * dt)), -most, most);
        head.applyAxisAngle(up, t).normalize();
        s.wolfTurn = t / Math.max(dt, 1e-4);
        const along = Math.max(0, vTan.dot(head)); // (its speed its way: what a knock left of it)
        const accel = GROUND_ACCEL * 2;
        const sp2 = along > maxSpeed ? Math.max(maxSpeed, along - BRAKE * dt) : Math.min(maxSpeed, Math.max(along, START_SPEED) + accel * dt);
        vTan.copy(head).multiplyScalar(sp2);
      } else if (hasInput) {
        const accel = GROUND_ACCEL * 2;
        if (sp < 0.5) {
          vTan.copy(wish).multiplyScalar(Math.min(maxSpeed, Math.max(sp, START_SPEED)));
        } else {
          const dir = d.copy(vTan).divideScalar(sp);
          if (dir.dot(wish) < -0.3) {
            sp = Math.max(0, sp - BRAKE * dt); // pushing against your motion: brake
          } else {
            dir.lerp(wish, 1 - Math.exp(-TURN_RATE * dt)).normalize(); // steer, keeping speed
            // Above top speed (e.g. landing from a fast flight), friction pulls you back down.
            sp = sp > maxSpeed
              ? Math.max(maxSpeed, sp - BRAKE * dt)
              : Math.min(maxSpeed, sp + accel * dt);
          }
          vTan.copy(dir).multiplyScalar(sp);
        }
      } else if (sp > 0) {
        vTan.multiplyScalar(Math.max(0, sp - GROUND_FRICTION * dt) / sp); // friction
      }
    } else {
      // Airborne: keep momentum. The air is the same at every height (user: it never thins).
      const air = 1;
      // Hands off (no WASD, not flapping): the bird tucks its wings and noses over into a dive.
      // Its forward speed bends round into speed straight down, and nothing slows the fall.
      // (No longer forced into a dive up high: the wings work at any height; see wingAir.)
      s.inSpace = false;
      // Letting go doesn't dive at once: the bird glides on for DIVE_DELAY first (a swipe down, or the dive key held, dives now).
      s.handsOff = hasInput || space ? 0 : (s.handsOff || 0) + dt;
      s.knocked = Math.max(0, (s.knocked || 0) - dt); // (just bounced off the hawk: thrown out of its dive, Hawk.jsx)
      s.diving = !wolf && !s.limp && !s.tumble && !s.under && !s.knocked && (s.inSpace || (air > 1e-4 && (s.touchDive || diveKey || s.handsOff >= DIVE_DELAY)));
      // The change between gliding and diving is eased: the wings fold over DIVE_EASE seconds and
      // open again in DIVE_OPEN.
      const free = !s.limp && !s.tumble && !s.under && !wolf; // (the wolf: no wings; it just falls)
      const mixGoal = s.diving ? 1 : 0;
      s.diveMix = s.diveMix ?? 0;
      s.diveMix = mixGoal > s.diveMix
        ? Math.min(mixGoal, s.diveMix + dt / (s.touchDive || diveKey ? DIVE_SNAP : DIVE_EASE))
        : Math.max(mixGoal, s.diveMix - dt / DIVE_OPEN);
      if (!free) s.diveMix = 0;
      const dm = s.diveMix;
      const fold = dm * dm * (3 - 2 * dm); // 0 wings spread … 1 tucked; smooth start and finish
      // Taking over in a dive starts a swoop: the bird pulls out and turns its spare speed into a
      // climb, then rounds over the top back into a glide.
      if (s.diving || !free) s.swoop = 0;
      else if (dm > 0.3 && !(s.swoop > 0)) {
        s.swoop = 1;
        s.swoopAge = 0;
        s.swoopClimbed = false;
      }
      // Flight works in the true vertical, so a glide is level with the ground below: straight up
      // from the planet's centre, or, over the island's garden where its pull wins, straight out of
      // its planted top (flat: no curving away beneath a fast flight). Local up eases round
      // smoothly (for the camera) and lags behind a fast flight, so it won't do.
      const vert = tmp.vert;
      let flyR;
      if (s.onIsland && g.dot(islandUp(vert, M)) < 0) flyR = Infinity;
      else {
        vert.copy(s.pos).sub(PLANET.center);
        flyR = vert.length();
        vert.divideScalar(Math.max(flyR, 1e-6));
      }
      const vel0 = tmp.vel.copy(vTan).addScaledVector(up, vUp);
      vUp = vel0.dot(vert);
      vTan.copy(vel0).addScaledVector(vert, -vUp);
      const heading = tmp.heading.copy(s.face).projectOnPlane(vert);
      if (heading.lengthSq() > 1e-6) heading.normalize();
      let hs = vTan.length();
      const speed = Math.hypot(hs, vUp);
      s.aoa = 0;
      if (free && air > 1e-4 && speed > 0.5) {
        // Turning: the bird banks round toward its heading, keeping its speed (less so when tucked).
        if (heading.lengthSq() > 0.5 && hs > 1e-3) {
          vTan.divideScalar(hs).lerp(heading, 1 - Math.exp(-GLIDE_ALIGN * (1 - fold) * air * dt));
          const n = vTan.length();
          if (n > 1e-4) vTan.multiplyScalar(hs / n);
          else vTan.copy(heading).multiplyScalar(hs);
        }
        // Point-mass flight (lift across the flight path, drag along it, gravity down), as in the
        // standard glider and stooping-falcon models (Tucker 1998). The bird flies by choosing its
        // lift (angle of attack): it steers its flight-path angle gamma toward a target.
        const gamma = Math.atan2(vUp, hs);
        const cosG = Math.cos(gamma);
        const sinG = Math.sin(gamma);
        const r = flyR;
        const gHere = -g.dot(vert) * gMult; // the pull along that vertical
        // The target: a shallow glide; a steep dive with wings tucked; in a swoop, a climb that
        // spends the speed above SWOOP_SPEED and flattens out as the speed bleeds away.
        let glideAim = GLIDE_GAMMA;
        if (s.swoop > 0) {
          // Pull up into a climb as steep as the spare speed allows, hold it a moment, then round
          // over the top back into the glide.
          s.swoopAge += dt;
          if (gamma > 0.05 && !s.swoopClimbed) {
            s.swoopClimbed = true;
            s.swoopTop = 0;
          }
          if (s.swoopClimbed) s.swoopTop += dt;
          const climb = THREE.MathUtils.clamp(((speed - SWOOP_SPEED) / speed) * SWOOP_STEEP, GLIDE_GAMMA, SWOOP_MAX_CLIMB);
          const over = s.swoopClimbed ? THREE.MathUtils.smoothstep(s.swoopTop, SWOOP_HOLD, SWOOP_HOLD + SWOOP_ROUND) : 0;
          glideAim = THREE.MathUtils.lerp(climb, GLIDE_GAMMA, over);
          if (over >= 1 || s.swoopAge > 8) s.swoop = 0;
        }
        const aim = THREE.MathUtils.lerp(glideAim, DIVE_GAMMA, fold);
        // Lift needed: hold the path angle (against gravity, and against the small planet's
        // surface curving away beneath a fast flight), plus a turn toward the target.
        const want = gHere * cosG - (speed * speed * cosG) / r + speed * PATH_RATE * (aim - gamma);
        const q = LIFT_K * air * speed * speed; // lift per unit lift coefficient
        const clHi = THREE.MathUtils.lerp(CL_MAX, CL_TUCK, fold);
        const clLo = THREE.MathUtils.lerp(CL_MIN, -CL_TUCK, fold);
        let cl = q > 1e-6 ? THREE.MathUtils.clamp(want / q, clLo, clHi) : 0;
        let lift = q * cl;
        const maxLoad = MAX_LOAD * 9.8;
        if (Math.abs(lift) > maxLoad) {
          lift = Math.sign(lift) * maxLoad;
          cl = lift / q;
        }
        const drag = q * (THREE.MathUtils.lerp(CD0, CD0_TUCK, fold) + INDUCED_DRAG * cl * cl);
        s.aoa = cl / CL_SLOPE;
        // Apply them in the vertical plane of the flight.
        const along = tmp.across.copy(vTan);
        if (hs > 1e-3) along.divideScalar(hs);
        else along.copy(heading);
        const aH = -sinG * lift - cosG * drag;
        const aV = cosG * lift - sinG * drag;
        vTan.addScaledVector(along, aH * dt);
        vUp += aV * dt;
        // A dive asked for (a swipe down, or the dive key) tips the path straight over, speed kept (see DIVE_TURN).
        if (s.touchDive || diveKey) {
          const h2 = vTan.length(), sp = Math.hypot(h2, vUp), gNow = Math.atan2(vUp, h2);
          if (gNow > DIVE_GAMMA && sp > 0.5) {
            const gNew = Math.max(DIVE_GAMMA, gNow - DIVE_TURN * dt);
            vTan.copy(along).multiplyScalar(Math.cos(gNew) * sp);
            vUp = Math.sin(gNew) * sp;
          }
        }
      } else if (air > 1e-4 && !(wolf && !s.limp)) {
        // Limp or under water: plain air resistance, no flying. (Not the wolf in a leap: it keeps its run's
        // speed through the air, its arc not cut short.)
        vTan.multiplyScalar(Math.exp(-AIR_DRAG * air * dt));
      }
      // Back to local up.
      vel0.copy(vTan).addScaledVector(vert, vUp);
      vUp = vel0.dot(up);
      vTan.copy(vel0).addScaledVector(up, -vUp);
    }

    // Jump the moment Space is pressed.
    // Launch speed for that height under inverse-square gravity: v² = 2·g·h·r0/(r0 + h).
    let jumped = false;
    // (The wolf swimming out of its depth, its feet off the bottom: no jump (user).)
    if (jumpPressed && standing && !(wolf && inWater && waterDepth > WOLF_WADE)) {
      const h = JUMP_RUN_HEIGHT;
      const from = s.ground === CROC_BACK ? PLANET : s.ground || PLANET;
      // (The island's pull doesn't fade over a jump's height: treat it as coming from far below.)
      const r0 = from.isMoon || (EARTH_GRAVITY && from === PLANET) ? 1e6 : rel.copy(s.pos).sub(from.center).length(); // (Earth gravity: the pull holds over the jump too)
      vUp = Math.sqrt((2 * gMag * gMult * h * r0) / (r0 + h));
      jumped = true;
      s.jumpHold = true;
      s.launchBody = from;
    }

    // Flapping, only in the air, as long as you like. WASD: along the ground (perpendicular to
    // gravity), in that direction. Space (a new press, not the one that jumped): straight up.
    const airborne = !standing && !jumped;
    // First-flight guide on touch screens: tell it when the bird first gets 15 m up, and when it
    // first glides (a finger held down in the air for a second).
    if (k !== NO_KEYS) {
      if (!GUIDE.high && s.pos.length() - groundRadius(PLANET, guideDir.copy(s.pos).normalize()) >= 15) {
        GUIDE.high = true;
        window.dispatchEvent(new CustomEvent('game-input', { detail: 'high' }));
      }
      s.glideHeld = airborne && TOUCH.fingers > 0 && !s.touchDive ? (s.glideHeld || 0) + dt : 0;
      if (GUIDE.high && !GUIDE.glided && s.glideHeld > 1) {
        GUIDE.glided = true;
        window.dispatchEvent(new CustomEvent('game-input', { detail: 'glide' }));
      }
    }
    // No flying with your head under water.
    const headUnder = rel.copy(s.pos).addScaledVector(up, HEAD_HEIGHT).length() < PLANET.radius + PLANET.sea(tmpSeaDir.copy(s.pos).normalize());
    // Wings need air (they have it at any height now: see wingAir).
    const wing = airAt(s.pos);
    const jetOn = !wolf && airborne && hasInput && !headUnder && wing > 0.01;
    const liftOn = !wolf && airborne && space && !s.jumpHold && !headUnder && wing > 0.01;
    const thrust = tmp.thrust.set(0, 0, 0);
    if (jetOn) {
      thrust.copy(s.face); // a push along the heading; WASD turn the heading (below)
      if (gMag > 1e-4) thrust.addScaledVector(g, -thrust.dot(g) / (gMag * gMag)); // remove any part along gravity
      if (thrust.lengthSq() > 1e-8) thrust.normalize().multiplyScalar(JET_THRUST * wing);
    }
    if (liftOn) {
      // Flapping: strong enough to climb, easing off as the climb nears a bird's top climb rate.
      const lift = LIFT_THRUST * wing * THREE.MathUtils.clamp((MAX_CLIMB - vUp) / 4, 0, 1);
      // Along the bird's own "up" (which turns smoothly), not straight against the raw pull: where
      // the planet's and the island's pulls nearly cancel, that swings about and would fling it sideways.
      const liftDir = tmp.liftDir.copy(up);
      // Beating out of a fast, steep dive: the wings push partly across the flight path, not
      // straight up, so the dive bends round into level flight along an arc instead of stopping
      // dead. Only at dive speeds: a slow fall (after a jump, between beats) flaps straight up.
      const fall = -s.vel.dot(liftDir);
      const speedNow = s.vel.length();
      const pullOut = THREE.MathUtils.smoothstep(fall, 8, 18) * THREE.MathUtils.smoothstep(speedNow, 14, 24) * 0.8;
      if (pullOut > 0 && speedNow > 1e-3) {
        const across = tmp.across.copy(liftDir).addScaledVector(s.vel, -liftDir.dot(s.vel) / (speedNow * speedNow));
        if (across.lengthSq() < 1e-4) across.copy(s.face).projectOnPlane(liftDir); // straight down: pull toward the heading
        if (across.lengthSq() > 1e-8) {
          across.normalize();
          liftDir.lerp(across, pullOut).normalize();
        }
      }
      thrust.addScaledVector(liftDir, lift);
    }

    s.vel.copy(vTan).addScaledVector(up, vUp).addScaledVector(g, dt * gMult).addScaledVector(thrust, dt);
    if (!standing) {
      // (The island's thick air, which slowed a fall toward it to ~15 m/s, is gone: user, with the moons
      // pulling like Earth, falls and dives there are as over the planet.)
      // A soft edge to the world, past the island's far side: speed away from the planet bleeds
      // off out there, and its pull brings you home. Nothing flies off for good.
      const rOut = s.pos.length();
      if (rOut > RETURN_RADIUS) {
        rel.copy(s.pos).divideScalar(rOut);
        const away = s.vel.dot(rel);
        const k = Math.min(1, (rOut - RETURN_RADIUS) / 40);
        if (away > 0) s.vel.addScaledVector(rel, -away * (1 - Math.exp(-RETURN_BRAKE * k * dt)));
        s.vel.addScaledVector(rel, -RETURN_PULL * k * dt);
      }
      // No orbiting: high up, the planet's pull is so weak that a bird flying fast enough goes into
      // orbit and can't glide down. Sideways speed past most of the orbital speed there bleeds
      // away (eased in above ORBIT_FLOOR), so you always come home. (Not near the island: it
      // carries you along its own orbit.)
      const orbitK = THREE.MathUtils.smoothstep(rOut - PLANET.radius, ORBIT_FLOOR, ORBIT_FLOOR + 30);
      if (orbitK > 0 && !s.inMoonFrame) {
        rel.copy(s.pos).divideScalar(rOut);
        const vCap = ORBIT_FRACTION * Math.sqrt(Math.max(0, -g.dot(rel) * gMult) * rOut);
        const side = tmp.across.copy(s.vel).addScaledVector(rel, -s.vel.dot(rel));
        const sv = side.length();
        if (sv > vCap) s.vel.addScaledVector(side, -(1 - vCap / sv) * (1 - Math.exp(-ORBIT_BLEED * orbitK * dt)));
      }
    }
    // Landing on the island (see LAND_DIVE_SPEED): steered straight in, then a flare.
    const wasLanding = s.landing; // once begun, a landing carries on (unless you take over with Space)
    s.landing = null;
    // It starts when you come down toward the garden from above FLARE_HEIGHT (so a jump, a hop or a
    // take-off is left alone), and carries on while you're still coming down. Not while you dive (the dive
    // key held, or a swipe down: user): then you nose-dive at it as at the planet, and pull out yourself.
    islandUp(tmp.islandUp, M);
    const sink = -s.vel.dot(tmp.islandUp);
    if (!standing && s.onIsland && s.islandH < 90 && !space && !s.limp && !s.broken && !s.under && !diveKey && !s.touchDive
      && (wasLanding ? sink > -0.5 : s.islandH > FLARE_HEIGHT && sink > LAND_START_SINK)) {
      const iu = tmp.islandUp;
      const h = Math.max(0, s.islandH);
      const flare = h < FLARE_HEIGHT;
      s.landing = flare ? 'flare' : 'dive';
      const f = flare ? h / FLARE_HEIGHT : 1; // 1 at the top of the flare … 0 at the ground
      const kk = 1 - Math.exp(-(flare ? 14 : 3) * dt);
      // Down: a steady dive, easing off through the flare to a soft touchdown.
      const down = -s.vel.dot(iu);
      const downGoal = TOUCH_SPEED + (LAND_DIVE_SPEED - TOUCH_SPEED) * f;
      // Across: WASD slides you over the garden; through the flare, a slow glide the way you face.
      const across = tmp.across.copy(s.vel).addScaledVector(iu, down);
      const acrossGoal = tmp.thrust.copy(wish).projectOnPlane(iu).multiplyScalar(LAND_SLIDE);
      if (flare && acrossGoal.lengthSq() < 1) acrossGoal.copy(s.face).projectOnPlane(iu).normalize().multiplyScalar(FLARE_GLIDE * (1 - f));
      across.lerp(acrossGoal, kk);
      s.vel.copy(across).addScaledVector(iu, -(down + (downGoal - down) * kk));
      // Wings: tucked in the dive, spread for the flare.
      s.diveMix = flare ? Math.max(0, (s.diveMix || 0) - dt / DIVE_OPEN) : Math.min(1, (s.diveMix || 0) + dt / 0.6);
      s.swoop = 0;
    }
    if (s.limp) {
      // ...and any speed carrying you away from the planet bleeds off, so you can't drift away forever.
      rel.copy(s.pos).normalize();
      const away = s.vel.dot(rel);
      if (away > 0) s.vel.addScaledVector(rel, -away * (1 - Math.exp(-LIMP_BRAKE * dt)));
    }
    if (s.launchT > 0) s.launchT -= dt;
    // An opening pulls you in, like a gravity of its own (user): under water within its reach (out from
    // the middle of its plane), toward that middle, stronger the nearer; there the water doesn't lift you
    // (no buoyancy), and only swimming (WASD) can take you away, out near the edge. Right over the
    // opening it takes hold and draws you through. Out the other side (below), it launches you.
    let pulled = 0;
    {
      const T = s.trail || (s.trail = { pts: Array.from({ length: CAM_TRAIL }, () => new THREE.Vector3()), n: 0, i: 0 });
      T.pts[T.i].copy(s.pos); T.i = (T.i + 1) % CAM_TRAIL; T.n = Math.min(CAM_TRAIL, T.n + 1);
    }
    if (s.pullGrace > 0) s.pullGrace -= dt;
    const toPortal = tmp.portalTo || (tmp.portalTo = new THREE.Vector3());
    if (s.under && !(s.launchT > 0) && !(s.pullGrace > 0)) {
      const P = birdPortal;
      // (Toward the water round its island, beside you: P.ringAt.)
      const th = P.angle(s.pos), rr = P.ringAt(th);
      toPortal.copy(P.C).addScaledVector(P.a, Math.cos(th) * rr).addScaledVector(P.b, Math.sin(th) * rr).addScaledVector(P.u, -3).sub(s.pos);
      const dist = toPortal.length(), range = P.lip * PORTAL_PULL_REACH + PORTAL_DEPTH_PULL;
      const deep = THREE.MathUtils.smoothstep(PLANET.radius + PLANET.sea(_pullDir.copy(s.pos).normalize()) - s.pos.length(), PORTAL_PULL_DEEP, PORTAL_PULL_DEEP + PORTAL_PULL_EASE); // (from the water's own surface: on the rock planet it comes and goes with the tide)
      if (dist < range && dist > 1e-3 && deep > 0) { toPortal.divideScalar(dist); pulled = (1 - dist / range) * deep; }
    }
    if (pulled > 0) {
      s.vel.addScaledVector(toPortal, PORTAL_PULL * pulled * dt);
      s.vel.multiplyScalar(Math.exp(-0.8 * dt)); // (the water's drag)
      if (hasInput) s.vel.addScaledVector(wish, SWIM_PUSH * dt);
      const P = birdPortal;
      if (P.inside(s.pos, 0) && P.across(s.pos) > P.isleAt(P.angle(s.pos)) && P.above(s.pos) < PORTAL_HOLD) s.vel.lerp(toPortal.multiplyScalar(PORTAL_DRAW), 1 - Math.exp(-4 * dt)); // (taken hold of)
    }
    if (s.under && !(s.launchT > 0) && !pulled) {
      // Under water: flying turned over (see DIVE_SWIM_GAMMA).
      const pushDown = diveKey || stroke;
      s.swimIdle = pushDown || hasInput ? 0 : (s.swimIdle || 0) + dt;
      const lift = gMag * gMult * BUOYANCY;
      if (pushDown) {
        // Diving down: the buoyancy held off, the way you're going eased to DIVE_SWIM_SPEED, nose
        // first along your heading at DIVE_SWIM_GAMMA (WASD steering the heading as they push).
        s.vel.addScaledVector(pullUp, gMag * gMult * dt); // (gravity: in the buoyancy)
        const head = tmp.across.copy(hasInput ? wish : s.fwd).addScaledVector(up, -(hasInput ? wish : s.fwd).dot(up)).normalize();
        const goal = head.multiplyScalar(Math.cos(DIVE_SWIM_GAMMA) * DIVE_SWIM_SPEED).addScaledVector(up, -Math.sin(DIVE_SWIM_GAMMA) * DIVE_SWIM_SPEED);
        s.vel.lerp(goal, 1 - Math.exp(-DIVE_SWIM_EASE * dt));
      }
      else if (s.swimIdle < SURFACE_DELAY) {
        // Gliding along: the buoyancy only holds off gravity, and the way up eases to the glide's rise.
        s.vel.addScaledVector(pullUp, gMag * gMult * dt);
        const rise = s.vel.dot(up);
        const across = Math.sqrt(Math.max(0, s.vel.lengthSq() - rise * rise));
        const goal = hasInput ? across * Math.tan(SWIM_GLIDE) : rise;
        s.vel.addScaledVector(up, (goal - rise) * (1 - Math.exp(-2 * dt)));
      }
      else {
        // Hands off: back up to the surface, the nose-dive turned over. The way you're going bends
        // round to RISE_GAMMA up (still on along your heading), and the buoyancy speeds you along it.
        s.vel.addScaledVector(pullUp, gMag * gMult * dt); // (gravity is in the buoyancy below)
        const rise = s.vel.dot(pullUp);
        const head = tmp.across.copy(s.vel).addScaledVector(pullUp, -rise);
        if (head.lengthSq() < 0.04) head.copy(s.fwd);
        head.normalize();
        const goal = head.multiplyScalar(Math.cos(RISE_GAMMA)).addScaledVector(pullUp, Math.sin(RISE_GAMMA));
        let v = s.vel.length();
        const way = v > 0.1 ? tmp.heading.copy(s.vel).divideScalar(v) : tmp.heading.copy(goal);
        way.lerp(goal, 1 - Math.exp(-RISE_TURN * dt)).normalize();
        v += (lift - gMag * gMult) * dt;
        s.vel.copy(way).multiplyScalar(v);
      }
      if (!pushDown) s.vel.multiplyScalar(Math.exp(-1.6 * dt)); // water drag (diving eases to its own speed)
      if (hasInput && !standing && !pushDown) s.vel.addScaledVector(wish, SWIM_PUSH * dt);
    }
    // Launched: straight up through the water, swimming paused, a little drag, till you're out.
    if (s.launchT > 0 && s.under) { s.vel.addScaledVector(pullUp, gMag * gMult * dt); s.vel.multiplyScalar(Math.exp(-0.25 * dt)); } // (the water bears its weight, as ever under water)
    if (s.launchT > 0 && !s.under) {
      // Breaking the surface: a leap out of it, and a splash.
      const rise = s.vel.dot(pullUp);
      if (rise < PORTAL_LEAP) s.vel.addScaledVector(pullUp, PORTAL_LEAP - rise);
      emitSplash(tmp.splashAt.copy(s.pos).sub(PLANET.center).setLength(PLANET.radius + SEA).add(PLANET.center), pullUp, PORTAL_LEAP);
      s.launchT = 0;
    }
    s.pos.addScaledVector(s.vel, dt);
    // Back at the surface: afloat again.
    // (Held down by the dive key it stays under, unless it's carried up out of it: launched up from an
    // opening, or clear above the water (user: holding the dive key through an opening, it came out
    // still swimming, in the air).)
    {
      const r = rel.copy(s.pos).sub(PLANET.center).length();
      if (s.under && r >= seaR - 0.05 && ((!diveKey && !stroke) || s.launchT > 0 || r > seaR + 0.3)) s.under = false;
    }

    // Ground collision against every body, using the same height functions as their meshes.
    const prevGround = s.ground;
    s.ground = null;
    for (const b of BODIES) {
      groundFrame(b, s.pos, hitGF);
      rel.copy(hitGF.dir);
      const r = hitGF.r;
      let gr = hitGF.ground;
      // By the edge's opening the lip is steep: the bird is kept clear of it all round its body
      // (BODY_CLEAR across), not only under its feet, so it doesn't push into the wall side on.
      if (b === PLANET && inPortal(rel, WORLDS.bird)) {
        const e1 = tmp.clear1 || (tmp.clear1 = new THREE.Vector3()), e2 = tmp.clear2 || (tmp.clear2 = new THREE.Vector3());
        const o = tmp.clearAt || (tmp.clearAt = new THREE.Vector3());
        e1.copy(birdPortal.a).projectOnPlane(rel).normalize();
        e2.crossVectors(rel, e1);
        for (let i = 0; i < 8; i++) {
          const th = (i / 8) * Math.PI * 2;
          o.copy(rel).multiplyScalar(r).addScaledVector(e1, Math.cos(th) * BODY_CLEAR).addScaledVector(e2, Math.sin(th) * BODY_CLEAR).normalize();
          gr = Math.max(gr, groundRadius(PLANET, o));
        }
      }
      if (b === PLANET && !s.under) {
        const depth = wetDepth(rel);
        if (depth > floatDepth()) {
          // Into deep water from a height, fast: you plunge under. Otherwise you land on it and float.
          if (prevGround !== PLANET && r < seaR && -s.vel.dot(rel) > PLUNGE_SPEED && depth > 2) {
            s.under = true;
            emitSplash(tmp.splashAt.copy(hitGF.origin).addScaledVector(rel, seaR), rel, -s.vel.dot(rel)); // spray and froth
          }
          else gr = Math.max(gr, seaR);
        }
      }
      // While walking, follow the ground down slopes instead of skipping off every bump.
      // (Not under water: the sea floor isn't ground there, only something it swims along (user: touching
      // the bottom, it stuck to it, walking slowly, its strokes gone).)
      const stick = !jumped && !s.under && prevGround === b && s.vel.dot(rel) <= 0 && r - gr < 0.6;
      if (b.isMoon && !(s.onIsland && b === M)) {
        // Off limits: an island's underside and cliffs only bounce you away.
        if (r <= gr) {
          s.pos.copy(hitGF.origin).addScaledVector(rel, gr + 0.05);
          const vn = s.vel.dot(rel);
          if (vn < 2) s.vel.addScaledVector(rel, 2 - vn);
        }
        continue;
      }
      if (r <= gr || stick) {
        s.pos.copy(hitGF.origin).addScaledVector(rel, gr);
        const vn = s.vel.dot(rel);
        // Hitting the planet's ground too hard: a burst of dust and feathers and a crater (not fatal), unless the water there is at least head-deep.
        const underwater = wetDepth(rel) >= HEAD_HEIGHT;
        if (b === PLANET && prevGround !== PLANET && -vn > CRASH_SPEED && !underwater && !s.broken) {
          crash(s, refs.root.current, rel, s.vel);
          addCrater(s.pos); // a small crater and a patch of dirt where it hit
        } else if (prevGround !== b && vn < 0 && !s.broken && !s.under) {
          // A hard landing knocks feathers loose (not on water, and not a gentle touchdown).
          const onWater = (b === PLANET && wetDepth(rel) > floatDepth()) || hitGF.water;
          if (!onWater) knock(s, -vn + 0.2 * Math.sqrt(Math.max(0, s.vel.lengthSq() - vn * vn)), rel);
        }
        if (vn < 0) s.vel.addScaledVector(rel, -vn);
        if (!(s.under && b === PLANET)) s.ground = b; // (under water: kept off the bottom, still swimming)
      }
    }

    standOnCrocs(s, prevGround);

    // Rocks, on the planet and the moons, are ground: you land, stand, walk and perch on their tops
    // (found by a ray straight down through the bird, on the rock's real shape), stepping up onto a
    // low one as onto a kerb. Below its top (against a steep side) you're pushed off its side,
    // found by a ray across at the bird's height.
    {
      const wasOn = s.onRock;
      s.onRock = null;
      if (!s.caught && !s.broken) rocksNear(s.pos, 3, (R, centre) => {
        const u = R.body === PLANET ? rk.u.copy(s.pos).sub(PLANET.center).normalize() : islandUp(rk.u, R.body);
        const vn = s.vel.dot(u);
        const allow = ROCK_STEP + Math.max(0, -vn) * dt; // (a fast fall goes this much farther in a step)
        const high = R.size * 2 + 3;
        const top = rockHit(R, rk.o.copy(s.pos).addScaledVector(u, high), rk.d.copy(u).negate(), high + allow + 0.5, rk.p);
        const h = top ? rk.o.copy(s.pos).sub(top).dot(u) : Infinity; // feet above (+) or below (−) its top
        const land = top && !s.under && h <= 0.02 && h >= -allow;
        const stick = top && wasOn === R && h > 0 && h < 0.35 && vn <= 0.5; // walking on down its slope
        if (land || stick) {
          s.pos.addScaledVector(u, -h);
          if (wasOn !== R && vn < 0) {
            if (-vn > CRASH_SPEED) crash(s, refs.root.current, u, s.vel);
            else knock(s, -vn, u);
          }
          if (vn < 0) s.vel.addScaledVector(u, -vn);
          s.ground = R.body;
          s.onRock = R;
          return;
        }
        if (top && h >= -allow) return; // above it
        // Against its side: across at the bird's height, from outside in toward its middle.
        rk.off.copy(s.pos).sub(centre);
        rk.off.addScaledVector(u, -rk.off.dot(u));
        const dist = rk.off.length();
        if (dist > 1e-4) rk.out.copy(rk.off).divideScalar(dist);
        else rk.out.copy(s.fwd).projectOnPlane(u).normalize();
        rk.at.copy(s.pos).addScaledVector(u, 0.4);
        const far = R.size * 2 + 2;
        const side = rockHit(R, rk.o.copy(rk.at).addScaledVector(rk.out, far), rk.d.copy(rk.out).negate(), far + dist + 1, rk.p);
        if (!side) return;
        const pen = rk.p.sub(rk.at).dot(rk.out) + ROCK_GIRTH;
        if (pen <= 0) return;
        s.pos.addScaledVector(rk.out, pen);
        const into = s.vel.dot(rk.out);
        if (into < 0) {
          knock(s, -into, rk.out);
          s.vel.addScaledVector(rk.out, -into);
        }
      });
    }

    // Escape velocity: flash the screen the moment you're fast enough to leave the body you jumped from.
    if (s.ground) {
      s.launchBody = null;
      s.escaped = false;
    } else if (s.launchBody) {
      const r = rel.copy(s.pos).sub(s.launchBody.center).length();
      s.escaped = s.vel.length() >= escapeSpeed(s.launchBody, r);
    }
    // No air limit: you can stay out in space or under water as long as you like, and never pass
    // out (no limp bird, no respawn timer, no warnings).
    s.spaceTime = 0;
    s.limp = 0;
    if (warnRef.current && warnRef.current.textContent) warnRef.current.textContent = '';

    // Bump into tree trunks (unless you're above them). (Rocks: above.)
    for (const t of trunks(COLLIDERS)) {
      d.copy(s.pos).sub(t.body.center).sub(t.base);
      const reach = t.radius + 4;
      if (d.lengthSq() > reach * reach) continue;
      const above = d.dot(up);
      if (above > t.height || above < -1) continue;
      d.projectOnPlane(up);
      const dist = d.length();
      const min = t.radius + 0.3;
      if (dist < min && dist > 1e-5) {
        s.pos.addScaledVector(d, (min - dist) / dist);
        const into = s.vel.dot(d) / dist;
        if (into < 0) {
          if (!s.broken) knock(s, -into, tmp.knockN.copy(d).divideScalar(dist));
          s.vel.addScaledVector(d, -into / dist);
        }
      }
    }

    // ...and the island's tree trunks.
    if (s.ground === M || s.overIsland) {
      const mUp = islandToWorld(Y_UP, tmp.mUp, false, M);
      for (const c of getMoonColliders(M)) {
        islandToWorld(c.base, tmp.mBase, true, M);
        d.copy(s.pos).sub(tmp.mBase);
        const cr = c.radius * M.scale; // (a bigger moon's trees are bigger too)
        const reach = cr + 4;
        if (d.lengthSq() > reach * reach) continue;
        const above = d.dot(mUp);
        if (above > c.height * M.scale || above < -1) continue;
        d.addScaledVector(mUp, -above);
        const dist = d.length();
        const min = cr + 0.3;
        if (dist < min && dist > 1e-5) {
          s.pos.addScaledVector(d, (min - dist) / dist);
          const into = s.vel.dot(d) / dist;
          if (into < 0) {
            if (!s.broken) knock(s, -into, tmp.knockN.copy(d).divideScalar(dist));
            s.vel.addScaledVector(d, -into / dist);
          }
        }
      }
    }

    // An opening (world.js makePortal): through it and past its plane, the bird is in the other world,
    // carried across to the paired opening, heading on as it was. Its "up" is carried across too, so
    // it's upside down there, and rolls round to the new up over the next second or two (as above).
    // The camera stays where it is until it passes the plane too (s.portalFlip meanwhile: see below).
    // (Just past its plane: not anywhere below it, which takes in the far side of the planet, right
    // opposite the opening, where a bird flying over was sent through.)
    if (birdPortal.above(s.pos) < 0 && birdPortal.above(s.pos) > -PORTAL_PAST && birdPortal.inside(s.pos, 1)) {
      birdPortal.point(s.pos);
      for (const v of [s.vel, s.fwd, s.face, s.up, up, wish]) birdPortal.vector(v);
      if (s.wolfHead) birdPortal.vector(s.wolfHead);
      // ...and out it launches you, up through the water and into the air (user).
      // (Tilted PORTAL_LAUNCH_TILT the way it faces, so it comes down clear of the opening; and for
      // PORTAL_GRACE s the openings don't pull, so it isn't drawn straight back through.)
      const out = birdPortal.other.u;
      const ahead = tmp.launchAhead || (tmp.launchAhead = new THREE.Vector3());
      ahead.copy(s.pos).sub(birdPortal.other.C).addScaledVector(out, -s.pos.clone().sub(birdPortal.other.C).dot(out)); // (away from its island)
      if (ahead.lengthSq() < 1e-6) ahead.copy(birdPortal.other.a);
      ahead.normalize();
      const speed = PORTAL_LAUNCH; // (not the speed it was drawn in at: slow enough to watch it rise)
      s.vel.copy(out).multiplyScalar(Math.cos(PORTAL_LAUNCH_TILT) * speed).addScaledVector(ahead, Math.sin(PORTAL_LAUNCH_TILT) * speed);
      s.launchT = PORTAL_LAUNCH_TIME;
      s.pullGrace = PORTAL_GRACE;
      setBirdWorld(birdPortal.other.world);
      for (let k = 0; k < s.trail.n; k++) birdPortal.point(s.trail.pts[k]); // (its path so far, seen from the far side)
      // The camera, on its path, follows it on through the opening (s.camPath, below); seen from where
      // it is, the bird goes on through the window. (Not on it, or already over there: it goes straight
      // over to its place behind the bird.)
      if (s.camPath > 0.5 && WORLDS.cam !== WORLDS.bird) s.portalFlip = true;
      else { WORLDS.cam = WORLDS.bird; s.cameraPlaced = false; s.portalFlip = false; }
    }
    const nearPortal = nearestPortal(WORLDS.bird, s.pos); // (the bird's, now: for the camera below)

    // Character orientation: stand along local up, turn toward the movement direction.
    tangentize(s.fwd, up);
    tangentize(s.face, up);
    const hSpeed = vTan.length();
    if (hasInput) {
      if (standing && wolf && s.wolfHead) tangentize(s.face.copy(s.wolfHead), up); // (the wolf faces its heading: round its curve, and on past a knock)
      else if (standing) tangentize(s.face.lerp(wish, 1 - Math.exp(-12 * dt)), up);
      else if (!wolf) { // (the wolf: no turning in the air; it finishes its jump the way it set off (user))
        // In the air the heading banks round toward WASD at a bird's turn rate.
        const ang = Math.atan2(tmp.heading.crossVectors(s.face, wish).dot(up), s.face.dot(wish));
        tangentize(s.face.applyAxisAngle(up, Math.sign(ang) * Math.min(Math.abs(ang), AIR_TURN * dt)), up);
      }
    }

    const root = refs.root.current;
    tmp.m.makeBasis(right.crossVectors(up, s.face).normalize(), up, s.face);
    root.quaternion.setFromRotationMatrix(tmp.m);
    root.position.copy(s.pos);
    if (s.caught && THREAT.mouth.active) {
      // In the crocodile's jaws: held by the middle, limp, carried wherever it goes.
      root.quaternion.copy(THREAT.mouth.quat);
      // Struggling: jerking this way and that in the jaws.
      const tt = s.broken;
      root.quaternion.multiply(tmp.q.setFromAxisAngle(tmp.target.set(0, 0, 1), Math.sin(tt * 17) * 0.22 + Math.sin(tt * 29) * 0.12));
      root.quaternion.multiply(tmp.q.setFromAxisAngle(tmp.target.set(0, 1, 0), Math.sin(tt * 13) * 0.18));
      root.position.copy(THREAT.mouth.pos).sub(tmp.target.copy(BIRD_CORE).setY(wolf ? WOLF_BODY : BIRD_CORE.y).applyQuaternion(root.quaternion)); // (bitten through its middle (user))
      if (!s.ghost) {
        s.pos.copy(root.position); // (the camera follows)
        s.vel.set(0, 0, 0);
      }
    }
    if (s.limp) {
      // Tumble slowly while unconscious.
      root.quaternion.multiply(tmp.q.setFromAxisAngle(tmp.tumbleAxis, s.limp * 0.9));
      // Pivot around the middle of the body, not the feet.
      root.position.addScaledVector(up, 1).sub(tmp.target.set(0, 1, 0).applyQuaternion(root.quaternion));
    }
    // Tumbling (a marsh hawk's strike): rolled upside down round the middle of its body, and back upright after.
    s.flip = THREE.MathUtils.clamp((s.flip || 0) + (s.tumble > 0 ? dt / 0.25 : -dt / 0.4), 0, 1);
    if (s.flip > 0) {
      root.quaternion.multiply(tmp.q.setFromAxisAngle(tmp.target.set(0, 0, 1), Math.PI * THREE.MathUtils.smoothstep(s.flip, 0, 1)));
      root.position.addScaledVector(up, BIRD_CORE.y).sub(tmp.target.set(0, BIRD_CORE.y, 0).applyQuaternion(root.quaternion));
    }

    if (chargeRef.current) chargeRef.current.style.opacity = '0';

    // Jetpack (F) fires the rear nozzles; the lift thruster (E) fires the downward ones.
    for (const f of [refs.flameL.current, refs.flameR.current]) {
      f.visible = jetOn;
      if (jetOn) f.scale.set(1, 0.75 + Math.random() * 0.6, 1);
    }
    for (const f of [refs.liftL.current, refs.liftR.current]) {
      f.visible = liftOn;
      if (liftOn) f.scale.set(1.2, 0.9 + Math.random() * 0.7, 1.2);
    }
    // Animation: walk, skim, take off, flap, glide, land, swim, dive.
    const grounded = !!s.ground;
    const floating = (s.ground === PLANET && !s.onRock && !s.under && wetDepth(rel.copy(s.pos).sub(PLANET.center).normalize()) > floatDepth())
      || (s.ground === M && groundFrame(M, s.pos, moonGF).water); // on an island's pond
    updateWake(dt, floating, s.pos, s.ground === M ? M : null); // foam round the bird and behind it as it swims (drawn by the water)
    // Coming in to land: near land (not water), sinking slower than a crash and not flapping, the
    // landing plays, scrubbed by height so the feet meet the ground. The window scales with the
    // sink rate (about LAND_LEAD seconds of warning, kept within 2–9 m), so fast landings still show it.
    let approach = null;
    if (!grounded && !s.under && !s.broken && !(s.limp > 0) && !s.inSpace && !liftOn) {
      const sink = -s.vel.dot(up);
      const near = nearestSurface(s.pos);
      const H = THREE.MathUtils.clamp(sink * LAND_LEAD, LAND_MIN_H, LAND_MAX_H);
      if (sink > 0.5 && sink < CRASH_SPEED && near.alt < H) {
        groundFrame(near.body, s.pos, nearGF);
        const land = near.body.isMoon ? near.body === M && s.onIsland && !nearGF.water
          : near.body !== PLANET || wetDepth(nearGF.dir) <= FLOAT_DEPTH;
        if (land) approach = 1 - Math.max(0, near.alt) / H;
      }
    }
    // The one being played shown, the other hidden; each animated only while it's shown.
    refs.body.current.visible = !wolf;
    refs.wolfBody.current.visible = wolf;
    (wolf ? animateWolf : animateCharacter)(
      refs,
      {
        grounded,
        floating,
        depth: waterDepth,
        turn: s.wolfTurn || 0,
        height: s.pos.dot(up), // (its height, for riding over bumps smoothly)
        above: wolf && !grounded ? nearestSurface(s.pos).alt : 0, // (the wolf in the air: how high over the ground)
        attack: attackPressed,
        under: s.under,
        kicking: s.under && !(s.swimIdle > 0), // swimming under water (WASD or the dive key): the feet kick
        speed: hSpeed,
        vUp: s.vel.dot(up),
        jetting: jetOn,
        lifting: liftOn,
        diving: !grounded && !!s.diving,
        diveMix: grounded ? 0 : s.diveMix || 0,
        aoa: grounded ? 0 : s.aoa || 0,
        landing: grounded ? null : s.landing, // landing on the island: 'dive' nose down, 'flare' level
        approach, // coming in to land: 0 at the top of the window, 1 at the ground (null if not)
        inSpace: !grounded && !!s.inSpace,
        limp: s.caught ? 0 : s.limp,
        struggling: !!s.caught || s.tumble > 0, // in the crocodile's jaws, or tumbling: flapping wildly
        inJaws: !!(s.caught && THREAT.mouth.active), // (one wing hidden in them)
        rising: s.vel.dot(up) > 1,
      },
      dt,
    );
    // The wolf's paws on the planet's ground (user): not on a rock, a moon or a crocodile.
    // What the crocodiles need to know of the wolf (Crocodiles.jsx): is it one, in the water, attacking.
    s.wolf = wolf ? { inWater: inWater || floating, attacking: !!refs.wolf.current?.bite || s.strikeIn > 0 } : null;
    if (wolf) groundWolf(refs, dt, grounded && !floating && s.ground === PLANET && !s.onRock && !s.caught && !s.limp, (p) => {
      const l = refs.root.current.parent.worldToLocal(tmp.ikP.copy(p)).sub(PLANET.center);
      const r = l.length();
      return r - groundRadius(PLANET, l.divideScalar(r));
    });

    // Third-person camera: pulls back with altitude so the world stays in view.
    const near = nearestSurface(s.pos, d);
    const { target, desired } = tmp;
    const dist = L.dist * (wolf ? 1.35 : 1) + Math.max(0, near.alt) * 0.6; // (the wolf: bigger, the camera a little farther back)
    // (Launched out of an opening, the bird comes through upside down and rolls upright as it rises:
    // meanwhile the camera keeps to the world's own up, behind and above it, not the bird's, which
    // would put it under the bird, in the rock round the opening, looking up through the ground.)
    let camAxis = up, camBack = s.fwd;
    if (s.launchT > 0) {
      camAxis = (tmp.camAxis || (tmp.camAxis = new THREE.Vector3())).copy(s.pos).sub(PLANET.center).normalize();
      camBack = (tmp.camBack || (tmp.camBack = new THREE.Vector3())).copy(s.fwd).addScaledVector(camAxis, -s.fwd.dot(camAxis));
      if (camBack.lengthSq() < 1e-4) camBack.copy(s.vel).addScaledVector(camAxis, -s.vel.dot(camAxis));
      if (camBack.lengthSq() < 1e-4) camBack.set(0, 1, 0).cross(camAxis);
      camBack.normalize();
    }
    target.copy(s.pos).addScaledVector(camAxis, wolf ? 2.4 : 1.6);
    VIEW.target.copy(target);
    desired
      .copy(target)
      .addScaledVector(camBack, -Math.cos(L.pitch) * dist)
      .addScaledVector(camAxis, Math.sin(L.pitch) * dist);
    // By the edge's opening: a camera past its plane is on the far side, and is kept out of the ground
    // there (carried over, checked, and carried back); between the bird and a camera on opposite sides
    // of the plane there's only the open water of the opening, so no hill check then.
    const camPast = nearPortal.above(desired) < 0 && nearPortal.above(desired) > -PORTAL_PAST && nearPortal.inside(desired, 3);
    const splitView = camPast !== (nearPortal.above(target) < 0 && nearPortal.above(target) > -PORTAL_PAST); // (the bird far below the plane: on the planet's far side, not through it)
    // If a hill is between the character and the camera, pull the camera in in front of it.
    if (near.alt < 60 && !splitView) {
      const steps = 14;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        rel.copy(target).lerp(desired, t);
        groundFrame(near.body, rel, camGF);
        if (camGF.r < camGF.ground + 0.5) {
          desired.lerp(target, 1 - Math.max(0.15, (i - 1) / steps));
          break;
        }
      }
    }
    if (camPast) { nearPortal.point(desired); PLANET.height = nearPortal.other.world.height; } // (the other world's ground)
    for (const b of BODIES) {
      // keep the camera above every body's terrain
      groundFrame(b, desired, camGF);
      const minR = camGF.ground + 0.7;
      if (camGF.r < minR) desired.copy(camGF.origin).addScaledVector(camGF.dir, minR);
    }
    if (camPast) { nearPortal.other.point(desired); PLANET.height = WORLDS.bird.height; }
    // On the first frame (and after a respawn, which is a fresh state) the camera goes straight to
    // its place: easing in from three.js's default spot near the planet's centre, it rose up through
    // the inside of the planet, where the ground can't be seen, showing the bird alone for a moment.
    // Caught: the camera stays exactly where it was when the game ended (see the look below too).
    // (Caught by the hawk, though, it goes on following the bird's own hands-off flight, s.ghost.)
    const held = s.caught && !s.ghost;
    {
      const onPath = pulled > 0 || s.portalFlip || (s.under && s.launchT > 0);
      s.camPath = THREE.MathUtils.clamp((s.camPath || 0) + (onPath ? dt / CAM_PATH_IN : -dt / CAM_PATH_OUT), 0, 1);
      if (s.camPath > 0 && s.trail.n > 1) {
        // (The point on its path this far back: the camera's usual distance, at most 7 m.)
        const want = Math.min(dist, 7), T = s.trail, at = tmp.pathAt || (tmp.pathAt = new THREE.Vector3());
        let got = 0, prev = s.pos;
        at.copy(s.pos);
        for (let k = 1; k <= T.n; k++) {
          const p = T.pts[(T.i - k + CAM_TRAIL) % CAM_TRAIL], step = prev.distanceTo(p);
          if (got + step >= want) { at.copy(prev).lerp(p, (want - got) / Math.max(step, 1e-6)); got = want; break; }
          got += step; at.copy(p); prev = p;
        }
        desired.lerp(at, THREE.MathUtils.smoothstep(s.camPath, 0, 1));
      }
    }
    // The bird is past the edge and the camera not yet: the camera follows it on its own side, where
    // the bird is seen through the window (Portal.jsx).
    const camUp = tmp.camUp || (tmp.camUp = new THREE.Vector3());
    camUp.copy(camAxis);
    if (s.launchT > 0) camUp.copy(s.up); // (come through an opening: the view turns over with the bird, the same way at once, so it holds still in it)
    if (s.portalFlip) { nearPortal.point(desired); nearPortal.point(target); nearPortal.vector(camUp); VIEW.target.copy(target); }
    const viewSnap = !s.cameraPlaced || !s.viewUp || camera.position.distanceTo(desired) > 150; // (straight to its place: its up and aim too, below)
    if (held) { /* (held still) */ } else if (viewSnap) camera.position.copy(desired);
    else camera.position.lerp(desired, 1 - Math.exp(-14 * dt));
    s.cameraPlaced = true;
    // The camera passes the edge's plane, through the opening: it's carried over too.
    {
      const P = nearestPortal(WORLDS.cam, camera.position);
      if (P.above(camera.position) < 0 && P.above(camera.position) > -PORTAL_PAST && P.inside(camera.position, s.portalFlip ? 10 : 2)) { // (on the bird's path: where it went through)
        P.point(camera.position);
        WORLDS.cam = P.other.world;
        s.portalFlip = WORLDS.bird !== WORLDS.cam;
        P.point(target); P.vector(camUp);
        if (s.viewUp) P.vector(s.viewUp); // (its eased up, below, carried over too)
      }
    }
    // In an opening's channel the camera keeps to its open water: not in the rim's rock past the
    // waist, nor in the island's (user: glimpses through them, seen from inside). Following the
    // bird's path, easing after it, it cut the channel's corners into them.
    if (!held) {
      const P = nearestPortal(WORLDS.cam, camera.position), cp = camera.position;
      const z0 = P.above(cp);
      if (z0 > -0.5 && z0 < 14 && P.inside(cp, 4)) {
        const th = P.angle(cp), W = P.waistAt(th), I = P.isleAt(th), S = P.stemAt(th), M = CAM_ROCK_GAP;
        let rho = P.across(cp), z = z0;
        if (rho > W - M && z < P.lipAt(Math.max(rho, W), th) + M) rho = W - M; // (the rim)
        if (!P.bare && rho < I + M && z < P.isleZ(Math.min(rho, I * 0.9999), th) + M) { // (the island: under its shelf, beside its column)
          rho = Math.max(rho, Math.min(S + M, W - M));
          if (rho < I) z = Math.min(z, Math.max(0.05, P.isleUnder(rho, th) - M));
        }
        if (rho !== P.across(cp) || z !== z0) {
          const out = tmp.rimOut || (tmp.rimOut = new THREE.Vector3());
          out.copy(cp).sub(P.C).addScaledVector(P.u, -z0);
          if (out.lengthSq() < 1e-8) out.copy(P.a); else out.normalize();
          cp.copy(P.C).addScaledVector(out, rho).addScaledVector(P.u, z);
        }
      }
    }
    // Its up and aim, eased (in the camera's own world): through an opening the far side's up is
    // the other way round, and taken at once the view rolled over in a frame and lurched by the aim's
    // lift (user: the path looked broken). It rolls round as the bird comes up on the far side, at
    // most VIEW_ROLL a second.
    {
      const birdCam = tmp.birdCam || (tmp.birdCam = new THREE.Vector3());
      birdCam.copy(s.pos);
      if (WORLDS.bird !== WORLDS.cam) nearestPortal(WORLDS.bird, s.pos).point(birdCam);
      if (viewSnap) s.viewUp = camUp.clone();
      else {
        // (Its up itself, a direction in the world, turned toward the wanted one: not as seen across
        // the line of sight, which changed as you looked round, rolling the view (user: dizzying). At
        // VIEW_ROLL a second, slowing over the last VIEW_ROLL_END; never slower than VIEW_ROLL_MIN, so
        // the up's own slow turn round the planet is kept to exactly and only an opening's shows.)
        const ang = s.viewUp.angleTo(camUp);
        // (Come through an opening, its wanted up is the bird's, already turning over gently: kept to closely.)
        const step = Math.min(ang, Math.max(VIEW_ROLL * Math.min(1, ang / VIEW_ROLL_END), s.launchT > 0 ? VIEW_ROLL_KEEP : VIEW_ROLL_MIN) * dt);
        if (step >= ang - 1e-9) s.viewUp.copy(camUp);
        else {
          const axis = tmp.viewAxis || (tmp.viewAxis = new THREE.Vector3());
          // (A big turn, an opening's: about the line of sight, a roll of the picture with the bird held
          // in the middle of it; turned about any other way the view tumbled (user). A small one, as the
          // up turns round the planet: straight toward it, so looking round never rolls the view.)
          axis.copy(birdCam).sub(camera.position);
          if (ang > VIEW_ROLL_BIG && !(s.launchT > 0) && axis.lengthSq() > 1e-6) { // (out of an opening it follows the bird's own turn, a pull over, not a roll)
            axis.normalize();
            const a = tmp.viewA || (tmp.viewA = new THREE.Vector3()), b = tmp.viewB || (tmp.viewB = new THREE.Vector3());
            a.copy(s.viewUp).addScaledVector(axis, -s.viewUp.dot(axis));
            b.copy(camUp).addScaledVector(axis, -camUp.dot(axis));
            if (a.lengthSq() > 1e-6 && b.lengthSq() > 1e-6) {
              const roll = Math.atan2(tmp.viewC ? tmp.viewC.crossVectors(a, b).dot(axis) : (tmp.viewC = new THREE.Vector3()).crossVectors(a, b).dot(axis), a.dot(b));
              s.viewUp.applyAxisAngle(axis, Math.sign(roll) * Math.min(Math.abs(roll), step)).normalize();
            } else s.viewUp.copy(camUp);
          } else {
            axis.crossVectors(s.viewUp, camUp);
            if (axis.lengthSq() < 1e-8) axis.copy(birdCam).sub(camera.position); // (straight opposite: about the line of sight)
            s.viewUp.applyAxisAngle(axis.normalize(), step).normalize();
          }
        }
      }
      target.copy(birdCam).addScaledVector(s.viewUp, 1.6); // (its aim: over the bird, by its up as it rolls)
      camUp.copy(s.viewUp);
    }
    // The camera sees its own world's things (and what's shared); the windows show the other's.
    camera.layers.mask = 1 | (1 << WORLDS.cam.layer);
    if (DEBUG_HOOKS) window.camNow = camera; // (for tests)
    // One bird only (user): past an opening, it's seen through the window alone, not also where it
    // really is in the camera's world; in the camera's world, the window doesn't show it (Portal.jsx).
    PORTAL_BIRD.obj = refs.root.current;
    PORTAL_BIRD.shown = refs.root.current.visible;
    PORTAL_BIRD.past = !!s.portalFlip;
    if (s.portalFlip) refs.root.current.visible = false; // (back on next frame: see 'respawned')
    if (!held) {
      camera.up.copy(camUp);
      if (window.camHold) { camera.position.copy(window.camHold.p); camera.up.copy(window.camHold.up); target.copy(window.camHold.t); } // (tests: a camera held still)
      // The hawk's catch: the camera turns to watch it carry the bird off.
      if (s.ghost && THREAT.mouth.active) target.lerp(THREAT.mouth.pos, THREE.MathUtils.smoothstep(s.broken, 0.1, 1.6));
      camera.lookAt(target);
    }
    leafFocus.value.copy(s.pos).addScaledVector(up, 0.5); // (the bird's body: leaves between it and the camera clear away, leafSway.js)
    updateGrassTrail(s.pos, dt, !!s.ground); // (the grass it walks through, only while on the ground, rises back slowly)

    // Stretch the view range with altitude so nothing gets clipped away.
    const camAlt = Math.max(0, nearestSurface(camera.position, d).alt);
    const far = 4000 + camera.position.length() * 4;
    // (At an opening's surface, passing through: a thin near cut, or it sliced through the window
    // there for a frame, showing what's behind it.)
    const atRim = nearestPortal(WORLDS.cam, camera.position);
    const nearPlane = Math.abs(atRim.above(camera.position)) < 1.5 && atRim.inside(camera.position, 2) ? 0.02 : Math.max(0.1, camAlt * 0.002);
    if (Math.abs(camera.far - far) > far * 0.05 || Math.abs(camera.near - nearPlane) > nearPlane * 0.2) {
      camera.far = far;
      camera.near = nearPlane;
      camera.updateProjectionMatrix();
    }

    // HUD (written straight to the DOM a few times a second, no React re-render): on a computer,
    // the altitude and speed; on a touch screen, nothing. The altitude is always above the planet's
    // surface, also near or on a moon (user).
    s.hudT -= dt;
    if (s.hudT <= 0 && hudRef.current) {
      s.hudT = 0.15;
      groundFrame(PLANET, s.pos, nearGF);
      hudRef.current.textContent = TOUCH.device ? ''
        : `altitude ${Math.max(0, nearGF.r - nearGF.ground).toFixed(1)} m  ·  speed ${s.vel.length().toFixed(1)} m/s`;
    }
  };

  // Run the simulation in small fixed steps so movement is the same at any frame rate. First in the
  // frame (priority -1): it moves the moon, and everything that rides on the moon (the island, its
  // plants, the light curtain) must take the new place in the same frame. Run after them, the island
  // was drawn where the moon had been a step before, while the bird and camera were where it is
  // now: a gap of the moon's movement in a frame, changing with each frame's length, so the island
  // shook in view while the sky held still.
  useFrame((_, rawDt) => {
    THREAT.paused = paused.current; // (the crocodiles pause with the bird)
    // Paused: everything holds still (a microsecond step keeps the view and the bird drawn).
    if (paused.current) {
      tick(1e-6);
      return;
    }
    let remaining = Math.min(rawDt, 0.25);
    while (remaining > 1e-6) {
      const h = Math.min(remaining, 1 / 60);
      tick(h);
      remaining -= h;
    }
  }, -1);

  return (
    <>
      <Character refs={refs} />
      <Feathers />
      <Craters />
    </>
  );
}
