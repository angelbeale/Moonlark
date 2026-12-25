// The moons: floating islands like the one in the BLDG study (seed 7), scaled up to moon size.
// Their shape functions are the study island's own (outline, hill, planting mound, path, soil
// cliffs, hanging underside); here they are measured in metres, ISLAND_SCALE times the study's size.
// `makeIsland` builds one from a spec: the first moon is the study's island itself (ISLAND); the
// second (ISLAND2) is rounder, has no path, and two small ponds instead of the one large one.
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

/* ---------- The islands' specs (study units) ---------- */
// The first moon: the study's island, from BLDG's terrain.js. A long hillside, a planting mound and
// one long pond with a boulder in it. Where the study's path ran down into the pond there is a
// clearing instead (user, 2026-12-17): the grass thins out into it, and it is green, furred like the
// planet's ground and strewn with rocks and pebbles.
const STUDY_SPEC = {
  seed: 7,
  length: 11, width: 6, shear: 0.35,
  clearing: true,
  hill: (x) => 5.2 * smooth(-3, 13, x),
  mound: (x, z) => 0.7 * Math.exp(-((x + 0.5) ** 2 + (z - 0.6) ** 2) / 12),
  greenMound: (x, z) => Math.exp(-((x + 0.5) ** 2 / 30 + (z - 0.6) ** 2 / 8)),
  greenEnd: [9, 5.5], // the planting gives out toward the high (dry) end, between these x
  savannaX: 6, // the airy tree stands on the dry slope past this x
  // The pond, near the middle where the clearing ends (it runs down into it): long and narrow,
  // lying along the clearing where it runs in (about the same area as a round pond of radius r).
  ponds: [{ x: 1.8, z: null, r: 1.7, depth: 1.15, long: 1.45, wide: 0.7, angle: null, rock: true }],
};
// The second moon: rounder (not much longer than wide), a gentler hillside, no path, its planting
// off to one side, and two small ponds.
const ROUND_SPEC = {
  seed: 23,
  length: 8.5, width: 7.2, shear: 0.15,
  clearing: false,
  hill: (x) => 3.6 * smooth(-6, 10, x),
  // The planting (and the mound under it) sits off to one side, toward the low end and one edge,
  // not in the middle (user, 2026-12-17): it was (-1, 0.4).
  mound: (x, z) => 0.8 * Math.exp(-((x + 4.6) ** 2 + (z - 3) ** 2) / 14),
  greenMound: (x, z) => Math.exp(-((x + 4.6) ** 2 / 20 + (z - 3) ** 2 / 13)),
  greenEnd: [7.4, 4.6],
  savannaX: 4.4,
  ponds: [
    { x: -3.1, z: -2.3, r: 1.0, depth: 0.9, long: 1.25, wide: 0.82, angle: 0.55, rock: false },
    { x: 2.3, z: 2.3, r: 0.9, depth: 0.85, long: 1.2, wide: 0.85, angle: -0.8, rock: false },
  ],
};

// The third moon: a fifth of the second's size (length and width), a little round hummock with a
// planted middle, no pond and no path. Its slab is thinner, and it carries a fraction of the
// planting (plants: their counts scale by its area against the study's island; see islandPlants.js).
// Where its boulder stood, a small round clearing like the first moon's (user, 2026-12-17); no boulder.
const TINY_SPEC = {
  seed: 41,
  length: 1.7, width: 1.44, shear: 0.03,
  clearing: { x: -0.38, z: -0.18, r0: 0.28, r1: 0.72 },
  boulder: false,
  hill: (x) => 0.35 * smooth(-1.6, 2.2, x),
  mound: (x, z) => 0.25 * Math.exp(-(x * x + z * z) / 0.8),
  greenMound: (x, z) => Math.exp(-(x * x / 1.1 + z * z / 0.8)),
  greenEnd: [1.7, 1.0],
  savannaX: Infinity, // (no room for the airy tree)
  thick: 0.45,
  plants: { share: (1.7 * 1.44) / (11 * 6), grove: 1, twigs: 1, tree: 0.6 }, // (its one tree smaller, for the island's size)
  ponds: [],
};

