// The hawk: a white-tailed eagle (its own rigged model, animations and colour textures), six times
// the player's size. It wanders the sky 60 m up in wide circles that drift about the planet
// at random, watching a 90° cone ahead of it and below. It sees any distance, but not through the
// planet (or its hills), and it only spots the bird flying: on the ground or the water it doesn't
// notice it. Once it has spotted the bird it knows it is there: it keeps track of it wherever it
// can see it (in any direction, unless the planet, a hill or deep cloud is in the way), and when it can't (behind
// a hill, under the water) it makes for where the bird should be by now, and forgets it only after
// MEMORY seconds out of sight. The hunt (2026-12-19, replacing a chase that kept station on the bird and
// so copied its every move):
// - stalk: wide circles round where the bird roughly is, on its own path and momentum;
// - position: it picks an approach (from behind, from high above, or getting ahead to come head on) and
//   flies to where that starts;
// - stoop: a call and its wings folding (the warning), then it commits, steering as hawks have been
//   measured to (a mixed pursuit law: Brighton & Taylor 2019), faster than the bird but turning wider;
// - leave: a miss carries it on past, then round wide and climbing, slow: the bird's chance to get away.
// It goes by what it saw a moment ago (REACT), not where the bird is this instant. It favours approaches
// that haven't failed, learns which way the bird dodges, eases off when it has pressed hard (pressure),
// and gives up for a while after GIVE_UP misses.
// - strike: a few metres short it throws its wings open to brake and swings its feet forward
//   (the landing's flare, timed by the closing distance), talons reaching for the bird;
// - the talons have to really meet the bird (and even then one strike in five misses); a late
//   swerve can dodge it, since it can only turn so fast;
// - carry: caught, the sudden weight drags it down and slows it; then it labours up and away on heavy
//   wingbeats, each one lifting it a little, the bird hanging from its talons. (The camera carries on
//   along the bird's own path and turns to watch: Player.jsx. The bird respawns as after a crash.)
// Missed, it flaps away and climbs back up to prowl again a little later.
import { Suspense, useEffect, useMemo, useRef } from 'react';
import { PLAYER } from './playerKind.js';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
// The eagle: a rigged white-tailed eagle (bought by the user) with its own animations, each its own
// clip, built into eagle.glb from the pack in Blender (the .blend's model and materials, the in-place
// animations, web-sized textures).
const MODEL_URL = `${import.meta.env.BASE_URL}models/eagle.glb`;
import { PLANET, SEA, SUN_DIR, WORLD_TIME, rng, inMoonBeam, nearestMoon, WORLDS, WORLD_A } from './world.js';
import { inView } from './quality.js';
import { skippable } from './Still.jsx';
import { GLOW } from './glow.js';
import { THREAT } from './threats.js';
import { COLLIDERS } from './flora.js';
import { canopyMask } from './canopy.js';
import { crownBetween } from './crowns.js';
import { pressGrass } from './leafSway.js';
import { emitImpact } from './Feathers.jsx';
import { LoadedMark } from './loaded.js';
import { hawkCall } from './hawkCall.js';
import { skyColour } from './Sky.jsx';
import { cloudDepth, cloudColourNear, CLOUD_FIELD, CLOUD_NEAR } from './PuffClouds.jsx';

// How big and how fast (user, 2026-12-21: half as big again, and faster). Everything measured on its
// body (its feet, its talons' reach, its wings' room and the blows they take) is in proportion to SIZE;
// its flight speeds go with FAST, and so does the pull it turns with (so it turns as tightly as before).
const SIZE = 1.5;
const FAST = 1.25;
const SCALE = 7.8 * SIZE; // the eagle model is life size (3.4 m across its spread wings): ×7.8 was six times the bird (the cormorant ×3)

// Prowling: circling over the planet, the circle wandering about at random.
const PROWL_ALT = 60; // m above sea level
const PROWL_SPEED = 19 * FAST; // m/s
const CIRCLE_R = 36; // m
// It soars, as eagles do: round in rising air with still wings till it's SOAR_UP over its usual height,
// then a long straight glide, sinking, to the next. It beats its wings only when it has to.
const SOAR_R = 28; // m: its circles in rising air
const SOAR_UP = 16, SOAR_DOWN = 10; // m over and under PROWL_ALT: where it leaves one, and looks for the next
const SOAR_RISE = 1.7; // m/s
const GLIDE_SINK = 1.3; // m/s
// A bird on land: it waits high up among the clouds, in wide circles over where it last saw it.
const WAIT_ALT = 75; // m above sea level
const WAIT_ABOVE = 30; // m above the bird at least
const WAIT_R = 80; // m: the circle's radius
// A bird in the water: it comes down on the shore near it, SHORE_IN inland, where there are no
// trees, stands and walks the shore a while, then loses interest and flies off.
const SHORE_IN = 10; // m inland from the water's edge
const SHORE_SEARCH = 80; // m out from the bird it looks for the shore
const SHORE_BEARINGS = 32; // directions it looks in
const SHORE_CLEAR = 8; // m clear of any tree trunk, to land (room for its wings)
const WALK_CLEAR = 3; // m clear of a tree trunk, to walk to
const ROCK_CLEAR = 3; // m clear of a big rock (pebbles don't count)
const ROCK = /oulder|hard|oonRock/;
// What it keeps clear of on the shore: trees (not the kelp and coral under the water) and big rocks.
let OBSTACLES = null;
const obstacles = () => (OBSTACLES ??= COLLIDERS.filter((it) => it.body === PLANET && !/kelp|coral/.test(it.species) && (!ROCK.test(it.species) || it.radius > 0.8))
  .map((it) => ({ p: it.base.clone().add(PLANET.center), r: it.radius, rock: ROCK.test(it.species) })));
const SHORE_FLAT = 2.5; // m: the most the ground may rise or fall across the spot (±4 m)
// Landing: a long glide down to the spot, then the eagle's own landing clip, whole and at its own speed
// (user): timed so that its feet meet the ground when they do in the clip, and it folds its wings after.
const LAND_TOUCH = 1.5; // s into the landing clip: the feet on the ground
const LAND_TIME = 1.83; // s: all of it (it ends in the standing pose)
const LAND_SPEED = 9; // m/s as the clip begins
const GLIDE_IN = 45; // m: the straight glide in, before the spot
const GLIDE_SLOPES = [0.3, 0.6, 1]; // how steep: the shallowest with no trees or hills in the way
const WALK_SPEED = 0.7 * SCALE; // m/s the walk clip covers (its stride, at its size)
// On the shore it strolls, never pivoting: unhurried (the walk clip slowed to match, so the feet
// don't slide), speeding up and slowing down gently, and turning only as it walks, along curves at
// least STROLL_RADIUS round (a U-turn is a loop). Coming up to its spot it curves round to face the
// bird, so it stops facing it; if the bird swims round behind it, it steps round in a slow small arc.
const STROLL_SPEED = 2.2; // m/s (user: slower; was the clip's own pace, 5.5)
const STROLL_RADIUS = 4; // m: its tightest turn
const STROLL_EASE = 1.2; // /s: speeding up and slowing down
const FACE_SLACK = THREE.MathUtils.degToRad(35); // standing: off from facing the bird by more than this, it steps round
const STEP_SPEED = 0.6; // m/s, stepping round
const WALK_REACH = 45; // m: the farthest it walks in one go
const TAKEOFF_LIFT = 0.35; // s into the takeoff clip: the feet leave the ground
const TAKEOFF_TIME = 1.6; // s of takeoff before it flies on
const PERCH_MIN = 30, PERCH_MAX = 40; // s on the shore before it loses interest (if the bird stays in the water)
const BORED_COOL = 25; // s after giving up before it looks for the bird again
// Tree cover: under a tree's crown, or in among trees, the bird can't be got at. If the hawk is over it
// when it gets in there, it hovers a while, looking down; then it circles over it, till the bird comes
// out or it gets bored and goes (user).
const COVER_SKY = 45; // m straight up from the bird: a crown in that is cover
const COVER_IN = 1.6; // s under cover before it counts as hiding there (flying by under a tree doesn't)
const COVER_OUT = 1.2; // s in the open before it counts as out
const HOVER_FROM = 38; // m across the ground from the bird, at most, to hover (and it must be above it)
const HOVER_TIME = [4, 7]; // s
const HOVER_HIGH = 24; // m above the bird
const COVER_BORED = [25, 45]; // s over a bird in cover, hovering and circling, before it gives up
const PATH_CLEAR = 3 * SIZE; // m: its wings' room: a crown this near its way to the bird is in the way
const TREE_LOOK = 0.1; // s between looks for trees in the way
const AVOID_AHEAD = 1.3; // s of flight ahead that it looks for crowns, to climb over them
const COVER_TRUNKS = 3; // or at least this many tree trunks…
const COVER_REACH = 8; // …within this many metres across the ground…
const COVER_HIGH = 12; // …and the bird no higher than this over the ground (m)
const COVER_LOOK = 0.2; // s between checks
const START_COOL = 45; // s before it first hunts (the start is quiet)

// Hunting.
const VIEW_CONE = THREE.MathUtils.degToRad(90); // its field of view (any distance)
const VIEW_DOWN = THREE.MathUtils.degToRad(40); // the middle of its view: this far below its heading
const KNOWN_ALT = 80; // m over the ground or sea: a bird this high is known wherever the hawk is
const MEMORY = 8; // s out of sight (behind the planet's curve or a hill, under the water) before it forgets the bird
const CLOUD_BLIND = 30; // m of cloud (puff after puff) between it and the bird: it can't see through that
const CLOUD_CLOSE = 50; // m: this close, no cloud hides the bird from it (else a wisp would break off an attack)
const GUESS_AHEAD = 3; // s: out of sight, it guesses the bird has gone on as it was going, up to this long
const REACT = 0.25; // s: it reacts to what the bird was doing this long ago (carried on as it was going then)
const REACT_STRIKE = 0.08; // s: the same, at the last, talons out
const CHASE_SPEED = 32 * FAST; // m/s, beating its wings after the bird (at least)
const CHASE_MAX = 58 * FAST;
// Stalking: circles round where the bird roughly is (followed slowly, STALK_LAG, so a jink doesn't show).
const STALK_FIRST = 12; // s: the first time, at least
const STALK_MIN = 5, STALK_MAX = 14; // s: after that, longer the harder it has been pressing
const STALK_R = [38, 55]; // m round
const STALK_HIGH = 26; // m above the bird
const STALK_PACE = 19 * FAST; // m/s round the circle
const STALK_LAG = 1.6; // s
// The approaches: [along the bird's line from it (m, + ahead), m above it]. All along its line, never
// from the side.
const APPROACH = { behind: [-34, 18], above: [-12, 38], ahead: [75, 20] };
// Two more, when they offer themselves: out of the sun (its light in the bird's eyes), where the sun
// stands over the bird's line; and from inside a cloud the bird is coming up to, where it lies in wait.
const SUN_OFF = 48; // m from the bird, toward the sun
const SUN_HIGH = 0.3; // the sun at least this high (sine) over the bird's horizon
const SUN_WAIT = 6; // s more it will circle, waiting for the bird to turn into (or away from) the sun
const CLOUD_AHEAD = [50, 130], CLOUD_WIDE = 14, CLOUD_OVER = [8, 36]; // m: where such a cloud may be: along the bird's line, off it, above the bird
const CLOUD_SIZE = 7; // m: puffs at least this big hide it
const SUN_LIKING = 5, CLOUD_LIKING = 3; // (next to 1 for the plain ones)
// Its head: it turns to keep its eyes on the bird, held level while its body banks.
const REPLAN = 0.9; // s between looks at where that is (between them it flies on to where it reckoned)
const POSITION_LONG = 7, POSITION_MAX = 11; // s: after the first it takes any fair chance; after the second it stalks again
const LINE_IN = Math.sin(THREE.MathUtils.degToRad(25)); // within this of the bird's line (seen from above) to attack
const LINE_LONG = Math.sin(THREE.MathUtils.degToRad(40)); // (the same, after POSITION_LONG)
const TELL_TIME = 0.8; // s: the warning, before it drops
const PN_GAIN = 1.1, PP_GAIN = 1.7; // the pursuit law: turning with the bird's swing across its view, and toward it (/s)
const STOOP_CLOSE = 22 * FAST; // m/s faster than the bird, at most
const GIVE_UP = 3; // misses in a row before it gives up for a while…
const TIRED = 45; // …s
const RUN_ON = 1; // s carried on past after a miss
const SAFE_ALT = 60; // m: in a moon's beam and higher than this, the bird is safe from it
// …but it doesn't give up: it circles under that moon, MOON_WAIT_ALT up, until the bird comes out of
// the beam or off the moon (then after it), or for MOON_WAIT_MIN to MOON_WAIT_MAX seconds.
const MOON_WAIT_ALT = 80; // m above sea level
const MOON_RING = 45; // m round
const MOON_WAIT_MIN = 120, MOON_WAIT_MAX = 180; // s
// (what it can be doing when it breaks off for the moon)
// A bird walking on land (user): taken as eagles take prey off the ground. From RUN_INS out it swoops down a
// curve that levels out just over the ground, wings open and feet thrown forward at the last, snatches
// the bird in passing and is away; if it misses, it pulls up and beats off. It never touches down.
const RUN_HIGH = 25; // m over the bird it starts down from…
const RUN_INS = [60, 48, 38, 28]; // …this far off: the longest with a clear way in (its talons' height falls with the square of the distance to go)
const RUN_OUTS = [0.3, 0.6, 1.1]; // and how steeply it climbs away after
const RUN_FAST = 36 * FAST, RUN_GRAB = 25 * FAST; // m/s: down the curve, and as it takes the bird
const RUN_TRACK = 8, RUN_LATE = 1.5; // m/s its aim shifts after a moving bird; within RUN_SET m to go, hardly
const RUN_SET = 14;
const RUN_WING = 3.5 * SIZE; // m to either side clear of trees, all the way
// Over a bird in the water it only makes as if to: the same swoop, its talons passing MOCK_OVER m above the
// bird, never touching it. Once soon after the bird comes down in the water, then again every MOCK_TURNS
// times round, circling overhead (user).
const MOCK_OVER = 1.8;
const MOCK_TURNS = [3, 4];
const MOCK_FIRST = 1.5; // s in the water before the first
const LAND_SEEN = 100; // m: a bird on the ground catches its eye nearer than this
const GRASS_WIND = [3, 8]; // m above the ground: the grass under it fully laid over, and not at all
const GRASS_REACH = 5; // m to either side
const CHASE_SEEN = 80; // m: behind the bird and on the screen, nearer than this: a chase the player can see
const LAND_BORED = 40; // s of circling with no clear way in before it gives up
// A bird in the water it circles over, high up, waiting (user: it no longer lands on the shore to wait;
// true brings that back: see 'shore' and 'perch').
const SHORE_LANDING = false;

const HUNTING = new Set(['stalk', 'position', 'stoop', 'strike', 'line', 'swoop']);
const MOON_FROM = new Set(['prowl', 'line', 'swoop', 'stalk', 'position', 'stoop', 'strike', 'leave', 'wait', 'shore', 'perch']);
const STOOP_MAX = 64 * FAST; // m/s, wings folded
const STOOP_ACC = 26 * FAST; // m/s² gained in the stoop
const STOOP_TURN = 1.4; // rad/s: how fast it can bend its stoop (a late swerve beats it)
const FLARE_DIST = 18; // m from the talons to the bird: wings open, feet forward
const STRIKE_TURN = 2.6; // rad/s in the strike, at most…
const STRIKE_G = 60 * FAST; // m/s²: …and no tighter than this allows at its speed
const STRIKE_CLOSE = 14 * FAST; // m/s faster than the bird in the strike (from its tail it has to catch up: was 6)
const STRIKE_TIME = 2.2; // s at most (was 1.6)
const TALON_REACH = 0.85 * SIZE; // m: the talons must come this close to the bird's middle
const MISS = 0.2; // of strikes that touch, this many still miss
const BIRD_MIDDLE = 0.8; // m above the bird's feet
const FEET = 5.25 * SIZE; // m from the hawk's origin down to its feet, standing (before the bones say where they are)
const BODY_MIN = 2.7 * SIZE; // m: its origin never lower than this over the ground, even with its feet thrown forward
const COOL_MISS = 9; // s after a miss before it hunts again
const COOL_CATCH = 30; // s after a catch

