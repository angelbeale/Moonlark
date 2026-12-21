// Where trees, bushes and rocks go. Placement follows the terrain: palms on beaches, mixed
// broadleaf/birch/pine forest in the lowlands (denser in forest patches), pines, birches and
// dead snags higher up, bare rock on steep and alpine ground, and boulders on the moon.
import * as THREE from 'three';
import { PLANET, SEA, rng, randomUnit, shoreType, PLANET_RAW_HEIGHT, PLANET_PLAIN_HEIGHT, inPortal, startDirection, WORLD_A, WORLD_B, onBirdWorld } from './world.js';
import { forestNoise, canopyMask, zones } from './canopy.js';
import { gardenGreenAt } from './places.js';
import { inMarsh } from './pool.js';
import { BAKED } from './baked.js';

/** variants: how many distinct shapes are generated; collide: trunk/rock radius at scale 1 (0 = walk through). */
export const SPECIES = {
  broadleaf: { variants: 6, collide: 0.4 },
  birch: { variants: 4, collide: 0.22 },
  pine: { variants: 4, collide: 0.36 },
  spreader: { variants: 5, collide: 0.6 }, // broad umbrella crowns
  palm: { variants: 2, collide: 0.25 },
  kelp: { variants: 3, collide: 0 },
  coral: { variants: 4, collide: 0 },
  dead: { variants: 2, collide: 0.25 },
  bush: { variants: 3, collide: 0 },
  flowerBush: { variants: 3, collide: 0 },
  boulder: { variants: 4, collide: 0.8 },
  shard: { variants: 4, collide: 0.7 },
  moonRock: { variants: 4, collide: 0.8 },
  giant: { variants: 6, collide: 0.85 }, // canopy trees: tall trunks holding up the high canopy
  tall: { variants: 4, collide: 0.55 }, // tall broadleaf: a long trunk under the island's crown (as tall as the old giants)
  savanna: { variants: 3, collide: 0.4 }, // airy, flat-crowned trees out on the arid ground
  twig: { variants: 3, collide: 0 }, // dry, twiggy bushes on the arid ground
  stonePine: { variants: 5, collide: 0.42 }, // leaning rust-barked trunk, flat layered pads of needles
  desertBoulder: { variants: 4, collide: 0.8 }, // bare, sand-coloured stones (no moss)
  desertShard: { variants: 4, collide: 0.7 },
  cliffBush: { variants: 3, collide: 0 }, // the cliffs' shrubs: leaves only, no flowers (last, so the others' shapes stay as they were)
};

const Y = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);

function tangents(d) {
  const t1 = new THREE.Vector3().crossVectors(d, Math.abs(d.y) < 0.9 ? Y : X).normalize();
  const t2 = new THREE.Vector3().crossVectors(d, t1);
  return [t1, t2];
}

/** Ground steepness at d: rise over run (0 = flat, 1 = 45°). */
function slopeAt(body, d) {
  const [t1, t2] = tangents(d);
  const e = 0.003;
  const h = (v) => body.height(v.normalize());
  const a = h(d.clone().addScaledVector(t1, e)) - h(d.clone().addScaledVector(t1, -e));
  const b = h(d.clone().addScaledVector(t2, e)) - h(d.clone().addScaledVector(t2, -e));
  return Math.hypot(a, b) / (2 * e * body.radius);
}


const SINK = { spreader: 0.2, broadleaf: 0.15, birch: 0.12, pine: 0.15, palm: 0.1, kelp: 0.1, coral: 0.12, dead: 0.15, bush: 0.15, flowerBush: 0.15, boulder: 0.32, shard: 0.3, moonRock: 0.35, giant: 0.25, savanna: 0.15, twig: 0.1, tall: 0.22, desertBoulder: 0.32, desertShard: 0.3, stonePine: 0.2, cliffBush: 0.15 };
const TREE_HEIGHT = { broadleaf: 12, birch: 14, pine: 18, spreader: 15, giant: 28, savanna: 9, twig: 2, tall: 24, stonePine: 13 };
const EZ_TREES = new Set(Object.keys(TREE_HEIGHT));
const ROCKS = new Set(['boulder', 'shard', 'moonRock', 'desertBoulder', 'desertShard']);

function makeItem(species, body, d, r, scale) {
  const isRock = ROCKS.has(species);
  const h = body.height(d);
  // Rocks are squashed and stretched; forest trees vary in width, independently of height.
  const sx = isRock ? 0.75 + r() * 0.5 : EZ_TREES.has(species) ? 0.8 + r() * 0.45 : 1;
  const sy = isRock ? 0.6 + r() * 0.5 : 0.85 + r() * 0.35;
  const sz = isRock ? 0.75 + r() * 0.5 : EZ_TREES.has(species) ? sx * (0.9 + r() * 0.2) : 1;
  return {
    species,
    variant: Math.floor(r() * SPECIES[species].variants),
    body,
    dir: d,
    base: d.clone().multiplyScalar(body.radius + h), // relative to the body's center (the moon moves)
    scale: new THREE.Vector3(scale * sx, scale * sy, scale * sz),
    sink: SINK[species] * scale * (isRock ? sy : 1),
    twist: r() * Math.PI * 2,
    lean: (isRock ? 0.35 : 0.09) * (r() * 2 - 1),
    leanAxis: r() * Math.PI * 2,
    tint: 0.82 + r() * 0.3,
    hue: (r() - 0.5) * (isRock ? 0.02 : 0.05),
    radius: SPECIES[species].collide * scale * Math.max(sx, sz),
    height: isRock ? scale * sy * 0.75 : scale * sy * (TREE_HEIGHT[species] ?? 5), // how tall it is for collisions
  };
}

