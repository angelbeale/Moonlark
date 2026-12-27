// Procedurally modelled trees, bushes and rocks. Each species has several shape variants. Forest
// trees are grown branch by branch (ezTree.js) with leaf cards; the rest are built once from noise-displaced primitives with baked vertex colours (bark detail, foliage
// shading, rock crevices and moss), then drawn as instanced meshes.
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeVertices, mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng, WORLDS } from './world.js';
import { FLORA, SPECIES } from './flora.js';
import { LEAF_LIFT } from './glow.js';
import { growTree, varyPreset, TREE_PRESETS, leafTexture } from './ezTree.js';
import { facetedRock, stoneMaterial } from './stone.js';
import { leafCloud } from './cards.js';
import { addLeafSway } from './leafSway.js';
import { LIGHT } from './quality.js';
import { farGeometry, simplifierReady } from './farModel.js';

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
  geo.setAttribute('foliage', new THREE.BufferAttribute(new Float32Array(pos.count), 1));
  return geo.index ? geo.toNonIndexed() : geo;
}

/**
 * Finish a piece of foliage so it reads as part of one soft, rounded crown: its normals are bent
 * toward the crown's own shape (centre + radii), so separate lumps shade as a single canopy.
 * Colour: shadowed and dark inside and underneath, sunlit and warmer on top.
 */
