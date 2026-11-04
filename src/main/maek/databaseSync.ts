import { DatabaseFileSnapshots, type FileSnapshot } from './fileSnapshots'
import { runDatabaseOperation } from './databaseQueue'
import { createHash } from 'crypto'
import type Database from 'better-sqlite3'
import { existsSync } from 'fs'
import { readdir, readFile, rename, stat, unlink } from 'fs/promises'
import path from 'path'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import {
  composeMarkdownFile,
  patchYamlFields,
  splitMarkdownFile,
  type LineEnding
} from '../../shared/frontmatter'
import type { FileBaseline } from '../../shared/types'
import { createBaseline, writeFileSafely } from '../fs/safeWrite'
import { getExcludeMatcher } from '../fs/excludeMatcher'
import { isSkippedNotePath, listWorkspaceMarkdown } from '../fs/markdownWalk'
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

const MD_EXTENSION = '.md'
const fileSnapshots = new DatabaseFileSnapshots(
  (raw) => parseYamlData(splitMarkdownFile(raw).frontmatterRaw),
  (raw) => splitMarkdownFile(raw).frontmatterRaw !== null
)

/**
 * The workspace database ("All notes") is registered at the root folder. Its rows
 * are every note with a frontmatter block anywhere in the workspace, keyed by
 * workspace-relative path; other databases use the direct children of their folder.
 */
export function isWorkspaceDatabase(database: Pick<DatabaseMeta, 'folderPath'>): boolean {
  return database.folderPath.split('/').filter(Boolean).length === 0
}

/** Workspace-relative note path (forward slashes) when the workspace database covers it. */
function workspaceNotePath(workspacePath: string, absolutePath: string): string | null {
  const relative = path.relative(workspacePath, absolutePath).split(path.sep).join('/')
  if (!relative || relative.startsWith('../') || path.isAbsolute(relative)) return null
  if (isSkippedNotePath(relative)) return null
  if (getExcludeMatcher(workspacePath)(absolutePath, false)) return null
  return relative
}

// ========================================
// Frontmatter parsing / serialization (main-side)
// ========================================

// Split/compose and in-place field patching come from the shared frontmatter
// contract, so a DB edit and an editor edit treat the same file the same way.
export { splitMarkdownFile as splitFrontmatterFile, composeMarkdownFile }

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
  lineEnding: LineEnding
  bodySeparator: string
  bom: string
  yamlData: Record<string, unknown>
  mtimeMs: number
  /** sha256 of the bytes read; same value as `baseline.hash`. */
  hash: string
  /** Disk state read; a patch write is refused if the file changes meanwhile. */
  baseline: FileBaseline
}

/** What a row write leaves on disk, for re-indexing without a re-read. */
interface RowWriteResult {
  mtimeMs: number
  hash: string
  yamlData: Record<string, unknown>
}

async function readMarkdownWithFrontmatter(absolutePath: string): Promise<ReadFileResult | null> {
  try {
    const [bytes, stats] = await Promise.all([readFile(absolutePath), stat(absolutePath)])
    const rawFile = bytes.toString('utf-8')
    const { frontmatterRaw, body, lineEnding, bodySeparator, bom } = splitMarkdownFile(rawFile)
    const baseline = createBaseline(bytes, stats)
    return {
      rawFile,
      hash: baseline.hash,
      bom,
      frontmatterRaw,
      body,
      lineEnding,
      bodySeparator,
      yamlData: parseYamlData(frontmatterRaw),
      mtimeMs: baseline.mtimeMs,
      baseline
    }
  } catch {
    return null
  }
}

/** Write a brand-new row file in the canonical layout. */
async function writeMarkdownWithFrontmatter(
  absolutePath: string,
  yamlData: Record<string, unknown>,
  body: string,
  lineEnding: LineEnding
): Promise<RowWriteResult> {
  const frontmatterRaw = serializeYamlData(yamlData)
  const content = composeMarkdownFile(frontmatterRaw, body, lineEnding)
  // Never replace an existing note: the unique-name pick can race a new file.
  const baseline = await writeFileSafely(absolutePath, content, { createOnly: true })
  return { mtimeMs: baseline.mtimeMs, hash: baseline.hash, yamlData }
}

/**
 * Change some frontmatter fields of an existing row file. Only those YAML
 * pairs change: comments, nested values, quoting, the body and the bytes
 * between the fence and the body stay as they were. `undefined` removes a key.
 */
