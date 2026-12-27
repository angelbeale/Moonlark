// The rock planet's sea hunter (user 2026-12-26): a mosasaur, the user's model (public/models/mosasaur.glb,
// built from its pack by a Blender script, the albino skin), about 30 m long (user: twice as big). It
// always stays in the water (user): it keeps to water at least DEEP_MIN deep, now and a little ahead in the
// tide (TIDE_AHEAD), turning away from water that is draining. It hunts the bird when the bird is in deep
// water, or flying low over it (HUNT_LOW): stalking under it, then a strike, breaching after a bird in the
// air. Its jaws must really reach the bird, and one in five that do still miss (as the crocodiles': user).
//
// All its moves (user: use all of them), but for those on land (it never leaves the water) and dying (it
// never does): swimming blended by how it steers and climbs, at a cruise or a sprint; turning on the spot
// (30° and 180°); four strikes (a quick bite at a bird ahead, the great bite at one above it or in the
// air, the downward snap at one below it, a sweep of its tail at one close behind it, which knocks the
// bird away); in the air through a breach; a roar after a miss; looking round and shaking itself now and
// then; thrashing its catch, then eating; and, laid over its swimming, a snap of its jaws as it closes in
// and a roar as it first gives chase.
import { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { PLANET, WORLDS, WORLD_D, WORLD_TIME, rng } from './world.js';
import { THREAT } from './threats.js';
import { inView } from './quality.js';
import { skippable } from './Still.jsx';
import { crocBody, CROC_BODY_N, updateCrocTrail } from './wake.js';
import { emitSplash } from './Feathers.jsx';

// Its froth and splashes (user 2026-12-27: it made none). The water draws froth round where its body breaks the
// surface, as round the crocodiles' (wake.js; its slot is the first: nothing else in the rock planet's water
// uses them), and a trail behind it; a splash where its head or tail goes through the surface.
const FROTH_SLOT = 0;
const BODY_R = [0.7, 1.5, 1.6, 1.2, 0.7, 0.35]; // m: its body's half width, head to tail (by sixths)
const SPLASH_FROM = 2; // m/s: slower than this, its head or tail goes through quietly
const _f1 = new THREE.Vector3(), _f2 = new THREE.Vector3(), _f3 = new THREE.Vector3(), _f4 = new THREE.Vector3();
const seaR = (p) => R + WORLD_D.tide(_f4.copy(p).normalize());
const onSea = (p, out) => out.copy(p).normalize().multiplyScalar(seaR(p));
function bodyR(t) {
  const x = THREE.MathUtils.clamp(t, 0, 1) * (BODY_R.length - 1), i = Math.min(Math.floor(x), BODY_R.length - 2);
  return THREE.MathUtils.lerp(BODY_R[i], BODY_R[i + 1], x - i);
}
function froth(M, inst, dt, seen) {
  const base = FROTH_SLOT * CROC_BODY_N;
  if (!seen) { for (let i = 0; i < CROC_BODY_N; i++) crocBody[base + i].w = -1; updateCrocTrail(FROTH_SLOT, dt, onSea(M.pos, _f1), false); M.wet = null; return; }
  // Its line, head to tail: through its head, its middle and its tail's tip.
  const head = inst.head.getWorldPosition(_f1), tail = inst.tail.getWorldPosition(_f2), mid = M.pos;
  let cut = 0;
  for (let i = 0; i < CROC_BODY_N; i++) {
    const t = i / (CROC_BODY_N - 1), u = 1 - t;
    const p = _f3.copy(head).multiplyScalar(u * u).addScaledVector(mid, 2 * u * t).addScaledVector(tail, t * t); // (a curve through the three)
    const r = bodyR(t), above = p.length() - seaR(p); // (its spine this far over the water, m)
    const k = 1 - Math.abs(above) / r; // (how much of its round it shows at the surface)
    const v = crocBody[base + i];
    if (k > 0) { onSea(p, p); v.set(p.x, p.y, p.z, r * Math.sqrt(k)); cut++; } else v.w = -1;
  }
  updateCrocTrail(FROTH_SLOT, dt, onSea(mid, _f3), cut > 0 && M.speed > 1);
  // A splash where its head or tail goes through, out or in.
  const wet = [head.length() < seaR(head), tail.length() < seaR(tail)];
  if (M.wet && M.speed > SPLASH_FROM) [head, tail].forEach((p, j) => { if (wet[j] !== M.wet[j]) emitSplash(onSea(p, _f3).clone(), _f4.copy(p).normalize().clone(), M.speed * (j ? 0.7 : 1)); });
  M.wet = wet;
}

const URL = `${import.meta.env.BASE_URL}models/mosasaur.glb`;
/** Where it is, for the fish to flee (FishSchools.jsx). */
export const MOSA = { M: null };
const SIZE = 1.8; // its model is 12.7 m long: about 23 m (user: twice as big, then 25% smaller)
const DEEP_MIN = 5.5; // m of water it keeps to (its body ~3.3 m deep)
const TIDE_AHEAD = 20; // s: water still that deep this far ahead in the tide
// (Slower at the chase and the strike, and turning less in it (user: its catches too quick to see, too sure):
// the bird can see it coming, and dodge.)
const ROAM = 4, CHASE = 9, LUNGE = 12; // m/s
const TURN_ROAM = 0.4, TURN_CHASE = 0.9, TURN_LUNGE = 1.2; // rad/s
const SIGHT = 140; // m
const HUNT_LOW = 10; // m: a bird flying this low over deep water is hunted
const HUNT_DEEP = 6; // m: the water under the bird at least this deep
const STRIKE_AT = 5 * SIZE; // m from its jaws: the strike begins (about 9 m)
const LUNGE_TIME = 1.1; // s
const LEAP_TOP = 1.0; // m over the water: the most a leap carries its middle up (user 2026-12-26: was 7)
const LEAP_G = 9.8; // a leap rises and falls as a thrown thing (m/s²)
const _q = new THREE.Quaternion(), _Z = new THREE.Vector3(0, 0, 1);
const TAIL_AT = 6 * SIZE; // m: a bird this close behind it gets its tail
const CONTACT = 0.8 * SIZE; // m: jaws to the bird's middle, a bite that reaches (about 1.4 m: really between its jaws)
// When its jaws snap shut in each strike (s into the move, measured from the clips): only then can it catch.
const SNAP = { Attack1_Bite: [0.68, 1.0], Attack2_GreatBite: [0.45, 0.7], Attack5_Bite_Land: [0.33, 0.5] };
const TAIL_HIT = 1.6 * SIZE; // m: tail tip to the bird
const MISS = 0.2; // of the bites that reach
const CARRY_THRASH = 2; // s of thrashing its catch, then it eats
const MOUTH = new THREE.Vector3(0, 0.85, 3.95); // (model units: between its jaws, near the front)
const EMOTE_EVERY = [25, 50]; // s between looking round or shaking itself
const SNAP_EVERY = [2, 4]; // s between snaps of its jaws as it closes in
const SNAP_NEAR = 30; // m

const R = PLANET.radius;
const depthAt = (d, t = WORLD_TIME.t) => WORLD_D.tide(d, t) - WORLD_D.height(d);
const wetAt = (d) => Math.min(depthAt(d), depthAt(d, WORLD_TIME.t + TIDE_AHEAD)); // (as deep now, and still in a while)
const between = ([a, b]) => a + Math.random() * (b - a);

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3(), _up = new THREE.Vector3(), _m = new THREE.Matrix4();
/** Direction from p along heading h (tangent), dist m over the ground. */
const ahead = (p, h, dist, out) => out.copy(p).normalize().multiplyScalar(R).addScaledVector(h, dist).normalize();

/** A deep spot to start from: the deepest of many tried (it never starts out of the water). */
function deepSpot(r) {
  let best = null, bd = -1;
  const d = new THREE.Vector3();
  for (let i = 0; i < 600; i++) {
    d.set(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1);
    if (d.lengthSq() > 1 || d.lengthSq() < 1e-4) continue;
    d.normalize();
    const w = wetAt(d);
    if (w > bd) { bd = w; best = d.clone(); }
  }
  return best;
}

/** The way to turn, of a ring of headings round it: the most water for some way ahead, nearest the wish. */
function wetHeading(p, wish, out) {
  _up.copy(p).normalize();
  const side = _c.crossVectors(_up, wish).normalize();
  let best = -Infinity;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    _d.copy(wish).multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a)).normalize();
    const w = Math.min(wetAt(ahead(p, _d, 4 * SIZE, _a)), wetAt(ahead(p, _d, 9 * SIZE, _a)));
    const score = Math.min(w, DEEP_MIN + 3) * 2 + Math.cos(a) * 3;
    if (score > best) { best = score; out.copy(_d); }
  }
  return out;
}

