// useDatabaseOperations - High-level database CRUD operations wired to the workspace store.
//
// Provides:
//   - createDatabase: creates a new database folder using a default name (auto-incremented
//     when the target already exists), registers it in SQLite, and refreshes the registry.
//     We don't use `window.prompt` because Electron disables it by default.
//   - renameDatabase: shared entry point for renaming a database from either the file tree
//     inline rename or the dashboard title. Renames the folder on disk, updates SQLite,
//     refreshes the registry, and rebases any open tabs that pointed at the old path.
//   - deleteDatabase: removes the SQLite record, moves the folder to trash, and clears
//     any browse-as-folder state for the deleted database.

import { useCallback } from 'react'
import { useToast } from '@renderer/shared/components'
import { join } from '@renderer/lib/pathUtils'
import { useTabStore } from '@renderer/features/editor/stores/tabStore'
import type { DatabaseColumnSchema, DatabaseMeta, DatabaseViewType } from '@shared/types'
import { useBrowseAsFolderStore } from '../stores/browseAsFolderStore'
import { useWorkspaceStore } from '../stores/workspaceStore'

interface DatabaseOperations {
  /** Create a new database inside `parentDir`. Pass `null` to use the workspace root. */
  createDatabase: (parentDir: string | null, viewType?: DatabaseViewType) => Promise<void>
  /** Rename a database. Returns the updated meta on success, `null` on failure. */
  renameDatabase: (databaseId: string, newName: string) => Promise<DatabaseMeta | null>
  deleteDatabase: (databaseId: string) => Promise<void>
}

const DEFAULT_DB_NAME = 'New Database'
const MAX_AUTO_INCREMENT = 99

/** Default schema for newly created databases — one plain text column. */
const DEFAULT_SCHEMA: DatabaseColumnSchema[] = [
  { id: crypto.randomUUID(), name: 'Content', type: 'text', order: 0 }
]

/** Default schema for kanban databases — Status grouping column + Priority + Content. */
const KANBAN_DEFAULT_SCHEMA: DatabaseColumnSchema[] = [
  {
    id: crypto.randomUUID(),
    name: 'Status',
    type: 'select',
    order: 0,
    options: ['To Do', 'In Progress', 'Done']
  },
  {
    id: crypto.randomUUID(),
    name: 'Priority',
    type: 'select',
    order: 1,
    options: ['Low', 'Medium', 'High']
  },
  {
    id: crypto.randomUUID(),
    name: 'Content',
    type: 'text',
    order: 2
  }
]

function getDefaultSchemaForViewType(viewType: DatabaseViewType): DatabaseColumnSchema[] {
  switch (viewType) {
    case 'kanban':
      return KANBAN_DEFAULT_SCHEMA.map((col) => ({ ...col, id: crypto.randomUUID() }))
    default:
      return DEFAULT_SCHEMA.map((col) => ({ ...col, id: crypto.randomUUID() }))
  }
}

async function refreshRegistry(rootPath: string): Promise<void> {
  const result = await window.api.databaseGetAll(rootPath)
  if (result.success) {
    useWorkspaceStore.getState().setDatabases(result.databases)
  }
}

export function useDatabaseOperations(): DatabaseOperations {
  const { showToast } = useToast()

  const createDatabase = useCallback(
    async (parentDir: string | null, viewType: DatabaseViewType = 'table'): Promise<void> => {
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

        const schema = getDefaultSchemaForViewType(viewType)
        const result = await window.api.databaseCreate(rootPath, absoluteFolder, name, schema, viewType)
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

      // Look up the database meta before deleting so we can clean up
      // the folder on disk and any browse-as-folder state afterwards.
      const databases = useWorkspaceStore.getState().databases
      const dbMeta = databases.find((d) => d.id === databaseId)

      const result = await window.api.databaseDelete(rootPath, databaseId)
      if (!result.success) {
        showToast(result.error, 'error')
        return
      }

      // Clean up the folder on disk (move to trash) so that re-creating a
      // database with the same default name doesn't collide.
      if (dbMeta) {
        const relative = dbMeta.folderPath.split('/').filter(Boolean).join('/')
        const absolutePath = relative ? `${rootPath}/${relative}` : rootPath
        await window.api.deleteFile(absolutePath)

        // Remove from browse-as-folder set to prevent stale rendering.
        const browseStore = useBrowseAsFolderStore.getState()
        if (browseStore.isBrowsing(absolutePath)) {
          browseStore.toggle(absolutePath)
        }
      }

      await refreshRegistry(rootPath)
      showToast('Database deleted', 'success')
    },
    [showToast]
  )

  return { createDatabase, renameDatabase, deleteDatabase }
}
