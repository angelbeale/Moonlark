// Fields of grass: tufts of thin blades over the planet's dry land, swaying in the wind.
// The moons' tufts (IslandPlants.jsx), in grassy regions with bare ground between them (user): tall
// in the middle of a region, smaller and smaller toward its border. The wind is done in the vertex shader.
import { useLayoutEffect, useMemo, useRef } from 'react';
import { addTunnel, updateGrassEnemies, GRASS_PART_GLSL } from './leafSway.js';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PLANET, SEA, CRATERS, rng, randomUnit } from './world.js';
import { slopeAt, forestNoise } from './flora.js';
import { zones } from './canopy.js';
import { planetColor } from './Planet.jsx';

// Cheap: as on the moons, the grass thins with distance from the camera, every tuft within
// GRASS_FULL metres, falling to GRASS_MIN of them by GRASS_THIN, and none by GRASS_GONE. No tuft
// pops: each has a rank (its place in its patch's list, which is in random order) and, in the
// shader, grows from nothing to full size as the density where it stands rises past its rank. A
// patch draws only its tufts ranked below the density at its nearest point (the rest would be
// shrunk to nothing anyway), and from FAR_SHAPE metres on it draws them with a simpler shape.
const TUFTS = 170000; // at most
const TRIES = 900000; // random spots looked at (about 7 per square metre): how thick the grass is
const CELLS = 8; // patches: the planet is cut into a CELLS³ grid of direction cells (~12 m across; each patch costs the processor, more than its grass does the graphics)
const GRASS_FULL = 12, GRASS_THIN = 46, GRASS_GONE = 60, GRASS_MIN = 0.12; // m from the camera
const GRASS_FADE = 0.12;
const FAR_SHAPE = 16; // m
const grassDensity = (d) => (GRASS_MIN + (1 - GRASS_MIN) * (1 - THREE.MathUtils.smoothstep(d, GRASS_FULL, GRASS_THIN))) * (1 - THREE.MathUtils.smoothstep(d, GRASS_THIN, GRASS_GONE));

