// The moon's plants: the BLDG study island's planting (BLDG src/island/vegetation.js and
// plants.js), placed by the same rules, with the same counts and at the same size relative to
// the island. Everything here is in the study's own units (the island is about 22 units long);
// the renderer scales the lot up with the island (ISLAND_SCALE), so a grove tree that stands
// about 4.5 units tall on the study stands about 25 m tall on the moon.
//
// The changes: the plants are smaller (PLANT_SIZE) and more of them, nothing grows in the pond
// (see island.js), and the shrubs keep back from its shore. The second moon is planted by the
// same rules (without the path and its steps).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { growTree, varyPreset, PRESETS } from './islandTree.js';
import { ISLAND, rng } from './island.js';

// Plant palettes (sRGB).
const SHRUB_GREENS = ['#5d7d34', '#71903c', '#4b6a30', '#8ea04c', '#64793f', '#98a866', '#557035'];
const SILVER = ['#a1ad94', '#b2baa4', '#93a08a'];
const FLOWER = ['#e0b836', '#e8c64a', '#d6a530'];
const GRASS_DRY = ['#ffffff', '#f3e9d6', '#e9dcc0', '#fff4dc'];
const GRASS_GREEN = ['#b7c48a', '#a4b47a', '#c5c98e'];

const pick = (rand, list) => new THREE.Color(list[Math.floor(rand() * list.length)]);
// Plant size, relative to the study's: the study's island is 5.5 times smaller than the moon, so
// at 1 its plants come out 5.5 times life size. 0.6 is halfway between that and life size. There
// are more of the smaller shrubs and tufts (1 / PLANT_SIZE² as many) so they cover the ground as
// densely as the study's do.
export const PLANT_SIZE = 0.6;
const K = PLANT_SIZE, MORE = 1 / (K * K);
// The trees (grove and savanna) are drawn larger than the rest of the planting.
const TREE = 1.6;
// The trees' leaves are smaller than the study's, and more of them, so the crowns keep their
// fullness (LEAF_SIZE² × count stays about the same).
const LEAF_SIZE = 0.7;
// ...and so are the shrubs, a little (their leaf cards too: see IslandPlants.jsx).
export const SHRUB = 1.25 * 1.3;

/**
 * Where every plant goes (study units, island frame, +Y up). Plain lists for the renderers:
 *   trees:   grown by islandTree.js  { kind, p, scale, rot, seed }
 *   foliage: leafy volumes           { p, r, color }  (filled with leaf cards)
 *   flowers: blossom clusters        { p, size, color }
 *   tufts:   grass tufts             { p, scale, rot, lean, color }
 *   rocks:   boulders                { p, scale }
 *   steps:   flat stones on the path  { p, scale (Vector3), yaw, shape }
 */
const PLANTS = new Map();
/** The plants of an island (the first moon's unless another is given). */
export function islandPlants(island = ISLAND) {
  if (!PLANTS.has(island)) PLANTS.set(island, growVegetation(island.T, island === ISLAND ? 7 : island.T.plants.share < 1 ? 19 : 13));
  return PLANTS.get(island);
}

