import { create } from 'zustand'

interface EditorRuntimeState {
  tabId: string | null
  insertText: ((text: string) => boolean) | null
  registerEditor: (tabId: string, insertText: (text: string) => boolean) => void
  clearEditor: (tabId: string) => void
}

export const useEditorRuntimeStore = create<EditorRuntimeState>()((set, get) => ({
  tabId: null,
  insertText: null,

  registerEditor: (tabId, insertText) =>
    set({
      tabId,
      insertText
    }),

  clearEditor: (tabId) => {
    if (get().tabId !== tabId) return
    set({
      tabId: null,
      insertText: null
    })
  }
}))
