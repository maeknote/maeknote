import { captureUndoMetadata } from '../utils/fileUndoMetadata'
import { useFileUndoStore } from '../stores/fileUndoStore'
import type { FileUndoStep } from '../utils/fileUndoOps'
// useFileOperations - Hook for file context menu operations via IPC

import { useCallback } from 'react'
import { useToast } from '@renderer/shared/components'
import { useTabStore } from '@renderer/features/editor/stores/tabStore'
import { useHeadingCollapseStore } from '../../editor/stores/headingCollapseStore'
import {
  describeUnsavedOutcome,
  runPathChangeAfterSave
} from '../../editor/services/tabSaveService'
import { isTabDirty } from '@renderer/features/editor/utils/frontmatter'
import { finishLinkUpdate, saveNotesBeforeMove } from '../../editor/services/linkUpdates'
import { useClipboardStore, type ClipboardItem } from '../stores/clipboardStore'
import { useWorkspaceStore } from '../stores/workspaceStore'
import { useFolderAppearanceStore } from '../stores/folderAppearanceStore'
import { useFavoritesStore } from '../stores/favoritesStore'
import { dirname, join } from '../../../lib/pathUtils'
import { resolveCreateTargetDir } from '../utils/createTargetDir'
import { deleteWithTabs, type DeleteOutcome } from '../utils/deleteWithTabs'

interface FileOperationOptions {
  permanent?: boolean
  recordUndo?: boolean
  requireSnapshot?: boolean
  steps?: FileUndoStep[]
  onSnapshot?: (token: string | null) => void
}
interface UseFileOperationsReturn {
  duplicateFiles: (paths: string[]) => Promise<void>
  deleteFile: (filePath: string, options?: FileOperationOptions) => Promise<DeleteOutcome>
  copyToClipboard: (filePath: string, isDir: boolean) => void
  copyItemsToClipboard: (items: ClipboardItem[]) => void
  pasteFile: (targetDir: string) => Promise<boolean>
  renameFile: (oldPath: string, newName: string, options?: FileOperationOptions) => Promise<boolean>
  createNewFile: (parentDir: string) => Promise<string | null>
  createNewFolder: (parentDir: string) => Promise<string | null>
  createNewFileInContext: () => Promise<string | null>
  createNewFolderInContext: () => Promise<string | null>
}

