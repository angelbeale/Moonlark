// The high forest canopy: where it is, and the same rules as GLSL so the lighting can shade
// everything underneath it. JS and GLSL are generated from the same data.
import * as THREE from 'three';
import { PLANET, SEA, PLANET_WAVES, PLANET_BASE_HEIGHT, SHORE_GLSL, shoreType } from './world.js';


export const CANOPY_BOTTOM = 9.5; // below this height above the ground you're under the canopy (the sheets themselves stay lit)

const smooth = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);

/** Large-scale patchiness: where forests are thick (1) or sparse (0). */
export function forestNoise(d) {
  const n = Math.sin(d.x * 5.1 + 1.7) * Math.sin(d.y * 4.3 + 0.4) + 0.6 * Math.sin(d.z * 7.7 + d.x * 3.1 + 2.2);
  return THREE.MathUtils.clamp(0.5 + n * 0.45, 0, 1);
}

/**
 * Ground zones, as on the floating island: dense green planting with bare walkways winding
 * through it, and sparse arid ground (sand, boulders, stones) where the forest noise is low.
 *   green: 0..1, planting as dense as the island's (off the walkways)
 *   arid:  0..1, sand and stones
 *   path:  0..1, a bare walkway (only through green and meadow ground)
 */
export function zones(d) {
  const f = forestNoise(d);
  const arid = 1 - smooth(0.26, 0.4, f);
  // Walkways: where a smooth wavy field crosses zero, a ribbon about 3 m wide.
  const v = Math.sin(9.3 * d.x + 2.0 * Math.sin(6.1 * d.z + 0.7)) + 0.8 * Math.sin(7.9 * d.y + 1.9 * Math.sin(5.3 * d.x + 1.1) + 0.4);
  const path = 0 * (1 - smooth(0.09, 0.17, Math.abs(v))) * (1 - arid); // walkways turned off
  // Vegetated shores: a belt of planting from the water's edge some way inland.
  const veg = shoreType(d).veg;
  const belt = veg * (1 - smooth(2.5, 4.5, PLANET.height(d)));
  const green = Math.max(smooth(0.5, 0.62, f), belt) * (1 - path);
  return { green, arid: arid * (1 - belt), path, veg };
}

/** How much canopy covers a direction (0 none … 1 full): dense forest, away from beaches and peaks. */
export function canopyMask(d) {
  const h = PLANET.height(d);
  return smooth(0.55, 0.72, forestNoise(d)) * smooth(SEA + 1.4, SEA + 2.2, h) * (1 - smooth(7.5, 8.5, h));
}

const f = (x) => x.toFixed(6);

/** GLSL versions of the terrain height and canopy mask, for the lighting patch. */
export const CANOPY_GLSL = /* glsl */ `${SHORE_GLSL}
float cnpHeight( vec3 d ) {
  float h = ${f(PLANET_BASE_HEIGHT)};
${PLANET_WAVES.map((w) => `  h += ${f(w.a)} * sin( d.x * ${f(w.kx)} + d.y * ${f(w.ky)} + d.z * ${f(w.kz)} + ${f(w.p)} );`).join('\n')}
  return shoreShape( h, d );
}
float cnpForest( vec3 d ) {
  float n = sin( d.x * 5.1 + 1.7 ) * sin( d.y * 4.3 + 0.4 ) + 0.6 * sin( d.z * 7.7 + d.x * 3.1 + 2.2 );
  return clamp( 0.5 + n * 0.45, 0.0, 1.0 );
}
float cnpMask( vec3 d, float h ) {
  return 0.0; // no high canopy: its giant trees are gone (as on the island)
  return smoothstep( 0.55, 0.72, cnpForest( d ) ) * smoothstep( ${f(SEA + 1.4)}, ${f(SEA + 2.2)}, h ) * ( 1.0 - smoothstep( 7.5, 8.5, h ) );
}
float cnpHash( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
float cnpNoise( vec3 p ) {
  vec3 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( cnpHash( i ), cnpHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( cnpHash( i + vec3( 0, 1, 0 ) ), cnpHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( cnpHash( i + vec3( 0, 0, 1 ) ), cnpHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( cnpHash( i + vec3( 0, 1, 1 ) ), cnpHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
// How much of the canopy is overhead at world position p (0 = open sky, 1 = deep under it).
float canopyCover( vec3 p ) {
  float r = length( p );
  if ( r > ${f(PLANET.radius + 30)} || r < ${f(PLANET.radius - 5)} ) return 0.0;
  vec3 d = p / r;
  float h = cnpHeight( d );
  float above = r - ( ${f(PLANET.radius)} + h );
  return cnpMask( d, h ) * ( 1.0 - smoothstep( ${f(CANOPY_BOTTOM)}, ${f(CANOPY_BOTTOM + 2)}, above ) );
}
// Flecks of sunlight through the leaves (1 = a sunbeam gets through).
float canopyFlecks( vec3 p ) {
  float n = cnpNoise( p * 0.45 ) * 0.65 + cnpNoise( p * 1.3 ) * 0.35;
  return smoothstep( 0.6, 0.7, n );
}
`;
