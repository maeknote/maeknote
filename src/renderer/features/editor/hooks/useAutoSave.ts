import { useEffect, useRef } from 'react'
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
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const prevActiveTabIdRef = useRef<string | null>(null)

  // 1. Debounced save of the active tab after a content change
  useEffect(() => {
    const unsubscribe = useTabStore.subscribe(
      (state) => {
        const activeTab = state.tabs.find((t) => t.id === state.activeTabId)
        if (!activeTab || !isEditableMarkdownTab(activeTab)) return null
        return getTabFileContent(activeTab)
      },
      () => {
        if (debounceRef.current) clearTimeout(debounceRef.current)
        debounceRef.current = setTimeout(() => {
          const { tabs, activeTabId } = useTabStore.getState()
          const tab = tabs.find((t) => t.id === activeTabId)
          if (!tab || !isTabDirty(tab) || tab.saveState?.status === 'conflict') return
          void saveTabSession(tab.sessionId, { showStatus: true })
        }, AUTOSAVE_DEBOUNCE_DELAY)
      }
    )

    return () => {
      unsubscribe()
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [])

  // 2. Tab switch — save the previous tab right away
  useEffect(() => {
    prevActiveTabIdRef.current = useTabStore.getState().activeTabId

    const unsubscribe = useTabStore.subscribe(
      (state) => state.activeTabId,
      (activeTabId) => {
        const prevId = prevActiveTabIdRef.current
        prevActiveTabIdRef.current = activeTabId
        if (prevId && prevId !== activeTabId) {
          if (debounceRef.current) clearTimeout(debounceRef.current)
          void saveTabById(prevId)
        }
      }
    )

    return unsubscribe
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
