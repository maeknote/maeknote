import { DatabaseFileSnapshots, type FileSnapshot } from './fileSnapshots'
import { runDatabaseOperation } from './databaseQueue'
import { createHash, randomUUID } from 'crypto'
import type Database from 'better-sqlite3'
import { existsSync } from 'fs'
import { readdir, readFile, rename, stat, unlink, writeFile, realpath, link } from 'fs/promises'
import path from 'path'
import { parse as parseYaml, parseDocument, isMap, stringify as stringifyYaml } from 'yaml'
import type { DatabaseColumnSchema, DatabaseMeta, DatabaseRow } from '../../shared/types'
import {
  deleteRowByFileName,
  deleteRowsNotIn,
  getAllDatabases,
  getDatabaseDb,
  getRowByFileName,
  getRowById,
  getRowsByDatabase,
  shiftSortOrder,
  updateRowFileName,
  upsertRow
} from './databaseDb'

const FRONTMATTER_FENCE = '---'
const MD_EXTENSION = '.md'
const fileSnapshots = new DatabaseFileSnapshots((raw) =>
  parseYamlData(splitFrontmatterFile(raw).frontmatterRaw)
)

// ========================================
// Frontmatter parsing / serialization (main-side)
// ========================================

interface SplitFile {
  frontmatterRaw: string | null
  body: string
  lineEnding: '\n' | '\r\n'
}

function detectLineEnding(raw: string): '\n' | '\r\n' {
  return raw.includes('\r\n') ? '\r\n' : '\n'
}

function trimSingleLeadingBlankLine(raw: string): string {
  if (raw.startsWith('\r\n')) return raw.slice(2)
  if (raw.startsWith('\n')) return raw.slice(1)
  return raw
}

export function splitFrontmatterFile(rawFile: string): SplitFile {
  const lineEnding = detectLineEnding(rawFile)
  const content = rawFile.startsWith('\uFEFF') ? rawFile.slice(1) : rawFile
  if (
    !content.startsWith(`${FRONTMATTER_FENCE}\n`) &&
    !content.startsWith(`${FRONTMATTER_FENCE}\r\n`)
  ) {
    return { frontmatterRaw: null, body: rawFile, lineEnding }
  }
  const match = content.match(/^---(?:\r\n|\n)([\s\S]*?)(?:\r\n|\n)---(?:(?:\r\n|\n)([\s\S]*))?$/)
  if (!match) return { frontmatterRaw: null, body: rawFile, lineEnding }
  return {
    frontmatterRaw: match[1] ?? '',
    body: trimSingleLeadingBlankLine(match[2] ?? ''),
    lineEnding
  }
}

export function composeMarkdownFile(
  frontmatterRaw: string | null,
  body: string,
  lineEnding: '\n' | '\r\n' = '\n'
): string {
  if (frontmatterRaw === null) return body
  const normalizedBody = body.replace(/^\r?\n+/, '')
  const block = `${FRONTMATTER_FENCE}${lineEnding}${frontmatterRaw}${lineEnding}${FRONTMATTER_FENCE}`
  if (!normalizedBody) return block
  return `${block}${lineEnding}${lineEnding}${normalizedBody}`
}

/** Parse YAML frontmatter text into a flat key/value map (best-effort). */
export function parseYamlData(frontmatterRaw: string | null): Record<string, unknown> {
  if (!frontmatterRaw || frontmatterRaw.trim() === '') return {}
  try {
    const parsed = parseYaml(frontmatterRaw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {}
    }
    return parsed as Record<string, unknown>
  } catch {
    return {}
  }
}

/** Serialize an object back into YAML text for frontmatter. */
export function serializeYamlData(data: Record<string, unknown>): string {
  // Strip trailing newline so composeMarkdownFile adds fences cleanly.
  return stringifyYaml(data).replace(/\n$/, '')
}

// ========================================
// Low-level file helpers
// ========================================

interface ReadFileResult {
  rawFile: string
  frontmatterRaw: string | null
  body: string
  lineEnding: '\n' | '\r\n'
  yamlData: Record<string, unknown>
  mtimeMs: number
  hash: string
}

