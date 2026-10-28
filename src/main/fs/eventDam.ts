// Event Dam - Batches file system events before sending to renderer
// Implements debouncing and deduplication to prevent overwhelming the UI

import { existsSync, statSync, lstatSync } from 'fs'
import { basename, dirname } from 'path'
import type { RawFileEvent, FileChange, FileChangeList, FileNode } from '../../shared/types'
import { createExactCaseProbe } from './exactPath'

const IGNORED_FILES = new Set(['.maek-database.json'])

/**
 * Past this many deletes in one batch, skip the exact-case re-check. Mass
 * deletes are real (a folder removed, `git clean`), and a lost workspace root
 * is handled separately by the watch service.
 */
const DELETE_RECHECK_LIMIT = 500

interface EventDamConfig {
  /** Debounce delay in ms (default: 100) */
  debounceMs: number
  /** Maximum batch size before forced flush (default: 500) */
  maxBatchSize: number
  /** Maximum time to hold events in ms (default: 300) */
  maxHoldMs: number
  onOverflow?: () => void
}

type FlushCallback = (changeList: FileChangeList) => void

export class EventDam {
  private buffer: RawFileEvent[] = []
  private generation = 0
  private queuedEvents = 0
  private debounceTimer: NodeJS.Timeout | null = null
  private maxHoldTimer: NodeJS.Timeout | null = null
  private seq = 0
  private rootPath: string
  private config: EventDamConfig
  private onFlush: FlushCallback
  /** Serializes async flushes so batches keep their emit order. */
  private flushing: Promise<void> = Promise.resolve()

  constructor(rootPath: string, onFlush: FlushCallback, config: Partial<EventDamConfig> = {}) {
    this.rootPath = rootPath
    this.onFlush = onFlush
    this.config = {
      debounceMs: config.debounceMs ?? 100,
      maxBatchSize: config.maxBatchSize ?? 500,
      maxHoldMs: config.maxHoldMs ?? 300,
      onOverflow: config.onOverflow
    }
  }

