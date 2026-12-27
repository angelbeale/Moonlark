// Fields of grass: tufts of thin blades over the planet's dry land, swaying in the wind.
// The moons' tufts (IslandPlants.jsx), in grassy regions with bare ground between them (user): tall
// in the middle of a region, smaller and smaller toward its border. The wind is done in the vertex shader.
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { addTunnel, updateGrassEnemies, GRASS_PART_GLSL } from './leafSway.js';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PLANET, CRATERS, rng, WORLD_A, SEA } from './world.js';
import { grassPatches, isleGrass, grassChance, grassRegion, STRIDE } from './grassPlaces.js';
import { LIGHT, worldShown } from './quality.js';
import { WATER_SEEN } from './groundColor.js';
import Still from './Still.jsx';

export { grassChance, grassRegion }; // (GroundFuzz.jsx reads grassChance from here)

// Cheap: as on the moons, the grass thins with distance from the camera, every tuft within
// GRASS_FULL metres, falling to GRASS_MIN of them by GRASS_THIN, and none by GRASS_GONE. No tuft
// pops: each has a rank (its place in its patch's list, which is in random order) and, in the
// shader, grows from nothing to full size as the density where it stands rises past its rank. A
// patch draws only its tufts ranked below the density at its nearest point (the rest would be
// shrunk to nothing anyway), and from FAR_SHAPE metres on it draws them with a simpler shape.
const NEAR_K = LIGHT ? 0.7 : 1; // (phones: all of it drawn less far, user)
const GRASS_FULL = 12 * NEAR_K, GRASS_THIN = 46 * NEAR_K, GRASS_GONE = 60 * NEAR_K, GRASS_MIN = 0.12; // m from the camera
/** Where the grass thins out with distance (m): full to [0], mostly gone by [1] (Planet.jsx paints it in from there on). */
export const GRASS_FADE_RANGE = [GRASS_FULL, GRASS_THIN];
const GRASS_FADE = 0.12;
const FAR_SHAPE = 16; // m
const grassDensity = (d) => (GRASS_MIN + (1 - GRASS_MIN) * (1 - THREE.MathUtils.smoothstep(d, GRASS_FULL, GRASS_THIN))) * (1 - THREE.MathUtils.smoothstep(d, GRASS_THIN, GRASS_GONE));

// Island-style tufts (from the floating-island scene): dark at the base, pale straw at the tips.
const BASE = new THREE.Color('#6e5530');
// Up a blade, it's lit mostly as the ground under it is (facing up), only this much by its own angle
// (user 2026-12-22: by day, upright blades only grazed by a high sun were dark against the sunlit ground;
// so they blend in as they do at night).
const BLADE_ANGLE = 0.3;
const ROOT = 0.55; // how far up a blade (of 1) the ground's colour reaches
// (The marsh's: darker toward the ground, from ROOT_DARK of its colour at the root to all of it ROOT_DARK_UP up
// (of 1); its land is dark, and the blades' pale feet stood out against it (user 2026-12-27; reached higher and darker the same day: pale feet still showed).)
const ROOT_DARK = 0.12, ROOT_DARK_UP = 0.8;
// (The marsh's, far off: blades turn to the ground's own colour, lit as the ground is, from MARSH_BLEND_FROM
// of the way out to GRASS_THIN on, so grass growing in at the edge of view doesn't pop out dark (user 2026-12-27).)
const MARSH_BLEND_FROM = 0.45;
// (...to the shade the marsh's ground is painted far off too (Planet.jsx marshFarGLSL): its own colour this much darker,
// as dark as the grass looks; both meet in it, so neither stands out where grass grows in (user 2026-12-27).)
export const MARSH_FAR_TONE = 0.3;
// (The marsh's tufts come into view slowly: each grows from MARSH_GROW_FROM of its size over MARSH_APPEAR of the thinning
// (in rank, wider than GRASS_FADE), and dissolves in as it does, a few dots of it first (user 2026-12-27: too stark on the approach).)
const MARSH_APPEAR = 0.3, MARSH_GROW_FROM = 0.35;
// Its colour all the way up is the ground's under it (user 2026-12-22: green on green ground, not straw),
// a little lighter towards the tip, with only this much of the blade's own colour left in it.
const TIP_LIGHT = 1.35, OWN_COLOUR = 0.1;
const TIP = new THREE.Color('#f2dfa6');
// (The new world's blades: the very green of its ground, root to tip: user.)
const GREEN_BASE = new THREE.Color('#7a8459'), GREEN_TIP = new THREE.Color('#7a8459');
const GRASS_WHITE = ['#ffffff', '#f8f8f8', '#f2f2f2'].map((h) => new THREE.Color(h));
const GRASS_DRY = ['#ffffff', '#f3e9d6', '#e9dcc0', '#fff4dc'].map((h) => new THREE.Color(h));
const GRASS_GREEN = ['#b7c48a', '#a4b47a', '#c5c98e'].map((h) => new THREE.Color(h));
// The marsh world's sawgrass (world.js WORLD_C): olive at the base, pale gold-tan at the tips, some stretches greener.
const MARSH_BASE = new THREE.Color('#948b6e'), MARSH_TIP = new THREE.Color('#b3aa88'); // (the land's colour: user)
const MARSH_LOOK = [new THREE.Color('#ffffff')]; // (all one colour: user)

