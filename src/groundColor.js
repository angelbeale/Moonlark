// The planet's ground colour (Planet.jsx draws the terrain with it; the grass takes the colour
// under each tuft from it). No React here, so scripts/bake.mjs can run it under Node.
import * as THREE from 'three';
import { zones } from './canopy.js';
import { SEA, shoreType, WORLD_B } from './world.js';
import { clusters } from './clusters.js';

export const C = {
  // Volcanic shores: grey and black sand, darker where wet, a dark seabed under deep water.
  seabed: new THREE.Color('#2c2b2a'),
  wetSand: new THREE.Color('#3a3835'),
  sand: new THREE.Color('#827e77'),
  grass: new THREE.Color('#5f8743'),
  grassDry: new THREE.Color('#9b9a64'),
  forest: new THREE.Color('#3e6235'),
  rock: new THREE.Color('#77706a'),
  rockDark: new THREE.Color('#57524d'),
  // Zones (from the floating island): meadow under the planting, pale walkways, arid sand.
  meadow: new THREE.Color('#76803f'),
  path: new THREE.Color('#e6d9bb'),
  desert: new THREE.Color('#d8c18c'),
  desertDark: new THREE.Color('#b99d6c'),
  moonLow: new THREE.Color('#4a4a4f'),
  moonMid: new THREE.Color('#626267'),
  moonHigh: new THREE.Color('#7a7a7f'),
};

export const sm = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);

/** Cheap smooth noise from a direction, for colour variation (0..1). */
const colorNoise = (d, f) =>
  0.5 + 0.25 * Math.sin(d.x * f + 1.3) * Math.cos(d.y * f * 1.1 + 0.7) + 0.25 * Math.sin(d.z * f * 0.9 + d.x * f * 0.5);

/** Planet ground colour from height, slope (0 flat … 1 cliff) and position. */
function groundColor(C, out, h, slope, d) {
  const n = colorNoise(d, 23);
  const n2 = colorNoise(d, 61);
  // Vegetation: lush in the lowlands, drier higher up, patches of darker forest floor.
  out.copy(C.grass).lerp(C.forest, sm(0.45, 0.75, n) * 0.8).lerp(C.grassDry, sm(4, 8, h) * 0.7 + n2 * 0.15);
  // Zones: meadow green under the planting, sand on arid ground, pale bare walkways.
  const z = zones(d);
  out.lerp(C.meadow, z.green * 0.6);
  out.lerp(C.desert.clone().lerp(C.desertDark, n2), z.arid * 0.9);
  out.lerp(C.path, z.path * 0.9);
  // Beaches and the seabed.
  // Grey sand (no sand on vegetated shores).
  // Sandy ground near the sea (desert running down to the water too) turns to it.
  const shoreSand = Math.max(1 - sm(SEA + 0.6, SEA + 1.6, h), z.arid * (1 - sm(SEA + 1.5, SEA + 3.5, h)));
  out.lerp(C.sand.clone().multiplyScalar(0.9 + 0.2 * n2), shoreSand * (1 - 0.85 * z.veg)); // grey sand, a little patchy (no black)
  out.lerp(C.wetSand, 1 - sm(SEA - 0.2, SEA + 0.35, h));
  out.multiplyScalar(1 - 0.22 * (1 - sm(SEA - 0.05, SEA + 0.25, h)) * sm(SEA - 0.6, SEA - 0.05, h)); // damp band at the waterline
  out.lerp(C.seabed, 1 - sm(SEA - 2.5, SEA - 0.3, h));
  // Steep ground is bare rock.
  const rock = sm(0.12, 0.28, slope) * sm(SEA + 0.2, SEA + 1.2, h);
  out.lerp(C.rock.clone().lerp(C.rockDark, n2), rock);
  // Cliff shores: grey rock from below the water up to the cliff top, in rough bands.
  const cliff = shoreType(d).cliff * sm(-2.5, -0.5, h) * Math.max(sm(0.1, 0.3, slope), 1 - sm(0.8, 2.0, h)); // on the steep faces, grass on ledges and tops
  out.lerp(C.rock.clone().lerp(C.rockDark, 0.3 + 0.5 * n2 + 0.2 * Math.sin(h * 5.3 + n * 4)), cliff);
  // High ground: weathered rock and scree showing through thin grass.
  out.lerp(C.rock.clone().lerp(C.grassDry, 0.35 + 0.3 * n), sm(8, 10.5, h + n * 1.5) * 0.75);
  return out;
}
export const planetColor = (out, h, slope, d) => groundColor(C, out, h, slope, d);
/**
 * The old world's islands (in the openings): their land the grass's own green (user), running on
 * under the shallows like a marsh's, fading to the sea floor's own colour below.
 */
