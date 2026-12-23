// African wild dogs in the new world (user's model, built to public/models/wilddog.glb by a Blender
// script: its clips Walk_Forward, Run_Forward, IdleA, IdleB, Eat, Howl, Swim_Forward_2). They don't
// attack yet (no attack clips: user). Two packs roam the land after their leaders, resting now and then
// (idling, howling); but not always together (user): a dog now and then goes off on its own (to drink
// at the water's edge, to sniff about, to run, or to swim a while), and now and then a whole pack
// scatters for a time and each goes its own way, then they come back together. When the bird is on the
// ground near a pack they come over and stand round it, watching. (The model has no drinking or
// sniffing clip: Eat, head down at the ground, does for both.) Loaded only once the new world is
// first seen (App.jsx), so the start is no slower.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { PLANET, SEA, WORLDS, WORLD_B, nearestPortal, rng, surfaceNormal, onBirdWorld } from './world.js';
import { THREAT } from './threats.js';
import { inView } from './quality.js';
import { far, farParts } from './farModel.js';
const DOG_FAR = 35; // m from the camera: farther, a dog is drawn with its simpler shape (farModel.js)
import { crocBody, crocTrailPts, CROC_BODY_N, CROC_TRAIL_N, CROC_MAX, updateCrocTrail } from './wake.js';

const BASE = import.meta.env.BASE_URL;
const MODEL_URL = `${BASE}models/wilddog.glb`;
const PACK_SIZES = [2, 1]; // three dogs (user, for speed; earlier five, then seven)
const SCALE = 3; // the model is life size (about 1.4 m nose to tail): ×3 like the bird (Bird.jsx: the cormorant ×3: user)
// Their legs match their speed over the ground (measured from the clips' footfalls, at its size): the
// walk carries it WALK_CLIP m/s, the run RUN_CLIP; each plays faster or slower only a little either side.
// (The walk was reworked in Blender (scratchpad dog/plant.py): each paw now stays put on the ground while
// it's down, carried back under the body at one steady 2.2 m/s; the idles' front paws pinned where they
// stand (user: they slid to and fro while it panted).)
const WALK_CLIP = 2.2, RUN_CLIP = 11.5, SWIM_CLIP = 7.5; // m/s at clip speed: how fast its feet sweep back over the ground, at its size (life size x3; measured from the clips: user, feet sliding)
const MOVING = 0.2; // m/s: slower than this it stands (idle); faster, it walks, its legs at its pace (any slower than a walk: they'd slide)
const WALK = 1.9, BRISK = 2.6, LOPE = 7.5, RUN = 11; // m/s: strolling, walking on, loping to catch up, running flat out
const SWIM = 2.6;
const TURN = 2.6; // rad/s at most
const SWIM_SINK = 2.0; // m: its feet under the surface as it swims (user: deeper; the water at its back, the head out)
const ROAM = 90; // m: how far the leader's next spot may be (water between is no bar: they swim it: user)
const NOTICE = 35, GATHER = 11; // m: the bird noticed on the ground within NOTICE; they stand GATHER off
// Curious (user): now and then one of a pack comes over to sniff the bird on the ground within CURIOUS m.
const CURIOUS = 120, CURIOUS_EVERY = [25, 60], SNIFF_AT = 2.6; // m, s, m (its nose at the bird)
// Afraid of the shark (user): swimming, and it within SHARK_SEE m, a dog makes for land; nor sets off swimming near it.
const SHARK_SEE = 60, SHARK_KEEP = 90, FLEE_SWIM = 4.2; // m, m, m/s
/** How far the hammerhead is from direction d (m), or Infinity when it isn't about. */
const sharkFrom = (d) => Math.min(Infinity, ...(THREAT.sharks ?? []).filter((s) => s.world === WORLD_B).map((s) => s.dir.angleTo(d) * PLANET.radius)); // (the nearest of them)
const ARC_RADIUS = 2.2, RUN_ARC = 7, ARC_WALK = 1.3; // m, m, m/s: turning circles, and the walk it turns at from a stand
const SOLO_CHANCE = 0.35; // each time a following dog stops to think (every 15-35 s): off on its own
const SCATTER_CHANCE = 0.25; // each time a pack sets off again: instead, it scatters for a while
const SCATTER_TIME = [60, 120]; // s
const GROUND = { radius: PLANET.radius, height: WORLD_B.height }; // (the new world's ground, for its slope)
const DOGS = { list: [] }; // (for tests)
/*
 * Froth round a swimming dog (user), drawn by the water as it draws the crocodiles' (wake.js): each dog
 * has a crocodile's place in that list (in the new world only the sea crocodile uses one: the first), its
 * outline at the waterline (FROTH: nose to tail, along it, m at its size, and the half-width there), and
 * a trail of froth behind it.
 */
