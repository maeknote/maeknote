import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import { IPC_CHANNELS } from '../shared/constants'
import type { OpenDirectoryResult } from '../shared/types'

// Custom APIs for renderer
const api = {
  /**
   * Opens a native directory picker dialog and scans the selected folder
   * @returns Promise with scan result or error/cancellation info
   */
  openDirectory: (): Promise<OpenDirectoryResult> =>
    ipcRenderer.invoke(IPC_CHANNELS.OPEN_DIRECTORY),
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
