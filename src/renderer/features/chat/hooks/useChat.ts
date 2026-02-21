import { useCallback, useEffect } from 'react'
import { useChatStore } from '../stores/chatStore'
import { useSessionStore } from '../stores/sessionStore'
import { useFileContextStore } from '../stores/fileContextStore'
import { useImageAttachmentStore } from '../stores/imageAttachmentStore'
import type { ChatSendFileContext, ChatSendImageAttachment } from '@shared/types'

export function useChat() {
  const sendMessage = useCallback(async (content: string) => {
    const imageStore = useImageAttachmentStore.getState()
    const hasImages = imageStore.images.length > 0
    if (!content.trim() && !hasImages) return

    const store = useChatStore.getState()
    const sessionStore = useSessionStore.getState()
    if (store.isStreaming) return

    // Ensure we have an active session
    let sessionId = sessionStore.activeSessionId
    if (!sessionId) {
      sessionId = await sessionStore.createSession()
      if (!sessionId) {
        useChatStore.getState().setStreamError('Failed to create chat session')
        return
      }
    }

    // Collect file context attachments
    const attachments = useFileContextStore.getState().attachments
    const fileContexts: ChatSendFileContext[] | undefined =
      attachments.length > 0
        ? attachments.map((a) => ({
            kind: a.kind,
            filePath: a.filePath,
            fileName: a.fileName,
            content: a.content,
            ...(a.startLine != null ? { startLine: a.startLine } : {}),
            ...(a.endLine != null ? { endLine: a.endLine } : {})
          }))
        : undefined

    // Collect image attachments
    const currentImages = imageStore.images
    const images: ChatSendImageAttachment[] | undefined =
      currentImages.length > 0
        ? currentImages.map((img) => ({
            dataUrl: img.dataUrl,
            mimeType: img.mimeType,
            fileName: img.fileName
          }))
        : undefined

    // Add user message to UI immediately (with attachment metadata)
    store.addMessage(
      'user',
      content,
      attachments.length > 0 ? [...attachments] : undefined,
      currentImages.length > 0 ? [...currentImages] : undefined
    )
    store.setStreaming(true)

    // Clear attachments after capturing
    useFileContextStore.getState().clearAttachments()
    useImageAttachmentStore.getState().clearImages()

    // Add empty assistant message for streaming tokens
    store.addMessage('assistant', '')

    // Send to main process
    const result = await window.api.chatSend({
      sessionId,
      content,
      modelId: store.selectedModel,
      fileContexts,
      images
    })

    if (!result.success) {
      store.setStreaming(false)
      store.setStreamError(result.error ?? 'Failed to send message')
      // Remove the empty assistant message
      const msgs = useChatStore.getState().messages
      useChatStore.setState({
        messages: msgs.slice(0, -1)
      })
    }
  }, [])

  // Subscribe to stream events
  useEffect(() => {
    const unsubDelta = window.api.onChatStreamDelta((data) => {
      // Only append tokens for the active session
      const activeId = useSessionStore.getState().activeSessionId
      if (data.sessionId === activeId) {
        useChatStore.getState().appendToken(data.delta)
      }
    })

    const unsubDone = window.api.onChatStreamDone((data) => {
      const activeId = useSessionStore.getState().activeSessionId
      if (data.sessionId !== activeId) return

      useChatStore.getState().setStreaming(false)

      // Auto-title the session if it's the first exchange
      const sessionStore = useSessionStore.getState()
      const session = sessionStore.sessions.find((s) => s.id === data.sessionId)
      if (session && session.title === 'New Chat') {
        const messages = useChatStore.getState().messages
        const firstUserMsg = messages.find((m) => m.role === 'user')
        if (firstUserMsg) {
          const title =
            firstUserMsg.content.length > 40
              ? firstUserMsg.content.slice(0, 40) + '...'
              : firstUserMsg.content
          sessionStore.updateTitle(data.sessionId, title)
        }
      }
    })

    const unsubError = window.api.onChatStreamError((data) => {
      const activeId = useSessionStore.getState().activeSessionId
      if (data.sessionId !== activeId) return

      const chatStore = useChatStore.getState()
      chatStore.setStreaming(false)
      chatStore.setStreamError(data.error)
      // Remove the empty assistant message
      const msgs = useChatStore.getState().messages
      const last = msgs[msgs.length - 1]
      if (last && last.role === 'assistant' && last.content === '') {
        useChatStore.setState({ messages: msgs.slice(0, -1) })
      }
      console.error('[Chat] Stream error:', data.error)
    })

    return () => {
      unsubDelta()
      unsubDone()
      unsubError()
    }
  }, [])

  const stopStreaming = useCallback(async () => {
    const sessionId = useSessionStore.getState().activeSessionId
    if (sessionId) {
      await window.api.chatStop(sessionId)
    }
    useChatStore.getState().setStreaming(false)
  }, [])

  return { sendMessage, stopStreaming }
}
