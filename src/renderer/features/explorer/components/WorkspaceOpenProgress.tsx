import { useEffect, useState, type ReactElement } from 'react'
import { AlertTriangle, Check, Loader2 } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { basename } from '@renderer/lib/pathUtils'
import { Button } from '@renderer/shared/components'
import { WORKSPACE_OPEN_STAGES, useWorkspaceOpenStore } from '../stores/workspaceOpenStore'

/** Quick opens finish before this and never show the panel. */
const SHOW_DELAY_MS = 300

/**
 * Non-modal progress panel for opening a workspace. Lists the stages, lets the
 * user cancel while the current workspace is still intact, and offers Retry
 * after a failure.
 */
export function WorkspaceOpenProgress(): ReactElement | null {
  const status = useWorkspaceOpenStore((s) => s.status)
  const stage = useWorkspaceOpenStore((s) => s.stage)
  const targetPath = useWorkspaceOpenStore((s) => s.targetPath)
  const error = useWorkspaceOpenStore((s) => s.error)
  const retry = useWorkspaceOpenStore((s) => s.retry)
  const epoch = useWorkspaceOpenStore((s) => s.epoch)
  const canCancel = useWorkspaceOpenStore((s) => s.canCancel())
  const cancel = useWorkspaceOpenStore((s) => s.cancel)
  const [visibleEpoch, setVisibleEpoch] = useState<number | null>(null)

  useEffect(() => {
    if (status === 'idle') return
    if (status === 'failed') {
      setVisibleEpoch(epoch)
      return
    }
    // The native picker is its own UI; start the delay once a folder is chosen.
    if (stage === null || stage === 'choosing') return
    const timer = setTimeout(() => setVisibleEpoch(epoch), SHOW_DELAY_MS)
    return () => clearTimeout(timer)
  }, [status, stage, epoch])

  if (status === 'idle' || visibleEpoch !== epoch) return null

  const name = targetPath ? basename(targetPath) : 'folder'
  const stageIndex = WORKSPACE_OPEN_STAGES.findIndex((item) => item.id === stage)

  return (
    <div
      className="glass-modal fixed bottom-5 left-1/2 z-[60] w-[min(360px,calc(100vw-32px))] -translate-x-1/2 p-4 text-neutral-ink"
      role={status === 'failed' ? 'alert' : 'status'}
      aria-live="polite"
      aria-label={status === 'failed' ? `Could not open ${name}` : `Opening ${name}`}
    >
      {status === 'failed' ? (
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-destructive)]" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">Could not open {name}</p>
            <p className="mt-1 break-words text-xs text-muted-text">{error}</p>
          </div>
        </div>
      ) : (
        <>
          <p className="truncate text-sm font-medium" title={targetPath ?? undefined}>
            Opening {name}
          </p>
          <ol className="mt-3 space-y-1.5">
            {WORKSPACE_OPEN_STAGES.map((item, index) => {
              const done = index < stageIndex
              const current = index === stageIndex
              return (
                <li
                  key={item.id}
                  className={cn(
                    'flex items-center gap-2 text-xs',
                    current ? 'text-neutral-ink' : 'text-muted-text',
                    !done && !current && 'opacity-60'
                  )}
                  aria-current={current ? 'step' : undefined}
                >
                  <span className="flex h-3.5 w-3.5 items-center justify-center" aria-hidden>
                    {done ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : current ? (
                      <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" />
                    ) : (
                      <span className="h-1.5 w-1.5 rounded-full bg-current" />
                    )}
                  </span>
                  {item.label}
                </li>
              )
            })}
          </ol>
        </>
      )}
      <div className="mt-3 flex justify-end gap-2">
        {status === 'failed' && retry && (
          <Button type="button" size="sm" className="h-8 focus-ring-red" onClick={retry}>
            Retry
          </Button>
        )}
        {(status === 'failed' || canCancel) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 focus-ring-red"
            onClick={cancel}
          >
            {status === 'failed' ? 'Dismiss' : 'Cancel'}
          </Button>
        )}
      </div>
    </div>
  )
}
