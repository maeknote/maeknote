// IPC for backlinks: list a note's backlinks, rebuild the index, and tell
// every window when the index changed.

import { BrowserWindow } from 'electron'
import type { IpcRegistrar } from '../security/ipc'
import { existsSync } from 'fs'
import { IPC_CHANNELS } from '../../shared/constants'
import type {
  BacklinksChangedEvent,
  BacklinksGetRequest,
  BacklinksGetResult,
  BacklinksRebuildResult,
  BacklinksStatusEvent
} from '../../shared/types'
import { toAbsolutePath } from './backlinkIndex'
import {
  flushBacklinkRemovals,
  getWorkspaceBacklinks,
  rebuildWorkspaceBacklinks,
  setBacklinksChangedListener,
  setBacklinksStatusListener
} from './backlinkService'
import { logDiagnostic } from '../diagnostics/diagnosticsLog'

const errorMessage = (error: unknown, fallback: string): string =>
  error instanceof Error ? error.message : fallback

export function registerBacklinkHandlers(ipcMain: IpcRegistrar): void {
  setBacklinksChangedListener((workspacePath, targets) => {
    const payload: BacklinksChangedEvent = { workspacePath, targets }
    for (const window of BrowserWindow.getAllWindows())
      if (!window.isDestroyed()) window.webContents.send(IPC_CHANNELS.BACKLINKS_CHANGED, payload)
  })

  setBacklinksStatusListener((workspacePath, status) => {
    const payload: BacklinksStatusEvent = { workspacePath, updating: status.updating }
    for (const window of BrowserWindow.getAllWindows())
      if (!window.isDestroyed()) window.webContents.send(IPC_CHANNELS.BACKLINKS_STATUS, payload)
    if (!status.updating && status.ms !== undefined)
      logDiagnostic({ category: 'backlinks-reconcile', ms: status.ms, notes: status.sources })
  })

  ipcMain.handle(
    IPC_CHANNELS.BACKLINKS_GET,
    async (_, req: BacklinksGetRequest): Promise<BacklinksGetResult> => {
      try {
        if (!existsSync(req.workspacePath)) return { success: true, items: [] }
        const sources = await getWorkspaceBacklinks(req.workspacePath, req.path)
        return {
          success: true,
          items: sources.map((source) => ({
            sourcePath: toAbsolutePath(req.workspacePath, source.sourcePath),
            relativePath: source.sourcePath,
            snippets: source.snippets
          }))
        }
      } catch (error) {
        console.error('[IPC] backlinks:get error:', error)
        return { success: false, error: errorMessage(error, 'Failed to read backlinks') }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.BACKLINKS_REBUILD,
    async (_, req: { workspacePath: string }): Promise<BacklinksRebuildResult> => {
      try {
        await flushBacklinkRemovals(req.workspacePath)
        const { sources } = await rebuildWorkspaceBacklinks(req.workspacePath)
        return { success: true, sources }
      } catch (error) {
        console.error('[IPC] backlinks:rebuild error:', error)
        return { success: false, error: errorMessage(error, 'Failed to rebuild backlinks') }
      }
    }
  )
}
