// Shared Types for IPC Communication
// Both Main and Renderer processes should import from here
import type { MarkdownAdmissionFailure } from './documentAdmission'
import type { NoteMediaKind } from './noteMedia'

/**
 * Represents a file or directory in the file system tree.
 * Uses flat array structure compatible with react-arborist.
 */
export interface FileNode {
  /** Unique identifier - absolute file system path */
  id: string
  /** File or folder name (including extension) */
  name: string
  /** Parent folder's absolute path, null for root-level items */
  parent: string | null
  /** True if this node is a directory */
  isDir: boolean
  /** True if this directory is registered as a database (rendered as a single note in the tree) */
  isSymlink?: boolean
  isDatabase?: boolean
  /** When true, this database folder is being browsed as a regular folder in the tree */
  browseAsFolder?: boolean
  /**
   * A folder listed in `deferredFolders` whose contents were not read: the
   * scan stops at it and the tree loads it when the folder is opened.
   */
  deferred?: boolean
}

/**
 * Result of scanning a directory
 */
export interface ScanResult {
  /** Absolute path to the scanned root directory */
  rootPath: string
  /** Display name of the root folder */
  rootName: string
  /** Flat array of all files and folders */
  files: FileNode[]
}

/**
 * Response type for the openDirectory IPC call
 */
export type OpenDirectoryResult =
  | {
      success: true
      data: ScanResult
    }
  | {
      success: false
      error: string
      cancelled?: boolean
    }

export interface PickDirectoryRequest {
  purpose?: 'workspace' | 'workspace-parent'
  defaultPath?: string
  title?: string
}

export type PickDirectoryResult =
  | {
      success: true
      path: string
    }
  | {
      success: false
      error: string
      cancelled?: boolean
    }

/**
 * Result of checking the last workspace path
 */
export interface LastWorkspaceResult {
  /** Path exists and is accessible */
  valid: boolean
  /** Stored path (even if invalid) */
  path: string | null
}

/**
 * Request to open a specific workspace path
 */
export interface OpenWorkspacePathRequest {
  path: string
  /** Lets the renderer cancel this open's scan via `cancelWorkspaceOpen`. */
  requestId?: string
}

/** Main → renderer: how far the scan of one `openWorkspacePath` call has got. */
export interface WorkspaceScanProgressEvent {
  requestId: string
  /** Entries (files and folders) found so far. */
  entries: number
}

/** Per-workspace explorer preferences (`.maek/explorer-settings.json`). */
export interface ExplorerSettings {
  watchMode?: 'native' | 'polling'
  excludePatterns?: string[]
  respectGitignore?: boolean
  /** Show every dot-prefixed file/folder. Fixed exclusions (`.git`, ...) are unaffected. */
  showHiddenFiles: boolean
  /** Workspace-relative paths of hidden entries shown even when `showHiddenFiles` is off. */
  shownHiddenPaths: string[]
  /**
   * Workspace-relative folders whose "large folder, exclude it?" hint the user
   * dismissed. The hint never comes back for these.
   */
  dismissedFolderHints?: string[]
  /**
   * Workspace-relative folders that are listed but not read until opened in
   * the tree. Their notes still count for backlinks and All notes.
   */
  deferredFolders?: string[]
}

/** A dot-prefixed entry found in the workspace, for the settings list. */
export interface HiddenEntry {
  /** Workspace-relative, '/'-separated path. */
  path: string
  isDir: boolean
}

export type ListHiddenEntriesResult =
  | { success: true; entries: HiddenEntry[]; truncated: boolean }
  | { success: false; error: string }

export type GetExplorerSettingsResult =
  | { success: true; settings: ExplorerSettings }
  | { success: false; error: string }

export interface SetExplorerSettingsRequest {
  rootPath: string
  settings: ExplorerSettings
}

export type SetExplorerSettingsResult =
  | { success: true; settings: ExplorerSettings }
  | { success: false; error: string }

export interface StopWatchingRequest {
  traceId?: string
  reason?: string
  expectedRootPath?: string | null
}

/**
 * Result of opening a workspace by path (no dialog)
 */
export type OpenWorkspacePathResult =
  | { success: true; data: ScanResult }
  | { success: false; error: string; invalidPath?: boolean; cancelled?: boolean }

export interface WorkspaceBootstrapState {
  requiresSetup: boolean
  suggestedRootPath: string
  defaultFolderName: string
}

export type GetWorkspaceBootstrapStateResult =
  | { success: true; state: WorkspaceBootstrapState }
  | { success: false; error: string }

export interface CreateInitialWorkspaceRequest {
  parentPath: string
  folderName: string
}

export type CreateInitialWorkspaceErrorCode =
  | 'ALREADY_EXISTS'
  | 'INVALID_PARENT'
  | 'INVALID_NAME'
  | 'UNKNOWN'

export type CreateInitialWorkspaceResult =
  | {
      success: true
      data: ScanResult
      workspace: MaekWorkspace
    }
  | {
      success: false
      error: string
      code: CreateInitialWorkspaceErrorCode
    }

export type WindowLaunchTargetKind = 'workspace' | 'folder' | 'file'

export interface WindowLaunchContext {
  workspacePath: string
  targetPath: string | null
  targetKind: WindowLaunchTargetKind
}

export type GetWindowLaunchContextResult =
  | { success: true; context: WindowLaunchContext | null }
  | { success: false; error: string }

export interface SetWindowWorkspaceContextRequest {
  workspacePath: string | null
}

/**
 * Tab session role for a window relative to a workspace.
 * - 'owner': may write tabs.json. Exactly one owner per workspace at any time.
 * - 'follower': restores tabs.json on start but does not save.
 */
export type TabSessionRole = 'owner' | 'follower'

export interface GetTabSessionRoleRequest {
  workspacePath: string
}

export type GetTabSessionRoleResult =
  | { success: true; role: TabSessionRole }
  | { success: false; error: string }

export interface TabSessionRoleChangedPayload {
  workspacePath: string
  role: TabSessionRole
}

export interface SetPinchZoomEnabledRequest {
  enabled: boolean
}

export interface OpenWorkspaceInNewWindowRequest {
  workspacePath: string
}

export interface OpenPathInNewWindowRequest {
  workspacePath: string
  targetPath: string
  targetKind: Extract<WindowLaunchTargetKind, 'folder' | 'file'>
}

