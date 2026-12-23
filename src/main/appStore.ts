// App settings and other state kept between runs, in maeknote-app-config.json.

import { app } from 'electron'
import ElectronStore from 'electron-store'
import { existsSync } from 'fs'
import { join } from 'path'
import { DEFAULT_PERSISTED_UPDATE_STATE } from '../shared/types'
import type { AppSettingsData, MaekWorkspace, PersistedUpdateState } from '../shared/types'

// Default app settings
// Body text defaults for new installs (16px / 1.6). Installs created before this
// default changed keep 14px / 1.5 via LEGACY_EDITOR_DEFAULTS (see store init).
export const DEFAULT_APP_SETTINGS: AppSettingsData = {
  theme: 'system',
  keyColor: 'red',
  confirmExternalLinks: true,
  editor: {
    fontFamily: 'Inter',
    fontSize: 16,
    lineSpacing: 1.6
  },
  layout: {
    isLeftCollapsed: false,
    leftWidth: 300
  }
}

const LEGACY_EDITOR_DEFAULTS: AppSettingsData['editor'] = {
  fontFamily: 'Inter',
  fontSize: 14,
  lineSpacing: 1.5
}

interface StoreSchema {
  lastWorkspacePath: string | null
  hasCompletedInitialWorkspaceSetup: boolean
  appSettings: AppSettingsData
  workspaceFolders: string[] // Legacy, will be migrated
  maekWorkspaces: MaekWorkspace[]
  updateState: PersistedUpdateState
  hasSeenOnboarding: boolean
}

export let store: InstanceType<typeof ElectronStore<StoreSchema>>

/** Call after app.whenReady(): electron-store needs the Electron context. */
export function openStore(): void {
  const Store =
    (ElectronStore as unknown as { default: typeof ElectronStore }).default || ElectronStore
  // Existing installs that never stored appSettings get the old body defaults
  // so their editor text does not change size after an update.
  const storeFilePath = join(app.getPath('userData'), 'maeknote-app-config.json')
  const isExistingInstall = existsSync(storeFilePath)
  store = new Store<StoreSchema>({
    name: 'maeknote-app-config',
    defaults: {
      lastWorkspacePath: null,
      hasCompletedInitialWorkspaceSetup: false,
      appSettings: isExistingInstall
        ? { ...DEFAULT_APP_SETTINGS, editor: LEGACY_EDITOR_DEFAULTS }
        : DEFAULT_APP_SETTINGS,
      workspaceFolders: [],
      maekWorkspaces: [],
      updateState: DEFAULT_PERSISTED_UPDATE_STATE,
      hasSeenOnboarding: false
    }
  })
}
