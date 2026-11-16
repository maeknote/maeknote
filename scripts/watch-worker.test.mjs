// File watcher worker against real chokidar and a real file system.
//
// The other watcher tests use a fake chokidar, so they cannot see chokidar's
// own behaviour. One such behaviour broke external change detection: chokidar
// shares one fs.watch handle per path across every watcher in a process, and
// after an atomic replace two watchers on the same file both re-attach to the
// handle of the deleted inode. Two windows on one workspace therefore stop
// hearing changes to a file they both have open, and the window left open
// stays broken after the other closes.
//
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { build } from 'esbuild'
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

const EVENT_TIMEOUT_MS = 3000
const QUIET_MS = 1000
const SETTLE_MS = 300

const bus = []
let receive = null
const originalParentPort = process.parentPort
const roots = []

before(async () => {
  process.parentPort = {
    on: (_event, listener) => {
      receive = listener
    },
    postMessage: (message) => bus.push(message)
  }
  // Bundle the worker with the real chokidar. `platform: 'node'` keeps Node
  // built-ins external, which a data: URL module can still import.
  const result = await build({
    entryPoints: [resolve('src/main/workers/fileWatcherWorker.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    alias: { '@shared': resolve('src/shared') },
    external: ['electron']
  })
  const code = result.outputFiles[0].text
  await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)
  assert.ok(receive, 'worker registered a message listener')
})

after(() => {
  process.parentPort = originalParentPort
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

// --- helpers ---------------------------------------------------------------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let sessionSeq = 0
let writeSeq = 0

function workspace(files = {}, settings = null) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'maek-watch-worker-')))
  roots.push(root)
  for (const [relative, content] of Object.entries(files)) {
    const path = join(root, relative)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
  }
  if (settings) {
    mkdirSync(join(root, '.maek'), { recursive: true })
    writeFileSync(join(root, '.maek', 'explorer-settings.json'), JSON.stringify(settings))
  }
  return root
}

function reducedRoots(root, { open = [], expanded = [], databases = [] } = {}) {
  return [
    { path: root, kind: 'workspace-root', maxDepth: 1 },
    ...databases.map((p) => ({ path: join(root, p), kind: 'database-folder', maxDepth: 1 })),
    ...expanded.map((p) => ({ path: join(root, p), kind: 'expanded-folder', maxDepth: 1 })),
    ...open.map((p) => ({ path: join(root, p), kind: 'open-file', maxDepth: 0 }))
  ]
}

function policy(
  root,
  watchRoots,
  { mode = 'reduced', showHiddenFiles = true, deferredFolders = [] } = {}
) {
  return {
    watchMode: 'native',
    mode,
    rootPath: root,
    roots: watchRoots,
    metrics: {},
    scope: {},
    showHiddenFiles,
    shownHiddenPaths: [],
    deferredFolders
  }
}

function send(message) {
  receive({ data: message })
}

async function waitFor(predicate, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await sleep(25)
  }
  assert.fail(`timed out waiting for ${label}`)
}

function readyRoots(sessionId, since) {
  return new Set(
    bus
      .slice(since)
      .filter((m) => m.type === 'ready' && m.sessionId === sessionId)
      .map((m) => m.rootPath)
  )
}

/** Starts a session and waits until every root reported ready. */
async function start(root, watchRoots, options) {
  const sessionId = `s${++sessionSeq}`
  const since = bus.length
  send({ type: 'start', sessionId, rootPath: root, policy: policy(root, watchRoots, options) })
  await waitFor(
    () => watchRoots.every((r) => readyRoots(sessionId, since).has(r.path)),
    EVENT_TIMEOUT_MS,
    `${sessionId} ready`
  )
  await sleep(SETTLE_MS)
  return sessionId
}

async function updateScope(sessionId, root, watchRoots, options) {
  const since = bus.length
  send({ type: 'updateScope', sessionId, policy: policy(root, watchRoots, options) })
  await waitFor(
    () => bus.slice(since).some((m) => m.type === 'metrics' && m.sessionId === sessionId),
    EVENT_TIMEOUT_MS,
    `${sessionId} scope applied`
  )
  await sleep(SETTLE_MS)
}

async function stop(sessionId) {
  const since = bus.length
  send({ type: 'stop', sessionId })
  await waitFor(
    () => bus.slice(since).some((m) => m.type === 'stopped' && m.sessionId === sessionId),
    EVENT_TIMEOUT_MS,
    `${sessionId} stopped`
  )
}

const isContent = (sessionId, path) => (m) =>
  m.type === 'content-changed' && m.sessionId === sessionId && m.path === path
const isRaw = (sessionId, type, path) => (m) =>
  m.type === 'raw-event' &&
  m.sessionId === sessionId &&
  m.event.type === type &&
  m.event.path === path

