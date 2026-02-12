import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import type { SettingsPage, AppSettings, ThemeMode, KeyColor, EditorSettings } from '../types'
import { DEFAULT_APP_SETTINGS } from '../types'
import type { ApiKeyMap } from '@shared/types'

interface SettingsState {
  // Modal state
  isOpen: boolean
  activePage: SettingsPage

  // API keys (existing)
  apiKeys: ApiKeyMap
  isLoadingKeys: boolean

  // App settings (new)
  appSettings: AppSettings
  isLoadingSettings: boolean

  // Workspace folders
  workspaceFolders: string[]
  isLoadingFolders: boolean

  // Modal actions
  openSettings: (page?: SettingsPage) => void
  closeSettings: () => void
  setActivePage: (page: SettingsPage) => void

  // API key actions (existing)
  setApiKeys: (keys: ApiKeyMap) => void
  setApiKey: (provider: string, key: string) => void
  removeApiKey: (provider: string) => void
  setLoadingKeys: (loading: boolean) => void

  // App settings actions (new)
  setAppSettings: (settings: AppSettings) => void
  updateTheme: (theme: ThemeMode) => void
  updateKeyColor: (color: KeyColor) => void
  updateEditorSettings: (partial: Partial<EditorSettings>) => void
  updateDefaultModel: (modelId: string | null) => void
  toggleModelEnabled: (modelId: string) => void
  setLoadingSettings: (loading: boolean) => void

  // Workspace folder actions (new)
  setWorkspaceFolders: (folders: string[]) => void
  addWorkspaceFolder: (folder: string) => void
  removeWorkspaceFolder: (folder: string) => void
  setLoadingFolders: (loading: boolean) => void
}

export const useSettingsStore = create<SettingsState>()(
  subscribeWithSelector((set) => ({
    // Initial state
    isOpen: false,
    activePage: 'general',
    apiKeys: {},
    isLoadingKeys: false,
    appSettings: DEFAULT_APP_SETTINGS,
    isLoadingSettings: false,
    workspaceFolders: [],
    isLoadingFolders: false,

    // Modal actions
    openSettings: (page?: SettingsPage) => set({ isOpen: true, activePage: page ?? 'general' }),
    closeSettings: () => set({ isOpen: false }),
    setActivePage: (page) => set({ activePage: page }),

    // API key actions
    setApiKeys: (keys) => set({ apiKeys: keys }),
    setApiKey: (provider, key) =>
      set((s) => ({ apiKeys: { ...s.apiKeys, [provider]: key } })),
    removeApiKey: (provider) =>
      set((s) => {
        const next = { ...s.apiKeys }
        delete next[provider as keyof typeof next]
        return { apiKeys: next }
      }),
    setLoadingKeys: (loading) => set({ isLoadingKeys: loading }),

    // App settings actions
    setAppSettings: (settings) => set({ appSettings: settings }),
    updateTheme: (theme) =>
      set((s) => ({ appSettings: { ...s.appSettings, theme } })),
    updateKeyColor: (color) =>
      set((s) => ({ appSettings: { ...s.appSettings, keyColor: color } })),
    updateEditorSettings: (partial) =>
      set((s) => ({
        appSettings: {
          ...s.appSettings,
          editor: { ...s.appSettings.editor, ...partial },
        },
      })),
    updateDefaultModel: (modelId) =>
      set((s) => ({ appSettings: { ...s.appSettings, defaultModel: modelId } })),
    toggleModelEnabled: (modelId) =>
      set((s) => {
        const current = s.appSettings.enabledModels
        const next = current.includes(modelId)
          ? current.filter((id) => id !== modelId)
          : [...current, modelId]
        return { appSettings: { ...s.appSettings, enabledModels: next } }
      }),
    setLoadingSettings: (loading) => set({ isLoadingSettings: loading }),

    // Workspace folder actions
    setWorkspaceFolders: (folders) => set({ workspaceFolders: folders }),
    addWorkspaceFolder: (folder) =>
      set((s) => ({
        workspaceFolders: s.workspaceFolders.includes(folder)
          ? s.workspaceFolders
          : [...s.workspaceFolders, folder],
      })),
    removeWorkspaceFolder: (folder) =>
      set((s) => ({
        workspaceFolders: s.workspaceFolders.filter((f) => f !== folder),
      })),
    setLoadingFolders: (loading) => set({ isLoadingFolders: loading }),
  }))
)

// Selector hooks
export const useSettingsOpen = (): boolean => useSettingsStore((s) => s.isOpen)
export const useActivePage = (): SettingsPage => useSettingsStore((s) => s.activePage)
export const useApiKeys = (): ApiKeyMap => useSettingsStore((s) => s.apiKeys)
export const useIsLoadingKeys = (): boolean => useSettingsStore((s) => s.isLoadingKeys)
export const useAppSettings = (): AppSettings => useSettingsStore((s) => s.appSettings)
export const useWorkspaceFolders = (): string[] => useSettingsStore((s) => s.workspaceFolders)
