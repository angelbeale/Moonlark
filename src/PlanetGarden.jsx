// The garden on the planet (planetGarden.js), drawn the way the moon draws its planting
// (IslandPlants.jsx): shrubs of leaf cards, yellow blossom, and twiggy bushes. In metres, on the
// planet (its centre at the origin).
import { useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { gardenPlants } from './planetGarden.js';
import { buildCardCloud, PLANT_SIZE, SHRUB } from './islandPlants.js';
import { growTree, varyPreset, PRESETS } from './islandTree.js';
import { rng, ISLAND_SCALE } from './island.js';
import { leafMaterial } from './IslandPlants.jsx';

const S = ISLAND_SCALE; // metres per study unit
const Y = new THREE.Vector3(0, 1, 0);

// The twiggy bushes, grown as on the moon, each stood upright on its own patch of the planet.
function buildTwigs(twigs) {
  const wood = [], leaves = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), spin = new THREE.Quaternion(), s = new THREE.Vector3();
  for (const t of twigs) {
    const r = rng(t.seed);
    const g = growTree(varyPreset(PRESETS.twig, r), r);
    q.setFromUnitVectors(Y, t.up).multiply(spin.setFromAxisAngle(Y, t.rot));
    m.compose(t.p, q, s.setScalar(t.scale));
    wood.push(g.wood.applyMatrix4(m));
    leaves.push(g.leaves.applyMatrix4(m));
  }
  return { wood: wood.length ? mergeGeometries(wood) : null, leaves: leaves.length ? mergeGeometries(leaves) : null };
}

/** The start's garden, or (plants) another such planting: the islands' (planetGarden.js isleGardens). */
export default function PlanetGarden({ plants }) {
  const { foliage, flowers, twigs } = plants ?? gardenPlants();
  // (The moon's card sizes and densities, from the study's units to metres.)
  // (Broad leaves on bigger cards, fewer of them.)
  const shrubs = useMemo(
    () => ['small', 'broad'].map((tex) => {
      const big = tex === 'broad' ? 1.5 : 1;
      return [tex, buildCardCloud(foliage.filter((v) => v.tex === tex), { cardSize: 0.42 * PLANT_SIZE * SHRUB * S * big, perArea: 34 / PLANT_SIZE / (SHRUB * SHRUB) / (S * S) / (big * big), seed: 2 })];
    }),
    [foliage],
  );
  const blossom = useMemo(
    () => buildCardCloud(flowers.map((f) => ({ p: f.p, r: f.size * 0.5, color: f.color, up: f.up, unit: 1 / S })), { cardSize: 0.22 * PLANT_SIZE * S, perArea: 30 / PLANT_SIZE / (S * S), seed: 3, minCards: 2 }),
    [flowers],
  );
  const bushes = useMemo(() => buildTwigs(twigs), [twigs]);
  return (
    <group>
      {shrubs.map(([tex, g]) => <mesh key={tex} geometry={g} material={leafMaterial(tex)} raycast={() => null} />)}
      <mesh geometry={blossom} material={leafMaterial('flower')} raycast={() => null} />
      {bushes.wood && (
        <mesh geometry={bushes.wood} raycast={() => null}>
          <meshStandardMaterial vertexColors roughness={1} />
        </mesh>
      )}
      {bushes.leaves && <mesh geometry={bushes.leaves} material={leafMaterial(PRESETS.twig.texture)} raycast={() => null} />}
    </group>
  );
}
