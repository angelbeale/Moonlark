// Puff clouds: each cloud is a cluster of soft, round puffs: flat images that always face the
// camera, shaded as if each were a ball bulging out of its cloud, lit from the sun's side. Far
// cheaper than marching through a volume (each pixel is touched once per puff over it, with one
// texture read), and it still works flying through them.
// Clouds gather in banks with clear sky between (a large-scale noise decides where), from small
// flat fair-weather puffs to tall heaps; flat bases at a shared height in each area. The whole
// field turns slowly about the planet on the wind. Puffs are drawn far to near (sorted each
// frame), so they overlap properly.
// (Clouds.jsx, the marched volume clouds, is still there: ?marchclouds.)
import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PLANET, SEA, SUN_DIR, VIEW, rng, WORLDS, WORLD_C, WORLD_D } from './world.js';
import { deckHoles, DECK, SUN_CLEAR } from './overcast.js';
import { WEATHER, RAIN_CENTRE, RAIN_INNER, RAIN_OUTER } from './weather.js';

if (typeof window !== 'undefined') window.sunDir = SUN_DIR; // (for tests)

const R = PLANET.radius;
/** The marsh world's clouds: half as high over its sea (user). */
export const CLOUD_LOW = 0.5;
const MARSH_MIN_PUFFS = 16; // the marsh shows only clouds of at least this many puffs (no lone or sparse ones: user)
const CLOUD_TALLER = 18, CLOUD_FATTER = 1.35; // m higher at a cloud's top; puffs this much bigger (the marsh's: denser, taller: user)
export const cloudHeightK = () => (WORLDS.cam === WORLD_C ? CLOUD_LOW : 1);
/** A cloud point p (world), lowered as drawn there (in place). */
export function lowered(p) { const k = cloudHeightK(); if (k !== 1) p.setLength(R + SEA + (p.length() - R - SEA) * k); return p; }
const BASE_LOW = 47; // m above the planet's radius: the lowest cloud bases (the rain starts at 45)
const BASE_SPREAD = 9; // m: bases vary over this much from area to area
const WIND_AXIS = new THREE.Vector3(0.3, 1, 0.2).normalize(); // the cloud field turns about this
const WIND_RATE = 0.004; // rad/s (about 0.6 m/s at the cloud bases)
const DECK_WIND = 10; // times faster over the rock planet: a strong wind streaming its overcast round the globe (user), about 6 m/s, once round in 2.6 min

/* ---------- Placement noise (CPU) ---------- */
const hash = (x, y, z) => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
function noise3(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const L = (a, b, t) => a + (b - a) * t;
  const c = (a, b, d) => hash(ix + a, iy + b, iz + d);
  return L(
    L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v),
    L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v),
    w,
  );
}
const fbm = (d, f, o = 0) => noise3(d.x * f + o, d.y * f + o * 1.7, d.z * f - o) * 0.65 + noise3(d.x * f * 2.3 + 9 + o, d.y * f * 2.3 - 3, d.z * f * 2.3 + 5) * 0.35;
const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

/* ---------- How much cloud lies between two points (for the hawk: Hawk.jsx) ---------- */
// The puffs where they are (in the field's own, unturned frame) and the turn that takes world
// points back into it: set by PuffClouds.
export const CLOUD_FIELD = { puffs: null, unturn: new THREE.Quaternion(), turn: new THREE.Quaternion() };
const RAIN_CUT = new THREE.Vector2(Math.cos(RAIN_OUTER + 0.1), Math.cos(RAIN_INNER * 0.7)); // storm cloud: from … to (cosines)
const PUFF_CORE = 0.6; // of a puff's size: the part of it you can't see through
const ca = new THREE.Vector3(), cb = new THREE.Vector3(), co = new THREE.Vector3();
/** Metres of cloud along the line from a to b: through every puff it crosses, overlapping ones
 * counted each time (so it grows with the layers). */
export function cloudDepth(a, b) {
  const F = CLOUD_FIELD;
  if (!F.puffs) return 0;
  ca.copy(a).applyQuaternion(F.unturn);
  cb.copy(b).applyQuaternion(F.unturn).sub(ca);
  const L = cb.length();
  if (L < 1e-6) return 0;
  cb.divideScalar(L);
  let depth = 0;
  for (const p of F.puffs) {
    const rr = p.size * PUFF_CORE;
    co.copy(p.pos).sub(ca);
    const along = co.dot(cb);
    if (along < -rr || along > L + rr) continue;
    const off2 = co.lengthSq() - along * along;
    if (off2 >= rr * rr) continue;
    const half = Math.sqrt(rr * rr - off2);
    const t0 = Math.max(0, along - half), t1 = Math.min(L, along + half);
    if (t1 > t0) depth += t1 - t0;
  }
  return depth;
}

