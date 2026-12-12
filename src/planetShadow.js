// The planet's shadow. three.js directional lights shine through everything, so without this the
// sun lights up trees, clouds and rocks on the night side from below. This patch to the built-in
// lit materials cuts a light's direct contribution for any point behind the planet as seen from
// that light (a soft-edged cylinder of shadow). The moon and satellites fall into it too.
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
  irradiance += vec3( 0.42, 0.52, 0.8 ) * ( 0.55 + 0.6 * phase ) * dark;
}
#endif
#if defined( RE_IndirectDiffuse )
  irradiance *= mix( 1.0, 0.42, cnpCover );
#endif
` + THREE.ShaderChunk.lights_fragment_end;
