// The player as a cormorant: a rigged, skinned model with motion-captured style animations
// (walk, takeoff, flapping, gliding, banking, landing, swimming, diving, idles), all baked into one
// long take in the source file and cut into clips here. The clips play in place (the game's physics
// moves the bird), crossfade into one another, and are chosen from what the bird is doing:
// walking, taking off, flapping or gliding, banking into turns,
// landing, floating and paddling, diving and surfacing.
// Same interface as the old Character: <Character refs/>, useCharacterRefs(), animateCharacter().
import { Suspense, useEffect, useRef, useState } from 'react';
import { WolfModel, WOLF_SCALE } from './Wolf.jsx';
import { PLAYER } from './playerKind.js';
import { useGLTF } from '@react-three/drei';
import { LoadedMark } from './loaded.js';
import * as THREE from 'three';
import { GLOW } from './glow.js';
import { THREAT } from './threats.js';

const MODEL_URL = `${import.meta.env.BASE_URL}models/cormorant.glb`;
const SCALE = 3; // the model is life size (0.46 m tall); the player is a big bird, about 1.4 m tall
const FPS = 30;

/* ---------- Clips ---------- */
// Frame ranges in the take (1-based). Several takes begin with one leftover frame of the take
// before (e.g. frame 903 is the end of the preening, not the walk): ranges start after it, or the
// pose would flash to the other animation every time the loop came round.
// kind: ground | air | water (looping, played in place at that height), or a one-shot.
const CLIPS = {
  idle: { from: 1, to: 452, kind: 'ground', loop: true },
  idle2: { from: 454, to: 902, kind: 'ground' }, // drying the wings, preening
  walk: { from: 904, to: 938, kind: 'ground', loop: true },
  takeoff: { from: 939, to: 1019, kind: 'rise' },
  flap: { from: 1020, to: 1030, kind: 'air', loop: true },
  glide: { from: 1031, to: 1113, kind: 'air', loop: true },
  landing: { from: 1194, to: 1243, kind: 'land' }, // braking flare, feet down (frame ~1227), wings folding
  swim: { from: 1245, to: 1276, kind: 'water', loop: true },
  float: { from: 1278, to: 1532, kind: 'water', loop: true, pingPong: true }, // doesn't close: played back and forth
  dip: { from: 1533, to: 1736, kind: 'water' }, // head under to look about
  dive: { from: 1737, to: 1808, kind: 'dive' },
  emerge: { from: 1809, to: 1876, kind: 'dive' },
  swimRight: { from: 1878, to: 1909, kind: 'water', loop: true },
  swimLeft: { from: 1911, to: 1942, kind: 'water', loop: true },
  flyRight: { from: 1944, to: 1960, kind: 'air', loop: true },
  flyLeft: { from: 1962, to: 1980, kind: 'air', loop: true },
  turnRight: { from: 1981, to: 2015, kind: 'ground', loop: true },
  turnLeft: { from: 2016, to: 2048, kind: 'ground', loop: true },
};
// The root bone carries the travel. In its frame +y is forward, x sideways and −z up (cm).
const ROOT = 'cormorant_Pelvis_bone.position';
const REST_X = 0;
const REST_Y = 1.105;
const STAND_Z = -15.88; // standing on the ground
const FLOAT_Z = 2.78; // afloat, the waterline at the model's origin
const WALK_SPEED = 0.26 * SCALE; // m/s the walk cycle covers at normal rate
const SWIM_SPEED = 0.66 * SCALE;

/** Cut one clip out of the take and pin it in place, at the height its kind is played at. */
function makeClip(take, name, { from, to, kind, loop }) {
  // (Frame `to` is already the next clip's: it must stay out, or it flashes by once each time round. Half a
  // frame short, so that rounding can't let it in.)
  const clip = THREE.AnimationUtils.subclip(take, name, loop ? from - 0.5 : from - 1, to - 0.5, FPS);
  const track = clip.tracks.find((t) => t.name === ROOT);
  if (track) {
    const v = track.values;
    const n = track.times.length;
    const zs = Array.from({ length: n }, (_, i) => v[i * 3 + 2]);
    const z0 = zs[0];
    const z1 = zs[n - 1];
    const median = [...zs].sort((a, b) => a - b)[n >> 1];
    for (let i = 0; i < n; i++) {
      let z = zs[i];
      if (kind === 'air') z += STAND_Z - median;
      else if (kind === 'water') z += FLOAT_Z - median;
      // The landing: in the air the pelvis is held at standing height (the physics carries the
      // descent), and from touchdown on it keeps its real dip and rise as the legs take the weight.
      else if (kind === 'land') z = Math.max(z, STAND_Z);
      else if (kind !== 'ground') {
        // One-shots: take out the climb or drop (the physics does that), keep the rest of the motion.
        const base = kind === 'dive' ? FLOAT_Z : STAND_Z;
        z += base - (z0 + ((z1 - z0) * i) / Math.max(1, n - 1));
      }
      v[i * 3] = REST_X;
      v[i * 3 + 1] = REST_Y;
      v[i * 3 + 2] = z;
    }
  }
  return clip;
}

