import { useMemo } from 'react'
import * as THREE from 'three'
import { useGLTF } from '@react-three/drei'
import { Interactable } from '@/components/three/Interactable'
import { PET_STATION_PROPS } from '@/systems/pet/petLocations'
import { useUiStore } from '@/stores/uiStore'
import { usePetStore } from '@/stores/usePetStore'

export function CatBed() {
  const { scene } = useGLTF(PET_STATION_PROPS.bed.file, false)
  const setPetPanelOpen = useUiStore((s) => s.setPetPanelOpen)
  const catStatus = usePetStore((s) => s.snapshot.statusText)

  const model = useMemo(() => {
    const clone = scene.clone(true)
    clone.scale.setScalar(PET_STATION_PROPS.bed.scale)
    clone.updateMatrixWorld(true)
    const bounds = new THREE.Box3().setFromObject(clone)
    clone.position.y -= bounds.min.y
    clone.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true
        obj.receiveShadow = true
      }
    })
    return clone
  }, [scene])

  return (
    <Interactable
      id="catBed"
      label={`Cat Bed · ${catStatus}`}
      onActivate={() => setPetPanelOpen(true)}
    >
      <group
        position={PET_STATION_PROPS.bed.position}
        rotation={[0, PET_STATION_PROPS.bed.rotationY, 0]}
      >
        <primitive object={model} />
      </group>
    </Interactable>
  )
}

