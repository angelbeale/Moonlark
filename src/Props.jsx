// Procedurally modelled trees, bushes and rocks. Each species has several shape variants,
// built once from noise-displaced primitives with baked vertex colours (bark detail, foliage
// shading, rock crevices and moss), then drawn as instanced meshes.
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeVertices, mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from './world.js';
import { FLORA, SPECIES } from './flora.js';
import { GLOW_COLORS, GLOW_MATERIAL } from './glow.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Y = V(0, 1, 0);

/* ---------- Noise ---------- */
/** Smooth 3D noise in roughly [-1, 1]: a sum of randomly oriented sine waves. */
function makeNoise(r, octaves = 6) {
  const waves = Array.from({ length: octaves }, (_, i) => {
    const k = V(r() - 0.5, r() - 0.5, r() - 0.5).normalize().multiplyScalar(1 + i * 0.9);
    return { k, p: r() * Math.PI * 2, a: 1 / (1 + i * 0.6) };
  });
  const norm = waves.reduce((s, w) => s + w.a, 0) * 0.6;
  return (x, y, z) => {
    let s = 0;
    for (const w of waves) s += w.a * Math.sin(x * w.k.x + y * w.k.y + z * w.k.z + w.p);
    return s / norm;
  };
}

/* ---------- Geometry helpers ---------- */
/** Finish a part: smooth normals, vertex colours from colorFn(pos, normal, out), non-indexed, no UVs. */
function finish(geo, colorFn) {
  if (geo.attributes.uv) geo.deleteAttribute('uv');
  geo.computeVertexNormals();
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const p = V();
  const n = V();
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(nor, i);
    colorFn(p, n, c).toArray(colors, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo.index ? geo.toNonIndexed() : geo;
}

function displace(geo, fn) {
  const pos = geo.attributes.position;
  const v = V();
  for (let i = 0; i < pos.count; i++) {
    fn(v.fromBufferAttribute(pos, i), i);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  return geo;
}

/** Welded icosphere with noisy radius: leaf clumps, bushes, rocks. */
function lumpyBall(radius, detail, noise, rough, freq = 1.6) {
  let g = new THREE.IcosahedronGeometry(radius, detail);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const d = V();
  return displace(g, (v) => {
    d.copy(v).normalize();
    v.multiplyScalar(1 + rough * noise(d.x * freq, d.y * freq, d.z * freq));
  });
}

/** Tapered, gently curved trunk/branch from a to b with bark-like radial noise. */
function limb(a, b, r0, r1, noise, { radial = 8, segments = 5, bend = 0, bendDir = V(1, 0, 0), barkColor, barkColor2, bands = 0 }) {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r1, r0, len, radial, segments, false);
  g.deleteAttribute('uv');
  g.translate(0, len / 2, 0);
  displace(g, (v) => {
    const t = v.y / len;
    const radialScale = 1 + 0.12 * noise(v.x * 9, v.y * 3, v.z * 9);
    v.x *= radialScale;
    v.z *= radialScale;
    v.addScaledVector(bendDir, bend * t * t * len);
  });
  const q = new THREE.Quaternion().setFromUnitVectors(Y, b.clone().sub(a).normalize());
  g.applyQuaternion(q);
  g.translate(a.x, a.y, a.z);
  return finish(g, (p, n, c) => {
    const k = 0.5 + 0.5 * noise(p.x * 14, p.y * 4, p.z * 14);
    c.copy(barkColor).lerp(barkColor2, k);
    if (bands) c.multiplyScalar(0.85 + 0.15 * Math.sin(p.y * bands)); // palm trunk rings
    return c;
  });
}

/** Leafy clump with fake self-shadowing: darker underneath and inside, lighter on top. */
function leafClump(center, radius, scaleVec, noise, light, dark, detail = 2) {
  const g = lumpyBall(radius, detail, noise, 0.32, 2.2);
  g.scale(scaleVec.x, scaleVec.y, scaleVec.z);
  g.translate(center.x, center.y, center.z);
  return finish(g, (p, n, c) => {
    const up = 0.5 + 0.5 * n.y;
    const speck = 0.5 + 0.5 * noise(p.x * 6, p.y * 6, p.z * 6);
    return c.copy(dark).lerp(light, up * 0.75 + speck * 0.25);
  });
}

const col = (hex) => new THREE.Color(hex);

/* ---------- Species ---------- */
function conifer(r) {
  const noise = makeNoise(r);
  const H = 5.2 + r() * 1.6;
  const parts = [limb(V(0, 0, 0), V(0, H, 0), 0.24, 0.05, noise, { barkColor: col('#4a3424'), barkColor2: col('#2e2118') })];
  const tiers = 6 + Math.floor(r() * 3);
  const light = col('#3f6f3a').offsetHSL((r() - 0.5) * 0.04, 0, 0);
  const dark = col('#16301a');
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const y = 1.0 + t * (H - 1.4);
    const rad = (1.75 - 1.45 * t) * (0.9 + r() * 0.2);
    const h = 1.5 - 0.4 * t;
    const g = new THREE.ConeGeometry(rad, h, 12, 2, false);
    g.deleteAttribute('uv');
    const phase = r() * 6.28;
    displace(g, (v) => {
      const rimness = Math.max(0, 0.5 - v.y / h); // 0 at tip, 1 at rim
      const ang = Math.atan2(v.z, v.x);
      const jag = 1 + 0.2 * Math.sin(ang * 7 + phase) * rimness + 0.08 * noise(v.x * 3, y, v.z * 3);
      v.x *= jag;
      v.z *= jag;
      v.y -= rimness * rimness * 0.35; // drooping branch tips
    });
    g.translate(0, y + h / 2, 0);
    parts.push(finish(g, (p, n, c) => {
      const up = 0.5 + 0.5 * n.y;
      const k = 0.5 + 0.5 * noise(p.x * 5, p.y * 5, p.z * 5);
      return c.copy(dark).lerp(light, up * 0.7 + k * 0.3);
    }));
  }
  return parts;
}

