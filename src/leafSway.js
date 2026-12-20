// Leaf sway: the wind in every leaf card, on the moons and on the planet (its garden, its trees
// and bushes), added to a lit material's shader by addLeafSway. The original motion (user's pick),
// each bush in its own time, and harder under the planet's rain. `wind` is its clock (s), advanced
// by IslandPlants.jsx.
import * as THREE from 'three';
import { PLANET_RADIUS, SEA } from './world.js';
import { RAIN_CENTRE, RAIN_INNER, RAIN_OUTER, RAIN_BASE } from './weather.js';

export const wind = { value: 0 };
/** The bird (world position), set by Player.jsx each frame: leaves between it and the camera clear away. */
export const leafFocus = { value: new THREE.Vector3(0, 1e6, 0) };

// Seeing through: leaves between the camera and the bird dissolve away, in a tunnel (TUNNEL_NEAR
// wide at the camera, TUNNEL_FAR at its far end) that runs on TUNNEL_PAST beyond the bird (user),
// fading back in over TUNNEL_SOFT before that, and any
// within NEAR_CLEAR of the camera. A fine dither with a wide soft edge (feathered from a fifth of the
// way out). Their shadows stay.
const TUNNEL_NEAR = 3.6; // m (user: wider)
const TUNNEL_FAR = 2.6; // m
const TUNNEL_PAST = 0.1; // m beyond the bird: solid again from here (user)
const TUNNEL_SOFT = 1.5; // m: the fade back in, before that
const NEAR_CLEAR = 2.2; // m
const GRASS_LEAN = THREE.MathUtils.degToRad(40); // how far over a grass tuft leans, in the thick of it (user: 40°)
const GRASS_AHEAD = 0.2; // m: the grass leans round the bird only, from this far in front of it...
const GRASS_BEHIND = 1.0; // m: ...to this far behind it (toward the camera) (user)
const GRASS_WIDE = 1.2; // m: and this far to either side of the line through it
const GRASS_SOFT = 0.3; // m: easing off at either end

/*
 * The grass rises back slowly once the bird has gone by (user): a trail of the bird's last spots
 * (one each TRAIL_STEP it moves), each pressing down the grass within TRAIL_R of it, less and less
 * over GRASS_RECOVER seconds. Kept in world space, and carried along with a moon as it moves (see
 * carryGrassTrail), so the grass on a moon rises where the bird really passed.
 */
const TRAIL_N = 8;
const TRAIL_STEP = 0.35; // m
const TRAIL_R = 0.9; // m
const GRASS_RECOVER = 2.0; // s
export const grassTrail = { value: Array.from({ length: TRAIL_N }, () => new THREE.Vector4(0, 0, 0, 0)) }; // xyz: the spot; w: how hard it still presses
const trailBound = { value: new THREE.Vector4(0, 0, 0, -1) }; // xyz, w: a sphere round them all (w < 0: none)
const trailAge = new Float32Array(TRAIL_N).fill(1e9);
const trailPos = Array.from({ length: TRAIL_N }, () => new THREE.Vector3(1e9, 0, 0));
const trailLast = new THREE.Vector3(1e9, 0, 0);
let trailHead = 0;
// Only a bird on the ground presses the grass (user): 0 … 1, up at once as it lands, easing back
// down over GRASS_RECOVER once it's off the ground (so the grass it stood in rises back slowly too).
const grassOn = { value: 0 };
/** Each frame (Player.jsx): the bird's position (world), the frame's length, and whether it's on the ground. */
export function updateGrassTrail(pos, dt, grounded) {
  for (let i = 0; i < TRAIL_N; i++) trailAge[i] += dt;
  grassOn.value = grounded ? grassOn.value + (1 - grassOn.value) * (1 - Math.exp(-12 * dt)) : Math.max(0, grassOn.value - dt / GRASS_RECOVER);
  if (!grounded) trailLast.set(1e9, 0, 0); // (a fresh spot as soon as it's down again)
  else if (pos.distanceTo(trailLast) > TRAIL_STEP) {
    trailHead = (trailHead + 1) % TRAIL_N;
    trailPos[trailHead].copy(pos);
    trailAge[trailHead] = 0;
    trailLast.copy(pos);
  }
  const b = trailBound.value;
  let n = 0;
  b.set(0, 0, 0, -1);
  for (let i = 0; i < TRAIL_N; i++) {
    const w = 1 - THREE.MathUtils.smoothstep(trailAge[i], 0, GRASS_RECOVER);
    grassTrail.value[i].set(trailPos[i].x, trailPos[i].y, trailPos[i].z, w);
    if (w > 0) { b.x += trailPos[i].x; b.y += trailPos[i].y; b.z += trailPos[i].z; n++; }
  }
  if (n) {
    b.x /= n; b.y /= n; b.z /= n;
    let r = 0;
    for (let i = 0; i < TRAIL_N; i++) if (grassTrail.value[i].w > 0) r = Math.max(r, Math.hypot(trailPos[i].x - b.x, trailPos[i].y - b.y, trailPos[i].z - b.z));
    b.w = r + TRAIL_R + 2;
  }
}
/** Carry the trail with a moon: shifted by its step, or turned by spin about its centre. */
export function carryGrassTrail(step, spin, centre) {
  for (const p of [...trailPos, trailLast]) {
    if (step) p.add(step);
    if (spin) p.sub(centre).applyQuaternion(spin).add(centre);
  }
}

