import { join, normalizePath } from '../../../lib/pathUtils'

export type WorkspaceSettingsKind = 'maek' | 'codex' | 'claude'

export interface WorkspaceSettingsDefinition {
  kind: WorkspaceSettingsKind
  dirName: string
  displayName: string
  managedMessage: string
  order: number
  logoProviderId?: 'openai' | 'anthropic'
}

export const WORKSPACE_SETTINGS_DEFINITIONS: WorkspaceSettingsDefinition[] = [
  {
    kind: 'maek',
    dirName: '.maek',
    displayName: 'Workspace Settings',
    managedMessage: 'Workspace settings are managed by Maek Note',
    order: 0
  },
  {
    kind: 'codex',
    dirName: '.codex',
    displayName: 'Codex Settings',
    managedMessage: 'Codex settings are managed by Codex',
    order: 1,
    logoProviderId: 'openai'
  },
  {
    kind: 'claude',
    dirName: '.claude',
    displayName: 'Claude Settings',
    managedMessage: 'Claude settings are managed by Claude',
    order: 2,
    logoProviderId: 'anthropic'
  }
]

export const WORKSPACE_SETTINGS_DIR_NAME = '.maek'
export const WORKSPACE_SETTINGS_DISPLAY_NAME = 'Workspace Settings'
export const WORKSPACE_SETTINGS_MANAGED_MESSAGE = WORKSPACE_SETTINGS_DEFINITIONS[0].managedMessage

export function getWorkspaceSettingsDefinitionByDirName(
  dirName: string
): WorkspaceSettingsDefinition | null {
  return WORKSPACE_SETTINGS_DEFINITIONS.find((definition) => definition.dirName === dirName) ?? null
}

export function getWorkspaceSettingsDefinitionByKind(
  kind: WorkspaceSettingsKind | undefined
): WorkspaceSettingsDefinition | null {
  if (!kind) return null
  return WORKSPACE_SETTINGS_DEFINITIONS.find((definition) => definition.kind === kind) ?? null
}

export function getWorkspaceSettingsPath(
  rootPath: string | null,
  kind: WorkspaceSettingsKind = 'maek'
): string | null {
  if (!rootPath) return null
  const definition = getWorkspaceSettingsDefinitionByKind(kind)
  if (!definition) return null
  return normalizePath(join(rootPath, definition.dirName))
}

export function getWorkspaceSettingsDefinitionForPath(
  path: string,
  rootPath: string | null
): WorkspaceSettingsDefinition | null {
  if (!rootPath) return null

  const normalizedPath = normalizePath(path)
  const normalizedRoot = normalizePath(rootPath)
  if (normalizedPath !== normalizedRoot && !normalizedPath.startsWith(`${normalizedRoot}/`)) {
    return null
  }

  const relativePath =
    normalizedPath === normalizedRoot ? '' : normalizedPath.slice(normalizedRoot.length + 1)
  const segments = relativePath.split('/').filter(Boolean)

  for (const segment of segments) {
    const definition = getWorkspaceSettingsDefinitionByDirName(segment)
    if (definition) {
      return definition
    }
  }

  return null
}

export function getWorkspaceSettingsRootPath(path: string, rootPath: string | null): string | null {
  if (!rootPath) return null

  const normalizedPath = normalizePath(path)
  const normalizedRoot = normalizePath(rootPath)
  if (normalizedPath !== normalizedRoot && !normalizedPath.startsWith(`${normalizedRoot}/`)) {
    return null
  }

  const relativePath =
    normalizedPath === normalizedRoot ? '' : normalizedPath.slice(normalizedRoot.length + 1)
  const segments = relativePath.split('/').filter(Boolean)
  const settingsSegments: string[] = []

  for (const segment of segments) {
    settingsSegments.push(segment)
    if (getWorkspaceSettingsDefinitionByDirName(segment)) {
      return normalizePath(join(normalizedRoot, ...settingsSegments))
    }
  }

  return null
}

export function isWorkspaceSettingsPath(path: string, rootPath: string | null): boolean {
  return getWorkspaceSettingsDefinitionForPath(path, rootPath) !== null
}
