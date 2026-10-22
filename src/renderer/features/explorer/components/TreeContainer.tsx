import { useRef, useEffect, type ReactNode, type ReactElement } from 'react'
import { cn } from '@renderer/lib/utils'
import { useDragStore, useIsDragging, useIsExternalDrag, useDropTarget } from '../stores/dragStore'

interface TreeContainerProps {
  children: ReactNode
  className?: string
}

/**
 * TreeContainer - Adaptive container for the folder tree
 *
 * Provides:
 * - 8px horizontal padding that lines up rows with the sidebar sections
 * - Flexible sizing that adapts to panel/window resize
 * - Modular wrapper for all tree-related content
 * - Root level drop highlighting based on dragStore state
 *
 * Note: Scrolling is handled by react-arborist's Tree component (react-window),
 * so this container does not handle overflow scrolling.
 * Note: This component is outside DndProvider, so it uses dragStore for drop state.
 */
export function TreeContainer({ children, className }: TreeContainerProps): ReactElement {
  const containerRef = useRef<HTMLDivElement>(null)
  const { setContainerLeft } = useDragStore()

  // Get drag state from store (set by FileNode for internal drags, useExternalDrop for external)
  const isDragging = useIsDragging()
  const isExternalDrag = useIsExternalDrag()
  const dropTarget = useDropTarget()

  // Root drop detection: dragging but no specific folder is targeted
  const isRootDrop = (isDragging || isExternalDrag) && dropTarget === null

  // Update container left position on mount and resize
  useEffect(() => {
    const updateContainerLeft = (): void => {
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect()
        setContainerLeft(rect.left)
      }
    }

    updateContainerLeft()
    window.addEventListener('resize', updateContainerLeft)
    return () => window.removeEventListener('resize', updateContainerLeft)
  }, [setContainerLeft])

  return (
    <div
      ref={containerRef}
      className={cn(
        // Fill available space in flex parent
        'flex-1 min-h-0',
        // Horizontal padding only; the Files header sits directly above
        'px-2 pt-0 pb-0',
        // Hidden overflow - Tree handles its own scrolling
        'overflow-hidden',
        'relative',
        // Root drop highlighting border
        isRootDrop && 'border-l-2',
        className
      )}
      style={
        isRootDrop
          ? {
              borderLeftColor: 'color-mix(in srgb, var(--color-maek-red) 50%, transparent)',
              backgroundColor: 'color-mix(in srgb, var(--color-maek-red) 8%, transparent)'
            }
          : undefined
      }
    >
      {/* Inner wrapper provides height context for Tree component */}
      <div className="h-full w-full">{children}</div>
    </div>
  )
}
