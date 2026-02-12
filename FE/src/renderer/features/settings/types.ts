import type { LLMProvider } from '@shared/types'

// Settings page navigation - reduced from 6 to 4 pages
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
  { id: 'red', label: 'Swiss Red', value: '#C04E3E', hoverValue: '#A3392F' },
  { id: 'blue', label: 'Blue', value: '#3E6BC0', hoverValue: '#2F52A3' },
  { id: 'green', label: 'Green', value: '#3E8C5C', hoverValue: '#2F7349' },
  { id: 'purple', label: 'Purple', value: '#6B3EC0', hoverValue: '#522FA3' },
  { id: 'orange', label: 'Orange', value: '#C07A3E', hoverValue: '#A3612F' },
  { id: 'pink', label: 'Pink', value: '#C03E7A', hoverValue: '#A32F61' },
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
  { id: 'source-sans', label: 'Source Sans', value: '"Source Sans Pro", "Source Sans 3", sans-serif' },
  { id: 'fira-code', label: 'Fira Code', value: '"Fira Code", "SF Mono", Consolas, monospace' },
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
  lineSpacing: 1.5,
}

// Full app settings (persisted in electron-store)
export interface AppSettings {
  theme: ThemeMode
  keyColor: KeyColor
  editor: EditorSettings
  defaultModel: string | null
  enabledModels: string[]
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  theme: 'system',
  keyColor: 'red',
  editor: DEFAULT_EDITOR_SETTINGS,
  defaultModel: null,
  enabledModels: [],
}

// Model configuration
export interface ModelConfig {
  id: string
  provider: LLMProvider
  label: string
}

export const AVAILABLE_MODELS: ModelConfig[] = [
  // Anthropic
  { id: 'claude-4-opus', provider: 'anthropic', label: 'Claude 4 Opus' },
  { id: 'claude-4-sonnet', provider: 'anthropic', label: 'Claude 4 Sonnet' },
  { id: 'claude-4-haiku', provider: 'anthropic', label: 'Claude 4 Haiku' },
  // OpenAI
  { id: 'gpt-4o', provider: 'openai', label: 'GPT-4o' },
  { id: 'gpt-4o-mini', provider: 'openai', label: 'GPT-4o Mini' },
  // Google
  { id: 'gemini-2.0-flash', provider: 'google', label: 'Gemini 2.0 Flash' },
  { id: 'gemini-2.0-pro', provider: 'google', label: 'Gemini 2.0 Pro' },
  // Groq
  { id: 'llama-3.3-70b', provider: 'groq', label: 'Llama 3.3 70B' },
  { id: 'mixtral-8x7b', provider: 'groq', label: 'Mixtral 8x7B' },
  // Mistral
  { id: 'mistral-large', provider: 'mistral', label: 'Mistral Large' },
  { id: 'mistral-medium', provider: 'mistral', label: 'Mistral Medium' },
  // Cohere
  { id: 'command-r-plus', provider: 'cohere', label: 'Command R+' },
  { id: 'command-r', provider: 'cohere', label: 'Command R' },
]

// Provider configuration for API key input
export interface ProviderConfig {
  id: LLMProvider
  label: string
  description: string
  docsUrl: string
}
