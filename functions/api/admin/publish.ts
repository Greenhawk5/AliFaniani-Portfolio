/**
 * POST /api/admin/publish — promote all validated draft overlays atomically,
 * then hand deployment off to the GitHub snapshot-sync workflow.
 *
 * Order of operations (each step's failure semantics):
 *   1. requireMutationAuth (session + CSRF)          → 401
 *   2. Load media manifest via env.ASSETS            → 500 on failure
 *   3. preparePublish: validate ALL drafts (Zod + media refs) → 400, no writes
 *   4. db.batch(statements) — atomic promotion        → 500, no partial state
 *   5. Dispatch GitHub snapshot sync (GITHUB_SYNC_TOKEN secret) → non-fatal
 *
 * The Cloudflare Deploy Hook is triggered by the GitHub Actions snapshot-sync
 * workflow (cms-snapshot-sync.yml, secret CLOUDFLARE_DEPLOY_HOOK_URL) AFTER
 * the regenerated snapshot is committed to main. Publish itself never calls
 * the hook — a Pages build can therefore never start from a stale snapshot
 * (the ordering race that produced stale production content is impossible
 * in this direction).
 *
 * Honest reporting: `pending_sync` means D1 is published and the sync
 * workflow has been dispatched; the deployment is queued only when the
 * workflow's hook POST succeeds. The CMS never claims deployment succeeded.
 *
 * No-draft publish is a safe no-op: 200 with counts of zero and NO dispatch
 * (nothing changed → no rebuild needed).
 */

import type { AdminEnv } from '../../lib/auth-env'
import { jsonResponse, unauthorizedResponse, badRequestResponse, clientIp } from '../../lib/http'
import { requireMutationAuth } from '../../lib/session-auth'
import { preparePublish, ValidationError, type SelectedTarget } from '../../lib/publish'
import { appendDeployHistory, readDeployState, recordDeployState } from '../../lib/deploy-state'
import { dispatchSnapshotSync, dispatchSyncReason } from '../../lib/github-sync'
import { logAuthEvent, requestCountry } from '../../lib/auth-log'
import { createNotification } from '../../lib/notifications'

type Env = AdminEnv & { GITHUB_SYNC_TOKEN?: string }

interface ManifestShape {
  media?: Record<string, unknown>
}

interface PublishRequestBody {
  targets?: SelectedTarget[]
  action?: 'publish' | 'retry_sync'
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const context = await requireMutationAuth(request, env.DB)
  if (!context) return unauthorizedResponse()
  const ip = clientIp(request)
  const country = requestCountry(request)

  let body: PublishRequestBody = {}
  try {
    const contentType = request.headers.get('content-type') || ''
    if (contentType.includes('application/json')) {
      body = (await request.json()) as PublishRequestBody
    }
  } catch {
    // Non-JSON or empty bodies default to standard publish-all
  }

  // Handle retry_sync action
  if (body.action === 'retry_sync') {
    const nowIso = new Date().toISOString()
    const prevState = await readDeployState(env.RATE_LIMIT)
    if (prevState?.operationId) {
      await appendDeployHistory(env.RATE_LIMIT, prevState)
    }
    const operationId =
      prevState?.operationId ??
      'retry_' + Date.now().toString(36) + '_' + crypto.randomUUID().slice(0, 8)
    const previousWorkflowRunId = prevState?.workflowRunId ?? prevState?.previousWorkflowRunId
    const previousDeploymentId = prevState?.deploymentId ?? prevState?.previousDeploymentId

    const sync = await dispatchSnapshotSync(env.GITHUB_SYNC_TOKEN, {
      action: 'retry',
      operation_id: operationId,
      requested_at: nowIso,
    })
    const syncReason = dispatchSyncReason(sync)
    await recordDeployState(env.RATE_LIMIT, {
      operationId,
      status: sync.ok ? 'pending_sync' : 'sync_dispatch_failed',
      requestedAt: nowIso,
      publishedAt: prevState?.publishedAt ?? prevState?.requestedAt ?? nowIso,
      updatedAt: nowIso,
      targets: prevState?.targets,
      targetCount: prevState?.targetCount,
      targetSummary: prevState?.targetSummary,
      previousWorkflowRunId,
      previousDeploymentId,
      currentStep: sync.ok ? 3 : 2,
      failedStep: sync.ok ? undefined : 3,
      stepMessage: sync.ok
        ? 'Retrying repository snapshot sync on GitHub Actions...'
        : `Snapshot sync dispatch failed (${syncReason}).`,
      lastError: sync.ok ? undefined : syncReason,
    })
    await logAuthEvent(env.DB, sync.ok ? 'sync_dispatched' : 'sync_dispatch_failed', {
      ip,
      country,
      ok: sync.ok,
      note: `retry: ${operationId} (${syncReason})`,
    })
    return jsonResponse({
      ok: sync.ok,
      operationId,
      sync: sync.ok ? { status: 'dispatched' } : { status: 'dispatch_failed', reason: syncReason },
      deployment: { status: sync.ok ? 'pending_sync' : 'sync_dispatch_failed' },
    })
  }

  // Handle selective publishing input validation
  if (body.targets !== undefined) {
    if (!Array.isArray(body.targets)) {
      return badRequestResponse('Field "targets" must be an array of { kind, key } objects.')
    }
    if (body.targets.length === 0) {
      return badRequestResponse('At least one item must be selected to publish.')
    }
  }

