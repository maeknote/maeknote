import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import {
  anchoredScrollTop,
  clamp,
  revealRowScrollTop,
  treeOffsetForScroll,
  treeViewportHeight as computeTreeViewportHeight,
  wheelDeltaPixels
} from '../utils/unifiedScroll'

/**
 * What FileTree needs to render inside the shared scroller: its section
 * element (the logical full-height spacer), the sticky window geometry, and
 * hooks to wire react-arborist's own scroll element into the shared scroll.
 */
export interface UnifiedTreeScroll {
  sectionRef: RefObject<HTMLDivElement | null>
  stickyTop: number
  viewportHeight: number
  contentHeight: number
  attachList: (listEl: HTMLDivElement | null) => void
  /** Scroll the shared container so a visible tree row is on screen. */
  revealRow: (rowIndex: number) => void
}

interface UnifiedSidebarScroll {
  scrollRef: RefObject<HTMLDivElement | null>
  onScroll: () => void
  tree: UnifiedTreeScroll
}

/**
 * Coordinates the sidebar's single scroller with react-arborist's virtual
 * scroll. The tree renders in a sticky window under the stacked section
 * headers; the shared scrollTop drives the tree offset, and tree-originated
 * scrolls (keyboard, scrollTo) are mirrored back into the shared scroller.
 */
