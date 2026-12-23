// Every request handler. Each file here answers the requests typed in the file of the same name in
// src/shared/types; databases, backlinks and agent skills keep theirs with their feature.

import { IPC_CHANNELS } from '../../shared/constants'
import { registerAgentSkillHandlers } from '../agentSkills/ipc'
import { registerBacklinkHandlers } from '../backlinks/backlinkHandlers'
import { registerCsvHandlers } from '../maek/csvFiles'
import { registerDatabaseHandlers } from '../maek/databaseHandlers'
import { onDatabaseSyncProgress } from '../maek/databaseSync'
import type { IpcRegistrar } from '../security/ipc'
import { sendToWorkspaceWindows } from '../windows/windowState'
import { registerCustomPageHandlers } from './customPages'
import { registerDiagnosticsHandlers } from './diagnostics'
import { registerExplorerHandlers } from './explorer'
import { registerFileHandlers } from './files'
import { registerNoteImageHandlers } from './noteImages'
import { registerPreviewHandlers } from './preview'
import { registerSessionHandlers } from './session'
import { registerSettingsHandlers } from './settings'
import { registerUpdateHandlers } from './updates'
import { registerWatcherHandlers } from './watcher'
import { registerWindowHandlers } from './windows'
import { registerWorkspaceHandlers } from './workspace'

export function registerIpcHandlers(ipcMain: IpcRegistrar): void {
  registerWindowHandlers(ipcMain)
  registerWorkspaceHandlers(ipcMain)
  registerExplorerHandlers(ipcMain)
  registerWatcherHandlers(ipcMain)
  registerFileHandlers(ipcMain)
  registerPreviewHandlers(ipcMain)
  registerCustomPageHandlers(ipcMain)
  registerNoteImageHandlers(ipcMain)
  registerSessionHandlers(ipcMain)
  registerSettingsHandlers(ipcMain)
  registerUpdateHandlers(ipcMain)
  registerDiagnosticsHandlers(ipcMain)

  registerDatabaseHandlers(ipcMain)
  registerCsvHandlers(ipcMain)
  registerBacklinkHandlers(ipcMain)
  registerAgentSkillHandlers(ipcMain)

  onDatabaseSyncProgress((workspacePath, event) =>
    sendToWorkspaceWindows(workspacePath, IPC_CHANNELS.DATABASE_SYNC_PROGRESS, event)
  )
}
