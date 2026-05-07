import { existsSync } from 'fs'
import { mkdir, readFile, writeFile } from 'fs/promises'
import { join, basename } from 'path'
import type {
  FolderAppearanceData,
  MaekWorkspaceConfig,
  RecentFilesData,
  TabSession
} from '../../shared/types'
import { MAEK_CONFIG_VERSION } from '../../shared/types'

export const MAEK_FOLDER = '.maek'
export const CONFIG_FILE = 'config.json'
export const TABS_FILE = 'tabs.json'
export const RECENT_FILES_FILE = 'recentFiles.json'
export const FOLDER_APPEARANCE_FILE = 'folder-appearance.json'
export const RECENT_FILES_VERSION = 1
export const FOLDER_APPEARANCE_VERSION = 1

/** Get .maek folder path for a workspace */
export function getMaekPath(workspacePath: string): string {
  return join(workspacePath, MAEK_FOLDER)
}

/** Get config.json path for a workspace */
export function getConfigPath(workspacePath: string): string {
  return join(workspacePath, MAEK_FOLDER, CONFIG_FILE)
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

  await writeFile(configPath, JSON.stringify(config, null, 2), 'utf-8')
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
  const configPath = getConfigPath(workspacePath)
  await writeFile(configPath, JSON.stringify(config, null, 2), 'utf-8')
}

/** Save tab session to .maek/tabs.json */
export async function saveTabSession(workspacePath: string, session: TabSession): Promise<void> {
  const maekPath = getMaekPath(workspacePath)
  if (!existsSync(maekPath)) {
    await mkdir(maekPath, { recursive: true })
  }
  const tabsPath = join(workspacePath, MAEK_FOLDER, TABS_FILE)
  await writeFile(tabsPath, JSON.stringify(session, null, 2), 'utf-8')
}

/** Load tab session from .maek/tabs.json */
export async function loadTabSession(workspacePath: string): Promise<TabSession | null> {
  const tabsPath = join(workspacePath, MAEK_FOLDER, TABS_FILE)
  if (!existsSync(tabsPath)) {
    return null
  }
  try {
    const content = await readFile(tabsPath, 'utf-8')
    const parsed = JSON.parse(content)
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      typeof parsed.version !== 'number' ||
      (parsed.version !== 1 && parsed.version !== 2) ||
      !Array.isArray(parsed.tabs)
    ) {
      return null
    }
    return parsed as TabSession
  } catch {
    return null
  }
}

/** Save recent files (search recency) to .maek/recentFiles.json */
export async function saveRecentFiles(workspacePath: string, data: RecentFilesData): Promise<void> {
  const maekPath = getMaekPath(workspacePath)
  if (!existsSync(maekPath)) {
    await mkdir(maekPath, { recursive: true })
  }
  const filePath = join(workspacePath, MAEK_FOLDER, RECENT_FILES_FILE)
  await writeFile(filePath, JSON.stringify(data, null, 2), 'utf-8')
}

/** Load recent files from .maek/recentFiles.json */
export async function loadRecentFiles(workspacePath: string): Promise<RecentFilesData | null> {
  const filePath = join(workspacePath, MAEK_FOLDER, RECENT_FILES_FILE)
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
  const maekPath = getMaekPath(workspacePath)
  if (!existsSync(maekPath)) {
    await mkdir(maekPath, { recursive: true })
  }
  const filePath = join(workspacePath, MAEK_FOLDER, FOLDER_APPEARANCE_FILE)
  await writeFile(filePath, JSON.stringify(data, null, 2), 'utf-8')
}

/** Load folder appearance metadata from .maek/folder-appearance.json */
export async function loadFolderAppearance(
  workspacePath: string
): Promise<FolderAppearanceData | null> {
  const filePath = join(workspacePath, MAEK_FOLDER, FOLDER_APPEARANCE_FILE)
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
