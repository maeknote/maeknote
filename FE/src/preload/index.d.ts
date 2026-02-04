import { ElectronAPI } from '@electron-toolkit/preload'
import type {
  OpenDirectoryResult,
  LastWorkspaceResult,
  OpenWorkspacePathResult,
  FileChangeList,
  MoveFileResult,
  ReadFileResult,
  WriteFileResult,
  DeleteFileResult,
  CopyFileResult,
  CreateFileResult,
  CreateFolderResult,
  GetApiKeysResult,
  SetApiKeyResult,
  DeleteApiKeyResult
} from '../shared/types'

/**
 * Type definition for the custom API exposed to renderer
 */
export interface MaekAPI {
  /**
   * Opens a native directory picker dialog and scans the selected folder
   */
  openDirectory: () => Promise<OpenDirectoryResult>

  /**
   * Gets the last opened workspace path from session storage
   */
  getLastWorkspace: () => Promise<LastWorkspaceResult>

  /**
   * Saves the current workspace path to session storage
   */
  setLastWorkspace: (path: string) => Promise<void>

  /**
   * Opens a workspace by path directly (no dialog)
   */
  openWorkspacePath: (path: string) => Promise<OpenWorkspacePathResult>

  /**
   * Start watching a directory for file changes
   */
  startWatching: (rootPath: string) => Promise<{ success: boolean }>

  /**
   * Stop watching the current directory
   */
  stopWatching: () => Promise<{ success: boolean }>

  /**
   * Subscribe to file change events
   * @returns Unsubscribe function
   */
  onFileChanges: (callback: (changes: FileChangeList) => void) => () => void

  /**
   * Move a file or folder to a new location
   */
  moveFile: (sourcePath: string, destPath: string) => Promise<MoveFileResult>

  /**
   * Read a file's content as UTF-8 text
   */
  readFile: (filePath: string) => Promise<ReadFileResult>

  /**
   * Write content to a file (UTF-8)
   */
  writeFile: (filePath: string, content: string) => Promise<WriteFileResult>

  deleteFile: (filePath: string) => Promise<DeleteFileResult>

  copyFile: (sourcePath: string, destDir: string) => Promise<CopyFileResult>

  createFile: (filePath: string) => Promise<CreateFileResult>

  createFolder: (folderPath: string) => Promise<CreateFolderResult>

  getApiKeys: () => Promise<GetApiKeysResult>

  setApiKey: (provider: string, apiKey: string) => Promise<SetApiKeyResult>

  deleteApiKey: (provider: string) => Promise<DeleteApiKeyResult>
}

declare global {
  interface Window {
    electron: ElectronAPI
    api: MaekAPI
  }
}
