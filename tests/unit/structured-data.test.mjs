import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtemp,
  readFile,
  writeFile,
  readdir,
  rm,
  stat,
  utimes,
  rename,
  symlink
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { loadTs } from '../lib/loadTs.mjs'
import { until } from '../lib/until.mjs'

const alias = { '@shared': resolve('src/shared') }
const codec = await loadTs('src/renderer/features/spreadsheet/csv-codec.ts', { alias })
const commands = await loadTs('src/renderer/features/spreadsheet/commands.ts', { alias })
const ops = await loadTs('src/renderer/features/spreadsheet/operations.ts', { alias })
const selection = await loadTs('src/renderer/features/spreadsheet/selection.ts')
const { SheetHistory } = await loadTs('src/renderer/features/spreadsheet/history.ts', { alias })
const { CalculationEngine } = await loadTs('src/renderer/features/spreadsheet/calculation.ts')
const { SheetSession, openSheet, closeCsv, isCsvDirty, rebaseCsv, reloadCsv } = await loadTs(
  'src/renderer/features/spreadsheet/session.ts',
  { alias }
)
const { DatabaseFileSnapshots } = await loadTs('src/main/maek/fileSnapshots.ts')
const { runDatabaseOperation } = await loadTs('src/main/maek/databaseQueue.ts')
const { registerCsvHandlers } = await loadTs('src/main/maek/csvFiles.ts')
const { timelineHorizontalWheelDelta } = await loadTs(
  'src/renderer/features/database/utils/timelineScroll.ts'
)
const parse = (raw) => codec.parseCsv(raw).document
const hash = (raw) => createHash('sha256').update(raw).digest('hex')

