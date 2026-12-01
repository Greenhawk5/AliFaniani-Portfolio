/**
 * GET /api/admin/deploy-state — authoritative deployment lifecycle status for the admin UI.
 *
 * Reconciles CMS publish state through GitHub Actions snapshot sync and
 * Cloudflare Pages verification:
 *   pending_sync / github_syncing → deployment_queued → building → deploying → deployed | failed
 *
 * Verification layers for Cloudflare Pages:
 *   1. Direct Cloudflare Pages API (when CLOUDFLARE_ACCOUNT_ID + API token are bound)
 *   2. GitHub "Cloudflare Pages" Check Run on the synced commit (zero extra secrets)
 *   3. Live edge self-verification via env.ASSETS /_content_meta.json timestamps & commit SHA
 *
 * Runs with isProbe: true so status polling never postpones idle session timeout.
 */

import type { AdminEnv } from '../../lib/auth-env'
import { jsonResponse, unauthorizedResponse } from '../../lib/http'
import { requireSession } from '../../lib/session-auth'
import {
  appendDeployHistory,
  canTransitionDeployState,
  isTerminalDeployStatus,
  readDeployState,
  recordDeployStateIfCurrent,
  shouldPersistDeployState,
  type DeployState,
} from '../../lib/deploy-state'
import {
  findSnapshotSyncCommit,
  getCloudflarePagesCheckRun,
  getCloudflarePagesDeployment,
  getMatchingSnapshotWorkflowRun,
} from '../../lib/github-sync'

type Env = AdminEnv & {
  GITHUB_SYNC_TOKEN?: string
  CLOUDFLARE_API_TOKEN?: string
  CLOUDFLARE_PAGES_API_TOKEN?: string
  CLOUDFLARE_ACCOUNT_ID?: string
  CLOUDFLARE_PAGES_PROJECT_NAME?: string
}

const SYNC_TIMEOUT_MS = 15 * 60_000
const DEPLOY_TIMEOUT_MS = 20 * 60_000
const STAGE3_STATUSES = new Set(['pending_sync', 'github_syncing', 'snapshot_generating'])
const STAGE4_STATUSES = new Set(['deployment_queued', 'queued', 'building', 'deploying'])
const IGNORED_CHECK_CONCLUSIONS = new Set(['skipped', 'neutral'])

interface ContentMetaShape {
  snapshotExportedAt?: string | null
  builtAt?: string | null
  commitSha?: string | null
}

