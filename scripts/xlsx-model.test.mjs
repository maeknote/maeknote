// Coordinate-preserving XLSX parse model and TSV range serialization.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve, join } from 'node:path'
import { writeFile, mkdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import * as XLSX from 'xlsx'
import { build } from 'esbuild'

// Bundle the model with `xlsx` kept external, then write it next to the
// project's node_modules and import it as a file so the bare `import 'xlsx'`
// resolves normally. (loadTs bundles for 'neutral' and can't resolve xlsx; a
// data: URL can't resolve a bare import.)
async function loadModel(entry) {
  const outDir = resolve(process.cwd(), 'node_modules/.cache/xlsx-model-test')
  await mkdir(outDir, { recursive: true })
  const result = await build({
    entryPoints: [resolve(process.cwd(), entry)],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    external: ['xlsx']
  })
  const outFile = join(outDir, 'model.mjs')
  await writeFile(outFile, result.outputFiles[0].text)
  return import(pathToFileURL(outFile).href)
}

const { parseXlsxGrids, gridRangeToTsv, XLSX_MAX_ROWS, XLSX_MAX_COLS } = await loadModel(
  'src/renderer/features/editor/components/preview/xlsxModel.ts'
)

function workbook(sheets) {
  const book = XLSX.utils.book_new()
  for (const { name, aoa, origin } of sheets) {
    const sheet = XLSX.utils.aoa_to_sheet(aoa, origin ? { origin } : undefined)
    XLSX.utils.book_append_sheet(book, sheet, name)
  }
  return XLSX.write(book, { type: 'array', bookType: 'xlsx' })
}

test('parses multiple sheets preserving names and order', () => {
  const bytes = workbook([
    { name: 'Summary', aoa: [['Total'], [42]] },
    {
      name: 'Data',
      aoa: [
        ['A', 'B'],
        [1, 2]
      ]
    }
  ])
  const grids = parseXlsxGrids(bytes)
  assert.deepEqual(
    grids.map((g) => g.name),
    ['Summary', 'Data']
  )
})

test('preserves blank rows between data rows', () => {
  // Row 2 (index 1) is intentionally blank.
  const bytes = workbook([{ name: 'Data', aoa: [['top'], [null], ['bottom']] }])
  const [grid] = parseXlsxGrids(bytes)
  assert.equal(grid.rowCount, 3)
  assert.equal(grid.cells[0][0], 'top')
  assert.equal(grid.cells[1][0], '') // blank row kept, not dropped
  assert.equal(grid.cells[2][0], 'bottom')
})

test('preserves leading blank columns and non-A1 start', () => {
  // Write starting at C3 so A/B columns and rows 1-2 are empty.
  const bytes = workbook([{ name: 'Data', aoa: [['x', 'y']], origin: 'C3' }])
  const [grid] = parseXlsxGrids(bytes)
  // A1..C3 absolute: 3 rows, 4 columns (A,B,C,D).
  assert.equal(grid.rowCount, 3)
  assert.equal(grid.colCount, 4)
  assert.equal(grid.cells[2][2], 'x') // C3
  assert.equal(grid.cells[2][3], 'y') // D3
  assert.equal(grid.cells[0][0], '') // A1 blank
  assert.equal(grid.cells[2][0], '') // A3 blank
})

test('TSV copy matches absolute cell coordinates', () => {
  const bytes = workbook([{ name: 'Data', aoa: [['x', 'y']], origin: 'C3' }])
  const [grid] = parseXlsxGrids(bytes)
  // Copy the 2x1 block covering C3:D3.
  const tsv = gridRangeToTsv(grid.cells, { top: 2, bottom: 2, left: 2, right: 3 })
  assert.equal(tsv, 'x\ty')
})

test('TSV copy serializes a rectangle as tab/newline grid', () => {
  const bytes = workbook([
    {
      name: 'Data',
      aoa: [
        ['a', 'b'],
        ['c', 'd']
      ]
    }
  ])
  const [grid] = parseXlsxGrids(bytes)
  const tsv = gridRangeToTsv(grid.cells, { top: 0, bottom: 1, left: 0, right: 1 })
  assert.equal(tsv, 'a\tb\nc\td')
})

test('TSV copy flattens embedded tabs and newlines inside a cell', () => {
  const bytes = workbook([{ name: 'Data', aoa: [['line1\nline2\tx']] }])
  const [grid] = parseXlsxGrids(bytes)
  const tsv = gridRangeToTsv(grid.cells, { top: 0, bottom: 0, left: 0, right: 0 })
  assert.equal(tsv, 'line1 line2 x')
})

test('clamps oversized sheets and flags truncation', () => {
  const rows = Array.from({ length: XLSX_MAX_ROWS + 10 }, (_, i) => [i])
  const bytes = workbook([{ name: 'Big', aoa: rows }])
  const [grid] = parseXlsxGrids(bytes)
  assert.equal(grid.rowCount, XLSX_MAX_ROWS)
  assert.equal(grid.truncated, true)
})

test('wide sheets clamp columns and flag truncation', () => {
  const wide = [Array.from({ length: XLSX_MAX_COLS + 5 }, (_, i) => `c${i}`)]
  const bytes = workbook([{ name: 'Wide', aoa: wide }])
  const [grid] = parseXlsxGrids(bytes)
  assert.equal(grid.colCount, XLSX_MAX_COLS)
  assert.equal(grid.truncated, true)
})

test('empty sheet yields zero rows without throwing', () => {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[]]), 'Empty')
  const bytes = XLSX.write(book, { type: 'array', bookType: 'xlsx' })
  const [grid] = parseXlsxGrids(bytes)
  assert.equal(grid.rowCount, 0)
  assert.equal(grid.truncated, false)
})
