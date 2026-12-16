// The crocodile: one lurks in the middle of a cove off the shore, all but its eyes and the ridge of its
// back under water, drifting slowly about its spot. When the bird comes near and low (swimming,
// wading, or skimming the water), it makes up its mind: half the time it lets the bird be
// (for a few seconds: a bird that hangs about gets considered again); otherwise it sprints at it and lunges, and if the jaws close with the
// bird in reach, the bird is eaten. A bird that flies off fast enough gets away.
// The model is a rigged crocodile (converted GLB: five clips, played in place; see the commit notes).
import { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF, useTexture } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { PLANET, SEA, rng } from './world.js';
import { THREAT } from './threats.js';

const BASE = import.meta.env.BASE_URL;
const MODEL_URL = `${BASE}models/crocodile.glb`;
const COUNT = 1; // just the one
const SCALE = 0.015; // the model is in cm and 4.2 m long: ×1.5 makes a 6.3 m crocodile
const R = PLANET.radius + SEA; // the water's surface, from the planet's centre

/* ---------- Behaviour ---------- */
const MIN_DEPTH = 0.6; // m of water a crocodile needs under it
const HOME_RANGE = 7; // m: how far it drifts from its spot
const DRIFT_SPEED = 0.6; // m/s
const NOTICE = 14; // m: the bird comes this close (and low) and the crocodile decides
const LOW = 4; // m above the water: "low"
const FORGET = 22; // m: it gives up a chase once the bird is this far off
const RECONSIDER = 3; // s: after letting the bird be, it thinks again this soon if the bird is still about
const ATTACK_CHANCE = 0.5;
const SPRINT = 9; // m/s
const CHASE_TIME = 6; // s: then it gives up
const LUNGE_RANGE = 4; // m: close enough to lunge
const BITE_AT = 0.55; // s into the lunge: the jaws snap shut
const BITE_REACH = 2.2; // m from the snout: the bird is caught
const REST = 4; // s after a lunge before it can be roused again
const LURK_Y = -0.75; // m: the model's origin below the surface while lurking (eyes just out)
const SWIM_Y = -0.65; // ...while swimming
const SNOUT = 3.0; // m ahead of the origin: the snout (scaled)

const depthAt = (dir) => SEA - PLANET.height(dir);

/** Spots in the middle of a stretch of water near land, well apart. */
function crocHomes() {
  const r = rng(9191);
  const cands = [];
  const N = 6000;
  const golden = Math.PI * (3 - Math.sqrt(5));
  const d = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    const y = 1 - ((i + 0.5) / N) * 2, ring = Math.sqrt(1 - y * y), th = golden * i;
    d.set(Math.cos(th) * ring, y, Math.sin(th) * ring);
    const depth = SEA - PLANET.height(d);
    if (depth < 1.2 || depth > 3.5) continue; // (a shore spot to start from: see toMiddle)
    // Land within about 8 m.
    t1.set(0, 1, 0).cross(d);
    if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0).cross(d);
    t1.normalize();
    t2.crossVectors(d, t1);
    let shore = false;
    for (let k = 0; k < 8 && !shore; k++) {
      const a = (k / 8) * Math.PI * 2;
      q.copy(d).addScaledVector(t1, Math.cos(a) * 0.08).addScaledVector(t2, Math.sin(a) * 0.08).normalize();
      if (PLANET.height(q) > SEA + 0.2) shore = true;
    }
    if (shore) cands.push(d.clone());
  }
  const homes = [];
  while (cands.length && homes.length < COUNT) {
    const c = cands.splice(Math.floor(r() * cands.length), 1)[0];
    if (homes.every((h) => h.angleTo(c) > 0.55)) homes.push(c);
  }
  return homes.map(toMiddle);
}

/**
 * From a spot by the shore to the middle of its stretch of water: on a 1 m grid around it, each
 * water cell's distance to the nearest land; then uphill on that, to the point farthest from every
 * shore (the middle of the cove or lake, not of the open sea beyond).
 */
