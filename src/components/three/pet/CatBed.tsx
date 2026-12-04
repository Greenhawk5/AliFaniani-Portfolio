import { useMemo } from 'react'
import * as THREE from 'three'
import { useGLTF } from '@react-three/drei'
import { Interactable } from '@/components/three/Interactable'
import { PET_STATION_PROPS } from '@/systems/pet/petLocations'
import { useUiStore } from '@/stores/uiStore'
import { useSettingsStore } from '@/stores/settingsStore'
import { usePetStore } from '@/stores/usePetStore'

export function CatBed() {
  const { scene } = useGLTF(PET_STATION_PROPS.bed.file, false)
  const focus = useUiStore((s) => s.focus)
  const isCameraMoving = useUiStore((s) => s.isCameraMoving)
  const setPetPanelOpen = useUiStore((s) => s.setPetPanelOpen)
  const cameraMode = useSettingsStore((s) => s.cameraMode)
  const catStatus = usePetStore((s) => s.snapshot.statusText)

  const isFocused = focus === 'catBed'
  const handleActivate = () => {
    // 1st click frames the bed smoothly; 2nd click (when stationary) opens Lumi info
    if (cameraMode === 'free' || (isFocused && !isCameraMoving)) {
      setPetPanelOpen(true)
    }
  }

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
      label={isFocused ? 'Cat Bed · Click for Lumi Info' : `Cat Bed · ${catStatus}`}
      focusable
      onActivate={handleActivate}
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

