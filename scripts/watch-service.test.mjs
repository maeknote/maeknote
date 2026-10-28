// R03: windows on the same workspace root share one watcher process; each
// window keeps its own session/scope; the process is released with its last
// session. Electron's utilityProcess is replaced by a recording fake.

import assert from 'node:assert/strict'
import test, { beforeEach } from 'node:test'
import { resolve } from 'node:path'
import { loadTs } from './lib/loadTs.mjs'

// The service builds its worker path from __dirname (CommonJS in the app).
globalThis.__dirname = resolve('out/main')

const fakeElectronPath = resolve('scripts/fixtures/fake-electron/index.mjs')
const fakeElectron = await import(fakeElectronPath)
const { UtilityProcessWatchService } = await loadTs('src/main/fs/watchService/index.ts', {
  alias: { electron: fakeElectronPath }
})

const metrics = () => ({ fileCount: 10, directoryCount: 2, isLargeWorkspace: false })
const fakeWebContents = { isDestroyed: () => false }
const callbacks = () => {
  const seen = { content: [] }
  return { seen, onTreeChanges: () => {}, onContentChanged: (path) => seen.content.push(path) }
}
const types = (child) => child.messages.map((m) => m.type)

let service
beforeEach(() => {
  fakeElectron.forks.length = 0
  service = new UtilityProcessWatchService(metrics)
})

test('two windows on the same root share one worker with separate sessions', () => {
  const a = service.start(1, fakeWebContents, '/w', callbacks())
  const b = service.start(2, fakeWebContents, '/w', callbacks())
  assert.equal(fakeElectron.forks.length, 1)
  assert.notEqual(a, b)
  assert.deepEqual(service.getStats(), { workers: 1, sessions: 2 })

  // Messages wait for spawn, then both sessions start in the same worker.
  const [child] = fakeElectron.forks
  assert.equal(child.messages.length, 0)
  child.emit('spawn')
  assert.deepEqual(types(child), ['start', 'start'])
})

test('different roots get different workers', () => {
  service.start(1, fakeWebContents, '/w', callbacks())
  service.start(2, fakeWebContents, '/other', callbacks())
  assert.equal(fakeElectron.forks.length, 2)
})

test('the worker is released only with its last session', () => {
  service.start(1, fakeWebContents, '/w', callbacks())
  service.start(2, fakeWebContents, '/w', callbacks())
  const [child] = fakeElectron.forks
  child.emit('spawn')

  service.stop(1)
  assert.deepEqual(types(child).slice(-1), ['stop'])
  assert.deepEqual(service.getStats(), { workers: 1, sessions: 1 })

  service.stop(2)
  assert.deepEqual(types(child).slice(-2), ['stop', 'shutdown'])
  assert.deepEqual(service.getStats(), { workers: 0, sessions: 0 })

  // A window opening the root again gets a fresh worker, not the dying one.
  service.start(3, fakeWebContents, '/w', callbacks())
  assert.equal(fakeElectron.forks.length, 2)
})

test('a force stop of one window does not kill a worker another window uses', () => {
  service.start(1, fakeWebContents, '/w', callbacks())
  service.start(2, fakeWebContents, '/w', callbacks())
  const [child] = fakeElectron.forks
  service.stop(1, { forceKill: true })
  assert.equal(child.killed, false)
  service.stop(2, { forceKill: true })
  assert.equal(child.killed, true)
})

test('worker messages reach only the session they belong to', () => {
  const first = callbacks()
  const second = callbacks()
  const a = service.start(1, fakeWebContents, '/w', first)
  service.start(2, fakeWebContents, '/w', second)
  const [child] = fakeElectron.forks
  child.emit('message', { type: 'content-changed', sessionId: a, path: '/w/a.md' })
  assert.deepEqual(first.seen.content, ['/w/a.md'])
  assert.deepEqual(second.seen.content, [])
})