function finishFoliage(geo, centre, radii, blend, light, dark, noise) {
  if (geo.attributes.uv) geo.deleteAttribute('uv');
  geo.computeVertexNormals();
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const p = V();
  const n = V();
  const cn = V();
  const c = new THREE.Color();
  const sunlit = col('#c2c975');
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(nor, i);
    cn.copy(p).sub(centre).divide(radii);
    const outer = Math.min(1, cn.length()); // 0 at the heart of the crown, 1 at its surface
    cn.normalize();
    n.lerp(cn, blend).normalize();
    nor.setXYZ(i, n.x, n.y, n.z);
    const speck = 0.5 + 0.5 * noise(p.x * 3.5, p.y * 3.5, p.z * 3.5);
    c.copy(dark).lerp(light, THREE.MathUtils.clamp(0.25 + 0.5 * n.y * 0.5 + 0.35 * outer + 0.2 * speck, 0, 1));
    c.lerp(sunlit, Math.max(0, n.y) ** 2 * 0.25 * outer);
    c.toArray(colors, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('foliage', new THREE.BufferAttribute(new Float32Array(pos.count).fill(1), 1));
  return geo.index ? geo.toNonIndexed() : geo;
}

/** A soft crown: many small leaf clusters through an ellipsoid (mostly near its surface), lit as one. */
function canopy(centre, radii, count, clumpSize, noise, r, light, dark, parts, blend = 0.72) {
  for (let i = 0; i < count; i++) {
    const dir = V(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
    if (dir.y < -0.5) dir.y *= 0.5; // fewer clusters hanging underneath
    const depth = 0.55 + 0.4 * Math.sqrt(r());
    const at = dir.multiply(radii).multiplyScalar(depth).add(centre);
    const size = clumpSize * (0.7 + r() * 0.5);
    const g = lumpyBall(size, 1, noise, 0.35, 2.4);
    g.scale(1.1, 0.85, 1.1);
    g.translate(at.x, at.y, at.z);
    parts.push(finishFoliage(g, centre, radii, blend, light, dark, noise));
  }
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


const col = (hex) => new THREE.Color(hex);

/* ---------- Species ---------- */
/** A procedural tree (ezTree.js): wood parts, with its leaf cards attached as parts.leaves. */
function ezTree(species, r, extra) {
  const { wood, leaves } = growTree(varyPreset(TREE_PRESETS[species], r), r);
  const parts = [wood, ...(extra ? extra(r) : [])];
  parts.leaves = [{ geometry: leaves, texture: TREE_PRESETS[species].texture }];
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

function bush(r, flowers = false, bare = false) {
  const noise = makeNoise(r);
  // (User 2026-12-22: lighter, near the ground's green, each bush a little its own.)
  const light = col(flowers ? '#869a66' : '#919c62').offsetHSL((r() - 0.5) * 0.08, 0, 0);
  const dark = col('#4a5439');
  const parts = [];
  // A few thin stems under the leaves.
  for (let i = 0; i < 4; i++) {
    const a = r() * Math.PI * 2;
    const tip = V(Math.cos(a) * 0.45, 0.55 + r() * 0.25, Math.sin(a) * 0.45);
    parts.push(limb(V(0, 0, 0), tip, 0.05, 0.02, noise, { radial: 4, segments: 2, barkColor: col('#5b4a3d'), barkColor2: col('#3d3128') }));
  }
  // Leaf clumps through a squat ellipsoid, mostly near its surface (as the old lumpy crown).
  const centre = V(0, 0.55, 0);
  const radii = V(0.95, 0.6, 0.95);
  const clumps = [];
  for (let i = 0; i < 9; i++) {
    const dir = V(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
    if (dir.y < -0.5) dir.y *= 0.5;
    const depth = 0.55 + 0.4 * Math.sqrt(r());
    clumps.push({ p: dir.multiply(radii).multiplyScalar(depth).add(centre), r: 0.52 * (0.7 + r() * 0.5) });
  }
  parts.leaves = [{ geometry: leafCloud(clumps, { centre, radii, light, dark, cardSize: 0.5, perArea: 14, r }), texture: 'small' }];
  // Blossoms: every flowering bush, and (as on the island) some plain ones carry yellow clusters.
  if (!bare && (flowers || r() < 0.35)) {
    const palette = flowers ? ['#e0b836', '#e8c64a', '#f2a7c9', '#f4f1ea', '#c79af2'] : ['#e0b836', '#e8c64a', '#d6a530'];
    const petal = col(palette[Math.floor(r() * palette.length)]);
    const blossoms = [];
    for (let i = 0; i < 14; i++) {
      const dir = V(r() - 0.5, r() * 0.9 + 0.1, r() - 0.5).normalize();
      blossoms.push({ p: dir.multiply(radii).multiplyScalar(0.95).add(centre), r: 0.1 + r() * 0.05 });
    }
    parts.leaves.push({ geometry: leafCloud(blossoms, { centre, radii, light: petal, dark: petal.clone().multiplyScalar(0.75), cardSize: 0.28, perArea: 30, minCards: 2, r }), texture: 'flower' });
  }
  return parts;
}

/** Canopy tree: a tall straight trunk on buttress roots, branching up into the high canopy. */
/** Buttress roots flaring out from a giant's trunk. */
function buttressRoots(r) {
  const noise = makeNoise(r);
  const bark = col('#6f6252');
  const bark2 = col('#463b30');
  const parts = [];
  const roots = 4 + Math.floor(r() * 3);
  for (let i = 0; i < roots; i++) {
    const a = (i / roots) * Math.PI * 2 + r() * 0.5;
    const from = V(Math.cos(a) * 0.3, 1.8 + r() * 0.8, Math.sin(a) * 0.3);
    const out = 1.5 + r() * 0.8;
    parts.push(limb(from, V(Math.cos(a) * out, -0.15, Math.sin(a) * out), 0.32, 0.1, noise, { radial: 5, segments: 2, bend: 0.15, bendDir: V(Math.cos(a), 0.6, Math.sin(a)), barkColor: bark, barkColor2: bark2 }));
  }
  return parts;
}

/** Boulder or fractured rock: lumpy sphere, optionally sliced by planes; crevices darker, moss on top. */
export function rock(r, { angular, moss, base, detailLevel = 3 }) {
  const noise = makeNoise(r);
  const detail = makeNoise(r);
  let g = new THREE.IcosahedronGeometry(1, detailLevel);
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
  broadleaf: (r) => ezTree('broadleaf', r),
  birch: (r) => ezTree('birch', r),
  pine: (r) => ezTree('pine', r),
  spreader: (r) => ezTree('spreader', r),
  palm,
  dead,
  bush: (r) => bush(r, false),
  flowerBush: (r) => bush(r, true),
  boulder: (r) => [rock(r, { angular: false, moss: false, base: col('#8a857c'), detailLevel: 2 })],
  shard: (r) => [rock(r, { angular: true, moss: false, base: col('#7a7672'), detailLevel: 2 })],
  desertBoulder: (r) => [rock(r, { angular: false, moss: false, base: col('#b0a08a'), detailLevel: 2 })],
  cliffBush: (r) => bush(r, false, true),
  desertShard: (r) => [rock(r, { angular: true, moss: false, base: col('#a29482'), detailLevel: 2 })],
  moonRock: (r) => [facetedRock(r, { axes: V(0.8 + r() * 0.4, 0.6 + r() * 0.7, 0.7 + r() * 0.4), cleaves: 12, chips: 16, base: col('#6a6a6f') })],
  giant: (r) => ezTree('giant', r, buttressRoots),
  savanna: (r) => ezTree('savanna', r),
  tall: (r) => ezTree('tall', r),
  twig: (r) => ezTree('twig', r),
  stonePine: (r) => ezTree('stonePine', r),
};

/*
 * The new world's colours (user), put on the same plants as they're drawn: green leaves turn dark green or
 * pale green and brown bark mustard or olive (each plant its own pick), rocks shades of white;
 * flowers stay. (Linear colour, so the reference shades are linear too.)
 */
const RECOLOR_GLSL = {
  plant: /* glsl */ `
  {
    vec3 c = diffuseColor.rgb;
    float mx = max( c.r, max( c.g, c.b ) ), mn = min( c.r, min( c.g, c.b ) ), dd = mx - mn;
    float sat = dd / max( mx, 1e-4 ), hue = 0.0;
    if ( dd > 1e-4 ) { hue = mx == c.r ? mod( ( c.g - c.b ) / dd, 6.0 ) : mx == c.g ? ( c.b - c.r ) / dd + 2.0 : ( c.r - c.g ) / dd + 4.0; hue /= 6.0; }
    float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
    float green = smoothstep( 0.15, 0.2, hue ) * ( 1.0 - smoothstep( 0.45, 0.52, hue ) ) * smoothstep( 0.12, 0.25, sat );
    float brown = ( 1.0 - smoothstep( 0.13, 0.16, hue ) ) * smoothstep( 0.08, 0.18, sat ) * ( 1.0 - smoothstep( 0.2, 0.32, l ) );
    // (The new world's desert palette, from the user's picture: dark juniper, dusty sage and silver-grey
    // leaves; grey-brown bark.)
    vec3 leaf = vRcSeed < 0.34 ? vec3( 0.035, 0.07, 0.03 ) : vRcSeed < 0.67 ? vec3( 0.2, 0.24, 0.14 ) : vec3( 0.28, 0.27, 0.29 );
    vec3 bark = fract( vRcSeed * 7.0 ) < 0.5 ? vec3( 0.16, 0.11, 0.075 ) : vec3( 0.07, 0.055, 0.045 );
    c = mix( c, leaf * clamp( l / 0.18, 0.35, 1.7 ), green );
    c = mix( c, bark * clamp( l / 0.08, 0.4, 1.7 ), brown );
    diffuseColor.rgb = c;
  }`,
  rock: /* glsl */ `
  {
    float l = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
    diffuseColor.rgb = vec3( 0.62, 0.41, 0.26 ) * ( 0.8 + 1.0 * l ) * ( 0.88 + 0.2 * vRcSeed ); // (warm peach-tan granite)
  }`,
};
/**
 * A copy of material mat in the new world's colours (RECOLOR_GLSL: 'plant' or 'rock'), its own shader
 * changes (sway and the like) kept. For things drawn without them (the moon's plants: Planet.jsx);
 * each thing's seed comes from where it stands (its instance's, or the 3 m cell it is in).
 */
const RECOLORED = new Map();
// (Each clump's colour from where it is on its own mesh, not in the world: a moon moves, and taken
// from the world its clumps kept jumping to other colours as it went (user: shimmering).)
export function recolorMaterial(mat, mode) {
  const key = mat.uuid + mode;
  if (RECOLORED.has(key)) return RECOLORED.get(key);
  const m = mat.clone();
  const own = mat.onBeforeCompile, ownKey = mat.customProgramCacheKey.bind(mat);
  m.onBeforeCompile = (shader, renderer) => {
    own.call(m, shader, renderer);
    if (!shader.vertexShader.includes('varying float vRcSeed')) shader.vertexShader = 'varying float vRcSeed;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef USE_INSTANCING\n\tvRcSeed = fract( sin( dot( instanceMatrix[ 3 ].xyz, vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 );\n#else\n\tvRcSeed = fract( sin( dot( floor( position / 3.0 ), vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 );\n#endif');
    if (!shader.fragmentShader.includes('varying float vRcSeed')) shader.fragmentShader = 'varying float vRcSeed;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', RECOLOR_GLSL[mode] + '\n#include <emissivemap_fragment>');
  };
  m.customProgramCacheKey = () => ownKey() + '-rc-' + mode;
  RECOLORED.set(key, m);
  return m;
}
// The new world's shrubs: as its other plants, but where those take dark juniper, light mint green (user).
RECOLOR_GLSL.shrub = RECOLOR_GLSL.plant.replace('vec3( 0.035, 0.07, 0.03 )', 'vec3( 0.3, 0.62, 0.4 )')
  .replace('clamp( l / 0.18,', 'clamp( l / 0.27,'); // (the bushes made lighter in the old world, 2026-12-22: the new world's shrubs kept as they were)
const SHRUBS = new Set(['bush', 'flowerBush', 'cliffBush', 'twig']);
function softLeaves(mat, sway = false, recolor = null) {
  mat.onBeforeCompile = (shader) => {
    if (sway) addLeafSway(shader); // (leaf cards only: the trees' and bushes' leaves move in the wind)
    shader.uniforms.uLeafLift = LEAF_LIFT;
    const seed = recolor ? '\n#ifdef USE_INSTANCING\n\tvRcSeed = fract( sin( dot( instanceMatrix[ 3 ].xyz, vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 );\n#else\n\tvRcSeed = 0.5;\n#endif' : '';
    shader.vertexShader = 'attribute float foliage;\nvarying float vFoliage;\nvarying float vRcSeed;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n\tvFoliage = foliage;' + seed,
    );
    shader.fragmentShader = 'uniform float uLeafLift;\nvarying float vFoliage;\nvarying float vRcSeed;\n' + shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      (recolor ? RECOLOR_GLSL[recolor] : '') + '\n#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * vFoliage * uLeafLift;',
    );
  };
  if (sway || recolor) mat.customProgramCacheKey = () => 'planet-leaves' + (sway ? '-sway' : '') + (recolor ? '-' + recolor : '');
  return mat;
}
/** Leaf cards: a painted spray of leaves, cut out by an alpha test, lit from both sides, swaying. */
const leafMaterials = {};
const leafMaterial = (kind, recolor = null) =>
  (leafMaterials[kind + (recolor || '')] ??= softLeaves(new THREE.MeshStandardMaterial({ vertexColors: true, map: leafTexture(kind), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 }), true, recolor));

const STONE = stoneMaterial(4);
const MATERIALS = {
  default: softLeaves(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })),
  doubleSided: softLeaves(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide })), // thin leaves: palms, kelp
};
// The new world's (see RECOLOR_GLSL).
const MATERIALS_B = {
  default: softLeaves(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), false, 'plant'),
  doubleSided: softLeaves(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }), false, 'plant'),
  rock: softLeaves(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), false, 'rock'),
  shrub: softLeaves(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), false, 'shrub'),
};
const ROCK_SPECIES = new Set(['boulder', 'shard', 'desertBoulder', 'desertShard']);
const MERGED = new Map(); // (each species' variant's shape, merged once for both worlds)

