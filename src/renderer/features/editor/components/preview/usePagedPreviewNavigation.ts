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

    const updateCurrentItem = (): void => {
      const containerRect = container.getBoundingClientRect()
      let bestItem = 1
      let bestDistance = Number.POSITIVE_INFINITY

      for (let index = 0; index < itemCount; index += 1) {
        const itemElement = itemRefs.current[index]
        if (!itemElement) continue

        const rect = itemElement.getBoundingClientRect()
        const distance = Math.abs(rect.top - containerRect.top - scrollOffset)
        if (distance < bestDistance) {
          bestDistance = distance
          bestItem = index + 1
        }
      }

      dispatch({ type: 'syncVisibleItem', item: bestItem })
    }

    updateCurrentItem()
    container.addEventListener('scroll', updateCurrentItem, { passive: true })
    window.addEventListener('resize', updateCurrentItem)

    return () => {
      container.removeEventListener('scroll', updateCurrentItem)
      window.removeEventListener('resize', updateCurrentItem)
    }
  }, [itemCount, layoutVersion, scrollOffset])

  const scrollToItem = (itemNumber: number): void => {
    itemRefs.current[itemNumber - 1]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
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
    setItemRef,
    setItemInput: updateItemInput,
    startEditingItemInput,
    commitItemInput,
    handleItemInputKeyDown
  }
}
