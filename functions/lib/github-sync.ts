/**
 * GitHub repository synchronization dispatch (v2.0.0).
 *
 * After a successful publish + deploy-hook trigger, the publish endpoint
 * dispatches a `repository_dispatch` event so a GitHub Actions workflow can
 * mirror the generated repository files (content.json, sitemap.xml) from the
 * just-published D1 state. Dispatch failure is non-fatal and never blocks or
 * rolls back the D1 publish — production does not depend on synchronization.
 *
 * The workflow reads production D1 itself at execution time (never a payload
 * copy), so concurrent publishes cannot write stale state: D1 is read fresh
 * on every run.
 *
 * Security:
 *   - GITHUB_SYNC_TOKEN is read from the environment only (a fine-grained
 *     PAT limited to this repository with Contents: Read/Write).
 *   - Never printed, never logged, never returned in responses.
 *   - Diagnostics expose only non-sensitive GitHub error fields: the HTTP
 *     status, GitHub's own `message` and `documentation_url` (from the JSON
 *     error body), and the `X-Accepted-GitHub-Permissions` header. The raw
 *     response body, request headers, and the token are never returned.
 */

export type DispatchStatus =
  | 'ok'
  | 'not_configured'
  | 'network_error'
  | 'http_error'
  | 'invalid_response'

export interface DispatchDiagnostics {
  /** GitHub's own error message from the JSON body (e.g. "Resource not
   * accessible by personal access token"). */
  message?: string
  /** GitHub docs URL from the JSON body, when present. */
  documentationUrl?: string
  /** X-Accepted-GitHub-Permissions header — the permissions the endpoint
   * requires, e.g. "contents=write". */
  acceptedPermissions?: string
  /** HTTP statusText, when the JSON body is absent. */
  statusText?: string
}

export interface DispatchResult {
  ok: boolean
  category: DispatchStatus
  status?: number
  /** Sanitized diagnostics — populated only for non-204 HTTP responses. */
  diagnostics?: DispatchDiagnostics
}

/** Upper bound on how much of the error body we ever read. */
const MAX_BODY_BYTES = 2048

/** Extracts ONLY whitelisted, non-sensitive fields from a GitHub error
 * response. JSON bodies are parsed for `message`/`documentation_url`;
 * non-JSON bodies fall back to statusText. Nothing else is read, and the
 * body is never returned verbatim. */
async function extractDiagnostics(response: Response): Promise<DispatchDiagnostics> {
  const diagnostics: DispatchDiagnostics = {}
  try {
    const text = (await response.text()).slice(0, MAX_BODY_BYTES)
    try {
      const json = JSON.parse(text) as { message?: unknown; documentation_url?: unknown }
      if (typeof json.message === 'string') diagnostics.message = json.message.slice(0, 200)
      if (typeof json.documentation_url === 'string') {
        diagnostics.documentationUrl = json.documentation_url.slice(0, 200)
      }
    } catch {
      diagnostics.statusText = response.statusText.slice(0, 120) || undefined
    }
  } catch {
    // body unreadable — leave diagnostics empty
  }
  const accepted = response.headers.get('X-Accepted-GitHub-Permissions')
  if (accepted) diagnostics.acceptedPermissions = accepted.slice(0, 120)
  return diagnostics
}

/** Safe, loggable diagnostic for a dispatch result. Folds the HTTP status
 * into the failure category (`github_http_401`, `github_http_403`, …) so the
 * admin response and audit log pinpoint the GitHub failure. Never exposes
 * the token, request headers, or the response body — only the status code,
 * which carries no secret material. */
export function dispatchSyncReason(result: DispatchResult): string {
  if (result.category === 'http_error' && typeof result.status === 'number') {
    return `github_http_${result.status}`
  }
  return result.category
}

const REPO_OWNER = 'Greenhawk5'
const REPO_NAME = 'AliFaniani-Portfolio'
const EVENT_TYPE = 'cms-snapshot-sync'
const DEFAULT_PAGES_PROJECT = 'alifaniani'
const API_TIMEOUT_MS = 8_000
const TIMESTAMP_SKEW_MS = 15_000
const OP_COMMIT_SKEW_MS = 60_000

export interface WorkflowRunInfo {
  id: number
  status: 'queued' | 'in_progress' | 'completed' | string
  conclusion:
    | 'success'
    | 'failure'
    | 'cancelled'
    | 'timed_out'
    | 'startup_failure'
    | 'action_required'
    | 'stale'
    | 'neutral'
    | string
    | null
  headSha: string
  htmlUrl: string
  createdAt: string
  updatedAt: string
}