/* ---------- Rendering ---------- */
const tmpQ = new THREE.Quaternion();
const tmpLean = new THREE.Quaternion();
const tmpTwist = new THREE.Quaternion();
const tmpAxis = V();
const tmpPos = V();
/** The world matrix of one placed plant or rock (relative to its body's centre). */
export function instanceMatrix(it, m) {
  tmpQ.setFromUnitVectors(Y, it.dir);
  tmpAxis.set(Math.cos(it.leanAxis), 0, Math.sin(it.leanAxis));
  tmpLean.setFromAxisAngle(tmpAxis, it.lean);
  tmpTwist.setFromAxisAngle(Y, it.twist);
  tmpQ.multiply(tmpLean).multiply(tmpTwist);
  tmpPos.copy(it.base).addScaledVector(it.dir, -it.sink);
  return m.compose(tmpPos, tmpQ, it.scale);
}

/*
 * Culling: only plants above the camera's horizon and inside its view are drawn. The planet is
 * small, so from near the ground most of it is out of sight; without this every plant on the
 * whole planet is drawn every frame. Worked out once per frame per set of items (a tree's
 * wood and leaves share it), and only redone when the camera has moved or turned.
 */
const CULL = new WeakMap(); // items -> { key, idx, count }
const cullFrustum = new THREE.Frustum();
const cullMatrix = new THREE.Matrix4();
const cullInverse = new THREE.Matrix4();
const cullCam = new THREE.Vector3();
const cullSphere = new THREE.Sphere();
const cullDir = new THREE.Vector3();
const ROCKY = /^desert/;
/**
 * The items grouped by where they stand (in the mesh's own space, so a moon's move with it), each
 * group with a sphere holding every item's test sphere: a group out of view is passed over whole,
 * not item by item. (All of a planet's plants, tested one by one each time the camera moved 2 m,
 * every kind at once: frames of 75 ms on a phone, user: lag.)
 */
