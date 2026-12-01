import { lazy, type ComponentType } from 'react'

type PageModule = { default: ComponentType }

const RECOVERY_KEY = 'portfolio:chunk-recovery'
const RECOVERY_WINDOW_MS = 30_000
const DEFAULT_RETRY_DELAYS_MS = [600, 1500] as const

let activeManagedLoads = 0

export function isManagedChunkLoadActive(): boolean {
  return activeManagedLoads > 0
}

interface RecoveryRecord {
  path: string
  ts: number
}

export class ChunkLoadError extends Error {
  override readonly name = 'ChunkLoadError'
  override readonly cause: unknown

  constructor(message: string, cause?: unknown) {
    super(message)
    this.cause = cause
  }
}

export function isMimeTypeMismatchFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /mime type of ['"]text\/html/i.test(message)
}

export function isDynamicImportFailure(error: unknown): boolean {
  if (error instanceof ChunkLoadError) return true
  const message = error instanceof Error ? error.message : String(error)
  return /dynamically imported module|importing a module script failed|loading chunk|loading css chunk|mime type of ['"]text\/html|failed to fetch|networkerror|err_http2|err_connection/i.test(
    message
  )
}

function getStorage(): Storage | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null
  } catch {
    return null
  }
}

function getCurrentPath(explicitPath?: string): string {
  if (explicitPath) return explicitPath
  if (typeof window !== 'undefined' && window.location) {
    return window.location.pathname
  }
  return '/'
}

function readRecoveryRecord(): RecoveryRecord | null {
  const storage = getStorage()
  if (!storage) return null
  try {
    const raw = storage.getItem(RECOVERY_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<RecoveryRecord>
    if (typeof parsed.path === 'string' && typeof parsed.ts === 'number') {
      return { path: parsed.path, ts: parsed.ts }
    }
    return null
  } catch {
    return null
  }
}

export function canAttemptReloadRecovery(
  pathname?: string,
  nowMs = Date.now()
): boolean {
  const record = readRecoveryRecord()
  if (!record) return true
  const currentPath = getCurrentPath(pathname)
  if (record.path !== currentPath) return true
  return nowMs - record.ts >= RECOVERY_WINDOW_MS
}

export function markReloadRecoveryAttempted(
  pathname?: string,
  nowMs = Date.now()
): void {
  const storage = getStorage()
  if (!storage) return
  try {
    const record: RecoveryRecord = { path: getCurrentPath(pathname), ts: nowMs }
    storage.setItem(RECOVERY_KEY, JSON.stringify(record))
  } catch {
    // Restricted storage mode — proceed without persistence
  }
}

export function clearChunkRecoveryFlag(): void {
  const storage = getStorage()
  if (!storage) return
  try {
    storage.removeItem(RECOVERY_KEY)
  } catch {
    // Non-fatal
  }
}

export function stripDeployRefreshParam(): void {
  if (typeof window === 'undefined' || !window.location || !window.history) return
  try {
    const url = new URL(window.location.href)
    if (!url.searchParams.has('_deploy_refresh')) return
    url.searchParams.delete('_deploy_refresh')
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
  } catch {
    // Non-fatal
  }
}

export function recoverFromChunkFailure(): void {
  if (typeof window === 'undefined' || !window.location) return
  const url = new URL(window.location.href)
  url.searchParams.set('_deploy_refresh', Date.now().toString())
  window.location.replace(url.href)
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve()
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export interface ChunkRetryOptions {
  retryDelaysMs?: readonly number[]
  allowReload?: boolean
  reload?: () => void
  pathname?: string
  nowMs?: () => number
}

/**
 * Loads a lazy module with bounded in-memory retries for transient transport
 * failures (e.g. HTTP/2 connection resets) before falling back to at most one
 * time-bounded page reload for stale deployment asset graphs.
 */
export async function loadWithChunkRetry<T>(
  load: () => Promise<T>,
  options: ChunkRetryOptions = {}
): Promise<T> {
  const delays = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS
  const allowReload = options.allowReload ?? true
  const reload = options.reload ?? recoverFromChunkFailure
  const nowMs = options.nowMs ?? (() => Date.now())

  let lastError: unknown

  activeManagedLoads += 1
  try {
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        const mod = await load()
        clearChunkRecoveryFlag()
        return mod
      } catch (error) {
        if (!isDynamicImportFailure(error)) {
          throw error
        }
        lastError = error
        // A text/html MIME response cannot self-heal via in-memory retry of the
        // same stale URL — break immediately to trigger a fresh HTML reload.
        if (isMimeTypeMismatchFailure(error)) {
          break
        }
        if (attempt < delays.length) {
          await sleep(delays[attempt])
        }
      }
    }
  } finally {
    activeManagedLoads = Math.max(0, activeManagedLoads - 1)
  }

  if (allowReload && canAttemptReloadRecovery(options.pathname, nowMs())) {
    markReloadRecoveryAttempted(options.pathname, nowMs())
    reload()
    return new Promise<T>(() => {})
  }

  const baseMessage =
    lastError instanceof Error ? lastError.message : String(lastError ?? 'Chunk load failed')
  throw new ChunkLoadError(baseMessage, lastError)
}

export function lazyWithChunkRecovery(load: () => Promise<PageModule>) {
  return lazy(() => loadWithChunkRetry(load))
}