function broadleaf(r) {
  const noise = makeNoise(r);
  const H = 2.4 + r() * 0.8;
  const bark = col('#5a4330');
  const bark2 = col('#3a2a1d');
  const bendDir = V(r() - 0.5, 0, r() - 0.5).normalize();
  const top = V(bendDir.x * 0.35, H, bendDir.z * 0.35);
  const parts = [limb(V(0, 0, 0), top, 0.34, 0.2, noise, { bend: 0.08, bendDir, barkColor: bark, barkColor2: bark2 })];
  const light = col('#64a03f').offsetHSL((r() - 0.5) * 0.06, 0, 0);
  const dark = col('#2d4f20');
  const crown = V(top.x, H + 1.2, top.z);
  const branches = 3 + Math.floor(r() * 2);
  for (let i = 0; i < branches; i++) {
    const a = (i / branches) * Math.PI * 2 + r() * 0.6;
    const end = crown.clone().add(V(Math.cos(a) * (1.0 + r() * 0.6), 0.2 + r() * 0.8, Math.sin(a) * (1.0 + r() * 0.6)));
    parts.push(limb(top.clone().multiplyScalar(0.92), end, 0.14, 0.05, noise, { radial: 6, segments: 2, barkColor: bark, barkColor2: bark2 }));
    parts.push(leafClump(end, 1.0 + r() * 0.5, V(1.1, 0.8, 1.1), noise, light, dark));
  }
  parts.push(leafClump(crown.clone().add(V(0, 0.6, 0)), 1.5 + r() * 0.3, V(1.2, 0.85, 1.2), noise, light, dark));
  return parts;
}

