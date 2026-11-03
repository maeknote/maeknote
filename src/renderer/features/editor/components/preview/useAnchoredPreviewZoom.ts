import {
  useEffect,
  useLayoutEffect,
  useRef,
  type Dispatch,
  type RefObject,
  type SetStateAction
} from 'react'

let zoomSurfaceCount = 0

interface UseAnchoredPreviewZoomOptions {
  scrollContainerRef: RefObject<HTMLDivElement | null>
  zoomContentRef?: RefObject<HTMLElement | null>
  scale: number
  setScale: Dispatch<SetStateAction<number>>
  clampScale: (value: number) => number
}

export function useAnchoredPreviewZoom({
  scrollContainerRef,
  zoomContentRef,
  scale,
  setScale,
  clampScale
}: UseAnchoredPreviewZoomOptions): void {
  const anchor = useRef<{
    content: Element
    x: number
    y: number
    clientX: number
    clientY: number
  } | null>(null)

  useLayoutEffect(() => {
    const pending = anchor.current
    const container = scrollContainerRef.current
    if (!pending || !container) return
    anchor.current = null
    const rect = pending.content.getBoundingClientRect()
    container.scrollLeft += rect.left + pending.x * rect.width - pending.clientX
    container.scrollTop += rect.top + pending.y * rect.height - pending.clientY
  }, [scale, scrollContainerRef])

  useEffect(() => {
    if (zoomSurfaceCount++ === 0) void window.api.setPinchZoomEnabled({ enabled: true })
    return () => {
      if (--zoomSurfaceCount === 0) void window.api.setPinchZoomEnabled({ enabled: false })
    }
  }, [])

  useEffect(() => {
    let currentScale = scale
    const applyScale = (factor: number, anchorClientX: number, anchorClientY: number): void => {
      const container = scrollContainerRef.current
      if (!container) return

      const next = clampScale(currentScale * factor)
      if (next === currentScale) return
      // Capture once per commit: consecutive wheel events share the same DOM layout.
      if (!anchor.current) {
        const content = zoomContentRef?.current ?? container.firstElementChild
        if (content) {
          const rect = content.getBoundingClientRect()
          anchor.current = {
            content,
            x: (anchorClientX - rect.left) / Math.max(1, rect.width),
            y: (anchorClientY - rect.top) / Math.max(1, rect.height),
            clientX: anchorClientX,
            clientY: anchorClientY
          }
        }
      }
      currentScale = next
      setScale(next)
    }

    const handleWheel = (event: WheelEvent): void => {
      const container = scrollContainerRef.current
      if (!container || !(event.ctrlKey || event.metaKey)) return
      if (!(event.target instanceof Node) || !container.contains(event.target)) return

      event.preventDefault()
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? container.clientHeight : 1
      // Keep high-resolution trackpad input smooth and cap a mouse wheel event at 10%.
      const exponent = Math.max(
        -Math.log(1.1),
        Math.min(Math.log(1.1), -event.deltaY * unit * 0.001)
      )
      const zoomFactor = Math.exp(exponent)
      applyScale(zoomFactor, event.clientX, event.clientY)
    }

    const gestureState = { lastScale: 1 }
    const handleGestureStart = (event: Event): void => {
      const container = scrollContainerRef.current
      if (!container) return
      if (!(event.target instanceof Node) || !container.contains(event.target)) return

      const gestureEvent = event as Event & { scale?: number; clientX?: number; clientY?: number }
      gestureState.lastScale = gestureEvent.scale ?? 1
      event.preventDefault()
    }

    const handleGestureChange = (event: Event): void => {
      const container = scrollContainerRef.current
      if (!container) return
      if (!(event.target instanceof Node) || !container.contains(event.target)) return

      const gestureEvent = event as Event & { scale?: number; clientX?: number; clientY?: number }
      const nextGestureScale = gestureEvent.scale ?? gestureState.lastScale
      const delta = nextGestureScale / Math.max(gestureState.lastScale, 0.0001)
      gestureState.lastScale = nextGestureScale
      event.preventDefault()
      applyScale(
        delta,
        gestureEvent.clientX ?? window.innerWidth / 2,
        gestureEvent.clientY ?? window.innerHeight / 2
      )
    }

    const handleGestureEnd = (): void => {
      gestureState.lastScale = 1
    }

    window.addEventListener('wheel', handleWheel, { passive: false, capture: true })
    window.addEventListener('gesturestart', handleGestureStart as EventListener, { capture: true })
    window.addEventListener('gesturechange', handleGestureChange as EventListener, {
      capture: true
    })
    window.addEventListener('gestureend', handleGestureEnd, { capture: true })

    return () => {
      window.removeEventListener('wheel', handleWheel, { capture: true })
      window.removeEventListener('gesturestart', handleGestureStart as EventListener, {
        capture: true
      })
      window.removeEventListener('gesturechange', handleGestureChange as EventListener, {
        capture: true
      })
      window.removeEventListener('gestureend', handleGestureEnd, { capture: true })
    }
  }, [clampScale, scale, scrollContainerRef, setScale, zoomContentRef])
}
