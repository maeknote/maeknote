// File operations: read, write, move, copy, import, create, delete and undo.

import type { MarkdownAdmissionFailure } from '../documentAdmission'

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

/**
 * Request to read a file's content
 */
export interface ReadFileRequest {
  filePath: string
}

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

export interface CopyFileRequest {
  sourcePath: string
  destDir: string
}

export type CopyFileResult = { success: true; destPath: string } | { success: false; error: string }

export type ReadClipboardFilePathsResult =
  | { success: true; filePaths: string[] }
  | { success: false; error: string }

export interface ImportFileRequest {
  sourcePath: string
  destDir: string
}

export type ImportFileResult =
  | { success: true; destPath: string }
  | { success: false; error: string }

export interface CreateFileRequest {
  filePath: string
}

export type CreateFileResult = { success: true } | { success: false; error: string }

export interface CreateFolderRequest {
  folderPath: string
}

export type CreateFolderResult = { success: true } | { success: false; error: string }

export interface RevealFileRequest {
  filePath: string
}

export type RevealFileResult = { success: true } | { success: false; error: string }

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
