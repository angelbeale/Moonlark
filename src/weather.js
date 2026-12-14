// Weather: a small zone round the planet's north pole is always overcast and raining. `rain` is
// how far the camera is into it (0 outside, 1 well inside and near the ground), worked out each
// frame by the sky (Sky.jsx) and read by the rain itself (Rain.jsx).
import * as THREE from 'three';
import { PLANET_RADIUS, SEA } from './world.js';

export const RAIN_POLE = new THREE.Vector3(0, 1, 0); // the planet's north pole
export const RAIN_INNER = 0.3; // rad from the pole: full rain inside this (about 30 m of ground)
export const RAIN_OUTER = 0.44; // rad: none beyond this
export const RAIN_TOP = 140; // m above the sea: fading from about half this, gone by it

export const WEATHER = { rain: 0, light: 1, mist: new THREE.Color() }; // mist: the haze colour there (linear), set by the sky

/** How far the camera at `pos` is into the rain (0 … 1). */
export function rainAt(pos) {
  const r = pos.length();
  const toPole = Math.acos(THREE.MathUtils.clamp(pos.dot(RAIN_POLE) / r, -1, 1));
  const zone = 1 - THREE.MathUtils.smoothstep(toPole, RAIN_INNER, RAIN_OUTER);
  const alt = r - (PLANET_RADIUS + SEA);
  return zone * (1 - THREE.MathUtils.smoothstep(alt, RAIN_TOP * 0.45, RAIN_TOP));
}
