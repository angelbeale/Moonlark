// Bioluminescence shared by the glowing mushrooms, their halos and the fireflies.
// GLOW.night is set every frame by the sky (0 = full day, 1 = night where the camera is).
import * as THREE from 'three';

export const GLOW = { night: 0 };

/** One colour per mushroom variant: cyan, green, violet, amber. */
export const GLOW_COLORS = ['#38e8ff', '#7dff6a', '#b06bff', '#ffb648'].map((c) => new THREE.Color(c));
export const FIREFLY_COLOR = new THREE.Color('#d8ff6a');

/**
 * Lit like any other surface, but also emits light in its own vertex colour: bright saturated
 * caps glow strongly, pale stems only faintly (the colour is squared before it's emitted).
 */
export const GLOW_MATERIAL = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.55,
  emissive: '#ffffff',
  emissiveIntensity: 1,
});
GLOW_MATERIAL.onBeforeCompile = (shader) => {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <emissivemap_fragment>',
    '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vColor.rgb * vColor.rgb;',
  );
};
