// Puff clouds: each cloud is a cluster of soft, round puffs: flat images that always face the
// camera, shaded as if each were a ball bulging out of its cloud, lit from the sun's side. Far
// cheaper than marching through a volume (each pixel is touched once per puff over it, with one
// texture read), and it still works flying through them.
// Clouds gather in banks with clear sky between (a large-scale noise decides where), from small
// flat fair-weather puffs to tall heaps; flat bases at a shared height in each area. The whole
// field turns slowly about the planet on the wind. Puffs are drawn far to near (sorted each
// frame), so they overlap properly.
// (Clouds.jsx, the marched volume clouds, is still there: ?marchclouds.)
import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PLANET, SUN_DIR, VIEW, rng } from './world.js';
import { WEATHER } from './weather.js';

const R = PLANET.radius;
const BASE_LOW = 47; // m above the planet's radius: the lowest cloud bases (the rain starts at 45)
const BASE_SPREAD = 9; // m: bases vary over this much from area to area
const WIND_AXIS = new THREE.Vector3(0.3, 1, 0.2).normalize(); // the cloud field turns about this
const WIND_RATE = 0.004; // rad/s (about 0.6 m/s at the cloud bases)

/* ---------- Placement noise (CPU) ---------- */
const hash = (x, y, z) => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
function noise3(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const L = (a, b, t) => a + (b - a) * t;
  const c = (a, b, d) => hash(ix + a, iy + b, iz + d);
  return L(
    L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v),
    L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v),
    w,
  );
}
const fbm = (d, f, o = 0) => noise3(d.x * f + o, d.y * f + o * 1.7, d.z * f - o) * 0.65 + noise3(d.x * f * 2.3 + 9 + o, d.y * f * 2.3 - 3, d.z * f * 2.3 + 5) * 0.35;
const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

/** Lay out every puff: position, size, height in its cloud, its cloud's middle, look. */
function makePuffs() {
  const r = rng(4242);
  const puffs = [];
  const CANDIDATES = 650;
  const golden = Math.PI * (3 - Math.sqrt(5));
  const dir = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3();
  for (let i = 0; i < CANDIDATES; i++) {
    const y = 1 - ((i + 0.5) / CANDIDATES) * 2;
    const ring = Math.sqrt(1 - y * y);
    dir.set(Math.cos(golden * i) * ring + (r() - 0.5) * 0.05, y + (r() - 0.5) * 0.05, Math.sin(golden * i) * ring + (r() - 0.5) * 0.05).normalize();
    // Weather: where cloud forms at all; banks thin out toward their edges.
    const cov = smooth(0.44, 0.7, fbm(dir, 3.8));
    if (cov <= 0 || r() > cov * 1.4) continue;
    // Cloud type across the sky: 0 small flat puffs … 1 big heaps.
    const kind = smooth(0.3, 0.72, fbm(dir, 1.6, 31));
    const base = R + BASE_LOW + BASE_SPREAD * noise3(dir.x * 2.2 + 4, dir.y * 2.2, dir.z * 2.2 - 7);
    const width = (11 + 20 * kind) * (0.7 + 0.6 * r()) * (0.75 + 0.35 * cov);
    const height = (4 + 30 * kind * kind) * (0.6 + 0.6 * cov);
    const n = Math.round((8 + 26 * kind) * (0.7 + 0.5 * r()));
    t1.set(0, 1, 0).cross(dir);
    if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0).cross(dir);
    t1.normalize();
    t2.crossVectors(dir, t1);
    const centre = dir.clone().multiplyScalar(base + height * 0.4);
    for (let k = 0; k < n; k++) {
      // A dome: most puffs low and wide, fewer and narrower toward the top.
      const h = Math.pow(r(), 1.5);
      const spread = width * Math.sqrt(Math.max(0.05, 1 - h * h * 0.9));
      const a = r() * Math.PI * 2, rad = spread * Math.sqrt(r());
      const size = (0.55 + 0.4 * r()) * (7 + 9 * kind) * (1 - 0.3 * h) * (0.8 + 0.3 * cov);
      // Bottoms near the base: a flat-ish underside.
      const alt = base + size * 0.45 + h * height;
      const pos = dir.clone().multiplyScalar(alt).addScaledVector(t1, Math.cos(a) * rad).addScaledVector(t2, Math.sin(a) * rad);
      puffs.push({ pos, centre, size, hn: height > 1e-3 ? (alt - base) / (height + size) : 0.5, variant: Math.floor(r() * 4), rot: r() * Math.PI * 2 });
    }
  }
  return puffs;
}

