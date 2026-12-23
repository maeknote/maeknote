// Previews of files that are not notes: which view a file gets, its content, and media streams.

import { existsSync } from 'fs'
import { stat } from 'fs/promises'
import { extname, resolve } from 'path'
import { IPC_CHANNELS } from '../../shared/constants'
import type {
  CustomPageMountInfo,
  GetFileViewKindRequest,
  GetFileViewKindResult,
  OpenMediaStreamResult,
  ReadPreviewSourceRequest,
  ReadPreviewSourceResult
} from '../../shared/types'
import type { XlsxPreviewRequest } from '../../shared/xlsxPreview'
import { customPageHost, resolveHtmlPreviewRoot } from '../preview/htmlPages'
import { authorizeMediaPath, describeMediaOpenError } from '../preview/mediaStreams'
import { getMimeTypeFromPath } from '../preview/mimeTypes'
import { getPreviewFormatFromPath, resolvePreviewSource } from '../preview/previewResolver'
import { xlsxPreviewSupervisor } from '../preview/xlsx/supervisor'
import { mediaStreams } from '../resources'
import { fileAuthority, ipcSecurity } from '../security/appSecurity'
import { revalidateRequest } from '../security/ipc'
import type { IpcRegistrar } from '../security/ipc'
import { windowWorkspaceContexts } from '../windows/windowState'

function resolveFileViewKind(filePath: string): Extract<GetFileViewKindResult, { success: true }> {
  const extension = extname(filePath).toLowerCase()
  if (extension === '.md') {
    return { success: true, viewKind: 'editor', previewFormat: null }
  }

  const previewFormat = getPreviewFormatFromPath(filePath)
  if (previewFormat) {
    return { success: true, viewKind: 'preview', previewFormat }
  }

  return { success: true, viewKind: 'unsupported', previewFormat: null }
}

export function registerPreviewHandlers(ipcMain: IpcRegistrar): void {
  ipcMain.handle(
    IPC_CHANNELS.FILE_GET_VIEW_KIND,
    async (_, req: GetFileViewKindRequest): Promise<GetFileViewKindResult> => {
      try {
        const { filePath } = req
        if (!existsSync(filePath)) {
          return { success: false, error: 'File not found' }
        }

        const fileStat = await stat(filePath)
        if (!fileStat.isFile()) {
          return { success: false, error: 'Not a file' }
        }

        return resolveFileViewKind(filePath)
      } catch (err) {
        console.error('[IPC] file get view kind error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to resolve file view kind'
        }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.FILE_READ_PREVIEW_SOURCE,
    async (event, req: ReadPreviewSourceRequest): Promise<ReadPreviewSourceResult> => {
      try {
        const { filePath } = req
        if (!existsSync(filePath)) {
          return { success: false, error: 'File not found' }
        }

        const fileStat = await stat(filePath)
        if (!fileStat.isFile()) {
          return { success: false, error: 'Not a file' }
        }

        const previewFormat = getPreviewFormatFromPath(filePath)
        const preferredFormat =
          previewFormat === 'html' && req.preferredFormat === 'code'
            ? req.preferredFormat
            : undefined
        const workspacePath = windowWorkspaceContexts.get(event.sender.id)
        const ownerId = event.sender.id
        const mountHtmlPage =
          previewFormat === 'html' && preferredFormat !== 'code'
            ? async (): Promise<CustomPageMountInfo> => {
                const previewRootPath = await resolveHtmlPreviewRoot(workspacePath, filePath)
                await revalidateRequest(event)
                const mounted = await customPageHost.mount({
                  root: previewRootPath,
                  entryPath: filePath,
                  ownerId,
                  // Files outside the workspace are only viewed.
                  writable: workspacePath ? previewRootPath === resolve(workspacePath) : false
                })
                try {
                  await revalidateRequest(event)
                  return mounted
                } catch (error) {
                  customPageHost.unmount(ownerId, mounted.mountId)
                  throw error
                }
              }
            : undefined

        const result = await resolvePreviewSource(filePath, getMimeTypeFromPath, {
          mountHtmlPage,
          preferredFormat
        })
        await revalidateRequest(event)
        if (result.success) fileAuthority.rememberReadFile(ownerId, filePath)
        return result
      } catch (err) {
        console.error('[IPC] file read preview source error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to read preview source'
        }
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.MEDIA_OPEN_STREAM,
    async (event, { filePath }: { filePath: string }): Promise<OpenMediaStreamResult> => {
      try {
        const ticket = ipcSecurity.capture(event)
        const owner = event.sender.id
        const stream = await mediaStreams.open(owner, filePath, (path) => {
          ipcSecurity.current(ticket)
          authorizeMediaPath((target) => fileAuthority.check(owner, target), filePath, path)
          fileAuthority.rememberReadFile(owner, path)
        })
        return { success: true, ...stream }
      } catch (error) {
        return { success: false, error: describeMediaOpenError(error) }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.MEDIA_CLOSE_STREAM, (event, token: unknown): void => {
    if (typeof token === 'string') mediaStreams.close(event.sender.id, token)
  })

  ipcMain.handle(IPC_CHANNELS.XLSX_READ_PREVIEW, (event, request: XlsxPreviewRequest) => {
    const ticket = ipcSecurity.capture(event)
    return xlsxPreviewSupervisor.read(event.sender.id, request, () => {
      ipcSecurity.current(ticket)
      fileAuthority.check(event.sender.id, request.filePath)
    })
  })

  ipcMain.handle(IPC_CHANNELS.XLSX_CANCEL_PREVIEW, (event, requestId: string) => {
    xlsxPreviewSupervisor.cancel(event.sender.id, requestId)
  })
}
