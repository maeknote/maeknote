import { useCallback } from 'react'
import { useTabStore } from '../../editor/stores/tabStore'
import { useEditorRuntimeStore } from '../../editor/stores/editorRuntimeStore'

export function useCodeInsert() {
  const insertToEditor = useCallback((code: string, _language?: string) => {
    const activeTabId = useTabStore.getState().activeTabId
    const editorRuntime = useEditorRuntimeStore.getState()

    if (activeTabId && editorRuntime.tabId === activeTabId && editorRuntime.insertText?.(code)) {
      return
    }

    navigator.clipboard.writeText(code)
  }, [])

  return { insertToEditor }
}
