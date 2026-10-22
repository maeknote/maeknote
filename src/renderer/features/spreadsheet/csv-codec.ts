import { decodeCsv, encodeCsv } from '@shared/csvCodec'
import { createRow, type SpreadsheetDocument } from './model'

export function parseCsv(raw: string) {
  const parsed = decodeCsv(raw)
  return {
    document: {
      rows: parsed.rows.map(createRow),
      columnCount: parsed.rows.reduce((width, row) => Math.max(width, row.length), 1),
      dialect: parsed.dialect
    } satisfies SpreadsheetDocument,
    readonlyReason: parsed.readonlyReason
  }
}
export function serializeCsv(document: SpreadsheetDocument): string {
  return encodeCsv(
    document.rows.map((row) =>
      Array.from({ length: row.fieldCount }, (_, index) => row.cells[index] ?? '')
    ),
    document.dialect
  )
}
