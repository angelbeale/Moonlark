// Atmosphere and sky: a sky dome whose colour depends on where you stand (day side, sunset,
// night side) and how high you are, a starfield that fades out in daylight, the sun, haze (fog)
// and ambient light that follow the same day/night logic.
import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { SUN_DIR, sunDirectionAt, WORLD_TIME, PLANET_RADIUS, SEA, PLANET, MOON } from './world.js';
import { GLOW } from './glow.js';

const DOME_RADIUS = 2000;
const STAR_RADIUS = 2500;
const SUN_DISTANCE = 3000;
const AIR_SCALE_HEIGHT = 70; // m: sky density halves roughly every ~50 m of altitude

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Day factor for a location: 1 = full daylight, 0 = night. */
const daylight = (up) => smoothstep(-0.25, 0.15, up.dot(SUN_DIR));

const NIGHT_HAZE = new THREE.Color('#05070f');
const DAY_HAZE = new THREE.Color('#a9c8e8');
const SUNSET_HAZE = new THREE.Color('#e8936a');
const NIGHT_SKY_LIGHT = new THREE.Color('#2a3d6b'); // moonlit blue
const SUN_NOON = new THREE.Color('#fff4e2');
const SUN_GOLDEN = new THREE.Color('#ff9548');
const WHITE = new THREE.Color('#ffffff');
const GROUND_BOUNCE = new THREE.Color('#8a9478');
const UNDERWATER = new THREE.Color('#0f4a6b');

function Starfield({ materialRef }) {
  const geometry = useMemo(() => {
    const n = 5000;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const v = new THREE.Vector3();
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      v.randomDirection().multiplyScalar(STAR_RADIUS);
      v.toArray(pos, i * 3);
      c.setHSL(0.55 + Math.random() * 0.15, 0.3, 0.6 + Math.random() * 0.4).toArray(col, i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  }, []);
  return (
    <points geometry={geometry} renderOrder={-2} frustumCulled={false}>
      <pointsMaterial ref={materialRef} size={1.6} sizeAttenuation={false} vertexColors transparent depthWrite={false} fog={false} />
    </points>
  );
}

function makeSkyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: {
      uUp: { value: new THREE.Vector3(0, 1, 0) },
      uSun: { value: SUN_DIR.clone() },
      uDensity: { value: 1 },
    },
    vertexShader: `
      varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      uniform vec3 uUp; uniform vec3 uSun; uniform float uDensity;
      varying vec3 vWorld;
      void main() {
        vec3 dir = normalize(vWorld - cameraPosition);
        float e = dot(dir, uUp);                       // view elevation
        float sunH = dot(uUp, uSun);                   // sun height at this location
        float day = smoothstep(-0.25, 0.15, sunH);
        float sunset = 1.0 - smoothstep(0.0, 0.4, abs(sunH + 0.05));
        float toward = max(dot(dir, uSun), 0.0);

        vec3 zenith  = mix(vec3(0.01, 0.015, 0.05), vec3(0.16, 0.38, 0.80), day);
        vec3 horizon = mix(vec3(0.04, 0.05, 0.10), vec3(0.66, 0.80, 0.95), day);
        horizon = mix(horizon, vec3(1.0, 0.52, 0.22), sunset * (0.35 + 0.65 * pow(toward, 4.0)));
        float t = pow(clamp(1.0 - max(e, 0.0), 0.0, 1.0), 3.5);
        vec3 col = mix(zenith, horizon, t);

        // Sun glow and disc as seen through the air.
        col += vec3(1.0, 0.85, 0.6) * pow(toward, 48.0) * 0.55 * (day + sunset);
        float disc = smoothstep(0.9993, 0.9997, toward);
        col = mix(col, vec3(1.0, 0.98, 0.92), disc);

        // Thin upper air reads as deep blue, not grey.
        col = mix(vec3(0.02, 0.07, 0.24) * (0.3 + 0.7 * day), col, smoothstep(0.0, 0.8, uDensity));

        float alpha = uDensity * (0.12 + 0.88 * day);
        alpha = max(alpha, disc * uDensity);
        gl_FragColor = vec4(col, alpha);
      }`,
  });
}

