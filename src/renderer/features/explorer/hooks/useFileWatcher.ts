import type { FileChangeList } from '@shared/types'
import { isWorkspaceDatabase } from '@shared/workspaceDatabase'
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
  // Main picks the watch mode from the finished scan's counts, so a workspace
  // whose tree is still loading is not watched yet.
  const treeLoading = useWorkspaceStore((s) => s.treeStatus === 'loading')
  const expandedFolderPaths = useWatchScopeStore((s) => s.expandedFolderPaths)
  // Watch scope depends on *which* files are open, not on their contents. Tab
  // objects carry the editor body, so `tabs` gets a new identity on every
  // keystroke; subscribing to it directly rebuilt the whole watcher per
  // character typed. Selecting a joined id string instead keeps the
  // subscription value-stable, because Zustand compares with Object.is and
  // equal strings are Object.is-equal.
  const openFilePathsKey = useTabStore((s) => s.tabs.map((tab) => tab.id).join('\n'))
  // "All notes" covers the whole workspace; it never widens the watch scope and
  // refreshes from disk when it opens.
  const databaseFolderPathsKey = useWorkspaceStore((s) =>
    s.databases
      .filter((db) => !isWorkspaceDatabase(db))
      .map((db) => db.folderPath)
      .join('\n')
  )
  const applyFileChanges = useWorkspaceStore((s) => s.applyFileChangeBatches)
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
    if (treeLoading) return

    let frame: number | null = null
    let pending: FileChangeList[] = []
    // Start watching new workspace
    const startWatching = async (): Promise<void> => {
      // Stop previous watcher
      if (unsubscribeRef.current) {
        unsubscribeRef.current()
      }

      // Subscribe to changes
      unsubscribeRef.current = window.api.onFileChanges((changes) => {
        pending.push(changes)
        if (frame !== null) return
        frame = requestAnimationFrame(() => {
          frame = null
          const batches = pending
          pending = []
          applyFileChanges(batches)
        })
      })

      // Start watcher in main process
      await window.api.startWatching(rootPath)
    }

    void startWatching()

    // Cleanup on unmount or workspace change
    return () => {
      if (frame !== null) cancelAnimationFrame(frame)
      pending = []
      if (unsubscribeRef.current) {
        unsubscribeRef.current()
        unsubscribeRef.current = null
      }
      void window.api.stopWatching({
        reason: 'useFileWatcher-cleanup',
        expectedRootPath: rootPath
      })
    }
  }, [rootPath, treeLoading, applyFileChanges])

  useEffect(() => {
    if (!rootPath || treeLoading) return
    const openFilePaths = openFilePathsKey
      ? openFilePathsKey.split('\n').filter((id) => id.startsWith(`${rootPath}/`))
      : []
    const databaseFolderPaths = databaseFolderPathsKey
      ? databaseFolderPathsKey.split('\n').map((folderPath) => {
          const relative = folderPath.split('/').filter(Boolean).join('/')
          return `${rootPath}/${relative}`
        })
      : []
    void window.api.updateWatchScope({
      openFilePaths,
      databaseFolderPaths,
      expandedFolderPaths
    })
  }, [rootPath, treeLoading, openFilePathsKey, databaseFolderPathsKey, expandedFolderPaths])
}
