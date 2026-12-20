// The crocodiles. The first is a hunter that always knows where the bird is and always goes after
// it, unless the bird is in water another crocodile has: then it makes for empty water of its own and
// roams there until the bird comes out. A second hunter, just like it, has water of its own; only
// one of the two hunts at a time, whichever is nearer the bird (see activeHunter), while the other
// roams its water. The second wanders
// its water slowly and knows nothing of the bird until it sees it (within SIGHT, 10 m, inside its
// field of view, or right beside it); then it follows it, slowly and calmly, at half the others' pace, and if it loses sight of the bird
// it makes for where it last saw it and looks a while before wandering off again. The third, 2.64 times
// their size, keeps to the largest body of water, waiting on the bottom at its deepest point; each
// time the bird lands in that water it may (three times in ten) come after it, fully under the water
// (unseen until it bursts up to strike), anywhere in the pool and up to 5 m out of it on land;
// while it's raining there, or when the bird is among the reeds of its marsh, or in its narrow cone
// of vision (20°, out to 60 m), it always does. Catching the bird, it takes it calmly down to its nest.
// The rest, the guards, start at posts on land (places.js): each hunts the bird as the hunter does, but only
// while the bird is within GUARD_RANGE (50 m) of the guard, wherever it is; once the bird gets away, it walks back to its post.
// Every one of them, hunting the bird in the water, goes fully under the whole way and bursts up from below to strike.
// A hunter starts in the middle of a cove, and from there it stalks the bird wherever it goes: swimming fully under, wading,
// walking over land. Slow and patient while far off, it gathers speed as it closes in, and in
// striking range it makes up its mind: half the time it strikes (a lunge and a snap of the jaws:
// the bird is eaten if it's within reach), otherwise it holds still and watches a few seconds and
// decides again. Under a bird flying high it waits. A bird that flies off fast enough gets away.
// The model is a rigged crocodile (converted GLB: ten clips, played in place; see the commit notes).
import { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF, useTexture } from '@react-three/drei';
import { LoadedMark } from './loaded.js';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { PLANET, SEA, rng, WORLD_TIME, startDirection } from './world.js';
import { FLORA } from './flora.js';
import { rainAt } from './weather.js';
import { THREAT } from './threats.js';
import { POOL, POOL2, giantWater, inMarsh } from './pool.js';
import { HUNTER_START, GUARD_POSTS, GUARD_RANGE } from './places.js'; // (chosen by the user)
import { emitSplash } from './Feathers.jsx';
import { crocBody, CROC_BODY_N } from './wake.js';
import { GLOW } from './glow.js';
import { pressGrass } from './leafSway.js';

const BASE = import.meta.env.BASE_URL;
const MODEL_URL = `${BASE}models/crocodile.glb`;
const COUNT = 3; // homes in the water: the hunter's (unused: it starts at HUNTER_START), the wanderer's, the second hunter's
const SCALE = 0.0225; // the model is in cm and 4.2 m long: ×2.25 makes a 9.5 m crocodile (a monster)
const R = PLANET.radius + SEA; // the water's surface, from the planet's centre

/* ---------- Behaviour ---------- */
const LOW = 4; // m above the ground or water under it: the bird is "low", within reach
const RECONSIDER = 3; // s: after letting the bird be, it holds still and watches this long
// The wanderer: what it can see, how long it remembers, how it roams.
const SIGHT = 10; // m: the wanderer pays the bird no mind farther off than this
const FOV = THREE.MathUtils.degToRad(120); // its field of view, all told
const FEEL = 4; // m: a bird this close it notices whichever way it faces
const GIANT_FOV = THREE.MathUtils.degToRad(20); // the giant's cone of vision, all told (10° either side of its heading)...
const GIANT_SIGHT = 60; // m: ...out to this far: a bird in it, it always hunts
const MEMORY = 5; // s: after losing sight of the bird it hunts where it last saw it this long
const WANDER_SWIM = 1.5; // m/s
const CALM = 0.5; // the wanderer moves at this fraction of the others' speeds (but for the snap), and never rushes
const WANDER_HOP = [15, 45]; // m: how far each leg of its wandering goes
const STALK_SWIM = 1.4; // m/s: creeping up on the bird in the water, eyes just out...
const STALK_WALK = 1.1; // ...and on land (the walk's own pace)
const STALK_FAR = 15; // m: from this close to a low bird it gathers speed...
const SPRINT_SWIM = 9; // m/s: ...to a burst over the last few metres
const SPRINT_RUN = 6; // ...or a run on land
const WAIT_UNDER = 4.5; // m: under a high bird it stops this close and waits
const LUNGE_RANGE = 6; // m: close enough to lunge
const LUNGE_PACE = 1; // the lunge plays at this pace (1: the clips' own)
const BITE_AT = 0.55 / LUNGE_PACE; // s into the lunge: the jaws snap shut (both bites)
// The catch: only if its jaws really close on the bird, the bird's middle within BITE_REACH of
// them across the ground and BITE_HEIGHT above or below; and even then one snap in five misses.
const BITE_REACH = 0.8; // m
const BITE_HEIGHT = 0.6; // m
const BIRD_MIDDLE = 0.35; // m above the bird's feet
const MISS = 0.2; // of snaps that reach the bird, this many still miss...
const GIANT_MISS = 0.05; // ...but the giant's
const JAW_LIFT = 0; // m its jaws rise as they shut (at the others' size): it aims that much low (none, since it no longer rears)
const AIM_SLIDE = 3; // m/s: how fast it can shift sideways (and up or down) as it lunges, to bring its jaws onto the bird
const AIM_DROP = 8; // m/s: how fast it can bring its jaws up or down as it lunges (the head dips quicker than the body slides)
const GIANT_PACE = 0.5; // the giant swims at this fraction of the others' speeds (but for the lunge)
// Roused, the giant doesn't strike at once (with its reach it could from 16 m): it notices the bird,
// still, turning to it, for GIANT_NOTICE, then comes at it for at least GIANT_APPROACH before it may lunge.
const GIANT_NOTICE = 1.5; // s
const GIANT_APPROACH = 2.5; // s
const REST = 2.5; // s after a lunge before it hunts again
const CARRY_SWIM = 5, CARRY_RUN = 5.5; // m/s: making off with its catch
const SWIM_DEPTH = 1.35; // m of water: deeper than this it swims, shallower it walks on the bottom
const LURK_Y = -1.12; // m: the model's origin below the surface while stalking (eyes just out)
const SWIM_Y = -0.98; // ...while swimming hard
const STALK_SINK = 0.85; // m: stalking, it sinks this much more...
const STRIKE_Y = LURK_Y - 0.5 * STALK_SINK; // m: striking in the water, its body stays this low (back just under), and it reaches up with its head
const STRIKE_TILT = 0.6; // rad: the most it tilts its head and front up to bring its jaws onto a bird above them
const DIVE = 1.1; // m: fully under, it rides this much deeper than its usual level (and level, not nose up)
const DIVE_DEPTH = 3.2; // m of water it needs to go fully under (at the others' size)
const POSTURE_TIME = [8, 20]; // s: how long it keeps to one way of swimming before choosing again
const STALK_PITCH = 0.32; // rad: ...nose up, so only its head is out: back and tail under the water
const SNOUT = 4.5; // m ahead of the origin: the snout (scaled)
// Its outline at the waterline (for the foam): cross-sections down its length, snout to tail tip,
// each on a bone (and, for the snout, a set distance along the head: cm in the rest pose).
const SECTIONS = [['Head_1', 192], ['Head_1', 160], ['Head_1'], ['Neck_1'], ['Spine3_1'], ['Spine2_1'], ['Spine1_1'], ['Spine_1'],
  ...Array.from({ length: 10 }, (_, i) => [`Tail${String(i + 1).padStart(2, '0')}_1`]), ['Tail10_1', -224]];
