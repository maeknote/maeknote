import { useEffect, useRef } from 'react'
import { useWorkspaceStore } from '../../explorer'
import { useTabStore } from '../stores/tabStore'
import { useHeadingCollapseStore } from '../stores/headingCollapseStore'
import { resolveTabOpenPayload } from '../utils/openFileTab'

const DEBOUNCE_MS = 1_000

/**
 * Persists tab session to .maek/tabs.json and restores on workspace load.
 *
 * Save: subscribes to tab store changes with 1s debounce + beforeunload flush.
 * Restore: subscribes to workspace rootPath; when set, loads tabs.json and reopens tabs.
 */
export function useTabPersistence(): void {
  const isRestoringRef = useRef(false)
  const shouldPersistRef = useRef(true)

  // --- Save logic ---
  useEffect(() => {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null

    function saveNow(): void {
      if (!shouldPersistRef.current) return
      const rootPath = useWorkspaceStore.getState().rootPath
      if (!rootPath || isRestoringRef.current) return

      const snapshot = useTabStore.getState().getSessionSnapshot()
      // Don't overwrite a valid session with empty tabs (workspace switch triggers closeAllTabs
      // which would fire before the new workspace's restore; useTabBridge saves explicitly first)
      if (snapshot.tabs.length === 0) return
      window.api.saveTabSession(rootPath, { version: 2, ...snapshot })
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
    let cancelled = false

    async function restoreSession(rootPath: string): Promise<void> {
      if (!shouldPersistRef.current || !rootPath || cancelled) return

      const result = await window.api.loadTabSession(rootPath)
      if (!result.success || cancelled) return

      const { session } = result
      if (!session.tabs.length) return

      isRestoringRef.current = true

      try {
        const results = await Promise.allSettled(
          session.tabs.map(async (tab) => ({
            tab,
            payload: await resolveTabOpenPayload(tab.id)
          }))
        )

        for (const settled of results) {
          if (settled.status === 'rejected') continue
          const { tab, payload } = settled.value
          if (!payload) continue

          const persistedEphemeral =
            'isEphemeral' in tab
              ? tab.isEphemeral
              : ((tab as { isPreview?: boolean }).isPreview ?? false)

          useTabStore
            .getState()
            .openTab(tab.id, tab.name, tab.parentName, payload, persistedEphemeral)

          if (tab.collapsedHeadings && tab.collapsedHeadings.length > 0) {
            useHeadingCollapseStore.getState().setCollapsed(tab.id, tab.collapsedHeadings)
          }
        }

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

    async function initializeRestoreFlow(): Promise<() => void> {
      const launchContextResult = await window.api.getWindowLaunchContext()
      if (launchContextResult.success && launchContextResult.context) {
        shouldPersistRef.current = launchContextResult.context.persistTabSession
      }

      const currentRootPath = useWorkspaceStore.getState().rootPath
      if (currentRootPath) {
        await restoreSession(currentRootPath)
      }

      return useWorkspaceStore.subscribe(
        (s) => s.rootPath,
        (rootPath) => {
          void restoreSession(rootPath ?? '')
        }
      )
    }

    let unsubscribe: (() => void) | null = null

    void initializeRestoreFlow().then((unsub) => {
      if (cancelled) {
        unsub()
        return
      }
      unsubscribe = unsub
    })

    return () => {
      cancelled = true
      if (unsubscribe) unsubscribe()
    }
  }, [])
}
