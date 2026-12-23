import { app, BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'
import { appendFileSync, existsSync, mkdirSync } from 'fs'
import { join } from 'path'
import { IPC_CHANNELS } from '../shared/constants'
import type { CheckForUpdatesResult, InstallUpdateNowResult } from '../shared/types'

const STARTUP_UPDATE_CHECK_DELAY_MS = 3000
const MANUAL_UPDATE_CHECK_TIMEOUT_MS = 20_000
const UPDATE_LOG_FILE_NAME = 'updater.log'

let checkForUpdatesPromise: ReturnType<typeof autoUpdater.checkForUpdates> | null = null
let updaterLoggerConfigured = false

interface UpdaterStateCallbacks {
  onUpdateDownloading?: () => void
  onUpdateAvailable?: (version: string) => void
  onUpdateDownloaded?: (version: string) => void
  onUpdateNotAvailable?: () => void
  onError?: (message: string) => void
}

/**
 * Whether this build has an update feed. Packaging writes app-update.yml for official releases
 * only (electron-builder.release.cjs), so development runs and self-built or forked apps never
 * contact an update server.
 */
export function updatesEnabled(): boolean {
  return app.isPackaged && existsSync(join(process.resourcesPath, 'app-update.yml'))
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string
): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | null = null

  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        reject(new Error(timeoutMessage))
      }, timeoutMs)
    })

    return await Promise.race([promise, timeoutPromise])
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId)
    }
  }
}

function appendUpdaterLog(level: string, message: unknown[]): void {
  try {
    const logsDir = app.getPath('logs')
    mkdirSync(logsDir, { recursive: true })
    const line = `${new Date().toISOString()} [${level}] ${message
      .map((item) => (typeof item === 'string' ? item : JSON.stringify(item)))
      .join(' ')}\n`
    appendFileSync(join(logsDir, UPDATE_LOG_FILE_NAME), line, 'utf8')
  } catch {
    // Logging must never break update checks.
  }
}

function configureUpdaterLogger(): void {
  if (updaterLoggerConfigured) return
  updaterLoggerConfigured = true
  const logger = {
    info: (...message: unknown[]) => appendUpdaterLog('info', message),
    warn: (...message: unknown[]) => appendUpdaterLog('warn', message),
    error: (...message: unknown[]) => appendUpdaterLog('error', message),
    debug: (...message: unknown[]) => appendUpdaterLog('debug', message)
  }
  autoUpdater.logger = logger
}

function requestCheckForUpdates(): ReturnType<typeof autoUpdater.checkForUpdates> {
  if (!checkForUpdatesPromise) {
    checkForUpdatesPromise = autoUpdater.checkForUpdates().finally(() => {
      checkForUpdatesPromise = null
    })
  }
  return checkForUpdatesPromise
}

/**
 * Initialize auto-updater for official builds.
 * Checks for updates on launch and downloads in the background.
 * Sends IPC events to the renderer when updates are available/downloaded.
 */
export function initAutoUpdater(
  mainWindow: BrowserWindow,
  callbacks: UpdaterStateCallbacks = {}
): void {
  if (!updatesEnabled()) return

  configureUpdaterLogger()
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true

  let hasNotifiedDownloading = false

  autoUpdater.on('checking-for-update', () => {
    hasNotifiedDownloading = false
  })

  autoUpdater.on('update-available', (info) => {
    console.log('[Updater] Update available:', info.version)
    callbacks.onUpdateAvailable?.(info.version)
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.UPDATE_AVAILABLE, {
        version: info.version
      })
    }
  })

  autoUpdater.on('download-progress', () => {
    if (hasNotifiedDownloading) {
      return
    }

    hasNotifiedDownloading = true
    callbacks.onUpdateDownloading?.()
  })

  autoUpdater.on('update-downloaded', (info) => {
    hasNotifiedDownloading = false
    console.log('[Updater] Update downloaded:', info.version)
    callbacks.onUpdateDownloaded?.(info.version)
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.UPDATE_DOWNLOADED, {
        version: info.version
      })
    }
  })

  autoUpdater.on('update-not-available', (info) => {
    hasNotifiedDownloading = false
    console.log('[Updater] No update available:', info.version)
    callbacks.onUpdateNotAvailable?.()
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_CHANNELS.UPDATE_NOT_AVAILABLE, {
        version: info.version
      })
    }
  })

  autoUpdater.on('error', (err) => {
    hasNotifiedDownloading = false
    console.error('[Updater] Error:', err.message)
    callbacks.onError?.(err.message)
  })

  // Check for updates after a short delay to not block startup
  setTimeout(() => {
    requestCheckForUpdates().catch((err) => {
      console.error('[Updater] Check failed:', err.message)
      callbacks.onError?.(err.message)
    })
  }, STARTUP_UPDATE_CHECK_DELAY_MS)
}

/**
 * Manually check for updates (triggered from renderer).
 * Returns the result directly instead of relying on events.
 */
export async function checkForUpdates(): Promise<CheckForUpdatesResult> {
  if (!updatesEnabled()) return { status: 'not-available' }

  try {
    configureUpdaterLogger()
    const result = await withTimeout(
      requestCheckForUpdates(),
      MANUAL_UPDATE_CHECK_TIMEOUT_MS,
      `Update check timed out after ${Math.floor(MANUAL_UPDATE_CHECK_TIMEOUT_MS / 1000)} seconds`
    )
    if (result && result.updateInfo) {
      const currentVersion = app.getVersion()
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

export function installUpdateNow(beforeInstall?: () => void): InstallUpdateNowResult {
  if (!updatesEnabled()) {
    return { success: false, error: 'This build does not update itself' }
  }

  try {
    configureUpdaterLogger()
    beforeInstall?.()
    autoUpdater.quitAndInstall(false, true)
    return { success: true }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to install update'
    }
  }
}
