// Where trees, bushes and rocks go. Placement follows the terrain: palms on beaches, mixed
// broadleaf/birch/pine forest in the lowlands (denser in forest patches), pines, birches and
// dead snags higher up, bare rock on steep and alpine ground, and boulders on the moon.
import * as THREE from 'three';
import { PLANET, SEA, rng, randomUnit, shoreType, PLANET_RAW_HEIGHT, PLANET_PLAIN_HEIGHT, inPortal, startDirection, WORLD_A, WORLD_B, onBirdWorld, ISLES_B, ISLET_B, isleLook } from './world.js';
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
FLORA.push(...islePlants(WORLD_A));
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
/**
 * The new world's ocean islands (world.js ISLES_B; user): their scattered trees and shrubs cleared;
 * the low ones (world.js: kind) left bare sand, or sand, pebbles and rocks; each of the others given one tree, a heap of rocks
 * and (round the tree: clusters.js) some grass, all to one side. (Worked out before baking, so the
 * saved planting has it.) PLANET.height is the new world's here.
 */
const GREEN_KINDS = new Set(['bush', 'flowerBush', 'twig', 'cliffBush', 'broadleaf', 'tall', 'savanna', 'stonePine', 'giant', 'birch', 'pine', 'spreader', 'palm', 'dead']);
function oceanIsles(out, w) {
  const isleOf = (d) => {
    let best = -1, bq = Infinity;
    ISLES_B.forEach((I, i) => { const q = (d.angleTo(I.d) * PLANET.radius) / I.r; if (q < bq) { bq = q; best = i; } });
    return bq < 2.2 ? best : -1;
  };
  // Each one's land, on a 1 m grid.
  const lands = ISLES_B.map(() => []);
  ISLES_B.forEach((I, i) => {
    const t1 = new THREE.Vector3(0, 1, 0).cross(I.d).normalize(), t2 = I.d.clone().cross(t1);
    for (let x = -2.2 * I.r; x <= 2.2 * I.r; x += 1) for (let y = -2.2 * I.r; y <= 2.2 * I.r; y += 1) {
      const d = I.d.clone().addScaledVector(t1, x / PLANET.radius).addScaledVector(t2, y / PLANET.radius).normalize();
      if (isleOf(d) === i && w.height(d) > SEA + 0.2) lands[i].push(d);
    }
  });
  // Cleared of trees and shrubs.
  for (let k = out.length - 1; k >= 0; k--) {
    const t = out[k];
    const isle = isleOf(t.dir);
    if (isle >= 0 && w.height(t.dir) > SEA - 1 && (GREEN_KINDS.has(t.species) || ISLES_B[isle].kind)) out.splice(k, 1); // (the low ones: everything, rocks too (user))
  }
  // (The low ones as world.js marks them (user): bare sand, or pebble bars.)
  ISLES_B.forEach((I, i) => {
    const land = lands[i], r = rng(4800 + i);
    if (!land.length || I.kind === 'sand') return;
    if (I.kind === 'planted') {
      // (Planted like the openings' islands (user): a short tree and a few bushes, together to one side
      // so the grass grows round them (clusters.js), and two small rocks on the bare side.)
      const side = randomUnit(r); side.addScaledVector(I.d, -side.dot(I.d)).normalize();
      const by = (s0, m) => { let best = land[0], bs = -Infinity; for (const d of land) { const q = d.dot(side) * s0 - Math.abs(d.angleTo(I.d) * PLANET.radius - m) * 0.01; if (q > bs) { bs = q; best = d; } } return best; };
      const spot = by(1, 2).clone().lerp(I.d, 0.45).normalize();
      out.push(makeItem('broadleaf', PLANET, spot, r, 0.5 + r() * 0.15));
      for (let k = 0; k < 3; k++) {
        const d = spot.clone().addScaledVector(randomUnit(r), (1.5 + r() * 2) / PLANET.radius).normalize();
        if (w.height(d) > SEA + 0.25) out.push(makeItem('bush', PLANET, d, r, 0.6 + r() * 0.3));
      }
      const bare = by(-1, 2).clone().lerp(I.d, 0.4).normalize();
      for (let k = 0; k < 2; k++) out.push(makeItem('desertBoulder', PLANET, bare.clone().addScaledVector(randomUnit(r), (k * 1.6) / PLANET.radius).normalize(), r, 0.3 + r() * 0.25));
      return;
    }
    if (I.kind === 'pebbles') { // Sand, pebbles and rocks.
      const n = Math.round(land.length * 0.5);
      for (let k = 0; k < n; k++) {
        const d = land[Math.floor(r() * land.length)].clone().addScaledVector(randomUnit(r), 0.5 / PLANET.radius).normalize();
        out.push(makeItem(r() < 0.5 ? 'desertShard' : 'desertBoulder', PLANET, d, r, 0.06 + r() ** 2 * 0.18));
      }
      return;
    }
    // One side of it: the land farthest that way, then back in a little.
    const side = randomUnit(r).addScaledVector(I.d, -randomUnit(r).dot(I.d)).normalize();
    const high = land.filter((d) => w.height(d) > SEA + 0.6 && slopeAt(PLANET, d) < 0.45);
    const pool = high.length ? high : land;
    let far = pool[0];
    for (const d of pool) if (d.dot(side) > far.dot(side)) far = d;
    const spot = far.clone().lerp(I.d, 0.3).normalize();
    const pick = (d0, m) => { // (a spot on land within m metres of d0)
      for (let t = 0; t < 40; t++) {
        const d = d0.clone().addScaledVector(randomUnit(r), (m * r()) / PLANET.radius).normalize();
        if (w.height(d) > SEA + 0.3) return d;
      }
      return d0;
    };
    out.push(makeItem(r() < 0.5 ? 'stonePine' : 'broadleaf', PLANET, spot, r, 0.6 + r() * 0.2));
    for (let k = 0; k < 6; k++) out.push(makeItem(r() < 0.4 ? 'desertShard' : 'desertBoulder', PLANET, pick(spot, 4.5), r, k < 2 ? 0.7 + r() * 0.4 : 0.25 + r() * 0.3));
  });
  // The islet off the shore (world.js ISLET_B: user, some plants, grass and rocks, not too much): its
  // old plants and stones cleared (the ground under them moved), then a short tree, a few bushes to one
  // side (grass grows round them: clusters.js) and a couple of rocks on the other.
  {
    const I = ISLET_B, r = rng(4890), near = (d) => d.angleTo(I.d) * PLANET.radius;
    for (let k = out.length - 1; k >= 0; k--) if (near(out[k].dir) < I.fade) out.splice(k, 1);
    const at = (x, y) => I.d.clone().addScaledVector(I.t1, x / PLANET.radius).addScaledVector(I.t2, y / PLANET.radius).normalize();
    const dry = (d) => w.height(d) > SEA + 0.3;
    const tree = at(1.5, 1); if (dry(tree)) out.push(makeItem('broadleaf', PLANET, tree, r, 0.5 + r() * 0.15));
    for (let k = 0; k < 3; k++) { const d = tree.clone().addScaledVector(randomUnit(r), (1.5 + r() * 2) / PLANET.radius).normalize(); if (dry(d)) out.push(makeItem('bush', PLANET, d, r, 0.6 + r() * 0.3)); }
    for (let k = 0; k < 3; k++) { const d = at(-2.5 + k * 1.4, -2 - r() * 1.5); if (dry(d)) out.push(makeItem(k === 1 ? 'desertShard' : 'desertBoulder', PLANET, d, r, 0.25 + r() * 0.25)); }
  }
}

