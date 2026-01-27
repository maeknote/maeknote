import { ElectronAPI } from '@electron-toolkit/preload'
import type { OpenDirectoryResult } from '../shared/types'

/**
 * Type definition for the custom API exposed to renderer
 */
export interface MaekAPI {
  /**
   * Opens a native directory picker dialog and scans the selected folder
   */
  openDirectory: () => Promise<OpenDirectoryResult>
}

declare global {
  interface Window {
    electron: ElectronAPI
    api: MaekAPI
  }
}
