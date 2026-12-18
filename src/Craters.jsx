// Craters where the bird crashed: a small bowl with a raised rim of turned-up earth, inside a
// ragged patch of bare dirt. The crater is part of the planet's height function (world.js), so
// the bird walks down into it and feathers settle in it. The planet's terrain mesh is too coarse
// (about 1 m between vertices) to show a bowl this small, so it is pushed down out of sight under
// the crater and a finely detailed crater mesh is laid over the top.
import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PLANET, SEA, CRATERS, craterHeight, rng } from './world.js';
import { PLANET_TERRAIN } from './Planet.jsx';
import { updateGrassForCraters } from './Grass.jsx';

const MAX_CRATERS = 10; // the oldest one fills in again
const CRATER_LIFE = 60; // s: then it fills in again
const RADIUS = 0.6; // m: the bowl, out to the top of its rim
const DEPTH = 0.25;
const RIM = 0.08;
const DENT_BAND = RADIUS + 0.1; // coarse terrain within this is pushed down under the crater (always catches the triangle round the middle)
const DENT = 0.2;
const OPAQUE = RADIUS + 0.35; // m: solid dirt out to here (the grass just beyond slopes gently down to it)...
const OUTER = RADIUS + 0.8; // ...then a ragged edge out to here
const RINGS = 26;
const SEGMENTS = 56;

let group = null; // the scene group craters are added to (set by <Craters />)
const meshes = []; // in step with CRATERS

const material = new THREE.MeshStandardMaterial({
  vertexColors: true, // RGBA: the alpha cuts the dirt's ragged edge
  roughness: 1,
  alphaTest: 0.5,
  polygonOffset: true, // wins any depth tie with the terrain underneath
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -2,
});

const SCORCH = new THREE.Color('#2a2019');
const BOWL = new THREE.Color('#463424');
const RIM_SOIL = new THREE.Color('#6d5438');
const DIRT = new THREE.Color('#57432e');

/** Push the coarse terrain down under every crater (and restore it where one has gone) near dir. */
function refreshTerrain(dir) {
  const { geometry, baseR } = PLANET_TERRAIN;
  if (!geometry) return;
  const pos = geometry.attributes.position;
  const v = new THREE.Vector3();
  const reach = (OUTER + 1.5) / PLANET.radius;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    if (v.distanceTo(dir) > reach) continue;
    let dent = 0;
    for (const c of CRATERS) if (v.distanceTo(c.dir) * PLANET.radius < DENT_BAND) dent = DENT;
    v.multiplyScalar(baseR[i] + craterHeight(v) - dent);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  pos.needsUpdate = true;
  geometry.computeVertexNormals();
}

