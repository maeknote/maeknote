import type { ReactElement } from 'react'
import { useEffect, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Loader2, X } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { useRestoreFocus } from '@renderer/shared/hooks'
import type { AgentSkillSourceFile, BundledAgentSkillInfo } from '@shared/types'
import { CopyButton } from './SkillCard'

type SourceState =
  | { status: 'loading' }
  | { status: 'ready'; files: AgentSkillSourceFile[] }
  | { status: 'error'; error: string }

/** Read-only view of the files a skill ships with, starting with the original SKILL.md. */
export function SkillSourceDialog({
  skill,
  onClose,
  onCopy
}: {
  skill: BundledAgentSkillInfo | null
  onClose: () => void
  onCopy: (text: string) => Promise<boolean>
}): ReactElement {
  const open = skill !== null
  const restoreFocus = useRestoreFocus(open)
  const [source, setSource] = useState<SourceState>({ status: 'loading' })
  const [activePath, setActivePath] = useState<string | null>(null)
  const skillId = skill?.id ?? null

  useEffect(() => {
    if (!skillId) return
    let cancelled = false
    setSource({ status: 'loading' })
    setActivePath(null)
    void window.api.getAgentSkillSource(skillId).then((result) => {
      if (cancelled) return
      if (!result.success) {
        setSource({ status: 'error', error: result.error })
        return
      }
      setSource({ status: 'ready', files: result.files })
      setActivePath(result.files[0]?.path ?? null)
    })
    return () => {
      cancelled = true
    }
  }, [skillId])

  const files = source.status === 'ready' ? source.files : []
  const active = files.find((file) => file.path === activePath) ?? null

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/20 backdrop-blur-sm" />
        <Dialog.Content
          className="glass-modal fixed left-1/2 top-1/2 z-[71] flex h-[min(540px,82vh)] w-[min(820px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden text-neutral-ink outline-none"
          onCloseAutoFocus={restoreFocus}
        >
          <Dialog.Description className="sr-only">
            The original files of this skill, as bundled with Maek Note.
          </Dialog.Description>

          <div className="flex items-center gap-3 border-b border-[var(--glass-border)] px-5 py-3">
            <div className="min-w-0 flex-1">
              <Dialog.Title className="truncate text-sm font-medium">
                {skill?.displayName ?? 'Skill'} · source
              </Dialog.Title>
              <p className="truncate text-xs text-muted-text">
                Bundled with this version of Maek Note. Read-only.
              </p>
            </div>
            <Dialog.Close
              className="focus-ring-red flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted-text transition-colors hover:bg-surface-overlay hover:text-neutral-ink"
              aria-label="Close source"
            >
              <X className="h-3.5 w-3.5" />
            </Dialog.Close>
          </div>

          {source.status === 'loading' && (
            <p className="flex items-center gap-2 p-5 text-xs text-muted-text">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
            </p>
          )}
          {source.status === 'error' && (
            <p className="p-5 text-xs text-[var(--color-destructive)]">{source.error}</p>
          )}

          {source.status === 'ready' && (
            <div className="flex min-h-0 flex-1">
              <nav
                className="w-[200px] shrink-0 overflow-y-auto border-r border-[var(--glass-border)] p-2"
                aria-label="Skill files"
              >
                {files.map((file) => (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() => setActivePath(file.path)}
                    aria-current={file.path === activePath ? 'true' : undefined}
                    className={cn(
                      'focus-ring-red block w-full truncate rounded-md px-2 py-1.5 text-left font-mono text-xs transition-colors',
                      file.path === activePath
                        ? 'bg-surface-overlay font-medium text-neutral-ink'
                        : 'text-muted-text hover:bg-surface-overlay hover:text-neutral-ink'
                    )}
                  >
                    {file.path}
                  </button>
                ))}
              </nav>
              <div className="flex min-w-0 flex-1 flex-col">
                {active && (
                  <>
                    <div className="flex items-center gap-2 border-b border-[var(--glass-border)] px-4 py-2">
                      <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-text">
                        {active.path}
                        {active.truncated ? ' (shortened)' : ''}
                      </span>
                      <CopyButton
                        iconOnly
                        ariaLabel="Copy file"
                        onCopy={() => onCopy(active.content)}
                      />
                    </div>
                    <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words px-4 py-3 font-mono text-xs leading-relaxed text-neutral-ink">
                      {active.content}
                    </pre>
                  </>
                )}
              </div>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
