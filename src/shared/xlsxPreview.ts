import type { FileDiskStat } from './types'

export const XLSX_PREVIEW_LIMITS = {
  sourceBytes: 40 * 1024 * 1024,
  expandedBytes: 64 * 1024 * 1024,
  entryBytes: 24 * 1024 * 1024,
  entries: 4096,
  sheets: 256,
  archiveCells: 1_000_000,
  rows: 1000,
  columns: 60,
  textBytes: 4 * 1024 * 1024,
  queuedJobs: 4,
  timeoutMs: 15_000
} as const

export interface XlsxSheetGrid {
  name: string
  /** Absolute A1 coordinates; only this rectangle is loaded and copyable. */
  cells: string[][]
  rowCount: number
  colCount: number
  originalRows: number
  originalCols: number
  truncated: boolean
}

export interface XlsxPreviewRequest {
  requestId: string
  tabSessionId: string
  filePath: string
  /** Pin sheet switches to the same file revision; omitted for the first read. */
  sourceVersion?: string
  sheet?: string
}

export type XlsxPreviewResult =
  | {
      success: true
      diskStat: FileDiskStat
      sourceVersion: string
      sheetNames: string[]
      grid: XlsxSheetGrid | null
      estimatedBytes: number
    }
  | {
      success: false
      code: 'invalid' | 'limit' | 'changed' | 'cancelled' | 'busy' | 'timeout' | 'failed'
      error: string
    }

export interface XlsxWorkerResponse {
  requestId: string
  result: XlsxPreviewResult
}
