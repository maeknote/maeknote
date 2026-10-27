import { useRef, useEffect, type ReactNode, type ReactElement } from 'react'
import { cn } from '@renderer/lib/utils'
import {
  useDragStore,
  useIsDragging,
  useIsExternalDrag,
  useDropTarget,
  useIsOverFavorites
} from '../stores/dragStore'

interface TreeContainerProps {
  children: ReactNode
  className?: string
}

/**
 * TreeContainer - Files section body inside the sidebar's shared scroller
 *
 * Provides:
 * - 8px horizontal padding that lines up rows with the sidebar sections
 * - Grows to fill the space left below the sections above it
 * - Root level drop highlighting based on dragStore state
 *
 * Note: The sidebar scroller owns vertical scrolling; FileTree pins the
 * virtual tree in a sticky window inside this container.
 * Note: This component is outside DndProvider, so it uses dragStore for drop state.
 */
export function TreeContainer({ children, className }: TreeContainerProps): ReactElement {
  const containerRef = useRef<HTMLDivElement>(null)
  const { setContainerLeft } = useDragStore()

  // Get drag state from store (set by FileNode for internal drags, useExternalDrop for external)
  const isDragging = useIsDragging()
  const isExternalDrag = useIsExternalDrag()
  const dropTarget = useDropTarget()
  const isOverFavorites = useIsOverFavorites()

  // Root drop detection: dragging but no specific folder is targeted
  // (a drag over Favorites adds a favorite instead of moving anything)
  const isRootDrop = (isDragging || isExternalDrag) && dropTarget === null && !isOverFavorites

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
        // Fill the rest of the shared scroller, never shrink below the tree
        'flex-1 shrink-0 flex flex-col',
        // Horizontal padding only; the Files header sits directly above
        'px-2 pt-0 pb-0',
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
      {children}
    </div>
  )
}