const FROTH = [[2.1, 0.25], [1.4, 0.55], [0.4, 0.75], [-0.6, 0.75], [-1.5, 0.55], [-2.2, 0.3]];
const _fp = new THREE.Vector3();
// (Off the water when the bird changes world: the old world's crocodiles draw theirs in these places.)
onBirdWorld(() => { for (let k = 0; k < CROC_MAX; k++) for (let i = 0; i < CROC_TRAIL_N; i++) crocTrailPts[k * CROC_TRAIL_N + i].w = 0; }); // (the sharks' trails too)
function froth(dog, dt, swimming) {
  const slot = 4 + dog.key; // (0: the big shark, 1: the lake's, 2-3: the little ones; the dogs after them)
  if (slot >= CROC_MAX) return;
  for (let i = 0; i < CROC_BODY_N; i++) {
    const v = crocBody[slot * CROC_BODY_N + i];
    if (!swimming || i >= FROTH.length) { v.w = -1; continue; }
    _fp.copy(dog.pos).addScaledVector(dog.fwd, FROTH[i][0]).sub(PLANET.center).setLength(PLANET.radius + SEA).add(PLANET.center);
    v.set(_fp.x, _fp.y, _fp.z, FROTH[i][1]);
  }
  updateCrocTrail(slot, dt, dog.pos, swimming && dog.speed > 0.3);
}

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
const heightAt = (d) => WORLD_B.height(d);
const groundAt = (p) => PLANET.radius + Math.max(heightAt(v3.copy(p).normalize()), SEA - SWIM_SINK);
/** Direction d moved dist metres along tangent t (unit, at d). */
const walkDir = (d, t, dist, out) => out.copy(d).addScaledVector(t, dist / PLANET.radius).normalize();

/** A dry, gentle spot within `reach` m of direction d (tries a few, keeps the first good one); if
 * none, d itself (or, strict, null). */
function landNear(d, reach, r, out, strict = false) {
  const t1 = v1.set(0, 1, 0).cross(d);
  if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0);
  t1.normalize();
  const t2 = v2.crossVectors(d, t1);
  for (let i = 0; i < 30; i++) {
    const a = r() * Math.PI * 2, s = (reach * (0.3 + 0.7 * Math.sqrt(r()))) / PLANET.radius;
    out.copy(d).addScaledVector(t1, Math.cos(a) * s).addScaledVector(t2, Math.sin(a) * s).normalize();
    if (heightAt(out) > SEA + 0.6 && surfaceNormal(GROUND, out, v3).dot(out) > 0.85) return out;
  }
  return strict ? null : out.copy(d);
}
/** A spot within reach m of d (at least min m off) that passes test (null if none found). */
function spotNear(d, min, reach, r, test, out = new THREE.Vector3()) {
  const t1 = v1.set(0, 1, 0).cross(d);
  if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0);
  t1.normalize();
  const t2 = v2.crossVectors(d, t1);
  for (let i = 0; i < 60; i++) {
    const a = r() * Math.PI * 2, s = (min + (reach - min) * Math.sqrt(r())) / PLANET.radius;
    out.copy(d).addScaledVector(t1, Math.cos(a) * s).addScaledVector(t2, Math.sin(a) * s).normalize();
    if (test(out)) return out;
  }
  return null;
}
const gentle = (p) => surfaceNormal(GROUND, p, v3).dot(p) > 0.85;
const dry = (p) => heightAt(p) > SEA + 0.6 && gentle(p);
const waterside = (p) => { const h = heightAt(p); return h > SEA + 0.1 && h < SEA + 0.8 && gentle(p); }; // (at the water's edge, to drink)
const deep = (p) => heightAt(p) < SEA - 2;
/** Dry land near d for certain: looking farther and farther out until some is found (never water: user). */
function landFor(d, reach, r) {
  const out = new THREE.Vector3();
  for (let m = reach; m < 400; m *= 1.5) if (landNear(d, m, r, out, true)) return out;
  return out.copy(d);
}

