import { BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'
import { is } from '@electron-toolkit/utils'
import { IPC_CHANNELS } from '../shared/constants'
import type { CheckForUpdatesResult } from '../shared/types'

/**
 * Initialize auto-updater for production builds.
 * Checks for updates on launch and downloads in the background.
 * Sends IPC events to the renderer when updates are available/downloaded.
 */
export function initAutoUpdater(mainWindow: BrowserWindow): void {
  // Skip in development mode
  if (is.dev) {
    return
  }

  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('update-available', (info) => {
    console.log('[Updater] Update available:', info.version)
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.UPDATE_AVAILABLE, {
        version: info.version
      })
    }
  })

  autoUpdater.on('update-downloaded', (info) => {
    console.log('[Updater] Update downloaded:', info.version)
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.UPDATE_DOWNLOADED, {
        version: info.version
      })
    }
  })

  autoUpdater.on('error', (err) => {
    console.error('[Updater] Error:', err.message)
  })

  // Check for updates after a short delay to not block startup
  setTimeout(() => {
    autoUpdater.checkForUpdates().catch((err) => {
      console.error('[Updater] Check failed:', err.message)
    })
  }, 3000)
}

/**
 * Manually check for updates (triggered from renderer).
 * Returns the result directly instead of relying on events.
 */
export async function checkForUpdates(): Promise<CheckForUpdatesResult> {
  if (is.dev) {
    return { status: 'not-available' }
  }

  try {
    const result = await autoUpdater.checkForUpdates()
    if (result && result.updateInfo) {
      const currentVersion = (await import('electron')).app.getVersion()
      if (result.updateInfo.version !== currentVersion) {
        return { status: 'available', version: result.updateInfo.version }
      }
    }
    return { status: 'not-available' }
  } catch (err) {
    console.error('[Updater] Manual check failed:', err)
    return {
      status: 'error',
      error: err instanceof Error ? err.message : 'Update check failed'
    }
  }
}