export function worldFlora(w) {
  if (FLORA_OF.has(w)) return FLORA_OF.get(w);
  if (w.rock) { const out = islePlants(w); FLORA_OF.set(w, out); return out; } // (the rock planet: no plants but on its island, dressed as the marsh's; its rocks are its own: Planet.jsx RockCarpet)
  if (w.key === 'C') { const out = marshPlants(w); out.push(...islePlants(w)); FLORA_OF.set(w, out); return out; } // (the marsh world: grass, and trees round its opening's pond: user)
  // (The new world's, worked out in advance like this one's (scripts/bake.mjs), when the file has it.)
  if (w === WORLD_B && BAKED?.floraB) { const out = decodeFlora(BAKED.floraB); out.push(...islePlants(w)); FLORA_OF.set(w, out); return out; }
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
    if (w === WORLD_B) oceanIsles(out, w);
  } finally { PLANET.height = height; }
  out.push(...islePlants(w));
  FLORA_OF.set(w, out);
  return out;
}
/*
 * The marsh world's trees and shrubs (user): on the island in its opening and on the dry land round the
 * pond, MARSH_RING wide, planted as the first world's start is: about one tree to 70 m² (half leafy, half
 * tall, the odd stone pine) and a shrub to 12 m² (mostly the big leafy bushes, a quarter flowering), at
 * the sizes found there. Nowhere else: the rest is grass.
 */
