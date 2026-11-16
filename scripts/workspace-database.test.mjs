// "All notes": the workspace database registered at the root folder.
// Run with Electron's Node runtime so the installed SQLite ABI matches:
//   npm run test:workspace-database
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { build } from 'esbuild'

const root = process.cwd()
const result = await build({
  stdin: {
    contents: [
      'databaseHandlers',
      'databaseDb',
      'databaseSync',
      'databaseManifest',
      'workspaceDatabase'
    ]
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
const module = new Module(resolve(root, '.workspace-database-test.cjs'))
module.filename = resolve(root, '.workspace-database-test.cjs')
module.paths = Module._nodeModulePaths(root)
module._compile(result.outputFiles[0].text, module.filename)
const api = module.exports
const handlers = new Map()
api.registerDatabaseHandlers({ handle: (channel, handler) => handlers.set(channel, handler) })
const call = (channel, request) => handlers.get(`database:${channel}`)(null, request)

async function note(folder, relativePath, content) {
  const target = join(folder, ...relativePath.split('/'))
  await mkdir(join(target, '..'), { recursive: true })
  await writeFile(target, content)
  return target
}

async function workspace(fn) {
  const folder = await mkdtemp(join(tmpdir(), 'maek-all-notes-'))
  try {
    await note(folder, 'Inbox.md', '---\nstatus: todo\ndue: 2026-11-10\n---\n\nRoot note\n')
    await note(folder, 'projects/Alpha.md', '---\nstatus: active\ntags: [q4, work]\n---\n')
    await note(
      folder,
      'projects/deep/Beta.md',
      '---\nstatus: active\ndue: 2026-12-01\ntags: [q4]\n---\n'
    )
    await note(folder, 'journal/Plain.md', '# No properties\n')
    await note(folder, '.hidden/Secret.md', '---\nstatus: todo\n---\n')
    await note(folder, 'node_modules/pkg/Readme.md', '---\nstatus: todo\n---\n')
    await fn(folder)
  } finally {
    api.closeDatabaseDb(folder)
    await rm(folder, { recursive: true, force: true })
  }
}

const fileNames = (rows) => rows.map((row) => row.fileName).sort()

test('opening All notes creates a root manifest and lists every note', async () => {
  await workspace(async (folder) => {
    const opened = await call('ensureWorkspace', { workspacePath: folder })
    assert.equal(opened.success, true, opened.error)
    const database = opened.database
    assert.equal(database.folderPath, '')
    assert.equal(database.name, 'All notes')
    assert.ok(existsSync(join(folder, '.maek-database.json')))

    const synced = await call('sync', { workspacePath: folder, databaseId: database.id })
    assert.deepEqual(fileNames(synced.rows), [
      'Inbox.md',
      'journal/Plain.md',
      'projects/Alpha.md',
      'projects/deep/Beta.md'
    ])

    const columns = Object.fromEntries(database.schema.map((column) => [column.name, column]))
    assert.equal(columns.status.type, 'select')
    assert.deepEqual(columns.status.options, ['active', 'todo'])
    assert.equal(columns.due.type, 'date')
    assert.equal(columns.tags.type, 'list')

    const again = await call('ensureWorkspace', { workspacePath: folder })
    assert.equal(again.database.id, database.id, 'one per workspace')
  })
})

test('the root manifest registers All notes again after the index is lost', async () => {
  await workspace(async (folder) => {
    const { database } = await call('ensureWorkspace', { workspacePath: folder })
    api.closeDatabaseDb(folder)
    await rm(join(folder, '.maek'), { recursive: true, force: true })
    const listed = await call('getAll', { workspacePath: folder })
    const restored = listed.databases.find((db) => db.folderPath === '')
    assert.equal(restored?.id, database.id)
  })
})

test('watcher events add, update and drop notes anywhere in the workspace', async () => {
  await workspace(async (folder) => {
    const { database } = await call('ensureWorkspace', { workspacePath: folder })
    const listed = await call('create', {
      workspacePath: folder,
      folderPath: 'Records-db',
      name: 'Records-db'
    })
    const recordsDb = listed.database

    const added = await note(folder, 'areas/Health.md', '---\nstatus: todo\n---\n')
    assert.deepEqual(await api.handleDatabaseFileEvent(folder, 'add', added), [database.id])

    const inFolderDb = await note(folder, 'Records-db/Entry.md', '---\nstatus: todo\n---\n')
    const touched = await api.handleDatabaseFileEvent(folder, 'add', inFolderDb)
    assert.deepEqual(touched.sort(), [database.id, recordsDb.id].sort())

    // A note without properties stays a row, with no values.
    await writeFile(added, 'Properties removed\n')
    assert.deepEqual(await api.handleDatabaseFileEvent(folder, 'change', added), [database.id])
    let rows = (await call('getRows', { workspacePath: folder, databaseId: database.id })).rows
    assert.deepEqual(rows.find((row) => row.fileName === 'areas/Health.md')?.yamlData, {})

    const hidden = await note(folder, '.hidden/Other.md', '---\nstatus: todo\n---\n')
    assert.deepEqual(await api.handleDatabaseFileEvent(folder, 'add', hidden), [])

    await rm(inFolderDb)
    const removed = await api.handleDatabaseFileEvent(folder, 'unlink', inFolderDb)
    assert.deepEqual(removed.sort(), [database.id, recordsDb.id].sort())
    rows = (await call('getRows', { workspacePath: folder, databaseId: database.id })).rows
    assert.ok(!rows.some((row) => row.fileName === 'Records-db/Entry.md'))
  })
})

test('editing and renaming a nested row stays in its folder', async () => {
  await workspace(async (folder) => {
    const { database } = await call('ensureWorkspace', { workspacePath: folder })
    const { rows } = await call('sync', { workspacePath: folder, databaseId: database.id })
    const beta = rows.find((row) => row.fileName === 'projects/deep/Beta.md')

    const updated = await call('updateCell', {
      workspacePath: folder,
      databaseId: database.id,
      rowId: beta.id,
      columnName: 'status',
      value: 'done',
      expectedRowHash: beta.fileHash
    })
    assert.equal(updated.success, true, updated.error)
    const betaPath = join(folder, 'projects', 'deep', 'Beta.md')
    assert.match(await readFile(betaPath, 'utf8'), /status: done/)

    const renamed = await call('renameRow', {
      workspacePath: folder,
      databaseId: database.id,
      rowId: beta.id,
      newTitle: 'Gamma',
      expectedRowHash: updated.row.fileHash
    })
    assert.equal(renamed.success, true, renamed.error)
    assert.equal(renamed.row.fileName, 'projects/deep/Gamma.md')
    assert.ok(existsSync(join(folder, 'projects', 'deep', 'Gamma.md')))
    assert.ok(!existsSync(betaPath))
  })
})

test('All notes cannot be renamed (it would rename the workspace)', async () => {
  await workspace(async (folder) => {
    const { database } = await call('ensureWorkspace', { workspacePath: folder })
    const renamed = await call('rename', {
      workspacePath: folder,
      databaseId: database.id,
      newName: 'Elsewhere'
    })
    assert.equal(renamed.success, false)
    assert.ok(existsSync(folder))
  })
})

test('every key becomes a column; mixed shapes fall back to text', () => {
  const columns = api.inferWorkspaceColumns([
    { yamlData: { rating: 4, done: true, mixed: 'a', once: 'x' } },
    { yamlData: { rating: 5, done: false, mixed: 3 } },
    { yamlData: { rating: 2, done: true } }
  ])
  assert.deepEqual(
    columns.map((column) => [column.name, column.type]),
    [
      ['done', 'boolean'],
      ['rating', 'number'],
      ['mixed', 'text'],
      ['once', 'text']
    ]
  )
})

test('All notes is one table and picks up keys added later', async () => {
  await workspace(async (folder) => {
    const { database } = await call('ensureWorkspace', { workspacePath: folder })
    assert.deepEqual(
      database.views.map((view) => view.type),
      ['table']
    )
    const before = database.schema.map((column) => column.name)
    const many = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`key${i}`, `v${i}`]))
    await note(
      folder,
      'areas/Wide.md',
      `---\n${Object.entries(many)
        .map(([k, v]) => `${k}: ${v}`)
        .join('\n')}\n---\n`
    )
    const again = await call('ensureWorkspace', { workspacePath: folder })
    const after = again.database.schema.map((column) => column.name)
    assert.deepEqual(after.slice(0, before.length), before, 'existing columns keep their place')
    for (const key of Object.keys(many)) assert.ok(after.includes(key), key)
    const manifest = JSON.parse(await readFile(join(folder, '.maek-database.json'), 'utf8'))
    assert.equal(manifest.schema.length, after.length)
    assert.equal(new Set(after).size, after.length, 'no duplicate columns')
  })
})

