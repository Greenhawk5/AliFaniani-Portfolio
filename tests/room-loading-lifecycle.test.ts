/**
 * Regression tests for the 3D Room loading lifecycle (v2.5.0 -> v2.5.2 regression):
 *  - Ensures local <Suspense fallback={null}> wraps SceneLoader in Room.tsx so
 *    R3F's <Canvas> <Block> suspense never escapes to router.tsx's outer Suspense.
 *  - Ensures Scene.tsx wraps <Experience /> + <HomeReadiness /> in an inner
 *    <Suspense fallback={null}>, pins Draco to self-hosted /draco/, and releases
 *    LoadingVeil on both cold network loads and cached re-entries.
 *  - Ensures WorkstationAsset never resets the singleton DRACOLoader to gstatic.com.
 *  - Ensures SocialBoard avoids StrictMode-unsafe useMemo material disposal.
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isSceneProgressComplete } from '../src/components/three/sceneReadiness'

const root = process.cwd()
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8')

describe('3D Room Loading Lifecycle & Regression Guards', () => {
  it('detects scene readiness on both fresh network loads and cached re-entries', () => {
    // Still actively loading items
    expect(isSceneProgressComplete(true, 0, 10)).toBe(false)
    expect(isSceneProgressComplete(true, 50, 10)).toBe(false)
    expect(isSceneProgressComplete(true, 100, 10)).toBe(false)

    // Cold network load completed
    expect(isSceneProgressComplete(false, 100, 10)).toBe(true)

    // Re-entering /room when all GLBs resolve synchronously from suspend-react cache
    expect(isSceneProgressComplete(false, 0, 0)).toBe(true)

    // Incomplete non-zero batch does not prematurely mark ready
    expect(isSceneProgressComplete(false, 60, 10)).toBe(false)
  })

  it('isolates SceneLoader inside a local Suspense boundary in Room.tsx and resets sceneReady on unmount/retry', () => {
    const roomSource = read('src/pages/Room.tsx')

    // Local Suspense boundary prevents R3F Canvas <Block> from escaping to router.tsx
    expect(roomSource).toMatch(/<Suspense\s+fallback=\{null\}>\s*<SceneLoader\s+key=\{retryCount\}\s*\/>\s*<\/Suspense>/)

    // Resets sceneReady on unmount and retry so re-entry always waits for the new Canvas
    expect(roomSource).toContain('useUiStore.getState().setSceneReady(false)')
  })

  it('isolates Experience and HomeReadiness inside an inner Canvas Suspense boundary and pins self-hosted Draco decoder', () => {
    const sceneSource = read('src/components/three/Scene.tsx')
    const assetSource = read('src/components/three/WorkstationAsset.tsx')

    expect(sceneSource).toContain("useGLTF.setDecoderPath('/draco/')")
    expect(sceneSource).toMatch(
      /<Suspense\s+fallback=\{null\}>\s*<Experience\s*\/>\s*<HomeReadiness\s*\/>\s*<\/Suspense>/
    )
    expect(assetSource).toContain('useGLTF(file, false)')
  })

  it('keeps SocialBoard StrictMode-safe by not disposing active useMemo materials in an unmount effect', () => {
    const socialBoardSource = read('src/components/three/SocialBoard.tsx')

    expect(socialBoardSource).not.toContain('chassisMaterial.dispose()')
    expect(socialBoardSource).not.toContain('bezelMaterial.dispose()')
    expect(socialBoardSource).not.toContain('rimMaterial.dispose()')
  })
})