export type OpenInNewWindowResult = { success: true } | { success: false; error: string }

export interface OpenExternalUrlRequest {
  url: string
}

export type OpenExternalUrlResult = { success: true } | { success: false; error: string }

// ========================================
// File Watcher Types
// ========================================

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

// ========================================
// File Move Types
// ========================================

/**
 * Request to move a file or folder
 */
export interface MoveFileRequest {
  /** Source absolute path */
  sourcePath: string
  /** Destination absolute path (including new name) */
  destPath: string
}

/**
 * Error codes for move operations
 */
export type MoveErrorCode =
  | 'NAME_CONFLICT'
  | 'SELF_REFERENCE'
  | 'PERMISSION_DENIED'
  | 'NOT_FOUND'
  | 'UNKNOWN'

/**
 * Result of a file move operation
 */
/** Notes whose links the app rewrote after a move (absolute paths). */
export interface LinksUpdated {
  files: string[]
  links: number
}

export type MoveFileResult =
  | { success: true; linksUpdated?: LinksUpdated }
  | { success: false; error: string; code: MoveErrorCode }

// ========================================
// File Read/Write Types
// ========================================

/**
 * Request to read a file's content
 */
export interface ReadFileRequest {
  filePath: string
}

export type PreviewFormat =
  | 'pdf'
  | 'docx'
  | 'csv'
  | 'xlsx'
  | 'pptx'
  | 'image'
  | 'video'
  | 'text'
  | 'code'
  | 'html'
export type PreviewRendererKind =
  | 'pdf'
  | 'docx-html'
  | 'pptx-flat'
  | 'sheet'
  | 'image'
  | 'text'
  | 'html'
export type PreviewSourceOrigin = 'original' | 'derived'

export interface GetFileViewKindRequest {
  filePath: string
}

export type GetFileViewKindResult =
  | { success: true; viewKind: 'editor'; previewFormat: null }
  | { success: true; viewKind: 'preview'; previewFormat: PreviewFormat }
  | { success: true; viewKind: 'unsupported'; previewFormat: null }
  | { success: false; error: string }

export interface MediaStreamInfo {
  token: string
  url: string
  mime: string
  size: number
}

export type OpenMediaStreamResult =
  | ({ success: true } & MediaStreamInfo)
  | { success: false; error: string }

export interface ReadPreviewSourceRequest {
  filePath: string
  preferredFormat?: PreviewFormat
}

export type ReadPreviewSourceResult =
  | {
      success: true
      filePath: string
      originalFormat: PreviewFormat
      rendererKind: PreviewRendererKind
      diskStat: FileDiskStat
      sourceOrigin: PreviewSourceOrigin
      derivedFromFormat: Exclude<PreviewFormat, 'pdf' | 'csv' | 'xlsx' | 'image'> | null
      fallbackReason: string | null
      size: number
      mime: string | null
      bytes: ArrayBuffer
      /** Present for HTML previews: the mounted page the iframe loads. */
      htmlPage?: CustomPageMountInfo
    }
  | { success: false; error: string }

// ============================================
// HTML page runtime (custom pages)
// ============================================

/**
 * `manifest`: the page declared its files in `maek.page.json`/`<page>.maek.json`.
 * `free`: no manifest; the page edits text files in its own folder by path
 * after the user allows it once.
 */
export type CustomPageMode = 'manifest' | 'free'

export interface CustomPageMountInfo {
  mountId: string
  /** `maek-preview://p-<hash>/_pages/<mount>/<page path>` */
  pageUrl: string
  mode: CustomPageMode
  /** Workspace-relative path of the page HTML. */
  page: string
  /** Folder a free page may edit ("" is the workspace root). */
  scope: string
  /** Whether the page can save without asking first. */
  granted: boolean
  /** False when the page is outside a workspace and can only be viewed. */
  writable: boolean
  pageId: string | null
  title: string | null
}

/** `save`: write files in the page folder. `read`: query note properties across the workspace. */
export type CustomPagePermissionKind = 'save' | 'read'

/** A free page waiting for the user to allow its first save or its first note query. */
export interface CustomPagePermissionRequest {
  requestId: string
  kind: CustomPagePermissionKind
  mountId: string
  page: string
  scope: string
  /** Workspace-relative paths the page tried to save. */
  files: string[]
}

export interface CustomPagePermissionEvent extends CustomPagePermissionRequest {
  status: 'pending' | 'closed'
}

export interface CustomPageGrantEvent {
  /** Workspace real path the grant belongs to. */
  root: string
  page: string
  granted: boolean
}

export interface CustomPageState {
  mode: CustomPageMode
  page: string
  scope: string
  granted: boolean
  writable: boolean
  pending: CustomPagePermissionRequest | null
  /** True once the page loaded `_api/page.js`; false means it is not connected to the page API. */
  pageApiRequested: boolean
}

export type CustomPageStateResult =
  | { success: true; state: CustomPageState }
  | { success: false; error: string }

export interface CustomPageDecideRequest {
  requestId: string
  allow: boolean
}

export interface CustomPageSetGrantRequest {
  mountId: string
  granted: boolean
}

export type CustomPageActionResult = { success: true } | { success: false; error: string }

export interface OpenFileInDefaultAppRequest {
  filePath: string
}

export type OpenFileInDefaultAppResult = { success: true } | { success: false; error: string }

/**
 * What a save expects to find on disk: the bytes the editor last read or
 * wrote. A save whose baseline no longer matches the file is a conflict.
 */
export interface FileBaseline {
  /** sha256 of the file bytes. The conflict check compares this. */
  hash: string
  /** Floored mtime. Informational; mtime-only changes are not conflicts. */
  mtimeMs: number
  size: number
}

/**
 * Result of reading a file
 */
export type ReadFileResult =
  | {
      success: true
      kind: 'blocked'
      filePath: string
      size: number
      mime: string | null
      isBinary: false
      reason: MarkdownAdmissionFailure
    }
  | {
      success: true
      kind: 'markdown'
      filePath: string
      content: string
      size: number
      mime: 'text/markdown'
      isBinary: false
      baseline: FileBaseline
    }
  | {
      success: true
      kind: 'text'
      filePath: string
      content: string
      size: number
      mime: string | null
      isBinary: false
      baseline: FileBaseline
    }
  | {
      success: true
      kind: 'unsupported'
      filePath: string
      size: number
      mime: string | null
      isBinary: boolean
    }
  | { success: false; error: string }

