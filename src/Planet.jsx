import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import Flora from './Props.jsx';
import { SATELLITES, SATELLITE_SHAPES, SATELLITE_GEOMETRIES } from './satellites.js';
import Glow from './Glow.jsx';
import Grass from './Grass.jsx';
import IslandPlants from './IslandPlants.jsx';
import Beam from './Beam.jsx';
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
import { WAKE_GLSL, wakePlanet } from './wake.js';
import { islandGeometry } from './island.js';
import { ISLAND_TO_MOON } from './world.js';

const C = {
  // Volcanic shores: grey and black sand, darker where wet, a dark seabed under deep water.
  seabed: new THREE.Color('#2c2b2a'),
  wetSand: new THREE.Color('#3a3835'),
  sand: new THREE.Color('#827e77'),
  grass: new THREE.Color('#5f8743'),
  grassDry: new THREE.Color('#9b9a64'),
  forest: new THREE.Color('#3e6235'),
  rock: new THREE.Color('#77706a'),
  rockDark: new THREE.Color('#57524d'),
  // Zones (from the floating island): meadow under the planting, pale walkways, arid sand.
  meadow: new THREE.Color('#76803f'),
  path: new THREE.Color('#e6d9bb'),
  desert: new THREE.Color('#d8c18c'),
  desertDark: new THREE.Color('#b99d6c'),
  moonLow: new THREE.Color('#4a4a4f'),
  moonMid: new THREE.Color('#626267'),
  moonHigh: new THREE.Color('#7a7a7f'),
};

const sm = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);

/** Cheap smooth noise from a direction, for colour variation (0..1). */
const colorNoise = (d, f) =>
  0.5 + 0.25 * Math.sin(d.x * f + 1.3) * Math.cos(d.y * f * 1.1 + 0.7) + 0.25 * Math.sin(d.z * f * 0.9 + d.x * f * 0.5);

/** Bare rock and sparse ground at the last point coloured (for the terrain's close-up detail). */
const GROUND = { rock: 0, bare: 0 };

/** Planet ground colour from height, slope (0 flat … 1 cliff) and position. */
function planetColor(out, h, slope, d) {
  const n = colorNoise(d, 23);
  const n2 = colorNoise(d, 61);
  // Vegetation: lush in the lowlands, drier higher up, patches of darker forest floor.
  out.copy(C.grass).lerp(C.forest, sm(0.45, 0.75, n) * 0.8).lerp(C.grassDry, sm(4, 8, h) * 0.7 + n2 * 0.15);
  // Zones: meadow green under the planting, sand on arid ground, pale bare walkways.
  const z = zones(d);
  out.lerp(C.meadow, z.green * 0.6);
  out.lerp(C.desert.clone().lerp(C.desertDark, n2), z.arid * 0.9);
  out.lerp(C.path, z.path * 0.9);
  // Beaches and the seabed.
  // Grey sand (no sand on vegetated shores).
  // Sandy ground near the sea (desert running down to the water too) turns to it.
  const shoreSand = Math.max(1 - sm(SEA + 0.6, SEA + 1.6, h), z.arid * (1 - sm(SEA + 1.5, SEA + 3.5, h)));
  out.lerp(C.sand.clone().multiplyScalar(0.9 + 0.2 * n2), shoreSand * (1 - 0.85 * z.veg)); // grey sand, a little patchy (no black)
  out.lerp(C.wetSand, 1 - sm(SEA - 0.2, SEA + 0.35, h));
  out.multiplyScalar(1 - 0.22 * (1 - sm(SEA - 0.05, SEA + 0.25, h)) * sm(SEA - 0.6, SEA - 0.05, h)); // damp band at the waterline
  out.lerp(C.seabed, 1 - sm(SEA - 2.5, SEA - 0.3, h));
  // Steep ground is bare rock.
  const rock = sm(0.12, 0.28, slope) * sm(SEA + 0.2, SEA + 1.2, h);
  out.lerp(C.rock.clone().lerp(C.rockDark, n2), rock);
  // Cliff shores: grey rock from below the water up to the cliff top, in rough bands.
  const cliff = shoreType(d).cliff * sm(-2.5, -0.5, h) * Math.max(sm(0.1, 0.3, slope), 1 - sm(0.8, 2.0, h)); // on the steep faces, grass on ledges and tops
  out.lerp(C.rock.clone().lerp(C.rockDark, 0.3 + 0.5 * n2 + 0.2 * Math.sin(h * 5.3 + n * 4)), cliff);
  // High ground: weathered rock and scree showing through thin grass.
  const high = sm(8, 10.5, h + n * 1.5) * 0.75;
  out.lerp(C.rock.clone().lerp(C.grassDry, 0.35 + 0.3 * n), high);
  // For the close-up detail: bare rock on the steep faces, cliffs and high ground; sparse ground
  // wherever the land isn't densely planted (not under water, nor on the beaches).
  const land = sm(SEA + 0.4, SEA + 1.2, h) * (1 - shoreSand);
  GROUND.rock = Math.max(rock, cliff, high * 0.8);
  GROUND.bare = (1 - 0.85 * z.green) * land * (1 - GROUND.rock);
  return out;
}