/** A few small stones scattered around a big rock. */
function scatterPebbles(out, body, d, r, around, species) {
  const [t1, t2] = tangents(d);
  const n = 2 + Math.floor(r() * 4);
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2;
    const dist = (around * (1.2 + r() * 1.8)) / body.radius;
    const p = d.clone().addScaledVector(t1, Math.cos(a) * dist).addScaledVector(t2, Math.sin(a) * dist).normalize();
    const it = makeItem(species, body, p, r, 0.15 + r() * 0.35);
    it.radius = 0;
    out.push(it);
  }
}

function generatePlanet() {
  const r = rng(2024);
  const out = [];
  const count = { tree: 0, bush: 0, rock: 0, waterRock: 0, kelp: 0, coral: 0 };
  const MAX = { tree: 780, bush: 750, rock: 520, waterRock: 320, kelp: 420, coral: 260 };
  const pick = (table) => {
    let u = r();
    for (const [name, p] of table) if ((u -= p) <= 0) return name;
    return table[table.length - 1][0];
  };
  const addRock = (d, steep, pebbles = false, rr = r) => {
    const species = steep || rr() < 0.35 ? 'shard' : 'boulder';
    const scale = 0.35 + rr() ** 2.2 * 2.6;
    out.push(makeItem(species, PLANET, d, rr, scale));
    if (scale > 1.3 || pebbles) scatterPebbles(out, PLANET, d, rr, Math.max(scale, 0.8), species);
    count.rock++;
  };

  for (let i = 0; i < 70000; i++) {
    const d = randomUnit(r);
    const h = PLANET.height(d);
    // Under the sea: boulders (big ones break the surface), kelp in deeper water, coral in the shallows.
    if (h < SEA - 0.3) {
      const depth = SEA - h;
      const u = r();
      const rocky = depth < 4.5 ? shoreType(d).cliff : 0; // tumbled rocks at the foot of cliffs
      if (u < 0.035 + 0.3 * rocky && count.waterRock < MAX.waterRock + 900) {
        const scale = 0.4 + r() ** 1.8 * 3.2;
        out.push(makeItem(r() < 0.4 ? 'shard' : 'boulder', PLANET, d, r, scale));
        if (scale > 1.4) scatterPebbles(out, PLANET, d, r, scale, 'boulder');
        count.waterRock++;
      } else if (u < 0.1 && depth > 1.2 && count.kelp < MAX.kelp) {
        out.push(makeItem('kelp', PLANET, d, r, THREE.MathUtils.clamp((depth * 0.85) / 3, 0.35, 1.8)));
        count.kelp++;
      } else if (u < 0.14 && depth < 3.5 && count.coral < MAX.coral) {
        out.push(makeItem('coral', PLANET, d, r, 0.5 + r() * 0.7));
        count.coral++;
      }
      continue;
    }
    if (h < SEA + 0.3) continue;
    const slope = slopeAt(PLANET, d);
    const f = forestNoise(d);
    const u = r();

    // Cliffs and alpine ground: rock only, the odd dead tree.
    if (slope > 0.55 || h > 9) {
      const cliffFace = h < 6 ? shoreType(d).cliff : 0; // broken rock all over the sea cliffs
      if (u < 0.09 + 0.25 * cliffFace && count.rock < MAX.rock + 600) addRock(d, slope > 0.55);
      else if (u < 0.1 && h > 9 && slope < 0.4 && count.tree < MAX.tree) {
        out.push(makeItem('dead', PLANET, d, r, 0.7 + r() * 0.4));
        count.tree++;
      }
      continue;
    }

    // Beaches: palms, a few shrubs and stones. (Vegetated shores are planted by the zone pass.)
    if (h < SEA + 1.1) {
      if (shoreType(d).veg > 0.5) continue;
      if (slope < 0.35 && u < 0.1 && count.tree < MAX.tree) {
        out.push(makeItem('palm', PLANET, d, r, 0.8 + r() * 0.45));
        count.tree++;
      } else if (u < 0.13 && count.bush < MAX.bush) {
        out.push(makeItem('bush', PLANET, d, r, 0.5 + r() * 0.6));
        count.bush++;
      } else if (u < 0.14 && count.rock < MAX.rock) addRock(d, false);
      continue;
    }

    // Green planting, walkways and arid ground are filled by their own passes (below).
    if (h < ZONE_TOP) {
      const z = zones(d);
      if (z.green > 0.35 || z.arid > 0.5 || z.path > 0.3) continue;
    }

    const lowland = h < 4.8;
    const forest = THREE.MathUtils.smoothstep(f, 0.35, 0.8);
    const treeDensity = (lowland ? 0.05 + 0.3 * forest : 0.03 + 0.14 * forest) * (1 - slope);
    if (u < treeDensity && count.tree < MAX.tree) {
      const species = 'broadleaf'; // the island's one leafy tree kind
      const scale = { spreader: 0.7 + r() * 0.55, broadleaf: 0.7 + r() * 0.6, birch: 0.7 + r() * 0.5, pine: 0.7 + r() * 0.6, dead: 0.7 + r() * 0.4 }[species];
      out.push(makeItem(species, PLANET, d, r, scale));
      count.tree++;
    } else if (u < treeDensity + 0.05 + 0.05 * forest && count.bush < MAX.bush) {
      const species = lowland && r() < 0.3 ? 'flowerBush' : 'bush';
      out.push(makeItem(species, PLANET, d, r, 0.55 + r() * 0.8));
      count.bush++;
    } else if (u < treeDensity + 0.1 + 0.05 * forest + 0.01 + slope * 0.05 && count.rock < MAX.rock) {
      addRock(d, slope > 0.35);
    }
  }
  zonedPasses(out, makeItem, addRock);

  // Only the island's kinds of plant: no palms, kelp, coral, pines, birches, spreaders or dead
  // trees (still placed above, so every other plant keeps its spot), and one tree in five thinned out.
  const thin = rng(5150);
  const kept = out.filter((item) => ISLAND_KINDS.has(item.species) && !(TREE_KINDS.has(item.species) && thin() < 0.2));
  // Half the leafy trees grow tall, like the old forest's tallest; one tree in ten is a stone pine.
  const pine = rng(6262);
  return kept
    .map((item) => (item.species === 'broadleaf' && thin() < 0.5 ? makeItem('tall', PLANET, item.dir, thin, 0.8 + thin() * 0.35) : item))
    .map((item) => (TREES_ALL.has(item.species) && pine() < 0.1 ? makeItem('stonePine', PLANET, item.dir, pine, 0.85 + pine() * 0.35) : item));
}

