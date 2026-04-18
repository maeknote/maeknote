import Database from 'better-sqlite3'
import crypto from 'crypto'
import { existsSync } from 'fs'
import { mkdir } from 'fs/promises'
import path from 'path'
import type {
  DatabaseColumnSchema,
  DatabaseMeta,
  DatabaseRow,
  DatabaseViewType,
  ViewTypeConfig
} from '../../shared/types'
import { getMaekPath } from './maekManager'

/**
 * SQLite database file for the database feature.
 * Located at `.maek/database.sqlite` (workspace-scoped, independent from chat.db).
 */
const DATABASE_DB_FILE = 'database.sqlite'

/** Per-workspace database connection cache */
const dbCache = new Map<string, Database.Database>()

/** Resolve the SQLite file path for a workspace */
export function getDatabaseDbPath(workspacePath: string): string {
  return path.join(getMaekPath(workspacePath), DATABASE_DB_FILE)
}

/**
 * Open (and initialize on first use) the database.sqlite for a workspace.
 * Caches the connection per workspace path.
 */
export async function getDatabaseDb(workspacePath: string): Promise<Database.Database> {
  const cached = dbCache.get(workspacePath)
  if (cached) return cached

  const maekPath = getMaekPath(workspacePath)
  if (!existsSync(maekPath)) {
    await mkdir(maekPath, { recursive: true })
  }

  const dbPath = getDatabaseDbPath(workspacePath)
  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')

  db.exec(`
    CREATE TABLE IF NOT EXISTS databases (
      id TEXT PRIMARY KEY,
      folder_path TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      schema_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS database_rows (
      id TEXT PRIMARY KEY,
      database_id TEXT NOT NULL,
      file_name TEXT NOT NULL,
      yaml_data TEXT NOT NULL DEFAULT '{}',
      file_mtime INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (database_id) REFERENCES databases(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_rows_database
      ON database_rows(database_id);

    CREATE UNIQUE INDEX IF NOT EXISTS idx_rows_db_file
      ON database_rows(database_id, file_name);
  `)

  // --- Migration: add sort_order column if missing ---
  const hasColumn = (db.pragma('table_info(database_rows)') as Array<{ name: string }>).some(
    (col) => col.name === 'sort_order'
  )
  if (!hasColumn) {
    db.exec(`ALTER TABLE database_rows ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0`)
    // Backfill: assign dense integers per database based on current file_name order.
    const databaseIds = db
      .prepare(`SELECT DISTINCT database_id FROM database_rows`)
      .all() as Array<{ database_id: string }>
    const selectRows = db.prepare(
      `SELECT id FROM database_rows WHERE database_id = ? ORDER BY file_name ASC`
    )
    const updateOrder = db.prepare(`UPDATE database_rows SET sort_order = ? WHERE id = ?`)
    const backfill = db.transaction(() => {
      for (const { database_id } of databaseIds) {
        const rows = selectRows.all(database_id) as Array<{ id: string }>
        for (let i = 0; i < rows.length; i++) {
          updateOrder.run(i, rows[i].id)
        }
      }
    })
    backfill()
  }

  // --- Migration: add view_type and view_config_json columns if missing ---
  const hasViewType = (db.pragma('table_info(databases)') as Array<{ name: string }>).some(
    (col) => col.name === 'view_type'
  )
  if (!hasViewType) {
    db.exec(`ALTER TABLE databases ADD COLUMN view_type TEXT NOT NULL DEFAULT 'table'`)
    db.exec(`ALTER TABLE databases ADD COLUMN view_config_json TEXT`)
  }

  dbCache.set(workspacePath, db)
  return db
}

/** Close and drop a cached connection (used on workspace switch or shutdown) */
export function closeDatabaseDb(workspacePath: string): void {
  const db = dbCache.get(workspacePath)
  if (db) {
    db.close()
    dbCache.delete(workspacePath)
  }
}

/** Close every cached connection (app shutdown) */
export function closeAllDatabaseDbs(): void {
  for (const db of dbCache.values()) {
    try {
      db.close()
    } catch {
      // ignore
    }
  }
  dbCache.clear()
}

// ========================================
// Row mapping helpers
// ========================================

interface DatabaseRawRow {
  id: string
  folder_path: string
  name: string
  schema_json: string
  view_type: string | null
  view_config_json: string | null
  created_at: number
  updated_at: number
}

interface DatabaseRowRawRow {
  id: string
  database_id: string
  file_name: string
  yaml_data: string
  file_mtime: number
  sort_order: number
  created_at: number
  updated_at: number
}

function parseSchemaJson(raw: string): DatabaseColumnSchema[] {
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed as DatabaseColumnSchema[]
  } catch {
    return []
  }
}

function parseYamlDataJson(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {}
    }
    return parsed as Record<string, unknown>
  } catch {
    return {}
  }
}

