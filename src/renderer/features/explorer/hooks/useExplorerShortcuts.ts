// useExplorerShortcuts - Keyboard shortcuts for explorer file operations

import { useEffect, useCallback, type RefObject } from 'react'
import type { TreeApi } from 'react-arborist'
import { useFileOperations } from './useFileOperations'
import { useWorkspaceStore } from '../stores/workspaceStore'

export function useExplorerShortcuts(treeRef: RefObject<TreeApi<any> | null>): void {
  const { deleteFile, copyToClipboard, pasteFile } = useFileOperations()
  const rootPath = useWorkspaceStore((s) => s.rootPath)

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      // Skip when typing in input/textarea/contenteditable
      const target = e.target as HTMLElement
      if (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable
      ) {
        return
      }

      const tree = treeRef.current
      if (!tree) return

      const isMeta = e.metaKey

      // Cmd+V: Paste (works even with no selection → paste to root)
      if (isMeta && e.key === 'v') {
        e.preventDefault()
        const selectedNodes = tree.selectedNodes
        if (selectedNodes.length > 0) {
          const node = selectedNodes[0]
          const destDir = node.data.isDir ? node.id : (node.data.parent ?? rootPath)
          if (destDir) pasteFile(destDir)
        } else if (rootPath) {
          pasteFile(rootPath)
        }
        return
      }

      const selectedNodes = tree.selectedNodes
      if (selectedNodes.length === 0) return
      const node = selectedNodes[0]

      // Cmd+C: Copy
      if (isMeta && e.key === 'c') {
        e.preventDefault()
        copyToClipboard(node.id, node.data.isDir)
        return
      }

      // Enter: Rename (triggers inline edit)
      if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
        e.preventDefault()
        node.edit()
        return
      }

      // Cmd+Backspace: Delete (move to trash)
      if (isMeta && e.key === 'Backspace') {
        e.preventDefault()
        deleteFile(node.id)
        return
      }
    },
    [treeRef, copyToClipboard, pasteFile, deleteFile, rootPath]
  )

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [handleKeyDown])
}
