// The marsh world's lily pads (world.js WORLD_C, user: "everywhere"): colonies of them floating all over
// its water, on the open water of its clearings and its opening's pond (none among the grass: user), a
// tenth in flower. The same pads and flowers as the first world's marsh (Marsh.jsx). Grouped into
// patches by place, each drawn only within DRAW_DISTANCE of the camera (and when on the screen).
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PLANET, SEA, rng, WORLD_C, C_CLEAR, isleLook } from './world.js';
import { padGeometry, flowerGeometry, FLOWER } from './Marsh.jsx';

// (The grass's own colours, base to tip (Grass.jsx MARSH_BASE, MARSH_TIP): user.)
const PAD_GREEN = ['#8a8166', '#948b6e', '#a39a7a', '#b3aa88'].map((h) => new THREE.Color(h).multiplyScalar(0.78)); // (a little darker: lying flat they catch more light than the blades)

const TRIES = 260000; // spots tried, all over the planet
const PAD_SIZE = [0.22, 0.65]; // m: their radii
const OPEN = 0.35; // the chance a spot in a colony gets a pad (only on open water, where no grass grows: user)
const FLOWERING = 0; // (no flowers: user)
const CELL = 24; // m: a patch's size
const DRAW_DISTANCE = 120; // m

/** Smooth 3D value noise (0 … 1). */
function noise3(x, y, z, seed) {
  const h = (i, j, k) => { const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7 + seed * 19.3) * 43758.5453; return s - Math.floor(s); };
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), fx = x - i, fy = y - j, fz = z - k;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const L = THREE.MathUtils.lerp;
  return L(L(L(h(i, j, k), h(i + 1, j, k), u), L(h(i, j + 1, k), h(i + 1, j + 1, k), u), v),
    L(L(h(i, j, k + 1), h(i + 1, j, k + 1), u), L(h(i, j + 1, k + 1), h(i + 1, j + 1, k + 1), u), v), w);
}

/** The pads, in patches: [{ centre, pads: [{ d, size, twist, green, flower }] }]. */
function placePads() {
  const r = rng(5353), R = PLANET.radius, P = WORLD_C.portals[0];
  const cells = new Map(), near = new Map(); // patches; a 1.5 m grid of the pads so far, for spacing
  const key = (p, s) => `${Math.round(p.x / s)},${Math.round(p.y / s)},${Math.round(p.z / s)}`;
  const p = new THREE.Vector3();
  for (let t = 0; t < TRIES; t++) {
    const d = new THREE.Vector3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1);
    if (d.lengthSq() > 1 || d.lengthSq() < 1e-4) continue;
    d.normalize();
    if (WORLD_C.portals.some((Q) => d.angleTo(Q.u) < 0.5 && Q.inside(p.copy(d).multiplyScalar(R + SEA), 1))) continue; // (none over the openings themselves)
    const deep = SEA - WORLD_C.height(d);
    if (deep < C_CLEAR + 0.15) continue; // (on the open water only, clear of the grass (grassPlaces.js: none deeper than C_CLEAR): user)
    p.copy(d).multiplyScalar(R);
    const colony = noise3(p.x / 9, p.y / 9, p.z / 9, 1) * 0.75 + noise3(p.x / 3, p.y / 3, p.z / 3, 2) * 0.25;
    const chance = OPEN * THREE.MathUtils.smoothstep(colony, 0.38, 0.55);
    if (r() > chance) continue;
    const size = THREE.MathUtils.lerp(PAD_SIZE[0], PAD_SIZE[1], r());
    const k = key(p, 1.5);
    let clash = false;
    for (let a = -1; a <= 1 && !clash; a++) for (let b = -1; b <= 1 && !clash; b++) for (let c = -1; c <= 1 && !clash; c++) {
      const list = near.get(`${Math.round(p.x / 1.5) + a},${Math.round(p.y / 1.5) + b},${Math.round(p.z / 1.5) + c}`);
      if (list) clash = list.some((o) => o.at.distanceTo(p) < (o.size + size) * 0.95);
    }
    if (clash) continue;
    const pad = { d, at: p.clone(), size, twist: r() * Math.PI * 2, green: Math.floor(r() * PAD_GREEN.length), flower: r() < FLOWERING ? Math.floor(r() * FLOWER.length) : -1 };
    if (!near.has(k)) near.set(k, []);
    near.get(k).push(pad);
    const ck = key(p, CELL);
    if (!cells.has(ck)) cells.set(ck, { centre: new THREE.Vector3(), pads: [] });
    cells.get(ck).pads.push(pad);
  }
  for (const c of cells.values()) {
    for (const q of c.pads) c.centre.add(q.d);
    c.centre.normalize().multiplyScalar(R + SEA);
  }
  return [...cells.values()];
}

const padGeo = padGeometry(), flowerGeo = flowerGeometry();
const padMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide });
const flowerMat = new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide });

