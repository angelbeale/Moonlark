// Fields of grass: tufts of thin blades over the planet's dry land, swaying in the wind.
// One instanced mesh; the wind is done in the vertex shader. Blade normals point straight up,
// so the grass is lit like the ground it grows from instead of showing every flat blade.
import { useLayoutEffect, useMemo, useRef } from 'react';
import { addTunnel, GRASS_PART_GLSL } from './leafSway.js';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PLANET, SEA, CRATERS, rng, randomUnit } from './world.js';
import { slopeAt, forestNoise } from './flora.js';
import { zones } from './canopy.js';

// Twice as dense as it was (120,000), for about the same cost: as on the moons (IslandPlants.jsx),
// the grass thins with distance from the camera, every tuft within GRASS_FULL metres, falling to
// GRASS_MIN of them by GRASS_THIN, and none by GRASS_GONE. No tuft pops: each has a rank (its place
// in its patch's list, which is in random order) and, in the shader, grows from nothing to full
// size as the density where it stands rises past its rank. A patch draws only its tufts ranked
// below the density at its nearest point (the rest would be shrunk to nothing anyway).
const TUFTS = 240000;
const CELLS = 14; // patches: the planet is cut into a CELLS³ grid of direction cells (~7 m across)
const GRASS_FULL = 12, GRASS_THIN = 42, GRASS_GONE = 52, GRASS_MIN = 0.1; // m from the camera
const GRASS_FADE = 0.12;
const grassDensity = (d) => (GRASS_MIN + (1 - GRASS_MIN) * (1 - THREE.MathUtils.smoothstep(d, GRASS_FULL, GRASS_THIN))) * (1 - THREE.MathUtils.smoothstep(d, GRASS_THIN, GRASS_GONE));
// Island-style tufts (from the floating-island scene): dark at the base, pale straw at the tips.
const BASE = new THREE.Color('#6e5530');
const TIP = new THREE.Color('#f2dfa6');
const GRASS_DRY = ['#ffffff', '#f3e9d6', '#e9dcc0', '#fff4dc'].map((h) => new THREE.Color(h));
const GRASS_GREEN = ['#b7c48a', '#a4b47a', '#c5c98e'].map((h) => new THREE.Color(h));