// The new world's moon, broken in two (user): two long, narrow halves (world.js MOON_B, MOON_B2), end to
// end along their length, the first bigger than the other (user), a small moon between them, planted at the usual size, their ground the rusty red sand
// of Mars, with the new world's sage planting. Each has one pond; the clearing is on the first.
const MARS_PALETTE = {
    // (the top: a rusty ochre, between Mars red and the straw of the grass, so the grass sits into it: user)
    STRAW: new THREE.Color('#b07a45'), STRAW_LIGHT: new THREE.Color('#c79a5e'), DIRT: new THREE.Color('#a0663e'),
    MEADOW: new THREE.Color('#7f8452'), CLEARING: new THREE.Color('#858a58'), RIM: new THREE.Color('#874630'),
    WET: new THREE.Color('#5a3526'), MUD: new THREE.Color('#3a2419'),
    TOPSOIL: new THREE.Color('#6b3826'), SOIL: new THREE.Color('#9a5636'), CLAY: new THREE.Color('#c07a50'), DEEP: new THREE.Color('#5c3122'),
};
const HALF_SPEC = (o) => ({
  length: 14, width: 5.4, shear: 0.08,
  boulder: false,
  mound: (x, z) => 0.8 * Math.exp(-((x - o.mx) ** 2 / 40 + (z - 0.3) ** 2 / 5)),
  greenMound: (x, z) => Math.exp(-((x - o.mx) ** 2 / 60 + (z - 0.3) ** 2 / 6)),
  thick: 1.5,
  plants: { share: 0.5, grove: 2, twigs: 2, shrubs: 0.12 }, // (sparse: the grass and its fur fill in: user)
  palette: MARS_PALETTE,
  ...o,
});
const HALF_B1 = HALF_SPEC({
  seed: 59, mx: 1,
  length: 17, width: 6.4, plants: { share: 0.55, grove: 2, twigs: 2, shrubs: 0.12, grass: (17 * 6.4) / (11 * 6) },
  clearing: { x: -8, z: 0.2, r0: 1.2, r1: 3 },
  hill: (x) => 3 * smooth(-14, 14, x),
  greenEnd: [12, 8], savannaX: 7,
  ponds: [{ x: 2, z: -0.5, r: 1.5, depth: 1.2, long: 1.7, wide: 0.6, angle: 0.05, rock: true }],
});
const HALF_B2 = HALF_SPEC({
  seed: 61, mx: -2,
  length: 10.5, width: 4.4, plants: { share: 0.25, grove: 1, twigs: 1, shrubs: 0.12, grass: (10.5 * 4.4) / (11 * 6) },
  clearing: false,
  hill: (x) => 3 + 3 * smooth(-14, 14, x),
  greenEnd: [12, 6], savannaX: 5,
  ponds: [{ x: -3, z: 0.4, r: 1.0, depth: 1.0, long: 1.4, wide: 0.75, angle: -0.15, rock: false }],
});
// The little moon between the halves (user): the first world's small moon's size and make, in Mars sand.
const TINY_B = { ...TINY_SPEC, seed: 67, palette: MARS_PALETTE, plants: { ...TINY_SPEC.plants, shrubs: 0.12 } };