/**
 * Request to write content to a file
 */
export interface WriteFileRequest {
  filePath: string
  content: string
  /**
   * The disk state this content was edited against. When given, the write is
   * refused with a conflict if the file changed or disappeared since then.
   * Omit for files the caller creates or owns outright (settings, templates).
   */
  base?: FileBaseline | null
  /** Write even when `base` no longer matches or the file is gone. */
  force?: boolean
  /** Fail with `EXISTS` instead of replacing an existing file. */
  createOnly?: boolean
}

export type WriteFileOptions = Omit<WriteFileRequest, 'filePath' | 'content'>

export type WriteFileErrorCode =
  | 'CONFLICT_CHANGED'
  | 'CONFLICT_DELETED'
  | 'PERMISSION'
  | 'NO_SPACE'
  | 'NOT_FOUND'
  | 'IS_DIRECTORY'
  | 'EXISTS'
  | 'UNKNOWN'

/**
 * Result of writing a file. A successful write returns the new baseline so the
 * next save can be checked against it.
 */
export type WriteFileResult =
  | { success: true; baseline: FileBaseline }
  | { success: false; error: string; code: WriteFileErrorCode }

export function isWriteConflict(code: WriteFileErrorCode): boolean {
  return code === 'CONFLICT_CHANGED' || code === 'CONFLICT_DELETED'
}

// ========================================
// File Delete Types
// ========================================

export interface DeleteFileRequest {
  requireUndo?: boolean
  captureUndo?: boolean
  filePath: string
  /** Permanently delete (skip the Trash). Used to retry after a trash failure. */
  permanent?: boolean
}

export type DeleteErrorCode = 'NOT_FOUND' | 'PERMISSION_DENIED' | 'TRASH_FAILED' | 'UNKNOWN'

export type DeleteFileResult =
  | { success: true; undoToken: string | null }
  | { success: false; error: string; code: DeleteErrorCode }

// ========================================
// File Copy (Duplicate) Types
// ========================================

export interface CopyFileRequest {
  sourcePath: string
  destDir: string
}

export type CopyFileResult = { success: true; destPath: string } | { success: false; error: string }

// ========================================
// Clipboard File Paths
// ========================================

export type ReadClipboardFilePathsResult =
  | { success: true; filePaths: string[] }
  | { success: false; error: string }

// ========================================
// File Import (External Drop) Types
// ========================================

export interface ImportFileRequest {
  sourcePath: string
  destDir: string
}

export type ImportFileResult =
  | { success: true; destPath: string }
  | { success: false; error: string }

// ========================================
// File/Folder Create Types
// ========================================

export interface CreateFileRequest {
  filePath: string
}

export type CreateFileResult = { success: true } | { success: false; error: string }

export interface CreateFolderRequest {
  folderPath: string
}

export type CreateFolderResult = { success: true } | { success: false; error: string }

// ========================================
// Editor Image Import Types
// ========================================

export interface OpenEditorImageDialogRequest {
  defaultPath?: string
  kind?: NoteMediaKind
}

export type OpenEditorImageDialogResult =
  | { success: true; filePaths: string[] }
  | { success: false; error: string; cancelled?: boolean }

export interface NoteImageImportFileSource {
  kind: 'file'
  filePath: string
}

export interface NoteImageImportClipboardSource {
  kind: 'clipboard'
  fileName: string
  mimeType: string
  dataBase64: string
}

export type NoteImageImportSource = NoteImageImportFileSource | NoteImageImportClipboardSource

export interface ImportNoteImagesRequest {
  notePath: string
  sources: NoteImageImportSource[]
}

export type ReadEditorClipboardSourcesResult =
  | { success: true; sources: NoteImageImportSource[] }
  | { success: false; error: string }

export interface ImportedNoteImage {
  fileName: string
  assetPath: string
  relativePath: string
  mimeType: string
  alt: string
}

export type ImportNoteImagesResult =
  | { success: true; imported: ImportedNoteImage[]; errors: string[] }
  | { success: false; error: string }

// ========================================
// App Settings Types
// ========================================

export interface AppSettingsData {
  theme: 'light' | 'dark' | 'system'
  keyColor: 'red' | 'blue' | 'green' | 'purple' | 'orange' | 'pink'
  /** Missing in older settings; confirmation is enabled unless explicitly false. */
  confirmExternalLinks?: boolean
  editor: {
    fontFamily: string
    fontSize: number
    lineSpacing: number
  }
  layout: {
    isLeftCollapsed: boolean
    /** Sidebar width in px. Missing in settings saved before v1.2. */
    leftWidth?: number
    /** Unused since the right panel was removed; kept so older settings files still parse. */
    isRightCollapsed?: boolean
    /** Unused since the right panel was removed. */
    rightWidth?: number
  }
}

export type GetAppSettingsResult =
  | { success: true; settings: AppSettingsData }
  | { success: false; error: string }

export type SetAppSettingsResult = { success: true } | { success: false; error: string }

// ========================================
// Agent Skills (bundled skill installer)
// ========================================

/** Folders the installer writes to. Several tools can read the same folder. */
export type AgentSkillTargetId = 'claude' | 'agents' | 'antigravity' | 'opencode'

/** Tools the user picks when installing a skill. */
export type AgentSkillAgentId =
  | 'claude-code'
  | 'codex'
  | 'cursor'
  | 'copilot'
  | 'antigravity'
  | 'opencode'

export type AgentSkillInstallState =
  | 'not-installed'
  | 'current'
  | 'outdated'
  | 'modified'
  | 'unmanaged'

/** One subcommand of a skill, such as `edit` for `maek-database`. */
export interface AgentSkillCommand {
  /** Lowercase word that follows the skill name. */
  name: string
  /** One line for the card. */
  description: string
  /** The start of a request that picks this command; the user finishes it with their own words. */
  requestStarter: string
}

