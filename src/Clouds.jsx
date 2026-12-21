// Volumetric clouds: a shell of cloud 45–100 m above sea level, ray-marched through 3D noise.
// A tileable noise volume (Worley cells for puffy shapes, value noise for wisps) is baked once
// into a small 3D texture. Large-scale "weather" decides where cloud banks form; the shape and a
// finer detail layer carve them into billows. Each sample is lit by marching a few steps toward
// the sun (dark bellies, bright rims), with a soft silver lining looking toward the sun, sky light
// underneath, and darkness on the night side. Everything drifts slowly on the wind.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PLANET, SUN_DIR, VIEW, rng } from './world.js';
import { WEATHER } from './weather.js';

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

// The clouds are marched at half the screen's width and height (a quarter of the pixels, so
// about a quarter of the work) into a texture each frame, before the scene is drawn; the two shell
// meshes in the scene only look them up in it, so nearer things still hide them as before.
// (?fullclouds marches every pixel, for comparison.)
const SCALE = typeof location !== 'undefined' && new URLSearchParams(location.search).has('fullclouds') ? 1 : 0.5;

function makeMarchMaterial(uniforms) {
  return new THREE.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp sampler3D;
      uniform sampler3D uNoise;
      uniform vec3 uSun;
      uniform float uTime;
      uniform float uCamDay;
      uniform float uRain;
      uniform vec3 uMist;
      uniform float uFade; // m: far-off clouds start to melt into the haze here (further the higher you are)
      uniform float uClear; // m from the camera: no cloud this close (the way to the bird stays clear)
      uniform vec3 uCamPos;
      uniform mat4 uInvProj;
      uniform mat4 uCamWorld;
      varying vec2 vUv;
      const float INNER = ${INNER.toFixed(1)};
      const float OUTER = ${OUTER.toFixed(1)};
      const float HILLS = ${(PLANET.radius + 8).toFixed(1)};
      const float GROUND = ${(PLANET.radius - 1).toFixed(1)};

      // Wrap lookups ourselves: the 3D texture's own repeat is not relied on (it smeared the
      // noise into streaks along one axis).
      vec4 tex3(vec3 x) { return texture(uNoise, fract(x)); }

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
        vec3 wind = vec3(uTime * 0.0035, uTime * 0.0012, uTime * 0.0025);
        vec3 q = p + wind * 900.0;
        vec3 dir = p / r;
        // Weather: where cloud forms at all; clear sky between the banks.
        float cov = smoothstep(0.38, 0.72, tex3(dir * 0.85 + wind).r);
        if (cov < 0.01) return 0.0;
        // Cloud type across the sky: 0 = low, flat, small fair-weather puffs; 1 = big towering heaps.
        float kind = smoothstep(0.25, 0.75, tex3(dir * 1.4 + vec3(0.37, 0.11, 0.73) + wind * 0.5).r);
        // Flat bases at a shared height in each area; tops rounded, taller for heaps and denser cover.
        float base = 0.06 + 0.22 * tex3(dir * 1.1 + vec3(0.61, 0.23, 0.42)).r;
        float top = base + mix(0.16, 0.72, kind) * (0.45 + 0.55 * cov);
        float y = (hn - base) / (top - base);
        if (y < 0.0 || y > 1.0) return 0.0;
        float prof = smoothstep(0.0, 0.05, y);
        // Billows: three octaves of puffy noise, moving with the wind.
        // Two fixed sizes blended by type. (Blending the frequency itself made the noise
        // coordinates race wherever the type changed: that was the cause of the streaks.)
        // (Light samples, which only need the rough shape, take one lookup per size; sizes a
        // cloud doesn't use are skipped.)
        float big = 0.0, small = 0.0;
        if (kind > 0.02) big = detailed ? tex3(q * 0.024).r * 0.62 + tex3(q * 0.052 + 0.31).r * 0.38 : tex3(q * 0.024).r * 0.62 + 0.19;
        if (kind < 0.98) small = detailed ? tex3(q * 0.05 + 0.13).r * 0.62 + tex3(q * 0.11 + 0.67).r * 0.38 : tex3(q * 0.05 + 0.13).r * 0.62 + 0.19;
        float shape = mix(small, big, kind);
        // Domes: higher up, only the strongest billows reach, so each heap narrows to a rounded top.
        float d = shape * prof - (1.0 - cov) * 0.5 - 0.2 - 0.42 * y * y;
        if (d <= 0.0) return 0.0;
        // Cauliflower edges: fine noise eats into the thin outer parts, not the cores.
        if (detailed) d -= (tex3(q * 0.11 + 0.57).r - 0.4) * 0.22 * (1.0 - smoothstep(0.0, 0.25, d));
        return clamp(d * mix(4.5, 6.0, kind), 0.0, 1.0);
      }

      // March one stretch of a view ray through the layer, adding to col and using up T.
      // Steps fine close by, growing with distance: t = t0 + span·f² for f from 0 to 1.
      void march(vec3 ro, vec3 rd, float t0, float t1, int n, float jitter, float phase, inout vec3 col, inout float T) {
        float span = t1 - t0;
      for (int k = 0; k < 24; k++) {
        if (k >= n) break;
        float f = (float(k) + jitter) / float(n);
        float tk = t0 + span * f * f;
        float stepLen = max(span * 2.0 * f / float(n), span / float(n * n));
        vec3 p = ro + rd * tk;
        bool near = tk < 160.0;
        float d = density(p, near) * smoothstep(uClear - 6.0, uClear, tk); // far off, the fine detail wouldn't show
        float hazeK = 1.0 - smoothstep(350.0, 700.0, tk); // the farthest melt into the sky
        if (d < 0.004) continue;
        vec3 up = normalize(p);
        float sunH = dot(up, uSun);
        // Night: no cloud at all (fades out through dusk), instead of dark shapes against the stars.
        float day = smoothstep(-0.06, 0.22, sunH);
        if (day < 0.01) continue;
        // Light toward the sun, with a softer second term for light scattered deep inside.
        // (Far off, one light sample is enough.)
        float ld = near ? density(p + uSun * 3.0, false) + density(p + uSun * 9.0, false) * 1.3 : density(p + uSun * 6.0, false) * 2.3;
        float sunT = exp(-ld * 2.4) * 0.75 + exp(-ld * 0.6) * 0.25;
        float powder = 1.0 - exp(-d * 4.0);
        vec3 sunCol = mix(vec3(1.0, 0.55, 0.3), vec3(1.0, 0.97, 0.92), smoothstep(0.0, 0.4, sunH)) * 2.2;
        float hn = (length(p) - INNER) / (OUTER - INNER);
        vec3 amb = mix(vec3(0.55, 0.42, 0.4), vec3(0.5, 0.58, 0.7), smoothstep(0.0, 0.35, sunH)) * (0.55 + 0.45 * hn);
        vec3 L = sunCol * sunT * mix(0.7, 1.0, powder) * phase + amb;
        float a = (1.0 - exp(-d * stepLen * 0.45)) * day * hazeK;
        col += T * a * L;
        T *= 1.0 - a;
        if (T < 0.03) return;
      }
      }

      void main() {
        vec3 ro = uCamPos;
        vec4 v = uInvProj * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
        vec3 rd = normalize(mat3(uCamWorld) * (v.xyz / v.w));
        float camR = length(ro);
        vec2 o = sphere(ro, rd, OUTER);
        vec2 i = sphere(ro, rd, INNER);
        vec2 g = sphere(ro, rd, GROUND);
        float t0, t1;
        if (camR < INNER) { t0 = i.y; t1 = o.y; }
        else { t0 = camR < OUTER ? 0.0 : o.x; t1 = i.x > 0.0 ? i.x : o.y; }
        if (g.x > 0.0) t1 = min(t1, g.x);
        // The whole way through the layer (an oblique or horizon view runs hundreds of metres in it;
        // stopping short cut the clouds off in a ball round where the view entered them).
        t1 = min(t1, t0 + 700.0);
        gl_FragColor = vec4(0.0);
        if (t1 <= t0) return;

        float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        float cosSun = dot(rd, uSun);
        float phase = 0.6 + 0.8 * pow(max(cosSun, 0.0), 5.0) + 0.3 * pow(max(cosSun, 0.0), 32.0);
        vec3 col = vec3(0.0);
        float T = 1.0;
        march(ro, rd, t0, t1, 22, jitter, phase, col, T);
        // From in or above the layer, a view that dips under the layer's bottom past the planet's
        // edge comes back up into it on the far side: march that stretch too (unless the ground or
        // its hills are in the way).
        if (camR >= INNER && i.x > 0.0 && T > 0.03 && sphere(ro, rd, HILLS).x <= 0.0) {
          march(ro, rd, i.y, min(o.y, i.y + 700.0), 10, jitter, phase, col, T);
        }
        float alpha = 1.0 - T;
        // Far-off clouds melt into the haze near the horizon (seen from the ground; from higher up
        // the clouds round the planet's edge stay in view).
        if (camR < INNER) {
          float fade = 1.0 - smoothstep(uFade, uFade + 200.0, t0);
          col *= fade;
          alpha *= fade;
        }
        if (alpha < 0.003) return;
        // In the wandering rain (weather.js): heavy grey rain cloud.
        // (col carries the cloud's own opacity, so the grey does too.)
        col = mix(col, uMist * alpha, uRain * 0.9);
        gl_FragColor = vec4(col, alpha);
      }`,
  });
}

// A shell of the layer in the scene: where the view enters the clouds. It shows the marched clouds
// where nothing nearer is drawn.
function makeShellMaterial(uniforms) {
  return new THREE.ShaderMaterial({
    uniforms: { uClouds: uniforms.uClouds, uRes: uniforms.uRes, uRole: { value: 0 } },
    side: THREE.BackSide,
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
      uniform sampler2D uClouds;
      uniform vec2 uRes;
      uniform float uRole; // 0 the usual; inside the cloud layer: 1 the top (views that leave upward), 2 the bottom (views down)
      varying vec3 vWorld;
      const float INNER = ${INNER.toFixed(1)};
      void main() {
        // Inside the layer, views down are drawn by the layer's bottom (in front of the ground, so
        // the ground doesn't hide them); the top draws only views that don't reach the bottom.
        // (The bottom's mesh is drawn a little oversized: the exact test splits them.)
        if (uRole > 0.5) {
          vec3 rd = normalize(vWorld - cameraPosition);
          float b = dot(cameraPosition, rd);
          float h = b * b - (dot(cameraPosition, cameraPosition) - INNER * INNER);
          bool hitsBottom = h >= 0.0 && -b - sqrt(max(h, 0.0)) > 0.0;
          if (uRole < 1.5 && hitsBottom) discard;
          if (uRole > 1.5 && !hitsBottom) discard;
        }
        // Four lookups between the half-size texels: a soft blend over their neighbours, so the
        // march's per-pixel grain (twice as coarse at half size) smooths out.
        vec2 uv = gl_FragCoord.xy / uRes;
        vec2 e = 0.5 / (uRes * ${SCALE.toFixed(2)});
        vec4 c = 0.25 * (texture2D(uClouds, uv + vec2(e.x, e.y)) + texture2D(uClouds, uv + vec2(-e.x, e.y))
                       + texture2D(uClouds, uv + vec2(e.x, -e.y)) + texture2D(uClouds, uv - e));
        if (c.a < 0.003) discard;
        gl_FragColor = c;
      }`,
  });
}

