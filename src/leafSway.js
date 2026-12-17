// Leaf sway: the wind in every leaf card, on the moons and on the planet (its garden, its trees
// and bushes), added to a lit material's shader by addLeafSway. The original motion (user's pick),
// each bush in its own time, and harder under the planet's rain. `wind` is its clock (s), advanced
// by IslandPlants.jsx.
import { PLANET_RADIUS, SEA } from './world.js';
import { RAIN_CENTRE, RAIN_INNER, RAIN_OUTER, RAIN_BASE } from './weather.js';

export const wind = { value: 0 };

/** Add the sway to a shader in onBeforeCompile (before anything else edits its begin_vertex). */
export function addLeafSway(shader) {
  shader.uniforms.uWind = wind;
  // The sway: the original motion, with each bush in its own time (user, 2026-12-17: all the
  // bushes swayed in unison), and harder under the planet's rain. See below.
  shader.uniforms.uRainCentre = { value: RAIN_CENTRE }; // (moved every frame by the weather)
  shader.vertexShader = shader.vertexShader
  .replace('#include <common>', `#include <common>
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
      }`);
}