export interface BundledAgentSkillInfo {
  id: string
  displayName: string
  description: string
  /** The start of a request the user pastes into an agent and finishes with their own words. */
  requestStarter: string
  /** An example of how to finish it. */
  requestHint: string | null
  /** Subcommands, in the order the skill declares them. Empty when the skill has none. */
  commands: AgentSkillCommand[]
  skillVersion: string
  /** Page API version the skill targets; null when the skill does not use the page API. */
  apiVersion: string | null
}

export interface AgentSkillInstallEntry {
  skillId: string
  state: AgentSkillInstallState
  installedVersion: string | null
  bundledVersion: string
}

export interface AgentSkillTargetStatus {
  id: AgentSkillTargetId
  label: string
  /** Tools that read this folder. */
  usedBy: string[]
  /** Folder shown to the user, for example `~/.claude/skills`. */
  displayPath: string
  /** True when one of the tools that use this folder looks installed. */
  detected: boolean
  skills: AgentSkillInstallEntry[]
}

export interface AgentSkillAgentInfo {
  id: AgentSkillAgentId
  label: string
  /** True when the tool looks installed on this machine. */
  detected: boolean
  /** Install folders this tool reads, best first. */
  reads: AgentSkillTargetId[]
}

export interface AgentSkillsStatus {
  bundled: BundledAgentSkillInfo[]
  agents: AgentSkillAgentInfo[]
  targets: AgentSkillTargetStatus[]
  /** Set when the same skill is installed in two folders one tool reads. */
  duplicateWarning: string | null
}

export type GetAgentSkillsStatusResult =
  | { success: true; status: AgentSkillsStatus }
  | { success: false; error: string }

export interface InstallAgentSkillRequest {
  skillId: string
  /** The tools to install for. Main picks the fewest folders that cover them. */
  agentIds: AgentSkillAgentId[]
  /** Confirm replacing a modified or unmanaged folder (a backup is made first). */
  replaceModified?: boolean
}

export type AgentSkillInstallOutcome =
  | 'installed'
  | 'updated'
  | 'unchanged'
  | 'needs-confirmation'
  | 'failed'

export interface AgentSkillInstallItemResult {
  skillId: string
  target: AgentSkillTargetId
  outcome: AgentSkillInstallOutcome
  /** State before this call. */
  previousState: AgentSkillInstallState
  backupPath?: string
  error?: string
}

export type InstallAgentSkillResult =
  | { success: true; items: AgentSkillInstallItemResult[] }
  | { success: false; error: string }

export interface UninstallAgentSkillRequest {
  target: AgentSkillTargetId
  skillId: string
}

export type UninstallAgentSkillResult =
  | { success: true; backupPath?: string }
  | { success: false; error: string }

export type GetAgentSkillPromptResult =
  | { success: true; prompt: string }
  | { success: false; error: string }

export interface AgentSkillSourceFile {
  /** Path inside the skill folder, forward slashes. */
  path: string
  content: string
  /** True when the file was cut to keep the view small. */
  truncated: boolean
}

export type GetAgentSkillSourceResult =
  | { success: true; files: AgentSkillSourceFile[] }
  | { success: false; error: string }

export interface RevealAgentSkillRequest {
  target: AgentSkillTargetId
  skillId: string
}

export type RevealAgentSkillResult = { success: true } | { success: false; error: string }

// ========================================
// .maek Workspace Types
// ========================================

/** Current version of .maek/config.json schema */
export const MAEK_CONFIG_VERSION = 1

/** Workspace metadata stored in electron-store registry */
export interface MaekWorkspace {
  /** Absolute path to workspace root */
  path: string
  /** Display name (folder name by default) */
  name: string
}

/** Workspace-specific config stored in .maek/config.json */
export interface MaekWorkspaceConfig {
  /** Schema version for future migrations */
  version: number
  /** Workspace display name */
  name: string
  /** Timestamp when .maek was created */
  createdAt: number
  /** Optional description */
  description?: string
}

/** Request to initialize .maek folder */
export interface MaekInitRequest {
  workspacePath: string
}

/** Result of .maek initialization */
export type MaekInitResult =
  | { success: true; config: MaekWorkspaceConfig; created: boolean }
  | { success: false; error: string }

/** Get all registered workspaces */
export type GetWorkspacesResult =
  | { success: true; workspaces: MaekWorkspace[] }
  | { success: false; error: string }

/** Register a workspace */
export interface RegisterWorkspaceRequest {
  workspace: MaekWorkspace
}

export type RegisterWorkspaceResult = { success: true } | { success: false; error: string }

/** Unregister a workspace */
export interface UnregisterWorkspaceRequest {
  path: string
}

export type UnregisterWorkspaceResult = { success: true } | { success: false; error: string }

// ========================================
// Tab Session Persistence Types
// ========================================

export interface PersistedTab {
  id: string
  name: string
  parentName: string
  isEphemeral: boolean
  collapsedHeadings?: string[]
  /**
   * Content kind persisted alongside the tab so non-file tabs (e.g. database folders)
   * can be restored without re-running `FILE_GET_VIEW_KIND`, which rejects non-files.
   * Optional for backward compatibility with sessions saved before this field existed.
   */
  /** Older sessions may also hold the removed 'meeting' and 'workspace-settings' kinds. */
  viewKind?: string
}

export interface PersistedTabGroup {
  id: string
  title: string
  color: string
  tabIds: string[]
  collapsed: boolean
}

export type PersistedEditorSplitLayout =
  | 'single'
  | 'columns-2'
  | 'columns-3'
  | 'rows-2'
  | 'rows-3'
  | 'grid-2x2'

export interface PersistedEditorSplitPane {
  id: string
  tabIds: string[]
  activeTabId: string | null
}

export interface PersistedEditorSplitState {
  layout: PersistedEditorSplitLayout
  activePaneId: string
  panes: PersistedEditorSplitPane[]
  sizes?: Record<string, number[]>
}

export interface PersistedLayoutSplit {
  type: 'split'
  id: string
  /** row = side by side, column = stacked. */
  direction: 'row' | 'column'
  /** Share of each child, totalling 100. */
  sizes: number[]
  children: PersistedLayoutNode[]
}

export type PersistedLayoutNode = { type: 'pane'; paneId: string } | PersistedLayoutSplit

/** One tab: its panes (document references) and how they are arranged. */
export interface PersistedViewGroup {
  id: string
  title: string
  panes: PersistedEditorSplitPane[]
  activePaneId: string
  tree: PersistedLayoutNode
}

