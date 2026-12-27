// Light falling from the island: a very faint curtain of light hanging from the rim of the
// floating island all the way down to the planet, brightest at the rim and fading toward the
// ground, with soft streaks like shafts through haze. Seen face-on it is barely there; looking
// along it (through more of it) it glows a little more, as a real beam of light in the air would.
// One for each moon.
import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { islandToWorld, PLANET_RADIUS, SEA, MOON, moonsOf, WORLD_A, WORLD_B, WORLD_C } from './world.js';
import { worldShown } from './quality.js';

const N = 200; // points round the rim
const STRENGTH = 0.011; // overall brightness: very faint

export default function Beam({ moon = MOON }) {
  const rim = useMemo(() => moon.island.rimPoints(N), [moon]);
  const { geometry, material } = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array((N + 1) * 2 * 3);
    const nor = new Float32Array((N + 1) * 2 * 3);
    const uv = new Float32Array((N + 1) * 2 * 2);
    const index = [];
    for (let i = 0; i <= N; i++) {
      uv.set([i / N, 0, i / N, 1], i * 4); // u: round the rim; v: 0 at the rim, 1 on the ground
      if (i < N) {
        const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
        index.push(a, b, c, c, b, d);
      }
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(index);
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uStrength: { value: STRENGTH } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vN;
        varying vec3 vW;
        void main() {
          vUv = uv;
          vN = normal;
          vW = position;
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uStrength;
        varying vec2 vUv;
        varying vec3 vN;
        varying vec3 vW;
        void main() {
          // How much of the curtain the view passes through: more looking along it.
          // (Guarded: an invalid value here would spread through the bloom and black the screen.)
          vec3 n = vN / max(length(vN), 1e-6);
          vec3 e = cameraPosition - vW;
          float facing = abs(dot(n, e / max(length(e), 1e-6)));
          float through = min(1.0 / (facing + 0.4), 2.2);
          // Brightest just under the rim, fading away toward the ground.
          float v = clamp(vUv.y, 0.0, 1.0);
          float along = smoothstep(0.0, 0.02, v) * pow(max(1.0 - v, 0.0), 1.6);
          // Soft shafts round the rim.
          float u = vUv.x * 6.2832;
          float shafts = 0.55 + 0.45 * sin(u * 37.0 + 1.3 * sin(u * 9.0)) * sin(u * 13.0 + 0.7);
          float a = uStrength * through * along * shafts;
          gl_FragColor = vec4(vec3(1.0, 0.95, 0.84) * a, 1.0);
        }`,
    });
    return { geometry: g, material: m };
  }, []);

  const top = useMemo(() => Array.from({ length: N }, () => new THREE.Vector3()), []);
  const tmp = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), t: new THREE.Vector3(), n: new THREE.Vector3() }), []);
  const world = useMemo(() => [WORLD_A, WORLD_B, WORLD_C].find((w) => moonsOf(w).includes(moon)) ?? null, [moon]);
  useFrame(() => {
    if (world && !worldShown(world)) return; // (its world not on the screen: left as it is (2026-12-26, speed))
    // The rim where the island is now, and straight below it toward the planet's centre, on the ground.
    for (let i = 0; i < N; i++) islandToWorld(rim[i], top[i], true, moon);
    const pos = geometry.attributes.position.array;
    const nor = geometry.attributes.normal.array;
    const ground = PLANET_RADIUS + SEA;
    for (let i = 0; i <= N; i++) {
      const p = top[i % N];
      tmp.a.copy(p);
      tmp.b.copy(p).setLength(ground);
      // The curtain's facing: across the rim's run and the fall.
      tmp.t.copy(top[(i + 1) % N]).sub(top[(i + N - 1) % N]);
      tmp.n.copy(tmp.a).sub(tmp.b).cross(tmp.t).normalize();
      pos.set([tmp.a.x, tmp.a.y, tmp.a.z, tmp.b.x, tmp.b.y, tmp.b.z], i * 6);
      nor.set([tmp.n.x, tmp.n.y, tmp.n.z, tmp.n.x, tmp.n.y, tmp.n.z], i * 6);
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.normal.needsUpdate = true;
  });
  return <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={2} raycast={() => null} />;
}
