import { join, normalizePath } from '../../../lib/pathUtils'

export const WORKSPACE_SETTINGS_DIR_NAME = '.maek'
export const WORKSPACE_SETTINGS_DISPLAY_NAME = 'Workspace Settings'
export const WORKSPACE_SETTINGS_MANAGED_MESSAGE = 'Workspace settings are managed by Maek Note'

export function getWorkspaceSettingsPath(rootPath: string | null): string | null {
  if (!rootPath) return null
  return normalizePath(join(rootPath, WORKSPACE_SETTINGS_DIR_NAME))
}

export function isWorkspaceSettingsPath(path: string, rootPath: string | null): boolean {
  const settingsPath = getWorkspaceSettingsPath(rootPath)
  if (!settingsPath) return false

  const normalizedPath = normalizePath(path)
  return normalizedPath === settingsPath || normalizedPath.startsWith(`${settingsPath}/`)
}