export interface OpenBrowserPageRequest {
  filePath: string
}
export interface StopBrowserPageRequest {
  mountId: string
}
export interface RevealFileRequest {
  filePath: string
}

export type OpenBrowserPageResult =
  | { success: true; page: CustomPageMountInfo }
  | { success: false; error: string }

export type RevealFileResult = { success: true } | { success: false; error: string }

export interface TabSession {
  version: number
  activeTabId?: string | null
  tabs: PersistedTab[]
  tabGroups?: PersistedTabGroup[]
  editorSplit?: PersistedEditorSplitState
  viewGroups?: PersistedViewGroup[]
  activeViewGroupId?: string
}

export type SaveTabSessionResult = { success: true } | { success: false; error: string }
export type LoadTabSessionResult =
  | { success: true; session: TabSession }
  | { success: false; error: string }

export interface RecentFileEntry {
  lastOpenedAt: number
  openCount: number
}

export interface RecentFilesData {
  version: number
  entries: Record<string, RecentFileEntry>
}

export type SaveRecentFilesResult = { success: true } | { success: false; error: string }
export type ApplyRecentFilesResult =
  | { success: true; data: RecentFilesData }
  | { success: false; error: string }
export type LoadRecentFilesResult =
  | { success: true; data: RecentFilesData }
  | { success: false; error: string }

// ========================================
// Folder Appearance Types
// ========================================

export type FolderIconId =
  | 'star'
  | 'bookmark'
  | 'flag'
  | 'tag'
  | 'archive'
  | 'inbox'
  | 'home'
  | 'heart'
  | 'calendar'
  | 'clock'
  | 'map'
  | 'plane'
  | 'school'
  | 'book'
  | 'library'
  | 'notes'
  | 'writing'
  | 'idea'
  | 'work'
  | 'team'
  | 'meeting'
  | 'tasks'
  | 'goals'
  | 'finance'
  | 'code'
  | 'terminal'
  | 'database'
  | 'tools'
  | 'design'
  | 'media'
  | 'pin'
  | 'bell'
  | 'alert'
  | 'checkCircle'
  | 'trophy'
  | 'award'
  | 'rocket'
  | 'sparkles'
  | 'search'
  | 'settings'
  | 'folder'
  | 'fileText'
  | 'fileCode'
  | 'files'
  | 'copy'
  | 'link'
  | 'globe'
  | 'building'
  | 'factory'
  | 'landmark'
  | 'chartBar'
  | 'chartPie'
  | 'trendingUp'
  | 'listChecks'
  | 'clipboardCheck'
  | 'kanban'
  | 'timeline'
  | 'calendarDays'
  | 'timer'
  | 'hourglass'
  | 'mail'
  | 'message'
  | 'send'
  | 'phone'
  | 'video'
  | 'mic'
  | 'camera'
  | 'music'
  | 'headphones'
  | 'brush'
  | 'paintbrush'
  | 'shapes'
  | 'layers'
  | 'wand'
  | 'brain'
  | 'microscope'
  | 'flask'
  | 'calculator'
  | 'sigma'
  | 'atom'
  | 'cpu'
  | 'server'
  | 'hardDrive'
  | 'cloud'
  | 'wifi'
  | 'bug'
  | 'gitBranch'
  | 'gitPullRequest'
  | 'shield'
  | 'lock'
  | 'key'
  | 'fingerprint'
  | 'hammer'
  | 'package'
  | 'box'
  | 'truck'
  | 'shopping'
  | 'gift'
  | 'coffee'
  | 'utensils'

export type FolderIconColor = 'accent' | 'red' | 'blue' | 'green' | 'purple' | 'orange' | 'pink'

export interface FolderAppearance {
  icon: FolderIconId
  iconColor: FolderIconColor
}

export interface FolderAppearanceData {
  version: number
  folders: Record<string, FolderAppearance>
}

export type SaveFolderAppearanceResult = { success: true } | { success: false; error: string }
export type LoadFolderAppearanceResult =
  | { success: true; data: FolderAppearanceData }
  | { success: false; error: string }

/** Sidebar favorites (.maek/favorites.json). Items are workspace-relative paths in display order. */
export interface FavoritesData {
  version: number
  items: string[]
}

export type SaveFavoritesResult = { success: true } | { success: false; error: string }
export type LoadFavoritesResult =
  | { success: true; data: FavoritesData }
  | { success: false; error: string }

// Legacy types (for migration compatibility)
export type GetWorkspaceFoldersResult =
  | { success: true; folders: string[] }
  | { success: false; error: string }

export interface AddWorkspaceFolderRequest {
  folderPath: string
}

export type AddWorkspaceFolderResult = { success: true } | { success: false; error: string }

export interface RemoveWorkspaceFolderRequest {
  folderPath: string
}

export type RemoveWorkspaceFolderResult = { success: true } | { success: false; error: string }

// ========================================
// Update Types
// ========================================

/**
 * Update lifecycle status notes:
 * [L1] idle: Initial state before any update check.
 * [L2] available: A newer version is available.
 * [L3] checking: Update check is in progress.
 * [L4] downloading: Update payload is downloading.
 * [L5] downloaded: Update is downloaded and ready to install.
 * [L6] up-to-date: Current app version is the latest.
 * [L7] error: Update check/download/install trigger failed.
 */
export type UpdateLifecycleStatus =
  | 'idle'
  | 'available'
  | 'checking'
  | 'downloading'
  | 'downloaded'
  | 'up-to-date'
  | 'error'
  /** Development and self-built apps have no update feed. Never persisted. */
  | 'disabled'

/**
 * User decision notes:
 * [D1] none: No user action recorded yet.
 * [D2] deferred: User chose to update later.
 * [D3] update-now: User chose to start or retry update now.
 * [D4] restart-now: User chose to restart and apply update.
 */
export type UpdateUserDecision = 'none' | 'deferred' | 'update-now' | 'restart-now'

export interface PersistedUpdateState {
  status: UpdateLifecycleStatus
  targetVersion: string | null
  userDecision: UpdateUserDecision
  deferredAt: number | null
  lastCheckedAt: number | null
  lastError: string | null
  bannerVisible: boolean
}

