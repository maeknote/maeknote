import { usePaneViewKey } from '../context/PaneViewContext'
import { useEffect, useRef, type RefObject } from 'react'
import { useTabStore } from '../stores/tabStore'

const SCROLL_SAVE_INTERVAL_MS = 150
const RESTORE_WINDOW_MS = 1500
const pdfPositions = new Map<string, { page: number; fraction: number; left: number }>()
useTabStore.subscribe((state) => {
  const sessions = new Set(
    state.viewGroups.flatMap((view) =>
      view.panes.flatMap((pane) =>
        state.tabs
          .filter((tab) => tab.id === pane.activeTabId)
          .map((tab) => `${tab.sessionId}:${pane.id}`)
      )
    )
  )
  for (const sessionId of pdfPositions.keys())
    if (!sessions.has(sessionId)) pdfPositions.delete(sessionId)
})

/**
 * Preserve a tab's scroll position across tab switches within the window session.
 *
 * Preview content (PDF, PPTX, DOCX, etc.) mounts asynchronously: pages render
 * one by one, and sibling hooks may reset scrollTop to zero while new content
 * swaps in. We keep re-applying the target scrollTop on every size change for
 * a short restore window; during that window user scrolls are deliberately
 * ignored so restoration isn't fought by intermediate layout shifts.
 */
export function useTabScrollPersistence(
  tabId: string,
  scrollRef: RefObject<HTMLElement | null>
): void {
  const viewKey = usePaneViewKey(tabId)
  const restoredRef = useRef(false)

  useEffect(() => {
    if (!tabId) return
    const el = scrollRef.current
    if (!el) return

    restoredRef.current = false
    const target = useTabStore.getState().scrollPositionsByTabId[viewKey] ?? 0

    const sessionId = useTabStore.getState().tabs.find((tab) => tab.id === tabId)?.sessionId
    const pageTarget = sessionId ? pdfPositions.get(viewKey) : undefined
    const pages = Array.from(el.querySelectorAll<HTMLElement>('[data-pdf-page]'))
    let pendingScrollTop: number | null = null
    let saveTimer: ReturnType<typeof setTimeout> | null = null

    const flush = (): void => {
      if (pendingScrollTop === null) return
      useTabStore.getState().updateScrollPosition(viewKey, pendingScrollTop)
      pendingScrollTop = null
    }

    const handleScroll = (): void => {
      if (!restoredRef.current) return
      if (sessionId) {
        const top = el.getBoundingClientRect().top + 20
        let low = 0
        let high = pages.length - 1
        while (low < high) {
          const middle = (low + high) >> 1
          if (pages[middle].getBoundingClientRect().bottom <= top) low = middle + 1
          else high = middle
        }
        const page = pages[low]
        if (page) {
          const rect = page.getBoundingClientRect()
          pdfPositions.set(viewKey, {
            page: Number(page.dataset.pdfPage),
            fraction: rect.height > 0 ? (top - rect.top) / rect.height : 0,
            left: el.scrollLeft
          })
        }
      }
      pendingScrollTop = el.scrollTop
      if (saveTimer !== null) return
      saveTimer = setTimeout(() => {
        saveTimer = null
        flush()
      }, SCROLL_SAVE_INTERVAL_MS)
    }

    el.addEventListener('scroll', handleScroll, { passive: true })

    let observer: ResizeObserver | null = null
    let restoreTimeout: ReturnType<typeof setTimeout> | null = null

    const finishRestore = (): void => {
      restoredRef.current = true
      observer?.disconnect()
      observer = null
      if (restoreTimeout !== null) {
        clearTimeout(restoreTimeout)
        restoreTimeout = null
      }
    }

    if (target <= 0 && !pageTarget) {
      finishRestore()
    } else {
      const applyTarget = (): void => {
        if (restoredRef.current) return
        const maxScroll = el.scrollHeight - el.clientHeight
        if (maxScroll <= 0) return
        const page = pageTarget ? pages[Math.min(pageTarget.page, pages.length) - 1] : undefined
        const pageTop =
          page && pageTarget
            ? el.scrollTop +
              page.getBoundingClientRect().top -
              el.getBoundingClientRect().top +
              pageTarget.fraction * page.getBoundingClientRect().height -
              20
            : target
        const next = Math.max(0, Math.min(pageTop, maxScroll))
        if (pageTarget) el.scrollLeft = pageTarget.left
        if (Math.abs(el.scrollTop - next) > 0.5) {
          el.scrollTop = next
        }
      }

      observer = new ResizeObserver(applyTarget)
      observer.observe(el)
      const contentRoot = el.firstElementChild
      if (contentRoot) {
        observer.observe(contentRoot)
      }
      applyTarget()

      restoreTimeout = setTimeout(finishRestore, RESTORE_WINDOW_MS)
    }

    return () => {
      el.removeEventListener('scroll', handleScroll)
      if (saveTimer !== null) {
        clearTimeout(saveTimer)
        saveTimer = null
      }
      if (observer) {
        observer.disconnect()
        observer = null
      }
      if (restoreTimeout !== null) {
        clearTimeout(restoreTimeout)
        restoreTimeout = null
      }
      // Only persist scroll positions that came from real user scroll events.
      // Reading el.scrollTop unconditionally here would let StrictMode's synthetic
      // cleanup overwrite a genuinely-saved position with 0 before content mounts.
      flush()
    }
  }, [tabId, viewKey, scrollRef])
}
