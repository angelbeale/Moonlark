// Procedural trees in the spirit of EZ-Tree ("Fractals to Forests", Codrops 2025): a trunk grows
// in sections, and branches sprout from it level by level. Each section tapers, curls a little at
// random (gnarliness, stronger on thin wood), twists, and bends toward a growth force (up toward
// the light, or down under its own weight). The last level of branches carries leaf cards:
// textured quads cut out by an alpha test.
// Forking (forks, per level; user: the trees looked like posts): a branch ends by splitting at its tip
// into forks[level] limbs (now and then one more), one a little straighter and longer than the others,
// as in a real broadleaf crown, instead of one trunk running to the top with branches off its sides.
//
// growTree(preset, r) returns { wood, leaves }: two BufferGeometries in the tree's own space
// (+Y up, base at the origin). wood has position/normal/color/foliage, non-indexed so it merges
// with the other hand-built parts; leaves adds uv.
import * as THREE from 'three';

const Y = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);

const FORK_COLLAR = 1.2; // × its parent's tip radius: how far up a forked limb narrows to its own size
const FORK_NECK = 0.25; // of the way back to its parent's size, at the collar's top
const KNOB_MIN = 0.07; // m: thinner forking wood gets no knob
const FORK_MIN_UP = 0.15; // a forked limb's least upward lean at its start (the sine of its angle over level)
const UPRIGHT = new THREE.Quaternion();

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
  const _ax = new THREE.Vector3();
  const _unturn = new THREE.Quaternion();

  /** Grow one branch: rings of vertices, section by section. Returns its sections for children. */
  function grow(b) {
    const sectionsN = at(o.sections, b.level);
    // (A limb forked off thick wood has as many sides as the wood it grows from: user, no crease where they meet.)
    const segs = (b.segsUsed = Math.max(at(o.segments, b.level), b.base && b.base.radius > KNOB_MIN ? b.parentSegs : 0));
    const taper = at(o.taper, b.level);
    const gnarl = at(o.gnarliness, b.level);
    twistQ.setFromAxisAngle(Y, at(o.twist, b.level));
    const origin = b.origin.clone();
    const q = b.q.clone();
    const sections = [];
    const first = wood.pos.length / 3;
    // A forked limb (b.base: its parent's tip) starts as that tip's ring itself, the same size and set
    // square to the parent (user: a step where trunk and limb met), and narrows to its own size in a short
    // collar (FORK_COLLAR × that ring's radius) along its own way: spread over a whole section, the bark
    // between the two stretched into a slanting flap (user: a pinch at the joints).
    let rings = 0, collar = 0;
    if (b.base && b.base.radius > KNOB_MIN) { // (thin wood: too small to see, no collar)
      ringAt(origin, b.base.q, b.base.radius, segs, b.level, 0, 0);
      rings++;
      collar = Math.min(b.base.radius * FORK_COLLAR, b.length * 0.3);
      origin.addScaledVector(n.copy(Y).applyQuaternion(q), collar);
    }
    const step = (b.length - collar) / sectionsN;
    const forking = b.level < o.levels && at(o.forks ?? 0, b.level) > 0; // (its tip: where its limbs start, as thick)
    for (let i = 0; i <= sectionsN; i++) {
      let radius = i === sectionsN && !forking ? 0.002 : b.radius * (1 - taper * (i / sectionsN));
      if (i === 0 && b.base) radius += (b.base.radius - b.radius) * FORK_NECK; // (the collar's top: still a little fuller)
      ringAt(origin, q, radius, segs, b.level, 0, 0);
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
    // A forking branch's open end closed with a rounded knob, filling the crotch between its limbs (else
    // the open tube showed through there as a dark line).
    rings += sectionsN + 1;
    if (forking && sections[sectionsN].radius > KNOB_MIN) { // (on thin wood too small to see)
      const r0 = sections[sectionsN].radius;
      for (const [up, k, tilt] of [[0.45, 0.65, 0.55], [0.75, 0.002, 1]]) { ringAt(origin, q, r0 * k, segs, b.level, r0 * up, tilt); rings++; }
    }
    const ring = segs + 1;
    for (let i = 0; i < rings - 1; i++) {
      for (let j = 0; j < segs; j++) {
        const a = first + i * ring + j;
        const b2 = a + ring;
        wood.idx.push(a, b2, a + 1, a + 1, b2, b2 + 1);
      }
    }
    return sections;
  }

  /** One ring of bark round centre (frame rq), lifted along its axis by lift; its normals tipped that
   * way by tilt (0 straight out … 1 along the axis: a knob's rounded end). */
  function ringAt(centre, rq, radius, segs, level, lift, tilt) {
    const ax = _ax.copy(Y).applyQuaternion(rq);
    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      n.set(Math.cos(a), 0, Math.sin(a)).applyQuaternion(rq);
      v.copy(n).multiplyScalar(radius).add(centre).addScaledVector(ax, lift);
      if (tilt) n.multiplyScalar(1 - tilt).addScaledVector(ax, tilt).normalize();
      wood.pos.push(v.x, v.y, v.z);
      wood.nor.push(n.x, n.y, n.z);
      // Bark: streaky between two tones, a touch darker toward the ground.
      const k = 0.5 + 0.5 * Math.sin(a * 3 + v.y * 2.3 + level * 1.7) * Math.sin(v.y * 7.1 + a);
      c.copy(barkA).lerp(barkB, k).multiplyScalar(0.8 + 0.2 * Math.min(1, v.y / 4));
      if (o.barkMarks && Math.sin(v.y * 5.3 + a * 2) * Math.sin(v.y * 1.7 - a * 3) > 0.55) c.setRGB(0.12, 0.11, 0.1);
      wood.col.push(c.r, c.g, c.b);
    }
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
    const forks = at(o.forks ?? 0, b.level);
    if (forks > 0) {
      // Its tip splits into limbs, spread evenly round it: the first leads (straighter, longer).
      const nf = forks + (r() < (o.forkExtra ?? 0.2) ? 1 : 0);
      const tip = along(sections, 1);
      const turnF = rand(0, Math.PI * 2);
      for (let i = 0; i < nf; i++) {
        const lead = i === 0;
        const turn = turnF + (i / nf) * Math.PI * 2 + rand(-0.35, 0.35);
        // (The turn round the parent that picks its way, taken back off about its own length: else its
        // bark rings were turned that much against the parent's, and the joint looked twisted: user.)
        const qf = sprout(tip.q, at(o.angle, level) * (lead ? rand(0.25, 0.6) : rand(0.85, 1.3)), turn).multiply(_unturn.setFromAxisAngle(Y, -turn));
        // (Never setting off below level-ish: a limb aimed down is turned up to FORK_MIN_UP.)
        const up = v.copy(Y).applyQuaternion(qf).y;
        if (up < FORK_MIN_UP) qf.rotateTowards(UPRIGHT, Math.acos(Math.max(-1, up)) - Math.acos(FORK_MIN_UP));
        queue.push({
          origin: tip.origin,
          base: tip,
          parentSegs: b.segsUsed,
          q: qf,
          length: at(o.length, level) * (lead ? rand(1.0, 1.2) : rand(0.75, 1.05)),
          radius: Math.max(0.03, at(o.radius, level) * tip.radius * (lead ? 1.05 : rand(0.85, 1))),
          level,
        });
      }
    }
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
  o.children = o.children.map((c) => (o.forks ? Math.round(c * rand(0.6, 1.4)) : Math.max(2, Math.round(c * rand(0.7, 1.35)))));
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

/** Tree presets: heights at scale 1 are roughly broadleaf 11 m, birch 12 m, pine 18 m, spreader 18 m (25 m wide), giant 26 m. All but the pine and the twig bush fork (forks). */
export const TREE_PRESETS = {
  broadleaf: {
    levels: 5,
    length: [3.11, 2.52, 2, 1.48, 1.04, 0.67],
    radius: [0.42, 0.74, 0.76, 0.76, 0.76, 0.7],
    taper: [0.3, 0.3, 0.3, 0.35, 0.5, 0.8],
    sections: [6, 4, 3, 3, 2, 2],
    segments: [8, 6, 5, 4, 3, 3],
    angle: [0, 30, 28, 26, 28, 34],
    forks: [3, 2, 2, 2, 2],
    children: [0, 0, 0, 0, 1],
    start: [0, 0.3, 0.3, 0.3, 0.3, 0.2],
    falloff: [0, 0, 0, 0, 0, 0],
    twist: [0.03, 0.05, 0, 0, 0, 0],
    gnarliness: [0.025, 0.06, 0.08, 0.1, 0.1, 0.1],
    force: { direction: UP, strength: 0.002 },
    bark: ['#5e4834', '#3a2a1d'],
    leafColor: '#5f8f3a',
    leaves: { count: 8, size: 1.25, angle: 35, start: 0.1 },
    texture: 'broad',
  },
  birch: {
    levels: 5,
    length: [4.68, 2.59, 1.94, 1.44, 1.01, 0.58],
    radius: [0.24, 0.76, 0.76, 0.76, 0.74, 0.7],
    taper: [0.3, 0.3, 0.3, 0.4, 0.6, 0.8],
    sections: [7, 4, 3, 3, 2, 2],
    segments: [6, 5, 4, 3, 3, 3],
    angle: [0, 22, 25, 28, 32, 40],
    forks: [2, 2, 2, 2, 2],
    children: [0, 0, 0, 0, 1],
    start: [0, 0.4, 0.3, 0.3, 0.2, 0.2],
    falloff: [0, 0, 0, 0, 0, 0],
    twist: [0.02, 0.04, 0, 0, 0, 0],
    gnarliness: [0.02, 0.05, 0.07, 0.08, 0.08, 0.08],
    force: { direction: UP, strength: 0.003 },
    bark: ['#e9e6df', '#cfc9bd'],
    barkMarks: true,
    leafColor: '#86b54c',
    leaves: { count: 7, size: 0.85, angle: 40, start: 0.1 },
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
    levels: 5,
    length: [3.69, 4.92, 3.69, 2.46, 1.64, 0.98],
    radius: [0.7, 0.72, 0.74, 0.74, 0.74, 0.7],
    taper: [0.3, 0.3, 0.3, 0.35, 0.5, 0.8],
    sections: [6, 6, 4, 3, 2, 2],
    segments: [9, 6, 5, 4, 3, 3],
    angle: [0, 52, 36, 30, 32, 38],
    forks: [3, 2, 2, 2, 2],
    children: [0, 0, 0, 0, 1],
    start: [0, 0.3, 0.3, 0.3, 0.3, 0.2],
    falloff: [0, 0, 0, 0, 0, 0],
    twist: [0.02, 0.04, 0, 0, 0, 0],
    gnarliness: [0.02, 0.05, 0.07, 0.09, 0.1, 0.1],
    force: { direction: UP, strength: 0.004 },
    bark: ['#655443', '#3d3127'],
    leafColor: '#557f36',
    leaves: { count: 8, size: 1.75, angle: 40, start: 0.1 },
    texture: 'broad',
  },
  giant: {
    levels: 6,
    length: [7.2, 5.6, 4.4, 3.2, 2.4, 1.6, 1.04],
    radius: [0.85, 0.74, 0.76, 0.76, 0.76, 0.74, 0.7],
    taper: [0.3, 0.3, 0.3, 0.3, 0.35, 0.5, 0.8],
    sections: [8, 6, 4, 3, 3, 2, 2],
    segments: [10, 7, 6, 5, 4, 3, 3],
    angle: [0, 30, 28, 27, 28, 32, 36],
    forks: [2, 2, 2, 2, 2, 2],
    children: [0, 0, 0, 0, 0, 1],
    start: [0, 0.3, 0.3, 0.3, 0.3, 0.3, 0.2],
    falloff: [0, 0, 0, 0, 0, 0, 0],
    twist: [0.02, 0.04, 0, 0, 0, 0, 0],
    gnarliness: [0.015, 0.04, 0.06, 0.08, 0.1, 0.1, 0.1],
    force: { direction: UP, strength: 0.002 },
    bark: ['#6f6252', '#463b30'],
    leafColor: '#4f7a34',
    leaves: { count: 8, size: 1.9, angle: 40, start: 0.1 },
    texture: 'broad',
  },
  // Tall broadleaf (about 19 m): a straighter trunk forking into a high, narrow crown.
  tall: {
    levels: 5,
    length: [6.08, 4.18, 3.27, 2.43, 1.75, 1.14],
    radius: [0.6, 0.75, 0.76, 0.76, 0.76, 0.7],
    taper: [0.3, 0.3, 0.3, 0.35, 0.5, 0.8],
    sections: [8, 5, 4, 3, 2, 2],
    segments: [8, 6, 5, 4, 3, 3],
    angle: [0, 24, 27, 30, 32, 38],
    forks: [2, 2, 2, 2, 2],
    children: [0, 0, 0, 0, 1],
    start: [0, 0.4, 0.3, 0.3, 0.3, 0.2],
    falloff: [0, 0, 0, 0, 0, 0],
    twist: [0.02, 0.05, 0, 0, 0, 0],
    gnarliness: [0.02, 0.06, 0.08, 0.1, 0.1, 0.1],
    force: { direction: UP, strength: 0.003 },
    bark: ['#5e4834', '#3a2a1d'],
    leafColor: '#5a8838',
    leaves: { count: 9, size: 1.3, angle: 35, start: 0.1 },
    texture: 'broad',
  },
  // From the floating island, about 2.4× its size: a leaning trunk, long limbs, a flat olive crown.
  savanna: {
    levels: 4,
    length: [1.98, 2.64, 2.11, 1.45, 0.92],
    radius: [0.36, 0.74, 0.74, 0.74, 0.7],
    taper: [0.3, 0.3, 0.35, 0.5, 0.8],
    sections: [5, 5, 4, 3, 2],
    segments: [8, 6, 4, 3, 3],
    angle: [0, 45, 36, 32, 38],
    forks: [3, 2, 2, 2],
    children: [0, 0, 0, 1],
    start: [0, 0.3, 0.3, 0.3, 0.2],
    falloff: [0, 0, 0, 0, 0],
    twist: [0.02, 0.04, 0, 0, 0],
    gnarliness: [0.05, 0.07, 0.09, 0.1, 0.1],
    force: { direction: UP, strength: 0.003 },
    bark: ['#6a5848', '#40342a'],
    leafColor: '#8e9b78',
    leaves: { count: 12, size: 1.8, angle: 45, start: 0.1 },
    texture: 'small',
  },
  // Stone pine (about 13 m): a tall trunk in rust-orange bark, leaning and twisting, long limbs
  // only up top reaching outward, and the needles in flat, layered dark blue-green pads.
  stonePine: {
    levels: 4,
    length: [5.07, 3.9, 2.73, 1.87, 1.09],
    radius: [0.7, 0.72, 0.74, 0.74, 0.7],
    taper: [0.3, 0.3, 0.35, 0.5, 0.75],
    sections: [8, 6, 4, 3, 2],
    segments: [10, 6, 5, 4, 3],
    angle: [0, 40, 40, 35, 40],
    forks: [3, 2, 2, 2],
    children: [0, 0, 0, 1],
    start: [0, 0.3, 0.3, 0.3, 0.3],
    falloff: [0, 0, 0, 0, 0],
    twist: [0.06, 0.05, 0, 0, 0],
    gnarliness: [0.06, 0.08, 0.1, 0.1, 0.1],
    force: { direction: UP, strength: 0.0025 },
    trunkLean: 0.38,
    bark: ['#b8622e', '#7a3a1c'],
    leafColor: '#4d7d68',
    leaves: { count: 9, size: 3.2, angle: 30, start: 0.2, flat: true },
    texture: 'pad',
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
