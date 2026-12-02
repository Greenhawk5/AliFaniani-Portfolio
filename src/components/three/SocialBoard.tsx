import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { socialLinks } from '@/data/links'
import { env } from '@/three/env'
import { useUiStore } from '@/stores/uiStore'
import { useSettingsStore } from '@/stores/settingsStore'
import {
  createSocialBoardRenderer,
  getSocialPlatformTheme,
} from '@/three/screens/socialBoardScreen'
import { Interactable } from './Interactable'

const SLIDE_DURATION = 5
const HF_SVG_URL = '/icons/hf-logo-monochrome.svg'

/**
 * Loads the official Hugging Face monochrome SVG tinted with the Hugging Face
 * platform theme accent color. Returns null if the asset cannot be loaded so
 * the canvas renderer falls back cleanly to shared vector geometry.
 */
async function loadTintedHfSvg(color: string): Promise<HTMLImageElement | null> {
  try {
    const response = await fetch(HF_SVG_URL)
    if (!response.ok) return null
    const svgText = await response.text()
    const tinted = svgText.replace(/fill="black"/g, `fill="${color}"`)
    return await new Promise<HTMLImageElement | null>((resolve) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => resolve(null)
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(tinted)}`
    })
  } catch {
    return null
  }
}

export function SocialBoard() {
  const reducedMotion = useSettingsStore((s) => s.motion === 'reduced')
  const focus = useUiStore((s) => s.focus)
  const boardNav = useUiStore((s) => s.boardNav)

  const renderer = useMemo(
    () => createSocialBoardRenderer(socialLinks, { reducedMotion }),
    [reducedMotion]
  )

  const texture = useMemo(() => {
    const value = new THREE.CanvasTexture(renderer.canvas)
    value.colorSpace = THREE.SRGBColorSpace
    value.anisotropy = 4
    return value
  }, [renderer])

  // Architectural hardware materials: dark anodized chassis, satin brushed bezel,
  // and a subtle recessed diffuser rim that smoothly carries only the active platform's accent.
  const chassisMaterial = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#0d111a', roughness: 0.42, metalness: 0.65 }),
    []
  )
  const bezelMaterial = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#181f2e', roughness: 0.32, metalness: 0.72 }),
    []
  )
  const initialTheme = getSocialPlatformTheme(socialLinks[0]?.label ?? 'Email', 0)
  const rimMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#111622',
        emissive: new THREE.Color(initialTheme.accent),
        emissiveIntensity: 0.5,
        roughness: 0.28,
        metalness: 0.2,
      }),
    [initialTheme.accent]
  )

  const timer = useRef(0)
  const lastNavNonce = useRef(0)
  const screenMatRef = useRef<THREE.MeshStandardMaterial>(null)
  const glowRef = useRef<THREE.PointLight>(null)

  // Pre-allocated color buffers for allocation-free exponential color damping in useFrame
  const currentRimColor = useRef(new THREE.Color(initialTheme.accent))
  const targetRimColor = useRef(new THREE.Color(initialTheme.accent))
  const currentHaloColor = useRef(new THREE.Color(initialTheme.glow))
  const targetHaloColor = useRef(new THREE.Color(initialTheme.glow))

  // Load official Hugging Face SVG in its curated platform color
  useEffect(() => {
    let cancelled = false
    const hfIndex = socialLinks.findIndex((l) => l.label === 'Hugging Face')
    const hfTheme = getSocialPlatformTheme('Hugging Face', hfIndex >= 0 ? hfIndex : 0)

    loadTintedHfSvg(hfTheme.iconCore).then((image) => {
      if (!cancelled && image) {
        renderer.setHfImage(image)
      }
    })

    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready
        .then(() => {
          if (!cancelled) {
            renderer.forceRender()
          }
        })
        .catch(() => {})
    }

    return () => {
      cancelled = true
    }
  }, [renderer])

  // Dispose only superseded CanvasTexture instances when reducedMotion changes.
  // Avoid disposing active useMemo GPU resources in a [] useEffect cleanup so
  // React StrictMode double-mounts never poison active materials; R3F's
  // unmountComponentAtNode disposes the scene graph cleanly on canvas unmount.
  const prevTextureRef = useRef<THREE.CanvasTexture | null>(null)
  useEffect(() => {
    if (prevTextureRef.current && prevTextureRef.current !== texture) {
      prevTextureRef.current.dispose()
    }
    prevTextureRef.current = texture
  }, [texture])

  // Overlay slide controls (focus bar arrows) drive the board slideshow
  useEffect(() => {
    if (!boardNav || boardNav.target !== 'socialBoard' || boardNav.nonce === lastNavNonce.current) {
      return
    }
    lastNavNonce.current = boardNav.nonce
    timer.current = 0
    const nowSec = performance.now() / 1000
    if (boardNav.dir === 1) {
      renderer.advance(nowSec)
    } else {
      renderer.back(nowSec)
    }
    const theme = renderer.getActiveTheme()
    targetRimColor.current.set(theme.accent)
    targetHaloColor.current.set(theme.glow)
  }, [boardNav, renderer])

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1)
    const nowSec = performance.now() / 1000

    if (socialLinks.length > 1) {
      timer.current += dt
      if (timer.current >= SLIDE_DURATION) {
        timer.current = 0
        renderer.advance(nowSec)
        const theme = renderer.getActiveTheme()
        targetRimColor.current.set(theme.accent)
        targetHaloColor.current.set(theme.glow)
      }
    }

    if (renderer.update(nowSec)) {
      texture.needsUpdate = true
    }

    const rgbOn = useUiStore.getState().rgbEnabled
    const damp = reducedMotion ? 1 : 1 - Math.exp(-dt * 4.5)
    currentRimColor.current.lerp(targetRimColor.current, damp)
    currentHaloColor.current.lerp(targetHaloColor.current, damp)

    rimMaterial.emissive.copy(currentRimColor.current)
    rimMaterial.emissiveIntensity = rgbOn ? 0.34 + env.rgb * 0.38 : 0.18

    // Stable OLED screen emission kept cleanly below Bloom threshold so icons
    // stay razor-sharp and readable independently of the surrounding room glow.
    if (screenMatRef.current) {
      screenMatRef.current.emissiveIntensity = 0.56 + env.monitor * 0.14
    }

    // Restrained atmospheric spill around the board (decoupled from icon visibility)
    if (glowRef.current) {
      glowRef.current.color.copy(currentHaloColor.current)
      glowRef.current.intensity = rgbOn ? 0.16 + env.rgb * 0.32 : 0.06
    }
  })

  const openActiveLink = () => {
    if (focus !== 'socialBoard') return
    const item = socialLinks[renderer.getActiveIndex()]
    if (item?.href) {
      window.open(item.href, '_blank', 'noopener,noreferrer')
    }
  }

  return (
    <group position={[-4.44, 2.75, 2.6]} rotation={[0, Math.PI / 2, 0]}>
      <Interactable id="socialBoard" label="Social Board — click to focus" focusable>
        {/* Dark anodized back chassis */}
        <mesh castShadow material={chassisMaterial}>
          <boxGeometry args={[0.72, 0.94, 0.04]} />
        </mesh>

        {/* Anti-glare matte OLED display plane (decoupled from pointLight specular hotspots) */}
        <mesh position={[0, 0, 0.022]}>
          <planeGeometry args={[0.65, 0.87]} />
          <meshStandardMaterial
            ref={screenMatRef}
            color="#0c1018"
            emissiveMap={texture}
            emissive="#ffffff"
            emissiveIntensity={0.62}
            roughness={0.86}
            metalness={0}
            envMapIntensity={0.12}
          />
        </mesh>

        {/* Consistent satin brushed-metal outer bezel (non-overlapping butt joints) */}
        <group position={[0, 0, 0.028]}>
          {([0.457, -0.457] as const).map((y) => (
            <mesh key={`bezel-h-${y}`} position={[0, y, 0]} material={bezelMaterial}>
              <boxGeometry args={[0.72, 0.026, 0.024]} />
            </mesh>
          ))}
          {([-0.347, 0.347] as const).map((x) => (
            <mesh key={`bezel-v-${x}`} position={[x, 0, 0]} material={bezelMaterial}>
              <boxGeometry args={[0.026, 0.888, 0.024]} />
            </mesh>
          ))}
        </group>

        {/* Recessed thin inner light-diffuser rim (smooth single-platform accent) */}
        <group position={[0, 0, 0.026]}>
          {([0.439, -0.439] as const).map((y) => (
            <mesh key={`rim-h-${y}`} position={[0, y, 0]} material={rimMaterial}>
              <boxGeometry args={[0.666, 0.008, 0.01]} />
            </mesh>
          ))}
          {([-0.329, 0.329] as const).map((x) => (
            <mesh key={`rim-v-${x}`} position={[x, 0, 0]} material={rimMaterial}>
              <boxGeometry args={[0.008, 0.87, 0.01]} />
            </mesh>
          ))}
        </group>

        {/* Subtle ambient wall spill harmonized with the active platform */}
        <pointLight
          ref={glowRef}
          position={[0, 0, 0.42]}
          distance={2.6}
          decay={2}
          intensity={0.28}
        />

        {/* Focus-only interactive link hitbox */}
        <mesh
          position={[0, 0, 0.045]}
          onClick={(event) => {
            if (focus !== 'socialBoard') return
            event.stopPropagation()
            openActiveLink()
          }}
          visible={false}
        >
          <planeGeometry args={[0.65, 0.87]} />
        </mesh>
      </Interactable>
    </group>
  )
}