/** Moon ground, in the planet's colours: grass and dry grass with sandy stretches, green meadow
 *  under its vegetation clusters, rock on the steep slopes. */
// The planet's ground texture; no haze (the moon is far off and the haze would wash it pale).
const MOON_MATERIAL = makeTerrainMaterial({ fog: false });

/** Terrain material: vertex colours broken up with layered noise (patchy grass, grainy rock). */
function makeTerrainMaterial(extra = {}) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, ...extra });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute vec2 aGround;\nvarying vec2 vGround;\nvarying vec3 vTerrainPos;\nvarying vec3 vObjN;\nvarying vec3 vNX;\nvarying vec3 vNY;\nvarying vec3 vNZ;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n  vTerrainPos = position;\n  vGround = aGround;\n  vObjN = objectNormal;\n  vNX = normalMatrix[0]; vNY = normalMatrix[1]; vNZ = normalMatrix[2];',
    );
    shader.fragmentShader = /* glsl */ `varying vec3 vTerrainPos;
varying vec2 vGround; // x: bare rock, y: sparse ground (see the colour functions)
varying vec3 vObjN;
varying vec3 vNX;
varying vec3 vNY;
varying vec3 vNZ;
float tHash( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
vec3 tHash3( vec3 p ) {
  p = vec3( dot( p, vec3( 127.1, 311.7, 74.7 ) ), dot( p, vec3( 269.5, 183.3, 246.1 ) ), dot( p, vec3( 113.5, 271.9, 124.6 ) ) );
  return fract( sin( p ) * 43758.5453 );
}
float tNoise( vec3 p ) {
  vec3 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( tHash( i ), tHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( tHash( i + vec3( 0, 1, 0 ) ), tHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( tHash( i + vec3( 0, 0, 1 ) ), tHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( tHash( i + vec3( 0, 1, 1 ) ), tHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
float tFbm( vec3 p ) { return 0.5 * tNoise( p ) + 0.25 * tNoise( p * 2.03 ) + 0.125 * tNoise( p * 4.07 ) + 0.0625 * tNoise( p * 8.13 ); }
// Cells (Worley): x the distance to the nearest cell point, y to the second nearest (y - x is
// small along the borders: the cracks), z the nearest cell's id (0..1). rel: from that point.
vec3 tCells( vec3 p, out vec3 rel ) {
  vec3 i = floor( p ), f = fract( p );
  float d1 = 9.0, d2 = 9.0, id = 0.0;
  rel = vec3( 0.0 );
  for ( int z = -1; z <= 1; z++ ) for ( int y = -1; y <= 1; y++ ) for ( int x = -1; x <= 1; x++ ) {
    vec3 g = vec3( float( x ), float( y ), float( z ) );
    vec3 r = g + tHash3( i + g ) - f;
    float d = dot( r, r );
    if ( d < d1 ) { d2 = d1; d1 = d; id = tHash( i + g + 0.37 ); rel = -r; }
    else if ( d < d2 ) d2 = d;
  }
  return vec3( sqrt( d1 ), sqrt( d2 ), id );
}
` + shader.fragmentShader
      .replace('void main() {', 'void main() {\n  float tDetail = 0.0, tGroundH = 0.0, tFacetAmt = 0.0;\n  vec3 tFacet = vec3( 0.0 );')
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        float broad = tFbm( vTerrainPos * 0.18 );
        float fine = tFbm( vTerrainPos * 1.7 );
        float grain = tNoise( vTerrainPos * 9.0 );
        diffuseColor.rgb *= 0.72 + 0.42 * broad + 0.18 * ( fine - 0.5 ) + 0.08 * ( grain - 0.5 );
        diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 1.06, 1.0, 0.88 ), smoothstep( 0.55, 0.8, broad ) ); // sun-bleached patches
      }
      // Close-up ground detail, fading out with distance (far off it would only shimmer).
      // Bare rock breaks into slabs: each tilted its own way (so the sun lights some faces and
      // shades others), dark cracks between them and finer fractures within, pale and lichened
      // stone. Sparse ground is a patchwork of moss, dry grass and bare soil with small stones
      // scattered over it, and rock showing through in places.
      tDetail = ( 1.0 - smoothstep( 60.0, 150.0, length( vViewPosition ) ) ) * step( 0.01, vGround.x + vGround.y );
      if ( tDetail > 0.0 ) {
        vec3 p = vTerrainPos;
        float outcrop = smoothstep( 0.58, 0.7, tFbm( p * 0.22 + 2.0 ) ) * vGround.y;
        float rockAmt = max( vGround.x, outcrop );
        vec3 rel3;
        // Rock: chiselled facets. Big irregular cells (their space warped by noise), each a flat
        // face tipped its own way: the sun lights some and leaves others in shadow, crisp at their
        // edges like split stone. Grass grows on the faces that look up; dark joints here and there.
        vec3 warp = vec3( tNoise( p * 0.25 ), tNoise( p * 0.25 + 7.1 ), tNoise( p * 0.25 + 13.7 ) ) - 0.5;
        vec3 q = p + warp * 2.0;
        vec3 relF;
        vec3 fc = tCells( q / 2.1, relF );
        vec3 tilt = ( tHash3( vec3( fc.z * 57.3, fc.z * 13.1, 7.0 ) ) - 0.5 ) * 1.05;
        vec3 facetN = normalize( normalize( vObjN ) + tilt );
        float upness = dot( facetN, normalize( p ) );
        float edgeF = fc.y - fc.x;
        float joint = ( 1.0 - smoothstep( 0.01, 0.045, edgeF ) ) * smoothstep( 0.5, 0.68, tNoise( p * 0.4 + 3.3 ) );
        float lichen = smoothstep( 0.55, 0.75, tFbm( p * 0.9 + 5.0 ) );
        vec3 stoneCol = mix( diffuseColor.rgb, mix( vec3( 0.52, 0.5, 0.46 ), vec3( 0.8, 0.77, 0.7 ), fc.z ), 0.55 );
        stoneCol *= 0.88 + 0.24 * tNoise( p * 2.2 );
        stoneCol = mix( stoneCol, vec3( 0.58, 0.56, 0.32 ), lichen * 0.35 );
        stoneCol = mix( stoneCol, vec3( 0.15, 0.17, 0.11 ), joint * 0.75 );
        float fr = 1.0 - smoothstep( 0.78, 0.92, upness ); // (for the grass cover below: low on up-facing faces)
        float rockH = 0.0;
        tFacet = mat3( vNX, vNY, vNZ ) * tilt;
        // Sparse ground.
        float m = tFbm( p * 0.6 + 11.0 );
        vec3 g = mix( diffuseColor.rgb, vec3( 0.27, 0.4, 0.16 ), smoothstep( 0.5, 0.7, m ) * 0.55 ); // moss
        g = mix( g, vec3( 0.66, 0.57, 0.33 ), smoothstep( 0.42, 0.25, m ) * 0.5 ); // dry grass
        g = mix( g, vec3( 0.44, 0.37, 0.27 ), smoothstep( 0.6, 0.78, tFbm( p * 1.3 - 4.0 ) ) * 0.55 ); // bare soil
        g *= 0.82 + 0.36 * tNoise( p * 7.0 ); // tufts
        // Stones: a few cells hold one, of its own size, rounded.
        vec3 st = tCells( p / 0.9 + 17.0, rel3 );
        float sr = 0.12 + 0.16 * fract( st.z * 7.3 );
        float stone = step( 0.82, st.z ) * ( 1.0 - smoothstep( sr * 0.6, sr, st.x ) );
        g = mix( g, vec3( 0.6, 0.58, 0.53 ) * ( 0.7 + 0.45 * fract( st.z * 3.1 ) ), stone );
        float groundH = step( 0.82, st.z ) * sr * 0.6 * ( 1.0 - smoothstep( 0.0, sr, st.x ) ) * ( 1.0 - smoothstep( sr * 0.6, sr, st.x ) );
        // Where the rock isn't sheer, grass and moss cover the lower blocks: the high ones poke out.
        float covered = ( 1.0 - fr ) * ( 1.0 - smoothstep( 0.6, 0.95, vGround.x ) ); // up-facing faces, where the rock isn't sheer
        rockAmt *= 1.0 - covered;
        vec3 detailed = mix( mix( diffuseColor.rgb, g, max( vGround.y, covered * vGround.x ) ), stoneCol, rockAmt );
        diffuseColor.rgb = mix( diffuseColor.rgb, detailed, tDetail );
        tGroundH = groundH * vGround.y * ( 1.0 - rockAmt );
        tFacetAmt = rockAmt * tDetail;
      }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      // Rock facets: the normal tipped by the facet's own tilt.
      if ( tFacetAmt > 0.0 ) normal = normalize( normal + tFacet * tFacetAmt );
      {
        // Bump from the detail's height (three.js's perturbNormalArb, written out). Derivatives
        // outside any branch; a degenerate result keeps the plain normal (a NaN would black the
        // screen through the bloom).
        vec3 dpdx = dFdx( -vViewPosition ), dpdy = dFdy( -vViewPosition );
        float hx = dFdx( tGroundH ), hy = dFdy( tGroundH );
        vec3 r1 = cross( dpdy, normal ), r2 = cross( normal, dpdx );
        float det = dot( dpdx, r1 );
        vec3 grad = sign( det ) * ( hx * r1 + hy * r2 );
        vec3 bumped = abs( det ) * normal - grad * tDetail * 0.7;
        float bl = length( bumped );
        if ( bl > 1e-9 && tDetail > 0.0 ) normal = bumped / bl;
      }`);
  };
  return mat;
}
const TERRAIN_MATERIAL = makeTerrainMaterial();

/** Smooth-shaded terrain for a body: a displaced, vertex-coloured icosphere. */
/** The planet's terrain geometry, for craters to dent. */
export const PLANET_TERRAIN = { geometry: null, baseR: null };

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
    const ground = new Float32Array(pos.count * 2);
    const n = new THREE.Vector3();
    const col = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).normalize();
      n.fromBufferAttribute(normals, i);
      const slope = 1 - Math.max(0, n.dot(v));
      GROUND.rock = GROUND.bare = 0;
      colorFn(col, heights[i], slope, v).toArray(colors, i * 3);
      ground[i * 2] = GROUND.rock;
      ground[i * 2 + 1] = GROUND.bare;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aGround', new THREE.BufferAttribute(ground, 2));
    geo.computeBoundingSphere();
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
function makeWaterMaterial() {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.06, metalness: 0, transparent: true, side: THREE.DoubleSide, depthWrite: false });
  mat.userData.uniforms = { uTime: { value: 0 }, uSky: { value: new THREE.Color('#9cc3e0') }, uWake: { value: wakePlanet } };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, mat.userData.uniforms);
    shader.fragmentShader = /* glsl */ `uniform float uTime;