function PadPatch({ patch }) {
  const padRef = useRef(), flowerRef = useRef();
  const flowers = useMemo(() => patch.pads.filter((p) => p.flower >= 0), [patch]);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), twist = new THREE.Quaternion(), pos = new THREE.Vector3(), sc = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
    const lay = (list, im, scaleOf, colorOf) => {
      if (!im) return;
      list.forEach((p, i) => {
        q.setFromUnitVectors(Y, p.d).multiply(twist.setFromAxisAngle(Y, p.twist));
        pos.copy(p.d).multiplyScalar(PLANET.radius + (p.sea ?? SEA) + 0.03); // (a few cm above the water)
        const k = scaleOf(p);
        im.setMatrixAt(i, m.compose(pos, q, sc.set(k, k, k)));
        im.setColorAt(i, colorOf(p));
      });
      im.instanceMatrix.needsUpdate = true;
      im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
      im.matrixAutoUpdate = false;
    };
    lay(patch.pads, padRef.current, (p) => p.size, (p) => PAD_GREEN[p.green]);
    lay(flowers, flowerRef.current, (p) => 0.8 + p.size, (p) => FLOWER[p.flower]);
  }, [patch, flowers]);
  const tideT = useRef(0);
  useFrame(({ camera }, dt) => {
    const on = camera.position.distanceTo(patch.centre) < DRAW_DISTANCE + CELL;
    // (On the rock planet, riding the tide (user): their heights followed a few times a second; on the
    // mud when it's gone out from under them.)
    if (patch.world?.tide && on && padRef.current && (tideT.current -= dt) < 0) {
      tideT.current = 0.2;
      const im = padRef.current, m = new THREE.Matrix4(), pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
      patch.pads.forEach((p, i) => {
        im.getMatrixAt(i, m); m.decompose(pos, q, sc);
        pos.copy(p.d).multiplyScalar(PLANET.radius + Math.max(patch.world.tide(p.d), patch.world.height(p.d) + 0.02) + 0.03);
        im.setMatrixAt(i, m.compose(pos, q, sc));
      });
      im.instanceMatrix.needsUpdate = true;
    }
    if (padRef.current) padRef.current.visible = on;
    if (flowerRef.current) flowerRef.current.visible = on;
  });
  return (
    <>
      <instancedMesh ref={padRef} args={[padGeo, padMat, patch.pads.length]} raycast={() => null} />
      {flowers.length > 0 && <instancedMesh ref={flowerRef} args={[flowerGeo, flowerMat, flowers.length]} raycast={() => null} />}
    </>
  );
}

/**
 * Lily pads round the islands dressed as the marsh (user 2026-12-26; world.js isleLook): colonies on the
 * open water round each, from just off its sawgrass out past its shelf, as thick as the marsh's.
 */
function placeIslePads(w) {
  const out = [], R = PLANET.radius;
  w.portals.forEach((P, n) => {
    if (P.bare || isleLook(P) !== 'C') return;
    const r = rng(5400 + n), pads = [], p = new THREE.Vector3();
    for (let t = 0; t < 9000; t++) {
      const th = r() * Math.PI * 2, rho = P.isleAt(th) * (0.35 + 1.1 * Math.sqrt(r()));
      const d = P.C.clone().addScaledVector(P.a, Math.cos(th) * rho).addScaledVector(P.b, Math.sin(th) * rho).normalize();
      const sea = w.tide ? w.tide(d) : SEA;
      if (sea - w.height(d) < C_CLEAR + 0.15) continue; // (on open water, clear of the grass)
      p.copy(d).multiplyScalar(R);
      const colony = noise3(p.x / 7, p.y / 7, p.z / 7, 3 + n) * 0.75 + noise3(p.x / 2.5, p.y / 2.5, p.z / 2.5, 4 + n) * 0.25;
      if (r() > (w.tide ? 0.07 : 0.6) * THREE.MathUtils.smoothstep(colony, 0.32, 0.5)) continue; // (the rock planet's: far fewer, user)
      const size = THREE.MathUtils.lerp(PAD_SIZE[0], PAD_SIZE[1], r());
      if (pads.some((o) => o.at.distanceTo(p) < (o.size + size) * 0.95)) continue;
      pads.push({ d, at: p.clone(), size, sea, twist: r() * Math.PI * 2, green: Math.floor(r() * PAD_GREEN.length), flower: -1 });
    }
    if (!pads.length) return;
    const centre = pads.reduce((c, q) => c.add(q.d), new THREE.Vector3()).normalize().multiplyScalar(R + SEA);
    out.push({ centre, pads, world: w });
  });
  return out;
}
export function IslePads({ world }) {
  const patches = useMemo(() => placeIslePads(world), [world]);
  return <>{patches.map((p, i) => <PadPatch key={i} patch={p} />)}</>;
}

export default function MarshPads() {
  const patches = useMemo(placePads, []);
  if (new URLSearchParams(location.search).has('debug')) window.marshPads = patches; // (for tests)
  return <>{patches.map((p, i) => <PadPatch key={i} patch={p} />)}</>;
}
