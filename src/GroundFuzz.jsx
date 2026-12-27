// Ground fuzz: where the grass tufts are sparse (bare ground, under the trees and shrubs, the arid
// stretches, all the high ground), the ground near the camera gets a short fur of grass by shell texturing. The ground's
// own triangles are drawn again LAYERS times, each copy lifted a little further along the ground's
// normal; each copy keeps only the strands' cross-sections there (thinner the higher it is), so
// stacked they make tapering strands. Cheap where it can be: only ground patches near the camera
// are drawn, the layers use Lambert lighting with no shadow maps, and the upper layers drop away
// with distance (all of it gone by FADE_END).
//
// The shells share the terrain mesh's own vertex data (position, normal, colour), so a crater
// dented into the ground dents the fuzz with it.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PLANET, SEA, rng, WORLD_A } from './world.js';
import { PLANET_TERRAIN, TERRAIN_OF, PLANET_B, PLANET_C } from './Planet.jsx';
import { grassChance } from './Grass.jsx';
import Still from './Still.jsx';
import { worldShown } from './quality.js';

const LAYERS = 14;
const HEIGHT = 0.24; // m: the fuzz's full height
const CELLS = 9; // ground patches: the planet cut into a CELLS³ grid of direction cells (~11 m across)
const FADE_START = 7; // m from the camera: upper layers start to drop away
const FADE_END = 30; // m: no fuzz beyond this
const NO_FUZZ = new URLSearchParams(location.search).has('nofuzz'); // for measuring its cost

const sm = THREE.MathUtils.smoothstep;

/** How much fuzz each terrain vertex gets (0–1): where grass is thin, on dry land off the beach, at any height (the high ground has no tufts at all), not on steep faces. */
function fuzzWeights(geo) {
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  const w = new Float32Array(pos.count);
  const d = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i);
    const h = d.length() - PLANET.radius;
    if (h < SEA + 0.7) continue;
    d.normalize();
    n.fromBufferAttribute(nor, i);
    const c = THREE.MathUtils.clamp(n.dot(d), 0.05, 1);
    const slope = Math.sqrt(1 - c * c) / c; // rise over run, as slopeAt
    if (slope > 0.75) continue;
    const thin = 1 - sm(grassChance(d, h, slope), 0.2, 0.55);
    w[i] = thin * sm(h, SEA + 0.7, SEA + 1.4) * (1 - sm(slope, 0.5, 0.75));
  }
  return w;
}

/** The new world's fur: on all dry ground that isn't too steep. */
function landWeights(geo, from = 0.7, to = 1.4) {
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  const w = new Float32Array(pos.count);
  const d = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i);
    const h = d.length() - PLANET.radius;
    if (h < SEA + from) continue;
    d.normalize();
    n.fromBufferAttribute(nor, i);
    const c = THREE.MathUtils.clamp(n.dot(d), 0.05, 1);
    const slope = Math.sqrt(1 - c * c) / c;
    w[i] = sm(h, SEA + from, SEA + to) * (1 - sm(slope, 0.5, 0.75));
  }
  return w;
}

/**
 * The strands, worked out once into a picture that repeats every TILE cells, so that the shader only
 * looks them up. Each strand stands anywhere in its cell and reaches over into the ones round it
 * (none is cut off at a cell's edge, which showed as a grid), with its own height and thickness.
 * Red: how high up (0–1) there's still strand at that spot; green: that strand's own shade; blue:
 * soft lumps, for taller and shorter clumps.
 */
const TILE = 72; // cells
const CELL = 1 / 32; // m
const TEXELS = 512;
let strandsTexture = null;
function strands() {
  if (strandsTexture) return strandsTexture;
  const r = rng(411);
  const data = new Uint8Array(TEXELS * TEXELS * 4);
  const per = TEXELS / TILE;
  for (let j = 0; j < TILE; j++) for (let i = 0; i < TILE; i++) {
    const x = (i + r()) * per, y = (j + r()) * per, tall = 0.4 + 0.6 * r(), thick = (0.4 + 0.16 * r()) * per, shade = r() * 255;
    const m = Math.ceil(thick);
    for (let b = Math.floor(y) - m; b <= y + m; b++) for (let a = Math.floor(x) - m; a <= x + m; a++) {
      const d = Math.hypot(a + 0.5 - x, b + 0.5 - y) / thick;
      if (d >= 1) continue;
      // (Its thickness at t of its height is 1 - 0.8 t²: so it reaches this far up, this far out.)
      const top = Math.min(1, Math.sqrt((1 - d) / 0.8)) * tall * 255;
      const k = (((b + TEXELS) % TEXELS) * TEXELS + ((a + TEXELS) % TEXELS)) * 4;
      if (top > data[k]) { data[k] = top; data[k + 1] = shade; }
    }
  }
  // The lumps: smooth noise, 9 and 23 to the picture.
  const layer = (n) => {
    const g = Float32Array.from({ length: n * n }, () => r()), s = (t) => t * t * (3 - 2 * t);
    return (x, y) => {
      const u = (x / TEXELS) * n, v = (y / TEXELS) * n, i = Math.floor(u), j = Math.floor(v), f = s(u - i), h = s(v - j);
      const at = (a, b) => g[((j + b) % n) * n + ((i + a) % n)];
      return (at(0, 0) * (1 - f) + at(1, 0) * f) * (1 - h) + (at(0, 1) * (1 - f) + at(1, 1) * f) * h;
    };
  };
  const big = layer(9), small = layer(23);
  for (let y = 0; y < TEXELS; y++) for (let x = 0; x < TEXELS; x++) {
    const k = (y * TEXELS + x) * 4;
    data[k + 2] = 255 * THREE.MathUtils.smoothstep(0.6 * big(x, y) + 0.4 * small(x, y), 0.2, 0.8);
    data[k + 3] = 255;
  }
  const t = new THREE.DataTexture(data, TEXELS, TEXELS);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 2;
  t.needsUpdate = true;
  return (strandsTexture = t);
}

