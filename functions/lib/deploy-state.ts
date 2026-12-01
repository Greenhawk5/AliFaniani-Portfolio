/**
 * CMS-side deployment state & verification lifecycle.
 *
 * Lifecycle progression:
 *   idle → pending_sync / github_syncing (GitHub snapshot-sync workflow active)
 *        → deployment_queued (snapshot committed, Cloudflare Pages build queued)
 *        → building (Cloudflare Pages initialize/clone/build stages active)
 *        → deploying (Cloudflare Pages deploy stage active)
 *        → deployed (verified live via Pages API, GitHub Check Run, or live edge assets)
 *        → failed / sync_dispatch_failed / trigger_failed (terminal failure)
 *
 * Transitions are strictly monotonic per operationId and idempotent across
 * repeated status polls. Storage uses a single `deploy:state` KV key plus a
 * bounded `deploy:history` list of the last 10 operations.
 */

export const DEPLOY_STATE_KEY = 'deploy:state'
export const DEPLOY_HISTORY_KEY = 'deploy:history'
const MAX_DEPLOY_HISTORY = 10

export type TriggerStatus =
  | 'idle'
  | 'database_published'
  | 'snapshot_generating'
  | 'github_syncing'
  | 'deployment_queued'
  | 'building'
  | 'deploying'
  | 'deployed'
  | 'failed'
  | 'pending_sync'
  | 'sync_dispatch_failed'
  | 'queued'
  | 'trigger_failed'

export interface DeployStateTarget {
  kind: string
  key: string
  changeType?: 'new' | 'updated' | 'archived'
}

export interface DeployState {
  status: TriggerStatus
  requestedAt: string
  publishedAt?: string
  updatedAt?: string
  syncCompletedAt?: string
  completedAt?: string
  operationId?: string
  targets?: DeployStateTarget[]
  targetCount?: number
  targetSummary?: string
  commitSha?: string
  preSyncCommitSha?: string
  syncCommitResolved?: boolean
  lastError?: string
  currentStep?: number
  failedStep?: number
  stepMessage?: string
  workflowRunId?: number
  previousWorkflowRunId?: number
  workflowRunUrl?: string
  deploymentId?: string
  previousDeploymentId?: string
  deploymentUrl?: string
  verifiedSource?: 'cloudflare_api' | 'github_check_run' | 'live_assets'
}

export interface DeployHistoryEntry {
  operationId: string
  status: TriggerStatus
  requestedAt: string
  completedAt?: string
  commitSha?: string
  deploymentId?: string
  targetSummary?: string
  lastError?: string
  verifiedSource?: 'cloudflare_api' | 'github_check_run' | 'live_assets'
}

const IN_FLIGHT_STATUSES: ReadonlySet<TriggerStatus> = new Set([
  'database_published',
  'snapshot_generating',
  'pending_sync',
  'github_syncing',
  'deployment_queued',
  'queued',
  'building',
  'deploying',
])

const TERMINAL_STATUSES: ReadonlySet<TriggerStatus> = new Set([
  'idle',
  'deployed',
  'failed',
  'sync_dispatch_failed',
  'trigger_failed',
])

const STATUS_RANK: Record<TriggerStatus, number> = {
  idle: 0,
  database_published: 1,
  snapshot_generating: 2,
  pending_sync: 3,
  github_syncing: 4,
  deployment_queued: 5,
  queued: 5,
  building: 6,
  deploying: 7,
  deployed: 8,
  failed: 8,
  sync_dispatch_failed: 8,
  trigger_failed: 8,
}

export function isInFlightDeployStatus(status: TriggerStatus | null | undefined): boolean {
  return status != null && IN_FLIGHT_STATUSES.has(status)
}

export function isTerminalDeployStatus(status: TriggerStatus | null | undefined): boolean {
  return status != null && TERMINAL_STATUSES.has(status)
}

export function deployStatusRank(status: TriggerStatus): number {
  return STATUS_RANK[status] ?? 0
}

/**
 * Ensures an operation's status transitions monotonically and cannot mutate a
 * different (newer) publishing operation or revive a terminal status.
 */
export function canTransitionDeployState(current: DeployState, next: DeployState): boolean {
  if (current.operationId && next.operationId && current.operationId !== next.operationId) {
    return false
  }
  if (isTerminalDeployStatus(current.status)) {
    return false
  }
  return deployStatusRank(next.status) >= deployStatusRank(current.status)
}

