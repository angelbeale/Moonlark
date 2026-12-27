// Fish (user 2026-12-26: first the rock planet's, then every planet's, "if they don't make much difference"): schools of small silver fish, sardine-like, swimming together
// in its sea. Each school roams as one, keeping to water deep enough now and a while ahead in the tide (as
// the mosasaur does); each fish keeps with its school: near its fellows but not touching, going their way.
// They burst apart from the bird in the water and from the mosasaur, and gather again after.
// One instanced mesh for them all; its tail beats in the vertex shader. Schools far from the camera only
// travel (their fish moved with them, not worked out one by one).
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PLANET, SEA, WORLDS, WORLD_D, WORLD_TIME, rng } from './world.js';
import { THREAT } from './threats.js';
import { MOSA } from './Mosasaur.jsx';
import { LIGHT } from './quality.js';

const SCHOOLS = 7, PER = LIGHT ? 150 : 250; // (user: much bigger schools; phones fewer)
const LEN = 0.5; // m: a sardine's, as big again as the bird is (Bird.jsx SCALE 3), and a little more (user)
const DEEP_MIN = 2.5; // m of water a school keeps to, now and TIDE_AHEAD s on
const TIDE_AHEAD = 20;
const BAND = 3.5; // m: the deepest a fish goes under the surface (near it, as sardines school; clear of the openings' windows, 16 m down)
const CRUISE = 1.6, BURST = 6.5; // m/s
const SPREAD = 6; // m: the school's reach round its middle (a flat shoal: the water's band keeps it thin)
const NEAR = 0.8; // m: fellows closer than this push apart
const MID_EVERY = 3; // frames: schools farther than ACTIVE but in sight, worked out this seldom (with the time between)
const BIRD_FRIGHT = 7, MOSA_FRIGHT = 18; // m
const ACTIVE = 160; // m from the camera: its fish worked out one by one
const R = PLANET.radius;

// (W: the world whose fish are being worked out: its sea is the tide's, or still.)
let W = WORLD_D;
const seaAt = (d, t = WORLD_TIME.t) => (W.tide ? W.tide(d, t) : SEA);
const depthAt = (d, t = WORLD_TIME.t) => seaAt(d, t) - W.height(d);
const wetAt = (d) => (W.tide ? Math.min(depthAt(d), depthAt(d, WORLD_TIME.t + TIDE_AHEAD)) : depthAt(d));
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _up = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _x = new THREE.Vector3(), _z = new THREE.Vector3();
const ahead = (p, h, dist, out) => out.copy(p).normalize().multiplyScalar(R).addScaledVector(h, dist).normalize();

/** The fish: a slim body, deeper than wide, a forked tail, a fin on its back; dark blue-green above, silver below. */
function fishGeometry() {
  const pos = [], col = [], idx = [];
  const back = new THREE.Color(0.05, 0.14, 0.16), side = new THREE.Color(0.55, 0.6, 0.62), belly = new THREE.Color(0.85, 0.87, 0.88);
  const RINGS = 9, AROUND = 8;
  // Along it: z from the nose (+L/2) to the tail's root (-0.32 L).
  for (let i = 0; i <= RINGS; i++) {
    const t = i / RINGS, z = LEN * (0.5 - 0.82 * t);
    const r = LEN * 0.085 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.06 + t * 0.94)), 0.75) * (1 - 0.55 * t * t);
    for (let j = 0; j < AROUND; j++) {
      const a = (j / AROUND) * Math.PI * 2, y = Math.cos(a), x = Math.sin(a);
      pos.push(x * r * 0.55, y * r * 1.15, z);
      const c = y > 0.3 ? back.clone().lerp(side, (1 - y) / 0.7 * 0.6) : side.clone().lerp(belly, Math.min(1, (0.3 - y) / 0.9));
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < RINGS; i++) for (let j = 0; j < AROUND; j++) {
    const a = i * AROUND + j, b = i * AROUND + ((j + 1) % AROUND), c = a + AROUND, d = b + AROUND;
    idx.push(a, c, b, b, c, d);
  }
  // Nose and tail-root caps.
  const tip = (z, ring, flip) => {
    const k = pos.length / 3; pos.push(0, 0, z); col.push(0.4, 0.45, 0.47);
    for (let j = 0; j < AROUND; j++) { const a = ring * AROUND + j, b = ring * AROUND + ((j + 1) % AROUND); flip ? idx.push(k, a, b) : idx.push(k, b, a); }
  };
  tip(LEN * 0.53, 0, false);
  tip(LEN * -0.34, RINGS, true);
  // The tail: two blades forking from its root; the back fin.
  const fin = (pts, c) => { const k = pos.length / 3; for (const p of pts) { pos.push(...p); col.push(c.r, c.g, c.b); } idx.push(k, k + 1, k + 2, k, k + 2, k + 1); };
  const tz = LEN * -0.3, tc = new THREE.Color(0.18, 0.24, 0.26);
  fin([[0, 0, tz], [0, LEN * 0.14, LEN * -0.52], [0, LEN * 0.02, LEN * -0.42]], tc);
  fin([[0, 0, tz], [0, LEN * -0.02, LEN * -0.42], [0, LEN * -0.14, LEN * -0.52]], tc);
  fin([[0, LEN * 0.09, LEN * 0.08], [0, LEN * 0.15, LEN * -0.02], [0, LEN * 0.08, LEN * -0.1]], back);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Silver, softly sheened; the body sways and the tail beats harder toward the back, faster at speed. */