/**
 * On-disk shape of `view_config_json`: a record keyed by view type so every
 * view keeps its own config (columnOrder / laneColors / dateColumnId / zoom /
 * sort / filter) independently. Switching views no longer wipes the previous
 * view's settings — each view's slot is preserved until that view rewrites it.
 */
type StoredViewConfigs = {
  table?: unknown
  kanban?: unknown
  calendar?: unknown
  timeline?: unknown
}

function parseStoredViewConfigs(raw: string | null): StoredViewConfigs {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    // Legacy single-view shape `{ type, config? }` — hoist into the record so
    // the user's existing per-view config survives the upgrade.
    const legacyType = (parsed as { type?: unknown }).type
    if (typeof legacyType === 'string') {
      if (legacyType === 'chart') return {}
      if (
        legacyType === 'table' ||
        legacyType === 'kanban' ||
        legacyType === 'calendar' ||
        legacyType === 'timeline'
      ) {
        const legacyConfig = (parsed as { config?: unknown }).config ?? {}
        return { [legacyType]: legacyConfig } as StoredViewConfigs
      }
      return {}
    }
    return parsed as StoredViewConfigs
  } catch {
    return {}
  }
}

function projectActiveViewConfig(
  record: StoredViewConfigs,
  viewType: DatabaseViewType
): ViewTypeConfig | undefined {
  if (viewType === 'chart') return { type: 'chart' }
  const cfg = record[viewType] as object | undefined
  if (!cfg) return undefined
  return { type: viewType, config: cfg } as ViewTypeConfig
}

function mapDatabaseRow(raw: DatabaseRawRow): DatabaseMeta {
  const viewType = (raw.view_type as DatabaseViewType) ?? 'table'
  const record = parseStoredViewConfigs(raw.view_config_json)
  return {
    id: raw.id,
    folderPath: raw.folder_path,
    name: raw.name,
    schema: parseSchemaJson(raw.schema_json),
    viewType,
    viewConfig: projectActiveViewConfig(record, viewType),
    createdAt: raw.created_at,
    updatedAt: raw.updated_at
  }
}

function mapRowRow(raw: DatabaseRowRawRow): DatabaseRow {
  return {
    id: raw.id,
    databaseId: raw.database_id,
    fileName: raw.file_name,
    yamlData: parseYamlDataJson(raw.yaml_data),
    fileMtime: raw.file_mtime,
    sortOrder: raw.sort_order,
    createdAt: raw.created_at,
    updatedAt: raw.updated_at
  }
}

// ========================================
// databases CRUD
// ========================================

