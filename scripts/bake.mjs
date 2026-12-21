// Works out where every plant, stone and tuft of grass on the planet goes, and saves it compressed
// as public/placements.bin, for the game to read as it loads instead of working it all out itself
// (see src/baked.js). Run by `npm run build` before Vite builds the game; run it by hand
// (`node scripts/bake.mjs`) to try the saved placing in development with ?baked.
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const t0 = performance.now();
const { FLORA, encodeFlora, worldFlora } = await import('../src/flora.js');
const { WORLD_B } = await import('../src/world.js');
const { grassPatchesSaved: grassPatches, encodeGrass } = await import('../src/grassPlaces.js');
const patches = grassPatches();
// (The new world's too: its plants and stones, and its grass.)
const floraB = worldFlora(WORLD_B).filter((t) => !t.isle), patchesB = grassPatches(WORLD_B);
const { writeParts } = await import('../src/baked.js');
const bytes = writeParts({ flora: encodeFlora(FLORA.filter((t) => !t.isle)), grass: encodeGrass(patches) });
const packed = gzipSync(bytes, { level: 9 });
const file = fileURLToPath(new URL('../public/placements.bin', import.meta.url));
writeFileSync(file, packed);
// (The new world's, in a file of its own: fetched after the start is up, src/baked.js loadBakedB.)
const packedB = gzipSync(writeParts({ floraB: encodeFlora(floraB), grassB: encodeGrass(patchesB) }), { level: 9 });
writeFileSync(fileURLToPath(new URL('../public/placementsB.bin', import.meta.url)), packedB);
console.log(`placementsB.bin (the new world): ${floraB.length} plants and stones; ${(packedB.length / 1e6).toFixed(2)} MB compressed`);
const tufts = patches.reduce((a, p) => a + p.tufts.length, 0);
console.log(`placements.bin: ${FLORA.length} plants and stones, ${tufts} tufts in ${patches.length} patches; ${(bytes.length / 1e6).toFixed(2)} MB, ${(packed.length / 1e6).toFixed(2)} MB compressed; ${((performance.now() - t0) / 1000).toFixed(1)} s`);
