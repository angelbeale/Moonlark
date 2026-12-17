// Spots on the planet chosen by hand (directions from its centre): shared by the crocodiles, the
// planting and the planet's own plant list.
import * as THREE from 'three';
import { PLANET } from './world.js';
import { T, ISLAND_SCALE } from './island.js';

// The hunter starts here, chosen by the user (moved 2026-12-17 with the P key; it was
// (0.82295, 0.48992, 0.28763)): about 36 m from the bird's
// start, facing it (see Crocodiles.jsx); it sets off after the bird on foot.
export const HUNTER_START = new THREE.Vector3(0.84822, 0.48433, 0.21435).normalize();
// The guards, crocodiles posted by the user on land well away from water: each keeps to its post and
// hunts the bird whenever the bird is within GUARD_RANGE
// of the guard itself (a circle that moves with it), for as long as the bird stays that close; when
// the bird gets away, it goes back to its post. The first is on the far side of the planet; the
// second about 51 m from the bird's start.
export const GUARD_POSTS = [
  new THREE.Vector3(-0.92263, 0.30284, 0.23885).normalize(),
  new THREE.Vector3(0.9622, 0.12459, 0.24216).normalize(),
];
export const GUARD_RANGE = 50; // m, across the ground from the guard, wherever it is

// A firefly swarm placed by the user (Glow.jsx), in the garden near the bird's start: like the
// planet's others, but out whenever it's raining there, by day too, as well as at night.
export const RAIN_FIREFLIES = new THREE.Vector3(0.87866, 0.47183, 0.07303).normalize();

// Garden plants taken out by the user (planetGarden.js): the plant set out nearest each spot.
export const GARDEN_REMOVED = [
  new THREE.Vector3(0.87911, 0.43144, -0.20257).normalize(), // a column shrub 7 m from the bird's start
];

// The garden's walkway runs from here (the hunter's earlier start, 50 m out) to the bird's start:
// kept as it was when the user approved the garden, so the planting stays the same.
export const GARDEN_WAY_FROM = new THREE.Vector3(0.80024, 0.47435, 0.36689).normalize();

/*
 * The garden: a planting in the moon's style (see planetGarden.js), round a spot the user chose
 * near the bird's start. Its shape is the moon's planting zone (island.js, T.green), at the moon's
 * size: worked out in the study's units, ISLAND_SCALE metres each, on a frame laid flat on the
 * planet at the spot.
 */
export const GARDEN_SPOT = new THREE.Vector3(0.91678, 0.39814, 0.03155).normalize();
export const GARDEN_E1 = new THREE.Vector3(0, 1, 0).cross(GARDEN_SPOT).normalize();
export const GARDEN_E2 = new THREE.Vector3().crossVectors(GARDEN_SPOT, GARDEN_E1);
const M = PLANET.radius / ISLAND_SCALE; // (study units per radian round the planet)

/** A direction on the planet, as study-unit coordinates on the garden's frame (x along its length). */
export function gardenXZ(dir) {
  const s = dir.dot(GARDEN_SPOT);
  return [Math.atan2(dir.dot(GARDEN_E1), s) * M, Math.atan2(dir.dot(GARDEN_E2), s) * M];
}
/** ...and back: the direction at study-unit coordinates (x, z) on the garden's frame. */
export function gardenDir(x, z, out = new THREE.Vector3()) {
  return out.copy(GARDEN_SPOT).addScaledVector(GARDEN_E1, Math.tan(x / M)).addScaledVector(GARDEN_E2, Math.tan(z / M)).normalize();
}

/** How much a spot (study units on the garden's frame) belongs to the planting: the moon's zone, without its path. */
export function gardenGreen(x, z) {
  const mound = Math.exp(-(x ** 2 / 30 + z ** 2 / 8));
  const g = T.smooth(0.25, 0.5, mound + 0.35 * T.fbm(x * 0.18 + 5, z * 0.18));
  return g * T.smooth(1.25, 1, Math.hypot(x / 7.5, z / 4.5)); // (no stray patches far off)
}
/** The same, for a direction on the planet (0 well away from the garden). */
export function gardenGreenAt(dir) {
  if (dir.dot(GARDEN_SPOT) < 0.9) return 0;
  const [x, z] = gardenXZ(dir);
  return gardenGreen(x, z);
}
