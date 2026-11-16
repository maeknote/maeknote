import { workspaceDocumentPath } from '../security/paths'
import { runDatabaseOperation } from './databaseQueue'
import { updateLinksAfterMove } from '../backlinks/backlinkService'
import type { IpcRegistrar } from '../security/ipc'
import { revalidateRequest } from '../security/ipc'
import crypto from 'crypto'
import { existsSync } from 'fs'
import { mkdir, rename as fsRename, rm } from 'fs/promises'
import path from 'path'
import { IPC_CHANNELS } from '../../shared/constants'
import { isWorkspaceDatabase } from '../../shared/workspaceDatabase'
import type {
  DatabaseAddRowRequest,
  DatabaseAddRowResult,
  DatabaseApplyKanbanDropRequest,
  DatabaseApplyKanbanDropResult,
  DatabaseCreateViewRequest,
  DatabaseCreateViewResult,
  DatabaseColumnSchema,
  DatabaseCreateRequest,
  DatabaseCreateResult,
  DatabaseDeleteViewRequest,
  DatabaseDeleteViewResult,
  DatabaseDeleteRequest,
  DatabaseDeleteResult,
  DatabaseDeleteRowRequest,
  DatabaseEnsureWorkspaceRequest,
  DatabaseDeleteRowResult,
  DatabaseGetAllRequest,
  DatabaseGetAllResult,
  DatabaseGetRowsRequest,
  DatabaseGetRowsResult,
  DatabaseInsertRowRequest,
  DatabaseInsertRowResult,
  DatabaseRenameRequest,
  DatabaseRenameResult,
  DatabaseRenameRowRequest,
  DatabaseRenameRowResult,
  DatabaseReorderRowsRequest,
  DatabaseReorderRowsResult,
  DatabaseSetActiveViewRequest,
  DatabaseSetActiveViewResult,
  DatabaseSyncRequest,
  DatabaseSyncResult,
  DatabaseUpdateCellRequest,
  DatabaseUpdateCellResult,
  DatabaseUpdateSchemaRequest,
  DatabaseUpdateSchemaResult,
  DatabaseUpdateViewRequest,
  DatabaseUpdateViewResult,
  DatabaseUpdateViewTypeRequest,
  DatabaseUpdateViewTypeResult,
  DatabaseViewType
} from '../../shared/types'
import {
  createDatabaseRecord,
  createDatabaseView,
  deleteDatabaseRecord,
  deleteDatabaseView,
  getAllDatabases,
  getDatabaseByFolderPath,
  getDatabaseById,
  getDatabaseDb,
  getRowById,
  getRowsByDatabase,
  hydrateDatabaseRecordFromManifest,
  renameDatabase,
  reorderRows,
  setActiveDatabaseView,
  updateDatabaseSchema,
  updateDatabaseView,
  updateDatabaseViewType
} from './databaseDb'
import {
  createRowFile,
  createRowFileAtPosition,
  deleteRowFile,
  removeRowCell,
  renameRowFile,
  syncDatabaseFromDisk,
  updateRowCell
} from './databaseSync'
import {
  databaseMetaToManifest,
  findDatabaseManifestFolders,
  readDatabaseManifest,
  writeDatabaseManifest,
  writeDatabaseManifestForMeta
} from './databaseManifest'
import { ensureWorkspaceDatabase } from './workspaceDatabase'
import { logDiagnostic } from '../diagnostics/diagnosticsLog'

/**
 * Normalize a folder path to a POSIX-style, workspace-relative string.
 * Accepts either absolute paths or already-relative paths.
 */
function normalizeFolderPath(workspacePath: string, folderPath: string): string {
  const abs = path.isAbsolute(folderPath) ? folderPath : path.join(workspacePath, folderPath)
  const rel = path.relative(workspacePath, abs)
  return rel.split(path.sep).join('/')
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback
}

