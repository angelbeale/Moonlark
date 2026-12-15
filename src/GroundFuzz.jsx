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
import { PLANET, SEA } from './world.js';
import { PLANET_TERRAIN } from './Planet.jsx';
import { grassChance } from './Grass.jsx';

const LAYERS = 8;
const HEIGHT = 0.12; // m: the fuzz's full height
const CELLS = 9; // ground patches: the planet cut into a CELLS³ grid of direction cells (~11 m across)
const FADE_START = 12; // m from the camera: upper layers start to drop away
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

function makeMaterial() {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const uniforms = { uTime: { value: 0 } };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = /* glsl */ `attribute float fuzz;
uniform float uTime;
varying vec3 vFzBase;
varying float vFzLayer;
varying float vFzWeight;
varying float vFzDist;
` + shader.vertexShader.replace(
      '#include <begin_vertex>',
      /* glsl */ `#include <begin_vertex>
      {
        float layer = ( float( gl_InstanceID ) + 1.0 ) / ${LAYERS.toFixed(1)};
        vFzBase = position;
        vFzLayer = layer;
        vFzWeight = fuzz;
        transformed += normal * ( ${HEIGHT} * layer * fuzz );
        // Wind: the tips lean with the same gusts as the grass.
        float gust = sin( uTime * 1.3 + position.x * 0.21 + position.z * 0.17 ) * 0.6
                   + sin( uTime * 2.7 + position.y * 0.43 + position.x * 0.11 ) * 0.3;
        vec3 side = normalize( cross( normal, vec3( 0.31, 0.95, 0.17 ) ) );
        transformed += side * gust * 0.03 * layer * layer * fuzz;
        vFzDist = distance( ( modelMatrix * vec4( transformed, 1.0 ) ).xyz, cameraPosition );
      }`,
    );
    shader.fragmentShader = /* glsl */ `varying vec3 vFzBase;
varying float vFzLayer;
varying float vFzWeight;
varying float vFzDist;
float fzHash( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
` + shader.fragmentShader.replace(
      '#include <color_fragment>',
      /* glsl */ `#include <color_fragment>
      {
        // Upper layers drop away with distance, and the whole fur where there's little of it.
        float reach = vFzWeight * ( 1.0 - smoothstep( ${FADE_START.toFixed(1)}, ${FADE_END.toFixed(1)}, vFzDist ) );
        if ( vFzLayer > reach ) discard;
        // One strand per small cell of the ground (about 3 cm): a random spot in the cell, a random
        // height and thickness; each layer keeps the strand's cross-section, thinner further up.
        vec3 q = vFzBase * 32.0;
        vec3 cell = floor( q );
        vec3 spot = vec3( fzHash( cell ), fzHash( cell + 17.1 ), fzHash( cell + 31.7 ) ) * 0.6 + 0.2;
        float tall = 0.45 + 0.55 * fzHash( cell + 5.3 );
        float t = vFzLayer / tall;
        if ( t > 1.0 ) discard;
        float radius = ( 0.42 + 0.25 * fzHash( cell + 9.7 ) ) * ( 1.0 - 0.8 * t * t );
        if ( length( fract( q ) - spot ) > radius ) discard;
        // A little darker down in the fur, paler and straw-coloured at the tips; each strand its own shade.
        float shade = fzHash( cell + 2.9 );
        diffuseColor.rgb *= mix( 0.82, 1.15, vFzLayer ) * ( 0.9 + 0.2 * shade );
        diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 1.1, 1.07, 0.85 ), t * shade );
      }`,
    );
  };
  return mat;
}

export default function GroundFuzz() {
  const material = useMemo(makeMaterial, []);
  const patches = useMemo(() => {
    const geo = PLANET_TERRAIN.geometry;
    if (NO_FUZZ || !geo || !geo.index) return [];
    const fuzz = new THREE.BufferAttribute(fuzzWeights(geo), 1);
    const pos = geo.attributes.position, idx = geo.index.array;
    // Triangles with any fuzz, grouped into patches by direction.
    const groups = new Map();
    const a = new THREE.Vector3();
    for (let t = 0; t < idx.length; t += 3) {
      const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
      if (Math.max(fuzz.array[i0], fuzz.array[i1], fuzz.array[i2]) < 0.03) continue;
      a.fromBufferAttribute(pos, i0).normalize();
      const key = `${Math.round(a.x * CELLS)},${Math.round(a.y * CELLS)},${Math.round(a.z * CELLS)}`;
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
      g.instanceCount = LAYERS;
      // Bounds of this patch alone (the shared attribute covers the whole planet).
      const centre = new THREE.Vector3();
      for (const i of tri) centre.add(v.fromBufferAttribute(pos, i));
      centre.divideScalar(tri.length);
      let radius = 0;
      for (const i of tri) radius = Math.max(radius, v.fromBufferAttribute(pos, i).distanceTo(centre));
      g.boundingSphere = new THREE.Sphere(centre, radius + HEIGHT + 0.5);
      out.push(g);
    }
    return out;
  }, []);

  const refs = useRef([]);
  useFrame(({ camera }, dt) => {
    material.userData.uniforms.uTime.value += dt;
    for (let i = 0; i < patches.length; i++) {
      const mesh = refs.current[i];
      if (!mesh) continue;
      const s = patches[i].boundingSphere;
      mesh.visible = camera.position.distanceTo(s.center) - s.radius < FADE_END;
    }
  });

  return patches.map((g, i) => <mesh key={i} ref={(m) => (refs.current[i] = m)} geometry={g} material={material} raycast={() => null} />);
}
