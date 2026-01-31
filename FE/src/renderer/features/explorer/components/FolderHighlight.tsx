import type { ReactElement } from 'react'
import { useDropTarget } from '../stores/dragStore'

// Tree configuration constants (should match FileTree.tsx)
const ROW_HEIGHT = 28
const INDENT = 12
const PADDING_LEFT = 12 // px-3 in TreeContainer

/**
 * FolderHighlight - Overlay that highlights the drop target folder area
 *
 * Renders a semi-transparent overlay over the target folder:
 * - Closed folder: highlights only the folder row
 * - Open folder: highlights the entire folder area (row + all visible children)
 *
 * Uses absolute positioning within the tree container.
 */
export function FolderHighlight(): ReactElement | null {
  const dropTarget = useDropTarget()

  // Don't render if no drop target or dragging to root
  if (!dropTarget || dropTarget.id === null) {
    return null
  }

  const { isOpen, rowIndex, descendantCount, level } = dropTarget

  // Calculate position and dimensions
  const top = rowIndex * ROW_HEIGHT
  const left = PADDING_LEFT + level * INDENT
  const height = isOpen ? (1 + descendantCount) * ROW_HEIGHT : ROW_HEIGHT

  return (
    <div
      className="absolute pointer-events-none z-10"
      style={{
        top,
        left,
        right: PADDING_LEFT,
        height,
        backgroundColor: 'rgba(192, 78, 62, 0.08)',
        borderLeft: '2px solid rgba(192, 78, 62, 0.5)',
        borderRadius: '2px'
      }}
    />
  )
}
