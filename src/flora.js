// Where trees, bushes and rocks go. Placement follows the terrain: palms on beaches, mixed
// broadleaf/birch/pine forest in the lowlands (denser in forest patches), pines, birches and
// dead snags higher up, bare rock on steep and alpine ground, and boulders on the moon.
import * as THREE from 'three';
import { PLANET, SEA, rng, randomUnit, shoreType } from './world.js';
import { forestNoise, canopyMask, zones } from './canopy.js';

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
  desertBoulder: { variants: 4, collide: 0.8 }, // bare, sand-coloured stones (no moss)
  desertShard: { variants: 4, collide: 0.7 },
  crag: { variants: 5, collide: 0 }, // stacked stone columns on sparse ground (each column collides on its own)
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


const SINK = { spreader: 0.2, broadleaf: 0.15, birch: 0.12, pine: 0.15, palm: 0.1, kelp: 0.1, coral: 0.12, dead: 0.15, bush: 0.15, flowerBush: 0.15, boulder: 0.32, shard: 0.3, moonRock: 0.35, giant: 0.25, savanna: 0.15, twig: 0.1, tall: 0.22, desertBoulder: 0.32, desertShard: 0.3, crag: 0.5 };
const TREE_HEIGHT = { broadleaf: 12, birch: 14, pine: 18, spreader: 15, giant: 28, savanna: 9, twig: 2, tall: 24 };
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
  // Half the leafy trees grow tall, like the old forest's tallest.
  return kept.map((item) => (item.species === 'broadleaf' && thin() < 0.5 ? makeItem('tall', PLANET, item.dir, thin, 0.8 + thin() * 0.35) : item));
}

const ISLAND_KINDS = new Set(['broadleaf', 'tall', 'savanna', 'twig', 'bush', 'flowerBush', 'boulder', 'shard', 'desertBoulder', 'desertShard', 'moonRock']);
const TREE_KINDS = new Set(['broadleaf', 'savanna']);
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
        out.push(makeItem(r() < 0.25 ? 'flowerBush' : 'bush', PLANET, d, r, 1.0 + r() * 0.8));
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

/*
 * Crags: clusters of tall, blocky stone columns, stacked in segments, with broken blocks fallen
 * round the foot. Only on sparse ground (no forest, no planted shore), in small groups.
 * The layout of each variant (metres, y up) is shared by its geometry (Props.jsx) and its colliders.
 */
export const CRAG_LAYOUTS = Array.from({ length: SPECIES.crag.variants }, (_, v) => {
  const r = rng(9100 + v * 31);
  const cols = [];
  const n = 4 + Math.floor(r() * 5);
  for (let i = 0; i < n * 8 && cols.length < n; i++) {
    const a = r() * Math.PI * 2;
    const rad = cols.length ? 0.7 + r() * 2.1 : 0;
    const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    const w = 0.45 + r() * 0.4, d = 0.45 + r() * 0.4; // half widths
    if (cols.some((c) => Math.hypot(c.x - x, c.z - z) < (Math.max(c.w, c.d) + Math.max(w, d)) * 0.85)) continue;
    const h = 1.5 + (2.5 + r() * 5) * (1 - rad / 4.2); // tallest in the middle
    cols.push({ x, z, w, d, h });
  }
  const fallen = [];
  const m = 3 + Math.floor(r() * 5);
  for (let i = 0; i < m; i++) {
    const a = r() * Math.PI * 2;
    const rad = 2.6 + r() * 1.6;
    fallen.push({ x: Math.cos(a) * rad, z: Math.sin(a) * rad, s: 0.25 + r() ** 1.5 * 0.6 });
  }
  return { cols, fallen, top: Math.max(...cols.map((c) => c.h)) };
});

const cragGround = (d) => {
  const h = PLANET.height(d);
  if (h < SEA + 1.6) return false;
  if (h < ZONE_TOP + 1 && zones(d).arid < 0.35) return false; // sparse: arid ground, or the bare heights
  if (canopyMask(d) > 0.05) return false;
  return slopeAt(PLANET, d) < 0.32;
};

function placeCrags() {
  const r = rng(6161);
  const R = PLANET.radius;
  const centres = [];
  for (let i = 0; i < 30000 && centres.length < 14; i++) {
    const d = randomUnit(r);
    if (cragGround(d) && !centres.some((c) => c.angleTo(d) < 30 / R)) centres.push(d);
  }
  const crags = [];
  const qa = new THREE.Quaternion(), qt = new THREE.Quaternion(), off = new THREE.Vector3();
  for (const c of centres) {
    const [t1, t2] = tangents(c);
    const want = 1 + Math.floor(r() * 3.5);
    for (let k = 0, placed = 0; k < 40 && placed < want; k++) {
      const a = r() * Math.PI * 2, dist = (placed ? 6 + r() * 10 : 0) / R;
      const d = c.clone().addScaledVector(t1, Math.cos(a) * dist).addScaledVector(t2, Math.sin(a) * dist).normalize();
      if (!cragGround(d) || crags.some((o) => o.dir.angleTo(d) < (4.2 * (o.scale.x + 1)) / R)) continue;
      const s = 0.75 + r() * 0.55, sy = s * (0.85 + r() * 0.35);
      const variant = Math.floor(r() * SPECIES.crag.variants);
      const lay = CRAG_LAYOUTS[variant];
      const h = PLANET.height(d);
      const it = {
        species: 'crag', variant, body: PLANET, dir: d,
        base: d.clone().multiplyScalar(R + h),
        scale: new THREE.Vector3(s, sy, s),
        sink: s * (0.35 + slopeAt(PLANET, d) * 4),
        twist: r() * Math.PI * 2,
        lean: 0.05 * (r() * 2 - 1), leanAxis: r() * Math.PI * 2,
        tint: 0.88 + r() * 0.2, hue: (r() - 0.5) * 0.02,
        radius: 0, height: lay.top * sy,
        footprint: 4.3 * s,
      };
      // One collider per column (and per sizeable fallen block), where the instance puts it.
      qa.setFromUnitVectors(Y, d).multiply(qt.setFromAxisAngle(Y, it.twist));
      const foot = it.base.clone().addScaledVector(d, -it.sink);
      const colliders = [
        ...lay.cols.map((col) => ({ x: col.x, z: col.z, rad: Math.max(col.w, col.d) * 0.95, top: col.h })),
        ...lay.fallen.filter((f) => f.s > 0.45).map((f) => ({ x: f.x, z: f.z, rad: f.s, top: f.s * 1.2 })),
      ].map((p) => ({
        body: PLANET,
        base: off.set(p.x * s, 0, p.z * s).applyQuaternion(qa).add(foot).clone(),
        radius: p.rad * s,
        height: p.top * sy,
      }));
      it.colliders = colliders;
      crags.push(it);
      placed++;
    }
  }
  return crags;
}

const CRAGS = placeCrags();
export const FLORA = generatePlanet()
  // nothing grows inside a crag's footprint
  .filter((it) => !CRAGS.some((c) => it.dir.angleTo(c.dir) * PLANET.radius < c.footprint))
  .concat(CRAGS); // the island moon's plants are its own (see IslandPlants.jsx)
export { forestNoise, slopeAt };

/** Things you bump into: tree trunks and sizeable rocks. */
export const COLLIDERS = FLORA.filter((it) => it.radius > 0.15).concat(CRAGS.flatMap((c) => c.colliders));
