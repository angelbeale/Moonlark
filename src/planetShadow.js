// The planet's shadow. three.js directional lights shine through everything, so without this the
// sun lights up trees, clouds and rocks on the night side from below. This patch to the built-in
// lit materials cuts a light's direct contribution for any point behind the planet as seen from
// that light (a soft-edged cylinder of shadow). The moon falls into it too.
// Import once, before anything renders.
import * as THREE from 'three';
import { PLANET_RADIUS } from './world.js';
import { CANOPY_GLSL } from './canopy.js';

const R = PLANET_RADIUS.toFixed(1);

// Every built-in material: pass the world position to the fragment shader.
THREE.ShaderChunk.common += /* glsl */ `
varying vec3 vPlanetWorld;
`;
THREE.ShaderChunk.project_vertex += /* glsl */ `
{
  vec4 planetWorld = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    planetWorld = instanceMatrix * planetWorld;
  #endif
  vPlanetWorld = ( modelMatrix * planetWorld ).xyz;
}
`;

// Lit materials: how much of a directional light reaches this point (0 = in the planet's shadow).
THREE.ShaderChunk.lights_pars_begin += /* glsl */ `
float planetShadow( vec3 lightDirView ) {
  vec3 s = normalize( ( vec4( lightDirView, 0.0 ) * viewMatrix ).xyz ); // toward the light, world space
  float along = dot( vPlanetWorld, s );
  if ( along > 0.0 ) return 1.0; // on the light's side of the planet
  float perp = length( vPlanetWorld - along * s ); // distance from the shadow's axis
  return smoothstep( ${R} * 0.97, ${R} * 1.07, perp );
}
`;
// Under the high forest canopy: sunlight only gets through in flecks, and the sky light is dimmer.
THREE.ShaderChunk.lights_pars_begin += CANOPY_GLSL;
THREE.ShaderChunk.lights_fragment_begin =
  `float cnpCover = canopyCover( vPlanetWorld );
float cnpSun = mix( 1.0, 0.08 + 0.92 * canopyFlecks( vPlanetWorld ), cnpCover );
` +
  THREE.ShaderChunk.lights_fragment_begin.replace(
    'getDirectionalLightInfo( directionalLight, directLight );',
    'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= planetShadow( directionalLight.direction ) * cnpSun;',
  );
// Moonlit night: wherever the sun has set, a soft cool ambient glow, brighter the fuller the moon,
// so the night side is dark but readable from anywhere (on it, beside it, or out in space).
// Directional light 0 is the sun and 1 the moon (see Sky.jsx).
THREE.ShaderChunk.lights_fragment_end =
  `#if defined( RE_IndirectDiffuse ) && NUM_DIR_LIGHTS > 1
{
  vec3 sunW = normalize( ( vec4( directionalLights[ 0 ].direction, 0.0 ) * viewMatrix ).xyz );
  vec3 moonW = normalize( ( vec4( directionalLights[ 1 ].direction, 0.0 ) * viewMatrix ).xyz );
  float dark = 1.0 - smoothstep( -0.25, 0.15, dot( normalize( vPlanetWorld ), sunW ) );
  float phase = 0.5 * ( 1.0 - dot( moonW, sunW ) ); // 0 new moon … 1 full
  irradiance += vec3( 0.42, 0.52, 0.8 ) * ( 1.25 + 0.95 * phase ) * dark; // (raised from 0.55 + 0.6: user, nights less dark)
}
#endif
#if defined( RE_IndirectDiffuse )
  irradiance *= mix( 1.0, 0.42, cnpCover );
#endif
` + THREE.ShaderChunk.lights_fragment_end;

// Haze (scene fog): three.js thickens it with straight-line distance, as if all the air on the
// way were as thick as the air at the camera. Looking up, most of the way runs through thin high
// air, so the moon and anything high up came out washed nearly white by day. Here the distance
// is weighted by how dense the air is along the way (sampled along the line of sight), relative
// to the air at the camera; it never adds haze (looking down keeps the old look), only takes it
// away. Underwater (camera below sea level) is left as it was. AIR_H matches Sky.jsx's
// AIR_SCALE_HEIGHT, which already thins the fog with the camera's own height.
const AIR_H = '70.0';
THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  float airDepth = vFogDepth;
  {
    float camAlt = length( cameraPosition ) - ${R};
    if ( camAlt > 0.0 ) {
      float camAir = exp( -camAlt / ${AIR_H} );
      float air = 0.0;
      for ( int i = 0; i < 6; i++ ) {
        vec3 p = mix( cameraPosition, vPlanetWorld, ( float( i ) + 0.5 ) / 6.0 );
        air += exp( -max( length( p ) - ${R}, 0.0 ) / ${AIR_H} );
      }
      airDepth *= min( 1.0, ( air / 6.0 ) / camAir );
    }
  }
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * airDepth * airDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, airDepth );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif
`;
