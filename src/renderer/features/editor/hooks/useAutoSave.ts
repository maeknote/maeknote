import { useEffect } from 'react'
import { useTabStore } from '../stores/tabStore'
import { getTabFileContent, isEditableMarkdownTab, isTabDirty } from '../utils/frontmatter'
import { saveAllTabs, saveTabById, saveTabSession } from '../services/tabSaveService'

export { useAutoSaveStore, SAVED_DISPLAY_DURATION } from '../services/tabSaveService'

export const AUTOSAVE_DEBOUNCE_DELAY = 1500

/**
 * Autosave triggers. Every path goes through the shared save pipeline, so
 * conflicts pause autosave and saves of one tab never overlap.
 */
export function useAutoSave(): void {
  // Each document session owns its debounce, including inactive split documents.
  useEffect(() => {
    const timers = new Map<string, ReturnType<typeof setTimeout>>()
    const unsubscribe = useTabStore.subscribe((state, previous) => {
      for (const tab of state.tabs) {
        if (!isEditableMarkdownTab(tab) || !isTabDirty(tab) || tab.saveState?.status === 'conflict')
          continue
        const old = previous.tabs.find((item) => item.sessionId === tab.sessionId)
        if (old && getTabFileContent(old) === getTabFileContent(tab)) continue
        const timer = timers.get(tab.sessionId)
        if (timer) clearTimeout(timer)
        timers.set(
          tab.sessionId,
          setTimeout(() => {
            timers.delete(tab.sessionId)
            void saveTabSession(tab.sessionId, { showStatus: true })
          }, AUTOSAVE_DEBOUNCE_DELAY)
        )
      }
    })
    return () => {
      unsubscribe()
      for (const timer of timers.values()) clearTimeout(timer)
    }
  }, [])

  // 3. Window blur — save the active tab
  useEffect(() => {
    const handleBlur = (): void => {
      const { activeTabId } = useTabStore.getState()
      if (activeTabId) void saveTabById(activeTabId)
    }

    window.addEventListener('blur', handleBlur)
    return () => window.removeEventListener('blur', handleBlur)
  }, [])

  // 4. Before unload — best effort; the renderer may be gone before it completes
  useEffect(() => {
    const handleBeforeUnload = (): void => {
      void saveAllTabs()
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [])
}
