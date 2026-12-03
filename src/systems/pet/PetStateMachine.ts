import {
  findWaypointPath,
  getSegmentHopHeight,
  PET_ACTIVITIES,
  PET_WAYPOINTS,
  type PetActivityId,
  type PetClipName,
  type WaypointId,
} from './petLocations'

export type PetLocomotionMode = 'settled' | 'walking' | 'hopping'

export interface PetInteractionState {
  active: boolean
  kind: 'pet_sleep' | 'pet_awake' | 'call_bowls'
  untilMs: number
  lookYawOffsetRad: number
  message: string
}

export interface PetRuntimeSnapshot {
  activity: PetActivityId
  mode: PetLocomotionMode
  clip: PetClipName
  x: number
  y: number
  z: number
  yaw: number
  currentNode: WaypointId
  targetNode: WaypointId
  reaction: PetInteractionState
}

const WALK_SPEED_MPS = 0.58
const HOP_DURATION_SEC = 0.58
const TURN_SPEED_RAD = 7.5
const PLAY_BEAT_DURATION_MS = 6000
const PLAY_BEAT_COOLDOWN_MS = 38_000

/** Shortest signed angle delta from `a` to `b` in [-PI, PI]. */
export function shortestAngleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  if (d < -Math.PI) d += Math.PI * 2
  return d
}

export function approachAngle(current: number, target: number, maxStep: number): number {
  const delta = shortestAngleDelta(current, target)
  if (Math.abs(delta) <= maxStep) return target
  return current + Math.sign(delta) * maxStep
}

/**
 * Deterministic finite-state locomotion and behavior machine for the virtual cat.
 * Guarantees mutual exclusion between activities, smooth waypoint traversal with
 * zero teleportation, and natural elevated hops (bed cushion, sofa, desk).
 */
export class PetStateMachine {
  private activity: PetActivityId
  private mode: PetLocomotionMode = 'settled'
  private clip: PetClipName

  private x: number
  private y: number
  private z: number
  private yaw: number

  private currentNode: WaypointId
  private segFromNode: WaypointId
  private segToNode: WaypointId
  private pathQueue: WaypointId[] = []

  private segStartX = 0
  private segStartY = 0
  private segStartZ = 0
  private segEndX = 0
  private segEndY = 0
  private segEndZ = 0
  private segProgress = 0
  private segDuration = 0
  private segHopHeight = 0

  private nextPlayBeatAtMs = 0
  private playBeatUntilMs = 0
  private onStateChanged?: (activity: PetActivityId, mode: PetLocomotionMode) => void

  private reaction: PetInteractionState = {
    active: false,
    kind: 'pet_awake',
    untilMs: 0,
    lookYawOffsetRad: 0,
    message: '',
  }

  constructor(
    initialActivity: PetActivityId,
    nowMs = 0,
    onStateChanged?: (activity: PetActivityId, mode: PetLocomotionMode) => void
  ) {
    const spec = PET_ACTIVITIES[initialActivity]
    const wp = PET_WAYPOINTS[spec.waypointId]
    this.activity = initialActivity
    this.currentNode = spec.waypointId
    this.segFromNode = spec.waypointId
    this.segToNode = spec.waypointId
    this.x = wp.x
    this.y = wp.y
    this.z = wp.z
    this.yaw = spec.yaw
    this.clip = spec.idleClip
    this.nextPlayBeatAtMs = nowMs + PLAY_BEAT_COOLDOWN_MS
    this.onStateChanged = onStateChanged
  }

  requestActivity(nextActivity: PetActivityId, nowMs = Date.now()): void {
    const destSpec = PET_ACTIVITIES[nextActivity]
    const destNode = destSpec.waypointId

    if (this.activity === nextActivity && (this.mode === 'settled' || this.lastQueuedNode() === destNode)) {
      return
    }

    this.activity = nextActivity
    this.playBeatUntilMs = 0

    if (this.mode === 'settled') {
      if (this.currentNode === destNode) {
        this.clip = destSpec.idleClip
        this.onStateChanged?.(this.activity, this.mode)
        return
      }
      const route = findWaypointPath(this.currentNode, destNode)
      if (route.length === 0) {
        this.settleAtDestination(nowMs)
        return
      }
      this.pathQueue = route
      this.startNextSegment(this.currentNode)
      this.onStateChanged?.(this.activity, this.mode)
      return
    }

    // Mid-movement interruption: stay continuous from current active segment target
    const resumeAnchor = this.segToNode
    const restRoute = findWaypointPath(resumeAnchor, destNode)
    this.pathQueue = restRoute
    this.onStateChanged?.(this.activity, this.mode)
  }

  triggerInteraction(
    kind: 'pet_cat' | 'call_bowls',
    cameraPos?: { x: number; z: number },
    nowMs = Date.now()
  ): PetInteractionState {
    if (kind === 'pet_cat') {
      if (this.activity === 'sleep' && this.mode === 'settled') {
        this.reaction = {
          active: true,
          kind: 'pet_sleep',
          untilMs: nowMs + 2200,
          lookYawOffsetRad: 0,
          message: 'Purring softly in sleep…',
        }
        return this.reaction
      }

      // Compute gentle head glance relative to current facing yaw
      let lookOffset = 0
      if (cameraPos) {
        const desiredWorldYaw = Math.atan2(-(cameraPos.z - this.z), cameraPos.x - this.x)
        const delta = shortestAngleDelta(this.yaw, desiredWorldYaw)
        lookOffset = Math.max(-0.55, Math.min(0.55, delta))
      }

      if (this.mode === 'settled' && PET_ACTIVITIES[this.activity].allowPlayBeat) {
        this.playBeatUntilMs = nowMs + PLAY_BEAT_DURATION_MS
        this.clip = 'Take 001'
      }

      this.reaction = {
        active: true,
        kind: 'pet_awake',
        untilMs: nowMs + 2800,
        lookYawOffsetRad: lookOffset,
        message: 'Lumi perks up happily',
      }
      return this.reaction
    }

    // Call to bowls only honored when not night-sleeping
    if (this.activity !== 'sleep') {
      const bowlActivity: PetActivityId = this.activity === 'eat' ? 'drink' : 'eat'
      this.requestActivity(bowlActivity, nowMs)
      this.reaction = {
        active: true,
        kind: 'call_bowls',
        untilMs: nowMs + 2600,
        lookYawOffsetRad: 0,
        message: bowlActivity === 'eat' ? 'Heading over for kibble' : 'Trotting over for fresh water',
      }
    }
    return this.reaction
  }

