import { Children, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { LIGHT } from './quality.js';
import { farGeometry, simplifierReady } from './farModel.js';
import { THREAT } from './threats.js';
import { growIslandPlants } from './islandPlants.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import Flora from './Props.jsx';
import Glow from './Glow.jsx';
import Grass, { GRASS_FADE_RANGE, MARSH_FAR_TONE } from './Grass.jsx';
import Marsh from './Marsh.jsx';
import GroundFuzz, { IslandFuzz } from './GroundFuzz.jsx';
import IslandPlants, { ROCK_MATERIAL as ISLAND_ROCK } from './IslandPlants.jsx';
import { recolorMaterial, islandRockShape, rock } from './Props.jsx';
import PlanetGarden from './PlanetGarden.jsx';
import { isleGardens } from './planetGarden.js';
import Beam from './Beam.jsx';
import Portal from './Portal.jsx';
import Mosasaur from './Mosasaur.jsx';
import FishSchools from './FishSchools.jsx';
import Clouds from './Clouds.jsx';
import PuffClouds from './PuffClouds.jsx';

// Puff clouds; ?marchclouds for the marched volume clouds instead (heavier).
const MARCH_CLOUDS = typeof location !== 'undefined' && new URLSearchParams(location.search).has('marchclouds');
import { GLOW } from './glow.js';
import { zones } from './canopy.js';
import {
  PLANET, MOON, SEA, ATMOSPHERE_THICKNESS,
} from './world.js';
import { shoreType } from './world.js';
import { WAKE_GLSL, wakePlanet, CROC_WAKE_GLSL, crocBody, crocTrailPts } from './wake.js';
import { MOONS, MOON_B, MOON_B2, MOON_B3, MOON_C, DEBRIS_B, WORLDS, OCEAN_B, OCEAN_DROP, OCEAN_EASE, ISLES_B, ISLE_DOME, ISLET_B, ISLE_SHORE_GLSL, DEEPEN_TEXTURE, DEEPEN_SCALE, WORLD_A, WORLD_B, WORLD_C, WORLD_D, buildRockGrid, tideCentre, TIDE_SEA, TIDE_SHIFT, inPortal, WORLD_TIME, rng as rngD, C_CLEAR, buildMarshGrid, MARSH_DOOR_A, PLANET_B_WAVES, PLANET_BASE_HEIGHT, onIsle, isleLook, isleMiddle } from './world.js';
import { worldFlora } from './flora.js';
import MarshPads, { IslePads } from './MarshPads.jsx';
import { loadBakedB } from './baked.js';
import { marshGrassSteps, isleGrassLooks } from './grassPlaces.js';

import { C, sm, planetColor, planetColorB, planetColorC, isleColor, MARL, WATER_SEEN, WATER_SHARE, IN_WATER, SAND_B, GREEN_B } from './groundColor.js';
import { shaded } from './treeShade.js';
export { planetColor };
// The ground's colour with the trees' shade on it (treeShade.js).
const GROUND_A = shaded(planetColor, WORLD_A), GROUND_B = shaded(planetColorB, WORLD_B);

/** Moon ground, in the planet's colours: grass and dry grass with sandy stretches, green meadow
 *  under its vegetation clusters, rock on the steep slopes. */
// The planet's ground texture; no haze (the moon is far off and the haze would wash it pale).
const MOON_MATERIAL = makeTerrainMaterial({ fog: false });

/** Terrain material: vertex colours broken up with layered noise (patchy grass, grainy rock). */
/**
 * Bare earth where the planet's ground is too steep for the fuzz (GroundFuzz.jsx fades out at the same
 * steepness): clay and soil in uneven layers, streaked down the face where water has run.
 */
const glslColor = (hex) => { const c = new THREE.Color(hex); return `vec3( ${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)} )`; };
const earthGLSL = (dark, mid, seam) => `
      {
        vec3 eUp = normalize( vTerrainPos );
        float eC = clamp( dot( normalize( vTerrainNormal ), eUp ), 0.05, 1.0 );
        float run = sqrt( 1.0 - eC * eC ) / eC; // rise over run
        if ( run > 0.35 ) {
          float eH = length( vTerrainPos ) - ${PLANET.radius.toFixed(1)};
          float rough = fine; // (a ragged edge, not a contour line; the ground's own noise, used again: cheap)
          float bare = smoothstep( 0.5, 0.64, run + ( rough - 0.47 ) * 0.5 ) * smoothstep( ${(SEA + 0.1).toFixed(2)}, ${(SEA + 0.9).toFixed(2)}, eH + rough - 0.5 );
          if ( bare > 0.0 ) {
            float at = eH + 3.4 * ( broad - 0.47 ) + 0.9 * ( fine - 0.47 ); // the layers, tilted and buckled a little
            float layer = tLine( at * 2.1 ), thin = tLine( at * 7.3 + 40.0 );
            float seen = smoothstep( 0.35, 0.6, broad ); // where the layers show; elsewhere soil has slumped over them
            layer = mix( rough, layer, 0.45 + 0.5 * seen );
            vec3 earth = mix( ${glslColor(dark)}, ${glslColor(mid)}, smoothstep( 0.25, 0.7, layer ) );
            earth = mix( earth, ${glslColor(seam)}, smoothstep( 0.66, 0.88, thin ) * 0.45 * seen ); // thin pale seams
            float gully = tNoise( eUp * ${(PLANET.radius * 3.4).toFixed(1)} + eH * 0.15 );
            earth *= 0.66 + 0.62 * smoothstep( 0.2, 0.8, gully );
            earth *= 0.86 + 0.28 * grain; // grit
            diffuseColor.rgb = mix( diffuseColor.rgb, earth, bare );
          }
        }
      }`;

// (Bare earth on steep ground: this world's only; the new world's cliffs are sand like the rest: user.)
const EARTH = ['#3b322a', '#5f5244', '#7d7262'];
/*
 * The marsh world's grass, seen from too far off for its tufts to be drawn (they thin out with distance:
 * Grass.jsx): painted onto its ground and its grassy water instead (user: the planet looked bare and
 * jagged from high up), fading in as they fade out, in the grass's colour, streaked a little.
 */
// (near: the ground's painted near the camera too, under the blades, as dark as the grass looks, so grass growing in
// at the edge of view doesn't pop out dark from light ground (user 2026-12-27); the water only far off, as it hides what's under it.)
const marshFarGLSL = (pos, noise, h, near = false) => `
        float gFar = ${near ? '1.0' : `smoothstep( ${(GRASS_FADE_RANGE[0] * 1.2).toFixed(1)}, ${GRASS_FADE_RANGE[1].toFixed(1)}, length( vViewPosition ) )`}
                   * smoothstep( ${(-C_CLEAR - 0.1).toFixed(2)}, ${(-C_CLEAR + 0.3).toFixed(2)}, ${h} );
        float gStreak = ${noise}( ${pos} * 1.9 ) * 0.55 + ${noise}( ${pos} * 6.3 + 17.0 ) * 0.45;
        float gSwathe = ${noise}( ${pos} * 0.09 + 5.0 ) * 0.6 + ${noise}( ${pos} * 0.27 - 9.0 ) * 0.4; // (broad swathes, lighter and darker, as wind lays the grass)
        vec3 gRoot = mix( ${glslColor(MARL)}, ${glslColor(WATER_SEEN)}, ${WATER_SHARE.toFixed(2)} * smoothstep( ${IN_WATER[0].toFixed(2)}, ${IN_WATER[1].toFixed(2)}, -( ${h} ) ) ); // (as the blades: groundColor.js marshGrassRoot)
        diffuseColor.rgb = mix( diffuseColor.rgb, gRoot * ${(1.1 * MARSH_FAR_TONE).toFixed(3)} * ( 0.8 + 0.4 * gStreak ) * ( 0.78 + 0.44 * gSwathe ), gFar );`;
function makeTerrainMaterial(extra = {}, earth = false, marsh = false, rock = false) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, ...extra });
  mat.customProgramCacheKey = () => (rock ? 'terrain-rock' : marsh ? 'terrain-marsh' : earth ? 'terrain-earth-' + earth : 'terrain');
  const rockU = rock === true ? TIDE_UNIFORMS : rock; // (rock: the tide's water ball, or (an island dressed as the rock planet's elsewhere) a plain sea's)
  if (rock) mat.userData.uniforms = rockU;
  mat.onBeforeCompile = (shader) => {
    if (rock) Object.assign(shader.uniforms, rockU);
    shader.vertexShader = 'varying vec3 vTerrainPos;\nvarying vec3 vTerrainNormal;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n  vTerrainPos = position;\n  vTerrainNormal = normal;',
    );
    shader.fragmentShader = /* glsl */ `varying vec3 vTerrainPos;
varying vec3 vTerrainNormal;
float tHash( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
float tNoise( vec3 p ) {
  vec3 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( tHash( i ), tHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( tHash( i + vec3( 0, 1, 0 ) ), tHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( tHash( i + vec3( 0, 0, 1 ) ), tHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( tHash( i + vec3( 0, 1, 1 ) ), tHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
float tLine( float x ) { float i = floor( x ), f = x - i; f = f * f * ( 3.0 - 2.0 * f ); return mix( tHash( vec3( i, 3.7, 9.1 ) ), tHash( vec3( i + 1.0, 3.7, 9.1 ) ), f ); } // noise along a line
float tFbm( vec3 p ) { return 0.5 * tNoise( p ) + 0.25 * tNoise( p * 2.03 ) + 0.125 * tNoise( p * 4.07 ) + 0.0625 * tNoise( p * 8.13 ); }
${rock ? ROCK_GLSL : ''}
` + shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      {
        float broad = tFbm( vTerrainPos * 0.18 );
        float fine = tFbm( vTerrainPos * 1.7 );
        float grain = tNoise( vTerrainPos * 9.0 );
        diffuseColor.rgb *= 0.72 + 0.42 * broad + 0.18 * ( fine - 0.5 ) + 0.08 * ( grain - 0.5 );
        diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 1.06, 1.0, 0.88 ), smoothstep( 0.55, 0.8, broad ) ); // sun-bleached patches
        ${earth ? earthGLSL(...EARTH) : ''}
        ${marsh ? marshFarGLSL('vTerrainPos', 'tNoise', `( length( vTerrainPos ) - ${PLANET.radius.toFixed(1)} )`, true) : ''}
        ${rock ? 'rockGround( diffuseColor.rgb, vTerrainPos, length( vViewPosition ) );' : ''}
      }`,
    );
    if (rock) shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n        roughnessFactor = mix( roughnessFactor, 0.25, rockSheen( vTerrainPos ) );');
  };
  return mat;
}
const TERRAIN_MATERIAL = makeTerrainMaterial({}, 'A');
const TERRAIN_MATERIAL_B = makeTerrainMaterial({});
const TERRAIN_MATERIAL_C = makeTerrainMaterial({}, false, true);
/*
 * The black rock planet (world.js WORLD_D): its ground wet and glossy where the tide is over it or has
 * just left it (the water's ball now, TIDE_UNIFORMS); its rockiness is real rocks on it (RockCarpet).
 */
const TIDE_UNIFORMS = { uTideC: { value: new THREE.Vector3() }, uTideR: { value: PLANET.radius + TIDE_SEA } };
const TIDE_GLSL = /* glsl */ `
uniform vec3 uTideC;
uniform float uTideR;
// (How wet the rock at p is: under the water's ball, or just above it, where the waves wash.)
float rockWet( vec3 p ) { return 1.0 - smoothstep( -0.1, 0.6, length( p - uTideC ) - uTideR ); }
// (Glossy only where it's just wet: at the water's edge and on what the tide has just left; under the
// water the ground is matte (user 2026-12-26: it looked shiny down there).)
float rockSheen( vec3 p ) { float h = length( p - uTideC ) - uTideR; return ( 1.0 - smoothstep( -0.1, 0.6, h ) ) * smoothstep( -1.2, -0.3, h ); }
`;
const ROCK_GLSL = TIDE_GLSL + /* glsl */ `
// Black sand (user 2026-12-26: subtle): grains of two sizes, a few centimetres and a hand across, and
// broad drifts a little lighter or darker; each size fading out where it would be smaller than a
// pixel, so it never sparkles or crawls as you move (one cheap noise a size: no loops).
float sandHash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float sandNoise( vec3 x ) {
  vec3 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( sandHash( i ), sandHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( sandHash( i + vec3( 0, 1, 0 ) ), sandHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( sandHash( i + vec3( 0, 0, 1 ) ), sandHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( sandHash( i + vec3( 0, 1, 1 ) ), sandHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
void rockGround( inout vec3 col, vec3 p, float dist ) {
  float px = length( fwidth( p ) ); // (metres a pixel covers here)
  float fine = ( sandNoise( p * 75.0 ) - 0.5 ) * ( 1.0 - smoothstep( 0.0045, 0.013, px ) ); // (finer: user)
  float mid = ( sandNoise( p * 18.0 + 3.7 ) - 0.5 ) * ( 1.0 - smoothstep( 0.02, 0.06, px ) );
  float drift = sandNoise( p * 0.6 - 5.1 ) - 0.5;
  // (Stronger (user 2026-12-26): the sand dark grey, not the rock's near black, so its grain shows; a few
  // lighter specks in it, as black sand has; the specks fading with the fine grain.)
  col = col * 1.5 + 0.005; // (darker: user)
  float speck = smoothstep( 0.82, 0.95, sandNoise( p * 100.0 + 11.3 ) ) * ( 1.0 - smoothstep( 0.0035, 0.01, px ) );
  col *= 1.0 + 1.1 * fine + 0.7 * mid + 0.5 * drift + 1.6 * speck;
  col = mix( col, col * 0.55, rockWet( p ) ); // (wet: darker)
}
`;
const TERRAIN_MATERIAL_D = makeTerrainMaterial({}, false, false, true);
// (Its ground painted with the carpet's rocks past where they're laid (rockPaint, below): the rock planet's own only.)
const CARPET_C = { value: new THREE.Vector3(1e5, 0, 0) }; // (where the carpet was last laid round: RockCarpet)
{
  const own = TERRAIN_MATERIAL_D.onBeforeCompile;
  TERRAIN_MATERIAL_D.onBeforeCompile = (sh, r) => {
    own(sh, r);
    sh.uniforms.uCarpetC = CARPET_C;
    sh.fragmentShader = sh.fragmentShader
      .replace('void rockGround(', ROCK_PAINT_GLSL() + '\nvoid rockGround(')
      .replace('  col = mix( col, col * 0.55, rockWet( p ) ); // (wet: darker)', '  rockPaint( col, p );\n  col = mix( col, col * 0.55, rockWet( p ) ); // (wet: darker)');
  };
  TERRAIN_MATERIAL_D.customProgramCacheKey = () => 'terrain-rock-painted';
}
// (An island in another world dressed as the rock planet's: wet below that world's own still sea.)
const TERRAIN_MATERIAL_D_ISLE = makeTerrainMaterial({}, false, false, { uTideC: { value: new THREE.Vector3() }, uTideR: { value: PLANET.radius + SEA } });
/**
 * Each opening's island dressed as the world on its far side (user 2026-12-26): its ground's colour and
 * shading, and whether it has fur. (Its plants, grass and shrubs follow suit: flora.js islePlants,
 * grassPlaces.js isleGrass, planetGarden.js isleGardens.)
 */
function isleDress(P) {
  switch (isleLook(P)) {
    case 'A': return { isleMaterial: TERRAIN_MATERIAL, isleColorFn: isleColor, isleFuzz: true };
    case 'B': return { isleMaterial: TERRAIN_MATERIAL_B, isleColorFn: sandIsle(P), isleFuzz: true };
    case 'C': return { isleMaterial: TERRAIN_MATERIAL_C, isleColorFn: planetColorC, isleFuzz: true };
    default: return { isleMaterial: TERRAIN_MATERIAL_D_ISLE, isleColorFn: colorD, isleFuzz: false };
  }
}
/** An island dressed as the new world's (user 2026-12-26: to tell it apart): its sand all over, its green only at the very middle. */
const SAND_ISLE = new Map(); // (one for each island, kept: a new one each time would rebuild its island)
const sandIsle = (P) => SAND_ISLE.get(P) ?? SAND_ISLE.set(P, sandIsleOf(P)).get(P);
const WET_SAND = SAND_B.clone().multiplyScalar(0.55), DEEP_SAND = SAND_B.clone().multiplyScalar(0.22);
const sandIsleOf = (P) => (out, h, slope, d) => {
  // (On a tide world its slope below the middle sea is bared or under thin water at low tide: wet sand
  // darkening down it, not the new world's pale lagoon floor (user 2026-12-26: a jagged pale band round it).)
  if (P.world.tide) out.copy(WET_SAND).lerp(DEEP_SAND, THREE.MathUtils.smoothstep(h, SEA - 1, SEA - 7));
  else planetColorB(out, h, slope, d);
  const land = THREE.MathUtils.smoothstep(h, P.world.tide ? SEA - 0.3 : SEA + 0.15, SEA + 0.7);
  if (land <= 0) return out;
  const mid = isleMiddle(P, d);
  return out.lerp(SAND_B, land * (1 - mid)).lerp(GREEN_B, land * mid);
};
/** A world's islands' grass, a layer for each look they take (isleDress). */
function IsleGrass({ world }) {
  return <>{isleGrassLooks(world).map((k) => <Grass key={k} world={world} isle={k} />)}</>;
}

/** Smooth-shaded terrain for a body: a displaced, vertex-coloured icosphere. */
/** The planet's terrain geometry, for craters to dent. */
export const PLANET_TERRAIN = { geometry: null, baseR: null };
/** Every body's terrain geometry, by body (GroundFuzz.jsx lays the new world's fur on it). */
export const TERRAIN_OF = new Map();

/**
 * The ground cut away under each opening's rock rim (Portal.jsx draws the rim) and stitched to the
 * rim's outer edge (user: one surface, no seam): the triangles reaching in under the rim go, and a
 * strip joins the edge left round the hole to the rim's outermost ring of points, point for point the
 * same as the rim's own, so nothing overlaps there to flicker and nothing is left open.
 */
const RIM_AROUND = 160; // (Portal.jsx AROUND: the rim's points round)
function stitchPortals(geo, portals, heights, radius) {
  const pos = geo.attributes.position, idx = geo.index.array;
  const d = new THREE.Vector3();
  // The rim's outer ring, as directions' angle and the point itself, for each opening.
  const rings = portals.map((P) => {
    const pts = [];
    for (let j = 0; j < RIM_AROUND; j++) {
      const th = (j / RIM_AROUND) * Math.PI * 2, l = P.lip * P.scale(th);
      pts.push({ th, p: P.C.clone().addScaledVector(P.a, Math.cos(th) * l).addScaledVector(P.b, Math.sin(th) * l).addScaledVector(P.u, P.lipAt(l, th)) });
    }
    return pts;
  });
  // (Is a point of the ground in under a rim: nearer the axis than the rim's edge, seen along it?)
  const inside = new Uint8Array(pos.count), owner = new Int16Array(pos.count).fill(-1);
  const angleOf = (P, v) => Math.atan2(v.dot(P.b), v.dot(P.a));
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i).normalize();
    // (Every opening asked, not just the nearest centre: the openings are drawn out long, and two
    // close together left a strip of ground over one's rim (user: a dark stripe across it).)
    portals.forEach((P, k) => {
      const c = d.dot(P.u);
      if (inside[i] || c < P.cos) return;
      const th = angleOf(P, d), l = P.lip * P.scale(th), tan = Math.sqrt(Math.max(0, 1 - c * c)) / c;
      if (tan < l / (P.rp + P.lipAt(l, th))) { inside[i] = 1; owner[i] = k; }
    });
  }
  // (Each point left on a hole's edge belongs to the hole it borders, not just the nearest opening.)
  const edgeOwner = new Int16Array(pos.count).fill(-1);
  const keep = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    if (!inside[a] && !inside[b] && !inside[c]) { keep.push(a, b, c); continue; }
    const k = inside[a] ? owner[a] : inside[b] ? owner[b] : owner[c];
    for (const i of [a, b, c]) if (!inside[i]) edgeOwner[i] = k;
  }
  // The edge left round each hole, in order: the kept triangles' sides with nothing on their other side.
  // (Only the sides with both ends by a hole can be on its edge: just those looked at, not the whole
  // planet's, which took a third of a second for each world.)
  const sides = new Set();
  for (let t = 0; t < keep.length; t += 3) for (let e = 0; e < 3; e++) {
    const p = keep[t + e], r = keep[t + ((e + 1) % 3)];
    if (edgeOwner[p] >= 0 && edgeOwner[r] >= 0) sides.add(p * 4194304 + r);
  }
  const after = portals.map(() => new Map());
  for (const q of sides) {
    const p = Math.floor(q / 4194304), r = q % 4194304;
    if (sides.has(r * 4194304 + p)) continue;
    const k = edgeOwner[p] >= 0 ? edgeOwner[p] : edgeOwner[r];
    if (k < 0) continue;
    // (Walked backwards, so the ground lies on the same side of each step as the zip's triangles need.)
    const m = after[k];
    if (!m.has(r)) m.set(r, []);
    m.get(r).push(p);
  }
  // New points: the rims' rings (added to the ground's own).
  const extra = [], extraH = [];
  let next = pos.count;
  const ringIndex = rings.map((r) => r.map(({ p }) => { extra.push(p.x, p.y, p.z); extraH.push(p.length() - radius); return next++; }));
  const v = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  const point = (i) => (i < pos.count ? A.fromBufferAttribute(pos, i) : A.fromArray(extra, (i - pos.count) * 3)).clone();
  const TAU = Math.PI * 2;
  portals.forEach((P, k) => {
    const m = after[k];
    if (!m.size) return;
    // Walk the loop (the longest, should a stray bit of edge stand apart).
    let loop = [];
    const seen = new Set();
    for (const start of m.keys()) {
      if (seen.has(start)) continue;
      const l = [];
      let i = start;
      while (i !== undefined && !seen.has(i)) { seen.add(i); l.push(i); const nx = m.get(i); i = nx && (nx.find((x) => !seen.has(x)) ?? nx[0]); }
      if (l.length > loop.length) loop = l;
    }
    // Each edge point faces the rim's nearest point (not the one at the same angle round the opening:
    // the edge bends, and matching by angle linked points far apart: long slivers, gaps). Kept going
    // round one way, so no two joins cross.
    const ring = ringIndex[k], n = ring.length, R = rings[k];
    const near = loop.map((i) => { v.fromBufferAttribute(pos, i); let bj = 0, bd = Infinity; for (let j = 0; j < n; j++) { const q = v.distanceToSquared(R[j].p); if (q < bd) { bd = q; bj = j; } } return bj; });
    // (Which way round the loop runs, against the ring: by the majority of steps.)
    let fwd = 0;
    for (let j = 0; j < near.length; j++) { const d = (near[(j + 1) % near.length] - near[j] + n * 1.5) % n - n / 2; fwd += Math.sign(d); }
    const flip = fwd < 0;
    if (flip) { loop.reverse(); near.reverse(); }
    // Start where the loop's match is smallest jump, then unwind the matches so they only climb.
    const e = loop.length, J = new Array(e);
    J[0] = near[0];
    for (let j = 1; j < e; j++) { const d = (near[j] - near[j - 1] + n * 1.5) % n - n / 2; J[j] = Math.max(J[j - 1], J[j - 1] + d); }
    const end = J[0] + n; // (back round to the start)
    for (let j = 0; j < e; j++) J[j] = Math.min(J[j], end);
    // (Facing the same way as the ground they join: the loop runs against the ground's own
    // triangles' sides, so these, written in its order, turn the same way. Not judged by facing up:
    // where the shore is steep, a join is a wall and faces sideways (user: missing triangles).)
    const zip = [];
    const tri3 = (tri) => { if (flip) [tri[1], tri[2]] = [tri[2], tri[1]]; zip.push(tri); };
    for (let j = 0; j < e; j++) {
      const j0 = J[j], j1 = j + 1 < e ? J[j + 1] : end;
      for (let q = j0; q < j1; q++) tri3([loop[j], ring[(q + 1) % n], ring[q % n]]); // (a fan to the rim)
      tri3([loop[j], loop[(j + 1) % e], ring[j1 % n]]);
    }
    for (const t of zip) keep.push(...t);
  });
  const all = new Float32Array(pos.count * 3 + extra.length);
  all.set(pos.array); all.set(extra, pos.count * 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(all, 3));
  g.setIndex(keep);
  const h = new Float32Array(heights.length + extraH.length);
  h.set(heights); h.set(extraH, heights.length);
  return [g, h];
}

/** The unit sphere each world's ground is shaped from, made once for each detail and copied (it took
 * half a second each time: a stall going into another world). */
const SPHERES = new Map();
function unitSphere(detail) {
  if (!SPHERES.has(detail)) {
    const geo = new THREE.IcosahedronGeometry(1, detail);
    geo.deleteAttribute('normal');
    geo.deleteAttribute('uv');
    SPHERES.set(detail, mergeVertices(geo)); // shared vertices → smooth normals
  }
  return SPHERES.get(detail).clone();
}
function Terrain({ body, detail, colorFn, material = TERRAIN_MATERIAL, flat = false, portals = null }) {
  const geometry = useMemo(() => {
    let geo = unitSphere(detail);
    let pos = geo.attributes.position;
    let heights = new Float32Array(pos.count);
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).normalize();
      const h = (body.shapeHeight || body.height)(v);
      heights[i] = h;
      v.multiplyScalar(body.radius + h);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    if (portals?.length && !flat) { [geo, heights] = stitchPortals(geo, portals, heights, body.radius); pos = geo.attributes.position; }
    if (flat) {
      // Faceted: each triangle keeps its own normal (and its own copy of each corner).
      const index = geo.index.array;
      geo = geo.toNonIndexed();
      pos = geo.attributes.position;
      heights = Float32Array.from(index, (k) => heights[k]);
    }
    geo.computeVertexNormals();
    const normals = geo.attributes.normal;
    const colors = new Float32Array(pos.count * 3);
    const n = new THREE.Vector3();
    const col = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).normalize();
      n.fromBufferAttribute(normals, i);
      const slope = 1 - Math.max(0, n.dot(v));
      colorFn(col, heights[i], slope, v).toArray(colors, i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeBoundingSphere();
    if (!flat) TERRAIN_OF.set(body, geo);
    if (body === PLANET && !flat) {
      // Craters (Craters.jsx) push this mesh down locally: keep the untouched radii to restore from.
      PLANET_TERRAIN.geometry = geo;
      PLANET_TERRAIN.baseR = Float32Array.from(heights, (h) => body.radius + h);
    }
    return geo;
  }, [body, detail, colorFn, flat]);

  return (
    <mesh geometry={geometry} material={material} />
  );
}

/**
 * Water: dark slate-green over black sand in the shallows, deepening quickly to near-black blue offshore
 * (the depth comes from the terrain height under each point); drifting ripples that catch the sun;
 * the sky reflected at grazing angles; and foam lapping along the shoreline.
 */
/** The new world's ground height, for its sea's depth (as canopy.js cnpHeight is this world's). */
const HEIGHT_B_GLSL = `${ISLE_SHORE_GLSL}
float cnpHeightB( vec3 d ) {
  float h = ${PLANET_BASE_HEIGHT.toFixed(6)};
${PLANET_B_WAVES.map((w) => `  h += ${w.a.toFixed(6)} * sin( d.x * ${w.kx.toFixed(6)} + d.y * ${w.ky.toFixed(6)} + d.z * ${w.kz.toFixed(6)} + ${w.p.toFixed(6)} );`).join('\n')}
  h -= ${OCEAN_DROP.toFixed(3)} * smoothstep( ${OCEAN_EASE[0].toFixed(3)}, ${OCEAN_EASE[1].toFixed(3)}, dot( d, vec3( ${OCEAN_B.toArray().map((x) => x.toFixed(6)).join(', ')} ) ) ); // (world.js oceanB)
${ISLES_B.map((I) => `  { float m = acos( min( 1.0, dot( d, vec3( ${I.d.toArray().map((x) => x.toFixed(6)).join(', ')} ) ) ) ) * ${(PLANET.radius / I.r).toFixed(4)}; if ( m < 3.0 ) h += ${I.a.toFixed(4)} * exp( -m * m ); }`).join('\n')}
  h = shoreShapeIsleB( h, d );
  { float cap = -1e9; float w = 0.0; // (world.js isleCapB)
${ISLES_B.filter((I) => I.top !== undefined).map((I) => `    { float m = acos( min( 1.0, dot( d, vec3( ${I.d.toArray().map((x) => x.toFixed(6)).join(', ')} ) ) ) ) * ${(PLANET.radius / I.r).toFixed(4)}; if ( m < 2.6 ) {${I.wob ? ` float th = atan( dot( d, vec3( ${I.t2.toArray().map((x) => x.toFixed(6)).join(', ')} ) ), dot( d, vec3( ${I.t1.toArray().map((x) => x.toFixed(6)).join(', ')} ) ) ); m /= 1.0${I.wob.map(([n, a, p]) => ` + ${a.toFixed(3)} * sin( ${n.toFixed(1)} * th + ${p.toFixed(3)} )`).join('')};` : ''} cap = max( cap, ${I.top.toFixed(3)} - ${ISLE_DOME.toFixed(3)} * m * m ); w = max( w, 1.0 - smoothstep( 2.0, 2.6, m ) ); } }`).join('\n')}
    h = mix( h, min( h, cap ), w ); }
  { // (world.js isletB)
    float m = acos( min( 1.0, dot( d, vec3( ${ISLET_B.d.toArray().map((x) => x.toFixed(6)).join(', ')} ) ) ) ) * ${PLANET.radius.toFixed(3)};
    if ( m < ${ISLET_B.fade.toFixed(3)} ) {
      float th = atan( dot( d, vec3( ${ISLET_B.t2.toArray().map((x) => x.toFixed(6)).join(', ')} ) ), dot( d, vec3( ${ISLET_B.t1.toArray().map((x) => x.toFixed(6)).join(', ')} ) ) );
      float q = m / ( ${ISLET_B.r.toFixed(3)} * ( 1.0${ISLET_B.wob.map(([n, a, ph]) => ` + ${a.toFixed(3)} * sin( ${n.toFixed(1)} * th + ${ph.toFixed(3)} )`).join('')} ) );
      float dome = ${ISLET_B.top.toFixed(3)} * ( 1.0 - q * q );
      h = mix( h, max( dome, min( h, ${ISLET_B.under.toFixed(3)} ) ), 1.0 - smoothstep( ${ISLET_B.reach.toFixed(3)}, ${ISLET_B.fade.toFixed(3)}, m ) );
    }
  }
  return h;
}
`;
/**
 * The islands in the openings, for the sea's depth there (and so its surf lapping their shores, user):
 * for each opening, all round, how far out from its axis its island's shore lies, and how far the
 * water there is a metre deep (ISLE_TEX_N angles, a row per opening; read between, smoothly).
 */
const ISLE_TEX_N = 128;
function isleShoreTexture(w) {
  const n = ISLE_TEX_N, rows = Math.max(1, w.portals.length), data = new Uint16Array(n * rows * 4);
  const d = new THREE.Vector3(), R = PLANET.radius, half = THREE.DataUtils.toHalfFloat;
  w.portals.forEach((P, k) => {
    for (let j = 0; j < n; j++) {
      const th = (j / n) * Math.PI * 2, ca = Math.cos(th), sa = Math.sin(th);
      const h = (rho) => w.height(d.copy(P.u).multiplyScalar(R).addScaledVector(P.a, ca * rho).addScaledVector(P.b, sa * rho).normalize());
      if (P.bare) { const o = (k * n + j) * 4; data[o] = half(-100); data[o + 1] = half(-99); data[o + 3] = half(1); continue; } // (no island: no shallows)
      let r0 = h(0) > SEA ? -1 : 0, r1 = -1;
      for (let rho = 0; rho < P.waist * 1.2 && r1 < 0; rho += 0.1) {
        const z = h(rho);
        if (r0 < 0 && z < SEA) r0 = rho;
        if (r0 >= 0 && z < SEA - 1) r1 = rho;
      }
      if (r0 < 0) r0 = 0;
      if (r1 < 0) r1 = r0 + 0.1; // (no shallows that way)
      // (And the opening's channel round the island, from where the ground falls into it to where it
      // comes up again: deep water, whatever the ground map makes of so narrow a ring (isleHole).)
      let c0 = -1, c1 = -1;
      for (let rho = 0; rho < P.lip * 1.3 && c1 < 0; rho += 0.1) {
        const z = h(rho);
        if (c0 < 0 && z < SEA - 12) c0 = rho;
        if (c0 >= 0 && z >= SEA - 12) c1 = rho;
      }
      if (c0 < 0) c0 = c1 = 0;
      else if (c1 < 0) c1 = P.lip * 1.3;
      const o = (k * n + j) * 4;
      data[o] = half(r0); data[o + 1] = half(Math.max(r1, r0 + 0.1)); data[o + 2] = half(c0); data[o + 3] = half(c1);
    }
  });
  const t = new THREE.DataTexture(data, n, rows, THREE.RGBAFormat, THREE.HalfFloatType);
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
function isleGlsl(w) {
  const ps = w.portals, n = ps.length, v = (x) => `vec3( ${x.x.toFixed(6)}, ${x.y.toFixed(6)}, ${x.z.toFixed(6)} )`;
  if (!n) return 'float isleDepth( vec3 up ) { return 1e3; }\nfloat isleHole( vec3 up ) { return 0.0; }';
  return /* glsl */ `
const vec3 ISLE_U[${n}] = vec3[]( ${ps.map((P) => v(P.u)).join(', ')} );
const vec3 ISLE_A[${n}] = vec3[]( ${ps.map((P) => v(P.a)).join(', ')} );
const vec3 ISLE_B[${n}] = vec3[]( ${ps.map((P) => v(P.b)).join(', ')} );
// The water's depth by the islands (isleShoreTexture): 0 at the shore, a metre where the texture says, on down.
float isleDepth( vec3 up ) {
  float best = 1e3;
  for ( int k = 0; k < ${n}; k++ ) {
    float c = dot( up, ISLE_U[k] );
    if ( c < 0.9 ) continue;
    vec2 q = vec2( dot( up, ISLE_A[k] ), dot( up, ISLE_B[k] ) ) / c * ${PLANET.radius.toFixed(1)};
    float rho = length( q );
    vec2 sh = texture2D( uIsle, vec2( atan( q.y, q.x ) / 6.28318, ( float( k ) + 0.5 ) / ${n}.0 ) ).rg;
    best = min( best, max( 0.0, rho - sh.x ) / max( sh.y - sh.x, 0.1 ) );
  }
  return best;
}
// 1 over an opening's channel round its island (isleShoreTexture b, a), else 0.
float isleHole( vec3 up ) {
  float deep = 0.0;
  for ( int k = 0; k < ${n}; k++ ) {
    float c = dot( up, ISLE_U[k] );
    if ( c < 0.9 ) continue;
    vec2 q = vec2( dot( up, ISLE_A[k] ), dot( up, ISLE_B[k] ) ) / c * ${PLANET.radius.toFixed(1)};
    float rho = length( q );
    vec2 ch = texture2D( uIsle, vec2( atan( q.y, q.x ) / 6.28318, ( float( k ) + 0.5 ) / ${n}.0 ) ).ba;
    deep = max( deep, smoothstep( ch.x - 0.5, ch.x + 0.3, rho ) * ( 1.0 - smoothstep( ch.y - 0.3, ch.y + 0.5, rho ) ) );
  }
  return deep;
}`;
}

/*
 * The marsh world's water depth (world.js WORLD_C), by latitude and longitude (as uDeepen is read),
 * DEPTH_C_SCALE m to 1: its water's shader reads it rather than working the ground out itself.
 */
const DEPTH_C_SCALE = 10, DEPTH_C_W = 512, DEPTH_C_H = 256;
let depthC = null; // (worked out once: the marsh is put up again after it's taken down)
const depthTextureC = () => (depthC ??= makeDepthTextureC());
function makeDepthTextureC() {
  const data = new Uint8Array(DEPTH_C_W * DEPTH_C_H), d = new THREE.Vector3();
  for (let j = 0; j < DEPTH_C_H; j++) {
    const lat = ((j + 0.5) / DEPTH_C_H - 0.5) * Math.PI, cl = Math.cos(lat), sl = Math.sin(lat);
    for (let i = 0; i < DEPTH_C_W; i++) {
      const lon = ((i + 0.5) / DEPTH_C_W) * Math.PI * 2;
      d.set(cl * Math.cos(lon), sl, cl * Math.sin(lon));
      data[j * DEPTH_C_W + i] = Math.round(THREE.MathUtils.clamp((SEA - WORLD_C.height(d)) / DEPTH_C_SCALE, 0, 1) * 255);
    }
  }
  const t = new THREE.DataTexture(data, DEPTH_C_W, DEPTH_C_H, THREE.RedFormat, THREE.UnsignedByteType);
  t.wrapS = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
/** b: the new world's sea (its own depths, no giant's pond, turquoise over pale sand: user). c: the
 * marsh world's (tea-brown, clear over its pale bottom; no surf along its shores, which are grass). */
function makeWaterMaterial(b = false, c = false, d = false) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.06, metalness: 0, transparent: true, side: THREE.DoubleSide, depthWrite: false });
  mat.customProgramCacheKey = () => (d ? 'water-d' : c ? 'water-c' : b ? 'water-b' : 'water');
  const W = d ? WORLD_D : c ? WORLD_C : b ? WORLD_B : WORLD_A;
  mat.userData.uniforms = { uTime: { value: 0 }, uSky: { value: new THREE.Color('#9cc3e0') }, uWake: { value: wakePlanet }, uCrocBody: { value: crocBody }, uCrocTrail: { value: crocTrailPts }, uDeepen: { value: d ? groundTextureD() : c ? depthTextureC() : DEEPEN_TEXTURE() }, uIsle: { value: isleShoreTexture(W) }, uTideC: TIDE_UNIFORMS.uTideC };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, mat.userData.uniforms);
    shader.fragmentShader = /* glsl */ `uniform float uTime;
uniform vec3 uSky;
uniform vec3 uTideC; // the rock planet's off-centre water ball: its middle (the others' is the planet's)
uniform sampler2D uDeepen; // the giant's pond, deepened (world.js): by latitude and longitude
uniform sampler2D uIsle; // the islands' shores (isleShoreTexture)
${isleGlsl(W)}
${WAKE_GLSL}
${CROC_WAKE_GLSL}
` + shader.fragmentShader.replace('#include <lights_pars_begin>', `#include <lights_pars_begin>
${b ? HEIGHT_B_GLSL : ''}
// The ripples: three sizes of smooth noise, drawn out into crests lying across the wind, and running
// with it: round the planet about the same axis as the clouds (PuffClouds.jsx WIND_AXIS). Each size
// lies a little askew of the others and runs at its own pace, so no pattern repeats or lines up.
const mat3 W_TURN = mat3( 0.0, 0.8, 0.6, -0.8, 0.36, -0.48, -0.6, -0.48, 0.64 );
vec3 wCrest( vec3 p, vec3 axis, float metres ) {
  float a = metres / ${PLANET.radius.toFixed(1)}, c = cos( a ), s = sin( a );
  float along = dot( axis, p );
  p = p * c - cross( axis, p ) * s + axis * along * ( 1.0 - c );
  return W_TURN * ( p - axis * along * 0.62 );
}
float wRipple( vec3 p ) {
  return cnpNoise( wCrest( p, vec3( 0.2822, 0.9407, 0.1881 ), uTime * 0.55 ) * 0.95 + uTime * 0.05 ) * 0.5
       + cnpNoise( wCrest( p, vec3( 0.5147, 0.8578, 0.0 ), uTime * 0.4 ) * 2.3 - uTime * 0.12 ) * 0.34
       + cnpNoise( wCrest( p, vec3( 0.0, 0.9285, 0.3714 ), uTime * 0.3 ) * 4.9 + uTime * 0.3 ) * 0.16;
}
`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 wUp = normalize( vPlanetWorld${d ? ' - uTideC' : ''} ); // (its own ball's up: from the planet's middle it saw a false edge: user)
        // (Sea level is 0. The giant's pond is deeper than the waves make it: world.js pondDeepening.)
        vec3 wDir = ${d ? 'normalize( vPlanetWorld )' : 'wUp'}; // (the ground's maps go by the planet's middle)
        vec2 wLL = vec2( fract( atan( wDir.z, wDir.x ) / 6.28318 + 1.0 ), asin( clamp( wDir.y, -1.0, 1.0 ) ) / 3.14159 + 0.5 );
        float wDepth = ${d ? `max( 0.0, length( vPlanetWorld ) - ${PLANET.radius.toFixed(1)} - ( texture2D( uDeepen, wLL ).r * ${(2 * GROUND_D_SCALE).toFixed(1)} - ${GROUND_D_SCALE.toFixed(1)} ) )` : c ? `texture2D( uDeepen, wLL ).r * ${DEPTH_C_SCALE.toFixed(1)}` : b ? 'max( 0.0, -cnpHeightB( wUp ) )' : `max( 0.0, -cnpHeight( wUp ) + texture2D( uDeepen, wLL ).r * ${DEEPEN_SCALE.toFixed(3)} )`};
        ${d ? 'wDepth = max( wDepth, 14.0 * isleHole( wDir ) ); // (the openings\' channels: deep, too narrow for its ground map (user 2026-12-26: the window showed through as a jagged band at low tide))\n        // (the rock planet: its ground map has the islands, and the tide moves: the islands\' shore map, made for a still sea, would foam their tops over: user)' : 'wDepth = min( wDepth, isleDepth( wUp ) ); // (shallow by the islands, as by any shore)'}
        float wCosV = dot( wUp, normalize( cameraPosition - vPlanetWorld ) ); // 1 looking straight down, 0 grazing
        {
          // Open ocean, not a lagoon: dark slate-green over the black sand, falling away fast to
          // near-black blue (deep water swallows the light; only a little blue comes back).
          vec3 shallow = ${c ? 'vec3( 0.16, 0.13, 0.06 )' : b ? 'vec3( 0.08, 0.42, 0.42 )' : 'vec3( 0.05, 0.13, 0.13 )'};
          vec3 mid = ${c ? 'vec3( 0.06, 0.05, 0.02 )' : b ? 'vec3( 0.02, 0.17, 0.26 )' : 'vec3( 0.015, 0.055, 0.075 )'};
          vec3 deep = ${c ? 'vec3( 0.012, 0.014, 0.008 )' : b ? 'vec3( 0.004, 0.04, 0.1 )' : 'vec3( 0.003, 0.014, 0.03 )'};
          diffuseColor.rgb = mix( mix( shallow, mid, smoothstep( 0.0, 1.8, wDepth ) ), deep, smoothstep( 1.8, 7.0, wDepth ) );
          // Refraction: a slanting view bends down into the water and travels farther through it
          // (Snell, water 1.33), so it reaches murk sooner; at grazing angles the water is opaque
          // (and mirrors the sky below) instead of showing the sky beyond the planet's edge.
          float wCosT = sqrt( max( 0.0, 1.0 - ( 1.0 - wCosV * wCosV ) / 1.77 ) );
          float wPath = wDepth / max( wCosT, 0.05 );
          diffuseColor.rgb = mix( diffuseColor.rgb, deep, smoothstep( 2.0, 9.0, wPath ) * 0.6 );
          diffuseColor.a = mix( 0.22, 0.95, smoothstep( 0.0, 3.5, wPath ) );
          if ( wCosV > 0.0 ) diffuseColor.a = max( diffuseColor.a, 1.0 - smoothstep( 0.06, 0.32, wCosV ) );
          // Foam: lines of surf lapping at the shore, broken up and drifting.
          // (And round the swimming bird and its wake, as if it were a bit of shore: wake.js.)
          float fDepth = min( min( ${c ? '1e3' : 'wDepth'}, wakeDepth( vPlanetWorld, false, 0.5 ) ), crocWakeDepth( vPlanetWorld, 0.5 ) );
          ${d ? `// The rock planet's surf (user: more dramatic): a wide band of it, big lines of breakers rolling in
          // fast, broken up, a broad white wash where it runs up the rock, and flecks of spray past it.
          float surf = sin( fDepth * 7.0 - uTime * 2.6 + cnpNoise( vPlanetWorld * 0.5 ) * 7.0 ) * 0.5 + 0.5;
          float broken = cnpNoise( vPlanetWorld * 1.6 + vec3( 0.0, uTime * 0.35, 0.0 ) );
          float foam = ( 1.0 - smoothstep( 0.05, 1.6, fDepth ) ) * smoothstep( 0.32, 0.7, surf * broken * 1.9 );
          foam = max( foam, 1.0 - smoothstep( 0.0, 0.35 + 0.2 * broken, fDepth ) ); // (the wash, a wide white line on the rock)
          foam = max( foam, ( 1.0 - smoothstep( 0.3, 1.0, fDepth ) ) * step( 0.78, cnpNoise( vPlanetWorld * 6.0 - uTime * 0.6 ) ) ); // (spray)` : `float surf = sin( fDepth * 22.0 - uTime * 1.6 + cnpNoise( vPlanetWorld * 0.8 ) * 6.0 ) * 0.5 + 0.5;
          float foam = ( 1.0 - smoothstep( 0.02, 0.8, fDepth ) ) * smoothstep( 0.45, 0.8, surf * cnpNoise( vPlanetWorld * 2.5 + uTime * 0.2 ) * 1.8 );
          foam = max( foam, 1.0 - smoothstep( 0.0, 0.14, fDepth ) ); // a solid white line where it meets the sand`}
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.93, 0.96, 0.96 ), foam * 0.85 );
          diffuseColor.a = max( diffuseColor.a, foam * 0.95 );
        }
        float gFarW = 0.0;
        ${c ? `{ ${marshFarGLSL('vPlanetWorld', 'cnpNoise', '-wDepth')}
          diffuseColor.a = mix( diffuseColor.a, 1.0, gFar ); gFarW = gFar; }` : ''}`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n        roughnessFactor = mix( roughnessFactor, 1.0, gFarW ); // (matte where it\'s painted grass)')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          // Ripples: tilt the surface normal by the slope of the ripple field.
          vec3 t1 = normalize( cross( wUp, abs( wUp.y ) < 0.9 ? vec3( 0, 1, 0 ) : vec3( 1, 0, 0 ) ) );
          vec3 t2 = cross( wUp, t1 );
          float e = 0.08;
          // (Nudged a little by broad, slow lumps, so the crests aren't ruler straight; and by the same
          // lumps rougher here and calmer there, like gusts on the water.)
          float w1 = cnpNoise( vPlanetWorld * 0.13 + 7.0 + uTime * 0.02 ), w2 = cnpNoise( vPlanetWorld.zxy * 0.19 + 31.0 - uTime * 0.015 );
          vec3 wp = vPlanetWorld + vec3( w1 - 0.5, w2 - 0.5, w1 - w2 ) * 1.2;
          float h0 = wRipple( wp );
          float gx = ( wRipple( wp + t1 * e ) - h0 ) / e;
          float gy = ( wRipple( wp + t2 * e ) - h0 ) / e;
          gx *= 0.5 + w1; gy *= 0.5 + w1;
          // Calmer with distance: far off, the ripples are smaller than a pixel and their pattern
          // would show as a regular weave.
          float wFar = 1.0 - 0.85 * smoothstep( 30.0, 140.0, length( vViewPosition ) );
          vec3 nW = normalize( wUp - ( t1 * gx + t2 * gy ) * 0.17 * wFar * ( 1.0 - gFarW ) ); // (no ripples where it's painted grass)
          normal = normalize( ( viewMatrix * vec4( nW, 0.0 ) ).xyz ) * faceDirection;
        }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          // The sky mirrored at grazing angles (Fresnel), from above only.
          float fres = pow( 1.0 - clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 ), 5.0 );
          float above = step( 0.0, faceDirection );
          // Also from the surface's own slope (not just the ripples), so grazing views always mirror.
          float graze = pow( 1.0 - clamp( wCosV, 0.0, 1.0 ), 5.0 );
          fres = max( fres, graze );
          // The horizon: waves seen edge on mirror the darker sky higher up, so the sea darkens toward its
          // edge and stands out against the sky, and it ends in a thin line (wEdge: pixels from the edge).
          float wRim = wCosV * wCosV, wEdge = wRim / max( fwidth( wRim ), 1e-6 );
          float rim = 1.0 - smoothstep( 0.0, 0.07, wRim );
          vec3 mirrored = uSky * mix( vec3( 1.0 ), vec3( 0.34, 0.5, 0.66 ), rim );
          mirrored *= mix( 0.45, 1.0, smoothstep( 1.0, 3.0, wEdge ) );
          outgoingLight = mix( outgoingLight, mirrored, clamp( 0.04 + 0.96 * fres, 0.0, 1.0 ) * 0.75 * above * ( 1.0 - gFarW ) );
          diffuseColor.a = mix( diffuseColor.a, 1.0, fres * above );
          ${c ? "diffuseColor.a *= smoothstep( 0.02, 0.35, wDepth ); // (the marsh's: thinning to nothing at the shore, no bright edge there: user)" : ""}
        }
        #include <opaque_fragment>`,
      );
  };
  return mat;
}
const WATER_MATERIAL = makeWaterMaterial();
const WATER_MATERIAL_B = makeWaterMaterial(true);
/** The rock planet's ground height by latitude and longitude (±GROUND_D_SCALE m), for its tide's depth (the water's own height less this). */
const GROUND_D_SCALE = 20, GROUND_D_W = 512, GROUND_D_H = 256;
let groundD = null;
const groundTextureD = () => (groundD ??= makeGroundTextureD());
function makeGroundTextureD() {
  const data = new Uint16Array(GROUND_D_W * GROUND_D_H), d = new THREE.Vector3(), half = THREE.DataUtils.toHalfFloat;
  for (let j = 0; j < GROUND_D_H; j++) {
    const lat = ((j + 0.5) / GROUND_D_H - 0.5) * Math.PI, cl = Math.cos(lat), sl = Math.sin(lat);
    for (let i = 0; i < GROUND_D_W; i++) {
      const lon = ((i + 0.5) / GROUND_D_W) * Math.PI * 2;
      d.set(cl * Math.cos(lon), sl, cl * Math.sin(lon));
      data[j * GROUND_D_W + i] = half(THREE.MathUtils.clamp((WORLD_D.height(d) + GROUND_D_SCALE) / (2 * GROUND_D_SCALE), 0, 1));
    }
  }
  const t = new THREE.DataTexture(data, GROUND_D_W, GROUND_D_H, THREE.RedFormat, THREE.HalfFloatType);
  t.wrapS = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

function Water({ material = WATER_MATERIAL }) {
  const { scene } = useThree();
  useFrame((_, dt) => {
    const u = material.userData.uniforms;
    u.uTime.value += dt;
    if (scene.fog) u.uSky.value = scene.fog.color; // (the fog's own colour, as it is when drawn: the view through an opening sets it to the far side's, Portal.jsx)
  });
  return (
    <mesh material={material}>
      <sphereGeometry args={[PLANET.radius + SEA, 256, 160]} />
    </mesh>
  );
}

// The atmosphere's glow seen from space. Worked out from each view ray (how close it passes to
// the planet's center), not from the shell's surface normals: it fades to nothing at the shell's
// outline, so the shell's edge-on triangles there can't shimmer as the camera moves. Drawn on the
// shell's far side and depth-tested, so the land, hills and trees stand in front of it and the glow
// follows the planet's real, uneven outline (on the near side it drew a perfect circle over the hills).
// On the rock planet both glows hug its off-centre water ball, not a ball round the planet's
// middle: there they gave the sea a second, lower horizon (user). (The shells stay put: they are
// big enough to hold the moved glow.)
function aroundSea(u, thick, outer) {
  const tide = (WORLDS.drawing ?? WORLDS.cam).tide;
  if (tide) u.uC.value.copy(TIDE_UNIFORMS.uTideC.value); else u.uC.value.set(0, 0, 0);
  u.uPlanetR.value = tide ? TIDE_UNIFORMS.uTideR.value : PLANET.radius;
  u[outer].value = u.uPlanetR.value + thick - (tide ? TIDE_SHIFT : 0);
}
const TEST_FLAGS = new URLSearchParams(location.search); // ?noatmo, ?noedge: hide a glow (for tests)
function Atmosphere() {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uPlanetR: { value: PLANET.radius },
          uAtmoR: { value: PLANET.radius + ATMOSPHERE_THICKNESS },
          uTint: { value: new THREE.Vector3(0.45, 0.72, 1.0) },
          uC: { value: new THREE.Vector3() },
        },
        vertexShader: `
          varying vec3 vWorld;
          void main() {
            vec4 w = modelMatrix * vec4(position, 1.0);
            vWorld = w.xyz;
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: `
          uniform float uPlanetR; uniform float uAtmoR; uniform vec3 uTint; uniform vec3 uC;
          varying vec3 vWorld;
          void main() {
            vec3 dir = normalize(vWorld - cameraPosition);
            vec3 o = cameraPosition - uC;                               // from the middle of the ball it hugs
            float b = dot(-o, dir);                                     // along the ray to closest approach
            float d = sqrt(max(dot(o, o) - b * b, 0.0));                // miss distance from the center
            float glow = d > uPlanetR
              ? pow(clamp(1.0 - (d - uPlanetR) / (uAtmoR - uPlanetR), 0.0, 1.0), 3.0) // halo: 0 at the outline
              : pow(d / uPlanetR, 6.0);                                    // a thin rim over the planet's edge
            glow *= 0.8 * smoothstep(uAtmoR, uAtmoR + 40.0, length(o)); // fades in as you leave the air
            gl_FragColor = vec4(pow(uTint * glow, vec3(2.2)), glow); // display → linear colour
          }`,
      }),
    [],
  );
  // (The new world's air: reddish amber round the planet: user.)
  // (As it's drawn: the view through an opening shows the far side's, Portal.jsx.)
  const tint = () => { material.uniforms.uTint.value.set(...((WORLDS.drawing ?? WORLDS.cam) === WORLD_B ? [1.0, 0.5, 0.26] : [0.45, 0.72, 1.0])); aroundSea(material.uniforms, ATMOSPHERE_THICKNESS, 'uAtmoR'); };
  // (Before the clouds too, which cover it.)
  return (
    <mesh material={material} renderOrder={0.5} onBeforeRender={tint}>
      <sphereGeometry args={[PLANET.radius + ATMOSPHERE_THICKNESS, 96, 64]} />
    </mesh>
  );
}

// A glowing edge on the planet, so its horizon and outline stand out against a dark sky: a thin
// layer of glowing air hugging the ground. Each view ray adds up how much of the layer it passes
// through, so a ray that grazes the edge (a long path through it) glows far more than one looking
// up or straight down. Drawn on the inside of a shell around the layer and depth-tested, so the
// ground, hills, trees and the bird stand in front of it as silhouettes. Brighter at night.
const EDGE_HEIGHT = 4; // m: the glowing layer's thickness (density falls by e every 4 m up)
const EDGE_SHELL = 45; // m above the surface: where the layer is too thin to matter
function HorizonGlow() {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uPlanetR: { value: PLANET.radius },
          uShellR: { value: PLANET.radius + EDGE_SHELL },
          uH: { value: EDGE_HEIGHT },
          uNight: { value: 0 },
          uTint: { value: new THREE.Vector3(0.2, 0.55, 1.0) },
          uC: { value: new THREE.Vector3() },
        },
        vertexShader: `
          varying vec3 vWorld;
          void main() {
            vec4 w = modelMatrix * vec4(position, 1.0);
            vWorld = w.xyz;
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: `
          uniform float uPlanetR, uShellR, uH, uNight; uniform vec3 uTint, uC;
          varying vec3 vWorld;
          void main() {
            vec3 o = cameraPosition - uC; // from the middle of the ball it hugs
            vec3 dir = normalize(vWorld - o);
            float b = dot(o, dir), c = dot(o, o) - uShellR * uShellR;
            float disc = b * b - c;
            if (disc <= 0.0) discard;
            float t0 = max(0.0, -b - sqrt(disc)), t1 = -b + sqrt(disc); // the ray's stretch in the shell
            float cp = dot(o, o) - uPlanetR * uPlanetR, dp = b * b - cp;
            if (dp > 0.0 && -b - sqrt(dp) > 0.0) t1 = min(t1, -b - sqrt(dp)); // stops at the ground
            if (t1 <= t0) discard;
            float step = (t1 - t0) / 32.0, sum = 0.0;
            for (int i = 0; i < 32; i++) {
              float h = length(o + dir * (t0 + (float(i) + 0.5) * step)) - uPlanetR;
              sum += exp(-max(h, 0.0) / uH);
            }
            float glow = 1.0 - exp(-0.02 * sum * step); // ~0.6 along the horizon, ~0.08 straight up
            glow *= glow;                                // keep it to a band low over the horizon
            glow *= mix(0.4, 3.0, uNight);               // strong at night, where it is needed
            gl_FragColor = vec4(uTint * glow, 1.0); // linear colour
          }`,
      }),
    [],
  );
  // (As it's drawn: the view through an opening shows the far side's, at its time of day, Portal.jsx.)
  const tint = () => {
    material.uniforms.uNight.value = GLOW.night;
    aroundSea(material.uniforms, EDGE_SHELL, 'uShellR');
    material.uniforms.uTint.value.set(...((WORLDS.drawing ?? WORLDS.cam) === WORLD_B ? [1.0, 0.28, 0.08] : [0.2, 0.55, 1.0])); // (the new world's: reddish amber: user)
  };
  // Drawn after the sea (0) but before the clouds (1), so the clouds cover it: it is the air near
  // the ground, below them (drawn after them, its blue washed the clouds out near the horizon).
  return (
    <mesh material={material} renderOrder={0.5} onBeforeRender={tint}>
      <sphereGeometry args={[PLANET.radius + EDGE_SHELL, 96, 64]} />
    </mesh>
  );
}