/* ---------- The grassy regions ---------- */
const TALL = 1.35; // m: a typical tuft in the middle of a region (the moons': 1.8)
const SHORT = 0.16; // its size at the region's border, as a share of that
const hash3 = (x, y, z) => { let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
/** Smooth noise (0–1), one lump per unit. */
function lumps(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const s = (t) => t * t * (3 - 2 * t), mix = (a, b, t) => a + (b - a) * t;
  const u = s(x - i), v = s(y - j), w = s(z - k);
  const row = (b, c) => mix(hash3(i, j + b, k + c), hash3(i + 1, j + b, k + c), u);
  return mix(mix(row(0, 0), row(1, 0), v), mix(row(0, 1), row(1, 1), v), w);
}
/**
 * Where the grass is, at d: 0 on bare ground, rising from a region's border to 1 a few metres
 * inside it. Regions some 10–25 m across with winding, ragged edges and small clearings in them.
 */
export function grassRegion(d) {
  const x = d.x * PLANET.radius, y = d.y * PLANET.radius, z = d.z * PLANET.radius;
  // (Bent by a second noise, so the borders wind.)
  const bx = x + 7 * (lumps(x / 9 + 31, y / 9, z / 9) - 0.5), by = y + 7 * (lumps(x / 9, y / 9 + 57, z / 9) - 0.5), bz = z + 7 * (lumps(x / 9, y / 9, z / 9 + 83) - 0.5);
  const n = 0.68 * lumps(bx / 13 + 5, by / 13, bz / 13) + 0.32 * lumps(bx / 5, by / 5 + 11, bz / 5);
  return THREE.MathUtils.clamp((n - 0.43) / 0.2, 0, 1);
}
/** How tall the grass grows here, beyond its region: taller and shorter stretches, and low by the water. */
function grassHeight(d, h, chance) {
  const stretch = lumps(d.x * PLANET.radius / 8 + 91, d.y * PLANET.radius / 8, d.z * PLANET.radius / 8);
  return (0.6 + 0.8 * stretch) * THREE.MathUtils.lerp(0.4, 1, THREE.MathUtils.smoothstep(h, SEA + 0.4, SEA + 2)) * THREE.MathUtils.lerp(0.6, 1, THREE.MathUtils.smoothstep(chance, 0, 0.5));
}
// Island-style tufts (from the floating-island scene): dark at the base, pale straw at the tips.
const BASE = new THREE.Color('#6e5530');
const ROOT = 0.55; // how far up a blade (of 1) the ground's colour reaches
const TIP = new THREE.Color('#f2dfa6');
const GRASS_DRY = ['#ffffff', '#f3e9d6', '#e9dcc0', '#fff4dc'].map((h) => new THREE.Color(h));
const GRASS_GREEN = ['#b7c48a', '#a4b47a', '#c5c98e'].map((h) => new THREE.Color(h));

/** The moons' tuft: nine thin blades fanning out from one spot and curving outward, height 1. far: a simpler one, fewer and wider blades. */
function tuftGeometry(far = false) {
  const r = rng(3);
  const BLADES = far ? 5 : 9, SEGS = far ? 2 : 4, WIDE = far ? 1.7 : 1;
  const pos = [], col = [], idx = [];
  const c = new THREE.Color();
  for (let b = 0; b < BLADES; b++) {
    const ang = (b / BLADES) * Math.PI * 2 + r() * 0.6;
    const lean = 0.2 + r() * 0.55;
    const h = 0.6 + r() * 0.4;
    const w = (0.025 + r() * 0.015) * WIDE;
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
  g.setIndex(idx);
  g.computeVertexNormals(); // (each blade lit by its own angle, as on the moons)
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

/** Where the grass grows (see grassChance and grassRegion), and how tall. */
function placeTufts() {
  const r = rng(8080);
  const out = [];
  /** The tuft at d, or null: on bare ground, or by chance. */
  const tuftAt = (d, sure) => {
    const region = grassRegion(d);
    if (region <= 0) return null;
    const h = PLANET.height(d);
    if (h < SEA + 0.25 || h > 8.3) return null;
    if (sure) return { region, h };
    const slope = slopeAt(PLANET, d);
    const chance = Math.pow(Math.max(0, grassChance(d, h, slope)), 0.6); // (more of it under the trees and on the sand than there was)
    // Closer together where it's small, at the borders, than where it's tall and covers more.
    return r() < chance * (1 - 0.3 * region) ? { region, h, chance } : null;
  };
  const add = (d, at, chance, z) => {
    const size = TALL * THREE.MathUtils.lerp(SHORT, 1, Math.pow(at.region, 0.8)) * grassHeight(d, at.h, chance) * (0.75 + r() * 0.5);
    out.push({ d, h: at.h, scale: size, twist: r() * Math.PI * 2, pick: r(), green: z.green });
  };
  // Half of them found the full way (a random spot, kept by the grass's chance there), the other
  // half cheaply: each of those gets a neighbour a short step away (on dry land), which is much
  // quicker to load than searching the planet twice as long.
  const t1 = new THREE.Vector3(), t2 = new THREE.Vector3();
  for (let i = 0; i < TRIES && out.length < TUFTS; i++) {
    const d = randomUnit(r);
    const at = tuftAt(d, false);
    if (!at) continue;
    const z = zones(d);
    add(d, at, at.chance, z);
    // Its neighbour: 0.35–1.1 m away in a random direction.
    t1.set(0, 1, 0).cross(d);
    if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0);
    t1.normalize();
    t2.crossVectors(d, t1);
    const a = r() * Math.PI * 2, step = (0.35 + r() * 0.75) / PLANET.radius;
    const d2 = d.clone().addScaledVector(t1, Math.cos(a) * step).addScaledVector(t2, Math.sin(a) * step).normalize();
    const at2 = tuftAt(d2, true);
    if (at2) add(d2, at2, at.chance, z);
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
    // (The reeds:) both sides of a blade use the same upward normal (three flips it for back faces by default).
    if (!fade) shader.fragmentShader = shader.fragmentShader.replace(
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
        float bend = transformed.y * transformed.y * ${fade ? '0.55' : '1.6'};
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
    if (fade) {
      // Rooted in the ground: each blade starts in the colour of the ground under it (aGround), lit as
      // the ground is (facing up), and turns to its own colour and its own angle a little way up.
      shader.vertexShader = 'attribute float aRank;\nattribute vec3 aGround;\nvarying vec3 vGround;\nvarying float vBladeY;\n' + shader.vertexShader
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
	objectNormal = normalize( mix( vec3( 0.0, 1.0, 0.0 ), objectNormal, smoothstep( 0.0, ${ROOT.toFixed(2)}, position.y ) ) );`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvGround = aGround;\n\tvBladeY = position.y;');
      shader.fragmentShader = 'varying vec3 vGround;\nvarying float vBladeY;\n' + shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
	diffuseColor.rgb = mix( vGround, diffuseColor.rgb, smoothstep( 0.0, ${ROOT.toFixed(2)}, vBladeY ) );`,
      );
    }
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
function GrassPatch({ near, far, material, tufts, patchRef }) {
  const ref = useRef();
  // Each tuft's rank: its place in the (random) list. Both shapes (the blades themselves are shared by every patch).
  const shapes = useMemo(() => {
    const rank = new THREE.InstancedBufferAttribute(Float32Array.from(tufts, (_, i) => i / tufts.length), 1);
    // The ground's colour under each tuft (as the terrain has it, at its texture's average shade).
    const ground = new Float32Array(tufts.length * 3), c = new THREE.Color();
    // (Flat ground as far as its colour goes: grass grows only where the slope is too gentle to
    // show rock, so there's no need to measure it.)
    tufts.forEach((t, i) => planetColor(c, t.h, 0, t.d).multiplyScalar(0.92).toArray(ground, i * 3));
    const groundAttr = new THREE.InstancedBufferAttribute(ground, 3);
    return [near, far].map((base) => {
      const g = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(base.attributes)) g.setAttribute(name, a);
      g.setIndex(base.index);
      g.setAttribute('aRank', rank);
      g.setAttribute('aGround', groundAttr);
      return g;
    });
  }, [near, far, tufts]);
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
      sc.set(t.scale * 0.8, t.scale, t.scale * 0.8);
      mesh.setMatrixAt(i, m.compose(pos, q, sc));
      // As on the island: pale straw on open ground, greener where the trees grow.
      const list = t.green > 0.4 ? GRASS_GREEN : GRASS_DRY;
      mesh.setColorAt(i, c.copy(list[Math.floor(t.pick * list.length)]));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.matrixAutoUpdate = false; // (it never moves)
    mesh.userData.shapes = shapes;
    patchRef(mesh);
    const entry = { mesh, tufts, base: mesh.instanceMatrix.array.slice() };
    GRASS_PATCHES.push(entry);
    hideGrassIn(entry);
    return () => GRASS_PATCHES.splice(GRASS_PATCHES.indexOf(entry), 1);
  }, [tufts, shapes, patchRef]);
  return <instancedMesh ref={ref} args={[shapes[0], material, tufts.length]} raycast={() => null} />;
}

const NO_GRASS = new URLSearchParams(location.search).has('nograss'); // for measuring its cost

export default function Grass() {
  if (NO_GRASS) return null;
  const near = useMemo(() => tuftGeometry(), []), far = useMemo(() => tuftGeometry(true), []);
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
      for (const t of tufts) radius = Math.max(radius, v.copy(t.d).multiplyScalar(PLANET.radius + t.h).distanceTo(centre) + t.scale);
      return { tufts, centre, radius };
    });
  }, []);
  const meshes = useRef([]);
  const setters = useMemo(() => patches.map((_, i) => (m) => (meshes.current[i] = m)), [patches]);

  useFrame(({ clock, camera }, dt) => {
    updateGrassEnemies(Math.min(dt, 0.1), camera.position);
    material.userData.time.value = clock.elapsedTime;
    patches.forEach((p, i) => {
      const mesh = meshes.current[i];
      if (!mesh) return;
      const d = Math.max(0, camera.position.distanceTo(p.centre) - p.radius); // (its nearest point)
      const k = Math.min(1, grassDensity(d) * (1 + GRASS_FADE));
      mesh.count = Math.min(p.tufts.length, Math.ceil(p.tufts.length * k));
      mesh.visible = mesh.count > 0;
      mesh.geometry = mesh.userData.shapes[d > FAR_SHAPE ? 1 : 0];
    });
  });

  return patches.map((p, i) => <GrassPatch key={i} near={near} far={far} material={material} tufts={p.tufts} patchRef={setters[i]} />);
}
