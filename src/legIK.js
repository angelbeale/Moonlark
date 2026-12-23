// Paws on the ground (user: the dogs and the wolf always standing on the real ground): after a
// creature's clip has posed it (made for flat ground), each paw is moved by how far the real ground
// under it differs from that flat ground. The body is first lowered as far as the lowest paw needs
// (never more than maxDrop), then each leg bends at its knee to reach its paw's spot and turns at its
// top to point there; the paw keeps the turn the clip gave it. Only for creatures on the screen.
// A paw lifted in its stride is left as its clip has it (LIFT_FADE): moving paws in the air to match the
// ground under them made running legs flail (user: "feet spinning"); and the height of the real
// ground under each paw is eased (EASE per s): under a running creature it changes a lot frame to frame.
// The animation mixer only writes a bone when its clip's value changed since the last frame (three's
// PropertyMixer): in a held pose our turn of the frame before would stay and be turned again, frame
// after frame (user: the wolf's feet spinning). So each bone we turn keeps what we set and what the
// clip had; if it still holds ours at the next frame, the clip's is put back first (restore).
import * as THREE from 'three';

const LIFT_FADE = 0.15; // m over its down height: by here a paw is lifted and not moved
const EASE = 12;
const RATE = 2.5; // m/s: the most a paw's move changes (a paw coming down in a gallop: no sudden swing)

const _H = new THREE.Vector3(), _K = new THREE.Vector3(), _P = new THREE.Vector3(), _T = new THREE.Vector3();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _n = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _pq = new THREE.Quaternion();
const _e = [];

/**
 * The legs of a model: each a chain of bone names from its top to its paw (the bend at the second).
 * plant: its paw bone's height over the ground when it's down (m, world); down: a paw lower than this
 * in the clip is down (its clip's own height, a hover or a dip, put right: on the ground); higher, it's
 * lifted by what's over down.
 */
export function makeRig(root, chains, plant = 0, down = 0) {
  const byName = new Map();
  root.traverse((o) => { if (o.isBone) byName.set(o.name, o); });
  const legs = [];
  for (const chain of chains) {
    const bones = chain.map((n) => byName.get(n));
    if (bones.some((b) => !b)) return null;
    legs.push({ bones, paw: bones[bones.length - 1], pq: new THREE.Quaternion() });
  }
  return { legs, plant, down };
}

function setWorldQuat(b, q) {
  const u = (b.userData.ik ??= { clip: new THREE.Quaternion(), set: new THREE.Quaternion(), on: false });
  if (!u.on) { u.clip.copy(b.quaternion); u.on = true; } // (the clip's, before our first turn this frame)
  b.parent.getWorldQuaternion(_pq);
  b.quaternion.copy(_pq.invert().multiply(q));
  u.set.copy(b.quaternion);
  b.updateMatrixWorld(true);
}

/** Puts back the clip's turn on any bone still holding ours from the frame before (see the top). */
export function restore(rig) {
  for (const leg of rig.legs) for (const b of leg.bones) {
    const u = b.userData.ik;
    if (!u?.on) continue;
    if (b.quaternion.equals(u.set)) b.quaternion.copy(u.clip);
    u.on = false;
  }
}

