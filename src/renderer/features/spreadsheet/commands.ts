import { CSV_LIMITS, cloneDocument, createRow, type SpreadsheetDocument } from './model'
import { shiftFormulaReferences } from './formula-references'

function shiftDocumentFormulas(
  document: SpreadsheetDocument,
  axis: 'row' | 'column',
  boundary: number,
  delta: -1 | 1
) {
  for (const row of document.rows)
    row.cells = row.cells.map((value) => shiftFormulaReferences(value, axis, boundary, delta))
}

export function insertRow(document: SpreadsheetDocument, index: number): SpreadsheetDocument {
  if (document.rows.length >= CSV_LIMITS.rows) throw new Error('Row limit reached')
  const next = cloneDocument(document)
  const insertion = Math.max(0, Math.min(index, next.rows.length))
  shiftDocumentFormulas(next, 'row', insertion + 1, 1)
  next.rows.splice(insertion, 0, createRow(Array(next.columnCount).fill('')))
  return next
}

export function deleteRow(document: SpreadsheetDocument, index: number): SpreadsheetDocument {
  if (index < 0 || index >= document.rows.length) return document
  const next = cloneDocument(document)
  if (index >= 0 && index < next.rows.length) shiftDocumentFormulas(next, 'row', index + 1, -1)
  next.rows.splice(index, 1)
  if (!next.rows.length) next.rows.push(createRow(['']))
  return next
}

export function insertColumn(document: SpreadsheetDocument, index: number): SpreadsheetDocument {
  if (document.columnCount >= CSV_LIMITS.columns) throw new Error('Column limit reached')
  const next = cloneDocument(document)
  const insertion = Math.max(0, Math.min(index, document.columnCount))
  shiftDocumentFormulas(next, 'column', insertion + 1, 1)
  next.rows.forEach((row) => {
    if (insertion > row.fieldCount) return
    row.cells.splice(insertion, 0, '')
    row.fieldCount++
  })
  next.columnCount++
  return next
}

export function deleteColumn(document: SpreadsheetDocument, index: number): SpreadsheetDocument {
  if (index < 0 || index >= document.columnCount) return document
  const next = cloneDocument(document)
  if (index >= 0 && index < next.columnCount) shiftDocumentFormulas(next, 'column', index + 1, -1)
  next.rows.forEach((row) => {
    if (index < row.fieldCount) row.fieldCount = Math.max(1, row.fieldCount - 1)
    row.cells.splice(index, 1)
    if (!row.cells.length) row.cells.push('')
  })
  next.columnCount = Math.max(1, next.columnCount - 1)
  return next
}
