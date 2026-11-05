import { workspaceDocumentPath } from '../security/paths'
import { createDirectoryGuard, resolveDirentKind } from '../fs/direntKind'
import { getExcludeMatcher } from '../fs/excludeMatcher'
import { readExplorerSettings, isHiddenWorkspacePath } from '../fs/explorerSettings'
import { readDirectoryIndexed } from '../fs/directoryIndex'
import { existsSync, type Dirent } from 'fs'
import { readFile } from 'fs/promises'
import path from 'path'
import type { DatabaseColumnSchema, DatabaseMeta, DatabaseViewDefinition } from '../../shared/types'
import { HEAVY_DIRECTORY_NAMES } from '../fs/ignorePatterns'
import { writeFileSafely } from '../fs/safeWrite'

export const DATABASE_MANIFEST_FILE = '.maek-database.json'

export interface DatabaseManifestV1 {
  version: 1
  type: 'database'
  id: string
  name: string
  schema: DatabaseColumnSchema[]
  views: DatabaseViewDefinition[]
  activeViewId: string
  createdAt: number
  updatedAt: number
}

// Workspace settings folders are excluded here (unlike the file-tree scanner,
// which surfaces them as managed nodes) because they never hold user databases.
const IGNORED_SCAN_DIRS = new Set<string>([...HEAVY_DIRECTORY_NAMES, '.maek', '.codex', '.claude'])

const COLUMN_TYPES = new Set([
  'text',
  'number',
  'boolean',
  'date',
  'date-range',
  'select',
  'multi-select',
  'list'
])
const VIEW_TYPES = new Set(['table', 'kanban', 'timeline', 'calendar'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function validateSchema(value: unknown): DatabaseColumnSchema[] | null {
  if (!Array.isArray(value)) return null
  for (const column of value) {
    if (!isRecord(column)) return null
    if (!isString(column.id) || !isString(column.name) || !isString(column.type)) return null
    if (!COLUMN_TYPES.has(column.type)) return null
    if (!isNumber(column.order)) return null
  }
  return value as DatabaseColumnSchema[]
}

function validateViews(value: unknown): DatabaseViewDefinition[] | null {
  if (!Array.isArray(value) || value.length === 0) return null
  for (const view of value) {
    if (!isRecord(view)) return null
    if (!isString(view.id) || !isString(view.name) || !isString(view.type)) return null
    if (!VIEW_TYPES.has(view.type)) return null
    if (!isRecord(view.config)) return null
    if (!isNumber(view.createdAt) || !isNumber(view.updatedAt)) return null
  }
  return value as DatabaseViewDefinition[]
}

export function validateDatabaseManifest(value: unknown): DatabaseManifestV1 | null {
  if (!isRecord(value)) return null
  if (value.version !== 1 || value.type !== 'database') return null
  if (!isString(value.id) || !isString(value.name) || !isString(value.activeViewId)) return null
  if (!isNumber(value.createdAt) || !isNumber(value.updatedAt)) return null

  const schema = validateSchema(value.schema)
  const views = validateViews(value.views)
  if (!schema || !views) return null
  if (!views.some((view) => view.id === value.activeViewId)) return null

  return {
    version: 1,
    type: 'database',
    id: value.id,
    name: value.name,
    schema,
    views,
    activeViewId: value.activeViewId,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt
  }
}

export function databaseMetaToManifest(meta: DatabaseMeta): DatabaseManifestV1 {
  return {
    version: 1,
    type: 'database',
    id: meta.id,
    name: meta.name,
    schema: meta.schema,
    views: meta.views,
    activeViewId: meta.activeViewId,
    createdAt: meta.createdAt,
    updatedAt: meta.updatedAt
  }
}

export async function readDatabaseManifest(folderPath: string): Promise<DatabaseManifestV1 | null> {
  try {
    const raw = await readFile(
      workspaceDocumentPath(folderPath, path.join(folderPath, DATABASE_MANIFEST_FILE)),
      'utf-8'
    )
    return validateDatabaseManifest(JSON.parse(raw))
  } catch {
    return null
  }
}

export async function writeDatabaseManifest(
  folderPath: string,
  manifest: DatabaseManifestV1
): Promise<void> {
  await writeFileSafely(
    workspaceDocumentPath(folderPath, path.join(folderPath, DATABASE_MANIFEST_FILE)),
    `${JSON.stringify(manifest, null, 2)}\n`
  )
}

export async function writeDatabaseManifestForMeta(
  workspacePath: string,
  meta: DatabaseMeta
): Promise<void> {
  const relative = meta.folderPath.split('/').filter(Boolean).join(path.sep)
  const folderPath = relative ? path.join(workspacePath, relative) : workspacePath
  if (!existsSync(folderPath)) throw new Error('Database folder no longer exists')
  workspaceDocumentPath(workspacePath, folderPath)
  await writeDatabaseManifest(folderPath, databaseMetaToManifest(meta))
}

export async function findDatabaseManifestFolders(workspacePath: string): Promise<string[]> {
  const folders: string[] = []
  const pending = [workspacePath]
  const mayEnter = await createDirectoryGuard(workspacePath)
  const excluded = getExcludeMatcher(workspacePath)
  const settings = readExplorerSettings(workspacePath)
  const shown = new Set(settings.shownHiddenPaths)

  while (pending.length > 0) {
    const current = pending.pop()!
    if (!(await mayEnter(current))) continue
    let entries: Dirent[]
    try {
      entries = await readDirectoryIndexed(current)
    } catch {
      continue
    }

    if (entries.some((entry) => entry.isFile() && entry.name === DATABASE_MANIFEST_FILE)) {
      folders.push(current)
    }

    for (const entry of entries) {
      const resolved = await resolveDirentKind(current, entry)
      if (resolved?.kind !== 'dir') continue
      if (IGNORED_SCAN_DIRS.has(entry.name)) continue
      const fullPath = path.join(current, entry.name)
      if (excluded(fullPath, true)) continue
      if (!settings.showHiddenFiles && isHiddenWorkspacePath(workspacePath, fullPath, shown))
        continue
      pending.push(fullPath)
    }
  }

  folders.sort((a, b) => a.localeCompare(b))
  return folders
}
