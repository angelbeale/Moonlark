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
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF, useTexture } from '@react-three/drei';
import { LoadedMark } from './loaded.js';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { rocksNear } from './rocks.js';
import { sunDirectionAt, PLANET, SEA, rng, WORLD_TIME, startDirection, WORLDS, WORLD_A, WORLD_B, WORLD_C, OCEAN_B, ISLES_B, PORTALS_B, onBirdWorld } from './world.js';
import { FLORA, COLLIDERS } from './flora.js';
import { rainAt } from './weather.js';
import { THREAT } from './threats.js';
import { POOL, POOL2, giantWater, inMarsh } from './pool.js';
import { HUNTER_START, GUARD_POSTS, GUARD_RANGE } from './places.js'; // (chosen by the user)
import { emitSplash } from './Feathers.jsx';
import { crocBody, CROC_BODY_N, CROC_MAX, updateCrocTrail } from './wake.js';
import { GLOW } from './glow.js';
import { pressGrass } from './leafSway.js';
import { inView } from './quality.js';
import { skippable, boneChain, placeChain } from './Still.jsx';
import { far, farParts } from './farModel.js';
const FAR_AT = 30; // m (times its size): farther from the camera than this, a crocodile is drawn with its simpler shape (farModel.js)
const SHARK_FAR_AT = 50; // m (times its size): the hammerhead's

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
// On land, once it charges (close past CHARGE_AT, from ~14 m), straight into its run (user: not the trot),
// at near the run clip's own pace for its size (RUN_PACE x CHARGE_PACE), at most CHARGE_MAX.
const CHARGE_AT = 0.15, CHARGE_PACE = 0.9, CHARGE_MAX = 9; // -, -, m/s
const WAIT_UNDER = 4.5; // m: under a high bird it stops this close and waits
const LUNGE_RANGE = 6; // m: close enough to lunge
const LUNGE_ARC = 1.05; // rad (60°): the bird must be this nearly ahead of it to lunge
const LUNGE_PACE = 1; // the lunge plays at this pace (1: the clips' own)
const BITE_AT = 0.55 / LUNGE_PACE; // s into the lunge: the jaws snap shut (both bites)
// The catch: only if its jaws really close on the bird, the bird's middle within BITE_REACH of
// them across the ground and BITE_HEIGHT above or below; and even then one snap in five misses.
const BITE_REACH = 0.8; // m
const BITE_HEIGHT = 0.6; // m
const BIRD_MIDDLE = 0.57; // m above the bird's feet: its body's middle (Player BIRD_CORE), where the jaws must close (user)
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
/*
 * The new world's sea crocodile (user: aggressive, fast, tenacious): one hunter in its ocean. It always
 * knows where the bird is and never lets up: no water is barred to it (there's no other crocodile
 * there), it may come up the wet sand, it swims SEA_PACE times the others' speeds, turns quicker, and
 * is back on the hunt soon after a strike.
 */
const SEA_PACE = 2.3, SEA_TURN = 1.8, SEA_REST = 0.8; // (2.3: a bit faster: user, was 2)
const SEA_TURN_SWIM = 2.5; // m/s: the least it swims at while coming round
// Every crocodile turns in a curve, not on the spot (user): its tightest turn is TURN_RADIUS m times its size
// (the sea crocodile's about 10 m), it keeps on at TURN_SWIM m/s at least while coming round, and standing
// still it edges round at only EDGE_ROUND rad/s.
const TURN_RADIUS = 2.5, TURN_SWIM = 0.8, EDGE_ROUND = 0.15, OFF_COURSE_TURN = 0.8;
const SEA_SIZE = 1.2 * 0.5 * 0.75 * 2 * 2.64; // twice the giants, cut to 75%, halved as the hammerhead, then 20% up (user): about 23 m long
const SEA_CLEAR = 1.0; // rad (100 m): where it starts, when the bird comes (back) into its world: a chance to see it coming
const SEA_CRUISE = 3.2; // m/s (before SEA_PACE): far off it doesn't creep, it comes on
// (Only one world's crocodiles move at a time: the sea crocodile draws its wake in the first hunter's
// slot, and every wake is cleared when the bird changes world, so none is left behind in the other's water.)
onBirdWorld((w) => {
  for (const v of crocBody) v.w = -1;
  // The bird comes into the sea crocodile's world: it starts somewhere well away (relocate).
  for (const c of ALL_CROCS) if (c.kind === 'sea' && w === c.world) c.arrived = true;
});
/** Somewhere deep in the new world's ocean, clear of its islands, at least `apart` rad from `away` (if given). */
/*
 * The ocean in three (user: the sharks must never swim together): round its middle (OCEAN_B), cut where
 * there's least water, half of its deep water the big one's (zone 0), a quarter each the little ones'
 * (1 and 2). None goes out of its own, nor within ZONE_GAP/2 of a border; each hunts only a bird over
 * its own.
 */
const ZONE_CUTS = [70, -69, -10].map((a) => (a * Math.PI) / 180), ZONE_GAP = 25; // rad round OCEAN_B; m
const _zt1 = new THREE.Vector3(0, 1, 0).cross(OCEAN_B).normalize(), _zt2 = OCEAN_B.clone().cross(_zt1);
function zoneOf(d) {
  const th = Math.atan2(d.dot(_zt2), d.dot(_zt1)), rho = Math.acos(Math.min(1, d.dot(OCEAN_B))) * R;
  const z = th >= ZONE_CUTS[0] || th < ZONE_CUTS[1] ? 0 : th < ZONE_CUTS[2] ? 1 : 2;
  let edge = Infinity;
  for (const cut of ZONE_CUTS) {
    const off = Math.abs(Math.atan2(Math.sin(th - cut), Math.cos(th - cut)));
    edge = Math.min(edge, off < Math.PI / 2 ? rho * Math.sin(off) : rho);
  }
  return { z, edge };
}
// (Only while little ones share the ocean with it: alone there (they were taken out for speed), the big one
// may go anywhere deep enough; fenced into its half, it couldn't follow the bird across (user).)
const zoneMine = (c) => (c.kind !== 'sea' || c.lake || !(THREAT.sharks ?? []).some((o) => o.zone > 0) ? -1 : c.zone ?? 0);
const inZone = (c, d) => { const m = zoneMine(c); if (m < 0) return true; const q = zoneOf(d); return q.z === m && q.edge > ZONE_GAP / 2; };
/*
 * The ocean water the big one can reach (user: it was put down in pools cut off by land or shallows,
 * and stayed trapped there): the deep water it may swim in, on a 3 m spread of points, and which
 * of it joins up. Worked out a little at a time once the new world is made (SeaCroc), in the new
 * world's own ground; till then none (any deep water will do, as before).
 */
