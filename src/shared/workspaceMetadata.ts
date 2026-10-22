// Merge rules for workspace metadata shared between windows. The main process
// applies these to the file on disk inside a per-file queue, so concurrent
// windows send operations instead of overwriting each other's snapshots.

import type { RecentFileEntry, RecentFilesData } from './types'

export const RECENT_FILES_VERSION = 1
export const RECENT_OPEN_COUNT_CAP = 50

export type RecentFileOp =
  | { type: 'open'; fileId: string; at: number }
  | { type: 'remove'; fileIds: string[] }
  | { type: 'clear' }

export function applyRecentFileOps(
  data: RecentFilesData | null,
  ops: RecentFileOp[]
): RecentFilesData {
  const entries: Record<string, RecentFileEntry> = { ...(data?.entries ?? {}) }
  for (const op of ops) {
    if (op.type === 'clear') {
      for (const key of Object.keys(entries)) delete entries[key]
    } else if (op.type === 'remove') {
      for (const fileId of op.fileIds) delete entries[fileId]
    } else {
      const previous = entries[op.fileId]
      entries[op.fileId] = {
        lastOpenedAt: Math.max(previous?.lastOpenedAt ?? 0, op.at),
        openCount: Math.min((previous?.openCount ?? 0) + 1, RECENT_OPEN_COUNT_CAP)
      }
    }
  }
  return { version: RECENT_FILES_VERSION, entries }
}

export const EDITOR_STATE_VERSION = 1

/** Per-note editor UI state, persisted in `.maek/editor-state.json`. */
export interface EditorStateData {
  version: number
  /** Workspace-relative note path → collapsed heading keys. */
  collapsedHeadings: Record<string, string[]>
}

/**
 * Collapsed-heading patch: path → keys. An empty list (or `null`) forgets
 * the note, so files nobody folds do not accumulate entries.
 */
export type CollapsedHeadingsPatch = Record<string, string[] | null>

export function applyCollapsedHeadingsPatch(
  data: EditorStateData | null,
  patch: CollapsedHeadingsPatch
): EditorStateData {
  const collapsedHeadings = { ...(data?.collapsedHeadings ?? {}) }
  for (const [path, keys] of Object.entries(patch)) {
    if (keys && keys.length > 0) collapsedHeadings[path] = [...keys]
    else delete collapsedHeadings[path]
  }
  return { version: EDITOR_STATE_VERSION, collapsedHeadings }
}

export function parseEditorState(value: unknown): EditorStateData | null {
  if (typeof value !== 'object' || value === null) return null
  const raw = value as { version?: unknown; collapsedHeadings?: unknown }
  if (raw.version !== EDITOR_STATE_VERSION) return null
  if (typeof raw.collapsedHeadings !== 'object' || raw.collapsedHeadings === null) return null
  const collapsedHeadings: Record<string, string[]> = {}
  for (const [path, keys] of Object.entries(raw.collapsedHeadings as Record<string, unknown>)) {
    if (Array.isArray(keys) && keys.every((key) => typeof key === 'string') && keys.length > 0) {
      collapsedHeadings[path] = keys as string[]
    }
  }
  return { version: EDITOR_STATE_VERSION, collapsedHeadings }
}
