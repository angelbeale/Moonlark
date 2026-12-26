// The wolf: a second character the player can be (C changes between the bird and the wolf: Player.jsx).
// Its model and clips (public/models/wolf.glb) were built from the pack the user bought (WOLF: wolf.fbx,
// its body and eyes, and the animations; the fur cards were left out: half a million vertices) by a
// script in the scratchpad (wolf/build.cjs). The clips' own travel was taken out (the game moves it);
// how far each one travels, life size, is kept here, so the legs keep pace with the ground (no sliding).
import { useEffect } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { restore, makeRig, groundLegs, pawHeights, tiltBody } from './legIK.js';

export const WOLF_URL = `${import.meta.env.BASE_URL}models/wolf.glb`;
export const WOLF_SCALE = 2.5; // life size (1.74 m nose to tail) ×2.5: about the size of the wild dogs
// m/s, at the game's size: how fast each gait travels at its clip's own pace.
const WALK = 1.03 * WOLF_SCALE, TROT = 1.46 * WOLF_SCALE, RUN = 3.11 * WOLF_SCALE;
export const WOLF_RUN = 17; // m/s: its top speed on the ground (user: faster twice; was 9, then 14), the run played quicker to keep pace
export const WOLF_SWIM = 5.5; // m/s: paddling (user: faster; was 3.5)
// Afloat it sits low (user): the water up to just under its eyes (its eyes 0.85-0.96 m up, life size,
// in the swim and the tread; its back just under), only its head out. Eased in and out of the water.
const SINK = 0.85; // m, life size (user: a bit lower; was 0.8; 0.9 put its eyes under at times)
export const WOLF_WADE = SINK * WOLF_SCALE; // m of water: deeper, its feet don't reach the bottom (no jumping: user)
const TREAD_BELOW = 0.6, SWIM_ABOVE = 1.0; // m/s: slower, it treads water in place (its own swim: user); faster, it swims
const SWIM_CLIP = 7.5 * WOLF_SCALE / 3; // m/s at the swim clip's own pace (the dog's: WildDogs SWIM_CLIP, at the wolf's size)
// The jumps: the moment each leaves the ground, reaches the top, and its end (front paws reaching down
// for the ground: the clips have no landing) (s, in the clip).
const JUMP_OFF = { jump: 0.45, leap: 0.25 }, JUMP_TOP = { jump: 1.4, leap: 0.83 }, JUMP_END = { jump: 1.63, leap: 1.03 };
// Its lowest paw through each jump clip, every 1/15 s (m, life size, below its feet: the clips' own rise
// was taken out, so the legs hang below the ground; scratchpad wolf/lowpaw.mjs). In the air the wolf is
// lifted by it, so its lowest paw is where its feet are: the front paws meet the ground as it lands.
const LOW = {
  jump: [-0.004, -0.004, -0.002, -0.001, -0.001, -0.002, -0.004, -0.033, -0.094, -0.226, -0.376, -0.32, -0.272, -0.241, -0.229, -0.228, -0.228, -0.229, -0.23, -0.229, -0.228, -0.228, -0.228, -0.228, -0.29],
  leap: [0.006, 0, -0.001, -0.001, -0.041, -0.208, -0.255, -0.254, -0.253, -0.248, -0.24, -0.225, -0.204, -0.271, -0.331, -0.352],
};
const lowAt = (name, t) => { const L = LOW[name], x = THREE.MathUtils.clamp(t * 15, 0, L.length - 1), i = Math.min(L.length - 2, Math.floor(x)); return THREE.MathUtils.lerp(L[i], L[i + 1], x - i); };
// Landing: the legs give (the pack's crouch, blended in), deeper the harder it comes down, then it stands
// up again into its gait.
const LAND_IN = 0.07, LAND_OUT = 0.22, LAND_FOR = 0.7; // s: into the crouch; its ease out; all of it
export const WOLF_BODY = 1.5; // m: feet to the middle of its body (held there in a crocodile's jaws)
export const WOLF_HEAD = 2.3; // m: feet to its head