function birch(r) {
  const noise = makeNoise(r);
  const H = 4.6 + r() * 1.4;
  const bendDir = V(r() - 0.5, 0, r() - 0.5).normalize();
  const parts = [];
  const trunk = limb(V(0, 0, 0), V(0, H, 0), 0.16, 0.06, noise, { bend: 0.05, bendDir, barkColor: col('#e9e6df'), barkColor2: col('#d5d0c6') });
  // Black birch-bark marks.
  const c = trunk.attributes.color;
  const p = trunk.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const m = noise(p.getX(i) * 20, p.getY(i) * 9, p.getZ(i) * 20);
    if (m > 0.55) c.setXYZ(i, 0.12, 0.11, 0.1);
  }
  parts.push(trunk);
  const light = col('#8cbf4f').offsetHSL((r() - 0.5) * 0.05, 0, 0);
  const dark = col('#355a22');
  const clumps = 4 + Math.floor(r() * 3);
  for (let i = 0; i < clumps; i++) {
    const y = H * (0.55 + 0.45 * (i / clumps)) + 0.3;
    const a = r() * Math.PI * 2;
    const off = (1 - i / clumps) * 0.6 + 0.15;
    const at = V(Math.cos(a) * off + bendDir.x * 0.05 * H, y, Math.sin(a) * off + bendDir.z * 0.05 * H);
    parts.push(leafClump(at, 0.65 + r() * 0.35, V(0.9, 1.25, 0.9), noise, light, dark, 1));
  }
  return parts;
}

function pine(r) {
  const noise = makeNoise(r);
  const H = 6.2 + r() * 1.4;
  const bendDir = V(r() - 0.5, 0, r() - 0.5).normalize();
  const parts = [limb(V(0, 0, 0), V(0, H, 0), 0.24, 0.1, noise, { bend: 0.06, bendDir, barkColor: col('#8a5536'), barkColor2: col('#5b3622') })];
  const light = col('#3c6b44');
  const dark = col('#142a1c');
  const topX = bendDir.x * 0.06 * H;
  const topZ = bendDir.z * 0.06 * H;
  for (let i = 0; i < 4 + Math.floor(r() * 2); i++) {
    const a = r() * Math.PI * 2;
    const y = H - 1.4 + r() * 1.6;
    const off = 0.4 + r() * 0.7;
    const at = V(topX + Math.cos(a) * off, y, topZ + Math.sin(a) * off);
    if (off > 0.6) parts.push(limb(V(topX * 0.8, y - 0.5, topZ * 0.8), at, 0.07, 0.04, noise, { radial: 5, segments: 1, barkColor: col('#6a4029'), barkColor2: col('#4a2c1b') }));
    parts.push(leafClump(at, 0.9 + r() * 0.4, V(1.3, 0.55, 1.3), noise, light, dark));
  }
  return parts;
}