/*
 * Enemies press the planet's grass aside too (user): a crocodile on land along its whole body, the hawk
 * under it as it swoops low (its wings' wind). Each is a line from its front to its back, and a
 * wake from there that rises back over about GRASS_RECOVER. Only the nearest ENEMY_N to the camera count.
 */
const ENEMY_N = 3;
const ENEMY_LEAN = 1.2; // rad: how far over the grass is laid, under the middle of it
const ENEMY_FAR = 60; // m from the camera: no further (there's no grass drawn)
const enemies = new Map(); // key → { a: front, b: back, c: the wake's end, r, k: how hard it presses, to }
const zeros = () => ({ value: Array.from({ length: ENEMY_N }, () => new THREE.Vector4(0, 0, 0, 0)) });
export const enemyA = zeros(), enemyB = zeros(), enemyC = zeros(); // xyz: the points; w: reach (m), how hard (0–1), the bound's radius round b
/** Each frame, from an enemy: where its front and back are (on the ground, world), how far to the side it reaches (m), how hard it presses (0–1; 0: off the ground). */
export function pressGrass(key, front, back, reach, hard) {
  let e = enemies.get(key);
  if (!e) enemies.set(key, (e = { a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), r: 1, k: 0, to: 0 }));
  if (hard > 0) {
    if (e.k <= 0.001 || e.b.distanceTo(back) > 15) e.c.copy(back); // (a fresh start)
    e.a.copy(front); e.b.copy(back); e.r = reach;
  }
  e.to = hard;
}
const nearestEnemies = [];
/** Each frame (Grass.jsx): ease them, and hand the nearest ones to the grass. */
export function updateGrassEnemies(dt, camera) {
  nearestEnemies.length = 0;
  for (const e of enemies.values()) {
    e.k = e.to > e.k ? e.k + (e.to - e.k) * (1 - Math.exp(-10 * dt)) : Math.max(e.to, e.k - dt / GRASS_RECOVER);
    e.c.lerp(e.b, 1 - Math.exp((-1.5 * dt) / GRASS_RECOVER));
    if (e.k > 0.001 && (e.near = e.b.distanceTo(camera)) < ENEMY_FAR) nearestEnemies.push(e);
  }
  nearestEnemies.sort((p, q) => p.near - q.near);
  for (let i = 0; i < ENEMY_N; i++) {
    const e = nearestEnemies[i];
    if (!e) { enemyC.value[i].w = -1; continue; }
    enemyA.value[i].set(e.a.x, e.a.y, e.a.z, e.r);
    enemyB.value[i].set(e.b.x, e.b.y, e.b.z, e.k);
    enemyC.value[i].set(e.c.x, e.c.y, e.c.z, Math.max(e.a.distanceTo(e.b), e.c.distanceTo(e.b)) + e.r + 1);
  }
}