const SEA_MAP_STEP = 3, SEA_MAP_LINK = 4.5; // m
let SEA_MAP = null;
function* seaMapSteps(c) {
  const N = Math.round((4 * Math.PI * R * R) / (SEA_MAP_STEP * SEA_MAP_STEP)), ga = Math.PI * (3 - Math.sqrt(5));
  const pts = [], d = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), h = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    const y = 1 - (2 * (i + 0.5)) / N, r = Math.sqrt(1 - y * y), t = ga * i;
    d.set(Math.cos(t) * r, y, Math.sin(t) * r);
    if (WORLD_B.height(d) >= SEA - SEA_DEEP) continue;
    // (In the new world's ground, whichever world the bird is in: PLANET.height is the bird's.)
    const was = PLANET.height; PLANET.height = WORLD_B.height;
    e1.set(0, 1, 0).cross(d).normalize(); e2.crossVectors(d, e1);
    let ok = false;
    for (let k = 0; k < 8 && !ok; k++) ok = mayGo(c, d, h.copy(e1).multiplyScalar(Math.cos(k * 0.785)).addScaledVector(e2, Math.sin(k * 0.785)));
    PLANET.height = was;
    if (ok) pts.push(d.clone());
    if (i % 64 === 0) yield;
  }
  const cell = new Map(), key = (x, y, z) => tkey(x, y, z), at = (p, a) => Math.floor((p.getComponent(a) * R) / SEA_MAP_LINK);
  pts.forEach((p, i) => { const k = key(at(p, 0), at(p, 1), at(p, 2)); let l = cell.get(k); if (!l) cell.set(k, (l = [])); l.push(i); });
  const comp = new Int32Array(pts.length).fill(-1), size = [];
  for (let i = 0; i < pts.length; i++) {
    if (comp[i] >= 0) continue;
    const id = size.length, q = [i];
    comp[i] = id; let n = 0;
    while (q.length) {
      const j = q.pop(), p = pts[j], x = at(p, 0), y = at(p, 1), z = at(p, 2); n++;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let g = -1; g <= 1; g++) {
        const l = cell.get(key(x + a, y + b, z + g));
        if (l) for (const m of l) if (comp[m] < 0 && pts[m].angleTo(p) * R < SEA_MAP_LINK) { comp[m] = id; q.push(m); }
      }
    }
    size.push(n);
    yield;
  }
  let main = 0;
  size.forEach((n, i) => { if (n > size[main]) main = i; });
  SEA_MAP = { pts, comp, main, cell, at, key };
}
/** Is d in the water the big one can reach (or, the map not made yet, maybe)? */
function inMainSea(d) {
  const M = SEA_MAP;
  if (!M) return true;
  const x = M.at(d, 0), y = M.at(d, 1), z = M.at(d, 2);
  let best = Infinity, comp = -1;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let g = -1; g <= 1; g++) {
    const l = M.cell.get(M.key(x + a, y + b, z + g));
    if (l) for (const m of l) { const s = M.pts[m].angleTo(d) * R; if (s < best) { best = s; comp = M.comp[m]; } }
  }
  return best < SEA_MAP_LINK && comp === M.main;
}
function seaSpot(r, away, apart = 0.6, self = null) {
  const t1 = new THREE.Vector3(0, 1, 0).cross(OCEAN_B).normalize(), t2 = OCEAN_B.clone().cross(t1), d = new THREE.Vector3();
  let best = null, bestA = -1; // (if none is far enough from `away`: the farthest found)
  for (let k = 0; k < 600; k++) {
    const a = r() * Math.PI * 2, s = 0.3 + r() * 1.1;
    d.copy(OCEAN_B).addScaledVector(t1, Math.cos(a) * s).addScaledVector(t2, Math.sin(a) * s).normalize();
    // (Deep water all round, for the hammerhead's whole length, whichever way it heads.)
    if (WORLD_B.height(d) > SEA - 5) continue;
    let room = true;
    for (let j = 0; j < 8 && room; j++) {
      const e = d.clone().addScaledVector(t1, (Math.cos(j * 0.785) * 14) / PLANET.radius).addScaledVector(t2, (Math.sin(j * 0.785) * 14) / PLANET.radius).normalize();
      room = WORLD_B.height(e) < SEA - 5;
    }
    if (!room || PORTALS_B.some((Q) => Q.covers(d, SEA_PORTAL + 20))) continue;
    if (self && (THREAT.sharks ?? []).some((o) => o !== self && !o.lake && o.world === self.world && o.dir.angleTo(d) * R < (o.avoid ? AVOID_SMALL : AVOID_BIG) + 15)) continue; // (a little one's: clear of the others)
    if (ISLES_B.some((I) => d.angleTo(I.d) * PLANET.radius < I.r * 2.5)) continue;
    if (self && !inZone(self, d)) continue; // (in its own part of the ocean)
    if (self && !self.calm && !inMainSea(d)) continue; // (the big one: in water joined to the rest, never a pool cut off)
    if (away && d.angleTo(away) < apart) { if (d.angleTo(away) > bestA) { bestA = d.angleTo(away); best = d.clone(); } continue; }
    return d.clone();
  }
  if (best || !self || zoneMine(self) < 0) return best ?? OCEAN_B.clone();
  // (None with room enough in its own part: any deep water there.)
  for (let k = 0; k < 2000; k++) {
    const a = r() * Math.PI * 2, s = 0.2 + r() * 1.3;
    d.copy(OCEAN_B).addScaledVector(t1, Math.cos(a) * s).addScaledVector(t2, Math.sin(a) * s).normalize();
    if (WORLD_B.height(d) < SEA - LITTLE_DEEP - 1 && inZone(self, d)) return d.clone();
  }
  return OCEAN_B.clone();
}
const CARRY_SWIM = 5, CARRY_RUN = 5.5; // m/s: making off with its catch
const FLEE_FOR = 6; // s: struck by the wolf, it makes off this long (user)
const WOLF_BACK = -0.35; // the wolf's back is to it: its head well behind the wolf's shoulders (cos of its angle off the wolf's facing, ~110°)
const SWIM_DEPTH = 1.35; // m of water: deeper than this it swims, shallower it walks on the bottom
const MARSH_UNSEEN = 35; // m (see Croc)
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
// (Each shore spot's answer kept: the same few spots were worked out again and again, 3,700 heights each
// time, while a crocodile looked for empty water (2026-12-26, speed).)
const MIDDLES = new WeakMap();
function toMiddle(spot) {
  const kept = MIDDLES.get(spot);
  if (kept && kept.at.equals(spot)) return kept.middle.clone();
  const middle = findMiddle(spot);
  MIDDLES.set(spot, { at: spot.clone(), middle: middle.clone() });
  return middle;
}
function findMiddle(spot) {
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
function mayGo(c, dir, heading = c.heading) {
  if (c.world === WORLD_C) return c.kind === 'giant' ? c.pool.near(dir) : !MARSH_POOL.near(dir) && dir.angleTo(c.home) * R < MARSH_LEASH; // (the marsh's: the giant in its pond, the rest near their clearings, never in its pond)
  if (c.kind === 'sea') return PLANET.height(dir) < SEA - (c.calm ? LITTLE_DEEP : SEA_DEEP) && seaWorst(c, dir, heading) < SEA - (c.calm ? LITTLE_EDGE : SEA_EDGE) && (!c.lake || dir.angleTo(c.lake) * R < LAKE_REACH) && (!inZone(c, c.dir) || inZone(c, dir)); // (out of its own part (as it starts): any way back) // (the lake's one: its lake only) // (now a hammerhead: only water deep enough for it (user), never the shallows or land)
  if (c.kind === 'giant') return c.pool.near(dir);
  const b = POOL.body(dir);
  if (b < 0 || b === POOL.body(c.dir)) return !giantWater(b);
  return !giantWater(b) && !taken(b, c);
}
/**
 * Land the sea crocodile can cross and still look right walking (user: it chases anywhere on land its
 * animations look reasonable): no steeper than SEA_GRADE across its body, fore and aft and side to side.
 */
const SEA_INLAND = 30; // m: no farther from the water than this (user)
const SEA_DEEP = 5; // m: the hammerhead's least depth of water
// A smaller hammerhead in the new world's biggest lake, out of the big one's reach (user): less aggressive
// (it hunts only a bird within LAKE_SENSE of it, and at LAKE_PACE of the big one's pace; else it roams
// its lake) but as deadly.
const LAKE_B = new THREE.Vector3(-0.54724, 0.74244, 0.38642).normalize(); // (the lake's deepest middle, 9 m)
const LAKE_REACH = 60, LAKE_SIZE = 0.5 / 1.2, LAKE_SENSE = 50, LAKE_PACE = 0.6; // m, of the big one, m, of its pace
// Two more of that size in the ocean (user): they keep AVOID_BIG from the big one and AVOID_SMALL from
// each other, and hunt only while it rains where the bird is (else they roam the ocean, moving on to a
// new part of it every ROAM_MOVE s).
const AVOID_BIG = 60, AVOID_SMALL = 30, ROAM_MOVE = 50, CROWD_TIME = 8; // m, m, s, s
// The little ones (smaller: they need less water) keep to the shallower inlets (user): water INLET deep,
// INLET_FAR from the big one and INLET_APART from each other.
const LITTLE_DEEP = 3.5, LITTLE_EDGE = 2.5, INLET = [3.5, 9], INLET_FAR = 90, INLET_APART = 40; // m
/**
 * The ocean's sharks hunt one at a time (user: never swimming together): whichever may hunt now (the
 * big one always, the little ones in the rain) and is nearest the bird; it passes to another only when
 * that one is SEA_SWITCH nearer. The rest keep to their own waters meanwhile.
 */
const SEA_HUNT = { active: null }, SEA_SWITCH = 20; // m
function seaHunter(bird) {
  const bz = zoneOf(bird).z;
  const may = THREAT.sharks.filter((o) => o.kind === 'sea' && !o.lake && o.world === WORLDS.bird && (!o.rainOnly || o.raining) && (zoneMine(o) < 0 || zoneMine(o) === bz)); // (only the one whose part of the ocean the bird is over)
  if (!may.length) return (SEA_HUNT.active = null);
  const dist = (o) => o.dir.angleTo(bird) * R;
  let near = may[0];
  for (const o of may) if (dist(o) < dist(near)) near = o;
  const cur = SEA_HUNT.active;
  if (!cur || !may.includes(cur) || dist(near) < dist(cur) - SEA_SWITCH) SEA_HUNT.active = near;
  return SEA_HUNT.active;
}
function inletSpot(c) {
  const t1 = new THREE.Vector3(0, 1, 0).cross(OCEAN_B).normalize(), t2 = OCEAN_B.clone().cross(t1), h = new THREE.Vector3();
  for (let k = 0; k < 300; k++) {
    const a = c.r() * Math.PI * 2, s = 0.3 + c.r() * 1.2;
    const d = OCEAN_B.clone().addScaledVector(t1, Math.cos(a) * s).addScaledVector(t2, Math.sin(a) * s).normalize();
    const depth = SEA - WORLD_B.height(d);
    if (depth < INLET[0] || depth > INLET[1] || !inZone(c, d)) continue;
    if (THREAT.sharks.some((o) => o !== c && !o.lake && o.world === c.world && o.dir.angleTo(d) * R < (o.avoid ? INLET_APART : INLET_FAR))) continue;
    // (Room round it for its body, whichever way it lies.)
    let room = true;
    h.set(0, 1, 0).cross(d).normalize(); const h2 = d.clone().cross(h);
    for (let j = 0; j < 8 && room; j++) room = WORLD_B.height(d.clone().addScaledVector(h, (Math.cos(j * 0.785) * 7) / R).addScaledVector(h2, (Math.sin(j * 0.785) * 7) / R).normalize()) < SEA - LITTLE_EDGE;
    if (room && !PORTALS_B.some((Q) => Q.covers(d, SEA_PORTAL + 10))) return d;
  }
  return c.roamAt ?? c.dir.clone(); // (none found this time: where it was going, or here)
}
// A real shark never touches anything hard (user): the water must be SEA_DEEP deep this far beyond its
// nose, tail and flanks, it keeps SEA_FLOOR above the seabed under its whole length, and well off the openings.
const SEA_ROOM = 2, SEA_FLOOR = 1.5, SEA_PORTAL = 5; // m
const SEA_EDGE = 3.5; // m: the least depth that far beyond its nose, tail and flanks (under its middle, SEA_DEEP)
// (Its body, in the crocodile model's cm it stands in for: nose, tail, flanks, the hammer; its belly 45 below the origin.)
const SHARK_POINTS = [[186, 0], [100, 78], [100, -78], [0, 60], [0, -60], [-110, 0], [-220, 0], [0, 0]];
const SHARK_TURN = 0.9, SHARK_TURN_STRIKE = 2.5, SHARK_RISE = 2; // rad/s, rad/s, m/s
const SHARK_BREACH = 0.6; // m: the most it rises over the water, striking
/*
 * The jump strike (user: the Attack clip, a leap, for catching the bird in flight). At a bird in the air over
 * the water, it leaps, its jaws shutting on it at the top. All as gravity has it (user):
 * - Its speed makes the leap: angled up at most SHARK_JUMP_PITCH, it breaks the surface going up at most
 *   its speed × sin(that), and rises as anything thrown up does (SHARK_JUMP_G); it leaps only at a bird
 *   that speed can carry its jaws up to (canLeap).
 * - Slow (under a bird hovering, say), it can't: it makes off, down deep, for a run-up, then turns and
 *   comes in at the bird from below, gathering speed (sharkMind, 'runup'). Fast already (chasing), it
 *   leaps straight from the chase.
 * - Not flat out of the water (user: a shark can't): from near the surface it dips under first, then
 *   climbs steeply, nose first, its whole body along its path; level at the top as it snaps; falls back,
 *   on past its depth with what it fell with, the water slowing it, then eases back up to swim.
 */
const SHARK_JUMP_MIN = 0.8, SHARK_JUMP_MAX = 12; // m: the bird's feet over the water
const SHARK_JUMP_G = 9.8; // m/s²
const SHARK_JUMP_PITCH = 1.2; // rad (about 70°): its steepest
const SHARK_JUMP_DOWN = 4, SHARK_JUMP_DIP = 10; // m: under its swimming depth before it climbs (if it can); m/s going down to it
const SHARK_JUMP_SPRING = 6, SHARK_JUMP_DRAG = 3; // back in the water: its pull back to its depth (1/s²), the water's drag (1/s)
const SHARK_RUNUP = 45, SHARK_RUNUP_DEEP = 4; // m: how far off it goes for a run-up; how deep it swims then
/** Whether at speed v (m/s) it can leap high enough for a bird up m over the water. */
// (From its swimming depth, back just under, its jaws up to the bird's middle: its jaws, level at the top, are about as high as its back.)
const canLeap = (c, v, up) => v * Math.sin(SHARK_JUMP_PITCH) >= Math.sqrt(2 * SHARK_JUMP_G * (up + BIRD_MIDDLE + SHARK_BACK * SCALE * c.size + SHARK_FIN_SINK + 0.3));
const SHARK_FIN_SINK = 0.15; // m: chasing, its back this far under the surface (its fin out)
const SHARK_BELLY = 45, SHARK_BACK = 60; // (cm: its belly below its origin, its back (not the fin) above)
const _sr = new THREE.Vector3(), _sq = new THREE.Vector3();
// The new world's rocks standing low (in the water or at its edge), as 2 m cells within SEA_ROOM of one:
// they count as ground to it (user: it climbed onto one). Made once, a moment after its sharks are
// (SeaCroc): made on first going into that world, it held the game up there (user).
let ROCK_CELLS = null;
const rockKey = (x, y, z) => ((Math.floor(x / 2) + 512) * 1024 + Math.floor(y / 2) + 512) * 1024 + Math.floor(z / 2) + 512; // (a number: quicker than text)
function rockCells() {
  if (ROCK_CELLS) return ROCK_CELLS;
  ROCK_CELLS = new Set();
  rocksNear(new THREE.Vector3(), 1e9, (rock, c) => {
    if (c.length() > R + rock.size + 2) return; // (up on land: the ground there keeps it off already)
    if (c.length() - R + rock.size < SEA - SEA_EDGE) return; // (down on the sea floor, well under it (user: it was caught among them, unable to move))
    const reach = rock.size + SEA_ROOM;
    for (let x = c.x - reach; x <= c.x + reach + 2; x += 2) for (let y = c.y - reach; y <= c.y + reach + 2; y += 2) for (let z = c.z - reach; z <= c.z + reach + 2; z += 2) ROCK_CELLS.add(rockKey(x, y, z));
  }, WORLD_B);
  return ROCK_CELLS;
}
/** The highest ground (or opening) near the hammerhead's body, were it at dir heading this way. */
function seaWorst(c, dir, heading, margin = SEA_ROOM) {
  const s = SCALE * c.size;
  _sr.crossVectors(dir, heading).normalize();
  let worst = -Infinity, near = 0;
  for (const [along, side] of SHARK_POINTS) {
    const a = along * s + Math.sign(along) * margin, b = side * s + Math.sign(side) * margin;
    _sq.copy(dir).addScaledVector(heading, a / R).addScaledVector(_sr, b / R).normalize();
    worst = Math.max(worst, PLANET.height(_sq));
    const rc = margin > 0 && rockCells();
    if (rc && rc.has(rockKey(_sq.x * R, _sq.y * R, _sq.z * R))) near++; // (a rock: as bad as an opening)
    // (The openings: only their water's depth counts, like anywhere's. Kept off them and their rims
    // altogether, it couldn't pass the straits they stand in, and the ocean was cut in pieces it
    // couldn't follow the bird between (user). The bird coming through finds it far off: onBirdWorld.)
  }
  return near ? Math.max(worst, SEA + near) : worst;
}
// The bird out of its reach on land: it keeps near, roaming the deep water off that shore (user), from
// spot to spot within SEA_PATROL of the water nearest the bird, at SEA_ROAM (before SEA_PACE).
const SEA_PATROL = 30, SEA_ROAM = 1.6, SEA_PATROL_TIME = 14;
function patrolSpot(c, at) {
  const t1 = _sr.set(0, 1, 0).cross(at).normalize(), t2 = new THREE.Vector3().crossVectors(at, t1);
  // (One it can swim straight to from there, not across land; none so near (a narrow channel, the edge
  // of the shallows): farther out, into open water, rather than nosing at the shore where it is.)
  for (const span of [SEA_PATROL, 2 * SEA_PATROL, 4 * SEA_PATROL]) {
    for (let k = 0; k < 24; k++) {
      const a = c.r() * Math.PI * 2, m = 10 + c.r() * (span - 10);
      const d = at.clone().addScaledVector(t1, (Math.cos(a) * m) / R).addScaledVector(t2, (Math.sin(a) * m) / R).normalize();
      const h = new THREE.Vector3().subVectors(d, c.dir); h.addScaledVector(d, -h.dot(d));
      if (h.lengthSq() > 1e-10 && mayGo(c, d, h.normalize()) && wayOpen(c, d, at)) return d;
    }
  }
  return at.clone();
}

/*
 * The ocean shark's mind (user 2026-12-22: it wasn't very intelligent: it pushed at an island the bird stood
 * on, though it could never get there). The usual pattern for an enemy of its kind (a patrol; senses with a
 * memory; a chase; a search where it lost its prey; giving up), and what real sharks do: they stay in the
 * water, they circle what they can't yet get at, and they strike from below.
 *   patrol      it knows of no bird: roaming the water near where the bird is (as if on its scent), slow swim
 *   chase       it senses a bird it can reach (low, over deep water joined to its own): straight at it, its
 *               fast swim, faster still over the last stretch, then the strike from below
 *   shadow      it senses a bird up high over deep water: it keeps underneath, waiting for it to come down
 *   circle      it senses a bird it can't reach (on land, on a rock, in the shallows, up over an island):
 *               round and round it in the deep water off its shore, never at the shore itself
 *   investigate it has lost the bird: to where it last sensed it, at a cruise
 *   search      there, or that was out of its reach: circling that spot a while; then back to its patrol
 * Senses: sight (SHARK_SIGHT, nearly all round, not through land) and, for a bird in the water, its lateral
 * line (SHARK_FEEL, any way it faces). It keeps after where it last sensed it for SHARK_MEMORY, then
 * searches there for SHARK_SEARCH.
 */
const SHARK_SIGHT = 90, SHARK_FOV = 4.2; // m, rad (about 240°: a hammerhead's eyes, wide apart, see nearly all round)
const SHARK_FEEL = 60; // m: a bird in the water this near, it feels (seen or not)
const SHARK_MEMORY = 10, SHARK_SEARCH = 25; // s
const SHARK_CHASE = 5; // m/s (before SEA_PACE): its fast swim, after a bird it senses and can get at (user)
const SHARK_CIRCLE = 2.2; // m/s (before SEA_PACE): circling one it can't
const SHARK_CIRCLE_GAP = 12, SHARK_CIRCLE_MIN = 20, SHARK_CIRCLE_AHEAD = 25; // m: its ring round the bird stays this far out past the deep water's edge nearest it (and no tighter than MIN); it aims this far on round it
const SHARK_SLOW = 6; // m/s: not chasing, at this or slower: its slow swim (the SlowSwim clip)
const _ss = new THREE.Vector3(), _st = new THREE.Vector3(), _sk = new THREE.Vector3(), _sd = new THREE.Vector3();
/** No land between a and b (points from the planet's centre's frame: world positions). */
function clearSight(a, b) {
  const n = Math.max(2, Math.ceil(a.distanceTo(b) / 6)), last = 1 - 5 / Math.max(5.1, a.distanceTo(b)); // (not the ground the bird stands on, its last 5 m)
  for (let i = 1; i < n; i++) {
    if (i / n > last) break;
    _sk.lerpVectors(a, b, i / n);
    const r = _sk.distanceTo(PLANET.center);
    if (r < PLANET.radius + PLANET.height(_sd.copy(_sk).sub(PLANET.center).normalize()) - 0.5) return false;
  }
  return true;
}
/** What shark c senses of the bird this frame: c.sees, c.feels, and where it last sensed it (c.lastSeen). */
function sharkSenses(c, p, bird, alive, dt) {
  c.sees = c.feels = false;
  if (alive) {
    const eye = _ss.copy(c.dir).multiplyScalar(R + 2).add(PLANET.center); // (its eyes, at the surface over it, as it looks)
    const look = _st.copy(p.pos).sub(eye), d3 = look.length();
    c.feels = PLANET.height(bird) < SEA && p.pos.distanceTo(PLANET.center) < R + 1.5 && d3 < SHARK_FEEL;
    c.sees = d3 < SHARK_SIGHT && look.dot(c.heading) > d3 * Math.cos(SHARK_FOV / 2) && clearSight(eye, p.pos);
    if (window.seaCroc === c) c.seeWhy = [d3, look.dot(c.heading) / d3, clearSight(eye, p.pos)]; // (for tests)
  }
  if (c.sees || c.feels) { c.memory = SHARK_MEMORY; c.searchT = SHARK_SEARCH; (c.lastSeen ??= new THREE.Vector3()).copy(bird); }
  // (Prey it knows of that hasn't moved off from where it sensed it: it knows it's still there, and stays
  // on it (circling an island the bird is on, as long as it stays: user).)
  else if (alive && c.memory > 0 && c.lastSeen.angleTo(bird) * R < 12) c.memory = Math.max(c.memory, 1);
  else if ((c.memory = (c.memory ?? 0) - dt) <= 0) c.searchT = (c.searchT ?? 0) - dt;
}
/** Its next mark going round centre in the deep water (see SHARK_CIRCLE_GAP), the way it is going round
 * (the other way if that way is shut); null if there is no water round it it can get to. */
function circleMark(c, centre, edge, dt) {
  c.circleT = (c.circleT ?? 0) - dt;
  if (c.circleMark && c.circleT > 0 && c.circleAbout.angleTo(centre) * R < 3) return c.circleMark;
  c.circleT = 0.3; c.circleAbout = centre.clone();
  const e1 = _ss.set(0, 1, 0).cross(centre); if (e1.lengthSq() < 1e-6) e1.set(1, 0, 0).cross(centre);
  e1.normalize();
  const e2 = _st.crossVectors(centre, e1);
  const rel = _sk.copy(c.dir).addScaledVector(centre, -c.dir.dot(centre));
  const ang = Math.atan2(rel.dot(e2), rel.dot(e1));
  // (Which way round: the way it is heading already.)
  if (!c.circleSide) c.circleSide = c.heading.dot(_sd.copy(e1).multiplyScalar(-Math.sin(ang)).addScaledVector(e2, Math.cos(ang))) >= 0 ? 1 : -1;
  const r0 = Math.max(SHARK_CIRCLE_MIN, edge + SHARK_CIRCLE_GAP);
  for (const s of [c.circleSide, -c.circleSide]) {
    for (let extra = 0; extra <= 60; extra += 6) {
      const rr = r0 + extra, a = ang + (s * SHARK_CIRCLE_AHEAD) / rr;
      const d = centre.clone().addScaledVector(e1, (Math.cos(a) * rr) / R).addScaledVector(e2, (Math.sin(a) * rr) / R).normalize();
      const h = new THREE.Vector3().copy(e1).multiplyScalar(-Math.sin(a) * s).addScaledVector(e2, Math.cos(a) * s);
      h.addScaledVector(d, -h.dot(d)).normalize();
      if (mayGo(c, d, h) && inMainSea(d)) { c.circleSide = s; return (c.circleMark = d); }
    }
  }
  return (c.circleMark = null);
}
/** The ocean shark's goal and speed while it hunts (see above), or null: as before (the rest of stalk). */
/** Shark c sets off on its leap at a bird up m over the water (see SHARK_JUMP_MIN). */
function sharkLeap(c, up) {
  c.mode = 'lunge'; c.timer = 0; c.bitten = false; c.lungeInWater = true; c.runup = null;
  c.jump = { t: 0, v0: c.speed };
  // (Its Attack clip paced to toss its head up as it reaches the top: about there in ~1 s at its own pace.)
  const exit = Math.min(c.speed * Math.sin(SHARK_JUMP_PITCH), Math.sqrt(2 * SHARK_JUMP_G * (up + BIRD_MIDDLE + 0.5)));
  c.jumpClip = THREE.MathUtils.clamp(1.05 / (0.6 + exit / SHARK_JUMP_G), 0.5, 1.8);
}
const SHARK_ALERT = 1; // s: the Triggered clip (a start, its head jerked round), as it first notices the bird
function sharkMind(c, p, bird, low, wn, close, dist, k, dt) {
  // (Noticing the bird, from patrolling or searching: a start (the Triggered clip) as it turns to it.)
  c.alertT = Math.max(0, (c.alertT ?? 0) - dt);
  if ((c.sees || c.feels) && (c.state === 'patrol' || c.state === 'search' || !c.state)) c.alertT = SHARK_ALERT;
  const reach = PLANET.height(bird) < SEA && inMainSea(bird) && !p.onRock; // (water under the bird, at the edge of deep water it can get to (SEA_MAP))
  // (Off on a run-up, the bird behind it out of sight: it still knows where it is, as long as it remembers.)
  if (c.sees || c.feels || (c.runup && c.memory > 0)) {
    const up = p.pos.distanceTo(PLANET.center) - R;
    if (reach && up > SHARK_JUMP_MIN && up < SHARK_JUMP_MAX) {
      // (A bird in the air within a leap: fast enough, near, and it ahead: the leap. Else a run-up: off
      // and down for room, then in at it from below, gathering speed; past it too slow: off again.)
      const side = _sd.copy(bird).sub(c.dir).addScaledVector(c.dir, -_sd.dot(c.dir));
      const ahead = side.lengthSq() > 1e-12 && side.normalize().dot(c.heading) > Math.cos(LUNGE_ARC);
      if (ahead && dist < LUNGE_RANGE * k && canLeap(c, c.speed, up) && !c.yields) {
        sharkLeap(c, up); return null;
      }
      c.state = 'runup';
      if (c.runup !== 'in' && c.runup !== 'out') c.runup = dist > SHARK_RUNUP * 0.6 ? 'in' : 'out';
      if (c.runup === 'out') {
        if (dist > SHARK_RUNUP * 0.85) c.runup = 'in';
        const away = _sk.copy(c.dir).sub(bird); away.addScaledVector(bird, -away.dot(bird));
        if (away.lengthSq() < 1e-12) away.copy(c.heading).negate();
        const goal = bird.clone().addScaledVector(away.normalize(), SHARK_RUNUP / R).normalize();
        return { goal, speed: SEA_CRUISE };
      }
      if (dist < LUNGE_RANGE * k * 0.5 && !canLeap(c, c.speed, up)) c.runup = 'out'; // (under it and too slow)
      return { goal: bird, speed: dist < SHARK_RUNUP ? SPRINT_SWIM : SHARK_CHASE }; // (in at it flat out: that's what the run-up is for)
    }
    c.runup = null;
    if (reach && low) { c.state = 'chase'; return { goal: bird, speed: SHARK_CHASE + (SPRINT_SWIM - SHARK_CHASE) * close * close }; }
    if (reach) { c.state = 'shadow'; return { goal: bird, speed: dist > 15 ? SEA_CRUISE : SEA_ROAM }; }
    c.state = 'circle';
    const m = circleMark(c, bird, wn?.dist ?? 0, dt);
    return m ? { goal: m, speed: SHARK_CIRCLE } : null;
  }
  if (c.memory > 0 || c.searchT > 0) {
    const at = c.lastSeen, wl = waterNear(at);
    // (Still there, out of its reach: round it, as if it saw it.)
    if (c.memory > 0 && wl.dist > 0) { c.state = 'circle'; const m = circleMark(c, at, wl.dist === Infinity ? 0 : wl.dist, dt); return m ? { goal: m, speed: SHARK_CIRCLE } : null; }
    if (c.memory > 0 && wl.dist === 0 && inMainSea(at) && at.angleTo(c.dir) * R > 10) { c.state = 'investigate'; return { goal: at, speed: SEA_CRUISE }; }
    c.memory = 0; c.state = 'search';
    const m = circleMark(c, at, wl.dist === Infinity ? 0 : wl.dist, dt);
    return m ? { goal: m, speed: SEA_ROAM } : null;
  }
  c.state = 'patrol';
  c.patrolT = (c.patrolT ?? 0) - dt;
  const anchor = wn?.at ?? c.dir;
  if (!c.patrol || c.patrolT <= 0 || c.patrol.angleTo(c.dir) * R < 8) { c.patrol = patrolSpot(c, anchor); c.patrolT = SEA_PATROL_TIME; }
  return { goal: c.patrol, speed: SEA_ROAM };
}
/** The water nearest dir (within SEA_INLAND + a little): how far, and where (remembered by 4 m squares). */
const WATER_NEAR = new Map();
const _wn = new THREE.Vector3(), _w1 = new THREE.Vector3(), _w2 = new THREE.Vector3();
function waterNear(dir) {
  const key = tkey(Math.floor((dir.x * R) / 4), Math.floor((dir.y * R) / 4), Math.floor((dir.z * R) / 4));
  let v = WATER_NEAR.get(key);
  if (v) return v;
  v = { dist: Infinity, at: null };
  const open = (d) => PLANET.height(d) < SEA - SEA_DEEP && !PORTALS_B.some((Q) => Q.covers(d, SEA_PORTAL + 10)); // (deep water for the hammerhead, not an opening's pond)
  if (open(dir)) v = { dist: 0, at: dir.clone() };
  else {
    _w1.set(0, 1, 0).cross(dir); if (_w1.lengthSq() < 1e-6) _w1.set(1, 0, 0).cross(dir);
    _w1.normalize(); _w2.crossVectors(dir, _w1);
    for (let m = 3; m <= SEA_INLAND + 30 && !v.at; m += 3) {
      const n = Math.max(8, Math.round(m * 1.2));
      for (let a = 0; a < n; a++) {
        const t = (a / n) * Math.PI * 2;
        _wn.copy(dir).addScaledVector(_w1, (Math.cos(t) * m) / R).addScaledVector(_w2, (Math.sin(t) * m) / R).normalize();
        if (open(_wn)) { v = { dist: m, at: _wn.clone() }; break; } // (water it can swim in)
      }
    }
  }
  if (WATER_NEAR.size > 60000) WATER_NEAR.clear();
  WATER_NEAR.set(key, v);
  return v;
}
const SEA_GRADE = 0.45; // rise per metre (about 24°)
const _sa = new THREE.Vector3(), _sb = new THREE.Vector3(), _sp = new THREE.Vector3();
function seaGround(dir, k) {
  _sa.set(0, 1, 0).cross(dir);
  if (_sa.lengthSq() < 1e-6) _sa.set(1, 0, 0).cross(dir);
  _sa.normalize();
  _sb.crossVectors(dir, _sa).normalize();
  const d = 2 * k; // (m: from its middle to its shoulders or hips)
  const h = (v, s) => Math.max(SEA, PLANET.height(_sp.copy(dir).addScaledVector(v, (s * d) / R).normalize()));
  for (const v of [_sa, _sb]) {
    const a = h(v, 1), b = h(v, -1), m = Math.max(SEA, PLANET.height(dir));
    if (Math.abs(a - m) > SEA_GRADE * d || Math.abs(m - b) > SEA_GRADE * d) return false;
  }
  return true;
}
/*
 * The sea crocodile finds its way (user: it got stuck at a tree). Tree trunks and big rocks are in its
 * way (kept in a grid, so only those near by are looked at), and when the straight way to where it's
 * going is blocked (trunks, ground too steep, its limit inland) it plans a route round on a grid of
 * ROUTE_CELL m squares about it (A*, the squares tried only as the search reaches them), and follows
 * it, planning again every ROUTE_EVERY s, or as soon as the bird has moved on.
 */
const TRUNK_CELL = 8; // m
const ROUTE_CELL = 4, ROUTE_HALF = 40, ROUTE_EVERY = 2, ROUTE_TRIES = 3000, ROUTE_MS = 2;
let TRUNKS = null, TRUNKS_OF = null;
const tkey = (x, y, z) => ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);
function trunkGrid() {
  if (TRUNKS && TRUNKS_OF === COLLIDERS[0]) return TRUNKS; // (the bird's world's: swapped as it crosses)
  TRUNKS = new Map(); TRUNKS_OF = COLLIDERS[0];
  for (const t of COLLIDERS) {
    if (t.body !== PLANET || !t.dir) continue;
    const p = t.dir;
    const k = tkey(Math.floor((p.x * R) / TRUNK_CELL), Math.floor((p.y * R) / TRUNK_CELL), Math.floor((p.z * R) / TRUNK_CELL));
    (TRUNKS.get(k) ?? TRUNKS.set(k, []).get(k)).push(t);
  }
  return TRUNKS;
}
/** No trunk or big rock within clear m (plus its own size) of dir. */
function clearOfTrunks(dir, clear) {
  const g = trunkGrid();
  const x = Math.floor((dir.x * R) / TRUNK_CELL), y = Math.floor((dir.y * R) / TRUNK_CELL), z = Math.floor((dir.z * R) / TRUNK_CELL);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let l = -1; l <= 1; l++) {
    const list = g.get(tkey(x + i, y + j, z + l));
    if (list) for (const t of list) { const m = clear + t.radius; if (t.dir.distanceToSquared(dir) * R * R < m * m) return false; }
  }
  return true;
}
const _ra = new THREE.Vector3(), _rb = new THREE.Vector3(), _rp = new THREE.Vector3();
/** Is the straight way from c to goal open (its first 40 m)? */
function wayOpen(c, goal, from = c.dir) {
  const far = Math.min(40, goal.angleTo(from) * R);
  _ra.copy(goal).sub(from); tangent(_ra, from);
  for (let m = 3; m <= far; m += 3) if (!mayGo(c, _rp.copy(from).addScaledVector(_ra, m / R).normalize())) return false;
  return true;
}
/**
 * Where shark c waits for a bird it can't reach (on land, or over water too shallow for it): the water
 * nearest the bird that it can get to from where it is, found by planning its way toward the bird
 * (planRoute ends at the reachable square nearest it), planned again once the bird has moved 10 m on.
 * Till the first plan is done: fallback. (User 2026-12-22: it pushed against the shore, not knowing
 * it couldn't go on.)
 */
