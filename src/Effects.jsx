// Camera look: soft bloom around the sun and anything glowing, filmic tone mapping, then a
// muted, slightly contrasty grade with a vignette and fine film grain. Aims for the hazy,
// washed-out, painterly feel of games like Shadow of the Colossus.
import { EffectComposer, Bloom, ToneMapping, HueSaturation, BrightnessContrast, Vignette, Noise } from '@react-three/postprocessing';
import { BlendFunction, ToneMappingMode } from 'postprocessing';
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { CleanFrame } from './CleanFrame.jsx';
import { Shimmer } from './Shimmer.jsx';
import { THREAT } from './threats.js';
import { LIGHT } from './quality.js';

const VIGNETTE = 0.55; // the edges' darkness…
const VIGNETTE_HAWK = 0.4; // …and how much darker as the hawk's chase closes in

export const COMPOSER = { current: null }; // (App.jsx AutoQuality resizes it with the picture's sharpness)
export default function Effects() {
  const vignette = useRef();
  const composer = useRef();
  COMPOSER.current = composer;
  if (typeof window !== 'undefined' && /debug/.test(location.search)) window.composerRef = composer; // (for tests)
  useFrame(() => {
    const v = vignette.current;
    if (v) v.darkness = VIGNETTE + VIGNETTE_HAWK * THREAT.hawkNear;
  });
  return (
    <EffectComposer multisampling={2} ref={composer}>
      <CleanFrame />
      {/* (Phones: neither the heat shimmer, with the sea's refraction, nor the bloom: user, for speed.) */}
      {!LIGHT && <Shimmer />}
      {!LIGHT && <Bloom mipmapBlur luminanceThreshold={1.05} luminanceSmoothing={0.3} intensity={0.9} radius={0.8} />}
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <HueSaturation saturation={-0.1} />
      <BrightnessContrast brightness={0} contrast={0.08} />
      <Vignette ref={vignette} offset={0.3} darkness={VIGNETTE} />
      <Noise premultiply blendFunction={BlendFunction.SOFT_LIGHT} opacity={0.12} />
    </EffectComposer>
  );
}