function fishMaterial(uTime, tide, fade) {
  // (A soft sheen: shinier, they glinted like sparks at night (no twinkling: user).)
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.15, roughness: 0.6, side: THREE.DoubleSide, transparent: true });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.uniforms.uTideC = tide.uTideC;
    shader.uniforms.uTideR = tide.uTideR;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nattribute vec2 aBeat; // (its phase, how fast it beats)\nvarying vec3 vFishW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n      vFishW = ( modelMatrix * instanceMatrix * vec4( transformed, 1.0 ) ).xyz;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        float back = clamp( ( ${(LEN * 0.3).toFixed(3)} - position.z ) / ${(LEN * 0.85).toFixed(3)}, 0.0, 1.0 );
        transformed.x += sin( aBeat.x + uTime * aBeat.y - position.z * ${(9 / LEN).toFixed(2)} ) * ${(LEN * 0.13).toFixed(3)} * back * back;
      }`);
    // (Seen from over the water, through it: they fade into it the deeper they are, the water's own dark
    // blue-green; drawn after the water, which would otherwise hide them altogether over deep water, its
    // colour worked out from the ground's depth, not theirs.)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uTideC;\nuniform float uTideR;\nvarying vec3 vFishW;')
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
      if ( length( cameraPosition - uTideC ) > uTideR ) {
        float dep = max( 0.0, uTideR - length( vFishW - uTideC ) );
        gl_FragColor.rgb = mix( gl_FragColor.rgb, vec3( ${fade.map((x) => x.toFixed(3)).join(', ')} ), 1.0 - exp( -dep / 2.6 ) );
        gl_FragColor.a = 0.9 * exp( -dep / 4.0 );
      }`);
  };
  return mat;
}

/** Spots far apart in deep water, a school's start each. */
function startSpots(r) {
  const spots = [], d = new THREE.Vector3();
  for (let tries = 0; tries < 4000 && spots.length < SCHOOLS; tries++) {
    d.set(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1);
    if (d.lengthSq() > 1 || d.lengthSq() < 1e-4) continue;
    d.normalize();
    if (wetAt(d) < DEEP_MIN + 3) continue;
    if (spots.some((s) => s.dot(d) > Math.cos(45 / R))) continue;
    spots.push(d.clone());
  }
  return spots;
}

/** The way to turn a school: the most water some way ahead, nearest the wish. */
function wetHeading(p, wish, out) {
  _up.copy(p).normalize();
  const side = _c.crossVectors(_up, wish).normalize();
  let best = -Infinity;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    _d.copy(wish).multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a)).normalize();
    const w = Math.min(wetAt(ahead(p, _d, 6, _a)), wetAt(ahead(p, _d, 14, _a)));
    const score = Math.min(w, DEEP_MIN + 3) * 2 + Math.cos(a) * 3;
    if (score > best) { best = score; out.copy(_d); }
  }
  return out;
}

/** The sea's surface and floor round there (m from the planet's middle), and where a fish may swim between. */
function band(d) {
  const sea = R + seaAt(d), floor = R + W.height(d);
  return [Math.max(floor + 0.5, sea - BAND), sea - 0.45];
}

/** A school's fish, a step on: toward its middle, its way, apart from close fellows (found by cells of
 * NEAR), from danger fast; kept in the water's band there. */
