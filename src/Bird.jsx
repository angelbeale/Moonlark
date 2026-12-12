// The player as a cormorant: a rigged, skinned model with motion-captured style animations
// (walk, takeoff, flapping, gliding, banking, landing, swimming, diving, idles), all baked into one
// long take in the source file and cut into clips here. The clips play in place (the game's physics
// moves the bird), crossfade into one another, and are chosen from what the bird is doing:
// walking, taking off, flapping or gliding, banking into turns,
// landing, floating and paddling, diving and surfacing.
// Same interface as the old Character: <Character refs/>, useCharacterRefs(), animateCharacter().
import { Suspense, useEffect, useRef } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { GLOW } from './glow.js';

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
  landing: { from: 1216, to: 1243, kind: 'land' }, // the last moments: flare, feet down, wings folding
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
function makeClip(take, name, { from, to, kind }) {
  const clip = THREE.AnimationUtils.subclip(take, name, from - 1, to, FPS);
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

/* ---------- Glow-in-the-dark wingtips ---------- */
// The last row of each wing, the feather ends along its edge from the tip in to the body, glows a
// soft mint green: faint by day, gently lit at night. Each rides its feather bone, so it beats and folds
// with the wing. Two crossed cards per feather, so it reads from any angle.
const TIP_BONES = ['PF1', 'PF2', 'Pollex', 'Aula', 'SF3', 'SF2', 'SF1'];
const TIP_GLOW = new THREE.Color('#5dffd0');
/**
 * The glow along one feather: a solid band at its tip (together, the tips make one unbroken
 * glowing row along the back edge of the wing), breaking up into specks that thin out toward
 * the feather's base. The canvas top is the tip.
 */
function glowTexture() {
  const W = 64;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  // The band: full width at the very tip, rounded, with a slightly ragged inner edge.
  const band = H * 0.24;
  g.beginPath();
  g.moveTo(0, 6);
  g.quadraticCurveTo(W / 2, -4, W, 6);
  g.lineTo(W, band);
  for (let x = W; x >= 0; x -= 8) g.lineTo(x, band + Math.sin(x * 0.9) * 6 + (x % 16 ? 5 : -3));
  g.closePath();
  g.fill();
  // Specks: dense just below the band, fewer and fewer toward the base.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 260; i++) {
    const y = band + rnd() * (H - band);
    const t = (y - band) / (H - band); // 0 by the band … 1 at the base
    if (rnd() > (1 - t) * (1 - t)) continue;
    const r = 1.8 + rnd() * 2.6 * (1 - t);
    g.beginPath();
    g.ellipse(4 + rnd() * (W - 8), y, r, r * 1.8, 0, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const glowMap = glowTexture();
const tipMaterial = new THREE.MeshStandardMaterial({
  map: glowMap,
  color: '#e6fff6',
  emissive: TIP_GLOW,
  emissiveMap: null,
  alphaTest: 0.5,
  side: THREE.DoubleSide,
  roughness: 0.6,
});
function tipFeather(nub) {
  const dir = nub.position.clone();
  // Most of the feather's length: the solid tip reaches just past the wing's own feather, and the
  // specks run back along it toward the body.
  const full = dir.length();
  const from = full * 0.12;
  const len = full * 1.3 - from;
  const card = new THREE.PlaneGeometry(len * 0.34, len); // wide enough that neighbouring tips overlap
  card.rotateZ(-Math.PI / 2).translate(from + len / 2, 0, 0); // along +x, at the bone's far end
  const cross = card.clone().rotateX(Math.PI / 2);
  const g = new THREE.Group();
  g.add(new THREE.Mesh(card, tipMaterial), new THREE.Mesh(cross, tipMaterial));
  g.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.normalize());
  g.traverse((o) => {
    o.frustumCulled = false;
    o.raycast = () => null;
  });
  return g;
}
function addWingtips(scene) {
  const added = [];
  for (const side of ['l', 'r']) {
    for (const b of TIP_BONES) {
      const bone = scene.getObjectByName(`cormorant_${side}_${b}_bone`);
      const nub = scene.getObjectByName(`cormorant_${side}_${b}-nub_bone`);
      if (!bone || !nub) continue;
      const f = tipFeather(nub);
      bone.add(f);
      added.push(f);
    }
  }
  return () => added.forEach((f) => f.removeFromParent());
}

/* ---------- Component ---------- */
/** Create the refs object the Character and animateCharacter() share. */
export function useCharacterRefs() {
  const names = ['root', 'body', 'bird', 'flameL', 'flameR', 'liftL', 'liftR'];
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
    actions.idle.play();
    const removeTips = addWingtips(scene);
    refs.bird.current = { mixer, actions, current: 'idle' };
    return () => {
      mixer.stopAllAction();
      removeTips();
      refs.bird.current = null;
    };
  }, [scene, animations, refs.bird]);
  return <primitive object={scene} />;
}

export function Character({ refs }) {
  return (
    <group ref={refs.root}>
      <group ref={refs.body} scale={SCALE}>
        <Suspense fallback={null}>
          <Model refs={refs} />
        </Suspense>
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
  shot: null, turn: 0, roll: 0, pitch: 0, spin: false,
  fwd: new THREE.Vector3(), hasFwd: false,
};
const tmp = { v: new THREE.Vector3(), q: new THREE.Quaternion() };
const clamp = THREE.MathUtils.clamp;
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
  tipMaterial.emissiveIntensity = 0.45 + 0.9 * GLOW.night;

  const b = refs.bird.current;
  if (!b) return; // still loading

  const { grounded, floating, under, speed } = state;
  const limp = state.limp > 0;
  const onLand = grounded && !floating && !under;

  // One-shots, started by what just happened.
  if (!limp) {
    if (grounded && !mem.wasGround && mem.air > 0.6 && onLand && speed < 4) mem.shot = 'landing';
    if (!grounded && mem.wasGround && state.rising && !under) mem.shot = 'takeoff';
    if (under && !mem.wasUnder) mem.shot = 'dive';
    if (!under && mem.wasUnder && floating) mem.shot = 'emerge';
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
  if (limp) {
    want = 'glide';
    rate = 0.12;
  } else if (under) {
    want = speed > 0.5 ? 'swim' : 'float';
    rate = clamp(speed / SWIM_SPEED, 0.7, 2.2);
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
      landing: onLand && speed < 3.2,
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

  play(b, want, rate, fade);
  b.mixer.update(dt);

  const k = 1 - Math.exp(-6 * dt);
  // Bank into turns (hard in the air, a little on the ground or water) and pitch with the climb.
  const g = 9;
  const bank = -Math.atan((speed * mem.turn) / g);
  const rollGoal = limp ? 0 : grounded ? clamp(bank * 0.25, -0.15, 0.15) : clamp(bank, -0.8, 0.8);
  // In a dive the body follows the flight path all the way, nose down toward the ground.
  const pitchGoal = grounded || limp ? 0
    : state.inSpace ? 1.45 // out of the air: head down toward the planet, whichever way it's coasting
    : state.diving ? clamp(-Math.atan2(state.vUp, Math.max(speed, 0.5)), -0.7, 1.45)
    : clamp(-Math.atan2(state.vUp, Math.max(speed, 4)) * 0.8, -0.7, 0.7);
  mem.roll += (rollGoal - mem.roll) * k;
  mem.pitch += (pitchGoal - mem.pitch) * k;
  const body = refs.body.current;
  body.rotation.set(mem.pitch, 0, mem.roll);
}