uniform vec3 uSky;
${WAKE_GLSL}
` + shader.fragmentShader.replace('#include <lights_pars_begin>', `#include <lights_pars_begin>
float wRipple( vec3 p ) {
  return cnpNoise( p * 0.55 + vec3( uTime * 0.25, 0.0, uTime * 0.18 ) ) * 0.6
       + cnpNoise( p * 1.7 - vec3( uTime * 0.3, uTime * 0.21, 0.0 ) ) * 0.3
       + cnpNoise( p * 4.3 + vec3( 0.0, uTime * 0.5, uTime * 0.4 ) ) * 0.1;
}
`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 wUp = normalize( vPlanetWorld );
        float wDepth = max( 0.0, -cnpHeight( wUp ) ); // sea level is 0
        float wCosV = dot( wUp, normalize( cameraPosition - vPlanetWorld ) ); // 1 looking straight down, 0 grazing
        {
          // Open ocean, not a lagoon: dark slate-green over the black sand, falling away fast to
          // near-black blue (deep water swallows the light; only a little blue comes back).
          vec3 shallow = vec3( 0.05, 0.13, 0.13 );
          vec3 mid = vec3( 0.015, 0.055, 0.075 );
          vec3 deep = vec3( 0.003, 0.014, 0.03 );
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
          float fDepth = min( wDepth, wakeDepth( vPlanetWorld, false, 0.5 ) );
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
          float e = 0.12;
          float h0 = wRipple( vPlanetWorld );
          float gx = ( wRipple( vPlanetWorld + t1 * e ) - h0 ) / e;
          float gy = ( wRipple( vPlanetWorld + t2 * e ) - h0 ) / e;
          // Calmer with distance: far off, the ripples are smaller than a pixel and their pattern
          // would show as a regular weave.
          float wFar = 1.0 - 0.85 * smoothstep( 30.0, 140.0, length( vViewPosition ) );
          vec3 nW = normalize( wUp - ( t1 * gx + t2 * gy ) * 0.22 * wFar );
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
          outgoingLight = mix( outgoingLight, uSky, clamp( 0.04 + 0.96 * fres, 0.0, 1.0 ) * 0.75 * above );
          diffuseColor.a = mix( diffuseColor.a, 1.0, fres * above );
        }
        #include <opaque_fragment>`,
      );
  };
  return mat;
}
const WATER_MATERIAL = makeWaterMaterial();

