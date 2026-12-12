// Articulated low-poly astronaut: hips → torso → neck/head, shoulders → elbows → hands,
// hips → knees → ankles/boots, plus a jetpack with flames. Built facing +Z, soles at y = 0.
import { useRef } from 'react';
import * as THREE from 'three';

const SUIT = '#f2f2f2';
const ACCENT = '#ff7a3d';
const DARK = '#3b4250';

const THIGH = 0.42; // hip joint → knee
const SHIN = 0.42; // knee → ankle
const SOLE = 0.09; // ankle → bottom of the boot
const HIP_JOINT = 0.05; // hips group → hip joints
export const HIP_HEIGHT = HIP_JOINT + THIGH + SHIN + SOLE; // standing height of the hips

const Mat = ({ color }) => <meshStandardMaterial color={color} roughness={0.6} />;

/** Create the refs object the Character and animateCharacter() share. */
export function useCharacterRefs() {
  const names = ['root', 'hips', 'torso', 'head', 'armL', 'armR', 'elbowL', 'elbowR', 'legL', 'legR', 'kneeL', 'kneeR', 'footL', 'footR', 'flameL', 'flameR', 'liftL', 'liftR'];
  const refs = {};
  // eslint-disable-next-line react-hooks/rules-of-hooks -- fixed list, same order every render
  for (const n of names) refs[n] = useRef();
  return refs;
}

function Flame({ flameRef }) {
  return (
    <group ref={flameRef} position={[0, -0.07, 0]} visible={false}>
      <mesh position={[0, -0.32, 0]} rotation={[Math.PI, 0, 0]}>
        <coneGeometry args={[0.1, 0.64, 8]} />
        <meshBasicMaterial color="#ff8a2b" transparent opacity={0.85} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
      <mesh position={[0, -0.18, 0]} rotation={[Math.PI, 0, 0]}>
        <coneGeometry args={[0.055, 0.36, 8]} />
        <meshBasicMaterial color="#fff1b0" transparent opacity={0.95} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
    </group>
  );
}

function Arm({ side, armRef, elbowRef }) {
  return (
    <group ref={armRef} position={[side * 0.36, 0.58, 0]}>
      <mesh>
        <icosahedronGeometry args={[0.11, 1]} />
        <Mat color={ACCENT} />
      </mesh>
      <mesh position={[0, -0.16, 0]}>
        <capsuleGeometry args={[0.085, 0.2, 3, 8]} />
        <Mat color={SUIT} />
      </mesh>
      <group ref={elbowRef} position={[0, -0.33, 0]}>
        <mesh position={[0, -0.14, 0]}>
          <capsuleGeometry args={[0.075, 0.18, 3, 8]} />
          <Mat color={SUIT} />
        </mesh>
        <mesh position={[0, -0.3, 0.01]}>
          <icosahedronGeometry args={[0.085, 1]} />
          <Mat color={DARK} />
        </mesh>
      </group>
    </group>
  );
}