/** Runs `action`, then waits until every predicate matched a new message. */
async function expectEvents(action, predicates, label) {
  const since = bus.length
  action()
  await waitFor(() => predicates.every((p) => bus.slice(since).some(p)), EVENT_TIMEOUT_MS, label)
  // Let trailing events of this write drain before the next step.
  await sleep(200)
}

/** Runs `action`, waits a quiet period, and asserts no predicate matched. */
async function expectNoEvents(action, predicates, label) {
  const since = bus.length
  action()
  await sleep(QUIET_MS)
  const hit = bus.slice(since).find((m) => predicates.some((p) => p(m)))
  assert.equal(hit, undefined, `${label}: unexpected ${JSON.stringify(hit)}`)
}

const inPlace = (path) => () => writeFileSync(path, `in-place ${++writeSeq}`)
/** The app's own save: a dot-prefixed `.maek-tmp` sibling renamed over the file. */
const atomic = (path) => () => {
  const temp = join(dirname(path), `.${basename(path)}.${++writeSeq}.maek-tmp`)
  writeFileSync(temp, `atomic ${writeSeq}`)
  renameSync(temp, path)
}

// --- behaviour that works today ---------------------------------------------

test('reduced mode: a lone open file hears in-place and atomic writes in any order', async () => {
  const root = workspace({ 'a/b/c/note.md': 'v0' })
  const note = join(root, 'a/b/c/note.md')
  const s = await start(root, reducedRoots(root, { open: ['a/b/c/note.md'] }))
  for (const [kind, write] of [
    ['in-place', inPlace(note)],
    ['atomic', atomic(note)],
    ['atomic again', atomic(note)],
    ['in-place after atomic', inPlace(note)]
  ])
    await expectEvents(write, [isContent(s, note)], kind)
  await stop(s)
})

test('full mode: deep content changes, adds and deletes are reported', async () => {
  const root = workspace({ 'a/b/c/note.md': 'v0' })
  const note = join(root, 'a/b/c/note.md')
  const fresh = join(root, 'a/b/c/new.md')
  const s = await start(root, [{ path: root, kind: 'workspace-root' }], { mode: 'full' })
  await expectEvents(inPlace(note), [isContent(s, note)], 'in-place')
  await expectEvents(atomic(note), [isContent(s, note)], 'atomic')
  await expectEvents(() => writeFileSync(fresh, 'x'), [isRaw(s, 'add', fresh)], 'add')
  await expectEvents(() => unlinkSync(fresh), [isRaw(s, 'unlink', fresh)], 'unlink')
  await stop(s)
})

test('atomic saves never surface their .maek-tmp file', async () => {
  const root = workspace({ 'note.md': 'v0' })
  const note = join(root, 'note.md')
  const s = await start(root, [{ path: root, kind: 'workspace-root' }], { mode: 'full' })
  const since = bus.length
  await expectEvents(atomic(note), [isContent(s, note)], 'atomic')
  const temp = bus
    .slice(since)
    .find((m) => m.type === 'raw-event' && m.event.path.endsWith('.maek-tmp'))
  assert.equal(temp, undefined)
  await stop(s)
})

test('reduced mode: the root sees one level, collapsed folders stay unwatched', async () => {
  const root = workspace({ 'top/keep.md': 'x', 'top/deep/keep.md': 'x' })
  const s = await start(root, reducedRoots(root))
  const shallow = join(root, 'top/new.md')
  const deep = join(root, 'top/deep/new.md')
  await expectEvents(() => writeFileSync(shallow, 'x'), [isRaw(s, 'add', shallow)], 'depth-1 add')
  await expectNoEvents(() => writeFileSync(deep, 'x'), [isRaw(s, 'add', deep)], 'collapsed add')
  await stop(s)
})

test('reduced mode: an expanded folder reports adds and deletes', async () => {
  const root = workspace({ 'a/b/c/keep.md': 'x' })
  const s = await start(root, reducedRoots(root, { expanded: ['a/b/c'] }))
  const fresh = join(root, 'a/b/c/new.md')
  await expectEvents(() => writeFileSync(fresh, 'x'), [isRaw(s, 'add', fresh)], 'add')
  await expectEvents(() => unlinkSync(fresh), [isRaw(s, 'unlink', fresh)], 'unlink')
  await stop(s)
})

test('reduced mode: an open file inside an expanded or database folder still hears every write', async () => {
  const root = workspace({ 'dashboard/row.md': 'v0', 'notes/note.md': 'v0' })
  const row = join(root, 'dashboard/row.md')
  const note = join(root, 'notes/note.md')
  const s = await start(
    root,
    reducedRoots(root, {
      databases: ['dashboard'],
      expanded: ['notes'],
      open: ['dashboard/row.md', 'notes/note.md']
    })
  )
  for (const path of [row, note]) {
    await expectEvents(atomic(path), [isContent(s, path)], `${basename(path)} atomic`)
    await expectEvents(inPlace(path), [isContent(s, path)], `${basename(path)} in-place`)
    await expectEvents(atomic(path), [isContent(s, path)], `${basename(path)} atomic again`)
  }
  await stop(s)
})

