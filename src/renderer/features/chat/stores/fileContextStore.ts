import { create } from 'zustand'
import type { FileAttachment } from '../types'

interface FileContextState {
  attachments: FileAttachment[]
  pendingInlineInsert: string | null
  autoIncludeActiveFile: boolean

  addFileAttachment: (filePath: string, fileName: string, content: string) => void
  addSnippetAttachment: (
    filePath: string,
    fileName: string,
    content: string,
    startLine: number,
    endLine: number
  ) => void
  removeAttachment: (id: string) => void
  clearAttachments: () => void
  setAutoIncludeActiveFile: (enabled: boolean) => void
  consumePendingInlineInsert: () => string | null
}

export const useFileContextStore = create<FileContextState>()((set, get) => ({
  attachments: [],
  pendingInlineInsert: null,
  autoIncludeActiveFile: false,

  addFileAttachment: (filePath, fileName, content) => {
    const state = get()
    // Prevent duplicate file attachments for the same path
    if (state.attachments.some((a) => a.kind === 'file' && a.filePath === filePath)) return

    const attachment: FileAttachment = {
      id: crypto.randomUUID(),
      kind: 'file',
      filePath,
      fileName,
      content
    }
    set({ attachments: [...state.attachments, attachment] })
  },

  addSnippetAttachment: (filePath, fileName, content, startLine, endLine) => {
    set((s) => {
      // Prevent duplicate snippet for same file + line range
      const exists = s.attachments.some(
        (a) =>
          a.kind === 'snippet' &&
          a.filePath === filePath &&
          a.startLine === startLine &&
          a.endLine === endLine
      )
      if (exists) return s

      const attachment: FileAttachment = {
        id: crypto.randomUUID(),
        kind: 'snippet',
        filePath,
        fileName,
        content,
        startLine,
        endLine
      }
      return {
        attachments: [...s.attachments, attachment],
        pendingInlineInsert: `@${fileName}:${startLine}-${endLine} `
      }
    })
  },

  removeAttachment: (id) => {
    set((s) => ({ attachments: s.attachments.filter((a) => a.id !== id) }))
  },

  clearAttachments: () => set({ attachments: [], pendingInlineInsert: null }),

  setAutoIncludeActiveFile: (enabled) => set({ autoIncludeActiveFile: enabled }),

  consumePendingInlineInsert: () => {
    const value = get().pendingInlineInsert
    if (value !== null) {
      set({ pendingInlineInsert: null })
    }
    return value
  }
}))

// Selector hooks
export const useAttachments = (): FileAttachment[] => useFileContextStore((s) => s.attachments)
export const useAutoIncludeActiveFile = (): boolean =>
  useFileContextStore((s) => s.autoIncludeActiveFile)
