import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import Flora from './Props.jsx';
import { SATELLITES, SATELLITE_SHAPES, SATELLITE_GEOMETRIES } from './satellites.js';
import Glow from './Glow.jsx';
import Grass from './Grass.jsx';
import IslandPlants from './IslandPlants.jsx';
import Clouds from './Clouds.jsx';
import { GLOW } from './glow.js';
import { zones } from './canopy.js';
import {
  PLANET, MOON, SEA, ATMOSPHERE_THICKNESS,
} from './world.js';
import { shoreType } from './world.js';
import { islandGeometry } from './island.js';
import { ISLAND_TO_MOON } from './world.js';

const C = {
  // Volcanic shores: grey and black sand, darker where wet, a dark seabed under deep water.
  seabed: new THREE.Color('#2c2b2a'),
  wetSand: new THREE.Color('#262524'),
  sand: new THREE.Color('#77746f'),
  sandBlack: new THREE.Color('#33312f'),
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
  // Grey sand drifting into black in patches (no sand on vegetated shores).
  // Sandy ground near the sea (desert running down to the water too) turns to it.
  const shoreSand = Math.max(1 - sm(SEA + 0.6, SEA + 1.6, h), z.arid * (1 - sm(SEA + 1.5, SEA + 3.5, h)));
  out.lerp(C.sand.clone().lerp(C.sandBlack, sm(0.35, 0.7, n2)), shoreSand * (1 - 0.85 * z.veg));
  out.lerp(C.wetSand, 1 - sm(SEA - 0.2, SEA + 0.35, h));
  out.multiplyScalar(1 - 0.22 * (1 - sm(SEA - 0.05, SEA + 0.25, h)) * sm(SEA - 0.6, SEA - 0.05, h)); // damp band at the waterline
  out.lerp(C.seabed, 1 - sm(SEA - 2.5, SEA - 0.3, h));
  // Steep ground is bare rock.
  const rock = sm(0.12, 0.28, slope) * sm(SEA + 0.2, SEA + 1.2, h);
  out.lerp(C.rock.clone().lerp(C.rockDark, n2), rock);
  // Cliff shores: grey rock from below the water up to the cliff top, in rough bands.
  const cliff = shoreType(d).cliff * sm(-2.5, -0.5, h) * (1 - sm(3.0, 4.2, h));
  out.lerp(C.rock.clone().lerp(C.rockDark, 0.3 + 0.5 * n2 + 0.2 * Math.sin(h * 5.3 + n * 4)), cliff);
  // High ground: weathered rock and scree showing through thin grass.
  out.lerp(C.rock.clone().lerp(C.grassDry, 0.35 + 0.3 * n), sm(8, 10.5, h + n * 1.5) * 0.75);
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
    shader.vertexShader = 'varying vec3 vTerrainPos;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n  vTerrainPos = position;',
    );
    shader.fragmentShader = /* glsl */ `varying vec3 vTerrainPos;
float tHash( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
float tNoise( vec3 p ) {
  vec3 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( tHash( i ), tHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( tHash( i + vec3( 0, 1, 0 ) ), tHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( tHash( i + vec3( 0, 0, 1 ) ), tHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( tHash( i + vec3( 0, 1, 1 ) ), tHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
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
      }`,
    );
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
  mat.userData.uniforms = { uTime: { value: 0 }, uSky: { value: new THREE.Color('#9cc3e0') } };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, mat.userData.uniforms);
    shader.fragmentShader = /* glsl */ `uniform float uTime;
uniform vec3 uSky;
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
          float surf = sin( wDepth * 22.0 - uTime * 1.6 + cnpNoise( vPlanetWorld * 0.8 ) * 6.0 ) * 0.5 + 0.5;
          float foam = ( 1.0 - smoothstep( 0.02, 0.45, wDepth ) ) * smoothstep( 0.55, 0.9, surf * cnpNoise( vPlanetWorld * 2.5 + uTime * 0.2 ) * 1.6 );
          foam = max( foam, 1.0 - smoothstep( 0.0, 0.06, wDepth ) );
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.85, 0.9, 0.9 ), foam * 0.6 );
          diffuseColor.a = max( diffuseColor.a, foam * 0.9 );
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
          vec3 nW = normalize( wUp - ( t1 * gx + t2 * gy ) * 0.22 );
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
  return (
    <mesh material={material}>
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
  return (
    <mesh material={material} renderOrder={1}>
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
  });
  return (
    <group ref={ref}>
      <IslandGround />
      <IslandPlants />
    </group>
  );
}

/** Rock satellites: a dozen irregular rock shapes, each instanced, stretched per rock, moved and spun every frame. */
// The orbiting rocks: the planet's procedural ground texture (layered noise: broad patches,
// finer mottling, grain), in shades of grey, worked out in each rock's own space so the pattern
// turns with it. Dark enough not to glare against the night sky, with the noise as a bump.
function makeSatelliteMaterial(noiseScale = 2.2, facetRef = 0.136) {
  // No ground haze: the rocks orbit above it, and the haze would wash them out to pale blobs.
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true, fog: false });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = 'varying vec3 vRockPos;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n  vRockPos = position;',
    );
    shader.fragmentShader = /* glsl */ `varying vec3 vRockPos;