export const DEFAULT_PERSISTED_UPDATE_STATE: PersistedUpdateState = {
  status: 'idle',
  targetVersion: null,
  userDecision: 'none',
  deferredAt: null,
  lastCheckedAt: null,
  lastError: null,
  bannerVisible: false
}

export interface UpdateEventPayload {
  version: string
}

export interface UpdateStateChangedPayload {
  state: PersistedUpdateState
}

export type CheckForUpdatesResult =
  | { status: 'available'; version: string }
  | { status: 'not-available' }
  | { status: 'error'; error: string }

export type GetUpdateStateResult =
  | { success: true; state: PersistedUpdateState }
  | { success: false; error: string }

export interface SetUpdateStateRequest {
  patch: Partial<PersistedUpdateState>
}

export type SetUpdateStateResult =
  | { success: true; state: PersistedUpdateState }
  | { success: false; error: string }

export type InstallUpdateNowResult = { success: true } | { success: false; error: string }

// ========================================
// Database Feature Types
// ========================================

/** Supported database view types */
export type DatabaseViewType = 'table' | 'kanban' | 'timeline' | 'calendar' | 'chart'

/** View types that can be created as database display tabs. */
export type DatabaseCustomViewType = Exclude<DatabaseViewType, 'chart'>

/** View-specific configuration for timeline view */
export interface TimelineViewConfig {
  /** date or date-range column ID used for positioning */
  dateColumnId: string | null
  /** Zoom level */
  zoom: 'day' | 'week' | 'month'
  /** Persisted sort rules. Phase 1 emits at most one rule. */
  sort?: DatabaseSortRule[]
  /** Persisted filter state. */
  filter?: DatabaseFilterState
}

/** View-specific configuration for calendar view */
export interface CalendarViewConfig {
  /** date column ID used for calendar placement */
  dateColumnId: string | null
  /** Persisted sort rules. Phase 1 emits at most one rule. */
  sort?: DatabaseSortRule[]
  /** Persisted filter state. */
  filter?: DatabaseFilterState
}

/** View-specific configuration for kanban view */
export interface KanbanViewConfig {
  /** select column ID used for grouping */
  groupColumnId: string | null
  /** Per-lane color mapping: option value → preset color key */
  laneColors?: Record<string, string>
  /**
   * Column ids the user has selected to preview on each card. The row title
   * is always shown; this controls the additional fields beneath it. When
   * empty or undefined, the card falls back to the first non-group columns.
   */
  cardFieldIds?: string[]
  /** Persisted sort rules. Phase 1 emits at most one rule. */
  sort?: DatabaseSortRule[]
  /** Persisted filter state. */
  filter?: DatabaseFilterState
}

/**
 * View-specific configuration for table view.
 *
 * All fields are optional so legacy `{ type: 'table' }` rows (written before
 * this config existed) can be normalized to `{ type: 'table', config: {} }`
 * at hydration time without any semantic drift.
 */
export interface TableViewConfig {
  /**
   * Explicit display order of columns by id. Ids no longer present in the
   * schema are ignored at render time; schema columns not listed here fall
   * back to `schema.order` sequencing. See `resolveColumnOrder` in the
   * database feature.
   */
  columnOrder?: string[]
  /** Persisted sort rules. Phase 1 emits at most one rule. */
  sort?: DatabaseSortRule[]
  /** Persisted filter state. */
  filter?: DatabaseFilterState
}

/** Discriminated union of view-specific configurations */
export type ViewTypeConfig =
  | { type: 'table'; config: TableViewConfig }
  | { type: 'kanban'; config: KanbanViewConfig }
  | { type: 'timeline'; config: TimelineViewConfig }
  | { type: 'calendar'; config: CalendarViewConfig }
  | { type: 'chart' }

export type DatabaseViewConfigByType = {
  table: TableViewConfig
  kanban: KanbanViewConfig
  timeline: TimelineViewConfig
  calendar: CalendarViewConfig
}

/** A named display view over a database's shared schema and rows. */
export interface DatabaseViewDefinition {
  id: string
  name: string
  type: DatabaseCustomViewType
  config: DatabaseViewConfigByType[DatabaseCustomViewType]
  createdAt: number
  updatedAt: number
}

/** Supported column data types for database feature */
export type DatabaseColumnType =
  | 'text'
  | 'number'
  | 'boolean'
  | 'date'
  | 'date-range'
  | 'select'
  | 'multi-select'
  | 'list'

/** Display format for number columns */
export type NumberFormat =
  | 'plain'
  | 'integer'
  | 'decimal'
  | 'percent'
  | 'currency-usd'
  | 'currency-krw'

/** Aggregation functions displayed at the bottom of a column */
export type DatabaseAggregation =
  | 'none'
  | 'count'
  | 'count-empty'
  | 'count-not-empty'
  | 'count-unique'
  | 'percent-empty'
  | 'percent-not-empty'
  | 'sum'
  | 'average'
  | 'min'
  | 'max'
  | 'median'
  | 'range'
  | 'earliest'
  | 'latest'
  | 'date-range-span'

/** Column schema definition (stored as JSON in databases.schema_json) */
export interface DatabaseColumnSchema {
  /** Stable identifier that survives column renames */
  id: string
  /** YAML key name used in frontmatter */
  name: string
  /** Value type */
  type: DatabaseColumnType
  /** Display order (ascending) */
  order: number
  /** Options list for select / multi-select */
  options?: string[]
  /** Display format for number columns */
  numberFormat?: NumberFormat
  /** Selected aggregation function */
  aggregation?: DatabaseAggregation
}

/** Value payload for date-range columns */
export interface DatabaseDateRangeValue {
  start: string | null
  end: string | null
}

/** Database metadata (one per folder) */
export interface DatabaseMeta {
  id: string
  /** Workspace-root-relative POSIX path to the database folder */
  folderPath: string
  /** Display name */
  name: string
  /** Column schema definitions */
  schema: DatabaseColumnSchema[]
  /** Named display views over the same schema and rows. */
  views: DatabaseViewDefinition[]
  /** Active view id for this database. */
  activeViewId: string
  /** Active view type for this database (defaults to 'table'). Compatibility projection. */
  viewType: DatabaseViewType
  /** Active view-specific configuration. Compatibility projection. */
  viewConfig?: ViewTypeConfig
  /**
   * @deprecated Superseded by `TableViewConfig` (sort / filter now persist
   * inside `viewConfig.config` on the `'table'` variant). Kept only for
   * backwards-compatible reads during rollout; new code should not write to
   * or read from this field.
   */
  viewState?: DatabaseViewState
  createdAt: number
  updatedAt: number
}

