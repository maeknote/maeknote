export { SettingsModal } from './components/SettingsModal'
export {
  useSettingsStore,
  useSettingsOpen,
  useAppSettings,
  useMaekWorkspaces
} from './stores/settingsStore'
export { useInitializeSettings, applyKeyColor } from './hooks/useInitializeSettings'
export type { SettingsPage, ThemeMode, KeyColor, AppSettings, EditorSettings } from './types'
export { KEY_COLOR_PRESETS, DEFAULT_APP_SETTINGS } from './types'
