import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import Flora from './Props.jsx';
import Glow from './Glow.jsx';
import Grass from './Grass.jsx';
import Marsh from './Marsh.jsx';
import GroundFuzz, { IslandFuzz } from './GroundFuzz.jsx';
import IslandPlants, { ROCK_MATERIAL as ISLAND_ROCK } from './IslandPlants.jsx';
import { recolorMaterial, islandRockShape } from './Props.jsx';
import PlanetGarden from './PlanetGarden.jsx';
import Beam from './Beam.jsx';
import Portal from './Portal.jsx';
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
import { MOONS, MOON_B, MOON_B2, MOON_B3, DEBRIS_B, WORLDS, OCEAN_B, OCEAN_DROP, OCEAN_EASE, ISLES_B, DEEPEN_TEXTURE, DEEPEN_SCALE, WORLD_A, WORLD_B, PLANET_B_WAVES, PLANET_BASE_HEIGHT } from './world.js';
import { worldFlora } from './flora.js';
import { loadBakedB } from './baked.js';

import { C, sm, planetColor, planetColorB } from './groundColor.js';
export { planetColor };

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
function makeTerrainMaterial(extra = {}, earth = false) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, ...extra });
  mat.customProgramCacheKey = () => (earth ? 'terrain-earth-' + earth : 'terrain');
  mat.onBeforeCompile = (shader) => {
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
      }`,
    );
  };
  return mat;
}
const TERRAIN_MATERIAL = makeTerrainMaterial({}, 'A');
const TERRAIN_MATERIAL_B = makeTerrainMaterial({});

/** Smooth-shaded terrain for a body: a displaced, vertex-coloured icosphere. */
/** The planet's terrain geometry, for craters to dent. */
export const PLANET_TERRAIN = { geometry: null, baseR: null };
/** Every body's terrain geometry, by body (GroundFuzz.jsx lays the new world's fur on it). */
export const TERRAIN_OF = new Map();

function Terrain({ body, detail, colorFn, material = TERRAIN_MATERIAL, flat = false }) {
  const geometry = useMemo(() => {
    let geo = new THREE.IcosahedronGeometry(1, detail);
    geo.deleteAttribute('normal');
    geo.deleteAttribute('uv');
    geo = mergeVertices(geo); // shared vertices → smooth normals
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
const HEIGHT_B_GLSL = `float cnpHeightB( vec3 d ) {
  float h = ${PLANET_BASE_HEIGHT.toFixed(6)};
${PLANET_B_WAVES.map((w) => `  h += ${w.a.toFixed(6)} * sin( d.x * ${w.kx.toFixed(6)} + d.y * ${w.ky.toFixed(6)} + d.z * ${w.kz.toFixed(6)} + ${w.p.toFixed(6)} );`).join('\n')}
  h -= ${OCEAN_DROP.toFixed(3)} * smoothstep( ${OCEAN_EASE[0].toFixed(3)}, ${OCEAN_EASE[1].toFixed(3)}, dot( d, vec3( ${OCEAN_B.toArray().map((x) => x.toFixed(6)).join(', ')} ) ) ); // (world.js oceanB)
${ISLES_B.map((I) => `  { float m = acos( min( 1.0, dot( d, vec3( ${I.d.toArray().map((x) => x.toFixed(6)).join(', ')} ) ) ) ) * ${(PLANET.radius / I.r).toFixed(4)}; if ( m < 3.0 ) h += ${I.a.toFixed(4)} * exp( -m * m ); }`).join('\n')}
  return shoreShapeB( h, d );
}
`;
/** b: the new world's sea (its own depths, no giant's pond, turquoise over pale sand: user). */
function makeWaterMaterial(b = false) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.06, metalness: 0, transparent: true, side: THREE.DoubleSide, depthWrite: false });
  mat.customProgramCacheKey = () => (b ? 'water-b' : 'water');
  mat.userData.uniforms = { uTime: { value: 0 }, uSky: { value: new THREE.Color('#9cc3e0') }, uWake: { value: wakePlanet }, uCrocBody: { value: crocBody }, uCrocTrail: { value: crocTrailPts }, uDeepen: { value: DEEPEN_TEXTURE() } };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, mat.userData.uniforms);
    shader.fragmentShader = /* glsl */ `uniform float uTime;
