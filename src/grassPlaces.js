// Where the planet's grass grows (Grass.jsx draws it): the grassy regions, every tuft in them, and
// the patches they're drawn in. No React here, so scripts/bake.mjs can work it all out in advance
// (see baked.js); the game reads it from there, and works it out itself only if that's missing.
import * as THREE from 'three';
import { PLANET, SEA, rng, randomUnit, WORLD_A, WORLD_C, inPortal, C_CLEAR, onIsle, isleLook, isleMiddle } from './world.js';
import { slopeAt, forestNoise, LONE_BUSHES, worldFlora } from './flora.js';
import { zones } from './canopy.js';
import { planetColor, planetColorB, planetColorC, isleColor, MARL, marshGrassRoot } from './groundColor.js';
import { shaded } from './treeShade.js';
import { BAKED } from './baked.js';
import { clusters } from './clusters.js';

const TUFTS = 170000; // at most
const TRIES = 900000; // random spots looked at (about 7 per square metre): how thick the grass is
const CELLS = 8; // patches: the planet is cut into a CELLS³ grid of direction cells (~12 m across; each patch costs the processor, more than its grass does the graphics)

/**
 * Tufts are kept packed, STRIDE numbers each (direction x, y, z, h, scale, twist, pick, green), not
 * as objects: a sixth of the memory (phones ran out of it with the marsh's 680 000).
 */
export const STRIDE = 8;
class TuftList {
  constructor(cap = 4096) { this.a = new Float32Array(cap * STRIDE); this.length = 0; }
  push(t) {
    if ((this.length + 1) * STRIDE > this.a.length) { const b = new Float32Array(this.a.length * 2); b.set(this.a); this.a = b; }
    const a = this.a, o = this.length++ * STRIDE;
    a[o] = t.d.x; a[o + 1] = t.d.y; a[o + 2] = t.d.z; a[o + 3] = t.h; a[o + 4] = t.scale; a[o + 5] = t.twist; a[o + 6] = t.pick; a[o + 7] = t.green;
  }
}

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
  // As on the island: none on the walkways, grass between the (thinned) shrubs, sparse on arid sand.
  return beach * (1 - slope * 1.6) * (1 - 0.55 * forest) * (1 - z.path) * (1 - 0.1 * z.green) * (1 - 0.7 * z.arid);
}

/** Where the grass grows (see grassChance and grassRegion), and how tall. */
function placeTufts(lone = LONE_BUSHES) {
  const r = rng(8080);
  const out = new TuftList(TUFTS);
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
  // A patch of grass where each lone bush would have stood (flora.js), 3–5 m across and wider for a
  // bigger bush: tall in the middle, shorter toward its edge, filling in what grass isn't already there.
  const tw = new THREE.Vector3();
  for (const b of lone) {
    const R = 1.6 + 1.1 * b.scale.x;
    t1.set(0, 1, 0).cross(b.dir);
    if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0);
    t1.normalize();
    t2.crossVectors(b.dir, t1);
    const n = Math.round(Math.PI * R * R * 2.6);
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, dist = R * Math.sqrt(r());
      const d = tw.copy(b.dir).addScaledVector(t1, (Math.cos(a) * dist) / PLANET.radius).addScaledVector(t2, (Math.sin(a) * dist) / PLANET.radius).normalize().clone();
      const h = PLANET.height(d);
      if (h < SEA + 0.25 || h > 8.3 || slopeAt(PLANET, d) > 0.5) continue;
      const region = Math.max(grassRegion(d), 1 - Math.pow(dist / R, 2));
      if (r() < grassRegion(d)) continue; // (grass already grows here)
      add(d, { region, h }, 0.5, zones(d));
    }
  }
  return out;
}


/**
 * The patches: the tufts grouped by direction (a CELLS³ grid of direction cells), each patch's in
 * random order (so drawing the first n of them thins it evenly), with the ground's colour under
 * each tuft (as the terrain has it, at its texture's average shade; flat ground as far as its
 * colour goes: grass grows only where the slope is too gentle to show rock).
 *   [{ n, tufts: Float32Array (STRIDE per tuft: d, h, scale, twist, pick, green), ground: Float32Array (rgb per tuft) }]
 */