/** A moon's ground: its island (see island.js), its planted top toward the planet. Seen from far off
 * (MOON_FAR m past its edge), a simpler shape of it, a tenth of its triangles (user 2026-12-26: lighter
 * moons; ~136k triangles each, six of them in the sky at once), made in a quiet moment after it's in. */
const MOON_FAR = 60;
function IslandGround({ moon }) {
  const geometry = useMemo(() => {
    const g = moon.island.islandGeometry().applyMatrix4(moon.toMoon);
    g.computeBoundingSphere();
    return g;
  }, [moon]);
  const mesh = useRef(), farGeo = useRef(null);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => simplifierReady.then(() => {
      const idle = window.requestIdleCallback ?? ((f) => setTimeout(f, 0));
      idle(() => { if (live) farGeo.current = farGeometry(geometry, 0.1, 0.004); });
    }, () => {}), 2000 + Math.random() * 3000);
    return () => { live = false; clearTimeout(t); };
  }, [geometry]);
  useFrame(({ camera }) => {
    const m = mesh.current;
    if (!m || !farGeo.current) return;
    const want = camera.position.distanceTo(moon.center) - moon.reach > MOON_FAR ? farGeo.current : geometry;
    if (m.geometry !== want) m.geometry = want;
  });
  return (
    <>
      <mesh ref={mesh} geometry={geometry} material={MOON_MATERIAL} />
      <IslandFuzz geometry={geometry} />
    </>
  );
}

