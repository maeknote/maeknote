export type { AIProviderId, AIModelDef, AIProviderDef } from '@shared/ai-models'

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  timestamp: number
}

export interface Session {
  id: string
  title: string
  modelId?: string | null
  createdAt: number
  updatedAt: number
}
