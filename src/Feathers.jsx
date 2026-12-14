// Feathers and dust kicked up when the bird hits things. Feathers are small textured cards that
// burst outward, then tumble and flutter slowly down through the air (in space they just drift on)
// and come to rest on the ground or float on the sea. Dust is soft puffs that billow out and fade.
// Splashes: water thrown up when the bird plunges into the sea, and froth spreading on the surface.
// Call emitImpact() / emitCrash() / emitSplash() / emitWake() from the simulation; <Feathers /> draws and moves them.
import { useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { BODIES, PLANET, MOON, SEA, SUN_DIR, ATMOSPHERE_RADIUS, gravityAt, groundFrame, newGroundFrame } from './world.js';

const MAX_FEATHERS = 700;
const MAX_DUST = 90;
const FEATHER_LIFE = 9; // seconds before a feather shrinks away
const DUST_LIFE = 2.6;
const MAX_SPLASH = 500;

/* ---------- Pools (plain objects, reused) ---------- */
const feathers = [];
const dust = [];
let nextFeather = 0;
let nextDust = 0;
for (let i = 0; i < MAX_FEATHERS; i++) {
  feathers.push({
    alive: false, age: 0, life: 0, size: 1, resting: false,
    pos: new THREE.Vector3(), vel: new THREE.Vector3(),
    q: new THREE.Quaternion(), spin: new THREE.Vector3(),
    phase: 0, flutter: 0, color: new THREE.Color(),
  });
}
const splash = [];
let nextSplash = 0;
for (let i = 0; i < MAX_SPLASH; i++) {
  splash.push({ seed: Math.random() * 100, alive: false, froth: false, strength: 1, onMoon: false, age: 0, life: 0, size: 1, grow: 0, pos: new THREE.Vector3(), vel: new THREE.Vector3(), up: new THREE.Vector3() });
}
for (let i = 0; i < MAX_DUST; i++) {
  dust.push({ seed: Math.random() * 100, alive: false, age: 0, life: 0, size: 1, grow: 1, pos: new THREE.Vector3(), vel: new THREE.Vector3() });
}

// Cormorant plumage: mostly near-black and dark bronze-brown, a few paler down feathers.
const TINTS = ['#1c1a18', '#2a241d', '#3b3026', '#4a3b2c', '#15161a', '#7a6a58'].map((c) => new THREE.Color(c));
const rand = (a, b) => a + Math.random() * (b - a);
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();

function randomUnit(out) {
  return out.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize();
}

function spawnFeather(at, normal, carry, power, linger = 1) {
  const f = feathers[nextFeather];
  nextFeather = (nextFeather + 1) % MAX_FEATHERS;
  f.alive = true;
  f.resting = false;
  f.age = 0;
  f.life = FEATHER_LIFE * linger * rand(0.7, 1.15);
  f.size = rand(0.6, 1.25);
  f.pos.copy(at).add(randomUnit(tmpA).multiplyScalar(0.35));
  // Out of the bird in every direction, biased away from what it hit, plus a little of its speed.
  randomUnit(tmpA).addScaledVector(normal, 0.9).normalize();
  f.vel.copy(tmpA).multiplyScalar(power * rand(0.35, 1)).addScaledVector(carry, rand(0.05, 0.25));
  f.q.setFromAxisAngle(randomUnit(tmpB), rand(0, Math.PI * 2));
  f.spin.copy(randomUnit(tmpB)).multiplyScalar(rand(3, 9));
  f.phase = rand(0, Math.PI * 2);
  f.flutter = rand(2.5, 5);
  f.color.copy(TINTS[(Math.random() * TINTS.length) | 0]).multiplyScalar(rand(0.85, 1.15));
}

function spawnDust(at, normal, power) {
  const p = dust[nextDust];
  nextDust = (nextDust + 1) % MAX_DUST;
  p.alive = true;
  p.age = 0;
  p.life = DUST_LIFE * rand(0.7, 1.2);
  p.size = rand(0.45, 1.0);
  p.grow = rand(0.8, 1.8) * (0.6 + power * 0.025);
  // Billow out low along the ground, rising a little.
  randomUnit(tmpA).projectOnPlane(normal).normalize();
  p.pos.copy(at).addScaledVector(tmpA, rand(0, 0.6)).addScaledVector(normal, rand(0, 0.4));
  p.vel.copy(tmpA).multiplyScalar(rand(1.5, 4.5) * (0.5 + power * 0.03)).addScaledVector(normal, rand(0.5, 2));
}

/**
 * A hit that wasn't fatal: feathers fly out, more the harder the hit (none below a light knock).
 * impact: closing speed in m/s; at: the bird's middle; normal: away from what it hit; vel: its velocity.
 */
export function emitImpact(impact, at, normal, vel, { light = 9, full = 20 } = {}) {
  if (impact <= light) return;
  const t = Math.min(1, (impact - light) / (full - light));
  const n = Math.round(4 + t * t * 40);
  for (let i = 0; i < n; i++) spawnFeather(at, normal, vel, 2 + t * 6);
  if (t > 0.4) for (let i = 0, m = Math.round(t * 6); i < m; i++) spawnDust(at, normal, impact);
}

/** A fatal crash: the bird bursts into a cloud of dust and a big plume of feathers. */
export function emitCrash(at, normal, vel) {
  const impact = Math.min(vel.length(), 80);
  // Most burst out; a slower share drifts down round the crater and stays a while.
  for (let i = 0; i < 240; i++) spawnFeather(at, normal, vel, (i % 3 ? 4 : 1.5) + Math.min(impact, 40) * (i % 3 ? 0.25 : 0.08), 3);
  for (let i = 0; i < 60; i++) spawnDust(at, normal, impact);
}

function spawnSplash(at, up, froth) {
  const p = splash[nextSplash];
  nextSplash = (nextSplash + 1) % MAX_SPLASH;
  p.alive = true;
  p.froth = froth;
  p.onMoon = false;
  p.age = 0;
  p.pos.copy(at);
  p.up.copy(up);
  return p;
}
function spawnFroth(at, up, spread, size, life = 4, strength = 1) {
  const p = spawnSplash(at, up, true);
  randomUnit(tmpA).projectOnPlane(up).normalize();
  p.pos.addScaledVector(tmpA, rand(0, 0.5) * spread).addScaledVector(up, 0.06);
  p.vel.copy(tmpA).multiplyScalar(rand(0.4, 1.8) * spread);
  p.life = life * rand(0.75, 1.35);
  p.size = size * rand(0.6, 1.2);
  p.grow = rand(0.6, 1.4);
  p.strength = strength;
  return p;
}

/**
 * Plunging into the sea: a crown of spray thrown up and out that rains back down, and froth
 * spreading on the water. at: the point on the surface; up: out of the water; speed: how fast in (m/s).
 */
export function emitSplash(at, up, speed) {
  const k = Math.min(1.8, 0.45 + speed / 22);
  for (let i = 0, n = Math.round(90 + 110 * k); i < n; i++) {
    const p = spawnSplash(at, up, false);
    randomUnit(tmpA).projectOnPlane(up).normalize();
    const column = i % 4 === 0; // a share goes nearly straight up, the rest out in a crown
    p.pos.addScaledVector(tmpA, rand(0, 0.35));
    p.vel.copy(tmpA).multiplyScalar(rand(0.3, column ? 0.8 : 3.2) * k).addScaledVector(up, rand(column ? 5 : 2.5, column ? 9 : 6) * k);
    p.life = 4;
    p.size = rand(0.06, 0.16) * (0.8 + 0.3 * k);
  }
  for (let i = 0, n = Math.round(10 + 8 * k); i < n; i++) spawnFroth(at, up, 0.5 + 0.5 * k, 0.6 + 0.3 * k, 3.5, 0.6);
}

/**
 * Swimming on the water: a loose collar of froth round the bird, and a short trail of it behind
 * as it paddles along. Call every frame while it floats. at: the bird on the surface; up: out of
 * the water; vel: its velocity; dt: the frame time.
 */
const wake = { collar: 0, trail: 0 };
// onMoon: on the island's pond, where the froth must ride along with the moon (vel is then relative to it).
export function emitWake(at, up, vel, dt, onMoon = false) {
  wake.collar += dt * 14; // (also while still: a froth ring round the floating bird)
  for (; wake.collar >= 1; wake.collar--) {
    const p = spawnFroth(at, up, 0.25, 0.55, 1.6, 0.7);
    p.onMoon = onMoon;
    randomUnit(tmpA).projectOnPlane(up).normalize();
    p.pos.copy(at).addScaledVector(tmpA, rand(0.3, 0.45)).addScaledVector(up, 0.05); // round the body, not under it
    p.vel.copy(tmpA).multiplyScalar(rand(0.05, 0.2));
  }
  const speed = tmpB.copy(vel).projectOnPlane(up).length();
  if (speed < 0.3) return;
  wake.trail += dt * (4 + 6 * speed);
  for (; wake.trail >= 1; wake.trail--) {
    const back = tmpB.copy(vel).projectOnPlane(up).normalize().negate();
    const side = tmpC.copy(back).cross(up);
    const p = spawnFroth(at, up, 0, 0.45, 0.6, 0.45); // short-lived and faint: a metre or two of trail
    p.onMoon = onMoon;
    p.pos.copy(at).addScaledVector(back, rand(0.2, 0.45)).addScaledVector(side, rand(-0.06, 0.06)).addScaledVector(up, 0.05); // a narrow, straight stream
    p.vel.copy(side).multiplyScalar(rand(-0.06, 0.06)); // hardly spreading
  }
}

/* ---------- Textures ---------- */
export function featherTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const g = c.getContext('2d');
  // The vane: a long leaf shape, slightly asymmetric, with a few splits in its edge.
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.moveTo(32, 6);
  g.bezierCurveTo(54, 30, 52, 88, 34, 118);
  g.lineTo(30, 118);
  g.bezierCurveTo(14, 90, 10, 34, 32, 6);
  g.fill();
  g.globalCompositeOperation = 'destination-out';
  g.lineWidth = 1.6;
  for (const [x, y, dx, dy] of [[47, 44, -9, 6], [16, 58, 8, 7], [48, 74, -8, 8], [14, 86, 7, 6]]) {
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + dx, y + dy);
    g.stroke();
  }
  // Barbs: faint diagonal streaks, darker toward the tip.
  g.globalCompositeOperation = 'source-atop';
  const shade = g.createLinearGradient(0, 0, 0, 128);
  shade.addColorStop(0, 'rgba(0,0,0,0.25)');
  shade.addColorStop(1, 'rgba(255,255,255,0.1)');
  g.fillStyle = shade;
  g.fillRect(0, 0, 64, 128);
  g.strokeStyle = 'rgba(0,0,0,0.18)';
  g.lineWidth = 1;
  for (let y = 14; y < 116; y += 5) {
    g.beginPath();
    g.moveTo(32, y);
    g.lineTo(52, y - 9);
    g.moveTo(32, y);
    g.lineTo(12, y - 9);
    g.stroke();
  }
  // The shaft, pale, running past the vane as a quill.
  g.globalCompositeOperation = 'source-over';
  g.strokeStyle = '#d8d0c0';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(32, 8);
  g.quadraticCurveTo(33, 70, 32, 126);
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeDustMaterial(day = [0.6, 0.54, 0.44], night = [0.05, 0.06, 0.09], lumpy = 1) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uScale: { value: 400 }, uSun: { value: SUN_DIR }, uLump: { value: lumpy }, uDay: { value: new THREE.Vector3(...day) }, uNight: { value: new THREE.Vector3(...night) } },
    vertexShader: `
      attribute float aSize; attribute float aAlpha; attribute float aSeed;
      uniform float uScale; uniform vec3 uSun;
      varying float vAlpha; varying float vLight; varying float vSeed;
      void main() {
        vSeed = aSeed;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = aSize * uScale / max(-mv.z, 0.1);
        vAlpha = aAlpha;
        // Dust is lit by the sun where it is: bright by day, dim and bluish at night.
        vec3 w = (modelMatrix * vec4(position, 1.0)).xyz;
        vLight = smoothstep(-0.25, 0.2, dot(normalize(w), uSun));
      }`,
    fragmentShader: `
      uniform vec3 uDay, uNight; uniform float uLump;
      varying float vAlpha; varying float vLight; varying float vSeed;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        // A lumpy, billowing outline instead of a perfect disc.
        float ang = atan(p.y, p.x);
        float lump = 1.0 - uLump * (0.22 - 0.12 * sin(ang * 3.0 + vSeed) - 0.1 * sin(ang * 5.0 - vSeed * 1.7));
        float r2 = dot(p, p) / (lump * lump);
        if (r2 > 1.0) discard;
        float a = vAlpha * (1.0 - r2) * (1.0 - r2);
        // Lit from above: paler on top, shadowed underneath (gl_PointCoord.y runs downward).
        float shade = 0.75 + 0.35 * (1.0 - gl_PointCoord.y) + 0.1 * sin(vSeed * 7.0);
        vec3 col = mix(uNight, uDay * shade, vLight);
        gl_FragColor = vec4(pow(col, vec3(2.2)), a); // display → linear colour
      }`,
  });
}