/** A moon (a floating island) and everything on it, carried along its orbit every frame. */
function Moon({ moon }) {
  const ref = useRef();
  useFrame(() => {
    ref.current.position.copy(moon.center);
    ref.current.quaternion.copy(moon.quat);
    ref.current.scale.setScalar(moon.scale);
    if (moon === MOON && window.__moonGroup !== ref.current && new URLSearchParams(location.search).has('debug')) window.__moonGroup = ref.current; // (for tests)
    if (TEST_FLAGS.has('debug')) (window.__moons ??= new Set()).add(ref.current); // (tests: all of them, to hide)
  });
  return (
    <group ref={ref}>
      <IslandGround moon={moon} />
      {moon.recolor ? <Recolor><IslandPlants moon={moon} /></Recolor> : <IslandPlants moon={moon} />}
    </group>
  );
}

/** Rock debris floating with a moon (its own frame: items' p in metres), each rock slowly turning. */
function Debris({ moon, items }) {
  const group = useRef(), mesh = useRef();
  const shapes = useMemo(() => [1, 2, 3, 4, 5, 6].map((k) => islandRockShape(k)), []);
  const material = useMemo(() => recolorMaterial(ISLAND_ROCK, 'rock'), []);
  const byShape = useMemo(() => shapes.map((_, k) => items.filter((it) => it.shape === k)), [items, shapes]);
  const m4 = useMemo(() => new THREE.Matrix4(), []), q = useMemo(() => new THREE.Quaternion(), []), e = useMemo(() => new THREE.Euler(), []);
  const refs = useRef([]);
  useFrame(({ clock }) => {
    const g = group.current;
    if (!g) return;
    g.position.copy(moon.center);
    g.quaternion.copy(moon.quat);
    const t = clock.elapsedTime * 0.05;
    byShape.forEach((list, k) => {
      const im = refs.current[k];
      if (!im) return;
      list.forEach((it, i) => {
        e.set(it.spin.x + t, it.spin.y + t * 0.7, it.spin.z);
        m4.compose(it.p, q.setFromEuler(e), new THREE.Vector3().setScalar(it.size));
        im.setMatrixAt(i, m4);
      });
      im.instanceMatrix.needsUpdate = true;
    });
  });
  return (
    <group ref={group}>
      <group matrixAutoUpdate={false} matrix={moon.toMoon}>
        {byShape.map((list, k) => list.length > 0 && (
          <instancedMesh key={k} ref={(el) => (refs.current[k] = el)} args={[shapes[k], material, list.length]} frustumCulled={false} />
        ))}
      </group>
    </group>
  );
}