export function grassPatches(w = WORLD_A) {
  return grassPatchesSaved(w); // (the islands' own: isleGrass, drawn apart in the far side's look)
}
/** The looks a world's islands take (world.js isleLook), each that has grass ('A', 'B' or 'C'). */
export const isleGrassLooks = (w) => [...new Set(w.portals.filter((P) => !P.bare).map(isleLook))].filter((k) => k !== 'D');
/** Those saved in advance (scripts/bake.mjs) or worked out the same way: all but the islands'. */
export function grassPatchesSaved(w = WORLD_A) {
  if (w.key === 'C') return MARSH_PATCHES.list ?? patchesOf([...marshSteps(w, Infinity)].pop(), marshRoot);
  if (w !== WORLD_A && BAKED?.grassB) return decodeGrass(BAKED.grassB); // (worked out in advance: scripts/bake.mjs)
  if (w !== WORLD_A) {
    // The new world's (world.js WORLD_B): on its ground, round its lone bushes, in its colours.
    const height = PLANET.height;
    PLANET.height = w.height;
    try { return patchesOf(clusterTufts(w), shaded(planetColorB, w)); } finally { PLANET.height = height; } // (the trees' shade on it: treeShade.js)
  }
  if (BAKED?.grass) return decodeGrass(BAKED.grass);
  return patchesOf(placeTufts(), shaded(planetColor, WORLD_A));
}
/** The islands' grass (in the openings: world.js isleZ, flora.js islePlants): over their dry land, tall in the middle, short by the water. */
const MARSH = 3; // m: how deep the old world's island grass grows out under the sea
const ISLE_TUFTS = 10; // (about 20 tufts a m² on its land: thick, hiding the ground (user))
const ISLE_GRASS = new Map();
export function isleGrass(w, look) {
  const key = w.key + look;
  if (!ISLE_GRASS.has(key)) ISLE_GRASS.set(key, makeIsleGrass(w, look));
  return ISLE_GRASS.get(key);
}
function makeIsleGrass(w, look) {
  const r = rng(5150), out = new TuftList(), height = PLANET.height;
  // (Kept off the islands' rocks, which it would hide: just round each one.)
  const rocks = worldFlora(w).filter((t) => t.isle && /boulder|shard/i.test(t.species)).map((t) => [t.dir, (0.9 * Math.max(t.scale.x, t.scale.z)) / PLANET.radius]);
  const onRock = (d) => rocks.some(([rd, rr]) => rd.angleTo(d) < rr);
  PLANET.height = w.height;
  try {
    for (const P of w.portals) {
      if (P.bare || isleLook(P) !== look) continue; // (no island, or one dressed another way)
      if (look === 'A') { isleMeadow(P, w, r, onRock, out); continue; } // (as the first world's: its meadow)
      if (look === 'C') { marshIsleGrass(P, w, r, onRock, out); continue; } // (as the marsh's: its sawgrass)
      let area = 0;
      for (let j = 0; j < 64; j++) area += 0.5 * P.isleAt((j / 64) * Math.PI * 2) ** 2 * ((Math.PI * 2) / 64);
      const n = Math.round(area * ISLE_TUFTS * 1.6);
      for (let i = 0; i < n; i++) {
        const th = r() * Math.PI * 2, ri = P.isleAt(th), rho = ri * Math.sqrt(r());
        const d = P.C.clone().addScaledVector(P.a, Math.cos(th) * rho).addScaledVector(P.b, Math.sin(th) * rho).normalize();
        const h = PLANET.height(d);
        // (In the old world it runs out into the shallows, a marsh (user): thinning out with depth,
        // every tuft standing well out of the water.)
        if (onRock(d)) continue;
        const wet = 0;
        if (h < SEA + 0.35 - wet || slopeAt(PLANET, d) > 0.5) continue;
        if (r() > isleMiddle(P, d)) continue; // (sand, grass only at its very middle (user 2026-12-26): the new world's islands told apart)
        const deep = wet ? THREE.MathUtils.clamp((SEA + 0.1 - h) / wet, 0, 1) : 0; // (0 at the shore, 1 at its deepest)
        if (deep > 0 && r() < deep ** 1.5) continue; // (thinning out, little by little, as it goes deeper: user)
        // (Sizes as round the start, mostly short with a few tall, packed thick (user).)
        let scale = TALL * (0.12 + 0.88 * r() ** 2.2);
        if (h < SEA + 0.1) scale = scale * (1 - 0.8 * deep) + (SEA + 0.1 - h); // (in the water: tapering, less and less of it above the surface (user))
        out.push({ d, h, scale, twist: r() * Math.PI * 2, pick: r(), green: w === WORLD_A ? 0 : 1 }); // (the old world's: the start's straw blades, on the start's ground colour: groundColor.js isleColor)
      }
    }
  } finally { PLANET.height = height; }
  return patchesOf(out, shaded(look === 'A' ? isleColor : look === 'C' ? marshRoot : planetColorB, w));
}
/** An island's grass dressed as the marsh's (marshSteps, as thick): its land and shallows. */
function marshIsleGrass(P, w, r, onRock, out) {
  let area = 0;
  for (let j = 0; j < 64; j++) area += 0.5 * P.isleAt((j / 64) * Math.PI * 2) ** 2 * ((Math.PI * 2) / 64);
  const n = Math.round(area * (MARSH_TUFTS / (4 * Math.PI * PLANET.radius ** 2)) * 1.1);
  for (let i = 0; i < n; i++) {
    const th = r() * Math.PI * 2, rho = P.isleAt(th) * Math.sqrt(r());
    const d = P.C.clone().addScaledVector(P.a, Math.cos(th) * rho).addScaledVector(P.b, Math.sin(th) * rho).normalize();
    if (onRock(d)) continue;
    const h = PLANET.height(d), deep = SEA - h;
    if (deep > C_CLEAR) continue;
    const x = d.x * PLANET.radius, y = d.y * PLANET.radius, z = d.z * PLANET.radius;
    const stretch = lumps(x / 11 + 7, y / 11, z / 11);
    const inland = THREE.MathUtils.smoothstep(h, SEA, SEA + 0.18);
    if (r() > (0.8 + 0.2 * inland) * (0.85 + 0.15 * stretch)) continue;
    const up = THREE.MathUtils.lerp(MARSH_UP[0], MARSH_UP[1], stretch) * (0.7 + 0.6 * r());
    const scale = Math.min(2.8, Math.max(0.5, Math.max(0, deep) + up * (1 + 0.6 * inland)));
    out.push({ d, h, scale, twist: r() * Math.PI * 2, pick: r(), green: lumps(x / 6, y / 6 + 3, z / 6) > 0.5 ? 1 : 0 });
  }
}
/**
 * The old world's island grass (user): laid out from the island's top outward, the water's edge not
 * minded at all. It reaches a smooth outline ISLE_REACH past the shore (the shore's distance round
 * the top, averaged over its neighbours so its ins and outs don't show), and its tips slope down
 * steadily from about a metre over the top to just above the water at that outline, so the grass
 * looks shorter and shorter all the way out, on land and in the water alike.
 */
