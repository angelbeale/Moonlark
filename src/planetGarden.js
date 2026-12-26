// The garden on the planet: a planting in the moon's style (islandPlants.js) near the bird's start,
// round a spot the user chose (places.js), over a zone the size and shape of the moon's planting.
// Built from the moon's pieces (shrubs as mounds of leafy volumes filled with leaf cards, yellow
// blossom, twiggy bushes) but with more kinds of plant, set out in drifts of a kind, in a wider
// range of sizes: the moon's own shrubs, silver ones, broad-leaved ones, bronze, blue-green, low
// spreading mats and narrow upright columns; blossom in several colours. No grass, no trees of its
// own: the planet's trees stay, and its bushes in the zone give way (see flora.js).
//
// Kept clear: a walkway along the hunter's way from its start to the bird's (as the moon's path
// keeps its walkway), and the open ground round the bird's start.
import * as THREE from 'three';
import { PLANET, SEA, startDirection } from './world.js';
import { rng, ISLAND_SCALE } from './island.js';
import { PLANT_SIZE, SHRUB } from './islandPlants.js';
import { FLORA, worldFlora } from './flora.js';
import { WORLD_A, isleLook, isleMiddle } from './world.js';
import { GARDEN_WAY_FROM, GARDEN_REMOVED, gardenGreen, gardenDir, gardenXZ } from './places.js';

const pick = (rand, list) => new THREE.Color(list[Math.floor(rand() * list.length)]);

// Blossom colours.
const BLOOMS = {
  yellow: ['#e0b836', '#e8c64a', '#d6a530'],
  white: ['#f2efe6', '#e9e6dc'],
  pink: ['#e7a0b4', '#dd8aa3'],
  lavender: ['#a99ad8', '#9686c9'],
  coral: ['#e88a5c', '#de7650'],
};

/*
 * The kinds of plant: their share of the planting, leaf texture, colours, size range (as a
 * fraction of the moon's shrub size), shape, and blossom (chance a plant carries it, and colours).
 */
const KINDS = [
  { name: 'moon', share: 0.24, tex: 'small', colors: ['#5d7d34', '#71903c', '#4b6a30', '#8ea04c', '#64793f', '#98a866', '#557035'], size: [0.5, 1.3], shape: 'mound', bloom: 0.15, blooms: ['yellow'] },
  { name: 'silver', share: 0.12, tex: 'small', colors: ['#a1ad94', '#b2baa4', '#93a08a'], size: [0.4, 1.0], shape: 'mound', bloom: 0.1, blooms: ['lavender', 'white'] },
  { name: 'broad', share: 0.16, tex: 'broad', colors: ['#3f5f2c', '#4e6e34', '#35532a', '#5a7a3a'], size: [0.7, 1.6], shape: 'mound', bloom: 0.25, blooms: ['white', 'pink'] },
  { name: 'bronze', share: 0.1, tex: 'small', colors: ['#8a5f3c', '#9c6c45', '#7b5236', '#a07a4a'], size: [0.4, 1.1], shape: 'mound', bloom: 0, blooms: [] },
  { name: 'blue', share: 0.1, tex: 'small', colors: ['#5e7f73', '#6a8a80', '#57756d'], size: [0.5, 1.2], shape: 'mound', bloom: 0.15, blooms: ['lavender'] },
  { name: 'mat', share: 0.18, tex: 'small', colors: ['#9aa84a', '#86993f', '#a8b45c', '#7d8f3a'], size: [0.6, 1.5], shape: 'mat', bloom: 0.4, blooms: ['yellow', 'pink', 'coral', 'white'] },
  { name: 'column', share: 0.1, tex: 'small', colors: ['#3f5a2e', '#475f33', '#3a5530'], size: [0.6, 1.2], shape: 'column', bloom: 0, blooms: [] },
];

// (User 2026-12-22: the leaves were too dark. Lighter, and the greens drawn toward the green of the
// ground (each keeping some of its own, for variety); the bronze ones stay red, lighter; the silver as
// they were. Same number of colours each, so every plant stays where it was.)
const GROUND_TONE = new THREE.Color('#8a9550');
for (const k of KINDS) {
  if (k.name === 'silver') continue;
  k.colors = k.colors.map((h) => {
    const c = new THREE.Color(h);
    if (k.name === 'bronze') return '#' + c.offsetHSL(0, 0, 0.1).getHexString();
    return '#' + c.lerp(GROUND_TONE, 0.45).offsetHSL(0, 0, 0.06).getHexString();
  });
}

