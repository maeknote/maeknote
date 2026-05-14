// File Watcher - Monitors file system changes using chokidar
// Integrates with EventDam for batched updates

import type { Stats } from 'fs'
import { sep } from 'path'
import chokidar, { type FSWatcher } from 'chokidar'
import { EventDam } from './eventDam'
import type { RawFileEvent, FileChangeList, FileChangeType } from '../../shared/types'

/**
 * Directory / file segment names to exclude from watching.
 * Matches the patterns in fileSystem.ts.
 *
 * Note: chokidar v5 treats string entries in `ignored` as exact-equality
 * matchers (not globs), so we must do the segment check ourselves inside
 * the predicate below. Without this, .maek / node_modules / .git events
 * flood the EventDam and delay the `add` for newly created notes.
 */
const IGNORED_SEGMENTS = new Set([
  'node_modules',
  '.git',
  '.DS_Store',
  'dist',
  'build',
  '.maek',
  '.vscode',
  '.idea',
  '__pycache__',
  '.pytest_cache',
  '.next',
  '.nuxt',
  'coverage',
  '.turbo'
])

function pathHasIgnoredSegment(path: string): boolean {
  // Split on both POSIX and platform separators so the check works regardless
  // of how chokidar normalizes the path it hands us.
  const segments = sep === '/' ? path.split('/') : path.split(/[\\/]/)
  for (const seg of segments) {
    if (IGNORED_SEGMENTS.has(seg)) return true
  }
  return false
}

export class FileWatcher {
  private watcher: FSWatcher | null = null
  private dam: EventDam | null = null
  private rootPath: string

  constructor(rootPath: string) {
    this.rootPath = rootPath
  }

  getRootPath(): string {
    return this.rootPath
  }

  /**
   * Start watching the directory
   * @param onChanges - Callback for batched tree-structure changes (add/delete via EventDam)
   * @param onContentChanged - Callback for file content changes (bypasses EventDam)
   */
  start(
    onChanges: (changes: FileChangeList) => void,
    onContentChanged?: (path: string) => void
  ): void {
    if (this.watcher) {
      this.stop()
    }

    this.dam = new EventDam(this.rootPath, onChanges, {
      debounceMs: 100,
      maxBatchSize: 500,
      maxHoldMs: 300
    })

    this.watcher = chokidar.watch(this.rootPath, {
      // Keep this predicate cheap. Chokidar calls it heavily during its initial
      // crawl, so synchronous stat calls here can block Electron's main process.
      ignored: (path: string, stats?: Stats) => {
        if (pathHasIgnoredSegment(path)) return true
        const s = stats
        if (!s) return false
        // Skip special files (named pipes, sockets, device files)
        return !s.isFile() && !s.isDirectory()
      },
      persistent: true,
      ignoreInitial: true, // Don't emit events for existing files
      awaitWriteFinish: {
        stabilityThreshold: 100,
        pollInterval: 50
      },
      // Performance optimizations
      usePolling: false,
      alwaysStat: false
    })

    this.watcher
      .on('add', (path) => this.pushEvent('add', path))
      .on('unlink', (path) => this.pushEvent('unlink', path))
      .on('addDir', (path) => this.pushEvent('addDir', path))
      .on('unlinkDir', (path) => this.pushEvent('unlinkDir', path))
      .on('change', (path) => {
        if (onContentChanged) onContentChanged(path)
      })
      .on('error', (error) => console.error('[FileWatcher] Error:', error))
  }

  /**
   * Push an event to the dam
   */
  private pushEvent(type: FileChangeType, path: string): void {
    if (!this.dam) return

    const event: RawFileEvent = {
      type,
      path,
      timestamp: Date.now()
    }

    this.dam.push(event)
  }

  /**
   * Stop watching
   */
  stop(meta?: { traceId?: string; reason?: string; windowId?: number; expectedRootPath?: string | null }): void {
    const traceId = meta?.traceId ?? `watch-close-${Date.now()}`
    const reason = meta?.reason ?? 'unknown'
    if (this.watcher) {
      const watcher = this.watcher
      this.watcher = null
      const closeStartedAt = Date.now()
      void watcher
        .close()
        .catch((error) =>
          console.error('[FileWatcher] close error:', {
            traceId,
            reason,
            windowId: meta?.windowId ?? null,
            rootPath: this.rootPath,
            closeMs: Date.now() - closeStartedAt,
            error
          })
        )
    }
    if (this.dam) {
      this.dam.destroy()
      this.dam = null
    }
  }
}
