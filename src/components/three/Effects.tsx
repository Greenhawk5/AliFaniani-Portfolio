import { EffectComposer, Bloom, Vignette, ToneMapping } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'

export function Effects() {
  return (
    <EffectComposer multisampling={0}>
      <Bloom
        mipmapBlur
        intensity={0.52}
        luminanceThreshold={0.72}
        luminanceSmoothing={0.24}
        radius={0.58}
      />
      <Vignette eskil={false} offset={0.22} darkness={0.52} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  )
}