/**
 * Everything under it in the new world's colours (Props.jsx recolorMaterial): its rocks warm tan, its
 * leaves sage, juniper and silver, its bark grey-brown (the new world's moon: user). Its water stays as
 * it is. Things made later are caught by looking again now and then.
 */
function Recolor({ children }) {
  const ref = useRef();
  const n = useRef(0);
  useFrame(() => {
    if (n.current++ % 60 !== 0 || !ref.current) return;
    ref.current.traverse((o) => {
      if (!o.isMesh || o.userData.recolored || Array.isArray(o.material) || o.material.transparent || o.material.userData.noRecolor) return;
      o.material = recolorMaterial(o.material, o.material === ISLAND_ROCK ? 'rock' : 'plant');
      o.userData.recolored = true;
    });
  });
  return <group ref={ref}>{children}</group>;
}

/**
 * Everything under it drawn on one layer only (a world's: world.js WORLD_A.layer, WORLD_B.layer), so
 * the camera sees just its own world's and a window (Portal.jsx) the other's. Things made later (as
 * the plants are, a frame or two in) are caught by looking again now and then.
 */
// (And each part, as it's added anywhere under it, put on the layer at once (watchLayer): the marsh's grass,
// made last, was drawn in every world till the next look, on the rock planet's water: user.)
function watchLayer(o, layer) {
  o.layers.set(layer);
  if (o.userData.layerWatch === layer) return;
  o.userData.layerWatch = layer;
  o.addEventListener('childadded', (e) => e.child.traverse((c) => watchLayer(c, layer)));
}
export function Layer({ layer, children }) {
  const ref = useRef();
  const n = useRef(0);
  useLayoutEffect(() => { ref.current?.traverse((o) => watchLayer(o, layer)); }, [layer]);
  useFrame(() => {
    if (n.current++ % 90 !== 0 || !ref.current) return;
    ref.current.traverse((o) => o.layers.set(layer));
  });
  return <group ref={ref}>{children}</group>;
}