/* ---------- The colour of the clouds near a point (for the hawk's underside: Hawk.jsx) ---------- */
// The same light as the cloud shader below works out for a puff (sun, golden hour, height in its
// cloud, night, rain, storm), for the few puffs nearest the point, weighted toward the nearest.
const NEAR_N = 6;
const cp = new THREE.Vector3(), cw = new THREE.Vector3(), cu = new THREE.Vector3(), cn = new THREE.Vector3();
const near = Array.from({ length: NEAR_N }, () => ({ d2: Infinity, p: null }));
const mixv = (a, b, t) => a + (b - a) * t;
function puffColour(p, cam, out) {
  cw.copy(p.pos).applyQuaternion(CLOUD_FIELD.turn); // where it is now
  cu.copy(cw).normalize();
  const sunH = cu.dot(SUN_DIR), hn = p.hn;
  cn.copy(cu).multiplyScalar(p.size * 0.3).add(cp.copy(p.pos).sub(p.centre).applyQuaternion(CLOUD_FIELD.turn)).normalize(); // its outward side
  let diff = Math.min(1, Math.max(0, cn.dot(SUN_DIR) * 0.55 + 0.45));
  diff = smooth(0.12, 0.95, diff * diff);
  const gold = 1 - smooth(0, 0.95, sunH);
  const w = hn > 0.5 ? [[1, 0.36, 0.06], [1, 0.56, 0.18], hn * 2 - 1] : [[0.95, 0.15, 0.05], [1, 0.36, 0.06], hn * 2];
  const warm = [0, 1, 2].map((i) => mixv(w[0][i], w[1][i], w[2]));
  const low = smooth(-0.03, 0.14, sunH), bright = mixv(2.7, 1.7, gold);
  const sunCol = [1, 0.95, 0.88].map((c, i) => mixv(c, warm[i], 0.1 + 0.9 * gold) * mixv([1, 0.4, 0.25][i], 1, low) * bright);
  const ambDay = [0, 1, 2].map((i) => mixv([0.17, 0.25, 0.42][i], [0.2, 0.17, 0.36][i], gold));
  const amb = [0, 1, 2].map((i) => mixv([0.3, 0.18, 0.28][i], ambDay[i], smooth(0, 0.25, sunH)) * (0.3 + 0.75 * hn));
  const cosSun = Math.max(cp.copy(cw).sub(cam).normalize().dot(SUN_DIR), 0);
  const phase = 0.6 + 0.8 * cosSun ** 5 + 0.3 * cosSun ** 32;
  const nightK = smooth(-0.06, 0.22, sunH);
  const storm = smooth(RAIN_CUT.x, RAIN_CUT.y, cu.dot(RAIN_CENTRE));
  const mist = [WEATHER.mist.r, WEATHER.mist.g, WEATHER.mist.b];
  for (let i = 0; i < 3; i++) {
    let c = sunCol[i] * diff * mixv(0.3, 1, hn) * phase * mixv(0.6, 0.85, gold) + amb[i] * (1 - 0.65 * diff * gold);
    c += sunCol[i] * mixv(1, [1, 0.72, 0.38][i], gold) * (cosSun ** 6 * 0.35 * (1 - 0.5 * hn) + gold * diff * 0.2);
    const nightCol = [0.12, 0.14, 0.2][i] * (0.65 + 0.35 * hn) * (0.85 + 0.3 * diff);
    c = mixv(nightCol, c, nightK);
    c = mixv(c, mist[i], WEATHER.rain * 0.9);
    const st = [0.07, 0.08, 0.1][i] * (0.6 + 0.8 * hn) * (0.75 + 0.6 * diff) * (0.45 + 0.55 * smooth(-0.1, 0.3, sunH));
    out[i] = mixv(c, st, storm * 0.85);
  }
  return out;
}
const one = [0, 0, 0];
export const CLOUD_NEAR = { dist: Infinity }; // m from the point to the nearest cloud's edge (set by cloudColourNear)
/** The colour (linear, unnormalised) of the clouds nearest the world point at, seen from cam. */
export function cloudColourNear(at, cam, out) {
  const F = CLOUD_FIELD;
  if (!F.puffs) return null;
  ca.copy(at).applyQuaternion(F.unturn);
  for (const n of near) { n.d2 = Infinity; n.p = null; }
  for (const p of F.puffs) {
    const d2 = p.pos.distanceToSquared(ca);
    if (d2 >= near[NEAR_N - 1].d2) continue;
    let i = NEAR_N - 1;
    while (i > 0 && near[i - 1].d2 > d2) { near[i].d2 = near[i - 1].d2; near[i].p = near[i - 1].p; i--; }
    near[i].d2 = d2; near[i].p = p;
  }
  let wsum = 0;
  out.setRGB(0, 0, 0);
  CLOUD_NEAR.dist = Infinity;
  for (const n of near) {
    if (!n.p) continue;
    CLOUD_NEAR.dist = Math.min(CLOUD_NEAR.dist, Math.sqrt(n.d2) - n.p.size * PUFF_CORE);
    const w = 1 / (n.d2 + 25);
    puffColour(n.p, cam, one);
    out.r += one[0] * w; out.g += one[1] * w; out.b += one[2] * w;
    wsum += w;
  }
  return wsum > 0 ? out.multiplyScalar(1 / wsum) : null;
}

/*
 * The marsh world's cloud columns (user): fog on the ground that is the cloud above it reaching down —
 * under some of the biggest clouds of the marsh's sky, a wide column of ordinary puffs stands from a broad
 * skirt of fog on the ground straight up into the cloud's underside, as wide as much of the cloud.
 * (Laid out in the clouds' own heights, which the marsh draws at CLOUD_LOW.)
 */