/* ---------- Glow-in-the-dark wing feathers ---------- */
// The bird's own wing and tail feathers glow a soft mint green: an unbroken band along the back
// edge of each wing and the tail, breaking up into flecks that grow sparser toward the front. Faint by day, brighter at
// night. The glow is drawn on the wing's real feathers (cut out by its own texture), so it keeps
// their shapes and moves with them.
const WING_GLOW = new THREE.Color('#5dffd0');
const glowStrength = { value: 0 };
// The eyes glow in the dark (none by day) the feathers' glow colour, bright enough at night to bloom.
const EYE_GLOW = 1.5; // (user: half; was 3)
let eyeMats = [];

/** Per vertex of a wing (or the tail): 1 at its back edge … 0 at its front edge. */
function backEdgeWeights(geometry) {
  const BINS = 24;
  const pos = geometry.attributes.position;
  // The wings lie spread along x; the bird faces +z. Find the front and back edge (z) along the span.
  let span = 1e-6;
  for (let i = 0; i < pos.count; i++) span = Math.max(span, Math.abs(pos.getX(i)));
  const lo = new Array(BINS).fill(Infinity);
  const hi = new Array(BINS).fill(-Infinity);
  const bin = (x) => Math.min(BINS - 1, Math.floor((Math.abs(x) / span) * BINS));
  for (let i = 0; i < pos.count; i++) {
    const k = bin(pos.getX(i));
    lo[k] = Math.min(lo[k], pos.getZ(i));
    hi[k] = Math.max(hi[k], pos.getZ(i));
  }
  const w = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const k = bin(pos.getX(i));
    w[i] = hi[k] > lo[k] ? (hi[k] - pos.getZ(i)) / (hi[k] - lo[k]) : 0;
  }
  return w;
}

/** Per vertex of the tail: 1 at the tips of its fanned feathers … 0 at its root (where it meets the body). */
function tailTipWeights(geometry) {
  const pos = geometry.attributes.position;
  let rootZ = -Infinity;
  for (let i = 0; i < pos.count; i++) rootZ = Math.max(rootZ, pos.getZ(i));
  const reach = (i) => Math.hypot(pos.getX(i), pos.getZ(i) - rootZ);
  let max = 1e-6;
  for (let i = 0; i < pos.count; i++) max = Math.max(max, reach(i));
  // The outer feathers are shorter: scaled so their tips reach the solid band too.
  return Float32Array.from({ length: pos.count }, (_, i) => Math.min(1, reach(i) / (0.78 * max)));
}