async function repairDatabaseRegistryFromManifests(
  workspacePath: string,
  db: Awaited<ReturnType<typeof getDatabaseDb>>
): Promise<void> {
  const sqliteDatabases = getAllDatabases(db)

  for (const database of sqliteDatabases) {
    const absoluteFolder = path.join(workspacePath, database.folderPath)
    try {
      workspaceDocumentPath(workspacePath, absoluteFolder)
    } catch {
      continue
    }
    if (!existsSync(absoluteFolder)) continue
    const manifest = await readDatabaseManifest(absoluteFolder)
    if (!manifest) {
      await writeDatabaseManifestForMeta(workspacePath, database)
    }
  }

  const walkStarted = Date.now()
  const manifestFolders = await findDatabaseManifestFolders(workspacePath)
  logDiagnostic({
    category: 'database-manifest-walk',
    ms: Date.now() - walkStarted,
    folders: manifestFolders.length
  })
  const seenManifestIds = new Set<string>()
  for (const folder of manifestFolders) {
    // '' is the workspace database ("All notes"), registered from a root manifest.
    const relativeFolder = normalizeFolderPath(workspacePath, folder)
    if (relativeFolder.startsWith('..')) continue

    const manifest = await readDatabaseManifest(folder)
    if (!manifest) continue

    let nextManifest = manifest
    const existingById = getDatabaseById(db, manifest.id)
    const idIsAlreadyUsed =
      seenManifestIds.has(manifest.id) ||
      (existingById !== null && existingById.folderPath !== relativeFolder)
    if (idIsAlreadyUsed) {
      nextManifest = {
        ...manifest,
        id: crypto.randomUUID(),
        updatedAt: Date.now()
      }
      await writeDatabaseManifest(folder, nextManifest)
    }

    const hydrated = hydrateDatabaseRecordFromManifest(db, relativeFolder, nextManifest)
    if (hydrated.id !== nextManifest.id) {
      await writeDatabaseManifestForMeta(workspacePath, hydrated)
    }
    seenManifestIds.add(hydrated.id)
  }
}

/**
 * Build frontmatter overrides for the starter row so the new database
 * visibly demonstrates the chosen view immediately:
 *   - kanban   → first select column gets its first option (e.g. "To Do")
 *   - calendar → first date column gets today's date
 *   - timeline → first date-range column gets [today-1, today+1]
 *
 * Columns without a match fall through to the normal column defaults.
 */
function buildStarterRowValues(
  viewType: DatabaseViewType | undefined,
  schema: DatabaseColumnSchema[]
): Record<string, unknown> {
  if (!viewType || viewType === 'table' || viewType === 'chart') return {}

  const values: Record<string, unknown> = {}
  const toIso = (d: Date): string => {
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  }
  const today = new Date()

  if (viewType === 'kanban') {
    const col = schema.find((c) => c.type === 'select' && (c.options?.length ?? 0) > 0)
    if (col && col.options && col.options[0]) values[col.name] = col.options[0]
    return values
  }

  if (viewType === 'calendar') {
    const col = schema.find((c) => c.type === 'date') ?? schema.find((c) => c.type === 'date-range')
    if (col && col.type === 'date') values[col.name] = toIso(today)
    else if (col && col.type === 'date-range') {
      const yesterday = new Date(today)
      yesterday.setDate(today.getDate() - 1)
      const tomorrow = new Date(today)
      tomorrow.setDate(today.getDate() + 1)
      values[col.name] = { start: toIso(yesterday), end: toIso(tomorrow) }
    }
    return values
  }

  if (viewType === 'timeline') {
    const col = schema.find((c) => c.type === 'date-range') ?? schema.find((c) => c.type === 'date')
    if (col && col.type === 'date-range') {
      const yesterday = new Date(today)
      yesterday.setDate(today.getDate() - 1)
      const tomorrow = new Date(today)
      tomorrow.setDate(today.getDate() + 1)
      values[col.name] = { start: toIso(yesterday), end: toIso(tomorrow) }
    } else if (col && col.type === 'date') {
      values[col.name] = toIso(today)
    }
    return values
  }

  return values
}