const COLUMNS = 16, COLUMN_APART = 0.55; // how many; rad apart at least
function makeColumns(clouds) {
  const r = rng(7373), puffs = [];
  // The clouds the marsh shows, by their shared middles (domes; not the towering heaps).
  const groups = new Map();
  for (const p of clouds) if (!p.sparse) { const g = groups.get(p.centre); g ? g.push(p) : groups.set(p.centre, [p]); }
  const big = [...groups.values()].filter((g) => g.length >= MARSH_MIN_PUFFS).sort((x, y) => y.length - x.length);
  const chosen = [];
  for (const g of big) {
    if (chosen.length >= COLUMNS) break;
    const d = g[0].centre.clone().normalize();
    if (chosen.some((c) => c.d.angleTo(d) < COLUMN_APART)) continue;
    chosen.push({ d, g });
  }
  const t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), q = new THREE.Vector3();
  for (const { d: dir, g } of chosen) {
    t1.set(0, 1, 0).cross(dir);
    if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0).cross(dir);
    t1.normalize();
    t2.crossVectors(dir, t1);
    // The cloud's underside and reach.
    let under = Infinity, reach = 0;
    for (const p of g) {
      under = Math.min(under, p.pos.length() - p.size * 0.3);
      q.copy(p.pos).addScaledVector(dir, -p.pos.dot(dir));
      reach = Math.max(reach, q.length());
    }
    const C = Math.max(14, reach * 0.65); // the column's radius
    const foot = R + SEA + 2, top = under + C * 0.25; // (into the cloud)
    const H = top - foot;
    const at = (alt, x, y) => dir.clone().multiplyScalar(alt).addScaledVector(t1, x).addScaledVector(t2, y);
    const centre = at(foot + H * 0.5, 0, 0);
    const add = (pos, size, hn) => puffs.push({ pos, centre, size, hn, variant: Math.floor(r() * 4), rot: r() * Math.PI * 2, gap: true, column: true });
    // The column, billowing in and out as it rises, widening into the cloud.
    const n = Math.round((H * C) / 7); // (dense, one solid body: user)
    for (let k = 0; k < n; k++) {
      const h = r(), taper = C * (0.8 + 0.25 * Math.sin(h * 8 + dir.x * 9) + 0.35 * h * h);
      const a = r() * Math.PI * 2, rad = taper * 0.7 * Math.sqrt(r());
      add(at(foot + h * H, Math.cos(a) * rad, Math.sin(a) * rad), taper * (0.75 + 0.25 * r()), 0.15 * h);
    }
    // Its skirt: fog lying wide over the ground round its foot.
    const S = C * 2;
    for (let k = 0; k < Math.round(C * 3); k++) {
      const a = r() * Math.PI * 2, rad = S * Math.pow(r(), 0.6);
      add(at(foot + 1 + r() * 6 * (1 - rad / S), Math.cos(a) * rad, Math.sin(a) * rad), C * (0.6 + 0.25 * r()) * (1 - 0.35 * rad / S), 0.02);
    }
  }
  return puffs;
}

/** Lay out every puff: position, size, height in its cloud, its cloud's middle, look. */
// (gaps: the marsh world's extra clouds (user: denser), only where the others leave the sky open.)
function makePuffs(seed = 4242, gaps = false) {
  const r = rng(seed);
  const puffs = [];
  const CANDIDATES = 650;
  const golden = Math.PI * (3 - Math.sqrt(5));
  const dir = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3();
  for (let i = 0; i < CANDIDATES; i++) {
    const y = 1 - ((i + 0.5) / CANDIDATES) * 2;
    const ring = Math.sqrt(1 - y * y);
    const spin = gaps ? 1.7 : 0;
    dir.set(Math.cos(golden * i + spin) * ring + (r() - 0.5) * 0.05, y + (r() - 0.5) * 0.05, Math.sin(golden * i + spin) * ring + (r() - 0.5) * 0.05).normalize();
    // Weather: where cloud forms at all; banks thin out toward their edges.
    const f = fbm(dir, 3.8);
    const cov = gaps ? smooth(0.22, 0.4, f) * (1 - smooth(0.42, 0.5, f)) : smooth(0.44, 0.7, f);
    if (cov <= 0 || r() > cov * 1.4) continue;
    // Cloud type across the sky: 0 small flat puffs … 1 big heaps.
    const kind = smooth(0.3, 0.72, fbm(dir, 1.6, 31));
    const base = R + BASE_LOW + BASE_SPREAD * noise3(dir.x * 2.2 + 4, dir.y * 2.2, dir.z * 2.2 - 7);
    const width = (11 + 20 * kind) * (0.7 + 0.6 * r()) * (0.75 + 0.35 * cov);
    const height = (4 + 30 * kind * kind) * (0.6 + 0.6 * cov);
    const n = Math.round((8 + 26 * kind) * (0.7 + 0.5 * r()));
    t1.set(0, 1, 0).cross(dir);
    if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0).cross(dir);
    t1.normalize();
    t2.crossVectors(dir, t1);
    const at = (alt, x, y) => dir.clone().multiplyScalar(alt).addScaledVector(t1, x).addScaledVector(t2, y);
    const add = (pos, centre, size, hn) => puffs.push({ pos, centre, size, hn, variant: Math.floor(r() * 4), rot: r() * Math.PI * 2 });
    if (kind > 0.6 && r() < 0.5) {
      // A towering heap: a broad, flat, spreading skirt; a billowing column rising from it, leaning
      // a little, with shelves jutting from its sides; a cauliflower head on top.
      // (Each puff is shaded outward from the column's axis at its own height, so the tower is lit
      // round like a column, not as one ball.)
      const H = 55 + 40 * r(); // m from the skirt to the head
      const W = 26 + 18 * r(); // the skirt's reach
      const C = 13 + 6 * r(); // the column's radius
      const la = r() * Math.PI * 2, lean = 0.12 + 0.2 * r();
      const lx = Math.cos(la) * lean, ly = Math.sin(la) * lean; // sideways per metre up
      const stretch = 1.2 + 0.4 * r(), sa = r() * Math.PI; // the skirt drawn out one way
      const foot = base + 6;
      for (let k = 0; k < 26; k++) {
        const a = r() * Math.PI * 2, rad = W * Math.sqrt(r());
        let x = Math.cos(a) * rad * stretch, y = Math.sin(a) * rad;
        [x, y] = [x * Math.cos(sa) - y * Math.sin(sa), x * Math.sin(sa) + y * Math.cos(sa)];
        const size = 8 + 6 * r() * (1 - (0.5 * rad) / W);
        const alt = base + size * 0.4 + r() * 4;
        add(at(alt, x, y), at(base - 8, x * 0.3, y * 0.3), size, 0.04 + 0.12 * r());
      }
      for (let k = 0; k < 44; k++) {
        const h = r(), y0 = h * H, taper = C * (1 - 0.25 * h);
        const a = r() * Math.PI * 2, rad = taper * (0.3 + 0.7 * Math.sqrt(r()));
        const alt = foot + y0;
        add(at(alt, lx * y0 + Math.cos(a) * rad, ly * y0 + Math.sin(a) * rad), at(alt, lx * y0, ly * y0), (0.7 + 0.35 * r()) * taper * 0.9, 0.15 + 0.75 * h);
      }
      for (let sh = 0; sh < 2; sh++) {
        const hs = H * (0.3 + 0.32 * sh + 0.1 * r()), da = r() * Math.PI * 2, len = C * (1.5 + 1.3 * r());
        for (let k = 0; k < 8; k++) {
          const t = k / 7, along = C * 0.5 + t * len, side = (r() - 0.5) * C * 0.9;
          const px = Math.cos(da) * along - Math.sin(da) * side, py = Math.sin(da) * along + Math.cos(da) * side;
          const alt = foot + hs + (r() - 0.5) * 3 - t * 2;
          add(at(alt, lx * hs + px, ly * hs + py), at(alt - 5, lx * hs + px * 0.5, ly * hs + py * 0.5), C * (0.7 - 0.3 * t), (hs / H) * 0.9);
        }
      }
      const hx = lx * H, hy = ly * H;
      for (let k = 0; k < 24; k++) {
        const u = r() * 2 - 1, a = r() * Math.PI * 2, s2 = Math.sqrt(1 - u * u), rr = C * 1.45 * Math.cbrt(r());
        const oz = Math.abs(u) * rr * (u < 0 ? -0.4 : 1);
        add(at(foot + H + oz, hx + Math.cos(a) * s2 * rr, hy + Math.sin(a) * s2 * rr), at(foot + H - 3, hx, hy), C * (0.6 + 0.35 * r()), Math.min(1, 0.9 + oz / (C * 8)));
      }
      continue;
    }
    const centre = dir.clone().multiplyScalar(base + height * 0.4);
    const sparse = n < MARSH_MIN_PUFFS || (!gaps && cov < 0.35); // (a small or thin cloud: not in the marsh's sky, user)
    for (let k = 0; k < n; k++) {
      // A dome: most puffs low and wide, fewer and narrower toward the top.
      const h = Math.pow(r(), 1.5);
      const spread = width * Math.sqrt(Math.max(0.05, 1 - h * h * 0.9));
      const a = r() * Math.PI * 2, rad = spread * Math.sqrt(r());
      const size = (0.55 + 0.4 * r()) * (7 + 9 * kind) * (1 - 0.3 * h) * (0.8 + 0.3 * cov);
      // Bottoms near the base: a flat-ish underside.
      const alt = base + size * 0.45 + h * height;
      const pos = dir.clone().multiplyScalar(alt).addScaledVector(t1, Math.cos(a) * rad).addScaledVector(t2, Math.sin(a) * rad);
      puffs.push({ pos, centre, size, hn: height > 1e-3 ? (alt - base) / (height + size) : 0.5, variant: Math.floor(r() * 4), rot: r() * Math.PI * 2, sparse });
    }
  }
  return puffs;
}