export interface SnapshotCommitInfo {
  sha: string
  committedAt: string
  message: string
}

export interface PagesCheckRunInfo {
  id: number
  deploymentId?: string
  status: 'queued' | 'in_progress' | 'completed' | string
  conclusion: string | null
  title?: string
  summary?: string
  detailsUrl?: string
  startedAt?: string
  completedAt?: string
}

export interface CloudflarePagesDeployStatus {
  phase: 'deployment_queued' | 'building' | 'deploying' | 'deployed' | 'failed'
  deploymentId: string
  deploymentUrl?: string
  commitSha?: string
  createdOn?: string
  completedAt?: string
  errorMessage?: string
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = API_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function fetchGitHubJson<T>(url: string, token?: string): Promise<T | null> {
  const baseHeaders: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'alifaniani-portfolio-cms-sync',
  }

  try {
    const headers = token
      ? { ...baseHeaders, Authorization: `Bearer ${token}` }
      : baseHeaders
    let response = await fetchWithTimeout(url, { headers })

    // A least-privilege fine-grained PAT (contents:write only) can receive 401/403
    // on public read endpoints like /check-runs or /actions/runs; retry unauthenticated.
    if (token && (response.status === 401 || response.status === 403)) {
      response = await fetchWithTimeout(url, { headers: baseHeaders })
    }

    if (!response.ok) return null
    return (await response.json()) as T
  } catch {
    return null
  }
}

export async function dispatchSnapshotSync(
  token: string | undefined,
  clientPayload?: Record<string, unknown>
): Promise<DispatchResult> {
  if (!token) return { ok: false, category: 'not_configured' }
  try {
    const response = await fetchWithTimeout(
      `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/dispatches`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'Content-Type': 'application/json',
          // GitHub rejects API requests without a User-Agent with 403 —
          // and Workers' fetch does not attach a default one.
          'User-Agent': 'alifaniani-portfolio-cms-sync',
        },
        body: JSON.stringify({
          event_type: EVENT_TYPE,
          client_payload: clientPayload ?? {},
        }),
      }
    )
    if (response.status === 204) return { ok: true, category: 'ok', status: 204 }
    return {
      ok: false,
      category: 'http_error',
      status: response.status,
      diagnostics: await extractDiagnostics(response),
    }
  } catch {
    return { ok: false, category: 'network_error' }
  }
}

interface RawWorkflowRun {
  id: number
  status: string
  conclusion: string | null
  head_sha?: string
  html_url?: string
  created_at?: string
  updated_at?: string
}

function mapWorkflowRun(run: RawWorkflowRun): WorkflowRunInfo {
  return {
    id: run.id,
    status: run.status,
    conclusion: run.conclusion,
    headSha: run.head_sha ?? '',
    htmlUrl: run.html_url ?? '',
    createdAt: run.created_at ?? '',
    updatedAt: run.updated_at ?? '',
  }
}

/** Queries GitHub Actions API for the latest status of the cms-snapshot-sync workflow. */
export async function getLatestSnapshotWorkflowRun(
  token?: string
): Promise<WorkflowRunInfo | null> {
  const data = await fetchGitHubJson<{ workflow_runs?: RawWorkflowRun[] }>(
    `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/actions/workflows/cms-snapshot-sync.yml/runs?per_page=1`,
    token
  )
  const run = data?.workflow_runs?.[0]
  return run ? mapWorkflowRun(run) : null
}

/**
 * Finds the GitHub Actions snapshot-sync workflow run associated with a specific
 * publish operation, preventing stale runs from previous operations from matching.
 */
export async function getMatchingSnapshotWorkflowRun(
  token: string | undefined,
  options: {
    requestedAt?: string
    workflowRunId?: number
    previousWorkflowRunId?: number
  } = {}
): Promise<WorkflowRunInfo | null> {
  const data = await fetchGitHubJson<{ workflow_runs?: RawWorkflowRun[] }>(
    `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/actions/workflows/cms-snapshot-sync.yml/runs?per_page=5`,
    token
  )
  const runs = data?.workflow_runs ?? []

  if (options.workflowRunId !== undefined) {
    const exact = runs.find((r) => r.id === options.workflowRunId)
    if (exact) return mapWorkflowRun(exact)
    const direct = await fetchGitHubJson<RawWorkflowRun>(
      `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/actions/runs/${options.workflowRunId}`,
      token
    )
    return direct ? mapWorkflowRun(direct) : null
  }

  const requestedTime = options.requestedAt ? Date.parse(options.requestedAt) : Number.NaN
  for (const run of runs) {
    if (options.previousWorkflowRunId !== undefined && run.id <= options.previousWorkflowRunId) {
      continue
    }
    if (Number.isFinite(requestedTime)) {
      const createdTime = Date.parse(run.created_at ?? '')
      if (!Number.isFinite(createdTime) || createdTime < requestedTime - TIMESTAMP_SKEW_MS) {
        continue
      }
    }
    return mapWorkflowRun(run)
  }

  return null
}

