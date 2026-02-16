import { streamText } from 'ai'
import type { BrowserWindow, IpcMain } from 'electron'
import type Database from 'better-sqlite3'
import { IPC_CHANNELS } from '../../shared/constants'
import type { ChatSendRequest, ChatSendResult } from '../../shared/types'
import { createModelForChat } from './registry'
import {
  addMessage,
  getMessages,
  createSession,
  getSessions,
  deleteSession,
  updateSessionTitle
} from './db'

const activeStreams = new Map<string, AbortController>()

export function cleanupChatStreams(): void {
  activeStreams.forEach((controller) => controller.abort())
  activeStreams.clear()
}

interface ApiKeyStore {
  get(
    key: 'apiKeys',
    defaultValue: Partial<Record<string, string>>
  ): Partial<Record<string, string>>
}

export function registerChatHandlers(
  ipcMain: IpcMain,
  getMainWindow: () => BrowserWindow | null,
  db: Database.Database,
  store: ApiKeyStore
): void {
  // chat:send — start streaming
  ipcMain.handle(
    IPC_CHANNELS.CHAT_SEND,
    async (_, req: ChatSendRequest): Promise<ChatSendResult> => {
      const { sessionId, content, modelId } = req

      try {
        const apiKeys = store.get('apiKeys', {})

        // Save user message to DB
        addMessage(db, sessionId, 'user', content, modelId)

        // Load conversation history from DB
        const history = getMessages(db, sessionId)

        // Create AI model instance
        const model = createModelForChat(modelId, apiKeys)

        // Set up abort controller
        const abortController = new AbortController()
        activeStreams.set(sessionId, abortController)

        // Start streaming in background (don't await — we return immediately)
        ;(async () => {
          try {
            const result = streamText({
              model,
              messages: history.map((m) => ({
                role: m.role as 'user' | 'assistant' | 'system',
                content: m.content
              })),
              abortSignal: abortController.signal
            })

            let fullText = ''

            for await (const chunk of result.textStream) {
              fullText += chunk
              getMainWindow()?.webContents.send(IPC_CHANNELS.CHAT_STREAM_DELTA, {
                sessionId,
                delta: chunk
              })
            }

            // Save assistant message to DB
            const msg = addMessage(db, sessionId, 'assistant', fullText, modelId)
            getMainWindow()?.webContents.send(IPC_CHANNELS.CHAT_STREAM_DONE, {
              sessionId,
              messageId: msg.id,
              fullContent: fullText
            })
          } catch (err: unknown) {
            // Don't send error for intentional aborts
            if (err instanceof Error && err.name === 'AbortError') return

            const errorMessage = err instanceof Error ? err.message : 'Unknown streaming error'
            console.error('[Chat] Stream error:', errorMessage)
            getMainWindow()?.webContents.send(IPC_CHANNELS.CHAT_STREAM_ERROR, {
              sessionId,
              error: errorMessage
            })
          } finally {
            activeStreams.delete(sessionId)
          }
        })()

        return { success: true }
      } catch (err: unknown) {
        const errorMessage = err instanceof Error ? err.message : 'Failed to start chat'
        console.error('[Chat] Send error:', errorMessage)
        return { success: false, error: errorMessage }
      }
    }
  )

  // chat:stop — abort active stream
  ipcMain.handle(IPC_CHANNELS.CHAT_STOP, (_, { sessionId }: { sessionId: string }) => {
    activeStreams.get(sessionId)?.abort()
    activeStreams.delete(sessionId)
    return { success: true }
  })

  // Session CRUD
  ipcMain.handle(
    IPC_CHANNELS.CHAT_CREATE_SESSION,
    (_, { title, modelId }: { title?: string; modelId?: string } = {}) => {
      try {
        const session = createSession(db, title, modelId ?? null)
        return { success: true, session }
      } catch (err: unknown) {
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to create session'
        }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.CHAT_GET_SESSIONS, () => {
    try {
      const sessions = getSessions(db)
      return { success: true, sessions }
    } catch (err: unknown) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Failed to get sessions'
      }
    }
  })

  ipcMain.handle(IPC_CHANNELS.CHAT_DELETE_SESSION, (_, { sessionId }: { sessionId: string }) => {
    try {
      deleteSession(db, sessionId)
      return { success: true }
    } catch (err: unknown) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Failed to delete session'
      }
    }
  })

  ipcMain.handle(IPC_CHANNELS.CHAT_GET_MESSAGES, (_, { sessionId }: { sessionId: string }) => {
    try {
      const messages = getMessages(db, sessionId)
      return { success: true, messages }
    } catch (err: unknown) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Failed to get messages'
      }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.CHAT_UPDATE_SESSION_TITLE,
    (_, { sessionId, title }: { sessionId: string; title: string }) => {
      try {
        updateSessionTitle(db, sessionId, title)
        return { success: true }
      } catch (err: unknown) {
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to update session title'
        }
      }
    }
  )
}