/** The rock planet's overcast (user 2026-12-26): low domes of puffs packed over the whole sky, their
 * bottoms flat, some heaped higher; drawn only there (the others' skies keep their own clouds). */
const deckWhole = (dir) => smooth(0.36, 0.46, fbm(dir, 3.2, 91)); // (about a quarter of the sky open, in breaks of 20-50 m)
// (Where in the sky (world) the deck is whole, for its light (overcast.js): its breaks drift with the wind.)
const _brk = new THREE.Vector3();
DECK.breakAt = (up) => deckWhole(_brk.copy(up).applyQuaternion(CLOUD_FIELD.unturn));
function makeDeck(seed = 6161) {
  const r = rng(seed), puffs = [];
  const N = 820, golden = Math.PI * (3 - Math.sqrt(5));
  const dir = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    const y = 1 - ((i + 0.5) / N) * 2, ring = Math.sqrt(1 - y * y);
    dir.set(Math.cos(golden * i + 0.9) * ring + (r() - 0.5) * 0.06, y + (r() - 0.5) * 0.06, Math.sin(golden * i + 0.9) * ring + (r() - 0.5) * 0.06).normalize();
    const whole = deckWhole(dir); // (its breaks: none here, a thinning edge, or whole)
    if (whole <= 0) continue;
    const heap = smooth(0.35, 0.75, fbm(dir, 2.2, 57)); // (where the deck heaps up)
    const base = R + BASE_LOW + 4 * noise3(dir.x * 3 + 2, dir.y * 3, dir.z * 3 - 5);
    const width = 22 + 8 * r(), height = 6 + 22 * heap * r();
    const n = Math.round((7 + 4 * heap * r()) * (0.4 + 0.6 * whole));
    t1.set(0, 1, 0).cross(dir);
    if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0).cross(dir);
    t1.normalize();
    t2.crossVectors(dir, t1);
    const centre = dir.clone().multiplyScalar(base + height * 0.4);
    for (let k = 0; k < n; k++) {
      const h = k < 5 ? 0.1 * r() : Math.pow(r(), 1.3); // (the first ones low: an unbroken underside)
      const spread = width * Math.sqrt(Math.max(0.1, 1 - h * h * 0.85));
      const a = r() * Math.PI * 2, rad = spread * Math.sqrt(r());
      const size = (14 + 8 * r()) * (1 - 0.3 * h) * (0.55 + 0.45 * whole);
      const alt = base + size * 0.4 + h * height;
      const pos = dir.clone().multiplyScalar(alt).addScaledVector(t1, Math.cos(a) * rad).addScaledVector(t2, Math.sin(a) * rad);
      puffs.push({ pos, centre, size, hn: (alt - base) / (height + size), variant: Math.floor(r() * 4), rot: r() * Math.PI * 2, deck: true });
    }
  }
  return puffs;
}