/**
 * GLSL for the tunnel, shared by the leaves (they dissolve) and the grass (it leans aside):
 * seeThrough(w), 0 outside it … 1 in the thick of it, for a spot w (world, metres); and
 * partAway(w), the level way out of it (away from the line from the camera to the bird).
 */
export const TUNNEL_GLSL = `
uniform vec3 uLeafFocus;
uniform vec4 uGrassTrail[ ${TRAIL_N} ];
uniform vec4 uTrailBound;
uniform float uGrassOn;
uniform vec4 uEnemyA[ ${ENEMY_N} ];
uniform vec4 uEnemyB[ ${ENEMY_N} ];
uniform vec4 uEnemyC[ ${ENEMY_N} ];
float seeThrough( vec3 w ) {
  vec3 seg = uLeafFocus - cameraPosition;
  float L = length( seg );
  vec3 rel = w - cameraPosition;
  float along = dot( rel, seg ) / max( L, 1e-3 ), t = clamp( along / max( L, 1e-3 ), 0.0, 1.0 );
  float off = length( rel - seg * t ), r = mix( ${TUNNEL_NEAR.toFixed(2)}, ${TUNNEL_FAR.toFixed(2)}, t );
  float reach = L + ${TUNNEL_PAST.toFixed(2)}, start = reach - ${TUNNEL_SOFT.toFixed(2)};
  float tunnel = ( 1.0 - smoothstep( r * 0.2, r, off ) ) * step( 0.0, along ) * ( 1.0 - smoothstep( start, reach, along ) );
  float nearCam = 1.0 - smoothstep( ${(NEAR_CLEAR * 0.3).toFixed(2)}, ${NEAR_CLEAR.toFixed(2)}, length( rel ) );
  return max( tunnel, nearCam );
}
// The grass's own patch: measured along the ground (heights left out), round the bird only, from
// GRASS_BEHIND behind it (toward the camera) to GRASS_AHEAD in front of it, GRASS_WIDE to either side.
float grassPart( vec3 w ) {
  vec3 up = normalize( w );
  vec3 seg = uLeafFocus - cameraPosition, rel = w - cameraPosition;
  seg -= up * dot( seg, up );
  rel -= up * dot( rel, up );
  float L = max( length( seg ), 1e-3 );
  float along = dot( rel, seg ) / L, t = clamp( along / L, 0.0, 1.0 );
  float off = length( rel - seg * t ), r = ${GRASS_WIDE.toFixed(2)};
  float from = L - ${GRASS_BEHIND.toFixed(2)}, to = L + ${GRASS_AHEAD.toFixed(2)};
  return ( 1.0 - smoothstep( r * 0.3, r, off ) ) * smoothstep( from - ${GRASS_SOFT.toFixed(2)}, from, along ) * ( 1.0 - smoothstep( to - ${GRASS_SOFT.toFixed(2)}, to, along ) );
}
vec3 partAway( vec3 w ) {
  vec3 seg = uLeafFocus - cameraPosition, rel = w - cameraPosition;
  vec3 side = rel - seg * clamp( dot( rel, seg ) / max( dot( seg, seg ), 1e-6 ), 0.0, 1.0 );
  vec3 up = normalize( w ); // (the planet's centre is the origin; on a moon, near enough for a lean)
  side -= up * dot( side, up );
  if ( dot( side, side ) < 1e-6 ) side = cross( up, seg );
  return normalize( side + 1e-6 );
}
`;

/**
 * Lean a grass tuft aside, out of the tunnel (in a vertex shader's begin_vertex, after TUNNEL_GLSL):
 * its blades tip over away from the line to the bird, the tips most, the roots not at all. Done to
 * the blades' shape, so nothing is cut away (cheap on phones).
 */