// The new world's planet (world.js WORLD_B), as the terrain is built from it: the same size, its own ground.
export const PLANET_B = { ...PLANET, name: 'new world', height: WORLD_B.height, shapeHeight: WORLD_B.shapeHeight };
export const PLANET_C = { ...PLANET, name: 'marsh world', height: WORLD_C.height, shapeHeight: WORLD_C.shapeHeight };

/** The marsh world's water (its depths worked out only when it's first put up). */
function WaterC() {
  const material = useMemo(() => makeWaterMaterial(false, true), []);
  return <Water material={material} />;
}
/**
 * The marsh world (world.js WORLD_C, a test: user): put up, a part at a time, only once one of its
 * openings may be seen (the new world's ocean one over the horizon, the first world's small pond one
 * within MARSH_DOOR_NEAR), and taken down again, its shapes let go of on the graphics card, once
 * neither has been for MARSH_UNLOAD s (user: phones ran out of memory); put up again on the way back.
 */
const MARSH_DOOR_NEAR = 110, MARSH_DOOR_KEEP = 150; // m
const MARSH_UNLOAD = 30; // s
const MARSH_GRASS_PHONE = 0.55; // (phones: a little over half the marsh's grass, user 2026-12-25)
const doorAt = new THREE.Vector3(), doorUp = new THREE.Vector3(), toCam = new THREE.Vector3();
function marshWanted(camera, near) {
  if (WORLDS.bird === WORLD_C || WORLDS.cam === WORLD_C) return true;
  return WORLD_C.portals.some(({ other: o }) => {
    if (WORLDS.cam !== o.world) return false;
    doorUp.copy(o.C).normalize();
    doorAt.copy(doorUp).multiplyScalar(PLANET.radius + SEA);
    if (!o.bare && o.world === WORLD_B) return toCam.subVectors(camera.position, doorAt).dot(doorUp) > -5; // (the ocean's: whenever it's over the horizon)
    return camera.position.distanceTo(doorAt) < (o.bare ? near : near * 1.4); // (the first world's big one (user 2026-12-26) by distance: over the horizon took in its start too)
  });
}
/** Its children's shapes and pictures let go of on the graphics card once it's taken down (those not used anywhere else). */
const texturesOf = (o, out) => {
  for (const m of [o.material ?? []].flat()) {
    for (const k in m) if (m[k]?.isTexture) out.add(m[k]);
    for (const u of [...Object.values(m.uniforms ?? {}), ...Object.values(m.userData?.uniforms ?? {})]) if (u?.value?.isTexture) out.add(u.value);
  }
};
export function FreedWhenGone({ children }) {
  const ref = useRef();
  const scene = useThree((s) => s.scene);
  useLayoutEffect(() => () => {
    const geos = new Set(), textures = new Set(), skeletons = new Set();
    ref.current?.traverse((o) => {
      if (o.geometry) geos.add(o.geometry);
      if (o.skeleton) skeletons.add(o.skeleton); // (the animals' bones: a picture each on the graphics card)
      texturesOf(o, textures);
      for (const g of o.userData.shapes ?? []) geos.add(g); // (grass: its near and far shapes, Grass.jsx)
    });
    requestAnimationFrame(() => { // (once it's out of the scene)
      const still = new Set();
      scene.traverse((o) => { if (o.geometry) geos.delete(o.geometry); if (o.skeleton) skeletons.delete(o.skeleton); texturesOf(o, still); });
      for (const s of skeletons) s.dispose();
      for (const g of geos) g.dispose();
      for (const t of textures) if (!still.has(t) && t !== scene.background && t !== scene.environment) t.dispose();
    });
  }, [scene]);
  return <group ref={ref}>{children}</group>;
}
function MarshWorld() {
  const [go, setGo] = useState(false), [ready, setReady] = useState(false), [up, setUp] = useState(true);
  const away = useRef(0);
  useFrame(({ camera }, dt) => {
    const want = marshWanted(camera, MARSH_DOOR_NEAR);
    if (want && !go) setGo(true);
    if (want && !up) setUp(true);
    away.current = want || marshWanted(camera, MARSH_DOOR_KEEP) ? 0 : away.current + Math.min(dt, 0.1);
    if (up && ready && away.current > MARSH_UNLOAD) setUp(false);
  });
  // (Its ground's grid and its grass worked out first, in the time each frame leaves spare, so nothing
  // holds the game up: world.js buildMarshGrid, grassPlaces.js marshGrassSteps.)
  useEffect(() => {
    if (!go) return;
    let idle = 0, raf = 0, live = true;
    const steps = (function* () { yield* buildMarshGrid(); yield* marshGrassSteps(WORLD_C, LIGHT ? MARSH_GRASS_PHONE : 1); })();
    const work = (ms) => {
      const t0 = performance.now();
      while (performance.now() - t0 < ms) if (steps.next().done) { if (live) setReady(true); return true; }
      return false;
    };
    const step = window.requestIdleCallback
      ? (deadline) => { if (!work(deadline.didTimeout ? 2 : Math.min(8, deadline.timeRemaining() - 1))) idle = requestIdleCallback(step, { timeout: 200 }); }
      : () => { if (!work(4)) raf = requestAnimationFrame(step); };
    if (window.requestIdleCallback) idle = requestIdleCallback(step, { timeout: 200 }); else raf = requestAnimationFrame(step);
    return () => { live = false; cancelAnimationFrame(raf); if (idle) cancelIdleCallback(idle); };
  }, [go]);
  useEffect(() => { WORLD_C.built = ready && up; }, [ready, up]); // (its alligators come next, and go with it: App.jsx MarshOnly)
  if (!ready || !up) return null;
  return (
    <FreedWhenGone>
    <Layer layer={WORLD_C.layer}>
      <Staged layer={WORLD_C.layer} prep={prepMoonC} gate={6 + WORLD_C.portals.length}>
        <Terrain body={PLANET_C} detail={110} colorFn={planetColorC} material={TERRAIN_MATERIAL_C} portals={WORLD_C.portals} />
        {WORLD_C.portals.map((p, i) => <Portal key={i} portal={p} material={TERRAIN_MATERIAL_B} colorFn={planetColorC} {...isleDress(p)} />)}
        <WaterC />
        <FishSchools world={WORLD_C} />
        <FloraC />
        <MarshPads />
        <Grass world={WORLD_C} />
        <GroundFuzz world={WORLD_C} />
        <Moon moon={MOON_C} />
        <Beam moon={MOON_C} />
        <IsleGrass world={WORLD_C} />
        <PlanetGarden plants={isleGardens(WORLD_C)} />
      </Staged>
    </Layer>
    </FreedWhenGone>
  );
}

