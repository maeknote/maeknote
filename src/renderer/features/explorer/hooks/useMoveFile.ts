import { flushCsv } from '@renderer/features/spreadsheet'
// useMoveFile - Hook for moving files and folders via IPC

import { useState, useCallback } from 'react'
import { useToast } from '@renderer/shared/components'
import { useTabStore } from '@renderer/features/editor/stores/tabStore'
import { useFolderAppearanceStore } from '../stores/folderAppearanceStore'

interface MoveItem {
  sourcePath: string
  destPath: string
}

interface UseMoveFileReturn {
  /** Move a single file or folder */
  moveFile: (sourcePath: string, destPath: string) => Promise<boolean>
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
    async (sourcePath: string, destPath: string): Promise<boolean> => {
      setIsMoving(true)

      try {
        if (!(await flushCsv(sourcePath))) {
          showToast('Save the CSV draft before moving.', 'error')
          return false
        }
        const result = await window.api.moveFile(sourcePath, destPath)

        if (!result.success) {
          showToast(result.error, 'error')
          return false
        }

        useTabStore.getState().rebasePaths(sourcePath, destPath)
        await useFolderAppearanceStore.getState().rebasePath(sourcePath, destPath)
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

      try {
        for (const item of items) {
          if (!(await flushCsv(item.sourcePath))) {
            failed++
            continue
          }
          const result = await window.api.moveFile(item.sourcePath, item.destPath)

          if (result.success) {
            useTabStore.getState().rebasePaths(item.sourcePath, item.destPath)
            await useFolderAppearanceStore.getState().rebasePath(item.sourcePath, item.destPath)
            success++
          } else {
            failed++
            // Only show first error toast (avoid flooding)
            if (failed === 1) {
              showToast(result.error, 'error')
            }
          }
        }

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
        setIsMoving(false)
      }
    },
    [showToast]
  )

  return { moveFile, moveFiles, isMoving }
}
