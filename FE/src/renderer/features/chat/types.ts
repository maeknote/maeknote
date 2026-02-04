export type ModelId =
  | 'gpt-4o'
  | 'gpt-4o-mini'
  | 'claude-3.5-sonnet'
  | 'claude-3-haiku'
  | 'llama-3.1-70b'
  | 'gemini-1.5-pro'

export interface ModelOption {
  id: ModelId
  label: string
  provider: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  timestamp: number
}

export interface Session {
  id: string
  title: string
  createdAt: number
  updatedAt: number
}