export default function Clouds() {
  const below = useRef();
  const outer = useRef();
  const { uniforms, belowMat, outerMat, target, quad, quadCam } = useMemo(() => {
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    const uniforms = {
      uNoise: { value: bakeNoise() }, uSun: { value: SUN_DIR }, uTime: { value: 0 }, uCamDay: { value: 1 }, uRain: { value: 0 },
      uMist: { value: WEATHER.mist }, uFade: { value: 220 }, uClear: { value: 0 },
      uCamPos: { value: new THREE.Vector3() }, uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() },
      uClouds: { value: target.texture }, uRes: { value: new THREE.Vector2(1, 1) },
    };
    const quad = new THREE.Scene();
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), makeMarchMaterial(uniforms));
    m.frustumCulled = false;
    quad.add(m);
    return { uniforms, belowMat: makeShellMaterial(uniforms), outerMat: makeShellMaterial(uniforms), target, quad, quadCam: new THREE.OrthographicCamera() };
  }, []);
  useFrame(({ camera, gl }, dt) => {
    uniforms.uTime.value += dt;
    const r = camera.position.length();
    uniforms.uRain.value = WEATHER.rain;
    // Between the camera and the bird there is never cloud: flying under the clouds, the camera
    // (which trails behind and above) could sit in their base, hiding the bird and the trees by it.
    uniforms.uClear.value = camera.position.distanceTo(VIEW.target) + 3;
    uniforms.uFade.value = 220 + Math.max(0, r - PLANET.radius) * 12;
    uniforms.uCamDay.value = THREE.MathUtils.smoothstep(camera.position.dot(SUN_DIR) / r, -0.25, 0.15);
    // Draw the shell surface the view enters the clouds through, so nearer objects hide them.
    // Inside the layer, both: the top for views up and out, the bottom (its near face) for views down.
    // (Not in the first half metre of it, where the camera would be inside the bottom's oversized mesh.)
    const inLayer = r >= INNER * 1.006 && r < OUTER;
    below.current.visible = r < INNER || inLayer;
    belowMat.side = r < INNER ? THREE.BackSide : THREE.FrontSide;
    below.current.scale.setScalar(inLayer ? 1.004 : 1);
    belowMat.uniforms.uRole.value = inLayer ? 2 : 0;
    outer.current.visible = r >= INNER;
    outerMat.side = r < OUTER ? THREE.BackSide : THREE.FrontSide;
    outerMat.uniforms.uRole.value = inLayer ? 1 : 0;
    // March this frame's clouds (the camera has already moved: the bird's tick runs first).
    gl.getDrawingBufferSize(uniforms.uRes.value);
    const w = Math.max(1, Math.ceil(uniforms.uRes.value.x * SCALE)), h = Math.max(1, Math.ceil(uniforms.uRes.value.y * SCALE));
    if (target.width !== w || target.height !== h) target.setSize(w, h);
    camera.updateMatrixWorld();
    uniforms.uCamPos.value.setFromMatrixPosition(camera.matrixWorld);
    uniforms.uInvProj.value.copy(camera.projectionMatrixInverse);
    uniforms.uCamWorld.value.copy(camera.matrixWorld);
    const prev = gl.getRenderTarget();
    gl.setRenderTarget(target);
    gl.render(quad, quadCam);
    gl.setRenderTarget(prev);
  });
  return (
    <>
      <mesh ref={below} material={belowMat} renderOrder={1} frustumCulled={false} raycast={() => null} userData={{ portalHide: true }}>
        <sphereGeometry args={[INNER, 96, 64]} />
      </mesh>
      <mesh ref={outer} material={outerMat} renderOrder={1} frustumCulled={false} raycast={() => null} userData={{ portalHide: true }}>
        <sphereGeometry args={[OUTER, 96, 64]} />
      </mesh>
    </>
  );
}