export function useFileOperations(): UseFileOperationsReturn {
  const { showToast } = useToast()

  const duplicateFiles = useCallback(
    async (paths: string[]): Promise<void> => {
      const unique = [...new Set(paths)].filter(
        (path, _, all) =>
          !all.some((ancestor) => ancestor !== path && path.startsWith(`${ancestor}/`))
      )
      if (!unique.length) return
      let failed = 0
      const steps: FileUndoStep[] = []
      for (const path of unique) {
        try {
          const saved = await runPathChangeAfterSave(path, () =>
            window.api.copyFile(path, dirname(path))
          )
          if (!saved.ok || !saved.value.success) failed++
          else steps.push({ kind: 'copy', created: saved.value.destPath })
        } catch {
          failed++
        }
      }
      useFileUndoStore.getState().record(`Duplicate ${steps.length} items`, steps)
      showToast(
        failed
          ? `${failed} item(s) could not be duplicated`
          : `Duplicated ${unique.length} item(s)`,
        failed ? 'error' : 'success'
      )
    },
    [showToast]
  )

  const deleteFile = useCallback(
    async (filePath: string, options: FileOperationOptions = {}): Promise<DeleteOutcome> => {
      const tabState = useTabStore.getState()
      const metadata = captureUndoMetadata(filePath)
      const outcome = await deleteWithTabs(
        filePath,
        {
          getTabs: () =>
            tabState.getTabsUnderPath(filePath).map((t) => ({ id: t.id, dirty: isTabDirty(t) })),
          closeTabs: (ids) => {
            if (ids.length === 0) return
            tabState.closeTabs(ids)
          },
          deleteFile: (path, captureUndo, opts) => window.api.deleteFile(path, captureUndo, opts),
          onDeleted: async (path) => {
            await useFolderAppearanceStore.getState().removePath(path)
            await useFavoritesStore.getState().removePath(path)
            useHeadingCollapseStore.getState().forgetPath(path)
          }
        },
        {
          permanent: options.permanent,
          captureUndo: !options.permanent,
          requireUndo: options.requireSnapshot
        }
      )

      switch (outcome.status) {
        case 'blocked-dirty':
          showToast('Save or discard changes before deleting', 'error')
          break
        case 'deleted':
          options.onSnapshot?.(outcome.undoToken ?? null)
          if (options.recordUndo !== false && !options.permanent) {
            const step: FileUndoStep = {
              kind: 'delete',
              path: filePath,
              snapshotToken: outcome.undoToken ?? null,
              metadata
            }
            if (options.steps) options.steps.push(step)
            else if (outcome.undoToken)
              useFileUndoStore.getState().record(`Delete ${filePath.split('/').pop()}`, [step])
          }
          break
        case 'error':
          showToast(outcome.error, 'error')
          break
        // 'trash-failed' and 'not-found' are handled by the caller.
      }
      return outcome
    },
    [showToast]
  )

  const copyToClipboard = useCallback((filePath: string, isDir: boolean) => {
    useClipboardStore.getState().setCopied(filePath, isDir)
  }, [])

  const copyItemsToClipboard = useCallback((items: ClipboardItem[]) => {
    useClipboardStore.getState().setCopiedItems(items)
  }, [])

  const pasteFile = useCallback(
    async (targetDir: string): Promise<boolean> => {
      const { copiedItems, copiedPath, copiedIsDir } = useClipboardStore.getState()
      const items =
        copiedItems.length > 0 && copiedPath
          ? copiedItems
          : copiedPath
            ? [{ path: copiedPath, isDir: copiedIsDir }]
            : []
      if (items.length === 0) {
        showToast('Nothing copied to clipboard', 'info')
        return false
      }
      try {
        let successCount = 0
        let failCount = 0
        const steps: FileUndoStep[] = []

        for (const item of items) {
          try {
            const result = await window.api.copyFile(item.path, targetDir)
            if (result.success) {
              steps.push({ kind: 'copy', created: result.destPath })
              successCount++
            } else {
              failCount++
              console.error('[Paste] copy failed:', result.error)
            }
          } catch {
            failCount++
          }
        }

        useFileUndoStore.getState().record(`Paste ${steps.length} items`, steps)
        if (failCount > 0) {
          showToast(`Pasted ${successCount} item(s), ${failCount} failed`, 'error')
          return successCount > 0
        }
        if (successCount > 1) {
          showToast(`Pasted ${successCount} items`, 'success')
        }
        return successCount > 0
      } catch {
        showToast('An error occurred while pasting', 'error')
        return false
      }
    },
    [showToast]
  )

  const renameFile = useCallback(
    async (
      oldPath: string,
      newName: string,
      options: FileOperationOptions = {}
    ): Promise<boolean> => {
      const dir = dirname(oldPath)
      const newPath = join(dir, newName)
      if (oldPath === newPath) return true
      try {
        // Open notes under the path are saved first and wait during the move.
        await saveNotesBeforeMove()
        const moved = await runPathChangeAfterSave(oldPath, async () => {
          const result = await window.api.moveFile(oldPath, newPath)
          if (result.success) useTabStore.getState().rebasePaths(oldPath, newPath)
          return result
        })
        if (!moved.ok) {
          showToast(describeUnsavedOutcome(moved.outcome), 'error')
          return false
        }
        if (!moved.value.success) {
          showToast(moved.value.error, 'error')
          return false
        }
        await useFolderAppearanceStore.getState().rebasePath(oldPath, newPath)
        await useFavoritesStore.getState().rebasePath(oldPath, newPath)
        await finishLinkUpdate(moved.value.linksUpdated, (message) => showToast(message, 'info'))
        if (options.recordUndo !== false)
          useFileUndoStore
            .getState()
            .record(`Rename ${newName}`, [{ kind: 'move', from: oldPath, to: newPath }])
        return true
      } catch {
        showToast('An error occurred while renaming', 'error')
        return false
      }
    },
    [showToast]
  )

  const createNewFile = useCallback(
    async (parentDir: string): Promise<string | null> => {
      let name = 'Untitled.md'
      let filePath = join(parentDir, name)
      let counter = 2

      try {
        let result = await window.api.createFile(filePath)
        while (!result.success && counter <= 99) {
          name = `Untitled ${counter}.md`
          filePath = join(parentDir, name)
          result = await window.api.createFile(filePath)
          counter++
        }
        if (!result.success) {
          showToast('Failed to create note', 'error')
          return null
        }
        useFileUndoStore.getState().record(`Create ${name}`, [
          {
            kind: 'create',
            path: filePath,
            isDir: false,
            fingerprint: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
          }
        ])
        useWorkspaceStore.getState().setPendingEditNodeId(filePath)
        return filePath
      } catch {
        showToast('An error occurred while creating file', 'error')
        return null
      }
    },
    [showToast]
  )

  const createNewFolder = useCallback(
    async (parentDir: string): Promise<string | null> => {
      let name = 'New Folder'
      let folderPath = join(parentDir, name)
      let counter = 2

      try {
        let result = await window.api.createFolder(folderPath)
        while (!result.success && counter <= 99) {
          name = `New Folder ${counter}`
          folderPath = join(parentDir, name)
          result = await window.api.createFolder(folderPath)
          counter++
        }
        if (!result.success) {
          showToast('Failed to create folder', 'error')
          return null
        }
        useFileUndoStore
          .getState()
          .record(`Create ${name}`, [
            { kind: 'create', path: folderPath, isDir: true, fingerprint: 'empty-directory' }
          ])
        useWorkspaceStore.getState().setPendingEditNodeId(folderPath)
        return folderPath
      } catch {
        showToast('An error occurred while creating folder', 'error')
        return null
      }
    },
    [showToast]
  )

  const createNewFileInContext = useCallback(async (): Promise<string | null> => {
    const { rootPath, files, createContextDir } = useWorkspaceStore.getState()
    const targetDir = resolveCreateTargetDir({ rootPath, files, createContextDir })
    if (!targetDir) return null
    return createNewFile(targetDir)
  }, [createNewFile])

  const createNewFolderInContext = useCallback(async (): Promise<string | null> => {
    const { rootPath, files, createContextDir } = useWorkspaceStore.getState()
    const targetDir = resolveCreateTargetDir({ rootPath, files, createContextDir })
    if (!targetDir) return null
    return createNewFolder(targetDir)
  }, [createNewFolder])

  return {
    duplicateFiles,
    deleteFile,
    copyToClipboard,
    copyItemsToClipboard,
    pasteFile,
    renameFile,
    createNewFile,
    createNewFolder,
    createNewFileInContext,
    createNewFolderInContext
  }
}
