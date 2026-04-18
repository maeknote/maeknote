import { useEffect, useRef, type RefObject } from 'react'
import { useTabStore } from '../stores/tabStore'

const SCROLL_SAVE_INTERVAL_MS = 150
const RESTORE_WINDOW_MS = 1500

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
  const restoredRef = useRef(false)

  useEffect(() => {
    if (!tabId) return
    const el = scrollRef.current
    if (!el) return

    restoredRef.current = false
    const target = useTabStore.getState().scrollPositionsByTabId[tabId] ?? 0

    let pendingScrollTop: number | null = null
    let saveTimer: ReturnType<typeof setTimeout> | null = null

    const flush = (): void => {
      if (pendingScrollTop === null) return
      useTabStore.getState().updateScrollPosition(tabId, pendingScrollTop)
      pendingScrollTop = null
    }

    const handleScroll = (): void => {
      if (!restoredRef.current) return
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

    if (target <= 0) {
      finishRestore()
    } else {
      const applyTarget = (): void => {
        if (restoredRef.current) return
        const maxScroll = el.scrollHeight - el.clientHeight
        if (maxScroll <= 0) return
        const next = Math.min(target, maxScroll)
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
  }, [tabId, scrollRef])
}
