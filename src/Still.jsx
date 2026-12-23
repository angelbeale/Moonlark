// A group of things that never move within it (grass and fur patches: thousands of them): three
// would work out every one's place in the world each frame, all the same (some 3 ms a frame on a
// desktop, more on a phone: user, lag). Here, only when the group itself has moved (with its
// moon), or something has been added to it or taken away.
import { useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';

function stillUpdate(force) {
  if (this.matrixAutoUpdate) this.updateMatrix();
  if (this.matrixWorldNeedsUpdate || force) {
    if (this.parent) this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
    else this.matrixWorld.copy(this.matrix);
    this.matrixWorldNeedsUpdate = false;
  }
  const s = this.userData.still;
  if (s.n === this.children.length && s.last.equals(this.matrixWorld)) return;
  s.n = this.children.length; s.last.copy(this.matrixWorld); s.v++; // (v: for those keeping things worked out from it)
  for (const c of this.children) c.updateMatrixWorld(true);
}

export default function Still({ children }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const g = ref.current;
    g.userData.still = { n: -1, last: new THREE.Matrix4(), v: 0 };
    g.updateMatrixWorld = stillUpdate;
  }, []);
  return <group ref={ref}>{children}</group>;
}

/**
 * A creature's model: its bones placed by three each frame only while it may be seen. (Turning off
 * matrixWorldAutoUpdate doesn't do it: the groups above it, moved each frame, make three place
 * everything under them all the same.) userData.skip: off the screen, only the model's own place;
 * userData.fresh: placed already this frame (by its own code, for the catch), not again as it's drawn;
 * userData.only: of its children, only those (the hammerhead on the unseen crocodile it rides).
 */
function skipUpdate(force) {
  if (this.matrixAutoUpdate) this.updateMatrix();
  if (this.matrixWorldNeedsUpdate || force) {
    if (this.parent) this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
    else this.matrixWorld.copy(this.matrix);
    this.matrixWorldNeedsUpdate = false;
  }
  const u = this.userData;
  if (u.fresh) { u.fresh = false; return; }
  if (u.skip) return;
  for (const c of this.children) if (!u.only || u.only(c)) c.updateMatrixWorld(true);
}
export function skippable(root) { root.updateMatrixWorld = skipUpdate; return root; }

/** Bones placed by hand, top down (each after its parent): just these and what they hang from, up to root. */
export function boneChain(root, bones) {
  const list = [];
  for (const b of bones) for (let x = b; x && x !== root; x = x.parent) if (!list.includes(x)) list.push(x);
  const depth = (o) => { let d = 0; for (let x = o; x && x !== root; x = x.parent) d++; return d; };
  return list.sort((a, b) => depth(a) - depth(b));
}
export function placeChain(chain) {
  for (const b of chain) { if (b.matrixAutoUpdate) b.updateMatrix(); b.matrixWorld.multiplyMatrices(b.parent.matrixWorld, b.matrix); }
}
