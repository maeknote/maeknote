// Startup and shutdown, in order. The rest of the main process:
//
//   ipc/         request handlers, one file per feature
//   windows/     app windows, the dock menu, and which window shows which workspace
//   workspace/   known workspaces, scanning and watching
//   security/    who may read and write what
//   fs/ maek/ backlinks/ preview/ agentSkills/   the features themselves

import { app, BrowserWindow } from 'electron'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import { BRAND } from '../shared/brand'
import { openStore } from './appStore'
import { logDiagnostic } from './diagnostics/diagnosticsLog'
import { registerIpcHandlers } from './ipc'
import { loadLegacyCsvViews } from './ipc/settings'
import { browserPages } from './preview/htmlPages'
import { registerProtocols, registerSchemes } from './preview/protocols'
import { xlsxPreviewSupervisor } from './preview/xlsx/supervisor'
import { cleanupRuntimeForQuit } from './resources'
import { initFileAccess, ipcMain } from './security/appSecurity'
import { recoverUpdateState, startUpdates } from './updateState'
import { createWindow, rebuildDockMenu } from './windows/appWindow'
import { markQuitting } from './windows/windowState'
import { ensureInitialWorkspaceSetupState, migrateWorkspaceFolders } from './workspace/registry'

if (is.dev) {
  app.commandLine.appendSwitch('disable-gpu-sandbox')
}
registerSchemes()

// A first start opens and closes a hidden window before the real one.
let startingUi = true

app.whenReady().then(async () => {
  openStore()
  initFileAccess()
  migrateWorkspaceFolders()
  ensureInitialWorkspaceSetupState()
  recoverUpdateState()
  electronApp.setAppUserModelId(BRAND.appId)
  registerProtocols()
  registerIpcHandlers(ipcMain)

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // Utility/GPU/other child-process termination is an app-level signal.
  app.on('child-process-gone', (_event, details) => {
    logDiagnostic({
      category: 'child-process-gone',
      processType: details.type,
      serviceName: details.serviceName,
      reason: details.reason,
      exitCode: details.exitCode
    })
  })

  await loadLegacyCsvViews()
  const mainWindow = createWindow()
  startingUi = false
  rebuildDockMenu()
  startUpdates(mainWindow)

  app.on('before-quit', () => {
    markQuitting()
    xlsxPreviewSupervisor.shutdown()
    browserPages.closeAll()
    cleanupRuntimeForQuit({ forceKillWatchers: true, reason: 'before-quit' })
  })

  // On macOS it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (startingUi) return
  cleanupRuntimeForQuit()

  if (process.platform !== 'darwin') {
    app.quit()
  }
})