const _cells = new Map();
function stepFish(S, dt, threats) {
  const lo = S.lo, hi = S.hi, F = S.fish;
  _cells.clear();
  const key = (p) => (Math.floor(p.x / NEAR) * 73856093) ^ (Math.floor(p.y / NEAR) * 19349663) ^ (Math.floor(p.z / NEAR) * 83492791);
  for (const f of F) { const k = key(f.pos); let c = _cells.get(k); if (!c) _cells.set(k, (c = [])); c.push(f); }
  for (const f of F) {
    const steer = _a.subVectors(S.mid, f.pos).multiplyScalar(0.9 / SPREAD);
    steer.addScaledVector(S.heading, S.speed * 0.8).addScaledVector(f.vel, -0.8);
    { const r = f.pos.length(); steer.addScaledVector(_up.copy(f.pos).divideScalar(r), ((lo + hi) / 2 - r) * 0.8); } // (toward the band's middle: held only at its edges, they lay in two flat sheets there)
    const cx = Math.floor(f.pos.x / NEAR), cy = Math.floor(f.pos.y / NEAR), cz = Math.floor(f.pos.z / NEAR);
    for (let ix = -1; ix <= 1; ix++) for (let iy = -1; iy <= 1; iy++) for (let iz = -1; iz <= 1; iz++) {
      const c = _cells.get(((cx + ix) * 73856093) ^ ((cy + iy) * 19349663) ^ ((cz + iz) * 83492791));
      if (!c) continue;
      for (const o of c) {
        if (o === f) continue;
        const dx = f.pos.x - o.pos.x, dy = f.pos.y - o.pos.y, dz = f.pos.z - o.pos.z, q = dx * dx + dy * dy + dz * dz;
        if (q < NEAR * NEAR && q > 1e-6) { const l = Math.sqrt(q), w = ((NEAR - l) / NEAR) * 6 / l; steer.x += dx * w; steer.y += dy * w; steer.z += dz * w; }
      }
    }
    let scare = 0;
    for (const [p, reach] of threats) {
      const dd = f.pos.distanceTo(p);
      if (dd < reach) { const w = 1 - dd / reach; scare = Math.max(scare, w); steer.addScaledVector(_c.subVectors(f.pos, p).normalize(), 40 * w); }
    }
    f.fright = Math.max(scare, f.fright - dt);
    f.vel.addScaledVector(steer, Math.min(1, dt * (2 + 3 * f.fright)));
    const sp = f.vel.length(), top = THREE.MathUtils.lerp(S.speed * 1.3, BURST, f.fright);
    if (sp > top) f.vel.multiplyScalar(top / sp);
    f.pos.addScaledVector(f.vel, dt);
    const r = f.pos.length();
    if (r < lo || r > hi) { _up.copy(f.pos).divideScalar(r); f.pos.setLength(THREE.MathUtils.clamp(r, lo, hi)); f.vel.addScaledVector(_up, -f.vel.dot(_up)); }
  }
}

/** Each world's water, as its fish are seen through it from above. */
const FADE = { A: [0.02, 0.07, 0.08], B: [0.03, 0.15, 0.2], C: [0.06, 0.05, 0.02], D: [0.03, 0.09, 0.1] };
const SEED = { A: 1111, B: 2222, C: 3333, D: 5353 };

