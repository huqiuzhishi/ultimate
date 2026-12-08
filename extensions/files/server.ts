import { randomBytes } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { implementAction } from '../../lib/actions.ts'
import { matchingFiles, maxDroppedFileBytes } from './match.ts'
import { SearchFilesAction, UploadFileAction } from './refs.ts'

export default { name: 'files' }

/** Sanitize a dropped filename into a safe single-token basename with no path separators or whitespace. */
export function sanitizeDroppedFileName(raw: string) {
  const base = basename(raw.replaceAll('\\', '/')).trim()
  const cleaned = base
    .replace(/[^\w.-]+/g, '-')
    .replace(/^\.+/, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 120)
  return cleaned || 'file'
}

/** Escape user text inside Git's glob pathspec. */
const globLiteral = (text: string) =>
  text
    .replaceAll('\\', '\\\\')
    .replaceAll('*', '\\*')
    .replaceAll('?', '\\?')
    .replaceAll('[', '\\[')
    .replaceAll(']', '\\]')

/** Narrow Git's output before the action's one-MiB process-output limit. */
function pathspecs(query: string) {
  const parts = query
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => `*${globLiteral(part)}*`)
  const pattern = parts.join('/**/')
  return [`:(icase,glob)${pattern}`, `:(icase,glob)**/${pattern}`]
}

export const actions = {
  search: implementAction(SearchFilesAction, async (args, context) => {
    const query = args && typeof args === 'object' && !Array.isArray(args) ? args.query : undefined
    if (typeof query !== 'string' || query.length > 200)
      throw new Error('Expected a short file query')
    if (!query.trim()) return []
    let output: string
    try {
      output = (
        await context.exec('git', [
          'ls-files',
          '-z',
          '--cached',
          '--others',
          '--exclude-standard',
          '--',
          ...pathspecs(query),
        ])
      ).stdout
    } catch {
      // A folder without a Git repository still gets file completion; rg applies its ignore files and skips .git.
      output = (
        await context.exec('rg', [
          '--files',
          '--hidden',
          '--glob',
          '!.git',
          '--glob',
          '!node_modules',
        ])
      ).stdout
    }
    return matchingFiles(output.split(output.includes('\0') ? '\0' : '\n').filter(Boolean), query)
  }),
  upload: implementAction(UploadFileAction, async (args) => {
    const { name, data } =
      args && typeof args === 'object' && !Array.isArray(args)
        ? args
        : { name: undefined, data: undefined }
    if (typeof name !== 'string' || !name.trim() || typeof data !== 'string')
      throw new Error('Expected { name, data }')
    const bytes = Buffer.from(data, 'base64')
    if (bytes.length > maxDroppedFileBytes)
      throw new Error(`File exceeds ${Math.round(maxDroppedFileBytes / (1024 * 1024))} MiB limit`)
    const dir = join(tmpdir(), 'ultimate-dropped-files')
    await mkdir(dir, { recursive: true })
    const target = join(dir, `${randomBytes(4).toString('hex')}-${sanitizeDroppedFileName(name)}`)
    await writeFile(target, bytes, { mode: 0o600 })
    return { path: target }
  }),
}
