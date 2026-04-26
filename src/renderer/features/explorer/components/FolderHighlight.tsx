import type { ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { useDropTarget } from '../stores/dragStore'

// Tree configuration constants (should match FileTree.tsx)
const ROW_HEIGHT = 28
const INDENT = 12

interface FolderHighlightProps {
  /**
   * Scroll container element (react-arborist's outer list element) that the
   * overlay is portaled into. When the user scrolls the tree, the overlay
   * scrolls with the rows automatically because they share a coordinate system.
   */
  container: HTMLElement | null
}

/**
 * FolderHighlight - Overlay that highlights the drop target folder area
 *
 * Renders a semi-transparent overlay over the target folder:
 * - Closed folder: highlights only the folder row
 * - Open folder: highlights the entire folder area (row + all visible children)
 *
 * The overlay is portaled into the tree's internal scroll container so its
 * absolute positioning shares the row coordinate system — no manual scroll
 * offset compensation is needed.
 */
export function FolderHighlight({ container }: FolderHighlightProps): ReactElement | null {
  const dropTarget = useDropTarget()

  if (!container) return null
  if (!dropTarget || dropTarget.id === null) return null

  const { isOpen, rowIndex, descendantCount, level } = dropTarget

  const top = rowIndex * ROW_HEIGHT
  const left = level * INDENT
  const height = isOpen ? (1 + descendantCount) * ROW_HEIGHT : ROW_HEIGHT

  return createPortal(
    <div
      className="absolute pointer-events-none"
      style={{
        top,
        left,
        right: 0,
        height,
        zIndex: 0,
        backgroundColor: 'color-mix(in srgb, var(--color-maek-red) 8%, transparent)',
        borderLeft: '2px solid color-mix(in srgb, var(--color-maek-red) 50%, transparent)',
        borderRadius: '2px'
      }}
    />,
    container
  )
}
