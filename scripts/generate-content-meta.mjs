import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Generates dist/_content_meta.json from the canonical content snapshot —
 * the single source of truth for the Pages middleware. Contains ONLY what
 * the middleware needs (route list + project slugs + non-secret build provenance);
 * no content bodies.
 *
 * The middleware reads this via env.ASSETS with an in-isolate memo cache,
 * replacing the hand-maintained ROUTES/PROJECT_SLUGS/ROUTE_SHELLS lists.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function resolveBuildCommitSha() {
  const envSha = (process.env.CF_PAGES_COMMIT_SHA || process.env.GITHUB_SHA || '').trim()
  if (/^[0-9a-f]{7,40}$/i.test(envSha)) {
    return envSha
  }
  try {
    const gitSha = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    if (/^[0-9a-f]{7,40}$/i.test(gitSha)) {
      return gitSha
    }
  } catch {
    // Non-git build environment
  }
  return null
}

const snapshot = JSON.parse(readFileSync(resolve(root, 'src/data/generated/content.json'), 'utf8'))

const meta = {
  schemaVersion: 1,
  staticRoutes: ['/', '/about', '/projects', '/contact', '/room'],
  projectSlugs: snapshot.projects.map((p) => p.slug),
  snapshotExportedAt: typeof snapshot.exportedAt === 'string' ? snapshot.exportedAt : null,
  builtAt: new Date().toISOString(),
  commitSha: resolveBuildCommitSha(),
}

const outDir = resolve(root, 'dist')
mkdirSync(outDir, { recursive: true })
writeFileSync(resolve(outDir, '_content_meta.json'), JSON.stringify(meta) + '\n')
console.log(`✓ _content_meta.json generated — ${meta.projectSlugs.length} project slugs`)
