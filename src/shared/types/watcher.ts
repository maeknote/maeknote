// File changes reported by the watcher, and rescans that make up for missed ones.

import type { FileNode, ScanResult } from './workspace'

export interface StopWatchingRequest {
  traceId?: string
  reason?: string
  expectedRootPath?: string | null
}

/**
 * Raw file system event type from chokidar
 */
export type FileChangeType = 'add' | 'unlink' | 'addDir' | 'unlinkDir' | 'change'

/**
 * Raw event from chokidar (before batching)
 */
export interface RawFileEvent {
  type: FileChangeType
  path: string
  timestamp: number
}

export interface WatchScope {
  openFilePaths: string[]
  databaseFolderPaths: string[]
  expandedFolderPaths: string[]
}

/**
 * A single file change operation (after batching/deduplication)
 */
export interface FileChange {
  /** Operation type */
  op: 'add' | 'delete'
  /** The FileNode being added */
  node?: FileNode
  /** For deletions: the path to remove */
  path?: string
  /** Whether this is a directory */
  isDir: boolean
}

/**
 * Batched change list sent from main to renderer
 */
export interface FileChangeList {
  /** Workspace root this change applies to */
  rootPath: string
  /** Watch session that produced the batch; used to reject stale workspace events. */
  sessionId?: string
  /** Sequence number for ordering (monotonically increasing) */
  seq: number
  /** Ordered list of changes to apply */
  changes: FileChange[]
  /**
   * What produced this batch:
   * - `watcher`: a file-system event from the watcher worker (external change).
   * - `operation`: an in-app file operation (create/rename/move/delete).
   * - `rescan`: a shallow rescan or reconcile snapshot.
   * Used by the renderer to decide whether a delete should orphan a tab (only
   * external deletes do). Does not affect `isStaleBatch`.
   */
  origin?: 'watcher' | 'operation' | 'rescan'
}

/**
 * Result of applying changes to the file tree
 */
export interface ApplyChangesResult {
  /** New file array after changes */
  files: FileNode[]
  /** Net number of nodes added by the batch (not intermediate churn) */
  added: number
  /** Net number of nodes removed by the batch (not intermediate churn) */
  deleted: number
  /**
   * Absolute paths of parent directories referenced by newly added nodes
   * but missing from the tree. Caller may trigger a partial rescan to
   * recover the missing branch (chokidar can drop `addDir` events on macOS).
   */
  orphanParents: string[]
}

/**
 * Request payload for the partial directory rescan IPC.
 */
/** Reads the whole subtree of one folder inside the workspace. */
export interface ScanFolderRequest {
  /** Workspace root the caller is currently bound to. */
  rootPath: string
  /** Absolute path of the folder (must be inside the workspace). */
  absPath: string
}

export type ScanFolderResult =
  | { success: true; files: FileNode[] }
  | { success: false; error: string }

export interface RescanDirectoryRequest {
  /** Absolute path of the directory to rescan (must be inside the workspace). */
  absPath: string
  /** Workspace root the caller is currently bound to. */
  rootPath: string
}

/**
 * Response payload for the partial directory rescan IPC.
 *
 * Returns a `FileChangeList` shaped like the watcher's broadcasts so the
 * renderer can feed it back through `applyFileChanges` unchanged. Only
 * additions are emitted — deletions remain chokidar's responsibility.
 */
/**
 * How `pathsExist` decides that a path exists:
 * - `exact`: the name matches the directory entry exactly (default).
 * - `openable`: the file system finds it, so opening it would succeed
 *   (on macOS case and NFC/NFD are ignored).
 */
export interface FileDiskStat {
  mtimeMs: number
  size: number
}

export interface PathsExistOptions {
  match?: 'exact' | 'openable'
}

export type RescanDirectoryResult =
  | { success: true; changes: FileChangeList }
  | { success: false; error: string }

/**
 * Response payload for a full workspace rescan triggered by the manual
 * refresh button. Returns the same shape as `ScanResult`.
 */
export type RescanWorkspaceResult =
  | { success: true; data: ScanResult }
  | { success: false; error: string }

/** One folder to compare against disk, with the child ids the tree holds for it. */
export interface ReconcileDirectory {
  /** Absolute folder path (the workspace root for root-level entries). */
  path: string
  /** Absolute ids of the folder's direct children currently in the tree. */
  knownChildren: string[]
}

/** Request for the periodic tree/disk comparison of visible folders. */
export interface ReconcileDirectoriesRequest {
  rootPath: string
  directories: ReconcileDirectory[]
}

export type ReconcileDirectoriesResult =
  | { success: true; changes: FileChangeList }
  | { success: false; error: string }

/**
 * Watcher health pushed to the renderer.
 * - `recovered`: the watcher restarted after a crash; events may have been missed.
 * - `stopped`: restarts kept failing and live updates are off until a refresh.
 */
export interface WatchStatusEvent {
  degradedRoots?: string[]
  rootPath: string
  status:
    | 'recovered'
    | 'stopped'
    | 'rootMissing'
    | 'rootRestored'
    | 'degraded'
    | 'busy'
    | 'idle'
    | 'resync'
}
