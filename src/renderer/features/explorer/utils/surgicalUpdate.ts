// Surgical Update - Applies file changes to the flat FileNode array
// Only modifies the nodes that changed, preserving array stability

import type { FileNode, FileChangeList, ApplyChangesResult } from '@shared/types'

/** Last watcher batch the tree applied. */
export interface ChangeCursor {
  seq: number
  sessionId: string | null
}

/**
 * Whether a watcher batch is older than (or the same as) one already applied.
 *
 * `seq` only counts up within one watcher session, so a batch from a new
 * session is never stale, even when its `seq` starts again from 1.
 */
export function isStaleBatch(changeList: FileChangeList, cursor: ChangeCursor): boolean {
  const sessionId = changeList.sessionId ?? null
  if (sessionId !== null && sessionId !== cursor.sessionId) return false
  return changeList.seq <= cursor.seq
}

/** Whether `id` sits underneath `ancestor` in the path hierarchy. */
function isDescendantOf(id: string, ancestor: string): boolean {
  return id.startsWith(`${ancestor}/`)
}

/**
 * Whether a node is removed by this batch, directly or via a deleted ancestor.
 *
 * Walks the node's own path upwards rather than testing every deleted path as a
 * prefix, so the cost is the node's depth and not the size of the batch.
 */
function isRemovedBy(id: string, deletePaths: Set<string>): boolean {
  if (deletePaths.has(id)) return true

  let current = id
  for (;;) {
    const slash = current.lastIndexOf('/')
    if (slash <= 0) return false
    current = current.slice(0, slash)
    if (deletePaths.has(current)) return true
  }
}

/**
 * Apply a change list to a flat FileNode array.
 *
 * The batch is folded once, then applied in two passes: one filter for
 * deletions and one append for additions. The previous implementation rebuilt
 * an id→index map and rescanned the array for an insertion point on *every*
 * change, which made a batch of M changes over N nodes cost O(N x M) — a
 * full-size batch froze the renderer for seconds on a large workspace.
 *
 * Array order is not maintained here. Nothing downstream depends on it: both
 * tree and search projections re-sort. The old insertion-point search
 * existed solely to serve its own binary search.
 *
 * Ordering semantics that *are* preserved, because callers rely on them:
 *   - Changes are folded in batch order, so a later change supersedes an
 *     earlier one for the same path.
 *   - Deleting a folder also discards adds queued underneath it earlier in the
 *     same batch.
 *   - Re-adding an existing id is idempotent, and only replaces the node when a
 *     note-like flag actually changed. Orphan recovery re-sends adds, and
 *     replacing an unchanged node would re-render the tree for nothing.
 *   - `orphanParents` is evaluated as each add lands, matching the order
 *     guarantee EventDam provides (parents before children).
 *
 * `added` and `deleted` report the batch's net effect on the tree. Nothing reads
 * them today; they are kept because the shape is part of `ApplyChangesResult`.
 */
export function applyChanges(files: FileNode[], changeList: FileChangeList): ApplyChangesResult {
  const deletePaths = new Set<string>()
  const queuedAdds = new Map<string, FileNode>()

  for (const change of changeList.changes) {
    if (change.op === 'delete') {
      if (!change.path) continue
      const path = change.path
      deletePaths.add(path)
      if (queuedAdds.size > 0) {
        for (const id of queuedAdds.keys()) {
          if (id === path || isDescendantOf(id, path)) queuedAdds.delete(id)
        }
      }
      continue
    }

    if (change.op === 'add') {
      if (!change.node) continue
      queuedAdds.set(change.node.id, change.node)
    }
  }

  // Pass 1 — drop deleted nodes and everything beneath them.
  //
  // A node that this batch deletes and then re-adds is unchanged on net, so it
  // is tracked here and excluded from both counts. The set only ever holds
  // deleted-then-re-added paths, so it stays batch-sized rather than tree-sized.
  let deleted = 0
  const revived = new Set<string>()
  const result: FileNode[] = []
  if (deletePaths.size === 0) {
    for (const node of files) result.push(node)
  } else {
    for (const node of files) {
      if (isRemovedBy(node.id, deletePaths)) {
        if (queuedAdds.has(node.id)) revived.add(node.id)
        else deleted += 1
        continue
      }
      result.push(node)
    }
  }

  // Pass 2 — merge additions. Only appends, so indices stay valid throughout.
  const indexById = new Map<string, number>()
  for (let i = 0; i < result.length; i += 1) indexById.set(result[i].id, i)

  let added = 0
  const orphanParentSet = new Set<string>()

  for (const node of queuedAdds.values()) {
    const existingIndex = indexById.get(node.id)
    if (existingIndex !== undefined) {
      const existing = result[existingIndex]
      const nextNode = { ...existing, ...node }
      if (
        existing.isDatabase !== nextNode.isDatabase ||
        existing.isSymlink !== nextNode.isSymlink ||
        existing.isDir !== nextNode.isDir
      ) {
        result[existingIndex] = nextNode
      }
      continue
    }

    result.push(node)
    indexById.set(node.id, result.length - 1)
    if (!revived.has(node.id)) added += 1

    // Detect orphan: parent path is set but not present in the tree.
    // chokidar can drop `addDir` on macOS, leaving children unreachable
    // because `buildTree` silently discards nodes whose parent lookup
    // fails. Surface the missing parent so the caller can rescan it.
    const parentId = node.parent
    if (parentId !== null && !indexById.has(parentId)) {
      orphanParentSet.add(parentId)
    }
  }

  const unchanged =
    result.length === files.length && result.every((node, index) => node === files[index])
  return {
    files: unchanged ? files : result,
    added,
    deleted,
    orphanParents: Array.from(orphanParentSet)
  }
}
