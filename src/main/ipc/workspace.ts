// Opening, creating and registering workspaces.

import { app, dialog } from 'electron'
import { existsSync } from 'fs'
import { mkdir, stat } from 'fs/promises'
import { basename, join } from 'path'
import { IPC_CHANNELS } from '../../shared/constants'
import type {
  AddWorkspaceFolderRequest,
  AddWorkspaceFolderResult,
  CreateInitialWorkspaceRequest,
  CreateInitialWorkspaceResult,
  GetWorkspaceBootstrapStateResult,
  GetWorkspaceFoldersResult,
  GetWorkspacesResult,
  LastWorkspaceResult,
  MaekInitRequest,
  MaekInitResult,
  MaekWorkspace,
  OpenDirectoryResult,
  OpenWorkspacePathRequest,
  OpenWorkspacePathResult,
  PickDirectoryRequest,
  PickDirectoryResult,
  RegisterWorkspaceRequest,
  RegisterWorkspaceResult,
  RemoveWorkspaceFolderRequest,
  RemoveWorkspaceFolderResult,
  UnregisterWorkspaceRequest,
  UnregisterWorkspaceResult,
  WorkspaceScanProgressEvent
} from '../../shared/types'
import { store } from '../appStore'
import { initMaek } from '../maek/maekManager'
import { seedOnboardingGuide } from '../onboarding/guideSeeder'
import { fileAuthority } from '../security/appSecurity'
import { revalidateRequest } from '../security/ipc'
import type { IpcRegistrar } from '../security/ipc'
import { assertPublicPath } from '../security/paths'
import { rebuildDockMenu } from '../windows/appWindow'
import {
  ensureInitialWorkspaceSetupState,
  getDefaultDialogDirectory,
  getValidRegisteredWorkspaces,
  getWorkspaceDisplayName,
  registerWorkspaceInStore
} from '../workspace/registry'
import { scanWorkspaceWithTiming } from '../workspace/watching'

const DEFAULT_FIRST_WORKSPACE_FOLDER_NAME = 'maeknote'

/** In-flight workspace-open scans keyed by the renderer's request id. */
const workspaceOpenAborts = new Map<string, AbortController>()

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

function validateInitialFolderName(folderName: string): string | null {
  const trimmedName = folderName.trim()
  if (!trimmedName || trimmedName === '.' || trimmedName === '..') {
    return null
  }

  if (trimmedName.includes('/') || trimmedName.includes('\\')) {
    return null
  }

  return trimmedName
}