  step(dtSec: number, nowMs = Date.now()): void {
    const dt = Math.min(Math.max(dtSec, 0), 0.05)

    if (this.reaction.active && nowMs >= this.reaction.untilMs) {
      this.reaction.active = false
    }

    if (this.mode === 'settled') {
      const spec = PET_ACTIVITIES[this.activity]
      this.yaw = approachAngle(this.yaw, spec.yaw, TURN_SPEED_RAD * 0.45 * dt)

      if (this.activity !== 'sleep' && spec.allowPlayBeat) {
        if (this.playBeatUntilMs > nowMs) {
          this.clip = 'Take 001'
        } else if (this.playBeatUntilMs !== 0 && nowMs >= this.playBeatUntilMs) {
          this.playBeatUntilMs = 0
          this.clip = spec.idleClip
          this.nextPlayBeatAtMs = nowMs + PLAY_BEAT_COOLDOWN_MS
        } else if (nowMs >= this.nextPlayBeatAtMs) {
          this.playBeatUntilMs = nowMs + PLAY_BEAT_DURATION_MS
          this.clip = 'Take 001'
        } else {
          this.clip = spec.idleClip
        }
      } else {
        this.clip = spec.idleClip
      }
      return
    }

    // Advance current path segment continuously
    if (this.segDuration <= 0.0001) {
      this.finishCurrentSegment(nowMs)
      return
    }

    this.segProgress = Math.min(1, this.segProgress + dt / this.segDuration)
    const t = this.segProgress
    const eased = this.mode === 'hopping' ? t * t * (3 - 2 * t) : t

    this.x = this.segStartX + (this.segEndX - this.segStartX) * eased
    this.z = this.segStartZ + (this.segEndZ - this.segStartZ) * eased
    const linearY = this.segStartY + (this.segEndY - this.segStartY) * eased
    this.y =
      this.segHopHeight > 0 ? linearY + 4 * this.segHopHeight * eased * (1 - eased) : linearY

    const dx = this.segEndX - this.segStartX
    const dz = this.segEndZ - this.segStartZ
    if (dx * dx + dz * dz > 1e-6) {
      const moveYaw = Math.atan2(-dz, dx)
      this.yaw = approachAngle(this.yaw, moveYaw, TURN_SPEED_RAD * dt)
    }

    if (this.segProgress >= 1) {
      this.finishCurrentSegment(nowMs)
    }
  }

  getSnapshot(): PetRuntimeSnapshot {
    return {
      activity: this.activity,
      mode: this.mode,
      clip: this.clip,
      x: this.x,
      y: this.y,
      z: this.z,
      yaw: this.yaw,
      currentNode: this.currentNode,
      targetNode: this.lastQueuedNode(),
      reaction: this.reaction,
    }
  }

  private lastQueuedNode(): WaypointId {
    if (this.pathQueue.length > 0) return this.pathQueue[this.pathQueue.length - 1]
    return this.mode === 'settled' ? this.currentNode : this.segToNode
  }

  private startNextSegment(fromNode: WaypointId): void {
    const nextNode = this.pathQueue.shift()
    if (!nextNode) {
      this.settleAtDestination(Date.now())
      return
    }
    const targetWp = PET_WAYPOINTS[nextNode]
    const hop = getSegmentHopHeight(fromNode, nextNode)

    this.segFromNode = fromNode
    this.segToNode = nextNode
    this.segStartX = this.x
    this.segStartY = this.y
    this.segStartZ = this.z
    this.segEndX = targetWp.x
    this.segEndY = targetWp.y
    this.segEndZ = targetWp.z
    this.segProgress = 0
    this.segHopHeight = hop

    const dist = Math.hypot(this.segEndX - this.segStartX, this.segEndZ - this.segStartZ)
    if (hop > 0) {
      this.mode = 'hopping'
      this.segDuration = HOP_DURATION_SEC
      this.clip = 'IdleStand'
    } else {
      this.mode = 'walking'
      this.segDuration = Math.max(0.25, dist / WALK_SPEED_MPS)
      this.clip = 'Walk'
    }
  }

  private finishCurrentSegment(nowMs: number): void {
    this.x = this.segEndX
    this.y = this.segEndY
    this.z = this.segEndZ
    this.currentNode = this.segToNode

    if (this.pathQueue.length > 0) {
      this.startNextSegment(this.currentNode)
      return
    }
    this.settleAtDestination(nowMs)
  }

  private settleAtDestination(nowMs: number): void {
    const spec = PET_ACTIVITIES[this.activity]
    this.mode = 'settled'
    this.segHopHeight = 0
    this.clip = spec.idleClip
    this.nextPlayBeatAtMs = nowMs + PLAY_BEAT_COOLDOWN_MS
    this.playBeatUntilMs = 0
    this.onStateChanged?.(this.activity, this.mode)
  }
}