export function registerDatabaseHandlers(rawIpcMain: IpcRegistrar): void {
  const ipcMain = {
    handle(channel: string, handler: Parameters<IpcRegistrar['handle']>[1]): void {
      rawIpcMain.handle(channel, (event, req) =>
        runDatabaseOperation(req.workspacePath, async () => {
          await revalidateRequest(event)
          const db =
            req.databaseId && existsSync(req.workspacePath)
              ? await getDatabaseDb(req.workspacePath)
              : null
          if (db && req.databaseId) {
            const record = getDatabaseById(db, req.databaseId)
            if (record)
              workspaceDocumentPath(
                req.workspacePath,
                path.join(req.workspacePath, record.folderPath)
              )
          }
          if (db && req.expectedUpdatedAt !== undefined && req.databaseId) {
            const observed = getDatabaseById(db, req.databaseId)
            const manifest = observed
              ? await readDatabaseManifest(path.join(req.workspacePath, observed.folderPath))
              : null
            if (
              manifest &&
              (manifest.updatedAt !== req.expectedUpdatedAt ||
                JSON.stringify(manifest.schema) !== JSON.stringify(observed?.schema))
            ) {
              return {
                success: false,
                error: 'Database metadata changed on disk. Refresh before saving.'
              }
            }
          }
          const previous =
            req.databaseId && db
              ? (db.prepare('SELECT * FROM databases WHERE id = ?').get(req.databaseId) as
                  | Record<string, unknown>
                  | undefined)
              : undefined
          const result = await handler(event, req)
          if (db && result && result.success === false && previous) {
            // Files remain authoritative. Restore metadata after manifest failures,
            // then reconcile rows after a possible file/index partial commit.
            try {
              const columns = Object.keys(previous).filter((column) => column !== 'id')
              db.prepare(
                `UPDATE databases SET ${columns.map((column) => `${column} = ?`).join(', ')} WHERE id = ?`
              ).run(...columns.map((column) => previous[column]), previous.id)
              const restored = getDatabaseById(db, req.databaseId)
              if (restored) {
                try {
                  await writeDatabaseManifest(
                    req.workspacePath + '/' + restored.folderPath,
                    databaseMetaToManifest(restored)
                  )
                } catch (error) {
                  console.error('[database] Manifest recovery deferred:', error)
                }
                await syncDatabaseFromDisk(db, req.workspacePath, restored)
              }
              console.info('[database] Reconciled failed operation:', channel)
            } catch (error) {
              console.error('[database] Recovery required on next refresh:', error)
            }
          }
          return result
        })
      )
    }
  }

  // Create a new database (folder + SQLite row).
  // Rejects when the target folder already exists on disk so the renderer can
  // auto-increment the name and retry (matching the pattern used for files/folders).
  ipcMain.handle(
    IPC_CHANNELS.DB_CREATE,
    async (_, req: DatabaseCreateRequest): Promise<DatabaseCreateResult> => {
      try {
        if (!existsSync(req.workspacePath)) {
          return { success: false, error: 'Workspace path does not exist' }
        }
        const relativeFolder = normalizeFolderPath(req.workspacePath, req.folderPath)
        if (relativeFolder === '' || relativeFolder.startsWith('..')) {
          return { success: false, error: 'Invalid folder path' }
        }
        const absoluteFolder = path.join(req.workspacePath, relativeFolder)

        if (existsSync(absoluteFolder)) {
          return { success: false, error: 'ALREADY_EXISTS' }
        }

        const db = await getDatabaseDb(req.workspacePath)

        // If a SQLite record exists but the folder is gone from disk, the record
        // is orphaned (e.g. the folder was trashed before the delete-cleanup fix).
        // Clean it up so the name can be reused.
        const existing = getDatabaseByFolderPath(db, relativeFolder)
        if (existing) {
          if (!existsSync(absoluteFolder)) {
            deleteDatabaseRecord(db, existing.id)
          } else {
            return { success: false, error: 'ALREADY_EXISTS' }
          }
        }

        await mkdir(absoluteFolder, { recursive: true })

        const defaultSchema: DatabaseColumnSchema[] = req.schema ?? []

        const database = createDatabaseRecord(db, {
          folderPath: relativeFolder,
          name: req.name,
          schema: defaultSchema,
          viewType: req.viewType,
          viewConfig: req.viewConfig
        })
        await writeDatabaseManifestForMeta(req.workspacePath, database)

        // Seed a starter row so the new database is not visually empty on
        // first open. Pre-fill the primary property for the chosen view so
        // the card/event/bar actually appears on the board. Failures here
        // should not abort DB creation — the record already exists and the
        // user can add rows manually.
        try {
          const initialValues = buildStarterRowValues(req.viewType, defaultSchema)
          await createRowFile(db, req.workspacePath, database, initialValues)
        } catch (rowErr) {
          console.error('[IPC] database:create starter row failed:', rowErr)
        }

        return { success: true, database }
      } catch (err) {
        console.error('[IPC] database:create error:', err)
        return { success: false, error: errorMessage(err, 'Failed to create database') }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.DB_ENSURE_WORKSPACE,
    async (_, req: DatabaseEnsureWorkspaceRequest): Promise<DatabaseCreateResult> => {
      try {
        if (!existsSync(req.workspacePath)) {
          return { success: false, error: 'Workspace path does not exist' }
        }
        const db = await getDatabaseDb(req.workspacePath)
        return { success: true, database: await ensureWorkspaceDatabase(db, req.workspacePath) }
      } catch (err) {
        console.error('[IPC] database:ensureWorkspace error:', err)
        return { success: false, error: errorMessage(err, 'Failed to open All notes') }
      }
    }
  )

  // Delete a database (SQLite only — folder preservation is handled by the renderer UX)
  ipcMain.handle(
    IPC_CHANNELS.DB_DELETE,
    async (_, req: DatabaseDeleteRequest): Promise<DatabaseDeleteResult> => {
      try {
        const db = await getDatabaseDb(req.workspacePath)
        const existing = getDatabaseById(db, req.databaseId)
        if (!existing) {
          return { success: false, error: 'Database not found' }
        }
        deleteDatabaseRecord(db, req.databaseId)
        return { success: true }
      } catch (err) {
        console.error('[IPC] database:delete error:', err)
        return { success: false, error: errorMessage(err, 'Failed to delete database') }
      }
    }
  )

  // Get all databases registered for a workspace
  ipcMain.handle(
    IPC_CHANNELS.DB_GET_ALL,
    async (_, req: DatabaseGetAllRequest): Promise<DatabaseGetAllResult> => {
      try {
        if (!existsSync(req.workspacePath)) {
          return { success: true, databases: [] }
        }
        const db = await getDatabaseDb(req.workspacePath)
        await repairDatabaseRegistryFromManifests(req.workspacePath, db)
        const databases = getAllDatabases(db)
        return { success: true, databases }
      } catch (err) {
        console.error('[IPC] database:getAll error:', err)
        return { success: false, error: errorMessage(err, 'Failed to list databases') }
      }
    }
  )

  // Update the schema (columns) for a database
  ipcMain.handle(
    IPC_CHANNELS.DB_UPDATE_SCHEMA,
    async (_, req: DatabaseUpdateSchemaRequest): Promise<DatabaseUpdateSchemaResult> => {
      try {
        const db = await getDatabaseDb(req.workspacePath)
        const previous = getDatabaseById(db, req.databaseId)
        if (req.expectedUpdatedAt !== undefined && previous?.updatedAt !== req.expectedUpdatedAt)
          throw new Error('Schema changed. Refresh before saving.')
        const updated = updateDatabaseSchema(db, req.databaseId, req.schema)
        if (!updated) {
          return { success: false, error: 'Database not found' }
        }
        try {
          await writeDatabaseManifestForMeta(req.workspacePath, updated)
        } catch (error) {
          if (previous)
            db.prepare('UPDATE databases SET schema_json = ?, updated_at = ? WHERE id = ?').run(
              JSON.stringify(previous.schema),
              previous.updatedAt,
              previous.id
            )
          throw error
        }
        return { success: true, database: updated }
      } catch (err) {
        console.error('[IPC] database:updateSchema error:', err)
        return { success: false, error: errorMessage(err, 'Failed to update schema') }
      }
    }
  )

  // Update the view type and view-specific config for a database
  ipcMain.handle(
    IPC_CHANNELS.DB_UPDATE_VIEW_TYPE,
    async (_, req: DatabaseUpdateViewTypeRequest): Promise<DatabaseUpdateViewTypeResult> => {
      try {
        const db = await getDatabaseDb(req.workspacePath)
        const updated = updateDatabaseViewType(db, req.databaseId, req.viewType, req.viewConfig)
        if (!updated) {
          return { success: false, error: 'Database not found' }
        }
        await writeDatabaseManifestForMeta(req.workspacePath, updated)
        return { success: true, database: updated }
      } catch (err) {
        console.error('[IPC] database:updateViewType error:', err)
        return { success: false, error: errorMessage(err, 'Failed to update view type') }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.DB_SET_ACTIVE_VIEW,
    async (_, req: DatabaseSetActiveViewRequest): Promise<DatabaseSetActiveViewResult> => {
      try {
        const db = await getDatabaseDb(req.workspacePath)
        const updated = setActiveDatabaseView(db, req.databaseId, req.viewId)
        if (!updated) {
          return { success: false, error: 'Database view not found' }
        }
        await writeDatabaseManifestForMeta(req.workspacePath, updated)
        return { success: true, database: updated }
      } catch (err) {
        console.error('[IPC] database:setActiveView error:', err)
        return { success: false, error: errorMessage(err, 'Failed to set active view') }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.DB_CREATE_VIEW,
    async (_, req: DatabaseCreateViewRequest): Promise<DatabaseCreateViewResult> => {
      try {
        const db = await getDatabaseDb(req.workspacePath)
        const updated = createDatabaseView(db, req.databaseId, req.type)
        if (!updated) {
          return { success: false, error: 'Database not found' }
        }
        await writeDatabaseManifestForMeta(req.workspacePath, updated)
        return { success: true, database: updated }
      } catch (err) {
        console.error('[IPC] database:createView error:', err)
        return { success: false, error: errorMessage(err, 'Failed to create view') }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.DB_UPDATE_VIEW,
    async (_, req: DatabaseUpdateViewRequest): Promise<DatabaseUpdateViewResult> => {
      try {
        const db = await getDatabaseDb(req.workspacePath)
        const updated = updateDatabaseView(db, req.databaseId, req.viewId, {
          name: req.name,
          config: req.config
        })
        if (!updated) {
          return { success: false, error: 'Database view not found' }
        }
        await writeDatabaseManifestForMeta(req.workspacePath, updated)
        return { success: true, database: updated }
      } catch (err) {
        console.error('[IPC] database:updateView error:', err)
        return { success: false, error: errorMessage(err, 'Failed to update view') }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.DB_DELETE_VIEW,
    async (_, req: DatabaseDeleteViewRequest): Promise<DatabaseDeleteViewResult> => {
      try {
        const db = await getDatabaseDb(req.workspacePath)
        const updated = deleteDatabaseView(db, req.databaseId, req.viewId)
        if (!updated) {
          return { success: false, error: 'Database view not found' }
        }
        await writeDatabaseManifestForMeta(req.workspacePath, updated)
        return { success: true, database: updated }
      } catch (err) {
        console.error('[IPC] database:deleteView error:', err)
        return { success: false, error: errorMessage(err, 'Failed to delete view') }
      }
    }
  )

  // Get cached rows without running a sync (fast path for reading)
  ipcMain.handle(
    IPC_CHANNELS.DB_GET_ROWS,
    async (_, req: DatabaseGetRowsRequest): Promise<DatabaseGetRowsResult> => {
      try {
        const db = await getDatabaseDb(req.workspacePath)
        const rows = getRowsByDatabase(db, req.databaseId)
        return { success: true, rows }
      } catch (err) {
        console.error('[IPC] database:getRows error:', err)
        return { success: false, error: errorMessage(err, 'Failed to get rows') }
      }
    }
  )

  // Reconcile SQLite with the folder on disk using mtime comparison
  ipcMain.handle(
    IPC_CHANNELS.DB_SYNC,
    async (_, req: DatabaseSyncRequest): Promise<DatabaseSyncResult> => {
      try {
        const db = await getDatabaseDb(req.workspacePath)
        const database = getDatabaseById(db, req.databaseId)
        if (!database) {
          return { success: false, error: 'Database not found' }
        }
        const rows = await syncDatabaseFromDisk(db, req.workspacePath, database)
        return { success: true, rows }
      } catch (err) {
        console.error('[IPC] database:sync error:', err)
        return { success: false, error: errorMessage(err, 'Failed to sync database') }
      }
    }
  )

  // Add a row (create a new markdown file with default frontmatter)
  ipcMain.handle(
    IPC_CHANNELS.DB_ADD_ROW,
    async (_, req: DatabaseAddRowRequest): Promise<DatabaseAddRowResult> => {
      try {
        const db = await getDatabaseDb(req.workspacePath)
        const database = getDatabaseById(db, req.databaseId)
        if (!database) {
          return { success: false, error: 'Database not found' }
        }
        const row = await createRowFile(db, req.workspacePath, database, req.initialValues)
        return { success: true, row }
      } catch (err) {
        console.error('[IPC] database:addRow error:', err)
        return { success: false, error: errorMessage(err, 'Failed to add row') }
      }
    }
  )

  // Update a single cell (writes to the markdown file first, then re-indexes)
  ipcMain.handle(
    IPC_CHANNELS.DB_UPDATE_CELL,
    async (_, req: DatabaseUpdateCellRequest): Promise<DatabaseUpdateCellResult> => {
      try {
        const db = await getDatabaseDb(req.workspacePath)
        const database = getDatabaseById(db, req.databaseId)
        if (!database) {
          return { success: false, error: 'Database not found' }
        }
        if (req.expectedUpdatedAt !== undefined && req.expectedUpdatedAt !== database.updatedAt)
          throw new Error('Schema changed. Refresh before saving.')
        const row = await updateRowCell(
          db,
          req.workspacePath,
          database,
          req.rowId,
          req.columnName,
          req.value,
          req.expectedRowHash
        )
        return { success: true, row }
      } catch (err) {
        console.error('[IPC] database:updateCell error:', err)
        return { success: false, error: errorMessage(err, 'Failed to update cell') }
      }
    }
  )

  // Delete a row (removes the markdown file and the SQLite row)
  ipcMain.handle(
    IPC_CHANNELS.DB_DELETE_ROW,
    async (_, req: DatabaseDeleteRowRequest): Promise<DatabaseDeleteRowResult> => {
      try {
        const db = await getDatabaseDb(req.workspacePath)
        const database = getDatabaseById(db, req.databaseId)
        if (!database) {
          return { success: false, error: 'Database not found' }
        }
        if (req.expectedUpdatedAt !== undefined && req.expectedUpdatedAt !== database.updatedAt)
          throw new Error('Schema changed. Refresh before saving.')
        await deleteRowFile(db, req.workspacePath, database, req.rowId, req.expectedRowHash)
        return { success: true }
      } catch (err) {
        console.error('[IPC] database:deleteRow error:', err)
        return { success: false, error: errorMessage(err, 'Failed to delete row') }
      }
    }
  )

  // Insert a row above or below a reference row
  ipcMain.handle(
    IPC_CHANNELS.DB_INSERT_ROW,
    async (_, req: DatabaseInsertRowRequest): Promise<DatabaseInsertRowResult> => {
      try {
        const db = await getDatabaseDb(req.workspacePath)
        const database = getDatabaseById(db, req.databaseId)
        if (!database) {
          return { success: false, error: 'Database not found' }
        }
        const row = await createRowFileAtPosition(
          db,
          req.workspacePath,
          database,
          req.referenceRowId,
          req.position
        )
        return { success: true, row }
      } catch (err) {
        console.error('[IPC] database:insertRow error:', err)
        return { success: false, error: errorMessage(err, 'Failed to insert row') }
      }
    }
  )

  // Bulk reorder rows (drag-and-drop)
  ipcMain.handle(
    IPC_CHANNELS.DB_REORDER_ROWS,
    async (_, req: DatabaseReorderRowsRequest): Promise<DatabaseReorderRowsResult> => {
      try {
        const db = await getDatabaseDb(req.workspacePath)
        const database = getDatabaseById(db, req.databaseId)
        if (!database) {
          return { success: false, error: 'Database not found' }
        }
        if (req.orderedRowIds.length > 10_000) {
          return { success: false, error: 'Too many rows to reorder' }
        }
        reorderRows(db, req.databaseId, req.orderedRowIds)
        return { success: true }
      } catch (err) {
        console.error('[IPC] database:reorderRows error:', err)
        return { success: false, error: errorMessage(err, 'Failed to reorder rows') }
      }
    }
  )

  // Atomic kanban drop commit: writes the moved card's select value to disk
  // (if any), then reorders rows. Returns authoritative rows + database.
  ipcMain.handle(
    IPC_CHANNELS.DB_APPLY_KANBAN_DROP,
    async (_, req: DatabaseApplyKanbanDropRequest): Promise<DatabaseApplyKanbanDropResult> => {
      try {
        const db = await getDatabaseDb(req.workspacePath)
        const database = getDatabaseById(db, req.databaseId)
        if (!database) {
          return { success: false, error: 'Database not found' }
        }
        if (req.expectedUpdatedAt !== undefined && req.expectedUpdatedAt !== database.updatedAt)
          throw new Error('Schema changed. Refresh before saving.')
        if (req.orderedRowIds.length > 10_000) {
          return { success: false, error: 'Too many rows to reorder' }
        }

        // Step 1 — file write (async, outside tx). Updates yaml + reindexes the single row.
        // newValue === null means: remove the field entirely (drop onto No Value lane).
        if (req.rowMove) {
          if (req.rowMove.newValue === null) {
            await removeRowCell(
              db,
              req.workspacePath,
              database,
              req.rowMove.rowId,
              req.rowMove.groupColumnName,
              req.rowMove.expectedRowHash
            )
          } else {
            await updateRowCell(
              db,
              req.workspacePath,
              database,
              req.rowMove.rowId,
              req.rowMove.groupColumnName,
              req.rowMove.newValue,
              req.rowMove.expectedRowHash
            )
          }
        }

        // Step 2 — atomic SQLite row-order update.
        reorderRows(db, req.databaseId, req.orderedRowIds)

        // Step 3 — return authoritative state.
        const rows = getRowsByDatabase(db, req.databaseId)
        const updated = getDatabaseById(db, req.databaseId)
        if (!updated) {
          return { success: false, error: 'Database disappeared after drop' }
        }
        return { success: true, rows, database: updated }
      } catch (err) {
        console.error('[IPC] database:applyKanbanDrop error:', err)
        return { success: false, error: errorMessage(err, 'Failed to apply kanban drop') }
      }
    }
  )

  // Rename a row file (title edit)
  ipcMain.handle(
    IPC_CHANNELS.DB_RENAME_ROW,
    async (_, req: DatabaseRenameRowRequest): Promise<DatabaseRenameRowResult> => {
      try {
        const db = await getDatabaseDb(req.workspacePath)
        const database = getDatabaseById(db, req.databaseId)
        if (!database) {
          return { success: false, error: 'Database not found' }
        }
        if (req.expectedUpdatedAt !== undefined && req.expectedUpdatedAt !== database.updatedAt)
          throw new Error('Schema changed. Refresh before saving.')
        const before = getRowById(db, req.rowId)
        const row = await renameRowFile(
          db,
          req.workspacePath,
          database,
          req.rowId,
          req.newTitle,
          req.expectedRowHash
        )
        // Links to the row's note follow its new name (the folder stays).
        const folder = path.join(req.workspacePath, database.folderPath)
        const linksUpdated =
          before && before.fileName !== row.fileName
            ? await updateLinksAfterMove(
                db,
                req.workspacePath,
                path.join(folder, before.fileName),
                path.join(folder, row.fileName)
              ).catch((error) => {
                console.error('[IPC] database:renameRow link update failed:', error)
                return null
              })
            : null
        return {
          success: true,
          row,
          ...(linksUpdated
            ? { linksUpdated: { files: linksUpdated.files, links: linksUpdated.links } }
            : {})
        }
      } catch (err) {
        console.error('[IPC] database:renameRow error:', err)
        return { success: false, error: errorMessage(err, 'Failed to rename row') }
      }
    }
  )

  // Rename a database: rename the folder on disk AND update the SQLite registry
  // atomically. Both `databases.name` and `databases.folder_path` are updated so the
  // file tree, dashboard title, and registry stay in sync. The renderer is responsible
  // for calling tabStore.rebasePaths() with the returned old/new absolute paths.
  ipcMain.handle(
    IPC_CHANNELS.DB_RENAME,
    async (_, req: DatabaseRenameRequest): Promise<DatabaseRenameResult> => {
      try {
        if (!existsSync(req.workspacePath)) {
          return { success: false, error: 'Workspace path does not exist' }
        }

        const trimmed = (req.newName ?? '').trim()
        if (trimmed.length === 0) {
          return { success: false, error: 'Database name cannot be empty' }
        }
        // Sanitize characters that are unsafe on common file systems.
        const sanitizedName = trimmed.replace(/[\\/:*?"<>|]/g, '-')

        const db = await getDatabaseDb(req.workspacePath)
        const existing = getDatabaseById(db, req.databaseId)
        if (!existing) {
          return { success: false, error: 'Database not found' }
        }
        // Renaming would rename the workspace folder itself.
        if (isWorkspaceDatabase(existing)) {
          return { success: false, error: 'All notes cannot be renamed' }
        }

        // Compute old and new paths.
        const oldRelative = existing.folderPath
        const oldAbsolutePath = path.join(req.workspacePath, oldRelative)

        // Parent directory of the existing folder (workspace-relative POSIX).
        const parentRelative = oldRelative.includes('/')
          ? oldRelative.slice(0, oldRelative.lastIndexOf('/'))
          : ''
        const newRelative = parentRelative ? `${parentRelative}/${sanitizedName}` : sanitizedName
        const newAbsolutePath = workspaceDocumentPath(
          req.workspacePath,
          path.join(req.workspacePath, newRelative)
        )

        // No-op when nothing actually changes.
        if (newRelative === oldRelative && existing.name === sanitizedName) {
          return {
            success: true,
            database: existing,
            oldAbsolutePath,
            newAbsolutePath: oldAbsolutePath
          }
        }

        // Conflict checks for the new folder path.
        if (newRelative !== oldRelative) {
          if (existsSync(newAbsolutePath)) {
            return { success: false, error: 'ALREADY_EXISTS' }
          }
          const collision = getDatabaseByFolderPath(db, newRelative)
          if (collision) {
            return { success: false, error: 'ALREADY_EXISTS' }
          }
        }

        // Disk rename first (only if the folder path actually changes).
        let diskRenamed = false
        if (newRelative !== oldRelative) {
          if (!existsSync(oldAbsolutePath)) {
            return { success: false, error: 'Source folder no longer exists on disk' }
          }
          await fsRename(oldAbsolutePath, newAbsolutePath)
          diskRenamed = true
        }

        // SQLite update; roll back the disk rename on failure.
        try {
          const updated = renameDatabase(db, req.databaseId, sanitizedName, newRelative)
          if (!updated) {
            throw new Error('Database row could not be updated')
          }
          await writeDatabaseManifestForMeta(req.workspacePath, updated)
          // Links into the folder (the database and its rows) follow it.
          const linksUpdated = diskRenamed
            ? await updateLinksAfterMove(
                db,
                req.workspacePath,
                oldAbsolutePath,
                newAbsolutePath
              ).catch((error) => {
                console.error('[IPC] database:rename link update failed:', error)
                return null
              })
            : null
          return {
            success: true,
            database: updated,
            oldAbsolutePath,
            newAbsolutePath,
            ...(linksUpdated
              ? { linksUpdated: { files: linksUpdated.files, links: linksUpdated.links } }
              : {})
          }
        } catch (sqlErr) {
          if (diskRenamed) {
            try {
              await fsRename(newAbsolutePath, oldAbsolutePath)
            } catch (rollbackErr) {
              console.error('[IPC] database:rename rollback failed:', rollbackErr)
            }
          }
          throw sqlErr
        }
      } catch (err) {
        console.error('[IPC] database:rename error:', err)
        return { success: false, error: errorMessage(err, 'Failed to rename database') }
      }
    }
  )
}

/**
 * Helper to remove a database folder from disk after its record has been deleted.
 * Exposed for the renderer to call explicitly via the delete flow if the user opts in.
 * Not wired to an IPC channel here — the renderer can use the existing FILE_DELETE channel.
 */
export async function removeDatabaseFolder(absolutePath: string): Promise<void> {
  if (!existsSync(absolutePath)) return
  await rm(absolutePath, { recursive: true, force: true })
}