const TRUNK = /Spine|Tail|Neck|Head|Pelvis|Jaw|CG/; // the body's own bones (not the legs')

/**
 * Each cross-section's middle (fixed to its bone) and its half-width and half-height, from the
 * body's vertices near it in the rest pose (legs left out: vertices that follow mostly a leg bone).
 */
function crossSections(root, scale) {
  root.updateMatrixWorld(true);
  let body = null;
  root.traverse((o) => { if (o.isSkinnedMesh && /Body/.test(o.name)) body = o; });
  const pos = body.geometry.attributes.position, si = body.geometry.attributes.skinIndex, sw = body.geometry.attributes.skinWeight;
  const bones = body.skeleton.bones;
  const trunk = new Uint8Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    let best = 0, bw = -1;
    for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > bw) { bw = sw.getComponent(i, k); best = si.getComponent(i, k); }
    trunk[i] = TRUNK.test(bones[best].name) ? 1 : 0;
  }
  const v = new THREE.Vector3();
  return SECTIONS.map(([name, z]) => {
    const bone = root.getObjectByName(name);
    const at = bone.getWorldPosition(new THREE.Vector3());
    const zz = z ?? at.z;
    let hw = 0, top = -Infinity, bot = Infinity;
    for (let i = 0; i < pos.count; i++) {
      if (!trunk[i]) continue;
      v.fromBufferAttribute(pos, i);
      if (Math.abs(v.z - zz) > 9) continue;
      hw = Math.max(hw, Math.abs(v.x)); top = Math.max(top, v.y); bot = Math.min(bot, v.y);
    }
    if (!(top > bot)) { hw = 2; top = at.y + 2; bot = at.y - 2; } // (the very tip: a sliver)
    const mid = bone.worldToLocal(new THREE.Vector3(0, (top + bot) / 2, zz));
    return { bone, mid, hw: hw * scale, hh: ((top - bot) / 2) * scale };
  });
}
// The land gaits, in m/s at their own pace (the clip's stride, scaled): played faster or slower to match.
const WALK_PACE = 1.69, TROT_PACE = 4.6, RUN_PACE = 8.4;

const depthAt = (dir) => SEA - PLANET.height(dir);

const SHORE_SPOTS = []; // every shallow spot by a shore: where a crocodile can start (see relocate)

/** Spots in the middle of a stretch of water near land, well apart. */
function crocHomes() {
  const r = rng(9191);
  const cands = [];
  const N = 6000;
  const golden = Math.PI * (3 - Math.sqrt(5));
  const d = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    const y = 1 - ((i + 0.5) / N) * 2, ring = Math.sqrt(1 - y * y), th = golden * i;
    d.set(Math.cos(th) * ring, y, Math.sin(th) * ring);
    const depth = SEA - PLANET.height(d);
    if (depth < 1.2 || depth > 3.5) continue; // (a shore spot to start from: see toMiddle)
    // Land within about 8 m.
    t1.set(0, 1, 0).cross(d);
    if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0).cross(d);
    t1.normalize();
    t2.crossVectors(d, t1);
    let shore = false;
    for (let k = 0; k < 8 && !shore; k++) {
      const a = (k / 8) * Math.PI * 2;
      q.copy(d).addScaledVector(t1, Math.cos(a) * 0.08).addScaledVector(t2, Math.sin(a) * 0.08).normalize();
      if (PLANET.height(q) > SEA + 0.2) shore = true;
    }
    if (shore && !POOL.inside(d)) cands.push(d.clone()); // (the giant's pool is its own)
  }
  SHORE_SPOTS.push(...cands);
  const homes = [];
  while (cands.length && homes.length < COUNT) {
    const c = cands.splice(Math.floor(r() * cands.length), 1)[0];
    if (homes.every((h) => h.angleTo(c) > 0.55 && POOL.body(toMiddle(h)) !== POOL.body(toMiddle(c)))) homes.push(c);
  }
  return homes.map(toMiddle).filter((h) => !POOL.inside(h)); // (the first is never used: the hunter starts at HUNTER_START)
}

/**
 * From a spot by the shore to the middle of its stretch of water: on a 1 m grid around it, each
 * water cell's distance to the nearest land; then uphill on that, to the point farthest from every
 * shore (the middle of the cove or lake, not of the open sea beyond).
 */
function toMiddle(spot) {
  const n = 30, size = 2 * n + 1, at = (i, j) => (j + n) * size + (i + n);
  const t1 = new THREE.Vector3(0, 1, 0).cross(spot);
  if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0).cross(spot);
  t1.normalize();
  const t2 = new THREE.Vector3().crossVectors(spot, t1);
  const dirOf = (i, j) => spot.clone().multiplyScalar(PLANET.radius).addScaledVector(t1, i).addScaledVector(t2, j).normalize();
  // Distance to land (water shallower than 0.3 m counts as shore), spreading out from the land.
  const dist = new Float32Array(size * size).fill(1e9), queue = [];
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
    if (depthAt(dirOf(i, j)) <= 0.3) { dist[at(i, j)] = 0; queue.push(i, j); }
  }
  for (let h = 0; h < queue.length; h += 2) {
    const i = queue[h], j = queue[h + 1], d0 = dist[at(i, j)];
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const a = i + di, b = j + dj;
      if ((!di && !dj) || Math.abs(a) > n || Math.abs(b) > n) continue;
      const d = d0 + (di && dj ? Math.SQRT2 : 1);
      if (dist[at(a, b)] > d) { dist[at(a, b)] = d; queue.push(a, b); }
    }
  }
  let i = 0, j = 0;
  for (let step = 0; step < 4 * n; step++) {
    let bi = i, bj = j;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const a = i + di, b = j + dj;
      if (Math.abs(a) < n && Math.abs(b) < n && dist[at(a, b)] > dist[at(bi, bj)]) { bi = a; bj = b; }
    }
    if (bi === i && bj === j) break;
    i = bi; j = bj;
  }
  return dirOf(i, j);
}

const X_AXIS = new THREE.Vector3(1, 0, 0);
const tangent = (v, up) => v.addScaledVector(up, -v.dot(up)).normalize();

const ALL_CROCS = []; // (set by <Crocodiles />)

const HOMES = crocHomes();
export const CROC_HOMES = [HUNTER_START, ...HOMES.slice(1)]; // the hunter, the wanderer, the second hunter
if (typeof window !== 'undefined') window.crocHomes = () => CROC_HOMES.map((d) => d.clone().multiplyScalar(R)); // (for tests)

