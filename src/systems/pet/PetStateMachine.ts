import {
  findVariedWaypointPath,
  getSegmentHopHeight,
  PET_ACTIVITIES,
  PET_WAYPOINTS,
  type PetActivityId,
  type PetClipName,
  type WaypointId,
} from './petLocations'

export type PetLocomotionMode = 'settled' | 'walking' | 'hopping'
export type JumpPhase = 'prepare' | 'takeoff' | 'airborne' | 'landing' | 'recover'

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
  jumpPhase: JumpPhase | null
  clip: PetClipName
  clipDurationSec?: number
  walkSpeedRatio: number
  x: number
  y: number
  z: number
  yaw: number
  currentNode: WaypointId
  targetNode: WaypointId
  reaction: PetInteractionState
}

const BASE_WALK_SPEED_MPS = 0.56
const TURN_SPEED_RAD = 8.2
const PLAY_BEAT_DURATION_MS = 6000
const PLAY_BEAT_COOLDOWN_MS = 38_000
const MAX_GLANCE_YAW_RAD = 0.42

interface CurveSegment {
  kind: 'line' | 'corner'
  ax: number
  az: number
  cx: number
  cz: number
  bx: number
  bz: number
  startY: number
  endY: number
  length: number
  nodeAtEnd?: WaypointId
}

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

function cubicBezier(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const u = 1 - t
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3
}

/** Builds a smooth C1 corner-rounded spline chain for consecutive flat floor waypoints. */
function buildFlatSplineChain(
  startPos: { x: number; y: number; z: number },
  nodes: WaypointId[]
): CurveSegment[] {
  if (nodes.length === 0) return []
  const pts = [
    startPos,
    ...nodes.map((id) => ({
      x: PET_WAYPOINTS[id].x,
      y: PET_WAYPOINTS[id].y,
      z: PET_WAYPOINTS[id].z,
      id,
    })),
  ]

  const segs: CurveSegment[] = []
  let cursorX = pts[0].x
  let cursorY = pts[0].y
  let cursorZ = pts[0].z

  for (let i = 1; i < pts.length; i++) {
    const cur = pts[i]
    const isLast = i === pts.length - 1
    if (isLast) {
      const len = Math.max(0.001, Math.hypot(cur.x - cursorX, cur.z - cursorZ))
      segs.push({
        kind: 'line',
        ax: cursorX,
        az: cursorZ,
        cx: (cursorX + cur.x) * 0.5,
        cz: (cursorZ + cur.z) * 0.5,
        bx: cur.x,
        bz: cur.z,
        startY: cursorY,
        endY: cur.y,
        length: len,
        nodeAtEnd: nodes[i - 1],
      })
      break
    }

    const nxt = pts[i + 1]
    const inDist = Math.hypot(cur.x - cursorX, cur.z - cursorZ)
    const outDist = Math.hypot(nxt.x - cur.x, nxt.z - cur.z)
    const cornerRadius = Math.min(0.32, inDist * 0.35, outDist * 0.35)

    if (cornerRadius < 0.06) {
      const len = Math.max(0.001, inDist)
      segs.push({
        kind: 'line',
        ax: cursorX,
        az: cursorZ,
        cx: (cursorX + cur.x) * 0.5,
        cz: (cursorZ + cur.z) * 0.5,
        bx: cur.x,
        bz: cur.z,
        startY: cursorY,
        endY: cur.y,
        length: len,
        nodeAtEnd: nodes[i - 1],
      })
      cursorX = cur.x
      cursorY = cur.y
      cursorZ = cur.z
      continue
    }

    const uxIn = (cur.x - cursorX) / inDist
    const uzIn = (cur.z - cursorZ) / inDist
    const uxOut = (nxt.x - cur.x) / outDist
    const uzOut = (nxt.z - cur.z) / outDist

    const entryX = cur.x - uxIn * cornerRadius
    const entryZ = cur.z - uzIn * cornerRadius
    const exitX = cur.x + uxOut * cornerRadius
    const exitZ = cur.z + uzOut * cornerRadius

    const straightLen = Math.max(0.001, Math.hypot(entryX - cursorX, entryZ - cursorZ))
    if (straightLen > 0.02) {
      segs.push({
        kind: 'line',
        ax: cursorX,
        az: cursorZ,
        cx: (cursorX + entryX) * 0.5,
        cz: (cursorZ + entryZ) * 0.5,
        bx: entryX,
        bz: entryZ,
        startY: cursorY,
        endY: cur.y,
        length: straightLen,
      })
    }

    const chord = Math.hypot(exitX - entryX, exitZ - entryZ)
    const arcLen = Math.max(0.05, chord * 1.08)
    segs.push({
      kind: 'corner',
      ax: entryX,
      az: entryZ,
      cx: cur.x,
      cz: cur.z,
      bx: exitX,
      bz: exitZ,
      startY: cur.y,
      endY: cur.y,
      length: arcLen,
      nodeAtEnd: nodes[i - 1],
    })

    cursorX = exitX
    cursorY = cur.y
    cursorZ = exitZ
  }

  return segs
}