/* ---------- An island's shape, in study units ---------- */
function makeTerrain(spec) {
  const random = rng(spec.seed);
  const n2 = createNoise2D(random);
  const n3 = createNoise3D(random);
  const LENGTH = spec.length, WIDTH = spec.width, SHEAR = spec.shear;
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
  // The clearing: a band along the old path's line (pathZ), wider than the path was, its edge
  // wavering and fading out over about a study unit. clearingD: how far out from its middle a plan
  // point is (its edge made ragged by noise); clearingFade: it gives out up the slope past the pond.
  // A round clearing instead (spec.clearing = { x, z, r0, r1 }: the small moon's): bare within r0 of
  // its centre, fading out by r1, its edge wavering a little. Its clearingD is measured on the same
  // scale as the path's (0.55 at r0, 1.55 at r1), so the planting thins and shrinks into it alike.
  const spot = spec.clearing && spec.clearing !== true ? spec.clearing : null;
  const clearingD = spot
    ? (x, z) => 0.55 + (Math.hypot(x - spot.x, z - spot.z) + 0.25 * (spot.r1 - spot.r0) * fbm(x * 2.5 + 3, z * 2.5 - 7, 3) - spot.r0) / (spot.r1 - spot.r0)
    : (x, z) => Math.abs(z - pathZ(x)) + 0.35 * fbm(x * 0.45 + 3, z * 0.45 - 7, 3);
  const clearingFade = spot ? () => 1 : (x) => smooth(3, 0.6, x);
  const clearing = spec.clearing ? (x, z) => smooth(1.55, 0.55, clearingD(x, z)) * clearingFade(x) : () => 0;
  const [G1, G0] = spec.greenEnd;
  const green = (x, z) => {
    const g = smooth(0.25, 0.5, spec.greenMound(x, z) + 0.35 * fbm(x * 0.18 + 5, z * 0.18));
    return g * smooth(G1, G0, x) * (1 - clearing(x, z));
  };
  // The ground as the study made it (the ponds are cut into it below).
  const ground = (x, z) => {
    const h = spec.hill(x)
      + spec.mound(x, z)
      + 0.55 * fbm(x * 0.11, z * 0.11)
      + 0.06 * fbm(x * 0.9, z * 0.9, 2);
    return h;
  };
  // The ponds: deep and steep-sided, with a ragged shore. Each one's water is a plane tilted part
  // of the way with the ground round it (POND_TILT of the hillside's slope), set in a bank that
  // stays on that plane out to RIM_FLAT before the ground eases back to the hillside by RIM_OUT.
  // `D` is a plan point's distance from a pond's centre as a fraction of its (lumpy) shoreline:
  // < 1 is in the pond.
  const POND_TILT = 0.5, RIM_FLAT = 1.3, RIM_OUT = 1.95;
  const ponds = spec.ponds.map((ps, i) => {
    const X = ps.x, Z = ps.z ?? pathZ(X), R = ps.r;
    // (On the study's island the pond lies along the clearing's heading there: pathZ's slope.)
    const angle = ps.angle ?? Math.atan(1.7 * 0.28 * Math.cos(X * 0.28 + 0.6));
    const PA_C = Math.cos(angle), PA_S = Math.sin(angle);
    const o = 20 * i; // (each pond its own ragged shore)
    /** The shoreline's distance from the pond's centre along plan direction (c, s). */
    const shore = (c, s) => {
      const u = c * PA_C + s * PA_S, v = s * PA_C - c * PA_S; // along and across the pond
      const oval = 1 / Math.hypot(u / ps.long, v / ps.wide);
      return R * oval * (1 + 0.2 * n2(c * 1.3 + 20 + o, s * 1.3 - 20) + 0.09 * n2(c * 3 + 30, s * 3 - 30 - o) + 0.035 * n2(c * 7 - 40 + o, s * 7 + 40));
    };
    const D = (x, z) => {
      const dx = x - X, dz = z - Z, d = Math.hypot(dx, dz);
      if (d > 5 * R) return d / (2 * R); // (well clear of it: anything over RIM_OUT will do)
      return d / shore(dx / (d || 1), dz / (d || 1));
    };
    // The plane of the ground round the pond: a least-squares fit over rings about its shore (the
    // rings are symmetric, so the fit comes apart into a mean and two slopes).
    let sy = 0, sxy = 0, szy = 0, sxx = 0, szz = 0, sn = 0;
    for (let k = 0; k < 64; k++) for (const f of [1.0, 1.25, 1.5, 1.75]) {
      const a = (k / 64) * Math.PI * 2, dx = Math.cos(a) * R * f, dz = Math.sin(a) * R * f;
      const y = ground(X + dx, Z + dz);
      sy += y; sxy += dx * y; szy += dz * y; sxx += dx * dx; szz += dz * dz; sn++;
    }
    const level = sy / sn, gx = POND_TILT * sxy / sxx, gz = POND_TILT * szy / szz;
    const planeAt = (x, z) => level + gx * (x - X) + gz * (z - Z);
    // A boulder stands in the water a little off the middle, on a shoal that rises to just under
    // the surface round it (the study's pond only).
    let rock = null;
    if (ps.rock) {
      const ROCK_A = angle + 1.9, ROCK_F = 0.42;
      rock = { x: X + Math.cos(ROCK_A) * ROCK_F * shore(Math.cos(ROCK_A), Math.sin(ROCK_A)),
               z: Z + Math.sin(ROCK_A) * ROCK_F * shore(Math.cos(ROCK_A), Math.sin(ROCK_A)) };
    }
    // water: the surface, a little below the bank; gx, gz: its tilt (rise per unit along x and z).
    return { x: X, z: Z, r: R, depth: ps.depth, level, gx, gz, water: level - 0.06, waterAt: (x, z) => planeAt(x, z) - 0.06, planeAt, shore, D, rock, index: i };
  });
  /** The pond nearest plan point (x, z) (by fraction of its shoreline); null on an island with none. */
  const pondNear = (x, z) => {
    if (ponds.length <= 1) return ponds[0] ?? null;
    let best = ponds[0], bd = Infinity;
    for (const p of ponds) { const d = p.D(x, z); if (d < bd) { bd = d; best = p; } }
    return best;
  };
  const pondD = (x, z) => (ponds.length ? pondNear(x, z).D(x, z) : Infinity);
  const height = (x, z) => {
    const h = ground(x, z);
    const P = pondNear(x, z);
    if (!P) return h;
    const d = P.D(x, z);
    if (d > RIM_OUT) return h;
    const level = h + (P.planeAt(x, z) - h) * smooth(RIM_OUT, RIM_FLAT, d);
    const bed = level - P.depth * smooth(1.0, 0.55, d);
    if (!P.rock) return bed;
    const shoal = P.planeAt(x, z) - 0.16 - bed;
    const near = Math.exp(-((x - P.rock.x) ** 2 + (z - P.rock.z) ** 2) / 0.28);
    return shoal > 0 && near > 0.01 ? bed + shoal * near : bed;
  };
  const normal = (x, z) => {
    const e = 0.05;
    return new THREE.Vector3(height(x - e, z) - height(x + e, z), 2 * e, height(x, z - e) - height(x, z + e)).normalize();
  };
  const THICK = spec.thick ?? 1;
  const thickness = (t) => THICK *
    (1.0 + 0.45 * (0.5 + 0.5 * ring(t, 2, 11)) + 0.35 * Math.abs(ring(t, 9, 3)) + 0.12 * Math.abs(ring(t, 25, 5)));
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
  return {
    n2, n3, fbm, smooth, radius, plan, unplan, clearing, clearingD, clearingFade, clearingSpot: spot, pathZ, hasClearing: !!spec.clearing, boulder: spec.boulder ?? true, green, ground, height,
    ponds, pond: ponds[0] ?? null, pondD, pondNear, normal, thickness, bottom, top, randomTop, savannaX: spec.savannaX,
    plants: spec.plants ?? { share: 1, grove: 4, twigs: 6 }, thick: THICK,
  };
}

