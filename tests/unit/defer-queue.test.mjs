// P1 Item 7: the defer queue holds batches in arrival order while renaming,
// replays them in order, and signals an overflow resync past the cap.

import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTs } from '../lib/loadTs.mjs'

const { createDeferQueue } = await loadTs('src/renderer/features/explorer/utils/deferQueue.ts')

test('batches replay in arrival order', () => {
  const q = createDeferQueue()
  q.push({ list: { seq: 1 } })
  q.push({ list: { seq: 2 } })
  q.push({ list: { seq: 3 } })
  assert.equal(q.size(), 3)
  const drained = q.drain()
  assert.deepEqual(
    drained.map((b) => b.list.seq),
    [1, 2, 3]
  )
  assert.equal(q.size(), 0)
})

test('options ride along with each batch', () => {
  const q = createDeferQueue()
  q.push({ list: { seq: 1 }, options: { fromRescan: true } })
  const [batch] = q.drain()
  assert.deepEqual(batch.options, { fromRescan: true })
})

test('passing the cap drops the queue and reports overflow', () => {
  const q = createDeferQueue(3)
  assert.equal(q.push({ list: 1 }), 'queued')
  assert.equal(q.push({ list: 2 }), 'queued')
  assert.equal(q.push({ list: 3 }), 'queued')
  // The 4th push passes the cap of 3.
  assert.equal(q.push({ list: 4 }), 'overflow')
  assert.equal(q.overflowed(), true)
  assert.equal(q.size(), 0, 'the queue is abandoned on overflow')
})

test('draining after overflow returns nothing and resets the flag', () => {
  const q = createDeferQueue(1)
  q.push({ list: 1 })
  q.push({ list: 2 }) // overflow
  assert.equal(q.overflowed(), true)
  assert.deepEqual(q.drain(), [])
  assert.equal(
    q.overflowed(),
    false,
    'drain clears the overflow so the next editing session is clean'
  )
})

test('pushes after overflow keep reporting overflow until drained', () => {
  const q = createDeferQueue(1)
  q.push({ list: 1 })
  q.push({ list: 2 })
  assert.equal(q.push({ list: 3 }), 'overflow')
})
