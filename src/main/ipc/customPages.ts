// HTML pages: the renderer that shows a page manages its mount and answers its save requests.
// Pages themselves cannot reach IPC.

import { shell } from 'electron'
import { resolve } from 'path'
import { IPC_CHANNELS } from '../../shared/constants'
import type {
  CustomPageActionResult,
  CustomPageDecideRequest,
  CustomPageMountInfo,
  CustomPageSetGrantRequest,
  CustomPageStateResult,
  OpenBrowserPageRequest,
  StopBrowserPageRequest
} from '../../shared/types'
import {
  browserPages,
  customPageErrorMessage,
  customPageHost,
  resolveHtmlPreviewRoot
} from '../preview/htmlPages'
import { revalidateRequest } from '../security/ipc'
import type { IpcRegistrar } from '../security/ipc'
import { windowWorkspaceContexts } from '../windows/windowState'

export function registerCustomPageHandlers(ipcMain: IpcRegistrar): void {
  ipcMain.handle(
    IPC_CHANNELS.CUSTOM_PAGE_OPEN_BROWSER,
    async (event, req: OpenBrowserPageRequest) => {
      const ownerId = event.sender.id
      let mounted: CustomPageMountInfo | undefined
      try {
        if (typeof req.filePath !== 'string') throw new Error('Invalid page path')
        const workspace = windowWorkspaceContexts.get(ownerId)
        const root = await resolveHtmlPreviewRoot(workspace, req.filePath)
        await revalidateRequest(event)
        mounted = await browserPages.open({
          root,
          entryPath: req.filePath,
          ownerId,
          writable: Boolean(workspace && root === resolve(workspace))
        })
        await revalidateRequest(event)
        if (event.sender.isDestroyed() || windowWorkspaceContexts.get(ownerId) !== workspace) {
          throw new Error('Workspace changed while opening the browser page')
        }
        await shell.openExternal(mounted.pageUrl)
        return { success: true, page: mounted }
      } catch (error) {
        if (mounted) browserPages.close(ownerId, mounted.mountId)
        return {
          success: false,
          error: customPageErrorMessage(error, 'Failed to open browser page')
        }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.CUSTOM_PAGE_STOP_BROWSER, (event, req: StopBrowserPageRequest) =>
    browserPages.close(event.sender.id, req.mountId)
  )

  ipcMain.handle(IPC_CHANNELS.CUSTOM_PAGE_UNMOUNT, (event, req: { mountId: string }): void => {
    customPageHost.unmount(event.sender.id, req.mountId)
  })

  ipcMain.handle(
    IPC_CHANNELS.CUSTOM_PAGE_STATE,
    async (event, req: { mountId: string }): Promise<CustomPageStateResult> => {
      try {
        return { success: true, state: await customPageHost.state(event.sender.id, req.mountId) }
      } catch (err) {
        return { success: false, error: customPageErrorMessage(err, 'Failed to read page state') }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.CUSTOM_PAGE_DECIDE,
    async (event, req: CustomPageDecideRequest): Promise<CustomPageActionResult> => {
      try {
        await customPageHost.decide(event.sender.id, req.requestId, req.allow === true)
        return { success: true }
      } catch (err) {
        return { success: false, error: customPageErrorMessage(err, 'Failed to answer the page') }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.CUSTOM_PAGE_SET_GRANT,
    async (event, req: CustomPageSetGrantRequest): Promise<CustomPageActionResult> => {
      try {
        await customPageHost.setGrant(event.sender.id, req.mountId, req.granted === true)
        return { success: true }
      } catch (err) {
        return { success: false, error: customPageErrorMessage(err, 'Failed to update saving') }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.CUSTOM_PAGE_IS_SELF_SAVE,
    async (event, req: { filePath: string }): Promise<boolean> => {
      try {
        return await customPageHost.isSelfSave(event.sender.id, req.filePath)
      } catch {
        return false
      }
    }
  )
}
