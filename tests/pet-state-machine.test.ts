import { describe, expect, it } from 'vitest'
import {
  CAT_BED_CUSHION_SURFACE_Y,
  findWaypointPath,
  PET_ACTIVITIES,
  PET_WAYPOINTS,
  type WaypointId,
} from '../src/systems/pet/petLocations'
import { approachAngle, PetStateMachine, shortestAngleDelta } from '../src/systems/pet/PetStateMachine'

function segmentIntersectsRectXZ(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number
): boolean {
  const steps = 20
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const x = ax + (bx - ax) * t
    const z = az + (bz - az) * t
    if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) return true
  }
  return false
}

describe('PetStateMachine & Obstacle-Free Waypoint Pathfinding', () => {
  it('spawns grounded at the initial station with zero teleport offset', () => {
    const sleepCat = new PetStateMachine('sleep', 0)
    const s = sleepCat.getSnapshot()
    expect(s.activity).toBe('sleep')
    expect(s.mode).toBe('settled')
    expect(s.clip).toBe('Sleep')
    expect(s.y).toBeCloseTo(CAT_BED_CUSHION_SURFACE_Y, 4)

    const deskCat = new PetStateMachine('desk', 0)
    const d = deskCat.getSnapshot()
    expect(d.mode).toBe('settled')
    expect(d.y).toBeCloseTo(1.0, 4)
  })

  it('connects every station via walkable floor graph clearing furniture volumes', () => {
    const allIds = Object.keys(PET_WAYPOINTS) as WaypointId[]
    for (const start of allIds) {
      for (const goal of allIds) {
        if (start === goal) continue
        const path = findWaypointPath(start, goal)
        expect(path.length).toBeGreaterThan(0)
        expect(path[path.length - 1]).toBe(goal)

        // Check floor segments do not cut through Chair, Coffee Table, or Desk core
        let prev = PET_WAYPOINTS[start]
        for (const nextId of path) {
          const next = PET_WAYPOINTS[nextId]
          if (!prev.elevated && !next.elevated) {
            expect(
              segmentIntersectsRectXZ(prev.x, prev.z, next.x, next.z, 0.56, 1.31, 1.44, 2.19)
            ).toBe(false) // coffee table
            expect(
              segmentIntersectsRectXZ(prev.x, prev.z, next.x, next.z, 0.85, -2.79, 1.55, -2.05)
            ).toBe(false) // chair
            expect(
              segmentIntersectsRectXZ(prev.x, prev.z, next.x, next.z, -0.5, -4.175, 2.9, -3.025)
            ).toBe(false) // desk
          }
          prev = next
        }
      }
    }
  })

  it('walks smoothly along waypoints without teleporting and executes parabolic hops onto sofa/desk', () => {
    const sm = new PetStateMachine('rug', 0)
    sm.requestActivity('desk', 0)

    let maxStepDist = 0
    let maxHoverY = 0
    let prevPos = { ...sm.getSnapshot() }

    for (let ms = 16; ms <= 25_000; ms += 16) {
      sm.step(0.016, ms)
      const cur = sm.getSnapshot()
      const stepDist = Math.hypot(cur.x - prevPos.x, cur.z - prevPos.z)
      if (stepDist > maxStepDist) maxStepDist = stepDist
      if (cur.mode === 'hopping' && cur.y > maxHoverY) maxHoverY = cur.y
      prevPos = { ...cur }
      if (cur.mode === 'settled') break
    }

    const finalSnap = sm.getSnapshot()
    expect(finalSnap.mode).toBe('settled')
    expect(finalSnap.activity).toBe('desk')
    expect(finalSnap.x).toBeCloseTo(PET_WAYPOINTS.deskSpot.x, 3)
    expect(finalSnap.y).toBeCloseTo(PET_WAYPOINTS.deskSpot.y, 3)
    expect(finalSnap.z).toBeCloseTo(PET_WAYPOINTS.deskSpot.z, 3)
    // No per-frame teleport (> 5cm per 16ms frame)
    expect(maxStepDist).toBeLessThan(0.05)
    // Parabolic leap rises slightly above 1.0 desk target during mount hop
    expect(maxHoverY).toBeGreaterThan(1.0)
  })

  it('redirects mid-walk cleanly back to bed when 21:00 sleep starts', () => {
    const sm = new PetStateMachine('eat', 0)
    sm.requestActivity('sofa', 0)
    for (let ms = 16; ms <= 1800; ms += 16) {
      sm.step(0.016, ms)
    }
    const midSnap = sm.getSnapshot()
    expect(midSnap.mode).toBe('walking')

    // Interrupt mid-walk for bedtime
    sm.requestActivity('sleep', 2000)
    for (let ms = 2016; ms <= 30_000; ms += 16) {
      sm.step(0.016, ms)
      if (sm.getSnapshot().mode === 'settled') break
    }

    const slept = sm.getSnapshot()
    expect(slept.activity).toBe('sleep')
    expect(slept.mode).toBe('settled')
    expect(slept.clip).toBe('Sleep')
    expect(slept.x).toBeCloseTo(PET_WAYPOINTS.bedMount.x, 3)
    expect(slept.y).toBeCloseTo(CAT_BED_CUSHION_SURFACE_Y, 3)
    expect(slept.z).toBeCloseTo(PET_WAYPOINTS.bedMount.z, 3)
  })

  it('handles click reactions softly during sleep without waking cat, and looks toward camera when awake', () => {
    const asleep = new PetStateMachine('sleep', 1000)
    const sleepReaction = asleep.triggerInteraction('pet_cat', { x: 0, z: 0 }, 1000)
    expect(sleepReaction.kind).toBe('pet_sleep')
    asleep.step(0.016, 1500)
    expect(asleep.getSnapshot().clip).toBe('Sleep')
    expect(asleep.getSnapshot().mode).toBe('settled')

    const awake = new PetStateMachine('sofa', 1000)
    const awakeReaction = awake.triggerInteraction('pet_cat', { x: 0, z: 0 }, 1000)
    expect(awakeReaction.kind).toBe('pet_awake')
    expect(Math.abs(awakeReaction.lookYawOffsetRad)).toBeLessThanOrEqual(0.55)
    expect(awake.getSnapshot().clip).toBe('Take 001')

    // Call to bowls switches daytime activity gracefully
    const bowlReaction = awake.triggerInteraction('call_bowls', undefined, 2000)
    expect(bowlReaction.kind).toBe('call_bowls')
    expect(PET_ACTIVITIES[awake.getSnapshot().activity].waypointId).toMatch(/foodStation|waterStation/)
  })

  it('computes shortest signed angle wrap without 360-degree spins', () => {
    expect(shortestAngleDelta(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.2, 5)
    expect(approachAngle(Math.PI - 0.05, -Math.PI + 0.05, 0.2)).toBeCloseTo(-Math.PI + 0.05, 5)
  })
})

