// Concurrency limit and abort handling of the PDF page render queue.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadTs } from '../lib/loadTs.mjs'

const { RenderQueue } = await loadTs(
  'src/renderer/features/editor/components/preview/pdfRenderQueue.ts'
)
const tick = () => new Promise((resolve) => setImmediate(resolve))

test('grants at most the limit and hands slots on in order', async () => {
  const queue = new RenderQueue(2)
  const granted = []
  const releases = {}
  for (const name of ['a', 'b', 'c', 'd']) {
    void queue.acquire(new AbortController().signal).then((release) => {
      granted.push(name)
      releases[name] = release
    })
  }
  await tick()
  assert.deepEqual(granted, ['a', 'b'])
  releases.a()
  releases.a() // double release must not free a second slot
  await tick()
  assert.deepEqual(granted, ['a', 'b', 'c'])
  releases.b()
  await tick()
  assert.deepEqual(granted, ['a', 'b', 'c', 'd'])
})

test('aborted waiters are skipped and rejected', async () => {
  const queue = new RenderQueue(1)
  const first = await queue.acquire(new AbortController().signal)
  const controller = new AbortController()
  const skipped = queue.acquire(controller.signal)
  let lateGranted = false
  void queue.acquire(new AbortController().signal).then(() => (lateGranted = true))
  controller.abort()
  await assert.rejects(skipped, { name: 'AbortError' })
  first()
  await tick()
  assert.equal(lateGranted, true)
})
