// Clipboard Store - In-memory clipboard for file copy/paste operations

import { create } from 'zustand'

interface ClipboardState {
  copiedPath: string | null
  copiedIsDir: boolean

  setCopied: (path: string, isDir: boolean) => void
  clearCopied: () => void
}

export const useClipboardStore = create<ClipboardState>()((set) => ({
  copiedPath: null,
  copiedIsDir: false,

  setCopied: (path, isDir) => set({ copiedPath: path, copiedIsDir: isDir }),
  clearCopied: () => set({ copiedPath: null, copiedIsDir: false }),
}))
