import { useEffect, useState } from 'react'
import { basename } from '@renderer/lib/pathUtils'
import { useToast } from '@renderer/shared/components'
import {
  WORKSPACE_OPEN_STAGES,
  useWorkspaceOpenStore,
  type WorkspaceOpenStage
} from '../stores/workspaceOpenStore'

const SHOW_DELAY_MS = 1_000

function stageDescription(stage: WorkspaceOpenStage | null, scanEntries: number | null): string {
  const label = WORKSPACE_OPEN_STAGES.find((item) => item.id === stage)?.label ?? ''
  if (stage === 'scanning' && scanEntries)
    return `${label} · ${scanEntries.toLocaleString('en-US')} items`
  return label
}

/** Owns one persistent toast while a workspace is opening. */
export function WorkspaceOpenProgress(): null {
  const status = useWorkspaceOpenStore((s) => s.status)
  const stage = useWorkspaceOpenStore((s) => s.stage)
  const targetPath = useWorkspaceOpenStore((s) => s.targetPath)
  const error = useWorkspaceOpenStore((s) => s.error)
  const retry = useWorkspaceOpenStore((s) => s.retry)
  const epoch = useWorkspaceOpenStore((s) => s.epoch)
  const canCancel = useWorkspaceOpenStore((s) => s.canCancel())
  const cancel = useWorkspaceOpenStore((s) => s.cancel)
  const scanEntries = useWorkspaceOpenStore((s) => s.scanEntries)
  // Tabs-first opens show their progress in the tree area instead.
  const tabsFirst = useWorkspaceOpenStore((s) => s.tabsFirst)
  const { upsertToast, dismissToast } = useToast()
  const [visibleEpoch, setVisibleEpoch] = useState<number | null>(null)
  const isOpening = status === 'running' && stage !== null && stage !== 'choosing' && !tabsFirst
  const toastId = `workspace-open-${epoch}`

  useEffect(() => {
    if (!isOpening) return
    // Stage changes keep the same timer; fast opens stay silent.
    const timer = setTimeout(() => setVisibleEpoch(epoch), SHOW_DELAY_MS)
    return () => clearTimeout(timer)
  }, [isOpening, epoch])

  useEffect(() => {
    if (status !== 'failed' && (!isOpening || visibleEpoch !== epoch)) {
      dismissToast(toastId)
      return
    }
    const name = targetPath ? basename(targetPath) : 'folder'
    const failed = status === 'failed'
    upsertToast({
      id: toastId,
      type: failed ? 'error' : 'info',
      message: failed ? `Could not open ${name}` : `Opening ${name}`,
      description: failed ? (error ?? undefined) : stageDescription(stage, scanEntries),
      loading: !failed,
      dismissible: failed,
      onDismiss: failed ? cancel : undefined,
      action:
        failed && retry
          ? { label: 'Retry', onClick: retry }
          : canCancel
            ? { label: 'Cancel', onClick: cancel }
            : undefined
    })
  }, [
    status,
    stage,
    targetPath,
    error,
    retry,
    epoch,
    canCancel,
    cancel,
    scanEntries,
    isOpening,
    visibleEpoch,
    toastId,
    upsertToast,
    dismissToast
  ])

  // Superseding a run or unmounting removes only this run's notification.
  useEffect(() => () => dismissToast(toastId), [dismissToast, toastId])

  return null
}
