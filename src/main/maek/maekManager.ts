import { existsSync, constants } from 'fs'
import { parseTabSession, TAB_SESSION_VERSION } from '../../shared/tabSession'
import { mkdir, readFile, copyFile } from 'fs/promises'
import { basename, dirname } from 'path'
import type {
  FavoritesData,
  FolderAppearanceData,
  MaekWorkspaceConfig,
  RecentFilesData,
  TabSession
} from '../../shared/types'
import { MAEK_CONFIG_VERSION } from '../../shared/types'
import {
  applyCollapsedHeadingsPatch,
  applyRecentFileOps,
  parseEditorState,
  type CollapsedHeadingsPatch,
  type EditorStateData,
  type RecentFileOp
} from '../../shared/workspaceMetadata'
import { writeFileSafely } from '../fs/safeWrite'
import { workspaceMetadataPath } from '../security/paths'

export const MAEK_FOLDER = '.maek'
export const CONFIG_FILE = 'config.json'
export const TABS_FILE = 'tabs.json'
export const RECENT_FILES_FILE = 'recentFiles.json'
export const FOLDER_APPEARANCE_FILE = 'folder-appearance.json'
export const EDITOR_STATE_FILE = 'editor-state.json'
export const RECENT_FILES_VERSION = 1
export const FOLDER_APPEARANCE_VERSION = 1
export const FAVORITES_FILE = 'favorites.json'
export const FAVORITES_VERSION = 1

// ----------------------------------------------------------------------------
// Metadata writes
//
// Several windows can write the same .maek file. Each file has a queue so a
// read-modify-write never interleaves with another, and every write replaces
// the file atomically (temp file + rename), so a crash never leaves half a
// JSON document that the next load would discard.
// ----------------------------------------------------------------------------

const fileQueues = new Map<string, Promise<unknown>>()

export function withMetadataFileLock<T>(filePath: string, task: () => Promise<T>): Promise<T> {
  const previous = fileQueues.get(filePath) ?? Promise.resolve()
  const next = previous.then(task, task)
  const settled = next.catch(() => {})
  fileQueues.set(filePath, settled)
  void settled.then(() => {
    if (fileQueues.get(filePath) === settled) fileQueues.delete(filePath)
  })
  return next
}

async function writeJsonUnlocked(filePath: string, data: unknown): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true })
  await writeFileSafely(filePath, `${JSON.stringify(data, null, 2)}\n`)
}

/** Replace a metadata JSON file atomically, after any queued write to it. */
export function writeMetadataJson(filePath: string, data: unknown): Promise<void> {
  return withMetadataFileLock(filePath, () => writeJsonUnlocked(filePath, data))
}

async function readJsonOrNull(filePath: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(filePath, 'utf-8'))
  } catch {
    return null
  }
}

/**
 * Read, transform and write a metadata file as one queued step, so updates
 * from different windows are merged instead of the last snapshot winning.
 */
export function updateMetadataJson<T>(
  filePath: string,
  update: (current: unknown) => T
): Promise<T> {
  return withMetadataFileLock(filePath, async () => {
    const next = update(await readJsonOrNull(filePath))
    await writeJsonUnlocked(filePath, next)
    return next
  })
}

/** Get .maek folder path for a workspace */
export function getMaekPath(workspacePath: string): string {
  return workspaceMetadataPath(workspacePath, '')
}

/** Get config.json path for a workspace */
export function getConfigPath(workspacePath: string): string {
  return workspaceMetadataPath(workspacePath, CONFIG_FILE)
}

/** Check if .maek folder exists */
export function maekExists(workspacePath: string): boolean {
  return existsSync(getMaekPath(workspacePath))
}

/** Initialize .maek folder with default config */
export async function initMaek(
  workspacePath: string
): Promise<{ config: MaekWorkspaceConfig; created: boolean }> {
  const maekPath = getMaekPath(workspacePath)
  const configPath = getConfigPath(workspacePath)
  const alreadyExisted = existsSync(maekPath)

  // Create .maek folder if not exists
  if (!alreadyExisted) {
    await mkdir(maekPath, { recursive: true })
  }

  // Check if config exists
  if (existsSync(configPath)) {
    const content = await readFile(configPath, 'utf-8')
    const config = JSON.parse(content) as MaekWorkspaceConfig
    return { config, created: false }
  }

  // Create default config
  const config: MaekWorkspaceConfig = {
    version: MAEK_CONFIG_VERSION,
    name: basename(workspacePath),
    createdAt: Date.now()
  }

  await writeMetadataJson(configPath, config)
  return { config, created: true }
}

/** Read .maek/config.json */
export async function readMaekConfig(workspacePath: string): Promise<MaekWorkspaceConfig | null> {
  const configPath = getConfigPath(workspacePath)
  if (!existsSync(configPath)) {
    return null
  }
  const content = await readFile(configPath, 'utf-8')
  return JSON.parse(content) as MaekWorkspaceConfig
}

/** Write .maek/config.json */
export async function writeMaekConfig(
  workspacePath: string,
  config: MaekWorkspaceConfig
): Promise<void> {
  await writeMetadataJson(getConfigPath(workspacePath), config)
}