async function readLiveContentMeta(
  assets: Fetcher | undefined,
  requestUrl: string
): Promise<ContentMetaShape | null> {
  if (!assets || typeof assets.fetch !== 'function') return null
  try {
    const res = await assets.fetch(new URL('/_content_meta.json', requestUrl).toString())
    if (!res.ok) return null
    return (await res.json()) as ContentMetaShape
  } catch {
    return null
  }
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const context = await requireSession(request, env.DB, { isProbe: true })
  if (!context) return unauthorizedResponse()

  const state = await readDeployState(env.RATE_LIMIT)
  if (!state) {
    return jsonResponse({
      status: null,
      requestedAt: null,
    })
  }

  if (isTerminalDeployStatus(state.status)) {
    return jsonResponse(state)
  }

  const next: DeployState = { ...state }

  // Stage 3: Track GitHub Actions cms-snapshot-sync workflow
  if (STAGE3_STATUSES.has(next.status)) {
    try {
      const run = await getMatchingSnapshotWorkflowRun(env.GITHUB_SYNC_TOKEN, {
        requestedAt: next.requestedAt,
        workflowRunId: next.workflowRunId,
        previousWorkflowRunId: next.previousWorkflowRunId,
      })

      if (run) {
        next.workflowRunId = run.id
        if (run.htmlUrl) next.workflowRunUrl = run.htmlUrl

        if (run.status === 'queued' || run.status === 'in_progress') {
          next.status = 'github_syncing'
          next.currentStep = 3
          next.stepMessage = 'Repository snapshot sync is running on GitHub Actions...'
        } else if (run.status === 'completed' && run.conclusion === 'success') {
          const syncCommit = await findSnapshotSyncCommit(env.GITHUB_SYNC_TOKEN, {
            operationId: next.operationId,
            requestedAt: next.requestedAt,
          })
          next.preSyncCommitSha = run.headSha || next.preSyncCommitSha
          next.commitSha = syncCommit?.sha ?? (run.headSha || next.commitSha)
          next.syncCommitResolved = Boolean(syncCommit)
          next.syncCompletedAt = run.updatedAt || new Date().toISOString()
          next.status = 'deployment_queued'
          next.currentStep = 4
          next.stepMessage = 'Snapshot committed and Cloudflare Pages deployment queued.'
        } else if (run.status === 'completed') {
          const conclusionLabel = run.conclusion ?? 'failed'
          next.status = 'failed'
          next.currentStep = 3
          next.failedStep = 3
          next.completedAt = run.updatedAt || new Date().toISOString()
          next.lastError = `GitHub snapshot sync workflow ${conclusionLabel}.`
          next.stepMessage = next.lastError
        }
      } else {
        const requestedMs = Date.parse(next.requestedAt)
        if (Number.isFinite(requestedMs) && Date.now() - requestedMs > SYNC_TIMEOUT_MS) {
          next.status = 'failed'
          next.currentStep = 3
          next.failedStep = 3
          next.completedAt = new Date().toISOString()
          next.lastError = 'GitHub snapshot sync workflow timed out before starting.'
          next.stepMessage = next.lastError
        }
      }
    } catch {
      // Non-fatal: retain current KV state on transient network/API errors
    }
  }

  // Stage 4: Track Cloudflare Pages build & production deployment verification
  if (STAGE4_STATUSES.has(next.status)) {
    // Legacy state recovery: older records erroneously wrote sync completion into completedAt
    if (next.completedAt) {
      if (!next.syncCompletedAt) next.syncCompletedAt = next.completedAt
      next.completedAt = undefined
    }

    try {
      // Resolve the actual bot sync commit when a prior state only held the pre-sync headSha
      if (next.operationId && !next.syncCommitResolved) {
        const syncCommit = await findSnapshotSyncCommit(env.GITHUB_SYNC_TOKEN, {
          operationId: next.operationId,
          requestedAt: next.requestedAt,
        })
        if (syncCommit) {
          next.preSyncCommitSha = next.preSyncCommitSha ?? next.commitSha
          next.commitSha = syncCommit.sha
          next.syncCommitResolved = true
        }
      }

      let explicitDeployResult: 'active' | 'deployed' | 'failed' | null = null

      // Layer 1: Optional Cloudflare Pages API (if credentials are configured)
      const cfApiToken = env.CLOUDFLARE_PAGES_API_TOKEN || env.CLOUDFLARE_API_TOKEN
      if (cfApiToken && env.CLOUDFLARE_ACCOUNT_ID) {
        const cfDeploy = await getCloudflarePagesDeployment({
          accountId: env.CLOUDFLARE_ACCOUNT_ID,
          apiToken: cfApiToken,
          projectName: env.CLOUDFLARE_PAGES_PROJECT_NAME,
          commitSha: next.commitSha,
          deploymentId: next.deploymentId,
          previousDeploymentId: next.previousDeploymentId,
          requestedAt: next.requestedAt,
        })

        if (cfDeploy) {
          next.deploymentId = cfDeploy.deploymentId
          if (cfDeploy.deploymentUrl) next.deploymentUrl = cfDeploy.deploymentUrl
          if (cfDeploy.commitSha && !next.commitSha) next.commitSha = cfDeploy.commitSha

          if (cfDeploy.phase === 'deployment_queued') {
            explicitDeployResult = 'active'
            next.status = 'deployment_queued'
            next.currentStep = 4
            next.stepMessage = 'Cloudflare Pages build queued.'
          } else if (cfDeploy.phase === 'building') {
            explicitDeployResult = 'active'
            next.status = 'building'
            next.currentStep = 4
            next.stepMessage = 'Cloudflare Pages is building the production bundle...'
          } else if (cfDeploy.phase === 'deploying') {
            explicitDeployResult = 'active'
            next.status = 'deploying'
            next.currentStep = 4
            next.stepMessage = 'Deploying build artifacts to Cloudflare Pages edge...'
          } else if (cfDeploy.phase === 'deployed') {
            explicitDeployResult = 'deployed'
            next.status = 'deployed'
            next.currentStep = 5
            next.completedAt = cfDeploy.completedAt || new Date().toISOString()
            next.verifiedSource = 'cloudflare_api'
            next.lastError = undefined
            next.failedStep = undefined
            next.stepMessage = 'Production deployment verified live on Cloudflare Pages.'
          } else if (cfDeploy.phase === 'failed') {
            explicitDeployResult = 'failed'
            next.status = 'failed'
            next.currentStep = 4
            next.failedStep = 4
            next.completedAt = cfDeploy.completedAt || new Date().toISOString()
            next.lastError = cfDeploy.errorMessage ?? 'Cloudflare Pages deployment failed.'
            next.stepMessage = next.lastError
          }
        }
      }

      // Layer 2: Official Cloudflare Pages GitHub App Check Run on the target commit
      if (!explicitDeployResult && next.commitSha) {
        const checkRun = await getCloudflarePagesCheckRun(env.GITHUB_SYNC_TOKEN, next.commitSha, {
          requestedAt: next.requestedAt,
          previousDeploymentId: next.previousDeploymentId,
          allowOperationMatchedCommit: Boolean(next.syncCommitResolved && next.operationId),
        })

        if (checkRun) {
          if (checkRun.deploymentId) next.deploymentId = checkRun.deploymentId
          if (checkRun.detailsUrl) next.deploymentUrl = checkRun.detailsUrl

          if (checkRun.status === 'queued') {
            explicitDeployResult = 'active'
            next.status = 'deployment_queued'
            next.currentStep = 4
            next.stepMessage = 'Cloudflare Pages build queued.'
          } else if (checkRun.status === 'in_progress') {
            explicitDeployResult = 'active'
            const desc = `${checkRun.title ?? ''} ${checkRun.summary ?? ''}`.toLowerCase()
            if (desc.includes('deploy') && !desc.includes('build')) {
              next.status = 'deploying'
              next.stepMessage = 'Deploying build artifacts to Cloudflare Pages edge...'
            } else {
              next.status = 'building'
              next.stepMessage = 'Cloudflare Pages is building the production bundle...'
            }
            next.currentStep = 4
          } else if (checkRun.status === 'completed' && checkRun.conclusion === 'success') {
            explicitDeployResult = 'deployed'
            next.status = 'deployed'
            next.currentStep = 5
            next.completedAt = checkRun.completedAt || new Date().toISOString()
            next.verifiedSource = 'github_check_run'
            next.lastError = undefined
            next.failedStep = undefined
            next.stepMessage = 'Production deployment verified live on Cloudflare Pages.'
          } else if (
            checkRun.status === 'completed' &&
            !IGNORED_CHECK_CONCLUSIONS.has(checkRun.conclusion ?? '')
          ) {
            explicitDeployResult = 'failed'
            next.status = 'failed'
            next.currentStep = 4
            next.failedStep = 4
            next.completedAt = checkRun.completedAt || new Date().toISOString()
            next.lastError = checkRun.title
              ? `Cloudflare Pages build failed: ${checkRun.title}`
              : `Cloudflare Pages deployment ${checkRun.conclusion ?? 'failed'}.`
            next.stepMessage = next.lastError
          }
        }
      }

      // Layer 3: Live edge asset verification (handles no-diff sync builds or missing check-runs)
      if (explicitDeployResult === null) {
        const meta = await readLiveContentMeta(env.ASSETS, request.url)
        if (meta && meta.builtAt) {
          const stage4StartMs = Date.parse(next.syncCompletedAt ?? next.requestedAt)
          const builtMs = Date.parse(meta.builtAt)
          const publishedMs = Date.parse(next.publishedAt ?? next.requestedAt)
          const snapshotMs = meta.snapshotExportedAt ? Date.parse(meta.snapshotExportedAt) : Number.NaN

          const isFreshBuild =
            Number.isFinite(builtMs) &&
            Number.isFinite(stage4StartMs) &&
            builtMs >= stage4StartMs - 10_000
          const matchesCommit = Boolean(
            next.syncCommitResolved &&
              meta.commitSha &&
              next.commitSha &&
              meta.commitSha === next.commitSha
          )
          const includesSnapshot =
            Number.isFinite(snapshotMs) &&
            Number.isFinite(publishedMs) &&
            snapshotMs >= publishedMs - 1_000

          if (isFreshBuild && (matchesCommit || includesSnapshot)) {
            explicitDeployResult = 'deployed'
            next.status = 'deployed'
            next.currentStep = 5
            next.completedAt = meta.builtAt
            next.verifiedSource = 'live_assets'
            next.lastError = undefined
            next.failedStep = undefined
            next.stepMessage = 'Production deployment verified live on Cloudflare Pages.'
          }
        }
      }

      // Bound infinite loading if a queued deployment never reaches a terminal result
      if (explicitDeployResult === null) {
        const stage4StartMs = Date.parse(next.syncCompletedAt ?? next.requestedAt)
        if (Number.isFinite(stage4StartMs) && Date.now() - stage4StartMs > DEPLOY_TIMEOUT_MS) {
          next.status = 'failed'
          next.currentStep = 4
          next.failedStep = 4
          next.completedAt = new Date().toISOString()
          next.lastError =
            'Cloudflare Pages deployment timed out before reaching production. Verify the Pages dashboard or retry sync.'
          next.stepMessage = next.lastError
        }
      }
    } catch {
      // Non-fatal: retain current KV state on transient network/API errors
    }
  }

  if (canTransitionDeployState(state, next) && shouldPersistDeployState(state, next)) {
    next.updatedAt = new Date().toISOString()
    const persisted = await recordDeployStateIfCurrent(env.RATE_LIMIT, state.operationId, next)
    if (persisted.written && isTerminalDeployStatus(persisted.state.status)) {
      await appendDeployHistory(env.RATE_LIMIT, persisted.state)
    }
    return jsonResponse(persisted.state)
  }

  return jsonResponse(state)
}
