import { Suspense, useEffect, useState, type ComponentType } from 'react'
import { ErrorBoundary as RBErrorBoundary, type FallbackProps } from 'react-error-boundary'
import { Link } from 'react-router-dom'
import { useDocumentMeta } from '@/hooks/useDocumentMeta'
import { useJsonLd } from '@/hooks/useJsonLd'
import { SITE } from '@/app/config'
import { BrandLogo } from '@/components/ui/BrandLogo'
import { projects } from '@/data/projects'
import { ROOM_META } from '@/data/route-meta'
import { LoadingVeil } from '@/components/room/LoadingVeil'
import { RoomOverlay } from '@/components/room/RoomOverlay'
import { RoomContentLayer } from '@/components/room/RoomContentLayer'
import { ArrowRightIcon } from '@/components/ui/icons'
import { clearChunkRecoveryFlag, loadWithChunkRetry } from '@/app/lazyWithRecovery'
import {
  classifyRoomError,
  isWebGLAvailable,
  ROOM_ERROR_COPY,
} from '@/components/room/roomError'
import { useUiStore } from '@/stores/uiStore'

let cachedSceneComponent: ComponentType | null = null

/**
 * Loads the code-split 3D Scene bundle with bounded network retries and
 * cleanly supports in-place retry without hitting React.lazy's permanent
 * rejected-promise cache. Once loaded, caches the resolved component so
 * re-entering /room mounts immediately without a blank frame.
 */
function SceneLoader() {
  const [sceneMod, setSceneMod] = useState<{ Component: ComponentType } | null>(() =>
    cachedSceneComponent ? { Component: cachedSceneComponent } : null
  )
  const [loadError, setLoadError] = useState<unknown>(null)

  useEffect(() => {
    if (sceneMod) return
    let cancelled = false
    loadWithChunkRetry(() => import('@/components/three/Scene'))
      .then((mod) => {
        cachedSceneComponent = mod.default
        if (!cancelled) {
          setSceneMod({ Component: mod.default })
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLoadError(error)
        }
      })
    return () => {
      cancelled = true
    }
  }, [sceneMod])

  if (loadError) {
    throw loadError
  }

  if (!sceneMod) return null
  const SceneComponent = sceneMod.Component
  return <SceneComponent />
}

/**
 * Fallback shown when the Three.js scene fails to download or initialize.
 * Distinguishes chunk-download failures, WebGL unavailability, and scene
 * initialization failures while keeping the rest of the portfolio navigable.
 */
function RoomErrorFallback({ error, resetErrorBoundary }: FallbackProps) {
  const kind = classifyRoomError(error, isWebGLAvailable())
  const copy = ROOM_ERROR_COPY[kind]

  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-6 overflow-y-auto bg-void p-8 text-center">
      <span className="flex h-12 w-12 items-center justify-center">
        <BrandLogo />
      </span>
      <div>
        <h1 className="text-xl font-semibold text-frost">
          {SITE.name} — {SITE.shortRole}
        </h1>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-mist">{SITE.tagline}</p>
      </div>
      <div className="space-y-1.5">
        <p className="font-mono text-sm text-danger">
          Interactive 3D portfolio experience unavailable.
        </p>
        {kind !== 'unexpected' && (
          <p className="font-mono text-xs text-mist/90">{copy.statusLabel}</p>
        )}
      </div>
      <p className="max-w-md text-sm leading-relaxed text-mist">{copy.description}</p>
      <nav aria-label="Site navigation" className="flex flex-wrap items-center justify-center gap-3">
        <Link
          to="/about"
          className="rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-void"
        >
          About
        </Link>
        <Link
          to="/projects"
          className="rounded-xl border border-edge-2 px-5 py-2.5 text-sm font-semibold text-frost transition-colors hover:border-accent/50 hover:text-accent"
        >
          Projects
        </Link>
        <Link
          to="/contact"
          className="rounded-xl border border-edge-2 px-5 py-2.5 text-sm font-semibold text-frost transition-colors hover:border-accent/50 hover:text-accent"
        >
          Contact
        </Link>
      </nav>
      <nav aria-label="Featured projects" className="flex flex-wrap items-center justify-center gap-2">
        {projects.map((project) => (
          <Link
            key={project.slug}
            to={`/projects/${project.slug}`}
            className="flex items-center gap-1.5 rounded-full border border-edge-2 px-3.5 py-1.5 text-xs text-mist transition-colors hover:border-accent/50 hover:text-accent"
          >
            {project.title}
            <ArrowRightIcon className="h-3 w-3 text-accent/70" />
          </Link>
        ))}
      </nav>
      <div className="flex flex-wrap items-center justify-center gap-4">
        <button
          onClick={resetErrorBoundary}
          className="cursor-pointer text-xs text-accent underline underline-offset-4 transition-colors hover:text-frost"
        >
          {copy.primaryAction}
        </button>
        <button
          onClick={() => {
            clearChunkRecoveryFlag()
            window.location.reload()
          }}
          className="cursor-pointer text-xs text-mist underline underline-offset-4 transition-colors hover:text-frost"
        >
          Reload page
        </button>
      </div>
    </div>
  )
}

export default function Room() {
  const [retryCount, setRetryCount] = useState(0)

  // Reset scene readiness on unmount so re-entering /room always waits for
  // the fresh Canvas and its first rendered frame before lifting LoadingVeil.
  useEffect(() => {
    return () => {
      useUiStore.getState().setSceneReady(false)
    }
  }, [])

  useDocumentMeta(ROOM_META)

  // WebPage schema for the room experience — references the site-wide
  // Person/WebSite entities by @id instead of duplicating them.
  useJsonLd('room-webpage', {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': `${SITE.url}/room#webpage`,
    url: `${SITE.url}/room`,
    name: ROOM_META.title,
    description: ROOM_META.description,
    isPartOf: { '@id': `${SITE.url}/#website` },
    about: { '@id': `${SITE.url}/#person` },
  })

  return (
    <div className="relative h-dvh w-full overflow-hidden touch-none select-none overscroll-none">
      <RBErrorBoundary
        FallbackComponent={RoomErrorFallback}
        onError={(error) => {
          const kind = classifyRoomError(error)
          console.error(`[Room] 3D room fallback triggered (${kind}):`, error)
        }}
        onReset={() => {
          clearChunkRecoveryFlag()
          useUiStore.getState().setSceneReady(false)
          setRetryCount((c) => c + 1)
        }}
      >
        {/* Local Suspense boundary (matches v2.5.0) isolates any R3F Canvas
            Suspense propagation so router.tsx's outer Suspense never hides
            Room, LoadingVeil, or the Canvas container. */}
        <Suspense fallback={null}>
          <SceneLoader key={retryCount} />
        </Suspense>
        <RoomContentLayer />
        <RoomOverlay />
        <LoadingVeil />
      </RBErrorBoundary>
    </div>
  )
}
