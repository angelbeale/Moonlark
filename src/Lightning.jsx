// Lightning you can see (user: "some actual lightning in the sky sometimes"): a jagged bolt, with a branch
// or two, from the cloud base down to the ground somewhere in the wandering rain (weather.js), drawn
// only while a strike's flash is on (Sky.jsx bolt, boltGlow): the same strikes, the same flickers, no
// flashes of its own (moonlark: never more than three flashes in a second). Placed where the camera
// can see it when it can be, near or far; a thin ribbon facing the camera, brightest along its core.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PLANET, SEA, WORLDS, WORLD_C } from './world.js';
import { RAIN_CENTRE, RAIN_INNER } from './weather.js';
import { CLOUD_FIELD, lowered } from './PuffClouds.jsx';
import { bolt, boltGlow } from './Sky.jsx';
import { THREAT } from './threats.js';

const SEGS = 28; // the main channel's steps
const MAX_PTS = 420; // points in all (channels and branches)
// One bolt at a time (user: two or three at once looked odd); at each later flicker of a strike, now and
// then the next bolt somewhere else (MOVE: the chance; the marsh's storm more often), one right after
// the other, in the strike's own flickers (no more flashes).
const MOVE = 0.45, MOVE_C = 0.75;
const DEBUG = new URLSearchParams(location.search).has('debug');
const FADE_TOP = 0.3; // of its length: it fades in from nothing over this, from the top
const WIDTH = 1.6; // m: the ribbon's half width (its glow; the core is a third of it)
const NEAR = 20, FAR = 380; // m from the camera: where it may strike
const BIRD_CLEAR = 80; // m: never this near the bird, anywhere along it (user: never strike near the bird)

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();