function Leg({ side, legRef, kneeRef, footRef }) {
  return (
    <group ref={legRef} position={[side * 0.13, -HIP_JOINT, 0]}>
      <mesh position={[0, -THIGH / 2, 0]}>
        <capsuleGeometry args={[0.11, 0.24, 3, 8]} />
        <Mat color={SUIT} />
      </mesh>
      <group ref={kneeRef} position={[0, -THIGH, 0]}>
        <mesh position={[0, 0, 0.05]}>
          <icosahedronGeometry args={[0.09, 0]} />
          <Mat color={ACCENT} />
        </mesh>
        <mesh position={[0, -SHIN / 2, 0]}>
          <capsuleGeometry args={[0.095, 0.24, 3, 8]} />
          <Mat color={SUIT} />
        </mesh>
        <group ref={footRef} position={[0, -SHIN, 0]}>
          <mesh position={[0, -SOLE / 2 - 0.0, 0.06]}>
            <boxGeometry args={[0.17, SOLE + 0.04, 0.3]} />
            <Mat color={DARK} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

export function Character({ refs }) {
  return (
    <group ref={refs.root}>
      <group ref={refs.hips} position={[0, HIP_HEIGHT, 0]}>
        {/* pelvis */}
        <mesh position={[0, 0.02, 0]}>
          <boxGeometry args={[0.42, 0.2, 0.26]} />
          <Mat color={ACCENT} />
        </mesh>

        <group ref={refs.torso}>
          <mesh position={[0, 0.36, 0]}>
            <capsuleGeometry args={[0.27, 0.3, 4, 10]} />
            <Mat color={SUIT} />
          </mesh>
          <mesh position={[0, 0.42, 0.22]}>
            <boxGeometry args={[0.32, 0.24, 0.08]} />
            <Mat color={DARK} />
          </mesh>
          {/* jetpack */}
          <mesh position={[0, 0.4, -0.3]}>
            <boxGeometry args={[0.46, 0.5, 0.22]} />
            <Mat color={ACCENT} />
          </mesh>
          {[-1, 1].map((s) => (
            <group key={s} position={[s * 0.13, 0.22, -0.42]} rotation={[Math.PI / 2, 0, 0]}>
              <mesh>
                <cylinderGeometry args={[0.07, 0.1, 0.14, 8]} />
                <meshStandardMaterial color="#555b63" metalness={0.7} roughness={0.35} />
              </mesh>
              <Flame flameRef={s < 0 ? refs.flameL : refs.flameR} />
            </group>
          ))}
          {/* lift thrusters: under the pack, firing straight down */}
          {[-1, 1].map((s) => (
            <group key={`lift${s}`} position={[s * 0.15, 0.1, -0.3]}>
              <mesh>
                <cylinderGeometry args={[0.06, 0.09, 0.12, 8]} />
                <meshStandardMaterial color="#555b63" metalness={0.7} roughness={0.35} />
              </mesh>
              <Flame flameRef={s < 0 ? refs.liftL : refs.liftR} />
            </group>
          ))}

          {/* neck + helmet */}
          <group ref={refs.head} position={[0, 0.72, 0]}>
            <mesh position={[0, 0.04, 0]}>
              <cylinderGeometry args={[0.09, 0.11, 0.12, 8]} />
              <Mat color={DARK} />
            </mesh>
            <mesh position={[0, 0.28, 0]}>
              <icosahedronGeometry args={[0.3, 1]} />
              <Mat color={SUIT} />
            </mesh>
            <mesh position={[0, 0.3, 0.17]}>
              <boxGeometry args={[0.4, 0.2, 0.16]} />
              <meshStandardMaterial color="#1d3557" metalness={0.6} roughness={0.2} />
            </mesh>
            <mesh position={[0.17, 0.55, -0.06]}>
              <cylinderGeometry args={[0.012, 0.012, 0.24, 4]} />
              <Mat color={DARK} />
            </mesh>
            <mesh position={[0.17, 0.68, -0.06]}>
              <icosahedronGeometry args={[0.03, 0]} />
              <meshBasicMaterial color="#ff5a3d" />
            </mesh>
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

/* ---------- Animation ---------- */
// Rotation conventions (character faces +Z): leg/arm rotation.x < 0 swings forward, > 0 backward;
// knee rotation.x > 0 bends the shin back; elbow rotation.x < 0 bends the forearm forward;
// torso rotation.x > 0 leans forward; head rotation.x < 0 looks up.

const pose = () => ({
  torsoX: 0, torsoY: 0, headX: 0,
  armLX: 0, armRX: 0, armLZ: -0.12, armRZ: 0.12, elbowL: -0.25, elbowR: -0.25,
  legLX: 0, legRX: 0, kneeL: 0.05, kneeR: 0.05, footL: 0, footR: 0, hipDrop: 0,
});
const target = pose();
const crouch = pose();

function mix(into, from, w) {
  for (const key in into) into[key] += (from[key] - into[key]) * w;
}

/**
 * Drive the skeleton toward a pose for this frame.
 * state: { grounded, speed, walk (phase, radians), crouch (0..1), jetting, rising, shake, limp (seconds limp, or 0) }
 */
export function animateCharacter(refs, state, dt, walkSpeed) {
  const t = Object.assign(target, pose());
  const ph = state.walk;
  const sn = Math.sin(ph);
  const cs = Math.cos(ph);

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
    const a = Math.min(state.speed / walkSpeed, 1.4); // stride amount
    const lean = Math.min(state.speed / 28, 1) * 0.35;
    t.torsoX = lean;
    t.headX = -lean * 0.6;
    t.torsoY = sn * 0.12 * a;
    t.legLX = -sn * 0.65 * a;
    t.legRX = sn * 0.65 * a;
    t.kneeL = 0.08 + Math.max(0, cs) * 1.1 * a; // bend the knee while the leg swings forward
    t.kneeR = 0.08 + Math.max(0, -cs) * 1.1 * a;
    t.armLX = sn * 0.6 * a;
    t.armRX = -sn * 0.6 * a;
    t.elbowL = t.elbowR = -(0.25 + 0.6 * Math.min(a, 1));
    t.hipDrop = 0.035 * Math.min(a, 1) * Math.abs(cs);

    if (state.crouch > 0) {
      // Charging a jump: squat down on bent knees, arms swung back, leaning forward.
      const c = state.crouch;
      const th = 1.0 * c;
      Object.assign(crouch, pose(), {
        legLX: -th, legRX: -th, kneeL: 2 * th, kneeR: 2 * th,
        torsoX: 0.55 * c, headX: -0.45 * c,
        armLX: 0.9 * c, armRX: 0.9 * c, elbowL: -0.4, elbowR: -0.4,
        hipDrop: (THIGH + SHIN) * (1 - Math.cos(th)), // keeps the boots on the ground
      });
      mix(t, crouch, Math.min(1, c * 2.5));
    }
  } else if (state.jetting) {
    // Flying forward on the jet: body leaned into the thrust, legs trailing.
    Object.assign(t, {
      torsoX: 0.6, headX: -0.55,
      legLX: 0.35, legRX: 0.15, kneeL: 0.55, kneeR: 0.8, footL: 0.5, footR: 0.5,
      armLX: 0.55, armRX: 0.55, armLZ: -0.35, armRZ: 0.35, elbowL: -0.15, elbowR: -0.15,
    });
  } else if (state.rising) {
    // Leaping up: one knee tucked, arms reaching up.
    Object.assign(t, {
      headX: -0.25,
      legLX: -0.7, kneeL: 1.2, legRX: 0.2, kneeR: 0.45, footL: 0.4, footR: 0.5,
      armLX: -2.3, armRX: -2.1, armLZ: -0.25, armRZ: 0.25, elbowL: -0.3, elbowR: -0.3,
    });
  } else {
    // Falling: arms out for balance, legs reaching for the ground.
    Object.assign(t, {
      headX: 0.15,
      legLX: -0.35, kneeL: 0.5, legRX: 0.1, kneeR: 0.3, footL: 0.2, footR: 0.2,
      armLX: -0.3, armRX: -0.3, armLZ: -1.15, armRZ: 1.15, elbowL: -0.5, elbowR: -0.5,
    });
  }

  // Ease every joint toward its target.
  const k = 1 - Math.exp(-16 * dt);
  const ease = (obj, axis, value) => (obj.rotation[axis] += (value - obj.rotation[axis]) * k);
  ease(refs.torso.current, 'x', t.torsoX);
  ease(refs.torso.current, 'y', t.torsoY);
  ease(refs.head.current, 'x', t.headX);
  ease(refs.armL.current, 'x', t.armLX);
  ease(refs.armR.current, 'x', t.armRX);
  ease(refs.armL.current, 'z', t.armLZ);
  ease(refs.armR.current, 'z', t.armRZ);
  ease(refs.elbowL.current, 'x', t.elbowL);
  ease(refs.elbowR.current, 'x', t.elbowR);
  ease(refs.legL.current, 'x', t.legLX);
  ease(refs.legR.current, 'x', t.legRX);
  ease(refs.kneeL.current, 'x', t.kneeL);
  ease(refs.kneeR.current, 'x', t.kneeR);

  const hips = refs.hips.current;
  hips.position.y += (HIP_HEIGHT - t.hipDrop - hips.position.y) * k;
  hips.position.x = state.shake; // tremble on big jump charges

  // Feet: flat on the ground while standing; pointed in the air.
  const legL = refs.legL.current.rotation.x + refs.kneeL.current.rotation.x;
  const legR = refs.legR.current.rotation.x + refs.kneeR.current.rotation.x;
  if (state.grounded && !state.limp) {
    refs.footL.current.rotation.x = -legL;
    refs.footR.current.rotation.x = -legR;
  } else {
    ease(refs.footL.current, 'x', t.footL);
    ease(refs.footR.current, 'x', t.footR);
  }
}