function useDogModel() {
  const { scene, animations } = useGLTF(MODEL_URL);
  return useMemo(() => {
    scene.traverse((o) => {
      if (!o.isMesh) return;
      o.material.metalness = 0; // (its true colours: a metal look darkens them)
      o.frustumCulled = false; // the skinned pose reaches outside the rest pose's bounds
    });
    return { scene, animations };
  }, [scene, animations]);
}

/** Where pack k starts: the first on land near the opening the J key brings you up through, the other
 * on land a fair way round the planet from it. */
function packHome(k, r) {
  const u = nearestPortal(WORLD_B, new THREE.Vector3(0.328, 0.602, -0.728)).u.clone();
  if (k > 0) u.applyAxisAngle(new THREE.Vector3(0.3, 1, 0.2).normalize(), 0.9 * k);
  return landFor(u, 70, r);
}

function Dog({ dog }) {
  const { scene, animations } = useDogModel();
  const group = useRef();
  const inst = useMemo(() => {
    const root = cloneSkinned(scene);
    const mixer = new THREE.AnimationMixer(root);
    const actions = {};
    for (const clip of animations) actions[clip.name] = mixer.clipAction(clip);
    actions.IdleA.play();
    mixer.update(dog.seed * 3); // (not all in step)
    return { root, mixer, actions, current: 'IdleA', parts: farParts(root) };
  }, [scene, animations, dog]);
  useEffect(() => () => inst.mixer.stopAllAction(), [inst]);
  useEffect(() => { dog.anim = (name, rate = 1) => {
    const a = inst.actions[name];
    a.timeScale = rate;
    if (inst.current === name) return;
    const from = inst.actions[inst.current];
    a.reset().play();
    from.crossFadeTo(a, 0.3, false);
    inst.current = name;
  }; dog.mixer = inst.mixer; }, [dog, inst]);
  useFrame(({ camera }) => {
    const g = group.current;
    if (!g) return;
    g.matrixWorldAutoUpdate = dog.seen !== false; // (off the screen: its bones left as they were, WildDogs)
    far(inst.parts, camera.position.distanceTo(dog.pos) > DOG_FAR);
    g.position.copy(dog.pos);
    // Model: +Y up, +Z forward.
    v1.crossVectors(dog.up, dog.fwd).normalize(); // its left... (x = y × z)
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(v1, dog.up, v2.crossVectors(v1, dog.up)));
  });
  return (
    <group ref={group} scale={SCALE}>
      <primitive object={inst.root} />
    </group>
  );
}

export default function WildDogs() {
  const packs = useMemo(() => {
    const r = rng(1717);
    const all = [], packs = [];
    let key = 0;
    for (let k = 0; k < PACK_SIZES.length; k++) {
    const home = packHome(k, r);
    const dogs = [];
    for (let i = 0; i < PACK_SIZES[k]; i++) {
      const d = landFor(home, 20, r);
      const pos = d.clone().multiplyScalar(groundAt(d));
      const up = d.clone();
      const fwd = v1.set(0, 1, 0).cross(up).normalize().clone();
      dogs.push({
        i, seed: r(), pos, up, fwd,
        offset: new THREE.Vector2((r() - 0.5) * 22, -5 - r() * 16), // its place behind and beside the leader
        rest: 0, mood: 'IdleA', speed: 0, anim: null, mixer: null, key: key++,
        task: null, think: 8 + r() * 20, gait: 'idle',
      });
    }
    all.push(...dogs);
    packs.push({ dogs, r, target: home.clone(), rest: 4 + k * 3, gather: false, scatter: 0 });
    }
    DOGS.list = all;
    if (new URLSearchParams(location.search).has('debug')) window.wildDogs = DOGS;
    return packs;
  }, []);

  useFrame(({ camera }, delta) => {
    for (const dog of DOGS.list) dog.seen = inView(camera, WORLD_B, dog.pos, 3); // (off the screen: not animated, Dog)
    if (THREAT.paused || (WORLDS.cam !== WORLD_B && WORLDS.bird !== WORLD_B)) return;
    const dt = Math.min(delta, 0.05);
    for (const pack of packs) stepPack(pack, dt);
  });

  return (
    <group>
      {packs.flatMap((p) => p.dogs).map((d) => <Dog key={d.key} dog={d} />)}
    </group>
  );
}