const ISLAND_KINDS = new Set(['cliffBush', 'broadleaf', 'tall', 'savanna', 'twig', 'bush', 'flowerBush', 'boulder', 'shard', 'desertBoulder', 'desertShard', 'moonRock']);
const TREE_KINDS = new Set(['broadleaf', 'savanna']);
const TREES_ALL = new Set(['broadleaf', 'tall', 'savanna']);
const ZONE_TOP = 8;
const z0 = (d) => shoreType(d).veg; // zones apply below this height (above it: pines and alpine rock)

/**
 * The island's planting, at planet scale: in green zones trees stand close enough for their
 * crowns to meet, over a carpet of leafy shrubs, some in flower; walkways stay bare. Arid zones
 * are sand with boulders, scattered stones, a few twiggy bushes and the odd airy tree.
 */
function zonedPasses(out, makeItem, addRock) {
  const r = rng(4242);
  const pick = (table) => {
    let u = r();
    for (const [name, p] of table) if ((u -= p) <= 0) return name;
    return table[table.length - 1][0];
  };
  const SAMPLES = 60000; // about one per 2 m² of the planet
  for (let i = 0; i < SAMPLES; i++) {
    const d = randomUnit(r);
    const u = r();
    const h = PLANET.height(d);
    if (h < SEA + 0.25 || h >= ZONE_TOP) continue;
    if (h < SEA + 1.1 && z0(d) < 0.5) continue; // only vegetated shores are planted right down to the water
    const slope = slopeAt(PLANET, d);
    if (slope > 0.55) continue;
    const z = zones(d);
    if (z.path > 0.3) continue; // walkways stay bare

    if (z.green > 0.35) {
      const g = z.green;
      const tree = 0.1 * g * (1 - slope), shrub = 0.5 * g;
      if (u < tree) {
        const species = 'broadleaf';
        out.push(makeItem(species, PLANET, d, r, 0.7 + r() * 0.55));
      } else if (u < tree + shrub) {
        out.push(Object.assign(makeItem(r() < 0.25 ? 'flowerBush' : 'bush', PLANET, d, r, 1.0 + r() * 0.8), { layer: true }));
      } else if (u < tree + shrub + 0.004) {
        addRock(d, false); // a boulder in among the shrubs
      }
    } else if (z.arid > 0.5) {
      const a = z.arid;
      if (u < 0.02 * a) {
        const species = slope > 0.35 || r() < 0.35 ? 'desertShard' : 'desertBoulder';
        const scale = 0.35 + r() ** 2.2 * 2.6;
        out.push(makeItem(species, PLANET, d, r, scale));
        scatterPebbles(out, PLANET, d, r, Math.max(scale, 0.8), species);
      } else if (u < 0.07 * a) {
        // Loose stones.
        const it = makeItem(r() < 0.4 ? 'desertShard' : 'desertBoulder', PLANET, d, r, 0.12 + r() ** 2 * 0.35);
        it.radius = 0;
        out.push(it);
      } else if (u < 0.082 * a) {
        out.push(makeItem('twig', PLANET, d, r, 0.8 + r() * 0.6));
      } else if (u < 0.085 * a && slope < 0.3) {
        out.push(makeItem('savanna', PLANET, d, r, 0.8 + r() * 0.4));
      } else if (u < 0.089 * a) {
        out.push(makeItem('bush', PLANET, d, r, 0.5 + r() * 0.5)); // the odd stray shrub
      }
    }
  }
}

