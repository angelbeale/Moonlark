// The giant crocodile's marsh: a stand of tall reeds 30 m long and 20 m wide over its nest
// (Crocodiles.jsx), its long side along the pool's deep water. The reeds stand 1.5–2.5 m out
// of the water and climb onto the low banks: thickest at the nest, thinning out toward the ragged
// edges, with open channels between clumps. Lily pads float on the water over the nest and around it,
// some in flower.
// One instanced mesh, swaying in the same wind as the grass (Grass.jsx).
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PLANET, SEA, rng } from './world.js';
import { makeMaterial } from './Grass.jsx';
import { POOL, MARSH_LENGTH as LENGTH, MARSH_WIDTH as WIDTH, MARSH_FRAME } from './pool.js';

const SPACING = 0.75; // m between clumps where it's thickest
const SUNK = 0.4; // m: in the water a clump's foot is this far under the surface
const BANK = 2.5; // m above the sea: no reeds on ground higher than this
const DRAW_DISTANCE = 140; // m
const PADS = 260; // lily pads...
const PAD_REACH = 14; // ...out to this far from the nest (m), thickest over it
const PAD_SIZE = [0.25, 0.7]; // m: their radii
export const PAD_GREEN = ['#3f6a2a', '#4c7a30', '#5b8a3a', '#6b8f3c'].map((h) => new THREE.Color(h));
export const FLOWER = ['#f6d6e4', '#f2b8cf', '#fff3f6'].map((h) => new THREE.Color(h));
const BASE = new THREE.Color('#2c3a17');
const TIP = new THREE.Color('#a9b86a');
const TINTS = ['#ffffff', '#d5e3b0', '#c4d89c', '#ece2b4'].map((h) => new THREE.Color(h));

