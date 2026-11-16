// Workspace open: tabs before the tree, scan progress, the large-folder hint.
//
// Covers steps 3 and 4 of docs/exec-plans/active/workspace-open-performance.md.
// `openWorkspace`, `workspaceStore` and `workspaceOpenStore` are the real
// modules. The settings, recents, tab, workspace-context and diagnostics
// modules are replaced by recorders, and `window.api` is a stub whose folder
// scan the test resolves by hand.

import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { build } from 'esbuild'
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { loadTs } from './lib/loadTs.mjs'

// --- harness -------------------------------------------------------------------

const calls = []
const recents = []
let scans = []
let rescans = []

const STUBS = {
  settings: `export const useSettingsStore = { getState: () => ({
    addMaekWorkspace: () => {}, removeMaekWorkspace: (p) => globalThis.__calls.push('removeWorkspace:' + p) }) }`,
  search: `export const useRecentFilesStore = { getState: () => ({
    hydrate: () => {},
    pruneMissing: (ids, unread) => globalThis.__recents.push({ ids: [...ids], unread, treeStatus: globalThis.__treeStatus() }) }) }`,
  tabStore: `export const useTabStore = { getState: () => ({
    closeAllTabs: () => globalThis.__calls.push('closeAllTabs') }) }`,
  workspaceContext: `
    export async function prepareWindowWorkspaceContext(path) { globalThis.__calls.push('prepare:' + path) }
    export async function saveTabsBeforeWorkspaceSwitch() { return true }`,
  diagnostics: `export function recordWorkspaceOpen(record) { globalThis.__calls.push('diag:' + JSON.stringify(record)) }`
}

/** esbuild plugin: swaps the modules outside this test's scope for recorders. */
const stubPlugin = {
  name: 'stubs',
  setup(b) {
    const match = (re, key) => b.onResolve({ filter: re }, () => ({ path: key, namespace: 'stub' }))
    match(/^\.\.\/\.\.\/settings$/, 'settings')
    match(/^\.\.\/\.\.\/search$/, 'search')
    match(/editor\/stores\/tabStore$/, 'tabStore')
    match(/^\.\/workspaceContext$/, 'workspaceContext')
    match(/shared\/diagnostics\/diagnostics$/, 'diagnostics')
    b.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({
      contents: STUBS[args.path],
      loader: 'js'
    }))
  }
}

let openWorkspace, useWorkspaceStore, useWorkspaceOpenStore
let api

function deferred() {
  let resolveFn
  const promise = new Promise((r) => (resolveFn = r))
  return { promise, resolve: resolveFn }
}

