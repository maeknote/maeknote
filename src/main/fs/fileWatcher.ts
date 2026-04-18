// File Watcher - Monitors file system changes using chokidar
// Integrates with EventDam for batched updates

import { statSync } from 'fs'
import chokidar, { type FSWatcher } from 'chokidar'
import { EventDam } from './eventDam'
import type { RawFileEvent, FileChangeList, FileChangeType } from '../../shared/types'

/**
 * Patterns to ignore during watching
 * Matches the patterns in fileSystem.ts
 */
const IGNORED_PATTERNS = [
  '**/node_modules/**',
  '**/.git/**',
  '**/.DS_Store',
  '**/dist/**',
  '**/build/**',
  '**/.maek/**',
  '**/.vscode/**',
  '**/.idea/**',
  '**/__pycache__/**',
  '**/.pytest_cache/**',
  '**/.next/**',
  '**/.nuxt/**',
  '**/coverage/**',
  '**/.turbo/**'
]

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
      ignored: [
        ...IGNORED_PATTERNS,
        // Skip special files (named pipes, sockets, device files)
        (path: string) => {
          try {
            const s = statSync(path)
            return !s.isFile() && !s.isDirectory()
          } catch {
            return false
          }
        }
      ],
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

    console.log(`[FileWatcher] Started watching: ${this.rootPath}`)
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
  stop(): void {
    if (this.watcher) {
      this.watcher.close()
      this.watcher = null
      console.log(`[FileWatcher] Stopped watching: ${this.rootPath}`)
    }
    if (this.dam) {
      this.dam.destroy()
      this.dam = null
    }
  }
}
