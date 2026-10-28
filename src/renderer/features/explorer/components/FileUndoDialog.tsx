import { captureUndoMetadata, restoreUndoMetadata } from '../utils/fileUndoMetadata'
import { useEffect, type ReactElement } from 'react'
import { ConfirmDialog, useToast } from '@renderer/shared/components'
import { useFileUndoStore } from '../stores/fileUndoStore'
import { useMoveFile } from '../hooks/useMoveFile'
import { useFileOperations } from '../hooks/useFileOperations'
import { useDatabaseOperations } from '../hooks/useDatabaseOperations'
import type { FileUndoStep, UndoAction } from '../utils/fileUndoOps'

export function FileUndoDialog(): ReactElement {
  const pending = useFileUndoStore((s) => s.pending)
  const busy = useFileUndoStore((s) => s.busy)
  const entry = useFileUndoStore((s) => (s.pending === 'redo' ? s.redoStack : s.undoStack).at(-1))
  const { moveFile } = useMoveFile()
  const { deleteFile } = useFileOperations()
  const { renameDatabase } = useDatabaseOperations()
  const { showToast } = useToast()
  const execute = async (action: UndoAction): Promise<FileUndoStep> => {
    if (action.kind === 'move') {
      const ok = action.databaseId
        ? await renameDatabase(action.databaseId, action.to.split('/').pop()!, {
            recordUndo: false
          })
        : await moveFile(action.from, action.to, { recordUndo: false })
      if (!ok) throw new Error('Could not move the item')
      return { ...action }
    }
    if (action.kind === 'restore') {
      const result = await window.api.restoreSnapshot(action.token)
      if (!result.success) throw new Error(result.error)
      await restoreUndoMetadata(action.metadata).catch((error) => {
        console.error('Restored file metadata failed', error)
        showToast('Files restored, but some sidebar metadata could not be restored.', 'error')
      })
      return { kind: 'restored', path: action.path, fingerprint: action.fingerprint }
    }
    const metadata = captureUndoMetadata(action.path)
    let token: string | null = null
    const outcome = await deleteFile(action.path, {
      recordUndo: false,
      requireSnapshot: !action.allowMissingSnapshot,
      onSnapshot: (value) => {
        token = value
      }
    })
    if (outcome.status !== 'deleted' || (!token && !action.allowMissingSnapshot))
      throw new Error('Could not safely move the item to Trash')
    return {
      kind: 'delete',
      path: action.path,
      snapshotToken: token,
      metadata,
      fingerprint: action.fingerprint
    }
  }
  // Applied steps describe the operation just performed; restore produces a create
  // inverse (trash), while trash produces a delete inverse (restore).
  const run = (): void => {
    if (!pending) return
    void useFileUndoStore.getState().run(pending, execute, (message, redo) => {
      const id = useFileUndoStore.getState().redoStack.at(-1)?.id
      showToast(
        message,
        'info',
        redo
          ? {
              label: 'Redo',
              onClick: () => {
                if (useFileUndoStore.getState().redoStack.at(-1)?.id === id)
                  useFileUndoStore.getState().request('redo')
              }
            }
          : undefined
      )
    })
  }
  const needsConfirm = !!entry && inverseRemoves(entry.steps)
  useEffect(() => {
    if (pending && !busy && !needsConfirm) run()
    // The pending request is consumed by run().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, busy, needsConfirm])
  return (
    <ConfirmDialog
      open={!!pending && needsConfirm}
      title={`${pending === 'redo' ? 'Redo' : 'Undo'} ${entry?.label ?? 'operation'}?`}
      description="The item will be moved to the Trash."
      confirmLabel="Move to Trash"
      busy={busy}
      onCancel={() => useFileUndoStore.setState({ pending: null })}
      onConfirm={run}
    />
  )
}
function inverseRemoves(steps: FileUndoStep[]): boolean {
  return steps.some((s) => s.kind === 'create' || s.kind === 'copy' || s.kind === 'restored')
}