// Caught: away with the catch, labouring (user: no tumbling together, it didn't look real).
const CARRY_SAG = 0.7; // s: the weight comes on, and it sinks…
const CARRY_SINK = -3.5; // …m/s…
const CARRY_CLIMB = 5; // m/s: …then climbs, on average (it gains on each downstroke, and loses some between)
const CARRY_HEAVE = 3; // m/s: ± with each wingbeat
const CARRY_SPEED = 10; // m/s along: slow, so heavily laden
const CARRY_TOP = 95; // m above the planet's radius: it climbs no higher
const CARRY_REAR = 0.35; // how far its body rears up, hauling
const LEAVE_TIME = 6; // s flying on and round after a miss

const ATTACK_REACH = 0.55; // s into the attack clip: wings swept back, legs thrown forward, talons open

// Divebombed (user; the reaction larger than life): the bird hitting it knocks it off balance and it falls.
// A struck wing crumples and it goes over to that side, slipping round that way; struck on the body, it
// pitches over. Then it rights itself, wobbling, beating hard, and breaks off.
const HIT_WIDE = 2.6 * SIZE, HIT_FLAT = 3; // m from a wing's midline the bird touches it, and how many times less through its thickness
const HIT_BODY = 1.9 * SIZE; // m from its spine
const HIT_AGAIN = 0.8; // s before it can be hit again
const DIVEBOMB = 0.5; // a blow this hard (0–1; any dive) breaks off its attack and counts toward BLOWS
const FALL_TIME = [0.4, 2.2]; // s it falls, from a bump to the hardest blow
const FALL_PULL = 11; // m/s²
const FALL_TIP = 2.1; // rad: how far over it goes
const FALL_SLIP = 8; // m/s² toward the struck wing
const FALL_SPIN = 1.6; // rad/s round to that side
const RIGHT_PULL = 24; // m/s²: pulling out
const TREES_HIGH = 22; // m: over land it pulls out above this
const BLOWS = 3; // in BLOWS_IN s: driven off, for DRIVEN_OFF s
const BLOWS_IN = 60, DRIVEN_OFF = 120;

const V = () => new THREE.Vector3();
const hu = { pos: V(), vel: V(), ax: V(), w: V(), w2: V() }; // (the hunt's own scratch)
const t = { c2: V(), c3: V(), c4: V(), bu: V(), setup: V(), ax: V(), pm2: V(), guess: V(), up: V(), a: V(), b: V(), c: V(), aim: V(), gap: V(), axis: V(), x: V(), y: V(), f: V(), m: new THREE.Matrix4(), q: new THREE.Quaternion(), q2: new THREE.Quaternion(), pm: V(), col: new THREE.Color() };

/** Everything about the hawk (exposed as window.hawk with ?debug). */
export const HAWK = {
  mode: 'prowl', // prowl | stalk | position | stoop | strike | carry | leave | wait (high over a bird on land) | shore (coming down by a bird in the water) | perch (on the shore) | takeoff
  cam: V(), camRight: new THREE.Vector3(1, 0, 0), // the camera, and its right (which ear hears the call)
  shore: null, // the spots on the shore it can stand on ({ dir, k }), the one it is going to or on (spot), the next walk (walkTo), how long it has been there (perchT), the idle left (idleT)
  after: 'prowl', // where it goes once the takeoff is done
  // The hunt: the circle's middle and how it drifts; the place it makes for; which approach; how often each
  // is picked; misses in a row; which way the bird dodges (-1 … 1); how hard it has pressed (0 … 1).
  stalkC: V(), stalkV: V(), stalkFor: 0, ring: 45, way: 1, sunward: false,
  spot: V(), spotV: V(), planT: 0, approach: 'behind', liking: { behind: 1, above: 1, ahead: 0.8, sun: 1, cloud: 1 }, cloud: null, patient: false,
  soar: 'rise', soarT: 0, beating: false, beatT: 0,
  misses: 0, dodge: 0, pressure: 0, tired: 0, line0: V(),
  mock: { wetT: 0, dryT: 9, turns: 0, next: 0, planT: 0 }, // (the bluffs: how long the bird has been in the water, or out; times round since the last)
  run: { mock: false, goal: V(), F: V(), aim: V(), off: V(), offV: V(), from: 60, out: 0.3, m: 0, lined: false, planT: 0 }, skim: 0, lift: 0, chaseT: 0, // (the swoop at a bird on the ground; just over the ground, pulling up: 1 … 0)
  hoverFor: 0, coverT: 0, coverLimit: 30, openT: 9, inT: 0, treeAge: 1, blocked: false, crownAhead: false, way2: V(),
  reel: { power: 0, side: 0, tip: 0, tipV: 0, nose: 0, right: -1 }, crumple: [0, 0], hitCool: 0, blows: 0, blowT: 0, // (see DIVEBOMB)
  covered: false, coverAge: 1, // the bird is under tree cover (checked every COVER_LOOK)
  low: false, // circling low over the cover (not high over open ground)
  standOff: 0.4, // m from the ground up to its origin's level… (its toes' height over its origin, from the bones)
  pos: V(), vel: V(), dir: new THREE.Vector3(0, 0, 1), speed: PROWL_SPEED,
  centre: V(), // the middle of the circle it prowls (a unit direction from the planet's centre)
  cool: START_COOL, timer: 0, placed: false,
  aware: false, // it has spotted the bird and not lost it for MEMORY seconds
  seen: V(), seenVel: V(), seenAxis: new THREE.Vector3(0, 0, 1), unseen: 0, // where it last saw the bird (its middle), how it was moving, how long ago
  strikeP: 0, // how far into the flare (0…1)
  hit: null, // { dist, missed } once the talons reach the bird (for tests)
  prey: null, rise: 0, rear: 0, along: 0, heave: 0, wingH: null, roll: 0, turn: 0, flapping: false,
  talonOff: new THREE.Vector3(0, -FEET, 0), // from its origin to its talons (from the bones, every frame)
  lastX: new THREE.Vector3(1, 0, 0), prevF: V(), hasPrev: false,
  r: rng(77),
  quat: new THREE.Quaternion(),
};
const H = HAWK;

const upAt = (p, out) => out.copy(p).sub(PLANET.center).normalize();
const radius = (p) => p.distanceTo(PLANET.center);
const groundR = (d) => PLANET.radius + Math.max(SEA, PLANET.height(d));
const flatten = (v, up) => v.addScaledVector(up, -v.dot(up));

/** Turn unit vector dir toward unit vector goal by at most maxA radians. */
function turnToward(dir, goal, maxA) {
  const a = dir.angleTo(goal);
  if (a < 1e-6) return dir;
  if (a <= maxA) return dir.copy(goal);
  t.axis.crossVectors(dir, goal);
  // (Nearly right round: a level turn, not a loop over the top.)
  if (a > 2.4 && Math.abs(dir.dot(t.up)) < 0.8) { const way = t.axis.dot(t.up) < 0 ? -1 : 1; t.axis.copy(t.up).multiplyScalar(way); }
  if (t.axis.lengthSq() < 1e-12) t.axis.set(dir.y, -dir.x, 0.3).cross(dir);
  return dir.applyAxisAngle(t.axis.normalize(), maxA);
}

/** Nothing of the planet (its ground or sea), nor too many layers of cloud, between a and b. */
function lineOfSight(a, b) {
  return clearOfGround(a, b) && cloudDepth(a, b) < CLOUD_BLIND;
}
function clearOfGround(a, b) {
  const N = 32;
  for (let i = 1; i < N - 1; i++) {
    t.c.lerpVectors(a, b, i / N);
    const r = radius(t.c);
    if (r < PLANET.radius + 40 && r < groundR(t.c.sub(PLANET.center).divideScalar(r)) + 0.3) return false;
  }
  return true;
}

/** It sees the bird's middle pm: in its view cone and not behind the planet. */
function sees(pm, up) {
  const look = t.x.copy(H.dir).addScaledVector(up, -H.dir.dot(up));
  if (look.lengthSq() < 1e-6) look.copy(H.lastX).cross(up);
  look.normalize().multiplyScalar(Math.cos(VIEW_DOWN)).addScaledVector(up, -Math.sin(VIEW_DOWN));
  const to = t.y.copy(pm).sub(H.pos).normalize();
  return to.angleTo(look) <= VIEW_CONE / 2 && lineOfSight(H.pos, pm);
}

/** The bird's line of travel (unit, along the ground): its heading, or its facing when it is barely moving. */
function axisOf(p, out) {
  const u = upAt(p.pos, t.c2);
  flatten(out.copy(p.vel), u);
  if (out.lengthSq() < 9) flatten(out.copy(p.face ?? p.fwd), u); // (slower than 3 m/s: its facing)
  return out.normalize();
}
/** How side-on an approach from `from` to `to` is to the line `axis`: 0 along it (behind, head on,
 * above or below), 1 straight from the side. (The sine of its angle off the line's upright plane.) */
function sideOn(from, to, axis) {
  const d = t.c3.copy(to).sub(from);
  const side = t.c4.crossVectors(upAt(to, t.c2), axis).normalize();
  return Math.abs(d.dot(side)) / Math.max(d.length(), 1e-6);
}

/** The bird, if it can be hunted at all (whether or not it is in sight): not caught, not on a moon,
 * and not in a moon's beam more than SAFE_ALT up (the moons are safe: it loses interest there). */
function huntable() {
  const p = THREAT.player;
  if (!p || p.broken || p.limp > 0 || p.caught) return null;
  if (PLAYER.kind === 'wolf') return null; // (the wolf: too big for it; it leaves it be)
  if (p.ground?.isMoon || radius(p.pos) > PLANET.radius + 110) return null;
  if (radius(p.pos) - PLANET.radius > SAFE_ALT && inMoonBeam(p.pos) > 0.5) return null;
  return p;
}
const middleOf = (p, out) => out.copy(p.pos).addScaledVector(upAt(p.pos, t.c), BIRD_MIDDLE);

function place(p) {
  // Its first circle: a quarter of the way round the planet from the bird (or right over it, ?hawk=near).
  const near = typeof location !== 'undefined' && new URLSearchParams(location.search).get('hawk') === 'near';
  const pd = upAt(p.pos, V());
  const side = V().set(0.3, 1, 0.2).cross(pd).normalize();
  H.centre.copy(pd);
  if (!near) H.centre.applyAxisAngle(side, 1.5);
  H.pos.copy(H.centre).multiplyScalar(PLANET.radius + PROWL_ALT + (near ? 10 : 0)).add(PLANET.center).addScaledVector(side, CIRCLE_R);
  H.dir.crossVectors(H.centre, side).normalize();
  H.vel.copy(H.dir).multiplyScalar(PROWL_SPEED);
  H.way = -1; // (the way round it's already going)
  if (near) H.cool = 2;
  H.placed = true;
}

/* ---------- The shore ---------- */
const sh = { d: V(), e1: V(), e2: V(), b: V(), p: V(), w: V() };
const landAt = (d) => PLANET.height(d) > SEA + 0.3;
/** The point on the ground (or the sea) under a unit direction. */
const groundAt = (d, out) => out.copy(d).multiplyScalar(groundR(d)).add(PLANET.center);
/** A unit direction s metres from d0 along bearing (a unit tangent at d0). */
const along = (d0, bearing, s, out) => out.copy(d0).multiplyScalar(Math.cos(s / PLANET.radius)).addScaledVector(bearing, Math.sin(s / PLANET.radius)).normalize();
/** Somewhere it can walk to: dry land, no tree trunk or big rock in the way. */
function walkable(d) {
  if (!landAt(d)) return false;
  groundAt(d, sh.p);
  for (const o of obstacles()) {
    const reach = o.r + (o.rock ? ROCK_CLEAR : WALK_CLEAR);
    if (Math.abs(o.p.x - sh.p.x) > reach || Math.abs(o.p.y - sh.p.y) > reach) continue;
    if (o.p.distanceTo(sh.p) < reach) return false;
  }
  return true;
}
function clearSpot(d, treeClear = SHORE_CLEAR) {
  if (!landAt(d) || canopyMask(d) > 0.05) return false;
  const h = PLANET.height(d);
  for (let i = 0; i < 4; i++) {
    sh.w.crossVectors(d, i < 2 ? sh.e1 : sh.e2).normalize();
    if (i % 2) sh.w.negate();
    if (Math.abs(PLANET.height(along(d, sh.w, 4, sh.b)) - h) > SHORE_FLAT) return false;
  }
  groundAt(d, sh.p);
  for (const o of obstacles()) {
    const reach = o.r + (o.rock ? ROCK_CLEAR : treeClear);
    if (Math.abs(o.p.x - sh.p.x) > reach || Math.abs(o.p.y - sh.p.y) > reach) continue;
    if (o.p.distanceTo(sh.p) < reach) return false;
  }
  return true;
}
/** Spots SHORE_IN inland of the water round the bird, nearest first (null if none in reach). */
function findShore(birdPos) {
  if (!SHORE_LANDING) return null;
  const d0 = upAt(birdPos, V());
  sh.e1.set(0.3, 1, 0.2).cross(d0).normalize();
  sh.e2.crossVectors(d0, sh.e1);
  const spots = [];
  for (let k = 0; k < SHORE_BEARINGS; k++) {
    const a = (k / SHORE_BEARINGS) * Math.PI * 2;
    const bearing = V().copy(sh.e1).multiplyScalar(Math.cos(a)).addScaledVector(sh.e2, Math.sin(a));
    let edge = -1;
    for (let s = 2; s <= SHORE_SEARCH; s += 2) if (landAt(along(d0, bearing, s, sh.d))) { edge = s; break; }
    if (edge < 0) continue;
    let ok = true;
    for (let s = edge; s <= edge + SHORE_IN && ok; s += 2) ok = landAt(along(d0, bearing, s, sh.d));
    const d = along(d0, bearing, edge + SHORE_IN, V());
    if (ok && clearSpot(d)) spots.push({ dir: d, k, from: edge });
  }
  if (!spots.length) return null;
  spots.sort((a, b) => a.from - b.from);
  return { spots, spot: spots[0], walkTo: null, perchT: 0, idleT: 0 };
}
/** The swoop's path, m metres short of the aim (past it: negative), the way F: where the talons go. */
function runAt(aim, F, m, out) {
  const ra = radius(aim);
  upAt(aim, ru.u);
  ru.ax.crossVectors(ru.u, F).normalize();
  return out.copy(ru.u).applyAxisAngle(ru.ax, -m / ra).multiplyScalar(ra + (m > 0 ? RUN_HIGH * (m / H.run.from) ** 2 + 1.5 * THREE.MathUtils.smoothstep(m, 4, 14) /* (its belly clear of the ground as it levels out) */ : -H.run.out * m)).add(PLANET.center);
}
const ru = { u: V(), ax: V(), a: V(), b: V(), d: V() };
/** A way to swoop at a bird on the ground (into H.run.F): clear of the ground, rocks and trees, in and out. */
function planRun(aim) {
  const u = upAt(aim, V());
  const e1 = flatten(V().set(0.3, 1, 0.2), u).normalize(), e2 = V().crossVectors(u, e1);
  const here = flatten(V().copy(aim).sub(H.pos), u).normalize();
  const near = obstacles().filter((o) => o.p.distanceTo(aim) < 50);
  const F = V();
  let least = Infinity, from = 60, out = 0.3;
  for (const RUN_IN of RUN_INS) for (const up of RUN_OUTS) for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    H.run.from = RUN_IN;
    H.run.out = up;
    F.copy(e1).multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a));
    const cost = F.angleTo(here) + H.r() * 1.2 + (60 - RUN_IN) / 8 + up * 4;
    if (cost >= least) continue;
    let ok = true;
    runAt(aim, F, RUN_IN, ru.a);
    for (let m = RUN_IN - 5; m >= -30 && ok; m -= 5) {
      runAt(aim, F, m, ru.b);
      const over = radius(ru.b) - groundR(upAt(ru.b, ru.d));
      ok = over > (Math.abs(m) > 10 ? 0.9 : 0.1) && !crownBetween(ru.a, ru.b, RUN_WING);
      if (ok && m < 40) for (const o of near) {
        ru.d.copy(o.p).sub(ru.b);
        if (over < (o.rock ? o.r * 2 + 1 : 14) && flatten(ru.d, u).length() < o.r + (o.rock ? 1.5 : RUN_WING)) { ok = false; break; }
      }
      ru.a.copy(ru.b);
    }
    if (ok) { least = cost; H.run.F.copy(F); from = RUN_IN; out = up; }
  }
  H.run.from = from;
  H.run.out = out;
  return least < Infinity;
}
/** Which way to glide in to its spot: clear of trees and hills, and the least out of its way. */
function glideIn(S) {
  const su = S.spot.dir.clone();
  const at = V().copy(su).multiplyScalar(groundR(su) - H.standOff).add(PLANET.center);
  const here = flatten(V().copy(at).sub(H.pos), su).normalize();
  const e1 = flatten(V().set(0.3, 1, 0.2), su).normalize(), e2 = V().crossVectors(su, e1);
  const low = V(), high = V();
  let best = null, least = Infinity;
  for (const slope of GLIDE_SLOPES) for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const F = V().copy(e1).multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a));
    low.copy(at).addScaledVector(F, -5).addScaledVector(su, 3);
    high.copy(at).addScaledVector(F, -GLIDE_IN).addScaledVector(su, slope * GLIDE_IN);
    const clear = !crownBetween(low, high, 5) && clearOfGround(low, high);
    const cost = F.angleTo(here) + slope * 4 + (clear ? 0 : 20 - slope * 8); // (none clear: the steepest)
    if (cost < least) { least = cost; best = { at, su, F, slope, clear }; }
  }
  S.in = best;
}
/** Somewhere along the shore to walk to: another spot within WALK_REACH, the way clear of water. */
function nextWalk() {
  const S = H.shore;
  const here = S.spot.dir;
  const options = S.spots.filter((o) => o !== S.spot && o.dir.angleTo(here) * PLANET.radius < WALK_REACH && o.dir.angleTo(here) * PLANET.radius > 6);
  for (let n = options.length; n > 0; n--) {
    const o = options.splice(Math.floor(H.r() * n), 1)[0];
    let ok = true;
    for (let f = 0.1; f < 1 && ok; f += 0.1) ok = landAt(sh.d.copy(here).lerp(o.dir, f).normalize());
    if (ok) return o;
  }
  // Otherwise a stroll along the shore: 8–20 m to one side or the other (across the way to the water).
  const toWater = flatten(V().copy(H.seen).sub(groundAt(here, V())), here).normalize();
  const sideways = V().crossVectors(here, toWater).normalize();
  // (Mostly along the shore, sometimes a little up or down it; shorter strolls if longer ones are blocked.)
  for (let n = 0; n < 16; n++) {
    const dist = (n < 8 ? 10 + H.r() * 15 : 4 + H.r() * 8);
    const way = V().copy(sideways).multiplyScalar(H.r() < 0.5 ? 1 : -1).addScaledVector(toWater, (H.r() - 0.5) * 0.6).normalize();
    const d = along(here, way, dist, V());
    let ok = walkable(d);
    for (let f = 0.1; f < 1 && ok; f += 0.1) ok = landAt(sh.d.copy(here).lerp(d, f).normalize());
    if (ok) return { dir: d, k: -1, from: 0 };
  }
  return null;
}
/** The bird is under tree cover (see COVER_CANOPY). */
function underCover(q) {
  const d = upAt(q.pos, sh.w);
  const h = radius(q.pos) - groundR(d);
  if (crownBetween(q.pos, sh.e1.copy(q.pos).addScaledVector(d, COVER_SKY))) return true;
  if (h >= COVER_HIGH) return false;
  let n = 0;
  for (const o of obstacles()) {
    if (o.rock) continue;
    const reach = o.r + COVER_REACH;
    if (Math.abs(o.p.x - q.pos.x) > reach || Math.abs(o.p.y - q.pos.y) > reach || Math.abs(o.p.z - q.pos.z) > reach + COVER_HIGH) continue;
    if (flatten(sh.b.copy(o.p).sub(q.pos), d).length() < reach && ++n >= COVER_TRUNKS) return true;
  }
  return false;
}
/** The bird is in the water (afloat, wading deep or under). */
const inWater = (q) => !!q && (q.under || (!!q.ground && PLANET.height(upAt(q.pos, sh.w)) < SEA - 0.5));
function takeOff(after, cool) {
  H.after = after;
  setMode('takeoff', cool);
  H.speed = 0;
}