/** One palm frond along +Z: a thin stem with pairs of drooping leaflets that shorten toward the tip. */
function palmFrond(L, droop, r) {
  const pts = [];
  const stem = (t) => V(0, 0.25 * t * L - droop * (t * L) ** 2, t * L);
  const tri = (p1, p2, p3) => pts.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z, p3.x, p3.y, p3.z);
  const n = 20;
  for (let i = 0; i < n; i++) {
    const t0 = i / n;
    const t1 = (i + 1) / n;
    const a0 = stem(t0);
    const a1 = stem(t1);
    // stem strip
    tri(V(a0.x - 0.03, a0.y, a0.z), V(a0.x + 0.03, a0.y, a0.z), a1);
    if (i < 1) continue;
    const len = (0.75 - 0.55 * t0) * (0.85 + r() * 0.3);
    for (const side of [-1, 1]) {
      const tip = a0.clone().add(V(side * len, -0.3 * len - 0.15 * t0, 0.35 * len));
      tri(a0, V(a0.x, a0.y, a0.z + 0.12), tip);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return g;
}

function palm(r) {
  const noise = makeNoise(r);
  const H = 4.8 + r() * 1.4;
  const lean = V(r() - 0.5, 0, r() - 0.5).normalize();
  const curve = new THREE.CatmullRomCurve3([
    V(0, 0, 0),
    V(lean.x * 0.4, H * 0.4, lean.z * 0.4),
    V(lean.x * 1.2, H * 0.75, lean.z * 1.2),
    V(lean.x * 1.9, H, lean.z * 1.9),
  ]);
  let trunk = new THREE.TubeGeometry(curve, 16, 0.17, 8, false);
  trunk.deleteAttribute('uv');
  trunk = finish(trunk, (p, n, c) => c.copy(col('#8b7355')).lerp(col('#5f4a35'), 0.5 + 0.5 * Math.sin(p.y * 9)));
  const parts = [trunk];
  const top = curve.getPoint(1);
  const fronds = 7 + Math.floor(r() * 3);
  for (let i = 0; i < fronds; i++) {
    const g = palmFrond(2.6 + r() * 0.9, 0.1 + r() * 0.06, r);
    g.rotateY((i / fronds) * Math.PI * 2 + r() * 0.3);
    g.translate(top.x, top.y, top.z);
    parts.push(finish(g, (p, n, c) => c.copy(col('#3a7a2c')).lerp(col('#95c24f'), 0.5 + 0.5 * noise(p.x * 4, p.y * 4, p.z * 4))));
  }
  for (let i = 0; i < 3; i++) {
    const g = new THREE.SphereGeometry(0.16, 8, 6);
    g.translate(top.x + Math.cos(i * 2.1) * 0.2, top.y - 0.15, top.z + Math.sin(i * 2.1) * 0.2);
    parts.push(finish(g, (p, n, c) => c.set('#5a4026')));
  }
  return parts;
}

function dead(r) {
  const noise = makeNoise(r);
  const H = 3.4 + r() * 1.4;
  const bark = col('#7d7468');
  const bark2 = col('#4f4840');
  const bendDir = V(r() - 0.5, 0, r() - 0.5).normalize();
  const parts = [limb(V(0, 0, 0), V(0, H, 0), 0.26, 0.05, noise, { bend: 0.1, bendDir, barkColor: bark, barkColor2: bark2 })];
  const n = 3 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const y = H * (0.35 + 0.5 * r());
    const a = r() * Math.PI * 2;
    const from = V(bendDir.x * 0.1 * (y / H) ** 2 * H, y, bendDir.z * 0.1 * (y / H) ** 2 * H);
    const len = 0.8 + r() * 1.2;
    const to = from.clone().add(V(Math.cos(a) * len, 0.4 + r() * 0.9, Math.sin(a) * len));
    parts.push(limb(from, to, 0.09, 0.02, noise, { radial: 5, segments: 2, bend: 0.1, bendDir: V(0, 1, 0), barkColor: bark, barkColor2: bark2 }));
    if (r() < 0.6) {
      const to2 = to.clone().add(V((r() - 0.5) * 0.8, 0.3 + r() * 0.5, (r() - 0.5) * 0.8));
      parts.push(limb(to, to2, 0.03, 0.01, noise, { radial: 4, segments: 1, barkColor: bark, barkColor2: bark2 }));
    }
  }
  return parts;
}

function bush(r, flowers = false) {
  const noise = makeNoise(r);
  const light = col(flowers ? '#5d9a45' : '#6a9a3e').offsetHSL((r() - 0.5) * 0.08, 0, 0);
  const dark = col('#1f3a18');
  const parts = [];
  const blobs = 3 + Math.floor(r() * 3);
  const spots = [];
  for (let i = 0; i < blobs; i++) {
    const a = r() * Math.PI * 2;
    const off = r() * 0.45;
    const rad = 0.4 + r() * 0.35;
    const at = V(Math.cos(a) * off, rad * 0.75, Math.sin(a) * off);
    spots.push([at, rad]);
    parts.push(leafClump(at, rad, V(1.15, 0.8, 1.15), noise, light, dark, 1));
  }
  if (flowers) {
    const petal = col(['#f2a7c9', '#f5e05a', '#f4f1ea', '#c79af2'][Math.floor(r() * 4)]);
    for (let i = 0; i < 26; i++) {
      const [at, rad] = spots[Math.floor(r() * spots.length)];
      const dir = V(r() - 0.5, r() * 0.9 + 0.1, r() - 0.5).normalize();
      const g = new THREE.IcosahedronGeometry(0.06 + r() * 0.03, 0);
      const p = at.clone().addScaledVector(dir, rad * 1.05);
      g.translate(p.x, p.y * 0.8 + 0.05, p.z);
      parts.push(finish(g, (pp, n, c) => c.copy(petal)));
    }
  }
  return parts;
}

