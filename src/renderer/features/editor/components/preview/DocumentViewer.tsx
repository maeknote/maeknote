import {
  useRef,
  type KeyboardEventHandler,
  type ReactElement,
  type ReactNode,
  type RefObject
} from 'react'
import { Minus, Plus } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { useTabScrollPersistence } from '../../hooks/useTabScrollPersistence'
import { FileHeaderActions, useHasFileHeader } from '../file-header/FileHeaderSlot'

interface DocumentViewerProps {
  children: ReactNode
  statusText?: string | null
  scrollContainerRef?: RefObject<HTMLDivElement | null>
  tabId?: string
  backgroundClassName?: string
  layout?: 'paged' | 'flush'
  /** Additional classes for the inner content wrapper. */
  contentClassName?: string
  /**
   * Classes for the scroll viewport. Defaults to centered page padding suited
   * to page formats (PDF/PPTX/DOCX). Pass e.g. `p-0` so grid formats (XLSX/CSV)
   * start flush against the edge.
   */
  scrollClassName?: string
  toolbarActions?: ReactNode
  /** Rendered below the scroll viewport, outside the scroll area (e.g. sheet tabs). */
  footer?: ReactNode
  itemNavigation?: {
    totalItems: number
    itemInput: string
    inputAriaLabel: string
    onItemInputChange: (value: string) => void
    onItemInputFocus: () => void
    onItemInputBlur: () => void
    onItemInputKeyDown: KeyboardEventHandler<HTMLInputElement>
  } | null
  zoom?: {
    scale: number
    onZoomOut: () => void
    onZoomIn: () => void
  } | null
}

export function DocumentViewer({
  children,
  statusText = null,
  scrollContainerRef,
  tabId,
  backgroundClassName,
  contentClassName,
  layout = 'paged',
  scrollClassName,
  toolbarActions,
  footer,
  itemNavigation = null,
  zoom = null
}: DocumentViewerProps): ReactElement {
  const hasToolbar = Boolean(statusText || itemNavigation || zoom || toolbarActions)
  const inFileHeader = useHasFileHeader()
  const internalScrollRef = useRef<HTMLDivElement | null>(null)
  const effectiveScrollRef = scrollContainerRef ?? internalScrollRef

  useTabScrollPersistence(tabId ?? '', effectiveScrollRef)

  const controls = (
    <>
      {toolbarActions}
      {itemNavigation && (
        <div className="preview-frame-chip">
          <input
            type="text"
            inputMode="numeric"
            value={itemNavigation.itemInput}
            onChange={(event) => itemNavigation.onItemInputChange(event.target.value)}
            onFocus={itemNavigation.onItemInputFocus}
            onBlur={itemNavigation.onItemInputBlur}
            onKeyDown={itemNavigation.onItemInputKeyDown}
            className="w-10 bg-transparent text-right text-[12px] font-mono text-neutral-ink outline-none"
            aria-label={itemNavigation.inputAriaLabel}
          />
          <span className="text-xs text-muted-text">/ {itemNavigation.totalItems}</span>
        </div>
      )}

      {zoom && (
        <>
          <button
            type="button"
            onClick={zoom.onZoomOut}
            className="preview-frame-icon-button"
            aria-label="Zoom out"
          >
            <Minus className="w-4 h-4" />
          </button>
          <span className="w-12 text-center text-[12px] text-neutral-ink tabular-nums">
            {Math.round(zoom.scale * 100)}%
          </span>
          <button
            type="button"
            onClick={zoom.onZoomIn}
            className="preview-frame-icon-button"
            aria-label="Zoom in"
          >
            <Plus className="w-4 h-4" />
          </button>
        </>
      )}
    </>
  )
  const status = statusText ? (
    <div className="preview-frame-chip max-w-[280px] truncate text-xs">{statusText}</div>
  ) : null

  return (
    <div className={cn('h-full flex flex-col overflow-hidden', backgroundClassName)}>
      {hasToolbar && inFileHeader && (
        <FileHeaderActions>
          {status}
          {controls}
        </FileHeaderActions>
      )}
      {hasToolbar && !inFileHeader && (
        <div className="preview-frame-toolbar flex-wrap gap-y-2">
          <div className="flex min-w-0 items-center gap-2">{status}</div>
          <div className="ml-auto flex items-center justify-end gap-2">{controls}</div>
        </div>
      )}

      <div
        ref={effectiveScrollRef}
        className={cn('flex-1 overflow-auto', scrollClassName ?? 'px-5 py-5')}
      >
        <div
          className={cn(
            layout === 'paged'
              ? 'flex w-max min-w-full flex-col items-center gap-5'
              : 'flex min-w-0 flex-col items-stretch gap-0',
            contentClassName
          )}
        >
          {children}
        </div>
      </div>
      {footer}
    </div>
  )
}
