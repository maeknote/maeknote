// useFileWatcher - Hook that manages file watcher subscription for the current workspace

import { useEffect, useRef } from 'react'
import { useWorkspaceStore } from '../stores/workspaceStore'
import { useWatchScopeStore } from '../stores/watchScopeStore'
import { useTabStore } from '@renderer/features/editor/stores/tabStore'

/**
 * Hook that manages file watcher subscription for the current workspace.
 * Automatically starts watching when a workspace is opened and stops when closed.
 */
export function useFileWatcher(): void {
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  const databases = useWorkspaceStore((s) => s.databases)
  const tabs = useTabStore((s) => s.tabs)
  const expandedFolderPaths = useWatchScopeStore((s) => s.expandedFolderPaths)
  const applyFileChanges = useWorkspaceStore((s) => s.applyFileChanges)
  const unsubscribeRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    if (!rootPath) {
      useWatchScopeStore.getState().clear()
      // No workspace, stop watching
      if (unsubscribeRef.current) {
        unsubscribeRef.current()
        unsubscribeRef.current = null
      }
      void window.api.stopWatching({ reason: 'rootPath-empty', expectedRootPath: null })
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

    void startWatching()

    // Cleanup on unmount or workspace change
    return () => {
      if (unsubscribeRef.current) {
        unsubscribeRef.current()
        unsubscribeRef.current = null
      }
      void window.api
        .stopWatching({
          reason: 'useFileWatcher-cleanup',
          expectedRootPath: rootPath
        })
    }
  }, [rootPath, applyFileChanges])

  useEffect(() => {
    if (!rootPath) return
    const openFilePaths = tabs.map((tab) => tab.id).filter((id) => id.startsWith(rootPath))
    const databaseFolderPaths = databases.map((db) => {
      const relative = db.folderPath.split('/').filter(Boolean).join('/')
      return relative ? `${rootPath}/${relative}` : rootPath
    })
    void window.api.updateWatchScope({
      openFilePaths,
      databaseFolderPaths,
      expandedFolderPaths
    })
  }, [rootPath, tabs, databases, expandedFolderPaths])
}
