// Simpler shapes for the creatures far off (user, 2026-12-22: speed): the same skin, bones and
// textures, with fewer triangles, made once for each model as it loads (meshoptimizer: only the
// triangle list changes, so every vertex keeps its weights and colours). Swapped in by distance.
import * as THREE from 'three';
import { MeshoptSimplifier } from 'meshoptimizer';

const SHARE = 0.3; // of the triangles kept far off
const ERROR = 0.02; // the most the shape may change, as a share of its size
const FAR = new WeakMap();
let ready = false;
MeshoptSimplifier.ready.then(() => { ready = true; }, () => {});
/** When the simplifier is ready (a promise). */
export const simplifierReady = MeshoptSimplifier.ready;

/** The far shape of geometry geo (null until the simplifier is ready, or if geo can't be simplified):
 * share of its triangles kept, the shape changed by at most error of its size. */
export function farGeometry(geo, share = SHARE, error = ERROR) {
  if (FAR.has(geo)) return FAR.get(geo);
  if (!ready) return null;
  let g = null;
  if (geo.index && geo.groups.length <= 1) {
    const pos = geo.attributes.position, n = pos.count, p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { p[i * 3] = pos.getX(i); p[i * 3 + 1] = pos.getY(i); p[i * 3 + 2] = pos.getZ(i); }
    const idx = new Uint32Array(geo.index.array);
    const [out] = MeshoptSimplifier.simplify(idx, p, 3, Math.floor((idx.length * share) / 3) * 3, error);
    if (out.length < idx.length * 0.8) {
      g = new THREE.BufferGeometry();
      for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
      g.morphAttributes = geo.morphAttributes;
      g.setIndex(new THREE.BufferAttribute(out, 1));
      if (geo.boundingSphere) g.boundingSphere = geo.boundingSphere.clone();
      if (geo.boundingBox) g.boundingBox = geo.boundingBox.clone();
    }
  }
  FAR.set(geo, g);
  return g;
}

/** A creature's skinned meshes, for far(): call once on its model. */
export function farParts(root) {
  const list = [];
  root.traverse((o) => { if (o.isSkinnedMesh) { o.userData.nearGeo = o.geometry; list.push(o); } });
  // (Made a little after it's in, not the first time it's far off: no stall then.)
  setTimeout(() => MeshoptSimplifier.ready.then(() => { for (const m of list) farGeometry(m.userData.nearGeo); }, () => {}), 3000);
  return list;
}

/** Draw the parts (farParts) with their far shapes, or their own. */
export function far(parts, isFar) {
  for (const m of parts) {
    const g = isFar ? farGeometry(m.userData.nearGeo) : m.userData.nearGeo;
    if (g && m.geometry !== g) m.geometry = g;
  }
}