/** Where it strikes: a spot in the rain the camera is facing, if there's one; its path, as point lists. */
function makeBolt(camera) {
  const R = PLANET.radius, w = WORLDS.cam;
  const fwd = camera.getWorldDirection(_a).clone();
  let best = null, bestScore = -Infinity;
  const e1 = new THREE.Vector3().crossVectors(RAIN_CENTRE, Math.abs(RAIN_CENTRE.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
  const e2 = new THREE.Vector3().crossVectors(RAIN_CENTRE, e1);
  // (Out of the underside of a dark storm cloud, never clear sky (user): a low puff of one, where the
  // clouds go fully dark over the rain (PuffClouds.jsx RAIN_CUT).)
  const puffs = (CLOUD_FIELD.puffs ?? []).concat(WORLDS.cam === WORLD_C ? CLOUD_FIELD.gaps ?? [] : []), dark = Math.cos(RAIN_INNER * 0.7);
  const cands = [];
  const marsh = WORLDS.cam === WORLD_C;
  for (const pf of puffs) if (pf.hn <= 0.35 && !pf.column && !(marsh && pf.sparse) && _c.copy(pf.pos).applyQuaternion(CLOUD_FIELD.turn).normalize().dot(RAIN_CENTRE) >= dark) cands.push(pf); // (its lower part, fully dark)
  for (let k = 0; k < 24 && cands.length; k++) {
    const top = lowered(cands[Math.floor(Math.random() * cands.length)].pos.clone().applyQuaternion(CLOUD_FIELD.turn));
    const d = top.clone().normalize();
    const ground = d.clone().multiplyScalar(R + Math.max(SEA, w.height(d)));
    const mid = _b.copy(ground).add(top).multiplyScalar(0.5).sub(camera.position);
    const dist = mid.length();
    if (dist < NEAR || dist > FAR) continue;
    const bird = THREAT.player?.pos;
    if (bird) {
      // (The bird's distance from the bolt's line, cloud to ground, branches' spread allowed for in BIRD_CLEAR.)
      const along = _c.subVectors(top, ground), t = THREE.MathUtils.clamp(_d.subVectors(bird, ground).dot(along) / along.lengthSq(), 0, 1);
      if (_d.copy(ground).addScaledVector(along, t).distanceTo(bird) < BIRD_CLEAR) continue;
    }
    const score = mid.normalize().dot(fwd) + Math.random() * 0.3; // (in view, if it can be)
    if (score > bestScore) { bestScore = score; best = { ground, top, d }; }
  }
  if (DEBUG) window.lastBolt = { puffs: puffs.length, dark: cands.length, best: !!best }; // (for tests)
  if (!best) return null;
  // The channel: from the top down, each step stepping aside at random (jagged, wandering).
  const up = best.d, s1 = new THREE.Vector3().crossVectors(up, e1).normalize(), s2 = new THREE.Vector3().crossVectors(up, s1);
  const len = best.top.distanceTo(best.ground);
  const chain = (from, dir, steps, stepLen, wander) => {
    const pts = [from.clone()], p = from.clone(), heading = dir.clone();
    for (let i = 0; i < steps; i++) {
      heading.addScaledVector(s1, (Math.random() - 0.5) * wander).addScaledVector(s2, (Math.random() - 0.5) * wander).normalize();
      p.addScaledVector(heading, stepLen * (0.6 + 0.8 * Math.random()));
      pts.push(p.clone());
      heading.lerp(dir, 0.35).normalize(); // (always heading down, overall)
    }
    return pts;
  };
  const main = chain(best.top, up.clone().negate(), SEGS, len / SEGS, 1.3);
  main[main.length - 1].copy(best.ground); // (it reaches the ground)
  const paths = [main];
  const branches = 1 + Math.floor(Math.random() * 3);
  for (let b = 0; b < branches; b++) {
    const at = main[3 + Math.floor(Math.random() * (SEGS * 0.5))];
    const side = new THREE.Vector3().addScaledVector(s1, Math.random() - 0.5).addScaledVector(s2, Math.random() - 0.5).normalize();
    const dir = up.clone().negate().addScaledVector(side, 0.9).normalize();
    const br = chain(at, dir, 6 + Math.floor(Math.random() * 6), len / SEGS, 1.6);
    br.branch = true;
    paths.push(br);
  }
  return paths;
}

export default function Lightning() {
  const mesh = useRef();
  const { geometry, material } = useMemo(() => {
    const g = new THREE.BufferGeometry();
    // Each point twice (the ribbon's two edges): position, the way along (to face the camera), side, and
    // how thick (branches thinner).
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_PTS * 2 * 3), 3));
    g.setAttribute('aAlong', new THREE.BufferAttribute(new Float32Array(MAX_PTS * 2 * 3), 3));
    g.setAttribute('aSide', new THREE.BufferAttribute(new Float32Array(MAX_PTS * 2 * 3), 3));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(MAX_PTS * 6), 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { uGlow: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec3 aAlong;
        attribute vec3 aSide; // side (−1, 1), thickness, how much it shows (faded at its top: no clear start)
        varying float vX;
        varying float vFade;
        void main() {
          vec3 toCam = normalize(cameraPosition - position);
          vec3 off = normalize(cross(aAlong, toCam));
          float dist = length(cameraPosition - position);
          float w = ${WIDTH.toFixed(2)} * aSide.y * (0.6 + dist / 250.0); // (a little wider far off: still seen)
          vX = aSide.x;
          vFade = aSide.z;
          gl_Position = projectionMatrix * viewMatrix * vec4(position + off * aSide.x * w, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uGlow;
        varying float vX;
        varying float vFade;
        void main() {
          float core = exp(-vX * vX * 40.0), halo = exp(-vX * vX * 4.0);
          gl_FragColor = vec4(vec3(0.82, 0.88, 1.0) * (core * 2.5 + halo * 0.35) * uGlow * vFade, 1.0);
        }`,
    });
    return { geometry: g, material: m };
  }, []);
  const seen = useRef(-1), beat = useRef(0);

  useFrame(({ camera }) => {
    const glow = boltGlow(bolt.age);
    const m = mesh.current;
    if (!m) return;
    // (Which of the strike's flickers is on: the last begun.)
    let on = 0;
    bolt.beats.forEach((b, i) => { if (bolt.age >= b.at) on = i; });
    const fresh = bolt.n !== seen.current;
    const moved = !fresh && on !== beat.current && Math.random() < (WORLDS.cam === WORLD_C ? MOVE_C : MOVE);
    beat.current = on;
    if (fresh || moved) {
      seen.current = bolt.n;
      const paths = makeBolt(camera) ?? (fresh ? [] : null);
      if (paths) {
      let n = 0, k = 0;
      const pos = geometry.attributes.position.array, along = geometry.attributes.aAlong.array, side = geometry.attributes.aSide.array, idx = geometry.index.array;
      for (const pts of paths) {
        const branch = pts.branch, thick = branch ? 0.45 : 1;
        for (let i = 0; i < pts.length && n < MAX_PTS - 1; i++) {
          _c.subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]).normalize();
          const taper = thick * (branch ? 1 - (0.7 * i) / pts.length : 1);
          const f = i / Math.max(1, pts.length - 1);
          const fade = branch ? 1 - THREE.MathUtils.smoothstep(f, 0.4, 1) : THREE.MathUtils.smoothstep(f, 0, FADE_TOP); // (out of the cloud, unseen where it starts: user; branches thinning away)
          for (let s = 0; s < 2; s++) {
            const v = n * 2 + s;
            pos.set([pts[i].x, pts[i].y, pts[i].z], v * 3);
            along.set([_c.x, _c.y, _c.z], v * 3);
            side.set([s ? 1 : -1, taper, fade], v * 3);
          }
          if (i > 0) { const a = (n - 1) * 2, b = n * 2; idx.set([a, a + 1, b, a + 1, b + 1, b], k); k += 6; }
          n++;
        }
      }
      geometry.setDrawRange(0, k);
      geometry.attributes.position.needsUpdate = geometry.attributes.aAlong.needsUpdate = geometry.attributes.aSide.needsUpdate = true;
      geometry.index.needsUpdate = true;
      geometry.computeBoundingSphere();
      }
    }
    material.uniforms.uGlow.value = glow;
    m.visible = glow > 0.01 && geometry.drawRange.count > 0;
  });
  return <mesh ref={mesh} geometry={geometry} material={material} frustumCulled={false} renderOrder={6} visible={false} />;
}
