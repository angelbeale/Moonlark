// Camera look: soft bloom around the sun and anything glowing, filmic tone mapping, then a
// muted, slightly contrasty grade with a vignette and fine film grain. Aims for the hazy,
// washed-out, painterly feel of games like Shadow of the Colossus.
import { EffectComposer, Bloom, ToneMapping, HueSaturation, BrightnessContrast, Vignette, Noise } from '@react-three/postprocessing';
import { BlendFunction, ToneMappingMode } from 'postprocessing';
import { Shimmer } from './Shimmer.jsx';

export default function Effects() {
  return (
    <EffectComposer multisampling={2}>
      <Shimmer />
      <Bloom mipmapBlur luminanceThreshold={1.05} luminanceSmoothing={0.3} intensity={0.9} radius={0.8} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <HueSaturation saturation={-0.1} />
      <BrightnessContrast brightness={0} contrast={0.08} />
      <Vignette offset={0.3} darkness={0.55} />
      <Noise premultiply blendFunction={BlendFunction.SOFT_LIGHT} opacity={0.12} />
    </EffectComposer>
  );
}
