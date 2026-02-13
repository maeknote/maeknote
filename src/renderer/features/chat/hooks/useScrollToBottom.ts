import { useCallback, useEffect, useRef, useState } from 'react'

export function useScrollToBottom(dependency: unknown) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [isAtBottom, setIsAtBottom] = useState(true)

  const scrollToBottom = useCallback(() => {
    const el = containerRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [])

  const handleScroll = useCallback(() => {
    const el = containerRef.current
    if (!el) return
    const threshold = 100
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < threshold
    setIsAtBottom(atBottom)
  }, [])

  // Auto-scroll when new content arrives and user is at bottom
  useEffect(() => {
    if (isAtBottom) {
      scrollToBottom()
    }
  }, [dependency, isAtBottom, scrollToBottom])

  return { containerRef, isAtBottom, scrollToBottom, handleScroll }
}
