// The frame's clean-up, a step of its own between drawing the scene and the screen effects. A single
// pixel some shader got wrong (not a number, or infinite) is spread by the bloom's blur over half the
// screen or all of it: a black rectangle, strobing as the pixel comes and goes. Such a pixel is made
// black here, by itself (an infinite one too, or it would glow), and runaway brightness capped. It has to be its own pass: effects side by side
// are merged into one, where the bloom reads the frame as it was before any of them.
import { forwardRef, useMemo } from 'react';
import { ShaderMaterial } from 'three';
import { ShaderPass } from 'postprocessing';

const BRIGHTEST = 64; // far above the bloom threshold

const makePass = () => {
  const pass = new ShaderPass(new ShaderMaterial({
    uniforms: { inputBuffer: { value: null } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D inputBuffer;
      varying vec2 vUv;
      float finite(float x) {
        if (x >= 0.0 && x <= ${BRIGHTEST.toFixed(1)}) return x; // (false for a NaN)
        return x > ${BRIGHTEST.toFixed(1)} && x < 65000.0 ? ${BRIGHTEST.toFixed(1)} : 0.0; // (beyond that: infinite)
      }
      void main() {
        vec4 c = texture2D(inputBuffer, vUv);
        gl_FragColor = vec4(finite(c.r), finite(c.g), finite(c.b), finite(c.a));
      }`,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  }), 'inputBuffer');
  pass.name = 'CleanFrame';
  return pass;
};

export const CleanFrame = forwardRef(function CleanFrame(_, ref) {
  const pass = useMemo(makePass, []);
  return <primitive ref={ref} object={pass} dispose={null} />;
});
