// Windows: what they were opened with, the workspace they show, zoom, and links that leave the app.

import { existsSync, statSync } from 'fs'
import { IPC_CHANNELS } from '../../shared/constants'
import type {
  GetWindowLaunchContextResult,
  OpenExternalUrlRequest,
  OpenExternalUrlResult,
  OpenInNewWindowResult,
  OpenPathInNewWindowRequest,
  OpenWorkspaceInNewWindowRequest,
  SetPinchZoomEnabledRequest,
  SetWindowWorkspaceContextRequest
} from '../../shared/types'
import { store } from '../appStore'
import { isExternalAppUrl } from '../externalLinks'
import { isPathWithinWorkspace } from '../fs/workspacePathsExist'
import { releaseWindowResources } from '../resources'
import { fileAuthority } from '../security/appSecurity'
import type { IpcRegistrar } from '../security/ipc'
import { createWindow, rebuildDockMenu, resetPageZoom } from '../windows/appWindow'
import { externalLinks } from '../windows/externalUrls'
import {
  claimTabSessionRole,
  releaseTabSessionRole,
  sendTabSessionRoleChanged
} from '../windows/tabSessionRoles'
import { windowLaunchContexts, windowWorkspaceContexts } from '../windows/windowState'

function isDirectoryPath(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

export function registerWindowHandlers(ipcMain: IpcRegistrar): void {
  ipcMain.handle(IPC_CHANNELS.WINDOW_GET_LAUNCH_CONTEXT, (event): GetWindowLaunchContextResult => {
    try {
      return {
        success: true,
        context: windowLaunchContexts.get(event.sender.id) ?? null
      }
    } catch (error) {
      console.error('[IPC] get window launch context error:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to get window launch context'
      }
    }
  })

  ipcMain.handle(
    IPC_CHANNELS.WINDOW_SET_WORKSPACE_CONTEXT,
    (event, req: SetWindowWorkspaceContextRequest): void => {
      const windowId = event.sender.id
      const workspacePath =
        req.workspacePath && existsSync(req.workspacePath) ? req.workspacePath : null
      const previousWorkspace = windowWorkspaceContexts.get(windowId) ?? null
      if (previousWorkspace && previousWorkspace !== workspacePath) {
        releaseTabSessionRole(windowId, previousWorkspace)
      }
      if (previousWorkspace !== workspacePath) releaseWindowResources(windowId)
      fileAuthority.activate(windowId, workspacePath)
      windowWorkspaceContexts.set(windowId, workspacePath)
      if (workspacePath && workspacePath !== previousWorkspace) {
        const role = claimTabSessionRole(windowId, workspacePath)
        sendTabSessionRoleChanged(windowId, { workspacePath, role })
      }
      if (workspacePath) {
        store.set('lastWorkspacePath', workspacePath)
      }
      rebuildDockMenu()
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.WINDOW_SET_PINCH_ZOOM_ENABLED,
    async (event, req: SetPinchZoomEnabledRequest): Promise<void> => {
      resetPageZoom(event.sender)

      if (req.enabled) {
        await event.sender.setVisualZoomLevelLimits(1, 3)
        return
      }

      await event.sender.setVisualZoomLevelLimits(1, 1)
      resetPageZoom(event.sender)
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.WINDOW_OPEN_WORKSPACE_IN_NEW_WINDOW,
    (_, req: OpenWorkspaceInNewWindowRequest): OpenInNewWindowResult => {
      try {
        if (!existsSync(req.workspacePath) || !isDirectoryPath(req.workspacePath)) {
          return { success: false, error: 'Workspace path does not exist' }
        }

        createWindow({
          launchContext: {
            workspacePath: req.workspacePath,
            targetPath: req.workspacePath,
            targetKind: 'workspace'
          }
        })
        return { success: true }
      } catch (error) {
        console.error('[IPC] open workspace in new window error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to open workspace in new window'
        }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.WINDOW_OPEN_PATH_IN_NEW_WINDOW,
    (_, req: OpenPathInNewWindowRequest): OpenInNewWindowResult => {
      try {
        if (!existsSync(req.workspacePath) || !isDirectoryPath(req.workspacePath)) {
          return { success: false, error: 'Workspace path does not exist' }
        }

        if (!existsSync(req.targetPath)) {
          return { success: false, error: 'Target path does not exist' }
        }

        if (!isPathWithinWorkspace(req.workspacePath, req.targetPath)) {
          return { success: false, error: 'Target path must be inside the current workspace' }
        }

        createWindow({
          launchContext: {
            workspacePath: req.workspacePath,
            targetPath: req.targetPath,
            targetKind: req.targetKind
          }
        })
        return { success: true }
      } catch (error) {
        console.error('[IPC] open path in new window error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to open path in new window'
        }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.WINDOW_OPEN_EXTERNAL_URL,
    async (event, req: OpenExternalUrlRequest): Promise<OpenExternalUrlResult> => {
      try {
        if (!isExternalAppUrl(req.url)) {
          return { success: false, error: 'Unsupported external URL' }
        }
        await externalLinks.open(req.url, event.sender.id)
        return { success: true }
      } catch (error) {
        console.error('[IPC] open external URL error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Failed to open external URL'
        }
      }
    }
  )
}
