import { useCallback } from 'react'
import { useChatStore } from '../stores/chatStore'
import { getMockResponse } from '../mocks'

export function useChat() {
  const sendMessage = useCallback((content: string) => {
    if (!content.trim()) return

    const store = useChatStore.getState()
    if (store.isStreaming) return

    // Add user message
    store.addMessage('user', content)

    // Get rule-based mock response and add immediately
    const response = getMockResponse(content)
    store.addMessage('assistant', response)
  }, [])

  const stopStreaming = useCallback(() => {
    useChatStore.getState().setStreaming(false)
  }, [])

  return { sendMessage, stopStreaming }
}
