import * as THREE from 'three'
import type { PetClipName } from './petLocations'
import type { PetInteractionState } from './PetStateMachine'

const HEAD_BONE = 'j_head_08_19'
const LEFT_EAR_BONE = 'j_l_ear_020_31'
const RIGHT_EAR_BONE = 'j_r_ear_027_38'

const WORLD_UP = new THREE.Vector3(0, 1, 0)
const EAR_TWITCH_AXIS = new THREE.Vector3(1, 0, 0)
const MAX_SAFE_GLANCE_YAW_RAD = 0.42

const ONE_SHOT_CLIPS = new Set<PetClipName>([
  'JumpPrepare',
  'JumpTakeoff',
  'JumpAirborne',
  'JumpLanding',
  'JumpRecover',
])

const NO_HEAD_TWIST_CLIPS = new Set<PetClipName>([
  'EatDrink',
  'Drink',
  'Sleep',
  'Take 001',
  'JumpPrepare',
  'JumpTakeoff',
  'JumpAirborne',
  'JumpLanding',
  'JumpRecover',
])

/**
 * Pure parent-space World-UP axis conversion helper so head glance turns strictly
 * horizontally in world space regardless of neck/spine forward pitch (zero skull barrel-roll).
 */
export function applyWorldUpHeadGlance(
  headBone: THREE.Object3D,
  yawRad: number,
  parentWorldQuatScratch: THREE.Quaternion,
  localAxisScratch: THREE.Vector3,
  deltaQuatScratch: THREE.Quaternion
): void {
  const clamped = Math.max(-MAX_SAFE_GLANCE_YAW_RAD, Math.min(MAX_SAFE_GLANCE_YAW_RAD, yawRad))
  if (Math.abs(clamped) < 0.001) return

  if (headBone.parent) {
    headBone.parent.updateWorldMatrix(true, false)
    headBone.parent.getWorldQuaternion(parentWorldQuatScratch).invert()
    localAxisScratch.copy(WORLD_UP).applyQuaternion(parentWorldQuatScratch).normalize()
  } else {
    localAxisScratch.copy(WORLD_UP)
  }

  deltaQuatScratch.setFromAxisAngle(localAxisScratch, clamped)
  headBone.quaternion.premultiply(deltaQuatScratch)
}

/**
 * Wraps Three.js AnimationMixer for smooth crossfading between cat actions,
 * duration-synced one-shot jump phases, and zero-allocation World-UP head glances.
 */
export class PetAnimationController {
  private readonly mixer: THREE.AnimationMixer
  private readonly actions = new Map<string, THREE.AnimationAction>()
  private activeClip: PetClipName | null = null

  private headBone: THREE.Object3D | null = null
  private leftEarBone: THREE.Object3D | null = null
  private rightEarBone: THREE.Object3D | null = null

  private smoothLookYaw = 0
  private smoothEarTwitch = 0
  private readonly tmpQuat = new THREE.Quaternion()
  private readonly tmpParentInvQuat = new THREE.Quaternion()
  private readonly tmpLocalUp = new THREE.Vector3()

  constructor(root: THREE.Object3D, clips: THREE.AnimationClip[]) {
    this.mixer = new THREE.AnimationMixer(root)
    for (const clip of clips) {
      const action = this.mixer.clipAction(clip)
      action.enabled = true
      if (ONE_SHOT_CLIPS.has(clip.name as PetClipName)) {
        action.setLoop(THREE.LoopOnce, 1)
        action.clampWhenFinished = true
      } else {
        action.setLoop(THREE.LoopRepeat, Infinity)
        action.clampWhenFinished = false
      }
      this.actions.set(clip.name, action)
    }

    root.traverse((obj) => {
      if (obj.name === HEAD_BONE) this.headBone = obj
      else if (obj.name === LEFT_EAR_BONE) this.leftEarBone = obj
      else if (obj.name === RIGHT_EAR_BONE) this.rightEarBone = obj
    })
  }