const ISLE_REACH = 2.5; // m past the shore
const ISLE_TALL_TOP = 1.0, ISLE_TALL_SHORE = 0.55, ISLE_TIP_EDGE = 0.15; // m: tufts' height at the top and at the shore, and their tips over the water at the outline
function isleMeadow(P, w, r, onRock, out) {
  const dirAt = (x, y) => P.C.clone().addScaledVector(P.a, x).addScaledVector(P.b, y).normalize();
  // The top: its highest ground.
  let tx = 0, ty = 0, topH = -Infinity;
  for (let x = -30; x <= 30; x += 0.5) for (let y = -30; y <= 30; y += 0.5) {
    if (Math.hypot(x, y) > 0.8 * P.isleAt(Math.atan2(y, x))) continue;
    const h = w.height(dirAt(x, y));
    if (h > topH) { topH = h; tx = x; ty = y; }
  }
  // The outline, round the top.
  const N = 64, shore = new Float32Array(N), reach = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2;
    let rr = 0;
    while (rr < 40 && w.height(dirAt(tx + Math.cos(a) * rr, ty + Math.sin(a) * rr)) > SEA) rr += 0.1;
    shore[k] = rr;
  }
  for (let k = 0; k < N; k++) { let t = 0; for (let j = -5; j <= 5; j++) t += shore[(k + j + N) % N]; reach[k] = t / 11 + ISLE_REACH; }
  const reachAt = (a) => { const x = ((a / (Math.PI * 2)) * N + N) % N, i = Math.floor(x), f = x - i; return reach[i % N] * (1 - f) + reach[(i + 1) % N] * f; };
  let area = 0;
  for (let k = 0; k < N; k++) area += 0.5 * reach[k] ** 2 * ((Math.PI * 2) / N);
  const n = Math.round(area * ISLE_TUFTS * 2);
  // Grass on only about half of it (user: fewer tufts, as thick where they are): the side one way
  // across from the top, its border wandering wildly (large and small noise, warped).
  const half = r() * Math.PI * 2, hc = Math.cos(half), hs = Math.sin(half), seed = r() * 100;
  const R0 = reach.reduce((a, v) => a + v, 0) / N;
  const grassy = (x, y) => {
    const wx = x + 3 * (lumps(x / 4 + seed, y / 4, 7) - 0.5), wy = y + 3 * (lumps(x / 4, y / 4 + seed, 13) - 0.5);
    return (wx * hc + wy * hs) / R0 + 1.1 * (lumps(wx / 3.5 + seed, wy / 3.5, 3) - 0.5) + 0.5 * (lumps(wx / 1.3, wy / 1.3 + seed, 5) - 0.5) > 0;
  };
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, R = reachAt(a), rho = R * Math.sqrt(r()), t = rho / R;
    if (!grassy(Math.cos(a) * rho, Math.sin(a) * rho)) continue;
    const d = dirAt(tx + Math.cos(a) * rho, ty + Math.sin(a) * rho);
    if (onRock(d)) continue;
    const h = w.height(d);
    if (h < SEA - 2.5) continue; // (not out over the opening's deep water)
    if (r() < t ** 3 * 0.6) continue; // (a little thinner towards the outline)
    // (Shorter steadily from the top to the (averaged) shore, then, out in the water, less and less
    // of it above the surface out to the outline.)
    const S = R - ISLE_REACH, k = 0.75 + r() * 0.5;
    let scale;
    if (rho < S) scale = THREE.MathUtils.lerp(ISLE_TALL_TOP, ISLE_TALL_SHORE, (rho / S) ** 1.2) * k;
    else scale = SEA + THREE.MathUtils.lerp(ISLE_TALL_SHORE, ISLE_TIP_EDGE, (rho - S) / ISLE_REACH) * k - h;
    scale = Math.max(scale, SEA + 0.1 - h, 0.12); // (never drowned)
    out.push({ d, h, scale, twist: r() * Math.PI * 2, pick: r(), green: 0 });
  }
}
/**
 * The new world's grass (user): only in its clusters of trees and shrubs (clusters.js), and thicker
 * than this world's (CLUSTER_TUFTS), each tuft a random spot near a random plant of a cluster, kept
 * as likely as the spot is in it; tallest in the middle of a cluster.
 */