/**
 * Deterministic finite-state locomotion and behavior machine for the virtual cat.
 * Guarantees continuous corner-rounded flat floor navigation, multi-route variation,
 * and 5-phase surface-clearing parabolic jumps up and down elevated furniture.
 */
export class PetStateMachine {
  private activity: PetActivityId
  private mode: PetLocomotionMode = 'settled'
  private clip: PetClipName
  private clipDurationSec: number | undefined
  private walkSpeedRatio = 1

  private x: number
  private y: number
  private z: number
  private yaw: number

  private currentNode: WaypointId
  private segFromNode: WaypointId
  private segToNode: WaypointId
  private activeWalkWaypoint: WaypointId | null = null
  private pathQueue: WaypointId[] = []
  private lastRouteSignature: string | null = null

  // Flat walk spline runtime
  private walkSegments: CurveSegment[] = []
  private walkSegIdx = 0
  private walkSegDist = 0
  private walkBaseSpeed = BASE_WALK_SPEED_MPS
  private walkCuriosityPauseRem = 0
  private walkUsedPause = false

  // 5-phase jump runtime
  private jumpPhase: JumpPhase | null = null
  private jumpPhaseElapsed = 0
  private jumpPhaseDur = 0
  private jumpDurations: Record<JumpPhase, number> = {
    prepare: 0.42,
    takeoff: 0.22,
    airborne: 0.48,
    landing: 0.24,
    recover: 0.24,
  }
  private segStartX = 0
  private segStartY = 0
  private segStartZ = 0
  private segEndX = 0
  private segEndY = 0
  private segEndZ = 0
  private segHopHeight = 0

