import { useMemo, useRef, useState } from 'react'
import * as XLSX from 'xlsx'
import type { PreviewFormatProps, SheetTableData } from './types'
import { toUint8Array } from './utils'
import { PreviewErrorView } from './PreviewErrorView'
import { DocumentViewer } from './DocumentViewer'
import { useAnchoredPreviewZoom } from './useAnchoredPreviewZoom'
import { useTabPreviewScale } from '../../hooks/useTabPreviewScale'
import { stringBytes, useReportRenderBytes } from './previewResources'

const MAX_ROWS = 1000
const MAX_COLS = 60
const MIN_SCALE = 0.6
const MAX_SCALE = 2.4

function clampScale(value: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, value))
}

function parseSheets(bytes: ArrayBuffer): SheetTableData[] {
  const workbook = XLSX.read(toUint8Array(bytes), { type: 'array', dense: true })
  return workbook.SheetNames.map((sheetName) => {
    const sheet = workbook.Sheets[sheetName]
    const rawRows = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      raw: false,
      defval: '',
      blankrows: false
    }) as unknown[][]

    const rows = rawRows
      .slice(0, MAX_ROWS)
      .map((row) => row.slice(0, MAX_COLS).map((value) => String(value ?? '')))

    return { name: sheetName, rows }
  })
}

export function XlsxPreviewPane({ tab, source }: PreviewFormatProps) {
  const sheets = useMemo(() => parseSheets(source.bytes), [source.bytes])
  const parsedBytes = useMemo(
    () =>
      sheets.reduce(
        (total, sheet) =>
          total +
          sheet.rows.reduce(
            (rowTotal, row) =>
              rowTotal + row.reduce((cellTotal, cell) => cellTotal + stringBytes(cell), 0),
            0
          ),
        0
      ),
    [sheets]
  )
  useReportRenderBytes(parsedBytes)
  const [activeSheetName, setActiveSheetName] = useState<string>(sheets[0]?.name ?? '')
  const [scale, setScale] = useTabPreviewScale(tab.id)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)

  useAnchoredPreviewZoom({
    scrollContainerRef,
    scale,
    setScale,
    clampScale
  })

  const activeSheet = sheets.find((sheet) => sheet.name === activeSheetName) ?? sheets[0]

  if (!activeSheet) {
    return <PreviewErrorView message="This spreadsheet does not contain any visible cells." />
  }

  return (
    <DocumentViewer
      scrollContainerRef={scrollContainerRef}
      tabId={tab.id}
      zoom={{
        scale,
        onZoomOut: () => setScale((value) => clampScale(value - 0.1)),
        onZoomIn: () => setScale((value) => clampScale(value + 0.1))
      }}
    >
      <div
        className="w-full rounded-xl border border-border-gray bg-surface"
        style={{ zoom: scale }}
      >
        <div className="px-6 pt-4 pb-3 border-b border-border-gray flex items-center gap-2 overflow-x-auto">
          {sheets.map((sheet) => (
            <button
              key={sheet.name}
              type="button"
              onClick={() => setActiveSheetName(sheet.name)}
              className={
                sheet.name === activeSheet.name
                  ? 'px-3 py-1.5 rounded-full text-xs bg-surface-overlay-strong text-neutral-ink shrink-0'
                  : 'px-3 py-1.5 rounded-full text-xs text-muted-text hover:text-neutral-ink hover:bg-surface-overlay shrink-0 transition-colors'
              }
            >
              {sheet.name}
            </button>
          ))}
        </div>

        <div className="overflow-auto px-6 py-5">
          <div className="min-w-max rounded-xl border border-border-gray overflow-hidden bg-surface shadow-sm">
            <table className="border-collapse text-sm">
              <tbody>
                {activeSheet.rows.map((row, rowIndex) => (
                  <tr
                    key={`${activeSheet.name}-${rowIndex}`}
                    className="border-b border-border-gray last:border-b-0"
                  >
                    {row.map((cell, cellIndex) => {
                      return (
                        <td
                          key={`${rowIndex}-${cellIndex}`}
                          className={
                            rowIndex === 0
                              ? 'min-w-[120px] px-3 py-2 text-neutral-ink font-medium border-r border-border-gray last:border-r-0 align-top bg-surface-overlay-strong'
                              : 'min-w-[120px] px-3 py-2 text-neutral-ink border-r border-border-gray last:border-r-0 align-top bg-surface'
                          }
                        >
                          {cell || '\u00a0'}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {(activeSheet.rows.length >= MAX_ROWS ||
            activeSheet.rows.some((row) => row.length >= MAX_COLS)) && (
            <p className="mt-3 text-xs text-muted-text">
              Preview is truncated to the first {MAX_ROWS} rows and {MAX_COLS} columns.
            </p>
          )}
        </div>
      </div>
    </DocumentViewer>
  )
}
