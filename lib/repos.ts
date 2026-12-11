import { existsSync } from 'node:fs'
import { readdir, realpath, stat } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { git } from './git.ts'

export type ChildRepo = { name: string; path: string }

/** Whether `dir` sits inside a Git repository. */
export async function hasGitRoot(dir: string): Promise<boolean> {
  if (existsSync(join(dir, '.git'))) return true
  return git(dir, 'rev-parse', '--show-toplevel').then(
    () => true,
    // Outside Git, `rev-parse` exits non-zero; this is the expected signal for a multi-repo parent folder.
    () => false,
  )
}

/**
 * Direct child Git repositories of `projectRoot` when `projectRoot` itself is not a Git repository.
 * Returns `[]` whenever `projectRoot` is already inside Git, so single-repo projects behave identically.
 */
export async function discoverChildRepos(projectRoot: string): Promise<ChildRepo[]> {
  if (await hasGitRoot(projectRoot)) return []
  const entries = await readdir(projectRoot, { withFileTypes: true }).catch(
    // Unreadable directory: report no child repos rather than failing startup.
    () => [],
  )
  const repos: ChildRepo[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
    const candidate = join(projectRoot, entry.name)
    const isDir =
      entry.isDirectory() ||
      (entry.isSymbolicLink() &&
        (await stat(candidate)
          .then((info) => info.isDirectory())
          .catch(
            // Broken symlink: skip rather than aborting discovery.
            () => false,
          )))
    if (!isDir || !existsSync(join(candidate, '.git'))) continue
    const canonical = await realpath(candidate).catch(
      // Fall back to the logical path when realpath fails.
      () => candidate,
    )
    repos.push({ name: entry.name, path: canonical })
  }
  return repos.toSorted((a, b) => a.name.localeCompare(b.name))
}

/** Resolve `repo` (child name, relative path, or full path) against the discovered child repositories of `projectRoot`. */
export async function resolveChildRepo(projectRoot: string, repo: string): Promise<ChildRepo> {
  const trimmed = repo.trim().replace(/^\.\//, '').replace(/\/+$/, '')
  if (!trimmed) throw new Error('Expected a repository name')
  const repos = await discoverChildRepos(projectRoot)
  if (!repos.length) throw new Error(`No child Git repositories found under ${projectRoot}`)
  const canonical = await realpath(trimmed).catch(
    // Relative names like "ts-asset-scanning" do not resolve via realpath from process.cwd().
    () => undefined,
  )
  const found = repos.find(
    (candidate) =>
      candidate.name === trimmed ||
      candidate.path === trimmed ||
      (canonical !== undefined && candidate.path === canonical),
  )
  if (!found)
    throw new Error(
      `Unknown repository "${repo}". Available: ${repos.map((candidate) => candidate.name).join(', ')}`,
    )
  return found
}

/** Child repository name when `cwd` sits inside a subdirectory of `projectRoot`, else undefined. */
export function repoNameOf(projectRoot: string, cwd: string | undefined): string | undefined {
  if (!cwd) return undefined
  const rel = relative(projectRoot, cwd)
  if (!rel || rel === '.' || rel.startsWith('..')) return undefined
  return rel.split(sep)[0] || undefined
}
