import { useFileUndoStore } from '../stores/fileUndoStore'
import type { FileUndoStep } from '../utils/fileUndoOps'
import { useCallback, useEffect, useRef, type DragEvent } from 'react'
import { type TreeApi } from 'react-arborist'
import { useToast } from '@renderer/shared/components'
import { useDragStore, type DropTarget } from '../stores/dragStore'
import {
  isWorkspaceSettingsPath,
  WORKSPACE_SETTINGS_MANAGED_MESSAGE
} from '../utils/workspaceSettings'
const ROW_HEIGHT = 28

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyTreeApi = TreeApi<any>

interface UseExternalDropParams {
  treeRef: React.RefObject<AnyTreeApi | null>
  rootPath: string
}

interface ExternalDropHandlers {
  onDragEnter: (e: DragEvent) => void
  onDragOver: (e: DragEvent) => void
  onDragLeave: (e: DragEvent) => void
  onDrop: (e: DragEvent) => void
}

function isExternalFileDrag(e: DragEvent): boolean {
  return e.dataTransfer.types.includes('Files')
}

/**
 * Computes the drop target folder from mouse position over the tree.
 * Returns folder node ID (or null for root).
 */
function computeDropTarget(
  e: DragEvent,
  containerEl: HTMLElement,
  treeRef: React.RefObject<AnyTreeApi | null>,
  rootPath: string
): { dropTarget: DropTarget | null; destDir: string | null } {
  const tree = treeRef.current
  if (!tree) return { dropTarget: null, destDir: null }

  const visibleNodes = tree.visibleNodes
  if (!visibleNodes || visibleNodes.length === 0) return { dropTarget: null, destDir: null }

  // Rows are positioned inside react-window's scroll element, which sits in a
  // sticky window below the sidebar headers, not at the container's top.
  const listEl = tree.listEl.current
  const listRect = (listEl ?? containerEl).getBoundingClientRect()
  const relativeY = e.clientY - listRect.top + (listEl?.scrollTop ?? 0)
  const rowIndex = Math.floor(relativeY / ROW_HEIGHT)

  // Beyond visible nodes → root drop
  if (rowIndex < 0 || rowIndex >= visibleNodes.length) {
    return { dropTarget: null, destDir: null }
  }

  const hoveredNode = visibleNodes[rowIndex]
  if (!hoveredNode) return { dropTarget: null, destDir: null }

  const nodeData = hoveredNode.data

  if (nodeData.isDir) {
    if (isWorkspaceSettingsPath(nodeData.id, rootPath)) {
      return { dropTarget: null, destDir: rootPath }
    }
    // Hovering over a folder — use it as drop target
    const isOpen = hoveredNode.isOpen
    let descendantCount = 0
    if (isOpen) {
      for (let i = rowIndex + 1; i < visibleNodes.length; i++) {
        if (visibleNodes[i].level <= hoveredNode.level) break
        descendantCount++
      }
    }

    return {
      dropTarget: {
        id: nodeData.id,
        setterNodeId: '__external__',
        isOpen,
        rowIndex,
        descendantCount,
        level: hoveredNode.level
      },
      destDir: nodeData.id
    }
  }

  // Hovering over a file — resolve to its parent folder
  const parentId = nodeData.parent
  if (parentId) {
    // Find parent node in visible nodes
    const parentNode = visibleNodes.find((n) => n.data.id === parentId)
    if (parentNode) {
      // If parent is outside the virtual window, fall back to root drop
      if (parentNode.rowIndex === null) {
        return { dropTarget: null, destDir: parentId }
      }
      const parentRowIndex = parentNode.rowIndex
      const parentIsOpen = parentNode.isOpen
      let descendantCount = 0
      if (parentIsOpen) {
        for (let i = parentRowIndex + 1; i < visibleNodes.length; i++) {
          if (visibleNodes[i].level <= parentNode.level) break
          descendantCount++
        }
      }

      return {
        dropTarget: {
          id: parentId,
          setterNodeId: '__external__',
          isOpen: parentIsOpen,
          rowIndex: parentRowIndex,
          descendantCount,
          level: parentNode.level
        },
        destDir: parentId
      }
    }
  }

  // Fallback: root
  return { dropTarget: null, destDir: null }
}