async function readMarkdownWithFrontmatter(absolutePath: string): Promise<ReadFileResult | null> {
  try {
    const [content, stats] = await Promise.all([
      readFile(absolutePath, 'utf-8'),
      stat(absolutePath)
    ])
    const { frontmatterRaw, body, lineEnding } = splitFrontmatterFile(content)
    return {
      rawFile: content,
      hash: createHash('sha256').update(content).digest('hex'),
      frontmatterRaw,
      body,
      lineEnding,
      yamlData: parseYamlData(frontmatterRaw),
      mtimeMs: Math.floor(stats.mtimeMs)
    }
  } catch {
    return null
  }
}

async function writeMarkdownWithFrontmatter(
  absolutePath: string,
  yamlData: Record<string, unknown>,
  body: string,
  lineEnding: '\n' | '\r\n',
  expectedHash?: string,
  source?: ReadFileResult
): Promise<{ mtimeMs: number; hash: string; yamlData: Record<string, unknown> }> {
  const frontmatterRaw = serializeYamlData(yamlData)
  if (source && /^\uFEFF?---(?:\r\n|\n)/.test(source.rawFile) && source.frontmatterRaw === null)
    throw new Error('Invalid row frontmatter boundary')
  let content = composeMarkdownFile(frontmatterRaw, body, lineEnding)
  if (source?.frontmatterRaw === null) {
    const bom = source.rawFile.startsWith('\uFEFF') ? '\uFEFF' : ''
    content = `${bom}---${lineEnding}${frontmatterRaw}${lineEnding}---${lineEnding}${lineEnding}${source.rawFile.slice(bom.length)}`
  }
  if (source?.frontmatterRaw !== null && source?.frontmatterRaw !== undefined) {
    const document = parseDocument(source.frontmatterRaw)
    if (document.errors.length || (document.contents && !isMap(document.contents)))
      throw new Error('Invalid row frontmatter. Repair the YAML before editing.')
    for (const key of Object.keys(source.yamlData))
      if (!Object.prototype.hasOwnProperty.call(yamlData, key)) document.delete(key)
    for (const [key, value] of Object.entries(yamlData))
      if (JSON.stringify(source.yamlData[key]) !== JSON.stringify(value)) document.set(key, value)
    const originalFence = /^\uFEFF?---(?:\r\n|\n)[\s\S]*?(?:\r\n|\n)---/.exec(source.rawFile)
    if (!originalFence) throw new Error('Invalid frontmatter boundary')
    const yaml = document.toString().replace(/\n$/, '').replace(/\r?\n/g, lineEnding)
    const bom = source.rawFile.startsWith('\uFEFF') ? '\uFEFF' : ''
    content = `${bom}---${lineEnding}${yaml}${lineEnding}---${source.rawFile.slice(originalFence[0].length)}`
  }
  const writtenFrontmatter = splitFrontmatterFile(content).frontmatterRaw
  if (writtenFrontmatter !== null && parseDocument(writtenFrontmatter).errors.length)
    throw new Error('The row update would produce invalid YAML')
  if (expectedHash === undefined) {
    const temporary = path.join(path.dirname(absolutePath), `.${randomUUID()}.maek-tmp`)
    try {
      await writeFile(temporary, content, { encoding: 'utf8', flag: 'wx' })
      await link(temporary, absolutePath)
    } finally {
      await unlink(temporary).catch(() => undefined)
    }
  } else {
    const target = await realpath(absolutePath)
    const temporary = path.join(path.dirname(target), `.${randomUUID()}.maek-tmp`)
    try {
      const info = await stat(target)
      await writeFile(temporary, content, { encoding: 'utf8', flag: 'wx', mode: info.mode })
      const current = await readFile(target)
      if (createHash('sha256').update(current).digest('hex') !== expectedHash)
        throw new Error('Row changed during save. Refresh before saving.')
      await rename(temporary, target)
    } finally {
      await unlink(temporary).catch(() => undefined)
    }
  }
  const stats = await stat(absolutePath)
  return {
    mtimeMs: Math.floor(stats.mtimeMs),
    hash: createHash('sha256').update(content).digest('hex'),
    yamlData: parseYamlData(writtenFrontmatter)
  }
}

