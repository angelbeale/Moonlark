// The moon: the floating island from the BLDG study (seed 7), scaled up to moon size.
// Its shape functions are the island's own (outline, hill, planting mound, path, soil cliffs,
// hanging underside); here they are measured in metres, ISLAND_SCALE times the study's size.
//
// Coordinates here are the island's own: +Y is "up" out of the planted top, the origin is the
// moon's centre (halfway through the slab under the middle of the island). world.js turns these
// into the moon's frame so that the planted top faces the planet.
//
// Physics: the island is a thin, curving slab, not a ball, so its ground can't be measured from
// one centre. Gravity pulls toward the slab's middle layer (see `core`): straight down into the
// planted top, as on the study's island, up into the underside, and in toward the edge round the
// rim. The ground is measured along that same line, from the core point out to where the slab
// ends (`exitDistance`), tested against the same cross-sections the mesh is built from, so what
// you see is what you walk on: the top, the soil cliffs and the underside alike.
import * as THREE from 'three';
import { createNoise2D, createNoise3D } from './vendor/simplex-noise.js';

export const ISLAND_SCALE = 5.5; // the study's island is about 22 m long; the moon is about 120 m
const S = ISLAND_SCALE;

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/* ---------- The study's island, in its own units (unchanged from BLDG's terrain.js) ---------- */
const LENGTH = 11, WIDTH = 6, SHEAR = 0.35;
function makeTerrain(seed = 7) {
  const random = rng(seed);
  const n2 = createNoise2D(random);
  const n3 = createNoise3D(random);
  const fbm = (x, z, octaves = 4) => {
    let sum = 0, amp = 0.5, f = 1;
    for (let i = 0; i < octaves; i++) { sum += amp * n2(x * f, z * f); f *= 2; amp *= 0.5; }
    return sum;
  };
  const ring = (t, freq, off) => n2(Math.cos(t) * freq + off, Math.sin(t) * freq - off);
  const radius = (t) => 1 + 0.13 * ring(t, 1.2, 3) + 0.05 * ring(t, 4, 7) + 0.015 * ring(t, 14, 1);
  const plan = (t, r) => {
    const z = WIDTH * r * Math.sin(t);
    return [LENGTH * r * Math.cos(t) + SHEAR * z, z];
  };
  const pathZ = (x) => 1.7 * Math.sin(x * 0.28 + 0.6) - 0.4;
  const path = (x, z) => smooth(0.95, 0.55, Math.abs(z - pathZ(x))) * smooth(3, 0.5, x);
  const green = (x, z) => {
    const mound = Math.exp(-((x + 0.5) ** 2 / 30 + (z - 0.6) ** 2 / 8));
    const g = smooth(0.25, 0.5, mound + 0.35 * fbm(x * 0.18 + 5, z * 0.18));
    return g * smooth(9, 5.5, x) * (1 - path(x, z));
  };
  // The ground as the study made it (the pond is cut into it below).
  const ground = (x, z) => {
    const h = 5.2 * smooth(-3, 13, x)
      + 0.7 * Math.exp(-((x + 0.5) ** 2 + (z - 0.6) ** 2) / 12)
      + 0.55 * fbm(x * 0.11, z * 0.11)
      + 0.06 * fbm(x * 0.9, z * 0.9, 2);
    return h - 0.1 * path(x, z);
  };
  // The pond: deep and steep-sided, with a ragged shore, near the middle of the island where the
  // path ends: the path runs down into it. Its water is a plane tilted part of the way with the
  // ground round it (POND_TILT of the hillside's slope), set in a bank that stays on that plane
  // out to RIM_FLAT before the ground eases back to the hillside by RIM_OUT. `pondD` is a plan
  // point's distance from the pond's centre as a fraction of its (lumpy) shoreline: < 1 is in the pond.
  const POND_X = 1.8, POND_Z = pathZ(POND_X), POND_R = 1.7, POND_DEPTH = 1.15;
  const POND_TILT = 0.5, RIM_FLAT = 1.3, RIM_OUT = 1.95;
  // Long and narrow, lying along the path where it runs in (POND_LONG and POND_WIDE times the
  // radius: about the same area as a round pond of radius POND_R).
  const POND_LONG = 1.45, POND_WIDE = 0.7;
  const POND_ANGLE = Math.atan(1.7 * 0.28 * Math.cos(POND_X * 0.28 + 0.6)); // the path's heading there (pathZ's slope)
  const PA_C = Math.cos(POND_ANGLE), PA_S = Math.sin(POND_ANGLE);
  /** The shoreline's distance from the pond's centre along plan direction (c, s). */
  const pondShore = (c, s) => {
    const u = c * PA_C + s * PA_S, v = s * PA_C - c * PA_S; // along and across the pond
    const oval = 1 / Math.hypot(u / POND_LONG, v / POND_WIDE);
    return POND_R * oval * (1 + 0.2 * n2(c * 1.3 + 20, s * 1.3 - 20) + 0.09 * n2(c * 3 + 30, s * 3 - 30) + 0.035 * n2(c * 7 - 40, s * 7 + 40));
  };
  const pondD = (x, z) => {
    const dx = x - POND_X, dz = z - POND_Z, d = Math.hypot(dx, dz);
    if (d > 5 * POND_R) return d / (2 * POND_R); // (well clear of it: anything over RIM_OUT will do)
    return d / pondShore(dx / (d || 1), dz / (d || 1));
  };
  // The plane of the ground round the pond: a least-squares fit over rings about its shore (the
  // rings are symmetric, so the fit comes apart into a mean and two slopes).
  let sy = 0, sxy = 0, szy = 0, sxx = 0, szz = 0, sn = 0;
  for (let i = 0; i < 64; i++) for (const f of [1.0, 1.25, 1.5, 1.75]) {
    const a = (i / 64) * Math.PI * 2, dx = Math.cos(a) * POND_R * f, dz = Math.sin(a) * POND_R * f;
    const y = ground(POND_X + dx, POND_Z + dz);
    sy += y; sxy += dx * y; szy += dz * y; sxx += dx * dx; szz += dz * dz; sn++;
  }
  const POND_LEVEL = sy / sn, POND_GX = POND_TILT * sxy / sxx, POND_GZ = POND_TILT * szy / szz;
  const pondPlane = (x, z) => POND_LEVEL + POND_GX * (x - POND_X) + POND_GZ * (z - POND_Z);
  // water: the surface, a little below the bank; gx, gz: its tilt (rise per unit along x and z).
  // A boulder stands in the water a little off the middle, on a shoal that rises to just under
  // the surface round it.
  const ROCK_A = POND_ANGLE + 1.9, ROCK_F = 0.42;
  const rockAt = { x: POND_X + Math.cos(ROCK_A) * ROCK_F * pondShore(Math.cos(ROCK_A), Math.sin(ROCK_A)),
                   z: POND_Z + Math.sin(ROCK_A) * ROCK_F * pondShore(Math.cos(ROCK_A), Math.sin(ROCK_A)) };
  const pond = { x: POND_X, z: POND_Z, r: POND_R, depth: POND_DEPTH, level: POND_LEVEL, gx: POND_GX, gz: POND_GZ, water: POND_LEVEL - 0.06, waterAt: (x, z) => pondPlane(x, z) - 0.06, shore: pondShore, rock: rockAt };
  const height = (x, z) => {
    const h = ground(x, z);
    const d = pondD(x, z);
    if (d > RIM_OUT) return h;
    const level = h + (pondPlane(x, z) - h) * smooth(RIM_OUT, RIM_FLAT, d);
    const bed = level - POND_DEPTH * smooth(1.0, 0.55, d);
    const shoal = pondPlane(x, z) - 0.16 - bed;
    const near = Math.exp(-((x - rockAt.x) ** 2 + (z - rockAt.z) ** 2) / 0.28);
    return shoal > 0 && near > 0.01 ? bed + shoal * near : bed;
  };
  const normal = (x, z) => {
    const e = 0.05;
    return new THREE.Vector3(height(x - e, z) - height(x + e, z), 2 * e, height(x, z - e) - height(x, z + e)).normalize();
  };
  const thickness = (t) =>
    1.0 + 0.45 * (0.5 + 0.5 * ring(t, 2, 11)) + 0.35 * Math.abs(ring(t, 9, 3)) + 0.12 * Math.abs(ring(t, 25, 5));
  const bottom = (t) => {
    const [x, z] = plan(t, radius(t));
    return height(x, z) - thickness(t);
  };
  const top = (t, v) => {
    const [x, z] = plan(t, v * radius(t));
    return new THREE.Vector3(x, height(x, z), z);
  };
  const randomTop = (rand, margin = 0.04) => top(rand() * Math.PI * 2, Math.sqrt(rand()) * (1 - margin));
  /** Plan angle and fraction (of the way to the edge at radius 1) of a plan point. */
  const unplan = (x, z) => {
    const zz = z / WIDTH, xx = (x - SHEAR * z) / LENGTH;
    return [Math.atan2(zz, xx), Math.hypot(xx, zz)];
  };
  return { n2, n3, fbm, smooth, radius, plan, unplan, path, pathZ, green, ground, height, pond, pondD, normal, thickness, bottom, top, randomTop };
}