/** One mushroom: pale stem, domed cap in its glow colour with brighter spots, glowing gills. */
function mushroom(r, at, height, capR, glow, parts) {
  const lean = V(r() - 0.5, 0, r() - 0.5).normalize();
  const tilt = (r() - 0.3) * 0.35;
  const q = new THREE.Quaternion().setFromAxisAngle(V(lean.z, 0, -lean.x), tilt);
  const place = (g) => {
    g.applyQuaternion(q);
    g.translate(at.x, at.y, at.z);
    return g;
  };
  const stemCol = col('#b9b19c');
  const stem = new THREE.CylinderGeometry(capR * 0.22, capR * 0.32, height, 7, 3);
  stem.translate(0, height / 2, 0);
  parts.push(place(finish(stem, (p, n, c) => c.copy(stemCol).multiplyScalar(0.75 + 0.25 * (p.y / height)))));

  const capH = 0.5 + r() * 0.35;
  const cap = new THREE.SphereGeometry(capR, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  cap.scale(1, capH, 1);
  cap.translate(0, height, 0);
  const spot = glow.clone().lerp(col('#ffffff'), 0.55);
  const deep = glow.clone().multiplyScalar(0.55);
  const spots = Array.from({ length: 5 }, () => V(r() - 0.5, 0.5 + r() * 0.5, r() - 0.5).normalize());
  parts.push(place(finish(cap, (p, n, c) => {
    const d = V(p.x, (p.y - height) / capH, p.z).normalize();
    c.copy(deep).lerp(glow, 0.35 + 0.65 * (1 - d.y)); // brightest toward the rim
    if (spots.some((s) => s.dot(d) > 0.96)) c.copy(spot);
    return c;
  })));

  const gills = new THREE.CircleGeometry(capR * 0.97, 12);
  gills.rotateX(Math.PI / 2); // facing down
  gills.translate(0, height + 0.002, 0);
  parts.push(place(finish(gills, (p, n, c) => c.copy(glow))));
}

/** A little cluster of glowing mushrooms, about 0.1–0.4 m tall at scale 1. */
function glowshroom(r, variant) {
  const glow = GLOW_COLORS[variant % GLOW_COLORS.length];
  const parts = [];
  const n = 3 + Math.floor(r() * 5);
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2;
    const off = i === 0 ? 0 : 0.08 + r() * 0.3;
    const h = 0.1 + r() * 0.3;
    mushroom(r, V(Math.cos(a) * off, 0, Math.sin(a) * off), h, 0.04 + h * 0.3 + r() * 0.03, glow, parts);
  }
  return parts;
}

/** A tall glowcap, about 1.4 m at scale 1, with a few small ones at its foot. */
function glowcap(r, variant) {
  const glow = GLOW_COLORS[variant % GLOW_COLORS.length];
  const parts = [];
  mushroom(r, V(0, 0, 0), 1.1 + r() * 0.4, 0.45 + r() * 0.15, glow, parts);
  const n = 2 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2;
    const off = 0.35 + r() * 0.3;
    const h = 0.15 + r() * 0.35;
    mushroom(r, V(Math.cos(a) * off, 0, Math.sin(a) * off), h, 0.06 + h * 0.3, glow, parts);
  }
  return parts;
}

