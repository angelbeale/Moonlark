// Procedural trees in the spirit of EZ-Tree ("Fractals to Forests", Codrops 2025): a trunk grows
// in sections, and branches sprout from it level by level. Each section tapers, curls a little at
// random (gnarliness, stronger on thin wood), twists, and bends toward a growth force (up toward
// the light, or down under its own weight). The last level of branches carries leaf cards:
// textured quads cut out by an alpha test.
//
// growTree(preset, r) returns { wood, leaves }: two BufferGeometries in the tree's own space
// (+Y up, base at the origin). wood has position/normal/color/foliage, non-indexed so it merges
// with the other hand-built parts; leaves adds uv.
import * as THREE from 'three';

const Y = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);

/** Per-level option: a number applies to every level. */
const at = (v, level) => (Array.isArray(v) ? v[Math.min(level, v.length - 1)] : v);

export function growTree(o, r) {
  const rand = (a, b) => a + (b - a) * r();
  const wood = { pos: [], nor: [], col: [], idx: [] };
  const leaves = { pos: [], nor: [], uv: [], col: [] };
  const force = new THREE.Quaternion().setFromUnitVectors(Y, o.force.direction.clone().normalize());
  const barkA = new THREE.Color(o.bark[0]);
  const barkB = new THREE.Color(o.bark[1]);

  // (trunkLean: the trunk sets off tilted by this many radians; the growth force bends it back up.)
  const q0 = new THREE.Quaternion().setFromAxisAngle(X, o.trunkLean ?? 0);
  const queue = [{ origin: new THREE.Vector3(), q: q0, length: at(o.length, 0), radius: at(o.radius, 0), level: 0 }];

  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const c = new THREE.Color();
  const twistQ = new THREE.Quaternion();
  const jitter = new THREE.Quaternion();
  const e = new THREE.Euler();

  /** Grow one branch: rings of vertices, section by section. Returns its sections for children. */
  function grow(b) {
    const sectionsN = at(o.sections, b.level);
    const segs = at(o.segments, b.level);
    const taper = at(o.taper, b.level);
    const gnarl = at(o.gnarliness, b.level);
    twistQ.setFromAxisAngle(Y, at(o.twist, b.level));
    const step = b.length / sectionsN;
    const origin = b.origin.clone();
    const q = b.q.clone();
    const sections = [];
    const first = wood.pos.length / 3;
    for (let i = 0; i <= sectionsN; i++) {
      const radius = i === sectionsN ? 0.002 : b.radius * (1 - taper * (i / sectionsN));
      for (let j = 0; j <= segs; j++) {
        const a = (j / segs) * Math.PI * 2;
        n.set(Math.cos(a), 0, Math.sin(a)).applyQuaternion(q);
        v.copy(n).multiplyScalar(radius).add(origin);
        wood.pos.push(v.x, v.y, v.z);
        wood.nor.push(n.x, n.y, n.z);
        // Bark: streaky between two tones, a touch darker toward the ground.
        const k = 0.5 + 0.5 * Math.sin(a * 3 + v.y * 2.3 + b.level * 1.7) * Math.sin(v.y * 7.1 + a);
        c.copy(barkA).lerp(barkB, k).multiplyScalar(0.8 + 0.2 * Math.min(1, v.y / 4));
        if (o.barkMarks && Math.sin(v.y * 5.3 + a * 2) * Math.sin(v.y * 1.7 - a * 3) > 0.55) c.setRGB(0.12, 0.11, 0.1);
        wood.col.push(c.r, c.g, c.b);
      }
      sections.push({ origin: origin.clone(), q: q.clone(), radius });
      if (i === sectionsN) break;
      // Gnarliness: random curl, stronger on thin wood.
      const g = Math.max(1, 1 / Math.sqrt(Math.max(radius, 0.01))) * gnarl;
      jitter.setFromEuler(e.set(rand(-g, g), 0, rand(-g, g)));
      q.multiply(jitter).multiply(twistQ);
      // Growth force: lean toward the light (or sag), more on thin wood.
      q.rotateTowards(force, o.force.strength / Math.max(radius, 0.02));
      origin.addScaledVector(n.copy(Y).applyQuaternion(q), step);
    }
    const ring = segs + 1;
    for (let i = 0; i < sectionsN; i++) {
      for (let j = 0; j < segs; j++) {
        const a = first + i * ring + j;
        const b2 = a + ring;
        wood.idx.push(a, b2, a + 1, a + 1, b2, b2 + 1);
      }
    }
    return sections;
  }

  /** A point, its radius and the branch's frame at fraction t along its sections. */
  function along(sections, t) {
    const N = sections.length;
    const f = t * (N - 1);
    const i = Math.min(Math.floor(f), N - 2);
    const alpha = f - i;
    const A = sections[i];
    const B = sections[i + 1];
    return {
      origin: A.origin.clone().lerp(B.origin, alpha),
      q: A.q.clone().slerp(B.q, alpha),
      radius: THREE.MathUtils.lerp(A.radius, B.radius, alpha),
    };
  }

  /** Orientation of something sprouting from frame q: tilted out by angle, turned around the axis. */
  const sprout = (q, angleDeg, turn) =>
    q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(Y, turn)).multiply(new THREE.Quaternion().setFromAxisAngle(X, THREE.MathUtils.degToRad(angleDeg)));

  function addLeaf(origin, q, size) {
    const w = size * 0.5;
    const corners = [[-w, 0], [w, 0], [w, size], [-w, size]];
    let pts;
    if (o.leaves.flat) {
      // A flat pad, lying level (tipped a little), centred on the twig: layered, cloud-like foliage.
      const qq = new THREE.Quaternion().setFromEuler(e.set(-Math.PI / 2 + rand(-0.15, 0.15), rand(0, Math.PI * 2), rand(-0.15, 0.15), 'YXZ'));
      pts = corners.map(([x, y]) => new THREE.Vector3(x, y - size * 0.5, 0).applyQuaternion(qq).add(origin));
    } else {
      // A card standing out from the twig along its local +Y, rolled at random.
      const roll = new THREE.Quaternion().setFromAxisAngle(Y, rand(0, Math.PI));
      const qq = q.clone().multiply(roll);
      pts = corners.map(([x, y]) => new THREE.Vector3(x, y, 0).applyQuaternion(qq).add(origin));
    }
    const tint = c.set(o.leafColor).offsetHSL(rand(-0.03, 0.03), rand(-0.05, 0.05), rand(-0.07, 0.07)).clone();
    for (const k of [0, 1, 2, 0, 2, 3]) {
      leaves.pos.push(pts[k].x, pts[k].y, pts[k].z);
      leaves.uv.push(corners[k][0] / size + 0.5, corners[k][1] / size);
      leaves.col.push(tint.r, tint.g, tint.b);
    }
  }

  while (queue.length) {
    const b = queue.shift();
    const sections = grow(b);
    if (b.level === o.levels) {
      // Leaves along the outer part of the last twigs.
      const count = o.leaves.count;
      const turn0 = rand(0, Math.PI * 2);
      for (let i = 0; i < count; i++) {
        const p = along(sections, rand(o.leaves.start, 1));
        addLeaf(p.origin, sprout(p.q, o.leaves.angle * rand(0.6, 1.3), turn0 + (i / count) * Math.PI * 2), o.leaves.size * rand(0.75, 1.25));
      }
      continue;
    }
    const level = b.level + 1;
    const count = at(o.children, b.level);
    const turn0 = rand(0, Math.PI * 2);
    for (let i = 0; i < count; i++) {
      const t = rand(at(o.start, level), 1);
      const p = along(sections, t);
      // Shorter branches higher up: rounded crowns instead of brooms.
      const length = at(o.length, level) * rand(0.75, 1.2) * (1 - at(o.falloff ?? 0, level) * t);
      queue.push({
        origin: p.origin,
        q: sprout(p.q, at(o.angle, level) * rand(0.8, 1.2), turn0 + (i / count) * Math.PI * 2 + rand(-0.4, 0.4)),
        length,
        radius: Math.max(0.03, at(o.radius, level) * p.radius),
        level,
      });
    }
  }

  // Wood: non-indexed to merge with the other parts.
  let woodGeo = new THREE.BufferGeometry();
  woodGeo.setAttribute('position', new THREE.Float32BufferAttribute(wood.pos, 3));
  woodGeo.setAttribute('normal', new THREE.Float32BufferAttribute(wood.nor, 3));
  woodGeo.setAttribute('color', new THREE.Float32BufferAttribute(wood.col, 3));
  woodGeo.setIndex(wood.idx);
  woodGeo = woodGeo.toNonIndexed();
  woodGeo.setAttribute('foliage', new THREE.BufferAttribute(new Float32Array(woodGeo.attributes.position.count), 1));

  // Leaves: normals point out from the crown's centre so the whole crown shades as one soft mass.
  const centre = new THREE.Vector3();
  const cnt = leaves.pos.length / 3;
  for (let i = 0; i < cnt; i++) centre.add(v.fromArray(leaves.pos, i * 3));
  centre.divideScalar(Math.max(1, cnt));
  const spread = new THREE.Vector3();
  for (let i = 0; i < cnt; i++) {
    v.fromArray(leaves.pos, i * 3).sub(centre);
    spread.set(Math.max(spread.x, Math.abs(v.x)), Math.max(spread.y, Math.abs(v.y)), Math.max(spread.z, Math.abs(v.z)));
  }
  const nor = [];
  const shade = [];
  for (let i = 0; i < cnt; i++) {
    v.fromArray(leaves.pos, i * 3).sub(centre).divide(spread);
    const outer = Math.min(1, v.length());
    n.copy(v).normalize().lerp(Y, o.leaves.flat ? 0.7 : 0.25).normalize();
    nor.push(n.x, n.y, n.z);
    // Darker in the heart and underside of the crown.
    const k = 0.55 + 0.35 * outer + 0.15 * n.y;
    shade.push(leaves.col[i * 3] * k, leaves.col[i * 3 + 1] * k, leaves.col[i * 3 + 2] * k);
  }
  const leafGeo = new THREE.BufferGeometry();
  leafGeo.setAttribute('position', new THREE.Float32BufferAttribute(leaves.pos, 3));
  leafGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  leafGeo.setAttribute('uv', new THREE.Float32BufferAttribute(leaves.uv, 2));
  leafGeo.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
  leafGeo.setAttribute('foliage', new THREE.BufferAttribute(new Float32Array(cnt).fill(1), 1));
  return { wood: woodGeo, leaves: leafGeo };
}