/**
 * Where c may go. One crocodile to a body of water: the giant only within its pool (anywhere in it,
 * shallows too) or up to 5 m out of it on land; the others never into it, nor into water another
 * crocodile is in. (Land is open to them.)
 */
function mayGo(c, dir) {
  if (c.kind === 'giant') return c.pool.near(dir);
  const b = POOL.body(dir);
  if (b < 0 || b === POOL.body(c.dir)) return !giantWater(b);
  return !giantWater(b) && !taken(b, c);
}
/** The nearest empty water for c (not the giant's, nobody else's): its middle, as c.target. */
function emptyWater(c) {
  const near = SHORE_SPOTS.map((p) => ({ p, a: p.angleTo(c.dir) })).sort((x, y) => x.a - y.a);
  const tried = new Set();
  for (const { p } of near) {
    const b = POOL.body(p);
    if (b < 0 || giantWater(b) || tried.has(b)) continue;
    tried.add(b);
    if (taken(b, c)) continue;
    const middle = toMiddle(p);
    c.target.copy(POOL.body(middle) === b ? middle : p);
    return true;
  }
  return false;
}
/** Whether another crocodile is in body of water b (or has it as its home). */
function taken(b, c) {
  return ALL_CROCS.some((o) => o !== c && (POOL.body(o.dir) === b || POOL.body(o.home) === b));
}
/** Whether the way ahead (along `way`, a few body lengths) is all somewhere c may go. */
function clearAhead(c, way) {
  const p = new THREE.Vector3();
  for (let m = 2; m <= 8; m += 2) if (!mayGo(c, p.copy(c.dir).addScaledVector(way, (m * c.size) / R).normalize())) return false;
  return true;
}
const GIANT = 2.64; // the pool's crocodile: this many times the others' size
const HOMEWARD = 0.9; // m/s: the giant's unhurried swim home to its nest with a catch
const PURSUE_CHANCE = 0.3; // each time the bird lands in its pool (in the rain, or among the marsh reeds: always)
const STORMY = 0.3; // rain this heavy over the pond (0 … 1) and it hunts anything in it
const NEW_WATER = 0.6; // rad (60 m): a fresh start is at least this far from where it was...
const CLEAR_OF_BIRD = 0.4; // ...and this far from the bird

/** A fresh start somewhere else: the middle of another stretch of water, away from the bird. */
function relocate(c, birdDir) {
  for (let k = 0; k < 60; k++) {
    const spot = SHORE_SPOTS[Math.floor(c.r() * SHORE_SPOTS.length)];
    if (spot.angleTo(c.dir) < NEW_WATER || (birdDir && spot.angleTo(birdDir) < CLEAR_OF_BIRD)) continue;
    if (ALL_CROCS.some((o) => o !== c && spot.angleTo(o.dir) < NEW_WATER)) continue;
    const home = toMiddle(spot);
    if (c.kind !== 'giant' && (giantWater(POOL.body(home)) || taken(POOL.body(home), c))) continue; // (water of its own)
    c.home = home;
    c.dir.copy(c.home);
    c.heading.set(c.r() - 0.5, c.r() - 0.5, c.r() - 0.5);
    tangent(c.heading, c.dir);
    c.tilt.copy(c.dir);
    c.base = undefined;
    c.speed = 0;
    c.y = LURK_Y;
    c.mode = 'rest'; c.timer = 0; c.prey = null;
    c.memory = 0; c.sees = false; c.wanderT = 0; c.pause = 0;
    return true;
  }
  return false;
}

/** The wanderer's next spot: somewhere off across water it can swim (and on land, back to its own water). */
function pickWander(c, swimming) {
  c.wanderT = 60; // (giving up on it after a while: set to suit the distance below)
  if (swimming) {
    const t = new THREE.Vector3(), mid = new THREE.Vector3();
    for (let k = 0; k < 16; k++) {
      t.set(c.r() - 0.5, c.r() - 0.5, c.r() - 0.5);
      tangent(t, c.dir);
      const hop = (WANDER_HOP[0] + c.r() * (WANDER_HOP[1] - WANDER_HOP[0])) / R;
      const spot = c.dir.clone().addScaledVector(t, hop).normalize();
      // The whole way there in water deep enough to swim (checked every 3 m).
      let clear = depthAt(spot) > SWIM_DEPTH + 0.5 && mayGo(c, spot);
      for (let d = 3 / R; clear && d < hop; d += 3 / R) { mid.copy(c.dir).addScaledVector(t, d).normalize(); clear = depthAt(mid) > SWIM_DEPTH && mayGo(c, mid); }
      if (clear) { c.wander.copy(spot); c.wanderT = (hop * R) / (WANDER_SWIM * (c.kind === 'wanderer' ? CALM : 1)) * 1.5 + 5; return; }
    }
  }
  c.wander.copy(c.home);
}

/*
 * Two hunters, but only one hunts at a time: whichever is nearer the bird. The other keeps to its
 * own water. The hunt passes to the other only when it's SWITCH_MARGIN nearer (so they don't trade
 * back and forth when the bird is about halfway), and never in the middle of a strike or a catch.
 */
const SWITCH_MARGIN = 10; // m
const HUNT = { active: null };
function activeHunter(bird) {
  const hunters = ALL_CROCS.filter((o) => o.kind === 'hunter');
  if (!bird) return HUNT.active ?? hunters[0];
  const distOf = (o) => bird.angleTo(o.dir) * R;
  let near = hunters[0];
  for (const o of hunters) if (distOf(o) < distOf(near)) near = o;
  const cur = HUNT.active;
  const busy = cur && (cur.mode === 'lunge' || cur.mode === 'carry');
  if (!cur || (!busy && near !== cur && distOf(near) + SWITCH_MARGIN < distOf(cur))) HUNT.active = near;
  return HUNT.active;
}

function makeCroc(home, i, kind) {
  const r = rng(700 + i);
  const fwd = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5);
  // The hunter starts facing the bird's start, so it sets straight off toward it.
  if (i === 0) fwd.copy(startDirection(FLORA)).sub(home);
  return {
    home, r,
    dir: home.clone(), heading: tangent(fwd, home),
    kind, index: i, size: kind === 'giant' ? GIANT : 1,
    pool: kind === 'giant' ? (home === POOL2.lair ? POOL2 : POOL) : null, // (a giant's own pond)
    // stalk | watch | lunge | carry | rest | wander | lair (the giant's nest; the guard's post). The
    // second hunter starts out roaming its own water (the first is nearer the bird's start).
    mode: { hunter: i === 0 ? 'stalk' : 'wander', wanderer: 'wander', giant: 'lair', guard: 'lair' }[kind],
    pursuing: false, birdWasIn: false,
    sees: false, memory: 0, lastSeen: home.clone(), wander: home.clone(), wanderT: 0, pause: 0, target: home.clone(),
    timer: 0, bitten: false, y: LURK_Y, speed: 0, prey: null, away: new THREE.Vector3(),
    tilt: home.clone(), // its up: the ground's slope on land, straight up in the water
    land: false,
  };
}

/* ---------- Drawing ---------- */
// Its belly glows the bird's own mint green: the scales underneath, picked out by the skin's
// pattern. Faint by day, brighter at night, as the bird's feathers are.
const BELLY_GLOW = new THREE.Color('#5dffd0');
const bellyStrength = { value: 0 };
const SPECKLE = { value: 110 }; // speckles across the skin's texture, each way