export const GRASS_PART_GLSL = `
{
  mat4 partM = modelMatrix * instanceMatrix;
  vec3 partRoot = ( partM * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
  float partK = grassPart( partRoot ) * uGrassOn;
  vec3 partDir = partAway( partRoot );
  // Where the bird has just been: pressed down still, rising back over GRASS_RECOVER.
  if ( uTrailBound.w > 0.0 && distance( partRoot, uTrailBound.xyz ) < uTrailBound.w ) {
    vec3 partUp = normalize( partRoot );
    for ( int i = 0; i < ${TRAIL_N}; i++ ) {
      vec4 tp = uGrassTrail[ i ];
      if ( tp.w <= 0.0 ) continue;
      vec3 dd = partRoot - tp.xyz;
      float hh = dot( dd, partUp );
      vec3 hd = dd - partUp * hh;
      float kt = tp.w * ( 1.0 - smoothstep( ${(TRAIL_R * 0.3).toFixed(2)}, ${TRAIL_R.toFixed(2)}, length( hd ) ) ) * ( 1.0 - smoothstep( 0.8, 1.6, abs( hh ) ) );
      if ( kt > partK ) { partK = kt; partDir = normalize( hd + partUp.yzx * 1e-4 ); }
    }
  }
  float partAng = partK * ${GRASS_LEAN.toFixed(2)};
  // The enemies: away from the line of the body, or of the wake behind it (weaker toward its end).
  for ( int i = 0; i < ${ENEMY_N}; i++ ) {
    vec4 ec = uEnemyC[ i ];
    vec3 eb = uEnemyB[ i ].xyz, rel = partRoot - eb;
    if ( ec.w <= 0.0 || dot( rel, rel ) > ec.w * ec.w ) continue;
    vec3 ba = uEnemyA[ i ].xyz - eb, bc = ec.xyz - eb;
    vec3 da = rel - ba * clamp( dot( rel, ba ) / max( dot( ba, ba ), 1e-4 ), 0.0, 1.0 );
    float tc = clamp( dot( rel, bc ) / max( dot( bc, bc ), 1e-4 ), 0.0, 1.0 );
    vec3 dc = rel - bc * tc;
    float r = uEnemyA[ i ].w;
    float ka = 1.0 - smoothstep( r * 0.45, r, length( da ) ), kc = ( 1.0 - tc ) * ( 1.0 - smoothstep( r * 0.45, r, length( dc ) ) );
    float ang = max( ka, kc ) * uEnemyB[ i ].w * ${ENEMY_LEAN.toFixed(2)};
    if ( ang > partAng ) { partAng = ang; partDir = ( ka >= kc ? da : dc ) + normalize( partRoot ).yzx * 1e-3; }
  }
  if ( partAng > 0.001 ) {
    mat3 m3 = mat3( partM );
    vec3 la = transpose( m3 ) * partDir; // (into the tuft's own frame: its up is y)
    la.y = 0.0;
    la = normalize( la + vec3( 1e-5, 0.0, 0.0 ) );
    float h = transformed.y;
    transformed.y = h * cos( partAng );
    transformed.xz += la.xz * h * sin( partAng );
  }
}
`;

/** Give a shader the tunnel (its uniforms, and TUNNEL_GLSL after #include <common>). */
export function addTunnel(shader, stage = 'vertexShader') {
  shader.uniforms.uLeafFocus = leafFocus;
  shader.uniforms.uGrassTrail = grassTrail;
  shader.uniforms.uTrailBound = trailBound;
  shader.uniforms.uGrassOn = grassOn;
  shader.uniforms.uEnemyA = enemyA;
  shader.uniforms.uEnemyB = enemyB;
  shader.uniforms.uEnemyC = enemyC;
  shader[stage] = shader[stage].replace('#include <common>', '#include <common>\n' + TUNNEL_GLSL);
}

