// Opening, scanning and creating workspaces, and the .maek registry.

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
