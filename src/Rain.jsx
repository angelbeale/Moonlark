// Rain: streaks falling in a box of air round the camera, wrapped so they stay put in the world
// as you move through them (you fly past the drops, not with them). Tilted to the planet's local
// "down" wherever you are. Only drawn in the north pole's rain zone (weather.js).
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { WEATHER } from './weather.js';

const DROPS = 6000;
const BOX = new THREE.Vector3(44, 34, 44); // m
const LENGTH = 0.9; // m: a streak's length (motion blur)
const SPEED = 14; // m/s

function makeGeometry() {
  const r = Math.random;
  const base = new Float32Array(DROPS * 2 * 3), end = new Float32Array(DROPS * 2), pick = new Float32Array(DROPS * 2);
  for (let i = 0; i < DROPS; i++) {
    const x = r() - 0.5, y = r() - 0.5, z = r() - 0.5, p = r();
    for (let k = 0; k < 2; k++) {
      base.set([x, y, z], (i * 2 + k) * 3);
      end[i * 2 + k] = k;
      pick[i * 2 + k] = p;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(base, 3)); // (the box fraction: moved in the shader)
  g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  g.setAttribute('aPick', new THREE.BufferAttribute(pick, 1));
  return g;
}

function makeMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: { uTime: { value: 0 }, uRain: { value: 0 }, uOffset: { value: new THREE.Vector3() }, uBox: { value: BOX }, uLight: { value: 1 } },
    vertexShader: /* glsl */ `
      uniform float uTime, uRain;
      uniform vec3 uOffset, uBox;
      attribute float aEnd, aPick;
      varying float vAlpha;
      void main() {
        // Where the drop is in the box, anchored to the world (uOffset) and falling.
        vec3 p = position * uBox - uOffset - vec3(0.0, uTime * ${SPEED.toFixed(1)}, 0.0);
        p = mod(p + uBox * 0.5, uBox) - uBox * 0.5;
        p.y += aEnd * ${LENGTH.toFixed(2)};          // the streak's top end
        p.x += aEnd * ${(LENGTH * 0.12).toFixed(3)}; // a little slant, from the wind
        // Fewer drops in light rain; thin out toward the box's sides so it has no edge.
        float edge = 1.0 - smoothstep(0.3, 0.5, length(p.xz / uBox.xz));
        vAlpha = step(aPick, uRain) * edge * (1.0 - 0.75 * aEnd);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uLight;
      varying float vAlpha;
      void main() {
        if (vAlpha < 0.01) discard;
        gl_FragColor = vec4(vec3(0.72, 0.76, 0.8) * uLight, vAlpha * 0.32);
      }`,
  });
}

export default function Rain() {
  const group = useRef();
  const geometry = useMemo(makeGeometry, []);
  const material = useMemo(makeMaterial, []);
  const tmp = useMemo(() => ({ up: new THREE.Vector3(), q: new THREE.Quaternion(), inv: new THREE.Quaternion(), o: new THREE.Vector3() }), []);
  useFrame(({ camera }, dt) => {
    const u = material.uniforms;
    u.uRain.value = WEATHER.rain;
    group.current.visible = WEATHER.rain > 0.005;
    if (!group.current.visible) return;
    u.uTime.value += dt;
    u.uLight.value = WEATHER.light;
    // The box sits on the camera, its y axis along the local up.
    tmp.up.copy(camera.position).normalize();
    tmp.q.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, tmp.up);
    group.current.position.copy(camera.position);
    group.current.quaternion.copy(tmp.q);
    // The camera's position in the box's axes: the drops shift against it, so they hold still in the world.
    u.uOffset.value.copy(camera.position).applyQuaternion(tmp.inv.copy(tmp.q).invert());
  });
  return (
    <group ref={group}>
      <lineSegments geometry={geometry} material={material} frustumCulled={false} renderOrder={5} />
    </group>
  );
}
