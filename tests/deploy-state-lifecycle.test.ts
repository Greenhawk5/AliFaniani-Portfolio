/**
 * Comprehensive lifecycle, verification, concurrency, and recovery tests for
 * the Selective Publishing Deployment Status state machine.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearInterceptors,
  FakeD1Database,
  FakeKV,
  installFetchStub,
  interceptFetch,
  makeContext,
  makeEnv,
  postJson,
  turnstileHandler,
  type TestEnv,
} from './helpers'
import { onRequestPost as loginHandler } from '../functions/api/admin/login'
import { onRequestPost as publishHandler } from '../functions/api/admin/publish'
import { onRequestGet as deployStateHandler } from '../functions/api/admin/deploy-state'
import {
  canTransitionDeployState,
  DEPLOY_HISTORY_KEY,
  DEPLOY_STATE_KEY,
  readDeployHistory,
  recordDeployStateIfCurrent,
  type DeployState,
} from '../functions/lib/deploy-state'
import { resetBurstLimiterForTests } from '../functions/lib/rate-limit'

let db: FakeD1Database
let kv: FakeKV
let env: TestEnv & {
  GITHUB_SYNC_TOKEN?: string
  CLOUDFLARE_API_TOKEN?: string
  CLOUDFLARE_ACCOUNT_ID?: string
  CLOUDFLARE_PAGES_PROJECT_NAME?: string
  ASSETS: Fetcher
}

const MANIFEST = {
  media: {
    '/media/project/test-project/banner.webp': { width: 100, height: 50 },
    '/media/project/test-project/a.webp': { width: 100, height: 50 },
  },
}

const PROJECT = {
  slug: 'test-project',
  title: 'Test Project',
  subtitle: 'A test',
  shortDescription: 'Short',
  overview: 'Overview text',
  category: 'Test',
  year: 2026,
  banner: '/media/project/test-project/banner.webp',
  screenshots: [{ src: '/media/project/test-project/a.webp', caption: 'A' }],
  technologies: ['X'],
  techGroups: [{ label: 'L', items: ['X'] }],
  features: ['F'],
  architecture: ['Ar'],
  repository: 'https://github.com/x/y',
}

function makeAssets(meta?: Record<string, unknown> | null): Fetcher {
  return {
    fetch: async (input: string | URL) => {
      const url = String(input)
      if (url.includes('media-manifest.json')) {
        return new Response(JSON.stringify(MANIFEST), { status: 200 })
      }
      if (url.includes('_content_meta.json')) {
        if (!meta) return new Response('not found', { status: 404 })
        return new Response(JSON.stringify(meta), { status: 200 })
      }
      return new Response('not found', { status: 404 })
    },
  } as unknown as Fetcher
}

function seedPublished(slug: string, draftTitle?: string) {
  db.tables.content ??= []
  db.tables.content.push({
    id: `project:${slug}`,
    kind: 'project',
    key: slug,
    data: JSON.stringify({ ...PROJECT, slug }),
    sort_order: 30,
    state: 'published',
    version: 1,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    published_at: '2026-01-01T00:00:00.000Z',
    draft_data: draftTitle ? JSON.stringify({ ...PROJECT, slug, title: draftTitle }) : null,
    draft_updated_at: draftTitle ? '2026-11-22T10:00:00.000Z' : null,
    draft_sort_order: null,
  })
}

async function loginCtx(ip = '203.0.113.95') {
  interceptFetch(turnstileHandler(true))
  const response = await loginHandler(
    makeContext(
      postJson(
        '/api/admin/login',
        { password: 'test-admin-password-correct', turnstileToken: 'tok' },
        {},
        ip
      ),
      env
    )
  )
  const cookies = response.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ')
  const csrf = ((await response.json()) as { csrfToken: string }).csrfToken
  return { cookies, csrf }
}

async function pollDeployState(cookies: string, targetEnv = env): Promise<DeployState & { status: string | null }> {
  const req = new Request('https://alifaniani.ir/api/admin/deploy-state', {
    headers: { Cookie: cookies },
  })
  const res = await deployStateHandler(makeContext(req, targetEnv))
  expect(res.status).toBe(200)
  return (await res.json()) as DeployState & { status: string | null }
}

beforeEach(() => {
  resetBurstLimiterForTests()
  db = new FakeD1Database()
  kv = new FakeKV()
  env = {
    ...makeEnv(db, kv),
    GITHUB_SYNC_TOKEN: 'test-sync-token',
    ASSETS: makeAssets(null),
  }
  installFetchStub()
})

afterEach(() => {
  clearInterceptors()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Deployment Status Lifecycle & Verification', () => {
  it('progresses reliably through pending_sync → github_syncing → deployment_queued → building → deploying → deployed', async () => {
    seedPublished('proj-alpha', 'Alpha Updated')
    let phase: 'syncing' | 'pages_queued' | 'pages_building' | 'pages_deploying' | 'pages_live' = 'syncing'
    let capturedOpId = ''

    interceptFetch((url) => {
      if (url.includes('/dispatches')) return new Response(null, { status: 204 })
      if (url.includes('/actions/workflows/cms-snapshot-sync.yml/runs')) {
        const now = new Date().toISOString()
        if (phase === 'syncing') {
          return new Response(
            JSON.stringify({
              workflow_runs: [
                {
                  id: 5001,
                  status: 'in_progress',
                  conclusion: null,
                  head_sha: 'pre_sync_sha_111',
                  html_url: 'https://github.com/Greenhawk5/AliFaniani-Portfolio/actions/runs/5001',
                  created_at: now,
                  updated_at: now,
                },
              ],
            }),
            { status: 200 }
          )
        }
        return new Response(
          JSON.stringify({
            workflow_runs: [
              {
                id: 5001,
                status: 'completed',
                conclusion: 'success',
                head_sha: 'pre_sync_sha_111',
                html_url: 'https://github.com/Greenhawk5/AliFaniani-Portfolio/actions/runs/5001',
                created_at: now,
                updated_at: now,
              },
            ],
          }),
          { status: 200 }
        )
      }
      if (url.includes('/commits?sha=main')) {
        return new Response(
          JSON.stringify([
            {
              sha: 'sync_commit_sha_222',
              author: { login: 'github-actions[bot]' },
              commit: {
                message: `chore: sync generated CMS snapshot from production D1 (${capturedOpId}) [CI Skip]`,
                committer: { date: new Date().toISOString() },
              },
            },
          ]),
          { status: 200 }
        )
      }
      if (url.includes('/commits/sync_commit_sha_222/check-runs')) {
        const now = new Date().toISOString()
        const payload =
          phase === 'pages_queued'
            ? { status: 'queued', conclusion: null, output: { title: null, summary: null } }
            : phase === 'pages_building'
              ? { status: 'in_progress', conclusion: null, output: { title: 'Building application', summary: null } }
              : phase === 'pages_deploying'
                ? { status: 'in_progress', conclusion: null, output: { title: 'Deploying to edge', summary: null } }
                : { status: 'completed', conclusion: 'success', completed_at: now, output: { title: 'Deployed successfully', summary: null } }

        return new Response(
          JSON.stringify({
            check_runs: [
              {
                id: 9001,
                name: 'Cloudflare Pages',
                external_id: 'cf-deploy-9001',
                details_url: 'https://dash.cloudflare.com/pages/view/alifaniani/cf-deploy-9001',
                started_at: now,
                ...payload,
              },
            ],
          }),
          { status: 200 }
        )
      }
      return turnstileHandler(true)(url)
    })

    const { cookies, csrf } = await loginCtx()
    const pubRes = await publishHandler(
      makeContext(
        postJson(
          '/api/admin/publish',
          { targets: [{ kind: 'project', key: 'proj-alpha' }] },
          { Cookie: cookies, 'X-CSRF-Token': csrf },
          '203.0.113.95'
        ),
        env
      )
    )
    const pubBody = (await pubRes.json()) as { operationId: string }
    capturedOpId = pubBody.operationId

    // 1. GitHub Actions running
    let state = await pollDeployState(cookies)
    expect(state.status).toBe('github_syncing')
    expect(state.currentStep).toBe(3)

    // 2. GitHub Actions completed + Pages queued (NEVER prematurely 'deployed')
    phase = 'pages_queued'
    state = await pollDeployState(cookies)
    expect(state.status).toBe('deployment_queued')
    expect(state.currentStep).toBe(4)
    expect(state.commitSha).toBe('sync_commit_sha_222')
    expect(state.completedAt).toBeUndefined()

    // 3. Cloudflare Pages building
    phase = 'pages_building'
    state = await pollDeployState(cookies)
    expect(state.status).toBe('building')
    expect(state.currentStep).toBe(4)
    expect(state.deploymentId).toBe('cf-deploy-9001')

    // 4. Cloudflare Pages deploying
    phase = 'pages_deploying'
    state = await pollDeployState(cookies)
    expect(state.status).toBe('deploying')
    expect(state.currentStep).toBe(4)

    // 5. Cloudflare Pages verified live
    phase = 'pages_live'
    state = await pollDeployState(cookies)
    expect(state.status).toBe('deployed')
    expect(state.currentStep).toBe(5)
    expect(state.completedAt).toBeTruthy()
    expect(state.verifiedSource).toBe('github_check_run')
    expect(state.deploymentUrl).toContain('cf-deploy-9001')

    // Terminal state archived to deploy history
    const history = await readDeployHistory(kv)
    expect(history).toHaveLength(1)
    expect(history[0].operationId).toBe(capturedOpId)
    expect(history[0].status).toBe('deployed')
  })

  it('heals a legacy KV state stuck on deployment_queued (pre-sync commit SHA + premature completedAt)', async () => {
    const requestedAt = '2026-11-22T18:27:42.979Z'
    await kv.put(
      DEPLOY_STATE_KEY,
      JSON.stringify({
        operationId: 'pub_mws66603_3be4c4e6',
        status: 'deployment_queued',
        requestedAt,
        completedAt: '2026-11-22T18:28:15Z',
        commitSha: '8ae4082348c8de1a0edb0cd9628a9aecf879eecd',
        currentStep: 4,
        stepMessage: 'Snapshot committed and Cloudflare Pages deployment queued.',
        workflowRunUrl: 'https://github.com/Greenhawk5/AliFaniani-Portfolio/actions/runs/45055217981',
      })
    )

    interceptFetch((url) => {
      if (url.includes('/commits?sha=main')) {
        return new Response(
          JSON.stringify([
            {
              sha: 'a0db91969f68ce98d63dc16b000c41a53c4e4bc4',
              author: { login: 'github-actions[bot]' },
              commit: {
                message: 'chore: sync generated CMS snapshot from production D1 (pub_mws66603_3be4c4e6) [CI Skip]',
                committer: { date: '2026-11-22T18:28:09Z' },
              },
            },
          ]),
          { status: 200 }
        )
      }
      if (url.includes('/commits/a0db91969f68ce98d63dc16b000c41a53c4e4bc4/check-runs')) {
        return new Response(
          JSON.stringify({
            check_runs: [
              {
                id: 137309331662,
                name: 'Cloudflare Pages',
                external_id: '206d92c5-763f-4651-8295-516f5762cde1',
                details_url: 'https://dash.cloudflare.com/?to=/cb7541e6/pages/view/alifaniani/206d92c5',
                status: 'completed',
                conclusion: 'success',
                started_at: '2026-11-22T18:29:34Z',
                completed_at: '2026-11-22T18:29:34Z',
                output: { title: 'Deployed successfully', summary: null },
              },
            ],
          }),
          { status: 200 }
        )
      }
      return turnstileHandler(true)(url)
    })

    const { cookies } = await loginCtx()
    const state = await pollDeployState(cookies)

    expect(state.status).toBe('deployed')
    expect(state.currentStep).toBe(5)
    expect(state.commitSha).toBe('a0db91969f68ce98d63dc16b000c41a53c4e4bc4')
    expect(state.preSyncCommitSha).toBe('8ae4082348c8de1a0edb0cd9628a9aecf879eecd')
    expect(state.deploymentId).toBe('206d92c5-763f-4651-8295-516f5762cde1')
    expect(state.completedAt).toBe('2026-11-22T18:29:34Z')
    expect(state.verifiedSource).toBe('github_check_run')
  })

  it('retries unauthenticated when GITHUB_SYNC_TOKEN gets 403 on public /check-runs', async () => {
    const now = new Date().toISOString()
    await kv.put(
      DEPLOY_STATE_KEY,
      JSON.stringify({
        operationId: 'pub_403_fallback',
        status: 'deployment_queued',
        requestedAt: now,
        commitSha: 'sync_sha_403',
        syncCommitResolved: true,
        currentStep: 4,
      })
    )

    interceptFetch((url, init) => {
      if (url.includes('/check-runs')) {
        const headers = new Headers(init?.headers)
        if (headers.get('Authorization')) {
          return new Response(JSON.stringify({ message: 'Resource not accessible by personal access token' }), {
            status: 403,
          })
        }
        return new Response(
          JSON.stringify({
            check_runs: [
              {
                id: 777,
                name: 'Cloudflare Pages',
                external_id: 'dep_777',
                status: 'completed',
                conclusion: 'success',
                started_at: now,
                completed_at: now,
                output: { title: 'Deployed successfully', summary: null },
              },
            ],
          }),
          { status: 200 }
        )
      }
      return turnstileHandler(true)(url)
    })

    const { cookies } = await loginCtx()
    const state = await pollDeployState(cookies)
    expect(state.status).toBe('deployed')
    expect(state.verifiedSource).toBe('github_check_run')
  })

  it('reports GitHub Actions failure / cancellation at step 3 without hanging', async () => {
    const now = new Date().toISOString()
    await kv.put(
      DEPLOY_STATE_KEY,
      JSON.stringify({
        operationId: 'pub_gh_cancel',
        status: 'github_syncing',
        requestedAt: now,
        currentStep: 3,
      })
    )

    interceptFetch((url) => {
      if (url.includes('/actions/workflows/cms-snapshot-sync.yml/runs')) {
        return new Response(
          JSON.stringify({
            workflow_runs: [
              {
                id: 5502,
                status: 'completed',
                conclusion: 'cancelled',
                head_sha: 'abc123',
                html_url: 'https://github.com/Greenhawk5/AliFaniani-Portfolio/actions/runs/5502',
                created_at: now,
                updated_at: now,
              },
            ],
          }),
          { status: 200 }
        )
      }
      return turnstileHandler(true)(url)
    })

    const { cookies } = await loginCtx()
    const state = await pollDeployState(cookies)
    expect(state.status).toBe('failed')
    expect(state.failedStep).toBe(3)
    expect(state.lastError).toContain('cancelled')
    expect(state.completedAt).toBeTruthy()
  })

  it('reports Cloudflare Pages build failure at step 4 cleanly', async () => {
    const now = new Date().toISOString()
    await kv.put(
      DEPLOY_STATE_KEY,
      JSON.stringify({
        operationId: 'pub_pages_fail',
        status: 'deployment_queued',
        requestedAt: now,
        commitSha: 'sync_fail_sha',
        syncCommitResolved: true,
        currentStep: 4,
      })
    )

    interceptFetch((url) => {
      if (url.includes('/commits/sync_fail_sha/check-runs')) {
        return new Response(
          JSON.stringify({
            check_runs: [
              {
                id: 888,
                name: 'Cloudflare Pages',
                external_id: 'dep_fail_888',
                details_url: 'https://dash.cloudflare.com/pages/view/alifaniani/dep_fail_888',
                status: 'completed',
                conclusion: 'failure',
                started_at: now,
                completed_at: now,
                output: { title: 'Failed building application', summary: null },
              },
            ],
          }),
          { status: 200 }
        )
      }
      return turnstileHandler(true)(url)
    })

    const { cookies } = await loginCtx()
    const state = await pollDeployState(cookies)
    expect(state.status).toBe('failed')
    expect(state.failedStep).toBe(4)
    expect(state.lastError).toContain('Failed building application')
    expect(state.completedAt).toBeTruthy()
  })

  it('verifies deployment via Cloudflare Pages API when credentials are configured', async () => {
    const now = new Date().toISOString()
    env.CLOUDFLARE_API_TOKEN = 'cf_secret_token'
    env.CLOUDFLARE_ACCOUNT_ID = 'acct_123'
    env.CLOUDFLARE_PAGES_PROJECT_NAME = 'alifaniani'

    await kv.put(
      DEPLOY_STATE_KEY,
      JSON.stringify({
        operationId: 'pub_cf_api',
        status: 'deployment_queued',
        requestedAt: now,
        commitSha: 'cf_commit_sha',
        syncCommitResolved: true,
        currentStep: 4,
      })
    )

    let stageName = 'build'
    let stageStatus = 'active'

    interceptFetch((url, init) => {
      if (url.includes('api.cloudflare.com/client/v4/accounts/acct_123/pages/projects/alifaniani/deployments')) {
        expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer cf_secret_token')
        return new Response(
          JSON.stringify({
            success: true,
            result: [
              {
                id: 'cf_api_dep_1',
                url: 'https://cf-api-dep-1.alifaniani.pages.dev',
                environment: 'production',
                created_on: now,
                deployment_trigger: { metadata: { commit_hash: 'cf_commit_sha' } },
                latest_stage: {
                  name: stageName,
                  status: stageStatus,
                  ended_on: stageStatus === 'success' ? now : null,
                },
              },
            ],
          }),
          { status: 200 }
        )
      }
      return turnstileHandler(true)(url)
    })

    const { cookies } = await loginCtx()

    let state = await pollDeployState(cookies)
    expect(state.status).toBe('building')
    expect(state.deploymentId).toBe('cf_api_dep_1')

    stageName = 'deploy'
    stageStatus = 'active'
    state = await pollDeployState(cookies)
    expect(state.status).toBe('deploying')

    stageName = 'deploy'
    stageStatus = 'success'
    state = await pollDeployState(cookies)
    expect(state.status).toBe('deployed')
    expect(state.currentStep).toBe(5)
    expect(state.verifiedSource).toBe('cloudflare_api')
  })

  it('verifies via live edge _content_meta.json fallback when check-run is absent and rejects stale builds', async () => {
    const t0 = Date.now()
    const publishedAt = new Date(t0 - 20_000).toISOString()
    const syncCompletedAt = new Date(t0).toISOString()
    const staleBuiltAt = new Date(t0 - 60_000).toISOString()
    const freshBuiltAt = new Date(t0 + 15_000).toISOString()

    await kv.put(
      DEPLOY_STATE_KEY,
      JSON.stringify({
        operationId: 'pub_live_meta',
        status: 'deployment_queued',
        requestedAt: syncCompletedAt,
        publishedAt,
        syncCompletedAt,
        commitSha: 'meta_commit_sha',
        syncCommitResolved: true,
        currentStep: 4,
      })
    )

    interceptFetch((url) => {
      if (url.includes('/check-runs')) {
        return new Response(JSON.stringify({ check_runs: [] }), { status: 200 })
      }
      return turnstileHandler(true)(url)
    })

    const { cookies } = await loginCtx()

    // Stale edge build from before syncCompletedAt must NOT falsely mark deployed
    env.ASSETS = makeAssets({
      schemaVersion: 1,
      staticRoutes: ['/'],
      projectSlugs: ['test-project'],
      snapshotExportedAt: publishedAt,
      builtAt: staleBuiltAt,
      commitSha: 'meta_commit_sha',
    })
    let state = await pollDeployState(cookies)
    expect(state.status).toBe('deployment_queued')

    // Fresh live build after syncCompletedAt verifies live
    env.ASSETS = makeAssets({
      schemaVersion: 1,
      staticRoutes: ['/'],
      projectSlugs: ['test-project'],
      snapshotExportedAt: publishedAt,
      builtAt: freshBuiltAt,
      commitSha: 'meta_commit_sha',
    })
    state = await pollDeployState(cookies)
    expect(state.status).toBe('deployed')
    expect(state.verifiedSource).toBe('live_assets')
    expect(state.completedAt).toBe(freshBuiltAt)
  })

  it('preserves KV state across temporary API/network errors and page refresh', async () => {
    const now = new Date().toISOString()
    await kv.put(
      DEPLOY_STATE_KEY,
      JSON.stringify({
        operationId: 'pub_network_resilient',
        status: 'building',
        requestedAt: now,
        commitSha: 'sha_resilient',
        syncCommitResolved: true,
        deploymentId: 'dep_resilient',
        currentStep: 4,
        stepMessage: 'Cloudflare Pages is building the production bundle...',
      })
    )

    interceptFetch((url) => {
      if (url.includes('/check-runs')) {
        throw new Error('upstream network timeout')
      }
      return turnstileHandler(true)(url)
    })

    const { cookies } = await loginCtx()
    const state = await pollDeployState(cookies)
    expect(state.status).toBe('building')
    expect(state.operationId).toBe('pub_network_resilient')
    expect(state.deploymentId).toBe('dep_resilient')
  })

  it('isolates consecutive publish operations so older runs/deployments cannot overwrite newer ones', async () => {
    seedPublished('proj-first', 'First')
    seedPublished('proj-second', 'Second')

    // Previous operation finished with run 100 and deployment dep_100
    await kv.put(
      DEPLOY_STATE_KEY,
      JSON.stringify({
        operationId: 'pub_old_op',
        status: 'deployed',
        requestedAt: new Date(Date.now() - 5_000).toISOString(),
        completedAt: new Date(Date.now() - 1_000).toISOString(),
        workflowRunId: 100,
        deploymentId: 'dep_100',
        currentStep: 5,
      })
    )

    interceptFetch((url) => {
      if (url.includes('/dispatches')) return new Response(null, { status: 204 })
      if (url.includes('/actions/workflows/cms-snapshot-sync.yml/runs')) {
        // GitHub still only shows old run #100 (completed moments ago within clock window)
        return new Response(
          JSON.stringify({
            workflow_runs: [
              {
                id: 100,
                status: 'completed',
                conclusion: 'success',
                head_sha: 'old_sha',
                html_url: 'https://github.com/Greenhawk5/AliFaniani-Portfolio/actions/runs/100',
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              },
            ],
          }),
          { status: 200 }
        )
      }
      return turnstileHandler(true)(url)
    })

    const { cookies, csrf } = await loginCtx()
    const pubRes = await publishHandler(
      makeContext(
        postJson(
          '/api/admin/publish',
          { targets: [{ kind: 'project', key: 'proj-second' }] },
          { Cookie: cookies, 'X-CSRF-Token': csrf },
          '203.0.113.95'
        ),
        env
      )
    )
    const { operationId: newOpId } = (await pubRes.json()) as { operationId: string }

    // Old operation was archived in history
    const history = await readDeployHistory(kv)
    expect(history.some((h) => h.operationId === 'pub_old_op')).toBe(true)

    // Poll while GitHub only returns old run #100 -> must stay pending_sync!
    const state = await pollDeployState(cookies)
    expect(state.operationId).toBe(newOpId)
    expect(state.status).toBe('pending_sync')
    expect(state.previousWorkflowRunId).toBe(100)
    expect(state.previousDeploymentId).toBe('dep_100')
  })

  it('prevents concurrent out-of-order status writes and rejects monotonic regressions', async () => {
    const newerState: DeployState = {
      operationId: 'pub_newer',
      status: 'pending_sync',
      requestedAt: new Date().toISOString(),
      currentStep: 3,
    }
    await kv.put(DEPLOY_STATE_KEY, JSON.stringify(newerState))

    const staleUpdate: DeployState = {
      operationId: 'pub_older',
      status: 'deployed',
      requestedAt: new Date(Date.now() - 60_000).toISOString(),
      completedAt: new Date().toISOString(),
      currentStep: 5,
    }

    const raceResult = await recordDeployStateIfCurrent(kv, 'pub_older', staleUpdate)
    expect(raceResult.written).toBe(false)
    expect(raceResult.state.operationId).toBe('pub_newer')
    expect(raceResult.state.status).toBe('pending_sync')

    // Monotonic rank guard rejects regressing deployed -> building for same op
    expect(
      canTransitionDeployState(
        { operationId: 'pub_x', status: 'deployed', requestedAt: 't' },
        { operationId: 'pub_x', status: 'building', requestedAt: 't' }
      )
    ).toBe(false)
    expect(
      canTransitionDeployState(
        { operationId: 'pub_x', status: 'building', requestedAt: 't' },
        { operationId: 'pub_x', status: 'deployment_queued', requestedAt: 't' }
      )
    ).toBe(false)
  })

  it('is idempotent across repeated terminal polls and does not extend idle session timeout (isProbe)', async () => {
    await kv.put(
      DEPLOY_STATE_KEY,
      JSON.stringify({
        operationId: 'pub_done',
        status: 'deployed',
        requestedAt: '2026-11-22T18:27:42.000Z',
        completedAt: '2026-11-22T18:29:34.000Z',
        currentStep: 5,
      })
    )

    const { cookies } = await loginCtx()
    const sessions = db.sessionRows()
    const initialLastUsed = sessions[0].last_used_at

    const putSpy = vi.spyOn(kv, 'put')
    const s1 = await pollDeployState(cookies)
    const s2 = await pollDeployState(cookies)
    expect(s1.status).toBe('deployed')
    expect(s2.status).toBe('deployed')
    expect(putSpy).not.toHaveBeenCalled()
    expect(sessions[0].last_used_at).toBe(initialLastUsed)
  })

  it('transitions timed-out deployments honestly to failed instead of hanging forever', async () => {
    const expiredStart = new Date(Date.now() - 25 * 60_000).toISOString()
    await kv.put(
      DEPLOY_STATE_KEY,
      JSON.stringify({
        operationId: 'pub_timeout',
        status: 'deployment_queued',
        requestedAt: expiredStart,
        syncCompletedAt: expiredStart,
        commitSha: 'timeout_sha',
        syncCommitResolved: true,
        currentStep: 4,
      })
    )

    interceptFetch((url) => {
      if (url.includes('/check-runs')) {
        return new Response(JSON.stringify({ check_runs: [] }), { status: 200 })
      }
      return turnstileHandler(true)(url)
    })

    const { cookies } = await loginCtx()
    const state = await pollDeployState(cookies)
    expect(state.status).toBe('failed')
    expect(state.failedStep).toBe(4)
    expect(state.lastError).toContain('timed out')
    expect(state.completedAt).toBeTruthy()
  })

  it('retry_sync preserves operationId and targets while clearing prior failure state', async () => {
    await kv.put(
      DEPLOY_STATE_KEY,
      JSON.stringify({
        operationId: 'pub_orig_op',
        status: 'failed',
        requestedAt: '2026-11-22T18:00:00.000Z',
        publishedAt: '2026-11-22T18:00:00.000Z',
        completedAt: '2026-11-22T18:05:00.000Z',
        workflowRunId: 333,
        deploymentId: 'dep_333',
        failedStep: 4,
        lastError: 'Build timed out',
        targets: [{ kind: 'project', key: 'proj-alpha', changeType: 'updated' }],
        targetCount: 1,
        targetSummary: '1 projects, 0 profile sections, 0 links',
      })
    )

    interceptFetch((url) => {
      if (url.includes('/dispatches')) return new Response(null, { status: 204 })
      return turnstileHandler(true)(url)
    })

    const { cookies, csrf } = await loginCtx()
    const res = await publishHandler(
      makeContext(
        postJson(
          '/api/admin/publish',
          { action: 'retry_sync' },
          { Cookie: cookies, 'X-CSRF-Token': csrf },
          '203.0.113.95'
        ),
        env
      )
    )
    expect(res.status).toBe(200)
    const persisted = JSON.parse(kv.store.get(DEPLOY_STATE_KEY)!) as DeployState
    expect(persisted.operationId).toBe('pub_orig_op')
    expect(persisted.status).toBe('pending_sync')
    expect(persisted.previousWorkflowRunId).toBe(333)
    expect(persisted.previousDeploymentId).toBe('dep_333')
    expect(persisted.completedAt).toBeUndefined()
    expect(persisted.lastError).toBeUndefined()
    expect(persisted.targets).toHaveLength(1)
    expect(persisted.publishedAt).toBe('2026-11-22T18:00:00.000Z')
    expect(kv.store.has(DEPLOY_HISTORY_KEY)).toBe(true)
  })
})

