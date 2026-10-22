// Trash Confirm Store - Pending destructive explorer action awaiting confirmation

import { create } from 'zustand'

export interface TrashTarget {
  /** Absolute path of the file or folder. */
  path: string
  /** Display name shown in the confirmation dialog. */
  name: string
  /** Database targets also remove the SQLite registry record. */
  databaseId?: string
}

interface TrashConfirmState {
  targets: TrashTarget[]
  busy: boolean
  /** Opens the dialog. Ignored while another confirmation is open or running. */
  request: (targets: TrashTarget[]) => void
  /** Closes the dialog unless a deletion is in progress. */
  cancel: () => void
  setBusy: (busy: boolean) => void
  /** Replaces the targets (e.g. keeps only the ones that failed). Empty closes. */
  setTargets: (targets: TrashTarget[]) => void
}

export const useTrashConfirmStore = create<TrashConfirmState>()((set, get) => ({
  targets: [],
  busy: false,

  request: (targets) => {
    if (get().busy || get().targets.length > 0) return
    const seen = new Set<string>()
    const unique = targets.filter((target) => {
      if (!target.path || seen.has(target.path)) return false
      seen.add(target.path)
      return true
    })
    if (unique.length > 0) set({ targets: unique })
  },
  cancel: () => {
    if (get().busy) return
    set({ targets: [] })
  },
  setBusy: (busy) => set({ busy }),
  setTargets: (targets) => set({ targets })
}))
