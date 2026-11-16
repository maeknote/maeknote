// Workspace scan: results, protected paths, and cost.
//
// Guards the workspace-open performance work
// (docs/exec-plans/active/workspace-open-performance.md, steps 1-2):
//   1. the protected-path check stops calling realpathSync for every entry;
//   2. directories are read in parallel, with a bound.
// Neither may change what a scan returns, and the cost tests keep it that way.

import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { loadTs } from './lib/loadTs.mjs'

const require = createRequire(import.meta.url)
const fs = require('node:fs')

// Counting probes, inert until a test activates one.
// - realpathSync: swapped on the CJS module; syncBuiltinESMExports carries the
//   swap to the bundle's named import.
// - readdir: that swap does not reach fs/promises, so a second bundle aliases
//   fs/promises to a counting shim (scripts/fixtures/counting-fs-promises.mjs).
const probes = { realpathSync: null }
for (const [target, name] of [[fs, 'realpathSync']]) {
  const original = target[name]
  target[name] = function (...args) {
    const stats = probes[name]
    if (!stats) return original.apply(this, args)
    stats.calls++
    const result = original.apply(this, args)
    if (result && typeof result.then === 'function') {
      stats.inFlight++
      stats.maxInFlight = Math.max(stats.maxInFlight, stats.inFlight)
      return result.finally(() => stats.inFlight--)
    }
    return result
  }
}
syncBuiltinESMExports()

const {
  configureProtectedPaths,
  scanDirectoryAsync,
  findDatabaseManifestFolders,
  listWorkspaceMarkdown,
  writeExplorerSettings
} = await loadTs('scripts/fixtures/workspace-scan-modules.ts')

const countingFsPromises = resolve('scripts/fixtures/counting-fs-promises.mjs')
const { scanDirectoryAsync: countedScan } = await loadTs(
  'scripts/fixtures/workspace-scan-modules.ts',
  {
    alias: { 'fs/promises': countingFsPromises, 'node:fs/promises': countingFsPromises }
  }
)
const readdirProbe = (globalThis.__maekReaddirProbe ??= { stats: null })

const NFD = '회의록'.normalize('NFD')

let fixture, root, outside
const rel = (path) => path.slice(root.length + 1)

