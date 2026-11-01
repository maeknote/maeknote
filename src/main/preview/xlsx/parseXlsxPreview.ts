import * as XLSX from 'xlsx'
import { XLSX_PREVIEW_LIMITS as LIMITS, type XlsxSheetGrid } from '../../../shared/xlsxPreview'
import { validateXlsxArchive } from './zipBudget'

export function parseXlsxPreview(
  bytes: Uint8Array,
  selectedSheet?: string
): {
  sheetNames: string[]
  grid: XlsxSheetGrid | null
  estimatedBytes: number
} {
  validateXlsxArchive(bytes)
  const metadata = XLSX.read(bytes, { type: 'array', bookSheets: true })
  const sheetNames = metadata.SheetNames
  if (sheetNames.length > LIMITS.sheets || sheetNames.some((name) => name.length > 256))
    throw new Error('Spreadsheet exceeds the sheet limit.')
  const name = selectedSheet ?? sheetNames[0]
  if (!name) return { sheetNames, grid: null, estimatedBytes: 0 }
  if (!sheetNames.includes(name)) throw new Error('The requested sheet no longer exists.')
  const workbook = XLSX.read(bytes, {
    type: 'array',
    sheets: [name],
    sheetRows: LIMITS.rows,
    cellHTML: false,
    cellStyles: false,
    bookVBA: false
  })
  const sheet = workbook.Sheets[name]
  if (!sheet) throw new Error('The requested sheet could not be loaded.')
  const originalRef = sheet['!fullref'] ?? sheet['!ref']
  const range = originalRef ? XLSX.utils.decode_range(originalRef) : null
  const originalRows = range ? range.e.r + 1 : 0
  const originalCols = range ? range.e.c + 1 : 0
  if (
    !Number.isSafeInteger(originalRows) ||
    !Number.isSafeInteger(originalCols) ||
    originalRows < 0 ||
    originalCols < 0
  )
    throw new Error('Invalid spreadsheet dimensions.')
  const rowCount = Math.min(originalRows, LIMITS.rows)
  const colCount = Math.min(originalCols, LIMITS.columns)
  let textBytes = sheetNames.reduce((sum, value) => sum + value.length * 2, 0)
  const cells: string[][] = []
  for (let row = 0; row < rowCount; row++) {
    const values: string[] = []
    for (let column = 0; column < colCount; column++) {
      const cell = sheet[XLSX.utils.encode_cell({ r: row, c: column })] as
        | XLSX.CellObject
        | undefined
      const value = typeof cell?.w === 'string' ? cell.w : cell?.v == null ? '' : String(cell.v)
      textBytes += value.length * 2
      if (textBytes > LIMITS.textBytes)
        throw new Error('Spreadsheet exceeds the preview text limit.')
      values.push(value)
    }
    cells.push(values)
  }
  return {
    sheetNames,
    grid: {
      name,
      cells,
      rowCount,
      colCount,
      originalRows,
      originalCols,
      truncated: originalRows > rowCount || originalCols > colCount
    },
    estimatedBytes: textBytes + rowCount * (32 + colCount * 16) + sheetNames.length * 32 + 256
  }
}
