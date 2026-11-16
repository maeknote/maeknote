import type { ReactElement } from 'react'
import { Loader2 } from 'lucide-react'
import { useWorkspaceOpenStore } from '../stores/workspaceOpenStore'

const SKELETON_ROWS = [72, 56, 64, 48, 60, 40]

/**
 * Stands in for the file tree while a workspace's tree is still being read
 * (tabs-first open). Shows how many entries the scan has found so far; when
 * the open failed, says so and offers the retry.
 */
export function TreeLoadingState(): ReactElement {
  const entries = useWorkspaceOpenStore((s) => s.scanEntries)
  const failed = useWorkspaceOpenStore((s) => s.status === 'failed')
  const error = useWorkspaceOpenStore((s) => (s.status === 'failed' ? s.error : null))
  const retry = useWorkspaceOpenStore((s) => s.retry)

  if (failed) {
    return (
      <div className="flex flex-col items-center justify-center flex-1 px-4 text-muted-text">
        <p className="text-sm text-center">Could not read this folder.</p>
        {error && <p className="mt-1 text-xs text-center">{error}</p>}
        {retry && (
          <button onClick={retry} className="mt-2 text-sm text-maek-red hover:underline">
            Try again
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2 px-5 pt-2" aria-busy="true" aria-live="polite">
      <p className="flex items-center gap-2 text-xs text-muted-text">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        <span className="tabular-nums">
          {entries ? `Scanning… ${entries.toLocaleString('en-US')} items` : 'Scanning…'}
        </span>
      </p>
      {SKELETON_ROWS.map((width, index) => (
        <div
          key={index}
          className="h-3 animate-pulse rounded bg-surface-overlay"
          style={{ width: `${width}%` }}
        />
      ))}
    </div>
  )
}