const CELLS_PER_FACE = 8;
function cellsOf(items) {
  const groups = new Map(), d = new THREE.Vector3(), mid = new THREE.Vector3();
  items.forEach((it, i) => {
    d.copy(it.base).normalize();
    const ax = Math.abs(d.x), ay = Math.abs(d.y), az = Math.abs(d.z);
    const [face, u, v] = ax >= ay && ax >= az ? [d.x > 0 ? 0 : 1, d.y / ax, d.z / ax] : ay >= az ? [d.y > 0 ? 2 : 3, d.x / ay, d.z / ay] : [d.z > 0 ? 4 : 5, d.x / az, d.y / az];
    const q = (t) => Math.min(CELLS_PER_FACE - 1, Math.floor(((t + 1) / 2) * CELLS_PER_FACE));
    const key = (face * CELLS_PER_FACE + q(u)) * CELLS_PER_FACE + q(v);
    let g = groups.get(key);
    if (!g) groups.set(key, (g = []));
    g.push(i);
  });
  const centre = (it, out) => out.copy(it.base).addScaledVector(d.copy(it.dir), it.height * 0.5);
  return [...groups.values()].map((list) => {
    const c = new THREE.Vector3();
    for (const i of list) c.add(centre(items[i], mid));
    c.divideScalar(list.length);
    let r = 0;
    for (const i of list) r = Math.max(r, centre(items[i], mid).distanceTo(c) + items[i].height + 6 + 2);
    return { idx: Int32Array.from(list), sphere: new THREE.Sphere(c, r) };
  });
}
const cellSphere = new THREE.Sphere();