test('an open file that is deleted and created again is reported as unlink then add', async () => {
  const root = workspace({ 'a/b/c/note.md': 'v0' })
  const note = join(root, 'a/b/c/note.md')
  const s = await start(root, reducedRoots(root, { open: ['a/b/c/note.md'] }))
  await expectEvents(() => unlinkSync(note), [isRaw(s, 'unlink', note)], 'unlink')
  await expectEvents(() => writeFileSync(note, 'back'), [isRaw(s, 'add', note)], 'add')
  await stop(s)
})

test('excluded folders report nothing', async () => {
  const root = workspace(
    { 'outputs/keep.json': '{}', 'notes/keep.md': 'x' },
    { excludePatterns: ['outputs/'] }
  )
  const s = await start(root, [{ path: root, kind: 'workspace-root' }], { mode: 'full' })
  const excluded = join(root, 'outputs/run.json')
  const kept = join(root, 'notes/new.md')
  await expectNoEvents(
    () => writeFileSync(excluded, '{}'),
    [isRaw(s, 'add', excluded)],
    'excluded add'
  )
  await expectEvents(() => writeFileSync(kept, 'x'), [isRaw(s, 'add', kept)], 'kept add')
  await stop(s)
})

test('a folder read only when opened is not watched inside, but its open files and opened subfolders are', async () => {
  const root = workspace({
    'outputs/run/a.json': '{}',
    'outputs/report.md': 'v0',
    'notes/keep.md': 'x'
  })
  const options = { mode: 'full', deferredFolders: ['outputs'] }
  const report = join(root, 'outputs/report.md')
  const inside = join(root, 'outputs/run/b.json')
  const beside = join(root, 'notes/new.md')
  const s = await start(root, [{ path: root, kind: 'workspace-root' }], options)
  await expectNoEvents(
    () => writeFileSync(inside, '{}'),
    [isRaw(s, 'add', inside)],
    'inside deferred'
  )
  await expectEvents(() => writeFileSync(beside, 'x'), [isRaw(s, 'add', beside)], 'beside it')
  // The tab of a note inside the folder, and the folder opened in the tree.
  await updateScope(
    s,
    root,
    [
      { path: root, kind: 'workspace-root' },
      { path: report, kind: 'open-file', maxDepth: 0 },
      { path: join(root, 'outputs/run'), kind: 'expanded-folder', maxDepth: 1 }
    ],
    options
  )
  await expectEvents(atomic(report), [isContent(s, report)], 'open file inside deferred')
  const added = join(root, 'outputs/run/c.json')
  await expectEvents(() => writeFileSync(added, '{}'), [isRaw(s, 'add', added)], 'opened subfolder')
  await stop(s)
})

test('two windows with different open files each hear only their own file', async () => {
  // Two levels down, so the depth-1 root watcher of each window does not cover them.
  const root = workspace({ 'a/x/one.md': 'v0', 'b/x/two.md': 'v0' })
  const one = join(root, 'a/x/one.md')
  const two = join(root, 'b/x/two.md')
  const s1 = await start(root, reducedRoots(root, { open: ['a/x/one.md'] }))
  const s2 = await start(root, reducedRoots(root, { open: ['b/x/two.md'] }))
  await expectEvents(atomic(one), [isContent(s1, one)], 'one')
  await expectEvents(atomic(two), [isContent(s2, two)], 'two')
  await expectNoEvents(inPlace(one), [isContent(s2, one)], 'one must not reach window 2')
  await expectNoEvents(inPlace(two), [isContent(s1, two)], 'two must not reach window 1')
  await stop(s1)
  await stop(s2)
})

test('hidden-file filtering stays per window on a shared root', async () => {
  const root = workspace({ 'keep.md': 'x' })
  const hidden = join(root, '.secret.md')
  const shows = await start(root, reducedRoots(root), { showHiddenFiles: true })
  const hides = await start(root, reducedRoots(root), { showHiddenFiles: false })
  await expectEvents(() => writeFileSync(hidden, 'x'), [isRaw(shows, 'add', hidden)], 'shown add')
  const leaked = bus.find(isRaw(hides, 'add', hidden))
  assert.equal(leaked, undefined, 'a window that hides dot files must not hear them')
  await stop(shows)
  await stop(hides)
})

