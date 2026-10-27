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
import { useClipboardStore, type ClipboardItem } from '../stores/clipboardStore'
import { useWorkspaceStore } from '../stores/workspaceStore'
import { useFolderAppearanceStore } from '../stores/folderAppearanceStore'
import { useFavoritesStore } from '../stores/favoritesStore'
import { dirname, join } from '../../../lib/pathUtils'
import { resolveCreateTargetDir } from '../utils/createTargetDir'

interface UseFileOperationsReturn {
  duplicateFiles: (paths: string[]) => Promise<void>
  deleteFile: (filePath: string) => Promise<boolean>
  copyToClipboard: (filePath: string, isDir: boolean) => void
  copyItemsToClipboard: (items: ClipboardItem[]) => void
  pasteFile: (targetDir: string) => Promise<boolean>
  renameFile: (oldPath: string, newName: string) => Promise<boolean>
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
      for (const path of unique) {
        const saved = await runPathChangeAfterSave(path, () =>
          window.api.copyFile(path, dirname(path))
        )
        if (!saved.ok || !saved.value.success) failed++
      }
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
    async (filePath: string): Promise<boolean> => {
      try {
        const tabState = useTabStore.getState()
        const affectedTabs = tabState.getTabsUnderPath(filePath)

        const unsaved = affectedTabs.filter((t) => isTabDirty(t))
        if (unsaved.length > 0) {
          showToast('Save or discard changes before deleting', 'error')
          return false
        }

        const hadOpenTabs = affectedTabs.length > 0
        if (hadOpenTabs) {
          tabState.closeTabs(affectedTabs.map((t) => t.id))
        }

        const result = await window.api.deleteFile(filePath)
        if (!result.success) {
          if (result.code === 'NOT_FOUND') {
            return true
          }
          showToast(result.error, 'error')
          return false
        }

        await useFolderAppearanceStore.getState().removePath(filePath)
        await useFavoritesStore.getState().removePath(filePath)
        useHeadingCollapseStore.getState().forgetPath(filePath)
        if (hadOpenTabs) {
          showToast('Moved to Trash', 'info')
        }
        return true
      } catch {
        showToast('An error occurred while deleting', 'error')
        return false
      }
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

        for (const item of items) {
          const result = await window.api.copyFile(item.path, targetDir)
          if (result.success) {
            successCount++
          } else {
            failCount++
            console.error('[Paste] copy failed:', result.error)
          }
        }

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
    async (oldPath: string, newName: string): Promise<boolean> => {
      const dir = dirname(oldPath)
      const newPath = join(dir, newName)
      if (oldPath === newPath) return true
      try {
        // Open notes under the path are saved first and wait during the move.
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
          showToast('Failed to create file', 'error')
          return null
        }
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
