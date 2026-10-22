import { useCallback, useState, type ReactElement } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useToast } from '@renderer/shared/components'
import type { TabItem } from '../types'
import { isTabDirty } from '../utils/frontmatter'
import { openWorkspaceTargetPath } from '../utils/openWorkspaceTarget'
import {
  discardAndCloseTab,
  reloadTabFromDisk,
  saveTabCopy,
  saveTabSession
} from '../services/tabSaveService'

interface SaveProblemBannerProps {
  tab: TabItem
  /** Popup notes close their modal instead of a tab. */
  onDiscardClose?: () => void
}

/**
 * Shown while a tab's last save hit a conflict or failed. Autosave is paused
 * for conflicts; every action here keeps either the disk file or the draft
 * unless the user explicitly confirms discarding the draft.
 */
export function SaveProblemBanner({
  tab,
  onDiscardClose
}: SaveProblemBannerProps): ReactElement | null {
  const { showToast } = useToast()
  const [busy, setBusy] = useState(false)
  const state = tab.saveState
  const sessionId = tab.sessionId

  const run = useCallback(
    async (action: () => Promise<void>) => {
      setBusy(true)
      try {
        await action()
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Action failed', 'error')
      } finally {
        setBusy(false)
      }
    },
    [showToast]
  )

  if (!state || (state.status !== 'conflict' && state.status !== 'error')) return null

  const isDeleted = state.conflict === 'deleted'

  const handleReload = (): void =>
    void run(async () => {
      if (isTabDirty(tab) && !window.confirm('Discard your edits and reload the file from disk?')) {
        return
      }
      const result = await reloadTabFromDisk(sessionId)
      if (result === 'missing-file') showToast('The file no longer exists on disk', 'error')
    })

  const handleSaveCopy = (): void =>
    void run(async () => {
      const copyPath = await saveTabCopy(sessionId)
      showToast(`Saved a copy as ${copyPath.split('/').pop()}`, 'success')
      await openWorkspaceTargetPath(copyPath)
    })

  const handleOverwrite = (): void =>
    void run(async () => {
      const message = isDeleted
        ? 'Recreate the file with your version?'
        : 'Replace the version on disk with your edits?'
      if (!window.confirm(message)) return
      await saveTabSession(sessionId, { force: true, showStatus: true })
    })

  const handleRetry = (): void =>
    void run(async () => {
      await saveTabSession(sessionId, { showStatus: true })
    })

  const handleClose = (): void => {
    if (isTabDirty(tab) && !window.confirm('Close without saving your edits?')) return
    if (onDiscardClose) onDiscardClose()
    else discardAndCloseTab(sessionId)
  }

  const actionClass =
    'rounded px-2 py-0.5 font-medium text-amber-900 transition-colors hover:bg-amber-100 disabled:opacity-50 dark:text-amber-200 dark:hover:bg-amber-500/20'

  return (
    <div
      role="alert"
      className="mx-8 mt-2 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
    >
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 flex-1">{state.message}</span>
      <div className="flex shrink-0 flex-wrap items-center gap-1">
        {state.status === 'error' && (
          <button type="button" className={actionClass} disabled={busy} onClick={handleRetry}>
            Retry
          </button>
        )}
        {!isDeleted && (
          <button type="button" className={actionClass} disabled={busy} onClick={handleReload}>
            Reload
          </button>
        )}
        <button type="button" className={actionClass} disabled={busy} onClick={handleSaveCopy}>
          Save a copy
        </button>
        {state.status === 'conflict' && (
          <button type="button" className={actionClass} disabled={busy} onClick={handleOverwrite}>
            {isDeleted ? 'Recreate' : 'Overwrite'}
          </button>
        )}
        <button type="button" className={actionClass} disabled={busy} onClick={handleClose}>
          Close
        </button>
      </div>
    </div>
  )
}
