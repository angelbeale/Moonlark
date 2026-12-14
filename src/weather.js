// Weather: a small zone, wandering slowly over the planet, is always overcast and raining. `rain` is
// how far the camera is into it (0 outside, 1 well inside and near the ground), worked out each
// frame by the sky (Sky.jsx) and read by the rain itself (Rain.jsx).
import * as THREE from 'three';
import { PLANET_RADIUS, SEA } from './world.js';

export const RAIN_CENTRE = new THREE.Vector3(0, 1, 0); // where the rain is now (unit direction; see rainCentreAt)
export const RAIN_INNER = 0.6; // rad from its centre: full rain inside this (about 60 m of ground)
export const RAIN_OUTER = 0.88; // rad: none beyond this
export const RAIN_TOP = 100; // m above the sea: the cloud tops. Overcast fades from the cloud base (45 m) to here
export const RAIN_BASE = 45; // m above the sea: the cloud base, where the drops start (none above it)

export const WEATHER = { rain: 0, light: 1, flash: 0, mist: new THREE.Color() }; // mist: the haze colour there (linear), set by the sky
if (typeof window !== 'undefined') window.weather = WEATHER; // (for tests)

/**
 * The rain's centre at game time t (s): it drifts east about 0.4 m/s across the ground, its latitude
 * swaying between about 60° N and 60° S, at rates that never quite repeat.
 */
export function rainCentreAt(t, out = RAIN_CENTRE) {
  return wander(t, out).applyQuaternion(PATH_TURN);
}
function wander(t, out) {
  const lat = 1.05 * Math.sin(t * 0.0021 + 1.2) * (0.75 + 0.25 * Math.sin(t * 0.00073));
  const lon = t * 0.0037 + 0.8 * Math.sin(t * 0.0013 + 0.4);
  return out.set(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
}

// The game starts in the rain: the whole wandering path is turned so that the storm's centre
// arrives over the starting spot START_LEAD seconds in (the bird starts in the full rain just ahead of
// it, and the storm passes over before moving on).
const PATH_TURN = new THREE.Quaternion();
const START_LEAD = 60;
let pathSet = false;
/** Put the rain over `pos` at game time t. Only the first call counts (not respawns). */
export function startInRain(pos, t) {
  if (pathSet) return;
  pathSet = true;
  PATH_TURN.setFromUnitVectors(wander(t + START_LEAD, new THREE.Vector3()), pos.clone().normalize());
}

/** How far the camera at `pos` is into the rain (0 … 1), the rain being where it is at time t. */
export function rainAt(pos, t) {
  const r = pos.length();
  rainCentreAt(t);
  const toCentre = Math.acos(THREE.MathUtils.clamp(pos.dot(RAIN_CENTRE) / r, -1, 1));
  const zone = 1 - THREE.MathUtils.smoothstep(toCentre, RAIN_INNER, RAIN_OUTER);
  const alt = r - (PLANET_RADIUS + SEA);
  return zone * (1 - THREE.MathUtils.smoothstep(alt, RAIN_TOP * 0.45, RAIN_TOP));
}