function waitSpot(c, bird, fallback) {
  if (c.waitPlanner) {
    const step = c.waitPlanner.next();
    if (step.done) { const r = step.value; c.waitAt = r?.length ? r[r.length - 1].clone() : c.dir.clone(); c.waitPlanner = null; }
  } else if (!c.waitFor || c.waitFor.angleTo(bird) * R > 10) { c.waitFor = bird.clone(); c.waitPlanner = planRoute(c, bird); }
  return c.waitAt ?? fallback;
}
/** A route from c toward goal round what's in the way: a list of directions (to the reachable square
 * nearest the goal, if the goal itself can't be reached), or null. */
function* planRoute(c, goal) {
  let t0 = performance.now(); // (a few ms a frame at most: it carries on next frame)
  const e1 = _ra.set(0, 1, 0).cross(c.dir); if (e1.lengthSq() < 1e-6) e1.set(1, 0, 0).cross(c.dir);
  e1.normalize();
  const e2 = _rb.crossVectors(c.dir, e1).normalize();
  const o = c.dir.clone(), b1 = e1.clone(), b2 = e2.clone();
  const at = (i, j) => o.clone().addScaledVector(b1, (i * ROUTE_CELL) / R).addScaledVector(b2, (j * ROUTE_CELL) / R).normalize();
  // The goal, in squares (clamped to the grid).
  const g = goal.clone().sub(o);
  const gi = THREE.MathUtils.clamp(Math.round((g.dot(b1) * R) / ROUTE_CELL), -ROUTE_HALF, ROUTE_HALF);
  const gj = THREE.MathUtils.clamp(Math.round((g.dot(b2) * R) / ROUTE_CELL), -ROUTE_HALF, ROUTE_HALF);
  const W = 2 * ROUTE_HALF + 1, id = (i, j) => (i + ROUTE_HALF) * W + (j + ROUTE_HALF);
  const open = new Map(); // id → passable
  const pass = (i, j) => { const k = id(i, j); let v = open.get(k); if (v === undefined) { v = mayGo(c, at(i, j)); open.set(k, v); } return v; };
  const cost = new Map(), from = new Map(), heap = [];
  const hd = (i, j) => Math.hypot(i - gi, j - gj);
  const push = (f, k) => { heap.push([f, k]); let n = heap.length - 1; while (n > 0) { const p = (n - 1) >> 1; if (heap[p][0] <= heap[n][0]) break; [heap[p], heap[n]] = [heap[n], heap[p]]; n = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let n = 0; for (;;) { const a = 2 * n + 1, b = a + 1; let m = n; if (a < heap.length && heap[a][0] < heap[m][0]) m = a; if (b < heap.length && heap[b][0] < heap[m][0]) m = b; if (m === n) break; [heap[m], heap[n]] = [heap[n], heap[m]]; n = m; } } return top; };
  const s0 = id(0, 0);
  cost.set(s0, 0); push(hd(0, 0), s0);
  let best = s0, bestH = hd(0, 0), tries = 0;
  while (heap.length && tries++ < ROUTE_TRIES) {
    if ((tries & 15) === 0 && performance.now() - t0 > ROUTE_MS) { yield null; t0 = performance.now(); }
    const [, k] = pop();
    const i = Math.floor(k / W) - ROUTE_HALF, j = (k % W) - ROUTE_HALF;
    const h = hd(i, j);
    if (h < bestH) { bestH = h; best = k; }
    if (h === 0) break;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      if (!di && !dj) continue;
      const ni = i + di, nj = j + dj;
      if (Math.abs(ni) > ROUTE_HALF || Math.abs(nj) > ROUTE_HALF || !pass(ni, nj)) continue;
      if (di && dj && (!pass(i + di, j) || !pass(i, j + dj))) continue; // (no cutting a corner)
      const nk = id(ni, nj), nc = cost.get(k) + (di && dj ? Math.SQRT2 : 1);
      if (nc < (cost.get(nk) ?? Infinity)) { cost.set(nk, nc); from.set(nk, k); push(nc + hd(ni, nj), nk); }
    }
  }
  if (best === s0) return null;
  const route = [];
  for (let k = best; k !== s0; k = from.get(k)) route.push(at(Math.floor(k / W) - ROUTE_HALF, (k % W) - ROUTE_HALF));
  return route.reverse();
}
/** Where the sea crocodile heads, making for goal: straight there if the way is open, else along its route. */
function seaRoute(c, goal, dt) {
  c.routeT = (c.routeT ?? 0) - dt;
  if (wayOpen(c, goal)) { c.route = null; return goal; }
  if (!c.planner && (!c.route || c.routeT <= 0 || c.routeGoal.angleTo(goal) * R > 8)) {
    c.planner = planRoute(c, goal); c.routeT = ROUTE_EVERY; c.routeGoal = goal.clone();
  }
  if (c.planner) {
    const t0 = performance.now();
    const step = c.planner.next();
    c.planMs = Math.max(c.planMs ?? 0, performance.now() - t0); // (for tests: the longest frame's share)
    if (step.done) { c.route = step.value; c.planner = null; }
  }
  if (!c.route?.length) return goal;
  // On to the farthest point of the route it can go straight to (so it doesn't zig-zag square by square).
  while (c.route.length > 1 && (c.route[0].angleTo(c.dir) * R < 4 || wayOpen(c, c.route[1]))) c.route.shift();
  return c.route[0];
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
  return ALL_CROCS.some((o) => o !== c && o.kind !== 'sea' && o.world === c.world && (POOL.body(o.dir) === b || POOL.body(o.home) === b));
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
  if (c.kind === 'sea') {
    c.home = c.lake ? c.lake.clone() : seaSpot(c.r, birdDir, SEA_CLEAR, c);
    c.dir.copy(c.home); c.tilt.copy(c.dir); c.base = undefined; c.speed = 0; c.y = LURK_Y;
    c.mode = 'stalk'; c.timer = 0; c.prey = null;
    return true;
  }
  for (let k = 0; k < 60; k++) {
    const spot = SHORE_SPOTS[Math.floor(c.r() * SHORE_SPOTS.length)];
    if (spot.angleTo(c.dir) < NEW_WATER || (birdDir && spot.angleTo(birdDir) < CLEAR_OF_BIRD)) continue;
    if (ALL_CROCS.some((o) => o !== c && o.world === c.world && spot.angleTo(o.dir) < NEW_WATER)) continue;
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
    kind, index: i, size: kind === 'giant' ? GIANT : kind === 'sea' ? SEA_SIZE : 1,
    world: kind === 'sea' ? WORLD_B : WORLD_A,
    pool: kind === 'giant' ? (home === POOL2.lair ? POOL2 : POOL) : null, // (a giant's own pond)
    // stalk | watch | lunge | carry | rest | wander | lair (the giant's nest; the guard's post). The
    // second hunter starts out roaming its own water (the first is nearer the bird's start).
    mode: { hunter: i === 0 ? 'stalk' : 'wander', wanderer: 'wander', giant: 'lair', guard: 'lair', sea: 'stalk' }[kind],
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

function glowingBelly(material, color = BELLY_GLOW) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBellyGlow = bellyStrength;
    shader.uniforms.uBellyColor = { value: color };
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
    // Its own skin, if it has one (the sea crocodile's sand: user): the same material, another picture.
    if (croc.skin) {
      root.traverse((o) => {
        if (!o.isMesh || /Eyes/.test(o.name)) return;
        if (!croc.skinMaterial) { croc.skinMaterial = Object.assign(o.material.clone(), { map: croc.skin }); glowingBelly(croc.skinMaterial, croc.glow ?? BELLY_GLOW); }
        o.material = croc.skinMaterial;
      });
    }
    const mixer = new THREE.AnimationMixer(root);
    const actions = {};
    for (const clip of animations) {
      const a = mixer.clipAction(clip);
      if (clip.name === 'bite' || clip.name === 'landbite' || clip.name.startsWith('hit')) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      actions[clip.name] = a;
    }
    croc.obj = root; // (for tests)
    croc.farParts = farParts(root);
    // Where the catch is held: between the jaws, fixed to the head (worked out in the rest pose, in
    // the model's own cm), the bird crosswise, hanging on its side.
    root.updateMatrixWorld(true);
    const head = root.getObjectByName('Head');
    const mouthLocal = head.worldToLocal(new THREE.Vector3(0, 40, 160));
    // (Level, its back up (user: not on its side, its wings out of the head): one wing inside the head, hidden
    // (Bird.jsx), the other out past the snout, beating.)
    const held = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)));
    const holdLocal = head.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(held);
    actions.lurk.play();
    croc.anim = 'lurk';
    // (Drawn as something else, the hammerhead (SharkBody): its own body unseen, still moving and biting.)
    if (croc.hidden) root.traverse((o) => { if (o.isMesh) o.visible = false; });
    skippable(root); // (its bones placed only while it may be seen: Still.jsx)
    if (croc.hidden) {
      // (Its own bones never placed as it's drawn, unseen: only the hammerhead on it; and by hand, the few
      // its back is measured from, for the bird to stand on.)
      root.userData.only = (o) => o.userData.shark;
      const sections = crossSections(root, SCALE * croc.size);
      return { root, mixer, actions, current: 'lurk', head: root, mouthLocal: new THREE.Vector3(0, 4, 139), holdLocal: held, sections, chain: boneChain(root, sections.map((s) => s.bone)) };
    }
    return { root, mixer, actions, current: 'lurk', head, mouthLocal, holdLocal, sections: crossSections(root, SCALE * croc.size) };
  }, [scene, animations, croc]);
  useEffect(() => () => inst.mixer.stopAllAction(), [inst]);

  const tmp = useMemo(() => ({ up: new THREE.Vector3(), to: new THREE.Vector3(), right: new THREE.Vector3(), m: new THREE.Matrix4(), next: new THREE.Vector3(), snout: new THREE.Vector3(), bird: new THREE.Vector3(), fa: new THREE.Vector3(), fb: new THREE.Vector3(), fn: new THREE.Vector3(), h0: new THREE.Vector3(), n: new THREE.Vector3(), fwd: new THREE.Vector3(), pitch: new THREE.Quaternion() }), []);

  const play = (name, rate = 1, fade = 0.3) => {
    if (croc.hit && name !== croc.hit.name) return; // (hit: its reaction plays through first)
    const a = inst.actions[name];
    a.setEffectiveTimeScale(rate);
    croc.anim = name; croc.animRate = rate;
    if (inst.current === name) return;
    a.reset().play();
    inst.actions[inst.current].crossFadeTo(a, fade, false);
    inst.current = name;
  };

  useFrame(({ camera }, rawDt) => {
    const g0 = group.current;
    // (Resting in the other world from the bird: its bones placed only when it can be seen, user: speed.)
    // (Not drawn either while its bones aren't placed: one never yet seen kept the bones worked out on
    // loading, without its size, and stuck out of the planet, a hammerhead some 400 m long: user.)
    if (g0 && !THREAT.paused && WORLDS.bird !== croc.world) inst.root.visible = !(inst.root.userData.skip = !(croc.seen = g0.matrixWorldAutoUpdate = inView(camera, croc.world, g0.position, 8 * croc.size)));
    if (THREAT.paused || WORLDS.bird !== croc.world) return; // (paused with the game: frozen mid-move; and while the bird is in the other world)
    // On the screen (or near the bird, or striking or carrying): animated, its bones placed. Off it: only moved.
    // (The marsh's alligators: lying under its brown water farther than MARSH_UNSEEN from the bird, they
    // can't be seen: not drawn or animated, only moved (user: speed).)
    const unseenSunk = croc.world === WORLD_C && croc.y < LURK_Y + 0.1 && (!THREAT.player || g0.position.distanceTo(THREAT.player.pos) > MARSH_UNSEEN);
    const seen = !g0 || croc.mode === 'carry' || croc.mode === 'lunge' || (!unseenSunk && ((THREAT.player && g0.position.distanceTo(THREAT.player.pos) < 30 * croc.size) || inView(camera, croc.world, g0.position, 8 * croc.size)));
    croc.seen = seen; inst.root.userData.skip = !seen; inst.root.visible = seen;
    far(croc.farParts, camera.position.distanceTo(g0.position) > FAR_AT * croc.size);
    const dt = Math.min(rawDt, 0.1);
    bellyStrength.value = 0.35 + 1.1 * GLOW.night;
    const c = croc;
    // Struck by the wolf (user): its reaction to the side it was hit from (Player sets hitFrom: F, FL,
    // FR), on land or swimming; it holds where it is till that's played through, then goes on.
    if (c.hitFrom && inst.actions['hit' + c.hitFrom]) {
      const name = 'hit' + c.hitFrom + (c.land === false ? 'Swim' : '');
      c.hit = { name, t: 0, len: inst.actions[name].getClip().duration, dir: c.dir.clone(), heading: c.heading.clone() };
      if (inst.current === name) inst.actions[name].reset().play();
    }
    c.hitFrom = null;
    const k = c.size; // (the giant: everything about it twice as big)
    const { up, to, right, m, next, snout, bird } = tmp;
    up.copy(c.dir);
    const depth = depthAt(c.dir);
    const kd = c.kind === 'sea' ? 1 : k; // (the water it needs to swim, or go under: the sea crocodile's ocean is only 9 m deep, so it swims and dives at the others' depths)
    // (The sea crocodile, though, walks wherever it can stand, as the others do at their size: user.)
    const swimming = depth > SWIM_DEPTH * (c.kind === 'sea' ? k : kd);
    const wading = false; // (once the sea crocodile, on the bottom in the shallows or on land; the hammerhead never: it swims)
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
    if (c.arrived && p) { c.arrived = false; relocate(c, tmp.bird.copy(p.pos).sub(PLANET.center).normalize()); }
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
    } else if (c.kind === 'sea') {
      // (What it senses of the bird: see sharkMind. It stays on the hunt (mode stalk) all the while; whether
      // it knows where the bird is decides only what it does.)
      sharkSenses(c, p, bird, alive, dt);
      knows = alive;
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
      knows = alive && bird.angleTo(c.dir) * R < (c.range ?? GUARD_RANGE);
      if (!knows && (c.mode === 'stalk' || c.mode === 'watch')) c.mode = 'lair';
      if (knows && c.mode === 'lair') { c.mode = 'stalk'; c.timer = 0; }
    }

    let goal = null, speed = 0, close = 0; // close: 0 stalking from afar … 1 the final burst
    c.charging = false;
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
        const slow = c.kind === 'sea' ? SEA_CRUISE : swimming ? STALK_SWIM : STALK_WALK, fast = swimming ? SPRINT_SWIM : SPRINT_RUN;
        speed = c.kind === 'wanderer' ? slow : slow + (fast - slow) * close * close; // (the wanderer just follows, calmly)
        c.charging = !swimming && c.kind !== 'sea' && c.kind !== 'wanderer' && close > CHARGE_AT;
        if (c.charging) speed = Math.min(RUN_PACE * k * CHARGE_PACE, CHARGE_MAX);
        if (c.kind === 'giant' && c.stalkT < GIANT_NOTICE) speed = 0; // (noticing: still, turning to it)
        if (!roused && dist < LUNGE_RANGE * k * 0.8) speed = 0; // (near enough: it holds there, ready, till it may strike)
        // (Every one of them comes on fully under the water and bursts up from below to strike, unseen till then.)
        // (Only at a bird in front of it, within LUNGE_ARC either side: one behind it has to come round
        // to first, swimming round in a curve: it can't spin round in its lunge: user.)
        const inFront = to.copy(bird).sub(c.dir).addScaledVector(c.dir, -to.dot(c.dir)).normalize().dot(c.heading) > Math.cos(LUNGE_ARC);
        // (The hammerhead strikes only at a bird over the water: user, it rose up after one on land.)
        const reachable = c.kind !== 'sea' || (PLANET.height(bird) < SEA && !p.onRock && (!c.rainOnly || c.raining) && !c.yields); // (not on a rock either: user; the little ones only in the rain)
        const airborne = c.kind === 'sea' && birdUp > SHARK_JUMP_MIN; // (in the air: only a leap reaches it, and only fast enough: sharkMind)
        // (The wolf (user): struck only in the water or with its back to it; never as it attacks.)
        // (Where its head is, from the wolf, against the way the wolf faces.)
        const headAt = THREAT.backs[c.index]?.secs[0].p;
        const behind = headAt ? to.copy(headAt).sub(p.pos).addScaledVector(up, -to.copy(headAt).sub(p.pos).dot(up)).normalize().dot(p.face) : 1;
        const wolfOpen = !p.wolf || (!p.wolf.attacking && (p.wolf.inWater || behind < WOLF_BACK));
        if (!wolfOpen && dist < LUNGE_RANGE * k * 1.3) speed = 0; // (a wolf facing it: it holds off just out of reach, watching for its back)
        if (dist < LUNGE_RANGE * k && inFront && wolfOpen && (c.kind !== 'wanderer' || c.sees) && roused && reachable && (!airborne || canLeap(c, c.speed, birdUp))) {
          // In range: it always strikes.
          c.mode = 'lunge'; c.timer = 0; c.bitten = false; c.lungeInWater = swimming || c.kind === 'sea';
          if (airborne) sharkLeap(c, birdUp);
          // Bursting up out of the water.
          if (swimming) emitSplash(snout.copy(c.dir).addScaledVector(c.heading, (SNOUT * k * 0.6) / R).setLength(R).add(PLANET.center), up, 14 * k);
        }
      } else if (alive) {
        // A bird up high: it follows underneath, and waits.
        speed = dist > WAIT_UNDER * k ? (swimming ? STALK_SWIM : STALK_WALK) : 0;
      }
      // The sea crocodile, the bird farther inland than it goes: back to the water's edge, to wait there.
      // (In the water it comes as near as the water lets it, and waits there; on land, it turns back.)
      const wn = c.kind === 'sea' && alive ? waterNear(bird) : null;
      // (The lake's one, the bird too far off: it roams its lake. The ocean's little ones: unless it rains.)
      c.raining = c.rainOnly && alive && rainAt(tmp.fa.copy(bird).multiplyScalar(R), WORLD_TIME.t) > STORMY;
      c.yields = c.kind === 'sea' && !c.lake && alive && seaHunter(bird) !== c; // (another of the ocean's is hunting)
      const far = (c.calm && (c.rainOnly ? !c.raining : dist > LAKE_SENSE)) || c.yields;
      c.holdWater = far || (!!wn && wn.dist > 0); // (the bird on land: it comes to the water nearest it, and strikes from there if it can reach)
      // (No open water near the bird at all, or none it can get to: it roams where it got to.)
      // (The ocean's: the water nearest the bird it can really get to, worked out over a few frames (waitSpot);
      // where it is meanwhile. The lake's: the water nearest the bird.)
      const near = c.holdWater && !far && wn?.at && !c.lake ? waitSpot(c, bird, c.dir) : wn?.at ?? null;
      if (!c.holdWater || far) { c.waitFor = null; c.waitAt = null; c.waitPlanner = null; }
      const at = near && (!c.lake || near.angleTo(c.lake) * R < LAKE_REACH) ? near : null;
      if (far && !c.lake && ((c.roamT = (c.roamT ?? 0) - dt) <= 0 || !c.roamAt)) { c.roamAt = c.rainOnly ? inletSpot(c) : seaSpot(c.r, bird, SEA_CLEAR, c) ?? c.dir.clone(); c.roamT = ROAM_MOVE; }
      const anchor = c.holdWater ? (far ? c.lake ?? c.roamAt : at ?? (c.anchor ??= c.dir.clone())) : (c.anchor = null);
      if (c.holdWater && anchor) {
        // (The hammerhead: roaming the deep water near it, never waiting still (user).)
        c.patrolT = (c.patrolT ?? 0) - dt;
        if (!c.patrol || c.patrolT <= 0 || c.patrol.angleTo(c.dir) * R < 8 || c.patrol.angleTo(anchor) * R > SEA_PATROL + 10) {
          c.patrol = patrolSpot(c, anchor); c.patrolT = SEA_PATROL_TIME;
        }
        goal = c.patrol;
        speed = anchor.angleTo(c.dir) * R > SEA_PATROL + 10 ? Math.max(speed, SEA_CRUISE) : SEA_ROAM;
      } else c.patrol = null;
      // The ocean's sharks, hunting: patrol, chase, circle, search (sharkMind).
      if (c.kind === 'sea' && !c.lake && alive && !far && !overBack && c.mode === 'stalk') {
        const m = sharkMind(c, p, bird, low, wn, close, dist, k, dt);
        if (m) { goal = m.goal; speed = m.speed; }
      } else if (c.kind === 'sea') c.state = far ? 'away' : null;
    } else if (c.mode === 'lunge') {
      c.timer += dt;
      if (alive) { goal = bird; speed = 1.5 * LUNGE_PACE; }
      if (alive && !c.bitten) {
        // Aiming the snap: each moment it closes what's left of the gap between its jaws and the
        // bird's middle by the time they shut: forward, sideways, and up or down.
        const jaws = snout.copy(inst.mouthLocal).applyMatrix4(inst.head.matrixWorld);
        const gap = to.copy(p.pos).addScaledVector(up, BIRD_MIDDLE).sub(jaws);
        const left = Math.max(dt, c.jump ? c.jump.left ?? 1 : BITE_AT - c.timer), f = Math.min(1, dt / left);
        // (Allowing for the lift of its head as the jaws shut, and for the rise or dip of its body and
        // head already on the way.)
        const coming = (c.place ?? c.base ?? 0) - (c.base ?? 0) - (Math.sin(c.dipTo ?? 0) - Math.sin(c.dip ?? 0)) * SNOUT * k;
        const rise = gap.dot(up) - JAW_LIFT * k - coming;
        gap.addScaledVector(up, -rise);
        // (In the leap, nose up, its jaws are back from where they'll be once it levels at the top.)
        const ahead = gap.dot(c.heading) - (c.jump ? SNOUT * k * (1 - Math.cos(c.dip ?? 0)) : 0);
        speed = THREE.MathUtils.clamp(ahead / left, 0, 8);
        gap.addScaledVector(c.heading, -Math.max(0, ahead)); // (what's left: sideways, and back if the bird is behind its jaws)
        const slide = Math.min(gap.length() * f, AIM_SLIDE * k * dt);
        if (slide > 1e-5) c.dir.addScaledVector(gap.normalize(), slide / R).normalize();
        if (c.jump) {
          // (The leap: how high its body must be at the snap for its jaws to be at the bird's middle;
          // till it leaves the water: then it's committed, and the bird may yet get out of the way.)
          c.jump.jawsUp ??= jaws.distanceTo(PLANET.center) - (c.base ?? R); // (as it sets off, level: as it will be at the top)
          if (!c.jump.phase || c.jump.phase === 'dip' || c.jump.phase === 'climb') c.jump.top = p.pos.distanceTo(PLANET.center) + BIRD_MIDDLE - c.jump.jawsUp;
          c.aim = 0;
        } else c.aim = THREE.MathUtils.clamp((c.aim ?? 0) + THREE.MathUtils.clamp(rise * f, -AIM_DROP * k * dt, AIM_DROP * k * dt), -2 * k, (c.lungeInWater ? 1.2 + LURK_Y - STRIKE_Y : 1.2) * k); // (in the water, with its body lower, its head reaches that much higher)
      }
      // The jaws snap: caught if the bird is within reach of the snout.
      if (!c.bitten && (c.jump ? !!c.jump.apex : c.timer >= BITE_AT)) {
        c.bitten = true;
        snout.copy(inst.mouthLocal).applyMatrix4(inst.head.matrixWorld); // between its jaws, as they are now
        const gap = to.copy(p.pos).addScaledVector(up, BIRD_MIDDLE).sub(snout), rise = gap.dot(up);
        const across = gap.addScaledVector(up, -rise).length();
        const contact = alive && across < BITE_REACH * k && Math.abs(rise) < BITE_HEIGHT * k;
        const missed = contact && c.r() < (c.kind === 'giant' ? GIANT_MISS : MISS);
        if (alive) c.bite = { across, rise, contact, missed, fwd: gap.dot(c.heading) }; // (for tests)
        if (contact && !missed && !p.wolf?.attacking && THREAT.eat && THREAT.eat(up.clone())) { // (a wolf fighting back isn't taken: user)
          // Got it: it turns away and makes off with the bird in its jaws.
          c.mode = 'carry'; c.timer = 0; c.prey = p;
          c.away.copy(c.heading).negate().applyAxisAngle(up, (c.r() - 0.5) * 1.4);
        }
        // The jaws slam down into the water.
        if (swimming) emitSplash(snout.copy(c.dir).addScaledVector(c.heading, (SNOUT * k) / R).setLength(R).add(PLANET.center), up, 8 * k);
      }
      if (c.mode === 'lunge' && (c.jumpClip ? (c.bitten && (!c.jump || c.jump.phase === 'wet')) || c.timer > 8 : c.timer > inst.actions[c.lungeInWater ? 'bite' : 'landbite'].getClip().duration / LUNGE_PACE)) { c.mode = 'rest'; c.timer = 0; c.jumpClip = 0; }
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
    } else if (c.mode === 'flee') {
      // Struck by the wolf: it makes off away from it for a while (user), then rests.
      c.timer += dt;
      if (p) { c.away.copy(c.dir).sub(bird); tangent(c.away, up); }
      if (!clearAhead(c, c.away)) {
        for (let a = 1; a <= 8; a++) {
          const way = to.copy(c.away).applyAxisAngle(up, (a % 2 ? 1 : -1) * Math.ceil(a / 2) * 0.4);
          if (clearAhead(c, way)) { c.away.copy(way); break; }
        }
      }
      goal = next.copy(c.dir).addScaledVector(c.away, 0.2);
      speed = swimming ? CARRY_SWIM : CARRY_RUN;
      if (c.timer > FLEE_FOR) { c.mode = 'rest'; c.timer = 0; }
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
      // (On land at its walk, never the trot: going home it looked to be running: user.)
      speed = c.home.angleTo(c.dir) * R > 2 ? (c.land ? Math.min(1.7, STALK_WALK * k) : WANDER_SWIM * 1.5) : 0;
    } else if (c.mode === 'rest') {
      c.timer += dt;
      if (c.timer > (c.kind === 'sea' ? SEA_REST : REST)) { c.mode = 'stalk'; c.timer = 0; }
    }

    // (The sea crocodile: round whatever is in its way.)
    // (The little ones keep clear of the big one and of each other: too near, they make away from it.)
    // (All the ocean's keep apart (user), the big one too, all but the one hunting: away from every one
    // too near; hemmed in near another for CROWD_TIME, it goes off to somewhere new.)
    if (c.kind === 'sea' && !c.lake && c.mode !== 'lunge' && c.mode !== 'carry' && SEA_HUNT.active !== c) {
      let away = null;
      for (const o of THREAT.sharks) {
        if (o === c || o.lake || o.world !== c.world) continue;
        const keep = o.avoid && c.avoid ? AVOID_SMALL : AVOID_BIG;
        const m = o.dir.angleTo(c.dir) * R;
        if (m < keep) (away ??= new THREE.Vector3()).addScaledVector(tmp.fa.copy(c.dir).sub(o.dir).normalize(), 1 - m / keep + 0.2);
      }
      if (away && away.lengthSq() > 1e-8) {
        // (To somewhere clear of them all, if it has one to go to (the way round found by seaRoute): else
        // straight away, which can pin it on a shore.)
        if ((c.repickT = (c.repickT ?? 0) - dt) <= 0 && (!c.roamAt || THREAT.sharks.some((o) => o !== c && !o.lake && o.world === c.world && o.dir.angleTo(c.roamAt) * R < AVOID_BIG))) { c.repickT = 2; c.roamT = ROAM_MOVE; c.roamAt = c.rainOnly ? inletSpot(c) : seaSpot(c.r, c.dir, 0.3, c); }
        goal = c.roamAt && THREAT.sharks.every((o) => o === c || o.lake || o.world !== c.world || o.dir.angleTo(c.roamAt) * R >= AVOID_BIG) ? c.roamAt : c.dir.clone().addScaledVector(away.normalize(), 0.3).normalize();
        speed = Math.max(speed, SEA_CRUISE);
        c.patrolT = 0;
        if ((c.crowdT = (c.crowdT ?? 0) + dt) > CROWD_TIME) { c.crowdT = 0; c.roamT = 0; c.patrol = null; }
      } else c.crowdT = 0;
    }
    if (goal && c.kind === 'sea' && c.mode !== 'lunge') goal = seaRoute(c, goal, dt);
    // (Blocked, a shark keeps to its way round for a moment rather than turning straight back at what
    // blocked it, which shook it; blocked for long, it picks somewhere else to go.)
    if (c.kind === 'sea' && c.mode !== 'lunge' && (c.detourT = (c.detourT ?? 0) - dt) > 0 && c.detourDir) goal = tmp.fa.copy(c.dir).addScaledVector(c.detourDir, 0.2).normalize();
    const heading0 = c.kind === 'sea' ? tmp.h0.copy(c.heading) : null; // (its heading as the frame began: see SHARK_TURN)
    // Turn toward the goal (deliberately while stalking) and move, over water or land.
    if (goal) {
      to.copy(goal).addScaledVector(up, -goal.dot(up));
      if (to.lengthSq() > 1e-10) {
        to.normalize();
        const turn = (c.mode === 'carry' && c.kind === 'giant' ? 0.7 : c.mode === 'lunge' || c.mode === 'carry' ? 4 : 0.8 + 3 * close) * (c.kind === 'sea' ? SEA_TURN : 1); // (the giant turns for home slowly; the sea crocodile quick)
        if (c.mode !== 'lunge') {
          // No crocodile pivots on the spot: each swims (or walks) round in a curve, no tighter than
          // TURN_RADIUS times its size, so the slower it goes the slower it comes round (user). (Standing
          // still it can only edge round, slowly; the lunge whips round as before.)
          let ang = Math.atan2(right.crossVectors(c.heading, to).dot(up), c.heading.dot(to));
          // Coming round from nearly behind, it keeps turning the way it started (left or right), rather
          // than changing its mind every moment and shuddering on the spot.
          if (c.turnSign && Math.abs(ang) > 2.2 && Math.sign(ang) !== c.turnSign) ang = c.turnSign * (2 * Math.PI - Math.abs(ang));
          c.turnSign = Math.abs(ang) > 0.3 ? Math.sign(ang) : 0;
          const most = Math.max(EDGE_ROUND, c.speed / (TURN_RADIUS * k)) * dt;
          c.heading.applyAxisAngle(up, THREE.MathUtils.clamp(ang * (1 - Math.exp(-turn * dt)), -most, most));
          // Well off its course, with somewhere to go that isn't inside its turn: it keeps moving while it comes round.
          c.offCourse = Math.abs(ang) > 0.6;
          c.turning = c.offCourse && goal.angleTo(c.dir) * R > 1.5 * TURN_RADIUS * k;
        } else { c.heading.lerp(to, 1 - Math.exp(-turn * dt)); c.turning = c.offCourse = false; }
        tangent(c.heading, up);
      }
    }
    if (c.kind === 'wanderer' && c.mode !== 'lunge') speed *= CALM;
    if (c.kind === 'giant' && c.mode !== 'lunge') speed *= GIANT_PACE;
    if (c.kind === 'sea' && c.mode !== 'lunge') speed *= SEA_PACE * (c.calm ? LAKE_PACE : 1);
    // (Got as near as it can: it stops and waits a moment before trying again, rather than treading on the spot.)
    const held = c.kind === 'sea' && c.mode !== 'lunge' && (c.heldT = (c.heldT ?? 0) - dt) > 0;
    if (held) speed = 0;
    // Well off its course it goes no faster than lets it come round in a curve at OFF_COURSE_TURN rad/s.
    if (c.mode !== 'lunge' && c.offCourse) speed = Math.min(speed, OFF_COURSE_TURN * TURN_RADIUS * k);
    if (!held && c.mode !== 'lunge' && goal && c.turning && speed > 0) speed = Math.max(speed, (c.kind === 'sea' ? SEA_TURN_SWIM : TURN_SWIM) * (c.kind === 'giant' ? GIANT_PACE : 1)); // (coming round: under way)
    c.speed += (speed - c.speed) * (1 - Math.exp(-(c.mode === 'lunge' ? 20 : 3) * dt)); // (the lunge: at once)
    if (c.mode !== 'lunge') c.aim = (c.aim ?? 0) * Math.exp(-3 * dt);
    if (c.speed > 0.01) {
      next.copy(c.dir).addScaledVector(c.heading, (c.speed * dt) / R).normalize();
      if (c.mode === 'wander' && swimming && depthAt(next) < SWIM_DEPTH) { c.speed = 0; c.wanderT = 0; } // (wandering, it keeps to the water)
      else if (!mayGo(c, next) && !(c.kind === 'sea' && !mayGo(c, c.dir) && seaWorst(c, next, c.heading) <= seaWorst(c, c.dir, c.heading) && PLANET.height(next) <= PLANET.height(c.dir))) { // (the hammerhead, in water too shallow for it: free only to make for deeper)
        // The sea crocodile, at ground too steep for it: it bends round it, along the foot of the slope,
        // rather than stopping dead and starting again (which flicked its legs): user.
        let way = null;
        if (c.kind === 'sea') {
          // (The hammerhead: of the ways open to it all round, the one nearest where it means to go, looking
          // 2 m ahead along each; turning on the spot if it must, as a shark can.)
          const want = goal && to.lengthSq() > 0.5 ? to : c.heading;
          let best = -Infinity;
          for (let a = 1; a < 24; a++) {
            const w = tmp.fn.copy(c.heading).applyAxisAngle(up, (a * Math.PI * 2) / 24);
            const score = w.dot(want) + (c.lastWay ? 0.5 * w.dot(c.lastWay) : 0); // (keeping to the way it chose while that's open: no flip-flopping)
            if (score > best && mayGo(c, next.copy(c.dir).addScaledVector(w, 2 / R).normalize(), w)) { best = score; way = (way ?? tmp.fb).copy(w); }
          }
          if (!way) {
            // (None open: somewhere it shouldn't be, its nose swung over the shallows as it turned. The way
            // out to open water soonest: where its body would have the most water round it.)
            let low = Infinity;
            for (let a = 0; a < 24; a++) {
              const w = tmp.fn.copy(c.heading).applyAxisAngle(up, (a * Math.PI * 2) / 24);
              const h = seaWorst(c, next.copy(c.dir).addScaledVector(w, 2 / R).normalize(), w) + 0.3 * (1 - w.dot(want));
              if (h < low) { low = h; way = (way ?? tmp.fb).copy(w); }
            }
          }
          next.copy(c.dir).addScaledVector(way, (Math.max(c.speed, 0.8) * dt) / R).normalize();
        }
        if (way && c.kind === 'sea') {
          c.detourT = 1; (c.detourDir ??= new THREE.Vector3()).copy(way);
          if ((c.blockT = (c.blockT ?? 0) + dt) > 4) { c.blockT = 0; c.patrolT = 0; c.roamT = 0; }
        }
        if (way) {
          c.dir.copy(next);
          c.heading.lerp(way, 1 - Math.exp(-6 * dt));
          tangent(c.heading, c.dir);
        } else if (c.kind === 'sea') { c.speed *= Math.exp(-6 * dt); c.heldT = 0.3; c.patrolT = 0; } // (boxed in: it slows to a stop, and (roaming) picks somewhere else to go)
        else { c.speed = 0; if (c.mode === 'wander') c.wanderT = 0; } // (the giant never leaves its pool; the others never enter it)
      }
      else {
        c.dir.copy(next);
        tangent(c.heading, c.dir); // (keep the heading level as it travels round the planet)
      }
    }

    // Lying on the bottom of its pool (the giant, waiting): as on land, still, the body on the slope.
    // (A shark turns smoothly, never faster than SHARK_TURN (striking, SHARK_TURN_STRIKE): user, they shook.)
    if (heading0) {
      tangent(heading0, c.dir); tangent(c.heading, c.dir);
      const ang = Math.atan2(tmp.fn.crossVectors(heading0, c.heading).dot(c.dir), heading0.dot(c.heading));
      const most = (c.mode === 'lunge' ? SHARK_TURN_STRIKE : SHARK_TURN) * dt;
      if (Math.abs(ang) > most) { c.heading.copy(heading0).applyAxisAngle(c.dir, Math.sign(ang) * most); tangent(c.heading, c.dir); }
      (c.lastWay ??= new THREE.Vector3()).copy(c.heading);
    }
    const ground = PLANET.radius + PLANET.height(c.dir);
    const nesting = c.kind === 'giant' && (c.mode === 'lair' || c.mode === 'carry'); // (down to its nest)
    const onBottom = nesting && c.base !== undefined && c.base < ground + 0.3;

    // Animation: swimming strokes in the water, walking gaits on land, matched to its speed.
    // (Its legs keep a quicker beat than its size alone would give it: the sea crocodile crawls faster: user.)
    const ka = c.kind === 'sea' ? 2.6 : k;
    if (onBottom) play(c.speed > 0.15 ? 'walk' : 'idle', Math.max(0.4, c.speed / (WALK_PACE * ka)), 0.6);
    else if (c.mode === 'lunge' && !(c.mode === 'carry')) play(c.lungeInWater ? 'bite' : 'landbite', LUNGE_PACE, 0.15);
    else if (swimming) {
      // (Always its ordinary swim, even at a burst or making off with a catch (the sprint clip looked
      // sped up: user); a bigger crocodile's strokes are slower for the same speed, and never hurried.)
      // (The sharks: their slow swim unless chasing or going fast; their swim quicker the faster they go (user).)
      if (c.kind === 'sea' && c.speed > 0.25 && c.state !== 'chase' && c.speed <= SHARK_SLOW) play('lurk', THREE.MathUtils.clamp(c.speed / 4, 0.7, 1.3), 0.8);
      else if (c.speed > 0.25) play('swim', THREE.MathUtils.clamp(c.speed / (1.2 * ka), 0.5, c.kind === 'sea' ? 1.6 : 1.25), 0.5);
      else play('lurk', 1, 0.6);
    } else if (c.speed > 4 || (c.charging && c.speed > 1.8)) play('run', c.speed / (RUN_PACE * ka), 0.3);
    else if (c.speed > 1.8) play('trot', c.speed / (TROT_PACE * ka), 0.3);
    else if (c.speed > 0.15) play('walk', Math.max(0.4, c.speed / (WALK_PACE * ka)), 0.4);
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
    const deepEnough = depth >= DIVE_DEPTH * kd;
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
    // (The hammerhead rises to it only as it strikes (a bird over the water: no more), its jaws to the bird.)
    const lift = c.kind === 'sea' ? (c.mode === 'lunge' ? aim : Math.min(0, aim)) : waterStrike ? Math.min(0, aim) : aim;
    let target = wading ? ground + Math.max(0, lift) : Math.max(ground, R + c.y + lift); // (wading: its feet on the bottom)
    // (The hammerhead: its belly kept SEA_FLOOR clear of the seabed under its whole length.)
    // (And never so high its back leaves the water, whatever: at most its fin out.)
    // (Chasing, it rides with its back just under the surface: only its fin out (user).)
    if (c.kind === 'sea' && c.state === 'chase' && c.mode === 'stalk') target = R - SHARK_BACK * SCALE * c.size - SHARK_FIN_SINK;
    if (c.kind === 'sea' && c.state === 'runup' && c.mode === 'stalk') target = R - SHARK_BACK * SCALE * c.size - SHARK_RUNUP_DEEP; // (deep for its run-up: it comes up from below)
    if (c.kind === 'sea') target = Math.min(c.mode === 'lunge' ? R + SHARK_BREACH : R - SHARK_BACK * SCALE * c.size, Math.max(target, PLANET.radius + seaWorst(c, c.dir, c.heading, 0) + SHARK_BELLY * SCALE * c.size + SEA_FLOOR));
    // On land it can't sink into the ground to bring its jaws down to a bird on it: what of its aim
    // the ground blocks, it makes up by dipping its head, nose down, for the snap.
    const blocked = wading ? -Math.min(0, aim) : target - (Math.max(ground, R + c.y) + Math.min(0, aim));
    const reachUp = waterStrike ? Math.max(0, aim) : 0;
    const dipTo = c.mode === 'lunge' && !c.bitten
      ? (waterStrike ? -Math.asin(THREE.MathUtils.clamp(reachUp / (SNOUT * k), 0, Math.sin(STRIKE_TILT))) : Math.asin(THREE.MathUtils.clamp(blocked / (SNOUT * k), 0, 0.6)))
      : 0;
    c.place = target; c.dipTo = dipTo;
    c.dip = (c.dip ?? 0) + (dipTo - (c.dip ?? 0)) * (1 - Math.exp(-(Math.abs(dipTo) > Math.abs(c.dip ?? 0) ? 25 : 3) * dt));
    c.base = c.base === undefined ? target : c.base + THREE.MathUtils.clamp((target - c.base) * (1 - Math.exp(-(c.kind === 'sea' && c.mode !== 'lunge' ? 1.5 : 8) * dt)), -SHARK_RISE * dt, c.kind === 'sea' ? SHARK_RISE * dt * (c.mode === 'lunge' ? 4 : 1) : Infinity); // (a shark eases up and down: user, it shook)
    if (c.jump) {
      // The leap: up to its height at the snap (slowing to the top), then falling back, and the splash.
      const j = c.jump, y0 = j.y ?? c.base;
      j.t += dt;
      const S = R - SHARK_BACK * SCALE * c.size - SHARK_FIN_SINK; // (its swimming depth: back just under)
      const floor = PLANET.radius + PLANET.height(c.dir) + SHARK_BELLY * SCALE * c.size + SEA_FLOOR;
      j.y ??= c.base; j.v ??= 0; j.top ??= S;
      const low = Math.max(floor, S - SHARK_JUMP_DOWN);
      j.phase ??= j.y > low + 1 ? 'dip' : 'climb';
      // (Its speed up as it breaks the surface: what it takes to reach the top, no more than its speed allows.)
      const exit = Math.min(j.v0 * Math.sin(SHARK_JUMP_PITCH), Math.sqrt(2 * SHARK_JUMP_G * Math.max(0, j.top - S)));
      if (j.phase === 'dip') {
        j.v = -SHARK_JUMP_DIP; j.y += j.v * dt;
        if (j.y <= low) { j.y = low; j.phase = 'climb'; }
        j.left = (j.y - low) / SHARK_JUMP_DIP + 2 * (S - low) / Math.max(1, exit) + exit / SHARK_JUMP_G;
      } else if (j.phase === 'climb') {
        // Up, gathering speed, to the surface at exit.
        const d = Math.max(0.3, S - j.y);
        j.v = Math.max(j.v, 0) + Math.max(0, (exit * exit - j.v * j.v) / (2 * d)) * dt;
        j.y += j.v * dt;
        if (j.y >= S) { j.phase = 'air'; emitSplash(tmp.fa.copy(c.dir).multiplyScalar(R).add(PLANET.center), tmp.fb.copy(c.dir), 14 * k); }
        j.left = 2 * d / Math.max(1, j.v + exit) + exit / SHARK_JUMP_G;
      } else if (j.phase === 'air') {
        // Thrown up: slowing to the top (the snap), then falling back.
        j.v -= SHARK_JUMP_G * dt; j.y += j.v * dt;
        if (j.v <= 0) j.apex = true;
        j.left = Math.max(0, j.v) / SHARK_JUMP_G;
        if (j.y <= S && j.v < 0) { j.phase = 'wet'; emitSplash(tmp.fa.copy(c.dir).multiplyScalar(R).add(PLANET.center), tmp.fb.copy(c.dir), 16 * k); }
      } else {
        // Back in: on down past its depth with what it fell with, the water slowing it, then back up (user).
        j.apex = true;
        j.v += (-SHARK_JUMP_SPRING * (j.y - S) - SHARK_JUMP_DRAG * j.v) * dt;
        j.y += j.v * dt;
        if (Math.abs(j.y - S) < 0.05 && Math.abs(j.v) < 0.3) { j.y = S; c.jump = null; }
      }
      if (j.y < floor) { j.y = floor; j.v = Math.max(0, j.v); }
      c.base = j.y;
      // Its whole body along its path: nose up as it climbs, level at the top, nose down as it falls.
      const vy = (j.y - y0) / Math.max(dt, 1e-3);
      const wet = j.phase === 'wet' || j.phase === 'dip';
      const pitch = THREE.MathUtils.clamp(Math.atan2(vy, Math.max(wet ? 10 : 3, c.speed)), -SHARK_JUMP_PITCH, SHARK_JUMP_PITCH); // (back in the water, gentler)
      if (wet) c.dip += (-pitch - c.dip) * (1 - Math.exp(-14 * dt)); else c.dip = -pitch; // (in the air, exactly along its path: level at the snap, its jaws where it aimed them)
      if (!c.jump) c.dip = 0;
    }
    const rear = 0; // (no rearing up as it strikes: the jaws come down on the bird at its height)
    if (c.hit) {
      c.dir.copy(c.hit.dir); c.heading.copy(c.hit.heading); c.speed = 0;
      play(c.hit.name, 1, 0.12);
      c.hit.t += dt;
      if (c.hit.t >= c.hit.len - 0.1) { c.hit = null; if (c.mode !== 'carry') { c.mode = 'flee'; c.timer = 0; c.prey = null; } }
    }
    if (seen) inst.mixer.update(dt);

    // Its up: the slope of the ground under it on land (from the heights fore, aft and to the sides),
    // straight up in the water.
    right.crossVectors(up, c.heading).normalize();
    const { fa, fb, n, fwd } = tmp;
    if (!swimming || onBottom) {
      const h = (along, side) => PLANET.radius + Math.max(SEA, PLANET.height(fa.copy(c.dir).addScaledVector(c.heading, along / R).addScaledVector(right, side / R).normalize()));
      // (Measured across its own length and width: the big sea crocodile rides the lie of the land, not every bump under its middle.)
      const L = c.kind === 'sea' ? k : 1;
      const slopeF = (h(2 * L, 0) - h(-2 * L, 0)) / (4 * L), slopeS = (h(0, 0.8 * L) - h(0, -0.8 * L)) / (1.6 * L);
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

    // (Its bones where they are this frame, for the catch and the foam: placed here, and not again as the
    // scene is drawn; but the hammerhead's body is posed after this (SharkBody), so it's left to the drawing.)
    // (Its own placing allowed while it's done here: with matrixWorldAutoUpdate off, three skips the
    // group's own even when asked, and the crocodiles stayed at the planet's centre, unseen and harmless
    // (user). Then off again, but for the hammerhead seen: not placed again as the scene is drawn.)
    if (seen) {
      g.matrixWorldAutoUpdate = true; g.updateMatrixWorld(true);
      if (inst.chain) placeChain(inst.chain); // (the unseen crocodile under the hammerhead: only its back's bones)
      else inst.root.userData.fresh = true; // (and not again as the scene is drawn)
    }
    g.matrixWorldAutoUpdate = c.kind === 'sea' && seen;

    // The catch, held in its jaws (the player places the bird there).
    if (c.mode === 'carry') {
      const mouth = THREAT.mouth;
      mouth.pos ??= new THREE.Vector3();
      mouth.quat ??= new THREE.Quaternion();
      if (c.mouthBone) { // (the hammerhead: in its own jaws, SharkBody)
        mouth.pos.copy(c.mouthBoneLocal).applyMatrix4(c.mouthBone.matrixWorld);
        c.mouthBone.getWorldQuaternion(mouth.quat).multiply(c.mouthBoneHold);
      } else {
        mouth.pos.copy(inst.mouthLocal).applyMatrix4(inst.head.matrixWorld);
        inst.head.getWorldQuaternion(mouth.quat).multiply(inst.holdLocal);
      }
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
    const slot = c.slot ?? c.index; // (none, −1: a marsh alligator too far off for the water to draw: MarshCrocs)
    if (slot >= 0) for (let i = 0; i < CROC_BODY_N; i++) {
      const sec = inst.sections[i];
      const mid = fa.copy(sec.mid).applyMatrix4(sec.bone.matrixWorld).sub(PLANET.center);
      const h = mid.length() - R; // its middle, above (+) or below (−) the water
      const k = 1 - (h / sec.hh) ** 2;
      mid.setLength(R).add(PLANET.center);
      crocBody[slot * CROC_BODY_N + i].set(mid.x, mid.y, mid.z, inWater && k > 0 ? sec.hw * Math.sqrt(k) : -1);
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
    ALL_CROCS.splice(0, ALL_CROCS.length, ...list, ...ALL_CROCS.filter((c) => c.kind === 'sea' || c.world === WORLD_C)); // (the other worlds' sharks and alligators, if in already, kept: they come and go by their own)
    return list;
  }, []);
  useEffect(() => {
    if (new URLSearchParams(location.search).has('debug')) { window.crocs = crocs; window.zoneOf = zoneOf; window.__threatPlayer = () => THREAT.player; window.threat = THREAT; window.worldTime = WORLD_TIME; window.pool = POOL; window.pool2 = POOL2; window.inMarsh = inMarsh; window.rainOver = (d) => rainAt(new THREE.Vector3(d.x, d.y, d.z).normalize().multiplyScalar(R), WORLD_TIME.t); } // (for tests)
  }, [crocs]);
  return (
    <Suspense fallback={null}>
      {crocs.map((c, i) => <Croc key={i} croc={c} />)}
      <LoadedMark name="crocs" />
    </Suspense>
  );
}