export function useUnifiedSidebarScroll(headerStackHeight: number): UnifiedSidebarScroll {
  const scrollRef = useRef<HTMLDivElement>(null)
  const sectionRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const detachListRef = useRef<(() => void) | null>(null)

  const [scrollerHeight, setScrollerHeight] = useState(0)
  const [contentHeight, setContentHeight] = useState(0)
  const viewportHeight = computeTreeViewportHeight(contentHeight, scrollerHeight, headerStackHeight)

  // Feedback-loop guards: the tree offset we last pushed, and a flag set while
  // we write the shared scrollTop ourselves.
  const expectedTreeOffset = useRef<number | null>(null)
  const programmatic = useRef(false)
  const syncFrame = useRef<number | null>(null)
  const lastScrollTop = useRef(0)
  const lastFilesTop = useRef<number | null>(null)

  const headerStackRef = useRef(headerStackHeight)
  headerStackRef.current = headerStackHeight

  /** Shared scrollTop at which tree row 0 sits right under the stacked headers. */
  const measureFilesTop = useCallback((): number => {
    const scroller = scrollRef.current
    const section = sectionRef.current
    if (!scroller || !section) return 0
    const flowTop =
      section.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top +
      scroller.scrollTop
    return Math.max(0, flowTop - headerStackRef.current)
  }, [])

  const syncTreeToScroll = useCallback(
    (scrollTop: number): void => {
      const list = listRef.current
      if (!list) return
      const offset = treeOffsetForScroll(
        scrollTop,
        measureFilesTop(),
        list.scrollHeight - list.clientHeight
      )
      if (Math.abs(list.scrollTop - offset) <= 1) return
      expectedTreeOffset.current = offset
      list.scrollTop = offset
    },
    [measureFilesTop]
  )

  const setSharedScrollTop = useCallback((scrollTop: number): number => {
    const scroller = scrollRef.current
    if (!scroller) return 0
    const next = clamp(scrollTop, 0, scroller.scrollHeight - scroller.clientHeight)
    programmatic.current = true
    scroller.scrollTop = next
    lastScrollTop.current = next
    requestAnimationFrame(() => {
      programmatic.current = false
    })
    return next
  }, [])

  const scrollSidebarTo = useCallback(
    (scrollTop: number): void => {
      syncTreeToScroll(setSharedScrollTop(scrollTop))
    },
    [setSharedScrollTop, syncTreeToScroll]
  )

  // Shared scroller -> tree (at most once per frame).
  const onScroll = useCallback((): void => {
    const scroller = scrollRef.current
    if (!scroller) return
    lastScrollTop.current = scroller.scrollTop
    if (programmatic.current || syncFrame.current !== null) return
    syncFrame.current = requestAnimationFrame(() => {
      syncFrame.current = null
      const current = scrollRef.current
      if (current) syncTreeToScroll(current.scrollTop)
    })
  }, [syncTreeToScroll])

  // Tree -> shared scroller: keyboard navigation and TreeApi.scrollTo move the
  // tree's own offset. Echoes of our own writes are ignored.
  const onListScroll = useCallback((): void => {
    const list = listRef.current
    const scroller = scrollRef.current
    if (!list || !scroller) return
    const offset = list.scrollTop
    if (expectedTreeOffset.current !== null) {
      const isEcho = Math.abs(offset - expectedTreeOffset.current) <= 1
      expectedTreeOffset.current = null
      if (isEcho) return
    }
    const target = measureFilesTop() + offset
    if (Math.abs(target - scroller.scrollTop) > 1) setSharedScrollTop(target)
  }, [measureFilesTop, setSharedScrollTop])

  const onListScrollRef = useRef(onListScroll)
  onListScrollRef.current = onListScroll

  const attachList = useCallback((listEl: HTMLDivElement | null): void => {
    if (listRef.current === listEl) return
    detachListRef.current?.()
    detachListRef.current = null
    listRef.current = listEl
    if (!listEl) {
      setContentHeight(0)
      return
    }

    const handleScroll = (): void => onListScrollRef.current()
    // React wheel handlers are passive; a native listener can own the gesture
    // so only the shared scroller moves (its sync then moves the tree once).
    const handleWheel = (event: WheelEvent): void => {
      if (event.defaultPrevented || event.ctrlKey || event.deltaY === 0) return
      const scroller = scrollRef.current
      if (!scroller) return
      event.preventDefault()
      scroller.scrollTop += wheelDeltaPixels(event.deltaY, event.deltaMode, scroller.clientHeight)
    }
    listEl.addEventListener('scroll', handleScroll, { passive: true })
    listEl.addEventListener('wheel', handleWheel, { passive: false })

    // The full virtual height lives on react-window's inner element (the only
    // in-flow child; the drop cursor layer and highlight overlay are absolute).
    const inner = Array.from(listEl.children).find(
      (child): child is HTMLElement =>
        child instanceof HTMLElement && getComputedStyle(child).position !== 'absolute'
    )
    const observer = new ResizeObserver(() => {
      if (inner) setContentHeight(inner.offsetHeight)
    })
    if (inner) {
      observer.observe(inner)
      setContentHeight(inner.offsetHeight)
    }

    detachListRef.current = () => {
      listEl.removeEventListener('scroll', handleScroll)
      listEl.removeEventListener('wheel', handleWheel)
      observer.disconnect()
    }
  }, [])

  const revealRow = useCallback(
    (rowIndex: number): void => {
      // Let a tree-originated scroll (and its mirror) settle first.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const scroller = scrollRef.current
          if (!scroller) return
          const target = revealRowScrollTop({
            rowIndex,
            scrollTop: scroller.scrollTop,
            filesTop: measureFilesTop(),
            headerStackHeight: headerStackRef.current,
            scrollerHeight: scroller.clientHeight
          })
          if (target !== null) scrollSidebarTo(target)
        })
      )
    },
    [measureFilesTop, scrollSidebarTo]
  )

  // Track the scroller's height so the tree window matches the real viewport.
  useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    const measure = (): void => setScrollerHeight(scroller.clientHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [])

  // Content above Files changed height: keep the visible tree rows in place.
  useLayoutEffect(() => {
    const next = measureFilesTop()
    const previous = lastFilesTop.current
    lastFilesTop.current = next
    if (previous === null) return
    const anchored = anchoredScrollTop(lastScrollTop.current, previous, next)
    if (anchored !== null) scrollSidebarTo(anchored)
  })

  // Tree window or content resized: re-derive the tree offset.
  useEffect(() => {
    syncTreeToScroll(lastScrollTop.current)
  }, [viewportHeight, contentHeight, syncTreeToScroll])

  useEffect(
    () => () => {
      if (syncFrame.current !== null) cancelAnimationFrame(syncFrame.current)
      detachListRef.current?.()
    },
    []
  )

  return {
    scrollRef,
    onScroll,
    tree: {
      sectionRef,
      stickyTop: headerStackHeight,
      viewportHeight,
      contentHeight,
      attachList,
      revealRow
    }
  }
}
