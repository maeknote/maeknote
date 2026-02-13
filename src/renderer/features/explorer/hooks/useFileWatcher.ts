// useFileWatcher - Hook that manages file watcher subscription for the current workspace

import { useEffect, useRef } from 'react'
import { useWorkspaceStore } from '../stores/workspaceStore'

/**
 * Hook that manages file watcher subscription for the current workspace.
 * Automatically starts watching when a workspace is opened and stops when closed.
 */
export function useFileWatcher(): void {
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  const applyFileChanges = useWorkspaceStore((s) => s.applyFileChanges)
  const unsubscribeRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    if (!rootPath) {
      // No workspace, stop watching
      if (unsubscribeRef.current) {
        unsubscribeRef.current()
        unsubscribeRef.current = null
      }
      window.api.stopWatching()
      return
    }

    // Start watching new workspace
    const startWatching = async (): Promise<void> => {
      // Stop previous watcher
      if (unsubscribeRef.current) {
        unsubscribeRef.current()
      }

      // Subscribe to changes
      unsubscribeRef.current = window.api.onFileChanges((changes) => {
        applyFileChanges(changes)
      })

      // Start watcher in main process
      await window.api.startWatching(rootPath)
    }

    startWatching()

    // Cleanup on unmount or workspace change
    return () => {
      if (unsubscribeRef.current) {
        unsubscribeRef.current()
        unsubscribeRef.current = null
      }
      window.api.stopWatching()
    }
  }, [rootPath, applyFileChanges])
}
