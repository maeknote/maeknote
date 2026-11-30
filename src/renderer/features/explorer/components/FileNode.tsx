import { beginPaneDrag, endPaneDrag } from '@renderer/shared/stores/paneDragStore'
import { useLayoutEffect, useCallback, useRef, type ReactElement } from 'react'
import type { NodeRendererProps } from 'react-arborist'
import { ChevronRight, Link2, Loader2 } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { FileNameLabel } from '@renderer/shared/components'
import type { FileNode as FileNodeType } from '../types'
import { useDragStore } from '../stores/dragStore'
import { useWorkspaceStore } from '../stores/workspaceStore'
import { useContextMenuStore } from '../stores/contextMenuStore'
import { useFolderAppearanceStore } from '../stores/folderAppearanceStore'
import { FOLDER_ICON_MAP, getFolderIconColorValue } from '../utils/folderAppearance'
import { RenameInput } from './RenameInput'

// Deeper levels share the last guide so long paths keep their names visible.
const MAX_DEPTH_GUIDES = 10

/**
 * Calculate the number of visible descendants for an open folder
 * Counts nodes from rowIndex+1 until we hit a node at same or lower level
 */
function countVisibleDescendants(
  visibleNodes: { level: number }[],
  folderRowIndex: number,
  folderLevel: number
): number {
  let count = 0
  for (let i = folderRowIndex + 1; i < visibleNodes.length; i++) {
    if (visibleNodes[i].level <= folderLevel) break
    count++
  }
  return count
}