/*
 * The marsh world's alligators (world.js WORLD_C, user): ten, the crocodile's own model and ways. A giant
 * in the pond round its opening (MARSH_POOL: its nest over the opening's deep water, between the rim and
 * the island), and nine guards, each lying hidden at the bottom of one of the deepest clearings (deep
 * enough now to go right under), hunting the bird only while it comes within MARSH_RANGE of it, and
 * never farther than MARSH_LEASH from its clearing; then back to it.
 */
const MARSH_RANGE = 22, MARSH_LEASH = 40, MARSH_APART = 30, MARSH_GUARDS = 14; // m, m, m (between their clearings); (five more: user 2026-12-25)
const MARSH_POOL = (() => {
  const P = WORLD_C.portals[0], R0 = PLANET.radius;
  // (The deep ring between the opening's own hole (never into it: it would cross) and the pond's edge,
  // which follows the opening's rim a few metres out (world.js POOL_RIM). In metres from the middle.)
  const off = (d) => Math.acos(Math.min(1, d.dot(P.u))) * R0, th = (d) => Math.atan2(d.dot(P.b), d.dot(P.a));
  const hole = (t) => Math.atan((P.waist * P.scale(t)) / P.rp) * R0 + 2, edge = (t) => Math.atan((P.lip * P.scale(t)) / P.rp) * R0 + 5;
  const ring = (d, out) => { const m = off(d), t = th(d); return m > hole(t) && m < edge(t) + out; };
  const lair = P.u.clone().addScaledVector(P.a, (0.5 * (hole(0) + edge(0))) / R0).normalize();
  return { id: 'marsh', body: () => -1, inside: (d) => ring(d, 0), near: (d) => ring(d, 5), lair };
})();
/** The nine clearings\' deepest spots, well apart and clear of the giant\'s pond (worked out when they come). */
function marshPosts() {
  const n = 7000, golden = Math.PI * (3 - Math.sqrt(5)), spots = [];
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n, rr = Math.sqrt(1 - y * y), d = new THREE.Vector3(Math.cos(golden * i) * rr, y, Math.sin(golden * i) * rr);
    const deep = SEA - WORLD_C.height(d);
    if (deep > DIVE_DEPTH + 0.3 && !MARSH_POOL.near(d) && WORLD_C.portals.every((Q) => d.angleTo(Q.u) * R > 30)) spots.push({ d, deep });
  }
  spots.sort((a, b) => b.deep - a.deep);
  const out = [];
  for (const gap of [MARSH_APART, 20, 12]) for (const s of spots) if (out.length < MARSH_GUARDS && out.every((o) => o.angleTo(s.d) * R > gap)) out.push(s.d);
  return out;
}
export function MarshCrocs() {
  const crocs = useMemo(() => {
    const giant = makeCroc(MARSH_POOL.lair.clone(), 69, 'giant');
    const list = [...marshPosts().map((d, k) => makeCroc(d, k < 9 ? 60 + k : 71 + k, 'guard')), giant]; // (the later ones numbered past the giant's 69)
    for (const c of list) { c.world = WORLD_C; c.range = MARSH_RANGE; c.slot = -1; }
    giant.pool = MARSH_POOL;
    if (new URLSearchParams(location.search).has('debug')) window.marshCrocs = list; // (for tests)
    return list;
  }, []);
  // (The water draws the bodies of CROC_MAX at most: the ones nearest the bird get them.)
  const near = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    if (WORLDS.bird !== WORLD_C || !THREAT.player) return;
    near.copy(THREAT.player.pos).sub(PLANET.center).normalize();
    const order = [...crocs].sort((x, y) => x.dir.angleTo(near) - y.dir.angleTo(near));
    order.forEach((c, k) => {
      const slot = k < CROC_MAX ? k : -1;
      if (slot !== c.slot && slot >= 0) for (let i = 0; i < CROC_BODY_N; i++) crocBody[slot * CROC_BODY_N + i].w = -1;
      c.slot = slot;
    });
  });
  useLayoutEffect(() => {
    for (const c of crocs) if (!ALL_CROCS.includes(c)) ALL_CROCS.push(c);
    return () => { for (const c of crocs) { const i = ALL_CROCS.indexOf(c); if (i >= 0) ALL_CROCS.splice(i, 1); } };
  }, [crocs]);
  return (
    <Suspense fallback={null}>
      {crocs.map((c) => <Croc key={c.index} croc={c} />)}
    </Suspense>
  );
}

