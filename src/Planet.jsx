import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import Flora from './Props.jsx';
import {
  PLANET, MOON, SEA, MOON_DIR, ATMOSPHERE_THICKNESS, MOON_DISTANCE, MOON_RADIUS,
  groundRadius, rng,
} from './world.js';

const C = {
  seabed: new THREE.Color('#8d7f5a'),
  wetSand: new THREE.Color('#c9b27a'),
  sand: new THREE.Color('#e2d2a0'),
  grass: new THREE.Color('#4f8f3a'),
  grassDry: new THREE.Color('#8a9a4a'),
  forest: new THREE.Color('#2f6a2c'),
  rock: new THREE.Color('#77706a'),
  rockDark: new THREE.Color('#57524d'),
  snow: new THREE.Color('#f4f6f9'),
  moonLow: new THREE.Color('#5f5c58'),
  moonMid: new THREE.Color('#8f8b84'),
  moonHigh: new THREE.Color('#bdb9b1'),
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
  // Beaches and the seabed.
  out.lerp(C.sand, 1 - sm(SEA + 0.4, SEA + 1.0, h));
  out.lerp(C.wetSand, 1 - sm(SEA - 0.2, SEA + 0.35, h));
  out.lerp(C.seabed, 1 - sm(SEA - 2.5, SEA - 0.3, h));
  // Steep ground is bare rock.
  const rock = sm(0.12, 0.28, slope) * sm(SEA + 0.2, SEA + 1.2, h);
  out.lerp(C.rock.clone().lerp(C.rockDark, n2), rock);
  // Snow on high, flat-ish ground.
  out.lerp(C.snow, sm(8.5, 10.5, h + n * 1.5) * (1 - sm(0.2, 0.35, slope)));
  return out;
}

function moonColor(out, h, slope, d) {
  const t = THREE.MathUtils.clamp((h + 2) / 3, 0, 1);
  out.copy(C.moonLow).lerp(C.moonMid, sm(0, 0.5, t)).lerp(C.moonHigh, sm(0.5, 1, t));
  out.lerp(C.moonLow, sm(0.1, 0.35, slope) * 0.6); // crater walls darker
  return out.offsetHSL(0, 0, (colorNoise(d, 40) - 0.5) * 0.05);
}

/** Smooth-shaded terrain for a body: a displaced, vertex-coloured icosphere. */
function Terrain({ body, detail, colorFn }) {
  const geometry = useMemo(() => {
    let geo = new THREE.IcosahedronGeometry(1, detail);
    geo.deleteAttribute('normal');
    geo.deleteAttribute('uv');
    geo = mergeVertices(geo); // shared vertices → smooth normals
    const pos = geo.attributes.position;
    const heights = new Float32Array(pos.count);
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).normalize();
      const h = body.height(v);
      heights[i] = h;
      v.multiplyScalar(body.radius + h);
      pos.setXYZ(i, v.x, v.y, v.z);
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
    return geo;
  }, [body, detail, colorFn]);

  return (
    <mesh geometry={geometry} position={body.center}>
      <meshStandardMaterial vertexColors roughness={0.92} />
    </mesh>
  );
}

function Water() {
  return (
    <mesh>
      <sphereGeometry args={[PLANET.radius + SEA, 192, 128]} />
      <meshStandardMaterial color="#1d5f96" transparent opacity={0.8} roughness={0.12} metalness={0.2} side={THREE.DoubleSide} depthWrite={false} />
    </mesh>
  );
}

/** Drifting cumulus clouds: clusters of soft puffs in a layer above the ground. */
function Clouds() {
  const group = useRef();
  const mesh = useRef();
  const puffs = useMemo(() => {
    const r = rng(314);
    const out = [];
    const up = new THREE.Vector3(0, 1, 0);
    for (let c = 0; c < 70; c++) {
      const z = r() * 2 - 1;
      const t = r() * Math.PI * 2;
      const s = Math.sqrt(1 - z * z);
      const dir = new THREE.Vector3(s * Math.cos(t), s * Math.sin(t), z);
      const altitude = 32 + r() * 14;
      const q = new THREE.Quaternion().setFromUnitVectors(up, dir);
      const base = dir.clone().multiplyScalar(PLANET.radius + altitude);
      const count = 5 + Math.floor(r() * 7);
      const spread = 4 + r() * 5;
      for (let i = 0; i < count; i++) {
        const off = new THREE.Vector3((r() - 0.5) * spread * 2, (r() - 0.3) * 1.5, (r() - 0.5) * spread).applyQuaternion(q);
        const size = 2 + r() * 3;
        out.push({ pos: base.clone().add(off), q, scale: new THREE.Vector3(size * 1.3, size * 0.7, size) });
      }
    }
    return out;
  }, []);

  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    puffs.forEach((p, i) => mesh.current.setMatrixAt(i, m.compose(p.pos, p.q, p.scale)));
    mesh.current.instanceMatrix.needsUpdate = true;
    mesh.current.computeBoundingSphere();
  }, [puffs]);

  useFrame((_, dt) => {
    group.current.rotation.y += dt * 0.004; // slow drift around the planet
  });

  return (
    <group ref={group}>
      <instancedMesh ref={mesh} args={[null, null, puffs.length]} raycast={() => null}>
        <icosahedronGeometry args={[1, 2]} />
        <meshStandardMaterial color="#ffffff" emissive="#dfe6ef" emissiveIntensity={0.18} roughness={1} transparent opacity={0.9} />
      </instancedMesh>
    </group>
  );
}

function Atmosphere() {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `
          varying vec3 vNormal; varying vec3 vView;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vNormal = normalize(normalMatrix * normal);
            vView = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          varying vec3 vNormal; varying vec3 vView;
          void main() {
            float rim = pow(1.0 - abs(dot(vNormal, vView)), 3.0);
            gl_FragColor = vec4(0.45, 0.72, 1.0, 1.0) * rim * 0.9;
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

/** Glowing ring + faint beam on the spot directly beneath the moon: jump from here to reach it. */
function MoonBeacon() {
  const { position, quaternion, beam } = useMemo(() => {
    const base = Math.max(groundRadius(PLANET, MOON_DIR), PLANET.radius + SEA);
    return {
      position: MOON_DIR.clone().multiplyScalar(base + 0.05),
      quaternion: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), MOON_DIR),
      beam: MOON_DISTANCE - MOON_RADIUS - base,
    };
  }, []);
  return (
    <group position={position} quaternion={quaternion}>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[5, 0.25, 8, 48]} />
        <meshBasicMaterial color="#9fd8ff" />
      </mesh>
      <mesh position={[0, beam / 2, 0]} raycast={() => null}>
        <cylinderGeometry args={[4.5, 4.5, beam, 32, 1, true]} />
        <meshBasicMaterial
          color="#7cc4ff"
          transparent
          opacity={0.07}
          side={THREE.DoubleSide}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}

export default function World() {
  return (
    <group>
      <Terrain body={PLANET} detail={110} colorFn={planetColor} />
      <Water />
      <Atmosphere />
      <Terrain body={MOON} detail={56} colorFn={moonColor} />
      <Flora />
      <MoonBeacon />
      <Clouds />
    </group>
  );
}
