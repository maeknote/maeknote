import type { ReactElement, RefObject } from 'react'
import { ChevronDown, ChevronUp, X } from 'lucide-react'

interface FindBarProps {
  inputRef: RefObject<HTMLInputElement | null>
  query: string
  onQueryChange: (value: string) => void
  /** e.g. "3 / 12", "No results", "Indexing…". Hidden while the query is empty. */
  statusLabel: string
  canStep: boolean
  onStep: (direction: 1 | -1) => void
  onClose: () => void
  placeholder: string
}

/**
 * Floating find bar shared by the Markdown editor and the PDF preview. Enter /
 * Shift+Enter move between matches, Escape closes. Place it in a positioned
 * container; it pins to the top right.
 */
export function FindBar({
  inputRef,
  query,
  onQueryChange,
  statusLabel,
  canStep,
  onStep,
  onClose,
  placeholder
}: FindBarProps): ReactElement {
  return (
    <div className="absolute right-3 top-2 z-20 flex items-center gap-1 rounded-md border border-border-gray bg-surface px-2 py-1 shadow-sm">
      <input
        ref={inputRef}
        type="text"
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          // Enter that confirms IME composition (e.g. Korean) must not step.
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') {
            event.preventDefault()
            onStep(event.shiftKey ? -1 : 1)
          } else if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
          }
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-44 bg-transparent text-xs text-neutral-ink outline-none"
      />
      <span className="min-w-[64px] text-right text-[11px] tabular-nums text-muted-text">
        {query ? statusLabel : ''}
      </span>
      <button
        type="button"
        className="preview-frame-icon-button"
        aria-label="Previous match"
        data-tooltip="Previous (⇧↩)"
        disabled={!canStep}
        onClick={() => onStep(-1)}
      >
        <ChevronUp className="w-4 h-4" />
      </button>
      <button
        type="button"
        className="preview-frame-icon-button"
        aria-label="Next match"
        data-tooltip="Next (↩)"
        disabled={!canStep}
        onClick={() => onStep(1)}
      >
        <ChevronDown className="w-4 h-4" />
      </button>
      <button
        type="button"
        className="preview-frame-icon-button"
        aria-label="Close find"
        data-tooltip="Close (Esc)"
        onClick={onClose}
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  )
}