function visibleItems(items, mesh, camera) {
  let c = CULL.get(items);
  if (!c) CULL.set(items, (c = { key: null, idx: new Int32Array(items.length), count: 0, frame: -1 }));
  const e = camera.matrixWorld.elements, w = mesh.matrixWorld.elements;
  // Redo only when the camera (or the body) moved more than ~2 m or turned more than ~6°; the
  // view test below has a margin wide enough to cover that much movement.
  const key = [e[12], e[13], e[14], e[8], e[9], e[10], w[12], w[13], w[14]];
  if (c.key && Math.abs(key[0] - c.key[0]) + Math.abs(key[1] - c.key[1]) + Math.abs(key[2] - c.key[2]) < 2 &&
      Math.abs(key[3] - c.key[3]) + Math.abs(key[4] - c.key[4]) + Math.abs(key[5] - c.key[5]) < 0.1 &&
      Math.abs(key[6] - c.key[6]) + Math.abs(key[7] - c.key[7]) + Math.abs(key[8] - c.key[8]) < 0.3) return c;
  c.key = key;
  cullCam.copy(camera.position).applyMatrix4(cullInverse.copy(mesh.matrixWorld).invert());
  cullFrustum.setFromProjectionMatrix(cullMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld));
  let n = 0;
  const camR2 = cullCam.lengthSq();
  c.cells ??= cellsOf(items);
  for (const cell of c.cells) {
    // (Every item's sphere is inside the group's, and its margin for distance no more than the group's.)
    cellSphere.center.copy(cell.sphere.center);
    cellSphere.radius = cell.sphere.radius * 1.12 + 0.12 * cell.sphere.center.distanceTo(cullCam);
    if (!cullFrustum.intersectsSphere(cellSphere)) continue;
  for (let k = 0; k < cell.idx.length; k++) {
    const i = cell.idx[k], it = items[i];
    const reach = it.height + 6; // tall crowns and wide spreaders peek over the horizon
    // Horizon: the camera must be above the plant's ground plane, lowered by the plant's height; or,
    // for what stands higher than the camera (on a cliff or hilltop), the line between the two must
    // clear the globe at sea level.
    const up = cullCam.dot(it.dir);
    if (up < it.base.dot(it.dir) - reach) {
      const R = it.body.radius, top = it.base.dot(it.dir) + it.height;
      if (camR2 > R * R && up * top < R * R - Math.sqrt((camR2 - R * R) * Math.max(0, top * top - R * R))) continue;
    }
    // Loose stones too far off to make out.
    if (it.scree && !it.radius && ROCKY.test(it.species) && it.scale.x < 0.6 && it.base.distanceToSquared(cullCam) > (it.scale.x * 220) ** 2) continue;
    cullSphere.center.copy(it.base).addScaledVector(cullDir.copy(it.dir), it.height * 0.5);
    cullSphere.radius = reach + 2 + 0.12 * cullSphere.center.distanceTo(cullCam);
    if (!cullFrustum.intersectsSphere(cullSphere)) continue;
    c.idx[n++] = i;
  }
  }
  c.count = n;
  (c.cam ??= new THREE.Vector3()).copy(cullCam);
  return c;
}

