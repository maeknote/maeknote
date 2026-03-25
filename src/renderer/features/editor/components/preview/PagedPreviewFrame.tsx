import type { KeyboardEventHandler, ReactElement, ReactNode, RefObject } from 'react'
import { Minus, Plus } from 'lucide-react'
import { cn } from '@renderer/lib/utils'

interface PagedPreviewFrameProps {
  children: ReactNode
  totalItems: number
  itemInput: string
  scale: number
  scrollContainerRef: RefObject<HTMLDivElement | null>
  inputAriaLabel: string
  onItemInputChange: (value: string) => void
  onItemInputFocus: () => void
  onItemInputBlur: () => void
  onItemInputKeyDown: KeyboardEventHandler<HTMLInputElement>
  onZoomOut: () => void
  onZoomIn: () => void
  backgroundClassName?: string
  contentClassName?: string
}

export function PagedPreviewFrame({
  children,
  totalItems,
  itemInput,
  scale,
  scrollContainerRef,
  inputAriaLabel,
  onItemInputChange,
  onItemInputFocus,
  onItemInputBlur,
  onItemInputKeyDown,
  onZoomOut,
  onZoomIn,
  backgroundClassName,
  contentClassName
}: PagedPreviewFrameProps): ReactElement {
  return (
    <div className={cn('h-full flex flex-col bg-[#d7d9df]', backgroundClassName)}>
      <div className="preview-frame-toolbar">
        <div className="w-8 shrink-0" aria-hidden />
        <div className="flex items-center gap-2">
          <div className="preview-frame-chip">
            <input
              type="text"
              inputMode="numeric"
              value={itemInput}
              onChange={(event) => onItemInputChange(event.target.value)}
              onFocus={onItemInputFocus}
              onBlur={onItemInputBlur}
              onKeyDown={onItemInputKeyDown}
              className="w-10 bg-transparent text-right text-[12px] font-mono text-neutral-ink outline-none"
              aria-label={inputAriaLabel}
            />
            <span className="text-xs text-muted-text">/ {totalItems}</span>
          </div>
          <button
            type="button"
            onClick={onZoomOut}
            className="preview-frame-icon-button"
            aria-label="Zoom out"
          >
            <Minus className="w-4 h-4" />
          </button>
          <span className="w-14 text-center text-[12px] text-neutral-ink">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={onZoomIn}
            className="preview-frame-icon-button"
            aria-label="Zoom in"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div ref={scrollContainerRef} className="flex-1 overflow-auto px-5 py-5">
        <div className={cn('flex flex-col items-center gap-5', contentClassName)}>{children}</div>
      </div>
    </div>
  )
}
