import type { LLMProvider } from '@shared/types'

export type SettingsPage = 'general' | 'editor' | 'intelligence' | 'data' | 'keybindings' | 'about'

export interface ProviderConfig {
  id: LLMProvider
  label: string
  description: string
  docsUrl: string
}