/*
 * Far off, a plant drawn in a lighter version (user 2026-12-27: the trees cost most of a frame): its leaf
 * cards one in FAR_KEEP, each grown to cover what the others did (farCards), and its wood and body
 * simplified (farModel.js). Past FAR_FROM m (and its own height) from the camera.
 */
const FAR_FROM = LIGHT ? 18 : 28, FAR_KEEP = 2, FAR_WORTH = 1000; // (triangles: smaller plants not worth a draw of their own) // (all-far looked the same at the start, even close: 2026-12-27 test)
const FAR_CARDS = new WeakMap();
function farCards(geo) {
  if (FAR_CARDS.has(geo)) return FAR_CARDS.get(geo);
  const pos = geo.attributes.position;
  let out = null;
  if (!geo.index && pos.count % 6 === 0 && pos.count >= 6 * 8) {
    const cards = pos.count / 6, kept = Math.ceil(cards / FAR_KEEP);
    out = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(geo.attributes)) {
      const s = a.itemSize, arr = new a.array.constructor(kept * 6 * s);
      for (let c = 0, j = 0; c < cards; c += FAR_KEEP, j++) arr.set(a.array.subarray(c * 6 * s, (c + 1) * 6 * s), j * 6 * s);
      out.setAttribute(name, new THREE.BufferAttribute(arr, s, a.normalized));
    }
    // (Each card grown about its middle, corners 0 and 2 being opposite.)
    const p = out.attributes.position.array, grow = Math.sqrt(FAR_KEEP);
    for (let j = 0; j < kept; j++) {
      const o = j * 18, cx = (p[o] + p[o + 6]) / 2, cy = (p[o + 1] + p[o + 7]) / 2, cz = (p[o + 2] + p[o + 8]) / 2;
      for (let v = 0; v < 6; v++) { const q = o + v * 3; p[q] = cx + (p[q] - cx) * grow; p[q + 1] = cy + (p[q + 1] - cy) * grow; p[q + 2] = cz + (p[q + 2] - cz) * grow; }
    }
    out.computeBoundingSphere();
  }
  FAR_CARDS.set(geo, out);
  return out;
}
/** A body's far shape: its corners that share a spot joined (each triangle has its own: the simplifier needs them
 * shared), normals averaged, then simplified (farModel.js). Null if it gains little. */
const FAR_BODY = new WeakMap();
function farBody(geo) {
  if (FAR_BODY.has(geo)) return FAR_BODY.get(geo);
  let g = geo;
  if (!geo.index) {
    const pos = geo.attributes.position, n = pos.count, at = new Map(), remap = new Uint32Array(n), firsts = [];
    for (let i = 0; i < n; i++) {
      const k = Math.round(pos.getX(i) * 1e4) + ',' + Math.round(pos.getY(i) * 1e4) + ',' + Math.round(pos.getZ(i) * 1e4);
      let j = at.get(k);
      if (j === undefined) { j = firsts.length; at.set(k, j); firsts.push(i); }
      remap[i] = j;
    }
    g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(geo.attributes)) {
      const s = a.itemSize, arr = new a.array.constructor(firsts.length * s);
      firsts.forEach((i, j) => { for (let c = 0; c < s; c++) arr[j * s + c] = a.array[i * s + c]; });
      g.setAttribute(name, new THREE.BufferAttribute(arr, s, a.normalized));
    }
    const nor = geo.attributes.normal;
    if (nor) {
      const sum = new Float32Array(firsts.length * 3);
      for (let i = 0; i < n; i++) { const j = remap[i] * 3; sum[j] += nor.getX(i); sum[j + 1] += nor.getY(i); sum[j + 2] += nor.getZ(i); }
      for (let j = 0; j < sum.length; j += 3) { const l = Math.hypot(sum[j], sum[j + 1], sum[j + 2]) || 1; sum[j] /= l; sum[j + 1] /= l; sum[j + 2] /= l; }
      g.setAttribute('normal', new THREE.BufferAttribute(sum, 3));
    }
    g.setIndex(new THREE.BufferAttribute(remap, 1));
  }
  const out = farGeometry(g, 0.35, 0.04);
  if (out) out.computeBoundingSphere();
  FAR_BODY.set(geo, out);
  return out;
}

