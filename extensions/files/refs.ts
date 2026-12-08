/** Project-file search and dropped-file upload for the composer. Browser-safe. */
import { actionRef } from '../../shared/extension-api.ts'

/** `{ query }` → up to 20 matching non-ignored files relative to the conversation's checkout. */
export const SearchFilesAction = actionRef<{ query: string }, string[]>('files', 'search')

/** `{ name, data }` (base64 bytes, up to 8 MiB decoded) → `{ path }` saved locally for the agent to read. */
export const UploadFileAction = actionRef<{ name: string; data: string }, { path: string }>(
  'files',
  'upload',
)
