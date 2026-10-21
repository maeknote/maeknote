import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import type { SettingsPage, AppSettings, ThemeMode, KeyColor, EditorSettings } from '../types'
import { DEFAULT_APP_SETTINGS } from '../types'
import type { MaekWorkspace } from '@shared/types'

interface SettingsState {
  // Modal state
  isOpen: boolean
  activePage: SettingsPage

  // App settings
  appSettings: AppSettings
  isLoadingSettings: boolean

  // Maek workspaces
  maekWorkspaces: MaekWorkspace[]
  isLoadingWorkspaces: boolean

  // Modal actions
  openSettings: (page?: SettingsPage) => void
  closeSettings: () => void
  setActivePage: (page: SettingsPage) => void

  // App settings actions
  setAppSettings: (settings: AppSettings) => void
  updateTheme: (theme: ThemeMode) => void
  updateKeyColor: (color: KeyColor) => void
  updateEditorSettings: (partial: Partial<EditorSettings>) => void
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
    appSettings: DEFAULT_APP_SETTINGS,
    isLoadingSettings: false,
    maekWorkspaces: [],
    isLoadingWorkspaces: false,

    // Modal actions
    openSettings: (page?: SettingsPage) => set({ isOpen: true, activePage: page ?? 'general' }),
    closeSettings: () => set({ isOpen: false }),
    setActivePage: (page) => set({ activePage: page }),

    // App settings actions
    setAppSettings: (settings) => set({ appSettings: settings }),
    updateTheme: (theme) => set((s) => ({ appSettings: { ...s.appSettings, theme } })),
    updateKeyColor: (color) => set((s) => ({ appSettings: { ...s.appSettings, keyColor: color } })),
    updateEditorSettings: (partial) =>
      set((s) => ({
        appSettings: {
          ...s.appSettings,
          editor: { ...s.appSettings.editor, ...partial }
        }
      })),
    setLoadingSettings: (loading) => set({ isLoadingSettings: loading }),

    // Maek workspace actions
    setMaekWorkspaces: (workspaces) => set({ maekWorkspaces: workspaces }),
    addMaekWorkspace: (workspace) =>
      set((s) => ({
        maekWorkspaces: s.maekWorkspaces.some((w) => w.path === workspace.path)
          ? s.maekWorkspaces
          : [...s.maekWorkspaces, workspace]
      })),
    removeMaekWorkspace: (path) =>
      set((s) => ({
        maekWorkspaces: s.maekWorkspaces.filter((w) => w.path !== path)
      })),
    setLoadingWorkspaces: (loading) => set({ isLoadingWorkspaces: loading })
  }))
)

// Selector hooks
export const useSettingsOpen = (): boolean => useSettingsStore((s) => s.isOpen)
export const useActivePage = (): SettingsPage => useSettingsStore((s) => s.activePage)
export const useAppSettings = (): AppSettings => useSettingsStore((s) => s.appSettings)
export const useMaekWorkspaces = (): MaekWorkspace[] => useSettingsStore((s) => s.maekWorkspaces)