/** Save tab session to .maek/tabs.json */
export async function saveTabSession(workspacePath: string, session: TabSession): Promise<void> {
  const parsed = parseTabSession(session)
  if (!parsed) throw new Error('Invalid tab session')
  const target = workspaceMetadataPath(workspacePath, TABS_FILE)
  if (existsSync(target)) {
    const previous: unknown = JSON.parse(await readFile(target, 'utf-8'))
    if (!parseTabSession(previous))
      throw new Error('Refusing to overwrite an unsupported tab session')
    if (
      typeof previous === 'object' &&
      previous &&
      'version' in previous &&
      previous.version !== TAB_SESSION_VERSION
    ) {
      // Older app versions cannot read v7; the first v7 write keeps their copy.
      try {
        await copyFile(target, `${target}.pre-v${TAB_SESSION_VERSION}.bak`, constants.COPYFILE_EXCL)
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error
      }
    }
  }
  await writeMetadataJson(target, parsed)
}

/** Load tab session from .maek/tabs.json */
export async function loadTabSession(workspacePath: string): Promise<TabSession | null> {
  const tabsPath = workspaceMetadataPath(workspacePath, TABS_FILE)
  if (!existsSync(tabsPath)) {
    return null
  }
  try {
    const content = await readFile(tabsPath, 'utf-8')
    return parseTabSession(JSON.parse(content))
  } catch {
    return null
  }
}

/** Save recent files (search recency) to .maek/recentFiles.json */
export async function saveRecentFiles(workspacePath: string, data: RecentFilesData): Promise<void> {
  await writeMetadataJson(workspaceMetadataPath(workspacePath, RECENT_FILES_FILE), data)
}

function parseRecentFiles(parsed: unknown): RecentFilesData | null {
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    (parsed as RecentFilesData).version !== RECENT_FILES_VERSION ||
    typeof (parsed as RecentFilesData).entries !== 'object' ||
    (parsed as RecentFilesData).entries === null
  ) {
    return null
  }
  return parsed as RecentFilesData
}

/**
 * Apply open/remove/clear operations to .maek/recentFiles.json and return the
 * merged result. Windows send operations, never whole snapshots, so an open
 * recorded in one window is not erased by another window's save.
 */
export function applyRecentFilesOps(
  workspacePath: string,
  ops: RecentFileOp[]
): Promise<RecentFilesData> {
  return updateMetadataJson(workspaceMetadataPath(workspacePath, RECENT_FILES_FILE), (current) =>
    applyRecentFileOps(parseRecentFiles(current), ops)
  )
}

/** Load .maek/editor-state.json (per-note editor UI state). */
export async function loadEditorState(workspacePath: string): Promise<EditorStateData | null> {
  return parseEditorState(
    await readJsonOrNull(workspaceMetadataPath(workspacePath, EDITOR_STATE_FILE))
  )
}

/** Merge a collapsed-heading patch into .maek/editor-state.json. */
export function patchEditorState(
  workspacePath: string,
  patch: CollapsedHeadingsPatch
): Promise<EditorStateData> {
  return updateMetadataJson(workspaceMetadataPath(workspacePath, EDITOR_STATE_FILE), (current) =>
    applyCollapsedHeadingsPatch(parseEditorState(current), patch)
  )
}

/** Load recent files from .maek/recentFiles.json */
export async function loadRecentFiles(workspacePath: string): Promise<RecentFilesData | null> {
  const filePath = workspaceMetadataPath(workspacePath, RECENT_FILES_FILE)
  if (!existsSync(filePath)) {
    return null
  }
  try {
    const content = await readFile(filePath, 'utf-8')
    const parsed = JSON.parse(content)
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      typeof parsed.version !== 'number' ||
      parsed.version !== RECENT_FILES_VERSION ||
      typeof parsed.entries !== 'object' ||
      parsed.entries === null
    ) {
      return null
    }
    return parsed as RecentFilesData
  } catch {
    return null
  }
}

/** Save folder appearance metadata to .maek/folder-appearance.json */
export async function saveFolderAppearance(
  workspacePath: string,
  data: FolderAppearanceData
): Promise<void> {
  await writeMetadataJson(workspaceMetadataPath(workspacePath, FOLDER_APPEARANCE_FILE), data)
}

/** Load folder appearance metadata from .maek/folder-appearance.json */
export async function loadFolderAppearance(
  workspacePath: string
): Promise<FolderAppearanceData | null> {
  const filePath = workspaceMetadataPath(workspacePath, FOLDER_APPEARANCE_FILE)
  if (!existsSync(filePath)) {
    return null
  }
  try {
    const content = await readFile(filePath, 'utf-8')
    const parsed = JSON.parse(content)
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      typeof parsed.version !== 'number' ||
      parsed.version !== FOLDER_APPEARANCE_VERSION ||
      typeof parsed.folders !== 'object' ||
      parsed.folders === null
    ) {
      return null
    }
    return parsed as FolderAppearanceData
  } catch {
    return null
  }
}

/** Save sidebar favorites to .maek/favorites.json */
export async function saveFavorites(workspacePath: string, data: FavoritesData): Promise<void> {
  await writeMetadataJson(workspaceMetadataPath(workspacePath, FAVORITES_FILE), data)
}

/** Load sidebar favorites from .maek/favorites.json */
export async function loadFavorites(workspacePath: string): Promise<FavoritesData | null> {
  const filePath = workspaceMetadataPath(workspacePath, FAVORITES_FILE)
  if (!existsSync(filePath)) return null
  try {
    const parsed = JSON.parse(await readFile(filePath, 'utf-8'))
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      parsed.version !== FAVORITES_VERSION ||
      !Array.isArray(parsed.items)
    ) {
      return null
    }
    const items = (parsed.items as unknown[]).filter(
      (item): item is string => typeof item === 'string' && item.length > 0
    )
    return { version: FAVORITES_VERSION, items: Array.from(new Set(items)) }
  } catch {
    return null
  }
}