export const T = makeTerrain(7);

// Average soil thickness under the edge: the underside's middle hangs at this depth all round.
let THICK_AVG = 0;
for (let i = 0; i < 360; i++) THICK_AVG += T.thickness((i / 360) * Math.PI * 2) / 360;

/** The underside: from the bottom of the cliff (g = 0) to the middle (g = 1). Study units. */
function underside(t, g) {
  const r = T.radius(t) * 0.9 * (1 - g);
  const [x, z] = T.plan(t, r);
  // The edge's jagged depth evens out quickly inward (at moon size it would run in as ridges).
  const thick = T.thickness(t) + (THICK_AVG - T.thickness(t)) * smooth(0, 0.3, g);
  return [r, T.ground(x, z) - thick - 0.5 * (1 - (1 - g) ** 2) + 0.2 * T.n2(x * 0.4, z * 0.4)];
}

/* ---------- Cross-sections: the outline of the slab in each plan direction ---------- */
const NT = 480; // plan directions round the island
const TOPN = 110, SIDE = 14, BOT = 18; // points across the top, down the cliff, under the bottom
// Plan fraction of each point across the top: close together over the middle (where the pond is),
// spaced as before out toward the rim.
const TOP_V = new Float32Array(TOPN + 1);
for (let r = 0; r <= TOPN; r++) TOP_V[r] = r <= 80 ? (0.6 * r) / 80 : 0.6 + (0.4 * (r - 80)) / (TOPN - 80);
const NP = TOPN + 1 + SIDE + BOT; // points per cross-section
// The moon's centre: halfway between the top and the bottom under the middle of the island.
const Y_TOP0 = T.ground(0, 0);
const Y_BOT0 = underside(0, 1)[1];
const CY = (S * (Y_TOP0 + Y_BOT0)) / 2;
// Per cross-section: plan fraction r (study units) and height y (metres from the centre) of each
// point, from the middle of the top, out to the edge, down the cliff, and back under to the middle.
const SEC_R = new Float32Array(NT * NP);
const SEC_Y = new Float32Array(NT * NP);
const SEC_KIND = new Uint8Array(NP); // 0 top, 1 cliff, 2 underside (for colouring)
for (let i = 0; i < NT; i++) {
  const t = (i / NT) * Math.PI * 2;
  let k = i * NP;
  for (let r = 0; r <= TOPN; r++, k++) {
    const v = TOP_V[r];
    const [x, z] = T.plan(t, v * T.radius(t));
    SEC_R[k] = v * T.radius(t);
    SEC_Y[k] = S * T.height(x, z) - CY;
    SEC_KIND[k - i * NP] = 0;
  }
  const edge = T.top(t, 1);
  for (let s = 1; s <= SIDE; s++, k++) {
    const f = s / SIDE;
    const y = edge.y + (T.bottom(t) - edge.y) * Math.pow(f, 1.1);
    // Cliff face: lumpy, receding a little toward the bottom.
    const out = 1 + 0.02 * T.n3(Math.cos(t) * 6, Math.sin(t) * 6, y * 1.5) + 0.008 * T.n3(Math.cos(t) * 30, Math.sin(t) * 30, y * 6) - 0.03 * f - 0.06 * f ** 3;
    SEC_R[k] = T.radius(t) * out;
    SEC_Y[k] = S * y - CY;
    SEC_KIND[k - i * NP] = 1;
  }
  for (let b = 1; b <= BOT; b++, k++) {
    const [r, y] = underside(t, b / BOT);
    SEC_R[k] = r;
    SEC_Y[k] = S * y - CY;
    SEC_KIND[k - i * NP] = 2;
  }
}
// Plan length of a cross-section (metres per unit of plan fraction).
const planLength = (t) => {
  const [x, z] = T.plan(t, 1);
  return S * Math.hypot(x, z);
};