const MARSH_RING = 18; // m of land round the pond's edge
const MARSH_DRY = 0.08; // m over the water at least
const SHORTER = 0.6; // (its trees: shorter than the start's, as the openings' islands' are: user)
function marshPlants(w) {
  const out = [], height = PLANET.height, P = w.portals[0], R = PLANET.radius, r = rng(7171);
  const at = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3();
  t1.crossVectors(P.u, Math.abs(P.u.y) < 0.9 ? Y : X).normalize(); t2.crossVectors(P.u, t1);
  const edge = (th) => Math.atan((P.lip * P.scale(th)) / P.rp) * R + 2; // (the pond's: world.js POOL_RIM)
  const trees = [], shrubs = [];
  PLANET.height = w.height;
  try {
    const reach = Math.atan((P.lip * 1.6) / P.rp) * R + 2 + MARSH_RING;
    for (let x = -reach; x <= reach; x += 1.5) for (let y = -reach; y <= reach; y += 1.5) {
      const d = at.copy(P.u).addScaledVector(t1, (x + (r() - 0.5) * 1.5) / R).addScaledVector(t2, (y + (r() - 0.5) * 1.5) / R).normalize().clone();
      const m = d.angleTo(P.u) * R, th = Math.atan2(d.dot(P.b), d.dot(P.a));
      const isle = P.across(d.clone().multiplyScalar(P.rp)) < P.isleAt(P.angle(d.clone().multiplyScalar(P.rp)));
      if (isle || m < edge(th) || m > edge(th) + MARSH_RING) continue; // (its island dressed as the far side's: islePlants)
      if (w.height(d) < SEA + MARSH_DRY || slopeAt(PLANET, d) > 0.45) continue;
      const u = r() * 30; // (a 2.25 m² cell: one in 31 has a tree, one in 5.3 a shrub)
      if (u < 1) {
        if (trees.some((t) => t.angleTo(d) * R < 4)) continue;
        const v = r(), kind = v < 0.45 ? 'broadleaf' : v < 0.9 ? 'tall' : 'stonePine';
        const scale = SHORTER * (kind === 'broadleaf' ? 0.66 + r() * 0.8 : kind === 'tall' ? 0.71 + r() * 0.6 : 0.86 + r() * 0.41);
        out.push(makeItem(kind, PLANET, d, r, scale)); trees.push(d);
      } else if (u < 1 + 5.6) {
        if (trees.some((t) => t.angleTo(d) * R < 1.6) || shrubs.some((t) => t.angleTo(d) * R < 1.2)) continue;
        r(); out.push(makeItem('bush', PLANET, d, r, 1 + r() * 1.6)); shrubs.push(d); // (no flowering ones: user)
      }
    }
    out.push(...stonePole(w, P.u.clone().negate(), r));
    // A small tree by the small opening (user), just past its pool's edge, on the highest ground round it.
    const Q = w.portals.find((o) => o.bare);
    if (Q) {
      const q = rng(7272), e = (th) => Math.atan((Q.lip * Q.scale(th)) / Q.rp) * R + 2;
      let best = null, bh = -Infinity;
      for (let i = 0; i < 48; i++) for (const out of [7, 9, 11]) {
        const th = (i / 48) * Math.PI * 2, m = (e(th) + out) / R;
        const d = Q.u.clone().addScaledVector(Q.a, Math.cos(th) * m).addScaledVector(Q.b, Math.sin(th) * m).normalize();
        const h = w.height(d);
        if (h > bh) { bh = h; best = d; }
      }
      out.push(makeItem('broadleaf', PLANET, best, q, SHORTER * 0.75));
    }
  } finally { PLANET.height = height; }
  return out;
}
/** An island dressed as the marsh (islePlants): its trees and shrubs, planted as round the marsh's pond. */
function marshIsle(P, w, r, out) {
  // (One tree and no shrubs (user 2026-12-26): on its highest ground, the little rise in its middle (world.js isleZ).)
  const SHORTER = 0.6; // (as marshPlants': written here, since this runs as the module loads, before that is set)
  let best = null, bh = -Infinity;
  for (let x = -40; x <= 40; x += 1) for (let y = -40; y <= 40; y += 1) {
    if (Math.hypot(x, y) > P.waist * 1.2) continue;
    const d = P.C.clone().addScaledVector(P.a, x).addScaledVector(P.b, y).normalize();
    if (P.across(d.clone().multiplyScalar(P.rp)) > 0.8 * P.isleAt(P.angle(d.clone().multiplyScalar(P.rp)))) continue;
    const h = w.height(d);
    if (h > bh) { bh = h; best = d; }
  }
  if (!best || bh < SEA) return;
  const v = r(), kind = v < 0.5 ? 'broadleaf' : 'tall';
  const it = makeItem(kind, PLANET, best, r, SHORTER * (kind === 'broadleaf' ? 0.9 + r() * 0.4 : 0.9 + r() * 0.3));
  it.isle = true;
  out.push(it);
}
/** An island dressed as the rock planet (islePlants): bare, littered with very dark stones, mostly small. */
function rockIsle(P, w, r, out) {
  const R = PLANET.radius;
  let land = 0;
  for (let x = -40; x < 40; x += 2) for (let y = -40; y < 40; y += 2) {
    const d = P.C.clone().addScaledVector(P.a, x).addScaledVector(P.b, y).normalize();
    if (P.across(d.clone().multiplyScalar(P.rp)) < P.isleAt(P.angle(d.clone().multiplyScalar(P.rp))) && w.height(d) > SEA - 0.5) land += 4;
  }
  const N = Math.round(land / 4);
  for (let k = 0, t = 0; k < N && t < N * 20; t++) {
    const th = r() * Math.PI * 2, rho = P.isleAt(th) * Math.sqrt(r());
    const d = P.C.clone().addScaledVector(P.a, Math.cos(th) * rho).addScaledVector(P.b, Math.sin(th) * rho).normalize();
    if (w.height(d) < SEA - 0.8) continue; // (on its land and its shallows)
    if (out.some((o) => o.isle && o.dir.angleTo(d) * R < 1.0)) continue;
    const size = r() < 0.12 ? 1.0 + r() * 1.1 : 0.25 + r() ** 1.5 * 0.6;
    const it = makeItem(r() < 0.3 ? 'shard' : 'boulder', PLANET, d, r, size);
    it.tint = 0.2 + 0.06 * r(); // (as the rock planet's: black)
    it.hue = 0;
    it.isle = true;
    it.ownColor = true; // (kept black in the new world too, not given its colours: Props.jsx Flora recolor)
    out.push(it);
    k++;
  }
}
/*
 * Stones, very dark grey, littered over the ground on the far side of the marsh planet from its opening
 * (user; once a pole of them): STONES_N within STONES_R of that point, thickest in the middle, mostly small,
 * now and then a big one; on land or in the shallows, never out in a clearing.
 */
