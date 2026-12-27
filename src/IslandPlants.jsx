// Everything growing on the island moon, drawn the way the BLDG study draws it (BLDG
// src/island/Island.jsx): instanced grass tufts, merged trees and twiggy bushes, shrubs made of
// leaf cards, yellow blossom, a boulder (the planet's kind); plus the pond's water. Built in the study's units and
// scaled up with the island, so it all keeps the study's proportions. Goes inside the moon's group
// (each moon its own: the second moon's island has two small ponds and no path).
import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { rock, islandRockShape, PEBBLE_SHAPE } from './Props.jsx';
import { rng, ISLAND_SCALE } from './island.js';
import { islandPlants, buildTrees, buildCardCloud, PLANT_SIZE, SHRUB } from './islandPlants.js';
import { leafTexture } from './islandTree.js';
import { compactCards, freeOnUpload } from './compact.js';
import { MOON } from './world.js';
import { LIGHT } from './quality.js';
import { wind, addLeafSway, addTunnel, GRASS_PART_GLSL } from './leafSway.js';
import { WAKE_GLSL, wakeFor } from './wake.js';


// Study units (island frame) to a moon's frame.
const studyToMoon = (moon) => new THREE.Matrix4()
  .copy(moon.toMoon)
  .multiply(new THREE.Matrix4().makeTranslation(0, moon.island.OFFSET_Y, 0))
  .multiply(new THREE.Matrix4().makeScale(ISLAND_SCALE, ISLAND_SCALE, ISLAND_SCALE));

