import { ElectronAPI } from '@electron-toolkit/preload'
import type {
  OpenDirectoryResult,
  LastWorkspaceResult,
  OpenWorkspacePathResult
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
}

declare global {
  interface Window {
    electron: ElectronAPI
    api: MaekAPI
  }
}