/** The moons' tuft: nine thin blades fanning out from one spot and curving outward, height 1. far: a simpler one, fewer and wider blades. */
function tuftGeometry(far = false, base = BASE, tip = TIP) {
  const r = rng(3);
  const BLADES = far ? 5 : 9, SEGS = far ? 2 : 4, WIDE = far ? 1.7 : 1;
  const pos = [], col = [], idx = [];
  const c = new THREE.Color();
  for (let b = 0; b < BLADES; b++) {
    const ang = (b / BLADES) * Math.PI * 2 + r() * 0.6;
    const lean = 0.2 + r() * 0.55;
    const h = 0.6 + r() * 0.4;
    const w = (0.025 + r() * 0.015) * WIDE;
    const dx = Math.cos(ang), dz = Math.sin(ang);
    const first = pos.length / 3;
    for (let s = 0; s <= SEGS; s++) {
      const f = s / SEGS;
      const out = Math.sin(lean) * h * f * f + 0.03; // curves outward toward the tip
      const y = Math.cos(lean * f) * h * f;
      const half = w * (1 - f * 0.92);
      const cx = dx * out, cz = dz * out;
      pos.push(cx - dz * half, y, cz + dx * half, cx + dz * half, y, cz - dx * half);
      c.copy(base).lerp(tip, Math.pow(f, 0.7));
      col.push(c.r, c.g, c.b, c.r, c.g, c.b);
    }
    for (let s = 0; s < SEGS; s++) {
      const a = first + s * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals(); // (each blade lit by its own angle, as on the moons)
  return g;
}

/** The grass's material (the marsh's reeds use it too). fade: thin it with distance (see GRASS_FULL;
 * the instances then need an aRank attribute). */
// (The marsh's: a blade standing in water takes the water's colour where it comes out of it, turning to
// its own over WATER_BLEND above the surface: no hard line where it meets the water: user.)
const WATER_BLEND = 0.35; // m
const MARSH_WATER = WATER_SEEN; // (the tea-brown water as it looks: groundColor.js)
export function makeMaterial({ fade = false, water = 0 } = {}) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 1 });
  mat.userData.time = { value: 0 };
  if (fade) mat.customProgramCacheKey = () => 'planet-grass-fade' + (water ? '-water' : '');
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = mat.userData.time;
    addTunnel(shader); // (tufts in the way of the camera lean aside: leafSway.js)
    // (The reeds:) both sides of a blade use the same upward normal (three flips it for back faces by default).
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\n\tnormal = normalize( vNormal );',
    );
    shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      {
        // Wind: gusts rolling across the land; blade tips move most.
        vec3 root = ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
        float gust = sin( uTime * 1.3 + root.x * 0.21 + root.z * 0.17 ) * 0.6
                   + sin( uTime * 2.7 + root.y * 0.43 + root.x * 0.11 ) * 0.3
                   + sin( uTime * 5.1 + root.z * 0.9 ) * 0.1;
        float bend = transformed.y * transformed.y * ${fade ? '0.55' : '1.6'};
        transformed.x += gust * bend * 0.35;
        transformed.z += gust * bend * 0.2;
      }` + (fade ? `
      {
        float d = distance( ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz, cameraPosition );
        float dens = ( ${GRASS_MIN.toFixed(3)} + ${(1 - GRASS_MIN).toFixed(3)} * ( 1.0 - smoothstep( ${GRASS_FULL.toFixed(1)}, ${GRASS_THIN.toFixed(1)}, d ) ) )
                   * ( 1.0 - smoothstep( ${GRASS_THIN.toFixed(1)}, ${GRASS_GONE.toFixed(1)}, d ) );
        ${water ? `vAppear = smoothstep( aRank, aRank + ${MARSH_APPEAR.toFixed(3)}, dens * ${(1 + MARSH_APPEAR).toFixed(3)} );
        transformed *= vAppear > 0.0 ? mix( ${MARSH_GROW_FROM.toFixed(2)}, 1.0, vAppear ) : 0.0;` : `transformed *= smoothstep( aRank, aRank + ${GRASS_FADE.toFixed(3)}, dens * ${(1 + GRASS_FADE).toFixed(3)} );`}
      }` : '') + GRASS_PART_GLSL,
    );
    if (fade) {
      // Rooted in the ground: each blade starts in the colour of the ground under it (aGround), lit as
      // the ground is (facing up), and turns to its own colour and its own angle a little way up.
      shader.vertexShader = 'attribute float aRank;\nattribute vec3 aGround;\nvarying vec3 vGround;\nvarying float vBladeY;\n' + shader.vertexShader
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
	objectNormal = normalize( mix( vec3( 0.0, 1.0, 0.0 ), objectNormal, ${BLADE_ANGLE.toFixed(2)} * smoothstep( 0.0, ${ROOT.toFixed(2)}, position.y ) ) );`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvGround = aGround;\n\tvBladeY = position.y;');
      if (water) shader.vertexShader = 'varying float vAbove;\nvarying float vFar;\nvarying float vAppear;\n' + shader.vertexShader
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
	vFar = smoothstep( ${(GRASS_THIN * MARSH_BLEND_FROM).toFixed(1)}, ${GRASS_THIN.toFixed(1)}, distance( ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz, cameraPosition ) );
	objectNormal = normalize( mix( objectNormal, vec3( 0.0, 1.0, 0.0 ), vFar ) );`)
        .replace('#include <project_vertex>', `#include <project_vertex>
	vAbove = length( ( modelMatrix * instanceMatrix * vec4( transformed, 1.0 ) ).xyz ) - ${water.toFixed(3)};`);
      shader.fragmentShader = 'varying vec3 vGround;\nvarying float vBladeY;\n' + shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
	diffuseColor.rgb = mix( vGround, mix( vGround * ${TIP_LIGHT.toFixed(2)}, diffuseColor.rgb, ${OWN_COLOUR.toFixed(2)} ), smoothstep( 0.0, ${ROOT.toFixed(2)}, vBladeY ) );` + (water ? `
	diffuseColor.rgb = mix( vec3( ${MARSH_WATER.toArray().map((v) => v.toFixed(3)).join(', ')} ), diffuseColor.rgb, smoothstep( -0.05, ${WATER_BLEND.toFixed(2)}, vAbove ) );
	diffuseColor.rgb *= mix( ${ROOT_DARK.toFixed(2)}, 1.0, smoothstep( 0.0, ${ROOT_DARK_UP.toFixed(2)}, vBladeY ) );
	diffuseColor.rgb = mix( diffuseColor.rgb, vGround * ${(1.1 * MARSH_FAR_TONE).toFixed(3)}, vFar );` : ''),
      );
      if (water) shader.fragmentShader = 'varying float vAbove;\nvarying float vFar;\nvarying float vAppear;\n' + shader.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
	if ( fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) >= vAppear ) discard; // (dissolving in: user)`);
    }
  };
  return mat;
}

