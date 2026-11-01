import type { ReactElement } from 'react'
import { AlertTriangle } from 'lucide-react'

interface ViewErrorFallbackProps {
  /** User-facing label of what failed, e.g. "This note". */
  title?: string
  retry: () => void
}

/**
 * Local fallback shown inside a failed view. It deliberately occupies only the
 * failed region — the sidebar, tab bar, and other panes stay interactive.
 */
export function ViewErrorFallback({
  title = 'This view',
  retry
}: ViewErrorFallbackProps): ReactElement {
  return (
    <div
      role="alert"
      className="flex h-full min-h-0 w-full flex-col items-center justify-center gap-3 p-6 text-center text-muted-text select-none"
    >
      <AlertTriangle className="h-8 w-8 opacity-40" />
      <div className="flex flex-col gap-1">
        <p className="text-sm text-neutral-ink">{title} stopped responding.</p>
        <p className="text-xs">Your saved work is on disk. You can keep using other tabs.</p>
      </div>
      <button
        type="button"
        onClick={retry}
        className="rounded border border-border-gray px-3 py-1 text-sm text-neutral-ink transition-colors hover:text-maek-red"
      >
        Reload this view
      </button>
    </div>
  )
}