/** Canopy trees: the forest's giants, 22–34 m tall, at least ~8 m apart. */
function generateCanopyTrees() {
  const r = rng(777);
  const out = [];
  const minAngle = 8 / PLANET.radius;
  for (let i = 0; i < 40000 && out.length < 320; i++) {
    const d = randomUnit(r);
    if (canopyMask(d) < 0.6 || slopeAt(PLANET, d) > 0.4) continue;
    if (out.some((t) => t.dir.angleTo(d) < minAngle)) continue;
    const it = makeItem('giant', PLANET, d, r, 0.8 + r() * 0.4);
    it.lean *= 0.3; // tall trunks stand nearly straight
    out.push(it);
  }
  return out;
}

// Plants taken out by hand: two twig shrubs in the hunter's way as it sets off from its start
// toward the bird's.
const REMOVED = [[0.87969, 0.47541, -0.01092], [0.88947, 0.44934, -0.08326]].map((d) => new THREE.Vector3(...d).normalize());
// And in the garden (places.js, planetGarden.js) the moon-style planting takes the place of the
// planet's own bushes; its trees and rocks stay.
// Placed by the ground's shape before the giant's pond was deepened (world.js), so every choice
// (and the random numbers behind them) comes out as before: deepened, the pond's kelp, coral and
// rocks would reshuffle the planting the whole planet over. Then those in the pond settle down onto
// its new floor.
function placedOnRawGround() {
  const height = PLANET.height;
  PLANET.height = PLANET_RAW_HEIGHT;
  let out;
  try { out = generatePlanet(); } finally { PLANET.height = height; }
  for (const it of out) if (it.body === PLANET) it.base.copy(it.dir).multiplyScalar(PLANET.radius + PLANET.height(it.dir));
  return out;
}
// Worked out in advance (scripts/bake.mjs; see baked.js) when the game is built; here, only if that's missing.
const FRESH = !BAKED?.flora;
export const FLORA = (FRESH ? placedOnRawGround() : decodeFlora(BAKED.flora)) // the island moon's plants are its own (see IslandPlants.jsx)
  .filter((t) => !(t.body === PLANET && REMOVED.some((d) => d.angleTo(t.dir) < 1e-4)))
  .filter((t) => !(t.body === PLANET && /ush|twig/.test(t.species) && gardenGreenAt(t.dir) > 0.05))
  .filter((t) => !(t.body === PLANET && inPortal(t.dir))); // (nothing over the edge's funnel: world.js PORTAL)

/*
 * Loose rock at the foot of the steep, bare earth (Planet.jsx EARTH_GLSL), as if erosion had bared it
 * and let it fall: from a spot on a steep face, downhill to where the ground levels out, and there a
 * boulder or a spill of stones, the small ones nearest the face and the big ones rolled farthest. A
 * few are still stuck in the face, half out of it. Added last, with random numbers of its own, so
 * nothing else on the planet moves; marked scree, so the bird's start and the garden ignore it.
 */
const SCREE = { boulders: 950, stones: 11000, stuck: 260 };
const SCREE_STEEP = 0.68, SCREE_LEVEL = 0.4; // rise over run: a bare face; its foot
function generateScree(planted) {
  const r = rng(9091);
  const out = [];
  const start = startDirection(planted);
  const count = { boulders: 0, stones: 0, stuck: 0 };
  // Trunks and rocks already there, in a grid of 4 m cells (only those near by are looked at).
  const CELL = 0.04, grid = new Map();
  const key = (x, y, z) => (x + 50) * 10000 + (y + 50) * 100 + z + 50;
  for (const t of planted) {
    if (t.body !== PLANET || t.radius <= 0.15) continue;
    const k = key(Math.floor(t.dir.x / CELL), Math.floor(t.dir.y / CELL), Math.floor(t.dir.z / CELL));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(t);
  }
  const clear = (d, size) => {
    const x = Math.floor(d.x / CELL), y = Math.floor(d.y / CELL), z = Math.floor(d.z / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      for (const t of grid.get(key(x + i, y + j, z + k)) ?? []) if (t.dir.distanceTo(d) * PLANET.radius <= t.radius + size * 0.8) return false;
    }
    return true;
  };
  const free = (d, size) => d.angleTo(start) > 0.1 && gardenGreenAt(d) < 0.01 && !inMarsh(d) && clear(d, size);
  const add = (d, scale, deep) => {
    const it = makeItem(r() < 0.55 ? 'desertShard' : 'desertBoulder', PLANET, d, r, scale);
    it.scree = true;
    it.sink += deep * it.scale.y;
    it.height = Math.max(0.1, it.height - deep * it.scale.y);
    it.tint *= 0.62 + r() * 0.25; // (earthy: darker than the desert's)
    if (scale < 0.5) it.radius = 0;
    out.push(it);
  };
  const feet = []; // { p, away, side }: where the faces level out (coverFaces plants shrubs there)
  const down = new THREE.Vector3();
  const downhill = (d) => {
    const [t1, t2] = tangents(d), e = 0.004, h = (t, s) => PLANET.height(d.clone().addScaledVector(t, s * e).normalize());
    return down.copy(t1).multiplyScalar(h(t1, -1) - h(t1, 1)).addScaledVector(t2, h(t2, -1) - h(t2, 1)).normalize();
  };
  for (let i = 0; i < 60000 && (count.boulders < SCREE.boulders || count.stones < SCREE.stones); i++) {
    const d = randomUnit(r);
    const top = PLANET.height(d);
    if (top < SEA + 1.2 || slopeAt(PLANET, d) < SCREE_STEEP) continue;
    if (count.stuck < SCREE.stuck && r() < 0.3) {
      const size = 0.3 + r() ** 2 * 1.1;
      if (free(d, size)) { add(d.clone(), size, 0.25); count.stuck++; }
    }
    // Down to its foot.
    const p = d.clone();
    let level = false;
    for (let k = 0; k < 40 && !level; k++) {
      p.addScaledVector(downhill(p), 0.5 / PLANET.radius).normalize();
      level = PLANET.height(p) < SEA + 0.15 || slopeAt(PLANET, p) < SCREE_LEVEL; // (or down to the water)
    }
    const foot = PLANET.height(p);
    if (!level || top - foot < 0.8) continue;
    const shore = foot < SEA + 0.4;
    const away = downhill(p).clone(), side = new THREE.Vector3().crossVectors(p, away);
    feet.push({ p: p.clone(), away, side });
    const spot = (out1, across) => p.clone().addScaledVector(away, out1 / PLANET.radius).addScaledVector(side, across / PLANET.radius).normalize();
    if (count.boulders < SCREE.boulders && r() < 0.6) {
      const size = 0.7 + r() ** 1.8 * (shore ? 0.9 : 1.9), q = spot(0.3 + size * 0.5 + r() * 1.5, (r() - 0.5) * 2);
      if (PLANET.height(q) > SEA - 0.9 && free(q, size)) { add(q, size, 0.12 + r() * 0.15); count.boulders++; }
    }
    for (let n = 4 + Math.floor(r() * 7); n > 0 && count.stones < SCREE.stones; n--) {
      const size = 0.12 + r() ** 2.2 * 0.5, q = spot(-0.6 + r() * 1.2 + size * 2.5, (r() + r() - 1) * 3.5);
      if (PLANET.height(q) > SEA - 0.5 && free(q, size)) { add(q, size, 0.08); count.stones++; }
    }
  }
  coverFaces(planted, out, free, add, feet);
  return out;
}

