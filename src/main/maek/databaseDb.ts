import Database from 'better-sqlite3'
import crypto from 'crypto'
import { existsSync } from 'fs'
import { mkdir } from 'fs/promises'
import path from 'path'
import type { DatabaseColumnSchema, DatabaseMeta, DatabaseRow } from '../../shared/types'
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
  created_at: number
  updated_at: number
}

interface DatabaseRowRawRow {
  id: string
  database_id: string
  file_name: string
  yaml_data: string
  file_mtime: number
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

function mapDatabaseRow(raw: DatabaseRawRow): DatabaseMeta {
  return {
    id: raw.id,
    folderPath: raw.folder_path,
    name: raw.name,
    schema: parseSchemaJson(raw.schema_json),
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
  }
): DatabaseMeta {
  const id = crypto.randomUUID()
  const now = Date.now()
  const schema = params.schema ?? []
  db.prepare(
    `INSERT INTO databases (id, folder_path, name, schema_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, params.folderPath, params.name, JSON.stringify(schema), now, now)
  return {
    id,
    folderPath: params.folderPath,
    name: params.name,
    schema,
    createdAt: now,
    updatedAt: now
  }
}

export function getAllDatabases(db: Database.Database): DatabaseMeta[] {
  const rows = db
    .prepare(
      `SELECT id, folder_path, name, schema_json, created_at, updated_at
       FROM databases
       ORDER BY folder_path ASC`
    )
    .all() as DatabaseRawRow[]
  return rows.map(mapDatabaseRow)
}

export function getDatabaseById(db: Database.Database, databaseId: string): DatabaseMeta | null {
  const row = db
    .prepare(
      `SELECT id, folder_path, name, schema_json, created_at, updated_at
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
      `SELECT id, folder_path, name, schema_json, created_at, updated_at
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
      `SELECT id, database_id, file_name, yaml_data, file_mtime, created_at, updated_at
       FROM database_rows
       WHERE database_id = ?
       ORDER BY file_name ASC`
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
      `SELECT id, database_id, file_name, yaml_data, file_mtime, created_at, updated_at
       FROM database_rows
       WHERE database_id = ? AND file_name = ?`
    )
    .get(databaseId, fileName) as DatabaseRowRawRow | undefined
  return row ? mapRowRow(row) : null
}

/**
 * Upsert a row identified by (database_id, file_name).
 * Returns the resulting row.
 */
export function upsertRow(
  db: Database.Database,
  params: {
    databaseId: string
    fileName: string
    yamlData: Record<string, unknown>
    fileMtime: number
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

  const id = crypto.randomUUID()
  db.prepare(
    `INSERT INTO database_rows (id, database_id, file_name, yaml_data, file_mtime, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, params.databaseId, params.fileName, yamlJson, params.fileMtime, now, now)
  return {
    id,
    databaseId: params.databaseId,
    fileName: params.fileName,
    yamlData: { ...params.yamlData },
    fileMtime: params.fileMtime,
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