// Turning on the ground: how fast it can (rad/s), by its speed: quick at a walk, a wide curve at a run.
export const wolfTurnRate = (speed) => THREE.MathUtils.lerp(5, 2.2, THREE.MathUtils.smoothstep(speed, 3, 10));
// Its trot's and run's turn clips (their turn, rad/s, at clip pace: the pack's): blended in as it turns.
const LEAN = { trot: ['trotL', 'trotR', 0.9], run: ['runL', 'runR', 1.28] };

const GAIT_MARGIN = 0.8; // m/s past the line between two gaits before it changes
const RIDE = 0.08; // m, life size: how far its body may ride off the ground over a bump

const COAT_LIFT = 3.7; // the coat's colour ×this (the red texture averages ~24/255; the earlier dark one, 18, took ×5)

// Its legs, for its paws on the real ground (legIK.js): each from its top to its paw.
const WOLF_LEGS = [['UpperArm_L', 'Forearm_L', 'Pastern_L', 'Hand_L'], ['UpperArm_R', 'Forearm_R', 'Pastern_R', 'Hand_R'], ['Thigh_L', 'Shin_L', 'Hook_L', 'Foot_L'], ['Thigh_R', 'Shin_R', 'Hook_R', 'Foot_R']];
const _go = new THREE.Vector3(), _gu = new THREE.Vector3(), _gq = new THREE.Quaternion();
// On a slope its body tilts with the ground (legIK.js tiltBody; user: on an incline or a decline the paws
// reaching for the ground folded its legs up into its chest); its front legs turn at their tops no more
// than FRONT_TOP_MAX.
const FRONT_TOP_MAX = 0.4; // rad (~23°)
const WOLF_TOPS = ['UpperArm_L', 'UpperArm_R', 'Thigh_L', 'Thigh_R'];

const ONCE = new Set(['jump', 'leap', 'hit', 'death', 'shake', 'howl', 'sitTo', 'sitFrom', 'bite', 'biteR', 'pawL', 'pawR']);
// Its attacks (Alt: user), one after another at each press: a bite and a paw swipe each side.
const ATTACKS = ['bite', 'pawL', 'biteR', 'pawR'];

export function WolfModel({ refs }) {
  const { scene, animations } = useGLTF(WOLF_URL);
  useEffect(() => {
    const root = cloneSkinned(scene);
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false;
      o.castShadow = false;
      for (const m of [].concat(o.material)) {
        m.metalness = 0;
        // (The user's dark coat (body_BaseColor_Dark) lifted a little in the game's light, so its markings
        // show and it doesn't read as a flat black shape.)
        if (m.name === 'body') m.color.setScalar(COAT_LIFT);
      }
    });
    const mixer = new THREE.AnimationMixer(root);
    const actions = {};
    for (const clip of animations) {
      const a = mixer.clipAction(clip);
      if (ONCE.has(clip.name)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      actions[clip.name] = a;
    }
    actions.idle.play();
    refs.wolfBody.current.add(root);
    const rig = makeRig(root, WOLF_LEGS, 0.062, 0.1);
    if (rig) rig.legs[0].topMax = rig.legs[1].topMax = FRONT_TOP_MAX;
    refs.wolf.current = { rig, shoulders: makeShoulders(root), root, mixer, actions, current: 'idle', still: 0, air: false, jump: null, land: null, sides: new Set(), turn: 0 };
    return () => { mixer.stopAllAction(); root.parent?.remove(root); refs.wolf.current = null; };
  }, [scene, animations, refs]);
  return null;
}

