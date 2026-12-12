// Volumetric clouds: a shell of cloud 45–100 m above sea level, ray-marched through 3D noise.
// A tileable noise volume (Worley cells for puffy shapes, value noise for wisps) is baked once
// into a small 3D texture. Large-scale "weather" decides where cloud banks form; the shape and a
// finer detail layer carve them into billows. Each sample is lit by marching a few steps toward
// the sun (dark bellies, bright rims), with a soft silver lining looking toward the sun, sky light
// underneath, and darkness on the night side. Everything drifts slowly on the wind.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PLANET, SUN_DIR, rng } from './world.js';

const INNER = PLANET.radius + 45;
const OUTER = PLANET.radius + 100;
const N = 64; // noise volume resolution (tileable)

/** Bake tileable cloud noise: inverted Worley (puffs) blended with value-noise fbm (wisps). */
function bakeNoise() {
  const r = rng(271);
  const data = new Uint8Array(N * N * N);
  // Worley feature points on a wrapped grid of G³ cells.
  const G = 5;
  const pts = Array.from({ length: G * G * G }, () => [r(), r(), r()]);
  const cell = (x, y, z) => pts[(((x % G) + G) % G) + G * ((((y % G) + G) % G) + G * (((z % G) + G) % G))];
  // Tileable value noise lattices for a few octaves.
  const lattices = [8, 16, 32].map((P) => ({ P, v: Float32Array.from({ length: P * P * P }, () => r()) }));
  const fade = (t) => t * t * (3 - 2 * t);
  const value = ({ P, v }, x, y, z) => {
    const fx = (x / N) * P, fy = (y / N) * P, fz = (z / N) * P;
    const ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
    const u = fade(fx - ix), w = fade(fy - iy), q = fade(fz - iz);
    const at = (a, b, c) => v[((ix + a) % P) + P * (((iy + b) % P) + P * ((iz + c) % P))];
    const L = (a, b, t) => a + (b - a) * t;
    return L(L(L(at(0, 0, 0), at(1, 0, 0), u), L(at(0, 1, 0), at(1, 1, 0), u), w), L(L(at(0, 0, 1), at(1, 0, 1), u), L(at(0, 1, 1), at(1, 1, 1), u), w), q);
  };
  for (let z = 0; z < N; z++) {
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const px = (x / N) * G, py = (y / N) * G, pz = (z / N) * G;
        const cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
        let best = 9;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
          const f = cell(cx + a, cy + b, cz + c);
          const dx = cx + a + f[0] - px, dy = cy + b + f[1] - py, dz = cz + c + f[2] - pz;
          best = Math.min(best, dx * dx + dy * dy + dz * dz);
        }
        const worley = 1 - Math.min(1, Math.sqrt(best));
        const fbm = value(lattices[0], x, y, z) * 0.55 + value(lattices[1], x, y, z) * 0.3 + value(lattices[2], x, y, z) * 0.15;
        data[x + N * (y + N * z)] = Math.round(255 * Math.min(1, Math.max(0, worley * 0.62 + fbm * 0.48 - 0.05)));
      }
    }
  }
  const tex = new THREE.Data3DTexture(data, N, N, N);
  tex.format = THREE.RedFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