export function FileNode({
  node,
  style,
  dragHandle
}: NodeRendererProps<FileNodeType>): ReactElement {
  const { data, isOpen, isSelected, isFocused, isEditing } = node
  // Read only when opened: show it, and show the read while it runs.
  const folderLoading = useWorkspaceStore((s) => s.loadingFolders.includes(data.id))
  const { name, isDir } = data
  const isDatabase = data.isDatabase === true
  const isBrowsing = data.browseAsFolder === true

  // Drag state from react-arborist
  const isDragging = node.isDragging

  // react-arborist's willReceiveDrop - true if this node is the drop target
  const willReceiveDrop = node.willReceiveDrop

  // Check if any drag operation is in progress (from react-arborist internal state)
  const somethingIsDragging = node.tree.dragNodes.length > 0

  // Update drop target in dragStore
  const setDropTarget = useDragStore((s) => s.setDropTarget)
  const setDragging = useDragStore((s) => s.setDragging)

  // Update global dragging state (with the dragged ids, so the Favorites
  // section can accept a tree drag)
  useLayoutEffect(() => {
    setDragging(
      somethingIsDragging,
      somethingIsDragging ? node.tree.dragNodes.map((dragNode) => dragNode.id) : []
    )
  }, [somethingIsDragging, setDragging, node.tree])

  // Ref for the element (only dragHandle needed now, no dropRef)
  const elementRef = useRef<HTMLDivElement>(null)
  const paneDragToken = useRef<string | null>(null)
  const combinedRef = useCallback(
    (element: HTMLDivElement | null) => {
      elementRef.current = element
      // Apply dragHandle from react-arborist
      if (typeof dragHandle === 'function') {
        dragHandle(element)
      }
      // dropRef removed - let react-arborist handle drop
    },
    [dragHandle]
  )

  // Update dragStore based on willReceiveDrop
  // This is used by FolderHighlight for visual feedback
  useLayoutEffect(() => {
    // Only process when dragging is active
    if (!somethingIsDragging) {
      // Drag ended - reset if this node had set the target
      const currentSetter = useDragStore.getState().dropTarget?.setterNodeId
      if (currentSetter === node.id) {
        setDropTarget(null)
      }
      return
    }

    // This node is the drop target (folder, but not a collapsed database folder)
    if (willReceiveDrop && isDir && (!isDatabase || isBrowsing)) {
      const descendantCount = isOpen
        ? countVisibleDescendants(node.tree.visibleNodes, node.rowIndex ?? 0, node.level)
        : 0

      setDropTarget({
        id: node.id,
        setterNodeId: node.id,
        isOpen,
        rowIndex: node.rowIndex ?? 0,
        descendantCount,
        level: node.level
      })
    } else if (!willReceiveDrop) {
      // This node is NOT the drop target
      // Clear if this node had previously set the target
      const currentSetter = useDragStore.getState().dropTarget?.setterNodeId
      if (currentSetter === node.id) {
        setDropTarget(null)
      }
    }
  }, [
    willReceiveDrop,
    isDir,
    isDatabase,
    isBrowsing,
    isOpen,
    node.id,
    node.rowIndex,
    node.level,
    node.tree.visibleNodes,
    somethingIsDragging,
    setDropTarget
  ])

  // File open intent handler
  const setFileOpenIntent = useWorkspaceStore((s) => s.setFileOpenIntent)
  const setSelectedFile = useWorkspaceStore((s) => s.setSelectedFile)

  const handleClick = useCallback(() => {
    if (isDatabase && !isBrowsing) {
      // Database folders open as single note-like tabs.
      const parentPath = data.parent
      const parentName = parentPath ? (parentPath.split('/').pop() ?? '') : ''
      setFileOpenIntent({
        fileId: data.id,
        fileName: data.name,
        parentName,
        mode: 'preview',
        kind: 'database'
      })
      return
    }
    if (isDir) {
      // Browse-as-folder database folders toggle open/close like regular folders.
      node.toggle()
    } else {
      // Extract parent folder name from the path
      const parentPath = data.parent
      const parentName = parentPath ? (parentPath.split('/').pop() ?? '') : ''
      setFileOpenIntent({
        fileId: data.id,
        fileName: data.name,
        parentName,
        mode: 'preview',
        kind: 'file'
      })
    }
  }, [isDir, isDatabase, isBrowsing, node, data, setFileOpenIntent])

  const handleDoubleClick = useCallback(() => {
    if (isDatabase) {
      // In both modes, double-click opens/pins the database tab.
      const parentPath = data.parent
      const parentName = parentPath ? (parentPath.split('/').pop() ?? '') : ''
      setFileOpenIntent({
        fileId: data.id,
        fileName: data.name,
        parentName,
        mode: 'pin',
        kind: 'database'
      })
      return
    }
    if (!isDir) {
      const parentPath = data.parent
      const parentName = parentPath ? (parentPath.split('/').pop() ?? '') : ''
      setFileOpenIntent({
        fileId: data.id,
        fileName: data.name,
        parentName,
        mode: 'pin',
        kind: 'file'
      })
    }
  }, [isDir, isDatabase, data, setFileOpenIntent])

  // Context menu handler
  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      node.tree.select(node)
      setSelectedFile(data)
      useContextMenuStore.getState().openMenu({ x: e.clientX, y: e.clientY }, data)
    },
    [node, data, setSelectedFile]
  )

  // Icon policy: only custom folder icons show an icon. Files show a muted
  // extension; database folders a muted type.
  const folderAppearance = useFolderAppearanceStore((s) => s.getAppearance(data.id))
  const showCustomFolderIcon = isDir && !isDatabase && folderAppearance !== null
  const CustomFolderIcon = folderAppearance ? FOLDER_ICON_MAP[folderAppearance.icon] : null
  const customFolderIconColor = folderAppearance
    ? getFolderIconColorValue(folderAppearance.iconColor)
    : undefined
  const showFolderToggle = isDir && (!isDatabase || isBrowsing)
  const hasLeadingIcon = showCustomFolderIcon
  const depthGuideCount = Math.min(node.level, MAX_DEPTH_GUIDES)
  const selectedFolder = node.tree.selectedNodes.find(
    (selectedNode) => selectedNode.data.isDir && !selectedNode.data.isDatabase
  )
  const highlightedDepthIndex =
    selectedFolder && data.id.startsWith(`${selectedFolder.id}/`) ? selectedFolder.level : null
  const getDepthGuideStyle = (index: number): React.CSSProperties => {
    if (highlightedDepthIndex === index) {
      return {
        width: 12,
        borderLeftColor: 'color-mix(in srgb, var(--color-maek-red) 34%, transparent)'
      }
    }
    return { width: 12 }
  }

  // Compute inline styles for special states
  // Note: Drop target highlighting is now handled by FolderHighlight overlay.
  // react-arborist injects paddingLeft=level*indent via its RowContainer; we
  // drop it so our own depth guide spans are the single source of indent.
  const computedStyle = (() => {
    const rest: React.CSSProperties = { ...(style as React.CSSProperties) }
    delete rest.paddingLeft
    let result: React.CSSProperties = rest

    // Keyboard focus - accent color outline (overrides browser's yellow)
    if (isFocused && !isSelected) {
      result = {
        ...result,
        outline: '2px solid color-mix(in srgb, var(--color-maek-red) 60%, transparent)',
        outlineOffset: '-2px',
        borderRadius: '4px'
      }
    }

    return result
  })()

  // Inline rename mode
  if (isEditing) {
    return (
      <div
        ref={combinedRef}
        style={computedStyle}
        data-file-node
        onDragStartCapture={(event) => {
          const nodes = node.isSelected ? node.tree.selectedNodes : [node]
          paneDragToken.current = beginPaneDrag(event.dataTransfer, {
            kind: 'files',
            ids: nodes.map((item) => item.id),
            name: data.name
          })
        }}
        onDragEndCapture={() => endPaneDrag(paneDragToken.current)}
        className="flex items-center h-7 px-2"
      >
        {Array.from({ length: depthGuideCount }).map((_, i) => (
          <span
            key={i}
            aria-hidden
            className="shrink-0 self-stretch border-l border-[var(--color-border-subtle)]"
            style={getDepthGuideStyle(i)}
          />
        ))}
        <span className="w-4 h-4 flex items-center justify-center shrink-0">
          {showFolderToggle && (
            <ChevronRight
              className={cn('w-3 h-3 transition-transform duration-150', isOpen && 'rotate-90')}
            />
          )}
        </span>
        {showCustomFolderIcon && CustomFolderIcon && (
          <CustomFolderIcon
            className="w-4 h-4 mr-2 shrink-0"
            style={{ color: customFolderIconColor }}
          />
        )}
        <RenameInput node={node} isDir={isDir} />
      </div>
    )
  }

  return (
    <div
      ref={combinedRef}
      style={computedStyle}
      data-file-node
      onDragStartCapture={(event) => {
        const nodes = node.isSelected ? node.tree.selectedNodes : [node]
        paneDragToken.current = beginPaneDrag(event.dataTransfer, {
          kind: 'files',
          ids: nodes.map((item) => item.id),
          name: data.name
        })
      }}
      onDragEndCapture={() => endPaneDrag(paneDragToken.current)}
      className={cn(
        // Base layout
        'flex items-center h-7 px-2 cursor-pointer select-none',
        'text-sm transition-all duration-150',

        // 1. Dragging state - semi-transparent
        isDragging && 'opacity-50',

        // 2. Default state
        !isDragging && [
          // Selected
          isSelected && 'bg-maek-red/10 text-maek-red',
          // Not selected
          !isSelected && 'text-neutral-ink hover:bg-surface-overlay'
        ]
      )}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      onContextMenu={handleContextMenu}
    >
      {/* Depth guide lines: one vertical line per ancestor level */}
      {Array.from({ length: depthGuideCount }).map((_, i) => (
        <span
          key={i}
          aria-hidden
          className="shrink-0 self-stretch border-l border-[var(--color-border-subtle)]"
          style={getDepthGuideStyle(i)}
        />
      ))}

      {/* Chevron for folders (database folders render as leaf notes unless browsed as folders) */}
      <span className="w-4 h-4 flex items-center justify-center shrink-0">
        {showFolderToggle && (
          <ChevronRight
            className={cn('w-3 h-3 transition-transform duration-150', isOpen && 'rotate-90')}
          />
        )}
      </span>

      {data.isSymlink && (
        <span title="Symbolic link" className="shrink-0 text-muted-text">
          <Link2 className="h-3 w-3" aria-label="Symbolic link" />
        </span>
      )}
      {/* Custom folder icon */}
      {showCustomFolderIcon && CustomFolderIcon && (
        <CustomFolderIcon
          className="w-4 h-4 mr-2 shrink-0"
          style={{ color: customFolderIconColor }}
        />
      )}

      {/* Name */}
      {isDatabase ? (
        <FileNameLabel
          fileName={name}
          typeLabel="Database"
          className={cn(!hasLeadingIcon && 'ml-1')}
        />
      ) : isDir ? (
        <span className={cn('truncate', !hasLeadingIcon && 'ml-1')}>{name}</span>
      ) : (
        <FileNameLabel fileName={name} className={cn(!hasLeadingIcon && 'ml-1')} />
      )}
      {folderLoading ? (
        <Loader2
          className="ml-1.5 h-3 w-3 shrink-0 animate-spin text-muted-text"
          aria-label="Loading folder"
        />
      ) : (
        data.deferred && (
          <span
            title="Read when you open it, to keep the workspace fast"
            className="ml-1.5 shrink-0 text-xs text-[var(--color-text-tertiary)]"
          >
            loads on open
          </span>
        )
      )}
    </div>
  )
}
