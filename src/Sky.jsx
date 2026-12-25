// Atmosphere and sky: a sky dome whose colour depends on where you stand (day side, sunset,
// night side) and how high you are, a starfield that fades out in daylight, the sun, haze (fog)
// and ambient light that follow the same day/night logic.
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { SUN_DIR, sunDirectionAt, WORLD_TIME, PLANET_RADIUS, SEA, PLANET, MOONS, nearestMoon, rng, randomUnit, WORLDS, WORLD_B, WORLD_C, nearestPortal } from './world.js';
import { GLOW } from './glow.js';
import { WEATHER, rainAt } from './weather.js';

const DOME_RADIUS = 2000;
const STAR_RADIUS = 2500;
// The sun is drawn as part of the far sky: it moves with the camera, so it never shifts against the
// landscape as you fly (that parallax made it look near). Its disc is bigger than before, with a
// soft, slightly darkened edge and a wide faint halo from the air. Only its look changed: the
// sunlight (the directional light below) is exactly as before.
const SUN_DRAW_DISTANCE = 1800; // inside the sky dome
const SUN_RADIUS_DEG = 3.6; // the disc's angular radius
const SUN_TINT = new THREE.Color('#fff6dc'), SUN_TINT_B = new THREE.Color('#ffb84a'); // (the new world's: amber-yellow: user)
const SUN_FAR_B = 0.5; // the new world's sun looks half as wide, as though twice as far away (user)
const SUN_HALO = 16; // the drawn square spans this many disc radii (room for the halo)
const tmpLook = new THREE.Vector3();
function makeSunMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: { uTint: { value: new THREE.Color('#fff6dc') }, uAir: { value: 1 }, uLook: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTint; uniform float uAir; uniform float uLook;
      varying vec2 vUv;
      void main() {
        float r = length(vUv) * ${SUN_HALO.toFixed(1)}; // in disc radii
        float disc = 1.0 - smoothstep(0.9, 1.03, r);
        float limb = 0.72 + 0.28 * sqrt(max(0.0, 1.0 - min(r, 1.0) * min(r, 1.0))); // darker toward the edge
        float halo = (0.22 * exp(-(r - 1.0) * 1.6) + 0.06 * exp(-(r - 1.0) * 0.45)) * step(1.0, r) * uAir;
        // Glare, as a camera sees the sun (stronger the more directly you look: uLook): the disc
        // blown out to white and swollen a little, a crown of many fine short spikes round it, a
        // broad soft blue-white glow washing out the sky near it.
        float a = atan(vUv.y, vUv.x);
        float out1 = max(r - 1.0, 0.0);
        float spikes = 0.5 + 0.5 * sin(a * 23.0 + 1.3) * sin(a * 37.0 + 0.4) * sin(a * 11.0 + 2.1);
        spikes = pow(spikes, 5.0) * exp(-out1 * 1.1) * step(0.9, r);
        float wash = 0.32 * exp(-out1 * 0.33) + 0.5 * exp(-out1 * 2.2);
        float swell = 1.0 - smoothstep(1.0, 1.35, r); // the blown-out core looks bigger than the disc
        vec3 glow = mix(vec3(1.0), vec3(0.8, 0.9, 1.0), smoothstep(1.0, 5.0, r)); // white core, bluish wash
        vec3 col = uTint * (disc * limb * (1.6 + 2.2 * uLook) + halo)
                 + glow * uLook * (swell * 1.5 + spikes * 0.9 + wash);
        float fade = 1.0 - smoothstep(0.75, 1.0, length(vUv)); // no square edge
        gl_FragColor = vec4(col * fade, 1.0);
      }`,
  });
}
const AIR_SCALE_HEIGHT = 70; // m: sky density halves roughly every ~50 m of altitude

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Day factor for a location: 1 = full daylight, 0 = night. */
const daylight = (up) => smoothstep(-0.25, 0.15, up.dot(SUN_DIR));

const NIGHT_HAZE = new THREE.Color('#141c33');
const DAY_HAZE = new THREE.Color('#bfcdd6');
const SUNSET_HAZE = new THREE.Color('#e8936a');
const DAY_HAZE_B = new THREE.Color('#cf6f45'); // the new world's horizon haze: amber red (user)
const NIGHT_SKY_LIGHT = new THREE.Color('#2a3d6b'); // moonlit blue
const SUN_NOON = new THREE.Color('#fff4e2');
const SUN_GOLDEN = new THREE.Color('#ff9548');
const WHITE = new THREE.Color('#ffffff');
const OVERCAST = new THREE.Color('#8b9298'); // rain cloud grey (the wandering rain: weather.js)
// The rain's mist: a darker grey, near the tone of the rained-on land, so it thickens the air
// without bleaching trees and hills white.
const RAIN_MIST = new THREE.Color('#41484c');
// Lightning in the rain: now and then a quick flicker lights the sky, clouds, mist and ground.
// (Players complained that this flicker affects people with epilepsy; the user chose to keep the original,
// 2026-12-19. false turns it off.)
const LIGHTNING = true;
const FLASH_SKY = new THREE.Color('#d8e0f0');
const FLASH_LIGHT = new THREE.Color('#dfe6ff');
// No two strikes alike (user: it was too regular): the wait, the strength, how many flickers (1–3) and
// their spacing are all random. Never more than three flashes in any second (the usual limit for
// people with photosensitive epilepsy): at most 3 to a strike, and STRIKE_GAP between strikes.
const STRIKE_GAP = 1.5; // s at least between strikes…
const STRIKE_MEAN = 5; // …plus a random wait, this long on average (mostly short, now and then long)…
const STRIKE_LONG = 16; // …and this long at most
// (The marsh world's storm: far more of them (user), STRIKE_GAP apart still.)
const STRIKE_MEAN_C = 1.2, STRIKE_LONG_C = 4;
const nextStrike = () => { const c = WORLDS.cam === WORLD_C; return STRIKE_GAP + Math.min(c ? STRIKE_LONG_C : STRIKE_LONG, -(c ? STRIKE_MEAN_C : STRIKE_MEAN) * Math.log(1 - Math.random())); };
export const bolt = { wait: nextStrike(), age: Infinity, beats: [], n: 0 }; // beats: the strike's flickers { at (s), peak, fade (s) }
function strike() {
  bolt.age = 0;
  bolt.n++; // (a new bolt to draw: Lightning.jsx)
  bolt.wait = nextStrike();
  const far = Math.random() < 0.35; // a distant one: fainter and softer
  const strength = far ? 0.2 + 0.25 * Math.random() : 0.6 + 0.4 * Math.random();
  const n = 1 + Math.floor(Math.random() * 3);
  bolt.beats = [];
  for (let i = 0, at = 0; i < n; i++) {
    bolt.beats.push({ at, peak: strength * (i ? 0.3 + 0.6 * Math.random() : 1), fade: (far ? 0.14 : i ? 0.08 : 0.045) * (0.8 + 0.8 * Math.random()) });
    at += 0.09 + 0.17 * Math.random();
  }
}
/** The flash's brightness, age seconds after it struck. */
export function boltGlow(age) {
  if (age > 2) return 0;
  let glow = 0;
  for (const b of bolt.beats) if (age >= b.at) glow = Math.max(glow, b.peak * Math.exp(-(age - b.at) / b.fade));
  return glow < 0.004 ? 0 : glow;
} // dim, about as dark as wet foliage, so fogged trees fade rather than go pale
const MOON_SKY_LIGHT = new THREE.Color('#8ea4d6'); // ambient under a bright moon
const GROUND_BOUNCE = new THREE.Color('#8a9478');
const UNDERWATER = new THREE.Color('#0f4a6b');
const UNDER_UP = new THREE.Vector3();
/** The light at a place (Sky's lightAt, while it's up): for the view through an opening. */
export const LIGHT_AT = { fn: null };
/** Is p (in world w) in the sea: under its surface and over its bed, or in an opening's water, under
 * the island there too (its ground there is the island's top: the channel round and under it, all
 * the way down to the opening's plane, is water)? */
export function inSea(w, p) {
  const r = p.length();
  if (r >= PLANET_RADIUS + SEA) return false;
  if (r > PLANET_RADIUS + w.height(UNDER_UP.copy(p).normalize()) - 0.5) return true;
  const P = nearestPortal(w, p);
  return P.above(p) > -1 && P.across(p) < P.lip * P.scale(P.angle(p));
}
/** The water's murk at p, for the fog: its colour (into out) and density. */
export function seaFog(p, out) {
  out.copy(UNDERWATER).multiplyScalar(0.6 + 0.4 * daylight(UNDER_UP.copy(p).normalize()));
  return 0.07 * (window.fogScale ?? 1); // (fogScale: tests)
}

// The galaxy: a band of stars and glowing gas across the sky, brightest and warmest toward the
// galactic core, split by dark dust lanes.
const GALAXY_POLE = new THREE.Vector3(0.35, 0.62, -0.7).normalize(); // normal of the galactic plane
const GALAXY_CORE = new THREE.Vector3().crossVectors(GALAXY_POLE, new THREE.Vector3(1, 0, 0)).normalize();
// A nebula (user): far from the Milky Way's band, 20° off its pole (70° from the band); night only, as the stars.
const NEBULA = GALAXY_POLE.clone().multiplyScalar(Math.cos(0.35)).addScaledVector(new THREE.Vector3().crossVectors(GALAXY_POLE, GALAXY_CORE), Math.sin(0.35)).normalize();
const NEBULA_R = 0.32; // rad: its spread

function gaussian(r) {
  return Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
}

function makeStars() {
  const r = rng(9001);
  const n = 34000;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const size = new Float32Array(n);
  const v = new THREE.Vector3();
  const c = new THREE.Color();
  const t1 = GALAXY_CORE;
  const t2 = new THREE.Vector3().crossVectors(GALAXY_POLE, t1);
  for (let i = 0; i < n; i++) {
    const kind = r();
    if (kind < 0.3) {
      v.copy(randomUnit(r)); // scattered across the whole sky
    } else {
      // In the band: thin in latitude, and bunched toward the core.
      const core = kind > 0.78;
      const lon = core ? gaussian(r) * 0.45 : r() * Math.PI * 2;
      const lat = gaussian(r) * (core ? 0.13 : r() < 0.5 ? 0.05 : 0.12);
      v.copy(t1).multiplyScalar(Math.cos(lon) * Math.cos(lat))
        .addScaledVector(t2, Math.sin(lon) * Math.cos(lat))
        .addScaledVector(GALAXY_POLE, Math.sin(lat));
    }
    v.normalize().multiplyScalar(STAR_RADIUS).toArray(pos, i * 3);
    // Mostly faint; a few bright ones. Blue-white, white, and warm toward the core.
    const bright = r() ** 7;
    size[i] = 0.75 + bright * 3.8;
    const warm = THREE.MathUtils.clamp(v.dot(t1) / STAR_RADIUS, 0, 1) * 0.5 + r() * 0.5;
    c.setHSL(THREE.MathUtils.lerp(0.6, 0.09, warm * warm), 0.25 + 0.35 * r(), 0.55 + 0.45 * bright + r() * 0.2);
    c.multiplyScalar((0.35 + 0.65 * Math.max(bright * 3, r())) * (1 + 1.0 * bright * bright)); // the brightest catch the bloom
    c.toArray(col, i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  return g;
}

function makeStarMaterial(opacity) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: { uOpacity: opacity, uPixel: { value: 1 }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      uniform float uPixel, uTime;
      attribute vec3 color;
      attribute float aSize;
      varying vec3 vColor;
      void main() {
        // The brightest stars twinkle slightly.
        vColor = color; // steady: no twinkling
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPixel;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = exp(-d * d * 4.0) * uOpacity * uOpacity; // (squared: gone by day, even the brightest)
        gl_FragColor = vec4(pow(vColor, vec3(2.2)) * a * 1.6, a);
      }`,
  });
}