  private nextPlayBeatAtMs = 0
  private playBeatUntilMs = 0
  private onStateChanged?: (activity: PetActivityId, mode: PetLocomotionMode) => void
  private readonly randomFn: () => number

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
    onStateChanged?: (activity: PetActivityId, mode: PetLocomotionMode) => void,
    randomFn: () => number = Math.random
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
    this.randomFn = randomFn
  }

  requestActivity(nextActivity: PetActivityId, nowMs = Date.now(), urgent = false): void {
    const destSpec = PET_ACTIVITIES[nextActivity]
    const destNode = destSpec.waypointId

    if (
      this.activity === nextActivity &&
      (this.mode === 'settled' || this.lastQueuedNode() === destNode)
    ) {
      return
    }

    this.activity = nextActivity
    this.playBeatUntilMs = 0

    if (this.mode === 'settled') {
      if (this.currentNode === destNode) {
        this.clip = destSpec.idleClip
        this.clipDurationSec = undefined
        this.onStateChanged?.(this.activity, this.mode)
        return
      }
      const route = findVariedWaypointPath(this.currentNode, destNode, {
        lastRouteSignature: this.lastRouteSignature,
        randomFn: this.randomFn,
      })
      if (route.length === 0) {
        this.settleAtDestination(nowMs)
        return
      }
      this.lastRouteSignature = route.join('>')
      this.pathQueue = route
      this.walkUsedPause = urgent
      this.startNextSegment(this.currentNode)
      this.onStateChanged?.(this.activity, this.mode)
      return
    }

    // Mid-movement safety: if currently airborne/landing, complete jump onto solid landing first!
    if (this.mode === 'hopping') {
      const restRoute = findVariedWaypointPath(this.segToNode, destNode, {
        lastRouteSignature: this.lastRouteSignature,
        randomFn: this.randomFn,
      })
      this.lastRouteSignature = restRoute.join('>')
      this.pathQueue = restRoute
      this.walkUsedPause = urgent
      this.onStateChanged?.(this.activity, this.mode)
      return
    }

    // Mid-walk re-routing: finish reaching the immediate next floor waypoint cleanly,
    // then transition onto the newly computed corridor path (never cuts across furniture).
    const immediateTarget = this.activeWalkWaypoint ?? this.segToNode
    const restRoute = findVariedWaypointPath(immediateTarget, destNode, {
      lastRouteSignature: this.lastRouteSignature,
      randomFn: this.randomFn,
    })
    this.lastRouteSignature = restRoute.join('>')
    this.pathQueue = restRoute

    const flatRun: WaypointId[] = [immediateTarget]
    while (
      this.pathQueue.length > 0 &&
      getSegmentHopHeight(flatRun[flatRun.length - 1], this.pathQueue[0]) === 0
    ) {
      flatRun.push(this.pathQueue.shift()!)
    }
    this.walkSegments = buildFlatSplineChain({ x: this.x, y: this.y, z: this.z }, flatRun)
    this.walkSegIdx = 0
    this.walkSegDist = 0
    this.activeWalkWaypoint = flatRun[0]
    this.segToNode = flatRun[flatRun.length - 1]
    this.segEndX = PET_WAYPOINTS[this.segToNode].x
    this.segEndY = PET_WAYPOINTS[this.segToNode].y
    this.segEndZ = PET_WAYPOINTS[this.segToNode].z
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

      let lookOffset = 0
      if (cameraPos) {
        const desiredWorldYaw = Math.atan2(-(cameraPos.z - this.z), cameraPos.x - this.x)
        const delta = shortestAngleDelta(this.yaw, desiredWorldYaw)
        lookOffset = Math.max(-MAX_GLANCE_YAW_RAD, Math.min(MAX_GLANCE_YAW_RAD, delta))
      }

      if (this.mode === 'settled' && PET_ACTIVITIES[this.activity].allowPlayBeat) {
        this.playBeatUntilMs = nowMs + PLAY_BEAT_DURATION_MS
        this.clip = 'Take 001'
        this.clipDurationSec = undefined
      }

      this.reaction = {
        active: true,
        kind: 'pet_awake',
        untilMs: nowMs + 2600,
        lookYawOffsetRad: lookOffset,
        message: 'Lumi perks up happily',
      }
      return this.reaction
    }

    // Call to bowls only honored when not night-sleeping
    if (this.activity !== 'sleep') {
      const bowlActivity: PetActivityId = this.activity === 'eat' ? 'drink' : 'eat'
      this.requestActivity(bowlActivity, nowMs, true)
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
      this.stepSettled(dt, nowMs)
      return
    }

    if (this.mode === 'hopping') {
      this.stepJumpPhase(dt, nowMs)
      return
    }

    this.stepWalkingSpline(dt, nowMs)
  }

  private stepSettled(dt: number, nowMs: number): void {
    const spec = PET_ACTIVITIES[this.activity]
    this.yaw = approachAngle(this.yaw, spec.yaw, TURN_SPEED_RAD * 0.45 * dt)
    this.jumpPhase = null
    this.clipDurationSec = undefined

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
  }

  private stepWalkingSpline(dt: number, nowMs: number): void {
    if (this.walkCuriosityPauseRem > 0) {
      this.walkCuriosityPauseRem = Math.max(0, this.walkCuriosityPauseRem - dt)
      this.clip = 'IdleStand'
      this.walkSpeedRatio = 1
      return
    }

    const seg = this.walkSegments[this.walkSegIdx]
    if (!seg) {
      this.finishCurrentSegment(nowMs)
      return
    }

    // Subtle organic speed modulation: gentle ease near start & end/furniture
    const totalLen = this.walkSegments.reduce((s, item) => s + item.length, 0)
    const walkedBefore = this.walkSegments
      .slice(0, this.walkSegIdx)
      .reduce((s, item) => s + item.length, 0)
    const progressDist = walkedBefore + this.walkSegDist
    const frac = totalLen > 0.01 ? progressDist / totalLen : 1

    let speedScale = 1.0
    if (frac < 0.12) {
      speedScale = 0.72 + (frac / 0.12) * 0.28
    } else if (frac > 0.84) {
      speedScale = 0.68 + ((1 - frac) / 0.16) * 0.32
    } else if (seg.kind === 'corner') {
      speedScale = 0.88
    }

    this.walkSpeedRatio = (this.walkBaseSpeed / BASE_WALK_SPEED_MPS) * speedScale
    this.clip = 'Walk'
    this.clipDurationSec = undefined

    const advance = this.walkBaseSpeed * speedScale * dt
    this.walkSegDist += advance

    while (this.walkSegIdx < this.walkSegments.length && this.walkSegDist >= this.walkSegments[this.walkSegIdx].length) {
      const doneSeg = this.walkSegments[this.walkSegIdx]
      this.walkSegDist -= doneSeg.length
      if (doneSeg.nodeAtEnd) {
        this.currentNode = doneSeg.nodeAtEnd
      }
      this.walkSegIdx++
      const upcoming = this.walkSegments.slice(this.walkSegIdx).find((s) => s.nodeAtEnd)
      if (upcoming?.nodeAtEnd) this.activeWalkWaypoint = upcoming.nodeAtEnd

      // Brief organic curiosity pause max once on longer walks when passing tree/observe/hubCenter
      if (
        !this.walkUsedPause &&
        this.walkSegIdx < this.walkSegments.length - 1 &&
        doneSeg.nodeAtEnd &&
        (doneSeg.nodeAtEnd === 'hubCenter' || doneSeg.nodeAtEnd === 'observeSpot' || doneSeg.nodeAtEnd === 'treeSpot') &&
        this.randomFn() < 0.3
      ) {
        this.walkUsedPause = true
        this.walkCuriosityPauseRem = 0.5 + this.randomFn() * 0.45
        this.x = doneSeg.bx
        this.z = doneSeg.bz
        this.y = doneSeg.endY
        this.walkSegDist = 0
        return
      }
    }

    if (this.walkSegIdx >= this.walkSegments.length) {
      const last = this.walkSegments[this.walkSegments.length - 1]
      this.x = last.bx
      this.z = last.bz
      this.y = last.endY
      this.finishCurrentSegment(nowMs)
      return
    }

    const active = this.walkSegments[this.walkSegIdx]
    const t = Math.min(1, Math.max(0, this.walkSegDist / Math.max(0.001, active.length)))
    let tx: number
    let tz: number

    if (active.kind === 'corner') {
      const u = 1 - t
      this.x = u * u * active.ax + 2 * u * t * active.cx + t * t * active.bx
      this.z = u * u * active.az + 2 * u * t * active.cz + t * t * active.bz
      tx = 2 * u * (active.cx - active.ax) + 2 * t * (active.bx - active.cx)
      tz = 2 * u * (active.cz - active.az) + 2 * t * (active.bz - active.cz)
    } else {
      this.x = active.ax + (active.bx - active.ax) * t
      this.z = active.az + (active.bz - active.az) * t
      tx = active.bx - active.ax
      tz = active.bz - active.az
    }
    this.y = active.startY + (active.endY - active.startY) * t

    if (tx * tx + tz * tz > 1e-6) {
      const moveYaw = Math.atan2(-tz, tx)
      this.yaw = approachAngle(this.yaw, moveYaw, TURN_SPEED_RAD * dt)
    }
  }

  private stepJumpPhase(dt: number, nowMs: number): void {
    const dx = this.segEndX - this.segStartX
    const dz = this.segEndZ - this.segStartZ
    if (dx * dx + dz * dz > 1e-6) {
      this.yaw = approachAngle(this.yaw, Math.atan2(-dz, dx), TURN_SPEED_RAD * 1.4 * dt)
    }

    this.jumpPhaseElapsed += dt
    while (this.jumpPhase && this.jumpPhaseElapsed >= this.jumpPhaseDur) {
      const overflow = this.jumpPhaseElapsed - this.jumpPhaseDur
      if (this.jumpPhase === 'prepare') {
        this.enterJumpPhase('takeoff', overflow)
      } else if (this.jumpPhase === 'takeoff') {
        this.enterJumpPhase('airborne', overflow)
      } else if (this.jumpPhase === 'airborne') {
        this.enterJumpPhase('landing', overflow)
      } else if (this.jumpPhase === 'landing') {
        this.enterJumpPhase('recover', overflow)
      } else {
        this.x = this.segEndX
        this.y = this.segEndY
        this.z = this.segEndZ
        this.finishCurrentSegment(nowMs)
        return
      }
    }

    const u = Math.min(1, Math.max(0, this.jumpPhaseElapsed / Math.max(0.001, this.jumpPhaseDur)))
    this.evaluateJumpTrajectory(u)
  }

  private enterJumpPhase(phase: JumpPhase, initialElapsed = 0): void {
    this.jumpPhase = phase
    this.jumpPhaseElapsed = initialElapsed
    this.jumpPhaseDur = this.jumpDurations[phase]
    this.clipDurationSec = this.jumpPhaseDur

    if (phase === 'prepare') this.clip = 'JumpPrepare'
    else if (phase === 'takeoff') this.clip = 'JumpTakeoff'
    else if (phase === 'airborne') this.clip = 'JumpAirborne'
    else if (phase === 'landing') this.clip = 'JumpLanding'
    else this.clip = 'JumpRecover'
  }

  private evaluateJumpTrajectory(u: number): void {
    const dx = this.segEndX - this.segStartX
    const dz = this.segEndZ - this.segStartZ
    const dy = this.segEndY - this.segStartY
    const goingUp = dy >= 0
    const phase = this.jumpPhase

    if (phase === 'prepare') {
      this.x = this.segStartX
      this.y = this.segStartY
      this.z = this.segStartZ
      return
    }

    if (phase === 'takeoff') {
      const s = u * u * 0.1
      this.x = this.segStartX + dx * s
      this.z = this.segStartZ + dz * s
      this.y = this.segStartY + this.segHopHeight * 0.14 * u * u
      return
    }

    if (phase === 'airborne') {
      // Smooth continuous horizontal travel from 0.10 to 0.94 with early front-edge drive when jumping UP
      const hFrac = goingUp
        ? 0.1 + 0.84 * (1 - Math.pow(1 - u, 1.35))
        : 0.1 + 0.84 * (0.25 * u + 0.75 * u * (2 - u) * 0.8 + 0.2 * u * u)
      this.x = this.segStartX + dx * Math.min(0.94, Math.max(0.1, hFrac))
      this.z = this.segStartZ + dz * Math.min(0.94, Math.max(0.1, hFrac))

      const startLiftY = this.segStartY + this.segHopHeight * 0.14
      const endDropY = this.segEndY + 0.025
      if (goingUp) {
        // Rise high early to clear desk/sofa/bed rim effortlessly cleanly before descending onto top surface
        const c1 = this.segEndY + this.segHopHeight * 0.92
        const c2 = this.segEndY + this.segHopHeight * 1.18
        this.y = cubicBezier(startLiftY, c1, c2, endDropY, u)
      } else {
        // Spring UP & outward past elevated edge before smooth landing descent
        const clearApex = this.segStartY + Math.max(0.1, this.segHopHeight * 0.45)
        const c1 = clearApex + 0.06
        const c2 = this.segStartY * 0.42 + this.segEndY * 0.58 + this.segHopHeight * 0.25
        this.y = cubicBezier(startLiftY, c1, c2, endDropY, u)
      }
      return
    }

    if (phase === 'landing') {
      const hFrac = 0.94 + 0.06 * (1 - Math.pow(1 - u, 2))
      this.x = this.segStartX + dx * hFrac
      this.z = this.segStartZ + dz * hFrac
      this.y = this.segEndY + 0.025 * (1 - u)
      return
    }

    // recover
    this.x = this.segEndX
    this.y = this.segEndY
    this.z = this.segEndZ
  }

  getSnapshot(): PetRuntimeSnapshot {
    return {
      activity: this.activity,
      mode: this.mode,
      jumpPhase: this.jumpPhase,
      clip: this.clip,
      clipDurationSec: this.clipDurationSec,
      walkSpeedRatio: this.walkSpeedRatio,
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

    const hop = getSegmentHopHeight(fromNode, nextNode)
    if (hop > 0) {
      const targetWp = PET_WAYPOINTS[nextNode]
      this.mode = 'hopping'
      this.segFromNode = fromNode
      this.segToNode = nextNode
      this.segStartX = this.x
      this.segStartY = this.y
      this.segStartZ = this.z
      this.segEndX = targetWp.x
      this.segEndY = targetWp.y
      this.segEndZ = targetWp.z
      this.segHopHeight = hop

      const dist = Math.hypot(this.segEndX - this.segStartX, this.segEndZ - this.segStartZ)
      const dyAbs = Math.abs(this.segEndY - this.segStartY)
      const jitter = 0.94 + this.randomFn() * 0.12
      const upExtra = this.segEndY > this.segStartY ? dyAbs * 0.12 : dyAbs * 0.06
      this.jumpDurations = {
        prepare: (0.34 + Math.min(0.14, dyAbs * 0.14)) * jitter,
        takeoff: 0.21 * jitter,
        airborne: (0.34 + Math.hypot(dist, dyAbs) * 0.18 + upExtra) * jitter,
        landing: 0.24 * jitter,
        recover: 0.24 * jitter,
      }
      this.enterJumpPhase('prepare', 0)
      return
    }

    // Batch consecutive flat-floor waypoints into one continuous corner-smoothed spline!
    const flatRun: WaypointId[] = [nextNode]
    while (
      this.pathQueue.length > 0 &&
      getSegmentHopHeight(flatRun[flatRun.length - 1], this.pathQueue[0]) === 0
    ) {
      flatRun.push(this.pathQueue.shift()!)
    }

    this.mode = 'walking'
    this.jumpPhase = null
    this.segFromNode = fromNode
    this.segToNode = flatRun[flatRun.length - 1]
    this.activeWalkWaypoint = flatRun[0]
    this.segEndX = PET_WAYPOINTS[this.segToNode].x
    this.segEndY = PET_WAYPOINTS[this.segToNode].y
    this.segEndZ = PET_WAYPOINTS[this.segToNode].z
    this.walkSegments = buildFlatSplineChain({ x: this.x, y: this.y, z: this.z }, flatRun)
    this.walkSegIdx = 0
    this.walkSegDist = 0
    this.walkBaseSpeed = BASE_WALK_SPEED_MPS * (0.93 + this.randomFn() * 0.14)
    this.walkCuriosityPauseRem = 0
    this.clip = 'Walk'
    this.clipDurationSec = undefined
  }

  private finishCurrentSegment(nowMs: number): void {
    const wp = PET_WAYPOINTS[this.segToNode]
    this.x = wp.x
    this.y = wp.y
    this.z = wp.z
    this.currentNode = this.segToNode
    this.activeWalkWaypoint = null
    this.jumpPhase = null
    this.walkSegments = []

    if (this.pathQueue.length > 0) {
      this.startNextSegment(this.currentNode)
      return
    }
    this.settleAtDestination(nowMs)
  }

  private settleAtDestination(nowMs: number): void {
    const spec = PET_ACTIVITIES[this.activity]
    const wp = PET_WAYPOINTS[spec.waypointId]
    this.x = wp.x
    this.y = wp.y
    this.z = wp.z
    this.currentNode = spec.waypointId
    this.mode = 'settled'
    this.jumpPhase = null
    this.segHopHeight = 0
    this.clip = spec.idleClip
    this.clipDurationSec = undefined
    this.nextPlayBeatAtMs = nowMs + PLAY_BEAT_COOLDOWN_MS
    this.playBeatUntilMs = 0
    this.onStateChanged?.(this.activity, this.mode)
  }
}