/** Boulder or fractured rock: lumpy sphere, optionally sliced by planes; crevices darker, moss on top. */
export function rock(r, { angular, moss, base }) {
  const noise = makeNoise(r);
  const detail = makeNoise(r);
  let g = new THREE.IcosahedronGeometry(1, 3);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const planes = angular
    ? Array.from({ length: 5 + Math.floor(r() * 4) }, () => ({ n: V(r() - 0.5, (r() - 0.3) * 0.8, r() - 0.5).normalize(), c: 0.5 + r() * 0.35 }))
    : [];
  const pos = g.attributes.position;
  const crevice = new Float32Array(pos.count);
  const d = V();
  displace(g, (v, i) => {
    d.copy(v).normalize();
    const big = noise(d.x * 1.3, d.y * 1.3, d.z * 1.3);
    const fine = detail(d.x * 5, d.y * 5, d.z * 5);
    const rad = 1 + 0.26 * big + 0.06 * fine;
    v.copy(d).multiplyScalar(rad);
    for (const p of planes) {
      const k = v.dot(p.n) - p.c;
      if (k > 0) v.addScaledVector(p.n, -k * 0.92);
    }
    crevice[i] = Math.min(0, 0.26 * big + 0.06 * fine);
    v.y *= 0.72;
  });
  const tone = base.clone().offsetHSL((r() - 0.5) * 0.04, (r() - 0.5) * 0.05, (r() - 0.5) * 0.08);
  const darkTone = tone.clone().multiplyScalar(0.55);
  const mossCol = col('#56703a');
  const lichen = col('#b9b27a');
  let i = 0;
  return finish(g, (p, n, c) => {
    const grain = 0.5 + 0.5 * detail(p.x * 11, p.y * 11, p.z * 11);
    c.copy(darkTone).lerp(tone, 0.55 + 0.45 * grain);
    c.lerp(darkTone, Math.min(1, -crevice[i] * 5)); // dark crevices
    if (moss) {
      const top = THREE.MathUtils.smoothstep(n.y, 0.45, 0.85);
      const patch = THREE.MathUtils.smoothstep(noise(p.x * 3, p.y * 3, p.z * 3), -0.1, 0.4);
      c.lerp(mossCol, top * patch * 0.85);
      if (grain > 0.85) c.lerp(lichen, 0.5);
    }
    i++;
    return c;
  });
}

/** Kelp: a few tall wavy ribbons rising from a holdfast, about 3 m tall at scale 1. */
function kelp(r) {
  const noise = makeNoise(r);
  const parts = [];
  const strands = 3 + Math.floor(r() * 4);
  for (let i = 0; i < strands; i++) {
    const H = 2.2 + r() * 1.2;
    const g = new THREE.PlaneGeometry(0.16 + r() * 0.08, H, 1, 16);
    g.deleteAttribute('uv');
    g.translate(0, H / 2, 0);
    const phase = r() * 6.28;
    const lean = V((r() - 0.5) * 0.5, 0, (r() - 0.5) * 0.5);
    displace(g, (v) => {
      const t = v.y / H;
      v.x *= 0.6 + 0.8 * Math.sin(t * Math.PI); // narrow at base and tip
      v.x += Math.sin(v.y * 2.1 + phase) * 0.18 * t + lean.x * t * H * 0.3;
      v.z += Math.cos(v.y * 1.6 + phase) * 0.14 * t + lean.z * t * H * 0.3;
    });
    g.rotateY(r() * Math.PI);
    g.translate((r() - 0.5) * 0.5, 0, (r() - 0.5) * 0.5);
    parts.push(finish(g, (p, n, c) => c.copy(col('#3d5a22')).lerp(col('#9aa13c'), Math.min(1, p.y / H) * 0.7 + 0.15 * noise(p.x * 5, p.y * 3, p.z * 5))));
  }
  return parts;
}

