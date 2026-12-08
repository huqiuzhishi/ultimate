import { FileIcon, UploadIcon, XIcon } from 'lucide-react'
import {
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import {
  api,
  attachImagesToComposer,
  cn,
  defineWebExtension,
  errorMessage,
  insertIntoComposer,
  useAction,
  useConversation,
} from '@/sdk'
import { imageMimeTypes, maxImageBytes } from '../../shared/protocol.ts'
import { fileTrigger, maxDroppedFileBytes, type FileTrigger } from './match.ts'
import { SearchFilesAction, UploadFileAction } from './refs.ts'

const hasDroppedFiles = (transfer: DataTransfer | null) =>
  Boolean(
    transfer && (transfer.types.includes('Files') || transfer.types.includes('text/uri-list')),
  )

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener('load', () => {
      if (typeof reader.result !== 'string') return reject(new Error(`Could not read ${file.name}`))
      const comma = reader.result.indexOf(',')
      resolve(comma === -1 ? '' : reader.result.slice(comma + 1))
    })
    reader.addEventListener('error', () => reject(new Error(`Could not read ${file.name}`)))
    reader.readAsDataURL(file)
  })
}

function droppedUriPaths(transfer: DataTransfer): string[] {
  const raw = transfer.getData('text/uri-list')
  if (!raw) return []
  const paths: string[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#') || !trimmed.startsWith('file://')) continue
    try {
      const pathname = decodeURIComponent(new URL(trimmed).pathname)
      if (pathname) paths.push(pathname)
    } catch {
      // Ignore malformed file:// URIs in drag payload.
    }
  }
  return paths
}

