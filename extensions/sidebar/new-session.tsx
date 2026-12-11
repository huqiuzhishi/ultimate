import { FolderGit2Icon, FolderIcon, PlusIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { api, cn, errorMessage, useAction, useSystem, useUltimate } from '@/sdk'
import { ReposAction, StartSessionAction } from '../lineage/ui.tsx'
import type { RepoInfo } from '../lineage/ui.tsx'

const OPEN_EVENT = 'ultimate:new-session'

/** Open the New Session dialog from anywhere (e.g. command palette). */
export function openNewSession(repo?: string) {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: { repo } }))
}

export function NewSessionButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      aria-label="New session"
      className="mx-2 mt-0.5 flex h-7 w-[calc(100%-1rem)] cursor-pointer items-center gap-1.5 rounded-md px-2.5 font-mono text-[11px] text-muted-foreground transition-colors outline-none hover:bg-sidebar-accent/60 hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
      data-new-session
      onClick={onClick}
      title="Start a new session directly (⌘K New session)"
      type="button"
    >
      <PlusIcon className="size-3.5 shrink-0" />
      <span>New session</span>
    </button>
  )
}

export function NewSessionDialog({
  open,
  onOpenChange,
  initialRepo,
  repos,
  multiRepo,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialRepo?: string
  repos: readonly RepoInfo[]
  multiRepo: boolean
}) {
  const actions = useUltimate()
  const projectName = useSystem()?.project.name ?? 'Workspace'
  const [repo, setRepo] = useState(initialRepo ?? '')
  const [filter, setFilter] = useState('')
  const [title, setTitle] = useState('')
  const [prompt, setPrompt] = useState('')
  const [isolated, setIsolated] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string>()

  useEffect(() => {
    if (!open) return
    setError(undefined)
    setFilter('')
    setTitle('')
    setPrompt('')
    setIsolated(true)
    setRepo(initialRepo && repos.some((item) => item.name === initialRepo) ? initialRepo : '')
  }, [open, initialRepo, repos])

  const needle = filter.trim().toLowerCase()
  const showUmbrella =
    !needle ||
    projectName.toLowerCase().includes(needle) ||
    'umbrella'.includes(needle) ||
    'workspace'.includes(needle)
  const filtered = needle ? repos.filter((item) => item.name.toLowerCase().includes(needle)) : repos

  const umbrellaSelected = multiRepo && !repo
  const canSubmit = !submitting

  const submit = async () => {
    if (!canSubmit) return
    setSubmitting(true)
    setError(undefined)
    try {
      const result = await api.action(StartSessionAction, {
        ...(multiRepo && repo ? { repo } : {}),
        ...(title.trim() ? { title: title.trim() } : {}),
        ...(prompt.trim() ? { prompt: prompt.trim() } : {}),
        isolated: umbrellaSelected ? false : isolated,
      })
      onOpenChange(false)
      actions.showSurface('agent')
      actions.switchConversation(result.id)
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-lg" showCloseButton={false}>
        <div className="px-5 pt-5 pb-4">
          <DialogTitle className="text-[14px] font-medium">New session</DialogTitle>
          <DialogDescription className="mt-1 text-[12px] text-muted-foreground">
            {multiRepo
              ? 'Start a durable coordinator session in the umbrella folder or a child repository. Shared orchestrator memory (#1) is inherited automatically.'
              : 'Start a durable coordinator session directly in this project.'}
          </DialogDescription>

          {multiRepo && (
            <div className="mt-4">
              <label className="block font-mono text-[11px] text-muted-foreground">
                Directory / repository
              </label>
              {repos.length > 6 && (
                <input
                  aria-label="Filter repositories"
                  className="mt-1.5 h-8 w-full rounded-md border border-input bg-background px-2.5 font-mono text-[12px] outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  onChange={(event) => setFilter(event.target.value)}
                  placeholder="Filter repositories…"
                  type="text"
                  value={filter}
                />
              )}
              <div className="mt-1.5 max-h-40 overflow-y-auto rounded-md border border-border/70 p-1">
                {showUmbrella && (
                  <button
                    aria-selected={repo === ''}
                    className={cn(
                      'flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-left font-mono text-[12px] transition-colors',
                      repo === '' ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/50',
                    )}
                    onClick={() => setRepo('')}
                    type="button"
                  >
                    <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{projectName}</span>
                    <span className="shrink-0 text-[10px] text-muted-foreground/70">
                      umbrella · #1
                    </span>
                  </button>
                )}
                {filtered.length === 0 && !showUmbrella ? (
                  <div className="px-2 py-2 text-center font-mono text-[11px] text-muted-foreground">
                    No matching repository
                  </div>
                ) : (
                  filtered.map((item) => (
                    <button
                      aria-selected={repo === item.name}
                      className={cn(
                        'flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-left font-mono text-[12px] transition-colors',
                        repo === item.name
                          ? 'bg-accent text-accent-foreground'
                          : 'hover:bg-accent/50',
                      )}
                      key={item.name}
                      onClick={() => setRepo(item.name)}
                      type="button"
                    >
                      <FolderGit2Icon className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{item.name}</span>
                      {item.root !== undefined && (
                        <span className="shrink-0 text-[10px] text-muted-foreground/70">
                          root #{item.root}
                        </span>
                      )}
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          <div className="mt-3">
            <label
              className="block font-mono text-[11px] text-muted-foreground"
              htmlFor="new-session-title"
            >
              Title (optional)
            </label>
            <input
              className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2.5 text-[12.5px] outline-none focus-visible:ring-1 focus-visible:ring-ring"
              id="new-session-title"
              maxLength={60}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={multiRepo ? `${repo || projectName} task…` : 'Short session title…'}
              type="text"
              value={title}
            />
          </div>

          <div className="mt-3">
            <label
              className="block font-mono text-[11px] text-muted-foreground"
              htmlFor="new-session-prompt"
            >
              Initial prompt (optional — leave blank to open an empty composer)
            </label>
            <textarea
              className="mt-1 min-h-20 w-full resize-y rounded-md border border-input bg-background px-2.5 py-2 text-[12.5px] outline-none focus-visible:ring-1 focus-visible:ring-ring"
              id="new-session-prompt"
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                  event.preventDefault()
                  // oxlint-disable-next-line typescript/no-floating-promises -- submit catches failures and shows them in dialog error state.
                  void submit()
                }
              }}
              placeholder="What should this session work on?"
              value={prompt}
            />
          </div>

          <label
            className={cn(
              'mt-3 flex items-center gap-2 text-[12px] select-none',
              umbrellaSelected
                ? 'cursor-not-allowed text-muted-foreground'
                : 'cursor-pointer text-foreground/85',
            )}
          >
            <input
              checked={umbrellaSelected ? false : isolated}
              className="size-3.5 rounded border-input accent-brand"
              disabled={umbrellaSelected}
              onChange={(event) => setIsolated(event.target.checked)}
              type="checkbox"
            />
            <span>
              {umbrellaSelected
                ? 'Git worktree isolation applies to child repositories only'
                : 'Isolate in Git worktree (recommended for parallel sessions)'}
            </span>
          </label>

          {error && <p className="mt-3 font-mono text-[12px] break-words text-error">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-border/70 bg-sidebar px-5 py-3">
          <Button onClick={() => onOpenChange(false)} size="sm" variant="ghost">
            Cancel
          </Button>
          <Button
            disabled={!canSubmit}
            onClick={() => {
              // oxlint-disable-next-line typescript/no-floating-promises -- submit catches failures and shows them in dialog error state.
              void submit()
            }}
            size="sm"
          >
            {submitting ? 'Starting…' : 'Start session'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Hook managing the New Session dialog and discovered repositories. */
export function useNewSession() {
  const [open, setOpen] = useState(false)
  const [initialRepo, setInitialRepo] = useState<string>()
  const repos = useAction(ReposAction, null, { onError: () => {} })
  const { refetch } = repos

  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ repo?: string }>).detail
      setInitialRepo(detail?.repo)
      setOpen(true)
      // oxlint-disable-next-line typescript/no-floating-promises -- useAction handles its own errors.
      void refetch()
    }
    window.addEventListener(OPEN_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_EVENT, onOpen)
  }, [refetch])

  return {
    open,
    setOpen,
    initialRepo,
    openDialog: (repo?: string) => {
      setInitialRepo(repo)
      setOpen(true)
      // oxlint-disable-next-line typescript/no-floating-promises -- useAction handles its own errors.
      void refetch()
    },
    multiRepo: repos.data?.multiRepo ?? false,
    repos: repos.data?.repos ?? [],
  }
}