function solveLeg(leg, up, move) {
  const [b0, b1] = leg.bones, paw = leg.paw;
  paw.getWorldQuaternion(leg.pq);
  b0.getWorldPosition(_H); b1.getWorldPosition(_K); paw.getWorldPosition(_P);
  _T.copy(_P).addScaledVector(up, move);
  // The bend: the knee opened or closed till top to paw is as far as top to its spot.
  const a = _K.distanceTo(_H), c = _P.distanceTo(_K);
  if (a < 1e-5 || c < 1e-5) return;
  const d0 = _P.distanceTo(_H), d1 = THREE.MathUtils.clamp(_T.distanceTo(_H), Math.abs(a - c) + 1e-4, (a + c) * 0.995);
  const ang = (d) => Math.acos(THREE.MathUtils.clamp((a * a + c * c - d * d) / (2 * a * c), -1, 1));
  _n.crossVectors(_a.subVectors(_H, _K), _b.subVectors(_P, _K));
  const turn = ang(d1) - ang(d0);
  if (_n.lengthSq() > 1e-12 && Math.abs(turn) > 1e-5) {
    _q.setFromAxisAngle(_n.normalize(), turn);
    b1.getWorldQuaternion(_q2);
    setWorldQuat(b1, _q.multiply(_q2));
  }
  // The aim: the whole leg turned at its top to point at the spot.
  paw.getWorldPosition(_P);
  _a.subVectors(_P, _H); _b.subVectors(_T, _H);
  if (_a.lengthSq() > 1e-12 && _b.lengthSq() > 1e-12) {
    _q.setFromUnitVectors(_a.normalize(), _b.normalize());
    b0.getWorldQuaternion(_q2);
    setWorldQuat(b0, _q.multiply(_q2));
  }
  setWorldQuat(paw, leg.pq);
}

/** (Tests: each paw's height over the real ground now, m.) */
export const pawHeights = (rig, heightAbove) => rig.legs.map((l) => +heightAbove(l.paw.getWorldPosition(_T)).toFixed(3));

/**
 * Its paws onto the ground. model: the object lowered (moved along its own y, in its parent's units,
 * `scale` world m each); up: its world up; origin: the world spot its feet stand on (the clip's flat
 * ground); heightAbove(p): how high world point p is above the real ground (m); weight 0-1 (eased in
 * and out by the caller).
 */
export function groundLegs(rig, model, scale, up, origin, heightAbove, weight, maxDrop = 0.5, maxLift = 0.7, dt = 1 / 60) {
  if (!rig) return;
  restore(rig);
  if (weight <= 0.001) return;
  model.updateWorldMatrix(true, true);
  _e.length = 0;
  let low = 0;
  for (const leg of rig.legs) {
    leg.paw.getWorldPosition(_P);
    const raw = _a.subVectors(_P, origin).dot(up); // its height over the clip's ground
    const want = rig.plant + Math.max(0, raw - rig.down);
    const h = heightAbove(_P);
    const down = 1 - THREE.MathUtils.smoothstep(raw - rig.down, 0, LIFT_FADE); // (1: on the ground in its clip; 0: lifted)
    // The real ground under it against the clip's flat ground (eased: it's the ground that jumps about
    // under a running creature; its clip's own moves are taken at once).
    const g = Number.isFinite(h) ? raw - h : 0;
    leg.g = leg.g === undefined ? g : leg.g + (g - leg.g) * Math.min(1, dt * EASE);
    const to = THREE.MathUtils.clamp(want - raw + leg.g, -maxDrop * 2, maxLift) * down; // up (+) or down to the real ground
    const e = (leg.e = leg.e === undefined ? to : leg.e + THREE.MathUtils.clamp(to - leg.e, -RATE * dt, RATE * dt));
    leg.goal = want - h; leg.raw = raw; // (tests)
    _e.push(e);
    low = Math.min(low, e);
  }
  const drop = Math.max(-maxDrop, low) * weight;
  if (drop < -1e-4) {
    model.position.y += drop / scale;
    model.updateMatrixWorld(true);
  }
  rig.last = { e: _e.map((x) => +x.toFixed(3)), drop: +drop.toFixed(3), goal: rig.legs.map((l) => +(Number.isFinite(l.goal) ? l.goal : 0).toFixed(3)), raw: rig.legs.map((l) => +l.raw.toFixed(3)), dt: +dt.toFixed(3) }; // (tests)
  rig.legs.forEach((leg, i) => {
    const move = THREE.MathUtils.clamp(_e[i] * weight - drop, -maxLift, maxLift);
    if (Math.abs(move) > 1e-3) solveLeg(leg, up, move);
  });
}