/** What it saw of the bird over the last half second (its middle and velocity), newest last. */
const SAW = { n: 0, at: 0, clock: 0, s: Array.from({ length: 64 }, () => ({ t: 0, p: V(), v: V() })) };
function saw(p, v, dt) {
  const last = SAW.n ? SAW.s[(SAW.at + 63) % 64] : null;
  if (last && last.p.distanceTo(p) > 15) SAW.n = 0; // (respawned)
  SAW.clock += dt;
  const e = SAW.s[SAW.at];
  e.t = SAW.clock; e.p.copy(p); e.v.copy(v);
  SAW.at = (SAW.at + 1) % 64;
  SAW.n = Math.min(64, SAW.n + 1);
}
/** Where it believes the bird is (hu.pos) and how it's going (hu.vel): as it was `delay` s ago, carried on from there. */
function believe(delay, guess, inSight) {
  if (!inSight || !SAW.n) { hu.pos.copy(guess); hu.vel.copy(H.seenVel); return; }
  let e = null;
  for (let i = 1; i <= SAW.n; i++) {
    e = SAW.s[(SAW.at + 64 - i) % 64];
    if (SAW.clock - e.t >= delay) break;
  }
  hu.vel.copy(e.v);
  hu.pos.copy(e.p).addScaledVector(e.v, SAW.clock - e.t);
}
/** The bird's line as it believes it (unit, along the ground). */
function lineOf(bu) {
  flatten(hu.ax.copy(hu.vel), bu);
  if (hu.ax.lengthSq() < 9) hu.ax.copy(H.seenAxis);
  return flatten(hu.ax, bu).normalize();
}
/** The bird is nose-diving, its wings folded. */
const diving = (q) => !!q && !q.ground && !q.under && (q.diveMix || 0) > 0.5;
const NO_AVOID = new Set(['shore', 'perch', 'takeoff', 'wait']);
/** The bird is in among the trees: over it, hovering first if it's well placed to. */
function waitOver(up) {
  if (H.coverT <= 0.5) H.coverLimit = COVER_BORED[0] + H.r() * (COVER_BORED[1] - COVER_BORED[0]);
  const over = radius(H.pos) - radius(H.seen);
  const across = flatten(t.gap.copy(H.seen).sub(H.pos), up).length();
  setMode('wait');
  H.low = true;
  H.hoverFor = over > 6 && across < HOVER_FROM ? HOVER_TIME[0] + H.r() * (HOVER_TIME[1] - HOVER_TIME[0]) : 0;
}
/** Wingbeats as the work asks for them: none to speak of (0), in bursts between glides, steady (1). */
function beats(work, dt) {
  H.beatT -= dt;
  if (work > 0.8) { H.beating = true; H.beatT = 0.6; }
  else if (H.beatT <= 0) {
    H.beating = !H.beating && work > 0.15;
    H.beatT = H.beating ? 0.9 + H.r() * 0.8 : THREE.MathUtils.lerp(7, 1.2, work) * (0.7 + 0.6 * H.r());
  }
  return H.beating;
}
/** The sun stands over the bird's line (as it believes it: hu), high enough to come out of. */
function sunOnLine(bu, ax, most) {
  return bu.dot(SUN_DIR) > SUN_HIGH && Math.abs(SUN_DIR.dot(hu.w2.crossVectors(bu, ax).normalize())) < most;
}
/** A cloud the bird is coming up to, to wait in (a puff), or null. */
function cloudAhead(bu, ax) {
  const F = CLOUD_FIELD;
  if (!F.puffs) return null;
  let best = null, score = -Infinity;
  for (const c of F.puffs) {
    if (c.size < CLOUD_SIZE) continue;
    const d = hu.w.copy(c.pos).applyQuaternion(F.turn).sub(hu.pos);
    const on = d.dot(ax), over = d.dot(bu);
    if (on < CLOUD_AHEAD[0] || on > CLOUD_AHEAD[1] || over < CLOUD_OVER[0] || over > CLOUD_OVER[1]) continue;
    const wide = Math.abs(d.dot(hu.w2.crossVectors(bu, ax).normalize()));
    if (wide > CLOUD_WIDE) continue;
    const k = c.size - 0.06 * on - 0.3 * wide;
    if (k > score) { score = k; best = c; }
  }
  return best;
}
/** Which way to come at the bird: by what has worked, and what the sun and the clouds offer. */
function chooseApproach() {
  const bu = upAt(hu.pos, t.bu), ax = lineOf(bu);
  H.cloud = cloudAhead(bu, ax);
  const w = { ...H.liking };
  w.sun *= sunOnLine(bu, ax, LINE_IN * 0.85) ? SUN_LIKING : 0;
  w.cloud *= H.cloud ? CLOUD_LIKING : 0;
  let pick = H.r() * Object.values(w).reduce((x, y) => x + y, 0);
  for (const k in w) if (w[k] > 0) { H.approach = k; if ((pick -= w[k]) <= 0) break; }
  H.planT = 0;
}
/** The attack missed: it remembers what didn't work, and which way the bird went. */
/** Out of an attack, low down: straight into the climb, wings beating. */
function pullUp(cool) {
  H.skim = 1;
  setMode('leave', cool);
  H.timer = RUN_ON;
}
function missed() {
  H.misses++;
  for (const k in H.liking) H.liking[k] = Math.min(1, H.liking[k] + 0.2);
  H.liking[H.approach] *= 0.3;
  if (THREAT.player) {
    const u = upAt(H.pos, hu.w2);
    const side = hu.w.crossVectors(H.line0, THREAT.player.vel).dot(u) / Math.max(1, H.line0.length() * THREAT.player.vel.length());
    H.dodge = THREE.MathUtils.clamp(H.dodge * 0.5 + THREE.MathUtils.clamp(side * 1.5, -0.5, 0.5), -1, 1);
  }
  setMode('leave', COOL_MISS);
}

/** Struck by the bird: how hard (0–1), on which side (1 its left wing, -1 its right, 0 its body). */
function struck(power, side) {
  const R = H.reel;
  R.power = power;
  R.side = side || (H.r() < 0.5 ? -0.3 : 0.3);
  R.body = !side;
  R.right = -1;
  R.tipV += R.side * 5 * power;
  if (power >= DIVEBOMB) { H.blows = H.blowT > BLOWS_IN ? 1 : H.blows + 1; H.blowT = 0; }
  setMode('reel');
  hawkCall(H.pos, H.cam, H.camRight);
}
/** Falling off balance, then righting itself. (It moves by its own velocity here, not along its nose.) */
function reel(dt, up, r) {
  const R = H.reel;
  const side = Math.sign(R.side);
  const flat = flatten(t.c.copy(H.dir), up);
  if (flat.lengthSq() < 1e-4) flat.crossVectors(H.lastX, up);
  flat.normalize();
  turnToward(H.dir, flat, 2.5 * dt);
  H.flapping = true;
  const down = -H.vel.dot(up);
  if (R.right < 0) {
    H.vel.addScaledVector(up, -FALL_PULL * dt).multiplyScalar(Math.exp(-0.2 * dt));
    H.vel.addScaledVector(t.a.crossVectors(up, H.dir).normalize(), R.side * R.power * FALL_SLIP * dt);
    H.dir.applyAxisAngle(up, R.side * R.power * FALL_SPIN * dt);
    const ground = groundR(up);
    const room = r - ground - (ground > PLANET.radius + SEA + 0.1 ? TREES_HIGH : 5);
    if (H.timer > THREE.MathUtils.lerp(FALL_TIME[0], FALL_TIME[1], R.power) || room < (down > 0 ? (down * down) / (2 * RIGHT_PULL) : 0) + 4) R.right = 0;
  } else {
    R.right += dt;
    const go = t.a.copy(H.dir).multiplyScalar(PROWL_SPEED).addScaledVector(up, 2).sub(H.vel);
    const need = go.length();
    H.vel.addScaledVector(go, Math.min(1, (RIGHT_PULL * dt) / Math.max(need, 1e-3)));
    if ((R.right > 1.3 && H.vel.angleTo(H.dir) < 0.2) || R.right > 4) {
      H.speed = H.vel.length();
      H.dir.copy(H.vel).normalize();
      if (H.blows >= BLOWS) {
        H.blows = 0;
        H.misses = 0;
        H.aware = false;
        H.tired = DRIVEN_OFF;
        return setMode('prowl', DRIVEN_OFF);
      }
      if (R.power >= DIVEBOMB) return setMode('leave', COOL_MISS);
      return setMode(H.aware ? 'stalk' : 'prowl');
    }
  }
  H.speed = H.vel.length();
  H.pos.addScaledVector(H.vel, dt);
  keepAbove(up);
}
/** How far over it is, and how crumpled its wings are: springing back, past level and back again. */
function balance(dt) {
  const R = H.reel;
  const falling = H.mode === 'reel' && R.right < 0;
  const n = Math.max(1, Math.ceil(dt * 60)), h = dt / n;
  for (let i = 0; i < n; i++) {
    const goal = falling ? R.side * R.power * (FALL_TIP + 0.25 * Math.sin(H.timer * 9)) : 0;
    R.tipV += ((goal - R.tip) * (falling ? 14 : 18) - R.tipV * (falling ? 4.5 : 3.2)) * h;
    R.tip += R.tipV * h;
  }
  const nose = falling ? R.power * (R.body ? 1 : 0.5) : H.mode === 'reel' ? -0.3 * R.power : 0;
  R.nose += (nose - R.nose) * (1 - Math.exp(-(falling ? 6 : 2.5) * dt));
  for (let k = 0; k < 2; k++) {
    const mine = R.body ? 0.45 : Math.sign(R.side) === (k ? -1 : 1) ? 0.85 : 0;
    const goal = falling ? mine * Math.min(1, R.power * 1.2) : 0;
    H.crumple[k] += (goal - H.crumple[k]) * (1 - Math.exp(-(falling ? 14 : 4) * dt));
  }
}

