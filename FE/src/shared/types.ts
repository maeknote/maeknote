// Shared Types for IPC Communication
// Both Main and Renderer processes should import from here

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
}

/**
 * Result of opening a workspace by path (no dialog)
 */
export type OpenWorkspacePathResult =
  | { success: true; data: ScanResult }
  | { success: false; error: string; invalidPath?: boolean }
