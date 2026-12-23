import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTs } from '../lib/loadTs.mjs'
const { ThrottledEmitter } = await loadTs('src/main/fs/throttledEmitter.ts')
const { coalesceFileBatches } = await loadTs(
  'src/renderer/features/explorer/utils/coalesceFileBatches.ts'
)

test('chunks rest for 200ms, report busy/idle and clear overflow once until resumed', () => {
  let pending,
    now = 0,
    overflow = 0
  const emitted = [],
    busy = []
  const emitter = new ThrottledEmitter({
    emit: (chunk) => emitted.push([now, chunk.length]),
    onOverflow: () => overflow++,
    onBusy: (v) => busy.push(v),
    schedule: (cb, delay) => {
      pending = () => {
        now += delay
        cb()
      }
      return {
        unref() {
          return undefined
        }
      }
    },
    cancel: () => {
      pending = null
    }
  })
  emitter.push(Array(2100).fill({ op: 'delete', path: 'x', isDir: false }))
  assert.deepEqual(emitted, [[0, 500]])
  while (pending) {
    const next = pending
    pending = null
    next()
  }
  assert.deepEqual(emitted, [
    [0, 500],
    [200, 500],
    [400, 500],
    [600, 500],
    [800, 100]
  ])
  assert.deepEqual(busy, [true, false])
  emitter.push(Array(30001).fill({ op: 'delete', path: 'x', isDir: false }))
  emitter.push(Array(30001).fill({ op: 'delete', path: 'x', isDir: false }))
  assert.equal(overflow, 1)
  assert.equal(pending, null)
  emitter.resume()
  emitter.push([{ op: 'delete', path: 'a', isDir: false }])
  assert.equal(emitted.at(-1)[1], 1)
  emitter.clear()
})

test('frame coalescing checks each seq and retains interleaved operation origins', () => {
  const batch = (seq, origin, path) => ({
    rootPath: '/w',
    sessionId: 's',
    seq,
    origin,
    changes: [{ op: 'delete', path, isDir: false }]
  })
  const result = coalesceFileBatches(
    [
      batch(1, 'watcher', 'a'),
      batch(2, 'operation', 'b'),
      batch(1, 'watcher', 'stale'),
      batch(3, 'watcher', 'c')
    ],
    '/w',
    { seq: 0, sessionId: 's' }
  )
  assert.deepEqual(
    result.combined.changes.map((c) => c.path),
    ['a', 'b', 'c']
  )
  assert.deepEqual(
    result.applied.map((b) => b.origin),
    ['watcher', 'operation', 'watcher']
  )
  assert.equal(result.combined.seq, 3)
})

test('an immediate operation removes older queued echoes for its paths', () => {
  let next
  const chunks = []
  const emitter = new ThrottledEmitter({
    emit: (changes) => chunks.push(changes),
    onOverflow: () => {},
    chunkSize: 1,
    schedule: (callback) => {
      next = callback
      return {
        unref() {
          return undefined
        }
      }
    },
    cancel: () => {
      next = null
    }
  })
  emitter.push([
    { op: 'delete', path: '/w/a', isDir: false },
    { op: 'add', node: { id: '/w/f/n.md' }, isDir: false },
    { op: 'delete', path: '/w/keep', isDir: false }
  ])
  emitter.discardPaths(['/w/f'])
  next()
  assert.equal(chunks[1][0].path, '/w/keep')
  emitter.clear()
})