const ISLE_GREEN = C.grassDry; // (the ground under the start's grass, measured: its blades are the same straw colours, so they blend (user))
export const isleColor = (out, h, slope, d) => planetColor(out, h, slope, d).lerp(ISLE_GREEN, sm(SEA - 3.6, SEA + 0.2, h) * (1 - sm(0.6, 0.9, slope)));

/*
 * The new world's ground (user): green grass, beige and eggshell-white soil and sand, white rock,
 * and pale sand under the water (the sea shows turquoise over it).
 */
export const C_B = {
  ...C,
  // (The desert palette of the user's picture: pale warm sand, peach-tan granite, dusty sage.)
  seabed: new THREE.Color('#a89478'),
  wetSand: new THREE.Color('#c4ae8a'),
  sand: new THREE.Color('#dcc8a6'),
  grass: new THREE.Color('#7a8459'),
  grassDry: new THREE.Color('#a79c6a'),
  forest: new THREE.Color('#56603f'),
  rock: new THREE.Color('#d9b48f'),
  rockDark: new THREE.Color('#b48d6a'),
  meadow: new THREE.Color('#808a5c'),
  path: new THREE.Color('#e3d3b4'),
  desert: new THREE.Color('#d8c3a0'),
  desertDark: new THREE.Color('#c2a882'),
};
/** The new world's cluster green (the first moon's clearing: island.js CLEARING) and its sand (its rocks' colour). */
export const GREEN_B = new THREE.Color('#7a8459'); // (now the picture's dusty sage: user)
export const SAND_B = new THREE.Color('#d8c3a0');
const landB = new THREE.Color();
export function planetColorB(out, h, slope, d) {
  groundColor(C_B, out, h, slope, d);
  // Dry land, cliffs too (no bare earth there: user): green in the clusters, sand everywhere else (user).
  const land = sm(SEA + 0.15, SEA + 0.7, h);
  if (land <= 0) return out;
  landB.copy(SAND_B).multiplyScalar(0.94 + 0.1 * colorNoise(d, 37)).lerp(GREEN_B, clusters(WORLD_B).at(d));
  return out.lerp(landB, land);
}

/*
 * The marsh world's ground (world.js WORLD_C, a test: user): under the shallow water, pale grey-tan
 * marl (the Everglades' limy mud), and the same on the islands (no line at the shore: user); darker
 * peat down in the clearings and the opening's pool.
 */
export const MARL = new THREE.Color('#948b6e'); // (the marsh's grass grows in its colour: grassPlaces.js, Planet.jsx)
const PEAT = new THREE.Color('#3b3326'); // (the same on the islands as under the shallows: no line at the shore, user)
/*
 * What the marsh's grass grows from, as seen (user: blend as the first world's does, where each blade
 * starts in the colour of what's under it): on land the ground; in the water the water as it looks,
 * tea-brown over the marl, more of it the deeper (WATER_SEEN by IN_WATER m). The blades (Grass.jsx aGround),
 * and the grass painted on the water far off (Planet.jsx marshFarGLSL), both use it.
 */
export const WATER_SEEN = new THREE.Color(0.11, 0.09, 0.045);
export const IN_WATER = [0.05, 1.0], WATER_SHARE = 0.8; // m; how much of the water's colour at most
export function marshGrassRoot(out, h, slope, d) {
  planetColorC(out, Math.max(h, SEA), slope, d);
  return out.lerp(WATER_SEEN, WATER_SHARE * sm(IN_WATER[0], IN_WATER[1], SEA - h));
}
export function planetColorC(out, h, slope, d) {
  const n = 0.9 + 0.2 * colorNoise(d, 41);
  out.copy(MARL).lerp(PEAT, sm(SEA - 1.0, SEA - 2.2, h)).multiplyScalar(n);
  return out;
}