for (const raw of [
  '',
  '\ufeffa;b;\r\n00123;"hello\r\nworld";\r\n\r\n',
  'a\tb\n\t\n',
  'a,b,\n1,2\n',
  '\n\n',
  'a,"a""b",\n'
]) {
  test(`CSV preserves dialect, BOM, blank records and ragged fields: ${JSON.stringify(raw)}`, () => {
    const result = codec.parseCsv(raw)
    assert.equal(result.readonlyReason, null)
    assert.equal(codec.serializeCsv(result.document), raw)
  })
}
test('unsafe inputs and every editing limit fall back to read-only', () => {
  for (const raw of [
    'a,"unterminated',
    'a,"closed"x',
    'a,b\r1,2',
    'a,b\n1,2\r\n',
    'a\0b',
    'x'.repeat(100001),
    Array(201).fill('x').join(','),
    '\n'.repeat(50000),
    'x'.repeat(5 * 1024 * 1024 + 1)
  ])
    assert.ok(codec.parseCsv(raw).readonlyReason)
  assert.ok(
    codec.parseCsv(Array(3000).fill(Array(200).fill('').join(',')).join('\n')).readonlyReason
  )
})
test('structural changes adjust relative and absolute references and preserve string literals', () => {
  const original = parse('1,=A1+$A$1+SUM(A1:A2)+"A1"\n2,')
  const inserted = commands.insertRow(original, 0)
  assert.equal(inserted.rows[1].cells[1], '=A2+$A$2+SUM(A2:A3)+"A1"')
  const shifted = commands.insertColumn(inserted, 0)
  assert.equal(shifted.rows[1].cells[2], '=B2+$B$2+SUM(B2:B3)+"A1"')
  assert.equal(original.rows[0].cells[1], '=A1+$A$1+SUM(A1:A2)+"A1"')
})
test('virtual empty writes do not materialize records; nonempty writes retain dense fields', () => {
  const original = parse('a,b')
  assert.equal(
    codec.serializeCsv(ops.patchCells(original, [{ rowIdx: 8, colIdx: 4, value: '' }])),
    'a,b'
  )
  const edited = ops.patchCells(original, [{ rowIdx: 2, colIdx: 3, value: 'value' }])
  assert.equal(codec.serializeCsv(edited), 'a,b\n\n,,,value')
  assert.equal(ops.validateChange(edited), null)
})
test('calculation separates formulas and plain strings, detects cycles, resets and disposes', () => {
  const engine = new CalculationEngine()
  engine.reset(parse('00123,2,=A1+B1,=SUM(A1:B1),=AVERAGE(A1:B1),=1/0,=G1,="hello"&" world"'))
  assert.equal(engine.value(0, 0), '00123')
  assert.equal(engine.value(0, 2), '125')
  assert.equal(engine.value(0, 3), '125')
  assert.equal(engine.value(0, 4), '62.5')
  assert.equal(engine.value(0, 5), '#DIV/0!')
  assert.equal(engine.value(0, 6), '#CYCLE!')
  assert.equal(engine.value(0, 7), 'hello world')
  engine.reset(parse('1,=A1+1'))
  assert.equal(engine.value(0, 1), '2')
  engine.dispose()
  assert.equal(engine.value(0, 1), '')
})
test('overlapping ranges resolve distinct visible coordinates', () => {
  const model = {
    activeCell: { rowIdx: 0, colIdx: 0 },
    anchor: { rowIdx: 0, colIdx: 0 },
    ranges: [
      { anchor: { rowIdx: 0, colIdx: 0 }, focus: { rowIdx: 3, colIdx: 1 }, kind: 'cell' },
      { anchor: { rowIdx: 2, colIdx: 1 }, focus: { rowIdx: 3, colIdx: 2 }, kind: 'cell' }
    ]
  }
  assert.deepEqual(selection.resolveSelectionCells(model, [0, 2], 3), [
    { rowIdx: 0, colIdx: 0 },
    { rowIdx: 0, colIdx: 1 },
    { rowIdx: 2, colIdx: 0 },
    { rowIdx: 2, colIdx: 1 },
    { rowIdx: 2, colIdx: 2 }
  ])
})
test('search and Replace all use identical visible, case and raw formula targets; replacement is literal', () => {
  const document = parse('Name,Value\nFOO,=1+1\nfoo,=2+2\nFoO,3')
  const options = {
    document,
    search: { query: 'foo', caseSensitive: true, formulaText: false },
    visibleRows: [1, 3],
    getDisplayValue: (r, c) => document.rows[r]?.cells[c] ?? '',
    replacement: '$&'
  }
  assert.equal(codec.serializeCsv(ops.replaceMatches(options)), codec.serializeCsv(document))
  options.search.caseSensitive = false
  assert.equal(
    codec.serializeCsv(ops.replaceMatches(options)),
    'Name,Value\n$&,=1+1\nfoo,=2+2\n$&,3'
  )
  options.visibleRows = null
  options.search = { query: '2+2', caseSensitive: false, formulaText: true }
  assert.equal(ops.replaceMatches(options).rows[2].cells[1], '=$&')
  assert.equal(document.rows[2].cells[1], '=2+2')
})
test('row permutation and cleanup keep hidden rows and rebind references to original row identity', () => {
  const document = parse('3,=A2\n2,=A1\n1,=A3')
  const sorted = ops.reorderDocument(document, [2, 1, 0])
  assert.equal(sorted.rows[0].cells[1], '=A1')
  assert.equal(sorted.rows[1].cells[1], '=A3')
  const cleaned = ops.reorderDocument(document, [0, 2])
  assert.equal(cleaned.rows[0].cells[1], '=#REF!')
  assert.equal(cleaned.rows[1].cells[1], '=A2')
})
test('one paste is one history command, with strict entry/byte budgets', () => {
  const history = new SheetHistory()
  const original = parse('1,2')
  const next = ops.pasteClipboard(original, {
    start: { rowIdx: 0, colIdx: 0 },
    matrix: [
      ['3', '4'],
      ['5', '6']
    ]
  })
  history.push({ before: original, after: next, label: 'Paste' })
  assert.equal(codec.serializeCsv(history.undo().before), '1,2')
  assert.equal(codec.serializeCsv(history.redo().after), '3,4\n5,6')
  for (let i = 0; i < 110; i++) history.push({ before: original, after: next })
  assert.equal(history.size, 100)
  const huge = parse('x')
  huge.rows[0].cells[0] = 'x'.repeat(11 * 1024 * 1024)
  history.push({ before: huge, after: huge })
  assert.equal(history.size, 0)
})
test('draft/IME flush, failed saves, edits during save, rename and close preserve current intent', async () => {
  let stored = 'old'
  const calls = []
  globalThis.window = {
    api: {
      writeCsv: async (request) => {
        calls.push(request)
        stored = request.content
        return { success: true, hash: hash(stored) }
      }
    }
  }
  const bytes = new TextEncoder().encode(stored).buffer
  const session = openSheet('/draft.csv', bytes)
  session.setDraft({ rowIdx: 0, colIdx: 0 }, 'new')
  session.composing = true
  assert.equal(isCsvDirty('/draft.csv'), true)
  assert.equal(await session.save(), false)
  assert.equal(stored, 'old')
  session.composing = false
  assert.equal(await session.save(), true)
  assert.equal(stored, 'new')
  assert.equal(calls[0].expectedHash, hash('old'))
  session.setDraft({ rowIdx: 0, colIdx: 0 }, 'failed')
  window.api.writeCsv = async () => ({ success: false, error: 'Disk full' })
  assert.equal(await closeCsv('/draft.csv'), false)
  assert.equal(session.document.rows[0].cells[0], 'failed')
  assert.equal(session.dirty, true)
  window.api.writeCsv = async (request) => ({ success: true, hash: hash(request.content) })
  rebaseCsv('/draft.csv', '/renamed.csv')
  assert.equal(await closeCsv('/renamed.csv'), true)
  const direct = new SheetSession('/slow.csv', 'a')
  let resolveSave
  window.api.writeCsv = () =>
    new Promise((resolve) => {
      resolveSave = resolve
    })
  direct.setDraft({ rowIdx: 0, colIdx: 0 }, 'b')
  const saving = direct.save()
  await until(() => resolveSave)
  direct.setDraft({ rowIdx: 0, colIdx: 0 }, 'c')
  resolveSave({ success: true, hash: hash('b') })
  assert.equal(await saving, true)
  assert.equal(direct.dirty, true)
  assert.equal(direct.saved, 'b')
  direct.dispose()
})
test('real CSV save checks hashes, serializes competing writes, follows symlinks and rejects unsafe content', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'maek-csv-'))
  try {
    let handler
    registerCsvHandlers({
      handle: (_channel, callback) => {
        handler = callback
      }
    })
    const filePath = join(folder, 'data.csv'),
      link = join(folder, 'alias.csv')
    await writeFile(filePath, 'a,b\n1,2\n')
    await symlink(filePath, link)
    const original = await readFile(filePath)
    const expectedHash = hash(original)
    const [first, second] = await Promise.all([
      handler(null, { filePath: link, content: 'a,b\n3,4\n', expectedHash }),
      handler(null, { filePath, content: 'wrong', expectedHash })
    ])
    assert.equal(Number(first.success) + Number(second.success), 1)
    assert.equal((first.success ? second : first).conflict, true)
    const saved = first.success ? 'a,b\n3,4\n' : 'wrong'
    assert.equal(await readFile(filePath, 'utf8'), saved)
    assert.equal((await stat(link)).isFile(), true)
    const unsafe = await handler(null, {
      filePath,
      content: '"broken',
      expectedHash: (first.success ? first : second).hash
    })
    assert.equal(unsafe.success, false)
    assert.equal(await readFile(filePath, 'utf8'), saved)
    assert.deepEqual((await readdir(folder)).sort(), ['alias.csv', 'data.csv'])
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})
test('DB snapshots detect same-mtime, identity and size changes and cache unchanged parses', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'maek-db-snapshot-'))
  try {
    const file = join(folder, 'row.md')
    await writeFile(file, 'old')
    const initialStat = await stat(file)
    const snapshots = new DatabaseFileSnapshots((raw) => ({ value: raw }))
    const first = await snapshots.get(file)
    assert.equal((await snapshots.get(file)).hash, first.hash)
    assert.equal(snapshots.metrics.reads, 1)
    assert.equal(snapshots.metrics.hits, 1)
    await writeFile(file, 'new')
    await utimes(file, initialStat.atime, initialStat.mtime)
    assert.notEqual((await snapshots.get(file)).hash, first.hash)
    await writeFile(join(folder, 'replacement.md'), 'long replacement')
    await rename(join(folder, 'replacement.md'), file)
    await utimes(file, initialStat.atime, initialStat.mtime)
    assert.equal((await snapshots.get(file)).yamlData.value, 'long replacement')
    snapshots.retain(folder, new Set())
    await snapshots.get(file)
    assert.equal(snapshots.metrics.reads, 4)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})
