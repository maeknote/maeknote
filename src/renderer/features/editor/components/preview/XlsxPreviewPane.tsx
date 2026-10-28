import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement
} from 'react'
import type { PreviewFormatProps } from './types'
import { PreviewErrorView } from './PreviewErrorView'
import { DocumentViewer } from './DocumentViewer'
import { useAnchoredPreviewZoom } from './useAnchoredPreviewZoom'
import { useTabPreviewScale } from '../../hooks/useTabPreviewScale'
import { stringBytes, useReportRenderBytes } from './previewResources'
import {
  parseXlsxGrids,
  gridRangeToTsv,
  XLSX_MAX_ROWS,
  XLSX_MAX_COLS,
  type SheetGrid
} from './xlsxModel'
import {
  columnLabel,
  normalizeRange,
  selectionContains,
  singleSelection,
  type CellPosition,
  type SelectionModel
} from '@renderer/features/spreadsheet'

const MIN_SCALE = 0.6
const MAX_SCALE = 2.4
/** Auto-scroll step when a drag reaches the viewport edge. */
const AUTO_SCROLL_EDGE = 24
const AUTO_SCROLL_STEP = 16

function clampScale(value: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, value))
}

function parseError(bytes: ArrayBuffer): { grids: SheetGrid[]; error: string | null } {
  try {
    return { grids: parseXlsxGrids(bytes), error: null }
  } catch (error) {
    return {
      grids: [],
      error: error instanceof Error ? error.message : 'Failed to read spreadsheet'
    }
  }
}

interface SheetUiState {
  scrollTop: number
  scrollLeft: number
  selection: SelectionModel
}

function clampCell(grid: SheetGrid, position: CellPosition): CellPosition {
  return {
    rowIdx: Math.max(0, Math.min(grid.rowCount - 1, position.rowIdx)),
    colIdx: Math.max(0, Math.min(grid.colCount - 1, position.colIdx))
  }
}

