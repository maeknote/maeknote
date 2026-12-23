// Images and videos added to a note from a dialog, the clipboard or a drop. Files outside the
// workspace become readable only through these user actions.

import { clipboard, dialog } from 'electron'
import type { OpenDialogOptions } from 'electron'
import { existsSync } from 'fs'
import { stat } from 'fs/promises'
import { dirname, extname } from 'path'
import { IPC_CHANNELS } from '../../shared/constants'
import { NOTE_IMAGE_EXTENSIONS, NOTE_VIDEO_EXTENSIONS, noteMediaKind } from '../../shared/noteMedia'
import type {
  ImportNoteImagesRequest,
  ImportNoteImagesResult,
  OpenEditorImageDialogRequest,
  OpenEditorImageDialogResult,
  ReadEditorClipboardSourcesResult
} from '../../shared/types'
import { clipboardFilePaths, clipboardPng } from '../clipboard/clipboardContents'
import { importNoteImages } from '../fs/noteImageImport'
import { fileAuthority, filePolicy, ipcSecurity } from '../security/appSecurity'
import { revalidateRequest } from '../security/ipc'
import type { IpcRegistrar } from '../security/ipc'

/** Files and images on the clipboard that this window may import into a note. */
async function readClipboardImportSources(
  owner: number
): Promise<ReadEditorClipboardSourcesResult> {
  try {
    const items = await clipboard.read()
    const sources = (await clipboardFilePaths(items))
      .filter((path) => {
        try {
          fileAuthority.check(owner, path, 'source')
          return true
        } catch {
          return false
        }
      })
      .filter((filePath) => noteMediaKind(extname(filePath)) !== null)
      .map((filePath) => ({
        kind: 'file' as const,
        filePath
      }))

    if (sources.length) return { success: true, sources }

    const png = await clipboardPng(items)
    if (png) {
      return {
        success: true,
        sources: [
          {
            kind: 'clipboard',
            fileName: 'pasted-image.png',
            mimeType: 'image/png',
            dataBase64: png.toString('base64')
          }
        ]
      }
    }

    return { success: true, sources }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to read clipboard media'
    }
  }
}

export function registerNoteImageHandlers(ipcMain: IpcRegistrar): void {
  ipcMain.handle(
    IPC_CHANNELS.EDITOR_OPEN_IMAGE_DIALOG,
    async (event, req: OpenEditorImageDialogRequest): Promise<OpenEditorImageDialogResult> => {
      try {
        const dialogOptions: OpenDialogOptions = {
          defaultPath: req.defaultPath,
          properties: ['openFile', 'multiSelections'],
          filters: [
            {
              name: req.kind === 'video' ? 'Videos' : 'Images',
              extensions: (req.kind === 'video'
                ? NOTE_VIDEO_EXTENSIONS
                : NOTE_IMAGE_EXTENSIONS
              ).map((extension) => extension.slice(1))
            }
          ]
        }
        const result = await dialog.showOpenDialog(dialogOptions)

        if (result.canceled || result.filePaths.length === 0) {
          return { success: false, error: 'cancelled', cancelled: true }
        }

        await revalidateRequest(event)
        for (const path of result.filePaths) fileAuthority.approveSource(event.sender.id, path)
        return { success: true, filePaths: result.filePaths }
      } catch (err) {
        console.error('[IPC] editor open image dialog error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to open media dialog'
        }
      }
    }
  )

  ipcMain.on(IPC_CHANNELS.NATIVE_REGISTER_FILE, (event, path: unknown) => {
    if (typeof path !== 'string') {
      event.returnValue = { success: false }
      return
    }
    try {
      event.returnValue = {
        success: true,
        path: fileAuthority.approveSource(event.sender.id, path)
      }
    } catch {
      event.returnValue = { success: false }
    }
  })

  // The renderer waits for this answer (`sendSync`), so the approvals exist before it pastes.
  ipcMain.on(IPC_CHANNELS.NATIVE_PASTE, async (event) => {
    const ticket = ipcSecurity.capture(event)
    filePolicy.nativePaste(event.sender.id)
    const paths = await clipboardFilePaths(await clipboard.read())
    ipcSecurity.current(ticket)
    for (const path of paths) {
      try {
        fileAuthority.approveSource(event.sender.id, path)
      } catch {
        /* Protected sources grant nothing. */
      }
    }
    event.returnValue = true
  })

  ipcMain.on(IPC_CHANNELS.EDITOR_READ_CLIPBOARD_SOURCES, async (event) => {
    const ticket = ipcSecurity.capture(event)
    const result = await readClipboardImportSources(event.sender.id)
    ipcSecurity.current(ticket)
    if (result.success)
      for (const source of result.sources) {
        if (source.kind === 'file') {
          try {
            fileAuthority.check(event.sender.id, source.filePath, 'source')
          } catch {
            event.returnValue = { success: false, error: 'This clipboard source is protected' }
            return
          }
        }
      }
    event.returnValue = result
  })

  ipcMain.handle(
    IPC_CHANNELS.EDITOR_IMPORT_NOTE_IMAGES,
    async (event, req: ImportNoteImagesRequest): Promise<ImportNoteImagesResult> => {
      try {
        const ticket = ipcSecurity.capture(event)
        const noteDir = dirname(req.notePath)
        if (!existsSync(noteDir)) {
          return { success: false, error: 'Target note directory does not exist' }
        }

        if (existsSync(req.notePath)) {
          const noteStat = await stat(req.notePath)
          if (!noteStat.isFile()) {
            return { success: false, error: 'Target note path is not a file' }
          }
        }

        const { imported, errors } = await importNoteImages(req, (path, mode) => {
          ipcSecurity.current(ticket)
          fileAuthority.check(event.sender.id, path, mode)
        })
        return { success: true, imported, errors }
      } catch (err) {
        console.error('[IPC] editor import note images error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to import note images'
        }
      }
    }
  )
}