/** Is island point (x, y, z) (metres) inside the slab? Tested against the cross-sections either side. */
export function inside(x, y, z) {
  const [t, r] = T.unplan(x / S, z / S);
  if (r > 1.3) return false;
  const tt = ((((t / (Math.PI * 2)) % 1) + 1) % 1) * NT;
  const i0 = Math.floor(tt) % NT, i1 = (i0 + 1) % NT, f = tt - Math.floor(tt);
  const o0 = i0 * NP, o1 = i1 * NP;
  // Crossing count in the (r, y) half-plane; the section is closed along the axis r = 0.
  let inPoly = false;
  let pr = 0, py = SEC_Y[o0 + NP - 1] * (1 - f) + SEC_Y[o1 + NP - 1] * f;
  for (let k = 0; k < NP; k++) {
    const cr = SEC_R[o0 + k] * (1 - f) + SEC_R[o1 + k] * f;
    const cy = SEC_Y[o0 + k] * (1 - f) + SEC_Y[o1 + k] * f;
    if ((cy > y) !== (py > y) && r < pr + ((y - py) * (cr - pr)) / (cy - py)) inPoly = !inPoly;
    pr = cr; py = cy;
  }
  return inPoly;
}

/** Distance from island point c (inside the slab) along unit direction u to where it comes out. */
export function exitDistance(c, u) {
  const STEP = 0.6;
  let lo = 0, hi = 0;
  for (let s = STEP; s < 2 * ISLAND_REACH_EST; s += STEP) {
    if (!inside(c.x + u.x * s, c.y + u.y * s, c.z + u.z * s)) { hi = s; break; }
    lo = s;
  }
  if (!hi) return lo;
  for (let i = 0; i < 12; i++) {
    const m = (lo + hi) / 2;
    if (inside(c.x + u.x * m, c.y + u.y * m, c.z + u.z * m)) lo = m; else hi = m;
  }
  return (lo + hi) / 2;
}
const ISLAND_REACH_EST = 80;