/** A clump of reeds: seven long, nearly upright blades, 0.6 m tall before scaling (like a grass tuft). */
function reedGeometry() {
  const r = rng(11);
  const BLADES = 7, SEGS = 5;
  const pos = [], col = [], idx = [];
  const c = new THREE.Color();
  for (let b = 0; b < BLADES; b++) {
    const ang = (b / BLADES) * Math.PI * 2 + r() * 0.8;
    const lean = 0.04 + r() * 0.22;
    const h = (0.75 + r() * 0.25) * 0.6;
    const w = 0.012 + r() * 0.006;
    const dx = Math.cos(ang), dz = Math.sin(ang);
    const first = pos.length / 3;
    for (let s = 0; s <= SEGS; s++) {
      const f = s / SEGS;
      const out = Math.sin(lean) * h * f * f + 0.02;
      const y = Math.cos(lean * f) * h * f;
      const half = w * (1 - f * 0.9);
      const cx = dx * out, cz = dz * out;
      pos.push(cx - dz * half, y, cz + dx * half, cx + dz * half, y, cz - dx * half);
      c.copy(BASE).lerp(TIP, Math.pow(f, 1.3));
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
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  return g;
}

/** A lily pad: a flat disc, radius 1, with its notch; darker to the middle. */
export function padGeometry() {
  const g = new THREE.CircleGeometry(1, 22, 0.3, Math.PI * 2 - 0.3).rotateX(-Math.PI / 2);
  const pos = g.attributes.position, col = [], c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getZ(i));
    c.setRGB(0.75, 0.82, 0.7).lerp(new THREE.Color(1, 1, 1), r);
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}
/** A water lily: a cup of petals, 0.2 m across. */
export function flowerGeometry() {
  const g = new THREE.ConeGeometry(0.1, 0.12, 8, 1, true).rotateX(Math.PI).translate(0, 0.07, 0);
  return g;
}
/** The pads: scattered round the nest (thicker near it), on open water, not overlapping. */
function placePads() {
  const { up, along, across } = MARSH_FRAME;
  const r = rng(77);
  const pads = [];
  for (let tries = 0; tries < PADS * 12 && pads.length < PADS; tries++) {
    const a = r() * Math.PI * 2, dist = PAD_REACH * Math.pow(r(), 0.8);
    const x = Math.cos(a) * dist, y = Math.sin(a) * dist;
    const size = THREE.MathUtils.lerp(PAD_SIZE[0], PAD_SIZE[1], r()) * (1 - 0.3 * (dist / PAD_REACH));
    if (pads.some((p) => Math.hypot(p.x - x, p.y - y) < (p.size + size) * 0.95)) continue;
    const d = up.clone().addScaledVector(along, x / PLANET.radius).addScaledVector(across, y / PLANET.radius).normalize();
    if (SEA - PLANET.height(d) < 0.4) continue; // (on the water only)
    pads.push({ x, y, d, size, twist: r() * Math.PI * 2, green: Math.floor(r() * PAD_GREEN.length), flower: r() < 0.1 ? Math.floor(r() * FLOWER.length) : -1 });
  }
  return pads;
}

/** Smooth value noise in the plane (0 … 1). */
function noise2(x, y, seed) {
  const h = (i, j) => {
    const s = Math.sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(h(i, j), h(i + 1, j), u), THREE.MathUtils.lerp(h(i, j + 1), h(i + 1, j + 1), u), v);
}

function placeReeds() {
  const { up, along, across } = MARSH_FRAME;
  const r = rng(29);
  const R = PLANET.radius;
  const out = [];
  const d = new THREE.Vector3();
  const L = LENGTH / 2, W = WIDTH / 2;
  for (let u = -L - 4; u <= L + 4; u += SPACING) {
    for (let v = -W - 4; v <= W + 4; v += SPACING) {
      const x = u + (r() - 0.5) * SPACING, y = v + (r() - 0.5) * SPACING;
      // A rounded rectangle with a ragged edge, thinning out over its last few metres...
      const edge = Math.pow(Math.pow(Math.abs(x) / L, 4) + Math.pow(Math.abs(y) / W, 4), 0.25) + (noise2(x * 0.15, y * 0.15, 1) - 0.5) * 0.4;
      if (edge > 1 || r() < THREE.MathUtils.smoothstep(edge, 0.8, 1)) continue;
      // Thick at the nest, thinning out from there.
      if (r() > 1 - 0.85 * THREE.MathUtils.smoothstep(edge, 0.12, 1)) continue;
      // ...and broken into clumps, with open channels of water between them.
      const clump = noise2(x * 0.09, y * 0.09, 2) * 0.7 + noise2(x * 0.3, y * 0.3, 3) * 0.3;
      if (r() > THREE.MathUtils.smoothstep(clump, 0.3, 0.5)) continue;
      d.copy(up).addScaledVector(along, x / R).addScaledVector(across, y / R).normalize();
      const ground = PLANET.height(d);
      if (ground > SEA + BANK) continue;
      const wet = ground < SEA - SUNK;
      out.push({
        d: d.clone(),
        h: wet ? SEA - SUNK : ground - 0.03,
        // 1.5–2.5 m out of the water (shorter on dry banks), plus what's sunk.
        scale: ((1.5 + r()) * (wet ? 1 : 0.75) + (wet ? SUNK : 0)) / 0.55,
        twist: r() * Math.PI * 2,
        tint: Math.floor(r() * TINTS.length),
      });
    }
  }
  return out;
}

export default function Marsh() {
  const geometry = useMemo(reedGeometry, []);
  const material = useMemo(makeMaterial, []);
  const reeds = useMemo(placeReeds, []);
  const centre = useMemo(() => POOL.lair.clone().multiplyScalar(PLANET.radius + SEA), []);
  const ref = useRef();
  const padRef = useRef(), flowerRef = useRef();
  const pads = useMemo(placePads, []);
  const padGeo = useMemo(padGeometry, []), flowerGeo = useMemo(flowerGeometry, []);
  const padMat = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide }), []);
  const flowerMat = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: false, roughness: 0.7, side: THREE.DoubleSide }), []);
  const flowers = useMemo(() => pads.filter((p) => p.flower >= 0), [pads]);

  useLayoutEffect(() => {
    const mesh = ref.current;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), twist = new THREE.Quaternion();
    const pos = new THREE.Vector3(), sc = new THREE.Vector3();
    const Y = new THREE.Vector3(0, 1, 0);
    reeds.forEach((t, i) => {
      q.setFromUnitVectors(Y, t.d).multiply(twist.setFromAxisAngle(Y, t.twist));
      pos.copy(t.d).multiplyScalar(PLANET.radius + t.h);
      sc.set(t.scale * 0.8, t.scale, t.scale * 0.8);
      mesh.setMatrixAt(i, m.compose(pos, q, sc));
      mesh.setColorAt(i, TINTS[t.tint]);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    // The lily pads, a few cm above the water, and their flowers.
    const lay = (list, ref2, scaleOf, colorOf, lift) => {
      const im = ref2.current;
      list.forEach((p, i) => {
        q.setFromUnitVectors(Y, p.d).multiply(twist.setFromAxisAngle(Y, p.twist));
        pos.copy(p.d).multiplyScalar(PLANET.radius + SEA + lift);
        const k = scaleOf(p);
        im.setMatrixAt(i, m.compose(pos, q, sc.set(k, k, k)));
        im.setColorAt(i, colorOf(p));
      });
      im.instanceMatrix.needsUpdate = true;
      im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
    };
    lay(pads, padRef, (p) => p.size, (p) => PAD_GREEN[p.green], 0.03);
    if (flowers.length) lay(flowers, flowerRef, (p) => 0.8 + p.size, (p) => FLOWER[p.flower], 0.03);
  }, [reeds, pads, flowers]);

  useFrame(({ clock, camera }) => {
    material.userData.time.value = clock.elapsedTime;
    const near = camera.position.distanceTo(centre) < DRAW_DISTANCE;
    for (const r2 of [ref, padRef, flowerRef]) if (r2.current) r2.current.visible = near;
  });

  return (
    <>
      <instancedMesh ref={ref} args={[geometry, material, reeds.length]} raycast={() => null} />
      <instancedMesh ref={padRef} args={[padGeo, padMat, pads.length]} raycast={() => null} receiveShadow />
      {flowers.length > 0 && <instancedMesh ref={flowerRef} args={[flowerGeo, flowerMat, flowers.length]} raycast={() => null} />}
    </>
  );
}
