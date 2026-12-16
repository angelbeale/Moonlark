// Swarms of fireflies drifting over the forest floor: additive point sprites that come out at night.
import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PLANET, SEA, rng, randomUnit, WORLD_TIME } from './world.js';
import { forestNoise } from './flora.js';
import { GLOW, FIREFLY_COLOR, LEAF_LIFT } from './glow.js';
import { RAIN_FIREFLIES } from './places.js';
import { rainAt } from './weather.js';

const RAIN_SPOT = RAIN_FIREFLIES.clone().multiplyScalar(PLANET.radius + Math.max(SEA, PLANET.height(RAIN_FIREFLIES)) + 2); // (a little above the ground there)
const SWARMS = 160;
const PER_SWARM = 32;

function buildPoints() {
  const pos = [];
  const dir = [];
  const color = [];
  const size = [];
  const phase = [];
  const kind = [];
  const r = rng(4242);
  const add = (p, d, c, s, k) => {
    pos.push(p.x, p.y, p.z);
    dir.push(d.x, d.y, d.z);
    color.push(c.r, c.g, c.b);
    size.push(s);
    phase.push(r());
    kind.push(k);
  };

  // Firefly swarms over forest and meadow, a little above the ground.
  let swarms = 0;
  for (let i = 0; i < 40000 && swarms < SWARMS; i++) {
    const c = randomUnit(r);
    const h = PLANET.height(c);
    if (h < SEA + 1 || h > 7 || forestNoise(c) < 0.25) continue;
    swarms++;
    for (let j = 0; j < PER_SWARM; j++) {
      const d = c.clone().add(new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.12)).normalize();
      const ground = PLANET.radius + Math.max(SEA, PLANET.height(d));
      const p = d.clone().multiplyScalar(ground + 0.5 + r() * 2.5);
      add(p, d, FIREFLY_COLOR, 0.32 + r() * 0.16, 1); // small: a point of light with a faint halo
    }
  }
  // And the swarm placed by hand (after the others, so they stay as they were): like them, but out
  // whenever it rains there too, by day as well as by night (kind 2).
  for (let j = 0; j < PER_SWARM; j++) {
    const d = RAIN_FIREFLIES.clone().add(new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.12)).normalize();
    const ground = PLANET.radius + Math.max(SEA, PLANET.height(d));
    const p = d.clone().multiplyScalar(ground + 0.5 + r() * 2.5);
    add(p, d, FIREFLY_COLOR, 0.32 + r() * 0.16, 2);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aDir', new THREE.Float32BufferAttribute(dir, 3));
  g.setAttribute('aColor', new THREE.Float32BufferAttribute(color, 3));
  g.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 1));
  g.setAttribute('aPhase', new THREE.Float32BufferAttribute(phase, 1));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
  g.computeBoundingSphere();
  return g;
}

function makeMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uNight: { value: 0 }, uRain: { value: 0 }, uScale: { value: 500 } },
    vertexShader: /* glsl */ `
      uniform float uTime, uNight, uRain, uScale;
      attribute vec3 aDir, aColor;
      attribute float aSize, aPhase, aKind;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vKind;
      void main() {
        vKind = aKind;
        vec3 p = position;
        if (aKind > 0.5) {
          // Firefly: wander around its home spot and blink.
          vec3 t1 = normalize(cross(aDir, vec3(0.3, 1.0, 0.5)));
          vec3 t2 = cross(aDir, t1);
          float t = uTime * 0.35 + aPhase * 6.2832;
          p += t1 * sin(t * 1.3) * 1.4 + t2 * cos(t * 0.9 + aPhase * 3.0) * 1.4 + aDir * sin(t * 0.7) * 0.5;
          float blink = smoothstep(0.35, 1.0, sin(uTime * (1.4 + aPhase) + aPhase * 40.0) * 0.5 + 0.5);
          vAlpha = blink * (aKind > 1.5 ? max(uNight, uRain) : uNight); // (kind 2: out in the rain too)
        } else {
          // Mushroom halo: a slow breathing glow, faint by day.
          vAlpha = (0.8 + 0.2 * sin(uTime * 1.2 + aPhase * 20.0)) * mix(0.12, 0.75, uNight);
        }
        vColor = aColor;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(aSize * uScale / -mv.z, aKind > 0.5 ? 3.0 : 0.0, 256.0); // a firefly stays at least a speck far away
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      varying float vKind;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float shape = vKind > 0.5
          ? exp(-d * d * 90.0) + 0.16 * exp(-d * d * 7.0) // firefly: a bright point, a subtle glow round it
          : exp(-d * d * 5.0);
        float a = shape * (1.0 - smoothstep(0.85, 1.0, d)) * vAlpha;
        if (a < 0.003) discard;
        gl_FragColor = vec4(vColor * a, a);
      }`,
  });
}

export default function Glow() {
  const geometry = useMemo(buildPoints, []);
  const material = useMemo(makeMaterial, []);
  useFrame(({ clock, camera, size, gl }) => {
    const u = material.uniforms;
    u.uTime.value = clock.elapsedTime;
    u.uNight.value = GLOW.night;
    u.uRain.value = THREE.MathUtils.smoothstep(rainAt(RAIN_SPOT, WORLD_TIME.t), 0.05, 0.4); // (how hard it rains over the rain swarm)
    // Sprite size in metres → pixels at distance 1.
    u.uScale.value = (size.height * gl.getPixelRatio() * 0.5) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    LEAF_LIFT.value = 0.12 * (1 - GLOW.night); // leaves stay dark at night
  });
  return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={2} />;
}