// A grass tuft: thin curved blades fanning out from one spot, dark at the base, pale straw at the
// tips. Height 1; scaled per instance.
const ROOT = 0.55; // how far up a blade (of 1) the ground's colour reaches
// Its colour all the way up is the ground's under it (user 2026-12-22: green on green ground, not straw),
// a little lighter towards the tip, with only this much of the blade's own colour left in it.
const TIP_LIGHT = 1.35, OWN_COLOUR = 0.1;
const BLADE_ANGLE = 0.3; // (as Grass.jsx: lit mostly as the ground is, user 2026-12-22)
// Moon grass the size of the planet's at the start (user: that scale everywhere): its tufts were
// about 1.8 m in the middle of the grass, the planet's 1.35 (grassPlaces.js TALL).
const TUFT_SIZE = 0.75;
function tuftGeometry() {
  const rand = rng(3);
  const BLADES = 9, SEGS = 4;
  const pos = [], col = [], idx = [];
  const base = new THREE.Color('#6e5530'), tip = new THREE.Color('#f2dfa6'), c = new THREE.Color();
  for (let b = 0; b < BLADES; b++) {
    const ang = (b / BLADES) * Math.PI * 2 + rand() * 0.6;
    const lean = 0.2 + rand() * 0.55;
    const h = 0.6 + rand() * 0.4;
    const w = 0.025 + rand() * 0.015;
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
  g.computeVertexNormals();
  return g;
}

// The grass thins with distance from the camera: every tuft within GRASS_FULL metres, falling to
// GRASS_MIN of them by GRASS_THIN (a tuft out there is a few pixels; the straw-coloured ground
// carries the look). On top of that, none at all until you come near the moon: from the planet
// (where a moon's ~27,000 tufts, about 2 million triangles, would be smaller than pixels) nothing,
// filling in from GRASS_FAR to GRASS_NEAR metres out past the island's reach.
// No tuft pops: each has a rank (0–1, at random) and, in the shader, grows from nothing to full
// size as the density where it stands rises past its rank (over GRASS_FADE of rank), so the grass
// thins and fills by tufts shrinking and growing. Underneath, it is drawn in patches about PATCH
// metres square, each drawing only its tufts ranked below the density at its nearest point (the
// rest would be shrunk to nothing anyway); patches off screen are skipped.
const GRASS_FAR = 60, GRASS_NEAR = 15; // m beyond the island's reach
const PATCH = 18; // m across
const GRASS_FULL = 16 * (LIGHT ? 0.7 : 1), GRASS_THIN = 65 * (LIGHT ? 0.7 : 1), GRASS_MIN = 0.1; // (phones: less far, user) // m from the camera; share drawn far off
const GRASS_FADE = 0.12;
const grassDensity = (d) => GRASS_MIN + (1 - GRASS_MIN) * (1 - THREE.MathUtils.smoothstep(d, GRASS_FULL, GRASS_THIN));

function Grass({ tufts, moon }) {
  const geometry = useMemo(tuftGeometry, []);
  const uNear = useMemo(() => ({ value: 0 }), []);
  const material = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
    m.userData.noRecolor = true; // (its roots take the ground's own colour: Planet.jsx Recolor leaves it be)
    // Sway: blade tips move with a slow, travelling gust; bases stay put. Then the distance fade.
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uWind = wind;
      shader.uniforms.uNear = uNear;
      addTunnel(shader); // (tufts in the way of the camera lean aside: leafSway.js)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uWind;\nuniform float uNear;\nattribute float aRank;\nattribute vec3 aGround;\nvarying vec3 vGround;\nvarying float vBladeY;')
        // Rooted in the ground (as the planet's grass, Grass.jsx): the colour of the ground under it
        // (aGround) and lit as the ground is, a little way up each blade.
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
	objectNormal = normalize( mix( vec3( 0.0, 1.0, 0.0 ), objectNormal, ${BLADE_ANGLE.toFixed(2)} * smoothstep( 0.0, ${ROOT.toFixed(2)}, position.y ) ) );`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 ip = vec3(instanceMatrix[3]);
          float gust = sin(uWind * 1.3 + ip.x * 0.35 + ip.z * 0.2) * 0.6 + sin(uWind * 2.9 + ip.x * 1.7) * 0.25;
          vGround = aGround;
          vBladeY = position.y;
          transformed.x += gust * position.y * position.y * 0.18;
          transformed.z += gust * position.y * position.y * 0.07;
          {
            float d = distance( ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz, cameraPosition );
            float dens = uNear * ( ${GRASS_MIN.toFixed(3)} + ${(1 - GRASS_MIN).toFixed(3)} * ( 1.0 - smoothstep( ${GRASS_FULL.toFixed(1)}, ${GRASS_THIN.toFixed(1)}, d ) ) );
            dens *= 1.0 - smoothstep( 120.0, 200.0, d ); // (none at all far off: a tuft there is under a pixel (user 2026-12-26: lighter moons))
            transformed *= smoothstep( aRank, aRank + ${GRASS_FADE.toFixed(3)}, dens * ${(1 + GRASS_FADE).toFixed(3)} );
          }` + GRASS_PART_GLSL);
      shader.fragmentShader = 'varying vec3 vGround;\nvarying float vBladeY;\n' + shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
	diffuseColor.rgb = mix( vGround, mix( vGround * ${TIP_LIGHT.toFixed(2)}, diffuseColor.rgb, ${OWN_COLOUR.toFixed(2)} ), smoothstep( 0.0, ${ROOT.toFixed(2)}, vBladeY ) );`,
      );

      // (Both sides of a blade lit alike, as the ground is: three would turn a back face's normal down, dark in the sun.)
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n\tnormal = normalize( vNormal );');
    };
    m.customProgramCacheKey = () => 'moon-grass';
    return m;
  }, [uNear]);

  // The patches (study units, like the tufts): each its tufts in a shuffled order, ranked in that
  // order (so drawing the first n of them is drawing those ranked lowest); its centre and radius.
  const patches = useMemo(() => {
    const cell = PATCH / ISLAND_SCALE, cells = new Map();
    for (const t of tufts) {
      const key = `${Math.floor(t.p.x / cell)},${Math.floor(t.p.z / cell)}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(t);
    }
    const rand = rng(17);
    return [...cells.values()].map((list) => {
      for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
      const centre = new THREE.Vector3();
      for (const t of list) centre.add(t.p);
      centre.divideScalar(list.length);
      let r = 0;
      for (const t of list) r = Math.max(r, t.p.distanceTo(centre) + t.scale);
      const g = geometry.clone();
      g.setAttribute('aRank', new THREE.InstancedBufferAttribute(Float32Array.from(list, (_, i) => i / list.length), 1));
      const ground = new Float32Array(list.length * 3), col = new THREE.Color();
      list.forEach((t, i) => (t.ground ? col.copy(t.ground) : moon.island.topColor(t.p.x, t.p.z, null, col).multiplyScalar(0.92)).toArray(ground, i * 3)); // (at the ground texture's average shade; worked out beforehand if it could be: islandPlants.js withGround)
      g.setAttribute('aGround', new THREE.InstancedBufferAttribute(ground, 3));
      return { list, centre, radius: r * ISLAND_SCALE, geometry: g };
    });
  }, [tufts, geometry, moon]);

  const refs = useRef([]);
  const c = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera }) => {
    const out = camera.position.distanceTo(moon.center) - moon.reach;
    const near = THREE.MathUtils.clamp((GRASS_FAR - out) / (GRASS_FAR - GRASS_NEAR), 0, 1);
    uNear.value = near * near;
    for (let i = 0; i < patches.length; i++) {
      const mesh = refs.current[i];
      if (!mesh) continue;
      const P = patches[i];
      let k = 0;
      if (uNear.value > 0) {
        const d = Math.max(0, camera.position.distanceTo(c.copy(P.centre).applyMatrix4(mesh.matrixWorld)) - P.radius);
        k = Math.min(1, uNear.value * grassDensity(d) * (1 + GRASS_FADE)); // (the most any of its tufts can be showing)
      }
      mesh.count = Math.min(P.list.length, Math.ceil(P.list.length * k));
      mesh.visible = mesh.count > 0;
    }
  });

  const setRefs = useMemo(() => patches.map((_, i) => (m) => (refs.current[i] = m)), [patches]);
  return patches.map((P, i) => (
    <GrassPatch key={i} list={P.list} geometry={P.geometry} material={material} meshRef={setRefs[i]} />
  ));
}

