// App settings, the app version and the onboarding flag.

import { app, shell } from 'electron'
import { join } from 'path'
import { IPC_CHANNELS } from '../../shared/constants'
import type {
  AppSettingsData,
  GetAppSettingsResult,
  GetOnboardingSeenResult,
  LegalFile,
  SetAppSettingsResult,
  SetOnboardingSeenResult
} from '../../shared/types'
import { DEFAULT_APP_SETTINGS, store } from '../appStore'
import type { IpcRegistrar } from '../security/ipc'
import { migrateLegacyCsvViews } from '../security/legacyCsvViews'

let legacyCsvViews: Record<string, string> = {}

/** Before the first window opens: it asks for these once, synchronously. */
export async function loadLegacyCsvViews(): Promise<void> {
  legacyCsvViews = await migrateLegacyCsvViews(
    app.getPath('userData'),
    join(__dirname, '../renderer')
  )
}

export function registerSettingsHandlers(ipcMain: IpcRegistrar): void {
  // Get app settings
  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET_APP_SETTINGS, (): GetAppSettingsResult => {
    try {
      const settings = store.get('appSettings', DEFAULT_APP_SETTINGS)
      return { success: true, settings }
    } catch (err) {
      console.error('[IPC] get app settings error:', err)
      return { success: false, error: 'Failed to retrieve app settings' }
    }
  })

  // Set app settings
  ipcMain.handle(
    IPC_CHANNELS.SETTINGS_SET_APP_SETTINGS,
    (_, settings: Partial<AppSettingsData>): SetAppSettingsResult => {
      try {
        const current = store.get('appSettings', DEFAULT_APP_SETTINGS)
        const updated = { ...current, ...settings }
        store.set('appSettings', updated)
        return { success: true }
      } catch (err) {
        console.error('[IPC] set app settings error:', err)
        return { success: false, error: 'Failed to save app settings' }
      }
    }
  )

  ipcMain.on(IPC_CHANNELS.UI_RESTORE_CSV_VIEW, (event) => {
    event.returnValue = legacyCsvViews
  })

  // Get app version
  ipcMain.handle(IPC_CHANNELS.GET_APP_VERSION, (): string => {
    return app.getVersion()
  })

  // Opens in the system's text editor. electron-builder puts both files next to app.asar.
  ipcMain.handle(IPC_CHANNELS.OPEN_LEGAL_FILE, async (_, file: LegalFile): Promise<boolean> => {
    const packaged = { license: 'LICENSE.txt', notices: 'THIRD_PARTY_NOTICES.txt' }
    const built = { license: '../../LICENSE', notices: '../THIRD_PARTY_NOTICES.txt' }
    if (!Object.hasOwn(packaged, file)) return false
    const path = app.isPackaged
      ? join(process.resourcesPath, packaged[file])
      : join(__dirname, built[file])
    return (await shell.openPath(path)) === ''
  })

  // Onboarding seen flag
  ipcMain.handle(IPC_CHANNELS.ONBOARDING_GET_SEEN, (): GetOnboardingSeenResult => {
    try {
      return { success: true, seen: store.get('hasSeenOnboarding', false) }
    } catch (err) {
      console.error('[IPC] get onboarding seen error:', err)
      return { success: false, error: 'Failed to read onboarding state' }
    }
  })

  ipcMain.handle(IPC_CHANNELS.ONBOARDING_SET_SEEN, (): SetOnboardingSeenResult => {
    try {
      store.set('hasSeenOnboarding', true)
      return { success: true }
    } catch (err) {
      console.error('[IPC] set onboarding seen error:', err)
      return { success: false, error: 'Failed to save onboarding state' }
    }
  })
}
