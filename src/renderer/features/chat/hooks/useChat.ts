import { useCallback, useEffect } from 'react'
import { useChatStore } from '../stores/chatStore'
import { useSessionStore } from '../stores/sessionStore'
import { useFileContextStore } from '../stores/fileContextStore'
import { useImageAttachmentStore } from '../stores/imageAttachmentStore'
import { useTabStore } from '../../editor/stores/tabStore'
import { getTabFileContent } from '../../editor/utils/frontmatter'
import type { FileAttachment } from '../types'
import type { ChatSendFileContext, ChatSendImageAttachment } from '@shared/types'
import { useWorkspaceStore } from '../../explorer/stores/workspaceStore'

function getFileNameFromPath(filePath: string): string {
  const segments = filePath.split(/[/\\]/)
  return segments[segments.length - 1] ?? filePath
}

function toContextPath(filePath: string, rootPath: string | null): string {
  if (!rootPath) return filePath
  if (filePath === rootPath) return '.'
  if (filePath.startsWith(rootPath + '/')) {
    return filePath.slice(rootPath.length + 1)
  }
  return filePath
}

async function buildAutoIncludedAttachment(
  attachments: FileAttachment[]
): Promise<FileAttachment | null> {
  const { activeTabId, tabs } = useTabStore.getState()
  if (!activeTabId) return null

  const activeTab = tabs.find((tab) => tab.id === activeTabId)
  if (!activeTab) return null

  if (
    attachments.some(
      (attachment) => attachment.kind === 'file' && attachment.filePath === activeTab.id
    )
  ) {
    return null
  }

  let content: string | null = null

  if (activeTab.viewKind === 'editor') {
    content = getTabFileContent(activeTab)
  } else {
    const result = await window.api.readFile(activeTab.id)
    if (!result.success || result.kind === 'unsupported') {
      return null
    }
    content = result.content
  }

  return {
    id: crypto.randomUUID(),
    kind: 'file',
    filePath: activeTab.id,
    fileName: activeTab.name || getFileNameFromPath(activeTab.id),
    content
  }
}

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
    const fileContextState = useFileContextStore.getState()
    const attachments = fileContextState.attachments
    const combinedAttachments = [...attachments]

    if (fileContextState.autoIncludeActiveFile) {
      const autoAttachment = await buildAutoIncludedAttachment(attachments)
      if (autoAttachment) {
        combinedAttachments.push(autoAttachment)
      }
    }

    const rootPath = useWorkspaceStore.getState().rootPath
    const fileContexts: ChatSendFileContext[] | undefined =
      combinedAttachments.length > 0
        ? combinedAttachments.map((a) => ({
            kind: a.kind,
            filePath: toContextPath(a.filePath, rootPath),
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
      combinedAttachments.length > 0 ? combinedAttachments : undefined,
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