/** Per vertex of the body: 1 on the underside (facing down in the rest pose) … 0 on the back and sides. */
function bellyWeights(geometry) {
  const nrm = geometry.attributes.normal, pos = geometry.attributes.position;
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  // Cut along its length into slices; in each, how low and high the body goes down its middle
  // (away from the legs).
  const BINS = 60, lo = new Float32Array(BINS).fill(Infinity), hi = new Float32Array(BINS).fill(-Infinity);
  const bin = (z) => Math.min(BINS - 1, Math.max(0, Math.floor(((z - min.z) / (max.z - min.z)) * BINS)));
  const mid = (max.x - min.x) * 0.08, cx = (max.x + min.x) / 2;
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(pos.getX(i) - cx) > mid) continue;
    const b = bin(pos.getZ(i));
    lo[b] = Math.min(lo[b], pos.getY(i)); hi[b] = Math.max(hi[b], pos.getY(i));
  }
  const w = new Float32Array(nrm.count);
  for (let i = 0; i < nrm.count; i++) {
    const b = bin(pos.getZ(i));
    // Facing down, and low in its slice: the belly and under the jaw, not the roof of the mouth.
    const height = hi[b] > lo[b] ? (pos.getY(i) - lo[b]) / (hi[b] - lo[b]) : 0;
    w[i] = THREE.MathUtils.smoothstep(-nrm.getY(i), 0.3, 0.75) * (1 - THREE.MathUtils.smoothstep(height, 0.25, 0.4));
  }
  return w;
}

