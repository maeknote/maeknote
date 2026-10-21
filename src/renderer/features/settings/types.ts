// Settings page navigation
export type SettingsPage = 'general' | 'intelligence' | 'data' | 'about'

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
export const FONT_SIZE_DEFAULT = 14

// ===== Line Spacing =====
// Range: 1.0-2.0 with 0.1 step
export type LineSpacing = number

export const LINE_SPACING_MIN = 1.0
export const LINE_SPACING_MAX = 2.0
export const LINE_SPACING_STEP = 0.1
export const LINE_SPACING_DEFAULT = 1.5

// ===== Editor Settings =====
export interface EditorSettings {
  fontFamily: FontFamily
  fontSize: FontSize
  lineSpacing: LineSpacing
}

export const DEFAULT_EDITOR_SETTINGS: EditorSettings = {
  fontFamily: 'inter',
  fontSize: 14,
  lineSpacing: 1.5
}

// Full app settings (persisted in electron-store)
export interface AppSettings {
  theme: ThemeMode
  keyColor: KeyColor
  editor: EditorSettings
  defaultModel: string | null
  enabledModels: string[]
  layout: {
    isLeftCollapsed: boolean
    isRightCollapsed: boolean
    leftWidth?: number
    rightWidth?: number
  }
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'system',
  keyColor: 'red',
  editor: DEFAULT_EDITOR_SETTINGS,
  defaultModel: null,
  enabledModels: [],
  layout: {
    isLeftCollapsed: false,
    isRightCollapsed: false,
    leftWidth: 300,
    rightWidth: 360
  }
}

// Re-export model registry from shared module
export { AI_PROVIDERS, ALL_MODELS } from '@shared/ai-models'
export type { AIModelDef as ModelConfig, AIProviderDef as ProviderConfig } from '@shared/ai-models'

// Legacy alias for backwards compatibility
import { ALL_MODELS as _ALL_MODELS } from '@shared/ai-models'
export const AVAILABLE_MODELS = _ALL_MODELS
