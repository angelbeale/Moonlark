// Works out where every plant, stone and tuft of grass on the planet goes, and saves it compressed
// as public/placements.bin, for the game to read as it loads instead of working it all out itself
// (see src/baked.js). Run by `npm run build` before Vite builds the game; run it by hand
// (`node scripts/bake.mjs`) to try the saved placing in development with ?baked.
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const t0 = performance.now();
const { FLORA, encodeFlora } = await import('../src/flora.js');
const { grassPatches, encodeGrass } = await import('../src/grassPlaces.js');
const patches = grassPatches();
const bytes = (await import('../src/baked.js')).writeParts({ flora: encodeFlora(FLORA), grass: encodeGrass(patches) });
const packed = gzipSync(bytes, { level: 9 });
const file = fileURLToPath(new URL('../public/placements.bin', import.meta.url));
writeFileSync(file, packed);
const tufts = patches.reduce((a, p) => a + p.tufts.length, 0);
console.log(`placements.bin: ${FLORA.length} plants and stones, ${tufts} tufts in ${patches.length} patches; ${(bytes.length / 1e6).toFixed(2)} MB, ${(packed.length / 1e6).toFixed(2)} MB compressed; ${((performance.now() - t0) / 1000).toFixed(1)} s`);
