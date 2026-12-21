// An opening between the worlds (world.js makePortal), drawn: a smooth ring of rock for its lip, and a
// window across it showing the other world. The window shows the scene from the camera carried across
// to the other world's opening (portal.mat), with only that world's layer seen and everything on this
// side of that opening's plane cut away (an oblique near plane, so no material needs changing), drawn
// into a texture each frame and laid on the window where it falls on the screen. Only the opening
// nearest the camera, and only when it's near enough to see through the water.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PLANET, SEA, WORLDS, PORTAL_BIRD, nearestPortal } from './world.js';

// (One picture for every window: only the nearest opening draws one.)
let TARGET = null;
const NEAR = 90; // m from the opening: nearer than this, the window is drawn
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
  // (Facing the water: up off the plane, toward the axis.)
  let face = 0;
  for (let k = 0; k < nor.length; k += 3) face += nor[k] * u.x + nor[k + 1] * u.y + nor[k + 2] * u.z;
  if (face < 0) for (let k = 0; k < nor.length; k++) nor[k] = -nor[k];
  for (let k = 0; k < pos.length; k += 3) {
    p.fromArray(pos, k); N.fromArray(nor, k);
    dir.copy(p).normalize();
    colorFn(c, p.length() - PLANET.radius, 1 - Math.max(0, N.dot(dir)), dir).toArray(col, k);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

export default function Portal({ portal: P, material, colorFn }) {
  const lip = useMemo(() => lipGeometry(P, colorFn), [P, colorFn]);
  const disc = useRef();
  const it = useMemo(() => {
    const target = (TARGET ??= new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType }));
    const windowMat = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: target.texture }, uRes: { value: new THREE.Vector2(1, 1) } },
      vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: 'uniform sampler2D uTex; uniform vec2 uRes; void main() { vec2 q = gl_FragCoord.xy / uRes; gl_FragColor = vec4( texture2D( uTex, q ).rgb, 1.0 ); }',
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const cam = new THREE.PerspectiveCamera();
    cam.matrixAutoUpdate = false;
    cam.matrixWorldAutoUpdate = false;
    // The window: the opening's own outline, a little over its rim.
    const discGeo = (() => {
      const v = [0, 0, 0], idx = [];
      for (let j = 0; j < AROUND; j++) {
        const th = (j / AROUND) * Math.PI * 2, r = P.waistAt(th) + 0.3;
        v.push(...new THREE.Vector3().addScaledVector(P.a, Math.cos(th) * r).addScaledVector(P.b, Math.sin(th) * r).toArray());
        idx.push(0, 1 + j, 1 + ((j + 1) % AROUND));
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      g.setIndex(idx);
      g.computeBoundingSphere();
      return g;
    })();
    const discQ = new THREE.Quaternion();
    return { target, windowMat, cam, discGeo, discQ, size: new THREE.Vector2(), plane: new THREE.Plane(), clip: new THREE.Vector4(), q: new THREE.Vector4(), sphere: new THREE.Sphere(P.C, P.waist * 1.4 + 1), frustum: new THREE.Frustum(), m: new THREE.Matrix4(), hidden: [] };
  }, [P]);

  useFrame(({ gl, scene, camera }) => {
    const d = disc.current;
    if (!d) return;
    it.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    it.frustum.setFromProjectionMatrix(it.m);
    const on = WORLDS.cam === P.world && nearestPortal(P.world, camera.position) === P
      && camera.position.distanceTo(P.C) < NEAR && P.above(camera.position) > 0 && it.frustum.intersectsSphere(it.sphere);
    d.visible = on;
    if (!on) return;
    gl.getDrawingBufferSize(it.size);
    if (it.target.width !== it.size.x || it.target.height !== it.size.y) it.target.setSize(it.size.x, it.size.y);
    it.windowMat.uniforms.uRes.value.copy(it.size);
    // The camera carried across, seeing the other world only.
    const cam = it.cam;
    cam.copy(camera, false);
    cam.matrixAutoUpdate = false; cam.matrixWorldAutoUpdate = false; // (copy turns these back on: three would place it where the real camera is)
    cam.matrixWorld.multiplyMatrices(P.mat, camera.matrixWorld);
    cam.layers.mask = 1 | (1 << P.other.world.layer);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    cam.projectionMatrix.copy(camera.projectionMatrix);
    // Its near plane: the other opening's plane (what's past it there is that world's far side, not this view's).
    it.plane.setFromNormalAndCoplanarPoint(P.other.u, P.other.C).applyMatrix4(cam.matrixWorldInverse);
    const { clip, q } = it, e = cam.projectionMatrix.elements;
    clip.set(it.plane.normal.x, it.plane.normal.y, it.plane.normal.z, it.plane.constant);
    q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1; e[14] = clip.w;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    // (Not in its own view: the window, and what's drawn for the real camera's sky alone. Under the
    // water, nothing the fog doesn't reach either (the sky, sun and stars): the far side fades into
    // the murk, as all round it does; seen through the window the sky would give the trick away.)
    d.visible = false;
    it.hidden.length = 0;
    const under = !!window.portalMurk && !!scene.fog && camera.position.length() < PLANET.radius + SEA; // (user: the window drawn as this side is, sky and all, so it doesn't turn murky going under; portalMurk: the old way, for tests)
    scene.traverseVisible((o) => { if (o.userData.portalHide || (under && o.material && !Array.isArray(o.material) && !o.material.fog)) it.hidden.push(o); });
    const background = scene.background;
    if (under) scene.background = scene.fog.color;
    for (const o of it.hidden) o.visible = false;
    const bird = PORTAL_BIRD.obj, birdWas = bird && bird.visible;
    if (bird) bird.visible = PORTAL_BIRD.past && PORTAL_BIRD.shown; // (the bird once only: world.js PORTAL_BIRD)
    const prev = gl.getRenderTarget();
    gl.setRenderTarget(it.target);
    gl.clear();
    gl.render(scene, cam);
    gl.setRenderTarget(prev);
    scene.background = background;
    for (const o of it.hidden) o.visible = true;
    if (bird) bird.visible = birdWas;
    d.visible = true;
  });

  return (
    <>
      <mesh geometry={lip} material={material} raycast={() => null} />
      <mesh ref={disc} geometry={it.discGeo} material={it.windowMat} position={P.C} quaternion={it.discQ} raycast={() => null} />
    </>
  );
}