/* ---------- Its moves ---------- */
// Swimming, a clip for each way it can steer and climb (blended by how much), at a cruise and a sprint.
const DIRS = ['', '_Left', '_Right', '_Up', '_Down', '_Up_Left', '_Up_Right', '_Down_Left', '_Down_Right'];
const ONCE = ['AirIdle', 'Attack1_Bite', 'Attack2_GreatBite', 'Attack3_Thrashing', 'Attack4_Tail', 'Attack5_Bite_Land', 'Eat', 'Roar', 'Emote1_LookAround', 'Emote2_Shake', 'Turn_30_Left', 'Turn_30_Right', 'Turn_180_Left', 'Turn_180_Right'];
const ADD = { snap: 'Attack1_Bite', roar: 'Roar' }; // (laid over its swimming: made additive here from the full clips)
const FADE = 0.2; // s

function makeMoves(root, animations) {
  const mixer = new THREE.AnimationMixer(root), actions = {};
  for (const source of animations) actions[source.name] = mixer.clipAction(source.clone()); // (each its own copy: the loaded ones are shared)
  const loop = (name) => { const a = actions[name]; a.play(); a.setEffectiveWeight(0); return a; };
  const swim = DIRS.map((s) => loop('Swim' + s)), sprint = DIRS.map((s) => loop('Swim_Sprint' + s)), idle = loop('Idle');
  for (const n of ONCE) { const a = actions[n]; a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
  const add = {};
  for (const [k, n] of Object.entries(ADD)) {
    const clip = THREE.AnimationUtils.makeClipAdditive(actions[n].getClip().clone(), 0);
    clip.name = n + '_ADD';
    const a = mixer.clipAction(clip);
    a.blendMode = THREE.AdditiveAnimationBlendMode;
    a.setLoop(THREE.LoopOnce, 1);
    add[k] = a;
  }
  return { mixer, actions, swim, sprint, idle, add, once: null, onceT: 0, onceW: 0, prev: null, prevW: 0, x: 0, y: 0, sf: 0, iw: 0 };
}

/** Its moves this frame: a move asked for (M.cue) over its swimming, its swimming blended by how it steers. */
function animate(A, M, dt, seen = true) {
  if (M.cue && A.actions[M.cue]) {
    if (A.once && A.once !== M.cue) { if (A.prev) A.actions[A.prev].stop(); A.prev = A.once; A.prevW = A.onceW; }
    A.once = M.cue; A.onceT = 0;
    A.actions[M.cue].reset().play();
  }
  M.cue = null;
  if (M.stopOnce && A.once) { if (A.prev) A.actions[A.prev].stop(); A.prev = A.once; A.prevW = A.onceW; A.once = null; A.onceW = 0; }
  M.stopOnce = false;
  if (M.addCue) { A.add[M.addCue].reset().setEffectiveWeight(0.8).play(); M.addCue = null; }
  const k = 1 - Math.exp(-dt / (FADE * 0.5));
  if (A.once) {
    A.onceT += dt;
    const dur = A.actions[A.once].getClip().duration;
    A.onceW += ((A.onceT < dur - FADE ? 1 : 0) - A.onceW) * k;
    if (A.onceT >= dur) { A.actions[A.once].stop(); A.once = null; A.onceW = 0; }
  } else A.onceW = 0;
  M.busy = A.once; // (what it's in the middle of: think waits for it)
  if (A.prev) { A.prevW -= dt / FADE; if (A.prevW <= 0) { A.actions[A.prev].stop(); A.prev = null; A.prevW = 0; } }
  if (A.once) A.actions[A.once].setEffectiveWeight(A.onceW);
  if (A.prev) A.actions[A.prev].setEffectiveWeight(A.prevW);
  const base = Math.max(0, 1 - A.onceW - A.prevW);
  // How it steers (left +) and climbs (up +), the cruise or the sprint, and still.
  const s = 1 - Math.exp(-4 * dt);
  A.x += (THREE.MathUtils.clamp(M.steer, -1, 1) - A.x) * s;
  A.y += (THREE.MathUtils.clamp(M.climb / 0.5, -1, 1) - A.y) * s;
  A.sf += ((M.speed > (ROAM + CHASE) / 2 ? 1 : 0) - A.sf) * (1 - Math.exp(-3 * dt));
  A.iw += ((M.speed < 1.5 ? 1 : 0) - A.iw) * (1 - Math.exp(-2 * dt));
  const wx = Math.abs(A.x), wy = Math.abs(A.y), side = A.x > 0 ? 0 : 1, vert = A.y > 0 ? 0 : 1;
  const w = new Array(9).fill(0);
  w[0] = (1 - wx) * (1 - wy);
  w[1 + side] = wx * (1 - wy);
  w[3 + vert] = (1 - wx) * wy;
  w[5 + vert * 2 + side] = wx * wy;
  for (let i = 0; i < 9; i++) {
    A.swim[i].setEffectiveWeight(base * (1 - A.iw) * (1 - A.sf) * w[i]);
    A.sprint[i].setEffectiveWeight(base * (1 - A.iw) * A.sf * w[i]);
    A.swim[i].setEffectiveTimeScale(THREE.MathUtils.clamp(M.speed / ROAM, 0.6, 1.5));
    A.sprint[i].setEffectiveTimeScale(THREE.MathUtils.clamp(M.speed / CHASE, 0.7, 1.4));
  }
  A.idle.setEffectiveWeight(base * A.iw);
  if (seen) A.mixer.update(dt);
}

function Body({ M }) {
  const { scene, animations } = useGLTF(URL);
  const group = useRef();
  const inst = useMemo(() => {
    const root = skippable(cloneSkinned(scene));
    root.scale.setScalar(SIZE);
    root.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; } });
    const A = makeMoves(root, animations);
    root.updateMatrixWorld(true);
    const head = root.getObjectByName('Head'), tail = root.getObjectByName('Tail2-5');
    // (The catch held across its jaws, fixed to its head: worked out in the rest pose, as the crocodiles'.)
    const mouthLocal = head.worldToLocal(root.localToWorld(MOUTH.clone()));
    const held = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)));
    const hold = head.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(root.getWorldQuaternion(new THREE.Quaternion())).multiply(held);
    return { root, A, head, tail, mouthLocal, hold };
  }, [scene, animations]);
  useEffect(() => () => inst.A.mixer.stopAllAction(), [inst]);

  useFrame(({ camera }, rawDt) => {
    const g = group.current;
    if (!g) return;
    const dt = Math.min(rawDt, 0.1);
    if (WORLDS.bird !== WORLD_D || THREAT.paused) { inst.root.userData.skip = true; return; } // (still: its bones not placed again)
    think(M, dt);
    // Placed: its belly at M.pos, facing its heading, pitched with its climb.
    _up.copy(M.pos).normalize();
    const fwd = _a.copy(M.heading).addScaledVector(_up, M.climb).normalize();
    const up = _b.copy(_up).addScaledVector(M.heading, -M.climb).normalize();
    const left = _c.crossVectors(up, fwd).normalize(); // (the model's +x is its left)
    g.quaternion.setFromRotationMatrix(_m.makeBasis(left, up, fwd)).multiply(_q.setFromAxisAngle(_Z, M.roll)); // (its twist about its length)
    g.position.copy(M.pos).addScaledVector(up, -0.9 * SIZE);
    // (Out of sight, and away from the bird: not animated, its bones not placed (2026-12-26, speed). Placed here,
    // and not again as the scene is drawn.)
    const seen = M.mode === 'lunge' || M.mode === 'carry' || M.mode === 'tail' || (!!THREAT.player && M.pos.distanceTo(THREAT.player.pos) < 60) || inView(camera, WORLD_D, M.pos, 14);
    animate(inst.A, M, dt, seen);
    g.visible = seen;
    // (Its bones placed here, once: Still.jsx skippable, as the crocodiles'. Unseen, only the model's own place.)
    inst.root.userData.fresh = false; inst.root.userData.skip = !seen;
    g.updateMatrixWorld(true);
    if (seen) inst.root.userData.fresh = true;
    // Its jaws and tail: a strike that reaches, or the catch held there. (Unseen: its head roughly ahead.)
    const mouth = seen ? inst.head.localToWorld(_d.copy(inst.mouthLocal)) : _d.copy(M.pos).addScaledVector(fwd, 10);
    froth(M, inst, dt, seen);
    M.mouth.copy(mouth);
    const s = THREAT.player;
    if (s && !s.broken) {
      const core = _e.copy(s.pos).addScaledVector(_a.copy(s.pos).normalize(), 0.5);
      const snap = SNAP[M.attack];
      if (M.mode === 'lunge' && !M.bitten && snap && M.t >= snap[0] && M.t <= snap[1] && core.distanceTo(mouth) < CONTACT) {
        M.bitten = true;
        if (Math.random() >= MISS && THREAT.eat?.(_a.copy(s.pos).normalize())) { M.mode = 'carry'; M.t = 0; M.prey = s; M.cue = 'Attack3_Thrashing'; M.ate = false; }
      }
      // (Its tail: no catch, the bird knocked away, tumbling if it's in the air.)
      if (M.mode === 'tail' && !M.bitten && M.t > 0.35 && M.t < 1.2 && core.distanceTo(inst.tail.getWorldPosition(_b)) < TAIL_HIT) {
        M.bitten = true;
        const away = _c.subVectors(core, M.pos);
        _up.copy(s.pos).normalize();
        away.addScaledVector(_up, -away.dot(_up)).normalize();
        s.vel.addScaledVector(away, 12).addScaledVector(_up, 5);
        if (!s.under) s.tumble = 2;
      }
    }
    if (M.mode === 'carry') {
      const hold = THREAT.mouth;
      hold.pos ??= new THREE.Vector3();
      hold.quat ??= new THREE.Quaternion();
      hold.pos.copy(mouth);
      inst.head.getWorldQuaternion(hold.quat).multiply(inst.hold);
      hold.active = true;
      hold.owner = M;
    } else if (THREAT.mouth.active && THREAT.mouth.owner === M) THREAT.mouth.active = false;
  });
  return (
    <group ref={group}>
      <primitive object={inst.root} />
    </group>
  );
}

