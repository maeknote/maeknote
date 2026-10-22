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

test('a crashed worker drops all of its sessions', () => {
  service.start(1, fakeWebContents, '/w', callbacks())
  service.start(2, fakeWebContents, '/w', callbacks())
  fakeElectron.forks[0].emit('exit', 1)
  assert.deepEqual(service.getStats(), { workers: 0, sessions: 0 })
})
