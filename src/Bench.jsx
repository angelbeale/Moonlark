// Benchmark views (?bench=forest | canopy | orbit): hold the camera at a fixed spot so frame
// rates can be compared between versions. forest = 4 m up inside the densest stand of trees,
// looking along the ground (add &day for a sunlit stand); canopy = 35 m up looking down across it; orbit = the whole planet.
import { useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { FLORA } from './flora.js';
import { SUN_DIR } from './world.js';

const TREES = new Set(['broadleaf', 'spreader', 'birch', 'pine', 'giant']);
const params = new URLSearchParams(location.search);
export const BENCH = params.get('bench');
// &day: pick the densest stand on the sunlit side instead (for looking at the leaves, not timing).
const DAY = params.has('day');

/** The tree with the most other trees within ~12 m. */
function densestForest() {
  const trees = FLORA.filter((it) => TREES.has(it.species) && it.body.name === 'Planet' && (!DAY || it.dir.dot(SUN_DIR) > 0.6));
  let best = trees[0], most = -1;
  for (const t of trees) {
    let n = 0;
    for (const o of trees) if (t.dir.angleTo(o.dir) < 0.12) n++;
    if (n > most) { most = n; best = t; }
  }
  return best;
}

export default function Bench() {
  const { camera, gl } = useThree();
  const view = useMemo(() => {
    const spot = densestForest();
    const up = spot.dir.clone();
    const side = new THREE.Vector3().crossVectors(up, Math.abs(up.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
    const ahead = new THREE.Vector3().crossVectors(side, up);
    // Stand in a gap between trunks (no tree within 3 m), near the densest spot.
    const trees = FLORA.filter((it) => TREES.has(it.species) && it.body.name === 'Planet');
    let ground = spot.base.clone();
    search: for (let ring = 2; ring < 20; ring++) {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const p = spot.base.clone().addScaledVector(side, Math.cos(a) * ring).addScaledVector(ahead, Math.sin(a) * ring);
        const d = p.clone().normalize();
        if (trees.every((t) => t.dir.angleTo(d) * 100 > 3)) { ground = p; break search; }
      }
    }
    if (BENCH === 'orbit') return { pos: up.clone().multiplyScalar(320), look: new THREE.Vector3(), up: ahead };
    if (BENCH === 'canopy') return { pos: ground.clone().addScaledVector(up, 35).addScaledVector(ahead, -25), look: ground.clone().addScaledVector(ahead, 20), up };
    return { pos: ground.clone().addScaledVector(up, 4), look: ground.clone().addScaledVector(up, 3).addScaledVector(ahead, 30), up };
  }, []);
  // Runs after the player's camera update (mounted later), so it has the last word.
  useFrame(() => {
    // Last frame's work over all its render passes, for the bench script: draw calls and triangles.
    gl.info.autoReset = false;
    window.benchInfo = { calls: gl.info.render.calls, triangles: gl.info.render.triangles };
    gl.info.reset();
    camera.position.copy(view.pos);
    camera.up.copy(view.up);
    camera.lookAt(view.look);
  });
  return null;
}
