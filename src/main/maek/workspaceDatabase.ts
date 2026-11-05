// The workspace database ("All notes"): one per workspace, registered at the
// root folder, rows are every note with frontmatter anywhere in the workspace.
// It is a single table: every frontmatter key in use is a column, and keys that
// appear later are added the next time it opens.

import type Database from 'better-sqlite3'
import type { DatabaseColumnSchema, DatabaseColumnType, DatabaseMeta } from '../../shared/types'
import {
  createDatabaseRecord,
  deleteDatabaseRecord,
  deleteDatabaseView,
  getAllDatabases,
  updateDatabaseSchema
} from './databaseDb'
import { writeDatabaseManifestForMeta } from './databaseManifest'
import { isWorkspaceDatabase } from '../../shared/workspaceDatabase'
import { syncDatabaseFromDisk } from './databaseSync'

export const WORKSPACE_DATABASE_NAME = 'All notes'

const MAX_SELECT_OPTIONS = 12
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

const isEmpty = (value: unknown): boolean =>
  value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length)

function isDateRange(value: unknown): boolean {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    ('start' in (value as object) || 'end' in (value as object))
  )
}

function inferColumn(values: unknown[]): Pick<DatabaseColumnSchema, 'type' | 'options'> {
  const present = values.filter((value) => !isEmpty(value))
  if (!present.length) return { type: 'text' }
  const every = (test: (value: unknown) => boolean): boolean => present.every(test)
  if (every((value) => typeof value === 'boolean')) return { type: 'boolean' }
  if (every((value) => typeof value === 'number')) return { type: 'number' }
  if (every((value) => typeof value === 'string' && ISO_DATE.test(value))) return { type: 'date' }
  if (every(isDateRange)) return { type: 'date-range' }
  if (every((value) => Array.isArray(value) && value.every((item) => typeof item === 'string')))
    return { type: 'list' }
  if (every((value) => typeof value === 'string')) {
    const counts = new Map<string, number>()
    for (const value of present as string[]) counts.set(value, (counts.get(value) ?? 0) + 1)
    // A few values repeated across notes (status, type, area) read best as a select.
    if (counts.size <= MAX_SELECT_OPTIONS && counts.size < present.length)
      return {
        type: 'select',
        options: [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([value]) => value)
      }
  }
  // Text also covers keys whose notes disagree on the shape; the cell shows the value as text.
  return { type: 'text' }
}

/**
 * Columns for frontmatter keys that `existing` does not have yet, most used
 * first, appended after the existing columns. Exported for tests.
 */
export function inferWorkspaceColumns(
  rows: Array<{ yamlData: Record<string, unknown> }>,
  existing: DatabaseColumnSchema[] = []
): DatabaseColumnSchema[] {
  const known = new Set(existing.map((column) => column.name))
  const ids = new Set(existing.map((column) => column.id))
  const uses = new Map<string, unknown[]>()
  for (const row of rows)
    for (const [key, value] of Object.entries(row.yamlData)) {
      if (known.has(key)) continue
      const list = uses.get(key) ?? []
      list.push(value)
      uses.set(key, list)
    }
  let order = existing.reduce((max, column) => Math.max(max, column.order + 1), 0)
  const columns: DatabaseColumnSchema[] = []
  const ranked = [...uses.entries()].sort(
    (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])
  )
  for (const [key, values] of ranked) {
    const slug = key.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'key'
    let id = `col-${slug}`
    for (let n = 2; ids.has(id); n++) id = `col-${slug}-${n}`
    ids.add(id)
    const inferred = inferColumn(values)
    columns.push({
      id,
      name: key,
      type: inferred.type as DatabaseColumnType,
      order: order++,
      ...(inferred.options ? { options: inferred.options } : {})
    })
  }
  return columns
}

/**
 * Returns the workspace database, creating it (and its root manifest) if needed.
 * Each call adds columns for new keys and keeps only table views.
 */
export async function ensureWorkspaceDatabase(
  db: Database.Database,
  workspacePath: string
): Promise<DatabaseMeta> {
  const existing = getAllDatabases(db).find(isWorkspaceDatabase)
  const database =
    existing ?? createDatabaseRecord(db, { folderPath: '', name: WORKSPACE_DATABASE_NAME })
  try {
    let current = database
    let changed = !existing

    // One table, no kanban, calendar or timeline.
    for (const view of current.views.filter((view) => view.type !== 'table')) {
      if (!current.views.some((other) => other.type === 'table')) break
      current = deleteDatabaseView(db, current.id, view.id) ?? current
      changed = true
    }

    const rows = await syncDatabaseFromDisk(db, workspacePath, current)
    const added = inferWorkspaceColumns(rows, current.schema)
    if (added.length) {
      current = updateDatabaseSchema(db, current.id, [...current.schema, ...added]) ?? current
      changed = true
    }
    if (changed) await writeDatabaseManifestForMeta(workspacePath, current)
    return current
  } catch (error) {
    // No half-made database: the next open starts over.
    if (!existing) deleteDatabaseRecord(db, database.id)
    throw error
  }
}