export default function FishSchools({ world = WORLD_D, tide }) {
  const mesh = useRef();
  const uTime = useMemo(() => ({ value: 0 }), []);
  const geometry = useMemo(fishGeometry, []);
  // (A still sea: its surface a ball round the middle, for the fade.)
  const still = useMemo(() => tide ?? { uTideC: { value: new THREE.Vector3() }, uTideR: { value: R + SEA } }, [tide]);
  const material = useMemo(() => fishMaterial(uTime, still, FADE[world.key]), [uTime, still, world]);
  const schools = useMemo(() => {
    W = world;
    const t0 = performance.now();
    const r = rng(SEED[world.key]);
    const out = startSpots(r).map((d) => {
      const [lo, hi] = band(d);
      const mid = d.clone().multiplyScalar((lo + hi) / 2);
      const heading = _a.set(r() - 0.5, r() - 0.5, r() - 0.5).addScaledVector(d, -_a.dot(d)).normalize().clone();
      // (Scattered by Math.random: the game's own rng, taken three at a time, laid them out on a lattice (user: a grid).)
      const side = new THREE.Vector3().crossVectors(d, heading);
      const fish = Array.from({ length: PER }, () => {
        const a = Math.random() * Math.PI * 2, rr = SPREAD * Math.sqrt(Math.random());
        const pos = mid.clone().addScaledVector(heading, Math.cos(a) * rr).addScaledVector(side, Math.sin(a) * rr).addScaledVector(d, (Math.random() - 0.5) * (hi - lo));
        return { pos, vel: heading.clone().multiplyScalar(CRUISE), fright: 0 };
      });
      const S = { mid, heading, speed: CRUISE, wander: r() * 6, turn: 0, fish, fright: 0, away: new THREE.Vector3(), lo, hi, tick: 0, owed: 0 };
      for (let i = 0; i < 12; i++) stepFish(S, 0.15, []); // (a couple of seconds' swimming: settled, before they're seen; few steps, for the load time)
      return S;
    });
    if (typeof window !== 'undefined') (window.fishBuildMs ??= {})[world.key] = performance.now() - t0; // (tests: its start-up cost)
    return out;
  }, [world]);
  if (typeof location !== 'undefined' && /debug/.test(location.search)) (window.fishOf ??= {})[world.key] = window.fishSchools = schools; // (for tests)
  useMemo(() => {
    const beat = new Float32Array(SCHOOLS * PER * 2), r = rng(77);
    for (let i = 0; i < SCHOOLS * PER; i++) { beat[i * 2] = r() * 6.283; beat[i * 2 + 1] = 13 + 5 * r(); }
    geometry.setAttribute('aBeat', new THREE.InstancedBufferAttribute(beat, 2));
  }, [geometry]);
  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);

  useFrame(({ camera }, rawDt) => {
    const m = mesh.current;
    if (!m) return;
    const dt = Math.min(rawDt, 0.05);
    m.visible = !window.fishOff; // (tests: their cost)
    if (THREAT.paused || window.fishOff || (WORLDS.cam !== world && WORLDS.bird !== world)) return; // (only where you are)
    W = world;
    uTime.value += dt;
    const s = THREAT.player, M = MOSA.M;
    let k = 0;
    for (const S of schools) {
      // The school: wandering, turning from shallow water, and from danger.
      _up.copy(S.mid).normalize();
      S.wander += dt * 0.35;
      const wish = _b.copy(S.heading).applyAxisAngle(_up, Math.sin(S.wander) * 0.6 * dt);
      let fright = 0;
      S.away.set(0, 0, 0);
      const flee = (p, reach) => {
        const dd = S.mid.distanceTo(p);
        if (dd < reach + SPREAD) { fright = Math.max(fright, 1 - dd / (reach + SPREAD)); S.away.add(_c.subVectors(S.mid, p).normalize()); }
      };
      if (s && WORLDS.bird === world && !s.broken) flee(s.pos, BIRD_FRIGHT);
      if (M && world === WORLD_D && WORLDS.bird === world) flee(M.pos, MOSA_FRIGHT);
      if (fright > 0) wish.lerp(S.away.addScaledVector(_up, -S.away.dot(_up)).normalize(), 0.7 * fright).normalize();
      if (Math.min(wetAt(_up), wetAt(ahead(S.mid, wish, 8, _a))) < DEEP_MIN) wetHeading(S.mid, wish, wish);
      S.heading.lerp(wish, 1 - Math.exp(-2 * dt)).addScaledVector(_up, -S.heading.dot(_up)).normalize();
      S.fright = Math.max(fright, S.fright - dt * 0.5);
      S.speed += ((S.fright > 0.05 ? BURST * 0.6 : CRUISE) - S.speed) * (1 - Math.exp(-3 * dt));
      const was = _d.copy(S.mid);
      S.mid.addScaledVector(S.heading, S.speed * dt);
      _up.copy(S.mid).normalize();
      const [lo, hi] = band(_up);
      S.lo = lo; S.hi = hi;
      S.mid.setLength(THREE.MathUtils.clamp(S.mid.length(), lo + 0.6, hi - 0.6));
      const moved = was.subVectors(S.mid, was);
      // Its fish: near the camera each frame; farther, in sight, every few frames; out of sight, carried along.
      const dist = camera.position.distanceTo(S.mid), seen = dist < 400;
      S.owed += dt;
      if (dist < ACTIVE || (seen && ++S.tick % MID_EVERY === 0)) {
        const threats = [];
        if (s && WORLDS.bird === world && !s.broken) threats.push([s.pos, BIRD_FRIGHT]);
        if (M && world === WORLD_D && WORLDS.bird === world) threats.push([M.pos, MOSA_FRIGHT]);
        stepFish(S, Math.min(S.owed, 0.15), threats);
        S.owed = 0;
      } else if (!seen) { for (const f of S.fish) f.pos.add(moved); S.owed = 0; }
      for (let i = 0; i < PER; i++) {
        const f = S.fish[i];
        // Placed: nose along its way (levelled a little), back to the sky.
        _up.copy(f.pos).normalize();
        _z.copy(f.vel).addScaledVector(_up, -0.6 * f.vel.dot(_up));
        if (_z.lengthSq() < 1e-6) _z.copy(S.heading);
        _z.normalize();
        _x.crossVectors(_up, _z).normalize();
        _a.crossVectors(_z, _x);
        _m.makeBasis(_x, _a, _z).setPosition(f.pos);
        m.setMatrixAt(k++, seen ? _m : _m.makeScale(0, 0, 0));
      }
    }
    m.instanceMatrix.needsUpdate = true;
  });

  return <instancedMesh ref={mesh} args={[geometry, material, SCHOOLS * PER]} renderOrder={0.5} frustumCulled={false} raycast={() => null} />;
}