const hb = { inv: new THREE.Matrix4(), was: new THREE.Matrix4(), hasWas: false, birdWas: V(), a: V(), b: V(), p: V(), n: V(), best: V(), v: V(), at: V(), pts: Array.from({ length: 10 }, V) };
/** Squared distance from p to the line a–b; the way out from it in n. */
function offLine(p, a, b, n) {
  n.subVectors(b, a);
  const k = THREE.MathUtils.clamp(hb.v.subVectors(p, a).dot(n) / Math.max(n.lengthSq(), 1e-6), 0, 1);
  n.multiplyScalar(k).add(a).sub(p).negate();
  return n.lengthSq();
}
/** Has the bird flown into it since the last frame? (Its own body and wings, where its bones are now.) */
function divebombed(g, inst, dt) {
  const P = THREAT.player;
  H.hitCool -= dt;
  H.blowT += dt;
  hb.inv.copy(g.matrixWorld).invert();
  const now = P ? middleOf(P, hb.at) : null;
  const swept = hb.hasWas && now && hb.birdWas.distanceTo(now) < 12;
  if (swept && H.hitCool <= 0 && H.mode !== 'carry' && !P.broken && !(P.limp > 0) && !P.caught && !P.ground && !P.under
    && (diving(P) || (H.mode !== 'strike' && H.mode !== 'stoop' && H.mode !== 'swoop' && !(H.mode === 'leave' && H.timer < 1.5))) // (sweeping past the bird isn't the bird's blow)
     && now.distanceTo(H.pos) < 24) {
    // Everything in the hawk's own frame: the wings, each from the shoulder to the tip along the middle of its breadth.
    const at = (i, name, other) => {
      inst.hitBones[name].getWorldPosition(hb.pts[i]);
      if (other) hb.pts[i].lerp(inst.hitBones[other].getWorldPosition(hb.v), 0.5);
      return hb.pts[i].applyMatrix4(hb.inv);
    };
    ['l', 'r'].forEach((c, k) => { at(k * 4, c + '_Humerus', c + '_SF2-nub'); at(k * 4 + 1, c + '_Ulna', c + '_SF3-nub'); at(k * 4 + 2, c + '_Aula-nub', c + '_PF2-nub'); at(k * 4 + 3, c + '_Pollex-nub', c + '_PF2-nub'); });
    at(8, 'Tail-nub'); at(9, 'Beak-nub');
    hb.a.copy(hb.birdWas).applyMatrix4(hb.was);
    hb.b.copy(now).applyMatrix4(hb.inv);
    const steps = Math.max(1, Math.ceil(hb.a.distanceTo(hb.b) / 0.4));
    let side = null;
    for (let i = 0; i <= steps && side === null; i++) {
      hb.p.lerpVectors(hb.a, hb.b, i / steps);
      if (offLine(hb.p, hb.pts[8], hb.pts[9], hb.n) < HIT_BODY * HIT_BODY) { side = 0; hb.best.copy(hb.n); break; }
      for (let j = 0; j < 7 && side === null; j++) {
        if (j === 3) continue;
        // (Thin through, wide across: measured with its height stretched.)
        const A = t.x.copy(hb.pts[j]), B = t.y.copy(hb.pts[j + 1]), C = t.a.copy(hb.p);
        const mid = (A.y + B.y) / 2;
        A.y = (A.y - mid) * HIT_FLAT; B.y = (B.y - mid) * HIT_FLAT; C.y = (C.y - mid) * HIT_FLAT;
        if (offLine(C, A, B, hb.n) < HIT_WIDE * HIT_WIDE) { side = Math.abs(hb.p.x) < 1.6 * SIZE ? 0 : hb.p.x > 0 ? 1 : -1; // (between the shoulders: its back)
          hb.best.set(0, hb.a.y >= mid ? 1 : -1, 0); }
      }
    }
    if (side !== null) {
      const n = hb.best.normalize().transformDirection(g.matrixWorld); // away from the hawk
      const rel = hb.v.copy(P.vel).sub(H.vel);
      const closing = rel.length();
      const into = Math.min(0, rel.dot(n));
      const hard = THREE.MathUtils.smoothstep(closing, 6, 28);
      const power = diving(P) ? DIVEBOMB + (1 - DIVEBOMB) * hard : 0.1 + 0.35 * hard;
      const up = upAt(now, t.c4);
      emitImpact(closing, now, n, H.vel, { light: 4, full: 26 });
      // Shoved by the blow (far more than a bird this size could), and the bird bounces off.
      H.vel.addScaledVector(rel, 0.25 * power).addScaledVector(n, into * 0.2 * power);
      P.vel.addScaledVector(n, -1.6 * into).multiplyScalar(0.75).addScaledVector(up, 3 + 4 * power);
      P.knocked = 0.5;
      P.diveMix = 0;
      H.hitCool = HIT_AGAIN;
      H.struckLog = { side, power, closing }; // (for tests)
      if (H.mode === 'perch' || H.mode === 'takeoff' || H.mode === 'shore') { if (H.mode === 'perch') takeOff('prowl', COOL_MISS); }
      else struck(power, side);
    }
  }
  if (now) hb.birdWas.copy(now);
  hb.was.copy(hb.inv);
  hb.hasWas = !!now;
}

function setMode(m, cool) {
  if (m === 'stalk') {
    const first = !HUNTING.has(H.mode) && H.mode !== 'leave';
    H.stalkFor = THREE.MathUtils.lerp(STALK_MIN, STALK_MAX, H.pressure) + H.r() * 4;
    if (first && !H.misses) H.stalkFor = Math.max(H.stalkFor, STALK_FIRST + H.r() * 3);
    H.ring = STALK_R[0] + H.r() * (STALK_R[1] - STALK_R[0]);
    H.way = H.r() < 0.5 ? -1 : 1;
    H.sunward = H.r() < 0.6;
    H.patient = H.r() < 0.7; // (it will wait for the sun to be right)
    H.stalkC.copy(H.seen);
    H.stalkV.copy(H.seenVel);
  } else if (m === 'prowl') {
    // Gliding off the way it's going, till it finds rising air.
    H.soar = 'glide';
    H.soarT = 0;
    H.wander = (H.wander ?? V()).copy(H.dir);
  } else if (m === 'position') {
    chooseApproach();
  } else if (m === 'line') {
    H.run.lined = false;
  } else if (m === 'swoop') {
    H.strikeP = 0;
    H.hit = null;
    H.closest = Infinity;
    H.line0.copy(H.seenVel);
    H.pressure = Math.min(1, H.pressure + 0.3);
    hawkCall(H.pos, H.cam, H.camRight);
  } else if (m === 'stoop') {
    H.line0.copy(H.seenVel);
    H.pressure = Math.min(1, H.pressure + 0.3);
    hawkCall(H.pos, H.cam, H.camRight);
  } else if (m === 'strike') {
    H.strikeP = 0;
    H.hit = null;
    H.closest = Infinity;
  } else if (m === 'leave') H.way = H.r() < 0.5 ? -1 : 1;
  H.mode = m;
  H.timer = 0;
  if (cool != null) H.cool = cool;
}

