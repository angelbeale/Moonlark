// Rain: fine streaks in a cube of air round the camera. Each drop has a fixed place in the world
// (the cube wraps round as you move, so you fly past the drops rather than carrying them with
// you), and falls along the planet's local "down" where you are. Only drawn in the wandering
// rain zone (weather.js).
import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { WEATHER, RAIN_BASE } from './weather.js';
import { CLOUD_LOW } from './PuffClouds.jsx';
import { PLANET_RADIUS, SEA, WORLDS, WORLD_C } from './world.js';

const DROPS = 30000; // (60% of them anywhere but the marsh world, all of it there: user, heavier rain)
const USUAL = 0.6;
const HEAVY_ALPHA = 0.7, HEAVY_LENGTH = 0.6; // the marsh's: this much brighter and longer
const BOX = 32; // m: the cube of rain round the camera
const FALL = 24; // m: each drop's fall repeats over this height
const LENGTH = 0.45; // m: a streak's length (motion blur)
const SPEED = 12; // m/s

function makeGeometry() {
  const r = Math.random;
  const base = new Float32Array(DROPS * 2 * 3), end = new Float32Array(DROPS * 2), seed = new Float32Array(DROPS * 2 * 2);
  for (let i = 0; i < DROPS; i++) {
    const x = r(), y = r(), z = r(), phase = r(), pick = r();
    for (let k = 0; k < 2; k++) {
      const v = i * 2 + k;
      base.set([x, y, z], v * 3);
      end[v] = k;
      seed.set([phase, pick], v * 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(base, 3)); // (a place in the cube: moved in the shader)
  g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 2));
  return g;
}

function makeMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 }, uRain: { value: 0 }, uLight: { value: 1 }, uHeavy: { value: 0 }, uBase: { value: RAIN_BASE },
      uCam: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3(0, 1, 0) }, uSide: { value: new THREE.Vector3(1, 0, 0) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime, uRain, uHeavy, uBase;
      uniform vec3 uCam, uUp, uSide;
      attribute float aEnd;
      attribute vec2 aSeed; // fall phase, which drops show in light rain
      varying float vAlpha;
      void main() {
        // The drop's place, fixed in the world: the cube's pattern repeats every BOX metres,
        // and the copy nearest the camera is drawn.
        vec3 a = position * ${BOX.toFixed(1)} - uCam;
        a = mod(a + ${(BOX / 2).toFixed(1)}, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)};
        // Falling, along the local down.
        float fall = mod(aSeed.x * ${FALL.toFixed(1)} - uTime * ${SPEED.toFixed(1)}, ${FALL.toFixed(1)}) - ${(FALL / 2).toFixed(1)};
        vec3 rel = a + uUp * fall;
        rel += (uUp + uSide * 0.12) * aEnd * ${LENGTH.toFixed(2)} * (1.0 + ${HEAVY_LENGTH.toFixed(2)} * uHeavy); // the streak's top end, a little slanted by the wind
        // Fewer drops in light rain; thinning out toward the cube's sides so it has no edge.
        float edge = 1.0 - smoothstep(${(BOX * 0.3).toFixed(1)}, ${(BOX * 0.5).toFixed(1)}, length(rel));
        // Rain falls from the cloud base: no drops above it (so none above the clouds or in space).
        float alt = length(uCam + rel) - ${(PLANET_RADIUS + SEA).toFixed(1)};
        float below = 1.0 - smoothstep(uBase - 6.0, uBase, alt); // (from the cloud base: lower in the marsh)
        vAlpha = step(aSeed.y, uRain * mix(${USUAL.toFixed(2)}, 1.0, uHeavy)) * edge * below * (1.0 - 0.7 * aEnd) * (1.0 + ${HEAVY_ALPHA.toFixed(2)} * uHeavy);
        gl_Position = projectionMatrix * viewMatrix * vec4(uCam + rel, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uLight;
      varying float vAlpha;
      void main() {
        if (vAlpha < 0.01) discard;
        gl_FragColor = vec4(vec3(0.7, 0.74, 0.78) * uLight, vAlpha * 0.17 * sqrt(uLight)); // (fainter, and fainter still in the dark: user 2026-12-27)
      }`,
  });
}

export default function Rain() {
  const geometry = useMemo(makeGeometry, []);
  const material = useMemo(makeMaterial, []);
  useFrame(({ camera }, dt) => {
    const u = material.uniforms;
    u.uRain.value = WEATHER.rain;
    u.uHeavy.value = WORLDS.cam === WORLD_C ? 1 : 0;
    u.uBase.value = WORLDS.cam === WORLD_C ? RAIN_BASE * CLOUD_LOW : RAIN_BASE;
    if (WEATHER.rain <= 0.005) return;
    u.uTime.value += dt;
    u.uLight.value = WEATHER.light;
    u.uCam.value.copy(camera.position);
    u.uUp.value.copy(camera.position).normalize();
    u.uSide.value.crossVectors(u.uUp.value, new THREE.Vector3(0, 0, 1)).normalize();
  });
  return <lineSegments geometry={geometry} material={material} frustumCulled={false} renderOrder={5} visible />;
}
