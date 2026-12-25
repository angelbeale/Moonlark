// Two hawks over the marsh world (user 2026-12-25): the same eagle as the first world's hunter, twice
// the bird's size (that one is six times it), in the eagle's own colours as bought: the pack's original
// textures (Eagle_D, EagleFeathers_D: brown), not the pale ones made for the hunter (_color_v3), and
// none of our painting (no sky-coloured underside, no feather tints, no glowing eyes). They don't hunt: each soars
// in wide circles under the clouds, the circle drifting slowly about the planet, gliding mostly and
// beating its wings now and then.
import { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { PLANET, SEA, rng } from './world.js';

const MODEL_URL = `${import.meta.env.BASE_URL}models/eagle.glb`;
const TEX_URLS = ['eagle_body_orig.jpg', 'eagle_feathers_orig.png'].map((f) => `${import.meta.env.BASE_URL}models/${f}`);
const SCALE = 2.6; // (the eagle is life size: ×7.8 was six times the bird, so ×2.6 twice it)
const ALT = [18, 26]; // m over the sea: under the marsh's low clouds
const SPEED = 11; // m/s
const RADIUS = [22, 34]; // m: their circles
const DRIFT = 0.012; // rad/s: how fast a circle's middle wanders over the planet
const FLAP_EVERY = [6, 14], FLAP_FOR = [1.5, 3]; // s between bouts of wingbeats; s a bout lasts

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
    const model = cloneSkinned(scene);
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
    };
  }, [scene, animations, seed, bodyTex, featherTex]);
  useEffect(() => {
    if (!new URLSearchParams(location.search).has('debug')) return;
    (window.marshHawks ??= []).push(h); // (for tests)
    return () => window.marshHawks.splice(window.marshHawks.indexOf(h), 1);
  }, [h]);

  useFrame((_, delta) => {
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
    h.prev.copy(h.pos);
    h.pos.copy(h.centre).multiplyScalar(PLANET.radius + SEA + alt).addScaledVector(h.e1, Math.cos(h.angle) * h.radius).addScaledVector(h.e2, Math.sin(h.angle) * h.radius);
    h.pos.setLength(PLANET.radius + SEA + alt);
    if (h.prev.lengthSq() === 0) return;
    // Facing along its path, upright to the planet, banked into the turn.
    h.up.copy(h.pos).normalize();
    h.f.copy(h.pos).sub(h.prev);
    if (h.f.lengthSq() < 1e-8) return;
    h.f.normalize();
    h.x.crossVectors(h.up, h.f).normalize();
    h.y.crossVectors(h.f, h.x);
    h.m.makeBasis(h.x, h.y, h.f);
    h.q.setFromRotationMatrix(h.m).multiply(h.q2.setFromAxisAngle(h.z, -h.dir * Math.atan((SPEED * SPEED) / (h.radius * 9.8))));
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
    h.mixer.update(dt);
  });

  return (
    <group ref={group}>
      <group scale={SCALE}>
        <primitive object={h.model} />
      </group>
    </group>
  );
}

export default function MarshHawks() {
  return (
    <Suspense fallback={null}>
      <OneHawk seed={3131} />
      <OneHawk seed={4141} />
    </Suspense>
  );
}
