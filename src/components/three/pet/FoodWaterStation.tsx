import { useMemo } from 'react'
import * as THREE from 'three'
import { useGLTF } from '@react-three/drei'
import { Interactable } from '@/components/three/Interactable'
import { PET_STATION_PROPS } from '@/systems/pet/petLocations'
import { useUiStore, type StationPanelKind } from '@/stores/uiStore'
import { useSettingsStore } from '@/stores/settingsStore'

function prepareBowlClone(scene: THREE.Group, scale: number, rotY: number): THREE.Group {
  const clone = scene.clone(true)
  clone.rotation.set(0, rotY, 0)
  clone.scale.setScalar(scale)
  clone.updateMatrixWorld(true)
  const bounds = new THREE.Box3().setFromObject(clone)
  const center = bounds.getCenter(new THREE.Vector3())
  clone.position.x -= center.x
  clone.position.y -= bounds.min.y
  clone.position.z -= center.z
  clone.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true
      obj.receiveShadow = true
    }
  })
  return clone
}

/**
 * Food and water station props exposed as independent focusable targets:
 * first click smoothly frames the bowl; second click opens its contextual modal.
 */
export function FoodWaterStation() {
  const { scene: foodScene } = useGLTF(PET_STATION_PROPS.foodBowl.file, false)
  const { scene: waterScene } = useGLTF(PET_STATION_PROPS.waterBowl.file, false)
  const focus = useUiStore((s) => s.focus)
  const isCameraMoving = useUiStore((s) => s.isCameraMoving)
  const setStationPanel = useUiStore((s) => s.setStationPanel)
  const cameraMode = useSettingsStore((s) => s.cameraMode)

  const foodModel = useMemo(
    () =>
      prepareBowlClone(
        foodScene,
        PET_STATION_PROPS.foodBowl.scale,
        PET_STATION_PROPS.foodBowl.rotationY
      ),
    [foodScene]
  )
  const waterModel = useMemo(
    () =>
      prepareBowlClone(
        waterScene,
        PET_STATION_PROPS.waterBowl.scale,
        PET_STATION_PROPS.waterBowl.rotationY
      ),
    [waterScene]
  )

  const handleActivate = (target: Exclude<StationPanelKind, null>) => {
    if (cameraMode === 'free' || (focus === target && !isCameraMoving)) {
      setStationPanel(target)
    }
  }

  return (
    <group>
      <Interactable
        id="foodBowl"
        label={
          focus === 'foodBowl'
            ? 'Feeding Station — click to inspect'
            : 'Feeding Station — click to focus'
        }
        focusable
        onActivate={() => handleActivate('foodBowl')}
      >
        <primitive object={foodModel} position={PET_STATION_PROPS.foodBowl.position} />
      </Interactable>

      <Interactable
        id="waterBowl"
        label={
          focus === 'waterBowl'
            ? 'Water Dispenser — click to inspect'
            : 'Water Dispenser — click to focus'
        }
        focusable
        onActivate={() => handleActivate('waterBowl')}
      >
        <primitive object={waterModel} position={PET_STATION_PROPS.waterBowl.position} />
      </Interactable>
    </group>
  )
}