/** Four soft, lumpy blob shapes (one per channel): a few overlapping balls, edges eaten by noise. */
function makePuffTexture() {
  const S = 128;
  const data = new Uint8Array(S * S * 4);
  const r = rng(77);
  for (let ch = 0; ch < 4; ch++) {
    const balls = Array.from({ length: 6 }, (_, i) => {
      const a = r() * Math.PI * 2, d = i === 0 ? 0 : 0.18 + r() * 0.25;
      return [Math.cos(a) * d, Math.sin(a) * d * 0.85, i === 0 ? 0.55 : 0.28 + r() * 0.2];
    });
    const o = r() * 100;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const px = (x + 0.5) / S * 2 - 1, py = (y + 0.5) / S * 2 - 1;
        let f = 0;
        for (const [bx, by, br] of balls) {
          const q = Math.hypot(px - bx, py - by) / br;
          f = Math.max(f, 1 - q * q);
        }
        const n = noise3(px * 5 + o, py * 5, o) * 0.6 + noise3(px * 11 + o, py * 11 - o, 3) * 0.4;
        let v = smooth(-0.1, 0.9, f + (n - 0.5) * 0.5);
        v = v * v * (0.6 + 0.4 * v); // a soft rim, denser middle
        v *= 1 - smooth(0.9, 1.0, Math.hypot(px, py)); // nothing reaches the square's edge
        data[(y * S + x) * 4 + ch] = Math.round(255 * v);
      }
    }
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const vertexShader = /* glsl */ `
  attribute vec3 iPos;
  attribute vec3 iCentre;
  attribute vec4 iData; // size, height in its cloud (0 base … 1 top), shape (0–3), turn
  uniform mat3 uWind;
  uniform vec3 uSun;
  uniform float uClear;
  uniform float uFade;
  uniform float uFadeOn;
  varying vec2 vQuad;
  varying vec2 vUv;
  varying vec4 vMask;
  varying vec3 vOut;
  varying vec3 vWorld;
  varying float vHn;
  varying float vSunH;
  varying float vAlpha;
  void main() {
    vec3 p = uWind * iPos;
    vec3 c = uWind * iCentre;
    float size = iData.x;
    vec4 mv = viewMatrix * vec4(p, 1.0);
    float dist = length(mv.xyz);
    // Between the camera and the bird there is never cloud; nor a puff the camera is inside
    // (it would fill the view).
    float a = smoothstep(uClear - 6.0, uClear, dist + size * 0.5);
    a *= smoothstep(size * 0.5, size * 1.5, dist);
    // The farthest melt into the sky; seen from below the clouds, the far ones into the haze.
    a *= 1.0 - smoothstep(350.0, 700.0, dist);
    a *= 1.0 - uFadeOn * smoothstep(uFade, uFade + 200.0, dist);
    vec3 up = normalize(p);
    vSunH = dot(up, uSun);
    // Night: no cloud at all (fading out through dusk), instead of dark shapes against the stars.
    a *= smoothstep(-0.06, 0.22, vSunH);
    vAlpha = a;
    mv.xy += position.xy * size;
    float cr = cos(iData.w), sr = sin(iData.w);
    vUv = mat2(cr, -sr, sr, cr) * position.xy * 0.5 + 0.5;
    vQuad = position.xy;
    vMask = vec4(equal(vec4(iData.z), vec4(0.0, 1.0, 2.0, 3.0)));
    vOut = normalize(p - c + up * size * 0.3);
    vWorld = p;
    vHn = iData.y;
    gl_Position = projectionMatrix * mv;
    if (a < 0.003) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // nothing to draw: off screen
  }`;

const fragmentShader = /* glsl */ `
  uniform sampler2D uPuff;
  uniform vec3 uSun;
  uniform float uRain;
  uniform vec3 uMist;
  uniform float uFlash;
  varying vec2 vQuad;
  varying vec2 vUv;
  varying vec4 vMask;
  varying vec3 vOut;
  varying vec3 vWorld;
  varying float vHn;
  varying float vSunH;
  varying float vAlpha;
  void main() {
    float d = dot(texture2D(uPuff, vUv), vMask);
    float a = d * vAlpha * 0.85;
    if (a < 0.003) discard;
    // Shaded as a ball (from the image's round outline), bent outward from the cloud's middle so
    // the whole cloud is lit as one heap: bright on the sun's side, grey on the far side.
    vec3 nv = vec3(vQuad, sqrt(max(0.0, 1.0 - dot(vQuad, vQuad))));
    vec3 n = normalize(transpose(mat3(viewMatrix)) * nv + vOut * 1.3);
    float diff = clamp(dot(n, uSun) * 0.6 + 0.4, 0.0, 1.0);
    vec3 sunCol = mix(vec3(1.0, 0.55, 0.3), vec3(1.0, 0.97, 0.92), smoothstep(0.0, 0.4, vSunH)) * 2.2;
    vec3 amb = mix(vec3(0.55, 0.42, 0.4), vec3(0.5, 0.58, 0.7), smoothstep(0.0, 0.35, vSunH)) * (0.55 + 0.45 * vHn);
    float cosSun = max(dot(normalize(vWorld - cameraPosition), uSun), 0.0);
    float phase = 0.6 + 0.8 * pow(cosSun, 5.0) + 0.3 * pow(cosSun, 32.0);
    // Less sun reaches deep and low in a cloud; thin edges glow against the sun (silver lining).
    vec3 col = sunCol * diff * mix(0.4, 1.0, vHn) * phase * 0.5 + amb;
    col += sunCol * (1.0 - d) * pow(cosSun, 8.0) * 0.6;
    // In the wandering rain (weather.js): heavy grey rain cloud; lightning lights them up.
    col = mix(col, uMist, uRain * 0.9);
    col += vec3(0.75, 0.8, 1.0) * uFlash * 1.5;
    gl_FragColor = vec4(col * a, a);
  }`;