export function createDatabaseRecord(
  db: Database.Database,
  params: {
    folderPath: string
    name: string
    schema?: DatabaseColumnSchema[]
    viewType?: DatabaseViewType
    viewConfig?: ViewTypeConfig
  }
): DatabaseMeta {
  const id = crypto.randomUUID()
  const now = Date.now()
  const schema = params.schema ?? []
  const viewType = params.viewType ?? 'table'
  const initialRecord: StoredViewConfigs = {}
  if (params.viewConfig && params.viewConfig.type !== 'chart') {
    initialRecord[params.viewConfig.type] = params.viewConfig.config
  }
  const viewConfigJson = params.viewConfig ? JSON.stringify(initialRecord) : null
  db.prepare(
    `INSERT INTO databases (id, folder_path, name, schema_json, view_type, view_config_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    params.folderPath,
    params.name,
    JSON.stringify(schema),
    viewType,
    viewConfigJson,
    now,
    now
  )
  return {
    id,
    folderPath: params.folderPath,
    name: params.name,
    schema,
    viewType,
    viewConfig: params.viewConfig,
    createdAt: now,
    updatedAt: now
  }
}

export function getAllDatabases(db: Database.Database): DatabaseMeta[] {
  const rows = db
    .prepare(
      `SELECT id, folder_path, name, schema_json, view_type, view_config_json, created_at, updated_at
       FROM databases
       ORDER BY folder_path ASC`
    )
    .all() as DatabaseRawRow[]
  return rows.map(mapDatabaseRow)
}

export function getDatabaseById(db: Database.Database, databaseId: string): DatabaseMeta | null {
  const row = db
    .prepare(
      `SELECT id, folder_path, name, schema_json, view_type, view_config_json, created_at, updated_at
       FROM databases
       WHERE id = ?`
    )
    .get(databaseId) as DatabaseRawRow | undefined
  return row ? mapDatabaseRow(row) : null
}

export function getDatabaseByFolderPath(
  db: Database.Database,
  folderPath: string
): DatabaseMeta | null {
  const row = db
    .prepare(
      `SELECT id, folder_path, name, schema_json, view_type, view_config_json, created_at, updated_at
       FROM databases
       WHERE folder_path = ?`
    )
    .get(folderPath) as DatabaseRawRow | undefined
  return row ? mapDatabaseRow(row) : null
}

export function updateDatabaseSchema(
  db: Database.Database,
  databaseId: string,
  schema: DatabaseColumnSchema[]
): DatabaseMeta | null {
  const now = Date.now()
  const result = db
    .prepare(
      `UPDATE databases
       SET schema_json = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(JSON.stringify(schema), now, databaseId)
  if (result.changes === 0) return null
  return getDatabaseById(db, databaseId)
}

export function updateDatabaseViewType(
  db: Database.Database,
  databaseId: string,
  viewType: DatabaseViewType,
  viewConfig?: ViewTypeConfig
): DatabaseMeta | null {
  const existing = db
    .prepare(`SELECT view_config_json FROM databases WHERE id = ?`)
    .get(databaseId) as { view_config_json: string | null } | undefined
  if (!existing) return null
  // Merge the caller's patch into the stored per-view record. Passing an
  // undefined viewConfig means "type switch only" and preserves every slot.
  const record = parseStoredViewConfigs(existing.view_config_json)
  if (viewConfig && viewConfig.type !== 'chart') {
    record[viewConfig.type] = viewConfig.config
  }
  const now = Date.now()
  const viewConfigJson = JSON.stringify(record)
  const result = db
    .prepare(
      `UPDATE databases
       SET view_type = ?, view_config_json = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(viewType, viewConfigJson, now, databaseId)
  if (result.changes === 0) return null
  return getDatabaseById(db, databaseId)
}

/**
 * Rewrite `folder_path` for every database whose folder lives at `oldRelative`
 * or anywhere beneath it. Used when a folder is moved or renamed from the
 * explorer — the files are renamed on disk by `fs.rename`, but the registry
 * still points at the old POSIX-relative path until this runs.
 *
 * Returns the number of database rows that were updated.
 */
export function updateDatabaseFolderPrefix(
  db: Database.Database,
  oldRelative: string,
  newRelative: string
): number {
  if (oldRelative === newRelative) return 0

  const now = Date.now()
  const exact = db
    .prepare(`UPDATE databases SET folder_path = ?, updated_at = ? WHERE folder_path = ?`)
    .run(newRelative, now, oldRelative)

  // Descendants: any database whose folder is inside the moved folder.
  const oldPrefix = `${oldRelative}/`
  const escapedPrefix = oldPrefix.replace(/[\\%_]/g, '\\$&')
  const descendants = db
    .prepare(
      `SELECT id, folder_path FROM databases
       WHERE folder_path LIKE ? ESCAPE '\\'`
    )
    .all(`${escapedPrefix}%`) as Array<{ id: string; folder_path: string }>

  if (descendants.length > 0) {
    const updateStmt = db.prepare(
      `UPDATE databases SET folder_path = ?, updated_at = ? WHERE id = ?`
    )
    const tx = db.transaction(() => {
      for (const row of descendants) {
        const suffix = row.folder_path.slice(oldPrefix.length)
        updateStmt.run(`${newRelative}/${suffix}`, now, row.id)
      }
    })
    tx()
  }

  return exact.changes + descendants.length
}

export function renameDatabase(
  db: Database.Database,
  databaseId: string,
  name: string,
  folderPath: string
): DatabaseMeta | null {
  const now = Date.now()
  const result = db
    .prepare(
      `UPDATE databases
       SET name = ?, folder_path = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(name, folderPath, now, databaseId)
  if (result.changes === 0) return null
  return getDatabaseById(db, databaseId)
}

export function deleteDatabaseRecord(db: Database.Database, databaseId: string): boolean {
  const result = db.prepare(`DELETE FROM databases WHERE id = ?`).run(databaseId)
  return result.changes > 0
}

// ========================================
// database_rows CRUD
// ========================================

export function getRowsByDatabase(db: Database.Database, databaseId: string): DatabaseRow[] {
  const rows = db
    .prepare(
      `SELECT id, database_id, file_name, yaml_data, file_mtime, sort_order, created_at, updated_at
       FROM database_rows
       WHERE database_id = ?
       ORDER BY sort_order ASC, file_name ASC`
    )
    .all(databaseId) as DatabaseRowRawRow[]
  return rows.map(mapRowRow)
}

export function getRowByFileName(
  db: Database.Database,
  databaseId: string,
  fileName: string
): DatabaseRow | null {
  const row = db
    .prepare(
      `SELECT id, database_id, file_name, yaml_data, file_mtime, sort_order, created_at, updated_at
       FROM database_rows
       WHERE database_id = ? AND file_name = ?`
    )
    .get(databaseId, fileName) as DatabaseRowRawRow | undefined
  return row ? mapRowRow(row) : null
}

/**
 * Upsert a row identified by (database_id, file_name).
 * On INSERT the `sortOrder` param controls placement (defaults to end).
 * On UPDATE `sort_order` is never touched — sync must not overwrite manual order.
 */
export function upsertRow(
  db: Database.Database,
  params: {
    databaseId: string
    fileName: string
    yamlData: Record<string, unknown>
    fileMtime: number
    sortOrder?: number
  }
): DatabaseRow {
  const existing = getRowByFileName(db, params.databaseId, params.fileName)
  const now = Date.now()
  const yamlJson = JSON.stringify(params.yamlData ?? {})

  if (existing) {
    db.prepare(
      `UPDATE database_rows
       SET yaml_data = ?, file_mtime = ?, updated_at = ?
       WHERE id = ?`
    ).run(yamlJson, params.fileMtime, now, existing.id)
    return {
      ...existing,
      yamlData: { ...params.yamlData },
      fileMtime: params.fileMtime,
      updatedAt: now
    }
  }

  const sortOrder =
    params.sortOrder ??
    (
      db
        .prepare(
          `SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM database_rows WHERE database_id = ?`
        )
        .get(params.databaseId) as { next: number }
    ).next

  const id = crypto.randomUUID()
  db.prepare(
    `INSERT INTO database_rows (id, database_id, file_name, yaml_data, file_mtime, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, params.databaseId, params.fileName, yamlJson, params.fileMtime, sortOrder, now, now)
  return {
    id,
    databaseId: params.databaseId,
    fileName: params.fileName,
    yamlData: { ...params.yamlData },
    fileMtime: params.fileMtime,
    sortOrder,
    createdAt: now,
    updatedAt: now
  }
}

export function deleteRowByFileName(
  db: Database.Database,
  databaseId: string,
  fileName: string
): boolean {
  const result = db
    .prepare(`DELETE FROM database_rows WHERE database_id = ? AND file_name = ?`)
    .run(databaseId, fileName)
  return result.changes > 0
}

export function deleteRowById(db: Database.Database, rowId: string): boolean {
  const result = db.prepare(`DELETE FROM database_rows WHERE id = ?`).run(rowId)
  return result.changes > 0
}

/**
 * Bulk delete rows whose file names are NOT in the provided keep set.
 * Used by the mtime reconciliation sync routine.
 */
export function deleteRowsNotIn(
  db: Database.Database,
  databaseId: string,
  keepFileNames: Set<string>
): number {
  const existing = db
    .prepare(`SELECT file_name FROM database_rows WHERE database_id = ?`)
    .all(databaseId) as Array<{ file_name: string }>
  const toDelete = existing.map((r) => r.file_name).filter((name) => !keepFileNames.has(name))
  if (toDelete.length === 0) return 0
  const stmt = db.prepare(`DELETE FROM database_rows WHERE database_id = ? AND file_name = ?`)
  const tx = db.transaction((names: string[]) => {
    for (const name of names) stmt.run(databaseId, name)
  })
  tx(toDelete)
  return toDelete.length
}

// ========================================
// sort_order helpers
// ========================================

/** Look up a single row by its id. */
export function getRowById(db: Database.Database, rowId: string): DatabaseRow | null {
  const row = db
    .prepare(
      `SELECT id, database_id, file_name, yaml_data, file_mtime, sort_order, created_at, updated_at
       FROM database_rows
       WHERE id = ?`
    )
    .get(rowId) as DatabaseRowRawRow | undefined
  return row ? mapRowRow(row) : null
}

/**
 * Shift all rows with `sort_order >= fromPosition` up by 1 to make room
 * for a new row at `fromPosition`.
 */
export function shiftSortOrder(
  db: Database.Database,
  databaseId: string,
  fromPosition: number
): void {
  db.prepare(
    `UPDATE database_rows SET sort_order = sort_order + 1
     WHERE database_id = ? AND sort_order >= ?`
  ).run(databaseId, fromPosition)
}

/**
 * Bulk-assign sort_order based on the provided id ordering.
 * Runs inside a transaction for atomicity.
 */
export function reorderRows(
  db: Database.Database,
  databaseId: string,
  orderedRowIds: string[]
): void {
  const stmt = db.prepare(
    `UPDATE database_rows SET sort_order = ? WHERE id = ? AND database_id = ?`
  )
  const tx = db.transaction(() => {
    for (let i = 0; i < orderedRowIds.length; i++) {
      stmt.run(i, orderedRowIds[i], databaseId)
    }
  })
  tx()
}

/**
 * Update the file_name for a row (used when renaming via the Title cell).
 */
export function updateRowFileName(
  db: Database.Database,
  rowId: string,
  newFileName: string
): DatabaseRow | null {
  const now = Date.now()
  const result = db
    .prepare(`UPDATE database_rows SET file_name = ?, updated_at = ? WHERE id = ?`)
    .run(newFileName, now, rowId)
  if (result.changes === 0) return null
  return getRowById(db, rowId)
}
