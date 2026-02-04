import { useCallback, useRef, type RefObject } from 'react'

interface UseAutoResizeOptions {
  minHeight?: number
  maxHeight?: number
}

export function useAutoResize(options: UseAutoResizeOptions = {}): {
  textareaRef: RefObject<HTMLTextAreaElement | null>
  adjustHeight: () => void
  resetHeight: () => void
} {
  const { minHeight = 40, maxHeight = 200 } = options
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const adjustHeight = useCallback(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    const newHeight = Math.min(Math.max(el.scrollHeight, minHeight), maxHeight)
    el.style.height = `${newHeight}px`
    el.style.overflowY = el.scrollHeight > maxHeight ? 'auto' : 'hidden'
  }, [minHeight, maxHeight])

  const resetHeight = useCallback(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = `${minHeight}px`
    el.style.overflowY = 'hidden'
  }, [minHeight])

  return { textareaRef, adjustHeight, resetHeight }
}
