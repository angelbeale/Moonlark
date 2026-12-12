// The player: a soft-shell spacesuit in cream fabric with slate side panels, dark shoulder, elbow
// and knee pads, tall dark boots and gloves, a webbing harness with a chest buckle, a thigh pouch,
// a boxy back unit carrying the thrusters, a high collar and a glossy black dome helmet with a cream
// rear shell and an antenna. Articulated: hips → torso → neck/head, shoulders → elbows → hands,
// hips → knees → ankles/feet. Built facing +Z, soles at y = 0.
//
// Movement follows human biomechanics: joint angles through the stride from clinical walking and
// running data, the stance foot planted (the hips ride at whatever height that leg allows), cadence
// matched to the stride the legs actually make, a walk-to-run switch at human speeds, pelvis twist,
// drop and sway, a counter-rotating spine, a head that stays level and looks ahead, arms swinging
// on springs, a lean into turns and into acceleration, knees soaking up landings, and an idle stance
// that breathes and shifts its weight.
import { useRef } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const THIGH = 0.44; // hip joint → knee
const SHIN = 0.43; // knee → ankle
const SOLE = 0.065; // ankle → bottom of the foot
const HIP_JOINT = 0.05; // hips group → hip joints
const HIP_X = 0.088;
export const HIP_HEIGHT = HIP_JOINT + THIGH + SHIN + SOLE; // standing height of the hips
const SHOULDER_Y = 0.5; // torso → shoulder joints
const SHOULDER_X = 0.195;
const UPPER_ARM = 0.29;
const FOREARM = 0.26;
const NECK_Y = 0.6;
const HEEL = 0.06; // ankle → back of the heel
const TOE = 0.17; // ankle → tip of the toe

/* ---------- Materials ---------- */
const CREAM = new THREE.Color('#d3c9b5');
const SLATE = new THREE.Color('#444953');
const fabric = (vertexColors) =>
  new THREE.MeshPhysicalMaterial({ color: vertexColors ? '#ffffff' : CREAM, vertexColors, roughness: 0.84, sheen: 0.7, sheenColor: new THREE.Color('#fff3df'), sheenRoughness: 0.6 });
const M = {
  suit: fabric(true), // painted: cream with slate panels
  cream: fabric(false),
  dark: new THREE.MeshPhysicalMaterial({ color: '#3d414a', roughness: 0.55, clearcoat: 0.35, clearcoatRoughness: 0.4 }),
  pad: new THREE.MeshStandardMaterial({ color: '#8c867c', roughness: 0.7 }),
  glove: new THREE.MeshStandardMaterial({ color: '#363a42', roughness: 0.72 }),
  strap: new THREE.MeshStandardMaterial({ color: '#25272c', roughness: 0.75 }),
  metal: new THREE.MeshStandardMaterial({ color: '#a7a9ad', metalness: 0.85, roughness: 0.3 }),
  sole: new THREE.MeshStandardMaterial({ color: '#76716a', roughness: 0.9 }),
  shell: new THREE.MeshPhysicalMaterial({ color: '#d8cfbd', roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.25 }),
  // Glossy black glass with a faint warm tint toward the rim.
  dome: new THREE.MeshPhysicalMaterial({ color: '#050507', roughness: 0.05, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.02, sheen: 1, sheenColor: new THREE.Color('#6e4a38'), sheenRoughness: 0.3, emissive: '#100a08' }),
  light: new THREE.MeshStandardMaterial({ color: '#ff7a2b', emissive: '#ff6a1f', emissiveIntensity: 2.2 }),
  nozzle: new THREE.MeshStandardMaterial({ color: '#4a4f57', metalness: 0.85, roughness: 0.3, side: THREE.DoubleSide }),
};

/* ---------- Geometry ---------- */
/**
 * A body segment as a lathe through [radius, y] pairs, oval in section, vertex-painted:
 * paint(s, c, y) gets the sine and cosine of the angle round from the front (+x is s > 0) and the
 * height, and returns true where the slate panel goes.
 */
function lathe(profile, sx = 1, sz = 1, segs = 40, paint = () => false) {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segs);
  const pos = g.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z) || 1;
    (paint(x / r, z / r, pos.getY(i)) ? SLATE : CREAM).toArray(colors, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.scale(sx, 1, sz);
  g.computeVertexNormals();
  return g;
}
function ring(radius, sx = 1, sz = 1, tube = 0.004) {
  const g = new THREE.TorusGeometry(radius, tube, 6, 36);
  g.rotateX(Math.PI / 2);
  g.scale(sx, 1, sz);
  return g;
}

// The torso's shape, also used to lay the harness on its surface.
const TORSO = [[0.001, -0.06], [0.134, -0.05], [0.142, 0.02], [0.126, 0.15], [0.13, 0.24], [0.148, 0.35], [0.154, 0.43], [0.144, 0.5], [0.102, 0.55], [0.066, 0.575], [0.05, 0.6], [0.048, 0.66], [0.001, 0.67]];
const TORSO_SX = 1.22;
const TORSO_SZ = 0.74;
function torsoRadius(y) {
  for (let i = 1; i < TORSO.length; i++) {
    const [r1, y1] = TORSO[i];
    if (y <= y1) {
      const [r0, y0] = TORSO[i - 1];
      return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
    }
  }
  return 0;
}
/** A point lifted `off` off the torso's surface, `phi` radians round from the front. */
function onTorso(phi, y, off) {
  const r = torsoRadius(y);
  const x = TORSO_SX * r * Math.sin(phi);
  const z = TORSO_SZ * r * Math.cos(phi);
  const n = Math.hypot(x, z) || 1;
  return new THREE.Vector3(x + (x / n) * off, y, z + (z / n) * off);
}
/** A strap (or seam) following the torso through [phi, y] points. */
function torsoStrap(points, radius = 0.009, off = 0.009) {
  const curve = new THREE.CatmullRomCurve3(points.map(([p, y]) => onTorso(p, y, off)));
  return new THREE.TubeGeometry(curve, 48, radius, 6, false);
}

