// Settings page navigation
export type SettingsPage = 'general' | 'workspace' | 'skills' | 'about'

// Theme types
export type ThemeMode = 'light' | 'dark' | 'system'

// Key color presets
export type KeyColor = 'red' | 'blue' | 'green' | 'purple' | 'orange' | 'pink'

export interface KeyColorConfig {
  id: KeyColor
  label: string
  value: string
  hoverValue: string
}

export const KEY_COLOR_PRESETS: KeyColorConfig[] = [
  { id: 'red', label: 'Maek Red', value: '#C04E3E', hoverValue: '#A3392F' },
  { id: 'blue', label: 'Blue', value: '#3E6BC0', hoverValue: '#2F52A3' },
  { id: 'green', label: 'Green', value: '#3E8C5C', hoverValue: '#2F7349' },
  { id: 'purple', label: 'Purple', value: '#6B3EC0', hoverValue: '#522FA3' },
  { id: 'orange', label: 'Orange', value: '#C07A3E', hoverValue: '#A3612F' },
  { id: 'pink', label: 'Pink', value: '#C03E7A', hoverValue: '#A32F61' }
]

// ===== Font Family =====
export type FontFamily = 'inter' | 'georgia' | 'merriweather' | 'source-sans' | 'fira-code'

export interface FontPreset {
  id: FontFamily
  label: string
  value: string
}

export const FONT_PRESETS: FontPreset[] = [
  { id: 'inter', label: 'Inter', value: 'Inter, Pretendard, -apple-system, sans-serif' },
  { id: 'georgia', label: 'Georgia', value: 'Georgia, "Times New Roman", serif' },
  { id: 'merriweather', label: 'Merriweather', value: 'Merriweather, Georgia, serif' },
  {
    id: 'source-sans',
    label: 'Source Sans',
    value: '"Source Sans Pro", "Source Sans 3", sans-serif'
  },
  { id: 'fira-code', label: 'Fira Code', value: '"Fira Code", "SF Mono", Consolas, monospace' }
]

// ===== Font Size =====
// Range: 10-20px with 0.1 step
export type FontSize = number

export const FONT_SIZE_MIN = 10
export const FONT_SIZE_MAX = 20
export const FONT_SIZE_STEP = 0.1
export const FONT_SIZE_DEFAULT = 16

// ===== Line Spacing =====
// Range: 1.0-2.0 with 0.1 step
export type LineSpacing = number

export const LINE_SPACING_MIN = 1.0
export const LINE_SPACING_MAX = 2.0
export const LINE_SPACING_STEP = 0.1
export const LINE_SPACING_DEFAULT = 1.6

// ===== Editor Settings =====
export interface EditorSettings {
  fontFamily: FontFamily
  fontSize: FontSize
  lineSpacing: LineSpacing
}

// New-install defaults. Stored settings always win (see main DEFAULT_APP_SETTINGS).
export const DEFAULT_EDITOR_SETTINGS: EditorSettings = {
  fontFamily: 'inter',
  fontSize: FONT_SIZE_DEFAULT,
  lineSpacing: LINE_SPACING_DEFAULT
}

// Full app settings (persisted in electron-store)
export interface AppSettings {
  theme: ThemeMode
  keyColor: KeyColor
  confirmExternalLinks?: boolean
  editor: EditorSettings
  layout: {
    isLeftCollapsed: boolean
    leftWidth?: number
  }
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'system',
  keyColor: 'red',
  confirmExternalLinks: true,
  editor: DEFAULT_EDITOR_SETTINGS,
  layout: {
    isLeftCollapsed: false,
    leftWidth: 300
  }
}
