import { normalizePath } from '../../../lib/pathUtils'

// The app-managed `.maek` folder shows up as a regular hidden folder, but its
// contents (database index, explorer settings) must not be moved, renamed,
// deleted or written into from the explorer.

export const WORKSPACE_SETTINGS_DIR_NAME = '.maek'
export const WORKSPACE_SETTINGS_MANAGED_MESSAGE = 'Workspace settings are managed by Maek Note'

/** Whether `path` is the `.maek` folder at the workspace root or inside it. */
export function isWorkspaceSettingsPath(path: string, rootPath: string | null): boolean {
  if (!rootPath) return false
  const normalizedPath = normalizePath(path)
  const settingsRoot = `${normalizePath(rootPath)}/${WORKSPACE_SETTINGS_DIR_NAME}`
  return normalizedPath === settingsRoot || normalizedPath.startsWith(`${settingsRoot}/`)
}