  /**
   * Push a raw event into the dam
   */
  push(event: RawFileEvent): void {
    if (this.queuedEvents + this.buffer.length >= 30_000) {
      this.destroy()
      this.config.onOverflow?.()
      return
    }
    this.buffer.push(event)

    // Force flush if batch too large
    if (this.buffer.length >= this.config.maxBatchSize) {
      this.flush()
      return
    }

    // Reset debounce timer
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer)
    }
    this.debounceTimer = setTimeout(() => this.flush(), this.config.debounceMs)

    // Start max-hold timer if not running
    if (!this.maxHoldTimer) {
      this.maxHoldTimer = setTimeout(() => this.flush(), this.config.maxHoldMs)
    }
  }

  /**
   * Flush all buffered events as a single change list.
   *
   * Processing is async (it re-checks deletes against disk), so flushes are
   * chained to keep their emit order. Returns the promise for the flush this
   * call queued, which tests await.
   */
  flush(): Promise<void> {
    if (this.buffer.length === 0) return this.flushing

    // Clear timers
    if (this.debounceTimer) clearTimeout(this.debounceTimer)
    if (this.maxHoldTimer) clearTimeout(this.maxHoldTimer)
    this.debounceTimer = null
    this.maxHoldTimer = null

    // Take ownership of the current buffer immediately so events pushed during
    // the async processing go into the next batch.
    const events = this.buffer
    this.buffer = []

    const generation = this.generation
    this.queuedEvents += events.length
    this.flushing = this.flushing
      .catch((error) => console.warn('[EventDam] flush failed:', error))
      .then(async () => {
        if (generation !== this.generation) return
        this.queuedEvents -= events.length
        const changes = await this.processBuffer(events)
        if (generation !== this.generation || changes.length === 0) return

        const changeList: FileChangeList = {
          rootPath: this.rootPath,
          seq: ++this.seq,
          changes
        }

        this.onFlush(changeList)
      })
    return this.flushing
  }

  /**
   * Process raw events into deduplicated, ordered changes.
   *
   * Deletes are re-checked against disk with an exact-case probe: chokidar can
   * report a transient `unlink` (network shares, fast rename churn) for a path
   * that still exists under the same name, and dropping those avoids flicker.
   * A case-only rename (`unlink note.md` while `Note.md` exists) keeps its
   * delete, because the exact name is gone.
   */
  private async processBuffer(events: RawFileEvent[]): Promise<FileChange[]> {
    // Track final state per path
    const pathState = new Map<
      string,
      {
        finalOp: 'add' | 'delete' | 'none'
        isDir: boolean
      }
    >()

    // Sort events by timestamp
    events.sort((a, b) => a.timestamp - b.timestamp)

    for (const event of events) {
      const { type, path } = event
      if (IGNORED_FILES.has(basename(path))) continue
      const isDir = type === 'addDir' || type === 'unlinkDir'

      switch (type) {
        case 'add':
        case 'addDir': {
          const existing = pathState.get(path)
          if (existing?.finalOp === 'delete') {
            // Was deleted then re-added = no net change
            pathState.set(path, { finalOp: 'none', isDir })
          } else {
            pathState.set(path, { finalOp: 'add', isDir })
          }
          break
        }
        case 'unlink':
        case 'unlinkDir': {
          const existing = pathState.get(path)
          if (existing?.finalOp === 'add') {
            // Added then deleted in same batch = no change
            pathState.delete(path)
          } else {
            pathState.set(path, { finalOp: 'delete', isDir })
          }
          break
        }
      }
    }

    // Convert to FileChange array
    const changes: FileChange[] = []

    const deletePaths: Array<{ path: string; isDir: boolean }> = []
    for (const [path, state] of pathState) {
      if (state.finalOp === 'none') continue

      if (state.finalOp === 'delete') {
        deletePaths.push({ path, isDir: state.isDir })
      } else if (state.finalOp === 'add') {
        const node = this.createFileNode(path, state.isDir)
        if (node) {
          changes.push({ op: 'add', node, isDir: state.isDir })
        }
      }
    }

    // Re-check deletes against disk (exact case). A delete whose path still
    // exists under the same name is a false event and is dropped. Skip the
    // probe for mass deletes — those are real, and root loss is handled by the
    // watch service.
    const recheck = deletePaths.length <= DELETE_RECHECK_LIMIT
    const probe = recheck ? createExactCaseProbe() : null
    for (const { path, isDir } of deletePaths) {
      if (probe && (await probe.exists(path))) {
        console.warn('[EventDam] dropped delete — path still exists:', path)
        continue
      }
      changes.push({ op: 'delete', path, isDir })
    }

    // Order: deletes first (from deepest to shallowest), then adds
    return this.orderChanges(changes)
  }

  /**
   * Create a FileNode from a path
   */
  private createFileNode(path: string, isDir: boolean): FileNode | null {
    if (!existsSync(path)) {
      console.warn('[EventDam] dropped add — file no longer exists:', path)
      return null
    }

    // Verify isDir matches actual file type
    let isSymlink = false
    try {
      isSymlink = lstatSync(path).isSymbolicLink()
      const stat = statSync(path)
      isDir = stat.isDirectory()
    } catch (error) {
      console.warn('[EventDam] dropped add — stat failed:', path, error)
      return null
    }

    const parent = dirname(path)
    // If parent is the root path, set parent to null (root-level items)
    const parentId = parent === this.rootPath ? null : parent
    return {
      id: path,
      name: basename(path),
      parent: parentId,
      isDir,
      ...(isSymlink ? { isSymlink: true } : {})
    }
  }

  /**
   * Order changes: deletes (deepest first), then adds (shallowest first)
   */
  private orderChanges(changes: FileChange[]): FileChange[] {
    const deletes = changes.filter((c) => c.op === 'delete')
    const adds = changes.filter((c) => c.op === 'add')

    // Deletes: deepest first (more slashes = deeper)
    deletes.sort((a, b) => {
      const depthA = (a.path?.match(/\//g) || []).length
      const depthB = (b.path?.match(/\//g) || []).length
      return depthB - depthA
    })

    // Adds: shallowest first
    adds.sort((a, b) => {
      const depthA = (a.node?.id.match(/\//g) || []).length
      const depthB = (b.node?.id.match(/\//g) || []).length
      return depthA - depthB
    })

    return [...deletes, ...adds]
  }

  /**
   * Clean up timers
   */
  destroy(): void {
    this.generation++
    this.queuedEvents = 0
    if (this.debounceTimer) clearTimeout(this.debounceTimer)
    if (this.maxHoldTimer) clearTimeout(this.maxHoldTimer)
    this.buffer = []
  }
}
