import { useEffect } from 'react'
import { useWorkspaceStore } from '../../explorer'
import { useTabStore } from '../stores/tabStore'
import { resolveTabOpenPayload } from '../utils/openFileTab'
import { createEmptyFrontmatterState } from '../utils/frontmatter'
import type { TabOpenPayload } from '../types'

/**
 * Build a `TabOpenPayload` for a database folder. Database tabs have no markdown
 * body or frontmatter — the table view hook pulls the schema and rows on its own.
 */
function createDatabaseTabOpenPayload(): TabOpenPayload {
  return {
    bodyContent: '',
    frontmatter: createEmptyFrontmatterState(),
    viewKind: 'database',
    previewFormat: null
  }
}

/**
 * Bridges file selection in the Explorer to the tab system in the Editor.
 * Subscribes to workspace store's fileOpenIntent and opens/pins tabs accordingly.
 * Also handles workspace changes by closing all tabs.
 */
export function useTabBridge(): void {
  // Subscribe to fileOpenIntent changes
  useEffect(() => {
    const unsub = useWorkspaceStore.subscribe(
      (s) => s.fileOpenIntent,
      async (intent) => {
        if (!intent) return

        // Clear intent immediately to prevent re-processing.
        // This allows subsequent intents (e.g. dblclick after click) to fire.
        useWorkspaceStore.getState().setFileOpenIntent(null)

        const { fileId, fileName, parentName, mode, kind = 'file' } = intent

        // Pin mode: try to pin existing tab synchronously first
        if (mode === 'pin') {
          const existing = useTabStore.getState().tabs.find((t) => t.id === fileId)
          if (existing) {
            useTabStore.getState().pinTab(fileId)
            useTabStore.getState().setActiveTab(fileId)
            return
          }
          // Tab not found yet (still loading from single-click) → open as pinned
        }

        const isEphemeral = mode === 'preview'

        if (kind === 'database') {
          const databasePayload = createDatabaseTabOpenPayload()
          useTabStore.getState().openTab(fileId, fileName, parentName, databasePayload, isEphemeral)
          return
        }

        const tabPayload = await resolveTabOpenPayload(fileId)
        if (!tabPayload) {
          console.error('[useTabBridge] Failed to resolve tab payload for:', fileId)
          return
        }

        useTabStore.getState().openTab(fileId, fileName, parentName, tabPayload, isEphemeral)
      }
    )
    return unsub
  }, [])

  // Subscribe to workspace rootPath changes → close all tabs
  useEffect(() => {
    let prevRootPath = useWorkspaceStore.getState().rootPath
    let shouldPersistTabs = true

    void window.api.getWindowLaunchContext().then((result) => {
      if (result.success && result.context) {
        shouldPersistTabs = result.context.persistTabSession
      }
    })

    const unsub = useWorkspaceStore.subscribe(
      (s) => s.rootPath,
      (rootPath) => {
        // Only close tabs when workspace actually changes (not initial load)
        if (prevRootPath !== null && rootPath !== prevRootPath) {
          // Save current workspace tabs before clearing
          if (shouldPersistTabs) {
            const snapshot = useTabStore.getState().getSessionSnapshot()
            void window.api.saveTabSession(prevRootPath, { version: 2, ...snapshot }).then((r) => {
              if (!r.success) console.error('[useTabBridge] Failed to save tab session:', r.error)
            })
          }
          useTabStore.getState().closeAllTabs()
        }
        prevRootPath = rootPath
      }
    )
    return unsub
  }, [])
}
