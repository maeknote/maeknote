// Pure "delete, then close tabs only on success" ordering for explorer
// deletions. Extracted so the ordering can be unit tested without IPC.
//
// Earlier code closed the affected tabs before calling the delete IPC, which
// left the tabs closed even when moving to the Trash failed. The correct order
// is: delete first, and close tabs only after the delete succeeds.

import type { DeleteFileResult } from '../../../../shared/types'

export type DeleteOutcome =
  | { status: 'deleted'; undoToken?: string | null }
  | { status: 'not-found' }
  | { status: 'blocked-dirty' }
  | { status: 'trash-failed'; error: string }
  | { status: 'error'; error: string }

export interface DeleteWithTabsDeps {
  /** Tabs currently open under the path (used to block dirty deletes and close on success). */
  getTabs: () => Array<{ id: string; dirty: boolean }>
  /** Close the given tab ids. */
  closeTabs: (ids: string[]) => void
  /** The delete IPC call. */
  deleteFile: (
    filePath: string,
    captureUndo?: boolean,
    options?: { permanent?: boolean; requireUndo?: boolean }
  ) => Promise<DeleteFileResult>
  /** Side effects to run once a delete succeeds (page grants, stores). */
  onDeleted?: (filePath: string) => void | Promise<void>
}

/**
 * Delete `filePath`, then close its tabs only when the delete succeeds.
 *
 * - Dirty tabs block the delete up front (`blocked-dirty`).
 * - A `TRASH_FAILED` result returns `trash-failed` without closing tabs, so the
 *   caller can offer a permanent-delete retry.
 * - `NOT_FOUND` counts as deleted (the file is already gone), closing its tabs.
 */
export async function deleteWithTabs(
  filePath: string,
  deps: DeleteWithTabsDeps,
  options: { permanent?: boolean; captureUndo?: boolean; requireUndo?: boolean } = {}
): Promise<DeleteOutcome> {
  const tabs = deps.getTabs()
  if (tabs.some((t) => t.dirty)) {
    return { status: 'blocked-dirty' }
  }

  let result: DeleteFileResult
  try {
    result = await deps.deleteFile(filePath, options.captureUndo ?? false, {
      permanent: options.permanent,
      requireUndo: options.requireUndo
    })
  } catch (err) {
    return { status: 'error', error: err instanceof Error ? err.message : 'Delete failed' }
  }

  if (!result.success) {
    if (result.code === 'NOT_FOUND') {
      deps.closeTabs(tabs.map((t) => t.id))
      return { status: 'not-found' }
    }
    if (result.code === 'TRASH_FAILED') {
      return { status: 'trash-failed', error: result.error }
    }
    return { status: 'error', error: result.error }
  }

  deps.closeTabs(tabs.map((t) => t.id))
  await deps.onDeleted?.(filePath)
  return result.undoToken
    ? { status: 'deleted', undoToken: result.undoToken }
    : { status: 'deleted' }
}