function Water() {
  const { scene } = useThree();
  useFrame((_, dt) => {
    const u = WATER_MATERIAL.userData.uniforms;
    u.uTime.value += dt;
    if (scene.fog) u.uSky.value.copy(scene.fog.color);
  });
  return (
    <mesh material={WATER_MATERIAL}>
      <sphereGeometry args={[PLANET.radius + SEA, 256, 160]} />
    </mesh>
  );
}

// The atmosphere's glow seen from space. Worked out from each view ray (how close it passes to
// the planet's center), not from the shell's surface normals: it fades to nothing at the shell's
// outline, so the shell's edge-on triangles there can't shimmer as the camera moves.
function Atmosphere() {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uPlanetR: { value: PLANET.radius },
          uAtmoR: { value: PLANET.radius + ATMOSPHERE_THICKNESS },
        },
        vertexShader: `
          varying vec3 vWorld;
          void main() {
            vec4 w = modelMatrix * vec4(position, 1.0);
            vWorld = w.xyz;
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: `
          uniform float uPlanetR; uniform float uAtmoR;
          varying vec3 vWorld;
          void main() {
            vec3 dir = normalize(vWorld - cameraPosition);
            float b = dot(-cameraPosition, dir);                        // along the ray to closest approach
            float d = sqrt(max(dot(cameraPosition, cameraPosition) - b * b, 0.0)); // miss distance from the center
            float glow = d > uPlanetR
              ? pow(clamp(1.0 - (d - uPlanetR) / (uAtmoR - uPlanetR), 0.0, 1.0), 3.0) // halo: 0 at the outline
              : pow(d / uPlanetR, 6.0);                                    // a thin rim over the planet's edge
            glow *= 0.8 * smoothstep(uAtmoR, uAtmoR + 40.0, length(cameraPosition)); // fades in as you leave the air
            gl_FragColor = vec4(pow(vec3(0.45, 0.72, 1.0) * glow, vec3(2.2)), glow); // display → linear colour
          }`,
      }),
    [],
  );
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
        },
        vertexShader: `
          varying vec3 vWorld;
          void main() {
            vec4 w = modelMatrix * vec4(position, 1.0);
            vWorld = w.xyz;
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: `
          uniform float uPlanetR, uShellR, uH, uNight;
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
            gl_FragColor = vec4(vec3(0.2, 0.55, 1.0) * glow, 1.0); // linear colour
          }`,
      }),
    [],
  );
  useFrame(() => { material.uniforms.uNight.value = GLOW.night; });
  // Drawn after the sea (0) but before the clouds (1), so the clouds cover it: it is the air near
  // the ground, below them (drawn after them, its blue washed the clouds out near the horizon).
  return (
    <mesh material={material} renderOrder={0.5}>
      <sphereGeometry args={[PLANET.radius + EDGE_SHELL, 96, 64]} />
    </mesh>
  );
}