/*
 * The black rock planet (world.js WORLD_D, a test: user 2026-12-25; L takes you there): put up only
 * while you're in it (its ground's grid first, a little at a time), taken down ROCK_UNLOAD s after
 * you leave. Its ground, its tide (the water's ball, moved round each frame: world.js tideCentre), and
 * boulders and stones strewn over all of it (RocksD).
 */
const ROCK_UNLOAD = 30; // s
export const PLANET_D = { ...PLANET, name: 'rock planet', height: WORLD_D.height, shapeHeight: WORLD_D.shapeHeight };
function colorD(out, h, slope, d) {
  // (Black, between its rocks: never earth.)
  return out.setRGB(0.17, 0.17, 0.18).multiplyScalar(0.8 + 0.4 * colorNoiseD(d)); // (dark basalt grey, user 2026-12-27: lighter (was 0.03); its rocks the same: rockShapes)
}
const colorNoiseD = (d) => 0.5 + 0.5 * Math.sin(d.x * 61 + Math.sin(d.y * 47) * 2) * Math.sin(d.z * 53 + Math.sin(d.x * 37) * 2);
function WaterD() {
  const material = useMemo(() => makeWaterMaterial(false, false, true), []);
  const { scene } = useThree();
  const ref = useRef(), seal = useRef();
  const geometry = useMemo(() => new THREE.SphereGeometry(PLANET.radius + TIDE_SEA, 256, 160), []);
  // (Its surface seen from above, also in the depth: the clouds and rain, drawn after it, painted over it where
  // nothing stood behind it; and the high tide's sea stands above its floor's outline, so at the horizon the
  // floor's outline showed against the sky, not the water's edge (user 2026-12-27). After the fish, under it.)
  const sealMat = useMemo(() => new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.FrontSide }), []);
  useFrame((_, dt) => {
    const u = material.userData.uniforms;
    u.uTime.value += dt;
    if (scene.fog) u.uSky.value = scene.fog.color;
    tideCentre(WORLD_TIME.t, TIDE_UNIFORMS.uTideC.value);
    ref.current?.position.copy(TIDE_UNIFORMS.uTideC.value);
    seal.current?.position.copy(TIDE_UNIFORMS.uTideC.value);
  });
  return (
    <>
      <mesh ref={ref} material={material} geometry={geometry} />
      <mesh ref={seal} material={sealMat} geometry={geometry} renderOrder={0.9} raycast={() => null} />
    </>
  );
}
/*
 * Its rocks (user: "geometrically rocky", as the black rock the first world's cliff faces are crusted
 * with: the same angular rock shapes, Props.jsx rock, black). Near the bird, a carpet of them all over
 * the ground (CARPET_R round it, laid again each time it has moved CARPET_STEP; the same rocks at the
 * same spots each time, from each cell's own random numbers), shrinking into the ground toward its
 * edge so none pop; and over the whole planet, bigger crags and boulders, seen from afar (CRAGS).
 */
