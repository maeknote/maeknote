import { useFileUndoStore } from '../stores/fileUndoStore'
import type { FileUndoStep } from '../utils/fileUndoOps'
// useMoveFile - Hook for moving files and folders via IPC

import { useState, useCallback } from 'react'
import { useToast } from '@renderer/shared/components'
import { useTabStore } from '@renderer/features/editor/stores/tabStore'
import {
  describeUnsavedOutcome,
  runPathChangeAfterSave
} from '../../editor/services/tabSaveService'
import { finishLinkUpdate, saveNotesBeforeMove } from '../../editor/services/linkUpdates'
import type { LinksUpdated } from '@shared/types'
import { useFolderAppearanceStore } from '../stores/folderAppearanceStore'
import { useFavoritesStore } from '../stores/favoritesStore'

interface MoveItem {
  sourcePath: string
  destPath: string
}

interface UseMoveFileReturn {
  /** Move a single file or folder */
  moveFile: (
    sourcePath: string,
    destPath: string,
    options?: { recordUndo?: boolean }
  ) => Promise<boolean>
  /** Move multiple files or folders (sequential execution) */
  moveFiles: (items: MoveItem[]) => Promise<{ success: number; failed: number }>
  /** True while move operation is in progress */
  isMoving: boolean
}

/**
 * Hook for moving files and folders with toast notifications.
 * Uses IPC to request main process to perform the actual move.
 * UI updates happen automatically via FileWatcher.
 */
export function useMoveFile(): UseMoveFileReturn {
  const { showToast } = useToast()
  const [isMoving, setIsMoving] = useState(false)

  // Single file move
  const moveFile = useCallback(
    async (
      sourcePath: string,
      destPath: string,
      options: { recordUndo?: boolean } = {}
    ): Promise<boolean> => {
      setIsMoving(true)

      try {
        await saveNotesBeforeMove()
        const moved = await runPathChangeAfterSave(sourcePath, async () => {
          const result = await window.api.moveFile(sourcePath, destPath)
          if (result.success) useTabStore.getState().rebasePaths(sourcePath, destPath)
          return result
        })
        if (!moved.ok) {
          showToast(describeUnsavedOutcome(moved.outcome), 'error')
          return false
        }
        const result = moved.value

        if (!result.success) {
          showToast(result.error, 'error')
          return false
        }

        await useFolderAppearanceStore.getState().rebasePath(sourcePath, destPath)
        await useFavoritesStore.getState().rebasePath(sourcePath, destPath)
        await finishLinkUpdate(result.linksUpdated, (message) => showToast(message, 'info'))
        if (options.recordUndo !== false)
          useFileUndoStore
            .getState()
            .record('Move item', [{ kind: 'move', from: sourcePath, to: destPath }])
        return true
      } catch {
        showToast('An error occurred while moving file', 'error')
        return false
      } finally {
        setIsMoving(false)
      }
    },
    [showToast]
  )

  // Multiple files move (sequential)
  const moveFiles = useCallback(
    async (items: MoveItem[]): Promise<{ success: number; failed: number }> => {
      setIsMoving(true)
      let success = 0
      let failed = 0
      const steps: FileUndoStep[] = []
      const linksUpdated: LinksUpdated = { files: [], links: 0 }

      try {
        await saveNotesBeforeMove()
        for (const item of items) {
          const moved = await runPathChangeAfterSave(item.sourcePath, async () => {
            const moveResult = await window.api.moveFile(item.sourcePath, item.destPath)
            if (moveResult.success) {
              useTabStore.getState().rebasePaths(item.sourcePath, item.destPath)
            }
            return moveResult
          })
          const result = moved.ok
            ? moved.value
            : { success: false as const, error: describeUnsavedOutcome(moved.outcome) }

          if (result.success) {
            await useFolderAppearanceStore.getState().rebasePath(item.sourcePath, item.destPath)
            await useFavoritesStore.getState().rebasePath(item.sourcePath, item.destPath)
            steps.push({ kind: 'move', from: item.sourcePath, to: item.destPath })
            if (result.linksUpdated) {
              linksUpdated.files.push(...result.linksUpdated.files)
              linksUpdated.links += result.linksUpdated.links
            }
            success++
          } else {
            failed++
            // Only show first error toast (avoid flooding)
            if (failed === 1) {
              showToast(result.error, 'error')
            }
          }
        }

        // A note rewritten for one item may have moved with a later one; its
        // old path matches no tab and is skipped.
        linksUpdated.files = [...new Set(linksUpdated.files)]
        await finishLinkUpdate(linksUpdated, (message) => {
          if (failed === 0) showToast(message, 'info')
        })

        // Summary toast for partial success
        if (success > 0 && failed > 0) {
          showToast(`${success} moved, ${failed} failed`, 'info')
        } else if (failed > 1) {
          showToast(`Failed to move ${failed} file(s)`, 'error')
        }

        return { success, failed }
      } catch {
        showToast('An error occurred while moving files', 'error')
        return { success, failed: items.length - success }
      } finally {
        useFileUndoStore.getState().record(`Move ${steps.length} items`, steps)
        setIsMoving(false)
      }
    },
    [showToast]
  )

  return { moveFile, moveFiles, isMoving }
}
