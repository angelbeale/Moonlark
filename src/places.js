// Spots on the planet chosen by hand (directions from its centre): shared by the crocodiles, the
// planting and the planet's own plant list.
import * as THREE from 'three';
import { PLANET } from './world.js';
import { T, ISLAND_SCALE } from './island.js';

// The hunter starts here, chosen by the user: on land, about 50 m from the bird's start (17 m from
// the giant's pond, which it never enters); it sets off after the bird on foot.
export const HUNTER_START = new THREE.Vector3(0.80024, 0.47435, 0.36689).normalize();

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