test('workspace queue isolates workspaces and keeps running after rejection', async () => {
  const events = []
  let release
  const first = runDatabaseOperation('one', async () => {
    events.push('start')
    await new Promise((resolve) => {
      release = resolve
    })
    throw new Error('failure')
  })
  const second = runDatabaseOperation('one', () => {
    events.push('next')
  })
  await runDatabaseOperation('two', () => {
    events.push('independent')
  })
  assert.deepEqual(events, ['start', 'independent'])
  release()
  await assert.rejects(first)
  await second
  assert.deepEqual(events, ['start', 'independent', 'next'])
})
test('timeline wheel respects native horizontal, vertical overflow, Shift and delta modes', () => {
  const input = {
    deltaX: 0,
    deltaY: 2,
    deltaMode: 1,
    shiftKey: false,
    clientHeight: 100,
    scrollHeight: 100
  }
  assert.equal(timelineHorizontalWheelDelta(input), 32)
  assert.equal(timelineHorizontalWheelDelta({ ...input, scrollHeight: 200 }), 0)
  assert.equal(timelineHorizontalWheelDelta({ ...input, scrollHeight: 200, shiftKey: true }), 32)
  assert.equal(timelineHorizontalWheelDelta({ ...input, deltaX: 1 }), 0)
  assert.equal(timelineHorizontalWheelDelta({ ...input, deltaMode: 2 }), 200)
})