/** A tuft: nine thin blades fanning out from one spot and curving outward, about 0.35–0.6 m tall. */
function tuftGeometry() {
  const r = rng(3);
  const BLADES = 9, SEGS = 4;
  const pos = [], col = [], idx = [];
  const c = new THREE.Color();
  for (let b = 0; b < BLADES; b++) {
    const ang = (b / BLADES) * Math.PI * 2 + r() * 0.6;
    const lean = 0.2 + r() * 0.55;
    const h = (0.6 + r() * 0.4) * 0.6;
    const w = 0.025 + r() * 0.015;
    const dx = Math.cos(ang), dz = Math.sin(ang);
    const first = pos.length / 3;
    for (let s = 0; s <= SEGS; s++) {
      const f = s / SEGS;
      const out = Math.sin(lean) * h * f * f + 0.03; // curves outward toward the tip
      const y = Math.cos(lean * f) * h * f;
      const half = w * (1 - f * 0.92);
      const cx = dx * out, cz = dz * out;
      pos.push(cx - dz * half, y, cz + dx * half, cx + dz * half, y, cz - dx * half);
      c.copy(BASE).lerp(TIP, Math.pow(f, 0.7));
      col.push(c.r, c.g, c.b, c.r, c.g, c.b);
    }
    for (let s = 0; s < SEGS; s++) {
      const a = first + s * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  // Straight-up normals: the grass is lit like the ground it grows from.
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  return g;
}

/**
 * How likely a tuft is at d (0–1): dry land below the snow, thinner on beaches, slopes and under
 * trees. (Also read by the ground fuzz, which grows where this is low.)
 */
export function grassChance(d, h, slope) {
  if (h < SEA + 0.25 || h > 8.3 || slope > 0.5) return 0;
  const z = zones(d);
  const low = SEA + 0.9 - 0.65 * z.veg; // on vegetated shores grass grows to the water
  const beach = THREE.MathUtils.smoothstep(h, low, low + 0.7);
  const forest = THREE.MathUtils.smoothstep(forestNoise(d), 0.5, 0.85);
  // As on the island: none on the walkways, thinner among the shrubs, sparse on arid sand.
  return beach * (1 - slope * 1.6) * (1 - 0.55 * forest) * (1 - z.path) * (1 - 0.5 * z.green) * (1 - 0.7 * z.arid);
}

/** Where the grass grows (see grassChance). */
function placeTufts() {
  const r = rng(8080);
  const out = [];
  // Half of them found the full way (a random spot, kept by the grass's chance there), the other
  // half cheaply: each of those gets a neighbour a short step away (on dry land), which is much
  // quicker to load than searching the planet twice as long.
  const t1 = new THREE.Vector3(), t2 = new THREE.Vector3();
  for (let i = 0; i < 1500000 && out.length < TUFTS; i++) {
    const d = randomUnit(r);
    const h = PLANET.height(d);
    if (h < SEA + 0.25 || h > 8.3) continue;
    const slope = slopeAt(PLANET, d);
    if (slope > 0.5) continue;
    const chance = grassChance(d, h, slope);
    if (r() > chance) continue;
    const z = zones(d);
    out.push({ d, h, scale: 0.6 + r() * 0.8, twist: r() * Math.PI * 2, dry: THREE.MathUtils.smoothstep(h, 4, 8) + (r() - 0.5) * 0.3, pick: r(), green: z.green });
    // Its neighbour: 0.35–1.1 m away in a random direction.
    t1.set(0, 1, 0).cross(d);
    if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0);
    t1.normalize();
    t2.crossVectors(d, t1);
    const a = r() * Math.PI * 2, step = (0.35 + r() * 0.75) / PLANET.radius;
    const d2 = d.clone().addScaledVector(t1, Math.cos(a) * step).addScaledVector(t2, Math.sin(a) * step).normalize();
    const h2 = PLANET.height(d2);
    if (h2 < SEA + 0.25 || h2 > 8.3) continue;
    out.push({ d: d2, h: h2, scale: 0.6 + r() * 0.8, twist: r() * Math.PI * 2, dry: THREE.MathUtils.smoothstep(h2, 4, 8) + (r() - 0.5) * 0.3, pick: r(), green: z.green });
  }
  return out;
}

/** The grass's material (the marsh's reeds use it too). fade: thin it with distance (see GRASS_FULL;
 * the instances then need an aRank attribute). */
export function makeMaterial({ fade = false } = {}) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 1 });
  mat.userData.time = { value: 0 };
  if (fade) mat.customProgramCacheKey = () => 'planet-grass-fade';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = mat.userData.time;
    addTunnel(shader); // (tufts in the way of the camera lean aside: leafSway.js)
    // Both sides of a blade use the same upward normal (three flips it for back faces by default).
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\n\tnormal = normalize( vNormal );',
    );
    shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      {
        // Wind: gusts rolling across the land; blade tips move most.
        vec3 root = ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
        float gust = sin( uTime * 1.3 + root.x * 0.21 + root.z * 0.17 ) * 0.6
                   + sin( uTime * 2.7 + root.y * 0.43 + root.x * 0.11 ) * 0.3
                   + sin( uTime * 5.1 + root.z * 0.9 ) * 0.1;
        float bend = transformed.y * transformed.y * 1.6;
        transformed.x += gust * bend * 0.35;
        transformed.z += gust * bend * 0.2;
      }` + (fade ? `
      {
        float d = distance( ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz, cameraPosition );
        float dens = ( ${GRASS_MIN.toFixed(3)} + ${(1 - GRASS_MIN).toFixed(3)} * ( 1.0 - smoothstep( ${GRASS_FULL.toFixed(1)}, ${GRASS_THIN.toFixed(1)}, d ) ) )
                   * ( 1.0 - smoothstep( ${GRASS_THIN.toFixed(1)}, ${GRASS_GONE.toFixed(1)}, d ) );
        transformed *= smoothstep( aRank, aRank + ${GRASS_FADE.toFixed(3)}, dens * ${(1 + GRASS_FADE).toFixed(3)} );
      }` : '') + GRASS_PART_GLSL,
    );
    if (fade) shader.vertexShader = 'attribute float aRank;\n' + shader.vertexShader;
  };
  return mat;
}

/* ---------- Craters: no grass grows in a fresh crater or on its dirt ---------- */
const GRASS_PATCHES = [];
const ZERO_SCALE = new THREE.Matrix4().makeScale(0, 0, 0).elements;
function hideGrassIn(p) {
  const arr = p.mesh.instanceMatrix.array;
  let changed = false;
  p.tufts.forEach((t, i) => {
    let bare = false;
    for (const c of CRATERS) {
      if (t.d.distanceTo(c.dir) * PLANET.radius < c.bare) { bare = true; break; }
    }
    const src = bare ? ZERO_SCALE : p.base.subarray(i * 16, i * 16 + 16);
    if (arr[i * 16] !== src[0] || arr[i * 16 + 5] !== src[5]) changed = true;
    arr.set(src, i * 16);
  });
  if (changed) p.mesh.instanceMatrix.needsUpdate = true;
}
/** Hide (or bring back) the tufts on crater dirt, after a crater is added or removed. */
export function updateGrassForCraters() {
  for (const p of GRASS_PATCHES) hideGrassIn(p);
}

/** One patch of grass: its own instanced mesh, so it can be thinned and skipped by distance. */
function GrassPatch({ geometry: base, material, tufts, patchRef }) {
  const ref = useRef();
  // Each tuft's rank: its place in the (random) list.
  const geometry = useMemo(() => {
    const g = base.clone();
    g.setAttribute('aRank', new THREE.InstancedBufferAttribute(Float32Array.from(tufts, (_, i) => i / tufts.length), 1));
    return g;
  }, [base, tufts]);
  useLayoutEffect(() => {
    const mesh = ref.current;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const twist = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const c = new THREE.Color();
    const Y = new THREE.Vector3(0, 1, 0);
    tufts.forEach((t, i) => {
      q.setFromUnitVectors(Y, t.d).multiply(twist.setFromAxisAngle(Y, t.twist));
      pos.copy(t.d).multiplyScalar(PLANET.radius + t.h - 0.03);
      sc.set(t.scale, t.scale * (0.8 + 0.4 * (1 - t.dry)), t.scale);
      mesh.setMatrixAt(i, m.compose(pos, q, sc));
      // As on the island: pale straw on open ground, greener where the trees grow.
      const list = t.green > 0.4 ? GRASS_GREEN : GRASS_DRY;
      mesh.setColorAt(i, c.copy(list[Math.floor(t.pick * list.length)]));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    patchRef(mesh);
    const entry = { mesh, tufts, base: mesh.instanceMatrix.array.slice() };
    GRASS_PATCHES.push(entry);
    hideGrassIn(entry);
    return () => GRASS_PATCHES.splice(GRASS_PATCHES.indexOf(entry), 1);
  }, [tufts, patchRef]);
  return <instancedMesh ref={ref} args={[geometry, material, tufts.length]} raycast={() => null} />;
}

const NO_GRASS = new URLSearchParams(location.search).has('nograss'); // for measuring its cost

export default function Grass() {
  if (NO_GRASS) return null;
  const geometry = useMemo(tuftGeometry, []);
  const material = useMemo(() => makeMaterial({ fade: true }), []);
  // Group the tufts into patches by direction.
  const patches = useMemo(() => {
    const map = new Map();
    for (const t of placeTufts()) {
      const key = `${Math.round(t.d.x * CELLS)},${Math.round(t.d.y * CELLS)},${Math.round(t.d.z * CELLS)}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(t);
    }
    const shuffle = rng(17);
    return [...map.values()].map((tufts) => {
      // (In random order, so that drawing the first n of them thins the patch evenly.)
      for (let i = tufts.length - 1; i > 0; i--) { const j = Math.floor(shuffle() * (i + 1)); [tufts[i], tufts[j]] = [tufts[j], tufts[i]]; }
      const centre = new THREE.Vector3(), v = new THREE.Vector3();
      for (const t of tufts) centre.addScaledVector(t.d, PLANET.radius + t.h);
      centre.divideScalar(tufts.length);
      let radius = 0;
      for (const t of tufts) radius = Math.max(radius, v.copy(t.d).multiplyScalar(PLANET.radius + t.h).distanceTo(centre) + 1);
      return { tufts, centre, radius };
    });
  }, []);
  const meshes = useRef([]);
  const setters = useMemo(() => patches.map((_, i) => (m) => (meshes.current[i] = m)), [patches]);

  useFrame(({ clock, camera }) => {
    material.userData.time.value = clock.elapsedTime;
    patches.forEach((p, i) => {
      const mesh = meshes.current[i];
      if (!mesh) return;
      const d = Math.max(0, camera.position.distanceTo(p.centre) - p.radius); // (its nearest point)
      const k = Math.min(1, grassDensity(d) * (1 + GRASS_FADE));
      mesh.count = Math.min(p.tufts.length, Math.ceil(p.tufts.length * k));
      mesh.visible = mesh.count > 0;
    });
  });

  return patches.map((p, i) => <GrassPatch key={i} geometry={geometry} material={material} tufts={p.tufts} patchRef={setters[i]} />);
}
