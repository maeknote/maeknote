import { useAnchoredPreviewZoom, useTabPreviewScale } from '@renderer/features/editor/previewZoom'
import { matchesAllWords, searchWords } from '@shared/searchWords'
import { filterRows, isFilterActive } from './filtering'
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type MouseEvent } from 'react'
import {
  Button,
  ConfirmDialog,
  FloatingMenu,
  MenuItem,
  type FloatingMenuPosition
} from '@renderer/shared/components'
import {
  Save,
  Undo2,
  Redo2,
  Search,
  TableProperties,
  Columns,
  PanelTop,
  FilterX
} from 'lucide-react'
import type { PreviewFormatProps } from '../editor/components/preview/types'
import { FileHeaderActions } from '../editor/components/file-header/FileHeaderSlot'
import { columnLabel, CSV_LIMITS } from './model'
import { useTabStore } from '../editor/stores/tabStore'
import { configureSheetTabs, openSheet, useSheet, reloadCsv } from './session'
import {
  containsCell,
  normalizeRange,
  resolveSelectionCells,
  resolveSelectionRows,
  singleSelection,
  type CellPosition,
  type SelectionRange
} from './selection'
import { insertRow, deleteRow, insertColumn, deleteColumn } from './commands'
import { adjustFormulaReferences } from './formula-references'
import { pasteClipboard, patchCells, reorderDocument, replaceMatches } from './operations'
import { decodeCsv, encodeCsv } from '@shared/csvCodec'
import { findMatches, type SearchOptions } from './search'
import { sortTargetRows, buildRowPermutation } from './sorting'
import './spreadsheet.css'

configureSheetTabs({
  pin: (path) => useTabStore.getState().pinTab(path),
  update: (path, raw) => useTabStore.getState().updateBodyContent(path, raw),
  saved: (path, raw) => {
    useTabStore.getState().setDiskFileContent(path, raw)
    useTabStore.getState().invalidatePreview(path)
  }
})

const clampScale = (value: number): number => Math.min(8, Math.max(0.1, value))
const ROW_HEIGHT = 28
const MIME = 'application/x-maek-csv'
interface CopyPayload {
  token: string
  raw: string[][]
  values: string[][]
  cells: CellPosition[]
  origin: CellPosition
  cut: boolean
  version: number
}