function GrassPatch({ list, geometry, material, meshRef }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    const spin = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    list.forEach((t, i) => {
      // Stand on the slope, half following it (grass grows mostly upright).
      q.setFromUnitVectors(up, up.clone().lerp(t.lean, 0.5).normalize());
      q.multiply(spin.setFromAxisAngle(up, t.rot));
      s.set(t.scale * 0.8 * TUFT_SIZE, t.scale * TUFT_SIZE, t.scale * 0.8 * TUFT_SIZE);
      ref.current.setMatrixAt(i, m.compose(t.p, q, s));
      ref.current.setColorAt(i, t.color);
    });
    ref.current.instanceMatrix.needsUpdate = true;
    ref.current.instanceColor.needsUpdate = true;
    ref.current.computeBoundingSphere(); // (for skipping it when it's off screen)
    meshRef(ref.current);
  }, [list, meshRef]);
  return <instancedMesh ref={ref} args={[geometry, material, list.length]} raycast={() => null} />;
}

// Leaf cards: a painted spray cut out by an alpha test, lit from both sides, swaying a little.
const leafMaterials = {};
export function leafMaterial(kind) {
  if (leafMaterials[kind]) return leafMaterials[kind];
  const m = new THREE.MeshStandardMaterial({ map: leafTexture(kind), vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85 });
  m.onBeforeCompile = (shader) => {
    addLeafSway(shader);
    // Light passing through leaves: a soft lift so shaded crowns stay green, not black.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * 0.28;',
    );
  };
  return (leafMaterials[kind] = m);
}