function makeMaterial(extra = {}) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, ...extra });
  const uniforms = { uTime: { value: 0 }, uStrands: { value: strands() } };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = /* glsl */ `attribute float fuzz;
attribute float aLayer;
uniform float uTime;
varying vec3 vFzBase;
varying vec3 vFzNormal;
varying float vFzLayer;
varying float vFzWeight;
varying float vFzDist;
` + shader.vertexShader.replace(
      '#include <begin_vertex>',
      /* glsl */ `#include <begin_vertex>
      {
        float layer = aLayer;
        vFzBase = position;
        vFzNormal = normal;
        vFzLayer = layer;
        vFzWeight = fuzz;
        transformed += normal * ( ${HEIGHT} * layer * fuzz );
        // Wind: the tips lean with the same gusts as the grass.
        float gust = sin( uTime * 1.3 + position.x * 0.21 + position.z * 0.17 ) * 0.6
                   + sin( uTime * 2.7 + position.y * 0.43 + position.x * 0.11 ) * 0.3;
        vec3 side = normalize( cross( normal, vec3( 0.31, 0.95, 0.17 ) ) );
        transformed += side * gust * 0.06 * layer * layer * fuzz;
        vFzDist = distance( ( modelMatrix * vec4( transformed, 1.0 ) ).xyz, cameraPosition );
      }`,
    );
    shader.fragmentShader = /* glsl */ `varying vec3 vFzBase;
varying vec3 vFzNormal;
varying float vFzLayer;
varying float vFzWeight;
varying float vFzDist;
uniform sampler2D uStrands;
` + shader.fragmentShader.replace(
      '#include <color_fragment>',
      /* glsl */ `#include <color_fragment>
      {
        // Upper layers drop away with distance, and the whole fur where there's little of it.
        // (With a fine grain, so it thins out to nothing instead of ending at a line.)
        float reach = vFzWeight * ( 1.0 - smoothstep( ${FADE_START.toFixed(1)}, ${FADE_END.toFixed(1)}, vFzDist ) );
        reach -= ( 1.0 - reach ) * 0.35 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
        if ( vFzLayer > reach ) discard;
        // The strands (see strands()), on the ground laid flat along whichever axis it faces most; in
        // clumps, taller and shorter, read from the same picture much larger and turned, so that its
        // repeats never line up.
        vec3 fa = abs( vFzNormal );
        vec2 q = fa.y >= fa.x && fa.y >= fa.z ? vFzBase.xz : ( fa.x >= fa.z ? vFzBase.yz : vFzBase.xy );
        q *= ${(1 / (TILE * CELL)).toFixed(5)};
        vec4 strand = texture2D( uStrands, q );
        float clump = 0.5 + 0.5 * texture2D( uStrands, mat2( 0.29, 0.17, -0.17, 0.29 ) * q ).b;
        float top = strand.r * clump;
        if ( vFzLayer > top ) discard;
        float t = vFzLayer / max( top, 1e-3 ), shade = strand.g;
        // A little darker down in the fur, paler and straw-coloured at the tips; each strand its own shade.
        diffuseColor.rgb *= mix( 0.82, 1.15, vFzLayer ) * ( 0.9 + 0.2 * shade );
        diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 1.1, 1.07, 0.85 ), t * shade );
      }`,
    );
  };
  return mat;
}

/**
 * Group a mesh's furred triangles into patches (by keyOf(a vertex's position) → a key) and give
 * each its own instanced copy of the mesh's data, LAYERS deep. fuzz: per-vertex weights (0–1).
 */