/**
 * A task of its own for a dog (off from its pack): drink at the water's edge, sniff about here and
 * there, run off somewhere, or swim a while. Each is a few legs: { goal, speed, then: clip at the
 * goal, for, face }.
 */
function soloTask(dog, r) {
  const d = dog.pos.clone().normalize();
  const legs = [];
  const x = r();
  if (x < 0.3) {
    const w = spotNear(d, 5, 150, r, waterside);
    if (w) legs.push({ goal: w.clone(), speed: WALK, then: 'Eat', for: 6 + r() * 8, drink: true }); // (head down at the water: drinking)
  } else if (x < 0.55) {
    let at = d;
    for (let n = 0; n < 2 + Math.floor(r() * 3); n++) {
      const p = spotNear(at, 4, 25, r, dry);
      if (!p) break;
      legs.push({ goal: p.clone(), speed: WALK, then: 'Eat', for: 2 + r() * 4 }); // (nose to the ground: sniffing)
      at = p.clone();
    }
  } else if (x < 0.8) {
    const p = spotNear(d, 60, 160, r, dry);
    if (p) legs.push({ goal: p.clone(), speed: r() < 0.5 ? RUN : LOPE, then: r() < 0.3 ? 'Howl' : 'IdleB', for: 3 + r() * 4 });
  } else {
    const w = spotNear(d, 10, 160, r, deep);
    if (w && sharkFrom(w) > SHARK_KEEP) {
      legs.push({ goal: w.clone(), speed: BRISK, then: null, for: 0 });
      const w2 = spotNear(w, 20, 50, r, deep);
      if (w2) legs.push({ goal: w2.clone(), speed: SWIM, then: null, for: 0 });
      legs.push({ goal: landFor(w2 ?? w, 20, r), speed: SWIM, then: 'IdleA', for: 3 }); // (out again, a shake)
    }
  }
  return legs.length ? { legs, leg: 0, timer: 0 } : null;
}

