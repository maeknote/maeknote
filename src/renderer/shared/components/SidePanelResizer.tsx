import { useRef, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react'
import { cn } from '../../lib/utils'

const KEYBOARD_STEP = 16

interface SidePanelResizerProps {
  /** The panel this separator resizes. It sits on that panel's inner edge. */
  side: 'left' | 'right'
  width: number
  minWidth: number
  /** Called with the largest allowed width at the time of the move. */
  getMaxWidth: () => number
  /** Updates the width while dragging or on a key press. */
  onResize: (width: number) => void
  /** Dragging below `minWidth` collapses the panel, keeping the width it had before the drag. */
  onCollapse: () => void
  /** Persists the width once the drag or key press is done. */
  onResizeEnd: () => void
}

/**
 * Invisible 12px hit area on the boundary between a side panel and the
 * document area. Drag or use ←/→ to resize; drag past the minimum to collapse.
 */
export function SidePanelResizer({
  side,
  width,
  minWidth,
  getMaxWidth,
  onResize,
  onCollapse,
  onResizeEnd
}: SidePanelResizerProps): ReactElement {
  // Width when the drag started, so a collapse reopens at the last chosen width.
  const dragStartWidthRef = useRef(width)

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    const next = side === 'left' ? event.clientX : window.innerWidth - event.clientX
    const max = getMaxWidth()
    if (next < minWidth || max < minWidth) {
      onResize(dragStartWidthRef.current)
      onCollapse()
      return
    }
    onResize(Math.min(max, next))
  }

  const handlePointerEnd = (event: PointerEvent<HTMLDivElement>): void => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    event.currentTarget.releasePointerCapture(event.pointerId)
    onResizeEnd()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    // The right panel grows when its separator moves left.
    const grows = (event.key === 'ArrowRight') === (side === 'left')
    const next = width + (grows ? KEYBOARD_STEP : -KEYBOARD_STEP)
    onResize(Math.max(minWidth, Math.min(getMaxWidth(), next)))
    onResizeEnd()
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={side === 'left' ? 'Resize sidebar' : 'Resize right panel'}
      aria-valuenow={width}
      tabIndex={0}
      className={cn(
        'no-drag absolute top-0 z-10 h-full w-3 cursor-col-resize touch-none',
        side === 'left' ? '-right-1.5' : '-left-1.5'
      )}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        dragStartWidthRef.current = width
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onKeyDown={handleKeyDown}
    />
  )
}