function lean(w, rate) {
  const L = LEAN[w.current], main = w.actions[w.current];
  for (const n of w.sides) if (!L || (n !== L[0] && n !== L[1])) { w.actions[n].stop(); w.sides.delete(n); }
  if (!L) return;
  const k = THREE.MathUtils.clamp(rate / (L[2] * Math.max(0.3, main.getEffectiveTimeScale())), -1, 1);
  for (const [n, x] of [[L[0], Math.max(0, k)], [L[1], Math.max(0, -k)]]) {
    const a = w.actions[n];
    if (x > 0.03) {
      if (!w.sides.has(n)) { a.reset().play(); w.sides.add(n); }
      a.setEffectiveWeight(1.5 * x); // (shared with the gait's own: at most 60% the turn)
      a.setEffectiveTimeScale(main.getEffectiveTimeScale());
      a.time = (main.time / main.getClip().duration) * a.getClip().duration;
    } else if (w.sides.has(n)) { a.stop(); w.sides.delete(n); }
  }
}

function endLanding(w) {
  if (!w.land) return;
  w.land = null;
  w.actions.crouch.stop();
}

function play(w, name, rate, fade = 0.25) {
  const a = w.actions[name];
  a.setEffectiveTimeScale(rate);
  if (w.current === name) return a;
  a.reset().play();
  w.actions[w.current].crossFadeTo(a, fade, false);
  w.current = name;
  return a;
}

/**
 * Its paws on the real ground (user), after its clip (eased in and out): on: standing on the ground
 * (not jumping, swimming, caught); heightAbove(p): world point p's height over the ground.
 */
export function groundWolf(refs, dt, on, heightAbove) {
  const w = refs.wolf.current;
  if (!w?.rig) return;
  tiltBody(w, w.root, WOLF_TOPS, dt, on && !w.jump && !w.noTilt, heightAbove);
  if (w.noIK) { restore(w.rig); return; } // (tests)
  const full = 1 - 0.6 * THREE.MathUtils.smoothstep(w.gaitSpeed ?? 0, 8, 13); // (a full gallop: less, its paws barely down)
  w.ikW = (w.ikW ?? 0) + ((on && !w.jump ? full : 0) - (w.ikW ?? 0)) * Math.min(1, dt * 6);
  if (w.ikW < 0.01) { restore(w.rig); return; }
  w.root.updateWorldMatrix(true, false);
  w.root.getWorldPosition(_go); // (its clip's ground: where its feet stand, with its lift or ride)
  _gu.set(0, 1, 0).applyQuaternion(w.root.getWorldQuaternion(_gq)).normalize();
  if (w.debug) w.pawsBefore = pawHeights(w.rig, heightAbove);
  groundLegs(w.rig, w.root, WOLF_SCALE, _gu, _go, heightAbove, w.ikW, 0.4, 0.5, dt);
  if (w.debug) w.paws = pawHeights(w.rig, heightAbove);
}

// The front legs' swing shared out between shoulder and upper leg (user: its chest pushed in). Its clips
// swing a shoulder up to ~50° from its rest (more than the upper leg under it), and the chest skin tied to
// the shoulder was dragged in. A part (SHOULDER_SHARE) of the shoulder's turn is taken off it and given to
// the upper leg, the leg pointing as before, so the bend is spread over both joints. As with the paws (legIK.js): the mixer doesn't write a bone whose clip
// value didn't change (or one no clip moves), so a bone still holding what we set gets its own back first.
const SHOULDER_SHARE = 0.6;
const SHOULDERS = [['Shoulder_L', 'UpperArm_L'], ['Shoulder_R', 'UpperArm_R']];
const _sE = new THREE.Quaternion(), _sR = new THREE.Quaternion(), _sI = new THREE.Quaternion();

function makeShoulders(root) {
  const by = {};
  root.traverse((o) => { if (o.isBone) by[o.name] = o; });
  return SHOULDERS.filter(([a, b]) => by[a] && by[b]).map(([a, b]) => ({
    sh: by[a], arm: by[b], rest: by[a].quaternion.clone(),
    clip: [new THREE.Quaternion().copy(by[a].quaternion), by[b].quaternion.clone()], set: [new THREE.Quaternion(), new THREE.Quaternion()],
  }));
}