function setupWingGlow(scene) {
  let material = null;
  scene.traverse((o) => {
    if (!o.isMesh || !/Wings/.test(o.material.name)) return;
    material = o.material;
    // The tail shares the wing material and gets the same treatment: glowing along the tips of
    // its feathers, flecks toward its root. It fans out, so it is measured out from its root.
    const isWing = /Wings_mesh/.test(o.name) || o.geometry.attributes.position.count > 500;
    const w = isWing ? backEdgeWeights(o.geometry) : tailTipWeights(o.geometry);
    o.geometry.setAttribute('aGlow', new THREE.BufferAttribute(w, 1));
  });
  if (!material) return;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWingGlow = glowStrength;
    shader.uniforms.uWingGlowColor = { value: WING_GLOW };
    shader.vertexShader = 'attribute float aGlow;\nvarying float vGlow;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n  vGlow = aGlow;',
    );
    shader.fragmentShader = 'uniform float uWingGlow;\nuniform vec3 uWingGlowColor;\nvarying float vGlow;\n' + shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      {
        // Solid along the back edge…
        float band = smoothstep(0.80, 0.90, vGlow);
        // …then flecks, one per little patch of feather, fewer toward the front.
        vec2 cell = floor(vMapUv * vec2(70.0, 140.0));
        float r = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
        float chance = pow(smoothstep(0.25, 0.85, vGlow), 2.5) * 0.55;
        float fleck = step(r, chance);
        totalEmissiveRadiance += uWingGlowColor * uWingGlow * max(band, fleck);
      }`,
    );
  };
  material.customProgramCacheKey = () => 'wing-glow';
  material.needsUpdate = true;
}

/** In the air the body lies along the flight path, nose raised by the wings' angle of attack. When
 * barely moving (hovering on beating wings) it stays level instead. Positive = nose down. */
function flightPitch(state, speed) {
  const airspeed = Math.hypot(speed, state.vUp);
  // Under water the body lies along the way it's going, never steeper than 45°: level swimming
  // along, nose down diving (the dive key), nose up rising back to the surface.
  if (state.under) return clamp(-Math.atan2(state.vUp, Math.max(speed, 1e-3)) * THREE.MathUtils.smoothstep(airspeed, 0.3, 1.5), -0.785, 0.785);
  const path = -Math.atan2(state.vUp, Math.max(speed, 1e-3)) - (state.aoa || 0);
  // Tucking into a dive tips the nose over even while still slow (the moon's weak pull is slow to
  // build speed): then it points down at least as steeply as the dive will go (45°).
  const dm = state.diveMix || 0;
  const w = Math.max(THREE.MathUtils.smoothstep(airspeed, 4, 10), dm);
  return clamp(Math.max(path * w, 0.785 * dm), -0.9, 1.45);
}

/** The dive's wings: from the glide's spread wings (time 0) to folded against the body as when
 * standing (time 1), the rest of the body held in the glide. Scrubbed by how far into the dive. */
const WING_BONE = /_(Clav|Humerus|Ulna|Aula|PF\d|Pollex|SF\d)_bone\./;
function makeTuck(take) {
  const glide = makeClip(take, 'glide', CLIPS.glide);
  const idle = makeClip(take, 'idle', CLIPS.idle);
  const tracks = glide.tracks.map((tr) => {
    const n = tr.getValueSize();
    const a = Array.from(tr.values.slice(0, n));
    const src = WING_BONE.test(tr.name) && idle.tracks.find((s) => s.name === tr.name);
    const b = src ? Array.from(src.values.slice(0, n)) : a;
    return new tr.constructor(tr.name, [0, 1], [...a, ...b]);
  });
  return new THREE.AnimationClip('tuck', 1, tracks);
}
/** Swimming under water: the artist's dive, its underwater stroke (two kicks, frames 1753–1781,
 * which loop cleanly), turned level: the pelvis and lower spine held as when afloat (the dive has
 * them pitched ~100° head down), everything else (wings, neck, kicking legs) as the dive has it. */
const LEVEL_BONE = /^cormorant_(Pelvis|Spine1)_bone\.quaternion$/;
function makeUnderSwim(take) {
  const dive = makeClip(take, 'underSwim', { from: 1753, to: 1781, kind: 'water' });
  const swim = makeClip(take, 'swim', CLIPS.swim);
  dive.tracks = dive.tracks.map((tr) => {
    // The plunge's travel (the body going down) is the physics' to do: held in place, or the bird
    // would sink and jump back up every loop.
    if (tr.name === ROOT) return new tr.constructor(tr.name, [0, dive.duration], [REST_X, REST_Y, FLOAT_Z, REST_X, REST_Y, FLOAT_Z]);
    const level = LEVEL_BONE.test(tr.name) && swim.tracks.find((s) => s.name === tr.name);
    if (!level) return tr;
    const q = Array.from(level.values.slice(6 * 4, 7 * 4)); // (afloat, frame 1251)
    return new tr.constructor(tr.name, [0, dive.duration], [...q, ...q]);
  });
  return dive;
}

/* ---------- Component ---------- */
/** Create the refs object the Character and animateCharacter() share. */
export function useCharacterRefs() {
  const names = ['root', 'body', 'bird', 'flameL', 'flameR', 'liftL', 'liftR', 'wolf', 'wolfBody'];
  const refs = {};
  // eslint-disable-next-line react-hooks/rules-of-hooks -- fixed list, same order every render
  for (const n of names) refs[n] = useRef();
  return refs;
}

function Model({ refs }) {
  const { scene, animations } = useGLTF(MODEL_URL);
  useEffect(() => {
    scene.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false; // the skinned pose reaches well outside the rest pose's bounds
      // The file leaves this out, which means solid metal: with nothing to reflect, its feathers went black.
      for (const m of [].concat(o.material)) m.metalness = 0;
      if (/Wings/.test(o.material.name)) {
        o.material.alphaTest = 0.5; // feather tips are cut out of the texture
        o.material.side = THREE.DoubleSide;
      }
    });
    const mixer = new THREE.AnimationMixer(scene);
    const actions = {};
    for (const [name, def] of Object.entries(CLIPS)) {
      const a = mixer.clipAction(makeClip(animations[0], name, def));
      a.setLoop(def.pingPong ? THREE.LoopPingPong : def.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      a.clampWhenFinished = true;
      actions[name] = a;
    }
    actions.tuck = mixer.clipAction(makeTuck(animations[0]));
    actions.tuck.setLoop(THREE.LoopOnce, 1);
    actions.tuck.clampWhenFinished = true;
    actions.underSwim = mixer.clipAction(makeUnderSwim(animations[0]));
    actions.underSwim.setLoop(THREE.LoopRepeat, Infinity);
    actions.idle.play();
    setupWingGlow(scene);
    eyeMats = [];
    scene.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of [].concat(o.material)) if (/Eye/.test(m.name) && !eyeMats.includes(m)) {
        m.emissive = WING_GLOW.clone();
        m.emissiveIntensity = 0;
        eyeMats.push(m);
      }
    });
    refs.bird.current = { mixer, actions, current: 'idle', wingL: scene.getObjectByName('cormorant_l_Clav_bone') };
    return () => {
      mixer.stopAllAction();
      refs.bird.current = null;
    };
  }, [scene, animations, refs.bird]);
  return <primitive object={scene} />;
}

export function Character({ refs }) {
  // (The wolf loaded only once first chosen: not in the download before the game starts.)
  const [wolf, setWolf] = useState(PLAYER.kind === 'wolf');
  useEffect(() => {
    const on = (e) => { if (e.detail === 'wolf') setWolf(true); };
    window.addEventListener('player-kind', on);
    return () => window.removeEventListener('player-kind', on);
  }, []);
  return (
    <group ref={refs.root}>
      <group ref={refs.body} scale={SCALE}>
        <Suspense fallback={null}>
          <Model refs={refs} />
          <LoadedMark name="bird" />
        </Suspense>
      </group>
      <group ref={refs.wolfBody} scale={WOLF_SCALE} visible={false}>
        {wolf && (
          <Suspense fallback={null}>
            <WolfModel refs={refs} />
          </Suspense>
        )}
      </group>
      {/* A bird has no thrusters: the player still toggles these, so they exist, empty. */}
      <group ref={refs.flameL} visible={false} />
      <group ref={refs.flameR} visible={false} />
      <group ref={refs.liftL} visible={false} />
      <group ref={refs.liftR} visible={false} />
    </group>
  );
}

useGLTF.preload(MODEL_URL);

/* ---------- Animation ---------- */
const mem = {
  wasGround: true, wasUnder: false, air: 0, still: 0,
  shot: null, approachP: 0, landFlown: false, landSeek: null, turn: 0, roll: 0, pitch: 0, spin: false,
  fwd: new THREE.Vector3(), hasFwd: false,
};
const tmp = { v: new THREE.Vector3(), q: new THREE.Quaternion() };
const clamp = THREE.MathUtils.clamp;
const LAND_TOUCH = (1227 - CLIPS.landing.from) / FPS; // s into the landing: the feet touch down
const LAND_KEEP_SPEED = 6; // m/s along the ground: faster than this, the landing gives way to the walk
const SHOT_RATE = { takeoff: 1.5, landing: 1, dive: 1.3, emerge: 1.1, idle2: 1, dip: 1 };

function play(b, name, rate, fade) {
  const a = b.actions[name];
  a.setEffectiveTimeScale(rate);
  if (b.current === name) return;
  const prev = b.actions[b.current];
  a.reset().play();
  prev.crossFadeTo(a, fade, false);
  b.current = name;
}

/**
 * Pick and blend the bird's animation for this frame.
 * state: { grounded, floating (on the water), under (below the surface), speed (along the ground),
 *          vUp (up the local vertical), lifting (Space held in the air: flapping), rising, limp }
 */
export function animateCharacter(refs, state, dt) {
  if (!(dt > 0)) return;
  // How fast the facing turns (rad/s, + toward the model's +x), from the frame-to-frame change.
  const root = refs.root.current;
  const fwd = tmp.v.set(0, 0, 1).applyQuaternion(root.quaternion);
  let turn = 0;
  if (mem.hasFwd) turn = -mem.fwd.clone().applyQuaternion(tmp.q.copy(root.quaternion).invert()).x / dt;
  mem.fwd.copy(fwd);
  mem.hasFwd = true;
  mem.turn += (clamp(turn, -6, 6) - mem.turn) * (1 - Math.exp(-8 * dt));

  // Wingtips: glow-in-the-dark, so they only really shine once the light goes.
  glowStrength.value = 0.35 + 1.1 * GLOW.night;
  for (const m of eyeMats) m.emissiveIntensity = EYE_GLOW * THREE.MathUtils.smoothstep(GLOW.night, 0.2, 0.9);

  const b = refs.bird.current;
  if (!b) return; // still loading

  const { grounded, floating, under, speed } = state;
  const limp = state.limp > 0;
  const onLand = grounded && !floating && !under;

  // One-shots, started by what just happened.
  // Coming in to land (see Player): the landing, held at the point its height calls for.
  const struggling = !!state.struggling;
  const approaching = !grounded && state.approach != null && !limp && !struggling;
  if (approaching) mem.shot = null;
  if (!limp && !struggling) {
    if (grounded && !mem.wasGround && onLand) {
      // Touchdown: after an approach the landing carries on from the feet touching; a landing
      // that came too suddenly for one (a hop, a step off a ledge) starts just before that.
      if (b.current === 'landing' || (mem.air > 0.6 && speed < LAND_KEEP_SPEED)) {
        mem.landFlown = b.current === 'landing';
        mem.shot = 'landing';
        mem.landSeek = LAND_TOUCH - (b.current === 'landing' ? 0.05 : 0.15);
      }
    }
    if (!grounded && mem.wasGround && state.rising && !under) mem.shot = 'takeoff';
    // (Going under and coming up: no plunge or emerge one-shots; they swing the body through ~90°.)
  }
  mem.air = grounded ? 0 : mem.air + dt;
  mem.wasGround = grounded;
  mem.wasUnder = under;
  const turning = Math.abs(mem.turn) > 0.7;
  const side = mem.turn > 0 ? 'Right' : 'Left'; // the "right" clips lean and travel toward +x

  // What the bird would be doing on its own.
  let want;
  let rate = 1;
  let fade = 0.25;
  const restless = speed < 0.3 && (onLand || floating) && !limp;
  mem.still = restless ? mem.still + dt : 0;
  if (struggling) {
    // Caught: beating its wings wildly, the rhythm ragged.
    want = 'flap';
    // (A full beat, ragged: faster than this the short clip's wings hardly moved, and looked held out in a glide: user.)
    rate = 1.3 + Math.sin(performance.now() * 0.004) * 0.35 + Math.sin(performance.now() * 0.011) * 0.25;
    fade = 0.1;
  } else if (limp) {
    want = 'glide';
    rate = 0.12;
  } else if (under) {
    // Under water: the dive's stroke, level, the feet kicking while swimming (WASD or the dive key); let go
    // and it holds still as it rises.
    want = 'underSwim';
    rate = state.kicking ? clamp((0.25 * Math.hypot(speed, state.vUp)) / SWIM_SPEED, 0.6, 1.6) : 0; // (user: slower kicks; was up to 3.5x)
    fade = 0.3;
  } else if (floating) {
    if (speed > 0.4) {
      want = turning ? `swim${side}` : 'swim';
      rate = clamp(speed / SWIM_SPEED, 0.6, 2.6);
    } else {
      want = 'float';
      if (mem.still > 12 && !mem.shot) { mem.shot = 'dip'; mem.still = 0; }
    }
  } else if (grounded) {
    if (speed < 0.3) {
      // Turning on the spot shuffles round (with some slack so it doesn't flicker on and off).
      mem.spin = Math.abs(mem.turn) > (mem.spin ? 0.8 : 1.2);
      want = mem.spin ? `turn${side}` : 'idle';
      if (mem.still > 15 && !mem.shot) { mem.shot = 'idle2'; mem.still = 0; }
    } else {
      // Moving on the ground it always walks, even round a bend (a slight lean shows the turn);
      // the turn clips are on-the-spot shuffles and flicker in and out if used mid-stride.
      mem.spin = false;
      want = 'walk';
      rate = clamp(speed / WALK_SPEED, 0.6, 3.6);
    }
  } else if (state.lifting) {
    // Space held: beating the wings (banking with them when turning).
    want = turning ? `fly${side}` : 'flap';
    rate = 1.1;
    fade = 0.3;
  } else if ((state.diveMix || 0) > 0.02) {
    // Nosing over into a dive: the spread wings fold against the body as the dive deepens.
    want = 'tuck';
    rate = 0;
    fade = 0.3;
  } else {
    // Otherwise gliding, WASD or not: the turns show as a bank.
    want = 'glide';
    fade = 0.45;
  }

  // A one-shot runs to its end unless the situation it belongs to is over.
  if (mem.shot) {
    const a = b.actions[mem.shot];
    const still = {
      takeoff: !grounded && state.vUp > -2,
      // (After a flown approach it plays through while the bird slides to a stop: the glide
      // brings it in at 10–20 m/s, and the walk at that speed is a blur of legs.)
      landing: onLand && (mem.landFlown || speed < LAND_KEEP_SPEED),
      dive: under,
      emerge: floating,
      idle2: onLand && speed < 0.3,
      dip: floating && speed < 0.4,
    }[mem.shot];
    const finished = b.current === mem.shot && a.time >= a.getClip().duration - 0.04;
    if (still && !finished) {
      want = mem.shot;
      rate = SHOT_RATE[mem.shot];
      fade = 0.2;
    } else {
      mem.shot = null;
    }
  }

  if (approaching) {
    // Never back up the flare (the window shifts as the sink rate changes).
    mem.approachP = b.current === 'landing' ? Math.max(mem.approachP, state.approach) : state.approach;
    want = 'landing';
    rate = 0;
    fade = 0.2;
  }

  play(b, want, rate, fade);
  if (want === 'tuck') {
    const dm = state.diveMix;
    b.actions.tuck.time = dm * dm * (3 - 2 * dm); // eased like the dive itself
  }
  if (approaching) b.actions.landing.time = mem.approachP * LAND_TOUCH;
  else if (mem.landSeek != null) {
    if (b.current === 'landing') b.actions.landing.time = Math.max(b.actions.landing.time, mem.landSeek);
    mem.landSeek = null;
  }
  b.mixer.update(dt);
  // In the jaws: the wing on the head's side folded away inside them, the other beating out of the mouth (user).
  if (b.wingL) b.wingL.scale.setScalar(state.inJaws ? 0.001 : 1);

  const k = 1 - Math.exp(-6 * dt);
  // Bank into turns (hard in the air, a little on the ground or water) and pitch with the climb.
  const g = 9;
  const bank = -Math.atan((speed * mem.turn) / g);
  const rollGoal = limp ? 0 : grounded ? clamp(bank * 0.25, -0.15, 0.15) : clamp(bank, -0.8, 0.8);
  // In a dive the body follows the flight path all the way, nose down toward the ground.
  const pitchGoal = grounded || limp ? 0
    : state.landing === 'dive' ? Math.PI / 2 // landing on the island: nose straight at it...
    : state.landing === 'flare' ? 0 // ...then level with it for the touchdown
    : state.inSpace ? 1.45 // out of the air: head down toward the planet, whichever way it's coasting
    : flightPitch(state, speed);
  mem.roll += (rollGoal - mem.roll) * k;
  // In the air the nose swings round smoothly, so a pull-out reads as one sweeping arc.
  mem.pitch += (pitchGoal - mem.pitch) * (grounded ? k : 1 - Math.exp(-4 * dt));
  const body = refs.body.current;
  body.rotation.set(mem.pitch, 0, mem.roll);
}