const STONES_N = 60, STONES_R = 28; // stones; m
function stonePole(w, at, r) {
  const out = [], R = PLANET.radius;
  const t1 = new THREE.Vector3().crossVectors(at, Math.abs(at.y) < 0.9 ? Y : X).normalize(), t2 = new THREE.Vector3().crossVectors(at, t1);
  for (let k = 0, tries = 0; k < STONES_N && tries < STONES_N * 20; tries++) {
    const ang = r() * Math.PI * 2, dist = STONES_R * Math.pow(r(), 0.75);
    const d = at.clone().addScaledVector(t1, (Math.cos(ang) * dist) / R).addScaledVector(t2, (Math.sin(ang) * dist) / R).normalize();
    if (SEA - w.height(d) > 0.8) continue; // (not out in deep water)
    if (out.some((o) => o.dir.angleTo(d) * R < 1.2)) continue;
    const size = r() < 0.12 ? 1.1 + r() * 1.2 : 0.25 + r() ** 1.5 * 0.7;
    const it = makeItem(r() < 0.3 ? 'shard' : 'boulder', PLANET, d, r, size);
    it.tint = 0.22 + 0.08 * r(); // (very dark grey: user)
    it.hue = 0;
    out.push(it);
    k++;
  }
  return out;
}
const COLLIDERS_A = [...COLLIDERS];
/** World w's colliders (what COLLIDERS holds while the bird is there). */
export const collidersOf = (w) => (w === WORLD_A ? COLLIDERS_A : worldFlora(w).filter((it) => it.radius > 0.15));
onBirdWorld((w) => {
  COLLIDERS.length = 0;
  COLLIDERS.push(...collidersOf(w));
});

