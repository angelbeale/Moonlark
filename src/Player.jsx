import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Character, useCharacterRefs, animateCharacter } from './Character.jsx';
import { COLLIDERS } from './flora.js';
import * as THREE from 'three';
import {
  BODIES, PLANET, SEA, jumpSpeed, jumpApex, escapeSpeed, spaceGravityFactor, GRAVITY_BOOST_RATE, JET_THRUST, JET_FUEL_TIME, JET_REFILL_TIME, gravityAt, groundRadius, startDirection,
  WALK_SPEED, WATER_SPEED, START_SPEED, MAX_SPEED, GROUND_ACCEL, GROUND_FRICTION, BRAKE, TURN_RATE,
  AIR_ACCEL, AIR_DRAG, ATMOSPHERE_HEIGHT,
} from './world.js';

const V = () => new THREE.Vector3();


const LOST_DISTANCE = 4000; // beyond this from the planet you're adrift: HUD suggests respawning

/** Project v onto the plane perpendicular to up and normalize, with a fallback if degenerate. */
function tangentize(v, up) {
  v.projectOnPlane(up);
  if (v.lengthSq() < 1e-6) v.set(1, 0, 0).projectOnPlane(up);
  if (v.lengthSq() < 1e-6) v.set(0, 0, 1).projectOnPlane(up);
  return v.normalize();
}

function spawnState() {
  const d = startDirection(COLLIDERS);
  const fwd = tangentize(new THREE.Vector3(0, 0, 1), d);
  return {
    pos: d.clone().multiplyScalar(groundRadius(PLANET, d) + 2),
    vel: V(),
    up: d.clone(), // smoothed local "up" (away from whatever gravity dominates)
    fwd, // camera heading, tangent to the surface
    face: fwd.clone(), // direction the character faces
    ground: null, // the body currently stood on, or null when airborne
    charge: 0, // seconds Space has been held on the ground (no upper limit)
    launchBody: null, // body the current jump left from
    escaped: false, // currently above that body's escape velocity
    fuel: 1, // jetpack fuel, 0..1
    boosting: false, // Space is acting as "increase gravity" (lasts until Space is released)
    boostTime: 0, // seconds the gravity boost has been held
    walk: 0,
    hudT: 0,
  };
}

/** Altitude above the nearest body's surface, and which body that is. */
function nearestSurface(p, tmpDir) {
  let best = null;
  let alt = Infinity;
  for (const b of BODIES) {
    tmpDir.copy(p).sub(b.center);
    const r = tmpDir.length();
    const a = r - groundRadius(b, tmpDir.divideScalar(r));
    if (a < alt) {
      alt = a;
      best = b;
    }
  }
  return { body: best, alt };
}

