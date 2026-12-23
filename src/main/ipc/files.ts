// File operations: read, write, move, copy, import, create, delete and undo.

import { BrowserWindow, clipboard, dialog, shell } from 'electron'
import { existsSync, lstatSync, statSync } from 'fs'
import { mkdir, rename, rm, stat, writeFile } from 'fs/promises'
import { extname, relative, sep } from 'path'
import { IPC_CHANNELS } from '../../shared/constants'
import type {
  CopyFileRequest,
  CopyFileResult,
  CreateFileRequest,
  CreateFileResult,
  CreateFolderRequest,
  CreateFolderResult,
  DeleteFileRequest,
  DeleteFileResult,
  ImportFileRequest,
  ImportFileResult,
  MoveFileRequest,
  MoveFileResult,
  OpenFileInDefaultAppRequest,
  OpenFileInDefaultAppResult,
  ReadClipboardFilePathsResult,
  ReadFileRequest,
  ReadFileResult,
  RevealFileRequest,
  WriteFileRequest,
  WriteFileResult
} from '../../shared/types'
import { updateWorkspaceLinksAfterMove } from '../backlinks/backlinkService'
import { clipboardFilePaths } from '../clipboard/clipboardContents'
import { copyIntoDirectory } from '../fs/copyIntoDirectory'
import { fileFingerprint } from '../fs/deleteSnapshot'
import { createExactCaseProbe } from '../fs/exactPath'
import { validateMove } from '../fs/moveValidation'
import { readDocumentFile } from '../fs/readDocumentFile'
import { toSafeWriteError, writeFileSafely } from '../fs/safeWrite'
import { isPathWithinWorkspace } from '../fs/workspacePathsExist'
import { getDatabaseDb, updateDatabaseFolderPrefix } from '../maek/databaseDb'
import { customPageHost, isRealPathWithinWorkspace } from '../preview/htmlPages'
import { getMimeTypeFromPath } from '../preview/mimeTypes'
import { deleteSnapshots } from '../resources'
import { fileAuthority, ipcSecurity } from '../security/appSecurity'
import { revalidateRequest } from '../security/ipc'
import type { IpcRegistrar } from '../security/ipc'
import { canonicalPath, pathContains } from '../security/paths'
import { sendToWorkspaceWindows, windowWorkspaceContexts } from '../windows/windowState'
import {
  emitAddedFileOperationChange,
  emitDeletedFileOperationChange,
  emitFileOperationChange,
  selfWrites,
  watchService
} from '../workspace/watching'

/** Opening one of these may start a program, so the app asks first. */
const EXTENSIONS_THAT_RUN = new Set(
  '.exe .com .bat .cmd .ps1 .sh .command .app .desktop .msi .vbs .jar .scr .lnk .url'.split(' ')
)

/** A copied folder may contain databases. */
function notifyDatabaseRegistryChanged(windowId: number): void {
  const workspacePath = windowWorkspaceContexts.get(windowId)
  if (workspacePath)
    sendToWorkspaceWindows(workspacePath, IPC_CHANNELS.DB_REGISTRY_CHANGED, { workspacePath })
}