function glowingBelly(material) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBellyGlow = bellyStrength;
    shader.uniforms.uBellyColor = { value: BELLY_GLOW };
    shader.uniforms.uSpeckle = SPECKLE;
    shader.vertexShader = 'attribute float aBelly;\nvarying float vBelly;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vBelly = aBelly;');
    shader.fragmentShader = 'uniform float uBellyGlow;\nuniform vec3 uBellyColor;\nuniform float uSpeckle;\nvarying float vBelly;\n' + shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      {
        // Speckles: soft glowing dots over the skin (cells of its texture, each with its own chance,
        // place and brightness), thick down the middle of the belly and fading out up the sides, over
        // a faint even glow, and brightest on the pale scales, so they sit in the skin.
        vec2 g = vMapUv * uSpeckle;
        vec2 id = floor( g );
        vec3 h = fract( sin( vec3( dot( id, vec2( 127.1, 311.7 ) ), dot( id, vec2( 269.5, 183.3 ) ), dot( id, vec2( 419.2, 371.9 ) ) ) ) * 43758.5453 );
        float r = length( fract( g ) - 0.5 - ( h.xy - 0.5 ) * 0.35 );
        float spot = exp( -r * r * 16.0 ); // a soft glow, no hard edge
        float lit = smoothstep( h.z - 0.25, h.z + 0.25, vBelly * 0.85 ) * smoothstep( 0.02, 0.25, vBelly ); // fading in, not switching on; none off the belly
        float bright = lit * spot * ( 0.6 + 0.8 * h.x );
        // Too far off to draw them dot by dot: their average, so they never shimmer.
        float px = max( fwidth( g.x ), fwidth( g.y ) );
        bright = mix( bright, lit * 0.16, smoothstep( 0.3, 0.8, px ) );
        float skin = dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) ); // the scale's own lightness
        float glow = bright * ( 0.4 + 1.4 * skin ) + vBelly * vBelly * 0.04;
        totalEmissiveRadiance += uBellyColor * uBellyGlow * glow * 1.1;
      }`,
    );
  };
}

function useCrocModel() {
  const { scene, animations } = useGLTF(MODEL_URL);
  const [albedo, normal, rough, eye] = useTexture([
    `${BASE}models/crocodile_albedo.jpg`, `${BASE}models/crocodile_normal.jpg`, `${BASE}models/crocodile_rough.jpg`, `${BASE}models/crocodile_eye.jpg`,
  ]);
  return useMemo(() => {
    for (const t of [albedo, normal, rough, eye]) { t.anisotropy = 4; }
    albedo.colorSpace = THREE.SRGBColorSpace;
    eye.colorSpace = THREE.SRGBColorSpace;
    const skin = new THREE.MeshStandardMaterial({ map: albedo, normalMap: normal, roughnessMap: rough, roughness: 1, metalness: 0 });
    glowingBelly(skin);
    // The eyes glow a reddish yellow, two lamps on the water, day or night. (They're tiny and their
    // picture is mostly dark: it takes this much for them to bloom.)
    const eyes = new THREE.MeshStandardMaterial({ map: eye, roughness: 0.15, emissive: new THREE.Color('#ff7a14'), emissiveMap: eye, emissiveIntensity: 90 });
    scene.traverse((o) => {
      if (!o.isMesh) return;
      o.material = /Eyes/.test(o.name) ? eyes : skin;
      if (/Body/.test(o.name) && !o.geometry.attributes.aBelly) o.geometry.setAttribute('aBelly', new THREE.BufferAttribute(bellyWeights(o.geometry), 1));
      o.frustumCulled = false; // the skinned pose reaches outside the rest pose's bounds
    });
    return { scene, animations };
  }, [scene, animations, albedo, normal, rough, eye]);
}

function Croc({ croc }) {
  const { scene, animations } = useCrocModel();
  const group = useRef();
  const inst = useMemo(() => {
    const root = cloneSkinned(scene);
    const mixer = new THREE.AnimationMixer(root);
    const actions = {};
    for (const clip of animations) {
      const a = mixer.clipAction(clip);
      if (clip.name === 'bite' || clip.name === 'landbite') { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      actions[clip.name] = a;
    }
    croc.obj = root; // (for tests)
    // Where the catch is held: between the jaws, fixed to the head (worked out in the rest pose, in
    // the model's own cm), the bird crosswise, hanging on its side.
    root.updateMatrixWorld(true);
    const head = root.getObjectByName('Head');
    const mouthLocal = head.worldToLocal(new THREE.Vector3(0, 40, 160));
    const held = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)))
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 1.3));
    const holdLocal = head.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(held);
    actions.lurk.play();
    return { root, mixer, actions, current: 'lurk', head, mouthLocal, holdLocal, sections: crossSections(root, SCALE * croc.size) };
  }, [scene, animations, croc]);
  useEffect(() => () => inst.mixer.stopAllAction(), [inst]);

  const tmp = useMemo(() => ({ up: new THREE.Vector3(), to: new THREE.Vector3(), right: new THREE.Vector3(), m: new THREE.Matrix4(), next: new THREE.Vector3(), snout: new THREE.Vector3(), bird: new THREE.Vector3(), fa: new THREE.Vector3(), fb: new THREE.Vector3(), n: new THREE.Vector3(), fwd: new THREE.Vector3(), pitch: new THREE.Quaternion() }), []);

  const play = (name, rate = 1, fade = 0.3) => {
    const a = inst.actions[name];
    a.setEffectiveTimeScale(rate);
    if (inst.current === name) return;
    a.reset().play();
    inst.actions[inst.current].crossFadeTo(a, fade, false);
    inst.current = name;
  };

  useFrame((_, rawDt) => {
    if (THREAT.paused) return; // (paused with the game: frozen mid-move)
    const dt = Math.min(rawDt, 0.1);
    bellyStrength.value = 0.35 + 1.1 * GLOW.night;
    const c = croc;
    const k = c.size; // (the giant: everything about it twice as big)
    const { up, to, right, m, next, snout, bird } = tmp;
    up.copy(c.dir);
    const depth = depthAt(c.dir);
    const swimming = depth > SWIM_DEPTH * k;
    c.land = !swimming;

    // The bird: it always knows where it is. Its distance across the planet, and whether it is low
    // (near the ground or water under it).
    const p = THREAT.player;
    if (p && c.lastPlayer && p !== c.lastPlayer) {
      // The bird is back: so is the crocodile, somewhere else (the giant: back to its lair).
      if (c.kind === 'giant') { c.mode = 'lair'; c.prey = null; c.pursuing = false; c.birdWasIn = false; }
      else if (c.kind === 'guard') { c.mode = 'lair'; c.prey = null; } // (back to its post)
      else if (!relocate(c, tmp.bird.copy(p.pos).sub(PLANET.center).normalize())) { c.mode = 'rest'; c.timer = 0; c.prey = null; }
    }
    c.lastPlayer = p;
    const alive = p && !p.broken && !(p.limp > 0);
    let dist = Infinity, low = false, birdUp = 0;
    if (alive) {
      bird.copy(p.pos).sub(PLANET.center);
      const birdR = bird.length();
      bird.normalize();
      dist = bird.angleTo(c.dir) * R;
      birdUp = birdR - (PLANET.radius + Math.max(SEA, PLANET.height(bird)));
      low = birdUp < LOW;
    }

    // What it knows of the bird. The hunter always knows. The wanderer knows only what it sees,
    // and remembers where it last saw it for a while.
    let knows = alive;
    if (c.kind === 'hunter') {
      // Always after the bird, unless it's down in water another crocodile has (the giant's pool, or
      // the wanderer's): then off to empty water of its own, until the bird comes out.
      const bb = alive && low ? POOL.body(bird) : -1;
      const barred = bb >= 0 && (giantWater(bb) || taken(bb, c));
      // Only the hunter nearer the bird hunts it; the other goes back to roaming its own water.
      const mine = activeHunter(alive ? bird : null) === c;
      if (!mine && (c.mode === 'stalk' || c.mode === 'watch')) { c.mode = 'wander'; c.wanderT = 0; c.pause = 0; }
      knows = alive && !barred && mine;
      if (barred && (c.mode === 'stalk' || c.mode === 'watch')) {
        if (emptyWater(c)) c.mode = 'move';
        else { c.mode = 'wander'; c.wanderT = 0; c.pause = 0; }
      }
      if (knows && (c.mode === 'wander' || c.mode === 'move')) { c.mode = 'stalk'; c.timer = 0; }
    } else if (c.kind === 'wanderer') {
      c.sees = false;
      if (alive) {
        const eye = to.copy(c.dir).multiplyScalar((c.base ?? R) + 1).add(PLANET.center);
        const look = eye.sub(p.pos).negate(); // eye → bird
        const d3 = look.length();
        c.sees = d3 < FEEL || (d3 < SIGHT && look.dot(c.heading) > d3 * Math.cos(FOV / 2));
      }
      if (c.sees) { c.memory = MEMORY; c.lastSeen.copy(bird); } else c.memory -= dt;
      knows = alive && c.memory > 0;
      if (!c.sees && knows) { bird.copy(c.lastSeen); dist = bird.angleTo(c.dir) * R; } // making for where it saw it
      if (!knows && (c.mode === 'stalk' || c.mode === 'watch')) { c.mode = 'wander'; c.wanderT = 0; }
      if (knows && c.mode === 'wander') { c.mode = 'stalk'; c.timer = 0; }
    } else if (c.kind === 'giant') {
      // The giant: each time the bird lands in its pool (at the water or under it), it may rise to hunt
      // it; it gives up as soon as the bird is no longer over the pool.
      const birdIn = alive && c.pool.inside(bird) && p.pos.distanceTo(PLANET.center) - R < 0.6;
      // In the rain it hunts whatever is in its pond, every time.
      const raining = birdIn && rainAt(to.copy(bird).multiplyScalar(R), WORLD_TIME.t) > STORMY;
      // Among the reeds of its marsh (low, on the water or the bank): always. (Only the first giant has one.)
      const inReeds = alive && low && c.pool === POOL && inMarsh(bird);
      // In its narrow cone of vision (wherever the bird is, in the water, on the bank or in the air): always.
      let inView = false;
      if (alive) {
        const eye = to.copy(c.dir).multiplyScalar((c.base ?? R) + 0.6 * k).add(PLANET.center);
        const look = eye.sub(p.pos).negate(); // eye → bird
        const d3 = look.length();
        inView = d3 < GIANT_SIGHT && look.dot(c.heading) > d3 * Math.cos(GIANT_FOV / 2);
      }
      c.seesBird = inView;
      if (raining || inReeds || inView) c.pursuing = true;
      else if (birdIn && !c.birdWasIn) c.pursuing = c.r() < PURSUE_CHANCE;
      c.birdWasIn = birdIn;
      // It keeps after the bird anywhere in its pool, or up to 5 m out of it.
      if (c.pursuing && !(alive && (c.pool.near(bird) || inReeds || inView))) c.pursuing = false;
      knows = alive && c.pursuing;
      if (!knows && (c.mode === 'stalk' || c.mode === 'watch')) c.mode = 'lair';
      if (knows && c.mode === 'lair') { c.mode = 'stalk'; c.timer = 0; c.stalkT = 0; }
    } else if (c.kind === 'guard') {
      // The guard: it hunts the bird while the bird is within its range of the guard itself (a circle that
      // moves with it); once the bird gets farther off than that, back to its post to wait.
      knows = alive && bird.angleTo(c.dir) * R < GUARD_RANGE;
      if (!knows && (c.mode === 'stalk' || c.mode === 'watch')) c.mode = 'lair';
      if (knows && c.mode === 'lair') { c.mode = 'stalk'; c.timer = 0; }
    }

    let goal = null, speed = 0, close = 0; // close: 0 stalking from afar … 1 the final burst
    if (c.mode === 'stalk' || c.mode === 'watch') {
      if (alive) goal = bird;
      // Over its own back (on it, or about to land on it), the bird is out of reach of its jaws.
      const off = alive ? to.copy(bird).sub(c.dir).multiplyScalar(R) : null, along = off ? off.dot(c.heading) : 0;
      // (A bird down on the ground by its head is not on its back.)
      const overBack = THREAT.riding === c || (birdUp > 0.4 && off && along > -5.5 * k && along < SNOUT * k - 0.6 && off.addScaledVector(c.heading, -along).addScaledVector(c.dir, -off.dot(c.dir)).length() < 1.3 * k);
      if (overBack) {
        // The bird is standing on its back, out of reach of its jaws: it holds still.
        goal = null;
      } else if (c.mode === 'watch') {
        // It let the bird be: it holds still and watches, then decides again.
        c.timer += dt;
        if (c.timer > RECONSIDER) { c.mode = 'stalk'; c.timer = 0; }
      } else if (alive && low) {
        // (The giant, roused: still at first, then coming on; see GIANT_NOTICE.)
        if (c.kind === 'giant') c.stalkT = (c.stalkT ?? GIANT_NOTICE + GIANT_APPROACH) + dt;
        const roused = c.kind !== 'giant' || c.stalkT >= GIANT_NOTICE + GIANT_APPROACH;
        // A low bird: slow and patient far off, faster the closer it gets.
        close = c.kind === 'wanderer' ? 0 : 1 - THREE.MathUtils.smoothstep(dist, LUNGE_RANGE * k + 1, STALK_FAR * k); // (the wanderer stays low and unhurried)
        const slow = swimming ? STALK_SWIM : STALK_WALK, fast = swimming ? SPRINT_SWIM : SPRINT_RUN;
        speed = c.kind === 'wanderer' ? slow : slow + (fast - slow) * close * close; // (the wanderer just follows, calmly)
        if (c.kind === 'giant' && c.stalkT < GIANT_NOTICE) speed = 0; // (noticing: still, turning to it)
        if (!roused && dist < LUNGE_RANGE * k * 0.8) speed = 0; // (near enough: it holds there, ready, till it may strike)
        // (Every one of them comes on fully under the water and bursts up from below to strike, unseen till then.)
        if (dist < LUNGE_RANGE * k && (c.kind !== 'wanderer' || c.sees) && roused) {
          // In range: it always strikes.
          c.mode = 'lunge'; c.timer = 0; c.bitten = false; c.lungeInWater = swimming;
          // Bursting up out of the water.
          if (swimming) emitSplash(snout.copy(c.dir).addScaledVector(c.heading, (SNOUT * k * 0.6) / R).setLength(R).add(PLANET.center), up, 14 * k);
        }
      } else if (alive) {
        // A bird up high: it follows underneath, and waits.
        speed = dist > WAIT_UNDER * k ? (swimming ? STALK_SWIM : STALK_WALK) : 0;
      }
    } else if (c.mode === 'lunge') {
      c.timer += dt;
      if (alive) { goal = bird; speed = 1.5 * LUNGE_PACE; }
      if (alive && !c.bitten) {
        // Aiming the snap: each moment it closes what's left of the gap between its jaws and the
        // bird's middle by the time they shut: forward, sideways, and up or down.
        const jaws = snout.copy(inst.mouthLocal).applyMatrix4(inst.head.matrixWorld);
        const gap = to.copy(p.pos).addScaledVector(up, BIRD_MIDDLE).sub(jaws);
        const left = Math.max(dt, BITE_AT - c.timer), f = Math.min(1, dt / left);
        // (Allowing for the lift of its head as the jaws shut, and for the rise or dip of its body and
        // head already on the way.)
        const coming = (c.place ?? c.base ?? 0) - (c.base ?? 0) - (Math.sin(c.dipTo ?? 0) - Math.sin(c.dip ?? 0)) * SNOUT * k;
        const rise = gap.dot(up) - JAW_LIFT * k - coming;
        gap.addScaledVector(up, -rise);
        const ahead = gap.dot(c.heading);
        speed = THREE.MathUtils.clamp(ahead / left, 0, 8);
        gap.addScaledVector(c.heading, -Math.max(0, ahead)); // (what's left: sideways, and back if the bird is behind its jaws)
        const slide = Math.min(gap.length() * f, AIM_SLIDE * k * dt);
        if (slide > 1e-5) c.dir.addScaledVector(gap.normalize(), slide / R).normalize();
        c.aim = THREE.MathUtils.clamp((c.aim ?? 0) + THREE.MathUtils.clamp(rise * f, -AIM_DROP * k * dt, AIM_DROP * k * dt), -2 * k, (c.lungeInWater ? 1.2 + LURK_Y - STRIKE_Y : 1.2) * k); // (in the water, with its body lower, its head reaches that much higher)
      }
      // The jaws snap: caught if the bird is within reach of the snout.
      if (!c.bitten && c.timer >= BITE_AT) {
        c.bitten = true;
        snout.copy(inst.mouthLocal).applyMatrix4(inst.head.matrixWorld); // between its jaws, as they are now
        const gap = to.copy(p.pos).addScaledVector(up, BIRD_MIDDLE).sub(snout), rise = gap.dot(up);
        const across = gap.addScaledVector(up, -rise).length();
        const contact = alive && across < BITE_REACH * k && Math.abs(rise) < BITE_HEIGHT * k;
        const missed = contact && c.r() < (c.kind === 'giant' ? GIANT_MISS : MISS);
        if (alive) c.bite = { across, rise, contact, missed }; // (for tests)
        if (contact && !missed && THREAT.eat && THREAT.eat(up.clone())) {
          // Got it: it turns away and makes off with the bird in its jaws.
          c.mode = 'carry'; c.timer = 0; c.prey = p;
          c.away.copy(c.heading).negate().applyAxisAngle(up, (c.r() - 0.5) * 1.4);
        }
        // The jaws slam down into the water.
        if (swimming) emitSplash(snout.copy(c.dir).addScaledVector(c.heading, (SNOUT * k) / R).setLength(R).add(PLANET.center), up, 8 * k);
      }
      if (c.mode === 'lunge' && c.timer > inst.actions[c.lungeInWater ? 'bite' : 'landbite'].getClip().duration / LUNGE_PACE) { c.mode = 'rest'; c.timer = 0; }
    } else if (c.mode === 'carry' && c.kind === 'giant') {
      // The giant doesn't run: it sinks back to its nest on the bottom with its catch.
      c.timer += dt;
      goal = c.home;
      speed = c.home.angleTo(c.dir) * R > 2 ? HOMEWARD : 0;
    } else if (c.mode === 'carry') {
      // Running off with its catch, until the bird is back (a new bird: the player respawned).
      c.timer += dt;
      tangent(c.away, up);
      // Headed somewhere it can't go (out of the pool, for the giant; into it, for the others): it
      // swings round to the nearest way that is clear.
      if (!clearAhead(c, c.away)) {
        for (let a = 1; a <= 8; a++) {
          const way = to.copy(c.away).applyAxisAngle(up, (a % 2 ? 1 : -1) * Math.ceil(a / 2) * 0.4);
          if (clearAhead(c, way)) { c.away.copy(way); break; }
        }
      }
      goal = next.copy(c.dir).addScaledVector(c.away, 0.2);
      speed = swimming ? CARRY_SWIM : CARRY_RUN;
    } else if (c.mode === 'wander') {
      // Roaming the water: a spot some way off, then a pause there, then another.
      if (c.pause > 0) c.pause -= dt;
      else {
        c.wanderT -= dt;
        if (c.wanderT <= 0) pickWander(c, swimming);
        else if (c.wander.angleTo(c.dir) * R < 2) { c.pause = 2 + c.r() * 5; c.wanderT = 0; }
        goal = c.wander; speed = swimming ? WANDER_SWIM : STALK_WALK;
        // A spot off to the side or behind: it turns (nearly on the spot) before setting off.
        to.copy(c.wander).addScaledVector(up, -c.wander.dot(up));
        if (to.lengthSq() > 1e-10 && to.normalize().dot(c.heading) < 0.7) speed *= 0.2;
      }
    } else if (c.mode === 'move') {
      // Making for empty water (over land if need be); there, it settles in and roams.
      to.copy(c.target).sub(c.dir);
      tangent(to, up);
      if (!clearAhead(c, to)) {
        for (let a = 1; a <= 8; a++) {
          const way = tmp.fb.copy(to).applyAxisAngle(up, (a % 2 ? 1 : -1) * Math.ceil(a / 2) * 0.4);
          if (clearAhead(c, way)) { to.copy(way); break; }
        }
      }
      goal = next.copy(c.dir).addScaledVector(to, 0.2);
      speed = swimming ? WANDER_SWIM : STALK_WALK;
      if (c.target.angleTo(c.dir) * R < 3) { c.home.copy(c.target); c.mode = 'wander'; c.wanderT = 0; c.pause = 0; }
    } else if (c.mode === 'lair') {
      // Back to its nest at the deepest point of its pool, and down to the bottom, to wait.
      goal = c.home;
      speed = c.home.angleTo(c.dir) * R > 2 ? WANDER_SWIM * 1.5 : 0;
    } else if (c.mode === 'rest') {
      c.timer += dt;
      if (c.timer > REST) { c.mode = 'stalk'; c.timer = 0; }
    }

    // Turn toward the goal (deliberately while stalking) and move, over water or land.
    if (goal) {
      to.copy(goal).addScaledVector(up, -goal.dot(up));
      if (to.lengthSq() > 1e-10) {
        to.normalize();
        const turn = c.mode === 'carry' && c.kind === 'giant' ? 0.7 : c.mode === 'lunge' || c.mode === 'carry' ? 4 : 0.8 + 3 * close; // (the giant turns for home slowly)
        c.heading.lerp(to, 1 - Math.exp(-turn * dt));
        tangent(c.heading, up);
      }
    }
    if (c.kind === 'wanderer' && c.mode !== 'lunge') speed *= CALM;
    if (c.kind === 'giant' && c.mode !== 'lunge') speed *= GIANT_PACE;
    c.speed += (speed - c.speed) * (1 - Math.exp(-(c.mode === 'lunge' ? 20 : 3) * dt)); // (the lunge: at once)
    if (c.mode !== 'lunge') c.aim = (c.aim ?? 0) * Math.exp(-3 * dt);
    if (c.speed > 0.01) {
      next.copy(c.dir).addScaledVector(c.heading, (c.speed * dt) / R).normalize();
      if (c.mode === 'wander' && swimming && depthAt(next) < SWIM_DEPTH) { c.speed = 0; c.wanderT = 0; } // (wandering, it keeps to the water)
      else if (!mayGo(c, next)) { c.speed = 0; if (c.mode === 'wander') c.wanderT = 0; } // (the giant never leaves its pool; the others never enter it)
      else {
        c.dir.copy(next);
        tangent(c.heading, c.dir); // (keep the heading level as it travels round the planet)
      }
    }

    // Lying on the bottom of its pool (the giant, waiting): as on land, still, the body on the slope.
    const ground = PLANET.radius + PLANET.height(c.dir);
    const nesting = c.kind === 'giant' && (c.mode === 'lair' || c.mode === 'carry'); // (down to its nest)
    const onBottom = nesting && c.base !== undefined && c.base < ground + 0.3;

    // Animation: swimming strokes in the water, walking gaits on land, matched to its speed.
    if (onBottom) play(c.speed > 0.15 ? 'walk' : 'idle', Math.max(0.4, c.speed / (WALK_PACE * k)), 0.6);
    else if (c.mode === 'lunge' && !(c.mode === 'carry')) play(c.lungeInWater ? 'bite' : 'landbite', LUNGE_PACE, 0.15);
    else if (swimming) {
      if (c.speed > 4) play('sprint', THREE.MathUtils.clamp(c.speed / 7, 0.7, 1.4), 0.25);
      else if (c.speed > 0.25) play('swim', THREE.MathUtils.clamp(c.speed / 1.2, 0.5, 1.5), 0.5);
      else play('lurk', 1, 0.6);
    } else if (c.speed > 4) play('run', c.speed / (RUN_PACE * k), 0.3);
    else if (c.speed > 1.8) play('trot', c.speed / (TROT_PACE * k), 0.3);
    else if (c.speed > 0.15) play('walk', Math.max(0.4, c.speed / (WALK_PACE * k)), 0.4);
    else play('idle', 1, 0.5);

    // How high it rides: in the water low (only its eyes out while it stalks), rising as it
    // bursts; on land, on the ground; in the shallows, on whichever is higher.
    const waterStrike = c.mode === 'lunge' && c.lungeInWater && swimming;
    const yGoal = nesting ? -(depth + 2) : (waterStrike ? STRIKE_Y : c.mode === 'lunge' ? LURK_Y : c.mode === 'rest' ? SWIM_Y : THREE.MathUtils.lerp(LURK_Y, SWIM_Y, close)) * k;
    // In the water: lower, and nose up, so only the head shows (stalking, roaming, resting, carrying);
    // levelling out for the burst.
    // How it swims, chosen afresh every so often: mostly head out; three times in ten fully under
    // (where it's deep enough); one in ten at its old level, back out of the water.
    c.postureT = (c.postureT ?? 0) - dt;
    if (c.postureT <= 0) {
      const roll = c.r();
      c.posture = roll < 0.3 ? 'under' : roll < 0.4 ? 'high' : 'head';
      c.postureT = POSTURE_TIME[0] + c.r() * (POSTURE_TIME[1] - POSTURE_TIME[0]);
    }
    const afloat = swimming && !onBottom && !nesting && c.mode !== 'lunge';
    const deepEnough = depth >= DIVE_DEPTH * k;
    const posture = c.posture === 'under' && !deepEnough ? 'head' : c.posture;
    const hunting = c.mode === 'stalk' || c.mode === 'watch';
    // Hunting the bird, every one of them (hunters, wanderer, giant, guards) goes fully under the whole
    // way while it swims, so the bird never sees it coming until it strikes from below.
    const ambush = hunting && afloat;
    const sunk = afloat && !ambush && posture === 'head' ? 1 - close : 0;
    const dive = ambush ? 1 : afloat && posture === 'under' ? 1 - close : 0;
    const striking = c.mode === 'lunge'; // (up from under fast, for the snap)
    c.dive = (c.dive ?? 0) + (dive - (c.dive ?? 0)) * (1 - Math.exp(-(striking ? 6 : ambush ? 2 : 1) * dt));
    c.sink = (c.sink ?? 0) + (sunk - (c.sink ?? 0)) * (1 - Math.exp(-(striking ? 6 : 2) * dt));
    c.y += (yGoal - (STALK_SINK * sunk + (STALK_SINK + DIVE) * c.dive) * k - c.y) * (1 - Math.exp(-(striking ? 6 : c.mode === 'carry' && nesting ? 0.6 : 2) * dt)); // (sinking home slowly)
    // Striking in the water it doesn't heave its body up out of it to reach a bird above its jaws:
    // the body stays down, and it tilts its head and front up instead (below, as a nose-up dip).
    const aim = c.aim ?? 0;
    const lift = waterStrike ? Math.min(0, aim) : aim;
    const target = Math.max(ground, R + c.y + lift);
    // On land it can't sink into the ground to bring its jaws down to a bird on it: what of its aim
    // the ground blocks, it makes up by dipping its head, nose down, for the snap.
    const blocked = target - (Math.max(ground, R + c.y) + Math.min(0, aim));
    const reachUp = waterStrike ? Math.max(0, aim) : 0;
    const dipTo = c.mode === 'lunge' && !c.bitten
      ? (waterStrike ? -Math.asin(THREE.MathUtils.clamp(reachUp / (SNOUT * k), 0, Math.sin(STRIKE_TILT))) : Math.asin(THREE.MathUtils.clamp(blocked / (SNOUT * k), 0, 0.6)))
      : 0;
    c.place = target; c.dipTo = dipTo;
    c.dip = (c.dip ?? 0) + (dipTo - (c.dip ?? 0)) * (1 - Math.exp(-(Math.abs(dipTo) > Math.abs(c.dip ?? 0) ? 25 : 3) * dt));
    c.base = c.base === undefined ? target : c.base + (target - c.base) * (1 - Math.exp(-8 * dt));
    const rear = 0; // (no rearing up as it strikes: the jaws come down on the bird at its height)
    inst.mixer.update(dt);

    // Its up: the slope of the ground under it on land (from the heights fore, aft and to the sides),
    // straight up in the water.
    right.crossVectors(up, c.heading).normalize();
    const { fa, fb, n, fwd } = tmp;
    if (!swimming || onBottom) {
      const h = (along, side) => PLANET.radius + Math.max(SEA, PLANET.height(fa.copy(c.dir).addScaledVector(c.heading, along / R).addScaledVector(right, side / R).normalize()));
      const slopeF = (h(2, 0) - h(-2, 0)) / 4, slopeS = (h(0, 0.8) - h(0, -0.8)) / 1.6;
      n.copy(up).addScaledVector(c.heading, -slopeF).addScaledVector(right, -slopeS).normalize();
    } else n.copy(up);
    c.tilt.lerp(n, 1 - Math.exp(-6 * dt)).normalize();
    fwd.copy(c.heading).addScaledVector(c.tilt, -c.heading.dot(c.tilt)).normalize();
    fb.crossVectors(c.tilt, fwd).normalize();
    m.makeBasis(fb, c.tilt, fwd);
    const g = group.current;
    g.quaternion.setFromRotationMatrix(m);
    if (c.sink > 0.001) g.quaternion.multiply(tmp.pitch.setFromAxisAngle(X_AXIS, -STALK_PITCH * c.sink));
    if (Math.abs(c.dip) > 0.001) g.quaternion.multiply(tmp.pitch.setFromAxisAngle(X_AXIS, c.dip)); // (head down on land; head up, striking in the water)
    g.position.copy(c.dir).multiplyScalar(c.base + rear).add(PLANET.center);

    g.updateMatrixWorld(true); // (its bones where they are this frame: for the catch and the foam)

    // The catch, held in its jaws (the player places the bird there).
    if (c.mode === 'carry') {
      const mouth = THREAT.mouth;
      mouth.pos ??= new THREE.Vector3();
      mouth.quat ??= new THREE.Quaternion();
      mouth.pos.copy(inst.mouthLocal).applyMatrix4(inst.head.matrixWorld);
      inst.head.getWorldQuaternion(mouth.quat).multiply(inst.holdLocal);
      mouth.active = true;
      mouth.owner = c;
    } else if (THREAT.mouth.active && THREAT.mouth.owner === c) THREAT.mouth.active = false; // (only the one holding the bird lets it go)

    // Foam where its body breaks the surface: at each cross-section, how wide the body is at the
    // water's level (an oval section cut by the waterline). (No trail of rings behind it: they showed
    // as a second ring of froth behind the head.)
    const inWater = depth > 0.3;
    // Its body, for the bird to bump into or stand on (see Player).
    const back = (THREAT.backs[c.index] ??= { croc: c, secs: inst.sections.map((sec) => ({ p: new THREE.Vector3(), prev: null, hw: sec.hw, hh: sec.hh })) });
    back.secs.forEach((b, i) => { const sec = inst.sections[i]; b.prev = (b.prev ?? new THREE.Vector3()).copy(b.p); b.p.copy(sec.mid).applyMatrix4(sec.bone.matrixWorld); if (!b.seen) { b.prev.copy(b.p); b.seen = true; } });
    // On land it lays the grass aside, snout to tail (leafSway.js).
    {
      const s = back.secs, onGround = (p, out) => { out.copy(p).sub(PLANET.center).normalize(); return out.multiplyScalar(PLANET.radius + PLANET.height(out)).add(PLANET.center); };
      pressGrass(c, onGround(s[0].p, fa), onGround(s[s.length - 1].p, fb), 1.5 * k, swimming ? 0 : 1);
    }
    for (let i = 0; i < CROC_BODY_N; i++) {
      const sec = inst.sections[i];
      const mid = fa.copy(sec.mid).applyMatrix4(sec.bone.matrixWorld).sub(PLANET.center);
      const h = mid.length() - R; // its middle, above (+) or below (−) the water
      const k = 1 - (h / sec.hh) ** 2;
      mid.setLength(R).add(PLANET.center);
      crocBody[c.index * CROC_BODY_N + i].set(mid.x, mid.y, mid.z, inWater && k > 0 ? sec.hw * Math.sqrt(k) : -1);
    }
  });

  return (
    <group ref={group}>
      <primitive object={inst.root} scale={SCALE * croc.size} />
    </group>
  );
}

export default function Crocodiles() {
  const crocs = useMemo(() => {
    // The hunter, the wanderer, the giant, the guards, the second hunter, and the second giant (the
    // later ones last, so the others keep their own random numbers: rng(700 + index)).
    const homes = [CROC_HOMES[0], CROC_HOMES[1], POOL.lair, ...GUARD_POSTS, CROC_HOMES[2], POOL2.lair];
    const kinds = ['hunter', 'wanderer', 'giant', ...GUARD_POSTS.map(() => 'guard'), 'hunter', 'giant'];
    const list = homes.map((h, i) => (h ? makeCroc(h, i, kinds[i]) : null)).filter(Boolean);
    HUNT.active = null;
    ALL_CROCS.splice(0, ALL_CROCS.length, ...list);
    return list;
  }, []);
  useEffect(() => {
    if (new URLSearchParams(location.search).has('debug')) { window.crocs = crocs; window.__threatPlayer = () => THREAT.player; window.threat = THREAT; window.worldTime = WORLD_TIME; window.pool = POOL; window.pool2 = POOL2; window.inMarsh = inMarsh; window.rainOver = (d) => rainAt(new THREE.Vector3(d.x, d.y, d.z).normalize().multiplyScalar(R), WORLD_TIME.t); } // (for tests)
  }, [crocs]);
  return (
    <Suspense fallback={null}>
      {crocs.map((c, i) => <Croc key={i} croc={c} />)}
      <LoadedMark name="crocs" />
    </Suspense>
  );
}

useGLTF.preload(MODEL_URL);