// --- Sort / filter view state ---

/**
 * Operator identifiers for filter conditions. A single flat union is used
 * (rather than a discriminated union per column type) so filter conditions
 * serialize cleanly and the type-compatibility check lives in one place
 * (`OPERATORS_BY_TYPE` in `filterOperators.ts`).
 */
export type DatabaseFilterOperator =
  // Common
  | 'is-empty'
  | 'is-not-empty'
  // Text
  | 'text-equals'
  | 'text-not-equals'
  | 'text-contains'
  | 'text-not-contains'
  | 'text-starts-with'
  | 'text-ends-with'
  // Number
  | 'num-eq'
  | 'num-neq'
  | 'num-gt'
  | 'num-gte'
  | 'num-lt'
  | 'num-lte'
  | 'num-between'
  // Boolean
  | 'bool-checked'
  | 'bool-unchecked'
  // Date (single + range)
  | 'date-on'
  | 'date-before'
  | 'date-after'
  | 'date-between'
  | 'date-is-today'
  | 'date-last-n-days'
  | 'date-next-n-days'
  // Select
  | 'select-is'
  | 'select-is-not'
  // Multi-select / list
  | 'list-contains'
  | 'list-not-contains'
  | 'list-contains-all'

/** A single filter condition on one column. `value` shape depends on operator. */
export interface DatabaseFilterCondition {
  /** Stable column id (survives rename) */
  columnId: string
  operator: DatabaseFilterOperator
  /** Operator-specific payload; omitted for no-argument operators. */
  value?: unknown
}

/** Filter state for a database view. Phase 1 only supports `and`. */
export interface DatabaseFilterState {
  combinator: 'and'
  conditions: DatabaseFilterCondition[]
}

export type SortDirection = 'asc' | 'desc'

export interface DatabaseSortRule {
  columnId: string
  direction: SortDirection
}

/** Aggregated view state attached to a database table view. */
export interface DatabaseViewState {
  /** Sort rules, applied in order. Phase 1 only emits 0 or 1 rules. */
  sort: DatabaseSortRule[]
  filter: DatabaseFilterState
}

/** Safe initial value for a brand-new (unsorted, unfiltered) view. */
export const EMPTY_VIEW_STATE: DatabaseViewState = {
  sort: [],
  filter: { combinator: 'and', conditions: [] }
}

/** Indexed database row (corresponds to one markdown file) */
export interface DatabaseRow {
  fileHash?: string
  id: string
  databaseId: string
  /** File name relative to the database folder (e.g. "row-abc.md") */
  fileName: string
  /** Parsed frontmatter as arbitrary key/value map */
  yamlData: Record<string, unknown>
  /** Observed byte size; legacy callers without a fingerprint leave it unset. */
  fileSize?: number
  /** File system mtime (ms) for drift detection */
  fileMtime: number
  /** Manual sort order (dense integers, 0-based) */
  sortOrder: number
  createdAt: number
  updatedAt: number
}

// --- IPC request / response types for database feature ---

export interface DatabaseCreateRequest {
  workspacePath: string
  folderPath: string
  name: string
  schema?: DatabaseColumnSchema[]
  viewType?: DatabaseViewType
  viewConfig?: ViewTypeConfig
}

export type DatabaseCreateResult =
  | { success: true; database: DatabaseMeta }
  | { success: false; error: string }

/**
 * Returns the workspace database ("All notes": every note with frontmatter in the
 * workspace), creating its root manifest with columns from the most used keys
 * the first time.
 */
export interface DatabaseEnsureWorkspaceRequest {
  workspacePath: string
}

export interface DatabaseDeleteRequest {
  workspacePath: string
  databaseId: string
}

export type DatabaseDeleteResult = { success: true } | { success: false; error: string }

export interface DatabaseGetAllRequest {
  workspacePath: string
}

export type DatabaseGetAllResult =
  | { success: true; databases: DatabaseMeta[] }
  | { success: false; error: string }

export interface DatabaseUpdateSchemaRequest {
  expectedUpdatedAt?: number
  workspacePath: string
  databaseId: string
  schema: DatabaseColumnSchema[]
}

export type DatabaseUpdateSchemaResult =
  | { success: true; database: DatabaseMeta }
  | { success: false; error: string }

export interface DatabaseGetRowsRequest {
  workspacePath: string
  databaseId: string
}

export type DatabaseGetRowsResult =
  | { success: true; rows: DatabaseRow[] }
  | { success: false; error: string }

export interface DatabaseAddRowRequest {
  workspacePath: string
  databaseId: string
  /** Optional initial frontmatter values keyed by column name */
  initialValues?: Record<string, unknown>
}

export type DatabaseAddRowResult =
  | { success: true; row: DatabaseRow }
  | { success: false; error: string }

export interface DatabaseUpdateCellRequest {
  expectedRowHash?: string
  expectedUpdatedAt?: number
  workspacePath: string
  databaseId: string
  rowId: string
  columnName: string
  value: unknown
}

export type DatabaseUpdateCellResult =
  | { success: true; row: DatabaseRow }
  | { success: false; error: string }

export interface DatabaseDeleteRowRequest {
  expectedRowHash?: string
  expectedUpdatedAt?: number
  workspacePath: string
  databaseId: string
  rowId: string
}

export type DatabaseDeleteRowResult = { success: true } | { success: false; error: string }

export interface DatabaseSyncRequest {
  workspacePath: string
  databaseId: string
}

export type DatabaseSyncResult =
  | { success: true; rows: DatabaseRow[] }
  | { success: false; error: string }

export interface DatabaseRenameRequest {
  workspacePath: string
  databaseId: string
  newName: string
}

export type DatabaseRenameResult =
  | {
      success: true
      database: DatabaseMeta
      oldAbsolutePath: string
      newAbsolutePath: string
      linksUpdated?: LinksUpdated
    }
  | { success: false; error: string }

