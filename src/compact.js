// Keeping shapes small in memory (phones ran out of it, 2026-12-25).
import * as THREE from 'three';

function letGo() { this.array = null; }

/**
 * Once a shape that never changes is on the graphics card, the game's own copy of it is let go
 * (its bounds worked out first: they're all it's asked for after). Only for shapes nothing reads.
 */
export function freeOnUpload(g) {
  if (!g) return g;
  g.computeBoundingSphere();
  g.computeBoundingBox();
  for (const a of Object.values(g.attributes)) a.onUpload(letGo);
  if (g.index) g.index.onUpload(letGo);
  return g;
}

/**
 * Leaf cards made of six corners each, two of them repeated (0 1 2 0 2 3), as four corners and a
 * list of which to join: the very same cards. Their facing is kept in bytes and their picture
 * corners in shorts (each to well under a hundredth of a degree or a pixel), half the memory or less.
 */
const CARD = [0, 1, 2, 5]; // (the four distinct corners among the six)
export function compactCards(g) {
  const n = g.attributes.position.count / 6;
  if (g.index || n % 1) return g; // (not cards of six)
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) {
    const s = a.itemSize, src = a.array;
    const kind = name === 'normal' ? 1 : name === 'uv' ? 2 : 0;
    const dst = kind === 1 ? new Int8Array(n * 4 * s) : kind === 2 ? new Uint16Array(n * 4 * s) : new Float32Array(n * 4 * s);
    for (let c = 0; c < n; c++) {
      for (let k = 0; k < 4; k++) {
        const from = (c * 6 + CARD[k]) * s, to = (c * 4 + k) * s;
        for (let j = 0; j < s; j++) {
          const v = src[from + j];
          dst[to + j] = kind === 1 ? Math.round(THREE.MathUtils.clamp(v, -1, 1) * 127) : kind === 2 ? Math.round(THREE.MathUtils.clamp(v, 0, 1) * 65535) : v;
        }
      }
    }
    out.setAttribute(name, new THREE.BufferAttribute(dst, s, kind !== 0));
  }
  const idx = n * 4 > 65535 ? new Uint32Array(n * 6) : new Uint16Array(n * 6);
  for (let c = 0; c < n; c++) {
    const b = c * 4;
    idx[c * 6] = b; idx[c * 6 + 1] = b + 1; idx[c * 6 + 2] = b + 2; idx[c * 6 + 3] = b; idx[c * 6 + 4] = b + 2; idx[c * 6 + 5] = b + 3;
  }
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  g.dispose();
  return out;
}