function Trees({ trees }) {
  // (Kept small: compact.js. The moons' leaves were some 30 MB a moon, twice over: phones ran out of memory.)
  const { wood, leaves } = useMemo(() => {
    const t = buildTrees(trees);
    return { wood: freeOnUpload(t.wood), leaves: Object.fromEntries(Object.entries(t.leaves).map(([k, g]) => [k, freeOnUpload(compactCards(g))])) };
  }, [trees]);
  return (
    <>
      {wood && (
        <mesh geometry={wood}>
          <meshStandardMaterial vertexColors roughness={1} />
        </mesh>
      )}
      {Object.entries(leaves).map(([kind, g]) => (
        <mesh key={kind} geometry={g} material={leafMaterial(kind)} />
      ))}
    </>
  );
}

// Shrubs: leafy volumes filled with small-leaf cards.
function Foliage({ foliage }) {
  const g = useMemo(() => freeOnUpload(compactCards(buildCardCloud(foliage, { cardSize: 0.42 * PLANT_SIZE * SHRUB, perArea: 34 / PLANT_SIZE / (SHRUB * SHRUB), seed: 2 }))), [foliage]);
  return <mesh geometry={g} material={leafMaterial('small')} />;
}

// Yellow blossom clusters on some shrubs.
function Flowers({ flowers }) {
  const g = useMemo(
    () => freeOnUpload(compactCards(buildCardCloud(flowers.map((f) => ({ p: f.p, r: f.size * 0.5, color: f.color })), { cardSize: 0.22 * PLANT_SIZE, perArea: 30 / PLANT_SIZE, seed: 3, minCards: 2 }))),
    [flowers],
  );
  return <mesh geometry={g} material={leafMaterial('flower')} />;
}

// Boulders: the planet's own boulder (Props.jsx), grey stone with dark crevices and moss on top.
export const ROCK_MATERIAL = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
// The first moon's clearing has stones too, of a few shapes (islandRockShape).
function Rocks({ rocks }) {
  // (Geometries shared with rocks.js, which lets the bird stand on them.)
  return rocks.map((r, i) => (
    <mesh key={i} geometry={islandRockShape(r.shape)} material={ROCK_MATERIAL} position={r.p} scale={r.scale} rotation={[0, r.rot ?? 1.3, 0.1]} />
  ));
}

// The clearing's pebbles: one instanced mesh per shape, each pebble a little flattened.
function Pebbles({ pebbles }) {
  const groups = useMemo(() => [0, 1, 2, 3].map((s) => pebbles.filter((p) => p.shape === s)).filter((g) => g.length), [pebbles]);
  return groups.map((list) => <PebbleSet key={list[0].shape} list={list} />);
}
function PebbleSet({ list }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3();
    list.forEach((p, i) => {
      q.setFromEuler(e.set(0, p.yaw, 0));
      m.compose(p.p, q, s.set(p.scale, p.scale * 0.6, p.scale * 0.85));
      ref.current.setMatrixAt(i, m);
    });
    ref.current.instanceMatrix.needsUpdate = true;
    ref.current.computeBoundingSphere();
  }, [list]);
  return <instancedMesh ref={ref} args={[PEBBLE_SHAPE(list[0].shape), ROCK_MATERIAL, list.length]} raycast={() => null} />;
}