/** Four soft, lumpy blob shapes (one per channel): a few overlapping balls, edges eaten by noise. */
function makePuffTexture() {
  const S = 128;
  const data = new Uint8Array(S * S * 4);
  const r = rng(77);
  for (let ch = 0; ch < 4; ch++) {
    const balls = Array.from({ length: 6 }, (_, i) => {
      const a = r() * Math.PI * 2, d = i === 0 ? 0 : 0.18 + r() * 0.25;
      return [Math.cos(a) * d, Math.sin(a) * d * 0.85, i === 0 ? 0.55 : 0.28 + r() * 0.2];
    });
    const o = r() * 100;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const px = (x + 0.5) / S * 2 - 1, py = (y + 0.5) / S * 2 - 1;
        let f = 0;
        for (const [bx, by, br] of balls) {
          const q = Math.hypot(px - bx, py - by) / br;
          f = Math.max(f, 1 - q * q);
        }
        const n = noise3(px * 5 + o, py * 5, o) * 0.6 + noise3(px * 11 + o, py * 11 - o, 3) * 0.4;
        let v = smooth(-0.1, 0.9, f + (n - 0.5) * 0.5);
        v = v * v * (0.6 + 0.4 * v); // a soft rim, denser middle
        v *= 1 - smooth(0.9, 1.0, Math.hypot(px, py)); // nothing reaches the square's edge
        data[(y * S + x) * 4 + ch] = Math.round(255 * v);
      }
    }
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const vertexShader = /* glsl */ `
  attribute vec3 iPos;
  attribute vec3 iCentre;
  attribute vec4 iData; // size, height in its cloud (0 base … 1 top), shape (0–3), turn
  uniform mat3 uWind;
  uniform vec3 uSun;
  uniform float uClear;
  uniform float uFade;
  uniform float uFadeOn;
  uniform vec3 uRainDir;
  uniform vec2 uRainCos;
  uniform float uTall;
  uniform float uLow; // (how high the clouds are, of their own height: the marsh's half: user)
  uniform float uStormy; // (the marsh world: stormier, user)
  uniform float uDeck; // (the rock planet: overcast, user)
  uniform vec4 uHoles[4]; // (its islands: open sky over them: dir, angular radius)
  varying float vStorm;
  varying vec2 vQuad;
  varying vec2 vUv;
  varying vec4 vMask;
  varying vec3 vOut;
  varying vec3 vWorld;
  varying float vHn;
  varying float vSunH;
  varying float vAlpha;
  void main() {
    vec3 p = uWind * iPos;
    vec3 c = uWind * iCentre;
    p = normalize(p) * (${(R + SEA).toFixed(2)} + (length(p) - ${(R + SEA).toFixed(2)}) * uLow);
    c = normalize(c) * (${(R + SEA).toFixed(2)} + (length(c) - ${(R + SEA).toFixed(2)}) * uLow);
    float size = iData.x * (1.0 + ${(CLOUD_FATTER - 1).toFixed(2)} * uTall);
    // (The marsh's: taller, each puff lifted by its height in its cloud; and fuller: user.)
    p += normalize(p) * iData.y * ${CLOUD_TALLER.toFixed(1)} * uTall;
    c += normalize(c) * 0.5 * ${CLOUD_TALLER.toFixed(1)} * uTall;
    vec4 mv = viewMatrix * vec4(p, 1.0);
    float dist = length(mv.xyz);
    // Between the camera and the bird there is never cloud; nor a puff the camera is inside
    // (it would fill the view).
    float a = smoothstep(uClear - 6.0, uClear, dist + size * 0.5);
    a *= smoothstep(size * 0.5, size * 1.5, dist);
    // The farthest melt into the sky; seen from below the clouds, the far ones into the haze.
    a *= 1.0 - smoothstep(350.0, 700.0, dist);
    a *= 1.0 - uFadeOn * smoothstep(uFade, uFade + 200.0, dist);
    vec3 up = normalize(p);
    vSunH = dot(up, uSun);
    // Over the wandering rain: storm cloud (dark and heavy, seen from anywhere).
    vStorm = smoothstep(uRainCos.x - 0.35 * max(uStormy, uDeck), uRainCos.y - 0.1 * max(uStormy, uDeck), dot(up, uRainDir));
    // (Open over the islands: thinning and shrinking toward the middle over a wide edge (user 2026-12-26: softer edges).)
    if (uDeck > 0.5) for (int k = 0; k < 4; k++) { if (uHoles[k].w <= 0.0) continue; float ang = acos(clamp(dot(up, uHoles[k].xyz), -1.0, 1.0)); float op = smoothstep(uHoles[k].w * 0.45, uHoles[k].w * 1.65, ang); a *= op; size *= 0.4 + 0.6 * op; } // (the marsh's storm clouds reach farther)
    // (The rock planet's overcast, under the sun: evaporating, thinner and smaller toward the point under it: user.)
    if (uDeck > 0.5 && iData.z > 15.5) { float ev = smoothstep(${SUN_CLEAR[0].toFixed(2)}, ${SUN_CLEAR[1].toFixed(2)}, acos(clamp(dot(up, uSun), -1.0, 1.0))); a *= ev; size *= 0.35 + 0.65 * ev; }
    vAlpha = a;
    mv.xy += position.xy * size;
    float cr = cos(iData.w), sr = sin(iData.w);
    vUv = mat2(cr, -sr, sr, cr) * position.xy * 0.5 + 0.5;
    vQuad = position.xy;
    vMask = vec4(equal(vec4(mod(iData.z, 4.0)), vec4(0.0, 1.0, 2.0, 3.0)));
    vOut = normalize(p - c + up * size * 0.3);
    vWorld = p;
    vHn = iData.y;
    gl_Position = projectionMatrix * mv;
    if (mod(floor(iData.z / 4.0), 2.0) > 0.5 && uTall < 0.5) a = 0.0; // (the marsh's extra clouds: not elsewhere)
    if (mod(floor(iData.z / 8.0), 2.0) > 0.5 && uTall > 0.5) a = 0.0; // (small, thin clouds: not in the marsh)
    if (iData.z > 15.5 && uDeck < 0.5) a = 0.0; // (the overcast: the rock planet's only)
    if (a < 0.003) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // nothing to draw: off screen
  }`;

