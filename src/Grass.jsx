// Fields of grass: tufts of thin blades over the planet's dry land, swaying in the wind.
// One instanced mesh; the wind is done in the vertex shader. Blade normals point straight up,
// so the grass is lit like the ground it grows from instead of showing every flat blade.
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PLANET, MOON, SEA, CRATERS, ISLAND_TO_MOON, rng, randomUnit } from './world.js';
import { islandPlanting } from './island.js';
import { slopeAt, forestNoise } from './flora.js';
import { zones } from './canopy.js';

const TUFTS = 120000;
const CELLS = 9; // patches: the planet is cut into a CELLS³ grid of direction cells (~11 m across)
const DRAW_DISTANCE = 55; // m: only patches this close to the camera are drawn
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

/** Where the grass grows: dry land below the snow, thinner on beaches, slopes and under trees. */
function placeTufts() {
  const r = rng(8080);
  const out = [];
  for (let i = 0; i < 1500000 && out.length < TUFTS; i++) {
    const d = randomUnit(r);
    const h = PLANET.height(d);
    if (h < SEA + 0.25 || h > 8.3) continue;
    const slope = slopeAt(PLANET, d);
    if (slope > 0.5) continue;
    const z = zones(d);
    const low = SEA + 0.9 - 0.65 * z.veg; // on vegetated shores grass grows to the water
    const beach = THREE.MathUtils.smoothstep(h, low, low + 0.7);
    const forest = THREE.MathUtils.smoothstep(forestNoise(d), 0.5, 0.85);
    // As on the island: none on the walkways, thinner among the shrubs, sparse on arid sand.
    const chance = beach * (1 - slope * 1.6) * (1 - 0.55 * forest) * (1 - z.path) * (1 - 0.5 * z.green) * (1 - 0.7 * z.arid);
    if (r() > chance) continue;
    out.push({ d, h, scale: 0.6 + r() * 0.8, twist: r() * Math.PI * 2, dry: THREE.MathUtils.smoothstep(h, 4, 8) + (r() - 0.5) * 0.3, pick: r(), green: z.green });
  }
  return out;
}

function makeMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 1 });
  mat.userData.time = { value: 0 };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = mat.userData.time;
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
      }`,
    );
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

/** One patch of grass: its own instanced mesh, so it can be skipped when far from the camera. */
function GrassPatch({ geometry, material, tufts, patchRef }) {
  const ref = useRef();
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
  const material = useMemo(makeMaterial, []);
  // Group the tufts into patches by direction.
  const patches = useMemo(() => {
    const map = new Map();
    for (const t of placeTufts()) {
      const key = `${Math.round(t.d.x * CELLS)},${Math.round(t.d.y * CELLS)},${Math.round(t.d.z * CELLS)}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(t);
    }
    return [...map.values()].map((tufts) => {
      const centre = new THREE.Vector3();
      for (const t of tufts) centre.addScaledVector(t.d, PLANET.radius + t.h);
      return { tufts, centre: centre.divideScalar(tufts.length) };
    });
  }, []);
  const meshes = useRef([]);
  const setters = useMemo(() => patches.map((_, i) => (m) => (meshes.current[i] = m)), [patches]);

  useFrame(({ clock, camera }) => {
    material.userData.time.value = clock.elapsedTime;
    const max = DRAW_DISTANCE * DRAW_DISTANCE;
    patches.forEach((p, i) => {
      const mesh = meshes.current[i];
      if (mesh) mesh.visible = camera.position.distanceToSquared(p.centre) < max;
    });
  });

  return patches.map((p, i) => <GrassPatch key={i} geometry={geometry} material={material} tufts={p.tufts} patchRef={setters[i]} />);
}

/* ---------- The island moon's grass (see island.js), in the moon's own frame ---------- */
const MOON_GRASS_CELL = 12; // m: patch size
const MOON_GRASS_DISTANCE = 50; // m: only patches this close to the camera are drawn

function MoonGrassPatch({ geometry, material, tufts, patchRef }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const mesh = ref.current;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const twist = new THREE.Quaternion();
    const Y = new THREE.Vector3(0, 1, 0);
    const n = new THREE.Vector3();
    const sc = new THREE.Vector3();
    tufts.forEach((t, i) => {
      // Stand on the slope, half following it (grass grows mostly upright), as on the island.
      n.copy(Y).lerp(t.n, 0.5).normalize().transformDirection(ISLAND_TO_MOON);
      q.setFromUnitVectors(Y, n).multiply(twist.setFromAxisAngle(Y, t.rot));
      sc.set(t.scale * 0.8, t.scale, t.scale * 0.8);
      mesh.setMatrixAt(i, m.compose(t.local, q, sc));
      mesh.setColorAt(i, t.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    patchRef(mesh);
  }, [tufts, patchRef]);
  return <instancedMesh ref={ref} args={[geometry, material, tufts.length]} raycast={() => null} />;
}

/** Grass on the island moon: the study island's tufts, dry straw on the open ground. Goes inside the moon's group. */
export function MoonGrass() {
  if (NO_GRASS) return null;
  const geometry = useMemo(tuftGeometry, []);
  const material = useMemo(makeMaterial, []);
  const patches = useMemo(() => {
    const map = new Map();
    for (const t of islandPlanting().tufts) {
      t.local = t.p.clone().applyMatrix4(ISLAND_TO_MOON);
      const key = `${Math.floor(t.p.x / MOON_GRASS_CELL)},${Math.floor(t.p.z / MOON_GRASS_CELL)}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(t);
    }
    return [...map.values()].map((tufts) => {
      const centre = new THREE.Vector3();
      for (const t of tufts) centre.add(t.local);
      return { tufts, centre: centre.divideScalar(tufts.length) };
    });
  }, []);
  const meshes = useRef([]);
  const setters = useMemo(() => patches.map((_, i) => (m) => (meshes.current[i] = m)), [patches]);
  const w = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ clock, camera }) => {
    material.userData.time.value = clock.elapsedTime;
    const max = MOON_GRASS_DISTANCE * MOON_GRASS_DISTANCE;
    patches.forEach((p, i) => {
      const mesh = meshes.current[i];
      if (mesh) mesh.visible = camera.position.distanceToSquared(w.copy(p.centre).applyQuaternion(MOON.quat).add(MOON.center)) < max;
    });
  });
  return patches.map((p, i) => <MoonGrassPatch key={i} geometry={geometry} material={material} tufts={p.tufts} patchRef={setters[i]} />);
}
