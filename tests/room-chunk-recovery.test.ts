/**
 * Unit tests for dynamic chunk loading retry/recovery and 3D room error
 * classification (incident hotfix for transient HTTP/2 / chunk load failures).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  canAttemptReloadRecovery,
  ChunkLoadError,
  clearChunkRecoveryFlag,
  isDynamicImportFailure,
  isManagedChunkLoadActive,
  loadWithChunkRetry,
  markReloadRecoveryAttempted,
} from '../src/app/lazyWithRecovery'
import { classifyRoomError, ROOM_ERROR_COPY } from '../src/components/room/roomError'

function createMemoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear() {
      map.clear()
    },
    getItem(key: string) {
      return map.get(key) ?? null
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null
    },
    removeItem(key: string) {
      map.delete(key)
    },
    setItem(key: string, value: string) {
      map.set(key, value)
    },
  }
}

beforeEach(() => {
  vi.stubGlobal('sessionStorage', createMemoryStorage())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Dynamic Import Chunk Recovery', () => {
  it('detects dynamic import and HTTP/2 transport failure errors accurately', () => {
    expect(
      isDynamicImportFailure(
        new TypeError('Failed to fetch dynamically imported module: https://alifaniani.ir/assets/Scene-abc.js')
      )
    ).toBe(true)
    expect(isDynamicImportFailure(new Error('net::ERR_HTTP2_PING_FAILED'))).toBe(true)
    expect(isDynamicImportFailure(new Error('net::ERR_CONNECTION_RESET'))).toBe(true)
    expect(isDynamicImportFailure(new Error('Importing a module script failed.'))).toBe(true)
    expect(isDynamicImportFailure(new ChunkLoadError('chunk failed'))).toBe(true)
    expect(isDynamicImportFailure(new ReferenceError('foo is not defined'))).toBe(false)
  })

  it('recovers transparently from transient network resets via in-memory retries without reloading', async () => {
    let attempts = 0
    const reload = vi.fn()

    const result = await loadWithChunkRetry(
      async () => {
        attempts += 1
        if (attempts < 3) {
          throw new TypeError('Failed to fetch dynamically imported module: /assets/Scene-x.js')
        }
        return { default: () => null }
      },
      { retryDelaysMs: [0, 0], reload, pathname: '/room' }
    )

    expect(attempts).toBe(3)
    expect(reload).not.toHaveBeenCalled()
    expect(result.default).toBeTypeOf('function')
  })

  it('clears stale recovery state on any successful chunk load so later navigations can recover', async () => {
    const now = 1_700_000_000_000
    markReloadRecoveryAttempted('/room', now)
    expect(canAttemptReloadRecovery('/room', now + 5_000)).toBe(false)

    await loadWithChunkRetry(async () => ({ default: () => null }), {
      retryDelaysMs: [0],
      pathname: '/room',
      nowMs: () => now + 6_000,
    })

    expect(canAttemptReloadRecovery('/room', now + 6_000)).toBe(true)
  })

  it('reloads once when all retries fail, then prevents infinite reload loops within the 30s window', async () => {
    const now = 1_700_000_000_000
    const reload = vi.fn()

    // First failure after retries triggers a single reload (pending promise)
    const first = loadWithChunkRetry(
      async () => {
        throw new TypeError('Failed to fetch dynamically imported module: /assets/Scene-x.js')
      },
      { retryDelaysMs: [0, 0], reload, pathname: '/room', nowMs: () => now }
    )

    // Allow microtasks to settle
    await new Promise((r) => setTimeout(r, 15))
    expect(reload).toHaveBeenCalledTimes(1)
    expect(canAttemptReloadRecovery('/room', now + 5_000)).toBe(false)
    void first

    // Second failure within 30s does NOT reload again — surfaces ChunkLoadError cleanly
    await expect(
      loadWithChunkRetry(
        async () => {
          throw new TypeError('Failed to fetch dynamically imported module: /assets/Scene-x.js')
        },
        { retryDelaysMs: [0], reload, pathname: '/room', nowMs: () => now + 5_000 }
      )
    ).rejects.toBeInstanceOf(ChunkLoadError)
    expect(reload).toHaveBeenCalledTimes(1)

    // After 30s window expires (or after clearChunkRecoveryFlag), reload recovery is allowed again
    expect(canAttemptReloadRecovery('/room', now + 31_000)).toBe(true)
    clearChunkRecoveryFlag()
    expect(canAttemptReloadRecovery('/room', now + 5_000)).toBe(true)
  })

  it('rethrows non-network JavaScript errors immediately without retrying or reloading', async () => {
    let attempts = 0
    const reload = vi.fn()

    await expect(
      loadWithChunkRetry(
        async () => {
          attempts += 1
          throw new ReferenceError('Unexpected module runtime error')
        },
        { retryDelaysMs: [0, 0], reload, pathname: '/room' }
      )
    ).rejects.toThrow('Unexpected module runtime error')

    expect(attempts).toBe(1)
    expect(reload).not.toHaveBeenCalled()
    expect(isManagedChunkLoadActive()).toBe(false)
  })

  it('tracks active managed loads so vite:preloadError does not preempt in-memory retries', async () => {
    expect(isManagedChunkLoadActive()).toBe(false)
    let observedActiveInsideLoader = false

    await loadWithChunkRetry(
      async () => {
        observedActiveInsideLoader = isManagedChunkLoadActive()
        return { default: () => null }
      },
      { retryDelaysMs: [0], pathname: '/room' }
    )

    expect(observedActiveInsideLoader).toBe(true)
    expect(isManagedChunkLoadActive()).toBe(false)
  })

  it('triggers immediate bounded reload on text/html MIME mismatch without wasting in-memory retries', async () => {
    let attempts = 0
    const reload = vi.fn()

    const pending = loadWithChunkRetry(
      async () => {
        attempts += 1
        throw new TypeError(
          'Failed to load module script: Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/html".'
        )
      },
      { retryDelaysMs: [600, 1500], reload, pathname: '/' }
    )

    await new Promise((r) => setTimeout(r, 15))
    expect(attempts).toBe(1)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(isManagedChunkLoadActive()).toBe(false)
    void pending
  })
})

describe('3D Room Error Classification', () => {
  it('classifies chunk loading failures separately from WebGL and scene init errors', () => {
    expect(
      classifyRoomError(
        new ChunkLoadError('Failed to fetch dynamically imported module: Scene.js'),
        true
      )
    ).toBe('chunk_load')

    expect(
      classifyRoomError(
        new TypeError('Failed to fetch dynamically imported module: /assets/three-core.js'),
        true
      )
    ).toBe('chunk_load')

    expect(classifyRoomError(new Error('Error creating WebGL context.'), true)).toBe(
      'webgl_unavailable'
    )
    expect(classifyRoomError(new Error('Unknown failure'), false)).toBe('webgl_unavailable')

    expect(classifyRoomError(new Error('THREE.GLTFLoader: Failed to parse buffer'), true)).toBe(
      'scene_init'
    )

    expect(classifyRoomError(new Error('Something completely unrelated'), true)).toBe('unexpected')

    for (const kind of ['chunk_load', 'webgl_unavailable', 'scene_init', 'unexpected'] as const) {
      expect(ROOM_ERROR_COPY[kind].statusLabel).toBeTruthy()
      expect(ROOM_ERROR_COPY[kind].description).toBeTruthy()
      expect(ROOM_ERROR_COPY[kind].primaryAction).toBeTruthy()
    }
  })
})