/** One pack's step: its leader's roam (or its scattering, or the gathering round the bird), then each dog's. */
function stepPack(pack, dt) {
    const { dogs, r } = pack;
    const lead = dogs[0];
    const bird = THREAT.player;
    // The bird on the ground near the pack (in their world): they gather round it, watching.
    const birdNear = bird && WORLDS.bird === WORLD_B && bird.ground === PLANET && dogs.some((g) => bird.pos.distanceTo(g.pos) < NOTICE);
    if (birdNear) {
      if (!pack.gather) for (const g of dogs) g.task = null;
      pack.gather = true;
      pack.scatter = 0;
      pack.target.copy(bird.pos).normalize();
    } else if (pack.gather) {
      pack.gather = false;
      pack.rest = 3;
    }
    // Scattered: each its own way till the time is up; then back to the leader.
    if (pack.scatter > 0) {
      pack.scatter -= dt;
      if (pack.scatter <= 0) for (const g of dogs) g.think = Math.max(g.think, 20);
    }
    // The leader: rest a while, then off to a new spot (or the pack scatters).
    if (!pack.gather && pack.scatter <= 0 && !lead.task) {
      const dLead = lead.pos.clone().normalize();
      if (dLead.angleTo(pack.target) * PLANET.radius < 4) {
        pack.rest -= dt;
        if (pack.rest <= 0) {
          pack.rest = 6 + r() * 12;
          if (r() < SCATTER_CHANCE) {
            pack.scatter = SCATTER_TIME[0] + r() * (SCATTER_TIME[1] - SCATTER_TIME[0]);
            for (const g of dogs) g.think = r() * 6; // (each off its own way, soon)
          }
          else landNear(dLead, ROAM, r, pack.target);
        }
      }
    }
    // Curious: one of them (not the leader) comes over to sniff the bird, now and then.
    pack.curious = (pack.curious ?? CURIOUS_EVERY[0] * r()) - dt;
    if (pack.curious <= 0) {
      pack.curious = CURIOUS_EVERY[0] + r() * (CURIOUS_EVERY[1] - CURIOUS_EVERY[0]);
      const free = dogs.filter((g) => g !== lead && !g.task);
      if (!pack.gather && bird && !bird.caught && WORLDS.bird === WORLD_B && bird.ground === PLANET && free.length && bird.pos.distanceTo(lead.pos) < CURIOUS) {
        const g = free[Math.floor(r() * free.length)];
        g.task = { legs: [{ goal: bird.pos.clone().normalize(), speed: LOPE, then: 'Eat', for: 3 + r() * 3, sniff: true }], leg: 0, timer: 0 };
      }
    }
    for (const dog of dogs) {
      const d = dog.pos.clone().normalize(); // (its own: the spot finders use the shared scratch vectors)
      // The shark seen while swimming: out of the water, fast, to the nearest land.
      if (heightAt(d) < SEA - 0.1 && sharkFrom(d) < SHARK_SEE && !dog.task?.legs[dog.task.leg]?.flee) {
        const land = landFor(d, 6, r);
        dog.task = { legs: [{ goal: land.clone(), speed: RUN, then: 'IdleA', for: 2, flee: true }], leg: 0, timer: 0 };
        if (dog === lead) pack.target.copy(land); // (the pack's spot too: not back into the water)
      }
      // Sniffing the bird: after it as it moves; given up if it flies off, leaves, or is caught.
      const sl = dog.task?.legs[dog.task.leg];
      if (sl?.sniff) {
        if (!bird || bird.caught || WORLDS.bird !== WORLD_B || bird.ground !== PLANET || bird.pos.distanceTo(dog.pos) > CURIOUS + 20) dog.task = null;
        else sl.goal.copy(bird.pos).normalize();
      }
      // Off on its own now and then (always, while the pack is scattered; never the leader, unless scattered).
      if (!pack.gather && !dog.task) {
        dog.think -= dt;
        if (dog.think <= 0) {
          dog.think = 15 + r() * 20;
          if (pack.scatter > 0 || (dog !== lead && r() < SOLO_CHANCE)) dog.task = soloTask(dog, r);
        }
      }
      // Where it heads: on a task, to the task's spot; the leader to the pack's spot, the others to their
      // places beside it (or, round the bird, to a ring GATHER m out, each at its own angle).
      let goal, want = 0, arrive = 2.5, leg = null;
      if (dog.task?.legs[dog.task.leg]?.flee) {
        leg = dog.task.legs[dog.task.leg];
        goal = leg.goal.clone();
        arrive = 2;
      } else if (pack.gather) {
        const a = (dog.i / dogs.length) * Math.PI * 2;
        const t1 = v1.set(0, 1, 0).cross(pack.target).normalize();
        const t2 = v3.crossVectors(pack.target, t1);
        goal = pack.target.clone().addScaledVector(t1, (Math.cos(a) * GATHER) / PLANET.radius).addScaledVector(t2, (Math.sin(a) * GATHER) / PLANET.radius).normalize();
      } else if (dog.task) {
        leg = dog.task.legs[dog.task.leg];
        goal = leg.goal.clone();
        arrive = leg.sniff ? SNIFF_AT : 1.5;
      } else if (dog === lead || pack.scatter > 0) goal = dog === lead ? pack.target.clone() : d.clone();
      else {
        const side = v1.crossVectors(lead.up, lead.fwd).normalize();
        goal = lead.pos.clone().addScaledVector(side, dog.offset.x).addScaledVector(lead.fwd, dog.offset.y).normalize();
      }
      const to = goal.multiplyScalar(PLANET.radius).sub(d.clone().multiplyScalar(PLANET.radius));
      to.addScaledVector(d, -to.dot(d)); // along the ground
      const dist = to.length();
      const swimming = heightAt(d) < SEA - 0.1;
      // Speed: on a task, the task's; catching up, lope or run; to the bird, lope then walk; else walk.
      if (leg) {
        if (dist > arrive) want = swimming ? (leg.flee ? FLEE_SWIM : SWIM) : leg.speed;
        else {
          // There: its clip at the spot for a while (facing the water, to drink), then the next leg.
          dog.task.timer += dt;
          if (dog.task.timer >= leg.for) {
            dog.task.leg++; dog.task.timer = 0;
            if (dog.task.leg >= dog.task.legs.length) dog.task = null;
          }
        }
      } else if (dist > arrive) {
        if (swimming) want = SWIM;
        else if (dog === lead && !pack.gather) want = WALK;
        else want = dist > 40 ? RUN : dist > 14 ? LOPE : dist > 6 ? BRISK : WALK;
      }
      // (Well off the way it has to face: it walks round to it, never turning on the spot: user.)
      if ((dog.turnNeed ?? 0) > 0.6 && want < ARC_WALK && (dog.speed > 0.2 || dist <= arrive)) want = ARC_WALK;
      dog.speed += (want - dog.speed) * Math.min(1, dt * (want > dog.speed ? 2 : 4));
      if (want === 0 && dog.speed < MOVING) dog.speed = 0;
      // Turn toward the way to go (or, gathered, toward the bird; drinking, toward the water).
      let face = to;
      if ((pack.gather && dist < 3 && bird) || (leg?.sniff && dist <= arrive + 0.5 && bird)) face = bird.pos.clone().sub(dog.pos); // (facing the bird: watching it, or nose to it)
      else if (leg?.drink && dist <= arrive) face = surfaceNormal(GROUND, d, v1).clone(); // (its slope's fall: toward the water)
      face.addScaledVector(d, -face.dot(d));
      if (face.lengthSq() > 1e-4 && (dog.speed > 0.2 || dist <= arrive)) {
        face.normalize();
        const ang = Math.atan2(v1.crossVectors(dog.fwd, face).dot(d), dog.fwd.dot(face));
        // Round in an arc (user: no pivoting): no tighter than ARC_RADIUS walking, RUN_ARC running.
        const most = Math.min(TURN, dog.speed / (dog.speed > 5 ? RUN_ARC : ARC_RADIUS)) * dt;
        dog.fwd.applyAxisAngle(d, THREE.MathUtils.clamp(ang, -most, most));
        dog.turnNeed = Math.abs(ang);
      } else dog.turnNeed = 0;
      // Move along the ground, and settle onto it (or float in water).
      walkDir(d, dog.fwd, dog.speed * dt, v3);
      const nd = v3.clone();
      dog.pos.copy(nd).multiplyScalar(groundAt(nd));
      surfaceNormal(GROUND, nd, v1);
      dog.up.lerp(swimming ? nd : v1.lerp(nd, 0.4), Math.min(1, dt * 6)).normalize();
      dog.fwd.addScaledVector(dog.up, -dog.fwd.dot(dog.up)).normalize();
      // Its clip: the gait chosen by the speed it's making for (so it doesn't switch back and forth as it
      // speeds up), played at the rate its feet keep pace with the ground.
      if (dog.anim) {
        if (swimming) dog.anim('Swim_Forward_2', THREE.MathUtils.clamp(dog.speed / SWIM_CLIP, 0.4, 1.4));
        else if (want > 5 || (dog.gait === 'run' && dog.speed > 5)) { dog.gait = 'run'; dog.anim('Run_Forward', THREE.MathUtils.clamp(dog.speed / RUN_CLIP, 0.3, 1.25)); }
        else if (dog.speed > MOVING) { dog.gait = 'walk'; dog.anim('Walk_Forward', THREE.MathUtils.clamp(dog.speed / WALK_CLIP, 0.08, 1.8)); }
        else {
          dog.gait = 'idle';
          if (leg && leg.then && dist <= arrive) dog.anim(leg.then); // (drinking, sniffing, a howl or a rest)
          else {
            // At rest: idle, now and then eat or howl.
            dog.rest -= dt;
            if (dog.rest <= 0) {
              const x = r();
              dog.mood = pack.gather ? (x < 0.75 ? 'IdleA' : 'IdleB') : x < 0.45 ? 'IdleA' : x < 0.7 ? 'IdleB' : x < 0.88 ? 'Eat' : 'Howl';
              dog.rest = 3 + r() * 6;
            }
            dog.anim(dog.mood);
          }
        }
      }
      froth(dog, dt, swimming);
      if (dog.seen) dog.mixer?.update(dt);
    }
}