  // 2 — media manifest from the deployed assets (generated at build time)
  let mediaManifest: Record<string, unknown>
  try {
    const manifestResponse = await env.ASSETS.fetch(new URL('/media-manifest.json', request.url).toString())
    if (manifestResponse.ok) {
      const manifest = (await manifestResponse.json()) as ManifestShape
      mediaManifest = manifest.media ?? {}
    } else {
      throw new Error(`manifest fetch returned ${manifestResponse.status}`)
    }
  } catch (error) {
    await logAuthEvent(env.DB, 'publish_failed', {
      ip,
      country,
      ok: false,
      note: `media manifest unavailable (${(error as Error).message.slice(0, 80)})`,
    })
    return jsonResponse({ ok: false, error: 'Media manifest unavailable — cannot validate publish.' }, 500)
  }

  // 3 — validate targets (selective or all)
  const publishNowIso = new Date().toISOString()
  let plan: Awaited<ReturnType<typeof preparePublish>>['plan']
  let statements: { sql: string; params: unknown[] }[]
  try {
    const prepared = await preparePublish(env.DB, mediaManifest, body.targets, publishNowIso)
    plan = prepared.plan
    statements = prepared.statements as { sql: string; params: unknown[] }[]
  } catch (error) {
    if (error instanceof ValidationError) {
      await logAuthEvent(env.DB, 'publish_failed', { ip, country, ok: false, note: 'validation' })
      return jsonResponse({ ok: false, error: error.message, issues: error.issues }, 400)
    }
    await logAuthEvent(env.DB, 'publish_failed', { ip, country, ok: false, note: 'prepare' })
    return jsonResponse({ ok: false, error: 'Could not prepare publish.' }, 500)
  }

  if (plan.targets.length === 0) {
    // Safe no-op — nothing to promote, no rebuild needed.
    return jsonResponse({
      ok: true,
      published: { projects: 0, profileSections: 0, links: 0 },
      deployment: { status: 'idle', note: 'No unpublished changes.' },
    })
  }

  // 4 — atomic promotion
  const counts = {
    projects: plan.targets.filter((t) => t.kind === 'project').length,
    profileSections: plan.targets.filter((t) => t.kind === 'profile-section').length,
    links: plan.targets.filter((t) => t.kind === 'link').length,
  }
  try {
    await env.DB.batch(
      statements.map((s) => env.DB.prepare(s.sql).bind(...s.params))
    )
  } catch (error) {
    await logAuthEvent(env.DB, 'publish_failed', {
      ip,
      country,
      ok: false,
      note: `batch: ${(error as Error).message.slice(0, 80)}`,
    })
    return jsonResponse({ ok: false, error: 'Publish transaction failed — nothing was published.' }, 500)
  }

  await logAuthEvent(env.DB, 'publish_succeeded', {
    ip,
    country,
    ok: true,
    note: `${counts.projects}p/${counts.profileSections}s/${counts.links}l`,
  })

  // 5 — repository synchronization dispatch with unique operation ID
  const operationId = 'pub_' + Date.now().toString(36) + '_' + crypto.randomUUID().slice(0, 8)
  const targetSummary = `${counts.projects} projects, ${counts.profileSections} profile sections, ${counts.links} links`
  const stateTargets = plan.targets.map((t) => ({
    kind: t.kind,
    key: t.key,
    changeType: t.record.state === 'draft' ? ('new' as const) : ('updated' as const),
  }))

  const prevState = await readDeployState(env.RATE_LIMIT)
  if (prevState?.operationId) {
    await appendDeployHistory(env.RATE_LIMIT, prevState)
  }
  const previousWorkflowRunId = prevState?.workflowRunId ?? prevState?.previousWorkflowRunId
  const previousDeploymentId = prevState?.deploymentId ?? prevState?.previousDeploymentId

  const sync = await dispatchSnapshotSync(env.GITHUB_SYNC_TOKEN, {
    operation_id: operationId,
    targets_count: plan.targets.length,
    summary: targetSummary,
  })
  const syncReason = dispatchSyncReason(sync)
  const stateRecordedAt = new Date().toISOString()

  await recordDeployState(env.RATE_LIMIT, {
    operationId,
    status: sync.ok ? 'pending_sync' : 'sync_dispatch_failed',
    requestedAt: stateRecordedAt,
    publishedAt: publishNowIso,
    updatedAt: stateRecordedAt,
    targetCount: plan.targets.length,
    targetSummary,
    targets: stateTargets,
    previousWorkflowRunId,
    previousDeploymentId,
    currentStep: sync.ok ? 3 : 2,
    failedStep: sync.ok ? undefined : 3,
    stepMessage: sync.ok
      ? 'Selected records promoted to database. Snapshot sync dispatched to GitHub...'
      : 'Selected records promoted to database, but GitHub repository sync dispatch failed.',
    lastError: sync.ok ? undefined : syncReason,
  })

  await logAuthEvent(env.DB, sync.ok ? 'sync_dispatched' : 'sync_dispatch_failed', {
    ip,
    country,
    ok: sync.ok,
    note: `${operationId} (${syncReason})`,
  })

  if (!sync.ok && syncReason !== 'not_configured') {
    await createNotification(env.DB, {
      type: 'sync',
      severity: 'warning',
      title: 'Snapshot sync dispatch failed',
      message: `Content was published to D1, but automatic GitHub repository sync dispatch failed (${syncReason}). Rebuild remains pending.`,
      metadata: { reason: syncReason, operationId },
      expiresAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
    }).catch(() => {})
  }

  return jsonResponse({
    ok: true,
    operationId,
    published: counts,
    targets: stateTargets,
    deployment: sync.ok
      ? { status: 'pending_sync' }
      : { status: 'pending_sync', reason: 'sync_dispatch_failed' },
    sync: sync.ok
      ? { status: 'dispatched' }
      : {
          status: 'dispatch_failed',
          reason: syncReason,
          ...(sync.diagnostics ?? {}),
        },
  })
}