test('reduced mode: each window keeps its own focused scope in the shared worker', () => {
  // Large workspace -> reduced mode, where expanded folders change the roots.
  const large = new UtilityProcessWatchService(() => ({
    fileCount: 500_000,
    directoryCount: 50_000
  }))
  large.start(1, fakeWebContents, '/w', callbacks())
  large.start(2, fakeWebContents, '/w', callbacks())
  const child = fakeElectron.forks.at(-1)
  child.emit('spawn')
  const before = child.messages.length
  large.updateScope(1, {
    openFilePaths: [],
    databaseFolderPaths: [],
    expandedFolderPaths: ['/w/sub']
  })
  const sent = child.messages.slice(before)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].type, 'updateScope')
  assert.ok(sent[0].sessionId.startsWith('watch-1-'))
  assert.equal(sent[0].policy.mode, 'reduced')
  assert.ok(sent[0].policy.roots.some((root) => root.path === '/w/sub'))
  // Window 2's scope is untouched: no message for its session.
  assert.ok(!sent.some((m) => m.sessionId.startsWith('watch-2-')))
})

const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))

function crashService(restartDelaysMs = [0, 0]) {
  return new UtilityProcessWatchService(metrics, { restartDelaysMs, resyncDelayMs: 0 })
}

function statusCallbacks() {
  const statuses = []
  return { statuses, ...callbacks(), onStatus: (status) => statuses.push(status) }
}

test('a crashed worker restarts its sessions in one fresh worker, keeping their ids', async () => {
  const svc = crashService()
  const a = svc.start(1, fakeWebContents, '/w', callbacks())
  const b = svc.start(2, fakeWebContents, '/w', callbacks())
  const [first] = fakeElectron.forks
  first.emit('spawn')
  first.emit('exit', 1)

  // Sessions survive the gap so the windows keep their workspace root.
  assert.deepEqual(svc.getStats(), { workers: 0, sessions: 2 })
  assert.equal(svc.getRootPath(1), '/w')

  await tick()
  assert.equal(fakeElectron.forks.length, 2)
  const second = fakeElectron.forks[1]
  second.emit('spawn')
  const starts = second.messages.filter((m) => m.type === 'start').map((m) => m.sessionId)
  assert.deepEqual(starts.sort(), [a, b].sort())
  assert.deepEqual(svc.getStats(), { workers: 1, sessions: 2 })
})

test('the renderer hears "recovered" once the restarted watcher is ready', async () => {
  const svc = crashService()
  const cb = statusCallbacks()
  const id = svc.start(1, fakeWebContents, '/w', cb)
  fakeElectron.forks[0].emit('exit', 1)
  await tick()
  const second = fakeElectron.forks[1]
  second.emit('message', { type: 'ready', sessionId: id, rootPath: '/w' })
  second.emit('message', { type: 'ready', sessionId: id, rootPath: '/w' })
  await tick()
  assert.deepEqual(cb.statuses, ['recovered'])
})

test('repeated crashes give up, report "stopped", and a manual retry restarts', async () => {
  const svc = crashService([0])
  const cb = statusCallbacks()
  svc.start(1, fakeWebContents, '/w', cb)
  fakeElectron.forks[0].emit('exit', 1)
  await tick()
  fakeElectron.forks[1].emit('exit', 1)
  await tick()
  assert.deepEqual(cb.statuses, ['stopped'])
  assert.equal(fakeElectron.forks.length, 2, 'no restart past the cap')
  assert.equal(svc.getRootPath(1), '/w')

  assert.equal(svc.retryFailed(1), true)
  assert.equal(fakeElectron.forks.length, 3)
  assert.equal(svc.retryFailed(1), false, 'only failed sessions retry')
})

test('intentional stops never trigger a restart', async () => {
  const svc = crashService()
  svc.start(1, fakeWebContents, '/w', callbacks())
  const [child] = fakeElectron.forks
  child.emit('spawn')
  svc.stop(1, { forceKill: true })
  await tick()
  assert.equal(fakeElectron.forks.length, 1)
  assert.deepEqual(svc.getStats(), { workers: 0, sessions: 0 })
})

test('a window closed during the restart backoff is not restarted', async () => {
  const svc = crashService([20])
  svc.start(1, fakeWebContents, '/w', callbacks())
  fakeElectron.forks[0].emit('exit', 1)
  svc.stop(1)
  await tick(40)
  assert.equal(fakeElectron.forks.length, 1)
})

// --- P1 Item 6: workspace folder disappears / comes back -------------------

function rootMissingService(exists) {
  return new UtilityProcessWatchService(metrics, {
    pathExists: (path) => exists.has(path),
    rootPollIntervalMs: 5
  })
}

