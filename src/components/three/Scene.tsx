import { Suspense, useEffect } from 'react'
import * as THREE from 'three'
import { Canvas } from '@react-three/fiber'
import { useGLTF, useProgress } from '@react-three/drei'
import { useSettingsStore } from '@/stores/settingsStore'
import { useUiStore } from '@/stores/uiStore'
import { TimeDriver } from './TimeDriver'
import { CameraRig } from './CameraRig'
import { FreeCamRig } from './FreeCamRig'
import { Experience } from './Experience'
import { Effects } from './Effects'
import { isSceneProgressComplete } from './sceneReadiness'

// Pin drei's singleton DRACOLoader to the self-hosted /draco/ decoder so no
// useGLTF call can ever fall back to CSP-blocked gstatic.com CDN decoders.
useGLTF.setDecoderPath('/draco/')

/**
 * Tracks real asset readiness for the Home room. Mounted inside the same
 * <Suspense> boundary as <Experience />, so this effect only executes after
 * every suspended useGLTF asset has resolved and parsed. Handles both cold
 * network loads (progress >= 100) and cached re-entries (total === 0) while
 * ensuring a desynchronized DefaultLoadingManager counter can never trap an
 * already-mounted scene behind LoadingVeil.
 */
function HomeReadiness() {
  const active = useProgress((s) => s.active)
  const progress = useProgress((s) => s.progress)
  const total = useProgress((s) => s.total)

  useEffect(() => {
    if (!isSceneProgressComplete(active, progress, total)) return
    let cancelled = false
    const frameId = window.requestAnimationFrame(() => {
      if (!cancelled) {
        useUiStore.getState().setSceneReady(true)
      }
    })
    return () => {
      cancelled = true
      window.cancelAnimationFrame(frameId)
    }
  }, [active, progress, total])

  // Safety guard: once <Experience /> has resolved past Suspense and this
  // effect is running, all GLB geometry is already mounted. If an unrelated
  // loader left DefaultLoadingManager.active desynchronized, release the veil
  // after a bounded wait rather than trapping the user indefinitely.
  useEffect(() => {
    const fallbackTimer = window.setTimeout(() => {
      if (!useUiStore.getState().sceneReady) {
        useUiStore.getState().setSceneReady(true)
      }
    }, 4000)
    return () => window.clearTimeout(fallbackTimer)
  }, [])

  return null
}

export default function Scene() {
  const quality = useSettingsStore((s) => s.quality)
  const cameraMode = useSettingsStore((s) => s.cameraMode)

  return (
    <Canvas
      className="absolute inset-0 touch-none select-none overscroll-none"
      shadows={quality === 'performance' ? false : { type: THREE.PCFShadowMap }}
      dpr={quality === 'high' ? [1, 2] : quality === 'medium' ? [1, 1.5] : [0.75, 1]}
      camera={{ fov: 42, near: 0.1, far: 80, position: [14.5, 9, 15] }}
      gl={{
        antialias: quality !== 'performance',
        powerPreference: 'high-performance',
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.05,
      }}
      onCreated={({ gl }) => {
        gl.setClearColor('#05060a')
      }}
      onPointerMissed={() => {
        const ui = useUiStore.getState()
        ui.setFocus(null)
        ui.setHoveredLabel(null)
        document.body.style.cursor = 'auto'
      }}
    >
      <TimeDriver />
      <CameraRig />
      {cameraMode === 'free' && <FreeCamRig />}
      {/* Explicit inner Suspense keeps useGLTF suspension inside R3F's scene
          graph so Canvas never throws an unresolvable Block promise into the
          host React tree or hides/resizes the canvas container while loading. */}
      <Suspense fallback={null}>
        <Experience />
        <HomeReadiness />
      </Suspense>
      {quality === 'high' && <Effects />}
    </Canvas>
  )
}