export function XlsxPreviewPane({ tab, source }: PreviewFormatProps): ReactElement {
  const { grids, error } = useMemo(() => parseError(source.bytes), [source.bytes])

  const parsedBytes = useMemo(
    () =>
      grids.reduce(
        (total, grid) =>
          total +
          grid.cells.reduce(
            (rowTotal, row) =>
              rowTotal + row.reduce((cellTotal, cell) => cellTotal + stringBytes(cell), 0),
            0
          ),
        0
      ),
    [grids]
  )
  useReportRenderBytes(parsedBytes)

  const [activeSheetName, setActiveSheetName] = useState<string>(grids[0]?.name ?? '')
  const [scale, setScale] = useTabPreviewScale(tab.id)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)

  useAnchoredPreviewZoom({ scrollContainerRef, scale, setScale, clampScale })

  const activeSheet =
    grids.find((grid) => grid.name === activeSheetName) ?? grids.find((grid) => grid.rowCount > 0)

  // Per-sheet scroll + selection, restored on tab switch.
  const sheetStateRef = useRef(new Map<string, SheetUiState>())
  const [selection, setSelectionState] = useState<SelectionModel>(() =>
    singleSelection({ rowIdx: 0, colIdx: 0 })
  )

  const setSelection = useCallback(
    (next: SelectionModel) => {
      setSelectionState(next)
      if (activeSheet) {
        const state = sheetStateRef.current.get(activeSheet.name)
        sheetStateRef.current.set(activeSheet.name, {
          scrollTop: state?.scrollTop ?? 0,
          scrollLeft: state?.scrollLeft ?? 0,
          selection: next
        })
      }
    },
    [activeSheet]
  )

  // Restore (or initialize) selection + scroll when the active sheet changes.
  useEffect(() => {
    if (!activeSheet) return
    const state = sheetStateRef.current.get(activeSheet.name)
    const restored = state?.selection ?? singleSelection({ rowIdx: 0, colIdx: 0 })
    setSelectionState(restored)
    const container = scrollContainerRef.current
    if (container && state) {
      container.scrollTop = state.scrollTop
      container.scrollLeft = state.scrollLeft
    } else if (container) {
      container.scrollTop = 0
      container.scrollLeft = 0
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSheet?.name])

  // Persist scroll position for the active sheet.
  const handleScroll = useCallback(() => {
    const container = scrollContainerRef.current
    if (!container || !activeSheet) return
    const prev = sheetStateRef.current.get(activeSheet.name)
    sheetStateRef.current.set(activeSheet.name, {
      scrollTop: container.scrollTop,
      scrollLeft: container.scrollLeft,
      selection: prev?.selection ?? selection
    })
  }, [activeSheet, selection])

  // --- Pointer selection (drag to extend a rectangle) ----------------------

  const draggingRef = useRef(false)
  const autoScrollRef = useRef<number | null>(null)
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null)

  const stopAutoScroll = useCallback(() => {
    if (autoScrollRef.current !== null) {
      cancelAnimationFrame(autoScrollRef.current)
      autoScrollRef.current = null
    }
  }, [])

  const extendTo = useCallback(
    (focus: CellPosition) => {
      setSelection({
        activeCell: focus,
        anchor: selection.anchor,
        ranges: [{ anchor: selection.anchor, focus, kind: 'cell' }]
      })
    },
    [selection.anchor, setSelection]
  )

  const cellFromPoint = useCallback(
    (grid: SheetGrid, x: number, y: number): CellPosition | null => {
      const target = document
        .elementFromPoint(x, y)
        ?.closest<HTMLElement>('[data-xlsx-row][data-xlsx-col]')
      if (!target) return null
      const rowIdx = Number(target.dataset.xlsxRow)
      const colIdx = Number(target.dataset.xlsxCol)
      if (Number.isNaN(rowIdx) || Number.isNaN(colIdx)) return null
      return clampCell(grid, { rowIdx, colIdx })
    },
    []
  )

  const runAutoScroll = useCallback(() => {
    const container = scrollContainerRef.current
    const pointer = lastPointerRef.current
    if (!container || !pointer || !draggingRef.current || !activeSheet) {
      autoScrollRef.current = null
      return
    }
    const rect = container.getBoundingClientRect()
    let dx = 0
    let dy = 0
    if (pointer.y < rect.top + AUTO_SCROLL_EDGE) dy = -AUTO_SCROLL_STEP
    else if (pointer.y > rect.bottom - AUTO_SCROLL_EDGE) dy = AUTO_SCROLL_STEP
    if (pointer.x < rect.left + AUTO_SCROLL_EDGE) dx = -AUTO_SCROLL_STEP
    else if (pointer.x > rect.right - AUTO_SCROLL_EDGE) dx = AUTO_SCROLL_STEP
    if (dx !== 0 || dy !== 0) {
      container.scrollBy(dx, dy)
      const cell = cellFromPoint(activeSheet, pointer.x, pointer.y)
      if (cell) extendTo(cell)
    }
    autoScrollRef.current = requestAnimationFrame(runAutoScroll)
  }, [activeSheet, cellFromPoint, extendTo])

  const handleCellPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLTableCellElement>, position: CellPosition) => {
      if (event.button !== 0 || !activeSheet) return
      event.preventDefault()
      const cell = clampCell(activeSheet, position)
      if (event.shiftKey) {
        extendTo(cell)
      } else {
        setSelection(singleSelection(cell))
      }
      draggingRef.current = true
      lastPointerRef.current = { x: event.clientX, y: event.clientY }
    },
    [activeSheet, extendTo, setSelection]
  )

  useEffect(() => {
    if (!activeSheet) return undefined
    const onMove = (event: PointerEvent): void => {
      if (!draggingRef.current) return
      lastPointerRef.current = { x: event.clientX, y: event.clientY }
      const cell = cellFromPoint(activeSheet, event.clientX, event.clientY)
      if (cell) extendTo(cell)
      if (autoScrollRef.current === null) {
        autoScrollRef.current = requestAnimationFrame(runAutoScroll)
      }
    }
    const onUp = (): void => {
      draggingRef.current = false
      lastPointerRef.current = null
      stopAutoScroll()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      stopAutoScroll()
    }
  }, [activeSheet, cellFromPoint, extendTo, runAutoScroll, stopAutoScroll])

  // --- Keyboard navigation + copy ------------------------------------------

  const copySelection = useCallback(() => {
    if (!activeSheet) return
    const range = normalizeRange(
      selection.ranges[0] ?? singleSelection(selection.activeCell).ranges[0]
    )
    const tsv = gridRangeToTsv(activeSheet.cells, range)
    void navigator.clipboard?.writeText(tsv)
  }, [activeSheet, selection])

  const scrollActiveIntoView = useCallback((position: CellPosition) => {
    const container = scrollContainerRef.current
    if (!container) return
    const target = container.querySelector<HTMLElement>(
      `[data-xlsx-row="${position.rowIdx}"][data-xlsx-col="${position.colIdx}"]`
    )
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [])

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (!activeSheet) return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'c') {
        event.preventDefault()
        copySelection()
        return
      }
      const deltas: Record<string, CellPosition> = {
        ArrowUp: { rowIdx: -1, colIdx: 0 },
        ArrowDown: { rowIdx: 1, colIdx: 0 },
        ArrowLeft: { rowIdx: 0, colIdx: -1 },
        ArrowRight: { rowIdx: 0, colIdx: 1 }
      }
      const delta = deltas[event.key]
      if (!delta) return
      event.preventDefault()
      const base = selection.activeCell
      const next = clampCell(activeSheet, {
        rowIdx: base.rowIdx + delta.rowIdx,
        colIdx: base.colIdx + delta.colIdx
      })
      if (event.shiftKey) {
        extendTo(next)
      } else {
        setSelection(singleSelection(next))
      }
      scrollActiveIntoView(next)
    },
    [activeSheet, copySelection, extendTo, scrollActiveIntoView, selection.activeCell, setSelection]
  )

  if (error) {
    return <PreviewErrorView message={error} />
  }

  if (!activeSheet) {
    return <PreviewErrorView message="This spreadsheet does not contain any visible cells." />
  }

  const columns = Array.from({ length: activeSheet.colCount }, (_, index) => index)

  const footer =
    grids.length > 0 ? (
      <div
        role="tablist"
        aria-label="Sheets"
        className="flex items-center gap-1 overflow-x-auto border-t border-border-gray bg-surface px-2 py-1"
      >
        {grids.map((grid) => {
          const active = grid.name === activeSheet.name
          return (
            <button
              key={grid.name}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveSheetName(grid.name)}
              className={
                active
                  ? 'shrink-0 border-b-2 border-maek-red px-3 py-1 text-xs text-neutral-ink'
                  : 'shrink-0 border-b-2 border-transparent px-3 py-1 text-xs text-muted-text hover:text-neutral-ink transition-colors'
              }
            >
              {grid.name}
            </button>
          )
        })}
      </div>
    ) : null

  return (
    <DocumentViewer
      scrollContainerRef={scrollContainerRef}
      tabId={tab.id}
      scrollClassName="p-0"
      contentClassName="items-stretch gap-0"
      footer={footer}
      zoom={{
        scale,
        onZoomOut: () => setScale((value) => clampScale(value - 0.1)),
        onZoomIn: () => setScale((value) => clampScale(value + 0.1))
      }}
    >
      <div
        role="grid"
        aria-label={`${activeSheet.name} sheet`}
        aria-readonly="true"
        tabIndex={0}
        onKeyDown={handleKeyDown}
        onScroll={handleScroll}
        className="w-full outline-none"
        style={{ zoom: scale }}
      >
        <table className="border-collapse text-sm select-none">
          <thead>
            <tr>
              <th className="sticky left-0 top-0 z-20 min-w-[44px] border-b border-r border-border-gray bg-surface-overlay-strong px-2 py-1 text-xs font-normal text-muted-text" />
              {columns.map((colIdx) => (
                <th
                  key={colIdx}
                  className="sticky top-0 z-10 min-w-[120px] border-b border-r border-border-gray bg-surface-overlay-strong px-3 py-1 text-xs font-medium text-muted-text last:border-r-0"
                >
                  {columnLabel(colIdx)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {activeSheet.cells.map((row, rowIdx) => (
              <tr key={rowIdx} className="border-b border-border-gray last:border-b-0">
                <th
                  scope="row"
                  className="sticky left-0 z-10 min-w-[44px] border-r border-border-gray bg-surface-overlay-strong px-2 py-1 text-right text-xs font-normal text-muted-text"
                >
                  {rowIdx + 1}
                </th>
                {columns.map((colIdx) => {
                  const selected = selectionContains(selection, rowIdx, colIdx)
                  const isActiveCell =
                    selection.activeCell.rowIdx === rowIdx && selection.activeCell.colIdx === colIdx
                  return (
                    <td
                      key={colIdx}
                      role="gridcell"
                      aria-selected={selected}
                      data-xlsx-row={rowIdx}
                      data-xlsx-col={colIdx}
                      onPointerDown={(event) => handleCellPointerDown(event, { rowIdx, colIdx })}
                      className={
                        'min-w-[120px] max-w-[320px] truncate border-r border-border-gray px-3 py-2 align-top text-neutral-ink last:border-r-0 ' +
                        (selected ? 'bg-maek-red/10 ' : 'bg-surface ') +
                        (isActiveCell ? 'shadow-[inset_0_0_0_2px_var(--color-maek-red)]' : '')
                      }
                    >
                      {row[colIdx] || '\u00a0'}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>

        {activeSheet.truncated && (
          <p className="px-4 py-2 text-xs text-muted-text">
            Preview is truncated to the first {XLSX_MAX_ROWS} rows and {XLSX_MAX_COLS} columns.
          </p>
        )}
      </div>
    </DocumentViewer>
  )
}