// The pond's water: a sheet at the water line (tilted with the slope it lies in), drawn like the
// planet's sea (Planet.jsx makeWaterMaterial): clear over the shallows and murkier the deeper
// you look through it, the sky mirrored at grazing angles, drifting ripples, a little foam at the
// shore. Each point carries the depth of water under it (aDepth, metres). The ground hides
// whatever of the sheet lies under the bank.
function pondGeometry(T, P) {
  const { x, z } = P;
  // Rings follow the ragged shoreline out to just past it (EDGE of the way), well inside the bank
  // that stays level with the water, so the sheet's edge never shows above the ground.
  const RINGS = 24, SEGS = 96, EDGE = 1.1;
  const pos = [], depth = [], idx = [];
  for (let i = 0; i <= RINGS; i++) {
    for (let j = 0; j < SEGS; j++) {
      const a = (j / SEGS) * Math.PI * 2;
      const d = (EDGE * P.shore(Math.cos(a), Math.sin(a)) * i) / RINGS;
      const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      const wy = P.waterAt(px, pz);
      pos.push(px, wy, pz);
      depth.push(ISLAND_SCALE * (wy - T.height(px, pz))); // below 0 under the bank
      if (i === 0) break; // the centre is one point
    }
  }
  const ring = (i, j) => (i === 0 ? 0 : 1 + (i - 1) * SEGS + (j % SEGS));
  for (let i = 0; i < RINGS; i++) {
    for (let j = 0; j < SEGS; j++) {
      if (i === 0) idx.push(0, ring(1, j + 1), ring(1, j));
      else idx.push(ring(i, j), ring(i, j + 1), ring(i + 1, j), ring(i, j + 1), ring(i + 1, j + 1), ring(i + 1, j));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aDepth', new THREE.Float32BufferAttribute(depth, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// The pond rock's outline at the water line, as its radius (metres) at ROCK_BINS angles round its
// centre, so the water can foam round it as it does at the shore. (The rock as Rocks draws it:
// the boulder geometry, placed as islandPlants places the pond's rock.) A pond with no rock: none.
const ROCK_BINS = 64;
function pondRockOutline(pond) {
  const pr = pond.rock;
  if (!pr) return { centre: new THREE.Vector2(1e5, 1e5), radii: new Array(ROCK_BINS).fill(0) };
  const level = pond.waterAt(pr.x, pr.z);
  const g = rock(rng(5), { angular: false, moss: false, base: new THREE.Color('#8a857c'), detailLevel: 3 }).clone();
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(pr.x, level + 0.02, pr.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 2.6, 0.1)), new THREE.Vector3(0.34, 0.34, 0.34)));
  const P = g.attributes.position, idx = g.index;
  const radii = new Array(ROCK_BINS).fill(0);
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  const corner = (k) => (idx ? idx.getX(k) : k);
  const count = idx ? idx.count : P.count;
  for (let t = 0; t < count; t += 3) {
    for (let e = 0; e < 3; e++) {
      a.fromBufferAttribute(P, corner(t + e));
      b.fromBufferAttribute(P, corner(t + ((e + 1) % 3)));
      if ((a.y - level) * (b.y - level) > 0 || a.y === b.y) continue;
      const f = (level - a.y) / (b.y - a.y);
      const x = a.x + (b.x - a.x) * f - pr.x, z = a.z + (b.z - a.z) * f - pr.z;
      const bin = Math.floor(((Math.atan2(z, x) / (Math.PI * 2) + 1) % 1) * ROCK_BINS) % ROCK_BINS;
      radii[bin] = Math.max(radii[bin], Math.hypot(x, z) * ISLAND_SCALE);
    }
  }
  // Fill any bin no edge landed in from its neighbours.
  for (let pass = 0; pass < ROCK_BINS && radii.some((v) => v === 0); pass++)
    for (let i = 0; i < ROCK_BINS; i++) if (radii[i] === 0) radii[i] = Math.max(radii[(i + ROCK_BINS - 1) % ROCK_BINS], radii[(i + 1) % ROCK_BINS]);
  return { centre: new THREE.Vector2(pr.x * ISLAND_SCALE, pr.z * ISLAND_SCALE), radii };
}
// Shared by every pond: the time (for the ripples) and the sky colour mirrored in them.
const pondTime = { value: 0 };
const pondSky = { value: new THREE.Color('#9cc3e0') };
function pondUniformsFor(moon, P) {
  const outline = pondRockOutline(P);
  if (moon === MOON && P.index === 0 && typeof window !== 'undefined') window.pondRockOutline = outline; // (for tests)
  return {
    uWake: { value: wakeFor(moon) },
    uRockC: { value: outline.centre },
    uRockR: { value: outline.radii },
    uTime: pondTime,
    uSky: pondSky,
    uUp: { value: new THREE.Vector3(-P.gx, 1, -P.gz).normalize() }, // the water's up (study frame)
  };
}
function makePondMaterial(pondUniforms) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.06, metalness: 0, transparent: true, depthWrite: false });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, pondUniforms);
    shader.vertexShader = `attribute float aDepth;
varying float vDepth;
varying vec3 vLocal;
` + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vDepth = aDepth;
      vLocal = position * ${ISLAND_SCALE.toFixed(4)}; // metres`);
    shader.fragmentShader = `uniform float uTime;
uniform vec2 uRockC;
uniform float uRockR[${ROCK_BINS}];
${WAKE_GLSL}
uniform vec3 uSky;
uniform vec3 uUp;
uniform mat3 normalMatrix;
varying float vDepth;
varying vec3 vLocal;
` + shader.fragmentShader.replace('#include <lights_pars_begin>', `#include <lights_pars_begin>
float pRipple( vec3 p ) {
  return cnpNoise( p * 0.55 + vec3( uTime * 0.25, 0.0, uTime * 0.18 ) ) * 0.6
       + cnpNoise( p * 1.7 - vec3( uTime * 0.3, uTime * 0.21, 0.0 ) ) * 0.3
       + cnpNoise( p * 4.3 + vec3( 0.0, uTime * 0.5, uTime * 0.4 ) ) * 0.1;
}
`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 pUpV = normalize( normalMatrix * uUp );
        float wDepth = max( 0.0, vDepth );
        float wCosV = dot( pUpV, normalize( vViewPosition ) ); // 1 looking straight down, 0 grazing
        {
                    // (A pond, not the open sea: duller, greyer and a touch green rather than blue.)
          vec3 shallow = vec3( 0.07, 0.095, 0.08 );
          vec3 mid = vec3( 0.03, 0.042, 0.04 );
          vec3 deep = vec3( 0.011, 0.016, 0.017 );
          diffuseColor.rgb = mix( mix( shallow, mid, smoothstep( 0.0, 1.8, wDepth ) ), deep, smoothstep( 1.8, 7.0, wDepth ) );
          // Refraction (Snell, water 1.33): a slanting view goes farther through the water.
          float wCosT = sqrt( max( 0.0, 1.0 - ( 1.0 - wCosV * wCosV ) / 1.77 ) );
          float wPath = wDepth / max( wCosT, 0.05 );
          diffuseColor.rgb = mix( diffuseColor.rgb, deep, smoothstep( 2.0, 9.0, wPath ) * 0.6 );
          diffuseColor.a = mix( 0.22, 0.95, smoothstep( 0.0, 3.5, wPath ) );
          if ( wCosV > 0.0 ) diffuseColor.a = max( diffuseColor.a, 1.0 - smoothstep( 0.06, 0.32, wCosV ) );
          // Foam lapping at the shore, and round the rock standing in the pond (its distance out from
          // the rock's water line counts as shallows).
          vec2 rd = vLocal.xz - uRockC;
          float rBin = ( atan( rd.y, rd.x ) / 6.28318 + 1.0 ) * ${ROCK_BINS.toFixed(1)};
          int rI = int( mod( floor( rBin ), ${ROCK_BINS.toFixed(1)} ) );
          int rJ = int( mod( float( rI + 1 ), ${ROCK_BINS.toFixed(1)} ) );
          float rockOut = length( rd ) - mix( uRockR[rI], uRockR[rJ], fract( rBin ) );
          float fDepth = min( min( wDepth, max( rockOut, 0.0 ) * 0.5 ), wakeDepth( vLocal, true, 0.22 ) ); // (and round the swimming bird: wake.js)
          float surf = sin( fDepth * 22.0 - uTime * 1.6 + cnpNoise( vLocal * 0.8 ) * 6.0 ) * 0.5 + 0.5;
          float foam = ( 1.0 - smoothstep( 0.02, 0.45, fDepth ) ) * smoothstep( 0.5, 0.85, surf * cnpNoise( vLocal * 2.5 + uTime * 0.2 ) * 1.7 );
          foam = max( foam, 1.0 - smoothstep( 0.0, 0.08, fDepth ) );
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.93, 0.96, 0.96 ), foam * 0.75 );
          diffuseColor.a = max( diffuseColor.a, foam * 0.9 );
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          // Ripples: tilt the surface normal by the slope of the ripple field (worked in the
          // island's own frame, so they stay put on the pond as the moon turns).
          vec3 t1 = normalize( cross( uUp, vec3( 0.0, 0.0, 1.0 ) ) );
          vec3 t2 = cross( uUp, t1 );
          float e = 0.12;
          float h0 = pRipple( vLocal );
          float gx = ( pRipple( vLocal + t1 * e ) - h0 ) / e;
          float gy = ( pRipple( vLocal + t2 * e ) - h0 ) / e;
          float wFar = 1.0 - 0.85 * smoothstep( 30.0, 140.0, length( vViewPosition ) ); // calmer far off (no weave)
          vec3 nL = normalize( uUp - ( t1 * gx + t2 * gy ) * 0.22 * wFar );
          normal = normalize( normalMatrix * nL ) * faceDirection;
        }`)
      .replace('#include <opaque_fragment>', `{
          // The sky mirrored at grazing angles (Fresnel), from above only.
          float fres = pow( 1.0 - clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 ), 5.0 );
          float above = step( 0.0, faceDirection );
          fres = max( fres, pow( 1.0 - clamp( wCosV, 0.0, 1.0 ), 5.0 ) );
          outgoingLight = mix( outgoingLight, uSky, clamp( 0.04 + 0.96 * fres, 0.0, 1.0 ) * 0.75 * above );
          diffuseColor.a = mix( diffuseColor.a, 1.0, fres * above );
        }
        #include <opaque_fragment>`);
  };
  return mat;
}

