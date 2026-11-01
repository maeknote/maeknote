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
    external: ['xlsx'],
    alias: { '@shared': resolve(process.cwd(), 'src/shared') }
  })
  const outFile = join(outDir, entry.split('/').pop().replace('.ts', '.mjs'))
  await writeFile(outFile, result.outputFiles[0].text)
  return import(pathToFileURL(outFile).href)
}

const { gridRangeToTsv, xlsxVisibleRange, xlsxCellAtPoint } = await loadModel(
  'src/renderer/features/editor/components/preview/xlsxModel.ts'
)
const { parseXlsxPreview } = await loadModel('src/main/preview/xlsx/parseXlsxPreview.ts')
const { validateXlsxArchive } = await loadModel('src/main/preview/xlsx/zipBudget.ts')
const XLSX_MAX_ROWS = 1000
const XLSX_MAX_COLS = 60
const parse = (bytes, name) => parseXlsxPreview(new Uint8Array(bytes), name)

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
  const parsed = parse(bytes)
  assert.deepEqual(parsed.sheetNames, ['Summary', 'Data'])
})

test('preserves blank rows between data rows', () => {
  // Row 2 (index 1) is intentionally blank.
  const bytes = workbook([{ name: 'Data', aoa: [['top'], [null], ['bottom']] }])
  const { grid } = parse(bytes)
  assert.equal(grid.rowCount, 3)
  assert.equal(grid.cells[0][0], 'top')
  assert.equal(grid.cells[1][0], '') // blank row kept, not dropped
  assert.equal(grid.cells[2][0], 'bottom')
})

test('preserves leading blank columns and non-A1 start', () => {
  // Write starting at C3 so A/B columns and rows 1-2 are empty.
  const bytes = workbook([{ name: 'Data', aoa: [['x', 'y']], origin: 'C3' }])
  const { grid } = parse(bytes)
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
  const { grid } = parse(bytes)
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
  const { grid } = parse(bytes)
  const tsv = gridRangeToTsv(grid.cells, { top: 0, bottom: 1, left: 0, right: 1 })
  assert.equal(tsv, 'a\tb\nc\td')
})

test('TSV copy flattens embedded tabs and newlines inside a cell', () => {
  const bytes = workbook([{ name: 'Data', aoa: [['line1\nline2\tx']] }])
  const { grid } = parse(bytes)
  const tsv = gridRangeToTsv(grid.cells, { top: 0, bottom: 0, left: 0, right: 0 })
  assert.equal(tsv, 'line1 line2 x')
})

test('clamps oversized sheets and flags truncation', () => {
  const rows = Array.from({ length: XLSX_MAX_ROWS + 10 }, (_, i) => [i])
  const bytes = workbook([{ name: 'Big', aoa: rows }])
  const { grid } = parse(bytes)
  assert.equal(grid.rowCount, XLSX_MAX_ROWS)
  assert.equal(grid.truncated, true)
})

test('wide sheets clamp columns and flag truncation', () => {
  const wide = [Array.from({ length: XLSX_MAX_COLS + 5 }, (_, i) => `c${i}`)]
  const bytes = workbook([{ name: 'Wide', aoa: wide }])
  const { grid } = parse(bytes)
  assert.equal(grid.colCount, XLSX_MAX_COLS)
  assert.equal(grid.truncated, true)
})

test('empty sheet yields zero rows without throwing', () => {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[]]), 'Empty')
  const bytes = XLSX.write(book, { type: 'array', bookType: 'xlsx' })
  const { grid } = parse(bytes)
  assert.equal(grid.rowCount, 0)
  assert.equal(grid.truncated, false)
})

test('loads only the requested sheet and preserves original clipped dimensions', () => {
  const bytes = workbook([
    { name: 'First', aoa: [['first']] },
    { name: 'Second', aoa: Array.from({ length: 1010 }, (_, i) => [i]) }
  ])
  const parsed = parse(bytes, 'Second')
  assert.deepEqual(parsed.sheetNames, ['First', 'Second'])
  assert.equal(parsed.grid.name, 'Second')
  assert.equal(parsed.grid.originalRows, 1010)
  assert.equal(parsed.grid.rowCount, 1000)
  assert.equal(parsed.grid.truncated, true)
  assert.equal(parsed.grid.cells[999][0], '999')
  assert.ok(parsed.estimatedBytes > 1000 * 16)
})

test('sparse late cells preserve original extent without claiming completeness', () => {
  const bytes = workbook([{ name: 'Late', aoa: [['late']], origin: 'C5000' }])
  const { grid } = parse(bytes)
  assert.equal(grid.originalRows, 5000)
  assert.equal(grid.truncated, true)
  assert.equal(grid.rowCount, 1000)
  assert.throws(
    () => gridRangeToTsv(grid.cells, { top: 4999, bottom: 4999, left: 2, right: 2 }),
    /beyond loaded/
  )
})

test('100 sparse sheets allocate one bounded grid', () => {
  const bytes = workbook(
    Array.from({ length: 100 }, (_, index) => ({
      name: `Sheet${index}`,
      aoa: [['tail']],
      origin: 'BH1000'
    }))
  )
  const parsed = parse(bytes, 'Sheet99')
  assert.equal(parsed.sheetNames.length, 100)
  assert.equal(parsed.grid.cells.length, 1000)
  assert.equal(parsed.grid.cells[999][59], 'tail')
  assert.ok(parsed.estimatedBytes < 2 * 1024 * 1024)
})

test('damaged ZIP and lying local sizes fail before parsing', () => {
  assert.throws(() => parse(new Uint8Array([1, 2, 3])))
  const bytes = Buffer.from(workbook([{ name: 'Data', aoa: [['x']] }]))
  bytes.writeUInt32LE(0xffffffff, 22)
  assert.throws(() => validateXlsxArchive(bytes), /Conflicting/)
})

test('real decompression cannot exceed a forged small directory size', () => {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['x'.repeat(10000)]]), 'Data')
  const bytes = Buffer.from(
    XLSX.write(book, { type: 'buffer', bookType: 'xlsx', compression: true })
  )
  const end = bytes.length - 22
  const central = bytes.readUInt32LE(end + 16)
  const local = bytes.readUInt32LE(central + 42)
  bytes.writeUInt32LE(1, central + 24)
  bytes.writeUInt32LE(1, local + 22)
  assert.throws(() => validateXlsxArchive(bytes))
})

test('viewport work scales with visible dimensions and absolute coordinates', () => {
  const grid = { rowCount: 1000, colCount: 60 }
  const range = xlsxVisibleRange(grid, { top: 16000, left: 2400, width: 800, height: 600 }, 1)
  assert.ok((range.bottom - range.top + 1) * (range.right - range.left + 1) < 500)
  assert.ok(range.top > 490)
  assert.ok(range.left > 15)
  assert.deepEqual(xlsxCellAtPoint(grid, 44 + 120, 28 + 32, 0, 0, 1), { rowIdx: 1, colIdx: 1 })
  assert.deepEqual(xlsxCellAtPoint(grid, 2 * (44 + 120), 2 * (28 + 32), 0, 0, 2), {
    rowIdx: 1,
    colIdx: 1
  })
})