/*
 * The faces themselves: half-buried boulders all over, thickest (with stones between) in rocky
 * stretches; and big shrubs along the foot, where soil and water gather, with only a few on the face. (Shrubs are scree too, for the start and the garden.)
 */
const FACE = { steep: 0.58, samples: 75000, boulders: 5000, stones: 19000, shrubsUp: 0.03 };
function coverFaces(planted, out, free, add, feet) {
  const r = rng(7373);
  const faces = [];
  for (let i = 0; i < FACE.samples; i++) {
    const d = randomUnit(r);
    if (PLANET.height(d) > SEA + 0.9 && slopeAt(PLANET, d) > FACE.steep) faces.push(d);
  }
  const near = (d, dist) => {
    const [t1, t2] = tangents(d), a = r() * Math.PI * 2, m = (Math.sqrt(r()) * dist) / PLANET.radius;
    return d.clone().addScaledVector(t1, Math.cos(a) * m).addScaledVector(t2, Math.sin(a) * m).normalize();
  };
  const rocky = (d) => 0.5 + 0.28 * Math.sin(d.x * 41 + 2.1 * Math.sin(d.y * 29)) + 0.28 * Math.sin(d.z * 37 + 1.7 * Math.sin(d.x * 33) + 4) + (r() - 0.5) * 0.25;
  let boulders = 0, stones = 0;
  for (const d of faces) {
    const thick = rocky(d) > 0.45;
    for (let n = r() < (thick ? 0.25 : 0.1) ? 2 : 1; n > 0 && boulders < FACE.boulders; n--) {
      if (r() > (thick ? 0.85 : 0.68)) continue;
      const size = 0.65 + r() ** 1.8 * 1.9, q = n > 1 ? near(d, 2.2) : d.clone();
      if (PLANET.height(q) > SEA + 0.2 && free(q, size)) { add(q, size, 0.2 + r() * 0.15); boulders++; }
    }
    for (let n = thick ? 3 + Math.floor(r() * 7) : 1 + Math.floor(r() * 3); n > 0 && stones < FACE.stones; n--) {
      const size = 0.12 + r() ** 2.4 * 0.5, q = near(d, 1.6);
      if (PLANET.height(q) > SEA + 0.2 && free(q, size)) { add(q, size, 0.12); stones++; }
    }
  }
  // Shrubs: each keeps its own room from big rocks, trunks and the other shrubs.
  const CELL = 0.04, grid = new Map();
  const cell = (d, i = 0, j = 0, k = 0) => (Math.floor(d.x / CELL) + i + 50) * 10000 + (Math.floor(d.y / CELL) + j + 50) * 100 + Math.floor(d.z / CELL) + k + 50;
  const put = (t) => {
    const k = cell(t.dir);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push({ dir: t.dir, room: ROCKS.has(t.species) ? t.scale.x * 0.45 : /ush|twig/.test(t.species) ? t.scale.x * 0.7 : 0.6 });
  };
  for (const t of planted) if (t.body === PLANET) put(t);
  for (const t of out) if (t.scale.x > 1) put(t); // (shrubs grow in among the stones, and up against the boulders)
  const roomy = (d, size) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      for (const t of grid.get(cell(d, i, j, k)) ?? []) if (t.dir.distanceTo(d) * PLANET.radius < t.room + size * 0.5) return false;
    }
    return true;
  };
  const shrub = (d, size) => {
    if (PLANET.height(d) < SEA + 0.5 || !roomy(d, size) || !free(d, 0.3)) return;
    const it = makeItem((r(), 'cliffBush'), PLANET, d.clone(), r, size); // (r(): the same random numbers as before, so nothing moves)
    it.scree = true;
    it.sink += 0.22 * size; // (rooted on a slope: no gap under its lower side)
    out.push(it);
    put(it);
  };
  for (const { p, away, side } of feet) {
    if (r() < 0.6) continue; // (in clumps, with the boulders showing between)
    const up = PLANET.height(p) < SEA + 0.6 ? 2.8 : 1.4; // (a face that runs into the water: just above the waterline)
    for (let n = 0; n < 4; n++) {
      const d = p.clone().addScaledVector(away, (r() * 3.2 - up) / PLANET.radius).addScaledVector(side, ((r() - 0.5) * 7) / PLANET.radius).normalize();
      shrub(d, 1.3 + r() ** 1.5 * 1.1);
    }
  }
  for (const d of faces) if (r() < FACE.shrubsUp) shrub(d, 0.8 + r() * 0.6);
}
// (Placed by the ground's shape without the edge's funnel, so its random choices come out as before.)
if (FRESH) {
  const height = PLANET.height;
  PLANET.height = PLANET_PLAIN_HEIGHT;
  try { FLORA.push(...generateScree(FLORA).filter((t) => !inPortal(t.dir))); } finally { PLANET.height = height; } // (none in an opening's funnel either)
}
// Rocks on the faces are darker, like the damp earth round them; down at the foot they pale again.
function tintRocks(list) {
  for (const t of list) {
    if (t.body === PLANET && ROCKS.has(t.species)) t.tint *= (t.scree ? 0.62 : 1) * (1 - 0.5 * THREE.MathUtils.smoothstep(slopeAt(PLANET, t.dir), 0.4, 0.7));
  }
}
if (FRESH) tintRocks(FLORA);
/*
 * Bushes standing on their own, away from any cluster of trees and bushes, are not drawn (they cost
 * far more to draw than grass): a patch of grass grows in their place instead (Grass.jsx). They stay
 * in the list, marked lone, so the bird's start (world.js startDirection) comes out as before.
 * (The cliffs' shrubs are left as they are.)
 */