/** Add the sway to a shader in onBeforeCompile (before anything else edits its begin_vertex). */
export function addLeafSway(shader) {
  shader.uniforms.uWind = wind;
  // The sway: the original motion, with each bush in its own time (user, 2026-12-17: all the
  // bushes swayed in unison), and harder under the planet's rain. See below.
  shader.uniforms.uRainCentre = { value: RAIN_CENTRE }; // (moved every frame by the weather)
  addTunnel(shader, 'fragmentShader');
  shader.fragmentShader = shader.fragmentShader
  .replace('#include <common>', `#include <common>
varying vec3 vLeafW;`)
  .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
  if ( seeThrough( vLeafW ) > fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) ) discard;`);
  shader.vertexShader = shader.vertexShader
  .replace('#include <common>', `#include <common>
varying vec3 vLeafW;
uniform float uWind;
uniform vec3 uRainCentre;
float lfHash( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
float lfNoise( vec3 p ) {
  vec3 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( lfHash( i ), lfHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( lfHash( i + vec3( 0, 1, 0 ) ), lfHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
            mix( mix( lfHash( i + vec3( 0, 0, 1 ) ), lfHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( lfHash( i + vec3( 0, 1, 1 ) ), lfHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}`)
  .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        // (lw: where the leaf is, in metres; toLocal: metres to this mesh's own units, so that the
        // sway is as big in metres on the planet, built in metres, as on the moons, built 5.5
        // times smaller and scaled up.)
        #ifdef USE_INSTANCING
          vec3 lw = ( modelMatrix * instanceMatrix * vec4( position, 1.0 ) ).xyz;
          float toLocal = 1.0 / max( length( modelMatrix[ 0 ].xyz ) * length( instanceMatrix[ 0 ].xyz ), 1e-4 );
        #else
          vec3 lw = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
          float toLocal = 1.0 / max( length( modelMatrix[ 0 ].xyz ), 1e-4 );
        #endif

        float lr = length( lw );
        float storm = ( 1.0 - smoothstep( ${RAIN_INNER.toFixed(3)}, ${RAIN_OUTER.toFixed(3)}, acos( clamp( dot( lw / max( lr, 1e-3 ), uRainCentre ), -1.0, 1.0 ) ) ) )
                    * ( 1.0 - smoothstep( ${(PLANET_RADIUS + SEA + RAIN_BASE).toFixed(1)}, ${(PLANET_RADIUS + SEA + RAIN_BASE + 10).toFixed(1)}, lr ) );
        // The original sway, speeds and reach unchanged (sin at 1.7 plus half a sin at 3.1; 0.025 and
        // 0.015 of the moons' units, which is 14 cm and 8 cm); only its timing is each bush's own
        // (phase, from smooth noise over a few metres) instead of one wave rolling across them all.
        float phase = lfNoise( lw * 0.15 ) * 6.283; // (changing slowly over the ground: a bush moves as one, the next one along in its own time)
        float phase2 = lfNoise( lw * 0.15 + 19.7 ) * 6.283 + lw.y * 0.42;
        // Under the planet's rain: the same sway, 2.6 times as far, with a faster buffeting and leaf
        // flutter on top (none of it anywhere else).
        float sway = ( sin( uWind * 1.7 + phase ) + 0.5 * sin( uWind * 3.1 + phase2 ) ) * ( 1.0 + 1.6 * storm )
                   + 0.7 * storm * sin( uWind * 4.1 + phase * 2.3 );
        float flutter = 0.6 * storm * sin( uWind * 6.0 + lfNoise( lw * 2.5 ) * 6.283 );
        // (In metres, turned into this mesh's own units: the moons' plants are built 5.5 times small.)
        transformed.x += ( sway + flutter * 0.4 ) * 0.1375 * toLocal;
        transformed.z += ( sway * 0.6 + flutter * 0.3 ) * 0.1375 * toLocal;
        transformed.y += flutter * 0.033 * toLocal;
        vLeafW = lw; // (for seeing through: see the fragment shader)
      }`);
}