/*
 * Saved compactly (scripts/bake.mjs): each field for every item in turn. Directions to 1/32767 (3 mm
 * on the ground) and heights to the millimetre; sizes to 1/8000, angles to 1/65535 of a turn, tints and the like to a few parts in 100,000.
 */
// (Functions, not constants: FLORA is decoded above, before constants down here would be set.)
/**
 * The plants on the islands in the openings (user; world.js isleZ): a few trees, bushes round them
 * and stones by the water, each island planted for its size. Not saved in advance (scripts/bake.mjs
 * leaves out what's marked isle): there are few, and they're placed here in a moment.
 */
export function islePlants(w) {
  const out = [], height = PLANET.height;
  PLANET.height = w.height;
  try {
    w.portals.forEach((P, n) => {
      if (P.bare) return; // (no island)
      // (Each island dressed as the world on the other side of its opening (user 2026-12-26): the marsh's
      // trees and shrubs, the rock planet's dark stones, else the first or the new world's planting.)
      const look = isleLook(P), B = look !== 'A';
      const TREES = B ? ['broadleaf', 'broadleaf', 'stonePine'] : ['broadleaf', 'broadleaf', 'broadleaf']; // (user: only each world's own trees, those round the start; no palms; none of the tall ones)
      const r = rng(9100 + n);
      if (look === 'C') { marshIsle(P, w, r, out); return; }
      if (look === 'D') { rockIsle(P, w, r, out); return; }
      const spot = () => { // (a random spot on its land)
        for (let t = 0; t < 60; t++) {
          const th = r() * Math.PI * 2, rho = P.isleAt(th) * Math.sqrt(r());
          const d = P.C.clone().addScaledVector(P.a, Math.cos(th) * rho).addScaledVector(P.b, Math.sin(th) * rho).normalize();
          const h = w.height(d);
          if (h > SEA + 0.5 && slopeAt(PLANET, d) < 0.45) return { d, h };
        }
        return null;
      };
      let land = 0; // (its dry land, m²: from a grid over it)
      for (let x = -40; x < 40; x += 2) for (let y = -40; y < 40; y += 2) {
        const d = P.C.clone().addScaledVector(P.a, x).addScaledVector(P.b, y).normalize();
        if (P.across(d.clone().multiplyScalar(P.rp)) < P.waistAt(P.angle(d.clone().multiplyScalar(P.rp))) && w.height(d) > SEA + 0.5) land += 4;
      }
      const trees = [];
      const nTrees = Math.max(1, Math.min(3, Math.round(land / 70)));
      for (let i = 0, tries = 0; i < nTrees && tries < 40; tries++) {
        const s = spot();
        if (!s || trees.some((t) => t.dir.angleTo(s.d) * PLANET.radius < 5)) continue;
        const it = makeItem(TREES[Math.floor(r() * TREES.length)], PLANET, s.d, r, 0.5 + r() * 0.2); // (short: user)
        it.isle = true;
        trees.push(it); out.push(it); i++;
      }
      const nBush = 0; // (the garden's planting takes their place, as at the start: planetGarden.js isleGardens)
      for (let i = 0; i < nBush; i++) {
        const s = spot();
        if (!s || trees.some((t) => t.dir.angleTo(s.d) * PLANET.radius < 1.5)) continue;
        const it = makeItem(!B && r() < 0.4 ? 'flowerBush' : 'bush', PLANET, s.d, r, 0.6 + r() * 0.6);
        it.isle = true;
        out.push(it);
      }
      // Stones by the water: round its shore, a few big, some half in the sea.
      const nRock = B ? Math.round(land / 90) + 3 : 0; // (the old world's: all in one cluster, below)
      for (let i = 0, t = 0; i < nRock && t < 400; t++) {
        const th = r() * Math.PI * 2, rho = P.isleAt(th) * Math.sqrt(r());
        const d = P.C.clone().addScaledVector(P.a, Math.cos(th) * rho).addScaledVector(P.b, Math.sin(th) * rho).normalize();
        const h = w.height(d);
        if (h < SEA - 1.2 || h > SEA + 0.4) continue; // (by the water's edge)
        i++;
        const it = makeItem(B ? 'desertBoulder' : r() < 0.4 ? 'shard' : 'boulder', PLANET, d, r, 0.5 + r() ** 2 * 1.8);
        it.isle = true;
        out.push(it);
      }
      // White stones and pebbles (user 2026-12-26) on the islands leading to the new world: pebbles in
      // drifts along its beach (where no grass hides them), and white stones up on its land, big enough to
      // stand out of the grass.
      if (look === 'B') {
        const q = rng(9500 + n), at = (th, rho) => P.C.clone().addScaledVector(P.a, Math.cos(th) * rho).addScaledVector(P.b, Math.sin(th) * rho).normalize();
        const drifts = Array.from({ length: 5 }, () => [q() * Math.PI * 2, 0.25 + q() * 0.5]); // (where along the shore, and how far round it spreads)
        const near = (th) => drifts.some(([c, wd]) => Math.abs(Math.atan2(Math.sin(th - c), Math.cos(th - c))) < wd);
        const N = Math.round(land / 2);
        for (let i = 0, t = 0; i < N && t < N * 30; t++) {
          const th = q() * Math.PI * 2;
          if (!near(th) && q() > 0.15) continue; // (mostly in its drifts, a few strays)
          const d = at(th, P.isleAt(th) * (0.15 + 0.65 * q()));
          const h = w.height(d);
          if (h < SEA + 0.03 || h > SEA + 0.4) continue; // (the dry beach: out of the water (which hid them), up to where the grass starts)
          const it = makeItem(q() < 0.35 ? 'desertShard' : 'desertBoulder', PLANET, d, q, 0.1 + q() ** 2 * 0.25);
          it.tint = 1.9 + 0.3 * q(); it.white = true; // (white: Props.jsx)
          it.isle = true;
          out.push(it);
          i++;
        }
        const M = Math.max(3, Math.round(land / 25));
        for (let i = 0, t = 0; i < M && t < M * 30; t++) {
          const s = spot();
          if (!s || trees.some((tr) => tr.dir.angleTo(s.d) * PLANET.radius < 1.5)) continue;
          const it = makeItem(q() < 0.35 ? 'desertShard' : 'desertBoulder', PLANET, s.d, q, 0.35 + q() * 0.45);
          it.tint = 1.9 + 0.3 * q(); it.white = true; // (white: Props.jsx)
          it.isle = true;
          out.push(it);
          i++;
        }
      }
      // The old world's: its boulders and stones in one cluster just off the middle of its land (user),
      // big ones in the middle leaning together, smaller round them; their own random numbers.
      if (!B) {
        const q = rng(9300 + n);
        const top = new THREE.Vector3(); // (the middle of its dry land)
        for (let x = -30; x <= 30; x += 1) for (let y = -30; y <= 30; y += 1) {
          if (Math.hypot(x, y) > 0.8 * P.isleAt(Math.atan2(y, x))) continue; // (on the island, not the pond's shore)
          const d = P.C.clone().addScaledVector(P.a, x).addScaledVector(P.b, y).normalize();
          if (w.height(d) > SEA + 0.5) top.add(d);
        }
        top.normalize();
        const t1 = new THREE.Vector3().crossVectors(top, P.a).normalize(), t2 = new THREE.Vector3().crossVectors(top, t1);
        const at = (ang, dist) => top.clone().addScaledVector(t1, (Math.cos(ang) * dist) / PLANET.radius).addScaledVector(t2, (Math.sin(ang) * dist) / PLANET.radius).normalize();
        let mid = null; // (2-3 m off the middle, clear of the trees)
        for (let t = 0; t < 40 && !mid; t++) { const c = at(q() * Math.PI * 2, 2 + q()); if (!trees.some((tr) => tr.dir.angleTo(c) * PLANET.radius < 3.5)) mid = c; }
        mid = mid || at(0, 2.5);
        const u1 = new THREE.Vector3().crossVectors(mid, P.a).normalize(), u2 = new THREE.Vector3().crossVectors(mid, u1);
        const ROCKS = [[0, 0, 'boulder', 0.8], [2.9, 0.4, 'boulder', 0.6], [2.7, 2.6, 'shard', 0.65], [4.3, 1.5, 'boulder', 0.32], [3.9, 3.9, 'boulder', 0.28], [3.9, 5.2, 'shard', 0.26], [2.9, 4.6, 'boulder', 0.22], [5.0, 0.9, 'boulder', 0.18], [5.2, 2.2, 'boulder', 0.15]];
        // (Sizes here x1.9: a boulder of size 1 is about 1.5 m across; they lean on one another.)
        for (const [dist, ang, kind, size] of ROCKS) {
          const a2 = ang + q() * 0.4, r2 = dist * (0.9 + q() * 0.2);
          const d = mid.clone().addScaledVector(u1, (Math.cos(a2) * r2) / PLANET.radius).addScaledVector(u2, (Math.sin(a2) * r2) / PLANET.radius).normalize();
          const it = makeItem(kind, PLANET, d, q, 1.9 * size * (0.9 + q() * 0.2));
          it.isle = true;
          out.push(it);
        }
        // One large shrub nestled against the rocks (user).
        {
          const a2 = -1.1, r2 = 3.3;
          const d = mid.clone().addScaledVector(u1, (Math.cos(a2) * r2) / PLANET.radius).addScaledVector(u2, (Math.sin(a2) * r2) / PLANET.radius).normalize();
          const it = makeItem('bush', PLANET, d, q, 1.9 + q() * 0.3);
          it.isle = true;
          out.push(it);
        }
      }
    });
  } finally { PLANET.height = height; }
  return out;
}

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