const IRIS = 0.6, IRIS_NEAR = 0.16, IRIS_FAR = 0.8; // (subtler again: user)
const fragmentShader = /* glsl */ `
  #define SEA_R2 ${((R + SEA) ** 2).toFixed(2)}
  uniform sampler2D uPuff;
  uniform vec3 uSun;
  uniform float uRain;
  uniform float uStormy;
  uniform float uIris; // (the marsh world's only: user)
  uniform float uDeck;
  uniform vec3 uMist;
  uniform float uFlash;
  varying vec2 vQuad;
  varying vec2 vUv;
  varying vec4 vMask;
  varying vec3 vOut;
  varying vec3 vWorld;
  varying float vHn;
  varying float vSunH;
  varying float vAlpha;
  varying float vStorm;
  void main() {
    float d = dot(texture2D(uPuff, vUv), vMask);
    float a = d * vAlpha * 0.85;
    if (a < 0.003) discard;
    // Shaded as a ball (from the image's round outline), bent outward from the cloud's middle so
    // the whole cloud is lit as one heap: bright on the sun's side, grey on the far side.
    vec3 nv = vec3(vQuad, sqrt(max(0.0, 1.0 - dot(vQuad, vQuad))));
    vec3 n = normalize(transpose(mat3(viewMatrix)) * nv + vOut * 1.3);
    float diff = clamp(dot(n, uSun) * 0.55 + 0.45, 0.0, 1.0);
    diff = smoothstep(0.12, 0.95, diff * diff); // a firm line between the lit and the shaded side
    // Colour play. Golden hour: the lower the sun over this cloud, the warmer its light (a touch
    // of warmth even through the afternoon).
    float gold = 1.0 - smoothstep(0.0, 0.95, vSunH);
    // The light: cream at the tops, gold through the middle, pink and salmon low down (light that
    // reaches the low parts has come the longest way through the air). Faint by day, strong at
    // sunrise and sunset; and everything reddens as the sun touches the horizon.
    // (Saturated rather than bright: the tone mapping turns anything very bright white.)
    vec3 warm = vHn > 0.5 ? mix(vec3(1.0, 0.36, 0.06), vec3(1.0, 0.56, 0.18), vHn * 2.0 - 1.0)
                          : mix(vec3(0.95, 0.15, 0.05), vec3(1.0, 0.36, 0.06), vHn * 2.0);
    vec3 sunCol = mix(vec3(1.0, 0.95, 0.88), warm, 0.1 + 0.9 * gold);
    sunCol *= mix(vec3(1.0, 0.4, 0.25), vec3(1.0), smoothstep(-0.03, 0.14, vSunH)) * mix(2.7, 1.7, gold);
    // Shadows: deep slate blue by day, blue-violet at sunset, darkest low in the cloud (depth).
    vec3 amb = mix(vec3(0.3, 0.18, 0.28), mix(vec3(0.17, 0.25, 0.42), vec3(0.2, 0.17, 0.36), gold), smoothstep(0.0, 0.25, vSunH)) * (0.3 + 0.75 * vHn);
    float cosSun = max(dot(normalize(vWorld - cameraPosition), uSun), 0.0);
    float phase = 0.6 + 0.8 * pow(cosSun, 5.0) + 0.3 * pow(cosSun, 32.0);
    // Less sun reaches deep and low in a cloud.
    // (The blue shadow light mostly on the shaded side: on the lit side it turned orange to pink.)
    if (uDeck > 0.5) { // (the rock planet's (user's picture): moonlit silver light, deep teal and navy shade)
      sunCol = mix(vec3(0.62, 0.74, 0.86), vec3(0.95, 0.72, 0.5), 0.35 * gold) * 1.5;
      amb = mix(vec3(0.012, 0.03, 0.05), vec3(0.04, 0.1, 0.13), vHn) * 1.2;
    }
    vec3 col = sunCol * diff * mix(0.3, 1.0, vHn) * phase * mix(0.6, 0.85, gold) + amb * (1.0 - 0.65 * diff * gold);
    // Light through the cloud: against the sun the whole cloud glows (silver by day, molten gold at
    // sunset); and at golden hour its sunlit side glows warm. (Per puff, a bright rim round each
    // made the clouds look like bubbles.)
    vec3 glowCol = sunCol * mix(vec3(1.0), vec3(1.0, 0.72, 0.38), gold);
    col += glowCol * (pow(cosSun, 6.0) * 0.35 * (1.0 - 0.5 * vHn) + gold * diff * 0.2);
    // Iridescence (user: like a photo of a rainbow-edged storm cloud): the thin edges of clouds near
    // the sun, between IRIS_NEAR and IRIS_FAR from it, take soft spectral bands by their angle
    // from it: a broad ring. Daylight only; steady, no flicker.
    {
      float ang = acos(clamp(dot(normalize(vWorld - cameraPosition), uSun), -1.0, 1.0));
      // (A broad ring round the sun, red inside to violet outside, seen only where there is cloud.)
      float ring = (ang - ${IRIS_NEAR.toFixed(2)}) / ${(IRIS_FAR - IRIS_NEAR).toFixed(2)};
      float nearSun = smoothstep(0.0, 0.2, ring) * (1.0 - smoothstep(0.8, 1.0, ring));
      float thin = 0.75 + 0.25 * (1.0 - smoothstep(0.2, 0.8, d));
      float hue = clamp(ring, 0.0, 1.0) * 0.8 + (d - 0.5) * 0.06;
      vec3 spec = clamp(abs(fract(hue + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
      float day = uIris * smoothstep(0.05, 0.3, vSunH) * (1.0 - uRain) * (1.0 - vStorm);
      col *= mix(vec3(1.0), 0.4 + 1.3 * spec, min(1.0, nearSun * thin * day * ${IRIS.toFixed(2)}));
      col += spec * nearSun * day * thin * 0.06 * length(col); // (a glow of its own colour: vivid, not just tinted) // (tinting its own colour: added, it went white)
    }
    // Night: no sunlight, only a dim cool moonlit grey (paler at the tops), so the clouds stay
    // as soft shapes against the stars. Dusk blends one into the other.
    vec3 nightCol = vec3(0.12, 0.14, 0.2) * (0.65 + 0.35 * vHn) * (0.85 + 0.3 * diff);
    if (uDeck > 0.5) nightCol = mix(vec3(0.008, 0.02, 0.035), vec3(0.03, 0.075, 0.1), vHn) + vec3(0.12, 0.16, 0.2) * diff * vHn * vHn + vec3(0.06, 0.04, 0.025) * (1.0 - vHn) * 0.4; // (navy below, teal above, silver-lit tops, a warm glow low down)
    col = mix(nightCol, col, smoothstep(-0.06, 0.22, vSunH));
    // In the wandering rain (weather.js): heavy grey rain cloud; lightning lights them up.
    col = mix(col, uMist, uRain * 0.9);
    // Storm cloud over the rain: dark slate, a little lighter at the tops and on the sun's side.
    vec3 storm = vec3(0.07, 0.08, 0.1) * (0.6 + 0.8 * vHn) * (0.75 + 0.6 * diff) * (0.45 + 0.55 * smoothstep(-0.1, 0.3, vSunH));
    col = mix(col, storm, vStorm * (0.85 + 0.1 * uStormy));
    col = mix(col, vec3(dot(col, vec3(0.3, 0.4, 0.3))) * vec3(0.62, 0.66, 0.74), 0.45 * uStormy); // (the marsh's: all of them heavier, greyer)
    col += vec3(0.75, 0.8, 1.0) * uFlash * 1.5;
    // Seen through the sea's edge, at the horizon: the more water in between, the fainter and the more
    // the water's own colour (what is seen through it is bent in Shimmer.jsx).
    {
      vec3 ray = normalize(vWorld - cameraPosition);
      float b = dot(cameraPosition, ray), disc = b * b - dot(cameraPosition, cameraPosition) + SEA_R2;
      if (disc > 0.0 && b < 0.0 && dot(cameraPosition, cameraPosition) > SEA_R2 && distance(vWorld, cameraPosition) > -b) {
        float through = 1.0 - exp(-2.0 * sqrt(disc) / 45.0);
        col = mix(col, uMist * vec3(0.16, 0.34, 0.42), 0.25 + 0.6 * through);
        a *= 0.9 - 0.45 * through;
      }
    }
    gl_FragColor = vec4(col * a, a);
  }`;

