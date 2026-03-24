import { useMemo, useState } from 'react'
import * as XLSX from 'xlsx'
import type { PreviewFormatProps, SheetTableData } from './types'
import { toUint8Array } from './utils'
import { PreviewErrorView } from './PreviewErrorView'

const MAX_ROWS = 1000
const MAX_COLS = 60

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

    const rows = rawRows.slice(0, MAX_ROWS).map((row) =>
      row.slice(0, MAX_COLS).map((value) => String(value ?? ''))
    )

    return { name: sheetName, rows }
  })
}

export function SheetPreviewPane({ source }: PreviewFormatProps) {
  const sheets = useMemo(() => parseSheets(source.bytes), [source.bytes])
  const [activeSheetName, setActiveSheetName] = useState<string>(sheets[0]?.name ?? '')
  const activeSheet = sheets.find((sheet) => sheet.name === activeSheetName) ?? sheets[0]

  if (!activeSheet) {
    return <PreviewErrorView message="This spreadsheet does not contain any visible cells." />
  }

  return (
    <div className="h-full flex flex-col bg-surface">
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

      <div className="flex-1 overflow-auto px-6 py-5">
        <div className="min-w-max rounded-xl border border-border-gray overflow-hidden bg-white shadow-sm">
          <table className="border-collapse text-sm">
            <tbody>
              {activeSheet.rows.map((row, rowIndex) => (
                <tr key={`${activeSheet.name}-${rowIndex}`} className="border-b border-neutral-200 last:border-b-0">
                  {row.map((cell, cellIndex) => (
                    <td
                      key={`${rowIndex}-${cellIndex}`}
                      className={
                        rowIndex === 0
                          ? 'min-w-[120px] px-3 py-2 text-neutral-ink font-medium bg-neutral-100 border-r border-neutral-200 last:border-r-0 align-top'
                          : 'min-w-[120px] px-3 py-2 text-neutral-ink border-r border-neutral-200 last:border-r-0 align-top'
                      }
                    >
                      {cell || '\u00a0'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {(activeSheet.rows.length >= MAX_ROWS || activeSheet.rows.some((row) => row.length >= MAX_COLS)) && (
          <p className="mt-3 text-xs text-muted-text">
            Preview is truncated to the first {MAX_ROWS} rows and {MAX_COLS} columns.
          </p>
        )}
      </div>
    </div>
  )
}
