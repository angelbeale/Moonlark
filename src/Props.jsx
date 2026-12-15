// Procedurally modelled trees, bushes and rocks. Each species has several shape variants. Forest
// trees are grown branch by branch (ezTree.js) with leaf cards; the rest are built once from noise-displaced primitives with baked vertex colours (bark detail, foliage
// shading, rock crevices and moss), then drawn as instanced meshes.
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeVertices, mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from './world.js';
import { FLORA, SPECIES, CRAG_LAYOUTS } from './flora.js';
import { LEAF_LIFT } from './glow.js';
import { growTree, varyPreset, TREE_PRESETS, leafTexture } from './ezTree.js';
import { facetedRock, stoneMaterial } from './stone.js';
import { leafCloud } from './cards.js';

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

function bush(r, flowers = false) {
  const noise = makeNoise(r);
  const light = col(flowers ? '#5d9a45' : '#6a9a3e').offsetHSL((r() - 0.5) * 0.08, 0, 0);
  const dark = col('#1f3a18');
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
  if (flowers || r() < 0.35) {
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

/**
 * A crag: stone columns stacked from blocky prism segments (5–7 sided, flat chamfered tops, each a
 * touch narrower, shifted and turned from the one below), broken blocks fallen round the foot.
 * Cool blue-grey stone, lighter on top, darker low down and underneath, moss on some of the tops.
 */
function prismBlock(r, w, d, h, tilt) {
  const n = 5 + Math.floor(r() * 3);
  const a0 = r() * Math.PI * 2;
  const ring = [];
  for (let i = 0; i < n; i++) {
    const a = a0 + ((i + (r() - 0.5) * 0.5) / n) * Math.PI * 2;
    const k = 0.85 + r() * 0.2;
    ring.push([Math.cos(a) * w * k, Math.sin(a) * d * k]);
  }
  const tx = (r() - 0.5) * tilt, tz = (r() - 0.5) * tilt; // the top is cut at a slight slant
  const bev = Math.min(0.18, h * 0.12) * (0.6 + r() * 0.6);
  const inset = 0.8 + r() * 0.1;
  const top = (x, z) => h + tx * x + tz * z;
  const P = [];
  const tri = (p, q, t) => P.push(...p, ...q, ...t);
  for (let i = 0; i < n; i++) {
    const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % n];
    const b0 = [x0, 0, z0], b1 = [x1, 0, z1];
    const m0 = [x0, top(x0, z0) - bev, z0], m1 = [x1, top(x1, z1) - bev, z1];
    const c0 = [x0 * inset, top(x0, z0), z0 * inset], c1 = [x1 * inset, top(x1, z1), z1 * inset];
    tri(b0, m1, b1); tri(b0, m0, m1); // side
    tri(m0, c1, m1); tri(m0, c0, c1); // chamfer
    tri([0, top(0, 0), 0], c1, c0); // top
    tri([0, 0, 0], b0, b1); // bottom
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.computeVertexNormals(); // non-indexed: flat facets
  return g;
}

function crag(r, v) {
  const { cols, fallen } = CRAG_LAYOUTS[v];
  const parts = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const place = (g, x, y, z, yaw, tilt) => {
    e.set((r() - 0.5) * tilt, yaw, (r() - 0.5) * tilt);
    g.applyMatrix4(m.compose(V(x, y, z), q.setFromEuler(e), V(1, 1, 1)));
    parts.push(g);
  };
  for (const c of cols) {
    const segs = Math.max(1, Math.round(c.h / (1.3 + r() * 1.3)));
    let y = -0.8; // the first block starts below ground
    const segH = (c.h + 0.8) / segs;
    let x = c.x, z = c.z, yaw = r() * Math.PI * 2;
    for (let s = 0; s < segs; s++) {
      const sh = segH * (0.85 + r() * 0.3);
      const k = 1 - 0.15 * (s / segs) - (s === segs - 1 && r() < 0.5 ? 0.12 : 0);
      place(prismBlock(r, c.w * k, c.d * k, sh, 0.35), x, y, z, yaw, 0.06);
      y += sh * 0.98;
      x += (r() - 0.5) * 0.16;
      z += (r() - 0.5) * 0.16;
      yaw += (r() - 0.5) * 0.5;
    }
  }
  for (const f of fallen) {
    const h = f.s * (0.7 + r() * 0.6);
    place(prismBlock(r, f.s * (0.7 + r() * 0.4), f.s * (0.7 + r() * 0.4), h, 0.5), f.x, -0.25 * h, f.z, r() * Math.PI * 2, 0.8);
  }
  const stone = col('#a2a9b3'), dark = col('#5a6270'), light = col('#c9ced4');
  const moss = col('#66803c'), mossDry = col('#8a9550');
  const c = new THREE.Color();
  const out = [];
  for (const g of parts) {
    const pos = g.attributes.position, nor = g.attributes.normal;
    const colr = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i += 3) {
      const ny = nor.getY(i);
      const tone = (r() - 0.5) * 0.08;
      const mossy = THREE.MathUtils.smoothstep(ny, 0.7, 0.95) * (r() < 0.4 ? 0.5 + r() * 0.4 : 0);
      const mossCol = r() < 0.5 ? moss : mossDry;
      for (let j = i; j < i + 3; j++) {
        const y = pos.getY(j);
        c.copy(stone).offsetHSL(0, 0, tone);
        c.lerp(light, 0.45 * THREE.MathUtils.smoothstep(ny, 0.3, 0.9));
        c.lerp(dark, 0.3 * (1 - THREE.MathUtils.smoothstep(y, -0.3, 2)) + 0.3 * Math.max(0, -ny));
        c.lerp(mossCol, mossy);
        c.toArray(colr, j * 3);
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(colr, 3));
    g.setAttribute('foliage', new THREE.BufferAttribute(new Float32Array(pos.count), 1));
    out.push(g);
  }
  return out;
}

const BUILDERS = {
  crag,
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
  desertShard: (r) => [rock(r, { angular: true, moss: false, base: col('#a29482'), detailLevel: 2 })],
  moonRock: (r) => [facetedRock(r, { axes: V(0.8 + r() * 0.4, 0.6 + r() * 0.7, 0.7 + r() * 0.4), cleaves: 12, chips: 16, base: col('#6a6a6f') })],
  giant: (r) => ezTree('giant', r, buttressRoots),
  savanna: (r) => ezTree('savanna', r),
  tall: (r) => ezTree('tall', r),
  twig: (r) => ezTree('twig', r),
};

function softLeaves(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uLeafLift = LEAF_LIFT;
    shader.vertexShader = 'attribute float foliage;\nvarying float vFoliage;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n\tvFoliage = foliage;',
    );
    shader.fragmentShader = 'uniform float uLeafLift;\nvarying float vFoliage;\n' + shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * vFoliage * uLeafLift;',
    );
  };
  return mat;
}
/** Leaf cards: a painted spray of leaves, cut out by an alpha test, lit from both sides. */
const leafMaterials = {};
const leafMaterial = (kind) =>
  (leafMaterials[kind] ??= softLeaves(new THREE.MeshStandardMaterial({ vertexColors: true, map: leafTexture(kind), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 })));

