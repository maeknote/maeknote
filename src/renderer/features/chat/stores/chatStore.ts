import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import type { ChatMessage } from '../types'
import { ALL_MODELS } from '@shared/ai-models'

interface ChatState {
  messages: ChatMessage[]
  isStreaming: boolean
  selectedModel: string

  // Actions
  addMessage: (role: 'user' | 'assistant', content: string) => void
  appendToken: (token: string) => void
  setStreaming: (streaming: boolean) => void
  setModel: (modelId: string) => void
  clearMessages: () => void
  loadMessages: (messages: ChatMessage[]) => void
}

const DEFAULT_MODEL = ALL_MODELS[0]?.id ?? ''

export const useChatStore = create<ChatState>()(
  subscribeWithSelector((set) => ({
    messages: [],
    isStreaming: false,
    selectedModel: DEFAULT_MODEL,

    addMessage: (role, content) => {
      const msg: ChatMessage = {
        id: crypto.randomUUID(),
        role,
        content,
        timestamp: Date.now()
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

    loadMessages: (messages) => set({ messages, isStreaming: false })
  }))
)

// Selector hooks
export const useMessages = (): ChatMessage[] => useChatStore((s) => s.messages)
export const useIsStreaming = (): boolean => useChatStore((s) => s.isStreaming)
export const useSelectedModel = (): string => useChatStore((s) => s.selectedModel)