interface RawCommitItem {
  sha: string
  commit?: {
    message?: string
    author?: { name?: string; date?: string }
    committer?: { date?: string }
  }
  author?: { login?: string } | null
}

/**
 * Resolves the actual snapshot-sync commit pushed to `main` by matching the
 * operation ID embedded in the commit message (`($OP_ID)`), with a bot/timestamp
 * fallback for manual retries or legacy commits.
 */
export async function findSnapshotSyncCommit(
  token: string | undefined,
  options: { operationId?: string; requestedAt?: string }
): Promise<SnapshotCommitInfo | null> {
  const commits = await fetchGitHubJson<RawCommitItem[]>(
    `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/commits?sha=main&per_page=10`,
    token
  )
  if (!Array.isArray(commits) || commits.length === 0) return null

  if (options.operationId) {
    const opTag = `(${options.operationId})`
    const byOp = commits.find((c) => c.commit?.message?.includes(opTag))
    if (byOp) {
      return {
        sha: byOp.sha,
        committedAt: byOp.commit?.committer?.date ?? byOp.commit?.author?.date ?? '',
        message: byOp.commit?.message ?? '',
      }
    }
  }

  const requestedTime = options.requestedAt ? Date.parse(options.requestedAt) : Number.NaN
  for (const c of commits) {
    const msg = c.commit?.message ?? ''
    const isSyncCommit =
      c.author?.login === 'github-actions[bot]' ||
      c.commit?.author?.name === 'github-actions[bot]' ||
      msg.startsWith('chore: sync generated CMS snapshot')
    if (!isSyncCommit) continue

    const committedAt = c.commit?.committer?.date ?? c.commit?.author?.date ?? ''
    if (Number.isFinite(requestedTime)) {
      const commitTime = Date.parse(committedAt)
      if (!Number.isFinite(commitTime) || commitTime < requestedTime - TIMESTAMP_SKEW_MS) {
        continue
      }
    }
    return { sha: c.sha, committedAt, message: msg }
  }

  return null
}

interface RawCheckRun {
  id: number
  name?: string
  external_id?: string | null
  status?: string
  conclusion?: string | null
  details_url?: string | null
  html_url?: string | null
  started_at?: string | null
  completed_at?: string | null
  output?: { title?: string | null; summary?: string | null } | null
  app?: { slug?: string | null } | null
}

/**
 * Inspects the GitHub Check Run created by the official Cloudflare Pages GitHub
 * App on the target commit to verify whether the build is queued, running,
 * deployed live, or failed.
 */
export async function getCloudflarePagesCheckRun(
  token: string | undefined,
  commitSha: string,
  options: {
    requestedAt?: string
    previousDeploymentId?: string
    allowOperationMatchedCommit?: boolean
  } = {}
): Promise<PagesCheckRunInfo | null> {
  if (!commitSha) return null

  const data = await fetchGitHubJson<{ check_runs?: RawCheckRun[] }>(
    `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/commits/${encodeURIComponent(commitSha)}/check-runs?check_name=Cloudflare%20Pages&per_page=10`,
    token
  )
  const runs = data?.check_runs ?? []
  const requestedTime = options.requestedAt ? Date.parse(options.requestedAt) : Number.NaN
  const skew = options.allowOperationMatchedCommit ? OP_COMMIT_SKEW_MS : TIMESTAMP_SKEW_MS

  const matching = runs.filter((run) => {
    const isPages =
      run.name === 'Cloudflare Pages' || run.app?.slug === 'cloudflare-workers-and-pages'
    if (!isPages) return false
    if (options.previousDeploymentId && run.external_id === options.previousDeploymentId) {
      return false
    }
    if (Number.isFinite(requestedTime)) {
      const ts = run.completed_at ?? run.started_at
      if (ts) {
        const parsed = Date.parse(ts)
        if (Number.isFinite(parsed) && parsed < requestedTime - skew) {
          return false
        }
      } else if (!options.allowOperationMatchedCommit) {
        return false
      }
    }
    return true
  })

  if (matching.length === 0) return null
  matching.sort((a, b) => b.id - a.id)
  const latest = matching[0]
  return {
    id: latest.id,
    deploymentId: latest.external_id ?? undefined,
    status: latest.status ?? 'queued',
    conclusion: latest.conclusion ?? null,
    title: latest.output?.title ?? undefined,
    summary: latest.output?.summary ?? undefined,
    detailsUrl: latest.details_url ?? latest.html_url ?? undefined,
    startedAt: latest.started_at ?? undefined,
    completedAt: latest.completed_at ?? undefined,
  }
}