const CLUSTER_TUFTS = 230000;
function clusterTufts(w) {
  const C = clusters(w), r = rng(8081), out = new TuftList(CLUSTER_TUFTS);
  const t1 = new THREE.Vector3(), t2 = new THREE.Vector3();
  for (let i = 0; i < CLUSTER_TUFTS * 3 && out.length < CLUSTER_TUFTS && C.plants.length; i++) {
    const p = C.plants[Math.floor(r() * C.plants.length)];
    t1.set(0, 1, 0).cross(p.dir);
    if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0);
    t1.normalize();
    t2.crossVectors(p.dir, t1);
    const a = r() * Math.PI * 2, dist = (C.radius * Math.sqrt(r())) / PLANET.radius;
    const d = p.dir.clone().addScaledVector(t1, Math.cos(a) * dist).addScaledVector(t2, Math.sin(a) * dist).normalize();
    const k = C.at(d);
    if (r() > k) continue;
    const h = PLANET.height(d);
    if (h < SEA + 0.25 || slopeAt(PLANET, d) > 0.5) continue;
    out.push({ d, h, scale: TALL * THREE.MathUtils.lerp(0.45, 1, k) * (0.75 + r() * 0.5), twist: r() * Math.PI * 2, pick: r(), green: 1 });
  }
  return out;
}
/*
 * The marsh world's grass (world.js WORLD_C, a test: user): sawgrass everywhere but the clearings, out
 * of the shallow water and over the islands alike, in long stretches taller and shorter, thinning out
 * at a clearing's edge. In the water each tuft stands on the bottom, tall enough to rise MARSH_UP out of it.
 */
