// An opening between the worlds (world.js makePortal), drawn: a smooth ring of rock for its lip, and a
// window across it showing the other world. The window shows the scene from the camera carried across
// to the other world's opening (portal.mat), with only that world's layer seen and everything on this
// side of that opening's plane cut away (an oblique near plane, so no material needs changing), drawn
// into a texture each frame and laid on the window where it falls on the screen. Only the opening
// nearest the camera, from as far off as the sky (FAR).
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { IslandFuzz } from './GroundFuzz.jsx';
import * as THREE from 'three';
import { PLANET, SEA, WORLDS, PORTAL_BIRD, nearestPortal, SUN_DIR } from './world.js';
import { LIGHT, PORTAL_VIEW } from './quality.js';
import { inSea, seaFog, LIGHT_AT } from './Sky.jsx';

// (One picture for every window: only the nearest opening draws one.)
let TARGET = null;
const PLAIN = LIGHT ? 15 : 30; // m (user; phones: 15, for speed): farther than this, the other world's plants are left out of the view (looking down
// from the sky the narrow view through goes up out of the pond there, into its sky: they'd hardly show)
const FAR = LIGHT ? 800 : 2500, FADE_FROM = LIGHT ? 500 : 1500, FADE_IN = 0.5; // (phones: nearer, user) // (the live view fades in from FAR to FADE_FROM, and over FADE_IN s once on)
// (Under it, always (user): the other world's sky overhead, glowing, seen from as far off as the opening is.)
const PATCH_GLOW = 1.8;
// (The water over the opening hides it from high up; so there, laid on the water: the same sky, soft
// edged, fading in from SKY_FROM m away to SKY_FULL.)
const SKY_FROM = 150, SKY_FULL = 450, SKY_GLOW = 1.3, SKY_ALPHA = 0.9;
const ZENITH_NIGHT = new THREE.Color(0.1, 0.145, 0.29), ZENITH_DAY = new THREE.Color(0.16, 0.38, 0.8); // (as Sky.jsx's, display colours) // m from the opening: nearer than this, the window is drawn (user: seen from the sky too)
// (Only the part of the screen the window covers is drawn into: from high up that's little, and most of
// the other world falls outside that narrow view and isn't drawn at all.)

/** Cut the camera's view off at the plane (normal n, point p, world): an oblique near plane. */
function nearPlaneAt(cam, n, p, plane, clip, q) {
  plane.setFromNormalAndCoplanarPoint(n, p).applyMatrix4(cam.matrixWorldInverse);
  const e = cam.projectionMatrix.elements;
  clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
  q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
  clip.multiplyScalar(2 / clip.dot(q));
  e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1; e[14] = clip.w;
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
}
// (Farther than SKY_ONLY m from the opening, from the air: in the window, not the other world but this one's own
// sky, drawn as it is (clouds moving and all) from the other opening's place, and tinted for the world it
// leads to (user 2026-12-26: speed; the ocean world, seen from the first, orange). Nearer, the live view.)
const SKY_ONLY = 60;
// (Washed over its light and shade: its brightness, in this colour, so much (a blue sky turns orange).)
const SKY_TINT = { AB: { colour: new THREE.Color(1.0, 0.5, 0.18), amount: 0.8 } };
const RINGS = 40, AROUND = 160;

