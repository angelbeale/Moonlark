// Where trees, bushes and rocks go. Placement follows the terrain: palms on beaches, mixed
// broadleaf/birch/conifer forest in the lowlands (denser in forest patches), conifers, pines and
// dead snags higher up, bare rock on steep and alpine ground, and boulders on the moon.
import * as THREE from 'three';
import { PLANET, MOON, SEA, rng, randomUnit } from './world.js';

/** variants: how many distinct shapes are generated; collide: trunk/rock radius at scale 1 (0 = walk through). */
export const SPECIES = {
  conifer: { variants: 3, collide: 0.3 },
  broadleaf: { variants: 3, collide: 0.38 },
  birch: { variants: 3, collide: 0.2 },
  pine: { variants: 2, collide: 0.28 },
  palm: { variants: 2, collide: 0.25 },
  kelp: { variants: 3, collide: 0 },
  coral: { variants: 4, collide: 0 },
  dead: { variants: 2, collide: 0.25 },
  bush: { variants: 3, collide: 0 },
  flowerBush: { variants: 3, collide: 0 },
  boulder: { variants: 4, collide: 0.8 },
  shard: { variants: 4, collide: 0.7 },
  moonRock: { variants: 4, collide: 0.8 },
  glowshroom: { variants: 4, collide: 0 }, // little clusters of glowing mushrooms
  glowcap: { variants: 4, collide: 0.22 }, // tall glowing mushrooms in deep forest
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

/** Large-scale patchiness: where forests are thick (1) or sparse (0). */
const forestNoise = (d) => {
  const n = Math.sin(d.x * 5.1 + 1.7) * Math.sin(d.y * 4.3 + 0.4) + 0.6 * Math.sin(d.z * 7.7 + d.x * 3.1 + 2.2);
  return THREE.MathUtils.clamp(0.5 + n * 0.45, 0, 1);
};

const SINK = { conifer: 0.15, broadleaf: 0.15, birch: 0.12, pine: 0.15, palm: 0.1, kelp: 0.1, coral: 0.12, dead: 0.15, bush: 0.15, flowerBush: 0.15, boulder: 0.32, shard: 0.3, moonRock: 0.35, glowshroom: 0.03, glowcap: 0.06 };
const ROCKS = new Set(['boulder', 'shard', 'moonRock']);

function makeItem(species, body, d, r, scale) {
  const isRock = ROCKS.has(species);
  const h = body.height(d);
  const sx = isRock ? 0.75 + r() * 0.5 : 1;
  const sy = isRock ? 0.6 + r() * 0.5 : 0.85 + r() * 0.35;
  const sz = isRock ? 0.75 + r() * 0.5 : 1;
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
    radius: SPECIES[species].collide * scale * (isRock ? Math.max(sx, sz) : 1),
    height: isRock ? scale * sy * 0.75 : scale * sy * 5, // how tall it is for collisions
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
  const MAX = { tree: 1150, bush: 750, rock: 520, waterRock: 320, kelp: 420, coral: 260 };
  const pick = (table) => {
    let u = r();
    for (const [name, p] of table) if ((u -= p) <= 0) return name;
    return table[table.length - 1][0];
  };
  const addRock = (d, steep) => {
    const species = steep || r() < 0.35 ? 'shard' : 'boulder';
    const scale = 0.35 + r() ** 2.2 * 2.6;
    out.push(makeItem(species, PLANET, d, r, scale));
    if (scale > 1.3) scatterPebbles(out, PLANET, d, r, scale, species);
    count.rock++;
  };

  for (let i = 0; i < 70000; i++) {
    const d = randomUnit(r);
    const h = PLANET.height(d);
    // Under the sea: boulders (big ones break the surface), kelp in deeper water, coral in the shallows.
    if (h < SEA - 0.3) {
      const depth = SEA - h;
      const u = r();
      if (u < 0.035 && count.waterRock < MAX.waterRock) {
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
      if (u < 0.09 && count.rock < MAX.rock) addRock(d, slope > 0.55);
      else if (u < 0.1 && h > 9 && slope < 0.4 && count.tree < MAX.tree) {
        out.push(makeItem('dead', PLANET, d, r, 0.7 + r() * 0.4));
        count.tree++;
      }
      continue;
    }

    // Beaches: palms, a few shrubs and stones.
    if (h < SEA + 1.1) {
      if (slope < 0.35 && u < 0.1 && count.tree < MAX.tree) {
        out.push(makeItem('palm', PLANET, d, r, 0.8 + r() * 0.45));
        count.tree++;
      } else if (u < 0.13 && count.bush < MAX.bush) {
        out.push(makeItem('bush', PLANET, d, r, 0.5 + r() * 0.6));
        count.bush++;
      } else if (u < 0.14 && count.rock < MAX.rock) addRock(d, false);
      continue;
    }

    const lowland = h < 4.8;
    const forest = THREE.MathUtils.smoothstep(f, 0.35, 0.8);
    const treeDensity = (lowland ? 0.05 + 0.3 * forest : 0.03 + 0.14 * forest) * (1 - slope);
    if (u < treeDensity && count.tree < MAX.tree) {
      const species = lowland
        ? pick([['broadleaf', 0.4], ['birch', 0.2], ['conifer', 0.25], ['pine', 0.15]])
        : pick([['conifer', 0.6], ['pine', 0.34], ['dead', 0.06]]);
      const scale = { broadleaf: 0.8 + r() * 0.5, birch: 0.8 + r() * 0.4, conifer: 0.75 + r() * 0.6, pine: 0.85 + r() * 0.45, dead: 0.7 + r() * 0.4 }[species];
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
  return out;
}

function generateMoon() {
  const r = rng(77);
  const out = [];
  for (let i = 0; i < 260; i++) {
    const d = randomUnit(r);
    const scale = 0.3 + r() ** 2.5 * 2.6;
    out.push(makeItem('moonRock', MOON, d, r, scale));
    if (scale > 1.2) scatterPebbles(out, MOON, d, r, scale, 'moonRock');
  }
  return out;
}

/** Glowing mushrooms: clusters on the forest floor, tall glowcaps where the forest is deepest. */
function generateGlow() {
  const r = rng(555);
  const out = [];
  let small = 0;
  let tall = 0;
  for (let i = 0; i < 60000 && (small < 520 || tall < 80); i++) {
    const d = randomUnit(r);
    const h = PLANET.height(d);
    if (h < SEA + 1.1 || h > 8) continue;
    const slope = slopeAt(PLANET, d);
    if (slope > 0.45) continue;
    const f = forestNoise(d);
    const u = r();
    if (f > 0.68 && u < 0.05 && tall < 80) {
      out.push(makeItem('glowcap', PLANET, d, r, 0.9 + r() * 0.7));
      tall++;
    } else if (f > 0.45 && u < 0.12 + 0.25 * f && small < 520) {
      out.push(makeItem('glowshroom', PLANET, d, r, 0.7 + r() * 0.9));
      small++;
    }
  }
  return out;
}

export const FLORA = [...generatePlanet(), ...generateMoon(), ...generateGlow()];
export { forestNoise };

/** Things you bump into: tree trunks and sizeable rocks. */
export const COLLIDERS = FLORA.filter((it) => it.radius > 0.15);