/* ---------- Craters: no grass grows in a fresh crater or on its dirt ---------- */
const GRASS_PATCHES = [];
const TUFT_DIR = new THREE.Vector3();
const ZERO_SCALE = new THREE.Matrix4().makeScale(0, 0, 0).elements;
function hideGrassIn(p) {
  const arr = p.mesh.instanceMatrix.array;
  let changed = false;
  for (let i = 0; i < p.n; i++) {
    TUFT_DIR.fromArray(p.tufts, i * STRIDE);
    let bare = false;
    for (const c of CRATERS) {
      if (TUFT_DIR.distanceTo(c.dir) * PLANET.radius < c.bare) { bare = true; break; }
    }
    const src = bare ? ZERO_SCALE : p.base.subarray(i * 16, i * 16 + 16);
    if (arr[i * 16] !== src[0] || arr[i * 16 + 5] !== src[5]) changed = true;
    arr.set(src, i * 16);
  }
  if (changed) p.mesh.instanceMatrix.needsUpdate = true;
}
/** Hide (or bring back) the tufts on crater dirt, after a crater is added or removed. */
export function updateGrassForCraters() {
  for (const p of GRASS_PATCHES) hideGrassIn(p);
}

function letGo() { this.array = null; }

/** One patch of grass: its own instanced mesh, so it can be thinned and skipped by distance. */
function GrassPatch({ near, far, material, n, tufts, ground, patchRef, home, marsh, look = home ? 'A' : 'B' }) {
  const ref = useRef();
  // Each tuft's rank: its place in the (random) list. Both shapes (the blades themselves are shared by every patch).
  const shapes = useMemo(() => {
    const rank = new THREE.InstancedBufferAttribute(Float32Array.from({ length: n }, (_, i) => i / n), 1);
    // The ground's colour under each tuft (grassPlaces.js).
    const groundAttr = new THREE.InstancedBufferAttribute(ground, 3);
    return [near, far].map((base) => {
      const g = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(base.attributes)) g.setAttribute(name, a);
      g.setIndex(base.index);
      g.setAttribute('aRank', rank);
      g.setAttribute('aGround', groundAttr);
      return g;
    });
  }, [near, far, n, ground]);
  useLayoutEffect(() => {
    const mesh = ref.current;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const twist = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const c = new THREE.Color();
    const Y = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const o = i * STRIDE, h = tufts[o + 3], scale = tufts[o + 4];
      d.fromArray(tufts, o);
      q.setFromUnitVectors(Y, d).multiply(twist.setFromAxisAngle(Y, tufts[o + 5]));
      pos.copy(d).multiplyScalar(PLANET.radius + h - 0.03);
      sc.set(scale * 0.8, scale, scale * 0.8);
      mesh.setMatrixAt(i, m.compose(pos, q, sc));
      // As on the island: pale straw on open ground, greener where the trees grow.
      const list = marsh ? MARSH_LOOK : look !== 'A' ? GRASS_WHITE : tufts[o + 7] > 0.4 ? GRASS_GREEN : GRASS_DRY;
      mesh.setColorAt(i, c.copy(list[Math.floor(tufts[o + 6] * list.length)]));
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.matrixAutoUpdate = false; // (it never moves)
    mesh.userData.shapes = shapes;
    patchRef(mesh);
    if (!home) {
      // (Only this world's grass changes later (craters): the other worlds' copies are let go once
      // they're on the graphics card, the marsh's alone some 50 MB (phones ran out of memory).)
      mesh.instanceMatrix.onUpload(letGo);
      mesh.instanceColor.onUpload(letGo);
      return;
    }
    const entry = { mesh, n, tufts, base: mesh.instanceMatrix.array.slice() };
    GRASS_PATCHES.push(entry);
    hideGrassIn(entry);
    return () => GRASS_PATCHES.splice(GRASS_PATCHES.indexOf(entry), 1);
  }, [n, tufts, shapes, patchRef, home, marsh, look]);
  return <instancedMesh ref={ref} args={[shapes[0], material, n]} raycast={() => null} />;
}

