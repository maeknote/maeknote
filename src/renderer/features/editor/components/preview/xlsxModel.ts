import * as XLSX from 'xlsx'

/** Shared with the view and the regression test. */
export const XLSX_MAX_ROWS = 1000
export const XLSX_MAX_COLS = 60

export interface SheetGrid {
  name: string
  /**
   * Cell text addressed by absolute A1 coordinates: `cells[rowIdx][colIdx]`
   * where `rowIdx` 0 is spreadsheet row 1 and `colIdx` 0 is column A. Leading
   * blank rows/columns are preserved as empty strings so screen coordinates and
   * copy ranges line up with the original file.
   */
  cells: string[][]
  /** Rows kept after clamping (<= XLSX_MAX_ROWS). */
  rowCount: number
  /** Columns kept after clamping (<= XLSX_MAX_COLS). */
  colCount: number
  /** True when the original used range exceeded the clamp limits. */
  truncated: boolean
}

/**
 * Parse every worksheet into an absolute-coordinate text grid.
 *
 * Uses the sheet's declared `!ref` range (not `sheet_to_json`, which drops
 * blank rows) so empty rows and leading empty columns keep their position. The
 * grid always starts at A1; cells outside the used range are empty strings.
 */
export function parseXlsxGrids(bytes: ArrayBuffer | Uint8Array): SheetGrid[] {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const workbook = XLSX.read(data, { type: 'array' })
  return workbook.SheetNames.map((name) => parseSheetGrid(name, workbook.Sheets[name]))
}

function parseSheetGrid(name: string, sheet: XLSX.WorkSheet | undefined): SheetGrid {
  const ref = sheet?.['!ref']
  if (!sheet || !ref) {
    return { name, cells: [], rowCount: 0, colCount: 0, truncated: false }
  }

  const range = XLSX.utils.decode_range(ref)
  // Absolute extent including any leading blank rows/columns (range may not
  // start at A1). +1 because decode_range end is inclusive.
  const usedRows = range.e.r + 1
  const usedCols = range.e.c + 1
  const rowCount = Math.min(usedRows, XLSX_MAX_ROWS)
  const colCount = Math.min(usedCols, XLSX_MAX_COLS)
  const truncated = usedRows > XLSX_MAX_ROWS || usedCols > XLSX_MAX_COLS

  const cells: string[][] = []
  for (let rowIdx = 0; rowIdx < rowCount; rowIdx += 1) {
    const row: string[] = new Array(colCount).fill('')
    for (let colIdx = 0; colIdx < colCount; colIdx += 1) {
      row[colIdx] = formatCell(cellAt(sheet, rowIdx, colIdx))
    }
    cells.push(row)
  }
  return { name, cells, rowCount, colCount, truncated }
}

function cellAt(
  sheet: XLSX.WorkSheet,
  rowIdx: number,
  colIdx: number
): XLSX.CellObject | undefined {
  return sheet[XLSX.utils.encode_cell({ r: rowIdx, c: colIdx })] as XLSX.CellObject | undefined
}

function formatCell(cell: XLSX.CellObject | undefined): string {
  if (!cell) return ''
  // `w` is the formatted text XLSX computes for display; fall back to raw value.
  if (typeof cell.w === 'string') return cell.w
  if (cell.v === null || cell.v === undefined) return ''
  if (cell.v instanceof Date) return cell.v.toISOString()
  return String(cell.v)
}

export interface GridRange {
  top: number
  bottom: number
  left: number
  right: number
}

/**
 * Serialize a rectangular range to TSV (tab-separated, newline rows) for the
 * clipboard. Tabs and newlines inside a cell are collapsed to spaces so the
 * row/column structure survives pasting into Excel, Google Sheets, or a text
 * editor.
 */
export function gridRangeToTsv(cells: string[][], range: GridRange): string {
  const lines: string[] = []
  for (let rowIdx = range.top; rowIdx <= range.bottom; rowIdx += 1) {
    const row = cells[rowIdx] ?? []
    const out: string[] = []
    for (let colIdx = range.left; colIdx <= range.right; colIdx += 1) {
      out.push(sanitizeCell(row[colIdx] ?? ''))
    }
    lines.push(out.join('\t'))
  }
  return lines.join('\n')
}

function sanitizeCell(value: string): string {
  return value.replace(/[\t\r\n]+/g, ' ')
}
