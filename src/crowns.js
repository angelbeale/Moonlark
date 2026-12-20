// The planet's tree crowns as solid shapes, for the hawk (Hawk.jsx): an ellipsoid round each tree's
// leaves, from the very geometry that's drawn. It can't see a way through them, fly through them or
// strike through them; a bird under or among them is safe.
import * as THREE from 'three';
import { COLLIDERS } from './flora.js';
import { speciesParts, instanceMatrix } from './Props.jsx';
import { PLANET } from './world.js';

const FULL = 0.85; // of the box round the leaves: the crown is thin at its very edge
let CROWNS = null;
function crowns() {
  if (CROWNS) return CROWNS;
  CROWNS = [];
  const boxes = new Map();
  for (const it of COLLIDERS) {
    if (it.body !== PLANET) continue;
    const key = it.species + '-' + it.variant;
    if (!boxes.has(key)) {
      const leaves = speciesParts(it.species, it.variant)?.leaves ?? [];
      const box = new THREE.Box3();
      for (const l of leaves) { l.geometry.computeBoundingBox(); box.union(l.geometry.boundingBox); }
      boxes.set(key, box.isEmpty() ? null : box);
    }
    const box = boxes.get(key);
    if (!box) continue;
    const m = instanceMatrix(it, new THREE.Matrix4()).clone();
    const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5 * FULL);
    const mid = box.getCenter(new THREE.Vector3());
    const scale = new THREE.Vector3().setFromMatrixScale(m);
    CROWNS.push({ centre: mid.clone().applyMatrix4(m), inv: m.invert(), mid, half, scale, size: Math.max(half.x * scale.x, half.y * scale.y, half.z * scale.z) });
  }
  return CROWNS;
}

const d = new THREE.Vector3(), o = new THREE.Vector3(), la = new THREE.Vector3(), lb = new THREE.Vector3(), h = new THREE.Vector3();
/** Is there a tree crown (made `margin` m bigger all round) on the line from a to b? */
export function crownBetween(a, b, margin = 0) {
  d.subVectors(b, a);
  const L2 = Math.max(d.lengthSq(), 1e-9);
  for (const c of crowns()) {
    // Well clear of it?
    const k = Math.min(1, Math.max(0, o.subVectors(c.centre, a).dot(d) / L2));
    const reach = c.size + margin;
    if (o.addScaledVector(d, -k).lengthSq() > reach * reach) continue;
    // In the crown's own frame, where it is a unit sphere.
    h.set(c.half.x + margin / c.scale.x, c.half.y + margin / c.scale.y, c.half.z + margin / c.scale.z);
    la.copy(a).applyMatrix4(c.inv).sub(c.mid).divide(h);
    lb.copy(b).applyMatrix4(c.inv).sub(c.mid).divide(h).sub(la);
    const n2 = lb.lengthSq();
    const s = n2 < 1e-12 ? 0 : Math.min(1, Math.max(0, -la.dot(lb) / n2));
    if (la.addScaledVector(lb, s).lengthSq() < 1) return true;
  }
  return false;
}
