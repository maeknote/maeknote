import { useFileUndoStore } from '../stores/fileUndoStore'
import type { FileUndoStep } from '../utils/fileUndoOps'
// useExplorerShortcuts - Keyboard shortcuts for explorer file operations

import { useEffect, useCallback, type RefObject } from 'react'
import type { TreeApi } from 'react-arborist'
import { useToast } from '@renderer/shared/components'
import { useFileOperations } from './useFileOperations'
import { useRequestTrash } from './useRequestTrash'
import { useWorkspaceStore } from '../stores/workspaceStore'
import { useClipboardStore } from '../stores/clipboardStore'
import type { FileNode as FileNodeType } from '../types'
import {
  isWorkspaceSettingsPath,
  WORKSPACE_SETTINGS_MANAGED_MESSAGE
} from '../utils/workspaceSettings'

export function useExplorerShortcuts<T extends FileNodeType>(
  treeRef: RefObject<TreeApi<T> | null>
): void {
  const { duplicateFiles, copyItemsToClipboard, pasteFile } = useFileOperations()
  const requestTrash = useRequestTrash()
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  const { showToast } = useToast()

  // Import files from system clipboard (Finder Cmd+C → app Cmd+V)
  const importFromSystemClipboard = useCallback(
    async (destDir: string) => {
      const clipboard = await window.api.readClipboardFilePaths()
      if (!clipboard.success || clipboard.filePaths.length === 0) {
        showToast('Nothing to paste', 'info')
        return
      }

      let successCount = 0
      let failCount = 0
      const steps: FileUndoStep[] = []

      for (const filePath of clipboard.filePaths) {
        try {
          const result = await window.api.importFile(filePath, destDir)
          if (result.success) {
            steps.push({ kind: 'copy', created: result.destPath })
            successCount++
          } else {
            failCount++
            console.error('[Paste] import failed:', result.error)
          }
        } catch {
          failCount++
        }
      }

      useFileUndoStore.getState().record(`Import ${steps.length} items`, steps)
      if (failCount > 0) {
        showToast(`Pasted ${successCount} file(s), ${failCount} failed`, 'error')
      } else if (successCount > 1) {
        showToast(`Pasted ${successCount} files`, 'success')
      } else if (successCount === 1) {
        showToast('File pasted', 'success')
      }
    },
    [showToast]
  )

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      // Skip when typing in input/textarea/contenteditable
      const target = e.target as HTMLElement
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) {
        return
      }
      // Keys inside a modal dialog (e.g. Enter on a confirm button) belong to the dialog.
      if (target.closest('[role="dialog"], [role="alertdialog"]')) return
      // A focused control outside the tree keeps its own keys (Enter/Space activate it).
      if (
        !target.closest('[role="tree"]') &&
        target.closest('button, a[href], select, [role="button"], [role="menuitem"], [role="tab"]')
      ) {
        return
      }

      const tree = treeRef.current
      if (!tree) return

      const isMeta = e.metaKey || e.ctrlKey
      if (isMeta && e.key.toLowerCase() === 'z' && target.closest('[role="tree"]')) {
        e.preventDefault()
        e.stopPropagation()
        useFileUndoStore.getState().request(e.shiftKey ? 'redo' : 'undo')
        return
      }

      if (isMeta && e.key.toLowerCase() === 'd' && target.closest('[role="tree"]')) {
        e.preventDefault()
        void duplicateFiles(
          tree.selectedNodes
            .filter((node) => !isWorkspaceSettingsPath(node.id, rootPath))
            .map((node) => node.id)
        )
        return
      }

      // Cmd+V: Paste (works even with no selection → paste to root)
      if (isMeta && e.key === 'v') {
        e.preventDefault()

        // Determine destination directory
        const selectedNodes = tree.selectedNodes
        let destDir = rootPath
        if (selectedNodes.length > 0) {
          const node = selectedNodes[0]
          destDir = node.data.isDir ? node.id : (node.data.parent ?? rootPath)
        }
        if (!destDir) return
        if (isWorkspaceSettingsPath(destDir, rootPath)) {
          showToast(WORKSPACE_SETTINGS_MANAGED_MESSAGE, 'info')
          return
        }

        // Priority 1: Internal clipboard (app copy-paste)
        const { copiedItems, copiedPath } = useClipboardStore.getState()
        if (copiedItems.length > 0 || copiedPath) {
          pasteFile(destDir)
          return
        }

        // Priority 2: System clipboard (Finder copy-paste)
        void importFromSystemClipboard(destDir)
        return
      }

      const selectedNodes = tree.selectedNodes
      if (selectedNodes.length === 0) return
      const node = selectedNodes[0]

      // Cmd+C: Copy
      if (isMeta && e.key === 'c') {
        e.preventDefault()
        copyItemsToClipboard(
          selectedNodes.map((selectedNode) => ({
            path: selectedNode.id,
            isDir: selectedNode.data.isDir
          }))
        )
        return
      }

      // Enter: Rename (triggers inline edit)
      if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
        e.preventDefault()
        if (isWorkspaceSettingsPath(node.id, rootPath)) {
          showToast(WORKSPACE_SETTINGS_MANAGED_MESSAGE, 'info')
          return
        }
        node.edit()
        return
      }

      // Cmd+Backspace: Move the selection to Trash (after confirmation)
      if (isMeta && e.key === 'Backspace') {
        e.preventDefault()
        requestTrash(selectedNodes.map((selectedNode) => selectedNode.data))
        return
      }
    },
    [
      duplicateFiles,
      treeRef,
      copyItemsToClipboard,
      pasteFile,
      requestTrash,
      rootPath,
      importFromSystemClipboard,
      showToast
    ]
  )

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [handleKeyDown])
}
