import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ConversationId, Tx } from '@earendil-works/pi-durable'
import { ROOT_CONVERSATION_ID } from '@earendil-works/pi-durable'
import { afterEach, describe, expect, it } from 'vitest'
import { Memory, memoryBrief } from '../extensions/lineage/memory.ts'
import type { MemoryItem } from '../extensions/lineage/refs.ts'
import { discoverChildRepos, repoNameOf, resolveChildRepo } from '../lib/repos.ts'

const created: string[] = []
async function tempDir() {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'ultimate-multi-repo-')))
  created.push(dir)
  return dir
}

afterEach(async () => {
  while (created.length) await rm(created.pop()!, { recursive: true, force: true })
})

function fakeTx(
  memoriesByRoot: Record<number, Record<string, MemoryItem>>,
  entriesByRoot: Record<
    number,
    { id: number; kind?: string; data?: Record<string, unknown> }[]
  > = {},
) {
  return {
    doc: async (doc: unknown, id: ConversationId) => {
      if (doc === Memory) return { memories: memoriesByRoot[id] ?? {} }
      return {}
    },
    scanEntries: async ({ conversationId }: { conversationId: ConversationId }) => ({
      items: entriesByRoot[conversationId] ?? [],
      next: undefined,
    }),
  } as unknown as Tx
}

describe('multi-repo discovery', () => {
  it('discovers child Git repositories under a non-Git parent and skips non-repos', async () => {
    const parent = await tempDir()
    await mkdir(join(parent, 'ts-asset-scanning', '.git'), { recursive: true })
    await mkdir(join(parent, 'tas-tools-ui', '.git'), { recursive: true })
    await mkdir(join(parent, 'plain-folder'), { recursive: true })
    await mkdir(join(parent, '.hidden-repo', '.git'), { recursive: true })
    await mkdir(join(parent, 'node_modules', '.git'), { recursive: true })
    await writeFile(join(parent, 'README.md'), 'hi')

    const repos = await discoverChildRepos(parent)
    expect(repos).toEqual([
      { name: 'tas-tools-ui', path: join(parent, 'tas-tools-ui') },
      { name: 'ts-asset-scanning', path: join(parent, 'ts-asset-scanning') },
    ])

    await expect(resolveChildRepo(parent, 'ts-asset-scanning')).resolves.toEqual({
      name: 'ts-asset-scanning',
      path: join(parent, 'ts-asset-scanning'),
    })
    await expect(resolveChildRepo(parent, './tas-tools-ui/')).resolves.toEqual({
      name: 'tas-tools-ui',
      path: join(parent, 'tas-tools-ui'),
    })
    await expect(resolveChildRepo(parent, 'missing')).rejects.toThrow(
      /Unknown repository "missing"\. Available: tas-tools-ui, ts-asset-scanning/,
    )
  })

  it('returns empty list when projectRoot itself is a Git repository', async () => {
    const repo = await tempDir()
    await mkdir(join(repo, '.git'), { recursive: true })
    await mkdir(join(repo, 'nested-repo', '.git'), { recursive: true })
    await expect(discoverChildRepos(repo)).resolves.toEqual([])
  })

  it('extracts child repo name only for paths inside projectRoot', () => {
    expect(repoNameOf('/Users/me/git', '/Users/me/git/ts-asset-scanning')).toBe('ts-asset-scanning')
    expect(repoNameOf('/Users/me/git', '/Users/me/git/tas-tools-ui/src')).toBe('tas-tools-ui')
    expect(repoNameOf('/Users/me/git', '/Users/me/git')).toBeUndefined()
    expect(repoNameOf('/Users/me/git', '/Users/me/other/repo')).toBeUndefined()
    expect(repoNameOf('/Users/me/git', undefined)).toBeUndefined()
  })
})

describe('shared orchestrator memory brief', () => {
  const sample = (line: string): MemoryItem => ({
    kind: 'decision',
    line,
    body: line,
    updated: Date.UTC(2026, 9, 25),
  })

  it('keeps single-repo root #1 brief unchanged', async () => {
    const tx = fakeTx({
      [ROOT_CONVERSATION_ID]: { 'use-pnpm': sample('Use pnpm everywhere') },
    })
    const brief = await memoryBrief(tx, ROOT_CONVERSATION_ID)
    expect(brief?.text).toContain('<project_memory root="#1">')
    expect(brief?.text).not.toContain('<orchestrator_memory')
  })

  it('inherits #1 orchestrator memory into child-repo root briefs', async () => {
    const tx = fakeTx({
      [ROOT_CONVERSATION_ID]: { 'code-style': sample('Prefer concise code') },
      3: { 'repo-rule': sample('Run pytest with uv') },
    })
    const brief = await memoryBrief(tx, 3 as ConversationId)
    expect(brief?.text).toContain('<orchestrator_memory root="#1">')
    expect(brief?.text).toContain('code-style [decision] — Prefer concise code')
    expect(brief?.text).toContain('<project_memory root="#3">')
    expect(brief?.text).toContain('repo-rule [decision] — Run pytest with uv')
  })

  it('inherits #1 orchestrator memory even when a new child-repo root has no memories yet', async () => {
    const tx = fakeTx({
      [ROOT_CONVERSATION_ID]: { 'code-style': sample('Prefer concise code') },
    })
    const brief = await memoryBrief(tx, 4 as ConversationId)
    expect(brief?.text).toContain('<orchestrator_memory root="#1">')
    expect(brief?.text).not.toContain('<project_memory root="#4">')
  })
})