/** The lip: from just under the plane at the waist, up and out to the lip ring; facing the water. */
function lipGeometry(P, colorFn) {
  const { u, a, b, C, waist, lip } = P;
  const n = RINGS + 2; // (the first ring: just under the plane at the waist)
  const pos = new Float32Array(n * (AROUND + 1) * 3), col = new Float32Array(pos.length);
  const p = new THREE.Vector3(), er = new THREE.Vector3(), N = new THREE.Vector3(), dir = new THREE.Vector3(), c = new THREE.Color();
  for (let j = 0; j <= AROUND; j++) {
    const th = (j / AROUND) * Math.PI * 2, kk = P.scale(th), w = waist * kk, l = lip * kk;
    er.copy(a).multiplyScalar(Math.cos(th)).addScaledVector(b, Math.sin(th));
    for (let i = 0; i < n; i++) {
      const t = Math.max(0, i - 1) / RINGS, rho = w + (l - w) * t * t, z = i === 0 ? -0.8 : P.lipAt(rho, th);
      p.copy(C).addScaledVector(er, rho).addScaledVector(u, z).toArray(pos, (i * (AROUND + 1) + j) * 3);
    }
  }
  const idx = [];
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < AROUND; j++) {
    const v = i * (AROUND + 1) + j, w = v + AROUND + 1;
    idx.push(v, w, v + 1, w, w + 1, v + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const nor = g.attributes.normal.array;
  // (Facing the water: up off the plane, toward the axis. Turned round where its triangles came out
  // facing the other way (the other world's frame is turned over: linkPortals), not only its shading,
  // or the side you see would be the back, left undrawn.)
  facing(g, u, nor.length);
  for (let k = 0; k < pos.length; k += 3) {
    p.fromArray(pos, k); N.fromArray(nor, k);
    dir.copy(p).normalize();
    colorFn(c, p.length() - PLANET.radius, 1 - Math.max(0, N.dot(dir)), dir).toArray(col, k);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

/** Turn g's triangles round if, on the whole (over its first n normal values), they face away from u. */
function facing(g, u, n) {
  let nor = g.attributes.normal.array, face = 0;
  for (let k = 0; k < n; k += 3) face += nor[k] * u.x + nor[k + 1] * u.y + nor[k + 2] * u.z;
  if (face >= 0) return;
  const idx = g.index.array;
  for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; }
  g.index.needsUpdate = true;
  g.computeVertexNormals();
}

/** The island in the opening: over its top out to its shelf's thin edge, back under the shelf to its
 * stem, and down the stem to just past the plane. */
function isleGeometry(P, colorFn) {
  const { u, a, b, C } = P, n = 48, m = 16, rows = n + 1 + m + 1;
  const pos = new Float32Array(rows * (AROUND + 1) * 3), col = new Float32Array(pos.length);
  const p = new THREE.Vector3(), er = new THREE.Vector3(), N = new THREE.Vector3(), dir = new THREE.Vector3(), c = new THREE.Color();
  for (let j = 0; j <= AROUND; j++) {
    const th = (j / AROUND) * Math.PI * 2, ri = P.isleAt(th);
    er.copy(a).multiplyScalar(Math.cos(th)).addScaledVector(b, Math.sin(th));
    const S = P.stemAt(th);
    for (let i = 0; i < rows; i++) {
      let rho, z;
      if (i <= n) { rho = ri * Math.pow(i / n, 0.7) * 0.9999; z = P.isleZ(rho, th); } // (the top)
      else if (i <= n + m) { rho = ri + ((S - ri) * (i - n)) / m; z = P.isleUnder(rho, th); } // (under the shelf, in to the stem)
      else { rho = S; z = -0.8; } // (just past the plane)
      p.copy(C).addScaledVector(er, rho).addScaledVector(u, z).toArray(pos, (i * (AROUND + 1) + j) * 3);
    }
  }
  const idx = [];
  for (let i = 0; i < rows - 1; i++) for (let j = 0; j < AROUND; j++) {
    const v = i * (AROUND + 1) + j, w = v + AROUND + 1;
    idx.push(v, w, v + 1, w, w + 1, v + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  facing(g, u, (AROUND + 1) * 3 * 8); // (outward: its top faces up off the plane)
  const nor = g.attributes.normal.array;
  for (let k = 0; k < pos.length; k += 3) {
    p.fromArray(pos, k); N.fromArray(nor, k);
    dir.copy(p).normalize();
    colorFn(c, p.length() - PLANET.radius, 1 - Math.max(0, N.dot(dir)), dir).toArray(col, k);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // (The shell layer's fur on its dry land (user), as on the planet's: GroundFuzz.jsx.)
  const fz = new Float32Array(pos.length / 3), sm = THREE.MathUtils.smoothstep;
  for (let k = 0; k < fz.length; k++) {
    p.fromArray(pos, k * 3); N.fromArray(nor, k * 3);
    dir.copy(p).normalize();
    const c = Math.min(1, Math.max(0.05, N.dot(dir))), slope = Math.sqrt(1 - c * c) / c;
    fz[k] = sm(p.length() - PLANET.radius, SEA + 0.25, SEA + 0.6) * (1 - sm(slope, 0.5, 0.75));
  }
  g.setAttribute('fuzz', new THREE.BufferAttribute(fz, 1));
  g.computeBoundingSphere();
  return g;
}

export default function Portal({ portal: P, material, colorFn, isleColorFn = colorFn, isleMaterial = material, isleFuzz = !P.world.rock }) {
  const lip = useMemo(() => lipGeometry(P, colorFn), [P, colorFn]);
  const isle = useMemo(() => isleGeometry(P, isleColorFn), [P, isleColorFn]);
  const disc = useRef(), sky = useRef();
  const it = useMemo(() => {
    const target = (TARGET ??= new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType }));
    const windowMat = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: target.texture }, uRes: { value: new THREE.Vector2(1, 1) }, uMix: { value: 0 }, uPatch: { value: new THREE.Color() }, uMurk: { value: 0 }, uTint: { value: new THREE.Color(1, 1, 1) }, uTintAmt: { value: 0 } },
      vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: 'uniform sampler2D uTex; uniform vec2 uRes; uniform float uMix; uniform vec3 uPatch; uniform float uMurk; uniform vec3 uTint; uniform float uTintAmt; void main() { vec3 c = uPatch; if ( uMix > 0.0 ) { vec3 t = texture2D( uTex, gl_FragCoord.xy / uRes ).rgb; t = mix( t, dot( t, vec3( 0.299, 0.587, 0.114 ) ) * 2.2 * uTint, uTintAmt ); c = mix( c, t, uMix ); } c = mix( c, vec3( 0.004, 0.016, 0.03 ), uMurk ); gl_FragColor = vec4( c, 1.0 ); }', // (uMurk: a tide world's, seen from over its water: user 2026-12-26)
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const cam = new THREE.PerspectiveCamera();
    cam.matrixAutoUpdate = false;
    cam.matrixWorldAutoUpdate = false;
    // The window: the opening's own outline, a little over its rim.
    // (Round its outline: for where the window falls on the screen.)
    let R = 0;
    for (let j = 0; j < AROUND; j++) R = Math.max(R, P.waistAt((j / AROUND) * Math.PI * 2) + 0.3);
    const ring = [];
    for (let j = 0; j < 24; j++) { const th = (j / 24) * Math.PI * 2; ring.push(P.C.clone().addScaledVector(P.a, Math.cos(th) * R * 1.09).addScaledVector(P.b, Math.sin(th) * R * 1.09)); }
    const discGeo = (() => {
      const v = [0, 0, 0], idx = [], o = new THREE.Vector3();
      for (let j = 0; j < AROUND; j++) {
        const th = (j / AROUND) * Math.PI * 2, r = P.waistAt(th) + 0.3;
        o.set(0, 0, 0).addScaledVector(P.a, Math.cos(th) * r).addScaledVector(P.b, Math.sin(th) * r);
        v.push(o.x, o.y, o.z);
        idx.push(0, 1 + j, 1 + ((j + 1) % AROUND));
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      g.setIndex(idx);
      g.computeBoundingSphere();
      return g;
    })();
    const discQ = new THREE.Quaternion();
    // The patch on the water: the opening's outline carried up to the sea's surface, a little over it.
    const skyGeo = (() => {
      const K = 8, rs = PLANET.radius + SEA + 0.15, pos = [], fade = [], idx = [], o = new THREE.Vector3();
      for (let k = 0; k <= K; k++) for (let j = 0; j < AROUND; j++) {
        // (A ring: from the island's shore, where its sides meet the sea, out to the opening's edge.)
        const th = (j / AROUND) * Math.PI * 2;
        const r0 = P.isleAt(th), r = r0 + ((P.waistAt(th) + 0.3 - r0) * k) / K;
        o.copy(P.C).addScaledVector(P.a, Math.cos(th) * r).addScaledVector(P.b, Math.sin(th) * r).setLength(rs);
        pos.push(o.x, o.y, o.z);
        fade.push(THREE.MathUtils.smoothstep(1 - k / K, 0, 0.45) * THREE.MathUtils.smoothstep(k / K, 0, 0.3)); // (soft to its edges)
      }
      for (let k = 0; k < K; k++) for (let j = 0; j < AROUND; j++) {
        const v = k * AROUND + j, w = v + AROUND, j1 = (j + 1) % AROUND, v1 = k * AROUND + j1, w1 = v1 + AROUND;
        idx.push(v, w, v1, w, w1, v1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('fade', new THREE.Float32BufferAttribute(fade, 1));
      g.setIndex(idx);
      g.computeBoundingSphere();
      return g;
    })();
    const skyMat = new THREE.ShaderMaterial({
      uniforms: { uCol: { value: new THREE.Color() }, uAlpha: { value: 0 } },
      vertexShader: 'attribute float fade; varying float vF; void main() { vF = fade; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: 'uniform vec3 uCol; uniform float uAlpha; varying float vF; void main() { gl_FragColor = vec4( uCol, uAlpha * vF ); }',
      transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    });
    const skyAt = P.C.clone().setLength(PLANET.radius + SEA);
    return { skyGeo, skyMat, skyAt, mix: 0, ring, v4: new THREE.Vector4(), sub: new THREE.Matrix4(), target, windowMat, cam, discGeo, discQ, size: new THREE.Vector2(), plane: new THREE.Plane(), clip: new THREE.Vector4(), q: new THREE.Vector4(), sphere: new THREE.Sphere(P.C, P.waist * 1.4 + 1), frustum: new THREE.Frustum(), m: new THREE.Matrix4(), hidden: [], fogWas: new THREE.Color(), camThere: new THREE.Vector3() };
  }, [P]);

  useFrame(({ gl, scene, camera }, delta) => {
    const d = disc.current;
    if (!d) return;
    // The patch on the water: seen from this world's air, fading in with distance.
    const sk = sky.current;
    if (sk) {
      const a = WORLDS.cam === P.world && camera.position.length() > PLANET.radius + SEA
        ? SKY_ALPHA * THREE.MathUtils.smoothstep(camera.position.distanceTo(it.skyAt), SKY_FROM, SKY_FULL) : 0;
      sk.visible = a > 0.003;
      if (sk.visible) {
        const day = THREE.MathUtils.smoothstep(P.other.u.dot(SUN_DIR), -0.25, 0.15), c = it.skyMat.uniforms.uCol.value.copy(ZENITH_NIGHT).lerp(ZENITH_DAY, day);
        c.setRGB(c.r ** 2.2 * SKY_GLOW, c.g ** 2.2 * SKY_GLOW, c.b ** 2.2 * SKY_GLOW);
        it.skyMat.uniforms.uAlpha.value = a;
      }
    }
    it.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    it.frustum.setFromProjectionMatrix(it.m);
    const seen = WORLDS.cam === P.world && P.above(camera.position) > 0 && it.frustum.intersectsSphere(it.sphere);
    const dist = camera.position.distanceTo(P.C);
    const near = seen && dist < (window.portalNear ?? FAR) && nearestPortal(P.world, camera.position) === P;
    d.visible = seen;
    if (!seen) return;
    // The glowing patch: the sky straight up from the other opening, as bright as its time of day.
    const sunH = P.other.u.dot(SUN_DIR), day = THREE.MathUtils.smoothstep(sunH, -0.25, 0.15);
    const pc = it.windowMat.uniforms.uPatch.value.copy(ZENITH_NIGHT).lerp(ZENITH_DAY, day);
    pc.setRGB(pc.r ** 2.2 * PATCH_GLOW, pc.g ** 2.2 * PATCH_GLOW, pc.b ** 2.2 * PATCH_GLOW);
    // The live view over it: fading in with nearness, and in time once it's on (not all at once).
    // (This world's sky only, from far off in the air; changing over, faded in afresh from the glowing patch.)
    const skyOnly = !window.portalLive && dist > (window.portalSkyFrom ?? SKY_ONLY) && camera.position.length() > PLANET.radius + SEA + 2;
    if (skyOnly !== it.skyOnly) { it.skyOnly = skyOnly; it.mix = 0; }
    const tint = skyOnly ? SKY_TINT[P.world.key + P.other.world.key] : null;
    if (tint) it.windowMat.uniforms.uTint.value.copy(tint.colour);
    it.windowMat.uniforms.uTintAmt.value = tint ? tint.amount : 0;
    const want = near ? 1 - THREE.MathUtils.smoothstep(dist, FADE_FROM, window.portalNear ?? FAR) : 0;
    it.mix = near ? Math.min(want, it.mix + Math.min(delta, 0.1) / FADE_IN) : 0;
    it.windowMat.uniforms.uMix.value = it.mix;
    // (On a tide world, from over the water: as deep water, a dark blue. Looking slant over an island's shallow
    // edge down into its channel, the water there drawn thin, the far side's sky showed through as a bright
    // jagged band at low tide (user 2026-12-26).)
    it.windowMat.uniforms.uMurk.value = P.world.tide && camera.position.length() > PLANET.radius + P.world.tide(P.u) ? 0.88 : 0;
    if (it.mix <= 0) return;
    gl.getDrawingBufferSize(it.size);
    if (it.target.width !== it.size.x || it.target.height !== it.size.y) it.target.setSize(it.size.x, it.size.y);
    it.windowMat.uniforms.uRes.value.copy(it.size);
    // The camera carried across, seeing the other world only.
    const cam = it.cam;
    cam.copy(camera, false);
    cam.matrixAutoUpdate = false; cam.matrixWorldAutoUpdate = false; // (copy turns these back on: three would place it where the real camera is)
    cam.matrixWorld.multiplyMatrices(P.mat, camera.matrixWorld);
    cam.layers.mask = it.skyOnly ? 1 : 1 | (1 << P.other.world.layer); // (the sky alone: what's on no world's layer)
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    // (Where the window falls on the screen: only that is drawn, a view narrowed to it.)
    const W = it.size.x, H = it.size.y;
    let x0 = 1, x1 = -1, y0 = 1, y1 = -1, all = false;
    for (const p of it.ring) {
      const v = it.v4.set(p.x, p.y, p.z, 1).applyMatrix4(it.m);
      if (v.w < 0.5) { all = true; break; }
      x0 = Math.min(x0, v.x / v.w); x1 = Math.max(x1, v.x / v.w); y0 = Math.min(y0, v.y / v.w); y1 = Math.max(y1, v.y / v.w);
    }
    let px0 = 0, py0 = 0, px1 = W, py1 = H;
    if (!all) {
      px0 = Math.max(0, Math.floor(((x0 + 1) / 2) * W) - 2); px1 = Math.min(W, Math.ceil(((x1 + 1) / 2) * W) + 2);
      py0 = Math.max(0, Math.floor(((y0 + 1) / 2) * H) - 2); py1 = Math.min(H, Math.ceil(((y1 + 1) / 2) * H) + 2);
      if (px1 <= px0 || py1 <= py0) { d.visible = false; return; }
    }
    const nx0 = (px0 / W) * 2 - 1, nx1 = (px1 / W) * 2 - 1, ny0 = (py0 / H) * 2 - 1, ny1 = (py1 / H) * 2 - 1;
    const sx = 2 / (nx1 - nx0), sy = 2 / (ny1 - ny0);
    it.sub.set(sx, 0, 0, -sx * (nx0 + nx1) / 2, 0, sy, 0, -sy * (ny0 + ny1) / 2, 0, 0, 1, 0, 0, 0, 0, 1);
    cam.projectionMatrix.multiplyMatrices(it.sub, camera.projectionMatrix);
    it.target.viewport.set(px0, py0, px1 - px0, py1 - py0);
    it.target.scissor.copy(it.target.viewport);
    it.target.scissorTest = true;
    // Its near plane: the other opening's plane (what's past it there is that world's far side, not this view's).
    nearPlaneAt(cam, P.other.u, P.other.C, it.plane, it.clip, it.q);
    if (!it.skyOnly) { PORTAL_VIEW.world = P.other.world; PORTAL_VIEW.t = performance.now(); } // (what it sees: quality.js inView)
    PORTAL_VIEW.frustum.setFromProjectionMatrix(it.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    // (Not in its own view: the window, and what's drawn for the real camera's sky alone. Under the
    // water, nothing the fog doesn't reach either (the sky, sun and stars): the far side fades into
    // the murk, as all round it does; seen through the window the sky would give the trick away.)
    d.visible = false;
    it.hidden.length = 0;
    const skyView = it.skyOnly;
    const under = !skyView && !!window.portalMurk && !!scene.fog && camera.position.length() < PLANET.radius + SEA; // (user: the window drawn as this side is, sky and all, so it doesn't turn murky going under; portalMurk: the old way, for tests)
    const plain = dist > (window.portalPlain ?? PLAIN) && !window.portalFullFar, only = 1 << P.other.world.layer;
    // (The sky alone: only what's kept out of every view through, found now and then, not the whole scene looked over each frame.)
    if (skyView) {
      if (!it.keptOut || ++it.keptOutAge > 120) { it.keptOut = []; it.keptOutAge = 0; scene.traverse((o) => { if (o.userData.portalHide) it.keptOut.push(o); }); }
      for (const o of it.keptOut) if (o.visible) it.hidden.push(o);
    } else scene.traverseVisible((o) => { if (o.userData.portalHide || (plain && o.isInstancedMesh && o.layers.mask === only) || (under && o.material && !Array.isArray(o.material) && !o.material.fog)) it.hidden.push(o); });
    const background = scene.background;
    if (under) scene.background = scene.fog.color;
    // (The far side's own water: the view through, from under the water there, as murky as it is there
    // and in its colour (its time of day), so the camera coming through finds it as it was in the window.)
    const fog = scene.fog, fogWas = fog && it.fogWas.copy(fog.color), densityWas = fog && fog.density;
    const camThere = it.camThere.setFromMatrixPosition(cam.matrixWorld);
    if (!skyView) {
      if (fog && inSea(P.other.world, camThere)) fog.density = seaFog(camThere, fog.color);
      LIGHT_AT.fn?.(camThere, P.other.world, null, cam.matrixWorld); // (and lit by its own sun, under its own sky)
      WORLDS.drawing = P.other.world; // (its own air's tint: Planet.jsx)
    }
    for (const o of it.hidden) o.visible = false;
    const bird = PORTAL_BIRD.obj, birdWas = bird && bird.visible;
    if (bird) bird.visible = !skyView && PORTAL_BIRD.past && PORTAL_BIRD.shown; // (the bird once only: world.js PORTAL_BIRD)
    const prev = gl.getRenderTarget();
    gl.setRenderTarget(it.target);
    gl.clear();
    // (Everything where it was last placed: not walked through again to place it all for this view, only
    // for the camera's own after it (2026-12-26, speed: the scene's placing was a sixth of each frame).)
    scene.matrixWorldAutoUpdate = false;
    gl.render(scene, cam);
    scene.matrixWorldAutoUpdate = true;
    gl.setRenderTarget(prev);
    scene.background = background;
    if (fog) { fog.color.copy(fogWas); fog.density = densityWas; }
    if (!skyView) {
      WORLDS.drawing = null;
      LIGHT_AT.fn?.(camera.position, WORLDS.cam, camera);
    }
    for (const o of it.hidden) o.visible = true;
    if (bird) bird.visible = birdWas;
    d.visible = true;
  });

  return (
    <>
      <mesh geometry={lip} material={material} raycast={() => null} />
      {!P.bare && <mesh geometry={isle} material={isleMaterial} raycast={() => null} />}
      {!P.bare && isleFuzz && <IslandFuzz geometry={isle} fog />}{/* (no fur on islands dressed as the rock planet: none grows there) */}
      <mesh ref={disc} geometry={it.discGeo} material={it.windowMat} position={P.C} quaternion={it.discQ} raycast={() => null} />
      <mesh ref={sky} geometry={it.skyGeo} material={it.skyMat} renderOrder={5} visible={false} raycast={() => null} />
    </>
  );
}