function toMiddle(spot) {
  const n = 30, size = 2 * n + 1, at = (i, j) => (j + n) * size + (i + n);
  const t1 = new THREE.Vector3(0, 1, 0).cross(spot);
  if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0).cross(spot);
  t1.normalize();
  const t2 = new THREE.Vector3().crossVectors(spot, t1);
  const dirOf = (i, j) => spot.clone().multiplyScalar(PLANET.radius).addScaledVector(t1, i).addScaledVector(t2, j).normalize();
  // Distance to land (water shallower than 0.3 m counts as shore), spreading out from the land.
  const dist = new Float32Array(size * size).fill(1e9), queue = [];
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
    if (depthAt(dirOf(i, j)) <= 0.3) { dist[at(i, j)] = 0; queue.push(i, j); }
  }
  for (let h = 0; h < queue.length; h += 2) {
    const i = queue[h], j = queue[h + 1], d0 = dist[at(i, j)];
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const a = i + di, b = j + dj;
      if ((!di && !dj) || Math.abs(a) > n || Math.abs(b) > n) continue;
      const d = d0 + (di && dj ? Math.SQRT2 : 1);
      if (dist[at(a, b)] > d) { dist[at(a, b)] = d; queue.push(a, b); }
    }
  }
  let i = 0, j = 0;
  for (let step = 0; step < 4 * n; step++) {
    let bi = i, bj = j;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const a = i + di, b = j + dj;
      if (Math.abs(a) < n && Math.abs(b) < n && dist[at(a, b)] > dist[at(bi, bj)]) { bi = a; bj = b; }
    }
    if (bi === i && bj === j) break;
    i = bi; j = bj;
  }
  return dirOf(i, j);
}
export const CROC_HOMES = crocHomes();
if (typeof window !== 'undefined') window.crocHomes = () => CROC_HOMES.map((d) => d.clone().multiplyScalar(R)); // (for tests)

const tangent = (v, up) => v.addScaledVector(up, -v.dot(up)).normalize();

function makeCroc(home, i) {
  const r = rng(700 + i);
  const fwd = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5);
  return {
    home, r,
    dir: home.clone(), heading: tangent(fwd, home),
    mode: 'lurk', // lurk | chase | lunge | rest
    wander: home.clone(), wanderT: 0,
    calm: 0, // s left before it considers the bird again
    timer: 0, bitten: false, rise: 0, y: LURK_Y, speed: 0,
  };
}

/* ---------- Drawing ---------- */
function useCrocModel() {
  const { scene, animations } = useGLTF(MODEL_URL);
  const [albedo, normal, rough, eye] = useTexture([
    `${BASE}models/crocodile_albedo.jpg`, `${BASE}models/crocodile_normal.jpg`, `${BASE}models/crocodile_rough.jpg`, `${BASE}models/crocodile_eye.jpg`,
  ]);
  return useMemo(() => {
    for (const t of [albedo, normal, rough, eye]) { t.anisotropy = 4; }
    albedo.colorSpace = THREE.SRGBColorSpace;
    eye.colorSpace = THREE.SRGBColorSpace;
    const skin = new THREE.MeshStandardMaterial({ map: albedo, normalMap: normal, roughnessMap: rough, roughness: 1, metalness: 0 });
    const eyes = new THREE.MeshStandardMaterial({ map: eye, roughness: 0.15, emissive: new THREE.Color('#3a2a00'), emissiveIntensity: 0.4 });
    scene.traverse((o) => {
      if (!o.isMesh) return;
      o.material = /Eyes/.test(o.name) ? eyes : skin;
      o.frustumCulled = false; // the skinned pose reaches outside the rest pose's bounds
    });
    return { scene, animations };
  }, [scene, animations, albedo, normal, rough, eye]);
}

