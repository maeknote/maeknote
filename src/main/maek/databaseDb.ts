import { workspaceMetadataPath } from '../security/paths'
import Database from 'better-sqlite3'
import crypto from 'crypto'
import { existsSync } from 'fs'
import { mkdir } from 'fs/promises'
import type {
  DatabaseColumnSchema,
  DatabaseCustomViewType,
  DatabaseMeta,
  DatabaseRow,
  DatabaseViewConfigByType,
  DatabaseViewDefinition,
  DatabaseViewType,
  ViewTypeConfig
} from '../../shared/types'
import { getMaekPath } from './maekManager'
import type { DatabaseManifestV1 } from './databaseManifest'

/**
 * SQLite database file for the database feature.
 * Located at `.maek/database.sqlite` (workspace-scoped, independent from chat.db).
 */
const DATABASE_DB_FILE = 'database.sqlite'

/** Per-workspace database connection cache */
const dbCache = new Map<string, Database.Database>()

/** Resolve the SQLite file path for a workspace */
export function getDatabaseDbPath(workspacePath: string): string {
  return workspaceMetadataPath(workspacePath, DATABASE_DB_FILE)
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

    -- Backlink index (src/main/backlinks): links written in every note,
    -- keyed by workspace-relative path. A cache; "Rebuild" recomputes it.
    CREATE TABLE IF NOT EXISTS link_sources (
      path TEXT PRIMARY KEY,
      mtime_ms INTEGER NOT NULL,
      size INTEGER NOT NULL,
      hash TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS links (
      source_path TEXT NOT NULL,
      target_path TEXT NOT NULL,
      line INTEGER NOT NULL,
      text TEXT NOT NULL,
      embed INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS links_by_target ON links(target_path);
    CREATE INDEX IF NOT EXISTS links_by_source ON links(source_path);
  `)

  if (
    !(db.pragma('table_info(database_rows)') as Array<{ name: string }>).some(
      (column) => column.name === 'file_hash'
    )
  ) {
    db.exec("ALTER TABLE database_rows ADD COLUMN file_hash TEXT NOT NULL DEFAULT ''")
  }
  if (
    !(db.pragma('table_info(database_rows)') as Array<{ name: string }>).some(
      (column) => column.name === 'file_size'
    )
  )
    db.exec('ALTER TABLE database_rows ADD COLUMN file_size INTEGER NOT NULL DEFAULT -1')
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

  const databaseColumns = db.pragma('table_info(databases)') as Array<{ name: string }>
  const hasViewType = databaseColumns.some((col) => col.name === 'view_type')
  if (!hasViewType) {
    db.exec(`ALTER TABLE databases ADD COLUMN view_type TEXT NOT NULL DEFAULT 'table'`)
    db.exec(`ALTER TABLE databases ADD COLUMN view_config_json TEXT`)
  }
  const refreshedDatabaseColumns = db.pragma('table_info(databases)') as Array<{ name: string }>
  if (!refreshedDatabaseColumns.some((col) => col.name === 'views_json')) {
    db.exec(`ALTER TABLE databases ADD COLUMN views_json TEXT`)
  }
  if (!refreshedDatabaseColumns.some((col) => col.name === 'active_view_id')) {
    db.exec(`ALTER TABLE databases ADD COLUMN active_view_id TEXT`)
  }
  backfillDatabaseViews(db)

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
  views_json: string | null
  active_view_id: string | null
  created_at: number
  updated_at: number
}

interface DatabaseRowRawRow {
  id: string
  database_id: string
  file_name: string
  yaml_data: string
  file_size: number
  file_hash: string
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

const DEFAULT_VIEW_ORDER: DatabaseCustomViewType[] = ['table', 'kanban', 'timeline', 'calendar']

const DEFAULT_VIEW_NAME: Record<DatabaseCustomViewType, string> = {
  table: 'Table',
  kanban: 'Kanban',
  timeline: 'Timeline',
  calendar: 'Calendar'
}

function isCustomViewType(value: unknown): value is DatabaseCustomViewType {
  return value === 'table' || value === 'kanban' || value === 'timeline' || value === 'calendar'
}

function defaultViewConfig<T extends DatabaseCustomViewType>(type: T): DatabaseViewConfigByType[T] {
  switch (type) {
    case 'kanban':
      return { groupColumnId: null } as DatabaseViewConfigByType[T]
    case 'timeline':
      return { dateColumnId: null, zoom: 'week' } as DatabaseViewConfigByType[T]
    case 'calendar':
      return { dateColumnId: null } as DatabaseViewConfigByType[T]
    case 'table':
    default:
      return {} as DatabaseViewConfigByType[T]
  }
}

function mergeLegacyConfig<T extends DatabaseCustomViewType>(
  type: T,
  config: unknown
): DatabaseViewConfigByType[T] {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return defaultViewConfig(type)
  }
  return { ...defaultViewConfig(type), ...config } as DatabaseViewConfigByType[T]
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

function createDefaultViews(
  legacyRecord: StoredViewConfigs,
  createdAt: number,
  activeType: DatabaseViewType,
  initialConfig?: ViewTypeConfig
): { views: DatabaseViewDefinition[]; activeViewId: string } {
  const now = Date.now()
  const timestamp = createdAt || now
  const activeCustomType: DatabaseCustomViewType = isCustomViewType(activeType)
    ? activeType
    : 'table'
  const views = DEFAULT_VIEW_ORDER.map((type) => {
    const configFromInitial =
      initialConfig && initialConfig.type === type ? initialConfig.config : undefined
    return {
      id: crypto.randomUUID(),
      name: DEFAULT_VIEW_NAME[type],
      type,
      config: mergeLegacyConfig(type, configFromInitial ?? legacyRecord[type]),
      createdAt: timestamp,
      updatedAt: timestamp
    }
  })
  return {
    views,
    activeViewId: views.find((view) => view.type === activeCustomType)?.id ?? views[0].id
  }
}

function parseStoredViews(raw: string | null): DatabaseViewDefinition[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const views: DatabaseViewDefinition[] = []
    for (const item of parsed) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue
      const candidate = item as Partial<DatabaseViewDefinition>
      if (
        typeof candidate.id !== 'string' ||
        typeof candidate.name !== 'string' ||
        !isCustomViewType(candidate.type)
      ) {
        continue
      }
      views.push({
        id: candidate.id,
        name: candidate.name.trim() || DEFAULT_VIEW_NAME[candidate.type],
        type: candidate.type,
        config: mergeLegacyConfig(candidate.type, candidate.config),
        createdAt: typeof candidate.createdAt === 'number' ? candidate.createdAt : Date.now(),
        updatedAt: typeof candidate.updatedAt === 'number' ? candidate.updatedAt : Date.now()
      })
    }
    return views
  } catch {
    return []
  }
}

function toViewTypeConfig(view: DatabaseViewDefinition | undefined): ViewTypeConfig | undefined {
  if (!view) return undefined
  return { type: view.type, config: view.config } as ViewTypeConfig
}

function serializeViews(views: DatabaseViewDefinition[]): string {
  return JSON.stringify(views)
}

function backfillDatabaseViews(db: Database.Database): void {
  const rows = db
    .prepare(
      `SELECT id, view_type, view_config_json, views_json, active_view_id, created_at
       FROM databases`
    )
    .all() as Array<{
    id: string
    view_type: string | null
    view_config_json: string | null
    views_json: string | null
    active_view_id: string | null
    created_at: number
  }>

  const update = db.prepare(
    `UPDATE databases
     SET views_json = ?, active_view_id = ?
     WHERE id = ?`
  )
  const tx = db.transaction(() => {
    for (const row of rows) {
      const parsedViews = parseStoredViews(row.views_json)
      const activeStillExists =
        row.active_view_id && parsedViews.some((view) => view.id === row.active_view_id)
      if (parsedViews.length > 0) {
        if (activeStillExists) continue
        update.run(serializeViews(parsedViews), parsedViews[0].id, row.id)
        continue
      }

      const legacyRecord = parseStoredViewConfigs(row.view_config_json)
      const { views, activeViewId } = createDefaultViews(
        legacyRecord,
        row.created_at,
        (row.view_type as DatabaseViewType) ?? 'table'
      )
      update.run(serializeViews(views), activeViewId, row.id)
    }
  })
  tx()
}

function mapDatabaseRow(raw: DatabaseRawRow): DatabaseMeta {
  let views = parseStoredViews(raw.views_json)
  let activeViewId = raw.active_view_id ?? ''
  if (views.length === 0) {
    const generated = createDefaultViews(
      parseStoredViewConfigs(raw.view_config_json),
      raw.created_at,
      (raw.view_type as DatabaseViewType) ?? 'table'
    )
    views = generated.views
    activeViewId = generated.activeViewId
  } else if (!views.some((view) => view.id === activeViewId)) {
    activeViewId = views[0].id
  }
  const activeView = views.find((view) => view.id === activeViewId) ?? views[0]
  return {
    id: raw.id,
    folderPath: raw.folder_path,
    name: raw.name,
    schema: parseSchemaJson(raw.schema_json),
    views,
    activeViewId: activeView?.id ?? activeViewId,
    viewType: activeView?.type ?? 'table',
    viewConfig: toViewTypeConfig(activeView),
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
    fileSize: raw.file_size,
    fileHash: raw.file_hash,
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
  const viewType = isCustomViewType(params.viewType) ? params.viewType : 'table'
  const initialRecord: StoredViewConfigs = {}
  const { views, activeViewId } = createDefaultViews(
    initialRecord,
    now,
    viewType,
    params.viewConfig
  )
  const activeView = views.find((view) => view.id === activeViewId) ?? views[0]
  db.prepare(
    `INSERT INTO databases (
       id, folder_path, name, schema_json, view_type, view_config_json,
       views_json, active_view_id, created_at, updated_at
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    params.folderPath,
    params.name,
    JSON.stringify(schema),
    viewType,
    params.viewConfig && params.viewConfig.type !== 'chart'
      ? JSON.stringify({ [params.viewConfig.type]: params.viewConfig.config })
      : null,
    serializeViews(views),
    activeViewId,
    now,
    now
  )
  return {
    id,
    folderPath: params.folderPath,
    name: params.name,
    schema,
    views,
    activeViewId,
    viewType: activeView.type,
    viewConfig: toViewTypeConfig(activeView),
    createdAt: now,
    updatedAt: now
  }
}

export function hydrateDatabaseRecordFromManifest(
  db: Database.Database,
  folderPath: string,
  manifest: DatabaseManifestV1
): DatabaseMeta {
  const activeView = manifest.views.find((view) => view.id === manifest.activeViewId)
  const viewType = activeView?.type ?? manifest.views[0]?.type ?? 'table'
  const viewConfig = activeView ? JSON.stringify({ [activeView.type]: activeView.config }) : null
  const existingByFolder = getDatabaseByFolderPath(db, folderPath)

  if (existingByFolder) {
    // Preserve the local primary key when the folder is already registered.
    // Existing rows reference this id, and changing it during registry repair can
    // trip immediate foreign-key checks and make `database:getAll` fail entirely.
    db.prepare(
      `UPDATE databases
       SET name = ?, schema_json = ?, view_type = ?, view_config_json = ?,
           views_json = ?, active_view_id = ?, created_at = ?, updated_at = ?
       WHERE folder_path = ?`
    ).run(
      manifest.name,
      JSON.stringify(manifest.schema),
      viewType,
      viewConfig,
      serializeViews(manifest.views),
      manifest.activeViewId,
      manifest.createdAt,
      manifest.updatedAt,
      folderPath
    )
    const updated = getDatabaseByFolderPath(db, folderPath)
    if (!updated) throw new Error('Failed to hydrate database manifest')
    return updated
  }

  db.prepare(
    `INSERT INTO databases (
       id, folder_path, name, schema_json, view_type, view_config_json,
       views_json, active_view_id, created_at, updated_at
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    manifest.id,
    folderPath,
    manifest.name,
    JSON.stringify(manifest.schema),
    viewType,
    viewConfig,
    serializeViews(manifest.views),
    manifest.activeViewId,
    manifest.createdAt,
    manifest.updatedAt
  )
  const inserted = getDatabaseByFolderPath(db, folderPath)
  if (!inserted) throw new Error('Failed to register database manifest')
  return inserted
}

export function getAllDatabases(db: Database.Database): DatabaseMeta[] {
  const rows = db
    .prepare(
      `SELECT id, folder_path, name, schema_json, view_type, view_config_json,
              views_json, active_view_id, created_at, updated_at
       FROM databases
       ORDER BY folder_path ASC`
    )
    .all() as DatabaseRawRow[]
  return rows.map(mapDatabaseRow)
}

export function getDatabaseById(db: Database.Database, databaseId: string): DatabaseMeta | null {
  const row = db
    .prepare(
      `SELECT id, folder_path, name, schema_json, view_type, view_config_json,
              views_json, active_view_id, created_at, updated_at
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
      `SELECT id, folder_path, name, schema_json, view_type, view_config_json,
              views_json, active_view_id, created_at, updated_at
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
  const now = Math.max(Date.now(), (getDatabaseById(db, databaseId)?.updatedAt ?? 0) + 1)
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
    .prepare(
      `SELECT views_json, active_view_id, view_config_json, created_at FROM databases WHERE id = ?`
    )
    .get(databaseId) as
    | {
        views_json: string | null
        active_view_id: string | null
        view_config_json: string | null
        created_at: number
      }
    | undefined
  if (!existing) return null
  const targetType: DatabaseCustomViewType = isCustomViewType(viewType) ? viewType : 'table'
  let views = parseStoredViews(existing.views_json)
  if (views.length === 0) {
    views = createDefaultViews(
      parseStoredViewConfigs(existing.view_config_json),
      existing.created_at,
      targetType
    ).views
  }
  const targetIndex = views.findIndex((view) => view.type === targetType)
  const activeIndex =
    viewConfig && viewConfig.type === targetType
      ? views.findIndex((view) => view.id === existing.active_view_id && view.type === targetType)
      : -1
  const nextActiveIndex = activeIndex >= 0 ? activeIndex : targetIndex >= 0 ? targetIndex : 0
  const now = Math.max(Date.now(), (getDatabaseById(db, databaseId)?.updatedAt ?? 0) + 1)
  if (viewConfig && viewConfig.type !== 'chart' && views[nextActiveIndex]) {
    views[nextActiveIndex] = {
      ...views[nextActiveIndex],
      config: mergeLegacyConfig(views[nextActiveIndex].type, viewConfig.config),
      updatedAt: now
    }
  }
  const activeViewId = views[nextActiveIndex]?.id
  if (!activeViewId) return null
  const result = db
    .prepare(
      `UPDATE databases
       SET view_type = ?, views_json = ?, active_view_id = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(targetType, serializeViews(views), activeViewId, now, databaseId)
  if (result.changes === 0) return null
  return getDatabaseById(db, databaseId)
}

export function setActiveDatabaseView(
  db: Database.Database,
  databaseId: string,
  viewId: string
): DatabaseMeta | null {
  const existing = getDatabaseById(db, databaseId)
  if (!existing) return null
  const activeView = existing.views.find((view) => view.id === viewId)
  if (!activeView) return null
  const now = Math.max(Date.now(), (getDatabaseById(db, databaseId)?.updatedAt ?? 0) + 1)
  const result = db
    .prepare(
      `UPDATE databases
       SET view_type = ?, active_view_id = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(activeView.type, viewId, now, databaseId)
  if (result.changes === 0) return null
  return getDatabaseById(db, databaseId)
}

function nextViewName(views: DatabaseViewDefinition[], type: DatabaseCustomViewType): string {
  const base = DEFAULT_VIEW_NAME[type]
  const used = new Set(views.map((view) => view.name))
  if (!used.has(base)) return base
  for (let i = 2; i < 1000; i++) {
    const candidate = `${base} ${i}`
    if (!used.has(candidate)) return candidate
  }
  return `${base} ${Date.now()}`
}

export function createDatabaseView(
  db: Database.Database,
  databaseId: string,
  type: DatabaseCustomViewType
): DatabaseMeta | null {
  const existing = getDatabaseById(db, databaseId)
  if (!existing) return null
  const now = Math.max(Date.now(), (getDatabaseById(db, databaseId)?.updatedAt ?? 0) + 1)
  const view: DatabaseViewDefinition = {
    id: crypto.randomUUID(),
    name: nextViewName(existing.views, type),
    type,
    config: defaultViewConfig(type),
    createdAt: now,
    updatedAt: now
  }
  const views = [...existing.views, view]
  const result = db
    .prepare(
      `UPDATE databases
       SET view_type = ?, views_json = ?, active_view_id = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(type, serializeViews(views), view.id, now, databaseId)
  if (result.changes === 0) return null
  return getDatabaseById(db, databaseId)
}

export function updateDatabaseView(
  db: Database.Database,
  databaseId: string,
  viewId: string,
  patch: {
    name?: string
    config?: DatabaseViewConfigByType[DatabaseCustomViewType]
  }
): DatabaseMeta | null {
  const existing = getDatabaseById(db, databaseId)
  if (!existing) return null
  const viewIndex = existing.views.findIndex((view) => view.id === viewId)
  if (viewIndex === -1) return null
  const current = existing.views[viewIndex]
  const nextName = patch.name === undefined ? current.name : patch.name.trim()
  if (nextName.length === 0) {
    throw new Error('View name cannot be empty')
  }
  const now = Math.max(Date.now(), (getDatabaseById(db, databaseId)?.updatedAt ?? 0) + 1)
  const nextViews = existing.views.slice()
  nextViews[viewIndex] = {
    ...current,
    name: nextName,
    config:
      patch.config === undefined ? current.config : mergeLegacyConfig(current.type, patch.config),
    updatedAt: now
  }
  const activeView = nextViews.find((view) => view.id === existing.activeViewId) ?? nextViews[0]
  const result = db
    .prepare(
      `UPDATE databases
       SET view_type = ?, views_json = ?, active_view_id = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(activeView.type, serializeViews(nextViews), activeView.id, now, databaseId)
  if (result.changes === 0) return null
  return getDatabaseById(db, databaseId)
}

export function deleteDatabaseView(
  db: Database.Database,
  databaseId: string,
  viewId: string
): DatabaseMeta | null {
  const existing = getDatabaseById(db, databaseId)
  if (!existing) return null
  if (existing.views.length <= 1) {
    throw new Error('Cannot delete the last view')
  }
  const viewIndex = existing.views.findIndex((view) => view.id === viewId)
  if (viewIndex === -1) return null
  const nextViews = existing.views.filter((view) => view.id !== viewId)
  const fallbackIndex = Math.min(viewIndex, nextViews.length - 1)
  const activeView =
    existing.activeViewId === viewId
      ? nextViews[fallbackIndex]
      : (nextViews.find((view) => view.id === existing.activeViewId) ?? nextViews[0])
  const now = Math.max(Date.now(), (getDatabaseById(db, databaseId)?.updatedAt ?? 0) + 1)
  const result = db
    .prepare(
      `UPDATE databases
       SET view_type = ?, views_json = ?, active_view_id = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(activeView.type, serializeViews(nextViews), activeView.id, now, databaseId)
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
      `SELECT id, database_id, file_name, yaml_data, file_size, file_hash, file_mtime, sort_order, created_at, updated_at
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
      `SELECT id, database_id, file_name, yaml_data, file_size, file_hash, file_mtime, sort_order, created_at, updated_at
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
    fileSize?: number
    fileHash?: string
    sortOrder?: number
  }
): DatabaseRow {
  const existing = getRowByFileName(db, params.databaseId, params.fileName)
  const now = Date.now()
  const yamlJson = JSON.stringify(params.yamlData ?? {})

  if (existing) {
    db.prepare(
      `UPDATE database_rows
       SET yaml_data = ?, file_size = ?, file_hash = ?, file_mtime = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      yamlJson,
      params.fileSize ?? -1,
      params.fileHash ?? '',
      params.fileMtime,
      now,
      existing.id
    )
    return {
      ...existing,
      yamlData: { ...params.yamlData },
      fileSize: params.fileSize ?? -1,
      fileHash: params.fileHash ?? '',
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
    `INSERT INTO database_rows (id, database_id, file_name, yaml_data, file_size, file_hash, file_mtime, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    params.databaseId,
    params.fileName,
    yamlJson,
    params.fileSize ?? -1,
    params.fileHash ?? '',
    params.fileMtime,
    sortOrder,
    now,
    now
  )
  return {
    id,
    databaseId: params.databaseId,
    fileName: params.fileName,
    yamlData: { ...params.yamlData },
    fileSize: params.fileSize ?? -1,
    fileHash: params.fileHash ?? '',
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
      `SELECT id, database_id, file_name, yaml_data, file_size, file_hash, file_mtime, sort_order, created_at, updated_at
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