export default function PuffClouds() {
  const { geometry, material, puffs, src, orders, keys } = useMemo(() => {
    const base = makePuffs(), gaps = makePuffs(5151, true), deck = makeDeck();
    gaps.push(...makeColumns(base.concat(gaps)));
    for (const p of gaps) p.gap = true;
    CLOUD_FIELD.puffs = base; // (the hawk's: the clouds everywhere)
    CLOUD_FIELD.gaps = gaps; // (the marsh's extra ones)
    const puffs = base.concat(gaps, deck);
    const n = puffs.length;
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const mk = (size) => new THREE.InstancedBufferAttribute(new Float32Array(n * size), size).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('iPos', mk(3));
    geometry.setAttribute('iCentre', mk(3));
    geometry.setAttribute('iData', mk(4));
    geometry.instanceCount = n;
    // The puffs' own values, in a fixed order (copied into the attributes sorted, each frame).
    const src = { pos: new Float32Array(n * 3), centre: new Float32Array(n * 3), data: new Float32Array(n * 4) };
    puffs.forEach((p, i) => {
      p.pos.toArray(src.pos, i * 3);
      p.centre.toArray(src.centre, i * 3);
      src.data.set([p.size, p.hn, p.variant + (p.gap ? 4 : 0) + (p.sparse ? 8 : 0) + (p.deck ? 16 : 0), p.rot], i * 4); // (+4: the marsh's only; +8: never in the marsh)
    });
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uPuff: { value: makePuffTexture() }, uWind: { value: new THREE.Matrix3() }, uSun: { value: SUN_DIR },
        uClear: { value: 0 }, uFade: { value: 220 }, uFadeOn: { value: 1 }, uRain: { value: 0 }, uStormy: { value: 0 }, uIris: { value: 0 }, uLow: { value: 1 }, uTall: { value: 0 }, uMist: { value: WEATHER.mist }, uFlash: { value: 0 }, uDeck: { value: 0 },
        uHoles: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 1, 0, -1)) },
        uRainDir: { value: RAIN_CENTRE }, uRainCos: { value: new THREE.Vector2(Math.cos(RAIN_OUTER + 0.1), Math.cos(RAIN_INNER * 0.7)) },
      },
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    // (Two orders: with the overcast (the rock planet) and without it, every other sky: not sorted there.)
    const most = n - deck.length;
    return { geometry, material, puffs, src, orders: [new Uint32Array(most).map((_, i) => i), new Uint32Array(n).map((_, i) => i)], keys: new Float32Array(n) };
  }, []);

  const wind = useMemo(() => ({ q: new THREE.Quaternion(), m4: new THREE.Matrix4(), cam: new THREE.Vector3(), t: 0, sorted: new THREE.Vector3(1e9, 0, 0), since: 0 }), []);
  useFrame(({ camera }, dt) => {
    const u = material.uniforms;
    wind.t += dt * (WORLDS.cam === WORLD_D ? DECK_WIND : 1);
    wind.q.setFromAxisAngle(WIND_AXIS, wind.t * WIND_RATE);
    CLOUD_FIELD.turn.copy(wind.q);
    CLOUD_FIELD.unturn.copy(wind.q).invert();
    u.uWind.value.setFromMatrix4(wind.m4.makeRotationFromQuaternion(wind.q));
    const r = camera.position.length();
    u.uRain.value = WEATHER.rain;
    u.uStormy.value = u.uIris.value = WORLDS.cam === WORLD_C ? 1 : 0;
    u.uLow.value = cloudHeightK();
    u.uTall.value = WORLDS.cam === WORLD_C ? 1 : 0;
    u.uDeck.value = WORLDS.cam === WORLD_D ? 1 : 0;
    if (u.uDeck.value && u.uHoles.value[0].w < 0) deckHoles().slice(0, 4).forEach((h, k) => u.uHoles.value[k].set(h.u.x, h.u.y, h.u.z, h.r));
    u.uFlash.value = WEATHER.flash;
    // Between the camera and the bird there is never cloud (see Clouds.jsx).
    u.uClear.value = camera.position.distanceTo(VIEW.target) + 3;
    u.uFade.value = 220 + Math.max(0, r - R) * 12;
    const low = SEA + (BASE_LOW - SEA) * cloudHeightK(); // (the cloud bases, lowered in the marsh)
    u.uFadeOn.value = u.uDeck.value ? 0 : 1 - THREE.MathUtils.smoothstep(r, R + low - 5, R + low + 5); // (the overcast: unbroken to the horizon)
    const order = orders[u.uDeck.value], fresh = geometry.instanceCount !== order.length;
    geometry.instanceCount = order.length;
    // Far to near: the camera, turned back into the clouds' own (unturned) frame.
    wind.cam.copy(camera.position).applyQuaternion(wind.q.invert());
    // (Sorted again only once the camera has moved a metre among them, or a fifth of a second on: the
    // order hardly changes from frame to frame, and sorting them all each frame cost: user 2026-12-22, speed.)
    wind.since += dt;
    if (!fresh && wind.cam.distanceToSquared(wind.sorted) < 1 && wind.since < 0.2) return;
    wind.sorted.copy(wind.cam);
    wind.since = 0;
    const cx = wind.cam.x, cy = wind.cam.y, cz = wind.cam.z, P = src.pos;
    for (let i = 0; i < order.length; i++) {
      const dx = P[i * 3] - cx, dy = P[i * 3 + 1] - cy, dz = P[i * 3 + 2] - cz;
      keys[i] = dx * dx + dy * dy + dz * dz;
    }
    // (Far to near by insertion, from last time's order: nearly in order already, so a few swaps, where a
    // full sort each time cost (2026-12-26, speed). The same order either way. Far out of order (the first
    // time, or after a jump): a full sort.)
    let moves = 0;
    const most = order.length * 6;
    for (let j = 1; j < order.length && moves <= most; j++) {
      const i = order[j], k = keys[i];
      let m = j - 1;
      while (m >= 0 && keys[order[m]] < k) { order[m + 1] = order[m]; m--; moves++; }
      order[m + 1] = i;
    }
    if (moves > most) order.sort((a, b) => keys[b] - keys[a]);
    const ap = geometry.attributes.iPos.array, ac = geometry.attributes.iCentre.array, ad = geometry.attributes.iData.array;
    for (let j = 0; j < order.length; j++) {
      const i = order[j];
      ap[j * 3] = P[i * 3]; ap[j * 3 + 1] = P[i * 3 + 1]; ap[j * 3 + 2] = P[i * 3 + 2];
      ac[j * 3] = src.centre[i * 3]; ac[j * 3 + 1] = src.centre[i * 3 + 1]; ac[j * 3 + 2] = src.centre[i * 3 + 2];
      ad[j * 4] = src.data[i * 4]; ad[j * 4 + 1] = src.data[i * 4 + 1]; ad[j * 4 + 2] = src.data[i * 4 + 2]; ad[j * 4 + 3] = src.data[i * 4 + 3];
    }
    geometry.attributes.iPos.needsUpdate = true;
    geometry.attributes.iCentre.needsUpdate = true;
    geometry.attributes.iData.needsUpdate = true;
  });

  return <mesh geometry={geometry} material={material} renderOrder={1} frustumCulled={false} raycast={() => null} />;
}
