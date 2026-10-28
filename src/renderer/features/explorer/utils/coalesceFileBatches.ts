import type { FileChangeList } from '@shared/types'
import { isStaleBatch } from './surgicalUpdate'

export function coalesceFileBatches(
  batches: readonly FileChangeList[],
  rootPath: string | null,
  cursor: { seq: number; sessionId: string | null }
): { combined: FileChangeList; applied: FileChangeList[] } | null {
  const applied: FileChangeList[] = []
  for (const batch of batches) {
    if (batch.rootPath !== rootPath || isStaleBatch(batch, cursor)) continue
    applied.push(batch)
    cursor = { seq: batch.seq, sessionId: batch.sessionId ?? cursor.sessionId }
  }
  if (!applied.length) return null
  return {
    combined: {
      ...applied[applied.length - 1],
      changes: applied.flatMap((batch) => batch.changes)
    },
    applied
  }
}