/** The new world's sea crocodile (drawn on its layer: App.jsx). */
export function SeaCroc() {
  const croc = useMemo(() => {
    // (Away from the openings, where the bird comes up into its world.)
    const r0 = rng(9191);
    const mine = { kind: 'sea', zone: 0 }; // (in its own part of the ocean from the first)
    let home = seaSpot(r0, null, 0.6, mine);
    for (let k = 0; k < 30 && WORLD_B.portals.some((P) => P.u.angleTo(home) < SEA_CLEAR); k++) home = seaSpot(r0, null, 0.6, mine);
    const c = makeCroc(home, 50, 'sea');
    c.slot = 0;
    if (new URLSearchParams(location.search).has('debug')) { window.seaCroc = c; window.seaWhy = (d) => ({ h: PLANET.height(d), ground: seaGround(d, c.size), water: waterNear(d).dist, trunks: clearOfTrunks(d, 0.6 * c.size), may: mayGo(c, d) }); window.seaWorstAt = (d, h) => seaWorst(c, d, h); window.sharkMay = (s, d, h) => mayGo(s, d, h); window.seaMap = () => SEA_MAP; window.inMainSea = inMainSea; window.seaSpotT = (b) => seaSpot(c.r, b, SEA_CLEAR, c); } // (for tests)
    return c;
  }, []);
  useLayoutEffect(() => sharkIn(croc), [croc]);
  useEffect(() => { const t = setTimeout(rockCells, 2500); return () => clearTimeout(t); }, []); // (ready before it's needed)
  // (Its reachable water, worked out after that a little at a time (meanwhile any deep water); then, if
  // where it was put isn't in it, put again. Only in the time each frame leaves spare, where the browser
  // can say (user: lag; it took 2 ms of every frame, for a minute on a phone); else, or with none spare for a second, 1 ms.)
  useEffect(() => {
    let raf = 0, idle = 0, gen = null;
    const work = (ms) => {
      gen ??= seaMapSteps(croc);
      const t0 = performance.now();
      while (performance.now() - t0 < ms) if (gen.next().done) {
        if (!inMainSea(croc.dir)) croc.arrived = true; // (moved to good water when next it's about, as on the bird's coming)
        return true;
      }
      return false;
    };
    const step = window.requestIdleCallback
      ? (deadline) => { if (!work(deadline.didTimeout ? 1 : Math.min(4, deadline.timeRemaining() - 1))) idle = requestIdleCallback(step, { timeout: 1000 }); }
      : () => { if (!work(1)) raf = requestAnimationFrame(step); };
    const start = () => { rockCells(); if (window.requestIdleCallback) idle = requestIdleCallback(step, { timeout: 1000 }); else raf = requestAnimationFrame(step); };
    const t = setTimeout(start, 3500);
    return () => { clearTimeout(t); cancelAnimationFrame(raf); if (idle) cancelIdleCallback(idle); };
  }, [croc]);
  croc.hidden = true; // (a hammerhead now (user): SharkBody draws it)
  return (
    <Suspense fallback={null}>
      <Croc croc={croc} />
      <SharkBody croc={croc} />
    </Suspense>
  );
}
THREAT.sharks ??= [];
/**
 * A shark into the lists (the crocodiles', and the sharks' the wild dogs keep clear of: user) once it's
 * really in the game, and out again when it goes. (Put in as it was first worked out, a working-out
 * React threw away (one still loading, or its checks) left one behind that never moved: the other
 * kept clear of it, put far off in poor water, and it could be the one picked to hunt, so none did.)
 */