const MARSH_TUFTS = 680000;
// (The colour each tuft grows from (Grass.jsx aGround): on land the ground's own there, as on the other
// planets; in the water its pale bottom's (the blade takes the water's colour where it comes out: Grass.jsx).)
const marshRoot = marshGrassRoot; // (groundColor.js)
const MARSH_UP = [0.8, 1.9]; // m over the water (or the land): shortest stretches, tallest
/** The tufts, a slice of tries at a time (a generator: each step yields the list so far). */
function* marshSteps(w, slice = 4000, share = 1) {
  const most = Math.round(MARSH_TUFTS * share); // (phones: fewer, user 2026-12-25; the same spots, thinned evenly)
  const r = rng(8082), out = new TuftList(most);
  // (None right over the dark stones littered on the far side (flora.js stonePole): they show among it.)
  const stones = worldFlora(w).filter((t) => /boulder|shard/.test(t.species)), far = stones.length ? stones[0].dir : null;
  for (let i = 0; i < most * 2 && out.length < most; i++) {
    if (i % slice === slice - 1) yield out;
    const d = randomUnit(r);
    if (far && d.dot(far) > 0.9 && stones.some((t) => t.dir.angleTo(d) * PLANET.radius < 0.6 * t.scale.x + 0.35)) continue;
    const h = w.height(d), deep = SEA - h;
    if (deep > C_CLEAR) continue; // (nor in the opening: deep)
    if (w.portals.some((P) => onIsle(P, d))) continue; // (nor on its openings' islands: dressed as the far side's (isleGrass))
    if (deep > C_CLEAR - 0.35 && r() < (deep - (C_CLEAR - 0.35)) / 0.35) continue; // (thinning at a clearing's edge)
    const x = d.x * PLANET.radius, y = d.y * PLANET.radius, z = d.z * PLANET.radius;
    const stretch = lumps(x / 11 + 7, y / 11, z / 11);
    const inland = THREE.MathUtils.smoothstep(h, SEA, SEA + 0.18); // (0 at the water's edge, 1 a little way in)
    if (r() > (0.8 + 0.2 * inland) * (0.85 + 0.15 * stretch)) continue; // (thicker where it's tall, and inland: user)
    const up = THREE.MathUtils.lerp(MARSH_UP[0], MARSH_UP[1], stretch) * (0.7 + 0.6 * r());
    const scale = Math.min(2.8, Math.max(0.5, deep + up * (1 + 0.6 * inland))); // (its top as high over the water on land as in it, growing taller inland: user)
    out.push({ d, h, scale, twist: r() * Math.PI * 2, pick: r(), green: lumps(x / 6, y / 6 + 3, z / 6) > 0.5 ? 1 : 0 });
  }
  yield out;
}
/** The marsh world's grass worked out ahead, a slice at a time (Planet.jsx MarshWorld): the patches, once done. */
export const MARSH_PATCHES = { list: null };
export function* marshGrassSteps(w, share = 1) {
  if (MARSH_PATCHES.list) return;
  let tufts = [];
  for (const t of marshSteps(w, 4000, share)) { tufts = t; yield; }
  const out = [];
  yield* patchSteps(tufts, marshRoot, out); // (the ground's own colour under each: user)
  MARSH_PATCHES.list = out;
}
function patchesOf(placed, colorFn) {
  const out = [];
  for (const _ of patchSteps(placed, colorFn, out, Infinity));
  return out;
}
/** patchesOf a slice at a time (a generator), into out: a step every `slice` tufts. */
function* patchSteps(placed, colorFn, out, slice = 15000) {
  const map = new Map(), a = placed.a;
  for (let i = 0; i < placed.length; i++) {
    if ((i + 1) % slice === 0) yield;
    const o = i * STRIDE;
    const key = `${Math.round(a[o] * CELLS)},${Math.round(a[o + 1] * CELLS)},${Math.round(a[o + 2] * CELLS)}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(i);
  }
  const shuffle = rng(17);
  const c = new THREE.Color(), d = new THREE.Vector3();
  let done = 0;
  for (const ids of map.values()) {
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(shuffle() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    const n = ids.length, tufts = new Float32Array(n * STRIDE), ground = new Float32Array(n * 3);
    ids.forEach((id, k) => {
      tufts.set(a.subarray(id * STRIDE, id * STRIDE + STRIDE), k * STRIDE);
      colorFn(c, tufts[k * STRIDE + 3], 0, d.fromArray(tufts, k * STRIDE)).multiplyScalar(0.92).toArray(ground, k * 3);
    });
    out.push({ n, tufts, ground });
    if ((done += n) >= slice / 3) { done = 0; yield; }
  }
}

/*
 * Saved compactly (scripts/bake.mjs). For each patch, its number of tufts and a reference direction;
 * for each tuft, where it stands as two offsets on a flat frame laid on the planet at the patch's
 * reference (to about half a millimetre), its height to the millimetre, its size to 1/90 m, its turn
 * to 1/256 of a full turn, which of the grass colours it has, and the ground's colour under it to 1/255.
 */
const DRY_N = 4, GREEN_N = 3; // (the colour lists in Grass.jsx: GRASS_DRY, GRASS_GREEN)
const SPAN = 0.15; // the offsets' range (radians either way; a patch is well within it)
function frame(ref) {
  const t1 = new THREE.Vector3(0, 1, 0).cross(ref);
  if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0);
  t1.normalize();
  return [t1, new THREE.Vector3().crossVectors(ref, t1)];
}
export function encodeGrass(patches) {
  const n = patches.reduce((a, p) => a + p.n, 0);
  const sizes = Uint32Array.from(patches, (p) => p.n);
  const refs = new Float32Array(patches.length * 3);
  const ab = new Int16Array(n * 2), h = new Int16Array(n), scale = new Uint8Array(n), twist = new Uint8Array(n), look = new Uint8Array(n), ground = new Uint8Array(n * 3);
  const v = new THREE.Vector3(), ref = new THREE.Vector3(), d = new THREE.Vector3();
  let i = 0;
  patches.forEach((p, pi) => {
    v.set(0, 0, 0);
    for (let k = 0; k < p.n; k++) v.add(d.fromArray(p.tufts, k * STRIDE));
    v.normalize().toArray(refs, pi * 3);
    ref.fromArray(refs, pi * 3); // (as the file has it: float32)
    const [t1, t2] = frame(ref);
    for (let k = 0; k < p.n; k++) {
      const o = k * STRIDE, t = { d: d.fromArray(p.tufts, o), h: p.tufts[o + 3], scale: p.tufts[o + 4], twist: p.tufts[o + 5], pick: p.tufts[o + 6], green: p.tufts[o + 7] };
      const s = t.d.dot(ref);
      const oa = t.d.dot(t1) / s, ob = t.d.dot(t2) / s;
      if (Math.abs(oa) > SPAN || Math.abs(ob) > SPAN) throw new Error('a tuft too far from its patch');
      ab[i * 2] = Math.round((oa / SPAN) * 32767); ab[i * 2 + 1] = Math.round((ob / SPAN) * 32767);
      h[i] = Math.round(t.h * 1000);
      if (t.scale * 90 > 255) throw new Error('a tuft too big to save');
      scale[i] = Math.round(t.scale * 90);
      twist[i] = Math.round((t.twist / (Math.PI * 2)) * 256) & 255;
      look[i] = t.green > 0.4 ? DRY_N + Math.floor(t.pick * GREEN_N) : Math.floor(t.pick * DRY_N);
      for (let j = 0; j < 3; j++) ground[i * 3 + j] = Math.round(THREE.MathUtils.clamp(p.ground[k * 3 + j], 0, 1) * 255);
      i++;
    }
  });
  return [sizes, refs, ab, h, scale, twist, look, ground];
}
function decodeGrass(parts) {
  const [sizes, refs, ab, h, scale, twist, look, ground] = parts;
  let i = 0;
  return Array.from(sizes, (size, pi) => {
    const ref = new THREE.Vector3().fromArray(refs, pi * 3);
    const [t1, t2] = frame(ref);
    const tufts = new Float32Array(size * STRIDE), g = new Float32Array(size * 3), d = new THREE.Vector3();
    for (let k = 0; k < size; k++, i++) {
      const green = look[i] >= DRY_N, o = k * STRIDE;
      d.copy(ref).addScaledVector(t1, (ab[i * 2] / 32767) * SPAN).addScaledVector(t2, (ab[i * 2 + 1] / 32767) * SPAN).normalize().toArray(tufts, o);
      tufts[o + 3] = h[i] / 1000;
      tufts[o + 4] = scale[i] / 90;
      tufts[o + 5] = (twist[i] / 256) * Math.PI * 2;
      tufts[o + 6] = green ? (look[i] - DRY_N + 0.5) / GREEN_N : (look[i] + 0.5) / DRY_N;
      tufts[o + 7] = green ? 1 : 0;
      for (let j = 0; j < 3; j++) g[k * 3 + j] = ground[i * 3 + j] / 255;
    }
    return { n: size, tufts, ground: g };
  });
}
