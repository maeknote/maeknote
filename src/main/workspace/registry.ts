// The workspaces this app knows, and the one it opened last.

import { app } from 'electron'
import { is } from '@electron-toolkit/utils'
import { existsSync } from 'fs'
import { basename, dirname } from 'path'
import type { MaekWorkspace } from '../../shared/types'
import { store } from '../appStore'

export function getValidLastWorkspacePath(): string | null {
  const path = store.get('lastWorkspacePath')
  if (!path) return null

  if (!existsSync(path)) {
    store.delete('lastWorkspacePath')
    return null
  }

  return path
}

/**
 * Where folder pickers start: beside the last workspace. Without a path,
 * Electron 43 and later always start in Downloads.
 */
export function getDefaultDialogDirectory(): string {
  const lastWorkspacePath = getValidLastWorkspacePath()
  return lastWorkspacePath ? dirname(lastWorkspacePath) : app.getPath('documents')
}

export function getWorkspaceDisplayName(workspacePath: string): string {
  return basename(workspacePath)
}

export function getValidRegisteredWorkspaces(): MaekWorkspace[] {
  const workspaces = store.get('maekWorkspaces', [])
  const validWorkspaces = workspaces
    .filter((workspace) => existsSync(workspace.path))
    .map((workspace) => ({
      ...workspace,
      name: getWorkspaceDisplayName(workspace.path)
    }))

  const shouldPersistNormalizedWorkspaces =
    validWorkspaces.length !== workspaces.length ||
    validWorkspaces.some((workspace, index) => workspace.name !== workspaces[index]?.name)

  if (shouldPersistNormalizedWorkspaces) {
    store.set('maekWorkspaces', validWorkspaces)
  }

  return validWorkspaces
}

export function ensureInitialWorkspaceSetupState(): {
  lastWorkspacePath: string | null
  workspaces: MaekWorkspace[]
  hasCompletedInitialWorkspaceSetup: boolean
} {
  const lastWorkspacePath = getValidLastWorkspacePath()
  const workspaces = getValidRegisteredWorkspaces()

  let hasCompletedInitialWorkspaceSetup = store.get('hasCompletedInitialWorkspaceSetup', false)
  if (!hasCompletedInitialWorkspaceSetup && (lastWorkspacePath || workspaces.length > 0)) {
    hasCompletedInitialWorkspaceSetup = true
    store.set('hasCompletedInitialWorkspaceSetup', true)
  }

  return {
    lastWorkspacePath,
    workspaces,
    hasCompletedInitialWorkspaceSetup
  }
}

export function registerWorkspaceInStore(workspace: MaekWorkspace): void {
  const workspaces = getValidRegisteredWorkspaces()
  if (!workspaces.some((existingWorkspace) => existingWorkspace.path === workspace.path)) {
    store.set('maekWorkspaces', [
      ...workspaces,
      {
        ...workspace,
        name: getWorkspaceDisplayName(workspace.path)
      }
    ])
  }
}

/** Versions before the registry kept plain paths in workspaceFolders. */
export function migrateWorkspaceFolders(): void {
  const oldFolders = store.get('workspaceFolders')
  if (!Array.isArray(oldFolders) || oldFolders.length === 0) return
  if (store.get('maekWorkspaces', []).length > 0) return
  store.set(
    'maekWorkspaces',
    oldFolders.map((path) => ({ path, name: basename(path) }))
  )
  store.set('workspaceFolders', [])
  if (is.dev) console.log(`[Migration] Migrated ${oldFolders.length} workspace folders`)
}
