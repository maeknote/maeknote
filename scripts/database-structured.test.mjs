import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, rm, stat, utimes } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { build } from 'esbuild'

// Run with Electron's Node runtime so the installed SQLite ABI stays unchanged.
const root = process.cwd()
const result = await build({
  stdin: {
    contents: ['databaseHandlers', 'databaseDb', 'databaseSync', 'databaseManifest']
      .map((name) => `export * from ${JSON.stringify(resolve(root, `src/main/maek/${name}.ts`))}`)
      .join('\n'),
    resolveDir: root
  },
  bundle: true,
  format: 'cjs',
  platform: 'node',
  packages: 'external',
  write: false
})
const require = createRequire(import.meta.url)
const Module = require('node:module')
const module = new Module(resolve(root, '.structured-database-test.cjs'))
module.filename = resolve(root, '.structured-database-test.cjs')
module.paths = Module._nodeModulePaths(root)
module._compile(result.outputFiles[0].text, module.filename)
const api = module.exports
const handlers = new Map()
api.registerDatabaseHandlers({ handle: (channel, handler) => handlers.set(channel, handler) })
const call = (channel, request) => handlers.get(`database:${channel}`)(null, request)

async function fixture(fn) {
  const folder = await mkdtemp(join(tmpdir(), 'maek-structured-sqlite-'))
  try {
    await mkdir(join(folder, 'Records'))
    const db = await api.getDatabaseDb(folder)
    const meta = api.createDatabaseRecord(db, {
      folderPath: 'Records',
      name: 'Records',
      schema: [{ id: 'status', name: 'Status', type: 'select', options: ['One', 'Two'], order: 0 }],
      viewType: 'table'
    })
    await api.writeDatabaseManifestForMeta(folder, meta)
    const file = join(folder, 'Records', 'Note.md')
    await writeFile(file, '---\nStatus: One\n---\n\nBody\n')
    const rows = await api.syncDatabaseFromDisk(db, folder, meta)
    await fn({
      folder,
      db,
      meta,
      file,
      row: rows[0],
      request: { workspacePath: folder, databaseId: meta.id }
    })
  } finally {
    api.closeDatabaseDb(folder)
    await rm(folder, { recursive: true, force: true })
  }
}

test('real SQLite sync indexes content hashes and detects same-mtime external changes', async () =>
  fixture(async ({ db, folder, meta, file, row }) => {
    assert.match(row.fileHash, /^[a-f0-9]{64}$/)
    const original = await stat(file)
    await writeFile(file, '---\nStatus: Two\n---\n\nChanged\n')
    await utimes(file, original.atime, original.mtime)
    const synced = await api.syncDatabaseFromDisk(db, folder, meta)
    assert.equal(synced[0].id, row.id)
    assert.equal(synced[0].yamlData.Status, 'Two')
    assert.notEqual(synced[0].fileHash, row.fileHash)
    assert.equal(api.getRowsByDatabase(db, meta.id)[0].fileHash, synced[0].fileHash)
  }))
test('stale row commands refuse disk changes and re-sync the authoritative content', async () =>
  fixture(async ({ db, meta, file, row, request }) => {
    const external = '---\nStatus: External\n---\n\nKeep me\n'
    await writeFile(file, external)
    const result = await call('updateCell', {
      ...request,
      rowId: row.id,
      columnName: 'Status',
      value: 'Two',
      expectedRowHash: row.fileHash,
      expectedUpdatedAt: meta.updatedAt
    })
    assert.equal(result.success, false)
    assert.equal(await readFile(file, 'utf8'), external)
    assert.equal(api.getRowsByDatabase(db, meta.id)[0].yamlData.Status, 'External')
  }))
test('schema versions reject stale edits and a schema option is saved before its row value', async () =>
  fixture(async ({ meta, row, request }) => {
    const stale = await call('updateSchema', {
      ...request,
      schema: [],
      expectedUpdatedAt: meta.updatedAt - 1
    })
    assert.equal(stale.success, false)
    const updated = await call('updateSchema', {
      ...request,
      schema: [{ ...meta.schema[0], options: ['One', 'Two', 'Three'] }],
      expectedUpdatedAt: meta.updatedAt
    })
    assert.equal(updated.success, true)
    assert.ok(updated.database.updatedAt > meta.updatedAt)
    const value = await call('updateCell', {
      ...request,
      rowId: row.id,
      columnName: 'Status',
      value: 'Three',
      expectedRowHash: row.fileHash,
      expectedUpdatedAt: updated.database.updatedAt
    })
    assert.equal(value.success, true)
    assert.equal(value.row.yamlData.Status, 'Three')
  }))
test('concurrent commands with the same observed hash produce exactly one successful write', async () =>
  fixture(async ({ db, meta, row, request }) => {
    const base = {
      ...request,
      rowId: row.id,
      columnName: 'Status',
      expectedRowHash: row.fileHash,
      expectedUpdatedAt: meta.updatedAt
    }
    const results = await Promise.all([
      call('updateCell', { ...base, value: 'Two' }),
      call('updateCell', { ...base, value: 'Three' })
    ])
    assert.equal(results.filter((result) => result.success).length, 1)
    assert.equal(api.getRowsByDatabase(db, meta.id)[0].yamlData.Status, 'Two')
  }))