function makeMaterial(uniforms, side) {
  return new THREE.ShaderMaterial({
    uniforms,
    side,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      precision highp sampler3D;
      uniform sampler3D uNoise;
      uniform vec3 uSun;
      uniform float uTime;
      uniform float uCamDay;
      varying vec3 vWorld;
      const float INNER = ${INNER.toFixed(1)};
      const float OUTER = ${OUTER.toFixed(1)};
      const float GROUND = ${(PLANET.radius - 1).toFixed(1)};

      vec2 sphere(vec3 ro, vec3 rd, float r) {
        float b = dot(ro, rd);
        float h = b * b - (dot(ro, ro) - r * r);
        if (h < 0.0) return vec2(-1.0);
        h = sqrt(h);
        return vec2(-b - h, -b + h);
      }

      float density(vec3 p, bool detailed) {
        float r = length(p);
        float hn = (r - INNER) / (OUTER - INNER); // 0 at the bottom of the layer, 1 at the top
        if (hn < 0.0 || hn > 1.0) return 0.0;
        vec3 dir = p / r;
        vec3 wind = vec3(uTime * 0.0035, uTime * 0.0012, uTime * 0.0025);
        // Weather: where clouds form at all (a low threshold: plenty of sky has some cloud).
        float cov = smoothstep(0.32, 0.64, texture(uNoise, dir * 0.85 + wind).r);
        if (cov < 0.01) return 0.0;
        // Cloud type, varying across the sky: 0 = thin, wispy, small puffs; 1 = big, dense, towering.
        float kind = smoothstep(0.22, 0.78, texture(uNoise, dir * 1.4 + vec3(0.37, 0.11, 0.73) + wind * 0.5).r);
        // Where in the layer they sit: some low, some high.
        float base = 0.45 * texture(uNoise, dir * 1.6 + vec3(0.61, 0.23, 0.42) - wind).r;
        float top = base + mix(0.1, 0.5, kind * kind) * (0.4 + 0.6 * cov);
        if (hn < base || hn > top) return 0.0;
        float prof = smoothstep(base, base + 0.05, hn) * (1.0 - smoothstep(mix(base, top, 0.45), top, hn));
        // Wisps: thin layers of small puffs; heaps: big round billows.
        float shape = texture(uNoise, p * mix(0.026, 0.009, kind) + wind * 4.0).r;
        float d = (shape * prof + cov - 1.0) * mix(1.6, 3.0, kind);
        if (detailed && d > 0.0) d -= (texture(uNoise, p * 0.05 + wind * 7.0).r - 0.45) * mix(1.1, 0.6, kind) * (1.0 - d);
        return clamp(d, 0.0, 1.0) * mix(0.3, 1.0, kind); // wisps are see-through
      }

      void main() {
        vec3 ro = cameraPosition;
        vec3 rd = normalize(vWorld - ro);
        float camR = length(ro);
        vec2 o = sphere(ro, rd, OUTER);
        vec2 i = sphere(ro, rd, INNER);
        vec2 g = sphere(ro, rd, GROUND);
        float t0, t1;
        if (camR < INNER) { t0 = i.y; t1 = o.y; }
        else { t0 = camR < OUTER ? 0.0 : o.x; t1 = i.x > 0.0 ? i.x : o.y; }
        if (g.x > 0.0) t1 = min(t1, g.x);
        t1 = min(t1, t0 + 120.0);
        if (t1 <= t0) discard;

        // Short steps so thin wisps are not sliced into streaks; long grazing rays stop early (they fade into haze anyway).
        const int STEPS = 24;
        float stepLen = min((t1 - t0) / float(STEPS), 3.5);
        float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        float cosSun = dot(rd, uSun);
        float phase = 0.55 + 0.9 * pow(max(cosSun, 0.0), 6.0) + 0.25 * pow(max(cosSun, 0.0), 40.0);
        vec3 col = vec3(0.0);
        float T = 1.0;
        for (int k = 0; k < STEPS; k++) {
          vec3 p = ro + rd * (t0 + (float(k) + jitter) * stepLen);
          float d = density(p, true);
          if (d < 0.005) continue;
          // Light toward the sun: thick cloud above means a shadowed belly.
          float ld = density(p + uSun * 3.0, false) + density(p + uSun * 10.0, false) * 1.2;
          float sunT = exp(-ld * 3.0);
          float powder = 1.0 - exp(-d * 5.0);
          vec3 up = normalize(p);
          float sunH = dot(up, uSun);
          float day = smoothstep(-0.18, 0.2, sunH);
          vec3 sunCol = mix(vec3(1.0, 0.5, 0.25), vec3(1.0, 0.96, 0.9), smoothstep(0.0, 0.45, sunH)) * 2.3;
          float hn = (length(p) - INNER) / (OUTER - INNER);
          vec3 amb = mix(vec3(0.012, 0.016, 0.03), vec3(0.42, 0.5, 0.62), day) * (0.45 + 0.55 * hn);
          vec3 L = sunCol * sunT * powder * phase * day + amb;
          // Seen from the day side, night-side clouds fade into the sky instead of showing as black shapes.
          float a = (1.0 - exp(-d * stepLen * 0.3)) * mix(1.0, mix(0.08, 1.0, day), uCamDay);
          col += T * a * L;
          T *= 1.0 - a;
          if (T < 0.04) break;
        }
        float alpha = 1.0 - T;
        // Far-off clouds melt into the haze near the horizon.
        if (camR < INNER) {
          float fade = 1.0 - smoothstep(220.0, 420.0, t0);
          col *= fade;
          alpha *= fade;
        }
        if (alpha < 0.003) discard;
        gl_FragColor = vec4(col, alpha);
      }`,
  });
}

export default function Clouds() {
  const below = useRef();
  const outer = useRef();
  const { uniforms, belowMat, outerMat } = useMemo(() => {
    const uniforms = { uNoise: { value: bakeNoise() }, uSun: { value: SUN_DIR }, uTime: { value: 0 }, uCamDay: { value: 1 } };
    return { uniforms, belowMat: makeMaterial(uniforms, THREE.BackSide), outerMat: makeMaterial(uniforms, THREE.BackSide) };
  }, []);
  useFrame(({ camera }, dt) => {
    uniforms.uTime.value += dt;
    const r = camera.position.length();
    uniforms.uCamDay.value = THREE.MathUtils.smoothstep(camera.position.dot(SUN_DIR) / r, -0.25, 0.15);
    // Draw the shell surface the view enters the clouds through, so nearer objects hide them.
    below.current.visible = r < INNER;
    outer.current.visible = r >= INNER;
    outerMat.side = r < OUTER ? THREE.BackSide : THREE.FrontSide;
  });
  return (
    <>
      <mesh ref={below} material={belowMat} renderOrder={1} frustumCulled={false} raycast={() => null}>
        <sphereGeometry args={[INNER, 96, 64]} />
      </mesh>
      <mesh ref={outer} material={outerMat} renderOrder={1} frustumCulled={false} raycast={() => null}>
        <sphereGeometry args={[OUTER, 96, 64]} />
      </mesh>
    </>
  );
}