const S = ISLAND_SCALE; // metres per study unit
const K = PLANT_SIZE, MORE = 1 / (K * K);
// How much is planted, as a fraction of the moon's plant count (for a zone a quarter bigger).
// The user asked for it cut by a fifth twice, then halved: about 1,340 leafy volumes, from 4,200 at first. (With
// the soft-edged clearings more plants find room, so fewer are set out than that alone would suggest.)
const AMOUNT = 0.2375;
// The open ground round the bird's start and the hunter's walkway have soft edges: a small core kept
// quite clear, then the planting thinning out toward it over a wider band, so neither shows as a
// hard ring or wall of shrubs. (Study units, from the bird's start and from the hunter's line.)
const CLEAR_CORE = 0.7, CLEAR_SOFT = 2.6;
const WALK_CORE = 0.35, WALK_SOFT = 1.3;

/** Distance (study units) from a point to the hunter's way: the great circle from its start to the bird's. */
function wayDistance(dir, a, b, n, len) {
  const side = Math.abs(Math.asin(THREE.MathUtils.clamp(dir.dot(n), -1, 1)));
  const p = dir.clone().addScaledVector(n, -dir.dot(n)).normalize();
  const along = Math.atan2(new THREE.Vector3().crossVectors(a, p).dot(n), a.dot(p));
  const off = along < 0 ? -along : along > len ? along - len : 0; // (past either end)
  return (Math.hypot(side, off) * PLANET.radius) / S;
}

/**
 * Everything in the garden, in metres on the planet:
 *   foliage: leafy volumes { p, r, color, up, unit, tex }
 *   flowers: blossom       { p, size, color, up }
 *   twigs:   twiggy bushes { p, up, scale, rot, seed }
 */
let GARDEN = null;
export const gardenPlants = () => (GARDEN ??= grow());