function sharkIn(c) {
  if (!ALL_CROCS.includes(c)) ALL_CROCS.push(c);
  if (!THREAT.sharks.includes(c)) THREAT.sharks.push(c);
  return () => {
    const i = ALL_CROCS.indexOf(c); if (i >= 0) ALL_CROCS.splice(i, 1);
    const j = THREAT.sharks.indexOf(c); if (j >= 0) THREAT.sharks.splice(j, 1);
    if (SEA_HUNT.active === c) SEA_HUNT.active = null;
  };
}
/** A smaller hammerhead: in the new world's biggest lake (LAKE_B), or (ocean) one of the little ones in the sea. */
export function LakeShark({ ocean = 0 }) {
  const croc = useMemo(() => {
    const r0 = rng(9300 + ocean);
    const c = makeCroc(ocean ? seaSpot(r0, null, 0.6, { kind: 'sea', zone: ocean }) : LAKE_B.clone(), 51 + ocean, 'sea');
    c.size = SEA_SIZE * LAKE_SIZE; c.calm = true; c.slot = 1 + ocean;
    if (ocean) { c.rainOnly = true; c.avoid = true; c.zone = ocean; } else c.lake = LAKE_B;
    if (new URLSearchParams(location.search).has('debug')) { if (ocean) (window.littleSharks ??= [])[ocean - 1] = c; else window.lakeShark = c; } // (for tests)
    return c;
  }, [ocean]);
  useLayoutEffect(() => sharkIn(croc), [croc]);
  croc.hidden = true;
  return (
    <Suspense fallback={null}>
      <Croc croc={croc} />
      <SharkBody croc={croc} />
    </Suspense>
  );
}
/**
 * The new world's sea hunter, drawn as a hammerhead (user's model, built to public/models/hammerhead.glb:
 * Idle, SlowSwim, Swim, Attack, Attack2, Eat), the same length as the crocodile it stands in for: it
 * rides on the unseen crocodile (Croc, croc.hidden), nose to nose and centred on it, and swims, attacks
 * and eats as that one lurks, swims, bites and carries.
 */