function shareShoulders(w) {
  for (const s of w.shoulders ?? []) {
    const bones = [s.sh, s.arm];
    bones.forEach((b, i) => { if (b.quaternion.equals(s.set[i])) b.quaternion.copy(s.clip[i]); else s.clip[i].copy(b.quaternion); });
    // The shoulder's turn from its rest, F = rest^-1 * shoulder: it keeps (1 - SHOULDER_SHARE) of it, Fk;
    // the leg under it takes the rest (Fk^-1 * F), so the leg's own way is kept.
    _sE.copy(_sR.copy(s.rest).invert()).multiply(s.sh.quaternion);
    _sI.identity().slerp(_sE, 1 - SHOULDER_SHARE);
    s.sh.quaternion.copy(s.rest).multiply(_sI);
    s.arm.quaternion.premultiply(_sI.invert().multiply(_sE));
    bones.forEach((b, i) => s.set[i].copy(b.quaternion));
  }
}

/** The wolf's animation each frame, from what the player is doing (the same state the bird's is given). */
export function animateWolf(refs, state, dt) {
  const w = refs.wolf.current;
  if (!w || !(dt > 0)) return;
  const { grounded, floating, speed, vUp, depth = Infinity } = state;
  let lift = 0;
  w.gaitSpeed = (w.gaitSpeed ?? speed) + (speed - (w.gaitSpeed ?? speed)) * Math.min(1, dt * 3);
  if (state.struggling || state.limp > 0) {
    // Caught, or knocked out: hurt, then limp.
    play(w, state.limp > 0 ? 'death' : 'hit', 1, 0.15);
    w.jump = null; endLanding(w);
  } else if (w.bite || (state.attack && grounded && !floating)) {
    // Attacking (Alt: user): the next of its attacks, once through, then back to what it was doing.
    // (It keeps moving as it was; the attack is the whole body.)
    if (!w.bite) {
      const list = ATTACKS.filter((n) => w.actions[n]); // (those its model has: one loaded before the others were added has only the bite)
      const name = list[(w.attacks = ((w.attacks ?? -1) + 1) % list.length)];
      w.bite = { name, t: 0, len: w.actions[name].getClip().duration };
      play(w, name, 1.3, 0.08);
      endLanding(w);
    }
    w.bite.t += dt * 1.3;
    if (w.bite.t > w.bite.len - 0.15 || floating || state.limp > 0) w.bite = null;
  } else if (floating) {
    // Paddling: the dog's swim (user: better than the wolf's own), quicker the faster it goes; stopped,
    // treading water (the wolf's own swim, in place).
    if (speed < TREAD_BELOW || (w.current === 'tread' && speed < SWIM_ABOVE)) play(w, 'tread', 1, 0.4);
    else play(w, 'swim', THREE.MathUtils.clamp(speed / SWIM_CLIP, 0.45, 1.4), 0.4);
    w.jump = null; endLanding(w);
  } else if (!grounded) {
    // In the air: the jump from the moment it leaves the ground to the top, kept with its rise; then on
    // to the clip's end, kept with its fall (by the time it's falling as fast as it rose, the front paws
    // are reaching for the ground).
    if (!w.jump) {
      const name = speed > TROT ? 'leap' : 'jump';
      w.jump = { name, v0: Math.max(4, vUp), vUp };
      const a = play(w, name, 0, 0.12);
      a.time = JUMP_OFF[name];
      endLanding(w);
    }
    const j = w.jump, a = w.actions[j.name];
    a.time = vUp > 0
      ? THREE.MathUtils.lerp(JUMP_OFF[j.name], JUMP_TOP[j.name], THREE.MathUtils.clamp(1 - vUp / j.v0, 0, 1))
      : THREE.MathUtils.lerp(JUMP_TOP[j.name], JUMP_END[j.name] - 0.01, THREE.MathUtils.clamp(-vUp / j.v0, 0, 1));
    a.setEffectiveTimeScale(0);
    j.vUp = vUp;
    // (Lifted only as far as its hanging legs need to clear the ground under it: high in the air its body
    // keeps to the jump's own arc (user: the arc was off, bumped up by the legs' full hang at take-off).)
    lift = Math.max(0, -lowAt(j.name, a.time) - Math.max(0, state.above ?? 0) / WOLF_SCALE);
  } else {
    let fade = 0.25;
    if (w.jump) {
      // Down: the legs give.
      const j = w.jump, hard = THREE.MathUtils.clamp(-j.vUp / 9, 0.35, 1);
      w.land = { t: 0, depth: hard * (speed > TROT ? 0.55 : 0.85), lift: -lowAt(j.name, w.actions[j.name].time) };
      const c = w.actions.crouch; c.reset().play(); c.setEffectiveWeight(0);
      w.jump = null; fade = 0.15;
    }
    if (speed < 0.3) {
      w.still += dt;
      play(w, 'idle', 1, w.land ? fade : 0.35);
    } else {
      w.still = 0;
      // Each gait at the pace that keeps its feet on the ground. The gait chosen from its speed over a
      // moment, and changed only well past the line between two (user: over rocks and pebbles, each
      // knock to its speed flicked it between run and trot).
      const WT = (WALK + TROT) / 2, TR = (TROT + RUN) / 2, M = GAIT_MARGIN, g = w.gaitSpeed;
      let gait = w.current;
      if (gait !== 'walk' && gait !== 'trot' && gait !== 'run') gait = g < WT ? 'walk' : g < TR ? 'trot' : 'run';
      else if (gait === 'walk' && g > WT + M) gait = g < TR ? 'trot' : 'run';
      else if (gait === 'trot' && g > TR + M) gait = 'run';
      else if (gait === 'trot' && g < WT - M) gait = 'walk';
      else if (gait === 'run' && g < TR - M) gait = g < WT ? 'walk' : 'trot';
      if (gait === 'walk') play(w, 'walk', THREE.MathUtils.clamp(speed / WALK, 0.5, 1.3), fade);
      else if (gait === 'trot') play(w, 'trot', THREE.MathUtils.clamp(speed / TROT, 0.8, 1.6), fade);
      else play(w, 'run', THREE.MathUtils.clamp(speed / RUN, 0.7, 2.3), fade);
    }
    const L = w.land;
    if (L) {
      L.t += dt;
      // (Its lift in the air let go as the gait fades in: its paws come up to the ground with it.)
      lift = L.lift * Math.max(0, 1 - L.t / 0.15);
      const e = L.t < LAND_IN ? L.t / LAND_IN : Math.exp(-(L.t - LAND_IN) / LAND_OUT);
      w.actions.crouch.setEffectiveWeight(L.depth * e);
      if (L.t > LAND_FOR) endLanding(w);
    }
  }
  // (In the shallows no deeper than the water: its feet on the bottom.)
  // Leaning into its turns: the gait's left or right clip blended in, in step with it.
  w.turn += ((grounded && !floating ? state.turn ?? 0 : 0) - w.turn) * Math.min(1, dt * 6);
  lean(w, w.turn);
  w.sink = (w.sink ?? 0) + ((floating ? -Math.min(SINK, Math.max(0, depth) / WOLF_SCALE) : 0) - (w.sink ?? 0)) * Math.min(1, dt * 4);
  // Over small bumps (rocks, pebbles) on the ground its body rides smoothly, not jolted up and down
  // with each (its height eased, never more than RIDE off the ground's).
  const h = state.height ?? 0;
  if (!grounded || floating || w.rideH === undefined || Math.abs(h - w.rideH) > 2) w.rideH = h;
  else w.rideH += (h - w.rideH) * Math.min(1, dt * 14);
  const ride = THREE.MathUtils.clamp((w.rideH - h) / WOLF_SCALE, -RIDE, RIDE);
  w.root.position.y = lift + w.sink + ride;
  w.mixer.update(dt);
  if (w.rig) restore(w.rig); // (the paws' turns of the frame before off first: the share is from the clip's pose)
  if (!w.noShare) shareShoulders(w);
}

