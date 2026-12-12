// Fields of grass: tufts of thin blades over the planet's dry land, swaying in the wind.
// One instanced mesh; the wind is done in the vertex shader. Blade normals point straight up,
// so the grass is lit like the ground it grows from instead of showing every flat blade.
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PLANET, SEA, CRATERS, rng, randomUnit } from './world.js';
import { slopeAt, forestNoise } from './flora.js';

const TUFTS = 120000;
const CELLS = 9; // patches: the planet is cut into a CELLS³ grid of direction cells (~11 m across)
const DRAW_DISTANCE = 55; // m: only patches this close to the camera are drawn
const BASE = new THREE.Color('#46682c');
const TIP = new THREE.Color('#c9c97f');

/** A tuft: several tapered, curved blades leaning out from the middle, about 0.3–0.6 m tall. */
function tuftGeometry() {
  const r = rng(31);
  const blades = [];
  for (let b = 0; b < 5; b++) {
    const a = r() * Math.PI * 2;
    const lean = 0.15 + r() * 0.4;
    const h = 0.28 + r() * 0.3;
    const w = 0.03 + r() * 0.02;
    const off = r() * 0.12;
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const pts = [];
    const segs = 2;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const centre = dir.clone().multiplyScalar(off + lean * h * t * t).setY(h * t);
      const half = w * (1 - t * 0.92);
      pts.push(centre.clone().addScaledVector(side, -half), centre.clone().addScaledVector(side, half));
    }
    const pos = [];
    const col = [];
    const tipMix = 0.75 + r() * 0.25;
    const c = new THREE.Color();
    const push = (p, t) => {
      pos.push(p.x, p.y, p.z);
      c.copy(BASE).lerp(TIP, Math.pow(t, 0.8) * tipMix);
      col.push(c.r, c.g, c.b);
    };
    for (let i = 0; i < segs; i++) {
      const [a0, a1, b0, b1] = [pts[i * 2], pts[i * 2 + 1], pts[i * 2 + 2], pts[i * 2 + 3]];
      const t0 = i / segs;
      const t1 = (i + 1) / segs;
      push(a0, t0); push(a1, t0); push(b1, t1);
      push(a0, t0); push(b1, t1); push(b0, t1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    blades.push(g);
  }
  return mergeGeometries(blades);
}

/** Where the grass grows: dry land below the snow, thinner on beaches, slopes and under trees. */
function placeTufts() {
  const r = rng(8080);
  const out = [];
  for (let i = 0; i < 1500000 && out.length < TUFTS; i++) {
    const d = randomUnit(r);
    const h = PLANET.height(d);
    if (h < SEA + 0.9 || h > 8.3) continue;
    const slope = slopeAt(PLANET, d);
    if (slope > 0.5) continue;
    const beach = THREE.MathUtils.smoothstep(h, SEA + 0.9, SEA + 1.6);
    const forest = THREE.MathUtils.smoothstep(forestNoise(d), 0.5, 0.85);
    const chance = beach * (1 - slope * 1.6) * (1 - 0.55 * forest);
    if (r() > chance) continue;
    out.push({ d, h, scale: 0.6 + r() * 0.8, twist: r() * Math.PI * 2, dry: THREE.MathUtils.smoothstep(h, 4, 8) + (r() - 0.5) * 0.3 });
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
    const lush = new THREE.Color('#a3b07c');
    const dry = new THREE.Color('#c8b98a');
    const Y = new THREE.Vector3(0, 1, 0);
    tufts.forEach((t, i) => {
      q.setFromUnitVectors(Y, t.d).multiply(twist.setFromAxisAngle(Y, t.twist));
      pos.copy(t.d).multiplyScalar(PLANET.radius + t.h - 0.03);
      sc.set(t.scale, t.scale * (0.8 + 0.4 * (1 - t.dry)), t.scale);
      mesh.setMatrixAt(i, m.compose(pos, q, sc));
      mesh.setColorAt(i, c.copy(lush).lerp(dry, THREE.MathUtils.clamp(t.dry, 0, 1)).multiplyScalar(1.1));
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

export default function Grass() {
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
