import { FileUndoDialog } from './FileUndoDialog'
import { useFileUndoStore } from '../stores/fileUndoStore'
import type { FileUndoStep } from '../utils/fileUndoOps'
import { useToast } from '@renderer/shared/components'
import { useCallback, useState, type ReactElement } from 'react'
import { ConfirmDialog } from '@renderer/shared/components'
import { useFileOperations } from '../hooks/useFileOperations'
import { useDatabaseOperations } from '../hooks/useDatabaseOperations'
import { useTrashConfirmStore, type TrashTarget } from '../stores/trashConfirmStore'

function describe(targets: TrashTarget[]): { title: string; description: string; confirm: string } {
  const onlyDatabase = targets.length === 1 && targets[0].databaseId !== undefined
  if (onlyDatabase) {
    return {
      title: 'Delete database?',
      description: `“${targets[0].name}” and its rows will be moved to Trash. You can recover the folder from Trash.`,
      confirm: 'Delete Database'
    }
  }
  if (targets.length === 1) {
    return {
      title: 'Move to Trash?',
      description: `“${targets[0].name}” will be moved to Trash. You can recover it from Trash.`,
      confirm: 'Move to Trash'
    }
  }
  return {
    title: `Move ${targets.length} items to Trash?`,
    description: 'These items will be moved to Trash. You can recover them from Trash.',
    confirm: 'Move to Trash'
  }
}

/**
 * Confirmation for explorer deletions. Runs targets one by one; any target that
 * fails stays in the dialog so the user can retry or cancel. A target that
 * could not be moved to the Trash is collected into a second prompt offering a
 * permanent delete.
 */
export function TrashConfirmDialog(): ReactElement {
  const { showToast } = useToast()
  const targets = useTrashConfirmStore((s) => s.targets)
  const busy = useTrashConfirmStore((s) => s.busy)
  const cancel = useTrashConfirmStore((s) => s.cancel)
  const { deleteFile } = useFileOperations()
  const { deleteDatabase } = useDatabaseOperations()
  const [trashFailed, setTrashFailed] = useState<TrashTarget[]>([])
  const [permanentBusy, setPermanentBusy] = useState(false)

  const confirm = useCallback(async () => {
    const store = useTrashConfirmStore.getState()
    if (store.busy || store.targets.length === 0) return
    store.setBusy(true)
    const failed: TrashTarget[] = []
    const steps: FileUndoStep[] = []
    const needsPermanent: TrashTarget[] = []
    try {
      for (const target of store.targets) {
        if (target.databaseId !== undefined) {
          if (!(await deleteDatabase(target.databaseId))) failed.push(target)
          continue
        }
        const outcome = await deleteFile(target.path, { steps })
        if (outcome.status === 'trash-failed') needsPermanent.push(target)
        else if (outcome.status !== 'deleted' && outcome.status !== 'not-found') failed.push(target)
      }
    } finally {
      if (steps.length) useFileUndoStore.getState().clearRedo()
      const restorable = steps.filter((step) => step.kind === 'delete' && step.snapshotToken)
      if (restorable.length) {
        useFileUndoStore.getState().record(`Delete ${restorable.length} items`, restorable)
        const id = useFileUndoStore.getState().undoStack.at(-1)?.id
        showToast(
          steps.length === restorable.length
            ? 'Moved to Trash'
            : 'Moved to Trash. Some items exceed the undo limits.',
          'info',
          {
            label: 'Undo',
            onClick: () => {
              if (useFileUndoStore.getState().undoStack.at(-1)?.id === id)
                useFileUndoStore.getState().request('undo')
            }
          }
        )
      } else if (steps.length)
        showToast('Moved to Trash. These items can only be recovered from Trash.', 'info')
      useTrashConfirmStore.getState().setTargets(failed)
      useTrashConfirmStore.getState().setBusy(false)
      setTrashFailed(needsPermanent)
    }
  }, [deleteDatabase, deleteFile, showToast])

  const confirmPermanent = useCallback(async () => {
    if (permanentBusy || trashFailed.length === 0) return
    setPermanentBusy(true)
    try {
      for (const target of trashFailed) {
        await deleteFile(target.path, { permanent: true })
      }
    } finally {
      setPermanentBusy(false)
      setTrashFailed([])
    }
  }, [deleteFile, permanentBusy, trashFailed])

  const text = describe(targets)
  return (
    <>
      <FileUndoDialog />
      <ConfirmDialog
        open={targets.length > 0}
        title={text.title}
        description={text.description}
        items={targets.map((target) => target.name)}
        confirmLabel={text.confirm}
        busyLabel={targets.length === 1 && targets[0].databaseId ? 'Deleting…' : 'Moving…'}
        busy={busy}
        onCancel={cancel}
        onConfirm={() => void confirm()}
      />
      <ConfirmDialog
        open={trashFailed.length > 0}
        title="Couldn't move to the Trash"
        description={`Couldn't move ${trashFailed.length} item(s) to the Trash. Delete permanently? This can't be undone.`}
        items={trashFailed.map((target) => target.name)}
        confirmLabel="Delete Permanently"
        busyLabel="Deleting…"
        busy={permanentBusy}
        onCancel={() => setTrashFailed([])}
        onConfirm={() => void confirmPermanent()}
      />
    </>
  )
}
