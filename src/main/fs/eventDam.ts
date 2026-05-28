// Event Dam - Batches file system events before sending to renderer
// Implements debouncing and deduplication to prevent overwhelming the UI

import { existsSync, statSync } from 'fs'
import { basename, dirname } from 'path'
import type { RawFileEvent, FileChange, FileChangeList, FileNode } from '../../shared/types'
import { isMeetingFolderPath } from './fileSystem'

const WORKSPACE_SETTINGS_FOLDERS = new Set(['.maek', '.codex', '.claude'])
const IGNORED_FILES = new Set(['.maek-database.json', '.maek-meeting.json'])

function getWorkspaceSettingsKind(
  name: string
): NonNullable<FileNode['workspaceSettingsKind']> | null {
  if (name === '.maek') return 'maek'
  if (name === '.codex') return 'codex'
  if (name === '.claude') return 'claude'
  return null
}

interface EventDamConfig {
  /** Debounce delay in ms (default: 100) */
  debounceMs: number
  /** Maximum batch size before forced flush (default: 500) */
  maxBatchSize: number
  /** Maximum time to hold events in ms (default: 300) */
  maxHoldMs: number
}

type FlushCallback = (changeList: FileChangeList) => void

export class EventDam {
  private buffer: RawFileEvent[] = []
  private debounceTimer: NodeJS.Timeout | null = null
  private maxHoldTimer: NodeJS.Timeout | null = null
  private seq = 0
  private rootPath: string
  private config: EventDamConfig
  private onFlush: FlushCallback

  constructor(rootPath: string, onFlush: FlushCallback, config: Partial<EventDamConfig> = {}) {
    this.rootPath = rootPath
    this.onFlush = onFlush
    this.config = {
      debounceMs: config.debounceMs ?? 100,
      maxBatchSize: config.maxBatchSize ?? 500,
      maxHoldMs: config.maxHoldMs ?? 300
    }
  }

  /**
   * Push a raw event into the dam
   */
  push(event: RawFileEvent): void {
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
   * Flush all buffered events as a single change list
   */
  flush(): void {
    if (this.buffer.length === 0) return

    // Clear timers
    if (this.debounceTimer) clearTimeout(this.debounceTimer)
    if (this.maxHoldTimer) clearTimeout(this.maxHoldTimer)
    this.debounceTimer = null
    this.maxHoldTimer = null

    // Process buffer into changes
    const changes = this.processBuffer(this.buffer)
    this.buffer = []

    if (changes.length === 0) return

    const changeList: FileChangeList = {
      rootPath: this.rootPath,
      seq: ++this.seq,
      changes
    }

    this.onFlush(changeList)
  }

  /**
   * Process raw events into deduplicated, ordered changes
   */
  private processBuffer(events: RawFileEvent[]): FileChange[] {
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

    for (const [path, state] of pathState) {
      if (state.finalOp === 'none') continue

      if (state.finalOp === 'delete') {
        changes.push({ op: 'delete', path, isDir: state.isDir })
      } else if (state.finalOp === 'add') {
        const node = this.createFileNode(path, state.isDir)
        if (node) {
          changes.push({ op: 'add', node, isDir: state.isDir })
        }
      }
    }

    this.appendMeetingFolderRefreshes(changes)

    // Order: deletes first (from deepest to shallowest), then adds
    return this.orderChanges(changes)
  }

  private appendMeetingFolderRefreshes(changes: FileChange[]): void {
    const refreshedFolderPaths = new Set<string>()

    for (const change of changes) {
      if (change.op !== 'add' || change.isDir || change.node?.name !== 'note.md') continue

      const folderPath = change.node.parent
      if (!folderPath || refreshedFolderPaths.has(folderPath)) continue

      const folderNode = this.createFileNode(folderPath, true)
      if (!folderNode?.isMeeting) continue

      refreshedFolderPaths.add(folderPath)
      changes.push({ op: 'add', node: folderNode, isDir: true })
    }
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
    try {
      const stat = statSync(path)
      isDir = stat.isDirectory()
    } catch (error) {
      console.warn('[EventDam] dropped add — stat failed:', path, error)
      return null
    }

    const parent = dirname(path)
    // If parent is the root path, set parent to null (root-level items)
    const parentId = parent === this.rootPath ? null : parent
    const name = basename(path)
    const workspaceSettingsKind = getWorkspaceSettingsKind(name)
    const isMeeting = isDir && isMeetingFolderPath(path, name)

    return {
      id: path,
      name,
      parent: parentId,
      isDir,
      ...(isMeeting ? { isMeeting: true } : {}),
      ...(WORKSPACE_SETTINGS_FOLDERS.has(name) && workspaceSettingsKind
        ? { isWorkspaceSettings: true, workspaceSettingsKind }
        : {})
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
    if (this.debounceTimer) clearTimeout(this.debounceTimer)
    if (this.maxHoldTimer) clearTimeout(this.maxHoldTimer)
    this.buffer = []
  }
}