before(async () => {
  globalThis.__calls = calls
  globalThis.__recents = recents
  api = {
    pickDirectory: async () => ({ success: false, cancelled: true }),
    openWorkspacePath: (path, requestId) => {
      calls.push('scan:' + path)
      const scan = { path, requestId, ...deferred() }
      scans.push(scan)
      return scan.promise
    },
    cancelWorkspaceOpen: async (requestId) => calls.push('cancel:' + requestId),
    onWorkspaceScanProgress: (cb) => {
      api.emitProgress = cb
      return () => {}
    },
    registerWorkspace: async () => ({ success: true }),
    setLastWorkspace: async () => {},
    loadRecentFiles: async () => ({ success: true, data: null }),
    setWindowWorkspaceContext: async (req) => calls.push('context:' + req.workspacePath),
    rescanWorkspace: () => {
      const rescan = deferred()
      rescans.push(rescan)
      return rescan.promise
    }
  }
  // The modules under test only read `window.api`.
  globalThis.window = { api }

  const result = await build({
    stdin: {
      contents: `
        export { openWorkspace } from './src/renderer/features/explorer/utils/openWorkspace'
        export { useWorkspaceStore } from './src/renderer/features/explorer/stores/workspaceStore'
        export { useWorkspaceOpenStore } from './src/renderer/features/explorer/stores/workspaceOpenStore'`,
      resolveDir: process.cwd(),
      loader: 'ts'
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    mainFields: ['module', 'main'],
    target: 'node20',
    alias: { '@shared': resolve('src/shared'), '@renderer': resolve('src/renderer') },
    plugins: [stubPlugin]
  })
  const code = result.outputFiles[0].text
  ;({ openWorkspace, useWorkspaceStore, useWorkspaceOpenStore } = await import(
    `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
  ))
  globalThis.__treeStatus = () => useWorkspaceStore.getState().treeStatus
})

beforeEach(() => {
  calls.length = 0
  recents.length = 0
  scans = []
  rescans = []
  useWorkspaceStore.getState().clearWorkspace()
  useWorkspaceOpenStore.setState({ status: 'idle', stage: null, targetPath: null })
})

const tick = () => new Promise((r) => setTimeout(r, 0))
const node = (id, parent, isDir = false) => ({ id, name: id.split('/').at(-1), parent, isDir })
const scanOf = (rootPath, files) => ({
  success: true,
  data: { rootPath, rootName: rootPath.split('/').at(-1), files }
})

// --- tabs before the tree --------------------------------------------------------

test('startup: the root is current while the tree is still scanning', async () => {
  const opening = openWorkspace({ path: '/w' })
  await tick()
  assert.equal(scans.length, 1)
  const state = useWorkspaceStore.getState()
  assert.equal(state.rootPath, '/w', 'tab restore keys on rootPath, so it can start now')
  assert.equal(state.treeStatus, 'loading')
  assert.equal(state.isRestoring, false, 'the tree area shows the scan, not the startup spinner')
  // Main drops replies to requests in flight when a window's workspace changes,
  // so the context must be set before the scan request, not during it.
  assert.ok(calls.indexOf('prepare:/w') >= 0, 'main knows the workspace before tabs read files')
  assert.ok(
    calls.indexOf('prepare:/w') < calls.indexOf('scan:/w'),
    'workspace context is set before the scan starts'
  )
  assert.equal(recents.length, 0, 'recents are not pruned against an empty tree')
  assert.equal(useWorkspaceOpenStore.getState().tabsFirst, true)
  assert.equal(useWorkspaceOpenStore.getState().canCancel(), false)

  scans[0].resolve(scanOf('/w', [node('/w/a.md', null)]))
  assert.ok(await opening)
  assert.equal(useWorkspaceStore.getState().treeStatus, 'ready')
  assert.deepEqual(
    useWorkspaceStore.getState().rawFiles.map((f) => f.id),
    ['/w/a.md']
  )
  assert.equal(recents.length, 1)
  assert.deepEqual(recents[0].ids, ['/w/a.md'], 'pruned against the whole scanned tree')
  assert.ok(calls.some((c) => c.startsWith('diag:') && c.includes('"tabsFirst":true')))
})

test('startup: tabs restored during the scan finish the open as soon as the tree lands', async () => {
  const opening = openWorkspace({ path: '/w' })
  await tick()
  useWorkspaceOpenStore.getState().markRestored('/w')
  assert.equal(useWorkspaceOpenStore.getState().status, 'running', 'still scanning')
  scans[0].resolve(scanOf('/w', []))
  await opening
  assert.equal(useWorkspaceOpenStore.getState().status, 'idle', 'no wait in the restoring stage')
})

test('startup: tabs restored after the tree land end the restoring stage', async () => {
  const opening = openWorkspace({ path: '/w' })
  await tick()
  scans[0].resolve(scanOf('/w', []))
  await opening
  assert.equal(useWorkspaceOpenStore.getState().stage, 'restoring')
  useWorkspaceOpenStore.getState().markRestored('/w')
  assert.equal(useWorkspaceOpenStore.getState().status, 'idle')
})

test('startup: databases loaded during the scan survive the tree landing', async () => {
  const opening = openWorkspace({ path: '/w' })
  await tick()
  const db = { id: 'db', name: 'Tasks', folderPath: 'tasks' }
  useWorkspaceStore.getState().setDatabases([db])
  scans[0].resolve(scanOf('/w', [node('/w/tasks', null, true), node('/w/tasks/t.md', '/w/tasks')]))
  await opening
  assert.deepEqual(useWorkspaceStore.getState().databases, [db])
  assert.equal(
    useWorkspaceStore.getState().files.find((f) => f.id === '/w/tasks')?.isDatabase,
    true
  )
})

test('startup: tree changes during the scan are held, then replayed on the tree', async () => {
  const opening = openWorkspace({ path: '/w' })
  await tick()
  useWorkspaceStore.getState().applyFileChanges({
    rootPath: '/w',
    seq: 7,
    sessionId: 'op',
    origin: 'operation',
    changes: [{ op: 'add', node: node('/w/new.md', null), isDir: false }]
  })
  assert.deepEqual(useWorkspaceStore.getState().rawFiles, [], 'nothing to patch yet')
  scans[0].resolve(scanOf('/w', [node('/w/a.md', null)]))
  await opening
  assert.deepEqual(
    useWorkspaceStore
      .getState()
      .rawFiles.map((f) => f.id)
      .sort(),
    ['/w/a.md', '/w/new.md']
  )
})

test('startup: tree reconcile waits for the first full tree', async () => {
  const opening = openWorkspace({ path: '/w' })
  await tick()
  let reconciled = false
  api.reconcileDirectories = async () => {
    reconciled = true
    return { success: true, changes: { rootPath: '/w', seq: 0, changes: [] } }
  }
  await useWorkspaceStore.getState().reconcileFolders(['/w'])
  assert.equal(reconciled, false)
  scans[0].resolve(scanOf('/w', []))
  await opening
})

test('startup: a folder that is gone leaves no workspace behind', async () => {
  const opening = openWorkspace({ path: '/gone' })
  await tick()
  scans[0].resolve({ success: false, error: 'Path does not exist', invalidPath: true })
  assert.equal(await opening, null)
  assert.equal(useWorkspaceStore.getState().rootPath, null)
  assert.ok(calls.includes('closeAllTabs'))
  assert.ok(calls.includes('context:null'))
})

test('startup: a failed scan keeps the root loading and Retry completes it', async () => {
  const opening = openWorkspace({ path: '/w' })
  await tick()
  scans[0].resolve({ success: false, error: 'EACCES' })
  assert.equal(await opening, null)
  assert.equal(useWorkspaceOpenStore.getState().status, 'failed')
  assert.equal(useWorkspaceStore.getState().treeStatus, 'loading')

  useWorkspaceOpenStore.getState().retry()
  await tick()
  assert.equal(useWorkspaceOpenStore.getState().tabsFirst, false, 'the root is current already')
  scans[1].resolve(scanOf('/w', [node('/w/a.md', null)]))
  await tick()
  await tick()
  assert.equal(useWorkspaceStore.getState().treeStatus, 'ready')
})

test('startup: a newer open that is cancelled leaves the first root to finish in the background', async () => {
  void openWorkspace({ path: '/w' })
  await tick()
  const second = openWorkspace({ path: '/other' })
  await tick()
  scans[0].resolve({ success: false, error: 'Cancelled', cancelled: true })
  await tick()
  assert.equal(rescans.length, 1, 'the abandoned root is scanned again')
  rescans[0].resolve(scanOf('/w', [node('/w/a.md', null)]))
  await tick()
  assert.equal(useWorkspaceStore.getState().treeStatus, 'ready')
  assert.equal(useWorkspaceStore.getState().rootPath, '/w')
  useWorkspaceOpenStore.getState().cancel()
  scans[1].resolve({ success: false, error: 'Cancelled', cancelled: true })
  await second
})

test('switching workspaces keeps the current one until the new tree is in', async () => {
  useWorkspaceStore.getState().setWorkspace(scanOf('/old', [node('/old/a.md', null)]).data)
  const opening = openWorkspace({ path: '/new' })
  await tick()
  assert.equal(useWorkspaceStore.getState().rootPath, '/old')
  assert.equal(useWorkspaceStore.getState().treeStatus, 'ready')
  assert.equal(useWorkspaceOpenStore.getState().tabsFirst, false)
  assert.equal(useWorkspaceOpenStore.getState().canCancel(), true)
  scans[0].resolve(scanOf('/new', [node('/new/b.md', null)]))
  await opening
  assert.equal(useWorkspaceStore.getState().rootPath, '/new')
})

// --- folders read only when opened ------------------------------------------------

const deferredTree = () =>
  scanOf('/w', [
    node('/w/notes', null, true),
    node('/w/notes/a.md', '/w/notes'),
    { ...node('/w/outputs', null, true), deferred: true }
  ])

test('deferred: opening the folder reads it and adds its subtree', async () => {
  useWorkspaceStore.getState().setWorkspace(deferredTree().data)
  api.scanFolder = async (absPath, rootPath) => {
    calls.push(`scanFolder:${absPath}:${rootPath}`)
    return {
      success: true,
      files: [
        node('/w/outputs/run', '/w/outputs', true),
        node('/w/outputs/run/r.json', '/w/outputs/run')
      ]
    }
  }
  assert.equal(await useWorkspaceStore.getState().loadDeferredFolder('/w/outputs'), true)
  const raw = useWorkspaceStore.getState().rawFiles
  assert.equal(raw.find((f) => f.id === '/w/outputs').deferred, undefined, 'read now')
  assert.ok(raw.some((f) => f.id === '/w/outputs/run/r.json'))
  assert.ok(calls.includes('scanFolder:/w/outputs:/w'))
  assert.equal(await useWorkspaceStore.getState().loadDeferredFolder('/w/outputs'), false, 'once')
})

test('deferred: changes inside an unread folder are dropped, beside it they apply', () => {
  useWorkspaceStore.getState().setWorkspace(deferredTree().data)
  useWorkspaceStore.getState().applyFileChanges({
    rootPath: '/w',
    seq: 1,
    sessionId: 'w',
    origin: 'watcher',
    changes: [
      { op: 'add', node: node('/w/outputs/x.json', '/w/outputs'), isDir: false },
      { op: 'add', node: node('/w/notes/b.md', '/w/notes'), isDir: false }
    ]
  })
  const ids = useWorkspaceStore.getState().rawFiles.map((f) => f.id)
  assert.ok(!ids.includes('/w/outputs/x.json'), 'would show a partial folder')
  assert.ok(ids.includes('/w/notes/b.md'))
})

test('deferred: a full rescan returns the folder unread and the tree reads it again', async () => {
  useWorkspaceStore.getState().setWorkspace(deferredTree().data)
  api.scanFolder = async () => ({
    success: true,
    files: [node('/w/outputs/r.json', '/w/outputs')]
  })
  await useWorkspaceStore.getState().loadDeferredFolder('/w/outputs')
  const rescan = useWorkspaceStore.getState().rescanWorkspace()
  rescans[0].resolve(deferredTree())
  await rescan
  await tick()
  assert.ok(
    useWorkspaceStore.getState().rawFiles.some((f) => f.id === '/w/outputs/r.json'),
    'opened folders stay open across a refresh'
  )
})

test('deferred: tree reconcile leaves unread folders alone', async () => {
  useWorkspaceStore.getState().setWorkspace(deferredTree().data)
  let asked = []
  api.reconcileDirectories = async ({ directories }) => {
    asked = directories.map((d) => d.path)
    return { success: true, changes: { rootPath: '/w', seq: 0, changes: [] } }
  }
  await useWorkspaceStore.getState().reconcileFolders(['/w/outputs', '/w/notes'])
  assert.ok(asked.includes('/w/notes'))
  assert.ok(!asked.includes('/w/outputs'), 'reconciling it would read it piecemeal')
})

test('deferred: recents inside an unread folder survive the open', async () => {
  const opening = openWorkspace({ path: '/w' })
  await tick()
  scans[0].resolve(deferredTree())
  await opening
  assert.equal(recents.length, 1)
  assert.deepEqual(recents[0].unread, ['/w/outputs'])
})

// --- scan progress -----------------------------------------------------------------

test('progress events of the current scan reach the store; others are ignored', async () => {
  const opening = openWorkspace({ path: '/w' })
  await tick()
  const { requestId } = scans[0]
  assert.equal(useWorkspaceOpenStore.getState().scanEntries, 0)
  api.emitProgress({ requestId, entries: 1200 })
  assert.equal(useWorkspaceOpenStore.getState().scanEntries, 1200)
  api.emitProgress({ requestId: 'someone-else', entries: 5 })
  assert.equal(useWorkspaceOpenStore.getState().scanEntries, 1200)
  scans[0].resolve(scanOf('/w', []))
  await opening
})

// --- large-folder hint -------------------------------------------------------------

const { describeHint, findLargeFolderHints } = await loadTs(
  'src/renderer/features/explorer/utils/largeFolderHints.ts'
)

/** Files spread over `folder` and two subfolders. */
function bulk(folder, count, ext = 'png') {
  const nodes = [node(`${folder}/a`, folder, true), node(`${folder}/b`, folder, true)]
  for (let i = 0; i < count; i++) {
    const parent = i % 3 === 0 ? folder : i % 3 === 1 ? `${folder}/a` : `${folder}/b`
    nodes.push(node(`${parent}/f${i}.${ext}`, parent))
  }
  return nodes
}

test('hint: a 10k-entry folder without notes is suggested, topmost only', () => {
  // proj has real notes (30 next to 10k outputs = 0.3%), so outputs is the topmost candidate.
  const notes = Array.from({ length: 30 }, (_, i) => node(`/w/proj/n${i}.md`, '/w/proj'))
  const files = [
    node('/w/proj', null, true),
    ...notes,
    node('/w/proj/outputs', '/w/proj', true),
    node('/w/proj/outputs/experiments', '/w/proj/outputs', true),
    ...bulk('/w/proj/outputs/experiments', 10_000)
  ]
  const hints = findLargeFolderHints(files, '/w')
  assert.deepEqual(
    hints.map((h) => h.relativePath),
    ['proj/outputs'],
    'outputs holds nothing but experiments, so it is the topmost candidate'
  )
  assert.equal(hints[0].entries, 10_000 + 3)
})

test('hint: a few reports among many outputs still count, and their number is reported', () => {
  // life-os: outputs/ holds 39,751 entries and 11 run reports (0.03%).
  const files = [
    node('/w/outputs', null, true),
    ...bulk('/w/outputs', 12_000),
    node('/w/outputs/a/RESULTS.md', '/w/outputs/a'),
    node('/w/outputs/b/REPORT.md', '/w/outputs/b')
  ]
  const [hint] = findLargeFolderHints(files, '/w')
  assert.equal(hint.relativePath, 'outputs')
  assert.equal(hint.notes, 2)
})

test('hint: a folder whose notes are more than 0.1% of its entries is not suggested', () => {
  const files = [node('/w/data', null, true), ...bulk('/w/data', 12_000)]
  for (let i = 0; i < 13; i++) files.push(node(`/w/data/a/n${i}.md`, '/w/data/a'))
  assert.deepEqual(findLargeFolderHints(files, '/w'), [])
})

test('hint: the topmost suggestion is the outermost folder that still qualifies', () => {
  // A project with real notes next to a huge output folder: only the outputs qualify.
  const files = [node('/w/proj', null, true), node('/w/proj/outputs', '/w/proj', true)]
  files.push(...bulk('/w/proj/outputs', 11_000))
  for (let i = 0; i < 80; i++) files.push(node(`/w/proj/n${i}.md`, '/w/proj'))
  assert.deepEqual(
    findLargeFolderHints(files, '/w').map((h) => h.relativePath),
    ['proj/outputs']
  )
})

test('hint: the message names the notes that would be hidden', () => {
  assert.equal(
    describeHint({ entries: 39751, notes: 11 }),
    'has 39,751 items and only 11 notes. Read it only when you open it, to open faster?'
  )
  assert.equal(describeHint({ entries: 10000, notes: 1 }).includes('only 1 note.'), true)
  assert.equal(
    describeHint({ entries: 10000, notes: 0 }),
    'has 10,000 items and no notes. Read it only when you open it, to open faster?'
  )
})

test('hint: small folders are not suggested', () => {
  const files = [node('/w/data', null, true), ...bulk('/w/data', 9_000)]
  assert.deepEqual(findLargeFolderHints(files, '/w'), [])
})

test('hint: a dismissed folder and everything under it stay quiet', () => {
  const files = [
    node('/w/data', null, true),
    node('/w/data/x', '/w/data', true),
    ...bulk('/w/data/x', 10_500),
    node('/w/other', null, true),
    ...bulk('/w/other', 11_000)
  ]
  assert.deepEqual(
    findLargeFolderHints(files, '/w', ['data']).map((h) => h.relativePath),
    ['other']
  )
})

test('hint: several candidates come largest first', () => {
  const files = [
    node('/w/small', null, true),
    ...bulk('/w/small', 10_100),
    node('/w/big', null, true),
    ...bulk('/w/big', 20_000)
  ]
  assert.deepEqual(
    findLargeFolderHints(files, '/w').map((h) => h.relativePath),
    ['big', 'small']
  )
})

// --- exclude pattern and dismissals ---------------------------------------------

const { folderExcludePattern } = await loadTs('src/shared/excludePatterns.ts')
const { getExcludeMatcher } = await loadTs('src/main/fs/excludeMatcher.ts')
const { writeExplorerSettings: writeSettings, readExplorerSettings } = await loadTs(
  'src/main/fs/explorerSettings.ts'
)

let fixture
before(() => {
  fixture = realpathSync(mkdtempSync(join(tmpdir(), 'maek-open-')))
})
after(() => rmSync(fixture, { recursive: true, force: true }))

test('Exclude makes a pattern that matches exactly that folder, glob characters included', () => {
  const root = join(fixture, 'globs')
  mkdirSync(join(root, '.maek'), { recursive: true })
  const folder = '200_Work/[구직 및 커피챗]/기머닝-과제3+4 (1)/out*'
  const pattern = folderExcludePattern(folder)
  writeSettings(root, {
    showHiddenFiles: false,
    shownHiddenPaths: [],
    excludePatterns: [pattern]
  })
  const excluded = getExcludeMatcher(root)
  assert.equal(excluded(join(root, folder), true), true, 'the folder itself')
  assert.equal(excluded(join(root, folder, 'run.json'), false), true, 'its contents')
  assert.equal(
    excluded(join(root, '200_Work/[구직 및 커피챗]/기머닝-과제3+4 (1)/outputs'), true),
    false
  )
  assert.equal(excluded(join(root, '200_Work/구/기머닝-과제3+4 (1)/out*'), true), false)
})

test('dismissed hints are stored as clean workspace-relative folders', () => {
  const root = join(fixture, 'dismiss')
  mkdirSync(join(root, '.maek'), { recursive: true })
  const saved = writeSettings(root, {
    showHiddenFiles: false,
    shownHiddenPaths: [],
    dismissedFolderHints: [' a/b/ ', 'a/b', '../escape', '', 7, 'c']
  })
  assert.deepEqual(saved.dismissedFolderHints, ['a/b', 'c'])
  assert.deepEqual(readExplorerSettings(root).dismissedFolderHints, ['a/b', 'c'])
})
