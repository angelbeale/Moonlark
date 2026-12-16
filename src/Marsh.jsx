// The giant crocodile's marsh: a stand of tall reeds 60 m long and 40 m wide over its nest
// (Crocodiles.jsx), its long side along the pool's deep water. The reeds stand 1.5–2.5 m out
// of the water and climb onto the low banks: thickest at the nest, thinning out toward the ragged
// edges, with open channels between clumps. A big bare boulder rises from the water beside the nest.
// One instanced mesh, swaying in the same wind as the grass (Grass.jsx).
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PLANET, SEA, rng } from './world.js';
import { COLLIDERS } from './flora.js';
import { rock } from './Props.jsx';
import { makeMaterial } from './Grass.jsx';
import { POOL } from './Crocodiles.jsx';

const LENGTH = 60; // m, along the trough
const WIDTH = 40; // m, across it
const SPACING = 0.75; // m between clumps where it's thickest
const SUNK = 0.4; // m: in the water a clump's foot is this far under the surface
const BANK = 2.5; // m above the sea: no reeds on ground higher than this
const DRAW_DISTANCE = 140; // m
const BOULDER_OFF = 10; // m from the nest, to the side
const BOULDER_SIZE = new THREE.Vector3(4.2, 5.2, 3.6); // m: its half-widths (it is squashed to 0.72 of its height)
const BOULDER_UP = 3.2; // m it stands out of the water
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

/** The marsh's frame at the lair: `along` follows the trough (the deep water's longest spread). */
function marshFrame() {
  const up = POOL.lair.clone();
  const e = new THREE.Vector3(0, 1, 0).cross(up);
  if (e.lengthSq() < 1e-6) e.set(1, 0, 0);
  e.normalize();
  const n = up.clone().cross(e);
  let sxx = 0, sxy = 0, syy = 0;
  const p = new THREE.Vector3();
  const R = PLANET.radius;
  for (let x = -35; x <= 35; x += 1.5) {
    for (let y = -35; y <= 35; y += 1.5) {
      p.copy(up).addScaledVector(e, x / R).addScaledVector(n, y / R).normalize();
      if (SEA - PLANET.height(p) < 3 || x * x + y * y > 35 * 35) continue;
      sxx += x * x; sxy += x * y; syy += y * y;
    }
  }
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const along = e.clone().multiplyScalar(Math.cos(ang)).addScaledVector(n, Math.sin(ang));
  const across = up.clone().cross(along);
  return { up, along, across };
}

/** The boulder beside the nest: where it stands, its shape, and a collider so the bird bumps into it. */
function makeBoulder() {
  const { up, across } = marshFrame();
  const dir = up.clone().addScaledVector(across, BOULDER_OFF / PLANET.radius).normalize();
  const geometry = rock(rng(4242), { angular: false, moss: false, base: new THREE.Color('#77726a'), detailLevel: 4 });
  const top = BOULDER_SIZE.y * 0.72;
  const centre = dir.clone().multiplyScalar(PLANET.radius + SEA + BOULDER_UP - top);
  const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7)); // (turned a little, for its best side)
  COLLIDERS.push({ body: PLANET, base: dir.clone().multiplyScalar(PLANET.radius + SEA), radius: Math.min(BOULDER_SIZE.x, BOULDER_SIZE.z) * 0.95, height: BOULDER_UP, dir });
  return { geometry, centre, quaternion };
}
const BOULDER = makeBoulder();

function placeReeds() {
  const { up, along, across } = marshFrame();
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
      if (Math.hypot(x, y - BOULDER_OFF) < BOULDER_SIZE.x * 0.95) continue; // (none inside the boulder)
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
  }, [reeds]);

  useFrame(({ clock, camera }) => {
    material.userData.time.value = clock.elapsedTime;
    if (ref.current) ref.current.visible = camera.position.distanceTo(centre) < DRAW_DISTANCE;
  });

  const stone = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }), []);
  return (
    <>
      <instancedMesh ref={ref} args={[geometry, material, reeds.length]} raycast={() => null} />
      <mesh geometry={BOULDER.geometry} material={stone} position={BOULDER.centre} quaternion={BOULDER.quaternion} scale={BOULDER_SIZE} castShadow receiveShadow />
    </>
  );
}