/** Type `@` in the composer to search files in the conversation's checkout, or drop local files onto it. */
function FileAutocomplete({ core }: { core: ReactNode }) {
  const { id } = useConversation()
  const editor = useRef<HTMLTextAreaElement | null>(null)
  const dragDepth = useRef(0)
  const [trigger, setTrigger] = useState<FileTrigger>()
  const [selected, setSelected] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [dropError, setDropError] = useState<string>()
  const query = trigger?.query ?? ''
  const search = useAction(
    SearchFilesAction,
    { query },
    { enabled: query.length > 0, onError: () => {} },
  )
  const matches = search.data ?? []

  const update = (event: FormEvent<HTMLDivElement>) => {
    if (!(event.target instanceof HTMLTextAreaElement)) return
    editor.current = event.target
    setTrigger(fileTrigger(event.target.value, event.target.selectionStart))
    setSelected(0)
    if (dropError) setDropError(undefined)
  }

  const choose = (path: string) => {
    if (id === undefined || !trigger || !editor.current) return
    editor.current.setSelectionRange(trigger.start, trigger.end)
    insertIntoComposer(id, `@${path} `)
    setTrigger(undefined)
    requestAnimationFrame(() => editor.current?.focus())
  }

  const onDragEnter = (event: DragEvent<HTMLDivElement>) => {
    if (!hasDroppedFiles(event.dataTransfer)) return
    event.preventDefault()
    dragDepth.current++
    setDragging(true)
  }

  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!hasDroppedFiles(event.dataTransfer)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  const onDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!hasDroppedFiles(event.dataTransfer)) return
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setDragging(false)
  }

  const onDrop = async (event: DragEvent<HTMLDivElement>) => {
    dragDepth.current = 0
    setDragging(false)
    if (!hasDroppedFiles(event.dataTransfer) || id === undefined) return
    event.preventDefault()
    event.stopPropagation()
    setDropError(undefined)

    const items = Array.from(event.dataTransfer.items ?? [])
    let skippedDirectories = 0
    const dropped: File[] = []
    if (items.length > 0) {
      for (const item of items) {
        if (item.kind !== 'file') continue
        if (item.webkitGetAsEntry?.()?.isDirectory) {
          skippedDirectories++
          continue
        }
        const file = item.getAsFile()
        if (file) dropped.push(file)
      }
    } else {
      dropped.push(...Array.from(event.dataTransfer.files))
    }

    if (dropped.length === 0) {
      const uriPaths = droppedUriPaths(event.dataTransfer)
      if (uriPaths.length > 0) {
        insertIntoComposer(id, uriPaths.map((path) => `@${path}`).join(' '))
        requestAnimationFrame(() => editor.current?.focus())
      } else if (skippedDirectories > 0) {
        setDropError('Folders cannot be dropped; drop files instead.')
      }
      return
    }

    setUploading(true)
    const inserted: string[] = []
    const errors: string[] = []
    if (skippedDirectories > 0) errors.push('Folders were skipped')
    try {
      for (const file of dropped) {
        if (imageMimeTypes.includes(file.type) && file.size <= maxImageBytes) {
          try {
            const data = await readFileAsBase64(file)
            if (attachImagesToComposer(id, [{ data, mimeType: file.type }]) > 0) continue
          } catch (failure) {
            errors.push(errorMessage(failure))
            continue
          }
        }
        if (file.size > maxDroppedFileBytes) {
          errors.push(
            `${file.name} exceeds ${Math.round(maxDroppedFileBytes / (1024 * 1024))} MiB limit`,
          )
          continue
        }
        try {
          const data = await readFileAsBase64(file)
          const { path } = await api.action(UploadFileAction, { name: file.name, data })
          inserted.push(`@${path}`)
        } catch (failure) {
          errors.push(`${file.name}: ${errorMessage(failure)}`)
        }
      }
      if (inserted.length > 0) {
        insertIntoComposer(id, inserted.join(' '))
        requestAnimationFrame(() => editor.current?.focus())
      }
      if (errors.length > 0) setDropError(errors.join(' · '))
    } finally {
      setUploading(false)
    }
  }

  const navigate = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!(event.target instanceof HTMLTextAreaElement) || !trigger) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setTrigger(undefined)
      return
    }
    if (matches.length === 0) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      event.stopPropagation()
      setSelected((current) => (current + 1) % matches.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      event.stopPropagation()
      setSelected((current) => (current - 1 + matches.length) % matches.length)
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault()
      event.stopPropagation()
      const choice = matches[selected] ?? matches[0]
      if (choice) choose(choice)
    }
  }

  const open = trigger !== undefined
  return (
    <div
      className="relative"
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={onDragOver}
      onDrop={(event) => void onDrop(event)}
      onInputCapture={update}
      onKeyDownCapture={navigate}
    >
      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center gap-2 rounded-md border-2 border-dashed border-brand/70 bg-background/85 font-mono text-[12px] text-brand backdrop-blur-[1px]">
          <UploadIcon className="size-4" />
          Drop files to add to prompt
        </div>
      )}
      {(uploading || dropError) && (
        <div className="mb-1 flex items-center justify-between gap-2 px-1 font-mono text-[11px]">
          <span className={dropError ? 'truncate text-error' : 'text-muted-foreground'}>
            {uploading ? 'Adding file…' : dropError}
          </span>
          {dropError && !uploading && (
            <button
              aria-label="Dismiss file drop error"
              className="flex size-4 shrink-0 items-center justify-center rounded hover:bg-accent"
              onClick={() => setDropError(undefined)}
              type="button"
            >
              <XIcon className="size-3" />
            </button>
          )}
        </div>
      )}
      {open && (
        <div className="absolute right-0 bottom-full left-0 z-50 mb-1 overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-md">
          <div className="border-b border-border/60 px-2.5 py-1.5 font-mono text-[10.5px] text-muted-foreground">
            files · type to filter · ↑↓ select · ↵ insert
          </div>
          {query.length === 0 ? (
            <div className="px-3 py-3 text-center text-[12px] text-muted-foreground">
              Type part of a file path.
            </div>
          ) : search.loading ? (
            <div className="px-3 py-3 text-center text-[12px] text-muted-foreground">
              Searching…
            </div>
          ) : matches.length === 0 ? (
            <div className="px-3 py-3 text-center text-[12px] text-muted-foreground">
              No matching file.
            </div>
          ) : (
            <div className="max-h-64 overflow-y-auto p-1">
              {matches.map((path, index) => (
                <button
                  aria-selected={index === selected}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left',
                    index === selected && 'bg-accent text-accent-foreground',
                  )}
                  key={path}
                  onMouseDown={(event) => {
                    event.preventDefault()
                    choose(path)
                  }}
                  onMouseEnter={() => setSelected(index)}
                  type="button"
                >
                  <FileIcon className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate font-mono text-[12px]">{path}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {core}
    </div>
  )
}

export default defineWebExtension({ composer: FileAutocomplete })