const UP = new THREE.Vector3(0, 1, 0);

/**
 * A one-off variation of a preset, so no two tree shapes are alike: trunk height, branch reach,
 * angles, how many branches and where they start, how gnarly and how upright, leaf size, density
 * and colour all wander around the preset's values.
 */
export function varyPreset(base, r) {
  const rand = (a, b) => a + (b - a) * r();
  const o = JSON.parse(JSON.stringify({ ...base, force: { ...base.force, direction: undefined } }));
  o.force.direction = base.force.direction;
  const trunk = rand(0.72, 1.35);
  const reach = rand(0.7, 1.45);
  o.length = o.length.map((l, i) => l * (i === 0 ? trunk : i === 1 ? reach : rand(0.75, 1.3)));
  o.radius[0] *= Math.sqrt(trunk) * rand(0.85, 1.2);
  o.angle = o.angle.map((a, i) => (i === 0 ? 0 : THREE.MathUtils.clamp(a + rand(-16, 16), 15, 88)));
  o.children = o.children.map((c) => Math.max(2, Math.round(c * rand(0.7, 1.35))));
  o.start = o.start.map((v, i) => (i === 0 ? 0 : THREE.MathUtils.clamp(v + rand(-0.15, 0.15), 0.05, 0.8)));
  o.falloff = o.falloff.map((v) => THREE.MathUtils.clamp(v + rand(-0.15, 0.15), 0, 0.7));
  o.gnarliness = o.gnarliness.map((g) => g * rand(0.5, 1.9));
  o.twist = o.twist.map((t) => t * rand(-1.5, 1.5));
  o.force.strength *= rand(0.3, 2);
  o.leaves.size *= rand(0.8, 1.3);
  o.leaves.count = Math.max(3, Math.round(o.leaves.count * rand(0.75, 1.35)));
  o.leaves.angle += rand(-12, 12);
  o.leafColor = '#' + new THREE.Color(base.leafColor).offsetHSL(rand(-0.035, 0.035), rand(-0.08, 0.06), rand(-0.06, 0.06)).getHexString();
  return o;
}