function growVegetation(T, seed) {
  // Clear of the ponds by at least `margin` (study units) out from their shores.
  const dry = (x, z, margin) => { const P = T.pondNear(x, z); return !P || (P.D(x, z) - 1) * P.r > margin; };
  // How much planting: the study's counts, scaled by the island's area against the study's (a small
  // moon gets a fraction); its grove and twig bushes are counted out separately.
  const { share, grove: GROVE, twigs: TWIGS } = T.plants;
  const rand = rng(seed * 31 + 5);
  const trees = [], foliage = [], flowers = [], tufts = [], rocks = [], steps = [];
  // Grass may stand in the pond's shallows, as long as at least half of it sticks out of the water.
  const inShallows = (p, height) => dry(p.x, p.z, 0.03) || T.pondNear(p.x, p.z).waterAt(p.x, p.z) - p.y < height * 0.5;
  const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const ground = (x, z, sink = 0.08 * K) => v3(x, T.height(x, z) - sink, z);
  const plant = (kind, x, z, scale) =>
    trees.push({ kind, p: ground(x, z), scale: scale * K, rot: rand() * Math.PI * 2, seed: Math.floor(rand() * 1e9) });

  // The path keeps a clear walkway down its middle: shrubs may lean in over its edges, but nothing
  // reaches within WALK of its centre line (all the way to where it runs into the pond).
  const WALK = 0.5;
  // (A leafy volume's cards stick out past its radius r by up to about half a card: LEAF_REACH.)
  const LEAF_REACH = 0.25 * SHRUB;
  const onWalk = (x, z, r) => T.hasPath && T.smooth(3.4, 0.5, x) > 0.1 && Math.abs(z - T.pathZ(x)) - (r > 0 ? r + LEAF_REACH : 0) < WALK;

  // A shrub: a mound of leafy volumes; some carry yellow flowers.
  function shrub(x, z, s, palette) {
    const n = 7 + Math.floor(rand() * 10);
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * s;
      const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      const r = s * (0.3 + rand() * 0.3);
      if (!dry(px, pz, r) || onWalk(px, pz, r)) continue; // not out over the water, nor across the path
      foliage.push({ p: v3(px, T.height(px, pz) + r * 0.55, pz), r, color: pick(rand, palette) });
    }
    if (rand() < 0.15) {
      const y = T.height(x, z);
      for (let i = 0; i < 10; i++) {
        const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * s * 1.1;
        const fx = x + Math.cos(a) * d, fz = z + Math.sin(a) * d, fy = y + s * (0.6 + rand() * 0.5), fs = (0.22 + rand() * 0.12) * K, fc = pick(rand, FLOWER);
        if (!onWalk(fx, fz, 0)) flowers.push({ p: v3(fx, fy, fz), size: fs, color: fc });
      }
    }
  }

  // Grove trees: a close group in the planting zone, their crowns clear of the pond.
  const spots = [];
  for (let tries = 0; spots.length < GROVE && tries < 2000; tries++) {
    const p = T.randomTop(rand, 0.25);
    if (T.green(p.x, p.z) > 0.8 && dry(p.x, p.z, 2.6 * K * TREE) && T.path(p.x, p.z) < 0.3 && spots.every((q) => q.distanceTo(p) > 1.4 * K * TREE && q.distanceTo(p) < 4.5 * K * TREE)) spots.push(p);
  }
  spots.forEach((p, i) => plant('grove', p.x, p.z, (0.85 + rand() * 0.3 + (i === 0 ? 0.2 : 0)) * TREE * (T.plants.tree ?? 1)));

  // One airy tree on the dry slope.
  for (let tries = 0; tries < 400; tries++) {
    const p = T.randomTop(rand, 0.2);
    if (p.x > T.savannaX && T.green(p.x, p.z) < 0.05 && T.path(p.x, p.z) < 0.05) { plant('savanna', p.x, p.z, TREE); break; }
  }

  // Twiggy bushes on the dry grass.
  for (let n = 0, tries = 0; n < TWIGS && tries < 600; tries++) {
    const p = T.randomTop(rand, 0.08);
    if (T.green(p.x, p.z) < 0.1 && T.path(p.x, p.z) < 0.05 && dry(p.x, p.z, 0.5)) { plant('twig', p.x, p.z, 0.9 + rand() * 0.5); n++; }
  }

  // Shrubs fill the planting zone; a few strays out on the grass. A grassy margin round the pond.
  const SHRUBS = Math.round(220 * MORE * share);
  for (let n = 0, tries = 0; n < SHRUBS && tries < 8000 * MORE; tries++) {
    const p = T.randomTop(rand, 0.03);
    const g = T.green(p.x, p.z);
    if (rand() < g * g || (rand() < 0.015 && T.path(p.x, p.z) < 0.05)) {
      if (!dry(p.x, p.z, 0.9)) continue;
      shrub(p.x, p.z, (0.35 + rand() * 0.45) * K * SHRUB, rand() < 0.2 ? SILVER : SHRUB_GREENS);
      n++;
    }
  }

  // A boulder in among the shrubs.
  for (let tries = 0; tries < 300; tries++) {
    const p = T.randomTop(rand, 0.3);
    if (T.green(p.x, p.z) > 0.6 && T.path(p.x, p.z) < 0.02 && dry(p.x, p.z, 0.6) && spots.every((q) => q.distanceTo(p) > 1.5 * K)) {
      rocks.push({ p: v3(p.x, p.y + 0.25 * K, p.z), scale: 0.75 * K });
      break;
    }
  }
  // And one standing in the pond, off its middle, on the shoal there (T.pond.rock: the study's pond only).
  for (const P of T.ponds) if (P.rock) rocks.push({ p: v3(P.rock.x, P.waterAt(P.rock.x, P.rock.z) + 0.02, P.rock.z), scale: 0.34, rot: 2.6 });

  // Rustic steps: flat stones laid level down the steepest stretch of the path to the pond, one
  // rise apart, two or three side by side across the path.
  if (T.hasPath) {
    const along = (x) => [x, T.pathZ(x)];
    const hAt = (x) => T.height(...along(x));
    let end = -9; // where the path meets the pond's level bank
    for (let x = -9; x < T.pond.x; x += 0.05) if (T.pondD(...along(x)) > 1.35) end = x;
    const SPAN = 1.6;
    let best = -Infinity, from = end - SPAN;
    for (let x = -8; x + SPAN <= end; x += 0.05) {
      const rise = Math.abs(hAt(x + SPAN) - hAt(x));
      if (rise > best) { best = rise; from = x; }
    }
    const RISE = 0.075;
    const n = Math.max(4, Math.min(10, Math.round(best / RISE)));
    const h0 = hAt(from), h1 = hAt(from + SPAN);
    let x = from;
    for (let i = 0; i <= n; i++) {
      const goal = h0 + ((h1 - h0) * i) / n;
      while (x < from + SPAN && Math.abs(hAt(x) - h0) < Math.abs(goal - h0)) x += 0.01; // equal rises, not equal runs
      const [cx, cz] = along(x);
      const yaw = Math.atan2(T.pathZ(x + 0.05) - T.pathZ(x - 0.05), 0.1);
      const across = [-Math.sin(yaw), Math.cos(yaw)]; // plan direction across the path (x, z)
      const count = 2 + (rand() < 0.35 ? 1 : 0);
      for (let k = 0; k < count; k++) {
        const off = (k - (count - 1) / 2) * 0.34 + (rand() - 0.5) * 0.05;
        const sx = cx + across[0] * off + (rand() - 0.5) * 0.03, sz = cz + across[1] * off + (rand() - 0.5) * 0.03;
        steps.push({
          p: v3(sx, T.height(sx, sz) - 0.005, sz),
          scale: v3(0.13 + rand() * 0.04, 0.045 + rand() * 0.012, 0.17 + rand() * 0.05),
          yaw: -yaw + (rand() - 0.5) * 0.35,
          shape: Math.floor(rand() * 4),
        });
      }
    }
  }
  // The boulder stands in the open, as the planet's do: no shrubs growing over it.
  const clear = (q, pad) => rocks.every((b) => Math.hypot(q.x - b.p.x, q.z - b.p.z) > b.scale * 1.25 + pad);
  for (const list of [foliage, flowers]) {
    const kept = list.filter((f) => clear(f.p, f.r ?? f.size));
    list.length = 0;
    list.push(...kept);
  }

  // Grass tufts everywhere but the path and the pond; dry straw on the open ground, greener in the
  // planting, and a grassy margin round the pond.
  const TUFTS = Math.round(9000 * MORE * share);
  for (let tries = 0; tufts.length < TUFTS && tries < 40000 * MORE; tries++) {
    const p = T.randomTop(rand, 0.005);
    if (rand() < T.path(p.x, p.z) * 1.3) continue;
    if (T.path(p.x, p.z) > 0.05 && !dry(p.x, p.z, 1.0)) continue; // where the path meets the pond, none at all
    if (!clear(p, -0.2)) continue; // grass right up to the boulder
    if (steps.some((s) => Math.hypot(p.x - s.p.x, p.z - s.p.z) < s.scale.z * 1.1)) continue; // not through the steps
    const g = T.green(p.x, p.z);
    if (g > 0.5 && rand() < 0.6 && dry(p.x, p.z, 1.0)) continue; // shrubs take over the planting zone
    const scale = ((g > 0.5 ? 0.25 : 0.45) + rand() * (g > 0.5 ? 0.25 : 0.4) + 0.15 * T.smooth(4, 11, p.x)) * K;
    if (!inShallows(p, scale)) continue;
    tufts.push({
      p,
      scale,
      rot: rand() * Math.PI * 2,
      lean: T.normal(p.x, p.z),
      color: pick(rand, g > 0.5 ? GRASS_GREEN : GRASS_DRY),
    });
  }

  // And a band of green tufts along each pond's edge, in and out of the water, so the bank runs
  // into the pond instead of stopping at a line where the grass's base shows. (As many as the
  // study's pond has for its size.)
  const shoreR = T.ponds.reduce((sum, P) => sum + P.r, 0);
  for (let tries = 0, n = 0; n < Math.round((700 * MORE * shoreR) / 1.7) && tries < 20000 * MORE; tries++) {
    const pond = T.ponds.length > 1 ? T.ponds[Math.floor(rand() * T.ponds.length)] : T.pond;
    const a = rand() * Math.PI * 2;
    const f = 0.88 + rand() * 0.22; // from a little inside the shore to a little beyond it
    const [sx, sz] = [Math.cos(a), Math.sin(a)];
    // (Walk out from the pond's middle along this direction to the shore, then take fraction f.)
    let lo = 0, hi = 4 * pond.r;
    for (let k = 0; k < 20; k++) { const m = (lo + hi) / 2; if (pond.D(pond.x + sx * m, pond.z + sz * m) < 1) lo = m; else hi = m; }
    const x = pond.x + sx * lo * f, z = pond.z + sz * lo * f;
    const p = v3(x, T.height(x, z), z);
    if (!clear(p, -0.2)) continue;
    if (T.path(x, z) > 0.05 || steps.some((s) => Math.hypot(x - s.p.x, z - s.p.z) < s.scale.z * 1.3)) continue; // not on the path
    const scale = (0.3 + rand() * 0.3) * K;
    if (!inShallows(p, scale)) continue;
    tufts.push({ p, scale, rot: rand() * Math.PI * 2, lean: T.normal(x, z), color: pick(rand, GRASS_GREEN) });
    n++;
  }

  return { trees, foliage, flowers, tufts, rocks, steps };
}