const LONE_NEAR = 5, LONE_FEW = 2; // m; fewer neighbours than this within it: on its own
function markLone(list) {
  const BUSHES = new Set(['bush', 'flowerBush', 'twig']);
  const CLUMP = new Set(['bush', 'flowerBush', 'twig', 'cliffBush', 'broadleaf', 'tall', 'savanna', 'stonePine']);
  const cell = (p) => Math.floor(p.x / LONE_NEAR) + ',' + Math.floor(p.y / LONE_NEAR) + ',' + Math.floor(p.z / LONE_NEAR);
  const grid = new Map();
  const plants = list.filter((t) => t.body === PLANET && CLUMP.has(t.species));
  for (const t of plants) { const k = cell(t.base); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); }
  for (const t of plants) {
    if (!BUSHES.has(t.species)) continue;
    const cx = Math.floor(t.base.x / LONE_NEAR), cy = Math.floor(t.base.y / LONE_NEAR), cz = Math.floor(t.base.z / LONE_NEAR);
    let n = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      for (const o of grid.get((cx + i) + ',' + (cy + j) + ',' + (cz + k)) || []) if (o !== t && o.base.distanceTo(t.base) < LONE_NEAR) n++;
    }
    if (n < LONE_FEW) t.lone = true;
  }
}
if (FRESH) markLone(FLORA);
/*
 * The shrub layer under the trees in the green zones, thinned (user): fewer, bigger bushes, with
 * grass between them (Grass.jsx grassChance). The rest stay in the list, marked thinned and not drawn.
 */
const LAYER_KEEP = 0.3, LAYER_GROW = 1.45;
function thinLayer(list) {
  const r = rng(6464);
  for (const t of list) {
    if (!t.layer || t.lone) continue;
    if (r() >= LAYER_KEEP) { t.thinned = true; continue; }
    t.scale.multiplyScalar(LAYER_GROW);
    t.sink *= LAYER_GROW;
    t.height *= LAYER_GROW;
  }
}
if (FRESH) thinLayer(FLORA);
/** The lone bushes (not drawn): where Grass.jsx grows a patch of grass instead. */
export const LONE_BUSHES = FLORA.filter((t) => t.lone);
export { forestNoise, slopeAt };

/** Things you bump into: tree trunks and sizeable rocks. */
export const COLLIDERS = FLORA.filter((it) => it.radius > 0.15);

/**
 * The new world's planting (world.js WORLD_B): the same steps on its own ground, worked out when first
 * wanted (flora(w)). The bird's world's things to bump into are COLLIDERS (swapped as it crosses).
 */
const FLORA_OF = new Map([[WORLD_A, FLORA]]);
/*
 * The new world's rock gardens (user): at the heart of each broad stretch of land (the dry points
 * farthest from any water, found on a lat-long grid, CORE_APART m apart at least: its land is one
 * piece, so each lobe of it gets its own), tall rocks standing on end, one far taller
 * than the rest, packed against each other and a stone pine. Whatever stood there is cleared for them. PLANET.height must be the world's.
 */