const STONE = stoneMaterial(4);
// Crags: clean flat facets, no grain; by day a faint cool fill keeps the shaded faces blue-grey, not black.
const CRAG_STONE = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true });
CRAG_STONE.onBeforeCompile = (shader) => {
  shader.uniforms.uLeafLift = LEAF_LIFT; // daylight only (0 at night)
  shader.fragmentShader = 'uniform float uLeafLift;\n' + shader.fragmentShader.replace(
    '#include <emissivemap_fragment>',
    '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * vec3( 0.5, 0.58, 0.8 ) * uLeafLift;',
  );
};
const MATERIALS = {
  default: softLeaves(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })),
  doubleSided: softLeaves(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide })), // thin leaves: palms, kelp
};

/* ---------- Rendering ---------- */
const tmpQ = new THREE.Quaternion();
const tmpLean = new THREE.Quaternion();
const tmpTwist = new THREE.Quaternion();
const tmpAxis = V();
const tmpPos = V();
/** The world matrix of one placed plant or rock (relative to its body's centre). */
function instanceMatrix(it, m) {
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
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const reach = it.height + 6; // tall crowns and wide spreaders peek over the horizon
    // Horizon: the camera must be above the plant's ground plane, lowered by the plant's height.
    if (cullCam.dot(it.dir) < it.base.dot(it.dir) - reach) continue;
    cullSphere.center.copy(it.base).addScaledVector(cullDir.copy(it.dir), it.height * 0.5);
    cullSphere.radius = reach + 2 + 0.12 * cullSphere.center.distanceTo(cullCam);
    if (!cullFrustum.intersectsSphere(cullSphere)) continue;
    c.idx[n++] = i;
  }
  c.count = n;
  return c;
}

function SpeciesVariant({ geometry, material, items }) {
  const ref = useRef();
  const all = useMemo(() => {
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    const matrices = new Float32Array(items.length * 16);
    const colors = new Float32Array(items.length * 3);
    items.forEach((it, i) => {
      instanceMatrix(it, m).toArray(matrices, i * 16);
      c.setRGB(it.tint, it.tint, it.tint).offsetHSL(it.hue, 0, 0).toArray(colors, i * 3);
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
  }, [all]);
  useFrame(({ camera }) => {
    const mesh = ref.current;
    if (!mesh) return;
    const v = visibleItems(items, mesh, camera);
    if (mesh.userData.shown === v.key) return; // already showing this set
    mesh.userData.shown = v.key;
    const M = mesh.instanceMatrix.array, C = mesh.instanceColor.array;
    for (let k = 0; k < v.count; k++) {
      const i = v.idx[k];
      M.set(all.matrices.subarray(i * 16, i * 16 + 16), k * 16);
      C.set(all.colors.subarray(i * 3, i * 3 + 3), k * 3);
    }
    mesh.count = v.count;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[geometry, material, items.length]} frustumCulled={false} />;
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
        const parts = BUILDERS[species](rng(seed), v);
        const geometry = mergeGeometries(parts);
        geometry.computeBoundingSphere();
        (parts.leaves ?? []).forEach((l, i) => out.push({ key: `${species}-${v}-leaves${i}`, geometry: l.geometry, items, material: leafMaterial(l.texture) }));
        out.push({ key: `${species}-${v}`, geometry, items, material: species === 'moonRock' ? STONE : species === 'crag' ? CRAG_STONE : species === 'palm' || species === 'kelp' ? MATERIALS.doubleSided : MATERIALS.default });
      }
    }
    return out;
  }, [body]);

  return groups.map((g) => <SpeciesVariant key={g.key} geometry={g.geometry} material={g.material} items={g.items} />);
}