/** The crater and its dirt: a fine polar grid following the ground, coloured and cut ragged. */
function craterMesh(c, seed) {
  const r = rng(seed);
  const t1 = new THREE.Vector3().crossVectors(c.dir, Math.abs(c.dir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
  const t2 = new THREE.Vector3().crossVectors(c.dir, t1);
  // A few rays of thrown-out earth reaching past the rest of the dirt.
  const rays = Array.from({ length: 5 }, () => ({ a: r() * Math.PI * 2, w: 0.15 + r() * 0.2, len: 0.15 + r() * 0.3 }));
  const positions = [];
  const colors = [];
  const d = new THREE.Vector3();
  const col = new THREE.Color();
  const push = (rho, a) => {
    d.copy(c.dir).multiplyScalar(PLANET.radius)
      .addScaledVector(t1, Math.cos(a) * rho).addScaledVector(t2, Math.sin(a) * rho).normalize();
    const p = d.clone().multiplyScalar(PLANET.radius + PLANET.height(d) + 0.03);
    positions.push(p.x, p.y, p.z);
    // Colour: scorched in the middle, dark earth in the bowl, pale turned soil on the rim, then dirt.
    const x = rho / RADIUS;
    if (x < 0.55) col.copy(SCORCH).lerp(BOWL, x / 0.55);
    else if (x < 1) col.copy(BOWL).lerp(RIM_SOIL, (x - 0.55) / 0.45);
    else col.copy(RIM_SOIL).lerp(DIRT, Math.min(1, (x - 1) / 0.5));
    col.multiplyScalar(0.82 + r() * 0.3); // mottled
    // Ragged edge: solid out to OPAQUE, then patchy, further out along the rays.
    let reach = OPAQUE + 0.12 + (r() - 0.5) * 0.25;
    for (const ray of rays) {
      const da = Math.abs(((a - ray.a + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (da < ray.w) reach += ray.len * (1 - da / ray.w);
    }
    const alpha = rho <= OPAQUE ? 1 : rho < reach ? 1 : 0;
    colors.push(col.r, col.g, col.b, alpha);
  };
  push(0, 0);
  for (let i = 1; i <= RINGS; i++) {
    const rho = OUTER * (i / RINGS) ** 1.15 * 1.35; // denser near the middle, out past OUTER for the rays
    for (let j = 0; j < SEGMENTS; j++) push(rho, (j / SEGMENTS) * Math.PI * 2);
  }
  const index = [];
  for (let j = 0; j < SEGMENTS; j++) index.push(0, 1 + j, 1 + ((j + 1) % SEGMENTS));
  for (let i = 1; i < RINGS; i++) {
    const a0 = 1 + (i - 1) * SEGMENTS;
    const b0 = 1 + i * SEGMENTS;
    for (let j = 0; j < SEGMENTS; j++) {
      const j1 = (j + 1) % SEGMENTS;
      index.push(a0 + j, b0 + j, b0 + j1, a0 + j, b0 + j1, a0 + j1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  g.setIndex(index);
  g.computeVertexNormals();
  // Keep the normals facing out of the planet whichever way the triangles wind.
  const n = g.attributes.normal;
  const p = new THREE.Vector3();
  const nv = new THREE.Vector3();
  p.fromBufferAttribute(g.attributes.position, 0);
  nv.fromBufferAttribute(n, 0);
  if (nv.dot(p) < 0) {
    for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
    g.setIndex(index);
    g.computeVertexNormals();
  }
  const mesh = new THREE.Mesh(g, material);
  mesh.raycast = () => null;
  return mesh;
}

let seed = 1;
/** The bird crashed into the planet's ground at point (world space): leave a crater there. */
export function addCrater(point) {
  const dir = point.clone().normalize();
  if (PLANET.height(dir) < SEA + 0.4) return; // into the shallows or onto wet sand: no crater
  if (CRATERS.length >= MAX_CRATERS) {
    const old = CRATERS.shift();
    const m = meshes.shift();
    if (m) {
      m.removeFromParent();
      m.geometry.dispose();
    }
    refreshTerrain(old.dir);
  }
  const c = { dir, radius: RADIUS, depth: DEPTH, rim: RIM, bare: OPAQUE + 0.2, age: 0 };
  CRATERS.push(c);
  refreshTerrain(dir);
  const mesh = craterMesh(c, seed++);
  meshes.push(mesh);
  if (group) group.add(mesh);
  updateGrassForCraters();
}

/** A fresh start: every crater fills in again, the ground and grass as they were. */
export function clearCraters() {
  if (!CRATERS.length) return;
  const gone = CRATERS.splice(0);
  for (const m of meshes.splice(0)) {
    m.removeFromParent();
    m.geometry.dispose();
  }
  for (const c of gone) refreshTerrain(c.dir);
  updateGrassForCraters();
}

/** Fill in the craters older than CRATER_LIFE. */
function expireCraters(dt) {
  let gone = 0;
  for (const c of CRATERS) c.age = (c.age || 0) + dt;
  while (CRATERS.length && CRATERS[0].age > CRATER_LIFE) {
    const old = CRATERS.shift();
    const m = meshes.shift();
    if (m) {
      m.removeFromParent();
      m.geometry.dispose();
    }
    refreshTerrain(old.dir);
    gone++;
  }
  if (gone) updateGrassForCraters();
}

export default function Craters() {
  const ref = useRef();
  useFrame((_, dt) => {
    if (CRATERS.length) expireCraters(Math.min(dt, 0.1));
  });
  useEffect(() => {
    group = ref.current;
    for (const m of meshes) group.add(m);
    return () => {
      group = null;
    };
  }, []);
  return <group ref={ref} />;
}
