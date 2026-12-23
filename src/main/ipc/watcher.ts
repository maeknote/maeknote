// Watching a workspace, and the rescans and checks that make up for changes the watcher missed.

import { existsSync } from 'fs'
import { basename, resolve, sep } from 'path'
import { IPC_CHANNELS } from '../../shared/constants'
import type {
  FileChangeList,
  FileDiskStat,
  PathsExistOptions,
  ReconcileDirectoriesRequest,
  ReconcileDirectoriesResult,
  RescanDirectoryRequest,
  RescanDirectoryResult,
  RescanWorkspaceResult,
  ScanFolderRequest,
  ScanFolderResult,
  StopWatchingRequest,
  WatchScope,
  WatchStatusEvent
} from '../../shared/types'
import {
  handleBacklinkFileEvent,
  handleBacklinkFolderEvent,
  reconcileWorkspaceBacklinks
} from '../backlinks/backlinkService'
import { readExplorerSettings } from '../fs/explorerSettings'
import { reconcileDirectories, rescanDirectoryShallow, scanDirectoryAsync } from '../fs/fileSystem'
import { workspacePathsExist } from '../fs/workspacePathsExist'
import { workspaceStatBatch } from '../fs/workspaceStatBatch'
import { handleDatabaseFileEvent } from '../maek/databaseSync'
import type { IpcRegistrar } from '../security/ipc'
import { windowWorkspaceContexts } from '../windows/windowState'
import { scanWorkspaceWithTiming, selfWrites, watchService } from '../workspace/watching'