export default function Sky() {
  const { scene } = useThree();
  const starMat = useRef();
  const hemi = useRef();
  const dome = useRef();
  const stars = useRef();
  const sun = useRef();
  const sunLight = useRef();
  const moonLight = useRef();
  const skyMaterial = useMemo(makeSkyMaterial, []);
  const fog = useMemo(() => new THREE.FogExp2('#a9c8e8', 0.003), []);
  const tmp = useMemo(() => ({ up: new THREE.Vector3(), haze: new THREE.Color() }), []);

  useFrame(({ camera }) => {
    scene.fog = fog;
    // Move the sun along its orbit; the sky, light and day/night all follow it.
    sunDirectionAt(WORLD_TIME.t);
    skyMaterial.uniforms.uSun.value.copy(SUN_DIR);
    sun.current.position.copy(SUN_DIR).multiplyScalar(SUN_DISTANCE);
    sunLight.current.position.copy(SUN_DIR).multiplyScalar(200);
    const { up, haze } = tmp;
    up.copy(camera.position).normalize();
    const altitude = Math.max(0, camera.position.length() - (PLANET_RADIUS + SEA));
    const density = Math.exp(-altitude / AIR_SCALE_HEIGHT); // 1 at sea level → ~0 in space
    const day = daylight(up);
    const sunH = up.dot(SUN_DIR);
    const sunset = 1 - smoothstep(0, 0.4, Math.abs(sunH + 0.05));

    // Sky dome and stars travel with the camera.
    dome.current.position.copy(camera.position);
    stars.current.position.copy(camera.position);
    skyMaterial.uniforms.uUp.value.copy(up);
    skyMaterial.uniforms.uDensity.value = density;

    // Stars fade out under a bright sky.
    starMat.current.opacity = 1 - density * day * 0.97;

    // Haze: sky-coloured, thick near the ground, gone in space.
    haze.copy(NIGHT_HAZE).lerp(DAY_HAZE, day).lerp(SUNSET_HAZE, sunset * 0.45);
    fog.color.copy(haze);
    fog.density = 0.0032 * density;
    // Under the sea surface (and above the seabed): murky blue water.
    const camR = camera.position.length();
    if (camR < PLANET_RADIUS + SEA && camR > PLANET_RADIUS + PLANET.height(up) - 0.5) {
      fog.color.copy(UNDERWATER).multiplyScalar(0.35 + 0.65 * day);
      fog.density = 0.07;
    }

    // Night where the camera is: the glowing mushrooms and fireflies brighten.
    GLOW.night = 1 - day;

    // Sunlight: warm gold near sunrise/sunset, soft white at midday, fading through twilight.
    const sunUp = smoothstep(-0.12, 0.25, sunH);
    sunLight.current.color.copy(SUN_NOON).lerp(SUN_GOLDEN, sunset * 0.85);
    sunLight.current.intensity = THREE.MathUtils.lerp(2.6, 2.6 * (0.35 + 0.65 * sunUp), density);
    // Faint cool moonlight from wherever the moon is.
    moonLight.current.position.copy(MOON.center).normalize().multiplyScalar(200);
    moonLight.current.intensity = 0.16 * (1 - day) * density;

    // Ambient light from the sky: bright by day, very dark at night (unlit ground stays dark).
    hemi.current.intensity = THREE.MathUtils.lerp(0.06, 0.03 + 0.55 * day, density);
    hemi.current.color.copy(NIGHT_SKY_LIGHT).lerp(haze, day).lerp(WHITE, 0.3 * day);
    // Point the sky light along the local up where the camera is (the planet is round),
    // with light bouncing up from the ground below.
    hemi.current.position.copy(up);
    hemi.current.groundColor.copy(GROUND_BOUNCE).multiplyScalar(0.15 + 0.85 * day).lerp(SUN_GOLDEN, sunset * 0.15);
  });

  return (
    <>
      <group ref={stars}>
        <Starfield materialRef={starMat} />
      </group>
      <mesh ref={dome} material={skyMaterial} renderOrder={-1} frustumCulled={false}>
        <sphereGeometry args={[DOME_RADIUS, 48, 32]} />
      </mesh>
      {/* The sun itself, visible from space */}
      <mesh ref={sun}>
        <sphereGeometry args={[45, 24, 16]} />
        <meshBasicMaterial color="#fff6dc" fog={false} />
      </mesh>
      <hemisphereLight ref={hemi} args={['#bcd7ff', '#3a2f28', 0.5]} />
      <directionalLight ref={sunLight} intensity={2.4} color="#fff2dd" />
      <directionalLight ref={moonLight} intensity={0} color="#9fb6ff" />
    </>
  );
}
