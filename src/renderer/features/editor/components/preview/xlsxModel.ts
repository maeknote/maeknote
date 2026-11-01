import type { XlsxSheetGrid } from '@shared/xlsxPreview'
export type SheetGrid = XlsxSheetGrid
export { XLSX_PREVIEW_LIMITS } from '@shared/xlsxPreview'

export const XLSX_ROW_HEIGHT = 32
export const XLSX_COLUMN_WIDTH = 120
export const XLSX_HEADER_HEIGHT = 28
export const XLSX_HEADER_WIDTH = 44

export interface GridRange {
  top: number
  bottom: number
  left: number
  right: number
}

export function gridRangeToTsv(cells: string[][], range: GridRange): string {
  if (
    range.top < 0 ||
    range.left < 0 ||
    range.bottom >= cells.length ||
    range.right >= (cells[0]?.length ?? 0) ||
    range.top > range.bottom ||
    range.left > range.right
  )
    throw new Error('Selection extends beyond loaded spreadsheet cells.')
  return cells
    .slice(range.top, range.bottom + 1)
    .map((row) =>
      row
        .slice(range.left, range.right + 1)
        .map((value) => value.replace(/[\t\r\n]+/g, ' '))
        .join('\t')
    )
    .join('\n')
}

export function xlsxVisibleRange(
  grid: Pick<SheetGrid, 'rowCount' | 'colCount'>,
  viewport: { top: number; left: number; width: number; height: number },
  scale: number
): GridRange {
  return {
    top: Math.max(0, Math.floor((viewport.top / scale - XLSX_HEADER_HEIGHT) / XLSX_ROW_HEIGHT) - 3),
    bottom: Math.min(
      grid.rowCount - 1,
      Math.ceil((viewport.top + viewport.height) / scale / XLSX_ROW_HEIGHT) + 3
    ),
    left: Math.max(
      0,
      Math.floor((viewport.left / scale - XLSX_HEADER_WIDTH) / XLSX_COLUMN_WIDTH) - 2
    ),
    right: Math.min(
      grid.colCount - 1,
      Math.ceil((viewport.left + viewport.width) / scale / XLSX_COLUMN_WIDTH) + 2
    )
  }
}

export function xlsxCellAtPoint(
  grid: Pick<SheetGrid, 'rowCount' | 'colCount'>,
  x: number,
  y: number,
  scrollLeft: number,
  scrollTop: number,
  scale: number
): { rowIdx: number; colIdx: number } {
  return {
    rowIdx: Math.max(
      0,
      Math.min(
        grid.rowCount - 1,
        Math.floor(((y + scrollTop) / scale - XLSX_HEADER_HEIGHT) / XLSX_ROW_HEIGHT)
      )
    ),
    colIdx: Math.max(
      0,
      Math.min(
        grid.colCount - 1,
        Math.floor(((x + scrollLeft) / scale - XLSX_HEADER_WIDTH) / XLSX_COLUMN_WIDTH)
      )
    )
  }
}