// Lily pads: round leaves with a notch cut to the middle, lying flat on the water in a few loose
// clumps round the shallower half of the pond (clear of the rock), some with a pale flower. A small
// pond gets fewer clumps.
function padGeometry() {
  const SEG = 22, NOTCH = 0.32;
  const pos = [0, 0, 0], idx = [];
  for (let i = 0; i <= SEG; i++) {
    const a = NOTCH / 2 + (i / SEG) * (Math.PI * 2 - NOTCH);
    const r = 1 + 0.04 * Math.sin(a * 5);
    pos.push(Math.cos(a) * r, 0.04 * (1 - r), Math.sin(a) * r);
    if (i > 0) idx.push(0, i + 1, i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
function lilies(T, P, seed, clumps) {
  const rand = rng(seed), pads = [], blooms = [];
  const up = new THREE.Vector3(-P.gx, 1, -P.gz).normalize();
  const tilt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
  for (let c = 0, tries = 0; c < clumps && tries < 200; tries++) {
    const a = rand() * Math.PI * 2, f = 0.45 + rand() * 0.4, R = P.shore(Math.cos(a), Math.sin(a));
    const cx = P.x + Math.cos(a) * R * f, cz = P.z + Math.sin(a) * R * f;
    if (P.rock && Math.hypot(cx - P.rock.x, cz - P.rock.z) < 0.6) continue;
    c++;
    const n = 4 + Math.floor(rand() * 6);
    for (let k = 0, t2 = 0; k < n && t2 < 60; t2++) {
      const x = cx + (rand() - 0.5) * 0.6, z = cz + (rand() - 0.5) * 0.6;
      const size = 0.05 + rand() * 0.05;
      if (P.D(x, z) > 0.9 || (P.rock && Math.hypot(x - P.rock.x, z - P.rock.z) < 0.4)) continue;
      if (pads.some((q) => Math.hypot(q.x - x, q.z - z) < (q.size + size) * 0.9)) continue;
      pads.push({ x, z, size, spin: rand() * Math.PI * 2, shade: rand() });
      if (rand() < 0.22) blooms.push({ x: x + size * 0.2, z: z - size * 0.15, size: 0.022 + rand() * 0.012, pink: rand() < 0.5 });
      k++;
    }
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const spin = new THREE.Quaternion();
  const place = (it, lift) => {
    spin.setFromAxisAngle(new THREE.Vector3(0, 1, 0), it.spin ?? 0);
    q.copy(tilt).multiply(spin);
    p.set(it.x, P.waterAt(it.x, it.z) + lift, it.z);
    return m.compose(p, q, s.setScalar(it.size)).clone();
  };
  const GREENS = ['#3d6526', '#4a742c', '#57803a', '#6b7a2e'].map((h) => new THREE.Color(h));
  return {
    pads: pads.map((it) => ({ matrix: place(it, 0.004), color: GREENS[Math.floor(it.shade * GREENS.length)] })),
    blooms: blooms.map((it) => ({ matrix: place(it, 0.012), color: new THREE.Color(it.pink ? '#f3c3cf' : '#f6f1e4') })),
  };
}
function Instanced({ items, geometry, material }) {
  const ref = useRef();
  useLayoutEffect(() => {
    items.forEach((it, i) => { ref.current.setMatrixAt(i, it.matrix); ref.current.setColorAt(i, it.color); });
    ref.current.instanceMatrix.needsUpdate = true;
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true;
  }, [items]);
  return <instancedMesh ref={ref} args={[geometry, material, items.length]} frustumCulled={false} />;
}
function Lilies({ T, P }) {
  // (The study's pond: six clumps, as before; a small pond, three.)
  const { pads, blooms } = useMemo(() => (P.rock ? lilies(T, P, 21, 6) : lilies(T, P, 21 + 17 * (P.index + 1), 3)), [T, P]);
  const padGeo = useMemo(padGeometry, []);
  const bloomGeo = useMemo(() => new THREE.SphereGeometry(1, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.7, 1), []);
  const padMat = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.45, side: THREE.DoubleSide }), []);
  const bloomMat = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.6 }), []);
  return (
    <>
      <Instanced items={pads} geometry={padGeo} material={padMat} />
      <Instanced items={blooms} geometry={bloomGeo} material={bloomMat} />
    </>
  );
}

