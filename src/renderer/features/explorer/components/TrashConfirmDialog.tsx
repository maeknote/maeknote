import { useCallback, type ReactElement } from 'react'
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
 * fails stays in the dialog so the user can retry or cancel.
 */
export function TrashConfirmDialog(): ReactElement {
  const targets = useTrashConfirmStore((s) => s.targets)
  const busy = useTrashConfirmStore((s) => s.busy)
  const cancel = useTrashConfirmStore((s) => s.cancel)
  const { deleteFile } = useFileOperations()
  const { deleteDatabase } = useDatabaseOperations()

  const confirm = useCallback(async () => {
    const store = useTrashConfirmStore.getState()
    if (store.busy || store.targets.length === 0) return
    store.setBusy(true)
    const failed: TrashTarget[] = []
    try {
      for (const target of store.targets) {
        const ok =
          target.databaseId !== undefined
            ? await deleteDatabase(target.databaseId)
            : await deleteFile(target.path)
        if (!ok) failed.push(target)
      }
    } finally {
      useTrashConfirmStore.getState().setTargets(failed)
      useTrashConfirmStore.getState().setBusy(false)
    }
  }, [deleteDatabase, deleteFile])

  const text = describe(targets)
  return (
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
  )
}
