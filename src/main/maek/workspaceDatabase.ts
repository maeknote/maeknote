// The workspace database ("All notes"): one per workspace, registered at the
// root folder, rows are every note with frontmatter anywhere in the workspace.
// It is created the first time it is opened, with columns guessed from the
// keys the notes use most.

import type Database from 'better-sqlite3'
import type { DatabaseColumnSchema, DatabaseColumnType, DatabaseMeta } from '../../shared/types'
import {
  createDatabaseRecord,
  deleteDatabaseRecord,
  getAllDatabases,
  updateDatabaseSchema
} from './databaseDb'
import { writeDatabaseManifestForMeta } from './databaseManifest'
import { isWorkspaceDatabase, syncDatabaseFromDisk } from './databaseSync'

export const WORKSPACE_DATABASE_NAME = 'All notes'

/** Columns created up front; more can be added from the table. */
const MAX_INITIAL_COLUMNS = 6
/** A key must appear in this many notes to become a column. */
const MIN_KEY_USES = 2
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

function inferColumn(values: unknown[]): Pick<DatabaseColumnSchema, 'type' | 'options'> | null {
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
    return { type: 'text' }
  }
  // Mixed or nested values: leave the key out rather than guess a lossy type.
  return null
}

/** Columns for the most used frontmatter keys. Exported for tests. */
export function inferWorkspaceColumns(
  rows: Array<{ yamlData: Record<string, unknown> }>
): DatabaseColumnSchema[] {
  const uses = new Map<string, unknown[]>()
  for (const row of rows)
    for (const [key, value] of Object.entries(row.yamlData)) {
      const list = uses.get(key) ?? []
      list.push(value)
      uses.set(key, list)
    }
  const columns: DatabaseColumnSchema[] = []
  const ranked = [...uses.entries()]
    .filter(([, values]) => values.length >= MIN_KEY_USES)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
  for (const [key, values] of ranked) {
    if (columns.length >= MAX_INITIAL_COLUMNS) break
    const inferred = inferColumn(values)
    if (!inferred) continue
    columns.push({
      id: `col-${columns.length + 1}-${key.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      name: key,
      type: inferred.type as DatabaseColumnType,
      order: columns.length,
      ...(inferred.options ? { options: inferred.options } : {})
    })
  }
  return columns
}

/** Returns the workspace database, creating it (and its root manifest) if needed. */
export async function ensureWorkspaceDatabase(
  db: Database.Database,
  workspacePath: string
): Promise<DatabaseMeta> {
  const existing = getAllDatabases(db).find(isWorkspaceDatabase)
  if (existing) return existing
  const created = createDatabaseRecord(db, { folderPath: '', name: WORKSPACE_DATABASE_NAME })
  try {
    const rows = await syncDatabaseFromDisk(db, workspacePath, created)
    const database = updateDatabaseSchema(db, created.id, inferWorkspaceColumns(rows)) ?? created
    await writeDatabaseManifestForMeta(workspacePath, database)
    return database
  } catch (error) {
    // No half-made database: the next open starts over.
    deleteDatabaseRecord(db, created.id)
    throw error
  }
}