test('manifest failure rolls SQLite schema and active view back to the persisted state', async () =>
  fixture(async ({ db, folder, meta, request }) => {
    const manifestPath = join(folder, 'Records', '.maek-database.json')
    await rm(manifestPath)
    await mkdir(manifestPath)
    const failed = await call('updateSchema', {
      ...request,
      schema: [],
      expectedUpdatedAt: meta.updatedAt
    })
    assert.equal(failed.success, false)
    assert.deepEqual(api.getDatabaseById(db, meta.id).schema, meta.schema)
    await rm(manifestPath, { recursive: true })
    await api.writeDatabaseManifestForMeta(folder, meta)
  }))
test('file/index partial failure is reported and next sync recovers from the saved markdown', async () =>
  fixture(async ({ db, folder, meta, file, row, request }) => {
    db.exec(
      "CREATE TRIGGER fail_row_index BEFORE UPDATE ON database_rows BEGIN SELECT RAISE(FAIL, 'injected index failure'); END"
    )
    const failed = await call('updateCell', {
      ...request,
      rowId: row.id,
      columnName: 'Status',
      value: 'Two',
      expectedRowHash: row.fileHash,
      expectedUpdatedAt: meta.updatedAt
    })
    assert.equal(failed.success, false)
    assert.match(await readFile(file, 'utf8'), /Status: Two/)
    db.exec('DROP TRIGGER fail_row_index')
    const recovered = await api.syncDatabaseFromDisk(db, folder, meta)
    assert.equal(recovered[0].yamlData.Status, 'Two')
    assert.notEqual(recovered[0].fileHash, row.fileHash)
  }))

test('DB cell edits preserve YAML comments, untouched values, CRLF and body bytes; invalid YAML is refused', async () =>
  fixture(async ({ db, folder, meta, file, request }) => {
    const source =
      '---\r\n# Keep this comment\r\nStatus: One # Inline note\r\nOther: "00123"\r\n---\r\n\r\n\r\nBody  \r\n'
    await writeFile(file, source)
    let [row] = await api.syncDatabaseFromDisk(db, folder, meta)
    let result = await call('updateCell', {
      ...request,
      rowId: row.id,
      columnName: 'Status',
      value: 'Two',
      expectedRowHash: row.fileHash,
      expectedUpdatedAt: meta.updatedAt
    })
    assert.equal(result.success, true)
    const saved = await readFile(file, 'utf8')
    assert.match(saved, /# Keep this comment\r\n/)
    assert.match(saved, /Status: Two # Inline note/)
    assert.match(saved, /Other: "00123"/)
    assert.ok(saved.endsWith('---\r\n\r\n\r\nBody  \r\n'))
    const aliases = '\uFEFF---\nStatus: &state One\nCopy: *state\n---\n\nBody\n'
    await writeFile(file, aliases)
    ;[row] = await api.syncDatabaseFromDisk(db, folder, meta)
    const aliasResult = await call('updateCell', {
      ...request,
      rowId: row.id,
      columnName: 'Status',
      value: 'Two',
      expectedRowHash: row.fileHash,
      expectedUpdatedAt: meta.updatedAt
    })
    assert.equal(aliasResult.success, true)
    assert.equal(aliasResult.row.yamlData.Copy, 'Two')
    assert.ok((await readFile(file, 'utf8')).startsWith('\uFEFF---'))
    const plainBody = '\uFEFF\r\n\r\nPlain body  \r\n'
    await writeFile(file, plainBody)
    ;[row] = await api.syncDatabaseFromDisk(db, folder, meta)
    const plainResult = await call('updateCell', {
      ...request,
      rowId: row.id,
      columnName: 'Status',
      value: 'Two',
      expectedRowHash: row.fileHash,
      expectedUpdatedAt: meta.updatedAt
    })
    assert.equal(plainResult.success, true)
    const plainSaved = await readFile(file, 'utf8')
    assert.ok(plainSaved.startsWith('\uFEFF---'))
    assert.ok(plainSaved.endsWith(plainBody.slice(1)))
    const invalid = '---\nStatus: [broken\n---\n\nKeep body\n'
    await writeFile(file, invalid)
    ;[row] = await api.syncDatabaseFromDisk(db, folder, meta)
    result = await call('updateCell', {
      ...request,
      rowId: row.id,
      columnName: 'Status',
      value: 'Two',
      expectedRowHash: row.fileHash,
      expectedUpdatedAt: meta.updatedAt
    })
    assert.equal(result.success, false)
    assert.equal(await readFile(file, 'utf8'), invalid)
  }))

test('kanban moves persist the lane and order across a fresh sync, including No Value', async () =>
  fixture(async ({ db, folder, meta, file, row, request }) => {
    const move = async (newValue, observed) => {
      const result = await call('applyKanbanDrop', {
        ...request,
        expectedUpdatedAt: meta.updatedAt,
        rowMove: {
          rowId: row.id,
          groupColumnName: 'Status',
          newValue,
          expectedRowHash: observed.fileHash
        },
        orderedRowIds: [row.id]
      })
      assert.equal(result.success, true)
      return result.rows[0]
    }
    const moved = await move('Two', row)
    assert.equal(moved.yamlData.Status, 'Two')
    assert.match(await readFile(file, 'utf8'), /Status: Two/)
    const synced = await api.syncDatabaseFromDisk(db, folder, meta)
    assert.equal(synced[0].yamlData.Status, 'Two')
    assert.equal(synced[0].sortOrder, 0)
    await move(null, synced[0])
    assert.doesNotMatch(await readFile(file, 'utf8'), /Status:/)
    const restored = await api.syncDatabaseFromDisk(db, folder, meta)
    assert.equal(restored[0].yamlData.Status, undefined)
    assert.match(await readFile(file, 'utf8'), /Body/)
  }))