uniform vec3 uSky;
uniform sampler2D uDeepen; // the giant's pond, deepened (world.js): by latitude and longitude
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
        vec3 wUp = normalize( vPlanetWorld );
        // (Sea level is 0. The giant's pond is deeper than the waves make it: world.js pondDeepening.)
        vec2 wLL = vec2( fract( atan( wUp.z, wUp.x ) / 6.28318 + 1.0 ), asin( clamp( wUp.y, -1.0, 1.0 ) ) / 3.14159 + 0.5 );
        float wDepth = ${b ? 'max( 0.0, -cnpHeightB( wUp ) )' : `max( 0.0, -cnpHeight( wUp ) + texture2D( uDeepen, wLL ).r * ${DEEPEN_SCALE.toFixed(3)} )`};
        float wCosV = dot( wUp, normalize( cameraPosition - vPlanetWorld ) ); // 1 looking straight down, 0 grazing
        {
          // Open ocean, not a lagoon: dark slate-green over the black sand, falling away fast to
          // near-black blue (deep water swallows the light; only a little blue comes back).
          vec3 shallow = ${b ? 'vec3( 0.08, 0.42, 0.42 )' : 'vec3( 0.05, 0.13, 0.13 )'};
          vec3 mid = ${b ? 'vec3( 0.02, 0.17, 0.26 )' : 'vec3( 0.015, 0.055, 0.075 )'};
          vec3 deep = ${b ? 'vec3( 0.004, 0.04, 0.1 )' : 'vec3( 0.003, 0.014, 0.03 )'};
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
          float fDepth = min( min( wDepth, wakeDepth( vPlanetWorld, false, 0.5 ) ), crocWakeDepth( vPlanetWorld, 0.5 ) );
          float surf = sin( fDepth * 22.0 - uTime * 1.6 + cnpNoise( vPlanetWorld * 0.8 ) * 6.0 ) * 0.5 + 0.5;
          float foam = ( 1.0 - smoothstep( 0.02, 0.8, fDepth ) ) * smoothstep( 0.45, 0.8, surf * cnpNoise( vPlanetWorld * 2.5 + uTime * 0.2 ) * 1.8 );
          foam = max( foam, 1.0 - smoothstep( 0.0, 0.14, fDepth ) ); // a solid white line where it meets the sand
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.93, 0.96, 0.96 ), foam * 0.85 );
          diffuseColor.a = max( diffuseColor.a, foam * 0.95 );
        }`,
      )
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
          vec3 nW = normalize( wUp - ( t1 * gx + t2 * gy ) * 0.17 * wFar );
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
          outgoingLight = mix( outgoingLight, mirrored, clamp( 0.04 + 0.96 * fres, 0.0, 1.0 ) * 0.75 * above );
          diffuseColor.a = mix( diffuseColor.a, 1.0, fres * above );
        }
        #include <opaque_fragment>`,
      );
  };
  return mat;
}
const WATER_MATERIAL = makeWaterMaterial();
const WATER_MATERIAL_B = makeWaterMaterial(true);

