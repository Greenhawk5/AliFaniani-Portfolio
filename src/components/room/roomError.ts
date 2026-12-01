import { ChunkLoadError, isDynamicImportFailure } from '@/app/lazyWithRecovery'

export type RoomErrorKind =
  | 'chunk_load'
  | 'webgl_unavailable'
  | 'scene_init'
  | 'unexpected'

export interface RoomErrorPresentation {
  kind: RoomErrorKind
  statusLabel: string
  description: string
  primaryAction: string
}

const WEBGL_ERROR_PATTERN =
  /webgl|creating webgl context|context.*lost|could not create.*context|unsupported.*gpu|hardware acceleration|software.*renderer/i

const SCENE_INIT_PATTERN =
  /three|gltf|draco|shader|texture|canvas|fiber|r3f|postprocessing|buffer|geometry|material|renderer/i

/**
 * Safely probes whether the current browser environment can create a WebGL2 or
 * WebGL1 context without leaking resources.
 */
export function isWebGLAvailable(): boolean {
  if (typeof document === 'undefined') return true
  try {
    const canvas = document.createElement('canvas')
    const gl =
      canvas.getContext('webgl2') ??
      canvas.getContext('webgl') ??
      canvas.getContext('experimental-webgl')
    if (!gl) return false
    const loseExt =
      typeof (gl as WebGLRenderingContext).getExtension === 'function'
        ? (gl as WebGLRenderingContext).getExtension('WEBGL_lose_context')
        : null
    loseExt?.loseContext()
    return true
  } catch {
    return false
  }
}

export function classifyRoomError(
  error: unknown,
  webglAvailable?: boolean
): RoomErrorKind {
  if (error instanceof ChunkLoadError || isDynamicImportFailure(error)) {
    return 'chunk_load'
  }

  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error ?? '')
  const stack = error instanceof Error && typeof error.stack === 'string' ? error.stack : ''

  if (webglAvailable === false || WEBGL_ERROR_PATTERN.test(message)) {
    return 'webgl_unavailable'
  }

  if (SCENE_INIT_PATTERN.test(message) || SCENE_INIT_PATTERN.test(stack)) {
    return 'scene_init'
  }

  return 'unexpected'
}

export const ROOM_ERROR_COPY: Record<RoomErrorKind, RoomErrorPresentation> = {
  chunk_load: {
    kind: 'chunk_load',
    statusLabel: '3D room assets could not be downloaded.',
    description:
      'A temporary network or connection reset interrupted the 3D scene download. Try loading the room again — the rest of the portfolio works normally.',
    primaryAction: 'Retry loading 3D room',
  },
  webgl_unavailable: {
    kind: 'webgl_unavailable',
    statusLabel: 'WebGL is unavailable on this browser or device.',
    description:
      'Hardware-accelerated 3D rendering is disabled or unsupported here, so the interactive room cannot start — but the full portfolio works without it.',
    primaryAction: 'Try the 3D room again',
  },
  scene_init: {
    kind: 'scene_init',
    statusLabel: 'The 3D scene could not finish initializing.',
    description:
      'The room assets loaded, but the 3D renderer encountered a startup error. Try again or switch to Performance graphics mode in Settings.',
    primaryAction: 'Retry 3D room',
  },
  unexpected: {
    kind: 'unexpected',
    statusLabel: 'Interactive 3D portfolio experience unavailable.',
    description:
      'Something interrupted the 3D room while loading — you can try again or explore the full portfolio below.',
    primaryAction: 'Try the 3D room again',
  },
}

