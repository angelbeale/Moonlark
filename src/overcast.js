// The rock planet's overcast (user 2026-12-26): its sky all cloud, the game's own puffs (PuffClouds.jsx
// DECK), open over its islands. deckCover: how much of the sky that hides at a point, for the light (Sky.jsx).
import * as THREE from 'three';
import { PLANET, SEA, WORLD_D, SUN_DIR } from './world.js';

/** Its breaks (user 2026-12-26: more of them): 1 under unbroken cloud, 0 in a break (PuffClouds.jsx sets it: they drift with the wind). */
export const DECK = { breakAt: () => 1 };
/** The sun's clearing (user 2026-12-26: its rays evaporate the clouds in an aperture, fading with distance from it): rad from the point under the sun, clear inside SUN_CLEAR[0], whole again by SUN_CLEAR[1]. */
export const SUN_CLEAR = [0.2, 1.0];
export const DECK_BASE = 47; // m over the planet's radius: the cloud bases (PuffClouds BASE_LOW)
const HOLE_K = 1.7; // a hole's radius: this many times its island's
export const DECK_HAZE = new THREE.Color('#1d3540'); // (linear) the air under it: dark teal
export const DECK_LIGHT = new THREE.Color('#6f93a6'); // the sky light under it: cool, moonlit

let HOLES = null; // (each island's: its middle and angular radius, the widest of its outline)
export const deckHoles = () => (HOLES ??= WORLD_D.portals.filter((P) => !P.bare).map((P) => {
  let r = 0; for (let i = 0; i < 12; i++) r = Math.max(r, P.isleAt((i / 12) * Math.PI * 2));
  return { u: P.u.clone().normalize(), r: (HOLE_K * r) / PLANET.radius };
}));
const _up = new THREE.Vector3();

/** How much of the sky the overcast hides at pos (0 … 1): all of it, but under a hole and above the clouds. */
export function deckCover(pos) {
  const r = pos.length(), up = _up.copy(pos).divideScalar(r);
  let open = 0;
  for (const h of deckHoles()) open = Math.max(open, 1 - THREE.MathUtils.smoothstep(up.angleTo(h.u), h.r * 0.45, h.r * 1.65));
  const above = THREE.MathUtils.smoothstep(r - PLANET.radius, DECK_BASE + 10, DECK_BASE + 40);
  const sun = THREE.MathUtils.smoothstep(up.angleTo(SUN_DIR), SUN_CLEAR[0], SUN_CLEAR[1]);
  return (1 - open) * (1 - above) * sun * DECK.breakAt(up);
}
