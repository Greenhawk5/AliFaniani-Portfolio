import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useGLTF } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { SkeletonUtils } from 'three-stdlib'
import { Interactable } from '@/components/three/Interactable'
import { CAT_SCALE, PET_STATION_PROPS } from '@/systems/pet/petLocations'
import { PetScheduleManager } from '@/systems/pet/PetScheduleManager'
import { PetStateMachine } from '@/systems/pet/PetStateMachine'
import { PetAnimationController } from '@/systems/pet/PetAnimationController'
import { buildPetUiSnapshot, usePetStore } from '@/stores/usePetStore'

export function LivingCat() {
  const { scene, animations } = useGLTF('/models/pet/cat.glb', false)
  const catGroupRef = useRef<THREE.Group>(null)
  const { camera } = useThree()

  const statusLabel = usePetStore((s) => `${s.snapshot.name} · ${s.snapshot.activityLabel}`)
  const setSnapshot = usePetStore((s) => s.setSnapshot)
  const setFeedback = usePetStore((s) => s.setFeedback)
  const registerActions = usePetStore((s) => s.registerActions)

  const clonedScene = useMemo(() => {
    const clone = SkeletonUtils.clone(scene)
    clone.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true
        obj.receiveShadow = true
        // Prevent frustum pop when skeletal poses shift relative to rest bounds
        obj.frustumCulled = false
      }
    })
    return clone
  }, [scene])

  const scheduleRef = useRef<PetScheduleManager | null>(null)
  const stateMachineRef = useRef<PetStateMachine | null>(null)
  const animCtrlRef = useRef<PetAnimationController | null>(null)
  const feedbackTimerRef = useRef<number | null>(null)

  useEffect(() => {
    const now = new Date()
    const nowMs = now.getTime()
    const schedule = new PetScheduleManager({ now })
    const initialSchedule = schedule.getSnapshot(now)

    const publishSnapshot = (feedback: string | null = null) => {
      const sm = stateMachineRef.current
      if (!sm) return
      const runtime = sm.getSnapshot()
      setSnapshot(
        buildPetUiSnapshot(schedule.getSnapshot(new Date()), runtime.activity, runtime.mode, feedback)
      )
    }

    const stateMachine = new PetStateMachine(initialSchedule.activity, nowMs, () => {
      publishSnapshot(usePetStore.getState().snapshot.lastFeedback)
    })

    const animCtrl = new PetAnimationController(clonedScene, animations)
    animCtrl.setClip(stateMachine.getSnapshot().clip, 0)

    scheduleRef.current = schedule
    stateMachineRef.current = stateMachine
    animCtrlRef.current = animCtrl

    // Snap initial transform cleanly on mount (zero starting origin jump)
    if (catGroupRef.current) {
      const s = stateMachine.getSnapshot()
      catGroupRef.current.position.set(s.x, s.y, s.z)
      catGroupRef.current.rotation.set(0, s.yaw, 0)
    }
    publishSnapshot(null)

    const showFeedback = (message: string) => {
      setFeedback(message)
      if (feedbackTimerRef.current !== null) window.clearTimeout(feedbackTimerRef.current)
      feedbackTimerRef.current = window.setTimeout(() => {
        setFeedback(null)
      }, 3200)
    }

    schedule.start((ev) => {
      stateMachine.requestActivity(ev.activity, Date.now())
      publishSnapshot(usePetStore.getState().snapshot.lastFeedback)
    })

    const dispatchActivityCall = (targetActivity: 'eat' | 'drink' | 'sleep' | 'sofa' | 'desk' | 'rug' | 'tree' | 'observe') => {
      const currentPhase = schedule.syncWithClock(new Date()).phase
      if (currentPhase === 'sleep' && targetActivity !== 'sleep') {
        const reaction = stateMachine.triggerInteraction('pet_cat', undefined, Date.now())
        showFeedback(reaction.message)
        return
      }
      stateMachine.requestActivity(targetActivity, Date.now())
      schedule.overrideDaytimeActivity(targetActivity, new Date())
      const msg =
        targetActivity === 'eat'
          ? 'Heading over for kibble'
          : targetActivity === 'drink'
            ? 'Trotting over for fresh water'
            : `On her way to ${targetActivity}`
      publishSnapshot(msg)
      showFeedback(msg)
    }

    registerActions({
      patCat: () => {
        const reaction = stateMachine.triggerInteraction(
          'pet_cat',
          { x: camera.position.x, z: camera.position.z },
          Date.now()
        )
        showFeedback(reaction.message)
      },
      callToBowls: () => {
        const currentPhase = schedule.syncWithClock(new Date()).phase
        if (currentPhase === 'sleep') {
          const reaction = stateMachine.triggerInteraction('pet_cat', undefined, Date.now())
          showFeedback(reaction.message)
          return
        }
        const reaction = stateMachine.triggerInteraction('call_bowls', undefined, Date.now())
        const nextAct = stateMachine.getSnapshot().activity
        schedule.overrideDaytimeActivity(nextAct, new Date())
        publishSnapshot(reaction.message)
        showFeedback(reaction.message)
      },
      callToActivity: (targetActivity) => {
        dispatchActivityCall(targetActivity)
      },
      refreshSchedule: () => {
        const s = schedule.getSnapshot(new Date())
        const runtime = stateMachine.getSnapshot()
        setSnapshot(buildPetUiSnapshot(s, runtime.activity, runtime.mode, usePetStore.getState().snapshot.lastFeedback))
        return s
      },
    })

    return () => {
      schedule.stop()
      animCtrl.dispose()
      if (feedbackTimerRef.current !== null) window.clearTimeout(feedbackTimerRef.current)
      registerActions(null)
    }
  }, [animations, camera, clonedScene, registerActions, setFeedback, setSnapshot])

  useFrame((state, delta) => {
    const sm = stateMachineRef.current
    const anim = animCtrlRef.current
    const grp = catGroupRef.current
    if (!sm || !anim || !grp) return

    const nowMs = Date.now()
    const totalDt = Math.min(Math.max(delta, 0), 0.25)
    let remaining = totalDt
    while (remaining > 0.0001) {
      const stepDt = Math.min(remaining, 0.05)
      sm.step(stepDt, nowMs)
      remaining -= stepDt
    }
    const snap = sm.getSnapshot()
    grp.position.set(snap.x, snap.y, snap.z)
    grp.rotation.set(0, snap.yaw, 0)

    const fadeSec =
      snap.jumpPhase !== null
        ? snap.jumpPhase === 'prepare' || snap.jumpPhase === 'recover'
          ? 0.14
          : 0.08
        : snap.clip === 'Walk'
          ? 0.24
          : snap.clip === 'Sleep'
            ? 0.55
            : 0.36
    anim.setClip(snap.clip, fadeSec, snap.clipDurationSec, snap.walkSpeedRatio)
    anim.update(totalDt, snap.reaction, state.clock.elapsedTime)
  })

  return (
    <Interactable
      id="livingCat"
      label={statusLabel}
      onActivate={() => usePetStore.getState().actions?.patCat()}
    >
      <group
        ref={catGroupRef}
        position={PET_STATION_PROPS.bed.position}
        scale={CAT_SCALE}
      >
        <primitive object={clonedScene} />
      </group>
    </Interactable>
  )
}