const ROCK_SHAPES = 6;
const rockShapesD = {};
// (detail 2 near the bird, 1 (a quarter of the triangles) farther off and for the crags: 2026-12-27, lag: user; the same shapes, seed by seed)
const rockShapes = (detail = 2) => (rockShapesD[detail] ??= Array.from({ length: ROCK_SHAPES }, (_, i) => rock(rngD(700 + i), { angular: i % 3 === 0, moss: false, base: new THREE.Color('#86868c'), detailLevel: detail }))); // (as light as the ground, by their shades: user 2026-12-27 (was #3a3a3e))
const CARPET_NEAR = LIGHT ? 10 : 14; // m: the carpet's rocks this close in full detail
const ROCK_MAT_D = (() => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }); // (matte, smooth-shaded: user, less shiny and faceted)
  m.userData.uniforms = TIDE_UNIFORMS;
  m.customProgramCacheKey = () => 'rock-d';
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, TIDE_UNIFORMS);
    sh.fragmentShader = TIDE_GLSL + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= mix( 1.0, 0.55, rockWet( vPlanetWorld ) );')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix( roughnessFactor, 0.6, rockSheen( vPlanetWorld ) );');
  };
  return m;
})();
const CARPET_R = LIGHT ? 30 : 42, CARPET_FADE = 10, CARPET_STEP = 4, CARPET_CELL = 2; // m
const CARPET_PER = LIGHT ? 7 : 11; // rocks to a cell (user: almost no ground showing)
const CARPET_SIZE = [0.45, 2]; // m across
// (Rocks whose tops lie deeper than this under the water aren't drawn: the dark water hides them (user 2026-12-27).
// The tide moves, so the carpet is looked over again every TIDE_RELAY s as well.)
const DEEP_HIDE = 3, TIDE_RELAY = 3; // m, s
/*
 * Past the carpet, its rocks painted on the ground (user 2026-12-27: from afar they were missing, then
 * appeared): stones about a carpet rock across, each its own shade as they are, dark cracks between, a
 * little lighter in the middle; fading in over the band where the real ones sink away, and to their
 * average shade where they'd be smaller than a few pixels.
 */
const PAINT_CELL = 0.8; // m
const ROCK_PAINT_GLSL = () => /* glsl */ `
uniform vec3 uCarpetC;
void rockPaint( inout vec3 col, vec3 p ) {
  float k = smoothstep( ${(CARPET_R - CARPET_FADE).toFixed(1)}, ${(CARPET_R - CARPET_FADE * 0.3).toFixed(1)}, distance( p, uCarpetC ) );
  if ( k <= 0.0 ) return;
  float detail = 1.0 - smoothstep( 0.06, 0.3, length( fwidth( p ) ) / ${PAINT_CELL.toFixed(2)} );
  float shade = 0.74, crack = 1.0, dome = 1.0;
  if ( detail > 0.0 ) {
    vec3 q = p / ${PAINT_CELL.toFixed(2)}, i = floor( q ), f = fract( q );
    float d1 = 8.0, d2 = 8.0, id = 0.0;
    for ( int x = -1; x <= 1; x++ ) for ( int y = -1; y <= 1; y++ ) for ( int z = -1; z <= 1; z++ ) {
      vec3 g = vec3( float( x ), float( y ), float( z ) );
      vec3 o = vec3( sandHash( i + g ), sandHash( i + g + 17.1 ), sandHash( i + g + 31.7 ) );
      vec3 r = g + o - f;
      float d = dot( r, r );
      if ( d < d1 ) { d2 = d1; d1 = d; id = sandHash( i + g + 5.3 ); } else if ( d < d2 ) d2 = d;
    }
    d1 = sqrt( d1 ); d2 = sqrt( d2 );
    shade = mix( shade, 0.62 + 0.24 * pow( id, 1.8 ), detail );
    crack = mix( 1.0, mix( 0.3, 1.0, smoothstep( 0.0, 0.16, d2 - d1 ) ), detail );
    dome = mix( 1.0, 0.85 + 0.3 * ( 1.0 - smoothstep( 0.0, 0.8, d1 ) ), detail );
  }
  col = mix( col, vec3( 0.216, 0.216, 0.228 ) * shade * crack * dome, k );
}
`;
const _ch = new THREE.Vector3(), _cd = new THREE.Vector3(), _ce = new THREE.Vector3(), _cq = new THREE.Quaternion(), _cq2 = new THREE.Quaternion(), _cs = new THREE.Vector3(), _cm = new THREE.Matrix4(), _cy = new THREE.Vector3(0, 1, 0), _ccol = new THREE.Color();
/** A rock's place, turn and size into m, on the rock planet's ground along d (size: m across; deep: how far into the ground, of its height). */
function placeRockD(m, d, size, r, deep) {
  _cq.setFromUnitVectors(_cy, d).multiply(_cq2.setFromAxisAngle(_cy, r() * Math.PI * 2));
  _cq.multiply(_cq2.setFromAxisAngle(_ce.set(r() - 0.5, 0, r() - 0.5).normalize(), (r() - 0.3) * 0.5)); // (a little askew)
  _cs.set(size * (0.8 + 0.4 * r()), size * (0.55 + 0.5 * r()), size * (0.8 + 0.4 * r())).multiplyScalar(0.5);
  return m.compose(_ce.copy(d).multiplyScalar(PLANET.radius + WORLD_D.height(d) + _cs.y * 0.72 * (0.35 - deep)), _cq, _cs);
}
/** In the rock planet's opening itself, where the ground drops to its floor (its island and rim still get rocks). */
const inHoleD = (d) => (inPortal(d, WORLD_D) && WORLD_D.height(d) < SEA - 12) || WORLD_D.portals.some((P) => isleLook(P) !== 'D' && onIsle(P, d, 1.1)); // (nor on its island: dressed as the far side's)
function RockCarpet() {
  const { meshes, cap } = useMemo(() => {
    const cap = Math.ceil(((Math.PI * CARPET_R * CARPET_R) / (CARPET_CELL * CARPET_CELL)) * CARPET_PER * 1.3 / ROCK_SHAPES);
    return { cap, meshes: [...rockShapes(2), ...rockShapes(1)].map((g) => { const im = new THREE.InstancedMesh(g, ROCK_MAT_D, cap); im.count = 0; im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.setColorAt(0, _ccol.setScalar(1)); return im; }) };
  }, []);
  const at = useRef(null);
  // (Each cell's rocks worked out once and kept while it's near (user: it stuttered as they were all laid
  // again every few metres): a re-lay works out only the cells just come into range, and copies the rest.)
  const cells = useRef(new Map()), laid = useRef(0);
  useFrame(({ camera }) => {
    const c = THREAT.player?.pos ?? camera.position;
    if (at.current && at.current.distanceTo(c) < CARPET_STEP && Math.abs(WORLD_TIME.t - laid.current) < TIDE_RELAY) return;
    at.current = c.clone();
    laid.current = WORLD_TIME.t;
    CARPET_C.value.copy(c); // (the ground's painted rocks fade in where these sink away)
    // (Cells on the sphere by latitude and longitude, CARPET_CELL across, so a cell is the same wherever you come from.)
    const R = PLANET.radius, here = _ch.copy(c).normalize(), lat0 = Math.asin(here.y), lon0 = Math.atan2(here.z, here.x);
    const dLat = CARPET_CELL / R, rowN = Math.ceil((CARPET_R + CARPET_CELL) / CARPET_CELL);
    for (const im of meshes) im.count = 0;
    const live = new Set();
    for (let j = -rowN; j <= rowN; j++) {
      const row = Math.round(lat0 / dLat) + j, lat = row * dLat;
      if (Math.abs(lat) > Math.PI / 2) continue;
      const cl = Math.max(0.02, Math.cos(lat)), dLon = dLat / cl, nLon = Math.round((Math.PI * 2) / dLon), colN = Math.ceil((CARPET_R + CARPET_CELL) / (CARPET_CELL * cl));
      const i0 = Math.round(lon0 / ((Math.PI * 2) / nLon));
      for (let i = i0 - Math.min(colN, nLon >> 1); i <= i0 + Math.min(colN, nLon >> 1); i++) {
        const ii = ((i % nLon) + nLon) % nLon, key = (row + 4000) * 100003 + ii;
        let cell = cells.current.get(key);
        if (!cell) {
          // Its rocks: where (direction), which shape, how big, how dark, and their own random turn.
          const r = rngD(key | 0), lon = (ii / nLon) * Math.PI * 2;
          cell = [];
          for (let k = 0; k < CARPET_PER; k++) {
            const la = lat + (r() - 0.5) * dLat, lo = lon + (r() - 0.5) * ((Math.PI * 2) / nLon), cla = Math.cos(la);
            const d = new THREE.Vector3(cla * Math.cos(lo), Math.sin(la), cla * Math.sin(lo));
            cell.push({ d, shape: Math.floor(r() * ROCK_SHAPES), size: CARPET_SIZE[0] * Math.pow(CARPET_SIZE[1] / CARPET_SIZE[0], r() * r()), shade: 0.62 + 0.24 * r() ** 1.8, seed: (r() * 1e9) | 0, m: null, fade: -1, hole: inHoleD(d) }); // (none in the opening)
          }
          cells.current.set(key, cell);
        }
        live.add(key);
        for (const rk of cell) {
          if (rk.hole) continue;
          rk.h ??= WORLD_D.height(rk.d);
          if (WORLD_D.tide(rk.d) - (rk.h + rk.size * 0.4) > DEEP_HIDE) continue; // (deep under the water)
          const dist = rk.d.angleTo(here) * R;
          if (dist > CARPET_R) continue;
          const im = meshes[rk.shape + (dist < CARPET_NEAR ? 0 : ROCK_SHAPES)];
          if (im.count >= cap) continue;
          const fade = Math.round((1 - THREE.MathUtils.smoothstep(dist, CARPET_R - CARPET_FADE, CARPET_R)) * 8) / 8; // (sinking into the ground toward the edge, in a few steps)
          if (fade !== rk.fade) { rk.m = placeRockD(rk.m ?? new THREE.Matrix4(), rk.d, rk.size, rngD(rk.seed), 0.6 + 0.9 * (1 - fade)).clone(); rk.fade = fade; }
          im.setMatrixAt(im.count, rk.m);
          im.setColorAt(im.count, _ccol.setScalar(rk.shade));
          im.count++;
        }
      }
    }
    for (const k of cells.current.keys()) if (!live.has(k)) cells.current.delete(k); // (gone out of range)
    for (const im of meshes) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
  });
  return <group>{meshes.map((im, i) => <primitive key={i} object={im} />)}</group>;
}
/** Crags and boulders over all of it (fewer on phones), in patches (each left out when off screen); more on the peaks. */
const CRAGS = LIGHT ? 2500 : 6000, CRAG_SIZE = [1.2, 5], CRAG_PATCHES = [8, 16];
function RocksD() {
  const meshes = useMemo(() => {
    const shapes = rockShapes(1), r = rngD(4141), out = [], d = new THREE.Vector3(), m = new THREE.Matrix4(), col = new THREE.Color();
    const bins = Array.from({ length: CRAG_PATCHES[0] * CRAG_PATCHES[1] * ROCK_SHAPES }, () => []);
    for (let i = 0; i < CRAGS; i++) {
      d.set(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1); if (d.lengthSq() > 1 || d.lengthSq() < 1e-4) { i--; continue; } d.normalize();
      const h = WORLD_D.height(d);
      if (inHoleD(d)) { i--; continue; } // (none in the opening)
      if (h < 1.5 && r() < 0.6) { i--; continue; } // (more on the peaks and their slopes)
      const size = CRAG_SIZE[0] * Math.pow(CRAG_SIZE[1] / CRAG_SIZE[0], r() * r()), shape = Math.floor(r() * ROCK_SHAPES);
      if (TIDE_SEA - TIDE_SHIFT - (h + size * 0.4) > DEEP_HIDE) { for (let k = 0; k < 9; k++) r(); continue; } // (always deep under the water, even at low tide: not drawn; its random numbers still drawn, so the rest stay put)
      const lat = Math.asin(d.y), lon = Math.atan2(d.z, d.x) + Math.PI;
      const b = ((Math.min(CRAG_PATCHES[0] - 1, Math.floor((lat / Math.PI + 0.5) * CRAG_PATCHES[0])) * CRAG_PATCHES[1] + Math.min(CRAG_PATCHES[1] - 1, Math.floor((lon / (Math.PI * 2)) * CRAG_PATCHES[1]))) * ROCK_SHAPES) + shape;
      bins[b].push([placeRockD(m, d, size, r, 0.3 + 0.4 * r()).clone(), 0.62 + 0.22 * r() ** 1.8]); // (the lighter ones fewer and darker, then all closer in shade: user; r() ** 1.8 keeps the order of random numbers)
    }
    bins.forEach((list, b) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(shapes[b % ROCK_SHAPES], ROCK_MAT_D, list.length);
      list.forEach(([mm, shade], k) => { im.setMatrixAt(k, mm); im.setColorAt(k, col.setScalar(shade)); });
      im.computeBoundingSphere();
      out.push(im);
    });
    return out;
  }, []);
  return <group>{meshes.map((im, i) => <primitive key={i} object={im} />)}</group>;
}
/** Wanted while you're in it, or near its opening in the marsh (as the marsh is near its own: marshWanted). */
function rockWanted(camera, near) {
  if (WORLDS.bird === WORLD_D || WORLDS.cam === WORLD_D) return true;
  return WORLD_D.portals.some(({ other: o }) => WORLDS.cam === o.world && camera.position.distanceTo(doorAt.copy(o.C).normalize().multiplyScalar(PLANET.radius + SEA)) < near);
}
function RockWorld() {
  const [go, setGo] = useState(false), [ready, setReady] = useState(false), [up, setUp] = useState(true);
  const away = useRef(0);
  useFrame(({ camera }, dt) => {
    const want = rockWanted(camera, MARSH_DOOR_NEAR);
    if (want && !go) setGo(true);
    if (want && !up) setUp(true);
    away.current = want || rockWanted(camera, MARSH_DOOR_KEEP) ? 0 : away.current + Math.min(dt, 0.1);
    if (up && ready && away.current > ROCK_UNLOAD) setUp(false);
  });
  useEffect(() => {
    if (!go) return;
    let idle = 0, raf = 0, live = true;
    const steps = buildRockGrid();
    const work = (ms) => {
      const t0 = performance.now();
      while (performance.now() - t0 < ms) if (steps.next().done) { if (live) setReady(true); return true; }
      return false;
    };
    const step = () => { if (!work(12)) raf = requestAnimationFrame(step); }; // (you're there: quickly)
    raf = requestAnimationFrame(step);
    return () => { live = false; cancelAnimationFrame(raf); };
  }, [go]);
  useEffect(() => { WORLD_D.built = ready && up; }, [ready, up]);
  // While its ground is still being built, a plain dark ball in its place (user: with nothing there you
  // saw right through the planet, its far side's clouds like grass everywhere), gone a moment after.
  const [cover, setCover] = useState(true);
  useEffect(() => {
    if (!(ready && up)) { setCover(true); return; }
    const t = setTimeout(() => setCover(false), 1500);
    return () => clearTimeout(t);
  }, [ready, up]);
  const standIn = go && cover && (WORLDS.bird === WORLD_D || WORLDS.cam === WORLD_D) ? <RockStandIn /> : null;
  if (!ready || !up) return standIn;
  return (
    <>
    {standIn}
    <FreedWhenGone>
    <Layer layer={WORLD_D.layer}>
      <Staged layer={WORLD_D.layer}>
        <Terrain body={PLANET_D} detail={110} colorFn={colorD} material={TERRAIN_MATERIAL_D} portals={WORLD_D.portals} />
        {WORLD_D.portals.map((p, i) => <Portal key={i} portal={p} material={TERRAIN_MATERIAL_D} colorFn={colorD} {...isleDress(p)} />)}
        <WaterD />
        <RocksD />
        <RockCarpet />
        <Mosasaur />
        <FishSchools world={WORLD_D} tide={TIDE_UNIFORMS} />
        <FloraD />
        <IsleGrass world={WORLD_D} />
        <IslePads world={WORLD_D} />
        <PlanetGarden plants={isleGardens(WORLD_D)} />
      </Staged>
    </Layer>
    </FreedWhenGone>
    </>
  );
}
const STAND_IN_MAT = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.012, 0.012, 0.013) }); // (unlit: nothing to wait for)
function RockStandIn() {
  const ref = useRef();
  useLayoutEffect(() => { ref.current?.layers.set(WORLD_D.layer); }, []);
  return (
    <mesh ref={ref} material={STAND_IN_MAT} raycast={() => null}>
      <sphereGeometry args={[PLANET.radius - 0.8, 96, 64]} />
    </mesh>
  );
}