function makeGalaxyMaterial(opacity) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: { uOpacity: opacity, uPole: { value: GALAXY_POLE }, uCore: { value: GALAXY_CORE }, uNeb: { value: NEBULA }, uNebOn: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      uniform vec3 uPole, uCore, uNeb;
      uniform float uNebOn; // (the marsh world's sky only: user)
      varying vec3 vDir;
      float sq(float x) { return x * x; } // (pow of a negative isn't defined)
      float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float noise(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }
      float fbm(vec3 p) {
        float s = 0.0, a = 0.5;
        for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.07; a *= 0.5; }
        return s;
      }
      void main() {
        vec3 d = normalize(vDir);
        float lat = dot(d, uPole);
        // 1 toward the core, 0 opposite. (Held to 0…1: right opposite, rounding took it a hair below 0, and pow
        // of a negative is not a number: one such pixel, spread by the bloom, blacked out the screen.)
        float toCore = clamp(dot(d, uCore) * 0.5 + 0.5, 0.0, 1.0);
        float coreGlow = pow(toCore, 6.0);
        // Wavy band edges, wider around the core.
        float wobble = (fbm(d * 3.0) - 0.5) * 0.12;
        float width = 0.09 + 0.12 * coreGlow;
        float band = exp(-sq((lat + wobble) / width));
        float clouds = fbm(d * 7.0 + 3.1) * 0.72 + fbm(d * 19.0 - 2.3) * 0.38; // big star clouds, fine wisps
        float glow = band * (0.2 + 1.1 * clouds * clouds) * (1.0 + 1.6 * coreGlow);
        glow += exp(-sq(lat / 0.07)) * pow(toCore, 30.0) * 1.2; // the bright bulge
        // Dark dust lanes along the middle of the band.
        float dust = smoothstep(0.42, 0.62, fbm(d * 11.0 + 7.7) + 0.25 * (fbm(d * 27.0 + 1.3) - 0.5)) * exp(-sq((lat - 0.015 + wobble * 0.5) / (width * 0.5)));
        glow *= 1.0 - 0.94 * dust;
        vec3 col = mix(vec3(0.72, 0.8, 1.0), vec3(1.0, 0.78, 0.55), coreGlow) * glow;
        // Glowing gas: rosy knots and faint blue star clouds strung along the band.
        float rose = smoothstep(0.6, 0.78, fbm(d * 13.0 + 5.3)) * band * (1.0 - 0.8 * dust);
        float blue = smoothstep(0.55, 0.75, fbm(d * 5.0 - 9.1)) * band * (1.0 - coreGlow);
        col += vec3(1.0, 0.32, 0.42) * rose * 0.55 + vec3(0.35, 0.55, 1.0) * blue * 0.35;
        // The nebula (user: like the Trifid): a round cloud of glowing pink-red gas, white-pink at its heart,
        // split by three dark lanes of dust running out from the middle; a wispy blue cloud above it.
        // (Worked out only near it.)
        float nd = dot(d, uNeb);
        if (uNebOn > 0.5 && nd > ${Math.cos(NEBULA_R * 2.2).toFixed(4)}) {
          vec3 e1 = normalize(cross(uNeb, vec3(0.0, 1.0, 0.0))), e2 = cross(e1, uNeb);
          vec2 q = vec2(dot(d, e1), dot(d, e2)) / ${NEBULA_R.toFixed(2)}; // (on the sky, in its spreads)
          float f1 = fbm(d * 9.0 + 11.0), f2 = fbm(d * 22.0 - 4.0);
          // The pink-red cloud: round, softly lumpy.
          vec2 qr = q - vec2(0.0, -0.18);
          float em = exp(-dot(qr, qr) / 0.22) * (0.45 + 1.0 * f1);
          vec3 red = mix(vec3(1.0, 0.4, 0.5), vec3(1.0, 0.9, 0.95), smoothstep(0.35, 1.0, em));
          // The blue cloud above: wispy, fainter.
          vec2 qb = q - vec2(0.05, 0.55);
          float bl = exp(-dot(qb * vec2(0.75, 1.1), qb * vec2(0.75, 1.1)) / 0.45) * smoothstep(0.25, 0.75, fbm(d * 6.0 + 3.0) * 0.8 + f2 * 0.35);
          // Three dark lanes out from the middle, wandering, widening as they go; and a scatter of dust.
          float lanes = 0.0;
          for (int i = 0; i < 3; i++) {
            float ang = 1.75 + float(i) * 2.15 + (fbm(d * 5.0 + float(i) * 7.0) - 0.5) * 0.6;
            vec2 dir = vec2(cos(ang), sin(ang));
            float along = dot(qr, dir);
            vec2 side = qr - dir * along;
            float wob = (fbm(d * 16.0 + float(i) * 3.0) - 0.5) * 0.12 * along;
            float wide = (0.012 + 0.035 * max(along, 0.0)) * (0.6 + 0.8 * f2);
            lanes = max(lanes, exp(-sq((length(side) + wob) / wide)) * smoothstep(0.02, 0.1, along) * (1.0 - smoothstep(0.3, 0.65, along)) * (0.55 + 0.6 * f1));
          }
          float dust = 0.55 * lanes + 0.35 * smoothstep(0.55, 0.72, f2) * smoothstep(0.2, 0.6, length(qr));
          vec3 gas = red * em * 1.5 + vec3(0.15, 0.55, 1.0) * bl * 1.7 * (1.0 - 0.6 * smoothstep(0.3, 0.8, em));
          col = col * (1.0 - dust * smoothstep(0.05, 0.4, em + bl)) + gas * (1.0 - dust);
          col += vec3(1.0, 0.95, 0.9) * exp(-dot(qr, qr) / 0.0015) * 1.2; // (the bright star at its heart)
        }
        col *= 0.34 * uOpacity;
        gl_FragColor = vec4(pow(max(col, 0.0), vec3(2.2)) * 3.0, 1.0);
      }`,
  });
}

function Starfield({ opacity }) {
  const geometry = useMemo(makeStars, []);
  const material = useMemo(() => makeStarMaterial(opacity), [opacity]);
  const galaxy = useMemo(() => makeGalaxyMaterial(opacity), [opacity]);
  useFrame(({ clock, gl }) => {
    material.uniforms.uTime.value = clock.elapsedTime;
    galaxy.uniforms.uNebOn.value = WORLDS.cam === WORLD_C ? 1 : 0;
    material.uniforms.uPixel.value = gl.getPixelRatio();
  });
  return (
    <>
      <mesh material={galaxy} renderOrder={-3} frustumCulled={false}>
        <sphereGeometry args={[STAR_RADIUS * 0.98, 64, 32]} />
      </mesh>
      <points geometry={geometry} material={material} renderOrder={-2} frustumCulled={false} />
    </>
  );
}

// The same sky, worked out here for one direction (for the hawk's underside: Hawk.jsx). Keep it in step
// with the shader below. SKY_NOW is what the shader was last given.
const SKY_NOW = { up: new THREE.Vector3(0, 1, 0), density: 1, overcast: 0, grey: new THREE.Color() };
const SPACE = [0.0015, 0.002, 0.004]; // (the black behind it, linear)
const mix1 = (a, b, t) => a + (b - a) * t;
/** The sky's colour (linear) as seen looking along the unit direction dir. */
export function skyColour(dir, out) {
  const { up, density, overcast, grey } = SKY_NOW;
  const sunH = up.dot(SUN_DIR);
  const day = smoothstep(-0.25, 0.15, sunH);
  const sunset = 1 - smoothstep(0, 0.4, Math.abs(sunH + 0.05));
  const toward = Math.max(dir.dot(SUN_DIR), 0);
  const t = Math.pow(1 - Math.min(1, Math.max(0, dir.dot(up))), 3.5);
  const alpha = density * (0.6 + 0.4 * day);
  const c = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const zenith = mix1([0.1, 0.145, 0.29][i], [0.16, 0.38, 0.8][i], day);
    let horizon = mix1([0.17, 0.23, 0.38][i], [0.66, 0.8, 0.95][i], day);
    horizon = mix1(horizon, [1, 0.52, 0.22][i], sunset * (0.35 + 0.65 * toward ** 4));
    let v = mix1(zenith, horizon, t) + [1, 0.85, 0.6][i] * toward ** 48 * 0.55 * (day + sunset);
    v = mix1(v, [grey.r, grey.g, grey.b][i], overcast);
    v = mix1([0.02, 0.07, 0.24][i] * (0.3 + 0.7 * day), v, smoothstep(0, 0.8, density));
    c[i] = mix1(SPACE[i], Math.max(v, 0) ** 2.2, alpha);
  }
  return out.setRGB(c[0], c[1], c[2]);
}

function makeSkyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: {
      uUp: { value: new THREE.Vector3(0, 1, 0) },
      uSun: { value: SUN_DIR.clone() },
      uDensity: { value: 1 },
      uOvercast: { value: 0 }, uGrey: { value: new THREE.Color() },
      uWorldB: { value: 0 },
    },
    vertexShader: `
      varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      uniform vec3 uUp; uniform vec3 uSun; uniform float uDensity; uniform float uOvercast; uniform vec3 uGrey; uniform float uWorldB;
      varying vec3 vWorld;
      void main() {
        vec3 dir = normalize(vWorld - cameraPosition);
        float e = dot(dir, uUp);                       // view elevation
        float sunH = dot(uUp, uSun);                   // sun height at this location
        float day = smoothstep(-0.25, 0.15, sunH);
        float sunset = 1.0 - smoothstep(0.0, 0.4, abs(sunH + 0.05));
        float toward = max(dot(dir, uSun), 0.0);

        vec3 zenith  = mix(vec3(0.10, 0.145, 0.29), vec3(0.16, 0.38, 0.80), day);
        vec3 horizon = mix(vec3(0.17, 0.23, 0.38), mix(vec3(0.66, 0.80, 0.95), vec3(0.86, 0.46, 0.27), uWorldB), day); // (the new world's: amber red)
        horizon = mix(horizon, vec3(1.0, 0.52, 0.22), sunset * (0.35 + 0.65 * pow(toward, 4.0)));
        float t = pow(clamp(1.0 - max(e, 0.0), 0.0, 1.0), 3.5);
        vec3 col = mix(zenith, horizon, t);

        // Sun glow and disc as seen through the air.
        col += vec3(1.0, 0.85, 0.6) * pow(toward, 48.0) * 0.55 * (day + sunset);

        // Overcast (in the wandering rain): a low grey lid over everything.
        col = mix(col, uGrey, uOvercast);

        // Thin upper air reads as deep blue, not grey.
        col = mix(vec3(0.02, 0.07, 0.24) * (0.3 + 0.7 * day), col, smoothstep(0.0, 0.8, uDensity));

        float alpha = uDensity * (0.6 + 0.4 * day);
        // Authored as display colours; the post-processing pipeline expects linear light.
        gl_FragColor = vec4(pow(col, vec3(2.2)), alpha);
      }`,
  });
}

export default function Sky() {
  const { scene } = useThree();
  const starOpacity = useMemo(() => ({ value: 1 }), []);
  const hemi = useRef();
  const dome = useRef();
  const stars = useRef();
  const sun = useRef();
  const sunLight = useRef();
  const moonLight = useRef();
  const skyMaterial = useMemo(makeSkyMaterial, []);
  const sunMaterial = useMemo(makeSunMaterial, []);
  const fog = useMemo(() => new THREE.FogExp2('#a9c8e8', 0.003), []);
  useLayoutEffect(() => { scene.fog = fog; }, [scene, fog]); // (in place before the first frame, so the materials are prepared with it: App.jsx Ready)
  const tmp = useMemo(() => ({ lu: new THREE.Vector3(), lh: new THREE.Color(), up: new THREE.Vector3(), haze: new THREE.Color(), moonDir: new THREE.Vector3(), v: new THREE.Vector3(), c2: new THREE.Vector3(), c: new THREE.Color() }), []);

  // The light where pos is (in world w): the sun's, the moons', the sky's. For the camera each frame,
  // and for the view through an opening, lit as the far side is (its time of day): seen in the window
  // in this side's light, it changed all at once as the camera came through (Portal.jsx).
  const lightAt = (pos, w, camera = null, view = null) => {
    const up = tmp.lu.copy(pos).normalize(), haze = tmp.lh;
    const density = Math.exp(-Math.max(0, pos.length() - (PLANET_RADIUS + SEA)) / AIR_SCALE_HEIGHT);
    const day = daylight(up), sunH = up.dot(SUN_DIR), sunset = 1 - smoothstep(0, 0.4, Math.abs(sunH + 0.05));
    const worldB = w === WORLD_B;
    const rain = camera ? WEATHER.rain : rainAt(pos, WORLD_TIME.t), flash = camera ? WEATHER.flash : LIGHTNING ? boltGlow(bolt.age) * rain : 0;
    if (camera) haze.copy(tmp.haze);
    else {
      haze.copy(NIGHT_HAZE).lerp(worldB ? DAY_HAZE_B : DAY_HAZE, day).lerp(SUNSET_HAZE, sunset * 0.45);
      if (rain > 0) haze.lerp(tmp.c.copy(RAIN_MIST).multiplyScalar(0.4 + 0.6 * day), rain * 0.9);
      if (flash > 0) haze.lerp(FLASH_SKY, flash * 0.75);
    }
    GLOW.night = 1 - day; // (night there: the fireflies, the air's glow)
    // (Its sky, sun and stars, round it.)
    dome.current.position.copy(pos);
    stars.current.position.copy(pos);
    sun.current.position.copy(pos).addScaledVector(SUN_DIR, SUN_DRAW_DISTANCE);
    if (view) sun.current.quaternion.setFromRotationMatrix(view);
    else if (camera) sun.current.quaternion.copy(camera.quaternion);
    const su = skyMaterial.uniforms;
    su.uUp.value.copy(up);
    su.uDensity.value = density;
    su.uWorldB.value = worldB ? 1 : 0;
    su.uOvercast.value = rain * 0.95;
    su.uGrey.value.copy(haze).convertLinearToSRGB();
    starOpacity.value = (1 - density * day * 0.97) * (1 - rain);
    // Sunlight: warm gold near sunrise/sunset, soft white at midday, fading through twilight.
    const sunUp = smoothstep(-0.12, 0.25, sunH);
    sunLight.current.color.copy(SUN_NOON).lerp(SUN_GOLDEN, sunset * 0.85);
    sunLight.current.intensity = THREE.MathUtils.lerp(2.6, 2.6 * (0.35 + 0.65 * sunUp), density) * (1 - 0.8 * rain);
    // Moonlight at night: cool light from wherever the moon is, stronger the fuller it is (lit
    // side toward the planet when it's opposite the sun) and the higher it stands in the sky. Of
    // the two moons, the one giving the more light (they're always on opposite sides, one waxing
    // as the other wanes).
    const { moonDir } = tmp;
    let phase = 0, moonGlow = -1;
    for (const m of MOONS) {
      const dir = tmp.v.copy(m.center).sub(pos).normalize();
      const ph = 0.5 * (1 - tmp.c2.copy(m.center).normalize().dot(SUN_DIR)); // 0 new … 1 full
      const glow = (1 - day) * (0.3 + 0.7 * ph) * smoothstep(-0.15, 0.3, up.dot(dir)); // 0 … 1
      if (glow > moonGlow) { moonGlow = glow; phase = ph; moonDir.copy(dir); }
    }
    moonLight.current.position.copy(moonDir).multiplyScalar(200);
    // Always on (the planet's shadow keeps it off whatever the moon can't see); the sun drowns it by day.
    moonLight.current.intensity = 0.6 * (0.3 + 0.7 * phase);

    // Ambient light from the sky: bright by day; at night a dim blue starlight, lifted to a soft
    // moonlit glow when the moon is up, so the night side is dark but readable.
    const night = 1 - day;
    hemi.current.intensity = THREE.MathUtils.lerp(0.06, 0.03 + 0.55 * day, density) + night * (0.16 + 0.16 * moonGlow); // (the night side's own moonlit glow is in planetShadow.js)
    // (The new world's red haze tints the far distance, not its daylight.)
    hemi.current.color.copy(NIGHT_SKY_LIGHT).lerp(MOON_SKY_LIGHT, moonGlow).lerp(worldB ? tmp.c.copy(DAY_HAZE) : haze, day).lerp(WHITE, 0.3 * day);
    // Point the sky light along the local up where the camera is (the planet is round),
    // with light bouncing up from the ground below.
    hemi.current.position.copy(up);
    hemi.current.groundColor.copy(GROUND_BOUNCE).multiplyScalar(0.15 + 0.85 * day).lerp(SUN_GOLDEN, sunset * 0.15);
    if (rain > 0) hemi.current.color.lerp(tmp.c.copy(OVERCAST).lerp(WHITE, 0.2), rain * 0.7); // flat grey daylight
    if (flash > 0) {
      hemi.current.intensity += 2.4 * flash; // the lightning lights everything from above
      hemi.current.color.lerp(FLASH_LIGHT, flash);
    }

    // On an island moon: it keeps its own air, so it gets daylight's sky light whenever the sun
    // reaches it (whenever it's out of the planet's shadow), whatever the time of day below.
    const MOON = nearestMoon(pos);
    const atMoon = 1 - smoothstep(MOON.reach, MOON.reach + 70, pos.distanceTo(MOON.center));
    if (atMoon > 0) {
      const along = MOON.center.dot(SUN_DIR);
      const off = tmp.v.copy(MOON.center).addScaledVector(SUN_DIR, -along).length();
      const lit = along > 0 ? 1 : smoothstep(PLANET_RADIUS + 40, PLANET_RADIUS + 90, off);
      hemi.current.intensity = THREE.MathUtils.lerp(hemi.current.intensity, 0.06 + 0.5 * lit, atMoon);
      hemi.current.color.lerp(tmp.c.copy(DAY_HAZE).lerp(WHITE, 0.3), atMoon * lit);
      hemi.current.groundColor.lerp(GROUND_BOUNCE, atMoon * lit);
      hemi.current.position.lerp(tmp.v.copy(MOON.Y).applyQuaternion(MOON.quat), atMoon).normalize(); // sky above its planted top
      moonLight.current.intensity *= 1 - atMoon; // (not its own moonlight, shining up out of it)
      GLOW.night *= 1 - atMoon * lit;
    }
  };
  LIGHT_AT.fn = lightAt;
  useEffect(() => () => { LIGHT_AT.fn = null; }, []);

  useFrame(({ camera }, delta) => {
    scene.fog = fog;
    // Move the sun along its orbit; the sky, light and day/night all follow it.
    sunDirectionAt(WORLD_TIME.t);
    skyMaterial.uniforms.uSun.value.copy(SUN_DIR);
    sun.current.position.copy(camera.position).addScaledVector(SUN_DIR, SUN_DRAW_DISTANCE);
    sun.current.quaternion.copy(camera.quaternion); // face the camera
    sunMaterial.uniforms.uTint.value.copy(WORLDS.cam === WORLD_B ? SUN_TINT_B : SUN_TINT);
    sunMaterial.uniforms.uLook.value = THREE.MathUtils.smoothstep(camera.getWorldDirection(tmpLook).dot(SUN_DIR), 0.75, 0.995);
    sun.current.scale.setScalar(2 * SUN_DRAW_DISTANCE * Math.tan((SUN_RADIUS_DEG * Math.PI) / 180) * SUN_HALO * (WORLDS.cam === WORLD_B ? SUN_FAR_B : 1));
    sunLight.current.position.copy(SUN_DIR).multiplyScalar(200);
    const { up, haze } = tmp;
    up.copy(camera.position).normalize();
    const altitude = Math.max(0, camera.position.length() - (PLANET_RADIUS + SEA));
    const density = Math.exp(-altitude / AIR_SCALE_HEIGHT); // 1 at sea level → ~0 in space
    const day = daylight(up);
    const sunH = up.dot(SUN_DIR);
    const sunset = 1 - smoothstep(0, 0.4, Math.abs(sunH + 0.05));

    // Sky dome and stars travel with the camera.
    dome.current.position.copy(camera.position);
    stars.current.position.copy(camera.position);
    skyMaterial.uniforms.uUp.value.copy(up);
    skyMaterial.uniforms.uDensity.value = density;
    SKY_NOW.up.copy(up);
    SKY_NOW.density = density;

    // Stars fade out under a bright sky.
    starOpacity.value = 1 - density * day * 0.97;

    // Haze: sky-coloured, thick near the ground, gone in space.
    const worldB = WORLDS.cam === WORLD_B;
    skyMaterial.uniforms.uWorldB.value = worldB ? 1 : 0;
    haze.copy(NIGHT_HAZE).lerp(worldB ? DAY_HAZE_B : DAY_HAZE, day).lerp(SUNSET_HAZE, sunset * 0.45);
    // The wandering rain (weather.js): overcast, grey and thick with haze.
    const rain = (WEATHER.rain = rainAt(camera.position, WORLD_TIME.t));
    WEATHER.light = 0.25 + 0.75 * day;
    if (rain > 0) haze.lerp(tmp.c.copy(RAIN_MIST).multiplyScalar(0.4 + 0.6 * day), rain * 0.9);
    // Lightning (keeps its rhythm everywhere; only seen in the rain).
    bolt.wait -= Math.min(delta, 0.1);
    bolt.age += Math.min(delta, 0.1);
    if (bolt.wait <= 0) strike();
    const flash = (WEATHER.flash = LIGHTNING ? boltGlow(bolt.age) * rain : 0);
    if (flash > 0) haze.lerp(FLASH_SKY, flash * 0.75);
    // The sky and clouds go the mist's own colour, so far trees and hills fade into it (the sky
    // shader works in display colours, the haze in linear light: convert).
    WEATHER.mist.copy(haze);
    skyMaterial.uniforms.uOvercast.value = rain * 0.95;
    skyMaterial.uniforms.uGrey.value.copy(haze).convertLinearToSRGB();
    SKY_NOW.overcast = rain * 0.95;
    SKY_NOW.grey.copy(skyMaterial.uniforms.uGrey.value);
    starOpacity.value *= 1 - rain;
    fog.color.copy(haze);
    fog.density = 0.0085 * density * (1 + 2.5 * rain);
    // Under the sea surface (and above the seabed): murky blue water.
    // (The camera's own world's ground: PLANET.height is the bird's, and they differ while the bird is
    // past an opening and the camera not yet. In an opening's channel, under its island, it's water too:
    // treated as dry there, the murk lifted as you swam under the island and fell again past it.)
    if (inSea(WORLDS.cam, camera.position)) fog.density = seaFog(camera.position, fog.color);

    // Night where the camera is: the fireflies come out.
    GLOW.night = 1 - day;
    sunMaterial.uniforms.uTint.value.copy(SUN_NOON).lerp(SUN_GOLDEN, sunset * 0.7);
    sunMaterial.uniforms.uAir.value = 0.35 + 0.65 * density; // the halo is the air: faint from space
    // Behind the cloud: no disc, no glare.
    sunMaterial.uniforms.uTint.value.multiplyScalar(1 - rain);
    sunMaterial.uniforms.uLook.value *= 1 - rain;
    lightAt(camera.position, WORLDS.cam, camera);
  });

  return (
    <>
      <group ref={stars}>
        <Starfield opacity={starOpacity} />
      </group>
      <mesh ref={dome} material={skyMaterial} renderOrder={-1} frustumCulled={false}>
        <sphereGeometry args={[DOME_RADIUS, 48, 32]} />
      </mesh>
      {/* The sun itself, visible from space */}
      <mesh ref={sun} material={sunMaterial} renderOrder={0} frustumCulled={false}>
        <planeGeometry args={[1, 1]} />
      </mesh>
      <hemisphereLight ref={hemi} args={['#bcd7ff', '#3a2f28', 0.5]} />
      <directionalLight ref={sunLight} intensity={2.4} color="#fff2dd" />
      <directionalLight ref={moonLight} intensity={0} color="#9fb6ff" />
    </>
  );
}