/**
 * Checks whether meaningful deployment fields changed so repeated polling does
 * not issue redundant KV writes.
 */
export function shouldPersistDeployState(prev: DeployState, next: DeployState): boolean {
  return (
    prev.status !== next.status ||
    prev.currentStep !== next.currentStep ||
    prev.failedStep !== next.failedStep ||
    prev.stepMessage !== next.stepMessage ||
    prev.commitSha !== next.commitSha ||
    prev.preSyncCommitSha !== next.preSyncCommitSha ||
    prev.syncCommitResolved !== next.syncCommitResolved ||
    prev.workflowRunId !== next.workflowRunId ||
    prev.workflowRunUrl !== next.workflowRunUrl ||
    prev.deploymentId !== next.deploymentId ||
    prev.deploymentUrl !== next.deploymentUrl ||
    prev.completedAt !== next.completedAt ||
    prev.syncCompletedAt !== next.syncCompletedAt ||
    prev.lastError !== next.lastError ||
    prev.verifiedSource !== next.verifiedSource
  )
}

export async function recordDeployState(kv: KVNamespace, state: DeployState): Promise<void> {
  try {
    await kv.put(DEPLOY_STATE_KEY, JSON.stringify(state))
  } catch {
    // state recording is best-effort
  }
}

export async function readDeployState(kv: KVNamespace): Promise<DeployState | null> {
  try {
    const raw = await kv.get(DEPLOY_STATE_KEY)
    return raw ? (JSON.parse(raw) as DeployState) : null
  } catch {
    return null
  }
}

/**
 * Re-reads KV right before persisting an automated status advancement so a
 * concurrent newer publish operation can never be overwritten by stale poll data.
 */
export async function recordDeployStateIfCurrent(
  kv: KVNamespace,
  expectedOperationId: string | undefined,
  nextState: DeployState
): Promise<{ written: boolean; state: DeployState }> {
  try {
    const latest = await readDeployState(kv)
    if (latest) {
      if (
        expectedOperationId &&
        latest.operationId &&
        latest.operationId !== expectedOperationId
      ) {
        return { written: false, state: latest }
      }
      if (!expectedOperationId && latest.operationId && latest.operationId !== nextState.operationId) {
        return { written: false, state: latest }
      }
      if (!canTransitionDeployState(latest, nextState)) {
        return { written: false, state: latest }
      }
    }
    await kv.put(DEPLOY_STATE_KEY, JSON.stringify(nextState))
    return { written: true, state: nextState }
  } catch {
    return { written: false, state: nextState }
  }
}

export async function readDeployHistory(kv: KVNamespace): Promise<DeployHistoryEntry[]> {
  try {
    const raw = await kv.get(DEPLOY_HISTORY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as DeployHistoryEntry[]) : []
  } catch {
    return []
  }
}

export async function appendDeployHistory(kv: KVNamespace, state: DeployState): Promise<void> {
  if (!state.operationId) return
  try {
    const existing = await readDeployHistory(kv)
    const entry: DeployHistoryEntry = {
      operationId: state.operationId,
      status: state.status,
      requestedAt: state.requestedAt,
      ...(state.completedAt ? { completedAt: state.completedAt } : {}),
      ...(state.commitSha ? { commitSha: state.commitSha } : {}),
      ...(state.deploymentId ? { deploymentId: state.deploymentId } : {}),
      ...(state.targetSummary ? { targetSummary: state.targetSummary } : {}),
      ...(state.lastError ? { lastError: state.lastError } : {}),
      ...(state.verifiedSource ? { verifiedSource: state.verifiedSource } : {}),
    }
    const deduped = existing.filter((item) => item.operationId !== entry.operationId)
    const updated = [entry, ...deduped].slice(0, MAX_DEPLOY_HISTORY)
    await kv.put(DEPLOY_HISTORY_KEY, JSON.stringify(updated))
  } catch {
    // history recording is best-effort
  }
}

/** The deploy hook is now triggered by the GitHub snapshot-sync workflow
 * (cms-snapshot-sync.yml) after the generated snapshot is on main — publish
 * itself never calls it, so a Pages build can never start from a stale
 * snapshot. This function is retained as the shared description of the
 * handoff contract for tests and future server-side callers. */
export const DEPLOY_HOOK_TRIGGERED_BY = 'github-actions:cms-snapshot-sync'
