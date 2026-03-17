import { useEffect, useRef } from 'react'
import { useWorkspaceStore } from '../../explorer'
import { useTabStore } from '../stores/tabStore'
import { toTabOpenPayload } from '../utils/readFileView'

const DEBOUNCE_MS = 1_000

/**
 * Persists tab session to .maek/tabs.json and restores on workspace load.
 *
 * Save: subscribes to tab store changes with 1s debounce + beforeunload flush.
 * Restore: subscribes to workspace rootPath; when set, loads tabs.json and reopens tabs.
 */
export function useTabPersistence(): void {
  const isRestoringRef = useRef(false)

  // --- Save logic ---
  useEffect(() => {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null

    function saveNow(): void {
      const rootPath = useWorkspaceStore.getState().rootPath
      if (!rootPath || isRestoringRef.current) return

      const snapshot = useTabStore.getState().getSessionSnapshot()
      // Don't overwrite a valid session with empty tabs (workspace switch triggers closeAllTabs
      // which would fire before the new workspace's restore; useTabBridge saves explicitly first)
      if (snapshot.tabs.length === 0) return
      window.api.saveTabSession(rootPath, { version: 1, ...snapshot })
    }

    function debouncedSave(): void {
      if (debounceTimer) clearTimeout(debounceTimer)
      debounceTimer = setTimeout(saveNow, DEBOUNCE_MS)
    }

    // Subscribe to tab changes (tabs array + activeTabId)
    const unsubTabs = useTabStore.subscribe(
      (s) => ({ tabs: s.tabs, activeTabId: s.activeTabId }),
      () => {
        if (!isRestoringRef.current) debouncedSave()
      },
      { equalityFn: (a, b) => a.tabs === b.tabs && a.activeTabId === b.activeTabId }
    )

    // Flush on window close
    const handleBeforeUnload = (): void => {
      if (debounceTimer) clearTimeout(debounceTimer)
      saveNow()
    }
    window.addEventListener('beforeunload', handleBeforeUnload)

    return () => {
      unsubTabs()
      window.removeEventListener('beforeunload', handleBeforeUnload)
      if (debounceTimer) clearTimeout(debounceTimer)
    }
  }, [])

  // --- Restore logic ---
  useEffect(() => {
    const unsub = useWorkspaceStore.subscribe(
      (s) => s.rootPath,
      async (rootPath) => {
        if (!rootPath) return

        const result = await window.api.loadTabSession(rootPath)
        if (!result.success) return

        const { session } = result
        if (!session.tabs.length) return

        isRestoringRef.current = true

        try {
          // Read all files in parallel for faster restore
          const results = await Promise.allSettled(
            session.tabs.map((tab) =>
              window.api.readFile(tab.id).then((r) => ({ tab, r }))
            )
          )

          // Open tabs in original order
          for (const settled of results) {
            if (settled.status === 'rejected') continue
            const { tab, r } = settled.value
            if (!r.success) continue // file deleted → skip

            const tabPayload = toTabOpenPayload(r)

            useTabStore
              .getState()
              .openTab(
                tab.id,
                tab.name,
                tab.parentName,
                tabPayload.content,
                tab.isPreview,
                tabPayload.viewKind
              )
          }

          // Restore active tab
          if (session.activeTabId) {
            const exists = useTabStore.getState().tabs.some((t) => t.id === session.activeTabId)
            if (exists) {
              useTabStore.getState().setActiveTab(session.activeTabId)
            }
          }
        } finally {
          isRestoringRef.current = false
        }
      }
    )
    return unsub
  }, [])
}
