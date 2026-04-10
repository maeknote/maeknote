// useDatabaseOperations - High-level database CRUD operations wired to the workspace store.
//
// Provides:
//   - createDatabase: creates a new database folder using a default name (auto-incremented
//     when the target already exists), registers it in SQLite, and refreshes the registry.
//     We don't use `window.prompt` because Electron disables it by default.
//   - renameDatabase: shared entry point for renaming a database from either the file tree
//     inline rename or the dashboard title. Renames the folder on disk, updates SQLite,
//     refreshes the registry, and rebases any open tabs that pointed at the old path.
//   - deleteDatabase: removes the SQLite record. The folder itself is preserved because
//     deletion is intentionally non-destructive (the caller can delete the folder separately).

import { useCallback } from 'react'
import { useToast } from '@renderer/shared/components'
import { join } from '@renderer/lib/pathUtils'
import { useTabStore } from '@renderer/features/editor/stores/tabStore'
import type { DatabaseMeta } from '@shared/types'
import { useWorkspaceStore } from '../stores/workspaceStore'

interface DatabaseOperations {
  /** Create a new database inside `parentDir`. Pass `null` to use the workspace root. */
  createDatabase: (parentDir: string | null) => Promise<void>
  /** Rename a database. Returns the updated meta on success, `null` on failure. */
  renameDatabase: (databaseId: string, newName: string) => Promise<DatabaseMeta | null>
  deleteDatabase: (databaseId: string) => Promise<void>
}

const DEFAULT_DB_NAME = 'New Database'
const MAX_AUTO_INCREMENT = 99

async function refreshRegistry(rootPath: string): Promise<void> {
  const result = await window.api.databaseGetAll(rootPath)
  if (result.success) {
    useWorkspaceStore.getState().setDatabases(result.databases)
  }
}

export function useDatabaseOperations(): DatabaseOperations {
  const { showToast } = useToast()

  const createDatabase = useCallback(
    async (parentDir: string | null): Promise<void> => {
      const rootPath = useWorkspaceStore.getState().rootPath
      if (!rootPath) {
        showToast('No workspace open', 'error')
        return
      }

      const parent = parentDir && parentDir.length > 0 ? parentDir : rootPath

      // Auto-increment the folder name until the main handler accepts it.
      // The handler rejects with ALREADY_EXISTS when the folder is already on disk.
      let name = DEFAULT_DB_NAME
      let absoluteFolder = join(parent, name)

      for (let counter = 1; counter <= MAX_AUTO_INCREMENT; counter++) {
        if (counter > 1) {
          name = `${DEFAULT_DB_NAME} ${counter}`
          absoluteFolder = join(parent, name)
        }

        const result = await window.api.databaseCreate(rootPath, absoluteFolder, name)
        if (result.success) {
          await refreshRegistry(rootPath)
          // NOTE: Inline rename-on-create is intentionally skipped because the rename
          // flow for database folders must also update the SQLite folder_path, which
          // is not yet wired up. Users can rename via right-click → Rename Database.
          showToast(`Database "${result.database.name}" created`, 'success')
          return
        }

        if (result.error !== 'ALREADY_EXISTS') {
          console.error('[useDatabaseOperations] create failed:', result.error)
          showToast(result.error, 'error')
          return
        }
        // Otherwise loop with the next counter.
      }

      showToast('Could not find a free name for the new database', 'error')
    },
    [showToast]
  )

  const renameDatabase = useCallback(
    async (databaseId: string, newName: string): Promise<DatabaseMeta | null> => {
      const rootPath = useWorkspaceStore.getState().rootPath
      if (!rootPath) {
        showToast('No workspace open', 'error')
        return null
      }

      const trimmed = newName.trim()
      if (trimmed.length === 0) {
        showToast('Database name cannot be empty', 'error')
        return null
      }

      const result = await window.api.databaseRename(rootPath, databaseId, trimmed)
      if (!result.success) {
        const message =
          result.error === 'ALREADY_EXISTS'
            ? 'A folder with that name already exists'
            : result.error
        showToast(message, 'error')
        return null
      }

      // Refresh the registry first so deriveVisibleFiles already knows about the
      // new folder_path before any tab id rebase triggers a re-render.
      await refreshRegistry(rootPath)

      // Migrate any open tab whose id was the old absolute folder path.
      if (result.oldAbsolutePath !== result.newAbsolutePath) {
        useTabStore.getState().rebasePaths(result.oldAbsolutePath, result.newAbsolutePath)
      }

      return result.database
    },
    [showToast]
  )

  const deleteDatabase = useCallback(
    async (databaseId: string): Promise<void> => {
      const rootPath = useWorkspaceStore.getState().rootPath
      if (!rootPath) return

      const result = await window.api.databaseDelete(rootPath, databaseId)
      if (!result.success) {
        showToast(result.error, 'error')
        return
      }

      await refreshRegistry(rootPath)
      showToast('Database deleted', 'success')
    },
    [showToast]
  )

  return { createDatabase, renameDatabase, deleteDatabase }
}