// The cross-sections' layout (the same for every island).
const NT = 480; // plan directions round the island
const TOPN = 110, SIDE = 14, BOT = 18; // points across the top, down the cliff, under the bottom
// Plan fraction of each point across the top: close together over the middle (where the pond is),
// spaced as before out toward the rim.
const TOP_V = new Float32Array(TOPN + 1);
for (let r = 0; r <= TOPN; r++) TOP_V[r] = r <= 80 ? (0.6 * r) / 80 : 0.6 + (0.4 * (r - 80)) / (TOPN - 80);
const NP = TOPN + 1 + SIDE + BOT; // points per cross-section
const SEC_KIND = new Uint8Array(NP); // 0 top, 1 cliff, 2 underside (for colouring)
for (let k = 0; k < NP; k++) SEC_KIND[k] = k <= TOPN ? 0 : k <= TOPN + SIDE ? 1 : 2;
const ISLAND_REACH_EST = 80;

// Ground colours, painted like the study's island.
const C = (hex) => new THREE.Color(hex);
const STRAW = C('#c9a663'), STRAW_LIGHT = C('#e0c98f'), DIRT = C('#d8c6a0');
const MEADOW = C('#76803f'), CLEARING = C('#6a8a3a'), RIM = C('#8a6a45');
const WET = C('#4a4a2c'), MUD = C('#2e2a22');
const TOPSOIL = C('#4e3a2a'), SOIL = C('#866547'), CLAY = C('#a88560'), DEEP = C('#5a4431');

