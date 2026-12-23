// The file watcher, the full scan whose size decides how it watches, and the changes the app
// makes itself, which reach the tree without waiting for the watcher.

import { sep } from 'path'
import type { FileChange, FileNode } from '../../shared/types'
import { logDiagnostic } from '../diagnostics/diagnosticsLog'
import { readExplorerSettings } from '../fs/explorerSettings'
import { scanDirectoryAsync } from '../fs/fileSystem'
import { SelfWriteTracker } from '../fs/selfWriteTracker'
import { UtilityProcessWatchService } from '../fs/watchService'

const workspaceScanMetrics = new Map<string, { fileCount: number; directoryCount: number }>()

export const watchService = new UtilityProcessWatchService((rootPath) => ({
  fileCount: workspaceScanMetrics.get(rootPath)?.fileCount ?? 0,
  directoryCount: workspaceScanMetrics.get(rootPath)?.directoryCount ?? 0
}))

// Self-write tracking: the window that saved a file already holds its content,
// so that window skips events only while the disk hash still matches. Other windows with
// the same file open still hear about it and can reload or flag a conflict.
export const selfWrites = new SelfWriteTracker()

export async function scanWorkspaceWithTiming(
  rootPath: string,
  reason: string,
  signal?: AbortSignal,
  onProgress?: (entries: number) => void
): Promise<FileNode[]> {
  const started = Date.now()
  const { showHiddenFiles, shownHiddenPaths, deferredFolders } = readExplorerSettings(rootPath)
  const files = await scanDirectoryAsync(rootPath, {
    showHiddenFiles,
    shownHiddenPaths,
    signal,
    onProgress,
    deferredPaths: deferredFolders
  })
  const directoryCount = files.filter((file) => file.isDir).length
  workspaceScanMetrics.set(rootPath, { fileCount: files.length, directoryCount })
  logDiagnostic({
    category: 'workspace-scan',
    reason,
    ms: Date.now() - started,
    entries: files.length,
    folders: directoryCount,
    notes: files.filter((file) => !file.isDir && file.name.toLowerCase().endsWith('.md')).length
  })
  return files
}

export function emitFileOperationChange(
  windowId: number,
  rootPath: string | null,
  changes: FileChange[]
): void {
  if (!rootPath) return
  watchService.emitFileOperationChange(windowId, changes)
}

/**
 * Adds `filePath` to the renderer tree. A folder arrives with its whole
 * subtree: a delete of the move source already dropped the old children, and
 * the watcher may not be watching deep enough to report the new ones.
 */
export async function emitAddedFileOperationChange(
  windowId: number,
  rootPath: string | null,
  filePath: string
): Promise<void> {
  if (!rootPath) return
  const node = watchService.createFileNode(rootPath, filePath)
  if (!node) return
  const changes: FileChange[] = [{ op: 'add', node, isDir: node.isDir }]
  if (node.isDir) {
    const { showHiddenFiles, shownHiddenPaths, deferredFolders } = readExplorerSettings(rootPath)
    const descendants = await scanDirectoryAsync(rootPath, {
      showHiddenFiles,
      shownHiddenPaths,
      startPath: filePath,
      deferredPaths: deferredFolders
    }).catch((error) => {
      console.warn('[IPC] subtree scan failed:', filePath, error)
      return [] as FileNode[]
    })
    // Parents before children, so the renderer never sees a false orphan.
    descendants.sort((a, b) => a.id.split(sep).length - b.id.split(sep).length)
    for (const child of descendants) changes.push({ op: 'add', node: child, isDir: child.isDir })
  }
  emitFileOperationChange(windowId, rootPath, changes)
}

export function emitDeletedFileOperationChange(
  windowId: number,
  rootPath: string | null,
  filePath: string,
  isDir: boolean
): void {
  emitFileOperationChange(windowId, rootPath, [{ op: 'delete', path: filePath, isDir }])
}
