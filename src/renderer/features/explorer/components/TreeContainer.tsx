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
 * - Consistent padding on all sides (12px horizontal, 8px vertical)
 * - Flexible sizing that adapts to panel/window resize
 * - Modular wrapper for all tree-related content
 * - Bottom shadow gradient to indicate more content below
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
        // Consistent padding on all sides
        'px-3 pt-2 pb-0',
        // Hidden overflow - Tree handles its own scrolling
        'overflow-hidden',
        // Position relative for shadow overlay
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

      {/* Bottom shadow gradient - indicates more content below */}
      <div
        className="absolute bottom-0 left-0 right-0 h-5 pointer-events-none"
        style={{
          background:
            'linear-gradient(to top, var(--color-fog-grey) 0%, var(--color-fog-grey) 20%, transparent 100%)'
        }}
      />
    </div>
  )
}