function Water({ material = WATER_MATERIAL }) {
  const { scene } = useThree();
  useFrame((_, dt) => {
    const u = material.userData.uniforms;
    u.uTime.value += dt;
    if (scene.fog) u.uSky.value.copy(scene.fog.color);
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
        },
        vertexShader: `
          varying vec3 vWorld;
          void main() {
            vec4 w = modelMatrix * vec4(position, 1.0);
            vWorld = w.xyz;
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: `
          uniform float uPlanetR; uniform float uAtmoR; uniform vec3 uTint;
          varying vec3 vWorld;
          void main() {
            vec3 dir = normalize(vWorld - cameraPosition);
            float b = dot(-cameraPosition, dir);                        // along the ray to closest approach
            float d = sqrt(max(dot(cameraPosition, cameraPosition) - b * b, 0.0)); // miss distance from the center
            float glow = d > uPlanetR
              ? pow(clamp(1.0 - (d - uPlanetR) / (uAtmoR - uPlanetR), 0.0, 1.0), 3.0) // halo: 0 at the outline
              : pow(d / uPlanetR, 6.0);                                    // a thin rim over the planet's edge
            glow *= 0.8 * smoothstep(uAtmoR, uAtmoR + 40.0, length(cameraPosition)); // fades in as you leave the air
            gl_FragColor = vec4(pow(uTint * glow, vec3(2.2)), glow); // display → linear colour
          }`,
      }),
    [],
  );
  // (The new world's air: reddish amber round the planet: user.)
  useFrame(() => { material.uniforms.uTint.value.set(...(WORLDS.cam === WORLD_B ? [1.0, 0.5, 0.26] : [0.45, 0.72, 1.0])); });
  // (Before the clouds too, which cover it.)
  return (
    <mesh material={material} renderOrder={0.5}>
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
        },
        vertexShader: `
          varying vec3 vWorld;
          void main() {
            vec4 w = modelMatrix * vec4(position, 1.0);
            vWorld = w.xyz;
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: `
          uniform float uPlanetR, uShellR, uH, uNight; uniform vec3 uTint;
          varying vec3 vWorld;
          void main() {
            vec3 o = cameraPosition;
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
  useFrame(() => {
    material.uniforms.uNight.value = GLOW.night;
    material.uniforms.uTint.value.set(...(WORLDS.cam === WORLD_B ? [1.0, 0.28, 0.08] : [0.2, 0.55, 1.0])); // (the new world's: reddish amber: user)
  });
  // Drawn after the sea (0) but before the clouds (1), so the clouds cover it: it is the air near
  // the ground, below them (drawn after them, its blue washed the clouds out near the horizon).
  return (
    <mesh material={material} renderOrder={0.5}>
      <sphereGeometry args={[PLANET.radius + EDGE_SHELL, 96, 64]} />
    </mesh>
  );
}

/** A moon's ground: its island (see island.js), its planted top toward the planet. */
function IslandGround({ moon }) {
  const geometry = useMemo(() => {
    const g = moon.island.islandGeometry().applyMatrix4(moon.toMoon);
    g.computeBoundingSphere();
    return g;
  }, [moon]);
  return (
    <>
      <mesh geometry={geometry} material={MOON_MATERIAL} />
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
export function Layer({ layer, children }) {
  const ref = useRef();
  const n = useRef(0);
  useFrame(() => {
    if (n.current++ % 90 !== 0 || !ref.current) return;
    ref.current.traverse((o) => o.layers.set(layer));
  });
  return <group ref={ref}>{children}</group>;
}

// The new world's planet (world.js WORLD_B), as the terrain is built from it: the same size, its own ground.
export const PLANET_B = { ...PLANET, name: 'new world', height: WORLD_B.height, shapeHeight: WORLD_B.shapeHeight };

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
  useEffect(() => {
    if (!go || !ref.current || !gl.compileAsync) return;
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    const prev = gl.getRenderTarget();
    gl.setRenderTarget(target);
    let p;
    try { p = gl.compileAsync(ref.current, camera, scene); } finally { gl.setRenderTarget(prev); }
    p.catch(() => {}).then(() => target.dispose());
  }, [go, gl, scene, camera]);
  return go ? <group ref={ref}>{children}</group> : null;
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
        <Terrain body={PLANET} detail={110} colorFn={planetColor} />
        {WORLD_A.portals.map((p, i) => <Portal key={i} portal={p} material={TERRAIN_MATERIAL} colorFn={planetColor} />)}
        <Water />
        <Flora body={PLANET} />
        <PlanetGarden />
        <Grass />
        <Marsh />
        <GroundFuzz />
        <Glow />
        {MOONS.map((m) => <Moon key={m.name} moon={m} />)}
        {MOONS.map((m) => <Beam key={m.name} moon={m} />)}
      </Layer>
      <AfterStart>
      <Layer layer={WORLD_B.layer}>
        <Terrain body={PLANET_B} detail={110} colorFn={planetColorB} material={TERRAIN_MATERIAL_B} />
        {WORLD_B.portals.map((p, i) => <Portal key={i} portal={p} material={TERRAIN_MATERIAL_B} colorFn={planetColorB} />)}
        <Water material={WATER_MATERIAL_B} />
        <FloraB />
        <Grass world={WORLD_B} />
        <GroundFuzz world={WORLD_B} />
        {[MOON_B, MOON_B2, MOON_B3].map((m) => <Moon key={m.name} moon={m} />)}
        {[MOON_B, MOON_B2, MOON_B3].map((m) => <Beam key={m.name} moon={m} />)}
        <Debris moon={MOON_B} items={DEBRIS_B} />
      </Layer>
      </AfterStart>
      {!TEST_FLAGS.has('noatmo') && <Atmosphere />}
      {!TEST_FLAGS.has('noedge') && <HorizonGlow />}
      {MARCH_CLOUDS ? <Clouds /> : <PuffClouds />}
    </group>
  );
}