interface RawPagesDeployment {
  id: string
  url?: string
  environment?: string
  created_on?: string
  deployment_trigger?: {
    metadata?: {
      commit_hash?: string
    }
  }
  latest_stage?: {
    name?: string
    status?: string
    ended_on?: string | null
  }
}

/**
 * Optional direct Cloudflare Pages API verification when CLOUDFLARE_ACCOUNT_ID
 * and CLOUDFLARE_API_TOKEN / CLOUDFLARE_PAGES_API_TOKEN are configured.
 */
export async function getCloudflarePagesDeployment(options: {
  accountId?: string
  apiToken?: string
  projectName?: string
  commitSha?: string
  deploymentId?: string
  previousDeploymentId?: string
  requestedAt?: string
}): Promise<CloudflarePagesDeployStatus | null> {
  if (!options.accountId || !options.apiToken) return null
  const project = options.projectName || DEFAULT_PAGES_PROJECT

  try {
    const response = await fetchWithTimeout(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(options.accountId)}/pages/projects/${encodeURIComponent(project)}/deployments?per_page=5`,
      {
        headers: {
          Authorization: `Bearer ${options.apiToken}`,
          Accept: 'application/json',
        },
      }
    )
    if (!response.ok) return null
    const payload = (await response.json()) as {
      success?: boolean
      result?: RawPagesDeployment[]
    }
    if (!payload.success || !Array.isArray(payload.result)) return null

    const requestedTime = options.requestedAt ? Date.parse(options.requestedAt) : Number.NaN
    const candidates = payload.result.filter((d) => {
      if (d.environment && d.environment !== 'production') return false
      if (options.previousDeploymentId && d.id === options.previousDeploymentId) return false
      return true
    })

    let match: RawPagesDeployment | undefined
    if (options.deploymentId) {
      match = candidates.find((d) => d.id === options.deploymentId)
    }
    if (!match && options.commitSha) {
      match = candidates.find(
        (d) =>
          d.deployment_trigger?.metadata?.commit_hash === options.commitSha &&
          (!Number.isFinite(requestedTime) ||
            !d.created_on ||
            Date.parse(d.created_on) >= requestedTime - OP_COMMIT_SKEW_MS)
      )
    }
    if (!match && Number.isFinite(requestedTime)) {
      match = candidates.find(
        (d) => d.created_on && Date.parse(d.created_on) >= requestedTime - TIMESTAMP_SKEW_MS
      )
    }

    if (!match) return null

    const stageName = match.latest_stage?.name ?? 'queued'
    const stageStatus = match.latest_stage?.status ?? 'idle'
    const endedOn = match.latest_stage?.ended_on ?? undefined

    let phase: CloudflarePagesDeployStatus['phase'] = 'deployment_queued'
    let errorMessage: string | undefined

    if (stageStatus === 'failure' || stageStatus === 'canceled') {
      phase = 'failed'
      errorMessage = `Cloudflare Pages ${stageName} stage ${stageStatus}.`
    } else if (stageName === 'deploy' && stageStatus === 'success') {
      phase = 'deployed'
    } else if (stageName === 'deploy') {
      phase = 'deploying'
    } else if (
      stageName === 'initialize' ||
      stageName === 'clone_repo' ||
      stageName === 'build'
    ) {
      phase = stageStatus === 'idle' && stageName === 'initialize' ? 'deployment_queued' : 'building'
    }

    return {
      phase,
      deploymentId: match.id,
      deploymentUrl: match.url,
      commitSha: match.deployment_trigger?.metadata?.commit_hash,
      createdOn: match.created_on,
      completedAt: phase === 'deployed' || phase === 'failed' ? endedOn : undefined,
      errorMessage,
    }
  } catch {
    return null
  }
}