const CORE_CELL = 1.5; // m: the grid
const CORE_DEEP = 14; // m from water at least
const CORE_APART = 70; // m between gardens at least
const GARDEN_CLEAR = 16; // m round the heart: cleared for the garden
function landCores() {
  const R = PLANET.radius, NLAT = Math.round((Math.PI * R) / CORE_CELL), NLON = Math.round((2 * Math.PI * R) / CORE_CELL);
  const N = NLAT * NLON, land = new Uint8Array(N), dist = new Int32Array(N).fill(-1), dirOf = (i) => {
    const lat = -Math.PI / 2 + ((Math.floor(i / NLON) + 0.5) * Math.PI) / NLAT, lon = (((i % NLON) + 0.5) / NLON) * 2 * Math.PI;
    return new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
  };
  const q = new Int32Array(N);
  let qh = 0, qt = 0;
  for (let i = 0; i < N; i++) {
    land[i] = PLANET.height(dirOf(i)) > SEA ? 1 : 0;
    if (!land[i]) { dist[i] = 0; q[qt++] = i; }
  }
  const nbrs = (i, f) => {
    const a = Math.floor(i / NLON), b = i % NLON;
    for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const aa = a + da;
      if (aa < 0 || aa >= NLAT) continue;
      // (a row's cells shrink toward the poles: step over as many as make one cell's width)
      const k = db ? Math.max(1, Math.round(1 / Math.max(0.05, Math.cos(-Math.PI / 2 + ((a + 0.5) * Math.PI) / NLAT)))) : 1;
      f(aa * NLON + (((b + db * k) % NLON) + NLON) % NLON);
    }
  };
  // Distance from water (in cells), out from every water cell at once.
  while (qh < qt) { const i = q[qh++]; nbrs(i, (j) => { if (dist[j] < 0) { dist[j] = dist[i] + 1; q[qt++] = j; } }); }
  // The deepest cells first, each kept if it's CORE_APART from every one kept before.
  const deep = [];
  for (let i = 0; i < N; i++) if (dist[i] * CORE_CELL >= CORE_DEEP) deep.push(i);
  deep.sort((a, b) => dist[b] - dist[a]);
  const cores = [], cosApart = Math.cos(CORE_APART / R);
  for (const i of deep) {
    const d = dirOf(i);
    if (cores.every((c) => c.dir.dot(d) < cosApart)) cores.push({ dir: d, depth: dist[i] * CORE_CELL });
  }
  return cores;
}
function rockGardens(out) {
  const r = rng(6060);
  const cores = landCores();
  const keep = out.filter((t) => !cores.some((c) => t.dir.angleTo(c.dir) * PLANET.radius < GARDEN_CLEAR));
  out.length = 0;
  out.push(...keep);
  for (const c of cores) {
    const [t1, t2] = tangents(c.dir);
    const at = (dist, a) => c.dir.clone().addScaledVector(t1, (Math.cos(a) * dist) / PLANET.radius).addScaledVector(t2, (Math.sin(a) * dist) / PLANET.radius).normalize();
    // The tree: a stone pine (its needles in flat, level pads), of the usual size (user), at the middle.
    const tree = makeItem('stonePine', PLANET, at(r() * 1.5, r() * Math.PI * 2), r, 0.85 + r() * 0.35);
    tree.lean = 0.04 * (r() * 2 - 1);
    out.push(tree);
    // The rocks, standing on end (user): one far taller than the rest right against the tree, the
    // others packed in against it, the tree and each other (user): each set touching one already
    // placed, its footprint just meeting that one's, and not too far into any other's.
    const group = [{ dir: tree.dir, foot: 1.2 }]; // (the trunk's footprint, m)
    const n = 5 + Math.floor(r() * 4);
    for (let i = 0; i <= n; i++) {
      const big = i === 0;
      const s = big ? 3.2 + r() * 0.6 : 1.8 + r() * 1.1;
      const tall = big ? 3.4 + r() * 0.8 : 1.1 + r() * 1.3, wide = 0.7 + r() * 0.25, deep = 0.7 + r() * 0.25;
      const foot = SPECIES.desertBoulder.collide * s * Math.max(wide, deep);
      let d = null;
      for (let tries = 0; tries < 40 && !d; tries++) {
        const next = big ? group[0] : group[Math.floor(r() * group.length)];
        const [u1, u2] = tangents(next.dir), ang = r() * Math.PI * 2, gap = (next.foot + foot) * 0.85;
        const c = next.dir.clone().addScaledVector(u1, (Math.cos(ang) * gap) / PLANET.radius).addScaledVector(u2, (Math.sin(ang) * gap) / PLANET.radius).normalize();
        if (group.every((g) => g === next || c.angleTo(g.dir) * PLANET.radius > (g.foot + foot) * 0.7)) d = c;
      }
      if (!d) continue;
      const it = makeItem('desertBoulder', PLANET, d, r, s);
      it.scale.set(s * wide, s * tall, s * deep);
      it.lean = (big ? 0.05 : 0.14) * (r() * 2 - 1);
      it.sink = SINK.desertBoulder * s * tall * 0.6;
      it.radius = foot;
      it.height = s * tall * 0.9;
      it.garden = true;
      out.push(it);
      group.push({ dir: d, foot });
    }
  }
}
const TREES_B = new Set(['broadleaf', 'birch', 'pine', 'spreader', 'palm', 'dead', 'giant', 'tall', 'savanna', 'stonePine']);
export function worldFlora(w) {
  if (FLORA_OF.has(w)) return FLORA_OF.get(w);
  // (The new world's, worked out in advance like this one's (scripts/bake.mjs), when the file has it.)
  if (w === WORLD_B && BAKED?.floraB) { const out = decodeFlora(BAKED.floraB); FLORA_OF.set(w, out); return out; }
  const height = PLANET.height;
  let out;
  try {
    PLANET.height = w.plainHeight;
    // (The new world has half the trees: every other one, at random, goes: user.)
    const r = rng(4242);
    out = generatePlanet().filter((t) => t.body === PLANET && !inPortal(t.dir, w) && !(TREES_B.has(t.species) && r() < 0.5));
    out.push(...generateScree(out).filter((t) => !inPortal(t.dir, w)));
    for (const it of out) it.base.copy(it.dir).multiplyScalar(PLANET.radius + w.height(it.dir));
    PLANET.height = w.height;
    tintRocks(out);
    markLone(out);
    thinLayer(out);
    if (w !== WORLD_A) rockGardens(out);
  } finally { PLANET.height = height; }
  FLORA_OF.set(w, out);
  return out;
}
const COLLIDERS_A = [...COLLIDERS];
onBirdWorld((w) => {
  COLLIDERS.length = 0;
  COLLIDERS.push(...(w === WORLD_A ? COLLIDERS_A : worldFlora(w).filter((it) => it.radius > 0.15)));
});

