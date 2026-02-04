import type { LLMProvider } from '@shared/types'

export type SettingsPage = 'general' | 'models'

export interface ProviderConfig {
  id: LLMProvider
  label: string
  description: string
  docsUrl: string
}
