// useDatabaseRegistry - Hook that loads the list of registered databases for the current workspace.
//
// Queries the main process on workspace change and seeds `useWorkspaceStore.databases`.
// The store uses this list to mark database folders in the file tree and filter their children.

import { useEffect } from 'react'
import { useWorkspaceStore } from '../stores/workspaceStore'

/**
 * Loads the database registry for the current workspace.
 * Must be mounted once at the Explorer level alongside `useFileWatcher`.
 */
export function useDatabaseRegistry(): void {
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  // The registry repair walks every folder for manifests. During a tabs-first
  // open that walk would compete with the tree scan on the main thread; after
  // the scan it mostly reuses the scan's cached directory listings.
  const treeLoading = useWorkspaceStore((s) => s.treeStatus === 'loading')
  const setDatabases = useWorkspaceStore((s) => s.setDatabases)

  useEffect(() => {
    if (!rootPath) {
      setDatabases([])
      return
    }
    if (treeLoading) return

    let cancelled = false
    const load = async (): Promise<void> => {
      try {
        const result = await window.api.databaseGetAll(rootPath)
        if (cancelled) return
        if (result.success) {
          setDatabases(result.databases)
        } else {
          console.warn('[useDatabaseRegistry] Failed to load databases:', result.error)
          setDatabases([])
        }
      } catch (err) {
        console.error('[useDatabaseRegistry] Error loading databases:', err)
        if (!cancelled) setDatabases([])
      }
    }

    void load()

    // Re-fetch when the main process tells us the registry changed — e.g.
    // after a folder move that rewrote `databases.folder_path`. Without this
    // the in-memory list still points at the pre-move paths and the folder
    // shows up as an un-registered directory in the tree.
    const unsubscribe = window.api.onDatabaseRegistryChanged((payload) => {
      if (payload.workspacePath !== rootPath) return
      void load()
    })

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [rootPath, treeLoading, setDatabases])
}