async function patchRowFrontmatter(
  absolutePath: string,
  current: ReadFileResult,
  updates: Record<string, unknown>
): Promise<RowWriteResult> {
  // An opening fence that never closes is not "no frontmatter": adding a new
  // block above it would leave the broken YAML in the body.
  if (current.frontmatterRaw === null && /^\uFEFF?---(?:\r\n|\n)/.test(current.rawFile)) {
    throw new Error('Invalid row frontmatter boundary. Repair the YAML before editing.')
  }
  const frontmatterRaw = patchYamlFields(current.frontmatterRaw, updates)
  const hasFrontmatter = current.frontmatterRaw !== null
  // A file without frontmatter keeps its BOM in front of the new block.
  const bom = hasFrontmatter ? current.bom : current.rawFile.startsWith('\uFEFF') ? '\uFEFF' : ''
  const content = composeMarkdownFile(
    frontmatterRaw,
    hasFrontmatter ? current.body : current.body.slice(bom.length),
    current.lineEnding,
    hasFrontmatter ? current.bodySeparator : undefined,
    bom
  )
  const baseline = await writeFileSafely(absolutePath, content, { base: current.baseline })
  return {
    mtimeMs: baseline.mtimeMs,
    hash: baseline.hash,
    yamlData: parseYamlData(frontmatterRaw)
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
  const workspaceScope = isWorkspaceDatabase(database)

  if (!existsSync(absoluteFolder)) {
    // Folder was deleted externally; clear all rows for this database.
    deleteRowsNotIn(db, database.id, new Set())
    return []
  }

  let mdFiles: string[]
  try {
    mdFiles = workspaceScope
      ? await listWorkspaceMarkdown(workspacePath)
      : (await readdir(absoluteFolder)).filter((e) => e.toLowerCase().endsWith(MD_EXTENSION))
  } catch (error) {
    throw new Error(
      `Failed to read database folder: ${error instanceof Error ? error.message : String(error)}`
    )
  }

  // Folder databases: every Markdown file is a row. The workspace database:
  // only notes with a frontmatter block.
  const keepSet = new Set<string>(workspaceScope ? [] : mdFiles)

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
        const existing = existingByFileName.get(fileName)
        let parsed: FileSnapshot
        try {
          parsed = await fileSnapshots.get(absolutePath)
        } catch (error) {
          // Across a whole workspace a note changing mid-scan is normal: keep
          // its last row and pick it up on the next sync.
          if (!workspaceScope) throw error
          if (existing) keepSet.add(fileName)
          continue
        }
        if (workspaceScope) {
          if (!parsed.hasFrontmatter) continue
          keepSet.add(fileName)
        }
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
  if (workspaceScope)
    fileSnapshots.retainUnder(
      workspacePath,
      new Set(mdFiles.map((fileName) => path.join(absoluteFolder, fileName)))
    )
  else fileSnapshots.retain(absoluteFolder, keepSet)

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
  const mtime = await patchRowFrontmatter(absolutePath, current, { [columnName]: value })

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

  const mtime = await patchRowFrontmatter(absolutePath, current, { [columnName]: undefined })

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
  // Workspace database rows live in subfolders: the rename keeps the folder.
  const subfolder = path.posix.dirname(row.fileName)
  const currentName = path.posix.basename(row.fileName)
  const inSubfolder = (name: string): string => (subfolder === '.' ? name : `${subfolder}/${name}`)
  let newName = `${sanitized}.md`

  if (newName === currentName) return row

  const absoluteFolder = resolveAbsoluteDatabaseFolder(workspacePath, database.folderPath)
  const rowFolder = subfolder === '.' ? absoluteFolder : path.join(absoluteFolder, subfolder)

  // De-duplicate: if the exact name is taken, append a counter (like pickUniqueFileName).
  const existing = new Set(
    (await readdir(rowFolder).catch(() => [])).filter((e) => e.toLowerCase().endsWith('.md'))
  )
  // Exclude the current file from collision checks.
  existing.delete(currentName)
  if (existing.has(newName)) {
    let counter = 1
    while (existing.has(`${sanitized}-${counter}.md`)) counter++
    newName = `${sanitized}-${counter}.md`
  }
  const newFileName = inSubfolder(newName)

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
    // The workspace database is matched separately (see handleDatabaseFileEvent).
    if (isWorkspaceDatabase(db)) continue
    const relative = db.folderPath.split('/').filter(Boolean).join('/')
    const folderAbs = path.join(workspacePath, relative)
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
 * - The folder database whose folder directly holds the file, and the workspace
 *   database (when it exists and covers the path), are updated (upsert / delete)
 * - Returns the ids of the databases that changed (for renderer notification)
 */
export async function handleDatabaseFileEvent(
  workspacePath: string,
  eventKind: DatabaseWatcherEventKind,
  absolutePath: string
): Promise<string[]> {
  return runDatabaseOperation(workspacePath, async () => {
    if (!absolutePath.toLowerCase().endsWith(MD_EXTENSION)) return []

    const db = await getDatabaseDb(workspacePath)
    const databases = getAllDatabases(db)
    const folderDatabase = findDatabaseForPath(databases, workspacePath, absolutePath)
    const workspaceDatabase = databases.find(isWorkspaceDatabase) ?? null
    const notePath = workspaceDatabase ? workspaceNotePath(workspacePath, absolutePath) : null
    if (!folderDatabase && notePath === null) return []

    const touched: string[] = []
    if (eventKind === 'unlink') {
      if (folderDatabase) {
        handleFileDeletedForDatabase(db, folderDatabase, absolutePath)
        touched.push(folderDatabase.id)
      }
      if (
        workspaceDatabase &&
        notePath !== null &&
        getRowByFileName(db, workspaceDatabase.id, notePath)
      ) {
        deleteRowByFileName(db, workspaceDatabase.id, notePath)
        touched.push(workspaceDatabase.id)
      }
      return touched
    }

    // add / change → re-index the single file
    const parsed = await readMarkdownWithFrontmatter(absolutePath)
    if (!parsed) {
      // File may be unreadable or already gone
      return []
    }
    const indexed = {
      yamlData: parsed.yamlData,
      fileHash: parsed.hash,
      fileMtime: parsed.mtimeMs
    }
    if (folderDatabase) {
      upsertRow(db, {
        databaseId: folderDatabase.id,
        fileName: path.basename(absolutePath),
        ...indexed
      })
      touched.push(folderDatabase.id)
    }
    if (workspaceDatabase && notePath !== null) {
      if (parsed.frontmatterRaw !== null) {
        upsertRow(db, { databaseId: workspaceDatabase.id, fileName: notePath, ...indexed })
        touched.push(workspaceDatabase.id)
      } else if (getRowByFileName(db, workspaceDatabase.id, notePath)) {
        // The note lost its frontmatter: it is no longer a row.
        deleteRowByFileName(db, workspaceDatabase.id, notePath)
        touched.push(workspaceDatabase.id)
      }
    }
    return touched
  })
}