test('paste/cut/values/fill coordinates validate atomically, including filtered rows and dependent formulas', () => {
  const document = parse('1,=A1,$plain\n2,=A2,\n3,=A1+A2,')
  const internal = { raw: [['1']], values: [['1']], cells: [{ rowIdx: 0, colIdx: 0 }], cut: true }
  const moved = ops.pasteClipboard(document, {
    start: { rowIdx: 2, colIdx: 0 },
    matrix: [],
    internal
  })
  assert.equal(moved.rows[0].cells[0], '')
  assert.equal(moved.rows[2].cells[0], '1')
  assert.equal(moved.rows[0].cells[1], '=A3')
  assert.equal(document.rows[0].cells[0], '1')
  assert.throws(() =>
    ops.pasteClipboard(document, {
      start: { rowIdx: 49999, colIdx: 199 },
      matrix: [['x', 'y']],
      internal: undefined
    })
  )
  assert.equal(document.rows[0].cells[0], '1')
  const copy = {
    raw: [['=A1+$A$1'], ['=A2+$A$1']],
    values: [['2'], ['3']],
    cells: [
      { rowIdx: 0, colIdx: 0 },
      { rowIdx: 1, colIdx: 0 }
    ],
    cut: false
  }
  const pasted = ops.pasteClipboard(document, {
    start: { rowIdx: 1, colIdx: 1 },
    matrix: [],
    internal: copy,
    visibleRows: [1, 2]
  })
  assert.equal(pasted.rows[1].cells[1], '=B2+$A$1')
  assert.equal(pasted.rows[2].cells[1], '=B3+$A$1')
  const values = ops.pasteClipboard(document, {
    start: { rowIdx: 0, colIdx: 2 },
    matrix: [],
    internal: copy,
    valuesOnly: true,
    visibleRows: [0, 2]
  })
  assert.equal(values.rows[0].cells[2], '2')
  assert.equal(values.rows[1].cells[2], '')
  assert.equal(values.rows[2].cells[2], '3')
})
test('range endpoints shrink on deletion and unsafe nonrectangular sort leaves the sheet untouched', () => {
  const document = parse('1,=SUM(A1:A3)\n2,\n3,\n4,')
  const removed = commands.deleteRow(document, 0)
  assert.equal(removed.rows.length, 3)
  const lastFormula = parse('1,\n2,\n3,=SUM(A1:A3)')
  assert.equal(commands.deleteRow(lastFormula, 0).rows[1].cells[1], '=SUM(A1:A2)')
  assert.throws(() => ops.reorderDocument(document, [0, 3, 1, 2]), /split a formula range/)
  assert.equal(document.rows[0].cells[1], '=SUM(A1:A3)')
})

