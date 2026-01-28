import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import { IPC_CHANNELS } from '../shared/constants'
import type {
  OpenDirectoryResult,
  LastWorkspaceResult,
  OpenWorkspacePathResult
} from '../shared/types'

// Custom APIs for renderer
const api = {
  /**
   * Opens a native directory picker dialog and scans the selected folder
   * @returns Promise with scan result or error/cancellation info
   */
  openDirectory: (): Promise<OpenDirectoryResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.OPEN_DIRECTORY),

  /**
   * Gets the last opened workspace path from session storage
   * @returns Promise with validation result and stored path
   */
  getLastWorkspace: (): Promise<LastWorkspaceResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.SESSION_GET_LAST_WORKSPACE),

  /**
   * Saves the current workspace path to session storage
   * @param path - Absolute path to the workspace folder
   */
  setLastWorkspace: (path: string): Promise<void> =>
    ipcRenderer.invoke(IPC_CHANNELS.SESSION_SET_LAST_WORKSPACE, path),

  /**
   * Opens a workspace by path directly (no dialog)
   * @param path - Absolute path to the workspace folder
   * @returns Promise with scan result or error info
   */
  openWorkspacePath: (path: string): Promise<OpenWorkspacePathResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_OPEN_PATH, { path }),
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
}
