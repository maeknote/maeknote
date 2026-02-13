import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import type { SettingsPage, AppSettings, ThemeMode, KeyColor, EditorSettings } from '../types'
import { DEFAULT_APP_SETTINGS } from '../types'
import type { ApiKeyMap, MaekWorkspace } from '@shared/types'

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

  // Maek workspaces
  maekWorkspaces: MaekWorkspace[]
  isLoadingWorkspaces: boolean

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

  // Maek workspace actions
  setMaekWorkspaces: (workspaces: MaekWorkspace[]) => void
  addMaekWorkspace: (workspace: MaekWorkspace) => void
  removeMaekWorkspace: (path: string) => void
  setLoadingWorkspaces: (loading: boolean) => void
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
    maekWorkspaces: [],
    isLoadingWorkspaces: false,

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

    // Maek workspace actions
    setMaekWorkspaces: (workspaces) => set({ maekWorkspaces: workspaces }),
    addMaekWorkspace: (workspace) =>
      set((s) => ({
        maekWorkspaces: s.maekWorkspaces.some((w) => w.path === workspace.path)
          ? s.maekWorkspaces
          : [...s.maekWorkspaces, workspace],
      })),
    removeMaekWorkspace: (path) =>
      set((s) => ({
        maekWorkspaces: s.maekWorkspaces.filter((w) => w.path !== path),
      })),
    setLoadingWorkspaces: (loading) => set({ isLoadingWorkspaces: loading }),
  }))
)

// Selector hooks
export const useSettingsOpen = (): boolean => useSettingsStore((s) => s.isOpen)
export const useActivePage = (): SettingsPage => useSettingsStore((s) => s.activePage)
export const useApiKeys = (): ApiKeyMap => useSettingsStore((s) => s.apiKeys)
export const useIsLoadingKeys = (): boolean => useSettingsStore((s) => s.isLoadingKeys)
export const useAppSettings = (): AppSettings => useSettingsStore((s) => s.appSettings)
export const useMaekWorkspaces = (): MaekWorkspace[] => useSettingsStore((s) => s.maekWorkspaces)