function SpeciesVariant({ geometry, material, items, cards = false }) {
  const ref = useRef(), farRef = useRef();
  const worth = (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3 >= FAR_WORTH;
  // (Its far version: leaf cards thinned at once; the rest once the simplifier is ready. None if it gains little.)
  useEffect(() => {
    let live = true;
    const set = () => { const f = cards ? farCards(geometry) : farBody(geometry); if (live && f && farRef.current) { farRef.current.geometry = f; farRef.current.userData.ready = true; if (ref.current) ref.current.userData.shown = null; } };
    if (!worth) return;
    if (cards) set(); else simplifierReady.then(set, () => {});
    return () => { live = false; };
  }, [geometry, cards]);
  const all = useMemo(() => {
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    const matrices = new Float32Array(items.length * 16);
    const colors = new Float32Array(items.length * 3);
    items.forEach((it, i) => {
      instanceMatrix(it, m).toArray(matrices, i * 16);
      c.setRGB(it.tint, it.tint, it.tint).offsetHSL(it.hue, 0, 0);
      if (it.scree && /^desert/.test(it.species)) { c.r *= 0.92; c.g *= 0.82; c.b *= 0.72; } // stained by the earth it fell from
      if (it.white) { c.setRGB(1, 1.15, 1.45).multiplyScalar(it.tint); } // (white stones (flora.js islePlants): the desert stones' sand colour taken out) // (white stones (flora.js islePlants): the desert stones' sand colour taken out)
      c.toArray(colors, i * 3);
    });
    return { matrices, colors };
  }, [items]);
  useLayoutEffect(() => {
    const mesh = ref.current;
    mesh.instanceMatrix.array.set(all.matrices);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.setColorAt(0, new THREE.Color()); // makes instanceColor
    mesh.instanceColor.array.set(all.colors);
    mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.userData.shown = null;
    const far = farRef.current;
    if (far) { far.setColorAt(0, new THREE.Color()); far.count = 0; far.visible = false; }
  }, [all]);
  useFrame(({ camera }) => {
    const mesh = ref.current;
    if (!mesh) return;
    // (On the rock planet nothing of another world can be seen (it has no openings): their plants not looked over.)
    if (WORLDS.cam.rock && !(camera.layers.mask & mesh.layers.mask) && !(mesh.layers.mask & (1 << 3))) return; // (but the marsh's: seen through its opening)
    const v = visibleItems(items, mesh, camera);
    if (mesh.userData.shown === v.key) return; // already showing this set
    mesh.userData.shown = v.key;
    const far = farRef.current, split = far?.userData.ready;
    let nn = 0, nf = 0;
    for (let k = 0; k < v.count; k++) {
      const i = v.idx[k], it = items[i];
      const reach = window.treesFar ?? (FAR_FROM + it.height); // (tests: window.treesFar = 0 draws them all far)
      const to = split && it.base.distanceToSquared(v.cam) > reach * reach ? far : mesh, at = to === far ? nf++ : nn++;
      to.instanceMatrix.array.set(all.matrices.subarray(i * 16, i * 16 + 16), at * 16);
      to.instanceColor.array.set(all.colors.subarray(i * 3, i * 3 + 3), at * 3);
    }
    // (Sent to the graphics card: only the ones shown, not the whole list.)
    for (const [m, n] of [[mesh, nn], [far, nf]]) {
      if (!m) continue;
      m.count = n;
      if (m === far) m.visible = n > 0; // (the near one left alone: the portal view hides and shows plants too)
      m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, n * 16);
      m.instanceColor.clearUpdateRanges(); m.instanceColor.addUpdateRange(0, n * 3);
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor.needsUpdate = true;
    }
  });
  return (
    <>
      <instancedMesh ref={ref} args={[geometry, material, items.length]} frustumCulled={false} />
      {worth && <instancedMesh ref={farRef} args={[geometry, material, items.length]} frustumCulled={false} />}
    </>
  );
}

