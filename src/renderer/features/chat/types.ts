export type { AIProviderId, AIModelDef, AIProviderDef } from '@shared/ai-models'

export type FileAttachmentKind = 'file' | 'snippet'

export interface FileAttachment {
  id: string
  kind: FileAttachmentKind
  filePath: string
  fileName: string
  content: string
  startLine?: number
  endLine?: number
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  timestamp: number
  attachments?: FileAttachment[]
}

export interface Session {
  id: string
  title: string
  modelId?: string | null
  createdAt: number
  updatedAt: number
}