export function registerWatcherHandlers(ipcMain: IpcRegistrar): void {
  // Start watching a directory
  ipcMain.handle(IPC_CHANNELS.WATCH_START, (event, rootPath: string): { success: boolean } => {
    const windowId = event.sender.id
    const webContents = event.sender

    // Helper: notify renderer that a database's rows have been re-indexed.
    const notifyDatabaseRowsChanged = (databaseId: string): void => {
      if (!webContents.isDestroyed()) {
        webContents.send(IPC_CHANNELS.DB_ROWS_CHANGED, { workspacePath: rootPath, databaseId })
      }
    }

    watchService.start(windowId, webContents, rootPath, {
      // Tree-structure changes (add/delete) via EventDam
      onTreeChanges: (changes: FileChangeList) => {
        if (!webContents.isDestroyed()) {
          webContents.send(IPC_CHANNELS.FILE_CHANGES, changes)
        }
        // Forward add/delete events to the database layer so indexed folders stay in sync.
        for (const change of changes.changes) {
          const absolutePath = change.op === 'add' ? change.node?.id : change.path
          if (!absolutePath) continue
          const eventKind = change.op === 'add' ? 'add' : 'unlink'
          // The backlink index follows every note, including those inside a folder
          // that was added or removed as a whole.
          void (
            change.isDir
              ? handleBacklinkFolderEvent(rootPath, eventKind, absolutePath)
              : handleBacklinkFileEvent(rootPath, eventKind, absolutePath)
          ).catch((error) => console.error('[backlinks] watcher event failed:', error))
          if (change.isDir) continue
          void handleDatabaseFileEvent(rootPath, eventKind, absolutePath).then((touched) =>
            touched.forEach(notifyDatabaseRowsChanged)
          )
        }
      },
      // File content changes (bypasses EventDam)
      onContentChanged: (filePath: string) => {
        // Update SQLite index even for self-writes so aggregates stay fresh,
        // but only broadcast the content change to other subscribers when it
        // wasn't our own write (to avoid reload loops in the open editor tab).
        void handleDatabaseFileEvent(rootPath, 'change', filePath).then((touched) =>
          touched.forEach(notifyDatabaseRowsChanged)
        )
        void handleBacklinkFileEvent(rootPath, 'change', filePath).catch((error) =>
          console.error('[backlinks] content change failed:', error)
        )

        void selfWrites.matches(filePath, webContents.id).then((selfWrite) => {
          if (!webContents.isDestroyed() && !selfWrite)
            webContents.send(IPC_CHANNELS.FILE_CONTENT_CHANGED, filePath)
        })
      },
      onStatus: (status, degradedRoots) => {
        if (webContents.isDestroyed()) return
        const payload: WatchStatusEvent = { rootPath, status, degradedRoots }
        webContents.send(IPC_CHANNELS.WATCH_STATUS, payload)
      }
    })

    // Index links on open: only notes changed since the last session are read.
    void reconcileWorkspaceBacklinks(rootPath).catch((error) =>
      console.error('[backlinks] reconcile failed:', error)
    )

    return { success: true }
  })

  ipcMain.handle(
    IPC_CHANNELS.WATCH_UPDATE_SCOPE,
    (event, scope: WatchScope): { success: boolean } => {
      return { success: watchService.updateScope(event.sender.id, scope) }
    }
  )

  // Stop watching
  ipcMain.handle(
    IPC_CHANNELS.WATCH_STOP,
    (event, req: StopWatchingRequest = {}): { success: boolean } => {
      watchService.stop(event.sender.id, {
        traceId: req.traceId,
        reason: req.reason ?? 'renderer-stopWatching',
        expectedRootPath: req.expectedRootPath ?? null
      })
      return { success: true }
    }
  )

  // Partial rescan of a single directory.
  // Used by the renderer's orphan-recovery flow to rebuild a branch when
  // chokidar drops `addDir` events. See `rescanDirectoryShallow` for details.
  ipcMain.handle(
    IPC_CHANNELS.FS_RESCAN_DIRECTORY,
    async (event, req: RescanDirectoryRequest): Promise<RescanDirectoryResult> => {
      try {
        const watcherRoot = watchService.getRootPath(event.sender.id)
        if (!watcherRoot || watcherRoot !== req.rootPath) {
          return { success: false, error: 'Workspace mismatch' }
        }
        const normalizedTarget = resolve(req.absPath)
        const normalizedRoot = resolve(req.rootPath)
        const isInside =
          normalizedTarget === normalizedRoot || normalizedTarget.startsWith(normalizedRoot + sep)
        if (!isInside) {
          return { success: false, error: 'Path outside workspace' }
        }
        const changes = await rescanDirectoryShallow(normalizedTarget, normalizedRoot)
        // Override the `rootPath` so the renderer's workspace-match guard
        // accepts the batch (rescanDirectoryShallow defaults to absPath).
        const payload: FileChangeList = { ...changes, rootPath: req.rootPath }
        return { success: true, changes: payload }
      } catch (error) {
        console.error('[IPC] rescanDirectory error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        }
      }
    }
  )

  // Read one folder's whole subtree (a folder loaded when opened).
  ipcMain.handle(
    IPC_CHANNELS.FS_SCAN_FOLDER,
    async (event, req: ScanFolderRequest): Promise<ScanFolderResult> => {
      try {
        const rootPath =
          watchService.getRootPath(event.sender.id) ??
          windowWorkspaceContexts.get(event.sender.id) ??
          null
        if (!rootPath || rootPath !== req.rootPath) {
          return { success: false, error: 'Workspace mismatch' }
        }
        const target = resolve(req.absPath)
        if (!target.startsWith(resolve(rootPath) + sep)) {
          return { success: false, error: 'Path outside workspace' }
        }
        const { showHiddenFiles, shownHiddenPaths, deferredFolders } =
          readExplorerSettings(rootPath)
        const files = await scanDirectoryAsync(rootPath, {
          showHiddenFiles,
          shownHiddenPaths,
          startPath: target,
          deferredPaths: deferredFolders
        })
        return { success: true, files }
      } catch (error) {
        console.error('[IPC] scanFolder error:', error)
        return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
      }
    }
  )

  // Compare visible folders with disk and return the difference.
  // Catches events the watcher dropped or never watched (reduced mode depth).
  ipcMain.handle(
    IPC_CHANNELS.FS_RECONCILE_DIRECTORIES,
    async (event, req: ReconcileDirectoriesRequest): Promise<ReconcileDirectoriesResult> => {
      try {
        const watcherRoot = watchService.getRootPath(event.sender.id)
        if (!watcherRoot || watcherRoot !== req.rootPath) {
          return { success: false, error: 'Workspace mismatch' }
        }
        if (!watchService.checkRootAvailable(event.sender.id))
          return { success: false, error: 'Workspace folder not found' }
        const changes = await reconcileDirectories(req.rootPath, req.directories)
        return { success: true, changes }
      } catch (error) {
        console.error('[IPC] reconcileDirectories error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        }
      }
    }
  )

  // Full workspace rescan triggered by the manual refresh button.
  ipcMain.handle(
    IPC_CHANNELS.FS_RESCAN_WORKSPACE,
    async (event): Promise<RescanWorkspaceResult> => {
      try {
        // Before its watcher starts (a tree still loading), the window's
        // workspace context names the root.
        const watchedRoot = watchService.getRootPath(event.sender.id)
        const rootPath = watchedRoot ?? windowWorkspaceContexts.get(event.sender.id) ?? null
        if (!rootPath) {
          return { success: false, error: 'No active workspace' }
        }
        if (
          watchedRoot ? !watchService.checkRootAvailable(event.sender.id) : !existsSync(rootPath)
        ) {
          return { success: false, error: 'Workspace path no longer exists' }
        }
        // A manual refresh is also the way back from a watcher that gave up.
        if (watchedRoot) watchService.retryFailed(event.sender.id)
        const rootName = basename(rootPath)
        const files = await scanWorkspaceWithTiming(rootPath, 'rescan-workspace')
        return { success: true, data: { rootPath, rootName, files } }
      } catch (error) {
        console.error('[IPC] rescanWorkspace error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        }
      }
    }
  )

  // Batch metadata for visible-tab drift checks.
  ipcMain.handle(
    IPC_CHANNELS.FS_STAT_BATCH,
    async (event, paths: string[]): Promise<Array<FileDiskStat | null>> => {
      return workspaceStatBatch(windowWorkspaceContexts.get(event.sender.id), paths)
    }
  )

  // Existence check for a batch of paths inside the window's
  // workspace root. `exact` (default) compares names exactly: orphan tabs use it
  // to confirm an external delete. `openable` asks the file system, which on
  // macOS ignores case and NFC/NFD: missing note links use it, so a link is
  // marked missing only when opening it would fail.
  ipcMain.handle(
    IPC_CHANNELS.FS_PATHS_EXIST,
    async (event, paths: string[], options?: PathsExistOptions): Promise<boolean[]> => {
      const root = watchService.getRootPath(event.sender.id)
      return workspacePathsExist(root, paths, options)
    }
  )
}