function Pond({ moon, P }) {
  const geometry = useMemo(() => pondGeometry(moon.island.T, P), [moon, P]);
  const material = useMemo(() => makePondMaterial(pondUniformsFor(moon, P)), [moon, P]);
  return <mesh geometry={geometry} material={material} />;
}

// The clock and the wind, advanced once a frame for every moon's ponds and plants.
let ticked = -1;
function useTick() {
  const { scene } = useThree();
  useFrame((state, dt) => {
    if (ticked === state.clock.elapsedTime) return;
    ticked = state.clock.elapsedTime;
    wind.value += dt;
    pondTime.value += dt;
    if (scene.fog) pondSky.value.copy(scene.fog.color);
  });
}

/** A moon's plants and ponds, at the BLDG study's scale. */
export default function IslandPlants({ moon = MOON }) {
  const plants = useMemo(() => islandPlants(moon.island), [moon]);
  const matrix = useMemo(() => studyToMoon(moon), [moon]);
  const T = moon.island.T;
  useTick();
  return (
    <group matrix={matrix} matrixAutoUpdate={false}>
      <Grass tufts={plants.tufts} moon={moon} />
      <Trees trees={plants.trees} />
      <Foliage foliage={plants.foliage} />
      <Flowers flowers={plants.flowers} />
      <Rocks rocks={plants.rocks} />
      <Pebbles pebbles={plants.pebbles} />
      {T.ponds.map((P) => (
        <group key={P.index}>
          <Pond moon={moon} P={P} />
          <Lilies T={T} P={P} />
        </group>
      ))}
    </group>
  );
}
