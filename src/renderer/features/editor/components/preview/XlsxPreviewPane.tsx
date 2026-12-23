import { previewDiskStats } from '../../services/externalFileSync'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement
} from 'react'
import type { XlsxPreviewResult, XlsxSheetGrid } from '@shared/xlsxPreview'
import type { PreviewPaneProps } from './types'
import { PreviewErrorView } from './PreviewErrorView'
import { PreviewLoadingView } from './PreviewLoadingView'
import { DocumentViewer } from './DocumentViewer'
import { useAnchoredPreviewZoom } from './useAnchoredPreviewZoom'
import { useTabPreviewScale } from '../../hooks/useTabPreviewScale'
import {
  gridRangeToTsv,
  xlsxVisibleRange,
  xlsxCellAtPoint,
  XLSX_ROW_HEIGHT as ROW,
  XLSX_COLUMN_WIDTH as COLUMN,
  XLSX_HEADER_HEIGHT as HEADER,
  XLSX_HEADER_WIDTH as GUTTER
} from './xlsxModel'
import {
  columnLabel,
  normalizeRange,
  selectionContains,
  singleSelection,
  type CellPosition,
  type SelectionModel
} from '@renderer/features/spreadsheet'

const clampScale = (value: number): number => Math.min(8, Math.max(0.1, value))
interface SheetState {
  top: number
  left: number
  selection: SelectionModel
}
const initialSelection = (): SelectionModel => singleSelection({ rowIdx: 0, colIdx: 0 })

/** Source bytes and workbook objects never enter this renderer. */
export function XlsxPreviewPane(props: PreviewPaneProps): ReactElement {
  return (
    <XlsxDocument
      key={`${props.tab.sessionId}:${props.tab.id}:${props.tab.previewNonce}`}
      {...props}
    />
  )
}