/** Tree presets: heights at scale 1 are roughly broadleaf 12 m, birch 14 m, pine 18 m, spreader 15 m (22 m wide), giant 28 m. */
export const TREE_PRESETS = {
  broadleaf: {
    levels: 3,
    length: [7, 4.6, 2.2, 1.0],
    radius: [0.42, 0.55, 0.6, 0.6],
    taper: 0.7,
    sections: [8, 5, 4, 2],
    segments: [7, 5, 3, 3],
    angle: [0, 48, 45, 45],
    children: [7, 4, 3],
    start: [0, 0.35, 0.25, 0.2],
    falloff: [0, 0.35, 0.2, 0.1],
    twist: [0.03, 0.08, 0, 0],
    gnarliness: [0.025, 0.1, 0.1, 0.1],
    force: { direction: UP, strength: 0.004 },
    bark: ['#5e4834', '#3a2a1d'],
    leafColor: '#5f8f3a',
    leaves: { count: 7, size: 1.15, angle: 35, start: 0.1 },
    texture: 'broad',
  },
  birch: {
    levels: 3,
    length: [10.5, 3.4, 1.6, 0.8],
    radius: [0.24, 0.5, 0.6, 0.6],
    taper: 0.75,
    sections: [9, 4, 3, 2],
    segments: [6, 4, 3, 3],
    angle: [0, 35, 40, 40],
    children: [9, 3, 2],
    start: [0, 0.42, 0.2, 0.2],
    falloff: [0, 0.4, 0.2, 0.1],
    twist: [0.02, 0.05, 0, 0],
    gnarliness: [0.02, 0.08, 0.08, 0.08],
    force: { direction: UP, strength: 0.006 },
    bark: ['#e9e6df', '#cfc9bd'],
    barkMarks: true,
    leafColor: '#86b54c',
    leaves: { count: 5, size: 0.85, angle: 40, start: 0.1 },
    texture: 'broad',
  },
  pine: {
    levels: 2,
    length: [16, 4.2, 1.4],
    radius: [0.4, 0.45, 0.6],
    taper: 0.8,
    sections: [9, 4, 3],
    segments: [7, 4, 3],
    angle: [0, 62, 35],
    children: [11, 2],
    start: [0, 0.55, 0.3],
    falloff: [0, 0.45, 0],
    twist: [0.02, 0.05, 0],
    gnarliness: [0.015, 0.08, 0.06],
    force: { direction: UP, strength: 0.002 },
    bark: ['#8a5536', '#4e2e1c'],
    leafColor: '#3d6a42',
    leaves: { count: 4, size: 1.5, angle: 30, start: 0.15 },
    texture: 'needle',
  },
  // Broad umbrella crowns: a stout trunk and long, nearly level limbs that curve up at the ends.
  spreader: {
    levels: 3,
    length: [9, 11, 3.6, 1.6],
    radius: [0.7, 0.5, 0.55, 0.6],
    taper: 0.7,
    sections: [8, 6, 4, 2],
    segments: [9, 5, 3, 3],
    angle: [0, 72, 45, 45],
    children: [6, 7, 3],
    start: [0, 0.55, 0.15, 0.2],
    falloff: [0, 0.2, 0.1, 0.1],
    twist: [0.02, 0.05, 0, 0],
    gnarliness: [0.02, 0.06, 0.08, 0.1],
    force: { direction: UP, strength: 0.006 },
    bark: ['#655443', '#3d3127'],
    leafColor: '#557f36',
    leaves: { count: 7, size: 1.7, angle: 40, start: 0.1 },
    texture: 'broad',
  },
  giant: {
    levels: 3,
    length: [20, 12, 4, 1.8],
    radius: [0.85, 0.42, 0.55, 0.6],
    taper: 0.72,
    sections: [10, 6, 4, 2],
    segments: [10, 6, 3, 3],
    angle: [0, 62, 45, 45],
    children: [9, 5, 3],
    start: [0, 0.55, 0.25, 0.2],
    falloff: [0, 0.3, 0.2, 0.1],
    twist: [0.02, 0.06, 0, 0],
    gnarliness: [0.015, 0.07, 0.08, 0.1],
    force: { direction: UP, strength: 0.003 },
    bark: ['#6f6252', '#463b30'],
    leafColor: '#4f7a34',
    leaves: { count: 7, size: 1.8, angle: 40, start: 0.1 },
    texture: 'broad',
  },
  // Tall broadleaf (about 24 m): the island's leafy crown on a long, straight trunk.
  tall: {
    levels: 3,
    length: [16, 6.5, 2.6, 1.2],
    radius: [0.6, 0.5, 0.6, 0.6],
    taper: 0.7,
    sections: [10, 5, 4, 2],
    segments: [8, 5, 3, 3],
    angle: [0, 45, 45, 45],
    children: [8, 4, 3],
    start: [0, 0.5, 0.25, 0.2],
    falloff: [0, 0.35, 0.2, 0.1],
    twist: [0.02, 0.08, 0, 0],
    gnarliness: [0.02, 0.1, 0.1, 0.1],
    force: { direction: UP, strength: 0.005 },
    bark: ['#5e4834', '#3a2a1d'],
    leafColor: '#5a8838',
    leaves: { count: 7, size: 1.3, angle: 35, start: 0.1 },
    texture: 'broad',
  },
  // From the floating island, about 2.4× its size: a leaning trunk, long limbs, a flat olive crown.
  savanna: {
    levels: 2,
    length: [4.1, 5.8, 2.2],
    radius: [0.36, 0.5, 0.55],
    taper: 0.7,
    sections: [7, 6, 3],
    segments: [8, 5, 3],
    angle: [0, 68, 45],
    children: [5, 7],
    start: [0, 0.55, 0.15],
    falloff: [0, 0.2, 0.1],
    twist: [0.02, 0.05, 0],
    gnarliness: [0.05, 0.1, 0.1],
    force: { direction: UP, strength: 0.004 },
    bark: ['#6a5848', '#40342a'],
    leafColor: '#8e9b78',
    leaves: { count: 10, size: 1.8, angle: 45, start: 0.1 },
    texture: 'small',
  },
  // Stone pine (about 13 m): a tall trunk in rust-orange bark, leaning and twisting, long limbs
  // only up top reaching outward, and the needles in flat, layered dark blue-green pads.
  stonePine: {
    levels: 3,
    length: [9.5, 7.5, 3.2, 1.4],
    radius: [0.7, 0.45, 0.5, 0.55],
    taper: 0.72,
    sections: [10, 6, 4, 2],
    segments: [10, 6, 4, 3],
    angle: [0, 66, 50, 40],
    children: [7, 4, 3],
    start: [0, 0.55, 0.3, 0.3],
    falloff: [0, 0.2, 0.15, 0.1],
    twist: [0.06, 0.06, 0, 0],
    gnarliness: [0.06, 0.1, 0.1, 0.1],
    force: { direction: UP, strength: 0.0025 },
    trunkLean: 0.38,
    bark: ['#b8622e', '#7a3a1c'],
    leafColor: '#4d7d68',
    leaves: { count: 5, size: 3.2, angle: 30, start: 0.2, flat: true },
    texture: 'pad',
  },
  // Ancient tree (about 22 m tall, its crown some 32 m across): one massive trunk that splits into five
  // heavy limbs spreading wide and only gently rising, each a third the thickness of what it grows from, each level of branching clearly finer than
  // the last, down to fine twigs carrying a broad, clumpy dome of small golden-olive leaves.
  ancient: {
    levels: 4,
    length: [7.5, 12, 5.5, 2.6, 1.2],
    radius: [2.0, 0.42, 0.34, 0.36, 0.4],
    taper: [0.45, 0.82, 0.82, 0.8, 0.8],
    sections: [8, 7, 5, 3, 2],
    segments: [16, 9, 6, 4, 3],
    angle: [0, 70, 50, 40, 40],
    children: [5, 7, 4, 3],
    start: [0, 0.72, 0.3, 0.2, 0.2],
    falloff: [0, 0.3, 0.25, 0.15, 0.1],
    twist: [0.1, 0.05, 0.03, 0, 0],
    gnarliness: [0.04, 0.09, 0.12, 0.14, 0.14],
    force: { direction: UP, strength: 0.0015 },
    bark: ['#6e5a48', '#3e3127'],
    leafColor: '#a3a03e',
    leaves: { count: 14, size: 1.6, angle: 45, start: 0.05 },
    texture: 'small',
  },
  // Twiggy dry bush: many thin grey stems, a few small grey-green leaves (about 1.5 m tall).
  twig: {
    levels: 3,
    length: [0.5, 1.4, 0.8, 0.44],
    radius: [0.09, 0.7, 0.7, 0.7],
    taper: 0.8,
    sections: [3, 5, 4, 3],
    segments: [5, 4, 3, 3],
    angle: [0, 32, 38, 40],
    children: [6, 3, 3],
    start: [0, 0.3, 0.3, 0.3],
    falloff: [0, 0.2, 0.2, 0.1],
    twist: [0, 0.05, 0, 0],
    gnarliness: [0.05, 0.18, 0.2, 0.2],
    force: { direction: UP, strength: 0.0006 },
    bark: ['#8a7e74', '#5f544c'],
    leafColor: '#a0998c',
    leaves: { count: 3, size: 0.4, angle: 40, start: 0.4 },
    texture: 'small',
  },
};