/* ---------- Builders (BLDG plants.js) ---------- */
const Y = new THREE.Vector3(0, 1, 0);

/**
 * Grow every tree and bush, placed on the island. Returns merged geometries:
 *   wood:   all trunks and branches
 *   leaves: { [texture]: leaf cards }  (one mesh per leaf texture)
 */
export function buildTrees(trees) {
  const wood = [], leaves = {};
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  for (const t of trees) {
    const r = rng(t.seed);
    const preset = PRESETS[t.kind];
    const o = varyPreset(preset, r);
    if (t.kind !== 'twig') {
      o.leaves.size *= LEAF_SIZE;
      o.leaves.count = Math.round(o.leaves.count / (LEAF_SIZE * LEAF_SIZE));
    }
    const g = growTree(o, r);
    m.compose(t.p, q.setFromAxisAngle(Y, t.rot), s.setScalar(t.scale));
    wood.push(g.wood.applyMatrix4(m));
    (leaves[preset.texture] ??= []).push(g.leaves.applyMatrix4(m));
  }
  const merged = {};
  for (const [k, list] of Object.entries(leaves)) merged[k] = mergeGeometries(list);
  return { wood: wood.length ? mergeGeometries(wood) : null, leaves: merged };
}

/**
 * Fill leafy volumes with leaf cards: each volume (a lumpy ball of radius r) gets cards scattered
 * through it, mostly near its surface, turned every which way. Every card is lit as if it were
 * the surface of its ball (normals point outward), so a shrub reads as a soft, dense mass of leaves.
 */