test('a root unlinkDir emits rootMissing and forwards no batch', async () => {
  const exists = new Set(['/w'])
  const svc = rootMissingService(exists)
  const cb = statusCallbacks()
  const id = svc.start(1, fakeWebContents, '/w', cb)
  const [child] = fakeElectron.forks
  child.emit('spawn')

  // The root folder goes away, then the worker reports unlinkDir of the root.
  exists.delete('/w')
  const treeBatches = []
  cb.onTreeChanges = () => treeBatches.push('batch')
  child.emit('message', {
    type: 'raw-event',
    sessionId: id,
    event: { type: 'unlinkDir', path: '/w', timestamp: 1 }
  })
  await tick()
  assert.ok(cb.statuses.includes('rootMissing'))
  assert.equal(treeBatches.length, 0, 'no delete batch is forwarded while the root is gone')
})

test('the poll seeing the root again posts start and emits rootRestored', async () => {
  const exists = new Set(['/w'])
  const svc = rootMissingService(exists)
  const cb = statusCallbacks()
  const id = svc.start(1, fakeWebContents, '/w', cb)
  const [child] = fakeElectron.forks
  child.emit('spawn')

  exists.delete('/w')
  child.emit('message', {
    type: 'raw-event',
    sessionId: id,
    event: { type: 'unlinkDir', path: '/w', timestamp: 1 }
  })
  await tick()
  const beforeStarts = child.messages.filter((m) => m.type === 'start').length

  // The folder comes back; the poll should re-start the session.
  exists.add('/w')
  await tick(20)
  const afterStarts = child.messages.filter((m) => m.type === 'start').length
  assert.equal(afterStarts, beforeStarts + 1, 'a fresh start is posted on return')
  assert.ok(cb.statuses.includes('rootRestored'))
})

test('stopping during missing clears the poll timer (no restart)', async () => {
  const exists = new Set(['/w'])
  const svc = rootMissingService(exists)
  const cb = statusCallbacks()
  const id = svc.start(1, fakeWebContents, '/w', cb)
  const [child] = fakeElectron.forks
  child.emit('spawn')

  exists.delete('/w')
  child.emit('message', {
    type: 'raw-event',
    sessionId: id,
    event: { type: 'unlinkDir', path: '/w', timestamp: 1 }
  })
  await tick()
  svc.stop(1)
  const startsAfterStop = child.messages.filter((m) => m.type === 'start').length

  // Even if the folder returns, a stopped session must not re-start.
  exists.add('/w')
  await tick(20)
  assert.equal(
    child.messages.filter((m) => m.type === 'start').length,
    startsAfterStop,
    'a stopped session does not restart on root return'
  )
})

test('exhausted handles reduce scope once; a subsequent crash never auto-restarts', async () => {
  const svc = crashService()
  const cb = statusCallbacks()
  const id = svc.start(1, fakeWebContents, '/w', cb)
  const child = fakeElectron.forks.at(-1)
  child.emit('spawn')
  child.emit('message', {
    type: 'error',
    sessionId: id,
    rootPath: '/w',
    error: 'EMFILE: too many open files'
  })
  child.emit('message', {
    type: 'error',
    sessionId: id,
    rootPath: '/w',
    error: 'ENOSPC: No space left on device'
  })
  assert.deepEqual(cb.statuses, ['degraded'])
  assert.equal(child.messages.at(-1).policy.mode, 'reduced')
  svc.updateScope(1, {
    openFilePaths: [],
    databaseFolderPaths: [],
    expandedFolderPaths: ['/w/docs']
  })
  assert.equal(
    child.messages.at(-1).policy.mode,
    'reduced',
    'scope updates retain the forced policy'
  )
  const count = fakeElectron.forks.length
  child.emit('exit', 1)
  await tick()
  assert.equal(fakeElectron.forks.length, count)
  assert.deepEqual(cb.statuses, ['degraded', 'stopped'])
  svc.stopAll({ forceKill: true })
})