function Croc({ croc }) {
  const { scene, animations } = useCrocModel();
  const group = useRef();
  const inst = useMemo(() => {
    const root = cloneSkinned(scene);
    const mixer = new THREE.AnimationMixer(root);
    const actions = {};
    for (const clip of animations) {
      const a = mixer.clipAction(clip);
      if (clip.name === 'bite') { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      actions[clip.name] = a;
    }
    actions.lurk.time = croc.r() * 4; // not all in step
    croc.obj = root; // (for tests)
    actions.lurk.play();
    return { root, mixer, actions, current: 'lurk' };
  }, [scene, animations, croc]);
  useEffect(() => () => inst.mixer.stopAllAction(), [inst]);

  const tmp = useMemo(() => ({ up: new THREE.Vector3(), to: new THREE.Vector3(), right: new THREE.Vector3(), m: new THREE.Matrix4(), next: new THREE.Vector3(), snout: new THREE.Vector3(), bird: new THREE.Vector3() }), []);

  const play = (name, rate = 1, fade = 0.3) => {
    const a = inst.actions[name];
    a.setEffectiveTimeScale(rate);
    if (inst.current === name) return;
    a.reset().play();
    inst.actions[inst.current].crossFadeTo(a, fade, false);
    inst.current = name;
  };

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const c = croc;
    const { up, to, right, m, next, snout, bird } = tmp;
    up.copy(c.dir);
    const p = THREAT.player;
    // The bird, relative to this crocodile: its distance across the water and its height above it.
    let dist = Infinity, low = false;
    const alive = p && !p.broken && !(p.limp > 0);
    if (alive) {
      bird.copy(p.pos).sub(PLANET.center);
      const birdR = bird.length();
      dist = bird.normalize().angleTo(c.dir) * R;
      low = birdR - R < LOW;
    }

    // Making up its mind, once per encounter.
    c.calm -= dt;
    if (c.mode === 'lurk' && alive && low && dist < NOTICE && c.calm <= 0) {
      if (c.r() < ATTACK_CHANCE) { c.mode = 'chase'; c.timer = 0; }
      else c.calm = RECONSIDER;
    }

    // Where it heads, and how fast.
    let goal = null, speed = 0;
    if (c.mode === 'lurk') {
      c.wanderT -= dt;
      if (c.wanderT <= 0) {
        // A new spot to drift to, near home and in deep enough water.
        c.wanderT = 6 + c.r() * 10;
        for (let k = 0; k < 8; k++) {
          right.set(c.r() - 0.5, c.r() - 0.5, c.r() - 0.5);
          tangent(right, c.home);
          next.copy(c.home).addScaledVector(right, (HOME_RANGE / R) * c.r()).normalize();
          if (depthAt(next) > MIN_DEPTH) { c.wander.copy(next); break; }
        }
      }
      if (c.wander.angleTo(c.dir) * R > 0.8) { goal = c.wander; speed = DRIFT_SPEED; }
    } else if (c.mode === 'chase') {
      c.timer += dt;
      goal = bird; speed = SPRINT;
      if (!alive || dist > FORGET || c.timer > CHASE_TIME) { c.mode = 'rest'; c.timer = 0; }
      else if (dist < LUNGE_RANGE && low) { c.mode = 'lunge'; c.timer = 0; c.bitten = false; }
    } else if (c.mode === 'lunge') {
      c.timer += dt;
      if (alive) { goal = bird; speed = 1.5; }
      // The jaws snap: caught if the bird is within reach of the snout.
      if (!c.bitten && c.timer >= BITE_AT) {
        c.bitten = true;
        snout.copy(c.dir).multiplyScalar(R + c.y + 0.8).addScaledVector(c.heading, SNOUT).add(PLANET.center);
        if (alive && snout.distanceTo(p.pos) < BITE_REACH && THREAT.eat) THREAT.eat(up.clone());
      }
      if (c.timer > inst.actions.bite.getClip().duration) { c.mode = 'rest'; c.timer = 0; }
    } else if (c.mode === 'rest') {
      c.timer += dt;
      goal = c.home; speed = DRIFT_SPEED * 1.5;
      if (c.timer > REST) c.mode = 'lurk';
    }

    // Turn toward the goal and move, staying in the water.
    if (goal) {
      to.copy(goal).sub(up.clone().multiplyScalar(goal.dot(up)));
      if (to.lengthSq() > 1e-10) {
        to.normalize();
        const turn = c.mode === 'lurk' || c.mode === 'rest' ? 0.6 : 4;
        c.heading.lerp(to, 1 - Math.exp(-turn * dt));
        tangent(c.heading, up);
      }
    }
    c.speed += (speed - c.speed) * (1 - Math.exp(-3 * dt));
    if (c.speed > 0.01) {
      next.copy(c.dir).addScaledVector(c.heading, (c.speed * dt) / R).normalize();
      if (depthAt(next) > MIN_DEPTH) {
        // Keep the heading tangent as it travels round the planet.
        c.dir.copy(next);
        tangent(c.heading, c.dir);
      } else c.speed = 0; // the shore: it stops there
    }

    // Animation and how deep it rides: low and still while lurking, higher when swimming, rearing
    // out of the water in the lunge.
    if (c.mode === 'lunge') play('bite', 1, 0.15);
    else if (c.speed > 4) play('sprint', THREE.MathUtils.clamp(c.speed / 7, 0.7, 1.4), 0.25);
    else if (c.speed > 0.25) play('swim', THREE.MathUtils.clamp(c.speed / 1.2, 0.5, 1.5), 0.5);
    else play('lurk', 1, 0.6);
    const yGoal = c.mode === 'lurk' ? LURK_Y : SWIM_Y;
    c.y += (yGoal - c.y) * (1 - Math.exp(-2 * dt));
    const rear = c.mode === 'lunge' ? Math.sin(Math.min(1, c.timer / 0.9) * Math.PI) * 0.4 : 0;
    inst.mixer.update(dt);

    // Place it: standing along the local up, facing its heading (the model faces +z, up +y).
    right.crossVectors(up, c.heading).normalize();
    m.makeBasis(right, up, c.heading);
    const g = group.current;
    g.quaternion.setFromRotationMatrix(m);
    g.position.copy(c.dir).multiplyScalar(R + c.y + rear).add(PLANET.center);
  });

  return (
    <group ref={group}>
      <primitive object={inst.root} scale={SCALE} />
    </group>
  );
}

export default function Crocodiles() {
  const crocs = useMemo(() => CROC_HOMES.map(makeCroc), []);
  useEffect(() => {
    if (new URLSearchParams(location.search).has('debug')) { window.crocs = crocs; window.__threatPlayer = () => THREAT.player; } // (for tests)
  }, [crocs]);
  return (
    <Suspense fallback={null}>
      {crocs.map((c, i) => <Croc key={i} croc={c} />)}
    </Suspense>
  );
}

useGLTF.preload(MODEL_URL);