export function SpreadsheetEditor({ tab, source }: PreviewFormatProps) {
  const [, setGeneration] = useState(0)
  const [confirm, setConfirm] = useState<'reload' | 'discard' | null>(null)
  const [reloading, setReloading] = useState(false)
  const session = useSheet(openSheet(tab.id, source.bytes))
  if (source.size > CSV_LIMITS.bytes)
    session.readonlyReason = 'CSV exceeds the 5 MiB editing limit. Partial read-only preview.'
  const sheet = session.document
  const active = session.selection.activeCell
  const scroll = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useTabPreviewScale(tab.id)
  useAnchoredPreviewZoom({ scrollContainerRef: scroll, scale, setScale, clampScale })
  const grid = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const clipboard = useRef<CopyPayload | null>(null)
  const [viewport, setViewport] = useState({ top: session.scrollTop, height: 600 })
  const filters = session.view.filters
  const setFilters = (filters: typeof session.view.filters): void => session.updateView({ filters })
  const [filterColumn, setFilterColumn] = useState<number | null>(null)
  const [valueQuery, setValueQuery] = useState('')
  const [showFind, setShowFind] = useState(false)
  const [query, setQuery] = useState('')
  const [replacement, setReplacement] = useState('')
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [formulaText, setFormulaText] = useState(false)
  const [wholeSheet, setWholeSheet] = useState(false)
  const [matchIndex, setMatchIndex] = useState(-1)
  const [openMenu, setOpenMenu] = useState<'edit' | 'freeze' | null>(null)
  const editMenuRef = useRef<HTMLButtonElement>(null)
  const freezeMenuRef = useRef<HTMLButtonElement>(null)
  const view = session.view
  const width = (column: number): number =>
    Math.max(60, Math.min(600, Number(view.widths[column]) || 140))
  const columnCount = Math.min(CSV_LIMITS.columns, Math.max(sheet.columnCount + 3, 12))
  const widths = Array.from({ length: columnCount }, (_, index) => width(index))
  const lefts = widths.map(
    (_, index) => 44 + widths.slice(0, index).reduce((sum, value) => sum + value, 0)
  )
  const value = (row: number, column: number): string => session.engine.value(row, column)
  const visible = useMemo(
    () =>
      filterRows(sheet.rows.length, filters, view.header, (row, column) =>
        session.engine.value(row, column)
      ),
    [sheet, filters, view.header, session]
  )
  const filtered = Object.values(filters).some(isFilterActive)
  const distinctValues =
    filterColumn === null
      ? []
      : [
          ...new Set(
            sheet.rows.flatMap((_, row) =>
              view.header && row === 0 ? [] : [value(row, filterColumn)]
            )
          )
        ].sort((a, b) => a.localeCompare(b))
  const valueWords = searchWords(valueQuery)
  const listedValues = distinctValues
    .filter((value) => matchesAllWords(value, valueWords))
    .slice(0, 200)
  const displayRows = filtered
    ? visible
    : [
        ...visible,
        ...Array.from(
          { length: Math.min(20, CSV_LIMITS.rows - sheet.rows.length) },
          (_, index) => sheet.rows.length + index
        )
      ]
  const frozen = Math.min(view.frozenRows, displayRows.length)
  const start = Math.max(frozen, Math.floor(viewport.top / (ROW_HEIGHT * scale)) - 8)
  const end = Math.min(
    displayRows.length,
    Math.max(start, Math.ceil((viewport.top + viewport.height) / (ROW_HEIGHT * scale)) + 8)
  )
  const indexes = [
    ...Array.from(
      { length: Math.min(frozen, Math.ceil(viewport.height / (ROW_HEIGHT * scale))) },
      (_, index) => index
    ),
    ...Array.from({ length: Math.max(0, end - start) }, (_, index) => start + index)
  ]
  const selected = resolveSelectionCells(session.selection, visible, sheet.columnCount)
  const stats = selected.reduce(
    (result, position) => {
      const raw = sheet.rows[position.rowIdx]?.cells[position.colIdx] ?? ''
      const displayed = value(position.rowIdx, position.colIdx)
      if (displayed !== '') result.count++
      if (
        /^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(displayed) &&
        (raw.startsWith('=') || !/^0\d/.test(raw))
      ) {
        result.sum += Number(displayed)
        result.numbers++
      }
      return result
    },
    { count: 0, sum: 0, numbers: 0 }
  )
  const search: SearchOptions = { query, caseSensitive, formulaText }
  const searchOptions = {
    document: sheet,
    search,
    visibleRows: wholeSheet ? null : visible,
    getDisplayValue: value
  }
  const matches = findMatches(searchOptions).filter(
    (position) =>
      formulaText || !(sheet.rows[position.rowIdx]?.cells[position.colIdx] ?? '').startsWith('=')
  )

  useEffect(() => {
    if (filtered && visible.length && !visible.includes(session.selection.activeCell.rowIdx)) {
      session.selection = singleSelection({
        rowIdx: visible[0],
        colIdx: session.selection.activeCell.colIdx
      })
      session.emit()
    }
  }, [filtered, visible, session])
  useEffect(() => {
    const element = scroll.current
    if (!element) return
    element.scrollTop = session.scrollTop
    element.scrollLeft = session.scrollLeft
    const observer = new ResizeObserver(() =>
      setViewport({ top: element.scrollTop, height: element.clientHeight })
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [session])
  useEffect(() => {
    const stop = (): void => {
      dragging.current = false
    }
    window.addEventListener('pointerup', stop)
    return () => window.removeEventListener('pointerup', stop)
  }, [])

  const run = (action: () => void): void => {
    if (!session.flush()) return
    try {
      action()
    } catch (error) {
      session.error = error instanceof Error ? error.message : 'Command failed'
      session.emit()
    }
  }
  const choose = (
    position: CellPosition,
    event: Pick<MouseEvent, 'shiftKey' | 'metaKey' | 'ctrlKey'>,
    kind: SelectionRange['kind'] = 'cell'
  ): void => {
    if (!session.flush()) return
    let range: SelectionRange = { anchor: position, focus: position, kind }
    if (kind === 'row')
      range = {
        anchor: { ...position, colIdx: 0 },
        focus: { ...position, colIdx: columnCount - 1 },
        kind
      }
    if (kind === 'column')
      range = {
        anchor: { ...position, rowIdx: 0 },
        focus: { ...position, rowIdx: displayRows.at(-1) ?? 0 },
        kind
      }
    if (event.shiftKey) {
      range = { anchor: session.selection.anchor, focus: position, kind }
      if (kind === 'row')
        range = {
          anchor: { ...range.anchor, colIdx: 0 },
          focus: { ...position, colIdx: columnCount - 1 },
          kind
        }
      if (kind === 'column')
        range = {
          anchor: { ...range.anchor, rowIdx: 0 },
          focus: { ...position, rowIdx: displayRows.at(-1) ?? 0 },
          kind
        }
    }
    session.selection = {
      activeCell: position,
      anchor: event.shiftKey ? session.selection.anchor : range.anchor,
      ranges: event.metaKey || event.ctrlKey ? [...session.selection.ranges, range] : [range]
    }
    session.emit()
  }
  const focus = (position: CellPosition): void => {
    session.selection = singleSelection(position)
    session.emit()
    const index = displayRows.indexOf(position.rowIdx)
    if (index >= 0 && scroll.current)
      scroll.current.scrollTop = Math.max(0, index * ROW_HEIGHT * scale - viewport.height / 2)
  }
  const clear = (): void =>
    run(() => {
      session.change(
        patchCells(
          session.document,
          resolveSelectionCells(session.selection, displayRows, columnCount).map((cell) => ({
            ...cell,
            value: ''
          }))
        ),
        'Clear cells'
      )
    })
  const copy = (event: ClipboardEvent, cut = false): void => {
    if (
      (event.target as HTMLElement).matches('input,textarea') ||
      session.selection.ranges.length !== 1 ||
      !session.flush()
    )
      return
    event.preventDefault()
    const range = normalizeRange(session.selection.ranges[0])
    const rowIndexes = displayRows.filter((row) => row >= range.top && row <= range.bottom)
    const cells: CellPosition[] = []
    const raw = rowIndexes.map((rowIdx) =>
      Array.from({ length: range.right - range.left + 1 }, (_, offset) => {
        const colIdx = range.left + offset
        cells.push({ rowIdx, colIdx })
        return sheet.rows[rowIdx]?.cells[colIdx] ?? ''
      })
    )
    const values = rowIndexes.map((row) =>
      Array.from({ length: range.right - range.left + 1 }, (_, offset) =>
        value(row, range.left + offset)
      )
    )
    const token = crypto.randomUUID()
    clipboard.current = {
      token,
      raw,
      values,
      cells,
      origin: { rowIdx: rowIndexes[0] ?? range.top, colIdx: range.left },
      cut,
      version: session.revision
    }
    event.clipboardData.setData(
      'text/plain',
      encodeCsv(raw, { delimiter: '\t', newline: '\n', bom: false })
    )
    event.clipboardData.setData(MIME, token)
  }
  const paste = (event: ClipboardEvent, valuesOnly = false): void => {
    if ((event.target as HTMLElement).matches('input,textarea') || session.readonlyReason) return
    event.preventDefault()
    run(() => {
      const internal = clipboard.current
      const verified = internal && event.clipboardData.getData(MIME) === internal.token
      const parsed = decodeCsv(event.clipboardData.getData('text/plain'), '\t')
      if (!verified && parsed.readonlyReason) throw new Error(parsed.readonlyReason)
      if (verified && internal.cut && internal.version !== session.revision)
        throw new Error('The cut source changed. Cut the cells again.')
      const next = pasteClipboard(session.document, {
        start: active,
        matrix: parsed.rows,
        internal: verified ? internal : undefined,
        valuesOnly,
        visibleRows: filtered ? displayRows : undefined
      })
      if (session.change(next, 'Paste') && verified && internal.cut) clipboard.current = null
    })
  }
  const structure = (axis: 'row' | 'column', remove: boolean): void =>
    run(() => {
      const index = axis === 'row' ? active.rowIdx : active.colIdx
      const operation =
        axis === 'row' ? (remove ? deleteRow : insertRow) : remove ? deleteColumn : insertColumn
      const next = operation(session.document, index)
      const updated = { ...view, widths: { ...view.widths } }
      if (axis === 'row' && index < updated.frozenRows)
        updated.frozenRows = Math.max(0, updated.frozenRows + (remove ? -1 : 1))
      if (axis === 'column') {
        if (index < updated.frozenColumns)
          updated.frozenColumns = Math.max(0, updated.frozenColumns + (remove ? -1 : 1))
        updated.widths = {}
        for (const [key, width] of Object.entries(view.widths)) {
          const column = Number(key)
          if (remove && column === index) continue
          updated.widths[column >= index ? column + (remove ? -1 : 1) : column] = width
        }
        const nextFilters: typeof filters = {}
        for (const [key, filter] of Object.entries(filters)) {
          const column = Number(key)
          if (remove && column === index) continue
          nextFilters[column >= index ? column + (remove ? -1 : 1) : column] = filter
        }
        updated.filters = nextFilters
      }
      session.change(next, `${remove ? 'Delete' : 'Insert'} ${axis}`, updated)
    })
  const fill = (direction: 'down' | 'right'): void =>
    run(() => {
      if (session.selection.ranges.length !== 1) throw new Error('Select one range to fill')
      const range = normalizeRange(session.selection.ranges[0])
      const rows = displayRows.filter((row) => row >= range.top && row <= range.bottom)
      const cells: Array<CellPosition & { value: string }> = []
      for (const rowIdx of rows)
        for (let colIdx = range.left; colIdx <= range.right; colIdx++) {
          const originRow = direction === 'down' ? rows[0] : rowIdx
          const originColumn = direction === 'right' ? range.left : colIdx
          const raw = session.document.rows[originRow]?.cells[originColumn] ?? ''
          cells.push({
            rowIdx,
            colIdx,
            value: adjustFormulaReferences(raw, rowIdx - originRow, colIdx - originColumn)
          })
        }
      session.change(patchCells(session.document, cells), `Fill ${direction}`)
    })
  const sort = (direction: 'ASC' | 'DESC'): void =>
    run(() => {
      const targetRows = visible.filter((row) => !view.header || row !== 0)
      const sortedTargetRows = sortTargetRows({
        targetRows,
        conditions: [{ column: active.colIdx, direction }],
        getSortValue: value
      })
      session.change(
        reorderDocument(
          session.document,
          buildRowPermutation({ document: session.document, targetRows, sortedTargetRows })
        ),
        'Sort rows'
      )
    })
  const cleanup = (command: 'trim' | 'blank' | 'duplicate'): void =>
    run(() => {
      const targets = resolveSelectionRows(session.selection, visible).filter(
        (row) => !view.header || row !== 0
      )
      const targetSet = new Set(targets)
      if (command === 'trim') {
        const cells = resolveSelectionCells(session.selection, targets, sheet.columnCount).flatMap(
          (cell) => {
            const raw = session.document.rows[cell.rowIdx]?.cells[cell.colIdx] ?? ''
            return raw.startsWith('=') ? [] : [{ ...cell, value: raw.trim() }]
          }
        )
        session.change(patchCells(session.document, cells), 'Trim spaces')
      } else {
        const keyColumns = [
          ...new Set(
            resolveSelectionCells(session.selection, targets, sheet.columnCount).map(
              (cell) => cell.colIdx
            )
          )
        ].sort((a, b) => a - b)
        const seen = new Set<string>()
        const order = session.document.rows.flatMap((row, index) => {
          if (!targetSet.has(index)) return [index]
          if (command === 'blank')
            return row.cells.every((cell) => cell.trim() === '') ? [] : [index]
          const key = JSON.stringify(
            keyColumns.length
              ? keyColumns.map((column) => row.cells[column] ?? '')
              : row.cells.slice(0, row.fieldCount)
          )
          if (seen.has(key)) return []
          seen.add(key)
          return [index]
        })
        session.change(reorderDocument(session.document, order), `Remove ${command} rows`, {
          ...view,
          frozenRows: Math.min(view.frozenRows, order.length)
        })
      }
    })
  const runEditCommand = (command: string): void => {
    if (command === 'insert-row') structure('row', false)
    if (command === 'delete-row') structure('row', true)
    if (command === 'insert-column') structure('column', false)
    if (command === 'delete-column') structure('column', true)
    if (command === 'fill-down') fill('down')
    if (command === 'fill-right') fill('right')
    if (command === 'values')
      run(() => {
        const internal = clipboard.current
        if (!internal) throw new Error('Copy cells first')
        if (internal.cut && internal.version !== session.revision)
          throw new Error('The cut source changed. Cut the cells again.')
        const next = pasteClipboard(session.document, {
          start: active,
          matrix: [],
          internal,
          valuesOnly: true,
          visibleRows: filtered ? displayRows : undefined
        })
        if (session.change(next, 'Paste values') && internal.cut) clipboard.current = null
      })
    if (command === 'sort-asc') sort('ASC')
    if (command === 'sort-desc') sort('DESC')
    if (command === 'trim' || command === 'blank' || command === 'duplicate') cleanup(command)
  }
  const applyFreeze = (value: string): void => {
    if (value === 'row') session.updateView({ frozenRows: 1 })
    if (value === 'column') session.updateView({ frozenColumns: 1 })
    if (value === 'active')
      session.updateView({
        frozenRows: Math.min(active.rowIdx, sheet.rows.length),
        frozenColumns: Math.min(active.colIdx, sheet.columnCount)
      })
    if (value === 'none') session.updateView({ frozenRows: 0, frozenColumns: 0 })
  }
  const menuAnchor = (ref: typeof editMenuRef): FloatingMenuPosition | null => {
    const rect = ref.current?.getBoundingClientRect()
    return rect ? { x: rect.left, y: rect.bottom } : null
  }
  const input = (position: CellPosition) => (
    <input
      aria-label={`Edit ${columnLabel(position.colIdx)}${position.rowIdx + 1}`}
      value={session.draft?.value ?? sheet.rows[position.rowIdx]?.cells[position.colIdx] ?? ''}
      autoFocus
      onChange={(event) => session.setDraft(position, event.target.value)}
      onCompositionStart={() => {
        session.composing = true
      }}
      onCompositionEnd={(event) => {
        session.composing = false
        session.setDraft(position, event.currentTarget.value)
      }}
      onBlur={() => {
        if (!session.composing) session.flush()
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Escape') {
          session.draft = null
          session.emit()
          grid.current?.focus()
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          event.preventDefault()
          if (session.flush()) {
            choose(
              {
                rowIdx: Math.min(
                  CSV_LIMITS.rows - 1,
                  position.rowIdx + (event.key === 'Enter' ? 1 : 0)
                ),
                colIdx: Math.min(
                  CSV_LIMITS.columns - 1,
                  position.colIdx + (event.key === 'Tab' ? 1 : 0)
                )
              },
              event
            )
            grid.current?.focus()
          }
        }
      }}
    />
  )

  return (
    <section
      className="csv-editor"
      aria-label={`Spreadsheet editor for ${tab.name}`}
      onCopy={(event) => copy(event)}
      onCut={(event) => copy(event, true)}
      onPaste={(event) => paste(event)}
      onKeyDownCapture={(event) => {
        const command = event.metaKey || event.ctrlKey
        if (command && event.key.toLowerCase() === 's') {
          event.preventDefault()
          event.stopPropagation()
          void session.save()
        }
        if (command && event.key.toLowerCase() === 'f') {
          event.preventDefault()
          event.stopPropagation()
          setShowFind(true)
        }
        if ((event.target as HTMLElement).matches('input,textarea')) return
        if (command && ['z', 'y'].includes(event.key.toLowerCase())) {
          event.preventDefault()
          event.stopPropagation()
          session.undo(event.shiftKey || event.key.toLowerCase() === 'y')
        }
      }}
    >
      {/* Main commands live in the shared file header (no second header row). */}
      <FileHeaderActions>
        <div className="csv-toolbar" role="toolbar" aria-label="Sheet">
          <button
            type="button"
            className="preview-frame-icon-button"
            aria-label="Zoom out"
            onClick={() => setScale((value) => clampScale(value - 0.1))}
          >
            −
          </button>
          <span className="text-xs tabular-nums">{Math.round(scale * 100)}%</span>
          <button
            type="button"
            className="preview-frame-icon-button"
            aria-label="Zoom in"
            onClick={() => setScale((value) => clampScale(value + 0.1))}
          >
            +
          </button>
          <button
            type="button"
            className="preview-frame-icon-button"
            onClick={() => void session.save()}
            disabled={!!session.readonlyReason}
            aria-label={session.dirty ? 'Save (unsaved changes)' : 'Save'}
          >
            <Save className="w-4 h-4" />
            {session.dirty && (
              <span
                aria-hidden
                className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-maek-red"
              />
            )}
          </button>
          <button
            type="button"
            className="preview-frame-icon-button"
            disabled={!session.history.canUndo}
            onClick={() => session.undo()}
            aria-label="Undo"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            className="preview-frame-icon-button"
            disabled={!session.history.canRedo}
            onClick={() => session.undo(true)}
            aria-label="Redo"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <button
            ref={editMenuRef}
            type="button"
            className="preview-frame-icon-button"
            disabled={!!session.readonlyReason}
            aria-label="Edit and data commands"
            aria-haspopup="menu"
            data-active={openMenu === 'edit' ? 'true' : undefined}
            onClick={() => setOpenMenu((current) => (current === 'edit' ? null : 'edit'))}
          >
            <TableProperties className="w-4 h-4" />
          </button>
          <button
            ref={freezeMenuRef}
            type="button"
            className="preview-frame-icon-button"
            aria-label="Freeze panes"
            aria-haspopup="menu"
            data-active={openMenu === 'freeze' ? 'true' : undefined}
            onClick={() => setOpenMenu((current) => (current === 'freeze' ? null : 'freeze'))}
          >
            <Columns className="w-4 h-4" />
          </button>
          <button
            type="button"
            className="preview-frame-icon-button"
            aria-label="Toggle header row"
            aria-pressed={view.header}
            data-active={view.header ? 'true' : undefined}
            onClick={() => session.updateView({ header: !view.header })}
          >
            <PanelTop className="w-4 h-4" />
          </button>
          <button
            type="button"
            className="preview-frame-icon-button"
            aria-label="Find"
            aria-pressed={showFind}
            data-active={showFind ? 'true' : undefined}
            onClick={() => setShowFind(!showFind)}
          >
            <Search className="w-4 h-4" />
          </button>
          <button
            type="button"
            className="preview-frame-icon-button"
            aria-label="Clear filters"
            onClick={() => setFilters({})}
          >
            <FilterX className="w-4 h-4" />
          </button>
        </div>
      </FileHeaderActions>
      <FloatingMenu
        isOpen={openMenu === 'edit'}
        position={openMenu === 'edit' ? menuAnchor(editMenuRef) : null}
        anchorRef={editMenuRef}
        onClose={() => setOpenMenu(null)}
      >
        {(
          [
            ['insert-row', 'Insert row'],
            ['delete-row', 'Delete row'],
            ['insert-column', 'Insert column'],
            ['delete-column', 'Delete column'],
            ['fill-down', 'Fill down'],
            ['fill-right', 'Fill right'],
            ['values', 'Paste values'],
            ['sort-asc', 'Sort ascending'],
            ['sort-desc', 'Sort descending'],
            ['trim', 'Trim selected spaces'],
            ['blank', 'Remove selected blank rows'],
            ['duplicate', 'Remove selected duplicate rows']
          ] as const
        ).map(([command, label]) => (
          <MenuItem
            key={command}
            label={label}
            onClick={() => {
              setOpenMenu(null)
              runEditCommand(command)
            }}
          />
        ))}
      </FloatingMenu>
      <FloatingMenu
        isOpen={openMenu === 'freeze'}
        position={openMenu === 'freeze' ? menuAnchor(freezeMenuRef) : null}
        anchorRef={freezeMenuRef}
        onClose={() => setOpenMenu(null)}
      >
        {(
          [
            ['row', 'Freeze first row'],
            ['column', 'Freeze first column'],
            ['active', 'Freeze before active cell'],
            ['none', 'Unfreeze']
          ] as const
        ).map(([value, label]) => (
          <MenuItem
            key={value}
            label={label}
            onClick={() => {
              setOpenMenu(null)
              applyFreeze(value)
            }}
          />
        ))}
      </FloatingMenu>
      <div className="csv-formula">
        <span>
          {columnLabel(active.colIdx)}
          {active.rowIdx + 1}
        </span>
        <input
          aria-label="Formula or cell value"
          disabled={!!session.readonlyReason || (filtered && !visible.includes(active.rowIdx))}
          value={
            session.draft?.rowIdx === active.rowIdx && session.draft.colIdx === active.colIdx
              ? session.draft.value
              : (sheet.rows[active.rowIdx]?.cells[active.colIdx] ?? '')
          }
          onChange={(event) => {
            session.input = 'formula'
            session.setDraft(active, event.target.value)
          }}
          onCompositionStart={() => {
            session.composing = true
          }}
          onCompositionEnd={(event) => {
            session.composing = false
            session.setDraft(active, event.currentTarget.value)
          }}
          onBlur={() => {
            if (!session.composing) session.flush()
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              session.flush()
              grid.current?.focus()
            }
          }}
        />
      </div>
      {showFind && (
        <div className="csv-toolbar">
          <input
            aria-label="Find text"
            placeholder="Find"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setMatchIndex(-1)
            }}
          />
          <input
            aria-label="Replacement text"
            placeholder="Replace with"
            value={replacement}
            onChange={(event) => setReplacement(event.target.value)}
          />
          <label>
            <input
              type="checkbox"
              checked={caseSensitive}
              onChange={(event) => setCaseSensitive(event.target.checked)}
            />
            Match case
          </label>
          <label>
            <input
              type="checkbox"
              checked={formulaText}
              onChange={(event) => setFormulaText(event.target.checked)}
            />
            Raw formulas
          </label>
          <label>
            <input
              type="checkbox"
              checked={wholeSheet}
              onChange={(event) => setWholeSheet(event.target.checked)}
            />
            Whole sheet
          </label>
          <span>{matches.length} matches</span>
          {[-1, 1].map((step) => (
            <Button
              key={step}
              size="sm"
              variant="ghost"
              disabled={!matches.length}
              onClick={() => {
                const index =
                  matchIndex < 0
                    ? step > 0
                      ? 0
                      : matches.length - 1
                    : (matchIndex + step + matches.length) % matches.length
                setMatchIndex(index)
                focus(matches[index])
              }}
            >
              {step < 0 ? 'Previous' : 'Next'}
            </Button>
          ))}
          <Button
            size="sm"
            disabled={!!session.readonlyReason || !matches.length}
            onClick={() =>
              run(() => {
                session.change(
                  replaceMatches({ ...searchOptions, document: session.document, replacement }),
                  'Replace all'
                )
              })
            }
          >
            Replace all
          </Button>
        </div>
      )}
      {filterColumn !== null && (
        <div className="csv-toolbar">
          <span>Filter {columnLabel(filterColumn)}</span>
          <select
            aria-label="Filter type"
            value={filters[filterColumn]?.mode ?? 'contains'}
            onChange={(event) =>
              setFilters({
                ...filters,
                [filterColumn]: {
                  text: filters[filterColumn]?.text ?? '',
                  mode: event.target.value as 'contains' | 'value'
                }
              })
            }
          >
            <option value="contains">Contains</option>
            <option value="value">Equals value</option>
          </select>
          <input
            aria-label="Filter value"
            value={filters[filterColumn]?.text ?? ''}
            onChange={(event) =>
              setFilters({
                ...filters,
                [filterColumn]: {
                  mode: filters[filterColumn]?.mode ?? 'contains',
                  text: event.target.value
                }
              })
            }
          />
          {(filters[filterColumn]?.mode ?? 'contains') === 'value' && (
            <div className="csv-value-filter">
              <input
                aria-label="Search filter values"
                placeholder="Search values"
                value={valueQuery}
                onChange={(event) => setValueQuery(event.target.value)}
              />
              <button
                onClick={() =>
                  setFilters({ ...filters, [filterColumn]: { mode: 'value', text: '' } })
                }
              >
                Select all values
              </button>
              <button
                onClick={() =>
                  setFilters({
                    ...filters,
                    [filterColumn]: { mode: 'value', text: '', values: [] }
                  })
                }
              >
                Select no values
              </button>
              <div className="max-h-40 overflow-auto">
                {listedValues.map((item) => {
                  const selected =
                    filters[filterColumn]?.values ??
                    (filters[filterColumn]?.text ? [filters[filterColumn].text] : distinctValues)
                  return (
                    <label key={item}>
                      <input
                        type="checkbox"
                        aria-label={`Filter value: ${item || '(Empty)'}`}
                        checked={selected.includes(item)}
                        onChange={(event) =>
                          setFilters({
                            ...filters,
                            [filterColumn]: {
                              mode: 'value',
                              text: '',
                              values: event.target.checked
                                ? [...selected, item]
                                : selected.filter((value) => value !== item)
                            }
                          })
                        }
                      />
                      {item || '(Empty)'}
                    </label>
                  )
                })}
              </div>
              {distinctValues.length > 200 && (
                <span>Showing up to 200 values. Search to narrow the list.</span>
              )}
            </div>
          )}
          <button onClick={() => setFilterColumn(null)}>Done</button>
        </div>
      )}
      {(session.readonlyReason || session.error) && (
        <div className="csv-banner" role="alert">
          {session.readonlyReason ?? session.error}{' '}
          {session.error && !session.conflict && (
            <button onClick={() => void session.save()}>Retry save</button>
          )}
          {session.conflict && (
            <button onClick={() => setConfirm('reload')}>Reload from disk</button>
          )}
          {session.error && <button onClick={() => setConfirm('discard')}>Discard draft</button>}
        </div>
      )}
      <div
        ref={grid}
        className="csv-grid-shell"
        tabIndex={0}
        onKeyDown={(event) => {
          if (
            (event.target as HTMLElement).matches('input,textarea') ||
            event.nativeEvent.isComposing
          )
            return
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a') {
            event.preventDefault()
            session.selection = {
              activeCell: active,
              anchor: { rowIdx: 0, colIdx: 0 },
              ranges: [
                {
                  anchor: { rowIdx: 0, colIdx: 0 },
                  focus: { rowIdx: sheet.rows.length - 1, colIdx: sheet.columnCount - 1 },
                  kind: 'cell'
                }
              ]
            }
            session.emit()
            return
          }
          if (event.key === 'Delete' || event.key === 'Backspace') {
            event.preventDefault()
            clear()
          }
          const offset = (
            {
              ArrowDown: [1, 0],
              ArrowUp: [-1, 0],
              ArrowLeft: [0, -1],
              ArrowRight: [0, 1],
              Tab: [0, event.shiftKey ? -1 : 1]
            } as Record<string, number[]>
          )[event.key]
          if (offset) {
            event.preventDefault()
            const visual = displayRows.indexOf(active.rowIdx)
            const next = {
              rowIdx:
                displayRows[Math.max(0, Math.min(displayRows.length - 1, visual + offset[0]))],
              colIdx: Math.max(0, Math.min(columnCount - 1, active.colIdx + offset[1]))
            }
            choose(next, event)
            if (scroll.current && offset[0])
              scroll.current.scrollTop = Math.max(
                0,
                displayRows.indexOf(next.rowIdx) * ROW_HEIGHT * scale - viewport.height / 2
              )
          }
          if ((event.key === 'Enter' || event.key === 'F2') && !session.readonlyReason) {
            session.input = 'cell'
            session.setDraft(active, sheet.rows[active.rowIdx]?.cells[active.colIdx] ?? '')
          } else if (
            event.key.length === 1 &&
            !event.metaKey &&
            !event.ctrlKey &&
            !session.readonlyReason
          ) {
            session.input = 'cell'
            session.setDraft(active, event.key)
          }
        }}
      >
        <div
          ref={scroll}
          className="csv-scroll"
          onScroll={(event) => {
            session.scrollTop = event.currentTarget.scrollTop
            session.scrollLeft = event.currentTarget.scrollLeft
            setViewport({ top: session.scrollTop, height: event.currentTarget.clientHeight })
          }}
        >
          <div
            role="grid"
            aria-rowcount={displayRows.length}
            aria-colcount={columnCount}
            style={{
              zoom: scale,
              height: (displayRows.length + 1) * ROW_HEIGHT,
              width: 44 + widths.reduce((sum, width) => sum + width, 0),
              position: 'relative'
            }}
          >
            <div className="csv-row csv-header" style={{ top: 0, height: ROW_HEIGHT }}>
              <button
                className="csv-row-number"
                onClick={() => {
                  session.selection = {
                    activeCell: active,
                    anchor: { rowIdx: 0, colIdx: 0 },
                    ranges: [
                      {
                        anchor: { rowIdx: 0, colIdx: 0 },
                        focus: { rowIdx: sheet.rows.length - 1, colIdx: sheet.columnCount - 1 },
                        kind: 'cell'
                      }
                    ]
                  }
                  session.emit()
                }}
              >
                All
              </button>
              {widths.map((columnWidth, column) => (
                <div
                  key={column}
                  className="csv-column-header"
                  style={{
                    width: columnWidth,
                    flexShrink: 0,
                    position: column < view.frozenColumns ? 'sticky' : 'relative',
                    left: column < view.frozenColumns ? lefts[column] : undefined,
                    zIndex: column < view.frozenColumns ? 5 : 1
                  }}
                >
                  <button
                    onClick={(event) =>
                      choose({ rowIdx: active.rowIdx, colIdx: column }, event, 'column')
                    }
                  >
                    {columnLabel(column)}
                  </button>
                  <button
                    aria-label={`Filter ${columnLabel(column)}`}
                    onClick={() => setFilterColumn(column)}
                  >
                    ▾
                  </button>
                  <span
                    className="csv-resize"
                    onPointerDown={(event) => {
                      event.preventDefault()
                      const x = event.clientX
                      const move = (next: PointerEvent): void =>
                        session.updateView({
                          widths: {
                            ...session.view.widths,
                            [column]: Math.max(
                              60,
                              Math.min(600, columnWidth + (next.clientX - x) / scale)
                            )
                          }
                        })
                      const stop = (): void => {
                        window.removeEventListener('pointermove', move)
                        window.removeEventListener('pointerup', stop)
                      }
                      window.addEventListener('pointermove', move)
                      window.addEventListener('pointerup', stop)
                    }}
                  />
                </div>
              ))}
            </div>
            {indexes.map((index) => {
              const row = displayRows[index]
              const isFrozen = index < frozen
              return (
                <div
                  role="row"
                  aria-rowindex={row + 1}
                  key={row}
                  className="csv-row"
                  style={{
                    position: isFrozen ? 'sticky' : 'absolute',
                    top: isFrozen ? (index + 1) * ROW_HEIGHT : (index + 1) * ROW_HEIGHT,
                    height: ROW_HEIGHT,
                    zIndex: isFrozen ? 8 : 1
                  }}
                >
                  <button
                    className="csv-row-number"
                    onClick={(event) =>
                      choose({ rowIdx: row, colIdx: active.colIdx }, event, 'row')
                    }
                  >
                    {row + 1}
                  </button>
                  {widths.map((columnWidth, column) => {
                    const chosen = session.selection.ranges.some((range) =>
                      containsCell(range, row, column)
                    )
                    const editing =
                      session.draft?.rowIdx === row &&
                      session.draft.colIdx === column &&
                      session.input === 'cell'
                    return (
                      <div
                        role="gridcell"
                        aria-colindex={column + 1}
                        aria-selected={chosen}
                        key={column}
                        className={`csv-cell ${chosen ? 'csv-selected' : ''} ${view.header && row === 0 ? 'csv-heading-cell' : ''}`}
                        style={{
                          width: columnWidth,
                          position: column < view.frozenColumns ? 'sticky' : 'relative',
                          left: column < view.frozenColumns ? lefts[column] : undefined,
                          zIndex: column < view.frozenColumns ? 4 : 1
                        }}
                        onPointerDown={(event) => {
                          if ((event.target as HTMLElement).matches('input')) return
                          event.preventDefault()
                          grid.current?.focus()
                          choose({ rowIdx: row, colIdx: column }, event)
                          dragging.current = true
                        }}
                        onPointerEnter={(event) => {
                          if (dragging.current)
                            choose(
                              { rowIdx: row, colIdx: column },
                              { ...event, shiftKey: true, ctrlKey: false, metaKey: false }
                            )
                        }}
                        onDoubleClick={() => {
                          if (!session.readonlyReason) {
                            session.input = 'cell'
                            session.setDraft(
                              { rowIdx: row, colIdx: column },
                              sheet.rows[row]?.cells[column] ?? ''
                            )
                          }
                        }}
                      >
                        {editing ? input({ rowIdx: row, colIdx: column }) : value(row, column)}
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>
      </div>
      <div className="csv-status">
        <span>
          {visible.length} / {sheet.rows.length} rows
        </span>
        <span>
          Count {stats.count} · Sum {stats.sum} · Avg{' '}
          {stats.numbers ? stats.sum / stats.numbers : 0}
        </span>
        <button
          onClick={() => {
            session.engine.reset(session.document)
            session.emit()
          }}
        >
          Recalculate
        </button>
        <span>{session.dirty ? 'Unsaved changes' : 'Saved'}</span>
      </div>
      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'reload' ? 'Reload CSV from disk?' : 'Discard CSV draft?'}
        description="Your unsaved CSV changes will be discarded."
        confirmLabel={confirm === 'reload' ? 'Reload' : 'Discard'}
        busy={reloading}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm === 'discard') {
            session.discard()
            setConfirm(null)
            return
          }
          setReloading(true)
          void reloadCsv(tab.id)
            .then((ok) => {
              if (ok) {
                setGeneration((value) => value + 1)
                setConfirm(null)
              } else {
                session.error = 'Could not reload CSV. Your draft is preserved.'
                session.emit()
              }
            })
            .finally(() => setReloading(false))
        }}
      />
    </section>
  )
}