function resolveAbsoluteDatabaseFolder(workspacePath: string, folderPath: string): string {
  return path.join(workspacePath, folderPath)
}

function defaultValueForColumn(column: DatabaseColumnSchema): unknown {
  switch (column.type) {
    case 'boolean':
      return false
    case 'number':
      return null
    case 'list':
    case 'multi-select':
      return []
    case 'date-range':
      return { start: null, end: null }
    default:
      return ''
  }
}

function sanitizeBaseName(name: string): string {
  const trimmed = name
    .trim()
    .replace(/[\\/:*?"<>|]/g, '-')
    .slice(0, 240)
  return trimmed.length > 0 ? trimmed : 'Untitled'
}

/** Pick a unique .md filename in the given folder, using "Base.md", "Base-1.md", etc. */
async function pickUniqueFileName(absoluteFolder: string, base: string): Promise<string> {
  const existing = new Set(
    (await readdir(absoluteFolder).catch(() => [])).filter((e) =>
      e.toLowerCase().endsWith(MD_EXTENSION)
    )
  )
  const sanitized = sanitizeBaseName(base)
  let fileName = `${sanitized}.md`
  let counter = 1
  while (existing.has(fileName)) {
    fileName = `${sanitized}-${counter}.md`
    counter += 1
  }
  return fileName
}

// ========================================
// Sync (file fingerprint and content hash reconciliation)
// ========================================

/**
 * Reconcile `database_rows` against the actual markdown files in the database folder.
 *
 * Strategy:
 * 1. Read the folder listing.
 * 2. Read stable file fingerprints with at most eight concurrent workers.
 * 3. Reuse parsed snapshots and reconcile changed content hashes in one transaction.
 * 4. Delete rows whose files are gone from disk.
 * 5. Return the freshly synced rows.
 */
export async function syncDatabaseFromDisk(
  db: Database.Database,
  workspacePath: string,
  database: DatabaseMeta
): Promise<DatabaseRow[]> {
  const absoluteFolder = resolveAbsoluteDatabaseFolder(workspacePath, database.folderPath)

  if (!existsSync(absoluteFolder)) {
    // Folder was deleted externally; clear all rows for this database.
    deleteRowsNotIn(db, database.id, new Set())
    return []
  }

  let entries: string[] = []
  try {
    entries = await readdir(absoluteFolder)
  } catch (error) {
    throw new Error(
      `Failed to read database folder: ${error instanceof Error ? error.message : String(error)}`
    )
  }

  const mdFiles = entries.filter((e) => e.toLowerCase().endsWith(MD_EXTENSION))
  const keepSet = new Set<string>(mdFiles)

  // Index existing rows by file_name for O(1) lookup.
  const existingRows = getRowsByDatabase(db, database.id)
  const existingByFileName = new Map<string, DatabaseRow>()
  for (const row of existingRows) existingByFileName.set(row.fileName, row)

  const changes: Array<{ fileName: string; parsed: FileSnapshot }> = []
  let cursor = 0
  await Promise.all(
    Array.from({ length: Math.min(8, mdFiles.length) }, async () => {
      while (cursor < mdFiles.length) {
        const fileName = mdFiles[cursor++]
        const absolutePath = path.join(absoluteFolder, fileName)
        const parsed = await fileSnapshots.get(absolutePath)
        const existing = existingByFileName.get(fileName)
        if (existing?.fileHash !== parsed.hash || existing.fileMtime !== parsed.mtimeMs) {
          changes.push({ fileName, parsed })
        }
      }
    })
  )
  db.transaction(() => {
    for (const { fileName, parsed } of changes)
      upsertRow(db, {
        databaseId: database.id,
        fileName,
        yamlData: parsed.yamlData,
        fileHash: parsed.hash,
        fileMtime: parsed.mtimeMs
      })
    deleteRowsNotIn(db, database.id, keepSet)
  })()
  fileSnapshots.retain(absoluteFolder, keepSet)

  return getRowsByDatabase(db, database.id)
}

// ========================================
// Row create / update / delete
// ========================================

/** Create a new markdown row file with default frontmatter derived from the schema. */
export async function createRowFile(
  db: Database.Database,
  workspacePath: string,
  database: DatabaseMeta,
  initialValues?: Record<string, unknown>
): Promise<DatabaseRow> {
  const absoluteFolder = resolveAbsoluteDatabaseFolder(workspacePath, database.folderPath)

  // Build default frontmatter from schema.
  const yamlData: Record<string, unknown> = {}
  for (const column of [...database.schema].sort((a, b) => a.order - b.order)) {
    if (initialValues && Object.prototype.hasOwnProperty.call(initialValues, column.name)) {
      yamlData[column.name] = initialValues[column.name]
    } else {
      yamlData[column.name] = defaultValueForColumn(column)
    }
  }

  // Pick a unique file name using the Untitled pattern.
  const fileName = await pickUniqueFileName(absoluteFolder, 'Untitled')

  const absolutePath = path.join(absoluteFolder, fileName)
  const mtime = await writeMarkdownWithFrontmatter(absolutePath, yamlData, '', '\n')

  return upsertRow(db, {
    databaseId: database.id,
    fileName,
    yamlData,
    fileHash: mtime.hash,
    fileMtime: mtime.mtimeMs
  })
}

/**
 * Update one frontmatter value inside a row's markdown file, then re-index it.
 * The markdown file remains the source of truth.
 */
export async function updateRowCell(
  db: Database.Database,
  workspacePath: string,
  database: DatabaseMeta,
  rowId: string,
  columnName: string,
  value: unknown,
  expectedRowHash?: string
): Promise<DatabaseRow> {
  const rows = getRowsByDatabase(db, database.id)
  const target = rows.find((r) => r.id === rowId)
  if (!target) {
    throw new Error(`Row not found: ${rowId}`)
  }

  const absoluteFolder = resolveAbsoluteDatabaseFolder(workspacePath, database.folderPath)
  const absolutePath = path.join(absoluteFolder, target.fileName)

  const current = await readMarkdownWithFrontmatter(absolutePath)
  if (!current) {
    throw new Error(`Failed to read row file: ${target.fileName}`)
  }

  if (current.hash !== (expectedRowHash ?? target.fileHash))
    throw new Error('Row changed on disk. Refresh before saving.')
  const nextYamlData: Record<string, unknown> = { ...current.yamlData, [columnName]: value }
  const mtime = await writeMarkdownWithFrontmatter(
    absolutePath,
    nextYamlData,
    current.body,
    current.lineEnding,
    current.hash,
    current
  )

  return upsertRow(db, {
    databaseId: database.id,
    fileName: target.fileName,
    yamlData: mtime.yamlData,
    fileHash: mtime.hash,
    fileMtime: mtime.mtimeMs
  })
}

/** Remove a single yaml field from a row's frontmatter and reindex. Used when
 *  the kanban drop target is the No Value lane: the user expects the select
 *  property to disappear entirely, not stay around as an empty string. */
export async function removeRowCell(
  db: Database.Database,
  workspacePath: string,
  database: DatabaseMeta,
  rowId: string,
  columnName: string,
  expectedRowHash?: string
): Promise<DatabaseRow> {
  const rows = getRowsByDatabase(db, database.id)
  const target = rows.find((r) => r.id === rowId)
  if (!target) {
    throw new Error(`Row not found: ${rowId}`)
  }

  const absoluteFolder = resolveAbsoluteDatabaseFolder(workspacePath, database.folderPath)
  const absolutePath = path.join(absoluteFolder, target.fileName)

  const current = await readMarkdownWithFrontmatter(absolutePath)
  if (!current) {
    throw new Error(`Failed to read row file: ${target.fileName}`)
  }

  if (current.hash !== (expectedRowHash ?? target.fileHash))
    throw new Error('Row changed on disk. Refresh before saving.')
  if (!(columnName in current.yamlData)) {
    return target
  }

  const nextYamlData: Record<string, unknown> = { ...current.yamlData }
  delete nextYamlData[columnName]

  const mtime = await writeMarkdownWithFrontmatter(
    absolutePath,
    nextYamlData,
    current.body,
    current.lineEnding,
    current.hash,
    current
  )

  return upsertRow(db, {
    databaseId: database.id,
    fileName: target.fileName,
    yamlData: mtime.yamlData,
    fileHash: mtime.hash,
    fileMtime: mtime.mtimeMs
  })
}

/** Delete the markdown file for a row and clear it from SQLite. */
export async function deleteRowFile(
  db: Database.Database,
  workspacePath: string,
  database: DatabaseMeta,
  rowId: string,
  expectedRowHash?: string
): Promise<void> {
  const target = getRowsByDatabase(db, database.id).find((r) => r.id === rowId)
  if (!target) return

  const absoluteFolder = resolveAbsoluteDatabaseFolder(workspacePath, database.folderPath)
  const absolutePath = path.join(absoluteFolder, target.fileName)
  const bytes = await readFile(absolutePath)
  if (createHash('sha256').update(bytes).digest('hex') !== (expectedRowHash ?? target.fileHash))
    throw new Error('Row changed on disk. Refresh before deleting.')
  try {
    await unlink(absolutePath)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  deleteRowByFileName(db, database.id, target.fileName)
}

/** Create a new row file inserted above or below a reference row. */
export async function createRowFileAtPosition(
  db: Database.Database,
  workspacePath: string,
  database: DatabaseMeta,
  referenceRowId: string,
  position: 'above' | 'below'
): Promise<DatabaseRow> {
  const refRow = getRowById(db, referenceRowId)
  if (!refRow) throw new Error(`Reference row not found: ${referenceRowId}`)

  const targetOrder = position === 'above' ? refRow.sortOrder : refRow.sortOrder + 1

  const absoluteFolder = resolveAbsoluteDatabaseFolder(workspacePath, database.folderPath)

  // Build default frontmatter from schema.
  const yamlData: Record<string, unknown> = {}
  for (const column of [...database.schema].sort((a, b) => a.order - b.order)) {
    yamlData[column.name] = defaultValueForColumn(column)
  }

  // Write file to disk first — only shift sort_order after the write succeeds,
  // so a disk failure doesn't leave a gap in the ordering.
  const fileName = await pickUniqueFileName(absoluteFolder, 'Untitled')
  const absolutePath = path.join(absoluteFolder, fileName)
  const mtime = await writeMarkdownWithFrontmatter(absolutePath, yamlData, '', '\n')

  shiftSortOrder(db, database.id, targetOrder)

  return upsertRow(db, {
    databaseId: database.id,
    fileName,
    yamlData,
    fileHash: mtime.hash,
    fileMtime: mtime.mtimeMs,
    sortOrder: targetOrder
  })
}

/** Rename a row's markdown file on disk and update SQLite. */
export async function renameRowFile(
  db: Database.Database,
  workspacePath: string,
  database: DatabaseMeta,
  rowId: string,
  newTitle: string,
  expectedRowHash?: string
): Promise<DatabaseRow> {
  const row = getRowById(db, rowId)
  if (!row) throw new Error(`Row not found: ${rowId}`)

  if (row.databaseId !== database.id) throw new Error('Row belongs to a different database')
  const observedPath = path.join(workspacePath, database.folderPath, row.fileName)
  if (
    createHash('sha256')
      .update(await readFile(observedPath))
      .digest('hex') !== (expectedRowHash ?? row.fileHash)
  )
    throw new Error('Row changed on disk. Refresh before renaming.')
  const sanitized = sanitizeBaseName(newTitle)
  let newFileName = `${sanitized}.md`

  if (newFileName === row.fileName) return row

  const absoluteFolder = resolveAbsoluteDatabaseFolder(workspacePath, database.folderPath)

  // De-duplicate: if the exact name is taken, append a counter (like pickUniqueFileName).
  const existing = new Set(
    (await readdir(absoluteFolder).catch(() => [])).filter((e) => e.toLowerCase().endsWith('.md'))
  )
  // Exclude the current file from collision checks.
  existing.delete(row.fileName)
  if (existing.has(newFileName)) {
    let counter = 1
    while (existing.has(`${sanitized}-${counter}.md`)) counter++
    newFileName = `${sanitized}-${counter}.md`
  }

  const oldAbsolutePath = path.join(absoluteFolder, row.fileName)
  const newAbsolutePath = path.join(absoluteFolder, newFileName)
  await rename(oldAbsolutePath, newAbsolutePath)

  const updated = updateRowFileName(db, rowId, newFileName)
  if (!updated) {
    // Rollback disk rename on SQLite failure.
    await rename(newAbsolutePath, oldAbsolutePath)
    throw new Error('Failed to update row in database')
  }
  return updated
}

/** Re-read a single file into SQLite (used by the file watcher for in-session updates). */
export async function reindexSingleFile(
  db: Database.Database,
  database: DatabaseMeta,
  absolutePath: string
): Promise<DatabaseRow | null> {
  const fileName = path.basename(absolutePath)
  if (!fileName.toLowerCase().endsWith(MD_EXTENSION)) return null
  const parsed = await readMarkdownWithFrontmatter(absolutePath)
  if (!parsed) return null
  return upsertRow(db, {
    databaseId: database.id,
    fileName,
    yamlData: parsed.yamlData,
    fileHash: parsed.hash,
    fileMtime: parsed.mtimeMs
  })
}

/** Remove a row when its file is deleted on disk. */
export function handleFileDeletedForDatabase(
  db: Database.Database,
  database: DatabaseMeta,
  absolutePath: string
): void {
  const fileName = path.basename(absolutePath)
  const existing = getRowByFileName(db, database.id, fileName)
  if (existing) {
    deleteRowByFileName(db, database.id, fileName)
  }
}

// ========================================
// File watcher bridge
// ========================================

/**
 * Find the database whose folder is an ancestor of the given absolute path.
 * Returns null if the path does not belong to any registered database folder.
 */
export function findDatabaseForPath(
  databases: DatabaseMeta[],
  workspacePath: string,
  absolutePath: string
): DatabaseMeta | null {
  for (const db of databases) {
    const relative = db.folderPath.split('/').filter(Boolean).join('/')
    const folderAbs = relative ? path.join(workspacePath, relative) : workspacePath
    if (absolutePath === folderAbs) return null // folder itself — ignore
    if (absolutePath.startsWith(`${folderAbs}${path.sep}`)) {
      // Only direct children count as rows. Nested folders inside a DB folder are ignored.
      const remainder = absolutePath.slice(folderAbs.length + 1)
      if (!remainder.includes(path.sep)) return db
      return null
    }
  }
  return null
}

export type DatabaseWatcherEventKind = 'add' | 'change' | 'unlink'

/**
 * Handle a single file watcher event for the database layer.
 *
 * - Looks up whether the path belongs to a registered database folder
 * - Updates the SQLite index accordingly (upsert / delete)
 * - Returns the database id that was touched (for renderer notification), or null
 */
export async function handleDatabaseFileEvent(
  workspacePath: string,
  eventKind: DatabaseWatcherEventKind,
  absolutePath: string
): Promise<string | null> {
  return runDatabaseOperation(workspacePath, async () => {
    if (!absolutePath.toLowerCase().endsWith(MD_EXTENSION)) return null

    const db = await getDatabaseDb(workspacePath)
    const databases = getAllDatabases(db)
    const target = findDatabaseForPath(databases, workspacePath, absolutePath)
    if (!target) return null

    if (eventKind === 'unlink') {
      handleFileDeletedForDatabase(db, target, absolutePath)
      return target.id
    }

    // add / change → re-index the single file
    const parsed = await readMarkdownWithFrontmatter(absolutePath)
    if (!parsed) {
      // File may be unreadable or already gone
      return null
    }
    upsertRow(db, {
      databaseId: target.id,
      fileName: path.basename(absolutePath),
      yamlData: parsed.yamlData,
      fileHash: parsed.hash,
      fileMtime: parsed.mtimeMs
    })
    return target.id
  })
}
