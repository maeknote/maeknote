import { useEffect } from 'react'
import { useWorkspaceStore } from '../../explorer'
import { useTabStore } from '../stores/tabStore'
import { resolveTabOpenPayload } from '../utils/openFileTab'
import {
  createDatabaseTabOpenPayload,
  createMeetingTabOpenPayload,
  createWorkspaceSettingsTabOpenPayload
} from '../utils/readFileView'

/**
 * Bridges file selection in the Explorer to the tab system in the Editor.
 * Subscribes to workspace store's fileOpenIntent and opens/pins tabs accordingly.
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

        if (kind === 'meeting') {
          const meetingPayload = await createMeetingTabOpenPayload(fileId)
          if (!meetingPayload) {
            console.error('[useTabBridge] Failed to resolve meeting payload for:', fileId)
            return
          }
          useTabStore.getState().openTab(fileId, fileName, parentName, meetingPayload, isEphemeral)
          return
        }

        if (kind === 'workspace-settings') {
          const settingsPayload = createWorkspaceSettingsTabOpenPayload()
          useTabStore.getState().openTab(fileId, fileName, parentName, settingsPayload, isEphemeral)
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
}