function grow() {
  const rand = rng(4211);
  const foliage = [], flowers = [], twigs = [];
  const start = startDirection(FLORA); // (the bird's start: the planet's plant list, as Player has it)
  const a = GARDEN_WAY_FROM, n = new THREE.Vector3().crossVectors(a, start).normalize(), len = a.angleTo(start);
  const [sx, sz] = gardenXZ(start);
  // The planet's rocks near by: plants keep off them, as the moon's do off its boulder.
  const rocks = FLORA.filter((t) => t.body === PLANET && !t.scree && /oulder|hard|ock/.test(t.species) && t.dir.angleTo(start) < 1)
    .map((t) => { const [x, z] = gardenXZ(t.dir); return { x, z, r: Math.max(t.radius, 0.6 * t.scale.x) / S }; })
    .filter((b) => Math.hypot(b.x / 9, b.z / 6) < 1.5);

  const d = new THREE.Vector3();
  const surface = (x, z) => { gardenDir(x, z, d); return [d.clone(), PLANET.radius + PLANET.height(d)]; };
  const dryLand = (x, z) => { gardenDir(x, z, d); return PLANET.height(d) > SEA + 0.4; };
  // Whether a leafy volume (radius r) or a blossom (r 0) may go here: out of the cores (a volume may
  // lean in a little), and off the rocks.
  const open = (x, z, r) => {
    if (Math.hypot(x - sx, z - sz) < CLEAR_CORE + r * 0.5) return false;
    if (wayDistance(gardenDir(x, z, d), a, start, n, len) < WALK_CORE + r * 0.5) return false;
    return rocks.every((b) => Math.hypot(x - b.x, z - b.z) > b.r * 1.25 + r);
  };
  // How freely plants grow here (0 … 1): thinning out toward the cores, over the soft bands.
  const openness = (x, z) => Math.min(
    THREE.MathUtils.smoothstep(Math.hypot(x - sx, z - sz), CLEAR_CORE, CLEAR_SOFT),
    THREE.MathUtils.smoothstep(wayDistance(gardenDir(x, z, d), a, start, n, len), WALK_CORE, WALK_SOFT),
  );
  // A leafy volume of radius r (study units) at (x, z), its middle `lift` (study units) above the ground.
  const volume = (x, z, r, lift, color, tex, kind) => {
    if (!dryLand(x, z) || !open(x, z, r)) return false;
    const [up, g] = surface(x, z);
    foliage.push({ p: up.clone().multiplyScalar(g + lift * S), r: r * S, color, up, unit: 1 / S, tex, kind, from: here });
    return true;
  };

  // One plant of a kind, of size s (study units: the spread of a moon shrub).
  let here = null; // (the plant being set out: its spot, for taking it out by hand below)
  function plant(kind, x, z, s) {
    here = gardenDir(x, z);
    const color = () => pick(rand, kind.colors);
    let top = s; // (how high its blossom sits)
    if (kind.shape === 'mound') {
      // The moon's shrub: a mound of leafy volumes.
      const count = 7 + Math.floor(rand() * 10);
      for (let i = 0; i < count; i++) {
        const ang = rand() * Math.PI * 2, dd = Math.sqrt(rand()) * s;
        const r = s * (0.3 + rand() * 0.3);
        volume(x + Math.cos(ang) * dd, z + Math.sin(ang) * dd, r, r * 0.55, color(), kind.tex, kind.name);
      }
    } else if (kind.shape === 'mat') {
      // A low spreading mat: many small volumes, wide and close to the ground.
      const count = 10 + Math.floor(rand() * 10);
      for (let i = 0; i < count; i++) {
        const ang = rand() * Math.PI * 2, dd = Math.sqrt(rand()) * s * 1.6;
        const r = s * (0.12 + rand() * 0.1);
        volume(x + Math.cos(ang) * dd, z + Math.sin(ang) * dd, r, r * 0.3, color(), kind.tex, kind.name);
      }
      top = s * 0.35;
    } else {
      // A narrow upright column: volumes stacked up a slim spire, narrowing toward the top.
      const height = s * (2.4 + rand() * 1.2), count = 4 + Math.floor(rand() * 3);
      for (let i = 0; i < count; i++) {
        const f = i / (count - 1);
        const r = s * (0.38 - 0.22 * f) * (0.9 + rand() * 0.2);
        volume(x + (rand() - 0.5) * s * 0.12, z + (rand() - 0.5) * s * 0.12, r, r * 0.6 + f * (height - r * 1.2), color(), kind.tex, kind.name);
      }
    }
    if (kind.bloom && rand() < kind.bloom) {
      const colors = BLOOMS[kind.blooms[Math.floor(rand() * kind.blooms.length)]];
      const spread = kind.shape === 'mat' ? 1.6 : 1.1;
      for (let i = 0; i < 10; i++) {
        const ang = rand() * Math.PI * 2, dd = Math.sqrt(rand()) * s * spread;
        const fx = x + Math.cos(ang) * dd, fz = z + Math.sin(ang) * dd, lift = top * (0.6 + rand() * 0.5), fs = (0.22 + rand() * 0.12) * K;
        if (!open(fx, fz, 0)) continue;
        const [up, g] = surface(fx, fz);
        flowers.push({ p: up.clone().multiplyScalar(g + lift * S), size: fs * S, color: pick(rand, colors), up, from: here });
      }
    }
  }

  // Over the zone: x along its length, z across.
  const randomSpot = () => [(rand() * 2 - 1) * 9, (rand() * 2 - 1) * 6];

  // Twiggy bushes on the open ground round the planting, of varied sizes.
  for (let k = 0, tries = 0; k < 3 && tries < 600; tries++) {
    const [x, z] = randomSpot();
    if (gardenGreen(x, z) > 0.1 || Math.hypot(x / 7.5, z / 4.5) > 1.25 || !dryLand(x, z) || !open(x, z, 0.5)) continue;
    const [up, g] = surface(x, z);
    twigs.push({ p: up.clone().multiplyScalar(g - 0.08 * K * S), up, scale: (0.6 + rand() * 1.1) * K * S, rot: rand() * Math.PI * 2, seed: Math.floor(rand() * 1e9) });
    k++;
  }

  // Drifts: the zone is shared out among patches of one kind each (with a size of their own); a plant
  // is mostly of its patch's kind, now and then of another.
  const byShare = () => { let u = rand(); for (const k of KINDS) if ((u -= k.share) < 0) return k; return KINDS[0]; };
  // (The patches' middles within the planting, at least a little apart; their kinds dealt out in
  // proportion to each kind's share, in a shuffled order, so every kind gets its patches.)
  const DRIFTS = 24;
  const deck = KINDS.flatMap((k) => Array(Math.max(1, Math.round(k.share * DRIFTS))).fill(k));
  for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  const drifts = [];
  for (let tries = 0; drifts.length < deck.length && tries < 5000; tries++) {
    const [x, z] = randomSpot();
    if (gardenGreen(x, z) < 0.4 || drifts.some((q) => Math.hypot(q.x - x, q.z - z) < 1.2)) continue;
    drifts.push({ x, z, kind: deck[drifts.length], big: 0.75 + rand() * 0.5 });
  }
  // Patches blend into their neighbours: a plant takes the kind of a patch picked at random, the
  // nearer ones likelier (falling off over about BLEND study units), so kinds mingle where patches meet.
  const BLEND = 1.6;
  const driftAt = (x, z) => {
    const w = drifts.map((q) => Math.exp(-((Math.hypot(q.x - x, q.z - z) / BLEND) ** 2)));
    let u = rand() * w.reduce((s, v) => s + v, 0);
    for (let i = 0; i < drifts.length; i++) if ((u -= w[i]) <= 0) return drifts[i];
    return drifts[drifts.length - 1];
  };

  const PLANTS = Math.round(220 * MORE * AMOUNT);
  for (let k = 0, tries = 0; k < PLANTS && tries < 8000 * MORE; tries++) {
    const [x, z] = randomSpot();
    const g = gardenGreen(x, z);
    if (!(rand() < g * g) || !dryLand(x, z)) continue;
    const o = openness(x, z);
    if (!(rand() < o)) continue; // (thinning out toward the open ground...)
    const drift = driftAt(x, z);
    const kind = rand() < 0.7 ? drift.kind : byShare();
    const [lo, hi] = kind.size;
    const s = (lo + (hi - lo) * rand() ** 1.5) * drift.big * (0.55 + 0.45 * o) * 0.575 * K * SHRUB; // (...and smaller there; 0.575: the moon's middle shrub size)
    plant(kind, x, z, s);
    k++;
  }

  // Plants taken out by hand: every leafy volume and blossom of a plant set out within a metre of
  // one of these spots.
  const gone = (it) => it.from && GARDEN_REMOVED.some((q) => q.angleTo(it.from) * PLANET.radius < 1);
  return { foliage: foliage.filter((v) => !gone(v)), flowers: flowers.filter((f) => !gone(f)), twigs };
}

