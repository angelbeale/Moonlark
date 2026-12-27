// Lighter settings for phones and tablets (user, 2026-12-22: the game had got slower on the phone):
// shorter grass, no bloom or heat shimmer, a nearer live view through the openings. ?phone forces
// them on (for tests), ?full off.
import * as THREE from 'three';
import { TOUCH } from './touch.js';
import { WORLDS } from './world.js';

const q = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);
export const LIGHT = q.has('phone') || (!q.has('full') && TOUCH.device);

// What an opening's window shows this frame (Portal.jsx): the world seen through it, and its view.
export const PORTAL_VIEW = { world: null, frustum: new THREE.Frustum(), t: -1e9 };
/** Whether anything of world w may be on the screen: the camera's world, or seen through an opening just now. */
export const worldShown = (w) => w === WORLDS.cam || (PORTAL_VIEW.world === w && performance.now() - PORTAL_VIEW.t < 250);

const fr = new THREE.Frustum(), m = new THREE.Matrix4(), sph = new THREE.Sphere();
/**
 * Whether something of world w round point p (radius r, m) may be on the screen this frame: in the
 * camera's view, or seen through an opening. Off it, a creature is neither animated nor has its bones
 * placed (they cost the most of anything each frame), only moved.
 */
export function inView(camera, w, p, r) {
  sph.center.copy(p);
  sph.radius = r * 1.5 + 3; // (with room for a frame's turn of the camera)
  if (w === WORLDS.cam) {
    m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    fr.setFromProjectionMatrix(m);
    return fr.intersectsSphere(sph);
  }
  return PORTAL_VIEW.world === w && performance.now() - PORTAL_VIEW.t < 250 && PORTAL_VIEW.frustum.intersectsSphere(sph);
}