/** Coral: either a branching colony or a lumpy brain coral, in reef colours. */
function coral(r) {
  const noise = makeNoise(r);
  const hue = col(['#ff7f50', '#e85d9a', '#9b6ad6', '#f2c14e', '#4fc3c8'][Math.floor(r() * 5)]);
  const deep = hue.clone().multiplyScalar(0.55);
  const parts = [];
  if (r() < 0.45) {
    const g = lumpyBall(0.55, 3, noise, 0.18, 3);
    g.scale(1, 0.6, 1);
    g.translate(0, 0.2, 0);
    parts.push(finish(g, (p, n, c) => c.copy(deep).lerp(hue, 0.5 + 0.5 * Math.sin(p.x * 22 + noise(p.x * 3, p.y * 3, p.z * 3) * 4))));
  } else {
    const grow = (from, dir, len, rad, depth) => {
      const to = from.clone().addScaledVector(dir, len);
      parts.push(limb(from, to, rad, rad * 0.7, noise, { radial: 5, segments: 1, barkColor: deep, barkColor2: hue }));
      if (depth === 0) {
        const tip = lumpyBall(rad * 1.3, 1, noise, 0.2);
        tip.translate(to.x, to.y, to.z);
        parts.push(finish(tip, (p, n, c) => c.copy(hue).offsetHSL(0, 0, 0.1)));
        return;
      }
      for (let k = 0; k < 2; k++) {
        const nd = dir.clone().add(V((r() - 0.5) * 0.9, 0.2, (r() - 0.5) * 0.9)).normalize();
        grow(to, nd, len * 0.75, rad * 0.75, depth - 1);
      }
    };
    for (let i = 0; i < 3; i++) grow(V((r() - 0.5) * 0.3, 0, (r() - 0.5) * 0.3), V((r() - 0.5) * 0.6, 1, (r() - 0.5) * 0.6).normalize(), 0.35, 0.07, 2);
  }
  return parts;
}

const BUILDERS = {
  kelp,
  coral,
  conifer,
  broadleaf,
  birch,
  pine,
  palm,
  dead,
  bush: (r) => bush(r, false),
  flowerBush: (r) => bush(r, true),
  boulder: (r) => [rock(r, { angular: false, moss: true, base: col('#8a857c') })],
  shard: (r) => [rock(r, { angular: true, moss: true, base: col('#7a7672') })],
  moonRock: (r) => [rock(r, { angular: r() < 0.5, moss: false, base: col('#a29e97') })],
  glowshroom,
  glowcap,
};

const MATERIALS = {
  default: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
  doubleSided: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }), // thin leaves: palms, kelp
};

/* ---------- Rendering ---------- */
function SpeciesVariant({ geometry, material, items }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const mesh = ref.current;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const qLean = new THREE.Quaternion();
    const qTwist = new THREE.Quaternion();
    const axis = V();
    const pos = V();
    const c = new THREE.Color();
    items.forEach((it, i) => {
      q.setFromUnitVectors(Y, it.dir);
      axis.set(Math.cos(it.leanAxis), 0, Math.sin(it.leanAxis));
      qLean.setFromAxisAngle(axis, it.lean);
      qTwist.setFromAxisAngle(Y, it.twist);
      q.multiply(qLean).multiply(qTwist);
      pos.copy(it.base).addScaledVector(it.dir, -it.sink);
      mesh.setMatrixAt(i, m.compose(pos, q, it.scale));
      mesh.setColorAt(i, c.setRGB(it.tint, it.tint, it.tint).offsetHSL(it.hue, 0, 0));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items]);
  return <instancedMesh ref={ref} args={[geometry, material, items.length]} />;
}

export default function Flora({ body }) {
  const groups = useMemo(() => {
    const out = [];
    let seed = 1000;
    for (const [species, info] of Object.entries(SPECIES)) {
      for (let v = 0; v < info.variants; v++) {
        const items = FLORA.filter((it) => it.body === body && it.species === species && it.variant === v);
        seed += 17;
        if (!items.length) continue;
        const geometry = mergeGeometries(BUILDERS[species](rng(seed), v));
        geometry.computeBoundingSphere();
        out.push({ key: `${species}-${v}`, geometry, items, material: species.startsWith('glow') ? GLOW_MATERIAL : species === 'palm' || species === 'kelp' ? MATERIALS.doubleSided : MATERIALS.default });
      }
    }
    return out;
  }, [body]);

  return groups.map((g) => <SpeciesVariant key={g.key} geometry={g.geometry} material={g.material} items={g.items} />);
}