test('closing a tab stops that window hearing the file', async () => {
  const root = workspace({ 'a/b/c/note.md': 'v0' })
  const note = join(root, 'a/b/c/note.md')
  const s = await start(root, reducedRoots(root, { open: ['a/b/c/note.md'] }))
  await expectEvents(inPlace(note), [isContent(s, note)], 'while open')
  await updateScope(s, root, reducedRoots(root))
  await expectNoEvents(inPlace(note), [isContent(s, note)], 'after close')
  await stop(s)
})

test('a stopped window hears nothing; the other window keeps its own file', async () => {
  const root = workspace({ 'a/x/one.md': 'v0', 'b/x/two.md': 'v0' })
  const one = join(root, 'a/x/one.md')
  const two = join(root, 'b/x/two.md')
  const s1 = await start(root, reducedRoots(root, { open: ['a/x/one.md'] }))
  const s2 = await start(root, reducedRoots(root, { open: ['b/x/two.md'] }))
  await stop(s2)
  await expectNoEvents(inPlace(two), [isContent(s2, two)], 'stopped window')
  await expectEvents(atomic(one), [isContent(s1, one)], 'remaining window, atomic')
  await expectEvents(inPlace(one), [isContent(s1, one)], 'remaining window, in-place')
  await stop(s1)
})

test('a window reload (stop + start) keeps hearing a file saved during the swap', async () => {
  const root = workspace({ 'a/b/c/note.md': 'v0' })
  const note = join(root, 'a/b/c/note.md')
  const watchRoots = reducedRoots(root, { open: ['a/b/c/note.md'] })
  const old = await start(root, watchRoots)
  // watchService.start posts stop(old) then start(new) back to back.
  send({ type: 'stop', sessionId: old })
  const fresh = await start(root, watchRoots)
  await expectEvents(atomic(note), [isContent(fresh, note)], 'atomic after reload')
  await expectEvents(inPlace(note), [isContent(fresh, note)], 'in-place after reload')
  await stop(fresh)
})

// --- shared-root multi-window regressions ----------------------------------

test('two windows on one open file both hear every write after an atomic save', async () => {
  const root = workspace({ 'a/b/c/note.md': 'v0' })
  const note = join(root, 'a/b/c/note.md')
  const watchRoots = reducedRoots(root, { open: ['a/b/c/note.md'] })
  const s1 = await start(root, watchRoots)
  const s2 = await start(root, watchRoots)
  try {
    for (const [kind, write] of [
      ['app autosave (atomic)', atomic(note)],
      ['agent in-place', inPlace(note)],
      ['agent atomic', atomic(note)],
      ['agent in-place again', inPlace(note)]
    ])
      await expectEvents(write, [isContent(s1, note), isContent(s2, note)], kind)
  } finally {
    await stop(s1)
    await stop(s2)
  }
})

test('the window left open keeps hearing a file after the other window closes', async () => {
  const root = workspace({ 'a/b/c/note.md': 'v0' })
  const note = join(root, 'a/b/c/note.md')
  const watchRoots = reducedRoots(root, { open: ['a/b/c/note.md'] })
  const s1 = await start(root, watchRoots)
  const s2 = await start(root, watchRoots)
  try {
    await expectEvents(atomic(note), [isContent(s1, note), isContent(s2, note)], 'autosave')
    await stop(s2)
    await expectEvents(inPlace(note), [isContent(s1, note)], 'in-place after close')
    await expectEvents(atomic(note), [isContent(s1, note)], 'atomic after close')
  } finally {
    await stop(s1)
  }
})

test('closing the tab in one window does not break the other window', async () => {
  const root = workspace({ 'a/b/c/note.md': 'v0' })
  const note = join(root, 'a/b/c/note.md')
  const withNote = reducedRoots(root, { open: ['a/b/c/note.md'] })
  const s1 = await start(root, withNote)
  const s2 = await start(root, withNote)
  try {
    await expectEvents(atomic(note), [isContent(s1, note), isContent(s2, note)], 'autosave')
    await updateScope(s2, root, reducedRoots(root))
    await expectEvents(inPlace(note), [isContent(s1, note)], 'in-place after tab close')
    await expectEvents(atomic(note), [isContent(s1, note)], 'atomic after tab close')
  } finally {
    await stop(s1)
    await stop(s2)
  }
})

test('a window that opens a file after another window saved it hears later writes', async () => {
  const root = workspace({ 'a/b/c/note.md': 'v0' })
  const note = join(root, 'a/b/c/note.md')
  const withNote = reducedRoots(root, { open: ['a/b/c/note.md'] })
  const s1 = await start(root, withNote)
  const s2 = await start(root, reducedRoots(root))
  try {
    await updateScope(s2, root, withNote)
    await expectEvents(atomic(note), [isContent(s1, note), isContent(s2, note)], 'autosave')
    await expectEvents(inPlace(note), [isContent(s1, note), isContent(s2, note)], 'in-place')
  } finally {
    await stop(s1)
    await stop(s2)
  }
})