/** How far the island reaches from its centre, at most. */
export const ISLAND_REACH = (() => {
  let m = 0;
  for (let i = 0; i < NT; i++) {
    const L = planLength((i / NT) * Math.PI * 2);
    for (let k = 0; k < NP; k++) m = Math.max(m, Math.hypot(SEC_R[i * NP + k] * L, SEC_Y[i * NP + k]));
  }
  return m;
})();

/**
 * The nearest point of the slab's middle layer to island point q (metres): under the planted top
 * at half the soil's depth, kept in from the edge. Gravity pulls toward it. Writes into out.
 */
export function core(q, out) {
  const x = q.x / S, z = q.z / S;
  const [t, r] = T.unplan(x, z);
  const rc = Math.min(r, 0.8 * T.radius(t));
  const [cx, cz] = r > 1e-9 ? T.plan(t, rc) : [0, 0];
  // Under the pond the top dips deep into the slab: keep the core between its bed and the underside.
  const top = T.height(cx, cz);
  return out.set(S * cx, S * (top - 0.5 * THICK_AVG + 0.35 * Math.max(0, T.ground(cx, cz) - top)) - CY, S * cz);
}

/** A point on the planted top, in metres from the centre, for a plan point (study units). */
export function topPoint(x, z, out = new THREE.Vector3()) {
  return out.set(S * x, S * T.height(x, z) - CY, S * z);
}

