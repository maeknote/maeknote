// Checking for updates and installing them.

import { IPC_CHANNELS } from '../../shared/constants'
import type {
  CheckForUpdatesResult,
  GetUpdateStateResult,
  InstallUpdateNowResult,
  SetUpdateStateRequest,
  SetUpdateStateResult
} from '../../shared/types'
import { cleanupRuntimeForQuit } from '../resources'
import type { IpcRegistrar } from '../security/ipc'
import { getUpdateState, patchUpdateState } from '../updateState'
import { checkForUpdates, installUpdateNow } from '../updater'

export function registerUpdateHandlers(ipcMain: IpcRegistrar): void {
  // Get persisted update state
  ipcMain.handle(IPC_CHANNELS.UPDATE_STATE_GET, (): GetUpdateStateResult => {
    try {
      return { success: true, state: getUpdateState() }
    } catch (err) {
      console.error('[IPC] get update state error:', err)
      return { success: false, error: 'Failed to retrieve update state' }
    }
  })

  // Patch persisted update state
  ipcMain.handle(
    IPC_CHANNELS.UPDATE_STATE_SET,
    (_event, req: SetUpdateStateRequest): SetUpdateStateResult => {
      try {
        const updated = patchUpdateState(req.patch ?? {})
        return { success: true, state: updated }
      } catch (err) {
        console.error('[IPC] set update state error:', err)
        return { success: false, error: 'Failed to save update state' }
      }
    }
  )

  // Manual update check
  ipcMain.handle(IPC_CHANNELS.UPDATE_CHECK, async (): Promise<CheckForUpdatesResult> => {
    const checkedAt = Date.now()
    patchUpdateState({
      status: 'checking',
      lastCheckedAt: checkedAt,
      lastError: null,
      bannerVisible: true
    })

    const result = await checkForUpdates()
    if (result.status === 'available') {
      patchUpdateState({
        status: 'available',
        targetVersion: result.version,
        lastCheckedAt: checkedAt,
        lastError: null,
        bannerVisible: true
      })
    } else if (result.status === 'not-available') {
      patchUpdateState({
        status: 'up-to-date',
        targetVersion: null,
        userDecision: 'none',
        lastCheckedAt: checkedAt,
        lastError: null,
        bannerVisible: false
      })
    } else {
      patchUpdateState({
        status: 'error',
        lastCheckedAt: checkedAt,
        lastError: result.error,
        bannerVisible: true
      })
    }
    return result
  })

  // Install downloaded update immediately
  ipcMain.handle(IPC_CHANNELS.UPDATE_INSTALL_NOW, (): InstallUpdateNowResult => {
    const result = installUpdateNow(() =>
      cleanupRuntimeForQuit({ forceKillWatchers: true, reason: 'install-update-now' })
    )
    if (!result.success) {
      patchUpdateState({
        status: 'error',
        lastError: result.error,
        bannerVisible: true
      })
    }
    return result
  })
}