test('oversized CSV uses a bounded read-only preview rather than loading the entire file', async () => {
  const { resolvePreviewSource } = await loadTs('src/main/preview/previewResolver.ts')
  const folder = await mkdtemp(join(tmpdir(), 'maek-large-csv-'))
  try {
    const file = join(folder, 'large.csv')
    await writeFile(file, 'a,b\n'.repeat(3_000_000))
    const result = await resolvePreviewSource(file, () => 'text/csv')
    assert.equal(result.success, true)
    assert.equal(result.rendererKind, 'sheet')
    assert.ok(result.size > 10 * 1024 * 1024)
    assert.equal(result.bytes.byteLength, 256000)
    assert.match(result.fallbackReason, /read-only/)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})
test('IF evaluates only its selected branch and repeated rendering does not exhaust a session budget', () => {
  const engine = new CalculationEngine()
  engine.reset(parse('"=IF(1=1,42,1/0)","=IF(1=2,1/0,SUM(1,2))"'))
  assert.equal(engine.value(0, 0), '42')
  assert.equal(engine.value(0, 1), '3')
  for (let i = 0; i < 10000; i++) assert.equal(engine.value(0, 0), '42')
})

test('explicit reload ignores stale preview bytes from another pane and close saves edits made during an in-flight write', async () => {
  const original = new TextEncoder().encode('old').buffer
  const fresh = new TextEncoder().encode('external').buffer
  const initial = openSheet('/reload.csv', original)
  initial.setDraft({ rowIdx: 0, colIdx: 0 }, 'draft')
  window.api.readPreviewSource = async () => ({ success: true, bytes: fresh })
  assert.equal(await reloadCsv('/reload.csv'), true)
  assert.equal(openSheet('/reload.csv', original).raw, 'external')
  assert.equal(await closeCsv('/reload.csv'), true)
  const session = openSheet('/close.csv', new TextEncoder().encode('a').buffer)
  const writes = []
  let finish
  window.api.writeCsv = async (request) => {
    writes.push(request.content)
    if (writes.length === 1)
      return new Promise((resolve) => {
        finish = resolve
      })
    return { success: true, hash: hash(request.content) }
  }
  session.setDraft({ rowIdx: 0, colIdx: 0 }, 'b')
  const closing = closeCsv('/close.csv')
  await until(() => finish)
  session.setDraft({ rowIdx: 0, colIdx: 0 }, 'c')
  assert.equal(openSheet('/close.csv', new TextEncoder().encode('b').buffer).conflict, false)
  finish({ success: true, hash: hash('b') })
  assert.equal(await closing, true)
  assert.deepEqual(writes, ['b', 'c'])
})
test('timeline dates preserve local ISO days and reject malformed values', async () => {
  const { parseTimelineRowDate } = await loadTs(
    'src/renderer/features/database/utils/timelineDates.ts'
  )
  const column = { name: 'Date', type: 'date' }
  const day = parseTimelineRowDate({ yamlData: { Date: '2026-10-22' } }, column)
  assert.equal(day.start.getFullYear(), 2026)
  assert.equal(day.start.getMonth(), 9)
  assert.equal(day.start.getDate(), 22)
  assert.equal(parseTimelineRowDate({ yamlData: { Date: 'invalid' } }, column), null)
  assert.equal(
    parseTimelineRowDate({ yamlData: { Date: { start: 42 } } }, { ...column, type: 'date-range' }),
    null
  )
  const range = parseTimelineRowDate(
    { yamlData: { Date: { start: '2026-10-22', end: '2026-10-20' } } },
    { ...column, type: 'date-range' }
  )
  assert.equal(range.end.getTime(), range.start.getTime())
})

test('undo preserves later view tweaks and reverses structural filter/freeze/width changes', () => {
  const session = new SheetSession('/history-view.csv', 'a,b\nx,y')
  session.setDraft({ rowIdx: 1, colIdx: 0 }, 'edit')
  session.flush()
  session.updateView({
    header: true,
    widths: { 0: 222 },
    frozenColumns: 1,
    filters: { 1: { mode: 'contains', text: 'y' } }
  })
  session.undo()
  assert.equal(session.document.rows[1].cells[0], 'x')
  assert.equal(session.view.header, true)
  assert.equal(session.view.widths[0], 222)
  const next = commands.insertColumn(session.document, 0)
  session.change(next, 'Insert column', {
    ...session.view,
    widths: { 1: 222 },
    frozenColumns: 2,
    filters: { 2: { mode: 'contains', text: 'y' } }
  })
  session.undo()
  assert.equal(session.view.frozenColumns, 1)
  assert.equal(session.view.widths[0], 222)
  assert.equal(session.view.filters[1].text, 'y')
  session.undo(true)
  assert.equal(session.view.frozenColumns, 2)
  assert.equal(session.view.filters[2].text, 'y')
  session.dispose()
})
test('header, freeze, widths and filters restore separately from CSV bytes', () => {
  const storage = new Map()
  globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value)
  }
  const session = new SheetSession('/persist-view.csv', 'a,b\nx,y')
  session.updateView({
    header: true,
    frozenRows: 1,
    frozenColumns: 1,
    widths: { 0: 200 },
    filters: { 0: { mode: 'value', text: 'x' } }
  })
  session.dispose()
  const restored = new SheetSession('/persist-view.csv', 'a,b\nx,y')
  assert.equal(restored.view.header, true)
  assert.equal(restored.view.frozenRows, 1)
  assert.equal(restored.view.frozenColumns, 1)
  assert.equal(restored.view.widths[0], 200)
  assert.equal(restored.view.filters[0].text, 'x')
  assert.equal(restored.raw, 'a,b\nx,y')
  assert.equal(restored.dirty, false)
  restored.dispose()
  delete globalThis.localStorage
})

test('column filters support multiple values, contains, empty sets and protected headers', async () => {
  const { filterRows } = await loadTs('src/renderer/features/spreadsheet/filtering.ts')
  const rows = [
    ['Name', 'Group'],
    ['One', 'A'],
    ['Two', 'B'],
    ['Three', 'C'],
    ['', 'A']
  ]
  const get = (row, column) => rows[row][column]
  assert.deepEqual(
    filterRows(rows.length, { 1: { mode: 'value', text: '', values: ['A', 'C'] } }, true, get),
    [0, 1, 3, 4]
  )
  assert.deepEqual(
    filterRows(rows.length, { 1: { mode: 'value', text: '', values: [] } }, true, get),
    [0]
  )
  assert.deepEqual(
    filterRows(rows.length, { 1: { mode: 'value', text: '', values: [] } }, false, get),
    []
  )
  assert.deepEqual(
    filterRows(rows.length, { 0: { mode: 'contains', text: 'TH' } }, false, get),
    [3]
  )
  assert.deepEqual(
    filterRows(rows.length, { 0: { mode: 'value', text: '', values: [''] } }, false, get),
    [4]
  )
})