/* ---------- Leaf textures, painted once on a canvas ---------- */
function paintLeaves(kind) {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  let seed = { needle: 7, broad: 3, small: 5, flower: 9, pad: 11 }[kind] ?? 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  g.lineCap = 'round';

  const leaf = (x, y, angle, len, wid, l) => {
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.fillStyle = `rgb(${l | 0},${l | 0},${l | 0})`;
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(wid, -len * 0.45, 0, -len);
    g.quadraticCurveTo(-wid, -len * 0.45, 0, 0);
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.22)'; // midrib
    g.lineWidth = Math.max(0.8, wid * 0.12);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -len * 0.9); g.stroke();
    g.restore();
  };

  if (kind === 'pad') {
    // A flat pad of needles seen from above: tufts radiating from many points, dense in the middle,
    // ragged at the edge.
    for (let i = 0; i < 70; i++) {
      const a = rnd() * Math.PI * 2, d = Math.pow(rnd(), 0.8) * S * 0.36;
      const x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d;
      const reach = S * (0.05 + 0.07 * rnd()) * (1.1 - d / (S * 0.5));
      for (let k = 0; k < 14; k++) {
        const b = rnd() * Math.PI * 2, len = reach * (0.5 + 0.6 * rnd());
        const l = 120 + rnd() * 135;
        g.strokeStyle = `rgb(${l | 0},${l | 0},${l | 0})`;
        g.lineWidth = 1.4 + rnd() * 1.4;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(b) * len, y + Math.sin(b) * len); g.stroke();
      }
    }
  } else if (kind === 'needle') {
    // A twig with tufts of needles fanning out.
    g.strokeStyle = '#6b5a48';
    g.lineWidth = 4;
    g.beginPath(); g.moveTo(S / 2, S); g.lineTo(S / 2, S * 0.08); g.stroke();
    for (let i = 0; i < 420; i++) {
      const y = S * (0.1 + 0.88 * rnd());
      const a = (rnd() < 0.5 ? -1 : 1) * (0.35 + rnd() * 1.1) - Math.PI / 2;
      const len = S * (0.12 + 0.22 * rnd()) * (0.5 + 0.5 * (y / S));
      const l = 150 + rnd() * 105;
      g.strokeStyle = `rgb(${l | 0},${l | 0},${l | 0})`;
      g.lineWidth = 1.6 + rnd() * 1.2;
      g.beginPath(); g.moveTo(S / 2, y); g.lineTo(S / 2 + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
    }
  } else if (kind === 'flower') {
    // A loose cluster of small round blossoms with darker centres.
    for (let i = 0; i < 26; i++) {
      const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * S * 0.36;
      const x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d, r = S * (0.045 + 0.04 * rnd());
      for (let p = 0; p < 5; p++) {
        const pa = (p / 5) * Math.PI * 2 + rnd();
        const l = 200 + rnd() * 55;
        g.fillStyle = `rgb(${l | 0},${l | 0},${l | 0})`;
        g.beginPath(); g.arc(x + Math.cos(pa) * r * 0.6, y + Math.sin(pa) * r * 0.6, r * 0.55, 0, Math.PI * 2); g.fill();
      }
      g.fillStyle = 'rgb(120,100,70)';
      g.beginPath(); g.arc(x, y, r * 0.3, 0, Math.PI * 2); g.fill();
    }
  } else if (kind === 'small') {
    // Many small narrow leaves on fine twigs: shrubs, olive and grey foliage.
    g.strokeStyle = '#8a7660';
    g.lineWidth = 2;
    for (let s = 0; s < 3; s++) {
      g.beginPath(); g.moveTo(S / 2, S); g.quadraticCurveTo(S * (0.3 + 0.2 * s), S * 0.5, S * (0.25 + 0.25 * s), S * 0.1); g.stroke();
    }
    // Dense enough that a card reads as a clump of leaves, ragged at its edge.
    for (let i = 0; i < 150; i++) {
      const a = rnd() * Math.PI * 2, d = Math.pow(rnd(), 0.7) * S * 0.44;
      const len = S * (0.08 + 0.07 * rnd());
      leaf(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, a + Math.PI / 2 + (rnd() - 0.5) * 1.2, len, len * 0.38, 120 + rnd() * 135);
    }
  } else {
    // A spray of broad leaves on short stalks off a central twig.
    g.strokeStyle = '#8a7660';
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(S / 2, S); g.quadraticCurveTo(S * 0.47, S * 0.5, S / 2, S * 0.12); g.stroke();
    for (let i = 0; i < 40; i++) {
      const t = rnd();
      const len = S * (0.12 + 0.12 * rnd());
      leaf(S / 2 + (rnd() - 0.5) * 24, S * (0.15 + 0.8 * t), (rnd() - 0.5) * 2.8, len, len * (0.32 + 0.12 * rnd()), 140 + rnd() * 115);
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const textures = {};
export const leafTexture = (kind) => (textures[kind] ??= paintLeaves(kind));
