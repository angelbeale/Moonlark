// Leafy volumes made of leaf cards (from the floating-island scene): each clump, a ball of
// radius r, is filled with small painted leaf cards, mostly near its surface and turned every
// which way. Every card is lit as part of one rounded crown (its normal points out from the
// crown's centre, blended with the clump's own), so a bush reads as a soft, dense mass made of
// leaves instead of a faceted lump.
import * as THREE from 'three';

const Y = new THREE.Vector3(0, 1, 0);
const CORNERS = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];

/**
 * clumps: [{ p: Vector3, r: number }] in the plant's own space.
 * Options: crown centre and radii (for the shared shading), light / dark colours, card size,
 * cards per square metre of clump surface, a random function.
 */
export function leafCloud(clumps, { centre, radii, light, dark, cardSize = 0.45, perArea = 14, minCards = 4, blend = 0.7, r = Math.random }) {
  const pos = [], nor = [], uv = [], col = [];
  const dir = new THREE.Vector3(), n = new THREE.Vector3(), cn = new THREE.Vector3();
  const at = new THREE.Vector3(), corner = new THREE.Vector3();
  const q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
  const sunlit = new THREE.Color('#c2c975');

  for (const clump of clumps) {
    const count = Math.max(minCards, Math.round(perArea * 4 * Math.PI * clump.r * clump.r));
    for (let i = 0; i < count; i++) {
      dir.set(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1);
      const l2 = dir.lengthSq();
      if (l2 > 1 || l2 < 1e-4) { i--; continue; }
      dir.normalize();
      const depth = 0.55 + 0.45 * Math.sqrt(r());
      at.copy(clump.p).addScaledVector(dir, clump.r * depth);
      const size = cardSize * (0.75 + r() * 0.5);
      q.setFromEuler(e.set(r() * Math.PI, r() * Math.PI, r() * Math.PI));
      // Shade as one crown: outward from the crown centre, blended with the clump's own direction.
      cn.copy(at).sub(centre).divide(radii);
      const outer = Math.min(1, cn.length());
      n.copy(dir).lerp(cn.normalize(), blend).lerp(Y, 0.15).normalize();
      c.copy(dark).lerp(light, THREE.MathUtils.clamp(0.2 + 0.25 * n.y + 0.45 * outer * depth + 0.15 * r(), 0, 1));
      c.lerp(sunlit, Math.max(0, n.y) ** 2 * 0.25 * outer);
      for (const k of [0, 1, 2, 0, 2, 3]) {
        const [x, y] = CORNERS[k];
        corner.set(x * size, y * size, 0).applyQuaternion(q).add(at);
        pos.push(corner.x, corner.y, corner.z);
        nor.push(n.x, n.y, n.z);
        uv.push(x + 0.5, y + 0.5);
        col.push(c.r, c.g, c.b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('foliage', new THREE.BufferAttribute(new Float32Array(pos.length / 3).fill(1), 1));
  return g;
}
