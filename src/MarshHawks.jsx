// Two hawks over the marsh world (user 2026-12-25): the same eagle as the first world's hunter, twice
// the bird's size (that one is six times it), in the eagle's own colours as bought: the pack's original
// textures (Eagle_D, EagleFeathers_D: brown), not the pale ones made for the hunter (_color_v3), and
// none of our painting (no sky-coloured underside, no feather tints, no glowing eyes). Each soars in
// wide circles under the clouds, the circle drifting slowly about the planet, gliding mostly and
// beating its wings now and then; and now and then (one at a time) stoops at the bird when it's up in
// the air nearby, on its own path: steering for where the bird will be, turning no faster than it can.
// It can't carry the bird (user): its talons meeting it knock it out of the air, to fall upside down,
// flapping, for TUMBLE s (Player.jsx s.tumble). Then it climbs back to its circle.
import { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { PLANET, SEA, rng, WORLDS, WORLD_C } from './world.js';
import { inView } from './quality.js';
import { skippable } from './Still.jsx';
import { THREAT } from './threats.js';
import { emitImpact } from './Feathers.jsx';

const MODEL_URL = `${import.meta.env.BASE_URL}models/eagle.glb`;
const TEX_URLS = ['eagle_body_orig.jpg', 'eagle_feathers_orig.png'].map((f) => `${import.meta.env.BASE_URL}models/${f}`);
const SCALE = 2.6; // (the eagle is life size: ×7.8 was six times the bird, so ×2.6 twice it)
const ALT = [18, 26]; // m over the sea: under the marsh's low clouds
const SPEED = 11; // m/s
const RADIUS = [22, 34]; // m: their circles
const DRIFT = 0.012; // rad/s: how fast a circle's middle wanders over the planet
const FLAP_EVERY = [6, 14], FLAP_FOR = [1.5, 3]; // s between bouts of wingbeats; s a bout lasts
// Its stoop at the bird.
const HUNT_RANGE = 70; // m: how near the bird must be (and at least BIRD_UP in the air)
const BIRD_UP = 3; // m over the ground or water
const STOOP_SPEED = 21, STOOP_TURN = 1.8; // m/s; rad/s at most
const BACK_SPEED = 13, BACK_TURN = 1.4;
const CHASE_MAX = 9; // s before it gives up
const TALONS = 0.6; // m below its middle: what meets the bird
const HIT = 1.3; // m between its talons and the bird's middle: a strike
const TUMBLE = 4; // s the bird falls (user)
const REST = [18, 32]; // s after a stoop before the next (either hawk)
const BIRD_MID = 0.57; // m over the bird's feet (Player.jsx BIRD_CORE)
const HUNT = { by: null, rest: 8 }; // (one at a time)

function clipNamed(animations, name) {
  const c = animations.find((a) => a.name === name).clone();
  let t0 = Infinity;
  for (const tr of c.tracks) t0 = Math.min(t0, tr.times[0]);
  for (const tr of c.tracks) tr.shift(-t0);
  c.resetDuration();
  return c;
}

function OneHawk({ seed }) {
  const { scene, animations } = useGLTF(MODEL_URL);
  const [bodyTex, featherTex] = useLoader(THREE.TextureLoader, TEX_URLS);
  const group = useRef();
  const h = useMemo(() => {
    for (const t of [bodyTex, featherTex]) { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; } // (as the model's own were)
    const r = rng(seed);
    const model = skippable(cloneSkinned(scene));
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false;
      o.material = o.material.clone();
      if (o.material.name === 'M_Eagle') o.material.map = bodyTex;
      if (/Feathers/.test(o.material.name)) o.material.map = featherTex;
      o.material.metalness = 0; // (the file leaves this out, which means solid metal: black with nothing to reflect)
      if (/Feathers/.test(o.material.name)) { o.material.alphaTest = 0.5; o.material.side = THREE.DoubleSide; } // (the feather sheets' cut-out edges)
    });
    const mixer = new THREE.AnimationMixer(model);
    const glide = mixer.clipAction(clipNamed(animations, 'glide')), flap = mixer.clipAction(clipNamed(animations, 'fly'));
    glide.play();
    const centre = new THREE.Vector3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1).normalize();
    const drift = new THREE.Vector3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1).normalize();
    return {
      model, mixer, glide, flap, flapping: false, timer: FLAP_EVERY[0] + r() * (FLAP_EVERY[1] - FLAP_EVERY[0]), r,
      centre, drift, angle: r() * Math.PI * 2, dir: r() < 0.5 ? 1 : -1,
      alt: ALT[0] + r() * (ALT[1] - ALT[0]), radius: RADIUS[0] + r() * (RADIUS[1] - RADIUS[0]),
      e1: new THREE.Vector3(), e2: new THREE.Vector3(), pos: new THREE.Vector3(), prev: new THREE.Vector3(), up: new THREE.Vector3(),
      x: new THREE.Vector3(), y: new THREE.Vector3(), f: new THREE.Vector3(), m: new THREE.Matrix4(), q: new THREE.Quaternion(), q2: new THREE.Quaternion(), z: new THREE.Vector3(0, 0, 1),
      mode: 'soar', mid: new THREE.Vector3(), bUp: new THREE.Vector3(), circ: new THREE.Vector3(), off: new THREE.Vector3(), vel: new THREE.Vector3(), want: new THREE.Vector3(), aim: new THREE.Vector3(), t: 0, bank: 0, struck: 0,
    };
  }, [scene, animations, seed, bodyTex, featherTex]);
  useEffect(() => {
    if (!new URLSearchParams(location.search).has('debug')) return;
    (window.marshHawks ??= []).push(h); // (for tests)
    window.marshHunt = HUNT;
    return () => window.marshHawks.splice(window.marshHawks.indexOf(h), 1);
  }, [h]);

  useFrame(({ camera }, delta) => {
    const dt = Math.min(delta, 0.1), g = group.current;
    if (!g) return;
    // The circle's middle wanders (turning about an axis that itself turns slowly).
    h.drift.applyAxisAngle(h.centre, 0.05 * dt).addScaledVector(h.centre, -h.drift.dot(h.centre)).normalize();
    h.centre.applyAxisAngle(h.drift, DRIFT * dt).normalize();
    h.e1.set(0, 1, 0).cross(h.centre);
    if (h.e1.lengthSq() < 1e-6) h.e1.set(1, 0, 0).cross(h.centre);
    h.e1.normalize();
    h.e2.crossVectors(h.centre, h.e1);
    h.angle += (h.dir * SPEED * dt) / h.radius;
    // Rising and sinking a little as it goes round (soaring in the rising air, gliding down).
    const alt = h.alt + 2.5 * Math.sin(h.angle * 0.5);
    h.circ.copy(h.centre).multiplyScalar(PLANET.radius + SEA + alt).addScaledVector(h.e1, Math.cos(h.angle) * h.radius).addScaledVector(h.e2, Math.sin(h.angle) * h.radius);
    h.circ.setLength(PLANET.radius + SEA + alt);
    h.prev.copy(h.pos);
    const first = h.prev.lengthSq() === 0;
    const P = THREAT.player;
    if (h.mode === 'soar') {
      // On its circle (easing onto it after a stoop).
      h.off.multiplyScalar(Math.exp(-1.5 * dt));
      h.pos.copy(h.circ).add(h.off);
      if (!first) h.vel.subVectors(h.pos, h.prev).divideScalar(dt);
      if (!HUNT.by) HUNT.rest -= dt / 2; // (two hawks: the time counted once)
      if (!HUNT.by && HUNT.rest <= 0 && prey(P) && P.pos.distanceTo(h.pos) < HUNT_RANGE) { HUNT.by = h; h.mode = 'stoop'; h.t = 0; }
    } else {
      // Flying free: steering its velocity toward where it wants to go, no faster a turn than it can.
      h.t += dt;
      let speed = BACK_SPEED, turn = BACK_TURN;
      if (h.mode === 'stoop') {
        if (!prey(P) || h.t > CHASE_MAX) leave(h);
        else {
          // For where the bird will be when it gets there, its talons at the bird's middle.
          const up = h.bUp.copy(P.pos).normalize();
          const mid = h.mid.copy(P.pos).addScaledVector(up, BIRD_MID);
          const lead = Math.min(1.5, mid.distanceTo(h.pos) / STOOP_SPEED);
          h.want.copy(mid).addScaledVector(P.vel, lead).addScaledVector(up, TALONS);
          speed = STOOP_SPEED; turn = STOOP_TURN;
          // The strike: its talons meeting the bird.
          if (h.aim.copy(h.pos).addScaledVector(h.up, -TALONS).distanceTo(mid) < HIT) {
            const closing = h.aim.copy(h.vel).sub(P.vel).length();
            emitImpact(closing, mid, h.aim.copy(h.vel).normalize().negate(), h.vel, { light: 4, full: 26 });
            P.vel.multiplyScalar(0.3).addScaledVector(h.vel, 0.45).addScaledVector(up, -2);
            P.tumble = TUMBLE;
            P.diveMix = 0;
            h.struck++;
            leave(h);
          }
        }
      }
      if (h.mode === 'back') {
        h.want.copy(h.circ);
        if (h.pos.distanceTo(h.circ) < 4) { h.mode = 'soar'; h.off.subVectors(h.pos, h.circ); }
      }
      if (h.mode !== 'soar') {
        h.aim.subVectors(h.want, h.pos).normalize();
        const sp = h.vel.length() || speed;
        h.f.copy(h.vel).divideScalar(sp);
        const ang = h.f.angleTo(h.aim);
        if (ang > 1e-4) h.f.lerp(h.aim, Math.min(1, (turn * dt) / ang)).normalize();
        h.vel.copy(h.f).multiplyScalar(THREE.MathUtils.lerp(sp, speed, 1 - Math.exp(-1.5 * dt)));
        h.pos.addScaledVector(h.vel, dt);
        // Never into the ground or the water.
        const d = h.aim.copy(h.pos).normalize(), floor = PLANET.radius + Math.max(SEA, WORLD_C.height(d)) + 1.5;
        if (h.pos.length() < floor) { h.pos.setLength(floor); h.vel.addScaledVector(d, -Math.min(0, h.vel.dot(d))); }
      }
    }
    if (first) return;
    // Facing along its path, upright to the planet, banked into the turn.
    h.up.copy(h.pos).normalize();
    h.f.copy(h.pos).sub(h.prev);
    if (h.f.lengthSq() < 1e-8) return;
    h.f.normalize();
    h.x.crossVectors(h.up, h.f).normalize();
    h.y.crossVectors(h.f, h.x);
    h.m.makeBasis(h.x, h.y, h.f);
    // (On its circle: as steep as the turn needs; flying free: leaning into its sideways pull.)
    const bankGoal = h.mode === 'soar' ? -h.dir * Math.atan((SPEED * SPEED) / (h.radius * 9.8)) : THREE.MathUtils.clamp(Math.atan((h.want.copy(h.vel).sub(h.vel0 ?? h.vel).divideScalar(dt).dot(h.x)) / 9.8), -1, 1);
    h.vel0 = (h.vel0 ?? new THREE.Vector3()).copy(h.vel);
    h.bank += (bankGoal - h.bank) * (1 - Math.exp(-4 * dt));
    h.q.setFromRotationMatrix(h.m).multiply(h.q2.setFromAxisAngle(h.z, h.bank));
    g.position.copy(h.pos);
    g.quaternion.copy(h.q);
    // Now and then a bout of wingbeats.
    h.timer -= dt;
    if (h.timer <= 0) {
      h.flapping = !h.flapping;
      const [a, b] = h.flapping ? FLAP_FOR : FLAP_EVERY;
      h.timer = a + h.r() * (b - a);
      const [from, to] = h.flapping ? [h.glide, h.flap] : [h.flap, h.glide];
      to.reset().play();
      from.crossFadeTo(to, 0.5, false);
    }
    // (Out of sight: not animated, nor placed or drawn (2026-12-26, speed).)
    const seen = inView(camera, WORLD_C, h.pos, 12);
    g.visible = seen;
    h.model.userData.skip = !seen;
    if (seen) h.mixer.update(dt);
  });

  return (
    <group ref={group}>
      <group scale={SCALE}>
        <primitive object={h.model} />
      </group>
    </group>
  );
}

/** The bird, up in the marsh's air, to be struck: not the wolf, not caught, crashed, tumbling already or under water. */
function prey(P) {
  if (!P || WORLDS.bird !== WORLD_C || P.wolf || P.caught || P.broken || P.tumble > 0 || P.under || P.ground) return false;
  const d = P.pos.clone().normalize();
  return P.pos.length() - PLANET.radius - Math.max(SEA, WORLD_C.height(d)) > BIRD_UP;
}
function leave(h) {
  h.mode = 'back';
  if (HUNT.by === h) { HUNT.by = null; HUNT.rest = REST[0] + h.r() * (REST[1] - REST[0]); }
}

export default function MarshHawks() {
  useEffect(() => () => { HUNT.by = null; HUNT.rest = 8; }, []); // (taken down with the marsh)
  return (
    <Suspense fallback={null}>
      <OneHawk seed={3131} />
      <OneHawk seed={4141} />
    </Suspense>
  );
}