/** One fixed step of the hawk's flight. */
function step(dt) {
  const up = upAt(H.pos, t.up);
  const r = radius(H.pos);
  // What it knows. Once it has spotted the bird, wherever it can see it (nothing of the planet in
  // the way, not under the water) it knows where it is and which way it is going; out of sight, it
  // remembers where it was and guesses where it has got to, for a while.
  const q = huntable();
  // The bird gone up to a moon (on it, or in its beam): off to circle under that moon and wait.
  const P = THREAT.player;
  const atMoon = !!P && !P.broken && !(P.limp > 0) && !P.caught
    && (!!P.ground?.isMoon || (radius(P.pos) - PLANET.radius > SAFE_ALT && inMoonBeam(P.pos) > 0.5));
  let moonBound = H.mode === 'moon' || (H.mode === 'takeoff' && H.after === 'moon');
  if (atMoon && H.aware && !moonBound && MOON_FROM.has(H.mode) && !(H.mode === 'strike' && H.hit)) {
    H.moon = nearestMoon(P.pos);
    H.moonT = 0;
    H.moonLimit = MOON_WAIT_MIN + H.r() * (MOON_WAIT_MAX - MOON_WAIT_MIN);
    if (H.mode === 'perch') takeOff('moon');
    else setMode('moon');
    moonBound = true;
  }
  if (moonBound) H.unseen = 0; // (it knows where the bird went)
  else if (!q) H.aware = false;
  // (The clouds are checked ten times a second: there are thousands of puffs, and they move slowly.)
  if (q) middleOf(q, t.pm2);
  H.cloudAge = (H.cloudAge ?? 1) + dt;
  if (q && H.aware && H.cloudAge >= 0.1) { H.cloudAge = 0; H.clouded = H.pos.distanceTo(t.pm2) > CLOUD_CLOSE && cloudDepth(H.pos, t.pm2) >= CLOUD_BLIND; }
  const inSight = !!q && !q.under && !(H.aware && H.clouded) && clearOfGround(H.pos, t.pm2);
  if (H.aware) {
    if (inSight) {
      H.seen.copy(t.pm2);
      H.seenVel.copy(q.vel);
      // Its line, steadied (a bird hovering, or jinking, doesn't throw it from moment to moment).
      // (Head on or from behind are both along it: a reversed line counts as the same.)
      axisOf(q, t.ax);
      if (t.ax.dot(H.seenAxis) < 0) t.ax.negate();
      H.seenAxis.lerp(t.ax, 1 - Math.exp(-3 * dt)).normalize();
      H.unseen = 0;
    }
    else if ((H.unseen += dt) > MEMORY) H.aware = false;
  }
  // Up over KNOWN_ALT the bird is known to it wherever it is (over the planet's curve, in cloud, cooling
  // off or not): it goes after it. (To strike it still has to see it.)
  if (q && !q.under && !(H.tired > 0) && radius(q.pos) - PLANET.radius - Math.max(SEA, PLANET.height(upAt(q.pos, t.bu))) > KNOWN_ALT) {
    if (!H.aware) { axisOf(q, H.seenAxis); H.cool = 0; }
    H.aware = true;
    H.unseen = 0;
    H.seen.copy(t.pm2);
    H.seenVel.copy(q.vel);
    axisOf(q, t.ax);
    if (t.ax.dot(H.seenAxis) < 0) t.ax.negate();
    H.seenAxis.lerp(t.ax, 1 - Math.exp(-3 * dt)).normalize();
  }
  // On the shore it watches the water: as long as the bird is in it (even under), it knows where.
  if (q && (H.mode === 'shore' || H.mode === 'perch') && inWater(q)) {
    H.aware = true;
    H.unseen = 0;
    H.seen.copy(t.pm2);
    H.seenVel.copy(q.vel);
  }
  const p = H.aware && inSight ? q : null; // the bird, in sight now
  const guess = t.guess.copy(H.seen).addScaledVector(H.seenVel, Math.min(H.unseen, GUESS_AHEAD));
  const talon = t.a.copy(H.pos).add(H.talonOff);
  if (p) saw(t.pm2, q.vel, dt);
  H.tired = Math.max(0, H.tired - dt);
  if (H.mode !== 'swoop') H.skim = Math.max(0, H.skim - dt / 0.8);
  H.pressure = THREE.MathUtils.clamp(H.pressure + (p && HUNTING.has(H.mode) && talon.distanceTo(t.pm2) < 30 ? 0.04 : -0.025) * dt, 0, 1);
  H.timer += dt;
  H.cool = Math.max(0, H.cool - dt);
  H.flapping = false;
  let turnRate = 0.9;
  const want = t.b; // the way it wants to go (unit)
  // A bird in the water is left alone: the attack is broken off, and it waits high up, circling. One on
  // land it swoops on (see RUN_INS), unless it's among trees.
  const landed = !!q && (!!q.ground || q.under);
  const wet = inWater(q);
  // (Out of the water a while and back in: a first bluff again.)
  if (wet) {
    if (H.mock.dryT > 4) { H.mock.wetT = 0; H.mock.turns = 0; H.mock.next = 0; }
    H.mock.dryT = 0;
    H.mock.wetT += dt;
  } else H.mock.dryT += dt;
  // Where its talons are to go: to the bird; in a bluff, over it (over the water, if it's under).
  if (q) {
    H.run.goal.copy(t.pm2);
    if (H.run.mock) {
      const gu = upAt(t.pm2, t.bu);
      H.run.goal.copy(gu).multiplyScalar(Math.max(radius(t.pm2), PLANET.radius + SEA + BIRD_MIDDLE) + MOCK_OVER).add(PLANET.center);
    }
  }
  H.coverAge += dt;
  if (H.coverAge >= COVER_LOOK) {
    H.openT = !!q && !q.under && underCover(q) ? 0 : H.openT + H.coverAge;
    H.inT = H.openT === 0 ? H.inT + H.coverAge : H.openT < COVER_OUT ? H.inT : 0;
    H.covered = !!q && !q.under && H.openT < COVER_OUT && (landed || H.inT >= COVER_IN); // (landed there, it's hiding at once)
    H.coverAge = 0;
  }
  // The time it has spent over a bird in cover (forgotten slowly while it's out).
  if (H.mode === 'wait' && H.low) H.coverT += dt;
  else H.coverT = Math.max(0, H.coverT - 0.4 * dt);
  // Trees: between it and the bird, and on its own way ahead.
  H.treeAge += dt;
  if (H.treeAge >= TREE_LOOK) {
    H.treeAge = 0;
    H.blocked = !!q && H.aware && HUNTING.has(H.mode) && crownBetween(H.pos, t.pm2, PATH_CLEAR);
    H.crownAhead = !NO_AVOID.has(H.mode) && r < PLANET.radius + 60 && crownBetween(H.pos, H.way2.copy(H.pos).addScaledVector(H.dir, Math.max(10, H.speed * AVOID_AHEAD)), PATH_CLEAR);
  }
  // Its attack stopped by the trees: it pulls out, up and over.
  if (H.blocked && (H.mode === 'stoop' || (H.mode === 'strike' && !H.hit))) {
    H.blocked = false;
    H.crownAhead = true;
    setMode('leave', 0);
  }
  // A diving bird can't be caught (user): it shoots past.
  else if (diving(q) && ((H.mode === 'stoop' && H.timer > TELL_TIME) || (H.mode === 'strike' && !H.hit))) missed();
  // Under tree cover: never at it, whatever it is doing; circling over it, waiting.
  if (H.aware && H.covered && !wet && ((HUNTING.has(H.mode) && !(H.mode === 'strike' && H.hit)) || H.mode === 'shore' || (H.mode === 'wait' && !H.low))) {
    if (H.mode === 'swoop') pullUp(0); // (already low: up and off first)
    else waitOver(up);
  }
  else if (H.aware && landed && !wet && (H.mode === 'position' || H.mode === 'stoop' || (H.mode === 'strike' && !H.hit))) {
    // It has come down on land: out of the dive, and round for a swoop.
    if (H.mode === 'position') setMode('stalk');
    else pullUp(0);
  }
  else if (H.aware && wet && H.mode === 'swoop' && !H.run.mock) pullUp(0);
  else if (H.aware && wet && HUNTING.has(H.mode) && !((H.mode === 'line' || H.mode === 'swoop') && H.run.mock) && !(H.mode === 'strike' && H.hit)) {
    H.shore = wet ? findShore(q.pos) : null;
    H.low = false;
    H.hoverFor = 0;
    setMode(H.shore ? 'shore' : 'wait');
  }

  if (H.mode === 'reel') return reel(dt, up, r);
  if (H.mode === 'prowl') {
    // Soaring (see SOAR_R): H.centre is the rising air it circles in, H.wander the way it glides.
    H.wander ??= new THREE.Vector3().crossVectors(H.centre, t.c.set(0.2, 1, 0.1)).normalize();
    const over = r - PLANET.radius - PROWL_ALT;
    let climb;
    H.soarT += dt;
    if (H.soar === 'glide') {
      want.copy(flatten(H.wander, up).normalize());
      climb = over < -SOAR_DOWN - 4 ? 4 : -GLIDE_SINK;
      if (over < -SOAR_DOWN || H.soarT > 22) {
        // Into rising air: round it, to one side of its way.
        H.soar = 'rise';
        H.soarT = 0;
        H.way = H.r() < 0.5 ? -1 : 1;
        H.centre.copy(upAt(t.c.copy(H.pos).addScaledVector(t.c2.crossVectors(up, want), -SOAR_R * H.way), t.c3));
      }
    } else {
      const C = t.c.copy(H.centre).multiplyScalar(r).add(PLANET.center).sub(H.pos);
      flatten(C, up);
      const d = C.length();
      C.divideScalar(Math.max(d, 1e-3));
      want.crossVectors(up, C).multiplyScalar(H.way).addScaledVector(C, THREE.MathUtils.clamp((d - SOAR_R) / SOAR_R, -1, 1) * 1.2).normalize();
      climb = over < -SOAR_DOWN - 4 ? 4 : SOAR_RISE;
      if (over > SOAR_UP && H.soarT > 8) {
        H.soar = 'glide';
        H.soarT = 0;
        H.wander.copy(flatten(t.c.copy(H.dir), up)).normalize().applyAxisAngle(up, (H.r() - 0.5) * 1.5);
      }
    }
    want.multiplyScalar(PROWL_SPEED).addScaledVector(up, climb).normalize();
    H.flapping = beats(climb > 2 ? 0.9 : H.soar === 'glide' ? 0.2 : 0, dt);
    H.speed += (PROWL_SPEED - H.speed) * (1 - Math.exp(-1.5 * dt));
    // Spotted: a bird in flight, or near enough on open land.
    if (H.aware) setMode('stalk');
    else if (q && H.cool <= 0 && !wet && !q.under && !(q.ground && (H.covered || middleOf(q, t.pm).distanceTo(H.pos) > LAND_SEEN)) && sees(middleOf(q, t.pm), up)) {
      H.aware = true;
      H.clouded = false;
      H.seen.copy(t.pm);
      H.seenVel.copy(q.vel);
      axisOf(q, H.seenAxis);
      H.unseen = 0;
      H.misses = 0;
      setMode('stalk');
    }
  } else if (H.mode === 'stalk') {
    // Circling round where the bird roughly is, the circle drifting after it.
    if (!H.aware) return setMode('prowl', 3);
    believe(REACT, guess, !!p);
    const ease = 1 - Math.exp(-dt / STALK_LAG);
    H.stalkV.lerp(hu.vel, ease);
    H.stalkC.addScaledVector(H.stalkV, dt).lerp(hu.pos, ease);
    const cu = upAt(H.stalkC, t.bu);
    const mid = t.setup.copy(H.stalkC);
    // (Sometimes toward the sun from the bird, so it crosses in front of it.)
    if (H.sunward && cu.dot(SUN_DIR) > 0.1) mid.addScaledVector(flatten(hu.w.copy(SUN_DIR), cu).normalize(), 22);
    const C = flatten(t.c.copy(mid).sub(H.pos), up);
    const d = C.length();
    C.divideScalar(Math.max(d, 1e-3));
    const far = THREE.MathUtils.clamp((d - H.ring) / H.ring, -1, 1.5);
    want.crossVectors(up, C).multiplyScalar(STALK_PACE * H.way * (far > 1 ? 0.3 : 1)).addScaledVector(C, STALK_PACE * 1.3 * far)
      .addScaledVector(flatten(hu.w.copy(H.stalkV), up), 1);
    const goalR = Math.max(radius(H.stalkC) + STALK_HIGH + 7 * Math.sin(H.timer * 0.5), groundR(up) + 14);
    const level = want.length();
    const climb = THREE.MathUtils.clamp((goalR - r) * 0.4, -6, 7);
    want.addScaledVector(up, climb).normalize();
    turnRate = 1;
    const goal = THREE.MathUtils.clamp(level, 13, CHASE_MAX);
    // (Gliding round where it can; beating in bursts to climb or keep up.)
    H.flapping = beats(Math.max(0, climb) / 7 + Math.max(0, goal - H.speed - 1) / 8 + Math.max(0, goal - 24) / 18, dt);
    H.speed += (goal - H.speed) * (1 - Math.exp(-1.2 * dt));
    if (landed && q) {
      // On land: a way in for a swoop, looked for now and then.
      H.run.planT -= dt;
      if (H.timer > H.stalkFor && d < 110 && H.run.planT <= 0) {
        H.run.planT = 0.7;
        H.run.mock = false;
        if (planRun(t.pm2)) setMode('line');
        else if (H.timer > H.stalkFor + LAND_BORED) {
          H.aware = false;
          H.tired = TIRED;
          return setMode('prowl', BORED_COOL);
        }
      }
    } else if (H.timer > H.stalkFor && p && d < 110) {
      // With the sun up but not over the bird's line, it may hold on a little for the bird to turn.
      const bu = upAt(hu.pos, t.bu);
      const hold = H.patient && H.timer < H.stalkFor + SUN_WAIT && bu.dot(SUN_DIR) > SUN_HIGH && !sunOnLine(bu, lineOf(bu), LINE_IN * 0.85);
      if (!hold && !H.blocked) setMode('position');
    }
  } else if (H.mode === 'line') {
    // Round to the top of the swoop, and along its line.
    if (!H.aware || !q) return setMode('prowl', 3);
    if (!landed) return setMode('stalk');
    const R = H.run, bu = upAt(R.goal, t.bu);
    flatten(R.F, bu).normalize();
    const off = t.gap.copy(H.pos).sub(R.goal);
    const back = -flatten(off, bu).dot(R.F);
    const wide = t.c2.copy(off).addScaledVector(R.F, back).length();
    const top = RUN_HIGH + 1.5, RUN_IN = R.from;
    const on = (m, out) => { runAt(R.goal, R.F, m, out); return out.sub(PLANET.center).setLength(radius(R.goal) + top).add(PLANET.center); };
    if (!R.lined) {
      want.copy(on(RUN_IN + 35, t.setup)).sub(H.pos);
      if (flatten(t.c.copy(want), up).length() < 16) R.lined = true;
    } else want.copy(on(Math.max(RUN_IN - 10, back - 20), t.setup)).sub(H.pos);
    const rise = THREE.MathUtils.clamp((radius(t.setup) - r) * 0.6, -10, 10);
    flatten(want, up).normalize().multiplyScalar(Math.max(H.speed, 12)).addScaledVector(up, rise).normalize();
    turnRate = 1.7;
    H.flapping = true;
    H.speed += ((R.lined ? 24 : 28) * FAST - H.speed) * (1 - Math.exp(-1.8 * dt));
    if (R.lined && back < RUN_IN + 1) {
      if (wide < 7 && H.dir.dot(R.F) > 0.85 && Math.abs(r - radius(R.goal) - top) < 9 && !H.covered) {
        R.aim.copy(R.goal);
        H.pos.addScaledVector(H.vel, dt);
        R.m = back - H.vel.dot(R.F) * dt;
        runAt(R.aim, R.F, R.m, R.off).sub(H.talonOff);
        R.off.subVectors(H.pos, R.off);
        // (Eased onto the curve from where it is and how it is moving.)
        runAt(R.aim, R.F, R.m, ru.a);
        runAt(R.aim, R.F, R.m - 0.1 * H.speed, ru.b);
        R.offV.copy(H.vel).sub(ru.b.sub(ru.a).multiplyScalar(10));
        return setMode('swoop');
      }
      return setMode('stalk');
    }
    if (H.timer > (R.mock ? 25 : 15)) return setMode('stalk');
  } else if (H.mode === 'swoop') {
    // Down the curve, levelling out over the ground (moved along it, not steered).
    const R = H.run;
    if (!q) return pullUp(COOL_MISS);
    if (!landed && R.m > RUN_SET) return setMode(!R.mock && talon.distanceTo(t.pm2) < 25 ? 'strike' : 'stalk'); // (it has flown: after it)
    H.speed += (THREE.MathUtils.lerp(RUN_GRAB, RUN_FAST, THREE.MathUtils.smoothstep(R.m, 6, 35)) - H.speed) * (1 - Math.exp(-3 * dt));
    R.m -= H.speed * dt;
    if (landed) {
      const shift = t.gap.copy(R.goal).sub(R.aim);
      const most = (R.m > RUN_SET ? RUN_TRACK : RUN_LATE) * dt;
      R.aim.addScaledVector(shift, Math.min(1, most / Math.max(shift.length(), 1e-4)));
    }
    flatten(R.F, upAt(R.aim, t.bu)).normalize();
    R.offV.addScaledVector(R.offV, -8 * dt).addScaledVector(R.off, -16 * dt);
    R.off.addScaledVector(R.offV, dt);
    H.strikeP = THREE.MathUtils.clamp(1 - R.m / FLARE_DIST, 0, 1);
    t.c.copy(H.pos);
    runAt(R.aim, R.F, R.m, H.pos).sub(H.talonOff).add(R.off);
    const gu = upAt(H.pos, t.c2), low = groundR(gu) + THREE.MathUtils.lerp(-1.3, 0, Math.min(1, 2 * H.strikeP)); // (never into a rise in the ground; its legs tucked up, its belly is well above its origin)
    if (radius(H.pos) < low) H.pos.copy(gu).multiplyScalar(low).add(PLANET.center);
    H.vel.subVectors(H.pos, t.c).divideScalar(Math.max(dt, 1e-4));
    if (H.vel.lengthSq() > 1) { want.copy(H.vel).normalize(); turnToward(H.dir, want, H.dir.angleTo(want) * (1 - Math.exp(-6 * dt))); }
    const reach = t.a.copy(H.pos).add(H.talonOff).distanceTo(t.pm2);
    H.closest = Math.min(H.closest ?? Infinity, reach); // (for tests)
    if (!R.mock && !H.hit && reach < TALON_REACH && !diving(q)) {
      const slipped = H.r() < MISS;
      H.hit = { dist: reach, missed: slipped };
      if (!slipped && THREAT.eat && THREAT.eat(up.clone(), true)) {
        H.prey = THREAT.player;
        H.aware = false;
        H.misses = 0;
        H.pressure = 1;
        H.skim = 1;
        H.rise = Math.min(14, H.speed * H.run.out);
        H.along = H.speed;
        H.lift = 1.2 + 1.6 * H.run.out; // (its speed carries it up and out before the weight tells)
        return setMode('carry');
      }
    }
    if (R.m < -2.5) {
      if (R.mock) pullUp(0);
      else { missed(); pullUp(COOL_MISS); }
    }
    return;
  } else if (H.mode === 'position') {
    // To where its approach starts. It looks again every REPLAN, and flies on by that till the next look.
    if (!H.aware) return setMode('prowl', 3);
    believe(REACT, guess, !!p);
    const bu = upAt(hu.pos, t.bu);
    const ax = lineOf(bu);
    // The sun no longer over its line, or past the cloud: another way.
    if ((H.approach === 'sun' && !sunOnLine(bu, ax, LINE_LONG))
      || (H.approach === 'cloud' && hu.w.copy(H.cloud.pos).applyQuaternion(CLOUD_FIELD.turn).sub(hu.pos).dot(ax) < 18)) chooseApproach();
    const [off, high] = APPROACH[H.approach] ?? [0, 0];
    H.planT -= dt;
    if (H.approach === 'cloud') {
      H.spot.copy(H.cloud.pos).applyQuaternion(CLOUD_FIELD.turn);
      H.spotV.set(0, 0, 0);
    } else if (H.approach === 'sun') {
      if (H.planT <= 0) { H.planT = REPLAN; H.spotV.copy(hu.vel); H.spot.copy(hu.pos).addScaledVector(SUN_DIR, SUN_OFF); }
      else H.spot.addScaledVector(H.spotV, dt);
    } else if (H.planT <= 0) {
      H.planT = REPLAN;
      H.spot.copy(hu.pos).addScaledVector(ax, off);
      upAt(H.spot, hu.w);
      H.spot.copy(hu.w).multiplyScalar(Math.max(radius(hu.pos) + high, groundR(hu.w) + 12)).add(PLANET.center); // (round the planet's curve)
      H.spotV.copy(hu.vel);
    } else H.spot.addScaledVector(H.spotV, dt);
    const gap = want.copy(H.spot).sub(H.pos).length();
    const rise = THREE.MathUtils.clamp((radius(H.spot) - r) * 0.6, -10, 11);
    flatten(want, up);
    const level = want.length();
    want.normalize().addScaledVector(H.spotV, 0.5 / Math.max(10, level) * (level < 25 ? 10 : 0));
    flatten(want, up).normalize().multiplyScalar(Math.max(H.speed, 12)).addScaledVector(up, rise).normalize();
    turnRate = 1.5;
    H.flapping = true;
    const lying = H.approach === 'cloud' && gap < 20; // (in its cloud, waiting: round and round, slowly)
    const goal = lying ? 14 : THREE.MathUtils.clamp(hu.vel.length() + Math.min(20 * FAST, gap * 0.5), CHASE_SPEED, CHASE_MAX);
    H.speed += (goal - H.speed) * (1 - Math.exp(-1.8 * dt));
    // Ready: over the bird, near its line, where the approach wants it.
    const rel = hu.w.copy(H.pos).sub(hu.pos);
    const above = r - radius(hu.pos);
    const ahead = rel.dot(ax);
    const across = flatten(rel, bu).length();
    const side = sideOn(H.pos, hu.pos, ax);
    const long = H.timer > POSITION_LONG;
    const there = H.approach === 'sun' ? across < 52 && t.c2.copy(H.pos).sub(hu.pos).angleTo(SUN_DIR) < 0.28
      : H.approach === 'cloud' ? gap < 24 && ahead > 12 && across < 48
      : H.approach === 'ahead' ? ahead > 45 : H.approach === 'above' ? above > 26 && across < 30 : ahead < 5 && across < 48;
    if (p && !H.blocked && !diving(p) && above > 8 && H.timer > 1 && ((there && side < LINE_IN) || (long && across < 55 && side < LINE_LONG))) setMode('stoop');
    else if (H.timer > POSITION_MAX) setMode('stalk');
  } else if (H.mode === 'stoop') {
    // The attack: the warning (it steadies, calls, folds its wings), then down on the bird, committed.
    if (!p && H.unseen > 0.6) return setMode(H.aware ? 'stalk' : 'leave', COOL_MISS); // (out of sight)
    believe(REACT, guess, !!p);
    const gap = t.gap.copy(hu.pos).sub(talon);
    const dist = gap.length();
    // It allows for the way the bird has been dodging.
    if (H.dodge && dist > FLARE_DIST) {
      const bu = upAt(hu.pos, t.bu);
      gap.addScaledVector(hu.w.crossVectors(bu, lineOf(bu)), H.dodge * Math.min(6, dist * 0.15));
    }
    const telling = H.timer < TELL_TIME;
    if (telling) {
      want.copy(gap).addScaledVector(hu.vel, Math.min(1, dist / Math.max(H.speed, 10))).normalize();
      turnRate = 1.9;
      H.speed += (Math.max(16 * FAST, hu.vel.length()) - H.speed) * (1 - Math.exp(-1.5 * dt));
    } else {
      // The pursuit law: turn with the swing of the bird across its view, and toward the bird.
      const turnV = hu.w.copy(hu.vel).sub(H.vel);
      turnV.crossVectors(gap, turnV).multiplyScalar(PN_GAIN / Math.max(dist * dist, 1));
      turnV.addScaledVector(hu.w2.crossVectors(H.dir, t.c.copy(gap).normalize()), PP_GAIN);
      const rate = Math.min(turnV.length(), STOOP_TURN);
      want.copy(H.dir);
      if (rate > 1e-5) want.applyAxisAngle(turnV.normalize(), rate * dt);
      turnRate = STOOP_TURN;
      const top = Math.min(STOOP_MAX, Math.max(hu.vel.length() + STOOP_CLOSE, 28));
      H.speed = H.speed < top ? Math.min(top, H.speed + STOOP_ACC * dt) : H.speed + (top - H.speed) * (1 - Math.exp(-2 * dt));
    }
    const alt = r - groundR(up);
    if (alt < 6 && H.dir.dot(up) < -0.3 && dist > FLARE_DIST) missed(); // pull out: the ground
    else if (dist < FLARE_DIST) setMode('strike');
    else if ((!telling && gap.dot(H.dir) < 0) || H.timer > 7) missed(); // past it
  } else if (H.mode === 'strike') {
    // Wings open, feet forward: the talons reach for the bird.
    if (!p && !H.hit) return setMode(H.aware ? 'stalk' : 'leave', COOL_MISS);
    const who = p ?? THREAT.player;
    middleOf(who, t.pm);
    const gap = t.gap.copy(t.pm).sub(talon);
    const dist = gap.length(); // (really: the talons have to meet the bird itself)
    believe(REACT_STRIKE, guess, !!p);
    H.strikeP = Math.max(H.strikeP, THREE.MathUtils.clamp(1 - dist / FLARE_DIST, 0, 1));
    const closing = Math.max(4, t.c.copy(H.vel).sub(hu.vel).dot(gap) / Math.max(dist, 0.1));
    want.copy(hu.pos).addScaledVector(hu.vel, Math.min(dist / closing, 0.8)).sub(talon).normalize();
    turnRate = Math.min(STRIKE_TURN, STRIKE_G / Math.max(H.speed, 1));
    const goal = Math.max(who.vel.length() + STRIKE_CLOSE, 9);
    H.speed += (goal - H.speed) * (1 - Math.exp(-2.5 * dt));
    H.closest = Math.min(H.closest ?? Infinity, dist); // (for tests)
    if (!H.hit && p && dist < TALON_REACH && !diving(p) && !H.blocked) {
      const slipped = H.r() < MISS;
      H.hit = { dist, missed: slipped };
      if (!slipped && THREAT.eat && THREAT.eat(up.clone(), true)) {
        H.prey = THREAT.player;
        H.aware = false;
        H.misses = 0;
        H.pressure = 1;
        // It carries on as it was going; a bird taken off the ground is snatched up.
        H.rise = H.prey.ground ? 6 : THREE.MathUtils.clamp(H.dir.dot(up) * H.speed, -12, 6);
        H.lift = 0;
        H.along = Math.max(8, flatten(t.c.copy(H.dir), up).length() * H.speed);
        setMode('carry');
        return;
      }
    }
    const passed = gap.dot(H.dir) < 0 && (dist < 6 || H.timer > 0.4);
    if (H.timer > STRIKE_TIME || passed || (H.hit && H.timer > 0.3)) missed();
  } else if (H.mode === 'carry') {
    // Off with the catch, until the bird respawns: sagging under the weight, then up, beat by beat.
    const low = r - groundR(up);
    const goal = H.timer < CARRY_SAG && low > 8 && !H.lift ? CARRY_SINK : r > PLANET.radius + CARRY_TOP ? 0 : CARRY_CLIMB + (low < 10 ? 3 : 0);
    H.rise += (goal - H.rise) * (1 - Math.exp(-(H.timer < H.lift ? 0.5 : 2.2) * dt));
    H.along += (CARRY_SPEED - H.along) * (1 - Math.exp(-1.1 * dt));
    const rise = H.rise + (H.timer > CARRY_SAG ? CARRY_HEAVE * H.heave : 0);
    const ahead = flatten(t.c.copy(H.dir), up);
    if (ahead.lengthSq() < 1e-4) ahead.crossVectors(up, H.lastX);
    ahead.normalize().applyAxisAngle(up, 0.12 * H.way * dt); // (a slow curve away)
    want.copy(ahead).multiplyScalar(H.along).addScaledVector(up, rise);
    H.speed = want.length();
    want.normalize();
    turnRate = 4;
    H.flapping = true;
    if (THREAT.player !== H.prey) {
      H.prey = null;
      setMode('prowl', COOL_CATCH);
    }
  } else if (H.mode === 'wait') {
    // High up among the clouds, in wide circles over where it last saw the bird, until it flies
    // again (after it), goes into the water (down to the shore) or is forgotten.
    if (!H.aware) return setMode('prowl', 3);
    if (q && !wet && !q.under && !H.covered) return setMode('stalk');
    if (H.low && !H.covered) H.low = false; // (out of the trees but on the ground: up to the clouds)
    if (wet && (H.timer > 2)) {
      H.shore = findShore(q.pos);
      if (H.shore) return setMode('shore');
      H.timer = 0;
    }
    const bu = upAt(H.seen, t.bu);
    // Bored of waiting for a bird in cover: off, and not back for a while.
    if (H.low && H.coverT > H.coverLimit) {
      H.coverT = 0;
      H.hoverFor = 0;
      H.misses = 0;
      H.aware = false;
      H.tired = TIRED;
      return setMode('prowl', BORED_COOL);
    }
    if (H.low && H.timer < H.hoverFor) {
      // Hovering over it, beating hard, facing the way it was and swinging slowly about.
      const at = t.setup.copy(bu).multiplyScalar(radius(H.seen) + HOVER_HIGH + 1.2 * Math.sin(H.timer * 1.7)).add(PLANET.center).sub(H.pos);
      const go = at.length();
      at.multiplyScalar(Math.min(7, go * 0.8) / Math.max(go, 1e-3));
      H.vel.lerp(at, 1 - Math.exp(-1.6 * dt));
      H.pos.addScaledVector(H.vel, dt);
      flatten(want.copy(H.dir), up).normalize().applyAxisAngle(up, 0.25 * H.way * dt);
      turnToward(H.dir, want, 1.2 * dt);
      H.speed = H.vel.length();
      H.flapping = true;
      return keepAbove(up);
    }
    if (wet && q && H.unseen < 1) {
      // Counting its turns round; when it's time, and there's a way in, the bluff.
      const M = H.mock;
      const arm = flatten(t.c.copy(H.pos).sub(H.seen), bu);
      M.turns += (H.vel.length() * dt) / Math.max(arm.length(), 20) / (2 * Math.PI);
      M.planT -= dt;
      if (M.turns >= M.next && M.wetT > MOCK_FIRST && !q.under && M.planT <= 0) {
        M.planT = 1;
        H.run.mock = true;
        H.run.goal.copy(t.pm2).addScaledVector(bu, MOCK_OVER);
        if (planRun(H.run.goal)) {
          M.turns = 0;
          M.next = MOCK_TURNS[0] + H.r() * (MOCK_TURNS[1] - MOCK_TURNS[0]);
          return setMode('line');
        }
      }
    }
    if (H.hoverFor) { H.hoverFor = 0; H.speed = Math.max(H.speed, 6); }
    const goalR = Math.max(radius(H.seen) + WAIT_ABOVE, PLANET.radius + (H.low ? PROWL_ALT : WAIT_ALT));
    const ring = H.low ? CIRCLE_R : WAIT_R;
    const C = t.c.copy(bu).multiplyScalar(goalR).add(PLANET.center).sub(H.pos);
    flatten(C, up);
    const d = C.length();
    C.divideScalar(Math.max(d, 1e-3));
    want.crossVectors(up, C).addScaledVector(C, THREE.MathUtils.clamp((d - ring) / ring, -1, 1) * 1.2).normalize();
    const climb = THREE.MathUtils.clamp((goalR - r) * 0.4, -4, 6);
    want.multiplyScalar(PROWL_SPEED).addScaledVector(up, climb).normalize();
    turnRate = 1;
    H.flapping = beats(Math.max(0, climb) / 5, dt);
    H.speed += (PROWL_SPEED - H.speed) * (1 - Math.exp(-1.5 * dt));
  } else if (H.mode === 'shore') {
    // Down to its spot on the shore: round to the start of its glide, down the glide, and the landing.
    const S = H.shore;
    S.landT ??= -1;
    if (S.landT < 0) {
      if (q && !q.ground && !q.under && H.aware) return setMode('stalk');
      if (q && q.ground && !wet && H.aware) return setMode('wait');
    }
    if (!S.in) glideIn(S);
    const { at, su, F, slope } = S.in;
    if (S.landT >= 0) {
      // The landing: slowing evenly to a stop on the spot as its feet touch.
      S.landT += dt;
      const k = Math.min(1, S.landT / LAND_TOUCH), k2 = k * k, k3 = k2 * k;
      t.c.copy(H.pos);
      H.pos.copy(S.p0).multiplyScalar(2 * k3 - 3 * k2 + 1).addScaledVector(S.v0, LAND_TOUCH * (k3 - 2 * k2 + k)).addScaledVector(at, 3 * k2 - 2 * k3);
      const u = upAt(H.pos, t.up);
      const low = groundR(u) - H.standOff;
      if (radius(H.pos) < low) H.pos.copy(u).multiplyScalar(low).add(PLANET.center);
      H.vel.subVectors(H.pos, t.c).divideScalar(Math.max(dt, 1e-4));
      H.speed = k < 1 ? H.vel.length() : 0;
      turnToward(H.dir, flatten(want.copy(F), u).normalize(), 1.5 * dt);
      if (S.landT >= LAND_TIME) {
        setMode('perch');
        S.perchT = 0;
        S.limit = PERCH_MIN + H.r() * (PERCH_MAX - PERCH_MIN);
        S.idleT = 1.5 + H.r() * 2; // (a first look round, then off along the shore)
        S.walkTo = null;
        H.speed = 0;
      }
      return;
    }
    // Where it is along the glide (m before the spot), and off to its side.
    const off = t.gap.copy(H.pos).sub(at);
    const back = -off.dot(F);
    const wide = flatten(t.c2.copy(off), su).addScaledVector(F, back).length();
    const onGlide = (m, out) => out.copy(at).addScaledVector(F, -m).addScaledVector(su, slope * Math.max(0, m - 0.35 * LAND_SPEED));
    turnRate = 1.6;
    if (!S.lined) {
      const start = onGlide(GLIDE_IN + 10, t.setup);
      want.copy(start).sub(H.pos);
      const drop = -want.dot(up), across = flatten(t.c4.copy(want), up).length();
      if (across < 12 && drop < 10) S.lined = true;
      want.normalize();
      if (drop > across * 0.6 + 4) { // (too high: round and down)
        t.c4.normalize();
        want.crossVectors(up, t.c4).addScaledVector(t.c4, across > 25 ? 1 : 0.3).normalize().addScaledVector(up, -0.5).normalize();
      }
      H.speed += (PROWL_SPEED - H.speed) * (1 - Math.exp(-1.5 * dt));
      H.flapping = beats(drop < -2 ? 0.9 : 0, dt);
    } else {
      want.copy(onGlide(Math.max(0, back - 12), t.setup)).sub(H.pos).normalize();
      const goal = THREE.MathUtils.clamp(LAND_SPEED + (back - 8) * 0.3, LAND_SPEED, PROWL_SPEED);
      H.speed += (goal - H.speed) * (1 - Math.exp(-2 * dt));
      H.flapping = false;
      if (back < (H.speed * LAND_TOUCH) / 2 + 0.5) {
        if (wide > 4 && (S.tries = (S.tries ?? 0) + 1) < 3) S.lined = false; // (off to one side: round again)
        else {
          S.landT = 0;
          S.p0 = H.pos.clone();
          S.v0 = H.dir.clone().multiplyScalar(H.speed);
          return;
        }
      }
    }
  } else if (H.mode === 'perch') {
    // On the shore: standing, now and then walking along it to another spot, until it gives up
    // (PERCH_MIN to PERCH_MAX). If the bird leaves the water before then, the hunt is on again
    // (flying: after it; on land: circling over it).
    const S = H.shore;
    S.perchT += dt;
    if (!q) {
      H.aware = false;
      return takeOff('prowl', BORED_COOL);
    }
    if (!wet) {
      H.aware = true;
      H.unseen = 0;
      return takeOff(q.ground || H.covered ? 'wait' : 'stalk');
    }
    if (S.perchT > S.limit) {
      H.aware = false;
      return takeOff('prowl', BORED_COOL);
    }
    // Which way the bird is (or where it last saw it), across the ground.
    const bird = THREAT.player && !THREAT.player.caught ? THREAT.player.pos : H.seen;
    const toBird = flatten(t.c2.copy(bird).sub(H.pos), up);
    if (toBird.lengthSq() > 1e-4) toBird.normalize();
    else toBird.copy(H.dir);
    let goal = 0;
    if (!S.walkTo) {
      // Standing, facing the bird; if it has swum round, a few slow steps round in a small arc.
      const off = Math.acos(THREE.MathUtils.clamp(H.dir.dot(toBird), -1, 1));
      S.stepping = off > (S.stepping ? THREE.MathUtils.degToRad(8) : FACE_SLACK);
      want.copy(toBird);
      if (S.stepping) goal = STEP_SPEED;
      if ((S.idleT -= dt) <= 0 && !S.stepping) {
        S.walkTo = nextWalk();
        if (S.walkTo) S.walkStart = S.perchT;
        else S.idleT = 1; // (nowhere to go just now: look again in a moment)
      }
    } else {
      const to = groundAt(S.walkTo.dir, t.c3);
      const gap = flatten(t.gap.copy(to).sub(H.pos), up);
      const dist = gap.length();
      // There: close, or close and off to its side or behind (rather than loop round for it).
      const ahead = H.dir.dot(t.c4.copy(gap).divideScalar(Math.max(dist, 1e-3)));
      if (dist < 2.5 || (dist < 6 && ahead < 0.3) || S.perchT - S.walkStart > 25) {
        S.spot = S.walkTo;
        S.walkTo = null;
        // Standing about as long as it walked: half the time walking, half standing.
        S.idleT = Math.max(1, (S.perchT - S.walkStart) * (0.8 + H.r() * 0.4));
        want.copy(toBird);
      } else {
        // Along a curve to it; the last few metres curving round toward the bird.
        want.copy(gap).divideScalar(dist).lerp(toBird, 0.35 * (1 - THREE.MathUtils.smoothstep(dist, 2.5, 8))).normalize();
        // Slower toward the end and in a tight turn, but never stopping to turn.
        goal = STROLL_SPEED * THREE.MathUtils.clamp(dist / 5, 0.35, 1) * (0.55 + 0.45 * Math.max(0, H.dir.dot(want)));
      }
    }
    H.speed += (goal - H.speed) * (1 - Math.exp(-STROLL_EASE * dt));
    if (H.speed < 0.05 && goal === 0) H.speed = 0;
    // Turning only as it walks: no tighter than STROLL_RADIUS (a little more, stepping round).
    if (H.speed > 0) turnToward(H.dir, want, (H.speed / (S.stepping && !S.walkTo ? 1.5 : STROLL_RADIUS)) * dt);
    if (!S.walkTo) S.stood = (S.stood ?? 0) + dt;
    if (S.walkTo) S.walked = (S.walked ?? 0) + dt;
    flatten(H.dir, up).normalize();
    H.vel.copy(H.dir).multiplyScalar(H.speed);
    H.pos.addScaledVector(H.vel, dt);
    // Its feet on the ground.
    const gr = groundR(upAt(H.pos, t.up));
    H.pos.copy(t.up).multiplyScalar(gr - H.standOff).add(PLANET.center);
    return;
  } else if (H.mode === 'moon') {
    // Circling under the moon the bird went to, MOON_WAIT_ALT up, until it comes back down.
    H.moonT += dt;
    if (!P || P.caught || P.broken || P.limp > 0) {
      H.aware = false;
      return setMode('prowl', 3);
    }
    if (q) {
      // Out of the beam / off the moon: after it again.
      H.aware = true;
      H.unseen = 0;
      H.seen.copy(t.pm2);
      H.seenVel.copy(q.vel);
      axisOf(q, H.seenAxis);
      return setMode('stalk');
    }
    if (H.moonT > H.moonLimit) {
      H.aware = false;
      return setMode('prowl', BORED_COOL);
    }
    const mu = t.bu.copy(H.moon.center).sub(PLANET.center).normalize();
    const goalR = PLANET.radius + MOON_WAIT_ALT;
    const C = t.c.copy(mu).multiplyScalar(goalR).add(PLANET.center).sub(H.pos);
    flatten(C, up);
    const d = C.length();
    C.divideScalar(Math.max(d, 1e-3));
    want.crossVectors(up, C).addScaledVector(C, THREE.MathUtils.clamp((d - MOON_RING) / MOON_RING, -1, 1) * 1.2).normalize();
    const climb = THREE.MathUtils.clamp((goalR - r) * 0.4, -4, 6);
    want.multiplyScalar(PROWL_SPEED).addScaledVector(up, climb).normalize();
    turnRate = 1;
    H.flapping = beats(Math.max(0, climb) / 5, dt);
    H.speed += (PROWL_SPEED - H.speed) * (1 - Math.exp(-1.5 * dt));
  } else if (H.mode === 'takeoff') {
    // Off the ground: a few steps of the takeoff, then up and away.
    const lifting = H.timer > TAKEOFF_LIFT;
    want.copy(flatten(t.c.copy(H.dir), up)).normalize().addScaledVector(up, lifting ? 0.9 : 0).normalize();
    H.speed += ((lifting ? 12 : 0) - H.speed) * (1 - Math.exp(-2 * dt));
    turnRate = 1;
    H.flapping = true;
    if (!lifting) {
      const gr = groundR(up);
      H.pos.copy(up).multiplyScalar(gr - H.standOff).add(PLANET.center);
      return;
    }
    if (H.timer > TAKEOFF_TIME) {
      if (H.after === 'stalk' && !H.aware) H.after = 'prowl';
      setMode(H.after);
    }
  } else if (H.mode === 'leave') {
    // After a miss: carried on past, then round wide and climbing, slowing. Then back to stalking, if it
    // still knows where the bird is (or, after GIVE_UP misses, off to find its breath).
    want.copy(flatten(t.c.copy(H.dir), up)).normalize();
    if (H.timer > RUN_ON) want.applyAxisAngle(up, H.skim > 0 ? 0 : 0.6 * H.way).addScaledVector(up, H.skim > 0 ? H.run.out + 0.2 : 0.4);
    else want.addScaledVector(up, 0.12);
    want.normalize();
    turnRate = H.skim > 0 ? 2.4 : H.timer > RUN_ON ? 0.6 : 1;
    H.flapping = H.timer > RUN_ON;
    H.speed += (15 - H.speed) * (1 - Math.exp(-0.8 * dt));
    if (H.timer > RUN_ON + 2 && H.misses >= GIVE_UP) {
      H.misses = 0;
      H.aware = false;
      H.tired = TIRED;
      H.centre.copy(up);
      return setMode('prowl', TIRED);
    }
    if (H.timer > LEAVE_TIME) {
      if (!H.aware) setMode('prowl');
      else if (H.covered) waitOver(up);
      else if (!wet) setMode('stalk');
      else {
        H.shore = wet ? findShore(q.pos) : null;
        setMode(H.shore ? 'shore' : 'wait');
      }
    }
  }

  if (H.crownAhead && H.mode !== 'swoop') {
    // Up and over the trees in its way.
    want.addScaledVector(up, 1.1 - Math.min(0, want.dot(up))).normalize();
    turnRate = Math.max(turnRate, 2.2);
    H.flapping = H.mode !== 'stoop' && H.mode !== 'strike';
  }
  turnToward(H.dir, want, turnRate * dt);
  H.vel.copy(H.dir).multiplyScalar(H.speed);
  H.pos.addScaledVector(H.vel, dt);
  keepAbove(up, H.mode === 'shore' || H.mode === 'takeoff');
}