/** The island moon's ground: the BLDG study island (see island.js), its planted top toward the planet. */
function IslandGround() {
  const geometry = useMemo(() => {
    const g = islandGeometry().applyMatrix4(ISLAND_TO_MOON);
    g.computeBoundingSphere();
    return g;
  }, []);
  return <mesh geometry={geometry} material={MOON_MATERIAL} />;
}

/** The moon (the floating island) and everything on it, carried along its orbit every frame. */
function Moon() {
  const ref = useRef();
  useFrame(() => {
    ref.current.position.copy(MOON.center);
    ref.current.quaternion.copy(MOON.quat);
    if (window.__moonGroup !== ref.current && new URLSearchParams(location.search).has('debug')) window.__moonGroup = ref.current; // (for tests)
  });
  return (
    <group ref={ref}>
      <IslandGround />
      <IslandPlants />
    </group>
  );
}

// The rock satellites: drawn like the planet's own stones (Props.jsx), whose vertex colours carry
// the grey, the darker crevices and the moss.
const SATELLITE_MATERIAL = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
/** Rock satellites: a dozen irregular rock shapes, each instanced, stretched per rock, moved and spun every frame. */
function SatelliteShape({ shape }) {
  const ref = useRef();
  const items = useMemo(() => SATELLITES.filter((s) => s.shape === shape), [shape]);
  const geometry = SATELLITE_GEOMETRIES[shape];
  const m = useMemo(() => new THREE.Matrix4(), []);
  useFrame(() => {
    const mesh = ref.current;
    items.forEach((s, i) => mesh.setMatrixAt(i, m.compose(s.pos, s.quat, s.scale)));
    mesh.instanceMatrix.needsUpdate = true;
  });
  if (!items.length) return null;
  return <instancedMesh ref={ref} args={[geometry, SATELLITE_MATERIAL, items.length]} frustumCulled={false} />;
}

export default function World() {
  return (
    <group>
      <Terrain body={PLANET} detail={110} colorFn={planetColor} />
      <Water />
      <Atmosphere />
      <HorizonGlow />
      <Flora body={PLANET} />
      <Grass />
      <Glow />
      <Moon />
      <Beam />
      {Array.from({ length: SATELLITE_SHAPES }, (_, i) => <SatelliteShape key={i} shape={i} />)}
      {MARCH_CLOUDS ? <Clouds /> : <PuffClouds />}
    </group>
  );
}