const NO_GRASS = new URLSearchParams(location.search).has('nograss'); // for measuring its cost
const STAGGER = 25;

/** A world's grass (world.js WORLD_A, or the new world's); or (isle) its islands' grass dressed in another world's look ('A', 'B', 'C'). */
export default function Grass({ world = WORLD_A, isle = null }) {
  const home = world === WORLD_A;
  if (NO_GRASS) return null;
  // (The new world's blades: the first moon's clearing green, base to tip: user.)
  const look = isle ?? world.key;
  const marsh = look === 'C';
  const [base, tip] = look === 'A' ? [BASE, TIP] : marsh ? [MARSH_BASE, MARSH_TIP] : [GREEN_BASE, GREEN_TIP];
  const near = useMemo(() => tuftGeometry(false, base, tip), [base, tip]), far = useMemo(() => tuftGeometry(true, base, tip), [base, tip]);
  const material = useMemo(() => makeMaterial({ fade: true, water: marsh ? PLANET.radius + SEA : 0 }), [marsh]);
  // Group the tufts into patches by direction.
  const patches = useMemo(() => {
    return (isle ? isleGrass(world, isle) : grassPatches(world)).map(({ n, tufts, ground }) => {
      const centre = new THREE.Vector3(), v = new THREE.Vector3();
      for (let i = 0; i < n; i++) centre.addScaledVector(v.fromArray(tufts, i * STRIDE), PLANET.radius + tufts[i * STRIDE + 3]);
      centre.divideScalar(n);
      let radius = 0;
      for (let i = 0; i < n; i++) radius = Math.max(radius, v.fromArray(tufts, i * STRIDE).multiplyScalar(PLANET.radius + tufts[i * STRIDE + 3]).distanceTo(centre) + tufts[i * STRIDE + 4]);
      return { n, tufts, ground, centre, radius };
    });
  }, [world, isle]);
  const meshes = useRef([]);
  const tick = useRef(0);
  const setters = useMemo(() => patches.map((_, i) => (m) => (meshes.current[i] = m)), [patches]);
  // (The marsh's, everywhere: put up STAGGER patches a frame, not all at once (a 2 s freeze on a phone).)
  const [shown, setShown] = useState(marsh && !isle ? 0 : Infinity);
  useFrame(() => { if (shown < patches.length) setShown((n) => n + STAGGER); });

  useFrame(({ clock, camera }, dt) => {
    if (home && !isle) updateGrassEnemies(Math.min(dt, 0.1), camera.position);
    material.userData.time.value = clock.elapsedTime;
    // (Its world not on the screen: left as it is. On it, half its patches thinned for their distance each
    // frame, by turns (2026-12-26, speed).)
    if (!worldShown(world)) return;
    const half = ++tick.current & 1;
    patches.forEach((p, i) => {
      const mesh = meshes.current[i];
      if (!mesh || (i & 1) !== half) return;
      const d = Math.max(0, camera.position.distanceTo(p.centre) - p.radius); // (its nearest point)
      const k = Math.min(1, grassDensity(d) * (1 + GRASS_FADE));
      mesh.count = Math.min(p.n, Math.ceil(p.n * k));
      mesh.visible = mesh.count > 0;
      mesh.geometry = mesh.userData.shapes[d > FAR_SHAPE ? 1 : 0];
    });
  });

  return <Still>{patches.slice(0, shown).map((p, i) => <GrassPatch key={i} near={near} far={far} material={material} n={p.n} tufts={p.tufts} ground={p.ground} patchRef={setters[i]} home={home} marsh={marsh} look={look} />)}</Still>;
}