/* ---------- An island: its shape, its slab, its ground and its pull ---------- */
function makeIsland(spec) {
  // Its ground colours: the study's, unless the spec gives its own (spec.palette).
  const PAL = { STRAW, STRAW_LIGHT, DIRT, MEADOW, CLEARING, RIM, WET, MUD, TOPSOIL, SOIL, CLAY, DEEP, ...spec.palette };
  const T = makeTerrain(spec);

  // Average soil thickness under the edge: the underside's middle hangs at this depth all round.
  let THICK_AVG = 0;
  for (let i = 0; i < 360; i++) THICK_AVG += T.thickness((i / 360) * Math.PI * 2) / 360;

  /** The underside: from the bottom of the cliff (g = 0) to the middle (g = 1). Study units. */
  function underside(t, g) {
    const r = T.radius(t) * 0.9 * (1 - g);
    const [x, z] = T.plan(t, r);
    // The edge's jagged depth evens out quickly inward (at moon size it would run in as ridges).
    const thick = T.thickness(t) + (THICK_AVG - T.thickness(t)) * smooth(0, 0.3, g);
    return [r, T.ground(x, z) - thick - T.thick * 0.5 * (1 - (1 - g) ** 2) + T.thick * 0.2 * T.n2(x * 0.4, z * 0.4)];
  }

  /* ---------- Cross-sections: the outline of the slab in each plan direction ---------- */
  // The moon's centre: halfway between the top and the bottom under the middle of the island.
  const Y_TOP0 = T.ground(0, 0);
  const Y_BOT0 = underside(0, 1)[1];
  const CY = (S * (Y_TOP0 + Y_BOT0)) / 2;
  // Per cross-section: plan fraction r (study units) and height y (metres from the centre) of each
  // point, from the middle of the top, out to the edge, down the cliff, and back under to the middle.
  const SEC_R = new Float32Array(NT * NP);
  const SEC_Y = new Float32Array(NT * NP);
  for (let i = 0; i < NT; i++) {
    const t = (i / NT) * Math.PI * 2;
    let k = i * NP;
    for (let r = 0; r <= TOPN; r++, k++) {
      const v = TOP_V[r];
      const [x, z] = T.plan(t, v * T.radius(t));
      SEC_R[k] = v * T.radius(t);
      SEC_Y[k] = S * T.height(x, z) - CY;
    }
    const edge = T.top(t, 1);
    for (let s = 1; s <= SIDE; s++, k++) {
      const f = s / SIDE;
      const y = edge.y + (T.bottom(t) - edge.y) * Math.pow(f, 1.1);
      // Cliff face: lumpy, receding a little toward the bottom.
      const out = 1 + 0.02 * T.n3(Math.cos(t) * 6, Math.sin(t) * 6, y * 1.5) + 0.008 * T.n3(Math.cos(t) * 30, Math.sin(t) * 30, y * 6) - 0.03 * f - 0.06 * f ** 3;
      SEC_R[k] = T.radius(t) * out;
      SEC_Y[k] = S * y - CY;
    }
    for (let b = 1; b <= BOT; b++, k++) {
      const [r, y] = underside(t, b / BOT);
      SEC_R[k] = r;
      SEC_Y[k] = S * y - CY;
    }
  }
  // Plan length of a cross-section (metres per unit of plan fraction).
  const planLength = (t) => {
    const [x, z] = T.plan(t, 1);
    return S * Math.hypot(x, z);
  };

  /** Is island point (x, y, z) (metres) inside the slab? Tested against the cross-sections either side. */
  function inside(x, y, z) {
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
  function exitDistance(c, u) {
    const STEP = 0.6;
    let lo = 0, hi = 0;
    for (let s = STEP; s < 2 * Math.max(ISLAND_REACH_EST, S * spec.length * 0.6); s += STEP) {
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

  /** How far the island reaches from its centre, at most. */
  const REACH = (() => {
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
  function core(q, out) {
    const x = q.x / S, z = q.z / S;
    const [t, r] = T.unplan(x, z);
    const rc = Math.min(r, 0.8 * T.radius(t));
    const [cx, cz] = r > 1e-9 ? T.plan(t, rc) : [0, 0];
    // Under a pond the top dips deep into the slab: keep the core between its bed and the underside.
    const top = T.height(cx, cz);
    return out.set(S * cx, S * (top - 0.5 * THICK_AVG + 0.35 * Math.max(0, T.ground(cx, cz) - top)) - CY, S * cz);
  }

  /** A point on the planted top, in metres from the centre, for a plan point (study units). */
  function topPoint(x, z, out = new THREE.Vector3()) {
    return out.set(S * x, S * T.height(x, z) - CY, S * z);
  }

  /* ---------- The mesh: the cross-sections joined up, painted like the study's island ---------- */
  /** The colour of the island's top at (x, z) (study units); v: how far out to the rim (0–1; left out, worked out). */
  function topColor(x, z, v, c) {
    if (v == null) { const [t, rr] = T.unplan(x, z); v = Math.min(1, rr / T.radius(t)); }
    const pd = T.pondD(x, z);
    const n = T.fbm(x * 0.35, z * 0.35, 3);
    c.copy(PAL.STRAW).lerp(PAL.STRAW_LIGHT, 0.5 + 0.5 * n);
    c.lerp(PAL.DIRT, smooth(0.25, 0.55, T.fbm(x * 0.2 + 9, z * 0.2, 3)) * 0.7);
    c.lerp(PAL.MEADOW, T.green(x, z) * 0.85);
    c.lerp(PAL.CLEARING, T.clearing(x, z) * 0.9);
    c.lerp(PAL.RIM, smooth(0.965, 1, v) * 0.6);
    // A pond: a dark, wet shore, then mud down its sides.
    if (pd < 1.25) c.lerp(PAL.WET, smooth(1.25, 1.0, pd) * 0.7).lerp(PAL.MUD, smooth(1.0, 0.85, pd));
    return c;
  }

  // The mesh, all at once; or (growGeometry, called each frame) a little at a time beforehand (user
  // 2026-12-22: the new world's moons, built just after the start, stuttered it), handed over here.
  let grown = null, growing = null;
  function islandGeometry() {
    if (grown) { const g = grown; grown = null; return g; }
    const it = growing ?? geometrySteps();
    growing = null;
    let s;
    do s = it.next(); while (!s.done);
    return s.value;
  }
  function growGeometry(budget = 4) {
    if (grown) return true;
    growing ??= geometrySteps();
    const t0 = performance.now();
    while (performance.now() - t0 < budget) {
      const s = growing.next();
      if (s.done) { grown = s.value; growing = null; return true; }
    }
    return false;
  }
  function* geometrySteps() {
    const pos = new Float32Array(NT * NP * 3);
    const col = new Float32Array(NT * NP * 3);
    const fuzz = new Float32Array(NT * NP); // how much fur each point grows (0–1): the clearing's
    const c = new THREE.Color();
    for (let i = 0; i < NT; i++) {
      if ((i & 3) === 3) yield;
      const t = (i / NT) * Math.PI * 2;
      const edgeY = T.top(t, 1).y;
      for (let k = 0; k < NP; k++) {
        const j = i * NP + k;
        const [x, z] = T.plan(t, SEC_R[j]);
        const y = (SEC_Y[j] + CY) / S; // study units, for the colours
        pos[j * 3] = S * x; pos[j * 3 + 1] = SEC_Y[j]; pos[j * 3 + 2] = S * z;
        if (SEC_KIND[k] === 0) {
          const v = TOP_V[k];
          topColor(x, z, v, c);
          // Short fur (GroundFuzz.jsx) under all its grass (the rule everywhere there's grass: user),
          // the whole top: not on the wet shore, nor out at the rim.
          fuzz[j] = smooth(1.25, 1.5, T.pondD(x, z)) * (1 - smooth(0.95, 0.99, v));
        } else if (SEC_KIND[k] === 1) {
          const f = (k - TOPN) / SIDE;
          const depth = edgeY - y;
          const strata = 0.5 + 0.5 * Math.sin(y * 9 + 2.5 * T.n3(x * 0.3, y * 0.5, z * 0.3));
          c.copy(PAL.SOIL).lerp(PAL.CLAY, strata * 0.55);
          c.lerp(PAL.TOPSOIL, 1 - smooth(0.12, 0.35, depth));
          c.lerp(PAL.DEEP, smooth(0.55, 1, f) * 0.6);
          c.multiplyScalar(0.88 + 0.2 * T.n3(x * 2.5, y * 2.5, z * 2.5));
        } else {
          c.copy(PAL.DEEP).multiplyScalar(0.85 + 0.25 * T.n2(x * 1.5, z * 1.5));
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
    g.setAttribute('fuzz', new THREE.BufferAttribute(fuzz, 1));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  }

  /* ---------- The ponds' water ---------- */
  // Each pond's water plane in metres (island frame): y = a + bx·x + bz·z; and its height at its centre.
  for (const P of T.ponds) {
    P.plane = { a: S * (P.water - P.gx * P.x - P.gz * P.z) - CY, bx: P.gx, bz: P.gz };
    P.waterY = S * P.water - CY;
  }
  /** The pond whose water island point q (metres) is over, or null. */
  const pondOver = (q) => {
    const P = T.pondNear(q.x / S, q.z / S);
    return P && P.D(q.x / S, q.z / S) < 0.97 ? P : null;
  };

  /** n points round the rim of the planted top, in island metres (for the light falling from it). */
  function rimPoints(n) {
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
  function overTop(q) {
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
  function topPull(q, out) {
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

  return {
    T, inside, exitDistance, REACH, core, topPoint, islandGeometry, growGeometry, topColor, pondOver, rimPoints, overTop, topPull,
    OFFSET_Y: -CY, // the centre of the island's own (study-unit) frame, in metres from the moon's centre
  };
}

/** The first moon's island (the study's), the second's (rounder, two small ponds, no path) and the third's (tiny). */
export const ISLAND = makeIsland(STUDY_SPEC);
export const ISLAND2 = makeIsland(ROUND_SPEC);
export const ISLAND3 = makeIsland(TINY_SPEC);
export const ISLAND_B = makeIsland(HALF_B1);
export const ISLAND_B2 = makeIsland(HALF_B2);
export const ISLAND_B3 = makeIsland(TINY_B);
/** The marsh world's moon's (user): one like the second moon's, its own shape. */
export const ISLAND_C = makeIsland({
  ...ROUND_SPEC, seed: 97,
  // (One pond, four times the size (twice across): user; the other taken out.)
  ponds: [{ ...ROUND_SPEC.ponds[0], r: ROUND_SPEC.ponds[0].r * 2, depth: 1.1 }],
  // (No lone airy tree, no twiggy bushes on the open grass, and its shrubs only round its trees: user.)
  savannaX: Infinity,
  plants: { share: 1, grove: 4, twigs: 0, shrubNear: 2.2 },
});

/* ---------- The first moon's island under its old names ---------- */
export const T = ISLAND.T;
export const { inside, exitDistance, core, topPoint, islandGeometry, rimPoints, overTop, topPull } = ISLAND;
export const ISLAND_REACH = ISLAND.REACH;
/** Height of the pond's water (metres from the centre, island frame), at its centre. */
export const POND_WATER_Y = T.pond.waterY;
/** The pond's water plane in metres (island frame): y = a + bx·x + bz·z. */
export const POND_PLANE = T.pond.plane;
/** Is island point q (metres) over the pond's water? */
export const overPond = (q) => !!ISLAND.pondOver(q);
/** The centre of the island's own (study-unit) frame, in metres from the moon's centre: plants are placed in study units under this. */
export const ISLAND_OFFSET_Y = ISLAND.OFFSET_Y;
