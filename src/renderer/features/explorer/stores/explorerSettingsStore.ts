// Explorer Settings Store - per-workspace explorer preferences
//
// Main owns `<workspace>/.maek/explorer-settings.json`: it applies the setting
// to the workspace scan and the file watcher (see main/fs/explorerSettings.ts).
// This store mirrors it for the renderer projection. Other windows on the same
// workspace are notified through a BroadcastChannel (same renderer origin);
// workspaceStore rescans when the value changes.

import { create } from 'zustand'
import type { ExplorerSettings } from '@shared/types'

const CHANNEL_NAME = 'maek-explorer-settings'

const DEFAULT_SETTINGS: ExplorerSettings = { showHiddenFiles: true }

interface ExplorerSettingsState extends ExplorerSettings {
  rootPath: string | null
  /**
   * False until the settings for `rootPath` are read. A change while loaded is
   * a real toggle (rescan); the initial load only re-derives, because main's
   * open scan already applied the stored setting.
   */
  loaded: boolean
  load: (rootPath: string) => Promise<void>
  clear: () => void
  setShowHiddenFiles: (show: boolean) => Promise<boolean>
}

type BroadcastMessage = { rootPath: string; settings: ExplorerSettings }

let channel: BroadcastChannel | null = null
function getChannel(): BroadcastChannel | null {
  if (channel || typeof BroadcastChannel === 'undefined') return channel
  channel = new BroadcastChannel(CHANNEL_NAME)
  channel.onmessage = (event: MessageEvent<BroadcastMessage>) => {
    const { rootPath, settings } = event.data ?? {}
    if (rootPath && rootPath === useExplorerSettingsStore.getState().rootPath) {
      useExplorerSettingsStore.setState({ ...DEFAULT_SETTINGS, ...settings })
    }
  }
  return channel
}

export const useExplorerSettingsStore = create<ExplorerSettingsState>()((set, get) => ({
  ...DEFAULT_SETTINGS,
  rootPath: null,
  loaded: false,

  load: async (rootPath) => {
    getChannel()
    set({ ...DEFAULT_SETTINGS, rootPath, loaded: false })
    const result = await window.api.getExplorerSettings(rootPath)
    if (get().rootPath !== rootPath) return
    set({ ...(result.success ? result.settings : DEFAULT_SETTINGS), loaded: true })
  },

  clear: () => set({ ...DEFAULT_SETTINGS, rootPath: null, loaded: false }),

  setShowHiddenFiles: async (show) => {
    const { rootPath } = get()
    if (!rootPath) return false
    // Main saves the file and re-watches first; the state change below then
    // triggers a rescan that already sees the new policy.
    const result = await window.api.setExplorerSettings(rootPath, { showHiddenFiles: show })
    if (!result.success) return false
    if (get().rootPath === rootPath) set(result.settings)
    getChannel()?.postMessage({ rootPath, settings: result.settings } satisfies BroadcastMessage)
    return true
  }
}))
