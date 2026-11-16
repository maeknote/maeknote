// Watch root identity and watcher reconciliation.
//
// Both the watch service (which decides whether a scope update is worth
// sending) and the watcher worker (which applies it) reason about the same
// question: do two policies describe the same set of watchers? Keeping that
// answer in one place stops the two sides from disagreeing.

import type { WatchRoot } from './watchPolicy'

const KEY_SEPARATOR = '::'

/**
 * Identity of a watch root: the path plus the depth it is watched at.
 *
 * `kind` is deliberately excluded — it is provenance (why the root was added),
 * not something chokidar acts on. A path that is both an open file and an
 * expanded folder needs one watcher, not two.
 */
export function rootKey(root: WatchRoot): string {
  return `${root.path}${KEY_SEPARATOR}${root.maxDepth ?? ''}`
}

/**
 * Whether two root lists describe the same set of watchers.
 *
 * Order is not significant, so both sides are compared as sorted key sets.
 * This is what lets a scope update be skipped entirely: restarting watchers
 * drops every event that arrives in the gap, so a no-op update is not free.
 */
export function sameRoots(a: WatchRoot[], b: WatchRoot[]): boolean {
  const left = Array.from(new Set(a.map(rootKey))).sort()
  const right = Array.from(new Set(b.map(rootKey))).sort()
  if (left.length !== right.length) return false
  return left.every((value, index) => value === right[index])
}

export interface WatcherReconciliation<T> {
  /** Watchers to keep, keyed by root identity. */
  next: Map<string, T>
  /** Watchers whose root left the policy and must be closed. */
  retired: T[]
}

/**
 * Diff an existing watcher set against a new root list.
 *
 * Unchanged roots keep their existing watcher rather than being torn down and
 * recreated, so the workspace is never left unwatched by a scope change.
 */
export function reconcileWatchers<T>(
  previous: Map<string, T>,
  roots: WatchRoot[],
  create: (root: WatchRoot) => T
): WatcherReconciliation<T> {
  const carried = new Map(previous)
  const next = new Map<string, T>()

  for (const root of roots) {
    const key = rootKey(root)
    if (next.has(key)) continue
    const reused = carried.get(key)
    if (reused !== undefined) {
      carried.delete(key)
      next.set(key, reused)
      continue
    }
    next.set(key, create(root))
  }

  return { next, retired: Array.from(carried.values()) }
}

/** A root has one watcher across all sessions in a worker. */
export class WatcherRegistry<T> {
  readonly entries = new Map<string, { watcher: T; sessions: Set<string> }>()

  acquire(sessionId: string, root: WatchRoot, create: () => T): T {
    const key = rootKey(root)
    let entry = this.entries.get(key)
    if (!entry) {
      entry = { watcher: create(), sessions: new Set() }
      this.entries.set(key, entry)
    }
    entry.sessions.add(sessionId)
    return entry.watcher
  }

  release(sessionId: string, key: string): T | undefined {
    const entry = this.entries.get(key)
    if (!entry) return
    entry.sessions.delete(sessionId)
    if (entry.sessions.size > 0) return
    this.entries.delete(key)
    return entry.watcher
  }
}
