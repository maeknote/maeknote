import { forwardRef, useCallback, useImperativeHandle, useMemo, useRef } from 'react'
import { useAutoResize } from '../hooks/useAutoResize'
import { highlightMentions } from '../utils/mentionHighlight'

interface AutoResizeTextareaProps {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => boolean
  placeholder?: string
  disabled?: boolean
  attachedFileNames?: Set<string>
}

export const AutoResizeTextarea = forwardRef<HTMLTextAreaElement, AutoResizeTextareaProps>(
  function AutoResizeTextarea(
    {
      value,
      onChange,
      onSubmit,
      onKeyDown: externalKeyDown,
      placeholder = 'Ask anything...',
      disabled = false,
      attachedFileNames
    },
    ref
  ) {
    const { textareaRef, adjustHeight } = useAutoResize()
    const backdropRef = useRef<HTMLDivElement>(null)

    // Merge forwarded ref with internal ref
    useImperativeHandle(ref, () => textareaRef.current!, [textareaRef])

    const highlightedHtml = useMemo(
      () => highlightMentions(value, attachedFileNames ?? new Set()),
      [value, attachedFileNames]
    )

    const handleChange = useCallback(
      (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        onChange(e.target.value)
        adjustHeight()
      },
      [onChange, adjustHeight]
    )

    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        // Let external handler intercept first
        if (externalKeyDown?.(e)) return

        if (e.nativeEvent.isComposing) return
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault()
          onSubmit()
        }
      },
      [externalKeyDown, onSubmit]
    )

    const handleScroll = useCallback(() => {
      if (backdropRef.current && textareaRef.current) {
        backdropRef.current.scrollTop = textareaRef.current.scrollTop
      }
    }, [textareaRef])

    return (
      <div className="relative">
        {/* Backdrop: renders colored mention text behind transparent textarea */}
        <div
          ref={backdropRef}
          className="mention-backdrop absolute inset-0 text-sm px-2 py-1.5"
          style={{ minHeight: '40px', maxHeight: '200px' }}
          dangerouslySetInnerHTML={{ __html: highlightedHtml }}
          aria-hidden="true"
        />
        <textarea
          ref={textareaRef}
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onScroll={handleScroll}
          placeholder={placeholder}
          disabled={disabled}
          className="relative w-full resize-none bg-transparent text-sm text-transparent caret-[var(--color-neutral-ink)] placeholder:text-muted-text focus:outline-none px-2 py-1.5"
          style={{ minHeight: '40px', maxHeight: '200px', overflowY: 'hidden' }}
          rows={1}
        />
      </div>
    )
  }
)