function makePatches(geo, fuzz, keyOf) {
  const pos = geo.attributes.position, idx = geo.index.array;
  const groups = new Map();
  const a = new THREE.Vector3();
  for (let t = 0; t < idx.length; t += 3) {
    const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
    if (Math.max(fuzz.array[i0], fuzz.array[i1], fuzz.array[i2]) < 0.03) continue;
    const key = keyOf(a.fromBufferAttribute(pos, i0));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i0, i1, i2);
  }
  const out = [];
  const v = new THREE.Vector3();
  for (const tri of groups.values()) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', pos);
    g.setAttribute('normal', geo.attributes.normal);
    g.setAttribute('color', geo.attributes.color);
    g.setAttribute('fuzz', fuzz);
    g.setIndex(tri);
    g.setAttribute('aLayer', new THREE.InstancedBufferAttribute(new Float32Array(LAYERS), 1));
    setLayers(g, LAYERS);
    // Bounds of this patch alone (the shared attribute covers the whole mesh).
    const centre = new THREE.Vector3();
    for (const i of tri) centre.add(v.fromBufferAttribute(pos, i));
    centre.divideScalar(tri.length);
    let radius = 0;
    for (const i of tri) radius = Math.max(radius, v.fromBufferAttribute(pos, i).distanceTo(centre));
    g.boundingSphere = new THREE.Sphere(centre, radius + HEIGHT + 0.5);
    out.push(g);
  }
  return out;
}

/** Draw a patch's lowest n layers, the top one first: what it hides of those below needn't be drawn. */
function setLayers(g, n) {
  if (g.instanceCount === n) return;
  g.instanceCount = n;
  const a = g.attributes.aLayer;
  for (let i = 0; i < n; i++) a.array[i] = (n - i) / LAYERS;
  a.needsUpdate = true;
}

/** Draw patches (makePatches) of fur, only those near the camera. */
function FuzzPatches({ patches, material, world = null }) {
  const refs = useRef([]);
  const tick = useRef(0);
  const centres = useMemo(() => patches.map(() => new THREE.Vector3()), [patches]);
  const known = useRef(-1);
  useFrame(({ camera }, dt) => {
    material.userData.uniforms.uTime.value += dt;
    // (The patches' centres in the world, worked out again only when they've moved: a moon's fur moves with its moon.)
    const v = refs.current[0]?.parent?.userData.still?.v ?? -1, again = v !== known.current || v < 0;
    known.current = v;
    if (again) for (let i = 0; i < patches.length; i++) { const mesh = refs.current[i]; if (mesh) centres[i].copy(patches[i].boundingSphere.center).applyMatrix4(mesh.matrixWorld); }
    // (A planet's not on the screen: left as it is. On it, half the patches each frame, by turns (2026-12-26, speed).)
    if (world && !worldShown(world)) return;
    const half = ++tick.current & 1;
    for (let i = half; i < patches.length; i += 2) {
      const mesh = refs.current[i];
      if (!mesh) continue;
      const s = patches[i].boundingSphere, c = centres[i];
      // (Only the layers that reach that high at its nearest point: the rest would be thrown away in the shader.)
      const near = 1 - sm(camera.position.distanceTo(c) - s.radius, FADE_START, FADE_END);
      mesh.visible = near > 0;
      if (near > 0) setLayers(patches[i], Math.ceil(LAYERS * near));
    }
  });
  // (Never moved within their parent: their own matrices left as they are, user 2026-12-22: speed.)
  return <Still>{patches.map((g, i) => <mesh key={i} ref={(m) => (refs.current[i] = m)} geometry={g} material={material} matrixAutoUpdate={false} raycast={() => null} />)}</Still>;
}

/** A planet's fur. The new world's: on all its dry ground, clusters and sand alike, the colour of the ground under it (user). */
export default function GroundFuzz({ world = WORLD_A }) {
  const home = world === WORLD_A;
  const material = useMemo(() => makeMaterial(), []);
  const patches = useMemo(() => {
    const marsh = world.key === 'C'; // (the marsh world's: on its islands, from just over the water)
    const geo = home ? PLANET_TERRAIN.geometry : TERRAIN_OF.get(marsh ? PLANET_C : PLANET_B);
    if (NO_FUZZ || !geo || !geo.index) return [];
    const fuzz = new THREE.BufferAttribute(home ? fuzzWeights(geo) : marsh ? landWeights(geo, -0.02, 0.1) : landWeights(geo), 1);
    // Patches by direction from the planet's centre.
    const d = new THREE.Vector3();
    return makePatches(geo, fuzz, (p) => { d.copy(p).normalize(); return `${Math.round(d.x * CELLS)},${Math.round(d.y * CELLS)},${Math.round(d.z * CELLS)}`; });
  }, [home, world]);
  return <FuzzPatches patches={patches} material={material} world={world} />;
}

/** A moon's fur: where its ground mesh (island.js islandGeometry) carries a `fuzz` weight (the
 * first moon's clearing). Drawn in the moon's frame, so it moves with it. Unfogged, like its ground. */
export function IslandFuzz({ geometry, fog = false }) {
  const material = useMemo(() => makeMaterial(fog ? {} : { fog: false }), [fog]);
  const patches = useMemo(() => {
    const fuzz = geometry.attributes.fuzz;
    if (NO_FUZZ || !fuzz || !geometry.index || !fuzz.array.some((w) => w > 0.03)) return [];
    // Patches about 11 m square.
    return makePatches(geometry, fuzz, (p) => `${Math.round(p.x / 11)},${Math.round(p.y / 11)},${Math.round(p.z / 11)}`);
  }, [geometry]);
  return <FuzzPatches patches={patches} material={material} />;
}
