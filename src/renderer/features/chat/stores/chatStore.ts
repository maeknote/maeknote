import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import type { ChatMessage, ModelId, ModelOption } from '../types'

export const MODELS: ModelOption[] = [
  { id: 'gpt-4o', label: 'GPT-4o', provider: 'OpenAI' },
  { id: 'gpt-4o-mini', label: 'GPT-4o mini', provider: 'OpenAI' },
  { id: 'claude-3.5-sonnet', label: 'Claude 3.5 Sonnet', provider: 'Anthropic' },
  { id: 'claude-3-haiku', label: 'Claude 3 Haiku', provider: 'Anthropic' },
  { id: 'llama-3.1-70b', label: 'Llama 3.1 70B', provider: 'Meta' },
  { id: 'gemini-1.5-pro', label: 'Gemini 1.5 Pro', provider: 'Google' },
]

interface ChatState {
  messages: ChatMessage[]
  isStreaming: boolean
  selectedModel: ModelId

  // Actions
  addMessage: (role: 'user' | 'assistant', content: string) => void
  appendToken: (token: string) => void
  setStreaming: (streaming: boolean) => void
  setModel: (modelId: ModelId) => void
  clearMessages: () => void
  loadMessages: (messages: ChatMessage[]) => void
}

export const useChatStore = create<ChatState>()(
  subscribeWithSelector((set) => ({
    messages: [],
    isStreaming: false,
    selectedModel: 'gpt-4o',

    addMessage: (role, content) => {
      const msg: ChatMessage = {
        id: crypto.randomUUID(),
        role,
        content,
        timestamp: Date.now(),
      }
      set((s) => ({ messages: [...s.messages, msg] }))
    },

    appendToken: (token) => {
      set((s) => {
        const msgs = [...s.messages]
        const last = msgs[msgs.length - 1]
        if (last && last.role === 'assistant') {
          msgs[msgs.length - 1] = { ...last, content: last.content + token }
        }
        return { messages: msgs }
      })
    },

    setStreaming: (streaming) => set({ isStreaming: streaming }),

    setModel: (modelId) => set({ selectedModel: modelId }),

    clearMessages: () => set({ messages: [], isStreaming: false }),

    loadMessages: (messages) => set({ messages, isStreaming: false }),
  }))
)

// Selector hooks
export const useMessages = (): ChatMessage[] => useChatStore((s) => s.messages)
export const useIsStreaming = (): boolean => useChatStore((s) => s.isStreaming)
export const useSelectedModel = (): ModelId => useChatStore((s) => s.selectedModel)
