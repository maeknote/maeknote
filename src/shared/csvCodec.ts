import {
  CSV_EDIT_LIMITS,
  checkCsvShape,
  detectDelimiter,
  detectNewline,
  stripBom,
  utf8ByteLength,
  type CsvDialect,
  type CsvDelimiter
} from './csv'

export function decodeCsv(
  raw: string,
  delimiter?: CsvDelimiter
): { rows: string[][]; dialect: CsvDialect; readonlyReason: string | null } {
  const bytes = utf8ByteLength(raw)
  if (bytes > CSV_EDIT_LIMITS.bytes) {
    const preview = decodeCsv(raw.slice(0, 256_000), delimiter)
    return {
      ...preview,
      rows: preview.rows.slice(0, 1000).map((row) => row.slice(0, 60)),
      readonlyReason: 'CSV files must be 5 MiB or smaller. Opened read-only with a partial preview.'
    }
  }
  const { source, bom } = stripBom(raw)
  const dialect = {
    delimiter: delimiter ?? detectDelimiter(source),
    newline: detectNewline(source),
    bom
  }
  const rows: string[][] = []
  let row: string[] = [],
    field = '',
    quoted = false,
    closed = false
  let error: string | null = null
  let scannedFields = 0
  const pushField = (): void => {
    scannedFields++
    row.push(field)
    field = ''
    closed = false
  }
  for (let i = 0; i < source.length; i++) {
    if (
      rows.length >= CSV_EDIT_LIMITS.rows ||
      row.length >= CSV_EDIT_LIMITS.columns ||
      scannedFields >= CSV_EDIT_LIMITS.fields ||
      field.length > CSV_EDIT_LIMITS.cellChars
    ) {
      error = 'CSV exceeds editing limits. Opened read-only with a partial preview.'
      break
    }
    const char = source[i]
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          field += '"'
          i++
        } else {
          quoted = false
          closed = true
        }
      } else field += char
    } else if (char === dialect.delimiter) pushField()
    else if (char === '\r' || char === '\n') {
      const separator = char === '\r' && source[i + 1] === '\n' ? '\r\n' : char
      if (separator !== dialect.newline)
        error = 'Mixed or unsupported record separators. Opened read-only.'
      if (separator === '\r\n') i++
      pushField()
      rows.push(row)
      row = []
    } else if (char === '"' && field === '' && !closed) quoted = true
    else {
      if (closed || char === '"' || char === '\0') error = 'Malformed CSV. Opened read-only.'
      field += char
    }
  }
  if (quoted) error = 'Unterminated quoted field. Opened read-only.'
  pushField()
  rows.push(row)
  let columns = 1,
    fields = 0,
    maxCellChars = 0
  for (const cells of rows) {
    columns = Math.max(columns, cells.length)
    fields += cells.length
    for (const cell of cells) maxCellChars = Math.max(maxCellChars, cell.length)
  }
  const readonlyReason =
    error ?? checkCsvShape({ rows: rows.length, columns, fields }, { bytes, maxCellChars })
  return {
    rows: readonlyReason ? rows.slice(0, 1000).map((row) => row.slice(0, 60)) : rows,
    dialect,
    readonlyReason
  }
}

export function encodeCsv(rows: string[][], dialect: CsvDialect): string {
  const { delimiter, newline, bom } = dialect
  return (
    (bom ? '\uFEFF' : '') +
    rows
      .map((row) =>
        row
          .map((value) =>
            value.includes(delimiter) || /["\r\n]/.test(value)
              ? `"${value.replaceAll('"', '""')}"`
              : value
          )
          .join(delimiter)
      )
      .join(newline)
  )
}
