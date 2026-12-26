// Atmospheric turbulence: warm air near the ground bends light by tiny, shifting amounts, so far
// things (the moon, distant hills, the stars) waver and shimmer while near ones stay still. A
// screen effect: each pixel is read from a slightly displaced spot, the displacement growing with
// the distance in the depth buffer, and fading out as the camera climbs out of the thick air.
// And refraction: what is seen through the sea (the bed, swimmers, the clouds beyond its edge at the
// horizon) is displaced too, rippling with the waves and shifted at the waterline, like a straw in a
// glass. Where the sea is comes from each pixel's own ray (the sea is a ball), so it needs no second
// copy of the picture.
import { forwardRef, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { Effect, EffectAttribute } from 'postprocessing';
import { MathUtils, Uniform, Vector3, Vector4 } from 'three';
import { PLANET_RADIUS, SEA, WORLDS } from './world.js';
import { WEATHER } from './weather.js';
import { THREAT } from './threats.js';

const AIR_SCALE_HEIGHT = 70; // m (as in Sky.jsx)

const BEND_RIPPLE = 0.007; // how far the waves displace what's under them, at most (share of the screen's height)
const BEND_SHIFT = 0.02; // and how far the water shifts it all, at most
const BEND_DEEP = 5; // m behind the surface: fully displaced from here on (nothing right at it)
const BEND_CLEAR = [2.5, 6]; // m from the bird, across the view: none within the first, all of it past the second (else an outline showed round it)
const BEND_HIGH = [25, 42]; // m up: gone by the clouds' height (they'd be in front of the sea)

const fragment = /* glsl */ `
uniform float uTime;
uniform float uAir;
uniform vec3 uCam, uFwd, uRight, uUpV; // the camera, and its axes (right and up as long as the picture's half-size at 1 m)
uniform float uBend;
uniform vec4 uBird; // where it is from the camera; w: 1 above the water, 0 under it (then it is seen through the water, bent)

// The distance (along the view axis) at which the pixel's ray meets the sea; -1 if it doesn't.
float seaAt(vec3 dir) {
  float a = dot(dir, dir), b = dot(uCam, dir), c = dot(uCam, uCam) - ${((PLANET_RADIUS + SEA) ** 2).toFixed(2)};
  float disc = b * b - a * c;
  return disc <= 0.0 || b >= 0.0 ? -1.0 : (-b - sqrt(disc)) / a;
}
vec3 rayOf(vec2 uv) { return uFwd + uRight * (uv.x * 2.0 - 1.0) + uUpV * (uv.y * 2.0 - 1.0); }

// Smooth random lumps (-1 to 1, two independent ones at once), no repeats.
vec2 lumpHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xx + p.yz) * p.zy) * 2.0 - 1.0;
}
vec2 lumps(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  i += 512.0; // (the hash likes positive numbers)
  return mix(mix(mix(lumpHash(i), lumpHash(i + vec3(1, 0, 0)), f.x), mix(lumpHash(i + vec3(0, 1, 0)), lumpHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(lumpHash(i + vec3(0, 0, 1)), lumpHash(i + vec3(1, 0, 1)), f.x), mix(lumpHash(i + vec3(0, 1, 1)), lumpHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
const mat3 TURN = mat3(0.0, 0.8, 0.6, -0.8, 0.36, -0.48, -0.6, -0.48, 0.64); // (so that no two sizes of lump line up)

float readDepthAt(vec2 uv) { return getViewZ(readDepth(uv)); } // (negative: nearer is larger)
bool inFront(vec2 uv, float t) { // something nearer than t in the next pixel, any way
  vec2 e = texelSize;
  float z = max(max(readDepthAt(uv + e * vec2(1.0, 0.4)), readDepthAt(uv - e * vec2(1.0, 0.4))), max(readDepthAt(uv + e * vec2(-0.4, 1.0)), readDepthAt(uv - e * vec2(-0.4, 1.0))));
  return -z < t - 0.05;
}

void seaBend(inout vec2 uv, float dist) {
  vec3 dir = rayOf(uv);
  float t = seaAt(dir);
  if (t < 0.0) return;
  float k = uBend * smoothstep(0.0, ${BEND_DEEP.toFixed(1)}, dist - t);
  float beside = length(cross(uBird.xyz, dir)) / length(dir); // how far from the bird this ray passes
  k *= mix(1.0, smoothstep(${BEND_CLEAR[0].toFixed(1)}, ${BEND_CLEAR[1].toFixed(1)}, beside), uBird.w);
  if (k < 0.01) return;
  // The smoothed edge of something in front (its depth can miss that by a pixel): left alone.
  if (inFront(uv, t)) return;
  vec3 w = uCam + dir * t;
  vec3 up = normalize(w);
  // The waves' slope there: random lumps drawn out into crests across the wind (as the sea's own
  // ripples are: Planet.jsx wRipple), and finer ones, each running at its own pace (calmer far off).
  const vec3 axis = vec3(0.2822, 0.9407, 0.1881);
  float turn = uTime * 0.5 / ${(PLANET_RADIUS + SEA).toFixed(1)}, c = cos(turn), s = sin(turn), along = dot(w, axis);
  vec3 crest = w * c - cross(axis, w) * s + axis * along * (1.0 - c - 0.62); // (turned about the planet with the wind)
  vec2 big = lumps(TURN * crest * 0.8 + 0.06 * uTime);
  vec2 fine = lumps(TURN * (TURN * crest) * 2.1 + vec3(big, 0.0) * 0.2 - 0.14 * uTime);
  vec2 wave = (big * 0.9 + fine * 1.1) * ${BEND_RIPPLE.toFixed(4)} * mix(1.0, 0.45, smoothstep(15.0, 80.0, t));
  // Straight down into the water, on the screen: the way it shifts things, the more the more slanting the view.
  vec2 down = -vec2(dot(up, uRight) / dot(uRight, uRight), dot(up, uUpV) / dot(uUpV, uUpV));
  float graze = 1.0 + dot(up, normalize(dir));
  down = normalize(vec2(down.x, down.y) * vec2(resolution.x / resolution.y, 1.0) + 1e-5);
  vec2 move = (wave + down * ${BEND_SHIFT.toFixed(4)} * graze * graze) * vec2(resolution.y / resolution.x, 1.0) * k;
  // Only from under the water too: never the sky over the horizon, or something standing in front.
  // (Half as far when one of those is a little beyond, so that no border shows round them.)
  vec2 far = uv + move * 1.8;
  float t2 = seaAt(rayOf(far));
  if (t2 < 0.0 || -readDepthAt(far) < t2) move *= 0.5;
  vec2 to = uv + move;
  t2 = seaAt(rayOf(to));
  if (t2 < 0.0 || -readDepthAt(to) < t2) return;
  uv = to;
}

void mainUv(inout vec2 uv) {
  float dist = -getViewZ(readDepth(uv));
  if (uBend > 0.0) seaBend(uv, dist);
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

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  outputColor = inputColor;
}
`;

class ShimmerEffect extends Effect {
  constructor() {
    super('ShimmerEffect', fragment, {
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map([
        ['uTime', new Uniform(0)],
        ['uAir', new Uniform(1)],
        ['uCam', new Uniform(new Vector3())],
        ['uFwd', new Uniform(new Vector3())],
        ['uRight', new Uniform(new Vector3())],
        ['uUpV', new Uniform(new Vector3())],
        ['uBend', new Uniform(0)],
        ['uBird', new Uniform(new Vector4())],
      ]),
    });
  }
  update(renderer, inputBuffer, dt) {
    this.uniforms.get('uTime').value += dt;
    if (this.camera3) this.look?.(this.camera3);
  }
}

export const Shimmer = forwardRef(function Shimmer(_, ref) {
  const effect = useMemo(() => new ShimmerEffect(), []);
  useFrame(({ camera }) => {
    effect.camera3 = camera;
    const alt = Math.max(0, camera.position.length() - (PLANET_RADIUS + SEA));
    effect.uniforms.get('uAir').value = Math.exp(-alt / AIR_SCALE_HEIGHT);
  });
  // The camera as it is drawn with (its matrix is final only now, just before drawing).
  effect.look = (camera) => {
    const u = (n) => effect.uniforms.get(n), e = camera.matrixWorld;
    const tan = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom;
    u('uCam').value.setFromMatrixPosition(e);
    u('uRight').value.setFromMatrixColumn(e, 0).multiplyScalar(tan * camera.aspect);
    u('uUpV').value.setFromMatrixColumn(e, 1).multiplyScalar(tan);
    u('uFwd').value.setFromMatrixColumn(e, 2).negate();
    const bird = THREAT.player?.pos;
    if (bird) {
      const cam = u('uCam').value;
      u('uBird').value.set(bird.x - cam.x, bird.y - cam.y, bird.z - cam.z, MathUtils.smoothstep(bird.length() - (PLANET_RADIUS + SEA), -1.5, -0.5));
    }
    const up = u('uCam').value.length() - (PLANET_RADIUS + SEA); // (under water: none)
    u('uBend').value = up < 0.1 ? 0 : (1 - MathUtils.smoothstep(up, BEND_HIGH[0], BEND_HIGH[1])) * (1 - MathUtils.smoothstep(WEATHER.rain, 0, 0.06)) * (WORLDS.cam.tide ? 0 : 1); // (none on the rock planet: its water's ball is off the centre, this one's isn't) (none in the rain: it would bend the drops in front of the sea too)
  };
  return <primitive ref={ref} object={effect} dispose={null} />;
});