function XlsxDocument({ tab, onResources }: PreviewPaneProps): ReactElement {
  const [requestedSheet, setRequestedSheet] = useState<string>()
  const [sheetNames, setSheetNames] = useState<string[]>([])
  const [result, setResult] = useState<XlsxPreviewResult | null>(null)
  const [loading, setLoading] = useState(true)
  const version = useRef<string | undefined>(undefined)
  const [attempt, setAttempt] = useState(0)
  const [scale, setScale] = useTabPreviewScale(tab.id)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const gridRef = useRef<HTMLDivElement | null>(null)
  const [viewport, setViewport] = useState({ top: 0, left: 0, width: 800, height: 600 })
  const [selection, setSelection] = useState<SelectionModel>(initialSelection)
  const sheetState = useRef(new Map<string, SheetState>())
  const resourcesRef = useRef(onResources)
  resourcesRef.current = onResources
  const grid: XlsxSheetGrid | null = !loading && result?.success ? result.grid : null
  useAnchoredPreviewZoom({ scrollContainerRef: scrollRef, scale, setScale, clampScale })

  useEffect(() => {
    const requestId = crypto.randomUUID()
    let cancelled = false
    setLoading(true)
    setResult(null)
    resourcesRef.current?.({ source: null, renderBytes: 0 })
    void window.api
      .readXlsxPreview({
        requestId,
        tabSessionId: tab.sessionId,
        filePath: tab.id,
        sourceVersion: version.current,
        sheet: requestedSheet
      })
      .then((next) => {
        if (cancelled) return
        if (next.success) {
          previewDiskStats.set(tab.id, { ...next.diskStat, nonce: tab.previewNonce })
          version.current = next.sourceVersion
          setSheetNames(next.sheetNames)
          resourcesRef.current?.({ source: null, renderBytes: next.estimatedBytes })
        }
        setResult(next)
        setLoading(false)
      })
      .catch(() => {
        if (!cancelled) {
          setResult({ success: false, code: 'failed', error: 'Failed to read spreadsheet.' })
          setLoading(false)
        }
      })
    return () => {
      cancelled = true
      void window.api.cancelXlsxPreview(requestId).catch(() => {})
      resourcesRef.current?.({ source: null, renderBytes: 0 })
    }
  }, [tab.id, tab.sessionId, tab.previewNonce, requestedSheet, attempt])

  useEffect(() => {
    const container = scrollRef.current
    if (!container) return
    const update = (): void =>
      setViewport({
        top: container.scrollTop,
        left: container.scrollLeft,
        width: container.clientWidth,
        height: container.clientHeight
      })
    const observer = new ResizeObserver(update)
    observer.observe(container)
    container.addEventListener('scroll', update, { passive: true })
    update()
    return () => {
      observer.disconnect()
      container.removeEventListener('scroll', update)
    }
  }, [])

  // Before the sheet is painted, or the previous sheet's selection and rows show for a frame.
  useLayoutEffect(() => {
    if (!grid) return
    const state = sheetState.current.get(grid.name)
    setSelection(state?.selection ?? initialSelection())
    const container = scrollRef.current
    if (!container) return
    container.scrollTop = state?.top ?? 0
    container.scrollLeft = state?.left ?? 0
    const { scrollTop: top, scrollLeft: left } = container
    setViewport((current) => ({ ...current, top, left }))
  }, [grid])

  useEffect(() => {
    if (grid)
      sheetState.current.set(grid.name, { top: viewport.top, left: viewport.left, selection })
  }, [grid, viewport.top, viewport.left, selection])

  const dragging = useRef<{ anchor: CellPosition; x: number; y: number } | null>(null)
  useEffect(() => {
    if (!grid || !grid.rowCount || !grid.colCount) return
    let animation = 0
    const extend = (): void => {
      const drag = dragging.current
      const container = scrollRef.current
      if (!drag || !container) return
      const rect = container.getBoundingClientRect()
      const x = Math.max(0, Math.min(container.clientWidth - 1, drag.x - rect.left))
      const y = Math.max(0, Math.min(container.clientHeight - 1, drag.y - rect.top))
      const focus = xlsxCellAtPoint(grid, x, y, container.scrollLeft, container.scrollTop, scale)
      setSelection({
        activeCell: focus,
        anchor: drag.anchor,
        ranges: [{ anchor: drag.anchor, focus, kind: 'cell' }]
      })
    }
    const tick = (): void => {
      const drag = dragging.current
      const container = scrollRef.current
      if (!drag || !container) {
        animation = 0
        return
      }
      const rect = container.getBoundingClientRect()
      container.scrollBy(
        drag.x < rect.left + 24 ? -16 : drag.x > rect.right - 24 ? 16 : 0,
        drag.y < rect.top + 24 ? -16 : drag.y > rect.bottom - 24 ? 16 : 0
      )
      extend()
      animation = requestAnimationFrame(tick)
    }
    const move = (event: PointerEvent): void => {
      if (!dragging.current) return
      dragging.current.x = event.clientX
      dragging.current.y = event.clientY
      extend()
      if (!animation) animation = requestAnimationFrame(tick)
    }
    const stop = (): void => {
      dragging.current = null
      cancelAnimationFrame(animation)
      animation = 0
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    return () => {
      stop()
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
  }, [grid, scale])

  const reveal = useCallback(
    (cell: CellPosition) => {
      const container = scrollRef.current
      if (!container) return
      const top = (HEADER + cell.rowIdx * ROW) * scale
      const left = (GUTTER + cell.colIdx * COLUMN) * scale
      if (top < container.scrollTop + HEADER * scale) container.scrollTop = top - HEADER * scale
      else if (top + ROW * scale > container.scrollTop + container.clientHeight)
        container.scrollTop = top + ROW * scale - container.clientHeight
      if (left < container.scrollLeft + GUTTER * scale) container.scrollLeft = left - GUTTER * scale
      else if (left + COLUMN * scale > container.scrollLeft + container.clientWidth)
        container.scrollLeft = left + COLUMN * scale - container.clientWidth
    },
    [scale]
  )

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (!grid || !grid.rowCount || !grid.colCount) return
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'c') {
      event.preventDefault()
      void navigator.clipboard
        .writeText(gridRangeToTsv(grid.cells, normalizeRange(selection.ranges[0])))
        .catch(() => {})
      return
    }
    const deltas: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
      PageUp: [-Math.max(1, Math.floor(viewport.height / scale / ROW) - 1), 0],
      PageDown: [Math.max(1, Math.floor(viewport.height / scale / ROW) - 1), 0]
    }
    const delta = deltas[event.key]
    if (!delta) return
    event.preventDefault()
    const focus = {
      rowIdx: Math.max(0, Math.min(grid.rowCount - 1, selection.activeCell.rowIdx + delta[0])),
      colIdx: Math.max(0, Math.min(grid.colCount - 1, selection.activeCell.colIdx + delta[1]))
    }
    setSelection(
      event.shiftKey
        ? {
            activeCell: focus,
            anchor: selection.anchor,
            ranges: [{ anchor: selection.anchor, focus, kind: 'cell' }]
          }
        : singleSelection(focus)
    )
    reveal(focus)
  }

  const range = grid ? xlsxVisibleRange(grid, viewport, scale) : null
  const rows = range
    ? Array.from(
        { length: Math.max(0, range.bottom - range.top + 1) },
        (_, index) => range.top + index
      )
    : []
  const columns = range
    ? Array.from(
        { length: Math.max(0, range.right - range.left + 1) },
        (_, index) => range.left + index
      )
    : []
  const footer = sheetNames.length ? (
    <div
      role="tablist"
      aria-label="Sheets"
      className="flex gap-1 overflow-x-auto border-t border-border-gray bg-surface px-2 py-1"
    >
      {sheetNames.map((name) => (
        <button
          key={name}
          type="button"
          role="tab"
          aria-selected={name === (requestedSheet ?? sheetNames[0])}
          onClick={() => setRequestedSheet(name)}
          className={`shrink-0 border-b-2 px-3 py-1 text-xs ${name === (requestedSheet ?? sheetNames[0]) ? 'border-maek-red text-neutral-ink' : 'border-transparent text-muted-text'}`}
        >
          {name}
        </button>
      ))}
    </div>
  ) : null

  return (
    <DocumentViewer
      scrollContainerRef={scrollRef}
      scrollClassName="p-0"
      layout="flush"
      footer={footer}
      statusText={
        grid?.truncated
          ? `Partial preview: ${grid.rowCount} of ${grid.originalRows} rows, ${grid.colCount} of ${grid.originalCols} columns`
          : null
      }
      zoom={{
        scale,
        onZoomOut: () => setScale((value) => clampScale(value - 0.1)),
        onZoomIn: () => setScale((value) => clampScale(value + 0.1))
      }}
    >
      {loading ? (
        <PreviewLoadingView label="Preparing spreadsheet..." />
      ) : result && !result.success ? (
        <div>
          <PreviewErrorView message={result.error} />
          <button
            type="button"
            className="px-4 py-2 text-sm text-maek-red"
            onClick={() => {
              version.current = undefined
              setRequestedSheet(undefined)
              sheetState.current.clear()
              setAttempt((value) => value + 1)
            }}
          >
            Retry preview
          </button>
        </div>
      ) : !grid || !grid.rowCount || !grid.colCount ? (
        <p className="p-4 text-sm text-muted-text">This sheet is empty.</p>
      ) : (
        <div
          ref={gridRef}
          role="grid"
          aria-label={`${grid.name} sheet`}
          aria-readonly="true"
          aria-rowcount={grid.rowCount}
          aria-colcount={grid.colCount}
          tabIndex={0}
          onKeyDown={onKeyDown}
          className="relative outline-none select-none text-sm"
          style={{
            zoom: scale,
            width: GUTTER + grid.colCount * COLUMN,
            height: HEADER + grid.rowCount * ROW
          }}
        >
          <div
            role="row"
            className="sticky top-0 z-20 bg-surface-overlay-strong"
            style={{ height: HEADER, width: '100%' }}
          >
            {columns.map((column) => (
              <div
                role="columnheader"
                key={column}
                className="absolute border-b border-r border-border-gray bg-surface-overlay-strong px-3 text-xs text-muted-text"
                style={{
                  top: 0,
                  left: GUTTER + column * COLUMN,
                  width: COLUMN,
                  height: HEADER,
                  lineHeight: `${HEADER}px`
                }}
              >
                {columnLabel(column)}
              </div>
            ))}
            <div
              className="sticky left-0 z-30 border-b border-r border-border-gray bg-surface-overlay-strong"
              style={{ width: GUTTER, height: HEADER }}
            />
          </div>
          {rows.map((row) => (
            <div
              role="row"
              aria-rowindex={row + 1}
              key={row}
              className="absolute"
              style={{ top: HEADER + row * ROW, height: ROW, width: '100%' }}
            >
              {columns.map((column) => (
                <div
                  role="gridcell"
                  aria-rowindex={row + 1}
                  aria-colindex={column + 1}
                  aria-selected={selectionContains(selection, row, column)}
                  key={column}
                  data-xlsx-row={row}
                  data-xlsx-col={column}
                  onPointerDown={(event) => {
                    if (event.button !== 0) return
                    event.preventDefault()
                    gridRef.current?.focus({ preventScroll: true })
                    const cell = { rowIdx: row, colIdx: column }
                    const anchor = event.shiftKey ? selection.anchor : cell
                    dragging.current = { anchor, x: event.clientX, y: event.clientY }
                    setSelection({
                      activeCell: cell,
                      anchor,
                      ranges: [{ anchor, focus: cell, kind: 'cell' }]
                    })
                  }}
                  className={`absolute truncate border-b border-r border-border-gray px-3 text-neutral-ink ${selectionContains(selection, row, column) ? 'bg-maek-red/10' : 'bg-surface'} ${selection.activeCell.rowIdx === row && selection.activeCell.colIdx === column ? 'shadow-[inset_0_0_0_2px_var(--color-maek-red)]' : ''}`}
                  style={{
                    left: GUTTER + column * COLUMN,
                    width: COLUMN,
                    height: ROW,
                    lineHeight: `${ROW}px`
                  }}
                >
                  {grid.cells[row][column] || '\u00a0'}
                </div>
              ))}
              <div
                role="rowheader"
                className="sticky left-0 z-10 border-b border-r border-border-gray bg-surface-overlay-strong px-2 text-right text-xs text-muted-text"
                style={{ width: GUTTER, height: ROW, lineHeight: `${ROW}px` }}
              >
                {row + 1}
              </div>
            </div>
          ))}
        </div>
      )}
    </DocumentViewer>
  )
}
