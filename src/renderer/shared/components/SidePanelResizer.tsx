import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement
} from 'react'

const KEYBOARD_STEP = 16

interface SidePanelResizerProps {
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
 * Invisible 12px hit area on the boundary between the sidebar and the
 * document area. Drag or use ←/→ to resize; drag past the minimum to collapse.
 *
 * Pointer moves are coalesced: only the latest position is applied, once per
 * animation frame. Pointer up applies a still-pending position before saving.
 */
export function SidePanelResizer({
  width,
  minWidth,
  getMaxWidth,
  onResize,
  onCollapse,
  onResizeEnd
}: SidePanelResizerProps): ReactElement {
  // Width when the drag started, so a collapse reopens at the last chosen width.
  const dragStartWidthRef = useRef(width)
  const pendingXRef = useRef<number | null>(null)
  const frameRef = useRef<number | null>(null)
  const lastAppliedRef = useRef<number | null>(null)
  const collapsedRef = useRef(false)
  // Exposed as data-resize-dragging so page iframes stop taking the pointer (global.css).
  const [dragging, setDragging] = useState(false)

  // Read the latest callbacks from the frame callback without re-subscribing.
  const callbacksRef = useRef({ getMaxWidth, onResize, onCollapse, minWidth })
  callbacksRef.current = { getMaxWidth, onResize, onCollapse, minWidth }

  const cancelFrame = (): void => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    frameRef.current = null
  }

  const applyPending = (): void => {
    frameRef.current = null
    const next = pendingXRef.current
    pendingXRef.current = null
    if (next === null || collapsedRef.current) return
    const { getMaxWidth: readMax, onResize: resize, onCollapse: collapse } = callbacksRef.current
    const min = callbacksRef.current.minWidth
    const max = readMax()
    if (next < min || max < min) {
      collapsedRef.current = true
      resize(dragStartWidthRef.current)
      collapse()
      return
    }
    const clamped = Math.round(Math.min(max, next))
    if (clamped === lastAppliedRef.current) return
    lastAppliedRef.current = clamped
    resize(clamped)
  }

  // A frame scheduled before unmount (e.g. after a collapse) must not run.
  useEffect(() => () => cancelFrame(), [])

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    pendingXRef.current = event.clientX
    if (frameRef.current === null) frameRef.current = requestAnimationFrame(applyPending)
  }

  const finishDrag = (event: PointerEvent<HTMLDivElement>, applyLast: boolean): void => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    event.currentTarget.releasePointerCapture(event.pointerId)
    setDragging(false)
    cancelFrame()
    if (applyLast) applyPending()
    pendingXRef.current = null
    onResizeEnd()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const next = width + (event.key === 'ArrowRight' ? KEYBOARD_STEP : -KEYBOARD_STEP)
    onResize(Math.max(minWidth, Math.min(getMaxWidth(), next)))
    onResizeEnd()
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuenow={width}
      tabIndex={0}
      data-resize-dragging={dragging ? '' : undefined}
      className="no-drag absolute -right-1.5 top-0 z-10 h-full w-3 cursor-col-resize touch-none"
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        cancelFrame()
        dragStartWidthRef.current = width
        lastAppliedRef.current = width
        pendingXRef.current = null
        collapsedRef.current = false
        event.currentTarget.setPointerCapture(event.pointerId)
        setDragging(true)
      }}
      onPointerMove={handlePointerMove}
      onPointerUp={(event) => finishDrag(event, true)}
      // A cancelled drag keeps the width already shown and drops the queued move.
      onPointerCancel={(event) => finishDrag(event, false)}
      // Capture can end without pointerup (e.g. the element moves); never leave frames blocked.
      onLostPointerCapture={() => setDragging(false)}
      onKeyDown={handleKeyDown}
    />
  )
}