export interface DatabaseInsertRowRequest {
  workspacePath: string
  databaseId: string
  /** Row id to insert relative to */
  referenceRowId: string
  position: 'above' | 'below'
}

export type DatabaseInsertRowResult =
  | { success: true; row: DatabaseRow }
  | { success: false; error: string }

export interface DatabaseReorderRowsRequest {
  workspacePath: string
  databaseId: string
  /** Row ids in the desired display order */
  orderedRowIds: string[]
}

export type DatabaseReorderRowsResult = { success: true } | { success: false; error: string }

export interface DatabaseApplyKanbanDropRequest {
  expectedUpdatedAt?: number
  workspacePath: string
  databaseId: string
  /** Set when a card crossed to a different lane. Writes the new select value to the row's yaml,
   *  or removes the field entirely when newValue is null (drop onto the No Value lane). */
  rowMove: {
    expectedRowHash?: string
    rowId: string
    groupColumnName: string
    /** New option value, or null when the property should be removed (No Value lane). */
    newValue: string | null
  } | null
  /** All visible rows in their final sort order. */
  orderedRowIds: string[]
}

export type DatabaseApplyKanbanDropResult =
  | { success: true; rows: DatabaseRow[]; database: DatabaseMeta }
  | { success: false; error: string }

export interface DatabaseRenameRowRequest {
  expectedRowHash?: string
  expectedUpdatedAt?: number
  workspacePath: string
  databaseId: string
  rowId: string
  newTitle: string
}

export type DatabaseRenameRowResult =
  | { success: true; row: DatabaseRow; linksUpdated?: LinksUpdated }
  | { success: false; error: string }

export interface DatabaseUpdateViewTypeRequest {
  workspacePath: string
  databaseId: string
  viewType: DatabaseViewType
  viewConfig?: ViewTypeConfig
}

export type DatabaseUpdateViewTypeResult =
  | { success: true; database: DatabaseMeta }
  | { success: false; error: string }

export interface DatabaseSetActiveViewRequest {
  workspacePath: string
  databaseId: string
  viewId: string
}

export type DatabaseSetActiveViewResult =
  | { success: true; database: DatabaseMeta }
  | { success: false; error: string }

export interface DatabaseCreateViewRequest {
  workspacePath: string
  databaseId: string
  type: DatabaseCustomViewType
}

export type DatabaseCreateViewResult =
  | { success: true; database: DatabaseMeta }
  | { success: false; error: string }

export interface DatabaseUpdateViewRequest {
  workspacePath: string
  databaseId: string
  viewId: string
  name?: string
  config?: DatabaseViewConfigByType[DatabaseCustomViewType]
}

export type DatabaseUpdateViewResult =
  | { success: true; database: DatabaseMeta }
  | { success: false; error: string }

export interface DatabaseDeleteViewRequest {
  workspacePath: string
  databaseId: string
  viewId: string
}

export type DatabaseDeleteViewResult =
  | { success: true; database: DatabaseMeta }
  | { success: false; error: string }

// Onboarding
export type GetOnboardingSeenResult =
  | { success: true; seen: boolean }
  | { success: false; error: string }

export type SetOnboardingSeenResult = { success: true } | { success: false; error: string }

export interface CsvWriteRequest {
  filePath: string
  content: string
  expectedHash: string
}
export type CsvWriteResult =
  | { success: true; hash: string }
  | { success: false; error: string; conflict?: boolean }

export type RestoreSnapshotResult =
  | { success: true }
  | { success: false; error: string; code?: string }
export interface UndoPathState {
  exists: boolean
  occupied: boolean
  fingerprint: string | null
}
export interface UndoValidationResult {
  paths: Record<string, UndoPathState>
  tokens: Record<string, boolean>
}

// ========================================
// Diagnostics (crashed or blank windows)
// ========================================

/**
 * A renderer-originated diagnostics record forwarded to the main-process JSONL
 * log. The main logger redacts and bounds the payload; the renderer must not
 * include document bodies, base64, or full absolute paths.
 */
export interface DiagnosticsRecordRequest {
  category:
    | 'renderer-error'
    | 'renderer-rejection'
    | 'view-boundary'
    | 'async-load-error'
    | 'document-opened'
    | 'tree-dnd'
    | 'external-sync'
    | 'workspace-open'
  sessionId?: string | null
  message?: string
  stack?: string
  componentStack?: string
  /** Identifier of the view/boundary that failed (not a file path). */
  view?: string
  /** Last opened document format, e.g. 'markdown' | 'xlsx'. */
  format?: string
  /** Byte count of the last opened document. */
  byteCount?: number
  /** workspace-open: ms from the start of the open until the tree is in. */
  treeMs?: number
  /** workspace-open: ms from the start of the open until saved tabs are back. */
  tabsMs?: number
  /** workspace-open: entries in the scanned tree. */
  entries?: number
  /** workspace-open: tabs were restored before the tree arrived. */
  tabsFirst?: boolean
}

// ========================================
// Backlinks
// ========================================

export interface BacklinksGetRequest {
  workspacePath: string
  /** Absolute path of the note (or folder) whose backlinks to list. */
  path: string
}

export interface BacklinkItem {
  /** Absolute path of the note that links here. */
  sourcePath: string
  /** The same note, workspace-relative. */
  relativePath: string
  /** Lines that link here (1-based, whole file) with their plain text. */
  snippets: Array<{ line: number; text: string }>
}

export type BacklinksGetResult =
  | { success: true; items: BacklinkItem[] }
  | { success: false; error: string }

export type BacklinksRebuildResult =
  | { success: true; sources: number }
  | { success: false; error: string }

/** Main → renderer after the index changed. Targets are workspace-relative. */
export interface BacklinksChangedEvent {
  workspacePath: string
  targets: string[]
}

/** Main → renderer: whether the index of a workspace is being reconciled with disk. */
export interface BacklinksStatusEvent {
  workspacePath: string
  updating: boolean
}

/** Main → renderer: an HTML page asked to open a workspace file (`page.openNote`). */
export interface CustomPageOpenFileEvent {
  /** Workspace-relative, forward slashes. */
  path: string
  mode: 'preview' | 'pin'
}

export type DatabaseSyncProgressEvent =
  | { databaseId: string; phase: 'finding'; done: number }
  | { databaseId: string; phase: 'indexing'; done: number; total: number }
