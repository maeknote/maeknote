import { useEffect, useReducer, useRef, type KeyboardEvent, type RefObject } from 'react'

interface UsePagedPreviewNavigationOptions {
  itemCount: number
  layoutVersion: number
  resetKey: unknown
  scrollOffset?: number
}

interface PagedPreviewNavigationState {
  currentItem: number
  itemInput: string
  isEditingItemInput: boolean
}

type PagedPreviewNavigationAction =
  | { type: 'reset' }
  | { type: 'syncVisibleItem'; item: number }
  | { type: 'startEditing' }
  | { type: 'setInput'; value: string }
  | { type: 'commit'; item: number }
  | { type: 'cancelEditing' }

interface UsePagedPreviewNavigationResult {
  itemInput: string
  scrollContainerRef: RefObject<HTMLDivElement | null>
  /**
   * Index of the item a page-number jump is scrolling to, until the scroll
   * ends. Lets a pane whose item sizes change mid-scroll keep the target.
   */
  navigationTargetRef: RefObject<number | null>
  setItemRef: (index: number, element: HTMLDivElement | null) => void
  setItemInput: (value: string) => void
  startEditingItemInput: () => void
  commitItemInput: () => void
  handleItemInputKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
}

function reducePagedPreviewNavigation(
  state: PagedPreviewNavigationState,
  action: PagedPreviewNavigationAction
): PagedPreviewNavigationState {
  switch (action.type) {
    case 'reset':
      return { currentItem: 1, itemInput: '1', isEditingItemInput: false }
    case 'syncVisibleItem':
      if (
        state.currentItem === action.item &&
        (state.isEditingItemInput || state.itemInput === String(action.item))
      )
        return state
      return {
        currentItem: action.item,
        itemInput: state.isEditingItemInput ? state.itemInput : String(action.item),
        isEditingItemInput: state.isEditingItemInput
      }
    case 'startEditing':
      return { ...state, isEditingItemInput: true }
    case 'setInput':
      return { ...state, itemInput: action.value }
    case 'commit':
      return { currentItem: action.item, itemInput: String(action.item), isEditingItemInput: false }
    case 'cancelEditing':
      return { ...state, itemInput: String(state.currentItem), isEditingItemInput: false }
  }
}

export function usePagedPreviewNavigation({
  itemCount,
  layoutVersion,
  resetKey,
  scrollOffset = 24
}: UsePagedPreviewNavigationOptions): UsePagedPreviewNavigationResult {
  const [state, dispatch] = useReducer(reducePagedPreviewNavigation, {
    currentItem: 1,
    itemInput: '1',
    isEditingItemInput: false
  })
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const itemRefs = useRef<(HTMLDivElement | null)[]>([])

  useEffect(() => {
    itemRefs.current = itemRefs.current.slice(0, itemCount)
  }, [itemCount])

  useEffect(() => {
    dispatch({ type: 'reset' })
    itemRefs.current = []
    // Scroll position is owned by useTabScrollPersistence; don't clobber it here.
    // Otherwise tab switches would always land at the top of the document.
  }, [resetKey])

  useEffect(() => {
    if (itemCount < 1) return

    const nextItem = Math.min(Math.max(state.currentItem, 1), itemCount)
    const shouldSync =
      nextItem !== state.currentItem ||
      (!state.isEditingItemInput && state.itemInput !== String(nextItem))

    if (shouldSync) {
      dispatch({ type: 'syncVisibleItem', item: nextItem })
    }
  }, [itemCount, state.currentItem, state.isEditingItemInput, state.itemInput])

  useEffect(() => {
    if (itemCount < 1) return

    const container = scrollContainerRef.current
    if (!container) return

    // Items are stacked top to bottom, so their tops increase with the index.
    // A binary search reads O(log n) rects instead of every page per scroll.
    const updateCurrentItem = (): void => {
      frame = null
      const target = container.getBoundingClientRect().top + scrollOffset
      const topOf = (index: number): number | null =>
        itemRefs.current[index]?.getBoundingClientRect().top ?? null
      let low = 0
      let high = itemCount - 1
      while (low < high) {
        const middle = (low + high) >> 1
        const top = topOf(middle)
        if (top === null) return
        if (top < target) low = middle + 1
        else high = middle
      }
      let bestItem = low
      const lowTop = topOf(low)
      const previousTop = low > 0 ? topOf(low - 1) : null
      if (
        lowTop !== null &&
        previousTop !== null &&
        Math.abs(previousTop - target) <= Math.abs(lowTop - target)
      )
        bestItem = low - 1

      dispatch({ type: 'syncVisibleItem', item: bestItem + 1 })
    }

    let frame: number | null = null
    const schedule = (): void => {
      if (frame === null) frame = requestAnimationFrame(updateCurrentItem)
    }

    updateCurrentItem()
    container.addEventListener('scroll', schedule, { passive: true })
    // Covers window, sidebar, and split resizes of this pane.
    const observer = new ResizeObserver(schedule)
    observer.observe(container)

    return () => {
      container.removeEventListener('scroll', schedule)
      observer.disconnect()
      if (frame !== null) cancelAnimationFrame(frame)
    }
  }, [itemCount, layoutVersion, scrollOffset])

  const navigationTargetRef = useRef<number | null>(null)
  const clearNavigationRef = useRef<(() => void) | null>(null)
  useEffect(() => () => clearNavigationRef.current?.(), [])

  const scrollToItem = (itemNumber: number): void => {
    const element = itemRefs.current[itemNumber - 1]
    const container = scrollContainerRef.current
    if (!element) return
    clearNavigationRef.current?.()
    navigationTargetRef.current = itemNumber - 1
    if (container) {
      // A jump that needs no scrolling fires no scrollend; the timer covers it.
      const clear = (): void => {
        navigationTargetRef.current = null
        container.removeEventListener('scrollend', clear)
        clearTimeout(timer)
        clearNavigationRef.current = null
      }
      const timer = setTimeout(clear, 3000)
      container.addEventListener('scrollend', clear)
      clearNavigationRef.current = clear
    }
    element.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const commitItemInput = (): void => {
    if (itemCount < 1) return

    const parsed = Number.parseInt(state.itemInput, 10)
    const nextItem = Number.isFinite(parsed)
      ? Math.min(Math.max(parsed, 1), itemCount)
      : state.currentItem

    dispatch({ type: 'commit', item: nextItem })
    scrollToItem(nextItem)
  }

  const handleItemInputKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault()
      commitItemInput()
    }

    if (event.key === 'Escape') {
      dispatch({ type: 'cancelEditing' })
      event.currentTarget.blur()
    }
  }

  const setItemRef = (index: number, element: HTMLDivElement | null): void => {
    itemRefs.current[index] = element
  }

  const updateItemInput = (value: string): void => {
    dispatch({ type: 'setInput', value: value.replaceAll(/[^0-9]/g, '') })
  }

  const startEditingItemInput = (): void => {
    dispatch({ type: 'startEditing' })
  }

  return {
    itemInput: state.itemInput,
    scrollContainerRef,
    navigationTargetRef,
    setItemRef,
    setItemInput: updateItemInput,
    startEditingItemInput,
    commitItemInput,
    handleItemInputKeyDown
  }
}