export function registerFileHandlers(ipcMain: IpcRegistrar): void {
  // Read file content
  ipcMain.handle(
    IPC_CHANNELS.FILE_READ,
    async (event, req: ReadFileRequest): Promise<ReadFileResult> => {
      try {
        const { filePath } = req
        if (!existsSync(filePath)) {
          return { success: false, error: 'File not found' }
        }

        const ticket = ipcSecurity.capture(event)
        return await readDocumentFile(filePath, getMimeTypeFromPath(filePath), () => {
          ipcSecurity.current(ticket)
          fileAuthority.check(event.sender.id, filePath)
        })
      } catch (err) {
        console.error('[IPC] file read error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to read file'
        }
      }
    }
  )

  // Write file content
  ipcMain.handle(
    IPC_CHANNELS.FILE_WRITE,
    async (event, req: WriteFileRequest): Promise<WriteFileResult> => {
      const { filePath, content, base, force, createOnly } = req
      // Mark before writing: the watcher can report the change before the
      // rename call returns.
      selfWrites.mark(filePath, event.sender.id, content)
      try {
        const ticket = ipcSecurity.capture(event)
        const baseline = await writeFileSafely(filePath, content, {
          base,
          force,
          createOnly,
          authorize: () => {
            ipcSecurity.current(ticket)
            fileAuthority.check(event.sender.id, filePath, 'write')
          }
        })
        return { success: true, baseline }
      } catch (err) {
        const failure = toSafeWriteError(err, filePath)
        if (failure.code !== 'CONFLICT_CHANGED' && failure.code !== 'CONFLICT_DELETED') {
          console.error('[IPC] file write error:', err)
        }
        return { success: false, error: failure.message, code: failure.code }
      }
    }
  )

  // Create new file
  ipcMain.handle(
    IPC_CHANNELS.FILE_CREATE,
    async (event, req: CreateFileRequest): Promise<CreateFileResult> => {
      if (!watchService.checkRootAvailable(event.sender.id))
        return { success: false, error: 'Workspace folder not found' }
      try {
        const { filePath } = req
        if (existsSync(filePath)) {
          return { success: false, error: 'File already exists' }
        }
        await writeFile(filePath, '', 'utf-8')
        await emitAddedFileOperationChange(
          event.sender.id,
          watchService.getRootPath(event.sender.id),
          filePath
        )
        return { success: true }
      } catch (err) {
        console.error('[IPC] file create error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to create file'
        }
      }
    }
  )

  // Create new folder
  ipcMain.handle(
    IPC_CHANNELS.FOLDER_CREATE,
    async (event, req: CreateFolderRequest): Promise<CreateFolderResult> => {
      if (!watchService.checkRootAvailable(event.sender.id))
        return { success: false, error: 'Workspace folder not found' }
      try {
        const { folderPath } = req
        if (existsSync(folderPath)) {
          return { success: false, error: 'Folder already exists' }
        }
        await mkdir(folderPath, { recursive: false })
        await emitAddedFileOperationChange(
          event.sender.id,
          watchService.getRootPath(event.sender.id),
          folderPath
        )
        return { success: true }
      } catch (err) {
        console.error('[IPC] folder create error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to create folder'
        }
      }
    }
  )

  // Move file or folder
  ipcMain.handle(
    IPC_CHANNELS.FILE_MOVE,
    async (event, req: MoveFileRequest): Promise<MoveFileResult> => {
      if (!watchService.checkRootAvailable(event.sender.id))
        return { success: false, error: 'Workspace folder not found', code: 'UNKNOWN' }
      const { sourcePath, destPath } = req

      // Pre-flight validation
      const validation = validateMove(sourcePath, destPath)
      if (!validation.valid) {
        return {
          success: false,
          error: validation.errorMessage!,
          code: validation.errorCode!
        }
      }

      // Execute the move
      try {
        const sourceStat = statSync(sourcePath)
        await rename(sourcePath, destPath)

        // Keep the database registry in sync when a registered database folder
        // (or any of its ancestors) is moved inside the watched workspace.
        // Without this, `databases.folder_path` still points at the old
        // location and the folder appears "not registered" until a manual
        // reload.
        const rootPath = watchService.getRootPath(event.sender.id)
        if (rootPath) {
          const toWorkspaceRelative = (absolute: string): string | null => {
            const rel = relative(rootPath, absolute)
            if (!rel || rel.startsWith('..') || rel.includes(`..${sep}`)) return null
            return rel.split(sep).join('/')
          }

          const oldRel = toWorkspaceRelative(sourcePath)
          const newRel = toWorkspaceRelative(destPath)
          if (oldRel !== null && newRel !== null && oldRel !== newRel) {
            // Saving grants for HTML pages follow the page and its folders.
            await customPageHost.movePaths(rootPath, oldRel, newRel).catch((grantErr) => {
              console.error('[IPC] file move: failed to move page grants:', grantErr)
            })
            try {
              const db = await getDatabaseDb(rootPath)
              const changed = updateDatabaseFolderPrefix(db, oldRel, newRel)
              if (changed > 0 && !event.sender.isDestroyed()) {
                event.sender.send(IPC_CHANNELS.DB_REGISTRY_CHANGED, { workspacePath: rootPath })
              }
            } catch (dbErr) {
              console.error('[IPC] file move: failed to update database registry:', dbErr)
            }
          }
        }
        // Links that pointed at the old path, and the moved notes' own relative
        // links, are rewritten so they still reach their targets.
        const linksUpdated = rootPath
          ? await updateWorkspaceLinksAfterMove(rootPath, sourcePath, destPath).catch((linkErr) => {
              console.error('[IPC] file move: failed to update links:', linkErr)
              return null
            })
          : null
        emitFileOperationChange(event.sender.id, rootPath, [
          { op: 'delete', path: sourcePath, isDir: sourceStat.isDirectory() }
        ])
        await emitAddedFileOperationChange(event.sender.id, rootPath, destPath)

        return {
          success: true,
          ...(linksUpdated?.files.length
            ? { linksUpdated: { files: linksUpdated.files, links: linksUpdated.links } }
            : {})
        }
      } catch (err) {
        console.error('[IPC] file move error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to move file',
          code: 'UNKNOWN'
        }
      }
    }
  )

  // Copy file or folder (duplicate with auto-naming)
  ipcMain.handle(
    IPC_CHANNELS.FILE_COPY,
    async (event, req: CopyFileRequest): Promise<CopyFileResult> => {
      if (!watchService.checkRootAvailable(event.sender.id))
        return { success: false, error: 'Workspace folder not found' }
      try {
        const { sourcePath, destDir } = req
        if (!existsSync(sourcePath)) {
          return { success: false, error: 'Source not found' }
        }

        const ticket = ipcSecurity.capture(event)
        const destination = canonicalPath(destDir)
        const destPath = await copyIntoDirectory(sourcePath, destDir, true, {
          prepare: () => revalidateRequest(event),
          path: (path) => {
            ipcSecurity.current(ticket)
            fileAuthority.check(
              event.sender.id,
              path,
              pathContains(destination, canonicalPath(path)) ? 'write' : 'read',
              true
            )
          }
        })
        await emitAddedFileOperationChange(
          event.sender.id,
          watchService.getRootPath(event.sender.id),
          destPath
        )

        if (statSync(destPath).isDirectory()) notifyDatabaseRegistryChanged(event.sender.id)
        return { success: true, destPath }
      } catch (err) {
        console.error('[IPC] file copy error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to copy'
        }
      }
    }
  )

  // Import external file (preserves original name, conflict → "name 2.ext")
  ipcMain.handle(
    IPC_CHANNELS.FILE_IMPORT,
    async (event, req: ImportFileRequest): Promise<ImportFileResult> => {
      try {
        const { sourcePath, destDir } = req

        // Validate destination is inside the current workspace
        const workspacePath = windowWorkspaceContexts.get(event.sender.id)
        if (!workspacePath || !isPathWithinWorkspace(workspacePath, destDir)) {
          return { success: false, error: 'Destination is outside the current workspace' }
        }

        if (!existsSync(sourcePath)) {
          return { success: false, error: 'Source not found' }
        }

        const ticket = ipcSecurity.capture(event)
        const destination = canonicalPath(destDir)
        const destPath = await copyIntoDirectory(sourcePath, destDir, false, {
          prepare: () => revalidateRequest(event),
          path: (path) => {
            ipcSecurity.current(ticket)
            fileAuthority.check(
              event.sender.id,
              path,
              pathContains(destination, canonicalPath(path)) ? 'write' : 'source',
              true
            )
          }
        })
        await emitAddedFileOperationChange(event.sender.id, workspacePath, destPath)

        if (statSync(destPath).isDirectory()) notifyDatabaseRegistryChanged(event.sender.id)
        return { success: true, destPath }
      } catch (err) {
        console.error('[IPC] file import error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to import file'
        }
      }
    }
  )

  // Delete file or folder (move to trash)
  ipcMain.handle(
    IPC_CHANNELS.FILE_DELETE,
    async (event, req: DeleteFileRequest): Promise<DeleteFileResult> => {
      if (!watchService.checkRootAvailable(event.sender.id))
        return { success: false, error: 'Workspace folder not found', code: 'UNKNOWN' }
      let undoToken: string | null = null
      try {
        const { filePath } = req
        if (!(await createExactCaseProbe().exists(filePath))) {
          return { success: false, error: 'File not found', code: 'NOT_FOUND' }
        }
        const targetStat = lstatSync(filePath)
        undoToken =
          req.captureUndo && !req.permanent
            ? await deleteSnapshots.capture(filePath, event.sender.id)
            : null
        if (req.requireUndo && !undoToken)
          return {
            success: false,
            code: 'UNKNOWN',
            error: 'This item exceeds the undo snapshot limits'
          }
        await revalidateRequest(event)
        if (req.permanent) {
          await rm(filePath, { recursive: true, force: false })
        } else {
          try {
            await shell.trashItem(filePath)
          } catch (trashErr) {
            if (undoToken) deleteSnapshots.discard([undoToken], event.sender.id)
            console.error('[IPC] file delete: trash failed:', trashErr)
            return {
              success: false,
              error: trashErr instanceof Error ? trashErr.message : 'Failed to move to Trash',
              code: 'TRASH_FAILED'
            }
          }
        }
        const deleteRootPath = watchService.getRootPath(event.sender.id)
        if (deleteRootPath && isPathWithinWorkspace(deleteRootPath, filePath)) {
          const deletedRel = relative(deleteRootPath, filePath).split(sep).join('/')
          if (deletedRel && !deletedRel.startsWith('..')) {
            await customPageHost.removePaths(deleteRootPath, [deletedRel]).catch((grantErr) => {
              console.error('[IPC] file delete: failed to remove page grants:', grantErr)
            })
          }
        }
        emitDeletedFileOperationChange(
          event.sender.id,
          watchService.getRootPath(event.sender.id),
          filePath,
          targetStat.isDirectory()
        )
        return { success: true, undoToken }
      } catch (err) {
        if (undoToken) deleteSnapshots.discard([undoToken], event.sender.id)
        console.error('[IPC] file delete error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to delete',
          code: 'UNKNOWN'
        }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.FILE_DISCARD_SNAPSHOTS, (event, { tokens }: { tokens: string[] }) => {
    deleteSnapshots.discard(tokens, event.sender.id)
  })

  ipcMain.handle(
    IPC_CHANNELS.FILE_VALIDATE_UNDO,
    async (event, req: { paths: string[]; tokens: string[] }) => {
      const probe = createExactCaseProbe()
      const paths = Object.fromEntries(
        await Promise.all(
          req.paths.map(async (path) => [
            path,
            {
              exists: await probe.exists(path),
              occupied: existsSync(path) || (await probe.exists(path)),
              fingerprint: await fileFingerprint(path)
            }
          ])
        )
      )
      return {
        paths,
        tokens: Object.fromEntries(
          req.tokens.map((token) => [token, deleteSnapshots.has(token, event.sender.id)])
        )
      }
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.FILE_RESTORE_SNAPSHOT,
    async (event, { token }: { token: string }) => {
      try {
        const ticket = ipcSecurity.capture(event)
        const path = await deleteSnapshots.restore(token, event.sender.id, (target) => {
          ipcSecurity.current(ticket)
          fileAuthority.check(event.sender.id, target, 'write', true)
        })
        const root = watchService.getRootPath(event.sender.id)
        await emitAddedFileOperationChange(event.sender.id, root, path)
        if (root) event.sender.send(IPC_CHANNELS.DB_REGISTRY_CHANGED, { workspacePath: root })
        return { success: true }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Restore failed'
        return {
          success: false,
          error: message,
          code: message === 'CONFLICT_EXISTS' ? 'CONFLICT_EXISTS' : 'UNKNOWN'
        }
      }
    }
  )

  ipcMain.handle(IPC_CHANNELS.FILE_REVEAL, async (_event, req: RevealFileRequest) => {
    if (typeof req.filePath !== 'string' || !existsSync(req.filePath)) {
      return { success: false, error: 'File not found' }
    }
    shell.showItemInFolder(req.filePath)
    return { success: true }
  })

  ipcMain.handle(
    IPC_CHANNELS.FILE_OPEN_IN_DEFAULT_APP,
    async (event, req: OpenFileInDefaultAppRequest): Promise<OpenFileInDefaultAppResult> => {
      try {
        const { filePath } = req
        const workspacePath = windowWorkspaceContexts.get(event.sender.id)

        if (!existsSync(filePath)) {
          return { success: false, error: 'File not found' }
        }

        const fileStat = await stat(filePath)
        if (!fileStat.isFile()) {
          return { success: false, error: 'Not a file' }
        }

        if (workspacePath) {
          const isInsideWorkspace = await isRealPathWithinWorkspace(workspacePath, filePath)
          if (!isInsideWorkspace) {
            return { success: false, error: 'File must be inside the current workspace' }
          }
        }

        if (
          EXTENSIONS_THAT_RUN.has(extname(filePath).toLowerCase()) ||
          (!extname(filePath) && (fileStat.mode & 0o111) !== 0)
        ) {
          const owner = BrowserWindow.fromWebContents(event.sender)
          const options = {
            type: 'warning' as const,
            message: 'Open a file that may run a program?',
            detail: filePath,
            buttons: ['Open', 'Cancel'],
            defaultId: 1,
            cancelId: 1
          }
          const choice = await (owner
            ? dialog.showMessageBox(owner, options)
            : dialog.showMessageBox(options))
          if (choice.response !== 0) return { success: true }
          await revalidateRequest(event)
        }
        const error = await shell.openPath(filePath)
        return error ? { success: false, error } : { success: true }
      } catch (err) {
        console.error('[IPC] open file in default app error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to open file'
        }
      }
    }
  )

  // Read file paths from system clipboard (for Finder copy-paste)
  ipcMain.handle(
    IPC_CHANNELS.CLIPBOARD_READ_FILE_PATHS,
    async (event): Promise<ReadClipboardFilePathsResult> => {
      try {
        const filePaths = (await clipboardFilePaths(await clipboard.read())).filter((path) => {
          try {
            fileAuthority.check(event.sender.id, path, 'source')
            return true
          } catch {
            return false
          }
        })
        return { success: true, filePaths }
      } catch (err) {
        console.error('[IPC] clipboard read file paths error:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : 'Failed to read clipboard'
        }
      }
    }
  )
}
