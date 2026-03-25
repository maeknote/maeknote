import { useEffect, type Dispatch, type RefObject, type SetStateAction } from 'react'

interface UseAnchoredPreviewZoomOptions {
  scrollContainerRef: RefObject<HTMLDivElement | null>
  scale: number
  setScale: Dispatch<SetStateAction<number>>
  clampScale: (value: number) => number
}

export function useAnchoredPreviewZoom({
  scrollContainerRef,
  scale,
  setScale,
  clampScale
}: UseAnchoredPreviewZoomOptions): void {
  useEffect(() => {
    void window.api.setPinchZoomEnabled({ enabled: true })
    return () => {
      void window.api.setPinchZoomEnabled({ enabled: false })
    }
  }, [])

  useEffect(() => {
    const applyScale = (next: number, anchorClientY: number): void => {
      const container = scrollContainerRef.current
      if (!container) return

      const rect = container.getBoundingClientRect()
      const pointerOffsetY = anchorClientY - rect.top
      const anchorOffset = container.scrollTop + pointerOffsetY

      setScale((previous) => {
        const clampedNext = clampScale(next)
        if (clampedNext === previous) {
          return previous
        }

        const ratio = clampedNext / previous
        requestAnimationFrame(() => {
          container.scrollTop = Math.max(0, anchorOffset * ratio - pointerOffsetY)
        })
        return clampedNext
      })
    }

    const handleWheel = (event: WheelEvent): void => {
      const container = scrollContainerRef.current
      if (!container || !event.ctrlKey) return
      if (!(event.target instanceof Node) || !container.contains(event.target)) return

      event.preventDefault()
      const zoomFactor = Math.exp(-event.deltaY * 0.0035)
      applyScale(scale * zoomFactor, event.clientY)
    }

    const gestureState = { lastScale: 1 }
    const handleGestureStart = (event: Event): void => {
      const container = scrollContainerRef.current
      if (!container) return
      if (!(event.target instanceof Node) || !container.contains(event.target)) return

      const gestureEvent = event as Event & { scale?: number; clientY?: number }
      gestureState.lastScale = gestureEvent.scale ?? 1
      event.preventDefault()
    }

    const handleGestureChange = (event: Event): void => {
      const container = scrollContainerRef.current
      if (!container) return
      if (!(event.target instanceof Node) || !container.contains(event.target)) return

      const gestureEvent = event as Event & { scale?: number; clientY?: number }
      const nextGestureScale = gestureEvent.scale ?? gestureState.lastScale
      const delta = nextGestureScale / Math.max(gestureState.lastScale, 0.0001)
      gestureState.lastScale = nextGestureScale
      event.preventDefault()
      applyScale(scale * delta, gestureEvent.clientY ?? window.innerHeight / 2)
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
  }, [clampScale, scale, scrollContainerRef, setScale])
}
