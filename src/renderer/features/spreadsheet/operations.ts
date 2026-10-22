import {
  cloneDocument,
  createRow,
  validateDocument,
  utf8ByteLength,
  CSV_LIMITS,
  type SpreadsheetDocument
} from './model'
import { serializeCsv } from './csv-codec'
import {
  adjustFormulaReferences,
  moveFormulaReferences,
  remapFormulaRows
} from './formula-references'
import { findMatches, replaceLiteral, type SearchOptions } from './search'
import type { CellPosition } from './selection'

export function validateChange(document: SpreadsheetDocument): string | null {
  return validateDocument(document, { bytes: utf8ByteLength(serializeCsv(document)) })
}
export function patchCells(
  document: SpreadsheetDocument,
  cells: Array<CellPosition & { value: string }>
): SpreadsheetDocument {
  const next = cloneDocument(document)
  for (const { rowIdx, colIdx, value } of cells) {
    if (
      !Number.isInteger(rowIdx) ||
      !Number.isInteger(colIdx) ||
      rowIdx < 0 ||
      colIdx < 0 ||
      rowIdx >= CSV_LIMITS.rows ||
      colIdx >= CSV_LIMITS.columns
    )
      throw new Error('Cell position exceeds editing limits')
    if (!value && (next.rows[rowIdx]?.cells[colIdx] ?? '') === '') continue
    while (next.rows.length <= rowIdx) next.rows.push(createRow(['']))
    const row = next.rows[rowIdx]
    while (row.cells.length <= colIdx) row.cells.push('')
    row.cells[colIdx] = value
    row.fieldCount = Math.max(row.fieldCount, colIdx + 1)
    next.columnCount = Math.max(next.columnCount, colIdx + 1)
  }
  return next
}
export function reorderDocument(
  document: SpreadsheetDocument,
  order: number[]
): SpreadsheetDocument {
  const budget = { remaining: 2_000_000 }
  const oldToNew = new Map(order.map((oldIndex, newIndex) => [oldIndex, newIndex]))
  const next = cloneDocument(document)
  next.rows = order.map((index) => ({
    ...document.rows[index],
    cells: document.rows[index].cells.map((cell) =>
      remapFormulaRows(cell, oldToNew, document.rows.length, budget)
    )
  }))
  if (!next.rows.length) next.rows.push(createRow(['']))
  return next
}
export function replaceMatches(options: {
  document: SpreadsheetDocument
  search: SearchOptions
  visibleRows: number[] | null
  getDisplayValue: (row: number, column: number) => string
  replacement: string
}): SpreadsheetDocument {
  const matches = findMatches(options)
  const cells = matches.flatMap(({ rowIdx, colIdx }) => {
    const raw = options.document.rows[rowIdx]?.cells[colIdx] ?? ''
    // A computed result is not editable text. Display search can navigate to it,
    // but replacing it requires explicitly selecting raw formula search.
    if (raw.startsWith('=') && !options.search.formulaText) return []
    return [
      {
        rowIdx,
        colIdx,
        value: replaceLiteral(
          raw,
          options.search.query,
          options.replacement,
          options.search.caseSensitive
        )
      }
    ]
  })
  return patchCells(options.document, cells)
}

export interface SheetClipboard {
  raw: string[][]
  values: string[][]
  cells: CellPosition[]
  cut: boolean
}
/** Build the complete next document before committing source removal or destination writes. */
export function pasteClipboard(
  document: SpreadsheetDocument,
  options: {
    start: CellPosition
    matrix: string[][]
    internal?: SheetClipboard
    valuesOnly?: boolean
    visibleRows?: number[]
  }
): SpreadsheetDocument {
  const internal = options.internal
  const matrix = internal ? (options.valuesOnly ? internal.values : internal.raw) : options.matrix
  const rows = options.visibleRows?.filter((row) => row >= options.start.rowIdx)
  const destinations = new Map<string, { row: number; column: number }>()
  const cells = matrix.flatMap((row, offset) =>
    row.map((value, column) => {
      const rowIdx = rows ? rows[offset] : options.start.rowIdx + offset
      if (rowIdx === undefined)
        throw new Error('Paste exceeds visible rows. Clear filters to extend the sheet.')
      const colIdx = options.start.colIdx + column
      const source = internal?.cells[offset * (internal.raw[0]?.length ?? 1) + column]
      if (source && internal?.cut)
        destinations.set(`${source.rowIdx}:${source.colIdx}`, { row: rowIdx, column: colIdx })
      return {
        rowIdx,
        colIdx,
        value:
          source && !internal?.cut && !options.valuesOnly
            ? adjustFormulaReferences(value, rowIdx - source.rowIdx, colIdx - source.colIdx)
            : value
      }
    })
  )
  const removals = internal?.cut ? internal.cells.map((cell) => ({ ...cell, value: '' })) : []
  const next = patchCells(document, [...removals, ...cells])
  const budget = { remaining: 2_000_000 }
  if (internal?.cut)
    for (const row of next.rows)
      row.cells = row.cells.map((cell) => moveFormulaReferences(cell, destinations, budget))
  return next
}