function file(path, content = 'x') {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

/**
 * root/                      the workspace
 *   notes/{a,B,NFD}.md, notes/sub/deep.md, notes/.maek-database.json
 *   .hidden/x.md             dot folder (hidden)
 *   outputs/run.json         excluded by pattern
 *   node_modules/pkg/i.js    heavy folder
 *   appdata/ (+ db)          PROTECTED, inside the workspace
 *   alias-appdata -> appdata internal alias of a protected folder
 *   ext -> outside/ext       external folder (followed)
 *   prot-file.md -> outside/protected-file.md   PROTECTED file through a link
 *   prot-dir -> outside/protected               PROTECTED folder through a link
 *   dangling -> missing
 * outside/
 *   ext/out.md, ext/db/.maek-database.json
 *   ext/secret/             PROTECTED, reached only through the `ext` link
 *   ext/loop -> outside/ext cycle (listed as a leaf, never expanded)
 *   protected/, protected-file.md   PROTECTED
 */
before(() => {
  fixture = realpathSync(mkdtempSync(join(tmpdir(), 'maek-scan-')))
  root = join(fixture, 'root')
  outside = join(fixture, 'outside')
  file(join(root, 'notes/a.md'))
  file(join(root, 'notes/B.md'))
  file(join(root, `notes/${NFD}.md`))
  file(join(root, 'notes/sub/deep.md'))
  file(join(root, 'notes/.maek-database.json'), '{}')
  file(join(root, '.hidden/x.md'))
  file(join(root, 'outputs/run.json'), '{}')
  file(join(root, 'node_modules/pkg/i.js'))
  file(join(root, 'appdata/secret.md'))
  file(join(root, 'appdata/db/.maek-database.json'), '{}')
  file(join(outside, 'ext/out.md'))
  file(join(outside, 'ext/db/.maek-database.json'), '{}')
  file(join(outside, 'ext/secret/key.md'))
  file(join(outside, 'protected/inner.md'))
  file(join(outside, 'protected-file.md'))
  symlinkSync(join(root, 'appdata'), join(root, 'alias-appdata'))
  symlinkSync(join(outside, 'ext'), join(root, 'ext'))
  symlinkSync(join(outside, 'protected-file.md'), join(root, 'prot-file.md'))
  symlinkSync(join(outside, 'protected'), join(root, 'prot-dir'))
  symlinkSync(join(fixture, 'missing'), join(root, 'dangling'))
  symlinkSync(join(outside, 'ext'), join(outside, 'ext/loop'))
  writeExplorerSettings(root, { excludePatterns: ['outputs/'] })
  configureProtectedPaths([
    join(root, 'appdata'),
    join(outside, 'ext/secret'),
    join(outside, 'protected'),
    join(outside, 'protected-file.md')
  ])
})

after(() => {
  configureProtectedPaths([])
  rmSync(fixture, { recursive: true, force: true })
})

const scan = (options = {}) =>
  scanDirectoryAsync(root, { showHiddenFiles: false, shownHiddenPaths: [], ...options })

// --- results that must not change ---------------------------------------------

test('scan returns exactly the visible, unprotected entries', async () => {
  const ids = (await scan()).map((node) => rel(node.id)).sort()
  assert.deepEqual(ids, [
    'ext',
    'ext/db',
    'ext/loop',
    'ext/out.md',
    'notes',
    'notes/B.md',
    'notes/a.md',
    'notes/sub',
    'notes/sub/deep.md',
    `notes/${NFD}.md`
  ])
})

test('protected paths stay out: inside the workspace, behind aliases, links and external folders', async () => {
  const ids = (await scan()).map((node) => rel(node.id))
  for (const hidden of [
    'appdata',
    'appdata/secret.md',
    'alias-appdata',
    'prot-file.md',
    'prot-dir',
    'prot-dir/inner.md',
    'ext/secret',
    'ext/secret/key.md'
  ])
    assert.ok(!ids.includes(hidden), `${hidden} must not be listed`)
})

test('dangling links, cycles, hidden, excluded and heavy folders are omitted', async () => {
  const ids = (await scan()).map((node) => rel(node.id))
  for (const omitted of ['dangling', '.hidden', 'outputs', 'node_modules'])
    assert.ok(!ids.some((id) => id === omitted || id.startsWith(`${omitted}/`)), omitted)
  assert.ok(!ids.some((id) => id.startsWith('ext/loop/')), 'cycle expanded')
})

test('entries keep their parent, kind, symlink flag and on-disk name form', async () => {
  const byId = new Map((await scan()).map((node) => [rel(node.id), node]))
  assert.equal(byId.get('notes/sub/deep.md').parent, join(root, 'notes/sub'))
  assert.equal(byId.get('notes').parent, null)
  assert.equal(byId.get('ext').isDir, true)
  assert.equal(byId.get('ext').isSymlink, true)
  assert.equal(byId.get('ext/out.md').isSymlink, undefined)
  assert.ok(byId.has(`notes/${NFD}.md`), 'NFD name keeps its form')
})

test('order is folders first, then case-insensitive names, and is stable across runs', async () => {
  const first = (await scan()).map((node) => node.id)
  for (let i = 0; i < 5; i++)
    assert.deepEqual(
      (await scan()).map((node) => node.id),
      first,
      `run ${i + 2}`
    )
  const nodes = await scan()
  for (let i = 1; i < nodes.length; i++) {
    const [a, b] = [nodes[i - 1], nodes[i]]
    if (a.isDir !== b.isDir) assert.ok(a.isDir, 'folders before files')
    else assert.ok(a.name.toLowerCase().localeCompare(b.name.toLowerCase()) <= 0)
  }
})

test('shown hidden folders appear, and a scan can be aborted', async () => {
  const ids = (await scan({ showHiddenFiles: false, shownHiddenPaths: ['.hidden'] })).map((n) =>
    rel(n.id)
  )
  assert.ok(ids.includes('.hidden/x.md'))
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(scan({ signal: controller.signal }))
})

test('progress reports grow, are throttled, and end with the final count', async () => {
  const big = bigWorkspace(60, 20, 0)
  const reports = []
  const started = Date.now()
  const nodes = await scanDirectoryAsync(big, {
    showHiddenFiles: false,
    shownHiddenPaths: [],
    onProgress: (entries) => reports.push({ entries, at: Date.now() - started })
  })
  assert.ok(reports.length >= 1)
  assert.equal(reports.at(-1).entries, nodes.length, 'the last report is the whole tree')
  for (let i = 1; i < reports.length; i++) {
    assert.ok(reports[i].entries >= reports[i - 1].entries, 'counts never go back')
    if (i < reports.length - 1)
      assert.ok(reports[i].at - reports[i - 1].at >= 200, 'at most about one report per 250 ms')
  }
})

test('database discovery and the note walk apply the same protection', async () => {
  const folders = (await findDatabaseManifestFolders(root)).map(rel)
  assert.deepEqual(folders.sort(), ['ext/db', 'notes'])
  const notes = await listWorkspaceMarkdown(root, '', {
    maxNotes: Infinity,
    maxEntries: Infinity
  })
  assert.deepEqual(notes.sort(), [
    'notes/B.md',
    'notes/a.md',
    'notes/sub/deep.md',
    `notes/${NFD}.md`
  ])
})

// --- folders read only when opened -------------------------------------------------

test('deferred folders come back unread; opening one reads it, nested ones stay deferred', async () => {
  const ws = join(fixture, 'deferred')
  file(join(ws, 'notes/a.md'))
  file(join(ws, 'outputs/run1/r.json'), '{}')
  file(join(ws, 'outputs/REPORT.md'))
  file(join(ws, 'outputs/archive/old/x.json'), '{}')
  file(join(ws, 'outputs/db/.maek-database.json'), '{}')
  writeExplorerSettings(ws, {
    showHiddenFiles: false,
    shownHiddenPaths: [],
    deferredFolders: ['outputs', 'outputs/archive']
  })
  const deferredPaths = ['outputs', 'outputs/archive']
  const opts = { showHiddenFiles: false, shownHiddenPaths: [], deferredPaths }
  const rel = (n) => n.id.slice(ws.length + 1)

  const tree = await scanDirectoryAsync(ws, opts)
  assert.deepEqual(tree.map(rel).sort(), ['notes', 'notes/a.md', 'outputs'])
  assert.equal(tree.find((n) => rel(n) === 'outputs').deferred, true)

  const opened = await scanDirectoryAsync(ws, { ...opts, startPath: join(ws, 'outputs') })
  assert.deepEqual(opened.map(rel).sort(), [
    'outputs/REPORT.md',
    'outputs/archive',
    'outputs/db',
    'outputs/run1',
    'outputs/run1/r.json'
  ])
  assert.equal(opened.find((n) => rel(n) === 'outputs/archive').deferred, true, 'nested stays')
  assert.equal(opened.find((n) => rel(n) === 'outputs/archive').parent, join(ws, 'outputs'))

  // The manifest walk does not go in; the note walk does (its notes stay indexed).
  assert.deepEqual(
    (await findDatabaseManifestFolders(ws)).map((f) => f.slice(ws.length + 1)),
    []
  )
  assert.deepEqual(
    (await listWorkspaceMarkdown(ws, '', { maxNotes: Infinity, maxEntries: Infinity })).sort(),
    ['notes/a.md', 'outputs/REPORT.md']
  )
})

// --- cost targets (fail until steps 1-2 land) ----------------------------------

/** A generated workspace: `dirs` folders of `perDir` files, plus `links` file links. */
function bigWorkspace(dirs, perDir, links) {
  const big = join(fixture, `big-${dirs}-${perDir}`)
  for (let d = 0; d < dirs; d++)
    for (let f = 0; f < perDir; f++) file(join(big, `d${d % 10}`, `s${d}`, `n${f}.md`))
  for (let l = 0; l < links; l++) symlinkSync(join(big, 'd0/s0/n0.md'), join(big, `link${l}.md`))
  return big
}

/** Runs `run` with one probe active and returns what it saw. */
async function counting(name, run) {
  const stats = { calls: 0, inFlight: 0, maxInFlight: 0 }
  if (name === 'readdir') readdirProbe.stats = stats
  else probes[name] = stats
  try {
    await run()
  } finally {
    if (name === 'readdir') readdirProbe.stats = null
    else probes[name] = null
  }
  return stats
}

test('the probes reach the bundled scanner (harness check)', async () => {
  // A fresh folder, so the directory listing cache cannot answer.
  const fresh = bigWorkspace(3, 2, 0)
  const opts = { showHiddenFiles: false, shownHiddenPaths: [] }
  const reads = await counting('readdir', () => countedScan(fresh, opts))
  assert.ok(reads.calls > 0, 'readdir calls were not observed')
  const realpaths = await counting('realpathSync', () => scan())
  assert.ok(realpaths.calls > 0, 'realpathSync calls were not observed')
})

test('step 1: realpathSync runs only for symlinks, not for every entry', async () => {
  const big = bigWorkspace(100, 20, 5)
  let nodes
  const stats = await counting('realpathSync', async () => {
    nodes = await scanDirectoryAsync(big, { showHiddenFiles: false, shownHiddenPaths: [] })
  })
  assert.equal(nodes.length, 10 + 100 + 2000 + 5)
  // 5 file links, plus a fixed cost for reading the explorer settings. Not per entry.
  assert.ok(stats.calls <= 5 + 20, `realpathSync called ${stats.calls} times for 2,115 entries`)
})

test('step 2: directories are read in parallel, with a bound', async () => {
  const big = bigWorkspace(100, 20, 0)
  const stats = await counting('readdir', () =>
    countedScan(big, { showHiddenFiles: false, shownHiddenPaths: [] })
  )
  assert.ok(stats.maxInFlight >= 2, `max ${stats.maxInFlight} readdir in flight`)
  assert.ok(stats.maxInFlight <= 16, `max ${stats.maxInFlight} readdir in flight, bound is 16`)
})