/** Its mind, a frame at a time: where it goes, how fast, when it strikes, and which move it makes. */
function think(M, dt) {
  M.t += dt;
  M.emoteT -= dt;
  M.snapT -= dt;
  const s = THREAT.player;
  _up.copy(M.pos).normalize();
  const sea = R + WORLD_D.tide(_up), floor = R + WORLD_D.height(_up);
  // The bird, hunted: in deep water, or flying low over it, and seen.
  let prey = null;
  if (s && !s.broken && M.mode !== 'carry') {
    const bd = _a.copy(s.pos).normalize();
    const over = s.pos.length() - (R + WORLD_D.tide(bd));
    if (depthAt(bd) > HUNT_DEEP && over < HUNT_LOW && s.pos.distanceTo(M.pos) < SIGHT) prey = s;
  }
  // What it's doing, and what comes next.
  if (M.mode === 'carry') {
    if (THREAT.player !== M.prey || !M.prey.caught) { M.mode = 'roam'; M.t = 0; M.prey = null; } // (the bird back: a new start)
    else if (!M.ate && M.t > CARRY_THRASH) { M.ate = true; M.cue = 'Eat'; }
  }
  if (M.mode === 'lunge') {
    // Up out of the water after a bird in the air: the bite done, in the air till it comes down.
    if (M.t > 0.6 && !M.aired && M.pos.length() > sea + 0.6 * SIZE) { M.aired = true; M.cue = 'AirIdle'; }
    if (M.t > LUNGE_TIME && !M.free) { M.mode = 'rest'; M.t = 0; M.cue = Math.random() < 0.6 ? 'Roar' : 'Emote2_Shake'; } // (missed: a roar, or a shake)
  }
  if (M.mode === 'tail' && M.t > 1.6) { M.mode = prey ? 'chase' : 'roam'; M.t = 0; }
  if ((M.mode === 'rest' || M.mode === 'turn' || M.mode === 'emote') && !M.busy && M.t > 0.3) { M.mode = 'roam'; M.t = 0; }
  if (M.mode === 'roam' || M.mode === 'chase' || M.mode === 'emote' || M.mode === 'turn') {
    if (prey) { if (M.mode !== 'chase') { M.addCue = 'roar'; M.snapT = between(SNAP_EVERY); if (M.busy) M.stopOnce = true; } M.mode = 'chase'; } // (a roar as it gives chase; dropping whatever it was doing)
    else if (M.mode === 'chase') { M.mode = 'roam'; M.t = 0; }
  }
  if (M.mode === 'chase') {
    _b.subVectors(prey.pos, M.pos);
    const tan = _c.copy(_b).addScaledVector(_up, -_b.dot(_up));
    const behind = tan.lengthSq() > 1e-6 && tan.normalize().dot(M.heading) < -0.3;
    if (behind && _b.length() < TAIL_AT) { M.mode = 'tail'; M.t = 0; M.bitten = false; M.cue = 'Attack4_Tail'; }
    else if (M.mouth.distanceTo(prey.pos) < STRIKE_AT) {
      M.mode = 'lunge'; M.t = 0; M.bitten = false; M.aired = false;
      M.aim.copy(prey.pos).addScaledVector(prey.vel, 0.35); // (where the bird will be)
      // Its strike: the great bite at a bird in the air, the snap down at one deeper than it, else the quick bite.
      const over = prey.pos.length() - (R + WORLD_D.tide(_a.copy(prey.pos).normalize()));
      M.lastRise = _b.dot(_up); M.lastOver = over; // (for tests)
      M.cue = M.attack = over > 0.5 ? 'Attack2_GreatBite' : _b.dot(_up) < -0.5 * SIZE ? 'Attack5_Bite_Land' : 'Attack1_Bite';
    } else if (M.snapT < 0 && _b.length() < SNAP_NEAR) { M.addCue = 'snap'; M.snapT = between(SNAP_EVERY); } // (its jaws snapping as it closes in)
  }
  // Now and then, at its ease: looking round, or a shake.
  if (M.mode === 'roam' && M.emoteT < 0 && !M.busy) { M.mode = 'emote'; M.t = 0; M.cue = Math.random() < 0.5 ? 'Emote1_LookAround' : 'Emote2_Shake'; M.emoteT = between(EMOTE_EVERY); }

  // Where it wants to go, and how deep.
  let wish = null, want = sea - 3.5 * SIZE; // (its back well under the water)
  let speed = ROAM, turn = TURN_ROAM;
  if (M.mode === 'lunge') {
    speed = LUNGE; turn = M.free ? 0 : TURN_LUNGE; // (no steering once it's flying free)
    _b.subVectors(M.aim, M.pos);
    wish = _c.copy(_b).addScaledVector(_up, -_b.dot(_up));
    want = Math.min(M.aim.length(), sea + LEAP_TOP); // (no higher than this: user, it jumped too high)
  } else if (M.mode === 'chase') {
    speed = CHASE; turn = TURN_CHASE;
    _b.subVectors(prey.pos, M.pos);
    wish = _c.copy(_b).addScaledVector(_up, -_b.dot(_up));
    const far = THREE.MathUtils.smoothstep(_b.length(), 6 * SIZE, 16 * SIZE);
    const deepBird = sea - prey.pos.length() > 2 * SIZE; // (a bird well down in the water: come at it from above, to snap down at it)
    want = THREE.MathUtils.lerp(deepBird ? prey.pos.length() + 0.9 * SIZE : Math.min(prey.pos.length() - 0.5 * SIZE, sea - 1.2 * SIZE), sea - 4 * SIZE, far); // (else coming up under it)
  } else if (M.mode === 'tail') {
    speed = 2; turn = 0;
  } else if (M.mode === 'carry') {
    speed = M.t < CARRY_THRASH ? 1 : ROAM; turn = TURN_ROAM;
    want = floor + 2 * SIZE; // (down with it)
  } else if (M.mode === 'rest' || M.mode === 'emote') {
    speed = 1; turn = 0.2;
  } else if (M.mode === 'turn') {
    speed = 1.2; turn = M.turnRate;
  } else {
    // Roaming: a slow wander.
    M.wander += (Math.random() - 0.5) * dt * 1.5;
    wish = _c.copy(M.heading).applyAxisAngle(_up, M.wander * dt);
  }
  if (M.mode === 'turn') wish = _c.copy(M.turnTo);
  if (!wish || wish.lengthSq() < 1e-6) wish = _c.copy(M.heading);
  wish.normalize();
  // Always in the water (user): unless striking, turned toward water deep enough, now and as the tide goes.
  if (M.mode !== 'lunge' && M.mode !== 'turn') {
    const now = wetAt(_up), next = wetAt(ahead(M.pos, wish, 4 * SIZE, _a));
    if (next < DEEP_MIN || now < DEEP_MIN) { wetHeading(M.pos, wish, wish); turn = Math.max(turn, TURN_CHASE); } // (and turned away briskly, whatever it's doing)
    if (now < DEEP_MIN && M.mode !== 'carry') speed = Math.max(speed, ROAM * 1.5); // (out of the shallows)
  }
  let ang = Math.atan2(_b.crossVectors(M.heading, wish).dot(_up), M.heading.dot(wish));
  // A sharp turn at its ease: on the spot, with its turning move (the half turn or the small one).
  if (M.mode === 'roam' && !M.busy && Math.abs(ang) > 1.0) {
    const half = Math.abs(ang) > 2;
    M.mode = 'turn'; M.t = 0; M.turnTo.copy(wish);
    M.cue = `Turn_${half ? 180 : 30}_${ang > 0 ? 'Left' : 'Right'}`;
    M.turnRate = Math.abs(ang) / (half ? 2.0 : 1.4); // (round in about the move's own time)
    turn = M.turnRate; speed = 1.2;
  }
  M.steer = ang / 0.6; // (left +: how its swimming bends)
  M.heading.applyAxisAngle(_up, THREE.MathUtils.clamp(ang, -turn * dt, turn * dt));
  if (!(M.free && M.pos.length() > R + WORLD_D.tide(_up) - 0.9 * SIZE)) M.speed += (speed - M.speed) * (1 - Math.exp(-2 * dt)); // (in the air: keeping its way on)
  // Under way, kept in the water and off the bottom (but for a breach).
  const r0 = M.pos.length();
  M.pos.addScaledVector(M.heading, M.speed * dt);
  _up.copy(M.pos).normalize();
  const sea1 = R + WORLD_D.tide(_up), floor1 = R + WORLD_D.height(_up);
  const lo = floor1 + 1.1 * SIZE, hi = Math.max(lo, sea1 - 1.1 * SIZE);
  if (M.mode !== 'lunge') want = THREE.MathUtils.clamp(want, lo, hi);
  else want = Math.max(want, lo);
  let r;
  const snapEnd = (SNAP[M.attack] || [0, 0.7])[1];
  if (M.mode === 'lunge' && !M.free && M.t <= snapEnd + 0.1) {
    // The strike: as fast up (or down) as it takes to coast to the bird, as a thrown thing would.
    const gap = want - r0;
    const tv = Math.sign(gap) * Math.min(gap > 0 ? 16 : 12, Math.sqrt(2 * LEAP_G * Math.abs(gap)));
    M.vr += (tv - M.vr) * (1 - Math.exp(-8 * dt));
    r = Math.max(lo, r0 + M.vr * dt);
    if (M.t + dt > snapEnd + 0.1 && (r > hi + 0.05 || M.vr > 2)) M.free = true; // (out of the water, or on its way: flying free)
  } else if (M.free) {
    // Free: in the air it rises, slows and falls back as a thrown thing; in the water it's slowed and eased.
    if (r0 > sea1 - 0.9 * SIZE) M.vr -= LEAP_G * dt;
    else { M.vr *= Math.exp(-3 * dt); M.vr = Math.max(M.vr, -3 * Math.max(0, r0 - lo)); } // (eased to a stop before the bottom)
    r = r0 + M.vr * dt;
    if (r <= lo) { r = lo; M.vr = 0; M.free = false; } // (down on the bottom in shallow water: swimming again)
    if (r <= hi + 0.01 && Math.abs(M.vr) < 1.5) M.free = false;
  } else if (r0 > hi + 0.05) {
    // Above the water some other way (a bite that carried it up, the tide dropping away): flying free from here.
    M.free = true;
    M.vr -= LEAP_G * dt;
    r = r0 + M.vr * dt;
  } else {
    const r1 = M.mode === 'lunge' ? want : r0 + (want - r0) * (1 - Math.exp(-1.5 * dt));
    const rate = (M.mode === 'lunge' ? 12 : 4.5) * dt;
    r = r0 + THREE.MathUtils.clamp(r1 - r0, -rate, rate);
    if (M.mode !== 'lunge') r = THREE.MathUtils.clamp(r, lo, hi);
    M.vr = (r - r0) / Math.max(1e-3, dt);
  }
  // Its body along its path: steep through a leap (up to 65°), gentler while swimming.
  const steep = M.free || M.mode === 'lunge';
  const lim = steep ? 1.4 : 0.6; // (up to about 55° through a leap)
  M.climb += (THREE.MathUtils.clamp((r - r0) / Math.max(1e-3, M.speed * dt), -lim, lim) - M.climb) * (1 - Math.exp(-(steep ? 7 : 3) * dt));
  // A twist as it falls back in, out again once it's under.
  const falling = M.free && M.vr < 0 && r0 > sea1 - 1.5 * SIZE;
  if (falling && !M.rollSide) M.rollSide = Math.random() < 0.5 ? -1 : 1;
  if (!M.free) M.rollSide = 0;
  M.roll += ((falling ? 0.45 * M.rollSide : 0) - M.roll) * (1 - Math.exp(-(falling ? 2.5 : 1.5) * dt));
  M.pos.normalize().multiplyScalar(r);
  M.heading.addScaledVector(_up.copy(M.pos).normalize(), -M.heading.dot(_up)).normalize();
}

/** The rock planet's mosasaur (drawn with the rock planet: Planet.jsx RockWorld). */
export default function Mosasaur() {
  const M = useMemo(() => {
    const d = deepSpot(rng(8080));
    const heading = new THREE.Vector3(0, 1, 0).cross(d).normalize();
    const M = {
      pos: d.clone().multiplyScalar(R + WORLD_D.tide(d) - 2 * SIZE), heading, speed: ROAM, climb: 0, steer: 0, wander: 0, vr: 0, free: false, roll: 0, rollSide: 0,
      mode: 'roam', t: 0, bitten: false, aired: false, ate: false, prey: null, aim: new THREE.Vector3(), mouth: new THREE.Vector3(),
      cue: null, addCue: null, busy: null, emoteT: between(EMOTE_EVERY), snapT: 0, turnTo: new THREE.Vector3(), turnRate: 0,
    };
    if (new URLSearchParams(location.search).has('debug')) window.mosasaur = M; // (for tests)
    MOSA.M = M;
    return M;
  }, []);
  useEffect(() => () => { if (THREAT.mouth.owner === M) THREAT.mouth.active = false; }, [M]);
  return (
    <Suspense fallback={null}>
      <Body M={M} />
    </Suspense>
  );
}