/**
 * The new world is built only once the start is up ("tap to play" showing), not before it: the wait
 * to start is no longer than before the new world was added (user: load time matters). Its shaders
 * are then prepared at once (offscreen), so the first look into it doesn't stall.
 */
function AfterStart({ children }) {
  const [go, setGo] = useState(false);
  const { gl, scene, camera } = useThree();
  const ref = useRef();
  const [file, setFile] = useState(false);
  const asked = useRef(false);
  useFrame(() => {
    if (!WORLDS.ready) return;
    if (!asked.current) { asked.current = true; loadBakedB().then(() => setFile(true)); } // (fetched only now: nothing of it before the start)
    if (!go && file) setGo(true);
  });
  return go ? <group ref={ref}>{children}</group> : null;
}

/**
 * The new world's parts put up one at a time, a few frames apart (user: a second's freeze just after
 * "tap to play", all of it being worked out in one frame), each moved onto its world's layer as it
 * comes; once all are up, their shaders are prepared at once (offscreen), so the first look into it
 * doesn't stall.
 */
const STAGE_FRAMES = 3;
function Staged({ layer, children, prep, gate = Infinity }) {
  const list = Children.toArray(children);
  const [n, setN] = useState(1);
  const ref = useRef();
  const tick = useRef(0);
  const { gl, scene, camera } = useThree();
  // (prep: work done a little each frame (true once done); the parts from gate on wait for it.)
  const prepped = useRef(!prep);
  useFrame(() => {
    if (!prepped.current) prepped.current = prep();
    if (n < list.length && (n < gate || prepped.current) && ++tick.current % STAGE_FRAMES === 0) setN((k) => Math.min(list.length, k + 1));
  });
  useEffect(() => { ref.current?.traverse((o) => o.layers.set(layer)); }, [n, layer]);
  const done = n >= list.length;
  useEffect(() => {
    if (!done || !ref.current) return;
    warmUp(gl, scene, camera);
    NEW_WORLD.built = true; // (its creatures come next: App.jsx NewWorldOnly)
  }, [done, gl, scene, camera]);
  return <group ref={ref}>{list.slice(0, n).map((c, i) => <Held key={i} layer={layer}>{c}</Held>)}</group>;
}
/**
 * Children kept out of sight till their shaders are ready (user 2026-12-22: the game stuttered for
 * the first seconds of play). The new world is put up after the start, and an opening's window shows
 * it live: each part, drawn there the moment it came, held the game up while its shaders were
 * finished there and then. Now each is first prepared alongside the game (compileAsync: the graphics
 * driver works on it in the background), and shown only once that's done.
 */
export function Held({ layer, children }) {
  const ref = useRef();
  const st = useRef({ frames: 0, busy: false, done: false });
  const { gl, scene, camera } = useThree();
  useFrame(() => {
    const g = ref.current, s = st.current;
    if (!g || s.done || s.busy || ++s.frames < 2) return; // (a frame in: what its parts add as they mount is there)
    if (!gl.compileAsync) { g.visible = true; s.done = true; return; }
    s.busy = true;
    g.traverse((o) => o.layers.set(layer));
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }); // (as the effects draw: warmUp)
    const prev = gl.getRenderTarget();
    gl.setRenderTarget(target);
    let p;
    try { p = gl.compileAsync(g, camera, scene); } finally { gl.setRenderTarget(prev); }
    p.catch(() => {}).then(() => { target.dispose(); s.busy = false; s.done = true; if (ref.current) ref.current.visible = true; });
  });
  return <group ref={ref} visible={false}>{children}</group>;
}
/** The new world's parts are all up (Staged). */
export const NEW_WORLD = { built: false };
/**
 * Shaders prepared (offscreen) for the whole scene, things hidden for now included, and pictures sent
 * to the graphics card: what's first drawn later then doesn't hold the game up (user: half a second's
 * freeze going through an opening, as the new world's sharks and dogs were first drawn).
 */
export function warmUp(gl, scene, camera) {
  if (!gl.compileAsync) return;
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  const prev = gl.getRenderTarget();
  gl.setRenderTarget(target);
  const hidden = [];
  let p;
  try {
    scene.traverse((o) => {
      if (!o.visible) { hidden.push(o); o.visible = true; }
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) for (const k in m) if (m[k]?.isTexture && m[k].image) gl.initTexture(m[k]);
    });
    p = gl.compileAsync(scene, camera, scene);
  } finally { for (const o of hidden) o.visible = false; gl.setRenderTarget(prev); }
  p.catch(() => {}).then(() => target.dispose());
}

// (The new world's moons' planting, worked out a little each frame before they go up: islandPlants.js.)
const prepMoonC = () => growIslandPlants(MOON_C.island, 4) && MOON_C.island.growGeometry(4);
const prepMoonsB = () => [MOON_B, MOON_B2, MOON_B3].every((m) => growIslandPlants(m.island, 4) && m.island.growGeometry(4));

/** The marsh world's trees and shrubs, round its opening's pond (flora.js marshPlants). */
/** The plants on the rock planet's island (dressed as the marsh's: flora.js islePlants). */
function FloraD() {
  const items = useMemo(() => worldFlora(WORLD_D), []);
  return <Flora body={PLANET} items={items} />;
}
function FloraC() {
  const items = useMemo(() => worldFlora(WORLD_C), []);
  return <Flora body={PLANET} items={items} />;
}

/** The new world's plants (worked out, or read from its file, only when this mounts). */
function FloraB() {
  const items = useMemo(() => worldFlora(WORLD_B), []);
  return <Flora body={PLANET} items={items} recolor />;
}

export default function World() {
  return (
    <group>
      <Layer layer={WORLD_A.layer}>
        <Terrain body={PLANET} detail={110} colorFn={GROUND_A} portals={WORLD_A.portals} />
        {WORLD_A.portals.map((p, i) => <Portal key={i} portal={p} material={TERRAIN_MATERIAL} colorFn={GROUND_A} {...isleDress(p)} />)}
        <Water />
        <FishSchools world={WORLD_A} />
        <Flora body={PLANET} />
        <PlanetGarden />
        <PlanetGarden plants={isleGardens(WORLD_A)} />
        <Grass />
        <IsleGrass world={WORLD_A} />
        <IslePads world={WORLD_A} />
        <Marsh />
        <GroundFuzz />
        <Glow />
        {MOONS.map((m) => <Moon key={m.name} moon={m} />)}
        {MOONS.map((m) => <Beam key={m.name} moon={m} />)}
      </Layer>
      <AfterStart>
      <Layer layer={WORLD_B.layer}>
      <Staged layer={WORLD_B.layer} prep={prepMoonsB} gate={6 + WORLD_B.portals.length}>
        <Terrain body={PLANET_B} detail={110} colorFn={GROUND_B} material={TERRAIN_MATERIAL_B} portals={WORLD_B.portals} />
        {WORLD_B.portals.map((p, i) => <Portal key={i} portal={p} material={TERRAIN_MATERIAL_B} colorFn={GROUND_B} {...isleDress(p)} />)}
        <Water material={WATER_MATERIAL_B} />
        <FishSchools world={WORLD_B} />
        <FloraB />
        <PlanetGarden plants={isleGardens(WORLD_B)} />
        <Grass world={WORLD_B} />
        <IsleGrass world={WORLD_B} />
        <IslePads world={WORLD_B} />
        <GroundFuzz world={WORLD_B} />
        {[MOON_B, MOON_B2, MOON_B3].map((m) => <Moon key={m.name} moon={m} />)}
        {[MOON_B, MOON_B2, MOON_B3].map((m) => <Beam key={m.name} moon={m} />)}
        <Debris moon={MOON_B} items={DEBRIS_B} />
      </Staged>
      </Layer>
      <MarshWorld />
      <RockWorld />
      </AfterStart>
      {!TEST_FLAGS.has('noatmo') && <Atmosphere />}
      {!TEST_FLAGS.has('noedge') && <HorizonGlow />}
      {MARCH_CLOUDS ? <Clouds /> : <PuffClouds />}
    </group>
  );
}