test('a root that never reports ready is reconciled as degraded; ready roots do not time out', async () => {
  const svc = new UtilityProcessWatchService(metrics, { readyTimeoutMs: 5 })
  const events = []
  const id = svc.start(1, fakeWebContents, '/w', {
    ...callbacks(),
    onStatus: (status, roots) => events.push({ status, roots })
  })
  await tick(15)
  assert.deepEqual(events, [{ status: 'degraded', roots: ['/w'] }])
  svc.stopAll({ forceKill: true })
  const ready = new UtilityProcessWatchService(metrics, { readyTimeoutMs: 5 })
  const cb = statusCallbacks()
  const nextId = ready.start(2, fakeWebContents, '/ready', cb)
  fakeElectron.forks
    .at(-1)
    .emit('message', { type: 'ready', sessionId: nextId, rootPath: '/ready' })
  await tick(15)
  assert.deepEqual(cb.statuses, [])
  assert.ok(id)
  ready.stopAll({ forceKill: true })
})

test('an immediate app operation bypasses the throttled watcher backlog', () => {
  const svc = crashService()
  const batches = []
  svc.start(1, fakeWebContents, '/w', {
    ...callbacks(),
    onTreeChanges: (batch) => batches.push(batch)
  })
  svc.emitFileOperationChange(1, [{ op: 'delete', path: '/w/gone', isDir: false }])
  assert.equal(batches.length, 1)
  assert.equal(batches[0].origin, 'operation')
  svc.stopAll({ forceKill: true })
})

test('reconcile detects root loss without an unlink event, then recovers even if the worker exits', async () => {
  const exists = new Set(['/w'])
  const svc = rootMissingService(exists)
  const cb = statusCallbacks()
  svc.start(1, fakeWebContents, '/w', cb)
  const child = fakeElectron.forks.at(-1)
  exists.delete('/w')
  assert.equal(svc.checkRootAvailable(1), false)
  child.emit('exit', 1)
  exists.add('/w')
  await tick(20)
  assert.deepEqual(cb.statuses, ['rootMissing', 'rootRestored'])
  assert.equal(svc.checkRootAvailable(1), true)
  assert.notEqual(fakeElectron.forks.at(-1), child)
  svc.stopAll({ forceKill: true })
})

test('a synthetic 20k-event burst drains in bounded chunks with immediate app operations', async () => {
  const svc = new UtilityProcessWatchService(metrics, { pathExists: () => true })
  const batches = [],
    statuses = []
  const id = svc.start(1, fakeWebContents, '/synthetic', {
    onTreeChanges: (batch) => batches.push(batch),
    onContentChanged: () => {},
    onStatus: (status) => statuses.push(status)
  })
  const child = fakeElectron.forks.at(-1)
  try {
    for (let i = 0; i < 20_000; i++)
      child.emit('message', {
        type: 'raw-event',
        sessionId: id,
        event: { type: 'unlink', path: `/synthetic/note-${i}.md`, timestamp: i }
      })
    await tick(100)
    svc.emitFileOperationChange(1, [{ op: 'delete', path: '/synthetic/app.md', isDir: false }])
    assert.equal(batches.at(-1).origin, 'operation')
    const deadline = Date.now() + 12_000
    while (!statuses.includes('idle') && Date.now() < deadline) await tick(200)
    const watcher = batches.filter((batch) => batch.origin === 'watcher')
    assert.equal(
      watcher.reduce((sum, batch) => sum + batch.changes.length, 0),
      20_000
    )
    assert.ok(watcher.every((batch) => batch.changes.length <= 500))
    assert.deepEqual(
      statuses.filter((status) => status === 'busy' || status === 'idle'),
      ['busy', 'idle']
    )
    assert.ok(batches.every((batch, index) => !index || batch.seq > batches[index - 1].seq))
  } finally {
    svc.stopAll({ forceKill: true })
  }
})

test('raw-event overflow drops the pending work and requests one snapshot after quiet', async () => {
  const svc = new UtilityProcessWatchService(metrics, { pathExists: () => true })
  const cb = statusCallbacks()
  const batches = []
  cb.onTreeChanges = (batch) => batches.push(batch)
  const id = svc.start(1, fakeWebContents, '/synthetic', cb)
  const child = fakeElectron.forks.at(-1)
  try {
    for (let i = 0; i < 40_000; i++)
      child.emit('message', {
        type: 'raw-event',
        sessionId: id,
        event: { type: 'unlink', path: `/synthetic/note-${i}.md`, timestamp: i }
      })
    await tick(1150)
    assert.deepEqual(
      cb.statuses.filter((status) => status === 'resync'),
      ['resync']
    )
    assert.equal(batches.length, 0, 'cancelled dam work cannot leak out after overflow')
  } finally {
    svc.stopAll({ forceKill: true })
  }
})