/*
 * Saved compactly (scripts/bake.mjs): each field for every item in turn. Directions to 1/32767 (3 mm
 * on the ground) and heights to the millimetre; sizes to 1/8000, angles to 1/65535 of a turn, tints and the like to a few parts in 100,000.
 */
// (Functions, not constants: FLORA is decoded above, before constants down here would be set.)
function KINDS() { return Object.keys(SPECIES); }
function FLAGS() { return ['scree', 'layer', 'lone', 'thinned', 'garden']; }
const TURN = Math.PI * 2;
export function encodeFlora(items) {
  const n = items.length;
  const kind = new Uint8Array(n), variant = new Uint8Array(n), flags = new Uint8Array(n);
  const dir = new Int16Array(n * 3), h = new Int16Array(n), scale = new Uint16Array(n * 3), sink = new Uint16Array(n);
  const twist = new Uint16Array(n), leanAxis = new Uint16Array(n), lean = new Int16Array(n), tint = new Uint16Array(n), hue = new Int16Array(n);
  const radius = new Uint16Array(n), height = new Uint16Array(n);
  const turn = (a) => Math.round((((a % TURN) + TURN) % TURN / TURN) * 65535);
  items.forEach((t, i) => {
    if (t.body !== PLANET) throw new Error('only the planet\'s plants are saved');
    kind[i] = KINDS().indexOf(t.species); variant[i] = t.variant;
    flags[i] = FLAGS().reduce((a, f, b) => a | (t[f] ? 1 << b : 0), 0);
    dir[i * 3] = Math.round(t.dir.x * 32767); dir[i * 3 + 1] = Math.round(t.dir.y * 32767); dir[i * 3 + 2] = Math.round(t.dir.z * 32767);
    h[i] = Math.round((t.base.length() - PLANET.radius) * 1000);
    scale[i * 3] = Math.round(t.scale.x * 8000); scale[i * 3 + 1] = Math.round(t.scale.y * 8000); scale[i * 3 + 2] = Math.round(t.scale.z * 8000);
    sink[i] = Math.round(t.sink * 8000);
    twist[i] = turn(t.twist); leanAxis[i] = turn(t.leanAxis);
    lean[i] = Math.round((t.lean / 0.4) * 32767);
    tint[i] = Math.round(t.tint * 40000);
    hue[i] = Math.round((t.hue / 0.05) * 32767);
    radius[i] = Math.round(t.radius * 8000);
    height[i] = Math.round(t.height * 1000);
  });
  for (const [name, a] of Object.entries({ scale, sink, tint, radius, height })) if (a.some((v) => v > 65535)) throw new Error(name + ' too big to save');
  return [kind, variant, flags, dir, h, scale, sink, twist, leanAxis, lean, tint, hue, radius, height];
}
function decodeFlora(parts) {
  const [kind, variant, flags, dir, h, scale, sink, twist, leanAxis, lean, tint, hue, radius, height] = parts;
  const kinds = KINDS(), names = FLAGS(), TURN = Math.PI * 2;
  return Array.from(kind, (k, i) => {
    const d = new THREE.Vector3(dir[i * 3], dir[i * 3 + 1], dir[i * 3 + 2]).normalize();
    const it = {
      species: kinds[k],
      variant: variant[i],
      body: PLANET,
      dir: d,
      base: d.clone().multiplyScalar(PLANET.radius + h[i] / 1000),
      scale: new THREE.Vector3(scale[i * 3] / 8000, scale[i * 3 + 1] / 8000, scale[i * 3 + 2] / 8000),
      sink: sink[i] / 8000,
      twist: (twist[i] / 65535) * TURN,
      lean: (lean[i] / 32767) * 0.4,
      leanAxis: (leanAxis[i] / 65535) * TURN,
      tint: tint[i] / 40000,
      hue: (hue[i] / 32767) * 0.05,
      radius: radius[i] / 8000,
      height: height[i] / 1000,
    };
    names.forEach((f, b) => { if (flags[i] & (1 << b)) it[f] = true; });
    return it;
  });
}