/*
 * The same planting on the islands in the openings (user: like the start; world.js isleZ, flora.js
 * islePlants): drifts of the garden's kinds over each island's dry land, as thick as the garden's,
 * thinning toward the beach and kept off the island's trees. Both halves of an island (one in each
 * world) planted alike. In metres: x along the opening's a, z along its b.
 */
const ISLE_DENSITY = 0.025; // (user: fewer bushes, more grass) // plants per m² of dry land (about the garden's)
const ISLE_GARDENS = new Map();
export function isleGardens(w) {
  // (Only on islands dressed as the new world's (user 2026-12-26: as the far side): the first world's have
  // no shrubs, grass only (user); the marsh's and the rock planet's their own.)
  if (ISLE_GARDENS.has(w)) return ISLE_GARDENS.get(w);
  const foliage = [], flowers = [];
  const trees = worldFlora(w).filter((t) => t.isle && /broadleaf|tall|stonePine/.test(t.species));
  const height = PLANET.height;
  PLANET.height = w.height;
  try {
    w.portals.forEach((P, n) => {
      if (P.bare || isleLook(P) !== 'B') return; // (no island, or not dressed as the new world's)
      const rand = rng(4300 + n);
      const d = new THREE.Vector3();
      const dirAt = (x, z) => d.copy(P.C).addScaledVector(P.a, x).addScaledVector(P.b, z).normalize();
      const hAt = (x, z) => w.height(dirAt(x, z));
      // (Its own land only: within the island's outline, not the pond's shore round it.)
      const green = (x, z) => (Math.hypot(x, z) < P.isleAt(Math.atan2(z, x)) ? THREE.MathUtils.smoothstep(hAt(x, z), SEA + 0.3, SEA + 0.75) * isleMiddle(P, dirAt(x, z)) : 0); // (only at its middle, round its grass: the rest sand (user))
      const near = trees.filter((t) => t.dir.angleTo(P.u) * PLANET.radius < P.waist * 1.5).map((t) => t.dir);
      const open = (x, z, r) => near.every((t) => t.angleTo(dirAt(x, z)) * PLANET.radius > 0.9 + r);
      const volume = (x, z, r, lift, color, tex, kind) => {
        if (green(x, z) <= 0 || !open(x, z, r)) return;
        const up = dirAt(x, z).clone(), g = PLANET.radius + w.height(up);
        foliage.push({ p: up.clone().multiplyScalar(g + lift), r, color, up, unit: 1 / S, tex, kind });
      };
      // (The garden's plant, in metres here: s its spread.)
      const plant = (kind, x, z, s) => {
        const color = () => pick(rand, kind.colors);
        let top = s;
        if (kind.shape === 'mound') {
          const count = 7 + Math.floor(rand() * 10);
          for (let i = 0; i < count; i++) { const ang = rand() * Math.PI * 2, dd = Math.sqrt(rand()) * s, r = s * (0.3 + rand() * 0.3); volume(x + Math.cos(ang) * dd, z + Math.sin(ang) * dd, r, r * 0.55, color(), kind.tex, kind.name); }
        } else if (kind.shape === 'mat') {
          const count = 10 + Math.floor(rand() * 10);
          for (let i = 0; i < count; i++) { const ang = rand() * Math.PI * 2, dd = Math.sqrt(rand()) * s * 1.6, r = s * (0.12 + rand() * 0.1); volume(x + Math.cos(ang) * dd, z + Math.sin(ang) * dd, r, r * 0.3, color(), kind.tex, kind.name); }
          top = s * 0.35;
        } else {
          const tall = s * (2.4 + rand() * 1.2), count = 4 + Math.floor(rand() * 3);
          for (let i = 0; i < count; i++) { const f = i / (count - 1), r = s * (0.38 - 0.22 * f) * (0.9 + rand() * 0.2); volume(x + (rand() - 0.5) * s * 0.12, z + (rand() - 0.5) * s * 0.12, r, r * 0.6 + f * (tall - r * 1.2), color(), kind.tex, kind.name); }
        }
        if (kind.bloom && rand() < kind.bloom) {
          const colors = BLOOMS[kind.blooms[Math.floor(rand() * kind.blooms.length)]], spread = kind.shape === 'mat' ? 1.6 : 1.1;
          for (let i = 0; i < 10; i++) {
            const ang = rand() * Math.PI * 2, dd = Math.sqrt(rand()) * s * spread, fx = x + Math.cos(ang) * dd, fz = z + Math.sin(ang) * dd;
            if (green(fx, fz) <= 0 || !open(fx, fz, 0)) continue;
            const up = dirAt(fx, fz).clone(), g = PLANET.radius + w.height(up);
            flowers.push({ p: up.clone().multiplyScalar(g + top * (0.6 + rand() * 0.5)), size: (0.22 + rand() * 0.12) * K * S, color: pick(rand, colors), up });
          }
        }
      };
      // Its dry land: spots on it, and how much there is.
      const R = P.waist * 1.1, spots = [], TRIES = 3000;
      for (let i = 0; i < TRIES; i++) { const x = (rand() * 2 - 1) * R, z = (rand() * 2 - 1) * R; if (green(x, z) > 0.5) spots.push([x, z]); }
      if (!spots.length) return;
      const land = (spots.length / TRIES) * (2 * R) ** 2; // (m²: the share of the square round it that's land)
      // Drifts of a kind, blending at their edges, as in the garden.
      const byShare = () => { let u = rand(); for (const k of KINDS) if ((u -= k.share) < 0) return k; return KINDS[0]; };
      const drifts = [];
      for (let i = 0; i < Math.max(3, Math.round(land / 40)); i++) { const [x, z] = spots[Math.floor(rand() * spots.length)]; drifts.push({ x, z, kind: byShare(), big: 0.75 + rand() * 0.5 }); }
      const driftAt = (x, z) => {
        const wts = drifts.map((q) => Math.exp(-((Math.hypot(q.x - x, q.z - z) / (1.6 * S)) ** 2)));
        let u = rand() * wts.reduce((a, b) => a + b, 0);
        for (let i = 0; i < drifts.length; i++) if ((u -= wts[i]) <= 0) return drifts[i];
        return drifts[drifts.length - 1];
      };
      const N = Math.round(land * ISLE_DENSITY);
      for (let k = 0; k < N; k++) {
        const [x0, z0] = spots[Math.floor(rand() * spots.length)], x = x0 + (rand() - 0.5) * 2, z = z0 + (rand() - 0.5) * 2;
        const g = green(x, z);
        if (!(rand() < g * g)) continue;
        const drift = driftAt(x, z), kind = rand() < 0.7 ? drift.kind : byShare();
        const [lo, hi] = kind.size;
        plant(kind, x, z, (lo + (hi - lo) * rand() ** 1.5) * drift.big * 0.575 * K * SHRUB * S * (0.7 + 0.3 * g));
      }
    });
  } finally { PLANET.height = height; }
  const out = { foliage, flowers, twigs: [] };
  ISLE_GARDENS.set(w, out);
  return out;
}