export function buildCardCloud(volumes, { cardSize = 0.34, perArea = 22, seed = 1, minCards = 6 } = {}) {
  const rand = rng(seed);
  const pos = [], nor = [], uv = [], col = [];
  const dir = new THREE.Vector3(), n = new THREE.Vector3(), c = new THREE.Color();
  const q = new THREE.Quaternion(), e = new THREE.Euler();
  const corner = new THREE.Vector3(), centre = new THREE.Vector3();
  const CORNERS = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];

  for (const v of volumes) {
    // (v.unit: metres to the study's units, for volumes given in metres: same cards per volume.)
    const count = Math.max(minCards, Math.round(perArea * 4 * Math.PI * v.r * v.r));
    for (let i = 0; i < count; i++) {
      // Direction from the centre, and depth: most cards near the skin, some inside.
      dir.set(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1);
      if (dir.lengthSq() > 1 || dir.lengthSq() < 1e-4) { i--; continue; }
      dir.normalize();
      const depth = 0.55 + 0.45 * Math.sqrt(rand());
      const up = v.up ?? Y; // (its own up, on a round world; +Y on the island)
      centre.copy(v.p).addScaledVector(dir, v.r * depth);
      centre.addScaledVector(up, -0.15 * v.r * depth * dir.dot(up)); // slightly squat
      const size = cardSize * (0.75 + rand() * 0.5) * Math.min(1, 0.6 + v.r * (v.unit ?? 1));
      q.setFromEuler(e.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI));
      // Soft-volume lighting: the ball's outward direction, tipped toward the sky.
      n.copy(dir).lerp(up, 0.25).normalize();
      // Darker deep inside and underneath; a little variation card to card.
      const k = (0.6 + 0.4 * depth + 0.15 * dir.dot(up)) * (0.9 + rand() * 0.2);
      c.copy(v.color).multiplyScalar(k);
      for (const idx of [0, 1, 2, 0, 2, 3]) {
        const [x, y] = CORNERS[idx];
        corner.set(x * size, y * size, 0).applyQuaternion(q).add(centre);
        pos.push(corner.x, corner.y, corner.z);
        nor.push(n.x, n.y, n.z);
        uv.push(x + 0.5, y + 0.5);
        col.push(c.r, c.g, c.b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}
