// useMoveFile - Hook for moving files and folders via IPC

import { useState, useCallback } from 'react'
import { useToast } from '@renderer/shared/components'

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
        const result = await window.api.moveFile(sourcePath, destPath)

        if (!result.success) {
          showToast(result.error, 'error')
          return false
        }

        // UI update happens via FileWatcher
        return true
      } catch (err) {
        showToast('파일 이동 중 오류가 발생했습니다', 'error')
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
          const result = await window.api.moveFile(item.sourcePath, item.destPath)

          if (result.success) {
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
          showToast(`${success}개 이동 완료, ${failed}개 실패`, 'info')
        } else if (failed > 1) {
          showToast(`${failed}개 파일 이동 실패`, 'error')
        }

        return { success, failed }
      } catch (err) {
        showToast('파일 이동 중 오류가 발생했습니다', 'error')
        return { success, failed: items.length - success }
      } finally {
        setIsMoving(false)
      }
    },
    [showToast]
  )

  return { moveFile, moveFiles, isMoving }
}
