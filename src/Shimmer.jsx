// Atmospheric turbulence: warm air near the ground bends light by tiny, shifting amounts, so far
// things (the moon, distant hills, the stars) waver and shimmer while near ones stay still. A
// screen effect: each pixel is read from a slightly displaced spot, the displacement growing with
// the distance in the depth buffer, and fading out as the camera climbs out of the thick air. It
// also cleans up the frame before the bloom (see finite, below).
import { forwardRef, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { Effect, EffectAttribute } from 'postprocessing';
import { Uniform } from 'three';
import { PLANET_RADIUS, SEA } from './world.js';

const AIR_SCALE_HEIGHT = 70; // m (as in Sky.jsx)

const fragment = /* glsl */ `
uniform float uTime;
uniform float uAir;

void mainUv(inout vec2 uv) {
  float dist = -getViewZ(readDepth(uv));
  // Nothing close by; full strength from a few hundred metres; none on the sky (the stars and
  // sun hold still).
  float k = smoothstep(60.0, 380.0, dist) * (1.0 - smoothstep(1300.0, 1700.0, dist));
  if (k * uAir < 0.001) return;
  // Rolling cells of warm air: a few drifting, warped waves (in pixels, so it looks the same at
  // any window size).
  vec2 p = uv * resolution / 900.0;
  float t = uTime;
  float wx = sin(p.y * 61.0 + t * 5.3 + 1.8 * sin(p.x * 23.0 - t * 1.7))
           + 0.6 * sin(p.y * 137.0 - t * 8.1 + 2.0 * sin(p.x * 51.0 + t * 2.3));
  float wy = sin(p.x * 57.0 - t * 4.7 + 1.6 * sin(p.y * 29.0 + t * 1.3))
           + 0.6 * sin(p.x * 121.0 + t * 7.4 + 2.0 * sin(p.y * 47.0 - t * 2.9));
  uv += vec2(wx, wy) * texelSize * 0.75 * k * uAir;
}

// Also the frame's clean-up before the bloom (the next step): a pixel some shader got wrong (not a
// number, or infinite, as an overflowing highlight can be on a phone's lower-precision GPU) would
// be spread by the bloom's blur into a big black block, strobing as it comes and goes. Such a pixel
// is made 0 here, and runaway brightness capped (at 32, far above the bloom threshold).
float finite(float x) {
  if (x >= 0.0 && x <= 32.0) return x; // (false for a NaN)
  return x > 32.0 ? 32.0 : 0.0;
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  outputColor = vec4(finite(inputColor.r), finite(inputColor.g), finite(inputColor.b), finite(inputColor.a));
}
`;

class ShimmerEffect extends Effect {
  constructor() {
    super('ShimmerEffect', fragment, {
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map([
        ['uTime', new Uniform(0)],
        ['uAir', new Uniform(1)],
      ]),
    });
  }
  update(renderer, inputBuffer, dt) {
    this.uniforms.get('uTime').value += dt;
  }
}

export const Shimmer = forwardRef(function Shimmer(_, ref) {
  const effect = useMemo(() => new ShimmerEffect(), []);
  useFrame(({ camera }) => {
    const alt = Math.max(0, camera.position.length() - (PLANET_RADIUS + SEA));
    effect.uniforms.get('uAir').value = Math.exp(-alt / AIR_SCALE_HEIGHT);
  });
  return <primitive ref={ref} object={effect} dispose={null} />;
});
