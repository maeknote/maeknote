// Clipboard Store - In-memory clipboard for file copy/paste operations

import { create } from 'zustand'

export interface ClipboardItem {
  path: string
  isDir: boolean
}

interface ClipboardState {
  copiedPath: string | null
  copiedIsDir: boolean
  copiedItems: ClipboardItem[]

  setCopied: (path: string, isDir: boolean) => void
  setCopiedItems: (items: ClipboardItem[]) => void
  clearCopied: () => void
}

export const useClipboardStore = create<ClipboardState>()((set) => ({
  copiedPath: null,
  copiedIsDir: false,
  copiedItems: [],

  setCopied: (path, isDir) =>
    set({ copiedPath: path, copiedIsDir: isDir, copiedItems: [{ path, isDir }] }),
  setCopiedItems: (items) =>
    set({
      copiedPath: items[0]?.path ?? null,
      copiedIsDir: items[0]?.isDir ?? false,
      copiedItems: items
    }),
  clearCopied: () => set({ copiedPath: null, copiedIsDir: false, copiedItems: [] })
}))