export default function Player({ hudRef, chargeRef, flashRef, fuelRef, onLockChange }) {
  const { camera, gl } = useThree();
  const refs = useCharacterRefs();
  const keys = useRef({});
  const look = useRef({ yaw: 0, pitch: 0.3, dist: 9 });
  const st = useRef(null);
  if (!st.current) st.current = spawnState();

  /* ---------- Input ---------- */
  useEffect(() => {
    const canvas = gl.domElement;
    const down = (e) => {
      keys.current[e.code] = true;
      if (e.code === 'Space') e.preventDefault();
      if (e.code === 'KeyR' && !e.repeat) st.current = spawnState();
    };
    const up = (e) => (keys.current[e.code] = false);
    const move = (e) => {
      if (document.pointerLockElement !== canvas) return;
      look.current.yaw -= e.movementX * 0.0025;
      look.current.pitch = THREE.MathUtils.clamp(look.current.pitch + e.movementY * 0.0025, -0.35, 1.35);
    };
    const wheel = (e) => {
      look.current.dist = THREE.MathUtils.clamp(look.current.dist + e.deltaY * 0.01, 3.5, 40);
    };
    const click = () => canvas.requestPointerLock();
    const lockChange = () => onLockChange(document.pointerLockElement === canvas);
    const blur = () => (keys.current = {});
    const mouseDown = (e) => { if (e.button === 2) keys.current.MouseRight = true; };
    const mouseUp = (e) => { if (e.button === 2) keys.current.MouseRight = false; };
    const noMenu = (e) => e.preventDefault();

    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('mousemove', move);
    window.addEventListener('mousedown', mouseDown);
    window.addEventListener('mouseup', mouseUp);
    canvas.addEventListener('contextmenu', noMenu);
    window.addEventListener('blur', blur);
    canvas.addEventListener('wheel', wheel, { passive: true });
    canvas.addEventListener('click', click);
    document.addEventListener('pointerlockchange', lockChange);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mousedown', mouseDown);
      window.removeEventListener('mouseup', mouseUp);
      canvas.removeEventListener('contextmenu', noMenu);
      window.removeEventListener('blur', blur);
      canvas.removeEventListener('wheel', wheel);
      canvas.removeEventListener('click', click);
      document.removeEventListener('pointerlockchange', lockChange);
    };
  }, [gl, onLockChange]);

  /* ---------- Simulation ---------- */
  const tmp = useRef({
    up: V(), right: V(), wish: V(), vTan: V(), d: V(), g: V(), rel: V(), thrust: V(), target: V(), desired: V(), m: new THREE.Matrix4(),
  }).current;

  // One fixed-size simulation step. Called several times per rendered frame when needed.
  const tick = (dt) => {
    const s = st.current;
    const k = keys.current;
    const L = look.current;
    const { up, right, wish, vTan, d, g, rel } = tmp;

    // Gravity: every body pulls, weaker with distance (inverse square).
    gravityAt(s.pos, g);
    const gMag = g.length();

    // Local "up": the surface normal when standing, otherwise away from the net pull.
    if (s.ground) d.copy(s.pos).sub(s.ground.center).normalize();
    else if (gMag > 1e-4) d.copy(g).divideScalar(-gMag);
    else d.copy(s.up);
    s.up.lerp(d, 1 - Math.exp(-(s.ground ? 20 : 3) * dt));
    if (s.up.lengthSq() < 1e-6) s.up.copy(d);
    s.up.normalize();
    up.copy(s.up);

    // Camera heading: apply mouse yaw around local up, keep it tangent.
    tangentize(s.fwd.applyAxisAngle(up, L.yaw), up);
    L.yaw = 0;
    right.crossVectors(s.fwd, up).normalize();

    // Input direction from WASD, relative to the camera (unit length, or zero).
    const ix = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
    const iz = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
    const planetDir = rel.copy(s.pos).normalize();
    const waterDepth = SEA - PLANET.height(planetDir); // > 0 where the ground is under water
    const inWater = s.ground === PLANET && waterDepth > 0.2;
    // Space is a gravity boost if pressed while above escape velocity; it stays one until released.
    if (k.Space && !s.ground && s.escaped && !s.boosting && s.charge === 0) s.boosting = true;
    if (!k.Space) s.boosting = false;
    s.boostTime = s.boosting && !s.ground ? s.boostTime + dt : 0;
    const boostMult = 1 + GRAVITY_BOOST_RATE * s.boostTime; // back to ×1 the moment Space is released
    const spaceMult = spaceGravityFactor(s.pos.length()); // ×3 out in space beyond the atmosphere
    const gMult = boostMult * spaceMult;
    const charging = !!s.ground && !!k.Space && !s.boosting;
    wish.set(0, 0, 0).addScaledVector(s.fwd, iz).addScaledVector(right, ix);
    const hasInput = wish.lengthSq() > 0;
    if (hasInput) wish.normalize();

    // Split velocity into "along the ground" (vTan) and "away from the surface" (vUp).
    let vUp = s.vel.dot(up);
    vTan.copy(s.vel).addScaledVector(up, -vUp);
    let sp = vTan.length();
    const maxSpeed = MAX_SPEED * (inWater ? WATER_SPEED : 1);
    const jetOn = !!(k.KeyF || k.MouseRight) && s.fuel > 0;

    if (s.ground) {
      if (hasInput) {
        const accel = GROUND_ACCEL * (k.ShiftLeft || k.ShiftRight ? 2 : 1);
        if (sp < 0.5) {
          vTan.copy(wish).multiplyScalar(Math.min(maxSpeed, Math.max(sp, START_SPEED)));
        } else {
          const dir = d.copy(vTan).divideScalar(sp);
          if (dir.dot(wish) < -0.3) {
            sp = Math.max(0, sp - BRAKE * dt); // pushing against your motion: brake
          } else {
            dir.lerp(wish, 1 - Math.exp(-TURN_RATE * dt)).normalize(); // steer, keeping speed
            // Above walking top speed, friction pulls you back down, unless the jet is firing.
            sp = sp > maxSpeed
              ? (jetOn ? sp : Math.max(maxSpeed, sp - GROUND_FRICTION * dt))
              : Math.min(maxSpeed, sp + accel * dt);
          }
          vTan.copy(dir).multiplyScalar(sp);
        }
      } else if (sp > 0 && !jetOn) {
        vTan.multiplyScalar(Math.max(0, sp - GROUND_FRICTION * dt) / sp); // friction
      }
    } else {
      // Airborne: keep momentum. WASD gives a little thrust, but can't push you past MAX_SPEED.
      if (hasInput && vTan.dot(wish) < MAX_SPEED) vTan.addScaledVector(wish, AIR_ACCEL * dt);
      // Air resistance from the planet's atmosphere only (the moon has none), thinning with altitude.
      const planetAlt = Math.max(0, s.pos.length() - groundRadius(PLANET, planetDir));
      vTan.multiplyScalar(Math.exp(-AIR_DRAG * Math.exp(-planetAlt / ATMOSPHERE_HEIGHT) * dt));
    }

    // Charged jump: holding Space on the ground builds power; releasing it launches.
    let jumped = false;
    if (charging) {
      s.charge += dt;
    } else if (s.charge > 0) {
      if (s.ground) {
        vUp = jumpSpeed(s.charge);
        jumped = true;
        s.launchBody = s.ground;
      }
      s.charge = 0;
    }

    // Jetpack: thrust perpendicular to gravity only (along the ground, never up), toward WASD
    // or the facing direction. Burns fuel; recharges whenever it isn't firing.
    const thrust = tmp.thrust.set(0, 0, 0);
    if (jetOn) {
      s.fuel = Math.max(0, s.fuel - dt / JET_FUEL_TIME);
      thrust.copy(hasInput ? wish : s.face);
      if (gMag > 1e-4) thrust.addScaledVector(g, -thrust.dot(g) / (gMag * gMag)); // remove any part along gravity
      if (thrust.lengthSq() > 1e-8) thrust.normalize().multiplyScalar(JET_THRUST);
    } else {
      s.fuel = Math.min(1, s.fuel + dt / JET_REFILL_TIME); // recharges over time, anywhere
    }

    s.vel.copy(vTan).addScaledVector(up, vUp).addScaledVector(g, dt * gMult).addScaledVector(thrust, dt);
    s.pos.addScaledVector(s.vel, dt);

    // Ground collision against every body, using the same height functions as their meshes.
    const prevGround = s.ground;
    s.ground = null;
    for (const b of BODIES) {
      rel.copy(s.pos).sub(b.center);
      const r = rel.length();
      rel.divideScalar(r);
      const gr = groundRadius(b, rel);
      // While walking, follow the ground down slopes instead of skipping off every bump.
      const stick = !jumped && prevGround === b && s.vel.dot(rel) <= 0 && r - gr < 0.6;
      if (r <= gr || stick) {
        s.pos.copy(b.center).addScaledVector(rel, gr);
        const vn = s.vel.dot(rel);
        if (vn < 0) s.vel.addScaledVector(rel, -vn);
        s.ground = b;
      }
    }

    // Escape velocity: flash the screen the moment you're fast enough to leave the body you jumped from.
    if (s.ground) {
      s.launchBody = null;
      s.escaped = false;
    } else if (s.launchBody) {
      const r = rel.copy(s.pos).sub(s.launchBody.center).length();
      s.escaped = s.vel.length() >= escapeSpeed(s.launchBody, r);
    }
    // Red screen pulse for as long as you're above escape velocity.
    flashRef.current?.classList.toggle('active', s.escaped);

    // Bump into tree trunks and boulders (unless you're above them).
    for (const t of COLLIDERS) {
      d.copy(s.pos).sub(t.base);
      const reach = t.radius + 4;
      if (d.lengthSq() > reach * reach) continue;
      const above = d.dot(up);
      if (above > t.height || above < -1) continue;
      d.projectOnPlane(up);
      const dist = d.length();
      const min = t.radius + 0.3;
      if (dist < min && dist > 1e-5) {
        s.pos.addScaledVector(d, (min - dist) / dist);
        const into = s.vel.dot(d) / dist;
        if (into < 0) s.vel.addScaledVector(d, -into / dist);
      }
    }

    // Character orientation: stand along local up, turn toward the movement direction.
    tangentize(s.fwd, up);
    tangentize(s.face, up);
    const hSpeed = vTan.length();
    if (hasInput) tangentize(s.face.lerp(wish, 1 - Math.exp(-12 * dt)), up);

    const root = refs.root.current;
    tmp.m.makeBasis(right.crossVectors(up, s.face).normalize(), up, s.face);
    root.quaternion.setFromRotationMatrix(tmp.m);
    root.position.copy(s.pos);

    if (chargeRef.current) {
      const el = chargeRef.current;
      const showGravity = !s.ground && (s.escaped || s.boosting);
      el.style.opacity = (s.charge > 0 && s.ground) || showGravity ? '1' : '0';
      el.classList.toggle('gravity', showGravity);
      if (showGravity) {
        el.classList.remove('escape');
        el.firstChild.style.width = `${(1 - Math.exp(-(boostMult - 1) / 4)) * 100}%`;
        el.lastChild.textContent = s.boosting ? `GRAVITY ×${boostMult.toFixed(1)}` : 'HOLD SPACE: INCREASE GRAVITY';
      } else if (s.charge > 0 && s.ground) {
        const r0 = rel.copy(s.pos).sub(s.ground.center).length();
        const vJump = jumpSpeed(s.charge);
        // Launch speed includes your running speed, so a running jump escapes sooner.
        const escapes = Math.hypot(vJump, hSpeed) >= escapeSpeed(s.ground, r0);
        const h = jumpApex(s.ground, r0, vJump);
        el.classList.toggle('escape', escapes);
        el.firstChild.style.width = `${escapes || h === Infinity ? 100 : (1 - Math.exp(-h / 150)) * 100}%`;
        el.lastChild.textContent = escapes
          ? `ESCAPE ${s.ground.name.toUpperCase()}`
          : h >= 1000 ? `${(h / 1000).toFixed(1)} km` : `${h.toFixed(0)} m`;
      }
    }

    // Jet flames flicker while firing; fuel gauge.
    for (const f of [refs.flameL.current, refs.flameR.current]) {
      f.visible = jetOn;
      if (jetOn) f.scale.set(1, 0.75 + Math.random() * 0.6, 1);
    }
    if (fuelRef.current) {
      fuelRef.current.firstChild.style.width = `${s.fuel * 100}%`;
      fuelRef.current.classList.toggle('low', s.fuel < 0.2);
      fuelRef.current.classList.toggle('firing', jetOn);
    }

    // Articulated animation: walk cycle, crouch while charging, leap / fall / jet poses.
    s.walk += Math.min(hSpeed, 14) * dt * 2 + Math.max(0, hSpeed - 14) * dt * 0.5;
    animateCharacter(
      refs,
      {
        grounded: !!s.ground,
        speed: hSpeed,
        walk: s.walk,
        crouch: s.ground && s.charge > 0 ? 1 - Math.exp(-s.charge * 2) : 0,
        jetting: jetOn,
        rising: s.vel.dot(up) > 1,
        shake: s.charge > 2 ? Math.sin(s.charge * 60) * 0.02 * Math.min(s.charge - 2, 3) : 0,
      },
      dt,
      WALK_SPEED,
    );

    // Third-person camera: pulls back with altitude so the world stays in view.
    const near = nearestSurface(s.pos, d);
    const { target, desired } = tmp;
    const dist = L.dist + Math.max(0, near.alt) * 0.6;
    target.copy(s.pos).addScaledVector(up, 1.6);
    desired
      .copy(target)
      .addScaledVector(s.fwd, -Math.cos(L.pitch) * dist)
      .addScaledVector(up, Math.sin(L.pitch) * dist);
    // If a hill is between the character and the camera, pull the camera in in front of it.
    if (near.alt < 60) {
      const steps = 14;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        rel.copy(target).lerp(desired, t);
        const r = rel.distanceTo(near.body.center);
        rel.sub(near.body.center).divideScalar(r);
        if (r < groundRadius(near.body, rel) + 0.5) {
          desired.lerp(target, 1 - Math.max(0.15, (i - 1) / steps));
          break;
        }
      }
    }
    for (const b of BODIES) {
      // keep the camera above every body's terrain
      rel.copy(desired).sub(b.center);
      const r = rel.length();
      rel.divideScalar(r);
      const minR = groundRadius(b, rel) + 0.7;
      if (r < minR) desired.copy(b.center).addScaledVector(rel, minR);
    }
    camera.position.lerp(desired, 1 - Math.exp(-14 * dt));
    camera.up.copy(up);
    camera.lookAt(target);

    // Stretch the view range with altitude so nothing gets clipped away.
    const camAlt = Math.max(0, nearestSurface(camera.position, d).alt);
    const far = 4000 + camera.position.length() * 4;
    const nearPlane = Math.max(0.1, camAlt * 0.002);
    if (Math.abs(camera.far - far) > far * 0.05 || Math.abs(camera.near - nearPlane) > nearPlane * 0.2) {
      camera.far = far;
      camera.near = nearPlane;
      camera.updateProjectionMatrix();
    }

    // HUD (written straight to the DOM a few times a second, no React re-render).
    s.hudT -= dt;
    if (s.hudT <= 0 && hudRef.current) {
      s.hudT = 0.15;
      const lost = s.pos.length() > LOST_DISTANCE;
      hudRef.current.textContent =
        `${s.ground ? `on the ${s.ground.name}` : `near the ${near.body.name}`}  ·  ` +
        `altitude ${Math.max(0, near.alt).toFixed(1)} m  ·  speed ${s.vel.length().toFixed(1)} m/s  ·  ` +
        `gravity ${(gMag * gMult).toFixed(2)} m/s²${gMult > 1.01 ? ` (×${gMult.toFixed(1)})` : ''}${spaceMult > 1.01 ? '  ·  in space' : ''}${inWater ? (waterDepth > 1.9 ? `  ·  underwater (${waterDepth.toFixed(1)} m deep)` : '  ·  wading') : ''}${lost ? '  ·  LOST IN SPACE: press R' : ''}`;
    }
  };

  // Run the simulation in small fixed steps so speed and jump charge are the same at any frame rate.
  useFrame((_, rawDt) => {
    let remaining = Math.min(rawDt, 0.25);
    while (remaining > 1e-6) {
      const h = Math.min(remaining, 1 / 60);
      tick(h);
      remaining -= h;
    }
  });

  return <Character refs={refs} />;
}