/** Its talons never below the ground (or the sea), its body never lower than BODY_MIN (unless
 * landing or taking off). */
function keepAbove(up, landing) {
  const talonDown = -H.talonOff.dot(up);
  const min = groundR(up) + (landing ? talonDown + 0.05 : THREE.MathUtils.lerp(Math.max(BODY_MIN, talonDown + 0.1), 0, H.skim));
  const r = radius(H.pos);
  if (r < min) {
    H.pos.addScaledVector(up, min - r);
    const down = H.vel.dot(up);
    if (down < 0) H.vel.addScaledVector(up, -down);
    const dd = H.dir.dot(up);
    if (dd < 0) H.dir.addScaledVector(up, -dd).normalize();
  }
}

const HAWK_DEBUG = new URLSearchParams(location.search).has('debug');

/* ---------- The look: the eagle's own colours above, the clouds' below ---------- */
// Seen from below, the hawk's underside (belly, underwings, tail: every surface facing down from
// its body) takes the very colour of the clouds around it, brightness and all, so it melts into
// them. The clouds look luminous because they are lit as if light passes through them, so the
// underside is painted that way too: not lit like a solid, but given the clouds' own colour as
// worked out for the puffs nearest it (the same sum the cloud shader does, seen from the camera),
// with the feathers' light and dark faintly showing; the sun shining through the wings when it is
// behind the bird (as the clouds glow at their edges); and a soft brighter rim like a cloud's.
// The clouds and the eagle both pass through the same tone mapping at the end, so the same colour
// here is the same colour on screen.
const MATCH = 1; // 0 the eagle's own colours … 1 the underside fully cloud-matched
// Away from the clouds it is just itself: fully matched within MATCH_NEAR of a cloud's edge, its
// own colours again beyond MATCH_FAR (easing along with the colour).
const MATCH_NEAR = 15; // m
const MATCH_FAR = 60; // m
// With no cloud above it (user), the underside takes the sky's colour instead: the very sky behind it as
// the camera sees it, with the same variation across the feathers.
const ABOVE_LOOK = 150; // m up it looks for cloud
const ABOVE_CLOUD = 4; // m of cloud up there that counts
const SKY_BEHIND = new THREE.Color();
const UNDER_COL = new THREE.Color(0.55, 0.5, 0.52); // what the underside is painted: cloud or sky
const open = { goal: 0, v: 0 }; // 1: open sky above it (eased)
const FEATHER_DETAIL = 0.22; // ± the feathers' light and dark show through the cloud colour
// Slight variation across the feathers: soft patches a little lighter or darker, a little warmer
// or cooler (fixed to the texture, so they move with the feathers instead of swimming over them).
const VARY_SCALE = 22; // patches across the texture (larger: smaller patches)
const VARY_BRIGHT = 0.08; // ± brightness
const VARY_HUE = 0.06; // ± warm (toward red) … cool (toward blue)
// Feather by feather (user: so it doesn't look cut out of the sky): each a little lighter or darker, warmer
// or cooler than the sky it matches.
const EACH_BRIGHT = 0.2; // ±
const EACH_HUE = 0.12; // ±
const SHINE = 0.8; // the sun through the wings, against the light
const SHINE_SHARP = 6; // how close to the sun you must look for it
const RIM = 0.25; // the soft brighter rim
const CLOUD_LOOK = 0.2; // s between looks at the clouds
const CLOUD_BLEND = 1; // s: how slowly the underside follows a change of cloud colour
const CLOUD_COL = new THREE.Color(0.55, 0.5, 0.52); // the clouds' colour, eased (a soft grey until they're in)
const cloudGoal = new THREE.Color().copy(CLOUD_COL);
const cloudAt = { t: CLOUD_LOOK };
const SUN_COL = new THREE.Color(); // the sunlight coming through the wings (set each frame)
const under = {
  uDown: { value: new THREE.Vector3(0, -1, 0) }, // the body's down, in view space
  uSunV: { value: new THREE.Vector3(0, 1, 0) }, // toward the sun, in view space
  uCloud: { value: UNDER_COL },
  uSunCol: { value: SUN_COL },
  uOpen: { value: 0 }, // painted as sky (1) or cloud (0), eased
  uMatch: { value: 0 }, // how near the clouds it is (eased): 0 far … 1 among them
};
const matchGoal = { v: 0 };

