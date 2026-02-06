// useFileOperations - Hook for file context menu operations via IPC

import { useCallback } from 'react'
import { useToast } from '@renderer/shared/components'
import { useClipboardStore } from '../stores/clipboardStore'
import { dirname, join } from '../../../lib/pathUtils'

interface UseFileOperationsReturn {
  deleteFile: (filePath: string) => Promise<boolean>
  copyToClipboard: (filePath: string, isDir: boolean) => void
  pasteFile: (targetDir: string) => Promise<boolean>
  renameFile: (oldPath: string, newName: string) => Promise<boolean>
  createNewFile: (parentDir: string) => Promise<string | null>
  createNewFolder: (parentDir: string) => Promise<string | null>
}

export function useFileOperations(): UseFileOperationsReturn {
  const { showToast } = useToast()

  const deleteFile = useCallback(
    async (filePath: string): Promise<boolean> => {
      try {
        const result = await window.api.deleteFile(filePath)
        if (!result.success) {
          showToast(result.error, 'error')
          return false
        }
        return true
      } catch {
        showToast('삭제 중 오류가 발생했습니다', 'error')
        return false
      }
    },
    [showToast]
  )

  const copyToClipboard = useCallback(
    (filePath: string, isDir: boolean) => {
      useClipboardStore.getState().setCopied(filePath, isDir)
    },
    []
  )

  const pasteFile = useCallback(
    async (targetDir: string): Promise<boolean> => {
      const { copiedPath } = useClipboardStore.getState()
      if (!copiedPath) {
        showToast('복사된 항목이 없습니다', 'info')
        return false
      }
      try {
        const result = await window.api.copyFile(copiedPath, targetDir)
        if (!result.success) {
          showToast(result.error, 'error')
          return false
        }
        return true
      } catch {
        showToast('붙여넣기 중 오류가 발생했습니다', 'error')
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
        const result = await window.api.moveFile(oldPath, newPath)
        if (!result.success) {
          showToast(result.error, 'error')
          return false
        }
        return true
      } catch {
        showToast('이름 변경 중 오류가 발생했습니다', 'error')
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
          showToast('파일 생성에 실패했습니다', 'error')
          return null
        }
        return filePath
      } catch {
        showToast('파일 생성 중 오류가 발생했습니다', 'error')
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
          showToast('폴더 생성에 실패했습니다', 'error')
          return null
        }
        return folderPath
      } catch {
        showToast('폴더 생성 중 오류가 발생했습니다', 'error')
        return null
      }
    },
    [showToast]
  )

  return { deleteFile, copyToClipboard, pasteFile, renameFile, createNewFile, createNewFolder }
}
