import { useMemo } from 'react'
import * as THREE from 'three'
import { useGLTF } from '@react-three/drei'
import { Interactable } from '@/components/three/Interactable'
import { PET_STATION_PROPS } from '@/systems/pet/petLocations'
import { usePetStore } from '@/stores/usePetStore'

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

export function FoodWaterStation() {
  const { scene: foodScene } = useGLTF(PET_STATION_PROPS.foodBowl.file, false)
  const { scene: waterScene } = useGLTF(PET_STATION_PROPS.waterBowl.file, false)
  const actions = usePetStore((s) => s.actions)
  const phase = usePetStore((s) => s.snapshot.phase)

  const foodModel = useMemo(
    () => prepareBowlClone(foodScene, PET_STATION_PROPS.foodBowl.scale, PET_STATION_PROPS.foodBowl.rotationY),
    [foodScene]
  )
  const waterModel = useMemo(
    () => prepareBowlClone(waterScene, PET_STATION_PROPS.waterBowl.scale, PET_STATION_PROPS.waterBowl.rotationY),
    [waterScene]
  )

  return (
    <Interactable
      id="petBowls"
      label={phase === 'sleep' ? 'Pet Bowls (Sleeping Hours)' : 'Food & Water Bowls (Call Lumi)'}
      onActivate={() => actions?.callToBowls()}
    >
      <group>
        <primitive object={foodModel} position={PET_STATION_PROPS.foodBowl.position} />
        <primitive object={waterModel} position={PET_STATION_PROPS.waterBowl.position} />
      </group>
    </Interactable>
  )
}

