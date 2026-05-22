import { useEffect, useRef } from 'react'
import { create } from 'zustand'
import { useTabStore } from '../stores/tabStore'
import {
  getTabFileContent,
  getTabSavePath,
  hasSemanticChangeFromDisk,
  isEditableMarkdownTab,
  isTabDirty
} from '../utils/frontmatter'

type SaveStatus = 'idle' | 'saving' | 'saved'

interface AutoSaveState {
  status: SaveStatus
  setStatus: (status: SaveStatus) => void
}

export const useAutoSaveStore = create<AutoSaveState>((set) => ({
  status: 'idle',
  setStatus: (status) => set({ status })
}))

export const AUTOSAVE_DEBOUNCE_DELAY = 1500
export const SAVED_DISPLAY_DURATION = 1500

/** Save a single tab by id if it has unsaved changes. Returns true if saved. */
async function saveTabIfDirty(tabId: string): Promise<boolean> {
  const tab = useTabStore.getState().tabs.find((t) => t.id === tabId)
  if (!tab || !isEditableMarkdownTab(tab) || !isTabDirty(tab)) return false

  // Skip writing to disk when the dirty state is purely a Tiptap normalization artifact
  // (no real user edit relative to the on-disk file). Re-aligning the baseline keeps the
  // store consistent without rewriting the file.
  if (!hasSemanticChangeFromDisk(tab)) {
    useTabStore.getState().markSaved(tab.id)
    return true
  }

  const contentToSave = getTabFileContent(tab)
  const result = await window.api.writeFile(getTabSavePath(tab), contentToSave)
  if (result.success) {
    useTabStore.getState().markSaved(tab.id)
    useTabStore.getState().setDiskFileContent(tab.id, contentToSave)
    return true
  }
  return false
}

/** Save all dirty tabs (fire-and-forget, no status update). */
function saveAllDirtyTabs(): void {
  const { tabs } = useTabStore.getState()
  for (const tab of tabs) {
    if (!isEditableMarkdownTab(tab) || !isTabDirty(tab)) continue
    if (!hasSemanticChangeFromDisk(tab)) {
      useTabStore.getState().markSaved(tab.id)
      continue
    }
    const contentToSave = getTabFileContent(tab)
    window.api.writeFile(getTabSavePath(tab), contentToSave).then((result) => {
      if (result.success) {
        useTabStore.getState().markSaved(tab.id)
        useTabStore.getState().setDiskFileContent(tab.id, contentToSave)
      }
    })
  }
}

export function useAutoSave(): void {
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const prevActiveTabIdRef = useRef<string | null>(null)

  // 1. Debounced content change auto-save
  useEffect(() => {
    const unsubscribe = useTabStore.subscribe(
      (state) => {
        const activeTab = state.tabs.find((t) => t.id === state.activeTabId)
        if (!activeTab || !isEditableMarkdownTab(activeTab)) return null
        return getTabFileContent(activeTab)
      },
      () => {
        // Content changed — reset debounce timer
        if (debounceRef.current) clearTimeout(debounceRef.current)

        debounceRef.current = setTimeout(async () => {
          const { activeTabId } = useTabStore.getState()
          if (!activeTabId) return

          // Re-check dirty state (Cmd+S may have already saved)
          const tab = useTabStore.getState().tabs.find((t) => t.id === activeTabId)
          if (!tab || !isTabDirty(tab)) return

          const { setStatus } = useAutoSaveStore.getState()
          setStatus('saving')

          const saved = await saveTabIfDirty(activeTabId)
          if (saved) {
            setStatus('saved')
            if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
            savedTimerRef.current = setTimeout(() => {
              setStatus('idle')
            }, SAVED_DISPLAY_DURATION)
          } else {
            setStatus('idle')
          }
        }, AUTOSAVE_DEBOUNCE_DELAY)
      }
    )

    return () => {
      unsubscribe()
      if (debounceRef.current) clearTimeout(debounceRef.current)
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
    }
  }, [])

  // 2. Tab switch — save previous tab silently
  useEffect(() => {
    // Initialize ref before subscribing
    prevActiveTabIdRef.current = useTabStore.getState().activeTabId

    const unsubscribe = useTabStore.subscribe(
      (state) => state.activeTabId,
      (activeTabId) => {
        const prevId = prevActiveTabIdRef.current
        prevActiveTabIdRef.current = activeTabId

        if (prevId && prevId !== activeTabId) {
          // Cancel pending timers for the old tab
          if (debounceRef.current) clearTimeout(debounceRef.current)
          if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
          useAutoSaveStore.getState().setStatus('idle')
          saveTabIfDirty(prevId)
        }
      }
    )

    return unsubscribe
  }, [])

  // 3. Window blur — save active tab
  useEffect(() => {
    const handleBlur = (): void => {
      const { activeTabId } = useTabStore.getState()
      if (activeTabId) {
        saveTabIfDirty(activeTabId)
      }
    }

    window.addEventListener('blur', handleBlur)
    return () => window.removeEventListener('blur', handleBlur)
  }, [])

  // 4. Before unload — save all dirty tabs (fire-and-forget; not guaranteed to complete)
  useEffect(() => {
    const handleBeforeUnload = (): void => {
      saveAllDirtyTabs()
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [])
}
