// A tiny synchronous emitter fired at the end of `applyFileChanges`, so other
// features (the editor's orphan-tab detection) can react to a tree batch that
// was actually applied, with its origin, without importing the store.

import type { FileChangeList } from '@shared/types'

export interface AppliedBatch {
  changeList: FileChangeList
}

type Listener = (batch: AppliedBatch) => void

const listeners = new Set<Listener>()

/** Subscribe to applied tree batches. Returns an unsubscribe function. */
export function onTreeBatchApplied(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Fire the applied-batch event. Called by the workspace store. */
export function emitTreeBatchApplied(batch: AppliedBatch): void {
  for (const listener of listeners) {
    try {
      listener(batch)
    } catch (error) {
      console.error('[onTreeBatchApplied] listener threw:', error)
    }
  }
}