/** The moons' boulder (IslandPlants.jsx draws it; the bird stands on it: rocks.js). Built once. */
let islandRock = null;
export const ISLAND_ROCK = () => (islandRock ??= rock(rng(5), { angular: false, moss: false, base: col('#8a857c'), detailLevel: 3 }));

/** The moons' rocks by shape (islandPlants.js `shape`): 0 the boulder, 1–3 the first moon's
 * clearing stones (rounded, fractured, rounded; a little moss on two). Built once each. */
const islandRocks = [];
const STONE_LOOKS = [
  { angular: false, moss: true, base: '#8d877d' },
  { angular: true, moss: false, base: '#9a9184' },
  { angular: false, moss: true, base: '#7f7a72' },
];
export function islandRockShape(shape = 0) {
  if (!shape) return ISLAND_ROCK();
  const s = STONE_LOOKS[(shape - 1) % STONE_LOOKS.length];
  return (islandRocks[shape] ??= rock(rng(70 + shape), { angular: s.angular, moss: s.moss, base: col(s.base), detailLevel: 2 }));
}

/** Pebbles (drawn only): small, plain, low-detail stones in four shapes. */
const pebbleShapes = [];
export const PEBBLE_SHAPE = (i) => (pebbleShapes[i] ??= rock(rng(90 + i), { angular: i % 2 === 1, moss: false, base: col(['#a39a8c', '#8b857b', '#b2a998', '#7d776d'][i]), detailLevel: 1 }));

/**
 * The parts of one species' variant, as Flora draws them: built once and shared (the bird stands
 * on the rocks' real shape: see rocks.js). Each variant has its own seed, counted out over every
 * species' variants in order.
 */
const PARTS = new Map();
export function speciesParts(species, v) {
  const key = species + '-' + v;
  if (!PARTS.has(key)) {
    let seed = 1000;
    for (const [sp, info] of Object.entries(SPECIES)) {
      for (let k = 0; k < info.variants; k++) {
        seed += 17;
        if (sp === species && k === v) PARTS.set(key, BUILDERS[species](rng(seed), v));
      }
    }
  }
  return PARTS.get(key);
}

/** The plants of a body (items: the planting, FLORA unless given; recolor: the new world's colours). */
export default function Flora({ body, items: all = FLORA, recolor = false }) {
  const groups = useMemo(() => {
    const out = [];
    for (const [species, info] of Object.entries(SPECIES)) {
      for (let v = 0; v < info.variants; v++) {
        const every = all.filter((it) => it.body === body && it.species === species && it.variant === v && !it.lone && !it.thinned);
        if (!every.length) continue;
        // (Those keeping their own colour (ownColor: the black stones on islands dressed as the rock planet)
        // drawn apart, never recoloured: user.)
        for (const own of recolor ? [false, true] : [false]) {
        const items = recolor ? every.filter((it) => !!it.ownColor === own) : every;
        if (!items.length) continue;
        const rc = recolor && !own;
        const parts = speciesParts(species, v);
        const mk = `${species}-${v}`;
        if (!MERGED.has(mk)) { const g = mergeGeometries(parts); g.computeBoundingSphere(); MERGED.set(mk, g); }
        const geometry = MERGED.get(mk);
        const M = rc ? MATERIALS_B : MATERIALS, tag = own ? '-own' : '';
        (parts.leaves ?? []).forEach((l, i) => out.push({ key: `${species}-${v}${tag}-leaves${i}`, geometry: l.geometry, items, cards: true, material: leafMaterial(l.texture, rc ? (SHRUBS.has(species) ? 'shrub' : 'plant') : null) }));
        out.push({ key: `${species}-${v}${tag}`, geometry, items, material: species === 'moonRock' ? STONE : rc && ROCK_SPECIES.has(species) ? MATERIALS_B.rock : rc && SHRUBS.has(species) ? MATERIALS_B.shrub : species === 'palm' || species === 'kelp' ? M.doubleSided : M.default });
        }
      }
    }
    return out;
  }, [body, all, recolor]);

  return groups.map((g) => <SpeciesVariant key={g.key} geometry={g.geometry} material={g.material} items={g.items} cards={g.cards} />);
}
