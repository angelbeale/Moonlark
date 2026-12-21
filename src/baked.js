// Placements worked out in advance: where every plant, stone and tuft of grass on the planet goes
// (flora.js, grassPlaces.js). Every player gets the same planet, so instead of each device working
// it all out as the game loads (seconds of it, more on a phone), scripts/bake.mjs works it out once
// when the game is built and saves it, compressed, as placements.bin; the game reads it from there.
//
// Used in the built game; in development (npm run dev) only with ?baked, so changes to the placing
// show at once (and ?fresh in the built game works it out live, as before). If the file is missing,
// or can't be read, the placing is simply worked out live.
//
// The file: a header (its length, then JSON: for each part, its arrays' types, where they start
// and how long they are), then the arrays themselves, each starting on a 4-byte boundary.
const ask = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search);
const want = !!ask && !ask.has('fresh') && (import.meta.env?.PROD || ask.has('baked'));

async function load(file = 'placements.bin', early = window.placementsFetch) {
  try {
    if (typeof DecompressionStream === 'undefined') return null;
    // (Already on its way if the page started it: vite.config.js.)
    const res = await (early || fetch(new URL(file, document.baseURI)));
    if (!res.ok) return null;
    const buf = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    return readParts(buf);
  } catch (e) {
    console.warn('placements.bin could not be read; working the placing out instead', e);
    return null;
  }
}

/** The file's parts: { name: [typed arrays] }. */
export function readParts(buf) {
  const size = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, size)));
  const out = {};
  for (const [name, arrays] of Object.entries(head.parts)) out[name] = arrays.map(([type, at, n]) => new globalThis[type](buf, at, n));
  return out;
}

/** ...and the file's bytes from them (before compression). */
export function writeParts(parts) {
  const head = { parts: {} };
  const pad = (n) => (n + 3) & ~3;
  // The header's length depends on the offsets in it: lay it out with room to spare, then fill it in.
  const room = pad(4 + 64 * Object.values(parts).reduce((a, p) => a + p.length, 0) + 256);
  let at = room;
  for (const [name, arrays] of Object.entries(parts)) {
    head.parts[name] = arrays.map((a) => { const e = [a.constructor.name, at, a.length]; at = pad(at + a.byteLength); return e; });
  }
  const json = new TextEncoder().encode(JSON.stringify(head));
  if (4 + json.length > room) throw new Error('header too big');
  const bytes = new Uint8Array(at);
  new DataView(bytes.buffer).setUint32(0, json.length, true);
  bytes.set(json, 4);
  for (const [name, arrays] of Object.entries(parts)) arrays.forEach((a, i) => bytes.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), head.parts[name][i][1]));
  return bytes;
}

export const BAKED = want ? await load() : null;
/*
 * The new world's placings are a file of their own (placementsB.bin), fetched only once the start is
 * up (Planet.jsx AfterStart waits for it): the download before "tap to play" is no bigger than before
 * the new world was added. Resolves once they're in BAKED (or at once, if there's nothing to fetch).
 */
let bakedB = null;
export function loadBakedB() {
  if (!bakedB) bakedB = !want || !BAKED ? Promise.resolve() : load('placementsB.bin', null).then((b) => { if (b) Object.assign(BAKED, b); });
  return bakedB;
}