float rHash( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
float rNoise( vec3 p ) {
  vec3 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( rHash( i ), rHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( rHash( i + vec3( 0, 1, 0 ) ), rHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( rHash( i + vec3( 0, 0, 1 ) ), rHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( rHash( i + vec3( 0, 1, 1 ) ), rHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
float rFbm( vec3 p ) { return 0.5 * rNoise( p ) + 0.25 * rNoise( p * 2.03 ) + 0.125 * rNoise( p * 4.07 ) + 0.0625 * rNoise( p * 8.13 ); }
` + shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float rockH;
        {
          vec3 p = vRockPos * ${noiseScale.toFixed(3)};
          float broad = rFbm( p );
          float fine = rFbm( p * 4.0 );
          float grain = rNoise( p * 22.0 );
          rockH = broad * 0.6 + fine * 0.3 + grain * 0.1;
          // The planet's ground colours (linear): rock, with sandy and grassy patches.
          vec3 grey = mix( vec3( 0.13, 0.115, 0.10 ), vec3( 0.20, 0.18, 0.155 ), smoothstep( 0.32, 0.55, broad ) );
          grey = mix( grey, vec3( 0.55, 0.46, 0.27 ), smoothstep( 0.6, 0.78, broad ) * 0.8 );   // sand
          grey = mix( grey, vec3( 0.12, 0.22, 0.06 ), smoothstep( 0.62, 0.8, fine ) * 0.75 );   // grass
          grey *= 0.78 + 0.42 * fine + 0.12 * ( grain - 0.5 );
          // Keep the rock's own facet-to-facet shading (its vertex colours, around facetRef).
          float facet = clamp( dot( diffuseColor.rgb, vec3( 0.3333 ) ) / ${facetRef.toFixed(3)}, 0.7, 1.3 );
          diffuseColor.rgb = grey * facet;
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          // Bump from the same noise, via screen-space derivatives.
          vec3 surfPos = -vViewPosition;
          vec3 sx = dFdx( surfPos ), sy = dFdy( surfPos );
          vec2 dh = vec2( dFdx( rockH ), dFdy( rockH ) ) * 0.9;
          vec3 r1 = cross( sy, normal ), r2 = cross( normal, sx );
          float det = dot( sx, r1 );
          vec3 grad = sign( det ) * ( dh.x * r1 + dh.y * r2 );
          vec3 bumped = abs( det ) * normal - grad;
          if ( dot( bumped, bumped ) > 1e-24 && abs( det ) > 1e-12 ) normal = normalize( bumped );
        }`,
      );
  };
  return mat;
}
const SATELLITE_MATERIAL = makeSatelliteMaterial();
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
      {Array.from({ length: SATELLITE_SHAPES }, (_, i) => <SatelliteShape key={i} shape={i} />)}
      <Clouds />
    </group>
  );
}
