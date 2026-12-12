// Fractured stone: rocks shaped like split basalt. Large flat cleavage faces meet at sharp edges,
// then the corners are knocked off in smaller chips. Built exactly, by cutting a block with
// planes (each face stays one flat polygon), so the facets are crisp at any size. A shared material
// adds the stone's grain: a fine bump and speckle in the rock's own space, so it sticks to the
// rock as it tumbles.
import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Clip a convex polygon (array of points) to the half-space dot(p, n) <= c. Returns kept points and new edge points. */
function clipPolygon(poly, n, c, cut) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = a.dot(n) - c;
    const db = b.dot(n) - c;
    if (da <= 0) out.push(a);
    if ((da <= 0) !== (db <= 0)) {
      const p = a.clone().lerp(b, da / (da - db));
      out.push(p);
      cut.push(p);
    }
  }
  return out;
}

/** Cut a convex polyhedron (list of faces, each { pts, n }) with the plane dot(p, n) = c, keeping the inside. */
function cutPolyhedron(faces, n, c) {
  const cut = [];
  const kept = [];
  for (const f of faces) {
    const pts = clipPolygon(f.pts, n, c, cut);
    if (pts.length >= 3) kept.push({ pts, n: f.n, tone: f.tone });
  }
  if (cut.length < 3) return faces;
  // The new face: the cut points, de-duplicated and ordered around their centre.
  const uniq = [];
  for (const p of cut) if (!uniq.some((q) => q.distanceToSquared(p) < 1e-10)) uniq.push(p);
  if (uniq.length < 3) return kept;
  const centre = uniq.reduce((s, p) => s.add(p), V()).divideScalar(uniq.length);
  const t1 = V().crossVectors(n, Math.abs(n.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0)).normalize();
  const t2 = V().crossVectors(n, t1);
  uniq.sort((a, b) => {
    const pa = a.clone().sub(centre);
    const pb = b.clone().sub(centre);
    return Math.atan2(pa.dot(t2), pa.dot(t1)) - Math.atan2(pb.dot(t2), pb.dot(t1));
  });
  kept.push({ pts: uniq, n: n.clone(), tone: null });
  return kept;
}

/** Farthest reach of the polyhedron along direction n. */
const support = (faces, n) => Math.max(...faces.flatMap((f) => f.pts.map((p) => p.dot(n))));

/**
 * A fractured rock, as non-indexed triangles with flat normals and vertex colours. Its farthest
 * point from the centre is `maxRadius`.
 * axes: rough half-size along x, y, z before cutting (the reference shape: long in y).
 */
export function facetedRock(r, { axes = V(1, 1.5, 0.9), cleaves = 18, chips = 14, base = new THREE.Color('#3f3f42'), maxRadius = 1 } = {}) {
  const rand = (a, b) => a + (b - a) * r();
  const randDir = () => {
    const z = rand(-1, 1);
    const t = rand(0, Math.PI * 2);
    const s = Math.sqrt(1 - z * z);
    return V(s * Math.cos(t), s * Math.sin(t), z);
  };
  // Start from a box around the ellipsoid.
  const a = axes;
  const box = [
    [V(1, 0, 0), [V(a.x, -a.y, -a.z), V(a.x, a.y, -a.z), V(a.x, a.y, a.z), V(a.x, -a.y, a.z)]],
    [V(-1, 0, 0), [V(-a.x, -a.y, a.z), V(-a.x, a.y, a.z), V(-a.x, a.y, -a.z), V(-a.x, -a.y, -a.z)]],
    [V(0, 1, 0), [V(-a.x, a.y, -a.z), V(-a.x, a.y, a.z), V(a.x, a.y, a.z), V(a.x, a.y, -a.z)]],
    [V(0, -1, 0), [V(-a.x, -a.y, a.z), V(-a.x, -a.y, -a.z), V(a.x, -a.y, -a.z), V(a.x, -a.y, a.z)]],
    [V(0, 0, 1), [V(-a.x, -a.y, a.z), V(a.x, -a.y, a.z), V(a.x, a.y, a.z), V(-a.x, a.y, a.z)]],
    [V(0, 0, -1), [V(a.x, -a.y, -a.z), V(-a.x, -a.y, -a.z), V(-a.x, a.y, -a.z), V(a.x, a.y, -a.z)]],
  ];
  let faces = box.map(([n, pts]) => ({ n, pts, tone: null }));
  // Cleavage: big planes cutting into the ellipsoid, some deep.
  for (let i = 0; i < cleaves; i++) {
    const n = randDir();
    const ell = Math.sqrt((a.x * n.x) ** 2 + (a.y * n.y) ** 2 + (a.z * n.z) ** 2);
    faces = cutPolyhedron(faces, n, ell * rand(0.6, 0.95));
  }
  // Chips: knock off whatever sticks out most in a random direction.
  for (let i = 0; i < chips; i++) {
    const n = randDir();
    faces = cutPolyhedron(faces, n, support(faces, n) * rand(0.78, 0.95));
  }
  // Scale so the farthest point sits at maxRadius.
  const far = Math.max(...faces.flatMap((f) => f.pts.map((p) => p.length())));
  const k = maxRadius / far;
  // Triangulate; each face gets its own slightly different tone (fresh breaks vs weathered faces).
  const pos = [];
  const nor = [];
  const colr = [];
  const c = new THREE.Color();
  for (const f of faces) {
    c.copy(base).offsetHSL(rand(-0.01, 0.01), rand(-0.02, 0.01), rand(-0.05, 0.05));
    for (let i = 1; i < f.pts.length - 1; i++) {
      for (const p of [f.pts[0], f.pts[i], f.pts[i + 1]]) {
        pos.push(p.x * k, p.y * k, p.z * k);
        nor.push(f.n.x, f.n.y, f.n.z);
        colr.push(c.r, c.g, c.b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  g.setAttribute('foliage', new THREE.BufferAttribute(new Float32Array(pos.length / 3), 1));
  g.computeBoundingSphere();
  return g;
}

/**
 * Stone material: vertex colours, crisp flat facets, and a rough grain (bump + speckle) from noise
 * in the object's own space. scale: grain frequency per object-space unit.
 */
export function stoneMaterial(scale) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = 'varying vec3 vStonePos;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n\tvStonePos = position;',
    );
    // cnpNoise comes from the lighting patch (planetShadow.js), which every lit material gets.
    shader.fragmentShader = 'varying vec3 vStonePos;\n' + shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 sp = vStonePos * ${scale.toFixed(3)};
        float stoneH = cnpNoise( sp ) * 0.55 + cnpNoise( sp * 2.7 ) * 0.3 + cnpNoise( sp * 6.3 ) * 0.15;
        diffuseColor.rgb *= 0.75 + 0.5 * stoneH;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          // Bump from the grain, via screen-space derivatives.
          vec3 surfPos = -vViewPosition;
          vec3 sx = dFdx( surfPos ), sy = dFdy( surfPos );
          vec2 dh = vec2( dFdx( stoneH ), dFdy( stoneH ) ) * 0.7;
          vec3 r1 = cross( sy, normal ), r2 = cross( normal, sx );
          float det = dot( sx, r1 );
          vec3 grad = sign( det ) * ( dh.x * r1 + dh.y * r2 );
          vec3 bumped = abs( det ) * normal - grad;
          if ( dot( bumped, bumped ) > 1e-24 && abs( det ) > 1e-12 ) normal = normalize( bumped ); // degenerate derivatives would give NaN
        }`,
      );
  };
  return mat;
}