test('concurrent uncapped syncs share reads; persisted fingerprints skip reads after reopen', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'maek-large-index-'))
  try {
    await mkdir(join(folder, 'notes'))
    for (let start = 0; start < 20001; start += 200)
      await Promise.all(
        Array.from({ length: Math.min(200, 20001 - start) }, (_, i) =>
          writeFile(join(folder, 'notes', start + i + '.md'), '---\nstatus: todo\n---\n')
        )
      )
    let db = await api.getDatabaseDb(folder)
    const meta = api.createDatabaseRecord(db, { folderPath: '', name: 'All notes' })
    const before = api.databaseSyncMetrics.reads
    const progress = []
    api.onDatabaseSyncProgress((_workspace, event) => progress.push(event))
    const first = api.syncDatabaseFromDisk(db, folder, meta)
    const second = api.syncDatabaseFromDisk(db, folder, meta)
    assert.equal(first, second)
    const rows = await first
    assert.ok(progress.length > 0)
    for (const phase of ['finding', 'indexing']) {
      const events = progress.filter((event) => event.phase === phase)
      assert.deepEqual(
        events.map((event) => event.done),
        events.map((event) => event.done).toSorted((a, b) => a - b)
      )
      for (const event of events) if (phase === 'indexing') assert.ok(event.done <= event.total)
    }
    api.onDatabaseSyncProgress(() => {})
    assert.equal(rows.length, 20001)
    assert.equal(api.databaseSyncMetrics.reads - before, 20001)
    api.closeDatabaseDb(folder)
    db = await api.getDatabaseDb(folder)
    const reads = api.databaseSyncMetrics.reads
    await api.syncDatabaseFromDisk(db, folder, meta)
    assert.equal(api.databaseSyncMetrics.reads, reads)
    await writeFile(join(folder, 'notes', '0.md'), '---\nstatus: changed\n---\nlonger')
    await api.syncDatabaseFromDisk(db, folder, meta)
    assert.equal(api.databaseSyncMetrics.reads, reads + 1)
  } finally {
    api.closeDatabaseDb(folder)
    await rm(folder, { recursive: true, force: true })
  }
})

test('failed chunk preserves previous commits and resumes without rereading them', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'maek-resume-index-'))
  try {
    await Promise.all(
      Array.from({ length: 1200 }, (_, i) => writeFile(join(folder, i + '.md'), '# Note'))
    )
    const db = await api.getDatabaseDb(folder)
    const meta = api.createDatabaseRecord(db, { folderPath: '', name: 'All notes' })
    db.exec(`CREATE TRIGGER interrupt_index BEFORE INSERT ON database_rows
      WHEN (SELECT COUNT(*) FROM database_rows) >= 1000
      BEGIN SELECT RAISE(ABORT, 'interrupted'); END`)
    await assert.rejects(api.syncDatabaseFromDisk(db, folder, meta), /interrupted/)
    assert.equal(api.getRowsByDatabase(db, meta.id).length, 1000)
    db.exec('DROP TRIGGER interrupt_index')
    const before = api.databaseSyncMetrics.reads
    assert.equal((await api.syncDatabaseFromDisk(db, folder, meta)).length, 1200)
    assert.ok(api.databaseSyncMetrics.reads - before <= 200)
  } finally {
    api.closeDatabaseDb(folder)
    await rm(folder, { recursive: true, force: true })
  }
})