export function useExternalDrop({
  treeRef,
  rootPath
}: UseExternalDropParams): ExternalDropHandlers {
  const { showToast } = useToast()
  const dragEnterCount = useRef(0)
  const containerRef = useRef<HTMLElement | null>(null)

  // Reset drag state when Finder cancels the drag or the app loses focus
  useEffect(() => {
    const reset = (): void => {
      dragEnterCount.current = 0
      const store = useDragStore.getState()
      store.setExternalDrag(false)
      store.setDropTarget(null)
    }
    document.addEventListener('dragend', reset)
    window.addEventListener('blur', reset)
    return () => {
      document.removeEventListener('dragend', reset)
      window.removeEventListener('blur', reset)
    }
  }, [])

  const onDragEnter = useCallback((e: DragEvent) => {
    if (!isExternalFileDrag(e)) return
    e.preventDefault()
    e.stopPropagation()

    dragEnterCount.current++
    containerRef.current = e.currentTarget as HTMLElement

    if (dragEnterCount.current === 1) {
      useDragStore.getState().setExternalDrag(true)
    }
  }, [])

  const onDragOver = useCallback(
    (e: DragEvent) => {
      if (!isExternalFileDrag(e)) return
      e.preventDefault()
      e.stopPropagation()

      // Set drop effect to copy
      e.dataTransfer.dropEffect = 'copy'

      const container = containerRef.current
      if (!container) return

      const { dropTarget } = computeDropTarget(e, container, treeRef, rootPath)
      useDragStore.getState().setDropTarget(dropTarget)
    },
    [treeRef, rootPath]
  )

  const onDragLeave = useCallback((e: DragEvent) => {
    if (!isExternalFileDrag(e)) return
    e.preventDefault()
    e.stopPropagation()

    dragEnterCount.current--
    if (dragEnterCount.current <= 0) {
      dragEnterCount.current = 0
      const store = useDragStore.getState()
      store.setExternalDrag(false)
      store.setDropTarget(null)
    }
  }, [])

  const onDrop = useCallback(
    async (e: DragEvent) => {
      if (!isExternalFileDrag(e)) return
      e.preventDefault()
      e.stopPropagation()

      // Reset drag state
      dragEnterCount.current = 0
      const store = useDragStore.getState()
      store.setExternalDrag(false)
      store.setDropTarget(null)

      const container = containerRef.current
      const files = Array.from(e.dataTransfer.files)
      if (files.length === 0) return

      // Determine destination from drop position
      let destDir = rootPath
      if (container) {
        const result = computeDropTarget(e, container, treeRef, rootPath)
        if (result.destDir) {
          destDir = result.destDir
        }
      }

      if (isWorkspaceSettingsPath(destDir, rootPath)) {
        showToast(WORKSPACE_SETTINGS_MANAGED_MESSAGE, 'info')
        return
      }

      // Import files sequentially
      let successCount = 0
      let failCount = 0
      const steps: FileUndoStep[] = []

      for (const file of files) {
        try {
          const nativePath = window.api.getFilePathForDrop(file)
          if (!nativePath) {
            failCount++
            continue
          }

          const result = await window.api.importFile(nativePath, destDir)
          if (result.success) {
            steps.push({ kind: 'copy', created: result.destPath })
            successCount++
          } else {
            failCount++
            console.error('[ExternalDrop] import failed:', result.error)
          }
        } catch (err) {
          failCount++
          console.error('[ExternalDrop] import error:', err)
        }
      }

      useFileUndoStore.getState().record(`Import ${steps.length} items`, steps)
      if (failCount > 0) {
        showToast(`Imported ${successCount} file(s), ${failCount} failed`, 'error')
      } else if (successCount > 1) {
        showToast(`Imported ${successCount} files`, 'success')
      } else if (successCount === 1) {
        showToast('File imported', 'success')
      }
    },
    [rootPath, treeRef, showToast]
  )

  return { onDragEnter, onDragOver, onDragLeave, onDrop }
}
