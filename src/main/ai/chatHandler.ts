import { streamText } from 'ai'
import type { BrowserWindow, IpcMain } from 'electron'
import type Database from 'better-sqlite3'
import { IPC_CHANNELS } from '../../shared/constants'
import type { ChatSendRequest, ChatSendResult, ChatSendFileContext } from '../../shared/types'
import { createModelForChat } from './registry'
import {
  addMessage,
  getMessages,
  getAllMessages,
  createSession,
  getSessions,
  deleteSession,
  updateSessionTitle,
  getTableNames,
  getTableRows
} from './db'

function escapeXmlAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
}

function buildUserContent(content: string, fileContexts?: ChatSendFileContext[]): string {
  if (!fileContexts || fileContexts.length === 0) return content

  const parts: string[] = []
  for (const ctx of fileContexts) {
    const path = escapeXmlAttr(ctx.filePath)
    const name = escapeXmlAttr(ctx.fileName)
    if (ctx.kind === 'file') {
      parts.push(`<file path="${path}" name="${name}">\n${ctx.content}\n</file>`)
    } else {
      const lines = ctx.startLine && ctx.endLine ? ` lines="${ctx.startLine}-${ctx.endLine}"` : ''
      parts.push(`<snippet path="${path}" name="${name}"${lines}>\n${ctx.content}\n</snippet>`)
    }
  }
  parts.unshift(content)
  return parts.join('\n\n')
}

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
      const { sessionId, content, modelId, fileContexts, images } = req

      try {
        const apiKeys = store.get('apiKeys', {})

        // Build enriched content with file contexts
        const enrichedContent = buildUserContent(content, fileContexts)

        // Save user message to DB (enriched content so history is self-contained)
        addMessage(db, sessionId, 'user', enrichedContent, modelId)

        // Load conversation history from DB
        const history = getMessages(db, sessionId)

        // Create AI model instance
        const model = createModelForChat(modelId, apiKeys)

        // Set up abort controller
        const abortController = new AbortController()
        activeStreams.set(sessionId, abortController)

        // Start streaming in background (don't await — we return immediately)
        ;(async () => {
          const FIRST_CHUNK_TIMEOUT_MS = 15_000
          let timedOut = false
          const timeoutId = setTimeout(() => {
            timedOut = true
            abortController.abort()
          }, FIRST_CHUNK_TIMEOUT_MS)

          let fullText = ''

          try {
            const hasImages = images && images.length > 0
            const messages = history.map((m, idx) => {
              const role = m.role as 'user' | 'assistant' | 'system'
              // Only the last user message (current send) gets multipart content with images
              if (hasImages && role === 'user' && idx === history.length - 1) {
                const parts: Array<
                  | { type: 'text'; text: string }
                  | { type: 'image'; image: string; mediaType?: string }
                > = []
                if (m.content.trim()) {
                  parts.push({ type: 'text', text: m.content })
                }
                for (const img of images!) {
                  parts.push({ type: 'image', image: img.dataUrl, mediaType: img.mimeType })
                }
                return { role, content: parts }
              }
              return { role, content: m.content }
            })

            const result = streamText({
              model,
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              messages: messages as any,
              maxRetries: 0,
              abortSignal: abortController.signal
            })

            let receivedFirstChunk = false

            for await (const chunk of result.textStream) {
              if (!receivedFirstChunk) {
                receivedFirstChunk = true
                clearTimeout(timeoutId)
              }
              fullText += chunk
              getMainWindow()?.webContents.send(IPC_CHANNELS.CHAT_STREAM_DELTA, {
                sessionId,
                delta: chunk
              })
            }

            clearTimeout(timeoutId)

            // Empty response = likely silent API error (bad key, provider issue)
            if (fullText.length === 0) {
              console.error('[Chat] Empty response from model:', modelId)
              getMainWindow()?.webContents.send(IPC_CHANNELS.CHAT_STREAM_ERROR, {
                sessionId,
                error: 'No response received. Please check your API key and try again.'
              })
              return
            }

            // Save assistant message to DB
            try {
              const msg = addMessage(db, sessionId, 'assistant', fullText, modelId)
              getMainWindow()?.webContents.send(IPC_CHANNELS.CHAT_STREAM_DONE, {
                sessionId,
                messageId: msg.id,
                fullContent: fullText
              })
            } catch (dbErr) {
              console.error('[Chat] Failed to save assistant message:', dbErr)
              // DB save failed but streaming succeeded — still send DONE (without messageId)
              getMainWindow()?.webContents.send(IPC_CHANNELS.CHAT_STREAM_DONE, {
                sessionId,
                messageId: null,
                fullContent: fullText
              })
            }
          } catch (err: unknown) {
            clearTimeout(timeoutId)

            // Don't send error for intentional aborts (but do for timeouts)
            if (err instanceof Error && err.name === 'AbortError') {
              if (timedOut) {
                getMainWindow()?.webContents.send(IPC_CHANNELS.CHAT_STREAM_ERROR, {
                  sessionId,
                  error: 'Connection timed out. Please check your API key and try again.'
                })
              }
              return
            }

            // Save partial response if any text was received
            if (fullText.length > 0) {
              try {
                addMessage(db, sessionId, 'assistant', fullText, modelId)
              } catch {
                // DB save also failed — ignore (text is already shown in UI)
              }
            }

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

  ipcMain.handle(IPC_CHANNELS.CHAT_GET_ALL_MESSAGES, (_, { limit }: { limit: number }) => {
    try {
      const messages = getAllMessages(db, limit)
      return { success: true, messages }
    } catch (err: unknown) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Failed to get all messages'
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

  // SQLite introspection (dev dashboard)
  ipcMain.handle(IPC_CHANNELS.SQLITE_GET_TABLES, () => {
    try {
      const tables = getTableNames(db)
      return { success: true, tables }
    } catch (err: unknown) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Failed to get tables'
      }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.SQLITE_GET_TABLE_ROWS,
    (_, { tableName, limit }: { tableName: string; limit: number }) => {
      try {
        const data = getTableRows(db, tableName, limit)
        return { success: true, data }
      } catch (err: unknown) {
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to get table rows'
        }
      }
    }
  )
}
