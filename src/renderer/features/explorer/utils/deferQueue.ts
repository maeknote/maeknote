// Pure queue for tree change batches deferred while the user renames a node
// inline. VS Code skips scheduling tree refreshes while `editable`, then
// replays them once editing ends (#112293: "Don't mess with the file tree
// while in the process of editing").
//
// Here the queue holds the raw change batches in arrival order. Order matters
// because the renderer's per-session `seq` check only holds when batches are
// applied in the order they arrived. Past a cap the queue is abandoned and the
// caller is told to run a full resync instead.

export interface DeferredBatch<T> {
  list: T
  options?: unknown
}

export interface DeferQueue<T> {
  /** Queue one batch. Returns `'queued'`, or `'overflow'` once the cap is passed. */
  push(batch: DeferredBatch<T>): 'queued' | 'overflow'
  /** Number of queued batches. */
  size(): number
  /** Whether the cap was passed and the queue was dropped. */
  overflowed(): boolean
  /**
   * Drain the queue in arrival order and clear it. Returns an empty array when
   * the queue overflowed (the caller should resync instead of replaying).
   */
  drain(): Array<DeferredBatch<T>>
}

export function createDeferQueue<T>(maxBatches = 2000): DeferQueue<T> {
  let queue: Array<DeferredBatch<T>> = []
  let overflow = false

  return {
    push(batch) {
      if (overflow) return 'overflow'
      queue.push(batch)
      if (queue.length > maxBatches) {
        // Drop everything: replaying this many batches is slower and less
        // reliable than one rescan.
        queue = []
        overflow = true
        return 'overflow'
      }
      return 'queued'
    },
    size() {
      return queue.length
    },
    overflowed() {
      return overflow
    },
    drain() {
      if (overflow) {
        overflow = false
        queue = []
        return []
      }
      const drained = queue
      queue = []
      return drained
    }
  }
}
