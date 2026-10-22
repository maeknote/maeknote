// Workspace Open Store - stage, cancellation and failure state of a workspace open

import { create } from 'zustand'

/**
 * Stages of opening a workspace, in order:
 * - choosing: native folder picker is open
 * - scanning: main process reads the folder tree (can be slow for large folders)
 * - preparing: .maek init, registration, saving the previous workspace's tabs
 * - restoring: reopening the workspace's saved tabs
 */
export type WorkspaceOpenStage = 'choosing' | 'scanning' | 'preparing' | 'restoring'

export const WORKSPACE_OPEN_STAGES: { id: WorkspaceOpenStage; label: string }[] = [
  { id: 'choosing', label: 'Choose folder' },
  { id: 'scanning', label: 'Read files' },
  { id: 'preparing', label: 'Prepare workspace' },
  { id: 'restoring', label: 'Restore tabs' }
]

/** Stages where cancelling leaves the current workspace untouched. */
const CANCELLABLE_STAGES = new Set<WorkspaceOpenStage>(['choosing', 'scanning'])

interface WorkspaceOpenState {
  /** Incremented by every new open and by cancel; older runs become stale. */
  epoch: number
  status: 'idle' | 'running' | 'failed'
  stage: WorkspaceOpenStage | null
  /** Folder being opened (null while the picker is open). */
  targetPath: string | null
  error: string | null
  retry: (() => void) | null
  /** Request id of the scan in main; cancel/supersede aborts it there. */
  scanRequestId: string | null

  begin: (targetPath: string | null) => number
  isCurrent: (epoch: number) => boolean
  setStage: (epoch: number, stage: WorkspaceOpenStage, targetPath?: string) => void
  setScanRequest: (epoch: number, requestId: string | null) => void
  finish: (epoch: number) => void
  fail: (epoch: number, error: string, retry: () => void) => void
  /** Cancels a run in a cancellable stage, or dismisses a failure. */
  cancel: () => void
  canCancel: () => boolean
  /** Called by tab restore when the session for `rootPath` has been applied. */
  markRestored: (rootPath: string) => void
}

/** Stops the folder scan in main for a cancelled or superseded open. */
function abortScan(requestId: string | null): void {
  if (requestId) void window.api.cancelWorkspaceOpen(requestId)
}

export const useWorkspaceOpenStore = create<WorkspaceOpenState>()((set, get) => ({
  epoch: 0,
  status: 'idle',
  stage: null,
  targetPath: null,
  error: null,
  retry: null,
  scanRequestId: null,

  begin: (targetPath) => {
    abortScan(get().scanRequestId)
    const epoch = get().epoch + 1
    set({
      epoch,
      status: 'running',
      stage: null,
      targetPath,
      error: null,
      retry: null,
      scanRequestId: null
    })
    return epoch
  },
  isCurrent: (epoch) => get().epoch === epoch && get().status === 'running',
  setStage: (epoch, stage, targetPath) => {
    if (!get().isCurrent(epoch)) return
    set({ stage, ...(targetPath !== undefined ? { targetPath } : {}) })
  },
  setScanRequest: (epoch, requestId) => {
    if (get().epoch !== epoch) {
      abortScan(requestId)
      return
    }
    set({ scanRequestId: requestId })
  },
  finish: (epoch) => {
    if (get().epoch !== epoch) return
    set({ status: 'idle', stage: null, targetPath: null, error: null, retry: null })
  },
  fail: (epoch, error, retry) => {
    if (!get().isCurrent(epoch)) return
    set({ status: 'failed', error, retry })
  },
  cancel: () => {
    if (get().status === 'running' && !get().canCancel()) return
    abortScan(get().scanRequestId)
    set((s) => ({
      epoch: s.epoch + 1,
      status: 'idle',
      stage: null,
      targetPath: null,
      error: null,
      retry: null,
      scanRequestId: null
    }))
  },
  canCancel: () => {
    const { status, stage } = get()
    if (status === 'failed') return true
    return status === 'running' && (stage === null || CANCELLABLE_STAGES.has(stage))
  },
  markRestored: (rootPath) => {
    const { status, stage, targetPath } = get()
    if (status === 'running' && stage === 'restoring' && targetPath === rootPath) {
      set({ status: 'idle', stage: null, targetPath: null })
    }
  }
}))