/* ---------- The mesh: the cross-sections joined up, painted like the study's island ---------- */
const C = (hex) => new THREE.Color(hex);
const STRAW = C('#c9a663'), STRAW_LIGHT = C('#e0c98f'), DIRT = C('#d8c6a0');
const MEADOW = C('#76803f'), PATH = C('#e6d9bb'), RIM = C('#8a6a45');
const WET = C('#4a4a2c'), MUD = C('#2e2a22');
const TOPSOIL = C('#4e3a2a'), SOIL = C('#866547'), CLAY = C('#a88560'), DEEP = C('#5a4431');

export function islandGeometry() {
  const pos = new Float32Array(NT * NP * 3);
  const col = new Float32Array(NT * NP * 3);
  const ground = new Float32Array(NT * NP * 2); // bare rock, sparse ground (the terrain's close-up detail)
  const c = new THREE.Color();
  for (let i = 0; i < NT; i++) {
    const t = (i / NT) * Math.PI * 2;
    const edgeY = T.top(t, 1).y;
    for (let k = 0; k < NP; k++) {
      const j = i * NP + k;
      const [x, z] = T.plan(t, SEC_R[j]);
      const y = (SEC_Y[j] + CY) / S; // study units, for the colours
      pos[j * 3] = S * x; pos[j * 3 + 1] = SEC_Y[j]; pos[j * 3 + 2] = S * z;
      if (SEC_KIND[k] === 0) {
        const v = TOP_V[k];
        const pd = T.pondD(x, z);
        const n = T.fbm(x * 0.35, z * 0.35, 3);
        c.copy(STRAW).lerp(STRAW_LIGHT, 0.5 + 0.5 * n);
        c.lerp(DIRT, smooth(0.25, 0.55, T.fbm(x * 0.2 + 9, z * 0.2, 3)) * 0.7);
        c.lerp(MEADOW, T.green(x, z) * 0.85);
        c.lerp(PATH, T.path(x, z));
        c.lerp(RIM, smooth(0.965, 1, v) * 0.6);
        // The pond: a dark, wet shore, then mud down its sides.
        if (pd < 1.25) c.lerp(WET, smooth(1.25, 1.0, pd) * 0.7).lerp(MUD, smooth(1.0, 0.85, pd));
        ground[j * 2 + 1] = (1 - 0.9 * T.green(x, z)) * (1 - T.path(x, z)) * smooth(1.0, 1.3, pd);
      } else if (SEC_KIND[k] === 1) {
        const f = (k - TOPN) / SIDE;
        const depth = edgeY - y;
        const strata = 0.5 + 0.5 * Math.sin(y * 9 + 2.5 * T.n3(x * 0.3, y * 0.5, z * 0.3));
        c.copy(SOIL).lerp(CLAY, strata * 0.55);
        c.lerp(TOPSOIL, 1 - smooth(0.12, 0.35, depth));
        c.lerp(DEEP, smooth(0.55, 1, f) * 0.6);
        c.multiplyScalar(0.88 + 0.2 * T.n3(x * 2.5, y * 2.5, z * 2.5));
        ground[j * 2] = 0.55; // the cliff sides: earth breaking into blocks
      } else {
        c.copy(DEEP).multiplyScalar(0.85 + 0.25 * T.n2(x * 1.5, z * 1.5));
        ground[j * 2] = 0.4;
      }
      col[j * 3] = c.r; col[j * 3 + 1] = c.g; col[j * 3 + 2] = c.b;
    }
  }
  const index = [];
  for (let i = 0; i < NT; i++) {
    const i2 = (i + 1) % NT;
    for (let k = 0; k < NP - 1; k++) {
      const a = i * NP + k, b = i2 * NP + k;
      index.push(a, b, a + 1, b, b + 1, a + 1); // counter-clockwise seen from outside
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aGround', new THREE.BufferAttribute(ground, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/* ---------- The pond's water ---------- */
/** Height of the pond's water (metres from the centre, island frame). */
export const POND_WATER_Y = S * T.pond.water - CY; // at its centre
/** The pond's water plane in metres (island frame): y = a + bx·x + bz·z. */
export const POND_PLANE = {
  a: S * (T.pond.water - T.pond.gx * T.pond.x - T.pond.gz * T.pond.z) - CY,
  bx: T.pond.gx,
  bz: T.pond.gz,
};
/** Is island point q (metres) over the pond's water? */
export const overPond = (q) => T.pondD(q.x / S, q.z / S) < 0.97;
/** The centre of the island's own (study-unit) frame, in metres from the moon's centre: plants are placed in study units under this. */
export const ISLAND_OFFSET_Y = -CY;

/** n points round the rim of the planted top, in island metres (for the light falling from it). */
export function rimPoints(n) {
  return Array.from({ length: n }, (_, i) => {
    const e = T.top((i / n) * Math.PI * 2, 1);
    return new THREE.Vector3(S * e.x, S * e.y - CY, S * e.z);
  });
}

/**
 * Where island point q (metres) is over the planted top: `edge` is how far out toward the rim it
 * is (1 = right over the edge) and `h` its height above the top surface (measured over the rim's
 * edge for points beyond it).
 */
export function overTop(q) {
  const x = q.x / S, z = q.z / S;
  const [t, r] = T.unplan(x, z);
  const R = T.radius(t);
  const [cx, cz] = r > 1e-9 ? T.plan(t, Math.min(r, R)) : [0, 0];
  return { edge: r / R, h: q.y - (S * T.height(cx, cz) - CY) };
}

/**
 * The island's pull at island point q (metres), on its planted side only: toward the nearest
 * part of the garden (aimed a little below it, so right over the top it's straight down, and
 * from out past the rim it draws you in over the garden). Writes the direction into out (island
 * frame, unit length) and returns { h, dist, beyond }: height above the top (over the rim's edge
 * beyond it), distance to the garden, and how far out past the rim (0 over the top).
 */
export function topPull(q, out) {
  const x = q.x / S, z = q.z / S;
  const [t, r] = T.unplan(x, z);
  const R = T.radius(t);
  const [cx, cz] = r > 1e-9 ? T.plan(t, Math.min(r, 0.92 * R)) : [0, 0];
  out.set(S * cx - q.x, S * T.height(cx, cz) - CY - 4 - q.y, S * cz - q.z);
  const dist = Math.max(0, out.length() - 4);
  out.normalize();
  const [ex, ez] = r > 1e-9 ? T.plan(t, Math.min(r, R)) : [0, 0];
  const beyond = r > R ? Math.hypot(q.x - S * ex, q.z - S * ez) : 0;
  return { h: q.y - (S * T.height(ex, ez) - CY), dist, beyond };
}