// Its pupils glow, day and night, in black eyes, in every colour of the spectrum by the angle they're seen
// at (user): red looked at straight on, through yellow, green and blue to violet and red again by EYE_SPAN off.
const EYE_SPAN = 80; // degrees
const EYE_DAY = 1.1, EYE_NIGHT = 6;
// The pupil in the eye's texture: its middle and radius.
const PUPIL = [0.2, 0.301], PUPIL_R = 0.036;
/** A number (0–1) for each feather: every separate piece of the mesh gets its own, its whole length. */
function numberFeathers(geometry) {
  const n = geometry.attributes.position.count, index = geometry.index;
  const up = Int32Array.from({ length: n }, (_, i) => i);
  const top = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  if (index) for (let i = 0; i < index.count; i += 3) {
    const a = top(index.getX(i));
    up[top(index.getX(i + 1))] = a;
    up[top(index.getX(i + 2))] = a;
  }
  const g = geometry.clone();
  g.setAttribute('aFeather', new THREE.BufferAttribute(Float32Array.from({ length: n }, (_, i) => { const x = Math.sin((top(i) + 1) * 12.9898) * 43758.5453; return x - Math.floor(x); }), 1));
  return g;
}
const eagleEyes = [];
function eagleMaterial(src, isWing, isEye) {
  const m = src.clone();
  if (isEye) {
    // (The talons share this material: only the vertices on the head glow, see aEye.)
    m.emissive = new THREE.Color('#ffffff');
    m.emissiveIntensity = 0;
    m.onBeforeCompile = (shader) => {
      shader.vertexShader = 'attribute float aEye;\nvarying float vEye;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vEye = aEye;');
      shader.fragmentShader = 'varying float vEye;\n' + shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        float pupilD = distance(vMapUv, vec2(${PUPIL[0]}, ${PUPIL[1]}));
        float edge = max(fwidth(pupilD), 0.004);
        float pupil = 1.0 - smoothstep(${PUPIL_R} - edge, ${PUPIL_R} + edge, pupilD);
        float seen = acos(clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0)) / radians(${EYE_SPAN}.0);
        vec3 hue = clamp(abs(mod(seen * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
        hue = hue * hue * (3.0 - 2.0 * hue);
        totalEmissiveRadiance *= vEye * pupil * hue / (0.45 + 0.55 * dot(hue, vec3(0.3, 0.6, 0.1))); // (the dark colours, blue and red, as bright as the rest)
        diffuseColor.rgb *= mix(1.0, pupil * 0.3, vEye); // (the rest of the eye black)
      }`);
    };
    m.customProgramCacheKey = () => 'eagle-spectrum';
    eagleEyes.push(m);
  }
  if (!isEye) {
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, under);
      if (isWing) shader.vertexShader = 'attribute float aFeather;\nvarying float vFeather;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFeather = aFeather;');
      shader.fragmentShader = (isWing ? 'varying float vFeather;\n' : '') + 'uniform vec3 uDown; uniform vec3 uSunV; uniform vec3 uCloud; uniform vec3 uSunCol; uniform float uMatch; uniform float uOpen;\n' +
        'float eHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\n' +
        'float eNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);\n' +
        '  return mix(mix(eHash(i), eHash(i + vec2(1, 0)), f.x), mix(eHash(i + vec2(0, 1)), eHash(i + vec2(1, 1)), f.x), f.y); }\n' + shader.fragmentShader
        .replace('#include <map_fragment>', `#include <map_fragment>
      float featherL = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)); // the feathers' light and dark`)
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>
      float under;
      vec3 look;
      {
        under = smoothstep(-0.05, 0.6, dot(normal, uDown)) * uMatch * ${MATCH.toFixed(2)};
        vec3 toEye = normalize(vViewPosition);
        look = uCloud * (1.0 + ${FEATHER_DETAIL.toFixed(2)} * (2.0 * smoothstep(0.03, 0.45, featherL) - 1.0));
        vec2 vu = vMapUv * ${VARY_SCALE.toFixed(1)};
        float vb = (eNoise(vu) * 0.65 + eNoise(vu * 2.7 + 17.0) * 0.35) * 2.0 - 1.0; // -1 … 1
        float vh = eNoise(vu * 0.8 + 41.0) * 2.0 - 1.0;
        look *= (1.0 + ${VARY_BRIGHT.toFixed(2)} * vb) * vec3(1.0 + ${VARY_HUE.toFixed(2)} * vh, 1.0, 1.0 - ${VARY_HUE.toFixed(2)} * vh);
        {
          // Each feather its own shade of it (on the body, small patches the size of feathers).
          float eb = ${isWing ? 'fract(vFeather * 7.0)' : 'eNoise(vMapUv * vec2(64.0, 40.0))'} * 2.0 - 1.0;
          float eh = ${isWing ? 'fract(vFeather * 23.0)' : 'eNoise(vMapUv * vec2(50.0, 34.0) + 73.0)'} * 2.0 - 1.0;
          look *= (1.0 + ${EACH_BRIGHT.toFixed(2)} * eb) * vec3(1.0 + ${EACH_HUE.toFixed(2)} * eh, 1.0, 1.0 - ${EACH_HUE.toFixed(2)} * eh);
        }
        look += uSunCol * pow(max(dot(-toEye, uSunV), 0.0), ${SHINE_SHARP.toFixed(1)}) * ${(isWing ? SHINE : SHINE * 0.4).toFixed(2)} * (1.0 - uOpen); // (the sky's own colour has the sun's glow in it)
        look *= 1.0 + ${RIM.toFixed(2)} * pow(1.0 - abs(dot(normal, toEye)), 3.0);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, look, under);
      }`)
        // The sky has no haze over it: nor have feathers painted as sky.
        .replace('#include <fog_fragment>', '#include <fog_fragment>\n      gl_FragColor.rgb = mix(gl_FragColor.rgb, look, under * uOpen);');
    };
    m.customProgramCacheKey = () => (isWing ? 'eagle-each-wing' : 'eagle-each');
  }
  if (isWing) {
    m.alphaTest = 0.5; // the feather sheet's cut-out edges
    m.side = THREE.DoubleSide;
  }
  m.needsUpdate = true;
  return m;
}

const WING_BONE = /_(Clav|Humerus|Ulna|Aula|PF\d|Pollex|SF\d)_bone\./;

/** One of the eagle's clips, starting at 0 (each was cut from one long take and still has its place in it). */
function clipNamed(animations, name) {
  const c = animations.find((a) => a.name === name).clone();
  let t0 = Infinity;
  for (const tr of c.tracks) t0 = Math.min(t0, tr.times[0]);
  for (const tr of c.tracks) tr.shift(-t0);
  c.resetDuration();
  return c;
}

/** The stoop: the glide, with the wings folded to the body as they are when standing. */
function makeStoop(animations) {
  const glide = clipNamed(animations, 'glide');
  const idle = clipNamed(animations, 'idle');
  const tracks = glide.tracks.map((tr) => {
    if (!WING_BONE.test(tr.name)) return tr;
    const src = idle.tracks.find((s) => s.name === tr.name);
    if (!src) return tr;
    const n = src.getValueSize();
    const v = Array.from(src.values.slice(0, n));
    return new tr.constructor(tr.name, [0, glide.duration], [...v, ...v]);
  });
  return new THREE.AnimationClip('stoop', glide.duration, tracks);
}

const BODY_AT = new THREE.Vector3(0, 3.1, 1); // the middle of its body, from its origin

function HawkModel() {
  const { scene, animations } = useGLTF(MODEL_URL);
  const group = useRef();
  const inst = useMemo(() => {
    const model = skippable(cloneSkinned(scene));
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false;
      const eye = /Eye/.test(o.material.name);
      if (/Feathers/.test(o.material.name)) o.geometry = numberFeathers(o.geometry);
      o.material = eagleMaterial(o.material, /Feathers/.test(o.material.name), eye);
      // (The file leaves this out, which means solid metal: with nothing to reflect, it went black at night.)
      if (!eye) o.material.metalness = 0;
      if (eye) {
        // Which of its vertices are eyes: those carried by the head (the rest are talons).
        const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
        const bones = o.skeleton ? o.skeleton.bones : [];
        const a = new Float32Array(si ? si.count : 0);
        for (let i = 0; i < a.length; i++) {
          let best = 0, w = -1;
          for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > w) { w = sw.getComponent(i, k); best = si.getComponent(i, k); }
          a[i] = /Head|Eye|Neck|Beak|Jaw/i.test(bones[best]?.name ?? '') ? 1 : 0;
        }
        o.geometry = o.geometry.clone();
        o.geometry.setAttribute('aEye', new THREE.BufferAttribute(a, 1));
        if (typeof window !== 'undefined') window.__eagleEyeVerts = [a.reduce((x, y) => x + y, 0), a.length, [...new Set(bones.map((b) => b.name))].filter((n) => /Head|Eye|Toe|Claw|Foot/i.test(n))]; // (for tests)
      }
    });
    const mixer = new THREE.AnimationMixer(model);
    const actions = {};
    // glide: soaring; flap: its wingbeat; strike: the attack (scrubbed by the closing distance).
    // On the shore: landing (scrubbed by the distance to the spot), idle, walk, takeoff.
    for (const [key, name, loop] of [['glide', 'glide', true], ['flap', 'fly', true], ['strike', 'attack', false],
      ['landing', 'landing', false], ['idle', 'idle', true], ['walk', 'walk', true], ['takeoff', 'takeoff', false]]) {
      const a = mixer.clipAction(clipNamed(animations, name));
      a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      a.clampWhenFinished = true;
      actions[key] = a;
    }
    actions.stoop = mixer.clipAction(makeStoop(animations));
    actions.glide.play();
    const bone = (n) => model.getObjectByName(n);
    const hitBones = {};
    for (const c of ['l', 'r']) for (const n of ['Humerus', 'Ulna', 'Aula-nub', 'Pollex-nub', 'PF2-nub', 'SF2-nub', 'SF3-nub']) hitBones[c + '_' + n] = bone(`eagle_${c}_${n}_bone`);
    for (const n of ['Tail-nub', 'Beak-nub']) hitBones[n] = bone(`eagle_${n}_bone`);
    // Each wing bone, as it is when folded.
    const wings = actions.stoop.getClip().tracks.filter((tr) => WING_BONE.test(tr.name) && tr.name.endsWith('.quaternion'))
      .map((tr) => ({ bone: bone(tr.name.slice(0, -11)), k: /_l_/.test(tr.name) ? 0 : 1, folded: new THREE.Quaternion().fromArray(tr.values), was: new THREE.Quaternion() })).filter((w) => w.bone);
    return { hitBones, wings, crumpled: false, model, mixer, actions, current: 'glide', wing: bone('eagle_l_Aula_bone'), toes: [bone('eagle_l_Toe_bone'), bone('eagle_r_Toe_bone')] };
  }, [scene, animations]);

  useEffect(() => {
    if (new URLSearchParams(location.search).has('debug')) { window.hawk = HAWK; window.hawkStep = step; window.hawkInst = inst; window.hawkThreat = THREAT; window.cloudDepth = cloudDepth; window.cloudField = CLOUD_FIELD; window.hawkPlan = planRun; window.hawkShore = { findShore, clearSpot, landAt }; window.hawkGlow = { uDown: under.uDown, uSunV: under.uSunV, now: CLOUD_COL, goal: cloudGoal, sun: SUN_COL, match: under.uMatch, near: CLOUD_NEAR, sky: SKY_BEHIND, open, underCol: UNDER_COL }; window.worldTimeH = WORLD_TIME; window.sunDir = SUN_DIR; }
    return () => {
      inst.mixer.stopAllAction();
      if (THREAT.mouth.owner === HAWK) THREAT.mouth.active = false;
    };
  }, [inst]);

  useFrame(({ camera }, frameDt) => {
    const g = group.current;
    if (!g) return;
    if (!H.placed) {
      if (!THREAT.player) return;
      place(THREAT.player);
    }
    if (THREAT.paused) return;
    // No hawk in the new world (user): it waits, as it was, while the bird is there.
    if (WORLDS.bird !== WORLD_A) { THREAT.hawkNear = 0; THREAT.hawkEdge.a = 0; inst.model.userData.skip = true; return; } // (still: its bones not placed again)
    H.cam.copy(camera.position);
    H.camRight.setFromMatrixColumn(camera.matrixWorld, 0);
    const dt = Math.min(frameDt, 0.1);
    const n = Math.max(1, Math.ceil(dt / (1 / 60)));
    for (let i = 0; i < n; i++) step(dt / n);

    // Facing: along its flight (levelled out in the flare), banked into its turns.
    const up = upAt(H.pos, t.up);
    const f = t.f.copy(H.dir).normalize();
    const hovering = H.mode === 'wait' && H.low && H.timer < H.hoverFor;
    H.rear += ((hovering ? 0.6 : 0) - H.rear) * (1 - Math.exp(-3 * dt));
    if (H.rear > 0.01) f.addScaledVector(up, H.rear).normalize(); // (hovering: reared up, beating against its own weight)
    if (H.mode === 'carry') {
      // Rearing up to haul the weight, its body steady while its path heaves.
      flatten(f, up).normalize().addScaledVector(up, CARRY_REAR * THREE.MathUtils.smoothstep(H.timer, 0.2, 1.4)).normalize();
    }
    const grounded = H.mode === 'perch' || (H.mode === 'takeoff' && H.timer < TAKEOFF_LIFT);
    const grabbing = H.mode === 'strike' || (H.mode === 'swoop' && H.strikeP > 0);
    if (grabbing) {
      const v = f.dot(up);
      f.addScaledVector(up, -v * 0.7).normalize();
    }
    if (grounded) f.addScaledVector(up, -f.dot(up)).normalize(); // standing upright
    t.x.crossVectors(up, f);
    if (t.x.lengthSq() < 1e-6) t.x.copy(H.lastX);
    t.x.normalize();
    H.lastX.copy(t.x);
    t.y.crossVectors(f, t.x);
    t.m.makeBasis(t.x, t.y, f);
    t.q.setFromRotationMatrix(t.m);
    let turn = 0;
    if (H.hasPrev) turn = -t.c.copy(H.prevF).applyQuaternion(t.q2.copy(t.q).invert()).x / dt;
    H.prevF.copy(f);
    H.hasPrev = true;
    H.turn += (THREE.MathUtils.clamp(turn, -4, 4) - H.turn) * (1 - Math.exp(-6 * dt));
    const rollGoal = H.mode === 'stoop' || H.mode === 'reel' || grounded ? 0 : THREE.MathUtils.clamp(-Math.atan((H.speed * H.turn) / 9.8), -0.9, 0.9);
    H.roll += (rollGoal - H.roll) * (1 - Math.exp(-5 * dt));
    t.q.multiply(t.q2.setFromAxisAngle(t.c.set(0, 0, 1), H.roll));
    g.position.copy(H.pos);
    balance(dt);
    if (Math.abs(H.reel.tip) + Math.abs(H.reel.nose) > 1e-3) {
      // Off balance: over about the middle of its body, not its feet.
      g.position.add(t.c.copy(BODY_AT).applyQuaternion(t.q));
      t.q.multiply(t.q2.setFromAxisAngle(t.c.set(1, 0, 0), H.reel.nose)).multiply(t.q2.setFromAxisAngle(t.c.set(0, 0, 1), -H.reel.tip));
      g.position.sub(t.c.copy(BODY_AT).applyQuaternion(t.q));
    }
    g.quaternion.copy(t.q);
    under.uDown.value.set(0, -1, 0).applyQuaternion(t.q).transformDirection(camera.matrixWorldInverse);
    under.uSunV.value.copy(SUN_DIR).transformDirection(camera.matrixWorldInverse);
    if (HAWK_DEBUG) window.camera = camera; // (for tests)
    {
      // The sunlight through the wings: white by day, warm low in the sky, none at night.
      const sunH = upAt(H.pos, t.c4).dot(SUN_DIR);
      const day = THREE.MathUtils.smoothstep(sunH, -0.06, 0.22);
      const gold = 1 - THREE.MathUtils.smoothstep(sunH, 0, 0.95);
      SUN_COL.setRGB(1, THREE.MathUtils.lerp(0.95, 0.6, gold), THREE.MathUtils.lerp(0.88, 0.3, gold)).multiplyScalar(day);
    }
    cloudAt.t += dt;
    if (cloudAt.t >= CLOUD_LOOK && cloudColourNear(H.pos, camera.position, t.col)) {
      cloudAt.t = 0;
      cloudGoal.copy(t.col);
      open.goal = cloudDepth(H.pos, t.c.copy(H.pos).addScaledVector(up, ABOVE_LOOK)) < ABOVE_CLOUD ? 1 : 0;
      matchGoal.v = open.goal || 1 - THREE.MathUtils.smoothstep(CLOUD_NEAR.dist, MATCH_NEAR, MATCH_FAR);
    }
    CLOUD_COL.lerp(cloudGoal, 1 - Math.exp(-dt / CLOUD_BLEND));
    open.v += (open.goal - open.v) * (1 - Math.exp(-dt / CLOUD_BLEND));
    under.uOpen.value = open.v;
    UNDER_COL.copy(CLOUD_COL).lerp(skyColour(t.c.copy(H.pos).sub(camera.position).normalize(), SKY_BEHIND), open.v);
    under.uMatch.value += (matchGoal.v - under.uMatch.value) * (1 - Math.exp(-dt / CLOUD_BLEND));
    H.quat.copy(t.q);
    // Low over the land, its wings' wind lays the grass aside under it (leafSway.js).
    {
      upAt(H.pos, t.c);
      const ground = groundR(t.c), low = radius(H.pos) - ground;
      const hard = low < GRASS_WIND[1] ? 1 - THREE.MathUtils.smoothstep(low, GRASS_WIND[0], GRASS_WIND[1]) : 0;
      if (hard > 0) {
        t.c.multiplyScalar(ground).add(PLANET.center);
        t.a.copy(t.c).addScaledVector(H.dir, 3);
        t.c.addScaledVector(H.dir, -3);
      }
      pressGrass('hawk', t.a, t.c, GRASS_REACH, hard);
    }
    for (const m of eagleEyes) m.emissiveIntensity = THREE.MathUtils.lerp(EYE_DAY, EYE_NIGHT, THREE.MathUtils.smoothstep(GLOW.night, 0.2, 0.9));

    // How close the chase has come (the screen's edges darken with it).
    let near = 0;
    if (H.mode === 'stalk') near = 0.15;
    else if (H.mode === 'position' || H.mode === 'line') near = 0.35;
    else if (H.mode === 'swoop' && !H.hit) near = 0.9;
    else if (H.mode === 'stoop') near = 0.8;
    else if (H.mode === 'strike' && !H.hit) near = 1;
    THREAT.hawkNear += (near - THREAT.hawkNear) * (1 - Math.exp(-3 * dt));
    // Coming at the bird from off the screen: which side it's on (that edge darkens: App.jsx ThreatEdge).
    const view = t.c.copy(H.pos).applyMatrix4(camera.matrixWorldInverse);
    const tanV = Math.tan((camera.fov * Math.PI) / 360);
    const off = view.z > 0 || Math.abs(view.x) > -view.z * tanV * camera.aspect || Math.abs(view.y) > -view.z * tanV;
    // In the picture, behind the bird in flight and after it: now the guide may say to dive (App.jsx, the
    // first time; user: not before).
    const B = THREAT.player;
    const chasing = !!B && !B.ground && !B.under && !B.caught && !B.broken && (H.mode === 'position' || H.mode === 'stoop' || (H.mode === 'strike' && !H.hit))
      && view.z < 0 && Math.abs(view.x) < -view.z * tanV * camera.aspect * 0.9 && Math.abs(view.y) < -view.z * tanV * 0.9
      && B.vel.length() > 4 && H.pos.distanceTo(B.pos) < CHASE_SEEN
      && t.a.copy(H.pos).sub(B.pos).normalize().dot(B.vel) < -0.5 * B.vel.length() && H.vel.dot(B.vel) > 0;
    H.chaseT = chasing ? H.chaseT + dt : 0;
    if (H.chaseT > 0.15) window.dispatchEvent(new CustomEvent('hawk-chase'));
    const edge = THREAT.hawkEdge;
    edge.a += ((off ? near : 0) - edge.a) * (1 - Math.exp(-2.5 * dt));
    const len = Math.hypot(view.x, view.y) || 1;
    const follow = 1 - Math.exp(-5 * dt);
    edge.x += (view.x / len - edge.x) * follow;
    edge.y += (view.y / len - edge.y) * follow;

    // Its wings: gliding, beating, folded in the stoop, flared with the feet forward in the strike,
    // beating heavily with a catch.
    const landing = H.mode === 'shore' && H.shore?.landT >= 0;
    let want = 'glide', rate = 1, fade = 0.4;
    if (H.mode === 'stoop' && H.timer > TELL_TIME * 0.4) { want = 'stoop'; fade = 0.35; }
    else if (H.mode === 'swoop' && !grabbing) { if (H.timer > 0.2 && H.run.m > 34) { want = 'stoop'; fade = 0.3; } }
    else if (grabbing) { want = 'strike'; rate = 0; fade = 0.15; }
    else if (H.mode === 'carry') { want = 'flap'; rate = THREE.MathUtils.lerp(1.7, 1.25, THREE.MathUtils.smoothstep(H.timer, 0.5, 3)); fade = 0.15; } // (frantic at first, then a hard steady beat)
    else if (landing) { want = 'landing'; rate = 0; fade = 0.15; }
    else if (H.mode === 'perch') { if (H.speed > 0.1) { want = 'walk'; rate = Math.max(H.speed / WALK_SPEED, H.shore && H.shore.stepping && !H.shore.walkTo ? 0.45 : 0); fade = 0.3; } else { want = 'idle'; fade = 0.4; } }
    else if (H.mode === 'takeoff') { want = 'takeoff'; fade = 0.2; }
    else if (H.mode === 'reel') { want = 'flap'; rate = H.reel.right < 0 ? 2.1 : 1.6; fade = 0.12; } // (frantic)
    else if (H.flapping) { want = 'flap'; rate = hovering ? 1.35 : 0.9; fade = 0.3; }
    const a = inst.actions[want];
    a.setEffectiveTimeScale(rate);
    if (inst.current !== want) {
      a.reset().play();
      inst.actions[inst.current].crossFadeTo(a, fade, false);
      inst.current = want;
    }
    if (want === 'strike') a.time = H.strikeP * ATTACK_REACH;
    if (want === 'landing') a.time = Math.min(H.shore.landT, LAND_TIME);
    if (inst.crumpled) inst.wings.forEach((w) => w.bone.quaternion.copy(w.was));
    // (Out of sight, and away from the bird: not animated, its bones not placed (2026-12-26, speed). Placed here,
    // and not again as the scene is drawn.)
    const seen = grounded || grabbing || H.mode === 'carry' || H.mode === 'strike' || H.mode === 'stoop' || H.mode === 'swoop' || H.mode === 'reel' || (!!B && H.pos.distanceTo(B.pos) < 60) || inView(camera, WORLD_A, H.pos, 12);
    if (seen) inst.mixer.update(dt);
    // A struck wing, folding up.
    inst.crumpled = H.crumple[0] > 0.01 || H.crumple[1] > 0.01;
    if (inst.crumpled) inst.wings.forEach((w) => { w.was.copy(w.bone.quaternion); w.bone.quaternion.slerp(w.folded, H.crumple[w.k]); });

    // Where its talons are now (for the strike, and to hold the catch).
    g.visible = seen;
    // (Its bones placed here, once: Still.jsx skippable, as the crocodiles'. Unseen, only the model's own place.)
    inst.model.userData.fresh = false; inst.model.userData.skip = !seen;
    g.updateMatrixWorld(true);
    if (seen) inst.model.userData.fresh = true;
    divebombed(g, inst, dt);
    // How hard its wings are pushing down (-1 … 1): a laden hawk rises on each downstroke.
    if (inst.wing && dt > 1e-4) {
      const h = inst.wing.getWorldPosition(t.a).sub(H.pos).dot(t.y);
      if (H.wingH != null) H.heave += (THREE.MathUtils.clamp((H.wingH - h) / dt / 25, -1, 1) - H.heave) * (1 - Math.exp(-12 * dt));
      H.wingH = h;
    }
    const [l, r] = inst.toes;
    if (l && r) {
      l.getWorldPosition(t.a);
      r.getWorldPosition(t.b);
      H.talonOff.copy(t.a).add(t.b).multiplyScalar(0.5).sub(H.pos);
      // Standing, its toes this far above its origin: it is set that far below the ground's level.
      if (grounded) H.standOff += (H.talonOff.dot(up) - H.standOff) * (1 - Math.exp(-8 * dt));
    }

    // The catch, held in its talons, hanging just below them (the player places the bird there).
    const mouth = THREAT.mouth;
    if (H.mode === 'carry' && H.prey && THREAT.player === H.prey) {
      mouth.pos ??= new THREE.Vector3();
      mouth.quat ??= new THREE.Quaternion();
      mouth.pos.copy(H.pos).add(H.talonOff).addScaledVector(t.y, -0.7);
      mouth.quat.copy(t.q);
      mouth.active = true;
      mouth.owner = HAWK;
    } else if (mouth.active && mouth.owner === HAWK) mouth.active = false;
  });

  return (
    <>
      <group ref={group}>
        <group scale={SCALE}>
          <primitive object={inst.model} />
        </group>
      </group>
    </>
  );
}

export default function Hawk() {
  return (
    <Suspense fallback={null}>
      <HawkModel />
      <LoadedMark name="hawk" />
    </Suspense>
  );
}
