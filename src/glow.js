// Night glow: fireflies, and the daylight that shines through leaves.
// GLOW.night is set every frame by the sky (0 = full day, 1 = night where the camera is).
import * as THREE from 'three';

export const GLOW = { night: 0 };
/** Daytime glow through leaves (a uniform shared by the tree materials); set from GLOW.night. */
export const LEAF_LIFT = { value: 0.12 };

export const FIREFLY_COLOR = new THREE.Color('#ffa757') // 2700 K: warm incandescent;