export function registerWorkspaceHandlers(ipcMain: IpcRegistrar): void {
  // Open Directory Dialog and Scan Files
  ipcMain.handle(IPC_CHANNELS.OPEN_DIRECTORY, async (_event): Promise<OpenDirectoryResult> => {
    try {
      const result = await dialog.showOpenDialog({
        properties: ['openDirectory'],
        defaultPath: getDefaultDialogDirectory(),
        title: 'Select a folder to open'
      })

      // User cancelled the dialog
      if (result.canceled || result.filePaths.length === 0) {
        return { success: false, error: 'cancelled', cancelled: true }
      }

      const rootPath = result.filePaths[0]
      await revalidateRequest(_event)
      fileAuthority.approveRoot(rootPath)
      const rootName = basename(rootPath)
      await initMaek(rootPath)
      const files = await scanWorkspaceWithTiming(rootPath, 'open-directory')

      // Save to session store for restore on next launch
      store.set('lastWorkspacePath', rootPath)
      rebuildDockMenu()

      return {
        success: true,
        data: { rootPath, rootName, files }
      }
    } catch (error) {
      console.error('[IPC] openDirectory error:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error occurred'
      }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.PICK_DIRECTORY,
    async (event, req: PickDirectoryRequest): Promise<PickDirectoryResult> => {
      try {
        const result = await dialog.showOpenDialog({
          properties: ['openDirectory'],
          defaultPath: req.defaultPath ?? getDefaultDialogDirectory(),
          title: req.title ?? 'Select a folder'
        })

        if (result.canceled || result.filePaths.length === 0) {
          return { success: false, error: 'cancelled', cancelled: true }
        }

        await revalidateRequest(event)
        if (req.purpose === 'workspace-parent')
          fileAuthority.approveCreationParent(event.sender.id, result.filePaths[0])
        else fileAuthority.approveRoot(result.filePaths[0])
        return { success: true, path: result.filePaths[0] }
      } catch (error) {
        console.error('[IPC] pickDirectory error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error occurred'
        }
      }
    }
  )

  // Get last workspace path (with validation)
  ipcMain.handle(IPC_CHANNELS.SESSION_GET_LAST_WORKSPACE, (): LastWorkspaceResult => {
    const path = store.get('lastWorkspacePath')
    if (!path) return { valid: false, path: null }

    const valid = existsSync(path)
    if (!valid) {
      // Clear invalid path from store
      store.delete('lastWorkspacePath')
    }

    return { valid, path }
  })

  // Set last workspace path
  ipcMain.handle(IPC_CHANNELS.SESSION_SET_LAST_WORKSPACE, (_, path: string): void => {
    store.set('lastWorkspacePath', path)
    rebuildDockMenu()
  })

  // Open workspace by path (no dialog)
  ipcMain.handle(
    IPC_CHANNELS.WORKSPACE_OPEN_PATH,
    async (event, req: OpenWorkspacePathRequest): Promise<OpenWorkspacePathResult> => {
      const controller = new AbortController()
      if (req.requestId) workspaceOpenAborts.set(req.requestId, controller)
      try {
        const { path: rootPath } = req

        if (!existsSync(rootPath)) {
          store.delete('lastWorkspacePath')
          const workspaces = store.get('maekWorkspaces', [])
          const updated = workspaces.filter((w) => w.path !== rootPath)
          if (updated.length !== workspaces.length) {
            store.set('maekWorkspaces', updated)
          }
          rebuildDockMenu()
          return { success: false, error: 'Path does not exist', invalidPath: true }
        }

        const rootName = basename(rootPath)
        await initMaek(rootPath)
        const { requestId } = req
        const sender = event.sender
        const files = await scanWorkspaceWithTiming(
          rootPath,
          'open-workspace-path',
          controller.signal,
          requestId
            ? (entries) => {
                if (sender.isDestroyed()) return
                const progress: WorkspaceScanProgressEvent = { requestId, entries }
                sender.send(IPC_CHANNELS.WORKSPACE_SCAN_PROGRESS, progress)
              }
            : undefined
        )

        return { success: true, data: { rootPath, rootName, files } }
      } catch (error) {
        if (isAbortError(error)) {
          return { success: false, error: 'Cancelled', cancelled: true }
        }
        console.error('[IPC] openWorkspacePath error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error occurred'
        }
      } finally {
        if (req.requestId) workspaceOpenAborts.delete(req.requestId)
      }
    }
  )

  // Abort the scan of an in-flight workspace open
  ipcMain.handle(IPC_CHANNELS.WORKSPACE_CANCEL_OPEN, (_, req: { requestId: string }): void => {
    workspaceOpenAborts.get(req.requestId)?.abort()
  })

  ipcMain.handle(
    IPC_CHANNELS.WORKSPACE_GET_BOOTSTRAP_STATE,
    (): GetWorkspaceBootstrapStateResult => {
      try {
        const { lastWorkspacePath, workspaces, hasCompletedInitialWorkspaceSetup } =
          ensureInitialWorkspaceSetupState()

        return {
          success: true,
          state: {
            requiresSetup:
              !hasCompletedInitialWorkspaceSetup && !lastWorkspacePath && workspaces.length === 0,
            suggestedRootPath: app.getPath('desktop'),
            defaultFolderName: DEFAULT_FIRST_WORKSPACE_FOLDER_NAME
          }
        }
      } catch (error) {
        console.error('[IPC] get bootstrap state error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to determine bootstrap state'
        }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.WORKSPACE_CREATE_INITIAL,
    async (_, req: CreateInitialWorkspaceRequest): Promise<CreateInitialWorkspaceResult> => {
      try {
        const normalizedFolderName = validateInitialFolderName(req.folderName)
        if (!normalizedFolderName) {
          return { success: false, error: 'Folder name is invalid', code: 'INVALID_NAME' }
        }

        if (!existsSync(req.parentPath)) {
          return {
            success: false,
            error: 'Selected parent folder does not exist',
            code: 'INVALID_PARENT'
          }
        }

        const parentStats = await stat(req.parentPath)
        if (!parentStats.isDirectory()) {
          return {
            success: false,
            error: 'Selected parent path is not a folder',
            code: 'INVALID_PARENT'
          }
        }

        const workspacePath = join(req.parentPath, normalizedFolderName)
        assertPublicPath(workspacePath)
        if (existsSync(workspacePath)) {
          return {
            success: false,
            error: 'A folder with that name already exists in the selected location',
            code: 'ALREADY_EXISTS'
          }
        }

        await mkdir(workspacePath, { recursive: false })
        fileAuthority.approveRoot(workspacePath)
        await initMaek(workspacePath)
        await seedOnboardingGuide(workspacePath)

        const workspace: MaekWorkspace = {
          path: workspacePath,
          name: getWorkspaceDisplayName(workspacePath)
        }

        registerWorkspaceInStore(workspace)
        store.set('lastWorkspacePath', workspacePath)
        store.set('hasCompletedInitialWorkspaceSetup', true)
        rebuildDockMenu()

        return {
          success: true,
          data: {
            rootPath: workspacePath,
            rootName: basename(workspacePath),
            files: await scanWorkspaceWithTiming(workspacePath, 'create-initial-workspace')
          },
          workspace
        }
      } catch (error) {
        console.error('[IPC] create initial workspace error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to create initial workspace',
          code: 'UNKNOWN'
        }
      }
    }
  )

  // Initialize .maek folder
  ipcMain.handle(
    IPC_CHANNELS.MAEK_INIT,
    async (_, req: MaekInitRequest): Promise<MaekInitResult> => {
      try {
        const { workspacePath } = req
        if (!existsSync(workspacePath)) {
          return { success: false, error: 'Workspace path does not exist' }
        }
        const { config, created } = await initMaek(workspacePath)
        return { success: true, config, created }
      } catch (err) {
        console.error('[IPC] maek init error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to initialize .maek folder'
        }
      }
    }
  )

  // Get all registered workspaces
  ipcMain.handle(IPC_CHANNELS.WORKSPACE_GET_ALL, (): GetWorkspacesResult => {
    try {
      const validWorkspaces = getValidRegisteredWorkspaces()
      return { success: true, workspaces: validWorkspaces }
    } catch (err) {
      console.error('[IPC] get workspaces error:', err)
      return { success: false, error: 'Failed to retrieve workspaces' }
    }
  })

  // Register a workspace
  ipcMain.handle(
    IPC_CHANNELS.WORKSPACE_REGISTER,
    (_, req: RegisterWorkspaceRequest): RegisterWorkspaceResult => {
      try {
        const workspaces = getValidRegisteredWorkspaces()
        const normalizedWorkspace = {
          ...req.workspace,
          name: getWorkspaceDisplayName(req.workspace.path)
        }
        const existing = workspaces.find((w) => w.path === normalizedWorkspace.path)
        if (!existing) {
          workspaces.push(normalizedWorkspace)
          store.set('maekWorkspaces', workspaces)
        }
        rebuildDockMenu()
        return { success: true }
      } catch (err) {
        console.error('[IPC] register workspace error:', err)
        return { success: false, error: 'Failed to register workspace' }
      }
    }
  )

  // Unregister a workspace
  ipcMain.handle(
    IPC_CHANNELS.WORKSPACE_UNREGISTER,
    (_, req: UnregisterWorkspaceRequest): UnregisterWorkspaceResult => {
      try {
        const workspaces = store.get('maekWorkspaces', [])
        const updated = workspaces.filter((w) => w.path !== req.path)
        store.set('maekWorkspaces', updated)
        rebuildDockMenu()
        return { success: true }
      } catch (err) {
        console.error('[IPC] unregister workspace error:', err)
        return { success: false, error: 'Failed to unregister workspace' }
      }
    }
  )

  // Get workspace folders
  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET_WORKSPACE_FOLDERS, (): GetWorkspaceFoldersResult => {
    try {
      const folders = store.get('workspaceFolders', [])
      return { success: true, folders }
    } catch (err) {
      console.error('[IPC] get workspace folders error:', err)
      return { success: false, error: 'Failed to retrieve workspace folders' }
    }
  })

  // Add workspace folder
  ipcMain.handle(
    IPC_CHANNELS.SETTINGS_ADD_WORKSPACE_FOLDER,
    (_, req: AddWorkspaceFolderRequest): AddWorkspaceFolderResult => {
      try {
        const folders = store.get('workspaceFolders', [])
        if (!folders.includes(req.folderPath)) {
          folders.push(req.folderPath)
          store.set('workspaceFolders', folders)
        }
        return { success: true }
      } catch (err) {
        console.error('[IPC] add workspace folder error:', err)
        return { success: false, error: 'Failed to add workspace folder' }
      }
    }
  )

  // Remove workspace folder
  ipcMain.handle(
    IPC_CHANNELS.SETTINGS_REMOVE_WORKSPACE_FOLDER,
    (_, req: RemoveWorkspaceFolderRequest): RemoveWorkspaceFolderResult => {
      try {
        const folders = store.get('workspaceFolders', [])
        const updated = folders.filter((f) => f !== req.folderPath)
        store.set('workspaceFolders', updated)
        return { success: true }
      } catch (err) {
        console.error('[IPC] remove workspace folder error:', err)
        return { success: false, error: 'Failed to remove workspace folder' }
      }
    }
  )
}