const _sun = new THREE.Vector3();
const SHARK_EYE = '#ffd21a', SHARK_EYE_GLOW = 15; // (yellow, and dimmer than the crocodiles' eyes: user)
const SHARK_URL = `${BASE}models/hammerhead.glb`;
// (In the crocodile model's own units (cm, facing +z, its nose at z 186, 406 long; centred at y 30):
// the shark is 5.81 m long, its nose at z 2.05, its middle at y 1.15.)
const SHARK_BELLY_GLOW = 0.06; // (very, very faint: user)
const SHARK_FIT = 406 / 5.81, SHARK_AT = [0, 30 - 1.15 * SHARK_FIT, 186 - 2.05 * SHARK_FIT];
/*
 * Froth where its fin cuts the water (user), drawn by the water as it draws the crocodiles' (wake.js), in
 * the shark's place in that list (croc.slot): a short streak along the fin's line at the waterline, wider
 * the faster it goes; and swimming fast (FIN_TRAIL_SPEED), a trail of froth behind it. (Striking or
 * carrying its catch: the body's own froth, from the crocodile it rides on.)
 */
const FIN_TRAIL_SPEED = 7; // m/s
const _fb = new THREE.Vector3(), _ft = new THREE.Vector3(), _fw = new THREE.Vector3(), _fh = new THREE.Vector3();
function finFroth(croc, inst, dt) {
  const slot = croc.slot ?? croc.index;
  if (croc.mode === 'lunge' || croc.mode === 'carry') { updateCrocTrail(slot, dt, croc.at ?? _fw, false); return; }
  inst.finBase ??= inst.root.getObjectByName('BN_DorsalFin_00_2');
  inst.finTip ??= inst.root.getObjectByName('BN_DorsalFin_03_2');
  if (!inst.finBase || !inst.finTip) return;
  inst.finBase.getWorldPosition(_fb); inst.finTip.getWorldPosition(_ft);
  const hb = _fb.distanceTo(PLANET.center) - R, ht = _ft.distanceTo(PLANET.center) - R;
  const out = ht > 0 && croc.seen !== false && WORLDS.bird === croc.world;
  const f = out ? THREE.MathUtils.clamp(-hb / Math.max(1e-3, ht - hb), 0, 1) : 0;
  _fw.lerpVectors(_fb, _ft, f).sub(PLANET.center).setLength(R).add(PLANET.center); // (where it cuts the water)
  const chord = _fb.distanceTo(_ft) * 0.85 * (1 - f) + 0.3; // m: the fin's length front to back, there
  _fh.copy(croc.heading);
  const sp = croc.speed ?? 0;
  const pts = out ? [[0.35 * chord, 0.12], [0, 0.25 + 0.03 * sp], [-0.65 * chord, 0.18 + 0.02 * sp], [-0.65 * chord - 0.6, 0.08]] : [];
  for (let i = 0; i < CROC_BODY_N; i++) {
    const v = crocBody[slot * CROC_BODY_N + i];
    if (i >= pts.length) { v.w = -1; continue; }
    const q = _ft.copy(_fw).addScaledVector(_fh, pts[i][0]).sub(PLANET.center).setLength(R).add(PLANET.center);
    v.set(q.x, q.y, q.z, pts[i][1]);
  }
  updateCrocTrail(slot, dt, _fw, out && sp > FIN_TRAIL_SPEED);
}
const SHARK_ANIM = { lurk: 'SlowSwim', idle: 'Idle', swim: 'Swim', walk: 'Swim', trot: 'Swim', run: 'Swim' };
function SharkBody({ croc }) {
  const { scene, animations } = useGLTF(SHARK_URL);
  const inst = useMemo(() => {
    const root = cloneSkinned(scene);
    root.scale.setScalar(SHARK_FIT);
    root.position.set(...SHARK_AT);
    root.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; } });
    const mixer = new THREE.AnimationMixer(root), actions = {};
    for (const source of animations) {
      // (A copy, each track with times of its own: the loaded ones share one list of times, and are shared
      // by every copy of the model.)
      const clip = source.clone();
      // (The clips carry a shift of the root bone that would lift the body off its place: kept at rest.)
      clip.tracks = clip.tracks.filter((t) => t.name !== 'BN_Root.position');
      // (Each clip's keys start where it sat on the source file's timeline, seconds in: held still till then.
      // Brought back to start at 0.)
      const start = Math.min(...clip.tracks.map((t) => t.times[0]));
      for (const t of clip.tracks) t.shift(-start);
      clip.resetDuration();
      const a = mixer.clipAction(clip), name = clip.name.replace(/_Shark$/, '');
      if (/Attack|Spin|Triggered/.test(name)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      actions[name] = a;
    }
    actions.SlowSwim.play();
    // Its white underside glows the faintest blue (user): where its skin's colour is pale, a little blue light.
    root.traverse((o) => {
      if (!o.isMesh || !o.material.map) return;
      const m = o.material = o.material.clone();
      m.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          { vec3 skin = texture2D( map, vMapUv ).rgb;
            totalEmissiveRadiance += vec3( 0.25, 0.55, 1.0 ) * ${SHARK_BELLY_GLOW.toFixed(3)} * smoothstep( 0.3, 0.7, dot( skin, vec3( 0.299, 0.587, 0.114 ) ) ); }`);
      };
      m.customProgramCacheKey = () => 'sharkBelly';
    });
    // Its eyes glow yellow at night (user: less than the crocodiles' 90, SHARK_EYE_GLOW): a
    // small lamp at each tip of the hammer (where the model's eyes are, measured), fixed to the head.
    root.updateMatrixWorld(true);
    const head = root.getObjectByName('BN_Head_00_2');
    const eyeMat = new THREE.MeshStandardMaterial({ color: '#000000', emissive: new THREE.Color(SHARK_EYE), emissiveIntensity: 0 });
    const eyeGeo = new THREE.SphereGeometry(1, 10, 6);
    for (const side of [1, -1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.copy(head.worldToLocal(root.localToWorld(new THREE.Vector3(1.1 * side, 0.89, 1.68))));
      eye.scale.setScalar((0.03 * SHARK_FIT) / head.getWorldScale(new THREE.Vector3()).x);
      eye.frustumCulled = false;
      head.add(eye);
    }
    const out = { root, mixer, actions, current: 'SlowSwim', parent: null, eyeMat, parts: farParts(root), at: new THREE.Vector3() };
    croc.shark = out; // (for tests)
    return out;
  }, [scene, animations]);
  useEffect(() => () => { inst.mixer.stopAllAction(); inst.root.parent?.remove(inst.root); }, [inst]);
  useFrame(({ camera }, rawDt) => {
    // (Put on its body at once, wherever the bird is: in the scene, its shaders are prepared ahead
    // with the rest (App.jsx NewWorldOnly), not on first going into its world, which stalled: user.)
    if (croc.obj && inst.parent !== croc.obj) {
      inst.root.userData.shark = true; // (placed as it's drawn: Still.jsx skippable)
      croc.obj.add(inst.root); inst.parent = croc.obj;
      // Its catch held in its own jaws, fixed to its head (so it turns with it as it spins): the mouth and
      // the hold as Croc has them on the body, worked out now in the rest pose, carried onto the head.
      croc.obj.updateMatrixWorld(true);
      const head = inst.root.getObjectByName('BN_Head_00_2');
      const held = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)));
      croc.mouthBone = head;
      croc.mouthBoneLocal = head.worldToLocal(new THREE.Vector3(0, 4, 139).applyMatrix4(croc.obj.matrixWorld));
      croc.mouthBoneHold = head.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(croc.obj.getWorldQuaternion(new THREE.Quaternion())).multiply(held);
    }
    if (THREAT.paused || WORLDS.bird !== croc.world) return;
    // Its catch: a spin with it (user), then away at a swim.
    inst.carryT = croc.mode === 'carry' ? (inst.carryT ?? -1) < 0 ? 0 : inst.carryT + Math.min(rawDt, 0.1) : -1;
    // Striking: one of its three attacks, chosen afresh each strike (user: variety).
    const biting = croc.anim === 'bite' || croc.anim === 'landbite';
    if (biting && !inst.wasBiting) inst.attack = croc.jump ? 'Attack' : ['Attack2', 'Attack3'][Math.floor(Math.random() * 2)]; // (the leap: Attack, its head tossed up; else the other two)
    inst.wasBiting = biting;
    const name = croc.mode === 'carry' ? (inst.carryT < inst.actions.Spin.getClip().duration ? 'Spin' : 'Swim') : biting ? inst.attack : croc.alertT > 0 && inst.actions.Triggered ? 'Triggered' : SHARK_ANIM[croc.anim] || 'Swim';
    const a = inst.actions[name];
    if (inst.current !== name) { a.reset().play(); inst.actions[inst.current].crossFadeTo(a, /Attack|Triggered/.test(name) ? 0.15 : 0.5, false); inst.current = name; }
    a.setEffectiveTimeScale(name === 'Swim' || name === 'SlowSwim' ? THREE.MathUtils.clamp(croc.animRate ?? 1, 0.6, 1.6) : name === 'Attack' ? croc.jumpClip || 1 : 1);
    if (croc.seen !== false) inst.mixer.update(Math.min(rawDt, 0.1)); // (off the screen: not animated)
    finFroth(croc, inst, Math.min(rawDt, 0.1));
    far(inst.parts, camera.position.distanceTo(inst.at.copy(croc.dir).multiplyScalar(PLANET.radius)) > SHARK_FAR_AT * croc.size);
    // (Night where it is: the sun below its horizon, fading in through dusk.)
    const sunUp = sunDirectionAt(WORLD_TIME.t, _sun).dot(croc.dir);
    inst.eyeMat.emissiveIntensity = SHARK_EYE_GLOW * (1 - THREE.MathUtils.smoothstep(sunUp, -0.1, 0.05));
  });
  return null;
}
useGLTF.preload(SHARK_URL);

useGLTF.preload(MODEL_URL);