  setClip(clipName: PetClipName, fadeSec = 0.4, durationOverrideSec?: number, walkSpeedRatio = 1): void {
    if (this.activeClip === clipName) {
      if (clipName === 'Walk' && Math.abs(walkSpeedRatio - 1) > 0.02) {
        const cur = this.actions.get('Walk')
        if (cur) cur.setEffectiveTimeScale(Math.max(0.75, Math.min(1.45, 1.12 * walkSpeedRatio)))
      }
      return
    }

    const fallback = clipName === 'Drink' ? 'EatDrink' : 'IdleSit'
    const nextAction =
      this.actions.get(clipName) ??
      this.actions.get(fallback) ??
      this.actions.get('IdleSit') ??
      this.actions.get('Take 001')
    if (!nextAction) return

    const prevAction = this.activeClip ? this.actions.get(this.activeClip) : undefined
    nextAction.enabled = true
    nextAction.paused = false
    if (ONE_SHOT_CLIPS.has(clipName)) {
      nextAction.setLoop(THREE.LoopOnce, 1)
      nextAction.clampWhenFinished = true
    } else {
      nextAction.setLoop(THREE.LoopRepeat, Infinity)
      nextAction.clampWhenFinished = false
    }
    nextAction.reset()

    const clipDur = nextAction.getClip().duration
    let timeScale = clipName === 'Walk' ? Math.max(0.75, Math.min(1.45, 1.12 * walkSpeedRatio)) : 1.0
    if (durationOverrideSec && durationOverrideSec > 0.05 && clipDur > 0.05) {
      timeScale = Math.max(0.45, Math.min(2.2, clipDur / durationOverrideSec))
    }

    nextAction.setEffectiveTimeScale(timeScale)
    nextAction.setEffectiveWeight(1)
    nextAction.play()

    if (!prevAction || prevAction === nextAction || fadeSec <= 0.01) {
      for (const action of this.actions.values()) {
        if (action !== nextAction) action.stop()
      }
    } else {
      const staleFadeSec = Math.min(fadeSec, 0.08)
      for (const action of this.actions.values()) {
        if (action !== nextAction && action !== prevAction && action.isRunning()) {
          action.fadeOut(staleFadeSec)
        }
      }
      prevAction.crossFadeTo(nextAction, fadeSec, false)
    }
    this.activeClip = clipName
  }

  update(deltaSec: number, reaction: PetInteractionState, nowSec: number): void {
    const dt = Math.min(Math.max(deltaSec, 0), 0.25)
    this.mixer.update(dt)
    const activeAction = this.activeClip ? this.actions.get(this.activeClip) : undefined
    if (activeAction && activeAction.getEffectiveWeight() >= 0.999) {
      for (const action of this.actions.values()) {
        if (action !== activeAction && action.isRunning()) {
          action.stop()
        }
      }
    }

    // Protect pitched clips (EatDrink, Drink, Sleep, Take 001, Jumps) from skull twist
    const allowHeadTwist = !this.activeClip || !NO_HEAD_TWIST_CLIPS.has(this.activeClip)
    const rawTargetYaw =
      allowHeadTwist && reaction.active && reaction.kind === 'pet_awake'
        ? reaction.lookYawOffsetRad
        : 0
    const targetYaw = Math.max(
      -MAX_SAFE_GLANCE_YAW_RAD,
      Math.min(MAX_SAFE_GLANCE_YAW_RAD, rawTargetYaw)
    )
    this.smoothLookYaw += (targetYaw - this.smoothLookYaw) * Math.min(1, dt * 6)

    if (Math.abs(this.smoothLookYaw) > 0.002 && this.headBone) {
      applyWorldUpHeadGlance(
        this.headBone,
        this.smoothLookYaw * 0.85,
        this.tmpParentInvQuat,
        this.tmpLocalUp,
        this.tmpQuat
      )
    }

    // Subtle ear twitch when patted (gentle during sleep/eat/drink)
    const earTarget = reaction.active ? 1 : 0
    this.smoothEarTwitch += (earTarget - this.smoothEarTwitch) * Math.min(1, dt * 9)
    if (this.smoothEarTwitch > 0.005) {
      const amp = allowHeadTwist ? 0.14 : 0.075
      const flutter = Math.sin(nowSec * 14) * amp * this.smoothEarTwitch
      if (this.leftEarBone) {
        this.tmpQuat.setFromAxisAngle(EAR_TWITCH_AXIS, flutter)
        this.leftEarBone.quaternion.multiply(this.tmpQuat)
      }
      if (this.rightEarBone) {
        this.tmpQuat.setFromAxisAngle(EAR_TWITCH_AXIS, -flutter * 0.8)
        this.rightEarBone.quaternion.multiply(this.tmpQuat)
      }
    }
  }

  dispose(): void {
    this.mixer.stopAllAction()
    this.mixer.uncacheRoot(this.mixer.getRoot())
  }
}