/* ---------- Simulation and drawing ---------- */
const dummy = new THREE.Object3D();
const flutterQ = new THREE.Quaternion();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

const featherGF = newGroundFrame();
const moonLast = new THREE.Vector3();
const moonLastQ = new THREE.Quaternion();
const moonTurn = new THREE.Quaternion();
const moonInv = new THREE.Quaternion();
let moonSeen = false;
function groundAt(p) {
  // Highest ground under p over all bodies (the sea counts as ground for a feather: it floats).
  // Measured the way each body's ground is (the island moon isn't a ball: see groundFrame).
  let best = null;
  for (const b of BODIES) {
    const gf = groundFrame(b, p, featherGF);
    let gr = gf.ground;
    if (b === PLANET) gr = Math.max(gr, PLANET.radius + SEA);
    if (gf.r < gr + 0.03) best = { o: gf.origin.clone(), gr, n: gf.dir.clone() };
  }
  return best;
}

export default function Feathers() {
  const { camera, size } = useThree();
  const featherMat = useMemo(
    () => new THREE.MeshLambertMaterial({ map: featherTexture(), alphaTest: 0.5, side: THREE.DoubleSide }),
    [],
  );
  // Built here (not in JSX) so the per-feather colours exist before the first draw.
  const im = useMemo(() => {
    const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.2, 0.55), featherMat, MAX_FEATHERS);
    for (let i = 0; i < MAX_FEATHERS; i++) {
      m.setMatrixAt(i, ZERO);
      m.setColorAt(i, TINTS[0]);
    }
    m.frustumCulled = false;
    m.raycast = () => null;
    return m;
  }, [featherMat]);
  const dustMat = useMemo(makeDustMaterial, []);
  const dustGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_DUST * 3), 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(MAX_DUST), 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(MAX_DUST), 1));
    g.setAttribute('aSeed', new THREE.BufferAttribute(Float32Array.from(dust, (p) => p.seed), 1));
    return g;
  }, []);

  const splashMat = useMemo(() => makeDustMaterial([0.9, 0.93, 0.95], [0.1, 0.12, 0.16], 0), []);
  // Froth: flat bubbly patches lying on the water (not puffs, which read as smoke).
  const froth = useMemo(() => {
    const g = new THREE.PlaneGeometry(1, 1);
    g.setAttribute('aAlpha', new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPLASH), 1));
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from(splash, (p) => p.seed), 1));
    g.setAttribute('aLight', new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPLASH), 1)); // sunlit 0 … 1 (set per patch)
    // Where the patch is in a frame fixed to the water (the planet's, or the island moon's), so its
    // foam pattern stays put on the water and overlapping patches share one pattern, as at the shore.
    g.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPLASH * 3), 3));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: `
        attribute float aAlpha; attribute float aSeed; attribute float aLight; attribute vec3 aOrigin;
        varying vec2 vUv; varying float vAlpha; varying float vLight; varying vec3 vQ;
        void main() {
          float a = aSeed * 1.7;
          vUv = mat2(cos(a), -sin(a), sin(a), cos(a)) * (uv - 0.5) + 0.5; // each patch turned its own way
          vAlpha = aAlpha;
          vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vec4 c = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          vQ = aOrigin + (w.xyz - c.xyz);
          vLight = aLight;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: `
        uniform float uTime;
        varying vec2 vUv; varying float vAlpha; varying float vLight; varying vec3 vQ;
        float fHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float fNoise(vec3 p) {
          vec3 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(fHash(i), fHash(i + vec3(1, 0, 0)), f.x), mix(fHash(i + vec3(0, 1, 0)), fHash(i + vec3(1, 1, 0)), f.x), f.y),
                     mix(mix(fHash(i + vec3(0, 0, 1)), fHash(i + vec3(1, 0, 1)), f.x), mix(fHash(i + vec3(0, 1, 1)), fHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
        }
        void main() {
          // Like the foam line at the shore (Planet.jsx): solid white with a crisp, ragged edge (the
          // same drifting noise, fixed to the water, so overlapping wisps run together into one
          // streak). As a wisp fades its solid core shrinks, so the trail thins and trails off
          // instead of turning to haze.
          float r = length(vUv - 0.5) * 2.0;
          float n = fNoise(vQ * 2.5 + uTime * 0.2) * 0.6 + fNoise(vQ * 0.8 - uTime * 0.1) * 0.4;
          float v = (1.0 - r) * clamp(vAlpha * 3.5, 0.0, 1.0) + (n - 0.5) * 0.6;
          float a = smoothstep(0.42, 0.5, v) * 0.9;
          if (a < 0.01) discard;
          vec3 col = mix(vec3(0.1, 0.12, 0.15), vec3(0.93, 0.96, 0.96), vLight);
          gl_FragColor = vec4(pow(col, vec3(2.2)), a);
        }`,
    });
    const m = new THREE.InstancedMesh(g, mat, MAX_SPLASH);
    for (let i = 0; i < MAX_SPLASH; i++) m.setMatrixAt(i, ZERO);
    m.frustumCulled = false;
    m.raycast = () => null;
    m.renderOrder = 4;
    return m;
  }, []);
  const splashGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_SPLASH * 3), 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(MAX_SPLASH), 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(MAX_SPLASH), 1));
    g.setAttribute('aSeed', new THREE.BufferAttribute(Float32Array.from(splash, (p) => p.seed), 1));
    return g;
  }, []);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);

    for (let i = 0; i < MAX_FEATHERS; i++) {
      const f = feathers[i];
      if (!f.alive) {
        im.setMatrixAt(i, ZERO);
        continue;
      }
      f.age += dt;
      if (f.age > f.life) {
        f.alive = false;
        im.setMatrixAt(i, ZERO);
        continue;
      }
      if (!f.resting) {
        const inAir = f.pos.length() < ATMOSPHERE_RADIUS;
        gravityAt(f.pos, tmpA);
        if (inAir) {
          // Light and draggy: a feather falls slowly (about 1 m/s), rocking side to side as it goes.
          f.vel.addScaledVector(tmpA, dt * 0.45);
          f.vel.multiplyScalar(Math.exp(-3.2 * dt));
          const down = tmpB.copy(tmpA).normalize();
          tmpC.set(down.y, down.z, down.x).cross(down).normalize(); // a sideways direction
          f.pos.addScaledVector(tmpC, Math.sin(f.age * f.flutter + f.phase) * 0.9 * dt);
          f.spin.multiplyScalar(Math.exp(-0.6 * dt));
        } else {
          f.vel.addScaledVector(tmpA, dt); // no air in space: it just coasts and falls
        }
        f.pos.addScaledVector(f.vel, dt);
        const w = f.spin.length();
        if (w > 1e-3) f.q.premultiply(flutterQ.setFromAxisAngle(tmpB.copy(f.spin).divideScalar(w), w * dt));
        const hit = groundAt(f.pos);
        if (hit) {
          // Land and lie flat on the ground (or float on the sea).
          f.pos.copy(hit.o).addScaledVector(hit.n, hit.gr + 0.02);
          f.resting = true;
          f.vel.set(0, 0, 0);
          f.q.setFromUnitVectors(tmpA.set(0, 0, 1), hit.n).multiply(flutterQ.setFromAxisAngle(tmpA.set(0, 0, 1), f.phase));
        }
      }
      // Shrink away at the end of its life.
      const s = f.size * Math.min(1, (f.life - f.age) / 1.2, f.age * 12 + 0.2);
      dummy.position.copy(f.pos);
      dummy.quaternion.copy(f.q);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      im.setColorAt(i, f.color);
    }
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;

    const pos = dustGeo.attributes.position.array;
    const sz = dustGeo.attributes.aSize.array;
    const al = dustGeo.attributes.aAlpha.array;
    for (let i = 0; i < MAX_DUST; i++) {
      const p = dust[i];
      if (p.alive) {
        p.age += dt;
        if (p.age > p.life) p.alive = false;
      }
      if (!p.alive) {
        al[i] = 0;
        sz[i] = 0;
        continue;
      }
      p.vel.multiplyScalar(Math.exp(-2.4 * dt));
      p.pos.addScaledVector(p.vel, dt);
      const t = p.age / p.life;
      pos[i * 3] = p.pos.x;
      pos[i * 3 + 1] = p.pos.y;
      pos[i * 3 + 2] = p.pos.z;
      sz[i] = p.size * (1 + p.grow * Math.sqrt(t) * 1.6);
      al[i] = 0.38 * Math.min(1, t * 10) * (1 - t) * (1 - t);
    }
    dustGeo.attributes.position.needsUpdate = true;
    dustGeo.attributes.aSize.needsUpdate = true;
    dustGeo.attributes.aAlpha.needsUpdate = true;
    // Splash: drops fly and fall back into the sea (leaving a little froth); froth drifts and fades.
    {
      const pos = splashGeo.attributes.position.array;
      const sz = splashGeo.attributes.aSize.array;
      const al = splashGeo.attributes.aAlpha.array;
      const seaR = PLANET.radius + SEA;
      // The island moon is lit unless it is in the planet's shadow (as in Sky.jsx).
      const along = MOON.center.dot(SUN_DIR);
      const moonLit = along > 0 ? 1 : THREE.MathUtils.smoothstep(tmpB.copy(MOON.center).addScaledVector(SUN_DIR, -along).length(), PLANET.radius + 40, PLANET.radius + 90);
      // The moon's move and turn since last frame: froth on its pond is carried along.
      moonTurn.copy(MOON.quat).multiply(moonLastQ.invert());
      moonInv.copy(MOON.quat).invert();
      const moonMoved = moonSeen;
      moonSeen = true;
      for (let i = 0; i < MAX_SPLASH; i++) {
        const p = splash[i];
        if (p.alive) {
          p.age += dt;
          if (p.age > p.life) p.alive = false;
        }
        if (p.alive && p.onMoon && moonMoved) {
          p.pos.sub(moonLast).applyQuaternion(moonTurn).add(MOON.center);
          p.up.applyQuaternion(moonTurn);
          p.vel.applyQuaternion(moonTurn);
        }
        if (p.alive && !p.froth) {
          gravityAt(p.pos, tmpA);
          p.vel.addScaledVector(tmpA, dt).multiplyScalar(Math.exp(-0.4 * dt));
          p.pos.addScaledVector(p.vel, dt);
          if (p.pos.length() < seaR && p.vel.dot(p.up) < 0) {
            p.alive = false;
            if (Math.random() < 0.1) spawnFroth(tmpB.copy(p.pos).setLength(seaR), p.up, 0.3, 0.25, 2.5, 0.5);
          }
        } else if (p.alive) {
          p.vel.multiplyScalar(Math.exp(-0.9 * dt));
          p.pos.addScaledVector(p.vel, dt);
        }
        const fa = froth.geometry.attributes.aAlpha.array;
        if (!p.alive || p.froth) {
          al[i] = 0;
          sz[i] = 0;
          if (!p.alive) {
            fa[i] = 0;
            froth.setMatrixAt(i, ZERO);
            continue;
          }
        }
        const t = p.age / p.life;
        if (p.froth) {
          // Lying flat on the water, spreading out as it thins.
          dummy.position.copy(p.pos);
          dummy.quaternion.setFromUnitVectors(tmpA.set(0, 0, 1), p.up);
          dummy.scale.setScalar(p.size * (1 + p.grow * Math.sqrt(t)) * 1.6);
          dummy.updateMatrix();
          froth.setMatrixAt(i, dummy.matrix);
          fa[i] = 0.9 * p.strength * Math.min(1, t * 8) * (1 - t) ** 1.3;
          // Sunlit? On the planet, by where it is; on the island moon, whether the moon is in sunlight.
          if (p.onMoon) tmpA.copy(p.pos).sub(MOON.center).applyQuaternion(moonInv);
          else tmpA.copy(p.pos);
          tmpA.toArray(froth.geometry.attributes.aOrigin.array, i * 3);
          froth.geometry.attributes.aLight.array[i] = p.onMoon ? moonLit : THREE.MathUtils.smoothstep(tmpA.copy(p.pos).normalize().dot(SUN_DIR), -0.25, 0.2);
          continue;
        }
        froth.setMatrixAt(i, ZERO);
        fa[i] = 0;
        pos[i * 3] = p.pos.x;
        pos[i * 3 + 1] = p.pos.y;
        pos[i * 3 + 2] = p.pos.z;
        sz[i] = p.size;
        al[i] = 0.85 * Math.min(1, (p.life - p.age) * 2);
      }
      moonLast.copy(MOON.center);
      moonLastQ.copy(MOON.quat);
      splashGeo.attributes.position.needsUpdate = true;
      splashGeo.attributes.aSize.needsUpdate = true;
      splashGeo.attributes.aAlpha.needsUpdate = true;
      froth.instanceMatrix.needsUpdate = true;
      froth.geometry.attributes.aAlpha.needsUpdate = true;
      froth.geometry.attributes.aLight.needsUpdate = true;
      froth.geometry.attributes.aOrigin.needsUpdate = true;
      froth.material.uniforms.uTime.value += dt;
    }
    // Point size in pixels for a puff 1 m across at 1 m: half the screen height over tan(fov/2).
    dustMat.uniforms.uScale.value = size.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    splashMat.uniforms.uScale.value = dustMat.uniforms.uScale.value;
  });

  return (
    <>
      <primitive object={im} />
      <points geometry={dustGeo} material={dustMat} frustumCulled={false} raycast={() => null} renderOrder={3} />
      <primitive object={froth} />
      <points geometry={splashGeo} material={splashMat} frustumCulled={false} raycast={() => null} renderOrder={4} />
    </>
  );
}