const G = (() => {
  const g = {};
  // Torso: slate side panels from the armpits down and a slate yoke across the upper back.
  g.torso = lathe(TORSO, TORSO_SX, TORSO_SZ, 48, (s, c, y) => (Math.abs(s) > 0.8 && y > -0.07 && y < 0.44) || (c < -0.35 && y > 0.39 && y < 0.49));
  g.pelvis = lathe([[0.001, 0.05], [0.14, 0.05], [0.148, -0.02], [0.124, -0.09], [0.076, -0.125], [0.001, -0.13]], 1.18, 0.82, 40, (s) => Math.abs(s) > 0.82);
  g.collar = lathe([[0.084, 0.535], [0.122, 0.555], [0.13, 0.63], [0.122, 0.675], [0.1, 0.672], [0.092, 0.6], [0.084, 0.535]], 1.12, 1.04, 40);
  g.belt = ring(0.143, TORSO_SX, TORSO_SZ + 0.04, 0.0105);
  g.zip = torsoStrap([[0, 0.56], [0, 0.4], [0, 0.2], [0, 0.0], [0, -0.05]], 0.0028, 0.001);
  g.shoulderStraps = [-1, 1].map((s) =>
    torsoStrap([[s * 2.5, 0.22], [s * 2.42, 0.44], [s * (Math.PI / 2), 0.552], [s * 0.72, 0.45], [s * 0.56, 0.3], [s * 0.5, 0.14], [s * 0.54, 0.02]]),
  );
  g.chestStrap = torsoStrap([-0.62, -0.4, -0.2, 0, 0.2, 0.4, 0.62].map((p) => [p, 0.355]));
  g.buckle = new RoundedBoxGeometry(0.05, 0.032, 0.012, 2, 0.004);
  g.chestPouch = new RoundedBoxGeometry(0.065, 0.075, 0.028, 2, 0.008);
  // Arms: a slate panel down the outer upper arm (built for the +x arm, mirrored for the other).
  g.upperArm = lathe([[0.001, 0.03], [0.057, 0.01], [0.059, -0.06], [0.051, -0.18], [0.044, -0.27], [0.041, -0.3], [0.001, -0.31]], 1, 1, 32, (s) => s > 0.55);
  g.forearm = lathe([[0.001, 0.01], [0.044, 0.0], [0.047, -0.05], [0.04, -0.16], [0.035, -0.22], [0.001, -0.23]], 1.05, 0.95, 28);
  g.shoulderPad = new THREE.SphereGeometry(0.068, 22, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
  g.shoulderPad.scale(0.95, 0.9, 1.08);
  g.elbowPad = new THREE.SphereGeometry(0.04, 16, 10);
  g.elbowPad.scale(1, 1.3, 0.45);
  g.gauntlet = lathe([[0.001, 0.035], [0.044, 0.035], [0.047, 0.0], [0.042, -0.04], [0.001, -0.04]], 1.05, 0.95, 24);
  g.palm = new RoundedBoxGeometry(0.072, 0.084, 0.03, 3, 0.013);
  g.finger = new THREE.CapsuleGeometry(0.0105, 0.045, 3, 8);
  g.thumb = new THREE.CapsuleGeometry(0.012, 0.035, 3, 8);
  // Legs: slate panel down the outer thigh; tall slate boots with a cream piping stripe.
  g.thigh = lathe([[0.001, 0.04], [0.081, 0.01], [0.084, -0.06], [0.076, -0.2], [0.061, -0.36], [0.053, -0.44], [0.001, -0.45]], 1, 1, 36, (s) => s > 0.5);
  g.boot = lathe([[0.001, 0.02], [0.052, 0.0], [0.058, -0.06], [0.062, -0.13], [0.054, -0.28], [0.048, -0.38], [0.05, -0.43], [0.001, -0.44]], 1, 1.08, 36, (s, c, y) => y < -0.045 && s < 0.93);
  g.kneePad = new THREE.SphereGeometry(0.056, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  g.kneePad.rotateX(Math.PI / 2);
  g.kneePad.scale(0.95, 1.2, 0.45);
  g.legLoop = ring(0.08, 1, 1, 0.009);
  g.thighPouch = new RoundedBoxGeometry(0.045, 0.11, 0.1, 2, 0.012);
  g.foot = new THREE.CapsuleGeometry(0.045, HEEL + TOE - 0.09, 4, 14);
  g.foot.rotateX(Math.PI / 2);
  g.foot.scale(1, 0.85, 1);
  g.sole = new RoundedBoxGeometry(0.094, 0.022, HEEL + TOE + 0.012, 2, 0.008);
  g.ankleStrap = new RoundedBoxGeometry(0.104, 0.02, 0.07, 2, 0.006);
  // Head: dome helmet, cream rear shell, neck ring, ear modules, antenna.
  g.neck = new THREE.CylinderGeometry(0.048, 0.052, 0.08, 18);
  g.dome = new THREE.SphereGeometry(0.163, 48, 32);
  g.shell = new THREE.SphereGeometry(0.17, 48, 24, Math.PI + 0.12, Math.PI - 0.24, 0, 2.25); // the back half
  g.helmetRing = ring(0.125, 1, 1, 0.022);
  g.ear = new THREE.CylinderGeometry(0.032, 0.032, 0.022, 20);
  g.ear.rotateZ(Math.PI / 2);
  g.antenna = new THREE.CylinderGeometry(0.0028, 0.0035, 0.18, 6);
  // Back unit carrying the thrusters.
  g.pack = new RoundedBoxGeometry(0.25, 0.19, 0.09, 3, 0.02);
  g.packPanel = new RoundedBoxGeometry(0.17, 0.085, 0.012, 2, 0.004);
  g.packLight = new THREE.SphereGeometry(0.011, 12, 8);
  g.nozzle = new THREE.CylinderGeometry(0.022, 0.036, 0.05, 16, 1, true);
  return g;
})();

/** Create the refs object the Character and animateCharacter() share. */
export function useCharacterRefs() {
  const names = ['root', 'hips', 'torso', 'head', 'armL', 'armR', 'elbowL', 'elbowR', 'legL', 'legR', 'kneeL', 'kneeR', 'footL', 'footR', 'flameL', 'flameR', 'liftL', 'liftR'];
  const refs = {};
  // eslint-disable-next-line react-hooks/rules-of-hooks -- fixed list, same order every render
  for (const n of names) refs[n] = useRef();
  return refs;
}

const Part = ({ g, m, ...props }) => <mesh geometry={g} material={m} {...props} />;

function Flame({ flameRef }) {
  return (
    <group ref={flameRef} position={[0, -0.03, 0]} visible={false}>
      <mesh position={[0, -0.3, 0]} rotation={[Math.PI, 0, 0]}>
        <coneGeometry args={[0.045, 0.6, 12]} />
        <meshBasicMaterial color="#ff7a2b" transparent opacity={0.8} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh position={[0, -0.16, 0]} rotation={[Math.PI, 0, 0]}>
        <coneGeometry args={[0.024, 0.32, 12]} />
        <meshBasicMaterial color="#fff1b0" transparent opacity={0.95} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
    </group>
  );
}

function Nozzle({ flameRef, ...props }) {
  return (
    <group {...props}>
      <Part g={G.nozzle} m={M.nozzle} />
      <Flame flameRef={flameRef} />
    </group>
  );
}

function Hand({ side }) {
  // Gloved: palm toward the body, fingers relaxed and gently curled, thumb in front.
  return (
    <group position={[0, -FOREARM - 0.045, 0]} rotation={[0, -side * Math.PI / 2, 0]}>
      <Part g={G.palm} m={M.glove} />
      {[-0.026, -0.009, 0.009, 0.026].map((x, i) => (
        <group key={i} position={[x, -0.042, 0.003]} rotation={[0.35 + i * 0.07, 0, 0]}>
          <Part g={G.finger} m={M.glove} position={[0, -0.03 + (i === 1 || i === 2 ? -0.004 : 0), 0]} />
        </group>
      ))}
      <group position={[side * 0.038, -0.005, 0.018]} rotation={[0.45, 0, -side * 0.45]}>
        <Part g={G.thumb} m={M.glove} position={[0, -0.025, 0]} />
      </group>
    </group>
  );
}

function Arm({ side, armRef, elbowRef }) {
  return (
    <group ref={armRef} position={[side * SHOULDER_X, SHOULDER_Y, 0]}>
      <Part g={G.upperArm} m={M.suit} scale={[side, 1, 1]} />
      <Part g={G.shoulderPad} m={M.dark} position={[side * 0.004, -0.014, 0]} />
      <group ref={elbowRef} position={[0, -UPPER_ARM, 0]}>
        <Part g={G.forearm} m={M.suit} />
        <Part g={G.elbowPad} m={M.dark} position={[0, -0.005, -0.036]} />
        <Part g={G.gauntlet} m={M.glove} position={[0, -FOREARM + 0.035, 0]} />
        <Hand side={side} />
      </group>
    </group>
  );
}

function Leg({ side, legRef, kneeRef, footRef }) {
  return (
    <group ref={legRef} position={[side * HIP_X, -HIP_JOINT, 0]}>
      <Part g={G.thigh} m={M.suit} scale={[side, 1, 1]} />
      <Part g={G.legLoop} m={M.strap} position={[0, -0.16, 0]} rotation={[0.2, 0, 0]} />
      {side > 0 && <Part g={G.thighPouch} m={M.dark} position={[0.088, -0.21, 0.01]} />}
      <group ref={kneeRef} position={[0, -THIGH, 0]}>
        <Part g={G.boot} m={M.suit} scale={[side, 1, 1]} />
        <Part g={G.kneePad} m={M.pad} position={[0, 0.0, 0.05]} />
        <group ref={footRef} position={[0, -SHIN, 0]}>
          <Part g={G.foot} m={M.dark} position={[0, -SOLE + 0.046, (TOE - HEEL) / 2]} />
          <Part g={G.ankleStrap} m={M.strap} position={[0, 0.0, 0.02]} rotation={[-0.35, 0, 0]} />
          <Part g={G.sole} m={M.sole} position={[0, -SOLE + 0.011, (TOE - HEEL) / 2]} />
        </group>
      </group>
    </group>
  );
}

export function Character({ refs }) {
  return (
    <group ref={refs.root}>
      <group ref={refs.hips} position={[0, HIP_HEIGHT, 0]}>
        <Part g={G.pelvis} m={M.suit} />

        <group ref={refs.torso}>
          <Part g={G.torso} m={M.suit} />
          <Part g={G.zip} m={M.strap} />
          <Part g={G.belt} m={M.strap} position={[0, 0.02, 0]} />
          {G.shoulderStraps.map((g, i) => (
            <Part key={i} g={g} m={M.strap} />
          ))}
          <Part g={G.chestStrap} m={M.strap} />
          <Part g={G.buckle} m={M.metal} position={onTorso(0, 0.355, 0.016)} />
          <Part g={G.chestPouch} m={M.dark} position={onTorso(0.62, 0.25, 0.012)} rotation={[0, 0.5, 0]} />
          <Part g={G.collar} m={M.cream} />

          {/* Back unit: jet nozzles out of its back, lift nozzles underneath */}
          <group position={[0, 0.33, -0.155]}>
            <Part g={G.pack} m={M.dark} />
            <Part g={G.packPanel} m={M.strap} position={[0, -0.01, -0.046]} />
            <Part g={G.packLight} m={M.light} position={[0, 0.098, 0.01]} />
          </group>
          {[-1, 1].map((s) => (
            <Nozzle key={s} flameRef={s < 0 ? refs.flameL : refs.flameR} position={[s * 0.075, 0.28, -0.205]} rotation={[Math.PI / 2, 0, 0]} />
          ))}
          {[-1, 1].map((s) => (
            <Nozzle key={`lift${s}`} flameRef={s < 0 ? refs.liftL : refs.liftR} position={[s * 0.08, 0.225, -0.155]} />
          ))}

          <group ref={refs.head} position={[0, NECK_Y, 0]}>
            <Part g={G.neck} m={M.cream} position={[0, 0.03, 0]} />
            <Part g={G.helmetRing} m={M.cream} position={[0, 0.045, 0.005]} />
            <group position={[0, 0.175, 0.012]}>
              <Part g={G.dome} m={M.dome} />
              <Part g={G.shell} m={M.shell} />
              {[-1, 1].map((s) => (
                <Part key={s} g={G.ear} m={M.dark} position={[s * 0.165, -0.02, -0.03]} />
              ))}
              <Part g={G.antenna} m={M.strap} position={[0.11, 0.2, -0.08]} rotation={[-0.12, 0, -0.1]} />
            </group>
          </group>

          <Arm side={-1} armRef={refs.armL} elbowRef={refs.elbowL} />
          <Arm side={1} armRef={refs.armR} elbowRef={refs.elbowR} />
        </group>

        <Leg side={-1} legRef={refs.legL} kneeRef={refs.kneeL} footRef={refs.footL} />
        <Leg side={1} legRef={refs.legR} kneeRef={refs.kneeR} footRef={refs.footR} />
      </group>
    </group>
  );
}

/* ---------- Gait ---------- */
// Joint angles in degrees through one stride, 16 samples from this leg's heel strike (0) round to
// the next, after clinical gait data (Winter; Novacheck).
//   hip: thigh forward (+) / back (−)   knee: bend (+)   foot: toe down (+) / toe up (−), against the ground
// Walking: stance 0–60 % (heel strike, foot flat, heel off, toe off), swing 60–100 %.
// Running: stance 0–40 %, then flight, a high knee tuck in swing and the leg reaching forward.
const WALK = {
  hip: [30, 28, 25, 20, 15, 9, 4, -1, -6, -10, -8, 0, 12, 23, 31, 32],
  knee: [5, 12, 18, 17, 13, 8, 5, 5, 9, 22, 38, 54, 62, 55, 35, 13],
  foot: [-18, -8, 0, 0, 0, 0, 0, 3, 10, 25, 45, 40, 22, 8, -5, -15],
};
const RUN = {
  hip: [32, 25, 15, 5, -5, -12, -16, -12, -2, 12, 28, 40, 46, 47, 43, 37],
  knee: [18, 32, 40, 36, 28, 22, 22, 35, 60, 85, 100, 105, 95, 70, 45, 25],
  foot: [-8, 0, 0, 2, 8, 20, 35, 45, 40, 25, 10, 0, -5, -8, -10, -10],
};
const DEG = Math.PI / 180;

/** Periodic Catmull-Rom through evenly spaced samples at phase p (0..1). */
function curve(a, p) {
  const n = a.length;
  const x = (((p % 1) + 1) % 1) * n;
  const i = Math.floor(x);
  const t = x - i;
  const p0 = a[(i - 1 + n) % n];
  const p1 = a[i % n];
  const p2 = a[(i + 1) % n];
  const p3 = a[(i + 2) % n];
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
}
const smooth = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
const lerp = THREE.MathUtils.lerp;
/** 0 = walking, 1 = running. People break into a run a little above 2 m/s; here the world is
 *  faster, so the switch comes between 3 and 5.5 m/s. */
const runBlend = (speed) => smooth(3, 5.5, speed);

/** How hard the run is pushed: 0 a jog … 1 a flat-out sprint. */
const sprintOf = (speed) => smooth(5, 14, speed);
/** Share of the stride each foot is on the ground: 60 % walking, 40 % jogging, 20 % sprinting. */
const stanceOf = (speed) => lerp(0.6, lerp(0.4, 0.2, sprintOf(speed)), runBlend(speed));
/** Squeeze the running table's 40 % stance into this run's (shorter) stance. */
function runPhase(p, stance) {
  const q = ((p % 1) + 1) % 1;
  return q < stance ? (0.4 * q) / stance : 0.4 + (0.6 * (q - stance)) / (1 - stance);
}

/** One leg's joint angles (radians) at stride phase p and this speed: faster means longer strides. */
function legPose(speed, p, out) {
  const r = runBlend(speed);
  const sprint = sprintOf(speed);
  const ampW = lerp(0.75, 1.1, smooth(0, 4.5, speed));
  const ampR = lerp(0.85, 1.35, sprint);
  const pr = runPhase(p, lerp(0.4, 0.2, sprint));
  out.hip = lerp(curve(WALK.hip, p) * ampW, curve(RUN.hip, pr) * ampR, r) * DEG;
  out.knee = lerp(curve(WALK.knee, p), curve(RUN.knee, pr) * lerp(1, 1.18, sprint), r) * DEG;
  out.foot = lerp(curve(WALK.foot, p), curve(RUN.foot, pr), r) * DEG;
  return out;
}
/** Is a leg at stride phase p on the ground (rather than swinging, or both feet in the air)? */
const inStance = (speed, p) => ((p % 1) + 1) % 1 < stanceOf(speed);

/** The lowest point of a foot (heel or toe) relative to the hips group: [drop below, distance forward]. */
function footContact(a1, knee, f, out) {
  const a2 = a1 + knee;
  const ankleY = HIP_JOINT + THIGH * Math.cos(a1) + SHIN * Math.cos(a2);
  const ankleZ = -(THIGH * Math.sin(a1) + SHIN * Math.sin(a2));
  const heelDrop = SOLE * Math.cos(f) - HEEL * Math.sin(f);
  const toeDrop = SOLE * Math.cos(f) + TOE * Math.sin(f);
  const toe = toeDrop >= heelDrop;
  out.drop = ankleY + (toe ? toeDrop : heelDrop);
  out.z = ankleZ - SOLE * Math.sin(f) + (toe ? TOE : -HEEL) * Math.cos(f);
  out.toe = toe;
  return out;
}

/**
 * How far the body travels in one stride at this speed without the planted foot slipping: march
 * the legs through a stride and add up how far the lowest standing foot moves back under the hips.
 * Running, the body flies on between steps, so the stride is the stance travel over the share of
 * the stride spent on the ground.
 */
function measureStride(speed) {
  const N = 400;
  const a = {};
  const b = {};
  const cA = {};
  const cB = {};
  let travel = 0;
  let ground = 0;
  let prev = null;
  for (let i = 0; i < N; i++) {
    const p = i / N;
    const sa = inStance(speed, p);
    const sb = inStance(speed, p + 0.5);
    if (!sa && !sb) {
      prev = null;
      continue;
    }
    ground++;
    legPose(speed, p, a);
    legPose(speed, p + 0.5, b);
    footContact(-a.hip, a.knee, a.foot, cA);
    footContact(-b.hip, b.knee, b.foot, cB);
    const left = sa && (!sb || cA.drop >= cB.drop);
    const c = left ? cA : cB;
    if (prev && prev.left === left && prev.toe === c.toe) travel += prev.z - c.z;
    prev = { left, toe: c.toe, z: c.z };
  }
  return Math.max(0.5, travel / (ground / N));
}
const STRIDES = Array.from({ length: 31 }, (_, s) => measureStride(Math.max(0.5, s)));
const MAX_CADENCE = 3.3; // strides per second: past this (a world-class sprint) the feet skim

/** How fast the stride cycle turns (radians per second) at this speed. */
export function gaitRate(speed) {
  const s = THREE.MathUtils.clamp(speed, 0, 30);
  const i = Math.min(29, Math.floor(s));
  const stride = lerp(STRIDES[i], STRIDES[i + 1], s - i);
  return Math.min(speed / stride, MAX_CADENCE) * Math.PI * 2;
}

/* ---------- Animation ---------- */
// Rotation conventions (character faces +Z): leg/arm rotation.x < 0 swings forward, > 0 backward;
// knee rotation.x > 0 bends the shin back; elbow rotation.x < 0 bends the forearm forward;
// torso rotation.x > 0 leans forward; head rotation.x < 0 looks up; foot rotation.x < 0 lifts the toe;
// hips rotation.z > 0 raises the +x side.

const pose = () => ({
  torsoX: 0, torsoY: 0, torsoZ: 0, headX: 0, headY: 0, headZ: 0, hipsY: 0, hipsZ: 0,
  armLX: 0, armRX: 0, armLZ: -0.12, armRZ: 0.12, elbowL: -0.25, elbowR: -0.25,
  legLX: 0, legRX: 0, kneeL: 0.04, kneeR: 0.04, footL: 0, footR: 0, hipDrop: 0,
});
const target = pose();
const crouch = pose();

function mix(into, from, w) {
  for (const key in into) into[key] += (from[key] - into[key]) * w;
}

/** How far below the hips a leg's lowest point (heel or toe) is, from its current joint angles. */
function footDrop(leg, knee, foot) {
  const a1 = leg.rotation.x;
  const a2 = a1 + knee.rotation.x;
  const f = a2 + foot.rotation.x; // the foot's absolute pitch
  const ankle = HIP_JOINT + THIGH * Math.cos(a1) + SHIN * Math.cos(a2);
  const heel = SOLE * Math.cos(f) - HEEL * Math.sin(f);
  const toe = SOLE * Math.cos(f) + TOE * Math.sin(f);
  return ankle + Math.max(heel, toe);
}

// What the body remembers between frames (there is one player).
const mem = {
  grounded: true, air: 0, land: 0, speed: 0, accel: 0, lean: 0, pitch: 0,
  fwd: new THREE.Vector3(), hasFwd: false, vel: new Map(),
};
const tmp = { q: new THREE.Quaternion(), e: new THREE.Euler(), v: new THREE.Vector3(), legA: {}, legB: {} };

/** A damped spring on one rotation axis: limbs swing, overshoot a little and settle, like real ones. */
function spring(obj, axis, goal, omega, zeta, dt) {
  const key = obj.uuid + axis;
  let v = mem.vel.get(key) ?? 0;
  let x = obj.rotation[axis];
  const n = Math.max(1, Math.ceil(dt * 240));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    v += (omega * omega * (goal - x) - 2 * zeta * omega * v) * h;
    x += v * h;
  }
  mem.vel.set(key, v);
  obj.rotation[axis] = x;
}

/**
 * Drive the skeleton toward a pose for this frame.
 * state: { grounded, speed, walk (stride phase, radians), crouch (0..1), jetting, rising, shake, limp (seconds limp, or 0) }
 */
export function animateCharacter(refs, state, dt) {
  if (!(dt > 0)) return;
  const t = Object.assign(target, pose());
  const ph = state.walk / (Math.PI * 2); // stride phase: 0 = left heel strike
  const speed = state.speed;
  const standing = state.grounded && !(state.limp > 0);
  const now = performance.now() / 1000;
  let footAbsL = 0;
  let footAbsR = 0;
  let flight = 0; // hip height while both feet are off the ground
  let sway = 0;
  let legRate = 14; // how quickly the legs follow their targets
  let stanceL = true; // which feet bear weight (running: neither, in the flight between steps)
  let stanceR = true;

  // Landing: the longer the fall, the deeper the knees give.
  if (standing && !mem.grounded) mem.land = Math.max(mem.land, THREE.MathUtils.clamp(mem.air / 0.9, 0.2, 1));
  mem.air = standing ? 0 : mem.air + dt;
  mem.grounded = standing;
  mem.land *= Math.exp(-4.5 * dt);
  mem.accel += ((speed - mem.speed) / dt - mem.accel) * (1 - Math.exp(-6 * dt));
  mem.speed = speed;

  if (state.limp > 0) {
    // Limp: unconscious, every joint loose and drifting.
    const l = state.limp;
    Object.assign(t, {
      torsoX: 0.25 + 0.15 * Math.sin(l * 0.9), torsoY: 0.2 * Math.sin(l * 0.6), headX: 0.6 + 0.2 * Math.sin(l * 1.3),
      armLX: -0.6 + 0.5 * Math.sin(l * 0.8), armRX: -0.2 + 0.5 * Math.sin(l * 0.7 + 1), armLZ: -0.9 + 0.3 * Math.sin(l * 0.5), armRZ: 1.1 + 0.3 * Math.sin(l * 0.6 + 2),
      elbowL: -0.9, elbowR: -0.5,
      legLX: -0.4 + 0.3 * Math.sin(l * 0.7), legRX: 0.2 + 0.3 * Math.sin(l * 0.9 + 1), kneeL: 0.9, kneeR: 0.6, footL: 0.6, footR: 0.5,
    });
  } else if (state.grounded) {
    legRate = 55;
    const amt = smooth(0.2, 2, speed); // 0 standing … 1 in full stride
    const still = 1 - amt;
    const r = runBlend(speed);
    const sprint = sprintOf(speed);
    const L = legPose(speed, ph, tmp.legA);
    const R = legPose(speed, ph + 0.5, tmp.legB);
    // Legs: thigh swing, knee bend, foot roll (heel strike → flat → heel off → push off the toe).
    t.legLX = -L.hip * amt;
    t.legRX = -R.hip * amt;
    t.kneeL = lerp(0.04, L.knee, amt);
    t.kneeR = lerp(0.04, R.knee, amt);
    footAbsL = L.foot * amt;
    footAbsR = R.foot * amt;

    // Pelvis: twists forward with the swinging leg, drops on the swing side, shifts over the
    // standing foot. The spine counter-rotates and bends against it, so the shoulders turn the
    // other way and stay nearly level; the head keeps looking ahead.
    const c = Math.cos(ph * Math.PI * 2);
    const s = Math.sin(ph * Math.PI * 2);
    t.hipsY = lerp(0.08, 0.13, r) * c * amt;
    t.torsoY = -lerp(0.15, 0.28, r) * c * amt;
    t.hipsZ = -lerp(0.07, 0.09, r) * s * amt;
    t.torsoZ = -t.hipsZ * 0.75;
    sway = -lerp(0.028, 0.01, r) * s * amt;
    // Lean into the pace: upright walking, a slight forward lean running, more in a sprint.
    t.torsoX = (lerp(0.03, 0.09, r) + 0.1 * sprint) * amt;

    // Arms swing against the legs, a beat behind, more behind the body than in front.
    // Walking: elbows soft and bending as the arm comes forward. Running: bent near 90°, pumping.
    const LL = legPose(speed, ph - 0.035, {});
    const RR = legPose(speed, ph + 0.465, {});
    const swing = lerp(0.6, 1.0, r) * lerp(1, 1.25, sprint) * amt;
    const rest = lerp(12, 16, r) * DEG;
    t.armLX = -(RR.hip - rest) * swing;
    t.armRX = -(LL.hip - rest) * swing;
    const bend = lerp(0.22, 1.45, r);
    t.elbowL = -lerp(0.25, bend + Math.max(0, -t.armLX) * lerp(0.55, 0.3, r), amt);
    t.elbowR = -lerp(0.25, bend + Math.max(0, -t.armRX) * lerp(0.55, 0.3, r), amt);
    // Running, the hands drift in toward the midline as they come forward.
    t.armLZ = -0.12 + 0.06 * r * Math.max(0, -t.armLX);
    t.armRZ = 0.12 - 0.06 * r * Math.max(0, -t.armRX);

    // Running: both feet off the ground between each toe-off and the next heel strike, the body
    // coasting on a low arc (the time aloft under gravity, plus a little spring off the toes).
    const stance = stanceOf(speed);
    stanceL = amt < 0.99 || inStance(speed, ph);
    stanceR = amt < 0.99 || inStance(speed, ph + 0.5);
    if (!stanceL && !stanceR) {
      // From the height the hips left the ground at (toe-off) to the height the reaching leg
      // will meet it at (heel strike), on an arc.
      const half = (((ph % 0.5) + 0.5) % 0.5); // time since the last heel strike, in strides
      const u = THREE.MathUtils.clamp((half - stance) / (0.5 - stance), 0, 1);
      const tAir = (0.5 - stance) / Math.max(0.5, gaitRate(speed) / (Math.PI * 2));
      const off = legPose(speed, stance, {});
      const on = legPose(speed, 0, {});
      const hOff = footContact(-off.hip, off.knee, off.foot, {}).drop;
      const hOn = footContact(-on.hip, on.knee, on.foot, {}).drop;
      flight = lerp(hOff, hOn, u) + (0.012 + (10 * tAir * tAir) / 8) * 4 * u * (1 - u);
    }

    // Standing: breathe, shift the weight slowly from one foot to the other, glance about.
    if (still > 0) {
      const w = Math.sin(now * 0.45) * Math.min(1, Math.abs(Math.sin(now * 0.45)) * 3); // lingers on each foot
      sway += -0.022 * w * still;
      t.hipsZ += -0.05 * w * still;
      t.torsoZ += 0.04 * w * still;
      t.kneeL += 0.16 * Math.max(0, -w) * still; // the unweighted knee relaxes
      t.kneeR += 0.16 * Math.max(0, w) * still;
      t.legLX += -0.05 * Math.max(0, -w) * still;
      t.legRX += -0.05 * Math.max(0, w) * still;
      t.torsoX += 0.018 * Math.sin(now * 1.55) * still;
      t.headY += 0.35 * Math.sin(now * 0.21) * Math.sin(now * 0.13 + 1) * still;
      t.headX += 0.08 * Math.sin(now * 0.17 + 2) * still;
    }

    if (state.crouch > 0) {
      // Charging a jump: squat down on bent knees, arms swung back, leaning forward.
      const cr = state.crouch;
      const th = 1.0 * cr;
      Object.assign(crouch, pose(), {
        legLX: -th, legRX: -th, kneeL: 2 * th, kneeR: 2 * th,
        torsoX: 0.55 * cr, headX: -0.45 * cr,
        armLX: 0.9 * cr, armRX: 0.9 * cr, elbowL: -0.4, elbowR: -0.4,
      });
      mix(t, crouch, Math.min(1, cr * 2.5));
    }

    // Landing: knees and hips give, the trunk pitches forward and the arms come up to balance.
    const ld = mem.land;
    if (ld > 0.01) {
      t.legLX -= 0.5 * ld;
      t.legRX -= 0.5 * ld;
      t.kneeL += 1.0 * ld;
      t.kneeR += 1.0 * ld;
      t.torsoX += 0.4 * ld;
      t.armLX -= 0.35 * ld;
      t.armRX -= 0.35 * ld;
      t.armLZ -= 0.25 * ld;
      t.armRZ += 0.25 * ld;
    }
  } else if (state.jetting) {
    // Flying forward on the jet: body leaned into the thrust, legs trailing.
    Object.assign(t, {
      torsoX: 0.6, headX: -0.55,
      legLX: 0.35, legRX: 0.15, kneeL: 0.55, kneeR: 0.8, footL: 0.5, footR: 0.5,
      armLX: 0.55, armRX: 0.55, armLZ: -0.35, armRZ: 0.35, elbowL: -0.15, elbowR: -0.15,
    });
  } else if (state.rising) {
    // Leaping up: one knee driven up, the other leg trailing, arms swung up.
    Object.assign(t, {
      torsoX: 0.1, headX: -0.25,
      legLX: -0.9, kneeL: 1.3, legRX: 0.25, kneeR: 0.4, footL: 0.3, footR: 0.6,
      armLX: -1.4, armRX: 0.5, armLZ: -0.2, armRZ: 0.2, elbowL: -1.2, elbowR: -0.7,
    });
  } else {
    // Falling: arms out for balance, legs bent and reaching for the ground.
    Object.assign(t, {
      headX: 0.2, torsoX: 0.08,
      legLX: -0.4, kneeL: 0.6, legRX: -0.1, kneeR: 0.35, footL: 0.25, footR: 0.2,
      armLX: -0.3, armRX: -0.2, armLZ: -1.05, armRZ: 1.15, elbowL: -0.5, elbowR: -0.4,
    });
    const flail = Math.sin(now * 3.1) * 0.12;
    t.armLZ += flail;
    t.armRZ += flail;
  }

  // The head keeps looking where the body is heading: undo the pelvis and spine turn and roll.
  if (!(state.limp > 0)) {
    t.headY += -(t.hipsY + t.torsoY) * 0.85;
    t.headZ += -(t.hipsZ + t.torsoZ) * 0.8;
    t.headX += -t.torsoX * 0.8;
  }

  // Joints follow their targets: legs closely (the gait already has the timing), the trunk and
  // head with a little give, the arms on looser springs so they swing through and settle.
  const k = 1 - Math.exp(-legRate * dt);
  const kHips = 1 - Math.exp(-30 * dt);
  const ease = (obj, axis, value, kk) => (obj.rotation[axis] += (value - obj.rotation[axis]) * kk);
  const hips = refs.hips.current;
  ease(hips, 'y', t.hipsY, kHips);
  ease(hips, 'z', t.hipsZ, kHips);
  const torso = refs.torso.current;
  spring(torso, 'x', t.torsoX, 26, 0.8, dt);
  spring(torso, 'y', t.torsoY, 30, 0.8, dt);
  spring(torso, 'z', t.torsoZ, 30, 0.8, dt);
  const head = refs.head.current;
  spring(head, 'x', t.headX, 24, 0.75, dt);
  spring(head, 'y', t.headY, 24, 0.75, dt);
  spring(head, 'z', t.headZ, 24, 0.75, dt);
  const armW = state.limp > 0 ? 8 : 42;
  spring(refs.armL.current, 'x', t.armLX, armW, 0.5, dt);
  spring(refs.armR.current, 'x', t.armRX, armW, 0.5, dt);
  spring(refs.armL.current, 'z', t.armLZ, armW, 0.55, dt);
  spring(refs.armR.current, 'z', t.armRZ, armW, 0.55, dt);
  spring(refs.elbowL.current, 'x', t.elbowL, armW * 1.1, 0.55, dt);
  spring(refs.elbowR.current, 'x', t.elbowR, armW * 1.1, 0.55, dt);
  ease(refs.legL.current, 'x', t.legLX, k);
  ease(refs.legR.current, 'x', t.legRX, k);
  ease(refs.kneeL.current, 'x', t.kneeL, k);
  ease(refs.kneeR.current, 'x', t.kneeR, k);

  const legL = refs.legL.current.rotation.x + refs.kneeL.current.rotation.x;
  const legR = refs.legR.current.rotation.x + refs.kneeR.current.rotation.x;
  if (standing) {
    // Feet follow the gait's roll (flat when standing), measured against the ground.
    refs.footL.current.rotation.x = footAbsL - legL;
    refs.footR.current.rotation.x = footAbsR - legR;
    // Hips ride exactly as high as the standing leg reaches, so that foot stays on the ground;
    // in flight they carry on from the last toe-off.
    const goal = stanceL || stanceR
      ? Math.max(
        stanceL ? footDrop(refs.legL.current, refs.kneeL.current, refs.footL.current) : 0,
        stanceR ? footDrop(refs.legR.current, refs.kneeR.current, refs.footR.current) : 0,
      )
      : flight;
    hips.position.y += (goal - hips.position.y) * (1 - Math.exp(-40 * dt));
  } else {
    ease(refs.footL.current, 'x', t.footL, k);
    ease(refs.footR.current, 'x', t.footR, k);
    hips.position.y += (HIP_HEIGHT - t.hipDrop - hips.position.y) * k;
  }
  hips.position.x = state.shake + sway;

  // Whole-body lean, pivoting at the feet: into turns (against the pull outward) and into
  // speeding up or slowing down. The root was just oriented by the player, so this frame's turn
  // is how far the facing moved since the last one.
  const root = refs.root.current;
  const fwd = tmp.v.set(0, 0, 1).applyQuaternion(root.quaternion);
  let turn = 0; // sideways shift of the facing per second, in the body's own frame
  if (mem.hasFwd) turn = -mem.fwd.clone().applyQuaternion(tmp.q.copy(root.quaternion).invert()).x / dt;
  mem.fwd.copy(fwd);
  mem.hasFwd = true;
  const g = 11;
  const leanGoal = standing ? THREE.MathUtils.clamp(-Math.atan((speed * turn) / g) * 0.75, -0.4, 0.4) : 0;
  const pitchGoal = standing ? THREE.MathUtils.clamp(Math.atan(mem.accel / g) * 0.5, -0.12, 0.22) : 0;
  const kl = 1 - Math.exp(-7 * dt);
  mem.lean += (leanGoal - mem.lean) * kl;
  mem.pitch += (pitchGoal - mem.pitch) * kl;
  if (Math.abs(mem.lean) + Math.abs(mem.pitch) > 1e-4) root.quaternion.multiply(tmp.q.setFromEuler(tmp.e.set(mem.pitch, 0, mem.lean)));
}
