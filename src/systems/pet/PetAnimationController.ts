import * as THREE from 'three'
import type { PetClipName } from './petLocations'
import type { PetInteractionState } from './PetStateMachine'

const HEAD_BONE = 'j_head_08_19'
const LEFT_EAR_BONE = 'j_l_ear_020_31'
const RIGHT_EAR_BONE = 'j_r_ear_027_38'
const HEAD_UP_AXIS = new THREE.Vector3(0, 0, 1) // Verified Three.js glTF local UP axis for j_head_08_19
const EAR_TWITCH_AXIS = new THREE.Vector3(1, 0, 0)

/**
 * Wraps Three.js AnimationMixer for smooth crossfading between cat actions and
 * zero-allocation post-mixer procedural micro-reactions (head look & sleepy ear perk).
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

  constructor(root: THREE.Object3D, clips: THREE.AnimationClip[]) {
    this.mixer = new THREE.AnimationMixer(root)
    for (const clip of clips) {
      const action = this.mixer.clipAction(clip)
      action.enabled = true
      action.setLoop(THREE.LoopRepeat, Infinity)
      this.actions.set(clip.name, action)
    }

    root.traverse((obj) => {
      if (obj.name === HEAD_BONE) this.headBone = obj
      else if (obj.name === LEFT_EAR_BONE) this.leftEarBone = obj
      else if (obj.name === RIGHT_EAR_BONE) this.rightEarBone = obj
    })
  }

  setClip(clipName: PetClipName, fadeSec = 0.4): void {
    if (this.activeClip === clipName) return
    const nextAction =
      this.actions.get(clipName) ?? this.actions.get('IdleSit') ?? this.actions.get('Take 001')
    if (!nextAction) return

    const prevAction = this.activeClip ? this.actions.get(this.activeClip) : undefined
    nextAction.reset()
    nextAction.setEffectiveTimeScale(clipName === 'Walk' ? 1.15 : 1.0)
    nextAction.setEffectiveWeight(1)
    nextAction.play()

    if (prevAction && prevAction !== nextAction) {
      prevAction.crossFadeTo(nextAction, fadeSec, true)
    }
    this.activeClip = clipName
  }

  update(deltaSec: number, reaction: PetInteractionState, nowSec: number): void {
    const dt = Math.min(Math.max(deltaSec, 0), 0.05)
    this.mixer.update(dt)

    // Smooth look-at-visitor offset around j_head local Z (world UP)
    const targetYaw =
      reaction.active && reaction.kind === 'pet_awake' ? reaction.lookYawOffsetRad : 0
    this.smoothLookYaw += (targetYaw - this.smoothLookYaw) * Math.min(1, dt * 6)

    if (Math.abs(this.smoothLookYaw) > 0.002 && this.headBone) {
      this.tmpQuat.setFromAxisAngle(HEAD_UP_AXIS, this.smoothLookYaw * 0.85)
      this.headBone.quaternion.multiply(this.tmpQuat)
    }

    // Subtle ear twitch when patted (especially gentle during sleep)
    const earTarget = reaction.active ? 1 : 0
    this.smoothEarTwitch += (earTarget - this.smoothEarTwitch) * Math.min(1, dt * 9)
    if (this.smoothEarTwitch > 0.005) {
      const flutter = Math.sin(nowSec * 14) * 0.14 * this.smoothEarTwitch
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