export default function PuffClouds() {
  const { geometry, material, puffs, src, order, keys } = useMemo(() => {
    const puffs = makePuffs();
    const n = puffs.length;
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const mk = (size) => new THREE.InstancedBufferAttribute(new Float32Array(n * size), size).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('iPos', mk(3));
    geometry.setAttribute('iCentre', mk(3));
    geometry.setAttribute('iData', mk(4));
    geometry.instanceCount = n;
    // The puffs' own values, in a fixed order (copied into the attributes sorted, each frame).
    const src = { pos: new Float32Array(n * 3), centre: new Float32Array(n * 3), data: new Float32Array(n * 4) };
    puffs.forEach((p, i) => {
      p.pos.toArray(src.pos, i * 3);
      p.centre.toArray(src.centre, i * 3);
      src.data.set([p.size, p.hn, p.variant, p.rot], i * 4);
    });
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uPuff: { value: makePuffTexture() }, uWind: { value: new THREE.Matrix3() }, uSun: { value: SUN_DIR },
        uClear: { value: 0 }, uFade: { value: 220 }, uFadeOn: { value: 1 }, uRain: { value: 0 }, uMist: { value: WEATHER.mist }, uFlash: { value: 0 },
      },
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    return { geometry, material, puffs, src, order: new Uint32Array(n).map((_, i) => i), keys: new Float32Array(n) };
  }, []);

  const wind = useMemo(() => ({ q: new THREE.Quaternion(), m4: new THREE.Matrix4(), cam: new THREE.Vector3(), t: 0 }), []);
  useFrame(({ camera }, dt) => {
    const u = material.uniforms;
    wind.t += dt;
    wind.q.setFromAxisAngle(WIND_AXIS, wind.t * WIND_RATE);
    u.uWind.value.setFromMatrix4(wind.m4.makeRotationFromQuaternion(wind.q));
    const r = camera.position.length();
    u.uRain.value = WEATHER.rain;
    u.uFlash.value = WEATHER.flash;
    // Between the camera and the bird there is never cloud (see Clouds.jsx).
    u.uClear.value = camera.position.distanceTo(VIEW.target) + 3;
    u.uFade.value = 220 + Math.max(0, r - R) * 12;
    u.uFadeOn.value = 1 - THREE.MathUtils.smoothstep(r, R + BASE_LOW - 5, R + BASE_LOW + 5);
    // Far to near: the camera, turned back into the clouds' own (unturned) frame.
    wind.cam.copy(camera.position).applyQuaternion(wind.q.invert());
    const cx = wind.cam.x, cy = wind.cam.y, cz = wind.cam.z, P = src.pos;
    for (let i = 0; i < puffs.length; i++) {
      const dx = P[i * 3] - cx, dy = P[i * 3 + 1] - cy, dz = P[i * 3 + 2] - cz;
      keys[i] = dx * dx + dy * dy + dz * dz;
    }
    order.sort((a, b) => keys[b] - keys[a]);
    const ap = geometry.attributes.iPos.array, ac = geometry.attributes.iCentre.array, ad = geometry.attributes.iData.array;
    for (let j = 0; j < order.length; j++) {
      const i = order[j];
      ap[j * 3] = P[i * 3]; ap[j * 3 + 1] = P[i * 3 + 1]; ap[j * 3 + 2] = P[i * 3 + 2];
      ac[j * 3] = src.centre[i * 3]; ac[j * 3 + 1] = src.centre[i * 3 + 1]; ac[j * 3 + 2] = src.centre[i * 3 + 2];
      ad[j * 4] = src.data[i * 4]; ad[j * 4 + 1] = src.data[i * 4 + 1]; ad[j * 4 + 2] = src.data[i * 4 + 2]; ad[j * 4 + 3] = src.data[i * 4 + 3];
    }
    geometry.attributes.iPos.needsUpdate = true;
    geometry.attributes.iCentre.needsUpdate = true;
    geometry.attributes.iData.needsUpdate = true;
  });

  return <mesh geometry={geometry} material={material} renderOrder={1} frustumCulled={false} raycast={() => null} />;
}
