// Explorer Settings Store - per-workspace explorer preferences
//
// Persisted to `<workspace>/.maek/explorer-settings.json` so every window and
// every launch of the same workspace agrees. Other windows on the same
// workspace are notified through a BroadcastChannel (same renderer origin).

import { create } from 'zustand'

const SETTINGS_FILE = '.maek/explorer-settings.json'
const CHANNEL_NAME = 'maek-explorer-settings'

export interface ExplorerSettings {
  /**
   * Show dot-prefixed files and folders. Defaults to true, which matches the
   * explorer before this setting existed. `.maek`/`.claude`/`.codex` settings
   * folders and the fixed exclusions (`.git`, `node_modules`, ...) are not
   * affected either way.
   */
  showHiddenFiles: boolean
}

const DEFAULT_SETTINGS: ExplorerSettings = { showHiddenFiles: true }

interface ExplorerSettingsState extends ExplorerSettings {
  rootPath: string | null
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

function parseSettings(content: string): ExplorerSettings {
  try {
    const parsed = JSON.parse(content) as Partial<ExplorerSettings>
    return {
      showHiddenFiles:
        typeof parsed.showHiddenFiles === 'boolean'
          ? parsed.showHiddenFiles
          : DEFAULT_SETTINGS.showHiddenFiles
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export const useExplorerSettingsStore = create<ExplorerSettingsState>()((set, get) => ({
  ...DEFAULT_SETTINGS,
  rootPath: null,

  load: async (rootPath) => {
    getChannel()
    set({ ...DEFAULT_SETTINGS, rootPath })
    const result = await window.api.readFile(`${rootPath}/${SETTINGS_FILE}`)
    if (get().rootPath !== rootPath) return
    if (result.success && 'content' in result) set(parseSettings(result.content))
  },

  clear: () => set({ ...DEFAULT_SETTINGS, rootPath: null }),

  setShowHiddenFiles: async (show) => {
    const { rootPath, showHiddenFiles: previous } = get()
    if (!rootPath) return false
    set({ showHiddenFiles: show })
    const settings: ExplorerSettings = { showHiddenFiles: show }
    const result = await window.api.writeFile(
      `${rootPath}/${SETTINGS_FILE}`,
      JSON.stringify(settings, null, 2) + '\n'
    )
    if (!result.success) {
      // Keep the UI truthful when the setting could not be saved.
      if (get().rootPath === rootPath) set({ showHiddenFiles: previous })
      return false
    }
    getChannel()?.postMessage({ rootPath, settings } satisfies BroadcastMessage)
    return true
  }
}))
