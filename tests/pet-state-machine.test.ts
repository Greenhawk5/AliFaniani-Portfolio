import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import {
  CAT_BED_CUSHION_SURFACE_Y,
  CAT_SCALE,
  findVariedWaypointPath,
  findWaypointPath,
  FLOOR_OBSTACLE_BOXES,
  PET_ACTIVITIES,
  PET_WAYPOINTS,
  type WaypointId,
} from '../src/systems/pet/petLocations'
import {
  applyWorldUpHeadGlance,
  PetAnimationController,
} from '../src/systems/pet/PetAnimationController'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import {
  approachAngle,
  PetStateMachine,
  shortestAngleDelta,
  type JumpPhase,
} from '../src/systems/pet/PetStateMachine'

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

describe('PetStateMachine, Spatial Anchors, Jumps & Cat Rig Integrity', () => {
  it('spawns grounded at the initial station with calibrated station anchors', () => {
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
    expect(d.x).toBeCloseTo(0.44, 3)

    // Food station aligns facing North bowl center; Water station uses dedicated Drink clip
    expect(PET_WAYPOINTS.foodStation.z).toBeCloseTo(1.731, 3)
    expect(PET_ACTIVITIES.drink.idleClip).toBe('Drink')
    expect(PET_WAYPOINTS.sofaSpot.z).toBeCloseTo(1.965, 3)
    expect(PET_WAYPOINTS.sofaSpot.x).toBeCloseTo(2.91, 3)
  })

  it('connects every station cleanly and keeps floor splines clear of furniture obstacles', () => {
    const allIds = Object.keys(PET_WAYPOINTS) as WaypointId[]
    for (const start of allIds) {
      for (const goal of allIds) {
        if (start === goal) continue
        const path = findWaypointPath(start, goal)
        expect(path.length).toBeGreaterThan(0)
        expect(path[path.length - 1]).toBe(goal)

        let prev = PET_WAYPOINTS[start]
        for (const nextId of path) {
          const next = PET_WAYPOINTS[nextId]
          if (!prev.elevated && !next.elevated) {
            expect(segmentIntersectsRectXZ(prev.x, prev.z, next.x, next.z, 0.56, 1.31, 1.44, 2.19)).toBe(false)
            expect(segmentIntersectsRectXZ(prev.x, prev.z, next.x, next.z, 0.85, -2.79, 1.55, -2.05)).toBe(false)
            expect(segmentIntersectsRectXZ(prev.x, prev.z, next.x, next.z, -0.5, -4.175, 2.9, -3.025)).toBe(false)
            for (const box of FLOOR_OBSTACLE_BOXES) {
              expect(
                segmentIntersectsRectXZ(prev.x, prev.z, next.x, next.z, box.minX, box.minZ, box.maxX, box.maxZ)
              ).toBe(false)
            }
          }
          prev = next
        }
      }
    }
  })

  it('produces varied non-repeating alternate corridor routes between distant areas', () => {
    const first = findVariedWaypointPath('bedMount', 'sofaSpot', {
      randomFn: () => 0.1,
    })
    const second = findVariedWaypointPath('bedMount', 'sofaSpot', {
      lastRouteSignature: first.join('>'),
      randomFn: () => 0.9,
    })
    expect(first.length).toBeGreaterThan(2)
    expect(second.length).toBeGreaterThan(2)
    expect(second.join('>')).not.toBe(first.join('>'))
  })

  it('walks continuously without teleporting and executes full 5-phase jump UP and DOWN trajectories', () => {
    const sm = new PetStateMachine('rug', 0, undefined, () => 0.5)
    sm.requestActivity('desk', 0, true)

    let maxStepDist = 0
    let maxHoverY = 0
    const seenUpPhases = new Set<JumpPhase>()
    let prevPos = { ...sm.getSnapshot() }

    for (let ms = 16; ms <= 30_000; ms += 16) {
      sm.step(0.016, ms)
      const cur = sm.getSnapshot()
      const stepDist = Math.hypot(cur.x - prevPos.x, cur.z - prevPos.z)
      if (stepDist > maxStepDist) maxStepDist = stepDist
      if (cur.mode === 'hopping') {
        if (cur.jumpPhase) seenUpPhases.add(cur.jumpPhase)
        if (cur.y > maxHoverY) maxHoverY = cur.y
      }
      prevPos = { ...cur }
      if (cur.mode === 'settled') break
    }

    const deskSnap = sm.getSnapshot()
    expect(deskSnap.mode).toBe('settled')
    expect(deskSnap.activity).toBe('desk')
    expect(deskSnap.x).toBeCloseTo(PET_WAYPOINTS.deskSpot.x, 3)
    expect(deskSnap.y).toBeCloseTo(PET_WAYPOINTS.deskSpot.y, 3)
    expect(deskSnap.z).toBeCloseTo(PET_WAYPOINTS.deskSpot.z, 3)
    expect(maxStepDist).toBeLessThan(0.05)
    expect(maxHoverY).toBeGreaterThan(1.1)
    expect(Array.from(seenUpPhases)).toEqual(['prepare', 'takeoff', 'airborne', 'landing', 'recover'])

    // Jump DOWN cleanly from desk (1.00m) -> food station (0.00m) without cutting below surface early
    sm.requestActivity('eat', 35_000, true)
    const seenDownPhases = new Set<JumpPhase>()
    let jumpDownApexY = 0
    for (let ms = 35_016; ms <= 65_000; ms += 16) {
      sm.step(0.016, ms)
      const cur = sm.getSnapshot()
      if (cur.mode === 'hopping' && cur.jumpPhase) {
        seenDownPhases.add(cur.jumpPhase)
        if (cur.y > jumpDownApexY) jumpDownApexY = cur.y
      }
      if (cur.mode === 'settled') break
    }
    const eatSnap = sm.getSnapshot()
    expect(eatSnap.activity).toBe('eat')
    expect(eatSnap.clip).toBe('EatDrink')
    expect(eatSnap.y).toBeCloseTo(0, 4)
    expect(jumpDownApexY).toBeGreaterThan(1.02)
    expect(Array.from(seenDownPhases)).toEqual(['prepare', 'takeoff', 'airborne', 'landing', 'recover'])
  })

  it('completes an active jump cleanly onto landing before redirecting to bedtime', () => {
    const sm = new PetStateMachine('sofa', 0, undefined, () => 0.5)
    // Initiate hop DOWN from sofaSpot -> sofaApproach -> sleep
    sm.requestActivity('sleep', 0, true)
    // Advance into airborne descent
    for (let ms = 16; ms <= 650; ms += 16) {
      sm.step(0.016, ms)
    }
    expect(sm.getSnapshot().mode).toBe('hopping')

    // Interrupt mid-jump
    sm.requestActivity('eat', 700, true)
    expect(sm.getSnapshot().mode).toBe('hopping') // Must finish jump safely!

    for (let ms = 716; ms <= 30_000; ms += 16) {
      sm.step(0.016, ms)
      if (sm.getSnapshot().mode === 'settled') break
    }
    expect(sm.getSnapshot().activity).toBe('eat')
    expect(sm.getSnapshot().mode).toBe('settled')
  })

  it('preserves EatDrink/Drink clips on click and prevents World-UP skull barrel-roll', () => {
    const eatingCat = new PetStateMachine('eat', 1000)
    eatingCat.triggerInteraction('pet_cat', { x: 0, z: 0 }, 1000)
    expect(eatingCat.getSnapshot().clip).toBe('EatDrink') // Never hijacked into Take 001 while eating!

    const drinkingCat = new PetStateMachine('drink', 1000)
    drinkingCat.triggerInteraction('pet_cat', { x: 0, z: 0 }, 1000)
    expect(drinkingCat.getSnapshot().clip).toBe('Drink')

    // Rotate parent neck forward 75 deg like EatDrink/Take001 and verify applyWorldUpHeadGlance turns strictly in World XZ!
    const root = new THREE.Group()
    const neck = new THREE.Group()
    const head = new THREE.Group()
    neck.rotation.z = -Math.PI * 0.42 // pitched steeply down toward bowl
    head.rotation.z = 0.2
    neck.add(head)
    root.add(neck)
    root.updateMatrixWorld(true)

    const beforeUp = new THREE.Vector3(0, 1, 0).applyQuaternion(head.getWorldQuaternion(new THREE.Quaternion()))
    applyWorldUpHeadGlance(head, 0.35, new THREE.Quaternion(), new THREE.Vector3(), new THREE.Quaternion())
    head.updateMatrixWorld(true)
    const afterUp = new THREE.Vector3(0, 1, 0).applyQuaternion(head.getWorldQuaternion(new THREE.Quaternion()))

    // World UP dot product stays preserved (~0 tilt) instead of rolling skull sideways!
    expect(afterUp.y).toBeCloseTo(beforeUp.y, 4)

    expect(shortestAngleDelta(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.2, 5)
    expect(approachAngle(Math.PI - 0.05, -Math.PI + 0.05, 0.2)).toBeCloseTo(-Math.PI + 0.05, 5)
  })

  it('ships valid Meshopt public/models/pet/cat.glb containing all 12 upright-root clips', async () => {
    await MeshoptDecoder.ready
    const io = new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
    const glbPath = path.resolve(__dirname, '..', 'public/models/pet/cat.glb')
    expect(fs.existsSync(glbPath)).toBe(true)

    const doc = await io.read(glbPath)
    const anims = doc.getRoot().listAnimations()
    const names = new Set(anims.map((a) => a.getName()))
    const expectedClips = [
      'Sleep',
      'IdleSit',
      'IdleStand',
      'Walk',
      'EatDrink',
      'Drink',
      'Take 001',
      'JumpPrepare',
      'JumpTakeoff',
      'JumpAirborne',
      'JumpLanding',
      'JumpRecover',
    ]
    for (const clipName of expectedClips) {
      expect(names.has(clipName)).toBe(true)
    }

    // Verify j_root_01_11 rotation track exists and aligns (-90 deg X) on EVERY clip including Take 001!
    for (const anim of anims) {
      const rootRotChan = anim
        .listChannels()
        .find((c) => c.getTargetNode()?.getName() === 'j_root_01_11' && c.getTargetPath() === 'rotation')
      expect(rootRotChan).toBeDefined()
      const sampler = rootRotChan?.getSampler()
      const qArr = sampler?.getOutput()?.getArray()
      expect(qArr && qArr.length >= 4).toBe(true)
      if (qArr) {
        // Expect [-0.707, 0, 0, 0.707] up to sign equivalence
        const absX = Math.abs(qArr[0])
        const absW = Math.abs(qArr[3])
        expect(absX).toBeGreaterThan(0.68)
        expect(absW).toBeGreaterThan(0.68)
      }
    }
  })

  it('clears all LoopOnce jump weights cleanly when settling into IdleSit at low/stuttering FPS', async () => {
    await MeshoptDecoder.ready
    const origSelf = (globalThis as { self?: unknown }).self
    const origBitmap = (globalThis as { createImageBitmap?: unknown }).createImageBitmap
    ;(globalThis as { self?: unknown }).self = globalThis
    ;(globalThis as { createImageBitmap?: unknown }).createImageBitmap = async () => ({
      width: 1,
      height: 1,
      close() {},
    })

    try {
      const glbPath = path.resolve(__dirname, '..', 'public/models/pet/cat.glb')
      const rawBuf = fs.readFileSync(glbPath)
      const ab = rawBuf.buffer.slice(rawBuf.byteOffset, rawBuf.byteOffset + rawBuf.byteLength)
      const loader = new GLTFLoader()
      loader.setMeshoptDecoder(MeshoptDecoder)
      const gltf = await new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>(
        (resolve, reject) => loader.parse(ab, '', (g) => resolve(g), reject)
      )

      const ctrl = new PetAnimationController(gltf.scene, gltf.animations)
      const idleReaction = {
        active: false,
        kind: 'pet_awake' as const,
        untilMs: 0,
        lookYawOffsetRad: 0,
        message: '',
      }

      // Simulate variable/slow FPS rapid chained one-shot jump clips -> IdleSit
      const stages: Array<[Parameters<PetAnimationController['setClip']>[0], number, number | undefined, number[]]> = [
        ['Walk', 0.24, undefined, [0.1, 0.1]],
        ['JumpPrepare', 0.14, 0.42, [0.16, 0.16]],
        ['JumpTakeoff', 0.08, 0.2, [0.18]],
        ['JumpAirborne', 0.08, 0.65, [0.22, 0.22, 0.22]],
        ['JumpLanding', 0.08, 0.24, [0.05]], // interrupted faster than fade
        ['JumpRecover', 0.14, 0.24, [0.05]], // interrupted faster than fade
        ['IdleSit', 0.36, undefined, [0.15, 0.15, 0.15, 0.25, 0.25]],
      ]

      let elapsed = 0
      for (const [clip, fade, dur, deltas] of stages) {
        ctrl.setClip(clip, fade, dur, 1)
        for (const dt of deltas) {
          elapsed += dt
          ctrl.update(dt, idleReaction, elapsed)
        }
      }

      const actionsMap = (ctrl as unknown as { actions: Map<string, THREE.AnimationAction> }).actions
      expect(actionsMap.get('IdleSit')?.getEffectiveWeight()).toBeCloseTo(1, 3)
      for (const [name, action] of actionsMap.entries()) {
        if (name !== 'IdleSit') {
          expect(action.isRunning()).toBe(false)
        }
      }

      const head = gltf.scene.getObjectByName('j_head_08_19')
      const tail = gltf.scene.getObjectByName('j_tail_6_048_59')
      expect(head).toBeDefined()
      expect(tail).toBeDefined()
      gltf.scene.updateMatrixWorld(true)
      const hp = new THREE.Vector3()
      const tp = new THREE.Vector3()
      head!.getWorldPosition(hp)
      tail!.getWorldPosition(tp)
      // Upright seated posture: head stays well above tail tip resting on surface
      expect(hp.y * 0.0155).toBeGreaterThan(0.24)
      expect(tp.y * 0.0155).toBeLessThan(0.08)

      ctrl.dispose()
    } finally {
      if (origSelf === undefined) {
        delete (globalThis as { self?: unknown }).self
      } else {
        ;(globalThis as { self?: unknown }).self = origSelf
      }
      if (origBitmap === undefined) {
        delete (globalThis as { createImageBitmap?: unknown }).createImageBitmap
      } else {
        ;(globalThis as { createImageBitmap?: unknown }).createImageBitmap = origBitmap
      }
    }
  })

  it('verifies Phase 4-7 GLB geometry cleanup, IdleSit grounding, sofa clearance, and headset cable removal', async () => {
    await MeshoptDecoder.ready
    const origSelf = (globalThis as { self?: unknown }).self
    const origBitmap = (globalThis as { createImageBitmap?: unknown }).createImageBitmap
    ;(globalThis as { self?: unknown }).self = globalThis
    ;(globalThis as { createImageBitmap?: unknown }).createImageBitmap = async () => ({
      width: 1,
      height: 1,
      close() {},
    })

    const parseGlb = async (relPath: string) => {
      const fullPath = path.resolve(__dirname, '..', relPath)
      const rawBuf = fs.readFileSync(fullPath)
      const ab = rawBuf.buffer.slice(rawBuf.byteOffset, rawBuf.byteOffset + rawBuf.byteLength)
      const loader = new GLTFLoader()
      loader.setMeshoptDecoder(MeshoptDecoder)
      return new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>(
        (resolve, reject) => loader.parse(ab, '', (g) => resolve(g), reject)
      )
    }

    const sampleSkinnedVertices = (root: THREE.Object3D): THREE.Vector3[] => {
      root.updateMatrixWorld(true)
      const out: THREE.Vector3[] = []
      const v = new THREE.Vector3()
      root.traverse((obj) => {
        if (!(obj instanceof THREE.SkinnedMesh)) return
        const pos = obj.geometry.attributes.position
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i)
          obj.applyBoneTransform(i, v)
          v.applyMatrix4(obj.matrixWorld)
          out.push(v.clone())
        }
      })
      return out
    }

    try {
      // Phase 7: cat.glb cheek-fur tuft removal preserves body, eyes, whiskers & ear fur
      const catGltf = await parseGlb('public/models/pet/cat.glb')
      const meshVertCounts = new Map<string, number>()
      catGltf.scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          meshVertCounts.set(obj.name, (meshVertCounts.get(obj.name) ?? 0) + obj.geometry.attributes.position.count)
        }
      })
      expect(meshVertCounts.size).toBe(3)
      expect(meshVertCounts.get('Object_12') ?? 0).toBeGreaterThan(3500)
      expect(meshVertCounts.get('Object_14') ?? 0).toBeGreaterThan(300)
      expect(meshVertCounts.get('Object_16') ?? 999).toBeLessThanOrEqual(280)

      // Phase 5: IdleSit grounding at origin (front paws, rear/hips & tail aligned to Y=0)
      const mixer = new THREE.AnimationMixer(catGltf.scene)
      const clips = new Map(catGltf.animations.map((c) => [c.name, c]))
      catGltf.scene.scale.setScalar(CAT_SCALE)
      catGltf.scene.position.set(0, 0, 0)
      catGltf.scene.rotation.set(0, 0, 0)

      const idleSitAction = mixer.clipAction(clips.get('IdleSit')!)
      idleSitAction.play()
      for (const sampleT of [0, 0.5]) {
        mixer.setTime(sampleT)
        const verts = sampleSkinnedVertices(catGltf.scene)
        let minY = Infinity
        let frontMinY = Infinity
        let rearMinY = Infinity
        let tailMinY = Infinity
        for (const p of verts) {
          if (p.y < minY) minY = p.y
          if (p.x >= -0.05 && p.y < frontMinY) frontMinY = p.y
          if (p.x < -0.05 && p.x > -0.2 && p.y < rearMinY) rearMinY = p.y
          if (p.x <= -0.2 && p.y < tailMinY) tailMinY = p.y
        }
        expect(minY).toBeGreaterThanOrEqual(-0.002)
        expect(minY).toBeLessThanOrEqual(0.003)
        expect(frontMinY).toBeLessThanOrEqual(0.004)
        expect(rearMinY).toBeLessThanOrEqual(0.004)
        expect(tailMinY).toBeGreaterThanOrEqual(-0.002)
        expect(tailMinY).toBeLessThanOrEqual(0.005)
      }

      // Phase 6: sofaSpot keeps full skinned body + tail on bare South Cushion, clear of backrest & pillow
      const sofa = PET_WAYPOINTS.sofaSpot
      catGltf.scene.position.set(sofa.x, sofa.y, sofa.z)
      catGltf.scene.rotation.set(0, sofa.yaw ?? 0, 0)
      for (const clipName of ['IdleSit', 'Take 001'] as const) {
        idleSitAction.stop()
        const act = mixer.clipAction(clips.get(clipName)!)
        act.reset().play()
        mixer.setTime(0.4)
        const sofaVerts = sampleSkinnedVertices(catGltf.scene)
        for (const p of sofaVerts) {
          // Must stay forward of backrest (X = 3.40) and within South Cushion XZ bounds [2.72..3.50, 1.78..2.68]
          expect(p.x).toBeLessThan(3.4)
          expect(p.x).toBeGreaterThanOrEqual(2.7)
          expect(p.z).toBeGreaterThanOrEqual(1.76)
          expect(p.z).toBeLessThanOrEqual(2.68)
          // Must avoid throw pillow AABB [3.246..3.494, 2.077..2.523]
          const hitsPillow = p.x >= 3.246 && p.x <= 3.494 && p.z >= 2.077 && p.z <= 2.523
          expect(hitsPillow).toBe(false)
        }
        act.stop()
      }

      // Phase 4: EatDrink and Drink reach cleanly into food tray & water basin along -X
      for (const [wp, clipName] of [
        [PET_WAYPOINTS.foodStation, 'EatDrink'],
        [PET_WAYPOINTS.waterStation, 'Drink'],
      ] as const) {
        catGltf.scene.position.set(wp.x, wp.y, wp.z)
        catGltf.scene.rotation.set(0, wp.yaw ?? 0, 0)
        const act = mixer.clipAction(clips.get(clipName)!)
        act.reset().play()
        mixer.setTime(0.5)
        const eatVerts = sampleSkinnedVertices(catGltf.scene)
        let minX = Infinity
        let minY = Infinity
        for (const p of eatVerts) {
          if (p.x < minX) minX = p.x
          if (p.y < minY) minY = p.y
        }
        expect(minX).toBeLessThan(-3.94)
        expect(minY).toBeGreaterThanOrEqual(-0.005)
        act.stop()
      }

      // Phase 3 (V4): Curled Sleep animation stays compact, grounded across entire breathing loop, and seamless
      const sleepClip = clips.get('Sleep')
      expect(sleepClip).toBeDefined()
      expect(sleepClip!.duration).toBeCloseTo(4, 2)
      catGltf.scene.position.set(0, 0, 0)
      catGltf.scene.rotation.set(0, 0, 0)
      catGltf.scene.scale.setScalar(CAT_SCALE)

      const sleepAction = mixer.clipAction(sleepClip!)
      sleepAction.reset().play()
      for (const t of [0, 1, 2, 3, sleepClip!.duration]) {
        mixer.setTime(t)
        const sVerts = sampleSkinnedVertices(catGltf.scene)
        let sMinY = Infinity
        let sMaxY = -Infinity
        let sMinX = Infinity
        let sMaxX = -Infinity
        let sMinZ = Infinity
        let sMaxZ = -Infinity
        for (const p of sVerts) {
          if (p.y < sMinY) sMinY = p.y
          if (p.y > sMaxY) sMaxY = p.y
          if (p.x < sMinX) sMinX = p.x
          if (p.x > sMaxX) sMaxX = p.x
          if (p.z < sMinZ) sMinZ = p.z
          if (p.z > sMaxZ) sMaxZ = p.z
        }
        expect(sMinY).toBeGreaterThanOrEqual(-0.002)
        expect(sMinY).toBeLessThanOrEqual(0.002)
        expect(sMaxY).toBeLessThan(0.17)
        expect(sMaxX - sMinX).toBeLessThan(0.34)
        expect(sMaxZ - sMinZ).toBeLessThan(0.3)
        expect(Math.abs((sMaxX + sMinX) * 0.5)).toBeLessThan(0.02)
        expect(Math.abs((sMaxZ + sMinZ) * 0.5)).toBeLessThan(0.02)
      }
      // Check chest breathing expansion at inhale peak (t=2s) and seamless loop boundary (t=0 vs t=4s)
      mixer.setTime(2)
      catGltf.scene.updateMatrixWorld(true)
      const chestBone = catGltf.scene.getObjectByName('j_chest_028_39')
      expect(chestBone).toBeDefined()
      expect(chestBone!.scale.y).toBeGreaterThan(1.015)

      mixer.setTime(0)
      const vStart = sampleSkinnedVertices(catGltf.scene)
      mixer.setTime(sleepClip!.duration)
      const vEnd = sampleSkinnedVertices(catGltf.scene)
      let maxLoopDelta = 0
      for (let i = 0; i < vStart.length; i++) {
        maxLoopDelta = Math.max(maxLoopDelta, vStart[i].distanceTo(vEnd[i]))
      }
      expect(maxLoopDelta).toBeLessThan(0.0005)
      sleepAction.stop()

      // Phase 1 (V4): workstation headset.glb & Desk config restored verbatim to pre-V3 baseline
      const deskSrc = fs.readFileSync(
        path.resolve(__dirname, '..', 'src/components/three/Desk.tsx'),
        'utf8'
      )
      expect(deskSrc).toContain('file="/models/workstation/headset.glb" position={[-0.16, 1.044, -3.23]} size={0.8} rotation={[0, 1.1, 0]}')
      const headsetGltf = await parseGlb('public/models/workstation/headset.glb')
      let headsetVerts = 0
      headsetGltf.scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) headsetVerts += obj.geometry.attributes.position.count
      })
      const headsetSpan = new THREE.Box3().setFromObject(headsetGltf.scene).getSize(new THREE.Vector3())
      expect(headsetVerts).toBe(46352)
      expect(Math.max(headsetSpan.x, headsetSpan.y, headsetSpan.z)).toBeCloseTo(1.2043, 3)
    } finally {
      if (origSelf === undefined) {
        delete (globalThis as { self?: unknown }).self
      } else {
        ;(globalThis as { self?: unknown }).self = origSelf
      }
      if (origBitmap === undefined) {
        delete (globalThis as { createImageBitmap?: unknown }).createImageBitmap
      } else {
        ;(globalThis as { createImageBitmap?: unknown }).createImageBitmap = origBitmap
      }
    }
  })
})
